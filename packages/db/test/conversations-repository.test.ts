import { describe, expect, it } from 'vitest';
import { checkCitations, checkStored, newId, sourceCiteKey, nowIso, type MaterialKey, type PdfRegionAnchor, type PdfSpanAnchor, type ProposalView } from '@learn/domain';
import {
  AnchorsRepository, AnnotationsRepository, ConversationsRepository, LibraryRepository, SubtitlesRepository, purgeTrash,
  type AddProposalInput, type AddProposalResult, type AssetRow, type BeginTurnInput, type Db, type FinishTurnInput, type ToolReadInput, type VerifiedSource,
} from '../src/index';
import { expectLearnError, freshDb, seedItem } from './fixtures';

const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const NOW = '2026-11-10T09:31:00.000Z';
function begin(repo: ConversationsRepository, s: { itemId: string; revisionId: string }, over: Partial<BeginTurnInput> = {}) {
  return repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 },
    user: { kind: 'question', text: '어텐션이 뭐야?\n둘째 줄', sent: SENT, passages: [] }, now: NOW, ...over });
}
const FINISH: FinishTurnInput = { status: 'complete', text: 'A', stopReason: 'end_turn', errorCode: null, verified: [] };
const done = (repo: ConversationsRepository, s: { revisionId: string }, id: string) => repo.finishTurn(id, { ...FINISH }, NOW);
const failed = (repo: ConversationsRepository, _s: { revisionId: string }, id: string, errorCode: 'AGENT_EXITED' | 'AGENT_LOCKDOWN' = 'AGENT_EXITED', text = '') =>
  repo.finishTurn(id, { status: 'failed', text, stopReason: null, errorCode, verified: [] }, NOW);
const count = (db: Db, sql: string) => db.prepare(sql).pluck().get() as number;
const spanAnchor = (revisionId: string): PdfSpanAnchor => ({ kind: 'pdf', revisionId, precision: 'span', pageIndex: 41, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } } });
const tool = (over: Partial<ToolReadInput> = {}): ToolReadInput => ({ tool: 'read_pdf_pages', outcome: 'ok', revisionId: null, materialKey: null, chunker: null, query: null, places: null, pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 10, errorCode: null, ms: 5, ...over });
const pg = (s: { revisionId: string }, pageIndex: number, label: string): VerifiedSource => ({ kind: 'page', key: 'A', revisionId: s.revisionId, pageIndex, para: null, chunkId: null, label });
const tm = (s: { revisionId: string }, media: 'video' | 'audio', atMs: number, startMs: number, endMs: number, label: string): Extract<VerifiedSource, { kind: 'time' }> => ({ kind: 'time', key: 'A', revisionId: s.revisionId, media, atMs, startMs, endMs, label });
const at = (n: number) => `2026-11-10T09:${String(n).padStart(2, '0')}:00.000Z`;

