/**
 * What the players' turn banner says, and when, as Atlas's own player window and online page do it (`turnBanner.ts`,
 * `fightWatch.ts` and `PlayerTurnBanner.ts` of Atlas 0.22): worked out from the initiative list players receive, so it
 * follows that list and tells no more than it does.
 *
 * - A banner when the turn of a running fight moves on: the round where it began one (or the fight did), and the
 *   combatant's name and art, or by sides the names of the sides acting.
 * - None where the list marks no turn (the GM hid the turn holder: players are sent no active entry), and no name where
 *   the list shows none (`PlayerInitiativeEntry.name` is null when the player view hides names).
 * - A fight's start and end have a banner of their own; a start is followed by the first turn's.
 * - None once the GM switched the Turn banner off (`PlayerInitiative.bannerOff`). The watch still follows the turns, so
 *   switching it on mid-fight names the next turn, not an old one.
 * - Nothing is said on a scene's first look (joining, a new scene, the list shown again): the fight was running before
 *   anyone watched.
 *
 * No DOM here; `online-client/turnBannerView.mts` draws what this says.
 */
import { entryTokenId, sideName, sidesActing } from '../scene/initiativeSides';
import type { PlayerInitiative, PlayerInitiativeEntry, PlayerScene } from '../scene/sceneTypes';

/** The text of a fight's own banners (Atlas's `initiative.combatStarted` and `initiative.combatEnded`). */
export const FIGHT_STARTED_TEXT = 'Combat has started';
export const FIGHT_ENDED_TEXT = 'Combat has ended';

export interface PageBannerPortrait {
  /** The asset id of its art, as the page loads images by. */
  readonly image: string;
  readonly showRing: boolean;
  readonly ringColor?: string;
}

export interface PageTurnBanner {
  /** A fight's own banner, its start or end; unset for a turn's. */
  readonly kind?: 'fight-start' | 'fight-end';
  /** The turn it names. */
  readonly key: string;
  /** The round, where this turn began one (or the fight); null otherwise. */
  readonly round: number | null;
  /** The combatant's or the sides' names; null where the list shows none. */
  readonly title: string | null;
  readonly portrait: PageBannerPortrait | null;
  /** The colour its border flashes in (the token's ring colour); unset for the accent. */
  readonly color?: string;
}

/** What the view does: show these banners one after the other, or hide the turn's banner standing (a fight's end stays), or all. */
export type BannerStep = { readonly show: readonly PageTurnBanner[] } | { readonly hide: 'turn' | 'all' };

interface TurnSeen { readonly key: string; readonly round: number }

const LIST = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });

/** The entry holding the turn in a fight in turn order (a delayed combatant keeps the place but not the turn: it is never sent active). */
function turnEntry(initiative: PlayerInitiative): PlayerInitiativeEntry | undefined {
  return initiative.entries.find((entry) => entry.isActive && entry.delayed !== true);
}

/** Who holds the turn now: a combatant, or by sides the sides acting; null where nobody does players can tell. */
function turnNow(initiative: PlayerInitiative): { key: string; entry: PlayerInitiativeEntry | null; sides: string[] } | null {
  if (!initiative.active) return null;
  if (initiative.sides) {
    // In the order the list shows them (the order they act); the key does not depend on it
    const sides = [...sidesActing(initiative)];
    return sides.length === 0 ? null : { key: `${initiative.round}|s:${[...sides].sort().join(',')}`, entry: null, sides };
  }
  const entry = turnEntry(initiative);
  return entry ? { key: `${initiative.round}|e:${entry.id}`, entry, sides: [] } : null;
}

/** The names of the sides, as the list shows them. */
function sidesTitle(initiative: PlayerInitiative, ids: readonly string[]): string {
  const rows = initiative.sideList ?? [];
  return LIST.format(ids.map((id) => rows.find((row) => row.id === id)?.name ?? sideName({ id })));
}

