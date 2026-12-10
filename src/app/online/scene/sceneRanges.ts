/**
 * The GM's range marks as players are told them (Atlas Online's `RangeMarksState`, `online/protocol/marks.ts`): the rings
 * of Ranges around a token or a place, and the range check between two tokens. They are no measurements and live nowhere
 * in Atlas's store: Tabletop's board tells what players may see of them by the rule of Atlas's `GmRanges.shown`, and they
 * ride in the scene as the field `ranges` (null for none), beside the measures. A reader shapes the rings by its own
 * grid and rules. `color` is the GM's colour for the rings and the check that have none of their own (Connect's own member:
 * Atlas sends it beside the marks).
 *
 * Read as Atlas's `parseRanges` reads them: anything malformed is left out and the scene beside it still reads, so one
 * bad mark never refuses a scene. Shared with the web page, so this file imports nothing.
 */

export const MAX_MARK_RANGE_RINGS = 8;
export const MAX_RANGE_REACH = 100_000;
export const MAX_RANGE_TEXT = 80;

/** Where a mark stands, in map pixels: a token's centre with its size in cells, or a point (no `size`). */
export interface RangePlace { x: number; y: number; size?: number }
/** One ring: everything within `reach` cells of the place, named by `label`, in its own colour or the GM's. */
export interface RangeRingState { reach: number; label: string; color?: string }
export interface PlayerRanges {
  rings?: { at: RangePlace; rings: RangeRingState[] };
  check?: { from: RangePlace; to: RangePlace; text: string };
  /** Tokens stand anywhere on the map (its Snap is off): rings are round, never cells. */
  loose?: true;
  /** The GM's colour, `#rrggbb`. */
  color?: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_RANGE_TEXT;

function readPlace(value: unknown): RangePlace | null {
  if (!isRecord(value) || !finite(value.x) || !finite(value.y)) return null;
  if (value.size === undefined) return { x: value.x, y: value.y };
  return finite(value.size) && value.size > 0 && value.size <= MAX_RANGE_REACH ? { x: value.x, y: value.y, size: value.size } : null;
}

function readRing(value: unknown): RangeRingState | null {
  if (!isRecord(value) || !isText(value.label) || !finite(value.reach) || value.reach <= 0 || value.reach > MAX_RANGE_REACH) return null;
  if (value.color !== undefined && (typeof value.color !== 'string' || !HEX.test(value.color))) return null;
  return { reach: value.reach, label: value.label, ...(typeof value.color === 'string' ? { color: value.color } : {}) };
}

/** The marks `value` holds as Atlas's `parseRanges` reads them; null for none and for anything malformed. */
export function readRanges(value: unknown): PlayerRanges | null {
  if (!isRecord(value)) return null;
  let rings: PlayerRanges['rings'];
  const given = value.rings;
  if (isRecord(given) && Array.isArray(given.rings) && given.rings.length > 0 && given.rings.length <= MAX_MARK_RANGE_RINGS) {
    const at = readPlace(given.at);
    const each = given.rings.map(readRing);
    if (at && each.every((ring): ring is RangeRingState => ring !== null)) rings = { at, rings: each };
  }
  let check: PlayerRanges['check'];
  if (isRecord(value.check) && isText(value.check.text)) {
    const from = readPlace(value.check.from);
    const to = readPlace(value.check.to);
    if (from && to) check = { from, to, text: value.check.text };
  }
  if (!rings && !check) return null;
  return {
    ...(rings ? { rings } : {}), ...(check ? { check } : {}), ...(value.loose === true ? { loose: true as const } : {}),
    ...(typeof value.color === 'string' && HEX.test(value.color) ? { color: value.color } : {}),
  };
}

/** What Tabletop gives for a map: the told marks, and the tokens each stands on (which are never sent). */
export interface GivenRanges {
  state: unknown; rings: readonly string[]; check: readonly string[]; color?: string;
  /** The level and scene tab the marks were made on (`sceneToldView.ts`); none from an older Tabletop (the map's path alone). */
  view?: { level: string | null; scene?: string | null };
}

/**
 * The marks this scene's players may be told: Tabletop's, read as Atlas reads them, with a mark that stands on a token
 * `seen` does not say these players are shown left out (the wire carries no token to check it by).
 */
export function rangesFor(given: GivenRanges | null | undefined, seen: (tokenId: string) => boolean): PlayerRanges | null {
  if (!given) return null;
  const read = readRanges(given.state);
  if (!read) return null;
  const ringsOk = Array.isArray(given.rings) && given.rings.every((id) => typeof id === 'string' && seen(id));
  const checkOk = Array.isArray(given.check) && given.check.every((id) => typeof id === 'string' && seen(id));
  const { rings, check, ...rest } = read;
  const kept: PlayerRanges = { ...(ringsOk && rings ? { rings } : {}), ...(checkOk && check ? { check } : {}), ...rest };
  return kept.rings || kept.check ? { ...kept, ...(typeof given.color === 'string' && HEX.test(given.color) ? { color: given.color } : {}) } : null;
}
