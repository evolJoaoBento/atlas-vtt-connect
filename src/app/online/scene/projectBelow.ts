/**
 * What players on Tabletop's 3D board are shown of the levels below the level shown, through its openings (`BoardBelow`):
 * only what Atlas's own player visibility reader answers (`LightingFrame.below`, asked with `withBelow`), and nothing that
 * answer does not allow. A level goes with ground shown in some cell: its cells, its floor (no walls) as far as it
 * touches those cells, and the tokens of it Atlas perceives (`seen`, never one the GM hid). Fails closed: no answer, a
 * level whose answer does not fit, whose floor is not hashed yet or whose text is too long, shows nothing. While the
 * levels below are sent this way, `BoardExtras.layers` no longer carries them (see `belowLooks`).
 */
import { onLevel, type SceneLevels } from '../../../../packages/atlas-shared/src/index';
import { BOARD_BELOW_LIMITS, BOARD_OPENING_LIMITS, packCells, type BoardBelow, type BoardBelowLevel, type BoardBelowToken, type BoardLayerRecord, type BoardOpeningRecord } from './boardTypes';
import type { BelowAnswer, LightingFrame } from './lightingFrame';
import type { AssetIds, BoardLayerLook, BoardLook, BoardShapeLook } from './sceneContracts';
import { isSceneId } from './sceneValidation';

type Raw = Record<string, unknown>;
const isObj = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** What the projection needs of the scene's levels, and Atlas's answer for them. */
export interface BelowContext {
  /** Atlas's levels of the scene, bottom first (their ids, `sees` and `openArt`). */
  levels: readonly unknown[];
  /** The level the snapshot shows. */
  shown: string;
  /** Atlas's `levelSurfaces` record (every level's) and `tokens` record (every level's). */
  surfaces: unknown;
  tokens: unknown;
  /** The reader's answer for the levels below; null where it gave none (the view's lighting could not be read): nothing is shown below. */
  answer: BelowAnswer | null;
}

interface Stack {
  /** The scene's levels from the lowest up to the one shown. */
  ids: string[];
  entries: Raw[];
}

/** The levels from the lowest up to the shown one; null for a scene that has no level below the shown one, or levels that do not read. */
function stackOf(ctx: BelowContext): Stack | null {
  const entries = ctx.levels.filter(isObj);
  if (entries.length !== ctx.levels.length || entries.some((entry) => !isSceneId(entry.id))) return null;
  const at = entries.findIndex((entry) => entry.id === ctx.shown);
  if (at < 1 || at + 1 > BOARD_BELOW_LIMITS.levels) return null;
  const upTo = entries.slice(0, at + 1);
  const ids = upTo.map((entry) => entry.id as string);
  return new Set(ids).size === ids.length ? { ids, entries: upTo } : null;
}

/**
 * The layers of `look` that stand for a level below the shown one: while the reader answers for the view they are not sent in
 * `BoardExtras.layers` (a level's floor, walls and lights are for the cells players are shown, `projectBelow`). A layer of an
 * older Tabletop names no level and stays where it was.
 */
export function belowLooks(ctx: BelowContext, look: BoardLook | null): ReadonlySet<BoardLayerLook> {
  const stack = stackOf(ctx);
  if (!stack) return new Set();
  const below = new Set(stack.ids.slice(0, -1));
  return new Set((look?.layers ?? []).filter((layer) => layer.level !== undefined && below.has(layer.level)));
}

/** Whether a cell the reader shows holds the point. */
function shownAt(cells: { cellSize: number; cols: number; rows: number; shown: Uint8Array }, x: number, y: number): boolean {
  if (!finite(x) || !finite(y) || x < 0 || y < 0) return false;
  const col = Math.floor(x / cells.cellSize);
  const row = Math.floor(y / cells.cellSize);
  return col < cells.cols && row < cells.rows && cells.shown[row * cells.cols + col] === 1;
}

/** Whether a cell shown touches the box. */
function touches(cells: { cellSize: number; cols: number; rows: number; shown: Uint8Array }, box: { x0: number; y0: number; x1: number; y1: number }): boolean {
  const c0 = Math.max(0, Math.floor(box.x0 / cells.cellSize));
  const r0 = Math.max(0, Math.floor(box.y0 / cells.cellSize));
  const c1 = Math.min(cells.cols - 1, Math.floor(box.x1 / cells.cellSize));
  const r1 = Math.min(cells.rows - 1, Math.floor(box.y1 / cells.cellSize));
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) if (cells.shown[row * cells.cols + col] === 1) return true;
  return false;
}

const boxOf = (points: ReadonlyArray<{ x: number; y: number }>): { x0: number; y0: number; x1: number; y1: number } | null => {
  if (points.length === 0 || points.some((p) => !finite(p.x) || !finite(p.y))) return null;
  return { x0: Math.min(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), x1: Math.max(...points.map((p) => p.x)), y1: Math.max(...points.map((p) => p.y)) };
};

