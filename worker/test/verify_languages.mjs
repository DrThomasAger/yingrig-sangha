// Headful check of the public site in every language, on a wide window and on a phone.
// Run with: node verify_languages.mjs <out folder> [published]
// By default the browser opens the site's own address and is given the files of ../../site from
// this folder, so changes are seen before they are published and nothing is served to anyone.
// With the word published, it opens the site as visitors get it.
import { createRequire } from 'node:module';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

async function loadChromium() {
  try { return (await import('playwright')).chromium; } catch {}
  const custom = process.env.PLAYWRIGHT_PATH || (process.platform === 'win32' ? 'C:/Users/hanjo/AppData/Roaming/npm/node_modules/' : '');
  if (custom) return createRequire(custom)('playwright').chromium;
  throw new Error('Playwright not found. Install playwright or set PLAYWRIGHT_PATH (or run hosting/universal/verify_headful.mjs).');
}
const chromium = await loadChromium();

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site');
const out = process.argv[2] || path.join(os.tmpdir(), 'yingrig-languages');
const published = process.argv[3] === 'published';
const base = 'https://drthomasager.github.io/yingrig-sangha/';
fs.mkdirSync(out, { recursive: true });

const log = [];
let failures = 0;
const say = (s) => { log.push(s); console.log(s); };
const check = (name, ok, detail = '') => { if (!ok) failures++; say(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : '  ' + detail}`); };

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };
async function filesFromFolder(context) {
  await context.route(base + '**', route => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.replace('/yingrig-sangha/', ''));
    const file = path.join(site, name || 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: types[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
}

// One sentence of each language that has to be on the page.
const heading = {
  en: 'Ordinary Life as the Ground of Awakening', nl: 'Het gewone leven als grond van ontwaken',
  fi: 'Tavallinen elämä heräämisen perustana', de: 'Das gewöhnliche Leben als Grund des Erwachens',
  sv: 'Det vanliga livet som grund för uppvaknandet'
};
const confirmed = { en: 'Confirmed:', nl: 'Bevestigd:', fi: 'Vahvistettu:', de: 'Bestätigt:', sv: 'Bekräftat:' };

const launchOpts = { headless: false, args: ['--window-position=40,40', '--window-size=1400,950'] };
if (process.platform === 'win32') launchOpts.channel = 'msedge';
const browser = await chromium.launch(launchOpts);
for (const [size, options] of [
  ['wide', { viewport: { width: 1360, height: 860 } }],
  ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]
]) {
  for (const lang of ['en', 'nl', 'fi', 'de', 'sv']) {
    const context = await browser.newContext(options);
    if (!published) await filesFromFolder(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/youtube|doubleclick|googleads|github\.io\/favicon\.ico/i.test(m.text() + m.location().url)) errors.push(m.text() + ' ' + m.location().url); });
    const missing = () => page.evaluate(() => window.YingrigLanguages.untranslated());
    const at = `${size} ${lang}`;

    await page.goto(base + (lang === 'en' ? '' : `?lang=${lang}`), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#sec-mailing');
    await page.waitForFunction(() => { const i = document.querySelector('#sec-hero img'); return i && i.complete; });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const seen = await page.evaluate(() => ({
      lang: document.documentElement.lang, title: document.title, text: document.body.innerText,
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      headerOver: (() => { const h = document.querySelector('#top > div'); const right = h.getBoundingClientRect().right; return Array.from(h.querySelectorAll('a,button,label')).filter(e => e.offsetWidth && e.getBoundingClientRect().right > right + 1).length; })(),
      menuLines: new Set(Array.from(document.querySelectorAll('#desktop-nav a')).map(a => Math.round(a.getBoundingClientRect().top))).size
    }));
    check(`${at} language set`, seen.lang === lang && seen.text.includes(heading[lang]), seen.lang);
    check(`${at} no sideways scrolling`, seen.sideways <= 1, `${seen.sideways}px`);
    check(`${at} header fits`, seen.headerOver === 0, `${seen.headerOver} parts outside`);
    if (size === 'wide') check(`${at} menu on one line`, seen.menuLines === 1, `${seen.menuLines} lines`);
    let gaps = await missing();
    check(`${at} every page text translated`, gaps.length === 0, JSON.stringify(gaps));
    await page.screenshot({ path: `${out}/${size}-${lang}-top.png` });

    // filters, recordings
    await page.evaluate(() => { window.setGalleryFilter('Sacred Sites'); window.setEventFilter('Finland'); window.setSanghaFilter('Netherlands'); window.setArticleFilter('Recorded Teaching'); });
    const counts = await page.evaluate(() => ['gallery figure', 'events article', 'sangha article', 'recordings article'].map(s => document.querySelectorAll('#sec-' + s).length).join());
    check(`${at} filters`, counts === '1,1,1,2', counts);
    for (const i of [1, 2]) { await page.evaluate(n => window.selectRecording(n), i); gaps = gaps.concat(await missing()); }
    await page.evaluate(() => { window.setGalleryFilter('All'); window.setEventFilter('All'); window.setSanghaFilter('All'); window.setArticleFilter('All'); });

    // articles, picture view
    for (const id of ['art-gv-21', 'art-gv-36', 'art-aro-excerpt']) { await page.evaluate(a => window.openArticleReader(a), id); gaps = gaps.concat(await missing()); }
    await page.screenshot({ path: `${out}/${size}-${lang}-article.png` });
    await page.evaluate(() => { window.closeArticleReader(); window.openLightbox(3); });
    gaps = gaps.concat(await missing());
    await page.screenshot({ path: `${out}/${size}-${lang}-picture.png` });
    await page.evaluate(() => window.closeLightbox());

    // event inquiry, stored under the English title
    await page.locator('#sec-events article button').first().click();
    gaps = gaps.concat(await missing());
    await page.screenshot({ path: `${out}/${size}-${lang}-inquiry.png` });
    await page.fill('#inq-name', 'Lotus Light');
    await page.fill('#inq-email', 'lotus.light@example.org');
    await page.locator('#inquiry-form button[type=submit]').click();
    await page.waitForSelector('#toast-container > div');
    const toast = (await page.textContent('#toast-container')).trim();
    const stored = await page.evaluate(() => window.__CMS_STATE__.inquiries[0].eventTitle);
    check(`${at} inquiry kept under its English title`, stored === 'Long’ying ö-ché Island Practice', stored);
    say(`      message ${toast}`);

    // sign-up, kept in this test browser only, as the site has no mail server yet
    await page.fill('#ml-name', 'Lotus Light');
    await page.fill('#ml-email', 'lotus.light@example.org');
    await page.check('#ml-consent');
    await page.locator('#public-mailing-form button[type=submit]').click();
    await page.waitForSelector('#ml-feedback:not(.hidden)');
    const feedback = (await page.textContent('#ml-feedback')).trim();
    check(`${at} sign-up message`, feedback.startsWith(confirmed[lang]) && feedback.includes('Lotus Light'), feedback);
    await page.locator('#sec-mailing').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${size}-${lang}-signup.png` });
    gaps = gaps.concat(await missing());
    check(`${at} readers, forms and messages translated`, gaps.length === 0, JSON.stringify(gaps));

    // the language menu itself, there and back
    const other = lang === 'en' ? 'nl' : 'en';
    await page.locator('#top [data-language-menu] select').selectOption(other);
    const after = await page.evaluate(() => ({ text: document.body.innerText, search: location.search, lang: document.documentElement.lang }));
    check(`${at} menu switches to ${other}`, after.lang === other && after.text.includes(heading[other]) && after.search === (other === 'en' ? '' : '?lang=nl'), JSON.stringify([after.lang, after.search]));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#sec-mailing');
    check(`${at} choice remembered`, await page.evaluate(() => document.documentElement.lang) === other);
    check(`${at} no errors`, errors.length === 0, errors.join(' | '));
    if (size === 'phone' && lang !== 'en') {
      await page.locator('#top [data-language-menu] select').selectOption(lang);
      await page.click('#mobile-menu-toggle');
      await page.screenshot({ path: `${out}/${size}-${lang}-drawer.png` });
    }
    await context.close();
  }
}
await browser.close();
say(failures ? `${failures} checks failed` : 'every check passed');
fs.writeFileSync(`${out}/languages.txt`, log.join('\n'));
process.exit(failures ? 1 : 0);
