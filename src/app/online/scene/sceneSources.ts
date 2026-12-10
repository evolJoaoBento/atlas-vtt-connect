/** What the scene hub needs of its neighbours, and the change detection its slots share with them. */
import type { BoardLook, GmCutscene } from './sceneContracts';
import type { HandoutSource } from '../handouts';
import type { CollectionGridDefaults, ConditionDefinition, FogOperation, InitiativeRules, ResourceDefinition, SceneSnapshot } from '@atlas-vtt/api-types';
import type { PresentedSceneSource } from '../atlas/presentedSource';
import type { AssetRegistry } from './AssetRegistry';
import { NO_DARKNESS, type Darkness } from './darknessFog';
import { FogCoverage } from './FogCoverage';
import { readAlignment } from './mapPlacement';
import type { PlayerViewRules } from './playerViewRules';
import type { MiniPlacement, ProjectedMovement, ProjectionContext } from './projectForPlayers';
import type { ResourceVisibilitySource } from './resourceVisibility';
import { fogTruncated, projectFog, type ProjectionMemo } from './projectRecords';
import type { SceneSession } from './sceneContracts';
import type { LightingSource } from './sceneLighting';
import { SCENE_LIMITS } from './sceneLimits';
import { addFogStats, fogOverRemoteLimits, fogStats, type FogStats } from './remoteFogLimits';
import type { MapSize } from './sceneTypes';
import type { GivenAreaLights } from './sceneAreaLights';
import type { GivenCuts } from './sceneCuts';
import { sentViewOf, toldForView, type ToldView } from './sceneToldView';
import type { GivenRanges } from './sceneRanges';

export type { PresentedSceneSource } from '../atlas/presentedSource';
export type { SceneSession } from './sceneContracts';

export interface PlayerViewSettingsSource {
  getLocalPlayerViewSettings(): PlayerViewRules;
  onChange(listener: () => void): () => void;
}

/** What every scene's projection reads: the session, the presented scene, the GM's rules and the collections' settings. */
export interface SceneProjectionOptions {
  session: SceneSession;
  presented: PresentedSceneSource;
  settings: PlayerViewSettingsSource;
  /** The session's content registry: fingerprints for the projection, and when to project again. */
  assets: Pick<AssetRegistry, 'idFor' | 'onChange'>;
  /** Tells the GM something; `OnlineSessionService` shows an Obsidian notice. */
  notify(message: string): void;
  /** What a lit scene hides from players; without it a scene saved lit shows players nothing but the dark map (`noLightingCapability`). */
  lighting?: LightingSource;
  /** The grid defaults of the collection holding the map at `mapPath`; tests leave it out. */
  collectionGrid?: (mapPath: string | null) => CollectionGridDefaults | null;
  /** The cone angle the GM measures with on the map at `mapPath`; tests leave it out. */
  coneAngle?: (mapPath: string | null) => number;
  /** The resources of the collection holding the map at `mapPath`, which decide the bars players see; without it none show. */
  resources?: (mapPath: string | null) => readonly ResourceDefinition[];
  /** The condition definitions of the collection holding the map at `mapPath`, which name the conditions players see; without it they go unnamed. */
  conditions?: (mapPath: string | null) => readonly ConditionDefinition[];
  /** The initiative rules of the collection holding the map at `mapPath`, which say whether the list is by sides before a fight; without it the list is in turn order. */
  initiativeRules?: (mapPath: string | null) => InitiativeRules;
  /** The movement of the map at `mapPath` (Atlas 0.15): its rules and each token's speed, as the GM's Atlas reads them; without it drags read as plain distances. */
  movement?: (mapPath: string | null) => ProjectedMovement | null;
  /** Calls `listener` when a collection's rules change or the asset index loads (its resources or initiative rules may differ); returns the stop. */
  watchResources?: (listener: () => void) => () => void;
  /** The dice look of each scene's collection, sent to its players; without it (an Atlas before API 1.18) none is sent. */
  diceLook?: DiceLookSource;
  /** The image the GM shows players; without it no scene carries a handout. */
  handout?: HandoutSource;
  /** What the GM lets players see of each resource per token and statblock; without it, what the collection shows. */
  resourceVisibility?: ResourceVisibilitySource;
  /** The 3D minis on tokens (the Tabletop extension's); without it no token carries one. */
  minis?: MiniSource;
  /** Tabletop's 3D board: what the GM gave each map, for players on the board; without it no board extras are made. */
  board?: BoardSource;
}

