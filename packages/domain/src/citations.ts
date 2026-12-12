import { DAY_MS, type MaterialKey, type ToolOutcome } from './tutor';
import { formatClock } from './video';

/** Spec 6.6 L23: one grammar for every cite — an optional key, then a page with an optional paragraph, or a time. */
export const CITE_RE = /\[\[(?:([A-Z]):)?(?:p([1-9][0-9]{0,5})(?: ?¶ ?([1-9][0-9]{0,2}))?|t(?:([0-9]{1,2}):([0-5][0-9])|([0-9]{1,3})):([0-5][0-9]))\]\]/g;
/** The longest token, [[B:p999999 ¶ 999]]: the slice a token is looked for in. */
export const CITE_MAX = 19;
/** A key left out is always A (spec 6.6 L22). para and pageIndex are 0-based. */
export type Cite = { key: MaterialKey; kind: 'page'; pageIndex: number; para: number | null } | { key: MaterialKey; kind: 'time'; atMs: number };
export interface CiteMark { index: number; length: number; cite: Cite }

/** The cite a match of CITE_RE stands for; null for a time of a day or more, which stays text. */
export function citeOfMatch(m: RegExpMatchArray): Cite | null {
  const key = (m[1] ?? 'A') as MaterialKey;
  if (m[2] !== undefined) return { key, kind: 'page', pageIndex: Number(m[2]) - 1, para: m[3] === undefined ? null : Number(m[3]) - 1 };
  const seconds = m[6] === undefined ? Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[7]) : Number(m[6]) * 60 + Number(m[7]);
  return seconds * 1000 >= DAY_MS ? null : { key, kind: 'time', atMs: seconds * 1000 };
}

export const citeToken = (pageIndex: number, o: { key?: MaterialKey; para?: number | null } = {}): string =>
  `[[${o.key === undefined ? '' : `${o.key}:`}p${pageIndex + 1}${o.para === undefined || o.para === null ? '' : `¶${o.para + 1}`}]]`;
export const timeCiteToken = (atMs: number, durationMs: number, key?: MaterialKey): string => `[[${key === undefined ? '' : `${key}:`}t${formatClock(atMs, durationMs)}]]`;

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
  return (at) => {
    while (k < code.length && code[k]![1] <= at) k += 1;
    return !(k < code.length && code[k]![0] <= at);
  };
}

/** The key a cite and its stored source share: `${key}:p${pageIndex}:${para ?? '-'}` or `${key}:t${atMs}`. */
export const storedCiteKey = (c: Cite): string => (c.kind === 'page' ? `${c.key}:p${c.pageIndex}:${c.para ?? '-'}` : `${c.key}:t${c.atMs}`);

/** The stored key of a source a finished answer kept; null for a frame the question carried, which is no cite. */
export function sourceCiteKey(s: { key: MaterialKey; para: number | null; pageIndex: number | null; atMs: number | null; frame: boolean }): string | null {
  if (s.frame) return null;
  if (s.atMs !== null) return `${s.key}:t${s.atMs}`;
  return s.pageIndex === null ? null : `${s.key}:p${s.pageIndex}:${s.para ?? '-'}`;
}

/** Every token outside code, in text order. */
export function citeMarks(text: string): CiteMark[] {
  const outside = outsideCodeAt(codeRanges(text));
  const marks: CiteMark[] = [];
  // matchAll walks the text forward, so the pointer in `outside` only moves forward too.
  for (const m of text.matchAll(CITE_RE)) {
    if (!outside(m.index)) continue;
    const cite = citeOfMatch(m);
    if (cite !== null) marks.push({ index: m.index, length: m[0].length, cite });
  }
  return marks;
}

export interface CueSpan { startMs: number; endMs: number }
/** A read_pdf_pages record of the turn (ok, limited, duplicate): its material, 0-based pages, and whether it carried ¶ marks. */
export interface PageRead { key: MaterialKey; from: number; to: number; marks: boolean }
export interface ReadUnits { pages: readonly PageRead[]; cues: ReadonlyMap<MaterialKey, readonly CueSpan[]> }

