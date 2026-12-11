import { describe, expect, it } from 'vitest';
import { drawBodies, lyingUnderFog } from '../../../src/app/online/view/layers/areasLayer';
import { drawTools } from '../../../src/app/online/view/tools/toolsLayer';
import type { ToolOverlay } from '../../../src/app/online/view/tools/PlayerTools';
import { RecordingSurface } from './recordingSurface';

const circle = { id: 'a', owner: 'gm', shape: 'circle', start: { x: 0, y: 0 }, end: { x: 70, y: 0 }, color: '#ff2020', kind: 'area' } as const;
const NONE: ToolOverlay = { measure: null, ruler: null, lasers: [], pings: [], templates: [], coneOpening: Math.PI / 2 };

describe('the areas under the fog', () => {
  it('draws an area no wall cut whole, filled and outlined, under the fog', () => {
    const surface = new RecordingSurface();
    drawBodies(surface, [circle], null, 1, Math.PI / 2);
    expect(surface.ops('circle').map(({ style }) => [style.fill ?? null, style.stroke ?? null])).toEqual([['#ff2020', null], [null, '#ff2020']]);
  });

  it('draws a cut area as the walls leave it, and an aura as its own rings', () => {
    const surface = new RecordingSurface();
    const rings = [[{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }]];
    drawBodies(surface, [circle, { ...circle, id: 'b', auraRings: rings }], { a: [[0, 0, 10, 0, 10, 10]] }, 1, Math.PI / 2);
    expect(surface.ops('circle')).toEqual([]);
    expect(surface.ops('paths')).toHaveLength(4);
  });

  it('leaves rulers and a player\'s own template to the tools above the fog', () => {
    expect(lyingUnderFog({ kind: 'area' })).toBe(true);
    expect(lyingUnderFog({ kind: 'spell' })).toBe(true);
    expect(lyingUnderFog({ kind: 'template' })).toBe(false);
    expect(lyingUnderFog({ kind: 'area', ruler: true })).toBe(false);
  });

  it('draws only the label of an area above the fog, never its body', () => {
    const surface = new RecordingSurface();
    drawTools(surface, { ...NONE, templates: [{ ...circle, label: '10ft' }] }, 1);
    expect(surface.ops('circle')).toEqual([]);
    expect(surface.ops('text')).toHaveLength(1);
  });
});

describe('a measure growing in or out', () => {
  const cone = { id: 'c', owner: 'p1', shape: 'cone', start: { x: 100, y: 50 }, end: { x: 240, y: 50 }, color: '#00aaff', label: '10ft' } as const;

  it('is drawn whole, label and all, in a frame scaled about where it starts', () => {
    const plain = new RecordingSurface();
    drawTools(plain, { ...NONE, templates: [cone] }, 1);
    const grown = new RecordingSurface();
    drawTools(grown, { ...NONE, templates: [{ ...cone, grow: 0.9 }] }, 1);
    // The frame takes q to start + 0.9 (q - start): its origin at start (1 - 0.9).
    expect(grown.calls[0]).toEqual({ op: 'push', x: expect.closeTo(10, 10), y: expect.closeTo(5, 10), rotation: 0, scale: 0.9 });
    expect(grown.calls.at(-1)).toEqual({ op: 'pop' });
    expect(grown.calls.slice(1, -1)).toEqual(plain.calls);
  });

  it('draws one at its own size exactly as before, with no frame', () => {
    const surface = new RecordingSurface();
    drawTools(surface, { ...NONE, templates: [cone, { ...cone, id: 'd', grow: 1 }] }, 1);
    expect(surface.ops('push')).toEqual([]);
    expect(surface.ops('pop')).toEqual([]);
  });

  it("grows a ruler's later leg about the ruler's first point", () => {
    const surface = new RecordingSurface();
    const second = { id: 'r:1', owner: 'gm', shape: 'line', start: { x: 70, y: 0 }, end: { x: 70, y: 70 }, color: '#ff0000', ruler: true, grow: 0.5, growAbout: { x: 20, y: 40 } } as const;
    drawTools(surface, { ...NONE, templates: [second] }, 1);
    expect(surface.ops('push')).toEqual([{ op: 'push', x: expect.closeTo(10, 10), y: expect.closeTo(20, 10), rotation: 0, scale: 0.5 }]);
  });

  it('draws a body under the fog, its cut with it, in the same grown frame', () => {
    const cuts = { a: [[0, 0, 10, 0, 10, 10]] };
    const plain = new RecordingSurface();
    drawBodies(plain, [circle], cuts, 1, Math.PI / 2);
    const grown = new RecordingSurface();
    drawBodies(grown, [{ ...circle, start: { x: 30, y: 10 }, grow: 0.96 }], cuts, 1, Math.PI / 2);
    const [push] = grown.ops('push');
    expect(push!.scale).toBe(0.96);
    expect(push!.x).toBeCloseTo(30 * 0.04, 10);
    expect(push!.y).toBeCloseTo(10 * 0.04, 10);
    expect(grown.calls.slice(1, -1)).toEqual(plain.calls);
    expect(grown.calls.at(-1)).toEqual({ op: 'pop' });
  });
});
