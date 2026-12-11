import { drawColorNow } from './drawSettings';
import { annotationsStore, hasRoom } from './annotationStore';
import { noticeToast } from './fromSelection';
import { showToast } from '../ui/toasts';
import { openPopover } from './annotateTab';
import { noteDraft } from './notePoint';
import type { ReaderScope } from '../viewers/readerScope';

/**
 * A point note begins (spec 6.2): a draft in the colour in force stands on the point (PDF points of the page), its pop-over opens with the focus in the
 * note field, and the note tool stays on. Nothing is saved until its text is not blank (N14). Returns the draft's id, or null when the item has no room
 * for one more annotation (the limit's toast says so, before any words are typed).
 */
export function startNote(scope: ReaderScope, o: { revisionId: string; pageIndex: number; x: number; y: number }): string | null {
  if (!hasRoom(annotationsStore.getState().items[scope.id])) {
    showToast({ kind: 'info', ...noticeToast('itemFull') });
    return null;
  }
  const record = noteDraft({ itemId: scope.id, revisionId: o.revisionId, pageIndex: o.pageIndex, x: o.x, y: o.y, color: drawColorNow(), id: crypto.randomUUID(), now: new Date().toISOString() });
  scope.annotate.getState().patch({ draft: record });
  openPopover(scope.annotate, record.id, { focusNote: true });
  return record.id;
}