/** A tool record as far as a page read goes: main's stored reads have no key (the session's one material, A), a tool chip has one or null. */
export interface PageReadSource { tool: string; outcome: ToolOutcome; pageFrom: number | null; pageTo: number | null; key?: MaterialKey | null }

/** The pages read_pdf_pages returned in a turn: ok, limited and duplicate; a record without a key is of A. */
export function pageReadsOf(records: readonly PageReadSource[], marks = false): PageRead[] {
  return records.flatMap((r) => (r.tool === 'read_pdf_pages' && (r.outcome === 'ok' || r.outcome === 'limited' || r.outcome === 'duplicate') && r.pageFrom !== null && r.pageTo !== null
    ? [{ key: r.key ?? 'A', from: r.pageFrom, to: r.pageTo, marks }] : []));
}

/** Whether a read of this material holds the page (a paragraph needs one that carried its marks). */
export const readsPage = (reads: readonly PageRead[], key: MaterialKey, pageIndex: number, marked = false): boolean =>
  reads.some((r) => r.key === key && r.from <= pageIndex && pageIndex <= r.to && (!marked || r.marks));

/** P-10: a page's paragraph count and how many of them start inside the 12,000 characters a page is returned with. */
export interface ParagraphFacts { count: number; shown: number }
export type CiteMaterial =
  | { kind: 'pdf'; pageCount: number; paragraphs(pageIndex: number): ParagraphFacts | null }
  | { kind: 'time'; durationMs: number | null };
export type CiteMaterials = ReadonlyMap<MaterialKey, CiteMaterial | 'removed' | 'inactive'>;
export type VerifiedCite = { key: MaterialKey; kind: 'page'; pageIndex: number; para: number | null } | { key: MaterialKey; kind: 'time'; atMs: number; cue: CueSpan };
export type Outside = false | 'length' | 'para' | 'key' | 'removed';
/** P-12: detail is the page count or the length in ms for 'length', the page's paragraph count for 'para' (null: no marks), else null. */
export interface UnverifiedCite { cite: Cite; outside: Outside; detail: number | null }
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

/** Every distinct cite once (by its stored key), in the order the text first names it. */
function distinctCites(text: string): Cite[] {
  const seen = new Set<string>();
  const out: Cite[] = [];
  for (const { cite } of citeMarks(text)) {
    const key = storedCiteKey(cite);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cite);
  }
  return out;
}

/** Why a cite is outside its material, apart from what was read: the reason and its detail, or false when it lies inside. */
function outsideOf(cite: Cite, material: CiteMaterial | 'removed' | 'inactive' | undefined): { outside: Exclude<Outside, false>; detail: number | null } | false {
  if (material === undefined) return { outside: 'key', detail: null };
  if (material === 'removed' || material === 'inactive') return { outside: 'removed', detail: null };
  if (cite.kind === 'page') {
    // A page cite of a recording (or a time cite of a document) names nothing in it: past its end, with no length to say.
    if (material.kind !== 'pdf') return { outside: 'length', detail: null };
    if (cite.pageIndex >= material.pageCount) return { outside: 'length', detail: material.pageCount };
    if (cite.para === null) return false;
    const facts = material.paragraphs(cite.pageIndex);
    return facts === null || cite.para >= facts.count ? { outside: 'para', detail: facts === null ? null : facts.count } : false;
  }
  if (material.kind !== 'time') return { outside: 'length', detail: null };
  return material.durationMs !== null && cite.atMs >= material.durationMs ? { outside: 'length', detail: material.durationMs } : false;
}

