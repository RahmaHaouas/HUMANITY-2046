// Visual check of the avatar's ageing: front portraits at several years and outfits.
// Usage: node tests/portraits.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = process.argv[3] ?? 'test-results';
mkdirSync(OUT, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.click('#enter-3d');
await page.waitForFunction(() => window.__museum && window.__museum.busy() === false, null, { timeout: 30000 });
// Hide the interface for clean portraits.
await page.addStyleTag({ content: '#ui > *:not(.fade){display:none!important}' });
for (const [loc, years] of [
  ['hall', [2006, 2026, 2046]],
  ['health', [2026]],
  ['ai', [2036]],
  ['space', [2046]],
  ['humanity', [2016]],
  ['digital', [2040]],
  ['energy', [2030]],
]) {
  if (loc !== 'hall') {
    await page.evaluate((l) => window.__museum.goTo(l), loc);
    await page.waitForFunction(() => window.__museum.busy() === false);
  }
  for (const y of years) {
    await page.evaluate((y) => window.__museum.setYear(y), y);
    await page.evaluate(() => window.__museum.teleport(0, 10));
    // Avatar faces -Z; a camera yaw of PI puts the camera in front of it.
    await page.evaluate(() => window.__museum.setCamera(Math.PI + 0.35, 0.05, 2.2));
    await sleep(3500);
    await page.screenshot({ path: join(OUT, `portrait-${loc}-${y}.png`) });
  }
}
await browser.close();
console.log('portraits written to', OUT);
