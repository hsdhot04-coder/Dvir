/**
 * Drive the single-file build the way its host will serve it: wrapped in a bare
 * document, from a strict content-security policy that blocks every external
 * request, at phone width.
 *
 * The CSP is the point. A single missed external reference — a font, an icon, a
 * lazily-fetched chunk — is invisible in the normal build and renders a blank
 * page here.
 */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const fragment = readFileSync(process.argv[2] ?? 'dist-single/app.html', 'utf8');

const CSP =
  "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; " +
  "connect-src 'self' data: blob:; img-src 'self' data: blob:; font-src 'self' data:";

mkdirSync('dist-single', { recursive: true });
writeFileSync(
  'dist-single/hosted.html',
  `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>Expenses</title></head><body>${fragment}</body></html>`,
);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();

const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));
page.on('requestfailed', (r) => problems.push(`blocked ${r.url().slice(0, 90)}`));

const fails = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) fails.push(name);
};

await page.goto(`file://${process.cwd()}/dist-single/hosted.html`, { waitUntil: 'load' });
await page.waitForTimeout(2500);

check('boots under a strict CSP', (await page.locator('body').innerText()).includes('Nothing tracked yet'));

// Hash routes: the whole reason this build does not use path routing.
await page.getByRole('link', { name: 'Reports' }).first().click();
await page.waitForTimeout(1200);
check('routes without a server', page.url().includes('#/reports'), page.url());

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/accounts`, { waitUntil: 'load' });
await page.waitForTimeout(2000);
check('a deep hash link opens its page', (await page.locator('body').innerText()).includes('Net worth'));

// Writing is the whole app. IndexedDB has to work on this origin or nothing does.
await page.getByRole('button', { name: 'Add expense' }).click();
await page.waitForTimeout(600);
await page.getByLabel('Amount').fill('18.75');
await page.getByLabel('Where').fill('Trader Joes');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForTimeout(1200);

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/transactions`, { waitUntil: 'load' });
await page.waitForTimeout(2000);
const listed = await page.locator('body').innerText();
check('an entry saves and survives a reload', listed.includes('Trader Joes') && listed.includes('-$18.75'),
  listed.replace(/\n+/g, ' ').slice(0, 120));

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/settings`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /sample data/i }).click();
await page.waitForTimeout(9000);

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/reports`, { waitUntil: 'load' });
await page.waitForTimeout(2500);
check('reports renders real numbers', /Total income/i.test(await page.locator('body').innerText()));

await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(1200);
const svgTitle = page.locator('svg[role=img] title', { hasText: 'Cash flow:' });
check('the sankey draws', (await svgTitle.count()) > 0);
const fill = await page.locator('path.sankey-ribbon').first().evaluate((el) => getComputedStyle(el).fill);
check('the palette resolves', fill !== 'rgb(0, 0, 0)' && fill !== 'none', fill);
await page.screenshot({ path: 'dist-single/shot-reports.png', fullPage: false });

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/accounts`, { waitUntil: 'load' });
await page.waitForTimeout(2500);
check('net worth renders', (await page.locator('body').innerText()).includes('in assets'));
await page.screenshot({ path: 'dist-single/shot-accounts.png', fullPage: true });

const real = problems.filter((p) => !/favicon/i.test(p));
check('nothing was blocked or threw', real.length === 0, real.slice(0, 4).join(' | '));

await browser.close();
console.log(fails.length === 0 ? '\nsingle-file build OK' : `\nFAILED: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
