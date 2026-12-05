// The join page's 2D view with animated token art in a real browser: builds tests/page/animatedTokensPage.mts, serves it with tiny
// fixtures (a WebM, an animated GIF and PNG, a still PNG), and checks that a video token plays muted and looped while it is drawn and
// rests when it is not, that an animated picture plays its frames with its transparency, that a still token asks for nothing, and
// that the view is drawn at the moving art's own pace (not every display frame). Takes a screenshot to look at.
// Usage: node tests/page/animatedTokens.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/animated-tokens');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { animatedTokensPage: 'tests/page/animatedTokensPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/animatedTokens.html', join(out, 'index.html'));
for (const name of readdirSync('tests/page/fixtures')) copyFileSync(join('tests/page/fixtures', name), join(out, name));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webm': 'video/webm', '.gif': 'image/gif', '.png': 'image/png' };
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

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 200 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(url);
await page.waitForFunction(() => window.tokensTest?.ready, null, { timeout: 30000 });
const test = (call, ...args) => page.evaluate(([name, rest]) => window.tokensTest[name](...rest), [call, args]);

const loaded = await page.evaluate(async (base) => {
  const t = window.tokensTest;
  return [await t.load('clip', `${base}sweep.webm`, 'video/webm'), await t.load('gif', `${base}walk.gif`, 'image/gif'), await t.load('apng', `${base}pulse.png`, 'image/png'), await t.load('flat', `${base}flat.png`, 'image/png')];
}, url);
check('the page decodes the four files', loaded.every(Boolean), JSON.stringify(loaded));
const kinds = await page.evaluate(() => ['clip', 'gif', 'apng', 'flat'].map((id) => window.tokensTest.kind(id)));
check('a video is a video, an animated GIF or PNG a canvas it draws frames on, a one-frame PNG a still picture', JSON.stringify(kinds) === JSON.stringify(['video', 'canvas', 'canvas', 'still']), JSON.stringify(kinds));
const idle = await test('video', 'clip');
check('a video nobody draws is not playing: nothing is decoded for it', idle && idle.paused && idle.muted && idle.loop, JSON.stringify(idle));

// Tokens: a video token (its still beside it), an animated GIF, an animated PNG.
await test('show', [{ id: 'v', image: 'flat', video: 'clip' }, { id: 'g', image: 'gif' }, { id: 'a', image: 'apng' }]);
await wait(1200);
const playing = await test('video', 'clip');
check('a video token plays, muted and looped, while the view draws it', playing && !playing.paused && playing.muted && playing.loop, JSON.stringify(playing));
await wait(400);
const later = await test('video', 'clip');
check('and its time moves on', later.time !== playing.time, JSON.stringify([playing, later]));
// The colour at each token's middle over a second, sampled every 100 ms: the pictures change.
const sample = async (x) => { const colours = new Set(); for (let i = 0; i < 12; i++) { const [r, g, b, a] = await test('pixels', x, 100, 1, 1); colours.add(`${r},${g},${b},${a}`); await wait(90); } return colours; };
const video = await sample(80);
const gif = await sample(240);
const apng = await sample(400);
check('the video token\'s picture changes', video.size >= 2, JSON.stringify([...video]));
check('an animated GIF token plays its frames', gif.size >= 2, JSON.stringify([...gif]));
check('an animated PNG token plays its frames', apng.size >= 2, JSON.stringify([...apng]));
// Transparency: the corner of the GIF's disc (outside its circle, inside the token's square) shows the map under it, not black.
const corner = await test('pixels', 240 - 20, 100 - 20, 1, 1);
check('the picture\'s transparency is kept: the map shows through where it is clear', corner[3] === 255 && !(corner[0] === 0 && corner[1] === 0 && corner[2] === 0), JSON.stringify(corner));
await page.screenshot({ path: join(shots, 'animated-tokens.png') });
// The view is drawn at the art's own pace, not every display frame.
const before = await test('drawn');
await wait(1000);
const frames = (await test('drawn')) - before;
check('the view is drawn at the moving art\'s pace (about 25 a second, not every display frame)', frames >= 10 && frames <= 35, String(frames));

// Moving art that is not drawn rests, and the view is at rest.
await test('show', [{ id: 'f', image: 'flat' }]);
await wait(800);
const rested = await test('video', 'clip');
check('a video no token shows any more pauses a moment after the last draw', rested.paused, JSON.stringify(rested));
const at = await test('drawn');
await wait(600);
check('and a view of still tokens is at rest', (await test('drawn')) === at);
check('no errors in the page', errors.length === 0, errors.join(' | '));
await test('dispose');
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
