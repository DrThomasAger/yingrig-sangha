#!/usr/bin/env node
// Builds verified, self-contained 10-year backup artifacts for yingrig.com:
//   1. yingrig-sangha-full.bundle             (complete git history bundle — offline git clone ready)
//   2. yingrig-com-full-archive.tar.gz        (full site + worker + universal/namecheap hosting + workflows)
//   3. yingrig-com-namecheap-public_html.zip  (1-click cPanel File Manager upload for https://yingrig.com/)
//   4. yingrig-com-namecheap-fullstack.tar.gz (Node.js/Passenger + D1 SQLite adapter + site + worker)
//   5. yingrig-com-standalone-offline.html    (zero-server single-file 5-language archival backup for 2036+)
//   6. site-content-snapshot.json             (canonical JSON content snapshot)
//   7. d1-schema.sql                          (canonical SQLite/D1 schema)
//   8. SHA256SUMS.txt & backup-manifest.json  (cryptographic verification manifest)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');

const outArgIdx = process.argv.indexOf('--out');
const OUT_DIR = path.resolve(
  outArgIdx > 0 && process.argv[outArgIdx + 1]
    ? process.argv[outArgIdx + 1]
    : path.join(REPO, '.backup-dist')
);

fs.mkdirSync(OUT_DIR, { recursive: true });

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function buildStandaloneOfflineHtml() {
  const indexHtml = fs.readFileSync(path.join(REPO, 'site', 'index.html'), 'utf8');
  const siteJson = fs.readFileSync(path.join(REPO, 'site', 'content', 'site.json'), 'utf8').trim();
  const languagesJs = fs.readFileSync(path.join(REPO, 'site', 'languages.js'), 'utf8');
  const translationsJs = fs.readFileSync(path.join(REPO, 'site', 'translations.js'), 'utf8');
  const crmJs = fs.readFileSync(path.join(REPO, 'site', 'crm.js'), 'utf8');

  const safeScript = (code) => code.replace(/<\/script/gi, '<\\/script');
  const inlineBoot = `<script>
window.YINGRIG_API = null;
window.YINGRIG_OFFLINE_ARCHIVE = true;
window.YINGRIG_CANONICAL_DOMAIN = 'https://yingrig.com';
window.__YINGRIG_INLINE_CONTENT__ = ${safeScript(siteJson)};
(function(){
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function(url, opts) {
    if (typeof url === 'string' && /content\/site\.json/.test(url)) {
      return Promise.resolve(new Response(JSON.stringify(window.__YINGRIG_INLINE_CONTENT__), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' }
      }));
    }
    return origFetch ? origFetch(url, opts) : Promise.reject(new Error('Offline archive'));
  };
})();
</script>`;

  let out = indexHtml;
  out = out.replace(/<script\s+src="config\.js"[^>]*><\/script>/i, inlineBoot);
  out = out.replace(/<script\s+src="crm\.js"[^>]*><\/script>/i, () => `<script>\n${safeScript(crmJs)}\n</script>`);
  out = out.replace(/<script\s+src="translations\.js"[^>]*><\/script>/i, () => `<script>\n${safeScript(translationsJs)}\n</script>`);
  out = out.replace(/<script\s+src="languages\.js"[^>]*><\/script>/i, () => `<script>\n${safeScript(languagesJs)}\n</script>`);
  const stamp = new Date().toISOString();
  out = `<!-- Yingrig.com 10-Year Standalone Offline Single-File Archive | Generated ${stamp} | Domain: https://yingrig.com -->\n` + out;
  return out;
}

// 1. Complete Git bundle (full commit history)
const bundlePath = path.join(OUT_DIR, 'yingrig-sangha-full.bundle');
execFileSync('git', ['-C', REPO, 'bundle', 'create', bundlePath, '--all'], { stdio: 'pipe' });
execFileSync('git', ['-C', REPO, 'bundle', 'verify', bundlePath], { stdio: 'pipe' });

