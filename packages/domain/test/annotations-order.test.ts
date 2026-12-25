import { describe, expect, it } from 'vitest';
import { compareReading, paneGroups, readingPlace, sortReading } from '../src/annotations-order';
import type { AnnotationRecord } from '../src/annotations';
import type { Quad, SourceAnchor } from '../src/anchors';

const rev = '11111111-1111-4111-8111-111111111111';
/** A box as the quad of the anchor: upper left, upper right, lower left, lower right; y grows upward. */
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];
const pdf = (pageIndex: number, quad: Quad, more: Quad[] = []): SourceAnchor =>
  ({ kind: 'pdf', revisionId: rev, precision: 'region', pageIndex, quads: [quad, ...more], coordinateSpace: 'pdf-user-space' });
const at = (ms: number): SourceAnchor => ({ kind: 'video', revisionId: rev, startMs: ms, endMs: ms });

let n = 0;
function rec(type: AnnotationRecord['type'], anchor: SourceAnchor, o: { id?: string; createdAt?: string } = {}): AnnotationRecord {
  const id = o.id ?? `r${String(n++).padStart(3, '0')}`;
  // A stroke's points lie in its anchor's box, so its place by points is its place by anchor.
  const q = anchor.kind === 'pdf' && anchor.precision !== 'page' ? anchor.quads[0] : undefined;
  const body = type === 'ink' ? { size: 2, points: q ? [q[0], q[1], q[6], q[7]] : [0, 0, 1, 1] } : type === 'highlight' || type === 'underline' ? { comment: '' } : type === 'frame' ? { text: '', strokes: [] } : { text: 'x' };
  return { id, itemId: 'i', type, color: 1, anchorId: `a-${id}`, anchor, body, version: 1, createdAt: o.createdAt ?? '2026-11-27T00:00:00.000Z', updatedAt: '', originMessageId: null, image: null } as AnnotationRecord;
}

describe('readingPlace', () => {
  it('a PDF place is the first quad: its upper edge (the larger y) and its left x', () => {
    expect(readingPlace(pdf(4, box(30, 100, 90, 120)))).toEqual({ pageIndex: 4, atMs: null, top: 120, left: 30 });
  });
  it('is the same for a quad written in a turned order, because it reads the extremes', () => {
    const turned: Quad = [90, 100, 30, 100, 90, 120, 30, 120];
    expect(readingPlace(pdf(0, turned))).toEqual({ pageIndex: 0, atMs: null, top: 120, left: 30 });
  });
  it('only the first quad counts', () => {
    expect(readingPlace(pdf(0, box(30, 100, 90, 120), [box(5, 500, 9, 520)]))).toMatchObject({ top: 120, left: 30 });
  });
  it('a pen stroke is placed by the top left of the box of its points, not by its anchor (a long stroke is anchored on its whole page)', () => {
    const whole = pdf(0, box(0, 0, 600, 800));
    const long = rec('ink', whole);
    long.body = { size: 2, points: [120, 300, 200.5, 410, 150, 350] } as never;
    expect(readingPlace(long.anchor, long.body)).toEqual({ pageIndex: 0, atMs: null, top: 410, left: 120 });
    // The same stroke saved whole in its own box is placed the same.
    const short = rec('ink', pdf(0, box(119, 299, 201, 411)));
    short.body = long.body;
    expect(readingPlace(short.anchor, short.body)).toEqual(readingPlace(long.anchor, long.body));
    // An ink body with no points left (not valid, but never a crash) falls back to the anchor.
    expect(readingPlace(whole, { size: 2, points: [] })).toMatchObject({ top: 800, left: 0 });
  });
  it('the other kinds read their anchor whatever the body holds', () => {
    const a = pdf(1, box(30, 100, 90, 120));
    expect(readingPlace(a, { comment: 'x' })).toEqual(readingPlace(a));
    expect(readingPlace(a, { text: 'x' })).toEqual(readingPlace(a));
    expect(readingPlace(a, { size: 2 })).toEqual(readingPlace(a));
  });
  it('a long stroke sorts among its page by where it is: below a highlight above it, above one below it', () => {
    const above = rec('highlight', pdf(0, box(10, 600, 90, 620)), { id: 'a' });
    const below = rec('highlight', pdf(0, box(10, 100, 90, 120)), { id: 'b' });
    const long = rec('ink', pdf(0, box(0, 0, 600, 800)), { id: 'l' });
    long.body = { size: 2, points: [50, 400, 80, 380] } as never;
    expect([below, long, above].sort(compareReading).map((r) => r.id)).toEqual(['a', 'l', 'b']);
  });
  it('a page anchor is the top of its page', () => {
    expect(readingPlace({ kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 2 })).toEqual({ pageIndex: 2, atMs: null, top: Number.POSITIVE_INFINITY, left: 0 });
  });
  it('time is its start', () => {
    expect(readingPlace(at(1500))).toEqual({ pageIndex: null, atMs: 1500, top: 0, left: 0 });
    expect(readingPlace({ kind: 'audio', revisionId: rev, startMs: 900, endMs: 900 })).toMatchObject({ pageIndex: null, atMs: 900 });
  });
});

