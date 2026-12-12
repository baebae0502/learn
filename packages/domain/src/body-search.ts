import type { AnnotationType } from './annotations';
export const PDF_TEXT_EXTRACTOR = 'pdf-text-2';
export const PDF_TEXT_EXTRACTOR_V1 = 'pdf-text-1';
/** The paragraph rules a v2 extraction cut its pages by. */
export const PDF_CHUNKER = 'pdf-para-1';
/** The longest paragraph and the most paragraphs on one page. */
export const PARAGRAPH_LIMITS = { chars: 3_000, perPage: 400 } as const;
export const extractKey = (sha256: string, extractor: string = PDF_TEXT_EXTRACTOR): string => `extract:${sha256}:${extractor}`;

export const TEXT_LIMITS = {
  maxFileBytes: 512 * 1024 * 1024, maxPages: 5000, maxPageChars: 100_000, maxDocChars: 10_000_000,
  batchPages: 20, batchChars: 500_000, messageGapMs: 30_000, jobMs: 15 * 60_000, attempts: 3,
  emptyPerPage: 10, restartEvery: 50, idleMs: 30_000, startDelayMs: 5_000, likeChunk: 2000, pagesShown: 20,
  /** The waits before the body text loop starts again after an unexpected error, in a row (a run that settles a job begins the count again). */
  loopRestartMs: [1_000, 5_000, 30_000],
} as const;

export type BodyTextFailure = 'locked' | 'damaged' | 'too-large' | 'gave-up';
export type BodyTextState =
  | { state: 'pending' }
  | { state: 'done'; pages: number; truncated: boolean }
  | { state: 'empty'; pages: number }
  | { state: 'failed'; reason: BodyTextFailure };

export interface ExtractPayload { sha256: string; type: 'pdf'; nextPage: number; pages: number | null; numPages: number | null; chars: number; truncated: boolean }

/** Private-use marks around a match in a snippet; the screen turns them into highlights. */
export const MARK_START = '';
export const MARK_END = '';

/** A matching page of a PDF, and a matching cue of a video (the time it starts at; `track` is the subtitle's asset id when the video has several). */
export interface PageMatch { kind: 'page'; pageIndex: number; snippet: string }
export interface TimeMatch { kind: 'time'; startMs: number; snippet: string; track: string | null }
/** A note, a comment, a memo or a frame text of the item that holds the words; `pageIndex` (a PDF) or `atMs` (a video or audio) is where it sits. */
export interface NoteMatch { kind: 'note'; annotationId: string; type: AnnotationType; pageIndex: number | null; atMs: number | null; snippet: string }
export type BodyMatch = PageMatch | TimeMatch | NoteMatch;
/** `total` counts every kind; `noteTotal` the notes among them. */
export interface BodyMatches { matches: BodyMatch[]; total: number; noteTotal: number }

/** Body words: three or more code points go to the trigram index, exactly two to a scan. */
export interface BodyWords { fts: string[]; like: string[] }

const MAX_BODY_WORDS = 8;

export function bodyQueryWords(query: string): BodyWords {
  const words = [...new Set(query.normalize('NFC').split(/\s+/u).filter((w) => w !== ''))].slice(0, MAX_BODY_WORDS);
  const out: BodyWords = { fts: [], like: [] };
  for (const w of words) {
    const n = [...w].length;
    if (n >= 3) out.fts.push(w);
    else if (n === 2) out.like.push(w);
  }
  return out;
}

export const hasBodyWords = (w: BodyWords): boolean => w.fts.length + w.like.length > 0;

/**
 * The one body word the find bar opens on at a page the body search matched. The page holds every word, but pdf.js finds a
 * query as one phrase, so words that are not side by side there would find nothing on that page, or move on to a later one.
 * The longest word in code points (a three-letter one before a two-letter one), the first on a tie. A query with no body word
 * has no matched page and is kept as it is.
 */
export function findWordOf(query: string): string {
  const { fts, like } = bodyQueryWords(query);
  let best: string | undefined;
  for (const w of [...fts, ...like]) if (best === undefined || [...w].length > [...best].length) best = w;
  return best ?? query;
}

/** Each word is one quoted phrase (a quote inside is doubled), all of them required on the same page. */
export function ftsMatch(words: readonly string[]): string {
  return words.map((w) => `"${w.replace(/"/g, '""')}"`).join(' AND ');
}

export function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const SNIPPET_BEFORE = 20;
const SNIPPET_AFTER = 28;
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** LIKE ignores case for ASCII letters only, so a word's ASCII letters match both cases and the rest match exactly. */
const asciiInsensitive = (word: string): string =>
  [...word].map((c) => (/[A-Za-z]/.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : escapeRegExp(c))).join('');

/** Merged [start, end) ranges of every word's matches in `text`. */
function matchRanges(text: string, words: readonly string[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const w of words) {
    for (const m of text.matchAll(new RegExp(asciiInsensitive(w), 'gu'))) ranges.push([m.index, m.index + m[0].length]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** SQLite's LIKE folds ASCII letters only; this folds the same ones and keeps every other character, so a place in the folded text is a place in the text. */
const foldAscii = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The first place (UTF-16) any of the two-letter words lies in `text`, the way LIKE reads it; -1 when none does. */
export function firstLikeAt(text: string, words: readonly string[]): number {
  const folded = foldAscii(text);
  let at = -1;
  for (const w of words) {
    const i = folded.indexOf(foldAscii(w));
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  return at;
}

const isSpace = (c: string | undefined): boolean => c === undefined || /\s/u.test(c);

/** `whole`: a text of up to this many characters is kept whole (a cue is a sentence: its row's own clamp cuts it). */
export function likeSnippet(text: string, words: readonly string[], whole = 0): string {
  const all = matchRanges(text, words);
  const first = all[0];
  if (!first) return text.slice(0, Math.max(SNIPPET_BEFORE + SNIPPET_AFTER, whole));
  const keep = text.length <= whole;
  let start = keep ? 0 : Math.max(0, first[0] - SNIPPET_BEFORE);
  let end = keep ? text.length : Math.min(text.length, first[1] + SNIPPET_AFTER);
  // Cuts fall between words, never inside the first match.
  if (start > 0) {
    while (start < first[0] && !isSpace(text[start - 1])) start++;
    while (start < first[0] && isSpace(text[start])) start++;
  }
  if (end < text.length) {
    while (end > first[1] && !isSpace(text[end])) end--;
    while (end > first[1] && isSpace(text[end - 1])) end--;
  }
  let out = '';
  let at = start;
  for (const [s, e] of all) {
    if (e <= start || s >= end) continue;
    const a = Math.max(s, start);
    const b = Math.min(e, end);
    out += text.slice(at, a) + MARK_START + text.slice(a, b) + MARK_END;
    at = b;
  }
  out += text.slice(at, end);
  return `${start > 0 ? '…' : ''}${out}${end < text.length ? '…' : ''}`;
}
