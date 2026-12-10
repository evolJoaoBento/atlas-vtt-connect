/**
 * Atlas VTT's own rules, for Connect and Tabletop alike: what this package exports of the stock Atlas files copied
 * verbatim under `app/` (see ../README.md). Browser-safe: nothing here imports Obsidian, Node or the DOM.
 *
 * Atlas's texts are not copied (`app/i18n` is a stand-in whose `t` gives the key back), so nothing exported here is a
 * label made with `t`: `TOKEN_SIZE_OPTIONS`, the pin labels, a side's name and the laser's colour hint are left out.
 */

// ── Distances and units ───────────────────────────────────────────────────────
export { cellsByRule, flatCells, pathLengthInCells, type FlatCells, type GridGeometry } from './app/grid/gridDistance';
export {
  collectionUnitName,
  DEFAULT_CONE_ANGLE,
  formatDistance,
  formatGameUnits,
  isValidConeAngle,
  MAX_UNIT_NAME,
  readUnitName,
  resolveMeasurementSettings,
  sceneUnitName,
  unitLabelFor,
  type MeasurementSettings,
} from './app/grid/measurementFormat';
export { movementCostInCells, type DifficultCells } from './app/grid/movementCost';
export type { CollectionGridDefaults, DiagonalRule, DifficultTerrainRule, GridUnitType } from './app/types/collectionSettingsTypes';
export type { GridState } from './app/types/gridTypes';

// ── The grid: cells, lattices, where a token stands ───────────────────────────
export {
  axialDistance,
  axialRound,
  axialToPixel,
  createHexLayout,
  hexCellExtent,
  hexCircumradius,
  hexOrientationForGridType,
  hexVertices,
  isHexGridType,
  nearestHexCenter,
  pixelToAxial,
  type AxialCoord,
  type HexGridType,
  type HexLayout,
  type Point,
} from './app/grid/hexGeometry';
export { gridOffsetCenteredAt, resizedTokenCenter, snapTokenCenter, tokenCenterShift } from './app/grid/gridPlacement';
export { normaliseGridOffset, type GridOffset } from './app/grid/gridOffset';
export {
  cellLabelsByKey,
  cellNumberAnchor,
  cellNumberFontSize,
  cellNumberStyleOfGrid,
  columnRowLabel,
  DEFAULT_CELL_NUMBER_OPACITY,
  isCellNumberFormat,
  letterNumberLabel,
  numberCells,
  type CellLattice,
  type CellNumberFormat,
  type CellNumberStyle,
  type MapRect,
  type NumberedCell,
  type PlacedCell,
} from './app/grid/cellNumbering';
export { axialKey, hexLattice } from './app/grid/hexLattice';
export { squareCellCentre, squareGridOf, squareLattice, type SquareGrid } from './app/grid/squareLattice';
export { cellCentreAt, cellKeyAt, cellOutline, hexLayoutOf, lengthInCells } from './app/measure/measureGrid';
export {
  computeTokenPixelSize,
  computeTokenStrokeWidth,
  NAMEPLATE_HEIGHT,
  RESIZE_HANDLE_SIZE,
  restingTokenUIScale,
  selectedTokenUIScale,
  tokenDiameterInCells,
  tokenUIScale,
} from './app/pixi/token-renderer/tokenSizing';

// ── A token's height, and how far it moves ────────────────────────────────────
export {
  countsHeight,
  heightField,
  MAX_TOKEN_HEIGHT,
  riseBetweenEnds,
  riseInCells,
  signedHeight,
  steppedHeight,
  tokenHeight,
  type HasHeight,
  type HeightSettings,
} from './app/measure/tokenHeight';
export {
  hasMovementRules,
  isMovementSpeed,
  isValidMovementRules,
  MAX_MOVEMENT_SPEED,
  MAX_MOVEMENT_STEPS,
  movementStepFor,
  NO_MOVEMENT_RULES,
  parseMovementRules,
  stepReach,
  type MovementRules,
  type MovementStep,
} from './app/measure/movementRules';
export { BEYOND_SPEED, dragMove, movedGameUnits, type DragMove, type DragMoveInput, type MoveColor, type MoveSettings } from './app/measure/dragMovement';
export { DEFAULT_DRAG_DISTANCE, DRAG_DISTANCES, readDragDistance, showsDragDistance, type DragDistance } from './app/measure/dragDistance';
export { movedInTurn, turnMoveAfter, withTurnMoves, type TurnMove, type TurnMoves } from './app/measure/turnMoves';

