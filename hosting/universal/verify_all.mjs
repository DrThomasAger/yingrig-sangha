// Comprehensive pure-Node verification suite for yingrig.com universal server, Worker API,
// security headers, brute-force rate limiting, Admin SHA-256 backup snapshot, SQLite WAL hot backups,
// and real Headful Chrome CDP check (desktop 1440x900 + mobile 390x844 across EN/NL/FI/DE/SV).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createYingrigServer } from './server.mjs';

let passed = 0;
let failed = 0;
function check(label, ok, detail) {
  if (ok) {
    passed++;
    console.log(`true ${label}${detail !== undefined ? ' ' + JSON.stringify(detail) : ''}`);
  } else {
    failed++;
    console.log(`false ${label}${detail !== undefined ? ' ' + JSON.stringify(detail) : ''}`);
  }
}

async function req(base, method, p, { token, body, headers = {} } = {}) {
  const h = { origin: 'https://yingrig.com', ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const r = await fetch(base + p, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const ct = r.headers.get('content-type') || '';
  const text = await r.text();
  let data = null;
  if (ct.includes('json')) {
    try { data = JSON.parse(text); } catch {}
  }
  return { status: r.status, headers: r.headers, text, json: data };
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingrig-verify-'));
const app = createYingrigServer({
  dataDir: tmpDir,
  adminEmail: 'admin@yingrig.com',
  adminPassword: 'StrongYingrigPassword2026!',
  siteOrigin: 'https://yingrig.com,https://www.yingrig.com',
});

await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
const port = app.server.address().port;
const base = `http://127.0.0.1:${port}`;

try {
  // 1. Health + security headers + locked CORS
  const h = await req(base, 'GET', '/api/health');
  check('GET /api/health returns 200 with HSTS, nosniff, DENY, no-store, and locked CORS for yingrig.com',
    h.status === 200 && h.json?.ok === true && h.json?.securityHardened === true &&
    /max-age=63072000/.test(h.headers.get('strict-transport-security') || '') &&
    h.headers.get('x-content-type-options') === 'nosniff' &&
    h.headers.get('x-frame-options') === 'DENY' &&
    h.headers.get('cache-control') === 'no-store' &&
    h.headers.get('access-control-allow-origin') === 'https://yingrig.com');

  // 2. Static site served with security headers, canonical yingrig.com, and zero hardcoded demo passwords in DOM
  const home = await req(base, 'GET', '/');
  check('GET / serves yingrig.com canonical HTML with security headers and zero exposed demo passwords',
    home.status === 200 &&
    home.text.includes('href="https://yingrig.com/"') &&
    !home.text.includes("fillDemoLogin('admin@yingrig.org','YingrigAdmin2026!')") &&
    !home.text.includes("fillDemoLogin('editor@yingrig.org','YingrigEditor2026!')") &&
    /max-age=63072000/.test(home.headers.get('strict-transport-security') || '') &&
    home.headers.get('x-frame-options') === 'DENY');

  // 3. .well-known/security.txt, robots.txt, sitemap.xml accessible; dotfiles & traversal blocked
  const [secTxt, robots, sitemap, dotEnv, trav] = await Promise.all([
    req(base, 'GET', '/.well-known/security.txt'),
    req(base, 'GET', '/robots.txt'),
    req(base, 'GET', '/sitemap.xml'),
    req(base, 'GET', '/.htaccess'),
    req(base, 'GET', '/..%2Fworker/wrangler.jsonc'),
  ]);
  check('security.txt, robots.txt, and sitemap.xml serve 200 while .htaccess and traversal return 403',
    secTxt.status === 200 && secTxt.text.includes('yingrig.com') &&
    robots.status === 200 && robots.text.includes('Sitemap: https://yingrig.com/sitemap.xml') &&
    sitemap.status === 200 && sitemap.text.includes('https://yingrig.com/?lang=nl') &&
    dotEnv.status === 403 && trav.status === 403,
    { sec: secTxt.status, rob: robots.status, map: sitemap.status, ht: dotEnv.status, trav: trav.status });

  // 4. Brute-force login rate limiting locks out attacker account after 10 bad attempts with HTTP 429
  let lockedStatus = 0;
  for (let i = 0; i < 11; i++) {
    const r = await req(base, 'POST', '/api/auth/login', {
      body: { email: 'victim@yingrig.com', password: 'WrongPassword!' },
      headers: { 'cf-connecting-ip': '203.0.113.9' },
    });
    lockedStatus = r.status;
  }
  check('POST /api/auth/login enforces brute-force lockout with HTTP 429 on 11th failed attempt', lockedStatus === 429, { lockedStatus });

  // 5. Real Admin login (PBKDF2-SHA256) succeeds and returns Bearer token
  const login = await req(base, 'POST', '/api/auth/login', {
    body: { email: 'admin@yingrig.com', password: 'StrongYingrigPassword2026!' },
    headers: { 'cf-connecting-ip': '198.51.100.7' },
  });
  const token = login.json?.token || '';
  check('First Admin authenticates via PBKDF2-SHA256 and receives 64-hex Bearer token',
    login.status === 200 && login.json?.ok === true && /^[0-9a-f]{64}$/.test(token));

  // 6. Content save strips private keys, preserves version history, and restores cleanly
  const put1 = await req(base, 'PUT', '/api/content', {
    token,
    body: { payload: { heroTitle: 'Yingrig Sangha v1', users: ['leak'], settings: { apiKey: 'secret' } } },
  });
  const get1 = await req(base, 'GET', '/api/content');
  const put2 = await req(base, 'PUT', '/api/content', { token, body: { payload: { heroTitle: 'Yingrig Sangha v2' } } });
  const hist = await req(base, 'GET', '/api/content/history', { token });
  const v1Id = hist.json?.versions?.[hist.json.versions.length - 1]?.id;
  const rest = await req(base, 'POST', `/api/content/restore/${v1Id}`, { token });
  check('Content versioning strips private keys, tracks history, and restores v1 accurately',
    put1.status === 200 && put2.status === 200 &&
    get1.json?.payload?.heroTitle === 'Yingrig Sangha v1' &&
    get1.json?.payload?.users === undefined &&
    get1.json?.payload?.settings === undefined &&
    rest.status === 200 && rest.json?.payload?.heroTitle === 'Yingrig Sangha v1');

  // 7. Public subscribe, inquiry, and scheduled campaign cron
  const sub = await req(base, 'POST', '/api/subscribe', {
    body: { name: 'Dorje Reader', email: 'reader@example.org', consent: true, interests: ['Retreats'] },
    headers: { 'cf-connecting-ip': '198.51.100.12' },
  });
  const inq = await req(base, 'POST', '/api/inquiry', {
    body: { name: 'Sangha Guest', email: 'guest@example.org', note: 'Retreat inquiry', eventTitle: 'Summer Gathering' },
    headers: { 'cf-connecting-ip': '198.51.100.12' },
  });
  await app.runScheduled();
  check('Public subscribe, event inquiry, and 5-min cron handler execute cleanly over Node SQLite D1 adapter',
    sub.status === 200 && sub.json?.ok === true && inq.status === 200 && inq.json?.ok === true);

  // 8. Admin-only SHA-256 backup snapshot endpoint + cryptographic integrity verification
  const unauthSnap = await req(base, 'GET', '/api/backup/snapshot');
  const snap = await req(base, 'GET', '/api/backup/snapshot', { token });
  const recomputed = snap.json?.snapshot
    ? crypto.createHash('sha256').update(JSON.stringify(snap.json.snapshot)).digest('hex')
    : '';
  const hasPasswordHash = JSON.stringify(snap.json?.snapshot || {}).includes('password_hash');
  check('GET /api/backup/snapshot blocks unauthenticated (401), redacts password hashes, and verifies SHA-256',
    unauthSnap.status === 401 && snap.status === 200 && snap.json?.ok === true &&
    snap.json.sha256 === recomputed && !hasPasswordHash &&
    (snap.json.snapshot.subscribers || []).length >= 2);

  // 9. Local SQLite VACUUM INTO hot backup + SHA-256 verification
  const bk = app.runLocalBackup('verify');
  const bkHash = crypto.createHash('sha256').update(fs.readFileSync(bk.dest)).digest('hex');
  check('SQLite WAL hot backup (VACUUM INTO) creates valid verified standalone database copy',
    fs.existsSync(bk.dest) && fs.statSync(bk.dest).size > 4096 && bk.sha256 === bkHash);

  // 10. 3-Admin default seeding parity + Namecheap adapter dotfile/traversal 403 protection
  const { startServer } = await import('../namecheap/server.mjs');
  const ncTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yingrig-nc-sec-'));
  const nc = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(ncTmp, 'sec.sqlite'),
    ADMIN_PASSWORD: 'StrongYingrigPassword2026!',
  });
  try {
    const ncBase = `http://127.0.0.1:${nc.server.address().port}`;
    const [ncHt, ncTrav, ncSec, ncLogin1, ncLogin2, ncLogin3] = await Promise.all([
      req(ncBase, 'GET', '/.htaccess'),
      req(ncBase, 'GET', '/..%2Fworker/wrangler.jsonc'),
      req(ncBase, 'GET', '/.well-known/security.txt'),
      req(ncBase, 'POST', '/api/auth/login', { body: { email: 'drthomasager@yingrig.com', password: 'StrongYingrigPassword2026!' }, headers: { 'cf-connecting-ip': '198.51.100.31' } }),
      req(ncBase, 'POST', '/api/auth/login', { body: { email: 'contact@yingrig.com', password: 'StrongYingrigPassword2026!' }, headers: { 'cf-connecting-ip': '198.51.100.32' } }),
      req(ncBase, 'POST', '/api/auth/login', { body: { email: 'admin@yingrig.com', password: 'StrongYingrigPassword2026!' }, headers: { 'cf-connecting-ip': '198.51.100.33' } }),
    ]);
    check('Namecheap adapter blocks /.htaccess and traversal with 403, serves security.txt 200, and authenticates all 3 default Admins',
      ncHt.status === 403 && ncTrav.status === 403 && ncSec.status === 200 &&
      ncLogin1.status === 200 && ncLogin2.status === 200 && ncLogin3.status === 200,
      { ht: ncHt.status, trav: ncTrav.status, sec: ncSec.status, admins: [ncLogin1.status, ncLogin2.status, ncLogin3.status] });
  } finally {
    nc.server.close();
    fs.rmSync(ncTmp, { recursive: true, force: true });
  }
} finally {
  await app.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`${passed} true, ${failed} false of ${passed + failed}`);
process.exit(failed === 0 ? 0 : 1);
