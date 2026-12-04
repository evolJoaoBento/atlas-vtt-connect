/**
 * The picture the GM's fog wears (Atlas 0.22's fog look) on the 2D player page: sent with the scene's map by asset id (never the path), checked on the wire,
 * wanted by the loader, and painted by the fog layer into the fog image where the fog covers: stretched over the map, or tiled from its corner at the
 * picture's size times the scale (as Atlas lays it), plain until the picture has arrived.
 */
import { describe, expect, it } from 'vitest';
import { boardAssetIds, sceneAssetIds } from '../../../src/app/online/assets/assetIds';
import type { DecodedImage } from '../../../src/app/online/assets/AssetLoader';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import type { BoardFogLook } from '../../../src/app/online/scene/boardTypes';
import { projectForPlayers as project, type ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import type { PlayerMap } from '../../../src/app/online/scene/sceneTypes';
import { isFogLook, isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import { FogLayer } from '../../../src/app/online/view/layers/fogLayer';
import { frame, RecordingSurface } from './recordingSurface';
import { fakeAssetIds, fogRect, playerScene, snapshotOf } from './sceneFixtures';

const ID = 'P'.repeat(43);
const MAP: PlayerMap = { asset: null, width: 1000, height: 800, cellSize: 70 };
const picture = (width: number, height: number): DecodedImage => ({ image: { width, height } as unknown as DecodedImage['image'], width, height, release: () => undefined });
const wearing = (fogLook: BoardFogLook | undefined, art: DecodedImage | null) => {
  const surface = new RecordingSurface();
  const layer = new FogLayer();
  layer.draw(surface, frame(playerScene({ fog: { f1: fogRect(1) }, map: { ...MAP, ...(fogLook ? { fogLook } : {}) } }), { images: (id) => (id === fogLook?.picture ? art : null) }));
  return { surface, layer, calls: surface.layers[0]!.ops('imageWithin') };
};
const context = (): ProjectionContext => ({
  sceneId: 'scene-1', rules: { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true }, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 },
});
const sceneOf = (fogLook?: unknown, curtain = false) => project({ ...snapshotOf({ background: 'maps/lair.png' }), ...(fogLook === undefined ? {} : { fogLook }) } as never, { ...context(), rules: { ...context().rules, curtain } }, { fog: new Map() } as never);

describe('the fog picture sent with the scene', () => {
  it('rides the map by asset id, from either shape Atlas keeps it in, and never as the path', () => {
    const stretched = sceneOf({ kind: 'picture', path: 'Art/mist.png', fit: { mode: 'stretch' } });
    expect(stretched.map.fogLook).toEqual({ picture: expect.any(String), fit: 'stretch' });
    expect(JSON.stringify(stretched)).not.toContain('Art/mist.png');
    expect(sceneOf({ picture: 'Art/tile.webp', fit: 'tile', scale: 9 }).map.fogLook).toMatchObject({ fit: 'tile', scale: 4 });
    const { fog: _fog, drawings: _drawings, ...body } = stretched;
    expect(isPlayerSceneBody(body)).toBe(true);
  });

  it('is absent for plain fog, and never under the curtain', () => {
    for (const saved of [undefined, null, { kind: 'plain' }, { picture: '', fit: 'stretch' }]) expect(sceneOf(saved).map).not.toHaveProperty('fogLook');
    expect(sceneOf({ picture: 'Art/mist.png', fit: 'stretch' }, true).map).not.toHaveProperty('fogLook');
  });

  it('is checked on the wire, and wanted by the loader', () => {
    const body = (fogLook: unknown) => ({ ...playerScene({ map: { ...MAP, ...(fogLook === undefined ? {} : { fogLook }) } as PlayerMap }), fog: undefined, drawings: undefined });
    expect(isFogLook({ picture: ID, fit: 'tile', scale: 2 })).toBe(true);
    for (const bad of [null, {}, { picture: ID }, { picture: ID, fit: 'tile', scale: 5 }, { picture: ID, fit: 'stretch', scale: 1 }, { picture: ID, fit: 'tile', extra: 1 }]) expect(isFogLook(bad)).toBe(false);
    expect(isPlayerSceneBody({ ...body({ picture: ID, fit: 'stretch' }) })).toBe(true);
    expect(isPlayerSceneBody({ ...body({ picture: ID, fit: 'wide' }) })).toBe(false);
    expect(sceneAssetIds(playerScene({ map: { ...MAP, fogLook: { picture: ID, fit: 'stretch' } } }))).toContain(ID);
    expect(boardAssetIds(null)).toEqual([]);
  });
});

describe('the fog picture on the 2D page', () => {
  it('is plain fog without a picture, and until the picture has arrived', () => {
    expect(wearing(undefined, null).calls).toEqual([]);
    expect(wearing({ picture: ID, fit: 'stretch' }, null).calls).toEqual([]);
  });

  it('stretched, is laid over the map and painted into the fog image where the fog is', () => {
    const art = picture(300, 200);
    const { calls } = wearing({ picture: ID, fit: 'stretch' }, art);
    expect(calls).toEqual([{ op: 'imageWithin', image: art.image, place: { x: 0, y: 0, width: 1000, height: 800 }, repeat: false, over: { x: 0, y: 0, width: 1000, height: 800 } }]);
  });

  it('tiled, repeats from the map corner in tiles of the picture\'s size times the scale (at least a pixel; a picture is read at most 4096 on a side)', () => {
    const art = picture(256, 128);
    expect(wearing({ picture: ID, fit: 'tile', scale: 1 }, art).calls[0]).toMatchObject({ place: { x: 0, y: 0, width: 256, height: 128 }, repeat: true });
    expect(wearing({ picture: ID, fit: 'tile', scale: 0.5 }, art).calls[0]).toMatchObject({ place: { width: 128, height: 64 } });
    expect(wearing({ picture: ID, fit: 'tile', scale: 0.1 }, picture(4, 4)).calls[0]).toMatchObject({ place: { width: 1, height: 1 } });
    expect(wearing({ picture: ID, fit: 'tile', scale: 1 }, picture(8192, 4096)).calls[0]).toMatchObject({ place: { width: 4096, height: 2048 } });
  });

  it('is not painted for a stand-in the page does not draw', () => {
    expect(wearing({ picture: ID, fit: 'stretch' }, { ...picture(10, 10), urlOnly: true }).calls).toEqual([]);
  });

  it('rebuilds the fog image when the picture arrives or the look changes, never on a pan or zoom', () => {
    const surface = new RecordingSurface();
    const layer = new FogLayer();
    const art = picture(256, 128);
    const fog = { f1: fogRect(1) };
    const scene = (fogLook?: BoardFogLook) => playerScene({ fog, map: { ...MAP, ...(fogLook ? { fogLook } : {}) } });
    const stretch: BoardFogLook = { picture: ID, fit: 'stretch' };
    layer.draw(surface, frame(scene(stretch)));
    expect(layer.rebuilds).toBe(1);
    layer.draw(surface, frame(scene(stretch), { images: () => art }));
    expect(layer.rebuilds).toBe(2);
    layer.draw(surface, frame(scene(stretch), { images: () => art, zoom: 3, visible: { x: 0, y: 0, width: 200, height: 100 } }));
    expect(layer.rebuilds).toBe(2);
    layer.draw(surface, frame(scene({ picture: ID, fit: 'tile', scale: 2 }), { images: () => art }));
    expect(layer.rebuilds).toBe(3);
    layer.draw(surface, frame(scene(), { images: () => art }));
    expect(layer.rebuilds).toBe(4);
    expect(surface.layers[3]!.ops('imageWithin')).toEqual([]);
  });
});
