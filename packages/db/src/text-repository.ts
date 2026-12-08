import { PDF_CHUNKER, PDF_TEXT_EXTRACTOR, PDF_TEXT_EXTRACTOR_V1, TEXT_LIMITS, extractKey, newId, type BodyTextFailure, type BodyTextState, type BodyWords, type ExtractPayload } from '@learn/domain';
import { bodyHits } from './body-search';
import type { Db } from './connection';
import { cueHits, type CueHit } from './cue-search';

export interface ExtractJob { id: string; sha256: string; payload: ExtractPayload; attempts: number }

interface JobRow { id: string; state: string; attempts: number; error: string | null; payload_json: string }

/** Where the sha starts in a dedupe key (1-based), so a job's sha can be matched against the indexed assets column. */
const SHA_AT = extractKey('#').indexOf('#') + 1;
const KEY_SUFFIX = `:${PDF_TEXT_EXTRACTOR}`;
/** The jobs of this extractor version; an older version's jobs are never touched. */
const THIS_VERSION = `kind = 'extract' AND dedupe_key LIKE 'extract:%${KEY_SUFFIX}'`;
/** The PDF items that are not in the trash, with the sha of their original file. */
const LIVE_PDFS = `FROM items i JOIN item_assets ia ON ia.item_id = i.id AND ia.role = 'original'
                   JOIN assets a ON a.id = ia.asset_id WHERE i.type = 'pdf' AND i.deleted_at IS NULL`;

/** The job j's file still has a PDF outside the trash. */
const HAS_LIVE_PDF = `EXISTS (SELECT 1 FROM assets a JOIN item_assets ia ON ia.asset_id = a.id AND ia.role = 'original'
         JOIN items i ON i.id = ia.item_id AND i.type = 'pdf' AND i.deleted_at IS NULL
         WHERE a.sha256 = substr(j.dedupe_key, ${SHA_AT}, 64))`;
/** The queued jobs, newest first, whose file still has a PDF outside the trash (exported for its query-plan test). */
export const NEXT_JOB_SQL = `SELECT j.id, j.state, j.attempts, j.error, j.payload_json FROM jobs j
  WHERE j.state = 'queued' AND j.${THIS_VERSION.replace(/ AND /, ' AND j.')}
    AND ${HAS_LIVE_PDF}
  ORDER BY j.created_at DESC, j.rowid DESC`;
/** One file's queued job on NEXT_JOB_SQL's terms, looked up by its unique dedupe key (this version's key). */
const PREFERRED_JOB_SQL = `SELECT j.id, j.state, j.attempts, j.error, j.payload_json FROM jobs j
  WHERE j.dedupe_key = ? AND j.state = 'queued' AND ${HAS_LIVE_PDF}`;

/** The PDF files that have no job yet, with the date of their newest item (exported for its query-plan test): each file's key is looked up in the unique index. */
export const BACKFILL_FILES_SQL = `SELECT a.sha256, MAX(i.created_at) AS created FROM items i JOIN item_assets ia ON ia.item_id = i.id AND ia.role = 'original'
  JOIN assets a ON a.id = ia.asset_id WHERE i.type = 'pdf'
  AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.dedupe_key = '${extractKey('#').slice(0, SHA_AT - 1)}' || a.sha256 || '${KEY_SUFFIX}')
  GROUP BY a.sha256 ORDER BY created, a.sha256`;

/** A row stored before v2 has no numPages: the page count is not known from it. */
const parse = (row: JobRow): ExtractPayload => {
  const p = JSON.parse(row.payload_json) as ExtractPayload;
  return { ...p, numPages: p.numPages ?? null };
};
/** The extracted_docs CHECK limits (migration 008): what the worker sends is cut to them, never thrown at them. */
const EXTRACTED_DOC_LIMITS = { pageCount: 1_000_000, outlineJson: 200_000 } as const;

