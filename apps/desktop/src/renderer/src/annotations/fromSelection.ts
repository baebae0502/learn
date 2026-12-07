import { ANNOTATION_LIMITS, type AnnotationColor, type PdfSpanAnchor } from '@learn/domain';
import { t } from '../strings';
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

export type SelectionNotice = 'quoteTooLong' | 'itemFull' | 'noText';

/**
 * What is done with a step (spec 6.1): a part over 12,000 characters says so; nothing to make is left (false); an item that would pass its 20,000
 * annotations makes none of the step and says so (false, the selection stays for the user to go on with); otherwise the step is acted on, one undo
 * step, and true is answered. `held`: the annotations the item has now.
 */
export function commitStep(o: {
  step: { forward: PendingOp[]; focus: UndoStep['focus']; skipped: number };
  held: number;
  act(ops: PendingOp[], focus: UndoStep['focus']): void;
  notify(notice: SelectionNotice): void;
}): boolean {
  if (o.step.skipped > 0) o.notify('quoteTooLong');
  if (o.step.forward.length === 0) {
    if (o.step.skipped === 0) o.notify('noText'); // a selection with no text of a drawn page in it: not a silent nothing
    return false;
  }
  if (o.held + o.step.forward.length > ANNOTATION_LIMITS.perItem) {
    o.notify('itemFull');
    return false;
  }
  o.act(o.step.forward, o.step.focus);
  return true;
}

/** The toast of each notice (spec 17): its words and the id the E2E finds it by. */
export const noticeToast = (n: SelectionNotice): { title: string; testId: string } =>
  n === 'quoteTooLong' ? { title: t.toast.annotationQuoteTooLong, testId: 'annotation-quote-too-long' } : n === 'noText' ? { title: t.toast.annotationNoText, testId: 'annotation-no-text' } : { title: t.toast.annotationsLimit, testId: 'annotation-notice-limit' };
