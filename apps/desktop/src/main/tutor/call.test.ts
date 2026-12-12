import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationsRepository, SubtitlesRepository, TextRepository, type Db } from '@learn/db';
import { extractKey, newId, nowIso, type TutorTurnEvent } from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import { createTutorCall } from './call';
import { createMcpServer } from './mcp/server';
import { createScopeRegistry, type AcpScope } from './scope';
import { initOf, pdfInit, timeInit } from './scope-kit';
import type { ToolDeps } from './tools';

/*
 * main's tutorCall: Learn's MCP server calls a tool through it. The read callTool makes is recorded on the answer of the
 * question that was being answered when the call came in, through the repository — so every ToolReadInput callTool can
 * produce must pass the repository's own schema (the two shapes must not drift).
 */

const newTurn = (tutorMessageId: string): NonNullable<AcpScope['activeTurn']> => ({ tutorMessageId, passages: [], pagesReturned: 0, cuesReturned: 0, searches: 0 });
const PAGES = 6;
let db: Db;
let repo: ConversationsRepository;
let scope: AcpScope;
let tutorMessageId: string;
let conversationId: string;
let events: TutorTurnEvent[];
let deps: ToolDeps;
let other: string;

function seedPages(sha256: string, pages: number): void {
  const insert = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
  let chars = 0;
  for (let p = 0; p < pages; p += 1) {
    const text = `Page ${p + 1} holds an ordinary paragraph about cells and their signals, long enough to be read as text.`;
    chars += text.length;
    insert.run(sha256, p, text);
  }
  const now = nowIso();
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, progress, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'done', 1, 1, ?, ?, ?)`)
    .run(newId(), extractKey(sha256), JSON.stringify({ sha256, type: 'pdf', nextPage: pages, pages, chars, truncated: false }), now, now);
}

function call() {
  return createTutorCall({ deps, conversations: () => repo, emitTurn: (e) => events.push(e), now: nowIso });
}

beforeEach(() => {
  db = freshDb();
  repo = new ConversationsRepository(db);
  const item = seedItem(db, { title: 'Cells' });
  other = seedItem(db, { title: 'Other' }).itemId;
  seedPages(item.asset.sha256, PAGES);
  const b = repo.beginTurn({
    conversationId: null, itemId: item.itemId, revisionId: item.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
    user: { kind: 'question', text: '무엇을 다루나요?', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: nowIso(),
  });
  tutorMessageId = b.tutorMessageId;
  conversationId = b.conversationId;
  scope = createScopeRegistry().open(initOf([pdfInit('A', {
    // The reader counts more pages than the index holds (a text cut short): a page past the index is in scope.
    itemId: item.itemId, revisionId: item.revisionId, sha256: item.asset.sha256, title: 'Cells',
    pageCount: PAGES + 4, outline: { entries: [{ title: 'One', depth: 0, pageIndex: 0 }], complete: true, total: 1 }, readerPage: 0,
  })], { conversationId }));
  scope.activeTurn = newTurn(tutorMessageId);
  events = [];
  deps = { text: new TextRepository(db), search: new TextRepository(db), cues: new SubtitlesRepository(db), prioritize: vi.fn(), delay: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now() };
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

const rows = () => repo.toolReads(tutorMessageId).map((r) => [r.tool, r.outcome, r.pageFrom, r.pageTo, r.errorCode]);

describe('tutorCall', () => {
  it('every kind of read callTool makes is recorded by the repository on the answer being written', async () => {
    const run = call();
    await run(scope, 'get_context', {});
    await run(scope, 'get_outline', {});
    await run(scope, 'read_pdf_pages', { from: 1, to: 2 });
    await run(scope, 'read_pdf_pages', { from: 1 }); // returned already: a duplicate
    await run(scope, 'read_pdf_pages', { item: other, from: 1 }); // another material
    await run(scope, 'read_pdf_pages', { from: 0 }); // bad arguments
    await run(scope, 'read_pdf_pages', { from: PAGES + 1 }); // past the indexed text
    expect(rows()).toEqual([
      ['get_context', 'ok', null, null, null],
      ['get_outline', 'ok', null, null, null],
      ['read_pdf_pages', 'ok', 0, 1, null],
      ['read_pdf_pages', 'duplicate', 0, 0, null],
      ['read_pdf_pages', 'refused', null, null, 'OUT_OF_SCOPE'],
      ['read_pdf_pages', 'failed', null, null, 'BAD_ARGS'],
      ['read_pdf_pages', 'failed', null, null, 'BEYOND_INDEX'],
    ]);
  });

  it('every kind of transcript read is recorded by the repository too, and the cues it returned are the ones verified', async () => {
    const sha = 'e'.repeat(64);
    const video = seedItem(db, { type: 'video' });
    const asset = {
      id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/ee/${sha}`, externalPath: null, originalName: 'a.srt',
      mime: 'application/x-subrip', size: 9, availability: 'available', createdAt: nowIso(), checkedAt: nowIso(),
    } as const;
    const cues = Array.from({ length: 1480 }, (_, i) => ({ startMs: i * 2000, endMs: i * 2000 + 2000, text: `cue ${i}` }));
    new SubtitlesRepository(db).attach({ itemId: video.itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: 'ko', cues, createdAt: nowIso() });
    const b = repo.beginTurn({
      conversationId: null, itemId: video.itemId, revisionId: video.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 },
      user: { kind: 'question', text: '질문', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: nowIso(),
    } as never);
    const s = createScopeRegistry().open(initOf([timeInit('A', {
      itemId: video.itemId, revisionId: video.revisionId, sha256: video.asset.sha256, title: 'Lecture',
      media: 'video', durationMs: 3_130_000, readerMs: 0, track: { assetId: asset.id, sha256: sha, language: 'ko', cues: cues.length },
    })], { conversationId: b.conversationId }));
    s.activeTurn = newTurn(b.tutorMessageId);
    const run = call();
    await run(s, 'read_transcript', { from_ms: 1_080_000, to_ms: 3_000_000 }); // limited
    await run(s, 'read_transcript', { from_ms: 1_080_000, to_ms: 1_200_000 }); // duplicate
    await run(s, 'read_transcript', { from_ms: 3_129_999 }); // ok
    await run(s, 'read_transcript', { from_ms: 3_130_000 }); // refused
    await run(s, 'read_transcript', { from_ms: -1 }); // bad arguments
    await run(s, 'read_pdf_pages', { from: 1 }); // the other kind
    await run(s, 'get_context', {});
    await run(s, 'get_outline', {});
    expect(repo.toolReads(b.tutorMessageId).map((r) => [r.tool, r.outcome, r.errorCode])).toEqual([
      ['read_transcript', 'limited', null], ['read_transcript', 'duplicate', null], ['read_transcript', 'ok', null], ['read_transcript', 'refused', 'OUT_OF_SCOPE'],
      ['read_transcript', 'failed', 'BAD_ARGS'], ['read_pdf_pages', 'refused', 'OUT_OF_SCOPE'], ['get_context', 'ok', null], ['get_outline', 'ok', null],
    ]);
    // The limited read's 300 cues, each once: the duplicate read listed 60 of them again.
    const returned = repo.readUnits(b.tutorMessageId).cues.get('A') ?? [];
    expect(returned).toHaveLength(300);
    expect([returned[0]!.startMs, returned.at(-1)!.startMs]).toEqual([1_080_000, 1_678_000]);
  });

  it('tells the main window the chip running, then the chip as recorded', async () => {
    const r = await call()(scope, 'read_pdf_pages', { from: 2, to: 3 });
    expect(r.isError).toBe(false);
    expect(events).toEqual([
      { conversationId, messageId: tutorMessageId, kind: 'tool', running: true, chip: { tool: 'read_pdf_pages', outcome: 'ok', pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, withSelection: false, errorCode: null, key: 'A', query: null, places: null } },
      { conversationId, messageId: tutorMessageId, kind: 'tool', running: false, chip: { tool: 'read_pdf_pages', outcome: 'ok', pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, withSelection: false, errorCode: null, key: 'A', query: null, places: null } },
    ]);
    // The refused call has its chip too: the user sees the agent asked.
    events.length = 0;
    await call()(scope, 'read_pdf_pages', { item: other, from: 1 });
    expect(events.map((e) => (e.kind === 'tool' ? [e.running, e.chip.outcome] : e.kind))).toEqual([[true, 'ok'], [false, 'refused']]);
  });

  it('propose: one record, its chip told once (no running chip), then the proposal; a refusal tells its chip and no proposal', async () => {
    const run = call();
    await run(scope, 'read_pdf_pages', { from: 2 });
    events.length = 0;
    const r = await run(scope, 'propose', { kind: 'note', at: '[[p2]]', text: '세포와 신호' });
    expect(r).toMatchObject({ isError: false, text: 'Proposed a note on page 2 (card 1 of this answer). The user decides whether to save it.' });
    expect(r).not.toHaveProperty('proposal');
    const [stored] = repo.proposals(tutorMessageId);
    expect(stored).toMatchObject({ ordinal: 0, kind: 'note', label: '2쪽', note: { text: '세포와 신호' } });
    expect(events).toEqual([
      { conversationId, messageId: tutorMessageId, kind: 'tool', running: false, chip: { tool: 'propose', outcome: 'ok', pageFrom: null, pageTo: null, msFrom: null, msTo: null, withSelection: false, errorCode: null, key: 'A', query: null, places: null } },
      { conversationId, messageId: tutorMessageId, kind: 'proposal', proposal: stored },
    ]);
    expect(rows().slice(-1)).toEqual([['propose', 'ok', null, null, null]]);

    events.length = 0;
    const refused = await run(scope, 'propose', { kind: 'note', at: '[[p5]]', text: '읽지 않은 쪽' });
    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/^Learn could not verify \[\[p5\]\] in this answer/) });
    expect(events.map((e) => (e.kind === 'tool' ? [e.kind, e.running, e.chip.tool, e.chip.outcome, e.chip.errorCode] : [e.kind]))).toEqual([['tool', false, 'propose', 'refused', 'UNVERIFIED_PLACE']]);
    expect(rows().slice(-1)).toEqual([['propose', 'refused', null, null, 'UNVERIFIED_PLACE']]);
    expect(repo.proposals(tutorMessageId)).toHaveLength(1);
  });

  it('propose whose write fails for another reason (a database error): the agent gets the server\'s -32603, the window nothing, no record, no card', async () => {
    const run = call();
    await run(scope, 'read_pdf_pages', { from: 2 });
    events.length = 0;
    const broken = Object.assign(Object.create(repo) as ConversationsRepository, {
      addProposal: () => { throw Object.assign(new Error('database disk image is malformed'), { name: 'SqliteError', code: 'SQLITE_CORRUPT' }); },
    });
    const server = createMcpServer({ call: createTutorCall({ deps, conversations: () => broken, emitTurn: (e) => events.push(e), now: nowIso }) });
    const conn = { version: null } as { version: null | '2025-11-25' };
    await server.handle(scope, conn, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
    const reply = await server.handle(scope, conn, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'propose', arguments: { kind: 'note', at: '[[p2]]', text: '세포와 신호' } } });
    expect(reply).toEqual({ jsonrpc: '2.0', id: 2, error: { code: -32603, message: 'Internal error' } });
    expect(events).toEqual([]);
    expect(rows().filter((r) => r[0] === 'propose')).toEqual([]);
    expect(repo.proposals(tutorMessageId)).toEqual([]);
    // The log has the code alone: no message, no note text.
    expect(vi.mocked(console.info).mock.calls.map((c) => c[0])).toEqual(['[tutor] mcp-call-failed code=INTERNAL']);
    // Positive control: the same call through the repository itself is a card, told to the window.
    const ok = createMcpServer({ call: call() });
    const conn2 = { version: null } as { version: null | '2025-11-25' };
    await ok.handle(scope, conn2, { jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
    expect(await ok.handle(scope, conn2, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'propose', arguments: { kind: 'note', at: '[[p2]]', text: '세포와 신호' } } }))
      .toMatchObject({ result: { isError: false } });
    expect(events.map((e) => e.kind)).toEqual(['tool', 'proposal']);
  });

  it('propose with no question being answered: nothing is told, recorded or written', async () => {
    scope.activeTurn = null;
    expect(await call()(scope, 'propose', { kind: 'note', at: '[[p1]]', text: 'x' })).toMatchObject({ isError: true, read: null });
    expect(events).toEqual([]);
    expect(rows()).toEqual([]);
    expect(repo.proposals(tutorMessageId)).toEqual([]);
  });

  it('a result that comes after its question ended is answered but recorded nowhere', async () => {
    // A PDF whose text is still pending: the read waits, and the question ends meanwhile.
    const pending = seedItem(db, { title: 'Pending' });
    const b = repo.beginTurn({
      conversationId: null, itemId: pending.itemId, revisionId: pending.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
      user: { kind: 'question', text: '기다리는 질문', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: nowIso(),
    });
    const s = createScopeRegistry().open(initOf([pdfInit('A', { itemId: pending.itemId, revisionId: pending.revisionId, sha256: pending.asset.sha256, title: 'Pending', pageCount: 3 })], { conversationId: b.conversationId }));
    s.activeTurn = newTurn(b.tutorMessageId);
    let waits = 0;
    deps.delay = async () => {
      waits += 1;
      // The next question begins while this read waits for the text.
      s.activeTurn = newTurn(tutorMessageId);
    };
    const r = await call()(s, 'read_pdf_pages', { from: 1 });
    expect(waits).toBe(1);
    expect(r).toMatchObject({ isError: true, read: null });
    expect(repo.toolReads(b.tutorMessageId)).toEqual([]);
    expect(repo.toolReads(tutorMessageId)).toEqual([]);
    expect(events.map((e) => [e.messageId, e.kind === 'tool' && e.running])).toEqual([[b.tutorMessageId, true]]);
  });

  it('no question being answered: nothing is told or recorded', async () => {
    scope.activeTurn = null;
    const r = await call()(scope, 'read_pdf_pages', { from: 1 });
    expect(r).toMatchObject({ isError: true, read: null });
    expect(events).toEqual([]);
    expect(rows()).toEqual([]);
  });

  it('a read that cannot be recorded (its answer row is gone) still answers the agent, and the log has the code only', async () => {
    const user = repo.thread(conversationId).messages[0]!.id;
    repo.dropBeforeAnswer(user, tutorMessageId);
    const r = await call()(scope, 'read_pdf_pages', { from: 1 });
    expect(r.isError).toBe(false);
    expect(r.read).not.toBeNull();
    expect(events.map((e) => e.kind === 'tool' && e.running)).toEqual([true]);
    expect(vi.mocked(console.info).mock.calls.map((c) => c[0])).toEqual(['[tutor] tool-read-failed code=NOT_FOUND']);
  });
});
