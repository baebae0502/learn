import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId } from '@learn/domain';
import { CollectionsRepository, ConversationsRepository, LibraryRepository, SubtitlesRepository, TagsRepository, TextRepository, purgeTrash, readOrganizeSnapshot, trashCount, type Db } from '../src/index';
import { freshDb, seedItem } from './fixtures';

let db: Db;
let repo: LibraryRepository;
let collections: CollectionsRepository;
beforeEach(() => {
  db = freshDb();
  repo = new LibraryRepository(db);
  collections = new CollectionsRepository(db);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-31T01:00:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n;
const exists = (table: string, id: string) => count(`SELECT COUNT(*) AS n FROM ${table} WHERE id = ?`, id) === 1;
/** An extract job for the asset's sha, as the importer queues one. */
const queueJob = (sha: string) =>
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'queued', '{}', ?, ?)`)
    .run(newId(), `extract:${sha}:text-v0`, '2026-10-31T00:00:00.000Z', '2026-10-31T00:00:00.000Z');
/** A note on the asset's first revision: an anchor and an annotation on it (v9 shape). */
function annotate(itemId: string, revisionId: string): { anchorId: string; annotationId: string } {
  const anchorId = newId();
  const annotationId = newId();
  db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(anchorId, revisionId);
  db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`)
    .run(annotationId, itemId, anchorId, newId(), '2026-10-31T00:00:00.000Z', '2026-10-31T00:00:00.000Z');
  return { anchorId, annotationId };
}

describe('the trash view (spec 4.3)', () => {
  it('lists the trashed items with when they went, most recent first, and nothing live', () => {
    const [a, b, c] = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    repo.trash([a]);
    at('2026-10-31T02:00:00.000Z');
    repo.trash([b]);
    const view = repo.trashView();
    expect(view.items.map((i) => [i.id, i.deletedAt])).toEqual([[b, '2026-10-31T02:00:00.000Z'], [a, '2026-10-31T01:00:00.000Z']]);
    expect(view.items[0]).toMatchObject({ id: b, type: 'pdf', storageMode: 'managed' });
    expect(view.items.map((i) => i.id)).not.toContain(c);
    expect(repo.getItem(c)).not.toHaveProperty('deletedAt'); // the live row is the LibraryItem it was
  });

  it('shows a trashed collection as one row with the sub-collections trashed with it; one trashed on its own is a row of its own', () => {
    const bio = collections.create({ name: '분자생물학' }).id;
    const ch6 = collections.create({ name: '6장', parentId: bio }).id;
    const lab = collections.create({ name: '실험', parentId: ch6 }).id;
    const notes = collections.create({ name: '노트', parentId: bio }).id;
    const [x, y, z] = [seedItem(db).itemId, seedItem(db).itemId, seedItem(db).itemId];
    collections.addItems(ch6, [x, y]);
    collections.addItems(lab, [y, z]);
    collections.addItems(notes, [x]);
    repo.trash([z]); // a trashed member is not counted
    collections.softDelete(notes); // on its own, first
    at('2026-10-31T02:00:00.000Z');
    collections.softDelete(bio); // bio, 6장, 실험 together; 노트 keeps its own stamp

    const rows = repo.trashView().collections;
    expect(rows).toEqual([
      { id: bio, name: '분자생물학', parentId: null, deletedAt: '2026-10-31T02:00:00.000Z', childCount: 2, itemCount: 2 },
      { id: notes, name: '노트', parentId: bio, deletedAt: '2026-10-31T01:00:00.001Z', childCount: 0, itemCount: 1 },
    ]);
    expect(trashCount(db)).toBe(3); // the two rows and the item z
    expect(readOrganizeSnapshot(db).trashCount).toBe(3);
  });

  it('a collection under a live parent is a row; the count is zero once nothing is in the trash', () => {
    const bio = collections.create({ name: '분자생물학' }).id;
    const ch6 = collections.create({ name: '6장', parentId: bio }).id;
    expect(trashCount(db)).toBe(0);
    collections.softDelete(ch6);
    expect(repo.trashView().collections.map((c) => [c.id, c.parentId])).toEqual([[ch6, bio]]);
    expect(trashCount(db)).toBe(1);
    collections.restore(ch6);
    expect(repo.trashView()).toEqual({ collections: [], items: [], members: {}, tagged: {} });
    expect(readOrganizeSnapshot(db).trashCount).toBe(0);
  });
});