const ringPoints = (ring: readonly number[]): Array<{ x: number; y: number }> => {
  const out: Array<{ x: number; y: number }> = [];
  for (let k = 0; k + 1 < ring.length; k += 2) out.push({ x: ring[k]!, y: ring[k + 1]! });
  return out;
};

/** Whether players are shown any corner of the outline, or the middle of its corners (as for a shape of the level shown). */
function shapeShown(shape: BoardShapeLook, cells: Parameters<typeof shownAt>[0]): boolean {
  if (shape.outline.some((corner) => shownAt(cells, corner.x, corner.y))) return true;
  const n = shape.outline.length;
  if (n === 0) return false;
  return shownAt(cells, shape.outline.reduce((sum, corner) => sum + corner.x, 0) / n, shape.outline.reduce((sum, corner) => sum + corner.y, 0) / n);
}

/**
 * The look of a level's floor as far as players are shown it: its picture, and of what stands on it only what touches a cell
 * shown (a light or prop standing in one, a shape or a patch of water with a corner or its middle in one), never a wall.
 */
function floorShown(layer: BoardLayerLook, cells: Parameters<typeof shownAt>[0]): BoardLayerLook {
  const areas = (layer.water?.areas ?? []).filter((area) => {
    const points = ringPoints(Array.isArray(area.polygon) ? area.polygon : []);
    const middle = points.length > 0 ? { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length } : null;
    return points.some((p) => shownAt(cells, p.x, p.y)) || (middle !== null && shownAt(cells, middle.x, middle.y));
  });
  const { water: kept, ...rest } = layer;
  // The old mask of a map's water is a raster of the whole level: it is not sent.
  const water = kept && areas.length > 0 ? (({ mask: _mask, ...others }) => ({ ...others, areas }))(kept) : null;
  return {
    ...rest,
    walls: [],
    lights: layer.lights.filter((light) => shownAt(cells, light.x, light.y)),
    props: layer.props.filter((prop) => shownAt(cells, prop.x, prop.y)),
    shapes: (layer.shapes ?? []).filter((shape) => shapeShown(shape, cells)),
    ...(water ? { water } : {}),
  };
}

type Cells = Parameters<typeof shownAt>[0];

/** A level's cells as the reader answered them, when they are a grid this projection takes and some of them are shown. */
function shownCells(answer: BelowAnswer, id: string): Cells | null {
  if (!Object.hasOwn(answer.levels, id)) return null;
  const { cellSize, cols, rows, shown } = answer.levels[id]!;
  if (!(finite(cellSize) && cellSize > 0) || !Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > BOARD_BELOW_LIMITS.side || rows > BOARD_BELOW_LIMITS.side) return null;
  if (!(shown instanceof Uint8Array) || shown.length !== cols * rows || !shown.includes(1)) return null;
  return { cellSize, cols, rows, shown };
}

/** The level's own openings, `open` or floor again, that touch a cell shown on any of the levels below (what lets the level under it show). */
function openingsOf(surfaces: unknown, level: string, shown: readonly Cells[]): BoardOpeningRecord[] {
  const out: BoardOpeningRecord[] = [];
  for (const raw of isObj(surfaces) ? Object.values(surfaces).filter(isObj) : Array.isArray(surfaces) ? surfaces.filter(isObj) : []) {
    if (out.length >= BOARD_OPENING_LIMITS.openings) break;
    if (raw.level !== level || typeof raw.open !== 'boolean' || !Array.isArray(raw.polygon)) continue;
    const corners = raw.polygon.map((p) => (isObj(p) && finite(p.x) && finite(p.y) && Math.abs(p.x) < 1e7 && Math.abs(p.y) < 1e7 ? { x: p.x, y: p.y } : null));
    if (corners.length < 3 || corners.length > BOARD_OPENING_LIMITS.corners || corners.some((c) => c === null)) continue;
    const polygon = corners as Array<{ x: number; y: number }>;
    const box = boxOf(polygon);
    if (box && shown.some((cells) => touches(cells, box))) out.push({ polygon, open: raw.open });
  }
  return out;
}

/** A token of a level below as the wire carries it: where it stands and how it is drawn, none of its name, bars or conditions. */
function tokenOf(id: string, raw: unknown, level: string, assets: Pick<AssetIds, 'idFor'>): BoardBelowToken | null {
  if (!isSceneId(id) || !isObj(raw) || raw.isHidden || raw.offMap === true || !finite(raw.x) || !finite(raw.y) || Math.abs(raw.x) >= 1e7 || Math.abs(raw.y) >= 1e7) return null;
  const size = finite(raw.size) && raw.size > 0 ? Math.min(raw.size, 100) : 1;
  const ring = raw.showRing === false ? null : typeof raw.ringColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.ringColor) ? raw.ringColor : '#ffffff';
  const image = typeof raw.imagePath === 'string' ? assets.idFor(raw.imagePath) : null;
  return { id, level, x: raw.x, y: raw.y, size, rotation: finite(raw.rotation) ? raw.rotation : 0, image: image && isSceneId(image) ? image : null, ring };
}