describe('ConversationsRepository', () => {
  it('makes the conversation with its first question, opened at the page the user was on', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    expect(t.created).toBe(true);
    const thread = repo.thread(t.conversationId);
    expect(thread.session).toMatchObject({ itemId: s.itemId, title: '어텐션이 뭐야?', renamed: false, agent: 'fake', mixedAgents: false });
    expect(thread.messages.map((m) => [m.role, m.kind, m.status, m.seq])).toEqual([['user', 'question', 'complete', 0], ['tutor', 'answer', 'streaming', 1]]);
    const opened = db.prepare(`SELECT a.locator_json FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND c.role = 'opened_from'`).pluck().get(t.conversationId) as string;
    expect(JSON.parse(opened)).toEqual({ kind: 'pdf', revisionId: s.revisionId, precision: 'page', pageIndex: 3 });
  });

  it('a failure before the answer leaves no row, no empty conversation and no orphan span anchor', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const anchor = spanAnchor(s.revisionId);
    const t = begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(s, { anchor, quote: 'q' })] } });
    expect(repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId)).toEqual({ conversationDeleted: true });
    for (const table of ['conversations', 'messages', 'message_sources', 'conversation_context']) expect(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), table).toBe(0);
    expect(db.prepare(`SELECT COUNT(*) FROM anchors WHERE precision = 'span'`).pluck().get()).toBe(0);
  });

  it('finishes with the verified pages as cited sources, one page anchor per page, and the sources survive their anchor', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    const chips = repo.finishTurn(t.tutorMessageId, { status: 'complete', text: 'A [[p42]] B [[p43]]', stopReason: 'end_turn', errorCode: null,
      verified: [pg(s, 41, '42쪽'), pg(s, 42, '43쪽')] }, NOW);
    expect(chips.map((c) => [c.pageIndex, c.label])).toEqual([[41, '42쪽'], [42, '43쪽']]);
    const again = begin(repo, s, { conversationId: t.conversationId });
    repo.finishTurn(again.tutorMessageId, { status: 'complete', text: '[[p42]]', stopReason: 'end_turn', errorCode: null, verified: [pg(s, 41, '42쪽')] }, NOW);
    expect(db.prepare(`SELECT COUNT(*) FROM anchors WHERE precision = 'page' AND json_extract(locator_json, '$.pageIndex') = 41`).pluck().get()).toBe(1);
    db.prepare(`DELETE FROM anchors WHERE precision = 'page' AND json_extract(locator_json, '$.pageIndex') = 41`).run();
    expect(repo.thread(t.conversationId).messages[1]!.sources[0]).toMatchObject({ pageIndex: 41, label: '42쪽', anchorId: null, revisionId: null });
  });

  it('keeps the partial answer: two saves leave the last text and the row streaming', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    repo.saveText(t.tutorMessageId, '앞');
    repo.saveText(t.tutorMessageId, '앞 뒤');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ text: '앞 뒤', status: 'streaming' });
  });

  it('a save while the answer comes leaves the session\'s time alone: it moves only at a turn\'s start and end (R41)', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { now: at(1) });
    const updated = () => db.prepare('SELECT updated_at FROM conversations WHERE id = ?').pluck().get(t.conversationId);
    expect(updated()).toBe(at(1));
    repo.saveText(t.tutorMessageId, '앞');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ text: '앞' });
    expect(updated()).toBe(at(1));
    // Positive control: the end moves it.
    repo.finishTurn(t.tutorMessageId, { ...FINISH }, at(3));
    expect(updated()).toBe(at(3));
  });

  it('a resend replaces the failed answer with a streaming row of the same seq, and its tool reads go', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    repo.addToolRead(t.tutorMessageId, tool(), NOW);
    failed(repo, s, t.tutorMessageId);
    const r = repo.retryTurn(t.tutorMessageId, 'fake', NOW);
    expect(r).toMatchObject({ conversationId: t.conversationId, userMessageId: t.userMessageId });
    // No note or card of its was saved: no item's rows lost their origin.
    expect(r.unlinked).toEqual([]);
    expect(r.tutorMessageId).not.toBe(t.tutorMessageId);
    expect(repo.message(t.tutorMessageId)).toBeUndefined();
    expect(repo.message(r.tutorMessageId)).toMatchObject({ seq: 1, status: 'streaming', text: '' });
    expect(count(db, `SELECT COUNT(*) FROM messages WHERE role = 'tutor'`)).toBe(1);
    expect(count(db, 'SELECT COUNT(*) FROM tool_reads')).toBe(0);
    // a complete answer and a lockdown answer are not resent
    done(repo, s, r.tutorMessageId);
    expectLearnError(() => repo.retryTurn(r.tutorMessageId, 'fake', NOW), 'VALIDATION_FAILED');
    const second = begin(repo, s, { conversationId: t.conversationId });
    failed(repo, s, second.tutorMessageId, 'AGENT_LOCKDOWN');
    expectLearnError(() => repo.retryTurn(second.tutorMessageId, 'fake', NOW), 'VALIDATION_FAILED');
  });

  it('a resend that fails before its answer is left as a failed row, so it can be resent again', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    failed(repo, s, t.tutorMessageId);
    const r = repo.retryTurn(t.tutorMessageId, 'fake', NOW);
    failed(repo, s, r.tutorMessageId, 'AGENT_EXITED', '');
    expect(repo.message(r.userMessageId)).toMatchObject({ role: 'user', status: 'complete' });
    expect(repo.conversation(t.conversationId)).toBeDefined();
    expect(repo.message(r.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_EXITED', text: '' });
    const again = repo.retryTurn(r.tutorMessageId, 'fake', NOW);
    expect(repo.message(again.tutorMessageId)).toMatchObject({ seq: 1, status: 'streaming' });
  });

  it('a dropped reground pair takes only its two rows; the earlier question, answer and conversation stay', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '원문으로 확인해 줘', sent: SENT, passages: [] } });
    expect(repo.dropBeforeAnswer(g.userMessageId, g.tutorMessageId)).toEqual({ conversationDeleted: false });
    expect(repo.thread(t.conversationId).messages.map((m) => [m.role, m.seq])).toEqual([['user', 0], ['tutor', 1]]);
  });

  it('a reground turn joins the same conversation at seq 2 and 3', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '확인', sent: SENT, passages: [] } });
    expect(g).toMatchObject({ conversationId: t.conversationId, created: false });
    expect(repo.thread(t.conversationId).messages.map((m) => [m.kind, m.seq])).toEqual([['question', 0], ['answer', 1], ['reground', 2], ['answer', 3]]);
  });

  it('rejects a conversation of another item, a deleted one and an unknown one', () => {
    const db = freshDb(); const s = seedItem(db); const other = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    expectLearnError(() => begin(repo, other, { conversationId: t.conversationId }), 'VALIDATION_FAILED');
    expectLearnError(() => begin(repo, s, { conversationId: newId() }), 'VALIDATION_FAILED');
    repo.remove(t.conversationId, NOW);
    expectLearnError(() => begin(repo, s, { conversationId: t.conversationId }), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM messages')).toBe(2);
  });

  it('a new session refuses a revision of another item and a trashed item, writing nothing', () => {
    const db = freshDb(); const s = seedItem(db); const other = seedItem(db); const repo = new ConversationsRepository(db);
    const rows = () => ['conversations', 'messages', 'conversation_context', 'anchors'].map((t) => count(db, `SELECT COUNT(*) FROM ${t}`));
    const before = rows();
    expectLearnError(() => begin(repo, { itemId: s.itemId, revisionId: other.revisionId }), 'VALIDATION_FAILED');
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, s.itemId);
    expectLearnError(() => begin(repo, s), 'VALIDATION_FAILED');
    expect(rows()).toEqual(before);
  });

  it('a drop takes only a streaming answer and the question right before it', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '확인', sent: SENT, passages: [] } });
    done(repo, s, t.tutorMessageId);
    expectLearnError(() => repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId), 'VALIDATION_FAILED');
    expectLearnError(() => repo.dropBeforeAnswer(t.userMessageId, g.tutorMessageId), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM messages')).toBe(4);
  });

  it('a resend refuses a deleted conversation and a trashed item', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    failed(repo, s, t.tutorMessageId);
    repo.remove(t.conversationId, NOW);
    expectLearnError(() => repo.retryTurn(t.tutorMessageId, 'fake', NOW), 'VALIDATION_FAILED');
    repo.restore(t.conversationId);
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, s.itemId);
    expectLearnError(() => repo.retryTurn(t.tutorMessageId, 'fake', NOW), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'failed' });
  });

  it('a drop keeps a span anchor that another message or an annotation still uses', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const withPassage = (r: ConversationsRepository, over: Partial<BeginTurnInput> = {}) =>
      begin(r, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(s, { quote: 'q' })] }, ...over });
    const a = withPassage(repo);
    const b = withPassage(repo);
    const anchorOf = (m: string) => db.prepare('SELECT anchor_id FROM message_sources WHERE message_id = ?').pluck().get(m) as string;
    db.prepare('UPDATE message_sources SET anchor_id = ? WHERE message_id = ?').run(anchorOf(a.userMessageId), b.userMessageId);
    db.prepare('DELETE FROM anchors WHERE id NOT IN (SELECT anchor_id FROM message_sources WHERE anchor_id IS NOT NULL) AND precision = \'span\'').run();
    const shared = anchorOf(a.userMessageId);
    repo.dropBeforeAnswer(a.userMessageId, a.tutorMessageId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE id = '${shared}'`)).toBe(1);
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`).run(newId(), s.itemId, shared, newId(), NOW, NOW);
    repo.dropBeforeAnswer(b.userMessageId, b.tutorMessageId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE id = '${shared}'`)).toBe(1);
  });

  it('finishing a row that is not streaming, and a malformed begin, are refused', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    expectLearnError(() => failed(repo, s, t.tutorMessageId), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'complete', text: 'A' });
    expectLearnError(() => begin(repo, s, { user: { kind: 'question', text: '', sent: SENT, passages: [] } }), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM conversations')).toBe(1);
  });

  it('finishing with a stop reason or error code outside the closed sets is refused, the row unchanged', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, stopReason: 'paused' as never }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, errorCode: 'NOPE' as never }, NOW), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'streaming', text: '' });
    expectLearnError(() => repo.addToolRead(t.tutorMessageId, tool({ outcome: 'weird' as never }), NOW), 'VALIDATION_FAILED');
  });

  it('a purge of deleted sessions sweeps the passage anchors only they used', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const carry = (quad: number) => begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 },
      passages: [textP(s, { anchor: { ...spanAnchor(s.revisionId), quads: [[quad, 0, 1, 0, 0, 1, 1, 1]] }, quote: 'q' })] } });
    const gone = carry(0); const kept = carry(2); const annotated = carry(3);
    const anchorOf = (m: string) => db.prepare('SELECT anchor_id FROM message_sources WHERE message_id = ?').pluck().get(m) as string;
    const [goneA, keptA, annA] = [gone, kept, annotated].map((x) => anchorOf(x.userMessageId)) as [string, string, string];
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`).run(newId(), s.itemId, annA, newId(), NOW, NOW);
    repo.remove(gone.conversationId, '2026-11-10T08:00:00.000Z');
    repo.remove(annotated.conversationId, '2026-11-10T08:00:00.000Z');
    repo.repairAtStartup(at(45), '2026-11-10T10:00:00.000Z');
    const has = (id: string) => count(db, `SELECT COUNT(*) FROM anchors WHERE id = '${id}'`);
    expect([has(goneA), has(keptA), has(annA)]).toEqual([0, 1, 1]);
  });

  it('records tool reads in order; the chip knows whether a selection came with the question; a half range is refused', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const plain = begin(repo, s);
    const chips = [tool(), tool({ outcome: 'duplicate', duplicatePages: 2 }), tool({ tool: 'get_outline', pageFrom: null, pageTo: null })].map((r) => repo.addToolRead(plain.tutorMessageId, r, NOW));
    expect(repo.toolReads(plain.tutorMessageId).map((r) => [r.seq, r.tool, r.outcome])).toEqual([[0, 'read_pdf_pages', 'ok'], [1, 'read_pdf_pages', 'duplicate'], [2, 'get_outline', 'ok']]);
    expect(chips.map((c) => c.withSelection)).toEqual([false, false, false]);
    expect(chips[0]).toEqual({ tool: 'read_pdf_pages', outcome: 'ok', pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, withSelection: false, errorCode: null, key: null, query: null, places: null });
    const picked = begin(repo, s, { conversationId: plain.conversationId, user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(s, { quote: 'q' })] } });
    expect(repo.addToolRead(picked.tutorMessageId, tool(), NOW).withSelection).toBe(true);
    expect(repo.thread(plain.conversationId).messages[3]!.tools).toHaveLength(1);
    expectLearnError(() => repo.addToolRead(plain.tutorMessageId, tool({ pageTo: null }), NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addToolRead(plain.tutorMessageId, tool({ pageFrom: 5, pageTo: 2 }), NOW), 'VALIDATION_FAILED');
  });

  it('replays the question and answer pairs before a seq, without a failed answer or its question', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const a = begin(repo, s, { user: { kind: 'question', text: 'Q1', sent: SENT, passages: [] } });
    repo.finishTurn(a.tutorMessageId, { ...FINISH, text: 'A1' }, NOW);
    const b = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'question', text: 'Q2', sent: SENT, passages: [] } });
    failed(repo, s, b.tutorMessageId, 'AGENT_EXITED', 'partial');
    const c = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'reground', text: 'G3', sent: SENT, passages: [] } });
    repo.finishTurn(c.tutorMessageId, { ...FINISH, status: 'stopped', stopReason: 'cancelled', text: 'A3' }, NOW);
    const d = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'question', text: 'Q4', sent: SENT, passages: [] } });
    expect(repo.replayTurns(a.conversationId, repo.message(d.userMessageId)!.seq)).toEqual([{ question: 'Q1', answer: 'A1', passages: [] }, { question: 'G3', answer: 'A3', passages: [] }]);
    expect(repo.replayTurns(a.conversationId, 2)).toEqual([{ question: 'Q1', answer: 'A1', passages: [] }]);
  });

  it('renames, goes back to the first line, deletes with undo, and follows its item into the trash', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    expectLearnError(() => repo.rename(t.conversationId, '  '), 'VALIDATION_FAILED');
    expect(repo.rename(t.conversationId, '  내 이름 ')).toMatchObject({ title: '내 이름', renamed: true, updatedAt: NOW });
    expect(repo.rename(t.conversationId, null)).toMatchObject({ title: '어텐션이 뭐야?', renamed: false, updatedAt: NOW });
    repo.remove(t.conversationId, NOW);
    expect(repo.list(s.itemId)).toEqual([]);
    expectLearnError(() => repo.thread(t.conversationId), 'NOT_FOUND');
    repo.restore(t.conversationId);
    expect(repo.list(s.itemId).map((x) => x.id)).toEqual([t.conversationId]);
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, s.itemId);
    expect(repo.list(s.itemId)).toEqual([]);
    expect(repo.recent().groups).toEqual([]);
    expectLearnError(() => repo.thread(t.conversationId), 'NOT_FOUND');
    expect(repo.conversation(t.conversationId)).toMatchObject({ deleted: false, itemTrashed: true });
    db.prepare('UPDATE items SET deleted_at = NULL WHERE id = ?').run(s.itemId);
    expect(repo.list(s.itemId)).toHaveLength(1);
    expect(repo.recent().groups).toHaveLength(1);
  });

  it('recent() names each item\'s kind, so the sidebar draws its glyph with the first answer', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const audio = seedItem(db, { type: 'audio', title: '녹음' });
    const pdf = seedItem(db, { title: '문서' });
    begin(repo, pdf, { now: at(10) });
    begin(repo, audio, { now: at(20), openedAt: { kind: 'time', ms: 0 } });
    expect(repo.recent().groups.map((g) => [g.item.title, g.item.type])).toEqual([['녹음', 'audio'], ['문서', 'pdf']]);
  });

  it('a rename is no talk: the session keeps its last turn\'s time and its place in the lists', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const older = begin(repo, s, { now: at(10) });
    const newer = begin(repo, s, { now: at(20) });
    expect(repo.list(s.itemId).map((x) => x.id)).toEqual([newer.conversationId, older.conversationId]);
    expect(repo.rename(older.conversationId, '이름')).toMatchObject({ renamed: true, updatedAt: at(10) });
    expect(repo.list(s.itemId).map((x) => [x.id, x.updatedAt])).toEqual([[newer.conversationId, at(20)], [older.conversationId, at(10)]]);
    expect(repo.recent().groups[0]!.sessions.map((x) => x.id)).toEqual([newer.conversationId, older.conversationId]);
    // A turn is talk: it moves the session up.
    begin(repo, s, { conversationId: older.conversationId, now: at(30) });
    expect(repo.list(s.itemId).map((x) => x.id)).toEqual([older.conversationId, newer.conversationId]);
  });

  it('marks a session mixed when its answers came from more than one agent', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    expect(repo.list(s.itemId)[0]!.mixedAgents).toBe(false);
    const u = begin(repo, s, { conversationId: t.conversationId, agent: 'claude' });
    done(repo, s, u.tutorMessageId);
    expect(repo.list(s.itemId)[0]!.mixedAgents).toBe(true);
    repo.setAgentSession(t.conversationId, 'claude', 'sess-1', NOW);
    expect(repo.conversation(t.conversationId)).toMatchObject({ agent: 'claude', agentSessionId: 'sess-1' });
  });

  it('keeps what was sent and the passage a question carried, for a resend', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const anchor = spanAnchor(s.revisionId);
    const t = begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(s, { anchor, quote: '인용문' })] } });
    repo.setSent(t.userMessageId, { selection: 1, replayedTurns: 2, preamble: false });
    const [user] = repo.thread(t.conversationId).messages;
    expect(user).toMatchObject({ sent: { selection: 1, replayedTurns: 2, preamble: false }, passages: [{ ordinal: 0, kind: 'text', pageIndex: 41, label: '42쪽', quote: '인용문' }] });
    expect(user!.passages[0]!.anchorId).toEqual(expect.any(String));
    expect(repo.passagesOf(t.userMessageId)).toEqual([expect.objectContaining({ kind: 'text', anchor, quote: '인용문', label: '42쪽', key: 'A', ordinal: 0 })]);
    expect(repo.passagesOf(begin(repo, s).userMessageId)).toEqual([]);
  });

  it('turns an answer a quit cut off into an interrupted failure, keeping the text, and purges only the sessions deleted before this run', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const withText = begin(repo, s); repo.saveText(withText.tutorMessageId, '받은 글');
    const empty = begin(repo, s);
    const old = begin(repo, s); repo.remove(old.conversationId, '2026-11-10T08:00:00.000Z');
    const recent = begin(repo, s); repo.remove(recent.conversationId, '2026-11-10T10:30:00.000Z');
    const r = repo.repairAtStartup(at(45), '2026-11-10T10:00:00.000Z');
    expect(r).toEqual({ interrupted: 4, purged: [old.conversationId] });
    expect(repo.message(withText.tutorMessageId)).toMatchObject({ status: 'failed', text: '받은 글', errorCode: null });
    expect(db.prepare('SELECT stop_reason, completed_at FROM messages WHERE id = ?').get(empty.tutorMessageId)).toEqual({ stop_reason: 'interrupted', completed_at: at(45) });
    expect(repo.conversation(old.conversationId)).toBeUndefined();
    expect(repo.conversation(recent.conversationId)).toBeDefined();
    expect(count(db, `SELECT COUNT(*) FROM messages WHERE conversation_id = '${old.conversationId}'`)).toBe(0);
  });

  it('a purged item takes its sessions with it, and another item\'s answer keeps its label when the page anchor goes', () => {
    const db = freshDb(); const s = seedItem(db); const other = seedItem(db); const repo = new ConversationsRepository(db);
    const a = begin(repo, s); const b = begin(repo, s);
    // another item's answer cites a page of the purged item's revision (T1b can do this)
    const o = begin(repo, other);
    // finishTurn refuses another item's revision now, so the row is written as T1b's cross-material cite will leave it.
    const foreign = new AnchorsRepository(db).pageAnchor(s.revisionId, 7);
    db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label) VALUES (?, 'cited', 0, ?, 7, '8쪽')`).run(o.tutorMessageId, foreign.id);
    repo.finishTurn(o.tutorMessageId, { ...FINISH }, NOW);
    expect(repo.thread(o.conversationId).messages[1]!.sources[0]!.anchorId).toEqual(expect.any(String));
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, s.itemId);
    const result = purgeTrash(db, { itemIds: [s.itemId], collectionIds: [] });
    expect(result.conversationIds.sort()).toEqual([a.conversationId, b.conversationId].sort());
    expect(count(db, `SELECT COUNT(*) FROM conversations WHERE item_id = '${s.itemId}'`)).toBe(0);
    expect(repo.thread(o.conversationId).messages[1]!.sources[0]).toMatchObject({ pageIndex: 7, atMs: null, startMs: null, frame: false, label: '8쪽', anchorId: null, revisionId: null });
  });

  it('counts the sessions a purge takes, whatever state their item is in, and leaves out deleted sessions', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const x = seedItem(db); const y = seedItem(db); const live = seedItem(db); const empty = seedItem(db);
    begin(repo, x); begin(repo, x);
    begin(repo, y); begin(repo, y); begin(repo, y); repo.remove(begin(repo, y).conversationId, NOW);
    begin(repo, live);
    void empty;
    for (const it of [x, y]) db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, it.itemId);
    expect(repo.purgeCount({ variant: 'items', itemIds: [x.itemId, y.itemId] })).toEqual({ sessions: 5, annotations: 0, cards: 0, items: 2 });
    expect(repo.purgeCount({ variant: 'mixed', itemIds: [y.itemId] })).toEqual({ sessions: 3, annotations: 0, cards: 0, items: 1 });
    expect(repo.purgeCount({ variant: 'empty', itemIds: [] })).toEqual({ sessions: 5, annotations: 0, cards: 0, items: 2 });
    expect(repo.purgeCount({ variant: 'collections', itemIds: [x.itemId] })).toEqual({ sessions: 0, annotations: 0, cards: 0, items: 0 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [live.itemId] })).toEqual({ sessions: 1, annotations: 0, cards: 0, items: 1 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [empty.itemId] })).toEqual({ sessions: 0, annotations: 0, cards: 0, items: 0 });
  });

  it('counts the live annotations and, apart, the live check questions of the target items ("필기 N개" is no check question — M9b P-12); an item with only notes or questions still counts as an item (P-17)', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const x = seedItem(db); const y = seedItem(db); const z = seedItem(db); const live = seedItem(db);
    const T = '2026-12-02T09:00:00.000Z';
    const note = (it: { itemId: string; revisionId: string }, deleted: string | null) => {
      const anchor = newId();
      db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(anchor, it.revisionId);
      db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?, ?)`).run(newId(), it.itemId, anchor, newId(), T, T, deleted);
    };
    const card = (it: { itemId: string; revisionId: string }) => {
      const anchor = newId();
      db.prepare(`INSERT INTO anchors (id, revision_id, kind, locator_json, schema_version) VALUES (?, ?, 'pdf', '{}', 1)`).run(anchor, it.revisionId);
      db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'check', 'q', 'a', ?, ?, ?)`).run(newId(), it.itemId, anchor, newId(), T, T);
    };
    note(x, null); note(x, null); note(x, T); card(x); // 2 live notes and 1 card (the deleted note is left out)
    begin(repo, y); note(y, null); // a session and a note: one item
    card(z); // a question alone: one item
    note(live, null);
    for (const it of [x, y, z]) db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, it.itemId);
    expect(repo.purgeCount({ variant: 'items', itemIds: [x.itemId] })).toEqual({ sessions: 0, annotations: 2, cards: 1, items: 1 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [z.itemId] })).toEqual({ sessions: 0, annotations: 0, cards: 1, items: 1 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [x.itemId, y.itemId, z.itemId] })).toEqual({ sessions: 1, annotations: 3, cards: 2, items: 3 });
    expect(repo.purgeCount({ variant: 'empty', itemIds: [] })).toEqual({ sessions: 1, annotations: 3, cards: 2, items: 3 }); // the live item's note stays out
    expect(repo.purgeCount({ variant: 'collections', itemIds: [x.itemId] })).toEqual({ sessions: 0, annotations: 0, cards: 0, items: 0 });
  });

  it('lists the newest first and groups the recent ones: five items of three sessions', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const items = Array.from({ length: 6 }, () => seedItem(db));
    let n = 0;
    const ids: string[][] = items.map(() => []);
    for (let round = 0; round < 4; round++) {
      items.forEach((it, i) => { ids[i]!.push(begin(repo, it, { now: at(n++) , user: { kind: 'question', text: `q${i}-${round}`, sent: SENT, passages: [] } }).conversationId); });
    }
    expect(repo.list(items[0]!.itemId).map((x) => x.id)).toEqual([...ids[0]!].reverse());
    const groups = repo.recent().groups;
    expect(groups.map((g) => g.item.id)).toEqual([5, 4, 3, 2, 1].map((i) => items[i]!.itemId));
    expect(groups[0]!.sessions.map((x) => x.id)).toEqual([...ids[5]!].reverse().slice(0, 3));
    expect(groups.every((g) => g.sessions.length === 3)).toBe(true);
    expect(groups[0]!.item).toEqual({ id: items[5]!.itemId, title: expect.any(String), type: 'pdf' });
  });
});

const SHA = 'c'.repeat(64);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const frame = (s: { itemId: string; revisionId: string }, atMs = 12_000) =>
  frameP(s, { atMs, image: { width: 1280, height: 720, bytes: new Uint8Array(JPEG), sha256: 'd'.repeat(64) } });
/** read_transcript joins TUTOR_TOOLS with the tool itself (Task 7), so its rows are written as the tool will write them. */
const transcriptRead = (db: Db, messageId: string, seq: number, outcome: string, from: number | null, to: number | null, sha = SHA) =>
  db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, ms_from, ms_to, cue_from, cue_to, track_sha256, material_key)
              VALUES (?, ?, 'read_transcript', ?, NULL, NULL, NULL, 0, 0, NULL, 1, ?, ?, ?, ?, ?, ?, 'A')`)
    .run(messageId, seq, outcome, NOW, from === null ? null : 1000, from === null ? null : 2000, from, to, from === null ? null : sha);
