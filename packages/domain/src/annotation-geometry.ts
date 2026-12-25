import type { Quad } from './anchors';

/** Shortest distance from a point to the segment a-b (a point itself when a = b). */
function distanceToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/**
 * Ramer-Douglas-Peucker over a flat [x0, y0, x1, y1, …] list: the first and the last point stay, and no dropped point is farther than
 * `tolerance` from the line that replaces it. An odd trailing coordinate is ignored. A single point becomes the same point twice (a dot). Iterative, so 4,000 points do not recurse.
 */
export function simplifyPoints(points: readonly number[], tolerance: number): number[] {
  const n = Math.floor(points.length / 2);
  if (n === 0) return [];
  if (n === 1) return [points[0]!, points[1]!, points[0]!, points[1]!];
  if (n === 2) return points.slice(0, 4);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop()!;
    let far = -1;
    let farD = tolerance;
    for (let i = lo + 1; i < hi; i++) {
      const d = distanceToSegment(points[2 * i]!, points[2 * i + 1]!, points[2 * lo]!, points[2 * lo + 1]!, points[2 * hi]!, points[2 * hi + 1]!);
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([lo, far], [far, hi]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[2 * i]!, points[2 * i + 1]!);
  return out;
}

/** Rounds every number to 2 (pt) or 4 (a share of the frame) decimals; never -0. */
export function roundPoints(points: readonly number[], digits: 2 | 4): number[] {
  const f = 10 ** digits;
  return points.map((v) => Math.round(v * f) / f + 0);
}

/** A point as a quad of four equal corners (N11: a note's anchor). */
export function pointQuad(x: number, y: number): Quad {
  return [x, y, x, y, x, y, x, y];
}

/**
 * The box of a stroke grown by half its width, cut to the page box `[x0, y0, x1, y1]`, as a quad in the page's unrotated space
 * (upper left, upper right, lower left, lower right; y grows upward). Needs at least one point; the caller's body schema guarantees four numbers.
 */
export function inkQuad(points: readonly number[], sizePt: number, pageBox: readonly [number, number, number, number]): Quad {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  const half = sizePt / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const x0 = clamp(minX - half, pageBox[0], pageBox[2]);
  const x1 = clamp(maxX + half, pageBox[0], pageBox[2]);
  const y0 = clamp(minY - half, pageBox[1], pageBox[3]);
  const y1 = clamp(maxY + half, pageBox[1], pageBox[3]);
  return [x0, y1, x1, y1, x0, y0, x1, y0];
}

/** The distance from a point to the nearest part of a polyline (a lone point is a point; no points is Infinity). */
export function distanceToPolyline(x: number, y: number, points: readonly number[]): number {
  const n = Math.floor(points.length / 2);
  if (n === 0) return Infinity;
  if (n === 1) return Math.hypot(x - points[0]!, y - points[1]!);
  let best = Infinity;
  for (let i = 0; i + 1 < n; i++) {
    best = Math.min(best, distanceToSegment(x, y, points[2 * i]!, points[2 * i + 1]!, points[2 * i + 2]!, points[2 * i + 3]!));
  }
  return best;
}

/** The box around every corner of every quad; all zeros for no quads. */
export function quadsBounds(quads: readonly Quad[]): { x0: number; y0: number; x1: number; y1: number } {
  if (quads.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of quads) {
    for (let i = 0; i < 8; i += 2) {
      x0 = Math.min(x0, q[i]!);
      x1 = Math.max(x1, q[i]!);
      y0 = Math.min(y0, q[i + 1]!);
      y1 = Math.max(y1, q[i + 1]!);
    }
  }
  return { x0, y0, x1, y1 };
}

export interface FrameBox { left: number; top: number; width: number; height: number }

/**
 * Where a picture of `video` size is drawn in a stage of `stage` size under object-fit: contain, in the stage's coordinates (the letterbox
 * excluded). Null while either has no size: a tab that is not shown reads a stage of 0.
 */
export function frameBox(stage: { width: number; height: number }, video: { width: number; height: number }): FrameBox | null {
  if (!(stage.width > 0 && stage.height > 0 && video.width > 0 && video.height > 0)) return null;
  const scale = Math.min(stage.width / video.width, stage.height / video.height);
  const width = video.width * scale;
  const height = video.height * scale;
  return { left: (stage.width - width) / 2, top: (stage.height - height) / 2, width, height };
}

/** Not finite (NaN, or a division by a box of no size) reads as 0. */
const share = (v: number) => !Number.isFinite(v) ? 0 : Math.round(Math.max(0, Math.min(1, v)) * 10_000) / 10_000;

/** A stage point as a share (0-1, four digits, clamped) of the frame box. */
export function toFrameShare(x: number, y: number, box: FrameBox): [number, number] {
  return [share((x - box.left) / box.width), share((y - box.top) / box.height)];
}

/** A share of the frame box as a stage point. */
export function fromFrameShare(nx: number, ny: number, box: FrameBox): [number, number] {
  return [box.left + nx * box.width, box.top + ny * box.height];
}
