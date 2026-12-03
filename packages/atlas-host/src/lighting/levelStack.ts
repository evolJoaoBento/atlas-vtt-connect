/**
 * What Atlas VTT's level stack shows at a point (`levels/levelStack.ts`, 0.22: `shownAtCell`, `shownAt`), read from the stack the
 * view's `LevelsBelow` holds. Atlas VTT is AGPL-3.0, like this plugin. Only the lookup is copied; the stack itself is Atlas's.
 */
import type { Point } from './visionRules';

/** Nothing is shown: no level below is drawn there, or none has floor there. */
const VOID = 255;
/** The level the view shows. */
const VIEWED = 0;

export interface LevelStack {
  grid: { texel: number; columns: number; rows: number };
  /** The viewed level, then the levels below drawn, nearest first. */
  levels: readonly string[];
  /** The texels where the view shows anything but its own level; null where it shows only that. */
  box: { x: number; y: number; columns: number; rows: number } | null;
  cells: Uint8Array;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A stack as Atlas hands it out, or null where it is not one (never guessed at). */
export function readStack(value: unknown): LevelStack | null {
  if (typeof value !== 'object' || value === null) return null;
  const { grid, levels, box, cells } = value as Record<string, unknown>;
  const g = grid as Record<string, unknown> | null;
  if (typeof g !== 'object' || g === null || !isNumber(g.texel) || g.texel <= 0 || !isNumber(g.columns) || !isNumber(g.rows)) return null;
  if (!Array.isArray(levels) || levels.some((id) => typeof id !== 'string') || !(cells instanceof Uint8Array)) return null;
  if (box !== null) {
    const b = box as Record<string, unknown> | undefined;
    if (typeof b !== 'object' || !isNumber(b.x) || !isNumber(b.y) || !isNumber(b.columns) || !isNumber(b.rows) || cells.length < b.columns * b.rows) return null;
  }
  return value as LevelStack;
}

/** What the stack shows at texel (`column`, `row`): an index into its levels, or VOID outside its grid. */
function shownAtCell(stack: LevelStack, column: number, row: number): number {
  const { grid, box } = stack;
  if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) return VOID;
  if (!box || column < box.x || row < box.y || column >= box.x + box.columns || row >= box.y + box.rows) return VIEWED;
  return stack.cells[(row - box.y) * box.columns + column - box.x]!;
}

/** What the stack shows at world point `p`: the texel holding it decides. */
export function shownAt(stack: LevelStack, p: Point): number {
  return shownAtCell(stack, Math.floor(p.x / stack.grid.texel), Math.floor(p.y / stack.grid.texel));
}
