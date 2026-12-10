/**
 * What online players receive of the presented scene. Shared with the web
 * player page, so this file imports nothing but a type. Every field is `T | null`, never
 * optional: JSON drops `undefined`, and both sides compare by value.
 */
import type { PlayerAreaLight } from './sceneAreaLights';
import type { PlayerCuts } from './sceneCuts';
import type { PlayerRanges } from './sceneRanges';
import type { TabletopExtra } from '../../../../packages/atlas-host/src/spellMeasure';
import type { BoardFogLook, BoardWeather } from './boardTypes';

export interface ScenePoint {
  x: number;
  y: number;
}

export interface MapSize {
  width: number;
  height: number;
}

export interface PlayerMap {
  /** The background as an asset id; null without one. */
  asset: string | null;
  /** The loaded background's size in world pixels; 0 × 0 without one. */
  width: number;
  height: number;
  /** Grid cell size in world pixels, sent even when the grid is hidden so tokens keep their size. */
  cellSize: number;
  /**
   * Where the image goes when Atlas aligned it turned or shifted (`mapPlacement.ts`): its unit square in the world, as a
   * canvas matrix. Absent when the image just fills the width and height, so a page that does not know it draws that.
   */
  matrix?: readonly [number, number, number, number, number, number];
  /** An animated map's video (an asset id), played over its still `asset` by a view that can; absent for any other map. */
  video?: string;
  /** The liquids of the map, drawn over its image and under the grid and the fog; absent without any, and from an older GM. */
  liquids?: readonly PlayerLiquid[];
  /** The picture the GM's fog wears (Atlas 0.22's fog look), by asset id; absent for plain fog, and from an older GM. */
  fogLook?: BoardFogLook;
  /** The scene's weather (Atlas 0.22), drawn over the map and under the fog; absent for none, under the curtain, and from an older GM. */
  weather?: BoardWeather;
}

/** Water, lava or acid on the map (Atlas 0.10): an outline with holes, and the colours Atlas draws it in. */
export interface PlayerLiquid {
  liquid: 'water' | 'lava' | 'acid';
  polygon: ScenePoint[];
  holes?: ScenePoint[][];
  /** `#rrggbb` each: the liquid's surface, its depths and the glint on it. */
  colors: { surface: string; deep: string; glint: string };
}

export const PLAYER_GRID_TYPES = ['square', 'hex-horizontal', 'hex-vertical'] as const;
export type PlayerGridType = typeof PLAYER_GRID_TYPES[number];
export const PLAYER_GRID_LINES = ['solid', 'dashed', 'dotted'] as const;
export type PlayerGridLine = typeof PLAYER_GRID_LINES[number];
/** The formats a player before Atlas 0.5.1 reads, and only on hex grids (`PlayerGrid.hexNumbers`). */
export const PLAYER_HEX_NUMBERS = ['column-row', 'sequential'] as const;
export type PlayerHexNumbers = typeof PLAYER_HEX_NUMBERS[number];
/** Every format Atlas numbers cells in, as `CellNumberFormat`: the projection and `playerCellNumbers` assign one to the other, so the compiler keeps them equal. */
export const PLAYER_CELL_NUMBERS = ['column-row', 'sequential', 'letter-number'] as const;
export type PlayerCellNumbers = typeof PLAYER_CELL_NUMBERS[number];

export interface PlayerGrid {
  type: PlayerGridType;
  size: number;
  offsetX: number;
  offsetY: number;
  color: string | null;
  opacity: number;
  lineType: PlayerGridLine;
  lineWidth: number;
  /**
   * The cell numbers as a player before Atlas 0.5.1 reads them: on a hex grid in a format it
   * knows, else null. Newer players read `cellNumbers`.
   */
  hexNumbers: PlayerHexNumbers | null;
  hexNumberOpacity: number | null;
  /** How the player window numbers the cells, on any grid; absent from a GM before Atlas 0.5.1, which sent `hexNumbers` only. */
  cellNumbers?: PlayerCellNumbers | null;
  cellNumberOpacity?: number | null;
}

/** The HP and stress bars of a GM before Atlas 0.5, still validated and never read: bars are `PlayerResource` now. */
export interface PlayerLegacyBar {
  current: number;
  max: number;
}