function seedCues(db: Db, itemId: string, spans: Array<[number, number]>, sha = SHA) {
  const asset: AssetRow = { id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null, originalName: 'a.srt',
    mime: 'application/x-subrip', size: 9, availability: 'available', createdAt: nowIso(), checkedAt: nowIso() };
  new SubtitlesRepository(db).attach({ itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: 'ko',
    cues: spans.map(([startMs, endMs], i) => ({ startMs, endMs, text: `큐 ${i}` })), createdAt: nowIso() });
}
const openedAnchors = (db: Db, conversationId: string) =>
  db.prepare(`SELECT a.kind, a.precision, a.locator_json FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND c.role = 'opened_from'`)
    .all(conversationId) as Array<{ kind: string; precision: string; locator_json: string }>;

describe('ConversationsRepository: time records', () => {
  it('writes and reads a transcript read\'s five time fields, and its chip carries the window', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 5000 } });
    const chip = repo.addToolRead(t.tutorMessageId, tool({ pageFrom: null, pageTo: null, msFrom: 1000, msTo: 9000, cueFrom: 2, cueTo: 4, trackSha256: SHA }), NOW);
    expect(chip).toMatchObject({ pageFrom: null, pageTo: null, msFrom: 1000, msTo: 9000 });
    expect(repo.toolReads(t.tutorMessageId)[0]).toMatchObject({ msFrom: 1000, msTo: 9000, cueFrom: 2, cueTo: 4, trackSha256: SHA });
    expect(repo.thread(t.conversationId).messages[1]!.tools[0]).toMatchObject({ msFrom: 1000, msTo: 9000 });
    // Positive control above; a page read leaves the five null.
    repo.addToolRead(t.tutorMessageId, tool(), NOW);
    expect(repo.toolReads(t.tutorMessageId)[1]).toMatchObject({ msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null });
  });

  it('a tool chip carries its read\'s error code, live and as stored: a malformed call is told apart from a recording without subtitles', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const failedRead = (errorCode: string) => tool({ tool: 'read_transcript', outcome: 'failed', revisionId: null, pageFrom: null, pageTo: null, chars: 0, errorCode });
    expect(repo.addToolRead(t.tutorMessageId, failedRead('BAD_ARGS'), NOW)).toMatchObject({ tool: 'read_transcript', outcome: 'failed', errorCode: 'BAD_ARGS' });
    expect(repo.addToolRead(t.tutorMessageId, failedRead('NO_TRANSCRIPT'), NOW)).toMatchObject({ outcome: 'failed', errorCode: 'NO_TRANSCRIPT' });
    expect(repo.addToolRead(t.tutorMessageId, tool({ tool: 'read_transcript', pageFrom: null, pageTo: null, msFrom: 0, msTo: 9000, cueFrom: 0, cueTo: 2, trackSha256: SHA }), NOW).errorCode).toBeNull();
    expect(repo.thread(t.conversationId).messages[1]!.tools.map((c) => c.errorCode)).toEqual(['BAD_ARGS', 'NO_TRANSCRIPT', null]);
  });

  it('refuses the five wrong shapes of a time read', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 5000 } });
    const ok = tool({ pageFrom: null, pageTo: null, msFrom: 1000, msTo: 9000, cueFrom: 2, cueTo: 4, trackSha256: SHA });
    expect(() => repo.addToolRead(t.tutorMessageId, ok, NOW)).not.toThrow();
    const bad: Array<Partial<ToolReadInput>> = [
      { pageFrom: 1, pageTo: 2 },
      { msTo: null },
      { msTo: 1000 },
      { cueTo: null },
      { trackSha256: null },
      { trackSha256: 'ab' },
      { cueTo: 1 },
      { msFrom: null, msTo: null },
    ];
    for (const over of bad) expectLearnError(() => repo.addToolRead(t.tutorMessageId, { ...ok, ...over }, NOW), 'VALIDATION_FAILED', '세션 요청이 올바르지 않습니다.');
  });

  it('readUnits: the cues of the ok, limited and duplicate reads of this answer, in start order — not a refused read, another answer or a deleted track', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    seedCues(db, s.itemId, [[0, 900], [1000, 1900], [2000, 2900], [3000, 3900], [4000, 4900]]);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    transcriptRead(db, t.tutorMessageId, 0, 'ok', 0, 1);
    transcriptRead(db, t.tutorMessageId, 1, 'duplicate', 3, 3);
    transcriptRead(db, t.tutorMessageId, 2, 'refused', null, null);
    transcriptRead(db, t.tutorMessageId, 3, 'failed', 4, 4);
    expect((repo.readUnits(t.tutorMessageId).cues.get('A') ?? [])).toEqual([{ startMs: 0, endMs: 900 }, { startMs: 1000, endMs: 1900 }, { startMs: 3000, endMs: 3900 }]);
    const other = begin(repo, s, { conversationId: t.conversationId });
    expect((repo.readUnits(other.tutorMessageId).cues.get('A') ?? [])).toEqual([]);
    db.prepare('DELETE FROM cue_texts WHERE sha256 = ?').run(SHA);
    expect((repo.readUnits(t.tutorMessageId).cues.get('A') ?? [])).toEqual([]);
  });


  it('opens a session at a time: the anchor is the item\'s own media kind, one instant', () => {
    const db = freshDb(); const a = seedItem(db, { type: 'audio' }); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, a, { openedAt: { kind: 'time', ms: 18_000 } });
    const [row] = openedAnchors(db, t.conversationId);
    expect(row).toMatchObject({ kind: 'audio', precision: 'span' });
    expect(JSON.parse(row!.locator_json)).toEqual({ kind: 'audio', revisionId: a.revisionId, startMs: 18_000, endMs: 18_000 });
    expect(openedAnchors(db, begin(repo, v, { openedAt: { kind: 'time', ms: 3000 } }).conversationId)[0]).toMatchObject({ kind: 'video' });
  });

  it('refuses a time opening of a PDF and a page opening of a recording, writing nothing', () => {
    const db = freshDb(); const pdf = seedItem(db); const a = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    expectLearnError(() => begin(repo, pdf, { openedAt: { kind: 'time', ms: 1000 } }), 'VALIDATION_FAILED');
    expectLearnError(() => begin(repo, a, { openedAt: { kind: 'page', pageIndex: 0 } }), 'VALIDATION_FAILED');
    for (const table of ['conversations', 'messages', 'anchors']) expect(count(db, `SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    // Positive control: the right kinds write.
    begin(repo, pdf); begin(repo, a, { openedAt: { kind: 'time', ms: 1000 } });
    expect(count(db, 'SELECT COUNT(*) FROM conversations')).toBe(2);
  });

  it('any passage is an attached one: a question that carried a frame says withSelection, live and as stored, like one that carried a span; one that carried none does not', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const pdf = seedItem(db); const video = seedItem(db, { type: 'video' });
    const read = () => tool({ tool: 'get_context', pageFrom: null, pageTo: null });
    const span = begin(repo, pdf, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(pdf, { quote: 'q' })] } });
    expect(repo.addToolRead(span.tutorMessageId, read(), NOW).withSelection).toBe(true);
    expect(repo.thread(span.conversationId).messages[1]!.tools.map((c) => c.withSelection)).toEqual([true]);
    const framed = begin(repo, video, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, passages: [frame(video)] } });
    expect(repo.addToolRead(framed.tutorMessageId, read(), NOW).withSelection).toBe(true);
    expect(repo.thread(framed.conversationId).messages[1]!.tools.map((c) => c.withSelection)).toEqual([true]);
    const bare = begin(repo, video, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '그냥 질문', sent: SENT, passages: [] } });
    expect(repo.addToolRead(bare.tutorMessageId, read(), NOW).withSelection).toBe(false);
    expect(repo.thread(bare.conversationId).messages[1]!.tools.map((c) => c.withSelection)).toEqual([false]);
  });
  it('reads the T1b shapes with the home alone: key A, no paragraph, one material, a passage for the attached source', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const pdf = seedItem(db); const video = seedItem(db, { type: 'video' });
    const span = begin(repo, pdf, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, passages: [textP(pdf, { quote: 'q' })] } });
    const t = repo.thread(span.conversationId);
    expect(t.session).toMatchObject({ materials: 1, materialTitles: [t.item.title] });
    expect(t.materials).toEqual([{ key: 'A', itemId: pdf.itemId, title: t.item.title, type: 'pdf', revisionId: pdf.revisionId, state: 'active', home: true, addedAt: t.session.createdAt }]);
    expect(t.messages[0]!.passages).toEqual([expect.objectContaining({ ordinal: 0, kind: 'text', key: 'A', label: '42쪽', quote: 'q', question: null, atMs: null, image: null })]);
    expect(t.messages[1]!.passages).toEqual([]);
    const framed = begin(repo, video, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, passages: [frame(video)] } });
    expect(repo.thread(framed.conversationId).messages[0]!.passages).toEqual([expect.objectContaining({ kind: 'frame', atMs: 12_000, key: 'A', startMs: 12_000 })]);
  });
  it('attaches a frame: a video anchor with the decoded size, a source at its time and the image row, read back by passagesOf and messageImage', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, passages: [frame(s)] } });
    const anchor = db.prepare(`SELECT a.kind, a.locator_json FROM message_sources s JOIN anchors a ON a.id = s.anchor_id WHERE s.message_id = ? AND s.role = 'attached'`).get(t.userMessageId) as { kind: string; locator_json: string };
    expect(anchor.kind).toBe('video');
    expect(JSON.parse(anchor.locator_json)).toEqual({ kind: 'video', revisionId: s.revisionId, startMs: 12_000, endMs: 12_000, frame: { atMs: 12_000, width: 1920, height: 1080 } });
    expect(db.prepare('SELECT at_ms, page_index, quote_snapshot, label FROM message_sources WHERE message_id = ?').get(t.userMessageId)).toEqual({ at_ms: 12_000, page_index: null, quote_snapshot: null, label: '0:12' });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
    const stored = { mime: 'image/jpeg', width: 1280, height: 720, bytes: JPEG, sha256: 'd'.repeat(64) };
    expect(repo.messageImage(t.userMessageId, 0)).toEqual(stored);
    expect(repo.passagesOf(t.userMessageId)).toEqual([expect.objectContaining({ kind: 'frame', atMs: 12_000, label: '0:12', decoded: { width: 1920, height: 1080 }, image: stored })]);
    expect(repo.messageImage(t.tutorMessageId, 0)).toBeNull();
    expect(repo.thread(t.conversationId).messages[0]!.passages).toMatchObject([{ kind: 'frame', pageIndex: null, atMs: 12_000, startMs: 12_000, label: '0:12', quote: null, image: { width: 1280, height: 720 } }]);
  });

  it('visibleMessageImage: the image of a message of a live session of a live item; none of a deleted session, an item in the trash or a message without one', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, passages: [frame(s)] } });
    expect(repo.visibleMessageImage(t.userMessageId, 0)).toEqual(repo.messageImage(t.userMessageId, 0));
    expect(repo.visibleMessageImage(t.userMessageId, 0)).not.toBeNull();
    expect(repo.visibleMessageImage(t.tutorMessageId, 0)).toBeNull();
    repo.remove(t.conversationId, NOW);
    expect(repo.visibleMessageImage(t.userMessageId, 0)).toBeNull();
    repo.restore(t.conversationId);
    expect(repo.visibleMessageImage(t.userMessageId, 0)).not.toBeNull();
    new LibraryRepository(db).trash([s.itemId]);
    expect(repo.visibleMessageImage(t.userMessageId, 0)).toBeNull();
  });

  it('passagesOf of a span is as it was, and a frame whose image is gone is left out', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const p = seedItem(db);
    const span = begin(repo, p, { user: { kind: 'question', text: 'q', sent: SENT, passages: [textP(p, { quote: 'q' })] } });
    expect(repo.passagesOf(span.userMessageId)).toEqual([expect.objectContaining({ kind: 'text', anchor: spanAnchor(p.revisionId), quote: 'q', label: '42쪽' })]);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(s)] } });
    expect(repo.passagesOf(t.userMessageId)).toHaveLength(1);
    db.prepare('DELETE FROM message_images').run();
    expect(repo.passagesOf(t.userMessageId)).toEqual([]);
  });

  it('refuses a frame on audio, a frame past the image limits and a wrong image sha, writing nothing', () => {
    const db = freshDb(); const a = seedItem(db, { type: 'audio' }); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const attach = (frames: unknown[]) => ({ openedAt: { kind: 'time' as const, ms: 1 }, user: { kind: 'question' as const, text: 'q', sent: SENT, passages: frames as never } });
    expectLearnError(() => begin(repo, a, attach([frame(a)])), 'VALIDATION_FAILED');
    const f = frame(v);
    for (const bad of [{ ...f, image: { ...f.image, width: 1281 } }, { ...f, image: { ...f.image, bytes: new Uint8Array(0) } },
      { ...f, image: { ...f.image, bytes: new Uint8Array(1_048_577) } }, { ...f, image: { ...f.image, sha256: 'D'.repeat(64) } }]) {
      expectLearnError(() => begin(repo, v, attach([bad])), 'VALIDATION_FAILED');
    }
    for (const table of ['conversations', 'messages', 'message_sources', 'message_images']) expect(count(db, `SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    // Positive control: the same frame on a video is taken.
    begin(repo, v, attach([f]));
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
  });

  it('a time source of the finished answer sits on the cue\'s anchor, comes back from the thread, and a second answer on the same cue shares the anchor', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const cited = tm(s, 'audio', 1_100_000, 1_100_400, 1_104_000, '18:20');
    const chips = repo.finishTurn(t.tutorMessageId, { ...FINISH, verified: [cited] }, NOW);
    expect(chips).toEqual([{ pageIndex: null, atMs: 1_100_000, startMs: 1_100_400, frame: false, label: '18:20', anchorId: expect.any(String), revisionId: s.revisionId, quote: null, key: 'A', para: null, paragraph: null }]);
    expect(repo.thread(t.conversationId).messages[1]!.sources).toEqual(chips);
    const again = begin(repo, s, { conversationId: t.conversationId });
    const second = repo.finishTurn(again.tutorMessageId, { ...FINISH, verified: [cited] }, NOW);
    expect(second[0]!.anchorId).toBe(chips[0]!.anchorId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'audio' AND json_extract(locator_json, '$.startMs') = 1100400`)).toBe(1);
  });

  it('a resend takes the failed answer\'s time anchors with it, and keeps the one an earlier answer still cites and the session\'s opening', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const cite = (atMs: number, startMs: number, endMs: number, label: string) => tm(s, 'audio', atMs, startMs, endMs, label);
    const first = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    repo.finishTurn(first.tutorMessageId, { ...FINISH, verified: [cite(1_000, 1_000, 1_900, '0:01')] }, NOW);
    const second = begin(repo, s, { conversationId: first.conversationId });
    // Failed during its answer: the cites it had verified are stored with it (the partial answer shows them).
    repo.finishTurn(second.tutorMessageId, { status: 'failed', text: '부분 [[t0:01]] [[t0:05]]', stopReason: null, errorCode: 'AGENT_EXITED',
      verified: [cite(1_000, 1_000, 1_900, '0:01'), cite(5_000, 5_000, 5_900, '0:05')] }, NOW);
    const spans = () => db.prepare(`SELECT json_extract(locator_json, '$.startMs') FROM anchors WHERE kind = 'audio' AND precision = 'span' ORDER BY 1`).pluck().all();
    // Positive control: the failed answer's own anchor is there before the resend.
    expect(spans()).toEqual([0, 1_000, 5_000]);
    const r = repo.retryTurn(second.tutorMessageId, 'fake', NOW);
    expect(spans()).toEqual([0, 1_000]);
    expect(repo.thread(first.conversationId).messages[1]!.sources).toMatchObject([{ atMs: 1_000 }]);
    expect(repo.message(r.tutorMessageId)).toMatchObject({ status: 'streaming' });
  });

  it('refuses a second cite of one second, a time cite of a PDF and a cite of another media, taking the right one', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const cite = tm(s, 'audio', 5000, 4500, 6000, '0:05');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, verified: [cite, cite] }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, verified: [{ ...cite, media: 'video' }] }, NOW), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'streaming' });
    expect(repo.finishTurn(t.tutorMessageId, { ...FINISH, verified: [cite] }, NOW)).toHaveLength(1);
  });

  it('dropping a question that carried a frame leaves no image and no frame anchor', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(s)] } });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
    expect(repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId)).toEqual({ conversationDeleted: true });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(0);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE json_extract(locator_json, '$.frame') IS NOT NULL`)).toBe(0);
  });

  it('dropping a new time session takes its opening anchor, and another session opened at the same time keeps it', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const open = { kind: 'time' as const, ms: 7000 };
    const first = begin(repo, s, { openedAt: open });
    const second = begin(repo, s, { openedAt: open });
    expect(repo.dropBeforeAnswer(second.userMessageId, second.tutorMessageId)).toEqual({ conversationDeleted: true });
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'audio'`)).toBe(1);
    expect(openedAnchors(db, first.conversationId)).toHaveLength(1);
    expect(repo.dropBeforeAnswer(first.userMessageId, first.tutorMessageId)).toEqual({ conversationDeleted: true });
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'audio'`)).toBe(0);
  });

  it('the image goes with its message when the item is deleted for good and when a deleted session is purged at the next start', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const gone = seedItem(db, { type: 'video' });
    const a = begin(repo, gone, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(gone)] } });
    const kept = seedItem(db, { type: 'video' });
    const b = begin(repo, kept, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(kept)] } });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(2);
    repo.remove(b.conversationId, '2026-11-10T09:00:00.000Z');
    repo.repairAtStartup(NOW, '2026-11-11T00:00:00.000Z');
    expect(repo.messageImage(b.userMessageId, 0)).toBeNull();
    expect(repo.messageImage(a.userMessageId, 0)).not.toBeNull();
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, gone.itemId);
    purgeTrash(db, { itemIds: [gone.itemId], collectionIds: [] });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(0);
  });

  it('a later turn refuses a time source of a PDF conversation and a page source of a recording, and takes the matching kind', () => {
    const db = freshDb(); const pdf = seedItem(db); const a = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const page = (s: Seeded) => pg(s, 1, '2쪽');
    const first = begin(repo, pdf); done(repo, pdf, first.tutorMessageId);
    const later = begin(repo, pdf, { conversationId: first.conversationId });
    for (const media of ['video', 'audio'] as const) {
      expectLearnError(() => repo.finishTurn(later.tutorMessageId, { ...FINISH, verified: [tm(pdf, media, 5000, 4500, 6000, '0:05')] }, NOW), 'VALIDATION_FAILED');
    }
    expect(repo.message(later.tutorMessageId)).toMatchObject({ status: 'streaming' });
    expect(repo.finishTurn(later.tutorMessageId, { ...FINISH, verified: [page(pdf)] }, NOW)).toHaveLength(1);
    const rec = begin(repo, a, { openedAt: { kind: 'time', ms: 0 } });
    expectLearnError(() => repo.finishTurn(rec.tutorMessageId, { ...FINISH, verified: [page(a)] }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(rec.tutorMessageId, { ...FINISH, verified: [tm(a, 'video', 5000, 4500, 6000, '0:05')] }, NOW), 'VALIDATION_FAILED');
    expect(repo.finishTurn(rec.tutorMessageId, { ...FINISH, verified: [tm(a, 'audio', 5000, 4500, 6000, '0:05')] }, NOW)).toHaveLength(1);
  });

  it('finishing and beginning on another item\'s revision are refused, the item\'s own revision taken', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const other = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    const cite = tm(v, 'video', 5000, 4500, 6000, '0:05');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, verified: [{ ...cite, revisionId: other.revisionId }] }, NOW), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM anchors WHERE revision_id = ' + `'${other.revisionId}'`)).toBe(0);
    const f = begin(repo, v, { conversationId: t.conversationId });
    expectLearnError(() => repo.beginTurn({ conversationId: t.conversationId, itemId: v.itemId, revisionId: other.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 },
      user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(v)] }, now: NOW }), 'VALIDATION_FAILED');
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE revision_id = '${other.revisionId}'`)).toBe(0);
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(0);
    // Positive control: the item's own revision takes the same frame and cite.
    begin(repo, v, { conversationId: t.conversationId, user: { kind: 'question', text: 'q', sent: SENT, passages: [frame(v)] } });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
    expect(repo.finishTurn(f.tutorMessageId, { ...FINISH, verified: [cite] }, NOW)).toHaveLength(1);
  });

  it('refuses a cue range longer than a track can hold', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const read = (cueTo: number) => tool({ pageFrom: null, pageTo: null, msFrom: 1000, msTo: 9000, cueFrom: 0, cueTo, trackSha256: SHA });
    expectLearnError(() => repo.addToolRead(t.tutorMessageId, read(20_000), NOW), 'VALIDATION_FAILED');
    expect(() => repo.addToolRead(t.tutorMessageId, read(19_999), NOW)).not.toThrow();
  });
});

// ---- T1b: sessions of several materials -------------------------------------------------------------------------------
const pic = (n = 1) => ({ width: 1280, height: 720, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 0xff, 0xd9]), sha256: String(n % 10).repeat(64) });
const regionAnchor = (revisionId: string, pageIndex = 2): PdfRegionAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' });
type Seeded = { itemId: string; revisionId: string };
const textP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'text' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, anchor: spanAnchor(s.revisionId), quote: '인용', label: '42쪽', question: null, ...over });
const cuesP = (s: Seeded, media: 'video' | 'audio', over: Record<string, unknown> = {}) =>
  ({ kind: 'cues' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, media, startMs: 1000, endMs: 4000, quote: '문장 하나\n문장 둘', label: '0:01–0:04', question: null, ...over });
const regionP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'region' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, anchor: regionAnchor(s.revisionId), quote: '영역 글', label: '3쪽 영역', question: null, image: pic(2), ...over });
const frameP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'frame' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, atMs: 12_000, decoded: { width: 1920, height: 1080 }, label: '0:12', question: null, image: pic(3), ...over });
/** The turn of the new shape: no passage, no pending material, unless told. */
function go(repo: ConversationsRepository, s: Seeded, over: Record<string, unknown> = {}, user: Record<string, unknown> = {}) {
  return repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 }, materials: [],
    user: { kind: 'question', text: '질문', sent: SENT, passages: [], ...user }, now: NOW, ...over } as BeginTurnInput);
}
const pending = (...items: Seeded[]) => items.map((i, n) => ({ itemId: i.itemId, title: `자료 ${n}` }));
const keysOf = (repo: ConversationsRepository, id: string) => repo.materials(id).map((m) => m.key);

describe('ConversationsRepository: session materials', () => {
  it('a new session holds its home as A and the pending ones as B, C in order; addMaterial gives D', () => {
    const db = freshDb(); const [a, b, c, d] = [seedItem(db), seedItem(db), seedItem(db, { type: 'video' }), seedItem(db, { type: 'audio' })] as [Seeded, Seeded, Seeded, Seeded];
    const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b, c) });
    expect(repo.materials(t.conversationId).map((m) => [m.key, m.itemId, m.type, m.state, m.home])).toEqual([
      ['A', a.itemId, 'pdf', 'active', true], ['B', b.itemId, 'pdf', 'active', false], ['C', c.itemId, 'video', 'active', false]]);
    expect(repo.materials(t.conversationId)[1]).toMatchObject({ revisionId: b.revisionId, title: expect.any(String) });
    expect(repo.addMaterial(t.conversationId, d.itemId, at(5))).toMatchObject({ key: 'D', itemId: d.itemId, type: 'audio', state: 'active' });
    expect(keysOf(repo, t.conversationId)).toEqual(['A', 'B', 'C', 'D']);
    expect(db.prepare(`SELECT title_snapshot FROM conversation_materials WHERE conversation_id = ? AND key = 'D'`).pluck().get(t.conversationId)).toBe(db.prepare('SELECT title FROM items WHERE id = ?').pluck().get(d.itemId));
  });

  it('a removed material comes back under its own key; a removed key is never given to another material', () => {
    const db = freshDb(); const [a, b, c, d] = [seedItem(db), seedItem(db), seedItem(db), seedItem(db)] as [Seeded, Seeded, Seeded, Seeded];
    const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b, c) });
    repo.removeMaterial(t.conversationId, 'B', at(4));
    expect(repo.materials(t.conversationId).find((m) => m.key === 'B')).toMatchObject({ state: 'removed' });
    expect(repo.addMaterial(t.conversationId, d.itemId, at(5)).key).toBe('D');
    expect(repo.addMaterial(t.conversationId, b.itemId, at(6))).toMatchObject({ key: 'B', state: 'active' });
    expect(db.prepare(`SELECT removed_at FROM conversation_materials WHERE conversation_id = ? AND key = 'B'`).pluck().get(t.conversationId)).toBeNull();
    expect(keysOf(repo, t.conversationId)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('refuses a session with all 26 keys used, a second copy of one revision, a sixth material, the home\'s removal, an image and a trashed item', () => {
    const db = freshDb(); const a = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a);
    const insert = db.prepare(`INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at, removed_at) VALUES (?, ?, NULL, 't', ?, ?)`);
    for (const k of 'BCDEFGHIJKLMNOPQRSTUVWXYZ') insert.run(t.conversationId, k, NOW, NOW);
    const next = seedItem(db);
    expectLearnError(() => repo.addMaterial(t.conversationId, next.itemId, NOW), 'VALIDATION_FAILED', '이 세션에는 자료를 더 더할 수 없습니다.');

    const s = go(repo, seedItem(db));
    const other = seedItem(db);
    const twin = seedItem(db, { reuseAsset: other.asset });
    expect(repo.addMaterial(s.conversationId, other.itemId, NOW).key).toBe('B');
    expectLearnError(() => repo.addMaterial(s.conversationId, twin.itemId, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addMaterial(s.conversationId, other.itemId, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addMaterial(s.conversationId, seedItem(db, { type: 'image' }).itemId, NOW), 'VALIDATION_FAILED');
    const trashed = seedItem(db);
    new LibraryRepository(db).trash([trashed.itemId]);
    expectLearnError(() => repo.addMaterial(s.conversationId, trashed.itemId, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.removeMaterial(s.conversationId, 'A', NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.removeMaterial(s.conversationId, 'Q', NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.removeMaterial(s.conversationId, 'C', NOW), 'VALIDATION_FAILED');
    for (let n = 0; n < 3; n += 1) repo.addMaterial(s.conversationId, seedItem(db).itemId, NOW);
    expect(keysOf(repo, s.conversationId)).toHaveLength(5);
    expectLearnError(() => repo.addMaterial(s.conversationId, seedItem(db).itemId, NOW), 'VALIDATION_FAILED');
    // Positive control: the same call takes what is allowed while the session lives.
    expect(repo.removeMaterial(s.conversationId, 'B', NOW)).toBeUndefined();
    expect(repo.materials(s.conversationId).find((m) => m.key === 'C')!.state).toBe('active');
    repo.remove(s.conversationId, NOW);
    expectLearnError(() => repo.addMaterial(s.conversationId, seedItem(db).itemId, NOW), 'VALIDATION_FAILED');
    // A deleted session refuses taking one out as it refuses adding one, and writes nothing.
    expectLearnError(() => repo.removeMaterial(s.conversationId, 'C', NOW), 'VALIDATION_FAILED');
    expect(repo.materials(s.conversationId).find((m) => m.key === 'C')!.state).toBe('active');
  });

  it('the five counts active and trashed materials; a purged or removed one is free (one rule with the picker)', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db); const lib = new LibraryRepository(db);
    const [a, b, d, e] = [seedItem(db), seedItem(db), seedItem(db), seedItem(db)] as [Seeded, Seeded, Seeded, Seeded]; const c = seedItem(db);
    const t = go(repo, a, { materials: pending(b, c, d, e) });
    const f = seedItem(db); const g = seedItem(db);
    lib.trash([e.itemId]);
    // E trashed: it can come back, so the session is still full.
    expectLearnError(() => repo.addMaterial(t.conversationId, f.itemId, NOW), 'VALIDATION_FAILED', '이 세션에는 자료를 더 더할 수 없습니다.');
    // A restore never makes a sixth active material.
    lib.restore([e.itemId]);
    expect(repo.materials(t.conversationId).filter((m) => m.state === 'active')).toHaveLength(5);
    lib.trash([e.itemId]);
    // E purged: it can never come back, so its slot is free and the add succeeds.
    purgeTrash(db, { itemIds: [e.itemId], collectionIds: [] });
    expect(repo.materials(t.conversationId).find((m) => m.key === 'E')!.state).toBe('purged');
    expect(repo.addMaterial(t.conversationId, f.itemId, NOW)).toMatchObject({ key: 'F', state: 'active' });
    expectLearnError(() => repo.addMaterial(t.conversationId, g.itemId, NOW), 'VALIDATION_FAILED', '이 세션에는 자료를 더 더할 수 없습니다.');
    // A removed one is free too, and the twin of a trashed material is still refused (it could come back beside it).
    repo.removeMaterial(t.conversationId, 'B', NOW);
    lib.trash([c.itemId]);
    const twin = seedItem(db, { reuseAsset: c.asset });
    expectLearnError(() => repo.addMaterial(t.conversationId, twin.itemId, NOW), 'VALIDATION_FAILED');
    expect(repo.addMaterial(t.conversationId, g.itemId, NOW).key).toBe('G');
  });

  it('refuses pending materials that are not documents or recordings, trashed, or of the same revision, writing nothing', () => {
    const db = freshDb(); const a = seedItem(db); const repo = new ConversationsRepository(db);
    const rows = () => ['conversations', 'conversation_materials', 'messages', 'anchors'].map((t) => count(db, `SELECT COUNT(*) FROM ${t}`));
    const twin = seedItem(db, { reuseAsset: a.asset });
    const b = seedItem(db); const bTwin = seedItem(db, { reuseAsset: b.asset });
    const img = seedItem(db, { type: 'image' });
    const trashed = seedItem(db); new LibraryRepository(db).trash([trashed.itemId]);
    for (const bad of [[img], [trashed], [twin], [b, bTwin], [a]]) expectLearnError(() => go(repo, a, { materials: pending(...bad) }), 'VALIDATION_FAILED');
    expect(rows()).toEqual([0, 0, 0, 0]);
    expectLearnError(() => go(repo, a, { materials: pending(...Array.from({ length: 5 }, () => seedItem(db))) }), 'VALIDATION_FAILED');
    const t = go(repo, a, { materials: pending(b) });
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId, materials: pending(seedItem(db)) }), 'VALIDATION_FAILED');
    expect(keysOf(repo, t.conversationId)).toEqual(['A', 'B']);
  });

  it('a session is asked from its active materials only: a removed, a trashed and a stranger item are refused', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const stranger = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    expect(go(repo, b, { conversationId: t.conversationId })).toMatchObject({ conversationId: t.conversationId, created: false });
    expectLearnError(() => go(repo, stranger, { conversationId: t.conversationId }), 'VALIDATION_FAILED');
    repo.removeMaterial(t.conversationId, 'B', NOW);
    expectLearnError(() => go(repo, b, { conversationId: t.conversationId }), 'VALIDATION_FAILED');
    repo.addMaterial(t.conversationId, b.itemId, NOW);
    new LibraryRepository(db).trash([b.itemId]);
    expectLearnError(() => go(repo, b, { conversationId: t.conversationId }), 'VALIDATION_FAILED');
    expect(go(repo, a, { conversationId: t.conversationId }).created).toBe(false);
  });

  it('reads the four states of a material: active, removed, trashed (the item in the trash) and purged (title from the copy)', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db, { title: '둘째' }); const c = seedItem(db, { title: '셋째' }); const d = seedItem(db, { title: '넷째' });
    const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b, c, d) });
    repo.removeMaterial(t.conversationId, 'B', NOW);
    new LibraryRepository(db).trash([c.itemId]);
    new LibraryRepository(db).trash([d.itemId]);
    purgeTrash(db, { itemIds: [d.itemId], collectionIds: [] });
    const ms = repo.materials(t.conversationId);
    expect(ms.map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'removed'], ['C', 'trashed'], ['D', 'purged']]);
    expect(ms[3]).toMatchObject({ itemId: null, title: '넷째', type: null, revisionId: null });
    expect(ms[2]).toMatchObject({ itemId: c.itemId, title: '셋째', revisionId: c.revisionId });
    expect(repo.thread(t.conversationId).materials).toEqual(ms);
    expect(repo.thread(t.conversationId).session).toMatchObject({ materials: 1, materialTitles: expect.any(Array) });
  });

  it('the list rows name their active materials in key order; the home alone for a single-material session', () => {
    const db = freshDb(); const a = seedItem(db, { title: '가' }); const b = seedItem(db, { title: '나' }); const c = seedItem(db, { title: '다' }); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b, c) });
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 3, materialTitles: ['가', '나', '다'] });
    repo.removeMaterial(t.conversationId, 'B', NOW);
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 2, materialTitles: ['가', '다'] });
    expect(repo.list(seedItem(db).itemId)).toEqual([]);
    expect(repo.thread(go(repo, seedItem(db, { title: '홀로' })).conversationId).session).toMatchObject({ materials: 1, materialTitles: ['홀로'] });
  });

  it('a material in the trash or deleted is no active material: the count and the titles leave it out, and a restore brings it back (spec 6.11, 5.5)', () => {
    const db = freshDb(); const a = seedItem(db, { title: '가' }); const b = seedItem(db, { title: '나' }); const c = seedItem(db, { title: '다' }); const repo = new ConversationsRepository(db);
    const lib = new LibraryRepository(db);
    const t = go(repo, a, { materials: pending(b, c) });
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 3, materialTitles: ['가', '나', '다'] });
    lib.trash([c.itemId]);
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 2, materialTitles: ['가', '나'] });
    expect(repo.recent().groups.find((g) => g.item.id === a.itemId)!.sessions[0]).toMatchObject({ materials: 2, materialTitles: ['가', '나'] });
    lib.restore([c.itemId]);
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 3 });
    // Deleted for good: the row stays for its copy of the title, but it is not active.
    lib.trash([c.itemId]);
    purgeTrash(db, { itemIds: [c.itemId], collectionIds: [] });
    expect(repo.list(a.itemId)[0]).toMatchObject({ materials: 2, materialTitles: ['가', '나'] });
    // A and a trashed B: one material is left, so it is a single-material session in every list that shows it.
    const alone = go(repo, a, { materials: pending(b) });
    lib.trash([b.itemId]);
    expect(repo.list(a.itemId).find((x) => x.id === alone.conversationId)).toMatchObject({ materials: 1, materialTitles: ['가'] });
    expect(t.conversationId).not.toBe(alone.conversationId);
  });
});

describe('ConversationsRepository: passages', () => {
  it('stores four kinds in one question: sources by number with their own questions, two images, anchors; cues reuse the interval\'s time anchor', () => {
    const db = freshDb(); const p = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const earlier = go(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    repo.finishTurn(earlier.tutorMessageId, { ...FINISH, verified: [{ kind: 'time', key: 'A', revisionId: v.revisionId, media: 'video', atMs: 1500, startMs: 1000, endMs: 4000, label: '0:01' }] } as never, NOW);
    const timeAnchors = count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'video' AND json_extract(locator_json, '$.startMs') = 1000 AND json_extract(locator_json, '$.endMs') = 4000`);
    expect(timeAnchors).toBe(1);
    const t = go(repo, p, { materials: pending(v) }, { sent: { ...SENT, selection: 4 }, passages: [
      textP(p, { question: '이 식은?' }), cuesP(v, 'video', { key: 'B', question: '이 말은?' }), regionP(p), frameP(v, { key: 'B', question: '이 화면은?' })] });
    const rows = db.prepare(`SELECT ordinal, passage, material_key, question, page_index, at_ms, quote_snapshot, label FROM message_sources WHERE message_id = ? AND role = 'attached' ORDER BY ordinal`).all(t.userMessageId);
    expect(rows).toEqual([
      { ordinal: 0, passage: 'text', material_key: 'A', question: '이 식은?', page_index: 41, at_ms: null, quote_snapshot: '인용', label: '42쪽' },
      { ordinal: 1, passage: 'cues', material_key: 'B', question: '이 말은?', page_index: null, at_ms: 1000, quote_snapshot: '문장 하나\n문장 둘', label: '0:01–0:04' },
      { ordinal: 2, passage: 'region', material_key: 'A', question: null, page_index: 2, at_ms: null, quote_snapshot: '영역 글', label: '3쪽 영역' },
      { ordinal: 3, passage: 'frame', material_key: 'B', question: '이 화면은?', page_index: null, at_ms: 12_000, quote_snapshot: null, label: '0:12' }]);
    expect(db.prepare('SELECT ordinal FROM message_images WHERE message_id = ? ORDER BY ordinal').pluck().all(t.userMessageId)).toEqual([2, 3]);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'video' AND json_extract(locator_json, '$.startMs') = 1000 AND json_extract(locator_json, '$.endMs') = 4000`)).toBe(1);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision = 'span' AND kind = 'pdf'`)).toBe(1);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision = 'region' AND kind = 'pdf'`)).toBe(1);
    expect(repo.messageImage(t.userMessageId, 2)).toMatchObject({ mime: 'image/jpeg', width: 1280, height: 720, sha256: '2'.repeat(64) });
    // The thread gives a region its rectangle (the outline a pressed picture draws) and no other kind one.
    const shown = repo.thread(t.conversationId).messages.find((m) => m.id === t.userMessageId)!.passages;
    expect(shown.map((v) => [v.kind, v.quad ?? null])).toEqual([['text', null], ['cues', null], ['region', [0, 0, 1, 0, 0, 1, 1, 1]], ['frame', null]]);
    expect(repo.messageImage(t.userMessageId, 3)).toMatchObject({ sha256: '3'.repeat(64) });
    expect(repo.messageImage(t.userMessageId, 0)).toBeNull();
    const back = repo.passagesOf(t.userMessageId);
    expect(back.map((x) => [x.ordinal, x.kind, x.key, x.question])).toEqual([[0, 'text', 'A', '이 식은?'], [1, 'cues', 'B', '이 말은?'], [2, 'region', 'A', null], [3, 'frame', 'B', '이 화면은?']]);
    expect(back[0]).toMatchObject({ anchor: spanAnchor(p.revisionId), quote: '인용', revisionId: p.revisionId, anchorId: expect.any(String) });
    expect(back[1]).toMatchObject({ media: 'video', startMs: 1000, endMs: 4000, quote: '문장 하나\n문장 둘' });
    expect(back[2]).toMatchObject({ anchor: regionAnchor(p.revisionId), quote: '영역 글', image: { mime: 'image/jpeg', bytes: Buffer.from(pic(2).bytes), sha256: '2'.repeat(64) } });
    expect(back[3]).toMatchObject({ atMs: 12_000, decoded: { width: 1920, height: 1080 }, image: { bytes: Buffer.from(pic(3).bytes), width: 1280 } });
    const view = repo.thread(t.conversationId).messages[0]!.passages;
    expect(view.map((x) => [x.ordinal, x.kind, x.key, x.question, x.startMs, x.image])).toEqual([
      [0, 'text', 'A', '이 식은?', null, null], [1, 'cues', 'B', '이 말은?', 1000, null], [2, 'region', 'A', null, null, { width: 1280, height: 720 }], [3, 'frame', 'B', '이 화면은?', 12_000, { width: 1280, height: 720 }]]);
    expect(view[2]).toMatchObject({ quote: '영역 글', pageIndex: 2, revisionId: p.revisionId });
  });

  it('a region or frame whose picture is gone is left out of passagesOf, without throwing; a deleted anchor leaves a text out too', () => {
    const db = freshDb(); const p = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = go(repo, p, { materials: pending(v) }, { passages: [textP(p), regionP(p), frameP(v, { key: 'B' })] });
    expect(repo.passagesOf(t.userMessageId)).toHaveLength(3);
    db.prepare('DELETE FROM message_images').run();
    expect(repo.passagesOf(t.userMessageId).map((x) => x.kind)).toEqual(['text']);
    db.prepare(`DELETE FROM anchors WHERE precision = 'span'`).run();
    expect(repo.passagesOf(t.userMessageId)).toEqual([]);
    expect(repo.passagesOf(go(repo, p).userMessageId)).toEqual([]);
  });

  it('reads a frame row with the columns an older version left (key A, no question) the same way', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = go(repo, v, { openedAt: { kind: 'time', ms: 0 } }, { passages: [frameP(v)] });
    db.prepare(`UPDATE message_sources SET question = NULL WHERE message_id = ?`).run(t.userMessageId);
    expect(repo.passagesOf(t.userMessageId)).toMatchObject([{ kind: 'frame', key: 'A', question: null, ordinal: 0 }]);
  });

  it('an empty text with a question on a passage is asked and named by that question; without one it is refused, writing nothing', () => {
    const db = freshDb(); const p = seedItem(db); const repo = new ConversationsRepository(db);
    expectLearnError(() => go(repo, p, {}, { text: '', passages: [textP(p)] }), 'VALIDATION_FAILED');
    expectLearnError(() => go(repo, p, {}, { text: '', passages: [] }), 'VALIDATION_FAILED');
    for (const table of ['conversations', 'messages', 'message_sources', 'anchors', 'conversation_materials']) expect(count(db, `SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    const t = go(repo, p, {}, { text: '', passages: [textP(p), textP(p, { anchor: { ...spanAnchor(p.revisionId), pageIndex: 7 }, question: '둘째 질문' }), textP(p, { question: '셋째 질문' })] });
    expect(repo.thread(t.conversationId).session).toMatchObject({ title: '둘째 질문', renamed: false });
    expect(repo.list(p.itemId)[0]!.title).toBe('둘째 질문');
    // Positive control: a text names the session as before.
    expect(repo.thread(go(repo, p, {}, { text: '글 질문', passages: [textP(p, { question: '다른 질문' })] }).conversationId).session.title).toBe('글 질문');
  });

  it('refuses more than eight passages, more than four pictures, a text over 8,000 characters and a question of two lines', () => {
    const db = freshDb(); const p = seedItem(db); const repo = new ConversationsRepository(db);
    const bad: Array<Record<string, unknown>> = [
      { passages: Array.from({ length: 9 }, () => textP(p)) },
      { passages: Array.from({ length: 5 }, () => regionP(p)) },
      { text: 'ㄱ'.repeat(8001) },
      { passages: [textP(p, { question: '두\n줄' })] },
      { passages: [textP(p, { question: 'x'.repeat(201) })] },
    ];
    for (const user of bad) expectLearnError(() => go(repo, p, {}, user), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM conversations')).toBe(0);
    go(repo, p, {}, { passages: Array.from({ length: 8 }, () => textP(p)) });
    go(repo, p, {}, { text: 'ㄱ'.repeat(8000), passages: Array.from({ length: 4 }, () => regionP(p)) });
    expect(count(db, 'SELECT COUNT(*) FROM conversations')).toBe(2);
  });

  it('a passage names an active key of the session and that material\'s own revision', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    expect(() => go(repo, a, { conversationId: t.conversationId }, { passages: [textP(b, { key: 'B' })] })).not.toThrow();
    repo.removeMaterial(t.conversationId, 'B', NOW);
    const before = count(db, 'SELECT COUNT(*) FROM messages');
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [textP(b, { key: 'B' })] }), 'VALIDATION_FAILED');
    repo.addMaterial(t.conversationId, b.itemId, NOW);
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [textP(a, { key: 'B' })] }), 'VALIDATION_FAILED');
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [textP(b, { key: 'C' })] }), 'VALIDATION_FAILED');
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [textP(b, { key: 'B', anchor: spanAnchor(a.revisionId) })] }), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM messages')).toBe(before + 0 + 0 + 0 + 0);
    // A kind its material cannot carry.
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [frameP(b, { key: 'B' })] }), 'VALIDATION_FAILED');
    expectLearnError(() => go(repo, a, { conversationId: t.conversationId }, { passages: [cuesP(b, 'video', { key: 'B' })] }), 'VALIDATION_FAILED');
    expect(repo.thread(t.conversationId).messages.filter((m) => m.role === 'user')).toHaveLength(2);
  });

  it('a failure before the answer of a first question with a region leaves no region anchor, no picture and no session or material row', () => {
    const db = freshDb(); const p = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, p, { materials: pending(b) }, { passages: [regionP(p)] });
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision = 'region'`)).toBe(1);
    expect(repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId)).toEqual({ conversationDeleted: true });
    for (const table of ['conversations', 'conversation_materials', 'message_images', 'message_sources']) expect(count(db, `SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision IN ('span', 'region')`)).toBe(0);
  });

  it('a dropped question keeps the time anchor an earlier cite shares', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const first = go(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    repo.finishTurn(first.tutorMessageId, { ...FINISH, verified: [{ kind: 'time', key: 'A', revisionId: v.revisionId, media: 'video', atMs: 1500, startMs: 1000, endMs: 4000, label: '0:01' }] } as never, NOW);
    const second = go(repo, v, { conversationId: first.conversationId, openedAt: { kind: 'time', ms: 0 } }, { passages: [cuesP(v, 'video')] });
    const anchors = () => count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'video' AND json_extract(locator_json, '$.startMs') = 1000`);
    expect(anchors()).toBe(1);
    repo.dropBeforeAnswer(second.userMessageId, second.tutorMessageId);
    expect(anchors()).toBe(1);
  });
});

