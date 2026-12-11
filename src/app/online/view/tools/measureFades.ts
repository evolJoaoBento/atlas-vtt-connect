/**
 * A measure comes onto the page as it does in Atlas (`MeasurePresence`, Atlas 0.22): its opacity eases up over 220 ms
 * (`PANEL_ENTER_MS`) when it first appears and down over 180 ms (`PANEL_EXIT_MS`) when it goes, both on Atlas's
 * ease-out. A measure that has gone is kept in its last state while it fades, then dropped; one that returns mid-fade
 * turns round from where it stands. The first list of a scene is the baseline: what is already there does not fade in.
 * Reduced motion keeps the fade, as Atlas's does (it drops only the growth, which the page does not draw).
 * Shared with the web page.
 */
import type { MapTemplate } from '../../tools/templates';
import { easeOut, tweenAt, tweenDone, type Tween } from '../motion';

export const MEASURE_FADE = { enterMs: 220, exitMs: 180 } as const;

interface Entry {
  template: MapTemplate;
  /** How much of the measure shows, 0 to 1, when `tween` is null. */
  level: number;
  tween: Tween | null;
  leaving: boolean;
}

export class MeasureFades {
  private readonly entries = new Map<string, Entry>();
  private primed = false;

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
        const fresh: Entry = { template, level: baseline ? 1 : 0, tween: null, leaving: false };
        if (!baseline) fresh.tween = { from: 0, to: 1, start: time, delay: 0, duration: MEASURE_FADE.enterMs, ease: easeOut };
        this.entries.set(template.id, fresh);
        continue;
      }
      entry.template = template;
      if (entry.leaving) {
        entry.leaving = false;
        this.fadeTo(entry, 1, MEASURE_FADE.enterMs, time);
      }
    }
    for (const [id, entry] of this.entries) {
      if (present.has(id) || entry.leaving) continue;
      entry.leaving = true;
      this.fadeTo(entry, 0, MEASURE_FADE.exitMs, time);
    }
  }

  /** The templates to draw at `time`: those fading in or out carry their share in `alpha` (times any they have); a gone one is dropped once faded. */
  frame(time: number): MapTemplate[] {
    const shown: MapTemplate[] = [];
    for (const [id, entry] of this.entries) {
      if (entry.tween) {
        entry.level = tweenAt(entry.tween, time);
        if (tweenDone(entry.tween, time)) entry.tween = null;
      }
      if (entry.leaving && entry.tween === null) {
        this.entries.delete(id);
        continue;
      }
      shown.push(entry.level >= 1 ? entry.template : { ...entry.template, alpha: (entry.template.alpha ?? 1) * entry.level });
    }
    return shown;
  }

  /** Whether any measure is still fading: only then does the page draw every frame for them. */
  animating(): boolean {
    for (const entry of this.entries.values()) if (entry.tween) return true;
    return false;
  }

  private fadeTo(entry: Entry, to: number, duration: number, time: number): void {
    const from = entry.tween ? tweenAt(entry.tween, time) : entry.level;
    entry.level = from;
    entry.tween = from === to ? null : { from, to, start: time, delay: 0, duration, ease: easeOut };
  }
}
