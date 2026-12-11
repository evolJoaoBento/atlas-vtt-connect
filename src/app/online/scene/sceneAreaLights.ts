/**
 * The lights the GM's kept areas give (Atlas 0.19's "Gives light": a light with ranges, a colour and a flicker; a magical darkness on a
 * circle), as a page without lighting is told them (`PlayerScene.areaLights`). Atlas's own darkness (`lighting.playerVisibility`, which counts
 * `measureLights`) already hides what the area's light does not reach and shows what it does; this is only the picture of the light itself,
 * which the 2D page lays under its fog (`view/layers/areaLightsLayer.ts`). Tabletop's board works the lights out (`BoardLook.areaLights`,
 * the same records the 3D board gets); the projection tells them in world pixels, for a lit scene, only where players see the light's place
 * (the fog above them hides the rest), and the page reads them closed. Shared with the web page, so this file imports nothing.
 */

export const MAX_AREA_LIGHTS = 32;
/** The corners a square's or a line's outline may have on the wire; an outline with more is told as the box round it. */
export const MAX_AREA_LIGHT_CORNERS = 12;
/** The points one light's reach may have on the wire (as the cuts': `MAX_CUT_POINTS`); more is read as none, the light being drawn whole. */
export const MAX_REACH_POINTS = 600;
/** The rings a square's or a line's reach may have on the wire (their points count together against `MAX_REACH_POINTS`). */
export const MAX_REACH_RINGS = 32;
const MAX_ID = 128;
/** The largest range, world pixels: a map's whole side is a few thousand. */
const MAX_RANGE = 100_000;
const HEX = /^#[0-9a-f]{6}$/i;

/** The animations a light on the wire may have; any other is read as steady. */
export const AREA_LIGHT_ANIMATIONS = ['none', 'torch', 'candle', 'pulse', 'magic', 'smoulder'] as const;
export type AreaLightAnimation = typeof AREA_LIGHT_ANIMATIONS[number];

/** One light, in world pixels and degrees. A darkness has `bright` 0 and its radius in `dim`. */
export interface PlayerAreaLight {
  id: string;
  x: number;
  y: number;
  /** The way a beam faces, degrees, as a placed light's `rotation`. */
  rotation: number;
  bright: number;
  dim: number;
  /** `#rrggbb`. */
  color: string;
  intensity: number;
  animation: AreaLightAnimation;
  darkness?: true;
  /** A beam's opening, degrees; absent for a light all around. */
  angle?: number;
  /** The width of a beam's full brightness, degrees (below `angle`). */
  innerAngle?: number;
  /** The outline a square's or a line's light glows from: flat `x, y`, three corners at least. */
  area?: number[];
  /** Where the light reaches past the walls that block it: flat `x, y` (a star-shaped outline round the light's own place), three corners at least; absent for a light drawn whole. */
  reach?: number[];
  /**
   * Where a square's or a line's light reaches past the walls that block it (Tabletop unions the area with what Atlas's rule traces from its
   * outline): rings of flat `x, y`, read even-odd (a hole is a ring too); absent for a light drawn whole.
   */
  reachRings?: number[][];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e7;
const round2 = (value: number): number => Math.round(value * 100) / 100;

function readCorners(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length < 6 || value.length > MAX_AREA_LIGHT_CORNERS * 2 || value.length % 2 !== 0 || !value.every(finite)) return undefined;
  return [...value];
}

function readReach(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length < 6 || value.length > MAX_REACH_POINTS * 2 || value.length % 2 !== 0 || !value.every(finite)) return undefined;
  return [...value];
}

function readRings(value: unknown): number[][] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_REACH_RINGS) return undefined;
  let total = 0;
  for (const ring of value) {
    if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 !== 0 || !ring.every(finite)) return undefined;
    total += ring.length / 2;
  }
  return total <= MAX_REACH_POINTS ? value.map((ring: number[]) => [...ring]) : undefined;
}

/** One light as the wire holds it; null for anything malformed (the others still read). */
function readLight(value: unknown): PlayerAreaLight | null {
  if (!isRecord(value)) return null;
  const { id, x, y, rotation, bright, dim, color, intensity, animation } = value;
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID || !finite(x) || !finite(y) || !finite(rotation)) return null;
  if (!finite(bright) || !finite(dim) || bright < 0 || dim <= 0 || bright > dim || dim > MAX_RANGE) return null;
  if (typeof color !== 'string' || !HEX.test(color) || !finite(intensity) || intensity < 0 || intensity > 10) return null;
  const light: PlayerAreaLight = {
    id, x, y, rotation, bright, dim, color: color.toLowerCase(), intensity,
    animation: typeof animation === 'string' && (AREA_LIGHT_ANIMATIONS as readonly string[]).includes(animation) ? animation as AreaLightAnimation : 'none',
  };
  const reach = readReach(value.reach);
  if (reach) light.reach = reach;
  if (value.darkness === true) {
    light.darkness = true;
    return light;
  }
  const area = readCorners(value.area);
  if (area) {
    light.area = area;
    const rings = readRings(value.reachRings);
    if (rings) light.reachRings = rings;
    return light;
  }
  if (finite(value.angle) && value.angle > 0 && value.angle < 360) {
    light.angle = value.angle;
    if (finite(value.innerAngle) && value.innerAngle >= 0 && value.innerAngle < value.angle) light.innerAngle = value.innerAngle;
  }
  return light;
}