/** A 3D pose in the board's world: x and z are the map's x and y in pixels, y is up. */
export interface BoardPose { eye: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }

/** The Tabletop extension's board, as `connect/tabletopMinis.ts` reads it. */
export interface BoardSource {
  /** Whether a Tabletop that shares its board is there. */
  available(): boolean;
  /** What the GM gave the map on the board, for the floor Atlas shows; with `level`, for that floor of the scene. */
  lookFor(mapPath: string, level?: string): BoardLook | null;
  /** The GM's 3D view of the map (its players' window, else its board); null when none shows it. */
  camera(mapPath: string): BoardPose | null;
  /** Calls `listener` when Tabletop arrives or leaves, or a map's look changes; returns the stop. */
  subscribe(listener: () => void): () => void;
  /** Calls `listener` (often) while the GM's 3D camera moves; returns the stop. */
  subscribeCamera(listener: () => void): () => void;
  /** What the GM's board tells players of its range marks on the map at `mapPath` (the rings of Ranges, the range check), or null for none; absent without a Tabletop that offers them. */
  rangeMarks?(mapPath: string): GivenRanges | null;
  /** Calls `listener` when what `rangeMarks` gives may have changed; returns the stop. */
  subscribeRanges?(listener: () => void): () => void;
  /** Where the GM's board says walls cut its kept areas on the map at `mapPath` (for a 2D page, which has no walls), or null for none; absent without a Tabletop that offers them. */
  measureCuts?(mapPath: string): { cuts: GivenCuts; view?: ToldView } | null;
  /** Calls `listener` when what `measureCuts` gives may have changed; returns the stop. */
  subscribeCuts?(listener: () => void): () => void;
  /** The cutscene running on the GM's board (Tabletop's `api.cutscene`), or null; absent without a Tabletop that offers one. */
  cutscene?(): GmCutscene | null;
  /** Calls `listener` when `cutscene()` changed (started, stepped, changed scene, ended); returns the stop. */
  subscribeCutscene?(listener: () => void): () => void;
  /** Live runs only: the GM's own board camera. */
  cutsceneCamera?(): BoardPose | null;
  subscribeCutsceneCamera?(listener: () => void): () => void;
}

/** The minis standing on each map's tokens, as the Tabletop extension keeps them (`connect/tabletopMinis.ts`). */
export interface MiniSource {
  /** The minis on the tokens of the map at `mapPath`, by token id. */
  forMap(mapPath: string | null): Readonly<Record<string, MiniPlacement>>;
  /** Calls `listener` when a mini is placed, changed or removed; returns the stop. */
  subscribe(listener: () => void): () => void;
}

/** The dice look of a map's collection, as the GM's Atlas has it (`dice.lookFor`, API 1.18); players are sent it with the scene. */
export interface DiceLookSource {
  /** The look the collection holding `mapPath` throws in (a full look id), `''` or null for Atlas's own dice or none. */
  lookFor(mapPath: string | null): Promise<string | null>;
  /** Calls `listener` when a look choice may have changed (a collection's, or the default); returns the stop. */
  watch(listener: () => void): () => void;
}

export type Slice = readonly unknown[];

/**
 * The snapshot fields the projection reads (`SCENE_FIELD_COVERAGE`), each record by reference: the
 * snapshot's `objects` and `widgets` wrappers are new on every snapshot, their records are the store's.
 * Changes elsewhere (camera, selection, tools) send nothing.
 */
