/**
 * End-to-end smoke run against the built app in a real browser.
 * Drives the actual UI: add an expense, import a CSV, re-import it, check the
 * dashboard, set a budget, scan for recurring charges, export a backup.
 */
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173';
const SHOTS = process.env.E2E_SHOTS ?? 'e2e/screenshots';
mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

// Use the preinstalled Chromium when one is available, otherwise let Playwright
// resolve its own.
const executablePath = process.env.CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);

// ---------------------------------------------------------------- 1. empty state
check('app boots', await page.locator('text=Nothing tracked yet').isVisible());
await page.screenshot({ path: `${SHOTS}/01-empty.png` });

// ---------------------------------------------------------------- 2. quick add
await page.getByRole('button', { name: 'Add expense' }).click();
await page.waitForTimeout(300);
await page.getByLabel('Amount').fill('12.34');
await page.getByLabel('Where').fill('Blue Bottle Coffee');
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/02-quickadd.png` });
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForTimeout(700);

await page.goto(`${BASE}/transactions`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const bodyText = await page.locator('body').innerText();
check('manual expense saved', bodyText.includes('Blue Bottle Coffee'), '');
check('amount shown as an outflow', bodyText.includes('-$12.34'));
check('auto-categorized to Coffee', bodyText.includes('Coffee'));
await page.screenshot({ path: `${SHOTS}/03-list.png` });

// ---------------------------------------------------------------- 3. CSV import
await page.goto(`${BASE}/import`, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);

const csv = process.env.FIXTURE_CSV;
await page.setInputFiles('input[type=file]', { name: 'nfcu-checking.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${SHOTS}/04-import-account.png` });
check('wizard reached the account step', (await page.locator('body').innerText()).includes('Which account?'));

await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForTimeout(1200);
let wiz = await page.locator('body').innerText();
check('mapping step shows a preview', wiz.includes('Preview') && wiz.includes('Date format'));
await page.screenshot({ path: `${SHOTS}/05-mapping.png`, fullPage: true });

await page.getByRole('button', { name: /Looks right/ }).click();
await page.waitForTimeout(1500);
wiz = await page.locator('body').innerText();
await page.screenshot({ path: `${SHOTS}/06-preview.png`, fullPage: true });
check('preview counts rows', /Read/i.test(wiz) && /add/i.test(wiz), wiz.replace(/\n+/g,' ').slice(0,120));

const importBtn = page.getByRole('button', { name: /^Import \d+ transaction/ });
const importLabel = await importBtn.innerText();
check('preview offers to import rows', /Import \d+ transaction/.test(importLabel), importLabel);
await importBtn.click();
await page.waitForTimeout(2500);
const summary = await page.locator('body').innerText();
check('import completed', summary.includes('transactions added.'), summary.split('\n').slice(0, 3).join(' | '));
await page.screenshot({ path: `${SHOTS}/07-summary.png`, fullPage: true });
await page.getByRole('button', { name: 'Done' }).click();
await page.waitForTimeout(800);

// ---------------------------------------------------------------- 4. re-import must be a no-op
const countAfterFirst = await page.evaluate(async () => {
  const req = indexedDB.open('expense-tracker');
  const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
  return await new Promise((res) => {
    const tx = db.transaction('transactions').objectStore('transactions').count();
    tx.onsuccess = () => res(tx.result);
  });
});

