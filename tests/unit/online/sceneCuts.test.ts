/**
 * Where the GM's walls cut the kept areas, told to a page that has no walls (`PlayerScene.cuts`): read closed (malformed
 * left out, the scene still read), told only for an area a player is sent and walls stop, never under the curtain, absent
 * where no board tells, diffed and patched like any field, checked on the wire; and the flag the 3D board cuts by.
 */
import { describe, expect, it } from 'vitest';
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import { diffScenes, applyPatch } from '../../../src/app/online/scene/sceneDiff';
import { PlayerSceneMirror } from '../../../src/app/online/scene/PlayerSceneMirror';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import { cutsFor, readCuts, MAX_CUT_POINTS, MAX_CUT_RINGS } from '../../../src/app/online/scene/sceneCuts';
import { isPlayerSceneBody, isScenePatchBody } from '../../../src/app/online/scene/sceneValidation';
import type { PlayerMeasure } from '../../../src/app/online/scene/sceneTypes';
import type { ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import { templatesOfMeasures } from '../../../src/app/online/tools/sceneMeasures';
import { fakeAssetIds, playerScene, projectForPlayers, sceneBody, snapshotOf } from './sceneFixtures';

const ring = [0, 0, 100, 0, 100, 100, 0, 100];
const half = [0, 0, 50, 0, 50, 100];

describe('reading the cuts', () => {
  it('keeps well-formed rings by area id, an area with no ring left (the walls leave nothing of it) included', () => {
    expect(readCuts({ a: [ring, half], gone: [] })).toEqual({ a: [ring, half], gone: [] });
  });

  it('leaves out what is malformed and keeps what is beside it', () => {
    expect(readCuts({ a: [[0, 0, 1]], b: [ring] })).toEqual({ b: [ring] });
    expect(readCuts({ a: [[0, 0, 1, 1, 2, 'x']], b: [ring] })).toEqual({ b: [ring] });
    expect(readCuts({ a: [[0, 0, 1, 1]], b: 'x', c: [[0, 0, 1, 1, Infinity, 2]] })).toBeNull();
    expect(readCuts({ __proto__: [ring], ok: [ring] })).toEqual({ ok: [ring] });
    expect(readCuts({ a: Array.from({ length: MAX_CUT_RINGS + 1 }, () => ring) })).toBeNull();
    expect(readCuts({ a: [Array.from({ length: (MAX_CUT_POINTS + 1) * 2 }, (_, i) => i)] })).toBeNull();
    for (const bad of [null, undefined, 'x', 4, [], {}]) expect(readCuts(bad)).toBeNull();
  });
});

describe('which areas are told cut', () => {
  const measures = { area: { shape: 'circle' }, free: { shape: 'circle', walls: false as const }, rule: { shape: 'ruler' } };

  it('only an area these players are sent, and one that walls stop', () => {
    const given = { area: [ring], free: [ring], rule: [ring], hidden: [ring] };
    expect(cutsFor(given, measures)).toEqual({ area: [ring] });
    expect(cutsFor(given, {})).toBeNull();
    expect(cutsFor(null, measures)).toBeNull();
    expect(cutsFor({ area: 'x' }, measures)).toBeNull();
  });
});

describe('in the projected scene', () => {
  const kept = (extra: object = {}) => ({ shape: 'circle', points: [{ x: 100, y: 100 }, { x: 170, y: 100 }], ...extra });
  const snapshot = (rules: Record<string, unknown> = {}): SceneSnapshot => {
    const base = snapshotOf({ background: 'maps/lair.png', grid: { enabled: true, visible: true, type: 'square', size: 70, offsetX: 0, offsetY: 0, opacity: 0.5, lineType: 'solid', lineWidth: 1 }, ...rules } as never);
    return { ...base, objects: { ...base.objects, measures: { shown: kept(), secret: kept({ hidden: true }), free: kept({ walls: false }) } } as never };
  };
  const context = (overrides: Partial<ProjectionContext> = {}): ProjectionContext => ({
    sceneId: 's', rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true }, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 }, resources: [], ...overrides,
  });
  const given = { shown: [ring], secret: [ring], free: [ring] };

  it('carries the cut of an area sent and stopped by walls, never one of a hidden area, nor one that passes walls', () => {
    const scene = projectForPlayers(snapshot(), context({ cuts: given }));
    expect(Object.keys(scene.measures).sort()).toEqual(['free', 'shown']);
    expect(scene.cuts).toEqual({ shown: [ring] });
  });

  it('is null for none, and absent where no board tells', () => {
    expect(projectForPlayers(snapshot(), context({ cuts: null })).cuts).toBeNull();
    expect(projectForPlayers(snapshot(), context())).not.toHaveProperty('cuts');
  });

  it('carries none under the curtain', () => {
    const curtain = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true, curtain: true };
    expect(projectForPlayers(snapshot(), context({ rules: curtain, cuts: given })).cuts).toBeNull();
  });
});

describe('on the wire', () => {
  const base = sceneBody(playerScene());

  it('a scene with malformed cuts is still a scene, and the mirror leaves them out', () => {
    const bad = { ...base, cuts: { a: [[0, 0, 1]], b: [ring] } };
    expect(isPlayerSceneBody(bad)).toBe(true);
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: bad as never, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene?.cuts).toEqual({ b: [ring] });
    expect(mirror.scene?.tokens).toEqual(playerScene().tokens);
  });

  it('an older GM sends none, a patch sets them and clears them', () => {
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: base, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene).not.toHaveProperty('cuts');
    mirror.receive({ v: 1, type: 'scene-patch', seq: 2, set: { cuts: { a: 'x', b: [ring] } as never }, upsert: {}, remove: {} });
    expect(mirror.scene?.cuts).toEqual({ b: [ring] });
    mirror.receive({ v: 1, type: 'scene-patch', seq: 3, set: { cuts: null }, upsert: {}, remove: {} });
    expect(mirror.scene?.cuts).toBeNull();
    expect(isScenePatchBody({ set: { cuts: 7 }, upsert: {}, remove: {} })).toBe(true);
  });

  it('is diffed like any field: set when it changes, null when it goes', () => {
    const before = { ...playerScene(), cuts: null };
    const after = { ...before, cuts: { a: [ring] } };
    const patch = diffScenes(before, after);
    expect(patch?.set).toEqual({ cuts: { a: [ring] } });
    expect(applyPatch(before, patch!).cuts).toEqual(after.cuts);
    expect(diffScenes(after, { ...after, cuts: { a: [[...ring]] } })).toBeNull();
    expect(diffScenes(after, before)?.set).toEqual({ cuts: null });
  });
});

describe('what the 3D board is told of an area', () => {
  it('an area that passes walls is marked uncut, and carries its effect; any other area is neither', () => {
    const measures: Record<string, PlayerMeasure> = {
      stopped: { shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], effect: 'fire' },
      free: { shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], effect: 'frost', walls: false },
      path: { shape: 'ruler', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], walls: false },
    };
    const templates = templatesOfMeasures(measures, { cell: 70, accent: '#7c5cff' });
    expect(templates.map((template) => [template.id, template.effect ?? null, template.uncut ?? false])).toEqual([
      ['stopped', 'fire', false], ['free', 'frost', true], ['path:0', null, true],
    ]);
  });
});
