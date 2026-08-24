/**
 * The deployed artifact, not the dev one.
 *
 * GitHub Pages serves a project site from /<repo>/, and every piece of the app
 * that carries a URL has to agree about that: the router basename, the asset
 * paths in index.html, the manifest's scope and start_url, and the service
 * worker's navigation fallback. A single one of them hardcoding "/" is invisible
 * in dev and breaks the app the moment it is opened on a phone — which is the
 * only place most of this is ever exercised.
 *
 * Run by e2e/run.mjs after the normal smoke run, against a build made with
 * APP_BASE set.
 */
import { chromium } from 'playwright';

const PORT = process.env.SUBPATH_PORT ?? '4174';
const PREFIX = process.env.SUBPATH_PREFIX ?? '/Web';
const BASE = `http://127.0.0.1:${PORT}${PREFIX}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });

const fails = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) fails.push(name);
};

await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
check('app boots from a subpath', (await page.locator('body').innerText()).includes('Fleet'));

// Every internal link has to carry the base, or tapping one leaves the app.
await page.getByRole('link', { name: 'Tickets' }).first().click();
await page.waitForTimeout(1200);
check('navigation stays inside the base path', page.url().startsWith(`${BASE}/tickets`), page.url());
const ticketsText = await page.locator('body').innerText();
check('the route actually rendered', /Repair tickets/i.test(ticketsText), ticketsText.replace(/\n+/g, ' ').slice(0, 120));

// A deep link is what a shared URL or a re-opened home-screen icon looks like.
await page.goto(`${BASE}/vehicles`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
check('a deep link renders its page', (await page.locator('body').innerText()).includes('Tractors, trucks and trailers'));

const manifest = await page.evaluate(async () => {
  const href = document.querySelector('link[rel=manifest]')?.getAttribute('href');
  if (!href) return null;
  return { href, body: await (await fetch(href)).json() };
});
check('the manifest is fetched from the base path', manifest?.href?.startsWith(`${PREFIX}/`), manifest?.href);
check('the installed app scopes to the base path',
  manifest?.body?.scope === `${PREFIX}/` && manifest?.body?.start_url === `${PREFIX}/`,
  JSON.stringify({ scope: manifest?.body?.scope, start_url: manifest?.body?.start_url }));

const icon = await page.evaluate(async (prefix) => {
  const res = await fetch(`${prefix}/icons/icon-192.png`);
  return { ok: res.ok, type: res.headers.get('content-type') };
}, PREFIX);
check('the home-screen icon resolves', icon.ok && String(icon.type).includes('png'), JSON.stringify(icon));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await page.screenshot({ path: 'e2e/screenshots/22-subpath-phone.png' });
await browser.close();

console.log(fails.length === 0 ? '\nsubpath build OK' : `\nFAILED: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
