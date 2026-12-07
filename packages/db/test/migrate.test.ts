import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LearnError } from '@learn/domain';
import { AnchorsRepository, CollectionsRepository, LATEST_SCHEMA_VERSION, LibraryRepository, MIGRATIONS, SubtitlesRepository, TagsRepository, currentVersion, migrate, openDatabase, type Db } from '../src/index';
import { newId, nowIso } from '@learn/domain';

const dirs: string[] = [];
const dbs: Db[] = [];
function tempDb(): { db: Db; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-db-'));
  dirs.push(dir);
  const file = path.join(dir, 'library.sqlite');
  const db = openDatabase(file);
  dbs.push(db);
  return { db, file };
}
afterEach(() => {
  for (const db of dbs.splice(0)) if (db.open) db.close();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const rows = (db: Db, ...names: string[]) => names.map((t) => db.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get() as number);
const tables = (db: Db) =>
  (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[]).map((r) => r.name);

describe('openDatabase', () => {
  it('enables WAL and foreign keys', () => {
    const { db } = tempDb();
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('migrate', () => {
  it('creates the latest schema on an empty database', () => {
    const { db, file } = tempDb();
    expect(migrate(db, { dbFile: file })).toEqual({ from: 0, to: LATEST_SCHEMA_VERSION, backupFile: null });
    expect(LATEST_SCHEMA_VERSION).toBe(9);
    expect(tables(db)).toContain('page_texts');
    expect(tables(db)).toContain('reading_positions');
    expect(tables(db)).toContain('translation_cache');
    const idx = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all() as { name: string }[]).map((r) => r.name);
    expect(idx).toEqual(expect.arrayContaining([
      'collections_parent', 'collection_items_item', 'tags_position', 'tags_name_nocase', 'item_tags_tag',
      'items_deleted_at', 'anchors_revision', 'annotations_anchor', 'jobs_state', 'reading_positions_revision',
      'source_revisions_parent', 'translation_cache_used',
    ]));
    expect(tables(db)).toEqual(expect.arrayContaining([
      'items', 'assets', 'item_assets', 'source_revisions', 'collections', 'collection_items',
      'tags', 'item_tags', 'anchors', 'annotations', 'jobs', 'settings', 'schema_migrations',
    ]));
  });

  it('is idempotent', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    expect(migrate(db, { dbFile: file })).toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION, backupFile: null });
  });

  it('rolls back a failing migration and keeps a pre-migration snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    const broken = [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'broken', sql: 'CREATE TABLE half_done (a TEXT); INSERT INTO no_such_table VALUES (1);' }];
    let caught: unknown;
    try { migrate(db, { dbFile: file, migrations: broken }); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(LearnError);
    expect((caught as LearnError).code).toBe('MIGRATION_FAILED');
    expect(currentVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(tables(db)).not.toContain('half_done');
    const backup = `${file}.pre-v${LATEST_SCHEMA_VERSION + 1}.bak`;
    expect(fs.existsSync(backup)).toBe(true);
    const snap = openDatabase(backup);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(LATEST_SCHEMA_VERSION);
    expect(String((caught as LearnError).message)).toBe(
      `v${LATEST_SCHEMA_VERSION + 1} 업데이트에 실패했습니다. 데이터베이스는 v${LATEST_SCHEMA_VERSION} 상태입니다. ` +
        `업데이트 전 백업(library.sqlite.pre-v${LATEST_SCHEMA_VERSION + 1}.bak)이 라이브러리 폴더에 있습니다. 앱을 다시 시작해 보세요.`,
    );
  });

  it('refuses a database created by a newer app', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    db.prepare(`INSERT INTO schema_migrations (version, name, applied_at) VALUES (99, 'future', 'x')`).run();
    expect(() => migrate(db, { dbFile: file })).toThrow(/더 새로운 버전/);
  });

  it('enforces storage-mode path consistency on assets', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    const insert = db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, created_at)
      VALUES (?, ?, ?, ?, ?, 'a.pdf', 'application/pdf', 1, 'now')`);
    const sha = 'a'.repeat(64);
    expect(() => insert.run('1', sha, 'managed', null, '/x/a.pdf')).toThrow(/CHECK/);
    expect(() => insert.run('2', sha, 'linked', 'assets/aa/x', null)).toThrow(/CHECK/);
    insert.run('3', sha, 'managed', `assets/aa/${sha}`, null);
    expect(() => insert.run('4', sha, 'managed', `assets/aa/${sha}`, null)).toThrow(/UNIQUE/);
    insert.run('5', sha, 'linked', null, '/x/a.pdf');
  });
});

/** Written with SQL, not the repository: these seeds go into schemas older than the one the repository writes (v4 added the asset's size). */
function seedItem(repo: LibraryRepository, n: number): { itemId: string; revisionId: string } {
  const db = (repo as unknown as { db: Db }).db;
  const now = nowIso();
  const sha = String(n).repeat(64);
  const assetId = newId();
  const itemId = newId();
  const revisionId = newId();
  db.transaction(() => {
    db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
                VALUES (?, ?, 'managed', ?, NULL, ?, 'application/pdf', 10, 'available', ?, ?)`)
      .run(assetId, sha, `assets/${sha.slice(0, 2)}/${sha}`, `f${n}.pdf`, now, now);
    db.prepare(`INSERT INTO items (id, type, title, metadata_json, created_at, updated_at) VALUES (?, 'pdf', ?, '{}', ?, ?)`).run(itemId, `t${n}`, now, now);
    db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES (?, ?, 'original')`).run(itemId, assetId);
    db.prepare(`INSERT INTO source_revisions (id, asset_id, hash, parent_revision_id, renderer_version, created_at) VALUES (?, ?, ?, NULL, NULL, ?)`).run(revisionId, assetId, sha, now);
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'queued', 0, ?, ?, ?)`)
      .run(newId(), `extract:${sha}:text-v0`, JSON.stringify({ sha256: sha }), now, now);
  })();
  return { itemId, revisionId };
}

describe('migration failure reporting', () => {
  it('omits the backup sentence when no backup was taken, and still says what to do next', () => {
    const { db } = tempDb();
    const broken = [{ version: 1, name: 'broken', sql: 'INSERT INTO no_such_table VALUES (1);' }];
    expect(() => migrate(db, { dbFile: null, migrations: broken }))
      .toThrow(/^v1 업데이트에 실패했습니다\. 데이터베이스는 v0 상태입니다\. 앱을 다시 시작해 보세요\.$/);
  });

  it('reports how far a multi-step upgrade got', () => {
    const { db, file } = tempDb();
    const v1 = MIGRATIONS.filter((m) => m.version === 1);
    migrate(db, { dbFile: file, migrations: v1 });
    seedItem(new LibraryRepository(db), 1);
    const list = [
      ...v1,
      { version: 2, name: 'ok', sql: 'CREATE TABLE step_two (a TEXT);' },
      { version: 3, name: 'broken', sql: 'CREATE TABLE step_three (a TEXT); INSERT INTO no_such_table VALUES (1);' },
    ];
    let caught: unknown;
    try { migrate(db, { dbFile: file, migrations: list }); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(LearnError);
    expect((caught as LearnError).code).toBe('MIGRATION_FAILED');
    expect((caught as LearnError).message).toBe(
      'v3 업데이트에 실패했습니다. 데이터베이스는 v2 상태입니다. 업데이트 전 백업(library.sqlite.pre-v2.bak)이 라이브러리 폴더에 있습니다. ' +
        '앱을 다시 시작해 보세요.',
    );
    expect(currentVersion(db)).toBe(2);
    expect(tables(db)).toContain('step_two');
    expect(tables(db)).not.toContain('step_three');
    const snap = openDatabase(`${file}.pre-v2.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(1);
  });
});

describe('migration v2 (organize)', () => {
  it('upgrades a real v1 database, preserving data and snapshotting v1', () => {
    const { db, file } = tempDb();
    expect(migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version === 1) })).toMatchObject({ to: 1 });
    const repo = new LibraryRepository(db);
    seedItem(repo, 1);
    seedItem(repo, 2);
    db.prepare(`INSERT INTO tags (id, name) VALUES ('t1', 'old')`).run();

    expect(migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version <= 2) })).toEqual({ from: 1, to: 2, backupFile: `${file}.pre-v2.bak` });
    // counts() also reads the tables of later versions, which this database does not have yet
    expect(rows(db, 'items', 'assets', 'source_revisions', 'tags', 'reading_positions')).toEqual([2, 2, 2, 1, 0]);
    expect(db.prepare('SELECT position, color FROM tags WHERE id = ?').get('t1')).toEqual({ position: null, color: null });
    const snap = openDatabase(`${file}.pre-v2.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(1);
    expect((snap.prepare('SELECT COUNT(*) AS n FROM items').get() as { n: number }).n).toBe(2);
  });

  it('merges v1 tags whose names differ only by case (oldest wins) and keeps collections and memberships', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version === 1) });
    const repo = new LibraryRepository(db);
    const i1 = seedItem(repo, 1).itemId;
    const i2 = seedItem(repo, 2).itemId;
    // v1's UNIQUE(name) is case-sensitive, so all of these could exist side by side.
    const tag = db.prepare('INSERT INTO tags (id, name) VALUES (?, ?)');
    for (const [id, name] of [['t1', 'Math'], ['t2', 'math'], ['t3', 'MATH'], ['t4', 'old']] as const) tag.run(id, name);
    const it = db.prepare('INSERT INTO item_tags (item_id, tag_id) VALUES (?, ?)');
    for (const [item, t] of [[i1, 't1'], [i1, 't2'], [i2, 't2'], [i2, 't3'], [i1, 't4']] as const) it.run(item, t);
    db.prepare(`INSERT INTO collections (id, name, parent_id, created_at) VALUES ('c1', '강의', NULL, '2026-01-01T00:00:00.000Z')`).run();
    db.prepare(`INSERT INTO collections (id, name, parent_id, created_at) VALUES ('c2', '선형대수', 'c1', '2026-01-02T00:00:00.000Z')`).run();
    db.prepare(`INSERT INTO collection_items (collection_id, item_id) VALUES ('c1', ?), ('c2', ?)`).run(i1, i2);

    expect(migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version <= 2) })).toMatchObject({ from: 1, to: 2 });

    expect(db.prepare('SELECT id, name FROM tags ORDER BY rowid').all()).toEqual([{ id: 't1', name: 'Math' }, { id: 't4', name: 'old' }]);
    const pairs = (db.prepare('SELECT item_id AS item, tag_id AS tag FROM item_tags').all() as { item: string; tag: string }[])
      .map((r) => `${r.item === i1 ? 'i1' : 'i2'}:${r.tag}`).sort();
    expect(pairs).toEqual(['i1:t1', 'i1:t4', 'i2:t1']);
    expect(new TagsRepository(db).list().map((t) => [t.name, t.itemCount])).toEqual([['Math', 2], ['old', 1]]);

    expect(db.prepare('SELECT id, name, parent_id, created_at, updated_at, deleted_at FROM collections ORDER BY rowid').all()).toEqual([
      { id: 'c1', name: '강의', parent_id: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: null, deleted_at: null },
      { id: 'c2', name: '선형대수', parent_id: 'c1', created_at: '2026-01-02T00:00:00.000Z', updated_at: null, deleted_at: null },
    ]);
    expect(db.prepare('SELECT collection_id, item_id, added_at FROM collection_items ORDER BY collection_id').all()).toEqual([
      { collection_id: 'c1', item_id: i1, added_at: null },
      { collection_id: 'c2', item_id: i2, added_at: null },
    ]);
    const collections = new CollectionsRepository(db);
    expect(collections.list().map((c) => [c.id, c.parentId, c.itemCount])).toEqual([['c1', null, 1], ['c2', 'c1', 1]]);
    expect(collections.itemIds('c1', { includeSubcollections: true })).toEqual([i2, i1]);
    expect(rows(db, 'tags', 'item_tags', 'collections', 'collection_items')).toEqual([2, 3, 2, 2]);

    // The pre-v2 snapshot still has every v1 tag.
    const snap = openDatabase(`${file}.pre-v2.bak`);
    dbs.push(snap);
    expect((snap.prepare('SELECT COUNT(*) AS n FROM tags').get() as { n: number }).n).toBe(4);
    expect((snap.prepare('SELECT COUNT(*) AS n FROM item_tags').get() as { n: number }).n).toBe(5);
  });

  it('constrains tag position and name', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    const ins = db.prepare('INSERT INTO tags (id, name, position) VALUES (?, ?, ?)');
    expect(() => ins.run('a', 'x', 9)).toThrow(/CHECK/);
    expect(() => ins.run('a', 'x', 0)).toThrow(/CHECK/);
    ins.run('a', 'Math', 1);
    expect(() => ins.run('b', 'Other', 1)).toThrow(/UNIQUE/);
    expect(() => ins.run('c', 'math', 2)).toThrow(/UNIQUE/);
    ins.run('d', 'n1', null);
    ins.run('e', 'n2', null);
  });

  it('cascades reading_positions when the item is deleted', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file });
    const repo = new LibraryRepository(db);
    const { itemId, revisionId } = seedItem(repo, 3);
    db.prepare(`INSERT INTO reading_positions (item_id, revision_id, locator_json, progress, updated_at) VALUES (?, ?, '{}', 0.5, 'now')`).run(itemId, revisionId);
    expect(() => db.prepare(`UPDATE reading_positions SET progress = 1.5`).run()).toThrow(/CHECK/);
    expect(repo.counts().readingPositions).toBe(1);
    db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
    expect(repo.counts().readingPositions).toBe(0);
  });
});

