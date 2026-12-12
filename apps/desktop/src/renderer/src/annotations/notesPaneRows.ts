import { t } from '../strings';
import { compareReading, paneGroups, type AnnotationColor, type AnnotationRecord, type AnnotationType, type CardRecord, type PaneRow } from '@learn/domain';

/**
 * What the notes pane shows (spec 8.2): one kind or all, and the colours that are on (none on: every colour). Per tab, never saved. `check`: the check
 * questions alone (spec 13.8); they have no colour, so a colour on hides them, and under `check` the colours do not apply.
 */
export interface PaneFilter { kind: 'all' | 'highlight' | 'underline' | 'note' | 'ink' | 'check'; colors: ReadonlySet<AnnotationColor> }
export const NO_FILTER: PaneFilter = { kind: 'all', colors: new Set() };
export const isFiltered = (f: PaneFilter): boolean => f.kind !== 'all' || f.colors.size > 0;

export type PaneLine = { kind: 'head'; pageIndex: number } | { kind: 'row'; row: PaneRow; color: AnnotationColor; type: AnnotationType } | { kind: 'card'; id: string };

/** A row's key in the list: the annotation's id, or the page whose strokes the pen row holds. */
export const rowKey = (row: PaneRow): string => (row.kind === 'one' ? `one:${row.id}` : `ink:${row.pageIndex}:${(row as PenRow).color}`);
/** A check question's row key. */
export const cardKey = (id: string): string => `card:${id}`;
/** Any line's key: a page head's, a row's, a check question's. */
export const lineKey = (l: PaneLine): string => (l.kind === 'head' ? `head:${l.pageIndex}` : l.kind === 'card' ? cardKey(l.id) : rowKey(l.row));
/** A pen row: a page's strokes of one colour. */
type PenRow = Extract<PaneRow, { kind: 'ink' }> & { color: AnnotationColor };
/** The ids a row stands for: itself, or every stroke of its page. */
export const rowIds = (row: PaneRow): readonly string[] => (row.kind === 'one' ? [row.id] : row.ids);

/**
 * The pane's lines (spec 8.3): per PDF page in page order a head and its rows in reading order, the page's pen strokes folded into one row for each colour (N9b, as ruled).
 * The filter is applied before the folding, so a pen row holds the strokes that match. `shown` and `total` count annotations, a stroke each,
 * as the library's "필기 N개" does; what is not on a page (a time reader's) is not for this pane. A check question (spec 13.8) stands at the top of its
 * page's rows (its anchor is the page's), the first made first; it is no 필기, so `shown` and `total` leave it out and `checks` counts the pages' ones.
 */