/**
 * One resource bar as the player window draws it, and no more: no name, no numbers (the window
 * shows none to players) and the share in hundredths. The colour is the one the window shows,
 * warning tints included. Bars come in the order the window stacks them, from the token's bottom edge.
 */
export interface PlayerResource {
  /** `#rrggbb`. */
  color: string;
  /** How much of the bar is filled, from 0 to 1. */
  share: number;
  /** The window darkens this bar: a resource that defeats the token is spent. At most one bar per token. */
  spent: boolean;
  /**
   * The bar's numbers, which show on it while the token is hovered or selected, as on Atlas's own scene
   * (`ResourceBarLabel`); absent from an older GM, and where the GM shows the bar without them. A static resource
   * shows only its maximum (`fixed`).
   */
  current?: number;
  max?: number;
  fixed?: boolean;
  /**
   * The GM shows the number alone: no bar is drawn, the number always shows, and only it is sent: `current`, or a
   * static resource's `max`.
   */
  bar?: false;
}

/**
 * A resource in a wheel socket (2 to 5) as the player window draws it beside the token: a ring gauge in its colour with
 * its number in the middle (`ResourceWheelView`). The window shows players these numbers, so they are sent as they are.
 */
export interface PlayerWheel {
  /** Its socket: 2 and 3 on the token's right, 4 and 5 on its left, the first of a side the upper one. */
  slot: number;
  /** `#rrggbb`. */
  color: string;
  /**
   * Its numbers; both absent where the GM shows the wheel without them, which then has `share`, and only the one shown
   * (`current`, or a static resource's `max`) where the GM shows the number alone (`ring: false`).
   */
  current?: number;
  max?: number;
  /** How full the wheel is, from 0 to 1, where the GM shows it without its numbers (and so without segments). */
  share?: number;
  /** A static resource: a whole ring around its maximum. */
  fixed: boolean;
  /** The GM shows the number alone: no ring is drawn. */
  ring?: false;
}

export interface PlayerCondition {
  id: string;
  /** The number of a valued condition; null when the token stores none. */
  value: number | null;
  /** The collection's name for it ("Frightened"); absent from an older GM or for a condition the collection no longer defines. */
  name?: string;
  /** Its colour, `#rrggbb`; absent as `name` is. */
  color?: string;
  /** Its badge's glyph, one of Atlas's widget icons; absent when it has none (the badge shows the name's initial). */
  icon?: string;
}

/** The two sides of a fight by sides, as `InitiativeSide` (a parity test keeps them equal). */
export const PLAYER_SIDES = ['players', 'opponents'] as const;
export type PlayerSide = typeof PLAYER_SIDES[number];

/** A 3D mini standing on a token (the Tabletop extension's): its GLB, its size on the token's footprint and its turn. */
export interface PlayerMini {
  /** The GLB's fingerprint; null while the GM is still working it out. */
  asset: string | null;
  /** 1 fills the token's footprint. */
  scale: number;
  /** Degrees, on top of the token's own rotation. */
  turn: number;
}

export interface PlayerToken {
  x: number;
  y: number;
  /** Size in cells, as `BaseToken.size`. */
  size: number;
  rotation: number;
  layer: number;
  image: string | null;
  /**
   * A video token's art itself (an asset id), played over its still `image` by a view that can; absent for any other token
   * and from an older GM. At most `MAX_TOKEN_VIDEOS` distinct videos go in a scene.
   */
  video?: string;
  /** Ring colour; null when the token shows no ring. */
  ring: string | null;
  conditions: PlayerCondition[];
  name: string | null;
  /** Always null since Atlas 0.5; older players still require the field. */
  hp: PlayerLegacyBar | null;
  /** Always null since Atlas 0.5; older players still require the field. */
  stress: PlayerLegacyBar | null;
  /** The bars the window draws on the token; absent from a GM of an older version, which sent none. */
  resources?: PlayerResource[];
  /** The wheels the window draws beside the token, in socket order; absent when it has none or from an older GM. */
  wheels?: PlayerWheel[];
  /** The window greys the token out and marks it with a skull: a resource that defeats it is spent, whether players see that resource or not. */
  downed?: boolean;
  /** The side the list by sides puts this combatant under; sent only for a token with an initiative entry while the list is by sides. */
  side?: PlayerSide;
  /**
   * The number on Atlas's instance badge, counted among the look-alikes (same art) players see; sent only while two or
   * more are in view and the map shows badges.
   */
  instance?: number;
  /** The map's ring size setting, which scales the ring and what sits on it; sent only when it is not 1. */
  ringScale?: number;
  /** The 3D mini standing on the token; sent only for a token that has one. An older player ignores it. */
  mini?: PlayerMini;
  /** How high the token stands over its level's floor, in game units (Atlas 0.15's `elevation`, read with `tokenHeight`); sent only when not 0. */
  elevation?: number;
  /**
   * How far the token moves in one move, in game units, as the GM's Atlas reads it (`tokenSpeed`). Sent only for a
   * token on the players' side (Atlas's `sideOf`), and only where the measurement carries movement steps: Atlas shows
   * players the reading against a speed for their own tokens only.
   */
  speed?: number;
}

