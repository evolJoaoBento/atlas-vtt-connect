// online-client/imageDecoder.mts
/**
 * Turns image bytes into something the preview can draw. SVG goes through an
 * `<img>` (not every browser decodes SVG in `createImageBitmap`), which never
 * runs its scripts; the page never inserts an image's markup.
 */
import { isVideoMime, type AssetMime } from '../src/app/online/assets/assetIds';
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import { imageDimensions } from '../src/app/imageProcessing/imageDimensions';
import { shrunkSize } from '../src/app/online/assets/imageShrink';
import { isAnimatedImage } from '../src/app/imageProcessing/animatedImages';
import { openAnimatedPicture, type PictureDecoderClass, type PictureTools } from '../src/app/online/assets/animatedPicture';

async function viaImageElement(blob: Blob): Promise<DecodedImage | null> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
  return { image, width: image.naturalWidth || 1, height: image.naturalHeight || 1, release: () => URL.revokeObjectURL(url) };
}

/** How long a video may take to give its first frame before it is left out (the map keeps its still). */
const VIDEO_READY_MS = 15_000;

/**
 * An animated map's or token's video: a muted, looping `<video>` the map layer (or the token's) draws from every frame. Not
 * in the page: it is only a picture source for the canvas, and never has controls or sound. Null when the browser cannot
 * play the file. It is not started here: the layer that draws it starts it (a token's video through `touch`, which
 * pauses it again a moment after the last draw), so one that no view draws costs no decoding.
 */
async function viaVideoElement(blob: Blob): Promise<DecodedImage | null> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  const release = (): void => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  const ready = new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => resolve(false), VIDEO_READY_MS);
    const done = (ok: boolean): void => { window.clearTimeout(timer); resolve(ok); };
    video.addEventListener('loadeddata', () => done(true), { once: true });
    video.addEventListener('error', () => done(false), { once: true });
  });
  video.src = url;
  if (!(await ready) || !(video.videoWidth > 0)) {
    release();
    return null;
  }
  let resting = 0;
  const touch = (): void => {
    if (video.paused) void video.play().catch(() => undefined);
    window.clearTimeout(resting);
    resting = window.setTimeout(() => video.pause(), VIDEO_REST_MS);
  };
  return { image: video, width: video.videoWidth, height: video.videoHeight, release: () => { window.clearTimeout(resting); release(); }, touch };
}

/** How long after the last draw a token's video goes on playing. */
const VIDEO_REST_MS = 400;

/** The window's own parts for an animated picture. */
function pictureTools(): PictureTools {
  return {
    decoder: (window as unknown as { ImageDecoder?: PictureDecoderClass }).ImageDecoder,
    canvas: (width, height) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      return context ? { canvas, context } : null;
    },
    now: () => performance.now(),
    setTimeout: (run, ms) => window.setTimeout(run, ms),
    clearTimeout: (handle) => window.clearTimeout(handle),
  };
}

/**
 * `maxSide`: the longest side a picture is decoded at (a phone's or tablet's page, short of memory: an 8192-pixel map
 * decoded whole holds a quarter of a gigabyte); it is decoded straight to that size where the browser can. The views
 * draw a picture at the size the scene gives it, so a smaller one only looks softer up close.
 */
export async function decodeImage(bytes: ArrayBuffer, mime: AssetMime, maxSide = Infinity): Promise<DecodedImage | null> {
  const blob = new Blob([bytes], { type: mime });
  if (isVideoMime(mime)) return viaVideoElement(blob);
  // A picture of more than one frame plays where the browser decodes frames one by one; elsewhere (and on failure) it is its first frame.
  if ((mime === 'image/gif' || mime === 'image/png' || mime === 'image/webp') && isAnimatedImage(bytes)) {
    const moving = await openAnimatedPicture(bytes, mime, maxSide, pictureTools()).catch(() => null);
    if (moving) return moving;
  }
  if (mime === 'image/svg+xml' || typeof createImageBitmap !== 'function') return viaImageElement(blob);
  try {
    const size = Number.isFinite(maxSide) ? await imageDimensions(blob).catch(() => null) : null;
    const fit = size && Math.max(size.width, size.height) > maxSide ? shrunkSize(size.width, size.height, maxSide) : null;
    const bitmap = fit
      ? await createImageBitmap(blob, { resizeWidth: fit.width, resizeHeight: fit.height, resizeQuality: 'high' })
      : await createImageBitmap(blob);
    return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    return null;
  }
}
