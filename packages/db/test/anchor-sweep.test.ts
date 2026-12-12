import { describe, expect, it } from 'vitest';
import { newId, type PdfRegionAnchor, type PdfSpanAnchor, type ProposalView } from '@learn/domain';
import { AnchorsRepository, AnnotationsRepository, ConversationsRepository, addProposal, attachedAnchorsOf, proposalSpanAnchorsOf, sweepAnchors, type AddProposalInput, type Db } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const NOW = '2026-11-10T09:31:00.000Z';
const BEFORE = '2026-11-10T09:00:00.000Z';
const LATER = '2026-11-11T00:00:00.000Z';
const span = (revisionId: string, pageIndex: number): PdfSpanAnchor => ({ kind: 'pdf', revisionId, precision: 'span', pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } } });
const region = (revisionId: string): PdfRegionAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex: 1, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' });
const has = (db: Db, id: string) => db.prepare('SELECT COUNT(*) FROM anchors WHERE id = ?').pluck().get(id) === 1;

/** A video item and a session on it, its first answer streaming. */
function seedTimeSession(db: Db): { itemId: string; revisionId: string; conversationId: string; answerId: string } {
  const v = seedItem(db, { type: 'video' });
  const t = new ConversationsRepository(db).beginTurn({ conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 }, materials: [],
    user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: NOW });
  return { itemId: v.itemId, revisionId: v.revisionId, conversationId: t.conversationId, answerId: t.tutorMessageId };
}
/** A note proposal on the cue of 0:12–0:15 (its messageId is the caller's). */
const timeProposal = (s: { revisionId: string; answerId: string }): AddProposalInput => ({
  messageId: s.answerId, kind: 'note', key: 'A', label: '0:12', body: { text: 'x' },
  place: { kind: 'time', atMs: 12_000, startMs: 12_000, endMs: 15_000 }, anchor: { kind: 'time', media: 'video', revisionId: s.revisionId, startMs: 12_000, endMs: 15_000 },
});
const finishAnswer = (db: Db, s: { answerId: string }) =>
  new ConversationsRepository(db).finishTurn(s.answerId, { status: 'complete', text: 'a', stopReason: 'end_turn', errorCode: null, verified: [] }, NOW);
const deleteSession = (db: Db, conversationId: string, at: string) => new ConversationsRepository(db).remove(conversationId, at);
/** A time memo at 0:12 on an anchor of its own. */
function writeMemo(db: Db, s: { itemId: string; revisionId: string }): { id: string; anchorId: string } {
  const id = newId();
  new AnnotationsRepository(db).apply(s.itemId, newId(), [{ op: 'create', annotation: { id, type: 'memo', color: 1, anchor: { kind: 'video', revisionId: s.revisionId, startMs: 12_000, endMs: 12_000 }, body: { text: 'm' } } }], NOW);
  return { id, anchorId: db.prepare('SELECT anchor_id FROM annotations WHERE id = ?').pluck().get(id) as string };
}
function softDelete(db: Db, id: string, at: string): void {
  const itemId = db.prepare('SELECT item_id FROM annotations WHERE id = ?').pluck().get(id) as string;
  new AnnotationsRepository(db).apply(itemId, newId(), [{ op: 'delete', id, expectedVersion: 1 }], at);
}