export function sliceOf(snapshot: SceneSnapshot): Slice {
  return [
    snapshot.background, snapshot.grid, snapshot.objects.tokens, snapshot.objects.texts, snapshot.objects.drawings,
    snapshot.objects.fog, snapshot.widgets.settings, snapshot.widgets.values, snapshot.initiative,
    snapshot.initiativeTrackerOpen, snapshot.lighting,
    // Walls and lights: what players on Tabletop's 3D board see of them (`projectBoard`).
    (snapshot.objects as { walls?: unknown }).walls, (snapshot.objects as { lights?: unknown }).lights,
    // A stock Atlas's snapshot carries its note pins (an Atlas API's has none): the readable ones go to players.
    (snapshot.objects as { pins?: unknown }).pins,
    // And its token settings: the instance badges and ring size players see follow them.
    (snapshot as { tokenSettings?: unknown }).tokenSettings,
    // The zones' light and the openings of the level shown (`projectBoard`), and the levels below it (a stock Atlas's snapshot carries them).
    (snapshot.objects as { lightZones?: unknown }).lightZones, (snapshot.objects as { levelSurfaces?: unknown }).levelSurfaces,
    // The scene's weather (`projectBoard`).
    (snapshot as { weather?: unknown }).weather,
    // The fog's picture (`projectBoard`).
    (snapshot as { fogLook?: unknown }).fogLook,
    ...levelStackSlice((snapshot as { levelStack?: unknown }).levelStack),
  ];
}

/** The parts of a snapshot's `levelStack` a change of which is a change of the board (each by reference). */
function levelStackSlice(stack: unknown): unknown[] {
  if (typeof stack !== 'object' || stack === null) return [undefined, undefined, undefined, undefined];
  const { levels, viewed, surfaces, tokens } = stack as Record<string, unknown>;
  return [levels, viewed, surfaces, tokens];
}

export function sameSlice(a: Slice, b: Slice): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Changes are batched and sent at most this often. */
export const SCENE_TICK_MS = 50;

export const SCENE_TOO_LARGE_NOTICE = 'This scene is too large to send to online players.';
export const FOG_TRUNCATED_NOTICE = 'This scene has too much fog to show to online players.';

/** What players cannot see under the fog; a lit scene's texts and drawings are checked by the raster itself (`LightingFrame.shows`). */
export interface FogCoverages {
  coverage: FogCoverage;
  /**
   * The GM's fog and the darkness have more operations than the wire holds, so some would not be sent, or more than Atlas's
   * remote view works out (`REMOTE_FOG_LIMITS`: operations, points in all, points in one operation, a brush wider than the map).
   */
  truncated: boolean;
}

/** Coverage rasterised from the fog players receive, rebuilt only when the fog changes; a new darkness never replays it. */
export class FogCoverageCache {
  private fog: { fog: Readonly<Record<string, FogOperation>>; coverage: FogCoverage; dropped: boolean; stats: FogStats } | null = null;

  /** `map`: the size players get, which the brush limit reads. */
  get(fog: Readonly<Record<string, FogOperation>>, memo: ProjectionMemo, darkness: Darkness = NO_DARKNESS, map: MapSize = { width: 0, height: 0 }): FogCoverages {
    if (!this.fog || this.fog.fog !== fog) {
      const projected = projectFog(fog, memo);
      this.fog = { fog, coverage: FogCoverage.fromPlayerFog(projected), dropped: fogTruncated(fog, memo), stats: fogStats(projected) };
    }
    // The darkness is one operation; the GM's fog is counted once per change of its operations.
    const sent = addFogStats(this.fog.stats, fogStats(darkness.fog));
    const truncated = this.fog.dropped || Object.keys(fog).length + Object.keys(darkness.fog).length > SCENE_LIMITS.records || fogOverRemoteLimits(sent, map);
    return { coverage: this.fog.coverage, truncated };
  }
}

