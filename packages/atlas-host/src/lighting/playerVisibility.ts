/**
 * `lighting.playerVisibility` and `lighting.watch` on a stock Atlas VTT, which has no extension API. Shared by Connect
 * (what it sends players) and Tabletop (the GM's player window of the 3D board); Tabletop copies it by `sync:connect`.
 *
 * What the GM's player window shows of a lit scene is worked out from what the view's lighting hands out
 * (`renderer.lightingFeature.controller`, private and duck-typed like everything the stand-in reads): its sight, ambient
 * light and light reaches, which the ported rules (`darknessRaster`) turn into the map cell by cell, and the token
 * perception of the players' frame (`TokenRenderer.playerFramePerception`, which also hides what committed fog covers).
 * Nothing of walls, lights or sight leaves this file: only what they decide.
 *
 * Fails closed. Whatever cannot be read, or is not the scene's yet, is `pending` (players see nothing); `unlit` is
 * answered only where Atlas itself shows the scene unlit: dynamic lighting switched off, or a scene saved unlit.
 * What is left out shows players less, never more: the footprints of tokens seen in the dark and the explored memory.
 */
import type { BelowVisibility, Disposer, LightingApi, Perception, PlayerVisibility, PlayerVisibilityOptions } from './types';
import { readStack, shownAt, type LevelStack } from './levelStack';
import { darknessRaster, MAX_DARKNESS_CELLS_PER_SIDE, type DarknessRaster, type ExploredImage, type Lighting, type MapSize } from './darknessRaster';
import { coneRegionsOf } from './coneRegions';
import { ExploredFollower, type ExploredDecoder } from './exploredMemory';
import type { AmbientLight, LightReach, Point, Polygon, SenseRules, Sight, SightRegion } from './visionRules';

/** The cells per side a caller may ask for, and what it gets when it asks for none. */
const CELLS = { min: 16, max: 1024, default: MAX_DARKNESS_CELLS_PER_SIDE } as const;
/** How often a watched, lit view is asked whether its sight changed: the controller says so itself where it can be hooked. */
const WATCH_POLL_MS = 250;
/** Rasters kept in all: callers rarely ask for more than one or two cell counts of a view. */
const KEPT_RASTERS = 8;

const UNLIT: PlayerVisibility = Object.freeze({ status: 'unlit' });
const PENDING: PlayerVisibility = Object.freeze({ status: 'pending' });

interface Store<T> {
  getState(): T;
  subscribe(listener: () => void): () => void;
}

/** What the lighting reads of a stock map view's scene. */
export interface LightingScene {
  mapLoaded: boolean;
  isMapLoading: boolean;
  mapPath?: string | null | undefined;
  /** The scene's explored memory as saved (a PNG data URL), and the count of edits made to it. */
  exploredMask?: string | null | undefined;
  /** The saved memories of the levels after the first, by level id (the first level's is `exploredMask`). */
  exploredMasks?: unknown;
  exploredEdits?: number | undefined;
  /** The scene's levels, and the one the view shows (an unset or unknown one reads as the first, as Atlas's `viewedLevelId`). */
  levels?: unknown;
  viewedLevel?: unknown;
  lighting: { enabled: boolean; exploredMemory?: boolean | undefined };
  objects: { tokens: Record<string, unknown>; fog?: unknown; walls?: unknown; rooms?: unknown; lights?: unknown };
}

export interface LightingView {
  readonly viewId: string;
  readonly atlasStore: Store<LightingScene>;
  readonly renderer?: unknown;
}

export interface PlayerVisibilityDeps {
  /** Who says so in the console (default `Atlas VTT Connect`). */
  label?: string;
  /** The open map view with this id, or null. */
  view(viewId: string): LightingView | null;
  /** The loaded map's size in world pixels; 0 × 0 while none is loaded. */
  mapSize(view: LightingView): MapSize;
  /** Whether Atlas's dynamic lighting experiment is on; null when Atlas's settings cannot be read. */
  dynamicLighting(): boolean | null;
  /** Registers a disposer to run when the extension unloads; returns a function that runs and forgets it. */
  add(dispose: Disposer): Disposer;
  /** Replaces the decoding of explored masks and the clock; tests pass their own. */
  explored?: { decode?: ExploredDecoder; now?: () => number };
}

