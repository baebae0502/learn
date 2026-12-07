// The M8b scroll-track sample (m8b-shots.evidence.ts): where the page shot shows the sidebar's material beside the transcript, and the
// colour the window shot has at a page point. Pure, on decoded PNGs (png.ts), so a unit test holds them to a Mac run's geometry.
import { rgbAt, type RgbaImage } from './png';

/** The transcript list's box in the page (CSS px), its scroll bar's gutter, and the height sampled. */
export interface TrackProbe {
  left: number;
  right: number;
  gutter: number;
  y: number;
}

/**
 * The x (CSS px) of the first point at height `y` that the page shot shows as material — alpha 0, where the window shot has the
 * sidebar's vibrancy — looked for inside the list's box, from its left edge rightwards up to its scroll bar's gutter. The list's box
 * starts at the sidebar's edge (left 0 on the Mac, run 47799817672): the sidebar's 8 px inset is the list's own padding, so no strip
 * stands left of the box. Its first column is left out (a window shot antialiases the window's edge). null when no point shows it.
 */
export function materialPoint(page: RgbaImage, probe: TrackProbe, scale: number): number | null {
  const py = Math.round(probe.y * scale);
  if (py < 0 || py >= page.height) return null;
  for (let x = Math.floor(probe.left) + 1; x < probe.right - probe.gutter; x++) {
    const px = Math.round(x * scale);
    if (px < 0 || px >= page.width) continue;
    if (page.data[(py * page.width + px) * 4 + 3] === 0) return x;
  }
  return null;
}

/**
 * The window shot's colour at a page point. The shot holds the page at the display's `scale`, as wide as the window with an equal
 * margin either side (screencapture's shadow, when there is one) and as far up from its bottom edge; the title bar is above it.
 */
export function windowPixel(win: RgbaImage, at: { x: number; y: number }, page: { w: number; h: number }, scale: number): [number, number, number] {
  const margin = Math.max(0, (win.width - page.w * scale) / 2);
  const top = win.height - page.h * scale - margin;
  return rgbAt(win, Math.round(margin + at.x * scale), Math.round(top + at.y * scale));
}
