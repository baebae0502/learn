import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDF_TEXT_EXTRACTOR_V1, bodyQueryWords, extractKey, newId, nowIso, type Cue } from '@learn/domain';
import { BACKFILL_FILES_SQL, CUE_WALK_MAX, LibraryRepository, NEXT_JOB_SQL, PAGE_WALK_MAX, SubtitlesRepository, TextRepository, bodyPages, cueMatches, type AssetRow, type Db } from '../src/index';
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

describe('backfill', () => {
  it('queues one job per PDF content (managed, linked and duplicate items alike), none for videos and images, and only once', () => {
    const managed = seedItem(db, { sha: 'a'.repeat(64) });
    seedItem(db, { sha: 'a'.repeat(64), mode: 'linked' });
    seedItem(db, { reuseAsset: managed.asset });
    const video = seedItem(db, { type: 'video' });
    const image = seedItem(db, { type: 'image' });
    expect(texts.backfill(T(1))).toBe(1); // positive control: the PDF got one
    expect(jobRows()).toEqual([{ dedupe_key: extractKey('a'.repeat(64)), state: 'queued' }]);
    expect(texts.backfill(T(2))).toBe(0);
    expect(jobRows()).toHaveLength(1);
    expect(jobRows().some((j) => JSON.stringify(j).includes(video.asset.sha256) || JSON.stringify(j).includes(image.asset.sha256))).toBe(false);
  });
});

describe('next', () => {
  it('gives the newest queued job first, skipping trashed files and the shas asked to skip', () => {
    const a = seedItem(db);
    const b = seedItem(db);
    const c = seedItem(db);
    for (const [x, n] of [[a, 1], [b, 3], [c, 2]] as const) {
      texts.backfill(T(n)); // one new job per call would add all; insert one at a time instead
      db.prepare('UPDATE jobs SET created_at = ? WHERE dedupe_key = ?').run(T(n), extractKey(x.asset.sha256));
    }
    expect(texts.next()?.sha256).toBe(b.asset.sha256);
    expect(texts.next(new Set([b.asset.sha256]))?.sha256).toBe(c.asset.sha256);
    new LibraryRepository(db).trash([b.itemId]);
    expect(texts.next()?.sha256).toBe(c.asset.sha256);
    expect(texts.next(new Set([c.asset.sha256, a.asset.sha256]))).toBeUndefined();
  });

  it('gives a preferred sha\'s queued job before the newest; skipped, not queued, trashed or unknown, the order is as it was', () => {
    const a = seedItem(db);
    const b = seedItem(db);
    const c = seedItem(db);
    for (const [x, n] of [[a, 1], [b, 3], [c, 2]] as const) {
      texts.backfill(T(n));
      db.prepare('UPDATE jobs SET created_at = ? WHERE dedupe_key = ?').run(T(n), extractKey(x.asset.sha256));
    }
    expect(texts.next()?.sha256).toBe(b.asset.sha256); // the positive control: newest first
    expect(texts.next(undefined, a.asset.sha256)?.sha256).toBe(a.asset.sha256);
    expect(texts.next(new Set<string>(), c.asset.sha256)?.sha256).toBe(c.asset.sha256);
    expect(texts.next(new Set([a.asset.sha256]), a.asset.sha256)?.sha256).toBe(b.asset.sha256);
    expect(texts.next(new Set([b.asset.sha256]), a.asset.sha256)?.sha256).toBe(a.asset.sha256); // the skip still holds for the rest
    expect(texts.next(undefined, 'f'.repeat(64))?.sha256).toBe(b.asset.sha256);
    texts.start(texts.next(undefined, a.asset.sha256)!.id, T(4));
    expect(texts.next(undefined, a.asset.sha256)?.sha256).toBe(b.asset.sha256); // running, not queued
    new LibraryRepository(db).trash([c.itemId]);
    expect(texts.next(undefined, c.asset.sha256)?.sha256).toBe(b.asset.sha256);
  });
});

describe('pages', () => {
  it('gives the rows of a range, 0-based and inclusive, in page order; a page with no row is left out', () => {
    const sha = 'b'.repeat(64);
    const insert = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
    for (const i of [3, 0, 1, 4]) insert.run(sha, i, `page ${i}`); // out of order, and no page 2
    insert.run('c'.repeat(64), 2, 'another file');
    expect(texts.pages(sha, 1, 3)).toEqual([{ pageIndex: 1, text: 'page 1' }, { pageIndex: 3, text: 'page 3' }]);
    expect(texts.pages(sha, 0, 0)).toEqual([{ pageIndex: 0, text: 'page 0' }]);
    expect(texts.pages(sha, 0, 9).map((p) => p.pageIndex)).toEqual([0, 1, 3, 4]);
    expect(texts.pages(sha, 5, 9)).toEqual([]);
    expect(texts.pages('d'.repeat(64), 0, 9)).toEqual([]);
  });
});

