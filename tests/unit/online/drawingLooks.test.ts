import { describe, expect, it } from 'vitest';
import type { DrawingStroke } from '@atlas-vtt/api-types';
import { projectDrawingShape } from '../../../src/app/online/scene/projectRecords';
import { isDrawingRecords } from '../../../src/app/online/scene/sceneValidation';
import type { PlayerDrawing } from '../../../src/app/online/scene/sceneTypes';
import { createDrawingsLayer } from '../../../src/app/online/view/layers/drawingsLayer';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene } from './sceneFixtures';

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }];
const hole = [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }];
const stroke = (more: Record<string, unknown>): DrawingStroke => ({ id: 'd', kind: 'drawing', timestamp: 1, type: 'pen', points: square, color: '#000000', width: 3, opacity: 1, ...more } as DrawingStroke);

describe("Atlas 0.16's drawings as players get them", () => {
  it('a closed drawing goes with its fill and holes, a line of no width as none; an open one has no fill; a stamp with its turn', () => {
    expect(projectDrawingShape(stroke({ type: 'rectangle', width: 0, fill: 'solid', holes: [hole] }))).toMatchObject({ type: 'rectangle', width: 0, fill: 'solid', holes: [hole] });
    expect(projectDrawingShape(stroke({ fill: 'soft' }))).toMatchObject({ fill: 'soft' });
    const open = projectDrawingShape(stroke({ points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], fill: 'solid' }))!;
    expect([open.fill, open.holes]).toEqual([undefined, undefined]);
    expect(projectDrawingShape(stroke({ type: 'icon', icon: 'pin', points: [{ x: 5, y: 6 }], width: 70, rotation: 45 }))).toMatchObject({ type: 'icon', icon: 'pin', rotation: 45 });
    // A 0.15 drawing: as before, nothing new on it.
    const old = projectDrawingShape(stroke({ points: [{ x: 0, y: 0 }, { x: 9, y: 9 }] }))!;
    expect(['fill', 'holes', 'rotation'].filter((key) => key in old)).toEqual([]);
  });

  it("a drawing on a wall's top goes flat at its height; one on a door's leaf names its door", () => {
    const line = [{ x: 10, y: 50 }, { x: 30, y: 50 }];
    expect(projectDrawingShape(stroke({ points: line, tabletop: { heights: [80, 80], top: true } }))!.wall).toEqual({ heights: [80, 80], normal: { x: 0, y: 0 }, top: true });
    expect(projectDrawingShape(stroke({ points: line, tabletop: { heights: [20, 30], normal: { x: 1, y: 0 }, door: 'door-1' } }))!.wall).toEqual({ heights: [20, 30], normal: { x: 1, y: 0 }, door: 'door-1' });
    const drawing = { type: 'pen', order: 1, points: line, color: '#000000', width: 3, opacity: 1, icon: null };
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [80, 80], normal: { x: 0, y: 0 }, top: true } } })).toBe(true);
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [1, 2], normal: { x: 1, y: 0 }, door: 'door-1' } } })).toBe(true);
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [1, 2], normal: { x: 1, y: 0 }, door: 7 } } })).toBe(false);
  });

  it("a piece Atlas's 2D eraser cut from a wall's drawing goes with its heights worked out again, still on the wall", () => {
    // The original: along the wall (x) at 0, 40, 80, 120, heights 10, 50, 20, 60; its pieces keep that whole extra.
    const extra = { heights: [10, 50, 20, 60], normal: { x: 0, y: 1 }, along: [0, 40, 80, 120] };
    const first = projectDrawingShape(stroke({ points: [{ x: 0, y: 100 }, { x: 40, y: 100 }, { x: 53, y: 100 }], tabletop: extra }))!;
    expect(first.wall!.heights).toEqual([10, 50, 40.3]);
    const second = projectDrawingShape(stroke({ points: [{ x: 67, y: 100 }, { x: 80, y: 100 }, { x: 120, y: 100 }], tabletop: extra }))!;
    expect(second.wall!.heights[0]).toBeCloseTo(29.75, 0);
    expect(second.wall!.heights.slice(1)).toEqual([20, 60]);
    expect(second.wall!.normal).toEqual({ x: 0, y: 1 });
    // One from before `along` was kept: the mean of the original's heights.
    const old = projectDrawingShape(stroke({ points: [{ x: 67, y: 100 }, { x: 80, y: 100 }], tabletop: { heights: [10, 50, 20, 60], normal: { x: 0, y: 1 } } }))!;
    expect(old.wall!.heights).toEqual([35, 35]);
  });

  it("a drawing Tabletop's board painted on a wall goes with each point's height and the face's normal, unsimplified; dashes and arrowheads go too", () => {
    const up = [{ x: 10, y: 50 }, { x: 10, y: 50 }, { x: 10, y: 50 }, { x: 12, y: 50 }];
    const wall = projectDrawingShape(stroke({ points: up, tabletop: { heights: [5, 20, 35, 36], normal: { x: 0, y: 2 } }, dash: 'dotted', ends: 'both' }))!;
    expect(wall.points).toHaveLength(4);
    expect(wall.wall).toEqual({ heights: [5, 20, 35, 36], normal: { x: 0, y: 1 } });
    expect([wall.dash, wall.ends]).toEqual(['dotted', 'both']);
    // Heights that no longer fit and points off the face (a drawing turned in Atlas's 2D map): a drawing like any other.
    const turned = projectDrawingShape(stroke({ points: [{ x: 10, y: 50 }, { x: 14, y: 58 }, { x: 18, y: 66 }, { x: 22, y: 74 }], tabletop: { heights: [5, 20], normal: { x: 0, y: 1 } } }))!;
    expect(turned.wall).toBeUndefined();
    // A closed line has no arrowheads.
    expect(projectDrawingShape(stroke({ ends: 'end' }))!.ends).toBeUndefined();
    const drawing = { type: 'pen', order: 1, points: up, color: '#000000', width: 3, opacity: 1, icon: null };
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [1, 2, 3, 4], normal: { x: 0, y: 1 } }, dash: 'dashed', ends: 'end' } })).toBe(true);
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [1, 2], normal: { x: 0, y: 1 } } } })).toBe(false);
    expect(isDrawingRecords({ a: { ...drawing, wall: { heights: [1, 2, 3, 4], normal: { x: 0, y: 0 } } } })).toBe(false);
    expect(isDrawingRecords({ a: { ...drawing, dash: 'wavy' } })).toBe(false);
  });

  it('a scene with them is well formed; a fill or holes that are none are refused', () => {
    const drawing = (more: Partial<PlayerDrawing> & Record<string, unknown>): PlayerDrawing => ({ type: 'rectangle', order: 1, points: square, color: '#000000', width: 0, opacity: 1, icon: null, ...more } as PlayerDrawing);
    expect(isDrawingRecords({ a: drawing({ fill: 'solid', holes: [hole] }), b: drawing({ type: 'icon', icon: 'pin', rotation: 45 }) })).toBe(true);
    expect(isDrawingRecords({ a: drawing({ fill: 'opaque' } as never) })).toBe(false);
    expect(isDrawingRecords({ a: drawing({ fill: 'solid', holes: [[{ x: 1 }]] } as never) })).toBe(false);
    expect(isDrawingRecords({ a: drawing({ rotation: 'x' } as never) })).toBe(false);
  });

  it("a player's view draws a fill with its holes cut out (wound against the outline, as Atlas's nonzero fill needs), under its line; a pin stamp turned; a line of no width is no line", () => {
    const surface = new RecordingSurface();
    const drawings: Record<string, PlayerDrawing> = {
      box: { type: 'rectangle', order: 1, points: square, color: '#000000', width: 0, opacity: 1, icon: null, fill: 'solid', holes: [hole] },
      soft: { type: 'rectangle', order: 2, points: square, color: '#ff0000', width: 4, opacity: 0.8, icon: null, fill: 'soft' },
      mark: { type: 'icon', order: 3, points: [{ x: 50, y: 50 }], color: '#00ff00', width: 70, opacity: 1, icon: 'pin', rotation: 90 },
    };
    createDrawingsLayer().draw(surface, frame(playerScene({ drawings })));
    expect(surface.calls).toEqual([
      { op: 'paths', paths: [square, [...square].slice(0, 0).concat([...hole].reverse())], closed: true, style: { fill: '#000000', alpha: 1 } },
      { op: 'paths', paths: [square], closed: true, style: { fill: '#ff0000', alpha: 0.2 } },
      { op: 'paths', paths: [square], closed: false, style: { stroke: '#ff0000', lineWidth: 4, alpha: 0.8, round: true } },
      { op: 'push', x: 50, y: 50, rotation: Math.PI / 2, scale: 1 },
      { op: 'pinGlyph', name: 'pin', x: 0, y: 0, size: 70, color: '#00ff00' },
      { op: 'pop' },
    ]);
  });
});
