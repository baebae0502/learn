import { INK_SIZES, type AnnotationColor, type AnnotationRecord, type PdfAnchor, type PdfPageAnchor, type Quad } from '@learn/domain';
import { MESSAGE_SQUARE, STICKY_NOTE, iconElement } from '../../annotations/iconPaths';
import type { MarkViewport, PageShare } from './attachedMark';
import { inkPathD } from '../inkSmooth';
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
  /** The annotations selected together with `selected` (a pen row's strokes): each is ringed. */
  group?: ReadonlySet<string>;
  /** The annotations ringed for a moment (an undo, a jump from the notes pane). */
  flash: ReadonlySet<string>;
  /** The ones the eraser has under its stroke, left out (Task 14). */
  hidden: ReadonlySet<string>;
  /** The strokes the eraser has passed over in a drag still on: drawn faded and dashed until the pen lifts (mockup `.going`), then gone (Task 14). */
  going: ReadonlySet<string>;
  /** The page's zoom (CSS px of the page div per page unit): a going stroke's dash is 3 on and 5 off in CSS px at any zoom. Left out, 1. */
  scale?: number;
  /** The page's own /Rotate (`pdfPage.rotate`), which makes its text upright: the quads' corners are named in that frame. Left out, 0. */
  pageRotate?: number;
  /** A page note's point (pageNotePoint, page space) by its id; a page note without one is not drawn yet (its page's text is still being read). */
  pagePoints?: ReadonlyMap<string, readonly [number, number]>;
}

type Point = [number, number];
export interface WashShape { id: string; color: AnnotationColor; points: Point[] }
export interface LineShape { id: string; color: AnnotationColor; x1: number; y1: number; x2: number; y2: number; width: number }
export interface StrokeShape { id: string; color: AnnotationColor; /** The stroke's own points (PDF points): what its path text is cached by. */ src: readonly number[]; /** The points in the page's viewport (made when asked for: a rebuild that finds the path cached never asks). */ readonly points: Point[]; width: number; going: boolean; /** The dash of a going stroke in page units, null for the others. */ dash: [number, number] | null }
/** A mark at a share of the page (0–1 across, 0–1 down). */
export interface MarkShape { id: string; color: AnnotationColor; at: Point }
/** A tail stands on a corner of the last line and is pushed on along the reading direction (a unit vector on the viewport). */
export interface TailShape extends MarkShape { dir: Point }
/** A ring: the box it hugs (shares of the page) and how far it stands out of it in CSS px, across and along the text apart: 1 px along a line, only 0.5 px across it, so at a PDF's leading its edge never reaches the neighbouring line's letters. */
export interface RingShape { id: string; flash: boolean; box: PageShare; pad: [number, number] }
/** The ring's outset in CSS px: [along x, along y]. */
export const RING_OUT_PX = 2;
export const RING_ACROSS_PX = 0.5;
/** Along a line of text the ring stands 1 px out: at 95 % a word space is 3.5 px, and 2 px with the 1.5 px stroke put the ring's edge on the neighbouring word's last letter. */
export const RING_ALONG_PX = 1;
export interface PageShapes { wash: WashShape[]; lines: LineShape[]; strokes: StrokeShape[]; notes: MarkShape[]; tails: TailShape[]; rings: RingShape[] }

/** The mark's size and how far inside the page's box it is kept (spec 4.2). */
export const NOTE_MARK_PX = 20;
export const MARK_INSET_PX = 4;
/** The tail's centre is this far past the line's end (half its 12 px and 1 px): it hangs beside the last letter, never on it (the mockup's left: 1px). */
export const TAIL_PX = 12;
export const TAIL_OFFSET_PX = TAIL_PX / 2 + 1;
/** 1 pt (1.33 px at 100 %, near the mockup's 1.4): a thinner line lost half its contrast on a 1x display. */
const MIN_UNDERLINE_PT = 1;
const UNDERLINE_SHARE = 0.07;

const pdfOf = (r: AnnotationRecord): PdfAnchor | null => (r.anchor.kind === 'pdf' ? (r.anchor as PdfAnchor) : null);

