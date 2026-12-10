/**
 * The scene's weather (`PlayerMap.weather`: snow, rain, embers, sand, clouds, mist, with its wind and how much of it) over the map,
 * drawn by Atlas's own shaders (`weatherPainter.ts`) into a WebGL canvas that is laid on the 2D canvas over the tokens and drawings and
 * under the fog, where Atlas's players see it (its weather stands over the tokens, under the lighting and the fog): so players see it
 * only where they see the ground, and never over what the fog hides. It is drawn over the part of the map in view only, at the
 * quality's size and frame rate, moves by Atlas's clock and drifts (`MapMotionClock`, `DriftTrack`), and under reduced motion stands still on
 * second 0. A scene with no weather costs the page nothing: no canvas, no context, no frame asked for. Shared with the web page.
 */
import { DriftTrack, MapMotionClock, loopTime, weatherVelocities, windVector, type SceneWeather, type WeatherKind } from '../../../../../packages/atlas-shared/src/index';
import type { BoardWeather } from '../../scene/boardTypes';
import { intersects, type WorldRect } from '../camera';
import { prefersReducedMotion } from '../motion';
import type { ViewSurface } from '../ViewSurface';
import { createWeatherPainter, WEATHER_MAX_SIDE, type WeatherDetail, type WeatherPaint, type WeatherPainter } from '../weatherPainter';
import type { LayerFrame, PlayerLayer } from './layerTypes';

/** The kinds this page draws: one it does not know (a newer Connect's) is no weather. */
const KINDS: readonly WeatherKind[] = ['snow', 'rain', 'embers', 'sand', 'clouds', 'mist'];

/** What the weather costs: how often it moves, how much of its look it draws, and how many device pixels one of its pixels covers (Atlas's `liquidFps` and `liquidDetail`, by the device). */
export interface WeatherQuality {
  fps: number;
  detail: WeatherDetail;
  /** 1 draws it at the canvas's own sharpness, 2 at half the width and height. */
  coarseness: number;
}

export const WEATHER_QUALITIES = {
  high: { fps: 30, detail: 2, coarseness: 1 },
  balanced: { fps: 15, detail: 1, coarseness: 2 },
  saver: { fps: 10, detail: 0, coarseness: 2 },
} as const satisfies Record<string, WeatherQuality>;

/** What a device can be asked for: a phone or tablet (a coarse pointer) draws less; one with little memory or few cores least. */
export function weatherQualityFor(device: { coarsePointer: boolean; memoryGb?: number; cores?: number }): WeatherQuality {
  if ((device.memoryGb !== undefined && device.memoryGb <= 2) || (device.cores !== undefined && device.cores <= 2)) return WEATHER_QUALITIES.saver;
  return device.coarsePointer ? WEATHER_QUALITIES.balanced : WEATHER_QUALITIES.high;
}

export function deviceQuality(): WeatherQuality {
  let coarsePointer = false;
  try {
    coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    coarsePointer = false;
  }
  const memory = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory;
  const cores = typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency;
  return weatherQualityFor({ coarsePointer, ...(memory ? { memoryGb: memory } : {}), ...(cores ? { cores } : {}) });
}

export interface WeatherLayerOptions {
  /** Makes the painter; null where nothing can be drawn. Read when weather first shows, and again each time it comes back. */
  painter?: (restored: () => void) => WeatherPainter | null;
  /** Milliseconds, a clock that moves on; the page's performance clock. */
  now?: () => number;
  reducedMotion?: () => boolean;
  quality?: () => WeatherQuality;
  /** Asks the view for a frame: a lost context that came back has its picture drawn again. */
  invalidate?: () => void;
}

/** What a painted picture stood for: it is laid on again, not drawn again, while none of it changed and the motion has not moved on. */
interface Painted {
  canvas: HTMLCanvasElement;
  key: string;
  seconds: number;
}

/** The weather a layer draws now: the kind this page knows, with something to show and a map to lay it on. */
function drawnWeather(frame: LayerFrame): BoardWeather | null {
  const { map } = frame.scene;
  const weather = map.weather;
  if (!weather || !KINDS.some((kind) => kind === weather.kind) || !(weather.density > 0)) return null;
  return map.cellSize > 0 && Number.isFinite(map.cellSize) && map.width > 0 && map.height > 0 ? weather : null;
}

