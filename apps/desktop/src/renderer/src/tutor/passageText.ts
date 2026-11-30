import { cueCountOf, cueWordsOf, formatClock, type PassageView } from '@learn/domain';
import { t } from '../strings';
import type { BasketPassage } from './basketStore';

const words = t.tutor.passage;

/** What a tooltip says of a passage's own words before its question: the first characters, cut. */
const WORDS_IN_TIP = 24;
const cut = (text: string): string => {
  const chars = [...text];
  return chars.length > WORDS_IN_TIP ? `${chars.slice(0, WORDS_IN_TIP).join('')}…` : text;
};

type Passage = BasketPassage | PassageView;
const isView = (p: Passage): p is PassageView => 'ordinal' in p;

/** The cue run's clocks: one clock for one cue (spec 3.1), else "18:20–18:42". */
function cueClocks(p: Extract<BasketPassage, { kind: 'cues' }>, durationMs: number): string {
  const from = formatClock(p.startMs, durationMs);
  return p.fromCue === p.toCue ? from : `${from}–${formatClock(p.endMs, durationMs)}`;
}

interface Facts {
  kind: Passage['kind'];
  /** Where it is, as the chip says it: "42쪽", "18:20–18:42", "7쪽 영역", "지금 화면 · 18:20". */
  where: string;
  /** The place without the kind's own word: "42쪽", "18:20–18:42", "7쪽", "18:20". */
  place: string;
  page: number | null;
  clock: string | null;
  /** The passage's own words (a span's or a run's text, a region's text); '' for a picture alone. */
  text: string;
  question: string | null;
  notes: string[];
}

/** A run's clocks: one for one cue (spec 3.1), else its first start to its last end — the stored clocks, never main's label. */
function runClocks(startMs: number, endMs: number, cues: number, durationMs: number): string {
  const from = formatClock(startMs, durationMs);
  return cues <= 1 ? from : `${from}–${formatClock(endMs, durationMs)}`;
}

/** Where a stored passage is, as its chip says it: built from its page, times and cue count (never main's label string). */
export function passageWhere(p: PassageView, durationMs: number): string {
  const page = p.pageIndex === null ? 0 : p.pageIndex + 1;
  switch (p.kind) {
    case 'text': return t.tutor.cite.page(page);
    case 'region': return words.regionWhere(page);
    case 'frame': return t.tutor.frame.chip(formatClock(p.atMs ?? 0, durationMs));
    case 'cues': return runClocks(p.startMs ?? p.atMs ?? 0, p.endMs ?? p.startMs ?? 0, cueCountOf(p.quote ?? ''), durationMs);
  }
}

function factsOf(p: Passage, durationMs: number): Facts {
  if (isView(p)) {
    const page = p.pageIndex === null ? null : p.pageIndex + 1;
    const where = passageWhere(p, durationMs);
    const clock = p.kind === 'frame' ? formatClock(p.atMs ?? 0, durationMs) : null;
    const place = p.kind === 'region' || p.kind === 'text' ? t.tutor.cite.page(page ?? 0) : p.kind === 'frame' ? (clock ?? where) : where;
    // A run's stored quote is main's prompt form (clock heads, " / "): the screen shows its words.
    const text = p.kind === 'cues' ? cueWordsOf(p.quote ?? '') : (p.quote ?? '');
    return { kind: p.kind, where, place, page, clock, text, question: p.question, notes: [] };
  }
  switch (p.kind) {
    case 'text': {
      const where = t.tutor.cite.page(p.sel.pageIndex + 1);
      const notes = [p.sel.multipage ? t.tutor.attached.multipage : null, p.sel.long ? t.tutor.attached.long : null].filter((x) => x !== null);
      return { kind: 'text', where, place: where, page: p.sel.pageIndex + 1, clock: null, text: p.sel.text, question: p.question, notes };
    }
    case 'cues': {
      const where = cueClocks(p, durationMs);
      return { kind: 'cues', where, place: where, page: null, clock: null, text: p.quote, question: p.question, notes: [] };
    }
    case 'region': {
      const where = words.regionWhere(p.region.pageIndex + 1);
      return { kind: 'region', where, place: t.tutor.cite.page(p.region.pageIndex + 1), page: p.region.pageIndex + 1, clock: null, text: p.region.text, question: p.question, notes: [] };
    }
    case 'frame':
      return { kind: 'frame', where: t.tutor.frame.chip(p.frame.clock), place: p.frame.clock, page: null, clock: p.frame.clock, text: '', question: p.question, notes: [] };
  }
}

