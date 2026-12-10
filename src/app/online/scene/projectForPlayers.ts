/**
 * The only place that decides what leaves the GM's machine: the presented
 * scene as online players may see it, exactly what the local player window
 * shows and nothing more. Every sent object is built field by field from the
 * GM's records, never spread, so anything this code does not name, including
 * fields a later Atlas adds, is left out.
 */
import { DEFAULT_INITIATIVE_RULES } from '@atlas-vtt/shared/rules';
import { DEFAULT_CELL_NUMBER_OPACITY, DEFAULT_CONE_ANGLE, isCellNumberFormat, isHexGridType, isValidConeAngle } from '../../../../packages/atlas-shared/src/index';
import { readDragDistance, readUnitName, resolveMeasurementSettings, showsDragDistance, sideOf, tokenHeight, type MovementRules } from '../../../../packages/atlas-shared/src/index';
import type { Character, CollectionGridDefaults, ConditionDefinition, GridState, InitiativeRules, ResourceDefinition, SceneSnapshot, TokenEntity, TokenSettings } from '@atlas-vtt/api-types';
import { resolvePinIcon } from '../view/pinIcons';
import type { AssetIds } from './sceneContracts';
import type { Handout } from '../handouts';
import { finiteOr, finiteOrNull, oneOf, positiveOr, textOr, textOrNull, unitOr } from './coerce';
import type { FogCoverage, Shows } from './FogCoverage';
import { mapMatrix, type MapAlignment } from './mapPlacement';
import { projectLiquids } from './projectLiquids';
import { projectMeasures } from './projectMeasures';
import { closedFrame, type LightingFrame } from './lightingFrame';
import { DEFAULT_GRID_SIZE, tokenBounds } from './objectBounds';
import type { PlayerViewRules } from './playerViewRules';
import { projectInitiative, projectWidgets, withCombatantSides } from './projectPanels';
import { projectDrawings, projectFog, projectRecord, projectTexts, type ProjectionMemo } from './projectRecords';
import { isDowned, projectBars, projectWheels } from './projectResources';
import { COLLECTION_SHOWS, type TokenResourceShows } from './resourceVisibility';
import {
  PLAYER_DIAGONAL_RULES, PLAYER_GRID_LINES, PLAYER_GRID_TYPES, PLAYER_HEX_NUMBERS, PLAYER_MEASUREMENT_MODES, PLAYER_UNIT_TYPES,
  type MapSize, type PlayerCondition, type PlayerSnapGrid, type PlayerGrid, type PlayerMap, type PlayerMeasurement, type PlayerPin, type PlayerScene, type PlayerToken,
} from './sceneTypes';
import { MAX_TOKEN_VIDEOS, SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import { fogLookOf } from './fogLook';
import { weatherOf } from './weather';
import { areaLightsFor, type GivenAreaLights } from './sceneAreaLights';
import { cutsFor, type GivenCuts } from './sceneCuts';
import { rangesFor, type GivenRanges } from './sceneRanges';
import { WIDGET_ICON_PATHS } from '../../types/widgetIcons';

/** The part of a `SceneSnapshot` the projection reads; `mapPath` is the GM's own path and is never sent. */
export type ProjectionInput = Pick<SceneSnapshot, 'background' | 'grid' | 'objects' | 'widgets' | 'initiative' | 'initiativeTrackerOpen' | 'mapPath' | 'lighting'> & {
  /** The map's token settings where the host reads them (a stock Atlas): instance badges and the ring's size. */
  tokenSettings?: Partial<Pick<TokenSettings, 'showInstanceBadges' | 'tokenRingSize'>>;
  /** Atlas's fog look where the host reads it (a stock Atlas): the picture the fog wears (`fogLookOf`). */
  fogLook?: unknown;
  /** Atlas's scene weather where the host reads it (a stock Atlas 0.22): drawn over the map by the 2D page (`weatherOf`). */
  weather?: unknown;
};

export interface ProjectionContext {
  sceneId: string;
  rules: PlayerViewRules;
  /**
   * The GM's fog players receive; rebuilt by the caller only when the fog operations change. On a fogged scene (ruling
   * F-POS) a text or drawing is sent only where every fog cell its in-map part touches is proven revealed
   * (`FogCoverage.reveals`), a token where some is (`revealsSome`), and nothing while the map's size is unknown.
   */
  coverage: FogCoverage;
  /**
   * With dynamic lighting on and the scene lit: which tokens the player window shows and the
   * darkness over the map. Unset or null on a scene saved lit, or a closed frame: nothing is sent
   * but the dark map (no token, text or drawing), whatever the caller does.
   */
  lighting?: LightingFrame | null;
  assets: AssetIds;
  mapSize: MapSize;
  /** How Atlas aligned the map image (`mapPlacement.ts`); unset or null where it is drawn as it is. */
  mapAlignment?: MapAlignment | null;
  /** The grid defaults of the map's collection, which decide the measurement; without them the map's grid does. */
  collectionGrid?: CollectionGridDefaults | null;
  /** The cone angle the GM's measure tool opens on this map (`mapConeAngle`); without it, the collection's grid defaults decide. */
  coneAngle?: number;
  /**
   * The resources of the map's collection, which decide the bars players see (`projectBars`); without
   * them nothing is shown, so a map whose collection is unknown shows no resource.
   */
  resources?: readonly ResourceDefinition[];
  /**
   * How each resource of each token is shown, by the GM's choices per token and statblock (`resourceVisibility.ts`);
   * without it, as the collection shows it.
   */
  resourceShows?: TokenResourceShows;
  /** The collection's condition definitions: what names a token's conditions for players. */
  conditions?: readonly ConditionDefinition[];
  /** The image the GM shows players, or null; undefined where the session has no handouts (the field is then left out). */
  handout?: Handout | null;
  /** What Tabletop's board tells players of the GM's range marks on this map (`rangeMarks`); null for none, undefined where there is no such board (the field is then left out). */
  ranges?: GivenRanges | null;
  /** Where Tabletop's board says walls cut the kept areas of this map (`measureCuts`); null for none, undefined where there is no such board (the field is then left out). */
  cuts?: GivenCuts | null;
  /** The lights Tabletop's board says the GM's kept areas give on this map (`BoardLook.areaLights`); null for none, undefined where there is no such board (the field is then left out). */
  areaLights?: GivenAreaLights | null;
  /**
   * The initiative rules of the map's collection, which decide whether the list is by sides before
   * a fight starts (`projectSides`); without them the default rules apply: turn order.
   */
  initiativeRules?: InitiativeRules;
  /** The minis standing on the map's tokens (the Tabletop extension's), by token id; without it no token carries one. */
  minis?: Readonly<Record<string, MiniPlacement>>;
  /** The map's movement (Atlas 0.15): the collection's rules and each token's speed, as the GM's Atlas reads them; without it a drag reads as a plain distance. */
  movement?: ProjectedMovement | null;
}

/** A map's movement as the GM's Atlas reads it: its rules, and a token's speed in game units (null without one). */
export interface ProjectedMovement {
  readonly rules: MovementRules;
  speedOf(token: unknown): number | null;
  /** Whether Atlas knows the token as one of the players' characters, whatever it holds itself; without it, none is. */
  isPlayers?(token: unknown): boolean;
}

/** A mini on a token as the Tabletop extension places it: its GLB's vault path (never sent), size and turn. */
export interface MiniPlacement {
  readonly mini: string;
  readonly scale: number;
  readonly turn: number;
}

const DEFAULT_RING = '#ffffff';
const NO_RESOURCES: readonly ResourceDefinition[] = [];
const DEFAULT_GRID_OPACITY = 0.7;

/**
 * What players may see of the scene, as `projectForPlayers` decides it for texts and drawings: the GM's fog and, on a
 * lit scene, the lighting's darkness. Null when the lighting cannot be read (a closed frame): players then see nothing
 * but the dark map. Tabletop's board extras (`projectBoard`) are checked against the same.
 */
export function visibleShows(state: Pick<ProjectionInput, 'lighting'>, context: Pick<ProjectionContext, 'lighting' | 'coverage' | 'mapSize'>): Shows | null {
  const lit = state.lighting?.enabled === true;
  if (context.lighting?.closed === true || (lit && !context.lighting)) return null;
  const fogShows = context.coverage.within(context.mapSize);
  const lighting = context.lighting?.open === true ? null : context.lighting ?? null;
  return lighting ? darkCovers(fogShows, lighting) : fogShows;
}

/** Whether a projection of `state` under `rules` and `lighting` shows players the closed (black) map: the curtain, a closed frame, or a lit scene whose lighting is missing. */
export function projectsClosed(state: Pick<ProjectionInput, 'lighting'>, rules: Pick<PlayerViewRules, 'curtain'>, lighting: ProjectionContext['lighting']): { curtained: boolean; closed: boolean } {
  const curtained = rules.curtain === true;
  return { curtained, closed: curtained || lighting?.closed === true || (state.lighting?.enabled === true && !lighting) };
}

export function projectForPlayers(state: ProjectionInput, context: ProjectionContext, memo: ProjectionMemo): PlayerScene {
  const objects = state.objects;
  // Raw (finite, positive) size for local coverage checks; the wire gets the clamped value.
  const cellSize = positiveOr(state.grid?.size, DEFAULT_GRID_SIZE);
  // A scene saved lit whose lighting is missing, or whose frame is closed, shows players nothing but the dark map;
  // one Atlas says its lighting hides nothing (an open frame: dynamic lighting off) projects as unlit.
  // The curtain (Atlas 0.12's "Hide the map", or Connect's own) shows players black: the closed frame, and no map, grid, widgets, initiative or handout.
  const { curtained, closed } = projectsClosed(state, context.rules, context.lighting);
  const lighting = closed ? closedFrame(context.mapSize) : context.lighting?.open === true ? null : context.lighting ?? null;
  const fogShows = context.coverage.within(context.mapSize);
  const visible: Shows = lighting ? darkCovers(fogShows, lighting) : fogShows;
  const initiativeRules = context.initiativeRules ?? DEFAULT_INITIATIVE_RULES;
  // A token the player window does not show (unseen, or only sensed) is not sent, with its nameplate and bars; nor is
  // one kept beside the map (Atlas 0.9's `offMap`), which is no part of the map.
  // The distinct videos of the tokens sent: a scene sends at most `MAX_TOKEN_VIDEOS` (Atlas plays no more at once).
  const videos = new Set<string>();
  const seen = projectRecord(onMapTokens(objects?.tokens), (token, id) => (lighting && !lighting.seen(id) ? null : projectToken(token, id, context, cellSize, videos)));
  const initiative = projectInitiative(state, listedTokenIds(seen, objects?.tokens, closed), context.rules, context.resources ?? NO_RESOURCES, initiativeRules, context.resourceShows ?? COLLECTION_SHOWS, context.assets);
  const tokens = withTokenLooks(withCombatantSides(seen, initiative, objects?.tokens), state);
  const fog = projectFog(objects?.fog, memo);
  const measures = projectMeasures((objects as { measures?: unknown } | undefined)?.measures, { closed, seen: (tokenId) => Object.hasOwn(tokens, tokenId) });
  const measurement = projectMeasurement(context.collectionGrid ?? null, state.grid, context.coneAngle, context.movement?.rules, context.rules, state.initiative?.isActive === true);
  return {
    sceneId: context.sceneId,
    map: projectMap(curtained ? null : state.background, cellSize, context, curtained ? undefined : (objects as { liquids?: unknown } | undefined)?.liquids, curtained ? undefined : state.fogLook, curtained || closed ? undefined : state.weather),
    grid: curtained ? null : projectGrid(state.grid, context.rules),
    tokens,
    // The darkness goes last, over the GM's fog: what the GM erased stays dark where the lighting hides it.
    fog: lighting ? { ...fog, ...lighting.darkness.fog } : fog,
    texts: closed ? {} : projectTexts(objects?.texts, visible),
    drawings: closed ? {} : projectDrawings(objects?.drawings, visible, memo),
    // Atlas's kept measures (areas, rulers, auras, kept spells and templates), as Atlas's players' picture shows them.
    measures,
    widgets: curtained ? [] : projectWidgets(state, context.rules),
    initiative: curtained ? null : initiative,
    measurement,
    // Only where the snapshot has pins (a stock Atlas's): an Atlas API's have none, and its stream stays as it was.
    ...(hasPins(objects) ? { pins: closed ? [] : projectPins(objects, visible, cellSize) } : {}),
    // A mark standing on a token these players are not sent is left out: the wire carries no token to check it by.
    ...(context.ranges !== undefined ? { ranges: curtained || closed ? null : rangesFor(context.ranges, (id) => Object.hasOwn(tokens, id)) } : {}),
    // Only for an area these players are sent, and one that walls stop.
    ...(context.cuts !== undefined ? { cuts: curtained || closed ? null : cutsFor(context.cuts, measures) } : {}),
    // A lit scene's, where players see the light's place: the darkness over them hides the rest (and Atlas's own reveal already counts these lights).
    ...(context.areaLights !== undefined ? { areaLights: curtained || closed ? null : areaLightsFor(context.areaLights, state.lighting?.enabled === true, { unitDistance: measurement.unitDistance, cellSize }, (x, y) => visible.shows({ x, y, width: 0, height: 0 })) } : {}),
    ...(context.handout !== undefined ? { handout: context.handout && !curtained ? { asset: context.assets.idFor(context.handout.path), title: context.handout.title } : null } : {}),
  };
}

/** Whether a token is kept beside the map (Atlas 0.9's `offMap`): only `true` counts, as in Atlas's `isOffMap`. */
export function isOffMap(token: unknown): boolean {
  return typeof token === 'object' && token !== null && (token as { offMap?: unknown }).offMap === true;
}

const onMapMemo = new WeakMap<object, Readonly<Record<string, unknown>>>();

/**
 * The tokens on the map, without those kept beside it, as Atlas's `mapTokens`: the very record while none is beside
 * it, and the same filtered record for as long as the source record is the same, so a reader comparing records by
 * reference sees no change where there is none.
 */
export function onMapTokens<T>(tokens: Readonly<Record<string, T>> | undefined): Readonly<Record<string, T>> | undefined {
  if (!tokens) return tokens;
  const known = onMapMemo.get(tokens) as Readonly<Record<string, T>> | undefined;
  if (known) return known;
  let kept: Record<string, T> | null = null;
  for (const [id, token] of Object.entries(tokens)) {
    if (!isOffMap(token)) continue;
    kept ??= { ...tokens };
    delete kept[id];
  }
  const result = kept ?? tokens;
  onMapMemo.set(tokens, result);
  return result;
}

/**
 * The tokens whose entries the players' initiative list keeps, as Atlas's own share numbers them (`TokenShare`): the
 * tokens sent, and the combatants beside the map that are not hidden. None beside the map where the scene shows
 * players nothing (a lit scene failing closed).
 */
function listedTokenIds(sent: Readonly<Record<string, unknown>>, tokens: Readonly<Record<string, TokenEntity>> | undefined, closed: boolean): Set<string> {
  const ids = new Set(Object.keys(sent));
  if (closed || !tokens) return ids;
  for (const [id, token] of Object.entries(tokens)) if (isOffMap(token) && !token.isHidden) ids.add(id);
  return ids;
}

function hasPins(objects: unknown): boolean {
  const pins = (objects as { pins?: unknown } | undefined)?.pins;
  return typeof pins === 'object' && pins !== null;
}

/** A pin's title from its note link: the heading when it names one, else the file name, without folders or extension. */
/** The name the GM gave a pin (Atlas 0.14's `ownPinName`), trimmed and cut to Atlas's longest; null where it has none. */
function ownPinName(name: unknown): string | null {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed === '' ? null : trimmed.slice(0, SCENE_LIMITS.pinName);
}

function pinTitle(notePath: string): string | null {
  const [path = '', heading] = notePath.split('#');
  const name = heading?.trim() || (path.split('/').pop() ?? '').replace(/\.md$/i, '').trim();
  return name ? name.slice(0, SCENE_LIMITS.pinTitle) : null;
}

/**
 * The note pins players may read, as Atlas's own online play chooses them (`ReadablePins`): marked readable, not for
 * the GM only, linking a note (never a scene), and only where players see the map (the fog, and the lighting of a lit
 * scene). Atlas's API has no pins; a stock Atlas's snapshot carries them. Each gets an alias in place of its id.
 */
/** The note each sent pin links, by the pin as projected: kept on the GM's side only, for a player who opens the pin. */
const pinNotePaths = new WeakMap<PlayerPin, string>();

/** The note path of a pin this projection made (one in a slot's `lastSent`); null for any other. */
export function notePathOf(pin: PlayerPin): string | null {
  return pinNotePaths.get(pin) ?? null;
}

function projectPins(objects: unknown, visible: Shows, cellSize: number): PlayerPin[] {
  const record = (objects as { pins?: unknown } | undefined)?.pins;
  if (typeof record !== 'object' || record === null) return [];
  const found: PlayerPin[] = [];
  const entries = Object.entries(record as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [, value] of entries) {
    if (found.length >= SCENE_LIMITS.pins) break;
    if (typeof value !== 'object' || value === null) continue;
    const pin = value as { x?: unknown; y?: unknown; notePath?: unknown; label?: unknown; readable?: unknown; icon?: unknown; name?: unknown; showName?: unknown };
    if (pin.readable !== true || typeof pin.notePath !== 'string' || /\.atlasmap(#|$)/i.test(pin.notePath)) continue;
    const x = finiteOrNull(pin.x);
    const y = finiteOrNull(pin.y);
    const around = { x: (x ?? 0) - cellSize / 4, y: (y ?? 0) - cellSize / 4, width: cellSize / 2, height: cellSize / 2 };
    if (x === null || y === null || !visible.shows(around)) continue;
    const sent: PlayerPin = {
      id: `pin-${found.length}`,
      x: finiteOr(x, 0, SCENE_RANGES.coordinate),
      y: finiteOr(y, 0, SCENE_RANGES.coordinate),
      label: typeof pin.label === 'string' && pin.label.trim() ? pin.label.trim().slice(0, SCENE_LIMITS.pinLabel) : null,
      title: ownPinName(pin.name) ?? pinTitle(pin.notePath),
      icon: resolvePinIcon(pin.icon),
    };
    // Atlas 0.14: the pin's name under it, where the GM shows it (`showsPinName`): the GM's name, else the note's.
    const shownName = pin.showName === true ? (ownPinName(pin.name) ?? pinTitle(pin.notePath)) : null;
    if (shownName) sent.name = shownName.slice(0, SCENE_LIMITS.pinName);
    pinNotePaths.set(sent, pin.notePath);
    found.push(sent);
  }
  return found;
}

/**
 * What texts and drawings of a lit scene are checked against: sent only where the raster proves the window shows
 * every cell of their in-map part (`LightingFrame.shows`, ruling L-POS) and the fog proves every cell revealed (F-POS).
 */
function darkCovers(fog: Shows, lighting: LightingFrame): Shows {
  // A fill is sent where any part of it is out of the fog, dark or not: the players' darkness is drawn over it.
  return { shows: (bounds) => lighting.shows(bounds) && fog.shows(bounds), showsSome: (bounds) => (fog.showsSome ?? fog.shows)(bounds) };
}

function projectMap(background: string | null, cellSize: number, context: ProjectionContext, liquidRecord: unknown, fogLook?: unknown, weather?: unknown): PlayerMap {
  const width = finiteOr(context.mapSize.width, 0, SCENE_RANGES.mapSize);
  const height = finiteOr(context.mapSize.height, 0, SCENE_RANGES.mapSize);
  // Only an image Atlas turned or shifted needs its place sent; one that fills its world rect is drawn as ever.
  const matrix = background === null ? null : mapMatrix(context.mapAlignment ?? null, { width, height });
  const liquids = projectLiquids(liquidRecord);
  const video = background === null ? null : context.assets.videoIdFor?.(background) ?? null;
  // The picture the fog wears, by asset id: plain fog until the file has one.
  const fogPicture = fogLookOf(fogLook, context.assets);
  // The weather, as Atlas reads it: none for anything that is no weather.
  const sky = weatherOf(weather);
  return {
    asset: context.assets.idFor(background),
    ...(video !== null ? { video } : {}),
    width,
    height,
    cellSize: positiveOr(cellSize, DEFAULT_GRID_SIZE, SCENE_RANGES.cellSize),
    ...(matrix ? { matrix } : {}),
    ...(liquids.length > 0 ? { liquids } : {}),
    ...(fogPicture ? { fogLook: fogPicture } : {}),
    ...(sky ? { weather: sky } : {}),
  };
}

function projectGrid(grid: GridState | null, rules: PlayerViewRules): PlayerGrid | null {
  if (!rules.showGrid || !grid || grid.enabled === false || grid.visible === false) return null;
  const type = oneOf(PLAYER_GRID_TYPES, grid.type, 'square');
  const cellNumbers = isCellNumberFormat(grid.cellNumbers) ? grid.cellNumbers : null;
  const cellNumberOpacity = cellNumbers ? unitOr(grid.cellNumberOpacity, DEFAULT_CELL_NUMBER_OPACITY) : null;
  // A player before Atlas 0.5.1 numbers hex grids only, and refuses a format it does not know.
  const hexNumbers = isHexGridType(type) ? PLAYER_HEX_NUMBERS.find((format) => format === cellNumbers) ?? null : null;
  return {
    type,
    size: positiveOr(grid.size, DEFAULT_GRID_SIZE, SCENE_RANGES.gridSize),
    offsetX: finiteOr(grid.offsetX, 0, SCENE_RANGES.coordinate),
    offsetY: finiteOr(grid.offsetY, 0, SCENE_RANGES.coordinate),
    color: textOrNull(grid.color),
    opacity: unitOr(grid.opacity, DEFAULT_GRID_OPACITY),
    lineType: oneOf(PLAYER_GRID_LINES, grid.lineType, 'solid'),
    lineWidth: positiveOr(grid.lineWidth, 1, SCENE_RANGES.stroke),
    hexNumbers,
    hexNumberOpacity: hexNumbers ? cellNumberOpacity : null,
    cellNumbers,
    cellNumberOpacity,
  };
}

/**
 * The settings Atlas's ruler and measure tool use for this map, field by field. A scene's own distance per cell
 * (`unitDistanceOverride`) is in `unitDistance`; the collection's stays as `ruleDistance`.
 */
function projectMeasurement(collection: CollectionGridDefaults | null, grid: GridState | null, coneAngle?: number, movement?: MovementRules, rules?: PlayerViewRules, fight = false): PlayerMeasurement {
  // Atlas 0.15's own reading: the extension API's types are older, and know neither `manhattan` nor a unit's name.
  const settings = resolveMeasurementSettings((collection ?? undefined), grid);
  const unitName = readUnitName(settings.unitName);
  // `mapConeAngle` gives only valid angles; one the page would refuse (from a share's raw grid defaults) opens a quarter circle.
  const cone = coneAngle ?? settings.coneAngle;
  const rangeBands: unknown = settings.rangeBands;
  const bands = Array.isArray(rangeBands) ? (rangeBands as unknown[]) : [];
  return {
    mode: oneOf(PLAYER_MEASUREMENT_MODES, settings.mode, 'metric'),
    unitType: oneOf(PLAYER_UNIT_TYPES, settings.unitType, 'feet'),
    unitDistance: finiteOr(settings.unitDistance, 5, SCENE_RANGES.unitDistance),
    ruleDistance: finiteOr(settings.ruleDistance, 5, SCENE_RANGES.unitDistance),
    diagonalRule: oneOf(PLAYER_DIAGONAL_RULES, settings.diagonalRule, 'equidistant'),
    ...(unitName !== undefined ? { unitName } : {}),
    snapToGrid: grid?.snapToGrid ?? true,
    coneAngle: isValidConeAngle(cone) ? cone : DEFAULT_CONE_ANGLE,
    snapGrid: projectSnapGrid(grid),
    rangeBands: bands.slice(0, SCENE_LIMITS.rangeBands).map((band) => {
      const { name, maxSquares } = (typeof band === 'object' && band !== null ? band : {}) as { name?: unknown; maxSquares?: unknown };
      return { name: textOr(name, '', SCENE_LIMITS.idLength), maxSquares: finiteOr(maxSquares, 1, SCENE_RANGES.rangeBand) };
    }),
    // Atlas 0.15: the steps a drag reads against (only where the rules name one), and when a drag shows its distance.
    ...(movement && movement.steps.length > 0 ? { movement: { steps: movement.steps.map(({ name, multiple, color }) => ({ name, multiple, color })), countPerTurn: movement.countPerTurn } } : {}),
    // Whether a fight runs is the GM's to say, as Atlas asks it (players may be sent no initiative list): a drag that
    // shows no distance now is sent as 'never', one that does as nothing.
    ...(showsDragDistance(readDragDistance(rules?.dragDistance), fight) ? {} : { dragDistance: 'never' as const }),
  };
}

/**
 * The grid a player's drop lands on (`tokens.snapPoint`): the GM's grid, also hidden or switched off, as
 * its geometry alone; null where the GM snaps nothing (no grid state, or no usable cell size).
 */
function projectSnapGrid(grid: GridState | null): PlayerSnapGrid | null {
  const snapped = snapGridOfState(grid);
  if (!snapped) return null;
  return {
    type: oneOf(PLAYER_GRID_TYPES, snapped.type, 'square'),
    size: positiveOr(snapped.size, DEFAULT_GRID_SIZE, SCENE_RANGES.gridSize),
    offsetX: finiteOr(snapped.offsetX, 0, SCENE_RANGES.coordinate),
    offsetY: finiteOr(snapped.offsetY, 0, SCENE_RANGES.coordinate),
  };
}

/** The grid a player's drag snaps to, as the GM's check of the drop does (`tokens.snapPoint`); null where nothing snaps. */
export function snapGridOfState(grid: GridState | null): PlayerSnapGrid | null {
  if (!grid || !(grid.snapToGrid ?? true) || !(grid.size > 0)) return null;
  return { type: grid.type ?? 'square', size: grid.size, offsetX: grid.offsetX ?? 0, offsetY: grid.offsetY ?? 0 };
}

/** A video token's video, beside its still (`image`): sent once it is hashed, for at most `MAX_TOKEN_VIDEOS` distinct videos in a scene. */
function tokenVideo(path: unknown, assets: ProjectionContext['assets'], videos: Set<string>): { video?: string } {
  const id = typeof path === 'string' ? assets.videoIdFor?.(path) ?? null : null;
  if (id === null || (!videos.has(id) && videos.size >= MAX_TOKEN_VIDEOS)) return {};
  videos.add(id);
  return { video: id };
}

function projectToken(token: TokenEntity, id: string, context: ProjectionContext, cellSize: number, videos: Set<string>): PlayerToken | null {
  // The cell players draw a token's size with: the wire's grid size and map cell size, both clamped to this range.
  const wireCell = positiveOr(cellSize, DEFAULT_GRID_SIZE, SCENE_RANGES.cellSize);
  // Any truthy value hides, as in the local window (`playerSafeFrame`, `PlayerInitiativePanel`).
  if (token.isHidden) return null;
  const x = finiteOrNull(token.x);
  const y = finiteOrNull(token.y);
  if (x === null || y === null) return null;
  const size = positiveOr(token.size, 1);
  // Some cell of the token, as the GM draws it (raw values) and as players do (the wire's clamped position, size and
  // cell), must be proven revealed (F-POS): the player window draws a token whose part shows, so a half-fogged token is sent.
  const revealed = (at: { x: number; y: number; size: number }, cell: number): boolean => context.coverage.revealsSome(tokenBounds(at, cell), context.mapSize);
  const wire = { x: finiteOr(x, 0, SCENE_RANGES.coordinate), y: finiteOr(y, 0, SCENE_RANGES.coordinate), size: finiteOr(size, 1, SCENE_RANGES.tokenSize) };
  if (!revealed({ x, y, size }, cellSize) || !revealed(wire, wireCell)) return null;
  const character = token.kind === 'character' ? token : null;
  const { rules } = context;
  const definitions = context.resources ?? NO_RESOURCES;
  const showOf = character ? (context.resourceShows ?? COLLECTION_SHOWS)(id, character) : null;
  // Sent only when there are some, so a scene without wheels is what an older GM sent.
  const wheels = character && showOf ? projectWheels(character, definitions, showOf) : [];
  return {
    x: wire.x,
    y: wire.y,
    size: wire.size,
    rotation: finiteOr(token.rotation, 0),
    layer: finiteOr(token.layer, 0),
    image: context.assets.idFor(token.imagePath),
    ...tokenVideo(token.imagePath, context.assets, videos),
    ring: token.showRing === false ? null : textOr(token.ringColor, DEFAULT_RING),
    conditions: character ? projectConditions(token, context.conditions ?? []) : [],
    name: character && rules.showTokenNameplates ? displayName(character) : null,
    // Atlas 0.5 replaced HP and stress with the collection's resources; the old fields stay null for older players.
    hp: null,
    stress: null,
    resources: character && showOf ? projectBars(character, definitions, showOf) : [],
    ...(wheels.length > 0 ? { wheels } : {}),
    downed: isDowned(token, definitions),
    ...projectMini(context.minis?.[id], context),
    ...projectMovement(token, context),
  };
}

/**
 * A token's height (Atlas 0.15's `tokenHeight`, sent when not 0) and its speed: only for a token on the players' side
 * (Atlas's `sideOf`) and only where the rules name steps, since Atlas shows players the reading against a speed for
 * their own tokens only, and a speed is no use without steps.
 */
function projectMovement(token: TokenEntity, context: ProjectionContext): Pick<PlayerToken, 'elevation' | 'speed'> {
  const height = tokenHeight(token as { elevation?: unknown });
  const movement = context.movement;
  // The players' tokens as Atlas reads them (`sideOf`: a side given, a token that sees), and the players' characters it
  // knows from its library, which the copied `sideOf` cannot ask Atlas about.
  const players = movement ? sideOf(token as never) === 'players' || movement.isPlayers?.(token) === true : false;
  const counted = movement && players && movement.rules.steps.length > 0 ? movement.speedOf(token) : null;
  const speed = counted !== null && Number.isFinite(counted) && counted > 0 ? Math.min(counted, SCENE_RANGES.speed[1]) : null;
  return { ...(height !== 0 ? { elevation: height } : {}), ...(speed !== null ? { speed } : {}) };
}

/** A token's mini, for a token players are sent (a hidden or fogged one never is); the GLB goes by its fingerprint only. */
function projectMini(placement: MiniPlacement | undefined, context: ProjectionContext): Pick<PlayerToken, 'mini'> {
  if (!placement || typeof placement.mini !== 'string') return {};
  const turn = finiteOr(placement.turn, 0);
  return {
    mini: {
      asset: context.assets.idFor(placement.mini),
      scale: finiteOr(placement.scale, 1, SCENE_RANGES.miniScale),
      turn: Math.min(SCENE_RANGES.miniTurn[1], ((turn % 360) + 360) % 360),
    },
  };
}

/** The art a token's look-alikes share: its image path, `''` for a token with none (Atlas groups by the value as it is). */
const artOf = (token: { imagePath?: unknown }): string => (typeof token.imagePath === 'string' ? token.imagePath : '');

/** How many tokens of the scene share each art, the hidden, fogged and kept-beside-the-map ones too. */
function tokensByArt(tokens: Readonly<Record<string, TokenEntity>> | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of Object.values(tokens ?? {})) counts.set(artOf(token), (counts.get(artOf(token)) ?? 0) + 1);
  return counts;
}

/** The number a token holds (`instanceNumber`, 1 where it has none), as a whole number the wire accepts. */
function storedNumber(value: unknown): number {
  return finiteOr(Math.trunc(finiteOr(value, 1)), 1, SCENE_RANGES.instance);
}

/**
 * The instance badges and ring size of the tokens players see, by Atlas VTT 0.10.2's rule for its players' picture
 * (`K2e`, AGPL-3.0-only): a token whose art
 * two or more tokens of the scene share, counting those players cannot see, shows its own stored number. Nothing is
 * numbered again for what players see, so players read the numbers the GM does.
 */
function withTokenLooks(tokens: Record<string, PlayerToken>, state: ProjectionInput): Record<string, PlayerToken> {
  const settings = state.tokenSettings;
  const ring = finiteOr(settings?.tokenRingSize, 1, SCENE_RANGES.ringScale);
  const counts = (settings?.showInstanceBadges ?? true) ? tokensByArt(state.objects?.tokens) : null;
  let changed: Record<string, PlayerToken> | null = null;
  for (const [id, token] of Object.entries(tokens)) {
    const raw = state.objects?.tokens?.[id];
    const number = counts && raw && (counts.get(artOf(raw)) ?? 0) >= 2 ? storedNumber(raw.instanceNumber) : null;
    if (number === null && ring === 1) continue;
    changed ??= { ...tokens };
    changed[id] = {
      ...token,
      ...(number !== null ? { instance: number } : {}),
      ...(ring !== 1 ? { ringScale: ring } : {}),
    };
  }
  return changed ?? tokens;
}

/** The nameplate text `TokenUIRenderer` shows: the name, the statblock's name, or a placeholder for a statblock. */
function displayName(token: Character): string | null {
  return textOrNull(token.name) ?? (token.statblockPath ? textOrNull(token.statblockName) ?? 'Unknown Creature' : null);
}

/** A condition's colour as players may receive it. */
const CONDITION_COLOR = /^#[0-9a-f]{6}$/i;

function projectConditions(token: TokenEntity, definitions: readonly ConditionDefinition[]): PlayerCondition[] {
  const ids: unknown[] = Array.isArray(token.conditions) ? token.conditions : [];
  const values: Record<string, unknown> = typeof token.conditionValues === 'object' && token.conditionValues !== null
    ? token.conditionValues
    : {};
  return ids
    .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= SCENE_LIMITS.idLength)
    // Atlas draws no badge for a condition the collection no longer defines; without definitions (a collection
    // unknown yet) every id goes, unnamed.
    .filter((id) => definitions.length === 0 || definitions.some((candidate) => candidate.id === id))
    .slice(0, SCENE_LIMITS.conditions)
    .map((id) => {
      const condition: PlayerCondition = { id, value: Object.hasOwn(values, id) ? finiteOrNull(values[id]) : null };
      // Named, coloured and drawn as the GM's collection defines it, for the badge and the player's hover card.
      const definition = definitions.find((candidate) => candidate.id === id);
      const name = typeof definition?.name === 'string' ? definition.name.trim().slice(0, SCENE_LIMITS.conditionName) : '';
      if (name) condition.name = name;
      if (typeof definition?.color === 'string' && CONDITION_COLOR.test(definition.color)) condition.color = definition.color;
      if (typeof definition?.icon === 'string' && Object.hasOwn(WIDGET_ICON_PATHS, definition.icon)) condition.icon = definition.icon;
      return condition;
    });
}
