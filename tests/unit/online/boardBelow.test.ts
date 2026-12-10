/**
 * What players on Tabletop's 3D board are sent of the levels below the shown one (`BoardBelow`): only what Atlas's reader answers for
 * them (`LightingFrame.below`), validated on the wire, bounded, absent for an older page, and never a cell, a floor, a light or a
 * token the answer does not allow.
 */
import { describe, expect, it } from 'vitest';
import { boardParts } from '../../../src/app/online/scene/BoardSender';
import { BOARD_BELOW_LIMITS, packCells, unpackCells, type BoardBelow, type BoardExtras } from '../../../src/app/online/scene/boardTypes';
import { isBoardExtras } from '../../../src/app/online/scene/boardValidation';
import { mergeBoardExtras } from '../../../src/app/online/scene/cutsceneExtrasInbox';
import type { BelowAnswer } from '../../../src/app/online/scene/lightingFrame';
import { LiveLighting } from '../../../src/app/online/scene/LiveLighting';
import { belowContextOf, type BelowContext } from '../../../src/app/online/scene/projectBelow';
import { projectBoard } from '../../../src/app/online/scene/projectBoard';
import type { BoardLayerLook, BoardLook } from '../../../src/app/online/scene/sceneContracts';
import { MAP, ready, testLighting } from './lightingFixtures';

const all = { shows: () => true };

/** The cells of a 1000 x 800 map in squares of 100: `shown(col, row)`. */
function cells(shown: (col: number, row: number) => boolean): BelowAnswer['levels'][string] {
  const cols = 10;
  const rows = 8;
  const data = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) data[row * cols + col] = shown(col, row) ? 1 : 0;
  return { cellSize: 100, cols, rows, shown: data };
}
/** A 2 x 2 patch of squares at (200, 200). */
const patch = cells((col, row) => col >= 2 && col < 4 && row >= 2 && row < 4);
const nothing = cells(() => false);

const assets = { idFor: (path: string | null | undefined) => (path ? `id:${path}` : null) };
const asked: string[] = [];
const recording = { idFor: (path: string | null | undefined) => { if (path) asked.push(path); return assets.idFor(path); } };

const level = (elevation: number, id: string, extra: Partial<BoardLayerLook> = {}): BoardLayerLook => ({
  level: id, elevation, stands: { x: 0, y: 0, turn: 0 }, image: `maps/${id}.png`, grid: { size: 70, offsetX: 0, offsetY: 0 },
  walls: [{ id: `w-${id}`, type: 'solid', p1: { x: 210, y: 210 }, p2: { x: 290, y: 210 }, closed: false, direction: null, blocks: null, limited: false, chain: null, height: null, material: null, doorProp: null, flip: { hinge: false, side: false } }],
  lights: [
    { id: `in-${id}`, x: 250, y: 250, height: null, bright: 20, dim: 40, color: '#ffffff', intensity: 1, animation: null, angle: null, rotation: 0, darkness: false, activeBelowAmbient: null },
    { id: `out-${id}`, x: 850, y: 650, height: null, bright: 20, dim: 40, color: '#ffffff', intensity: 1, animation: null, angle: null, rotation: 0, darkness: false, activeBelowAmbient: null },
  ],
  props: [{ id: `p-in-${id}`, path: 'minis/a.glb', x: 250, y: 250, scale: 1, turn: 0 }, { id: `p-out-${id}`, path: 'minis/b.glb', x: 850, y: 650, scale: 1, turn: 0 }],
  materials: [], fogHeight: null, wallThickness: null,
  shapes: [
    { id: 's-in', inner: [], outline: [{ x: 210, y: 210, h: 1 }, { x: 290, y: 210, h: 1 }, { x: 250, y: 290, h: 1 }] },
    { id: 's-out', inner: [], outline: [{ x: 810, y: 610, h: 1 }, { x: 890, y: 610, h: 1 }, { x: 850, y: 690, h: 1 }] },
  ],
  water: { areas: [{ polygon: [210, 210, 290, 210, 250, 290] }, { polygon: [810, 610, 890, 610, 850, 690] }], mask: { width: 2, height: 2, data: 'AAAA' }, motion: null },
  ...extra,
});

