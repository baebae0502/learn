import { inkCurve } from '../viewers/inkSmooth';
import { INK_SIZES, distanceToPolyline, type AnnotationRecord, type PdfAnchor, type Quad } from '@learn/domain';

/** Whether the page point lies in the quad (upper left, upper right, lower left, lower right: a convex four-sided shape); a quad of no area holds nothing. */
/** A stroke's drawn curve as a polyline, made once while its points array stands: a press picks the ink where it is drawn, not on the chords between its points. */
const curves = new WeakMap<readonly number[], number[]>();
const curveOf = (points: readonly number[]): number[] => {
  let c = curves.get(points);
  if (c === undefined) curves.set(points, (c = inkCurve(points)));
  return c;
};

export function pointInQuad(q: Quad, x: number, y: number): boolean {
  const ring: Array<[number, number]> = [[q[0], q[1]], [q[2], q[3]], [q[6], q[7]], [q[4], q[5]]];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[(i + 1) % 4]!;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross === 0) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  if (sign === 0) return false; // every cross product zero: the four corners are on a line
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return Math.max(...xs) > Math.min(...xs) && Math.max(...ys) > Math.min(...ys);
}

const quadsOf = (r: AnnotationRecord): readonly Quad[] => (r.anchor.kind === 'pdf' ? (r.anchor as PdfAnchor).quads : []);
const hasTail = (r: AnnotationRecord): boolean => (r.type === 'highlight' || r.type === 'underline') && r.body.comment !== '';

/**
 * The annotation a press at page point `at` (pdf points) lands on, in the order they are drawn from the top (spec 4.3): the marks (a note's,
 * the tail of a highlight or an underline that carries a note — `onMark(id)` says whether the press is on that mark's screen box, which is
 * pixels and not points), then a pen stroke (within the larger of half its width and `tolPt`, the points of the tolerance in CSS pixels),
 * then an underline, then a highlight (inside a quad). Among annotations of one kind the later in `records` is hit, the one drawn on top.
 * A memo or a card is no page annotation. Null when nothing is there.
 */
export function hitAnnotation(records: readonly AnnotationRecord[], at: { x: number; y: number }, tolPt: number, onMark: (id: string) => boolean): string | null {
  const top = [...records].reverse();
  for (const r of top) if ((r.type === 'note' || hasTail(r)) && onMark(r.id)) return r.id;
  for (const r of top) {
    if (r.type !== 'ink') continue;
    const reach = Math.max(INK_SIZES.pdfPt[r.body.size - 1]! / 2, tolPt);
    if (distanceToPolyline(at.x, at.y, curveOf(r.body.points)) <= reach) return r.id;
  }
  for (const type of ['underline', 'highlight'] as const) {
    for (const r of top) if (r.type === type && quadsOf(r).some((q) => pointInQuad(q, at.x, at.y))) return r.id;
  }
  return null;
}
