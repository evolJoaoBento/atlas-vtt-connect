/**
 * The join page's 2D view with an aura (`PlayerMeasure.aura`) around a token, for a browser test (aura.mjs): the real canvas surface,
 * scene layers and tools layer, with the scene's measures read by `SceneMarks` (which places the aura as Atlas's `placeAura`) the way a
 * session does; no GM.
 */
import { createCanvasSurface } from '../../src/app/online/view/canvasSurface';
import { CameraController } from '../../src/app/online/view/CameraController';
import { createSceneLayers } from '../../src/app/online/view/layers/sceneLayers';
import { PlayerViewRenderer } from '../../src/app/online/view/PlayerViewRenderer';
import { createAreasLayer } from '../../src/app/online/view/layers/areasLayer';
import { createToolsLayer } from '../../src/app/online/view/tools/toolsLayer';
import type { ToolOverlay } from '../../src/app/online/view/tools/PlayerTools';
import type { PlayerMeasure, PlayerScene } from '../../src/app/online/scene/sceneTypes';
import { SceneMarks } from '../../src/app/online/tools/sceneMarks';
import type { MapTemplate } from '../../src/app/online/tools/templates';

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
const marks = new SceneMarks({ templates: (_sceneId, list) => { templates = [...list]; }, spells: () => undefined });

interface Options {
  grid: 'square' | 'hex-horizontal';
  rule: 'equidistant' | 'euclidean';
  snap: boolean;
  tokens: Record<string, { x: number; y: number; size: number }>;
  measures: Record<string, PlayerMeasure>;
}
const sceneOf = (o: Options): PlayerScene => ({
  sceneId: 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70 },
  grid: { type: o.grid, size: 70, offsetX: 0, offsetY: 0, color: null, opacity: 0.4, lineType: 'solid', lineWidth: 1, hexNumbers: null, hexNumberOpacity: null },
  tokens: Object.fromEntries(Object.entries(o.tokens).map(([id, t]) => [id, { ...t, rotation: 0, layer: 0, image: null, ring: '#ffffff', conditions: [], name: null, hp: null, stress: null }])),
  texts: {}, drawings: {}, widgets: [], initiative: null, measures: o.measures, fog: {},
  measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: o.rule, rangeBands: [], coneAngle: 90, snapToGrid: o.snap },
} as unknown as PlayerScene);

const camera = new CameraController({ now: () => performance.now(), onChange: () => renderer.invalidate() });
const renderer = new PlayerViewRenderer({
  surface: surface!, camera, images: () => null, layers: createSceneLayers(),
  bodies: createAreasLayer(tools), overlays: [createToolsLayer(tools)],
  requestFrame: (draw) => requestAnimationFrame(() => draw()), cancelFrame: (handle) => cancelAnimationFrame(handle), isHidden: () => false, now: () => performance.now(),
});
camera.setScreen(SIZE);
renderer.setSize(SIZE, 1);

(window as unknown as { auraTest: unknown }).auraTest = {
  show(options: Options): void {
    const scene = sceneOf(options);
    camera.setScene(scene);
    renderer.setScene(scene);
    marks.scene(scene);
    renderer.invalidate();
  },
  pixels(x: number, y: number, width: number, height: number): number[] {
    return Array.from(canvas.getContext('2d')!.getImageData(x, y, width, height).data);
  },
  templates: () => templates,
  screen: (point: { x: number; y: number }) => camera.toScreen(point),
  ready: true,
};
