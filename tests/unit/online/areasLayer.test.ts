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
