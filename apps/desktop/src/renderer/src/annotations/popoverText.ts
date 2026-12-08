import type { AnnotationRecord } from '@learn/domain';
import type { AnnotateTabStore } from './annotateTab';
import type { AnnotationsState } from './annotationStore';
import { t } from '../strings';
import { draftStep } from './drafts';

interface Ctx {
  store: Pick<AnnotationsState, 'act'>;
  tab: AnnotateTabStore;
  itemId: string;
  /** The annotation as the pop-over shows it: the store's record, or the tab's draft. */
  rec: AnnotationRecord;
  /** The store has it (a note made from a draft is in the store from its first text on, sent 500 ms after). */
  saved: boolean;
  /** Which opening of the pop-over this is: the text typed in one opening is one undo step. */
  openNo: number;
  text: string;
  /** The stage's polite live region: a note's first save is said once. */
  say?: ((text: string) => void) | null | undefined;
}

/** The body of the annotation with `text` in its note field: a highlight's comment, or a note's text with the rest of its body kept. */
const bodyWith = (rec: AnnotationRecord, text: string): AnnotationRecord['body'] =>
  rec.type === 'highlight' || rec.type === 'underline' ? { comment: text } : rec.type === 'note' ? { ...rec.body, text } : rec.body;

/**
 * Text typed in the note field (spec 6.5): saved 500 ms after the last key and one undo step until the pop-over closes. A highlight or underline keeps its
 * comment as an update at any text. A note follows N14 (`draftStep`): its first text that is not blank makes it (and the draft leaves the tab), later text
 * updates it, and a note emptied while the pop-over is open waits for the close.
 */
export function editText(c: Ctx): void {
  const opts = { when: 'debounce', undo: true, key: `pop:${c.rec.id}:${c.openNo}` } as const;
  if (c.rec.type === 'highlight' || c.rec.type === 'underline') {
    c.store.act(c.itemId, [{ kind: 'update', id: c.rec.id, body: bodyWith(c.rec, c.text) }], opts);
    return;
  }
  if (c.rec.type !== 'note') return;
  const step = draftStep({ id: c.rec.id, saved: c.saved, text: c.text }, { kind: 'text', text: c.text });
  if (step.op === 'create') {
    c.store.act(c.itemId, [{ kind: 'create', record: { ...c.rec, body: bodyWith(c.rec, c.text) } as AnnotationRecord }], opts);
    c.tab.getState().patch({ draft: null });
    c.say?.(t.annotations.said.noteSaved);
  } else if (step.op === 'update') c.store.act(c.itemId, [{ kind: 'update', id: c.rec.id, body: bodyWith(c.rec, c.text) }], opts);
}

/** The pop-over closes (N14): a draft left blank is gone; a saved note left blank is deleted, an undo step of its own. */
export function closeText(c: Ctx): void {
  if (c.rec.type !== 'note') return;
  const step = draftStep({ id: c.rec.id, saved: c.saved, text: c.text }, { kind: 'close' });
  if (step.op === 'delete') c.store.act(c.itemId, [{ kind: 'delete', id: c.rec.id }], { when: 'now', undo: true });
  if (!c.saved && c.tab.getState().draft?.id === c.rec.id) {
    const t = c.tab.getState();
    t.patch({ draft: null, ...(t.selected === c.rec.id ? { selected: null } : {}) });
  }
}
