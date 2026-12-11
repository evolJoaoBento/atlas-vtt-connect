/**
 * The bodies of the kept areas the GM made (`kind` area or spell: the areas Atlas lays under its lighting, auras among
 * them), drawn under the fog as Atlas Online lays them under its lighting: each area filled faintly and outlined in its
 * colour, so nothing of an area shows where the player sees nothing. An area the GM's walls cut (`PlayerScene.cuts`) is
 * drawn as the walls leave it (the page has no walls: the outline is the one Tabletop's board told, moved with its area until a new one comes, `cutShift.ts`), any other whole.
 * An area with an effect (fire, frost, lightning, mist, radiance, shadow) has Atlas's own shader drawn in the place of its
 * flat fill (`effectsLayer.ts`), to the same rings, so the effect is cut by the walls as the body is; without WebGL 2 the
 * area keeps its fill. The labels, the rulers and what a player is placing stay above the fog with the tools
 * (`toolsLayer.ts`), as Atlas keeps them above its lighting. Shared with the web page.
 */
import { readMeasureEffect } from '../../../../../packages/atlas-shared/src/index';
import type { MapTemplate } from '../../tools/templates';
import { growOf, growPivot, templateOutline, templateRings } from '../../tools/templates';
import type { PlayerCuts } from '../../scene/sceneCuts';
import type { ScenePoint } from '../../scene/sceneTypes';
import type { PlayerTools, ToolOverlay } from '../tools/PlayerTools';
import type { ViewSurface } from '../ViewSurface';
import { alphaOf, createEffectsLayer, type EffectArea, type EffectsLayer, type EffectsLayerOptions } from './effectsLayer';
import { createCutShifter } from './cutShift';
import type { LayerFrame, PlayerLayer } from './layerTypes';

const FILL_ALPHA = 0.18;
const STROKE_ALPHA = 0.8;
const STROKE_WIDTH = 2;
const NO_IDS: ReadonlySet<string> = new Set();

/** A ring of flat numbers as points of the map. */
function pointsOf(flat: readonly number[]): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (let at = 0; at + 1 < flat.length; at += 2) points.push({ x: flat[at]!, y: flat[at + 1]! });
  return points;
}

/** Whether the body of `template` lies under the fog: a kept area or spell of the GM's, not a ruler's leg nor a player's template. */
export function lyingUnderFog(template: Pick<MapTemplate, 'kind' | 'ruler'>): boolean {
  return !template.ruler && (template.kind === 'area' || template.kind === 'spell');
}

/**
 * Draws `template` with `draw`, grown as it says (`MapTemplate.grow`): in a frame scaled by its size about where it grows
 * from, as Atlas scales a measure's whole view about its first point (`DrawnMeasure.place`), so its fill, outline, ruler,
 * cut and label shrink and grow together. One at its own size is drawn as it is, with no frame.
 */
export function drawGrown(surface: ViewSurface, template: Pick<MapTemplate, 'start' | 'grow' | 'growAbout'>, draw: () => void): void {
  const grow = growOf(template);
  if (grow === null) {
    draw();
    return;
  }
  // The frame takes q to about + grow * (q - about): its origin at about * (1 - grow), scaled by grow.
  const about = growPivot(template);
  surface.push(about.x * (1 - grow), about.y * (1 - grow), 0, grow);
  try {
    draw();
  } finally {
    surface.pop();
  }
}

/** The bodies of `templates` that lie under the fog: cut ones as the walls leave them, the others whole. The ones in `withEffect` are outlined only: their effect is drawn in the place of the fill. */
export function drawBodies(surface: ViewSurface, templates: ToolOverlay['templates'], cuts: PlayerCuts | null | undefined, zoom: number, coneOpening: number, withEffect: ReadonlySet<string> = NO_IDS): void {
  const unit = zoom > 0 ? 1 / zoom : 1;
  for (const template of templates) {
    if (!lyingUnderFog(template)) continue;
    // Its cut grows with it: the told outline is drawn in the same grown frame as the rest of it.
    drawGrown(surface, template, () => drawBody(surface, template, cuts, unit, coneOpening, !withEffect.has(template.id)));
  }
}