// ── Levels (floors) ───────────────────────────────────────────────────────────
export {
  firstLevelId,
  hasLevels,
  isLevelOf,
  levelById,
  onLevel,
  onlyOnLevel,
  resolveLevel,
  viewedLevelId,
  type LevelView,
  type SceneLevels,
} from './app/levels/sceneLevels';
export { everyLevelObjects, levelObjects, levelObjectsOn, type LevelObjectsState, type SceneObjects } from './app/levels/levelObjects';
export type { OnLevels, OnOneLevel, SceneLevel } from './app/types/sceneLevelTypes';

// ── Resources (hit points, stress, slots) ─────────────────────────────────────
export {
  clampValue,
  defeatedResources,
  defeatTest,
  holdsValue,
  isDefeated,
  isKillable,
  isSpent,
  restedResources,
  resourceUpdate,
  startingValue,
  withCurrent,
} from './app/resources/resourceValues';
export { isSocket, slottedResources, type SlottedResource } from './app/resources/resourceSlots';
export { shapeOf, visibleResources } from './app/resources/visibleResources';
export { PLAYER_AUDIENCES, playerAudience, shownToPlayersOn, withPlayerAudience, type PlayerAudience, type SideHolder } from './app/resources/playerAudience';
export { remainingShare, RESOURCE_COLORS, resourceColor } from './app/resources/resourceColors';
export * from './app/resources/resourceTypes';

// ── Initiative: sides and the defeated ────────────────────────────────────────
export { fightSides, listedBySides, listedSides, sideOf, type ListedSide } from './app/initiative/sides';
export { activeSides, enterSideRound, fightSideIds, rollSides, roundTurns } from './app/initiative/sideOrder';
export { combatantDefeated, defeatedCombatants } from './app/initiative/defeated';
export { collectionParty, entrySide, entryToken } from './app/initiative/party';
export { currentTurn, inFight, turnEntries } from './app/initiative/turnHolders';
export * as initiativeSideRules from './app/gameSystems/initiativeSideRules';
export * as diceRules from './app/gameSystems/diceRules';

// ── Dice: critical results and exploding faces ───────────────────────────────
export { defaultDiceOf, getDiceCrit, type DiceCrit } from './app/tools/diceCrit';
export { combinedSide, writtenSide, type WrittenSide } from './app/tools/writtenAdvantage';
export { explodingFaces, MAX_EXPLOSIONS } from './app/tools/diceExplosion';
export { DICE_SET_COLOURS, isDieColour, rollingRules } from './app/gameSystems/diceSets';
// The dice look (Atlas's global `diceColour` / `diceFont`, read with `getDiceLook`): its values and how they are checked.
export { DEFAULT_DICE_LOOK, isDiceColour, isDiceFont, parseHex, presetDiceHex, type DiceColour, type DiceFont, type DiceLook } from './app/dice3d/diceLook';
export { readableInk } from './app/dice3d/numeralInk';
export type { RollingDice } from './app/types/diceSetTypes';
export type * from './app/types/initiativeRulesTypes';
export type * from './app/types/initiativeTypes';

// ── Settings and constants ────────────────────────────────────────────────────
import { LASER_COLOR_SWATCHES } from './app/tools/laserPointerSettings';

/** Atlas's laser colours, in its order. Their names are Atlas's texts, which this package does not carry. */
export const LASER_COLORS: readonly string[] = LASER_COLOR_SWATCHES.map((swatch) => swatch.value);
export {
  DEFAULT_LASER_POINTER_SETTINGS,
  LASER_FADE_TIME,
  LASER_SIZE_MAX,
  LASER_SIZE_MIN,
  resolveLaserPointerSettings,
  type LaserPointerSettings,
} from './app/tools/laserPointerSettings';
export * as lightingConstants from './app/lighting/lightingConstants';
export * as pinIcons from './app/types/pinIcons';

