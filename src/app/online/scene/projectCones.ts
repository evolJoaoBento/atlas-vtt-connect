/**
 * What players' 3D board is told of the cones of their sight (`BoardExtras.cones`): the areas of the sight Atlas's own reader answers with (`cones`,
 * asked with `withCones`), cut to the limits. Nothing is read here but what the reader says is seen: never the areas of a token the players do not
 * control, a point of view, or anything past the sight. A board draws the darkness as flat rectangles, so it needs these to fade a cone's sides the
 * way the GM's board does (`coneMask`); without them (an older Connect, or a limit passed) the cone keeps its hard edge.
 */
import { BOARD_CONE_LIMITS, type BoardConeRegion, type BoardCones } from './boardTypes';

type Raw = Record<string, unknown>;

const isObj = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPoint = (value: unknown): value is { x: number; y: number } => isObj(value) && finite(value.x) && finite(value.y);
/** To a tenth of a map pixel: a cone's edge is cell-sized, and the text stays small. */
const tenth = (value: number): number => Math.round(value * 10) / 10;
const angle4 = (value: number): number => Math.round(value * 1e4) / 1e4;

function regionOf(raw: unknown): BoardConeRegion | null {
  if (!isObj(raw) || !isPoint(raw.origin) || !finite(raw.radius) || !(raw.radius > 0) || !Array.isArray(raw.polygon) || !raw.polygon.every(isPoint)) return null;
  const polygon: Array<{ x: number; y: number }> = [];
  for (const point of raw.polygon as Array<{ x: number; y: number }>) {
    const next = { x: tenth(point.x), y: tenth(point.y) };
    const last = polygon[polygon.length - 1];
    if (!last || last.x !== next.x || last.y !== next.y) polygon.push(next);
  }
  if (polygon.length > 1 && polygon[0]!.x === polygon[polygon.length - 1]!.x && polygon[0]!.y === polygon[polygon.length - 1]!.y) polygon.pop();
  if (polygon.length < 3) return null;
  const far = BOARD_CONE_LIMITS.coordinate;
  if (polygon.length > BOARD_CONE_LIMITS.corners || [raw.origin.x, raw.origin.y, raw.radius, ...polygon.flatMap((p) => [p.x, p.y])].some((n) => Math.abs(n) >= far)) return null;
  const cone = raw.cone;
  const record: BoardConeRegion = { origin: { x: tenth(raw.origin.x), y: tenth(raw.origin.y) }, radius: tenth(raw.radius), polygon };
  if (cone === undefined) return record;
  if (!isObj(cone) || !finite(cone.facing) || !finite(cone.angle) || !finite(cone.apex) || !(cone.angle > 0) || !(cone.angle < Math.PI) || cone.apex < 0 || cone.apex >= far) return null;
  return { ...record, cone: { facing: angle4(cone.facing), angle: angle4(cone.angle), apex: tenth(cone.apex) } };
}

/**
 * The reader's `cones` as the wire carries them; null for none. All or nothing: an area left out could hold a cell that a cone's fade then
 * darkens although a sense seeing all round shows it whole, so a sight past a limit (or with an area that does not read) sends no cones, and the edge stays hard.
 */
export function projectCones(value: unknown): BoardCones | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > BOARD_CONE_LIMITS.regions) return null;
  const regions: BoardConeRegion[] = [];
  for (const raw of value) {
    const region = regionOf(raw);
    if (!region) return null;
    regions.push(region);
  }
  const cones = regions.filter((region) => region.cone !== undefined).length;
  if (cones === 0 || cones > BOARD_CONE_LIMITS.cones) return null;
  const whole: BoardCones = { regions };
  return JSON.stringify(whole).length <= BOARD_CONE_LIMITS.bytes ? whole : null;
}
