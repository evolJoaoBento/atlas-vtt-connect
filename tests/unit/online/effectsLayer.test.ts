/**
 * The effects of kept areas on the 2D player page: Atlas's own shaders (a painter fakes them here) drawn to each area's rings as the walls leave
 * them, under the fog in the place of the flat fill; nothing is made while no area has an effect, and the areas keep their colour where nothing can be drawn.
 */
import { MEASURE_EFFECTS } from '../../../packages/atlas-shared/src/index';
import { describe, expect, it } from 'vitest';
import { alphaOf, buildArea, createEffectsLayer, drawOf, effectFps, MAX_EFFECT_AREAS, shapeKey, tintOf, type EffectArea, type EffectsLayerOptions } from '../../../src/app/online/view/layers/effectsLayer';
import { createAreasLayer, drawBodies, effectAreas } from '../../../src/app/online/view/layers/areasLayer';
import { WEATHER_QUALITIES } from '../../../src/app/online/view/layers/weatherLayer';
import { EFFECT_CODE, type EffectsPaint, type EffectsPainter } from '../../../src/app/online/view/effectsPainter';
import type { MapTemplate } from '../../../src/app/online/tools/templates';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene } from './sceneFixtures';

const square = (x: number, y: number, size = 140): { x: number; y: number }[] => [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];
const area = (id: string, over: Partial<EffectArea> = {}): EffectArea => ({ id, effect: 'fire', color: '#ec7500', origin: { x: 70, y: 70 }, rings: [square(0, 0)], ...over });
const scene = playerScene({ fog: {}, map: { asset: null, width: 1000, height: 800, cellSize: 70 } });

function fakePainter() {
  const paints: EffectsPaint[] = [];
  let disposed = 0;
  const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
  const painter: EffectsPainter = { paint: (paint) => { paints.push({ ...paint, effects: paint.effects.map((effect) => ({ ...effect, drifts: Float32Array.from(effect.drifts) })) }); return canvas; }, dispose: () => { disposed++; } };
  return { painter, paints, canvas, disposed: () => disposed };
}

function setup(options: Partial<EffectsLayerOptions> = {}) {
  const made = fakePainter();
  let time = 0;
  let reduced = false;
  let created = 0;
  const layer = createEffectsLayer({
    painter: () => { created++; return options.painter ? options.painter(() => undefined) : made.painter; },
    now: () => time, reducedMotion: () => reduced, quality: () => WEATHER_QUALITIES.high,
  });
  const surface = new RecordingSurface();
  return { layer, surface, ...made, created: () => created, advance: (ms: number) => { time += ms; }, reduce: (value: boolean) => { reduced = value; } };
}

