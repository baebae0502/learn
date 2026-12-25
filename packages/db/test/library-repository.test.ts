import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, nowIso, type StorageMode } from '@learn/domain';
import {
  CollectionsRepository, ConversationsRepository, LibraryRepository, ReadingRepository, TagsRepository, TextRepository, migrate, openDatabase,
  type AssetRow, type Db, type NewImportRecord,
} from '../src/index';
import { expectLearnError, seedItem } from './fixtures';

/** Items in the order duplicate groups use for a tie (no notes here): the earliest import, then the id — as main's keep-one does. */
const keepOrder = (db: Db, ids: string[]): string[] =>
  db.prepare(`SELECT id FROM items WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id`).pluck().all(...ids) as string[];


let db: Db;
let repo: LibraryRepository;
beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db, { dbFile: null });
  repo = new LibraryRepository(db);
});

function asset(sha: string, mode: StorageMode, extra: Partial<AssetRow> = {}): AssetRow {
  const now = nowIso();
  return {
    id: newId(), sha256: sha, storageMode: mode,
    relativePath: mode === 'managed' ? `assets/${sha.slice(0, 2)}/${sha}` : null,
    externalPath: mode === 'linked' ? `/ext/${sha.slice(0, 6)}.pdf` : null,
    originalName: 'lecture.pdf', mime: 'application/pdf', size: 1234, availability: 'available',
    createdAt: now, checkedAt: now, ...extra,
  };
}
function record(a: AssetRow, isNew = true, title = 'lecture'): NewImportRecord {
  const now = nowIso();
  return {
    item: { id: newId(), type: 'pdf', title, createdAt: now },
    asset: a, assetIsNew: isNew,
    revision: isNew ? { id: newId(), createdAt: now } : null,
    job: { id: newId(), kind: 'extract', dedupeKey: `extract:${a.sha256}:text-v0`, payload: { sha256: a.sha256 } },
  };
}
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

