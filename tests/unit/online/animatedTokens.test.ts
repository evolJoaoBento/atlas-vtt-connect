import { describe, expect, it, vi } from 'vitest';
import { sceneAssetIds } from '../../../src/app/online/assets/assetIds';
import { frameDelay, openAnimatedPicture, TOUCH_IDLE_MS, type PictureDecoder, type PictureDecoderClass, type PictureFrame, type PictureTools } from '../../../src/app/online/assets/animatedPicture';
import { AssetRegistry, type ImageFiles } from '../../../src/app/online/scene/AssetRegistry';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import { MAX_TOKEN_VIDEOS } from '../../../src/app/online/scene/sceneLimits';
import { isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import type { DecodedImage } from '../../../src/app/online/assets/AssetLoader';
import type { PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { createTokensLayer, MOVING_ART_FRAME_MS } from '../../../src/app/online/view/layers/tokensLayer';
import { fingerprintOf, nodeHash, settle } from './assetFixtures';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene, playerToken, projectForPlayers, snapshotOf } from './sceneFixtures';

const STILL = 'png of the first frame';
const CLIP = 'bytes of the whole video';
const CLIP_ID = fingerprintOf(CLIP);
const STILL_ID = fingerprintOf(STILL);
const GIF = 'GIF89a bytes of an animated picture';

/** A vault with a video token's art (`read` gives its still, `read(path, true)` the video itself) and an animated GIF. */
function vault(): ImageFiles {
  const text = (value: string): ArrayBuffer => new TextEncoder().encode(value).buffer as ArrayBuffer;
  const sizes: Record<string, number> = { 'tokens/dragon.webm': CLIP.length, 'tokens/orc.mp4': CLIP.length + 7, 'tokens/flame.gif': GIF.length, 'tokens/hero.png': 10 };
  return {
    stat: (path) => (path in sizes ? { size: sizes[path]!, mtime: 1 } : null),
    read: async (path, raw) => text(path.endsWith('.gif') ? GIF : raw ? (path.endsWith('.mp4') ? `${CLIP} as mp4` : CLIP) : STILL),
  };
}

describe('the wire of a video token', () => {
  it('sends the video as an asset of its own beside the still, with its type', async () => {
    const assets = new AssetRegistry({ files: vault(), notify: () => undefined, hash: nodeHash });
    expect(assets.videoIdFor('tokens/dragon.webm')).toBeNull();
    expect(assets.videoIdFor('tokens/orc.mp4')).toBeNull();
    await settle();
    expect(assets.videoIdFor('tokens/dragon.webm')).toBe(CLIP_ID);
    // The video itself, not the still, with the type a view plays it as.
    const webm = await assets.read(CLIP_ID);
    expect(webm?.mime).toBe('video/webm');
    expect(new TextDecoder().decode(webm?.bytes)).toBe(CLIP);
    assets.idFor('tokens/dragon.webm');
    await settle();
    expect(assets.idFor('tokens/dragon.webm')).toBe(STILL_ID);
    expect((await assets.read(STILL_ID))?.mime).toBe('image/png');
    // An MP4 is told apart by its path; a picture is no video.
    expect((await assets.read(assets.videoIdFor('tokens/orc.mp4') ?? ''))?.mime).toBe('video/mp4');
    expect(assets.videoIdFor('tokens/hero.png')).toBeNull();
  });

  it('sends an animated picture as it is, not flattened to its first frame', async () => {
    const assets = new AssetRegistry({ files: vault(), notify: () => undefined, hash: nodeHash });
    assets.idFor('tokens/flame.gif');
    await settle();
    const id = assets.idFor('tokens/flame.gif');
    expect(id).toBe(fingerprintOf(GIF));
    const file = await assets.read(id ?? '');
    expect(file?.mime).toBe('image/gif');
    expect(new TextDecoder().decode(file?.bytes)).toBe(GIF);
  });

  it('refuses a video over the file limit, as for a map: the token shows its still', async () => {
    const notices: string[] = [];
    const big: ImageFiles = { stat: () => ({ size: 65 * 1024 * 1024, mtime: 1 }), read: async () => new ArrayBuffer(0) };
    const assets = new AssetRegistry({ files: big, notify: (message) => notices.push(message), hash: nodeHash });
    expect(assets.videoIdFor('tokens/huge.webm')).toBeNull();
    expect(notices).toHaveLength(1);
  });

  const rules = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true };
  const projected = (paths: string[], videoOf: (path: string) => string | null) => {
    const tokens = Object.fromEntries(paths.map((path, index) => [`t${index}`, { id: `t${index}`, kind: 'token', x: 100 + index * 80, y: 100, size: 1, imagePath: path }]));
    const state = snapshotOf({ objects: { tokens, texts: {}, drawings: {}, fog: {}, pins: {}, walls: {}, lights: {}, audios: {} } } as never);
    const assets = { idFor: () => STILL_ID, videoIdFor: (path: string | null | undefined) => (typeof path === 'string' ? videoOf(path) : null) };
    return projectForPlayers(state, { sceneId: 's', rules, coverage: FogCoverage.EMPTY, assets, mapSize: { width: 1000, height: 800 }, resources: [] } as never);
  };

  it('puts the video id beside the still on the token that is one, and none on any other', () => {
    const scene = projected(['a.webm', 'b.png'], (path) => (path === 'a.webm' ? CLIP_ID : null));
    expect(scene.tokens.t0).toMatchObject({ image: STILL_ID, video: CLIP_ID });
    expect(scene.tokens.t1).not.toHaveProperty('video');
    expect(isPlayerSceneBody(scene)).toBe(true);
  });

  it('sends a video not yet hashed as the still alone, and tokens that share one send it once', () => {
    expect(projected(['a.webm'], () => null).tokens.t0).not.toHaveProperty('video');
    const shared = projected(['a.webm', 'a.webm'], () => CLIP_ID);
    expect(shared.tokens.t0?.video).toBe(CLIP_ID);
    expect(shared.tokens.t1?.video).toBe(CLIP_ID);
  });

  it('sends at most the videos Atlas plays at once, each a distinct file', () => {
    const paths = Array.from({ length: MAX_TOKEN_VIDEOS + 4 }, (_, index) => `v${index}.webm`);
    const scene = projected(paths, (path) => fingerprintOf(path));
    const sent = Object.values(scene.tokens).filter((token) => token.video !== undefined);
    expect(sent).toHaveLength(MAX_TOKEN_VIDEOS);
    expect(new Set(sent.map((token) => token.video)).size).toBe(MAX_TOKEN_VIDEOS);
  });

  it('is refused on the wire when it is not an asset id', () => {
    const scene = playerScene({ tokens: { t1: playerToken({ image: STILL_ID, video: CLIP_ID }) } });
    expect(isPlayerSceneBody(scene)).toBe(true);
    expect(isPlayerSceneBody({ ...scene, tokens: { t1: { ...scene.tokens.t1!, video: '../x.webm' } } })).toBe(false);
  });

  it('is wanted by a view that plays it, after the stills; a view that plays none leaves it out', () => {
    const scene = playerScene({ tokens: { t1: playerToken({ image: STILL_ID, video: CLIP_ID }), t2: playerToken({ image: fingerprintOf('other') }) } });
    const ids = sceneAssetIds(scene);
    expect(ids).toContain(CLIP_ID);
    expect(ids.indexOf(STILL_ID)).toBeLessThan(ids.indexOf(CLIP_ID));
    expect(ids.indexOf(fingerprintOf('other'))).toBeLessThan(ids.indexOf(CLIP_ID));
    expect(sceneAssetIds(scene, { video: false })).not.toContain(CLIP_ID);
    expect(sceneAssetIds(scene, { video: false })).toContain(STILL_ID);
  });
});