describe('purge (spec 4.5, ADR-0006)', () => {
  it('removes a trashed item and its memberships, tags and position; the asset goes once no item uses it', () => {
    const first = seedItem(db);
    const coll = collections.create({ name: '강의' }).id;
    const tags = new TagsRepository(db);
    const tag = tags.create('중요').id;
    collections.addItems(coll, [first.itemId]);
    tags.assign(tag, [first.itemId]);
    db.prepare(`INSERT INTO reading_positions (item_id, revision_id, locator_json, progress, opened_at, updated_at) VALUES (?, ?, '{}', 0.5, ?, ?)`)
      .run(first.itemId, first.revisionId, '2026-10-31T00:00:00.000Z', '2026-10-31T00:00:00.000Z');
    queueJob(first.asset.sha256);
    repo.trash([first.itemId]);

    const result = repo.purge({ itemIds: [first.itemId], collectionIds: [] });
    expect(result).toEqual({
      itemIds: [first.itemId],
      collectionIds: [],
      assets: [{ id: first.asset.id, storageMode: 'managed', relativePath: first.asset.relativePath, size: 1234 }],
      conversationIds: [],
    });
    expect(exists('items', first.itemId)).toBe(false);
    expect(exists('assets', first.asset.id)).toBe(false);
    expect(exists('source_revisions', first.revisionId)).toBe(false);
    expect(count('SELECT COUNT(*) AS n FROM collection_items')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM item_tags')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM reading_positions')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM jobs')).toBe(0);
    expect(exists('collections', coll) && exists('tags', tag)).toBe(true); // the collection and the tag stay
  });

  it('keeps a shared asset while another item uses it — a trashed one too — and lets it go with the last', () => {
    const first = seedItem(db);
    const live = seedItem(db, { reuseAsset: first.asset });
    const trashed = seedItem(db, { reuseAsset: first.asset });
    queueJob(first.asset.sha256);
    repo.trash([first.itemId, trashed.itemId]);

    expect(repo.purge({ itemIds: [first.itemId], collectionIds: [] })).toEqual({ itemIds: [first.itemId], collectionIds: [], assets: [], conversationIds: [] });
    expect(exists('assets', first.asset.id)).toBe(true);
    repo.trash([live.itemId]);
    expect(repo.purge({ itemIds: [live.itemId], collectionIds: [] }).assets).toEqual([]); // the trashed one still uses it
    expect(exists('assets', first.asset.id)).toBe(true);
    expect(count('SELECT COUNT(*) AS n FROM jobs')).toBe(1);

    expect(repo.purge({ itemIds: [trashed.itemId], collectionIds: [] }).assets.map((a) => a.id)).toEqual([first.asset.id]);
    expect(count('SELECT COUNT(*) AS n FROM jobs')).toBe(0);
  });

  it('keeps the jobs of a sha while another asset row of it remains (a linked copy of the same bytes)', () => {
    const managed = seedItem(db, { sha: 'e'.repeat(64) });
    const linked = seedItem(db, { sha: 'e'.repeat(64), mode: 'linked' });
    queueJob('e'.repeat(64));
    repo.trash([managed.itemId]);
    expect(repo.purge({ itemIds: [managed.itemId], collectionIds: [] }).assets.map((a) => a.storageMode)).toEqual(['managed']);
    expect(count('SELECT COUNT(*) AS n FROM jobs')).toBe(1);
    repo.trash([linked.itemId]);
    expect(repo.purge({ itemIds: [linked.itemId], collectionIds: [] }).assets).toEqual([
      { id: linked.asset.id, storageMode: 'linked', relativePath: null, size: 1234 },
    ]);
    expect(count('SELECT COUNT(*) AS n FROM jobs')).toBe(0);
  });

  it('a linked asset never names a file to remove, and a managed path another row still holds is kept', () => {
    const linked = seedItem(db, { mode: 'linked' });
    const managed = seedItem(db);
    // A second row naming the same managed path (a library written by hand or by a broken build): the file stays.
    db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, original_name, mime, size, availability, created_at)
                VALUES (?, ?, 'managed', ?, 'x.pdf', 'application/pdf', 1, 'available', ?)`).run(newId(), 'f'.repeat(64), managed.asset.relativePath, '2026-10-31T00:00:00.000Z');
    repo.trash([linked.itemId, managed.itemId]);
    const { assets } = repo.purge({ itemIds: [linked.itemId, managed.itemId], collectionIds: [] });
    expect(assets).toEqual([
      { id: linked.asset.id, storageMode: 'linked', relativePath: null, size: 1234 },
      { id: managed.asset.id, storageMode: 'managed', relativePath: null, size: 1234 },
    ]);
  });

  it('removes the notes of a revision before the revision and the asset (anchors and annotations, ADR-0006)', () => {
    const first = seedItem(db);
    const { anchorId, annotationId } = annotate(first.itemId, first.revisionId);
    repo.trash([first.itemId]);
    expect(repo.purge({ itemIds: [first.itemId], collectionIds: [] }).assets).toHaveLength(1);
    expect(exists('anchors', anchorId) || exists('annotations', annotationId)).toBe(false);
  });

  it('is a no-op for live and unknown ids: nothing is removed, nothing is reported', () => {
    const live = seedItem(db);
    const coll = collections.create({ name: '강의' }).id;
    expect(repo.purge({ itemIds: [live.itemId, newId()], collectionIds: [coll, newId()] })).toEqual({ itemIds: [], collectionIds: [], assets: [], conversationIds: [] });
    expect(repo.getItem(live.itemId)).toMatchObject({ id: live.itemId });
    expect(collections.get(coll)).toMatchObject({ id: coll });
  });

  it('a collection row goes with the sub-collections trashed with it and their memberships; the items stay', () => {
    const bio = collections.create({ name: '분자생물학' }).id;
    const ch6 = collections.create({ name: '6장', parentId: bio }).id;
    const lab = collections.create({ name: '실험', parentId: ch6 }).id;
    const x = seedItem(db).itemId;
    collections.addItems(lab, [x]);
    collections.softDelete(bio);
    expect(repo.purge({ itemIds: [], collectionIds: [ch6] }).collectionIds).toEqual([]); // part of a row, not a row
    expect(repo.purge({ itemIds: [], collectionIds: [bio] })).toEqual({ itemIds: [], collectionIds: [bio, ch6, lab], assets: [], conversationIds: [] });
    expect([bio, ch6, lab].some((id) => exists('collections', id))).toBe(false);
    expect(count('SELECT COUNT(*) AS n FROM collection_items')).toBe(0);
    expect(repo.getItem(x)).toMatchObject({ id: x });
    expect(trashCount(db)).toBe(0);
  });

  it('a sub-collection trashed on its own is a row of its own: it stays when its parent\'s row goes, at the top level', () => {
    const bio = collections.create({ name: '분자생물학' }).id;
    const notes = collections.create({ name: '노트', parentId: bio }).id;
    const old = collections.create({ name: '옛 자료', parentId: notes }).id;
    collections.softDelete(notes); // 노트 and 옛 자료 together
    at('2026-10-31T02:00:00.000Z');
    collections.softDelete(bio);
    expect(repo.purge({ itemIds: [], collectionIds: [bio] }).collectionIds).toEqual([bio]);
    expect(repo.trashView().collections).toEqual([
      { id: notes, name: '노트', parentId: null, deletedAt: '2026-10-31T01:00:00.000Z', childCount: 1, itemCount: 0 },
    ]);
    expect(collections.restoreChanged(notes).changed).toBe(true);
    expect(collections.list().map((c) => [c.id, c.parentId])).toEqual([[notes, null], [old, notes]]);
  });

  it('removes items and collection rows asked together in one transaction: a failure leaves everything', () => {
    const a = seedItem(db);
    const coll = collections.create({ name: '강의' }).id;
    collections.softDelete(coll);
    repo.trash([a.itemId]);
    // A revision of another asset that names this asset's revision as its parent: the revision cannot go, so nothing does.
    const other = seedItem(db);
    db.prepare('UPDATE source_revisions SET parent_revision_id = ? WHERE id = ?').run(a.revisionId, other.revisionId);
    expect(() => repo.purge({ itemIds: [a.itemId], collectionIds: [coll] })).toThrow(/FOREIGN KEY/);
    expect(exists('items', a.itemId) && exists('assets', a.asset.id) && exists('collections', coll)).toBe(true);
    expect(trashCount(db)).toBe(2);
  });
});

describe('emptyTrash', () => {
  it('removes every trashed item and collection, and nothing live', () => {
    const live = seedItem(db);
    const [a, b] = [seedItem(db), seedItem(db, { reuseAsset: live.asset })];
    const keep = collections.create({ name: '남김' }).id;
    const bio = collections.create({ name: '분자생물학' }).id;
    const notes = collections.create({ name: '노트', parentId: bio }).id;
    collections.softDelete(notes);
    at('2026-10-31T02:00:00.000Z');
    collections.softDelete(bio);
    repo.trash([a.itemId, b.itemId]);

    const result = repo.emptyTrash();
    expect(result.itemIds.sort()).toEqual([a.itemId, b.itemId].sort());
    expect(result.collectionIds.sort()).toEqual([bio, notes].sort());
    expect(result.assets.map((x) => x.id)).toEqual([a.asset.id]); // b shared the live item's asset
    expect(repo.trashView()).toEqual({ collections: [], items: [], members: {}, tagged: {} });
    expect(repo.listItems().map((i) => i.id)).toEqual([live.itemId]);
    expect(collections.list().map((c) => c.id)).toEqual([keep]);
    expect(repo.emptyTrash()).toEqual({ itemIds: [], collectionIds: [], assets: [], conversationIds: [] });
  });
});

describe('page texts at a purge', () => {
  const pageCount = (sha: string) => count('SELECT COUNT(*) AS n FROM page_texts WHERE sha256 = ?', sha);
  const put = (sha: string) => db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, ?)').run(sha, '현미경 사진');

  it('removes the page texts of the last asset of a sha, and keeps them while another asset of it stays', () => {
    const shared = seedItem(db, { sha: 'a'.repeat(64) });
    const other = seedItem(db, { sha: 'a'.repeat(64), mode: 'linked' }); // a second asset row of the same bytes
    const alone = seedItem(db, { sha: 'b'.repeat(64) });
    put(shared.asset.sha256);
    put(alone.asset.sha256);
    for (const sha of ['a'.repeat(64), 'b'.repeat(64)]) {
      db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, 0, 0, 0, 3, 'pdf-para-1')`).run(sha);
      db.prepare(`INSERT INTO extracted_docs (sha256, extractor, page_count) VALUES (?, 'pdf-text-2', 1)`).run(sha);
    }
    const kept = (sha: string) => [count('SELECT COUNT(*) AS n FROM extracted_chunks WHERE sha256 = ?', sha), count('SELECT COUNT(*) AS n FROM extracted_docs WHERE sha256 = ?', sha)];
    expect(pageCount('a'.repeat(64))).toBe(1); // positive control
    expect(kept('b'.repeat(64))).toEqual([1, 1]);

    repo.trash([shared.itemId, alone.itemId]);
    repo.purge({ itemIds: [shared.itemId], collectionIds: [] });
    expect(pageCount('a'.repeat(64))).toBe(1); // the linked asset row still holds the sha
    repo.purge({ itemIds: [alone.itemId], collectionIds: [] });
    expect(pageCount('b'.repeat(64))).toBe(0);
    expect(kept('b'.repeat(64))).toEqual([0, 0]);
    expect(kept('a'.repeat(64))).toEqual([1, 1]);
    expect(count(`SELECT count(*) AS n FROM page_texts_fts WHERE page_texts_fts MATCH '"현미경"'`)).toBe(1);
    repo.trash([other.itemId]);
    repo.purge({ itemIds: [other.itemId], collectionIds: [] });
    expect(pageCount('a'.repeat(64))).toBe(0);
    expect(kept('a'.repeat(64))).toEqual([0, 0]);
    expect(count(`SELECT count(*) AS n FROM page_texts_fts WHERE page_texts_fts MATCH '"현미경"'`)).toBe(0);
    expect(new TextRepository(db).pageCount('a'.repeat(64))).toBe(0);
  });
});