describe('ConversationsRepository: sources of a finished answer', () => {
  const finish = (repo: ConversationsRepository, id: string, verified: unknown[]) => repo.finishTurn(id, { ...FINISH, verified } as never, NOW);
  const chunk = (db: Db, sha: string, page: number, index: number, from: number, to: number) => {
    db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?) ON CONFLICT(sha256, page_index) DO NOTHING`).run(sha, page, '😀'.repeat(18) + 'abc');
    db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, 'pdf-chunks-1')`).run(sha, page, index, from, to);
    return db.prepare('SELECT id FROM extracted_chunks WHERE sha256 = ? AND page_index = ? AND chunk_index = ?').pluck().get(sha, page, index) as number;
  };

  it('a page cite and a paragraph cite of one page are two sources; the chip names the paragraph by range and its first 16 code points', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const id = chunk(db, s.asset.sha256, 41, 2, 0, 40);
    const t = go(repo, s);
    const chips = finish(repo, t.tutorMessageId, [
      { kind: 'page', key: 'A', revisionId: s.revisionId, pageIndex: 41, para: null, chunkId: null, label: '42쪽' },
      { kind: 'page', key: 'A', revisionId: s.revisionId, pageIndex: 41, para: 2, chunkId: id, label: '42쪽' }]);
    expect(chips.map((c) => [c.key, c.pageIndex, c.para])).toEqual([['A', 41, null], ['A', 41, 2]]);
    expect(chips[0]!.paragraph).toBeNull();
    expect(chips[1]!.paragraph).toEqual({ from: 0, to: 40, head: '😀'.repeat(16) });
    expect(repo.thread(t.conversationId).messages[1]!.sources).toEqual(chips);
    expect(db.prepare('SELECT para_index, chunk_id, material_key FROM message_sources WHERE message_id = ? AND role = \'cited\' ORDER BY ordinal').all(t.tutorMessageId))
      .toEqual([{ para_index: null, chunk_id: null, material_key: 'A' }, { para_index: 2, chunk_id: id, material_key: 'A' }]);
    // The page's text written again takes its paragraph rows; the chip keeps its ¶ and loses the range.
    db.prepare('DELETE FROM extracted_chunks').run();
    expect(repo.thread(t.conversationId).messages[1]!.sources.map((c) => [c.para, c.paragraph])).toEqual([[null, null], [2, null]]);
  });

  it('refuses one unit twice, and a cite of a key or a revision the session does not hold', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const stranger = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    const page = (key: string, s: Seeded, para: number | null = null) => ({ kind: 'page', key, revisionId: s.revisionId, pageIndex: 1, para, chunkId: null, label: '2쪽' });
    expectLearnError(() => finish(repo, t.tutorMessageId, [page('A', a), page('A', a)]), 'VALIDATION_FAILED');
    expectLearnError(() => finish(repo, t.tutorMessageId, [page('B', a)]), 'VALIDATION_FAILED');
    expectLearnError(() => finish(repo, t.tutorMessageId, [page('C', stranger)]), 'VALIDATION_FAILED');
    expectLearnError(() => finish(repo, t.tutorMessageId, [page('B', stranger)]), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'streaming' });
    // Positive control: the same page of two materials, and one page with and without a paragraph, are four units.
    expect(finish(repo, t.tutorMessageId, [page('A', a), page('B', b), page('B', b, 0), page('A', a, 1)]).map((c) => c.key)).toEqual(['A', 'B', 'B', 'A']);
  });

  it('a time cite of material B carries its key and its media, and shares the anchor of the same interval', () => {
    const db = freshDb(); const p = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = go(repo, p, { materials: pending(v) });
    const cite = { kind: 'time', key: 'B', revisionId: v.revisionId, media: 'video', atMs: 5000, startMs: 4500, endMs: 6000, label: '0:05' };
    expect(finish(repo, t.tutorMessageId, [cite])).toEqual([{ pageIndex: null, atMs: 5000, startMs: 4500, frame: false, label: '0:05', anchorId: expect.any(String), revisionId: v.revisionId, quote: null, key: 'B', para: null, paragraph: null }]);
    expectLearnError(() => finish(repo, go(repo, p, { conversationId: t.conversationId }).tutorMessageId, [{ ...cite, media: 'audio' }]), 'VALIDATION_FAILED');
  });
});

