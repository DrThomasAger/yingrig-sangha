// Writes site/content/site.json from the website's built-in content, read in a fresh browser.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const g = execSync('npm root -g').toString().trim().replace(/\\/g, '/');
const { chromium } = createRequire(g + '/')('playwright');
const base = process.argv[2] || 'https://drthomasager.github.io/yingrig-sangha/';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__CMS__);
const json = await page.evaluate(() => JSON.stringify(window.__CMS__.publicPayload(window.__CMS_STATE__), null, 2));
fs.writeFileSync('D:/Work/Yingrig Sangha Website/site/content/site.json', json, 'utf8');
console.log('site.json written, characters: ' + json.length);
await browser.close();
