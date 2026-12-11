/**
 * A measure comes onto the page as it does in Atlas (`MeasurePresence`, Atlas 0.22): its opacity eases up over 220 ms
 * (`PANEL_ENTER_MS`) when it first appears and down over 180 ms (`PANEL_EXIT_MS`) when it goes, both on Atlas's
 * ease-out. While it fades in it also grows out of where it starts, from 0.9 of its size to all of it, and as it leaves
 * it shrinks to 0.96 of it (`MEASURE_MOTION`): the opacity and the size move together on the same eased progress, each
 * from where it stands, so a measure that goes while it still grows in turns round from its size of the moment with no
 * jump. A measure that has gone is kept in its last state while it fades, then dropped; one that returns mid-fade turns
 * round from where it stands. The first list of a scene is the baseline: what is already there does not fade or grow in.
 * Reduced motion keeps the fade, as Atlas's does, and drops the growth: the size stays whole. Shared with the web page.
 */
import type { MapTemplate } from '../../tools/templates';
import { easeOut, tweenAt, tweenDone, type Tween } from '../motion';

export const MEASURE_FADE = { enterMs: 220, exitMs: 180 } as const;
/** Atlas's `MEASURE_MOTION`: the size a measure enters from and the one it leaves to, as shares of its own. */
export const MEASURE_GROW = { enterFrom: 0.9, exitTo: 0.96 } as const;

interface Entry {
  template: MapTemplate;
  /** How much of the measure shows, 0 to 1, when `tween` is null. */
  level: number;
  /** Its size as a share of its own, when `tween` is null. */
  grow: number;
  /** The move under way, its eased progress from 0 to 1; the level and the size each go from `from` to `to` along it. */
  tween: Tween | null;
  from: { level: number; grow: number };
  to: { level: number; grow: number };
  leaving: boolean;
}

/** A kept ruler's leg's id (`sceneMeasures.ts`: the ruler's id, a colon and the leg's number): the id of its first leg, or null for any other measure. */
function firstLegOf(template: MapTemplate): string | null {
  if (!template.ruler) return null;
  const colon = template.id.lastIndexOf(':');
  return colon < 0 ? null : `${template.id.slice(0, colon)}:0`;
}

export class MeasureFades {
  private readonly entries = new Map<string, Entry>();
  private primed = false;

  /** `reducedMotion`: whether the viewer asked for less motion, read at each move as Atlas does. */
  constructor(private readonly reducedMotion: () => boolean = () => false) {}

  /** A new scene: nothing carries over, and its first list is the baseline again. */
  reset(): void {
    this.entries.clear();
    this.primed = false;
  }

  /** The scene's templates as the GM last sent them. */
  set(templates: readonly MapTemplate[], time: number): void {
    const baseline = !this.primed;
    this.primed = true;
    const present = new Set<string>();
    for (const template of templates) {
      present.add(template.id);
      const entry = this.entries.get(template.id);
      if (!entry) {
        const whole = { level: 1, grow: 1 };
        const fresh: Entry = { template, level: 1, grow: 1, tween: null, from: whole, to: whole, leaving: false };
        if (!baseline) {
          fresh.level = 0;
          fresh.grow = MEASURE_GROW.enterFrom;
          this.moveTo(fresh, whole, MEASURE_FADE.enterMs, time);
        }
        this.entries.set(template.id, fresh);
        continue;
      }
      entry.template = template;
      if (entry.leaving) {
        entry.leaving = false;
        this.moveTo(entry, { level: 1, grow: 1 }, MEASURE_FADE.enterMs, time);
      }
    }
    for (const [id, entry] of this.entries) {
      if (present.has(id) || entry.leaving) continue;
      entry.leaving = true;
      this.moveTo(entry, { level: 0, grow: MEASURE_GROW.exitTo }, MEASURE_FADE.exitMs, time);
    }
  }

  /**
   * The templates to draw at `time`: those fading in or out carry their share in `alpha` (times any they have) and their
   * size in `grow`, absent when whole; a gone one is dropped once faded. A kept ruler grows about its first point, as
   * Atlas's does: its later legs carry that point in `growAbout`, so its legs stay joined.
   */
  frame(time: number): MapTemplate[] {
    for (const entry of this.entries.values()) this.advance(entry, time);
    const shown: MapTemplate[] = [];
    for (const [id, entry] of this.entries) {
      if (entry.leaving && entry.tween === null) {
        this.entries.delete(id);
        continue;
      }
      const { template, level, grow } = entry;
      if (level >= 1 && grow === 1) {
        shown.push(template);
        continue;
      }
      const drawn: MapTemplate = { ...template };
      if (level < 1) drawn.alpha = (template.alpha ?? 1) * level;
      if (grow !== 1) {
        drawn.grow = grow;
        const first = firstLegOf(template);
        const about = first === null || first === template.id ? null : this.entries.get(first)?.template.start ?? null;
        if (about && (about.x !== template.start.x || about.y !== template.start.y)) drawn.growAbout = { x: about.x, y: about.y };
      }
      shown.push(drawn);
    }
    return shown;
  }

  /** Whether any measure is still fading: only then does the page draw every frame for them. */
  animating(): boolean {
    for (const entry of this.entries.values()) if (entry.tween) return true;
    return false;
  }

  /** Where `entry` stands at `time`; a finished move lands exactly on its goal. */
  private advance(entry: Entry, time: number): void {
    const tween = entry.tween;
    if (!tween) return;
    if (tweenDone(tween, time)) {
      entry.level = entry.to.level;
      entry.grow = entry.to.grow;
      entry.tween = null;
      return;
    }
    const share = tweenAt(tween, time);
    entry.level = entry.from.level + (entry.to.level - entry.from.level) * share;
    entry.grow = entry.from.grow + (entry.to.grow - entry.from.grow) * share;
  }

  /** Moves `entry` from where it stands at `time` to `goal` over `duration`; with reduced motion its size is whole at once and stays so (Atlas's `MeasurePresence.to`). */
  private moveTo(entry: Entry, goal: { level: number; grow: number }, duration: number, time: number): void {
    this.advance(entry, time);
    const still = this.reducedMotion();
    if (still) entry.grow = 1;
    const to = still ? { level: goal.level, grow: 1 } : goal;
    entry.from = { level: entry.level, grow: entry.grow };
    entry.to = to;
    entry.tween = entry.level === to.level && entry.grow === to.grow ? null : { from: 0, to: 1, start: time, delay: 0, duration, ease: easeOut };
  }
}
