/**
 * What the 2D page's picture of a kept area's light is worked from, as plain numbers (`layers/areaLightsLayer.ts` draws it, `areaLightsPainter.ts`
 * has the same arithmetic in GLSL). Atlas's own engine lights a map in HDR against its ambient and its walls and tonemaps the sum (its
 * `lightMapShader`, `compositeShader`); the page has no walls and no ambient, so this keeps what carries over: the fade from the bright to the
 * dim radius (`lightFade`, Atlas's own curve, from `atlas-shared`), a dim floor at the share of the bright one that Atlas's levels give
 * (`LIGHT_LEVELS`), the colour mixed towards white (`TINT_TO_WHITE`), the beam's soft sides and inner angle, the flicker (`lightFlicker.ts`'s
 * walks, simplified for the walks), and a magical darkness's soft rim (`DARKNESS`). Pure.
 */
import { lightingConstants } from '../../../../packages/atlas-shared/src/index';
import type { AreaLightAnimation, PlayerAreaLight } from '../scene/sceneAreaLights';

const { LIGHT_LEVELS, TINT_TO_WHITE, BEAM_EDGE, LIGHT_FADE_MIN, DARKNESS } = lightingConstants;

/** How far a light's glow lerps the map towards its colour at full level: a full-bright map has no ambient to add to, so a light tints it. */
export const GLOW_STRENGTH = 0.32;
/** How dark a magical darkness lays the map under it (the fog above it, Atlas's own darkness, hides what players do not perceive there at all). */
export const DARKNESS_STRENGTH = 0.8;
/** The dim floor as a share of the bright level (Atlas's 0.4 / 1.25). */
export const DIM_SHARE = LIGHT_LEVELS.dim / LIGHT_LEVELS.bright;
/** Where, past the bright radius and as a share of the dim one, the level falls to the dim floor. */
export const KNEE = 0.15;

const smooth = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / Math.max(edge1 - edge0, 1e-6)));
  return t * t * (3 - 2 * t);
};

/** A light's colour mixed towards white as Atlas's engine does (`tintedLinear`, here in sRGB: the page composes in it), 0 to 1 per channel. */
export function tintOf(color: string): [number, number, number] {
  const value = Number.parseInt(color.slice(1), 16);
  const mix = (channel: number): number => 1 + (channel / 255 - 1) * TINT_TO_WHITE;
  return [mix((value >> 16) & 0xff), mix((value >> 8) & 0xff), mix(value & 0xff)];
}

/** How a light deviates from its settings at one moment (Atlas's `FlickerSample`): its intensity, and the bright radius's scale. */
export interface Flicker { intensity: number; radiusScale: number }
export const STEADY: Flicker = { intensity: 1, radiusScale: 1 };

/** A light's own point in a slow swell, seconds: the same for its id every time (Atlas's `phaseOf`). */
function phaseOf(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return ((hash >>> 0) % 7000) / 1000;
}

/**
 * The flicker of `animation` at `ms`. Pulse, magic and smoulder are Atlas's own (`LightFlicker`); a torch's and a candle's are two sines of
 * odd periods kept to the ranges Atlas's random walks keep (intensity 0.85 to 1.1 and 0.8 to 1.05, radius 0.97 to 1.03 and 0.98 to 1.02),
 * phased by the light's id: Atlas's walks are random, so no picture of them could be the same.
 */
export function flickerOf(animation: AreaLightAnimation, id: string, ms: number): Flicker {
  const phase = phaseOf(id);
  const t = ms / 1000 + phase;
  switch (animation) {
    case 'pulse': return { intensity: 1 + 0.15 * Math.sin((ms * 2 * Math.PI) / 2000), radiusScale: 1 };
    case 'magic': return { intensity: 1 + 0.1 * Math.sin(ms / 700) + 0.05 * Math.sin(ms / 230), radiusScale: 0.96 + 0.08 * (0.5 + 0.5 * Math.sin(t * 1.3)) };
    case 'smoulder': {
      const swell = 0.65 * Math.sin((2 * Math.PI * t) / 7) + 0.35 * Math.sin((2 * Math.PI * t) / 3.1 + 1.7);
      return { intensity: 1 + 0.09 * swell, radiusScale: 1 + 0.03 * swell };
    }
    case 'torch':
    case 'candle': {
      const [lo, hi, rlo, rhi] = animation === 'torch' ? [0.85, 1.1, 0.97, 1.03] : [0.8, 1.05, 0.98, 1.02];
      const walk = 0.5 + 0.5 * (0.5 * Math.sin(t * 11.3) + 0.3 * Math.sin(t * 17.9 + 1.1) + 0.2 * Math.sin(t * 29.7 + 2.3));
      const wide = 0.5 + 0.5 * (0.6 * Math.sin(t * 7.1 + 0.4) + 0.4 * Math.sin(t * 13.3 + 1.9));
      return { intensity: lo + walk * (hi - lo), radiusScale: rlo + wide * (rhi - rlo) };
    }
    default: return STEADY;
  }
}

