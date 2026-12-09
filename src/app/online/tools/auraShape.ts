/**
 * An aura as the 2D views draw it: the shape Atlas places around its token (`placeAura`, `auraArea.ts`), not the circle its
 * two points hold. Where tokens stand on cells it is the token's cells grown by the aura's reach under the map's diagonal rule
 * (a stepped square under equidistant diagonals, a ring of hexes on a hex grid); where they stand anywhere it is the circle
 * that far from the token's edge. Worked out from the scene's token whenever the scene's tokens change, so a token that moves
 * or grows takes its aura with it; nothing is written. Atlas's own function does the placing: this only feeds it the scene.
 */
import { placeAura, type KeptMeasure, type PlacedAura, type TokenGrid } from '../../../../packages/atlas-shared/src/index';
import type { PlayerMeasure, PlayerScene, ScenePoint } from '../scene/sceneTypes';

/** An aura's shape: the rings of its outline and where its far handle stands on it (a template's `end`). */
export interface AuraShape {
  rings: ScenePoint[][];
  /** The token's middle. */
  start: ScenePoint;
  /** Where the aura's far handle stands: on its outline, the way its two points lie. */
  end: ScenePoint;
}

/** What auras are placed from: the scene's tokens, the grid they stand on and the map's rules. */
export interface AuraSetting {
  tokens: PlayerScene['tokens'];
  grid: TokenGrid;
  rules: { unitDistance: number; diagonalRule: PlayerScene['measurement']['diagonalRule'] };
}

/** What auras are placed from on `scene`: its grid (the scene's Snap decides whether tokens stand on cells) and its rules. */
export function auraSettingOf(scene: PlayerScene): AuraSetting {
  const grid = scene.grid;
  return {
    tokens: scene.tokens,
    grid: { type: grid?.type ?? 'square', size: grid?.size ?? scene.map.cellSize, offsetX: grid?.offsetX ?? 0, offsetY: grid?.offsetY ?? 0, snapToGrid: scene.measurement.snapToGrid },
    rules: { unitDistance: scene.measurement.unitDistance, diagonalRule: scene.measurement.diagonalRule },
  };
}

/** Atlas's `Point` is a stub type here: what a placed aura holds are points of the map. */
const asPoints = (rings: ReadonlyArray<readonly unknown[]>): ScenePoint[][] => rings.map((ring) => ring.map((point) => ({ x: (point as ScenePoint).x, y: (point as ScenePoint).y })));

/** Places auras, remembering how each was placed last so that a token standing on the same cells has its aura worked out once. */
export class AuraShapes {
  private readonly placed = new Map<string, { aura: PlacedAura; shape: AuraShape }>();

  /** The shape of the aura `measure` (one of the scene's measures that follows a token); null where it is none, its token is not here or it has no shape. */
  shape(id: string, measure: PlayerMeasure, setting: AuraSetting): AuraShape | null {
    const follow = measure.aura;
    const token = follow && Object.hasOwn(setting.tokens, follow.token) ? setting.tokens[follow.token] : undefined;
    if (!follow || !token) { this.placed.delete(id); return null; }
    // Atlas reads an aura from a kept circle that names its token and reach; its points say which way the far handle lies.
    const kept = { id, kind: 'measure', shape: 'circle', points: measure.points, follows: follow.token, aura: follow.reach } as unknown as KeptMeasure & { shape: 'circle'; follows: string; aura: number };
    const before = this.placed.get(id) ?? null;
    const aura = placeAura(kept, { x: token.x, y: token.y, size: token.size }, setting.grid, setting.rules, before?.aura ?? null);
    if (!aura || !aura.shaped.rings.some((ring) => ring.length > 2)) { this.placed.delete(id); return null; }
    // Placed with the same cells: the outline stays as it was, only the token's middle moves.
    const rings = before && before.aura.shaped === aura.shaped ? before.shape.rings : asPoints(aura.shaped.rings);
    const shape: AuraShape = { rings, start: { x: aura.token.x, y: aura.token.y }, end: { x: (aura.end as ScenePoint).x, y: (aura.end as ScenePoint).y } };
    this.placed.set(id, { aura, shape });
    return shape;
  }

  /** Forgets the auras not among `ids`. */
  keep(ids: ReadonlySet<string>): void {
    for (const id of this.placed.keys()) if (!ids.has(id)) this.placed.delete(id);
  }
}