/** Where a page-space point stands in the page's own upright frame (its /Rotate, no turn of the reader's), up to an offset: only order matters. */
const UPRIGHT: Record<number, (x: number, y: number) => Point> = {
  0: (x, y) => [x, -y],
  90: (x, y) => [y, x],
  180: (x, y) => [-x, y],
  270: (x, y) => [-y, -x],
};

/**
 * A quad's corners in the viewport, upper left, upper right, lower right, lower left of the text as the page's own /Rotate makes it upright
 * (the quad stores them in page space, where a /Rotate 90 page's lines run along y): the four points are ordered in that frame, then mapped
 * through the viewport, so a turn by the reader moves them with the page and an underline stays on the text's lower side.
 */
function corners(q: Quad, base: MarkViewport, pageRotate: number): [Point, Point, Point, Point] {
  const up = UPRIGHT[((pageRotate % 360) + 360) % 360] ?? UPRIGHT[0]!;
  const pts = [0, 2, 4, 6].map((i) => ({ x: q[i]!, y: q[i + 1]!, u: up(q[i]!, q[i + 1]!) }));
  pts.sort((a, b) => a.u[1] - b.u[1] || a.u[0] - b.u[0]);
  const [top, bottom] = [pts.slice(0, 2).sort((a, b) => a.u[0] - b.u[0]), pts.slice(2).sort((a, b) => a.u[0] - b.u[0])];
  const at = (p: { x: number; y: number }): Point => {
    const v = base.convertToViewportPoint(p.x, p.y);
    return [v[0]!, v[1]!];
  };
  return [at(top[0]!), at(top[1]!), at(bottom[1]!), at(bottom[0]!)];
}

/** The boxes of a highlight's lines: quads that stand on one line (their extents across the text agree within 2 pt, the gap along it no more than a line high) are one run. */
function lineRuns(quads: ReadonlyArray<readonly [Point, Point, Point, Point]>): Array<{ x0: number; y0: number; x1: number; y1: number; horizontal: boolean }> {
  const boxes = quads.map((c) => {
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), horizontal: Math.abs(c[1][0] - c[0][0]) >= Math.abs(c[1][1] - c[0][1]) };
  });
  const runs: Array<{ x0: number; y0: number; x1: number; y1: number; horizontal: boolean }> = [];
  for (const b of boxes) {
    const run = runs.find((r) => {
      if (r.horizontal !== b.horizontal) return false;
      const [across0, across1, a0, a1, high] = b.horizontal ? [b.y0 - r.y0, b.y1 - r.y1, b.x0 - r.x1, r.x0 - b.x1, b.y1 - b.y0] : [b.x0 - r.x0, b.x1 - r.x1, b.y0 - r.y1, r.y0 - b.y1, b.x1 - b.x0];
      return Math.abs(across0) <= 2 && Math.abs(across1) <= 2 && Math.max(a0, a1) <= high;
    });
    if (run) {
      run.x0 = Math.min(run.x0, b.x0);
      run.y0 = Math.min(run.y0, b.y0);
      run.x1 = Math.max(run.x1, b.x1);
      run.y1 = Math.max(run.y1, b.y1);
    } else runs.push({ ...b });
  }
  return runs;
}

/**
 * What a stroke costs to draw is its points' conversion and its path text, and neither changes while the stroke's body and the page's geometry stay: a rebuild of a page
 * (a zoom, a colour, a selection) reuses both. The key is the body's own points array (a new array whenever the stroke changes: an update, an undo) and the page's size and
 * turn; the path text hangs on the converted points the same way. Entries go with the arrays (WeakMap).
 */
