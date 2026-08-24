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
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
    `<title>DVIR</title></head><body>${fragment}</body></html>`,
);

/** Same lookup as e2e/run.mjs, so this script also works standalone. */
function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!root || !existsSync(root)) return undefined;
  for (const entry of readdirSync(root)) {
    if (!entry.startsWith('chromium')) continue;
    for (const candidate of [
      join(root, entry, 'chrome-linux', 'chrome'),
      join(root, entry, 'chrome-linux', 'headless_shell'),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

const executablePath = findChromium();
const browser = await chromium.launch(executablePath ? { executablePath } : {});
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

check('boots under a strict CSP', (await page.locator('body').innerText()).includes('Fleet'));

// Hash routes: the whole reason this build does not use path routing.
await page.getByRole('link', { name: 'Tickets' }).first().click();
await page.waitForTimeout(1200);
check('routes without a server', page.url().includes('#/tickets'), page.url());

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/vehicles`, { waitUntil: 'load' });
await page.waitForTimeout(2000);
check(
  'a deep hash link opens its page',
  (await page.locator('body').innerText()).includes('Tractors, trucks and trailers'),
);

// Writing is the whole app. IndexedDB has to work on this origin or nothing does.
await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/dvirs/new`, { waitUntil: 'load' });
await page.waitForTimeout(2000);
await page.getByLabel('Vehicle').selectOption({ index: 1 });
await page.getByRole('button', { name: /No defects — condition satisfactory/ }).click();
await page.waitForTimeout(500);
await page.getByLabel(/Sign with your full name/).fill('Dana Driver');
await page.getByRole('button', { name: 'Sign & submit DVIR' }).click();
await page.waitForTimeout(1500);

await page.goto(`file://${process.cwd()}/dist-single/hosted.html#/dvirs`, { waitUntil: 'load' });
await page.waitForTimeout(2000);
const listed = await page.locator('body').innerText();
check(
  'a DVIR saves and survives a reload',
  listed.includes('Satisfactory') && listed.includes('Tractor 101'),
  listed.replace(/\n+/g, ' ').slice(0, 120),
);

const real = problems.filter((p) => !/favicon/i.test(p));
check('nothing was blocked or threw', real.length === 0, real.slice(0, 4).join(' | '));

await browser.close();
console.log(fails.length === 0 ? '\nsingle-file build OK' : `\nFAILED: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
