import { pointQuad, type AnnotationColor, type AnnotationRecord } from '@learn/domain';

/** A note on one point of a page, as it stands in memory until its text is not blank (spec 6.2, N14): a region anchor of one flat quad, version 0. */
export function noteDraft(o: { itemId: string; revisionId: string; pageIndex: number; x: number; y: number; color: AnnotationColor; id: string; now: string }): AnnotationRecord {
  return {
    id: o.id, itemId: o.itemId, type: 'note', color: o.color, anchorId: '', version: 0, createdAt: o.now, updatedAt: o.now, originMessageId: null, image: null,
    anchor: { kind: 'pdf', revisionId: o.revisionId, precision: 'region', pageIndex: o.pageIndex, quads: [pointQuad(o.x, o.y)], coordinateSpace: 'pdf-user-space' },
    body: { text: '' },
  };
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * ↩ with the note tool (spec 5.4, T1b L11): the centre of what the stage shows of the page at the stage's middle — or, when no page holds the middle, of the
 * page with the most shown. `x` and `y` are in CSS pixels of that page's own box. Null when no page is in view.
 */
export function visibleCentre(pages: ReadonlyArray<{ pageIndex: number; box: Box }>, view: { left: number; top: number; right: number; bottom: number }): { pageIndex: number; x: number; y: number } | null {
  const mid = { x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 };
  const shown = pages.flatMap((p) => {
    const [l, r, t, b] = [Math.max(p.box.left, view.left), Math.min(p.box.left + p.box.width, view.right), Math.max(p.box.top, view.top), Math.min(p.box.top + p.box.height, view.bottom)];
    if (r - l <= 0 || b - t <= 0) return [];
    const middle = p.box.left <= mid.x && mid.x <= p.box.left + p.box.width && p.box.top <= mid.y && mid.y <= p.box.top + p.box.height;
    return [{ p, area: (r - l) * (b - t), middle, x: (l + r) / 2 - p.box.left, y: (t + b) / 2 - p.box.top }];
  });
  const best = shown.find((s) => s.middle) ?? [...shown].sort((a, b) => b.area - a.area)[0];
  return best ? { pageIndex: best.p.pageIndex, x: best.x, y: best.y } : null;
}
