import { describe, expect, it, vi } from 'vitest';
import { ANNOTATION_LIMITS, newId, type AnnotationOp, type AnnotationType, type SourceAnchor } from '@learn/domain';
import { AnnotationsRepository, ConversationsRepository, pageAnchorIn, writeAnnotationRow, writeCardRow, type CheckedFrameImage, type Db } from '../src/index';
import { expectLearnError, freshDb, seedItem } from './fixtures';

const NOW = '2026-12-02T09:00:00.000Z';
const LATER = '2026-12-02T09:05:00.000Z';
const Q = [0, 0, 10, 0, 0, 10, 10, 10] as const;

const span = (revisionId: string): SourceAnchor => ({
  kind: 'pdf', revisionId, precision: 'span', pageIndex: 2, quads: [[...Q]], coordinateSpace: 'pdf-user-space',
  text: { quote: { exact: '세포막', prefix: '', suffix: '' } },
});
const region = (revisionId: string, pageIndex = 2, y = 0): SourceAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [[0, y, 10, y, 0, y + 10, 10, y + 10]], coordinateSpace: 'pdf-user-space' });
const pageAnchor = (revisionId: string): SourceAnchor => ({ kind: 'pdf', revisionId, precision: 'page', pageIndex: 1 });
const at = (kind: 'video' | 'audio', revisionId: string, ms = 5000): SourceAnchor => ({ kind, revisionId, startMs: ms, endMs: ms });
const frameAt = (revisionId: string): SourceAnchor => ({ kind: 'video', revisionId, startMs: 5000, endMs: 5000, frame: { atMs: 5000, width: 1920, height: 1080 } });

const create = (type: AnnotationType, anchor: SourceAnchor, body: unknown, id = newId(), color: 1 | 2 = 1): AnnotationOp =>
  ({ op: 'create', annotation: { id, type, color, anchor, body } });
const note = (rev: string, text = '세포막', id = newId()) => create('note', region(rev), { text }, id);
const ink = (rev: string, points = 4, id = newId(), y = 0) => create('ink', region(rev, 2, y), { size: 2, points: Array.from({ length: points * 2 }, (_, i) => i) }, id);
const update = (id: string, expectedVersion: number, body?: unknown, color?: 1 | 2): AnnotationOp => ({ op: 'update', id, expectedVersion, ...(body === undefined ? {} : { body }), ...(color ? { color } : {}) });
const del = (id: string, expectedVersion: number): AnnotationOp => ({ op: 'delete', id, expectedVersion });
const idOf = (op: AnnotationOp): string => (op.op === 'create' ? op.annotation.id : op.id);

const JPEG = (): CheckedFrameImage => ({ bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), sha256: 'a'.repeat(64), width: 640, height: 360 });

function setup(type: 'pdf' | 'video' | 'audio' = 'pdf') {
  const db = freshDb();
  const s = seedItem(db, { type });
  const repo = new AnnotationsRepository(db);
  return { db, repo, ...s };
}
const count = (db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).pluck().get(...p) as number;
const apply = (r: ReturnType<typeof setup>, ops: AnnotationOp[], op = newId(), now = NOW, images?: ReadonlyMap<string, CheckedFrameImage>) => r.repo.apply(r.itemId, op, ops, now, images);

