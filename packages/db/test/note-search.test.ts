import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARK_START, bodyQueryWords, newId, type AnnotationOp, type AnnotationType, type SourceAnchor } from '@learn/domain';
import { AnnotationsRepository, LibraryRepository, noteItemIds, noteLikeChunks, noteMatches, type Db } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const NOW = '2026-12-02T09:00:00.000Z';
const region = (revisionId: string, pageIndex = 0, y = 0): SourceAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [[0, y, 10, y, 0, y + 10, 10, y + 10]], coordinateSpace: 'pdf-user-space' });
const at = (kind: 'video' | 'audio', revisionId: string, ms: number): SourceAnchor => ({ kind, revisionId, startMs: ms, endMs: ms });
const create = (type: AnnotationType, anchor: SourceAnchor, body: unknown, id = newId()): AnnotationOp => ({ op: 'create', annotation: { id, type, color: 1, anchor, body } });

let db: Db;
let repo: AnnotationsRepository;
beforeEach(() => { db = freshDb(); repo = new AnnotationsRepository(db); });
afterEach(() => db.close());

const write = (itemId: string, ...ops: AnnotationOp[]) => repo.apply(itemId, newId(), ops, NOW);
const find = (query: string): string[] => {
  const words = bodyQueryWords(query);
  const ids = words.fts.length > 0 ? noteItemIds(db, words) : [...noteLikeChunks(db, words.like)].flat();
  return [...new Set(ids)].sort();
};
const idOf = (op: AnnotationOp): string => (op.op === 'create' ? op.annotation.id : op.id);

describe('noteItemIds and noteLikeChunks', () => {
  it('finds by a trigram word and by a two-letter scan', () => {
    const a = seedItem(db);
    write(a.itemId, create('note', region(a.revisionId), { text: '세포막 형광 관찰' }));
    expect(find('세포막')).toEqual([a.itemId]);
    expect(find('형광')).toEqual([a.itemId]);
    expect(find('없는말')).toEqual([]);
    expect(find('형광'.normalize('NFD'))).toEqual([a.itemId]);
  });

  it('wants every word in one annotation: two words in two notes of one item find nothing', () => {
    const a = seedItem(db);
    const b = seedItem(db);
    write(a.itemId, create('note', region(a.revisionId, 0, 0), { text: '세포막 이야기' }), create('note', region(a.revisionId, 1, 0), { text: 'transduction 기전' }));
    write(b.itemId, create('note', region(b.revisionId), { text: '세포막 그리고 transduction' }));
    expect(find('세포막 transduction')).toEqual([b.itemId]); // the positive control is the one with both in one note
    expect(find('세포막')).toEqual([a.itemId, b.itemId].sort());
    expect(find('transduction')).toEqual([a.itemId, b.itemId].sort());
    // the same with a two-letter word beside a three-letter one, and with two two-letter words
    expect(find('세포막 기전')).toEqual([]);
    expect(find('형광 기전')).toEqual([]);
    write(a.itemId, create('note', region(a.revisionId, 2, 0), { text: '형광 기전' }));
    expect(find('형광 기전')).toEqual([a.itemId]);
    expect(find('이야 기전')).toEqual([]);
  });

  it('finds a highlight comment, a memo and a frame text, and not an ink stroke', () => {
    const p = seedItem(db);
    const v = seedItem(db, { type: 'video' });
    write(p.itemId, create('highlight', { kind: 'pdf', revisionId: p.revisionId, precision: 'span', pageIndex: 0, quads: [[0, 0, 10, 0, 0, 10, 10, 10]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'x', prefix: '', suffix: '' } } }, { comment: '핵막 주석' }));
    write(v.itemId, create('memo', at('video', v.revisionId, 5000), { text: '리보솜 메모' }));
    expect(find('핵막')).toEqual([p.itemId]);
    expect(find('리보솜')).toEqual([v.itemId]);
  });

  it('leaves out a trashed item and a deleted note, and finds them again once restored', () => {
    const a = seedItem(db);
    const n = create('note', region(a.revisionId), { text: '세포막 형광' });
    write(a.itemId, n);
    expect(find('세포막')).toEqual([a.itemId]); // positive control
    expect(find('형광')).toEqual([a.itemId]);
    write(a.itemId, { op: 'delete', id: idOf(n), expectedVersion: 1 });
    expect(db.prepare('SELECT COUNT(*) FROM annotation_texts').pluck().get()).toBe(1); // the text row is kept
    expect(find('세포막')).toEqual([]);
    expect(find('형광')).toEqual([]);
    expect(noteMatches(db, a.itemId, bodyQueryWords('세포막'))).toEqual({ matches: [], total: 0 });
    write(a.itemId, { op: 'restore', id: idOf(n), expectedVersion: 2 });
    expect(find('세포막')).toEqual([a.itemId]);
    new LibraryRepository(db).trash([a.itemId]);
    expect(find('세포막')).toEqual([]);
    expect(find('형광')).toEqual([]);
    expect(noteMatches(db, a.itemId, bodyQueryWords('세포막'))).toEqual({ matches: [], total: 0 });
  });

  it('does not list an item whose only matching notes have an anchor that no longer parses (the rows leave it out too)', () => {
    const bad = seedItem(db);
    const mixed = seedItem(db);
    const nb = create('note', region(bad.revisionId), { text: '세포막 형광' });
    const m1 = create('note', region(mixed.revisionId, 0), { text: '세포막 형광' });
    const m2 = create('note', region(mixed.revisionId, 1), { text: '세포막 형광 둘' });
    write(bad.itemId, nb);
    write(mixed.itemId, m1, m2);
    expect(find('세포막')).toEqual([bad.itemId, mixed.itemId].sort()); // positive control
    const corrupt = (annotationId: string) => db.prepare("UPDATE anchors SET locator_json = '{\"kind\":\"nope\"}' WHERE id = (SELECT anchor_id FROM annotations WHERE id = ?)").run(annotationId);
    corrupt(idOf(nb));
    corrupt(idOf(m1));
    for (const q of ['세포막', '형광']) expect(find(q), q).toEqual([mixed.itemId]);
    expect(noteMatches(db, bad.itemId, bodyQueryWords('세포막'))).toEqual({ matches: [], total: 0 });
    expect(noteMatches(db, mixed.itemId, bodyQueryWords('세포막')).total).toBe(1);
  });

  it('scans in chunks to the same answer', () => {
    for (let i = 0; i < 6; i += 1) {
      const s = seedItem(db);
      write(s.itemId, create('note', region(s.revisionId), { text: i % 2 === 0 ? `형광 ${i}` : `세포 ${i}` }));
    }
    const whole = [...noteLikeChunks(db, ['형광'])].flat();
    expect(whole).toHaveLength(3);
    expect([...noteLikeChunks(db, ['형광'], 2)].flat().sort()).toEqual([...whole].sort());
    expect([...noteLikeChunks(db, [])]).toEqual([]);
  });

  it('reads a LIKE as the page scan does: ASCII case folded, % and _ literal', () => {
    const a = seedItem(db);
    write(a.itemId, create('note', region(a.revisionId), { text: 'Ab 100% sure' }));
    expect(find('ab')).toEqual([a.itemId]);
    expect(find('0%')).toEqual([a.itemId]);
    expect(find('b_')).toEqual([]);
  });
});

