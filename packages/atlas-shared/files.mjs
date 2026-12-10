// The stock Atlas VTT files copied verbatim into packages/atlas-shared/src/app, relative to Atlas's src/app.
// To add one: list it here, run `npm run sync:shared -- --atlas <checkout>`, and export what is needed from src/index.ts.
export const ATLAS_TAG = '0.22.0';
export const FILES = [
  // Atlas 0.16's reader of drawings and texts: what is drawn, what is hidden from players, what is passed over.
  'annotations/annotationFit.ts',
  'annotations/annotationList.ts',
  'annotations/annotationTypes.ts',
  'annotations/drawSizes.ts',
  'characters/playerTokens.ts',
  'gameSystems/diceRules.ts',
  'gameSystems/diceSets.ts',
  'dice3d/diceLook.ts',
  'dice3d/numeralInk.ts',
  'dice3d/stageTone.ts',
  // Atlas 0.20: the dice look's colour presets (diceLook.ts reads them).
  'appearance/colourPresets.ts',
  'resources/playerAudienceFields.ts',
  'resources/playerAudience.ts',
  'gameSystems/initiativeSideRules.ts',
  'grid/cellNumbering.ts',
  'grid/gridDistance.ts',
  'grid/gridOffset.ts',
  'grid/gridPlacement.ts',
  'grid/hexGeometry.ts',
  'grid/hexLattice.ts',
  'grid/measurementFormat.ts',
  'grid/movementCost.ts',
  'grid/squareLattice.ts',
  'initiative/defeated.ts',
  'initiative/initiativeDice.ts',
  'initiative/party.ts',
  'initiative/sideOrder.ts',
  'initiative/sides.ts',
  'initiative/turnHolders.ts',
  'levels/levelObjects.ts',
  'levels/sceneLevels.ts',
  'lighting/lightingConstants.ts',
  'lighting/srgb.ts',
  // Atlas 0.22's scene weather: its kinds and reader, the wind's motion, and the GLSL of every kind (the 2D page draws them in its own WebGL canvas).
  'lighting/sceneWeather.ts',
  // Atlas 0.22's aura: the shape a kept circle that follows a token takes (`placeAura`); its two stood-in imports are below.
  'measure/auraArea.ts',
  'measure/areaRules.ts',
  'measure/dragDistance.ts',
  'measure/dragMovement.ts',
  'measure/measureEffects.ts',
  'measure/measureGeometry.ts',
  'measure/measureGrid.ts',
  'measure/measureSnap.ts',
  'measure/measureTypes.ts',
  'measure/movementRules.ts',
  'measure/rangeCheck.ts',
  'measure/rangeOutline.ts',
  'measure/reachSteps.ts',
  'measure/tokenDistance.ts',
  'measure/measureTokens.ts',
  'pixi/tokenPlacement/placementLayout.ts',
  'measure/tokenHeight.ts',
  'measure/turnMoves.ts',
  'pixi/liquids/glsl/noiseGlsl.ts',
  'pixi/token-renderer/tokenSizing.ts',
  'pixi/utils/animationFrames.ts',
  'pixi/utils/mapMotion.ts',
  // Atlas 0.22's measure-area effects (fire, frost, lightning, mist, radiance, shadow): the GLSL of every look, the drifts and still moment, the pieces
  // an area's rings make and the distance field the shader fades by (the 2D page draws them in its own WebGL canvas).
  'pixi/measure/effects/effectMotion.ts',
  'pixi/measure/effects/effectPieces.ts',
  'pixi/measure/effects/glsl/effectGlsl.ts',
  'pixi/measure/effects/glsl/fireGlsl.ts',
  'pixi/measure/effects/glsl/frostGlsl.ts',
  'pixi/measure/effects/glsl/lightningGlsl.ts',
  'pixi/measure/effects/glsl/mistGlsl.ts',
  'pixi/measure/effects/glsl/radianceGlsl.ts',
  'pixi/measure/effects/glsl/shadowGlsl.ts',
  'pixi/liquids/liquidField.ts',
  'pixi/weather/glsl/cloudsGlsl.ts',
  'pixi/weather/glsl/embersGlsl.ts',
  'pixi/weather/glsl/mistGlsl.ts',
  'pixi/weather/glsl/rainGlsl.ts',
  'pixi/weather/glsl/sandGlsl.ts',
  'pixi/weather/glsl/snowGlsl.ts',
  'pixi/weather/glsl/weatherGlsl.ts',
  'pixi/weather/weatherMotion.ts',
  'resources/resourceColors.ts',
  'resources/resourceSlots.ts',
  'resources/resourceTypes.ts',
  'resources/resourceValues.ts',
  'resources/visibleResources.ts',
  'tools/diceCrit.ts',
  'tools/diceExplosion.ts',
  'tools/laserPointerSettings.ts',
  'tools/pinLabels.ts',
  'tools/writtenAdvantage.ts',
  'types/collectionSettingsTypes.ts',
  'types/diceRulesTypes.ts',
  'types/diceSetTypes.ts',
  'types/gridTypes.ts',
  'types/initiativeRulesTypes.ts',
  'types/initiativeTypes.ts',
  'types/pinIconPaths.ts',
  'types/pinIcons.ts',
  // Atlas 0.22: pinIconPaths.ts reads its icons from the widget icon paths at run time.
  'types/widgetIcons.ts',
  'types/sceneLevelTypes.ts',
  'utils/guards.ts',
  'utils/hexColor.ts',
];

