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

// A moved aura with a stale cut: the told cut follows the area (shifted by its move) until a new one comes.
const movedBy = (dx) => [{ ...list[0], start: { x: 350 + dx, y: 350 }, end: { x: 560 + dx, y: 350 } }, list[1]];
await show(list, cut);
const stale = await show(movedBy(200), cut);
check('a moved aura with a stale cut draws the cut at its new place', count(stale, red, [185, 270]) > 150 && count(stale, red, [290, 380]) === 0 && count(stale, red, [80, 160]) === 0, `${count(stale, red, [185, 270])} / ${count(stale, red, [290, 380])} / ${count(stale, red, [80, 160])}`);
await page.screenshot({ path: join(shots, 'areas-cut-shifted.png') });
const fresh = await show(movedBy(200), { a: [[340, 140, 550, 140, 550, 560, 340, 560]] });
check('the new cut told for the new place is used as it is', count(fresh, red, [185, 270]) > 150 && count(fresh, red, [290, 380]) === 0);
await show(list, cut);
const far = await show(movedBy(300), cut);
check('a cut moved past the aura\'s radius means nothing: the area is drawn whole', count(far, red, [290, 380]) > 150 && count(far, red, [250, 290]) > 100, `${count(far, red, [290, 380])}`);
await show(list, null);

// ── Effects: Atlas's own shaders in a WebGL canvas of their own, where the flat fill was ──
// The map (1400 x 1000) is shown 656 pixels wide from (22, 15): a circle round (350, 350) of radius 210 is round screen (186, 179) of radius 98.
await show([], null);
check('a scene with no area effect makes no WebGL context and draws no frame on its own', (await page.evaluate(() => window.areasTest.contexts())) === 0);
const idle = async () => { const before = await page.evaluate(() => window.areasTest.frames()); await wait(500); return (await page.evaluate(() => window.areasTest.frames())) - before; };
check('...and the areas with no effect ask for no frame once drawn', (await idle()) === 0);
const fire = { id: 'e', owner: 'gm', shape: 'circle', start: { x: 350, y: 350 }, end: { x: 560, y: 350 }, color: '#ff2020', kind: 'area', effect: 'fire' };
const inside = (data, [cx, cy, r]) => { const out = []; for (let i = 0; i < data.length; i += 4) { const x = (i / 4) % 700; const y = Math.floor(i / 4 / 700); if (Math.hypot(x - cx, y - cy) <= r) out.push(i); } return out; };
const colours = (data, indexes) => new Set(indexes.map((i) => `${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`)).size;
// Pixels outside every circle `[cx, cy, r]` of `keep` that are not the same as in `base`. (Frames that go on drawing settle the camera a hair differently from a still scene, so the baseline is a scene that animates too: see `calm`.)
const outsideDiffering = (data, base, keep) => { let n = 0; for (let i = 0; i < data.length; i += 4) { const x = (i / 4) % 700; const y = Math.floor(i / 4 / 700); if (keep.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) <= r)) continue; if (Math.abs(data[i] - base[i]) + Math.abs(data[i + 1] - base[i + 1]) + Math.abs(data[i + 2] - base[i + 2]) > 0) n++; } return n; };
const core = [186, 179, 85];
const between = (data) => { const out = []; // Between two lines of the grid (which lie 33 pixels apart here, on x = 153, 186 and y = 146, 179).
  for (let y = 151; y < 175; y++) for (let x = 158; x < 182; x++) out.push((y * 700 + x) * 4); return out; };
