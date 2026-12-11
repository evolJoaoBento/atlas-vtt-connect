/**
 * The light of kept areas on the 2D player page: a painter (faked here) draws the lights in view under the fog, lights before darknesses;
 * nothing is made while the scene tells none, a still scene is laid on again, a flickering one drawn again at its pace, and where nothing can be drawn nothing is.
 */
import { describe, expect, it } from 'vitest';
import { createAreaLightsLayer, drawOf, type AreaLightsLayerOptions } from '../../../src/app/online/view/layers/areaLightsLayer';
import { WEATHER_QUALITIES } from '../../../src/app/online/view/layers/weatherLayer';
import type { AreaLightsPaint, AreaLightsPainter } from '../../../src/app/online/view/areaLightsPainter';
import { readAreaLights, type PlayerAreaLight } from '../../../src/app/online/scene/sceneAreaLights';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene } from './sceneFixtures';

const lamp = (over: Record<string, unknown> = {}): PlayerAreaLight => readAreaLights([{ id: 'a', x: 100, y: 120, rotation: 0, bright: 70, dim: 140, color: '#ff8800', intensity: 1, animation: 'none', ...over }])![0]!;
const sceneWith = (areaLights: PlayerAreaLight[] | null | undefined) => playerScene({ fog: {}, map: { asset: null, width: 1000, height: 800, cellSize: 70 }, ...(areaLights !== undefined ? { areaLights } : {}) });

function setup(options: Partial<AreaLightsLayerOptions> = {}) {
  const paints: AreaLightsPaint[] = [];
  let disposed = 0;
  let created = 0;
  const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
  const painter: AreaLightsPainter = { paint: (paint) => { paints.push(paint); return canvas; }, dispose: () => { disposed++; } };
  let time = 0;
  let reduced = false;
  const layer = createAreaLightsLayer({
    painter: () => { created++; return options.painter ? options.painter(() => undefined) : painter; },
    now: () => time, reducedMotion: () => reduced, quality: () => WEATHER_QUALITIES.high,
  });
  const surface = new RecordingSurface();
  return { layer, surface, paints, canvas, created: () => created, disposed: () => disposed, advance: (ms: number) => { time += ms; }, reduce: (value: boolean) => { reduced = value; } };
}

