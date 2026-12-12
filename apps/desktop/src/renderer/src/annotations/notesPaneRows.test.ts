import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, AnnotationColor, CardRecord, PaneRow, Quad, SourceAnchor } from '@learn/domain';
import { check, highlight, memo, uid } from './testkit';
import { NO_FILTER, cardKey, countText, isFiltered, paneLines, rowIds, rowKey, rowOrigin, rowRecords, rowText, type PaneFilter } from './notesPaneRows';

const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];
const region = (page: number, q: Quad): SourceAnchor => ({ kind: 'pdf', revisionId: REV, precision: 'region', pageIndex: page, quads: [q], coordinateSpace: 'pdf-user-space' }) as SourceAnchor;
const at = (r: AnnotationRecord, page: number, top: number): AnnotationRecord => ({ ...r, anchor: { ...(r.anchor as object), pageIndex: page, quads: [box(10, top - 10, 50, top)] } as SourceAnchor });
const ink = (id: string, page: number, top: number, color: AnnotationColor = 1): AnnotationRecord =>
  ({ ...highlight({ id }), type: 'ink', color, anchor: region(page, box(10, top - 10, 50, top)), body: { size: 2, points: [10, top - 10, 50, top] } }) as AnnotationRecord;
const note = (id: string, page: number, top: number, color: AnnotationColor = 3): AnnotationRecord =>
  ({ ...highlight({ id }), type: 'note', color, anchor: region(page, box(100, top - 20, 120, top)), body: { text: `노트 ${id}` } }) as AnnotationRecord;
const hl = (id: string, page: number, top: number, color: AnnotationColor = 1, comment = ''): AnnotationRecord => at(highlight({ id, color, comment }), page, top);
const underline = (id: string, page: number, top: number, color: AnnotationColor = 2): AnnotationRecord => ({ ...hl(id, page, top, color), type: 'underline' }) as AnnotationRecord;
const keys = (r: readonly AnnotationRecord[], f: PaneFilter = NO_FILTER, cards: readonly CardRecord[] = []) =>
  paneLines(r, f, cards).lines.map((l) => (l.kind === 'head' ? `${l.pageIndex + 1}쪽` : l.kind === 'card' ? cardKey(l.id) : rowKey(l.row)));