/** The lights `value` holds, at most `MAX_AREA_LIGHTS`; null for none and for anything that is no list. A malformed light is left out. */
export function readAreaLights(value: unknown): PlayerAreaLight[] | null {
  if (!Array.isArray(value)) return null;
  const lights: PlayerAreaLight[] = [];
  for (const raw of value) {
    if (lights.length >= MAX_AREA_LIGHTS) break;
    const light = readLight(raw);
    if (light) lights.push(light);
  }
  return lights.length > 0 ? lights : null;
}

/** What Tabletop gives for a map (`BoardLook.areaLights`): lights in game units, as Atlas's `measureLights` makes them. */
export type GivenAreaLights = ReadonlyArray<unknown>;

/** What turns game units into world pixels (Atlas's `UnitScale`). */
export interface LightScale { unitDistance: number; cellSize: number }

/** An outline as at most `MAX_AREA_LIGHT_CORNERS` corners: itself, or the box round it. */
function outlineOf(area: unknown): number[] | undefined {
  if (!Array.isArray(area)) return undefined;
  const flat = area.flatMap((corner) => (isRecord(corner) && finite(corner.x) && finite(corner.y) ? [corner.x, corner.y] : []));
  if (flat.length < 6 || flat.length !== area.length * 2) return undefined;
  if (flat.length <= MAX_AREA_LIGHT_CORNERS * 2) return flat;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let at = 0; at < flat.length; at += 2) {
    x0 = Math.min(x0, flat[at]!);
    x1 = Math.max(x1, flat[at]!);
    y0 = Math.min(y0, flat[at + 1]!);
    y1 = Math.max(y1, flat[at + 1]!);
  }
  return [x0, y0, x1, y0, x1, y1, x0, y1];
}

/**
 * The lights this scene's players may be told: the given ones of a lit scene (`lit`), standing where players see (`shows`), in world pixels, as
 * many as the wire takes. A darkness is told by its radius alone. Null for none.
 */
export function areaLightsFor(given: GivenAreaLights | null | undefined, lit: boolean, scale: LightScale, shows: (x: number, y: number) => boolean): PlayerAreaLight[] | null {
  if (!given || !lit || !(scale.unitDistance > 0) || !(scale.cellSize > 0)) return null;
  const world = (units: number): number => (units / scale.unitDistance) * scale.cellSize;
  const told: unknown[] = [];
  for (const raw of given) {
    if (told.length >= MAX_AREA_LIGHTS) break;
    if (!isRecord(raw) || !isRecord(raw.emission) || typeof raw.id !== 'string' || !finite(raw.x) || !finite(raw.y) || !shows(raw.x, raw.y)) continue;
    const e = raw.emission;
    if (!finite(e.dim) || !finite(e.bright) || typeof e.color !== 'string') continue;
    const dark = e.darkness === true;
    const dim = world(Math.max(0, e.dim));
    const entry: Record<string, unknown> = {
      id: raw.id, x: round2(raw.x), y: round2(raw.y), rotation: finite(raw.rotation) ? raw.rotation : 0,
      bright: dark ? 0 : Math.min(dim, round2(world(Math.max(0, e.bright)))), dim: round2(dim), color: e.color,
      intensity: finite(e.intensity) ? Math.max(0, e.intensity) : 1, animation: dark ? 'none' : e.animation,
    };
    // A light an outline gives shines from its whole area, not one place: a reach from its middle would hide light that is there.
    const reach = readReach(raw.reach);
    if (reach && !(!dark && outlineOf(raw.area))) entry.reach = reach.map(round2);
    if (dark) entry.darkness = true;
    else {
      const area = outlineOf(raw.area);
      if (area) {
        entry.area = area.map(round2);
        // Its reach is told by Tabletop as rings round the whole area (`reachRings`), the outline's own reach.
        const rings = readRings(raw.reachRings);
        if (rings) entry.reachRings = rings.map((ring) => ring.map(round2));
      }
      else if (finite(e.angle) && e.angle > 0 && e.angle < 360) {
        entry.angle = e.angle;
        if (finite(e.innerAngle)) entry.innerAngle = e.innerAngle;
      }
    }
    told.push(entry);
  }
  // Read as the page reads them: what it would refuse is not sent.
  return readAreaLights(told);
}
