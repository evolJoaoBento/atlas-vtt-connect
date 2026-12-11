import { describe, expect, it } from 'vitest';
import { MEASURE_FADE, MeasureFades } from '../../../src/app/online/view/tools/measureFades';
import type { MapTemplate } from '../../../src/app/online/tools/templates';

const area = (id: string, alpha?: number): MapTemplate => ({
  id, owner: 'gm', shape: 'circle', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, color: '#ff0000', kind: 'area', ...(alpha === undefined ? {} : { alpha }),
});
const alphaOf = (list: MapTemplate[], id: string): number | undefined => list.find((t) => t.id === id)?.alpha;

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
