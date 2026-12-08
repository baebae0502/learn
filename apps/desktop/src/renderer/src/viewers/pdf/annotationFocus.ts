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
