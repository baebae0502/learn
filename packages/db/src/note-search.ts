import { TEXT_LIMITS, ftsMatch, sortReading, likePattern, likeSnippet, readingPlace, type AnnotationType, type BodyWords, type NoteMatch } from '@learn/domain';
import { anchorOfRow, type AnchorDbRow } from './anchors-repository';
import type { Db } from './connection';

/** Texts of the notes that are not deleted, on items outside the trash (a deleted note keeps its text row for a restore). */
const LIVE_JOIN = `JOIN annotations n ON n.id = t.annotation_id AND n.deleted_at IS NULL
  JOIN items i ON i.id = n.item_id AND i.deleted_at IS NULL`;
/** The same join with the order fixed: annotation_texts is the outer loop, so an id range reads only its own rows. */
const CHUNK_JOIN = LIVE_JOIN.replace(/\bJOIN\b/g, 'CROSS JOIN');
const LIKE_CLAUSE = " AND t.text LIKE ? ESCAPE '\\'";

/** What the id statements read of each matching note: its item and its anchor's row, to see that the note can be shown. */
const ANCHOR_COLUMNS = 'i.id AS itemId, a.id AS aId, a.locator_json, a.text_json, a.status AS aStatus, a.schema_version AS aSchema';
interface ItemNote { itemId: string; aId: string; locator_json: string; text_json: string | null; aStatus: AnchorDbRow['status']; aSchema: number }

/**
 * The items among `rows` with a note whose anchor still reads: the match rows leave out a note whose anchor does not (noteMatches), so an item
 * with only such notes is no match (it would show 0 matches). An item is parsed until one of its notes reads.
 */
function itemsWithShownNote(rows: readonly ItemNote[]): string[] {
  const ok = new Set<string>();
  for (const r of rows) {
    if (ok.has(r.itemId)) continue;
    if (anchorOfRow({ id: r.aId, locator_json: r.locator_json, text_json: r.text_json, status: r.aStatus, schema_version: r.aSchema })) ok.add(r.itemId);
  }
  return [...ok];
}

/** The items with a note that holds every word: one note must have them all, and its anchor must read (as the rows' own). */
export function noteItemIds(db: Db, words: BodyWords): string[] {
  const sql = `SELECT ${ANCHOR_COLUMNS} FROM annotation_texts_fts f JOIN annotation_texts t ON t.id = f.rowid ${LIVE_JOIN}
               JOIN anchors a ON a.id = n.anchor_id
               WHERE annotation_texts_fts MATCH ?${LIKE_CLAUSE.repeat(words.like.length)}`;
  return itemsWithShownNote(db.prepare(sql).all(ftsMatch(words.fts), ...words.like.map(likePattern)) as ItemNote[]);
}

/** The statement of one id range (exported for its query-plan test). */
export const NOTE_LIKE_CHUNK_SQL = (likes: number): string =>
  `SELECT ${ANCHOR_COLUMNS} FROM annotation_texts t ${CHUNK_JOIN} CROSS JOIN anchors a ON a.id = n.anchor_id WHERE t.id > ? AND t.id <= ?${LIKE_CLAUSE.repeat(likes)}`;

/** Two-letter words cannot use the index: the texts are scanned in id ranges so the caller can look at its abort signal between them. */
export function* noteLikeChunks(db: Db, like: readonly string[], chunk: number = TEXT_LIMITS.likeChunk): Generator<string[], void, void> {
  if (like.length === 0) return;
  const max = (db.prepare('SELECT MAX(id) FROM annotation_texts').pluck().get() as number | null) ?? 0;
  const stmt = db.prepare(NOTE_LIKE_CHUNK_SQL(like.length));
  const patterns = like.map(likePattern);
  for (let lo = 0; lo < max; lo += chunk) yield itemsWithShownNote(stmt.all(lo, lo + chunk, ...patterns) as ItemNote[]);
}

/**
 * How one item's notes that match a trigram query are found; CROSS JOIN fixes the order of each plan, as the page search's plans are.
 * - 'notes': the item's own notes are the outer loop and the index is asked for each by rowid. Right for few notes.
 * - 'index': the index is the outer loop (the word's matches in the whole library) and this item's are kept. A word costs its matches in
 *   the library, whatever the item's size: slower than the walk for a few notes, far faster for a thousand.
 */
export type NotesPlan = 'notes' | 'index';
/** The most notes walked one by one; an item with more is read from the index. */
export const NOTE_WALK_MAX = 64;

