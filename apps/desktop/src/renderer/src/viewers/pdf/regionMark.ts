import { quadToRect, type Quad } from '@learn/domain';
import type { MarkViewport, PageShare } from './attachedMark';

/**
 * The marks of the regions of the basket on a page (spec 4.5; approved mockup .region-mark): a dashed rectangle in the page's own layer, put as
 * shares of the page so a zoom keeps it in place and a turn of the page moves it with the page (the viewport maps the corners).
 */

/** A region's quad as the share of the shown page it covers: its corners go through the viewport, so a turned page gives the turned box. */
export function regionShare(quad: Quad, viewport: Pick<MarkViewport, 'width' | 'height' | 'convertToViewportPoint'>): PageShare {
  const r = quadToRect(quad, viewport);
  return { left: r.left / viewport.width, top: r.top / viewport.height, width: (r.right - r.left) / viewport.width, height: (r.bottom - r.top) / viewport.height };
}

const LAYER = 'region-layer';
const percent = (x: number): string => `${(x * 100).toFixed(4)}%`;
const SVG = 'http://www.w3.org/2000/svg';

function place(el: HTMLElement | SVGElement, s: PageShare): void {
  el.style.left = percent(s.left);
  el.style.top = percent(s.top);
  el.style.width = percent(s.width);
  el.style.height = percent(s.height);
}

/** The dashed rectangles of `quads` on the page (the layer's earlier ones go first); none takes the layer off. The layer takes no pointer. */
export function drawRegions(pageDiv: HTMLElement, quads: readonly Quad[], viewport: MarkViewport): void {
  for (const old of pageDiv.querySelectorAll(`:scope > .${LAYER}`)) old.remove();
  if (quads.length === 0) return;
  const layer = document.createElement('div');
  layer.className = LAYER;
  layer.setAttribute('aria-hidden', 'true');
  for (const quad of quads) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'region-mark');
    svg.dataset['testid'] = 'region-mark';
    place(svg, regionShare(quad, viewport));
    const rect = document.createElementNS(SVG, 'rect');
    // Inside the box by half the stroke, so the dashes are the rectangle's edge and not cut by it.
    for (const [name, value] of [['x', '0.75'], ['y', '0.75'], ['width', 'calc(100% - 1.5px)'], ['height', 'calc(100% - 1.5px)']] as const) rect.style.setProperty(name, value);
    svg.append(rect);
    layer.append(svg);
  }
  const drawn = pageDiv.querySelector(':scope > .canvasWrapper');
  if (drawn) drawn.after(layer);
  else pageDiv.prepend(layer);
}

/** The ring a pressed bubble picture puts on its region (spec 3.11, 4.5): a box over the page, the caller takes it off after its time. */
export function drawRegionRing(pageDiv: HTMLElement, quad: Quad, viewport: MarkViewport): () => void {
  const ring = document.createElement('div');
  ring.className = 'cite-region';
  ring.dataset['testid'] = 'cite-region';
  ring.setAttribute('aria-hidden', 'true');
  place(ring, regionShare(quad, viewport));
  pageDiv.append(ring);
  return () => ring.remove();
}
