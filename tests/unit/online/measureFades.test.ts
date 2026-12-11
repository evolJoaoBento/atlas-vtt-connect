import { describe, expect, it } from 'vitest';
import { MEASURE_FADE, MEASURE_GROW, MeasureFades } from '../../../src/app/online/view/tools/measureFades';
import type { MapTemplate } from '../../../src/app/online/tools/templates';

const area = (id: string, alpha?: number): MapTemplate => ({
  id, owner: 'gm', shape: 'circle', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, color: '#ff0000', kind: 'area', ...(alpha === undefined ? {} : { alpha }),
});
const alphaOf = (list: MapTemplate[], id: string): number | undefined => list.find((t) => t.id === id)?.alpha;
const growOf = (list: MapTemplate[], id: string): number | undefined => list.find((t) => t.id === id)?.grow;
const leg = (id: string, start: { x: number; y: number }, end: { x: number; y: number }): MapTemplate => ({
  id, owner: 'gm', shape: 'line', start, end, color: '#ff0000', kind: 'area', ruler: true,
});

describe('MeasureFades', () => {
  it('draws the first list of a scene whole, and sleeps', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    expect(fades.frame(0)[0]!.alpha).toBeUndefined();
    expect(fades.animating()).toBe(false);
  });

  it('fades a new measure in over 220 ms', () => {
    const fades = new MeasureFades();
    fades.set([], 0);
    fades.set([area('a')], 100);
    expect(alphaOf(fades.frame(100), 'a')).toBe(0);
    expect(fades.animating()).toBe(true);
    const mid = alphaOf(fades.frame(100 + 60), 'a')!;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(fades.frame(100 + MEASURE_FADE.enterMs)[0]!.alpha).toBeUndefined();
    expect(fades.animating()).toBe(false);
  });

  it('multiplies the alpha a measure already has', () => {
    const fades = new MeasureFades();
    fades.set([], 0);
    fades.set([area('a', 0.5)], 0);
    expect(alphaOf(fades.frame(MEASURE_FADE.enterMs / 2), 'a')!).toBeLessThan(0.5);
    expect(alphaOf(fades.frame(MEASURE_FADE.enterMs), 'a')).toBe(0.5);
  });

  it('keeps a gone measure in its last state while it fades out over 180 ms, then drops it', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    fades.set([], 1000);
    const mid = fades.frame(1000 + 40);
    expect(mid).toHaveLength(1);
    expect(mid[0]!.alpha).toBeLessThan(1);
    expect(fades.animating()).toBe(true);
    expect(fades.frame(1000 + MEASURE_FADE.exitMs)).toHaveLength(0);
    expect(fades.animating()).toBe(false);
  });

  it('turns round from where it stands when a measure returns mid fade-out', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    fades.set([], 1000);
    const low = alphaOf(fades.frame(1090), 'a')!;
    fades.set([area('a')], 1090);
    expect(alphaOf(fades.frame(1090), 'a')).toBeCloseTo(low, 5);
    expect(alphaOf(fades.frame(1090 + 60), 'a')!).toBeGreaterThan(low);
    expect(fades.frame(1090 + MEASURE_FADE.enterMs)[0]!.alpha).toBeUndefined();
  });

  it('starts over on a new scene', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    fades.reset();
    expect(fades.frame(0)).toHaveLength(0);
    fades.set([area('b')], 10);
    expect(fades.frame(10)[0]!.alpha).toBeUndefined();
  });
});

