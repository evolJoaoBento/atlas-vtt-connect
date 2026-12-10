/**
 * A moving aura's told cut, until the new one comes. The page has no walls: it draws the cut Tabletop told (`PlayerScene.cuts`)
 * for an area, and when the aura's token moves the area follows at once while Tabletop's new cut lags behind, so the old cut
 * would show where the aura no longer is. The page remembers where the area stood (its `start`, the token's middle) when it first
 * saw a cut, and while the area stands elsewhere draws that cut moved by the difference: the same shape, as good as the walls
 * round it stay the same. The cut told for the new place replaces it as it is. A cut moved by more than the area's own radius
 * means nothing any more: the area is drawn whole instead. Shared with the web page.
 */
import type { PlayerCuts } from '../../scene/sceneCuts';
import type { ScenePoint } from '../../scene/sceneTypes';
import type { MapTemplate } from '../../tools/templates';

type Placed = Pick<MapTemplate, 'id' | 'start' | 'end'>;

interface Told {
  /** The rings as told: a new array (with other numbers) is a new cut. */
  rings: number[][];
  signature: string;
  /** Where the area stood when this cut was first seen. */
  at: ScenePoint;
  /** The last shifted rings and the shift they are for, so a still aura allocates nothing. */
  shift: ScenePoint | null;
  shifted: number[][] | null;
}

const signatureOf = (rings: readonly number[][]): string => rings.map((ring) => ring.join(',')).join(';');

/** `rings` moved by (`dx`, `dy`). */
export function shiftRings(rings: readonly number[][], dx: number, dy: number): number[][] {
  return rings.map((ring) => ring.map((value, at) => value + (at % 2 === 0 ? dx : dy)));
}

/** Whether a cut that stood `shift` away from its area is still worth drawing: not past the area's own radius. */
export function shiftHolds(shift: ScenePoint, area: Pick<MapTemplate, 'start' | 'end'>): boolean {
  const radius = Math.hypot(area.end.x - area.start.x, area.end.y - area.start.y);
  return Math.hypot(shift.x, shift.y) <= radius;
}

export interface CutShifter {
  /** `cuts` as they are to be drawn for `templates` now: a cut of an area that moved shifted (or dropped when too far), the rest as told. */
  resolve(templates: readonly Placed[], cuts: PlayerCuts | null | undefined): PlayerCuts | null | undefined;
}

export function createCutShifter(): CutShifter {
  const told = new Map<string, Told>();
  return {
    resolve(templates, cuts) {
      if (!cuts) {
        told.clear();
        return cuts;
      }
      const byId = new Map<string, Placed>();
      for (const template of templates) byId.set(template.id, template);
      for (const id of [...told.keys()]) if (!Object.hasOwn(cuts, id) || !byId.has(id)) told.delete(id);
      let result: PlayerCuts | null = null;
      for (const id of Object.keys(cuts)) {
        const area = byId.get(id);
        if (!area) continue;
        const rings = cuts[id]!;
        let entry = told.get(id);
        if (entry && entry.rings !== rings) {
          const signature = signatureOf(rings);
          if (signature === entry.signature) entry.rings = rings;
          else entry = undefined;
        }
        if (!entry) {
          entry = { rings, signature: signatureOf(rings), at: { x: area.start.x, y: area.start.y }, shift: null, shifted: null };
          told.set(id, entry);
        }
        const dx = area.start.x - entry.at.x;
        const dy = area.start.y - entry.at.y;
        if (dx === 0 && dy === 0) continue;
        result ??= { ...cuts };
        if (!shiftHolds({ x: dx, y: dy }, area)) {
          delete result[id];
          continue;
        }
        if (!entry.shifted || entry.shift?.x !== dx || entry.shift.y !== dy) {
          entry.shifted = shiftRings(rings, dx, dy);
          entry.shift = { x: dx, y: dy };
        }
        result[id] = entry.shifted;
      }
      return result ?? cuts;
    },
  };
}