describe('what is drawn', () => {
  it('hands the rings of an outline light to the painter', () => {
    const rings = [[-50, -50, 120, -50, 120, 120, -50, 120]];
    expect(drawOf(lamp({ area: [0, 0, 70, 0, 70, 70], reachRings: rings }), 0, true).rings).toEqual(rings);
    expect(drawOf(lamp(), 0, true)).not.toHaveProperty('rings');
  });

  it('makes nothing while the scene has no area light: no painter, no frame asked for', () => {
    const { layer, surface, created } = setup();
    for (const areaLights of [undefined, null, []]) layer.draw(surface, frame(sceneWith(areaLights)));
    expect(created()).toBe(0);
    expect(surface.ops('image')).toEqual([]);
    expect(layer.animating?.()).toBe(false);
  });

  it('draws the lights in view in one picture laid over the box they reach, lights before darknesses', () => {
    const { layer, surface, paints, canvas } = setup();
    layer.draw(surface, frame(sceneWith([lamp({ id: 'dark', bright: 0, dim: 50, darkness: true }), lamp({ id: 'lit' })])));
    expect(paints).toHaveLength(1);
    expect(paints[0]!.lights.map((light) => light.darkness)).toEqual([false, true]);
    const [image] = surface.ops('image');
    expect(image!.image).toBe(canvas);
    expect([image!.x, image!.y, image!.width, image!.height]).toEqual([-40, -20, 280, 280]);
  });

  it('leaves out a light out of view, and draws nothing when none is in view', () => {
    const { layer, surface, paints } = setup();
    layer.draw(surface, frame(sceneWith([lamp({ x: 5000 })]), { visible: { x: 0, y: 0, width: 500, height: 500 } }));
    expect(paints).toEqual([]);
    layer.draw(surface, frame(sceneWith([lamp({ x: 5000 }), lamp({ id: 'near' })]), { visible: { x: 0, y: 0, width: 500, height: 500 } }));
    expect(paints[0]!.lights).toHaveLength(1);
  });

  it('lays a still scene on again without drawing it again, and draws it again when it changes', () => {
    const { layer, surface, paints } = setup();
    const scene = sceneWith([lamp()]);
    layer.draw(surface, frame(scene));
    layer.draw(surface, frame(scene));
    expect(paints).toHaveLength(1);
    expect(surface.ops('image')).toHaveLength(2);
    layer.draw(surface, frame(sceneWith([lamp({ color: '#00ff00' })])));
    expect(paints).toHaveLength(2);
  });

  it('draws a flickering light again as its clock moves, and stands still under reduced motion', () => {
    const { layer, surface, paints, advance, reduce } = setup();
    const scene = sceneWith([lamp({ animation: 'torch' })]);
    layer.draw(surface, frame(scene));
    expect(layer.animating?.()).toBe(true);
    layer.draw(surface, frame(scene));
    expect(paints).toHaveLength(1);
    advance(100);
    layer.draw(surface, frame(scene));
    expect(paints).toHaveLength(2);
    expect(paints[1]!.lights[0]!.intensity).not.toBe(paints[0]!.lights[0]!.intensity);
    reduce(true);
    layer.draw(surface, frame(scene));
    expect(layer.animating?.()).toBe(false);
    expect(paints[2]!.lights[0]!.intensity).toBe(1);
  });

  it('a steady light does not ask for frames, and a darkness never flickers', () => {
    const { layer, surface } = setup();
    layer.draw(surface, frame(sceneWith([lamp(), lamp({ id: 'd', bright: 0, darkness: true, animation: 'torch' })])));
    expect(layer.animating?.()).toBe(false);
  });

  it('lets go of the painter once the lights are gone, and when disposed', () => {
    const { layer, surface, created, disposed } = setup();
    layer.draw(surface, frame(sceneWith([lamp()])));
    layer.draw(surface, frame(sceneWith(null)));
    expect(disposed()).toBe(1);
    layer.draw(surface, frame(sceneWith([lamp()])));
    expect(created()).toBe(2);
    layer.dispose?.();
    expect(disposed()).toBe(2);
  });

  it('draws nothing where nothing can be drawn, and does not ask again until the lights have been away', () => {
    let asked = 0;
    const { layer, surface } = setup({ painter: () => { asked++; return null; } });
    layer.draw(surface, frame(sceneWith([lamp()])));
    layer.draw(surface, frame(sceneWith([lamp()])));
    expect(surface.ops('image')).toEqual([]);
    expect(asked).toBe(1);
    layer.draw(surface, frame(sceneWith(null)));
    layer.draw(surface, frame(sceneWith([lamp()])));
    expect(asked).toBe(2);
  });
});

describe('a light as it is drawn', () => {
  it('turns degrees to the world angle (0 faces up), keeps the bright range within the dim one, and carries the beam and the outline', () => {
    const beam = drawOf(lamp({ rotation: 90, angle: 60, innerAngle: 20 }), 0, true);
    expect(beam.facing).toBeCloseTo(0, 10);
    expect([beam.angle, beam.inner]).toEqual([Math.PI / 3, (20 * Math.PI) / 180]);
    expect(drawOf(lamp(), 0, true).inner).toBe(-1);
    expect(drawOf(lamp({ animation: 'torch', bright: 140 }), 777, false).bright).toBeLessThanOrEqual(140);
    expect(drawOf(lamp({ area: [0, 0, 70, 0, 70, 70] }), 0, true).outline).toEqual([0, 0, 70, 0, 70, 70]);
    const dark = drawOf(lamp({ bright: 0, dim: 50, darkness: true }), 0, true);
    expect([dark.darkness, dark.tint]).toEqual([true, [0, 0, 0]]);
  });
});
