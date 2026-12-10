/**
 * Draws the presented scene on a `ViewSurface`: one layer per Atlas layer, in Atlas's
 * order (`SCENE_LAYER_ORDER`). It draws at most once per animation frame and only after
 * something changed (scene, camera, images, size), keeps drawing while the camera
 * glides, and draws nothing while the page is hidden. Frames and visibility are injected,
 * so tests drive it. Shared with the web page.
 */
import { SCENE_LAYER_ORDER, type SceneLayer } from '@atlas-vtt/shared/draw';
import { sceneWorldBounds } from '../preview/previewLayout';
import type { PlayerScene } from '../scene/sceneTypes';
import { visibleArea, type ScreenSize, type WorldRect } from './camera';
import type { CameraController } from './CameraController';
import { NO_TOKEN_OVERLAY, type ImageLookup, type LayerFrame, type ModelLookup, type OverlayLayer, type PlayerLayer, type TokenOverlay } from './layers/layerTypes';
import type { ViewSurface } from './ViewSurface';

/** Outside the map Atlas's canvas is black. */
export const VIEW_BACKGROUND = '#000000';
/** Phones draw at most two device pixels per CSS pixel: sharper costs more than it shows. */
export const PHONE_PIXEL_RATIO_CAP = 2;
/** A frame this much earlier than a slow animation's interval is drawn: display frames fall on a grid, not on the interval. */
const PACE_SLACK_MS = 5;
/** World area drawn beyond the screen's edges, in CSS pixels, so shapes crossing the edge are drawn whole. */
const VISIBLE_MARGIN = 64;

/** The ratio to draw at: the device's, capped on phones (a coarse primary pointer). */
export function pixelRatioFor(deviceRatio: number, coarsePointer: boolean): number {
  const ratio = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  return coarsePointer ? Math.min(PHONE_PIXEL_RATIO_CAP, ratio) : ratio;
}

export interface PlayerViewRendererOptions {
  surface: ViewSurface;
  camera: CameraController;
  images: ImageLookup;
  /** The minis' models (GLB bytes); without it no mini is drawn. */
  models?: ModelLookup;
  /** One per Atlas layer (`createSceneLayers()` on the page); a new Atlas layer fails the build until it has one. */
  layers: Record<SceneLayer, PlayerLayer>;
  /** The scene's weather: drawn over the drawings and under the fog, as Atlas's players see it (`createWeatherLayer`); none without it. */
  weather?: PlayerLayer;
  /** The bodies of the areas the walls cut (`createAreasLayer`): drawn under the fog and the weather, so they show only where the player sees; none without it. */
  bodies?: PlayerLayer;
  /** The light the GM's kept areas give (`createAreaLightsLayer`): drawn under the fog with the bodies, so it shows only where the player sees; none without it. */
  lights?: PlayerLayer;
  /** Drawn over the scene and its fog, in order: the player's tools. */
  overlays?: readonly OverlayLayer[];
  requestFrame(draw: () => void): number;
  cancelFrame(handle: number): void;
  isHidden(): boolean;
  /** The clock (ms) that paces a slow animation (the weather): without it every frame is drawn. */
  now?(): number;
  /** Whether the page is in a dark theme; the token and ruler labels follow it as Atlas's do. Dark when unset. */
  isDark?(): boolean;
}

export class PlayerViewRenderer {
  private scene: PlayerScene | null = null;
  private screen: ScreenSize = { width: 0, height: 0 };
  private ratio = 1;
  private bounds: WorldRect | null = null;
  private overlay: TokenOverlay = NO_TOKEN_OVERLAY;
  private frame: number | null = null;
  private disposed = false;
  private overlayFailed = false;
  private weatherFailed = false;
  /** Until this time (`options.now`) a frame asked for only to keep a slow animation going waits: it is drawn when it has passed. */
  private pacedUntil = 0;
  /** Layers whose failure was already logged, so a broken one does not flood the console. */
  private readonly failed = new Set<string>();

  constructor(private readonly options: PlayerViewRendererOptions) {}

  setScene(scene: PlayerScene | null): void {
    this.scene = scene;
    this.bounds = scene ? sceneWorldBounds(scene) : null;
    this.request();
  }

  /** This player's token moves: the ring on their tokens and where dragged ones are drawn. */
  setOverlay(overlay: TokenOverlay): void {
    this.overlay = overlay;
    this.request();
  }

  /** The canvas's CSS size and the pixel ratio to draw at. */
  setSize(screen: ScreenSize, ratio: number): void {
    this.screen = { width: screen.width, height: screen.height };
    this.ratio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    this.request();
  }

  /** The camera moved or images arrived or went: draw again. */
  invalidate(): void {
    this.request();
  }

  /** The page was shown or hidden; once shown, what changed meanwhile is drawn. */
  visibilityChanged(): void {
    this.request();
  }

  dispose(): void {
    this.disposed = true;
    if (this.frame !== null) this.options.cancelFrame(this.frame);
    this.frame = null;
    for (const name of SCENE_LAYER_ORDER) this.options.layers[name].dispose?.();
    this.options.weather?.dispose?.();
    this.options.bodies?.dispose?.();
    this.options.lights?.dispose?.();
  }

