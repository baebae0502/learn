// @perf — M7c body search (spec 13): 1,000 PDFs of 12 pages and 4,000 characters (12,000 page texts) against the 300 ms of
// search.body at p95 (with 200 videos of 1,000 subtitle cues each in the library, 20 of them with a second track attached last) and the
// 100 ms of search.matches, the same 100 ms for search.matches on one 1,000-page book of that library, on one video's cues and on one
// video whose second track came last,
// the table's scroll while twenty papers are being indexed (p95 of the frame gap at 16.7 ms), the index's throughput and the
// DB size; M9a adds 20,000 note texts (twenty PDFs, a thousand notes each) that every body query runs over, and search.matches on an item of a
// thousand notes at 100 ms. search-perf.json; Linux CI fails beyond twice each budget, every other run reports.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { distinctPdfs, importPaths, launch, seedBodyText, seedCues, textAsV1, textExtraction, textIdle, textState, textStats } from '../e2e/helpers';
import { seedAnnotations } from '../e2e/annotation-helpers';
import { shaOf } from '../e2e/tutor-helpers';
import { writeJson } from './capture';
import { T1B_EXTRACT_BUDGET, limitFailures, t1bExtractLimits, type Limit } from './budget';
import { median, percentile } from './percentile';

const BUDGET = { body: 300, pages: 100, bookPages: 100, cueMatches: 100, cueMatchesLate: 100, noteMatches: 100, scrollP95: 16.7 } as const;
/** M9a spec 19: 20,000 note texts (twenty PDFs of the library, a thousand notes each: "seed note N") are in the index, so every body query below runs over them too. */
const NOTE_ITEMS = 20;
const NOTES_EACH = 1000;
/** The videos whose second track is written after every video's first: its cues' ids lie past the whole library's. */
const LATE_TRACKS = 20;
// Two-letter, three-letter, absent (index and scan), Korean and English, and two words on one page.
const QUERIES = ['형광', '세포', 'zq', '현미경', 'transduction', '단백질 신호', 'xylophone', 'seed note'] as const;
const REPEATS = 20;
// On (nearly) every page of the thousand papers, and on the book's last page only.
const BOOK_WORD = 'transduction';
const tenth = (x: number) => Math.round(x * 10) / 10;