describe('migration v3 (anchors-translation)', () => {
  it('upgrades a real v2 database: old anchors become span anchors, and a v2 snapshot is kept', () => {
    const { db, file } = tempDb();
    expect(migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version <= 2) })).toMatchObject({ to: 2 });
    const { revisionId } = seedItem(new LibraryRepository(db), 4);
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version) VALUES ('a1', ?, 'pdf', '{}', 'q', 1)`).run(revisionId);
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES ('n1', 'a1', 'highlight', '{}', 'op', 'now', 'now')`).run();

    expect(migrate(db, { dbFile: file, migrations: MIGRATIONS.filter((m) => m.version <= 3) })).toEqual({ from: 2, to: 3, backupFile: `${file}.pre-v3.bak` });
    expect(db.prepare(`SELECT id, precision, text_json, quote FROM anchors`).all()).toEqual([{ id: 'a1', precision: 'span', text_json: null, quote: 'q' }]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(tables(db)).toContain('translation_cache');
    expect(() => db.prepare(`UPDATE anchors SET precision = 'page'`).run()).toThrow(/CHECK/);
    const snap = openDatabase(`${file}.pre-v3.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(2);
  });
});

describe('migration v4 (images-text)', () => {
  const v3 = MIGRATIONS.filter((m) => m.version <= 3);
  const upTo4 = MIGRATIONS.filter((m) => m.version <= 4);
  const rows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const SAME = ['items', 'item_assets', 'source_revisions', 'collections', 'collection_items', 'tags', 'item_tags', 'reading_positions', 'annotations'];

  function seedV3(db: Db) {
    const repo = new LibraryRepository(db);
    const pdf = seedItem(repo, 1); // a text-v0 extract job comes with it
    const video = seedItem(repo, 2);
    db.prepare(`UPDATE items SET type = 'video' WHERE id = ?`).run(video.itemId);
    const trashed = seedItem(repo, 3);
    db.prepare(`UPDATE items SET deleted_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`).run(trashed.itemId);
    db.prepare(`INSERT INTO collections (id, name, parent_id, created_at) VALUES ('c1', '강의', NULL, 'now')`).run();
    db.prepare(`INSERT INTO collection_items (collection_id, item_id) VALUES ('c1', ?)`).run(pdf.itemId);
    db.prepare(`INSERT INTO tags (id, name) VALUES ('t1', 'm')`).run();
    db.prepare(`INSERT INTO item_tags (item_id, tag_id) VALUES (?, 't1')`).run(trashed.itemId);
    db.prepare(`INSERT INTO reading_positions (item_id, revision_id, locator_json, progress, updated_at) VALUES (?, ?, '{"kind":"pdf","pageIndex":3}', 0.5, 'now')`).run(pdf.itemId, pdf.revisionId);
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, ?, ?, ?, 2, ?, ?)`);
    anchor.run('a-pdf', pdf.revisionId, 'pdf', JSON.stringify({ kind: 'pdf', revisionId: pdf.revisionId, precision: 'span', pageIndex: 0, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' }), 'q', 'span', JSON.stringify({ quote: { exact: 'q', prefix: '', suffix: '' } }));
    anchor.run('a-slide', pdf.revisionId, 'slide', JSON.stringify({ kind: 'slide', revisionId: pdf.revisionId, derivedRevisionId: pdf.revisionId, slideIndex: 0, quads: [] }), null, 'region', null);
    anchor.run('a-bad', pdf.revisionId, 'slide', 'not json', null, 'region', null);
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES ('n1', 'a-slide', 'highlight', '{}', 'op', 'now', 'now')`).run();
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, payload_json, created_at, updated_at) VALUES ('j-other', 'backup', 'backup:x', 'done', '{}', 'now', 'now')`).run();
    return { pdf };
  }

  it('upgrades a real v3 library: every row and rowid kept, foreign keys whole and on, slide → slides, text-v0 jobs gone, a v3 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v3 });
    const { pdf } = seedV3(db);
    const before = Object.fromEntries([...SAME, 'assets', 'anchors'].map((t) => [t, rows(db, t)]));
    expect(migrate(db, { dbFile: file, migrations: upTo4 })).toEqual({ from: 3, to: 4, backupFile: `${file}.pre-v4.bak` });
    for (const t of SAME) expect(rows(db, t), t).toEqual(before[t]);
    expect(rows(db, 'assets')).toEqual(before.assets!.map((r) => ({ ...r, width: null, height: null })));
    expect(rows(db, 'anchors')).toEqual(before.anchors!.map((r) =>
      r.kind !== 'slide' ? r : { ...r, kind: 'slides', locator_json: r.id === 'a-bad' ? r.locator_json : JSON.stringify({ ...JSON.parse(String(r.locator_json)), kind: 'slides' }) }));
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    const parents = (t: string) => (db.pragma(`foreign_key_list(${t})`) as { table: string }[]).map((r) => r.table);
    for (const t of ['item_assets', 'collection_items', 'item_tags', 'reading_positions']) expect(parents(t), t).toContain('items');
    expect(parents('annotations')).toEqual(['anchors']);
    const indexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).pluck().all() as string[]);
    expect(indexes).toEqual(expect.arrayContaining(['items_deleted_at', 'anchors_revision']));
    db.prepare(`UPDATE items SET type = 'image' WHERE id = ?`).run(pdf.itemId);
    expect(() => db.prepare(`UPDATE anchors SET kind = 'slide' WHERE id = 'a-slide'`).run()).toThrow(/CHECK/);
    expect(new AnchorsRepository(db).get('a-slide')?.anchor.kind).toBe('slides');
    expect(db.prepare('SELECT id FROM jobs').pluck().all()).toEqual(['j-other']);
    const snap = openDatabase(`${file}.pre-v4.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(3);
  });

  it('a foreign-keys-off migration that leaves an orphan is rolled back, and foreign keys are on again', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v3 });
    seedItem(new LibraryRepository(db), 1);
    const orphan = [...v3, { version: 4, name: 'orphan', sql: 'DELETE FROM items;', foreignKeysOff: true as const }];
    expect(() => migrate(db, { dbFile: file, migrations: orphan })).toThrow(/^v4 업데이트에 실패했습니다\. 데이터베이스는 v3 상태입니다\./);
    expect(currentVersion(db)).toBe(3);
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(1);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('refuses to run inside a transaction', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v3 });
    expect(() => db.transaction(() => migrate(db, { dbFile: null }))()).toThrow(/^v4 업데이트에 실패했습니다\. 데이터베이스는 v3 상태입니다\./);
    expect(currentVersion(db)).toBe(3);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });


  it('the FTS triggers index, update and delete', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const hits = (q: string) => db.prepare('SELECT rowid FROM page_texts_fts WHERE page_texts_fts MATCH ?').all(`"${q}"`);
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, '현미경 관찰 기록')`).run('a'.repeat(64));
    expect(hits('현미경')).toHaveLength(1);
    db.prepare('UPDATE page_texts SET text = ?').run('망원경 관찰 기록');
    expect(hits('현미경')).toHaveLength(0);
    expect(hits('망원경')).toHaveLength(1);
    db.prepare('DELETE FROM page_texts').run();
    expect(hits('망원경')).toHaveLength(0);
  });
});