  /** Draws one frame now. */
  draw(): void {
    const { surface, camera, layers } = this.options;
    const width = Math.max(1, Math.round(this.screen.width * this.ratio));
    const height = Math.max(1, Math.round(this.screen.height * this.ratio));
    surface.begin(width, height, VIEW_BACKGROUND);
    const scene = this.scene;
    if (!scene || this.screen.width <= 0 || this.screen.height <= 0) return;
    const view = camera.current();
    const scale = view.zoom * this.ratio;
    surface.setCamera(scale, width / 2 - view.centerX * scale, height / 2 - view.centerY * scale);
    const frame: LayerFrame = {
      scene,
      images: this.options.images,
      ...(this.options.models ? { models: this.options.models } : {}),
      visible: visibleArea(view, { width: this.screen.width + 2 * VISIBLE_MARGIN, height: this.screen.height + 2 * VISIBLE_MARGIN }),
      zoom: view.zoom,
      pixel: 1 / scale,
      bounds: this.bounds,
      overlay: this.overlay,
      dark: this.options.isDark?.() ?? true,
    };
    // A layer that throws must not hide the others, least of all the fog (drawn last): failing
    // open would show players what the GM hides. The camera is set again to drop any unmatched push.
    for (const name of SCENE_LAYER_ORDER) {
      // Under the fog, which hides what the players have not seen from it too.
      if (name === 'fog') {
        const reset = (): void => surface.setCamera(scale, width / 2 - view.centerX * scale, height / 2 - view.centerY * scale);
        this.drawUnderFog(this.options.bodies, 'bodies', surface, frame, reset);
        this.drawUnderFog(this.options.lights, 'lights', surface, frame, reset);
        this.drawWeather(surface, frame, reset);
      }
      try {
        layers[name].draw(surface, frame);
      } catch (error) {
        if (!this.failed.has(name)) {
          this.failed.add(name);
          console.error(`[Atlas online] the ${name} layer failed to draw`, error);
        }
        // Without its fog the frame would show what the GM hides: fail closed with a blank view.
        if (name === 'fog' && Object.keys(scene.fog).length > 0) {
          surface.begin(width, height, VIEW_BACKGROUND);
          return;
        }
        surface.setCamera(scale, width / 2 - view.centerX * scale, height / 2 - view.centerY * scale);
      }
    }
    // Above the fog, as Atlas draws its measurements and lasers.
    for (const overlay of this.options.overlays ?? []) {
      try {
        overlay.draw(surface, frame);
      } catch (error) {
        if (!this.overlayFailed) {
          this.overlayFailed = true;
          console.error('[Atlas online] a tool overlay failed to draw', error);
        }
      }
    }
  }

  /** Draws what lies under the fog beside the scene's layers (the areas' bodies): its failure hides nothing from the players, so the frame goes on without it. */
  private drawUnderFog(layer: PlayerLayer | undefined, name: string, surface: ViewSurface, frame: LayerFrame, resetCamera: () => void): void {
    if (!layer) return;
    try {
      layer.draw(surface, frame);
    } catch (error) {
      if (!this.failed.has(name)) {
        this.failed.add(name);
        console.error(`[Atlas online] the ${name} layer failed to draw`, error);
      }
      resetCamera();
    }
  }

  /** Draws the weather under the fog: its failure hides nothing from the players, so the frame goes on without it. */
  private drawWeather(surface: ViewSurface, frame: LayerFrame, resetCamera: () => void): void {
    const layer = this.options.weather;
    if (!layer) return;
    try {
      layer.draw(surface, frame);
    } catch (error) {
      if (!this.weatherFailed) {
        this.weatherFailed = true;
        console.error('[Atlas online] the weather layer failed to draw', error);
      }
      // A layer that throws may leave a local frame pushed: the camera is set again.
      resetCamera();
    }
  }

  /** Something changed: the frame is drawn at the next display frame, never held back. */
  private request(): void {
    this.pacedUntil = 0;
    this.schedule();
  }

  private schedule(): void {
    if (this.disposed || this.frame !== null || this.options.isHidden()) return;
    this.frame = this.options.requestFrame(() => {
      this.frame = null;
      // Hidden since the request: skip; visibilityChanged draws what changed once shown.
      if (this.disposed || this.options.isHidden()) return;
      // Only a slow animation asked for this frame, and its time has not come.
      if (this.pacedUntil > 0 && this.options.now && this.options.now() < this.pacedUntil) {
        this.schedule();
        return;
      }
      this.draw();
      // A glide moves the camera every frame until it arrives; a slow animation (the weather) is drawn at its own pace.
      const gap = this.animationGap();
      if (gap === null) return;
      this.pacedUntil = gap > 0 && this.options.now ? this.options.now() + gap - PACE_SLACK_MS : 0;
      this.schedule();
    });
  }

  /** Null when nothing moves; 0 when a frame is wanted at every display frame; else the longest a frame may wait (ms). */
  private animationGap(): number | null {
    if (this.options.camera.isMoving() || (this.options.overlays ?? []).some((overlay) => overlay.animating())) return 0;
    let gap: number | null = null;
    const layers = [...SCENE_LAYER_ORDER.map((name) => this.options.layers[name]), ...(this.options.weather ? [this.options.weather] : []), ...(this.options.bodies ? [this.options.bodies] : []), ...(this.options.lights ? [this.options.lights] : [])];
    for (const layer of layers) {
      if (layer.animating?.() !== true) continue;
      const wanted = layer.frameInterval?.() ?? 0;
      gap = gap === null ? wanted : Math.min(gap, wanted);
    }
    return gap;
  }
}