describe('AnnotationsRepository.apply: create', () => {
  it('writes the anchor, the row (version 1) and the text row, and lists it', () => {
    const r = setup();
    const op = note(r.revisionId);
    const out = apply(r, [op]);
    expect(out.versions).toEqual([{ id: idOf(op), version: 1 }]);
    const list = r.repo.list(r.itemId);
    expect(list.cards).toEqual([]);
    expect(list.annotations).toHaveLength(1);
    expect(list.annotations[0]).toMatchObject({ id: idOf(op), itemId: r.itemId, type: 'note', color: 1, version: 1, createdAt: NOW, updatedAt: NOW, originMessageId: null, image: null, body: { text: '세포막' } });
    expect(list.annotations[0]!.anchor).toEqual(region(r.revisionId));
    expect(count(r.db, 'SELECT COUNT(*) FROM annotation_texts')).toBe(1);
  });

  it('gives each annotation an anchor of its own, never the shared page anchor', () => {
    const r = setup();
    const a = note(r.revisionId);
    const b = note(r.revisionId);
    apply(r, [a, b]);
    const ids = (r.db.prepare('SELECT anchor_id FROM annotations').all() as { anchor_id: string }[]).map((x) => x.anchor_id);
    expect(new Set(ids).size).toBe(2);
    const shared = r.db.transaction(() => pageAnchorIn(r.db, r.revisionId, 2).id)();
    expect(ids).not.toContain(shared);
  });

  it('stores an NFD Korean note as NFC, in the body and in the index', () => {
    const r = setup();
    const nfd = '세포막'.normalize('NFD');
    expect(nfd).not.toBe('세포막');
    const op = note(r.revisionId, nfd);
    apply(r, [op]);
    const row = r.db.prepare('SELECT body_json FROM annotations WHERE id = ?').get(idOf(op)) as { body_json: string };
    expect(JSON.parse(row.body_json).text).toBe('세포막');
    expect(row.body_json.normalize('NFC')).toBe(row.body_json);
    expect(r.db.prepare('SELECT text FROM annotation_texts').pluck().get()).toBe('세포막');
  });

  it('stores the parsed anchor, not the raw input (unknown keys are dropped)', () => {
    const r = setup();
    const op = note(r.revisionId);
    if (op.op === 'create') (op.annotation.anchor as unknown as Record<string, unknown>).extra = 'x'.repeat(100);
    apply(r, [op]);
    expect(r.db.prepare('SELECT locator_json FROM anchors WHERE id = (SELECT anchor_id FROM annotations)').pluck().get()).not.toContain('extra');
  });

  it('refuses a body that does not fit its type, and writes nothing', () => {
    const r = setup();
    const e = expectLearnError(() => apply(r, [note(r.revisionId), create('note', region(r.revisionId), { text: '' })]), 'VALIDATION_FAILED', '필기 요청이 올바르지 않습니다.');
    expect(e.message).toBe('필기 요청이 올바르지 않습니다.');
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations')).toBe(0);
    expect(count(r.db, 'SELECT COUNT(*) FROM anchors')).toBe(0);
  });

  it('refuses an anchor on another item\'s revision', () => {
    const r = setup();
    const other = seedItem(r.db);
    expectLearnError(() => apply(r, [create('highlight', span(other.revisionId), { comment: '' })]), 'VALIDATION_FAILED');
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations')).toBe(0);
  });

  it('refuses a type the item kind does not take: frame on audio, ink on video, a highlight on a video', () => {
    const a = setup('audio');
    expectLearnError(() => apply(a, [create('frame', frameAt(a.revisionId), { text: '', strokes: [] })], newId(), NOW, new Map()), 'VALIDATION_FAILED');
    const v = setup('video');
    expectLearnError(() => apply(v, [ink(v.revisionId)]), 'VALIDATION_FAILED');
    expectLearnError(() => apply(v, [create('highlight', span(v.revisionId), { comment: '' })]), 'VALIDATION_FAILED');
    const p = setup();
    expectLearnError(() => apply(p, [create('memo', at('video', p.revisionId), { text: 'x' })]), 'VALIDATION_FAILED');
  });

  it('takes memos on video and audio, and a frame with its picture', () => {
    const v = setup('video');
    const memo = create('memo', at('video', v.revisionId), { text: '여기부터' });
    const fid = newId();
    const frame = create('frame', frameAt(v.revisionId), { text: '표', strokes: [] }, fid);
    apply(v, [memo, frame], newId(), NOW, new Map([[fid, JPEG()]]));
    expect(v.repo.list(v.itemId).annotations.map((a) => a.type).sort()).toEqual(['frame', 'memo']);
    expect(v.repo.list(v.itemId).annotations.find((a) => a.id === fid)!.image).toEqual({ width: 640, height: 360 });
    expect(v.repo.image(fid)).toEqual({ bytes: JPEG().bytes, width: 640, height: 360 });
    expect(v.repo.image(idOf(memo))).toBeNull();
    const a = setup('audio');
    apply(a, [create('memo', at('audio', a.revisionId), { text: '녹음' })]);
    expect(a.repo.list(a.itemId).annotations).toHaveLength(1);
  });

  it('refuses a frame without its picture', () => {
    const v = setup('video');
    const op = create('frame', frameAt(v.revisionId), { text: '', strokes: [] });
    expectLearnError(() => apply(v, [op]), 'VALIDATION_FAILED');
    expectLearnError(() => apply(v, [op], newId(), NOW, new Map()), 'VALIDATION_FAILED');
    expect(count(v.db, 'SELECT COUNT(*) FROM annotations')).toBe(0);
  });

  it('refuses a note on a page anchor (the renderer makes none)', () => {
    const r = setup();
    expectLearnError(() => apply(r, [create('note', pageAnchor(r.revisionId), { text: 'x' })]), 'VALIDATION_FAILED');
  });

  it('refuses a second row with the id of an existing row', () => {
    const r = setup();
    const op = note(r.revisionId);
    apply(r, [op]);
    expectLearnError(() => apply(r, [note(r.revisionId, '다른 글', idOf(op))]), 'VALIDATION_FAILED');
    expect(r.repo.list(r.itemId).annotations).toHaveLength(1);
  });

  it('refuses a missing item and a trashed one', () => {
    const r = setup();
    expectLearnError(() => r.repo.apply(newId(), newId(), [note(r.revisionId)], NOW), 'NOT_FOUND');
    r.db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, r.itemId);
    expectLearnError(() => apply(r, [note(r.revisionId)]), 'VALIDATION_FAILED');
  });
});

