import { chromium } from 'playwright';

const BASE = 'http://localhost:4173/';
import { mkdirSync } from 'node:fs';

const shots = new URL('../screenshots', import.meta.url).pathname;
mkdirSync(shots, { recursive: true });
let step = 0;
const ok = (msg) => console.log(`✓ ${++step}. ${msg}`);

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(8000);

// ---- Driver login ----
await page.goto(BASE);
await page.getByText('DEMO APPLICATION — FOR PRESENTATION PURPOSES ONLY').waitFor();
ok('Login page shows demo disclaimer');
await page.getByRole('button', { name: 'Continue as Driver' }).click();
await page.getByPlaceholder('demo').fill('wrong');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText('Demo password: demo').waitFor();
ok('Wrong password shows hint');
await page.getByPlaceholder('demo').fill('demo');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText(/Good (Morning|Afternoon|Evening), John Driver/).waitFor();
await page.getByText('Unit #123').first().waitFor();
ok('Driver dashboard with assigned truck');
await page.screenshot({ path: `${shots}/01-driver-home.png` });

// ---- New DVIR wizard ----
await page.getByRole('button', { name: /New DVIR Inspection/i }).first().click();
await page.getByText('1 of 7').waitFor();
await page.getByPlaceholder('125,430').fill('125,430');
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 2 lights - no defect
await page.getByText('2 of 7').waitFor();
await page.getByRole('button', { name: 'No Defects' }).click();
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 3 brakes
await page.getByText('3 of 7').waitFor();
await page.getByRole('button', { name: 'No Defects' }).click();
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 4 tires -> defective
await page.getByText('4 of 7').waitFor();
await page.getByRole('button', { name: 'Defective', exact: true }).click();
await page.getByPlaceholder(/Low tread/).fill('Low tread on front driver side tire.');
// add photo
await page.locator('button:has-text("Add Photo")').click();
await page.getByRole('button', { name: /Tire photo/ }).click();
await page.locator('img[alt="Attached"]').waitFor();
ok('Tire defect described with photo attached');
await page.screenshot({ path: `${shots}/02-tire-defect.png` });
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 5 coupling
await page.getByText('5 of 7').waitFor();
await page.getByRole('button', { name: 'No Defects' }).click();
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 6 safety — validation check first
await page.getByText('6 of 7').waitFor();
await page.getByRole('button', { name: 'Next', exact: true }).click();
await page.getByText('Please complete all required inspection items.').waitFor();
ok('Validation blocks incomplete step');
await page.getByRole('button', { name: 'No Defects' }).click();
await page.getByRole('button', { name: 'Next', exact: true }).click();
// Step 7 overall
await page.getByText('7 of 7').waitFor();
await page.getByRole('button', { name: 'Satisfactory', exact: true }).click();
await page.getByRole('button', { name: 'Review', exact: true }).click();
// Review
await page.getByText('Review your inspection').waitFor();
await page.getByText('125,430 miles').waitFor();
ok('Review screen shows summary');
await page.screenshot({ path: `${shots}/03-review.png` });
await page.getByRole('button', { name: 'Submit Inspection' }).click();
await page.getByText('Inspection Submitted Successfully!').waitFor();
await page.getByText('Defect Reported').waitFor();
await page.getByText('Work order created for mechanic review.').waitFor();
ok('Success screen with defect/work-order notice');
await page.screenshot({ path: `${shots}/04-submitted.png` });
await page.getByRole('button', { name: 'View My Inspections' }).click();
await page.getByText('My Inspections').first().waitFor();

// ---- Logout via More ----
await page.goto(BASE + '#/driver/more');
await page.getByText('Log Out', { exact: true }).click();
await page.getByRole('button', { name: 'Continue as Mechanic' }).waitFor();
ok('Driver logged out');

// ---- Mechanic ----
await page.getByRole('button', { name: 'Continue as Mechanic' }).click();
await page.getByPlaceholder('demo').fill('demo');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText(/Good (Morning|Afternoon|Evening), Mike Mechanic/).waitFor();
await page.getByText('Pending Reviews').waitFor();
ok('Mechanic dashboard');
await page.screenshot({ path: `${shots}/05-mechanic-dash.png` });

