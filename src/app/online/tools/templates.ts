/**
 * Templates: an area a player leaves on the map (the Template tool: a line, a circle, a square or a cone), and every
 * other area of the scene as the 2D views draw it. They are Atlas's kept measures (`objects.measures`), which reach
 * players in the scene; `MapTemplate` is one of them as a view draws it (`sceneMeasures.ts`). A player asks to place
 * or remove one of their own with `map-template`. Each lies as Atlas shapes it (`shapedArea`): a circle around its
 * first point, a cone from it, a square from the middle of its near side, a line as wide as it says. Shared by the GM,
 * the join page and Obsidian.
 */
import { DEFAULT_CONE_END, shapedArea, type ShapedArea } from '../../../../packages/atlas-shared/src/index';
import type { ScenePoint } from '../scene/sceneTypes';

export const TEMPLATE_LIMITS = {
  /** Templates one player may have on a scene. */
  perPlayer: 10,
  /** Templates on one scene. */
  perScene: 40,
  /** Template changes a player may ask for per second. */
  perSecond: 4,
  idLength: 40,
} as const;

export const TEMPLATE_SHAPES = ['line', 'circle', 'square', 'cone'] as const;
export type TemplateShape = typeof TEMPLATE_SHAPES[number];

export interface MapTemplate {
  /** The measure's id in Atlas (a kept ruler's legs: its id, a colon and the leg's number). */
  id: string;
  /** The player who made it (their session id); `gm` for the GM's and Atlas's own. */
  owner: string;
  shape: TemplateShape;
  start: ScenePoint;
  end: ScenePoint;
  /** `#rrggbb`: its own colour, else the accent. */
  color: string;
  /** A line's width, map pixels. */
  width?: number;
  /** A leg of a kept ruler: a thin line, no area. */
  ruler?: true;
  /** What the measure is: a player's template, a kept spell (the 3D board draws its shape itself), or an area made in Atlas. */
  kind?: 'template' | 'spell' | 'area';
  /** Atlas's look of the area. */
  effect?: string;
  /** An area that walls do not stop (Atlas's `walls: false`): the 3D board draws it whole. */
  uncut?: true;
  /** An aura's own shape (Atlas's `placeAura`: a stepped square on cells, a ring of hexes), drawn in place of the circle; `start` is the token's middle, `end` on the outline. */
  auraRings?: ScenePoint[][];
  /** How much of the area shows, 0 to 1 (Atlas fades a measure in and out): its body and its effect fade with it; whole when absent. */
  alpha?: number;
  /**
   * Its size as a share of its own while it comes and goes (Atlas grows a measure in from 0.9 and shrinks it to 0.96 as
   * it leaves), scaled about where it starts: its `start` (an aura's token), or `growAbout` when that is elsewhere (a
   * kept ruler's later legs, which grow about the ruler's first point). Everything of it is drawn so, its label too;
   * whole when absent.
   */
  grow?: number;
  /** Where it grows about when that is not its `start`: a kept ruler's first point, for its later legs. */
  growAbout?: ScenePoint;
}

/** Where `template` grows about (`grow`): its `growAbout`, else its start, as Atlas's measure grows about its first point. */
export function growPivot(template: Pick<MapTemplate, 'start' | 'growAbout'>): ScenePoint {
  return template.growAbout ?? template.start;
}

/** Its `grow` when that is a real size other than whole; null when it is drawn at its own size. */
export function growOf(template: Pick<MapTemplate, 'grow'>): number | null {
  const { grow } = template;
  return typeof grow === 'number' && Number.isFinite(grow) && grow > 0 && grow !== 1 ? grow : null;
}

const isCoordinate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e7;
const isPoint = (value: unknown): value is ScenePoint => typeof value === 'object' && value !== null
  && isCoordinate((value as ScenePoint).x) && isCoordinate((value as ScenePoint).y);

export function isTemplateShape(value: unknown): value is TemplateShape {
  return typeof value === 'string' && (TEMPLATE_SHAPES as readonly string[]).includes(value);
}

export function isTemplateId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= TEMPLATE_LIMITS.idLength && /^[\w-]+$/.test(value);
}

/** A template a player asks to place: shape and its two points. */
export function isTemplateDraft(value: { shape?: unknown; start?: unknown; end?: unknown }): value is { shape: TemplateShape; start: ScenePoint; end: ScenePoint } {
  return isTemplateShape(value.shape) && isPoint(value.start) && isPoint(value.end);
}

