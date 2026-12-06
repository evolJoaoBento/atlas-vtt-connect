/**
 * The bodies of the kept areas the GM's walls cut (`PlayerScene.cuts`), drawn under the fog as Atlas Online lays them
 * under its lighting: each area as the walls leave it, filled faintly and outlined in its colour, so nothing of a cut
 * shows where the player sees nothing and the walls that cut it stay unsaid. The page has no walls: the outline is the one
 * Tabletop's board told. An area without a cut is drawn whole above the fog with the tools (`toolsLayer.ts`).
 * Shared with the web page; nothing is drawn, nor kept, while the scene tells no cut.
 */
import type { PlayerCuts } from '../../scene/sceneCuts';
import type { ScenePoint } from '../../scene/sceneTypes';
import type { PlayerTools, ToolOverlay } from '../tools/PlayerTools';
import type { ViewSurface } from '../ViewSurface';
import type { PlayerLayer } from './layerTypes';

const FILL_ALPHA = 0.18;
const STROKE_ALPHA = 0.8;
const STROKE_WIDTH = 2;

/** A ring of flat numbers as points of the map. */
function pointsOf(flat: readonly number[]): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (let at = 0; at + 1 < flat.length; at += 2) points.push({ x: flat[at]!, y: flat[at + 1]! });
  return points;
}

export function drawCuts(surface: ViewSurface, templates: ToolOverlay['templates'], cuts: PlayerCuts, zoom: number): void {
  const unit = zoom > 0 ? 1 / zoom : 1;
  for (const template of templates) {
    if (!Object.hasOwn(cuts, template.id)) continue;
    const rings = cuts[template.id]!.map(pointsOf);
    if (rings.length === 0) continue;
    surface.paths(rings, true, { fill: template.color, alpha: FILL_ALPHA });
    surface.paths(rings, true, { stroke: template.color, lineWidth: STROKE_WIDTH * unit, alpha: STROKE_ALPHA });
  }
}

export function createAreasLayer(tools: Pick<PlayerTools, 'overlay'>): PlayerLayer {
  return {
    draw(surface, frame): void {
      const cuts = frame.scene.cuts;
      if (!cuts) return;
      drawCuts(surface, tools.overlay().templates, cuts, frame.zoom);
    },
  };
}