const look = (layers: BoardLayerLook[]): BoardLook => ({
  wallHeight: () => null, wallMaterial: () => null, doorProp: () => null, lightHeight: () => null, fogHeight: null, wallThickness: null, layers,
  props: [], materials: [],
});

const LEVELS = [{ id: 'cellar' }, { id: 'ground' }, { id: 'upper' }];
const token = (x: number, y: number, extra: Record<string, unknown> = {}) => ({ x, y, size: 1, rotation: 0, imagePath: 'tok.png', kind: 'character', ...extra });

function context(answer: BelowAnswer | null, extra: Partial<BelowContext> = {}): BelowContext {
  return {
    levels: LEVELS, shown: 'upper', answer,
    surfaces: {
      a: { id: 'a', kind: 'level-surface', level: 'ground', open: true, polygon: [{ x: 210, y: 210 }, { x: 290, y: 210 }, { x: 290, y: 290 }] },
      b: { id: 'b', kind: 'level-surface', level: 'ground', open: true, polygon: [{ x: 810, y: 610 }, { x: 890, y: 610 }, { x: 890, y: 690 }] },
      c: { id: 'c', kind: 'level-surface', level: 'upper', open: true, polygon: [{ x: 210, y: 210 }, { x: 290, y: 210 }, { x: 290, y: 290 }] },
    },
    tokens: {
      seen: token(250, 250, { level: 'ground' }),
      hidden: token(250, 250, { level: 'ground', isHidden: true }),
      sensed: token(260, 250, { level: 'ground' }),
      deeper: token(255, 255, { level: 'cellar' }),
      here: token(250, 250, { level: 'upper' }),
      stranger: token(250, 250, { level: 'ground', imagePath: 'secret.png', name: 'Dragon', conditions: ['dead'] }),
    },
    ...extra,
  };
}

const state = { objects: { walls: {}, lights: {}, tokens: {} }, lighting: { enabled: true, ambient: 0.2 } } as never;

describe('cells on the wire', () => {
  it('pack and unpack to the same cells, and a broken text is none', () => {
    const grid = patch.shown;
    expect([...unpackCells({ cellSize: 100, cols: 10, rows: 8, runs: packCells(grid) })!]).toEqual([...grid]);
    expect([...unpackCells({ cellSize: 100, cols: 3, rows: 1, runs: packCells(Uint8Array.of(1, 1, 1)) })!]).toEqual([1, 1, 1]);
    expect(unpackCells({ cellSize: 100, cols: 10, rows: 8, runs: packCells(grid) }) !== null).toBe(true);
    // The runs make more or fewer cells than the grid has.
    expect(unpackCells({ cellSize: 100, cols: 5, rows: 8, runs: packCells(grid) })).toBeNull();
    expect(unpackCells({ cellSize: 100, cols: 10, rows: 9, runs: packCells(grid) })).toBeNull();
    expect(unpackCells({ cellSize: 100, cols: 10, rows: 8, runs: '***' })).toBeNull();
    expect(unpackCells({ cellSize: 100, cols: 4096, rows: 4096, runs: 'AA==' })).toBeNull();
  });
});