describe('AnnotationsRepository.apply: the same operation id', () => {
  it('writes nothing twice: one row, version 1', () => {
    const r = setup();
    const op = note(r.revisionId);
    const opId = newId();
    const first = apply(r, [op], opId);
    const again = apply(r, [op], opId, LATER);
    expect(again).toEqual(first);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations')).toBe(1);
    expect(count(r.db, 'SELECT COUNT(*) FROM anchors')).toBe(1);
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ version: 1, updatedAt: NOW });
  });

  it('returns the current versions for a resent update batch without bumping', () => {
    const r = setup();
    const op = note(r.revisionId);
    apply(r, [op]);
    const opId = newId();
    const first = apply(r, [update(idOf(op), 1, { text: '둘째' })], opId);
    expect(first.versions).toEqual([{ id: idOf(op), version: 2 }]);
    expect(apply(r, [update(idOf(op), 1, { text: '둘째' })], opId, LATER)).toEqual(first);
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ version: 2, body: { text: '둘째' } });
  });

  it('a batch with a new operation id and a stale version still conflicts', () => {
    const r = setup();
    const op = note(r.revisionId);
    apply(r, [op]);
    apply(r, [update(idOf(op), 1, { text: 'b' })]);
    expectLearnError(() => apply(r, [update(idOf(op), 1, { text: 'c' })]), 'VERSION_CONFLICT', '다른 곳에서 바뀐 필기입니다.');
  });

  it('a create that already exists with this operation id is a success, even beside a new write', () => {
    const r = setup();
    const a = note(r.revisionId);
    const opId = newId();
    apply(r, [a], opId);
    const b = note(r.revisionId);
    const out = apply(r, [a, b], opId, LATER);
    expect(out.versions).toEqual([{ id: idOf(a), version: 1 }, { id: idOf(b), version: 1 }]);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations')).toBe(2);
  });
});

