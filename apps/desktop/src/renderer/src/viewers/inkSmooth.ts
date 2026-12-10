import { simplifyPoints } from '@learn/domain';

/**
 * Centripetal Catmull–Rom smoothing of an ink stroke (spec 6.3, 10.3): the one rule for the live canvas and the saved SVG path. The curve passes THROUGH every
 * point (a corner of a zig-zag is where it was drawn, not cut off, as a midpoint-quadratic curve cut it: a peak 39 px from its trough came out as 22), and sparse
 * input is curved, not drawn as chords. Each segment between two points is one cubic Bézier whose controls come from the neighbours on either side (the end points
 * stand in for the neighbours they lack); the centripetal parameterisation (alpha 0.5) cannot overshoot or loop at a sharp turn. The path begins at the first point
 * and ends at the last.
 */
export type InkOp = { k: 'M'; x: number; y: number } | { k: 'C'; c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number } | { k: 'L'; x: number; y: number };

const EPS = 1e-9;

/** The op that ends at point `k` of a stroke of `n` points: the move to the first, a cubic to each later one (a line when there are only two). */
export function inkOpAt(p: ArrayLike<number>, n: number, k: number): InkOp {
  if (k === 0) return { k: 'M', x: p[0]!, y: p[1]! };
  const at = (i: number): [number, number] => {
    const j = Math.min(n - 1, Math.max(0, i));
    return [p[2 * j]!, p[2 * j + 1]!];
  };
  const [p0, p1, p2, p3] = [at(k - 2), at(k - 1), at(k), at(k + 1)];
  if (n === 2) return { k: 'L', x: p2[0], y: p2[1] };
  const len = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [d1, d2, d3] = [Math.sqrt(len(p0, p1)), Math.sqrt(len(p1, p2)), Math.sqrt(len(p2, p3))];
  const third = (from: [number, number], to: [number, number]): [number, number] => [from[0] + (to[0] - from[0]) / 3, from[1] + (to[1] - from[1]) / 3];
  const c1 = d1 < EPS || d2 < EPS
    ? third(p1, p2)
    : ([0, 1] as const).map((i) => (d1 * d1 * p2[i]! - d2 * d2 * p0[i]! + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1[i]!) / (3 * d1 * (d1 + d2))) as [number, number];
  const c2 = d3 < EPS || d2 < EPS
    ? third(p2, p1)
    : ([0, 1] as const).map((i) => (d3 * d3 * p1[i]! - d2 * d2 * p3[i]! + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2[i]!) / (3 * d3 * (d3 + d2))) as [number, number];
  return { k: 'C', c1x: c1[0], c1y: c1[1], c2x: c2[0], c2y: c2[1], x: p2[0], y: p2[1] };
}

/**
 * The SVG path data of a stroke of x, y pairs (the numbers as `fmt` writes them). Empty for no points. The same curve as `inkOpAt`, made without allocating
 * a thing for each point (a page of 200 strokes of 300 points is 60,000 segments): the roots of the segment lengths are taken once, each control point is
 * two numbers computed in place.
 */
export function inkPathD(p: ArrayLike<number>, fmt: (v: number) => string): string {
  const n = Math.floor(p.length / 2);
  if (n === 0) return '';
  let d = `M${fmt(p[0]!)} ${fmt(p[1]!)}`;
  if (n === 1) return d;
  if (n === 2) return `${d}L${fmt(p[2]!)} ${fmt(p[3]!)}`;
  // r[i]: the square root of the distance from point i to point i + 1 (the centripetal parameterisation).
  const r = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = p[2 * i + 2]! - p[2 * i]!;
    const dy = p[2 * i + 3]! - p[2 * i + 1]!;
    r[i] = Math.sqrt(Math.sqrt(dx * dx + dy * dy));
  }
  for (let k = 1; k < n; k++) {
    const i1 = k - 1;
    const i0 = k >= 2 ? k - 2 : i1;
    const i3 = k + 1 < n ? k + 1 : k;
    const x0 = p[2 * i0]!, y0 = p[2 * i0 + 1]!, x1 = p[2 * i1]!, y1 = p[2 * i1 + 1]!, x2 = p[2 * k]!, y2 = p[2 * k + 1]!, x3 = p[2 * i3]!, y3 = p[2 * i3 + 1]!;
    const d1 = i0 === i1 ? 0 : r[i0]!;
    const d2 = r[i1]!;
    const d3 = i3 === k ? 0 : r[k]!;
    let c1x: number, c1y: number, c2x: number, c2y: number;
    if (d1 < EPS || d2 < EPS) {
      c1x = x1 + (x2 - x1) / 3;
      c1y = y1 + (y2 - y1) / 3;
    } else {
      const m = 1 / (3 * d1 * (d1 + d2));
      const a = d1 * d1, b = d2 * d2, c = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2;
      c1x = (a * x2 - b * x0 + c * x1) * m;
      c1y = (a * y2 - b * y0 + c * y1) * m;
    }
    if (d3 < EPS || d2 < EPS) {
      c2x = x2 + (x1 - x2) / 3;
      c2y = y2 + (y1 - y2) / 3;
    } else {
      const m = 1 / (3 * d3 * (d3 + d2));
      const a = d3 * d3, b = d2 * d2, c = 2 * d3 * d3 + 3 * d3 * d2 + d2 * d2;
      c2x = (a * x1 - b * x3 + c * x2) * m;
      c2y = (a * y1 - b * y3 + c * y2) * m;
    }
    d += `C${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(x2)} ${fmt(y2)}`;
  }
  return d;
}

