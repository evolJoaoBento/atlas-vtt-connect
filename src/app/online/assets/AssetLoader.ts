/**
 * The player's side of image delivery, shared with the web player page (no
 * Obsidian imports). It follows the scene: images this device has come from
 * the cache, the rest are requested from the GM (at most 256 outstanding, 64
 * per message) and assembled from chunks. Every image is checked against its
 * fingerprint before it is decoded and shown; images the scene stops using
 * are cancelled and released. A mini's GLB is checked the same way, then kept as bytes (`model`) for the view to read.
 */
import type { BoardExtras } from '../scene/boardTypes';
import type { PlayerAssetHandler } from '../PlayerSession';
import type { PlayerScene } from '../scene/sceneTypes';
import type { AssetCache } from './AssetCache';
import { ASSET_LIMITS, isModelMime, boardAssetIds, sceneAssetIds, sha256Id, type AssetMime, type Hasher } from './assetIds';
import { decodeAsset, encodeAsset, type AssetChunk, type AssetMessage } from './assetProtocol';
import { ProgressTally, type AssetProgress, type PendingImage } from './ProgressTally';
import { TransferAssembler } from './TransferAssembler';

export type { AssetProgress };

export interface DecodedImage {
  /** A playing `<video>` for an animated map's video. */
  image: ImageBitmap | HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
  width: number;
  height: number;
  release(): void;
  /** Not decoded (a file only the 3D board reads, by its URL): `image` is a stand-in, never drawn. */
  urlOnly?: boolean;
  /**
   * Moving art (a token's video, an animated picture): a view that draws it says so on every frame, and it plays on while
   * it is touched and rests, holding its frame, a moment after the last touch. Absent for an image that stands still.
   */
  touch?(): void;
}

/**
 * Image bytes made into something a view draws. `use.boardOnly`: only Tabletop's 3D board reads this file (a material's
 * map, a stacked scene's floor, a painted background's picture), by its URL; a decoder may then skip decoding it
 * (`urlOnly`), which a page short of memory must: a set of 4K material maps decoded is hundreds of megabytes.
 */
export type ImageDecoder = (bytes: ArrayBuffer, mime: AssetMime, use?: { boardOnly: boolean }) => Promise<DecodedImage | null>;

export interface AssetLoaderOptions {
  cache: Pick<AssetCache, 'get' | 'put'>;
  decode: ImageDecoder;
  /** SHA-256 as an asset id; tests driven by fake timers pass one that resolves at once. */
  hash?: Hasher;
  /** Images or progress changed: redraw. */
  onChange(): void;
  /**
   * Whether to fetch the minis' models now: only while something draws them (the Tabletop extension, in Obsidian).
   * Read on every scene; the web page never asks for them.
   */
  models?: () => boolean;
  /** Whether to fetch an animated map's video too: only a view that plays it (the web page). */
  video?: () => boolean;
}

/** `refused`: denied, broken twice or undecodable; not asked for again while it stays in the scene. */
type Phase = 'checking' | 'waiting' | 'requested' | 'loading' | 'ready' | 'refused';

interface Wanted {
  phase: Phase;
  retried: boolean;
  /** Announced by `asset-start`; null until then. */
  size: number | null;
  image: DecodedImage | null;
  /** A model's bytes (a mini's GLB), once checked; images have none. */
  model?: ArrayBuffer;
  /** Only a cutscene's revealed scene wants it: not kept on the device. */
  transient?: boolean;
}

type Outcome = 'shown' | 'mismatch' | 'undecodable' | 'gone';

export class AssetLoader implements PlayerAssetHandler {
  private readonly wanted = new Map<string, Wanted>();
  private readonly assembler = new TransferAssembler();
  private readonly hash: Hasher;
  private send: ((data: string) => void) | null = null;
  private readonly tally = new ProgressTally();
  /** Images this link was told to stop sending: a denial for one of them can be stale. */
  private readonly cancelled = new Set<string>();
  private disposed = false;
  constructor(private readonly options: AssetLoaderOptions) {
    this.hash = options.hash ?? sha256Id;
  }

