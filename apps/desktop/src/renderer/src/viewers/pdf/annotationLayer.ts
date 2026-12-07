import { INK_SIZES, type AnnotationColor, type AnnotationRecord, type PdfAnchor, type Quad } from '@learn/domain';
import { MESSAGE_SQUARE, STICKY_NOTE, iconElement } from '../../annotations/iconPaths';
import type { MarkViewport, PageShare } from './attachedMark';
import { placeLayer } from './pageLayers';

/**
 * The annotations of a PDF page, drawn in the page's own layers (spec 4.1, 4.2): `svg.learn-annot-wash` (the highlights' faces) and
 * `svg.learn-annot-ink` (underlines and pen strokes) after the canvas, in the order pageLayers.ts keeps, and `div.learn-annot-marks` above
 * the text layer (a note's mark, the tail of a highlight that carries a note, the rings). Both SVGs are `viewBox="0 0 W₁ H₁"`, the page
 * at scale 1 in its present rotation, so a CSS zoom carries them with the page until pdf.js draws it again. `pageShapes` is the geometry
 * (points of that viewBox, and shares of the page); `drawPageAnnotations` makes the elements from it, with createElementNS and never innerHTML.
 */

export interface LayerOptions {
  pageColor: 'original' | 'sepia' | 'dark';
  /** The annotation selected: its ring. */
  selected: string | null;
  /** The annotations ringed for a moment (an undo, a jump from the notes pane). */
  flash: ReadonlySet<string>;
  /** The ones the eraser has under its stroke, left out (Task 14). */
  hidden: ReadonlySet<string>;
}

type Point = [number, number];
export interface WashShape { id: string; color: AnnotationColor; points: Point[] }
export interface LineShape { id: string; color: AnnotationColor; x1: number; y1: number; x2: number; y2: number; width: number }
export interface StrokeShape { id: string; color: AnnotationColor; points: Point[]; width: number }
/** A mark at a share of the page (0–1 across, 0–1 down). */
export interface MarkShape { id: string; color: AnnotationColor; at: Point }
export interface RingShape { id: string; flash: boolean; box: PageShare }
export interface PageShapes { wash: WashShape[]; lines: LineShape[]; strokes: StrokeShape[]; notes: MarkShape[]; tails: MarkShape[]; rings: RingShape[] }

/** The mark's size and how far inside the page's box it is kept (spec 4.2). */
export const NOTE_MARK_PX = 20;
export const MARK_INSET_PX = 4;
export const TAIL_PX = 12;
const MIN_UNDERLINE_PT = 0.75;
const UNDERLINE_SHARE = 0.07;

const pdfOf = (r: AnnotationRecord): PdfAnchor | null => (r.anchor.kind === 'pdf' ? (r.anchor as PdfAnchor) : null);

/** A quad's corners in the viewport: upper left, upper right, lower right, lower left (the quad stores upper left, upper right, lower left, lower right). */
function corners(q: Quad, base: MarkViewport): [Point, Point, Point, Point] {
  const at = (i: number): Point => {
    const p = base.convertToViewportPoint(q[i]!, q[i + 1]!);
    return [p[0]!, p[1]!];
  };
  return [at(0), at(2), at(6), at(4)];
}

