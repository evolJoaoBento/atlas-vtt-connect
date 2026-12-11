/**
 * The lights of the GM's kept areas, told to a page that has no lighting (`PlayerScene.areaLights`): read closed and bounded, converted to
 * world pixels and told only for a lit scene, where players see the light's place, never under the curtain, absent where no board tells,
 * diffed and patched like any field, checked on the wire.
 */
import { describe, expect, it } from 'vitest';
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import { diffScenes, applyPatch } from '../../../src/app/online/scene/sceneDiff';
import { PlayerSceneMirror } from '../../../src/app/online/scene/PlayerSceneMirror';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import { areaLightsFor, MAX_AREA_LIGHT_CORNERS, MAX_AREA_LIGHTS, readAreaLights } from '../../../src/app/online/scene/sceneAreaLights';
import { isPlayerSceneBody, isScenePatchBody } from '../../../src/app/online/scene/sceneValidation';
import type { ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import { fakeAssetIds, playerScene, projectForPlayers, sceneBody, snapshotOf } from './sceneFixtures';

const lamp = (over: Record<string, unknown> = {}) => ({ id: 'a', x: 100, y: 120, rotation: 0, bright: 70, dim: 140, color: '#ff8800', intensity: 1, animation: 'torch', ...over });
const SCALE = { unitDistance: 5, cellSize: 70 };
const given = (id: string, emission: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ id, x: 100, y: 120, rotation: 0, emission: { bright: 20, dim: 40, color: '#ff8800', intensity: 1, animation: 'torch', ...emission }, ...over });

describe('reading the lights', () => {
  it('keeps well-formed lights, a darkness by its radius alone', () => {
    expect(readAreaLights([lamp(), lamp({ id: 'd', bright: 0, dim: 90, darkness: true, animation: 'torch', angle: 90 })])).toEqual([
      { ...lamp(), color: '#ff8800' },
      { id: 'd', x: 100, y: 120, rotation: 0, bright: 0, dim: 90, color: '#ff8800', intensity: 1, animation: 'torch', darkness: true },
    ]);
  });

  it('reads an unknown animation as steady, a beam with its inner angle, an outline of corners', () => {
    expect(readAreaLights([lamp({ animation: 'bogus' })])![0]!.animation).toBe('none');
    const beam = readAreaLights([lamp({ angle: 90, innerAngle: 30 })])![0]!;
    expect([beam.angle, beam.innerAngle]).toEqual([90, 30]);
    expect(readAreaLights([lamp({ angle: 90, innerAngle: 90 })])![0]!.innerAngle).toBeUndefined();
    expect(readAreaLights([lamp({ angle: 360 })])![0]!.angle).toBeUndefined();
    const outline = [0, 0, 100, 0, 100, 100, 0, 100];
    const area = readAreaLights([lamp({ area: outline, angle: 90 })])![0]!;
    expect([area.area, area.angle]).toEqual([outline, undefined]);
  });

  it('leaves out what is malformed and keeps what is beside it', () => {
    const bad = [
      lamp({ id: '' }), lamp({ x: Infinity }), lamp({ bright: 200 }), lamp({ dim: 0 }), lamp({ dim: 1e6 }), lamp({ color: 'red' }), lamp({ color: '#fff' }),
      lamp({ intensity: -1 }), lamp({ intensity: 99 }), lamp({ rotation: 'x' }), 'x', null, 7,
    ];
    expect(readAreaLights([...bad, lamp({ id: 'ok' })])!.map((light) => light.id)).toEqual(['ok']);
    expect(readAreaLights([lamp({ area: [0, 0, 1, 1] })])![0]!.area).toBeUndefined();
    expect(readAreaLights([lamp({ area: Array.from({ length: MAX_AREA_LIGHT_CORNERS * 2 + 2 }, (_, i) => i) })])![0]!.area).toBeUndefined();
    for (const nothing of [null, undefined, 'x', 4, {}, [], bad.slice(0, 4)]) expect(readAreaLights(nothing)).toBeNull();
  });

  it('takes no more than the wire allows', () => {
    const many = Array.from({ length: MAX_AREA_LIGHTS + 10 }, (_, i) => lamp({ id: `l${i}` }));
    expect(readAreaLights(many)).toHaveLength(MAX_AREA_LIGHTS);
  });
});

