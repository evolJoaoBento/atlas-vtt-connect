/** The arithmetic the 2D page's area lights are drawn by: Atlas's fade and levels, soft beam sides, an outline's distance, the darkness rim, the flicker's ranges. */
import { describe, expect, it } from 'vitest';
import { lightingConstants } from '../../../packages/atlas-shared/src/index';
import {
  beamShare, darknessAlpha, darknessRim, DARKNESS_STRENGTH, DIM_SHARE, fade, flickerOf, GLOW_STRENGTH, isAnimated, lightAlpha, lightBounds, lightLevel, outlineDistance, STEADY, tintOf,
} from '../../../src/app/online/view/areaLightMath';

describe('a light by distance', () => {
  it("fades as Atlas's own curve does, from the bright radius to nothing at the dim one", () => {
    expect(fade(70, 140, 0)).toBe(1);
    expect(fade(70, 140, 140)).toBe(0);
    expect(fade(70, 140, 100)).toBeCloseTo(lightingConstants.lightFade(70, 140, 100), 10);
    expect(fade(70, 140, 130)).toBeLessThan(fade(70, 140, 100));
  });

  it("is full in the bright radius, at Atlas's dim share past its knee, and nothing at the dim radius", () => {
    expect(lightLevel(70, 140, 30)).toBe(1);
    expect(lightLevel(70, 140, 70)).toBe(1);
    expect(DIM_SHARE).toBeCloseTo(0.32, 5);
    const beyond = lightLevel(70, 140, 100);
    expect(beyond).toBeLessThan(1);
    expect(beyond).toBeGreaterThan(0);
    expect(lightLevel(70, 140, 140)).toBe(0);
    expect(lightLevel(70, 140, 200)).toBe(0);
  });

  it('never falls as it goes outward', () => {
    let last = Infinity;
    for (let d = 0; d <= 140; d += 5) {
      const level = lightLevel(40, 140, d);
      expect(level).toBeLessThanOrEqual(last + 1e-12);
      last = level;
    }
  });

  it('lays its colour at a bounded opacity that follows its intensity', () => {
    expect(lightAlpha(70, 140, 0, 1)).toBeCloseTo(GLOW_STRENGTH, 10);
    expect(lightAlpha(70, 140, 0, 0)).toBe(0);
    expect(lightAlpha(70, 140, 0, 100)).toBeLessThanOrEqual(0.6);
    expect(lightAlpha(70, 140, 0, 0.5)).toBeCloseTo(GLOW_STRENGTH / 2, 10);
  });
});

describe('a darkness', () => {
  it('is dark in its radius, fades over a narrow rim, and is none beyond', () => {
    expect(darknessRim(1000)).toBe(lightingConstants.DARKNESS.rim);
    expect(darknessRim(10)).toBeCloseTo(0.8, 10);
    expect(darknessAlpha(100, 10)).toBe(DARKNESS_STRENGTH);
    expect(darknessAlpha(100, 99)).toBeGreaterThan(0);
    expect(darknessAlpha(100, 99)).toBeLessThan(DARKNESS_STRENGTH);
    expect(darknessAlpha(100, 100)).toBe(0);
    expect(darknessAlpha(100, 150)).toBe(0);
  });
});

describe('a beam', () => {
  const quarter = Math.PI / 2;
  it('is none past its sides, and soft towards them', () => {
    expect(beamShare(quarter, 100, quarter * 1, undefined, 200)).toBe(0);
    expect(beamShare(0, 100, quarter, undefined, 200)).toBe(1);
    const near = beamShare(quarter / 2 - 0.02, 100, quarter, undefined, 200);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
    expect(beamShare(-0.1, 100, quarter, undefined, 200)).toBe(beamShare(0.1, 100, quarter, undefined, 200));
  });

  it("holds full to the inner half-angle and fades out by Atlas's curve to the side", () => {
    const inner = quarter / 2;
    expect(beamShare(inner / 2, 100, quarter, inner, 200)).toBe(1);
    const mid = beamShare((inner / 2 + quarter / 2) / 2, 100, quarter, inner, 200);
    expect(mid).toBeCloseTo(lightingConstants.fadeOf(0.5), 10);
    expect(beamShare(quarter / 2, 100, quarter, inner, 200)).toBe(0);
  });
});

describe('an outline', () => {
  const box = [0, 0, 100, 0, 100, 50, 0, 50];
  it('is 0 inside and the shortest way to an edge outside', () => {
    expect(outlineDistance(50, 25, box)).toBe(0);
    expect(outlineDistance(130, 25, box)).toBe(30);
    expect(outlineDistance(50, -20, box)).toBe(20);
    expect(outlineDistance(103, 54, box)).toBeCloseTo(5, 10);
  });

  it('bounds a light by its dim radius round the source or the outline', () => {
    expect(lightBounds({ x: 10, y: 20, dim: 5 })).toEqual({ x: 5, y: 15, width: 10, height: 10 });
    expect(lightBounds({ x: 50, y: 25, dim: 10, area: box })).toEqual({ x: -10, y: -10, width: 120, height: 70 });
  });
});

describe('a colour and a flicker', () => {
  it('mixes the colour half towards white, as Atlas does', () => {
    expect(tintOf('#000000')).toEqual([0.5, 0.5, 0.5]);
    expect(tintOf('#ffffff')).toEqual([1, 1, 1]);
    const [r, g, b] = tintOf('#ff0000');
    expect([r, g, b]).toEqual([1, 0.5, 0.5]);
  });

  it('keeps a torch and a candle in the ranges of Atlas\'s walks, and a steady light steady', () => {
    for (const [animation, lo, hi, rlo, rhi] of [['torch', 0.85, 1.1, 0.97, 1.03], ['candle', 0.8, 1.05, 0.98, 1.02]] as const) {
      let low = Infinity, high = -Infinity;
      for (let ms = 0; ms < 60_000; ms += 37) {
        const sample = flickerOf(animation, 'lamp', ms);
        expect(sample.intensity).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(sample.intensity).toBeLessThanOrEqual(hi + 1e-9);
        expect(sample.radiusScale).toBeGreaterThanOrEqual(rlo - 1e-9);
        expect(sample.radiusScale).toBeLessThanOrEqual(rhi + 1e-9);
        low = Math.min(low, sample.intensity);
        high = Math.max(high, sample.intensity);
      }
      // It moves.
      expect(high - low).toBeGreaterThan(0.05);
    }
    expect(flickerOf('none', 'lamp', 1234)).toBe(STEADY);
    expect(isAnimated('none')).toBe(false);
    expect(isAnimated('torch')).toBe(true);
  });

  it("is Atlas's own pulse, magic and smoulder", () => {
    expect(flickerOf('pulse', 'x', 500).intensity).toBeCloseTo(1.15, 10);
    expect(flickerOf('pulse', 'x', 1500).intensity).toBeCloseTo(0.85, 10);
    expect(flickerOf('magic', 'x', 0).intensity).toBeCloseTo(1, 10);
    const smoulder = flickerOf('smoulder', 'x', 12_345);
    expect(Math.abs(smoulder.intensity - 1)).toBeLessThanOrEqual(0.09);
    expect(flickerOf('smoulder', 'x', 12_345)).toEqual(smoulder);
    expect(flickerOf('smoulder', 'y', 12_345)).not.toEqual(smoulder);
  });
});