/** A fog operation with its drag offset applied and its points simplified. */
export type PlayerFogOp =
  | { type: 'brush'; erase: boolean; order: number; radius: number; points: ScenePoint[] }
  | { type: 'lasso'; erase: boolean; order: number; points: ScenePoint[] }
  | { type: 'rectangle'; erase: boolean; order: number; x: number; y: number; width: number; height: number };

export const PLAYER_TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export type PlayerTextAlign = typeof PLAYER_TEXT_ALIGNS[number];

export interface PlayerText {
  x: number;
  y: number;
  text: string;
  fontSize: number;
  fontFamily: string;
  color: string;
  backgroundColor: string | null;
  padding: number;
  borderRadius: number;
  opacity: number;
  width: number | null;
  height: number | null;
  align: PlayerTextAlign;
  bold: boolean;
  italic: boolean;
  rotation: number;
  scale: number;
}

export const PLAYER_DRAWING_TYPES = ['pen', 'eraser', 'line', 'rectangle', 'circle', 'icon'] as const;
export type PlayerDrawingType = typeof PLAYER_DRAWING_TYPES[number];

export interface PlayerDrawing {
  type: PlayerDrawingType;
  order: number;
  points: ScenePoint[];
  color: string;
  /** 0 (Atlas 0.16): a fill without a line. */
  width: number;
  opacity: number;
  icon: string | null;
  /** Atlas 0.16: a closed drawing's inside, in its colour (soft: a quarter of it); absent for none. */
  fill?: 'solid' | 'soft';
  /** Atlas 0.16: rings cut out of the fill. */
  holes?: ScenePoint[][];
  /** Atlas 0.16: a stamp's turn, degrees clockwise on screen. */
  rotation?: number;
  /** Atlas 0.16: its place in the one order of drawings (`order` there), before the time drawn; absent: 0. */
  stack?: number;
  /** Atlas 0.16: on the map's own layer, under the grid and the tokens; absent: above the tokens. */
  layer?: 'map';
  /** Atlas 0.19: its line dashed or dotted; absent: whole. */
  dash?: 'dashed' | 'dotted';
  /** Atlas 0.19: arrowheads at its end or at both ends (an open line); absent: none. */
  ends?: 'end' | 'both';
  /**
   * Painted on an upright face on Tabletop's 3D board (a wall, a raised shape's side): each point's height above the
   * floor and the way the face looks on the map (the record's `tabletop` field). Its points are then sent as they are,
   * one height each; a 2D view draws it as Atlas does, a line along the foot of its face.
   */
  /** Flat on a wall's top (`top`, its normal none), or painted on a door's leaf where it stands shut (`door`, the door's id). */
  wall?: { heights: number[]; normal: ScenePoint; top?: true; door?: string };
}

export const PLAYER_WIDGET_TYPES = ['counter', 'clock', 'timer'] as const;
export type PlayerWidgetType = typeof PLAYER_WIDGET_TYPES[number];

export interface PlayerWidget {
  id: string;
  type: PlayerWidgetType;
  label: string;
  icon: string;
  /** Counters and clocks: the count; timers: the remaining seconds. */
  value: number;
}

