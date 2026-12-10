// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's vision/visibility.ts is not copied: it is the lighting's sweep.
// The functions below are lifted from it unchanged; its types are named here as `any` (or the shape the lifted code reads).
/** Atlas: a map's size. */
export type MapBounds = any;
type Point = { x: number; y: number };
type Polygon = Point[];

/** Even-odd point-in-polygon test. */
export function pointInPolygon(point: Point, polygon: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}