describe('ConversationsRepository: tool reads and the turn\'s read units', () => {
  const read = (over: Partial<ToolReadInput> = {}): ToolReadInput => ({ ...tool(), materialKey: null, chunker: null, query: null, places: null, ...over });
  it('stores the material, the paragraph marker, the query and the places of a read, and the chip carries them', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    const chip = repo.addToolRead(t.tutorMessageId, read({ revisionId: b.revisionId, materialKey: 'B', chunker: 'pdf-chunks-1' }), NOW);
    expect(chip).toMatchObject({ key: 'B', query: null, places: null });
    const search = repo.addToolRead(t.tutorMessageId, read({ tool: 'search_materials' as never, pageFrom: null, pageTo: null, query: '어텐션', places: 4 }), NOW);
    expect(search).toMatchObject({ tool: 'search_materials', key: null, query: '어텐션', places: 4 });
    expect(repo.toolReads(t.tutorMessageId).map((r) => [r.materialKey, r.chunker, r.query, r.places])).toEqual([['B', 'pdf-chunks-1', null, null], [null, null, '어텐션', 4]]);
    expect(repo.thread(t.conversationId).messages[1]!.tools.map((c) => [c.key, c.query, c.places])).toEqual([['B', null, null], [null, '어텐션', 4]]);
  });

  it('refuses the four wrong shapes: a key without a revision, a revision without a key, a marker outside read_pdf_pages, a query or places outside a search', () => {
    const db = freshDb(); const a = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a);
    const none = { pageFrom: null, pageTo: null };
    expect(() => repo.addToolRead(t.tutorMessageId, read({ revisionId: a.revisionId, materialKey: 'A', chunker: 'c1' }), NOW)).not.toThrow();
    expect(() => repo.addToolRead(t.tutorMessageId, read({ tool: 'search_materials' as never, ...none, query: 'q', places: 20, outcome: 'limited' }), NOW)).not.toThrow();
    const bad: Array<Partial<ToolReadInput>> = [
      { materialKey: 'A' }, { revisionId: a.revisionId }, { tool: 'get_outline', chunker: 'c1' }, { chunker: '' },
      { tool: 'read_pdf_pages', query: 'q' }, { tool: 'search_materials' as never, ...none, query: '' }, { tool: 'search_materials' as never, ...none, places: 21 },
      { tool: 'search_materials' as never, ...none, places: 1, outcome: 'refused' }, { places: 1 }, { tool: 'search_materials' as never, ...none, chunker: 'c1' },
    ];
    for (const over of bad) expectLearnError(() => repo.addToolRead(t.tutorMessageId, read(over), NOW), 'VALIDATION_FAILED');
    expect(repo.toolReads(t.tutorMessageId)).toHaveLength(2);
  });

  it('readUnits: page reads with their material and marks, the cues a transcript returned per material, and nothing of a search or a refused read', () => {
    const db = freshDb(); const a = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    seedCues(db, v.itemId, [[0, 900], [1000, 1900], [2000, 2900], [3000, 3900]]);
    const t = go(repo, a, { materials: pending(v) });
    const pages = (over: Partial<ToolReadInput>) => read({ revisionId: a.revisionId, materialKey: 'A', ...over });
    repo.addToolRead(t.tutorMessageId, pages({ pageFrom: 3, pageTo: 4, chunker: 'pdf-chunks-1' }), NOW);
    repo.addToolRead(t.tutorMessageId, pages({ pageFrom: 7, pageTo: 7, materialKey: 'A' }), NOW);
    repo.addToolRead(t.tutorMessageId, pages({ pageFrom: 9, pageTo: 9, outcome: 'refused', chunker: 'pdf-chunks-1' }), NOW);
    repo.addToolRead(t.tutorMessageId, read({ tool: 'search_materials' as never, pageFrom: null, pageTo: null, query: '찾기', places: 2 }), NOW);
    repo.addToolRead(t.tutorMessageId, read({ tool: 'read_transcript', revisionId: v.revisionId, materialKey: 'B', pageFrom: null, pageTo: null, msFrom: 0, msTo: 3000, cueFrom: 0, cueTo: 1, trackSha256: SHA }), NOW);
    repo.addToolRead(t.tutorMessageId, read({ tool: 'read_transcript', outcome: 'duplicate', revisionId: v.revisionId, materialKey: 'B', pageFrom: null, pageTo: null, msFrom: 0, msTo: 3000, cueFrom: 1, cueTo: 3, trackSha256: SHA }), NOW);
    const units = repo.readUnits(t.tutorMessageId);
    expect(units.pages).toEqual([{ key: 'A', from: 3, to: 4, marks: true }, { key: 'A', from: 7, to: 7, marks: false }]);
    expect([...units.cues.keys()]).toEqual(['B']);
    expect(units.cues.get('B')).toEqual([{ startMs: 0, endMs: 900 }, { startMs: 1000, endMs: 1900 }, { startMs: 2000, endMs: 2900 }, { startMs: 3000, endMs: 3900 }]);
    expect(repo.readUnits(go(repo, a, { conversationId: t.conversationId }).tutorMessageId)).toEqual({ pages: [], cues: new Map() });
    // The checker takes them as they are: B's cues verify B's times, and the page of A.
    const check = checkCitations('[[p4]] [[p8 ¶ 1]] [[B:t0:01]] [[t0:01]]', units, new Map([['A', { kind: 'pdf', pageCount: 20, paragraphs: () => null }], ['B', { kind: 'time', durationMs: 60_000 }]]));
    expect(check.verified.map((v) => `${v.key}:${v.kind}`)).toEqual(['A:page', 'B:time']);
  });
});

