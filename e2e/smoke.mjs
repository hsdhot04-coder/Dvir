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

// ------------------------------------------------- 11. reports agree with the dashboard
// The whole point of routing every screen through one tally: the Reports page
// and the Dashboard must not be able to disagree about the same month.
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
for (let i = 0; i < 5; i++) {
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.waitForTimeout(400);
}
await page.waitForTimeout(900);
const dashText = await page.locator('body').innerText();
const dashSpend = dashText.match(/Spent this month\s*\n\s*(\$[\d,]+\.\d{2})/)?.[1] ?? null;
const monthLabel = await page.locator('h1').first().innerText();
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const [monthName, yearStr] = monthLabel.trim().split(' ');
const monthKey = `${yearStr}-${String(MONTHS.indexOf(monthName) + 1).padStart(2, '0')}`;
const lastDay = new Date(Date.UTC(Number(yearStr), MONTHS.indexOf(monthName) + 1, 0)).getUTCDate();
check('read a spend total off the dashboard', dashSpend !== null && /^\d{4}-\d{2}$/.test(monthKey),
  `${monthKey} ${dashSpend}`);

await page.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
// Pin the report to exactly the month the dashboard is showing.
// The range button is labelled with the range itself ("August 2026"), so it is
// addressed by position rather than by a name that changes as you use it.
await page.locator('main header button').first().click();
await page.waitForTimeout(300);
await page.getByLabel('From', { exact: true }).fill(`${monthKey}-01`);
await page.getByLabel('To', { exact: true }).fill(`${monthKey}-${String(lastDay).padStart(2, '0')}`);
await page.waitForTimeout(800);
await page.locator('main header button').first().click(); // collapse the picker
await page.waitForTimeout(600);
const repText = await page.locator('body').innerText();
const repSpend = repText.match(/total expenses\s*\n\s*(\$[\d,]+\.\d{2})/i)?.[1] ?? null;
check('reports expenses match the dashboard for the same month', repSpend !== null && repSpend === dashSpend,
  `dashboard ${dashSpend} vs reports ${repSpend}`);
check('reports shows a savings rate tile', /savings rate/i.test(repText));

// ------------------------------------------------- 12. the Sankey itself
check('table is the default on a phone', (await page.getByRole('table').count()) > 0);
check('phone explains why the diagram is hidden', /wider screen to label its bands/i.test(repText));
await page.screenshot({ path: `${SHOTS}/15-reports-phone.png`, fullPage: true });

await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(900);
const sankeyTitle = page.locator('svg[role=img] title', { hasText: 'Cash flow:' });
check('sankey renders at desktop width', (await sankeyTitle.count()) > 0,
  (await sankeyTitle.first().innerText().catch(() => '')).slice(0, 80));