describe('migration v5 (tutor)', () => {
  const v4 = MIGRATIONS.filter((m) => m.version <= 4);
  const v5 = MIGRATIONS.filter((m) => m.version <= 5);
  const rows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const KEPT = ['items', 'assets', 'item_assets', 'source_revisions', 'collections', 'collection_items', 'tags', 'item_tags', 'reading_positions', 'anchors', 'annotations', 'jobs', 'page_texts'];
  const TUTOR_TABLES = ['conversations', 'messages', 'message_sources', 'conversation_context', 'tool_reads'];

  function seedV4(db: Db) {
    const repo = new LibraryRepository(db);
    const pdf = seedItem(repo, 1);
    const video = seedItem(repo, 2);
    db.prepare(`UPDATE items SET type = 'video' WHERE id = ?`).run(video.itemId);
    const image = seedItem(repo, 3);
    db.prepare(`UPDATE items SET type = 'image' WHERE id = ?`).run(image.itemId);
    const trashed = seedItem(repo, 4);
    db.prepare(`UPDATE items SET deleted_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`).run(trashed.itemId);
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, ?, ?, ?, 2, ?, ?)`);
    anchor.run('a-span', pdf.revisionId, 'pdf', JSON.stringify({ kind: 'pdf', revisionId: pdf.revisionId, precision: 'span', pageIndex: 0, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' }), 'q', 'span', JSON.stringify({ quote: { exact: 'q', prefix: '', suffix: '' } }));
    anchor.run('a-slides', pdf.revisionId, 'slides', JSON.stringify({ kind: 'slides', revisionId: pdf.revisionId, derivedRevisionId: pdf.revisionId, slideIndex: 0, quads: [] }), null, 'region', null);
    anchor.run('a-image', image.revisionId, 'image', JSON.stringify({ kind: 'image', revisionId: image.revisionId, precision: 'region', rect: [0, 0, 1, 1] }), null, 'region', null);
    anchor.run('a-bad', pdf.revisionId, 'pdf', 'not json', null, 'span', null);
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES ('n1', 'a-span', 'highlight', '{}', 'op', 'now', 'now')`).run();
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, '현미경 관찰 기록')`).run('1'.repeat(64));
    return { pdf, image };
  }

  it('upgrades a real v4 library: every row and rowid kept, foreign keys whole and on, five empty tutor tables, a v4 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v4 });
    seedV4(db);
    const before = Object.fromEntries(KEPT.map((t) => [t, rows(db, t)]));
    expect(migrate(db, { dbFile: file, migrations: v5 })).toEqual({ from: 4, to: 5, backupFile: `${file}.pre-v5.bak` });
    for (const t of KEPT) expect(rows(db, t), t).toEqual(before[t]);
    for (const t of TUTOR_TABLES) expect(rows(db, t), t).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    const parents = (t: string) => (db.pragma(`foreign_key_list(${t})`) as { table: string }[]).map((r) => r.table).sort();
    expect(parents('annotations')).toEqual(['anchors']);
    expect(parents('message_sources')).toEqual(['anchors', 'messages']);
    expect(parents('conversation_context')).toEqual(['anchors', 'conversations']);
    expect(parents('tool_reads')).toEqual(['messages', 'source_revisions']);
    const indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).pluck().all() as string[];
    expect(indexes).toEqual(expect.arrayContaining(['anchors_revision', 'conversations_item', 'conversations_recent', 'conversations_parent', 'conversations_deleted',
      'message_sources_message', 'message_sources_anchor', 'message_sources_cited_page', 'conversation_context_opened', 'conversation_context_anchor', 'tool_reads_revision']));
    db.prepare(`UPDATE anchors SET precision = 'page' WHERE id = 'a-span'`).run(); // a PDF anchor may be a page
    expect(() => db.prepare(`UPDATE anchors SET precision = 'page' WHERE id = 'a-image'`).run()).toThrow(/CHECK/); // an image may not
    const snap = openDatabase(`${file}.pre-v5.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(4);
  });

  it('the new tables hold their rules', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const repo = new LibraryRepository(db);
    const { itemId, revisionId } = seedItem(repo, 1);
    const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);
    const conv = (id: string, over: { title?: string | null; agent?: string; parent?: string | null } = {}) =>
      run(`INSERT INTO conversations (id, item_id, parent_id, title, agent, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'now', 'now')`,
        id, itemId, over.parent ?? null, over.title === undefined ? null : over.title, over.agent ?? 'claude');
    const msg = (id: string, c: string, seq: number, role: string, kind: string, extra: { agent?: string | null; sent?: string | null; status?: string } = {}) =>
      run(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, sent_json, created_at) VALUES (?, ?, ?, ?, ?, 't', ?, ?, ?, 'now')`,
        id, c, seq, role, kind, extra.status ?? 'complete', extra.agent ?? null, extra.sent ?? null);
    const page = (id: string, n: number) =>
      run(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, 'pdf', ?, NULL, 2, 'page', NULL)`,
        id, revisionId, JSON.stringify({ kind: 'pdf', revisionId, precision: 'page', pageIndex: n }));
    conv('c1');
    conv('c0', { title: '질문' });
    expect(() => conv('c2', { title: '' })).toThrow(/CHECK/);
    expect(() => conv('c3', { agent: 'Claude' })).toThrow(/CHECK/);
    msg('m1', 'c1', 0, 'user', 'question');
    expect(() => msg('m2', 'c1', 1, 'user', 'answer')).toThrow(/CHECK/);
    expect(() => msg('m3', 'c1', 1, 'tutor', 'answer', { agent: 'claude', sent: '{}' })).toThrow(/CHECK/);
    msg('m4', 'c1', 1, 'tutor', 'answer', { agent: 'claude' });
    page('p1', 41);
    page('p2', 42);
    const source = db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label, quote_snapshot) VALUES ('m4', ?, ?, ?, ?, ?, ?)`);
    source.run('cited', 0, 'p1', 41, '42쪽', null);
    expect(() => source.run('cited', 1, 'p2', 41, '42쪽', null)).toThrow(/UNIQUE/); // one cited row per page
    source.run('cited', 1, 'p2', 42, '43쪽', null);
    source.run('attached', 0, 'p2', 42, '43쪽', '붙인 글'); // positive control: an attached row may carry its snapshot
    expect(() => source.run('cited', 2, 'p2', 43, '44쪽', '붙인 글')).toThrow(/CHECK/); // a cited row may not
    run(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES ('c1', 'p1', 'opened_from', 'now')`);
    expect(() => run(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES ('c1', 'p2', 'opened_from', 'now')`)).toThrow(/UNIQUE/);
    const read = (seq: number, outcome: string, from: number | null, to: number | null) =>
      run(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES ('m4', ?, 'read_pages', ?, ?, ?, ?, 1, 'now')`,
        seq, outcome, revisionId, from, to);
    read(0, 'ok', 3, 4); // positive control before the rejections
    expect(() => read(1, 'ok', 3, null)).toThrow(/CHECK/);
    expect(() => read(2, 'ok?', 3, 3)).toThrow(/CHECK/);
    expect(() => read(0, 'ok', 5, 5)).toThrow(/UNIQUE/);

    run('DELETE FROM anchors WHERE id = ?', 'p1');
    expect(db.prepare(`SELECT anchor_id, label FROM message_sources WHERE ordinal = 0`).get()).toEqual({ anchor_id: null, label: '42쪽' });
    expect(db.prepare('SELECT COUNT(*) FROM conversation_context').pluck().get()).toBe(0);

    conv('c5', { parent: 'c1' });
    run('DELETE FROM conversations WHERE id = ?', 'c1');
    expect(db.prepare(`SELECT parent_id FROM conversations WHERE id = 'c5'`).get()).toEqual({ parent_id: null });

    conv('c6');
    msg('m6', 'c6', 0, 'tutor', 'answer', { agent: 'claude' });
    page('p3', 1);
    run(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label) VALUES ('m6', 'cited', 0, 'p3', 1, '2쪽')`);
    run(`INSERT INTO tool_reads (message_id, seq, tool, outcome, ms, created_at) VALUES ('m6', 0, 'read_pages', 'ok', 1, 'now')`);
    run('DELETE FROM items WHERE id = ?', itemId);
    for (const t of ['conversations', 'messages', 'message_sources', 'tool_reads']) expect(db.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get(), t).toBe(0);
  });

  it('deleting a source revision removes its tool reads', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const { itemId, revisionId } = seedItem(new LibraryRepository(db), 1);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES ('m1', 0, 'read_pages', 'ok', ?, 0, 0, 1, 'now')`).run(revisionId);
    expect(db.prepare('SELECT COUNT(*) FROM tool_reads').pluck().get()).toBe(1);
    db.prepare('DELETE FROM source_revisions WHERE id = ?').run(revisionId);
    expect(db.prepare('SELECT COUNT(*) FROM tool_reads').pluck().get()).toBe(0);
  });

  it('a foreign-keys-off failure leaves v4', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v4 });
    seedItem(new LibraryRepository(db), 1);
    const broken = [...v4, { version: 5, name: 'orphan', sql: 'DELETE FROM items;', foreignKeysOff: true as const }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v5 업데이트에 실패했습니다\. 데이터베이스는 v4 상태입니다\./);
    expect(currentVersion(db)).toBe(4);
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(1);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

});