describe('paneLines', () => {
  const all = [hl('b', 2, 300), hl('a', 0, 500), note('n', 0, 200), underline('u', 2, 700), ink('i1', 2, 100), ink('i2', 2, 600), hl('c', 0, 100)];
  it('groups by page in page order, each group opens with its head, rows in reading order', () => {
    // page 1: a (500), n (200), c (100); page 3: u (700), the pen row at its topmost stroke (600), b (300)
    expect(keys(all)).toEqual(['1쪽', 'one:a', 'one:n', 'one:c', '3쪽', 'one:u', 'ink:2:1', 'one:b']);
  });
  it('folds a page\'s pen strokes into one row at the place of the topmost, holding every stroke of the page', () => {
    const rows = paneLines(all, NO_FILTER).lines.filter((l) => l.kind === 'row' && l.type === 'ink');
    expect(rows).toHaveLength(1);
    expect(rowRecords(all, (rows[0] as unknown as { row: PaneRow }).row).map((r) => r.id)).toEqual(['i2', 'i1']);
  });
  it('folds a page\'s pen strokes per colour: blue and magenta are two rows, each at its first stroke, and a filter by magenta leaves the magenta row as it was', () => {
    const strokes = [ink('b1', 0, 700, 4), ink('m1', 0, 600, 6), ink('b2', 0, 500, 4), ink('m2', 0, 300, 6), hl('h', 0, 550)];
    expect(keys(strokes)).toEqual(['1쪽', 'ink:0:4', 'ink:0:6', 'one:h']);
    const rows = paneLines(strokes, NO_FILTER).lines.filter((l) => l.kind === 'row');
    expect(rows.map((l) => (l.kind === 'row' ? [l.color, rowIds(l.row)] : null))).toEqual([[4, ['b1', 'b2']], [6, ['m1', 'm2']], [1, ['h']]]);
    const magenta = paneLines(strokes, { kind: 'all', colors: new Set<AnnotationColor>([6]) });
    expect(magenta.lines.map((l) => (l.kind === 'row' ? [rowKey(l.row), rowIds(l.row)] : 'head'))).toEqual(['head', ['ink:0:6', ['m1', 'm2']]]);
    expect(magenta.shown).toBe(2);
    // The same row, the same key, as in the unfiltered list.
    expect(rowKey((rows[1] as { row: PaneRow }).row)).toBe('ink:0:6');
  });
  it('carries the colour and the type of a row (a pen row: the topmost stroke\'s colour)', () => {
    const lines = paneLines([ink('x', 0, 500, 5), ink('y', 0, 100, 2), note('n', 0, 300, 4)], NO_FILTER).lines;
    expect(lines.filter((l) => l.kind === 'row').map((l) => (l.kind === 'row' ? [l.type, l.color] : null))).toEqual([['ink', 5], ['note', 4], ['ink', 2]]);
  });
  it('counts what is shown and what there is: every stroke is one annotation', () => {
    const r = paneLines(all, NO_FILTER);
    expect([r.shown, r.total]).toEqual([7, 7]);
    expect(paneLines(all, { kind: 'highlight', colors: new Set() })).toMatchObject({ shown: 3, total: 7 });
  });
  it('filters by kind, by colour, and by both (a pen row keeps only the strokes that match)', () => {
    expect(keys(all, { kind: 'note', colors: new Set() })).toEqual(['1쪽', 'one:n']);
    expect(keys(all, { kind: 'ink', colors: new Set() })).toEqual(['3쪽', 'ink:2:1']);
    expect(keys(all, { kind: 'all', colors: new Set<AnnotationColor>([2]) })).toEqual(['3쪽', 'one:u']);
    const mixed = [ink('p', 0, 500, 1), ink('q', 0, 400, 6)];
    const only = paneLines(mixed, { kind: 'all', colors: new Set<AnnotationColor>([6]) });
    expect(only.shown).toBe(1);
    expect(rowRecords(mixed, (only.lines[1] as unknown as { row: PaneRow }).row).map((r) => r.id)).toEqual(['q']);
    expect(keys(all, { kind: 'underline', colors: new Set<AnnotationColor>([1]) })).toEqual([]);
  });
  it('a page with nothing left has no head', () => {
    expect(keys(all, { kind: 'underline', colors: new Set() })).toEqual(['3쪽', 'one:u']);
  });
  it('leaves out what is not on a page (a time reader\'s memo is not for this pane)', () => {
    const r = paneLines([memo({ id: 'm' }), hl('a', 0, 100)], NO_FILTER);
    expect([r.shown, r.total]).toEqual([1, 1]);
  });
  it('keeps the order of two marks made at one place by the time made, then the id', () => {
    const a = { ...hl('z', 0, 100), createdAt: '2026-12-01T00:00:02.000Z' };
    const b = { ...hl('y', 0, 100), createdAt: '2026-12-01T00:00:01.000Z' };
    expect(keys([a, b])).toEqual(['1쪽', 'one:y', 'one:z']);
  });
  it('an empty list has no lines', () => {
    expect(paneLines([], NO_FILTER)).toEqual({ lines: [], shown: 0, total: 0, checks: 0 });
  });
});

describe('the count and the filter', () => {
  it('reads "필기 12개" unfiltered and "5개 / 12개" filtered, bound with U+00A0', () => {
    expect(countText(12, 12, false)).toBe('필기 12개');
    expect(countText(5, 12, true)).toBe('5개 / 12개');
    expect(countText(0, 12, true)).toBe('0개 / 12개');
  });
  it('is filtered by a kind or a colour, not by the default', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ kind: 'ink', colors: new Set() })).toBe(true);
    expect(isFiltered({ kind: 'all', colors: new Set<AnnotationColor>([3]) })).toBe(true);
  });
});