describe('MeasureFades growth', () => {
  it('grows a new measure from 0.9 of its size to all of it while it fades in, on the same eased progress', () => {
    const fades = new MeasureFades();
    fades.set([], 0);
    fades.set([area('a')], 100);
    expect(growOf(fades.frame(100), 'a')).toBeCloseTo(MEASURE_GROW.enterFrom, 10);
    const list = fades.frame(100 + 60);
    const mid = growOf(list, 'a')!;
    expect(mid).toBeGreaterThan(0.9);
    expect(mid).toBeLessThan(1);
    // Alpha and size are one progress: the share grown matches the share faded in.
    expect((mid - 0.9) / 0.1).toBeCloseTo(alphaOf(list, 'a')!, 10);
    const end = fades.frame(100 + MEASURE_FADE.enterMs)[0]!;
    expect(end.grow).toBeUndefined();
    expect(end.alpha).toBeUndefined();
  });

  it('shrinks a gone measure to 0.96 of its size while it fades out', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    fades.set([], 1000);
    expect(fades.frame(1000)[0]!.grow).toBeUndefined();
    const list = fades.frame(1000 + 40);
    const mid = growOf(list, 'a')!;
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(MEASURE_GROW.exitTo);
    expect((1 - mid) / (1 - MEASURE_GROW.exitTo)).toBeCloseTo(1 - alphaOf(list, 'a')!, 10);
    expect(growOf(fades.frame(1000 + MEASURE_FADE.exitMs - 1), 'a')!).toBeCloseTo(MEASURE_GROW.exitTo, 3);
    expect(fades.frame(1000 + MEASURE_FADE.exitMs)).toHaveLength(0);
  });

  it('turns round from the size it has when it goes while still growing in, with no jump', () => {
    const fades = new MeasureFades();
    fades.set([], 0);
    fades.set([area('a')], 0);
    const grown = growOf(fades.frame(30), 'a')!;
    expect(grown).toBeGreaterThan(0.9);
    expect(grown).toBeLessThan(1);
    fades.set([], 30);
    expect(growOf(fades.frame(30), 'a')).toBeCloseTo(grown, 10);
    const later = growOf(fades.frame(30 + 90), 'a')!;
    // On its way from where it stood to 0.96.
    expect(Math.abs(later - MEASURE_GROW.exitTo)).toBeLessThan(Math.abs(grown - MEASURE_GROW.exitTo));
    fades.set([area('a')], 120);
    expect(growOf(fades.frame(120), 'a')).toBeCloseTo(later, 10);
    expect(fades.frame(120 + MEASURE_FADE.enterMs)[0]!.grow).toBeUndefined();
  });

  it('draws the baseline whole, at its own size', () => {
    const fades = new MeasureFades();
    fades.set([area('a')], 0);
    expect(fades.frame(0)[0]!.grow).toBeUndefined();
  });

  it('keeps the fade and drops the growth under reduced motion', () => {
    let reduced = true;
    const fades = new MeasureFades(() => reduced);
    fades.set([], 0);
    fades.set([area('a')], 0);
    const entering = fades.frame(60)[0]!;
    expect(entering.alpha).toBeGreaterThan(0);
    expect(entering.alpha).toBeLessThan(1);
    expect(entering.grow).toBeUndefined();
    fades.set([], 300);
    const leaving = fades.frame(340)[0]!;
    expect(leaving.alpha).toBeLessThan(1);
    expect(leaving.grow).toBeUndefined();
    // Asked for mid-growth: the size is whole at once, the fade goes on.
    reduced = false;
    fades.set([area('b')], 1000);
    expect(growOf(fades.frame(1030), 'b')!).toBeLessThan(1);
    reduced = true;
    fades.set([], 1030);
    expect(growOf(fades.frame(1030), 'b')).toBeUndefined();
    expect(alphaOf(fades.frame(1060), 'b')!).toBeLessThan(1);
  });

  it("grows a kept ruler's legs about its first point, so they stay joined", () => {
    const fades = new MeasureFades();
    fades.set([], 0);
    fades.set([leg('r:0', { x: 0, y: 0 }, { x: 70, y: 0 }), leg('r:1', { x: 70, y: 0 }, { x: 70, y: 70 })], 0);
    const list = fades.frame(30);
    expect(list.find((t) => t.id === 'r:0')!.growAbout).toBeUndefined();
    expect(list.find((t) => t.id === 'r:1')!.growAbout).toEqual({ x: 0, y: 0 });
    expect(fades.frame(MEASURE_FADE.enterMs).every((t) => t.growAbout === undefined)).toBe(true);
  });
});
