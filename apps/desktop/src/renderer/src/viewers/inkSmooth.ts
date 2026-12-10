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

/** The SVG path data of a stroke of x, y pairs (the numbers as `fmt` writes them). Empty for no points. */
export function inkPathD(p: ArrayLike<number>, fmt: (v: number) => string): string {
  const n = Math.floor(p.length / 2);
  let d = '';
  for (let k = 0; k < n; k++) {
    const op = inkOpAt(p, n, k);
    d += op.k === 'C' ? `C${fmt(op.c1x)} ${fmt(op.c1y)} ${fmt(op.c2x)} ${fmt(op.c2y)} ${fmt(op.x)} ${fmt(op.y)}` : `${op.k}${fmt(op.x)} ${fmt(op.y)}`;
  }
  return d;
}

/** The numbers of a path of `inkPathD` that are points the path goes through (the end of each op), in order: what a test reads the stroke's points by. */
export function inkPathPoints(d: string): Array<[number, number]> {
  return (d.match(/[MLC][^MLC]*/g) ?? []).map((seg) => {
    const v = seg.slice(1).trim().split(/[ ,]+/).map(Number);
    return [v[v.length - 2]!, v[v.length - 1]!] as [number, number];
  });
}

/**
 * Draws a stroke on a live canvas as it will be saved: the points are simplified as the saved ones are (`tolerance`, in the canvas's own units), then smoothed by the one
 * rule above, and the canvas is cleared first — the whole stroke each time, since a simplification can move an earlier vertex a little when a point comes in. The
 * last segment ends at the pen. The first point is a dot, so a tap shows.
 */
export function repaintInk(ctx: CanvasRenderingContext2D, raw: readonly number[], tolerance: number, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  const p = simplifyPoints(raw, tolerance);
  const n = p.length / 2;
  if (n === 0) return;
  ctx.beginPath();
  ctx.arc(p[0]!, p[1]!, ctx.lineWidth / 2, 0, Math.PI * 2);
  ctx.fill();
  if (n < 2) return;
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  for (let k = 1; k < n; k++) {
    const op = inkOpAt(p, n, k);
    if (op.k === 'C') ctx.bezierCurveTo(op.c1x, op.c1y, op.c2x, op.c2y, op.x, op.y);
    else if (op.k === 'L') ctx.lineTo(op.x, op.y);
  }
  ctx.stroke();
}