describe('projectBoard: the levels below', () => {
  const answer: BelowAnswer = { levels: { ground: patch, cellar: nothing }, tokens: { seen: 'seen', hidden: 'seen', sensed: 'sensed', deeper: 'seen', here: 'seen', stranger: 'seen' } };
  const layers = [level(-10, 'cellar'), level(-5, 'ground'), level(5, 'attic')];

  it('sends the cells, the floor and the tokens the answer allows, and the check accepts it', () => {
    const extras = projectBoard(state, 's1', all, {}, look(layers), assets, context(answer));
    const below = extras.below!;
    expect(isBoardExtras(extras)).toBe(true);
    expect(below.shown).toBe('upper');
    expect(below.levels.map((one) => one.id)).toEqual(['cellar', 'ground', 'upper']);
    // Only the level with some ground shown has cells and a floor; the one shown nowhere has neither.
    expect(below.levels.map((one) => one.cells !== undefined)).toEqual([false, true, false]);
    const ground = below.levels[1]!;
    expect([...unpackCells(ground.cells!)!]).toEqual([...patch.shown]);
    expect(ground.layer).toMatchObject({ level: 'ground', elevation: -5, image: 'id:maps/ground.png' });
    // The levels below are not also stacked layers; the level above still is.
    expect(extras.layers?.map((layer) => layer.elevation)).toEqual([5]);
  });

  it('sends no wall, and of the rest only what touches a cell shown', () => {
    const layer = projectBoard(state, 's1', all, {}, look(layers), assets, context(answer)).below!.levels[1]!.layer!;
    expect(layer.walls).toEqual([]);
    expect(layer.lights.map((light) => light.id)).toEqual(['in-ground']);
    expect(layer.props.map((prop) => prop.id)).toEqual(['p-in-ground']);
    expect(layer.shapes?.map((shape) => shape.id)).toEqual(['s-in']);
    expect(layer.water?.areas).toEqual([{ polygon: [210, 210, 290, 210, 250, 290] }]);
    expect(layer.water).not.toHaveProperty('mask');
    const text = JSON.stringify(projectBoard(state, 's1', all, {}, look(layers), assets, context(answer)));
    expect(text).not.toContain('out-ground');
    expect(text).not.toContain('w-ground');
  });

  it('never asks for or sends a floor the answer shows nowhere', () => {
    asked.length = 0;
    const extras = projectBoard(state, 's1', all, {}, look(layers), recording, context(answer));
    expect(asked).not.toContain('maps/cellar.png');
    expect(JSON.stringify(extras)).not.toContain('cellar.png');
    expect(JSON.stringify(extras)).not.toContain('w-cellar');
  });

  it('sends the tokens Atlas perceives and nothing else: not hidden, sensed, on the level shown or on a level shown nowhere; never a name', () => {
    const below = projectBoard(state, 's1', all, {}, look(layers), assets, context(answer)).below!;
    expect(below.tokens.map((one) => one.id).sort()).toEqual(['seen', 'stranger']);
    expect(below.tokens.find((one) => one.id === 'seen')).toEqual({ id: 'seen', level: 'ground', x: 250, y: 250, size: 1, rotation: 0, image: 'id:tok.png', ring: '#ffffff' });
    const text = JSON.stringify(below);
    for (const secret of ['Dragon', 'dead', 'hidden', 'sensed']) expect(text).not.toContain(secret);
  });

  it('sends the openings of a level below only where they touch a cell shown', () => {
    const ground = projectBoard(state, 's1', all, {}, look(layers), assets, context(answer)).below!.levels[1]!;
    expect(ground.openings).toHaveLength(1);
    expect(ground.openings![0]!.polygon[0]).toEqual({ x: 210, y: 210 });
  });

  it('shows at most the two nearest levels the answer lists', () => {
    const three: BelowContext = context({ levels: { ground: patch, cellar: patch, attic: patch }, tokens: {} }, { levels: [{ id: 'basement' }, { id: 'cellar' }, { id: 'ground' }, { id: 'upper' }] });
    const extras = projectBoard(state, 's1', all, {}, look([level(-15, 'basement'), ...layers]), assets, { ...three, answer: { levels: { basement: patch, cellar: patch, ground: patch }, tokens: {} } });
    expect(extras.below!.levels.filter((one) => one.cells).map((one) => one.id)).toEqual(['cellar', 'ground']);
    expect(isBoardExtras(extras)).toBe(true);
  });

  it('sends nothing below, and not the levels below as layers, where the reader gave no answer', () => {
    for (const none of [context(null), context({ levels: {}, tokens: {} }), context({ levels: { ground: nothing }, tokens: {} })]) {
      const extras = projectBoard(state, 's1', all, {}, look(layers), assets, none);
      expect(extras).not.toHaveProperty('below');
      expect(extras.layers?.map((layer) => layer.elevation)).toEqual([5]);
      expect(isBoardExtras(extras)).toBe(true);
    }
  });

  it('stays as it was with no context (an unlit scene, an older Atlas): the levels are layers and nothing is below', () => {
    const extras = projectBoard(state, 's1', all, {}, look(layers), assets);
    expect(extras).not.toHaveProperty('below');
    expect(extras.layers).toHaveLength(3);
  });

  it('leaves a layer of an older Tabletop (no level named) as a layer', () => {
    const { level: _level, ...old } = level(-5, 'ground');
    const extras = projectBoard(state, 's1', all, {}, look([old]), assets, context(answer));
    expect(extras.layers).toHaveLength(1);
    expect(extras).not.toHaveProperty('below');
  });

  it('drops a level whose floor is not hashed yet, and a grid that does not fit', () => {
    const unhashed = { idFor: (path: string | null | undefined) => (path && path.startsWith('maps/') ? null : assets.idFor(path)) };
    expect(projectBoard(state, 's1', all, {}, look(layers), unhashed, context(answer))).not.toHaveProperty('below');
    const wrong: BelowAnswer = { levels: { ground: { cellSize: 100, cols: 10, rows: 8, shown: new Uint8Array(3) } }, tokens: {} };
    expect(projectBoard(state, 's1', all, {}, look(layers), assets, context(wrong))).not.toHaveProperty('below');
  });

  it('is nothing for a scene whose shown level is the lowest', () => {
    const lowest = context(answer, { shown: 'cellar' });
    expect(projectBoard(state, 's1', all, {}, look(layers), assets, lowest)).not.toHaveProperty('below');
  });
});

