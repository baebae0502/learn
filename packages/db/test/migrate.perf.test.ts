import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LibraryRepository, MIGRATIONS, migrate, openDatabase, type Db } from '../src/index';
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
  it('10,000 items rebuild within a second', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v3 });
    const repo = new LibraryRepository(db);
    const { itemId, revisionId } = seedItem(repo, 1);
    const assetId = db.prepare('SELECT asset_id FROM item_assets WHERE item_id = ?').pluck().get(itemId) as string;
    const now = nowIso();
    repo.insertItemsForAsset(Array.from({ length: 10_000 }, (_, i) => ({
      id: newId(), type: 'pdf' as const, title: `n${i}`, createdAt: now, metadataJson: '{}', assetId, revisionId,
    })));
    const t0 = performance.now();
    migrate(db, { dbFile: null, migrations: upTo4 });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-004', ms);
    expect(ms).toBeLessThan(1000);
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(10_001);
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
  it('10,000 anchors rebuild within a second', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v4 });
    const { revisionId } = seedItem(new LibraryRepository(db), 1);
    const insert = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, 'pdf', ?, 'q', 2, 'span', ?)`);
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        insert.run(newId(), revisionId, JSON.stringify({ kind: 'pdf', revisionId, precision: 'span', pageIndex: i % 50, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' }),
          JSON.stringify({ quote: { exact: 'q', prefix: '', suffix: '' } }));
      }
    })();
    const t0 = performance.now();
    migrate(db, { dbFile: null, migrations: v5 });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-005', ms);
    expect(ms).toBeLessThan(1000);
    expect(db.prepare('SELECT COUNT(*) FROM anchors').pluck().get()).toBe(10_000);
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
  it('10,000 items migrate within a second', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v5 });
    const repo = new LibraryRepository(db);
    const { itemId, revisionId } = seedItem(repo, 1);
    const assetId = db.prepare('SELECT asset_id FROM item_assets WHERE item_id = ?').pluck().get(itemId) as string;
    const now = nowIso();
    repo.insertItemsForAsset(Array.from({ length: 10_000 }, (_, i) => ({
      id: newId(), type: 'pdf' as const, title: `n${i}`, createdAt: now, metadataJson: '{}', assetId, revisionId,
    })));
    const t0 = performance.now();
    migrate(db, { dbFile: null, migrations: v6 });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-006', ms);
    expect(ms).toBeLessThan(1000);
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(10_001);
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
  function tutorFixture(db: Db) {
    migrate(db, { dbFile: null, migrations: v7 });
    const item = seedItem(new LibraryRepository(db), 1);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(item.itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    return item;
  }
  it('10,000 items, anchors and tool reads migrate within two seconds', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v6 });
    const repo = new LibraryRepository(db);
    const { itemId, revisionId } = seedItem(repo, 1);
    const assetId = db.prepare('SELECT asset_id FROM item_assets WHERE item_id = ?').pluck().get(itemId) as string;
    const now = nowIso();
    repo.insertItemsForAsset(Array.from({ length: 10_000 }, (_, i) => ({
      id: newId(), type: 'pdf' as const, title: `n${i}`, createdAt: now, metadataJson: '{}', assetId, revisionId,
    })));
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, quote, schema_version, precision, text_json) VALUES (?, ?, 'pdf', ?, 'q', 2, 'span', NULL)`);
    db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES ('c1', ?, 'claude', 'now', 'now')`).run(itemId);
    db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES ('m1', 'c1', 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`).run();
    const read = db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES ('m1', ?, 'read_pdf_pages', 'ok', ?, 0, 0, 1, 'now')`);
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        anchor.run(newId(), revisionId, JSON.stringify({ kind: 'pdf', revisionId, precision: 'span', pageIndex: i % 50, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' }));
        read.run(i, revisionId);
      }
    })();
    const t0 = performance.now();
    migrate(db, { dbFile: null, migrations: v7 });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-007', ms);
    expect(ms).toBeLessThan(2000);
    expect(db.prepare('SELECT COUNT(*) FROM items').pluck().get()).toBe(10_001);
    expect(db.prepare('SELECT COUNT(*) FROM anchors').pluck().get()).toBe(10_000);
    expect(db.prepare('SELECT COUNT(*) FROM tool_reads').pluck().get()).toBe(10_000);
  });
});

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
  const SHA = 'c'.repeat(64);
  const PSHA = '1'.repeat(64);
  const indexSql = (db: Db, name: string) => db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`).pluck().get(name) as string | undefined;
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
  it('10,000 sessions, 40,000 sources and 40,000 tool reads migrate within two seconds', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v7 });
    const { itemId, revisionId } = seedItem(new LibraryRepository(db), 1);
    const conv = db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES (?, ?, 'claude', 'now', 'now')`);
    const msg = db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, ?, 0, 'tutor', 'answer', 't', 'complete', 'claude', 'now')`);
    const source = db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, page_index, label) VALUES (?, ?, ?, ?, 'l')`);
    const read = db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms, created_at) VALUES (?, ?, 'read_pdf_pages', 'ok', ?, 0, 0, 1, 'now')`);
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        const c = `c${i}`;
        const m = `m${i}`;
        conv.run(c, itemId);
        msg.run(m, c);
        source.run(m, 'attached', 0, 0);
        for (let k = 0; k < 3; k++) source.run(m, 'cited', k, k);
        for (let k = 0; k < 4; k++) read.run(m, k, revisionId);
      }
    })();
    const t0 = performance.now();
    migrate(db, { dbFile: null, migrations: v8 });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-008', ms);
    expect(ms).toBeLessThan(2000);
    expect(rows(db, 'conversation_materials', 'message_sources', 'tool_reads')).toEqual([10_000, 40_000, 40_000]);
  });
});

