import { describe, expect, it } from 'vitest';
import { ANNOTATION_LIMITS, bodyQueryWords, newId, type ProposalBody, type ProposalView } from '@learn/domain';
import {
  AnnotationsRepository, ConversationsRepository, LibraryRepository, noteItemIds, pageAnchorIn, paragraphOfChunk, purgeTrash, timeAnchorIn,
  type AddProposalInput, type AddProposalResult, type Db, type DecideDeps,
} from '../src/index';
import { expectLearnError, freshDb, seedItem } from './fixtures';

const NOW = '2026-12-12T09:00:00.000Z';
const LATER = '2026-12-12T09:05:00.000Z';
const SWEEP = '2026-12-12T10:00:00.000Z';
const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const DEPS: DecideDeps = { color: 3, newId, now: LATER };
type Seeded = { itemId: string; revisionId: string; asset: { sha256: string } };

/** A session on `home` (the others are materials B…), its first answer streaming. */
function session(db: Db, home: Seeded, others: Seeded[] = []) {
  const repo = new ConversationsRepository(db);
  const type = db.prepare('SELECT type FROM items WHERE id = ?').pluck().get(home.itemId) as string;
  const t = repo.beginTurn({
    conversationId: null, itemId: home.itemId, revisionId: home.revisionId, agent: 'fake', openedAt: type === 'pdf' ? { kind: 'page', pageIndex: 0 } : { kind: 'time', ms: 0 },
    materials: others.map((o, n) => ({ itemId: o.itemId, title: `자료 ${n}` })), user: { kind: 'question', text: '질문', sent: SENT, passages: [] }, now: NOW,
  });
  return { repo, ...t };
}
const finish = (repo: ConversationsRepository, id: string, status: 'complete' | 'stopped' | 'failed' = 'complete') =>
  repo.finishTurn(id, { status, text: '답', stopReason: status === 'complete' ? 'end_turn' : status === 'stopped' ? 'cancelled' : null, errorCode: status === 'failed' ? 'AGENT_EXITED' : null, verified: [] }, NOW);

const NOTE = '세포막은 두 겹의 지질로 되어 있습니다';
const pageNote = (messageId: string, s: Seeded, pageIndex = 41, over: Partial<AddProposalInput> = {}): AddProposalInput => ({
  messageId, kind: 'note', key: 'A', label: `${pageIndex + 1}쪽`, body: { text: NOTE },
  place: { kind: 'page', pageIndex, para: null, chunkId: null }, anchor: { kind: 'page', revisionId: s.revisionId, pageIndex }, ...over,
});
const pageCheck = (messageId: string, s: Seeded, pageIndex = 41, over: Partial<AddProposalInput> = {}): AddProposalInput =>
  pageNote(messageId, s, pageIndex, { kind: 'check', body: { question: '세포막은 무엇으로 되어 있습니까?', answer: '두 겹의 지질' }, ...over });
const timeNote = (messageId: string, s: Seeded, media: 'video' | 'audio', cue: [number, number] = [15_500, 18_500], atMs = 15_000, over: Partial<AddProposalInput> = {}): AddProposalInput => ({
  messageId, kind: 'note', key: 'A', label: '0:15', body: { text: '시간 노트' },
  place: { kind: 'time', atMs, startMs: cue[0], endMs: cue[1] }, anchor: { kind: 'time', media, revisionId: s.revisionId, startMs: cue[0], endMs: cue[1] }, ...over,
});
const timeCheck = (messageId: string, s: Seeded, media: 'video' | 'audio', cue: [number, number], atMs: number): AddProposalInput =>
  timeNote(messageId, s, media, cue, atMs, { kind: 'check', label: '0:30', body: { question: '이 문장은 무엇을 말합니까?', answer: '정답' } });

const added = (r: AddProposalResult): ProposalView => {
  if (!r.ok) throw new Error(r.code);
  return r.view;
};
const decide = (repo: ConversationsRepository, messageId: string, ordinal: number, action: 'accept' | 'dismiss' | 'restore' = 'accept', edited?: ProposalBody) =>
  repo.decideProposal({ messageId, ordinal, action, ...(edited === undefined ? {} : { edited }) }, DEPS);
