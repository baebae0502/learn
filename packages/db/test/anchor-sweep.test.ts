import { describe, expect, it } from 'vitest';
import { newId, type PdfRegionAnchor, type PdfSpanAnchor } from '@learn/domain';
import { AnchorsRepository, ConversationsRepository, attachedAnchorsOf, sweepAnchors, type Db } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const NOW = '2026-11-10T09:31:00.000Z';
const span = (revisionId: string, pageIndex: number): PdfSpanAnchor => ({ kind: 'pdf', revisionId, precision: 'span', pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } } });
const region = (revisionId: string): PdfRegionAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex: 1, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' });
const has = (db: Db, id: string) => db.prepare('SELECT COUNT(*) FROM anchors WHERE id = ?').pluck().get(id) === 1;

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
});