/** Moving art as the page makes it: a canvas or a video that notes each touch. */
function moving(): { decoded: DecodedImage; touches: () => number } {
  let touched = 0;
  return { decoded: { image: { width: 64, height: 32, videoWidth: 64, videoHeight: 32 } as unknown as HTMLVideoElement, width: 64, height: 32, release: () => undefined, touch: () => { touched += 1; } }, touches: () => touched };
}
const still = (): DecodedImage => ({ image: { width: 5, height: 5 } as unknown as ImageBitmap, width: 5, height: 5, release: () => undefined });

describe('the tokens layer with moving art', () => {
  const draw = (tokens: PlayerScene['tokens'], images: (id: string | null) => DecodedImage | null) => {
    const layer = createTokensLayer();
    const surface = new RecordingSurface();
    layer.draw(surface, frame({ ...playerScene({ tokens }), initiative: null }, { images }));
    return { layer, surface };
  };

  it('draws a video token\'s video instead of its still once it has come, touching it, and asks to be drawn again at its own pace', () => {
    const clip = moving();
    const { layer, surface } = draw({ t1: playerToken({ image: 'still', video: 'clip' }) }, (id) => (id === 'clip' ? clip.decoded : id === 'still' ? still() : null));
    expect(surface.ops('image')[0]).toMatchObject({ image: clip.decoded.image });
    expect(clip.touches()).toBe(1);
    expect(layer.animating?.()).toBe(true);
    expect(layer.frameInterval?.()).toBe(MOVING_ART_FRAME_MS);
  });

  it('shows the still while the video has not come, and is then not animating', () => {
    const picture = still();
    const { layer, surface } = draw({ t1: playerToken({ image: 'still', video: 'clip' }) }, (id) => (id === 'still' ? picture : null));
    expect(surface.ops('image')[0]).toMatchObject({ image: picture.image });
    expect(layer.animating?.()).toBe(false);
  });

  it('touches an animated picture too, and a still token asks for nothing', () => {
    const gif = moving();
    const animated = draw({ t1: playerToken({ image: 'gif' }) }, (id) => (id === 'gif' ? gif.decoded : null));
    expect(gif.touches()).toBe(1);
    expect(animated.layer.animating?.()).toBe(true);
    const plain = draw({ t1: playerToken({ image: 'still' }) }, (id) => (id === 'still' ? still() : null));
    expect(plain.layer.animating?.()).toBe(false);
  });

  it('does not touch art of a token off the screen', () => {
    const clip = moving();
    const layer = createTokensLayer();
    layer.draw(new RecordingSurface(), frame({ ...playerScene({ tokens: { t1: playerToken({ x: 5000, y: 5000, video: 'clip' }) } }), initiative: null }, { images: () => clip.decoded }));
    expect(clip.touches()).toBe(0);
    expect(layer.animating?.()).toBe(false);
  });

  it('greys a downed moving token with a flat disc, not the grey copy a picture is given (made once)', () => {
    const clip = moving();
    const { surface } = draw({ t1: playerToken({ video: 'clip', downed: true }) }, (id) => (id === 'clip' ? clip.decoded : null));
    expect(surface.ops('image').every((call) => call.look?.lifeless !== true)).toBe(true);
  });
});