const count = (db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).pluck().get(...p) as number;
const rowsOf = (db: Db, messageId: string) => db.prepare('SELECT * FROM message_proposals WHERE message_id = ? ORDER BY ordinal').all(messageId);
const chunk = (db: Db, sha: string, page: number, index: number, from: number, to: number) => {
  db.prepare(`INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?) ON CONFLICT(sha256, page_index) DO NOTHING`).run(sha, page, '😀'.repeat(18) + 'abc');
  db.prepare(`INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, 'pdf-chunks-1')`).run(sha, page, index, from, to);
  return db.prepare('SELECT id FROM extracted_chunks WHERE sha256 = ? AND page_index = ? AND chunk_index = ?').pluck().get(sha, page, index) as number;
};

describe('addProposal', () => {
  it('numbers one answer\'s proposals 0–3 and answers a fifth with the budget', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    const out = [0, 1, 2, 3, 4].map((n) => repo.addProposal(pageNote(tutorMessageId, s, n), NOW));
    expect(out.slice(0, 4).map((r) => added(r).ordinal)).toEqual([0, 1, 2, 3]);
    expect(out[4]).toEqual({ ok: false, code: 'PROPOSAL_BUDGET' });
    expect(count(db, 'SELECT COUNT(*) FROM message_proposals')).toBe(4);
  });

  it('writes a page place on the anchor a cite of the same page uses, and a time place on the cue\'s shared time anchor', () => {
    const db = freshDb(); const p = seedItem(db); const pdf = session(db, p);
    const page = added(pdf.repo.addProposal(pageNote(pdf.tutorMessageId, p), NOW));
    const [chip] = pdf.repo.finishTurn(pdf.tutorMessageId, { status: 'complete', text: '[[p42]]', stopReason: 'end_turn', errorCode: null,
      verified: [{ kind: 'page', key: 'A', revisionId: p.revisionId, pageIndex: 41, para: null, chunkId: null, label: '42쪽' }] }, NOW);
    expect(page.anchorId).not.toBeNull();
    expect(chip!.anchorId).toBe(page.anchorId);
    expect(count(db, `SELECT COUNT(*) FROM anchors WHERE precision = 'page' AND json_extract(locator_json, '$.pageIndex') = 41`)).toBe(1);
    const v = seedItem(db, { type: 'video' }); const rec = session(db, v);
    const time = added(rec.repo.addProposal(timeNote(rec.tutorMessageId, v, 'video'), NOW));
    expect(db.transaction(() => timeAnchorIn(db, 'video', v.revisionId, 15_500, 18_500).id)()).toBe(time.anchorId);
    expect(time).toMatchObject({ revisionId: v.revisionId, key: 'A', label: '0:15', state: 'pending', result: null });
  });

  it('stores [[t0:15]] on the cue of 0:15.5–0:18.5: the place holds the cited second and the cue', () => {
    const db = freshDb(); const v = seedItem(db, { type: 'video' }); const { repo, tutorMessageId } = session(db, v);
    const view = added(repo.addProposal(timeNote(tutorMessageId, v, 'video', [15_500, 18_500], 15_000), NOW));
    expect(JSON.parse(db.prepare('SELECT place_json FROM message_proposals WHERE message_id = ?').pluck().get(tutorMessageId) as string))
      .toEqual({ kind: 'time', atMs: 15_000, startMs: 15_500, endMs: 18_500 });
    expect(view).toEqual({
      ordinal: 0, kind: 'note', key: 'A', label: '0:15', place: { kind: 'time', atMs: 15_000, startMs: 15_500 }, anchorId: expect.any(String), revisionId: v.revisionId,
      note: { text: '시간 노트' }, check: null, state: 'pending', result: null,
    });
  });

  it('refuses an answer that is no longer streaming with NOT_FOUND, after taking the same proposal while it streamed', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId, userMessageId } = session(db, s);
    expect(repo.addProposal(pageNote(tutorMessageId, s), NOW).ok).toBe(true);
    finish(repo, tutorMessageId);
    expectLearnError(() => repo.addProposal(pageNote(tutorMessageId, s), NOW), 'NOT_FOUND');
    expectLearnError(() => repo.addProposal(pageNote(userMessageId, s), NOW), 'NOT_FOUND');
    expect(count(db, 'SELECT COUNT(*) FROM message_proposals')).toBe(1);
  });

  it('refuses a place its anchor does not match, a key the session does not hold and another item\'s revision', () => {
    const db = freshDb(); const s = seedItem(db); const other = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    expectLearnError(() => repo.addProposal(pageNote(tutorMessageId, s, 41, { anchor: { kind: 'page', revisionId: s.revisionId, pageIndex: 40 } }), NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addProposal(pageNote(tutorMessageId, s, 41, { key: 'B' }), NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addProposal(pageNote(tutorMessageId, other), NOW), 'VALIDATION_FAILED');
    expectLearnError(() => repo.addProposal(timeNote(tutorMessageId, s, 'video'), NOW), 'VALIDATION_FAILED');
    expect(count(db, 'SELECT COUNT(*) FROM message_proposals')).toBe(0);
    expect(repo.addProposal(pageNote(tutorMessageId, s), NOW).ok).toBe(true);
  });
});