const convertedInk = new WeakMap<readonly number[], { geo: string; pts: Point[] }>();
/** A viewport as the affine map from PDF points to its own space: [a, b, c, d, e, f] (SVG's matrix(): x' = ax + cy + e, y' = bx + dy + f). Found from the images of three points. */
type Affine = readonly [number, number, number, number, number, number];
export function affineOf(base: MarkViewport): Affine {
  const o = base.convertToViewportPoint(0, 0);
  const px = base.convertToViewportPoint(1, 0);
  const py = base.convertToViewportPoint(0, 1);
  return [px[0]! - o[0]!, px[1]! - o[1]!, py[0]! - o[0]!, py[1]! - o[1]!, o[0]!, o[1]!];
}
/** `to` after the inverse of `from`: the map that takes what was drawn for `from`'s space to `to`'s (a turn of the page is a turn and a shift of its drawing). */
export function carry(from: Affine, to: Affine): Affine {
  const [a, b, c, d, e, f] = from;
  const det = a * d - b * c;
  const inv: Affine = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
  const [p, q, r, t, u, v] = to;
  return [p * inv[0] + r * inv[1], q * inv[0] + t * inv[1], p * inv[2] + r * inv[3], q * inv[2] + t * inv[3], p * inv[4] + r * inv[5] + u, q * inv[4] + t * inv[5] + v];
}
const isIdentity = (m: Affine): boolean => Math.abs(m[0] - 1) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[3] - 1) + Math.abs(m[4]) + Math.abs(m[5]) < 1e-6;
/** A stroke's path text with the viewport space it was made in: a turn of the page moves it by a transform on the element, and the text is not made again. */
const pathOfBody = new WeakMap<readonly number[], { ref: Affine; d: string }>();
function inkPoints(body: readonly number[], base: MarkViewport, rotate: number): Point[] {
  const geo = `${base.width}|${base.height}|${rotate}`;
  const hit = convertedInk.get(body);
  if (hit?.geo === geo) return hit.pts;
  const pts: Point[] = [];
  for (let i = 0; i + 1 < body.length; i += 2) {
    const p = base.convertToViewportPoint(body[i]!, body[i + 1]!);
    pts.push([p[0]!, p[1]!]);
  }
  convertedInk.set(body, { geo, pts });
  return pts;
}
function inkPath(points: Point[]): string {
  const flat = new Float64Array(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    flat[2 * i] = points[i]![0];
    flat[2 * i + 1] = points[i]![1];
  }
  return inkPathD(flat, num);
}

