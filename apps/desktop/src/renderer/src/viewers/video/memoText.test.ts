import { describe, expect, it, vi } from 'vitest';
import { createVideoStore, patchMemos } from './videoStore';
import { closeMemo, memoRecord, revertMemo, typeMemo } from './memoText';
import type { PendingOp } from '../../annotations/saveQueue';

const setup = (saved = false) => {
  const acts: Array<{ ops: PendingOp[]; opts: unknown }> = [];
  const video = createVideoStore();
  video.getState().patch({ revisionId: 'rev', media: 'audio' });
  patchMemos(video, { draft: { id: 'm1', atMs: 4_200, color: 3 } });
  const base = { acts: { act: vi.fn((_i: string, ops: PendingOp[], opts: unknown) => void acts.push({ ops, opts })) }, video, itemId: 'it', id: 'm1', openNo: 7, now: '2026-12-08T00:00:00Z' };
  return { acts, video, base, saved };
};

describe('a memo\'s field (spec 9.3, N14: the draft rule of the notes)', () => {
  it('sends nothing while the text is blank, creates once it is not (500 ms on, one undo key) and the draft becomes the memo being edited', () => {
    const { acts, video, base } = setup();
    typeMemo({ ...base, saved: false, draft: { atMs: 4_200, color: 3 }, text: '   ' });
    expect(acts).toEqual([]);
    typeMemo({ ...base, saved: false, draft: { atMs: 4_200, color: 3 }, text: 'ㅎ' });
    expect(acts).toHaveLength(1);
    expect(acts[0]!.opts).toEqual({ when: 'debounce', undo: true, key: 'memo:m1:7' });
    expect(acts[0]!.ops[0]).toMatchObject({ kind: 'create', record: { id: 'm1', type: 'memo', color: 3, body: { text: 'ㅎ' }, anchor: { kind: 'audio', revisionId: 'rev', startMs: 4_200, endMs: 4_200 } } });
    expect(video.getState().memos).toEqual({ draft: null, editing: 'm1', flash: null });
  });
  it('updates a saved memo with later text, and keeps the last saved text when it is emptied', () => {
    const { acts, base } = setup();
    typeMemo({ ...base, saved: true, draft: null, text: '한글 메모' });
    typeMemo({ ...base, saved: true, draft: null, text: '' });
    expect(acts).toHaveLength(1);
    expect(acts[0]!.ops).toEqual([{ kind: 'update', id: 'm1', body: { text: '한글 메모' } }]);
  });
  it('a draft closed blank is gone and nothing is sent; a saved memo closed blank is deleted in a step of its own', () => {
    const a = setup();
    closeMemo({ ...a.base, saved: false, draft: true, text: '' });
    expect(a.acts).toEqual([]);
    expect(a.video.getState().memos.draft).toBeNull();
    const b = setup();
    patchMemos(b.video, { draft: null, editing: 'm1' });
    closeMemo({ ...b.base, saved: true, draft: false, text: '  ' });
    expect(b.acts).toEqual([{ ops: [{ kind: 'delete', id: 'm1' }], opts: { when: 'now', undo: true } }]);
    expect(b.video.getState().memos.editing).toBeNull();
    const c = setup();
    patchMemos(c.video, { draft: null, editing: 'm1' });
    closeMemo({ ...c.base, saved: true, draft: false, text: 'kept' });
    expect(c.acts).toEqual([]);
    expect(c.video.getState().memos.editing).toBeNull();
  });
  it('esc puts the text back in the same undo step', () => {
    const { acts, base } = setup();
    revertMemo({ acts: base.acts, itemId: 'it', id: 'm1', openNo: 7, original: 'before' });
    expect(acts[0]).toEqual({ ops: [{ kind: 'update', id: 'm1', body: { text: 'before' } }], opts: { when: 'now', undo: true, key: 'memo:m1:7' } });
  });
  it('makes a record on one instant of the video or the audio', () => {
    expect(memoRecord({ id: 'x', itemId: 'i', revisionId: 'r', media: 'video', atMs: 9, color: 1, text: 't', now: 'n' })).toMatchObject({ type: 'memo', anchor: { kind: 'video', startMs: 9, endMs: 9 }, version: 0 });
  });
});
