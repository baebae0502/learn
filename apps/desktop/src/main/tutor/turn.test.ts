import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationsRepository, SubtitlesRepository, TextRepository, type AssetRow, type Db } from '@learn/db';
import { LearnError, TUTOR_LIMITS, TUTOR_TIMEOUTS, extractKey, newId, nowIso, type TutorTurnEvent } from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import { RpcError } from './acp/jsonrpc';
import type { PromptOutcome, SessionUpdate } from './acp/client';
import { lastMs } from '../perf';
import { paragraphFactsOf } from './facts';
import { classifyFailure, runTurn, stripErrorTail, verifiedSources, type TurnDeps, type TurnEnd, type TurnInput, type TurnMaterials } from './turn';
import type { CiteMaterial, MaterialKey } from '@learn/domain';

// The log line is watched; its code helpers stay real.
vi.mock('./log', async (importOriginal) => ({ ...(await importOriginal<typeof import('./log')>()), tutorLog: vi.fn() }));

const NOW = '2026-11-10T09:31:00.000Z';
const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const BLOCKS = [{ type: 'text' as const, text: 'q' }];
const OK: PromptOutcome = { stopReason: 'end_turn', lockdown: false, model: 'm1', inputTokens: 5, outputTokens: 7 };
const text = (t: string): SessionUpdate => ({ kind: 'text', text: t });
const activity: SessionUpdate = { kind: 'activity' };
const learnTool: SessionUpdate = { kind: 'tool', call: { toolCallId: 't', title: null, kind: null, toolName: null, rawInput: null }, learn: true };
const foreignTool: SessionUpdate = { kind: 'tool', call: { toolCallId: 'b', title: 'Bash', kind: 'execute', toolName: null, rawInput: null }, learn: false };
/** A Learn tool call by its id: a second notice with the same id is an update of that call. */
const call = (id: string): SessionUpdate => ({ kind: 'tool', call: { toolCallId: id, title: null, kind: null, toolName: null, rawInput: null }, learn: true });

/** Timers that run only when the test advances them. */
function fakeTimers() {
  let clock = 0; let next = 1;
  const live = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimer: (fn: () => void, ms: number) => { const id = next++; live.set(id, { at: clock + ms, fn }); return id; },
    clearTimer: (id: unknown) => { live.delete(id as number); },
    advance(ms: number) {
      const to = clock + ms;
      for (;;) {
        const due = [...live.entries()].filter(([, t]) => t.at <= to).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        live.delete(due[0]); clock = due[1].at; due[1].fn();
      }
      clock = to;
    },
    count: () => live.size,
  };
}

let db: Db; let repo: ConversationsRepository; let seed: { itemId: string; revisionId: string };
beforeEach(() => { db = freshDb(); seed = seedItem(db); repo = new ConversationsRepository(db); });
afterEach(() => db.close());

/** The materials of a turn as the service hands them over: the check map and the revision (and recording facts) of each key. */
const pdfMaterials = (revisionId: string, pageCount: number, paragraphs?: Extract<CiteMaterial, { kind: 'pdf' }>['paragraphs'], key: MaterialKey = 'A'): TurnMaterials => ({
  check: new Map([[key, { kind: 'pdf', pageCount, paragraphs: paragraphs ?? (() => null) }]]),
  of: (k) => (k === key ? { revisionId, kind: 'pdf' } : null),
});
const timeMaterials = (revisionId: string, media: 'video' | 'audio', durationMs: number | null, key: MaterialKey = 'A'): TurnMaterials => ({
  check: new Map([[key, { kind: 'time', durationMs }]]),
  of: (k) => (k === key ? { revisionId, kind: 'time', media, durationMs } : null),
});
const noChunk = (): null => null;

function begin(beforeAnswer: TurnInput['beforeAnswer'] = 'drop-pair'): TurnInput {
  const t = repo.beginTurn({ conversationId: null, itemId: seed.itemId, revisionId: seed.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 },
    user: { kind: 'question', text: 'q', sent: SENT, passages: [] }, now: NOW });
  return { conversationId: t.conversationId, tutorMessageId: t.tutorMessageId, userMessageId: t.userMessageId, materials: () => pdfMaterials(seed.revisionId, 120), chunkOf: noChunk, judge: () => [], blocks: BLOCKS, beforeAnswer };
}

