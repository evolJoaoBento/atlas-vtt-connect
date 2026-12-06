/**
 * The GM's range marks in the scene (Atlas Online's `RangeMarksState`): read as Atlas's `parseRanges` reads them (malformed
 * left out, the rest of the scene still read), kept off a player who is not sent the token they stand on, never under the
 * curtain, absent where there is no board to tell them, diffed and patched like any field, checked on the wire.
 */
import { describe, expect, it } from 'vitest';
import type { Character, SceneSnapshot } from '@atlas-vtt/api-types';
import { diffScenes, applyPatch } from '../../../src/app/online/scene/sceneDiff';
import { PlayerSceneMirror } from '../../../src/app/online/scene/PlayerSceneMirror';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import { readRanges, rangesFor, type GivenRanges } from '../../../src/app/online/scene/sceneRanges';
import { isPlayerSceneBody, isScenePatchBody } from '../../../src/app/online/scene/sceneValidation';
import type { ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import { fakeAssetIds, playerScene, projectForPlayers, sceneBody, snapshotOf } from './sceneFixtures';

const place = { x: 100, y: 120, size: 1 };
const state = {
  rings: { at: place, rings: [{ reach: 6, label: 'Move · 30ft', color: '#22c55e' }, { reach: 12, label: 'Dash · 60ft' }] },
  check: { from: place, to: { x: 300, y: 120, size: 2 }, text: '10 ft' },
};
const given = (overrides: Partial<GivenRanges> = {}): GivenRanges => ({ state, rings: ['hero'], check: ['hero', 'ogre'], color: '#7c5cff', ...overrides });

describe('reading the marks as Atlas reads them', () => {
  it('keeps well-formed rings and check, with the GM colour only when it is a hex colour', () => {
    expect(readRanges({ ...state, color: '#7c5cff', loose: true })).toEqual({ ...state, color: '#7c5cff', loose: true });
    expect(readRanges({ ...state, color: 'red' })).toEqual(state);
  });

  it('leaves out what is malformed and keeps what is beside it', () => {
    expect(readRanges({ ...state, rings: { at: { x: 'a', y: 1 }, rings: [{ reach: 1, label: 'x' }] } })).toEqual({ check: state.check });
    expect(readRanges({ ...state, check: { ...state.check, text: 'x'.repeat(81) } })).toEqual({ rings: state.rings });
    expect(readRanges({ rings: { at: place, rings: [{ reach: 0, label: 'x' }] } })).toBeNull();
    expect(readRanges({ rings: { at: place, rings: [{ reach: 1, label: 'x', color: 'blue' }] } })).toBeNull();
    expect(readRanges({ rings: { at: place, rings: Array.from({ length: 9 }, () => ({ reach: 1, label: 'x' })) } })).toBeNull();
    expect(readRanges({ rings: { at: place, rings: [{ reach: 100_001, label: 'x' }] } })).toBeNull();
    for (const bad of [null, undefined, 'x', 4, [], {}]) expect(readRanges(bad)).toBeNull();
  });
});

describe('which players are told them', () => {
  it('drops a mark that stands on a token the player is not sent, and keeps the other', () => {
    expect(rangesFor(given(), (id) => id === 'hero')).toEqual({ rings: state.rings, color: '#7c5cff' });
    expect(rangesFor(given(), () => true)).toEqual({ ...state, color: '#7c5cff' });
    expect(rangesFor(given(), () => false)).toBeNull();
    // A mark on a place has no token to hide.
    expect(rangesFor(given({ rings: [], check: [] }), () => false)).toEqual({ ...state, color: '#7c5cff' });
  });

  it('tells nothing for no marks or marks that cannot be read', () => {
    expect(rangesFor(null, () => true)).toBeNull();
    expect(rangesFor(given({ state: 'x' }), () => true)).toBeNull();
  });
});

describe('in the projected scene', () => {
  const hero: Character = { id: 'hero', kind: 'character', x: 100, y: 120, imagePath: 'a/hero.png', name: 'Anna', size: 1 } as never;
  const snapshot = (rules: Record<string, unknown> = {}): SceneSnapshot => {
    const base = snapshotOf({ background: 'maps/lair.png', grid: { enabled: true, visible: true, type: 'square', size: 70, offsetX: 0, offsetY: 0, opacity: 0.5, lineType: 'solid', lineWidth: 1 }, ...rules } as never);
    return { ...base, objects: { ...base.objects, tokens: { hero } } };
  };
  const context = (overrides: Partial<ProjectionContext> = {}): ProjectionContext => ({
    sceneId: 's', rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true }, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 }, resources: [], ...overrides,
  });

  it('carries the marks the sent tokens allow, null for none, and nothing where no board tells', () => {
    const scene = projectForPlayers(snapshot(), context({ ranges: given() }));
    expect(Object.keys(scene.tokens)).toEqual(['hero']);
    expect(scene.ranges).toEqual({ rings: state.rings, color: '#7c5cff' });
    expect(projectForPlayers(snapshot(), context({ ranges: null })).ranges).toBeNull();
    expect(projectForPlayers(snapshot(), context())).not.toHaveProperty('ranges');
  });

  it('carries none under the curtain', () => {
    const scene = projectForPlayers(snapshot(), context({ rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true, curtain: true }, ranges: given({ check: [], rings: [] }) }));
    expect(scene.ranges).toBeNull();
  });
});

describe('on the wire', () => {
  const base = sceneBody(playerScene());

  it('a scene with malformed marks is still a scene, and the mirror leaves the marks out', () => {
    const bad = { ...base, ranges: { rings: 'x', check: state.check } };
    expect(isPlayerSceneBody(bad)).toBe(true);
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: bad as never, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene?.ranges).toEqual({ check: state.check });
    expect(mirror.scene?.tokens).toEqual(playerScene().tokens);
  });

  it('an older GM sends none, a patch sets them and clears them', () => {
    const mirror = new PlayerSceneMirror({ sendResync: () => undefined, onChange: () => undefined });
    mirror.receive({ v: 1, type: 'scene-snapshot', seq: 1, scene: base, fogParts: 0, drawingParts: 0 });
    expect(mirror.scene).not.toHaveProperty('ranges');
    mirror.receive({ v: 1, type: 'scene-patch', seq: 2, set: { ranges: { rings: 'x', check: state.check } as never }, upsert: {}, remove: {} });
    expect(mirror.scene?.ranges).toEqual({ check: state.check });
    mirror.receive({ v: 1, type: 'scene-patch', seq: 3, set: { ranges: null }, upsert: {}, remove: {} });
    expect(mirror.scene?.ranges).toBeNull();
    expect(isScenePatchBody({ set: { ranges: 7 }, upsert: {}, remove: {} })).toBe(true);
  });

  it('is diffed like any field: set when it changes, null when it goes', () => {
    const before = { ...playerScene(), ranges: null };
    const after = { ...before, ranges: readRanges(state) };
    const patch = diffScenes(before, after);
    expect(patch?.set).toEqual({ ranges: readRanges(state) });
    expect(applyPatch(before, patch!).ranges).toEqual(after.ranges);
    expect(diffScenes(after, { ...after, ranges: readRanges(state) })).toBeNull();
    expect(diffScenes(after, before)?.set).toEqual({ ranges: null });
  });
});
