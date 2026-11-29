import { DAY_MS, type ToolOutcome } from './tutor';
import { formatClock } from './video';

export const CITE_RE = /\[\[p([1-9][0-9]{0,5})\]\]/g;
export const TIME_CITE_RE = /\[\[t(?:([0-9]{1,2}):([0-5][0-9])|([0-9]{1,3})):([0-5][0-9])\]\]/g;
export type Cite = { kind: 'page'; pageIndex: number } | { kind: 'time'; atMs: number };
export interface CiteMark { index: number; length: number; cite: Cite }
export const citeToken = (pageIndex: number): string => `[[p${pageIndex + 1}]]`;
export const timeCiteToken = (atMs: number, durationMs: number): string => `[[t${formatClock(atMs, durationMs)}]]`;

/** [start, end) of each code region, sorted by start and not overlapping: ``` fences (from a line-start fence to the next fence) and `inline` spans. */
function codeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const fence = /^```/gm;
  let open: number | null = null;
  for (let m = fence.exec(text); m; m = fence.exec(text)) {
    if (open === null) open = m.index;
    else {
      ranges.push([open, m.index + 3]);
      open = null;
    }
  }
  // An unclosed fence hides everything after it on purpose, so a streaming partial never mis-cites.
  if (open !== null) ranges.push([open, text.length]);
  const fences = ranges.length;
  // Both lists are in text order, so one forward pointer over the fences replaces a scan of every range per match.
  let f = 0;
  const inline = /`[^`\n]+`/g;
  for (let m = inline.exec(text); m; m = inline.exec(text)) {
    while (f < fences && ranges[f]![1] <= m.index) f += 1;
    if (f < fences && ranges[f]![0] <= m.index) continue;
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** Whether each ascending index falls outside the ranges: one pointer moves forward, so n lookups cost n plus the ranges. */
function outsideCodeAt(code: ReadonlyArray<[number, number]>): (at: number) => boolean {
  let k = 0;
  let last = -1;
  return (at) => {
    if (at < last) k = 0;
    last = at;
    while (k < code.length && code[k]![1] <= at) k += 1;
    return !(k < code.length && code[k]![0] <= at);
  };
}

const citeKey = (c: Cite): string => (c.kind === 'page' ? `p${c.pageIndex}` : `t${c.atMs}`);

/** Both kinds of token outside code, in text order. */
export function citeMarks(text: string): CiteMark[] {
  const code = codeRanges(text);
  const marks: CiteMark[] = [];
  const pageOutside = outsideCodeAt(code);
  for (const m of text.matchAll(CITE_RE)) {
    if (pageOutside(m.index)) marks.push({ index: m.index, length: m[0].length, cite: { kind: 'page', pageIndex: Number(m[1]) - 1 } });
  }
  const timeOutside = outsideCodeAt(code);
  for (const m of text.matchAll(TIME_CITE_RE)) {
    if (!timeOutside(m.index)) continue;
    const seconds = m[3] === undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[4]) : Number(m[3]) * 60 + Number(m[4]);
    const atMs = seconds * 1000;
    if (atMs >= DAY_MS) continue;
    marks.push({ index: m.index, length: m[0].length, cite: { kind: 'time', atMs } });
  }
  return marks.sort((a, b) => a.index - b.index);
}

/** Each cited page once, in the order first cited. */
export function citedPages(text: string): number[] {
  const pages = citeMarks(text).flatMap((m) => (m.cite.kind === 'page' ? [m.cite.pageIndex] : []));
  return [...new Set(pages)];
}

/** Each cited second once (as ms), first-cited order. */
export function citedTimes(text: string): number[] {
  const times = citeMarks(text).flatMap((m) => (m.cite.kind === 'time' ? [m.cite.atMs] : []));
  return [...new Set(times)];
}

export interface ReadSpan { tool: string; outcome: ToolOutcome; pageFrom: number | null; pageTo: number | null }

/** The pages read_pdf_pages returned in this turn: ok, limited and duplicate. */
export function verifiedPages(reads: readonly ReadSpan[]): Set<number> {
  const pages = new Set<number>();
  for (const r of reads) {
    if (r.tool !== 'read_pdf_pages') continue;
    if (r.outcome !== 'ok' && r.outcome !== 'limited' && r.outcome !== 'duplicate') continue;
    if (r.pageFrom === null || r.pageTo === null) continue;
    for (let p = r.pageFrom; p <= r.pageTo; p += 1) pages.add(p);
  }
  return pages;
}

export interface CueSpan { startMs: number; endMs: number }
export type CiteMaterial = { kind: 'pdf'; pageCount: number } | { kind: 'time'; durationMs: number; cues: readonly CueSpan[] };
export type VerifiedCite = { kind: 'page'; pageIndex: number } | { kind: 'time'; atMs: number; cue: CueSpan };
export interface UnverifiedCite { cite: Cite; outside: boolean }
export interface CitationCheck { verified: VerifiedCite[]; unverified: UnverifiedCite[] }

/**
 * The cue each cited second meets: one second of the cue's span counts (the cite names a second, not an instant), earliest start, then
 * earliest end. One sweep of the seconds in order over the cues in start order, so an answer's cost is its cues plus its cites, not
 * their product: a cue that ends by a second ends by every later one, so the first cue still open only moves forward.
 */
function cuesAt(seconds: readonly number[], cues: readonly CueSpan[]): Map<number, CueSpan> {
  const byStart = [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const met = new Map<number, CueSpan>();
  let open = 0;
  for (const atMs of [...seconds].sort((a, b) => a - b)) {
    while (open < byStart.length && byStart[open]!.endMs <= atMs) open += 1;
    const cue = byStart[open];
    if (cue !== undefined && cue.startMs < atMs + 1000) met.set(atMs, cue);
  }
  return met;
}

/** Every distinct cite once, in the order the text first names it. */
function distinctCites(text: string): Cite[] {
  const seen = new Set<string>();
  const out: Cite[] = [];
  for (const { cite } of citeMarks(text)) {
    const key = citeKey(cite);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cite);
  }
  return out;
}

export function checkCitations(text: string, reads: readonly ReadSpan[], material: CiteMaterial): CitationCheck {
  const read = material.kind === 'pdf' ? verifiedPages(reads) : null;
  const check: CitationCheck = { verified: [], unverified: [] };
  const cites = distinctCites(text);
  const met = material.kind === 'time' ? cuesAt(cites.flatMap((c) => (c.kind === 'time' && c.atMs < material.durationMs ? [c.atMs] : [])), material.cues) : null;
  for (const cite of cites) {
    if (cite.kind === 'page') {
      if (material.kind !== 'pdf') check.unverified.push({ cite, outside: true });
      else if (cite.pageIndex < material.pageCount && read?.has(cite.pageIndex)) check.verified.push({ kind: 'page', pageIndex: cite.pageIndex });
      else check.unverified.push({ cite, outside: cite.pageIndex >= material.pageCount });
    } else if (material.kind !== 'time' || cite.atMs >= material.durationMs) {
      check.unverified.push({ cite, outside: true });
    } else {
      const cue = met?.get(cite.atMs);
      if (cue) check.verified.push({ kind: 'time', atMs: cite.atMs, cue });
      else check.unverified.push({ cite, outside: false });
    }
  }
  return check;
}

/** The seconds a finished answer's stored time sources hold (a frame the question carried is no cite). */
export const storedTimes = (sources: ReadonlyArray<{ atMs: number | null; frame: boolean }>): Set<number> =>
  new Set(sources.flatMap((s) => (s.atMs !== null && !s.frame ? [s.atMs] : [])));

/** The check of a finished time answer by its stored sources (P-19), main's and the renderer's: a cited second is verified when a source holds it. */
export function checkStoredTimes(text: string, stored: ReadonlySet<number>, durationMs: number): Pick<CitationCheck, 'unverified'> {
  const unverified: UnverifiedCite[] = [];
  for (const cite of distinctCites(text)) {
    if (cite.kind === 'page') unverified.push({ cite, outside: true });
    else if (!stored.has(cite.atMs)) unverified.push({ cite, outside: cite.atMs >= durationMs });
  }
  return { unverified };
}

/** The answer as copied: each token replaced by the caller's label for a verified cite or its "no source" word. */
export function citationCopyText(
  text: string,
  verified: { pages: ReadonlySet<number>; times?: ReadonlySet<number> },
  label: { page(page1: number): string; time?(atMs: number): string; none: string },
): string {
  let out = '';
  let at = 0;
  for (const m of citeMarks(text)) {
    const c = m.cite;
    let word = label.none;
    if (c.kind === 'page') {
      if (verified.pages.has(c.pageIndex)) word = label.page(c.pageIndex + 1);
    } else if (verified.times?.has(c.atMs) && label.time) word = label.time(c.atMs);
    out += text.slice(at, m.index) + word;
    at = m.index + m.length;
  }
  return out + text.slice(at);
}

/** What a reground asks to read first: the unverified cites inside the material, in order. */
export function regroundTargets(check: Pick<CitationCheck, 'unverified'>): Cite[] {
  return check.unverified.filter((u) => !u.outside).map((u) => u.cite);
}