describe('what an effect is built from', () => {
  it('reads a colour as channels, and nothing else', () => {
    expect(tintOf('#ff8000')).toEqual([1, 128 / 255, 0]);
    for (const bad of ['red', '#fff', '#gggggg', '', 'ff8000']) expect(tintOf(bad)).toBeNull();
  });

  it("moves at Atlas's liquid rate: the quality's, half where a cell is small, none where it is tiny", () => {
    expect(effectFps(30, 70)).toBe(30);
    expect(effectFps(30, 39)).toBe(15);
    expect(effectFps(30, 9)).toBe(0);
    expect(effectFps(30, Number.NaN)).toBe(0);
  });

  it('tells a shape by its form, not its place', () => {
    expect(shapeKey([square(0, 0)], 70)).toBe(shapeKey([square(300, 40)], 70));
    expect(shapeKey([square(0, 0)], 70)).not.toBe(shapeKey([square(0, 0, 141)], 70));
    expect(shapeKey([square(0, 0)], 70)).not.toBe(shapeKey([square(0, 0)], 50));
    expect(shapeKey([], 70)).toBe('');
  });

  it('makes a piece with a distance field of the area, and one more for each part the walls cut it into', () => {
    const whole = buildArea([square(0, 0)], 70)!;
    expect(whole.pieces).toHaveLength(1);
    expect(whole.pieces[0]!.field.width).toBeGreaterThan(8);
    expect(whole.pieces[0]!.depth).toBeGreaterThan(0.05);
    // Inside the middle of the square the field says well inside; far in the corner of the field it says outside.
    const { field } = whole.pieces[0]!;
    const near = field.texels[((field.height >> 1) * field.width + (field.width >> 1)) * 4]!;
    expect(near).toBeGreaterThan(200);
    expect(field.texels[0]).toBeLessThan(80);
    expect(buildArea([square(0, 0), square(400, 0)], 70)!.pieces).toHaveLength(2);
    // A ring inside another is a hole in it.
    expect(buildArea([square(0, 0, 400), square(100, 100, 100)], 70)!.pieces).toHaveLength(1);
    expect(buildArea([], 70)).toBeNull();
    expect(buildArea([[{ x: 0, y: 0 }, { x: 1, y: 1 }]], 70)).toBeNull();
    expect(buildArea([square(0, 0)], 0)).toBeNull();
  });

  it("holds an area's patterns to its origin, and its seed to its id", () => {
    const built = buildArea([square(100, 100)], 70)!;
    const a = drawOf(built, area('a', { origin: { x: 170, y: 170 } }), { x: 100, y: 100 }, 70, [1, 0, 0], 2, new Float32Array(8), 0, false);
    expect(a.shift).toEqual([-70, -70]);
    expect(a.code).toBe(EFFECT_CODE.fire);
    expect(a.reach).toBeCloseTo(Math.hypot(70, 70) / 70);
    // A square has no way it is long: arcs lean any way.
    expect(a.spread).toBeCloseTo(Math.PI);
    const b = drawOf(built, area('b'), { x: 100, y: 100 }, 70, [1, 0, 0], 2, new Float32Array(8), 0, false);
    expect(b.seed).not.toEqual(a.seed);
    const thin = buildArea([square(0, 0, 10).map(({ x, y }) => ({ x: x * 40, y }))], 70)!;
    expect(drawOf(thin, area('t'), { x: 0, y: 0 }, 70, [1, 0, 0], 2, new Float32Array(8), 0, false).spread).toBeLessThan(1);
  });

  it('knows every look Atlas has', () => {
    expect(Object.keys(EFFECT_CODE).sort()).toEqual([...MEASURE_EFFECTS].sort());
  });
});

