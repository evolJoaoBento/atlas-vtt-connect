// The join page's turn banner in a real browser: builds tests/page/turnbannerPage.mts, serves it, and checks that the banner appears
// when the turn moves on with the right name (and "Round N" where a round begins), not for a hidden turn holder, not for a first
// look or a scene change, not when the GM's Turn banner switch is off, that a fight's start and end say so, that it stands in the
// middle of the table over the map and the list, dims the table and leaves after its time; and takes screenshots on a desktop
// window and a phone.
// Usage: node tests/page/turnbanner.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window, document, getComputedStyle */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/turnbanner');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { turnbannerPage: 'tests/page/turnbannerPage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/turnbanner.html', join(out, 'index.html'));
for (const file of ['style.css', 'atlas-initiative.css', 'atlas-turn-banner.css', 'token-ring-small.webp']) copyFileSync(join('online-client', file), join(out, file));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' };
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
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(url);
await page.waitForFunction(() => window.bannerTest?.ready, null, { timeout: 30000 });

const show = (options) => page.evaluate((o) => window.bannerTest.show(o), options);
const wait = (ms) => page.waitForTimeout(ms);
/** What the banner standing says, where it is and whether the table is dimmed. */
const banner = () => page.evaluate(() => {
  const element = [...document.querySelectorAll('.atlas-turn-banner:not(.atlas-turn-banner--leaving)')].at(-1);
  if (!element) return null;
  const box = element.getBoundingClientRect();
  const dim = getComputedStyle(document.getElementById('turn-banner'), '::before').opacity;
  const text = (selector) => element.querySelector(selector)?.textContent ?? null;
  const portrait = element.querySelector('.atlas-turn-banner__portrait');
  return {
    kind: element.classList.contains('atlas-turn-banner--fight') ? [...element.classList].find((c) => /fight-(start|end)$/.test(c)) : 'turn',
    eyebrow: text('.atlas-turn-banner__eyebrow'), title: text('.atlas-turn-banner__title') ?? text('.atlas-fight-banner__title'),
    portrait: portrait ? { ring: !!portrait.querySelector('.atlas-token-ring'), img: portrait.querySelector('img')?.complete === true, flash: element.style.getPropertyValue('--atlas-turn-banner-flash') } : null,
    centreX: Math.round(box.left + box.width / 2), centreY: Math.round(box.top + box.height / 2), dim: Number(dim),
  };
});
const count = () => page.evaluate(() => document.querySelectorAll('.atlas-turn-banner').length);

// First look at a scene: the fight was running before anyone watched
await show({ turn: 'ana', round: 1 });
await wait(300);
check('nothing is said on the first look at a scene', (await count()) === 0);

// The turn moves on
await show({ turn: 'orc', round: 1 });
await wait(900);
let state = await banner();
check('the next turn names its combatant, with its art, "Turn" above', state?.kind === 'turn' && state.title === 'Orc' && state.eyebrow === 'Turn' && state.portrait?.img === true, JSON.stringify(state));
check('an unringed token has no ring on the banner', state?.portrait?.ring === false, JSON.stringify(state));
check('it stands in the middle of the table, over the map and the list, and dims the table', state && Math.abs(state.centreX - 640) <= 2 && Math.abs(state.centreY - 360) <= 2 && state.dim > 0.9, JSON.stringify(state));
check('the host overlays the table above the list and takes no clicks', await page.evaluate(() => {
  const host = getComputedStyle(document.getElementById('turn-banner'));
  return host.position === 'fixed' && host.pointerEvents === 'none' && Number(host.zIndex) > Number(getComputedStyle(document.getElementById('initiative-panel')).zIndex);
}));
await page.screenshot({ path: join(shots, 'banner-turn-desktop.png') });

// A new round begins at Ana, whose token has a ring in its own colour
await show({ turn: 'ana', round: 2 });
await wait(900);
state = await banner();
check('a round that begins is named, with the token\'s ring in its colour', state?.eyebrow === 'Round 2' && state.title === 'Ana' && state.portrait?.ring === true && state.portrait.flash === '#3b82f6', JSON.stringify(state));
await page.screenshot({ path: join(shots, 'banner-round-desktop.png') });

