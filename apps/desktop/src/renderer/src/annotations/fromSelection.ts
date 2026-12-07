import { ANNOTATION_LIMITS, type AnnotationColor, type PdfSpanAnchor } from '@learn/domain';
import type { PendingOp } from './saveQueue';
import type { UndoStep } from './undo';

/**
 * A text selection as annotations (spec 6.1, N14a): one highlight or underline for each page the selection touched, made in one step so one ⌘Z takes
 * them all. A page part whose quote is over 12,000 characters is not made and is counted, for the toast. `focus` is the first annotation made.
 */
export function selectionStep(o: {
  itemId: string;
  spans: ReadonlyArray<{ pageIndex: number; anchor: PdfSpanAnchor }>;
  type: 'highlight' | 'underline';
  color: AnnotationColor;
  newId(): string;
  now: string;
}): { forward: PendingOp[]; focus: UndoStep['focus']; skipped: number } {
  const forward: PendingOp[] = [];
  let skipped = 0;
  for (const s of o.spans) {
    if (s.anchor.text.quote.exact.length > ANNOTATION_LIMITS.quoteChars) {
      skipped += 1;
      continue;
    }
    forward.push({
      kind: 'create',
      record: {
        id: o.newId(), itemId: o.itemId, type: o.type, color: o.color, anchorId: '', anchor: s.anchor, body: { comment: '' }, version: 0,
        createdAt: o.now, updatedAt: o.now, originMessageId: null, image: null,
      },
    });
  }
  const first = forward[0];
  const firstSpan = o.spans.find((s) => s.anchor.text.quote.exact.length <= ANNOTATION_LIMITS.quoteChars);
  return { forward, focus: { id: first?.kind === 'create' ? first.record.id : '', pageIndex: firstSpan?.pageIndex ?? null, atMs: null }, skipped };
}
