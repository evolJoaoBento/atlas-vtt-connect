import { describe, expect, it } from 'vitest';
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import { readToldView, sentViewOf, toldForView } from '../../../src/app/online/scene/sceneToldView';
import { readGiven, sceneContext, type BoardSource } from '../../../src/app/online/scene/sceneSources';
import type { GivenRanges } from '../../../src/app/online/scene/sceneRanges';
import { tabScene } from './splitFixtures';

const snapshotAt = (level: string | null, tabId: string | null = 'a'): SceneSnapshot => ({
  ...tabScene('a'), viewId: 'gm', tabId,
  ...(level === null ? {} : { levelStack: { levels: [{ id: 'ground' }, { id: 'upper' }], viewed: level } }),
}) as SceneSnapshot;

const marks = (view?: GivenRanges['view']): GivenRanges => ({ state: { check: { from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, text: '10 ft' } }, rings: [], check: [], ...(view ? { view } : {}) });
const CUTS = { area: [[0, 0, 10, 0, 10, 10]] };
const board = (given: GivenRanges | null, view?: GivenRanges['view']): Pick<BoardSource, 'rangeMarks' | 'measureCuts' | 'available' | 'lookFor' | 'camera' | 'subscribe' | 'subscribeCamera'> => ({
  available: () => false, lookFor: () => null, camera: () => null, subscribe: () => () => undefined, subscribeCamera: () => () => undefined,
  rangeMarks: () => given,
  measureCuts: () => ({ cuts: CUTS, ...(view ? { view } : {}) }),
});

describe('the view a told set belongs to', () => {
  it('reads a view, and takes anything malformed for none', () => {
    expect(readToldView({ level: 'upper', scene: 't1' })).toEqual({ level: 'upper', scene: 't1' });
    expect(readToldView({ level: null })).toEqual({ level: null });
    expect(readToldView({ level: 3 })).toBeUndefined();
    expect(readToldView('x')).toBeUndefined();
    expect(readToldView(undefined)).toBeUndefined();
  });

  it('names the sent scene by its level shown and its tab', () => {
    expect(sentViewOf(snapshotAt('upper', 't1'))).toEqual({ level: 'upper', scene: 't1' });
    expect(sentViewOf(snapshotAt(null, null))).toEqual({ level: null, scene: null });
  });

  it('matches the same level, and the same tab where both name one; no view is the path rule', () => {
    expect(toldForView(undefined, { level: 'upper', scene: 'x' })).toBe(true);
    expect(toldForView({ level: 'upper' }, { level: 'upper', scene: 'x' })).toBe(true);
    expect(toldForView({ level: 'ground' }, { level: 'upper', scene: 'x' })).toBe(false);
    expect(toldForView({ level: null }, { level: 'upper', scene: null })).toBe(false);
    expect(toldForView({ level: null, scene: 't1' }, { level: null, scene: 't2' })).toBe(false);
    expect(toldForView({ level: null, scene: 't1' }, { level: null, scene: 't1' })).toBe(true);
    expect(toldForView({ level: null, scene: 't1' }, { level: null, scene: null })).toBe(true);
  });
});

describe('the marks and cuts a player is given', () => {
  const path = tabScene('a').mapPath ?? '';

  it('gives marks only for the level shown, and none for another level of the same path', () => {
    expect(readGiven(board(marks({ level: 'upper' })), path, snapshotAt('upper'))).not.toBeNull();
    expect(readGiven(board(marks({ level: 'ground' })), path, snapshotAt('upper'))).toBeNull();
    expect(readGiven(board(marks({ level: null })), path, snapshotAt('upper'))).toBeNull();
  });

  it('gives marks only for the scene tab sent, and by the path alone when told with no view', () => {
    expect(readGiven(board(marks({ level: null, scene: 'a' })), path, snapshotAt(null, 'a'))).not.toBeNull();
    expect(readGiven(board(marks({ level: null, scene: 'other' })), path, snapshotAt(null, 'a'))).toBeNull();
    expect(readGiven(board(marks()), path, snapshotAt('upper', 'a'))).not.toBeNull();
    expect(readGiven(board(marks({ level: 'ground' })), path)).not.toBeNull();
  });

  it('the scene context carries the marks and the cuts for the matching view only', () => {
    const own = { ...board(marks({ level: 'upper', scene: 'a' }), { level: 'upper', scene: 'a' }) };
    const given = sceneContext(snapshotAt('upper', 'a'), { board: own as BoardSource });
    expect(given.ranges).not.toBeNull();
    expect(given.cuts).toEqual(CUTS);
    const elsewhere = sceneContext(snapshotAt('upper', 'a'), { board: board(marks({ level: 'ground' }), { level: 'ground' }) as BoardSource });
    expect(elsewhere.ranges).toBeNull();
    expect(elsewhere.cuts).toBeNull();
    const old = sceneContext(snapshotAt('upper', 'a'), { board: board(marks(), undefined) as BoardSource });
    expect(old.ranges).not.toBeNull();
    expect(old.cuts).toEqual(CUTS);
  });
});
