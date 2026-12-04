/**
 * The picture the GM's fog wears (Atlas 0.22's fog look) in the board extras: read as Atlas reads it from either shape it is kept in, sent by asset id
 * (never the vault path), plain where the picture has no id (missing, too large, not hashed yet), never under the curtain, checked on the wire,
 * on the first part only, and wanted by the page's loader.
 */
import { describe, expect, it } from 'vitest';
import { boardAssetIds } from '../../../src/app/online/assets/assetIds';
import { boardParts } from '../../../src/app/online/scene/BoardSender';
import { BOARD_PART_LIMITS, type BoardExtras } from '../../../src/app/online/scene/boardTypes';
import { isBoardExtras } from '../../../src/app/online/scene/boardValidation';
import { mergeBoardExtras } from '../../../src/app/online/scene/cutsceneExtrasInbox';
import { fogLookOf } from '../../../src/app/online/scene/fogLook';
import { projectBoard } from '../../../src/app/online/scene/projectBoard';

const all = { shows: () => true };
const known = new Set(['Art/mist.png', 'Art/tile.webp']);
const assets = { idFor: (path: string | null | undefined) => (path && known.has(path) ? `id-${path.replace(/\W/g, '_')}` : null) };
const scene = (fogLook?: unknown) => ({ objects: { walls: {}, lights: {}, tokens: {} }, lighting: { enabled: false, ambient: 1 }, ...(fogLook === undefined ? {} : { fogLook }) }) as never;
const send = (fogLook?: unknown, shows: typeof all | null = all): BoardExtras => projectBoard(scene(fogLook), 's1', shows, {}, null, assets);

describe('the fog look of a scene on the board', () => {
  it("is sent from Atlas's store shape: the picture by asset id, stretched, never the path", () => {
    const sent = send({ kind: 'picture', path: 'Art/mist.png', fit: { mode: 'stretch' } });
    expect(sent.fogLook).toEqual({ picture: 'id-Art_mist_png', fit: 'stretch' });
    expect(JSON.stringify(sent)).not.toContain('Art/mist.png');
    expect(isBoardExtras(sent)).toBe(true);
  });

  it('is sent from the scene file shape too, a tiled one with its scale held to Atlas limits', () => {
    expect(send({ picture: 'Art/tile.webp', fit: 'tile', scale: 0.5 }).fogLook).toEqual({ picture: 'id-Art_tile_webp', fit: 'tile', scale: 0.5 });
    expect(send({ kind: 'picture', path: 'Art/tile.webp', fit: { mode: 'tile', scale: 9 } }).fogLook).toEqual({ picture: 'id-Art_tile_webp', fit: 'tile', scale: 4 });
    expect(fogLookOf({ picture: 'Art/tile.webp', fit: 'tile', scale: 0 }, assets)).toEqual({ picture: 'id-Art_tile_webp', fit: 'tile', scale: 0.1 });
    expect(fogLookOf({ picture: 'Art/tile.webp', fit: 'tile' }, assets)).toEqual({ picture: 'id-Art_tile_webp', fit: 'tile', scale: 1 });
    expect(fogLookOf({ picture: 'Art/tile.webp', fit: 'tile', scale: NaN }, assets)).toEqual({ picture: 'id-Art_tile_webp', fit: 'tile', scale: 1 });
  });

  it('a fit that is not tile is stretched, and a stretched one carries no scale', () => {
    expect(fogLookOf({ picture: 'Art/mist.png', fit: 'wide', scale: 2 }, assets)).toEqual({ picture: 'id-Art_mist_png', fit: 'stretch' });
    expect(fogLookOf({ kind: 'picture', path: 'Art/mist.png', fit: { mode: 'stretch', scale: 2 } }, assets)).toEqual({ picture: 'id-Art_mist_png', fit: 'stretch' });
  });

  it('is plain for anything that is no picture look, a picture the vault lacks, and one that has no id yet', () => {
    for (const saved of [undefined, null, 'Art/mist.png', 7, [], { kind: 'plain' }, { picture: '', fit: 'stretch' }, { picture: '  ', fit: 'stretch' }, { picture: 4 }, { kind: 'picture', path: 3 },
      { picture: 'Art/gone.png', fit: 'stretch' }, { kind: 'picture', path: 'Art/gone.png', fit: { mode: 'stretch' } }]) {
      const sent = send(saved);
      expect(sent).not.toHaveProperty('fogLook');
      expect(isBoardExtras(sent)).toBe(true);
    }
  });

  it('is not sent to players who are shown nothing (the curtain: no lighting to read)', () => {
    expect(send({ picture: 'Art/mist.png', fit: 'stretch' }, null)).not.toHaveProperty('fogLook');
  });

  it('is checked on the wire: an id and a fit, a scale only for a tiled one and within limits, nothing else', () => {
    const base = send();
    const ok = { picture: 'id:x', fit: 'tile' as const, scale: 2 };
    expect(isBoardExtras({ ...base, fogLook: ok })).toBe(true);
    expect(isBoardExtras({ ...base, fogLook: { picture: 'id:x', fit: 'stretch' } })).toBe(true);
    for (const bad of [null, 'x', [], {}, { ...ok, extra: 1 }, { ...ok, picture: '' }, { ...ok, picture: 4 }, { ...ok, fit: 'wide' }, { ...ok, scale: 0.01 }, { ...ok, scale: 5 }, { ...ok, scale: '2' },
      { picture: 'id:x', fit: 'stretch', scale: 1 }, { picture: 'id:x' }]) {
      expect(isBoardExtras({ ...base, fogLook: bad })).toBe(false);
    }
  });

  it('rides the first part only, and the parts put together keep it', () => {
    const wall = (id: number) => ({ id: `w${id}`, type: 'solid' as const, p1: { x: id, y: 0 }, p2: { x: id + 1, y: 0 }, height: null, material: null });
    const extras: BoardExtras = { ...send({ picture: 'Art/tile.webp', fit: 'tile', scale: 2 }), walls: Array.from({ length: BOARD_PART_LIMITS.walls + 10 }, (_, index) => wall(index)) };
    const parts = boardParts(extras);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]!.fogLook).toEqual(extras.fogLook);
    expect(parts.slice(1).every((part) => !('fogLook' in part))).toBe(true);
    expect(parts.every((part) => isBoardExtras(part))).toBe(true);
    expect(mergeBoardExtras(parts[0]!, parts.slice(1)).fogLook).toEqual(extras.fogLook);
  });

  it("is a file the page's loader asks for", () => {
    const id = 'a'.repeat(43);
    expect(boardAssetIds(send())).toEqual([]);
    expect(boardAssetIds({ ...send(), fogLook: { picture: id, fit: 'stretch' } })).toEqual([id]);
  });
});
