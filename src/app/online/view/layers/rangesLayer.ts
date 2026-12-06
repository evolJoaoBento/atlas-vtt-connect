/**
 * The GM's range marks (`PlayerScene.ranges`: the rings of Ranges, the range check) over the scene, as Atlas Online's
 * players' picture shows them (`RemoteRanges`): the rings shaped by the reader's own grid (the outline of the cells within
 * reach, or a circle where tokens stand anywhere), each in its own colour or the GM's, named on Atlas's label; the check a
 * dashed line from the edge of one token's space to the other's with the distance it was told. Atlas's own outline and
 * line (`rangeOutline`, `rangeCheck`), nothing worked out here but the drawing. Nothing is drawn, nor kept, without marks.
 * Shared with the web page.
 */
import { outlinePointAt, rangeCheckLine, rangeOutline, type TokenGrid } from '../../../../../packages/atlas-shared/src/index';
import type { PlayerScene, ScenePoint } from '../../scene/sceneTypes';
import type { ViewSurface } from '../ViewSurface';
import { drawLabel, MEASURE_ACCENT } from '../tools/toolsLayer';
import type { OverlayLayer } from './layerTypes';

/** Where the first ring's label stands on its ring (up and to the right), and how much further round each next ring's: Atlas's `FIRST_LABEL` and `LABEL_STEP`, so neighbouring labels stand apart. */
const FIRST_LABEL = -Math.PI / 3;
const LABEL_STEP = (24 * Math.PI) / 180;
const RING_WIDTH = 2;
const RING_ALPHA = 0.95;
const CHECK_WIDTH = 2;
/** Atlas's dash and gap, in screen pixels. */
const DASH = [5, 7] as const;
/** The check's label stands this many screen pixels above its line. */
const CHECK_LABEL_LIFT = 14;

/** The grid the marks are shaped by: the scene's own (or its cell size), tokens standing anywhere where the GM's board says so or the scene's Snap is off. */
export function rangeGridOf(scene: PlayerScene, loose: boolean): TokenGrid {
  const grid = scene.grid;
  return {
    type: grid?.type ?? 'square', size: grid?.size ?? scene.map.cellSize, offsetX: grid?.offsetX ?? 0, offsetY: grid?.offsetY ?? 0,
    snapToGrid: !loose && scene.measurement.snapToGrid,
  };
}

/** Atlas's `Point` is a stub type here: what the outline and line hold are points of the map. */
const asPoint = (point: unknown): ScenePoint => point as ScenePoint;

export function createRangesLayer(): OverlayLayer {
  return {
    animating: () => false,
    draw(surface: ViewSurface, frame): void {
      const ranges = frame.scene.ranges;
      if (!ranges) return;
      const { scene, zoom } = frame;
      const grid = rangeGridOf(scene, ranges.loose === true);
      if (!(grid.size > 0)) return;
      const accent = ranges.color ?? MEASURE_ACCENT;
      const px = 1 / (zoom > 0 ? zoom : 1);
      if (ranges.rings) {
        const { at, rings } = ranges.rings;
        rings.forEach((ring, index) => {
          const outline = rangeOutline(at, ring.reach, grid, scene.measurement.diagonalRule);
          if (!outline) return;
          const color = ring.color ?? accent;
          if (outline.kind === 'cells') surface.paths(outline.loops.map((loop) => loop.map(asPoint)), true, { stroke: color, lineWidth: RING_WIDTH * px, alpha: RING_ALPHA });
          else surface.circle(asPoint(outline.centre).x, asPoint(outline.centre).y, outline.radius, { stroke: color, lineWidth: RING_WIDTH * px, alpha: RING_ALPHA });
          drawLabel(surface, ring.label, asPoint(outlinePointAt(outline, FIRST_LABEL + index * LABEL_STEP)), zoom, frame.dark ?? true);
        });
      }
      if (ranges.check) {
        const { from, to, text } = ranges.check;
        const found = rangeCheckLine(from, to, grid);
        const line = found ? { from: asPoint(found.from), to: asPoint(found.to) } : null;
        const color = accent;
        if (line) surface.paths([[line.from, line.to]], false, { stroke: color, lineWidth: CHECK_WIDTH * px, dash: [DASH[0] * px, DASH[1] * px] });
        const beside = line ? { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 } : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
        drawLabel(surface, text, { x: beside.x, y: beside.y - CHECK_LABEL_LIFT * px }, zoom, frame.dark ?? true);
      }
    },
  };
}
