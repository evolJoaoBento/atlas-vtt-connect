/**
 * The scene's weather on the 2D player page: sent with the scene's map (`PlayerMap.weather`, the same four fields the board extras carry), checked on the wire,
 * and drawn by the weather layer through Atlas's shaders into a canvas laid on the page over the tokens and under the fog; nothing is asked for while the scene has none.
 */
import { SCENE_LAYER_ORDER } from '@atlas-vtt/shared/draw';
import { describe, expect, it, vi } from 'vitest';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import type { BoardWeather } from '../../../src/app/online/scene/boardTypes';
import { projectForPlayers as project, type ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import type { PlayerMap } from '../../../src/app/online/scene/sceneTypes';
import { isPlayerSceneBody, isWeather } from '../../../src/app/online/scene/sceneValidation';
import { CameraController } from '../../../src/app/online/view/CameraController';
import { createWeatherLayer, weatherQualityFor, WEATHER_QUALITIES, type WeatherLayerOptions } from '../../../src/app/online/view/layers/weatherLayer';
import type { PlayerLayer } from '../../../src/app/online/view/layers/layerTypes';
import { PlayerViewRenderer } from '../../../src/app/online/view/PlayerViewRenderer';
import type { WeatherPaint, WeatherPainter } from '../../../src/app/online/view/weatherPainter';
import { frame, fakeFrames, RecordingSurface } from './recordingSurface';
import { fakeAssetIds, playerScene, snapshotOf } from './sceneFixtures';

const SNOW: BoardWeather = { kind: 'snow', direction: 90, speed: 0.5, density: 0.6 };
const MAP: PlayerMap = { asset: null, width: 1000, height: 800, cellSize: 70 };
const sceneWith = (weather: BoardWeather | undefined, map: Partial<PlayerMap> = {}) => playerScene({ fog: {}, map: { ...MAP, ...map, ...(weather ? { weather } : {}) } });

const context = (): ProjectionContext => ({
  sceneId: 'scene-1', rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true }, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 },
});
const sent = (weather?: unknown, curtain = false) => project({ ...snapshotOf({ background: 'maps/lair.png' }), ...(weather === undefined ? {} : { weather }) } as never, { ...context(), rules: { ...context().rules, curtain } }, { fog: new Map() } as never);

describe('the weather sent with the scene', () => {
  it('rides the map as Atlas reads it: its kind, wind and density, brought into range', () => {
    expect(sent({ kind: 'rain', direction: -90, speed: 4, density: -2 }).map.weather).toEqual({ kind: 'rain', direction: 270, speed: 1, density: 0 });
    expect(sent({ kind: 'sand' }).map.weather).toEqual({ kind: 'sand', direction: 135, speed: 0.3, density: 0.5 });
  });

  it('is absent for none, for a kind Atlas does not know, and under the curtain', () => {
    for (const saved of [undefined, null, 'snow', [], { kind: 'hail', direction: 0, speed: 0, density: 1 }]) expect(sent(saved).map).not.toHaveProperty('weather');
    expect(sent(SNOW, true).map).not.toHaveProperty('weather');
  });

  it('is checked on the wire: four fields, a short kind, numbers', () => {
    const body = (weather: unknown) => ({ ...playerScene({ map: { ...MAP, weather } as PlayerMap }), fog: undefined, drawings: undefined });
    expect(isPlayerSceneBody(body(SNOW))).toBe(true);
    // A kind this page does not know must not cost the scene (a newer Connect's).
    expect(isPlayerSceneBody(body({ ...SNOW, kind: 'hail' }))).toBe(true);
    for (const bad of [null, 'snow', {}, { ...SNOW, extra: 1 }, { ...SNOW, speed: 'fast' }, { ...SNOW, density: NaN }, { ...SNOW, kind: '' }, { ...SNOW, kind: 'k'.repeat(21) }]) {
      expect(isWeather(bad)).toBe(false);
      expect(isPlayerSceneBody(body(bad))).toBe(false);
    }
  });
});

