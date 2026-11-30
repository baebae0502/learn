import { describe, expect, it, vi } from 'vitest';
import { LearnError, newId, type PdfAnchor, type SourceAnchor } from '@learn/domain';
import { AnchorsRepository } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const pdf = (revisionId: string, over: Partial<PdfAnchor> = {}): PdfAnchor => ({
  kind: 'pdf', revisionId, precision: 'span', pageIndex: 3, quads: [[1, 2, 3, 4, 5, 6, 7, 8]], coordinateSpace: 'pdf-user-space',
  text: { quote: { exact: 'dominant model', prefix: 'The ', suffix: ' is' }, position: { start: 10, end: 24 } },
  ...over,
});

describe('AnchorsRepository', () => {
  it('round-trips an anchor with its text and one without', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db);
    const repo = new AnchorsRepository(db);
    const span = repo.create(pdf(revisionId));
    const region = repo.create(pdf(revisionId, { precision: 'region', text: undefined }));
    expect(repo.get(span.id)).toEqual({ id: span.id, anchor: pdf(revisionId), status: 'ok', schemaVersion: 2 });
    expect(repo.get(region.id)?.anchor).toEqual(pdf(revisionId, { precision: 'region', text: undefined }));
    expect(db.prepare('SELECT kind, precision, quote, text_json FROM anchors WHERE id = ?').get(span.id)).toMatchObject({
      kind: 'pdf', precision: 'span', quote: 'dominant model',
    });
    expect(db.prepare('SELECT precision, quote, text_json, locator_json FROM anchors WHERE id = ?').get(region.id)).toMatchObject({
      precision: 'region', quote: null, text_json: null,
    });
    expect(repo.get(newId())).toBeUndefined();
  });

  it('stores the non-pdf kinds with their precision', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db);
    const repo = new AnchorsRepository(db);
    const video: SourceAnchor = { kind: 'video', revisionId, startMs: 0, endMs: 10 };
    const slide: SourceAnchor = { kind: 'slides', revisionId, derivedRevisionId: newId(), slideIndex: 0, quads: [] };
    expect(repo.get(repo.create(video).id)?.anchor).toEqual(video);
    const s = repo.create(slide);
    expect(repo.get(s.id)?.anchor).toEqual(slide);
    expect(db.prepare('SELECT precision FROM anchors WHERE id = ?').get(s.id)).toEqual({ precision: 'region' });
  });

  it('stores an image anchor as a region without a quote and lists it with its revision', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db, { type: 'image' });
    const repo = new AnchorsRepository(db);
    const image: SourceAnchor = { kind: 'image', revisionId, precision: 'region', rect: [0.25, 0.5, 0.5, 0.25] };
    const rec = repo.create(image);
    expect(repo.get(rec.id)).toEqual({ id: rec.id, anchor: image, status: 'ok', schemaVersion: 2 });
    expect(repo.listByRevision(revisionId).map((r) => r.anchor)).toEqual([image]);
    expect(db.prepare('SELECT kind, precision, quote, text_json FROM anchors WHERE id = ?').get(rec.id)).toEqual({ kind: 'image', precision: 'region', quote: null, text_json: null });
  });

  it('refuses a span without text and an unknown revision', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db);
    const repo = new AnchorsRepository(db);
    const bad = (): unknown => repo.create(pdf(revisionId, { text: undefined }));
    expect(bad).toThrow(LearnError);
    expect(bad).toThrow('앵커가 올바르지 않습니다.');
    try { bad(); } catch (e) { expect((e as LearnError).code).toBe('VALIDATION_FAILED'); }
    try { repo.create(pdf(newId())); expect.unreachable(); } catch (e) { expect((e as LearnError).code).toBe('NOT_FOUND'); }
  });

  it('lists a revision\'s anchors in creation order and skips a row that no longer parses', () => {
    const db = freshDb();
    const a = seedItem(db).revisionId;
    const b = seedItem(db).revisionId;
    const repo = new AnchorsRepository(db);
    const first = repo.create(pdf(a, { pageIndex: 0 }));
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES ('old', ?, 'pdf', '{}', 1)`).run(a);
    const second = repo.create(pdf(a, { pageIndex: 1 }));
    repo.create(pdf(b));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(repo.listByRevision(a).map((r) => r.id)).toEqual([first.id, second.id]);
    expect(warn).toHaveBeenCalledWith('ANCHOR_INVALID', 'old');
    expect(repo.get('old')).toBeUndefined();
    warn.mockRestore();
  });

  it('makes the page anchor once per revision and page, with no text and no quote', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db);
    const repo = new AnchorsRepository(db);
    const a = repo.pageAnchor(revisionId, 41);
    const b = repo.pageAnchor(revisionId, 41);
    expect(b.id).toBe(a.id);
    expect(repo.pageAnchor(revisionId, 42).id).not.toBe(a.id);
    expect(db.prepare(`SELECT COUNT(*) FROM anchors WHERE precision = 'page' AND revision_id = ? AND json_extract(locator_json, '$.pageIndex') = 41`).pluck().get(revisionId)).toBe(1);
    expect(db.prepare('SELECT precision, quote, text_json FROM anchors WHERE id = ?').get(a.id)).toEqual({ precision: 'page', quote: null, text_json: null });
    expect(repo.get(a.id)?.anchor).toEqual({ kind: 'pdf', revisionId, precision: 'page', pageIndex: 41 });
  });

  it('refuses a page anchor of a revision that does not exist, and an unknown field on one', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db);
    const repo = new AnchorsRepository(db);
    expect(() => repo.pageAnchor(newId(), 0)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    const page = { kind: 'pdf', revisionId, precision: 'page', pageIndex: 1 } as const;
    expect(repo.create(page).anchor).toEqual(page);
    expect(() => repo.create({ ...page, quads: [] } as unknown as SourceAnchor)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });

  it('finds or makes the time anchor of a span: the same span twice is one row, of the span precision', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db, { type: 'audio' });
    const repo = new AnchorsRepository(db);
    const a = repo.timeAnchor('audio', revisionId, 1000, 2000);
    expect(repo.timeAnchor('audio', revisionId, 1000, 2000).id).toBe(a.id);
    expect(repo.get(a.id)?.anchor).toEqual({ kind: 'audio', revisionId, startMs: 1000, endMs: 2000 });
    expect(db.prepare('SELECT precision FROM anchors WHERE id = ?').pluck().get(a.id)).toBe('span');
    expect(repo.timeAnchor('audio', revisionId, 1000, 2001).id).not.toBe(a.id);
  });

  it('does not take a frame anchor of the same span for a time anchor', () => {
    const db = freshDb();
    const { revisionId } = seedItem(db, { type: 'video' });
    const repo = new AnchorsRepository(db);
    const framed = repo.create({ kind: 'video', revisionId, startMs: 1000, endMs: 2000, frame: { atMs: 1000, width: 64, height: 36 } });
    const plain = repo.timeAnchor('video', revisionId, 1000, 2000);
    expect(plain.id).not.toBe(framed.id);
    expect(repo.get(plain.id)?.anchor).toEqual({ kind: 'video', revisionId, startMs: 1000, endMs: 2000 });
    expect(repo.timeAnchor('video', revisionId, 1000, 2000).id).toBe(plain.id);
  });
});
