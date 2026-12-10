/**
 * The areas of a sight that show the map, where at least one is cut to a vision cone (Atlas's `SightRegion.clippedBy`): what a board needs to
 * fade the cone's sides as Atlas's sight picture does (Tabletop's `coneShade.ts` reads the same from Atlas's sight on the GM's own board).
 * Only what the sight decides leaves the reader: where each area is, how far it reaches, what walls leave of it, and its cone.
 */
import type { Point } from './visionRules';

/** A vision cone as Atlas holds it: the facing and full width in radians, and the radius of the viewer's own space. */
export interface ConeAnswer { readonly facing: number; readonly angle: number; readonly apex: number }

/** One area a sense shows the map in; `cone` is absent for a sense that sees all round. */
export interface ConeRegionAnswer {
  readonly origin: Point;
  readonly radius: number;
  readonly polygon: readonly Point[];
  readonly cone?: ConeAnswer;
}

const isObject = (value: unknown): value is Record<string, unknown> => (typeof value === 'object' || typeof value === 'function') && value !== null;
const field = (target: unknown, name: string): unknown => (isObject(target) ? target[name] : undefined);
const isPoint = (value: unknown): value is Point => isObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

/**
 * The regions of `sight` that show the map (a precise sense of the eyes, `reveals: 'all'` and line of sight), when some is cut to a cone; null for
 * none, for a sight that sees everything, and for one that cannot be read. A region that cannot be read is left out, as the GM's board does.
 */
export function coneRegionsOf(sight: unknown): ConeRegionAnswer[] | null {
  const raw = field(sight, 'regions');
  if (!Array.isArray(raw) || field(sight, 'all') === true) return null;
  const regions: ConeRegionAnswer[] = [];
  let any = false;
  for (const region of raw as unknown[]) {
    const sense = field(region, 'sense');
    const polygon = field(region, 'polygon');
    const origin = field(region, 'origin');
    const radius = field(region, 'radius');
    if (field(sense, 'reveals') !== 'all' || field(sense, 'lineOfSight') !== true || field(sense, 'precise') !== true) continue;
    if (!Array.isArray(polygon) || polygon.length < 3 || !polygon.every(isPoint) || !isPoint(origin) || typeof radius !== 'number' || !(radius > 0) || !Number.isFinite(radius)) continue;
    const clipped = field(region, 'clippedBy');
    const facing = field(clipped, 'facing');
    const angle = field(clipped, 'angle');
    const apex = field(clipped, 'apex');
    const cone = typeof facing === 'number' && typeof angle === 'number' && Number.isFinite(facing) && Number.isFinite(angle) && angle > 0 && angle < Math.PI
      ? { facing, angle, apex: typeof apex === 'number' && Number.isFinite(apex) && apex > 0 ? apex : 0 } : undefined;
    if (cone) any = true;
    regions.push({ origin: { x: origin.x, y: origin.y }, radius, polygon: polygon.map((point) => ({ x: point.x, y: point.y })), ...(cone && { cone }) });
  }
  return any ? regions : null;
}
