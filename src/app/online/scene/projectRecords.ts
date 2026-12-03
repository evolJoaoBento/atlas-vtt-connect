/**
 * Fog operations, texts and drawings as players receive them. Every object is
 * built field by field from the GM record, never spread, so a field this file
 * does not name never leaves the GM's machine.
 */
import type { DrawingStroke, FogOperation, TextElement } from '@atlas-vtt/api-types';
import { finiteOr, finiteOrNull, oneOf, positiveOr, positiveOrNull, textOr, textOrNull, unitOr } from './coerce';
import type { Shows } from './FogCoverage';
import { DEFAULT_FONT_SIZE, drawingBounds, textBounds } from './objectBounds';
import {
  PLAYER_DRAWING_TYPES, PLAYER_TEXT_ALIGNS, type PlayerDrawing, type PlayerFogOp, type PlayerText, type ScenePoint,
} from './sceneTypes';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import { pieceHeights } from './wallPieces';
import { isSceneId } from './sceneValidation';
import { finitePoints, wirePoints } from './simplifyPoints';
import { annotationOrder } from '../../../../packages/atlas-shared/src/index';

/**
 * Projections by GM record. Immer keeps unchanged records, so their projections
 * are reused and their points are not simplified again on every change.
 */
export interface ProjectionMemo {
  fog: WeakMap<FogOperation, PlayerFogOp | null>;
  drawings: WeakMap<DrawingStroke, PlayerDrawing | null>;
}

export function createProjectionMemo(): ProjectionMemo {
  return { fog: new WeakMap(), drawings: new WeakMap() };
}

function memoized<K extends object, V>(memo: WeakMap<K, V>, key: K, project: (key: K) => V): V {
  if (memo.has(key)) return memo.get(key) as V;
  const value = project(key);
  memo.set(key, value);
  return value;
}

/** Up to `SCENE_LIMITS.records` records with safe ids, each projected; `null` drops a record. */
export function projectRecord<G, P>(records: Readonly<Record<string, G>> | undefined, project: (record: G, id: string) => P | null): Record<string, P> {
  const result: Record<string, P> = {};
  let count = 0;
  for (const [id, record] of Object.entries(records ?? {})) {
    if (count >= SCENE_LIMITS.records) break;
    if (!isSceneId(id) || typeof record !== 'object' || record === null) continue;
    const projected = project(record, id);
    if (projected === null) continue;
    result[id] = projected;
    count++;
  }
  return result;
}

/**
 * A rectangle's extent on one axis as `[start, length]` inside the validator's ranges. The
 * edges are clamped, not the length, so the area only loses what lies beyond the coordinate
 * range; a span longer than the range keeps its start. NaN when a value is missing.
 */
function clampedSpan(start: unknown, length: unknown, offset: number): [number, number] {
  const from = finiteOrNull(start);
  const size = finiteOrNull(length);
  if (from === null || size === null) return [Number.NaN, Number.NaN];
  const a = from + offset;
  const b = a + size;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [Number.NaN, Number.NaN];
  const max = SCENE_RANGES.coordinate[1];
  const left = finiteOr(Math.min(a, b), 0, SCENE_RANGES.coordinate);
  const right = finiteOr(Math.max(a, b), 0, SCENE_RANGES.coordinate);
  return [left, Math.min(right - left, max)];
}

/** A fog operation with its drag offset applied; null when it has nothing to draw. */
export function projectFogOp(op: FogOperation): PlayerFogOp | null {
  const dx = finiteOr(op.offsetX, 0);
  const dy = finiteOr(op.offsetY, 0);
  // Truthy erases, as on the GM canvas and in `FogCoverage`.
  const erase = Boolean(op.isErasing);
  const order = finiteOr(op.timestamp, 0);
  switch (op.type) {
    case 'rectangle': {
      const [left, width] = clampedSpan(op.x, op.width, dx);
      const [top, height] = clampedSpan(op.y, op.height, dy);
      return Number.isNaN(left + width + top + height) ? null : { type: 'rectangle', erase, order, x: left, y: top, width, height };
    }
    case 'brush': {
      const points = wirePoints(op.points, dx, dy);
      return points.length > 0 ? { type: 'brush', erase, order, radius: positiveOr(op.brushRadius, 1, SCENE_RANGES.stroke), points } : null;
    }
    case 'lasso': {
      const points = wirePoints(op.points, dx, dy);
      return points.length >= 3 ? { type: 'lasso', erase, order, points } : null;
    }
    default:
      return null;
  }
}

export function projectFog(fog: Readonly<Record<string, FogOperation>> | undefined, memo: ProjectionMemo): Record<string, PlayerFogOp> {
  return projectRecord(fog, (op) => memoized(memo.fog, op, projectFogOp));
}

/**
 * A lasso whose every point reads, yet projects to nothing: a lasso Atlas's own stroke would not close
 * (under three points, or a sliver within the 1 px simplification of a line). It covers no area on the GM's canvas
 * either, so it hides nothing; a stray click must not blank every player's scene.
 */
