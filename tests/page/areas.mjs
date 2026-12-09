// The join page's 2D view with kept areas cut by the GM's walls, in a real browser: builds tests/page/areasPage.mts, serves it, and checks
// every area body lies under the fog (a cut one as the walls leave it), and
// takes screenshots. Usage: node tests/page/areas.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/areas');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { areasPage: 'tests/page/areasPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/areas.html', join(out, 'index.html'));
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = createServer((request, response) => {
  const path = join(out, decodeURIComponent(new URL(request.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  try {
    response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    response.end(readFileSync(path));
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/`;
const playwright = await import(process.env.PLAYWRIGHT_MODULE ? `file://${resolve(process.env.PLAYWRIGHT_MODULE, 'index.mjs')}` : 'playwright');
const { chromium } = playwright.default ?? playwright;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(url);
await page.waitForFunction(() => window.areasTest?.ready, null, { timeout: 30000 });

const differing = (a, b) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) count++;
  return count;
};
const whole = [0, 0, 700, 500];
const read = () => page.evaluate((r) => window.areasTest.pixels(...r), whole);



const show = async (list, cuts, fog = {}) => { await page.evaluate(([l, c, f]) => window.areasTest.show(l, c, f), [list, cuts, fog]); await wait(500); return read(); };
const count = (data, test, [x0, x1] = [0, 700]) => { let n = 0; for (let i = 0; i < data.length; i += 4) { const x = (i / 4) % 700; if (x >= x0 && x < x1 && test(data[i], data[i + 1], data[i + 2])) n++; } return n; };
const red = (r, g, b) => r > 120 && g < 90 && b < 90;
const green = (r, g, b) => g > 120 && r < 90 && b < 90;
// The map is 1400 x 1000 shown at half size: a red circle round (350, 350) reaches screen x 70..280; the left half of it is what the cut leaves.
const cut = { a: [[140, 140, 350, 140, 350, 560, 140, 560]] };
const list = [
  { id: 'a', owner: 'gm', shape: 'circle', start: { x: 350, y: 350 }, end: { x: 560, y: 350 }, color: '#ff2020', kind: 'area' },
  { id: 'b', owner: 'gm', shape: 'circle', start: { x: 1000, y: 350 }, end: { x: 1140, y: 350 }, color: '#20ff20', kind: 'area' },
];
const open = await show(list, null);
check('an area with no cut is whole (no fog)', count(open, red, [95, 180]) > 150 && count(open, red, [196, 285]) > 150 && count(open, green, [430, 580]) > 100);
await page.screenshot({ path: join(shots, 'areas-whole.png') });
const cutDrawn = await show(list, cut);
check('a cut area is drawn as the walls leave it: the half left of the cut stays, the rest is gone', count(cutDrawn, red, [95, 180]) > 150 && count(cutDrawn, red, [196, 285]) === 0, `${count(cutDrawn, red, [95, 180])} / ${count(cutDrawn, red, [196, 285])}`);
check('an area the cuts do not name is still drawn whole', count(cutDrawn, green, [430, 580]) > 100);
await page.screenshot({ path: join(shots, 'areas-cut.png') });
const veiled = { f: { type: 'rectangle', erase: false, order: 1, x: 0, y: 0, width: 1400, height: 1000 } };
const fogged = await show(list, cut, veiled);
check('under the fog a cut area shows nothing of itself (its walls stay unsaid)', count(fogged, red) === 0, String(count(fogged, red)));
const foggedWhole = await show(list, null, veiled);
check('an area without a cut lies under the fog too, as Atlas lays every body under its lighting', count(foggedWhole, red) === 0 && count(foggedWhole, green) === 0, `${count(foggedWhole, red)} / ${count(foggedWhole, green)}`);
const carved = { f: { type: 'rectangle', erase: false, order: 1, x: 0, y: 0, width: 1400, height: 1000 }, g: { type: 'rectangle', erase: true, order: 2, x: 700, y: 0, width: 700, height: 1000 } };
const partly = await show(list, null, carved);
check('an uncut area shows only where the fog is cleared (the green one, on the cleared side)', count(partly, green) > 100 && count(partly, red) === 0, `${count(partly, green)} / ${count(partly, red)}`);
await page.screenshot({ path: join(shots, 'areas-fog.png') });
const clear = await show(list, null);
check('taking the cuts away draws the areas whole again', count(clear, red, [196, 285]) > 150);
check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