describe('cue texts at a purge', () => {
  it('removes the cue texts and their index rows with the last asset of a sha only', () => {
    const subs = new SubtitlesRepository(db);
    const v1 = seedItem(db, { type: 'video' });
    const v2 = seedItem(db, { type: 'video' });
    const now = '2026-10-31T01:00:00.000Z';
    const sha = 'c'.repeat(64);
    const asset = { id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/cc/${sha}`, externalPath: null, originalName: 's.srt', mime: 'application/x-subrip', size: 5, availability: 'available', createdAt: now, checkedAt: now } as const;
    const cue = [{ startMs: 0, endMs: 900, text: '현미경 사진' }];
    subs.attach({ itemId: v1.itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: now }, language: null, cues: cue, createdAt: now });
    subs.attach({ itemId: v2.itemId, asset, assetIsNew: false, revision: null, language: null, cues: cue, createdAt: now });
    const fts = () => count(`SELECT count(*) AS n FROM cue_texts_fts WHERE cue_texts_fts MATCH '"현미경"'`);
    expect(fts()).toBe(1); // positive control

    repo.trash([v1.itemId]);
    repo.purge({ itemIds: [v1.itemId], collectionIds: [] });
    expect(subs.hasCues(sha)).toBe(true);
    repo.trash([v2.itemId]);
    repo.purge({ itemIds: [v2.itemId], collectionIds: [] });
    expect(subs.hasCues(sha)).toBe(false);
    expect(fts()).toBe(0);
  });
});

describe('a purge sweeps the anchors the purged sessions\' passages made (P-9)', () => {
  it('purging the home deletes the other material\'s span and region anchors its sessions attached, and keeps one a note points at', () => {
    const conv = new ConversationsRepository(db);
    const home = seedItem(db); const other = seedItem(db);
    const span = (pageIndex: number) => ({ kind: 'pdf' as const, revisionId: other.revisionId, precision: 'span' as const, pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1] as [number, number, number, number, number, number, number, number]], coordinateSpace: 'pdf-user-space' as const, text: { quote: { exact: 'q', prefix: '', suffix: '' } } });
    const passage = (anchor: ReturnType<typeof span>) => ({ kind: 'text' as const, key: 'B' as const, revisionId: other.revisionId, anchor, quote: 'q', label: '쪽', question: null });
    const box = { kind: 'region' as const, key: 'B' as const, revisionId: other.revisionId, anchor: { ...span(3), precision: 'region' as const, text: undefined }, quote: null, label: '영역', question: null, image: { width: 4, height: 3, bytes: new Uint8Array([1]), sha256: 'a'.repeat(64) } };
    const t = conv.beginTurn({ conversationId: null, itemId: home.itemId, revisionId: home.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [{ itemId: other.itemId, title: 'b' }],
      user: { kind: 'question', text: 'q', sent: { selection: 3, replayedTurns: 0, preamble: true }, passages: [passage(span(1)), passage(span(2)), box] }, now: '2026-10-31T01:00:00.000Z' });
    const anchorIds = db.prepare('SELECT anchor_id FROM message_sources WHERE message_id = ? ORDER BY ordinal').pluck().all(t.userMessageId) as string[];
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`)
      .run(newId(), other.itemId, anchorIds[1], newId(), '2026-10-31T00:00:00.000Z', '2026-10-31T00:00:00.000Z');
    expect(db.prepare('SELECT COUNT(*) FROM anchors WHERE revision_id = ?').pluck().get(other.revisionId)).toBe(3);
    repo.trash([home.itemId]);
    const result = purgeTrash(db, { itemIds: [home.itemId], collectionIds: [] });
    expect(result.conversationIds).toEqual([t.conversationId]);
    expect(db.prepare('SELECT id FROM anchors WHERE revision_id = ?').pluck().all(other.revisionId)).toEqual([anchorIds[1]]);
    expect(exists('items', other.itemId)).toBe(true);
  });
});