  /** The decoded image for a fingerprint, once it is ready. */
  image(id: string | null): DecodedImage | null {
    return id === null ? null : this.wanted.get(id)?.image ?? null;
  }

  /** The bytes of a model (a mini's GLB) for a fingerprint, once they are checked. */
  model(id: string | null): ArrayBuffer | null {
    return id === null ? null : this.wanted.get(id)?.model ?? null;
  }

  progress(): AssetProgress {
    const pending: PendingImage[] = [];
    for (const [id, wanted] of this.wanted) {
      if (wanted.phase === 'waiting' || wanted.phase === 'requested') pending.push({ received: this.assembler.received(id), size: wanted.size });
    }
    return this.tally.progress(pending);
  }

  private scene: PlayerScene | null = null;
  private board: BoardExtras | null = null;

  setScene(scene: PlayerScene | null): void {
    this.scene = scene;
    this.want();
  }

  private cutscene: ReadonlyArray<{ scene: PlayerScene; extras: BoardExtras | null }> = [];
  /** Files wanted only by a cutscene's revealed scenes. */
  private transient = new Set<string>();
  /** Files only Tabletop's 3D board reads (by URL): never drawn in 2D. */
  private boardOnly = new Set<string>();

  /** The revealed scenes of the running cutscene and their board files, wanted beside the player's own; empty once it ends. */
  setCutscene(scenes: ReadonlyArray<{ scene: PlayerScene; extras: BoardExtras | null }>): void {
    this.cutscene = scenes;
    this.want();
  }

  /** The files of Tabletop's 3D board of the scene (its materials' maps, door props and props); null for none. */
  setBoard(board: BoardExtras | null): void {
    this.board = board;
    this.want();
  }

  /** Asks for what the scene and its board show and lets go of the rest. */
  private want(): void {
    if (this.disposed) return;
    // The board's files are wanted only by a player showing the board, which draws them (and the minis) in 3D.
    const shown = { minis: this.options.models?.() === true, video: this.options.video?.() === true };
    const own = new Set([...sceneAssetIds(this.scene, shown), ...boardAssetIds(this.board)]);
    // A cutscene is drawn by the board, which draws minis and the board's files.
    const revealed = this.cutscene.flatMap((each) => [...sceneAssetIds(each.scene, { ...shown, minis: true }), ...boardAssetIds(each.extras)]);
    const ids = [...new Set([...own, ...revealed])];
    // What only a cutscene shows lives in memory for the run: it is never written to the device's image store.
    this.transient = new Set(revealed.filter((id) => !own.has(id)));
    // Files no view draws in 2D: only the board reads them, by URL.
    const flat = new Set([...sceneAssetIds(this.scene, shown), ...this.cutscene.flatMap((each) => sceneAssetIds(each.scene, { ...shown, minis: true }))]);
    this.boardOnly = new Set(ids.filter((id) => !flat.has(id)));
    // One the board alone had (not decoded) and a 2D view now draws too is read again, decoded this time.
    for (const [id, wanted] of [...this.wanted]) {
      if (wanted.image?.urlOnly !== true || this.boardOnly.has(id)) continue;
      this.wanted.delete(id);
      this.tally.forget(id);
      wanted.image.release();
    }
    for (const [id, wanted] of this.wanted) wanted.transient = this.transient.has(id);
    const keep = new Set(ids);
    const cancelled: string[] = [];
    for (const [id, wanted] of [...this.wanted]) {
      if (keep.has(id)) continue;
      this.wanted.delete(id);
      this.tally.forget(id);
      this.assembler.drop(id);
      wanted.image?.release();
      if (wanted.phase === 'requested') cancelled.push(id);
    }
    this.sendIds('asset-cancel', cancelled);
    const added = ids.filter((id) => !this.wanted.has(id));
    if (added.length > 0) void this.lookUp(added);
    this.changed();
  }