describe('requeue', () => {
  it('gives the attempt back (release keeps it) and only for a running job', () => {
    const { jobId } = running();
    texts.release(jobId, T(2));
    expect(texts.jobs()[0]).toMatchObject({ state: 'queued', attempts: 1 }); // positive control
    texts.start(jobId, T(2));
    expect(texts.jobs()[0]!.attempts).toBe(2);
    texts.requeue(jobId, T(3));
    expect(texts.jobs()[0]).toMatchObject({ state: 'queued', attempts: 1 });
    texts.requeue(jobId, T(3));
    expect(texts.jobs()[0]).toMatchObject({ state: 'queued', attempts: 1 }); // not running: nothing
  });
});

describe('attempts and restarts', () => {
  it('counts an attempt at every start and gives up at the fourth', () => {
    const { sha, jobId } = running();
    expect(jobRows()).toEqual([{ dedupe_key: extractKey(sha), state: 'running' }]);
    expect(texts.jobs()[0]).toMatchObject({ attempts: 1, state: 'running' });
    texts.release(jobId, T(2));
    expect(texts.jobs()[0]).toMatchObject({ attempts: 1, state: 'queued' });
    for (let n = 2; n <= 3; n++) {
      expect(texts.start(jobId, T(2))).toMatchObject({ job: { attempts: n } });
      texts.release(jobId, T(2));
    }
    expect(texts.start(jobId, T(3))).toEqual({ gaveUp: true });
    expect(texts.stateOf(sha)).toEqual({ state: 'failed', reason: 'gave-up' });
  });

  it('puts interrupted jobs of this version back with their place kept', () => {
    const { sha, jobId } = running();
    texts.writePages(jobId, 0, ['a', 'b'], none(['a', 'b']), T(2));
    db.prepare(`UPDATE jobs SET state = 'interrupted'`).run();
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, payload_json, created_at, updated_at) VALUES ('old', 'extract', ?, 'interrupted', '{}', ?, ?)`)
      .run(`extract:${sha}:text-v0`, T(1), T(1));
    expect(texts.requeueInterrupted(T(3))).toBe(1);
    expect(db.prepare(`SELECT state FROM jobs WHERE id = 'old'`).pluck().get()).toBe('interrupted');
    expect(texts.next()?.payload.nextPage).toBe(2);
  });
});

describe('writePages', () => {
  it('continues at the next page, refuses a repeated page, and leaves a page it has not reached for finish', () => {
    const { sha, jobId } = running();
    db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 7, ?)').run(sha, 'stale');
    expect(texts.writePages(jobId, 0, ['p0', 'p1'], none(['p0', 'p1']), T(2))).toBe(true);
    expect(pageRows(sha)).toEqual([{ page_index: 0, text: 'p0' }, { page_index: 1, text: 'p1' }, { page_index: 7, text: 'stale' }]);
    expect(texts.writePages(jobId, 2, ['p2'], none(['p2']), T(2))).toBe(true);
    expect(texts.pageCount(sha)).toBe(4);
    expect(() => texts.writePages(jobId, 0, ['again'], none(['again']), T(2))).toThrow(); // the job is at page 3
    expect(pageRows(sha)).toHaveLength(4);
    expect(db.prepare('SELECT progress FROM jobs').pluck().get()).toBeNull(); // pages unknown until opened
    texts.opened(jobId, 6, T(2));
    texts.writePages(jobId, 3, ['p3', 'p4', 'p5'], none(['p3', 'p4', 'p5']), T(2));
    expect(db.prepare('SELECT progress FROM jobs').pluck().get()).toBe(1);
  });

  it('writes nothing when the job is gone or no longer running', () => {
    const { sha, jobId } = running();
    expect(texts.writePages(jobId, 0, ['p0'], none(['p0']), T(2))).toBe(true); // positive control
    texts.release(jobId, T(2));
    expect(texts.writePages(jobId, 1, ['p1'], none(['p1']), T(2))).toBe(false);
    texts.start(jobId, T(2));
    db.prepare('DELETE FROM jobs').run();
    expect(texts.writePages(jobId, 1, ['p1'], none(['p1']), T(2))).toBe(false);
    expect(pageRows(sha)).toEqual([{ page_index: 0, text: 'p0' }]);
  });
});

describe('stateOf', () => {
  it('reads the job: pending, done, empty, truncated, failed', () => {
    const { asset } = seedItem(db);
    const sha = asset.sha256;
    expect(texts.stateOf(sha)).toEqual({ state: 'pending' });
    texts.backfill(T(1));
    expect(texts.stateOf(sha)).toEqual({ state: 'pending' });
    // pages (the document's count) differs from nextPage (the pages read): the state counts the pages read
    setPayload(sha, { nextPage: 12, pages: 40, chars: 500 }, 'done');
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 12, truncated: false });
    setPayload(sha, { chars: 50 });
    expect(texts.stateOf(sha)).toEqual({ state: 'empty', pages: 12 });
    setPayload(sha, { chars: 130 }); // 130 >= 10 x 12 (done by pages read), < 10 x 40 (empty by the document count)
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 12, truncated: false });
    setPayload(sha, { nextPage: 0, pages: 0, chars: 0 }); // nothing read: at least one page's worth is needed
    expect(texts.stateOf(sha)).toEqual({ state: 'empty', pages: 0 });
    setPayload(sha, { nextPage: 12, pages: 40, chars: 50, truncated: true });
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 12, truncated: true });
    setPayload(sha, {}, 'failed', 'locked');
    expect(texts.stateOf(sha)).toEqual({ state: 'failed', reason: 'locked' });
  });

  it('finish and fail record the outcome', () => {
    const { sha, jobId } = running();
    texts.writePages(jobId, 0, ['x'.repeat(200)], none(['x'.repeat(200)]), T(2));
    texts.finish(jobId, { pages: 1, truncated: false }, T(3));
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 1, truncated: false });
    texts.fail(jobId, 'damaged', T(3));
    expect(texts.stateOf(sha)).toEqual({ state: 'failed', reason: 'damaged' });
  });
});

describe('progress', () => {
  it('counts live PDF items with an answer, by item, never trashed ones, videos or images', () => {
    const a = seedItem(db);
    const b = seedItem(db);
    const c = seedItem(db);
    const d = seedItem(db);
    const dup = seedItem(db, { reuseAsset: a.asset });
    seedItem(db, { type: 'video' });
    seedItem(db, { type: 'image' });
    texts.backfill(T(1));
    expect(texts.progress()).toEqual({ done: 0, total: 5 });
    setPayload(a.asset.sha256, {}, 'done');
    setPayload(b.asset.sha256, {}, 'failed', 'damaged');
    setPayload(d.asset.sha256, {}, 'done');
    new LibraryRepository(db).trash([d.itemId]);
    expect(texts.progress()).toEqual({ done: 3, total: 4 }); // a and its duplicate, b; c still waits
    expect(c.itemId).not.toBe(dup.itemId);
  });

  it('leaves out a PDF whose original is missing: nothing reads it until it is back, so the rest done is the index done', () => {
    const repo = new LibraryRepository(db);
    const a = seedItem(db);
    const b = seedItem(db);
    const gone = seedItem(db, { mode: 'linked' });
    texts.backfill(T(1));
    setPayload(a.asset.sha256, {}, 'done');
    setPayload(b.asset.sha256, {}, 'done');
    // Positive control: while its original is there, the linked PDF is waited for.
    expect(texts.progress()).toEqual({ done: 2, total: 3 });
    repo.setAvailability(gone.asset.id, 'missing', T(2));
    expect(texts.progress()).toEqual({ done: 2, total: 2 });
    // Back again, it is waited for again.
    repo.setAvailability(gone.asset.id, 'available', T(3));
    expect(texts.progress()).toEqual({ done: 2, total: 3 });
  });
});

describe('hasJob', () => {
  it('answers by the dedupe key whatever the job state, and for a file with no job', () => {
    const { asset } = seedItem(db);
    expect(texts.hasJob(asset.sha256)).toBe(false);
    texts.backfill(T(1));
    expect(texts.hasJob(asset.sha256)).toBe(true); // positive control: the job is there
    const { id } = texts.next()!;
    texts.start(id, T(1));
    texts.fail(id, 'damaged', T(2));
    expect(texts.hasJob(asset.sha256)).toBe(true);
    expect(texts.hasJob('f'.repeat(64))).toBe(false);
    const plan = (db.prepare('EXPLAIN QUERY PLAN SELECT 1 FROM jobs WHERE dedupe_key = ? LIMIT 1').all(extractKey(asset.sha256)) as Array<{ detail: string }>).map((r) => r.detail).join('\n');
    expect(plan).toMatch(/USING (COVERING )?INDEX/);
  });
});

describe('lookups', () => {
  it('finds live items and every item of a sha', () => {
    const a = seedItem(db);
    const dup = seedItem(db, { reuseAsset: a.asset });
    expect(texts.hasLiveItem(a.asset.sha256)).toBe(true);
    new LibraryRepository(db).trash([a.itemId, dup.itemId]);
    expect(texts.hasLiveItem(a.asset.sha256)).toBe(false);
    expect(texts.itemIdsOfSha(a.asset.sha256).sort()).toEqual([a.itemId, dup.itemId].sort());
  });
});

describe('finish', () => {
  it('marks only a running job done: a late finish after a release or a stop changes nothing', () => {
    const { sha, jobId } = running();
    texts.writePages(jobId, 0, ['x'.repeat(200)], none(['x'.repeat(200)]), T(2));
    texts.release(jobId, T(2));
    texts.finish(jobId, { pages: 1, truncated: false }, T(3));
    expect(texts.jobs()[0]).toMatchObject({ state: 'queued' });
    expect(texts.stateOf(sha)).toEqual({ state: 'pending' });
    texts.start(jobId, T(3)); // positive control: while it runs, finish works
    texts.finish(jobId, { pages: 1, truncated: false }, T(3));
    expect(texts.jobs()[0]).toMatchObject({ state: 'done' });
    texts.fail(jobId, 'damaged', T(4));
    texts.finish(jobId, { pages: 1, truncated: false }, T(5));
    expect(texts.stateOf(sha)).toEqual({ state: 'failed', reason: 'damaged' });
  });
});

describe('backfill order and plan', () => {
  it('stamps a job with its newest PDF item, trashed ones included, so next() goes newest first', () => {
    const old = seedItem(db, { sha: '1'.repeat(64) });
    const older = seedItem(db, { sha: '2'.repeat(64) });
    const trashed = seedItem(db, { sha: '3'.repeat(64) });
    db.prepare('UPDATE items SET created_at = ? WHERE id = ?').run(T(2), old.itemId);
    db.prepare('UPDATE items SET created_at = ? WHERE id = ?').run(T(1), older.itemId);
    const dup = seedItem(db, { reuseAsset: old.asset }); // a later item of the first file lifts its job
    db.prepare('UPDATE items SET created_at = ? WHERE id = ?').run(T(3), dup.itemId);
    db.prepare('UPDATE items SET created_at = ? WHERE id = ?').run(T(2), trashed.itemId);
    new LibraryRepository(db).trash([trashed.itemId]);
    expect(texts.backfill(T(9))).toBe(3); // positive control: the trashed PDF has its job too
    expect(db.prepare('SELECT dedupe_key, created_at, updated_at FROM jobs ORDER BY created_at').all()).toEqual([
      { dedupe_key: extractKey('2'.repeat(64)), created_at: T(1), updated_at: T(9) },
      { dedupe_key: extractKey('3'.repeat(64)), created_at: T(2), updated_at: T(9) },
      { dedupe_key: extractKey('1'.repeat(64)), created_at: T(3), updated_at: T(9) },
    ]);
    const made = seedItem(db, { sha: '4'.repeat(64) }); // one queued by an import, newest
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, payload_json, created_at, updated_at) VALUES ('imp', 'extract', ?, 'queued', ?, ?, ?)`)
      .run(extractKey(made.asset.sha256), JSON.stringify({ sha256: made.asset.sha256, type: 'pdf', nextPage: 0, pages: null, numPages: null, chars: 0, truncated: false }), T(5), T(5));
    const order: string[] = [];
    const skip = new Set<string>();
    for (let job = texts.next(skip); job; job = texts.next(skip)) { order.push(job.sha256); skip.add(job.sha256); }
    expect(order).toEqual(['4'.repeat(64), '1'.repeat(64), '2'.repeat(64)]); // the trashed file's job waits
  });

  it('looks each job up by the sha index, never scanning the assets per job', () => {
    seedItem(db);
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${NEXT_JOB_SQL}`).all() as Array<{ detail: string }>).map((r) => r.detail).join('\n');
    expect(plan).toMatch(/SEARCH a USING (COVERING )?INDEX assets_sha256/);
    expect(plan).not.toMatch(/SCAN a\b/);
  });

  it('a backfill that has nothing to add leaves the jobs as they are, and its candidate query looks each job up by its key', () => {
    const a = seedItem(db, { sha: '5'.repeat(64) });
    const b = seedItem(db, { sha: '6'.repeat(64) });
    expect(texts.backfill(T(1))).toBe(2);
    const { id } = texts.next()!;
    texts.start(id, T(2));
    const before = db.prepare('SELECT * FROM jobs ORDER BY rowid').all();
    const candidates = () => db.prepare(BACKFILL_FILES_SQL).all();
    expect(candidates()).toEqual([]); // every file has its job
    expect(texts.backfill(T(3))).toBe(0);
    expect(db.prepare('SELECT * FROM jobs ORDER BY rowid').all()).toEqual(before);
    const c = seedItem(db, { sha: '7'.repeat(64) });
    expect(candidates()).toEqual([{ sha256: c.asset.sha256, created: expect.any(String) }]); // positive control: a file with no job is a candidate
    expect(texts.backfill(T(4))).toBe(1);
    void a; void b;
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${BACKFILL_FILES_SQL}`).all() as Array<{ detail: string }>).map((r) => r.detail).join('\n');
    expect(plan).toMatch(/SEARCH j USING (COVERING )?INDEX sqlite_autoindex_jobs/);
    expect(plan).not.toMatch(/SCAN j\b/);
  });
});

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

