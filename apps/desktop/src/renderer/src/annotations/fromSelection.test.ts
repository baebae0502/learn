import { describe, expect, it, vi } from 'vitest';
import type { PdfSpanAnchor } from '@learn/domain';
import { commitStep, noticeToast, selectionStep } from './fromSelection';
import { ITEM, highlight } from './testkit';

const span = (pageIndex: number, exact: string): { pageIndex: number; anchor: PdfSpanAnchor } => ({
  pageIndex,
  anchor: { ...(highlight({ page: pageIndex }).anchor as PdfSpanAnchor), text: { quote: { exact, prefix: '', suffix: '' }, position: { start: 0, end: exact.length } } },
});
let n = 0;
const base = { itemId: ITEM, color: 3 as const, newId: () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`, now: '2026-12-02T00:00:00.000Z' };

describe('a selection as annotations (N14a)', () => {
  it('makes one annotation per page part, all in one step, the colour and the type of the gesture', () => {
    const r = selectionStep({ ...base, spans: [span(0, 'one'), span(1, 'two')], type: 'underline' });
    expect(r.forward.map((op) => op.kind)).toEqual(['create', 'create']);
    const [a, b] = r.forward;
    expect(a).toMatchObject({ kind: 'create', record: { type: 'underline', color: 3, itemId: ITEM, body: { comment: '' }, version: 0, originMessageId: null, image: null } });
    expect(b).toMatchObject({ record: { anchor: { pageIndex: 1 } } });
    expect(a?.kind === 'create' && b?.kind === 'create' && a.record.id !== b.record.id).toBe(true);
    expect(r.skipped).toBe(0);
  });
  it('goes to the first page\'s annotation when it is undone or redone', () => {
    const r = selectionStep({ ...base, spans: [span(4, 'one'), span(5, 'two')], type: 'highlight' });
    const first = r.forward[0]!;
    expect(r.focus).toEqual({ id: first.kind === 'create' ? first.record.id : '', pageIndex: 4, atMs: null });
  });
  it('makes no annotation of a page part whose quote is over 12,000 characters, and counts it; the other pages go on', () => {
    const r = selectionStep({ ...base, spans: [span(0, 'a'.repeat(12_001)), span(1, 'b'.repeat(12_000))], type: 'highlight' });
    expect(r.forward).toHaveLength(1);
    expect(r.forward[0]).toMatchObject({ record: { anchor: { pageIndex: 1 } } });
    expect(r.skipped).toBe(1);
    expect(r.focus.pageIndex).toBe(1);
  });
  it('makes nothing of nothing', () => {
    const r = selectionStep({ ...base, spans: [span(0, 'a'.repeat(13_000))], type: 'highlight' });
    expect(r.forward).toEqual([]);
    expect(r.skipped).toBe(1);
  });
});

describe('what a step does at the limits (spec 6.1, the 20,000 of an item)', () => {
  const step = (n: number, skipped = 0) => ({ ...selectionStep({ ...base, spans: Array.from({ length: n }, (_, i) => span(i, 'x')), type: 'highlight' }), skipped });
  const run = (held: number, s: ReturnType<typeof step>) => {
    const act = vi.fn();
    const notify = vi.fn();
    return { made: commitStep({ step: s, held, act, notify }), act, notify };
  };
  it('acts on a step that lands exactly on the 20,000th annotation, with no notice', () => {
    const r = run(19_998, step(2));
    expect(r.made).toBe(true);
    expect(r.act).toHaveBeenCalledTimes(1);
    expect(r.notify).not.toHaveBeenCalled();
  });
  it('makes none of a step that would pass 20,000, says the item is full, and answers false so the selection stays', () => {
    const r = run(19_999, step(2));
    expect(r.made).toBe(false);
    expect(r.act).not.toHaveBeenCalled();
    expect(r.notify).toHaveBeenCalledExactlyOnceWith('itemFull');
    const full = run(20_000, step(1));
    expect(full.made).toBe(false);
    expect(full.notify).toHaveBeenCalledWith('itemFull');
  });
  it('says a part was too long and still makes the others; with nothing left it makes nothing', () => {
    const some = run(0, step(1, 1));
    expect(some.made).toBe(true);
    expect(some.notify).toHaveBeenCalledExactlyOnceWith('quoteTooLong');
    const none = run(0, step(0, 1));
    expect(none.made).toBe(false);
    expect(none.act).not.toHaveBeenCalled();
    expect(none.notify).toHaveBeenCalledExactlyOnceWith('quoteTooLong');
  });
  it('says there is no text when the selection held none of a drawn page (an empty selectionSpans), and does not when a part was only too long', () => {
    const empty = run(0, step(0));
    expect(empty.made).toBe(false);
    expect(empty.act).not.toHaveBeenCalled();
    expect(empty.notify).toHaveBeenCalledExactlyOnceWith('noText');
  });
  it('hands the step\'s ops and its focus to act', () => {
    const s = step(2);
    const r = run(5, s);
    expect(r.act).toHaveBeenCalledWith(s.forward, s.focus);
  });
});

describe('the notices\' words (spec 17)', () => {
  it('say what is wrong in the spec\'s own sentences, with the binding spaces', () => {
    expect(noticeToast('itemFull')).toEqual({ title: '이\u00a0자료에는 필기를 더 남길 수 없습니다(2만\u00a0개까지)', testId: 'annotation-notice-limit' });
    expect(noticeToast('quoteTooLong')).toEqual({ title: '한\u00a0쪽에서 12,000자까지 하이라이트할 수 있습니다', testId: 'annotation-quote-too-long' });
    expect(noticeToast('noText')).toEqual({ title: '선택한 곳에 글이 없습니다', testId: 'annotation-no-text' });
  });
});