/** A decoder of `count` frames that notes which frames it was asked for. */
function fakeDecoder(count: number, durations: number[], log: { asked: number[]; closed: boolean; frames: PictureFrame[] }): PictureDecoderClass {
  class Fake implements PictureDecoder {
    static isTypeSupported = async (): Promise<boolean> => true;
    tracks = { ready: Promise.resolve(), selectedTrack: { animated: count > 1, frameCount: count } as { animated: boolean; frameCount: number } | null };
    async decode({ frameIndex }: { frameIndex: number }): Promise<{ image: PictureFrame }> {
      log.asked.push(frameIndex);
      const image: PictureFrame = { displayWidth: 100, displayHeight: 50, duration: durations[frameIndex] ?? 100000, close: () => undefined };
      log.frames.push(image);
      return { image };
    }
    close(): void { log.closed = true; }
  }
  return Fake as unknown as PictureDecoderClass;
}

describe('an animated picture decoded frame by frame', () => {
  const setup = (count: number, durations: number[] = [], decoder: PictureDecoderClass | undefined = undefined) => {
    vi.useFakeTimers();
    const log = { asked: [] as number[], closed: false, frames: [] as PictureFrame[] };
    const draws: unknown[] = [];
    const canvasMade: Array<[number, number]> = [];
    const tools: PictureTools = {
      decoder: decoder ?? fakeDecoder(count, durations, log),
      canvas: (width, height) => { canvasMade.push([width, height]); return { canvas: { width, height } as HTMLCanvasElement, context: { clearRect: () => undefined, drawImage: (frame: unknown) => { draws.push(frame); } } }; },
      now: () => performance.now(),
      setTimeout: (run, ms) => setTimeout(run, ms) as unknown as number,
      clearTimeout: (handle) => clearTimeout(handle),
    };
    return { log, draws, canvasMade, tools };
  };
  const flush = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };

  it('opens on its first frame, scaled to the longest side allowed, and plays nothing until it is drawn', async () => {
    const { tools, log, draws, canvasMade } = setup(3);
    const decoded = await openAnimatedPicture(new ArrayBuffer(8), 'image/gif', 50, tools);
    expect(decoded).not.toBeNull();
    expect(canvasMade).toEqual([[50, 25]]);
    expect([decoded?.width, decoded?.height]).toEqual([50, 25]);
    expect(draws).toHaveLength(1);
    await flush(1000);
    expect(log.asked).toEqual([0]);
    vi.useRealTimers();
  });

  it('plays its frames at their own timing while it is touched, looping, and a frame under 20 ms plays at 100 ms', async () => {
    const { tools, log, draws } = setup(3, [200000, 10000, 50000]);
    const decoded = await openAnimatedPicture(new ArrayBuffer(8), 'image/gif', 1024, tools);
    const keepTouching = setInterval(() => decoded?.touch?.(), 50);
    decoded?.touch?.();
    await flush(10);
    expect(log.asked).toEqual([0, 1]);
    // Frame 1 lasts 10 ms: shown for 100 ms; frame 2 is due at 100 ms.
    await flush(120);
    expect(log.asked).toEqual([0, 1, 2]);
    await flush(60);
    expect(log.asked.slice(0, 4)).toEqual([0, 1, 2, 0]);
    expect(draws.length).toBeGreaterThanOrEqual(4);
    clearInterval(keepTouching);
    vi.useRealTimers();
  });

  it('rests on the frame it shows a moment after the last touch, and goes on when touched again', async () => {
    const { tools, log } = setup(3, [100000, 100000, 100000]);
    const decoded = await openAnimatedPicture(new ArrayBuffer(8), 'image/gif', 1024, tools);
    decoded?.touch?.();
    await flush(10);
    const before = log.asked.length;
    await flush(TOUCH_IDLE_MS + 500);
    const rested = log.asked.length;
    expect(rested).toBeGreaterThan(before);
    await flush(2000);
    expect(log.asked.length).toBe(rested);
    decoded?.touch?.();
    await flush(150);
    expect(log.asked.length).toBeGreaterThan(rested);
    vi.useRealTimers();
  });

  it('lets go of its decoder, and stops, when released', async () => {
    const { tools, log } = setup(3);
    const decoded = await openAnimatedPicture(new ArrayBuffer(8), 'image/gif', 1024, tools);
    decoded?.touch?.();
    await flush(10);
    decoded?.release();
    const asked = log.asked.length;
    await flush(2000);
    expect(log.closed).toBe(true);
    expect(log.asked.length).toBe(asked);
    vi.useRealTimers();
  });

  it('is nothing for a picture of one frame, a type the browser cannot decode, or a browser without a decoder', async () => {
    const one = setup(1);
    expect(await openAnimatedPicture(new ArrayBuffer(8), 'image/png', 1024, one.tools)).toBeNull();
    expect(one.log.closed).toBe(true);
    const unsupported = setup(3);
    const Fake = fakeDecoder(3, [], unsupported.log);
    (Fake as unknown as { isTypeSupported: () => Promise<boolean> }).isTypeSupported = async () => false;
    expect(await openAnimatedPicture(new ArrayBuffer(8), 'image/webp', 1024, { ...unsupported.tools, decoder: Fake })).toBeNull();
    expect(await openAnimatedPicture(new ArrayBuffer(8), 'image/gif', 1024, { ...setup(3).tools, decoder: undefined })).toBeNull();
    vi.useRealTimers();
  });

  it('shares the frame timing rule with the board: under 20 ms is 100 ms', () => {
    expect([frameDelay(100000), frameDelay(20000), frameDelay(19999), frameDelay(0), frameDelay(null)]).toEqual([100, 20, 100, 100, 100]);
  });
});
