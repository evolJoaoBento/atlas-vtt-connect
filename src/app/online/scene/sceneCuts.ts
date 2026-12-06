/**
 * Where walls cut the GM's kept areas, as a page without walls is told it (`PlayerScene.cuts`). Atlas Online's players get
 * an area's body already cut by the GM's walls and laid under their lighting, so only what they see of it shows; the wire
 * carries no walls. Tabletop's board has the walls, and tells (`api.measureCuts`) the outline each cut area was left with,
 * by the area's id in Atlas's measures: its rings as flat `x, y` numbers. A page draws it under its fog in the area's
 * place, so nothing of a cut shows where the player sees nothing, and the area's own outline is not drawn above the fog.
 *
 * Only an area a player is sent has an entry (never a hidden one, one on a token they are not sent, a ruler, or one that
 * passes walls). Read closed, as the rest of the scene: a malformed entry is left out and the scene beside it still
 * reads. Shared with the web page, so this file imports nothing.
 */

export const MAX_CUT_RINGS = 16;
export const MAX_CUT_POINTS = 600;
export const MAX_CUT_NUMBERS = 8_000;
const MAX_ID = 128;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** By the area's id in Atlas's measures: each ring flat, `x, y` pairs, three points at least; no ring: the walls leave nothing of it. */
export type PlayerCuts = Record<string, number[][]>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e7;

function readRings(value: unknown): number[][] | null {
  if (!Array.isArray(value) || value.length > MAX_CUT_RINGS) return null;
  let points = 0;
  const rings: number[][] = [];
  for (const ring of value) {
    if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 !== 0 || !ring.every(finite)) return null;
    points += ring.length / 2;
    if (points > MAX_CUT_POINTS) return null;
    rings.push([...ring]);
  }
  return rings;
}

/** The cuts `value` holds; null for none and for anything that is no record. A malformed area's entry is left out. */
export function readCuts(value: unknown): PlayerCuts | null {
  if (!isRecord(value)) return null;
  const cuts: PlayerCuts = {};
  let numbers = 0;
  for (const [id, entry] of Object.entries(value)) {
    if (id.length === 0 || id.length > MAX_ID || FORBIDDEN.has(id)) continue;
    const rings = readRings(entry);
    if (!rings) continue;
    const size = rings.reduce((sum, ring) => sum + ring.length, 0);
    if (numbers + size > MAX_CUT_NUMBERS) continue;
    numbers += size;
    cuts[id] = rings;
  }
  return Object.keys(cuts).length > 0 ? cuts : null;
}

/** What Tabletop gives for a map: the cuts by area id (`readCuts` reads them). */
export type GivenCuts = Record<string, unknown>;

/**
 * The cuts this scene's players may be told: Tabletop's, read closed, for the areas `measures` sends them that walls stop
 * (an area that passes walls and a ruler are cut by none).
 */
export function cutsFor(given: GivenCuts | null | undefined, measures: Readonly<Record<string, { shape: string; walls?: false }>>): PlayerCuts | null {
  if (!given) return null;
  const read = readCuts(given);
  if (!read) return null;
  const cuts: PlayerCuts = {};
  for (const [id, rings] of Object.entries(read)) {
    const measure = Object.hasOwn(measures, id) ? measures[id] : undefined;
    if (measure && measure.shape !== 'ruler' && measure.walls !== false) cuts[id] = rings;
  }
  return Object.keys(cuts).length > 0 ? cuts : null;
}