describe('belowContextOf', () => {
  const snapshot = { levelStack: { levels: LEVELS, viewed: 'upper', surfaces: {}, tokens: {} } };
  const frame = { seen: () => true, darkness: undefined as never, shows: () => true };
  it('needs lit lighting and a stock snapshot with levels; a closed frame is no answer', () => {
    expect(belowContextOf(snapshot, null)).toBeNull();
    expect(belowContextOf(snapshot, { ...frame, open: true })).toBeNull();
    expect(belowContextOf({}, frame)).toBeNull();
    expect(belowContextOf(snapshot, frame)).toMatchObject({ shown: 'upper', answer: null });
    expect(belowContextOf(snapshot, { ...frame, closed: true, below: { levels: {}, tokens: {} } })!.answer).toBeNull();
    expect(belowContextOf(snapshot, { ...frame, below: { levels: {}, tokens: {} } })!.answer).toEqual({ levels: {}, tokens: {} });
  });
});

describe('the check of the levels below', () => {
  const extras = (): BoardExtras => projectBoard(state, 's1', all, {}, look([level(-5, 'ground')]), assets, context({ levels: { ground: patch }, tokens: { seen: 'seen' } }, { levels: [{ id: 'ground' }, { id: 'upper' }] }));
  const copy = (): BoardExtras & { below: BoardBelow } => JSON.parse(JSON.stringify(extras())) as BoardExtras & { below: BoardBelow };
  const refused = (change: (below: BoardBelow) => void): boolean => { const one = copy(); change(one.below); return !isBoardExtras(one); };

  it('takes the field absent (an older Connect) and as sent', () => {
    const one = copy();
    expect(isBoardExtras(one)).toBe(true);
    const { below: _below, ...without } = one;
    expect(isBoardExtras(without)).toBe(true);
  });

  it('refuses runs that do not make the grid, a grid past the limits, and unknown or repeated levels', () => {
    expect(refused((below) => { below.levels[0]!.cells!.cols = 9; })).toBe(true);
    expect(refused((below) => { below.levels[0]!.cells!.cols = 4096; below.levels[0]!.cells!.rows = 4096; })).toBe(true);
    expect(refused((below) => { below.levels[0]!.cells!.cellSize = 0; })).toBe(true);
    expect(refused((below) => { below.levels[0]!.cells!.runs = '*'; })).toBe(true);
    expect(refused((below) => { below.levels[1]!.id = 'ground'; })).toBe(true);
    expect(refused((below) => { below.shown = 'ground'; })).toBe(true);
    expect(refused((below) => { below.levels.length = 1; })).toBe(true);
    expect(refused((below) => { below.levels[0]!.id = '__proto__'; })).toBe(true);
  });

  it('refuses a floor on a level with no cells or another level\'s, cells on the level shown, and a third level with ground', () => {
    expect(refused((below) => { delete below.levels[0]!.cells; })).toBe(true);
    expect(refused((below) => { below.levels[0]!.layer!.level = 'upper'; })).toBe(true);
    expect(refused((below) => { below.levels[1]!.cells = below.levels[0]!.cells!; })).toBe(true);
    expect(refused((below) => {
      const extra = { ...below.levels[0]!, id: 'x1' };
      const more = { ...below.levels[0]!, id: 'x2' };
      below.levels.unshift(extra, more);
    })).toBe(true);
  });

  it('refuses tokens of a level shown nowhere, too many, or out of range, and the whole above its bytes', () => {
    expect(refused((below) => { below.tokens[0]!.level = 'upper'; })).toBe(true);
    expect(refused((below) => { below.tokens[0]!.x = Number.NaN; })).toBe(true);
    expect(refused((below) => { below.tokens[0]!.size = 0; })).toBe(true);
    expect(refused((below) => { below.tokens = Array.from({ length: BOARD_BELOW_LIMITS.tokens + 1 }, () => ({ ...below.tokens[0]! })); })).toBe(true);
    expect(refused((below) => { below.levels[0]!.openings = Array.from({ length: 256 }, () => ({ open: true, polygon: Array.from({ length: 64 }, (_, k) => ({ x: 1000 + k * 7.123456, y: 2000 + k * 3.654321 })) })); })).toBe(true);
  });
});

