/**
 * The effects of the kept areas the GM made (`effect`: fire, frost, lightning, mist, radiance, shadow), drawn by Atlas's own shaders
 * (`effectsPainter.ts`) into one WebGL canvas for every area in view, which is laid on the 2D canvas where the areas' bodies lie (under the
 * fog), in the place of the area's flat wash. Each area is drawn to the rings it is given (its shape, as the walls leave it), by its own
 * distance field, worked out once per shape and moved with an aura that follows its token. The effects move by Atlas's clock and drifts
 * (`MapMotionClock`, `DriftTrack`), at the quality's rate (slower where the cells are small, still where they are tiny), and under reduced
 * motion stand still on Atlas's still moment. Nothing is made while no area has an effect: no canvas, no context, no frame asked for. Where
 * WebGL 2 is missing the areas keep their flat colour. Shared with the web page.
 */
import {
  areaFrame, DriftTrack, EFFECT_STILL_SECONDS, effectPieces, effectVelocities, fieldDistance, fnv1a32, liquidField, loopTime, MapMotionClock, reachFrom, ringBounds,
  type AreaFrame, type EffectPiece, type MeasureEffect, type Ring,
} from '../../../../../packages/atlas-shared/src/index';
import type { ScenePoint } from '../../scene/sceneTypes';
import { intersects, type WorldRect } from '../camera';
import { createEffectsPainter, EFFECT_CODE, EFFECTS_MAX_SIDE, type EffectDraw, type EffectPieceDraw, type EffectsPaint, type EffectsPainter } from '../effectsPainter';
import { prefersReducedMotion } from '../motion';
import type { ViewSurface } from '../ViewSurface';
import { deviceQuality, WEATHER_QUALITIES, type WeatherQuality } from './weatherLayer';
import type { LayerFrame } from './layerTypes';

/** How many effects are drawn at once: past it an area keeps its flat colour. */
export const MAX_EFFECT_AREAS = 16;

/** How far arcs lean from a thin area's length, radians (Atlas's `THIN_SPREAD`); a round area's lean any way (half a turn). */
const THIN_SPREAD = 0.2;

/** Below this many screen pixels a cell, an effect's motion is held; below `HALF_RATE_BELOW_CELL_PX` it moves at half its rate (Atlas's `liquidFps`). */
const STILL_BELOW_CELL_PX = 10;
const HALF_RATE_BELOW_CELL_PX = 40;

/** One kept area with a look: the rings it is drawn to (as the walls leave it), the colour and where its patterns hold on. */
export interface EffectArea {
  /** The measure's id: what tells its pattern from another's of the same look. */
  id: string;
  effect: MeasureEffect;
  /** `#rrggbb`. */
  color: string;
  /** The area's origin, as Atlas's: where its patterns hold on to (an aura's token). */
  origin: ScenePoint;
  rings: ScenePoint[][];
  /** The measure's opacity, 0 to 1: the effect fades with it as Atlas's does (its mesh's alpha); 1 when none. */
  alpha?: number;
}

/** The tint an effect takes from a `#rrggbb` colour, as 0 to 1 channels; null for anything else. */
export function tintOf(color: string): [number, number, number] | null {
  const found = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  return found ? [parseInt(found[1]!, 16) / 255, parseInt(found[2]!, 16) / 255, parseInt(found[3]!, 16) / 255] : null;
}

/** Frames a second the effects move at: the quality's, half of it where a cell is drawn smaller than 40 pixels, none smaller than 10 (Atlas's `liquidFps`). */
export function effectFps(qualityFps: number, cellPixels: number): number {
  if (!(cellPixels >= STILL_BELOW_CELL_PX)) return 0;
  return cellPixels < HALF_RATE_BELOW_CELL_PX ? qualityFps / 2 : qualityFps;
}

/** What an area's shape gives: its pieces with their fields, in a frame whose origin is `ref` (so an area that only moves builds nothing again). */
export interface BuiltArea {
  /** What the build stands for: the shape (as moved from `ref`) and the cell. */
  key: string;
  /** The rings in the frame of the area's first corner (`ref`, which is the area's own to say each frame: the shape does not hold its place). */
  local: Ring[];
  pieces: EffectPieceDraw[];
  shape: AreaFrame | null;
}

/** The text a shape is told by, moved to its first corner and rounded to a hundredth of a pixel: the same shape elsewhere has the same text. */
export function shapeKey(rings: readonly (readonly ScenePoint[])[], cell: number): string {
  const ref = rings[0]?.[0];
  if (!ref) return '';
  const parts: string[] = [String(cell)];
  for (const ring of rings) {
    const corners: string[] = [];
    for (const corner of ring) corners.push(`${Math.round((corner.x - ref.x) * 100)},${Math.round((corner.y - ref.y) * 100)}`);
    parts.push(corners.join(' '));
  }
  return parts.join('|');
}

/** The deepest point of a field, cells from the outline (Atlas's `uDepth`, at least 0.05). */
function depthOf(field: ReturnType<typeof liquidField>): number {
  let depth = 0;
  for (let j = 0; j < field.height; j++) for (let i = 0; i < field.width; i++) depth = Math.max(depth, fieldDistance(field, i, j));
  return Math.max(depth, 0.05);
}