/** A painter that records what it was asked to paint and answers with a canvas of its own. */
function fakePainter() {
  const paints: WeatherPaint[] = [];
  const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
  let disposed = 0;
  const painter: WeatherPainter = { paint: (paint) => { paints.push({ ...paint, drifts: Float32Array.from(paint.drifts) }); return canvas; }, dispose: () => { disposed++; } };
  return { painter, paints, canvas, disposed: () => disposed };
}

function setup(options: Partial<WeatherLayerOptions> = {}) {
  const made = fakePainter();
  let time = 0;
  let reduced = false;
  let created = 0;
  const layer = createWeatherLayer({
    painter: () => { created++; return options.painter ? options.painter(() => undefined) : made.painter; },
    now: () => time, reducedMotion: () => reduced, quality: () => WEATHER_QUALITIES.high, ...(options.invalidate ? { invalidate: options.invalidate } : {}),
  });
  const surface = new RecordingSurface();
  return { layer, surface, ...made, created: () => created, advance: (ms: number) => { time += ms; }, reduce: (value: boolean) => { reduced = value; } };
}

describe('the weather layer', () => {
  it('asks for nothing while the scene has no weather: no painter, no drawing, no frames', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(sceneWith(undefined)));
    t.layer.draw(t.surface, frame(sceneWith({ ...SNOW, density: 0 })));
    t.layer.draw(t.surface, frame(sceneWith({ ...SNOW, kind: 'hail' as never })));
    expect(t.created()).toBe(0);
    expect(t.surface.calls).toEqual([]);
    expect(t.layer.animating?.()).toBe(false);
  });

  it('draws nothing on a map without a size or a cell', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(sceneWith(SNOW, { width: 0, height: 0 })));
    t.layer.draw(t.surface, frame(sceneWith(SNOW, { cellSize: 0 })));
    expect(t.created()).toBe(0);
  });

  it("paints Atlas's weather over the part of the map in view, in the map's cells, and lays the picture on the surface", () => {
    const t = setup();
    t.layer.draw(t.surface, frame(sceneWith(SNOW), { visible: { x: -100, y: 100, width: 600, height: 500 }, pixel: 0.5 }));
    const [paint] = t.paints;
    expect(paint).toMatchObject({ kind: 'snow', area: { x: 0, y: 100, width: 500, height: 500 }, width: 1000, height: 1000, cell: 70, speed: 0.5, density: 0.6, detail: 2 });
    // Wind: 90 degrees blows to the right of the map.
    expect(paint?.wind[0]).toBeCloseTo(1);
    expect(paint?.wind[1]).toBeCloseTo(0);
    expect(t.surface.ops('image')).toEqual([expect.objectContaining({ image: t.canvas, x: 0, y: 100, width: 500, height: 500 })]);
  });

  it('draws at the quality: half the size on a phone', () => {
    const t = setup();
    const phone = createWeatherLayer({ painter: () => t.painter, quality: () => WEATHER_QUALITIES.balanced });
    phone.draw(t.surface, frame(sceneWith(SNOW), { visible: { x: 0, y: 0, width: 400, height: 200 } }));
    expect(t.paints[0]).toMatchObject({ width: 200, height: 100, detail: 1 });
    expect(weatherQualityFor({ coarsePointer: false })).toBe(WEATHER_QUALITIES.high);
    expect(weatherQualityFor({ coarsePointer: true })).toBe(WEATHER_QUALITIES.balanced);
    expect(weatherQualityFor({ coarsePointer: false, memoryGb: 2 })).toBe(WEATHER_QUALITIES.saver);
    expect(weatherQualityFor({ coarsePointer: false, cores: 2 })).toBe(WEATHER_QUALITIES.saver);
  });

  it('moves on by Atlas clock and keeps asking for frames while it plays, at the quality rate', () => {
    const t = setup();
    const scene = sceneWith({ ...SNOW, kind: 'rain' });
    t.layer.draw(t.surface, frame(scene));
    expect(t.layer.animating?.()).toBe(true);
    expect(t.layer.frameInterval?.()).toBeCloseTo(1000 / 30);
    expect(t.paints[0]?.time).toBe(0);
    t.advance(40);
    t.layer.draw(t.surface, frame(scene));
    expect(t.paints).toHaveLength(2);
    expect(t.paints[1]?.time).toBeCloseTo(0.04);
    // The rain's layers drift with the wind: they have moved from where they started.
    expect(t.paints[1]?.drifts.some((drift) => drift !== 0)).toBe(true);
    expect(t.paints[0]?.drifts.every((drift) => drift === 0)).toBe(true);
  });

  it('lays the same picture on again, not paints it again, while nothing moved and no frame is due', () => {
    const t = setup();
    const scene = sceneWith(SNOW);
    t.layer.draw(t.surface, frame(scene));
    t.layer.draw(t.surface, frame(scene));
    expect(t.paints).toHaveLength(1);
    expect(t.surface.ops('image')).toHaveLength(2);
    // The camera moved: the picture is of another part of the map.
    t.layer.draw(t.surface, frame(scene, { visible: { x: 50, y: 0, width: 600, height: 500 } }));
    expect(t.paints).toHaveLength(2);
  });

  it('paints again for a change of wind, and the drifts go on from where they stood', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(sceneWith(SNOW)));
    t.advance(1000);
    t.layer.draw(t.surface, frame(sceneWith(SNOW)));
    const before = t.paints.at(-1)!.drifts[0]!;
    t.layer.draw(t.surface, frame(sceneWith({ ...SNOW, direction: 270 })));
    expect(t.paints).toHaveLength(3);
    expect(t.paints[2]?.wind[0]).toBeCloseTo(-1);
    expect(t.paints[2]?.drifts[0]).toBeCloseTo(before, 3);
  });

  it('stands still on second 0 under reduced motion, and asks for no frames', () => {
    const t = setup();
    t.reduce(true);
    const scene = sceneWith(SNOW);
    t.layer.draw(t.surface, frame(scene));
    t.advance(5000);
    t.layer.draw(t.surface, frame(scene));
    expect(t.paints).toHaveLength(1);
    expect(t.paints[0]?.time).toBe(0);
    expect(t.paints[0]?.drifts.every((drift) => drift === 0)).toBe(true);
    expect(t.layer.animating?.()).toBe(false);
    expect(t.surface.ops('image')).toHaveLength(2);
  });

  it('holds the moment, and draws nothing, while none of the map is in view', () => {
    const t = setup();
    const scene = sceneWith(SNOW);
    t.layer.draw(t.surface, frame(scene));
    t.layer.draw(t.surface, frame(scene, { visible: { x: 5000, y: 5000, width: 600, height: 500 } }));
    expect(t.paints).toHaveLength(1);
    expect(t.surface.ops('image')).toHaveLength(1);
    expect(t.layer.animating?.()).toBe(false);
  });

  it('frees its painter when the weather goes, and makes one again when it returns; a missing one is not asked for every frame', () => {
    const t = setup();
    t.layer.draw(t.surface, frame(sceneWith(SNOW)));
    t.layer.draw(t.surface, frame(sceneWith(undefined)));
    expect(t.disposed()).toBe(1);
    t.layer.draw(t.surface, frame(sceneWith(SNOW)));
    expect(t.created()).toBe(2);
    t.layer.dispose?.();
    expect(t.disposed()).toBe(2);

    const none = setup({ painter: () => null });
    none.layer.draw(none.surface, frame(sceneWith(SNOW)));
    none.layer.draw(none.surface, frame(sceneWith(SNOW)));
    expect(none.created()).toBe(1);
    expect(none.surface.calls).toEqual([]);
    expect(none.layer.animating?.()).toBe(false);
    // Once it is away and back, it is asked for again.
    none.layer.draw(none.surface, frame(sceneWith(undefined)));
    none.layer.draw(none.surface, frame(sceneWith(SNOW)));
    expect(none.created()).toBe(2);
  });

  it('draws nothing where the painter has nothing to show (a lost context)', () => {
    const t = setup({ painter: () => ({ paint: () => null, dispose: () => undefined }) });
    t.layer.draw(t.surface, frame(sceneWith(SNOW)));
    expect(t.surface.ops('image')).toEqual([]);
  });
});