describe('migration v6 (subtitles)', () => {
  const v5 = MIGRATIONS.filter((m) => m.version <= 5);
  const v6 = MIGRATIONS.filter((m) => m.version <= 6);
  const snapshotRows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const V5_TABLES = (db: Db) => tables(db).filter((t) => !t.startsWith('sqlite_') && !t.startsWith('page_texts_fts') && t !== 'schema_migrations');
  const SHA = 'c'.repeat(64);

  function attachSubtitle(db: Db, itemId: string, n: number): string {
    const assetId = newId();
    const sha = String(n).repeat(64);
    db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
                VALUES (?, ?, 'managed', ?, NULL, ?, 'application/x-subrip', 10, 'available', 'now', 'now')`)
      .run(assetId, sha, `assets/${sha.slice(0, 2)}/${sha}`, `s${n}.srt`);
    db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES (?, ?, 'subtitle')`).run(itemId, assetId);
    return assetId;
  }
  function seedV5(db: Db) {
    const repo = new LibraryRepository(db);
    const pdf = seedItem(repo, 1);
    const video = seedItem(repo, 2);
    db.prepare(`UPDATE items SET type = 'video' WHERE id = ?`).run(video.itemId);
    const image = seedItem(repo, 3);
    db.prepare(`UPDATE items SET type = 'image' WHERE id = ?`).run(image.itemId);
    const trashed = seedItem(repo, 4);
    db.prepare(`UPDATE items SET deleted_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`).run(trashed.itemId);
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, '현미경 관찰 기록')`).run('1'.repeat(64));
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, 'pdf', ?, 'q', 2, ?, NULL)`);
    for (const [id, p] of [['a1', 0], ['a2', 1]] as const) {
      anchor.run(id, pdf.revisionId, JSON.stringify({ kind: 'pdf', revisionId: pdf.revisionId, precision: 'page', pageIndex: p }), 'page');
    }
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(pdf.itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label) VALUES ('m1', 'cited', 0, 'a1', 0, '1쪽')`).run();
    db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES ('c1', 'a2', 'opened_from', 'now')`).run();
    db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES ('m1', 0, 'read_pages', 'ok', ?, 0, 0, 1, 'now')`).run(pdf.revisionId);
    const subtitleAsset = attachSubtitle(db, video.itemId, 5);
    return { pdf, video, subtitleAsset };
  }

  it('upgrades a real v5 library: every row and rowid kept, foreign keys whole and on, the subtitle tables empty, a v5 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v5 });
    const seeded = seedV5(db);
    const names = V5_TABLES(db);
    const before = Object.fromEntries(names.map((t) => [t, snapshotRows(db, t)]));
    expect(migrate(db, { dbFile: file, migrations: v6 })).toEqual({ from: 5, to: 6, backupFile: `${file}.pre-v6.bak` });
    for (const t of names) expect(snapshotRows(db, t), t).toEqual(before[t]);
    expect(before.item_assets).toHaveLength(5);
    expect(before.conversations).toHaveLength(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(tables(db)).toEqual(expect.arrayContaining(['subtitle_tracks', 'cue_texts', 'cue_texts_fts']));
    expect(rows(db, 'subtitle_tracks', 'cue_texts')).toEqual([0, 0]);
    const indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).pluck().all() as string[];
    expect(indexes).toEqual(expect.arrayContaining(['subtitle_tracks_asset', 'cue_texts_time']));
    const triggers = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger'`).pluck().all() as string[];
    expect(triggers).toEqual(expect.arrayContaining(['cue_texts_ai', 'cue_texts_ad', 'cue_texts_au']));
    const snap = openDatabase(`${file}.pre-v6.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(5);

    // The v5 subtitle link has no track: nothing shows it, nothing calls it attached, and attaching that file makes it a track.
    const subs = new SubtitlesRepository(db);
    const sha = '5'.repeat(64);
    expect(subs.list(seeded.video.itemId)).toEqual([]);
    expect(subs.isLinked(seeded.video.itemId, sha)).toBe(false);
    const asset = new LibraryRepository(db).getAsset(seeded.subtitleAsset)!;
    const cues = [{ startMs: 0, endMs: 1000, text: '안녕하세요' }];
    expect(subs.attach({ itemId: seeded.video.itemId, asset, assetIsNew: false, revision: null, language: 'ko', cues, createdAt: 'now' })).toMatchObject({ assetId: seeded.subtitleAsset, position: 0, cueCount: 1 });
    expect(subs.isLinked(seeded.video.itemId, sha)).toBe(true);
    expect(subs.list(seeded.video.itemId)).toHaveLength(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('the cue triggers index, update and delete', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    // The trigram index needs three characters or more per term, so the queries are phrases.
    const hits = (q: string) => db.prepare('SELECT rowid FROM cue_texts_fts WHERE cue_texts_fts MATCH ?').all(`"${q}"`);
    db.prepare(`INSERT INTO cue_texts (sha256, cue_index, start_ms, end_ms, text) VALUES (?, 0, 0, 1000, '칼슘 이온 농도')`).run(SHA);
    expect(hits('칼슘 이온')).toHaveLength(1);
    db.prepare('UPDATE cue_texts SET text = ?').run('나트륨 이온 농도');
    expect(hits('칼슘 이온')).toHaveLength(0);
    expect(hits('나트륨 이')).toHaveLength(1);
    db.prepare('DELETE FROM cue_texts').run();
    expect(hits('나트륨 이')).toHaveLength(0);
  });

  it('a track follows its subtitle link, and only a subtitle link can hold one', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const repo = new LibraryRepository(db);
    const track = db.prepare(`INSERT INTO subtitle_tracks (item_id, asset_id, language, position, created_at) VALUES (?, ?, ?, 0, 'now')`);
    const a = seedItem(repo, 1);
    const subA = attachSubtitle(db, a.itemId, 5);
    track.run(a.itemId, subA, 'ko'); // positive control before the rejections
    const originalAsset = db.prepare(`SELECT asset_id FROM item_assets WHERE item_id = ? AND role = 'original'`).pluck().get(a.itemId) as string;
    expect(() => track.run(a.itemId, originalAsset, 'ko')).toThrow(/FOREIGN KEY/);
    expect(rows(db, 'subtitle_tracks')).toEqual([1]);

    db.prepare(`DELETE FROM item_assets WHERE item_id = ? AND asset_id = ?`).run(a.itemId, subA);
    expect(rows(db, 'subtitle_tracks')).toEqual([0]);

    const b = seedItem(repo, 2);
    track.run(b.itemId, attachSubtitle(db, b.itemId, 6), null);
    expect(rows(db, 'subtitle_tracks')).toEqual([1]);
    db.prepare('DELETE FROM items WHERE id = ?').run(b.itemId);
    expect(rows(db, 'subtitle_tracks')).toEqual([0]);
  });

  it('the tables hold their rules', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const repo = new LibraryRepository(db);
    const a = seedItem(repo, 1);
    const sub = attachSubtitle(db, a.itemId, 5);
    const track = (role: string, language: string | null, position = 0) =>
      db.prepare(`INSERT INTO subtitle_tracks (item_id, asset_id, role, language, position, created_at) VALUES (?, ?, ?, ?, ?, 'now')`).run(a.itemId, sub, role, language, position);
    expect(() => track('original', 'ko')).toThrow(/CHECK/);
    expect(() => track('subtitle', 'k')).toThrow(/CHECK/);
    expect(() => track('subtitle', 'k'.repeat(36))).toThrow(/CHECK/);
    expect(() => track('subtitle', 'ko', -1)).toThrow(/CHECK/);
    track('subtitle', 'k'.repeat(35)); // the longest language the check allows
    expect(() => track('subtitle', 'ko')).toThrow(/UNIQUE/);
    const cue = (sha: string, i: number, start: number, end: number) =>
      db.prepare(`INSERT INTO cue_texts (sha256, cue_index, start_ms, end_ms, text) VALUES (?, ?, ?, ?, 't')`).run(sha, i, start, end);
    cue(SHA, 0, 0, 1);
    expect(() => cue(SHA, 1, 5, 5)).toThrow(/CHECK/);
    expect(() => cue(SHA, 1, 5, 4)).toThrow(/CHECK/);
    expect(() => cue(SHA, 1, -1, 4)).toThrow(/CHECK/);
    expect(() => cue(SHA, -1, 0, 4)).toThrow(/CHECK/);
    expect(() => cue('c'.repeat(63), 0, 0, 4)).toThrow(/CHECK/);
    expect(() => cue(SHA, 0, 0, 9)).toThrow(/UNIQUE/);
    cue('d'.repeat(64), 0, 0, 9); // the same index under another sha is fine
  });

  it('a failing 006 leaves v5 and a v5 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v5 });
    seedItem(new LibraryRepository(db), 1);
    const broken = [...v5, { version: 6, name: 'bad', sql: 'CREATE TABLE subtitle_tracks(x); CREATE TABLE subtitle_tracks(y);' }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v6 업데이트에 실패했습니다\. 데이터베이스는 v5 상태입니다\./);
    expect(currentVersion(db)).toBe(5);
    expect(tables(db)).not.toContain('subtitle_tracks');
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(1);
  });

});

describe('migration v7 (audio-time)', () => {
  const v6 = MIGRATIONS.filter((m) => m.version <= 6);
  const v7 = MIGRATIONS.filter((m) => m.version <= 7);
  const snapshotRows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const V6_TABLES = (db: Db) => tables(db).filter((t) => !t.startsWith('sqlite_') && !t.includes('_fts') && t !== 'schema_migrations');
  const NEW_COLUMNS: Record<string, string[]> = {
    tool_reads: ['ms_from', 'ms_to', 'cue_from', 'cue_to', 'track_sha256'],
    message_sources: ['at_ms'],
  };
  const withoutNew = (table: string, r: Record<string, unknown>) => {
    const copy = { ...r };
    for (const c of NEW_COLUMNS[table] ?? []) {
      expect(copy[c], `${table}.${c}`).toBeNull();
      delete copy[c];
    }
    return copy;
  };
  const SHA = 'c'.repeat(64);
  const SHA2 = 'd'.repeat(64);

  function attachSubtitle(db: Db, itemId: string, n: number): string {
    const assetId = newId();
    const sha = String(n).repeat(64);
    db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
                VALUES (?, ?, 'managed', ?, NULL, ?, 'application/x-subrip', 10, 'available', 'now', 'now')`)
      .run(assetId, sha, `assets/${sha.slice(0, 2)}/${sha}`, `s${n}.srt`);
    db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES (?, ?, 'subtitle')`).run(itemId, assetId);
    return assetId;
  }
  function seedV6(db: Db) {
    const repo = new LibraryRepository(db);
    const pdf = seedItem(repo, 1);
    const video = seedItem(repo, 2);
    db.prepare(`UPDATE items SET type = 'video' WHERE id = ?`).run(video.itemId);
    const image = seedItem(repo, 3);
    db.prepare(`UPDATE items SET type = 'image' WHERE id = ?`).run(image.itemId);
    const trashed = seedItem(repo, 4);
    db.prepare(`UPDATE items SET deleted_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`).run(trashed.itemId);
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, '현미경 관찰 기록')`).run('1'.repeat(64));
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, 'pdf', ?, 'q', 2, ?, NULL)`);
    for (const [id, p] of [['a1', 0], ['a2', 1]] as const) {
      anchor.run(id, pdf.revisionId, JSON.stringify({ kind: 'pdf', revisionId: pdf.revisionId, precision: 'page', pageIndex: p }), 'page');
    }
    anchor.run('a-span', pdf.revisionId, JSON.stringify({ kind: 'pdf', revisionId: pdf.revisionId, precision: 'span', pageIndex: 0, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' }), 'span');
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES ('n1', 'a-span', 'highlight', '{}', 'op-1', 'now', 'now')`).run();
    const subtitleAsset = attachSubtitle(db, video.itemId, 5);
    db.prepare(`INSERT INTO subtitle_tracks (item_id, asset_id, language, position, created_at) VALUES (?, ?, 'ko', 0, 'now')`).run(video.itemId, subtitleAsset);
    const cue = db.prepare(`INSERT INTO cue_texts (sha256, cue_index, start_ms, end_ms, text) VALUES (?, ?, ?, ?, ?)`);
    cue.run('5'.repeat(64), 0, 0, 1000, '칼슘 이온 농도');
    cue.run('5'.repeat(64), 1, 1000, 2000, '나트륨 이온 농도');
    cue.run('5'.repeat(64), 2, 2000, 3000, '세포막 전위');
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(pdf.itemId);
    const msg = db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, 'c1', ?, ?, ?, 't', 'complete', ?, 'now')`);
    msg.run('m0', 0, 'user', 'question', null);
    msg.run('m1', 1, 'tutor', 'answer', 'claude');
    db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label) VALUES ('m1', 'cited', 0, 'a1', 0, '1쪽')`).run();
    db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES ('c1', 'a2', 'opened_from', 'now')`).run();
    db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES ('m1', 0, 'read_pdf_pages', 'ok', ?, 0, 0, 1, 'now')`).run(pdf.revisionId);
    return { pdf, video, image };
  }

  it('upgrades a real v6 library: every row and rowid kept, foreign keys whole and on, the new columns and tables there, a v6 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v6 });
    seedV6(db);
    const names = V6_TABLES(db);
    const before = Object.fromEntries(names.map((t) => [t, snapshotRows(db, t)]));
    expect(migrate(db, { dbFile: file, migrations: v7 })).toEqual({ from: 6, to: 7, backupFile: `${file}.pre-v7.bak` });
    for (const t of names) expect(snapshotRows(db, t).map((r) => withoutNew(t, r)), t).toEqual(before[t]);
    expect(before.items).toHaveLength(4);
    expect(before.cue_texts).toHaveLength(3);
    expect(before.message_sources).toHaveLength(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    const columns = (t: string) => (db.pragma(`table_info(${t})`) as { name: string }[]).map((c) => c.name);
    expect(columns('tool_reads')).toEqual(expect.arrayContaining(['ms_from', 'ms_to', 'cue_from', 'cue_to', 'track_sha256']));
    expect(columns('message_sources')).toContain('at_ms');
    expect(tables(db)).toContain('message_images');
    const indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).pluck().all() as string[];
    expect(indexes).toEqual(expect.arrayContaining(['message_sources_cited_time', 'items_deleted_at', 'anchors_revision']));
    const triggers = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger'`).pluck().all() as string[];
    expect(triggers).toEqual(expect.arrayContaining(['cue_texts_ai', 'cue_texts_ad', 'cue_texts_au', 'page_texts_ai', 'page_texts_ad', 'page_texts_au']));
    const parents = (t: string) => (db.pragma(`foreign_key_list(${t})`) as { table: string }[]).map((r) => r.table).sort();
    expect(parents('annotations')).toEqual(['anchors']);
    expect(parents('item_assets')).toEqual(['assets', 'items']);
    expect(parents('conversations')).toEqual(['conversations', 'items']);
    expect(parents('message_images')).toEqual(['messages']);
    const snap = openDatabase(`${file}.pre-v7.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(6);
    // The trigram index still follows the cue table.
    expect(db.prepare('SELECT rowid FROM cue_texts_fts WHERE cue_texts_fts MATCH ?').all('"칼슘 이온"')).toHaveLength(1);
  });

  it('items take audio and nothing else new', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v7 });
    const insert = (type: string) => db.prepare(`INSERT INTO items (id, type, title, created_at, updated_at) VALUES (?, ?, 't', 'now', 'now')`).run(newId(), type);
    insert('audio'); // positive control before the rejection
    expect(() => insert('audio2')).toThrow(/CHECK/);
    expect(rows(db, 'items')).toEqual([1]);
  });

  it('anchors take an audio span and no audio page', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v7 });
    const { revisionId } = seedItem(new LibraryRepository(db), 1);
    const anchor = (kind: string, precision: string) =>
      db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES (?, ?, ?, '{}', 2, ?)`).run(newId(), revisionId, kind, precision);
    anchor('audio', 'span'); // positive control
    anchor('pdf', 'page');
    expect(() => anchor('audio', 'page')).toThrow(/CHECK/);
    expect(() => anchor('audio2', 'span')).toThrow(/CHECK/);
    expect(rows(db, 'anchors')).toEqual([2]);
  });

  function tutorFixture(db: Db) {
    migrate(db, { dbFile: null, migrations: v7 });
    const item = seedItem(new LibraryRepository(db), 1);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(item.itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    return item;
  }

  it('a tool read keeps a time and cue range with its track, under its rules', () => {
    const { db } = tempDb();
    const { revisionId } = tutorFixture(db);
    let seq = 0;
    const read = (c: Record<string, unknown>) => {
      const cols = { page_from: null, page_to: null, ms_from: null, ms_to: null, cue_from: null, cue_to: null, track_sha256: null, ...c };
      return db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, ms, created_at)
        VALUES ('m1', ?, 'read_transcript', 'ok', ?, @page_from, @page_to, @ms_from, @ms_to, @cue_from, @cue_to, @track_sha256, 1, 'now')`).run(seq++, revisionId, cols);
    };
    read({ ms_from: 1000, ms_to: 5000, cue_from: 2, cue_to: 4, track_sha256: SHA }); // positive control
    expect(() => read({ page_from: 0, page_to: 0, ms_from: 0, ms_to: 1 })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 5000, ms_to: 5000 })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 5000, ms_to: 4000 })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 5000 })).toThrow(/CHECK/);
    expect(() => read({ cue_from: 1, cue_to: 1, track_sha256: SHA })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 0, ms_to: 1, cue_from: 3, cue_to: 2, track_sha256: SHA })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 0, ms_to: 1, track_sha256: SHA })).toThrow(/CHECK/);
    expect(() => read({ ms_from: 0, ms_to: 1, cue_from: 1, cue_to: 1, track_sha256: 'c'.repeat(63) })).toThrow(/CHECK/);
    expect(rows(db, 'tool_reads')).toEqual([1]);
  });

  it('a message source keeps a cited or attached time', () => {
    const { db } = tempDb();
    tutorFixture(db);
    let ordinal = 0;
    const source = (role: string, atMs: number | null, pageIndex: number | null = null) =>
      db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, page_index, at_ms, label) VALUES ('m1', ?, ?, ?, ?, '0:18')`).run(role, ordinal++, pageIndex, atMs);
    source('cited', 18_000); // positive control
    expect(() => source('cited', 5000, 2)).toThrow(/CHECK/);
    expect(() => source('cited', -1)).toThrow(/CHECK/);
    expect(() => source('cited', 18_000)).toThrow(/UNIQUE/);
    source('attached', 18_000); // an attached frame at the same time is fine
    expect(rows(db, 'message_sources')).toEqual([2]);
  });

  it('message images hold their rules and go with their message', () => {
    const { db } = tempDb();
    tutorFixture(db);
    const image = (c: Record<string, unknown> = {}) => {
      const v = { mime: 'image/jpeg', width: 1280, height: 720, bytes: Buffer.alloc(10), sha256: SHA2, ordinal: 0, ...c };
      return db.prepare(`INSERT INTO message_images (message_id, ordinal, mime, width, height, bytes, sha256, created_at) VALUES ('m1', @ordinal, @mime, @width, @height, @bytes, @sha256, 'now')`).run(v);
    };
    image(); // positive control
    expect(() => image({ ordinal: 1, mime: 'image/png' })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 1, width: 1281 })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 1, height: 0 })).toThrow(/CHECK/);
    image({ ordinal: 1, bytes: Buffer.alloc(1_048_576) }); // the largest the check allows
    expect(() => image({ ordinal: 2, bytes: Buffer.alloc(1_048_577) })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 2, bytes: 'text' })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 2, bytes: Buffer.alloc(0) })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 2, sha256: 'd'.repeat(63) })).toThrow(/CHECK/);
    expect(() => image({ ordinal: 1 })).toThrow(/UNIQUE|PRIMARY/);
    expect(rows(db, 'message_images')).toEqual([2]);
    db.prepare(`DELETE FROM messages WHERE id = 'm1'`).run();
    expect(rows(db, 'message_images')).toEqual([0]);
  });

  it('a failing 007 leaves v6 and keeps the rows', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v6 });
    seedItem(new LibraryRepository(db), 1);
    const broken = [...v6, { version: 7, name: 'bad', sql: 'CREATE TABLE message_images(x); CREATE TABLE message_images(y);', foreignKeysOff: true as const }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v7 업데이트에 실패했습니다\. 데이터베이스는 v6 상태입니다\./);
    expect(currentVersion(db)).toBe(6);
    expect(tables(db)).not.toContain('message_images');
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(1);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

});