test('body search over 1,000 PDFs, and the table while twenty papers index', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const library = testInfo.outputPath('library');
  const s = await launch(library, testInfo.outputPath('userdata'));
  try {
    const t0 = Date.now();
    // Seeded as v2-done (two paragraphs a page): a v1 library's v2 jobs would try the thousand files that are not there (R-D49).
    const seeded = await seedBodyText(s.app, { docs: 1000, pages: 12, chars: 4000, seed: 42, paragraphs: { perPage: 2 } });
    const seedMs = Date.now() - t0;
    expect(seeded.itemIds).toHaveLength(1000);
    await expect(s.page.getByTestId('toolbar-count')).toContainText(/1,?000/);
    // The subtitles of 200 videos on top: every query below runs over pages and cues.
    const t1 = Date.now();
    const cueSeed = await seedCues(s.app, { videos: 200, cuesEach: 1000, lateTracks: LATE_TRACKS });
    const seedCuesMs = Date.now() - t1;
    expect(cueSeed.itemIds).toHaveLength(200);
    // The notes: twenty PDFs with a thousand each, spread over the PDF's twelve pages (the annotation texts the body search and search.matches read).
    const t2 = Date.now();
    const noted = seeded.itemIds.slice(0, NOTE_ITEMS);
    for (const itemId of noted) await seedAnnotations(s.app, itemId, { notes: NOTES_EACH, pages: 12 });
    const seedNotesMs = Date.now() - t2;

    // search.body: the round trip as the page sees it. The first of each query runs on a cold statement and is kept apart.
    const body = await s.page.evaluate(
      async ({ queries, repeats }) => {
        const values: number[] = [];
        const first: number[] = [];
        const hits: Record<string, number> = {};
        for (const query of queries) {
          for (let i = 0; i < repeats; i++) {
            const t = performance.now();
            const r = await window.learn.search.body({ query });
            const ms = performance.now() - t;
            if (!r.ok) throw new Error(`search.body ${query}: ${r.code}`);
            if (i === 0) {
              first.push(ms);
              hits[query] = r.data.itemIds.length;
            }
            values.push(ms);
          }
        }
        return { values, first, hits };
      },
      { queries: [...QUERIES], repeats: REPEATS },
    );
    expect(body.values).toHaveLength(QUERIES.length * REPEATS);
    expect(body.hits['형광'], 'the seeded library answers a query that occurs').toBeGreaterThan(0);
    expect(body.hits['zq'], 'and one that never occurs finds nothing').toBe(0);
    // The queries the budget is measured with answer too, so a fast answer is not a fast empty one.
    for (const q of ['현미경', 'transduction', '단백질 신호']) expect(body.hits[q], `the seeded library has hits for ${q}`).toBeGreaterThan(0);
    expect(body.hits['xylophone'], 'and none for xylophone').toBe(0);
    expect(body.hits['seed note'], 'the twenty items with notes answer "seed note"').toBe(NOTE_ITEMS);

    // search.matches: a random item (LCG, seed 7) for each query.
    const pages = await s.page.evaluate(
      async ({ queries, ids, per }) => {
        let x = 7;
        const next = () => {
          x = (Math.imul(1103515245, x) + 12345) & 0x7fffffff;
          return x >>> 8;
        };
        const values: number[] = [];
        let withPages = 0;
        for (const query of queries) {
          for (let i = 0; i < per; i++) {
            const itemId = ids[next() % ids.length]!;
            const t = performance.now();
            const r = await window.learn.search.matches({ itemId, query });
            const ms = performance.now() - t;
            if (!r.ok) throw new Error(`search.matches ${query}: ${r.code}`);
            if (r.data.matches.length > 0) withPages++;
            values.push(ms);
          }
        }
        return { values, withPages };
      },
      { queries: [...QUERIES], ids: seeded.itemIds, per: 20 },
    );
    expect(pages.withPages, 'some of the sampled items have matching pages').toBeGreaterThan(0);

    // search.matches on one video's cues: a random video (LCG, `seed`) for each query.
    const sampleCues = (ids: string[], seed: number) => s.page.evaluate(
      async ({ queries, ids, per, seed }) => {
        let x = seed;
        const next = () => {
          x = (Math.imul(1103515245, x) + 12345) & 0x7fffffff;
          return x >>> 8;
        };
        const values: number[] = [];
        let withCues = 0;
        for (const query of queries) {
          for (let i = 0; i < per; i++) {
            const itemId = ids[next() % ids.length]!;
            const t = performance.now();
            const r = await window.learn.search.matches({ itemId, query });
            const ms = performance.now() - t;
            if (!r.ok) throw new Error(`search.matches on a video ${query}: ${r.code}`);
            if (r.data.matches.some((m) => m.kind === 'time')) withCues++;
            values.push(ms);
          }
        }
        return { values, withCues };
      },
      { queries: [...QUERIES], ids, per: 20, seed },
    );
    const cueRuns = await sampleCues(cueSeed.itemIds, 11);
    expect(cueRuns.withCues, 'some of the sampled videos have matching cues').toBeGreaterThan(0);
    // The same on the videos with a late second track: a bound over both tracks' ids would read the library's index between them.
    const cueLateRuns = await sampleCues(cueSeed.itemIds.slice(0, LATE_TRACKS), 13);
    expect(cueLateRuns.withCues, 'some of the sampled videos with a late track have matching cues').toBeGreaterThan(0);

    // search.matches on an item of a thousand notes: its note rows and the pages together, a random one of the twenty for each of 40 runs.
    const noteRuns = await s.page.evaluate(
      async ({ ids, runs }) => {
        let x = 17;
        const next = () => {
          x = (Math.imul(1103515245, x) + 12345) & 0x7fffffff;
          return x >>> 8;
        };
        const values: number[] = [];
        let rows = 0;
        for (let i = 0; i < runs; i++) {
          const itemId = ids[next() % ids.length]!;
          const t = performance.now();
          const r = await window.learn.search.matches({ itemId, query: 'seed note' });
          const ms = performance.now() - t;
          if (!r.ok) throw new Error(`search.matches on notes: ${r.code}`);
          rows += r.data.matches.length;
          values.push(ms);
        }
        return { values, rows };
      },
      { ids: noted, runs: 40 },
    );
    expect(noteRuns.rows, 'the items with notes answer with rows').toBeGreaterThan(0);

    const dbBytes = ['library.sqlite', 'library.sqlite-wal'].reduce((n, f) => {
      const file = path.join(library, f);
      return n + (fs.existsSync(file) ? fs.statSync(file).size : 0);
    }, 0);

    // search.matches on one 1,000-page book of the same library, for a word the book has on its last page only: a plan whose cost
    // grows with the file's length pays here for every page, and the papers' matches of the word are many.
    const book = await seedBodyText(s.app, { docs: 1, pages: 1000, chars: 4000, seed: 43, rare: BOOK_WORD, paragraphs: { perPage: 2 } });
    const bookPages = await s.page.evaluate(
      async ({ itemId, query, repeats }) => {
        const values: number[] = [];
        let answer: { pages: number[]; total: number } | null = null;
        for (let i = 0; i < repeats; i++) {
          const t = performance.now();
          const r = await window.learn.search.matches({ itemId, query });
          const ms = performance.now() - t;
          if (!r.ok) throw new Error(`search.matches on the book: ${r.code}`);
          answer = { pages: r.data.matches.flatMap((m) => (m.kind === 'page' ? [m.pageIndex] : [])), total: r.data.total };
          values.push(ms);
        }
        return { values, answer };
      },
      { itemId: book.itemIds[0]!, query: BOOK_WORD, repeats: REPEATS },
    );
    expect(bookPages.answer, 'the word is on the book\'s last page only').toEqual({ pages: [999], total: 1 });

    // The table's scroll while twenty 100-page papers are read: 40 px every frame, as the 10,000-item scroll in perf.evidence.ts.
    const copies = distinctPdfs(testInfo.outputPath('copies'), 20, 'paper-100.pdf');
    const imported = await importPaths(s.page, copies);
    expect(imported).toHaveLength(20);
    const before = await textStats(s.app);
    await textExtraction(s.app, 'now');
    // How the index started (its first job starts inside the call above) and, after textIdle, how it ended: kept on every run,
    // so a run that passes still shows whether each step of the main window's first idle returned. The first snapshot keeps
    // the start even when a longer run fills the trail (it keeps the newest 64 steps).
    const started = await textState(s.app);
    const scroll = await s.page.evaluate(async () => {
      const target = document.querySelector<HTMLElement>('[data-testid="library-scroller"]')!;
      if (target.scrollHeight <= target.clientHeight + 1) throw new Error('the table does not scroll');
      const deltas: number[] = [];
      await new Promise<void>((done) => {
        let last = 0;
        let n = 0;
        const step = (t: number) => {
          if (last) deltas.push(t - last);
          last = t;
          target.scrollTop += 40;
          if (++n < 150) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      return { deltas: deltas.slice(2), scrolledTo: Math.round(target.scrollTop) };
    });
    const during = await textStats(s.app);
    expect(scroll.scrolledTo, 'the table scrolled').toBeGreaterThan(0);
    await textIdle(s.app);
    const after = await textStats(s.app);
    const indexState = { started, idle: await textState(s.app) };
    await testInfo.attach('textState', { body: JSON.stringify(indexState, null, 2), contentType: 'application/json' });
    expect(after.pagesWritten - before.pagesWritten, 'twenty papers of 100 pages were read').toBe(2000);

    const scrollFrames = scroll.deltas.map(tenth);
    const p95 = (xs: number[]) => tenth(percentile(xs, 95));
    const values = { body: p95(body.values), pages: p95(pages.values), bookPages: p95(bookPages.values), cueMatches: p95(cueRuns.values), cueMatchesLate: p95(cueLateRuns.values), noteMatches: p95(noteRuns.values), scrollP95: p95(scrollFrames) };
    const batchMs = after.batchMs.slice(before.batchMs.length);
    const throughput = {
      pagesPerSecond: tenth(((after.pagesWritten - before.pagesWritten) / (after.activeMs - before.activeMs)) * 1000),
      pagesWrittenWhileScrolling: during.pagesWritten - before.pagesWritten,
    };
    const result = {
      budgetMs: BUDGET,
      values,
      bodyMs: { median: tenth(median(body.values)), max: tenth(Math.max(...body.values)), samples: body.values.length },
      pagesMs: { median: tenth(median(pages.values)), max: tenth(Math.max(...pages.values)), samples: pages.values.length },
      cueMatchesMs: { videos: 200, cuesEach: 1000, median: tenth(median(cueRuns.values)), max: tenth(Math.max(...cueRuns.values)), samples: cueRuns.values.length },
      cueMatchesLateMs: { videos: LATE_TRACKS, tracks: 2, median: tenth(median(cueLateRuns.values)), max: tenth(Math.max(...cueLateRuns.values)), samples: cueLateRuns.values.length },
      noteMatchesMs: { items: NOTE_ITEMS, notesEach: NOTES_EACH, median: tenth(median(noteRuns.values)), max: tenth(Math.max(...noteRuns.values)), samples: noteRuns.values.length, rows: noteRuns.rows },
      seedNotesMs,
      bookPagesMs: { pages: 1000, word: BOOK_WORD, median: tenth(median(bookPages.values)), max: tenth(Math.max(...bookPages.values)), samples: bookPages.values.length },
      firstQueryMs: Object.fromEntries(QUERIES.map((q, i) => [q, tenth(body.first[i]!)])),
      hits: body.hits,
      dbBytes,
      seedMs,
      seedCuesMs,
      scrollFrames: scrollFrames.length,
      throughput,
      batchMs: { median: batchMs.length ? tenth(median(batchMs)) : null, max: batchMs.length ? tenth(Math.max(...batchMs)) : null, batches: batchMs.length },
      overBudget: Object.entries(values).filter(([k, v]) => v > BUDGET[k as keyof typeof BUDGET]).map(([k]) => k),
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
      textState: indexState,
    };
    writeJson('search-perf.json', result, 'M7c body search: search.body and search.matches p95 over 1,000 PDFs, search.matches on a 1,000-page book, the table scroll while twenty papers index, throughput, DB size');
    console.log('[measure] search-perf', JSON.stringify({ values, bookPagesMs: result.bookPagesMs, cueMatchesMs: result.cueMatchesMs, cueMatchesLateMs: result.cueMatchesLateMs, firstQueryMs: result.firstQueryMs, dbBytes, seedMs, throughput, batchMs: result.batchMs, firstIdle: indexState.idle.main?.firstIdle ?? null }));
    expect(throughput.pagesWrittenWhileScrolling, 'the index was working while the table scrolled').toBeGreaterThan(0);

    if (process.platform === 'linux' && process.env['CI']) {
      const limits: Limit[] = [
        { what: 'search.body p95', value: values.body, budget: BUDGET.body },
        { what: 'search.matches p95', value: values.pages, budget: BUDGET.pages },
        { what: 'search.matches p95 on a 1,000-page book, a word on its last page only', value: values.bookPages, budget: BUDGET.bookPages },
        { what: 'search.matches p95 on one video of 1,000 cues', value: values.cueMatches, budget: BUDGET.cueMatches },
        { what: 'search.matches p95 on one video whose second track came last', value: values.cueMatchesLate, budget: BUDGET.cueMatchesLate },
        { what: 'search.matches p95 on one item of a thousand notes (20,000 note texts in the library)', value: values.noteMatches, budget: BUDGET.noteMatches },
        { what: 'scroll frame gap p95', value: values.scrollP95, budget: BUDGET.scrollP95 },
      ];
      expect(limitFailures(limits)).toEqual([]);
    }
  } finally {
    await s.app.close();
  }
});

// T1b spec 16 (R-D49): the table's scroll and the extraction's throughput while a v1 library is read again as v2. The library is the one above — 1,000
// seeded PDFs of 12 pages and 20 real copies of paper-100.pdf — with the thousand seeded as v2-done (two paragraphs a page: a paragraph is 3,000 characters at most): their v2 jobs would try to
// open files that are not there and fail inside the measured seconds (P-6 ②, proven by Task 5's E2E), and the real twenty, read once, turned back into
// v1 with textAsV1 so only they are queued. The pages counted are those of the real twenty, paragraph marks and outline included.
test('the table and the extraction while twenty papers of a v1 library are read again as v2', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const seeded = await seedBodyText(s.app, { docs: 1000, pages: 12, chars: 4000, seed: 42, paragraphs: { perPage: 2 } });
    expect(seeded.itemIds).toHaveLength(1000);
    await expect(s.page.getByTestId('toolbar-count')).toContainText(/1,?000/);
    const imported = await importPaths(s.page, distinctPdfs(testInfo.outputPath('copies'), 20, 'paper-100.pdf'));
    expect(imported).toHaveLength(20);
    // The twenty read once, then turned back into what the last release left: text with no paragraphs and no facts, a v2 job waiting.
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    for (const item of imported) await textAsV1(s.app, await shaOf(s.page, item.id));
    const before = await textStats(s.app);
    await textExtraction(s.app, 'now');
    const started = await textState(s.app);
    const scroll = await s.page.evaluate(async () => {
      const target = document.querySelector<HTMLElement>('[data-testid="library-scroller"]')!;
      if (target.scrollHeight <= target.clientHeight + 1) throw new Error('the table does not scroll');
      const deltas: number[] = [];
      await new Promise<void>((done) => {
        let last = 0;
        let n = 0;
        const step = (t: number) => {
          if (last) deltas.push(t - last);
          last = t;
          target.scrollTop += 40;
          if (++n < 150) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      return { deltas: deltas.slice(2), scrolledTo: Math.round(target.scrollTop) };
    });
    const during = await textStats(s.app);
    expect(scroll.scrolledTo, 'the table scrolled').toBeGreaterThan(0);
    await textIdle(s.app);
    const after = await textStats(s.app);
    const indexState = { started, idle: await textState(s.app) };
    await testInfo.attach('textState', { body: JSON.stringify(indexState, null, 2), contentType: 'application/json' });
    expect(after.pagesWritten - before.pagesWritten, 'the twenty papers\' 100 pages were written again').toBe(2000);
    expect(during.pagesWritten - before.pagesWritten, 'the re-extraction was working while the table scrolled').toBeGreaterThan(0);

    const scrollFrames = scroll.deltas.map(tenth);
    const values = {
      pagesPerSecond: tenth(((after.pagesWritten - before.pagesWritten) / (after.activeMs - before.activeMs)) * 1000),
      scrollP95: tenth(percentile(scrollFrames, 95)),
    };
    const batchMs = after.batchMs.slice(before.batchMs.length);
    const result = {
      budget: T1B_EXTRACT_BUDGET,
      values,
      scrollFrames: scrollFrames.length,
      pagesWrittenWhileScrolling: during.pagesWritten - before.pagesWritten,
      activeMs: Math.round(after.activeMs - before.activeMs),
      batchMs: { median: batchMs.length ? tenth(median(batchMs)) : null, max: batchMs.length ? tenth(Math.max(...batchMs)) : null, batches: batchMs.length },
      textState: indexState,
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    writeJson('search-perf-v2.json', result, 'T1b: the table\'s scroll frame gap and the extraction\'s throughput (paragraph marks and outline included) while twenty papers of a v1 library are read again as v2, a thousand seeded v2 beside them');
    console.log('[measure] search-perf v2', JSON.stringify({ values, activeMs: result.activeMs, batchMs: result.batchMs, pagesWrittenWhileScrolling: result.pagesWrittenWhileScrolling }));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bExtractLimits(values))).toEqual([]);
  } finally {
    await s.app.close();
  }
});
