import { describe, expect, it } from 'vitest';
import type { PlayerVisibility } from '@atlas-vtt/api-types';
import { coneRegionsOf } from '../../../packages/atlas-host/src/lighting/coneRegions';
import { playerVisibilityApi } from '../../../packages/atlas-host/src/lighting/playerVisibility';
import { boardParts } from '../../../src/app/online/scene/BoardSender';
import { BOARD_CONE_LIMITS, type BoardCones, type BoardExtras } from '../../../src/app/online/scene/boardTypes';
import { isBoardExtras } from '../../../src/app/online/scene/boardValidation';
import { mergeBoardExtras } from '../../../src/app/online/scene/cutsceneExtrasInbox';
import { LiveLighting } from '../../../src/app/online/scene/LiveLighting';
import { projectBoard } from '../../../src/app/online/scene/projectBoard';
import { projectCones } from '../../../src/app/online/scene/projectCones';
import { litView, REAL } from '../../fake/fakeStockLighting';

const EYES = structuredClone((REAL.sight as { regions: Array<{ sense: Record<string, unknown> }> }).regions[0]!.sense);
const square = (x: number, y: number, side: number) => [{ x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side }];
const region = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ tokenId: 'secret-token', sense: EYES, origin: { x: 100.04, y: 100.06 }, radius: 80, polygon: square(60, 60, 80), ...extra });
const coned = (facing = 0.5) => region({ clippedBy: { facing, angle: 1.2, apex: 8 } });

describe('coneRegionsOf (the reader)', () => {
  it('lists every region that shows the map once one is a cone, without the token it belongs to', () => {
    const answer = coneRegionsOf({ all: false, regions: [coned(), region()] })!;
    expect(answer).toHaveLength(2);
    expect(answer[0]!.cone).toEqual({ facing: 0.5, angle: 1.2, apex: 8 });
    expect(answer[1]!.cone).toBeUndefined();
    expect(JSON.stringify(answer)).not.toContain('secret-token');
  });

  it('is null for no cone, a sight of everything, a sight that does not read, and senses that show no map', () => {
    expect(coneRegionsOf({ all: false, regions: [region()] })).toBeNull();
    expect(coneRegionsOf({ all: true, regions: [coned()] })).toBeNull();
    expect(coneRegionsOf(null)).toBeNull();
    expect(coneRegionsOf({ all: false, regions: [region({ clippedBy: { facing: 0, angle: 4, apex: 0 } })] })).toBeNull();
    expect(coneRegionsOf({ all: false, regions: [{ ...coned(), sense: { ...EYES, reveals: 'creatures' } }] })).toBeNull();
    expect(coneRegionsOf({ all: false, regions: [{ ...coned(), polygon: null }] })).toBeNull();
  });
});

type Ready = Extract<PlayerVisibility, { status: 'ready' }> & { cones?: unknown[] };

describe('the reader answers with cones only when asked', () => {
  const view = () => {
    const lit = litView();
    lit.controller!.parts.sight = { all: false, regions: [coned(), region()] };
    return lit;
  };
  it('on its own sight, and not for a point of view', () => {
    const lit = view();
    const api = playerVisibilityApi(lit.deps);
    expect((api.playerVisibility('view-a') as Ready).cones).toBeUndefined();
    expect((api.playerVisibility('view-a', { withCones: true } as never) as Ready).cones).toHaveLength(2);
    expect((api.playerVisibility('view-a', { withCones: true, onlyToken: Object.keys(REAL.tokens)[0] } as never) as Ready).cones).toBeUndefined();
  });

  it('the frame carries them for the board', () => {
    const lit = view();
    const live = new LiveLighting(playerVisibilityApi(lit.deps), 'view-a', () => {});
    const frame = live.frame({ width: REAL.map.width, height: REAL.map.height });
    expect(frame?.cones?.regions).toHaveLength(2);
    expect(frame?.cones?.regions[0]!.cone).toBeDefined();
    live.dispose();
  });
});