const SHA = 'c'.repeat(64);
const PSHA = '1'.repeat(64);

function seedV7(db: Db) {
  const repo = new LibraryRepository(db);
  const pdf = seedItem(repo, 1);
  const video = seedItem(repo, 2);
  db.prepare(`UPDATE items SET type = 'video' WHERE id = ?`).run(video.itemId);
  const audio = seedItem(repo, 3);
  db.prepare(`UPDATE items SET type = 'audio' WHERE id = ?`).run(audio.itemId);
  const trashed = seedItem(repo, 4);
  db.prepare(`UPDATE items SET deleted_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`).run(trashed.itemId);
  const page = db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)`);
  page.run(PSHA, 0, '현미경 관찰 기록');
  page.run(PSHA, 1, '세포막 전위');
  const assetId = newId();
  db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
              VALUES (?, ?, 'managed', 'assets/55/s', NULL, 's.srt', 'application/x-subrip', 10, 'available', 'now', 'now')`).run(assetId, '5'.repeat(64));
  db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES (?, ?, 'subtitle')`).run(video.itemId, assetId);
  db.prepare(`INSERT INTO subtitle_tracks (item_id, asset_id, language, position, created_at) VALUES (?, ?, 'ko', 0, 'now')`).run(video.itemId, assetId);
  const cue = db.prepare(`INSERT INTO cue_texts (sha256, cue_index, start_ms, end_ms, text) VALUES (?, ?, ?, ?, ?)`);
  for (const [i, t] of ['칼슘 이온 농도', '나트륨 이온 농도', '세포막 전위'].entries()) cue.run('5'.repeat(64), i, i * 1000, i * 1000 + 1000, t);
  const conv = db.prepare(`INSERT INTO conversations (id, item_id, title, agent, created_at, updated_at, deleted_at) VALUES (?, ?, ?, 'claude', ?, ?, ?)`);
  conv.run('c1', pdf.itemId, '막 전위', '2026-11-02T00:00:00.000Z', 'now', null);
  conv.run('c2', video.itemId, null, '2026-11-03T00:00:00.000Z', 'now', '2026-11-04T00:00:00.000Z');
  const msg = db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, ?, ?, ?, ?, 't', 'complete', ?, 'now')`);
  msg.run('m0', 'c1', 0, 'user', 'question', null);
  msg.run('m1', 'c1', 1, 'tutor', 'answer', 'claude');
  msg.run('m2', 'c2', 0, 'user', 'question', null);
  msg.run('m3', 'c2', 1, 'tutor', 'answer', 'claude');
  const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES (?, ?, ?, '{}', 2, 'span')`);
  anchor.run('a1', pdf.revisionId, 'pdf');
  anchor.run('a2', video.revisionId, 'video');
  const source = db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, at_ms, label, quote_snapshot) VALUES (?, ?, ?, ?, ?, ?, 'l', ?)`);
  source.run('m0', 'attached', 0, 'a1', 0, null, '구간');
  source.run('m2', 'attached', 0, 'a2', null, 4000, null);
  source.run('m1', 'cited', 0, 'a1', 1, null, null);
  source.run('m3', 'cited', 0, 'a2', null, 2000, null);
  db.prepare(`INSERT INTO message_images (message_id, ordinal, mime, width, height, bytes, sha256, created_at) VALUES ('m2', 0, 'image/jpeg', 640, 360, ?, ?, 'now')`).run(Buffer.alloc(10), SHA);
  const ctx = db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES (?, ?, 'opened_from', 'now')`);
  ctx.run('c1', 'a1');
  ctx.run('c2', 'a2');
  const read = db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, ms, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'now')`);
  read.run('m1', 0, 'read_pdf_pages', 'ok', pdf.revisionId, 0, 1, null, null, null, null, null);
  read.run('m1', 1, 'get_context', 'ok', pdf.revisionId, null, null, null, null, null, null, null);
  read.run('m3', 0, 'read_transcript', 'ok', video.revisionId, null, null, 0, 3000, 0, 2, '5'.repeat(64));
  read.run('m3', 1, 'read_pdf_pages', 'refused', null, null, null, null, null, null, null, null);
  return { pdf, video, audio, trashed };
}