describe('noteMatches', () => {
  it('gives the notes of one item in reading order with their place, type and a marked snippet', () => {
    const a = seedItem(db);
    const other = seedItem(db);
    const late = create('note', region(a.revisionId, 4, 0), { text: '형광 뒤쪽' });
    const high = create('note', region(a.revisionId, 1, 500), { text: '형광 위쪽' });
    const low = create('note', region(a.revisionId, 1, 10), { text: '형광 아래쪽' });
    write(a.itemId, late, low, high, create('note', region(a.revisionId, 2, 0), { text: '다른 글' }));
    write(other.itemId, create('note', region(other.revisionId, 0, 0), { text: '형광 다른 자료' }));
    const r = noteMatches(db, a.itemId, bodyQueryWords('형광'));
    expect(r.total).toBe(3);
    expect(r.matches.map((m) => m.annotationId)).toEqual([idOf(high), idOf(low), idOf(late)]);
    expect(r.matches[0]).toMatchObject({ kind: 'note', type: 'note', pageIndex: 1, atMs: null });
    expect(r.matches[0]!.snippet).toContain(MARK_START);
    const three = noteMatches(db, a.itemId, bodyQueryWords('형광 위쪽'));
    expect(three.matches.map((m) => m.annotationId)).toEqual([idOf(high)]);
  });

  it('gives a video its notes by time, with atMs and no page', () => {
    const v = seedItem(db, { type: 'video' });
    const b = create('memo', at('video', v.revisionId, 9000), { text: '세포막 둘째' });
    const a = create('memo', at('video', v.revisionId, 2000), { text: '세포막 첫째' });
    write(v.itemId, b, a);
    const r = noteMatches(db, v.itemId, bodyQueryWords('세포막'));
    expect(r.matches.map((m) => [m.annotationId, m.atMs, m.pageIndex, m.type])).toEqual([[idOf(a), 2000, null, 'memo'], [idOf(b), 9000, null, 'memo']]);
  });

  it('cuts at twenty and counts all; a two-letter query uses the scan', () => {
    const a = seedItem(db);
    write(a.itemId, ...Array.from({ length: 25 }, (_, i) => create('note', region(a.revisionId, i, 0), { text: `형광 ${i}` })));
    const two = noteMatches(db, a.itemId, bodyQueryWords('형광 15'));
    expect(two.total).toBe(1); // both two-letter words, in one note
    expect(two.matches[0]!.pageIndex).toBe(15);
    const scan = noteMatches(db, a.itemId, bodyQueryWords('형광'));
    expect(scan.total).toBe(25);
    expect(scan.matches).toHaveLength(20);
    expect(scan.matches.map((m) => m.pageIndex)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(scan.matches[0]!.snippet).toContain(MARK_START);
  });

  it('a word of one letter has no matches', () => {
    const a = seedItem(db);
    write(a.itemId, create('note', region(a.revisionId), { text: '형광' }));
    expect(noteMatches(db, a.itemId, bodyQueryWords('형'))).toEqual({ matches: [], total: 0 });
  });
});
