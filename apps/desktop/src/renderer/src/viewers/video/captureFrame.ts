import { IMAGE_LIMITS, formatClock, type ImageInput } from '@learn/domain';

/** The part of a canvas the capture uses, so a test can stand one in. */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): { drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number): void } | null;
  toBlob(done: (blob: Blob | null) => void, type: string, quality: number): void;
}

/** A frame as the question carries it, with the thumbnail's address and the clock the chip says. */
export interface CapturedFrame {
  atMs: number; decodedWidth: number; decodedHeight: number;
  /** The JPEG as main reads it: its size and base64. */
  image: ImageInput;
  /** A blob: address of the same JPEG, for the chip and the bubble (the caller revokes it). */
  url: string;
  clock: string;
}

/** Spec 9.2: the long side cut to IMAGE_LIMITS.maxSide (never enlarged), ratio kept, rounded, at least 1. */
export function frameSize(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= IMAGE_LIMITS.maxSide) return { width, height };
  const scale = IMAGE_LIMITS.maxSide / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const encode = (canvas: Pick<CanvasLike, 'toBlob'>, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob === null ? reject(new Error('the frame could not be encoded')) : resolve(blob)), 'image/jpeg', quality);
    } catch (e) {
      // A canvas tainted by a cross-origin picture throws here (SecurityError): nothing is sent.
      reject(e);
    }
  });

/** The canvas as a JPEG at 0.85, once more at 0.70 when it is over 1 MiB (a frame and a region alike); throws when it is still too large or cannot be encoded. */
export async function jpegUnderLimit(canvas: Pick<CanvasLike, 'toBlob'>): Promise<Blob> {
  let blob = await encode(canvas, IMAGE_LIMITS.quality);
  if (blob.size > IMAGE_LIMITS.maxBytes) blob = await encode(canvas, IMAGE_LIMITS.retryQuality);
  if (blob.size > IMAGE_LIMITS.maxBytes) throw new Error('the picture is too large');
  return blob;
}

/** Base64 of the bytes, in pieces so a large picture does not overrun the argument limit. */
export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let at = 0; at < bytes.length; at += 0x8000) out += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(out);
}

/** How long a capture waits for a seek on its way to land; past it, the capture fails as one with no picture. */
export const SEEK_WAIT_MS = 3_000;

/**
 * Resolves once the element is not seeking — a seek started meanwhile is waited for too — or after `ms` whatever it is doing. Every seek
 * (→, ., a transcript row, the bar, a time chip) sets the element's time, and Chromium drops a seeking element to HAVE_METADATA (1) until the
 * frame there is decoded: a press right after one is for the time the controls already show, not a video with no picture.
 */
async function seekLanded(video: HTMLVideoElement, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (video.seeking) {
    const left = end - Date.now();
    if (left <= 0) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        video.removeEventListener('seeked', done);
        resolve();
      };
      const timer = setTimeout(done, left);
      video.addEventListener('seeked', done);
    });
  }
}

/**
 * Draws the video's current frame (no pause) at the cut size and encodes it as JPEG 0.85, once more at 0.70 when it is over 1 MiB;
 * throws when the canvas is tainted, the video has no picture yet, or the picture is still too large. A seek on its way is waited for
 * first (up to SEEK_WAIT_MS), and the frame is the one at its end. Only the element's own decoded frame is drawn: Learn's overlay and
 * controls are not in it.
 */
export async function captureFrame(video: HTMLVideoElement, durationMs: number, makeCanvas: () => CanvasLike = () => document.createElement('canvas')): Promise<CapturedFrame> {
  await seekLanded(video, SEEK_WAIT_MS);
  const decodedWidth = video.videoWidth;
  const decodedHeight = video.videoHeight;
  // The size is known from the metadata on; only HAVE_CURRENT_DATA (2) means a decoded frame is there to draw.
  if (!(decodedWidth > 0 && decodedHeight > 0) || video.readyState < 2) throw new Error('the video has no picture yet');
  const atMs = Math.round(video.currentTime * 1000);
  const { width, height } = frameSize(decodedWidth, decodedHeight);
  const canvas = makeCanvas();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no 2d canvas');
  context.drawImage(video, 0, 0, width, height);
  const blob = await jpegUnderLimit(canvas);
  const data = base64(new Uint8Array(await blob.arrayBuffer()));
  return { atMs, decodedWidth, decodedHeight, image: { width, height, data }, url: URL.createObjectURL(blob), clock: formatClock(atMs, durationMs) };
}
