import type { Db } from './connection';

/** The first 16 code points count in JS: SQLite's substr counts code points of its own and would cut a pair of UTF-16 units wrong. */
const HEAD_POINTS = 16;
const headOf = (text: string, from: number, to: number): string => [...text.slice(from, to)].slice(0, HEAD_POINTS).join('');

/**
 * The one read of a paragraph row: its range in the page's stored text and its first 16 code points; null for no id and once the row is gone
 * (the page's text was written again). A cite's chip and a proposal's place and accepted note all read it here.
 */
export function paragraphOfChunk(db: Db, chunkId: number | null): { from: number; to: number; head: string } | null {
  if (chunkId === null) return null;
  const r = db.prepare(`SELECT c.char_from, c.char_to, p.text FROM extracted_chunks c JOIN page_texts p ON p.sha256 = c.sha256 AND p.page_index = c.page_index WHERE c.id = ?`)
    .get(chunkId) as { char_from: number; char_to: number; text: string } | undefined;
  return r ? { from: r.char_from, to: r.char_to, head: headOf(r.text, r.char_from, r.char_to) } : null;
}
