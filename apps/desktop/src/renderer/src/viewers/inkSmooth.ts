/**
 * Midpoint quadratic smoothing of an ink stroke (spec 6.3, 10.3), the one rule for the live canvas and the saved SVG path so the lift shows no jump: every point
 * between the first and the last is a control point and the midpoints between neighbours are the knots, so sparse input is curved, not drawn as chords. The path
 * begins at the first point and ends at the last.
 */
export type InkOp = { k: 'M'; x: number; y: number } | { k: 'Q'; cx: number; cy: number; x: number; y: number } | { k: 'L'; x: number; y: number };

/** The op at index `k` of a stroke of `n` points: the move, a curve through point `k` to the midpoint after it, and the line to the last point. */
export function inkOpAt(p: ArrayLike<number>, n: number, k: number): InkOp {
  if (k === 0) return { k: 'M', x: p[0]!, y: p[1]! };
  if (k === n - 1) return { k: 'L', x: p[2 * k]!, y: p[2 * k + 1]! };
  const cx = p[2 * k]!;
  const cy = p[2 * k + 1]!;
  return { k: 'Q', cx, cy, x: (cx + p[2 * k + 2]!) / 2, y: (cy + p[2 * k + 3]!) / 2 };
}

const endOf = (op: InkOp): [number, number] => [op.x, op.y];

/** The SVG path data of a stroke of x, y pairs (the numbers as `fmt` writes them). Empty for no points. */
export function inkPathD(p: ArrayLike<number>, fmt: (v: number) => string): string {
  const n = Math.floor(p.length / 2);
  let d = '';
  for (let k = 0; k < n; k++) {
    const op = inkOpAt(p, n, k);
    d += op.k === 'Q' ? `Q${fmt(op.cx)} ${fmt(op.cy)} ${fmt(op.x)} ${fmt(op.y)}` : `${op.k}${fmt(op.x)} ${fmt(op.y)}`;
  }
  return d;
}

/**
 * Paints the ops of a stroke that are settled on a canvas context: `done` is how many were painted before (0 for none), and the result is how many are now.
 * An op needs the point after it, so the stroke runs half a segment behind the pen until it is lifted, and the last line is the saved path's, never a chord
 * that the next curve would cut. The first point is a dot, so a tap shows.
 */
export function paintInk(ctx: CanvasRenderingContext2D, p: ArrayLike<number>, n: number, done: number): number {
  let k = done;
  if (k > 0 && k > n - 2) return k;
  ctx.beginPath();
  if (k === 0) {
    ctx.arc(p[0]!, p[1]!, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    k = 1;
  }
  if (k > n - 2) return k;
  const [x0, y0] = endOf(inkOpAt(p, n, k - 1));
  ctx.moveTo(x0, y0);
  for (; k <= n - 2; k++) {
    const op = inkOpAt(p, n, k);
    if (op.k === 'Q') ctx.quadraticCurveTo(op.cx, op.cy, op.x, op.y);
  }
  ctx.stroke();
  return k;
}
