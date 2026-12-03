import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerVisibility } from '@atlas-vtt/api-types';
import { playerVisibilityApi } from '../../../packages/atlas-host/src/lighting/playerVisibility';
import { litView, REAL } from '../../fake/fakeStockLighting';

type Ready = Extract<PlayerVisibility, { status: 'ready' }> & { below?: { levels: Record<string, { cellSize: number; cols: number; rows: number; shown: Uint8Array }>; tokens: Record<string, string> } };

const TEXEL = 8;
const WORLD = REAL.map;

/** A stack that shows level index 1 in the square (x0, y0)-(x1, y1) of the map, the viewed level elsewhere. */
function stackOf(x0: number, y0: number, x1: number, y1: number, levels = ['up', 'down']) {
  const columns = Math.ceil(WORLD.width / TEXEL);
  const rows = Math.ceil(WORLD.height / TEXEL);
  const box = { x: Math.floor(x0 / TEXEL), y: Math.floor(y0 / TEXEL), columns: Math.floor((x1 - x0) / TEXEL), rows: Math.floor((y1 - y0) / TEXEL) };
  return { grid: { texel: TEXEL, columns, rows, width: WORLD.width, height: WORLD.height }, levels, box, cells: new Uint8Array(box.columns * box.rows).fill(1) };
}

interface BelowOptions {
  stack?: unknown;
  ready?: boolean;
  fog?: unknown;
  rule?: Partial<{ index: number; sight: unknown; ambient: unknown; reaches: unknown }>;
  perception?: Record<string, string>;
  withoutPerception?: boolean;
  roof?: (p: { x: number; y: number }) => boolean;
}

const BRIGHT = { ambient: 1 };
const SEES_ALL = { all: true, regions: [] };

/** A lit view whose Atlas has a level below drawn through an opening. */
function belowView(options: BelowOptions = {}) {
  const lit = litView({ explored: { mask: null, memory: true } });
  const stack = options.stack === undefined ? stackOf(160, 160, 320, 320) : options.stack;
  const level = {
    ready: () => options.ready ?? true,
    belowSight: () => ({ stack, index: 1, sight: SEES_ALL, ambient: BRIGHT, reaches: [], ...options.rule }),
    roofCovers: (p: { x: number; y: number }) => options.roof?.(p) ?? false,
    fogCoverage: () => (options.fog === undefined ? { covers: () => false } : options.fog),
  };
  const renderer = lit.controller!.renderer;
  (renderer.view as Record<string, unknown>).levelsBelow = { currentStack: () => stack, levels: new Map([['down', level]]) };
  if (!options.withoutPerception) renderer.belowTokenPerception = () => (id: string) => (options.perception ?? { [Object.keys(REAL.tokens)[0]!]: 'seen' })[id] ?? 'unseen';
  return lit;
}

const ask = (lit: ReturnType<typeof litView>, withBelow = true, extra: object = {}): Ready => playerVisibilityApi(lit.deps).playerVisibility('view-a', { ...(withBelow && { withBelow }), ...extra }) as Ready;
const at = (level: { cellSize: number; cols: number; shown: Uint8Array }, x: number, y: number): number => level.shown[Math.floor(y / level.cellSize) * level.cols + Math.floor(x / level.cellSize)]!;

describe('the levels below on a stock Atlas', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is not asked for unless wanted, and a point of view has none', () => {
    const lit = belowView();
    expect(ask(lit, false).below).toBeUndefined();
    expect(ask(lit, true, { onlyToken: Object.keys(REAL.tokens)[0] }).below).toBeUndefined();
  });

  it('shows the level only where the stack shows it, in sight and light', () => {
    const answer = ask(belowView());
    const down = answer.below!.levels.down!;
    expect(down.shown).toHaveLength(down.cols * down.rows);
    expect(at(down, 240, 240)).toBe(1);
    expect(at(down, 50, 50)).toBe(0);
    expect(at(down, 480, 480)).toBe(0);
    // Every shown cell lies inside the opening.
    for (let row = 0; row < down.rows; row++) for (let col = 0; col < down.cols; col++) {
      if (!down.shown[row * down.cols + col]) continue;
      const x = (col + 0.5) * down.cellSize;
      const y = (row + 0.5) * down.cellSize;
      expect(x >= 160 && x < 320 && y >= 160 && y < 320).toBe(true);
    }
  });

  it('shows nothing of a level whose own sight and light show nothing there', () => {
    const answer = ask(belowView({ rule: { sight: { all: false, regions: [] }, ambient: { ambient: 0 } } }));
    expect(answer.below!.levels.down!.shown.every((cell) => cell === 0)).toBe(true);
  });

  it('hides what the level\'s committed fog covers', () => {
    const answer = ask(belowView({ fog: { covers: (p: { x: number; y: number }) => p.x < 240 } }));
    const down = answer.below!.levels.down!;
    expect(at(down, 180, 240)).toBe(0);
    expect(at(down, 300, 240)).toBe(1);
  });

  it('hides the cells a roof of the level covers', () => {
    const down = ask(belowView({ roof: (p) => p.x < 240 })).below!.levels.down!;
    expect(at(down, 180, 240)).toBe(0);
    expect(at(down, 300, 240)).toBe(1);
  });

  it('lists no level whose fog cannot be read, is not worked out, or whose level is not ready', () => {
    expect(ask(belowView({ fog: null })).below!.levels.down).toBeUndefined();
    expect(ask(belowView({ fog: {} })).below!.levels.down).toBeUndefined();
    expect(ask(belowView({ ready: false })).below!.levels.down).toBeUndefined();
  });

  it('lists no level whose sight, light or stack cannot be read', () => {
    expect(ask(belowView({ rule: { sight: 'x' } })).below!.levels.down).toBeUndefined();
    expect(ask(belowView({ rule: { ambient: null } })).below!.levels.down).toBeUndefined();
    expect(ask(belowView({ stack: { grid: {}, levels: [], box: null } })).below).toBeUndefined();
  });

  it('answers nothing below without Atlas\'s perception of the tokens there, and the level itself stays ready', () => {
    const answer = ask(belowView({ withoutPerception: true }));
    expect(answer.status).toBe('ready');
    expect(answer.below).toBeUndefined();
  });

  it('lists only the tokens Atlas perceives below', () => {
    const [first, second] = Object.keys(REAL.tokens);
    const answer = ask(belowView({ perception: { [first!]: 'seen', [second!]: 'unseen' } }));
    expect(answer.below!.tokens).toEqual({ [first!]: 'seen' });
  });

  it('knows nothing of a view with no levels below', () => {
    const answer = ask(litView({ explored: { mask: null, memory: true } }));
    expect(answer.status).toBe('ready');
    expect(answer.below).toBeUndefined();
  });

  it('a watch hears a level below change its sight', () => {
    const lit = belowView();
    const heard = vi.fn();
    playerVisibilityApi(lit.deps).watch('view-a', heard);
    heard.mockClear();
    const renderer = lit.controller!.renderer as { view: { levelsBelow: { levels: Map<string, { belowSight: () => unknown }> } } };
    const level = renderer.view.levelsBelow.levels.get('down')!;
    const before = level.belowSight() as { stack: unknown };
    level.belowSight = () => ({ ...before, index: 1, sight: { all: false, regions: [] }, ambient: BRIGHT, reaches: [] });
    lit.tick(300);
    expect(heard).toHaveBeenCalled();
  });
});
