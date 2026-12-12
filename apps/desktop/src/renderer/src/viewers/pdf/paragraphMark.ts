import { buildPageText, cleanPageTextMap } from '@learn/domain';
import { rangeOf, textRects, type PageModel, type PageView } from './selectionAnchor';
import { placeLayer } from './pageLayers';

/** One text item as the page's text is built from it. */
export interface ItemRun { str: string; hasEOL: boolean }

/**
 * The page's items as the worker read them, for mapParagraph: getTextContent with marked content and normalization (the worker's request, not the
 * text layer's), the items that carry text (a marked-content entry has a `type` and no text), in order. An empty string is an item too: the layer's
 * indices count it.
 */
export async function normalizedRuns(page: { getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: ReadonlyArray<{ str?: string; hasEOL?: boolean; type?: string }> }> }): Promise<ItemRun[]> {
  const content = await page.getTextContent({ includeMarkedContent: true });
  return content.items.flatMap((i) => (typeof i.str === 'string' ? [{ str: i.str, hasEOL: i.hasEOL === true }] : []));
}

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

/** A box in pixels of the page it is on. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The lines of a paragraph's rectangles and the blocks those lines form: the rectangles come in reading order, one for each span, and the
 * ones of one line (the same height, touching along it) are one box; a line goes on with the block above it when it is below that line, near
 * it and over the same stretch of the page, else it opens a block of its own — the first line of the next column, a figure's gap. Each block
 * gets its bar (spec 7.7: "덩이마다").
 */
export function blocksOf(rects: readonly Box[]): Box[][] {
  const lines: Box[] = [];
  for (const r of rects) {
    if (r.right - r.left < 1 || r.bottom - r.top < 1) continue;
    const last = lines.at(-1);
    const h = last ? last.bottom - last.top : 0;
    const sameLine = last !== undefined && Math.abs((r.top + r.bottom) / 2 - (last.top + last.bottom) / 2) < h / 2 && r.left <= last.right + h && r.right >= last.left - h;
    if (last && sameLine) {
      last.left = Math.min(last.left, r.left);
      last.right = Math.max(last.right, r.right);
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else lines.push({ ...r });
  }
  const blocks: Box[][] = [];
  for (const line of lines) {
    const block = blocks.at(-1);
    const prev = block?.at(-1);
    const h = prev ? prev.bottom - prev.top : 0;
    const goesOn = prev !== undefined && line.top > prev.top && line.top - prev.bottom < h && line.left < prev.right && prev.left < line.right;
    if (block && goesOn) block.push(line);
    else blocks.push([line]);
  }
  return blocks;
}

/** How long the mark stands, and how long it takes to fade (spec 7.7). */
export const PARAGRAPH_MARK_MS = 3000;
export const PARAGRAPH_FADE_MS = 300;

const percent = (x: number): string => `${(x * 100).toFixed(4)}%`;

/**
 * Draws `.cite-para` over the range's lines for 3 s, then fades it for 300 ms (at once when the person asked for less motion); returns an
 * undo that takes it off. One box for each line, and a 2 px bar left of each block of lines — its own, since a paragraph that runs on into
 * a second column is two blocks. The layer is the page's own, as shares of it, so a zoom keeps it in place; it takes no pointer.
 */
export function drawParagraph(view: PageView, model: PageModel, range: { start: number; end: number }): () => void {
  const layer = view.textLayer?.div;
  const pageBox = view.div.getBoundingClientRect();
  if (!layer || pageBox.width === 0 || pageBox.height === 0) return () => undefined;
  const rects = textRects(layer, rangeOf(model, range.start, range.end)).map((r) => ({ left: r.left - pageBox.left, top: r.top - pageBox.top, right: r.right - pageBox.left, bottom: r.bottom - pageBox.top }));
  const blocks = blocksOf(rects);
  const host = document.createElement('div');
  host.className = 'cite-para-layer';
  host.setAttribute('aria-hidden', 'true');
  const place = (el: HTMLElement, b: Box): HTMLElement => {
    el.style.left = percent(b.left / pageBox.width);
    el.style.top = percent(b.top / pageBox.height);
    el.style.width = percent((b.right - b.left) / pageBox.width);
    el.style.height = percent((b.bottom - b.top) / pageBox.height);
    return el;
  };
  for (const block of blocks) {
    for (const line of block) {
      const el = document.createElement('div');
      el.className = 'cite-para';
      el.dataset['testid'] = 'cite-para';
      host.append(place(el, line));
    }
    const bar = document.createElement('div');
    bar.className = 'cite-para-bar';
    place(bar, { left: Math.min(...block.map((l) => l.left)), top: Math.min(...block.map((l) => l.top)), right: Math.min(...block.map((l) => l.left)), bottom: Math.max(...block.map((l) => l.bottom)) });
    bar.style.width = '';
    host.append(bar);
  }
  if (blocks.length === 0) return () => undefined;
  placeLayer(view.div, host, 'cite-para-layer');
  let gone: ReturnType<typeof setTimeout> | null = null;
  const stand = setTimeout(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return host.remove();
    host.classList.add('is-fading');
    gone = setTimeout(() => host.remove(), PARAGRAPH_FADE_MS);
  }, PARAGRAPH_MARK_MS);
  return () => {
    clearTimeout(stand);
    if (gone !== null) clearTimeout(gone);
    host.remove();
  };
}

/**
 * How far the stage scrolls to show a paragraph (spec 7.7): a paragraph whose lines all fit the stage (less 24 px above and below) is shown
 * whole, its top where a third of the stage's height less half its own would put it (never nearer the edge than 24 px) — a paragraph that
 * ends one column and goes on at the top of the next has its two halves in view; one that does not fit has its first line a third of the way
 * down. Rectangles and stage in client pixels; the result is added to the stage's scrollTop.
 */
export function paragraphScroll(lines: ReadonlyArray<{ top: number; bottom: number }>, stage: { top: number; height: number }): number {
  const first = lines[0];
  if (first === undefined) return 0;
  const top = Math.min(...lines.map((l) => l.top));
  const bottom = Math.max(...lines.map((l) => l.bottom));
  const room = 24;
  if (bottom - top <= stage.height - 2 * room) return top - (stage.top + Math.max(room, stage.height / 3 - (bottom - top) / 2));
  return first.top - (stage.top + stage.height / 3);
}