/** The chip's label (spec 3.7): "42쪽 · <글…>", "18:20–18:42 · <글…>", "7쪽 영역", "지금 화면 · 18:20"; once it has a question, "42쪽 · ‘<질문…>’". The cut is the style's. */
export function chipLabel(p: Passage, durationMs = 0): string {
  const f = factsOf(p, durationMs);
  if (f.question !== null) return words.chipAsked(f.where, f.question);
  return f.kind === 'text' || f.kind === 'cues' ? words.chipText(f.where, f.text) : f.where;
}

/** The chip's tooltip as two parts: the sentence, and the second line a cut passage adds (only part of the selection goes). */
export function chipTipParts(p: Passage, durationMs = 0): { label: string; note?: string } {
  const f = factsOf(p, durationMs);
  const note = f.notes.length === 0 ? undefined : f.notes.join(' ');
  const label =
    f.question !== null
      ? words.tipAsked(words.kind[f.kind], f.place, f.kind === 'frame' ? '' : cut(f.text), f.question)
      : f.kind === 'text'
        ? words.tip.text(f.place)
        : f.kind === 'cues'
          ? words.tip.cues(f.place)
          : f.kind === 'region'
            ? words.tip.region(f.page ?? 0, f.text !== '')
            : words.tip.frame(f.clock ?? f.place);
  return note === undefined ? { label } : { label, note };
}

/** The chip's tooltip: its sentence, and on a second line what a cut passage leaves out. */
export function chipTip(p: Passage, durationMs = 0): string {
  const { label, note } = chipTipParts(p, durationMs);
  return note === undefined ? label : `${label}\n${note}`;
}

/** A number keeps to the word before it (spec 14: a kind and its count are one unit). */
const bindNumbers = (s: string): string => s.replace(/ (\d)/g, ' $1');

/** The question panel's head (spec 3.7): "1 · 42쪽 구간에 묻기"; no number while the basket has one passage. A clock stands last, so no particle follows it. */
export function panelHead(n: number | null, p: Passage, durationMs = 0): string {
  const f = factsOf(p, durationMs);
  const ask = f.kind === 'text' ? words.ask.text(f.where) : f.kind === 'cues' ? words.ask.cues(f.where) : f.kind === 'region' ? words.ask.region(f.where) : words.ask.frame(f.clock ?? f.place);
  return bindNumbers(`${n === null ? '' : `${n} · `}${ask}`);
}

/**
 * A line of the sent list (spec 3.12): "1 · 42쪽 구간", "3 · 7쪽 영역 — 그림은 보내지 못함", "4 · 지금 화면 · 18:20 — 보내지 못함"; the
 * passage's question last, after the same dash (or after a dot when the picture did not go). The line's cut is the style's: the question first.
 */
export function sentRow(n: number, p: PassageView, unsent: boolean, durationMs = 0): string {
  const f = factsOf(p, durationMs);
  const name = f.kind === 'text' ? words.row.text(f.where) : f.kind === 'cues' ? words.row.cues(f.where) : f.where;
  const tail = !unsent ? '' : f.kind === 'region' ? words.unsentRegion : f.kind === 'frame' ? t.tutor.frame.unsentTail : '';
  const asked = f.question === null ? '' : tail === '' ? ` — ${words.asked(f.question)}` : ` · ${words.asked(f.question)}`;
  return `${n} · ${name}${tail}${asked}`;
}

/** The tooltip of a ¶ chip whose paragraph the answer never read (spec 14): it names the paragraph, not the page. */
export const unreadParagraphTip = (page1: number, para1: number): string => t.tutor.cite.noneParaTip(page1, para1);
