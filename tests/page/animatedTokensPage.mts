/**
 * The join page's 2D view with animated token art, for a browser test (animatedTokens.mjs): the real canvas surface, scene
 * layers and the page's own image decoder, a map of grey with a row of tokens, and no GM: the test plays the session's part.
 */
import { createCanvasSurface } from '../../src/app/online/view/canvasSurface';
import { CameraController } from '../../src/app/online/view/CameraController';
import { createSceneLayers } from '../../src/app/online/view/layers/sceneLayers';
import { PlayerViewRenderer } from '../../src/app/online/view/PlayerViewRenderer';
import type { AssetMime } from '../../src/app/online/assets/assetIds';
import type { DecodedImage } from '../../src/app/online/assets/AssetLoader';
import type { PlayerScene } from '../../src/app/online/scene/sceneTypes';
import { decodeImage } from '../../online-client/imageDecoder.mts';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const surface = createCanvasSurface(canvas);
const SIZE = { width: 480, height: 200 };
canvas.width = SIZE.width;
canvas.height = SIZE.height;

/** The decoded images by id: what the loader would give. */
const images = new Map<string, DecodedImage>();
let drawn = 0;
const camera = new CameraController({ now: () => performance.now(), onChange: () => renderer.invalidate() });
const layers = createSceneLayers();
const renderer = new PlayerViewRenderer({
  surface: surface!, camera, images: (id: string | null) => (id === null ? null : images.get(id) ?? null),
  layers: { ...layers, tokens: { ...layers.tokens, draw: (target, frame) => { drawn++; layers.tokens.draw(target, frame); } } },
  requestFrame: (draw) => requestAnimationFrame(() => draw()), cancelFrame: (handle) => cancelAnimationFrame(handle), isHidden: () => false, now: () => performance.now(),
});
camera.setScreen(SIZE);
renderer.setSize(SIZE, 1);

const sceneOf = (tokens: Array<{ id: string; image: string; video?: string }>): PlayerScene => ({
  sceneId: 's1', map: { asset: null, width: 480, height: 200, cellSize: 100 }, grid: null,
  tokens: Object.fromEntries(tokens.map((token, index) => [token.id, { x: 80 + index * 160, y: 100, size: 1, rotation: 0, layer: 0, image: token.image, ...(token.video ? { video: token.video } : {}), ring: null, conditions: [], name: null, hp: null, stress: null }])),
  texts: {}, drawings: {}, widgets: [], initiative: null, measurements: [], fog: {},
} as unknown as PlayerScene);

(window as unknown as { tokensTest: unknown }).tokensTest = {
  /** Decodes `url`'s bytes as the page does, under `id`. */
  async load(id: string, url: string, mime: AssetMime): Promise<boolean> {
    const decoded = await decodeImage(await (await fetch(url)).arrayBuffer(), mime);
    if (decoded) images.set(id, decoded);
    return decoded !== null;
  },
  /** What a decoded image is: a canvas (an animated picture), a video, a bitmap or an image element. */
  kind(id: string): string {
    const image = images.get(id)?.image;
    return !image ? 'none' : 'videoWidth' in image ? 'video' : image instanceof HTMLCanvasElement ? 'canvas' : 'still';
  },
  video(id: string): { paused: boolean; time: number; muted: boolean; loop: boolean } | null {
    const image = images.get(id)?.image;
    return image && 'videoWidth' in image ? { paused: image.paused, time: image.currentTime, muted: image.muted, loop: image.loop } : null;
  },
  show(tokens: Array<{ id: string; image: string; video?: string }>): void {
    const scene = sceneOf(tokens);
    camera.setScene(scene);
    renderer.setScene(scene);
  },
  drawn: (): number => drawn,
  dispose: (): void => { renderer.dispose(); for (const image of images.values()) image.release(); images.clear(); },
  /** The page's pixels (RGBA) of a rectangle in canvas pixels. */
  pixels(x: number, y: number, width: number, height: number): number[] {
    return Array.from(canvas.getContext('2d')!.getImageData(x, y, width, height).data);
  },
  ready: true,
};
