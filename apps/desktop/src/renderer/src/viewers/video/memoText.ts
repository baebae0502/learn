import type { AnnotationColor, AnnotationRecord, FrameStroke } from '@learn/domain';
import type { StoreApi } from 'zustand/vanilla';
import type { AnnotationsState } from '../../annotations/annotationStore';
import { draftStep } from '../../annotations/drafts';
import { patchMemos, type VideoStore } from './videoStore';

type Acts = Pick<AnnotationsState, 'act'>;

/** The memo as it is made (spec 9.3): one instant of this revision of the video or the audio, version 0 until it is sent. */
export function memoRecord(o: { id: string; itemId: string; revisionId: string; media: 'video' | 'audio'; atMs: number; color: AnnotationColor; text: string; now: string }): AnnotationRecord {
  return {
    id: o.id, itemId: o.itemId, type: 'memo', color: o.color, anchorId: '', version: 0, createdAt: o.now, updatedAt: o.now, originMessageId: null, image: null,
    anchor: { kind: o.media, revisionId: o.revisionId, startMs: o.atMs, endMs: o.atMs },
    body: { text: o.text },
  } as AnnotationRecord;
}

export interface FieldContext {
  acts: Acts;
  video: StoreApi<VideoStore>;
  itemId: string;
  id: string;
  /** The memo is in the annotation store (a draft's first text puts it there). */
  saved: boolean;
  /** The draft the field began as, while it is one: its time and colour make the record. */
  draft: { atMs: number; color: AnnotationColor } | null;
  /** Which opening of the field this is: the text typed in one opening is one undo step. */
  openNo: number;
  text: string;
  now: string;
}

/**
 * Text typed in a memo's field (spec 9.3, N14): the first text that is not blank makes the memo (sent 500 ms on) and the draft becomes an ordinary memo in the
 * same field; later text updates it; a saved memo whose text is emptied keeps its last saved text until the field closes. One undo step until it does.
 */
export function typeMemo(c: FieldContext): void {
  const step = draftStep({ id: c.id, saved: c.saved, text: c.text }, { kind: 'text', text: c.text });
  const opts = { when: 'debounce', undo: true, key: `memo:${c.id}:${c.openNo}` } as const;
  const rev = c.video.getState().revisionId;
  if (step.op === 'create' && c.draft && rev) {
    c.acts.act(c.itemId, [{ kind: 'create', record: memoRecord({ id: c.id, itemId: c.itemId, revisionId: rev, media: c.video.getState().media, atMs: c.draft.atMs, color: c.draft.color, text: c.text, now: c.now }) }], opts);
    patchMemos(c.video, { draft: null, editing: c.id });
  } else if (step.op === 'update') c.acts.act(c.itemId, [{ kind: 'update', id: c.id, body: { text: c.text } }], opts);
}

/** The field closes (N14): a draft left blank is gone; a saved memo left blank is deleted, an undo step of its own. */
export function closeMemo(c: Omit<FieldContext, 'now' | 'draft'> & { draft: boolean }): void {
  const step = draftStep({ id: c.id, saved: c.saved, text: c.text }, { kind: 'close' });
  if (step.op === 'delete') c.acts.act(c.itemId, [{ kind: 'delete', id: c.id }], { when: 'now', undo: true });
  const memos = c.video.getState().memos;
  patchMemos(c.video, { ...(memos.draft?.id === c.id ? { draft: null } : {}), ...(memos.editing === c.id ? { editing: null } : {}) });
}

/** esc on a memo that was being changed: its text goes back to what it was before the field opened, as part of the same undo step. */
export function revertMemo(c: Pick<FieldContext, 'acts' | 'itemId' | 'id' | 'openNo'> & { original: string }): void {
  c.acts.act(c.itemId, [{ kind: 'update', id: c.id, body: { text: c.original } }], { when: 'now', undo: true, key: `memo:${c.id}:${c.openNo}` });
}

/**
 * Words typed on a card (spec 10.5): the card's body is whole (words and strokes), so every update carries the strokes the card has now; the same 500 ms and one
 * undo step as a memo's. A card has its picture, so words emptied are no reason to delete it.
 */
export function typeCard(c: Pick<FieldContext, 'acts' | 'itemId' | 'id' | 'openNo' | 'text'> & { strokes: readonly FrameStroke[] }): void {
  c.acts.act(c.itemId, [{ kind: 'update', id: c.id, body: { text: c.text, strokes: [...c.strokes] } }], { when: 'debounce', undo: true, key: `memo:${c.id}:${c.openNo}` });
}

/** esc on a card's words: they go back to what they were before the field opened, in the same undo step. */
export function revertCard(c: Pick<FieldContext, 'acts' | 'itemId' | 'id' | 'openNo'> & { original: string; strokes: readonly FrameStroke[] }): void {
  c.acts.act(c.itemId, [{ kind: 'update', id: c.id, body: { text: c.original, strokes: [...c.strokes] } }], { when: 'now', undo: true, key: `memo:${c.id}:${c.openNo}` });
}

/** The card's field closes: nothing is deleted, only the editing ends. */
export function closeCard(c: { video: StoreApi<VideoStore>; id: string }): void {
  if (c.video.getState().memos.editing === c.id) patchMemos(c.video, { editing: null });
}