interface Rig { d: TurnDeps; t: ReturnType<typeof fakeTimers>; events: TutorTurnEvent[]; interrupts: string[]; spies: { saveText: ReturnType<typeof vi.spyOn>; finishTurn: ReturnType<typeof vi.spyOn>; dropBeforeAnswer: ReturnType<typeof vi.spyOn> } }
/** `script` runs inside the prompt: it feeds updates and returns how the prompt ends. */
function rig(script: (on: (u: SessionUpdate) => void, t: ReturnType<typeof fakeTimers>) => Promise<PromptOutcome>, o: { stop?: () => boolean; shutting?: () => boolean; timeouts?: Partial<TurnDeps['timeouts']> } = {}): Rig {
  const t = fakeTimers(); const events: TutorTurnEvent[] = []; const interrupts: string[] = [];
  const d: TurnDeps = {
    prompt: (_b, on) => script(on, t),
    interrupt: (k) => { interrupts.push(k); },
    repo,
    emit: (e) => events.push(e),
    timers: t, now: () => NOW,
    timeouts: { firstUpdateMs: TUTOR_TIMEOUTS.firstUpdateMs, betweenMs: TUTOR_TIMEOUTS.betweenMs, turnMs: TUTOR_TIMEOUTS.turnMs, ...o.timeouts },
    stopRequested: o.stop ?? (() => false),
    shuttingDown: o.shutting ?? (() => false),
  };
  return { d, t, events, interrupts, spies: { saveText: vi.spyOn(repo, 'saveText'), finishTurn: vi.spyOn(repo, 'finishTurn'), dropBeforeAnswer: vi.spyOn(repo, 'dropBeforeAnswer') } };
}
const row = (id: string) => repo.message(id)!;
const count = (sql: string) => db.prepare(sql).pluck().get() as number;
const appended = (e: TutorTurnEvent[]) => e.filter((x) => x.kind === 'text').map((x) => (x as { append: string }).append);
/** A promise the test settles by hand, so updates can be fed while the prompt is open. */
function gate<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const p = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { p, resolve, reject }; }

describe('classifyFailure and stripErrorTail', () => {
  it('classifies Claude\'s failure shapes (RESULTS 5.15), a lockdown first', () => {
    const rpc = (code: number, message: string, data?: unknown) => new RpcError(code, message, data);
    expect(classifyFailure(rpc(-32000, 'Authentication required'), false)).toBe('AGENT_LOGIN');
    expect(classifyFailure(rpc(-32603, 'Internal error: The Claude Agent process exited unexpectedly. Please start a new session.'), false)).toBe('AGENT_EXITED');
    expect(classifyFailure(rpc(-32002, 'Resource not found', { sessionId: 's' }), false)).toBe('AGENT_EXITED');
    expect(classifyFailure(rpc(-32603, 'Internal error: Temp directory …', { startupFailureReason: 'temp_dir_unusable' }), false)).toBe('AGENT_START_FAILED');
    expect(classifyFailure(rpc(-32603, 'Internal error: API Error: Connection refused …', { errorKind: 'server_error' }), false)).toBe('AGENT_EXITED');
    expect(classifyFailure(new LearnError('AGENT_PROTOCOL', 'x'), false)).toBe('AGENT_PROTOCOL');
    expect(classifyFailure(new LearnError('AGENT_EXITED', 'x'), true)).toBe('AGENT_LOCKDOWN');
    expect(classifyFailure(rpc(-32000, 'something else'), false)).toBe('AGENT_EXITED');
    expect(classifyFailure(new Error('boom'), false)).toBe('AGENT_EXITED');
  });
  it('drops the error text Claude streamed before its error reply (R3)', () => {
    const msg = 'Internal error: API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)';
    expect(stripErrorTail('Part of the answer. API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)\n', msg)).toBe('Part of the answer.');
    expect(stripErrorTail(`Answer ${msg}`, msg)).toBe('Answer');
    expect(stripErrorTail('An answer that ends normally.', msg)).toBe('An answer that ends normally.');
    expect(stripErrorTail('Answer. oops', 'oops \n')).toBe('Answer.');
  });
});

