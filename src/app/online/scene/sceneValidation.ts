/**
 * Checks for scene messages. Shared with the web player page, so this file
 * imports only the wire types. Records are read by their own keys only, and
 * ids that assignment treats specially are refused, so applying a validated
 * patch can never reach an object's prototype.
 */
import {
  PLAYER_DIAGONAL_RULES, PLAYER_DRAG_DISTANCES, PLAYER_DRAWING_TYPES, PLAYER_CELL_NUMBERS, PLAYER_GRID_LINES, PLAYER_GRID_TYPES, PLAYER_HEX_NUMBERS,
  PLAYER_MEASUREMENT_MODES, PLAYER_MEASURE_EFFECTS, PLAYER_MEASURE_SHAPES, PLAYER_SIDES, PLAYER_TEXT_ALIGNS, PLAYER_UNIT_TYPES, PLAYER_WIDGET_TYPES,
  SCENE_FIELD_KEYS, SCENE_RECORD_KEYS, type SceneFieldKey, type SceneRecordKey,
} from './sceneTypes';
import { BOARD_FOG_TILE_SCALES } from './boardTypes';
import { MAX_UNIT_NAME } from '../../../../packages/atlas-shared/src/index';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import { SIDE_LIMITS } from './initiativeSides';
import { LIQUID_KINDS, LIQUID_LIMITS } from './projectLiquids';
import { isAssetId } from '../assets/assetIds';
import { readExtra } from '../../../../packages/atlas-host/src/spellMeasure';
import { isSpellAbout, isSpellRules } from '../tools/spells';

type Fields = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const FORBIDDEN_IDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
type Range = readonly [number, number];
function inRange(range: Range): (value: unknown) => value is number {
  return (value): value is number => isNumber(value) && value >= range[0] && value <= range[1];
}
const isCoordinate = inRange(SCENE_RANGES.coordinate);
const isStroke = inRange(SCENE_RANGES.stroke);
const isOpacity = inRange(SCENE_RANGES.opacity);
function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max;
}
function isString(value: unknown): value is string {
  return isText(value, SCENE_LIMITS.stringLength);
}
function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}
function nullable(check: Check): Check {
  return (value) => value === null || check(value);
}
function oneOf(values: readonly string[]): Check {
  return (value) => typeof value === 'string' && values.includes(value);
}

/** A record key or entity id: short, and never one assignment treats specially. */
export function isSceneId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= SCENE_LIMITS.idLength && !FORBIDDEN_IDS.has(value);
}
export function isSceneSeq(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}
/** The `seq` a player last applied: 0 before its first message. */
export function isLastSeq(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
export function isSceneCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= SCENE_LIMITS.records;
}

/** A `scene-camera`: a centre within the coordinate range and a positive size within it. */
export function isSceneCamera(message: Fields): boolean {
  const isExtent = (value: unknown): boolean => isCoordinate(value) && value > 0;
  return isSceneId(message.sceneId) && isCoordinate(message.centerX) && isCoordinate(message.centerY)
    && isExtent(message.width) && isExtent(message.height);
}

/** A `scene-state`: a scene id and whether that scene is paused. */
export function isSceneState(message: Fields): boolean {
  return isSceneId(message.sceneId) && typeof message.paused === 'boolean';
}

/**
 * A dice look id as Atlas names one (`<extension id>:<look id>`): short, plain letters, digits and `. _ : -`, no markup.
 * `lookFor(...).lookId` answers `''` for Atlas's own dice, which is no look to send: players keep their own.
 */
const DICE_LOOK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
export const isDiceLookId = (value: unknown): value is string => typeof value === 'string' && DICE_LOOK_ID.test(value);

/** The look to send for what Atlas answered: a valid look id, else null (`''` is Atlas's own dice, and players keep their own look). */
export const diceLookToSend = (value: unknown): string | null => (isDiceLookId(value) ? value : null);

/** A `scene-look`: a scene id and the dice look of its collection, or null for none (the player's own look). */
export function isSceneLook(message: Fields): boolean {
  return isSceneId(message.sceneId) && (message.look === null || isDiceLookId(message.look));
}

