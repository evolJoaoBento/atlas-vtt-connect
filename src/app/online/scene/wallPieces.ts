/**
 * Pieces of a wall's drawing that Atlas's own eraser cut. Atlas's 2D eraser keeps every field of a record, so each piece
 * carries the original's whole `tabletop` field (the heights of the original's points, the face's normal, and `along`, each
 * point's place along the face) beside points of its own, and the heights no longer fit them. Tabletop reads such a piece
 * back onto its wall (`drawSurface.ts` there: `repairedHeights`, `readDrawExtra`); this is the same rule, so a player's
 * board is sent the piece with its true heights and stands it on the wall, as the GM's board does. Keep the two alike.
 */
import type { ScenePoint } from './sceneTypes';

/** How far (map pixels) a cut point may lie from the original's line, along the face, and still be on it. */
const MATCH = 1e-3;
/** How far (map pixels) a piece's points may lie off the face's plane and still be in it. */
const PLANE_SLACK = 1.5;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Where a point lies along a face whose unit normal is `normal`. */
export function alongOf(point: ScenePoint, normal: ScenePoint): number {
  return point.x * normal.y - point.y * normal.x;
}

/**
 * The heights of the `points` of a piece cut from a drawing on a face, from the original's placement: a piece is a run of the
 * original's points, in its order, with a cut point between two of them at each end, so it is a walk along the original's
 * line (from an exact point first, then from between two). Null where no walk fits.
 */
export function repairedHeights(points: readonly ScenePoint[], normal: ScenePoint, along: readonly number[], heights: readonly number[]): number[] | null {
  const n = heights.length;
  const m = points.length;
  if (n < 1 || along.length !== n || m < 1 || n > 4000 || m > 4000) return null;
  const us = points.map((point) => alongOf(point, normal));
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= MATCH;
  const walk = (start: number): number[] | null => {
    let s = Math.floor(start);
    let t = start - s;
    const at = (): number => heights[s]! + t * ((heights[s + 1] ?? heights[s]!) - heights[s]!);
    const out: number[] = [at()];
    for (let j = 1; j < m; j++) {
      const u = us[j]!;
      const a = along[s]!;
      const b = along[s + 1];
      if (b !== undefined && same(u, b)) {
        s += 1;
        t = 0;
      } else if (b !== undefined && !same(a, b) && (u - a) / (b - a) > t + 1e-9 && (u - a) / (b - a) < 1 - 1e-9) {
        t = (u - a) / (b - a);
      } else if (same(u, a + t * ((b ?? a) - a))) {
        out.push(out[j - 1]!);
        continue;
      } else return null;
      out.push(at());
    }
    return out;
  };
  for (let k = 0; k < n; k++) if (same(us[0]!, along[k]!)) { const found = walk(k); if (found) return found; }
  for (let s = 0; s + 1 < n; s++) {
    const a = along[s]!;
    const b = along[s + 1]!;
    if (same(a, b)) continue;
    const t = (us[0]! - a) / (b - a);
    if (t > 1e-9 && t < 1 - 1e-9) { const found = walk(s + t); if (found) return found; }
  }
  return null;
}

/**
 * The heights of a piece's `points` where the extra `raw` is the original's: from the original's placement where it has it,
 * else the mean of the original's heights. Null where the points are not all in the face's plane (the drawing was turned or
 * moved off the face) or there are none.
 */
export function pieceHeights(points: readonly ScenePoint[], raw: { readonly normal?: unknown; readonly along?: unknown }, heights: readonly number[]): number[] | null {
  const normal = raw.normal as { x?: unknown; y?: unknown } | null | undefined;
  if (typeof normal !== 'object' || normal === null || !finite(normal.x) || !finite(normal.y) || heights.length === 0 || points.length === 0) return null;
  const length = Math.hypot(normal.x, normal.y);
  if (!(length > 1e-6)) return null;
  const n = { x: normal.x / length, y: normal.y / length };
  const first = points[0]!;
  if (!points.every((point) => Math.abs((point.x - first.x) * n.x + (point.y - first.y) * n.y) <= PLANE_SLACK)) return null;
  const { along } = raw;
  if (Array.isArray(along) && along.length === heights.length && along.every(finite)) {
    const matched = repairedHeights(points, n, along as number[], heights);
    if (matched) return matched;
  }
  const mean = heights.reduce((sum, h) => sum + h, 0) / heights.length;
  return points.map(() => mean);
}