  connected(send: (data: string) => void): void {
    if (this.send === send) return; // the same link again: nothing to start over
    this.send = send;
    this.restart();
    this.requestMissing();
    this.changed();
  }

  disconnected(): void {
    this.send = null;
    this.restart();
    this.changed();
  }

  receive(data: unknown): void {
    if (this.disposed || !this.send) return;
    const decoded = decodeAsset(data);
    if (decoded.kind === 'chunk') this.chunk(decoded.chunk);
    else if (decoded.kind === 'message') this.message(decoded.message);
  }

  dispose(): void {
    this.disposed = true;
    this.send = null;
    for (const wanted of this.wanted.values()) wanted.image?.release();
    this.wanted.clear();
    this.assembler.clear();
  }

  /** New images: from the cache when this device has them, the others requested together. */
  private async lookUp(ids: readonly string[]): Promise<void> {
    const entries = ids.map((id): [string, Wanted] => [id, { phase: 'checking', retried: false, size: null, image: null, transient: this.transient.has(id) }]);
    for (const [id, wanted] of entries) this.wanted.set(id, wanted);
    const cached = await Promise.all(entries.map(([id]) => this.options.cache.get(id).catch(() => null)));
    entries.forEach(([id, wanted], index) => {
      const image = cached[index];
      if (!this.isCurrent(id, wanted)) return;
      if (!image) {
        wanted.phase = 'waiting';
        return;
      }
      void this.accept(id, wanted, image.bytes, image.mime, false).then((outcome) => {
        if (outcome === 'undecodable') this.refuse(id, wanted);
        else if (outcome === 'mismatch') this.retry(id, wanted);
      });
    });
    this.requestMissing();
    this.changed();
  }

  /** Checks bytes against their fingerprint, then decodes them; the GM's images are kept once they decode. */
  private async accept(id: string, wanted: Wanted, bytes: ArrayBuffer, mime: AssetMime, fromGm: boolean): Promise<Outcome> {
    wanted.phase = 'loading';
    const matches = await this.hash(bytes).then((hash) => hash === id, () => false);
    if (!this.isCurrent(id, wanted)) return 'gone';
    if (!matches) return 'mismatch';
    if (isModelMime(mime)) {
      // Read by the view's mini layer, which parses it; nothing to decode here.
      wanted.model = bytes;
      wanted.phase = 'ready';
      if (fromGm && wanted.transient !== true) void this.options.cache.put({ id, mime, bytes }).catch(() => undefined);
      this.changed();
      return 'shown';
    }
    const decoded = await this.options.decode(bytes, mime, { boardOnly: this.boardOnly.has(id) }).catch(() => null);
    if (!this.isCurrent(id, wanted)) {
      decoded?.release();
      return 'gone';
    }
    if (!decoded) return 'undecodable';
    wanted.image = decoded;
    wanted.phase = 'ready';
    if (fromGm && wanted.transient !== true) void this.options.cache.put({ id, mime, bytes }).catch(() => undefined);
    this.changed();
    return 'shown';
  }

  private message(message: AssetMessage): void {
    if (message.type === 'asset-start') this.started(message.id, message.handle, message.size, message.mime);
    else if (message.type === 'asset-end') this.ended(message.handle);
    else if (message.type === 'asset-denied') this.denied(message.id);
  }

  private started(id: string, handle: number, size: number, mime: AssetMime): void {
    const wanted = this.wanted.get(id);
    if (!wanted || wanted.phase !== 'requested') {
      this.sendIds('asset-cancel', [id]); // not wanted any more: stop the upload
      return;
    }
    if (!this.assembler.start(id, handle, size, mime)) {
      this.failed(id, wanted);
      return;
    }
    wanted.size = size;
    this.changed();
  }

  private chunk(chunk: AssetChunk): void {
    const result = this.assembler.chunk(chunk);
    if (result.kind === 'overflow') {
      const wanted = this.wanted.get(result.id);
      if (wanted) this.failed(result.id, wanted);
    } else if (result.kind === 'added') {
      this.changed();
    }
  }