describe('LibraryRepository', () => {
  it('inserts an imported item atomically and reads it back', () => {
    const a = asset(SHA_A, 'managed');
    const rec = record(a);
    repo.insertImported(rec);
    const item = repo.getItem(rec.item.id)!;
    expect(item).toMatchObject({
      id: rec.item.id, title: 'lecture', type: 'pdf', mime: 'application/pdf', size: 1234,
      storageMode: 'managed', availability: 'available', assetId: a.id, revisionId: rec.revision!.id, originalName: 'lecture.pdf',
    });
    expect(repo.listItems().map((i) => i.id)).toEqual([rec.item.id]);
    expect(repo.counts()).toMatchObject({ items: 1, assets: 1, revisions: 1 });
  });

  it('reads an image\'s pixel size from the asset: both known, one missing, and never for a PDF', () => {
    const imageRec = (sha: string, over: Partial<AssetRow>) => {
      const rec = record(asset(sha, 'managed', { mime: 'image/png', originalName: 'p.png', ...over }), true, 'p');
      return { ...rec, item: { ...rec.item, type: 'image' as const } };
    };
    const full = imageRec('1'.repeat(64), { width: 4032, height: 3024 });
    const half = imageRec('2'.repeat(64), { width: 40, height: null });
    const none = imageRec('3'.repeat(64), {});
    const pdf = record(asset('4'.repeat(64), 'managed', { width: 5, height: 5 }));
    for (const r of [full, half, none, pdf]) repo.insertImported(r);
    expect(repo.getItem(full.item.id)?.imageSize).toEqual({ width: 4032, height: 3024 });
    expect(repo.getItem(half.item.id)?.imageSize).toBeNull();
    expect(repo.getItem(none.item.id)?.imageSize).toBeNull();
    expect(repo.getItem(pdf.item.id)?.imageSize).toBeNull();
    expect(repo.listItems().find((i) => i.id === full.item.id)?.imageSize).toEqual({ width: 4032, height: 3024 });
    expect(repo.findAssetsBySha('1'.repeat(64))[0]).toMatchObject({ width: 4032, height: 3024 });
  });

  it('rolls back everything when part of the insert fails', () => {
    const first = record(asset(SHA_A, 'managed'));
    repo.insertImported(first);
    const clash = { ...record(asset(SHA_B, 'managed')), item: first.item }; // asset row goes in, then the item PK collides
    expect(() => repo.insertImported(clash)).toThrow();
    expect(repo.counts()).toMatchObject({ items: 1, assets: 1, revisions: 1 });
    expect(repo.findAssetsBySha(SHA_B)).toEqual([]);
  });

  it('rejects a second managed asset with the same content', () => {
    repo.insertImported(record(asset(SHA_A, 'managed')));
    expect(() => repo.insertImported(record(asset(SHA_A, 'managed')))).toThrow(/UNIQUE/);
  });

  it('requires an initial revision for a new asset', () => {
    const rec = { ...record(asset(SHA_A, 'managed')), revision: null };
    expect(() => repo.insertImported(rec)).toThrow(/initial revision/);
  });

  it('shares asset and revision when an item reuses an existing asset', () => {
    const a = asset(SHA_A, 'managed');
    const first = record(a);
    repo.insertImported(first);
    const second = record(a, false, 'copy');
    repo.insertImported(second);
    expect(repo.getItem(second.item.id)!.revisionId).toBe(first.revision!.id);
    expect(repo.itemIdsForAsset(a.id)).toEqual([first.item.id, second.item.id]);
    expect((db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n).toBe(1); // dedupe_key
  });

  it('finds assets by sha with managed first', () => {
    const linked = asset(SHA_A, 'linked');
    repo.insertImported(record(linked));
    const managed = asset(SHA_A, 'managed');
    repo.insertImported(record(managed));
    expect(repo.findAssetsBySha(SHA_A).map((x) => x.id)).toEqual([managed.id, linked.id]);
    expect(repo.findAssetsBySha(SHA_B)).toEqual([]);
    expect(repo.assetsByMode('linked').map((x) => x.id)).toEqual([linked.id]);
    expect(repo.allAssets()).toHaveLength(2);
  });

  it('updates availability and relinks linked assets', () => {
    const a = asset(SHA_B, 'linked');
    const rec = record(a);
    repo.insertImported(rec);
    repo.setAvailability(a.id, 'missing', nowIso());
    expect(repo.getItem(rec.item.id)!.availability).toBe('missing');
    repo.setExternalPath(a.id, '/new/place.pdf', nowIso());
    expect(repo.getAsset(a.id)).toMatchObject({ externalPath: '/new/place.pdf', availability: 'available' });
  });

  it('marks running jobs as interrupted', () => {
    repo.insertImported(record(asset(SHA_A, 'managed')));
    db.prepare(`UPDATE jobs SET state = 'running'`).run();
    expect(repo.markRunningJobsInterrupted(nowIso())).toBe(1);
    expect((db.prepare('SELECT state FROM jobs').get() as { state: string }).state).toBe('interrupted');
  });

  it('rejects non-dedupe job constraint violations (e.g. id collision)', () => {
    const jobId = newId();
    const a1 = asset(SHA_A, 'managed');
    const rec1 = { ...record(a1), job: { id: jobId, kind: 'extract', dedupeKey: `extract:${SHA_A}:text-v0`, payload: { sha256: SHA_A } } };
    repo.insertImported(rec1);

    const a2 = asset(SHA_B, 'managed');
    const rec2 = { ...record(a2), job: { id: jobId, kind: 'extract', dedupeKey: `extract:${SHA_B}:text-v0`, payload: { sha256: SHA_B } } };
    expect(() => repo.insertImported(rec2)).toThrow(); // id collision, different dedupeKey
    expect(repo.counts()).toMatchObject({ items: 1, assets: 1, revisions: 1 }); // rec2 rolled back
    expect(repo.findAssetsBySha(SHA_B)).toEqual([]);
  });

  it('setAvailability throws on unknown asset', () => {
    expect(() => repo.setAvailability('unknown-id', 'missing', nowIso())).toThrow(/setAvailability: no asset/);
  });

  it('setExternalPath throws when asset is not linked', () => {
    const a = asset(SHA_A, 'managed');
    repo.insertImported(record(a));
    expect(() => repo.setExternalPath(a.id, '/path.pdf', nowIso())).toThrow(/setExternalPath: no linked asset/);
    // verify row unchanged
    expect(repo.getAsset(a.id)).toMatchObject({ externalPath: null, storageMode: 'managed' });
  });
});

describe('LibraryRepository: organize fields, metadata, trash, duplicates', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('round-trips metadata and exposes creators and year on the item', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T01:00:00.000Z'));
    const { itemId } = seedItem(db, { title: 'old' });
    expect(repo.getItem(itemId)).toMatchObject({ creators: [], year: null, updatedAt: '2026-10-20T01:00:00.000Z' });

    vi.setSystemTime(new Date('2026-10-20T02:00:00.000Z'));
    const metadata = {
      creators: [{ name: '김교수', role: 'lecturer' as const }, { name: 'Lee', role: 'author' as const }],
      date: '2021-03', publisher: 'MIT', url: 'https://example.org/x', language: 'ko', abstract: '요약', extra: 'n',
    };
    const updated = repo.updateMetadata(itemId, { title: '  선형대수 1강 ', metadata });
    expect(updated).toMatchObject({
      id: itemId, title: '선형대수 1강', creators: ['김교수', 'Lee'], year: 2021,
      createdAt: '2026-10-20T01:00:00.000Z', updatedAt: '2026-10-20T02:00:00.000Z',
    });
    expect(repo.getItemDetail(itemId).metadata).toEqual(metadata);
    expect(repo.listItems()[0]).toEqual(updated);

    // title only keeps the metadata, metadata only keeps the title
    expect(repo.updateMetadata(itemId, { title: 'T' })).toMatchObject({ title: 'T', creators: ['김교수', 'Lee'] });
    expect(repo.updateMetadata(itemId, { metadata: { creators: [] } })).toMatchObject({ title: 'T', creators: [], year: null });
    expect(repo.updateMetadata(itemId, { title: 'x'.repeat(500) }).title).toHaveLength(500);
  });

  it('an update with no fields writes nothing (updated_at stays) but still requires a live item', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T01:00:00.000Z'));
    const { itemId } = seedItem(db, { title: 'keep' });
    vi.setSystemTime(new Date('2026-10-20T02:00:00.000Z'));
    expect(repo.updateMetadata(itemId, {})).toMatchObject({ title: 'keep', updatedAt: '2026-10-20T01:00:00.000Z' });
    expect(repo.updateMetadata(itemId, { title: undefined, metadata: undefined }).updatedAt).toBe('2026-10-20T01:00:00.000Z');
    expectLearnError(() => repo.updateMetadata(newId(), {}), 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    repo.trash([itemId]);
    expectLearnError(() => repo.updateMetadata(itemId, {}), 'NOT_FOUND', '항목을 찾을 수 없습니다.');
  });

  it('rejects invalid metadata or titles, and unknown or trashed items, leaving the row unchanged', () => {
    const { itemId } = seedItem(db, { title: 'keep' });
    const bad = [
      { url: 'ftp://example.org' }, { date: '2021-13' }, { creators: [{ name: '', role: 'author' }] },
      { creators: [{ name: 'x', role: 'singer' }] }, { abstract: 'x'.repeat(10_001) },
    ];
    for (const metadata of bad) {
      expectLearnError(() => repo.updateMetadata(itemId, { metadata: metadata as never }), 'VALIDATION_FAILED', '메타데이터');
    }
    for (const title of ['   ', '', 'x'.repeat(501)]) {
      expectLearnError(() => repo.updateMetadata(itemId, { title }), 'VALIDATION_FAILED', '제목');
    }
    expect(repo.getItem(itemId)).toMatchObject({ title: 'keep', creators: [] });
    expect((db.prepare('SELECT metadata_json FROM items WHERE id = ?').get(itemId) as { metadata_json: string }).metadata_json).toBe('{}');

    expectLearnError(() => repo.updateMetadata(newId(), { title: 'x' }), 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    repo.trash([itemId]);
    expectLearnError(() => repo.updateMetadata(itemId, { title: 'x' }), 'NOT_FOUND', '항목을 찾을 수 없습니다.');
  });

  it('carries the publisher on the list row; corrupt or invalid metadata reads as none', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = seedItem(db);
    const b = seedItem(db);
    const c = seedItem(db);
    repo.updateMetadata(a.itemId, { metadata: { creators: [], publisher: '분자생물학회' } });
    repo.updateMetadata(b.itemId, { metadata: { creators: [], publisher: '' } });
    db.prepare(`UPDATE items SET metadata_json = '{"publisher":' WHERE id = ?`).run(c.itemId);
    const byId = new Map(repo.listItems().map((i) => [i.id, i]));
    expect(byId.get(a.itemId)!.publisher).toBe('분자생물학회');
    expect(byId.get(b.itemId)!.publisher).toBeNull();
    expect(byId.get(c.itemId)!.publisher).toBeNull(); // the list still reads (json_extract would throw here)
    expect(repo.getItem(a.itemId)!.publisher).toBe('분자생물학회');
    expect(warn).toHaveBeenCalledWith('METADATA_CORRUPT_JSON');
  });

  it('searchTexts: abstracts and memos of live items that have one, never corrupt or trashed rows', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const both = seedItem(db);
    const memo = seedItem(db);
    const none = seedItem(db);
    const trashed = seedItem(db);
    const corrupt = seedItem(db);
    repo.updateMetadata(both.itemId, { metadata: { creators: [], abstract: '수용체가 신호를 증폭합니다.', extra: '시험 범위' } });
    repo.updateMetadata(memo.itemId, { metadata: { creators: [], extra: '다시 읽기' } });
    repo.updateMetadata(none.itemId, { metadata: { creators: [], publisher: 'MIT', abstract: '' } });
    repo.updateMetadata(trashed.itemId, { metadata: { creators: [], abstract: 'gone' } });
    repo.trash([trashed.itemId]);
    db.prepare(`UPDATE items SET metadata_json = '{"abstract":' WHERE id = ?`).run(corrupt.itemId);
    const texts = repo.searchTexts();
    expect(texts.sort((x, y) => x.id.localeCompare(y.id))).toEqual(
      [
        { id: both.itemId, abstract: '수용체가 신호를 증폭합니다.', extra: '시험 범위' },
        { id: memo.itemId, abstract: null, extra: '다시 읽기' },
      ].sort((x, y) => x.id.localeCompare(y.id)),
    );
  });

  it('searchTexts: the abstract and the memo are cut at 4,000 characters each, shorter ones are left alone (spec 7.1)', () => {
    const long = seedItem(db);
    const short = seedItem(db);
    repo.updateMetadata(long.itemId, { metadata: { creators: [], abstract: `${'가'.repeat(4000)}첫째 이후`, extra: `${'나'.repeat(4500)}둘째 이후` } });
    repo.updateMetadata(short.itemId, { metadata: { creators: [], abstract: '짧은 초록', extra: '짧은 메모' } });
    const byId = new Map(repo.searchTexts().map((t) => [t.id, t]));
    expect(byId.get(long.itemId)).toEqual({ id: long.itemId, abstract: '가'.repeat(4000), extra: '나'.repeat(4000) });
    expect(byId.get(short.itemId)).toEqual({ id: short.itemId, abstract: '짧은 초록', extra: '짧은 메모' });
  });

  it('degrades corrupt stored metadata to empty without failing the list', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { itemId } = seedItem(db);
    db.prepare(`UPDATE items SET metadata_json = '{"creators":' WHERE id = ?`).run(itemId);
    expect(repo.listItems()[0]).toMatchObject({ id: itemId, creators: [], year: null });
    expect(warn).toHaveBeenCalledWith('METADATA_CORRUPT_JSON');
  });

  it('reflects the reading position in listItems and getItem; tags are not on the item (the organize snapshot has them)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T01:00:00.000Z'));
    const a = seedItem(db);
    const b = seedItem(db);
    const tags = new TagsRepository(db);
    const t1 = tags.create('t1');
    const t2 = tags.create('t2');
    tags.assign(t1.id, [a.itemId, b.itemId]);
    tags.assign(t2.id, [a.itemId]);
    vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
    new ReadingRepository(db).save({ itemId: a.itemId, revisionId: a.revisionId, locator: { kind: 'pdf', pageIndex: 4 }, progress: 0.25 });

    const byId = new Map(repo.listItems().map((i) => [i.id, i]));
    expect(byId.get(a.itemId)).toMatchObject({ progress: 0.25, openedAt: '2026-10-20T03:00:00.000Z' });
    expect(byId.get(b.itemId)).toMatchObject({ progress: null, openedAt: null });
    expect(byId.get(a.itemId)).not.toHaveProperty('tagIds');
    expect(repo.getItem(a.itemId)).toEqual(byId.get(a.itemId));
    expect(repo.getItem(b.itemId)).toEqual(byId.get(b.itemId));
  });

  it('returns item detail with file info, metadata, tags and live collections', () => {
    const { itemId, asset } = seedItem(db, { mode: 'linked', sha: 'c'.repeat(64) });
    const tag = new TagsRepository(db).create('중요');
    new TagsRepository(db).assign(tag.id, [itemId]);
    const cols = new CollectionsRepository(db);
    const live = cols.create({ name: '강의' });
    const gone = cols.create({ name: '옛것' });
    cols.addItems(live.id, [itemId]);
    cols.addItems(gone.id, [itemId]);
    cols.softDelete(gone.id);
    repo.updateMetadata(itemId, { metadata: { creators: [{ name: 'Kim', role: 'author' }], date: '2019' } });

    const detail = repo.getItemDetail(itemId);
    expect(detail.item).toEqual(repo.getItem(itemId));
    expect(detail.metadata).toEqual({ creators: [{ name: 'Kim', role: 'author' }], date: '2019' });
    expect(detail.file).toEqual({
      originalName: 'lecture.pdf', mime: 'application/pdf', size: 1234, storageMode: 'linked',
      externalPath: asset.externalPath, sha256: 'c'.repeat(64), availability: 'available',
    });
    expect(detail.tags).toEqual([{ id: tag.id, name: '중요', color: null, position: null, itemCount: 1 }]);
    expect(detail.collections.map((c) => [c.id, c.itemCount])).toEqual([[live.id, 1]]);
    expect(detail.text).toEqual({ state: 'pending' });

    expectLearnError(() => repo.getItemDetail(newId()), 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    repo.trash([itemId]);
    // The trash view's read-only panel reads it too (M6 Task 6, Q-6b).
    expect(repo.getItemDetail(itemId).item.id).toBe(itemId);
  });

  it('gives a PDF its body state and anything else null', () => {
    const pdf = seedItem(db);
    const video = seedItem(db, { type: 'video' });
    const image = seedItem(db, { type: 'image' });
    new TextRepository(db).backfill('2026-11-01T00:00:00.000Z');
    expect(repo.getItemDetail(pdf.itemId).text).toEqual({ state: 'pending' });
    expect(repo.getItemDetail(video.itemId).text).toBeNull();
    expect(repo.getItemDetail(image.itemId).text).toBeNull();
  });

  it('trashes and restores items, listing the trash most recently deleted first', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T01:00:00.000Z'));
    const [a, b, c] = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    const tag = new TagsRepository(db).create('t');
    new TagsRepository(db).assign(tag.id, [a]);

    vi.setSystemTime(new Date('2026-10-20T02:00:00.000Z'));
    expect(repo.trash([a])).toBe(1);
    vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
    expect(repo.trash([b, a, newId()])).toBe(1); // a is already trashed, the unknown id is ignored

    expect(repo.listItems().map((i) => i.id)).toEqual([c]);
    expect(repo.getItem(a)).toBeUndefined();
    const trash = repo.trashView().items;
    expect(trash.map((i) => [i.id, i.deletedAt])).toEqual([[b, '2026-10-20T03:00:00.000Z'], [a, '2026-10-20T02:00:00.000Z']]);
    expect(trash[1]).toMatchObject({ id: a });
    expect(trash[1]).not.toHaveProperty('tagIds');
    expect((db.prepare('SELECT deleted_at FROM items WHERE id = ?').get(a) as { deleted_at: string }).deleted_at).toBe('2026-10-20T02:00:00.000Z');
    expect(repo.counts().items).toBe(1);

    expect(repo.restore([a, c, newId()])).toBe(1); // only a was in the trash
    expect(repo.trashView().items.map((i) => i.id)).toEqual([b]);
    expect(repo.getItem(a)).toMatchObject({ id: a });
    expect(repo.listItems().map((i) => i.id).sort()).toEqual([a, c].sort());
  });

  it('findItem reads an item in the trash as well as a live one, and nothing once it is gone', () => {
    const { itemId } = seedItem(db, { title: '휴지통의 자료' });
    repo.trash([itemId]);
    expect(repo.getItem(itemId)).toBeUndefined();
    expect(repo.findItem(itemId)).toMatchObject({ id: itemId, title: '휴지통의 자료' });
    repo.restore([itemId]);
    expect(repo.findItem(itemId)).toEqual(repo.getItem(itemId));
    expect(repo.findItem(newId())).toBeUndefined();
  });

  it('trashChanged / restoreChanged report exactly the items that moved, each once', () => {
    const [a, b] = [seedItem(db).itemId, seedItem(db).itemId];
    expect(repo.trashChanged([a, a, newId()])).toEqual([a]);
    expect(repo.trashChanged([b, a])).toEqual([b]);
    expect(repo.trashChanged([a, b])).toEqual([]);
    expect(repo.restoreChanged([b, b, newId()])).toEqual([b]);
    expect(repo.restoreChanged([a, b])).toEqual([a]);
    expect(repo.restoreChanged([a, b])).toEqual([]);
  });

  it('groups non-trashed items that share content (same sha256) across assets', () => {
    const SHA_D = 'd'.repeat(64);
    const first = seedItem(db, { sha: SHA_A });
    const second = seedItem(db, { reuseAsset: first.asset }); // same managed asset
    const linked = seedItem(db, { sha: SHA_A, mode: 'linked' }); // same content, separate linked asset
    seedItem(db, { sha: SHA_B }); // unique
    const d1 = seedItem(db, { sha: SHA_D });
    const d2 = seedItem(db, { reuseAsset: d1.asset });
    expect(repo.duplicateGroups()).toEqual([
      { sha256: SHA_A, itemIds: keepOrder(db, [first.itemId, second.itemId, linked.itemId]) },
      { sha256: SHA_D, itemIds: keepOrder(db, [d1.itemId, d2.itemId]) },
    ]);
    repo.trash([d2.itemId]);
    expect(repo.duplicateGroups()).toEqual([{ sha256: SHA_A, itemIds: keepOrder(db, [first.itemId, second.itemId, linked.itemId]) }]);
  });

  it('counts every backed-up table', () => {
    const { itemId, revisionId } = seedItem(db);
    const tags = new TagsRepository(db);
    tags.assign(tags.create('t').id, [itemId]);
    const cols = new CollectionsRepository(db);
    cols.addItems(cols.create({ name: 'c' }).id, [itemId]);
    new ReadingRepository(db).save({ itemId, revisionId, locator: { kind: 'pdf', pageIndex: 0 }, progress: null });
    expect(repo.counts()).toEqual({
      items: 1, assets: 1, revisions: 1, collections: 1, collectionItems: 1, tags: 1, itemTags: 1, readingPositions: 1, trashedItems: 0, trashedCollections: 0, conversations: 0, messages: 0, messageSources: 0, messageImages: 0, paragraphs: 0, conversationMaterials: 0, subtitleTracks: 0, annotations: 0, annotationImages: 0, cards: 0, messageProposals: 0,
    });
  });

  it('counts the annotations that are not deleted (trashed items\' too), their pictures, the cards and the proposals of live sessions; liveAnnotations leaves the trash out', () => {
    const live = seedItem(db);
    const gone = seedItem(db);
    const T = '2026-12-02T09:00:00.000Z';
    const anchor = (rev: string) => {
      const id = newId();
      db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(id, rev);
      return id;
    };
    const note = (it: { itemId: string; revisionId: string }, type: string, deleted: string | null = null) => {
      const id = newId();
      db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, 1, '{}', ?, ?, ?, ?)`).run(id, it.itemId, anchor(it.revisionId), type, newId(), T, T, deleted);
      return id;
    };
    const pic = (id: string) => db.prepare(`INSERT INTO annotation_images (annotation_id, mime, width, height, bytes, sha256, created_at) VALUES (?, 'image/jpeg', 2, 2, x'ff', ?, ?)`).run(id, 'a'.repeat(64), T);
    note(live, 'note');
    pic(note(live, 'frame'));
    note(live, 'note', T); // deleted
    pic(note(gone, 'frame', T)); // deleted with its picture
    note(gone, 'note');
    db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'check', 'q', 'a', ?, ?, ?)`).run(newId(), live.itemId, anchor(live.revisionId), newId(), T, T);
    db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, 'check', 'q', 'a', ?, ?, ?, ?)`).run(newId(), live.itemId, anchor(live.revisionId), newId(), T, T, T);
    const conv = new ConversationsRepository(db);
    const turn = (conversationId: string | null) => conv.beginTurn({ conversationId, itemId: live.itemId, revisionId: live.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [], user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: T });
    const kept = turn(null);
    const dropped = turn(null);
    for (const t of [kept, dropped]) db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, place_json, label, body_json, created_at) VALUES (?, 0, 'note', '{}', 'x', '{}', ?)`).run(t.userMessageId, T);
    conv.remove(dropped.conversationId, T);
    expect(repo.counts()).toMatchObject({ annotations: 3, annotationImages: 1, cards: 1, messageProposals: 1 });
    expect(repo.liveAnnotations()).toBe(3);
    repo.trash([gone.itemId]);
    expect(repo.counts().annotations).toBe(3); // a trashed item's notes come back with it
    expect(repo.liveAnnotations()).toBe(2);
    repo.trash([live.itemId]);
    expect(repo.liveAnnotations()).toBe(0);
  });

  it('counts the conversations that are not deleted, their messages and their sources', () => {
    const s = seedItem(db);
    const conv = new ConversationsRepository(db);
    const turn = (text: string) => conv.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, user: { kind: 'question', text, sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: '2026-11-10T09:31:00.000Z' });
    const kept = turn('kept');
    conv.finishTurn(kept.tutorMessageId, { status: 'complete', text: 'A', stopReason: 'end_turn', errorCode: null, verified: [{ kind: 'page', key: 'A', revisionId: s.revisionId, pageIndex: 1, para: null, chunkId: null, label: '2쪽' }] }, '2026-11-10T09:31:00.000Z');
    conv.remove(turn('gone').conversationId, '2026-11-10T09:31:00.000Z');
    expect(repo.counts()).toMatchObject({ conversations: 1, messages: 2, messageSources: 1 });
  });

  it('counts the images of attached frames of the sessions that are not deleted', () => {
    const s = seedItem(db, { type: 'video' });
    const conv = new ConversationsRepository(db);
    const image = { width: 64, height: 36, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), sha256: 'f'.repeat(64) };
    const turn = (ms: number) => conv.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'time', ms },
      user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true },
        passages: [{ kind: 'frame', key: 'A', revisionId: s.revisionId, atMs: ms, decoded: { width: 64, height: 36 }, image, label: '0:01', question: null }] },
      now: '2026-11-10T09:31:00.000Z' });
    turn(1000);
    expect(repo.counts().messageImages).toBe(1);
    conv.remove(turn(2000).conversationId, '2026-11-10T09:31:00.000Z');
    expect(repo.counts().messageImages).toBe(1);
  });

  it('counts the material rows of the sessions that are not deleted, without the ones taken out of a session', () => {
    const a = seedItem(db); const b = seedItem(db); const c = seedItem(db);
    const conv = new ConversationsRepository(db);
    const turn = (materials: Array<{ itemId: string; title: string }>) => conv.beginTurn({ conversationId: null, itemId: a.itemId, revisionId: a.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials,
      user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: '2026-11-10T09:31:00.000Z' });
    expect(repo.counts().conversationMaterials).toBe(0);
    const kept = turn([{ itemId: b.itemId, title: 'b' }, { itemId: c.itemId, title: 'c' }]);
    expect(repo.counts().conversationMaterials).toBe(3);
    conv.removeMaterial(kept.conversationId, 'C', '2026-11-10T09:32:00.000Z');
    expect(repo.counts().conversationMaterials).toBe(2);
    conv.remove(turn([{ itemId: b.itemId, title: 'b' }]).conversationId, '2026-11-10T09:33:00.000Z');
    expect(repo.counts().conversationMaterials).toBe(2);
  });

  it('counts the paragraphs of the page texts', () => {
    const s = seedItem(db);
    db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, ?)').run(s.asset.sha256, 'aaaa bbbb');
    expect(repo.counts().paragraphs).toBe(0); // positive control: the field is there before any
    const add = db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, 0, ?, ?, ?, 'pdf-para-1')`);
    add.run(s.asset.sha256, 0, 0, 4);
    add.run(s.asset.sha256, 1, 5, 9);
    expect(repo.counts().paragraphs).toBe(2);
  });

  it('counts the trash apart: the items and collections in it, which the live counts leave out (spec 8.3)', () => {
    seedItem(db, { title: 'kept' });
    const gone = seedItem(db, { title: 'gone' });
    const cols = new CollectionsRepository(db);
    const parent = cols.create({ name: 'p' });
    cols.create({ name: 'child', parentId: parent.id });
    repo.trash([gone.itemId]);
    cols.softDelete(parent.id);
    expect(repo.counts()).toMatchObject({ items: 1, trashedItems: 1, collections: 0, trashedCollections: 2 });
  });

  it('itemCountsByAsset: how many items, the trash too, have each asset as their original', () => {
    const a = seedItem(db, { title: 'a' });
    seedItem(db, { title: 'twin', reuseAsset: a.asset });
    const b = seedItem(db, { title: 'b' });
    repo.trash([b.itemId]);
    expect(Object.fromEntries(repo.itemCountsByAsset())).toEqual({ [a.asset.id]: 2, [b.asset.id]: 1 });
  });
  it('originalItemsOf: the items, the trash\'s too, whose original file is one of the assets — live ones first, each in the order it came in', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-30T01:00:00.000Z'));
    const a = seedItem(db, { title: 'a-first' });
    vi.setSystemTime(new Date('2026-10-30T02:00:00.000Z'));
    const twin = seedItem(db, { title: 'a-twin', reuseAsset: a.asset });
    const b = seedItem(db, { title: 'b' });
    seedItem(db, { title: 'untouched' });
    repo.trash([a.itemId]);
    expect(repo.originalItemsOf([a.asset.id, b.asset.id, a.asset.id])).toEqual([
      { assetId: a.asset.id, itemId: twin.itemId, title: 'a-twin', trashed: false },
      { assetId: b.asset.id, itemId: b.itemId, title: 'b', trashed: false },
      { assetId: a.asset.id, itemId: a.itemId, title: 'a-first', trashed: true },
    ]);
    expect(repo.originalItemsOf([])).toEqual([]);
  });
});

describe('LibraryRepository.insertItemsForAsset (E2E seeding only, P-22)', () => {
  const rowsFor = (a: AssetRow, revisionId: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: newId(),
      type: 'pdf' as const,
      title: `seeded ${i}`,
      createdAt: `2026-10-01T00:00:0${i}.000Z`,
      metadataJson: JSON.stringify({ creators: [{ name: `저자 ${i}`, role: 'author' }], date: String(2000 + i) }),
      assetId: a.id,
      revisionId,
    }));

  it('adds items that share the source asset and its revision, with their creators and year, in one go', () => {
    const src = seedItem(db, { title: 'source' });
    repo.insertItemsForAsset(rowsFor(src.asset, src.revisionId, 3));
    const seeded = repo.listItems().filter((i) => i.title.startsWith('seeded'));
    expect(seeded.map((i) => i.title)).toEqual(['seeded 2', 'seeded 1', 'seeded 0']); // created_at DESC
    for (const i of seeded) expect([i.assetId, i.revisionId, i.availability]).toEqual([src.asset.id, src.revisionId, 'available']);
    expect(seeded.at(-1)).toMatchObject({ creators: ['저자 0'], year: 2000, updatedAt: '2026-10-01T00:00:00.000Z' });
    expect(repo.counts()).toMatchObject({ items: 4, assets: 1, revisions: 1 });
  });

  it('writes nothing when a row names another asset\'s revision or carries metadata outside schema v1', () => {
    const src = seedItem(db, { title: 'source' });
    const other = seedItem(db, { title: 'other' });
    const foreign = rowsFor(src.asset, src.revisionId, 2);
    foreign[1] = { ...foreign[1]!, revisionId: other.revisionId };
    expect(() => repo.insertItemsForAsset(foreign)).toThrow(/revision/);
    const invalid = rowsFor(src.asset, src.revisionId, 2);
    invalid[1] = { ...invalid[1]!, metadataJson: JSON.stringify({ date: 'soon' }) };
    expect(() => repo.insertItemsForAsset(invalid)).toThrow(/metadata/);
    expect(repo.counts().items).toBe(2);
  });
});

describe('LibraryRepository.getItems', () => {
  it('answers the live items among the ids, once each, in the order asked', () => {
    const [a, b, c] = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    repo.trash([b]);
    const unknown = newId();
    expect(repo.getItems([c, unknown, a, b, c]).map((i) => i.id)).toEqual([c, a]); // unknown and trashed are skipped, c once
    expect(repo.getItems([])).toEqual([]);
    expect(repo.getItems([a])[0]).toEqual(repo.getItem(a));
  });

  it('asks the database 500 ids at a time, however many it is given', () => {
    const real = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    const filler = Array.from({ length: 1200 }, () => newId());
    // One real id in each of the three chunks (positions 0, 600 and 1202 of 1203).
    const asked = [real[0]!, ...filler.slice(0, 599), real[1]!, ...filler.slice(599), real[2]!];
    expect(asked).toHaveLength(1203);
    const prepare = vi.spyOn(db, 'prepare');
    try {
      expect(repo.getItems(asked).map((i) => i.id)).toEqual(real);
      const variables = prepare.mock.calls.map(([sql]) => (String(sql).match(/\?/g) ?? []).length).filter((n) => n > 0);
      expect(variables).toEqual([500, 500, 203]);
    } finally {
      prepare.mockRestore();
    }
  });
});

describe('LibraryRepository.insertImported into a collection', () => {
  const filed = (collectionId: string, itemId: string) =>
    db.prepare('SELECT added_at FROM collection_items WHERE collection_id = ? AND item_id = ?').get(collectionId, itemId) as { added_at: string } | undefined;

  it('files the item in the collection in the same transaction and says so', () => {
    const coll = new CollectionsRepository(db).create({ name: '강의' });
    const rec = { ...record(asset(SHA_A, 'managed')), collectionId: coll.id };
    expect(repo.insertImported(rec)).toBe(true);
    expect(filed(coll.id, rec.item.id)).toEqual({ added_at: rec.item.createdAt });
    expect(new CollectionsRepository(db).get(coll.id)).toMatchObject({ itemCount: 1 });
  });

  it('imports anyway, with no membership, when the collection was deleted meanwhile or never existed', () => {
    const cols = new CollectionsRepository(db);
    const gone = cols.create({ name: '지운 것' });
    cols.softDelete(gone.id);
    const one = { ...record(asset(SHA_A, 'managed')), collectionId: gone.id };
    expect(repo.insertImported(one)).toBe(false);
    expect(repo.getItem(one.item.id)).toMatchObject({ id: one.item.id });
    const two = { ...record(asset(SHA_B, 'managed')), collectionId: newId() };
    expect(repo.insertImported(two)).toBe(false);
    expect(repo.getItem(two.item.id)).toMatchObject({ id: two.item.id });
    expect(repo.counts().collectionItems).toBe(0);
  });

  it('files nothing without a collection (absent or null)', () => {
    expect(repo.insertImported(record(asset(SHA_A, 'managed')))).toBe(false);
    expect(repo.insertImported({ ...record(asset(SHA_B, 'managed')), collectionId: null })).toBe(false);
    expect(repo.counts()).toMatchObject({ items: 2, collectionItems: 0 });
  });
});

describe('LibraryRepository.targetFacts', () => {
  it('answers the storage mode and availability of the live items among the ids, once each, in the order asked', () => {
    const [a, b, c] = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    repo.trash([b]);
    const facts = repo.targetFacts([c, newId(), a, b, c]);
    expect(facts.map((f) => f.id)).toEqual([c, a]);
    expect(facts[0]).toEqual({ id: c, storageMode: repo.getItem(c)!.storageMode, availability: repo.getItem(c)!.availability });
    expect(repo.targetFacts([])).toEqual([]);
  });

  it('asks the database 500 ids at a time', () => {
    const real = [seedItem(db).itemId, seedItem(db).itemId];
    const asked = [real[0]!, ...Array.from({ length: 700 }, () => newId()), real[1]!];
    const prepare = vi.spyOn(db, 'prepare');
    try {
      expect(repo.targetFacts(asked).map((f) => f.id)).toEqual(real);
      expect(prepare.mock.calls.map(([sql]) => (String(sql).match(/\?/g) ?? []).length).filter((n) => n > 0)).toEqual([500, 202]);
    } finally {
      prepare.mockRestore();
    }
  });
});
