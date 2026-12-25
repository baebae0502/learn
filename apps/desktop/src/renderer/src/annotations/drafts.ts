import type { PendingOp } from './saveQueue';

export type DraftEvent = { kind: 'text'; text: string } | { kind: 'close' };

const blank = (text: string): boolean => text.trim() === '';

/**
 * The life of a note's text (spec 6.2, N14): a note that is empty is never saved. The text that first is not blank makes the note (the store sends it 500 ms
 * on); a saved note whose text is emptied keeps its last saved text while the pop-over is open (a note has no empty text) and is deleted when it closes
 * (an undo step like any delete); a draft that is closed blank is gone and nothing is sent. Memos use the same rule.
 */
export function draftStep(d: { id: string; saved: boolean; text: string }, e: DraftEvent): { op: PendingOp['kind'] | null; text: string } {
  if (e.kind === 'text') {
    if (blank(e.text)) return { op: null, text: e.text };
    return { op: d.saved ? 'update' : 'create', text: e.text };
  }
  return { op: d.saved && blank(d.text) ? 'delete' : null, text: d.text };
}
