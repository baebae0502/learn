import { describe, expect, it } from 'vitest';
import type { PdfSpanAnchor } from '@learn/domain';
import { selectionStep } from './fromSelection';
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