// It leaves after four seconds
await wait(3800);
check('the banner leaves after its time', (await count()) === 0 && (await banner()) === null, String(await count()));
check('the table is lit again', (await page.evaluate(() => Number(getComputedStyle(document.getElementById('turn-banner'), '::before').opacity))) < 0.1);

// A hidden combatant's turn: the list marks no turn, so nothing is said
await show({ turn: null, round: 2 });
await wait(400);
check('a hidden combatant\'s turn is not announced', (await count()) === 0);

// Names the player view hides are not told
await show({ turn: 'orc', round: 2, names: false });
await wait(900);
state = await banner();
check('where the list shows no names the banner shows none (no title, the art and "Turn" only)', state?.title === null && state.eyebrow === 'Round 2' && state.portrait?.img === true, JSON.stringify(state));
await page.screenshot({ path: join(shots, 'banner-nameless-desktop.png') });
await wait(4300);

// A combatant without a token (a player at the table, an enemy added by name)
await show({ turn: 'imp', round: 2, tokenless: true });
await wait(900);
state = await banner();
check('a combatant without a token is named by its own art', state?.title === 'Imp' && state.eyebrow === 'Turn' && state.portrait?.img === true, JSON.stringify(state));
await wait(4300);

// The GM's Turn banner switch
await show({ turn: 'ana', round: 3, bannerOff: true });
await wait(500);
check('with the GM\'s Turn banner switch off no turn is announced', (await count()) === 0);
await show({ turn: null, round: 3, active: false, bannerOff: true });
await wait(500);
check('nor is the end of the fight', (await count()) === 0);
await show({ turn: 'orc', round: 4, bannerOff: true });
await show({ turn: 'orc', round: 4, active: true });
await wait(400);
check('switched on mid-fight, the turn standing is not told late', (await count()) === 0);
await show({ turn: 'ana', round: 4 });
await wait(900);
state = await banner();
check('and the next turn after it is', state?.title === 'Ana' && state.eyebrow === 'Turn', JSON.stringify(state));
await wait(4300);

// A fight's end and start
await show({ turn: null, round: 4, active: false });
await wait(1000);
state = await banner();
check('a fight\'s end says so', state?.kind === 'atlas-turn-banner--fight-end' && state.title === 'Combat has ended', JSON.stringify(state));
await page.screenshot({ path: join(shots, 'banner-fight-end-desktop.png') });
await wait(4300);
await show({ turn: 'orc', round: 1 });
await wait(1000);
state = await banner();
check('a fight\'s start says so first', state?.kind === 'atlas-turn-banner--fight-start' && state.title === 'Combat has started', JSON.stringify(state));
await page.screenshot({ path: join(shots, 'banner-fight-start-desktop.png') });
await wait(4000);
state = await banner();
check('then names the first turn, the round it begins', state?.kind === 'turn' && state.title === 'Orc' && state.eyebrow === 'Round 1', JSON.stringify(state));
await wait(4500);

// Another scene starts afresh; no list ends what stands
await show({ turn: 'ana', round: 1, sceneId: 's2' });
await wait(300);
check('a scene that changes starts without a banner', (await count()) === 0);
await show({ turn: 'orc', round: 1, sceneId: 's2' });
await wait(500);
check('a banner stands', (await count()) === 1);
await show({ turn: 'orc', round: 1, sceneId: 's2', list: false });
await wait(1000);
check('the GM closing the tracker ends the banner standing', (await count()) === 0);
await wait(4000);

// A phone
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
phone.on('pageerror', (error) => errors.push(String(error)));
await phone.goto(url);
await phone.waitForFunction(() => window.bannerTest?.ready, null, { timeout: 30000 });
await phone.evaluate(() => window.bannerTest.show({ turn: 'ana', round: 1 }));
await phone.evaluate(() => window.bannerTest.show({ turn: 'orc', round: 2 }));
await phone.waitForTimeout(1000);
const fits = await phone.evaluate(() => {
  const box = document.querySelector('.atlas-turn-banner')?.getBoundingClientRect();
  return box ? { left: box.left, right: box.right, centre: Math.round(box.left + box.width / 2) } : null;
});
check('on a phone the banner fits the screen and is centred', fits && fits.left >= 0 && fits.right <= 390 && Math.abs(fits.centre - 195) <= 2, JSON.stringify(fits));
await phone.screenshot({ path: join(shots, 'banner-round-phone.png') });

check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