describe('projectCones', () => {
  it('rounds to a tenth and keeps the regions in order', () => {
    const cones = projectCones([{ origin: { x: 100.04, y: 100.06 }, radius: 80.04, polygon: square(60.04, 60, 80), cone: { facing: 0.123456, angle: 1.2, apex: 8 } }])!;
    expect(cones.regions[0]).toEqual({ origin: { x: 100, y: 100.1 }, radius: 80, polygon: [{ x: 60, y: 60 }, { x: 140, y: 60 }, { x: 140, y: 140 }, { x: 60, y: 140 }], cone: { facing: 0.1235, angle: 1.2, apex: 8 } });
  });

  it('is nothing for no cone, too many areas, too many cones, a long outline or a region that does not read', () => {
    const one = { origin: { x: 1, y: 1 }, radius: 5, polygon: square(0, 0, 9) };
    const cone = { facing: 0, angle: 1, apex: 0 };
    expect(projectCones([one])).toBeNull();
    expect(projectCones([])).toBeNull();
    expect(projectCones('x')).toBeNull();
    expect(projectCones(Array.from({ length: BOARD_CONE_LIMITS.regions + 1 }, () => ({ ...one, cone })))).toBeNull();
    expect(projectCones(Array.from({ length: BOARD_CONE_LIMITS.cones + 1 }, () => ({ ...one, cone })))).toBeNull();
    expect(projectCones(Array.from({ length: BOARD_CONE_LIMITS.cones }, () => ({ ...one, cone })))).not.toBeNull();
    const ring = Array.from({ length: BOARD_CONE_LIMITS.corners + 1 }, (_, i) => ({ x: 1000 + 400 * Math.cos(i / 40), y: 1000 + 400 * Math.sin(i / 40) }));
    expect(projectCones([{ ...one, polygon: ring, cone }])).toBeNull();
    expect(projectCones([{ ...one, polygon: [{ x: 0, y: 0 }, { x: 1, y: 1 }], cone }])).toBeNull();
    expect(projectCones([{ ...one, cone: { facing: 0, angle: 4, apex: 0 } }])).toBeNull();
    // An area that does not read leaves the whole out: it could hold a cell a cone would wrongly fade.
    expect(projectCones([{ ...one, cone }, { ...one, radius: -1 }])).toBeNull();
  });

  it('is nothing past its bytes', () => {
    const wide = (i: number) => ({ origin: { x: 1, y: 1 }, radius: 5, polygon: Array.from({ length: 500 }, (_, k) => ({ x: 1000 + i * 3 + k * 7.3, y: 1000 + (k % 9) * 11.7 + i })), cone: { facing: 0, angle: 1, apex: 0 } });
    expect(projectCones(Array.from({ length: 16 }, (_, i) => wide(i)))).toBeNull();
  });
});

describe('the cones on the board extras', () => {
  const cones: BoardCones = projectCones([coned(), region()].map((r) => ({ origin: r.origin, radius: r.radius, polygon: r.polygon, ...(r.clippedBy ? { cone: r.clippedBy } : {}) })))!;
  const state = { objects: { walls: {}, lights: {}, tokens: {} }, lighting: { enabled: true, ambient: 0.2 } } as never;
  const look = { wallHeight: () => null, wallMaterial: () => null, doorProp: () => null, lightHeight: () => null, fogHeight: 2, wallThickness: null, props: [], materials: [] };
  const assets = { idFor: (path: string | null | undefined) => (path ? `id:${path}` : null) };
  const extras = (visible: { shows: () => boolean } | null, given: BoardCones | null): BoardExtras => projectBoard(state, 's1', visible as never, {}, look, assets, null, given);

  it('are sent where players see the board, and pass the check', () => {
    const sent = extras({ shows: () => true }, cones);
    expect(sent.cones).toEqual(cones);
    expect(isBoardExtras(sent)).toBe(true);
    expect(JSON.stringify(sent)).not.toContain('secret-token');
  });

  it('are not sent under the curtain or without any', () => {
    expect(extras(null, cones)).not.toHaveProperty('cones');
    expect(extras({ shows: () => true }, null)).not.toHaveProperty('cones');
  });

  it('are refused by the check when they are not within the limits', () => {
    const base = extras({ shows: () => true }, cones);
    expect(isBoardExtras({ ...base, cones: { regions: [] } })).toBe(false);
    expect(isBoardExtras({ ...base, cones: { regions: [{ origin: { x: 0, y: 0 }, radius: 5, polygon: square(0, 0, 4) }] } })).toBe(false);
    expect(isBoardExtras({ ...base, cones: { regions: [{ origin: { x: 0, y: 0 }, radius: 5, polygon: square(0, 0, 4), cone: { facing: 0, angle: 9, apex: 0 } }] } })).toBe(false);
    expect(isBoardExtras({ ...base, cones: { regions: [{ origin: { x: 0, y: 0 }, radius: 5, polygon: [{ x: 0, y: 0 }], cone: { facing: 0, angle: 1, apex: 0 } }] } })).toBe(false);
    expect(isBoardExtras({ ...base, cones: 'x' })).toBe(false);
  });

  it('ride in a part of their own and are joined again', () => {
    const whole = extras({ shows: () => true }, cones);
    const parts = boardParts(whole);
    expect(parts).toHaveLength(2);
    expect(parts[0]).not.toHaveProperty('cones');
    expect(parts[1]!.cones).toEqual(cones);
    expect(mergeBoardExtras(parts[0]!, parts.slice(1)).cones).toEqual(cones);
    expect(boardParts(extras({ shows: () => true }, null))).toHaveLength(1);
  });
});
