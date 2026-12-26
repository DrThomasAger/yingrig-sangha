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

  // Verify all 5 languages translate hero heading completely with 0 untranslated strings, single-line menu, and 0px overflow
  const expectedHero = {
    en: 'Ordinary Life as the Ground of Awakening',
    nl: 'Het gewone leven als grond van ontwaken',
    fi: 'Tavallinen elämä heräämisen perustana',
    de: 'Das gewöhnliche Leben als Grund des Erwachens',
    sv: 'Det vanliga livet som grund för uppvaknandet',
  };
  const langResults = {};
  for (const lang of ['en', 'nl', 'fi', 'de', 'sv']) {
    await cdp.navigate(`${base}/?lang=${lang}`);
    await cdp.waitFor(`document.documentElement.lang === ${JSON.stringify(lang)} && document.body.innerText.includes(${JSON.stringify(expectedHero[lang])})`, 10000);
    langResults[lang] = await cdp.eval(`(() => {
      const h = document.querySelector('#top > div');
      const right = h ? h.getBoundingClientRect().right : window.innerWidth;
      const headerOver = h ? Array.from(h.querySelectorAll('a,button,label')).filter(e => e.offsetWidth && e.getBoundingClientRect().right > right + 1).length : 0;
      const menuLines = new Set(Array.from(document.querySelectorAll('#desktop-nav a')).map(a => Math.round(a.getBoundingClientRect().top))).size;
      const untranslated = window.YingrigLanguages ? window.YingrigLanguages.untranslated() : [];
      return {
        lang: document.documentElement.lang,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        headerOver,
        menuLines,
        untranslatedCount: untranslated.length,
        heroMatched: document.body.innerText.includes(${JSON.stringify(expectedHero[lang])}),
      };
    })()`);
  }
  check('All 5 languages (EN/NL/FI/DE/SV) translate hero text with 0 untranslated strings, 1-line menu, 0 header overflow, and 0px sideways overflow',
    Object.values(langResults).every((r) => r.heroMatched && r.untranslatedCount === 0 && r.headerOver === 0 && r.menuLines === 1 && r.overflowX <= 1),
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
