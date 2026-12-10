/**
 * Which view of its map a set Tabletop tells (the range marks of `api.rangeMarks`, the cuts of `api.measureCuts`) was made
 * on. The map's path alone cannot say: the same file can be shown at another level, or be the map of another scene tab.
 * Tabletop's `view` names the level its board shows (null for a scene with no more than one level) and the scene tab
 * holding the map; Connect gives players the set only when the scene it sends them is that view. A set with no view (an
 * older Tabletop) is for the map's path alone, as before. Imports nothing.
 */

/** The view a told set belongs to: the level (null for a scene without levels) and, where known, Atlas's scene tab id. */
export interface ToldView { level: string | null; scene?: string | null }

/** The view of a scene a player is sent: its level shown (null without levels) and its tab (null where the snapshot names none). */
export interface SentView { level: string | null; scene: string | null }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The view `value` names; undefined for none and for anything malformed (then read as no view: the map's path alone). */
export function readToldView(value: unknown): ToldView | undefined {
  if (!isRecord(value) || (value.level !== null && typeof value.level !== 'string')) return undefined;
  return { level: value.level, ...(typeof value.scene === 'string' ? { scene: value.scene } : {}) };
}

/** The view a snapshot is sent as: `levelStack.viewed` (stock Atlas holds one only for a scene with levels) and `tabId`. */
export function sentViewOf(snapshot: { tabId?: string | null }): SentView {
  const stack = (snapshot as { levelStack?: { viewed?: unknown } }).levelStack;
  return { level: typeof stack?.viewed === 'string' ? stack.viewed : null, scene: typeof snapshot.tabId === 'string' ? snapshot.tabId : null };
}

/** Whether a set told for `view` is for the scene sent as `sent`: the same level, and the same tab where both name one. */
export function toldForView(view: ToldView | undefined, sent: SentView): boolean {
  if (!view) return true;
  if (view.level !== sent.level) return false;
  return typeof view.scene !== 'string' || sent.scene === null || view.scene === sent.scene;
}