function isPoint(value: unknown): boolean {
  return isFields(value) && isCoordinate(value.x) && isCoordinate(value.y);
}
function isPoints(value: unknown, min: number): boolean {
  return Array.isArray(value) && value.length >= min && value.length <= SCENE_LIMITS.points
    && value.every((point) => isPoint(point));
}
function isLegacyBar(value: unknown): boolean {
  return isFields(value) && isNumber(value.current) && isNumber(value.max);
}
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const isUnit = inRange([0, 1]);
function isResource(value: unknown): boolean {
  return isFields(value) && typeof value.color === 'string' && HEX_COLOR.test(value.color) && isUnit(value.share) && isBoolean(value.spent)
    && optional(inRange(SCENE_RANGES.resourceValue))(value.current) && optional(inRange(SCENE_RANGES.resourceValue))(value.max)
    && optional(isBoolean)(value.fixed) && (value.bar === undefined || value.bar === false);
}
function isResources(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SCENE_LIMITS.resources && value.every((bar) => isResource(bar));
}
function isWheel(value: unknown): boolean {
  return isFields(value) && Number.isInteger(value.slot) && inRange(SCENE_RANGES.wheelSlot)(value.slot)
    && typeof value.color === 'string' && HEX_COLOR.test(value.color) && isBoolean(value.fixed)
    && (value.ring === undefined || value.ring === false)
    // Its numbers, how full it is where the GM keeps them back, or the one number shown alone.
    && (value.ring === false
      ? value.share === undefined && (value.current !== undefined || value.max !== undefined)
        && optional(inRange(SCENE_RANGES.resourceValue))(value.current) && optional(inRange(SCENE_RANGES.resourceValue))(value.max)
      : value.current === undefined && value.max === undefined
        ? isUnit(value.share)
        : inRange(SCENE_RANGES.resourceValue)(value.current) && inRange(SCENE_RANGES.resourceValue)(value.max) && value.share === undefined);
}
function isWheels(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SCENE_LIMITS.resources && value.every((wheel) => isWheel(wheel));
}
/** An optional field: a GM of an older version sends none. */
function optional(check: Check): Check {
  return (value) => value === undefined || check(value);
}
function isCondition(value: unknown): boolean {
  return isFields(value) && isText(value.id, SCENE_LIMITS.idLength) && (value.value === null || isNumber(value.value))
    && optional((name: unknown) => isText(name, SCENE_LIMITS.conditionName))(value.name)
    && optional((color: unknown) => typeof color === 'string' && HEX_COLOR.test(color))(value.color)
    && optional((icon: unknown) => isText(icon, SCENE_LIMITS.idLength))(value.icon);
}

/** Six finite numbers, the map's matrix (`mapPlacement.ts`): nothing a drawing could not stand. */
function isMapMatrix(value: unknown): boolean {
  return Array.isArray(value) && value.length === 6 && value.every(inRange(SCENE_RANGES.mapMatrix));
}

/** An outline of 3 to `LIQUID_LIMITS.points` points. */
const isRing = (value: unknown): boolean => Array.isArray(value) && value.length >= 3 && value.length <= LIQUID_LIMITS.points && value.every((point) => isPoint(point));

function isLiquid(value: unknown): boolean {
  if (!isFields(value) || !(LIQUID_KINDS as readonly unknown[]).includes(value.liquid) || !isRing(value.polygon)) return false;
  const { holes, colors } = value;
  return (holes === undefined || (Array.isArray(holes) && holes.length <= LIQUID_LIMITS.holes && holes.every((hole) => isRing(hole))))
    && isFields(colors) && ['surface', 'deep', 'glint'].every((key) => typeof colors[key] === 'string' && HEX_COLOR.test(colors[key]));
}

/** At most `LIQUID_LIMITS.liquids`, and `LIQUID_LIMITS.totalPoints` points in all. */
function isLiquids(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > LIQUID_LIMITS.liquids || !value.every((liquid) => isLiquid(liquid))) return false;
  const points = (value as Array<{ polygon: unknown[]; holes?: unknown[][] }>).reduce((sum, liquid) => sum + liquid.polygon.length + (liquid.holes ?? []).reduce((inner, hole) => inner + hole.length, 0), 0);
  return points <= LIQUID_LIMITS.totalPoints;
}

/** The fog's picture: an id and a fit, a scale only for a tiled one and within Atlas's limits, nothing else (`BoardFogLook`). */
export function isFogLook(value: unknown): boolean {
  return isFields(value) && isSceneId(value.picture) && (value.fit === 'stretch' || value.fit === 'tile')
    && Object.keys(value).length === (value.scale === undefined ? 2 : 3)
    && (value.scale === undefined || (value.fit === 'tile' && isNumber(value.scale) && value.scale >= BOARD_FOG_TILE_SCALES.min && value.scale <= BOARD_FOG_TILE_SCALES.max));
}