/** The page's annotations as shapes, from its records; the viewport is the page at scale 1 in its present rotation. */
export function pageShapes(records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): PageShapes {
  const out: PageShapes = { wash: [], lines: [], strokes: [], notes: [], tails: [], rings: [] };
  const share = (p: Point): Point => [p[0] / base.width, p[1] / base.height];
  const isSelected = (id: string): boolean => id === opts.selected || opts.group?.has(id) === true;
  const ringBox = (id: string, b: { x0: number; y0: number; x1: number; y1: number }, pad: [number, number] = [RING_OUT_PX, RING_OUT_PX]) =>
    out.rings.push({ id, flash: opts.flash.has(id), pad, box: { left: b.x0 / base.width, top: b.y0 / base.height, width: (b.x1 - b.x0) / base.width, height: (b.y1 - b.y0) / base.height } });
  const rotate = opts.pageRotate ?? 0;
  for (const r of records) {
    if (opts.hidden.has(r.id)) continue;
    const anchor = pdfOf(r);
    if (anchor === null) continue;
    if (r.type === 'highlight' || r.type === 'underline') {
      const quads = anchor.quads.map((q) => corners(q, base, rotate));
      /** What the ring goes round: an underline's line stands below its quad, so the ring's lower edge is let down past it (the line is drawn whole inside the ring). */
      const ringQuads: Array<readonly [Point, Point, Point, Point]> = [];
      for (const [ul, ur, lr, ll] of quads) {
        if (r.type === 'highlight') {
          out.wash.push({ id: r.id, color: r.color, points: [ul, ur, lr, ll] });
          ringQuads.push([ul, ur, lr, ll]);
        } else {
          // The line stands on the quad's lower edge, stepped down (away from its upper edge) by half its width so it does not cut the letters.
          const height = Math.hypot(ll[0] - ul[0], ll[1] - ul[1]);
          const width = Math.max(MIN_UNDERLINE_PT, height * UNDERLINE_SHARE);
          const [dx, dy] = height > 0 ? [(ll[0] - ul[0]) / height, (ll[1] - ul[1]) / height] : [0, 1];
          const drop = width + RING_ACROSS_PX;
          ringQuads.push([ul, ur, [lr[0] + dx * drop, lr[1] + dy * drop], [ll[0] + dx * drop, ll[1] + dy * drop]]);
          out.lines.push({ id: r.id, color: r.color, x1: ll[0] + (dx * width) / 2, y1: ll[1] + (dy * width) / 2, x2: lr[0] + (dx * width) / 2, y2: lr[1] + (dy * width) / 2, width });
        }
      }
      if (isSelected(r.id) || opts.flash.has(r.id)) for (const run of lineRuns(ringQuads)) ringBox(r.id, run, run.horizontal ? [RING_ALONG_PX, RING_ACROSS_PX] : [RING_ACROSS_PX, RING_ALONG_PX]);
      const last = quads[quads.length - 1];
      if (r.body.comment !== '' && last) {
        const [dx, dy] = [last[1][0] - last[0][0], last[1][1] - last[0][1]];
        const len = Math.hypot(dx, dy);
        out.tails.push({ id: r.id, color: r.color, at: share(last[1]), dir: len > 0 ? [dx / len, dy / len] : [1, 0] });
      }
    } else if (r.type === 'ink') {
      const width = INK_SIZES.pdfPt[r.body.size - 1]!;
      const going = opts.going.has(r.id);
      const k = opts.scale ?? 1;
      // 3 px on and 5 px off; the round caps reach half the width into the gap from both sides, so the gap is let out by the whole width.
      const body = r.body.points;
      out.strokes.push({ id: r.id, color: r.color, src: body, get points() { return inkPoints(body, base, rotate); }, width, going, dash: going ? [3 / k, 5 / k + width] : null });
      const pts = isSelected(r.id) || opts.flash.has(r.id) ? inkPoints(body, base, rotate) : [];
      if (pts.length > 0) {
        // The ring goes round the points, not the anchor's box: a stroke saved while it was drawn (N15) was anchored on a box that holds it, not hugs it.
        const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
        // The round ends reach half the stroke's width past its points: the ring stands clear of them.
        const half = INK_SIZES.pdfPt[r.body.size - 1]! / 2;
        ringBox(r.id, { x0: Math.min(...xs) - half, y0: Math.min(...ys) - half, x1: Math.max(...xs) + half, y1: Math.max(...ys) + half });
      }
    } else if (r.type === 'note') {
      // A note on its page alone (an accepted tutor proposal) stands at the point found for it once its page's text was read (spec 13.7); a point note at its own.
      const q = notePoint(r, opts.pagePoints);
      if (!q) continue;
      const p = base.convertToViewportPoint(q[0], q[1]);
      const at = share([p[0]!, p[1]!]);
      out.notes.push({ id: r.id, color: r.color, at });
      if (isSelected(r.id) || opts.flash.has(r.id)) out.rings.push({ id: r.id, flash: opts.flash.has(r.id), pad: [RING_OUT_PX, RING_OUT_PX], box: { left: at[0], top: at[1], width: 0, height: 0 } });
    }
  }
  return out;
}

/** Where a note's mark stands in page space: its anchor's point, or for a note on a page alone the point `pagePoints` holds for it (none yet: undefined). */
function notePoint(r: AnnotationRecord, pagePoints: LayerOptions['pagePoints']): readonly [number, number] | undefined {
  if (r.anchor.kind !== 'pdf') return undefined;
  if (r.anchor.precision === 'page') return pagePoints?.get(r.id);
  const q = (r.anchor as PdfAnchor).quads[0];
  return q === undefined ? undefined : [q[0], q[1]];
}

/**
 * A note mark's centre in CSS pixels of the page (`pageCss` its size now): the point itself, pushed in so the 20 px mark stands 4 px inside the page's box.
 * A note on a page alone stands at `pagePoint` (pageNotePoint), which it must be given.
 */