export function paneLines(records: readonly AnnotationRecord[], filter: PaneFilter, cards: readonly CardRecord[] = []): { lines: PaneLine[]; shown: number; total: number; checks: number } {
  const onPage = records.filter((r) => r.anchor.kind === 'pdf');
  const keep = filter.kind === 'check' ? [] : onPage.filter((r) => (filter.kind === 'all' || r.type === filter.kind) && (filter.colors.size === 0 || filter.colors.has(r.color)));
  const pageCards = cards.filter((c) => c.anchor.kind === 'pdf');
  const shownCards = filter.kind === 'check' || (filter.kind === 'all' && filter.colors.size === 0) ? pageCards : [];
  const cardsOf = new Map<number, CardRecord[]>();
  for (const c of shownCards) {
    const page = (c.anchor as { pageIndex: number }).pageIndex;
    const list = cardsOf.get(page);
    if (list) list.push(c);
    else cardsOf.set(page, [c]);
  }
  const byId = new Map(keep.map((r) => [r.id, r] as const));
  // `paneGroups` folds all of a page's strokes into one row; the fold here is per page and colour (at most 8 pen rows a page), so a row's bar is true,
  // it matches the colour filter, and the flash, the rings and ⌫ act on what the row names. Each partition is grouped on its own and the rows are merged by place.
  const strokes = new Map<AnnotationColor, AnnotationRecord[]>();
  for (const r of keep) {
    if (r.type !== 'ink') continue;
    const list = strokes.get(r.color);
    if (list) list.push(r);
    else strokes.set(r.color, [r]);
  }
  const rest = keep.filter((r) => r.type !== 'ink');
  const pages = new Map<number, Array<{ row: PaneRow; first: AnnotationRecord }>>();
  const add = (list: readonly AnnotationRecord[], color?: AnnotationColor) => {
    for (const g of paneGroups(list)) {
      if (g.pageIndex === null) continue;
      for (const row of g.rows) {
        const first = byId.get(row.kind === 'one' ? row.id : row.ids[0]!)!;
        const pen = row.kind === 'ink' ? ({ ...row, color: color! } as PenRow) : row;
        const into = pages.get(g.pageIndex);
        if (into) into.push({ row: pen, first });
        else pages.set(g.pageIndex, [{ row: pen, first }]);
      }
    }
  };
  add(rest);
  for (const [color, list] of strokes) add(list, color);
  const lines: PaneLine[] = [];
  const byMade = (a: CardRecord, b: CardRecord): number => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const page of [...new Set([...pages.keys(), ...cardsOf.keys()])].sort((a, b) => a - b)) {
    lines.push({ kind: 'head', pageIndex: page });
    for (const c of (cardsOf.get(page) ?? []).sort(byMade)) lines.push({ kind: 'card', id: c.id });
    for (const { row, first } of (pages.get(page) ?? []).sort((a, b) => compareReading(a.first, b.first))) lines.push({ kind: 'row', row, color: first.color, type: first.type });
  }
  return { lines, shown: keep.length, total: onPage.length, checks: pageCards.length };
}

/** The records a row stands for, in the row's order. */
export function rowRecords(records: readonly AnnotationRecord[] | ReadonlyMap<string, AnnotationRecord>, row: PaneRow): AnnotationRecord[] {
  if (!Array.isArray(records)) return rowIds(row).flatMap((id) => (records as ReadonlyMap<string, AnnotationRecord>).get(id) ?? []);
  const ids = new Set(rowIds(row));
  const found = new Map(records.filter((r) => ids.has(r.id)).map((r) => [r.id, r] as const));
  return rowIds(row).flatMap((id) => found.get(id) ?? []);
}

/** The words of a row: a highlight's or underline's quote and its note, a note's text, a pen row's stroke count. */
export function rowText(records: readonly AnnotationRecord[] | ReadonlyMap<string, AnnotationRecord>, row: PaneRow): { quote: string; note: string; strokes: number } {
  const rec = rowRecords(records, row);
  const first = rec[0];
  if (!first) return { quote: '', note: '', strokes: 0 };
  if (first.type === 'ink') return { quote: '', note: '', strokes: rec.length };
  if (first.type === 'note') return { quote: '', note: first.body.text, strokes: 0 };
  if (first.type === 'highlight' || first.type === 'underline') {
    const quote = first.anchor.kind === 'pdf' && first.anchor.precision === 'span' ? first.anchor.text?.quote.exact ?? '' : '';
    return { quote, note: first.body.comment, strokes: 0 };
  }
  return { quote: '', note: '', strokes: 0 };
}

/** "필기 12개", or "5개 / 12개" while a filter is on, or "확인 문제 2개" under that kind (`checks`); the unit is bound to its number (spec 17). */
export const countText = (shown: number, total: number, filtered: boolean, checks: number | null = null): string =>
  checks !== null ? t.annotations.pane.checkCount(checks) : filtered ? t.annotations.pane.countFiltered(shown, total) : t.annotations.pane.count(total);

/** Where a row's annotation came from, when it is not the reader's own (spec 13.7): a note saved from a tutor proposal says so in its tooltip and description. */
export function rowOrigin(records: readonly AnnotationRecord[] | ReadonlyMap<string, AnnotationRecord>, row: PaneRow): string | null {
  if (row.kind !== 'one') return null;
  const [rec] = rowRecords(records, row);
  return rec !== undefined && rec.originMessageId !== null ? t.annotations.pane.fromTutor : null;
}
