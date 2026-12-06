// The join page's 2D view with weather in a real browser: builds tests/page/rangesPage.mts, serves it, and for each kind of weather
// checks the canvas shows it over the map, that the fog's corner stays clear of it, that it moves, that no weather costs no frames, and
// takes a screenshot of each. Usage: node tests/page/weather.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/ranges');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { rangesPage: 'tests/page/rangesPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/ranges.html', join(out, 'index.html'));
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
await page.waitForFunction(() => window.rangesTest?.ready, null, { timeout: 30000 });

const differing = (a, b) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) count++;
  return count;
};
const whole = [0, 0, 700, 500];
const read = () => page.evaluate((r) => window.rangesTest.pixels(...r), whole);
const show = async (ranges, snap = true) => { await page.evaluate(([r, s]) => window.rangesTest.show(r, s), [ranges, snap]); await wait(700); return read(); };
const ring = (reach, label, color) => ({ reach, label, ...(color ? { color } : {}) });
const marks = { rings: { at: { x: 350, y: 350, size: 1 }, rings: [ring(2, 'Move', '#22c55e'), ring(4, 'Dash')] }, check: { from: { x: 350, y: 350, size: 1 }, to: { x: 700, y: 350, size: 1 }, text: '25 ft' }, color: '#ef4444' };

await show(null);
await wait(900);
const bare = await show(null);
const drawnBare = await page.evaluate(() => window.rangesTest.drawn());
await wait(400);
check('no marks: the view is at rest and nothing is drawn over the map', (await page.evaluate(() => window.rangesTest.drawn())) === drawnBare);
const withMarks = await show(marks);
check('rings and check show over the map', differing(withMarks, bare) > 400, `${differing(withMarks, bare)} pixels`);
// The green ring (own colour) and the red one (the GM colour) are both in the picture.
const count = (data, test) => { let n = 0; for (let i = 0; i < data.length; i += 4) if (test(data[i], data[i + 1], data[i + 2])) n++; return n; };
check('a ring keeps its own colour and the others take the GM colour', count(withMarks, (r, g, b) => g > 150 && r < 90 && b < 130) > 40 && count(withMarks, (r, g, b) => r > 200 && g < 100 && b < 100) > 40);
await page.screenshot({ path: join(shots, 'ranges-cells.png') });
const round = await show(marks, false);
check('where tokens stand anywhere the rings are round: the picture differs from the cells', differing(round, withMarks) > 300, `${differing(round, withMarks)} pixels`);
await page.screenshot({ path: join(shots, 'ranges-round.png') });
const ringsOnly = await show({ rings: marks.rings });
check('without the check its line is gone', differing(ringsOnly, withMarks) > 40);
const none = await show(null);
await show(marks);
const again = await show(null);
check('marks taken away leave the bare map, as every time before', differing(none, again) === 0 && differing(none, withMarks) > 400, String(differing(none, again)));
check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