/** The page's annotations as shapes, from its records; the viewport is the page at scale 1 in its present rotation. */
export function pageShapes(records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): PageShapes {
  const out: PageShapes = { wash: [], lines: [], strokes: [], notes: [], tails: [], rings: [] };
  const share = (p: Point): Point => [p[0] / base.width, p[1] / base.height];
  const ring = (id: string, points: Point[]) => {
    if (id !== opts.selected && !opts.flash.has(id)) return;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    out.rings.push({ id, flash: opts.flash.has(id), box: { left: x0 / base.width, top: y0 / base.height, width: (x1 - x0) / base.width, height: (y1 - y0) / base.height } });
  };
  for (const r of records) {
    if (opts.hidden.has(r.id)) continue;
    const anchor = pdfOf(r);
    if (anchor === null) continue;
    if (r.type === 'highlight' || r.type === 'underline') {
      const quads = anchor.quads.map((q) => corners(q, base));
      for (const [ul, ur, lr, ll] of quads) {
        if (r.type === 'highlight') out.wash.push({ id: r.id, color: r.color, points: [ul, ur, lr, ll] });
        else {
          // The line stands on the quad's lower edge, stepped down (away from its upper edge) by half its width so it does not cut the letters.
          const height = Math.hypot(ll[0] - ul[0], ll[1] - ul[1]);
          const width = Math.max(MIN_UNDERLINE_PT, height * UNDERLINE_SHARE);
          const [dx, dy] = height > 0 ? [(ll[0] - ul[0]) / height, (ll[1] - ul[1]) / height] : [0, 1];
          out.lines.push({ id: r.id, color: r.color, x1: ll[0] + (dx * width) / 2, y1: ll[1] + (dy * width) / 2, x2: lr[0] + (dx * width) / 2, y2: lr[1] + (dy * width) / 2, width });
        }
      }
      ring(r.id, quads.flat());
      const last = quads[quads.length - 1];
      if (r.body.comment !== '' && last) out.tails.push({ id: r.id, color: r.color, at: share(last[1]) });
    } else if (r.type === 'ink') {
      const pts: Point[] = [];
      for (let i = 0; i + 1 < r.body.points.length; i += 2) {
        const p = base.convertToViewportPoint(r.body.points[i]!, r.body.points[i + 1]!);
        pts.push([p[0]!, p[1]!]);
      }
      out.strokes.push({ id: r.id, color: r.color, points: pts, width: INK_SIZES.pdfPt[r.body.size - 1]! });
      const first = anchor.quads[0];
      if (first) ring(r.id, corners(first, base));
    } else if (r.type === 'note') {
      const q = anchor.quads[0];
      if (!q) continue;
      const p = base.convertToViewportPoint(q[0], q[1]);
      const at = share([p[0]!, p[1]!]);
      out.notes.push({ id: r.id, color: r.color, at });
      if (r.id === opts.selected || opts.flash.has(r.id)) out.rings.push({ id: r.id, flash: opts.flash.has(r.id), box: { left: at[0], top: at[1], width: 0, height: 0 } });
    }
  }
  return out;
}

/** A note mark's centre in CSS pixels of the page (`pageCss` its size now): the point itself, pushed in so the 20 px mark stands 4 px inside the page's box. */
export function noteMarkCentre(anchor: PdfAnchor, base: MarkViewport, pageCss: { width: number; height: number }): [number, number] {
  const q = anchor.quads[0]!;
  const p = base.convertToViewportPoint(q[0], q[1]);
  const room = NOTE_MARK_PX / 2 + MARK_INSET_PX;
  const clamp = (v: number, size: number) => (size <= 2 * room ? size / 2 : Math.max(room, Math.min(size - room, v)));
  return [clamp((p[0]! / base.width) * pageCss.width, pageCss.width), clamp((p[1]! / base.height) * pageCss.height, pageCss.height)];
}

const SVG = 'http://www.w3.org/2000/svg';
const percent = (x: number): string => `${(x * 100).toFixed(4)}%`;
const num = (x: number): string => String(Math.round(x * 1000) / 1000);

function svgLayer(className: string, base: MarkViewport, pageColor: LayerOptions['pageColor']): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', `0 0 ${num(base.width)} ${num(base.height)}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset['pageColor'] = pageColor;
  return svg;
}

function tag(el: SVGElement | HTMLElement, id: string, type: string): void {
  el.dataset['annotId'] = id;
  el.dataset['annotType'] = type;
}

