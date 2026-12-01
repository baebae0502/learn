import { countsTowardLimit, type LibraryItem, type SessionMaterial } from '@learn/domain';
import { matchKorean, type Match } from '../palette/hangul';
import { matchScore, tieBreak } from '../palette/items';

/** Why a row cannot be taken: the item is already in the session, a file that is is the same revision, or its file is gone (spec 5.1). */
export type MaterialRowState = 'ok' | 'inSession' | 'sameFile' | 'missing';

/** Spec 5.1: the picker lists eight at most, so it never scrolls. */
export const MATERIAL_ROWS_MAX = 8;

const PICKABLE: ReadonlySet<LibraryItem['type']> = new Set(['pdf', 'video', 'audio']);

function stateOf(item: LibraryItem, inSession: ReadonlySet<string>, revisions: ReadonlySet<string>): MaterialRowState {
  if (inSession.has(item.id)) return 'inSession';
  if (revisions.has(item.revisionId)) return 'sameFile';
  return item.availability === 'missing' ? 'missing' : 'ok';
}

/**
 * Spec 5.1 L15: the picker's rows — pdf, video and audio of the library list (it holds nothing from the trash), matched on the title by the
 * palette's matchKorean and ordered by its matchScore and tie rule, eight at most; with no query the last opened first. A row the
 * session cannot take stays, with its reason: `session.active` (the materials main counts: active and trashed) and `session.pending` are the materials it has (a new session's pending
 * ones are item ids).
 */
export function materialRows(
  items: readonly LibraryItem[],
  query: string,
  session: { active: readonly SessionMaterial[]; pending: readonly string[] },
): Array<{ item: LibraryItem; state: MaterialRowState; match: Match | null }> {
  const inSession = new Set<string>(session.pending);
  for (const m of session.active) if (countsTowardLimit(m.state) && m.itemId !== null) inSession.add(m.itemId);
  const revisions = new Set<string>();
  for (const m of session.active) if (countsTowardLimit(m.state) && m.revisionId !== null) revisions.add(m.revisionId);
  for (const item of items) if (session.pending.includes(item.id)) revisions.add(item.revisionId);
  const q = query.trim();
  const rows: Array<{ item: LibraryItem; match: Match | null; score: number }> = [];
  for (const item of items) {
    if (!PICKABLE.has(item.type)) continue;
    const match = q === '' ? null : matchKorean(q, item.title);
    if (q !== '' && match === null) continue;
    rows.push({ item, match, score: q === '' ? 0 : matchScore(match) });
  }
  rows.sort((a, b) => a.score - b.score || tieBreak(a.item, b.item));
  return rows.slice(0, MATERIAL_ROWS_MAX).map(({ item, match }) => ({ item, match, state: stateOf(item, inSession, revisions) }));
}