describe('AnnotationsRepository.apply: update, delete, restore', () => {
  it('rolls the whole batch back when the second version is stale', () => {
    const r = setup();
    const a = note(r.revisionId);
    const b = note(r.revisionId, 'b');
    apply(r, [a, b]);
    expectLearnError(() => apply(r, [update(idOf(a), 1, { text: 'a2' }), update(idOf(b), 9, { text: 'b2' })]), 'VERSION_CONFLICT');
    const rows = r.repo.list(r.itemId).annotations;
    expect(rows.map((x) => [x.version, (x.body as { text: string }).text])).toEqual([[1, '세포막'], [1, 'b']]);
  });

  it('conflicts for another item\'s row, and refuses a delete of a deleted row and a restore of a live one', () => {
    const r = setup();
    const o = seedItem(r.db);
    const mine = note(r.revisionId);
    apply(r, [mine]);
    expectLearnError(() => r.repo.apply(o.itemId, newId(), [del(idOf(mine), 1)], NOW), 'VERSION_CONFLICT');
    expectLearnError(() => apply(r, [{ op: 'restore', id: idOf(mine), expectedVersion: 1 }]), 'VALIDATION_FAILED');
    apply(r, [del(idOf(mine), 1)]);
    expectLearnError(() => apply(r, [del(idOf(mine), 2)]), 'VALIDATION_FAILED');
  });

  it('deletes then restores, each bumping the version, and hides a deleted row from the list', () => {
    const r = setup();
    const a = note(r.revisionId);
    apply(r, [a]);
    expect(apply(r, [del(idOf(a), 1)], newId(), LATER).versions).toEqual([{ id: idOf(a), version: 2 }]);
    expect(r.repo.list(r.itemId).annotations).toEqual([]);
    expect(r.db.prepare('SELECT deleted_at, updated_at FROM annotations').get()).toEqual({ deleted_at: LATER, updated_at: LATER });
    apply(r, [{ op: 'restore', id: idOf(a), expectedVersion: 2 }]);
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ version: 3 });
    expect(r.db.prepare('SELECT deleted_at FROM annotations').pluck().get()).toBeNull();
  });

  it('two ops on one row in a batch end at the last version, listed once', () => {
    const r = setup();
    const a = note(r.revisionId);
    const out = apply(r, [a, update(idOf(a), 1, { text: '고침' })]);
    expect(out.versions).toEqual([{ id: idOf(a), version: 2 }]);
  });

  it('updates the colour alone, and refuses an update with neither colour nor body', () => {
    const r = setup();
    const a = note(r.revisionId);
    apply(r, [a]);
    apply(r, [update(idOf(a), 1, undefined, 2)]);
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ color: 2, version: 2, body: { text: '세포막' } });
    expectLearnError(() => apply(r, [update(idOf(a), 2)]), 'VALIDATION_FAILED');
  });

  it('keeps the text row in step: "" -> "세포막" -> "" is none, one (FTS 1), none (FTS 0)', () => {
    const r = setup();
    const h = create('highlight', span(r.revisionId), { comment: '' });
    const id = idOf(h);
    const fts = () => count(r.db, `SELECT COUNT(*) FROM annotation_texts_fts WHERE annotation_texts_fts MATCH '"세포막"'`);
    apply(r, [h]);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotation_texts')).toBe(0);
    expect(fts()).toBe(0);
    apply(r, [update(id, 1, { comment: '세포막' })]);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotation_texts')).toBe(1);
    expect(fts()).toBe(1);
    apply(r, [update(id, 2, { comment: '세포막 막' })]);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotation_texts')).toBe(1);
    expect(fts()).toBe(1);
    apply(r, [update(id, 3, { comment: '' })]);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotation_texts')).toBe(0);
    expect(fts()).toBe(0);
  });

  it('shapes an update with the stored row\'s type: a body of another type is refused', () => {
    const r = setup();
    const a = note(r.revisionId);
    apply(r, [a]);
    expectLearnError(() => apply(r, [update(idOf(a), 1, { size: 2, points: [0, 0, 1, 1] })]), 'VALIDATION_FAILED');
    expectLearnError(() => apply(r, [update(idOf(a), 1, { comment: 'x' })]), 'VALIDATION_FAILED');
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ version: 1, body: { text: '세포막' } });
  });

  it('refuses an update with an oversized body', () => {
    const r = setup();
    const a = note(r.revisionId);
    apply(r, [a]);
    expectLearnError(() => apply(r, [update(idOf(a), 1, { text: 'x'.repeat(ANNOTATION_LIMITS.textChars + 1) })]), 'VALIDATION_FAILED');
    expect(r.repo.list(r.itemId).annotations[0]).toMatchObject({ version: 1 });
  });

  it('stores an NFD update as NFC', () => {
    const r = setup();
    const a = note(r.revisionId);
    apply(r, [a]);
    apply(r, [update(idOf(a), 1, { text: '시냅스'.normalize('NFD') })]);
    expect(r.repo.list(r.itemId).annotations[0]!.body).toEqual({ text: '시냅스' });
    expect(r.db.prepare('SELECT text FROM annotation_texts').pluck().get()).toBe('시냅스');
  });

  it('deletes and restores a card, and refuses a stale card version', () => {
    const r = setup();
    const cardId = newId();
    const anchorId = r.db.transaction(() => pageAnchorIn(r.db, r.revisionId, 1).id)();
    r.db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'check', 'Q', 'A', 1, 'op', ?, ?)`)
      .run(cardId, r.itemId, anchorId, NOW, NOW);
    expect(r.repo.list(r.itemId).cards).toMatchObject([{ id: cardId, question: 'Q', answer: 'A', version: 1, kind: 'check' }]);
    expectLearnError(() => apply(r, [{ op: 'deleteCard', id: cardId, expectedVersion: 5 }]), 'VERSION_CONFLICT');
    expect(apply(r, [{ op: 'deleteCard', id: cardId, expectedVersion: 1 }]).versions).toEqual([{ id: cardId, version: 2 }]);
    expect(r.repo.list(r.itemId).cards).toEqual([]);
    apply(r, [{ op: 'restoreCard', id: cardId, expectedVersion: 2 }]);
    expect(r.repo.list(r.itemId).cards).toHaveLength(1);
  });
});

describe('AnnotationsRepository: limits', () => {
  const fill = (r: ReturnType<typeof setup>, n: number) => {
    const anchor = r.db.transaction(() => pageAnchorIn(r.db, r.revisionId, 0).id)();
    const ins = r.db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'highlight', 1, '{"comment":""}', 1, 'seed', ?, ?)`);
    r.db.transaction(() => { for (let i = 0; i < n; i += 1) ins.run(newId(), r.itemId, anchor, NOW, NOW); })();
  };

  it('refuses the 20,001st annotation and rolls the batch back', () => {
    const r = setup();
    fill(r, ANNOTATION_LIMITS.perItem - 1);
    apply(r, [note(r.revisionId)]);
    expectLearnError(() => apply(r, [note(r.revisionId)]), 'LIMIT_REACHED', '이 자료에는 필기를 더 남길 수 없습니다.');
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations')).toBe(ANNOTATION_LIMITS.perItem);
    expect(count(r.db, 'SELECT COUNT(*) FROM anchors')).toBe(2);
  });

  it('does not count deleted rows, and a deleted row can be restored only within the limit', () => {
    const r = setup();
    fill(r, ANNOTATION_LIMITS.perItem);
    const first = r.db.prepare('SELECT id FROM annotations LIMIT 1').pluck().get() as string;
    apply(r, [del(first, 1)]);
    const extra = note(r.revisionId);
    apply(r, [extra]);
    expectLearnError(() => apply(r, [{ op: 'restore', id: first, expectedVersion: 2 }]), 'LIMIT_REACHED');
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations WHERE deleted_at IS NULL')).toBe(ANNOTATION_LIMITS.perItem);
  });

  it('refuses an ink point sum of 1,000,001 and takes 1,000,000', () => {
    const r = setup();
    const pts = (n: number) => Array.from({ length: n * 2 }, (_, i) => i);
    const anchor = r.db.transaction(() => pageAnchorIn(r.db, r.revisionId, 0).id)();
    const body = JSON.stringify({ size: 2, points: pts(4000) });
    const ins = r.db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'ink', 1, ?, 1, 'seed', ?, ?)`);
    r.db.transaction(() => { for (let i = 0; i < 249; i += 1) ins.run(newId(), r.itemId, anchor, body, NOW, NOW); })();
    // 249 * 4000 = 996,000; 4,000 more points is 1,000,000 exactly
    apply(r, [ink(r.revisionId, 4000)]);
    expectLearnError(() => apply(r, [ink(r.revisionId, 2)]), 'LIMIT_REACHED');
    expect(count(r.db, `SELECT COUNT(*) FROM annotations WHERE type = 'ink'`)).toBe(250);
  });

  it('counts the points an update adds', () => {
    const r = setup();
    const a = ink(r.revisionId, 3);
    apply(r, [a]);
    const anchor = r.db.transaction(() => pageAnchorIn(r.db, r.revisionId, 0).id)();
    const ins = r.db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'ink', 1, ?, 1, 'seed', ?, ?)`);
    const body = JSON.stringify({ size: 2, points: Array.from({ length: 8000 }, (_, i) => i) });
    r.db.transaction(() => { for (let i = 0; i < 249; i += 1) ins.run(newId(), r.itemId, anchor, body, NOW, NOW); })();
    const grown = { size: 2, points: Array.from({ length: 8000 }, (_, i) => i + 1) };
    expectLearnError(() => apply(r, [update(idOf(a), 1, grown), ink(r.revisionId, 2)]), 'LIMIT_REACHED');
    expect(r.repo.list(r.itemId).annotations.find((x) => x.id === idOf(a))).toMatchObject({ version: 1 });
    apply(r, [update(idOf(a), 1, grown)]);
  });
});