/** What the page's layers hold: one of each, rebuilt whole (the previous ones go first). A page with nothing to show has none. */
export function drawPageAnnotations(pageDiv: HTMLElement, records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): void {
  for (const old of pageDiv.querySelectorAll(':scope > .learn-annot-wash, :scope > .learn-annot-ink, :scope > .learn-annot-marks')) old.remove();
  const s = pageShapes(records, base, opts);
  const typeOf = new Map(records.map((r) => [r.id, r.type]));
  if (s.wash.length > 0) {
    const svg = svgLayer('learn-annot-wash', base, opts.pageColor);
    for (const w of s.wash) {
      const poly = document.createElementNS(SVG, 'polygon');
      poly.setAttribute('points', w.points.map((p) => `${num(p[0])},${num(p[1])}`).join(' '));
      poly.style.fill = opts.pageColor === 'dark' ? `var(--annot-${w.color}-wash-dark)` : `var(--tag-${w.color})`;
      tag(poly, w.id, 'highlight');
      svg.append(poly);
    }
    placeLayer(pageDiv, svg, 'learn-annot-wash');
  }
  if (s.lines.length > 0 || s.strokes.length > 0) {
    const svg = svgLayer('learn-annot-ink', base, opts.pageColor);
    const ink = (c: AnnotationColor) => `var(--annot-${c}-ink-${opts.pageColor})`;
    for (const l of s.lines) {
      const line = document.createElementNS(SVG, 'line');
      for (const [k, v] of [['x1', l.x1], ['y1', l.y1], ['x2', l.x2], ['y2', l.y2], ['stroke-width', l.width]] as const) line.setAttribute(k, num(v));
      line.style.stroke = ink(l.color);
      tag(line, l.id, 'underline');
      svg.append(line);
    }
    for (const st of s.strokes) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', st.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p[0])} ${num(p[1])}`).join(' '));
      path.setAttribute('stroke-width', num(st.width));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('fill', 'none');
      path.style.stroke = ink(st.color);
      tag(path, st.id, 'ink');
      svg.append(path);
    }
    placeLayer(pageDiv, svg, 'learn-annot-ink');
  }
  if (s.notes.length + s.tails.length + s.rings.length > 0) {
    const marks = document.createElement('div');
    marks.className = 'learn-annot-marks';
    marks.dataset['testid'] = 'learn-annot-marks';
    const room = NOTE_MARK_PX / 2 + MARK_INSET_PX;
    const at = (el: HTMLElement, p: Point, half: number) => {
      // Kept inside the page by CSS, so a zoom that has not been redrawn yet moves the mark with the page.
      el.style.left = `clamp(${half + MARK_INSET_PX}px, ${percent(p[0])}, calc(100% - ${half + MARK_INSET_PX}px))`;
      el.style.top = `clamp(${half + MARK_INSET_PX}px, ${percent(p[1])}, calc(100% - ${half + MARK_INSET_PX}px))`;
    };
    for (const n of s.notes) {
      const el = document.createElement('div');
      el.className = 'annot-note';
      if (n.id === opts.selected) el.classList.add('is-selected');
      if (opts.flash.has(n.id)) el.classList.add('is-flash');
      el.style.background = `var(--tag-${n.color})`;
      at(el, n.at, room - MARK_INSET_PX);
      el.dataset['annotMark'] = n.id;
      tag(el, n.id, 'note');
      el.append(iconElement(STICKY_NOTE, 14));
      marks.append(el);
    }
    for (const t of s.tails) {
      const el = document.createElement('div');
      el.className = 'annot-tail';
      el.style.background = `var(--tag-${t.color})`;
      // The tail sits on the corner and may touch the page's edge by 2 px.
      el.style.left = `clamp(${TAIL_PX / 2}px, ${percent(t.at[0])}, calc(100% - ${TAIL_PX / 2}px))`;
      el.style.top = `clamp(${TAIL_PX / 2}px, ${percent(t.at[1])}, calc(100% - ${TAIL_PX / 2}px))`;
      el.dataset['annotMark'] = t.id;
      tag(el, t.id, typeOf.get(t.id) ?? 'highlight');
      el.append(iconElement(MESSAGE_SQUARE, 10));
      marks.append(el);
    }
    for (const r of s.rings) {
      if (r.box.width === 0 && r.box.height === 0 && typeOf.get(r.id) === 'note') continue; // the note's ring is its own outline
      const el = document.createElement('div');
      el.className = r.flash ? 'annot-ring is-flash' : 'annot-ring';
      el.style.left = percent(r.box.left);
      el.style.top = percent(r.box.top);
      el.style.width = percent(r.box.width);
      el.style.height = percent(r.box.height);
      tag(el, r.id, typeOf.get(r.id) ?? 'highlight');
      marks.append(el);
    }
    const text = pageDiv.querySelector(':scope > .textLayer');
    if (text) text.after(marks);
    else pageDiv.append(marks);
  }
}

/** The page's box of a ring or a mark in client pixels, for the probe and the press: whatever the page div has drawn for `id`. */
export const drawnFor = (pageDiv: HTMLElement, id: string): Element[] => [...pageDiv.querySelectorAll(`[data-annot-id="${CSS.escape(id)}"]`)];