describe('the effects layer', () => {
  it('asks for nothing while no area has an effect: no painter, no drawing, no frames', () => {
    const t = setup();
    expect(t.layer.draw(t.surface, frame(scene), [])).toEqual(new Set());
    expect(t.created()).toBe(0);
    expect(t.surface.calls).toEqual([]);
    expect(t.layer.animating()).toBe(false);
  });

  it("paints the areas in one picture of the part of the view they lie in, and lays it on the surface; those areas are told as drawn", () => {
    const t = setup();
    const drawn = t.layer.draw(t.surface, frame(scene, { pixel: 0.5 }), [area('a'), area('b', { effect: 'frost', rings: [square(500, 300)] })]);
    expect(drawn).toEqual(new Set(['a', 'b']));
    expect(t.paints).toHaveLength(1);
    expect(t.paints[0]).toMatchObject({ area: { x: 0, y: 0, width: 640, height: 440 }, width: 1280, height: 880 });
    expect(t.paints[0]!.effects.map(({ code }) => code)).toEqual([EFFECT_CODE.fire, EFFECT_CODE.frost]);
    expect(t.surface.ops('image')).toEqual([expect.objectContaining({ image: t.canvas, x: 0, y: 0, width: 640, height: 440 })]);
  });

  it('draws at the quality: coarser on a phone', () => {
    const t = setup();
    const phone = createEffectsLayer({ painter: () => t.painter, quality: () => WEATHER_QUALITIES.balanced });
    phone.draw(t.surface, frame(scene), [area('a')]);
    expect(t.paints[0]).toMatchObject({ width: 70, height: 70 });
    expect(t.paints[0]!.effects[0]!.detail).toBe(1);
  });

  it('moves by Atlas clock at the quality rate, and its drifts go on', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    expect(t.layer.animating()).toBe(true);
    expect(t.layer.frameInterval()).toBeCloseTo(1000 / 30);
    expect(t.paints[0]!.effects[0]!.time).toBe(0);
    t.advance(40);
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    expect(t.paints).toHaveLength(2);
    expect(t.paints[1]!.effects[0]!.time).toBeCloseTo(0.04);
    expect(t.paints[1]!.effects[0]!.drifts.some((drift) => drift !== 0)).toBe(true);
    expect(t.paints[0]!.effects[0]!.drifts.every((drift) => drift === 0)).toBe(true);
  });

  it("fades with the measure's alpha as Atlas's mesh does: 1 when the area has none, kept between 0 and 1, and a change of it paints again", () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    t.layer.draw(t.surface, frame(scene), [area('a', { alpha: 0.5 })]);
    t.layer.draw(t.surface, frame(scene), [area('a', { alpha: 7 })]);
    t.layer.draw(t.surface, frame(scene), [area('a', { alpha: Number.NaN })]);
    expect(t.paints.map((paint) => paint.effects[0]!.alpha)).toEqual([1, 0.5, 1]);
    expect(alphaOf({ alpha: -1 })).toBe(0);
    expect(drawOf(buildArea([square(0, 0)], 70)!, area('a', { alpha: 0.25 }), { x: 0, y: 0 }, 70, [1, 0, 0], 2, new Float32Array(8), 0, false).alpha).toBe(0.25);
  });

  it('lays the same picture on again, not paints it again, while nothing moved and no frame is due; another shape paints again', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    expect(t.paints).toHaveLength(1);
    expect(t.surface.ops('image')).toHaveLength(2);
    t.layer.draw(t.surface, frame(scene), [area('a', { rings: [square(0, 0, 200)] })]);
    expect(t.paints).toHaveLength(2);
  });

  it('builds a shape once: an area that only moves (an aura with its token) is not built again', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    t.layer.draw(t.surface, frame(scene), [area('a', { rings: [square(300, 200)], origin: { x: 370, y: 270 } })]);
    expect(t.paints[1]!.effects[0]!.pieces[0]!.field).toBe(t.paints[0]!.effects[0]!.pieces[0]!.field);
    expect(t.paints[1]!.effects[0]!.anchor).toEqual({ x: 300, y: 200 });
  });

  it('stands still on Atlas still moment under reduced motion, and asks for no frames', () => {
    const t = setup();
    t.reduce(true);
    t.layer.draw(t.surface, frame(scene), [area('a', { effect: 'lightning' })]);
    t.advance(5000);
    t.layer.draw(t.surface, frame(scene), [area('a', { effect: 'lightning' })]);
    expect(t.paints).toHaveLength(1);
    expect(t.paints[0]!.effects[0]).toMatchObject({ still: true, time: 23.4 });
    expect(t.layer.animating()).toBe(false);
  });

  it('holds the moment, and draws nothing, while none of the effects is in view; they stay drawn, so no flat fill shows in their place', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    const drawn = t.layer.draw(t.surface, frame(scene, { visible: { x: 5000, y: 5000, width: 600, height: 500 } }), [area('a')]);
    expect(drawn).toEqual(new Set(['a']));
    expect(t.paints).toHaveLength(1);
    expect(t.surface.ops('image')).toHaveLength(1);
    expect(t.layer.animating()).toBe(false);
  });

  it('holds the motion where the cells are tiny on screen', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene, { zoom: 0.1 }), [area('a')]);
    expect(t.layer.animating()).toBe(false);
  });

  it('draws only as many as it can, the first ones; the rest keep their colour', () => {
    const t = setup();
    const many = Array.from({ length: MAX_EFFECT_AREAS + 4 }, (_, i) => area(`a${i}`, { rings: [square(i * 30, 0, 20)] }));
    const drawn = t.layer.draw(t.surface, frame(scene), many);
    expect(drawn.size).toBe(MAX_EFFECT_AREAS);
    expect(drawn.has(`a${MAX_EFFECT_AREAS}`)).toBe(false);
  });

  it('leaves an area alone whose colour or shape it cannot draw', () => {
    const t = setup();
    expect(t.layer.draw(t.surface, frame(scene), [area('a', { color: 'red' }), area('b', { rings: [[{ x: 0, y: 0 }, { x: 5, y: 5 }]] })])).toEqual(new Set());
    expect(t.created()).toBe(0);
  });

  it('frees its painter when the effects go, and makes one again when they return; a missing painter is not asked for every frame and leaves the colour', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    t.layer.draw(t.surface, frame(scene), []);
    expect(t.disposed()).toBe(1);
    t.layer.draw(t.surface, frame(scene), [area('a')]);
    expect(t.created()).toBe(2);
    t.layer.dispose();
    expect(t.disposed()).toBe(2);

    const none = setup({ painter: () => null });
    expect(none.layer.draw(none.surface, frame(scene), [area('a')])).toEqual(new Set());
    none.layer.draw(none.surface, frame(scene), [area('a')]);
    expect(none.created()).toBe(1);
    expect(none.surface.calls).toEqual([]);
    expect(none.layer.animating()).toBe(false);
    none.layer.draw(none.surface, frame(scene), []);
    none.layer.draw(none.surface, frame(scene), [area('a')]);
    expect(none.created()).toBe(2);
  });

  it('keeps the colour where the painter has nothing to show (a lost context)', () => {
    const t = setup({ painter: () => ({ paint: () => null, dispose: () => undefined }) });
    expect(t.layer.draw(t.surface, frame(scene), [area('a')])).toEqual(new Set());
    expect(t.surface.ops('image')).toEqual([]);
  });
});