describe('ConversationsRepository: lists and search of several materials', () => {
  it('list(item) holds the sessions the item is an active material of: not after its removal, not while it or the home is in the trash', () => {
    const db = freshDb(); const [a, b, c] = [seedItem(db), seedItem(db), seedItem(db)] as [Seeded, Seeded, Seeded]; const repo = new ConversationsRepository(db);
    const x = go(repo, a, { materials: pending(b, c) });
    expect(repo.list(b.itemId).map((s) => s.id)).toEqual([x.conversationId]);
    expect(repo.list(a.itemId).map((s) => s.id)).toEqual([x.conversationId]);
    const lib = new LibraryRepository(db);
    lib.trash([c.itemId]);
    expect(repo.list(c.itemId)).toEqual([]);
    expect(repo.list(b.itemId)).toHaveLength(1);
    lib.restore([c.itemId]);
    expect(repo.list(c.itemId)).toHaveLength(1);
    repo.removeMaterial(x.conversationId, 'B', NOW);
    expect(repo.list(b.itemId)).toEqual([]);
    expect(repo.list(c.itemId)).toHaveLength(1);
    lib.trash([a.itemId]);
    expect(repo.list(c.itemId)).toEqual([]);
    lib.restore([a.itemId]);
    repo.remove(x.conversationId, NOW);
    expect(repo.list(c.itemId)).toEqual([]);
  });

  it('recent() groups by every item a session is an active material of, newest first; a removed or trashed material has no group', () => {
    const db = freshDb(); const [a, b, c, d] = [seedItem(db), seedItem(db), seedItem(db), seedItem(db)] as [Seeded, Seeded, Seeded, Seeded]; const repo = new ConversationsRepository(db);
    go(repo, d, { now: at(1) });
    const x = go(repo, a, { materials: pending(b, c), now: at(10) });
    const lib = new LibraryRepository(db);
    // The session's time is the group's time for each of its three materials; the home's own rowid order breaks the tie.
    expect(repo.recent().groups.map((g) => g.item.id)).toEqual([c.itemId, b.itemId, a.itemId, d.itemId]);
    repo.removeMaterial(x.conversationId, 'B', at(11));
    lib.trash([c.itemId]);
    expect(repo.recent().groups.map((g) => g.item.id).sort()).toEqual([a.itemId, d.itemId].sort());
    lib.restore([c.itemId]);
    const groups = repo.recent().groups;
    expect(groups.map((g) => g.item.id)).not.toContain(b.itemId);
    expect(groups.find((g) => g.item.id === c.itemId)!.sessions.map((s) => s.id)).toEqual([x.conversationId]);
    expect(groups.at(-1)!.item.id).toBe(d.itemId);
  });

  it('search needs every word, in the name or the first question and its passage questions; the name\'s first word ranks first; % _ and \\ are themselves', () => {
    const db = freshDb(); const a = seedItem(db, { title: '홈 문서' }); const b = seedItem(db, { title: '곁 문서' }); const repo = new ConversationsRepository(db);
    const q = (text: string, over: Record<string, unknown> = {}, user: Record<string, unknown> = {}) => go(repo, a, over, { text, ...user });
    const both = q('Attention은 무엇인가\n둘째 줄 softmax', { now: at(1) });
    const one = q('Attention만 있다', { now: at(2) });
    expect(repo.search('attention softmax').map((h) => h.session.id)).toEqual([both.conversationId]);
    expect(repo.search('softmax')).toHaveLength(1);
    expect(repo.search('Attention').map((h) => h.session.id)).toEqual([one.conversationId, both.conversationId]);
    // A renamed session matches its new name, and its first question still.
    repo.rename(both.conversationId, '트랜스포머 정리');
    expect(repo.search('트랜스포머 attention').map((h) => h.session.id)).toEqual([both.conversationId]);
    // Rank: the session whose name holds the first word comes before a newer one whose first question holds it only past the first line.
    const named = q('이름에 감마가 든다', { now: at(3) });
    const late = q('첫 줄\n감마는 둘째 줄', { now: at(4) });
    expect(repo.search('감마').map((h) => h.session.id)).toEqual([named.conversationId, late.conversationId]);
    // Literal wildcards.
    q('100% 맞다 a_b c\\d', { now: at(5) });
    q('1000 맞다 axb', { now: at(6) });
    expect(repo.search('100%')).toHaveLength(1);
    expect(repo.search('a_b')).toHaveLength(1);
    expect(repo.search('c\\d')).toHaveLength(1);
    expect(repo.search('%')).toHaveLength(1);
    // Hits: the home and the count of the other materials.
    const multi = go(repo, a, { materials: pending(b), now: at(7) }, { text: '여러 자료 질문 쿼카' });
    expect(repo.search('쿼카')).toEqual([{ session: expect.objectContaining({ id: multi.conversationId, materials: 2 }), home: { id: a.itemId, title: '홈 문서', type: 'pdf' }, others: 1 }]);
    repo.removeMaterial(multi.conversationId, 'B', at(8));
    expect(repo.search('쿼카')[0]!.others).toBe(0);
    // Deleted sessions and sessions of a trashed home are not found; the five-hit cap.
    repo.remove(multi.conversationId, NOW);
    expect(repo.search('쿼카')).toEqual([]);
    for (let n = 0; n < 7; n += 1) q(`여섯 번째 다섯 ${n}`, { now: at(10 + n) });
    expect(repo.search('다섯')).toHaveLength(5);
    expect(repo.search('다섯', 2)).toHaveLength(2);
    expect(repo.search('   ')).toEqual([]);
    new LibraryRepository(db).trash([a.itemId]);
    expect(repo.search('다섯')).toEqual([]);
  });

  it('search takes the first eight distinct words and finds a session by the question of a passage when the text is empty', () => {
    const db = freshDb(); const a = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, {}, { text: '', passages: [textP(a, { question: '쿼카의 꼬리는 왜 짧은가' })] });
    expect(repo.search('쿼카 꼬리').map((h) => h.session.id)).toEqual([t.conversationId]);
    const words = 'w1 w2 w3 w4 w5 w6 w7 w8';
    go(repo, a, {}, { text: words });
    expect(repo.search(`${words} ${words} absent9`)).toHaveLength(1);
    expect(repo.search(`${words} w1 w1`)).toHaveLength(1);
  });

  it('search trims a name the way the shown name is trimmed: a first text of only NBSP or U+3000 is named by the passage question (final review M4)', () => {
    const db = freshDb(); const a = seedItem(db); const repo = new ConversationsRepository(db);
    const odd = go(repo, a, { now: at(1) }, { text: '\u00a0\u3000', passages: [textP(a, { question: '알파 베타 질문' })] });
    const late = go(repo, a, { now: at(2) }, { text: '머리말\n알파 베타는 둘째 줄' });
    expect(repo.list(a.itemId).find((x) => x.id === odd.conversationId)!.title).toBe('알파 베타 질문');
    // The odd session is named by the first word, so it ranks before the newer one that holds it past the first line.
    expect(repo.search('알파 베타').map((h) => h.session.id)).toEqual([odd.conversationId, late.conversationId]);
  });

  it('sessionsOfItems: the live sessions that hold any of these items as an active material row', () => {
    const db = freshDb(); const [a, b, c] = [seedItem(db), seedItem(db), seedItem(db)] as [Seeded, Seeded, Seeded]; const repo = new ConversationsRepository(db);
    const x = go(repo, a, { materials: pending(b) }); const y = go(repo, c);
    expect(repo.sessionsOfItems([b.itemId]).sort()).toEqual([x.conversationId]);
    expect(repo.sessionsOfItems([a.itemId, c.itemId]).sort()).toEqual([x.conversationId, y.conversationId].sort());
    repo.removeMaterial(x.conversationId, 'B', NOW);
    expect(repo.sessionsOfItems([b.itemId])).toEqual([]);
    repo.remove(y.conversationId, NOW);
    expect(repo.sessionsOfItems([c.itemId])).toEqual([]);
    expect(repo.sessionsOfItems([])).toEqual([]);
  });

});

