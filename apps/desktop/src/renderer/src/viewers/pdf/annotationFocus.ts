import { quadsBounds, type AnnotationRecord } from '@learn/domain';

/** Where an annotation is on its page in PDF points (y up), or only that it is on the page; null where it has no page (a time reader's). */
export type AnnotationBounds = { pageIndex: number; x0: number; y0: number; x1: number; y1: number } | { pageIndex: number; page: true } | null;

export function annotationBounds(rec: Pick<AnnotationRecord, 'type' | 'anchor' | 'body'>): AnnotationBounds {
  const a = rec.anchor;
  if (a.kind !== 'pdf') return null;
  if (a.precision === 'page') return { pageIndex: a.pageIndex, page: true };
  // A pen stroke is where its points are: a long one is anchored on its whole page.
  if (rec.type === 'ink') {
    const pts = (rec.body as { points?: readonly number[] }).points;
    if (pts && pts.length >= 2) {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]!);
        x1 = Math.max(x1, pts[i]!);
        y0 = Math.min(y0, pts[i + 1]!);
        y1 = Math.max(y1, pts[i + 1]!);
      }
      return { pageIndex: a.pageIndex, x0, y0, x1, y1 };
    }
  }
  return { pageIndex: a.pageIndex, ...quadsBounds(a.quads) };
}

/** What to add to the stage's scrollTop so an edge at client `top` stands a third of the way down the stage (client pixels). */
export const stageDelta = (top: number, stage: { top: number; height: number }): number => top - (stage.top + stage.height / 3);

/** The part of a pdf.js viewport the jump reads. */
interface EdgeViewport { height: number; convertToViewportPoint(x: number, y: number): number[] }

/**
 * The client y of the top edge of what a jump goes to, for the page div `box` laid over `viewport` (the div is a few pixels off the viewport's size where the page
 * is rounded). A page anchor's top is the page's top: PDF space runs y up, so its origin is the bottom-left corner, which is never the edge.
 */
export function edgeTop(at: Exclude<AnnotationBounds, null>, viewport: EdgeViewport, box: { top: number; height: number }): number {
  if ('page' in at) return box.top;
  const ys = [at.y0, at.y1].flatMap((y) => [at.x0, at.x1].map((x) => viewport.convertToViewportPoint(x, y)[1]!));
  return box.top + (Math.min(...ys) * box.height) / viewport.height;
}