/** One area's body: filled (unless its effect stands in for the fill) and outlined, `unit` world units to a screen pixel. */
function drawBody(surface: ViewSurface, template: ToolOverlay['templates'][number], cuts: PlayerCuts | null | undefined, unit: number, coneOpening: number, filled: boolean): void {
  const fade = alphaOf(template);
  let rings: ScenePoint[][] | null = null;
  if (cuts && Object.hasOwn(cuts, template.id)) rings = cuts[template.id]!.map(pointsOf);
  else if (template.auraRings) rings = template.auraRings;
  else if (template.shape === 'circle') {
    const { start, end, color } = template;
    const radius = Math.hypot(end.x - start.x, end.y - start.y);
    if (filled) surface.circle(start.x, start.y, radius, { fill: color, alpha: FILL_ALPHA * fade });
    surface.circle(start.x, start.y, radius, { stroke: color, lineWidth: STROKE_WIDTH * unit, alpha: STROKE_ALPHA * fade });
    return;
  } else {
    const outline = templateOutline(template, coneOpening);
    if (outline) rings = [outline];
    else {
      surface.paths([[template.start, template.end]], false, { stroke: template.color, lineWidth: 6 * unit, alpha: 0.5 * fade, round: true });
      return;
    }
  }
  if (rings.length === 0) return;
  if (filled) surface.paths(rings, true, { fill: template.color, alpha: FILL_ALPHA * fade });
  surface.paths(rings, true, { stroke: template.color, lineWidth: STROKE_WIDTH * unit, alpha: STROKE_ALPHA * fade });
}

/**
 * The areas with a look this page draws, each to the rings its body has: a cut one as the walls leave it, an aura as it is
 * placed, any other whole. A look is drawn at the area's own size while the area grows in or out (`MapTemplate.grow`):
 * its shape is built once and kept, and rebuilding it every frame of a 220 ms growth would cost more than it shows.
 */
export function effectAreas(templates: ToolOverlay['templates'], cuts: PlayerCuts | null | undefined, coneOpening: number): EffectArea[] {
  const areas: EffectArea[] = [];
  for (const template of templates) {
    if (!lyingUnderFog(template)) continue;
    const effect = readMeasureEffect(template.effect);
    if (!effect) continue;
    const rings = cuts && Object.hasOwn(cuts, template.id) ? cuts[template.id]!.map(pointsOf) : template.auraRings ?? templateRings(template, coneOpening);
    if (!rings || rings.length === 0) continue;
    areas.push({ id: template.id, effect, color: template.color, origin: template.start, rings, alpha: alphaOf(template) });
  }
  return areas;
}

/** The layer of the areas' bodies; `effects` is what draws their looks (the page's own unless told: tests give a fake painter). */
export function createAreasLayer(tools: Pick<PlayerTools, 'overlay'>, effects: EffectsLayer | EffectsLayerOptions = {}): PlayerLayer {
  const looks = 'animating' in effects ? effects : createEffectsLayer(effects);
  // A moved aura's told cut follows it until Tabletop tells the new one (`cutShift.ts`).
  const shifter = createCutShifter();
  return {
    draw(surface: ViewSurface, frame: LayerFrame): void {
      const overlay = tools.overlay();
      const cuts = shifter.resolve(overlay.templates, frame.scene.cuts);
      const drawn = looks.draw(surface, frame, effectAreas(overlay.templates, cuts, overlay.coneOpening));
      drawBodies(surface, overlay.templates, cuts, frame.zoom, overlay.coneOpening, drawn);
    },
    animating: () => looks.animating(),
    frameInterval: () => looks.frameInterval(),
    dispose: () => looks.dispose(),
  };
}