describe('AnnotationsRepository.list and exportRows', () => {
  it('skips a row whose body is broken, with a warning, and keeps the others', () => {
    const r = setup();
    const a = note(r.revisionId, 'a');
    const b = note(r.revisionId, 'b');
    apply(r, [a, b]);
    r.db.prepare('UPDATE annotations SET body_json = ? WHERE id = ?').run('{"text":""}', idOf(a));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(r.repo.list(r.itemId).annotations.map((x) => x.id)).toEqual([idOf(b)]);
      expect(warn).toHaveBeenCalledWith('ANNOTATION_INVALID', idOf(a));
    } finally { warn.mockRestore(); }
  });

  it('skips a row whose anchor no longer fits its type', () => {
    const r = setup();
    const a = note(r.revisionId, 'a');
    apply(r, [a]);
    r.db.prepare('UPDATE annotations SET type = ? WHERE id = ?').run('highlight', idOf(a));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(r.repo.list(r.itemId).annotations).toEqual([]);
      expect(warn).toHaveBeenCalledWith('ANNOTATION_INVALID', idOf(a));
    } finally { warn.mockRestore(); }
  });

  it('lists only this item\'s rows', () => {
    const r = setup();
    const o = seedItem(r.db);
    apply(r, [note(r.revisionId)]);
    r.repo.apply(o.itemId, newId(), [note(o.revisionId, 'other')], NOW);
    expect(r.repo.list(r.itemId).annotations).toHaveLength(1);
    expect(r.repo.list(o.itemId).annotations).toHaveLength(1);
  });

  it('exportRows runs in reading order: page, higher edge first', () => {
    const r = setup();
    const low = create('ink', region(r.revisionId, 1, 0), { size: 2, points: [0, 0, 1, 1] });
    // An ink is placed by the top left of the box of its points (review I2), so the two differ in their points as well as in their anchors.
    const high = create('ink', region(r.revisionId, 1, 500), { size: 2, points: [0, 500, 1, 501] });
    const first = create('note', region(r.revisionId, 0, 0), { text: 'p0' });
    apply(r, [low, high, first]);
    expect(r.repo.exportRows(r.itemId).annotations.map((x) => x.id)).toEqual([idOf(first), idOf(high), idOf(low)]);
  });
});

