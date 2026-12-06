/**
 * The join page's 2D view with the GM's range marks (`PlayerScene.ranges`), for a browser test (ranges.mjs): the real canvas surface, scene
 * layers and ranges layer, a map with a grid, and no GM: the test plays the session's part.
 */
import { createCanvasSurface } from '../../src/app/online/view/canvasSurface';
import { CameraController } from '../../src/app/online/view/CameraController';
import { createRangesLayer } from '../../src/app/online/view/layers/rangesLayer';
import { createSceneLayers } from '../../src/app/online/view/layers/sceneLayers';
import { PlayerViewRenderer } from '../../src/app/online/view/PlayerViewRenderer';
import type { PlayerRanges } from '../../src/app/online/scene/sceneRanges';
import type { PlayerScene } from '../../src/app/online/scene/sceneTypes';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const surface = createCanvasSurface(canvas);
const SIZE = { width: 700, height: 500 };
canvas.width = SIZE.width;
canvas.height = SIZE.height;

const sceneOf = (ranges: PlayerRanges | null, snap: boolean): PlayerScene => ({
  sceneId: 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70 },
  grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0, color: null, opacity: 0.4, lineType: 'solid', lineWidth: 1, hexNumbers: null, hexNumberOpacity: null },
  tokens: {}, texts: {}, drawings: {}, widgets: [], initiative: null, measures: {}, fog: {},
  measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 90, snapToGrid: snap },
  ...(ranges ? { ranges } : { ranges: null }),
} as unknown as PlayerScene);

let drawn = 0;
const camera = new CameraController({ now: () => performance.now(), onChange: () => renderer.invalidate() });
const rangesLayer = createRangesLayer();
const renderer = new PlayerViewRenderer({
  surface: surface!, camera, images: () => null, layers: createSceneLayers(),
  overlays: [{ ...rangesLayer, draw: (target, frame) => { drawn++; rangesLayer.draw(target, frame); } }],
  requestFrame: (draw) => requestAnimationFrame(() => draw()), cancelFrame: (handle) => cancelAnimationFrame(handle), isHidden: () => false, now: () => performance.now(),
});
camera.setScreen(SIZE);
renderer.setSize(SIZE, 1);

(window as unknown as { rangesTest: unknown }).rangesTest = {
  show(ranges: PlayerRanges | null, snap = true): void {
    const scene = sceneOf(ranges, snap);
    camera.setScene(scene);
    renderer.setScene(scene);
  },
  drawn: (): number => drawn,
  dispose: (): void => renderer.dispose(),
  pixels(x: number, y: number, width: number, height: number): number[] {
    return Array.from(canvas.getContext('2d')!.getImageData(x, y, width, height).data);
  },
  ready: true,
};