const COLUMNS = 'n.id AS id, n.type AS type, n.created_at AS createdAt, t.id AS textId, a.id AS aId, a.locator_json, a.text_json, a.status AS aStatus, a.schema_version AS aSchema';
/** The statements of each plan (exported for their query-plan tests). */
export const NOTES_FROM = (likes: number, plan: NotesPlan): string =>
  `FROM ${plan === 'notes' ? 'annotations n CROSS JOIN annotation_texts t ON t.annotation_id = n.id CROSS JOIN annotation_texts_fts f ON f.rowid = t.id'
    : 'annotation_texts_fts f CROSS JOIN annotation_texts t ON t.id = f.rowid CROSS JOIN annotations n ON n.id = t.annotation_id'}
   CROSS JOIN anchors a ON a.id = n.anchor_id
   WHERE n.item_id = ? AND n.deleted_at IS NULL AND annotation_texts_fts MATCH ?${LIKE_CLAUSE.repeat(likes)}`;
export const NOTES_SQL = (likes: number, plan: NotesPlan): string => `SELECT ${COLUMNS} ${NOTES_FROM(likes, plan)}`;
/** Words of two letters alone: the item's notes, scanned. */
export const NOTES_SCAN_SQL = (likes: number): string =>
  `SELECT ${COLUMNS}, t.text AS text FROM annotations n CROSS JOIN annotation_texts t ON t.annotation_id = n.id CROSS JOIN anchors a ON a.id = n.anchor_id
   WHERE n.item_id = ? AND n.deleted_at IS NULL${LIKE_CLAUSE.repeat(likes)}`;

interface NoteRow { id: string; type: AnnotationType; createdAt: string; textId: number; aId: string; locator_json: string; text_json: string | null; aStatus: AnchorDbRow['status']; aSchema: number; text?: string }

/**
 * The notes of one item that hold every word, in reading order (the notes pane's), a snippet each for the first twenty; `total` counts
 * all of them. A note whose anchor no longer reads is left out.
 */
export function noteMatches(db: Db, itemId: string, words: BodyWords): { matches: NoteMatch[]; total: number } {
  const likes = words.like.map(likePattern);
  if (words.fts.length === 0 && likes.length === 0) return { matches: [], total: 0 };
  if (db.prepare('SELECT 1 FROM items WHERE id = ? AND deleted_at IS NULL').get(itemId) === undefined) return { matches: [], total: 0 };
  const match = words.fts.length > 0 ? ftsMatch(words.fts) : '';
  let rows: NoteRow[];
  if (words.fts.length > 0) {
    const count = db.prepare("SELECT COUNT(*) FROM annotations WHERE item_id = ? AND deleted_at IS NULL").pluck().get(itemId) as number;
    const plan: NotesPlan = count <= NOTE_WALK_MAX ? 'notes' : 'index';
    rows = db.prepare(NOTES_SQL(likes.length, plan)).all(itemId, match, ...likes) as NoteRow[];
  } else {
    rows = db.prepare(NOTES_SCAN_SQL(likes.length)).all(itemId, ...likes) as NoteRow[];
  }
  const placed = rows.flatMap((r) => {
    const anchor = anchorOfRow({ id: r.aId, locator_json: r.locator_json, text_json: r.text_json, status: r.aStatus, schema_version: r.aSchema })?.anchor;
    return anchor ? [{ row: r, anchor }] : [];
  });
  const order = new Map(sortReading(placed.map((x) => ({ anchor: x.anchor, createdAt: x.row.createdAt, id: x.row.id }))).map((o, i) => [o.id, i] as const));
  placed.sort((x, y) => order.get(x.row.id)! - order.get(y.row.id)!);
  const shown = placed.slice(0, TEXT_LIMITS.pagesShown);
  const snippets = new Map<number, string>();
  if (words.fts.length > 0 && shown.length > 0) {
    const ids = shown.map((s) => s.row.textId);
    const marked = db
      .prepare(`SELECT rowid AS id, snippet(annotation_texts_fts, 0, char(57344), char(57345), '…', 48) AS cut FROM annotation_texts_fts WHERE annotation_texts_fts MATCH ? AND rowid IN (${ids.map(() => '?').join(',')})`)
      .all(match, ...ids) as Array<{ id: number; cut: string }>;
    for (const m of marked) snippets.set(m.id, m.cut);
  }
  return {
    matches: shown.map(({ row, anchor }) => {
      const place = readingPlace(anchor);
      return {
        kind: 'note' as const, annotationId: row.id, type: row.type, pageIndex: place.pageIndex, atMs: place.atMs,
        snippet: row.text !== undefined ? likeSnippet(row.text, words.like) : (snippets.get(row.textId) ?? ''),
      };
    }),
    total: placed.length,
  };
}