/**
 * The weather: its four fields and nothing else, a kind of at most a short id (one this page does not know reads as none, as Atlas reads it:
 * a newer Connect's kind must not cost the whole scene or board), and numbers that are numbers (brought into range by the reader, as Atlas's own).
 */
export const isWeather = (value: unknown): boolean => isFields(value) && Object.keys(value).length === 4
  && typeof value.kind === 'string' && value.kind.length >= 1 && value.kind.length <= 20
  && isNumber(value.direction) && isNumber(value.speed) && isNumber(value.density);

function isPlayerMap(value: unknown): boolean {
  return isFields(value) && nullable(isString)(value.asset) && inRange(SCENE_RANGES.mapSize)(value.width)
    && inRange(SCENE_RANGES.mapSize)(value.height) && inRange(SCENE_RANGES.cellSize)(value.cellSize) && optional(isMapMatrix)(value.matrix)
    && optional(isLiquids)(value.liquids) && optional(isAssetId)(value.video) && optional(isFogLook)(value.fogLook) && optional(isWeather)(value.weather);
}

function isPlayerGrid(value: unknown): boolean {
  return isFields(value) && oneOf(PLAYER_GRID_TYPES)(value.type) && inRange(SCENE_RANGES.gridSize)(value.size)
    && isCoordinate(value.offsetX) && isCoordinate(value.offsetY) && nullable(isString)(value.color) && isOpacity(value.opacity)
    && oneOf(PLAYER_GRID_LINES)(value.lineType) && isStroke(value.lineWidth)
    && nullable(oneOf(PLAYER_HEX_NUMBERS))(value.hexNumbers) && nullable(isOpacity)(value.hexNumberOpacity)
    && optional(nullable(oneOf(PLAYER_CELL_NUMBERS)))(value.cellNumbers) && optional(nullable(isOpacity))(value.cellNumberOpacity);
}

function isPlayerToken(value: unknown): boolean {
  return isFields(value) && isCoordinate(value.x) && isCoordinate(value.y) && inRange(SCENE_RANGES.tokenSize)(value.size)
    && isNumber(value.rotation)
    && isNumber(value.layer) && nullable(isString)(value.image) && nullable(isString)(value.ring)
    && Array.isArray(value.conditions) && value.conditions.length <= SCENE_LIMITS.conditions
    && value.conditions.every((condition) => isCondition(condition))
    && nullable(isString)(value.name) && optional(nullable(isLegacyBar))(value.hp) && optional(nullable(isLegacyBar))(value.stress)
    && optional(isResources)(value.resources) && optional(isWheels)(value.wheels) && optional(isBoolean)(value.downed) && optional(oneOf(PLAYER_SIDES))(value.side)
    && optional((n: unknown) => Number.isInteger(n) && inRange(SCENE_RANGES.instance)(n))(value.instance)
    && optional(inRange(SCENE_RANGES.ringScale))(value.ringScale) && optional(isPlayerMini)(value.mini)
    && optional(isAssetId)(value.video)
    && optional(inRange(SCENE_RANGES.elevation))(value.elevation) && optional(isSpeed)(value.speed);
}

/** A speed or a step's multiple: above 0, within its range. */
const isSpeed = (value: unknown): boolean => inRange(SCENE_RANGES.speed)(value) && value > 0;
const isStepMultiple = (value: unknown): boolean => inRange(SCENE_RANGES.stepMultiple)(value) && value > 0;

function isPlayerMovement(value: unknown): boolean {
  return isFields(value) && isBoolean(value.countPerTurn) && Array.isArray(value.steps) && value.steps.length <= SCENE_LIMITS.movementSteps
    && value.steps.every((step) => isFields(step) && isText(step.name, SCENE_LIMITS.stepName) && step.name !== ''
      && isStepMultiple(step.multiple) && typeof step.color === 'string' && HEX_COLOR.test(step.color));
}

function isPlayerMini(value: unknown): boolean {
  return isFields(value) && nullable(isString)(value.asset)
    && inRange(SCENE_RANGES.miniScale)(value.scale) && inRange(SCENE_RANGES.miniTurn)(value.turn);
}

function isPlayerFogOp(value: unknown): boolean {
  if (!isFields(value) || !isBoolean(value.erase) || !isNumber(value.order)) return false;
  switch (value.type) {
    case 'brush': return isStroke(value.radius) && value.radius > 0 && isPoints(value.points, 1);
    case 'lasso': return isPoints(value.points, 3);
    case 'rectangle': return isCoordinate(value.x) && isCoordinate(value.y) && isCoordinate(value.width) && isCoordinate(value.height);
    default: return false;
  }
}

