/**
 * End-to-end smoke run against the built app in a real browser.
 *
 * Drives the whole DVIR loop through the actual UI: set the names, file a
 * clean DVIR, file one with defects, work the ticket as the mechanic, certify,
 * sign off the review as the driver, and export a backup. What matters here is
 * the cross-role handoff — a report submitted on the driver screens must show
 * up on the mechanic screens with no refresh.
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

const bodyText = () => page.locator('body').innerText();

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

// ---------------------------------------------------------------- 1. boot + seed
let text = await bodyText();
check('app boots to the fleet dashboard', text.includes('Fleet'));
check('sample fleet is seeded', text.includes('Tractor 101') && text.includes('Trailer TRL-51'));
check('no open tickets on first boot', text.includes('No open repair tickets'));
await page.screenshot({ path: `${SHOTS}/01-home.png`, fullPage: true });

// ---------------------------------------------------------------- 2. names in settings
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.getByLabel('Driver name').fill('Dana Driver');
await page.getByLabel('Driver name').blur();
await page.waitForTimeout(300);
await page.getByLabel('Mechanic name').fill('Max Mechanic');
await page.getByLabel('Mechanic name').blur();
await page.waitForTimeout(500);
check('names saved', (await bodyText()).includes('Saved.'));
await page.screenshot({ path: `${SHOTS}/02-settings.png`, fullPage: true });

// ---------------------------------------------------------------- 3. clean DVIR quick path
await page.getByRole('button', { name: 'New DVIR' }).click();
await page.waitForTimeout(500);
await page.getByLabel('Vehicle').selectOption({ index: 1 }); // Tractor 101
await page.waitForTimeout(200);
await page.getByRole('button', { name: /No defects — condition satisfactory/ }).click();
await page.waitForTimeout(400);
text = await bodyText();
check('quick path lands on the signature step', text.includes('Condition satisfactory — no defects found'));
check('driver signature is prefilled', await page.getByLabel(/Sign with your full name/).inputValue() === 'Dana Driver');
await page.screenshot({ path: `${SHOTS}/03-sign-clean.png`, fullPage: true });
await page.getByRole('button', { name: 'Sign & submit DVIR' }).click();
await page.waitForTimeout(800);
text = await bodyText();
check('clean DVIR submitted', text.includes('Satisfactory'));

await page.goto(`${BASE}/dvirs`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
text = await bodyText();
check('clean DVIR listed as satisfactory', text.includes('Tractor 101') && text.includes('Satisfactory'));
await page.screenshot({ path: `${SHOTS}/04-dvir-list.png`, fullPage: true });

// ---------------------------------------------------------------- 4. DVIR with defects
await page.goto(`${BASE}/dvirs/new`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.getByLabel('Vehicle').selectOption({ index: 2 }); // Tractor 102
await page.getByLabel('Odometer').fill('416200');
await page.getByLabel('Location').fill('Home terminal');
await page.getByRole('button', { name: 'Start walk-around' }).click();
await page.waitForTimeout(500);
check('checklist shows the walk-around', (await bodyText()).includes('Service brakes'));
await page.screenshot({ path: `${SHOTS}/05-checklist.png`, fullPage: true });

await page.getByRole('button', { name: 'Service brakes' }).click();
await page.waitForTimeout(200);
await page.getByLabel('Note for Service brakes').fill('Pulls left under braking');
await page.getByRole('button', { name: 'Stop lamps' }).click();
await page.waitForTimeout(200);
await page.getByLabel('Note for Stop lamps').fill('Left stop lamp out');
await page.screenshot({ path: `${SHOTS}/06-checklist-defects.png`, fullPage: true });
await page.getByRole('button', { name: /Continue with 2 defects/ }).click();
await page.waitForTimeout(400);
text = await bodyText();
check('review lists both defects', text.includes('Pulls left under braking') && text.includes('Left stop lamp out'));
await page.getByRole('button', { name: 'Sign & submit DVIR' }).click();
await page.waitForTimeout(800);
text = await bodyText();
check('defect DVIR opened a ticket', text.includes('repair ticket was opened') || text.includes('Ticket'));
await page.screenshot({ path: `${SHOTS}/07-dvir-detail.png`, fullPage: true });

// ---------------------------------------------------------------- 5. mechanic queue
await page.goto(`${BASE}/tickets`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
text = await bodyText();
check('ticket shows in the open queue', text.includes('Open (1)') && text.includes('Tractor 102'));
check('queue row summarises the defects', text.includes('Service brakes'));
await page.screenshot({ path: `${SHOTS}/08-ticket-queue.png`, fullPage: true });

await page.getByRole('link', { name: /Tractor 102/ }).click();
await page.waitForTimeout(600);
text = await bodyText();
check('ticket detail shows the driver notes', text.includes('Pulls left under braking'));
check('certify is disabled until defects are resolved',
  await page.getByRole('button', { name: 'Certify & complete ticket' }).isDisabled());

// Tag out of service, then resolve both defects.
await page.getByRole('button', { name: 'Tag the vehicle out of service' }).click();
await page.waitForTimeout(400);
check('out-of-service tag applies', (await bodyText()).includes('OUT OF SERVICE'));

const repairButtons = page.getByRole('button', { name: 'Repaired', exact: true });
await repairButtons.nth(0).click();
await page.waitForTimeout(200);
await page.getByLabel('Mechanic note for Service brakes').fill('Adjusted slack, replaced pads');
await page.getByLabel('Mechanic note for Service brakes').blur();
await page.waitForTimeout(300);
await repairButtons.nth(1).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${SHOTS}/09-ticket-resolving.png`, fullPage: true });

check('mechanic signature is prefilled',
  await page.getByLabel(/Mechanic — sign with your full name/).inputValue() === 'Max Mechanic');
const certifyBtn = page.getByRole('button', { name: 'Certify & complete ticket' });
check('certify unlocks once every defect is resolved', await certifyBtn.isEnabled());
await certifyBtn.click();
await page.waitForTimeout(800);
text = await bodyText();
check('ticket certified', text.includes('Awaiting driver review'));
await page.screenshot({ path: `${SHOTS}/10-ticket-certified.png`, fullPage: true });

// ---------------------------------------------------------------- 6. driver review closes it
check('review sign-off is offered', text.includes('Sign off on repairs'));
await page.getByRole('button', { name: 'Sign off on repairs' }).click();
await page.waitForTimeout(800);
text = await bodyText();
check('ticket closes after driver review', text.includes('Closed'));
await page.screenshot({ path: `${SHOTS}/11-ticket-closed.png`, fullPage: true });

// ---------------------------------------------------------------- 7. dashboard is green again
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
text = await bodyText();
check('fleet is back to all-OK', text.includes('No open repair tickets'));
check('vehicle back in service', !text.includes('OUT OF SERVICE'));
await page.screenshot({ path: `${SHOTS}/12-home-green.png`, fullPage: true });

// ---------------------------------------------------------------- 8. dark mode
await page.emulateMedia({ colorScheme: 'dark' });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await page.screenshot({ path: `${SHOTS}/13-dark.png`, fullPage: true });
const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
check('dark mode applies', bg !== 'rgb(255, 255, 255)', bg);
await page.emulateMedia({ colorScheme: 'light' });

// ---------------------------------------------------------------- 9. backup export
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  page.getByRole('button', { name: /Export backup file/ }).click(),
]);
check('backup exports a file', download !== null, download ? await download.suggestedFilename() : 'no download');

// ---------------------------------------------------------------- 10. offline
await ctx.setOffline(true);
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
const offlineText = await bodyText().catch(() => '');
check('app works offline', offlineText.includes('Fleet'), offlineText.slice(0, 60).replace(/\n/g, ' '));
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
