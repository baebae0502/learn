import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConversationsRepository, TextRepository, type Db } from '@learn/db';
import { extractKey, newId } from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import { callPropose } from './propose';
import { createScopeRegistry, type AcpScope } from './scope';
import { initOf, pdfInit } from './scope-kit';

/**
 * Budget for one propose call in main (spec 19), in ms; the test fails above twice this, the median of five runs after one to warm up.
 * Each run proposes once on an answer of its own that read 40 pages (the turn's most), so none times the budget's refusal.
 */
const BUDGET_MS = 10;
const PAGES = 120;
const READS = 40;
const T0 = '2026-12-12T09:00:00.000Z';
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

let db: Db;
beforeEach(() => {
  db = freshDb();
});
afterEach(() => db.close());

describe('propose in main', () => {
  it(`one call on an answer that read 40 pages stays within twice its ${BUDGET_MS} ms budget (median of five)`, () => {
    const repo = new ConversationsRepository(db);
    const text = new TextRepository(db);
    const item = seedItem(db, { title: 'Book' });
    const sha = item.asset.sha256;
    const payload = { sha256: sha, type: 'pdf', nextPage: PAGES, pages: PAGES, chars: 1_000_000, truncated: false };
    db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'done', 1, NULL, ?, ?, ?)`)
      .run(newId(), extractKey(sha), JSON.stringify(payload), T0, T0);
    const page = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
    const chunk = db.prepare('INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, ?)');
    for (let p = 0; p < PAGES; p += 1) {
      const paras = Array.from({ length: 12 }, (_, k) => `Page ${p + 1} paragraph ${k + 1} about cells and signals.`);
      page.run(sha, p, paras.join('\n\n'));
      let at = 0;
      paras.forEach((t, k) => {
        chunk.run(sha, p, k, at, at + t.length, 'pdf-para-1');
        at += t.length + 2;
      });
    }

    /** A fresh answer streaming, its turn's 40 page reads recorded one page each (with marks), and a scope on it. */
    const freshAnswer = (): AcpScope => {
      const t = repo.beginTurn({
        conversationId: null, itemId: item.itemId, revisionId: item.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
        user: { kind: 'question', text: '정리해 주세요', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: T0,
      });
      for (let p = 0; p < READS; p += 1) {
        repo.addToolRead(t.tutorMessageId, {
          tool: 'read_pdf_pages', outcome: 'ok', revisionId: item.revisionId, materialKey: 'A', chunker: 'pdf-para-1', query: null, places: null, pageFrom: p, pageTo: p,
          msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 500, errorCode: null, ms: 1,
        }, T0);
      }
      const scope = createScopeRegistry().open(initOf([pdfInit('A', { itemId: item.itemId, revisionId: item.revisionId, sha256: sha, title: 'Book', pageCount: PAGES })], { conversationId: t.conversationId }));
      scope.activeTurn = { tutorMessageId: t.tutorMessageId, passages: [], pagesReturned: READS, cuesReturned: 0, searches: 0 };
      return scope;
    };
    const deps = { tools: { text, now: () => 0 }, conversations: () => repo, nowIso: () => T0 };
    const run = (): number => {
      const scope = freshAnswer();
      const started = performance.now();
      const r = callPropose(scope, { kind: 'note', at: '[[p40¶7]]', text: '세포와 신호의 관계를 정리한 노트입니다.' }, deps);
      const ms = performance.now() - started;
      // Every run timed a card written, never a refusal.
      expect(r.proposal).toMatchObject({ ordinal: 0, label: '40쪽 ¶7' });
      return ms;
    };
    run();
    const m = median(Array.from({ length: 5 }, run));
    console.info(`[measure] callPropose on an answer of ${READS} page reads: median ${m.toFixed(2)} ms (budget ${BUDGET_MS} ms, fails above ${2 * BUDGET_MS} ms)`);
    expect(m).toBeLessThanOrEqual(2 * BUDGET_MS);
  });
});