describe('which lights are told', () => {
  const shows = () => true;

  it('converts game units to world pixels, bright kept within dim, and a darkness to its radius', () => {
    const [light, dark] = areaLightsFor([given('a', { bright: 10, dim: 20 }), given('d', { bright: 99, dim: 30, darkness: true })], true, SCALE, shows)!;
    expect([light!.bright, light!.dim]).toEqual([140, 280]);
    expect([dark!.bright, dark!.dim, dark!.darkness, dark!.animation]).toEqual([0, 420, true, 'none']);
  });

  it('only on a lit scene, only where players see the place, none for a scale it cannot read', () => {
    expect(areaLightsFor([given('a', {})], false, SCALE, shows)).toBeNull();
    expect(areaLightsFor([given('a', {}), given('b', {}, { x: 900 })], true, SCALE, (x) => x < 500)!.map((light) => light.id)).toEqual(['a']);
    expect(areaLightsFor([given('a', {})], true, { unitDistance: 0, cellSize: 70 }, shows)).toBeNull();
    expect(areaLightsFor(null, true, SCALE, shows)).toBeNull();
    expect(areaLightsFor([], true, SCALE, shows)).toBeNull();
  });

  it('leaves out what it cannot read, and takes an outline as the box round it when it has too many corners', () => {
    expect(areaLightsFor([given('a', { dim: 'x' }), given('b', {}, { x: 'x' }), 'x', given('c', { color: 5 })], true, SCALE, shows)).toBeNull();
    const round = Array.from({ length: 40 }, (_, i) => ({ x: 200 + 50 * Math.cos(i / 6), y: 200 + 50 * Math.sin(i / 6) }));
    const [lit] = areaLightsFor([given('a', {}, { area: round })], true, SCALE, shows)!;
    expect(lit!.area).toHaveLength(8);
    const box = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }, { x: 0, y: 70 }];
    expect(areaLightsFor([given('a', {}, { area: box })], true, SCALE, shows)![0]!.area).toEqual([0, 0, 70, 0, 70, 70, 0, 70]);
  });

  it('a beam and its inner angle go, a darkness has none', () => {
    const [beam, dark] = areaLightsFor([given('a', { angle: 60, innerAngle: 20 }), given('d', { angle: 60, darkness: true })], true, SCALE, shows)!;
    expect([beam!.angle, beam!.innerAngle, dark!.angle]).toEqual([60, 20, undefined]);
  });

  it('is capped', () => {
    const many = Array.from({ length: MAX_AREA_LIGHTS + 5 }, (_, i) => given(`l${i}`, {}));
    expect(areaLightsFor(many, true, SCALE, shows)).toHaveLength(MAX_AREA_LIGHTS);
  });
});

describe('in the projected scene', () => {
  const snapshot = (lit: boolean): SceneSnapshot => snapshotOf({
    background: 'maps/lair.png', lighting: { enabled: lit, ambient: 0.1 },
    grid: { enabled: true, visible: true, type: 'square', size: 70, offsetX: 0, offsetY: 0, opacity: 0.5, lineType: 'solid', lineWidth: 1 },
  } as never);
  const context = (overrides: Partial<ProjectionContext> = {}): ProjectionContext => ({
    sceneId: 's', rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true }, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 }, resources: [],
    lighting: { open: true, seen: () => true, darkness: { fog: {}, covered: [] }, shows: () => true } as never, ...overrides,
  });
  const lights = [given('a', { bright: 5, dim: 10 })];

  it('carries the lights of a lit scene in world pixels', () => {
    const scene = projectForPlayers(snapshot(true), context({ areaLights: lights }));
    expect(scene.areaLights?.map((light) => [light.id, light.bright, light.dim])).toEqual([['a', 70, 140]]);
  });

  it('is null for an unlit scene and for none, and absent where no board tells', () => {
    expect(projectForPlayers(snapshot(false), context({ areaLights: lights })).areaLights).toBeNull();
    expect(projectForPlayers(snapshot(true), context({ areaLights: null })).areaLights).toBeNull();
    expect(projectForPlayers(snapshot(true), context())).not.toHaveProperty('areaLights');
  });

  it('carries none under the curtain', () => {
    const curtain = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true, curtain: true };
    expect(projectForPlayers(snapshot(true), context({ rules: curtain, areaLights: lights })).areaLights).toBeNull();
  });
});