/**
 * A stubbed type that cannot be `any`: a copied file passes a function where this type is expected, and its parameter
 * would have no type. The shape given here is the least the copied code needs, never more than Atlas's own.
 */
export const STUB_TYPES = {
  // Atlas: the token on the map. A stand-in open to every field, with the side and vision Atlas 0.20's playerAudience
  // picks optional as on Atlas's own (a Pick of `any` would make them required).
  'types.ts': { TokenEntity: "Partial<Record<'side' | 'vision' | 'resources', any>> & Record<string, any>" },
  // Atlas: `(object: object) => boolean`; its file's run-time closure is 31 files of map stretching.
  'grid/mapStretchObjects.ts': { MovesWithMap: '(object: any) => boolean' },
  // Atlas: one die of a roll; its file is the formula parser. The stand-in has the fields the dice files read and write.
  // Atlas: a box on the map; its file is the lighting's polygon bounds.
  'vision/polygonBounds.ts': { Box: "Record<'minX' | 'minY' | 'maxX' | 'maxY', number>" },
  'tools/diceFormula.ts': {
    RolledDie: "Record<'die', string> & Record<'value' | 'max', number> & Partial<Record<'negative' | 'exploded' | 'rerolled' | 'dropped' | 'advantage', true>>",
  },
};

/**
 * Atlas files that are not copied and not stubbed, but stood in for: a copied file imports them at run time, and what
 * they would bring is too much and not rules. Each is written by the sync with the text given here.
 * - `i18n/index.ts`: Atlas's texts in every language (about 110 files). A few rule files name a label with `t`; the
 *   stand-in gives the key back. Nothing the package exports may show such a label.
 * - `measure/areaOnMap.ts`, `measure/keptMeasures.ts`: what `auraArea.ts` imports for walls (`AuraOnMapMemo`) and for who sees an
 *   aura (`keptAudience`): the cut of an area by walls (about 12 files of wall geometry) and the reader of Atlas's file
 *   of measures (the lighting's emissions). `placeAura`, the shape, uses neither; the stand-ins throw when called.
 */
export const BOUNDARIES = {
  'measure/areaOnMap.ts': [
    "// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's measure/areaOnMap.ts is not copied: it cuts areas by walls.",
    '/** Atlas: a map as an area is cut on it. */',
    'export type AreaMap = any;',
    '/** Atlas: an area as it lies on a map, cut by walls. */',
    'export type AreaOnMap = any;',
    "const absent = (): never => { throw new Error('Atlas\\'s measure/areaOnMap.ts is not part of packages/atlas-shared'); };",
    'export const shapeOnMap = (..._args: unknown[]): never => absent();',
    'export const sameAreaMap = (..._args: unknown[]): never => absent();',
    '',
  ].join('\n'),
  'measure/keptMeasures.ts': [
    "// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's measure/keptMeasures.ts is not copied: it reads Atlas's file of measures.",
    "export const isAura = (..._args: unknown[]): never => { throw new Error('Atlas\\'s measure/keptMeasures.ts is not part of packages/atlas-shared'); };",
    '',
  ].join('\n'),
  // Atlas's vision/visibility.ts is the lighting's polygon sweep (about 12 files of wall geometry); what is read from it here is one pure function,
  // `pointInPolygon`, which the sync lifts out of Atlas's source word for word (`extract`), after the type names the file's other readers take.
  'vision/visibility.ts': {
    header: [
      "// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's vision/visibility.ts is not copied: it is the lighting's sweep.",
      '// The functions below are lifted from it unchanged; its types are named here as `any` (or the shape the lifted code reads).',
      '/** Atlas: a map\'s size. */',
      'export type MapBounds = any;',
      'type Point = { x: number; y: number };',
      'type Polygon = Point[];',
      '',
    ],
    extract: ['pointInPolygon'],
  },
  // Atlas's utils/hashing.ts is its hashes for files and dice; what is read from it here is `fnv1a32`, the hash that seeds an effect's pattern.
  'utils/hashing.ts': {
    header: ["// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's utils/hashing.ts is not copied: `fnv1a32` is lifted from it unchanged.", ''],
    extract: ['fnv1a32'],
  },
  'i18n/index.ts': [
    "// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's i18n is not copied: its texts are not rules.",
    '// `t` gives the key back, so a label made here is never shown; show Atlas\'s own, or one of the plugin\'s.',
    'export const t = (key: string, ..._rest: unknown[]): string => key;',
    '/** Atlas: the union of its text keys; any key here. */',
    'export type MessageKey = string;',
    '',
  ].join('\n'),
};