export interface PlayerInitiativeEntry {
  id: string;
  /**
   * The combatant's token. Empty (or absent) for a combatant without one (Atlas 0.18: a player at the table, an enemy added
   * by name), which carries its `side` and `image` instead: the GM sends an empty id because an older page requires text
   * there (`entryTokenId` reads both). Always a token's id from an older GM.
   */
  tokenId?: string;
  /**
   * Always 0 since Atlas 0.18: the players' list shows art only, and initiative numbers, cards dealt and sides' rolls
   * stay on the GM's screen. The field stays because older pages require a number; the order is the entries' order.
   */
  initiative: number;
  name: string | null;
  /** Always null since Atlas 0.5; older players still require the field. */
  hp: PlayerLegacyBar | null;
  /** How full the bar after the name is (the token's `hp` resource, where players see it); null without one. Absent from an older GM. */
  hpShare?: number | null;
  /** By sides the turn belongs to a side, so this is always false there. */
  isActive: boolean;
  /** The combatant does not act in the running round; the window fades it. Absent from an older GM. */
  sitsOut?: true;
  /** The combatant delayed its turn (Atlas 0.9): the window lists it apart, under "Delayed", with no turn. Never sent by sides. Absent from an older GM. */
  delayed?: true;
  /** The combatant has no number yet: the window shows a dash. Never sent since Atlas 0.18, whose players' list shows no numbers; an older GM's page still reads it. */
  awaiting?: true;
  /** Only without a `tokenId`: the side it is listed on (a player at the table on `players`, an enemy on `opponents`); a named side is `sideId`. */
  side?: PlayerSide;
  /** Only without a `tokenId`: its art, as the id the page loads an image by (a token's `image`); null where it has none or the image is not ready. */
  image?: string | null;
  /**
   * The named side (not `players` or `opponents`) the list by sides files the combatant under; sent only by sides, and
   * only for a named side. Its token's `side` then reads `opponents`, as an older page knows no other. Absent from an older GM.
   */
  sideId?: string;
}

/** One side of the list by sides, in the order the sides act (Atlas Online's own list). */
export interface PlayerSideRow {
  id: string;
  name: string;
  /** This round's roll. Never sent since Atlas 0.18 (a side's roll stays on the GM's screen); an older GM sends it, and the page does not draw it. */
  roll?: number;
  /**
   * Where the collection rolls for the order: the group this side acts in, counted from 0 in the order the sides act.
   * Sides with an equal roll share a group and act together; the number itself is not told. Absent without rolls and from an older GM (see `roll`).
   */
  group?: number;
  /** The side acts now; several can, where their rolls are equal. */
  turn?: true;
}

/** How the list is grouped while it is by sides; the combatants' sides are on their tokens. */
export interface PlayerInitiativeSides {
  /** The side that acts first in a round, and so is listed first. */
  first: PlayerSide;
  /** The side whose turn it is; absent between fights. */
  active?: PlayerSide;
}

export interface PlayerInitiative {
  round: number;
  /** Whether combat is running. */
  active: boolean;
  entries: PlayerInitiativeEntry[];
  /**
   * Present exactly when the player window groups the combatants by side. Then no initiative
   * numbers are sent (every `initiative` is 0, since older pages require one) and no entry is
   * the active one. Absent for a list in turn order, and from an older GM.
   */
  sides?: PlayerInitiativeSides;
  /**
   * With `sides`: every side that has a combatant in the list, in the order they act this round, as Atlas lists them. A
   * side nobody is listed under is left out, so a name tells nothing of a hidden combatant. Absent from an older GM, whose
   * page knows the two built-in sides by `sides` alone (`first` and `active` always read `players` or `opponents`).
   */
  sideList?: PlayerSideRow[];
  /** The GM switched the turn banner off (Atlas's Turn banner switch): the page names no turn as it moves on. Absent when it is on and from an older GM. */
  bannerOff?: true;
}

export const PLAYER_MEASUREMENT_MODES = ['metric', 'abstract'] as const;
export const PLAYER_UNIT_TYPES = ['feet', 'yards', 'meters', 'units', 'custom'] as const;
/** Atlas's diagonal rules. `manhattan` (every diagonal counts 2) is Atlas 0.15's. */
export const PLAYER_DIAGONAL_RULES = ['equidistant', 'alternating', 'euclidean', 'manhattan'] as const;

