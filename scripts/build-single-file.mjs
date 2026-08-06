/**
 * Build the whole app as ONE self-contained HTML fragment.
 *
 * The normal build is a PWA: many chunks, a service worker, a manifest, a set of
 * icon files, and a host that rewrites unknown paths to index.html. That needs
 * somewhere to host it. This build targets the opposite situation — a single
 * file pasted at a URL, with a strict content-security policy that blocks every
 * external request, and no control over routing.
 *
 * So: no service worker, no code splitting, no separate assets, hash routes, and
 * the CSS and JS folded into the markup. Everything else is the same app running
 * the same code, storing the same data in the same IndexedDB.
 *
 *   node scripts/build-single-file.mjs [outfile]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = 'dist-single';
const outFile = process.argv[2] ?? 'dist-single/app.html';

if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });

const build = spawnSync('npx', ['vite', 'build', '--config', 'vite.single.config.ts'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_HASH_ROUTER: '1' },
});
if (build.status !== 0) process.exit(build.status ?? 1);

const assets = join(OUT_DIR, 'assets');
const files = readdirSync(assets);
const js = files.filter((f) => f.endsWith('.js'));
const css = files.filter((f) => f.endsWith('.css'));

// inlineDynamicImports + cssCodeSplit:false must collapse to exactly one of
// each. More than one means a chunk would silently go missing from the output.
if (js.length !== 1 || css.length !== 1) {
  console.error(`expected 1 js and 1 css, got ${js.length} and ${css.length}: ${files.join(', ')}`);
  process.exit(1);
}

const script = readFileSync(join(assets, js[0]), 'utf8');
const styles = readFileSync(join(assets, css[0]), 'utf8');

/*
 * A body fragment, not a document. The host wraps this in its own
 * <!doctype>/<head>/<body>, so emitting those here would nest one document
 * inside another.
 *
 * The script closes with </scr' + 'ipt> nowhere in the bundle by construction —
 * Vite escapes any literal occurrence — but the guard below fails loudly rather
 * than shipping markup that terminates early and renders a blank page.
 */
if (/<\/script/i.test(script)) {
  console.error('bundle contains a literal </script; it cannot be inlined safely');
  process.exit(1);
}

const html = `<style>
${styles}
</style>

<div id="root"></div>

<script type="module">
${script}
</script>
`;

writeFileSync(outFile, html);

const kb = (n) => `${Math.round(n / 1024)} kB`;
console.log(`\n${outFile}  ${kb(html.length)}  (css ${kb(styles.length)}, js ${kb(script.length)})`);