/** The outline as JSON that fits the column: the first whole entries that fit, as many as do (an outline is optional; the page text is not). */
function fitOutline(entries: readonly OutlineEntry[]): string {
  const whole = JSON.stringify(entries);
  if (whole.length <= EXTRACTED_DOC_LIMITS.outlineJson) return whole;
  // The JSON of a prefix only grows with its length: find the longest one that fits.
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (JSON.stringify(entries.slice(0, mid)).length <= EXTRACTED_DOC_LIMITS.outlineJson) lo = mid;
    else hi = mid - 1;
  }
  return JSON.stringify(entries.slice(0, lo));
}
type OutlineEntry = { title: string; depth: number; pageIndex: number | null };
const toJob = (row: JobRow): ExtractJob => {
  const payload = parse(row);
  return { id: row.id, sha256: payload.sha256, payload, attempts: row.attempts };
};
const isFailure = (s: string | null): s is BodyTextFailure => s === 'locked' || s === 'damaged' || s === 'too-large' || s === 'gave-up';

/** The extraction jobs and page texts. Only main's repository layer writes them; the worker never touches the database. */
export class TextRepository {
  constructor(private readonly db: Db) {}

  private row(jobId: string): JobRow | undefined {
    return this.db.prepare('SELECT id, state, attempts, error, payload_json FROM jobs WHERE id = ?').get(jobId) as JobRow | undefined;
  }

  private rowOfSha(sha256: string, extractor: string = PDF_TEXT_EXTRACTOR): JobRow | undefined {
    return this.db.prepare('SELECT id, state, attempts, error, payload_json FROM jobs WHERE dedupe_key = ?').get(extractKey(sha256, extractor)) as JobRow | undefined;
  }

  /** One job per PDF file content that has none yet, older libraries included. Returns how many were added. */
  backfill(now: string): number {
    return this.db.transaction((): number => {
      const files = this.db.prepare(BACKFILL_FILES_SQL).all() as Array<{ sha256: string; created: string }>;
      const insert = this.db.prepare(
        `INSERT INTO jobs (id, kind, dedupe_key, state, attempts, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'queued', 0, ?, ?, ?)
         ON CONFLICT(dedupe_key) DO NOTHING`,
      );
      let added = 0;
      for (const { sha256, created } of files) {
        const payload: ExtractPayload = { sha256, type: 'pdf', nextPage: 0, pages: null, numPages: null, chars: 0, truncated: false };
        added += insert.run(newId(), extractKey(sha256), JSON.stringify(payload), created, now).changes;
      }
      return added;
    })();
  }

  requeueInterrupted(now: string): number {
    return this.db.prepare(`UPDATE jobs SET state = 'queued', updated_at = ? WHERE state = 'interrupted' AND ${THIS_VERSION}`).run(now).changes;
  }

  /** The newest queued job whose file still has a PDF outside the trash; `prefer`'s queued job first when it has one and is not skipped. */
  next(skip?: ReadonlySet<string>, prefer?: string): ExtractJob | undefined {
    if (prefer !== undefined && !skip?.has(prefer)) {
      const row = this.db.prepare(PREFERRED_JOB_SQL).get(extractKey(prefer)) as JobRow | undefined;
      if (row) return toJob(row);
    }
    const rows = this.db
      .prepare(NEXT_JOB_SQL)
      .iterate() as Iterable<JobRow>;
    for (const row of rows) {
      const job = toJob(row);
      if (!skip?.has(job.sha256)) return job;
    }
    return undefined;
  }

  /** Takes a queued job (counting the attempt); a job already tried three times is given up instead. */
  start(jobId: string, now: string): { job: ExtractJob } | { gaveUp: true } | undefined {
    return this.db.transaction((): { job: ExtractJob } | { gaveUp: true } | undefined => {
      const row = this.row(jobId);
      if (!row || row.state !== 'queued') return undefined;
      if (row.attempts >= TEXT_LIMITS.attempts) {
        this.fail(jobId, 'gave-up', now);
        return { gaveUp: true };
      }
      this.db.prepare(`UPDATE jobs SET state = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ?`).run(now, jobId);
      return { job: toJob({ ...row, attempts: row.attempts + 1 }) };
    })();
  }