/**
 * The levels below as the wire carries them, or null where there is nothing to show. `layerOf` makes a layer's record (its pictures
 * and materials by asset id; null while its floor is not hashed yet); `look` names the layers by level.
 */
export function projectBelow(ctx: BelowContext, look: BoardLook | null, assets: Pick<AssetIds, 'idFor'>, layerOf: (layer: BoardLayerLook, id: string) => BoardLayerRecord | null): BoardBelow | null {
  const stack = stackOf(ctx);
  const answer = ctx.answer;
  if (!stack || !answer) return null;
  // The levels some opening shows, nearest first, at most the two Atlas draws; each needs its floor (a level never hashed shows nothing).
  const chosen: Array<{ id: string; cells: Cells; layer: BoardLayerRecord }> = [];
  for (const id of stack.ids.slice(0, -1).reverse()) {
    if (chosen.length >= BOARD_BELOW_LIMITS.shown) break;
    const cells = shownCells(answer, id);
    const layer = look?.layers?.find((entry) => entry.level === id);
    if (!cells || !layer) continue;
    const record = layerOf(floorShown(layer, cells), `level-${chosen.length + 1}`);
    if (record) chosen.push({ id, cells, layer: { ...record, level: id } });
  }
  while (chosen.length > 0) {
    const kept = new Set(chosen.map((one) => one.id));
    const shownList = chosen.map((one) => one.cells);
    const levels: BoardBelowLevel[] = stack.entries.map((entry, index) => {
      const id = entry.id as string;
      const sees = Array.isArray(entry.sees) ? entry.sees.filter(isSceneId).slice(0, BOARD_BELOW_LIMITS.levels) : null;
      const one = chosen.find((each) => each.id === id);
      const record: BoardBelowLevel = { id, ...(sees ? { sees } : {}), ...(entry.openArt === false ? { openArt: false as const } : {}) };
      if (one) {
        record.cells = { cellSize: one.cells.cellSize, cols: one.cells.cols, rows: one.cells.rows, runs: packCells(one.cells.shown) };
        record.layer = one.layer;
      }
      // The last is the level shown: its openings are `BoardExtras.openings`.
      if (index < stack.entries.length - 1) {
        const openings = openingsOf(ctx.surfaces, id, shownList);
        if (openings.length > 0) record.openings = openings;
      }
      return record;
    });
    const levelsRecord = ctx.levels as SceneLevels;
    const tokens: BoardBelowToken[] = [];
    for (const [id, perception] of Object.entries(answer.tokens)) {
      if (tokens.length >= BOARD_BELOW_LIMITS.tokens) break;
      if (perception !== 'seen' || !isObj(ctx.tokens) || !Object.hasOwn(ctx.tokens, id)) continue;
      const raw = ctx.tokens[id];
      if (!isObj(raw)) continue;
      const level = stack.ids.slice(0, -1).find((each) => onLevel(raw as never, each, levelsRecord));
      if (level === undefined || !kept.has(level)) continue;
      const token = tokenOf(id, raw, level, assets);
      if (token) tokens.push(token);
    }
    const below: BoardBelow = { shown: ctx.shown, levels, tokens };
    // The text of one level's cells is bounded by the check; the whole by its own limit, the farthest level giving way first.
    if (JSON.stringify(below).length <= BOARD_BELOW_LIMITS.bytes && levels.every((level) => (level.cells?.runs.length ?? 0) <= BOARD_BELOW_LIMITS.runs)) return below;
    chosen.pop();
  }
  return null;
}

/**
 * The levels the stock Atlas's snapshot holds besides the one it shows (`levelStack`: the scene's levels, the one shown, and the records
 * of levels' surfaces and tokens, all by reference) with the reader's answer in the lighting frame. Null where players are not held to
 * the reader (no lighting, or lighting that hides nothing) or the snapshot has no levels: the levels below are then as before.
 */
export function belowContextOf(snapshot: unknown, lighting: LightingFrame | null): BelowContext | null {
  if (!lighting || lighting.open === true) return null;
  const stack = isObj(snapshot) ? snapshot.levelStack : undefined;
  if (!isObj(stack) || !Array.isArray(stack.levels) || typeof stack.viewed !== 'string') return null;
  return { levels: stack.levels, shown: stack.viewed, surfaces: stack.surfaces, tokens: stack.tokens, answer: lighting.closed === true ? null : lighting.below ?? null };
}
