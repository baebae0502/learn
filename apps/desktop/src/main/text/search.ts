import { bodyItemIds, bodyLikeChunks, bodyPages, cueItemIds, cueLikeChunks, cueMatches, noteItemIds, noteLikeChunks, noteMatches, type Db } from '@learn/db';
import { LearnError, bodyQueryWords, hasBodyWords, TEXT_LIMITS, type BodyMatch, type BodyMatches } from '@learn/domain';
import { mainStrings } from '../strings';

const cancelled = (): LearnError => new LearnError('CANCELLED', mainStrings.jobs.cancelled);

/**
 * The items with a page (a PDF), a cue (a video) or a note that holds every word of `query`. Without a body word (a single letter)
 * nothing is searched. Words of three letters go to the index in one statement each for pages and cues; a query of two-letter
 * words alone scans the page texts, then the cue texts and the note texts in chunks and lets the process breathe between them, so a newer
 * query can stop it.
 */
export async function searchBody(db: Db, query: string, signal: AbortSignal, chunk?: number): Promise<{ itemIds: string[]; searched: boolean }> {
  const words = bodyQueryWords(query);
  if (!hasBodyWords(words)) return { itemIds: [], searched: false };
  if (words.fts.length > 0) {
    // A newer query may have come while this one waited: the statement is not started for nothing.
    if (signal.aborted) throw cancelled();
    const ids = new Set(bodyItemIds(db, words));
    if (signal.aborted) throw cancelled();
    for (const id of cueItemIds(db, words)) ids.add(id);
    if (signal.aborted) throw cancelled();
    for (const id of noteItemIds(db, words)) ids.add(id);
    if (signal.aborted) throw cancelled();
    return { itemIds: [...ids], searched: true };
  }
  const found = new Set<string>();
  for (const chunks of [bodyLikeChunks(db, words.like, chunk), cueLikeChunks(db, words.like, chunk), noteLikeChunks(db, words.like, chunk)]) {
    for (const ids of chunks) {
      for (const id of ids) found.add(id);
      await new Promise((resolve) => setImmediate(resolve));
      if (signal.aborted) throw cancelled();
    }
  }
  return { itemIds: [...found], searched: true };
}

/**
 * The matches of one item: a PDF's pages in page order, a video's cues by start time, and its notes among them in reading order (a page
 * row before the notes of its page, a cue before the notes at its time). The first twenty rows; `total` counts every match and
 * `noteTotal` the notes. The trash has no body matches; any other kind of item has none.
 */
export function searchMatches(db: Db, itemId: string, query: string): BodyMatches {
  const none: BodyMatches = { matches: [], total: 0, noteTotal: 0 };
  const words = bodyQueryWords(query);
  if (!hasBodyWords(words)) return none;
  const row = db
    .prepare(
      `SELECT i.type, i.deleted_at AS deletedAt, a.sha256
       FROM items i JOIN item_assets ia ON ia.item_id = i.id AND ia.role = 'original' JOIN assets a ON a.id = ia.asset_id
       WHERE i.id = ?`,
    )
    .get(itemId) as { type: string; deletedAt: string | null; sha256: string } | undefined;
  if (!row) throw new LearnError('NOT_FOUND', mainStrings.itemFile.noItem);
  if (row.deletedAt !== null) return none;
  const isPdf = row.type === 'pdf';
  if (!isPdf && row.type !== 'video' && row.type !== 'audio') return none;
  let own: BodyMatch[];
  let ownTotal: number;
  if (isPdf) {
    const { pages, total } = bodyPages(db, row.sha256, words);
    own = pages.map((p) => ({ kind: 'page' as const, pageIndex: p.pageIndex, snippet: p.snippet }));
    ownTotal = total;
  } else {
    const cues = cueMatches(db, itemId, words);
    own = cues.matches;
    ownTotal = cues.total;
  }
  const notes = noteMatches(db, itemId, words);
  if (notes.total === 0) return { matches: own, total: ownTotal, noteTotal: 0 };
  // Both lists are in order already; each one's first twenty are all the first twenty of the two can hold.
  const placeOf = (m: BodyMatch): number => (m.kind === 'page' ? m.pageIndex : m.kind === 'time' ? m.startMs : (isPdf ? m.pageIndex : m.atMs) ?? 0);
  const merged: BodyMatch[] = [];
  let i = 0;
  let j = 0;
  while (merged.length < TEXT_LIMITS.pagesShown && (i < own.length || j < notes.matches.length)) {
    const o = own[i];
    const n = notes.matches[j];
    if (o !== undefined && (n === undefined || placeOf(o) <= placeOf(n))) {
      merged.push(o);
      i += 1;
    } else if (n !== undefined) {
      merged.push(n);
      j += 1;
    }
  }
  return { matches: merged, total: ownTotal + notes.total, noteTotal: notes.total };
}