describe('migration v8 (tutor-materials)', () => {
  const v7 = MIGRATIONS.filter((m) => m.version <= 7);
  const v8 = MIGRATIONS.filter((m) => m.version <= 8);
  const snapshotRows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const V7_TABLES = (db: Db) => tables(db).filter((t) => !t.startsWith('sqlite_') && !t.includes('_fts') && t !== 'schema_migrations');
  const NEW_COLUMNS: Record<string, string[]> = {
    message_sources: ['material_key', 'para_index', 'chunk_id', 'passage', 'question'],
    tool_reads: ['material_key', 'chunker', 'query', 'places'],
  };
  const withoutNew = (table: string, r: Record<string, unknown>) => {
    const copy = { ...r };
    for (const c of NEW_COLUMNS[table] ?? []) delete copy[c];
    return copy;
  };
  const indexSql = (db: Db, name: string) => db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`).pluck().get(name) as string | undefined;


  it('upgrades a real v7 library: every row kept, each session gets its A, sources and reads are filled, foreign keys whole and on, a v7 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v7 });
    seedV7(db);
    const names = V7_TABLES(db);
    const before = Object.fromEntries(names.map((t) => [t, snapshotRows(db, t)]));
    expect(migrate(db, { dbFile: file, migrations: v8 })).toEqual({ from: 7, to: 8, backupFile: `${file}.pre-v8.bak` });
    for (const t of names) expect(snapshotRows(db, t).map((r) => withoutNew(t, r)), t).toEqual(before[t]);
    expect(before.conversations).toHaveLength(2);
    expect(before.message_sources).toHaveLength(4);
    expect(before.tool_reads).toHaveLength(4);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);

    const materials = db.prepare(`SELECT conversation_id, key, item_id, title_snapshot, added_at, removed_at FROM conversation_materials ORDER BY conversation_id`).all();
    const expected = (before.conversations as { id: string; item_id: string; created_at: string }[]).map((c) => ({
      conversation_id: c.id, key: 'A', item_id: c.item_id,
      title_snapshot: (before.items as { id: string; title: string }[]).find((i) => i.id === c.item_id)!.title,
      added_at: c.created_at, removed_at: null,
    }));
    expect(materials).toEqual(expected.sort((a, b) => a.conversation_id.localeCompare(b.conversation_id)));
    expect(db.prepare(`SELECT deleted_at FROM conversations WHERE id = 'c2'`).pluck().get()).not.toBeNull();

    const sources = db.prepare(`SELECT message_id, role, material_key, passage, para_index, chunk_id, question FROM message_sources ORDER BY id`).all();
    expect(sources).toEqual([
      { message_id: 'm0', role: 'attached', material_key: 'A', passage: 'text', para_index: null, chunk_id: null, question: null },
      { message_id: 'm2', role: 'attached', material_key: 'A', passage: 'frame', para_index: null, chunk_id: null, question: null },
      { message_id: 'm1', role: 'cited', material_key: 'A', passage: null, para_index: null, chunk_id: null, question: null },
      { message_id: 'm3', role: 'cited', material_key: 'A', passage: null, para_index: null, chunk_id: null, question: null },
    ]);
    const reads = db.prepare(`SELECT tool, outcome, material_key, chunker, query, places FROM tool_reads ORDER BY id`).all();
    expect(reads).toEqual([
      { tool: 'read_pdf_pages', outcome: 'ok', material_key: 'A', chunker: null, query: null, places: null },
      { tool: 'get_context', outcome: 'ok', material_key: 'A', chunker: null, query: null, places: null },
      { tool: 'read_transcript', outcome: 'ok', material_key: 'A', chunker: null, query: null, places: null },
      { tool: 'read_pdf_pages', outcome: 'refused', material_key: null, chunker: null, query: null, places: null },
    ]);

    expect(indexSql(db, 'message_sources_cited_page')).toMatch(/material_key.*COALESCE\(para_index, -1\)/s);
    expect(indexSql(db, 'message_sources_cited_time')).toContain('material_key');
    for (const name of ['message_sources_chunk', 'conversation_materials_item', 'conversation_materials_by_item']) expect(indexSql(db, name), name).toBeDefined();
    expect(rows(db, 'extracted_chunks', 'extracted_docs')).toEqual([0, 0]);
    const snap = openDatabase(`${file}.pre-v8.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(7);
  });

  function fixture() {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v8 });
    const repo = new LibraryRepository(db);
    const a = seedItem(repo, 1);
    const b = seedItem(repo, 2);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(a.itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, 'x')`).run(PSHA);
    return { db, a, b };
  }

  it('conversation materials hold their key, title and pairing rules', () => {
    const { db, a, b } = fixture();
    const row = (c: Record<string, unknown>) => db.prepare(`INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at, removed_at)
      VALUES ('c1', @key, @item_id, @title, 'now', @removed_at)`).run({ key: 'B', item_id: b.itemId, title: 't', removed_at: null, ...c });
    row({ removed_at: 'now' }); // positive control: a removed B
    expect(() => row({ key: 'a' })).toThrow(/CHECK/);
    expect(() => row({ key: 'AA' })).toThrow(/CHECK/);
    expect(() => row({ key: 'A', item_id: a.itemId, removed_at: 'now' })).toThrow(/CHECK/);
    expect(() => row({ key: 'C' })).toThrow(/UNIQUE/); // the same item twice in a session
    expect(() => row({ key: 'D', item_id: null, title: '' })).toThrow(/CHECK/);
    expect(rows(db, 'conversation_materials')).toEqual([1]); // only the removed B: the fixture's conversation came after the backfill
  });

  it('deleting a non-home item sets item_id NULL, deleting the conversation drops the rows', () => {
    const { db, b } = fixture();
    db.prepare(`INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at) VALUES ('c1', 'B', ?, 't', 'now')`).run(b.itemId);
    db.prepare(`DELETE FROM items WHERE id = ?`).run(b.itemId);
    expect(db.prepare(`SELECT item_id FROM conversation_materials WHERE key = 'B'`).pluck().get()).toBeNull();
    db.prepare(`DELETE FROM conversations WHERE id = 'c1'`).run();
    expect(rows(db, 'conversation_materials')).toEqual([0]);
  });

  it('extracted chunks hold their limits and go with their page text', () => {
    const { db } = fixture();
    const chunk = (c: Record<string, unknown>) => db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker)
      VALUES (@sha, @page, @idx, @from, @to, 'v1')`).run({ sha: PSHA, page: 0, idx: 0, from: 0, to: 3000, ...c });
    chunk({}); // positive control: the longest paragraph
    const id = db.prepare('SELECT id FROM extracted_chunks').pluck().get() as number;
    chunk({ idx: 399, from: 5, to: 6 }); // positive control: the last index
    expect(() => chunk({ idx: 400 })).toThrow(/CHECK/);
    expect(() => chunk({ idx: 1, from: 5, to: 5 })).toThrow(/CHECK/);
    expect(() => chunk({ idx: 1, from: 0, to: 3001 })).toThrow(/CHECK/);
    expect(() => chunk({ idx: 1, page: 9 })).toThrow(/FOREIGN KEY/);
    db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, page_index, para_index, chunk_id, label) VALUES ('m1', 'cited', 0, 0, 0, ?, 'l')`).run(id);
    db.prepare(`DELETE FROM page_texts WHERE sha256 = ? AND page_index = 0`).run(PSHA);
    expect(rows(db, 'extracted_chunks')).toEqual([0]);
    expect(db.prepare('SELECT chunk_id FROM message_sources').pluck().get()).toBeNull();
  });

  it('extracted docs hold their limits', () => {
    const { db } = fixture();
    const doc = (c: Record<string, unknown>) => db.prepare(`INSERT INTO extracted_docs (sha256, extractor, page_count, outline_json) VALUES (@sha, 'pdfjs', @pages, @outline)`)
      .run({ sha: SHA, pages: 1, outline: '[]', ...c });
    doc({}); // positive control
    expect(() => doc({ sha: 'd'.repeat(64), pages: 0 })).toThrow(/CHECK/);
    expect(() => doc({ sha: 'd'.repeat(64), outline: 'x' })).toThrow(/CHECK/);
    expect(() => doc({ sha: 'd'.repeat(63) })).toThrow(/CHECK/);
    expect(rows(db, 'extracted_docs')).toEqual([1]);
  });

  it('message sources hold the key, paragraph, passage and question rules, and their unique indexes', () => {
    const { db } = fixture();
    let ordinal = 0;
    const source = (c: Record<string, unknown>) => db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, page_index, at_ms, para_index, passage, question, material_key, label)
      VALUES ('m1', @role, @ordinal, @page, @at, @para, @passage, @question, @key, 'l')`)
      .run({ role: 'cited', ordinal: ordinal++, page: 3, at: null, para: null, passage: null, question: null, key: 'A', ...c });
    source({ role: 'attached', passage: 'text', question: 'q' }); // positive controls
    source({ para: 0 });
    expect(() => source({ key: 'a' })).toThrow(/CHECK/);
    expect(() => source({ page: 4, para: 400 })).toThrow(/CHECK/);
    expect(() => source({ page: null, at: 5, para: 1 })).toThrow(/CHECK/);
    expect(() => source({ page: 5, passage: 'x' })).toThrow(/CHECK/);
    expect(() => source({ page: 6, question: 'q' })).toThrow(/CHECK/);
    expect(() => source({ role: 'attached', page: 7, question: 'q'.repeat(201) })).toThrow(/CHECK/);
    source({ role: 'attached', page: 8, question: 'q'.repeat(200) });
    // the page citation (para NULL) and the paragraph citation (para 0) of one page coexist; the same paragraph twice does not
    source({ page: 3 });
    expect(() => source({ page: 3, para: 0 })).toThrow(/UNIQUE/);
    expect(() => source({ page: 3 })).toThrow(/UNIQUE/);
    source({ page: 3, key: 'B' });
    source({ page: null, at: 9000 });
    expect(() => source({ page: null, at: 9000 })).toThrow(/UNIQUE/);
    source({ page: null, at: 9000, key: 'B' });
  });

  it('tool reads hold the key, query, places and chunker rules', () => {
    const { db, a } = fixture();
    let seq = 0;
    const read = (c: Record<string, unknown>) => db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, material_key, chunker, query, places, ms, created_at)
      VALUES ('m1', ?, 'search_materials', 'ok', ?, @key, @chunker, @query, @places, 1, 'now')`)
      .run(seq++, a.revisionId, { key: 'A', chunker: 'v1', query: 'q', places: 20, ...c });
    read({}); // positive control
    expect(() => read({ key: 'a' })).toThrow(/CHECK/);
    expect(() => read({ places: 21 })).toThrow(/CHECK/);
    expect(() => read({ query: '' })).toThrow(/CHECK/);
    expect(() => read({ chunker: 'c'.repeat(33) })).toThrow(/CHECK/);
    expect(rows(db, 'tool_reads')).toEqual([1]);
  });

  it('a failing 008 leaves v7 and keeps the rows', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v7 });
    seedV7(db);
    const broken = [...v7, { version: 8, name: 'bad', sql: 'CREATE TABLE extracted_docs(x); CREATE TABLE extracted_docs(y);' }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v8 업데이트에 실패했습니다\. 데이터베이스는 v7 상태입니다\./);
    expect(currentVersion(db)).toBe(7);
    expect(rows(db, 'message_sources')).toEqual([4]);
    expect(tables(db)).not.toContain('extracted_docs');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

});

describe('migration v9 (annotations)', () => {
  const v8 = MIGRATIONS.filter((m) => m.version <= 8);
  const snapshotRows = (db: Db, table: string) => db.prepare(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`).all() as Record<string, unknown>[];
  const V8_TABLES = (db: Db) => tables(db).filter((t) => !t.startsWith('sqlite_') && !t.includes('_fts') && t !== 'schema_migrations' && t !== 'annotations');
  const indexNames = (db: Db) => (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all() as { name: string }[]).map((r) => r.name);
  const NOW = '2026-11-20T00:00:00.000Z';

  /** A v8 library plus three synthetic v8 annotations: a highlight (colour '3'), a stroke (colour NULL), an orphan note. */
  function seedV8(db: Db) {
    const seeded = seedV7(db);
    db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
                VALUES ('orphan-asset', ?, 'managed', 'assets/77/o', NULL, 'o.pdf', 'application/pdf', 10, 'available', 'now', 'now')`).run('7'.repeat(64));
    db.prepare(`INSERT INTO source_revisions (id, asset_id, hash, parent_revision_id, renderer_version, created_at) VALUES ('orphan-rev', 'orphan-asset', ?, NULL, NULL, 'now')`).run('7'.repeat(64));
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES ('a-orphan', 'orphan-rev', 'pdf', '{}', 2, 'span')`).run();
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES ('a-pdf-2', ?, 'pdf', '{}', 2, 'span')`).run(seeded.pdf.revisionId);
    const ann = db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, color, operation_id, created_at, updated_at) VALUES (?, ?, ?, '{"x":1}', ?, ?, ?, ?)`);
    ann.run('h1', 'a1', 'highlight', '3', 'op-h', NOW, NOW);
    ann.run('s1', 'a-pdf-2', 'stroke', null, 'op-s', NOW, NOW);
    ann.run('o1', 'a-orphan', 'note', null, 'op-o', NOW, NOW);
    return seeded;
  }

  it('upgrades a real v8 library: every other row kept, notes moved to their item, strokes become ink, the orphan dropped, new tables and indexes made, a v8 snapshot', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v8 });
    const seeded = seedV8(db);
    const names = V8_TABLES(db);
    const before = Object.fromEntries(names.map((t) => [t, snapshotRows(db, t)]));
    expect(migrate(db, { dbFile: file })).toEqual({ from: 8, to: 9, backupFile: `${file}.pre-v9.bak` });
    for (const t of names) expect(snapshotRows(db, t), t).toEqual(before[t]);
    expect(before.items).toHaveLength(4);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);

    expect(db.prepare(`SELECT id, item_id, anchor_id, type, color, body_json, version, operation_id, origin_message_id, created_at, updated_at, deleted_at FROM annotations ORDER BY id`).all()).toEqual([
      { id: 'h1', item_id: seeded.pdf.itemId, anchor_id: 'a1', type: 'highlight', color: 3, body_json: '{"x":1}', version: 1, operation_id: 'op-h', origin_message_id: null, created_at: NOW, updated_at: NOW, deleted_at: null },
      { id: 's1', item_id: seeded.pdf.itemId, anchor_id: 'a-pdf-2', type: 'ink', color: 1, body_json: '{"x":1}', version: 1, operation_id: 'op-s', origin_message_id: null, created_at: NOW, updated_at: NOW, deleted_at: null },
    ]);
    expect(tables(db)).toEqual(expect.arrayContaining(['annotation_texts', 'annotation_images', 'cards', 'message_proposals', 'annotation_texts_fts']));
    expect(indexNames(db)).toEqual(expect.arrayContaining([
      'annotations_anchor', 'annotations_item', 'annotations_deleted', 'annotations_origin', 'cards_item', 'cards_anchor', 'cards_origin',
      'message_proposals_anchor', 'message_proposals_annotation', 'message_proposals_card',
    ]));
    expect(rows(db, 'annotation_texts', 'annotation_images', 'cards', 'message_proposals')).toEqual([0, 0, 0, 0]);
    const snap = openDatabase(`${file}.pre-v9.bak`);
    dbs.push(snap);
    expect(currentVersion(snap)).toBe(8);
  });

  function fixture() {
    const { db } = tempDb();
    migrate(db, { dbFile: null });
    const repo = new LibraryRepository(db);
    const a = seedItem(repo, 1);
    const b = seedItem(repo, 2);
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES ('an1', ?, 'pdf', '{}', 2, 'span')`).run(a.revisionId);
    db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES ('an2', ?, 'pdf', '{}', 2, 'span')`).run(a.revisionId);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(a.itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    let n = 0;
    const note = (c: Record<string, unknown> = {}) => db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, origin_message_id, created_at, updated_at)
      VALUES (@id, @item_id, @anchor_id, @type, @color, @body, @op, @origin, 'now', 'now')`)
      .run({ id: `n${n++}`, item_id: a.itemId, anchor_id: 'an1', type: 'note', color: 1, body: '{}', op: 'op', origin: null, ...c });
    return { db, a, b, note };
  }

  it('annotations hold their type, colour, body and operation rules; one operation may write several rows', () => {
    const { db, note } = fixture();
    note(); // positive control
    for (const type of ['highlight', 'underline', 'ink', 'memo', 'frame']) note({ type });
    expect(() => note({ type: 'stroke' })).toThrow(/CHECK/);
    note({ color: 8 });
    expect(() => note({ color: 0 })).toThrow(/CHECK/);
    expect(() => note({ color: 9 })).toThrow(/CHECK/);
    expect(() => note({ body: 'x' })).toThrow(/CHECK/);
    note({ body: `"${'x'.repeat(262_142)}"` }); // exactly 262,144 characters
    expect(() => note({ body: `"${'x'.repeat(262_143)}"` })).toThrow(/CHECK/); // 262,145
    expect(() => note({ op: '' })).toThrow(/CHECK/);
    expect(() => note({ op: 'o'.repeat(65) })).toThrow(/CHECK/);
    note({ op: 'same' });
    note({ op: 'same' }); // no UNIQUE on operation_id
    expect(db.prepare(`SELECT COUNT(*) FROM annotations WHERE operation_id = 'same'`).pluck().get()).toBe(2);
  });

  it('annotation texts hold their length and one row per note', () => {
    const { note, db } = fixture();
    note({ id: 'x1' });
    note({ id: 'x2' });
    const text = (c: Record<string, unknown>) => db.prepare(`INSERT INTO annotation_texts (annotation_id, text) VALUES (@id, @text)`).run({ id: 'x1', text: '세포막', ...c });
    text({}); // positive control
    expect(() => text({ id: 'x2', text: '' })).toThrow(/CHECK/);
    expect(() => text({ id: 'x2', text: 'ㄱ'.repeat(4001) })).toThrow(/CHECK/);
    text({ id: 'x2', text: 'ㄱ'.repeat(4000) });
    expect(() => text({ text: '둘째' })).toThrow(/UNIQUE/);
  });

  it('annotation images hold the mime, size, byte and sha rules', () => {
    const { db, note } = fixture();
    for (const id of ['i1', 'i2', 'i3']) note({ id, type: 'frame' });
    const image = (c: Record<string, unknown>) => db.prepare(`INSERT INTO annotation_images (annotation_id, mime, width, height, bytes, sha256, created_at) VALUES (@id, @mime, @width, @height, @bytes, @sha, 'now')`)
      .run({ id: 'i1', mime: 'image/jpeg', width: 1280, height: 720, bytes: Buffer.alloc(1_048_576), sha: 'a'.repeat(64), ...c });
    image({}); // positive control: the largest the limits allow
    expect(() => image({ id: 'i2', mime: 'image/png' })).toThrow(/CHECK/);
    expect(() => image({ id: 'i2', width: 1281 })).toThrow(/CHECK/);
    expect(() => image({ id: 'i2', width: 0 })).toThrow(/CHECK/);
    expect(() => image({ id: 'i2', bytes: Buffer.alloc(1_048_577) })).toThrow(/CHECK/);
    expect(() => image({ id: 'i2', bytes: Buffer.alloc(0) })).toThrow(/CHECK/);
    expect(() => image({ id: 'i2', sha: 'a'.repeat(63) })).toThrow(/CHECK/);
    image({ id: 'i3', bytes: Buffer.alloc(1) });
    expect(() => image({ id: 'i1' })).toThrow(/UNIQUE|PRIMARY/);
  });

  it('cards hold their kind and length rules', () => {
    const { db, a } = fixture();
    const card = (c: Record<string, unknown>) => db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at)
      VALUES (@id, @item, 'an1', @kind, @question, @answer, 'op', 'now', 'now')`).run({ id: newId(), item: a.itemId, kind: 'check', question: 'q'.repeat(500), answer: 'a'.repeat(1000), ...c });
    card({}); // positive control: both at their limit
    expect(() => card({ kind: 'x' })).toThrow(/CHECK/);
    expect(() => card({ question: 'q'.repeat(501) })).toThrow(/CHECK/);
    expect(() => card({ question: '' })).toThrow(/CHECK/);
    expect(() => card({ answer: 'a'.repeat(1001) })).toThrow(/CHECK/);
    expect(rows(db, 'cards')).toEqual([1]);
  });

  it('message proposals hold the ordinal and the four state pairings', () => {
    const { db, a, note } = fixture();
    note({ id: 'p-note' });
    db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at) VALUES ('p-card', ?, 'an1', 'check', 'q', 'a', 'op', 'now', 'now')`).run(a.itemId);
    let ordinal = 0;
    const proposal = (c: Record<string, unknown>) => db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, anchor_id, place_json, label, body_json, state, annotation_id, card_id, created_at, decided_at)
      VALUES ('m1', @ordinal, @kind, 'an1', '{}', 'l', '{}', @state, @annotation, @card, 'now', @decided)`)
      .run({ ordinal: ordinal++, kind: 'note', state: 'pending', annotation: null, card: null, decided: null, ...c });
    proposal({}); // positive controls: pending, dismissed, accepted with a note, accepted check with a card
    proposal({ state: 'dismissed', decided: 'now' });
    proposal({ state: 'accepted', decided: 'now', annotation: 'p-note' });
    proposal({ kind: 'check', state: 'accepted', decided: 'now', card: 'p-card' });
    expect(() => proposal({ ordinal: 4 })).toThrow(/CHECK/);
    expect(() => proposal({ ordinal: 0 })).toThrow(/UNIQUE|PRIMARY/);
    expect(() => proposal({ ordinal: 0, state: 'pending', decided: 'now' })).toThrow(/CHECK/);
    expect(() => proposal({ ordinal: 0, state: 'dismissed', annotation: 'p-note', decided: 'now' })).toThrow(/CHECK/);
    expect(() => proposal({ ordinal: 0, kind: 'check', state: 'accepted', annotation: 'p-note', card: 'p-card', decided: 'now' })).toThrow(/CHECK/);
    expect(() => proposal({ ordinal: 0, kind: 'note', state: 'accepted', card: 'p-card', decided: 'now' })).toThrow(/CHECK/);
    expect(rows(db, 'message_proposals')).toEqual([4]);
  });

  it('the text index follows an insert, an edit and a delete', () => {
    const { db, note } = fixture();
    note({ id: 'f1' });
    const hits = () => db.prepare(`SELECT COUNT(*) FROM annotation_texts_fts WHERE annotation_texts_fts MATCH '세포막'`).pluck().get();
    db.prepare(`INSERT INTO annotation_texts (annotation_id, text) VALUES ('f1', '세포막 전위')`).run();
    expect(hits()).toBe(1);
    db.prepare(`UPDATE annotation_texts SET text = '칼슘 이온' WHERE annotation_id = 'f1'`).run();
    expect(hits()).toBe(0);
    db.prepare(`UPDATE annotation_texts SET text = '세포막 전위' WHERE annotation_id = 'f1'`).run();
    expect(hits()).toBe(1);
    db.prepare(`DELETE FROM annotation_texts WHERE annotation_id = 'f1'`).run();
    expect(hits()).toBe(0);
  });

  it('deleting follows the references: an item takes its notes, texts, index rows, images and cards; a message and a note only null their pointers; an anchor in use stays', () => {
    const { db, a, note } = fixture();
    const hits = () => db.prepare(`SELECT COUNT(*) FROM annotation_texts_fts WHERE annotation_texts_fts MATCH '세포막'`).pluck().get();
    note({ id: 'd1', origin: 'm1' });
    note({ id: 'd2', type: 'frame' });
    db.prepare(`INSERT INTO annotation_texts (annotation_id, text) VALUES ('d1', '세포막')`).run();
    db.prepare(`INSERT INTO annotation_images (annotation_id, mime, width, height, bytes, sha256, created_at) VALUES ('d2', 'image/jpeg', 1, 1, ?, ?, 'now')`).run(Buffer.alloc(1), 'a'.repeat(64));
    db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at) VALUES ('k1', ?, 'an2', 'check', 'q', 'a', 'op', 'now', 'now')`).run(a.itemId);
    db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, anchor_id, place_json, label, body_json, state, annotation_id, created_at, decided_at)
                VALUES ('m1', 0, 'note', 'an1', '{}', 'l', '{}', 'accepted', 'd1', 'now', 'now')`).run();
    expect(() => db.prepare(`DELETE FROM anchors WHERE id = 'an1'`).run()).toThrow(/FOREIGN KEY/); // RESTRICT
    expect(() => db.prepare(`DELETE FROM anchors WHERE id = 'an2'`).run()).toThrow(/FOREIGN KEY/); // a card's anchor too
    db.prepare(`DELETE FROM annotations WHERE id = 'd1'`).run();
    expect(db.prepare(`SELECT annotation_id FROM message_proposals`).pluck().get()).toBeNull();
    expect(rows(db, 'annotation_texts')).toEqual([0]);
    expect(hits()).toBe(0);
    note({ id: 'd3', origin: 'm1' });
    db.prepare(`DELETE FROM message_proposals`).run();
    db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, anchor_id, place_json, label, body_json, created_at) VALUES ('m1', 0, 'note', 'an1', '{}', 'l', '{}', 'now')`).run();
    db.prepare(`DELETE FROM conversations WHERE id = 'c1'`).run(); // messages cascade away
    expect(db.prepare(`SELECT origin_message_id FROM annotations WHERE id = 'd3'`).pluck().get()).toBeNull();
    expect(rows(db, 'message_proposals')).toEqual([0]);
    note({ id: 'd4' });
    db.prepare(`INSERT INTO annotation_texts (annotation_id, text) VALUES ('d4', '세포막')`).run();
    expect(hits()).toBe(1);
    db.prepare(`DELETE FROM items WHERE id = ?`).run(a.itemId);
    expect(rows(db, 'annotations', 'annotation_texts', 'annotation_images', 'cards')).toEqual([0, 0, 0, 0]);
    expect(hits()).toBe(0);
  });

  it('the copy keeps what it can: bad or over-long JSON becomes {}, an odd colour becomes 1, a deleted row stays deleted, a shared asset goes to the earliest item', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v8 });
    const seeded = seedV8(db);
    const assetId = db.prepare(`SELECT asset_id FROM item_assets WHERE item_id = ? AND role = 'original'`).pluck().get(seeded.pdf.itemId) as string;
    // A second item on the same original asset, created long before the first.
    db.prepare(`INSERT INTO items (id, type, title, metadata_json, created_at, updated_at) VALUES ('older', 'pdf', 'older', '{}', '2000-01-01T00:00:00.000Z', '2000-01-01T00:00:00.000Z')`).run();
    db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES ('older', ?, 'original')`).run(assetId);
    for (const id of ['an-bad', 'an-long', 'an-col10', 'an-colx', 'an-col0', 'an-del', 'an-shared']) {
      db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES (?, ?, 'pdf', '{}', 2, 'span')`).run(id, seeded.pdf.revisionId);
    }
    const ann = db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, color, version, operation_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    ann.run('bad', 'an-bad', 'note', '{not json', '2', 1, 'op-bad', NOW, NOW, null);
    ann.run('long', 'an-long', 'note', JSON.stringify({ t: 'x'.repeat(262_144) }), '2', 1, 'op-long', NOW, NOW, null);
    ann.run('col10', 'an-col10', 'highlight', '{"k":1}', '10', 1, 'op-c10', NOW, NOW, null);
    ann.run('colx', 'an-colx', 'highlight', '{"k":1}', 'x', 1, 'op-cx', NOW, NOW, null);
    ann.run('col0', 'an-col0', 'highlight', '{"k":1}', '0', 1, 'op-c0', NOW, NOW, null);
    ann.run('del', 'an-del', 'highlight', '{"k":1}', '8', 4, 'op-del', NOW, '2026-11-21T00:00:00.000Z', '2026-11-22T00:00:00.000Z');
    ann.run('shared', 'an-shared', 'note', '{"k":1}', '5', 1, 'op-sh', NOW, NOW, null);
    migrate(db, { dbFile: file });
    const got = Object.fromEntries((db.prepare(`SELECT id, item_id, type, color, body_json, version, updated_at, deleted_at FROM annotations`).all() as Array<Record<string, unknown> & { id: string }>).map((r) => [r.id, r]));
    expect(got.bad).toMatchObject({ body_json: '{}', color: 2, type: 'note' });
    expect(got.long).toMatchObject({ body_json: '{}', color: 2 });
    expect(got.col10).toMatchObject({ color: 1, body_json: '{"k":1}' });
    expect(got.colx).toMatchObject({ color: 1 });
    expect(got.col0).toMatchObject({ color: 1 });
    expect(got.del).toMatchObject({ color: 8, version: 4, updated_at: '2026-11-21T00:00:00.000Z', deleted_at: '2026-11-22T00:00:00.000Z' });
    expect(got.shared).toMatchObject({ item_id: 'older', color: 5 });
    expect(Object.keys(got)).toHaveLength(9); // h1, s1 and the seven above; the orphan is the only one dropped
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('a failure after the DROP and RENAME rolls the whole migration back to v8', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v8 });
    seedV8(db);
    const real = MIGRATIONS.find((m) => m.version === 9)!;
    // The real 009 runs to its end (rebuilt and renamed annotations, all new tables), then fails on the last statement.
    const broken = [...v8, { version: 9, name: 'late-failure', sql: `${real.sql}\nCREATE TABLE cards (x);` }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v9 업데이트에 실패했습니다\. 데이터베이스는 v8 상태입니다\./);
    expect(currentVersion(db)).toBe(8);
    expect(db.prepare(`SELECT id, type, color FROM annotations ORDER BY id`).all()).toEqual([
      { id: 'h1', type: 'highlight', color: '3' }, { id: 'o1', type: 'note', color: null }, { id: 's1', type: 'stroke', color: null },
    ]);
    expect(db.prepare(`SELECT name FROM pragma_table_info('annotations')`).pluck().all()).not.toContain('item_id');
    for (const t of ['annotations_v9', 'cards', 'annotation_texts', 'annotation_images', 'message_proposals', 'annotation_texts_fts']) expect(tables(db), t).not.toContain(t);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'annotation_texts%' OR name LIKE 'cards%'`).all()).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    // and the library still migrates cleanly afterwards
    expect(migrate(db, { dbFile: file })).toMatchObject({ from: 8, to: 9 });
  });

  it('a failing 009 leaves v8 and keeps the rows', () => {
    const { db, file } = tempDb();
    migrate(db, { dbFile: file, migrations: v8 });
    seedV8(db);
    const broken = [...v8, { version: 9, name: 'bad', sql: 'CREATE TABLE cards(x); CREATE TABLE cards(y);' }];
    expect(() => migrate(db, { dbFile: file, migrations: broken })).toThrow(/^v9 업데이트에 실패했습니다\. 데이터베이스는 v8 상태입니다\./);
    expect(currentVersion(db)).toBe(8);
    expect(rows(db, 'annotations')).toEqual([3]);
    expect(tables(db)).not.toContain('cards');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});