describe('sortReading (final review M2: each place read once)', () => {
  it('gives the order compareReading gives, in a new array, for marks, notes, long strokes, page anchors and times', () => {
    const rs = [
      rec('note', pdf(1, box(10, 700, 20, 710)), { id: 'p1' }),
      rec('ink', pdf(0, box(10, 100, 20, 110)), { id: 'ink-low' }),
      rec('note', { kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 0 }, { id: 'page' }),
      rec('highlight', pdf(0, box(50, 600, 290, 612)), { id: 'mid' }),
      rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'same-b', createdAt: '2026-11-27T00:00:02.000Z' }),
      rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'same-a', createdAt: '2026-11-27T00:00:02.000Z' }),
      rec('memo', at(1000), { id: 't1' }),
    ];
    const input = [...rs];
    const out = sortReading(rs);
    expect(out.map((r) => r.id)).toEqual([...rs].sort(compareReading).map((r) => r.id));
    expect(out.map((r) => r.id)).toEqual(['page', 'mid', 'ink-low', 'same-a', 'same-b', 'p1', 't1']);
    expect(rs).toEqual(input);
  });
});

describe('compareReading', () => {
  const sorted = (rs: AnnotationRecord[]) => [...rs].sort(compareReading).map((r) => r.id);
  it('page, then the higher edge first, then the left, then created, then id', () => {
    const rs = [
      rec('note', pdf(1, box(10, 700, 20, 710)), { id: 'p1-low' }),
      rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'p0-low' }),
      rec('note', pdf(0, box(10, 500, 20, 510)), { id: 'p0-high-b' }),
      rec('note', pdf(0, box(5, 500, 15, 510)), { id: 'p0-high-a' }),
    ];
    expect(sorted(rs)).toEqual(['p0-high-a', 'p0-high-b', 'p0-low', 'p1-low']);
  });
  it('two columns read as the page does: by height, the left column first at the same height', () => {
    const rs = [
      rec('highlight', pdf(0, box(320, 700, 560, 712)), { id: 'right-1' }),
      rec('highlight', pdf(0, box(50, 700, 290, 712)), { id: 'left-1' }),
      rec('highlight', pdf(0, box(50, 600, 290, 612)), { id: 'left-2' }),
      rec('highlight', pdf(0, box(320, 600, 560, 612)), { id: 'right-2' }),
    ];
    expect(sorted(rs)).toEqual(['left-1', 'right-1', 'left-2', 'right-2']);
  });
  it('the same place falls to the time made, then the id', () => {
    const a = rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'b', createdAt: '2026-11-27T00:00:01.000Z' });
    const b = rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'a', createdAt: '2026-11-27T00:00:02.000Z' });
    const c = rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'c', createdAt: '2026-11-27T00:00:02.000Z' });
    expect(sorted([c, b, a])).toEqual(['b', 'a', 'c']);
  });
  it('a page anchor comes before everything else on its page, and two of them tie on the left and fall to created', () => {
    const rs = [rec('note', pdf(0, box(10, 700, 20, 710)), { id: 'dot' }), rec('note', { kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 0 }, { id: 'page' })];
    expect(sorted(rs)).toEqual(['page', 'dot']);
    const two = [rec('note', { kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 0 }, { id: 'p2', createdAt: 'b' }), rec('note', { kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 0 }, { id: 'p1', createdAt: 'a' })];
    expect(sorted(two)).toEqual(['p1', 'p2']);
  });
  it('time reads by its start, then the time made', () => {
    const rs = [rec('memo', at(9000), { id: 'late' }), rec('memo', at(1000), { id: 'early-2', createdAt: 'b' }), rec('memo', at(1000), { id: 'early-1', createdAt: 'a' })];
    expect(sorted(rs)).toEqual(['early-1', 'early-2', 'late']);
  });
  it('a page that is rotated reads in the unrotated space: the quad decides, not the screen', () => {
    // a 90-degree turned page: the same unrotated y still decides the order
    const rs = [rec('highlight', pdf(0, box(10, 100, 40, 110)), { id: 'low' }), rec('highlight', pdf(0, box(10, 300, 40, 310)), { id: 'high' })];
    expect(sorted(rs)).toEqual(['high', 'low']);
  });
});