describe('on the wire', () => {
  const base = sceneBody(playerScene());

  it('a scene with malformed lights is still a scene, and the mirror leaves them out', () => {
    const bad = { ...base, areaLights: [lamp({ color: 'red' }), lamp({ id: 'ok' })] };
    expect(isPlayerSceneBody(bad)).toBe(true);
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: bad as never, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene?.areaLights?.map((light) => light.id)).toEqual(['ok']);
    expect(mirror.scene?.tokens).toEqual(playerScene().tokens);
  });

  it('an older GM sends none, a patch sets them and clears them', () => {
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: base, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene).not.toHaveProperty('areaLights');
    mirror.receive({ v: 1, type: 'scene-patch', seq: 2, set: { areaLights: [lamp({ dim: 0 }), lamp()] as never }, upsert: {}, remove: {} });
    expect(mirror.scene?.areaLights).toHaveLength(1);
    mirror.receive({ v: 1, type: 'scene-patch', seq: 3, set: { areaLights: null }, upsert: {}, remove: {} });
    expect(mirror.scene?.areaLights).toBeNull();
    expect(isScenePatchBody({ set: { areaLights: 7 }, upsert: {}, remove: {} })).toBe(true);
  });

  it('is diffed like any field: set when it changes, null when it goes', () => {
    const before = { ...playerScene(), areaLights: null };
    const after = { ...before, areaLights: readAreaLights([lamp()]) };
    const patch = diffScenes(before, after);
    expect(patch?.set).toEqual({ areaLights: after.areaLights });
    expect(applyPatch(before, patch!).areaLights).toEqual(after.areaLights);
    expect(diffScenes(after, { ...after, areaLights: readAreaLights([lamp()]) })).toBeNull();
    expect(diffScenes(after, before)?.set).toEqual({ areaLights: null });
  });
});

describe('where walls stop a light (reach)', () => {
  const ring = [100, 50, 150, 120, 100, 190, 60, 120];
  it('reads a bounded reach and drops a bad one, keeping the light', () => {
    expect(readAreaLights([lamp({ reach: ring })])![0]!.reach).toEqual(ring);
    expect(readAreaLights([lamp({ reach: [1, 2, 3, 4] })])![0]!.reach).toBeUndefined();
    expect(readAreaLights([lamp({ reach: [1, 2, 3, 4, 5] })])![0]!.reach).toBeUndefined();
    expect(readAreaLights([lamp({ reach: Array.from({ length: 1202 }, () => 1) })])![0]!.reach).toBeUndefined();
    expect(readAreaLights([lamp({ reach: [1, 2, 3, 4, 5, Number.NaN] })])![0]!.reach).toBeUndefined();
    expect(readAreaLights([lamp()])![0]).not.toHaveProperty('reach');
  });
  it('is told for a point light and a darkness, not for an outline light; an older Tabletop gives none', () => {
    const shows = () => true;
    const told = areaLightsFor([given('p', {}, { reach: ring }), given('d', { darkness: true }, { reach: ring }), given('s', {}, { reach: ring, area: [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }] }), given('o', {})], true, SCALE, shows)!;
    const by = Object.fromEntries(told.map((one) => [one.id, one]));
    expect(by.p!.reach).toEqual(ring);
    expect(by.d!.reach).toEqual(ring);
    expect(by.s!.reach).toBeUndefined();
    expect(by.o).not.toHaveProperty('reach');
  });
});

describe('where walls stop an outline light (reachRings)', () => {
  const square = [0, 0, 70, 0, 70, 70, 0, 70];
  const outer = [-50, -50, 120, -50, 120, 120, -50, 120];
  const hole = [30, 30, 40, 30, 40, 40];
  it('reads bounded rings on an outline light and drops bad ones, keeping the light', () => {
    expect(readAreaLights([lamp({ area: square, reachRings: [outer, hole] })])![0]!.reachRings).toEqual([outer, hole]);
    expect(readAreaLights([lamp({ area: square, reachRings: [outer, [1, 2, 3, 4]] })])![0]!.reachRings).toBeUndefined();
    expect(readAreaLights([lamp({ area: square, reachRings: [] })])![0]!.reachRings).toBeUndefined();
    expect(readAreaLights([lamp({ area: square, reachRings: Array.from({ length: 33 }, () => outer) })])![0]!.reachRings).toBeUndefined();
    expect(readAreaLights([lamp({ area: square, reachRings: [Array.from({ length: 1202 }, () => 1)] })])![0]!.reachRings).toBeUndefined();
    expect(readAreaLights([lamp({ area: square, reachRings: [[0, 0, 1, Number.NaN, 2, 2]] })])![0]!.reachRings).toBeUndefined();
    const read = readAreaLights([lamp({ area: square, reachRings: [outer] })])![0]!;
    expect(read.area).toEqual(square);
    expect(readAreaLights([lamp({ reachRings: [outer] })])![0]).not.toHaveProperty('reachRings');
  });
  it('is told for an outline light alone; an older Tabletop gives none', () => {
    const area = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }];
    const told = areaLightsFor([given('s', {}, { area, reachRings: [outer] }), given('p', {}, { reachRings: [outer] }), given('o', {}, { area })], true, SCALE, () => true)!;
    const by = Object.fromEntries(told.map((one) => [one.id, one]));
    expect(by.s!.reachRings).toEqual([outer]);
    expect(by.p).not.toHaveProperty('reachRings');
    expect(by.o).not.toHaveProperty('reachRings');
  });
});