/** Builds what an area's shape needs: its pieces (what walls leave of it, with the holes in them) and the distance field of each. Null where it has no piece. */
export function buildArea(rings: readonly (readonly ScenePoint[])[], cell: number): BuiltArea | null {
  const ref = rings[0]?.[0];
  if (!ref || !(cell > 0) || !Number.isFinite(cell)) return null;
  const local: Ring[] = rings.map((ring) => ring.map((corner) => ({ x: corner.x - ref.x, y: corner.y - ref.y })));
  const pieces: EffectPiece[] = effectPieces(local);
  if (pieces.length === 0) return null;
  const made = pieces.map((piece): EffectPieceDraw => {
    const field = liquidField(piece.outline, cell, piece.holes);
    return { field, depth: depthOf(field) };
  });
  return { key: shapeKey(rings, cell), local, pieces: made, shape: areaFrame(pieces) };
}

/** The opacity an area is given, 0 to 1; 1 when none (or none that is a number). */
export function alphaOf(area: Pick<EffectArea, 'alpha'>): number {
  const { alpha } = area;
  return typeof alpha === 'number' && Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
}

/** What a built area draws with, at the moment `time` of its motion (the uniforms Atlas's `MeasureEffectMesh` keeps). */
export function drawOf(built: BuiltArea, area: EffectArea, ref: ScenePoint, cell: number, tint: readonly [number, number, number], detail: 0 | 1 | 2, drifts: Float32Array, time: number, still: boolean): EffectDraw {
  const alpha = alphaOf(area);
  const dx = ref.x - area.origin.x;
  const dy = ref.y - area.origin.y;
  const { shape } = built;
  // Atlas's `Point` is untyped in the shared copy.
  const centre = shape?.centre as ScenePoint | undefined;
  const hash = fnv1a32(area.id);
  return {
    code: EFFECT_CODE[area.effect], tint, cell, anchor: { x: ref.x, y: ref.y }, shift: [dx, dy],
    frame: shape && centre ? [(centre.x + dx) / cell, (centre.y + dy) / cell, (shape.axis as ScenePoint).x, (shape.axis as ScenePoint).y] : [0, 0, 1, 0],
    spread: shape ? Math.PI + (THIN_SPREAD - Math.PI) * Math.min(1, shape.stretch * 1.25) : Math.PI,
    reach: Math.max(reachFrom({ x: -dx, y: -dy }, built.local) / cell, 1e-3),
    drifts, time, seed: [hash % 997, (hash >>> 10) % 991], detail, still, alpha, pieces: built.pieces,
  };
}

export interface EffectsLayerOptions {
  /** Makes the painter; null where nothing can be drawn. Read when an effect first shows, and again each time one comes back. */
  painter?: (restored: () => void) => EffectsPainter | null;
  /** Milliseconds, a clock that moves on; the page's performance clock. */
  now?: () => number;
  reducedMotion?: () => boolean;
  quality?: () => WeatherQuality;
  /** Asks the view for a frame: a lost context that came back has its picture drawn again. */
  invalidate?: () => void;
}

/** What an area keeps between frames: what its shape built, its own drifts and which look they follow. */
interface Kept {
  built: BuiltArea | null;
  track: DriftTrack;
  effect: MeasureEffect;
  drifts: Float32Array;
}

/** A painted picture: laid on again, not drawn again, while none of what it stood for changed and the motion has not moved on. */
interface Painted {
  canvas: HTMLCanvasElement;
  key: string;
  seconds: number;
}

export interface EffectsLayer {
  /** Draws the effects of `areas` and tells which ones it drew: those keep no flat wash. */
  draw(surface: ViewSurface, frame: LayerFrame, areas: readonly EffectArea[]): ReadonlySet<string>;
  /** Whether the effects move on their own: the view then draws again, at the quality's rate. */
  animating(): boolean;
  frameInterval(): number;
  dispose(): void;
}

const NONE: ReadonlySet<string> = new Set();

const union = (a: WorldRect | null, b: WorldRect): WorldRect => {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** A canvas of the page's document (a pop-out window's too). */
function canvasIn(doc: { createElement(tag: 'canvas'): HTMLCanvasElement }): HTMLCanvasElement {
  return doc.createElement('canvas');
}