function coversNothing(op: FogOperation): boolean {
  if (op.type !== 'lasso') return false;
  const points: unknown = op.points;
  return Array.isArray(points) && points.length > 0 && finitePoints(points).length === points.length;
}

/**
 * Whether the fog players would get covers less than the GM's: more operations than `SCENE_LIMITS.records`
 * (`extra` counts the darkness drawn with them), or one that covers but is not sent as it is: its id is refused,
 * it projects to nothing (an unknown type, points that do not read; not a lasso that covers nothing, `coversNothing`),
 * or its brush is wider than the wire allows. What such fog hides cannot be proven hidden, so live play sends a clear
 * and a player-safe share is refused.
 */
export function fogTruncated(fog: Readonly<Record<string, FogOperation>> | undefined, memo: ProjectionMemo, extra = 0): boolean {
  const entries = Object.entries(fog ?? {});
  if (entries.length + extra > SCENE_LIMITS.records) return true;
  return entries.some(([id, op]) => {
    if (typeof op !== 'object' || op === null || Boolean(op.isErasing)) return false;
    if (!isSceneId(id)) return true;
    if (memoized(memo.fog, op, projectFogOp) === null) return !coversNothing(op);
    return op.type === 'brush' && finiteOr(op.brushRadius, 0) > SCENE_RANGES.stroke[1];
  });
}

/**
 * A text players may see: only when `visible` shows every part of it, as the GM draws it and as players would
 * (the wire's clamped size can be larger); null otherwise or without a position.
 */
export function projectText(text: TextElement, visible: Shows): PlayerText | null {
  const x = finiteOrNull(text.x, SCENE_RANGES.coordinate);
  const y = finiteOrNull(text.y, SCENE_RANGES.coordinate);
  if (x === null || y === null || !visible.shows(textBounds(text))) return null;
  const sent = textOnWire(text, x, y);
  return visible.shows(textBounds(sent as unknown as TextElement)) ? sent : null;
}

function textOnWire(text: TextElement, x: number, y: number): PlayerText {
  return {
    x,
    y,
    text: textOr(text.text, '', SCENE_LIMITS.textLength),
    fontSize: positiveOr(text.fontSize, DEFAULT_FONT_SIZE, SCENE_RANGES.fontSize),
    fontFamily: textOr(text.fontFamily, 'sans-serif'),
    color: textOr(text.color, '#000000'),
    backgroundColor: textOrNull(text.backgroundColor),
    padding: Math.max(0, finiteOr(text.padding, 0, SCENE_RANGES.stroke)),
    borderRadius: Math.max(0, finiteOr(text.borderRadius, 0, SCENE_RANGES.stroke)),
    opacity: unitOr(text.opacity, 1),
    width: positiveOrNull(text.width, SCENE_RANGES.textBox),
    height: positiveOrNull(text.height, SCENE_RANGES.textBox),
    align: oneOf(PLAYER_TEXT_ALIGNS, text.align, 'center'),
    bold: text.bold === true,
    italic: text.italic === true,
    rotation: finiteOr(text.rotation, 0),
    scale: positiveOr(text.scale, 1, SCENE_RANGES.textScale),
  };
}

/** Atlas 0.16: a drawing or text the GM hid from players (`hidden: true`, the only value Atlas reads as hidden). Never sent. */
const hiddenFromPlayers = (record: object): boolean => (record as { hidden?: unknown }).hidden === true;

export function projectTexts(texts: Readonly<Record<string, TextElement>> | undefined, visible: Shows): Record<string, PlayerText> {
  return projectRecord(texts, (text) => (hiddenFromPlayers(text) ? null : projectText(text, visible)));
}

/**
 * A drawing Tabletop's board painted on an upright face: its points, unsimplified (each has its height), at most as many
 * as a drawing may send (an even pick, its last kept), with their heights and the face's normal; null for any other, or
 * one whose heights no longer fit its points and cannot be made to (Atlas's own tools changed them), which goes as any drawing
 * does; a piece Atlas's eraser cut from one has its heights worked out again (`wallPieces.ts`).
 */
