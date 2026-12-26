// Yingrig Sangha Namecheap Shared Hosting (Node.js / Passenger) server.
// Reuses worker/src/index.js directly without duplicating any API or mailing logic.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/src/index.js';
import { createD1Database } from './d1-sqlite.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

export function loadDotEnv(envFilePath) {
  if (!envFilePath || !fs.existsSync(envFilePath)) return;
  const lines = fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

function createStaticAssets(siteDir) {
  const root = fs.realpathSync(path.resolve(siteDir));
  return {
    async fetch(request) {
      const url = new URL(request.url);
      let rel = '/';
      try {
        rel = decodeURIComponent(url.pathname);
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      if (rel.includes('\0') || /(^|\/)\.\.(\/|$)/.test(rel)) {
        return new Response('Forbidden', { status: 403 });
      }
      if (/\/\.[^/]+/.test(rel) && !rel.startsWith('/.well-known/')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (rel.endsWith('/')) rel += 'index.html';
      const candidate = path.resolve(root, '.' + rel);
      if (!candidate.startsWith(root + path.sep) && candidate !== root) {
        return new Response('Forbidden', { status: 403 });
      }

      let target = candidate;
      let isFallback = false;
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // SPA fallback for routes without a file extension, matching wrangler.jsonc not_found_handling
        if (!path.extname(rel)) {
          target = path.join(root, 'index.html');
          isFallback = true;
        } else {
          return new Response('Not found', { status: 404 });
        }
      }

      let realTarget;
      try {
        realTarget = fs.realpathSync(target);
      } catch {
        return new Response('Not found', { status: 404 });
      }
      if (realTarget !== root && !realTarget.startsWith(root + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      const ext = path.extname(realTarget).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const data = fs.readFileSync(realTarget);
      const noStore = isFallback || ext === '.html' || path.basename(realTarget) === 'config.js' || path.basename(realTarget) === 'site.json';
      const headers = {
        'content-type': mime,
        'cache-control': noStore ? 'no-cache, must-revalidate' : 'public, max-age=3600',
      };
      return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers });
    },
  };
}

export async function buildEnv(overrides = {}) {
  loadDotEnv(overrides.envFile || process.env.ENV_FILE || path.join(__dirname, '.env'));

  const siteDir = overrides.siteDir || process.env.SITE_DIR || path.join(REPO_ROOT, 'site');
  const migrationPath = overrides.migrationPath || process.env.MIGRATION_PATH || path.join(REPO_ROOT, 'worker/migrations/0001_schema.sql');
  const dbPath = overrides.dbPath || process.env.DB_PATH || path.join(__dirname, 'data/yingrig.sqlite');

  const DB = await createD1Database(dbPath, migrationPath);
  const ASSETS = createStaticAssets(siteDir);

  return {
    DB,
    ASSETS,
    ADMIN_EMAIL: overrides.ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? 'admin@yingrig.com',
    ADMIN_EMAILS: overrides.ADMIN_EMAILS ?? process.env.ADMIN_EMAILS ?? 'drthomasager@yingrig.com,contact@yingrig.com,admin@yingrig.com',
    ADMIN_PASSWORD: overrides.ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? '',
    MAIL_API_KEY: overrides.MAIL_API_KEY ?? process.env.MAIL_API_KEY ?? '',
    SITE_ORIGIN: overrides.SITE_ORIGIN ?? process.env.SITE_ORIGIN ?? 'https://yingrig.com,https://www.yingrig.com,https://drthomasager.github.io',
    PUBLIC_URL: overrides.PUBLIC_URL ?? process.env.PUBLIC_URL ?? 'https://yingrig.com',
    SEND_BATCH: overrides.SEND_BATCH ?? process.env.SEND_BATCH ?? '',
    IP_HOURLY_LIMIT: overrides.IP_HOURLY_LIMIT ?? process.env.IP_HOURLY_LIMIT ?? '60',
    LOGIN_HOURLY_LIMIT: overrides.LOGIN_HOURLY_LIMIT ?? process.env.LOGIN_HOURLY_LIMIT ?? '30',
    CRON_SECRET: overrides.CRON_SECRET ?? process.env.CRON_SECRET ?? '',
    ALLOW_TEST_SCHEDULED: overrides.ALLOW_TEST_SCHEDULED ?? process.env.ALLOW_TEST_SCHEDULED ?? '',
  };
}

const SECURITY_HEADERS = Object.freeze({
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'x-permitted-cross-domain-policies': 'none',
  'cross-origin-opener-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self' https://api.github.com https://yingrig.com https://www.yingrig.com https://drthomasager.github.io;",
});

const MAX_BODY_BYTES = 25 * 1024 * 1024;

function readNodeBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on('data', (c) => {
      if (rejected) return;
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        rejected = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!rejected) resolve(Buffer.concat(chunks)); });
    req.on('error', (err) => { if (!rejected) reject(err); });
  });
}

