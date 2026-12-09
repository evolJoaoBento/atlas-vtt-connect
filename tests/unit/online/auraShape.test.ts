import { describe, expect, it } from 'vitest';
import type { PlayerMeasure, PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { AuraShapes, auraSettingOf } from '../../../src/app/online/tools/auraShape';
import { SceneMarks } from '../../../src/app/online/tools/sceneMarks';
import { templateContains, type MapTemplate } from '../../../src/app/online/tools/templates';
import { playerScene, playerToken } from './sceneFixtures';

/** A token standing in the middle of the cell (3, 3) of a 70-pixel square grid. */
const at = (x: number, y: number, size = 1) => ({ ...playerToken(), x, y, size });
const aura = (reach: number, towards = { x: 70, y: 0 }): PlayerMeasure => ({ shape: 'circle', points: [{ x: 0, y: 0 }, towards], aura: { token: 't1', reach }, color: '#ff8800' });
const sceneWith = (overrides: Partial<PlayerScene>, rule: 'equidistant' | 'euclidean' = 'equidistant'): PlayerScene => {
  const base = playerScene({ tokens: { t1: at(245, 245) }, measures: { a: aura(10) }, ...overrides });
  return { ...base, measurement: { ...base.measurement, diagonalRule: rule } };
};
const bounds = (rings: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>) => {
  const all = rings.flat();
  return [Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y))];
};

describe("an aura as Atlas's placeAura shapes it", () => {
  it('is the token cell grown by its reach in cells, a square under equidistant diagonals, the far handle on its right edge', () => {
    const scene = sceneWith({});
    const shape = new AuraShapes().shape('a', scene.measures.a!, auraSettingOf(scene))!;
    // 10 ft at 5 ft a cell: two cells each way from cell (3, 3).
    expect(bounds(shape.rings)).toEqual([70, 70, 420, 420]);
    expect(shape.start).toEqual({ x: 245, y: 245 });
    expect(shape.end.x).toBeCloseTo(420);
    expect(shape.end.y).toBeCloseTo(245);
  });

  it('steps its corners under euclidean diagonals: the corner cells of the square are not in it', () => {
    const scene = sceneWith({}, 'euclidean');
    const shape = new AuraShapes().shape('a', scene.measures.a!, auraSettingOf(scene))!;
    const template: MapTemplate = { id: 'a', owner: 'gm', shape: 'circle', start: shape.start, end: shape.end, color: '#ff8800', auraRings: shape.rings };
    const cell = (column: number, row: number) => ({ x: column * 70 + 35, y: row * 70 + 35 });
    expect(templateContains(template, cell(3, 3), 1, 0)).toBe(true);
    expect(templateContains(template, cell(5, 3), 1, 0)).toBe(true);
    expect(templateContains(template, cell(1, 3), 1, 0)).toBe(true);
    // The corner of the 5 x 5 square, two cells over and two down.
    expect(templateContains(template, cell(5, 5), 1, 0)).toBe(false);
    expect(templateContains(template, cell(1, 1), 1, 0)).toBe(false);
    expect(templateContains(template, cell(6, 3), 1, 0)).toBe(false);
  });

  it('is a ring of hexes on a hex grid', () => {
    const scene = sceneWith({ grid: { ...playerScene().grid!, type: 'hex-horizontal' as never, size: 70 } });
    const shape = new AuraShapes().shape('a', scene.measures.a!, auraSettingOf(scene));
    expect(shape).not.toBeNull();
    // A ring of hexes, not a square: its outline has the many corners of a hex flower.
    expect(shape!.rings[0]!.length).toBeGreaterThan(12);
  });

  it('is the circle that far from the token where Snap is off', () => {
    const base = sceneWith({});
    const scene = { ...base, measurement: { ...base.measurement, snapToGrid: false } };
    const shape = new AuraShapes().shape('a', scene.measures.a!, auraSettingOf(scene))!;
    const [x0, y0, x1, y1] = bounds(shape.rings);
    // Round: as wide as tall, centred on the token, two cells and its half-cell past the middle.
    expect(x1! - x0!).toBeCloseTo(y1! - y0!, 0);
    expect(x1! - 245).toBeCloseTo(245 - x0!, 0);
    expect(x1! - 245).toBeCloseTo(175, 0);
  });

  it('keeps the outline it has while the token stays on the same cells, and follows a token that moves or grows', () => {
    const shapes = new AuraShapes();
    const first = sceneWith({});
    const one = shapes.shape('a', first.measures.a!, auraSettingOf(first))!;
    const nudged = sceneWith({ tokens: { t1: at(250, 240) } });
    const two = shapes.shape('a', nudged.measures.a!, auraSettingOf(nudged))!;
    expect(two.rings).toBe(one.rings);
    expect(two.start).toEqual({ x: 250, y: 240 });
    const moved = sceneWith({ tokens: { t1: at(385, 245) } });
    expect(bounds(shapes.shape('a', moved.measures.a!, auraSettingOf(moved))!.rings)).toEqual([210, 70, 560, 420]);
    const grown = sceneWith({ tokens: { t1: at(280, 280, 2) } });
    expect(bounds(shapes.shape('a', grown.measures.a!, auraSettingOf(grown))!.rings)).toEqual([70, 70, 490, 490]);
  });

  it('has no shape without its token, and the far handle lies the way its points say', () => {
    const shapes = new AuraShapes();
    const none = sceneWith({ tokens: {} });
    expect(shapes.shape('a', none.measures.a!, auraSettingOf(none))).toBeNull();
    const down = sceneWith({ measures: { a: aura(10, { x: 0, y: 70 }) } });
    const shape = shapes.shape('a', down.measures.a!, auraSettingOf(down))!;
    expect(shape.end.x).toBeCloseTo(245);
    expect(shape.end.y).toBeCloseTo(420);
  });
});

describe('what the views are told of an aura', () => {
  it('is a circle template carrying the shape, and the shape follows the scene tokens', () => {
    const told: MapTemplate[][] = [];
    const marks = new SceneMarks({ templates: (_id, list) => told.push([...list]), spells: () => undefined });
    const scene = sceneWith({});
    marks.scene(scene);
    const first = told.at(-1)![0]!;
    expect(first).toMatchObject({ id: 'a', shape: 'circle', color: '#ff8800', start: { x: 245, y: 245 } });
    expect(bounds(first.auraRings!)).toEqual([70, 70, 420, 420]);
    marks.scene({ ...scene, tokens: { t1: at(385, 245) } });
    expect(bounds(told.at(-1)![0]!.auraRings!)).toEqual([210, 70, 560, 420]);
    // The scene's Snap switched off: placed again, as a circle.
    const loose = { ...scene, tokens: { t1: at(385, 245) }, measurement: { ...scene.measurement, snapToGrid: false } };
    marks.scene(loose);
    expect(told.at(-1)![0]!.auraRings![0]!.length).not.toBe(first.auraRings![0]!.length);
  });

  it('draws the circle its points hold where the aura has no shape (its token is not on the scene)', () => {
    const told: MapTemplate[][] = [];
    const marks = new SceneMarks({ templates: (_id, list) => told.push([...list]), spells: () => undefined });
    marks.scene(sceneWith({ tokens: {} }));
    expect(told.at(-1)).toEqual([]);
  });
});