describe('v1 to v2 in place', () => {
  it('v1 done alone: the text is in use, paragraphs and facts are not shown', () => {
    const sha = v1Done(5);
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 5, truncated: false });
    expect(texts.paragraphsReady(sha)).toBe(false);
    expect(texts.paragraphs(sha, 0)).toEqual([]);
    expect(texts.docFacts(sha)).toBeNull();
  });

  it('v1 done, v2 running with pages 0-19 written: 100 rows stay, the state is done, the progress is finished', () => {
    const sha = v1Done(100);
    const jobId = startV2(sha);
    texts.opened(jobId, 100, T(3));
    const same = Array.from({ length: 20 }, (_, p) => `old${p} ${'w'.repeat(200)}`);
    expect(texts.writePages(jobId, 0, same, none(same), T(3))).toBe(true);
    expect(texts.pages(sha, 0, 99)).toHaveLength(100);
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 100, truncated: false });
    expect(texts.progress()).toEqual({ done: 1, total: 1 });
    expect(texts.paragraphsReady(sha)).toBe(false);
  });

  it('v2 writing the same text leaves the page row and its index row as they were; other text rewrites both', () => {
    const sha = v1Done(3);
    const jobId = startV2(sha);
    const idsBefore = db.prepare('SELECT id FROM page_texts WHERE sha256 = ? ORDER BY page_index').pluck().all(sha);
    const ftsBefore = ftsRowids(sha);
    const same = [0, 1].map((p) => `old${p} ${'w'.repeat(200)}`);
    texts.writePages(jobId, 0, same, [[[0, 4]], [[0, 4], [5, 9]]], T(3));
    expect(db.prepare('SELECT id FROM page_texts WHERE sha256 = ? ORDER BY page_index').pluck().all(sha)).toEqual(idsBefore);
    expect(ftsRowids(sha)).toEqual(ftsBefore);
    expect(chunkRows(sha)).toHaveLength(3); // positive control: the paragraphs went in
    expect(fts('old0')).toHaveLength(1);
    texts.writePages(jobId, 2, ['brandnew words here'], [[[0, 8]]], T(3));
    expect(fts('brandnew')).toHaveLength(1);
    expect(fts('old2')).toEqual([]);
    expect(texts.pages(sha, 2, 2)[0]!.text).toBe('brandnew words here');
  });

  it('finish with 90 pages drops pages 90-99 with their paragraphs and the v1 job, and shows the paragraphs', () => {
    const sha = v1Done(100);
    const jobId = startV2(sha);
    texts.opened(jobId, 90, T(3));
    const t = Array.from({ length: 90 }, (_, p) => `old${p} ${'w'.repeat(200)}`);
    texts.writePages(jobId, 0, t, t.map(() => [[0, 5]] as Array<[number, number]>), T(3));
    db.prepare('INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, 95, 0, 0, 3, ?)').run(sha, 'pdf-para-1');
    expect(texts.paragraphsReady(sha)).toBe(false); // positive control: not before it is done
    texts.finish(jobId, { pages: 90, truncated: false }, T(4));
    expect(texts.pageCount(sha)).toBe(90);
    expect(db.prepare('SELECT COUNT(*) FROM extracted_chunks WHERE page_index >= 90').pluck().get()).toBe(0);
    expect(db.prepare('SELECT 1 FROM jobs WHERE dedupe_key = ?').get(extractKey(sha, V1))).toBeUndefined();
    expect(texts.paragraphsReady(sha)).toBe(true);
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 90, truncated: false });
    expect(fts('old95')).toEqual([]);
  });

  it('v2 failed, v1 done: the state is the v1 text, which stays', () => {
    const sha = v1Done(4);
    const jobId = startV2(sha);
    texts.fail(jobId, 'damaged', T(3));
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 4, truncated: false });
    expect(texts.pageCount(sha)).toBe(4);
    expect(texts.paragraphsReady(sha)).toBe(false);
  });

  it('no v1 (a new import) and v2 failed locked: failed locked (P-6 3)', () => {
    const { asset } = seedItem(db);
    putJob(asset.sha256, 'pdf-text-2', 'failed', {}, 'locked');
    expect(texts.stateOf(asset.sha256)).toEqual({ state: 'failed', reason: 'locked' });
  });

  it('v1 failed locked, v2 queued: failed locked (P-6 4); no v1 and v2 queued: pending', () => {
    const { asset } = seedItem(db);
    putJob(asset.sha256, V1, 'failed', {}, 'locked');
    putJob(asset.sha256, 'pdf-text-2', 'queued');
    expect(texts.stateOf(asset.sha256)).toEqual({ state: 'failed', reason: 'locked' });
    const b = seedItem(db);
    putJob(b.asset.sha256, 'pdf-text-2', 'queued');
    expect(texts.stateOf(b.asset.sha256)).toEqual({ state: 'pending' });
  });

  it('v2 done wins over v1 done, and an empty v1 does not hide a v2 done', () => {
    const { asset } = seedItem(db);
    putJob(asset.sha256, V1, 'done', { nextPage: 2, pages: 2, chars: 0 });
    expect(texts.stateOf(asset.sha256)).toEqual({ state: 'empty', pages: 2 });
    putJob(asset.sha256, 'pdf-text-2', 'done', { nextPage: 2, pages: 2, chars: 5000 });
    expect(texts.stateOf(asset.sha256)).toEqual({ state: 'done', pages: 2, truncated: false });
  });

  it('progress counts a file done when either version is done or failed', () => {
    const a = seedItem(db);
    const b = seedItem(db);
    const c = seedItem(db);
    const d = seedItem(db);
    putJob(a.asset.sha256, V1, 'done');
    putJob(a.asset.sha256, 'pdf-text-2', 'queued');
    putJob(b.asset.sha256, V1, 'failed', {}, 'locked');
    putJob(c.asset.sha256, 'pdf-text-2', 'running');
    putJob(d.asset.sha256, 'pdf-text-2', 'done');
    expect(texts.progress()).toEqual({ done: 3, total: 4 });
  });

  it('opened(job, 0) leaves no extracted_docs row; opened and outline give the facts; numPages is written', () => {
    const { sha, jobId } = running();
    texts.opened(jobId, 0, T(2));
    expect(texts.docFacts(sha)).toBeNull();
    expect(texts.docPageCount(sha)).toBeNull();
    expect(db.prepare('SELECT COUNT(*) FROM extracted_docs').pluck().get()).toBe(0);
    texts.opened(jobId, 12, T(2));
    expect(JSON.parse((db.prepare('SELECT payload_json FROM jobs WHERE id = ?').get(jobId) as { payload_json: string }).payload_json)).toMatchObject({ pages: 12, numPages: 12 });
    const entries = [{ title: 'One', depth: 0, pageIndex: 0 }, { title: 'Two', depth: 1, pageIndex: null }];
    expect(texts.outline(jobId, { total: 2, entries }, T(2))).toBe(true);
    expect(texts.docFacts(sha)).toEqual({ pageCount: 12, outline: { total: 2, entries } });
    expect(texts.docPageCount(sha)).toBe(12);
    expect(db.prepare('SELECT extractor FROM extracted_docs').pluck().get()).toBe('pdf-text-2');
    texts.release(jobId, T(3));
    expect(texts.outline(jobId, { total: 0, entries: [] }, T(3))).toBe(false); // only a running job writes
    expect(texts.docFacts(sha)!.outline.total).toBe(2);
  });

  it('an outline of 300 control-character titles (552K as JSON) is stored cut to whole entries that fit, with its total, and the job goes on', () => {
    const { sha, jobId } = running();
    texts.opened(jobId, 12, T(2));
    const entries = Array.from({ length: 300 }, (_, i) => ({ title: '\u0001'.repeat(300), depth: 0, pageIndex: i % 12 }));
    expect(JSON.stringify(entries).length).toBeGreaterThan(500_000);
    expect(() => texts.outline(jobId, { total: 300, entries }, T(2))).not.toThrow();
    const facts = texts.docFacts(sha)!;
    expect(facts.outline.total).toBe(300);
    expect(facts.outline.entries.length).toBeGreaterThan(0); // positive control: what fits is kept
    expect(facts.outline.entries.length).toBeLessThan(300);
    expect(JSON.stringify(facts.outline.entries).length).toBeLessThanOrEqual(200_000);
    expect(facts.outline.entries).toEqual(entries.slice(0, facts.outline.entries.length));
    expect(texts.writePages(jobId, 0, ['p'], [[]], T(3))).toBe(true);
  });

  it('a page count above the table\'s cap leaves no extracted_docs row, and the job still opens', () => {
    const { sha, jobId } = running();
    texts.opened(jobId, 1_000_000, T(2));
    expect(texts.docFacts(sha)!.pageCount).toBe(1_000_000); // positive control: the cap itself is stored
    expect(() => texts.opened(jobId, 1_000_001, T(2))).not.toThrow();
    expect(JSON.parse((db.prepare('SELECT payload_json FROM jobs WHERE id = ?').get(jobId) as { payload_json: string }).payload_json).pages).toBe(1_000_001);
    expect(texts.docFacts(sha)).toBeNull(); // no row, and not the old count either
  });

  it('a row stored before v2 has no numPages: it reads as null', () => {
    const { asset } = seedItem(db);
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, payload_json, created_at, updated_at) VALUES ('old', 'extract', ?, 'queued', 0, ?, ?, ?)`)
      .run(extractKey(asset.sha256), JSON.stringify({ sha256: asset.sha256, type: 'pdf', nextPage: 0, pages: null, chars: 0, truncated: false }), T(1), T(1));
    expect(texts.next()!.payload.numPages).toBeNull();
  });

  it('backfill gives each file that v1 finished a queued v2 job', () => {
    const shas = [v1Done(1), v1Done(1), v1Done(1)];
    expect(texts.backfill(T(2))).toBe(3);
    expect(db.prepare(`SELECT dedupe_key, state FROM jobs WHERE state = 'queued' ORDER BY dedupe_key`).all()).toEqual(
      shas.map((s) => ({ dedupe_key: extractKey(s), state: 'queued' })).sort((a, b) => a.dedupe_key.localeCompare(b.dedupe_key)),
    );
    expect(texts.hasJob(shas[0]!)).toBe(true);
  });

  it('writePages keeps the paragraphs in order and a rewrite replaces them', () => {
    const { sha, jobId } = running();
    const t = ['aaaa bbbb cccc', 'dddd eeee'];
    texts.writePages(jobId, 0, t, [[[0, 4], [5, 9], [10, 14]], [[0, 9]]], T(2));
    expect(chunkRows(sha)).toEqual([
      { page_index: 0, chunk_index: 0, char_from: 0, char_to: 4, chunker: 'pdf-para-1' },
      { page_index: 0, chunk_index: 1, char_from: 5, char_to: 9, chunker: 'pdf-para-1' },
      { page_index: 0, chunk_index: 2, char_from: 10, char_to: 14, chunker: 'pdf-para-1' },
      { page_index: 1, chunk_index: 0, char_from: 0, char_to: 9, chunker: 'pdf-para-1' },
    ]);
    expect(texts.paragraphCount()).toBe(4);
    // a v2 job that restarts the page with fewer paragraphs
    db.prepare(`UPDATE jobs SET payload_json = json_set(payload_json, '$.nextPage', 0)`).run();
    texts.writePages(jobId, 0, ['aaaa bbbb cccc'], [[[0, 14]]], T(3));
    expect(chunkRows(sha).filter((r) => (r as { page_index: number }).page_index === 0)).toHaveLength(1);
    expect(texts.paragraphCount()).toBe(2);
  });

  it('paragraphs of a ready file come back in order with their ids; none before the job is done', () => {
    const { sha, jobId } = running();
    texts.writePages(jobId, 0, ['aaaa bbbb'], [[[0, 4], [5, 9]]], T(2));
    expect(texts.paragraphs(sha, 0)).toEqual([]);
    texts.finish(jobId, { pages: 1, truncated: false }, T(3));
    const got = texts.paragraphs(sha, 0);
    expect(got.map((p) => [p.index, p.from, p.to])).toEqual([[0, 0, 4], [1, 5, 9]]);
    expect(got[0]!.id).toEqual(expect.any(Number));
    expect(texts.paragraphs(sha, 5)).toEqual([]);
  });
});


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

  describe('bodyHits', () => {
    it('is the pages bodyPages chooses, in the same order, with the same total, under both plans of the 64-page boundary', () => {
      const other = seedItem(db);
      for (let i = 0; i < 30; i++) put(other.asset.sha256, i, `현미경 형광 fluorescence ${i}`);
      for (const n of [PAGE_WALK_MAX, PAGE_WALK_MAX + 1]) {
        const a = seedItem(db);
        for (let i = 0; i < n; i++) put(a.asset.sha256, i, `쪽 ${i} 현미경 관찰${i % 3 === 0 ? ' 형광' : ''}`);
        for (const q of ['현미경', '현미경 형광', '형광', 'xylophone']) {
          const want = bodyPages(db, a.asset.sha256, words(q));
          const got = texts.bodyHits(a.asset.sha256, words(q), 20);
          expect(got.hits.map((h) => h.pageIndex), `${n} pages, ${q}`).toEqual(want.pages.map((p) => p.pageIndex));
          expect(got.total).toBe(want.total);
        }
        expect(texts.bodyHits(a.asset.sha256, words('현미경'), 20).total).toBe(n); // positive control: the query answers
      }
    });

    it('gives the place of the first match, counted without the marks: an index word by its highlight, a two-letter word as written (ASCII case folded)', () => {
      const { asset } = seedItem(db);
      const text = '앞의 글 transduction pathway 와 Cell 신호';
      put(asset.sha256, 0, text);
      expect(texts.bodyHits(asset.sha256, words('transduction'), 20).hits).toEqual([{ pageIndex: 0, at: text.indexOf('transduction') }]);
      expect(texts.bodyHits(asset.sha256, words('PATHWAY'), 20).hits[0]!.at).toBe(text.indexOf('pathway'));
      // a two-letter word: the earliest of the words that lie in the text, ASCII letters folded, the rest as written
      expect(texts.bodyHits(asset.sha256, words('신호 ce'), 20).hits[0]!.at).toBe(text.indexOf('Cell'));
      expect(texts.bodyHits(asset.sha256, words('신호'), 20).hits[0]!.at).toBe(text.indexOf('신호'));
      expect(texts.bodyHits(asset.sha256, words('앞의'), 20).hits[0]!.at).toBe(0);
      // a three-letter word takes the index's place even when a two-letter one lies before it
      expect(texts.bodyHits(asset.sha256, words('앞의 transduction'), 20).hits[0]!.at).toBe(text.indexOf('transduction'));
    });

    it('stops at the limit and counts past it; a word nowhere is no hit; another file\'s pages are not its', () => {
      const a = seedItem(db);
      const b = seedItem(db);
      for (let i = 0; i < 25; i++) put(a.asset.sha256, i, `형광 현미경 ${i}`);
      put(b.asset.sha256, 0, '형광 현미경');
      const r = texts.bodyHits(a.asset.sha256, words('현미경'), 20);
      expect(r.hits).toHaveLength(20);
      expect(r.total).toBe(25);
      expect(texts.bodyHits(a.asset.sha256, words('현미경'), 3).hits.map((h) => h.pageIndex)).toEqual([0, 1, 2]);
      expect(texts.bodyHits(a.asset.sha256, words('없는말'), 20)).toEqual({ hits: [], total: 0 });
      expect(texts.bodyHits(a.asset.sha256, words('세'), 20)).toEqual({ hits: [], total: 0 });
    });
  });

  describe('cueHits', () => {
    it('is the cues cueMatches chooses for an item of one track, in the same order, with the same total, under both plans', () => {
      const other = seedItem(db, { type: 'video' }).itemId;
      track(other, Array.from({ length: 30 }, (_, i) => `현미경 형광 ${i}`));
      for (const n of [CUE_WALK_MAX, CUE_WALK_MAX + 1]) {
        const itemId = seedItem(db, { type: 'video' }).itemId;
        const asset = track(itemId, Array.from({ length: n }, (_, i) => `쪽 ${i} 현미경 관찰${i % 3 === 0 ? ' 형광' : ''}`));
        for (const q of ['현미경', '현미경 형광', '형광', 'xylophone']) {
          const want = cueMatches(db, itemId, words(q));
          const got = texts.cueHits(asset.sha256, words(q), 20);
          expect(got.hits.map((h) => h.startMs), `${n} cues, ${q}`).toEqual(want.matches.map((m) => (m.kind === 'time' ? m.startMs : -1)));
          expect(got.total).toBe(want.total);
        }
        expect(texts.cueHits(asset.sha256, words('현미경'), 20).total).toBe(n); // positive control
      }
    });

    it('gives the cue, its times and text, and the place of the first match counted without the marks', () => {
      const itemId = seedItem(db, { type: 'video' }).itemId;
      const lines = ['오늘은 막의 수송을 봅니다.', '세포 신호는 수용체에서 시작합니다.', 'The signal transduction goes on'];
      const asset = track(itemId, lines);
      expect(texts.cueHits(asset.sha256, words('수용체'), 20).hits).toEqual([
        { cueIndex: 1, startMs: 1000, endMs: 1900, at: lines[1]!.indexOf('수용체'), text: lines[1] },
      ]);
      expect(texts.cueHits(asset.sha256, words('세포 신호'), 20).hits).toEqual([
        { cueIndex: 1, startMs: 1000, endMs: 1900, at: lines[1]!.indexOf('세포'), text: lines[1] },
      ]);
      expect(texts.cueHits(asset.sha256, words('TRANSDUCTION'), 20).hits[0]!.at).toBe(lines[2]!.indexOf('transduction'));
      expect(texts.cueHits(asset.sha256, words('없는말'), 20)).toEqual({ hits: [], total: 0 });
    });

    it('a subtitle file two items share is read once; another file\'s cues are not its', () => {
      const a = seedItem(db, { type: 'video' }).itemId;
      const b = seedItem(db, { type: 'video' }).itemId;
      const asset = track(a, ['현미경 하나', '현미경 둘']);
      const shared = subs().attach({ itemId: b, asset, assetIsNew: false, revision: null, language: null, cues: [], createdAt: nowIso() });
      expect(shared).not.toBe('already');
      const other = track(b, ['현미경 셋']);
      expect(texts.cueHits(asset.sha256, words('현미경'), 20)).toMatchObject({ total: 2, hits: [{ cueIndex: 0 }, { cueIndex: 1 }] });
      expect(texts.cueHits(other.sha256, words('현미경'), 20).total).toBe(1);
    });

    it('more cues than the limit: the first by start time, and the count of all', () => {
      const itemId = seedItem(db, { type: 'video' }).itemId;
      const asset = track(itemId, Array.from({ length: 70 }, (_, i) => `현미경 ${i}`));
      const r = texts.cueHits(asset.sha256, words('현미경'), 20);
      expect(r.hits.map((h) => h.cueIndex)).toEqual([...Array(20).keys()]);
      expect(r.total).toBe(70);
      expect(texts.cueHits(asset.sha256, words('현'), 20)).toEqual({ hits: [], total: 0 });
    });
  });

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

describe('paragraphsFailed: v2 has given up on the file', () => {
  it('is true once v2 failed, whatever v1 holds, and false before, while it runs and once it is done', () => {
    const sha = v1Done(4);
    expect(texts.paragraphsFailed(sha)).toBe(false); // positive control: v1 alone, v2 never seen
    const jobId = startV2(sha);
    expect(texts.paragraphsFailed(sha)).toBe(false);
    texts.fail(jobId, 'damaged', T(3));
    expect(texts.stateOf(sha)).toEqual({ state: 'done', pages: 4, truncated: false });
    expect(texts.paragraphsFailed(sha)).toBe(true);
    const { asset } = seedItem(db);
    putJob(asset.sha256, 'pdf-text-2', 'failed', {}, 'locked');
    expect(texts.paragraphsFailed(asset.sha256)).toBe(true);
    const ok = seedItem(db);
    putJob(ok.asset.sha256, 'pdf-text-2', 'done', { sha256: ok.asset.sha256, type: 'pdf', nextPage: 1, pages: 1, chars: 100_000, truncated: false });
    expect(texts.paragraphsFailed(ok.asset.sha256)).toBe(false);
  });
});