describe('runTurn', () => {
  it('streams a batch as one append, saves every two seconds and finishes with the full text', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    on(text('a')); on(text('b')); on(text('c'));
    expect(appended(r.events)).toEqual([]);
    r.t.advance(TUTOR_LIMITS.textBatchMs);
    expect(appended(r.events)).toEqual(['abc']);
    on(text('d'));
    r.t.advance(TUTOR_LIMITS.textBatchMs);
    expect(appended(r.events)).toEqual(['abc', 'd']);
    expect(row(t.tutorMessageId).text).toBe('');
    r.t.advance(TUTOR_LIMITS.saveEveryMs);
    expect(row(t.tutorMessageId)).toMatchObject({ text: 'abcd', status: 'streaming' });
    g.resolve(OK);
    expect(await run).toEqual({ phase: 'end', status: 'complete', code: null, answered: true });
    expect(row(t.tutorMessageId)).toMatchObject({ text: 'abcd', status: 'complete' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'complete', stopReason: 'end_turn', sources: [], conversationId: t.conversationId, messageId: t.tutorMessageId });
    expect(r.t.count()).toBe(0);
    expect(db.prepare('SELECT model, input_tokens, output_tokens FROM messages WHERE id = ?').get(t.tutorMessageId)).toEqual({ model: 'm1', input_tokens: 5, output_tokens: 7 });
  });

  it('puts a paragraph break between text before a tool call and text after it, and only there', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    // A tool call before any text: nothing to keep apart.
    on(call('c1')); on(text('No outline; read the first pages.'));
    on(call('c2')); on(call('c3')); on(text('먼저 짚어 둘 점이 '));
    on(text('있습니다.'));
    // Text that already ends a paragraph gets no second break; one that ends a line gets the other half.
    on(text('\n\n')); on(call('c4')); on(text('셋째.'));
    on(text('\n')); on(call('c5')); on(text('넷째.'));
    r.t.advance(TUTOR_LIMITS.textBatchMs);
    g.resolve(OK);
    await run;
    const want = 'No outline; read the first pages.\n\n먼저 짚어 둘 점이 있습니다.\n\n셋째.\n\n넷째.';
    expect(row(t.tutorMessageId).text).toBe(want);
    // What streamed out is the same text: nothing dropped, the break sent with the text after the tool.
    expect(appended(r.events).join('')).toBe(want);
  });

  it('a late update of a tool call already announced puts no break in the text; only a new call does', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    on(text('Before.')); on(call('t1')); on(text('첫 문장은 '));
    on(call('t1')); // its completion, late: the answer is already being written
    on(text('이어집니다.'));
    on(call('t2')); on(text('새 문단.'));
    r.t.advance(TUTOR_LIMITS.textBatchMs);
    g.resolve(OK);
    await run;
    expect(row(t.tutorMessageId).text).toBe('Before.\n\n첫 문장은 이어집니다.\n\n새 문단.');
  });

  it('saves at once when 2,000 characters have come since the last save', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    on(text('x'.repeat(1999)));
    expect(r.spies.saveText).not.toHaveBeenCalled();
    on(text('y'));
    expect(r.spies.saveText).toHaveBeenCalledTimes(1);
    expect(row(t.tutorMessageId).text).toHaveLength(2000);
    g.resolve(OK); await run;
  });

  it('cuts the text at 100,000 characters, interrupts once and ends complete as too_long', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    on(text('x'.repeat(TUTOR_LIMITS.answerChars - 1)));
    on(text('yyyy')); on(text('zzzz'));
    expect(r.interrupts).toEqual(['if-not-ended']);
    g.resolve({ ...OK, stopReason: 'cancelled' });
    expect(await run).toEqual({ phase: 'end', status: 'complete', code: null, answered: true });
    const m = row(t.tutorMessageId);
    expect(m.text).toHaveLength(TUTOR_LIMITS.answerChars);
    expect(m.text.endsWith('xy')).toBe(true);
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'complete', stopReason: 'too_long' });
  });

  describe('time limits', () => {
    it('fails before the answer when nothing comes in firstUpdateMs: a question drops its pair', async () => {
      const t = begin('drop-pair');
      const r = rig(async (_on, tm) => { tm.advance(90_000); return { ...OK, stopReason: 'cancelled' }; }, { timeouts: { firstUpdateMs: 90_000 } });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'before', code: 'AGENT_TIMEOUT', answered: false });
      expect(r.interrupts).toEqual(['if-not-ended']);
      expect(count('SELECT COUNT(*) FROM messages')).toBe(0);
      expect(r.events).toEqual([{ conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_TIMEOUT' }]);
      expect(r.t.count()).toBe(0);
    });
    it('keep-failed leaves the question and a failed answer row', async () => {
      const t = begin('keep-failed');
      const r = rig(async (_on, tm) => { tm.advance(90_000); return { ...OK, stopReason: 'cancelled' }; }, { timeouts: { firstUpdateMs: 90_000 } });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_TIMEOUT', answered: false });
      expect(count('SELECT COUNT(*) FROM messages')).toBe(2);
      expect(row(t.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_TIMEOUT', text: '' });
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'during', code: 'AGENT_TIMEOUT' });
    });
    it('counts only activity as no answer: a timeout then is still before the answer', async () => {
      const t = begin();
      const r = rig(async (on, tm) => { on(activity); tm.advance(180_000); return { ...OK, stopReason: 'cancelled' }; }, { timeouts: { betweenMs: 180_000 } });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'before', code: 'AGENT_TIMEOUT', answered: false });
      expect(count('SELECT COUNT(*) FROM messages')).toBe(0);
    });
    it('restarts the between-updates clock on every update (positive control: 179 s apart never times out, 181 s does)', async () => {
      const t = begin();
      const ok = rig(async (on, tm) => { on(activity); for (let i = 0; i < 4; i += 1) { tm.advance(179_000); on(activity); } on(text('done')); return OK; });
      expect(await runTurn(ok.d, t)).toMatchObject({ phase: 'end', status: 'complete' });
      expect(ok.interrupts).toEqual([]);
      const t2 = begin();
      const late = rig(async (on, tm) => { on(text('part')); tm.advance(181_000); return { ...OK, stopReason: 'cancelled' }; });
      expect(await runTurn(late.d, t2)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_TIMEOUT', answered: true });
      expect(late.interrupts).toEqual(['if-not-ended']);
      expect(row(t2.tutorMessageId)).toMatchObject({ status: 'failed', text: 'part' });
    });
    it('times out the whole turn at turnMs however lively it is', async () => {
      const t = begin();
      const r = rig(async (on, tm) => { for (let i = 0; i < 6; i += 1) { on(text('.')); tm.advance(170_000); } return { ...OK, stopReason: 'cancelled' }; });
      expect(await runTurn(r.d, t)).toMatchObject({ phase: 'during', status: 'failed', code: 'AGENT_TIMEOUT' });
    });
  });

  it('keeps the text received when the process exits mid-answer', async () => {
    const t = begin();
    const r = rig(async (on) => { on(text('half an answer')); throw new LearnError('AGENT_EXITED', 'x'); });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_EXITED', answered: true });
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_EXITED', text: 'half an answer' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'during', code: 'AGENT_EXITED' });
  });

  describe('Claude\'s error text (R3)', () => {
    const msg = 'Internal error: API Error: Connection refused (ECONNREFUSED)';
    const err = () => new RpcError(-32603, msg, { errorKind: 'server_error' });
    it('is not in the saved text of an answer that ends with an error reply', async () => {
      const t = begin();
      const r = rig(async (on) => { on(text('Some answer. ')); on(text('API Error: Connection refused (ECONNREFUSED)')); throw err(); });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_EXITED', answered: true });
      expect(row(t.tutorMessageId).text).toBe('Some answer.');
    });
    it('a turn that streamed only the error text is before the answer: drop-pair writes nothing', async () => {
      const t = begin('drop-pair');
      const r = rig(async (on) => { on(text(msg)); throw err(); });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'before', code: 'AGENT_EXITED', answered: false });
      expect(count('SELECT COUNT(*) FROM messages')).toBe(0);
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    });
    it('keep-failed leaves an empty failed answer, still not answered', async () => {
      const t = begin('keep-failed');
      const r = rig(async (on) => { on(text(msg)); throw err(); });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_EXITED', answered: false });
      expect(row(t.tutorMessageId)).toMatchObject({ status: 'failed', text: '' });
    });
    it('a Learn tool call in the same turn makes it an answer in progress (positive control)', async () => {
      const t = begin('drop-pair');
      const r = rig(async (on) => { on(learnTool); on(text(msg)); throw err(); });
      expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_EXITED', answered: true });
      expect(row(t.tutorMessageId)).toMatchObject({ status: 'failed', text: '' });
    });
  });

  it('a failure with no answer at all is not answered', async () => {
    const t = begin();
    const r = rig(async () => { throw new RpcError(-32000, 'Authentication required'); });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'before', code: 'AGENT_LOGIN', answered: false });
  });

  it('a tool that is not Learn\'s interrupts at once and kills; the end is a lockdown whatever the prompt says', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    const run = runTurn(r.d, t);
    on(text('before ')); on(foreignTool);
    expect(r.interrupts).toEqual(['always']);
    on(foreignTool);
    expect(r.interrupts).toEqual(['always']);
    g.resolve({ ...OK, stopReason: 'cancelled' });
    expect(await run).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_LOCKDOWN', answered: true });
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_LOCKDOWN', text: 'before ' });
  });

  it('a lockdown with nothing else is still during the answer, never dropped', async () => {
    const t = begin('drop-pair');
    const r = rig(async (on) => { on(foreignTool); throw new LearnError('AGENT_EXITED', 'x'); });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'during', status: 'failed', code: 'AGENT_LOCKDOWN', answered: true });
    expect(row(t.tutorMessageId).status).toBe('failed');
  });

  it('a stop ends stopped with cancelled and keeps the text', async () => {
    const t = begin();
    const r = rig(async (on) => { on(text('so far')); return { ...OK, stopReason: 'cancelled' }; }, { stop: () => true });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'end', status: 'stopped', code: null, answered: true });
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'stopped', text: 'so far' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'stopped', stopReason: 'cancelled' });
  });

  it('an unknown stop reason is a complete answer with none', async () => {
    const t = begin();
    const r = rig(async (on) => { on(text('a')); return { ...OK, stopReason: null }; });
    expect(await runTurn(r.d, t)).toMatchObject({ status: 'complete' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', stopReason: null });
  });

  it('writes and announces nothing while the app quits, and the row stays streaming', async () => {
    const t = begin();
    let quitting = false;
    const r = rig(async (on, tm) => { on(text('abc')); quitting = true; tm.advance(5000); return { ...OK, stopReason: 'cancelled' }; }, { shutting: () => quitting });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'abandoned', answered: true });
    expect(r.events).toEqual([]);
    expect(r.spies.saveText).not.toHaveBeenCalled();
    expect(r.spies.finishTurn).not.toHaveBeenCalled();
    expect(r.spies.dropBeforeAnswer).not.toHaveBeenCalled();
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'streaming', text: '' });
    expect(r.t.count()).toBe(0);
  });

  it('checks the cite tokens against the pages read this turn when it ends', async () => {
    const t = begin();
    repo.addToolRead(t.tutorMessageId, { tool: 'read_pdf_pages', outcome: 'ok', revisionId: seed.revisionId, materialKey: 'A', chunker: null, query: null, places: null, pageFrom: 41, pageTo: 42, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 10, errorCode: null, ms: 1 }, NOW);
    const r = rig(async (on) => { on(learnTool); on(text('A [[p42]] B [[p57]] C [[p999]]')); return OK; });
    await runTurn(r.d, t);
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', sources: [{ pageIndex: 41, label: '42쪽' }] });
    expect(repo.thread(t.conversationId).messages[1]!.sources.map((s) => s.pageIndex)).toEqual([41]);
  });

  it('keeps an answer that cites more pages than one turn may read: pages read again are free of the budget and still verified', async () => {
    const t = begin();
    // 45 pages read in nine calls (earlier turns' pages come back as duplicates, free of the 40-page budget); 41 of them cited.
    for (let from = 0; from < 45; from += 5) {
      repo.addToolRead(t.tutorMessageId, { tool: 'read_pdf_pages', outcome: from < 20 ? 'duplicate' : 'ok', revisionId: seed.revisionId, materialKey: 'A', chunker: null, query: null, places: null, pageFrom: from, pageTo: from + 4, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: from < 20 ? 5 : 0, chars: 10, errorCode: null, ms: 1 }, NOW);
    }
    const cited = Array.from({ length: TUTOR_LIMITS.pagesPerTurn + 1 }, (_, p) => `[[p${p + 1}]]`).join(' ');
    const r = rig(async (on) => { on(learnTool); on(text(`요약: ${cited}`)); return OK; });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'end', status: 'complete', code: null, answered: true });
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'complete', text: `요약: ${cited}` });
    expect(repo.thread(t.conversationId).messages[1]!.sources).toHaveLength(TUTOR_LIMITS.pagesPerTurn + 1);
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'complete' });
  });

  it('a stop pressed before a clock fires stays a stop, with the rows kept and no second interrupt', async () => {
    const t = begin('drop-pair');
    let stopped = false;
    const r = rig(async (_on, tm) => { tm.advance(88_000); stopped = true; tm.advance(5_000); return { ...OK, stopReason: 'cancelled' }; }, { stop: () => stopped, timeouts: { firstUpdateMs: 90_000 } });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'end', status: 'stopped', code: null, answered: true });
    expect(r.interrupts).toEqual([]);
    expect(count('SELECT COUNT(*) FROM messages')).toBe(2);
    expect(row(t.tutorMessageId)).toMatchObject({ status: 'stopped', text: '' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'stopped', stopReason: 'cancelled' });
  });

  it('a length cut stays too_long when the turn clock fires during its grace', async () => {
    const t = begin();
    const r = rig(async (on, tm) => { on(text('x'.repeat(TUTOR_LIMITS.answerChars + 1))); tm.advance(900_000); return { ...OK, stopReason: 'cancelled' }; });
    expect(await runTurn(r.d, t)).toEqual({ phase: 'end', status: 'complete', code: null, answered: true });
    expect(r.interrupts).toEqual(['if-not-ended']);
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', stopReason: 'too_long' });
  });

  it('never streams the error sentence out on an error end', async () => {
    const msg = 'Internal error: API Error: Connection refused (ECONNREFUSED)';
    const t = begin();
    const r = rig(async (on) => { on(text('Some answer. ')); on(text('API Error: Connection refused (ECONNREFUSED)')); throw new RpcError(-32603, msg); });
    await runTurn(r.d, t);
    expect(appended(r.events).join('')).toBe('Some answer.');
  });

  it('ignores text after a lockdown', async () => {
    const t = begin();
    const r = rig(async (on, tm) => { on(text('a')); on(foreignTool); on(text('late')); tm.advance(5000); return OK; });
    await runTurn(r.d, t);
    expect(row(t.tutorMessageId)).toMatchObject({ text: 'a', status: 'failed' });
    expect(appended(r.events).join('')).toBe('a');
  });

  it('after a failed save tries again only at the next tick', async () => {
    const t = begin();
    const g = gate<PromptOutcome>(); let on!: (u: SessionUpdate) => void;
    const r = rig(async (o) => { on = o; return g.p; });
    r.spies.saveText.mockImplementation(() => { throw new LearnError('NOT_FOUND', 'x'); });
    const run = runTurn(r.d, t);
    on(text('x'.repeat(2000)));
    on(text('y')); on(text('z'));
    expect(r.spies.saveText).toHaveBeenCalledTimes(1);
    r.t.advance(TUTOR_LIMITS.saveEveryMs);
    expect(r.spies.saveText).toHaveBeenCalledTimes(2);
    r.spies.saveText.mockRestore();
    g.resolve(OK); await run;
  });

  it('keeps the model and tokens on a failed resend that streamed nothing', async () => {
    const t = begin('keep-failed');
    const r = rig(async (_on, tm) => { tm.advance(90_000); return OK; }, { timeouts: { firstUpdateMs: 90_000 } });
    await runTurn(r.d, t);
    expect(db.prepare('SELECT model, input_tokens FROM messages WHERE id = ?').get(t.tutorMessageId)).toEqual({ model: 'm1', input_tokens: 5 });
  });

  it('clears every timer on every end path', async () => {
    for (const how of ['ok', 'throw', 'lockdown'] as const) {
      const t = begin();
      const r = rig(async (on) => { on(text('x')); if (how === 'throw') throw new LearnError('AGENT_EXITED', 'x'); if (how === 'lockdown') on(foreignTool); return OK; });
      await runTurn(r.d, t);
      expect(r.t.count(), how).toBe(0);
    }
  });

  describe('a paragraph cite', () => {
    const SHA = 'd'.repeat(64);
    /** One page of three paragraphs, read with its marks (the read's record says so), and the stored paragraph rows the check takes its counts from. */
    function marked(chunker: string | null) {
      const b = repo.beginTurn({ conversationId: null, itemId: seed.itemId, revisionId: seed.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [] }, now: NOW });
      db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, 0, ?)').run(SHA, 'alpha beta gamma delta epsilon');
      [[0, 5], [6, 10], [11, 16]].forEach(([from, to], i) => db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, 0, ?, ?, ?, 'pdf-para-1')`).run(SHA, i, from, to));
      db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, material_key, chunker)
                  VALUES (?, 1, 'read_pdf_pages', 'ok', NULL, 0, 0, 0, 30, NULL, 1, ?, 'A', ?)`).run(b.tutorMessageId, NOW, chunker);
      const text = new TextRepository(db);
      const input: TurnInput = {
        conversationId: b.conversationId, tutorMessageId: b.tutorMessageId, userMessageId: b.userMessageId,
        materials: () => pdfMaterials(seed.revisionId, 120, (p) => paragraphFactsOf(text, SHA, p)), judge: () => [],
        chunkOf: (_k, p, para) => text.paragraphs(SHA, p)[para]?.id ?? null,
        blocks: BLOCKS, beforeAnswer: 'drop-pair',
      };
      return { input, text };
    }
    it('is stored as a paragraph source with its number and the paragraph\'s row, and one past the page\'s paragraphs is dropped', async () => {
      const { input } = marked('pdf-para-1');
      db.prepare('INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, \'extract\', ?, \'done\', 1, NULL, ?, ?, ?)')
        .run(newId(), extractKey(SHA), JSON.stringify({ sha256: SHA, type: 'pdf', nextPage: 1, pages: 1, chars: 100_000, truncated: false }), NOW, NOW);
      const r = rig(async (on) => { on(learnTool); on(text('A [[p1¶2]] B [[p1¶4]] C [[p1]]')); return OK; });
      await runTurn(r.d, input);
      const id = db.prepare('SELECT id FROM extracted_chunks WHERE sha256 = ? AND chunk_index = 1').pluck().get(SHA) as number;
      expect(r.spies.finishTurn).toHaveBeenCalledWith(input.tutorMessageId, expect.objectContaining({
        verified: [
          { kind: 'page', key: 'A', revisionId: seed.revisionId, pageIndex: 0, para: 1, chunkId: id, label: '1쪽\u00a0¶2' },
          { kind: 'page', key: 'A', revisionId: seed.revisionId, pageIndex: 0, para: null, chunkId: null, label: '1쪽' },
        ],
      }), NOW);
      // The chip the answer ends with names the paragraph and carries its first words.
      expect(r.events.at(-1)).toMatchObject({ kind: 'done', sources: [{ para: 1, paragraph: { from: 6, to: 10, head: 'beta' } }, { para: null, paragraph: null }] });
    });
    it('is not verified by a read that went without the marks', async () => {
      const { input } = marked(null);
      db.prepare('INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, \'extract\', ?, \'done\', 1, NULL, ?, ?, ?)')
        .run(newId(), extractKey(SHA), JSON.stringify({ sha256: SHA, type: 'pdf', nextPage: 1, pages: 1, chars: 100_000, truncated: false }), NOW, NOW);
      const r = rig(async (on) => { on(learnTool); on(text('A [[p1¶2]] B [[p1]]')); return OK; });
      await runTurn(r.d, input);
      expect(r.spies.finishTurn).toHaveBeenCalledWith(input.tutorMessageId, expect.objectContaining({
        verified: [{ kind: 'page', key: 'A', revisionId: seed.revisionId, pageIndex: 0, para: null, chunkId: null, label: '1쪽' }],
      }), NOW);
    });
  });

  describe('a recording', () => {
    const SHA = 'c'.repeat(64);
    /** A video with one track of three cues, and an answer turn that read the first two of them. */
    function timed(media: 'video' | 'audio' = 'video') {
      const v = seedItem(db, { type: media });
      const asset: AssetRow = { id: newId(), sha256: SHA, storageMode: 'managed', relativePath: `assets/cc/${SHA}`, externalPath: null, originalName: 'a.srt', mime: 'application/x-subrip', size: 9,
        availability: 'available', createdAt: nowIso(), checkedAt: nowIso() };
      new SubtitlesRepository(db).attach({ itemId: v.itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: 'ko',
        cues: [[1_000, 4_000], [1_100_000, 1_104_000], [2_000_000, 2_003_000]].map(([startMs, endMs], i) => ({ startMs: startMs!, endMs: endMs!, text: `큐 ${i}` })), createdAt: nowIso() });
      const b = repo.beginTurn({ conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [] }, now: NOW });
      db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, ms_from, ms_to, cue_from, cue_to, track_sha256, material_key)
                  VALUES (?, 1, 'read_transcript', 'ok', NULL, NULL, NULL, 0, 0, NULL, 1, ?, 0, 1_200_000, 0, 1, ?, 'A')`).run(b.tutorMessageId, NOW, SHA);
      const input: TurnInput = { conversationId: b.conversationId, tutorMessageId: b.tutorMessageId, userMessageId: b.userMessageId,
        materials: () => timeMaterials(v.revisionId, media, 3_000_000), chunkOf: noChunk, judge: () => [], blocks: BLOCKS, beforeAnswer: 'drop-pair' };
      return { input, b, revisionId: v.revisionId };
    }

    it('stores the cites it read as time sources with their cue span and clock label, and drops those it did not read', async () => {
      const { input, revisionId } = timed();
      // 0:03 is in the first cue, 18:21 in the second, 33:21 in a cue that was never read, 99:00 past no cue.
      const r = rig(async (on) => { on(learnTool); on(text('A [[t0:03]] B [[t18:21]] C [[t33:21]] D [[t99:00]]')); return OK; });
      delete lastMs.tutorCheck;
      await runTurn(r.d, input);
      expect(r.spies.finishTurn).toHaveBeenCalledWith(input.tutorMessageId, expect.objectContaining({
        verified: [{ kind: 'time', key: 'A', revisionId: revisionId, media: 'video', atMs: 3_000, startMs: 1_000, endMs: 4_000, label: '0:03' },
          { kind: 'time', key: 'A', revisionId: revisionId, media: 'video', atMs: 1_101_000, startMs: 1_100_000, endMs: 1_104_000, label: '18:21' }],
      }), NOW);
      expect(r.events.at(-1)).toMatchObject({ kind: 'done', sources: [{ atMs: 3_000, startMs: 1_000, label: '0:03', pageIndex: null }, { atMs: 1_101_000, label: '18:21' }] });
      expect(lastMs.tutorCheck).toBeGreaterThanOrEqual(0);
    });
    it('labels an audio recording\'s times too, and keeps a page cite out of it', async () => {
      const { input, revisionId } = timed('audio');
      const r = rig(async (on) => { on(learnTool); on(text('A [[t0:03]] B [[p2]]')); return OK; });
      await runTurn(r.d, input);
      expect(r.spies.finishTurn).toHaveBeenCalledWith(input.tutorMessageId, expect.objectContaining({ verified: [{ kind: 'time', key: 'A', revisionId: revisionId, media: 'audio', atMs: 3_000, startMs: 1_000, endMs: 4_000, label: '0:03' }] }), NOW);
    });
    it('times a document\'s answer too: one mark for the turn end\'s check, whatever the materials', async () => {
      const t = begin();
      delete lastMs.tutorCheck;
      await runTurn(rig(async (on) => { on(text('x')); return OK; }).d, t);
      expect(lastMs.tutorCheck).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('verifiedSources of a session of two materials', () => {
  const SHA_B = 'e'.repeat(64);
  const REV_A = newId(); const REV_B = newId();
  const mats: TurnMaterials = {
    check: new Map<MaterialKey, CiteMaterial>([['A', { kind: 'pdf', pageCount: 50, paragraphs: () => null }], ['B', { kind: 'time', durationMs: 3_000_000 }]]),
    of: (k) => (k === 'A' ? { revisionId: REV_A, kind: 'pdf' } : k === 'B' ? { revisionId: REV_B, kind: 'time', media: 'audio', durationMs: 3_000_000 } : null),
  };
  function twoReads() {
    const t = begin();
    db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, material_key)
                VALUES (?, 1, 'read_pdf_pages', 'ok', NULL, 4, 5, 0, 30, NULL, 1, ?, 'A')`).run(t.tutorMessageId, NOW);
    const v = seedItem(db, { type: 'audio' });
    const asset: AssetRow = { id: newId(), sha256: SHA_B, storageMode: 'managed', relativePath: `assets/ee/${SHA_B}`, externalPath: null, originalName: 'b.srt', mime: 'application/x-subrip', size: 9,
      availability: 'available', createdAt: nowIso(), checkedAt: nowIso() };
    new SubtitlesRepository(db).attach({ itemId: v.itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: 'ko', cues: [{ startMs: 1_100_000, endMs: 1_104_000, text: 'c' }], createdAt: nowIso() });
    db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, ms_from, ms_to, cue_from, cue_to, track_sha256, material_key)
                VALUES (?, 2, 'read_transcript', 'ok', NULL, NULL, NULL, 0, 0, NULL, 1, ?, 0, 1_200_000, 0, 0, ?, 'B')`).run(t.tutorMessageId, NOW, SHA_B);
    return t;
  }
  it('stamps each cite with the revision of its own material, and hands the cites it could not verify back', () => {
    const t = twoReads();
    const out = verifiedSources('x [[A:p5]] y [[B:t18:21]] z [[A:p9]] w [[B:t40:00]]', repo, t.tutorMessageId, mats, noChunk);
    expect(out).toEqual([
      { kind: 'page', key: 'A', revisionId: REV_A, pageIndex: 4, para: null, chunkId: null, label: '5쪽' },
      { kind: 'time', key: 'B', revisionId: REV_B, media: 'audio', atMs: 1_101_000, startMs: 1_100_000, endMs: 1_104_000, label: '18:21' },
    ]);
  });
  it('lets a turn end with the sources of the material it still has, and carries the unverified cites on the done event', async () => {
    const t = twoReads();
    const gone: TurnMaterials = { ...mats, of: (k) => (k === 'A' ? { revisionId: seed.revisionId, kind: 'pdf' } : null) };
    // The done event carries what the service's judge says of the text and the sources the end stored (the thread's rule), not the turn's own check.
    const judge = vi.fn((_text: string, _sources: readonly unknown[]) => [{ cite: { key: 'A' as const, kind: 'page' as const, pageIndex: 8, para: null }, outside: false }]);
    const input: TurnInput = { ...t, materials: () => gone, judge: judge as never };
    const r = rig(async (on) => { on(learnTool); on(text('x [[A:p5]] y [[B:t18:21]] z [[A:p9]]')); return OK; });
    await runTurn(r.d, input);
    expect(r.spies.finishTurn).toHaveBeenCalledWith(t.tutorMessageId, expect.objectContaining({ status: 'complete', verified: [expect.objectContaining({ key: 'A', pageIndex: 4 })] }), NOW);
    expect(judge).toHaveBeenCalledWith('x [[A:p5]] y [[B:t18:21]] z [[A:p9]]', [expect.objectContaining({ key: 'A', pageIndex: 4 })]);
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', unverified: [{ cite: { key: 'A', pageIndex: 8 }, outside: false }] });
  });
  it('a judge that cannot read the facts leaves the stored answer complete: the turn still ends done, with no unverified cite', async () => {
    const t = twoReads();
    const input: TurnInput = { ...t, judge: () => { throw new Error('the facts could not be read'); } };
    const r = rig(async (on) => { on(learnTool); on(text('x [[A:p5]] y')); return OK; });
    const end = await runTurn(r.d, input);
    expect(end).toMatchObject({ phase: 'end', status: 'complete', code: null });
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'complete', text: 'x [[A:p5]] y' });
    expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'complete', sources: [expect.objectContaining({ pageIndex: 4 })], unverified: [] });
  });
});
