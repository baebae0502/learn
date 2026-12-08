import { describe, expect, it } from 'vitest';
import type { RgbaImage } from './png';
import { materialPoint, windowPixel } from './scroll-track';

/** An image of `w` × `h` filled with `fill` (RGBA), with `paint(x, y)` overriding a pixel when it returns a colour. */
function image(w: number, h: number, fill: readonly number[], paint: (x: number, y: number) => readonly number[] | null = () => null): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(paint(x, y) ?? fill, (y * w + x) * 4);
  }
  return { width: w, height: h, data };
}

const CLEAR = [0, 0, 0, 0];
const INK = [34, 34, 34, 255];
const SEPARATOR = [218, 221, 223, 255];

describe('materialPoint: where the page shot shows the sidebar material beside the transcript', () => {
  // The Mac run's geometry (47799817672, M8b ①): the transcript's box spans the sidebar from its edge (left 0, right 239, a 15 px gutter), its
  // rows standing 8 px in by the list's own padding. The page shot draws the material as alpha 0: the padding, the gaps between the glyphs
  // and the transparent track; the separator at 239 is opaque.
  const sidebar = (x: number): readonly number[] | null => (x >= 239 ? SEPARATOR : x >= 8 && x < 224 && x % 3 === 0 ? INK : null);

  it('finds the material inside the list\'s own padding when the list starts at the sidebar\'s edge (left 0)', () => {
    const page = image(300, 700, CLEAR, sidebar);
    expect(materialPoint(page, { left: 0, right: 239, gutter: 15, y: 571 }, 1)).toBe(1);
  });

  it('skips the list\'s first column and anything drawn: the first alpha-0 point to its right', () => {
    const page = image(300, 700, CLEAR, (x) => (x <= 4 ? INK : sidebar(x)));
    expect(materialPoint(page, { left: 0, right: 239, gutter: 15, y: 571 }, 1)).toBe(5);
  });

  it('reads a 2x shot at the CSS point doubled and answers in CSS pixels', () => {
    const page = image(600, 1400, CLEAR, (x) => (x < 12 ? INK : sidebar(Math.floor(x / 2))));
    expect(materialPoint(page, { left: 0, right: 239, gutter: 15, y: 571 }, 2)).toBe(6);
  });

  it('is null when nothing in the list shows the material (a page drawn opaque, as Linux has it) or the height is outside the shot', () => {
    expect(materialPoint(image(300, 700, [246, 246, 246, 255]), { left: 0, right: 239, gutter: 15, y: 571 }, 1)).toBeNull();
    expect(materialPoint(image(300, 700, CLEAR), { left: 0, right: 239, gutter: 15, y: 900 }, 1)).toBeNull();
  });

  it('does not look past the list\'s gutter (the track is what is measured, not the material)', () => {
    const page = image(300, 700, INK, (x) => (x >= 224 && x < 239 ? CLEAR : null));
    expect(materialPoint(page, { left: 0, right: 239, gutter: 15, y: 571 }, 1)).toBeNull();
  });
});

describe('windowPixel: a page point read in the window shot', () => {
  it('reads a shot of the window alone (no margin): the page fills its width and sits at its bottom', () => {
    const win = image(1024, 682, [246, 246, 246, 255], (x, y) => (x === 232 && y === 571 ? [10, 20, 30, 255] : null));
    expect(windowPixel(win, { x: 231.5, y: 571.4 }, { w: 1024, h: 682 }, 1)).toEqual([10, 20, 30]);
  });

  it('reads through a margin around the window (as screencapture leaves a shadow): the page is that far in from the left and bottom', () => {
    const win = image(1024 * 2 + 40, 684 * 2 + 56 + 20, [0, 0, 0, 0], (x, y) => (x === 20 + 2 * 5 && y === 56 + 2 * 600 ? [246, 246, 246, 255] : null));
    expect(windowPixel(win, { x: 5, y: 600 }, { w: 1024, h: 684 }, 2)).toEqual([246, 246, 246]);
  });
});
