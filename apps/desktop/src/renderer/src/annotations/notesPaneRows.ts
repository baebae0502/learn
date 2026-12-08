import { t } from '../strings';
import { paneGroups, type AnnotationColor, type AnnotationRecord, type AnnotationType, type PaneRow } from '@learn/domain';

/** What the notes pane shows (spec 8.2): one kind or all, and the colours that are on (none on: every colour). Per tab, never saved. */
export interface PaneFilter { kind: 'all' | 'highlight' | 'underline' | 'note' | 'ink'; colors: ReadonlySet<AnnotationColor> }
export const NO_FILTER: PaneFilter = { kind: 'all', colors: new Set() };
export const isFiltered = (f: PaneFilter): boolean => f.kind !== 'all' || f.colors.size > 0;

export type PaneLine = { kind: 'head'; pageIndex: number } | { kind: 'row'; row: PaneRow; color: AnnotationColor; type: AnnotationType };

/** A row's key in the list: the annotation's id, or the page whose strokes the pen row holds. */
export const rowKey = (row: PaneRow): string => (row.kind === 'one' ? `one:${row.id}` : `ink:${row.pageIndex}`);
/** The ids a row stands for: itself, or every stroke of its page. */
export const rowIds = (row: PaneRow): readonly string[] => (row.kind === 'one' ? [row.id] : row.ids);

/**
 * The pane's lines (spec 8.3): per PDF page in page order a head and its rows in reading order, the page's pen strokes folded into one row (N9b).
 * The filter is applied before the folding, so a pen row holds the strokes that match. `shown` and `total` count annotations, a stroke each,
 * as the library's "필기 N개" does; what is not on a page (a time reader's) is not for this pane.
 */
export function paneLines(records: readonly AnnotationRecord[], filter: PaneFilter): { lines: PaneLine[]; shown: number; total: number } {
  const onPage = records.filter((r) => r.anchor.kind === 'pdf');
  const keep = onPage.filter((r) => (filter.kind === 'all' || r.type === filter.kind) && (filter.colors.size === 0 || filter.colors.has(r.color)));
  const byId = new Map(keep.map((r) => [r.id, r] as const));
  const lines: PaneLine[] = [];
  for (const g of paneGroups(keep)) {
    if (g.pageIndex === null || g.rows.length === 0) continue;
    lines.push({ kind: 'head', pageIndex: g.pageIndex });
    for (const row of g.rows) {
      const first = byId.get(row.kind === 'one' ? row.id : row.ids[0]!)!;
      lines.push({ kind: 'row', row, color: first.color, type: first.type });
    }
  }
  return { lines, shown: keep.length, total: onPage.length };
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

/** "필기 12개", or "5개 / 12개" while a filter is on; the unit is bound to its number (spec 17). */
export const countText = (shown: number, total: number, filtered: boolean): string => (filtered ? t.annotations.pane.countFiltered(shown, total) : t.annotations.pane.count(total));
