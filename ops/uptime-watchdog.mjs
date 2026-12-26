#!/usr/bin/env node
// Yingrig.com 24/7 Uptime, SSL Expiry, Security Headers & 5-Language Watchdog (2026-2036)

import tls from 'node:tls';

const BASE = (process.env.YINGRIG_URL || 'https://yingrig.com').replace(/\/+$/, '');
const HOST = new URL(BASE).hostname;
const MIN_SSL_DAYS = Number(process.env.MIN_SSL_DAYS || 21);

function checkSsl(hostname) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host: hostname, port: 443, servername: hostname, timeout: 8000 }, () => {
      const cert = sock.getPeerCertificate();
      sock.end();
      if (!cert || !cert.valid_to) return resolve({ ok: false, error: 'No peer certificate' });
      const exp = new Date(cert.valid_to);
      const daysLeft = Math.floor((exp.getTime() - Date.now()) / 86400000);
      resolve({
        ok: daysLeft >= MIN_SSL_DAYS,
        subject: cert.subject?.CN || '',
        issuer: cert.issuer?.O || cert.issuer?.CN || '',
        validTo: exp.toISOString(),
        daysLeft,
      });
    });
    sock.on('error', (e) => resolve({ ok: false, error: String(e.message || e) }));
    sock.on('timeout', () => { sock.destroy(); resolve({ ok: false, error: 'TLS timeout' }); });
  });
}

async function checkUrl(url, expectText = '') {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    const body = await res.text();
    const textOk = !expectText || body.includes(expectText);
    return {
      ok: res.status === 200 && textOk,
      status: res.status,
      hsts: Boolean(res.headers.get('strict-transport-security')),
      nosniff: res.headers.get('x-content-type-options') === 'nosniff',
      frameOptions: res.headers.get('x-frame-options') || '',
      hasExpectedText: textOk,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

const ssl = await checkSsl(HOST);
const home = await checkUrl(`${BASE}/`, 'Yingrig Sangha');
const health = await checkUrl(`${BASE}/api/health`, '"ok":true');
const langs = {};
for (const l of ['nl', 'fi', 'de', 'sv']) {
  langs[l] = await checkUrl(`${BASE}/?lang=${l}`, 'Yingrig Sangha');
}
const mirror = await checkUrl('https://drthomasager.github.io/yingrig-sangha/', 'Yingrig Sangha');
const staticFailoverMirror = await checkUrl('https://drthomasager.github.io/yingrig-com-static-mirror/', 'Yingrig Sangha');

const report = {
  checkedAt: new Date().toISOString(),
  target: BASE,
  ssl,
  home,
  health,
  languages: langs,
  githubPagesMirror: mirror,
  staticFailoverMirror,
  allPrimaryOk: Boolean(ssl.ok && home.ok && health.ok && Object.values(langs).every((x) => x.ok)),
};

console.log(JSON.stringify(report, null, 2));
if (process.argv.includes('--strict') && !report.allPrimaryOk) process.exit(1);