describe('a purge takes the item\'s annotations, cards, texts, pictures and their anchors, and leaves a twin item\'s (M9a Task 5)', () => {
  const T = '2026-10-31T00:00:00.000Z';
  const put = (itemId: string, revisionId: string, type: 'highlight' | 'ink' | 'memo' | 'frame') => {
    const anchorId = newId();
    const id = newId();
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(anchorId, revisionId);
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, ?, 1, '{}', ?, ?, ?)`).run(id, itemId, anchorId, type, newId(), T, T);
    db.prepare(`INSERT INTO annotation_texts (annotation_id, text) VALUES (?, ?)`).run(id, `note text ${id}`);
    if (type === 'frame') db.prepare(`INSERT INTO annotation_images (annotation_id, mime, width, height, bytes, sha256, created_at) VALUES (?, 'image/jpeg', 2, 2, x'ff', ?, ?)`).run(id, 'a'.repeat(64), T);
    return { id, anchorId };
  };
  const card = (itemId: string, revisionId: string) => {
    const anchorId = newId();
    const id = newId();
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(anchorId, revisionId);
    db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'check', 'q', 'a', ?, ?, ?)`).run(id, itemId, anchorId, newId(), T, T);
    return { id, anchorId };
  };
  const ftsRows = () => count(`SELECT COUNT(*) AS n FROM annotation_texts_fts WHERE annotation_texts_fts MATCH '"note text"'`);

  for (const type of ['highlight', 'ink', 'memo', 'frame'] as const) {
    it(`a purged item's ${type}, its text, picture and anchor are gone; its twin's stay`, () => {
      const a = seedItem(db);
      const b = seedItem(db, { reuseAsset: a.asset }); // the same file: both items' notes hang off one revision
      const mine = put(a.itemId, a.revisionId, type);
      const twin = put(b.itemId, b.revisionId, type);
      repo.trash([a.itemId]);
      purgeTrash(db, { itemIds: [a.itemId], collectionIds: [] });
      expect(exists('annotations', mine.id)).toBe(false);
      expect(exists('anchors', mine.anchorId)).toBe(false);
      expect(count('SELECT COUNT(*) AS n FROM annotation_texts WHERE annotation_id = ?', mine.id)).toBe(0);
      expect(count('SELECT COUNT(*) AS n FROM annotation_images WHERE annotation_id = ?', mine.id)).toBe(0);
      expect(exists('annotations', twin.id)).toBe(true);
      expect(exists('anchors', twin.anchorId)).toBe(true);
      expect(count('SELECT COUNT(*) AS n FROM annotation_texts WHERE annotation_id = ?', twin.id)).toBe(1);
      expect(count('SELECT COUNT(*) AS n FROM annotation_images WHERE annotation_id = ?', twin.id)).toBe(type === 'frame' ? 1 : 0);
      expect(ftsRows()).toBe(1);
    });
  }

  it('a purged item\'s card and anchor go, and a twin item\'s stay until the twin is purged too', () => {
    const a = seedItem(db);
    const b = seedItem(db, { reuseAsset: a.asset });
    const mine = card(a.itemId, a.revisionId);
    const twin = card(b.itemId, b.revisionId);
    repo.trash([a.itemId]);
    purgeTrash(db, { itemIds: [a.itemId], collectionIds: [] });
    expect(exists('cards', mine.id) || exists('anchors', mine.anchorId)).toBe(false);
    expect(exists('cards', twin.id) && exists('anchors', twin.anchorId)).toBe(true);
    repo.trash([b.itemId]);
    purgeTrash(db, { itemIds: [b.itemId], collectionIds: [] });
    expect(exists('cards', twin.id) || exists('anchors', twin.anchorId)).toBe(false);
  });

  it('an anchor another session cites or a proposal points at stays; the proposal\'s link to the purged annotation clears', () => {
    const a = seedItem(db);
    // The twin keeps the asset, so only a proposal can keep the anchor: the control annotation, with none, loses its anchor.
    seedItem(db, { reuseAsset: a.asset });
    const note = put(a.itemId, a.revisionId, 'memo');
    const control = put(a.itemId, a.revisionId, 'memo');
    const conv = new ConversationsRepository(db);
    const home = seedItem(db);
    const t = conv.beginTurn({ conversationId: null, itemId: home.itemId, revisionId: home.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [], user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: '2026-10-31T01:00:00.000Z' });
    db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, anchor_id, place_json, label, body_json, state, annotation_id, created_at, decided_at) VALUES (?, 0, 'note', ?, '{}', 'x', '{}', 'accepted', ?, ?, ?)`).run(t.userMessageId, note.anchorId, note.id, T, T);
    repo.trash([a.itemId]);
    purgeTrash(db, { itemIds: [a.itemId], collectionIds: [] });
    expect(exists('annotations', note.id)).toBe(false);
    expect(exists('anchors', note.anchorId)).toBe(true); // the proposal still points at it
    expect(exists('anchors', control.anchorId)).toBe(false);
    expect(db.prepare('SELECT annotation_id FROM message_proposals').pluck().get()).toBeNull();
  });
});