/** The view's lighting as the controller hands it out. */
interface SceneLightingView {
  isEnabled(): boolean;
  sightIsCurrent(): boolean;
  currentSight(): unknown;
  ambientLight(): unknown;
  lightReaches(): unknown;
}

interface Controller {
  readonly renderer: SceneLightingView;
  playerSight(): unknown;
  onSightChange?: (...args: unknown[]) => unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> => (typeof value === 'object' || typeof value === 'function') && value !== null;
const field = (target: unknown, name: string): unknown => (isObject(target) ? target[name] : undefined);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPoint = (value: unknown): value is Point => isObject(value) && isNumber(value.x) && isNumber(value.y);
const isPolygon = (value: unknown): value is Polygon => Array.isArray(value) && value.every(isPoint);
const SEEING = new Set(['none', 'normal', 'as-bright', 'as-dim']);
const isSeeing = (value: unknown): boolean => typeof value === 'string' && SEEING.has(value);

/**
 * The view's lighting controller, or null while Atlas has none (dynamic lighting off, or not built yet) or it cannot be
 * read. Atlas 0.9.1 made dynamic lighting standard: the controller is the renderer's own `lighting`; before, the
 * experiment's feature held it (`lightingFeature.controller`).
 */
function controllerOf(view: LightingView): Controller | null {
  const own = field(view.renderer, 'lighting');
  const controller = isObject(own) && typeof own.playerSight === 'function' ? own : field(field(view.renderer, 'lightingFeature'), 'controller');
  const lighting = field(controller, 'renderer');
  const names = ['isEnabled', 'sightIsCurrent', 'currentSight', 'ambientLight', 'lightReaches'] as const;
  if (!isObject(controller) || typeof controller.playerSight !== 'function' || !isObject(lighting) || names.some((name) => typeof lighting[name] !== 'function')) return null;
  return controller as unknown as Controller;
}

/** How the players' frame perceives each token (`TokenRenderer.playerFramePerception`, committed fog included); null where it cannot be had. */
function perceptionOf(view: LightingView, controller: Controller): ((id: string) => unknown) | null {
  const get = field(view.renderer, 'getTokenRenderer');
  if (typeof get !== 'function') return null;
  const tokens = (get as () => unknown).call(view.renderer);
  const frame = field(tokens, 'playerFramePerception');
  if (typeof frame !== 'function') return null;
  const perceive = (frame as (sight: unknown) => unknown).call(tokens, controller.playerSight());
  return typeof perceive === 'function' ? (perceive as (id: string) => unknown) : null;
}

function readSense(value: unknown): SenseRules | null {
  if (!isObject(value) || !isObject(value.sees)) return null;
  const { bright, dim, dark, magicalDark } = value.sees;
  if (![bright, dim, dark, magicalDark].every(isSeeing)) return null;
  if ((value.reveals !== 'all' && value.reveals !== 'creatures') || typeof value.lineOfSight !== 'boolean' || typeof value.precise !== 'boolean') return null;
  return value as unknown as SenseRules;
}

function readSight(value: unknown): Sight | null {
  if (!isObject(value) || typeof value.all !== 'boolean' || !Array.isArray(value.regions)) return null;
  for (const region of value.regions as unknown[]) {
    if (!isObject(region) || !readSense(region.sense) || !isPoint(region.origin) || !isNumber(region.radius)) return null;
    if (region.polygon !== null && !isPolygon(region.polygon)) return null;
  }
  return value as unknown as Sight & { regions: SightRegion[] };
}

function readAmbient(value: unknown): AmbientLight | null {
  if (!isObject(value) || !isNumber(value.ambient)) return null;
  for (const key of ['litThreshold', 'brightThreshold'] as const) if (value[key] !== undefined && !isNumber(value[key])) return null;
  const { zones } = value;
  if (zones !== undefined) {
    if (!Array.isArray(zones)) return null;
    for (const zone of zones as unknown[]) if (!isObject(zone) || !isNumber(zone.ambient) || !isPolygon(zone.polygon)) return null;
  }
  return value as unknown as AmbientLight;
}

function readReaches(value: unknown): LightReach[] | null {
  if (!Array.isArray(value)) return null;
  for (const reach of value as unknown[]) {
    if (!isObject(reach) || !isPoint(reach.origin) || !isNumber(reach.bright) || !isNumber(reach.dim) || !isPolygon(reach.polygon)) return null;
    if ((reach.darkness !== undefined && typeof reach.darkness !== 'boolean') || (reach.priority !== undefined && !isNumber(reach.priority))) return null;
  }
  return value as LightReach[];
}

/**
 * Whether the engine's explored memory holds the scene's mask and was not lost with a graphics context
 * (`LightingRenderer.memory`: `ready`, `texture`, `contextLost`). The line-of-sight fallback has none, and shows none.
 */
function memoryIsIn(controller: Controller): boolean {
  const inner = field(controller.renderer, 'view');
  const memory = field(inner, 'memory');
  return isObject(memory) && memory.ready === true && Boolean(memory.texture) && memory.contextLost === false;
}

/**
 * The level whose memory the view shows, and that memory as saved: Atlas's `viewedLevelId` and `exploredMaskOf` (the first level's is
 * `exploredMask`, the others' are `exploredMasks`). A scene with one level or none has the one memory. Every level has its own: the
 * first level's must not stand in for the others'.
 */
function exploredOfLevel(state: LightingScene): { level: string | null; mask: string | null } {
  const levels = Array.isArray(state.levels) ? (state.levels as unknown[]).flatMap((each) => (isObject(each) && typeof each.id === 'string' ? [each.id] : [])) : [];
  if (levels.length < 2) return { level: null, mask: typeof state.exploredMask === 'string' ? state.exploredMask : null };
  const level = typeof state.viewedLevel === 'string' && levels.includes(state.viewedLevel) ? state.viewedLevel : levels[0]!;
  const saved = level === levels[0] ? state.exploredMask : field(state.exploredMasks, level);
  return { level, mask: typeof saved === 'string' ? saved : null };
}

function cellsPerSide(asked: unknown): number {
  return isNumber(asked) ? Math.min(CELLS.max, Math.max(CELLS.min, Math.round(asked))) : CELLS.default;
}

const PERCEPTIONS = new Set<string>(['seen', 'sensed', 'unseen']);

/** A level below as Atlas's `BelowLevel` hands out what the rules read of it. */
interface BelowRule {
  index: number;
  sight: Sight;
  ambient: AmbientLight;
  reaches: LightReach[];
}

/** The levels below the view draws through its openings (`LevelsBelow`, private like the rest the reader reaches for): the stack and each ready level. */
function belowLevelsOf(controller: Controller): { stack: LevelStack; levels: Array<{ id: string; rule: BelowRule; fog: { covers(point: Point): boolean }; roofed: (point: Point) => boolean }> } | null {
  const below = field(field(controller.renderer, 'view'), 'levelsBelow');
  if (!isObject(below) || typeof below.currentStack !== 'function') return null;
  const stack = readStack((below.currentStack as () => unknown).call(below));
  const map = below.levels;
  if (!stack || !stack.box || !(map instanceof Map)) return null;
  const levels: Array<{ id: string; rule: BelowRule; fog: { covers(point: Point): boolean }; roofed: (point: Point) => boolean }> = [];
  for (const [id, level] of map as Map<unknown, unknown>) {
    if (typeof id !== 'string' || !isObject(level) || typeof level.ready !== 'function' || typeof level.belowSight !== 'function' || typeof level.fogCoverage !== 'function' || typeof level.roofCovers !== 'function') continue;
    if (!(level.ready as () => unknown).call(level)) continue;
    const rule = (level.belowSight as (stack: LevelStack) => unknown).call(level, stack);
    const fog = (level.fogCoverage as () => unknown).call(level);
    // Committed fog that cannot be read hides the level, as Atlas's does; fog not yet worked out is not known either.
    if (!isObject(rule) || !isNumber(rule.index) || !isObject(fog) || typeof fog.covers !== 'function') continue;
    const sight = readSight(rule.sight);
    const ambient = readAmbient(rule.ambient);
    const reaches = readReaches(rule.reaches);
    if (!sight || !ambient || !reaches) continue;
    levels.push({ id, rule: { index: rule.index, sight, ambient, reaches }, fog: fog as { covers(point: Point): boolean }, roofed: (point) => (level.roofCovers as (point: Point) => unknown).call(level, point) !== false });
  }
  return { stack, levels };
}

interface Built {
  inputs: readonly unknown[];
  raster: DarknessRaster;
}

/** Shares one hook on a controller's `onSightChange` between the watches on its view; the controller says when its sight changed. */
class SightHooks {
  private readonly hooks = new WeakMap<Controller, { listeners: Set<() => void>; restore: () => void }>();