export async function createAppServer(overrides = {}) {
  const env = await buildEnv(overrides);
  const pending = new Set();
  const ctx = {
    waitUntil(promise) {
      const p = Promise.resolve(promise).catch((err) => console.error('waitUntil error:', err));
      pending.add(p);
      p.finally(() => pending.delete(p));
    },
    passThroughOnException() {},
  };

  const server = http.createServer(async (req, res) => {
    try {
      const proto = (req.headers['x-forwarded-proto'] || 'http').toString().split(',')[0].trim();
      const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').toString().split(',')[0].trim();
      const urlStr = `${proto}://${host}${req.url || '/'}`;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else {
          headers.set(k, v);
        }
      }
      if (!headers.get('cf-connecting-ip')) {
        const fwd = headers.get('x-forwarded-for');
        const ip = (fwd ? fwd.split(',')[0].trim() : '') || headers.get('x-real-ip') || req.socket?.remoteAddress || 'local';
        headers.set('cf-connecting-ip', ip);
      }

      const method = (req.method || 'GET').toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      let body;
      if (hasBody) {
        try {
          body = await readNodeBody(req);
        } catch (err) {
          if (err && err.statusCode === 413) {
            res.statusCode = 413;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            return;
          }
          throw err;
        }
      }
      const webReq = new Request(urlStr, { method, headers, body: hasBody && body.length ? body : undefined });
      const parsedUrl = new URL(urlStr);

      let webRes;
      if (parsedUrl.pathname === '/__scheduled') {
        const allowedTest = env.ALLOW_TEST_SCHEDULED === '1' || env.ALLOW_TEST_SCHEDULED === 'true';
        const secretOk = Boolean(env.CRON_SECRET) && (headers.get('x-cron-secret') === env.CRON_SECRET || parsedUrl.searchParams.get('secret') === env.CRON_SECRET);
        if (!allowedTest && !secretOk) {
          webRes = new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), {
            status: 403,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          });
        } else {
          await worker.scheduled({ cron: parsedUrl.searchParams.get('cron') || '*/5 * * * *' }, env, ctx);
          webRes = new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          });
        }
      } else {
        webRes = await worker.fetch(webReq, env, ctx);
      }

      res.statusCode = webRes.status;
      for (const [sk, sv] of Object.entries(SECURITY_HEADERS)) {
        res.setHeader(sk, sv);
      }
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      if (method === 'HEAD' || webRes.body === null) {
        res.end();
      } else {
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
      }
    } catch (err) {
      console.error('Server error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: err?.message || 'Internal server error' }));
      }
    }
  });

  server.on('close', () => {
    try {
      env.DB.close();
    } catch {}
  });

  return { server, env, ctx };
}

export async function startServer(overrides = {}) {
  const { server, env } = await createAppServer(overrides);
  const port = overrides.port ?? process.env.PORT ?? 3000;
  const host = overrides.host ?? process.env.HOST ?? '127.0.0.1';
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    if (typeof port === 'string' && port.startsWith('/')) {
      server.listen(port, resolve);
    } else if (process.env.PASSENGER_APP_ENV || process.env.IN_PASSENGER) {
      server.listen(port, resolve);
    } else {
      server.listen(Number(port), host, resolve);
    }
  });
  console.log(`Yingrig Sangha server listening on ${host}:${port} (driver: ${env.DB.driver})`);
  return { server, env };
}

// Run directly when executed via `node server.mjs`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
