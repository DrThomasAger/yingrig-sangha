// Real headful Chrome CDP verification of hardened yingrig.com universal server (desktop 1440x900 + mobile 390x844, EN/NL/FI/DE/SV).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createYingrigServer } from './server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const cdpDriverPath = process.env.CDP_DRIVER_PATH || path.resolve(__dirname, '../../../smile-client/lib/headful-cdp-driver.js');
const { launchHeadfulChrome } = require(cdpDriverPath);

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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingrig-headful-'));
const app = createYingrigServer({
  dataDir: tmpDir,
  adminEmail: 'admin@yingrig.com',
  adminPassword: 'StrongYingrigPassword2026!',
  siteOrigin: 'http://127.0.0.1,https://yingrig.com',
});
await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${app.server.address().port}`;
const chrome = await launchHeadfulChrome({ width: 1440, height: 900 });

try {
  const { cdp } = chrome;

  await cdp.navigate(`${base}/`);
  await cdp.waitFor(`Boolean(window.__CMS__ && window.__CMS__.serverMode && (document.body.innerText || '').trim().length > 1000)`, 12000);
  const desktop = await cdp.eval(`(() => ({
    title: document.title,
    serverMode: Boolean(window.__CMS__ && window.__CMS__.serverMode),
    canonical: document.querySelector('link[rel="canonical"]')?.href || '',
    hasDemoPwdInDom: document.body.innerHTML.includes('YingrigAdmin2026!'),
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    textLen: (document.body.innerText || '').trim().length,
  }))()`);
  check('Desktop 1440x900 renders live yingrig.com server with canonical URL, serverMode ON, zero demo passwords in DOM, and 0px overflow',
    desktop.title.includes('Yingrig') && desktop.serverMode &&
    desktop.canonical === 'https://yingrig.com/' &&
    !desktop.hasDemoPwdInDom && desktop.overflowX <= 1 && desktop.textLen > 1000,
    desktop);

  // Verify all 5 languages load cleanly
  const langResults = {};
  for (const lang of ['en', 'nl', 'fi', 'de', 'sv']) {
    await cdp.navigate(`${base}/?lang=${lang}`);
    await cdp.waitFor(`Boolean(document.querySelector('h1') && (document.querySelector('h1').textContent || '').trim().length > 0)`, 10000);
    langResults[lang] = await cdp.eval(`(() => ({
      lang: document.documentElement.lang,
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      h1: (document.querySelector('h1')?.textContent || '').trim().slice(0, 40),
    }))()`);
  }
  check('All 5 languages (EN/NL/FI/DE/SV) render with 0px desktop horizontal overflow',
    Object.values(langResults).every((r) => r.overflowX <= 1 && r.h1.length > 0),
    langResults);

  // Mobile 390x844
  await cdp.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.navigate(`${base}/`);
  await cdp.waitFor(`window.innerWidth <= 390 && (document.body.innerText || '').trim().length > 1000`, 10000);
  const mobile = await cdp.eval(`(() => ({
    iw: window.innerWidth,
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  }))()`);
  check('Mobile 390x844 renders yingrig.com with 0px horizontal overflow', mobile.overflowX <= 1, mobile);

  check('Zero uncaught JS page errors during full headful Chrome session', cdp.pageErrors.length === 0, { pageErrors: cdp.pageErrors });
} finally {
  await chrome.close();
  await app.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`${passed} true, ${failed} false of ${passed + failed}`);
process.exit(failed === 0 ? 0 : 1);