// 2. Full source + worker + hosting archive (.tar.gz)
const fullTarPath = path.join(OUT_DIR, 'yingrig-com-full-archive.tar.gz');
execFileSync('tar', [
  '-czf', fullTarPath,
  '-C', REPO,
  '--exclude=.git',
  '--exclude=.backup-dist',
  '--exclude=node_modules',
  '--exclude=data/*.sqlite*',
  '.',
], { stdio: 'pipe' });

// 3. Namecheap cPanel public_html 1-click upload ZIP (includes dotfiles like .htaccess and .well-known/)
const ncZipPath = path.join(OUT_DIR, 'yingrig-com-namecheap-public_html.zip');
if (fs.existsSync(ncZipPath)) fs.unlinkSync(ncZipPath);
try {
  execFileSync('zip', ['-rq', ncZipPath, '.'], { cwd: path.join(REPO, 'site'), stdio: 'pipe' });
} catch {
  // Fallback via tar.gz if zip binary is unavailable
  const fallbackTar = path.join(OUT_DIR, 'yingrig-com-namecheap-public_html.tar.gz');
  execFileSync('tar', ['-czf', fallbackTar, '-C', path.join(REPO, 'site'), '.'], { stdio: 'pipe' });
}

// 4. Namecheap Node.js / Cloud Run Full-Stack Archive (.tar.gz)
const fullstackTarPath = path.join(OUT_DIR, 'yingrig-com-namecheap-fullstack.tar.gz');
execFileSync('tar', [
  '-czf', fullstackTarPath,
  '-C', REPO,
  'site',
  'worker/src',
  'worker/migrations',
  'worker/package.json',
  'worker/wrangler.jsonc',
  'hosting',
  'Dockerfile',
  'PERMANENCE-AND-SECURITY.md',
  'API.md',
  'DEPLOY.md',
], { stdio: 'pipe' });

// 5. Standalone single-file offline HTML archive
const standalonePath = path.join(OUT_DIR, 'yingrig-com-standalone-offline.html');
fs.writeFileSync(standalonePath, buildStandaloneOfflineHtml(), 'utf8');

// 6 & 7. Direct content JSON & D1 SQLite schema copies
const siteJsonCopy = path.join(OUT_DIR, 'site-content-snapshot.json');
fs.copyFileSync(path.join(REPO, 'site', 'content', 'site.json'), siteJsonCopy);
const schemaCopy = path.join(OUT_DIR, 'd1-schema.sql');
fs.copyFileSync(path.join(REPO, 'worker', 'migrations', '0001_schema.sql'), schemaCopy);

// 8. Compute SHA-256 manifest for every artifact
const commitSha = execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const files = fs.readdirSync(OUT_DIR)
  .filter((f) => f !== 'SHA256SUMS.txt' && f !== 'backup-manifest.json')
  .sort();

const entries = files.map((name) => {
  const full = path.join(OUT_DIR, name);
  const st = fs.statSync(full);
  return {
    file: name,
    bytes: st.size,
    sha256: sha256File(full),
  };
});

fs.writeFileSync(
  path.join(OUT_DIR, 'SHA256SUMS.txt'),
  entries.map((e) => `${e.sha256}  ${e.file}`).join('\n') + '\n',
  'utf8'
);

const manifest = {
  domain: 'yingrig.com',
  repository: 'DrThomasAger/yingrig-sangha',
  commitSha,
  generatedAt: new Date().toISOString(),
  domainRegistration: {
    registrar: 'Namecheap',
    registeredAt: '2026-12-26T17:56:15Z',
    expiresAt: '2036-12-26T17:56:15Z',
    transferLock: 'clientTransferProhibited',
  },
  artifactCount: entries.length,
  artifacts: entries,
};

fs.writeFileSync(path.join(OUT_DIR, 'backup-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ ok: true, outDir: OUT_DIR, commitSha, artifactCount: entries.length, artifacts: entries }, null, 2));
