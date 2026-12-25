/**
 * The page div's layers of Learn and the order they stand in (spec 4.2): the canvas, the wash of the highlights, the passages the tutor
 * has (the attached marks, the regions, a pressed paragraph), the ink, the live canvas of a stroke being drawn, then pdf.js's text layer, and above it the note marks. Each of the
 * T1a/T1b layers used to put itself right after the canvas wrapper whenever it drew, so the last to draw stood nearest the canvas and a
 * redraw could change the order; every layer is now put through `placeLayer`, which finds its place by rank and so lands in the same
 * place however many times, and in whatever order, the layers draw (R-X20).
 */
export const PAGE_LAYER_ORDER = ['learn-annot-wash', 'attached-layer', 'region-layer', 'cite-para-layer', 'learn-annot-ink', 'learn-annot-live'] as const;
export type PageLayerKind = (typeof PAGE_LAYER_ORDER)[number];

const rankOf = (classes: readonly string[]): number => {
  for (let i = 0; i < PAGE_LAYER_ORDER.length; i++) if (classes.includes(PAGE_LAYER_ORDER[i]!)) return i;
  return -1;
};

/** The child index a layer of `kind` goes in at, given the classes of the page div's children: after the canvas wrapper and every layer of a lower rank. */
export function layerSlot(children: ReadonlyArray<readonly string[]>, kind: PageLayerKind): number {
  const mine = PAGE_LAYER_ORDER.indexOf(kind);
  const canvas = children.findIndex((c) => c.includes('canvasWrapper'));
  let at = canvas + 1;
  while (at < children.length) {
    const rank = rankOf(children[at]!);
    if (rank < 0 || rank > mine) break;
    at += 1;
  }
  return at;
}

/** Puts `layer` in its place among the page div's children (the caller has taken the layer's earlier draw off). */
export function placeLayer(pageDiv: HTMLElement, layer: HTMLElement | SVGElement, kind: PageLayerKind): void {
  const kids = [...pageDiv.children];
  const at = layerSlot(kids.map((k) => [...k.classList]), kind);
  pageDiv.insertBefore(layer, kids[at] ?? null);
}