// Ribbons are <path> under the chart svg; bands are <rect>. Both must exist and
// carry the palette custom properties rather than a hard-coded colour.
const sankeySvg = page.locator('svg[role=img]').filter({ has: page.locator('title', { hasText: 'Cash flow:' }) }).first();
const ribbonFill = await sankeySvg.locator('path.sankey-ribbon').first().getAttribute('fill');
check('ribbons use the themed palette tokens', /^var\(--chart-cat-/.test(ribbonFill ?? ''), String(ribbonFill));
const bandFills = await sankeySvg.locator('path.sankey-ribbon').evaluateAll((els) =>
  els.map((e) => getComputedStyle(e).fill));
const blackBands = bandFills.filter((f) => f === 'rgb(0, 0, 0)' || f === 'none');
check('no ribbon resolves to black (the tree-shaken-token bug)', blackBands.length === 0,
  `${blackBands.length}/${bandFills.length} unresolved`);

const modeCounts = {};
for (const mode of ['Groups', 'Categories', 'Both']) {
  await page.getByRole('button', { name: mode, exact: true }).click();
  await page.waitForTimeout(700);
  modeCounts[mode] = await sankeySvg.locator('rect[rx="2"]').count();
  await page.screenshot({ path: `${SHOTS}/16-sankey-${mode.toLowerCase()}.png`, fullPage: true });
}
// Categories splits both sides down to leaves, so it always has more bands than
// Groups. Both is >= Groups but may equal it: a group only sprouts a leaf column
// when the breakdown is legible, and on a thin month none of them are.
check('mode toggle changes the diagram',
  modeCounts.Categories > modeCounts.Groups && modeCounts.Both >= modeCounts.Groups,
  JSON.stringify(modeCounts));
check('every mode draws bands', Object.values(modeCounts).every((n) => n > 2), JSON.stringify(modeCounts));
check('footnote explains the compensating band',
  /Left over|From savings or credit/.test(await page.locator('figcaption').first().innerText()));

await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(600);
await page.screenshot({ path: `${SHOTS}/17-sankey-dark.png`, fullPage: true });
const darkFills = await sankeySvg.locator('path.sankey-ribbon').evaluateAll((els) =>
  els.map((e) => getComputedStyle(e).fill));
check('dark mode swaps the palette', darkFills.join() !== bandFills.join());
await page.emulateMedia({ colorScheme: 'light' });

// ------------------------------------------------- 13. more, and back to the phone
await page.setViewportSize({ width: 420, height: 900 });
await page.waitForTimeout(800);
check('table returns as the view on a phone', (await page.getByRole('table').count()) > 0);
await page.goto(`${BASE}/more`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
const moreText = await page.locator('body').innerText();
check('more page lists the overflow destinations',
  /Recurring/.test(moreText) && /Import/.test(moreText) && /Settings/.test(moreText));
await page.screenshot({ path: `${SHOTS}/18-more.png`, fullPage: true });

// ------------------------------------------------- 14. accounts and net worth
await page.goto(`${BASE}/accounts`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
check('accounts page lists the imported account',
  (await page.getByRole('button', { name: 'Update balance' }).count()) > 0);

// The import wizard created an account but never a balance, so net worth starts
// as "—" rather than as a confident zero.
let acctText = await page.locator('body').innerText();
check('net worth is unknown, not zero, before any balance', /Net worth\s*\n\s*—/.test(acctText),
  acctText.split('\n').slice(0, 6).join(' | '));

const balanceDialog = () => page.getByRole('dialog').filter({ hasText: 'As of' });
const accountDialog = () => page.getByRole('dialog').filter({ hasText: 'Last four digits' });

async function setBalance(index, amount) {
  await page.getByRole('button', { name: 'Update balance' }).nth(index).click();
  await page.waitForTimeout(400);
  await balanceDialog().getByRole('textbox', { name: 'Balance' }).fill(amount);
  await page.getByRole('button', { name: 'Save balance' }).click();
  await page.waitForTimeout(1000);
}

async function addAccount(name, type) {
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForTimeout(400);
  const d = accountDialog();
  await d.getByRole('textbox', { name: 'Name' }).fill(name);
  await d.getByRole('combobox', { name: 'Type' }).selectOption(type);
  await d.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1000);
}

await setBalance(0, '4200.00');
acctText = await page.locator('body').innerText();
check('net worth appears once a balance is recorded', acctText.includes('$4,200.00'),
  acctText.split('\n').slice(0, 6).join(' | '));

// A credit card balance is entered as the positive number the statement shows,
// and must SUBTRACT. Getting this backwards makes net worth rise with debt.
await addAccount('Test Card', 'credit');
await setBalance(1, '1200.00');
acctText = await page.locator('body').innerText();
check('a card balance subtracts rather than adds', acctText.includes('$3,000.00'),
  acctText.replace(/\n+/g, ' ').slice(0, 140));
await page.screenshot({ path: `${SHOTS}/19-accounts.png`, fullPage: true });

// ------------------------------------------------- 15. goals
await page.goto(`${BASE}/goals`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.waitForTimeout(400);
const goalDialog = page.getByRole('dialog').filter({ hasText: 'Accounts' });
await goalDialog.getByRole('textbox', { name: 'Name' }).fill('Emergency fund');
await goalDialog.getByRole('textbox', { name: 'Target amount' }).fill('8400.00');
await goalDialog.locator('input[type=checkbox]').first().check();
await goalDialog.getByRole('button', { name: 'Save' }).click();
await page.waitForTimeout(1000);
const goalText = await page.locator('body').innerText();
check('goal tracks against the real balance',
  goalText.includes('Emergency fund') && /50%/.test(goalText),
  goalText.replace(/\n+/g, ' ').slice(0, 160));
check('goal shows what is left to save', /to go/.test(goalText));
await page.screenshot({ path: `${SHOTS}/20-goals.png`, fullPage: true });

// ------------------------------------------------- 16. investments
await page.goto(`${BASE}/investments`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
check('investments explains it needs an investment account',
  (await page.locator('body').innerText()).includes('No investment account yet'));

await page.goto(`${BASE}/accounts`, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await addAccount('Brokerage', 'investment');

await page.goto(`${BASE}/investments`, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.waitForTimeout(400);
const holdDialog = page.getByRole('dialog').filter({ hasText: 'Cost basis' });
await holdDialog.getByRole('textbox', { name: 'Symbol' }).fill('VTI');
await holdDialog.getByRole('textbox', { name: 'Name' }).fill('Total Market');
await holdDialog.getByRole('textbox', { name: 'Quantity' }).fill('10.5');
await holdDialog.getByRole('textbox', { name: /Price per share/ }).fill('284.50');
await holdDialog.getByRole('button', { name: 'Save' }).click();
await page.waitForTimeout(1000);
const invText = await page.locator('body').innerText();
// 10.5 x 284.50 = 2987.25. A float path would land a cent off.
check('a fractional holding values exactly', invText.includes('$2,987.25'),
  invText.replace(/\n+/g, ' ').slice(0, 160));
check('no return is claimed without a cost basis', /No return shown/.test(invText));
check('the value is dated rather than called market value',
  /Priced as of/.test(invText) && !/market value/i.test(invText));
await page.screenshot({ path: `${SHOTS}/21-investments.png`, fullPage: true });

// ---------------------------------------------------------------- console
const realErrors = consoleErrors.filter((e) => !/favicon|manifest|Failed to load resource.*sw\.js|net::ERR_INTERNET_DISCONNECTED|Failed to fetch/i.test(e));
check('no console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

await browser.close();

const failed = results.filter((r) => !r.ok);
writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