describe('migration v9 (annotations)', () => {
  const v8 = MIGRATIONS.filter((m) => m.version <= 8);
  it('10,000 items, 10,000 anchors and 10,000 synthetic annotations migrate within two seconds', () => {
    const { db } = tempDb();
    migrate(db, { dbFile: null, migrations: v8 });
    const asset = db.prepare(`INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
                              VALUES (?, ?, 'managed', ?, NULL, 'f.pdf', 'application/pdf', 10, 'available', 'now', 'now')`);
    const item = db.prepare(`INSERT INTO items (id, type, title, metadata_json, created_at, updated_at) VALUES (?, 'pdf', 't', '{}', ?, ?)`);
    const link = db.prepare(`INSERT INTO item_assets (item_id, asset_id, role) VALUES (?, ?, 'original')`);
    const rev = db.prepare(`INSERT INTO source_revisions (id, asset_id, hash, parent_revision_id, renderer_version, created_at) VALUES (?, ?, ?, NULL, NULL, 'now')`);
    const anchor = db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version, precision) VALUES (?, ?, 'pdf', '{}', 2, 'span')`);
    const ann = db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, color, operation_id, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?, 'now', 'now')`);
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        const sha = i.toString(16).padStart(64, '0');
        asset.run(`as${i}`, sha, `assets/${sha.slice(0, 2)}/${sha}`);
        item.run(`it${i}`, 'now', 'now');
        link.run(`it${i}`, `as${i}`);
        rev.run(`rv${i}`, `as${i}`, sha);
        anchor.run(`an${i}`, `rv${i}`);
        ann.run(`n${i}`, `an${i}`, i % 2 ? 'stroke' : 'highlight', String((i % 8) + 1), `op${i}`);
      }
    })();
    const t0 = performance.now();
    migrate(db, { dbFile: null });
    const ms = performance.now() - t0;
    console.log('[measure] migrate-009', ms);
    expect(ms).toBeLessThan(2000);
    expect(rows(db, 'annotations')).toEqual([10_000]);
    // content, not only the count: every row has its own item, the converted type and colour, and its operation
    for (const i of [0, 1, 4_999, 5_000, 9_998, 9_999]) {
      expect(db.prepare('SELECT item_id, anchor_id, type, color, body_json, operation_id FROM annotations WHERE id = ?').get(`n${i}`), `n${i}`).toEqual({
        item_id: `it${i}`, anchor_id: `an${i}`, type: i % 2 ? 'ink' : 'highlight', color: (i % 8) + 1, body_json: '{}', operation_id: `op${i}`,
      });
    }
    expect(db.prepare(`SELECT COUNT(*) FROM annotations WHERE type = 'ink'`).pluck().get()).toBe(5_000);
    expect(db.prepare('SELECT COUNT(DISTINCT item_id) FROM annotations').pluck().get()).toBe(10_000);
  });
});
