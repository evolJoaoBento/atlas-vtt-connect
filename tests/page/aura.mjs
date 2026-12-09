// The join page's 2D view with an aura around a token, in a real browser: builds tests/page/auraPage.mts, serves it, and checks the aura is drawn as
// Atlas's `placeAura` shape at known cells (a square on a square grid with equidistant diagonals, stepped corners with Euclidean ones, a ring of
// hexes on a hex grid, a circle where tokens stand anywhere), follows its token, and takes screenshots.
// Usage: node tests/page/aura.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/aura');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { auraPage: 'tests/page/auraPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/aura.html', join(out, 'index.html'));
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
await page.waitForFunction(() => window.auraTest?.ready, null, { timeout: 30000 });

// The map is 1400 x 1000, fitted to the screen: `toScreen` takes a point of the map to the canvas (read once the camera has settled).
const read = () => page.evaluate(() => window.auraTest.pixels(0, 0, 700, 500));
const show = async (options) => { await page.evaluate((o) => window.auraTest.show(o), options); await wait(400); return read(); };
const tint = (data, x, y) => { const i = (Math.round(y) * 700 + Math.round(x)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
const same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= 6;
let to = (x, y) => [x, y];
const centre = (c, r) => to((c + 0.5) * 70, (r + 0.5) * 70);
const measures = { a: { shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], aura: { token: 't1', reach: 10 }, color: '#ff2020' } };
const options = (extra = {}) => ({ grid: 'square', rule: 'equidistant', snap: true, tokens: { t1: { x: 455, y: 385, size: 1 } }, measures, ...extra });
// Cells at (dc, dr) from the token's cell (6, 5) that the aura holds, as measured against the scene without it.
const filledAt = (data, empty, c, r) => !same(tint(data, ...centre(c, r)), tint(empty, ...centre(c, r)));

const empty = await show(options({ measures: {} }));
const [origin, far] = await page.evaluate(() => [window.auraTest.screen({ x: 0, y: 0 }), window.auraTest.screen({ x: 1400, y: 1000 })]);
to = (x, y) => [origin.x + (x / 1400) * (far.x - origin.x), origin.y + (y / 1000) * (far.y - origin.y)];
const square = await show(options());
const cells = (data, list) => list.map(([dc, dr]) => filledAt(data, empty, 6 + dc, 5 + dr));
const all = (list) => list.every(Boolean);
check('a square grid with equidistant diagonals: the aura is the 5 x 5 square, corners filled', all(cells(square, [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1]])));
check('a square grid: nothing past its reach', !cells(square, [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3]]).some(Boolean), JSON.stringify(cells(square, [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3]])));
await page.screenshot({ path: join(shots, 'aura-square.png') });

const stepped = await show(options({ rule: 'euclidean' }));
check('Euclidean diagonals: the aura is stepped, its corner cells are not in it', !cells(stepped, [[2, 2], [-2, 2], [2, -2], [-2, -2]]).some(Boolean) && all(cells(stepped, [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1]])), JSON.stringify(cells(stepped, [[2, 2], [2, 0], [1, 1]])));
await page.screenshot({ path: join(shots, 'aura-stepped.png') });

const movedTokens = { t1: { x: 665, y: 385, size: 1 } };
const movedEmpty = await show(options({ measures: {}, tokens: movedTokens }));
const moved = await show(options({ tokens: movedTokens }));
check('the aura follows its token when the token moves three cells', filledAt(moved, movedEmpty, 9 + 2, 5) && filledAt(moved, movedEmpty, 9 - 2, 5) && !filledAt(moved, movedEmpty, 9 - 3, 5) && !filledAt(moved, movedEmpty, 6, 5));
const grownTokens = { t1: { x: 490, y: 420, size: 2 } };
const grownEmpty = await show(options({ measures: {}, tokens: grownTokens }));
const grown = await show(options({ tokens: grownTokens }));
check('and grows with it: a token twice as wide has the 6 x 6 square', filledAt(grown, grownEmpty, 7 + 2, 6 + 2) && filledAt(grown, grownEmpty, 7 - 3, 6 - 3) && !filledAt(grown, grownEmpty, 7 + 3, 6) && !filledAt(grown, grownEmpty, 7 + 3, 6 + 3));
await page.screenshot({ path: join(shots, 'aura-grown.png') });

const free = await show(options({ snap: false, tokens: { t1: { x: 455, y: 385, size: 1 } } }));
check('where tokens stand anywhere it is a circle, no corners', filledAt(free, empty, 6 + 2, 5) && !filledAt(free, empty, 6 + 2, 5 + 2) && !filledAt(free, empty, 6 - 2, 5 - 2));
await page.screenshot({ path: join(shots, 'aura-free.png') });

const hex = await show(options({ grid: 'hex-horizontal', measures: { a: { ...measures.a, aura: { token: 't1', reach: 5 } } } }));
const ring = await page.evaluate(() => window.auraTest.templates()[0]?.auraRings ?? []);
check('on a hex grid a reach of one cell is the ring of seven hexes: one outline of 18 corners', ring.length === 1 && ring[0].length === 18, JSON.stringify(ring.map((r) => r.length)));
// Every corner of the outline is drawn, and a point well past it is not.
const hexEmpty = await show(options({ grid: 'hex-horizontal', measures: {} }));
const nearCorner = (p) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !same(tint(hex, to(p.x, p.y)[0] + dx, to(p.x, p.y)[1] + dy), tint(hexEmpty, to(p.x, p.y)[0] + dx, to(p.x, p.y)[1] + dy)));
const onOutline = ring[0]?.every(nearCorner) ?? false;
check('the hex outline is drawn through its corners', onOutline);
check('nothing is drawn three hexes out', same(tint(hex, ...to(455 + 420, 385)), tint(hexEmpty, ...to(455 + 420, 385))));
await show(options({ grid: 'hex-horizontal', measures: { a: { ...measures.a, aura: { token: 't1', reach: 5 } } } }));
await page.screenshot({ path: join(shots, 'aura-hex.png') });

check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
