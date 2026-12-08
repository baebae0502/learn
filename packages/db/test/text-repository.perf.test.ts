import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDF_TEXT_EXTRACTOR_V1, bodyQueryWords, extractKey, newId, nowIso, type Cue } from '@learn/domain';
import { SubtitlesRepository, TextRepository, type AssetRow, type Db } from '../src/index';
import { freshDb, seedItem } from './fixtures';
let db: Db;

let texts: TextRepository;

const T = (n: number) => `2026-11-0${n}T00:00:00.000Z`;

beforeEach(() => {
  db = freshDb();
  texts = new TextRepository(db);
});

afterEach(() => db.close());

const jobRows = () => db.prepare('SELECT dedupe_key, state FROM jobs ORDER BY rowid').all();

const setPayload = (sha: string, patch: Record<string, unknown>, state?: string, error?: string) => {
  const row = db.prepare('SELECT payload_json FROM jobs WHERE dedupe_key = ?').get(extractKey(sha)) as { payload_json: string };
  db.prepare('UPDATE jobs SET payload_json = ?, state = COALESCE(?, state), error = ? WHERE dedupe_key = ?')
    .run(JSON.stringify({ ...JSON.parse(row.payload_json), ...patch }), state ?? null, error ?? null, extractKey(sha));
};

/** The page batches of these tests carry no paragraphs. */

const none = (t: readonly string[]): never[][] => t.map(() => []);

const pageRows = (sha: string) => db.prepare('SELECT page_index, text FROM page_texts WHERE sha256 = ? ORDER BY page_index').all(sha);

/** A running job for a fresh PDF. */

function running(): { sha: string; jobId: string } {
  const { asset } = seedItem(db);
  texts.backfill(T(1));
  const { id } = texts.next()!;
  texts.start(id, T(1));
  return { sha: asset.sha256, jobId: id };
}













// ---- v1 to v2 in place (spec 7.4, P-6, P-7) ----

const V1 = PDF_TEXT_EXTRACTOR_V1;

const payloadOf = (sha: string, patch: Record<string, unknown> = {}) =>
  JSON.stringify({ sha256: sha, type: 'pdf', nextPage: 0, pages: null, numPages: null, chars: 0, truncated: false, ...patch });

/** A job row of one extractor version, whatever its state. */

function putJob(sha: string, extractor: string, state: string, patch: Record<string, unknown> = {}, error: string | null = null): string {
  const id = newId();
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, error, attempts, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, ?, ?, 1, ?, ?, ?)`)
    .run(id, extractKey(sha, extractor), state, error, payloadOf(sha, patch), T(1), T(1));
  return id;
}

/** A PDF with v1's stored text: `pages` pages and a done v1 job. */

function v1Done(pages = 100, perPage = 200): string {
  const { asset } = seedItem(db);
  const sha = asset.sha256;
  const insert = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
  for (let p = 0; p < pages; p++) insert.run(sha, p, `old${p} ${'w'.repeat(perPage)}`);
  putJob(sha, V1, 'done', { nextPage: pages, pages, chars: pages * perPage });
  return sha;
}

/** Starts the v2 job (queued by backfill) of a file and returns its id. */

function startV2(sha: string): string {
  texts.backfill(T(2));
  const job = texts.next(undefined, sha)!;
  expect(job.sha256).toBe(sha);
  texts.start(job.id, T(2));
  return job.id;
}

const ftsRowids = (sha: string) => db.prepare('SELECT rowid FROM page_texts_fts WHERE rowid IN (SELECT id FROM page_texts WHERE sha256 = ?) ORDER BY rowid').pluck().all(sha);

const fts = (word: string) => db.prepare('SELECT rowid FROM page_texts_fts WHERE page_texts_fts MATCH ?').pluck().all(`"${word}"`);

const chunkRows = (sha: string) => db.prepare('SELECT page_index, chunk_index, char_from, char_to, chunker FROM extracted_chunks WHERE sha256 = ? ORDER BY page_index, chunk_index').all(sha);


describe('bodyHits and cueHits (the tutor\'s search: where each match lies)', () => {
  const put = (sha: string, page: number, text: string) =>
    db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)').run(sha, page, text.normalize('NFC'));
  const subs = () => new SubtitlesRepository(db);
  let seq = 0;
  function track(itemId: string, texts: readonly string[], gap = 1000): AssetRow {
    seq += 1;
    const sha = (0x4000 + seq).toString(16).padStart(64, 'c');
    const asset: AssetRow = {
      id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null,
      originalName: 'a.srt', mime: 'application/x-subrip', size: 9, availability: 'available', createdAt: nowIso(), checkedAt: nowIso(),
    };
    const cues: Cue[] = texts.map((text, i) => ({ startMs: i * gap, endMs: i * gap + gap - 100, text: text.normalize('NFC') }));
    subs().attach({ itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: null, cues, createdAt: nowIso() });
    return asset;
  }
  const words = bodyQueryWords;
  it('five materials, one query of two index words: the search is fast (a 1,000-page book, three 12-page papers, a 2,000-cue track)', () => {
    const book = seedItem(db);
    for (let i = 0; i < 1000; i++) put(book.asset.sha256, i, `page ${i} membrane transport signal ${i % 7 === 0 ? 'receptor' : 'channel'} text of the book`);
    const papers = [0, 1, 2].map(() => seedItem(db));
    for (const p of papers) for (let i = 0; i < 12; i++) put(p.asset.sha256, i, `paper page ${i} membrane signal receptor ${i}`);
    const rec = seedItem(db, { type: 'video' }).itemId;
    const asset = track(rec, Array.from({ length: 2000 }, (_, i) => `cue ${i} membrane signal ${i % 5 === 0 ? 'receptor' : 'channel'}`));
    const run = (): number => {
      const start = performance.now();
      for (const q of ['membrane signal']) {
        texts.bodyHits(book.asset.sha256, words(q), 20);
        for (const p of papers) texts.bodyHits(p.asset.sha256, words(q), 20);
        texts.cueHits(asset.sha256, words(q), 20);
      }
      return performance.now() - start;
    };
    // One warm-up, then the median of five runs: one slow run on a busy host does not fail a budget the code keeps.
    run();
    const ms = Array.from({ length: 5 }, run).sort((a, b) => a - b)[2]!;
    console.log('[measure] search-materials', ms);
    expect(ms).toBeLessThan(120);
    expect(texts.bodyHits(book.asset.sha256, words('receptor channel'), 20).total).toBe(0);
    expect(texts.bodyHits(book.asset.sha256, words('membrane signal'), 20).total).toBe(1000); // positive control: the book answers
  });
});