/** The part of the map in view, or null when none is. */
function areaOf(frame: LayerFrame): WorldRect | null {
  const { map } = frame.scene;
  const { visible } = frame;
  const x = Math.max(0, visible.x);
  const y = Math.max(0, visible.y);
  const right = Math.min(map.width, visible.x + visible.width);
  const bottom = Math.min(map.height, visible.y + visible.height);
  return right > x && bottom > y && intersects({ x: 0, y: 0, width: map.width, height: map.height }, visible) ? { x, y, width: right - x, height: bottom - y } : null;
}

/** A canvas of the page's document (a pop-out window's too). */
function canvasIn(doc: { createElement(tag: 'canvas'): HTMLCanvasElement }): HTMLCanvasElement {
  return doc.createElement('canvas');
}

export function createWeatherLayer(options: WeatherLayerOptions = {}): PlayerLayer {
  const now = options.now ?? ((): number => performance.now());
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion;
  const qualityNow = options.quality ?? deviceQuality;
  const makePainter = options.painter ?? ((restored: () => void): WeatherPainter | null => createWeatherPainter(() => canvasIn(window.document), restored));
  let painter: WeatherPainter | null = null;
  /** The painter was asked for and was none: not asked again until the weather has been away. */
  let unavailable = false;
  let painted: Painted | null = null;
  let clock = new MapMotionClock();
  let track = new DriftTrack(4);
  let trackKind: WeatherKind | null = null;
  let quality: WeatherQuality | null = null;
  const drifts = new Float32Array(8);
  /** Whether the last frame drew moving weather: the view then draws again, at the quality's rate. */
  let playing = false;

  const release = (): void => {
    painter?.dispose();
    painter = null;
    painted = null;
    unavailable = false;
    playing = false;
    clock = new MapMotionClock();
    track = new DriftTrack(4);
    trackKind = null;
  };

  return {
    animating: () => playing,
    frameInterval: () => 1000 / (quality ?? WEATHER_QUALITIES.high).fps,
    dispose: release,
    draw(surface: ViewSurface, frame: LayerFrame): void {
      playing = false;
      const weather = drawnWeather(frame);
      if (!weather) {
        if (painter || unavailable) release();
        return;
      }
      const area = areaOf(frame);
      if (!area) {
        // Out of sight: the moment holds, and nothing is drawn or asked for.
        clock.hold();
        return;
      }
      if (unavailable) return;
      quality ??= qualityNow();
      if (!painter) {
        painter = makePainter(() => {
          painted = null;
          options.invalidate?.();
        });
        if (!painter) {
          unavailable = true;
          return;
        }
      }
      if (trackKind !== weather.kind) {
        // Another kind's patterns are not the old ones moving on: they start where a new weather's would.
        track = new DriftTrack(4);
        trackKind = weather.kind;
      }
      const still = reducedMotion();
      clock.setMode(still ? 'poster' : 'play');
      const due = still ? false : clock.tick(now(), quality.fps, () => true);
      playing = !still;
      const seconds = clock.seconds;
      const width = Math.max(1, Math.min(WEATHER_MAX_SIDE, Math.round(area.width / frame.pixel / quality.coarseness)));
      const height = Math.max(1, Math.min(WEATHER_MAX_SIDE, Math.round(area.height / frame.pixel / quality.coarseness)));
      const key = [weather.kind, weather.direction, weather.speed, weather.density, frame.scene.map.cellSize, quality.detail, area.x, area.y, area.width, area.height, width, height].join(' ');
      if (!due && painted && painted.key === key && painted.seconds === seconds) {
        surface.image(painted.canvas, area.x, area.y, area.width, area.height, null);
        return;
      }
      const sceneWeather: SceneWeather = { kind: weather.kind, direction: weather.direction, speed: weather.speed, density: weather.density };
      const velocities = weatherVelocities(sceneWeather);
      track.at(velocities, seconds, drifts);
      const wind = windVector(weather.direction);
      const paint: WeatherPaint = {
        kind: sceneWeather.kind, area, width, height, cell: frame.scene.map.cellSize, wind: [wind.x, wind.y], speed: weather.speed, density: weather.density,
        detail: quality.detail, drifts, flows: velocities, time: loopTime(seconds),
      };
      const canvas = painter.paint(paint);
      if (!canvas) {
        painted = null;
        return;
      }
      painted = { canvas, key, seconds };
      surface.image(canvas, area.x, area.y, area.width, area.height, null);
    },
  };
}