/** When a dragged token shows its distance (Atlas 0.15's `dragDistance` setting): always, only while a fight runs, or never. */
export const PLAYER_DRAG_DISTANCES = ['always', 'combat', 'never'] as const;
export type PlayerDragDistance = typeof PLAYER_DRAG_DISTANCES[number];

/** One movement step of the collection's rules (Atlas 0.15's `MovementStep`). */
export interface PlayerMovementStep {
  name: string;
  /** How many times the token's speed the step reaches. */
  multiple: number;
  /** `#rrggbb`. */
  color: string;
}

/** The collection's movement rules as a drag reads them (Atlas 0.15's `MovementRules`, without the speed: each token carries its own). */
export interface PlayerMovement {
  steps: PlayerMovementStep[];
  /** Whether what a token moves adds up over a turn while a fight runs. */
  countPerTurn: boolean;
}

export interface PlayerRangeBand {
  name: string;
  /** The band covers distances up to this many squares. */
  maxSquares: number;
}

/** Where the GM's drop snaps tokens: the grid's geometry only, nothing it draws. */
export interface PlayerSnapGrid {
  type: PlayerGridType;
  size: number;
  offsetX: number;
  offsetY: number;
}

/** The GM's measurement settings (Atlas's `MeasurementSettings`), so the page labels distances as Atlas does. */
export interface PlayerMeasurement {
  mode: typeof PLAYER_MEASUREMENT_MODES[number];
  unitType: typeof PLAYER_UNIT_TYPES[number];
  /** Units per cell of this map: the scene's own distance per cell where it sets one (`GridState.unitDistanceOverride`). */
  unitDistance: number;
  /**
   * Units per rules square: the collection's distance per cell, whatever the scene sets (`MeasurementSettings.ruleDistance`).
   * Absent from a GM before Atlas extension API 1.14.0; the mirror fills in `unitDistance`.
   */
  ruleDistance: number;
  diagonalRule: typeof PLAYER_DIAGONAL_RULES[number];
  /** The unit's name as the GM typed it ("mi"), shown after a distance in place of the unit type's own: the scene's, else the collection's for a custom unit. Absent: the unit type's. */
  unitName?: string;
  rangeBands: PlayerRangeBand[];
  /** The GM's snap-to-grid: the drag ruler snaps to cell centres only when it is on. */
  snapToGrid: boolean;
  /** The full opening of a cone measurement in degrees, as the GM's measure tool opens it (the game system's). */
  coneAngle: number;
  /**
   * The grid the GM snaps a dropped token to, also while players see no grid (hidden, switched off, or
   * kept from players), so drags snap where the GM's check puts them; null where the GM's map has no
   * grid, so nothing snaps. Absent from a GM before Atlas 0.5.1-beta.5.
   */
  snapGrid?: PlayerSnapGrid | null;
  /** The collection's movement steps; sent only where it names one. A drag of a token with a speed reads against them. */
  movement?: PlayerMovement;
  /** When a drag shows its distance; sent only when it is not `always`. */
  dragDistance?: PlayerDragDistance;
}

export interface PlayerScene {
  /** Random per presentation: a new presentation or scene gets a new id. */
  sceneId: string;
  map: PlayerMap;
  grid: PlayerGrid | null;
  tokens: Record<string, PlayerToken>;
  fog: Record<string, PlayerFogOp>;
  texts: Record<string, PlayerText>;
  drawings: Record<string, PlayerDrawing>;
  widgets: PlayerWidget[];
  initiative: PlayerInitiative | null;
  measurement: PlayerMeasurement;
  /**
   * Atlas's kept measures players see (areas, rulers, auras, and the spells and templates kept there), by Atlas's ids,
   * in the order they were made. The only place a spell or a template reaches players from.
   */
  measures: Record<string, PlayerMeasure>;
  /** The map pins the GM made readable, where players see them; absent from an older GM. */
  pins?: PlayerPin[];
  /** The image the GM shows players, or null; absent from an older GM. */
  handout?: PlayerHandout | null;
  /** The GM's range marks players may see (the rings of Ranges, the range check), or null for none; absent from an older GM. `sceneRanges.ts`. */
  ranges?: PlayerRanges | null;
  /** Where the GM's walls cut the kept areas players are sent, by area id, for a page without walls; null for none, absent from an older GM or without a Tabletop that tells them. `sceneCuts.ts`. */
  cuts?: PlayerCuts | null;
  /** The lights the GM's kept areas give (a light, or a magical darkness), in world pixels, for a page to draw under its fog; null for none, absent from an older GM or without a Tabletop that tells them. `sceneAreaLights.ts`. */
  areaLights?: PlayerAreaLight[] | null;
}