  /** The worker opened the file and counted its pages; a file with a page also gets its extracted_docs row. */
  opened(jobId: string, pages: number, now: string): boolean {
    return this.db.transaction((): boolean => {
      const row = this.row(jobId);
      if (!row || row.state !== 'running') return false;
      const payload = { ...parse(row), pages, numPages: pages };
      this.db.prepare('UPDATE jobs SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(payload), now, jobId);
      if (pages < 1 || pages > EXTRACTED_DOC_LIMITS.pageCount) {
        // The table keeps 1 to 1,000,000 pages; a count outside it is the job's own, and no row (nor an older count) is left.
        this.db.prepare('DELETE FROM extracted_docs WHERE sha256 = ?').run(payload.sha256);
      } else {
        this.db
          .prepare(
            `INSERT INTO extracted_docs (sha256, extractor, page_count) VALUES (?, ?, ?)
             ON CONFLICT(sha256) DO UPDATE SET extractor = excluded.extractor, page_count = excluded.page_count`,
          )
          .run(payload.sha256, PDF_TEXT_EXTRACTOR, pages);
      }
      return true;
    })();
  }

  /** The document's outline, kept only while its job runs and has a row to put it in (a file of no pages has none). */
  outline(jobId: string, o: { total: number; entries: readonly OutlineEntry[] }, now: string): boolean {
    return this.db.transaction((): boolean => {
      const row = this.row(jobId);
      if (!row || row.state !== 'running') return false;
      const changed = this.db
        .prepare('UPDATE extracted_docs SET outline_json = ?, outline_total = ? WHERE sha256 = ?')
        .run(fitOutline(o.entries), o.total, parse(row).sha256).changes;
      if (changed === 0) return false;
      this.db.prepare('UPDATE jobs SET updated_at = ? WHERE id = ?').run(now, jobId);
      return true;
    })();
  }

  /**
   * One batch of pages, written only while its job still runs (a purge or a restart may have ended it). Returns false
   * and writes nothing otherwise. A batch must continue where the last one stopped. The text of v1 stays where it is: a
   * page is changed only where its text differs, so the search index is not touched for a page that reads the same, and
   * the page's paragraphs are replaced with the ones given (`paras[k]` belongs to `texts[k]`).
   */
  writePages(jobId: string, from: number, texts: readonly string[], paras: ReadonlyArray<ReadonlyArray<readonly [number, number]>>, now: string): boolean {
    return this.db.transaction((): boolean => {
      const row = this.row(jobId);
      if (!row || row.state !== 'running') return false;
      const payload = parse(row);
      if (payload.nextPage !== from) throw new Error(`page batch starts at ${from}, the job expects ${payload.nextPage}`);
      if (paras.length !== texts.length) throw new Error('page batch: one paragraph list for each page');
      const upsert = this.db.prepare(
        `INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)
         ON CONFLICT(sha256, page_index) DO UPDATE SET text = excluded.text WHERE page_texts.text IS NOT excluded.text`,
      );
      const clear = this.db.prepare('DELETE FROM extracted_chunks WHERE sha256 = ? AND page_index = ?');
      const addChunk = this.db.prepare(
        'INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, ?)',
      );
      let chars = 0;
      texts.forEach((text, k) => {
        const page = from + k;
        upsert.run(payload.sha256, page, text);
        clear.run(payload.sha256, page);
        paras[k]!.forEach(([a, b], i) => addChunk.run(payload.sha256, page, i, a, b, PDF_CHUNKER));
        chars += text.length;
      });
      const nextPage = from + texts.length;
      const next: ExtractPayload = { ...payload, nextPage, chars: payload.chars + chars };
      this.db
        .prepare('UPDATE jobs SET payload_json = ?, progress = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(next), next.pages ? nextPage / next.pages : null, now, jobId);
      return true;
    })();
  }

  /**
   * Marks a running job done; a job that was stopped or released meanwhile stays as it is. v1's pages past the last one v2
   * read are dropped (their paragraphs with them) and v1's job goes: v2 is the one answer for the file now.
   */
  finish(jobId: string, r: { pages: number; truncated: boolean }, now: string): void {
    this.db.transaction(() => {
      const row = this.row(jobId);
      if (!row || row.state !== 'running') return;
      const payload: ExtractPayload = { ...parse(row), pages: r.pages, truncated: r.truncated };
      this.db.prepare(`UPDATE jobs SET state = 'done', progress = 1, error = NULL, payload_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(payload), now, jobId);
      this.db.prepare('DELETE FROM page_texts WHERE sha256 = ? AND page_index >= ?').run(payload.sha256, payload.nextPage);
      this.db.prepare('DELETE FROM jobs WHERE dedupe_key = ?').run(extractKey(payload.sha256, PDF_TEXT_EXTRACTOR_V1));
    })();
  }

  fail(jobId: string, reason: BodyTextFailure, now: string): void {
    this.db.prepare(`UPDATE jobs SET state = 'failed', error = ?, updated_at = ? WHERE id = ?`).run(reason, now, jobId);
  }

  /** Back to the queue without a new attempt (the attempt was counted when it started). */
  release(jobId: string, now: string): void {
    this.db.prepare(`UPDATE jobs SET state = 'queued', updated_at = ? WHERE id = ? AND state = 'running'`).run(now, jobId);
  }

  /** Back to the queue and the attempt given back: the run was stopped by the trash, not by a failure (spec 5.7). */
  requeue(jobId: string, now: string): void {
    this.db
      .prepare(`UPDATE jobs SET state = 'queued', attempts = MAX(attempts - 1, 0), updated_at = ? WHERE id = ? AND state = 'running'`)
      .run(now, jobId);
  }

  /** Whether the file has a job, in any state (an indexed lookup by the dedupe key). */
  hasJob(sha256: string): boolean {
    return this.db.prepare('SELECT 1 FROM jobs WHERE dedupe_key = ? LIMIT 1').get(extractKey(sha256)) !== undefined;
  }

  hasLiveItem(sha256: string): boolean {
    return (
      this.db
        .prepare(`SELECT 1 ${LIVE_PDFS} AND a.sha256 = ? LIMIT 1`)
        .get(sha256) !== undefined
    );
  }

  /**
   * The state from the job that has an answer, in this order: v2 done, v1 done, v2 failed, v1 failed, else pending. A file v2
   * has not finished keeps its v1 text in use, and a file v1 never saw (an import after the upgrade) still reports a failure.
   */
  stateOf(sha256: string): BodyTextState {
    const v2 = this.rowOfSha(sha256);
    const v1 = this.rowOfSha(sha256, PDF_TEXT_EXTRACTOR_V1);
    const rows = [v2, v1];
    const done = rows.find((r) => r?.state === 'done');
    if (done) {
      const payload = parse(done);
      const pages = payload.nextPage;
      if (!payload.truncated && payload.chars < TEXT_LIMITS.emptyPerPage * Math.max(1, pages)) return { state: 'empty', pages };
      return { state: 'done', pages, truncated: payload.truncated };
    }
    const failed = rows.find((r) => r?.state === 'failed');
    if (failed) return isFailure(failed.error) ? { state: 'failed', reason: failed.error } : { state: 'failed', reason: 'damaged' };
    return { state: 'pending' };
  }

  /** v2 is done for this file: only then are its paragraphs shown (spec 7.4, 6). */
  paragraphsReady(sha256: string): boolean {
    return this.rowOfSha(sha256)?.state === 'done';
  }

  /**
   * v2 has given up on this file (its run failed): no outline or paragraph is coming for it, so a reader of them need not wait.
   * A file v2 never saw has none failed, and a retried one stops being so once its job runs again.
   */
  paragraphsFailed(sha256: string): boolean {
    return this.rowOfSha(sha256)?.state === 'failed';
  }

  /** The page's paragraphs in order; none until the file's v2 is done, so one file's pages are never a mix of two cuts. */
  paragraphs(sha256: string, pageIndex: number): Array<{ id: number; index: number; from: number; to: number }> {
    if (!this.paragraphsReady(sha256)) return [];
    return this.db
      .prepare('SELECT id, chunk_index AS "index", char_from AS "from", char_to AS "to" FROM extracted_chunks WHERE sha256 = ? AND page_index = ? ORDER BY chunk_index')
      .all(sha256, pageIndex) as Array<{ id: number; index: number; from: number; to: number }>;
  }

  /** The pages of a file that hold every word, in page order, with where the first match lies (the body search's plan, its pages and its count). */
  bodyHits(sha256: string, words: BodyWords, limit: number): { hits: Array<{ pageIndex: number; at: number }>; total: number } {
    return bodyHits(this.db, sha256, words, limit);
  }

  /** The cues of a track (by its file's sha) that hold every word, by start time, with where the first match lies. */
  cueHits(sha256: string, words: BodyWords, limit: number): { hits: CueHit[]; total: number } {
    return cueHits(this.db, sha256, words, limit);
  }

  /** What the extractor found; null before a v2 run opened the file. */
  docFacts(sha256: string): { pageCount: number; outline: { total: number; entries: OutlineEntry[] } } | null {
    const r = this.db.prepare('SELECT page_count, outline_json, outline_total FROM extracted_docs WHERE sha256 = ?').get(sha256) as
      | { page_count: number; outline_json: string; outline_total: number }
      | undefined;
    if (!r) return null;
    return { pageCount: r.page_count, outline: { total: r.outline_total, entries: JSON.parse(r.outline_json) as OutlineEntry[] } };
  }

  /** The page count the extractor found, without the outline it stored beside it (a reader of the count alone must not parse it); null before a v2 run opened the file. */
  docPageCount(sha256: string): number | null {
    return (this.db.prepare('SELECT page_count FROM extracted_docs WHERE sha256 = ?').pluck().get(sha256) as number | undefined) ?? null;
  }

  /** All stored paragraphs, for a backup's counts. */
  paragraphCount(): number {
    return this.db.prepare('SELECT COUNT(*) FROM extracted_chunks').pluck().get() as number;
  }

  /**
   * Of the PDF items outside the trash, how many have an answer (read or failed) — counted by item, not by file. An item whose
   * original is missing is left out: nothing reads it until it is back, so it would hold the index unfinished for as long as a
   * drive is unplugged.
   */
  progress(): { done: number; total: number } {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN j.state IN ('done', 'failed') OR j1.state IN ('done', 'failed') THEN 1 ELSE 0 END), 0) AS done
         ${LIVE_PDFS.replace('WHERE', `LEFT JOIN jobs j ON j.dedupe_key = 'extract:' || a.sha256 || '${KEY_SUFFIX}'
           LEFT JOIN jobs j1 ON j1.dedupe_key = 'extract:' || a.sha256 || ':${PDF_TEXT_EXTRACTOR_V1}' WHERE`)}
           AND a.availability <> 'missing'`,
      )
      .get() as { total: number; done: number };
    return { done: r.done, total: r.total };
  }

  /** The page rows from `from` to `to` (0-based, inclusive), in page order; a page with no row is left out. */
  pages(sha256: string, from: number, to: number): Array<{ pageIndex: number; text: string }> {
    return this.db
      .prepare('SELECT page_index AS pageIndex, text FROM page_texts WHERE sha256 = ? AND page_index BETWEEN ? AND ? ORDER BY page_index')
      .all(sha256, from, to) as Array<{ pageIndex: number; text: string }>;
  }

  pageCount(sha256: string): number {
    return (this.db.prepare('SELECT COUNT(*) FROM page_texts WHERE sha256 = ?').pluck().get(sha256) as number) ?? 0;
  }

  /** Every item (trash included) whose original file has this content. */
  itemIdsOfSha(sha256: string): string[] {
    return this.db
      .prepare(`SELECT i.id FROM items i JOIN item_assets ia ON ia.item_id = i.id AND ia.role = 'original'
                JOIN assets a ON a.id = ia.asset_id WHERE a.sha256 = ? ORDER BY i.rowid`)
      .pluck()
      .all(sha256) as string[];
  }

  jobs(): Array<{ sha256: string; state: string; attempts: number; nextPage: number; error: string | null }> {
    const rows = this.db.prepare(`SELECT id, state, attempts, error, payload_json FROM jobs WHERE ${THIS_VERSION} ORDER BY rowid`).all() as JobRow[];
    return rows.map((r) => {
      const p = parse(r);
      return { sha256: p.sha256, state: r.state, attempts: r.attempts, nextPage: p.nextPage, error: r.error };
    });
  }
}
