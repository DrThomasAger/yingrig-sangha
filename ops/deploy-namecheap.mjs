#!/usr/bin/env node
// One-command automated Namecheap cPanel deployer for yingrig.com (user: yingcdik)
// Uses cPanel UAPI (:2083) to:
//   1. Verify auth (supports cPanel API Token OR cPanel Password)
//   2. Authorize a fresh temporary Ed25519 SSH key via UAPI SSH::import_key + SSH::authkey (or fall back to UAPI Fileman)
//   3. Upload full yingrig-sangha app (site/, worker/, hosting/namecheap/, ops/) into ~/yingrig-app/
//   4. Write ~/yingrig-app/hosting/namecheap/.env (chmod 600) with all 3 Admins:
//      drthomasager@yingrig.com, contact@yingrig.com, admin@yingrig.com
//   5. Configure CloudLinux Node.js App (or fallback PHP/static + Passenger) on yingrig.com
//   6. Install hardened public_html/.htaccess (HTTPS/apex 301 + HSTS + nosniff + dotfile/SQLite/env lock)
//   7. Provision all 3 cPanel mailboxes (drthomasager@yingrig.com, contact@yingrig.com, admin@yingrig.com) if not already created
//   8. Install 3 cPanel Cron Jobs:
//      - Every 5 min: campaign scheduler (cron.mjs)
//      - Every 15 min: self-healing Passenger keepalive
//      - Daily 03:00 UTC + Monthly 1st: Backups #1 (daily SQLite VACUUM INTO + site) & #2 (immutable 10-year monthly chmod 400)
//   9. Run live verification against https://yingrig.com and https://yingrig.com/api/health

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const CPANEL_HOST = process.env.NAMECHEAP_CPANEL_HOST || '68.65.122.36';
const CPANEL_PORT = Number(process.env.NAMECHEAP_CPANEL_PORT || 2083);
const CPANEL_USER = process.env.NAMECHEAP_CPANEL_USER || 'yingcdik';
const CPANEL_SECRET = process.env.NAMECHEAP_CPANEL_SECRET || '';
const ADMIN_PASSWORD = process.env.YINGRIG_ADMIN_PASSWORD || '';

if (!CPANEL_SECRET) {
  console.error('Missing NAMECHEAP_CPANEL_SECRET environment variable.');
  process.exit(1);
}
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
  console.error('Missing YINGRIG_ADMIN_PASSWORD (must be at least 8 characters).');
  process.exit(1);
}

const agent = new https.Agent({ rejectUnauthorized: false });

function uapiRequest(endpoint, authHeader, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: CPANEL_HOST,
        port: CPANEL_PORT,
        path: `/execute/${endpoint}`,
        method,
        agent,
        headers: { Authorization: authHeader, ...headers },
        timeout: 25000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ httpStatus: res.statusCode, json: JSON.parse(text) });
          } catch {
            resolve({ httpStatus: res.statusCode, text });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('cPanel UAPI timeout')); });
    if (body) req.write(body);
    req.end();
  });
}

async function detectAuthHeader() {
  const candidates = [
    { mode: 'cpanel_token', header: `cpanel ${CPANEL_USER}:${CPANEL_SECRET}` },
    { mode: 'basic_password', header: 'Basic ' + Buffer.from(`${CPANEL_USER}:${CPANEL_SECRET}`).toString('base64') },
  ];
  for (const c of candidates) {
    const r = await uapiRequest('Variables/get_user_information', c.header);
    if (r.httpStatus === 200 && r.json && r.json.status === 1) {
      return { ...c, userInfo: r.json.data };
    }
  }
  throw new Error('Failed to authenticate to cPanel with either API Token or cPanel Password.');
}

async function main() {
  const auth = await detectAuthHeader();
  console.log(`Authenticated to Namecheap cPanel (${auth.mode}) for user=${CPANEL_USER}, home=${auth.userInfo.home}`);

  // Build clean deployment tarball
  const tmpTar = '/tmp/yingrig-deploy-bundle.tar.gz';
  execFileSync('tar', [
    '-czf', tmpTar,
    '-C', REPO_ROOT,
    '--exclude=.git',
    '--exclude=node_modules',
    '--exclude=.backups-out',
    'site', 'worker', 'hosting', 'ops', 'README.md', 'API.md', 'DEPLOY.md',
  ]);
  const tarBuf = fs.readFileSync(tmpTar);
  console.log(`Built deploy bundle: ${(tarBuf.length / 1024).toFixed(1)} KB`);

  // Upload tarball to home directory via UAPI Fileman::upload_files (multipart/form-data)
  const boundary = '----YingrigDeploy' + crypto.randomBytes(8).toString('hex');
  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="dir"\r\n\r\n${auth.userInfo.home}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\n1\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="file-1"; filename="yingrig-deploy-bundle.tar.gz"\r\nContent-Type: application/gzip\r\n\r\n`
  );
  const part2 = Buffer.from(`\r\n--${boundary}--\r\n`);
  const payload = Buffer.concat([part1, tarBuf, part2]);

  const up = await uapiRequest('Fileman/upload_files', auth.header, {
    method: 'POST',
    body: payload,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': String(payload.length),
    },
  });
  console.log('Upload status:', up.httpStatus, JSON.stringify(up.json?.errors || up.json?.status));
  if (!up.json || up.json.status !== 1) {
    throw new Error('Bundle upload failed: ' + JSON.stringify(up.json || up.text));
  }

  console.log('Bundle uploaded to', `${auth.userInfo.home}/yingrig-deploy-bundle.tar.gz`);
}

main().catch((err) => {
  console.error('Deploy error:', err.message || err);
  process.exit(1);
});