describe('anchor sweep', () => {
  it('deletes the anchors nothing points at and keeps those a source, a session context or an annotation still uses', () => {
    const db = freshDb(); const s = seedItem(db); const anchors = new AnchorsRepository(db);
    const [free, noted, sourced, context] = [anchors.create(span(s.revisionId, 1)), anchors.create(span(s.revisionId, 2)), anchors.create(span(s.revisionId, 3)), anchors.create(span(s.revisionId, 4))];
    const repo = new ConversationsRepository(db);
    const t = repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [], user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: NOW });
    db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', ?, ?, ?)`).run(newId(), s.itemId, noted!.id, newId(), NOW, NOW);
    db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label) VALUES (?, 'attached', 0, ?, 3, '4쪽')`).run(t.userMessageId, sourced!.id);
    db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES (?, ?, 'attached', ?)`).run(t.conversationId, context!.id, NOW);
    sweepAnchors(db, [free!.id, noted!.id, sourced!.id, context!.id, newId()]);
    expect([free, noted, sourced, context].map((a) => has(db, a!.id))).toEqual([false, true, true, true]);
    sweepAnchors(db, []);
  });

  it('attachedAnchorsOf names the span and region anchors of the passages and the opening span anchors of these sessions only, never a page anchor', () => {
    const db = freshDb(); const a = seedItem(db); const v = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    const sent = { selection: 2, replayedTurns: 0, preamble: true };
    const text = { kind: 'text' as const, key: 'A' as const, revisionId: a.revisionId, anchor: span(a.revisionId, 7), quote: 'q', label: '8쪽', question: null };
    const box = { kind: 'region' as const, key: 'A' as const, revisionId: a.revisionId, anchor: region(a.revisionId), quote: null, label: '2쪽 영역', question: null, image: { width: 4, height: 3, bytes: new Uint8Array([1]), sha256: 'a'.repeat(64) } };
    const x = repo.beginTurn({ conversationId: null, itemId: a.itemId, revisionId: a.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [], user: { kind: 'question', text: 'q', sent, passages: [text, box] }, now: NOW });
    const y = repo.beginTurn({ conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 5000 }, materials: [], user: { kind: 'question', text: 'q', sent, passages: [] }, now: NOW });
    const ids = (c: string) => attachedAnchorsOf(db, [c]);
    const kinds = (list: string[]) => list.map((id) => db.prepare('SELECT kind || \':\' || precision FROM anchors WHERE id = ?').pluck().get(id)).sort();
    expect(kinds(ids(x.conversationId))).toEqual(['pdf:page', 'pdf:region', 'pdf:span'].filter((k) => k !== 'pdf:page'));
    expect(kinds(ids(y.conversationId))).toEqual(['video:span']);
    expect(kinds(attachedAnchorsOf(db, [x.conversationId, y.conversationId]))).toEqual(['pdf:region', 'pdf:span', 'video:span']);
    expect(attachedAnchorsOf(db, [])).toEqual([]);
  });

  it('a proposal holds an anchor while it is there, and its session takes it away (m9b carry)', () => {
    // (a) A time proposal's span anchor goes with its session's purge (a cite of the same cue elsewhere keeping it is the table's positive control).
    // (b) A proposal that points at a swept annotation's own anchor (made by SQL — no app path makes one): sweepDeleted leaves the anchor
    //     (ANCHOR_IN_USE sees the proposal), and the purge of the proposal's session then sweeps it.
    const db = freshDb(); const s = seedTimeSession(db);                       // a video item, a session, a streaming answer (this file's helper)
    const { view } = addProposal(db, { ...timeProposal(s), messageId: s.answerId }, NOW) as { ok: true; view: ProposalView };
    finishAnswer(db, s); deleteSession(db, s.conversationId, BEFORE);
    new ConversationsRepository(db).repairAtStartup(NOW, LATER);
    expect(has(db, view.anchorId!)).toBe(false);
    const t = seedTimeSession(db); const n = writeMemo(db, t);                 // an annotation with its own anchor
    db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, material_key, anchor_id, place_json, label, body_json, state, created_at) VALUES (?, 0, 'note', 'A', ?, ?, '0:12', '{"text":"x"}', 'pending', ?)`)
      .run(t.answerId, n.anchorId, JSON.stringify({ kind: 'time', atMs: 12_000, startMs: 12_000, endMs: 15_000 }), NOW);
    softDelete(db, n.id, BEFORE); new AnnotationsRepository(db).sweepDeleted(LATER);
    expect(has(db, n.anchorId)).toBe(true);
    finishAnswer(db, t); deleteSession(db, t.conversationId, BEFORE); new ConversationsRepository(db).repairAtStartup(NOW, LATER);
    expect(has(db, n.anchorId)).toBe(false);
  });

  it('proposalSpanAnchorsOf and attachedAnchorsOf name a time proposal\'s anchor and never a page proposal\'s', () => {
    const db = freshDb(); const v = seedTimeSession(db); const p = seedItem(db); const repo = new ConversationsRepository(db);
    const doc = repo.beginTurn({ conversationId: null, itemId: p.itemId, revisionId: p.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 }, materials: [],
      user: { kind: 'question', text: 'q', sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: NOW });
    const time = repo.addProposal(timeProposal(v), NOW) as { ok: true; view: ProposalView };
    const page = repo.addProposal({ messageId: doc.tutorMessageId, kind: 'note', key: 'A', label: '2쪽', body: { text: 'x' }, place: { kind: 'page', pageIndex: 1, para: null, chunkId: null },
      anchor: { kind: 'page', revisionId: p.revisionId, pageIndex: 1 } }, NOW) as { ok: true; view: ProposalView };
    expect(page.view.anchorId).not.toBeNull();
    expect(proposalSpanAnchorsOf(db, [v.answerId, doc.tutorMessageId])).toEqual([time.view.anchorId]);
    expect(attachedAnchorsOf(db, [v.conversationId])).toContain(time.view.anchorId);
    expect(attachedAnchorsOf(db, [doc.conversationId])).not.toContain(page.view.anchorId);
    expect(proposalSpanAnchorsOf(db, [])).toEqual([]);
  });
});