function isPlayerText(value: unknown): boolean {
  return isFields(value) && isCoordinate(value.x) && isCoordinate(value.y) && isText(value.text, SCENE_LIMITS.textLength)
    && inRange(SCENE_RANGES.fontSize)(value.fontSize) && isString(value.fontFamily) && isString(value.color)
    && nullable(isString)(value.backgroundColor) && isStroke(value.padding) && isStroke(value.borderRadius)
    && isOpacity(value.opacity) && nullable(inRange(SCENE_RANGES.textBox))(value.width)
    && nullable(inRange(SCENE_RANGES.textBox))(value.height)
    && oneOf(PLAYER_TEXT_ALIGNS)(value.align) && isBoolean(value.bold) && isBoolean(value.italic)
    && isNumber(value.rotation) && inRange(SCENE_RANGES.textScale)(value.scale);
}

function isPlayerDrawing(value: unknown): boolean {
  return isFields(value) && oneOf(PLAYER_DRAWING_TYPES)(value.type) && isNumber(value.order) && isPoints(value.points, 1)
    && isString(value.color) && isStroke(value.width) && isOpacity(value.opacity) && nullable(isString)(value.icon)
    // Atlas 0.16's looks: all optional, so a scene of an older Connect is well formed.
    && (value.fill === undefined || value.fill === 'solid' || value.fill === 'soft')
    && (value.holes === undefined || (Array.isArray(value.holes) && value.holes.length <= SCENE_LIMITS.holes && value.holes.every((ring) => isPoints(ring, 3))))
    && (value.rotation === undefined || isNumber(value.rotation))
    && (value.layer === undefined || value.layer === 'map')
    && (value.stack === undefined || isNumber(value.stack))
    && (value.dash === undefined || value.dash === 'dashed' || value.dash === 'dotted')
    && (value.ends === undefined || value.ends === 'end' || value.ends === 'both')
    && (value.wall === undefined || isWall(value.wall, value.points));
}

/** A drawing painted on an upright face on Tabletop's board: a height for each of its points, and a normal that has a length. */
function isWall(value: unknown, points: unknown): boolean {
  if (!isFields(value) || !Array.isArray(points) || !Array.isArray(value.heights) || value.heights.length !== points.length) return false;
  if (!value.heights.every(isNumber) || !isFields(value.normal) || !isNumber(value.normal.x) || !isNumber(value.normal.y)) return false;
  if (value.door !== undefined && !isText(value.door, SCENE_LIMITS.idLength)) return false;
  // Flat on a wall's top: no face to look out of.
  if (value.top !== undefined) return value.top === true && value.door === undefined;
  return Math.hypot(value.normal.x, value.normal.y) > 1e-6;
}

function isPlayerWidget(value: unknown): boolean {
  return isFields(value) && isText(value.id, SCENE_LIMITS.idLength) && oneOf(PLAYER_WIDGET_TYPES)(value.type)
    && isString(value.label) && isString(value.icon) && isNumber(value.value);
}
function isPlayerWidgets(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SCENE_LIMITS.widgets && value.every((widget) => isPlayerWidget(widget));
}

function isInitiativeEntry(value: unknown): boolean {
  return isFields(value) && isText(value.id, SCENE_LIMITS.idLength) && optional((id: unknown) => isText(id, SCENE_LIMITS.idLength))(value.tokenId)
    && isNumber(value.initiative) && nullable(isString)(value.name) && optional(nullable(isLegacyBar))(value.hp)
    && optional(nullable(isUnit))(value.hpShare) && isBoolean(value.isActive) && optional((flag) => flag === true)(value.sitsOut)
    && optional((flag) => flag === true)(value.delayed) && optional((flag) => flag === true)(value.awaiting)
    && optional((id) => isText(id, SIDE_LIMITS.idLength) && id !== '')(value.sideId)
    // Atlas 0.18's combatants without a token: the side they are listed on and the id of their art, absent from an older GM.
    && optional(oneOf(PLAYER_SIDES))(value.side) && optional(nullable((image: unknown) => isText(image, SCENE_LIMITS.idLength)))(value.image);
}
function isSideRow(value: unknown): boolean {
  return isFields(value) && isText(value.id, SIDE_LIMITS.idLength) && value.id !== '' && isText(value.name, SIDE_LIMITS.nameLength) && value.name !== ''
    && optional(isNumber)(value.roll) && optional((group: unknown) => typeof group === 'number' && Number.isInteger(group) && group >= 0 && group <= SIDE_LIMITS.sides)(value.group)
    && optional((flag) => flag === true)(value.turn);
}
function isSideList(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SIDE_LIMITS.sides && value.every((row) => isSideRow(row))
    && new Set(value.map((row: { id: string }) => row.id)).size === value.length;
}
function isPlayerSides(value: unknown): boolean {
  return isFields(value) && oneOf(PLAYER_SIDES)(value.first) && optional(oneOf(PLAYER_SIDES))(value.active);
}
function isPlayerInitiative(value: unknown): boolean {
  return isFields(value) && isNumber(value.round) && isBoolean(value.active) && Array.isArray(value.entries)
    && value.entries.length <= SCENE_LIMITS.initiativeEntries && value.entries.every((entry) => isInitiativeEntry(entry))
    && optional(isPlayerSides)(value.sides) && optional(isSideList)(value.sideList) && (value.sideList === undefined || value.sides !== undefined)
    && optional((flag) => flag === true)(value.bannerOff);
}

