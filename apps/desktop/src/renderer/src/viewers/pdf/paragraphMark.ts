import { buildPageText, cleanPageTextMap } from '@learn/domain';

/** One text item as the page's text is built from it. */
export interface ItemRun { str: string; hasEOL: boolean }

/** The item a raw page-text offset falls in, and its place inside that item; items with no text hold nothing. */
function itemAt(starts: readonly number[], items: readonly ItemRun[], raw: number, edge: 'start' | 'end'): { item: number; offset: number } | null {
  if (edge === 'start') {
    const i = items.findIndex((it, k) => it.str !== '' && starts[k]! + it.str.length > raw);
    return i === -1 ? null : { item: i, offset: Math.max(0, raw - starts[i]!) };
  }
  for (let i = items.length - 1; i >= 0; i--) if (items[i]!.str !== '' && starts[i]! < raw) return { item: i, offset: Math.min(raw - starts[i]!, items[i]!.str.length) };
  return null;
}

/**
 * Spec 7.7 L35: the stored paragraph [from, to) (the cleaned page text of the items the worker read) moved onto the text layer's items,
 * which are made without normalization. The paragraph is told by its head first; then the cleaning's map gives its raw place, the raw
 * place an item and a position in it, and the layer's item of the same index takes that position, scaled by length where a ligature
 * changed it. Null to fall back: the head differs, or the layer has another number of items.
 */
export function mapParagraph(o: { normalized: readonly ItemRun[]; layer: readonly ItemRun[]; from: number; to: number; head: string }): { start: number; end: number } | null {
  if (o.normalized.length !== o.layer.length || o.to <= o.from) return null;
  const page = buildPageText(o.normalized);
  const { text, map } = cleanPageTextMap(page.text);
  if (o.from < 0 || o.to > text.length || !text.startsWith(o.head, o.from)) return null;
  let rawTo = map[o.to]!;
  // The map points at the character after the paragraph; what lies between (a space, a line end) is not the paragraph's.
  while (rawTo > map[o.from]! && /\s/u.test(page.text[rawTo - 1]!)) rawTo -= 1;
  const from = itemAt(page.starts, o.normalized, map[o.from]!, 'start');
  const to = itemAt(page.starts, o.normalized, rawTo, 'end');
  if (!from || !to) return null;
  const layerStarts = buildPageText(o.layer).starts;
  const at = ({ item, offset }: { item: number; offset: number }): number => {
    const was = o.normalized[item]!.str.length;
    const now = o.layer[item]!.str.length;
    return layerStarts[item]! + (was === now ? offset : Math.round((offset * now) / was));
  };
  const start = at(from);
  const end = at(to);
  return end > start ? { start, end } : null;
}
