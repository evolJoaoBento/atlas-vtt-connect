// The join page's initiative row with a token waiting beside the map, in a real browser: builds tests/page/initiativePage.mts, serves it,
// and checks that the card of a token the player controls reads "You" (on the map or beside it), that the turn notice tells them
// when it is the beside token's turn and the turn before, and takes screenshots.
// Usage: node tests/page/initiative.mjs [out dir for screenshots]   (needs `npx playwright install chromium`)
/* global process, console, window, document */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const out = resolve('.page-test/initiative');
const shots = resolve(process.argv[2] ?? join(out, 'shots'));
rmSync(out, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
await build({
  entryPoints: { initiativePage: 'tests/page/initiativePage.mts' },
  bundle: true, format: 'esm', platform: 'browser', outdir: out, target: ['es2020'], logLevel: 'warning',
  loader: { '.css': 'css', '.webp': 'file', '.png': 'file', '.woff2': 'file' },
  alias: Object.fromEntries(['grid', 'draw', 'rules', 'dice3d', 'diceDisplay'].map((entry) => [`@atlas-vtt/shared/${entry}`, resolve(`vendor/atlas/shared/${entry}.js`)])),
});
copyFileSync('tests/page/initiative.html', join(out, 'index.html'));
copyFileSync('online-client/style.css', join(out, 'style.css'));
copyFileSync('online-client/atlas-initiative.css', join(out, 'atlas-initiative.css'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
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
const page = await browser.newPage({ viewport: { width: 520, height: 220 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(url);
await page.waitForFunction(() => window.initiativeTest?.ready, null, { timeout: 30000 });

const show = (mine, turn) => page.evaluate(([m, t]) => window.initiativeTest.show(m, t), [mine, turn]);
const youCards = () => page.evaluate(() => [...document.querySelectorAll('.atlas-initiative-card')].map((card) => {
  const badge = card.querySelector('.atlas-initiative-card__you-badge');
  const box = badge?.getBoundingClientRect();
  return badge ? { text: badge.textContent, visible: box.width > 10 && box.height > 8 && getComputedStyle(badge).display !== 'none' } : null;
}));
const notice = () => page.evaluate(() => document.getElementById('turn-notice').textContent);

await show(['wolf'], 'orc');
let cards = await youCards();
check('a token waiting beside the map reads "You" on its card, and no other card does', cards.length === 3 && cards[0] === null && cards[1] === null && cards[2]?.text === 'You' && cards[2].visible, JSON.stringify(cards));
check('the turn before it says it is next', (await notice()) === 'Your turn is next: wolf', await notice());
await page.screenshot({ path: join(shots, 'initiative-next.png') });
await show(['wolf'], 'wolf');
check('on its turn the player is told, and the card is the turn\'s', (await notice()) === 'Your turn: wolf' && (await page.evaluate(() => document.querySelectorAll('.atlas-initiative-card--active').length)) === 1, await notice());
await page.screenshot({ path: join(shots, 'initiative-turn.png') });
await show(['ana', 'wolf'], 'orc');
cards = await youCards();
check('a token on the map reads "You" too', cards[0]?.text === 'You' && cards[1] === null && cards[2]?.text === 'You', JSON.stringify(cards));
await show([], 'wolf');
cards = await youCards();
check('another player\'s turn for the beside token tells nothing', (await notice()) === '' && cards.every((card) => card === null), `${await notice()} ${JSON.stringify(cards)}`);
check('no errors in the page', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