/** Where the GM's board says walls cut its kept areas on `mapPath`; a board that fails to answer tells none. */
function readCutsGiven(board: Pick<BoardSource, 'measureCuts'>, mapPath: string | null, snapshot?: Parameters<typeof sentViewOf>[0]): GivenCuts | null {
  try {
    const given = mapPath === null ? null : board.measureCuts?.(mapPath) ?? null;
    // Cuts made on another level or scene tab of the same map are not this scene's.
    return given && (!snapshot || toldForView(given.view, sentViewOf(snapshot))) ? given.cuts : null;
  } catch (error) {
    console.warn('[Atlas VTT Connect] Could not read the Tabletop measure cuts:', error);
    return null;
  }
}

/** The lights the GM's board says its kept areas give on `mapPath` (the look's `areaLights`); a board that fails to answer tells none. */
function readAreaLightsGiven(board: Pick<BoardSource, 'lookFor'>, mapPath: string | null): GivenAreaLights | null {
  try {
    return mapPath === null ? null : board.lookFor(mapPath)?.areaLights ?? null;
  } catch (error) {
    console.warn('[Atlas VTT Connect] Could not read the Tabletop area lights:', error);
    return null;
  }
}

/** What the GM's board tells of its range marks on `mapPath`; a board that fails to answer tells none. */
export function readGiven(board: Pick<BoardSource, 'rangeMarks'>, mapPath: string | null, snapshot?: Parameters<typeof sentViewOf>[0]): GivenRanges | null {
  try {
    const given = mapPath === null ? null : board.rangeMarks?.(mapPath) ?? null;
    // Marks made on another level or scene tab of the same map are not this scene's; without a snapshot only the path is told apart.
    return given && (!snapshot || toldForView(given.view, sentViewOf(snapshot))) ? given : null;
  } catch (error) {
    console.warn('[Atlas VTT Connect] Could not read the Tabletop range marks:', error);
    return null;
  }
}

/** What the projection needs of the presented scene besides the snapshot's slice. */
export function sceneContext(
  snapshot: SceneSnapshot,
  options: Pick<SceneProjectionOptions, 'collectionGrid' | 'coneAngle' | 'resources' | 'conditions' | 'initiativeRules' | 'handout' | 'resourceVisibility' | 'minis' | 'movement' | 'board'>,
): Pick<ProjectionContext, 'mapSize' | 'mapAlignment' | 'collectionGrid' | 'coneAngle' | 'resources' | 'conditions' | 'initiativeRules' | 'handout' | 'resourceShows' | 'minis' | 'movement' | 'ranges' | 'cuts' | 'areaLights'> {
  const { mapPath } = snapshot;
  const mapAlignment = readAlignment((snapshot as { mapAlignment?: unknown }).mapAlignment);
  const coneAngle = options.coneAngle?.(mapPath);
  const initiativeRules = options.initiativeRules?.(mapPath);
  return {
    mapSize: snapshot.mapSize,
    ...(mapAlignment ? { mapAlignment } : {}),
    collectionGrid: options.collectionGrid?.(mapPath) ?? null,
    ...(coneAngle !== undefined && { coneAngle }),
    resources: options.resources?.(mapPath) ?? [],
    ...(options.resourceVisibility ? { resourceShows: options.resourceVisibility.forMap(mapPath) } : {}),
    conditions: options.conditions?.(mapPath) ?? [],
    ...(options.handout ? { handout: options.handout.current() } : {}),
    ...(initiativeRules && { initiativeRules }),
    ...(options.minis ? { minis: options.minis.forMap(mapPath) } : {}),
    ...(options.movement ? { movement: options.movement(mapPath) } : {}),
    ...(options.board?.rangeMarks ? { ranges: readGiven(options.board, mapPath, snapshot) } : {}),
    ...(options.board?.measureCuts ? { cuts: readCutsGiven(options.board, mapPath, snapshot) } : {}),
    // Only a Tabletop that tells the lights of areas (an older one's look has none: then the field is left out).
    ...(options.board?.available() ? { areaLights: readAreaLightsGiven(options.board, mapPath) } : {}),
  };
}
