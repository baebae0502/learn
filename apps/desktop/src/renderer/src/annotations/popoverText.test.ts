import { describe, expect, it, vi } from 'vitest';
import type { AnnotationRecord } from '@learn/domain';
import { createAnnotateTab, openPopover } from './annotateTab';
import { closeText, editText } from './popoverText';
import { ITEM, highlight } from './testkit';

const ID = '00000000-0000-4000-8000-0000000000e1';
const note = (text: string, over: Partial<AnnotationRecord> = {}): AnnotationRecord => ({ ...highlight({ id: ID }), type: 'note', body: { text }, ...over }) as AnnotationRecord;

function rig(record: AnnotationRecord, saved: boolean) {
  const act = vi.fn();
  const tab = createAnnotateTab();
  if (!saved) tab.getState().patch({ draft: record });
  openPopover(tab, record.id, { focusNote: true });
  return { act, tab, store: { act } as never, ctx: { itemId: ITEM, rec: record, saved, openNo: 3 } };
}

describe('the pop-over\'s text (spec 6.5, 6.2, N14)', () => {
  it('a draft that is typed blank makes nothing; its first text makes the note, debounced, as one undo step with the pop-over\'s key, and the draft goes to the store', () => {
    const { act, tab, store, ctx } = rig(note(''), false);
    editText({ ...ctx, store, tab, text: '  ' });
    expect(act).not.toHaveBeenCalled();
    editText({ ...ctx, store, tab, text: '증폭' });
    expect(act).toHaveBeenCalledTimes(1);
    const [item, ops, opts] = act.mock.calls[0]!;
    expect(item).toBe(ITEM);
    expect(ops).toEqual([{ kind: 'create', record: expect.objectContaining({ id: ID, type: 'note', body: { text: '증폭' } }) }]);
    expect(opts).toEqual({ when: 'debounce', undo: true, key: `pop:${ID}:3` });
    expect(tab.getState().draft).toBeNull();
  });
  it('the note\'s first text says so politely, once: a later text and a highlight\'s comment say nothing', () => {
    const say = vi.fn();
    const { tab, store, ctx } = rig(note(''), false);
    editText({ ...ctx, store, tab, text: '  ', say });
    expect(say).not.toHaveBeenCalled();
    editText({ ...ctx, store, tab, text: '증폭', say });
    expect(say).toHaveBeenCalledExactlyOnceWith('노트를 저장했습니다');
    const saved = rig(note('가', { version: 1 }), true);
    editText({ ...saved.ctx, store: saved.store, tab: saved.tab, text: '가나', say });
    const mark = rig(highlight({ id: ID }), true);
    editText({ ...mark.ctx, store: mark.store, tab: mark.tab, text: '메모', say });
    expect(say).toHaveBeenCalledTimes(1);
  });
  it('the draft\'s colour is kept in the note it makes', () => {
    const { act, tab, store, ctx } = rig(note('', { color: 6 }), false);
    editText({ ...ctx, store, tab, text: 'a' });
    expect(act.mock.calls[0]![1][0].record.color).toBe(6);
  });
  it('a saved note takes its text as an update that keeps the rest of its body; a note emptied while open sends nothing', () => {
    const rec = note('가', { version: 2, body: { text: '가', para: { index: 1, from: 0, to: 2, head: 'ab' } } } as never);
    const { act, tab, store, ctx } = rig(rec, true);
    editText({ ...ctx, store, tab, text: '가나' });
    expect(act).toHaveBeenCalledWith(ITEM, [{ kind: 'update', id: ID, body: { text: '가나', para: { index: 1, from: 0, to: 2, head: 'ab' } } }], { when: 'debounce', undo: true, key: `pop:${ID}:3` });
    act.mockClear();
    editText({ ...ctx, store, tab, text: '' });
    expect(act).not.toHaveBeenCalled();
  });
  it('a note saved from a tutor proposal (a page anchor, its paragraph in its body) keeps its paragraph when its text is edited (spec 13.7)', () => {
    const para = { index: 0, from: 0, to: 120, head: 'Cells sense thei' };
    const rec = note('튜터의 노트', { version: 1, originMessageId: '00000000-0000-4000-8000-0000000000f1', anchor: { kind: 'pdf', revisionId: '00000000-0000-4000-8000-0000000000f2', precision: 'page', pageIndex: 0 }, body: { text: '튜터의 노트', para } } as never);
    const { act, tab, store, ctx } = rig(rec, true);
    editText({ ...ctx, store, tab, text: '내가 고친 노트' });
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'update', id: ID, body: { text: '내가 고친 노트', para } }], { when: 'debounce', undo: true, key: `pop:${ID}:3` });
  });
  it('a highlight\'s comment is an update at any text, empty too', () => {
    const rec = highlight({ id: ID, comment: 'x', version: 1 });
    const { act, tab, store, ctx } = rig(rec, true);
    editText({ ...ctx, store, tab, text: '' });
    expect(act).toHaveBeenCalledWith(ITEM, [{ kind: 'update', id: ID, body: { comment: '' } }], { when: 'debounce', undo: true, key: `pop:${ID}:3` });
  });
  it('closing a draft that is blank drops it and lets go of its selection; nothing is sent', () => {
    const { act, tab, store, ctx } = rig(note(''), false);
    closeText({ ...ctx, store, tab, text: '' });
    expect(act).not.toHaveBeenCalled();
    expect(tab.getState()).toMatchObject({ draft: null, selected: null });
  });
  it('closing a saved note whose text was emptied deletes it, at once, as a step of its own; with text it leaves it', () => {
    const { act, tab, store, ctx } = rig(note('가', { version: 2 }), true);
    closeText({ ...ctx, store, tab, text: '' });
    expect(act).toHaveBeenCalledWith(ITEM, [{ kind: 'delete', id: ID }], { when: 'now', undo: true });
    act.mockClear();
    closeText({ ...ctx, store, tab, text: '가' });
    expect(act).not.toHaveBeenCalled();
  });
  it('closing a highlight with its comment emptied deletes nothing', () => {
    const { act, tab, store, ctx } = rig(highlight({ id: ID, comment: 'x', version: 1 }), true);
    closeText({ ...ctx, store, tab, text: '' });
    expect(act).not.toHaveBeenCalled();
  });
});
