/**
 * The join page's 2D view with kept areas the GM's walls cut (`PlayerScene.cuts`), for a browser test (areas.mjs): the real canvas
 * surface, scene layers (the fog among them), areas layer under the fog and tools layer above it, and no GM: the test plays the
 * session's part and the tools' list of templates.
 */
import { createCanvasSurface } from '../../src/app/online/view/canvasSurface';
import { CameraController } from '../../src/app/online/view/CameraController';
import { createAreasLayer } from '../../src/app/online/view/layers/areasLayer';
import { createSceneLayers } from '../../src/app/online/view/layers/sceneLayers';
import { PlayerViewRenderer } from '../../src/app/online/view/PlayerViewRenderer';
import { createToolsLayer } from '../../src/app/online/view/tools/toolsLayer';
import type { ToolOverlay } from '../../src/app/online/view/tools/PlayerTools';
import type { PlayerCuts } from '../../src/app/online/scene/sceneCuts';
import type { PlayerFogOp, PlayerScene } from '../../src/app/online/scene/sceneTypes';
import type { MapTemplate } from '../../src/app/online/tools/templates';

// How many WebGL 2 contexts the page made and how many frames it drew: a scene with no area effect must make no context and draw no frame on its own.
let contexts = 0;
let frames = 0;
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
  if (kind === 'webgl2') {
    contexts++;
    // `?nogl`: a browser without WebGL 2.
    if (location.search.includes('nogl')) return null;
  }
  return (getContext as (...args: unknown[]) => unknown).call(this, kind, ...rest);
} as typeof getContext;

const canvas = document.getElementById('map') as HTMLCanvasElement;
const surface = createCanvasSurface(canvas);
const SIZE = { width: 700, height: 500 };
canvas.width = SIZE.width;
canvas.height = SIZE.height;

let templates: MapTemplate[] = [];
const tools = {
  overlay: (): ToolOverlay => ({ measure: null, ruler: null, lasers: [], pings: [], templates, coneOpening: Math.PI / 2 }),
  isAnimating: () => false,
};
const sceneOf = (cuts: PlayerCuts | null, fog: Record<string, PlayerFogOp>): PlayerScene => ({
  sceneId: 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70 },
  grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0, color: null, opacity: 0.4, lineType: 'solid', lineWidth: 1, hexNumbers: null, hexNumberOpacity: null },
  tokens: {}, texts: {}, drawings: {}, widgets: [], initiative: null, measures: {}, fog,
  measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 90, snapToGrid: true },
  ...(cuts ? { cuts } : {}),
} as unknown as PlayerScene);

const camera = new CameraController({ now: () => performance.now(), onChange: () => renderer.invalidate() });
const renderer = new PlayerViewRenderer({
  surface: surface!, camera, images: () => null, layers: createSceneLayers(),
  bodies: createAreasLayer(tools), overlays: [createToolsLayer(tools)],
  requestFrame: (draw) => requestAnimationFrame(() => { frames++; draw(); }), cancelFrame: (handle) => cancelAnimationFrame(handle), isHidden: () => false, now: () => performance.now(),
});
camera.setScreen(SIZE);
renderer.setSize(SIZE, 1);

(window as unknown as { areasTest: unknown }).areasTest = {
  show(list: MapTemplate[], cuts: PlayerCuts | null, fog: Record<string, PlayerFogOp> = {}): void {
    templates = list;
    const scene = sceneOf(cuts, fog);
    camera.setScene(scene);
    renderer.setScene(scene);
    renderer.invalidate();
  },
  pixels(x: number, y: number, width: number, height: number): number[] {
    return Array.from(canvas.getContext('2d')!.getImageData(x, y, width, height).data);
  },
  contexts: (): number => contexts,
  frames: (): number => frames,
  ready: true,
};
