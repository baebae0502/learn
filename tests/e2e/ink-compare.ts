// Compares what a pen stroke looked like while it was drawn with what it looks like saved (M9a Task 21I, review I1): the live canvas's own pixels, and the page's pixels after the
// lift (against the page as it was before the stroke), in a clip, cut into windows along x; in each window the pixels that are ink in one and not in the other, against the ink there.
import type { Page } from '@playwright/test';
import { decodePng } from '../evidence/png';

export interface Clip { x: number; y: number; width: number; height: number }
/** A mask of a clip: one byte a CSS pixel, 1 where there is ink. */
export interface Mask { width: number; height: number; ink: Uint8Array }

/** The ink of the page in the clip, as the page's pixels differ from `blank`'s (a screenshot of the same clip before the stroke). */
export async function pageMask(page: Page, clip: Clip, blank: ReturnType<typeof decodePng> | null): Promise<{ mask: Mask; image: ReturnType<typeof decodePng> }> {
  const image = decodePng(await page.screenshot({ clip }));
  const ink = new Uint8Array(clip.width * clip.height);
  if (blank !== null) {
    for (let y = 0; y < clip.height; y++) {
      for (let x = 0; x < clip.width; x++) {
        const i = (y * image.width + x) * 4;
        const j = (y * blank.width + x) * 4;
        if (Math.max(Math.abs(image.data[i]! - blank.data[j]!), Math.abs(image.data[i + 1]! - blank.data[j + 1]!), Math.abs(image.data[i + 2]! - blank.data[j + 2]!)) > 60) ink[y * clip.width + x] = 1;
      }
    }
  }
  return { mask: { width: clip.width, height: clip.height, ink }, image };
}

/** The ink of a live canvas (a selector) in the clip: the canvas's pixels with alpha, read at the clip's CSS pixels. */
export async function canvasMask(page: Page, selector: string, clip: Clip): Promise<Mask> {
  const bits = await page.evaluate(
    ([sel, c]) => {
      const canvas = document.querySelector<HTMLCanvasElement>(sel as string)!;
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / r.width;
      const clipBox = c as { x: number; y: number; width: number; height: number };
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      const out: number[] = [];
      for (let y = 0; y < clipBox.height; y++) {
        for (let x = 0; x < clipBox.width; x++) {
          const px = Math.round((clipBox.x + x - r.left) * k);
          const py = Math.round((clipBox.y + y - r.top) * k);
          out.push(px >= 0 && py >= 0 && px < canvas.width && py < canvas.height && data[(py * canvas.width + px) * 4 + 3]! > 120 ? 1 : 0);
        }
      }
      return out;
    },
    [selector, clip] as const,
  );
  return { width: clip.width, height: clip.height, ink: Uint8Array.from(bits) };
}

/** For each window of `windowPx` CSS pixels along x: the ink of `a`, and the pixels where `a` and `b` disagree about being ink. */
export function windowsOfDifference(a: Mask, b: Mask, windowPx: number): Array<{ x: number; ink: number; differ: number }> {
  const out: Array<{ x: number; ink: number; differ: number }> = [];
  for (let x0 = 0; x0 < a.width; x0 += windowPx) {
    let ink = 0;
    let differ = 0;
    for (let x = x0; x < Math.min(a.width, x0 + windowPx); x++) {
      for (let y = 0; y < a.height; y++) {
        const ia = a.ink[y * a.width + x]!;
        ink += ia;
        if (ia !== b.ink[y * b.width + x]) differ += 1;
      }
    }
    out.push({ x: x0, ink, differ });
  }
  return out;
}

/**
 * The ink of a saved stroke, drawn from the path in the page's own SVG (its `d`, its width, the box it is stretched to) onto a canvas as large as the clip: what the saved path
 * covers, whatever lies under it (a screenshot cannot tell a yellow stroke on a yellow part of a picture).
 */
export async function savedPathMask(page: Page, pathSelector: string, clip: Clip): Promise<Mask> {
  const bits = await page.evaluate(
    ([sel, c]) => {
      const clipBox = c as { x: number; y: number; width: number; height: number };
      const path = document.querySelector<SVGPathElement>(sel as string)!;
      const svg = path.ownerSVGElement!;
      const r = svg.getBoundingClientRect();
      const vb = svg.getAttribute('viewBox')!.split(' ').map(Number);
      const kx = r.width / vb[2]!;
      const ky = r.height / vb[3]!;
      const canvas = document.createElement('canvas');
      canvas.width = clipBox.width;
      canvas.height = clipBox.height;
      const ctx = canvas.getContext('2d')!;
      ctx.translate(r.left - clipBox.x, r.top - clipBox.y);
      ctx.scale(kx, ky);
      ctx.lineWidth = parseFloat(getComputedStyle(path).strokeWidth);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(path.getAttribute('d')!));
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const out: number[] = [];
      for (let i = 3; i < data.length; i += 4) out.push(data[i]! > 120 ? 1 : 0);
      return out;
    },
    [pathSelector, clip] as const,
  );
  return { width: clip.width, height: clip.height, ink: Uint8Array.from(bits) };
}