const flat = await show([{ ...fire, effect: undefined }], null);
check('an area with no effect is one flat colour inside', colours(flat, between(flat)) <= 3, String(colours(flat, between(flat))));
// A small fire in the far corner keeps the page animating in the baseline, as it does with the effect under test.
const corner = { ...fire, id: 'c', start: { x: 1200, y: 850 }, end: { x: 1270, y: 850 } };
const cornerAt = [584, 413, 50];
await show([corner], null);
await wait(800);
const calm = await read();
const fx = await show([fire, corner], null);
await wait(300);
check('an area with an effect draws pixels that are not flat inside its shape', colours(fx, inside(fx, core)) > 12, String(colours(fx, inside(fx, core))));
check('...and draws nothing outside its shape (outside it, the pixels are the map\'s)', outsideDiffering(fx, calm, [[186, 179, 108], cornerAt]) === 0, String(outsideDiffering(fx, calm, [[186, 179, 108], cornerAt])));
check('an effect makes one WebGL context', (await page.evaluate(() => window.areasTest.contexts())) === 1);
check('an effect asks for frames while it plays', (await idle()) > 3);
const later = await read();
check('...and moves', differing(fx, later) > 100, String(differing(fx, later)));
await page.screenshot({ path: join(shots, 'areas-effect-fire.png') });
// The effect fades with the measure's alpha (Atlas: the mesh's alpha, 1 where the area is whole): how far inside it lies from the map under it.
const lift = (data, base, indexes) => { let sum = 0; for (const i of indexes) sum += Math.abs(data[i] - base[i]) + Math.abs(data[i + 1] - base[i + 1]) + Math.abs(data[i + 2] - base[i + 2]); return sum; };
await show([corner], null);
await wait(300);
const baseMap = await read();
const fullFx = await show([fire, corner], null);
const halfFx = await show([{ ...fire, alpha: 0.5 }, corner], null);
const goneFx = await show([{ ...fire, alpha: 0 }, corner], null);
const fullLift = lift(fullFx, baseMap, inside(fullFx, core));
const halfLift = lift(halfFx, baseMap, inside(halfFx, core));
const goneLift = lift(goneFx, baseMap, inside(goneFx, core));
check('a half-alpha area shows a fainter effect than a whole one', halfLift > 0 && halfLift < fullLift * 0.8, `${halfLift} / ${fullLift}`);
check('...and an area of no alpha shows none of it', goneLift < fullLift * 0.1, `${goneLift} / ${fullLift}`);
const left = { e: [[140, 140, 350, 140, 350, 560, 140, 560]] };
const cutFx = await show([fire, corner], left);
await wait(300);
const rightHalf = inside(cutFx, [186, 179, 92]).filter((i) => (i / 4) % 700 > 190);
const leftHalf = inside(cutFx, [186, 179, 92]).filter((i) => (i / 4) % 700 < 182);
let rightDiffering = 0;
for (const i of rightHalf) if (Math.abs(cutFx[i] - calm[i]) + Math.abs(cutFx[i + 1] - calm[i + 1]) + Math.abs(cutFx[i + 2] - calm[i + 2]) > 0) rightDiffering++;
check('an effect is cut by the walls as its area is: nothing of it past the cut', rightDiffering === 0, String(rightDiffering));
check('...and still drawn on the side the walls leave', colours(cutFx, leftHalf) > 12, String(colours(cutFx, leftHalf)));
await page.screenshot({ path: join(shots, 'areas-effect-cut.png') });
const noneVeiled = await show([], null, veiled);
const fogFx = await show([fire], null, veiled);
const sixOutside = 0;
check('an effect lies under the fog: nothing of it shows where the player sees nothing', differing(fogFx, noneVeiled) === 0, String(differing(fogFx, noneVeiled)));
const many = ['fire', 'frost', 'lightning', 'mist', 'radiance', 'shadow'].map((effect, index) => ({ ...fire, id: `m${index}`, effect, start: { x: 120 + index * 220, y: 700 }, end: { x: 120 + index * 220 + 90, y: 700 }, color: '#40a0ff' }));
const contextsBefore = await page.evaluate(() => window.areasTest.contexts());
const six = await show(many, null);
for (const [index, effect] of ['fire', 'frost', 'lightning', 'mist', 'radiance', 'shadow'].entries()) {
  const centre = [22 + (120 + index * 220) * 0.4686, 15 + 700 * 0.4686, 30];
  check(`the ${effect} look draws in its area`, colours(six, inside(six, centre)) > 6, String(colours(six, inside(six, centre))));
}
check('six effects share the one WebGL context', (await page.evaluate(() => window.areasTest.contexts())) === contextsBefore);
await page.screenshot({ path: join(shots, 'areas-effects-six.png') });
await show([{ ...fire, effect: undefined }], null);
check('with the effects gone the page asks for no frame again', (await idle()) === 0);
const again = await show([fire], null);
check('an effect that returns draws again', colours(again, inside(again, core)) > 12);

const bare = await browser.newPage({ viewport: { width: 700, height: 500 } });
await bare.goto(`${url}?nogl`);
await bare.waitForFunction(() => window.areasTest?.ready, null, { timeout: 30000 });
await bare.evaluate(([l]) => window.areasTest.show(l, null, {}), [[fire]]);
await wait(500);
const noGl = await bare.evaluate(() => window.areasTest.pixels(0, 0, 700, 500));
check('without WebGL 2 the area keeps its flat colour', colours(noGl, between(noGl)) <= 3 && count(noGl, red, [95, 255]) > 150, `${colours(noGl, between(noGl))} / ${count(noGl, red, [95, 255])}`);
await bare.close();
check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
