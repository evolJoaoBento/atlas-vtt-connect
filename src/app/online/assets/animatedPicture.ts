/**
 * An animated GIF, WebP or PNG as an image a canvas view draws: each frame is decoded when it is due (WebCodecs'
 * `ImageDecoder`, one frame at a time, never all of them; a frame under 20 ms plays at 100 ms, as browsers show GIFs)
 * onto a canvas of its own, which a view draws like any picture. It plays only while a view draws it (`touch`, every
 * frame) and rests, holding the frame shown, a moment after the last touch. Where the browser has no `ImageDecoder` this
 * gives nothing and the picture is its first frame. Pure of the page: the decoder, the canvas and the timers are given.
 */
import type { DecodedImage } from './AssetLoader';
import { shrunkSize } from './imageShrink';

/** What the decoder gives (WebCodecs), as far as this reads it. */
export interface PictureFrame { displayWidth: number; displayHeight: number; duration: number | null; close(): void }
export interface PictureDecoder {
  tracks: { ready: Promise<void>; selectedTrack: { animated: boolean; frameCount: number } | null };
  decode(options: { frameIndex: number }): Promise<{ image: PictureFrame }>;
  close(): void;
}
export interface PictureDecoderClass {
  new (init: { data: ArrayBuffer; type: string }): PictureDecoder;
  isTypeSupported(type: string): Promise<boolean>;
}

/** What the picture draws on and with. */
export interface PictureTools {
  decoder: PictureDecoderClass | undefined;
  /** A canvas of `width` by `height` and its 2D context; null where there is none. */
  canvas(width: number, height: number): { canvas: HTMLCanvasElement; context: Pick<CanvasRenderingContext2D, 'clearRect' | 'drawImage'> } | null;
  now(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

/** How long after its last touch an animated picture goes on playing. */
export const TOUCH_IDLE_MS = 300;

/** A frame under 20 ms plays at 100 ms, as browsers show GIFs. */
export function frameDelay(durationMicroseconds: number | null | undefined): number {
  const ms = (durationMicroseconds ?? 0) / 1000;
  return ms >= 20 ? ms : 100;
}

/** The animated picture of `bytes` (a GIF, WebP or PNG of more than one frame), at most `maxSide` on a side; null for any other, or where it cannot be decoded here. */
export async function openAnimatedPicture(bytes: ArrayBuffer, mime: string, maxSide: number, tools: PictureTools): Promise<DecodedImage | null> {
  const Decoding = tools.decoder;
  if (!Decoding || !(await Decoding.isTypeSupported(mime))) return null;
  const decoder = new Decoding({ data: bytes, type: mime });
  let closed = false;
  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track?.animated || track.frameCount < 2) {
      decoder.close();
      return null;
    }
    const count = track.frameCount;
    const { image } = await decoder.decode({ frameIndex: 0 });
    const size = shrunkSize(image.displayWidth, image.displayHeight, maxSide);
    const drawn = tools.canvas(size.width, size.height);
    if (!drawn) {
      image.close();
      decoder.close();
      return null;
    }
    const { canvas, context } = drawn;
    const draw = (frame: PictureFrame): void => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(frame as unknown as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      frame.close();
    };
    draw(image);
    let touchedAt = Number.NEGATIVE_INFINITY;
    let running = false;
    let decoding = false;
    let timer: number | null = null;
    let next = 1;
    const step = (): void => {
      timer = null;
      if (closed || decoding) return;
      // Not drawn for a moment: it rests on the frame it shows until a view draws it again.
      if (tools.now() - touchedAt > TOUCH_IDLE_MS) {
        running = false;
        return;
      }
      decoding = true;
      const started = tools.now();
      const index = next;
      decoder.decode({ frameIndex: index }).then(({ image: frame }) => {
        decoding = false;
        if (closed) {
          frame.close();
          return;
        }
        const delay = frameDelay(frame.duration);
        draw(frame);
        next = (index + 1) % count;
        timer = tools.setTimeout(step, Math.max(0, delay - (tools.now() - started)));
      }, (error: unknown) => {
        decoding = false;
        running = false;
        if (!closed) console.warn('[Atlas online] a frame of an animated picture could not be decoded', error);
      });
    };
    return {
      image: canvas,
      width: canvas.width,
      height: canvas.height,
      touch: () => {
        touchedAt = tools.now();
        if (running || closed) return;
        running = true;
        if (!decoding && timer === null) timer = tools.setTimeout(step, 0);
      },
      release: () => {
        closed = true;
        if (timer !== null) tools.clearTimeout(timer);
        timer = null;
        decoder.close();
      },
    };
  } catch (error) {
    if (!closed) decoder.close();
    throw error;
  }
}