describe('the part the levels below ride in', () => {
  it('has a part of its own, and the parts put together give it back', () => {
    const extras = projectBoard(state, 's1', all, {}, look([level(-5, 'ground')]), assets, context({ levels: { ground: patch }, tokens: { seen: 'seen' } }, { levels: [{ id: 'ground' }, { id: 'upper' }] }));
    const parts = boardParts(extras);
    expect(parts.filter((part) => part.below)).toHaveLength(1);
    expect(parts[parts.length - 1]!.below).toEqual(extras.below);
    expect(parts.slice(0, -1).every((part) => !part.below)).toBe(true);
    expect(parts.every((part) => isBoardExtras(part))).toBe(true);
    expect(mergeBoardExtras(parts[0]!, parts.slice(1)).below).toEqual(extras.below);
    // Extras with no levels below make the parts they did.
    const { below: _below, ...plain } = extras;
    expect(boardParts(plain).every((part) => !part.below)).toBe(true);
  });
});

describe('LiveLighting asks for the levels below', () => {
  const litAnswer = (below: unknown) => ({ ...ready({ hero: 'seen' }, () => true), ...(below === undefined ? {} : { below }) });
  const grid = { cellSize: 100, cols: 10, rows: 8, shown: patch.shown };

  it('asks with withBelow and carries what holds together into the frame', () => {
    const asks: unknown[] = [];
    const lighting = testLighting(litAnswer({ levels: { ground: grid }, tokens: { t: 'seen', u: 'sensed' } }));
    const api = { ...lighting.api, playerVisibility: (viewId: string, options?: unknown) => { asks.push(options); return lighting.api.playerVisibility(viewId, options as never); } };
    const frame = new LiveLighting(api, 'v1', () => undefined).frame(MAP)!;
    expect(asks).toEqual([{ withBelow: true, withCones: true }]);
    expect(frame.below).toEqual({ levels: { ground: grid }, tokens: { t: 'seen', u: 'sensed' } });
    // A copy: the reader's buffer is not the frame's.
    expect(frame.below!.levels.ground!.shown).not.toBe(patch.shown);
  });

  it('has no answer for the levels below where the reader gave none or one that does not fit', () => {
    for (const below of [undefined, null, 5, { levels: {}, tokens: 1 }, { levels: { g: { ...grid, shown: new Uint8Array(3) } }, tokens: {} }, { levels: { g: { ...grid, cols: 1 << 20 } }, tokens: {} }, { levels: { g: grid }, tokens: { t: 'maybe' } }]) {
      const frame = new LiveLighting(testLighting(litAnswer(below)).api, 'v1', () => undefined).frame(MAP)!;
      expect(frame).not.toHaveProperty('below');
    }
  });

  it('asks for them only for a frame, not to tell whether Atlas is ready', () => {
    const asks: unknown[] = [];
    const api = { playerVisibility: (_viewId: string, options?: unknown) => { asks.push(options); return litAnswer(undefined) as never; }, watch: () => () => undefined };
    new LiveLighting(api, 'v1', () => undefined).pending();
    expect(asks).toEqual([undefined]);
  });
});
