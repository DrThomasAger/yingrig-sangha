// Universal permanent server runtime for yingrig.com wrapping worker/src/index.js verbatim.
// Runs identically on Namecheap Shared Hosting (Passenger), Google Cloud Run, Docker, or any Node 22+ host.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/src/index.js';
import { openD1Sqlite } from './d1-sqlite.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function createAssetsFetcher(siteDir) {
  const realSite = fs.realpathSync(siteDir);
  return {
    async fetch(request) {
      const url = new URL(request.url);
      let reqPath;
      try {
        reqPath = decodeURIComponent(url.pathname);
      } catch {
        return new Response('Malformed path', { status: 400 });
      }
      if (reqPath.includes('\0') || /(^|\/)\.\.(\/|$)/.test(reqPath)) {
        return new Response('Forbidden', { status: 403 });
      }
      // Block hidden dotfiles except .well-known/
      if (/\/\.[^/]+/.test(reqPath) && !reqPath.startsWith('/.well-known/')) {
        return new Response('Forbidden', { status: 403 });
      }
      const rel = reqPath.replace(/^\/+/, '');
      let target = path.resolve(realSite, rel || 'index.html');
      if (reqPath.endsWith('/')) target = path.join(target, 'index.html');
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // Single-page-application fallback only for extensionless routes
        if (!path.extname(rel)) target = path.join(realSite, 'index.html');
        else return new Response('Not found', { status: 404 });
      }
      let realTarget;
      try {
        realTarget = fs.realpathSync(target);
      } catch {
        return new Response('Not found', { status: 404 });
      }
      if (realTarget !== realSite && !realTarget.startsWith(realSite + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const ext = path.extname(realTarget).toLowerCase();
      const body = request.method === 'HEAD' ? null : fs.readFileSync(realTarget);
      const cache = ext === '.html' || ext === '.json'
        ? 'public, max-age=120'
        : 'public, max-age=86400';
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': MIME[ext] || 'application/octet-stream',
          'cache-control': cache,
        },
      });
    },
  };
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function createYingrigServer(opts = {}) {
  const siteDir = path.resolve(opts.siteDir || path.join(REPO_ROOT, 'site'));
  const migrationsDir = path.resolve(opts.migrationsDir || path.join(REPO_ROOT, 'worker', 'migrations'));
  const dataDir = path.resolve(opts.dataDir || process.env.YINGRIG_DATA_DIR || path.join(REPO_ROOT, 'data'));
  const dbPath = path.resolve(opts.dbPath || process.env.YINGRIG_DB_PATH || path.join(dataDir, 'yingrig-sangha.sqlite'));
  const backupDir = path.resolve(opts.backupDir || process.env.YINGRIG_BACKUP_DIR || path.join(dataDir, 'backups'));

  const db = openD1Sqlite(dbPath, migrationsDir);
  const assets = createAssetsFetcher(siteDir);

  const env = {
    DB: db,
    ASSETS: assets,
    ADMIN_EMAIL: opts.adminEmail || process.env.ADMIN_EMAIL || 'admin@yingrig.com',
    ADMIN_EMAILS: opts.adminEmails || process.env.ADMIN_EMAILS || (opts.adminEmail ? opts.adminEmail : 'drthomasager@yingrig.com,contact@yingrig.com,admin@yingrig.com'),
    ADMIN_PASSWORD: opts.adminPassword || process.env.ADMIN_PASSWORD || '',
    MAIL_API_KEY: opts.mailApiKey || process.env.MAIL_API_KEY || '',
    PUBLIC_URL: opts.publicUrl || process.env.PUBLIC_URL || 'https://yingrig.com',
    SITE_ORIGIN: opts.siteOrigin || process.env.SITE_ORIGIN || 'https://yingrig.com,https://www.yingrig.com,https://drthomasager.github.io',
    SEND_BATCH: opts.sendBatch || process.env.SEND_BATCH || '40',
    IP_HOURLY_LIMIT: opts.ipHourlyLimit || process.env.IP_HOURLY_LIMIT || '60',
  };

  function runLocalBackup(label = 'auto') {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupDir, `yingrig-db-${label}-${stamp}.sqlite`);
    db.hotBackupTo(dest);
    const sha256 = sha256File(dest);
    fs.writeFileSync(dest + '.sha256', `${sha256}  ${path.basename(dest)}\n`);
    // Retain latest 30 rolling local SQLite hot backups
    const all = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite')).sort();
    while (all.length > 30) {
      const old = all.shift();
      try { fs.unlinkSync(path.join(backupDir, old)); } catch {}
      try { fs.unlinkSync(path.join(backupDir, old + '.sha256')); } catch {}
    }
    return { dest, sha256 };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      const host = req.headers.host || '127.0.0.1';
      const fullUrl = `${proto}://${host}${req.url || '/'}`;

      const chunks = [];
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 25 * 1024 * 1024) {
            res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
          }
          chunks.push(chunk);
        }
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }
      if (!headers.has('cf-connecting-ip') && req.socket?.remoteAddress) {
        headers.set('cf-connecting-ip', req.socket.remoteAddress);
      }
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const webReq = new Request(fullUrl, { method: req.method, headers, body });

      const pending = [];
      const ctx = { waitUntil(p) { pending.push(Promise.resolve(p).catch(() => {})); } };

      const webResp = await worker.fetch(webReq, env, ctx);
      const outHeaders = {};
      webResp.headers.forEach((val, key) => { outHeaders[key] = val; });
      res.writeHead(webResp.status, outHeaders);
      if (req.method === 'HEAD') {
        res.end();
      } else {
        const buf = Buffer.from(await webResp.arrayBuffer());
        res.end(buf);
      }
      if (pending.length) await Promise.allSettled(pending);
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
    }
  });

  let cronTimer = null;
  let backupTimer = null;

  return {
    server,
    db,
    env,
    runLocalBackup,
    async runScheduled() {
      await worker.scheduled({}, env, { waitUntil() {} });
    },
    startCron() {
      if (!cronTimer) {
        cronTimer = setInterval(() => {
          worker.scheduled({}, env, { waitUntil() {} }).catch(() => {});
        }, 5 * 60 * 1000);
        cronTimer.unref?.();
      }
      if (!backupTimer) {
        backupTimer = setInterval(() => {
          try { runLocalBackup('daily'); } catch {}
        }, 24 * 60 * 60 * 1000);
        backupTimer.unref?.();
      }
    },
    close() {
      if (cronTimer) clearInterval(cronTimer);
      if (backupTimer) clearInterval(backupTimer);
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      });
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  const app = createYingrigServer();
  app.startCron();
  app.server.listen(port, host, () => {
    console.log(`Yingrig Sangha permanent server listening on http://${host}:${port} (DB: ${app.db.path})`);
  });
}