export function checkCitations(text: string, units: ReadUnits, materials: CiteMaterials): CitationCheck {
  const check: CitationCheck = { verified: [], unverified: [] };
  const cites = distinctCites(text);
  const seconds = new Map<MaterialKey, number[]>();
  const outsides = cites.map((cite) => outsideOf(cite, materials.get(cite.key)));
  cites.forEach((cite, i) => {
    if (cite.kind !== 'time' || outsides[i] !== false) return;
    const list = seconds.get(cite.key);
    if (list) list.push(cite.atMs);
    else seconds.set(cite.key, [cite.atMs]);
  });
  const met = new Map<MaterialKey, Map<number, CueSpan>>();
  for (const [key, list] of seconds) met.set(key, cuesAt(list, units.cues.get(key) ?? []));
  cites.forEach((cite, i) => {
    const why = outsides[i]!;
    if (why !== false) {
      check.unverified.push({ cite, outside: why.outside, detail: why.detail });
    } else if (cite.kind === 'page') {
      const para = materials.get(cite.key);
      // The paragraph marks reach only as far as the page's first 12,000 characters, which `shown` counts.
      const shown = cite.para === null || para === undefined || para === 'removed' || para === 'inactive' || para.kind !== 'pdf' ? 0 : (para.paragraphs(cite.pageIndex)?.shown ?? 0);
      const read = cite.para === null ? readsPage(units.pages, cite.key, cite.pageIndex, false) : cite.para < shown && readsPage(units.pages, cite.key, cite.pageIndex, true);
      if (read) check.verified.push({ key: cite.key, kind: 'page', pageIndex: cite.pageIndex, para: cite.para });
      else check.unverified.push({ cite, outside: false, detail: null });
    } else {
      const cue = met.get(cite.key)?.get(cite.atMs);
      if (cue) check.verified.push({ key: cite.key, kind: 'time', atMs: cite.atMs, cue });
      else check.unverified.push({ cite, outside: false, detail: null });
    }
  });
  return check;
}

/**
 * P-12: a finished answer judged by its stored sources — a cite is verified when one holds it; the others get 6.7's reasons.
 * A material taken out of the session (or in the trash) is the reason even for a cite a stored source holds: the chip no longer goes anywhere.
 */
export function checkStored(text: string, stored: ReadonlySet<string>, materials: CiteMaterials): UnverifiedCite[] {
  const unverified: UnverifiedCite[] = [];
  for (const cite of distinctCites(text)) {
    const material = materials.get(cite.key);
    if (material !== 'removed' && material !== 'inactive' && stored.has(storedCiteKey(cite))) continue;
    const why = outsideOf(cite, material);
    unverified.push(why === false ? { cite, outside: false, detail: null } : { cite, outside: why.outside, detail: why.detail });
  }
  return unverified;
}

/** The keys an answer cites, first-cited order (the copy's legend). */
export function citedKeys(text: string): MaterialKey[] {
  return [...new Set(citeMarks(text).map((m) => m.cite.key))];
}

/**
 * The answer as copied: each token replaced by the caller's label for a verified cite (in parentheses) or its "no source" word. A key
 * shows when it is not A or the answer cites two materials or more, and then a legend of the keys it cited ends the text.
 */
export function citationCopyText(
  text: string,
  verified: ReadonlySet<string>,
  label: { page(page1: number, para1: number | null): string; time(atMs: number, key: MaterialKey): string; none: string },
  titles?: ReadonlyMap<MaterialKey, string>,
): string {
  const keys = citedKeys(text);
  const keyed = keys.length >= 2 || keys.some((k) => k !== 'A');
  let out = '';
  let at = 0;
  for (const m of citeMarks(text)) {
    const c = m.cite;
    let word = label.none;
    if (verified.has(storedCiteKey(c))) {
      const body = c.kind === 'page' ? label.page(c.pageIndex + 1, c.para === null ? null : c.para + 1) : label.time(c.atMs, c.key);
      word = `(${keyed ? `${c.key}: ` : ''}${body})`;
    }
    out += text.slice(at, m.index) + word;
    at = m.index + m.length;
  }
  out += text.slice(at);
  const legend = keyed ? keys.flatMap((k) => (titles?.has(k) ? [`${k}: ${titles.get(k)}`] : [])) : [];
  return legend.length === 0 ? out : `${out}\n\n${legend.join('\n')}`;
}

