import { inkPathD } from '../inkSmooth';
import { INK_SIZES, type AnnotationColor, type AnnotationRecord, type FrameBox, type FrameStroke } from '@learn/domain';

/**
 * The cards whose strokes are drawn over the video now (spec 10.4, N25), by id in the order given: only while the video is paused, and only a card whose frame
 * is the one on screen — the playhead within one frame of its time, the bound included. Playing or moving takes them away, so a stroke is never mistaken for
 * something that follows the picture. Cards of one instant are all drawn.
 */
export function overlayCards(records: readonly AnnotationRecord[], o: { paused: boolean; timeMs: number; frameMs: number }): string[] {
  if (!o.paused) return [];
  // A frame step that is not a number (or not yet known) leaves only the card's own millisecond.
  const reach = Number.isFinite(o.frameMs) && o.frameMs > 0 ? o.frameMs : 0;
  const ids: string[] = [];
  for (const r of records) {
    if (r.type !== 'frame' || r.anchor.kind !== 'video') continue;
    const atMs = r.anchor.frame?.atMs ?? r.anchor.startMs;
    if (Math.abs(o.timeMs - atMs) <= reach + 1e-6) ids.push(r.id);
  }
  return ids;
}

/** A coordinate as the path writes it: four decimals at most (a share's own digits), no trailing zeros, never -0. */
const num = (v: number): string => String(Math.round(v * 10_000) / 10_000 + 0);

/**
 * The strokes of a card as SVG paths over the frame box (spec 10.3-10.5): a share is placed at `box.left + share × box.width`, so a stroke stays on the subject
 * through any letterbox or pillarbox, and its width is the size's share of the box's height. The paths are in the box's own coordinate space (the stage's, for
 * an overlay as large as the stage); the unit box `{ left: 0, top: 0, width: 1, height: 1 }` gives the shares themselves, for a thumbnail drawn in a `0 0 1 1`
 * viewBox. Draw them with round caps and joins: the path is the midpoint-smoothed one of `inkPathD`, and a dot is a line to the same place. A box of no size and a stroke of one point give no path.
 */
export function strokePaths(strokes: readonly FrameStroke[], box: FrameBox): Array<{ d: string; width: number; color: AnnotationColor }> {
  if (!(box.width > 0 && box.height > 0)) return [];
  const out: Array<{ d: string; width: number; color: AnnotationColor }> = [];
  for (const s of strokes) {
    const n = Math.floor(s.points.length / 2);
    if (n < 2) continue;
    const xy: number[] = [];
    for (let i = 0; i < n; i++) xy.push(box.left + s.points[2 * i]! * box.width, box.top + s.points[2 * i + 1]! * box.height);
    const d = inkPathD(xy, num);
    out.push({ d, width: Math.round(INK_SIZES.frameShare[s.size - 1]! * box.height * 10_000) / 10_000, color: s.color });
  }
  return out;
}