function isRecordOf(value: unknown, check: Check): boolean {
  if (!isFields(value)) return false;
  const ids = Object.keys(value);
  return ids.length <= SCENE_LIMITS.records && ids.every((id) => isSceneId(id) && check(value[id]));
}
function isIdList(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SCENE_LIMITS.records && value.every((id) => isSceneId(id));
}

/** More than 0 and at most a full turn, in degrees, as Atlas's `isValidConeAngle`. */
function isConeAngle(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 360;
}

function isRangeBand(value: unknown): boolean {
  return isFields(value) && isText(value.name, SCENE_LIMITS.idLength) && inRange(SCENE_RANGES.rangeBand)(value.maxSquares);
}
function isSnapGrid(value: unknown): boolean {
  return isFields(value) && oneOf(PLAYER_GRID_TYPES)(value.type) && inRange(SCENE_RANGES.gridSize)(value.size)
    && isCoordinate(value.offsetX) && isCoordinate(value.offsetY);
}
function isPlayerMeasurement(value: unknown): boolean {
  return isFields(value) && oneOf(PLAYER_MEASUREMENT_MODES)(value.mode) && oneOf(PLAYER_UNIT_TYPES)(value.unitType)
    && inRange(SCENE_RANGES.unitDistance)(value.unitDistance) && oneOf(PLAYER_DIAGONAL_RULES)(value.diagonalRule)
    && Array.isArray(value.rangeBands) && value.rangeBands.length <= SCENE_LIMITS.rangeBands
    && value.rangeBands.every((band) => isRangeBand(band))
    // An older GM sends no snap flag and no cone angle; the mirror fills them in.
    // A unit's name is absent, or as long as Atlas lets the GM type one.
    && (!Object.hasOwn(value, 'unitName') || (typeof value.unitName === 'string' && value.unitName.length >= 1 && value.unitName.length <= MAX_UNIT_NAME))
    && (!Object.hasOwn(value, 'snapToGrid') || isBoolean(value.snapToGrid))
    && (!Object.hasOwn(value, 'coneAngle') || isConeAngle(value.coneAngle))
    // A GM before extension API 1.14.0 sends no rules square; the mirror fills in the distance per cell.
    && (!Object.hasOwn(value, 'ruleDistance') || inRange(SCENE_RANGES.unitDistance)(value.ruleDistance))
    // An older GM sends no snap grid; the players then snap to the grid they see.
    && optional(nullable(isSnapGrid))(value.snapGrid)
    // Atlas 0.15: the movement steps and when a drag shows its distance, both absent from an older GM.
    && optional(isPlayerMovement)(value.movement) && optional(oneOf(PLAYER_DRAG_DISTANCES))(value.dragDistance);
}

function isPlayerPins(value: unknown): boolean {
  return Array.isArray(value) && value.length <= SCENE_LIMITS.pins && value.every((pin) => isFields(pin)
    && isText(pin.id, SCENE_LIMITS.idLength) && isCoordinate(pin.x) && isCoordinate(pin.y)
    && (pin.label === null || isText(pin.label, SCENE_LIMITS.pinLabel)) && (pin.title === null || isText(pin.title, SCENE_LIMITS.pinTitle))
    && optional((icon: unknown) => isText(icon, SCENE_LIMITS.idLength))(pin.icon)
    && optional((name: unknown) => isText(name, SCENE_LIMITS.pinName) && name !== '')(pin.name));
}

