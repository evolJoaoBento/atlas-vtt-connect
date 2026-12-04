/**
 * The join page's 2D view with the scene's weather, for a browser test (weather.mjs): the real canvas surface, scene layers and
 * weather layer (Atlas's shaders in a WebGL canvas of their own), a map with a fogged corner, and no GM: the test plays the session's part.
 */
import { createCanvasSurface } from '../../src/app/online/view/canvasSurface';
import { CameraController } from '../../src/app/online/view/CameraController';
import { createSceneLayers } from '../../src/app/online/view/layers/sceneLayers';
import { createWeatherLayer, WEATHER_QUALITIES } from '../../src/app/online/view/layers/weatherLayer';
import { PlayerViewRenderer } from '../../src/app/online/view/PlayerViewRenderer';
import type { BoardWeather } from '../../src/app/online/scene/boardTypes';
import type { PlayerScene } from '../../src/app/online/scene/sceneTypes';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const surface = createCanvasSurface(canvas);
const SIZE = { width: 480, height: 360 };
canvas.width = SIZE.width;
canvas.height = SIZE.height;
const params = new URLSearchParams(location.search);

const sceneOf = (weather: BoardWeather | null, fogged: boolean): PlayerScene => ({
  sceneId: 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70, ...(weather ? { weather } : {}) }, grid: null, tokens: {}, texts: {}, drawings: {}, widgets: [], initiative: null, measurements: [],
  fog: fogged ? { f1: { type: 'rectangle', order: 1, x: 700, y: 0, width: 700, height: 1000, erase: false } } : {},
} as unknown as PlayerScene);

let drawn = 0;
const camera = new CameraController({ now: () => performance.now(), onChange: () => renderer.invalidate() });
const layer = createWeatherLayer({ quality: () => (params.get('quality') === 'saver' ? WEATHER_QUALITIES.saver : WEATHER_QUALITIES.high), invalidate: () => renderer.invalidate() });
const renderer = new PlayerViewRenderer({
  surface: surface!, camera, images: () => null, layers: createSceneLayers(), weather: { ...layer, draw: (target, frame) => { drawn++; layer.draw(target, frame); } },
  requestFrame: (draw) => requestAnimationFrame(() => draw()), cancelFrame: (handle) => cancelAnimationFrame(handle), isHidden: () => false, now: () => performance.now(),
});
camera.setScreen(SIZE);
renderer.setSize(SIZE, 1);

(window as unknown as { weatherTest: unknown }).weatherTest = {
  show(weather: BoardWeather | null, fogged = true): void {
    const scene = sceneOf(weather, fogged);
    camera.setScene(scene);
    renderer.setScene(scene);
  },
  drawn: (): number => drawn,
  dispose: (): void => renderer.dispose(),
  /** The page's pixels (RGBA) of a rectangle in canvas pixels. */
  pixels(x: number, y: number, width: number, height: number): number[] {
    const context = canvas.getContext('2d')!;
    return Array.from(context.getImageData(x, y, width, height).data);
  },
  ready: true,
};