export const PLAYER_MEASURE_SHAPES = ['ruler', 'circle', 'cone', 'square', 'line'] as const;
/** Atlas's looks of an area (`MeasureEffect`). */
export const PLAYER_MEASURE_EFFECTS = ['fire', 'frost', 'lightning', 'mist', 'radiance', 'shadow'] as const;

/**
 * One of Atlas's kept measures as players get it (`projectMeasures`): what draws it, and no more. A ruler runs through
 * its points; an area lies from its first point to its second, as Atlas shapes it (`shapedArea`).
 */
export interface PlayerMeasure {
  shape: typeof PLAYER_MEASURE_SHAPES[number];
  points: ScenePoint[];
  /** A line's width, map pixels; one cell without it. */
  width?: number;
  /** `#rrggbb`; the accent without it. */
  color?: string;
  /** An area walls do not stop. */
  walls?: false;
  effect?: typeof PLAYER_MEASURE_EFFECTS[number];
  /** The player who made it (their session id); absent: the GM, or nobody known. */
  owner?: string;
  /** A circle that follows a token players are sent: how far it reaches from the edge of the token's space, game units. */
  aura?: { token: string; reach: number };
  /** A spell's 3D shape and words, or a template's mark (`spellMeasure.ts`): known keys only. */
  tabletop?: TabletopExtra;
}

/** The image the GM shows players: its asset (null while the GM is still reading it) and its title. */
export interface PlayerHandout {
  asset: string | null;
  title: string;
}

/** A note pin players may read: its place, its number or letter, and its note's title. Never the note's path. */
export interface PlayerPin {
  /** An alias, not Atlas's pin id. */
  id: string;
  x: number;
  y: number;
  /** The pin's number or letter, for pins that show one. */
  label: string | null;
  /** The pin's name: the one the GM gave it (Atlas 0.14), else the linked note's title (its file name, or its heading). */
  title: string | null;
  /** The name shown under the pin on the map, where the GM shows it (Atlas 0.14's Show name); absent otherwise. */
  name?: string;
  /** Atlas's pin icon (`resolvePinIcon`), or `number` / `letter` for a labelled pin; absent from an older GM. */
  icon?: string;
}

/** A snapshot's scene: everything but the fog and the drawings, which follow in parts. */
export type PlayerSceneBody = Omit<PlayerScene, 'fog' | 'drawings'>;

/** Fields diffed per record, by id. */
export const SCENE_RECORD_KEYS = ['tokens', 'fog', 'texts', 'drawings', 'measures'] as const;
export type SceneRecordKey = typeof SCENE_RECORD_KEYS[number];
/** Fields replaced as a whole when they differ. */
export const SCENE_FIELD_KEYS = ['map', 'grid', 'widgets', 'initiative', 'measurement', 'pins', 'handout', 'ranges', 'cuts', 'areaLights'] as const;
export type SceneFieldKey = typeof SCENE_FIELD_KEYS[number];

export interface ScenePatchBody {
  set: Partial<Pick<PlayerScene, SceneFieldKey>>;
  upsert: Partial<Pick<PlayerScene, SceneRecordKey>>;
  remove: Partial<Record<SceneRecordKey, string[]>>;
}

/** Records in replay order: by `orderOf`, then by id, so both sides agree on ties. */
export function sortedByOrder<T>(records: Readonly<Record<string, T>>, orderOf: (record: T) => number): Array<[string, T]> {
  return Object.entries(records).sort(([idA, a], [idB, b]) => {
    const byOrder = orderOf(a) - orderOf(b);
    if (byOrder !== 0) return byOrder;
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });
}