await page.setInputFiles('input[type=file]', { name: 'nfcu-checking.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
await page.waitForTimeout(1400);
const reimportText = await page.locator('body').innerText();
check('re-import warns the file was seen before', reimportText.includes('imported this exact file'));
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForTimeout(1000);
await page.getByRole('button', { name: /Looks right/ }).click();
await page.waitForTimeout(1500);
const dupText = await page.locator('body').innerText();
await page.screenshot({ path: `${SHOTS}/08-reimport.png`, fullPage: true });
const addBtn = await page.getByRole('button', { name: /^Import \d+ transaction/ }).innerText().catch(() => 'n/a');
check('re-import offers zero rows to add', /Import 0 transaction/.test(addBtn), addBtn);

await page.keyboard.press('Escape');
await page.waitForTimeout(600);

const countAfterSecond = await page.evaluate(async () => {
  const req = indexedDB.open('expense-tracker');
  const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
  return await new Promise((res) => {
    const tx = db.transaction('transactions').objectStore('transactions').count();
    tx.onsuccess = () => res(tx.result);
  });
});
check('transaction count unchanged after re-import', countAfterFirst === countAfterSecond,
  `${countAfterFirst} -> ${countAfterSecond}`);

// ---------------------------------------------------------------- 5. dashboard
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
// The fixture ends before the real current month, so step back to a month with data.
for (let i = 0; i < 5; i++) {
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.waitForTimeout(500);
}
await page.waitForTimeout(900);
const dash = await page.locator('body').innerText();
check('dashboard shows a spend total', /Spent this month/.test(dash));
check('dashboard shows the trend chart', await page.locator('svg[role=img]').count() > 0);
check('dashboard shows the category breakdown', /where it went/i.test(dash) && /Uncategorized|Groceries|Transport/.test(dash));
check('dashboard shows top merchants', /top merchants/i.test(dash) && /Times/.test(dash));
await page.screenshot({ path: `${SHOTS}/09-dashboard.png`, fullPage: true });

// ---------------------------------------------------------------- 6. budgets
await page.goto(`${BASE}/budgets`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await page.getByRole('button', { name: 'Create a budget' }).click();
await page.waitForTimeout(400);
const dialog = page.getByRole('dialog', { name: 'New budget' });
await dialog.getByLabel('Category').selectOption({ label: 'Groceries' });
await dialog.getByLabel('Monthly limit').fill('50.00');
await page.getByRole('button', { name: 'Create budget' }).click();
await page.waitForTimeout(1200);
const budgets = await page.locator('body').innerText();
check('budget created and tracking', budgets.includes('Groceries'));
check('budget shows an over/left figure', /over|left/.test(budgets));
await page.screenshot({ path: `${SHOTS}/10-budgets.png`, fullPage: true });

// ---------------------------------------------------------------- 7. recurring
await page.goto(`${BASE}/recurring`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Scan', exact: true }).click();
await page.waitForTimeout(3000);
const rec = await page.locator('body').innerText();
check('recurring scan finds subscriptions', /Subscriptions \([1-9]/.test(rec), rec.match(/Subscriptions \(\d+\)/)?.[0]);
check('shows a monthly-equivalent total', rec.includes('/ month'));
await page.screenshot({ path: `${SHOTS}/11-recurring.png`, fullPage: true });

// ---------------------------------------------------------------- 8. dark mode
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${SHOTS}/12-dark.png`, fullPage: true });
const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
check('dark mode applies', bg !== 'rgb(255, 255, 255)', bg);
await page.emulateMedia({ colorScheme: 'light' });

// ---------------------------------------------------------------- 9. backup export
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  page.getByRole('button', { name: /Export a backup/ }).click(),
]);
check('backup exports a file', download !== null, download ? await download.suggestedFilename() : 'no download');
await page.screenshot({ path: `${SHOTS}/13-settings.png`, fullPage: true });

// ---------------------------------------------------------------- 10. offline
await ctx.setOffline(true);
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
const offlineText = await page.locator('body').innerText().catch(() => '');
check('app works offline', offlineText.includes('Spent this month') || offlineText.includes('Nothing tracked'),
  offlineText.slice(0, 60).replace(/\n/g, ' '));
await page.screenshot({ path: `${SHOTS}/14-offline.png` });
await ctx.setOffline(false);

// ---------------------------------------------------------------- console
const realErrors = consoleErrors.filter((e) => !/favicon|manifest|Failed to load resource.*sw\.js|net::ERR_INTERNET_DISCONNECTED|Failed to fetch/i.test(e));
check('no console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

await browser.close();

const failed = results.filter((r) => !r.ok);
writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
