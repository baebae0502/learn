import { describe, expect, it } from 'vitest';
import { checkCitations, newId, nowIso, type PdfSpanAnchor } from '@learn/domain';
import { AnchorsRepository, ConversationsRepository, LibraryRepository, SubtitlesRepository, purgeTrash, type AssetRow, type BeginTurnInput, type Db, type FinishTurnInput, type ToolReadInput } from '../src/index';
import { expectLearnError, freshDb, seedItem } from './fixtures';

const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const NOW = '2026-11-10T09:31:00.000Z';
function begin(repo: ConversationsRepository, s: { itemId: string; revisionId: string }, over: Partial<BeginTurnInput> = {}) {
  return repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 },
    user: { kind: 'question', text: '어텐션이 뭐야?\n둘째 줄', sent: SENT, attached: null }, now: NOW, ...over });
}
const FINISH: Omit<FinishTurnInput, 'revisionId'> = { status: 'complete', text: 'A', stopReason: 'end_turn', errorCode: null, verified: [] };
const done = (repo: ConversationsRepository, s: { revisionId: string }, id: string) => repo.finishTurn(id, { ...FINISH, revisionId: s.revisionId }, NOW);
const failed = (repo: ConversationsRepository, s: { revisionId: string }, id: string, errorCode: 'AGENT_EXITED' | 'AGENT_LOCKDOWN' = 'AGENT_EXITED', text = '') =>
  repo.finishTurn(id, { status: 'failed', text, stopReason: null, errorCode, revisionId: s.revisionId, verified: [] }, NOW);
