// Headful walk-through of the Yingrig Sangha website and its editor, against the local server.
// Run with: node verify_site.mjs <base address> <out folder>
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

async function loadChromium() {
  try { return (await import('playwright')).chromium; } catch {}
  const custom = process.env.PLAYWRIGHT_PATH || (process.platform === 'win32' ? 'C:/Users/hanjo/AppData/Roaming/npm/node_modules/' : '');
  if (custom) return createRequire(custom)('playwright').chromium;
  throw new Error('Playwright not found. Install playwright or set PLAYWRIGHT_PATH (or run hosting/universal/verify_headful.mjs).');
}
const chromium = await loadChromium();

const base = process.argv[2] || 'http://127.0.0.1:8787/';
const out = process.argv[3] || path.join(os.tmpdir(), 'yingrig-screens');
fs.mkdirSync(out, { recursive: true });
const log = [];
const say = (s) => { log.push(s); console.log(s); };

const launchOpts = { headless: false, args: ['--window-position=40,40', '--window-size=1400,950'] };
if (process.platform === 'win32') launchOpts.channel = 'msedge';
const browser = await chromium.launch(launchOpts);
const phone = process.argv[4] === 'phone';
const page = await browser.newPage(phone
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  : { viewport: { width: 1360, height: 860 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('dialog', d => d.accept());
const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}.png` }); say('screenshot ' + name); };

await page.goto(base, { waitUntil: 'networkidle' });
await shot('01-public-top');
const mode = await page.evaluate(() => window.__CMS__ && window.__CMS__.serverMode);
say('server mode: ' + mode);

// public signup
await page.locator('#ml-name').scrollIntoViewIfNeeded();
const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
say('page wider than the screen: ' + wide);
await page.fill('#ml-name', 'Lotus Light');
await page.fill('#ml-email', 'lotus.light@example.org');
await page.check('#ml-consent');
await page.locator('#public-mailing-form button[type=submit]').click();
await page.waitForTimeout(1200);
say('signup feedback: ' + (await page.textContent('#ml-feedback')).trim());
await shot('02-public-signup');

// sign in to the editor
await page.evaluate(() => window.openAdminPanel());
const email = mode ? 'lotus@example.org' : 'admin@yingrig.org';
const pass = mode ? 'lotus-1111-sangha' : 'YingrigAdmin2026!';
await page.fill('#login-email', email);
await page.fill('#login-password', pass);
await page.locator('#admin-login-form button[type=submit]').click();
await page.waitForTimeout(1200);
say('signed in as: ' + (await page.textContent('#admin-current-user')));
await shot('03-admin-dashboard');

for (const tab of ['articles', 'pages', 'media', 'styles', 'mailing', 'campaigns', 'mailsettings', 'users']) {
  await page.evaluate((t) => window.switchAdminTab(t), tab);
  await page.waitForTimeout(1500);
  const h1 = await page.locator('#admin-main h1').first().textContent().catch(() => '(no heading)');
  say(`tab ${tab}: ${h1.trim()}`);
  await shot('04-tab-' + tab);
}

if (mode) {
  // a campaign from start to report
  await page.evaluate(() => window.switchAdminTab('campaigns'));
  await page.waitForTimeout(1200);
  await page.click('[data-act=new]');
  await page.waitForTimeout(2000);
  await page.fill('#cp-subject', 'Golden Mountain Retreat, the dates are set, *|FNAME|*');
  await page.fill('#cp-preview', 'Gathering in Finland next summer');
  await page.click('[data-block=Event]');
  await page.waitForTimeout(1200);
  await shot('05-campaign-editor');
  await page.click('[data-act=test]');
  await page.waitForTimeout(1500);
  await page.click('[data-act=send]');
  await page.waitForTimeout(3000);
  await shot('06-campaign-report');
  say('report heading: ' + (await page.locator('#admin-main h1').first().textContent()).trim());
  // the outbox
  await page.evaluate(() => window.switchAdminTab('mailsettings'));
  await page.waitForTimeout(1500);
  await page.click('#ob-load');
  await page.waitForTimeout(1500);
  say('outbox entries: ' + await page.locator('#ob-list details').count());
  await shot('07-outbox');
  // audience shows the signup
  await page.evaluate(() => window.switchAdminTab('mailing'));
  await page.waitForTimeout(1500);
  say('audience has lotus.light: ' + ((await page.textContent('#admin-main')).includes('lotus.light@example.org')));
  await shot('08-audience');
}

// edit the hero title and see it on the public page
await page.evaluate(async () => {
  window.__CMS_STATE__.content.heroTitle = 'Bar-ché Dorje & the Yingrig Sangha ✦';
  await window.__CMS__.persistState('Hero title changed in the walk-through');
});
await page.evaluate(() => window.closeAdminPanel());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
say('hero after reload contains ✦: ' + (await page.textContent('body')).includes('Yingrig Sangha ✦'));
await shot('09-public-after-edit');

say('errors: ' + (errors.length ? errors.join(' | ') : 'none'));
fs.writeFileSync(`${out}/walkthrough.txt`, log.join('\n'));
await browser.close();