describe('ConversationsRepository: replay with passages', () => {
  it('a question row carries its passages by number: kind, key, place and the passage\'s own question', () => {
    const db = freshDb(); const p = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = go(repo, p, { materials: pending(v) }, { text: '여러 개', passages: [textP(p, { question: '이건?' }), cuesP(v, 'video', { key: 'B' }), frameP(v, { key: 'B', question: '화면은?' })] });
    repo.finishTurn(t.tutorMessageId, { ...FINISH, text: '답' }, NOW);
    const plain = go(repo, p, { conversationId: t.conversationId }, { text: '그냥' });
    repo.finishTurn(plain.tutorMessageId, { ...FINISH, text: '답 둘' }, NOW);
    expect(repo.replayTurns(t.conversationId, 99)).toEqual([
      { question: '여러 개', answer: '답', passages: [
        { n: 1, key: 'A', kind: 'text', pageIndex: 41, atMs: null, endMs: null, question: '이건?' },
        { n: 2, key: 'B', kind: 'cues', pageIndex: null, atMs: 1000, endMs: 4000, question: null },
        { n: 3, key: 'B', kind: 'frame', pageIndex: null, atMs: 12_000, endMs: 12_000, question: '화면은?' }] },
      { question: '그냥', answer: '답 둘', passages: [] }]);
  });
});

