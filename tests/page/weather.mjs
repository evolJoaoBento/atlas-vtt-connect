// The join page's 2D view with weather in a real browser: builds tests/page/weatherPage.mts, serves it, and for each kind of weather
// checks the canvas shows it over the map, that the fog's corner stays clear of it, that it moves, that no weather costs no frames, and
// takes a screenshot of each. Usage: node tests/page/weather.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/weather');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { weatherPage: 'tests/page/weatherPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/weather.html', join(out, 'index.html'));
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
const page = await browser.newPage({ viewport: { width: 480, height: 360 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(url);
await page.waitForFunction(() => window.weatherTest?.ready, null, { timeout: 30000 });

/** How many pixels of a rectangle differ from `base` (the bare map's), and the sum of their differences. */
const differing = (a, b) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) count++;
  return count;
};
const left = [0, 0, 180, 360];
// Inside the fog, a pixel in from the map's edges: the fog image's own edge is antialiased there, as it always was.
const fogged = [336, 20, 144, 320];
const read = (rect) => page.evaluate((r) => window.weatherTest.pixels(...r), rect);

await page.evaluate(() => window.weatherTest.show(null));
await wait(300);
const bareLeft = await read(left);
const bareFog = await read(fogged);
const drawnBare = await page.evaluate(() => window.weatherTest.drawn());
await wait(500);
check('no weather asks the weather layer for nothing: no GL canvas made', await page.evaluate(() => document.querySelectorAll('canvas').length === 1));
check('and the view is at rest', (await page.evaluate(() => window.weatherTest.drawn())) === drawnBare);

for (const kind of (process.env.KINDS ?? 'snow,rain,embers,sand,clouds,mist').split(',')) {
  await page.evaluate((k) => window.weatherTest.show({ kind: k, direction: 135, speed: 0.4, density: 0.8 }), kind);
  await wait(700);
  const first = await read(left);
  const fogNow = await read(fogged);
  await wait(500);
  const second = await read(left);
  check(`${kind}: it shows over the map`, differing(first, bareLeft) > 100, `${differing(first, bareLeft)} pixels`);
  check(`${kind}: it moves`, differing(first, second) > 30, `${differing(first, second)} pixels`);
  check(`${kind}: the fogged ground is untouched by it`, differing(fogNow, bareFog) === 0, `${differing(fogNow, bareFog)} pixels`);
  await page.screenshot({ path: join(shots, `weather-${kind}.png`) });
}

await page.evaluate(() => window.weatherTest.show(null));
await wait(300);
check('weather taken away leaves the bare map', differing(await read(left), bareLeft) === 0);
const idle = await page.evaluate(() => window.weatherTest.drawn());
await wait(500);
check('and the view is at rest again', (await page.evaluate(() => window.weatherTest.drawn())) === idle);
check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