// open the new pending DVIR from the inspections list
await page.goto(BASE + '#/mechanic/inspections');
await page.locator('div.cursor-pointer', { hasText: 'Pending Review' }).first().click();
await page.getByText('DVIR Details').waitFor();
await page.getByText('Reported Defects').waitFor();
await page.getByText('Low tread on front driver side tire.').waitFor();
await page.locator('img[alt="Tires / Wheels defect"]').waitFor();
ok('DVIR detail shows tire defect + photo');
await page.screenshot({ path: `${shots}/06-dvir-detail.png` });

await page.getByRole('button', { name: 'Assign to Me' }).click();
await page.getByText('Work Order', { exact: true }).waitFor();
await page.getByText('Tires / Wheels — Defective').waitFor();
ok('Work order opened via Assign to Me');
await page.getByPlaceholder('Describe the repair work...').fill('Replaced front driver side tire with new tire.');
await page.getByPlaceholder('e.g. 1 x 295/75R22.5 Tire').fill('1 x 295/75R22.5 Tire');
await page.getByPlaceholder('1.5').fill('1.5');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText('Saved ✓').waitFor();
await page.getByRole('button', { name: 'Complete Work Order' }).click();
await page.getByText('Complete Work Order').first().waitFor();
await page.getByRole('button', { name: 'Complete & Submit' }).click();
await page.getByText('Work Order Completed Successfully!').waitFor();
await page.getByText('The driver has been notified.').waitFor();
ok('Work order completed');
await page.screenshot({ path: `${shots}/07-wo-complete.png` });

// ---- Back to driver: notification ----
await page.goto(BASE + '#/mechanic/more');
await page.getByText('Log Out', { exact: true }).click();
await page.getByRole('button', { name: 'Continue as Driver' }).click();
await page.getByPlaceholder('demo').fill('demo');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByText(/Good (Morning|Afternoon|Evening), John Driver/).waitFor();
await page.goto(BASE + '#/driver/messages');
await page.getByText('Vehicle Repair Completed').waitFor();
ok('Driver sees repair-completed message');
await page.getByText('Vehicle Repair Completed').click();
await page.getByText('COMPLETED', { exact: true }).waitFor();
await page.getByText('Replaced front driver side tire with new tire.').waitFor();
ok('Message detail shows repair record');
await page.screenshot({ path: `${shots}/08-driver-message.png` });

// ---- Truck history ----
await page.getByRole('button', { name: 'View Truck History' }).click();
await page.getByText('Activity Timeline').waitFor();
await page.getByText(/DVIR submitted — tires \/ wheels defect reported/).waitFor();
await page.getByText('Work order created for mechanic review').waitFor();
await page.getByText('Repair completed — work order closed').waitFor();
await page.getByText('Driver notified').waitFor();
ok('Truck history timeline records full lifecycle');
await page.screenshot({ path: `${shots}/09-truck-history.png` });

// ---- Training mock player ----
await page.goto(BASE + '#/driver/training');
await page.getByText('My Progress').waitFor();
await page.getByText('Tire Inspection Guide').click();
await page.getByLabel('Play').click();
await page.getByText('TRAINING COMPLETED ✓').waitFor({ timeout: 15000 });
ok('Mock video player auto-completes training');

// ---- Manager preview ----
await page.goto(BASE + '#/driver/more');
await page.getByText('Manager Preview').click();
await page.getByText('Fleet Overview').waitFor();
await page.getByText('Out of Service Trucks').waitFor();
await page.getByText('OUT OF SERVICE').first().waitFor();
ok('Manager fleet overview with OOS trucks on top');
await page.screenshot({ path: `${shots}/10-manager.png` });

// ---- Reset demo ----
await page.goto(BASE + '#/manager/more');
await page.getByText('Reset Demo').click();
await page.getByText('Reset demo data?').waitFor();
await page.getByRole('button', { name: 'Reset', exact: true }).click();
await page.getByRole('button', { name: 'Continue as Driver' }).waitFor();
const stored = await page.evaluate(() => localStorage.getItem('dvir-fleet-demo-v1'));
const parsed = JSON.parse(stored);
if (parsed.inspections.some((i) => i.items?.some?.((it) => it.notes?.includes('Low tread')))) {
  throw new Error('Reset did not clear demo inspection');
}
ok('Reset demo restores seed state');

await browser.close();
console.log('\nALL E2E CHECKS PASSED');
