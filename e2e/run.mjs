/**
 * Builds the app, serves the build, generates a fixture, and drives the real UI
 * in Chromium. Exists because unit tests cannot tell you that the dashboard
 * renders a total with nothing underneath it — only a browser can.
 */
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 4173;

/**
 * Find a Chromium to drive.
 *
 * Environments that preinstall browsers (PLAYWRIGHT_BROWSERS_PATH) may carry a
 * different revision than the installed Playwright expects, in which case its
 * own lookup fails. Resolving the binary directly avoids downloading a second
 * copy of Chromium just to run a smoke test.
 */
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

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log('› building');
run('npm', ['run', 'build']);

console.log('› generating fixture');
const gen = spawnSync('npx', ['vite-node', 'e2e/fixture.ts'], { encoding: 'utf8' });
if (gen.status !== 0) {
  console.error(gen.stderr);
  process.exit(1);
}

console.log('› serving');
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1'], {
  stdio: 'ignore',
});

let ok = false;
for (let i = 0; i < 40 && !ok; i++) {
  await sleep(250);
  ok = await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.ok).catch(() => false);
}
if (!ok) {
  server.kill();
  console.error('preview server never came up');
  process.exit(1);
}

const chromium = findChromium();
const smoke = spawnSync('node', ['e2e/smoke.mjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    FIXTURE_CSV: gen.stdout,
    ...(chromium ? { CHROMIUM_PATH: chromium } : {}),
  },
});

server.kill();
process.exit(smoke.status ?? 1);
