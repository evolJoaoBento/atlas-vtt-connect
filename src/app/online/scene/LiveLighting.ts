/**
 * What dynamic lighting hides from online players, as Atlas tells it (`lighting.playerVisibility`): the
 * same sight, light, explored memory and token perception the GM's player window is drawn by. Nothing of
 * walls, lights or vision reaches Connect; only what they decide: which tokens players see, and the
 * darkness over the map (`darknessFog`). Atlas works the picture out, throttles the darkness (it may lag
 * tokens by up to 200 ms) and answers `pending` whenever it cannot tell; this turns its answer into a frame.
 */
import type { Disposer, LightingApi, PlayerVisibility, PlayerVisibilityOptions } from '@atlas-vtt/api-types';
import { closedFrame, rasterFrame, type BelowAnswer, type DarknessGrid, type LightingFrame, type RasterFrame } from './lightingFrame';
import { projectCones } from './projectCones';
import type { MapSize } from './sceneTypes';

/** Far more cells than Atlas ever answers with (at most 1024 a side): a grid past it is not read, and the frame closes. */
const MAX_CELLS = 1 << 22;

type ReadyVisibility = Extract<PlayerVisibility, { status: 'ready' }>;

/** Atlas's reader also answers for the levels below the view where it is asked to (`withBelow`, later than the API's own types), and with the areas of the sight that are vision cones (`withCones`); one that is not asked answers as before. */
const WITH_BELOW = { withBelow: true, withCones: true } as unknown as PlayerVisibilityOptions;

interface Built {
  cols: number;
  rows: number;
  cellSize: number;
  width: number;
  height: number;
  shown: Uint8Array;
  raster: RasterFrame;
}

/** The lighting of one presentation's view: its frame for each projection, and `onDue` when Atlas says it changed. */
export class LiveLighting {
  private readonly stopWatching: Disposer;
  /** The last raster worked out, kept while Atlas's answer stays the same: the fog coverage is keyed on its darkness. */
  private built: Built | null = null;

  constructor(private readonly lighting: Pick<LightingApi, 'playerVisibility' | 'watch'>, private readonly viewId: string, onDue: () => void) {
    this.stopWatching = lighting.watch(viewId, onDue);
  }

  /**
   * Null while lighting hides nothing (`unlit`): the projection is then as without lighting. While Atlas
   * cannot tell (`pending`, or a status this Connect does not know), and for an answer that does not fit
   * the map, nothing is seen (`closedFrame`).
   */
  frame(map: MapSize): LightingFrame | null {
    const visibility = this.visibility(true);
    if (visibility.status === 'unlit') return null;
    const raster = visibility.status === 'ready' ? this.rasterOf(visibility, map) : null;
    if (visibility.status !== 'ready' || !raster) {
      this.built = null;
      return closedFrame(map);
    }
    const { tokens } = visibility;
    const below = belowOf((visibility as { below?: unknown }).below);
    const cones = projectCones((visibility as { cones?: unknown }).cones);
    // Tokens never wait: they follow the window's perception at every projection; a token only sensed is not seen.
    return { seen: (tokenId) => Object.hasOwn(tokens, tokenId) && tokens[tokenId] === 'seen', darkness: raster.darkness, shows: raster.shows, ...(below ? { below } : {}), ...(cones ? { cones } : {}) };
  }

  /** Atlas's answer; an answer that cannot be had is not known, and unknown is dark (ruling L4). */
  private visibility(withBelow = false): PlayerVisibility {
    try {
      return withBelow ? this.lighting.playerVisibility(this.viewId, WITH_BELOW) : this.lighting.playerVisibility(this.viewId);
    } catch (error) {
      console.error('[Atlas VTT Connect] Could not read what players see:', error);
      return { status: 'pending' };
    }
  }

  /** Whether Atlas cannot tell yet what players see (`pending`): a scene going live waits for it (ruling P8). */
  pending(): boolean {
    return this.visibility().status === 'pending';
  }

  /** The store holds the scene anew (reloaded in place): nothing worked out for it before stands in. */
  restart(): void {
    this.built = null;
  }

  dispose(): void {
    this.stopWatching();
    this.built = null;
  }

  /** The darkness and positive check of a ready answer over `map`; null when the answer does not fit it or is too large (fail closed). */
  private rasterOf({ darkness: { cellSize, cols, rows, shown } }: ReadyVisibility, map: MapSize): RasterFrame | null {
    const { width, height } = map;
    if (!(width > 0) || !(height > 0) || !(cellSize > 0) || !Number.isFinite(cellSize)) return null;
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 0 || rows < 0 || shown.length !== cols * rows) return null;
    const last = this.built;
    if (last && last.cols === cols && last.rows === rows && last.cellSize === cellSize && last.width === width
      && last.height === height && sameBytes(last.shown, shown)) return last.raster;
    const grid = darkGrid(cols, rows, cellSize, shown, map);
    if (!grid) return null;
    const raster = rasterFrame({ ...grid, map });
    this.built = { cols, rows, cellSize, width, height, shown: shown.slice(), raster };
    return raster;
  }
}

/**
 * The cells players do not see: every cell not shown (only 1 is shown), and every cell of `map` the
 * answer's grid does not reach, so a map larger than the one Atlas measured is dark beyond it.
 */
function darkGrid(cols: number, rows: number, cellSize: number, shown: Uint8Array, map: MapSize): Omit<DarknessGrid, 'map'> | null {
  const allCols = Math.max(cols, Math.ceil(map.width / cellSize));
  const allRows = Math.max(rows, Math.ceil(map.height / cellSize));
  if (allCols * allRows > MAX_CELLS) return null;
  const dark = new Uint8Array(allCols * allRows).fill(1);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) if (shown[row * cols + col] === 1) dark[row * allCols + col] = 0;
  }
  return { cols: allCols, rows: allRows, cellSize, dark };
}

/**
 * The reader's answer for the levels below as this projection takes it: each level's grid whole (cells as many as its sides say, within
 * the limit), each token's perception one of the two it knows. An answer with any part that does not hold together is none.
 */
function belowOf(value: unknown): BelowAnswer | null {
  if (typeof value !== 'object' || value === null) return null;
  const { levels, tokens } = value as { levels?: unknown; tokens?: unknown };
  if (typeof levels !== 'object' || levels === null || typeof tokens !== 'object' || tokens === null) return null;
  const kept: Record<string, BelowAnswer['levels'][string]> = {};
  for (const [id, level] of Object.entries(levels)) {
    if (id === '__proto__') return null;
    const { cellSize, cols, rows, shown } = (level ?? {}) as Record<string, unknown>;
    if (typeof cellSize !== 'number' || !(cellSize > 0) || !Number.isFinite(cellSize) || !Number.isInteger(cols) || !Number.isInteger(rows) || (cols as number) < 1 || (rows as number) < 1) return null;
    if ((cols as number) * (rows as number) > MAX_CELLS || !(shown instanceof Uint8Array) || shown.length !== (cols as number) * (rows as number)) return null;
    kept[id] = { cellSize, cols: cols as number, rows: rows as number, shown: shown.slice() };
  }
  const perceived: Record<string, 'seen' | 'sensed'> = {};
  for (const [id, perception] of Object.entries(tokens as Record<string, unknown>)) {
    if (id === '__proto__') return null;
    if (perception !== 'seen' && perception !== 'sensed') return null;
    perceived[id] = perception;
  }
  return { levels: kept, tokens: perceived };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}