describe('the weather under the fog', () => {
  function view(weather: PlayerLayer, options: { now?: () => number } = {}) {
    const order: string[] = [];
    const frames = fakeFrames();
    const layers = Object.fromEntries(SCENE_LAYER_ORDER.map((name) => [name, { draw: () => { order.push(name); } }])) as never;
    const camera = new CameraController({ now: () => 0, onChange: () => undefined });
    const surface = new RecordingSurface();
    const renderer = new PlayerViewRenderer({
      surface, camera, images: () => null, layers, weather, requestFrame: frames.request, cancelFrame: frames.cancel, isHidden: () => false, ...options,
    });
    const scene = sceneWith(SNOW);
    camera.setScreen({ width: 800, height: 600 });
    camera.setScene(scene);
    renderer.setSize({ width: 800, height: 600 }, 1);
    renderer.setScene(scene);
    return { order, frames, renderer, surface };
  }

  it('is drawn after the drawings and before the fog, as Atlas stands it', () => {
    const order: string[] = [];
    const t = view({ draw: () => { order.push('weather'); } });
    t.frames.run();
    expect(t.order).toEqual([...SCENE_LAYER_ORDER]);
    expect(order).toEqual(['weather']);
  });

  it('does not take the frame down when it throws: the fog is still drawn, and the camera is set again', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const t = view({ draw: (surface) => { surface.push(1, 1, 0, 1); throw new Error('no weather'); } });
    t.frames.run();
    expect(t.order.at(-1)).toBe('fog');
    expect(t.surface.calls.at(-1)?.op).toBe('camera');
    expect(error).toHaveBeenCalledTimes(1);
    t.renderer.invalidate();
    t.frames.run();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('is told when the view goes (its canvas is freed)', () => {
    const dispose = vi.fn();
    const t = view({ draw: () => undefined, dispose });
    t.renderer.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps the view drawing at its own pace while it plays: a frame waits for its time, and any change draws at once', () => {
    let time = 0;
    let drawn = 0;
    const t = view({ draw: () => { drawn++; }, animating: () => true, frameInterval: () => 100 }, { now: () => time });
    t.frames.run();
    expect(drawn).toBe(1);
    // The next display frames come before the weather's time: nothing is drawn, a frame stays asked for.
    for (const at of [16, 33, 50, 66, 83]) {
      time = at;
      expect(t.frames.pending).toBe(1);
      t.frames.run();
    }
    expect(drawn).toBe(1);
    time = 96;
    t.frames.run();
    expect(drawn).toBe(2);
    // A change in the scene is drawn at the next display frame, not at the weather's.
    t.renderer.invalidate();
    time = 100;
    t.frames.run();
    expect(drawn).toBe(3);
  });

  it('does not slow a view that something else moves (a glide) to the weather pace', () => {
    let time = 0;
    let drawn = 0;
    const layers = Object.fromEntries(SCENE_LAYER_ORDER.map((name) => [name, { draw: () => undefined, ...(name === 'tokens' ? { animating: () => true } : {}) }])) as never;
    const frames = fakeFrames();
    const camera = new CameraController({ now: () => 0, onChange: () => undefined });
    const renderer = new PlayerViewRenderer({
      surface: new RecordingSurface(), camera, images: () => null, layers, weather: { draw: () => { drawn++; }, animating: () => true, frameInterval: () => 100 },
      requestFrame: frames.request, cancelFrame: frames.cancel, isHidden: () => false, now: () => time,
    });
    const scene = sceneWith(SNOW);
    camera.setScreen({ width: 800, height: 600 });
    camera.setScene(scene);
    renderer.setSize({ width: 800, height: 600 }, 1);
    renderer.setScene(scene);
    for (let step = 0; step < 4; step++) { time += 16; frames.run(); }
    expect(drawn).toBe(4);
  });
});