describe('rowText', () => {
  it('a highlight or underline is its quote and its note; a note its text; a pen row says how many strokes', () => {
    const h = { ...hl('h', 0, 100, 1, '생각'), anchor: { ...(hl('h', 0, 100).anchor as object), text: { quote: { exact: '인용 글', prefix: '', suffix: '' }, position: { start: 0, end: 3 } } } as SourceAnchor } as AnnotationRecord;
    expect(rowText([h], { kind: 'one', id: 'h' })).toEqual({ quote: '인용 글', note: '생각', strokes: 0 });
    expect(rowText([hl('e', 0, 100)], { kind: 'one', id: 'e' }).note).toBe('');
    expect(rowText([note('n', 0, 100)], { kind: 'one', id: 'n' })).toEqual({ quote: '', note: '노트 n', strokes: 0 });
    expect(rowText([ink('a', 0, 100), ink('b', 0, 200)], { kind: 'ink', pageIndex: 0, ids: ['b', 'a'] })).toEqual({ quote: '', note: '', strokes: 2 });
  });
});
describe('a note saved from a tutor proposal (spec 13.7)', () => {
  const fromTutor = (id: string, page: number): AnnotationRecord =>
    ({ ...note(id, page, 0), originMessageId: '00000000-0000-4000-8000-00000000aaaa', anchor: { kind: 'pdf', revisionId: REV, precision: 'page', pageIndex: page } as SourceAnchor, body: { text: '튜터의 노트', para: { index: 0, from: 0, to: 9, head: 'Cells' } } }) as AnnotationRecord;
  it('stands at the top of its page\'s rows (a page anchor has no place on the page) and its row says where it came from; the others say nothing', () => {
    const records = [hl('a', 0, 800), fromTutor('t', 0), note('n', 0, 200), ink('i', 0, 700)];
    expect(keys(records)).toEqual(['1쪽', 'one:t', 'one:a', 'ink:0:1', 'one:n']);
    expect(rowOrigin(records, { kind: 'one', id: 't' })).toBe('튜터 제안에서 저장한 노트');
    expect(rowOrigin(new Map(records.map((r) => [r.id, r])), { kind: 'one', id: 't' })).toBe('튜터 제안에서 저장한 노트');
    expect(rowOrigin(records, { kind: 'one', id: 'n' })).toBeNull();
    expect(rowOrigin(records, { kind: 'one', id: 'a' })).toBeNull();
    expect(rowOrigin(records, { kind: 'ink', pageIndex: 0, ids: ['i'] })).toBeNull();
  });
});

describe('check questions in the 필기 pane (spec 13.8, plan P-12)', () => {
  const marks = [hl('a', 0, 500), note('n', 2, 300)];
  const k1 = check({ id: 'k1', page: 0 });
  const k2 = check({ id: 'k2', page: 1 });
  const time = check({ id: 'kt', atMs: 5_000 });
  const cards = [k2, time, k1];
  const CHECK: PaneFilter = { kind: 'check', colors: new Set() };
  it('a card stands at the top of its page\'s rows, above a note saved at the page; a page with only a card has its head; a time card is not for this pane', () => {
    const page = ({ ...note('t', 0, 0), anchor: { kind: 'pdf', revisionId: REV, precision: 'page', pageIndex: 0 } as SourceAnchor }) as AnnotationRecord;
    expect(keys([...marks, page], NO_FILTER, cards)).toEqual(['1쪽', 'card:k1', 'one:t', 'one:a', '2쪽', 'card:k2', '3쪽', 'one:n']);
  });
  it('"필기 N개" leaves the cards out; `checks` counts the cards of the pages', () => {
    expect(paneLines(marks, NO_FILTER, cards)).toMatchObject({ shown: 2, total: 2, checks: 2 });
    expect(paneLines([], NO_FILTER, cards)).toMatchObject({ shown: 0, total: 0, checks: 2 });
    expect(paneLines([], NO_FILTER, cards).lines).toHaveLength(4);
  });
  it('the kind 확인 문제 shows the cards alone, by page; a colour left on does not hide them there', () => {
    expect(keys(marks, CHECK, cards)).toEqual(['1쪽', 'card:k1', '2쪽', 'card:k2']);
    expect(keys(marks, { kind: 'check', colors: new Set<AnnotationColor>([1]) }, cards)).toEqual(['1쪽', 'card:k1', '2쪽', 'card:k2']);
    expect(paneLines(marks, CHECK, cards)).toMatchObject({ shown: 0, total: 2, checks: 2 });
    expect(isFiltered(CHECK)).toBe(true);
  });
  it('a colour filter hides the cards, which have no colour (with none on they show: the control); another kind hides them too', () => {
    expect(keys(marks, NO_FILTER, cards)).toContain('card:k1');
    expect(keys(marks, { kind: 'all', colors: new Set<AnnotationColor>([1]) }, cards)).toEqual(['1쪽', 'one:a']);
    expect(keys(marks, { kind: 'note', colors: new Set() }, cards)).toEqual(['3쪽', 'one:n']);
  });
  it('two cards of one page by the time made, then the id', () => {
    const late = check({ id: 'b', page: 0, createdAt: '2026-12-01T00:00:09.000Z' });
    const early = check({ id: 'c', page: 0, createdAt: '2026-12-01T00:00:01.000Z' });
    const twin = check({ id: 'a', page: 0, createdAt: '2026-12-01T00:00:09.000Z' });
    expect(keys([], NO_FILTER, [late, early, twin])).toEqual(['1쪽', 'card:c', 'card:a', 'card:b']);
  });
  it('the count under 확인 문제 reads "확인 문제 N개", bound with U+00A0', () => {
    expect(countText(0, 5, true, 2)).toBe('확인\u00a0문제\u00a02개');
    expect(countText(5, 5, false, null)).toBe('필기\u00a05개');
  });
});
void uid;