/** The unverified cites inside their material (outside === false), in order: what a reground asks to read first. */
export function regroundTargets(check: { unverified: readonly UnverifiedCite[] }): Cite[] {
  return check.unverified.filter((u) => u.outside === false).map((u) => u.cite);
}

/** What a reground asks to read of one material: its pages and paragraphs (0-based, as cited) or its times. */
export interface RegroundGroup {
  key: MaterialKey;
  places: Array<{ pageIndex: number; para: number | null }>;
  times: number[];
}

/**
 * The places a reground asks to read, by material in the order the answer first cited each, and inside one pages, then paragraphs, then times, each once in the order cited.
 * Reading a page returns every paragraph of it (spec 7.6), so a paragraph of a page that is itself asked is left out. The bubble and the
 * agent's instruction are both written from this list.
 */
export function regroundGroups(targets: readonly Cite[]): RegroundGroup[] {
  const groups = new Map<MaterialKey, RegroundGroup>();
  for (const c of targets) {
    const g = groups.get(c.key) ?? { key: c.key, places: [], times: [] };
    groups.set(c.key, g);
    if (c.kind === 'time') {
      if (!g.times.includes(c.atMs)) g.times.push(c.atMs);
    } else if (!g.places.some((p) => p.pageIndex === c.pageIndex && p.para === c.para)) g.places.push({ pageIndex: c.pageIndex, para: c.para });
  }
  for (const g of groups.values()) {
    const whole = new Set(g.places.flatMap((p) => (p.para === null ? [p.pageIndex] : [])));
    // Pages first, then paragraphs, each in the order cited (spec 6.10: 쪽 · 문단 · 시간, in that order).
    const kept = g.places.filter((p) => p.para === null || !whole.has(p.pageIndex));
    g.places = [...kept.filter((p) => p.para === null), ...kept.filter((p) => p.para !== null)];
  }
  return [...groups.values()];
}

/** The words of the reground sentence: the renderer's (strings/tutor.ts `unverified`), the one place both readers of it take them from. */
export interface RegroundWords {
  placePage(page: number): string;
  placePara(page: number, para: number): string;
  placeTimes(first: string, ...more: string[]): string;
  joined(first: string, ...more: string[]): string;
  placeKeyed(key: string, place: string): string;
  askPlaces(first: string, ...more: string[]): string;
}

/**
 * The reground turn's sentence (spec 6.10, 14), as the transcript's bubble shows it and the session export writes it: the places its answer is
 * to read first, as the answer before it left them unverified inside its materials; null for none. The places are grouped by material (the
 * letter stands once for a group, and only when the answer cited more than A) and a group joins its pages and paragraphs, then its times, by
 * the caller's words; groups are joined by commas. `clock` writes a time by its material's length; without it the times are not named (a
 * document session's reader has no length to write them by).
 */
export function regroundAsk(check: Pick<CitationCheck, 'unverified'>, words: RegroundWords, clock: ((atMs: number, key: MaterialKey) => string) | null): string | null {
  const targets = regroundTargets(check).filter((c) => c.kind === 'page' || clock !== null);
  if (targets.length === 0) return null;
  const keys = new Set(targets.map((c) => c.key));
  const keyed = keys.size >= 2 || !keys.has('A');
  const groups = regroundGroups(targets).map((g) => {
    const places = g.places.map((p) => (p.para === null ? words.placePage(p.pageIndex + 1) : words.placePara(p.pageIndex + 1, p.para + 1)));
    const times = clock === null ? [] : g.times.map((ms) => clock(ms, g.key));
    const [first, ...more] = times;
    const text = [...(places[0] === undefined ? [] : [words.joined(places[0], ...places.slice(1))]), ...(first === undefined ? [] : [words.placeTimes(first, ...more)])].join(', ');
    return keyed ? words.placeKeyed(g.key, text) : text;
  });
  const [first, ...more] = groups;
  return first === undefined ? null : words.askPlaces(first, ...more);
}
