import { frameBox, type FrameBox, type FrameStroke } from '@learn/domain';
import { strokePaths } from './frameOverlay';

/**
 * The frame box in the stage's own px (spec 10.3): what `object-fit: contain` leaves of the video element, inside the element's own place in the stage —
 * the drawing bar's band takes the top of the stage, and the element is the rest. Null while the element or the video has no size (a tab that is not shown).
 */
export function stageFrameBox(el: { left: number; top: number; width: number; height: number }, video: { width: number; height: number }): FrameBox | null {
  const box = frameBox({ width: el.width, height: el.height }, video);
  return box && { left: el.left + box.left, top: el.top + box.top, width: box.width, height: box.height };
}

export interface OverlayPath {
  /** The stroke's index on its card: what the live canvas and the eraser name. */
  index: number;
  d: string;
  width: number;
  color: FrameStroke['color'];
  /** Under the eraser in a drag: drawn faint and dashed until the lift takes it. */
  going: boolean;
}

/**
 * The strokes of one card as the overlay draws them over a box of its own size: the stroke the live canvas is showing is left out (it is drawn there), the ones
 * under the eraser are marked. Strokes of one point make no path, so the indexes may skip.
 */
export function overlayDraw(strokes: readonly FrameStroke[], hidden: number | null, going: ReadonlySet<number>, box: FrameBox): OverlayPath[] {
  const out: OverlayPath[] = [];
  strokes.forEach((stroke, index) => {
    if (index === hidden) return;
    const [path] = strokePaths([stroke], box);
    if (path) out.push({ index, ...path, going: going.has(index) });
  });
  return out;
}