describe('AnnotationsRepository.sweepDeleted (M9a Task 5)', () => {
  const T0 = '2026-12-02T08:00:00.000Z';
  const BEFORE = '2026-12-02T09:00:00.000Z';
  const AFTER = '2026-12-02T09:30:00.000Z';
  const frameOp = (rev: string, id: string): AnnotationOp => create('frame', frameAt(rev), { text: '화면', strokes: [] }, id);

  it('removes the rows deleted before the line with anchors, texts, pictures; a proposal result becomes NULL; later and live rows stay (P-10)', () => {
    const r = setup('video');
    const [old, late, live, fr] = [newId(), newId(), newId(), newId()];
    apply(r, [create('memo', at('video', r.revisionId, 1000), { text: '옛 메모' }, old), create('memo', at('video', r.revisionId, 2000), { text: '늦은 메모' }, late), create('memo', at('video', r.revisionId, 3000), { text: '산 메모' }, live), frameOp(r.revisionId, fr)], newId(), T0, new Map([[fr, JPEG()]]));
    const anchorOf = (id: string) => r.db.prepare('SELECT anchor_id FROM annotations WHERE id = ?').pluck().get(id) as string;
    const [oldAnchor, lateAnchor, liveAnchor, frAnchor] = [old, late, live, fr].map(anchorOf) as [string, string, string, string];
    apply(r, [del(old, 1), del(fr, 1)], newId(), T0);
    apply(r, [del(late, 1)], newId(), AFTER);
    const conv = new ConversationsRepository(r.db);
    const home = seedItem(r.db);
    const t = conv.beginTurn({ conversationId: null, itemId: home.itemId, revisionId: home.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [], user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: T0 });
    r.db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, anchor_id, place_json, label, body_json, state, annotation_id, created_at, decided_at) VALUES (?, 0, 'note', NULL, '{}', 'x', '{}', 'accepted', ?, ?, ?)`).run(t.userMessageId, old, T0, T0);

    expect(r.repo.sweepDeleted(BEFORE)).toBe(2);
    const has = (table: string, col: string, id: string) => count(r.db, `SELECT COUNT(*) FROM ${table} WHERE ${col} = ?`, id);
    for (const [id, anchor] of [[old, oldAnchor], [fr, frAnchor]] as const) {
      expect(has('annotations', 'id', id) + has('anchors', 'id', anchor) + has('annotation_texts', 'annotation_id', id) + has('annotation_images', 'annotation_id', id)).toBe(0);
    }
    expect(r.db.prepare('SELECT annotation_id FROM message_proposals').pluck().get()).toBeNull();
    expect(has('annotations', 'id', late) + has('anchors', 'id', lateAnchor) + has('annotations', 'id', live) + has('anchors', 'id', liveAnchor)).toBe(4);
    expect(r.repo.sweepDeleted(BEFORE)).toBe(0); // idempotent
  });

  it('is bounded by its limit and runs to zero in rounds; deleted cards go too', () => {
    const r = setup();
    const ids = [newId(), newId(), newId()];
    apply(r, ids.map((id, i) => ink(r.revisionId, 2, id, i * 20)), newId(), T0);
    apply(r, ids.map((id) => del(id, 1)), newId(), T0);
    const cardAnchor = newId();
    r.db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(cardAnchor, r.revisionId);
    r.db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, 'check', 'q', 'a', ?, ?, ?, ?)`).run(newId(), r.itemId, cardAnchor, newId(), T0, T0, T0);
    expect(r.repo.sweepDeleted(BEFORE, 2)).toBe(2);
    expect(r.repo.sweepDeleted(BEFORE, 2)).toBe(2);
    expect(r.repo.sweepDeleted(BEFORE, 2)).toBe(0);
    expect(count(r.db, 'SELECT COUNT(*) FROM annotations') + count(r.db, 'SELECT COUNT(*) FROM cards') + count(r.db, 'SELECT COUNT(*) FROM anchors WHERE id = ?', cardAnchor)).toBe(0);
  });
});

