import { drawColorNow } from './drawSettings';
import { openPopover } from './annotateTab';
import { noteDraft } from './notePoint';
import type { ReaderScope } from '../viewers/readerScope';

/**
 * A point note begins (spec 6.2): a draft in the colour in force stands on the point (PDF points of the page), its pop-over opens with the focus in the
 * note field, and the note tool stays on. Nothing is saved until its text is not blank (N14). Returns the draft's id.
 */
export function startNote(scope: ReaderScope, o: { revisionId: string; pageIndex: number; x: number; y: number }): string {
  const record = noteDraft({ itemId: scope.id, revisionId: o.revisionId, pageIndex: o.pageIndex, x: o.x, y: o.y, color: drawColorNow(), id: crypto.randomUUID(), now: new Date().toISOString() });
  scope.annotate.getState().patch({ draft: record });
  openPopover(scope.annotate, record.id, { focusNote: true });
  return record.id;
}
