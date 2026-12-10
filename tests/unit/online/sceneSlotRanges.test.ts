import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import type { ControlMessage } from '../../../src/app/online/protocol';
import { SceneSlot, type SlotHost } from '../../../src/app/online/scene/SceneSlot';
import { SCENE_TICK_MS } from '../../../src/app/online/scene/SceneHub';
import type { GivenRanges } from '../../../src/app/online/scene/sceneRanges';
import { tabScene, TOKEN } from './splitFixtures';

const projections = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../../src/app/online/scene/projectForPlayers', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/app/online/scene/projectForPlayers')>();
  return { ...real, projectForPlayers: (...args: Parameters<typeof real.projectForPlayers>) => { projections.count += 1; return real.projectForPlayers(...args); } };
});

beforeEach(() => { vi.useFakeTimers(); projections.count = 0; });
afterEach(() => { vi.useRealTimers(); });

const PLAYERS = ['anna', 'bo', 'cy', 'di'];
const check = (to: number, on: string[] = [TOKEN.a]): GivenRanges => ({
  state: { check: { from: { x: 140, y: 140, size: 1 }, to: { x: to, y: 140, size: 1 }, text: `${to} ft` } },
  rings: [], check: on, color: '#7c5cff',
});

function stub(initial: GivenRanges | null, curtain = false) {
  let marks = initial;
  const current: SceneSnapshot = { ...tabScene('a'), viewId: 'gm' };
  const sent: Array<[string, ControlMessage]> = [];
  const rules = { showGrid: true, showTokenNameplates: false, showWidgets: true, showInitiative: true, ...(curtain ? { curtain: true } : {}) };
  const host: SlotHost<SceneSlot> = {
    options: {
      session: { use: () => () => undefined, send: () => undefined, getPlayers: () => [] },
      presented: { current: () => null, isHeld: () => false, subscribe: () => () => undefined },
      settings: { getLocalPlayerViewSettings: () => rules, onChange: () => () => undefined },
      assets: { idFor: () => null, onChange: () => () => undefined },
      notify: () => undefined,
      board: {
        available: () => false, lookFor: () => null, camera: () => null, subscribe: () => () => undefined, subscribeCamera: () => () => undefined,
        rangeMarks: () => (marks ? { ...marks } : null),
        subscribeRanges: () => () => undefined,
      },
    },
    lighting: { open: () => ({ frame: () => null, restart: () => undefined, dispose: () => undefined }) },
    rules: () => rules,
    audience: () => PLAYERS,
    sendSequenced: (playerId, message) => { sent.push([playerId, message as ControlMessage]); },
    send: (playerId, message) => { sent.push([playerId, message]); },
    projected: () => undefined, observed: () => undefined, caughtUp: () => undefined,
  };
  const slot = new SceneSlot({ viewId: 'gm', tabId: 'a' }, 'scene-a', { snapshot: () => current, subscribe: () => () => undefined }, host);
  slot.mapPath = current.mapPath ?? '';
  slot.goLive();
  return { slot, sent, tell: (next: GivenRanges | null, before = false) => { marks = next; if (before) slot.rulesChanged(); else slot.rangesChanged(); } };
}

describe('SceneSlot range marks', () => {
  it('tells nothing and projects nothing when the told marks are the last ones', async () => {
    const a = stub(check(300));
    const projected = projections.count;
    const sent = a.sent.length;
    a.tell(check(300));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(projections.count).toBe(projected);
    expect(a.sent.length).toBe(sent);
  });

  it('sets only the ranges field for every player, with no projection, and what a full projection would give', async () => {
    const a = stub(check(300));
    const projected = projections.count;
    const before = a.sent.length;
    a.tell(check(500));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(projections.count).toBe(projected);
    const messages = a.sent.slice(before);
    expect(messages.map(([id]) => id)).toEqual(PLAYERS);
    for (const [, message] of messages) {
      expect(message.type).toBe('scene-patch');
      const patch = message as unknown as { set: Record<string, unknown>; upsert: object; remove: object };
      expect(Object.keys(patch.set)).toEqual(['ranges']);
      expect(patch.upsert).toEqual({});
      expect(patch.remove).toEqual({});
    }
    const fresh = stub(check(500));
    expect(a.slot.lastSent).toEqual(fresh.slot.lastSent);
  });

  it('leaves out a mark standing on a token players are not sent, as a full projection does', async () => {
    const a = stub(check(300));
    a.tell(check(500, ['nobody']));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(a.slot.lastSent?.ranges).toBeNull();
    expect(a.slot.lastSent).toEqual(stub(check(500, ['nobody'])).slot.lastSent);
    a.tell(null);
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(a.slot.lastSent?.ranges).toBeNull();
  });

  it('tells nothing under the curtain, as a full projection does', async () => {
    const a = stub(null, true);
    a.tell(check(500));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(a.slot.lastSent).toEqual(stub(check(500), true).slot.lastSent);
    expect(a.slot.lastSent?.ranges).toBeNull();
  });

  it('a burst of changes is one patch carrying the last marks', async () => {
    const a = stub(check(300));
    const before = a.sent.length;
    for (const to of [310, 320, 330, 340, 350]) a.tell(check(to));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(a.sent.length - before).toBe(PLAYERS.length);
    expect(a.slot.lastSent).toEqual(stub(check(350)).slot.lastSent);
  });

  it('a parked scene gets the new marks the same way, from what it kept', async () => {
    const a = stub(check(300));
    a.slot.park();
    const projected = projections.count;
    a.tell(check(500));
    await vi.advanceTimersByTimeAsync(SCENE_TICK_MS * 3);
    expect(projections.count).toBe(projected);
    expect(a.slot.lastSent).toEqual(stub(check(500)).slot.lastSent);
  });

  it('cost of a hover that moves the check with 4 players: no projection, against one each before', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const run = async (before: boolean): Promise<{ ms: number; projections: number }> => {
      const a = stub(check(300));
      const projected = projections.count;
      let ms = 0;
      for (let i = 0; i < 200; i += 1) {
        a.tell(check(400 + i), before);
        const start = Number(process.hrtime.bigint()) / 1e6;
        await vi.advanceTimersByTimeAsync(SCENE_TICK_MS);
        ms += Number(process.hrtime.bigint()) / 1e6 - start;
      }
      return { ms: ms / 200, projections: projections.count - projected };
    };
    const old = await run(true);
    const now = await run(false);
    console.info(`RANGECOST per check change, 4 players: before ${old.ms.toFixed(3)} ms and ${old.projections} projections in 200; now ${now.ms.toFixed(3)} ms and ${now.projections}`);
    expect(now.projections).toBe(0);
    expect(old.projections).toBe(200);
  });
});