const body = (over: Partial<MapTemplate> = {}): MapTemplate => ({ id: 'a', owner: 'gm', shape: 'circle', start: { x: 100, y: 100 }, end: { x: 170, y: 100 }, color: '#ff2020', kind: 'area', ...over });

describe('the areas layer with effects', () => {
  it('finds the areas that have a look: a circle by its corners, a cut one by the cut, an aura by its rings', () => {
    const rings = [[{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }]];
    const found = effectAreas([
      body({ effect: 'fire' }), body({ id: 'b', effect: 'frost', shape: 'square', end: { x: 200, y: 200 } }), body({ id: 'c', effect: 'mist' }), body({ id: 'd', effect: 'radiance', auraRings: rings }),
      body({ id: 'e' }), body({ id: 'f', effect: 'smoke' }), body({ id: 'g', effect: 'fire', kind: 'template' }), body({ id: 'h', effect: 'fire', ruler: true }),
    ], { c: [[0, 0, 10, 0, 10, 10]] }, Math.PI / 2);
    expect(found.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    expect(found[0]!.rings[0]!.length).toBeGreaterThanOrEqual(32);
    expect(found[1]!.rings[0]).toHaveLength(4);
    expect(found[2]!.rings).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]]);
    expect(found[3]!.rings).toBe(rings);
    expect(found[0]!.origin).toEqual({ x: 100, y: 100 });
  });

  it('leaves the fill to the effect for an area drawn with one, and keeps its outline; any other area is as it was', () => {
    const surface = new RecordingSurface();
    drawBodies(surface, [body({ effect: 'fire' }), body({ id: 'b', start: { x: 400, y: 100 }, end: { x: 470, y: 100 } })], null, 1, Math.PI / 2, new Set(['a']));
    expect(surface.ops('circle').map(({ style }) => [style.fill ?? null, style.stroke ?? null])).toEqual([[null, '#ff2020'], ['#ff2020', null], [null, '#ff2020']]);
    const cut = new RecordingSurface();
    drawBodies(cut, [body({ effect: 'fire' })], { a: [[0, 0, 10, 0, 10, 10]] }, 1, Math.PI / 2, new Set(['a']));
    expect(cut.ops('paths').map(({ style }) => [style.fill ?? null, style.stroke ?? null])).toEqual([[null, '#ff2020']]);
  });

  it('draws the effect, then the outline, and no fill, when the painter works; the flat colour when it does not; and nothing more for an area with no effect', () => {
    const t = setup();
    const tools = { overlay: () => ({ measure: null, ruler: null, lasers: [], pings: [], templates: [body({ effect: 'fire' })], coneOpening: Math.PI / 2 }) };
    const surface = new RecordingSurface();
    createAreasLayer(tools, t.layer).draw(surface, frame(scene));
    expect(surface.calls.map((call) => call.op)).toEqual(['image', 'circle']);
    expect(surface.ops('circle').map(({ style }) => style.fill ?? null)).toEqual([null]);

    const without = setup({ painter: () => null });
    const flat = new RecordingSurface();
    createAreasLayer(tools, without.layer).draw(flat, frame(scene));
    expect(flat.ops('circle').map(({ style }) => style.fill ?? null)).toEqual(['#ff2020', null]);

    const plain = new RecordingSurface();
    const layer = createAreasLayer({ overlay: () => ({ measure: null, ruler: null, lasers: [], pings: [], templates: [body()], coneOpening: Math.PI / 2 }) }, t.layer);
    layer.draw(plain, frame(scene));
    expect(plain.ops('circle').map(({ style }) => style.fill ?? null)).toEqual(['#ff2020', null]);
    expect(layer.animating?.()).toBe(false);
  });
});