describe('decideProposal: accept', () => {
  it('saves a PDF note on a page anchor of its own, with the paragraph, the colour, the origin and a text the body search finds', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    const id = chunk(db, s.asset.sha256, 41, 2, 0, 40);
    const view = added(repo.addProposal(pageNote(tutorMessageId, s, 41, { label: '42쪽 ¶3', place: { kind: 'page', pageIndex: 41, para: 2, chunkId: id } }), NOW));
    expect(view.place).toEqual({ kind: 'page', pageIndex: 41, para: 2, paragraph: { from: 0, to: 40, head: '😀'.repeat(16) } });
    finish(repo, tutorMessageId);
    const { view: after, changed } = decide(repo, tutorMessageId, 0);
    const [note] = new AnnotationsRepository(db).withDeleted(s.itemId).annotations;
    expect(changed).toEqual({ itemId: s.itemId, ids: [note!.id] });
    expect(after).toMatchObject({ state: 'accepted', result: { kind: 'annotation', id: note!.id, live: true } });
    expect(note).toMatchObject({
      type: 'note', color: 3, originMessageId: tutorMessageId, operationId: `proposal:${tutorMessageId}:0`, createdAt: LATER, version: 1, deletedAt: null,
      anchor: { kind: 'pdf', revisionId: s.revisionId, precision: 'page', pageIndex: 41 },
      body: { text: NOTE, para: { index: 2, from: 0, to: 40, head: '😀'.repeat(16) } },
    });
    expect(note!.anchorId).not.toBe(view.anchorId);
    expect(noteItemIds(db, bodyQueryWords('지질로'))).toEqual([s.itemId]);
    expect(db.prepare('SELECT state, annotation_id, card_id, decided_at FROM message_proposals WHERE message_id = ?').get(tutorMessageId))
      .toEqual({ state: 'accepted', annotation_id: note!.id, card_id: null, decided_at: LATER });
  });

  it('a note whose paragraph row is gone saves no para, and its view has no paragraph', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    const id = chunk(db, s.asset.sha256, 41, 2, 0, 40);
    repo.addProposal(pageNote(tutorMessageId, s, 41, { place: { kind: 'page', pageIndex: 41, para: 2, chunkId: id } }), NOW);
    expect(repo.proposals(tutorMessageId)[0]!.place).toMatchObject({ para: 2, paragraph: { from: 0, to: 40 } });
    db.prepare('DELETE FROM extracted_chunks').run();
    expect(repo.proposals(tutorMessageId)[0]!.place).toEqual({ kind: 'page', pageIndex: 41, para: 2, paragraph: null });
    finish(repo, tutorMessageId);
    decide(repo, tutorMessageId, 0);
    expect(new AnnotationsRepository(db).list(s.itemId).annotations[0]!.body).toEqual({ text: NOTE });
  });

  it('saves a time note as a memo at the cue\'s start, and check questions as cards on a time anchor and on a page anchor', () => {
    const db = freshDb(); const annotations = new AnnotationsRepository(db);
    const v = seedItem(db, { type: 'video' }); const rec = session(db, v);
    rec.repo.addProposal(timeNote(rec.tutorMessageId, v, 'video'), NOW);
    rec.repo.addProposal(timeCheck(rec.tutorMessageId, v, 'video', [30_500, 33_000], 30_000), NOW);
    finish(rec.repo, rec.tutorMessageId);
    expect(decide(rec.repo, rec.tutorMessageId, 0).view.result).toMatchObject({ kind: 'annotation', live: true });
    expect(decide(rec.repo, rec.tutorMessageId, 1).view.result).toMatchObject({ kind: 'card', live: true });
    const listed = annotations.list(v.itemId);
    expect(listed.annotations).toMatchObject([{ type: 'memo', color: 3, originMessageId: rec.tutorMessageId, body: { text: '시간 노트' }, anchor: { kind: 'video', revisionId: v.revisionId, startMs: 15_500, endMs: 15_500 } }]);
    expect(listed.cards).toMatchObject([{ kind: 'check', question: '이 문장은 무엇을 말합니까?', answer: '정답', originMessageId: rec.tutorMessageId, anchor: { kind: 'video', revisionId: v.revisionId, startMs: 30_500, endMs: 30_500 } }]);
    const a = seedItem(db, { type: 'audio' }); const sound = session(db, a);
    sound.repo.addProposal(timeNote(sound.tutorMessageId, a, 'audio', [4_000, 6_000], 4_000), NOW);
    finish(sound.repo, sound.tutorMessageId);
    decide(sound.repo, sound.tutorMessageId, 0);
    expect(annotations.list(a.itemId).annotations[0]!.anchor).toEqual({ kind: 'audio', revisionId: a.revisionId, startMs: 4_000, endMs: 4_000 });
    const p = seedItem(db); const doc = session(db, p);
    doc.repo.addProposal(pageCheck(doc.tutorMessageId, p), NOW);
    finish(doc.repo, doc.tutorMessageId);
    const { changed } = decide(doc.repo, doc.tutorMessageId, 0);
    const card = annotations.list(p.itemId).cards[0]!;
    expect(changed).toEqual({ itemId: p.itemId, ids: [card.id] });
    expect(card.anchor).toEqual({ kind: 'pdf', revisionId: p.revisionId, precision: 'page', pageIndex: 41 });
    expect(card.anchorId).not.toBe(doc.repo.proposals(doc.tutorMessageId)[0]!.anchorId);
    expect(db.prepare('SELECT operation_id FROM cards WHERE id = ?').pluck().get(card.id)).toBe(`proposal:${doc.tutorMessageId}:0`);
  });

  it('takes an edited note of 4,000 characters, and refuses 4,001, a question of 501 and an edit of the other kind', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    repo.addProposal(pageNote(tutorMessageId, s), NOW);
    repo.addProposal(pageCheck(tutorMessageId, s), NOW);
    finish(repo, tutorMessageId);
    // Refused by the accept's own check of the edit (its message), before anything is written.
    const BAD = '세션 요청이 올바르지 않습니다.';
    expectLearnError(() => decide(repo, tutorMessageId, 0, 'accept', { text: 'x'.repeat(4_001) }), 'VALIDATION_FAILED', BAD);
    expectLearnError(() => decide(repo, tutorMessageId, 0, 'accept', { question: 'q', answer: 'a' }), 'VALIDATION_FAILED', BAD);
    expectLearnError(() => decide(repo, tutorMessageId, 1, 'accept', { question: 'q'.repeat(501), answer: 'a' }), 'VALIDATION_FAILED', BAD);
    expectLearnError(() => decide(repo, tutorMessageId, 1, 'accept', { text: '노트' }), 'VALIDATION_FAILED', BAD);
    expectLearnError(() => decide(repo, tutorMessageId, 1, 'dismiss', { question: 'q', answer: 'a' }), 'VALIDATION_FAILED', BAD);
    expectLearnError(() => decide(repo, tutorMessageId, 0, 'accept', { text: '   ' }), 'VALIDATION_FAILED', BAD);
    expect(count(db, 'SELECT COUNT(*) FROM annotations') + count(db, 'SELECT COUNT(*) FROM cards')).toBe(0);
    expect(repo.proposals(tutorMessageId).map((p) => p.state)).toEqual(['pending', 'pending']);
    decide(repo, tutorMessageId, 0, 'accept', { text: 'x'.repeat(4_000) });
    decide(repo, tutorMessageId, 1, 'accept', { question: '고친 문제', answer: '고친 정답' });
    const listed = new AnnotationsRepository(db).list(s.itemId);
    expect(listed.annotations[0]!.body).toEqual({ text: 'x'.repeat(4_000) });
    expect(listed.cards[0]).toMatchObject({ question: '고친 문제', answer: '고친 정답' });
  });

  it('refuses a decision its state does not allow with VERSION_CONFLICT and leaves the rows as they were', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    for (const n of [0, 1, 2]) repo.addProposal(pageNote(tutorMessageId, s, n), NOW);
    finish(repo, tutorMessageId);
    decide(repo, tutorMessageId, 0);
    decide(repo, tutorMessageId, 1, 'dismiss');
    const before = rowsOf(db, tutorMessageId);
    for (const [ordinal, action] of [[0, 'accept'], [0, 'dismiss'], [0, 'restore'], [1, 'dismiss'], [1, 'accept'], [2, 'restore']] as const) {
      expectLearnError(() => decide(repo, tutorMessageId, ordinal, action), 'VERSION_CONFLICT', '다른 곳에서 바뀐 제안입니다.');
    }
    expect(rowsOf(db, tutorMessageId)).toEqual(before);
    expect(count(db, 'SELECT COUNT(*) FROM annotations')).toBe(1);
  });

  it('refuses a removed, a trashed and a deleted material, an answer still streaming and a deleted session, and writes nothing', () => {
    const db = freshDb(); const a = seedItem(db); const b = seedItem(db); const { repo, tutorMessageId, conversationId } = session(db, a, [b]);
    repo.addProposal(pageNote(tutorMessageId, b, 3, { key: 'B' }), NOW);
    repo.addProposal(pageNote(tutorMessageId, a), NOW);
    expectLearnError(() => decide(repo, tutorMessageId, 1), 'VALIDATION_FAILED', '답을 받는 중입니다.');
    expectLearnError(() => decide(repo, tutorMessageId, 1, 'dismiss'), 'VALIDATION_FAILED', '답을 받는 중입니다.');
    finish(repo, tutorMessageId);
    repo.removeMaterial(conversationId, 'B', NOW);
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '이 자료는 이 세션에서 뺐습니다.');
    repo.addMaterial(conversationId, b.itemId, NOW);
    new LibraryRepository(db).trash([b.itemId]);
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '이 자료가 휴지통에 있습니다.');
    purgeTrash(db, { itemIds: [b.itemId], collectionIds: [] });
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '삭제된 자료입니다.');
    repo.remove(conversationId, NOW);
    expectLearnError(() => decide(repo, tutorMessageId, 1), 'NOT_FOUND', '제안을 찾을 수 없습니다.');
    expectLearnError(() => decide(repo, tutorMessageId, 3, 'dismiss'), 'NOT_FOUND', '제안을 찾을 수 없습니다.');
    expect(count(db, 'SELECT COUNT(*) FROM annotations') + count(db, 'SELECT COUNT(*) FROM cards')).toBe(0);
    expect(rowsOf(db, tutorMessageId).map((r) => (r as { state: string }).state)).toEqual(['pending', 'pending']);
    // Positive control: the same proposal of the home material is saved once the session is back.
    repo.restore(conversationId);
    expect(decide(repo, tutorMessageId, 1).view.state).toBe('accepted');
    expect(count(db, 'SELECT COUNT(*) FROM annotations')).toBe(1);
  });

  it('refuses a place whose anchor is gone or is not the material\'s own revision', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    repo.addProposal(pageNote(tutorMessageId, s), NOW);
    finish(repo, tutorMessageId);
    const anchorId = repo.proposals(tutorMessageId)[0]!.anchorId!;
    const other = seedItem(db);
    db.prepare('UPDATE anchors SET revision_id = ? WHERE id = ?').run(other.revisionId, anchorId);
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '이 자료에 맞지 않는 자리입니다.');
    db.prepare('UPDATE message_proposals SET anchor_id = NULL WHERE message_id = ?').run(tutorMessageId);
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '이 자료에 맞지 않는 자리입니다.');
    expect(count(db, 'SELECT COUNT(*) FROM annotations')).toBe(0);
  });

  it('refuses a note past 20,000 live annotations with LIMIT_REACHED and keeps the proposal pending', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    repo.addProposal(pageNote(tutorMessageId, s), NOW);
    finish(repo, tutorMessageId);
    const anchor = db.transaction(() => pageAnchorIn(db, s.revisionId, 0).id)();
    const ins = db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'highlight', 1, '{"comment":""}', 1, 'seed', ?, ?)`);
    db.transaction(() => { for (let i = 0; i < ANNOTATION_LIMITS.perItem; i += 1) ins.run(newId(), s.itemId, anchor, NOW, NOW); })();
    const anchors = count(db, 'SELECT COUNT(*) FROM anchors');
    expectLearnError(() => decide(repo, tutorMessageId, 0), 'LIMIT_REACHED');
    expect(repo.proposals(tutorMessageId)[0]).toMatchObject({ state: 'pending', result: null });
    expect(count(db, 'SELECT COUNT(*) FROM annotations')).toBe(ANNOTATION_LIMITS.perItem);
    expect(count(db, 'SELECT COUNT(*) FROM anchors')).toBe(anchors);
  });

  it('only the accepted proposal makes a row: the two left alone make none', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    repo.addProposal(pageNote(tutorMessageId, s, 1), NOW);
    repo.addProposal(pageCheck(tutorMessageId, s, 2), NOW);
    repo.addProposal(pageNote(tutorMessageId, s, 3), NOW);
    finish(repo, tutorMessageId);
    expect(count(db, 'SELECT COUNT(*) FROM annotations') + count(db, 'SELECT COUNT(*) FROM cards')).toBe(0);
    decide(repo, tutorMessageId, 2);
    const listed = new AnnotationsRepository(db).list(s.itemId);
    expect(listed.annotations.map((n) => (n.anchor as { pageIndex: number }).pageIndex)).toEqual([3]);
    expect(listed.cards).toEqual([]);
    expect(repo.proposals(tutorMessageId).map((p) => p.state)).toEqual(['pending', 'pending', 'accepted']);
  });

  it('a deleted note or card reads as no longer there, and once swept the result is gone while the state stays accepted', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    const annotations = new AnnotationsRepository(db);
    repo.addProposal(pageNote(tutorMessageId, s), NOW);
    repo.addProposal(pageCheck(tutorMessageId, s), NOW);
    finish(repo, tutorMessageId);
    const note = decide(repo, tutorMessageId, 0).view.result!;
    const card = decide(repo, tutorMessageId, 1).view.result!;
    expect(repo.proposals(tutorMessageId).map((p) => p.result?.live)).toEqual([true, true]);
    annotations.apply(s.itemId, newId(), [{ op: 'delete', id: note.id, expectedVersion: 1 }, { op: 'deleteCard', id: card.id, expectedVersion: 1 }], LATER);
    expect(repo.proposals(tutorMessageId).map((p) => p.result)).toEqual([{ kind: 'annotation', id: note.id, live: false }, { kind: 'card', id: card.id, live: false }]);
    expect(annotations.sweepDeleted(SWEEP)).toBe(2);
    expect(repo.proposals(tutorMessageId).map((p) => [p.state, p.result])).toEqual([['accepted', null], ['accepted', null]]);
  });

  it('accepts the proposals of a failed and of a stopped answer, the same proposal refused while its answer streamed', () => {
    const db = freshDb(); const s = seedItem(db);
    for (const status of ['failed', 'stopped'] as const) {
      const { repo, tutorMessageId } = session(db, s);
      repo.addProposal(pageNote(tutorMessageId, s), NOW);
      expectLearnError(() => decide(repo, tutorMessageId, 0), 'VALIDATION_FAILED', '답을 받는 중입니다.');
      finish(repo, tutorMessageId, status);
      expect(decide(repo, tutorMessageId, 0).view.state).toBe('accepted');
      expect(count(db, 'SELECT COUNT(*) FROM annotations WHERE origin_message_id = ?', tutorMessageId)).toBe(1);
    }
  });
});

describe('decideProposal: dismiss and restore', () => {
  it('a dismissal and a restore move the state and its time and write nothing; the restored card can then be saved', () => {
    const db = freshDb(); const s = seedItem(db); const { repo, tutorMessageId } = session(db, s);
    repo.addProposal(pageNote(tutorMessageId, s), NOW);
    finish(repo, tutorMessageId);
    expect(decide(repo, tutorMessageId, 0, 'dismiss')).toEqual({ view: expect.objectContaining({ state: 'dismissed', result: null }), changed: null });
    expect(db.prepare('SELECT state, decided_at FROM message_proposals').get()).toEqual({ state: 'dismissed', decided_at: LATER });
    expect(decide(repo, tutorMessageId, 0, 'restore')).toEqual({ view: expect.objectContaining({ state: 'pending', result: null }), changed: null });
    expect(db.prepare('SELECT state, decided_at FROM message_proposals').get()).toEqual({ state: 'pending', decided_at: null });
    expect(count(db, 'SELECT COUNT(*) FROM annotations')).toBe(0);
    expect(decide(repo, tutorMessageId, 0).view.state).toBe('accepted');
  });
});

describe('paragraphOfChunk', () => {
  it('reads a paragraph row\'s range and its first 16 code points, and null for an unknown id and for null', () => {
    const db = freshDb(); const s = seedItem(db);
    const id = chunk(db, s.asset.sha256, 41, 2, 4, 40);
    expect(paragraphOfChunk(db, id)).toEqual({ from: 4, to: 40, head: '😀'.repeat(16) });
    expect(paragraphOfChunk(db, id + 1)).toBeNull();
    expect(paragraphOfChunk(db, null)).toBeNull();
  });
});
