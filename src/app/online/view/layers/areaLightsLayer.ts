/**
 * The light of the kept areas the GM made (Atlas 0.19's "Gives light") and their magical darknesses, drawn under the fog beside the areas'
 * bodies (`PlayerScene.areaLights`, `sceneAreaLights.ts`): a light brightens the map towards its colour over its two ranges, fading out at the
 * dim radius as Atlas's lights do, flickering with its animation; a darkness lays black within its radius. One WebGL canvas (`areaLightsPainter.ts`)
 * holds them all, laid over the part of the view they reach. Atlas's darkness over the map (the fog, from its own lighting, which counts these
 * lights) still decides what players see; this is only the light's own picture, and it lies under that fog, so it never shows what the fog hides.
 *
 * What it does not match, on purpose: no wall shadows (the page has no walls: a light shines through them, but only where the fog shows
 * players the ground, and the fog is Atlas's, walls and all), no ambient (the page draws the map at full brightness, so a light tints it
 * rather than adds to a dark floor), no bounce or halo, no brightest-light ceiling, a beam's own lit space left out, a darkness is drawn
 * after every light instead of by the list's priority, and a torch's flicker is a smooth stand-in for Atlas's random walk. Nothing is made while
 * the scene has no area light: no canvas, no context, no frame asked for. Without WebGL 2 nothing is drawn. Shared with the web page.
 */
import type { PlayerAreaLight } from '../../scene/sceneAreaLights';
import { intersects, type WorldRect } from '../camera';
import { darknessRim, flickerOf, isAnimated, lightBounds, STEADY, tintOf } from '../areaLightMath';
import { createAreaLightsPainter, LIGHTS_MAX_SIDE, type AreaLightsPainter, type LightDraw } from '../areaLightsPainter';
import { prefersReducedMotion } from '../motion';
import { deviceQuality, type WeatherQuality } from './weatherLayer';
import type { LayerFrame, PlayerLayer } from './layerTypes';
import type { ViewSurface } from '../ViewSurface';
import { lightingConstants } from '../../../../../packages/atlas-shared/src/index';

const DEGREE = Math.PI / 180;

export interface AreaLightsLayerOptions {
  /** Makes the painter; null where nothing can be drawn. Read when a light first shows, and again each time one comes back. */
  painter?: (restored: () => void) => AreaLightsPainter | null;
  /** Milliseconds, a clock that moves on; the page's performance clock. */
  now?: () => number;
  reducedMotion?: () => boolean;
  quality?: () => WeatherQuality;
  /** Asks the view for a frame: a lost context that came back has its picture drawn again. */
  invalidate?: () => void;
}

/** A light as it is drawn at `ms` (`steady`: no flicker). */
export function drawOf(light: PlayerAreaLight, ms: number, steady: boolean): LightDraw {
  const flicker = steady ? STEADY : flickerOf(light.animation, light.id, ms);
  const bright = Math.min(light.dim, light.bright * flicker.radiusScale);
  return {
    x: light.x, y: light.y, bright, dim: light.dim,
    tint: light.darkness ? [0, 0, 0] : tintOf(light.color),
    intensity: light.intensity * flicker.intensity,
    darkness: light.darkness === true, rim: darknessRim(light.dim),
    facing: (light.rotation - 90) * DEGREE,
    angle: light.angle !== undefined ? light.angle * DEGREE : 0,
    inner: light.innerAngle !== undefined ? light.innerAngle * DEGREE : -1,
    outline: light.area ?? [],
    ...(light.reach ? { reach: light.reach } : {}),
    ...(light.reachRings ? { rings: light.reachRings } : {}),
  };
}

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

/** A painted picture: laid on again, not drawn again, while none of what it stood for changed. */
interface Painted { canvas: HTMLCanvasElement; key: string }

export function createAreaLightsLayer(options: AreaLightsLayerOptions = {}): PlayerLayer {
  const now = options.now ?? ((): number => performance.now());
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion;
  const qualityNow = options.quality ?? deviceQuality;
  const makePainter = options.painter ?? ((restored: () => void): AreaLightsPainter | null => createAreaLightsPainter(() => canvasIn(window.document), restored));
  let painter: AreaLightsPainter | null = null;
  let unavailable = false;
  let painted: Painted | null = null;
  let playing = false;
  let quality: WeatherQuality | null = null;

  const release = (): void => {
    painter?.dispose();
    painter = null;
    painted = null;
    unavailable = false;
    playing = false;
  };

  return {
    animating: () => playing,
    frameInterval: () => lightingConstants.FLICKER_INTERVAL_MS,
    dispose: release,
    draw(surface: ViewSurface, frame: LayerFrame): void {
      playing = false;
      const told = frame.scene.areaLights;
      if (!told || told.length === 0) {
        if (painter || unavailable) release();
        return;
      }
      if (unavailable) return;
      quality ??= qualityNow();
      // Only the lights in view are drawn, in a picture of just the part of the view they reach.
      let region: WorldRect | null = null;
      const inView: PlayerAreaLight[] = [];
      for (const light of told) {
        const box = lightBounds(light);
        if (!intersects(box, frame.visible)) continue;
        inView.push(light);
        const x = Math.max(box.x, frame.visible.x);
        const y = Math.max(box.y, frame.visible.y);
        region = union(region, { x, y, width: Math.min(box.x + box.width, frame.visible.x + frame.visible.width) - x, height: Math.min(box.y + box.height, frame.visible.y + frame.visible.height) - y });
      }
      if (!region || !(region.width > 0) || !(region.height > 0)) return;
      const steady = reducedMotion();
      const moving = !steady && inView.some((light) => !light.darkness && isAnimated(light.animation));
      playing = moving;
      const stamp = moving ? Math.floor(now() / lightingConstants.FLICKER_INTERVAL_MS) : 0;
      const width = Math.max(1, Math.min(LIGHTS_MAX_SIDE, Math.round(region.width / frame.pixel / quality.coarseness)));
      const height = Math.max(1, Math.min(LIGHTS_MAX_SIDE, Math.round(region.height / frame.pixel / quality.coarseness)));
      const key = `${JSON.stringify(inView)} ${steady} ${stamp} ${region.x} ${region.y} ${region.width} ${region.height} ${width} ${height}`;
      if (painted && painted.key === key) {
        surface.image(painted.canvas, region.x, region.y, region.width, region.height, null);
        return;
      }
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
      const ms = now();
      // Lights first, darknesses over them.
      const draws = [...inView.filter((light) => !light.darkness), ...inView.filter((light) => light.darkness)].map((light) => drawOf(light, ms, steady));
      const canvas = painter.paint({ area: region, width, height, lights: draws });
      if (!canvas) {
        painted = null;
        return;
      }
      painted = { canvas, key };
      surface.image(canvas, region.x, region.y, region.width, region.height, null);
    },
  };
}
