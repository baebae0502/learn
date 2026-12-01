import { buildPageText, cleanPageText, PARAGRAPH_LIMITS } from '@learn/domain';

/** The part of a pdf.js text item the paragraph rules read. */
export interface ParaItem {
  str: string;
  hasEOL: boolean;
  transform: readonly number[];
  width: number;
  height: number;
}
/** A paragraph's place in the page text: UTF-16, `to` excluded. */
export type ParaRange = readonly [from: number, to: number];

interface Line {
  text: string;
  blank: boolean;
  /** The line's place in the raw text, its line end included. */
  from: number;
  to: number;
  y: number;
  x0: number;
  x1: number;
  h: number;
  horizontal: boolean;
}

const SENTENCE_END = /[.!?。:”")]\s*$/u;
const HYPHEN_END = /\p{L}-$/u;
const LETTER_START = /^\p{L}/u;

const finite = (n: number): number => (Number.isFinite(n) ? n : 0);

function linesOf(items: readonly ParaItem[], starts: readonly number[]): Line[] {
  const lines: Line[] = [];
  let first = 0;
  const close = (last: number): void => {
    let text = '';
    let y: number | null = null;
    let x0 = Infinity;
    let x1 = -Infinity;
    let h = 0;
    let horizontal = true;
    for (let i = first; i <= last; i++) {
      const item = items[i]!;
      text += item.str;
      if (item.str.trim() === '') continue;
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = item.transform;
      y ??= finite(f);
      x0 = Math.min(x0, finite(e));
      x1 = Math.max(x1, finite(e) + finite(item.width));
      h = Math.max(h, finite(item.height));
      if (!(Math.abs(b) < 0.01 * Math.abs(a) && Math.abs(c) < 0.01 * Math.abs(d))) horizontal = false;
    }
    const lastItem = items[last]!;
    const from = starts[first]!;
    const to = starts[last]! + lastItem.str.length + (lastItem.hasEOL ? 1 : 0);
    lines.push({ text, blank: text.trim() === '', from, to, y: y ?? 0, x0, x1, h, horizontal });
    first = last + 1;
  };
  for (let i = 0; i < items.length; i++) if (items[i]!.hasEOL) close(i);
  if (first < items.length) close(items.length - 1);
  return lines;
}

/** The middle of the values; of an even number, the upper one, so that a doubtful page is split less. */
const median = (values: number[]): number => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** The text size most of the characters have. */
function pageSize(lines: readonly Line[]): number {
  const body = lines.filter((l) => !l.blank).map((l) => ({ h: l.h, n: l.text.trim().length }));
  body.sort((a, b) => a.h - b.h);
  const total = body.reduce((sum, l) => sum + l.n, 0);
  let seen = 0;
  for (const l of body) {
    seen += l.n;
    if (seen * 2 >= total) return l.h;
  }
  return 0;
}

const overlaps = (a: Line, b: Line): boolean => a.x0 < b.x1 && b.x0 < a.x1;

/** The gap between neighbouring lines of one column; a page with no such pair has 1.2 text lines. */
function lineGap(lines: readonly Line[], size: number): number {
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const above = lines[i - 1]!;
    const below = lines[i]!;
    const drop = above.y - below.y;
    if (!above.blank && !below.blank && drop > 0 && drop <= 3 * size && overlaps(above, below)) gaps.push(drop);
  }
  return gaps.length > 0 ? median(gaps) : 1.2 * size;
}

