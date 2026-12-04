/**
 * The picture the GM's fog wears (Atlas 0.22's fog look) as players are sent it: by asset id, never the vault path. Read here for the board extras
 * (`projectBoard`) and the scene's map (`projectForPlayers`, for the 2D page); checked on the wire in `sceneValidation`.
 */
import { BOARD_FOG_TILE_SCALES, type BoardFogLook } from './boardTypes';
import type { AssetIds } from './sceneContracts';

type Raw = Record<string, unknown>;
const isObj = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The fog's picture as players are sent it, or null for plain fog: Atlas's own reading of a look (`readFogLook`: a picture that is no text or is blank, or anything
 * else, is plain; a tiled picture's scale is held to its limits and is 1 where it is none) from either shape it is kept in, the picture by asset id, never its path.
 * A picture missing from the vault, too large to send or not hashed yet has no id and is plain fog until it has one (the registry tells the broadcaster).
 */
export function fogLookOf(saved: unknown, assets: Pick<AssetIds, 'idFor'>): BoardFogLook | null {
  if (!isObj(saved)) return null;
  const stored = saved.kind === 'picture';
  const path = stored ? saved.path : saved.picture;
  if (typeof path !== 'string' || path.trim() === '') return null;
  const picture = assets.idFor(path);
  if (!picture) return null;
  const fit = stored ? (isObj(saved.fit) ? saved.fit : {}) : saved;
  const mode = stored ? fit.mode : fit.fit;
  if (mode !== 'tile') return { picture, fit: 'stretch' };
  const { min, max } = BOARD_FOG_TILE_SCALES;
  const scale = typeof fit.scale === 'number' && Number.isFinite(fit.scale) ? Math.min(max, Math.max(min, fit.scale)) : 1;
  return { picture, fit: 'tile', scale };
}