function turnBannerOf(previous: TurnSeen | null, initiative: PlayerInitiative, scene: PlayerScene): PageTurnBanner | null {
  const turn = turnNow(initiative);
  if (!turn) return null;
  const round = previous === null || previous.round !== initiative.round ? initiative.round : null;
  if (!turn.entry) return { key: turn.key, round, title: sidesTitle(initiative, turn.sides), portrait: null };
  const { entry } = turn;
  const tokenId = entryTokenId(entry);
  const token = tokenId !== undefined && Object.hasOwn(scene.tokens, tokenId) ? scene.tokens[tokenId] : undefined;
  // A token waiting beside the map has none in the scene but is listed all the same: its art is not at hand then.
  const image = token ? token.image : tokenId === undefined ? entry.image ?? null : null;
  const color = token?.ring || undefined;
  const title = entry.name?.trim() || null;
  return {
    key: turn.key, round, title,
    portrait: image ? { image, showRing: token === undefined || token.ring !== null, ...(color ? { ringColor: color } : {}) } : null,
    ...(color ? { color } : {}),
  };
}

/** The banner of a fight that began or ended. */
export function fightBanner(change: 'started' | 'ended'): PageTurnBanner {
  return change === 'started'
    ? { kind: 'fight-start', key: 'fight-start', round: null, title: FIGHT_STARTED_TEXT, portrait: null }
    : { kind: 'fight-end', key: 'fight-end', round: null, title: FIGHT_ENDED_TEXT, portrait: null };
}

/** Follows the scene a page shows and says what to announce each time it changes. */
export class PageBannerWatch {
  private scene: string | null = null;
  private looked = false;
  private seen: TurnSeen | null = null;
  private runs = false;

  /** Forget everything: the next list is a first look. */
  reset(): void {
    this.scene = null;
    this.looked = false;
    this.seen = null;
    this.runs = false;
  }

  /** What to do for the scene now (null: nothing). Call it with every scene the page shows, null where none is. */
  next(scene: PlayerScene | null): BannerStep | null {
    const initiative = scene?.initiative ?? null;
    if (!scene || !initiative) {
      // No list: no scene, the GM's tracker closed or the player view hides it. What stands ends; the list shown again is a first look.
      const standing = this.looked;
      this.reset();
      return standing ? { hide: scene ? 'turn' : 'all' } : null;
    }
    const first = !this.looked || scene.sceneId !== this.scene;
    this.scene = scene.sceneId;
    this.looked = true;
    const turn = turnNow(initiative);
    const now: TurnSeen | null = turn ? { key: turn.key, round: initiative.round } : null;
    const previous = this.seen;
    this.seen = now;
    const before = this.runs;
    this.runs = initiative.active;
    const change = first || before === initiative.active ? null : initiative.active ? 'started' : 'ended';
    const banner = first || now === null || now.key === previous?.key ? null : turnBannerOf(previous, initiative, scene);
    const off = initiative.bannerOff === true;
    if (!initiative.active) {
      // The fight ended: its banner replaces the turn's; a turn's banner leaves with the fight
      return change === 'ended' && !off ? { show: [fightBanner('ended')] } : { hide: 'turn' };
    }
    if (off) return null;
    // A fight that starts says so, then names its first turn
    if (change === 'started') return { show: [fightBanner('started'), ...(banner ? [banner] : [])] };
    return banner ? { show: [banner] } : null;
  }
}

/** The window in which the players' banner is drawn at its own size (Atlas's `BANNER_BASE_WINDOW`). */
const BASE_WINDOW = { long: 960, short: 540 } as const;
/** The largest the banner grows (Atlas's `MAX_TURN_BANNER_SCALE`). */
const MAX_SCALE = 5;

/**
 * How large the banner is drawn in a window of `width` × `height` CSS pixels (Atlas's `turnBannerScaleFor`): twice its own
 * size on a 1080p screen, the same whichever way it is turned, never smaller than its own size.
 */
export function turnBannerScaleFor(width: number, height: number): number {
  const fit = Math.min(Math.max(width, height) / BASE_WINDOW.long, Math.min(width, height) / BASE_WINDOW.short);
  return Number.isFinite(fit) ? Math.min(Math.max(fit, 1), MAX_SCALE) : 1;
}