export function createEffectsLayer(options: EffectsLayerOptions = {}): EffectsLayer {
  const now = options.now ?? ((): number => performance.now());
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion;
  const qualityNow = options.quality ?? deviceQuality;
  const makePainter = options.painter ?? ((restored: () => void): EffectsPainter | null => createEffectsPainter(() => canvasIn(window.document), restored));
  let painter: EffectsPainter | null = null;
  /** The painter was asked for and was none: not asked again until no effect has been shown. */
  let unavailable = false;
  let painted: Painted | null = null;
  let clock = new MapMotionClock();
  let quality: WeatherQuality | null = null;
  let kept = new Map<string, Kept>();
  let playing = false;
  let interval = 1000 / WEATHER_QUALITIES.high.fps;

  const release = (): void => {
    painter?.dispose();
    painter = null;
    painted = null;
    unavailable = false;
    playing = false;
    clock = new MapMotionClock();
    kept = new Map();
  };

  return {
    animating: () => playing,
    frameInterval: () => interval,
    dispose: release,
    draw(surface, frame, areas): ReadonlySet<string> {
      playing = false;
      if (areas.length === 0) {
        if (painter || unavailable || kept.size > 0) release();
        return NONE;
      }
      if (unavailable) return NONE;
      const cell = frame.scene.grid?.size ?? frame.scene.map.cellSize;
      if (!(cell > 0) || !Number.isFinite(cell)) return NONE;
      quality ??= qualityNow();
      // The areas with a look this page can draw, the first few: the rest keep their colour.
      const list: { area: EffectArea; tint: [number, number, number]; keep: Kept; bounds: WorldRect }[] = [];
      const present = new Set<string>();
      for (const area of areas) {
        if (list.length >= MAX_EFFECT_AREAS) break;
        const tint = tintOf(area.color);
        if (!tint || area.rings.length === 0) continue;
        let keep = kept.get(area.id);
        if (!keep) {
          keep = { built: null, track: new DriftTrack(4), effect: area.effect, drifts: new Float32Array(8) };
          kept.set(area.id, keep);
        }
        const key = shapeKey(area.rings, cell);
        if (!keep.built || keep.built.key !== key) keep.built = buildArea(area.rings, cell);
        if (keep.effect !== area.effect) {
          // Another look's patterns are not the old ones moving on: they start where a new area's would.
          keep.track = new DriftTrack(4);
          keep.effect = area.effect;
        }
        if (!keep.built) continue;
        const box = ringBounds(area.rings);
        present.add(area.id);
        list.push({ area, tint, keep, bounds: { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY } });
      }
      for (const id of kept.keys()) if (!present.has(id)) kept.delete(id);
      if (list.length === 0) {
        release();
        return NONE;
      }
      if (!painter) {
        painter = makePainter(() => {
          painted = null;
          options.invalidate?.();
        });
        if (!painter) {
          unavailable = true;
          return NONE;
        }
      }
      const drawnIds = new Set(list.map((entry) => entry.area.id));
      // Only what is in view is drawn, in a picture of just the part of the view the effects lie in.
      let region: WorldRect | null = null;
      for (const entry of list) {
        if (!intersects(entry.bounds, frame.visible)) continue;
        const x = Math.max(entry.bounds.x, frame.visible.x);
        const y = Math.max(entry.bounds.y, frame.visible.y);
        region = union(region, {
          x, y, width: Math.min(entry.bounds.x + entry.bounds.width, frame.visible.x + frame.visible.width) - x,
          height: Math.min(entry.bounds.y + entry.bounds.height, frame.visible.y + frame.visible.height) - y,
        });
      }
      if (!region || !(region.width > 0) || !(region.height > 0)) {
        // Out of sight: the moment holds, and nothing is drawn or asked for.
        clock.hold();
        return drawnIds;
      }
      const still = reducedMotion();
      const fps = effectFps(quality.fps, cell * frame.zoom);
      clock.setMode(still ? 'poster' : 'play');
      const due = still ? false : clock.tick(now(), fps, () => true);
      playing = !still && fps > 0;
      interval = 1000 / Math.max(fps, 1);
      const seconds = still ? EFFECT_STILL_SECONDS : clock.seconds;
      const width = Math.max(1, Math.min(EFFECTS_MAX_SIDE, Math.round(region.width / frame.pixel / quality.coarseness)));
      const height = Math.max(1, Math.min(EFFECTS_MAX_SIDE, Math.round(region.height / frame.pixel / quality.coarseness)));
      const key = [
        ...list.map(({ area, keep }) => `${area.id} ${area.effect} ${area.color} ${alphaOf(area)} ${area.origin.x} ${area.origin.y} ${area.rings[0]![0]!.x} ${area.rings[0]![0]!.y} ${fnv1a32(keep.built!.key)}`),
        cell, quality.detail, still, region.x, region.y, region.width, region.height, width, height,
      ].join(' ');
      if (!due && painted && painted.key === key && painted.seconds === seconds) {
        surface.image(painted.canvas, region.x, region.y, region.width, region.height, null);
        return drawnIds;
      }
      const effects = list.map(({ area, tint, keep }) => {
        keep.track.at(effectVelocities(area.effect), seconds, keep.drifts);
        return drawOf(keep.built!, area, area.rings[0]![0]!, cell, tint, quality!.detail, keep.drifts, loopTime(seconds), still);
      });
      const paint: EffectsPaint = { area: region, width, height, effects };
      const canvas = painter.paint(paint);
      if (!canvas) {
        painted = null;
        return NONE;
      }
      painted = { canvas, key, seconds };
      surface.image(canvas, region.x, region.y, region.width, region.height, null);
      return drawnIds;
    },
  };
}