/**
 * The curve of a stroke as a polyline: every segment's cubic cut into `per` straight pieces (a stroke of 3 or fewer points per piece is its own points). What a hit test
 * measures against, since the ink is drawn on the curve and not on the chords between its points.
 */
export function inkCurve(p: ArrayLike<number>, per = 8): number[] {
  const n = Math.floor(p.length / 2);
  const out: number[] = n > 0 ? [p[0]!, p[1]!] : [];
  for (let k = 1; k < n; k++) {
    const op = inkOpAt(p, n, k);
    const [x0, y0] = [p[2 * k - 2]!, p[2 * k - 1]!];
    if (op.k !== 'C') {
      out.push(op.x, op.y);
      continue;
    }
    for (let i = 1; i <= per; i++) {
      const t = i / per;
      const u = 1 - t;
      out.push(u * u * u * x0 + 3 * u * u * t * op.c1x + 3 * u * t * t * op.c2x + t * t * t * op.x, u * u * u * y0 + 3 * u * u * t * op.c1y + 3 * u * t * t * op.c2y + t * t * t * op.y);
    }
  }
  return out;
}

/** The numbers of a path of `inkPathD` that are points the path goes through (the end of each op), in order: what a test reads the stroke's points by. */
export function inkPathPoints(d: string): Array<[number, number]> {
  return (d.match(/[MLC][^MLC]*/g) ?? []).map((seg) => {
    const v = seg.slice(1).trim().split(/[ ,]+/).map(Number);
    return [v[v.length - 2]!, v[v.length - 1]!] as [number, number];
  });
}

/** How many raw points of a stroke are simplified and drawn again at each frame; what lies before them is drawn once, into a copy of the canvas. */
export const LIVE_TAIL = 500;
/** The part of the stroke that is no longer redrawn: a copy of the canvas with it on, and the index of the raw point where the redrawn part begins. */
export interface LiveInk {
  snap: { width: number; height: number } | null;
  from: number;
}
export const newLiveInk = (): LiveInk => ({ snap: null, from: 0 });

/**
 * Draws a stroke on a live canvas as it will be saved: the points are simplified as the saved ones are (`tolerance`, in the canvas's own units), then smoothed by the one
 * rule above, and the canvas is cleared first. A short stroke is drawn whole each time (a simplification can move an earlier vertex a little when a point comes in); a
 * long one is not: once more than `LIVE_TAIL` raw points are redrawn at each frame, all but the last `LIVE_TAIL / 2.5` are drawn once and kept as a copy of the canvas
 * (`live`), so the cost of a frame stays that of 500 points however long the stroke grows. The two parts meet at a point both keep. The last segment ends at the pen.
 * The first point is a dot, so a tap shows.
 */
export function repaintInk(ctx: CanvasRenderingContext2D, raw: readonly number[], tolerance: number, width: number, height: number, live?: LiveInk, makeCopy?: () => HTMLCanvasElement): void {
  const n = raw.length / 2;
  const trace = (points: readonly number[], dot: boolean): void => {
    const p = simplifyPoints(points, tolerance);
    const m = p.length / 2;
    if (m === 0) return;
    if (dot) {
      ctx.beginPath();
      ctx.arc(p[0]!, p[1]!, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (m < 2) return;
    ctx.beginPath();
    ctx.moveTo(p[0]!, p[1]!);
    for (let k = 1; k < m; k++) {
      const op = inkOpAt(p, m, k);
      if (op.k === 'C') ctx.bezierCurveTo(op.c1x, op.c1y, op.c2x, op.c2y, op.x, op.y);
      else if (op.k === 'L') ctx.lineTo(op.x, op.y);
    }
    ctx.stroke();
  };
  ctx.clearRect(0, 0, width, height);
  if (live !== undefined && n - live.from > LIVE_TAIL) {
    // Commit: the part before the last LIVE_TAIL / 2.5 points goes into the copy (drawn over what the copy already holds).
    const cut = n - Math.round(LIVE_TAIL / 2.5);
    if (live.snap !== null) ctx.drawImage(live.snap as unknown as CanvasImageSource, 0, 0, width, height);
    trace(raw.slice(2 * live.from, 2 * cut + 2), live.from === 0);
    const copy = (makeCopy ?? (() => document.createElement('canvas')))();
    const canvas = ctx.canvas;
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    live.snap = copy;
    live.from = cut;
    ctx.clearRect(0, 0, width, height);
  }
  if (live?.snap) ctx.drawImage(live.snap as unknown as CanvasImageSource, 0, 0, width, height);
  trace(live === undefined || live.from === 0 ? raw : raw.slice(2 * live.from), live === undefined || live.from === 0);
}