/** Whether `animation` moves. */
export const isAnimated = (animation: AreaLightAnimation): boolean => animation !== 'none';

/** Atlas's fade (`fadeOf`, `FADE_GLSL`) of a light from its bright to its dim radius: 1 to where it begins, 0 from the dim radius on. */
export function fade(bright: number, dim: number, distance: number): number {
  return lightingConstants.lightFade(bright, dim, distance);
}

/**
 * How much of a light reaches `distance` from its source (or its outline, for an area): 1 in the bright radius, the dim floor beyond it
 * (a soft knee between), and all of it faded out to the dim radius.
 */
export function lightLevel(bright: number, dim: number, distance: number): number {
  const level = 1 + (DIM_SHARE - 1) * smooth(bright, bright + KNEE * dim, distance);
  return level * fade(bright, dim, distance);
}

/** The opacity a light lays its colour at `distance` away, with `intensity`. */
export function lightAlpha(bright: number, dim: number, distance: number, intensity: number): number {
  return Math.min(0.6, Math.max(0, GLOW_STRENGTH * intensity * lightLevel(bright, dim, distance)));
}

/** The rim a darkness's edge fades over, world pixels (Atlas's `DARKNESS`). */
export const darknessRim = (dim: number): number => Math.min(DARKNESS.rim, DARKNESS.rimShare * dim);

/** How dark a darkness of radius `dim` lays the map `distance` from its middle: all in the radius, fading over the rim, none beyond. */
export function darknessAlpha(dim: number, distance: number): number {
  return DARKNESS_STRENGTH * smooth(0, 1, (dim - distance) / Math.max(darknessRim(dim), 1e-3));
}

/**
 * The share of a beam a point is in: `offAxis` radians from where it faces, `distance` from the light. A beam fades over its soft side
 * (the width `softEdge`, no more than `BEAM_EDGE` of its half-width there, Atlas's `beamEdge`), or, with an inner angle, from the inner
 * half-angle out to the side (`innerShare`, Atlas's own).
 */
export function beamShare(offAxis: number, distance: number, angle: number, inner: number | undefined, dim: number): number {
  const half = angle / 2;
  const off = Math.abs(offAxis);
  if (off >= half) return 0;
  if (inner !== undefined) {
    const innerHalf = inner / 2;
    return off <= innerHalf ? 1 : lightingConstants.fadeOf((half - off) / Math.max(half - innerHalf, 1e-6));
  }
  const edge = Math.min(LIGHT_FADE_MIN * dim, Math.max(1, BEAM_EDGE * distance * Math.sin(Math.min(half, Math.PI - half))));
  return smooth(0, 1, (distance * Math.sin(half - off)) / Math.max(edge, 1e-3));
}

/** The shortest distance from (x, y) to the outline of `flat` (x, y pairs), 0 inside it. */
export function outlineDistance(x: number, y: number, flat: readonly number[]): number {
  const n = flat.length / 2;
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = flat[j * 2]!, ay = flat[j * 2 + 1]!, bx = flat[i * 2]!, by = flat[i * 2 + 1]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const dx = bx - ax, dy = by - ay;
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return inside ? 0 : best;
}

/** The box a light reaches (its dim radius round its source, or round its outline), as `{ x, y, width, height }`. */
export function lightBounds(light: Pick<PlayerAreaLight, 'x' | 'y' | 'dim' | 'area'>): { x: number; y: number; width: number; height: number } {
  let x0 = light.x, y0 = light.y, x1 = light.x, y1 = light.y;
  if (light.area) {
    x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
    for (let at = 0; at + 1 < light.area.length; at += 2) {
      x0 = Math.min(x0, light.area[at]!);
      x1 = Math.max(x1, light.area[at]!);
      y0 = Math.min(y0, light.area[at + 1]!);
      y1 = Math.max(y1, light.area[at + 1]!);
    }
  }
  return { x: x0 - light.dim, y: y0 - light.dim, width: x1 - x0 + 2 * light.dim, height: y1 - y0 + 2 * light.dim };
}