// ── Measures: areas as Atlas shapes them, and their looks ────────────────────
export { shapedArea, circleCorners, type AreaShapeRules, type MeasureArea, type ShapedArea } from './app/measure/measureGeometry';
export { MEASURE_EFFECTS, readMeasureEffect, type MeasureEffect } from './app/measure/measureEffects';
export { ringBounds } from './app/measure/measureGeometry';
export { snapAreaEnd, snapAreaOrigin, snapRulerPoint } from './app/measure/measureSnap';
export { MAX_MEASURES, MAX_MEASURE_AUTHOR, MEASURE_SHAPES, type KeptMeasure, type Measurement, type MeasureShapeKind } from './app/measure/measureTypes';
export { DEFAULT_AREA_CELL_RULE, DEFAULT_CONE_END, type AreaCellRule, type ConeEnd } from './app/measure/areaRules';

// ── Drawings and texts (Atlas 0.16's reader): what is drawn, how, and what is kept from players ──────────────
export { annotationList, annotationOrder, readDrawing, readText, type AnnotationRecords } from './app/annotations/annotationList';
export type { Annotation, DrawingAnnotation, DrawDash, DrawEnds, DrawFill, DrawLayer, DrawShape, TextAnnotation, TextLook } from './app/annotations/annotationTypes';

// ── Weather (Atlas 0.22): the scene's kinds and reader, the wind's motion and the GLSL of every kind ──────────────
export { WEATHER_KINDS, readSceneWeather, type SceneWeather, type WeatherKind } from './app/lighting/sceneWeather';
export { weatherVelocities, windVector } from './app/pixi/weather/weatherMotion';
export { DriftTrack, MapMotionClock, MOTION_LOOP, PATTERN_TILE, loopTime } from './app/pixi/utils/mapMotion';
export { NOISE_GLSL } from './app/pixi/liquids/glsl/noiseGlsl';
export { WEATHER_GLSL } from './app/pixi/weather/glsl/weatherGlsl';
export { CLOUDS_GLSL } from './app/pixi/weather/glsl/cloudsGlsl';
export { EMBERS_GLSL } from './app/pixi/weather/glsl/embersGlsl';
export { MIST_GLSL } from './app/pixi/weather/glsl/mistGlsl';
export { RAIN_GLSL } from './app/pixi/weather/glsl/rainGlsl';
export { SAND_GLSL } from './app/pixi/weather/glsl/sandGlsl';
export { SNOW_GLSL } from './app/pixi/weather/glsl/snowGlsl';

// ── Measure-area effects (Atlas 0.22): the looks a kept area is drawn with, their GLSL, drifts, pieces and distance field ──
export { EFFECT_STILL_SECONDS, effectVelocities } from './app/pixi/measure/effects/effectMotion';
export { areaFrame, effectPieces, reachFrom, type AreaFrame, type EffectPiece, type Ring } from './app/pixi/measure/effects/effectPieces';
export { fieldDistance, liquidField, type LiquidField } from './app/pixi/liquids/liquidField';
export { fnv1a32 } from './app/utils/hashing';
export { EFFECT_GLSL } from './app/pixi/measure/effects/glsl/effectGlsl';
export { FIRE_GLSL } from './app/pixi/measure/effects/glsl/fireGlsl';
export { FROST_GLSL } from './app/pixi/measure/effects/glsl/frostGlsl';
export { LIGHTNING_GLSL } from './app/pixi/measure/effects/glsl/lightningGlsl';
export { MIST_GLSL as MIST_EFFECT_GLSL } from './app/pixi/measure/effects/glsl/mistGlsl';
export { RADIANCE_GLSL } from './app/pixi/measure/effects/glsl/radianceGlsl';
export { SHADOW_GLSL } from './app/pixi/measure/effects/glsl/shadowGlsl';

// ── Range marks: the rings of Ranges and the range check, as Atlas draws them (Atlas 0.19; players are told them online) ──
// Atlas 0.22's aura: the shape a kept circle that follows a token takes around it.
export { placeAura, type AuraRules, type PlacedAura } from './app/measure/auraArea';
export { rangeOutline, outlinePointAt, type RangeOrigin, type RangeOutline } from './app/measure/rangeOutline';
export { rangeCheckLine, rangeCheckText } from './app/measure/rangeCheck';
export type { PlacedToken, TokenGrid } from './app/measure/tokenDistance';