export function noteMarkCentre(anchor: PdfAnchor | PdfPageAnchor, base: MarkViewport, pageCss: { width: number; height: number }, pagePoint?: readonly [number, number]): [number, number] {
  const q = anchor.precision === 'page' ? pagePoint : anchor.quads[0];
  if (!q) throw new Error('a note on a page alone has no point yet');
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
/** What a test may read of the layers' speed (spec 19): how long each build of a page's layers took and how many records it was given. Kept only while the E2E probe is on. */
export const layerLog: Array<{ records: number; ms: number }> = [];
let logging = false;
const LAYER_LOG_CAP = 5_000;
export function trackLayers(on: boolean): void {
  logging = on;
  if (!on) layerLog.length = 0;
}

export function drawPageAnnotations(pageDiv: HTMLElement, records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): void {
  const start = logging ? performance.now() : 0;
  drawPage(pageDiv, records, base, opts);
  if (logging) {
    layerLog.push({ records: records.length, ms: performance.now() - start });
    if (layerLog.length > LAYER_LOG_CAP) layerLog.splice(0, layerLog.length - LAYER_LOG_CAP);
  }
}

/** The path elements of the layer being replaced, by stroke id, with the path text each was made from: a stroke whose text and width are the same is moved into the new layer as it is. */
const madeFrom = new WeakMap<Element, { d: string; width: string; transform: string }>();

function drawPage(pageDiv: HTMLElement, records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): void {
  const kept = new Map<string, SVGPathElement>();
  for (const el of pageDiv.querySelectorAll<SVGPathElement>(':scope > .learn-annot-ink > path')) kept.set(el.dataset['annotId']!, el);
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
    const here = affineOf(base);
    for (const st of s.strokes) {
      // The path text of a stroke made for another turn of the page is carried to this one by a transform: nothing is converted or written again.
      const made = pathOfBody.get(st.src);
      let d: string;
      let transform = '';
      if (made !== undefined) {
        d = made.d;
        const m = carry(made.ref, here);
        if (!isIdentity(m)) transform = `matrix(${m.map((v) => String(Math.round(v * 1e6) / 1e6)).join(', ')})`;
      } else {
        d = inkPath(st.points);
        pathOfBody.set(st.src, { ref: here, d });
      }
      const width = num(st.width);
      const old = kept.get(st.id);
      const from = old === undefined ? undefined : madeFrom.get(old);
      // The element of the layer before, when nothing but the colour (and the transform) can differ: it is moved, not made and parsed again.
      if (old !== undefined && from?.d === d && from.width === width && !st.going && !old.classList.contains('is-going')) {
        old.style.stroke = ink(st.color);
        if (transform === '') old.removeAttribute('transform');
        else old.setAttribute('transform', transform);
        madeFrom.set(old, { d, width, transform });
        svg.append(old);
        continue;
      }
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', d);
      if (transform !== '') path.setAttribute('transform', transform);
      path.setAttribute('stroke-width', width);
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('fill', 'none');
      if (st.going) {
        path.classList.add('is-going');
        path.setAttribute('stroke-dasharray', st.dash!.map(num).join(' '));
      }
      path.style.stroke = ink(st.color);
      tag(path, st.id, 'ink');
      madeFrom.set(path, { d, width, transform });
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
      if (opts.selected === n.id || opts.group?.has(n.id)) el.classList.add('is-selected');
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
      // The tail stands 7 px along the reading direction from the line's end corner; it may touch the page's edge.
      const [ox, oy] = [t.dir[0] * TAIL_OFFSET_PX, t.dir[1] * TAIL_OFFSET_PX];
      el.style.left = `clamp(${TAIL_PX / 2}px, calc(${percent(t.at[0])} + ${num(ox)}px), calc(100% - ${TAIL_PX / 2}px))`;
      el.style.top = `clamp(${TAIL_PX / 2}px, calc(${percent(t.at[1])} + ${num(oy)}px), calc(100% - ${TAIL_PX / 2}px))`;
      el.dataset['annotMark'] = t.id;
      tag(el, t.id, typeOf.get(t.id) ?? 'highlight');
      el.append(iconElement(MESSAGE_SQUARE, 10));
      marks.append(el);
    }
    for (const r of s.rings) {
      if (r.box.width === 0 && r.box.height === 0 && typeOf.get(r.id) === 'note') continue; // the note's ring is its own outline
      const el = document.createElement('div');
      el.className = r.flash ? 'annot-ring is-flash' : 'annot-ring';
      // The box grown by the ring's outset (the outline itself stands 0 out of it): 2 px along the text, 0.5 px across.
      const [px, py] = r.pad;
      el.style.left = `calc(${percent(r.box.left)} - ${px}px)`;
      el.style.top = `calc(${percent(r.box.top)} - ${py}px)`;
      el.style.width = `calc(${percent(r.box.width)} + ${2 * px}px)`;
      el.style.height = `calc(${percent(r.box.height)} + ${2 * py}px)`;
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