  /** Runs `listener` after the controller's sight changes; returns the function that stops it. Unhooks with the last listener. */
  on(controller: Controller, listener: () => void): () => void {
    let hook = this.hooks.get(controller);
    if (!hook) {
      const listeners = new Set<() => void>();
      const original = controller.onSightChange as ((...args: unknown[]) => unknown) | undefined;
      if (typeof original !== 'function') return () => undefined;
      const wrapper = function (this: unknown, ...args: unknown[]): unknown {
        const result = original.apply(this, args);
        for (const each of [...listeners]) each();
        return result;
      };
      controller.onSightChange = wrapper;
      const restore = (): void => {
        // The prototype's own method comes back; something that wrapped ours since stays, with ours inside it.
        if (controller.onSightChange === wrapper) delete controller.onSightChange;
      };
      hook = { listeners, restore };
      this.hooks.set(controller, hook);
    }
    const { listeners } = hook;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        hook.restore();
        this.hooks.delete(controller);
      }
    };
  }
}

/** What the levels below were last drawn from, for a watch: their stack, sight, light and fog (and the tokens, while a level shows through an opening). */
function belowSignature(controller: Controller | null, state: LightingScene): readonly unknown[] {
  if (!controller) return [];
  try {
    const read = belowLevelsOf(controller);
    if (!read) return [];
    return [read.stack, state.objects.tokens, ...read.levels.flatMap(({ rule, fog }) => [rule.sight, rule.ambient, rule.reaches, fog])];
  } catch {
    return [];
  }
}