const count = (db: Db, sql: string) => db.prepare(sql).pluck().get() as number;
const spanAnchor = (revisionId: string): PdfSpanAnchor => ({ kind: 'pdf', revisionId, precision: 'span', pageIndex: 41, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } } });
const tool = (over: Partial<ToolReadInput> = {}): ToolReadInput => ({ tool: 'read_pdf_pages', outcome: 'ok', revisionId: null, pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 10, errorCode: null, ms: 5, ...over });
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
    const t = begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor, quote: 'q', label: '42쪽' } } });
    expect(repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId)).toEqual({ conversationDeleted: true });
    for (const table of ['conversations', 'messages', 'message_sources', 'conversation_context']) expect(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), table).toBe(0);
    expect(db.prepare(`SELECT COUNT(*) FROM anchors WHERE precision = 'span'`).pluck().get()).toBe(0);
  });

  it('finishes with the verified pages as cited sources, one page anchor per page, and the sources survive their anchor', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    const chips = repo.finishTurn(t.tutorMessageId, { status: 'complete', text: 'A [[p42]] B [[p43]]', stopReason: 'end_turn', errorCode: null, revisionId: s.revisionId,
      verified: [{ kind: 'page', pageIndex: 41, label: '42쪽' }, { kind: 'page', pageIndex: 42, label: '43쪽' }] }, NOW);
    expect(chips.map((c) => [c.pageIndex, c.label])).toEqual([[41, '42쪽'], [42, '43쪽']]);
    const again = begin(repo, s, { conversationId: t.conversationId });
    repo.finishTurn(again.tutorMessageId, { status: 'complete', text: '[[p42]]', stopReason: 'end_turn', errorCode: null, revisionId: s.revisionId, verified: [{ kind: 'page', pageIndex: 41, label: '42쪽' }] }, NOW);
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
    repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId }, at(3));
    expect(updated()).toBe(at(3));
  });

  it('a resend replaces the failed answer with a streaming row of the same seq, and its tool reads go', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    repo.addToolRead(t.tutorMessageId, tool(), NOW);
    failed(repo, s, t.tutorMessageId);
    const r = repo.retryTurn(t.tutorMessageId, 'fake', NOW);
    expect(r).toMatchObject({ conversationId: t.conversationId, userMessageId: t.userMessageId });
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
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '원문으로 확인해 줘', sent: SENT, attached: null } });
    expect(repo.dropBeforeAnswer(g.userMessageId, g.tutorMessageId)).toEqual({ conversationDeleted: false });
    expect(repo.thread(t.conversationId).messages.map((m) => [m.role, m.seq])).toEqual([['user', 0], ['tutor', 1]]);
  });

  it('a reground turn joins the same conversation at seq 2 and 3', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '확인', sent: SENT, attached: null } });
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
    const g = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'reground', text: '확인', sent: SENT, attached: null } });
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
      begin(r, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor: spanAnchor(s.revisionId), quote: 'q', label: '42쪽' } }, ...over });
    const a = withPassage(repo);
    const b = withPassage(repo);
    const anchorOf = (m: string) => db.prepare('SELECT anchor_id FROM message_sources WHERE message_id = ?').pluck().get(m) as string;
    db.prepare('UPDATE message_sources SET anchor_id = ? WHERE message_id = ?').run(anchorOf(a.userMessageId), b.userMessageId);
    db.prepare('DELETE FROM anchors WHERE id NOT IN (SELECT anchor_id FROM message_sources WHERE anchor_id IS NOT NULL) AND precision = \'span\'').run();
    const shared = anchorOf(a.userMessageId);
    repo.dropBeforeAnswer(a.userMessageId, a.tutorMessageId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE id = '${shared}'`)).toBe(1);
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES (?, ?, 'note', '{}', ?, ?, ?)`).run(newId(), shared, newId(), NOW, NOW);
    repo.dropBeforeAnswer(b.userMessageId, b.tutorMessageId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE id = '${shared}'`)).toBe(1);
  });

  it('finishing a row that is not streaming, and a malformed begin, are refused', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    done(repo, s, t.tutorMessageId);
    expectLearnError(() => failed(repo, s, t.tutorMessageId), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'complete', text: 'A' });
    expectLearnError(() => begin(repo, s, { user: { kind: 'question', text: '', sent: SENT, attached: null } }), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM conversations')).toBe(1);
  });

  it('finishing with a stop reason or error code outside the closed sets is refused, the row unchanged', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const t = begin(repo, s);
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, stopReason: 'paused' as never }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, errorCode: 'NOPE' as never }, NOW), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'streaming', text: '' });
    expectLearnError(() => repo.addToolRead(t.tutorMessageId, tool({ outcome: 'weird' as never }), NOW), 'VALIDATION_FAILED');
  });

  it('a purge of deleted sessions sweeps the passage anchors only they used', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const carry = (quad: number) => begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 },
      attached: { kind: 'span', anchor: { ...spanAnchor(s.revisionId), quads: [[quad, 0, 1, 0, 0, 1, 1, 1]] }, quote: 'q', label: '42쪽' } } });
    const gone = carry(0); const kept = carry(2); const annotated = carry(3);
    const anchorOf = (m: string) => db.prepare('SELECT anchor_id FROM message_sources WHERE message_id = ?').pluck().get(m) as string;
    const [goneA, keptA, annA] = [gone, kept, annotated].map((x) => anchorOf(x.userMessageId)) as [string, string, string];
    db.prepare(`INSERT INTO annotations (id, anchor_id, type, body_json, operation_id, created_at, updated_at) VALUES (?, ?, 'note', '{}', ?, ?, ?)`).run(newId(), annA, newId(), NOW, NOW);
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
    const picked = begin(repo, s, { conversationId: plain.conversationId, user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor: spanAnchor(s.revisionId), quote: 'q', label: '42쪽' } } });
    expect(repo.addToolRead(picked.tutorMessageId, tool(), NOW).withSelection).toBe(true);
    expect(repo.thread(plain.conversationId).messages[3]!.tools).toHaveLength(1);
    expectLearnError(() => repo.addToolRead(plain.tutorMessageId, tool({ pageTo: null }), NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addToolRead(plain.tutorMessageId, tool({ pageFrom: 5, pageTo: 2 }), NOW), 'VALIDATION_FAILED');
  });

  it('replays the question and answer pairs before a seq, without a failed answer or its question', () => {
    const db = freshDb(); const s = seedItem(db); const repo = new ConversationsRepository(db);
    const a = begin(repo, s, { user: { kind: 'question', text: 'Q1', sent: SENT, attached: null } });
    repo.finishTurn(a.tutorMessageId, { ...FINISH, text: 'A1', revisionId: s.revisionId }, NOW);
    const b = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'question', text: 'Q2', sent: SENT, attached: null } });
    failed(repo, s, b.tutorMessageId, 'AGENT_EXITED', 'partial');
    const c = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'reground', text: 'G3', sent: SENT, attached: null } });
    repo.finishTurn(c.tutorMessageId, { ...FINISH, status: 'stopped', stopReason: 'cancelled', text: 'A3', revisionId: s.revisionId }, NOW);
    const d = begin(repo, s, { conversationId: a.conversationId, user: { kind: 'question', text: 'Q4', sent: SENT, attached: null } });
    expect(repo.replayTurns(a.conversationId, repo.message(d.userMessageId)!.seq)).toEqual([{ question: 'Q1', answer: 'A1', frameLabel: null }, { question: 'G3', answer: 'A3', frameLabel: null }]);
    expect(repo.replayTurns(a.conversationId, 2)).toEqual([{ question: 'Q1', answer: 'A1', frameLabel: null }]);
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
    const t = begin(repo, s, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor, quote: '인용문', label: '42쪽' } } });
    repo.setSent(t.userMessageId, { selection: 1, replayedTurns: 2, preamble: false });
    const [user] = repo.thread(t.conversationId).messages;
    expect(user).toMatchObject({ sent: { selection: 1, replayedTurns: 2, preamble: false }, attached: { pageIndex: 41, label: '42쪽', quote: '인용문' } });
    expect(user!.attached!.anchorId).toEqual(expect.any(String));
    expect(repo.attachedOf(t.userMessageId)).toEqual({ kind: 'span', anchor, quote: '인용문', label: '42쪽' });
    expect(repo.attachedOf(begin(repo, s).userMessageId)).toBeNull();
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
    repo.finishTurn(o.tutorMessageId, { ...FINISH, revisionId: other.revisionId }, NOW);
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
    expect(repo.purgeCount({ variant: 'items', itemIds: [x.itemId, y.itemId] })).toEqual({ sessions: 5, items: 2 });
    expect(repo.purgeCount({ variant: 'mixed', itemIds: [y.itemId] })).toEqual({ sessions: 3, items: 1 });
    expect(repo.purgeCount({ variant: 'empty', itemIds: [] })).toEqual({ sessions: 5, items: 2 });
    expect(repo.purgeCount({ variant: 'collections', itemIds: [x.itemId] })).toEqual({ sessions: 0, items: 0 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [live.itemId] })).toEqual({ sessions: 1, items: 1 });
    expect(repo.purgeCount({ variant: 'items', itemIds: [empty.itemId] })).toEqual({ sessions: 0, items: 0 });
  });

  it('lists the newest first and groups the recent ones: five items of three sessions', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const items = Array.from({ length: 6 }, () => seedItem(db));
    let n = 0;
    const ids: string[][] = items.map(() => []);
    for (let round = 0; round < 4; round++) {
      items.forEach((it, i) => { ids[i]!.push(begin(repo, it, { now: at(n++) , user: { kind: 'question', text: `q${i}-${round}`, sent: SENT, attached: null } }).conversationId); });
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
const frame = (atMs = 12_000) => ({ kind: 'frame' as const, atMs, decoded: { width: 1920, height: 1080 },
  image: { width: 1280, height: 720, bytes: new Uint8Array(JPEG), sha256: 'd'.repeat(64) }, label: '0:12' });
/** read_transcript joins TUTOR_TOOLS with the tool itself (Task 7), so its rows are written as the tool will write them. */
const transcriptRead = (db: Db, messageId: string, seq: number, outcome: string, from: number | null, to: number | null, sha = SHA) =>
  db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, ms_from, ms_to, cue_from, cue_to, track_sha256)
              VALUES (?, ?, 'read_transcript', ?, NULL, NULL, NULL, 0, 0, NULL, 1, ?, ?, ?, ?, ?, ?)`)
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

  it('returnedCues: the cues of the ok, limited and duplicate reads of this answer, in start order — not a refused read, another answer or a deleted track', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    seedCues(db, s.itemId, [[0, 900], [1000, 1900], [2000, 2900], [3000, 3900], [4000, 4900]]);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    transcriptRead(db, t.tutorMessageId, 0, 'ok', 0, 1);
    transcriptRead(db, t.tutorMessageId, 1, 'duplicate', 3, 3);
    transcriptRead(db, t.tutorMessageId, 2, 'refused', null, null);
    transcriptRead(db, t.tutorMessageId, 3, 'failed', 4, 4);
    expect(repo.returnedCues(t.tutorMessageId)).toEqual([{ startMs: 0, endMs: 900 }, { startMs: 1000, endMs: 1900 }, { startMs: 3000, endMs: 3900 }]);
    const other = begin(repo, s, { conversationId: t.conversationId });
    expect(repo.returnedCues(other.tutorMessageId)).toEqual([]);
    db.prepare('DELETE FROM cue_texts WHERE sha256 = ?').run(SHA);
    expect(repo.returnedCues(t.tutorMessageId)).toEqual([]);
  });

  it('returnedCues gives each cue once however often a read listed it, and the turn end\'s check stays fast: one window read 1,001 times, 600 cited seconds', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    seedCues(db, s.itemId, Array.from({ length: 400 }, (_, i): [number, number] => [i * 1500, i * 1500 + 1400]));
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const read = (outcome: 'ok' | 'duplicate'): ToolReadInput => tool({ tool: 'read_transcript', outcome, revisionId: s.revisionId, pageFrom: null, pageTo: null,
      msFrom: 0, msTo: 399 * 1500 + 1400, cueFrom: 0, cueTo: 399, trackSha256: SHA, duplicatePages: outcome === 'duplicate' ? 400 : 0, chars: 0 });
    repo.addToolRead(t.tutorMessageId, read('ok'), NOW);
    // The same window again and again, every cue a duplicate: what a looping agent sends, each call cheap.
    for (let k = 0; k < 1000; k += 1) repo.addToolRead(t.tutorMessageId, read('duplicate'), NOW);
    const text = Array.from({ length: 600 }, (_, n) => `[[t${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}]]`).join(' ');
    const t0 = performance.now();
    const cues = repo.returnedCues(t.tutorMessageId);
    const check = checkCitations(text, { pages: [], cues: new Map([['A', cues]]) }, new Map([['A', { kind: 'time', durationMs: 3_600_000 }]]));
    const ms = performance.now() - t0;
    console.log('[measure] returnedCues + time check, 1,001 reads × 600 cites', ms);
    expect(cues).toHaveLength(400);
    expect(new Set(cues.map((c) => c.startMs)).size).toBe(400);
    expect(cues[0]).toEqual({ startMs: 0, endMs: 1400 });
    expect(check.verified).toHaveLength(600);
    expect(ms).toBeLessThan(50);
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

  it('a frame is no selection: its question\'s tool chips say withSelection false, live and as stored; a span is the positive control for both', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const pdf = seedItem(db); const video = seedItem(db, { type: 'video' });
    const read = () => tool({ tool: 'get_context', pageFrom: null, pageTo: null });
    const span = begin(repo, pdf, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor: spanAnchor(pdf.revisionId), quote: 'q', label: '42쪽' } } });
    expect(repo.addToolRead(span.tutorMessageId, read(), NOW).withSelection).toBe(true);
    expect(repo.thread(span.conversationId).messages[1]!.tools.map((c) => c.withSelection)).toEqual([true]);
    const framed = begin(repo, video, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, attached: frame() } });
    expect(repo.addToolRead(framed.tutorMessageId, read(), NOW).withSelection).toBe(false);
    expect(repo.thread(framed.conversationId).messages[1]!.tools.map((c) => c.withSelection)).toEqual([false]);
  });
  it('reads the T1b shapes with the home alone: key A, no paragraph, one material, a passage for the attached source', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const pdf = seedItem(db); const video = seedItem(db, { type: 'video' });
    const span = begin(repo, pdf, { user: { kind: 'question', text: 'q', sent: { ...SENT, selection: 1 }, attached: { kind: 'span', anchor: spanAnchor(pdf.revisionId), quote: 'q', label: '42쪽' } } });
    const t = repo.thread(span.conversationId);
    expect(t.session).toMatchObject({ materials: 1, materialTitles: [] });
    expect(t.materials).toEqual([{ key: 'A', itemId: pdf.itemId, title: t.item.title, type: 'pdf', revisionId: pdf.revisionId, state: 'active', home: true, addedAt: t.session.createdAt }]);
    expect(t.messages[0]!.passages).toEqual([expect.objectContaining({ ordinal: 0, kind: 'text', key: 'A', label: '42쪽', quote: 'q', question: null, atMs: null, image: null })]);
    expect(t.messages[1]!.passages).toEqual([]);
    const framed = begin(repo, video, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, attached: frame() } });
    expect(repo.thread(framed.conversationId).messages[0]!.passages).toEqual([expect.objectContaining({ kind: 'frame', atMs: 12_000, key: 'A' })]);
  });
  it('attaches a frame: a video anchor with the decoded size, a source at its time and the image row, read back by attachedOf and messageImage', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, attached: frame() } });
    const anchor = db.prepare(`SELECT a.kind, a.locator_json FROM message_sources s JOIN anchors a ON a.id = s.anchor_id WHERE s.message_id = ? AND s.role = 'attached'`).get(t.userMessageId) as { kind: string; locator_json: string };
    expect(anchor.kind).toBe('video');
    expect(JSON.parse(anchor.locator_json)).toEqual({ kind: 'video', revisionId: s.revisionId, startMs: 12_000, endMs: 12_000, frame: { atMs: 12_000, width: 1920, height: 1080 } });
    expect(db.prepare('SELECT at_ms, page_index, quote_snapshot, label FROM message_sources WHERE message_id = ?').get(t.userMessageId)).toEqual({ at_ms: 12_000, page_index: null, quote_snapshot: null, label: '0:12' });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
    const stored = { mime: 'image/jpeg', width: 1280, height: 720, bytes: JPEG, sha256: 'd'.repeat(64) };
    expect(repo.messageImage(t.userMessageId)).toEqual(stored);
    expect(repo.attachedOf(t.userMessageId)).toEqual({ kind: 'frame', atMs: 12_000, label: '0:12', image: stored });
    expect(repo.messageImage(t.tutorMessageId)).toBeNull();
    expect(repo.thread(t.conversationId).messages[0]!.attached).toMatchObject({ pageIndex: null, atMs: 12_000, startMs: null, frame: true, label: '0:12', quote: null });
  });

  it('visibleMessageImage: the image of a message of a live session of a live item; none of a deleted session, an item in the trash or a message without one', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '이 화면?', sent: SENT, attached: frame() } });
    expect(repo.visibleMessageImage(t.userMessageId)).toEqual(repo.messageImage(t.userMessageId));
    expect(repo.visibleMessageImage(t.userMessageId)).not.toBeNull();
    expect(repo.visibleMessageImage(t.tutorMessageId)).toBeNull();
    repo.remove(t.conversationId, NOW);
    expect(repo.visibleMessageImage(t.userMessageId)).toBeNull();
    repo.restore(t.conversationId);
    expect(repo.visibleMessageImage(t.userMessageId)).not.toBeNull();
    new LibraryRepository(db).trash([s.itemId]);
    expect(repo.visibleMessageImage(t.userMessageId)).toBeNull();
  });

  it('attachedOf of a span is as it was, and a frame whose image is gone reads as none', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const p = seedItem(db);
    const span = begin(repo, p, { user: { kind: 'question', text: 'q', sent: SENT, attached: { kind: 'span', anchor: spanAnchor(p.revisionId), quote: 'q', label: '42쪽' } } });
    expect(repo.attachedOf(span.userMessageId)).toEqual({ kind: 'span', anchor: spanAnchor(p.revisionId), quote: 'q', label: '42쪽' });
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, attached: frame() } });
    expect(repo.attachedOf(t.userMessageId)).not.toBeNull();
    db.prepare('DELETE FROM message_images').run();
    expect(repo.attachedOf(t.userMessageId)).toBeNull();
  });

  it('refuses a frame on audio, a frame past the image limits and a wrong image sha, writing nothing', () => {
    const db = freshDb(); const a = seedItem(db, { type: 'audio' }); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const attach = (attached: BeginTurnInput['user']['attached']) => ({ openedAt: { kind: 'time' as const, ms: 1 }, user: { kind: 'question' as const, text: 'q', sent: SENT, attached } });
    expectLearnError(() => begin(repo, a, attach(frame())), 'VALIDATION_FAILED');
    const f = frame();
    for (const bad of [{ ...f, image: { ...f.image, width: 1281 } }, { ...f, image: { ...f.image, bytes: new Uint8Array(0) } },
      { ...f, image: { ...f.image, bytes: new Uint8Array(1_048_577) } }, { ...f, image: { ...f.image, sha256: 'D'.repeat(64) } }]) {
      expectLearnError(() => begin(repo, v, attach(bad)), 'VALIDATION_FAILED');
    }
    for (const table of ['conversations', 'messages', 'message_sources', 'message_images']) expect(count(db, `SELECT COUNT(*) FROM ${table}`), table).toBe(0);
    // Positive control: the same frame on a video is taken.
    begin(repo, v, attach(f));
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
  });

  it('a time source of the finished answer sits on the cue\'s anchor, comes back from the thread, and a second answer on the same cue shares the anchor', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const cited = { kind: 'time' as const, atMs: 1_100_000, startMs: 1_100_400, endMs: 1_104_000, label: '18:20' };
    const chips = repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, anchorKind: 'audio', verified: [cited] }, NOW);
    expect(chips).toEqual([{ pageIndex: null, atMs: 1_100_000, startMs: 1_100_400, frame: false, label: '18:20', anchorId: expect.any(String), revisionId: s.revisionId, quote: null, key: 'A', para: null, paragraph: null }]);
    expect(repo.thread(t.conversationId).messages[1]!.sources).toEqual(chips);
    const again = begin(repo, s, { conversationId: t.conversationId });
    const second = repo.finishTurn(again.tutorMessageId, { ...FINISH, revisionId: s.revisionId, anchorKind: 'audio', verified: [cited] }, NOW);
    expect(second[0]!.anchorId).toBe(chips[0]!.anchorId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE kind = 'audio' AND json_extract(locator_json, '$.startMs') = 1100400`)).toBe(1);
  });

  it('a resend takes the failed answer\'s time anchors with it, and keeps the one an earlier answer still cites and the session\'s opening', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const cite = (atMs: number, startMs: number, endMs: number, label: string) => ({ kind: 'time' as const, atMs, startMs, endMs, label });
    const first = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    repo.finishTurn(first.tutorMessageId, { ...FINISH, revisionId: s.revisionId, anchorKind: 'audio', verified: [cite(1_000, 1_000, 1_900, '0:01')] }, NOW);
    const second = begin(repo, s, { conversationId: first.conversationId });
    // Failed during its answer: the cites it had verified are stored with it (the partial answer shows them).
    repo.finishTurn(second.tutorMessageId, { status: 'failed', text: '부분 [[t0:01]] [[t0:05]]', stopReason: null, errorCode: 'AGENT_EXITED', revisionId: s.revisionId, anchorKind: 'audio',
      verified: [cite(1_000, 1_000, 1_900, '0:01'), cite(5_000, 5_000, 5_900, '0:05')] }, NOW);
    const spans = () => db.prepare(`SELECT json_extract(locator_json, '$.startMs') FROM anchors WHERE kind = 'audio' AND precision = 'span' ORDER BY 1`).pluck().all();
    // Positive control: the failed answer's own anchor is there before the resend.
    expect(spans()).toEqual([0, 1_000, 5_000]);
    const r = repo.retryTurn(second.tutorMessageId, 'fake', NOW);
    expect(spans()).toEqual([0, 1_000]);
    expect(repo.thread(first.conversationId).messages[1]!.sources).toMatchObject([{ atMs: 1_000 }]);
    expect(repo.message(r.tutorMessageId)).toMatchObject({ status: 'streaming' });
  });

  it('refuses a time source without its media kind, a second cite of one second and a mix of the kinds being written wrong', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const cite = { kind: 'time' as const, atMs: 5000, startMs: 4500, endMs: 6000, label: '0:05' };
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, verified: [cite] }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, anchorKind: 'audio', verified: [cite, cite] }, NOW), 'VALIDATION_FAILED');
    expect(repo.message(t.tutorMessageId)).toMatchObject({ status: 'streaming' });
    expect(repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: s.revisionId, anchorKind: 'audio', verified: [cite] }, NOW)).toHaveLength(1);
  });

  it('dropping a question that carried a frame leaves no image and no frame anchor', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: 'q', sent: SENT, attached: frame() } });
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

  it('replayTurns carries the label of the frame a question had, and null for the others', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 12_000 }, user: { kind: 'question', text: '화면 질문', sent: SENT, attached: frame() } });
    repo.finishTurn(t.tutorMessageId, { ...FINISH, text: '답 하나', revisionId: s.revisionId }, NOW);
    const plain = begin(repo, s, { conversationId: t.conversationId, user: { kind: 'question', text: '그냥 질문', sent: SENT, attached: null } });
    repo.finishTurn(plain.tutorMessageId, { ...FINISH, text: '답 둘', revisionId: s.revisionId }, NOW);
    expect(repo.replayTurns(t.conversationId, 99)).toEqual([
      { question: '화면 질문', answer: '답 하나', frameLabel: '0:12' }, { question: '그냥 질문', answer: '답 둘', frameLabel: null },
    ]);
  });

  it('the image goes with its message when the item is deleted for good and when a deleted session is purged at the next start', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const gone = seedItem(db, { type: 'video' });
    const a = begin(repo, gone, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, attached: frame() } });
    const kept = seedItem(db, { type: 'video' });
    const b = begin(repo, kept, { openedAt: { kind: 'time', ms: 1 }, user: { kind: 'question', text: 'q', sent: SENT, attached: frame() } });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(2);
    repo.remove(b.conversationId, '2026-11-10T09:00:00.000Z');
    repo.repairAtStartup(NOW, '2026-11-11T00:00:00.000Z');
    expect(repo.messageImage(b.userMessageId)).toBeNull();
    expect(repo.messageImage(a.userMessageId)).not.toBeNull();
    db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(NOW, gone.itemId);
    purgeTrash(db, { itemIds: [gone.itemId], collectionIds: [] });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(0);
  });

  it('a later turn refuses a time source of a PDF conversation and a page source of a recording, and takes the matching kind', () => {
    const db = freshDb(); const pdf = seedItem(db); const a = seedItem(db, { type: 'audio' }); const repo = new ConversationsRepository(db);
    const cite = { kind: 'time' as const, atMs: 5000, startMs: 4500, endMs: 6000, label: '0:05' };
    const page = { kind: 'page' as const, pageIndex: 1, label: '2쪽' };
    const first = begin(repo, pdf); done(repo, pdf, first.tutorMessageId);
    const later = begin(repo, pdf, { conversationId: first.conversationId });
    for (const anchorKind of ['video', 'audio'] as const) {
      expectLearnError(() => repo.finishTurn(later.tutorMessageId, { ...FINISH, revisionId: pdf.revisionId, anchorKind, verified: [cite] }, NOW), 'VALIDATION_FAILED');
    }
    expect(repo.message(later.tutorMessageId)).toMatchObject({ status: 'streaming' });
    expect(repo.finishTurn(later.tutorMessageId, { ...FINISH, revisionId: pdf.revisionId, verified: [page] }, NOW)).toHaveLength(1);
    const rec = begin(repo, a, { openedAt: { kind: 'time', ms: 0 } });
    expectLearnError(() => repo.finishTurn(rec.tutorMessageId, { ...FINISH, revisionId: a.revisionId, verified: [page] }, NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.finishTurn(rec.tutorMessageId, { ...FINISH, revisionId: a.revisionId, anchorKind: 'video', verified: [cite] }, NOW), 'VALIDATION_FAILED');
    expect(repo.finishTurn(rec.tutorMessageId, { ...FINISH, revisionId: a.revisionId, anchorKind: 'audio', verified: [cite] }, NOW)).toHaveLength(1);
  });

  it('finishing and beginning on another item\'s revision are refused, the item\'s own revision taken', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const other = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, v, { openedAt: { kind: 'time', ms: 0 } });
    const cite = { kind: 'time' as const, atMs: 5000, startMs: 4500, endMs: 6000, label: '0:05' };
    expectLearnError(() => repo.finishTurn(t.tutorMessageId, { ...FINISH, revisionId: other.revisionId, anchorKind: 'video', verified: [cite] }, NOW), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM anchors WHERE revision_id = ' + `'${other.revisionId}'`)).toBe(0);
    const f = begin(repo, v, { conversationId: t.conversationId });
    expectLearnError(() => repo.beginTurn({ conversationId: t.conversationId, itemId: v.itemId, revisionId: other.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 },
      user: { kind: 'question', text: 'q', sent: SENT, attached: frame() }, now: NOW }), 'VALIDATION_FAILED');
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE revision_id = '${other.revisionId}'`)).toBe(0);
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(0);
    // Positive control: the item's own revision takes the same frame and cite.
    begin(repo, v, { conversationId: t.conversationId, user: { kind: 'question', text: 'q', sent: SENT, attached: frame() } });
    expect(count(db, 'SELECT COUNT(*) FROM message_images')).toBe(1);
    expect(repo.finishTurn(f.tutorMessageId, { ...FINISH, revisionId: v.revisionId, anchorKind: 'video', verified: [cite] }, NOW)).toHaveLength(1);
  });

  it('refuses a cue range longer than a track can hold', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const read = (cueTo: number) => tool({ pageFrom: null, pageTo: null, msFrom: 1000, msTo: 9000, cueFrom: 0, cueTo, trackSha256: SHA });
    expectLearnError(() => repo.addToolRead(t.tutorMessageId, read(20_000), NOW), 'VALIDATION_FAILED');
    expect(() => repo.addToolRead(t.tutorMessageId, read(19_999), NOW)).not.toThrow();
  });
});