/** The first line of each piece, found by the rules of spec 7.2 (1–5). */
function breaksOf(lines: readonly Line[]): number[] {
  const body = lines.filter((l) => !l.blank);
  if (body.length === 0) return [];
  const size = pageSize(lines);
  const geometry = body.every((l) => l.horizontal) && size > 0 && Number.isFinite(size);
  const gap = geometry ? lineGap(lines, size) : 0;
  const breaks: number[] = [];
  let last: Line | null = null;
  let blankBetween = false;
  // The paragraph so far: how many lines, the smallest left edge after its first line, the largest right edge.
  let count = 0;
  let restX0 = Infinity;
  let maxX1 = -Infinity;
  lines.forEach((now, i) => {
    if (now.blank) {
      blankBetween = true;
      return;
    }
    if (last !== null) {
      const joined = !blankBetween && HYPHEN_END.test(last.text) && LETTER_START.test(now.text);
      let split = blankBetween;
      if (!blankBetween && !joined && geometry) {
        const sameColumn = overlaps(last, now);
        const indent = now.x0 - restX0;
        split =
          (sameColumn && last.y - now.y > gap + 0.5 * size) ||
          (count >= 2 && indent >= 0.8 * size && indent <= 6 * size) ||
          (count >= 2 && last.x1 < maxX1 - 4 * size && SENTENCE_END.test(last.text)) ||
          Math.abs(now.h - last.h) > 0.2 * Math.max(last.h, now.h);
      }
      if (split) {
        breaks.push(i);
        count = 0;
      }
    }
    if (count === 0) {
      count = 1;
      restX0 = Infinity;
      maxX1 = now.x1;
    } else {
      count += 1;
      restX0 = Math.min(restX0, now.x0);
      maxX1 = Math.max(maxX1, now.x1);
    }
    last = now;
    blankBetween = false;
  });
  return breaks;
}

/** One paragraph of the page text, cut into ranges of at most 3,000 characters (rule 7), up to the page's limit. */
function cutParagraph(text: string, from: number, to: number, out: ParaRange[]): void {
  while (to - from > PARAGRAPH_LIMITS.chars && out.length < PARAGRAPH_LIMITS.perPage) {
    const window = text.slice(from, from + PARAGRAPH_LIMITS.chars);
    let end = -1;
    for (const m of window.matchAll(/[.!?。]\s/gu)) end = m.index + 1;
    if (end <= 0) end = window.search(/\s\S*$/u);
    if (end <= 0) {
      end = PARAGRAPH_LIMITS.chars;
      const unit = window.charCodeAt(end - 1);
      if (unit >= 0xd800 && unit <= 0xdbff) end -= 1;
    }
    out.push([from, from + end]);
    from += end;
    while (from < to && /\s/u.test(text[from]!)) from += 1;
  }
  if (out.length < PARAGRAPH_LIMITS.perPage && to > from) out.push([from, to]);
}

/** A whole text as paragraphs: one, cut at 3,000; none for no text. */
export function paragraphsOfText(text: string): ParaRange[] {
  const out: ParaRange[] = [];
  if (text !== '') cutParagraph(text, 0, text.length, out);
  return out;
}

/** The ranges that lie inside a text that was cut shorter than the one they were made for. */
export function clipParagraphs(ranges: readonly ParaRange[], text: string): ParaRange[] {
  const out: ParaRange[] = [];
  for (const [from, end] of ranges) {
    let to = Math.min(end, text.length);
    while (to > from && text[to - 1] === ' ') to -= 1;
    const unit = to > from ? text.charCodeAt(to - 1) : 0;
    if (unit >= 0xd800 && unit <= 0xdbff) to -= 1;
    if (to > from) out.push([from, to]);
  }
  return out;
}

/**
 * The paragraph ranges of cleanPageText(buildPageText(items).text) (spec 7.2). Where the rules are in doubt the page has
 * fewer paragraphs, not more: pieces that do not rebuild the page text make the whole page one paragraph.
 */
export function splitParagraphs(items: readonly ParaItem[]): ParaRange[] {
  const { text: raw, starts } = buildPageText(items);
  const page = cleanPageText(raw);
  if (page === '') return [];
  const lines = linesOf(items, starts);
  const cuts = breaksOf(lines);
  const edges = [0, ...cuts, lines.length];
  const pieces: string[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const piece = cleanPageText(raw.slice(lines[edges[k]!]!.from, lines[edges[k + 1]! - 1]!.to));
    if (piece !== '') pieces.push(piece);
  }
  if (pieces.join(' ') !== page) return paragraphsOfText(page);
  const out: ParaRange[] = [];
  let at = 0;
  for (const piece of pieces) {
    if (out.length >= PARAGRAPH_LIMITS.perPage) break;
    cutParagraph(page, at, at + piece.length, out);
    at += piece.length + 1;
  }
  return out;
}