function isPlayerHandout(value: unknown): boolean {
  return isFields(value) && (value.asset === null || isText(value.asset, SCENE_LIMITS.idLength)) && isText(value.title, SCENE_LIMITS.pinTitle);
}

const FIELD_CHECKS: Record<SceneFieldKey, Check> = {
  map: isPlayerMap,
  grid: nullable(isPlayerGrid),
  widgets: isPlayerWidgets,
  initiative: nullable(isPlayerInitiative),
  measurement: isPlayerMeasurement,
  pins: isPlayerPins,
  handout: nullable(isPlayerHandout),
  // Never refuses a scene: malformed marks are left out by the reader (`readRanges`), the scene beside them still reads.
  ranges: () => true,
  // The same: `readCuts` leaves a malformed area out.
  cuts: () => true,
  // The same: `readAreaLights` leaves a malformed light out.
  areaLights: () => true,
};
/** A measure's `tabletop` field: one `readExtra` reads, of a bounded size, its rules and words well formed. */
function isMeasureExtra(value: unknown): boolean {
  const extra = readExtra({ tabletop: value });
  if (!extra || JSON.stringify(value).length > SCENE_LIMITS.measureExtraBytes) return false;
  return (extra.rules === undefined || isSpellRules(extra.rules)) && (extra.about === undefined || isSpellAbout(extra.about));
}

export function isPlayerMeasure(value: unknown): boolean {
  if (!isFields(value) || !oneOf(PLAYER_MEASURE_SHAPES)(value.shape) || !Array.isArray(value.points)) return false;
  const most = value.shape === 'ruler' ? SCENE_LIMITS.measurePoints : 2;
  if (value.points.length < 2 || value.points.length > most || !value.points.every((point) => isPoint(point))) return false;
  const above = (range: readonly [number, number]) => (n: unknown): boolean => inRange(range)(n) && n > 0;
  return optional(above(SCENE_RANGES.lineWidth))(value.width)
    && optional((color: unknown) => typeof color === 'string' && HEX_COLOR.test(color))(value.color)
    && optional((walls: unknown) => walls === false)(value.walls)
    && optional(oneOf(PLAYER_MEASURE_EFFECTS))(value.effect)
    && optional((owner: unknown) => isText(owner, SCENE_LIMITS.idLength) && owner !== '')(value.owner)
    && optional((aura: unknown) => isFields(aura) && isSceneId(aura.token) && above(SCENE_RANGES.auraReach)(aura.reach))(value.aura)
    && optional(isMeasureExtra)(value.tabletop);
}

const RECORD_CHECKS: Record<SceneRecordKey, Check> = {
  measures: isPlayerMeasure,
  tokens: isPlayerToken,
  fog: isPlayerFogOp,
  texts: isPlayerText,
  drawings: isPlayerDrawing,
};

/** A snapshot's scene: fog and drawings come in their own parts. */
export function isPlayerSceneBody(value: unknown): boolean {
  return isFields(value) && isSceneId(value.sceneId)
    // An older GM sends no measurement; the mirror fills it in.
    && SCENE_FIELD_KEYS.every((key) => (Object.hasOwn(value, key) ? FIELD_CHECKS[key](value[key]) : key === 'measurement' || key === 'pins' || key === 'handout' || key === 'ranges' || key === 'cuts' || key === 'areaLights'))
    && isRecordOf(value.tokens, isPlayerToken) && isRecordOf(value.texts, isPlayerText)
    // Absent from a body made before measures were sent: the mirror then has none.
    && optional((measures: unknown) => isRecordOf(measures, isPlayerMeasure))(value.measures);
}

export function isFogRecords(value: unknown): boolean {
  return isRecordOf(value, isPlayerFogOp);
}

export function isDrawingRecords(value: unknown): boolean {
  return isRecordOf(value, isPlayerDrawing);
}

/** `set`, `upsert` and `remove` of a patch; fields a newer GM adds are ignored, not refused. */
export function isScenePatchBody(message: Fields): boolean {
  const { set, upsert, remove } = message;
  if (!isFields(set) || !isFields(upsert) || !isFields(remove)) return false;
  return SCENE_FIELD_KEYS.every((key) => !Object.hasOwn(set, key) || FIELD_CHECKS[key](set[key]))
    && SCENE_RECORD_KEYS.every((key) => !Object.hasOwn(upsert, key) || isRecordOf(upsert[key], RECORD_CHECKS[key]))
    && SCENE_RECORD_KEYS.every((key) => !Object.hasOwn(remove, key) || isIdList(remove[key]));
}