describe('AnnotationsRepository.withDeleted (the E2E hooks\' view)', () => {
  it('lists the deleted rows too, each with its operation id and deletion time; list still hides them', () => {
    const r = setup();
    const a = note(r.revisionId);
    const b = note(r.revisionId);
    const op1 = newId();
    apply(r, [a, b], op1);
    const op2 = newId();
    apply(r, [del(idOf(b), 1)], op2, LATER);
    const all = r.repo.withDeleted(r.itemId);
    expect(all.annotations.map((x) => [x.id, x.operationId, x.deletedAt, x.version])).toEqual([[idOf(a), op1, null, 1], [idOf(b), op2, LATER, 2]]);
    expect(all.annotations[0]).toMatchObject({ type: 'note', body: { text: '세포막' } });
    expect(r.repo.list(r.itemId).annotations.map((x) => x.id)).toEqual([idOf(a)]);
    expect(all.cards).toEqual([]);
  });
});

describe('writeAnnotationRow and writeCardRow (what accepting a proposal writes)', () => {
  it('write a row on an anchor of its own with its origin, and refuse a body or an anchor that does not fit, writing nothing', () => {
    const r = setup();
    const t = new ConversationsRepository(r.db).beginTurn({ conversationId: null, itemId: r.itemId, revisionId: r.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [],
      user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: NOW });
    const page: SourceAnchor = { kind: 'pdf', revisionId: r.revisionId, precision: 'page', pageIndex: 4 };
    const base = { itemId: r.itemId, anchor: page, operationId: 'proposal:x:0', originMessageId: t.tutorMessageId, now: NOW };
    const write = (f: () => void) => r.db.transaction(f)();
    const anchors = () => count(r.db, 'SELECT COUNT(*) FROM anchors');
    const before = anchors();
    expectLearnError(() => write(() => writeAnnotationRow(r.db, { ...base, id: newId(), type: 'memo', color: 2, body: { text: '노트' } })), 'VALIDATION_FAILED');
    expectLearnError(() => write(() => writeAnnotationRow(r.db, { ...base, id: newId(), type: 'note', color: 2, body: { text: '' } })), 'VALIDATION_FAILED');
    expectLearnError(() => write(() => writeCardRow(r.db, { ...base, id: newId(), anchor: span(r.revisionId), question: '문제', answer: '정답' })), 'VALIDATION_FAILED');
    expectLearnError(() => write(() => writeCardRow(r.db, { ...base, id: newId(), question: 'q'.repeat(501), answer: '정답' })), 'VALIDATION_FAILED');
    expect([count(r.db, 'SELECT COUNT(*) FROM annotations'), count(r.db, 'SELECT COUNT(*) FROM cards'), anchors()]).toEqual([0, 0, before]);
    const noteId = newId(); const cardId = newId();
    write(() => writeAnnotationRow(r.db, { ...base, id: noteId, type: 'note', color: 2, body: { text: '노트' } }));
    write(() => writeCardRow(r.db, { ...base, id: cardId, question: '문제', answer: '정답' }));
    const list = r.repo.list(r.itemId);
    expect(list.annotations).toMatchObject([{ id: noteId, type: 'note', color: 2, originMessageId: t.tutorMessageId, anchor: page, body: { text: '노트' } }]);
    expect(list.cards).toMatchObject([{ id: cardId, kind: 'check', question: '문제', answer: '정답', originMessageId: t.tutorMessageId, anchor: page, version: 1 }]);
    expect(list.annotations[0]!.anchorId).not.toBe(list.cards[0]!.anchorId);
    expect(r.db.prepare('SELECT text FROM annotation_texts WHERE annotation_id = ?').pluck().get(noteId)).toBe('노트');
  });
});