describe('paneGroups', () => {
  it('one group per page, in page order; the page notes and highlights in reading order', () => {
    const rs = [
      rec('highlight', pdf(2, box(10, 100, 20, 110)), { id: 'h2' }),
      rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'n0-low' }),
      rec('note', pdf(0, box(10, 400, 20, 410)), { id: 'n0-high' }),
    ];
    expect(paneGroups(rs)).toEqual([
      { pageIndex: 0, rows: [{ kind: 'one', id: 'n0-high' }, { kind: 'one', id: 'n0-low' }] },
      { pageIndex: 2, rows: [{ kind: 'one', id: 'h2' }] },
    ]);
  });
  it('the pen strokes of a page fold into one row at the place of the topmost stroke (N9b)', () => {
    const rs = [
      rec('ink', pdf(0, box(10, 100, 20, 110)), { id: 'ink-low' }),
      rec('note', pdf(0, box(10, 500, 20, 510)), { id: 'note-top' }),
      rec('ink', pdf(0, box(10, 400, 20, 410)), { id: 'ink-mid' }),
      rec('highlight', pdf(0, box(10, 300, 20, 310)), { id: 'hl' }),
      rec('ink', pdf(0, box(10, 450, 20, 460)), { id: 'ink-top' }),
      rec('ink', pdf(1, box(10, 100, 20, 110)), { id: 'other-page-ink' }),
    ];
    expect(paneGroups(rs)).toEqual([
      { pageIndex: 0, rows: [{ kind: 'one', id: 'note-top' }, { kind: 'ink', pageIndex: 0, ids: ['ink-top', 'ink-mid', 'ink-low'] }, { kind: 'one', id: 'hl' }] },
      { pageIndex: 1, rows: [{ kind: 'ink', pageIndex: 1, ids: ['other-page-ink'] }] },
    ]);
  });
  it('a row of strokes above everything on the page comes first', () => {
    const rs = [rec('note', pdf(0, box(10, 100, 20, 110)), { id: 'n' }), rec('ink', pdf(0, box(10, 600, 20, 610)), { id: 'i' })];
    expect(paneGroups(rs)[0]!.rows).toEqual([{ kind: 'ink', pageIndex: 0, ids: ['i'] }, { kind: 'one', id: 'n' }]);
  });
  it('time is one group with no page, by time then made', () => {
    const rs = [rec('frame', { ...at(7000), frame: { atMs: 7000, width: 10, height: 10 } } as SourceAnchor, { id: 'f' }), rec('memo', at(2000), { id: 'm' })];
    expect(paneGroups(rs)).toEqual([{ pageIndex: null, rows: [{ kind: 'one', id: 'm' }, { kind: 'one', id: 'f' }] }]);
  });
  it('a mixed list puts the pages first and the time group last', () => {
    const rs = [rec('memo', at(1), { id: 'm' }), rec('note', pdf(0, box(1, 1, 2, 2)), { id: 'n' })];
    expect(paneGroups(rs).map((g) => g.pageIndex)).toEqual([0, null]);
  });
  it('nothing is no groups', () => {
    expect(paneGroups([])).toEqual([]);
  });
});

describe('compareReading: two inks with the same points (T15 review minor 4)', () => {
  const q = box(10, 10, 50, 50);
  it('tie on place, then the time made, then the id: the order never depends on the input order', () => {
    const early = rec('ink', pdf(1, q), { id: 'zzz', createdAt: '2026-11-27T00:00:00.000Z' });
    const late = rec('ink', pdf(1, q), { id: 'aaa', createdAt: '2026-11-27T00:00:01.000Z' });
    expect(compareReading(early, late)).toBeLessThan(0); // the time made decides before the id
    expect(compareReading(late, early)).toBeGreaterThan(0);
    const a = rec('ink', pdf(1, q), { id: 'a1' });
    const b = rec('ink', pdf(1, q), { id: 'b1' }); // the same time made: the id decides
    expect([b, a].sort(compareReading).map((r) => r.id)).toEqual(['a1', 'b1']);
    expect([a, b].sort(compareReading).map((r) => r.id)).toEqual(['a1', 'b1']);
  });
});