  private ended(handle: number): void {
    const ended = this.assembler.end(handle);
    const wanted = ended ? this.wanted.get(ended.id) : undefined;
    if (!ended || !wanted || wanted.phase !== 'requested') return;
    const { id, mime, bytes } = ended;
    if (!bytes) {
      this.failed(id, wanted);
      return;
    }
    this.tally.add(id, bytes.byteLength);
    void this.accept(id, wanted, bytes, mime, true).then((outcome) => {
      if (outcome === 'mismatch') this.failed(id, wanted);
      else if (outcome === 'undecodable') this.refuse(id, wanted);
    });
    // `accept` moved it out of `requested`: a slot is free.
    this.requestMissing();
    this.changed();
  }

  private denied(id: string): void {
    const wanted = this.wanted.get(id);
    if (wanted?.phase !== 'requested') return;
    // A denial that queued up behind chunks of an earlier request: ask once more; the GM dedups, and denies again if it means it.
    if (this.cancelled.delete(id)) this.sendIds('asset-request', [id]);
    else this.refuse(id, wanted);
  }

  /** A transfer that broke its announcement or its fingerprint: cancelled, then asked for once more. */
  private failed(id: string, wanted: Wanted): void {
    if (!this.isCurrent(id, wanted)) return;
    this.assembler.drop(id);
    if (wanted.retried) {
      this.refuse(id, wanted);
      return;
    }
    // The GM may still be sending the broken transfer.
    this.sendIds('asset-cancel', [id]);
    this.retry(id, wanted);
  }

  private retry(id: string, wanted: Wanted): void {
    if (!this.isCurrent(id, wanted)) return;
    wanted.retried = true;
    wanted.phase = 'waiting';
    this.uncount(id, wanted);
    this.requestMissing();
    this.changed();
  }

  private refuse(id: string, wanted: Wanted): void {
    if (!this.isCurrent(id, wanted)) return;
    this.assembler.drop(id);
    wanted.phase = 'refused';
    this.uncount(id, wanted);
    this.requestMissing();
    this.changed();
  }

  private uncount(id: string, wanted: Wanted): void {
    this.tally.take(id);
    wanted.size = null;
  }

  /** A new link, or none: transfers of the old one are gone, and what was requested must be asked for again. */
  private restart(): void {
    this.assembler.clear();
    this.tally.reset(); // the bar starts over with the new link
    this.cancelled.clear();
    for (const wanted of this.wanted.values()) {
      if (wanted.phase !== 'requested') continue;
      wanted.phase = 'waiting';
      wanted.size = null;
    }
  }

  private requestMissing(): void {
    if (!this.send || this.disposed) return;
    let outstanding = 0;
    const waiting: Array<[string, Wanted]> = [];
    for (const entry of this.wanted) {
      if (entry[1].phase === 'requested') outstanding++;
      else if (entry[1].phase === 'waiting') waiting.push(entry);
    }
    const batch = waiting.slice(0, Math.max(0, ASSET_LIMITS.pendingPerPlayer - outstanding));
    for (const [, wanted] of batch) wanted.phase = 'requested';
    this.sendIds('asset-request', batch.map(([id]) => id));
  }

  private sendIds(type: 'asset-request' | 'asset-cancel', ids: readonly string[]): void {
    const send = this.send;
    if (!send) return;
    if (type === 'asset-cancel') ids.forEach((id) => this.cancelled.add(id));
    for (let start = 0; start < ids.length; start += ASSET_LIMITS.idsPerMessage) {
      send(encodeAsset({ v: 1, type, ids: ids.slice(start, start + ASSET_LIMITS.idsPerMessage) }));
    }
  }

  private isCurrent(id: string, wanted: Wanted): boolean {
    return !this.disposed && this.wanted.get(id) === wanted;
  }

  private changed(): void {
    if (this.progress().outstanding === 0) this.tally.reset();
    this.options.onChange();
  }
}