/** The area of an aura's outline: its rings, a point in it when an odd number of them wind round it. */
function outlineArea(rings: ScenePoint[][], origin: ScenePoint): ShapedArea {
  const contains = (point: { x: number; y: number }): boolean => {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      }
    }
    return inside;
  };
  let reach = 0;
  for (const ring of rings) for (const corner of ring) reach = Math.max(reach, Math.hypot(corner.x - origin.x, corner.y - origin.y));
  return { origin, towards: { x: 1, y: 0 }, reach, rings, contains } as unknown as ShapedArea;
}

/** The area of a template as Atlas shapes it; null for a ruler's leg, and for one without a size. */
function areaOf(template: Pick<MapTemplate, 'shape' | 'start' | 'end' | 'width' | 'ruler' | 'auraRings'>, coneAngleRadians: number): ShapedArea | null {
  if (template.ruler) return null;
  if (template.auraRings) return outlineArea(template.auraRings, template.start);
  return shapedArea(
    { shape: template.shape, points: [template.start, template.end], ...(template.width !== undefined ? { width: template.width } : {}) },
    { coneAngle: (coneAngleRadians * 180) / Math.PI, coneEnd: DEFAULT_CONE_END, lineWidth: template.width ?? 0 },
  );
}

function toSegment(point: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const run = dx * dx + dy * dy;
  const along = run === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / run));
  return Math.hypot(point.x - (a.x + along * dx), point.y - (a.y + along * dy));
}

/** Whether a world point lies on a template: in its area, or within `slack` world units of its edge (of the line, for a ruler's leg). */
export function templateContains(template: MapTemplate, point: ScenePoint, coneAngleRadians: number, slack: number): boolean {
  const area = areaOf(template, coneAngleRadians);
  if (!area) return toSegment(point, template.start, template.end) <= slack;
  if (area.contains(point)) return true;
  if (!(slack > 0)) return false;
  if (template.shape === 'circle' && !template.auraRings) return Math.hypot(point.x - template.start.x, point.y - template.start.y) <= area.reach + slack;
  // Atlas's own points are untyped in the shared copy.
  const rings = area.rings as ReadonlyArray<readonly ScenePoint[]>;
  return rings.some((ring) => ring.some((corner, index) => toSegment(point, corner, ring[(index + 1) % ring.length]!) <= slack));
}

/** The closed outline of a square, a cone or a line with a width; null for a circle (drawn as one) and a ruler's leg (a line). */
export function templateOutline(template: Pick<MapTemplate, 'shape' | 'start' | 'end' | 'width' | 'ruler'>, coneAngle: number): ScenePoint[] | null {
  if (template.shape === 'circle') return null;
  const ring = areaOf(template, coneAngle)?.rings[0] as readonly ScenePoint[] | undefined;
  return ring ? ring.map((corner) => ({ x: corner.x, y: corner.y })) : null;
}

/** The rings of a template's area as Atlas shapes it, a circle's too (what an effect is drawn to); null for a ruler's leg and one without a size. */
export function templateRings(template: Pick<MapTemplate, 'shape' | 'start' | 'end' | 'width' | 'ruler' | 'auraRings'>, coneAngle: number): ScenePoint[][] | null {
  const rings = areaOf(template, coneAngle)?.rings as ReadonlyArray<readonly ScenePoint[]> | undefined;
  return rings ? rings.map((ring) => ring.map((corner) => ({ x: corner.x, y: corner.y }))) : null;
}

/** The two points a template's size is measured between: a line's or cone's length, a circle's radius, a square's side. */
export function templateSpan(template: Pick<MapTemplate, 'shape' | 'start' | 'end'>): [ScenePoint, ScenePoint] {
  return [template.start, template.end];
}

/** Where a template's size label sits: a circle's middle, a square's or a line's midpoint, two thirds along a cone. */
export function templateLabelAt(template: Pick<MapTemplate, 'shape' | 'start' | 'end'>): ScenePoint {
  const { start, end } = template;
  if (template.shape === 'circle') return { x: start.x, y: start.y };
  const share = template.shape === 'cone' ? 2 / 3 : 1 / 2;
  return { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share };
}