function wallDrawing(stroke: DrawingStroke): { points: ScenePoint[]; wall: NonNullable<PlayerDrawing['wall']> } | null {
  const raw = (stroke as { tabletop?: unknown }).tabletop;
  if (typeof raw !== 'object' || raw === null) return null;
  const { normal } = raw as { heights?: unknown; normal?: unknown };
  const rawHeights = (raw as { heights?: unknown }).heights;
  const points = finitePoints(stroke.points);
  if (!Array.isArray(stroke.points) || points.length !== stroke.points.length || points.length === 0) return null;
  if (!Array.isArray(rawHeights) || !rawHeights.every((h) => typeof h === 'number' && Number.isFinite(h))) return null;
  let heights: number[] = rawHeights as number[];
  // Heights that no longer fit the points: a piece Atlas's eraser cut from the drawing, put back on its wall (`wallPieces.ts`).
  if (heights.length !== points.length) {
    const piece = (raw as { top?: unknown }).top === true ? null : pieceHeights(points, raw as { normal?: unknown; along?: unknown }, heights);
    if (!piece) return null;
    heights = piece;
  }
  const step = Math.max(1, Math.ceil(points.length / SCENE_LIMITS.points));
  const picked = points.map((_, index) => index).filter((index) => index % step === 0 || index === points.length - 1);
  const tenth = (value: number): number => Math.round(value * 10) / 10;
  const placed = picked.map((index) => ({ x: tenth(points[index]!.x), y: tenth(points[index]!.y) }));
  const lifted = picked.map((index) => tenth(heights[index]!));
  // Flat on a wall's top, at its height: no face.
  if ((raw as { top?: unknown }).top === true) return { points: placed, wall: { heights: lifted, normal: { x: 0, y: 0 }, top: true } };
  const n = normal as { x?: unknown; y?: unknown } | null;
  if (typeof n !== 'object' || n === null || typeof n.x !== 'number' || typeof n.y !== 'number' || !Number.isFinite(n.x) || !Number.isFinite(n.y)) return null;
  const length = Math.hypot(n.x, n.y);
  if (!(length > 1e-6)) return null;
  // Painted on a door's leaf: the door it turns with.
  const door = (raw as { door?: unknown }).door;
  return {
    points: placed,
    wall: { heights: lifted, normal: { x: n.x / length, y: n.y / length }, ...(typeof door === 'string' && door !== '' && door.length <= SCENE_LIMITS.idLength && { door }) },
  };
}

/** A drawing's shape with its points simplified; null without points. Fog is checked by the caller. */
export function projectDrawingShape(stroke: DrawingStroke): PlayerDrawing | null {
  const onWall = wallDrawing(stroke);
  const points = onWall ? onWall.points : wirePoints(stroke.points);
  if (points.length === 0) return null;
  const type = oneOf(PLAYER_DRAWING_TYPES, stroke.type, 'pen');
  // Atlas 0.16: a closed drawing (it ends where it began) may be filled, with holes; its line may be none (width 0).
  const record = stroke as DrawingStroke & { fill?: unknown; holes?: unknown; rotation?: unknown };
  const [first] = points;
  const last = points[points.length - 1];
  const closed = type !== 'icon' && points.length >= 4 && first !== undefined && last !== undefined && first.x === last.x && first.y === last.y;
  const fill = closed && (record.fill === 'solid' || record.fill === 'soft') ? record.fill : undefined;
  const holes = fill && Array.isArray(record.holes) ? record.holes.slice(0, SCENE_LIMITS.holes).map((ring) => wirePoints(Array.isArray(ring) ? ring : [])).filter((ring) => ring.length >= 3) : [];
  const rotation = type === 'icon' ? finiteOr(record.rotation, 0) : 0;
  const { dash, ends } = stroke as { dash?: unknown; ends?: unknown };
  return {
    type,
    order: finiteOr(stroke.timestamp, 0),
    points,
    color: textOr(stroke.color, '#000000'),
    width: fill && stroke.width === 0 ? 0 : positiveOr(stroke.width, 1, SCENE_RANGES.stroke),
    opacity: unitOr(stroke.opacity, 1),
    icon: type === 'icon' ? textOrNull(stroke.icon) : null,
    ...(fill ? { fill } : {}),
    ...(holes.length > 0 ? { holes } : {}),
    ...(rotation !== 0 ? { rotation: ((rotation % 360) + 360) % 360 } : {}),
    ...((stroke as { layer?: unknown }).layer === 'map' ? { layer: 'map' as const } : {}),
    ...(type !== 'icon' && (dash === 'dashed' || dash === 'dotted') ? { dash } : {}),
    ...(!closed && type !== 'icon' && (ends === 'end' || ends === 'both') ? { ends } : {}),
    ...(onWall ? { wall: onWall.wall } : {}),
  };
}

export function projectDrawings(
  drawings: Readonly<Record<string, DrawingStroke>> | undefined,
  visible: Shows,
  memo: ProjectionMemo,
): Record<string, PlayerDrawing> {
  // The drawing as players draw it (its simplified points, its clamped width) must be shown whole; a fill is sent while
  // any part of it is shown (leaving it out would show what it covers).
  return projectRecord(drawings, (stroke) => {
    if (hiddenFromPlayers(stroke)) return null;
    const drawing = memoized(memo.drawings, stroke, projectDrawingShape);
    if (!drawing) return null;
    const bounds = drawingBounds(drawing);
    const shown = drawing.fill ? (visible.showsSome ?? visible.shows)(bounds) : visible.shows(bounds);
    if (!shown) return null;
    // Atlas 0.16 stacks drawings by `order` first (0 for one made before there was one), then by the time drawn.
    const stack = annotationOrder(stroke);
    return stack !== 0 ? { ...drawing, stack } : drawing;
  });
}