describe('ConversationsRepository: attached anchors swept at a purge at start', () => {
  it('a session deleted before this run takes the region and span anchors of its passages, and keeps one an annotation points at', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) }, { passages: [textP(b, { key: 'B' }), textP(b, { key: 'B', anchor: { ...spanAnchor(b.revisionId), pageIndex: 5 } }), regionP(b, { key: 'B' })] });
    const kept = db.prepare(`SELECT anchor_id FROM message_sources WHERE message_id = ? AND ordinal = 1`).pluck().get(t.userMessageId) as string;
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`).run(newId(), b.itemId, kept, newId(), NOW, NOW);
    const before = count(db, `SELECT COUNT(*) FROM anchors WHERE revision_id = '${b.revisionId}'`);
    expect(before).toBe(3);
    repo.remove(t.conversationId, '2026-11-10T08:00:00.000Z');
    repo.repairAtStartup(at(45), '2026-11-10T10:00:00.000Z');
    expect(db.prepare(`SELECT id FROM anchors WHERE revision_id = ?`).pluck().all(b.revisionId)).toEqual([kept]);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision = 'region'`)).toBe(0);
  });
});

describe('ConversationsRepository: the stored-source judgement of a removed material (carry-over)', () => {
  // The verdict itself is tested in the domain (checkStored); here the thread's stored sources and material states feed it as the renderer does.
  it('a stored cite of a removed material is judged removed, and the same cite of an active one is held', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    repo.finishTurn(t.tutorMessageId, { ...FINISH, text: '[[B:p2]]', verified: [{ kind: 'page', key: 'B', revisionId: b.revisionId, pageIndex: 1, para: null, chunkId: null, label: '2쪽' }] } as never, NOW);
    const judge = () => {
      const thread = repo.thread(t.conversationId);
      const stored = new Set(thread.messages[1]!.sources.flatMap((c) => sourceCiteKey(c) ?? []));
      const materials = new Map(thread.materials.map((m) => [m.key, m.state === 'active' ? { kind: 'pdf' as const, pageCount: 10, paragraphs: () => null } : 'removed' as const]));
      return checkStored(thread.messages[1]!.text, stored, materials).map((u) => u.outside);
    };
    expect(judge()).toEqual([]);
    repo.removeMaterial(t.conversationId, 'B', at(9));
    expect(judge()).toEqual(['removed']);
  });
});

describe('ConversationsRepository: a cite of a material deleted for good', () => {
  it('is dropped (출처 없음) while the answer and the other sources are stored; no turn stays streaming for a source', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, a, { materials: pending(b) });
    const cite = (s: Seeded, key: 'A' | 'B', pageIndex: number) => ({ kind: 'page' as const, key, revisionId: s.revisionId, pageIndex, para: null, chunkId: null, label: `${pageIndex + 1}쪽` });
    // Positive control: before the purge both cites of this answer are stored.
    const early = go(repo, a, { conversationId: t.conversationId });
    expect(repo.finishTurn(early.tutorMessageId, { ...FINISH, verified: [cite(a, 'A', 0), cite(b, 'B', 1)] }, NOW).map((c) => c.key)).toEqual(['A', 'B']);
    new LibraryRepository(db).trash([b.itemId]);
    purgeTrash(db, { itemIds: [b.itemId], collectionIds: [] });
    expect(repo.materials(t.conversationId).find((m) => m.key === 'B')).toMatchObject({ state: 'purged' });
    const late = go(repo, a, { conversationId: t.conversationId });
    const chips = repo.finishTurn(late.tutorMessageId, { ...FINISH, text: '[[p3]] [[B:p2]]', verified: [cite(a, 'A', 2), cite(b, 'B', 1)] }, NOW);
    expect(chips.map((c) => [c.key, c.pageIndex])).toEqual([['A', 2]]);
    expect(repo.message(late.tutorMessageId)).toMatchObject({ status: 'complete', text: '[[p3]] [[B:p2]]' });
    expect(db.prepare(`SELECT material_key, page_index FROM message_sources WHERE message_id = ? AND role = 'cited'`).all(late.tutorMessageId)).toEqual([{ material_key: 'A', page_index: 2 }]);
    // A cite that is only refused for a live material still throws, and the row is untouched, never half-finished.
    const wrong = go(repo, a, { conversationId: t.conversationId });
    expectLearnError(() => repo.finishTurn(wrong.tutorMessageId, { ...FINISH, verified: [cite(b, 'A', 1)] }, NOW), 'VALIDATION_FAILED');
    expect(repo.message(wrong.tutorMessageId)).toMatchObject({ status: 'streaming' });
    expect(repo.finishTurn(wrong.tutorMessageId, { ...FINISH, verified: [] }, NOW)).toEqual([]);
    expect(repo.message(wrong.tutorMessageId)).toMatchObject({ status: 'complete' });
  });
});

describe('ConversationsRepository: an answer\'s proposals in the thread and when the answer goes', () => {
  const DEPS = { color: 1 as const, newId, now: NOW };
  const pageProposal = (messageId: string, s: Seeded, pageIndex: number, kind: 'note' | 'check' = 'note'): AddProposalInput => ({
    messageId, kind, key: 'A', label: `${pageIndex + 1}쪽`, body: kind === 'note' ? { text: `노트 ${pageIndex}` } : { question: '문제', answer: '정답' },
    place: { kind: 'page', pageIndex, para: null, chunkId: null }, anchor: { kind: 'page', revisionId: s.revisionId, pageIndex },
  });
  const timeProposal = (messageId: string, s: Seeded, startMs: number, endMs: number, kind: 'note' | 'check' = 'note'): AddProposalInput => ({
    messageId, kind, key: 'A', label: `0:0${Math.floor(startMs / 1000)}`, body: kind === 'note' ? { text: '시간 노트' } : { question: '문제', answer: '정답' },
    place: { kind: 'time', atMs: startMs, startMs, endMs }, anchor: { kind: 'time', media: 'video', revisionId: s.revisionId, startMs, endMs },
  });
  const added = (r: AddProposalResult): ProposalView => {
    if (!r.ok) throw new Error(r.code);
    return r.view;
  };
  const has = (db: Db, id: string) => db.prepare('SELECT COUNT(*) FROM anchors WHERE id = ?').pluck().get(id) === 1;

  it('thread() gives each answer its proposals in ordinal order, and a question none', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = go(repo, s);
    for (const [n, kind] of [[5, 'note'], [2, 'check'], [9, 'note']] as const) repo.addProposal(pageProposal(t.tutorMessageId, s, n, kind), NOW);
    done(repo, s, t.tutorMessageId);
    repo.decideProposal({ messageId: t.tutorMessageId, ordinal: 1, action: 'dismiss' }, DEPS);
    const next = go(repo, s, { conversationId: t.conversationId });
    repo.addProposal(pageProposal(next.tutorMessageId, s, 0), NOW);
    const [question, answer, , later] = repo.thread(t.conversationId).messages;
    expect(question!.proposals).toEqual([]);
    expect(answer!.proposals.map((p) => [p.ordinal, p.kind, p.label, p.state])).toEqual([[0, 'note', '6쪽', 'pending'], [1, 'check', '3쪽', 'dismissed'], [2, 'note', '10쪽', 'pending']]);
    expect(answer!.proposals[1]).toEqual({
      ordinal: 1, kind: 'check', key: 'A', label: '3쪽', place: { kind: 'page', pageIndex: 2, para: null, paragraph: null }, anchorId: expect.any(String), revisionId: s.revisionId,
      note: null, check: { question: '문제', answer: '정답' }, state: 'dismissed', result: null,
    });
    expect(answer!.proposals).toEqual(repo.proposals(t.tutorMessageId));
    expect(later!.proposals.map((p) => [p.ordinal, p.label])).toEqual([[0, '1쪽']]);
  });

  it('a failure before the answer takes its proposals and their time anchors; a cue another session cites keeps its anchor', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const other = begin(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    const [chip] = repo.finishTurn(other.tutorMessageId, { ...FINISH, verified: [tm(v, 'video', 5_000, 5_000, 5_900, '0:05')] }, NOW);
    const t = begin(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    const cited = added(repo.addProposal(timeProposal(t.tutorMessageId, v, 5_000, 5_900), NOW));
    const own = added(repo.addProposal(timeProposal(t.tutorMessageId, v, 9_000, 9_900, 'check'), NOW));
    expect(cited.anchorId).toBe(chip!.anchorId);
    // Positive control: both anchors are there before the drop.
    expect([has(db, cited.anchorId!), has(db, own.anchorId!)]).toEqual([true, true]);
    expect(repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId)).toEqual({ conversationDeleted: true });
    expect(count(db, 'SELECT COUNT(*) FROM message_proposals')).toBe(0);
    expect([has(db, cited.anchorId!), has(db, own.anchorId!)]).toEqual([true, false]);
  });

  it('a resend keeps the note and the card accepted from the failed answer, with no origin (naming their item for a read again), sweeps its proposals and starts the new answer with none', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    repo.addProposal(timeProposal(t.tutorMessageId, v, 1_000, 1_900), NOW);
    repo.addProposal(timeProposal(t.tutorMessageId, v, 2_000, 2_900, 'check'), NOW);
    const waiting = added(repo.addProposal(timeProposal(t.tutorMessageId, v, 3_000, 3_900), NOW));
    failed(repo, v, t.tutorMessageId);
    const note = repo.decideProposal({ messageId: t.tutorMessageId, ordinal: 0, action: 'accept' }, DEPS).view.result!;
    const card = repo.decideProposal({ messageId: t.tutorMessageId, ordinal: 1, action: 'accept' }, DEPS).view.result!;
    // Positive control: before the resend the rows name the failed answer and the waiting proposal holds its anchor.
    expect(db.prepare('SELECT origin_message_id FROM annotations WHERE id = ?').pluck().get(note.id)).toBe(t.tutorMessageId);
    expect(db.prepare('SELECT origin_message_id FROM cards WHERE id = ?').pluck().get(card.id)).toBe(t.tutorMessageId);
    expect(has(db, waiting.anchorId!)).toBe(true);
    const r = repo.retryTurn(t.tutorMessageId, 'fake', NOW);
    // The items whose rows lost their origin, once each (a note and a card of one item): main tells their windows to read them again (P-25).
    expect(r.unlinked).toEqual([v.itemId]);
    expect(db.prepare('SELECT deleted_at, origin_message_id FROM annotations WHERE id = ?').get(note.id)).toEqual({ deleted_at: null, origin_message_id: null });
    expect(db.prepare('SELECT deleted_at, origin_message_id FROM cards WHERE id = ?').get(card.id)).toEqual({ deleted_at: null, origin_message_id: null });
    expect(new AnnotationsRepository(db).list(v.itemId)).toMatchObject({ annotations: [{ id: note.id, type: 'memo', originMessageId: null }], cards: [{ id: card.id, originMessageId: null }] });
    expect(db.prepare('SELECT COUNT(*) FROM message_proposals WHERE message_id = ?').pluck().get(t.tutorMessageId)).toBe(0);
    expect(has(db, waiting.anchorId!)).toBe(false);
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
    expect(added(repo.addProposal(timeProposal(r.tutorMessageId, v, 3_000, 3_900), NOW)).ordinal).toBe(0);
  });
});
