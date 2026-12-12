import type { Db } from './connection';

/** A span or region anchor a passage made is kept while a message, a session's context, an annotation, a card or a proposal still points at it. */
export const ANCHOR_IN_USE = `SELECT EXISTS (SELECT 1 FROM message_sources WHERE anchor_id = @id) OR EXISTS (SELECT 1 FROM conversation_context WHERE anchor_id = @id)
                       OR EXISTS (SELECT 1 FROM annotations WHERE anchor_id = @id) OR EXISTS (SELECT 1 FROM cards WHERE anchor_id = @id)
                       OR EXISTS (SELECT 1 FROM message_proposals WHERE anchor_id = @id)`;

/** Deletes the anchors among `ids` that nothing points at; inside the caller's transaction. */
export function sweepAnchors(db: Db, ids: readonly string[]): void {
  if (ids.length === 0) return;
  const used = db.prepare(ANCHOR_IN_USE).pluck();
  const del = db.prepare('DELETE FROM anchors WHERE id = ?');
  for (const id of new Set(ids)) if (!used.get({ id })) del.run(id);
}

/**
 * The span and region anchors these sessions made, to be swept after they go: the passages' (a page anchor is shared by every session, so never
 * one), the opening span anchors and the places their proposals name. Time cites are span anchors too, so a cited interval no one else uses goes
 * with its last session.
 */
export function attachedAnchorsOf(db: Db, conversationIds: readonly string[]): string[] {
  if (conversationIds.length === 0) return [];
  const ids = JSON.stringify(conversationIds);
  return db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id JOIN messages m ON m.id = s.message_id
                     WHERE m.conversation_id IN (SELECT value FROM json_each(?)) AND a.precision IN ('span', 'region')
                     UNION SELECT c.anchor_id FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id
                     WHERE c.conversation_id IN (SELECT value FROM json_each(?)) AND a.precision = 'span'
                     UNION SELECT p.anchor_id FROM message_proposals p JOIN anchors a ON a.id = p.anchor_id JOIN messages m ON m.id = p.message_id
                     WHERE m.conversation_id IN (SELECT value FROM json_each(?)) AND a.precision IN ('span', 'region')`).pluck().all(ids, ids, ids) as string[];
}

/** The span and region anchors (a recording's places) these messages' proposals hold: a page anchor is every session's, never swept with one. */
export function proposalSpanAnchorsOf(db: Db, messageIds: readonly string[]): string[] {
  if (messageIds.length === 0) return [];
  return db.prepare(`SELECT DISTINCT p.anchor_id FROM message_proposals p JOIN anchors a ON a.id = p.anchor_id
                     WHERE p.message_id IN (SELECT value FROM json_each(?)) AND a.precision IN ('span', 'region')`).pluck().all(JSON.stringify(messageIds)) as string[];
}
