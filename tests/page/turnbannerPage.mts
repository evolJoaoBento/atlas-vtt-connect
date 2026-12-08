/**
 * The join page's turn banner for a browser test (turnbanner.mjs): the real `TurnBannerView` (with its `PageBannerWatch`) and the
 * real `InitiativeView` on the page's stylesheets, the way `main.mts` wires them (`update` with every scene the table shows).
 * The test plays the session's part: it sends the scenes the GM's list would make.
 */
import { InitiativeView } from '../../online-client/initiativeView.mts';
import { TurnBannerView } from '../../online-client/turnBannerView.mts';
import type { PlayerInitiative, PlayerScene, PlayerToken } from '../../src/app/online/scene/sceneTypes';

/** A round portrait picture, drawn on a canvas: a token's art. */
function art(color: string, letter: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 128, 128);
  context.fillStyle = '#fff';
  context.font = 'bold 80px sans-serif';
  context.textAlign = 'center';
  context.fillText(letter, 64, 92);
  return canvas.toDataURL('image/png');
}
const pictures: Record<string, string> = { 'art-ana': art('#3b6ea8', 'A'), 'art-orc': art('#7a3b3b', 'O'), 'art-imp': art('#6a3b8a', 'I') };

const panel = document.getElementById('initiative-panel') as HTMLElement;
const decoded = (id: string) => (Object.hasOwn(pictures, id) ? { image: Object.assign(new Image(), { src: pictures[id] }), width: 128, height: 128 } : null);
const list = new InitiativeView({ panel, images: (id) => decoded(id) as never });
const banner = new TurnBannerView({ host: document.getElementById('turn-banner') as HTMLElement, portrait: (id) => pictures[id] ?? null });

const token = (image: string, side: 'players' | 'opponents', ring: string | null): PlayerToken => ({ x: 100, y: 100, size: 1, rotation: 0, layer: 0, image, ring, conditions: [], name: null, hp: null, stress: null, side } as unknown as PlayerToken);
const tokens = { ana: token('art-ana', 'players', '#3b82f6'), orc: token('art-orc', 'opponents', null) };

/** What the GM's list says to players: `turn` the entry with the turn (none: a hidden holder), `names` whether names are shown. */
function show(options: { turn: string | null; round: number; active?: boolean; names?: boolean; bannerOff?: boolean; sceneId?: string; tokenless?: boolean; list?: boolean }): void {
  const name = (value: string): string | null => (options.names === false ? null : value);
  const entries = [
    { id: 'e-ana', tokenId: 'ana', initiative: 0, name: name('Ana'), hp: null, isActive: options.turn === 'ana' },
    { id: 'e-orc', tokenId: 'orc', initiative: 0, name: name('Orc'), hp: null, isActive: options.turn === 'orc' },
    ...(options.tokenless ? [{ id: 'e-imp', tokenId: '', initiative: 0, name: 'Imp', hp: null, isActive: options.turn === 'imp', side: 'opponents', image: 'art-imp' }] : []),
  ];
  const initiative = { round: options.round, active: options.active !== false, entries, ...(options.bannerOff ? { bannerOff: true } : {}) } as unknown as PlayerInitiative;
  const scene = { sceneId: options.sceneId ?? 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70 }, tokens, fog: {}, initiative: options.list === false ? null : initiative } as unknown as PlayerScene;
  list.update(scene);
  banner.update(scene);
}

(window as unknown as { bannerTest: unknown }).bannerTest = { show, hide: () => banner.update(null), ready: true };