export function playerVisibilityApi(deps: PlayerVisibilityDeps): LightingApi {
  const label = deps.label ?? 'Atlas VTT Connect';
  const rasters = new Map<string, Built>();
  // One token's sight (a point of view), the same object while the view's sight is.
  const alone = new WeakMap<Sight, Map<string, Sight>>();
  const sightOf = (sight: Sight, token: string): Sight => {
    const byToken = alone.get(sight) ?? new Map<string, Sight>();
    alone.set(sight, byToken);
    let own = byToken.get(token);
    if (!own) {
      own = { all: false, regions: sight.regions.filter((region) => region.tokenId === token) };
      byToken.set(token, own);
    }
    return own;
  };
  const hooks = new SightHooks();
  const belowKept = new Map<string, { inputs: readonly unknown[]; shown: Uint8Array; cellSize: number; cols: number; rows: number }>();

  /**
   * What players are shown of the levels below through the view's openings: Atlas's own answers (the level's sight below, its light, its
   * committed fog, the stack that says where each level shows) laid on the same cells as the view's own. A level's cell shows only where the
   * stack shows that level at every sample of it, the level's sight and light show the map there, and its fog does not cover it. The explored
   * memory of a level below is left out: that shows less, never more. A roof over a cell's centre hides the cell. Null where Atlas's answers cannot be read.
   */
  const belowOf = (view: LightingView, controller: Controller, state: LightingScene, cells: number, map: MapSize): BelowVisibility | null => {
    const read = belowLevelsOf(controller);
    const perceiveFn = field(controller.renderer, 'belowTokenPerception');
    if (!read || typeof perceiveFn !== 'function') return null;
    const perceive = (perceiveFn as () => unknown).call(controller.renderer);
    if (typeof perceive !== 'function') return null;
    const levels: Record<string, { cellSize: number; cols: number; rows: number; shown: Uint8Array }> = {};
    for (const { id, rule, fog, roofed } of read.levels) {
      const key = `${view.viewId}:${cells}:below:${id}`;
      const inputs = [rule.sight, rule.ambient, rule.reaches, read.stack, fog, map.width, map.height, rule.index];
      let kept = belowKept.get(key);
      if (!kept || kept.inputs.length !== inputs.length || !kept.inputs.every((input, index) => input === inputs[index])) {
        const grid = darknessRaster({ sight: rule.sight, ambient: rule.ambient, reaches: rule.reaches }, map, cells, null);
        const shown = new Uint8Array(grid.dark.length);
        const inset = [0.2, 0.8];
        const at = (value: number, limit: number): number => Math.min(value, limit - 0.5);
        for (let row = 0; row < grid.rows; row++) {
          for (let col = 0; col < grid.cols; col++) {
            const index = row * grid.cols + col;
            if (grid.dark[index]) continue;
            let all = true;
            for (const dy of [0.5, ...inset]) for (const dx of [0.5, ...inset]) {
              if (!all) break;
              const p = { x: at((col + dx) * grid.cellSize, map.width), y: at((row + dy) * grid.cellSize, map.height) };
              if (shownAt(read.stack, p) !== rule.index || fog.covers(p)) all = false;
            }
            if (all) shown[index] = 1;
          }
        }
        kept = { inputs, shown, cellSize: grid.cellSize, cols: grid.cols, rows: grid.rows };
        belowKept.delete(key);
        belowKept.set(key, kept);
        if (belowKept.size > KEPT_RASTERS * 2) belowKept.delete(belowKept.keys().next().value!);
      }
      // A fresh buffer on every call, as for the view's own cells; a roof the level's picture draws over a cell hides it (roofs fade with the party, so asked each time).
      const shown = kept.shown.slice();
      for (let index = 0; index < shown.length; index++) {
        if (!shown[index]) continue;
        const col = index % kept.cols;
        const row = (index - col) / kept.cols;
        const p = { x: Math.min((col + 0.5) * kept.cellSize, map.width - 0.5), y: Math.min((row + 0.5) * kept.cellSize, map.height - 0.5) };
        if (roofed(p)) shown[index] = 0;
      }
      levels[id] = Object.freeze({ cellSize: kept.cellSize, cols: kept.cols, rows: kept.rows, shown });
    }
    const tokens: Record<string, Perception> = {};
    for (const id of Object.keys(state.objects.tokens)) {
      const seen = (perceive as (id: string) => unknown)(id);
      if (seen === 'seen' || seen === 'sensed') tokens[id] = seen;
    }
    return Object.freeze({ levels: Object.freeze(levels), tokens: Object.freeze(tokens) });
  };

  const raster = (viewId: string, cells: number, lighting: Lighting, map: MapSize, explored: ExploredImage | null, token: string): DarknessRaster => {
    const key = `${viewId}:${cells}:${token}`;
    const inputs = [lighting.sight, lighting.ambient, lighting.reaches, map.width, map.height, explored];
    const last = rasters.get(key);
    if (last && last.inputs.length === inputs.length && last.inputs.every((input, index) => input === inputs[index])) return last.raster;
    const built = { inputs, raster: darknessRaster(lighting, map, cells, explored) };
    rasters.delete(key);
    rasters.set(key, built);
    if (rasters.size > KEPT_RASTERS) rasters.delete(rasters.keys().next().value!);
    return built.raster;
  };

  /** Who is told when what a view's players see may have changed without the store saying so (a mask decoded, memory settled). */
  const watchers = new Map<string, Set<() => void>>();
  const followers = new Map<string, ExploredFollower>();
  let followersRegistered = false;
  const followerOf = (viewId: string): ExploredFollower => {
    let follower = followers.get(viewId);
    if (!follower) {
      if (!followersRegistered) {
        followersRegistered = true;
        deps.add(() => {
          for (const each of followers.values()) each.dispose();
          followers.clear();
          followersRegistered = false;
        });
      }
      follower = new ExploredFollower(() => { for (const call of [...(watchers.get(viewId) ?? [])]) call(); }, deps.explored?.now, deps.explored?.decode);
      followers.set(viewId, follower);
    }
    return follower;
  };

  /** The last reason each view was pending for: said once when it changes, so a dark scene can be explained. */
  const reasons = new Map<string, string>();
  const pending = (view: LightingView, reason: string): PlayerVisibility => {
    if (reasons.get(view.viewId) !== reason) {
      reasons.set(view.viewId, reason);
      console.debug(`[${label}] players see nothing of a lit scene: ${reason}`);
    }
    return PENDING;
  };

  const visibility = (view: LightingView, options: PlayerVisibilityOptions | undefined): PlayerVisibility => {
    const state = view.atlasStore.getState();
    if (!state.mapLoaded || state.isMapLoading) return pending(view, 'the map is loading');
    const switchedOn = deps.dynamicLighting();
    // With the experiment off, Atlas builds no lighting: its player window shows the scene unlit, whatever the scene says.
    if (switchedOn === false) return UNLIT;
    const savedLit = state.lighting.enabled === true;
    const controller = switchedOn === true ? controllerOf(view) : null;
    // Never unlit for a scene saved lit: whatever cannot be read now is not known, and unknown is dark.
    if (!controller) return savedLit ? pending(view, 'Atlas shows no lighting yet for a scene saved lit') : UNLIT;
    const lighting = controller.renderer;
    const lit = lighting.isEnabled();
    if (lit !== savedLit) return pending(view, 'the scene and its lighting disagree (switching on or off)'); // the GM is switching lighting on or off: the window is not settled
    if (!lit) return UNLIT;
    if (!lighting.sightIsCurrent()) return pending(view, "the sight is not the scene's yet");
    const map = deps.mapSize(view);
    if (!(map.width > 0) || !(map.height > 0)) return pending(view, 'the map has no size');
    const sight = readSight(lighting.currentSight());
    const ambient = readAmbient(lighting.ambientLight());
    const reaches = readReaches(lighting.lightReaches());
    if (!sight || !ambient || !reaches) return pending(view, 'the sight, light or ambient could not be read');
    const perceive = perceptionOf(view, controller);
    if (!perceive) return pending(view, "the players' frame perception could not be read");
    const tokens: Record<string, Perception> = {};
    for (const id of Object.keys(state.objects.tokens)) {
      const seen = perceive(id);
      tokens[id] = typeof seen === 'string' && PERCEPTIONS.has(seen) ? (seen as Perception) : 'unseen';
    }
    // Explored memory shows where the scene keeps it and the engine's memory is in; the line-of-sight fallback has none.
    // Read also while no token has vision: the follower must see every erase, undo and map change.
    const shownLevel = exploredOfLevel(state);
    const memory = followerOf(view.viewId).read({
      keeps: state.lighting.exploredMemory !== false, isMemory: memoryIsIn(controller),
      mask: shownLevel.mask, level: shownLevel.level, edits: isNumber(state.exploredEdits) ? state.exploredEdits : 0, mapPath: state.mapPath ?? null,
    });
    const only = typeof options?.onlyToken === 'string' ? options.onlyToken : null;
    // A point of view shows what that token sees now, and none of what the party remembers.
    const explored = sight.all || only !== null ? null : memory;
    const grid = raster(view.viewId, cellsPerSide(options?.maxCellsPerSide), { sight: only === null ? sight : sightOf(sight, only), ambient, reaches }, map, explored, only ?? '');
    reasons.delete(view.viewId);
    // A fresh buffer on every call: the raster is kept between calls, and no caller may change it for another.
    const shown = new Uint8Array(grid.dark.length);
    for (let i = 0; i < shown.length; i++) shown[i] = grid.dark[i] ? 0 : 1;
    // The levels below, only for the view's own sight and when asked for (a point of view, and the same picture without memory, have none).
    let below: BelowVisibility | null = null;
    if (options?.withBelow === true && only === null) {
      // Whatever fails here shows nothing below; the view's own answer stands.
      try {
        below = belowOf(view, controller, state, cellsPerSide(options?.maxCellsPerSide), map);
      } catch (error) {
        console.error(`[${label}] The levels below could not be worked out:`, error);
      }
    }
    // The areas of the sight that are vision cones, only for the view's own sight and when asked for.
    const cones = options?.withCones === true && only === null ? coneRegionsOf(sight) : null;
    return Object.freeze({
      status: 'ready',
      tokens: Object.freeze(tokens),
      darkness: Object.freeze({ cellSize: grid.cellSize, cols: grid.cols, rows: grid.rows, shown }),
      showsExplored: explored !== null,
      ...(below && { below }),
      ...(cones && { cones }),
    });
  };

  return Object.freeze({
    playerVisibility: (viewId: string, options?: PlayerVisibilityOptions): PlayerVisibility => {
      const view = deps.view(viewId);
      if (!view) return PENDING;
      try {
        return visibility(view, options);
      } catch (error) {
        // Whatever fails while the view is read, players are shown nothing.
        console.error(`[${label}] Player visibility could not be worked out:`, error);
        return PENDING;
      }
    },
    watch: (viewId: string, listener: () => void): Disposer => {
      const view = deps.view(viewId);
      if (!view || typeof listener !== 'function') return () => undefined;
      let active = true;
      let hooked: { controller: Controller; stop: () => void } | null = null;
      const signature = (): readonly unknown[] => {
        const state = view.atlasStore.getState();
        const controller = switchedControllerOf(view);
        const lighting = controller?.renderer;
        return [
          state.lighting, state.mapLoaded, state.isMapLoading, state.objects.fog, state.objects.walls, state.objects.rooms, state.objects.lights, state.exploredEdits, state.exploredMask, deps.dynamicLighting(),
          controller, lighting?.isEnabled(), lighting?.sightIsCurrent(), lighting?.currentSight(), lighting?.lightReaches(), lighting?.ambientLight(),
          ...belowSignature(controller, state),
        ];
      };
      const switchedControllerOf = (target: LightingView): Controller | null => (deps.dynamicLighting() === true ? controllerOf(target) : null);
      let last = signature();
      const call = (): void => {
        if (!active) return;
        try {
          listener();
        } catch (error) {
          console.error(`[${label}] A lighting listener failed:`, error);
        }
      };
      const hookCurrent = (): void => {
        const controller = switchedControllerOf(view);
        if (hooked?.controller === controller) return;
        hooked?.stop();
        hooked = controller ? { controller, stop: hooks.on(controller, check) } : null;
      };
      function check(): void {
        if (!active) return;
        if (!deps.view(viewId)) {
          dispose();
          return;
        }
        hookCurrent();
        const next = signature();
        if (next.length === last.length && next.every((value, index) => value === last[index])) return;
        last = next;
        call();
      }
      const stopStore = view.atlasStore.subscribe(check);
      const set = watchers.get(viewId) ?? new Set<() => void>();
      watchers.set(viewId, set);
      set.add(call);
      const timer = window.setInterval(check, WATCH_POLL_MS);
      hookCurrent();
      const remove = deps.add(() => {
        active = false;
        set.delete(call);
        stopStore();
        window.clearInterval(timer);
        hooked?.stop();
        hooked = null;
      });
      function dispose(): void {
        remove();
      }
      return dispose;
    },
  });
}
