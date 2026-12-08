import { INK_SIZES, ANNOTATION_LIMITS, inkQuad, roundPoints, simplifyPoints, type AnnotationColor, type AnnotationRecord, type InkBody, type InkSize, type Quad } from '@learn/domain';
import { annotationsStore } from '../../annotations/annotationStore';
import type { MarkViewport } from './attachedMark';
import { placeLayer } from './pageLayers';

/** One pen stroke while the pointer is down (spec 6.3). `points` are CSS pixels of the page div, cut to its box. */
export interface PenSession {
  itemId: string;
  pageIndex: number;
  id: string;
  size: InkSize;
  color: AnnotationColor;
  /** When the pointer went down (`performance.now()`). */
  started: number;
  /** The first save (500 ms into a long stroke) has made the annotation. */
  created: boolean;
  points: number[];
}

/** The tolerance of the simplification (spec 6.3) in points: a stroke drawn at any zoom keeps the shape the eye sees at 100 %. */
export const SIMPLIFY_PT = 0.2;
/** A long stroke is made 500 ms in and saved again every 500 ms (N15). */
export const STROKE_SAVE_MS = ANNOTATION_LIMITS.strokeSaveMs;
/** The stroke ends when the pointer has been outside its page this long. */
export const OUTSIDE_PAGE_MS = 2_000;

type PageBox = readonly [number, number, number, number];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * A stroke's body and its box (spec 6.3): every point is converted to PDF points and cut to the page's box `[x0, y0, x1, y1]`, the list is simplified at
 * 0.2 pt and rounded to two decimals; one point is the same point twice. The quad is the box of the points grown by half the width.
 */
export function strokeBody(points: readonly number[], toPdf: (x: number, y: number) => number[], size: InkSize, pageBox: PageBox): { body: InkBody; quad: Quad } {
  const pdf: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const p = toPdf(points[i]!, points[i + 1]!);
    pdf.push(clamp(p[0]!, pageBox[0], pageBox[2]), clamp(p[1]!, pageBox[1], pageBox[3]));
  }
  const body: InkBody = { size, points: roundPoints(simplifyPoints(pdf, SIMPLIFY_PT), 2) };
  return { body, quad: inkQuad(body.points, INK_SIZES.pdfPt[size - 1]!, pageBox) };
}

/**
 * The box of a stroke that is still being drawn: the whole page. A saved annotation's anchor is not changed by an update, so a stroke saved while it
 * is drawn (N15) stands in the box it will certainly lie in, not in the one its first half made.
 */
export const pageBoxQuad = (pageBox: PageBox): Quad => [pageBox[0], pageBox[3], pageBox[2], pageBox[3], pageBox[0], pageBox[1], pageBox[2], pageBox[1]];

/** What a 500 ms tick of a stroke does: the first makes it, a later one saves the points again, and one with nothing new saves nothing. */
export function tickPlan(s: { created: boolean; saved: number; points: number }): 'create' | 'update' | 'none' {
  if (s.points === 0) return 'none';
  if (!s.created) return 'create';
  return s.points > s.saved ? 'update' : 'none';
}

/** What a test may read of the input's speed (spec 19): the time of each point's event and of the frame that drew it, both on the page's clock. */
export const latencyLog: Array<{ eventMs: number; frameMs: number }> = [];
let logging = false;
const LATENCY_CAP = 50_000;
/** Turned on by the E2E probe only; off, nothing is kept. */
export function trackLatency(on: boolean): void {
  logging = on;
  if (!on) latencyLog.length = 0;
}

export interface PenDeps {
  itemId: string;
  revisionId: string;
  pageIndex: number;
  /** The page's viewport at scale 1 now, and its conversion from a point of that viewport to PDF points. */
  viewport(): MarkViewport & { convertToPdfPoint(x: number, y: number): number[]; viewBox: number[] };
  settings(): { color: AnnotationColor; size: InkSize };
  /** Whether this press starts a stroke: the pen tool, the primary button, no region mode, no context press. */
  active(e: PointerEvent): boolean;
  /** The annotation (by id) the page's layer leaves out because the live canvas shows it; null when none. */
  hide(id: string | null): void;
  /** Why the item cannot take a stroke of `points` points more: 20,000 annotations ('items') or 1,000,000 pen points ('pen'); null when it can. */
  full(points: number): 'items' | 'pen' | null;
  /** Said when the stroke is not made because the item is full. */
  refuse(why: 'items' | 'pen'): void;
  /** The ink colour as the page paints it: a CSS colour. */
  color(color: AnnotationColor): string;
}

/** The pen on one page div (spec 6.3): the pointer's points are drawn on a canvas each frame and saved when the pen lifts. Returns what takes it off again. */
export function attachPen(pageDiv: HTMLElement, deps: PenDeps): () => void {
  let live: {
    s: PenSession;
    pointerId: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    width: number;
    height: number;
    /** Points already drawn (an index into `s.points` in pairs), and the stamps of those drawn next. */
    drawn: number;
    stamps: number[];
    frame: number;
    tick: ReturnType<typeof setTimeout> | null;
    outside: ReturnType<typeof setTimeout> | null;
    saved: number;
    ended: boolean;
    /** The item had no room: the stroke goes on being drawn and is never saved, and the refusal was said once. */
    refused: boolean;
  } | null = null;

  const box = () => pageDiv.getBoundingClientRect();
  /** The point of an event in CSS px of the page div, and whether it is inside the box. */
  const local = (e: { clientX: number; clientY: number }, r: DOMRect) => {
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    return { x: clamp(x, 0, r.width), y: clamp(y, 0, r.height), inside: x >= 0 && y >= 0 && x <= r.width && y <= r.height };
  };

  /** The points as a body, for a page `r` pixels across when they were drawn: the viewport of the page at scale 1 is stretched to the div's box, so a point of the div is scaled to it first. */
  const bodyOf = (s: PenSession, r: { width: number; height: number }) => {
    const vp = deps.viewport();
    const [kx, ky] = [r.width === 0 ? 1 : vp.width / r.width, r.height === 0 ? 1 : vp.height / r.height];
    const [x0, y0, x1, y1] = vp.viewBox as [number, number, number, number];
    return strokeBody(s.points, (x, y) => vp.convertToPdfPoint(x * kx, y * ky), s.size, [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
  };
  const pageBoxOf = (): PageBox => {
    const [x0, y0, x1, y1] = deps.viewport().viewBox as [number, number, number, number];
    return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  };
  const recordOf = (s: PenSession, body: InkBody, quad: Quad, revisionId: string, now: string): AnnotationRecord => ({
    id: s.id, itemId: s.itemId, type: 'ink', color: s.color, anchorId: '', version: 0, createdAt: now, updatedAt: now, originMessageId: null, image: null,
    anchor: { kind: 'pdf', revisionId, precision: 'region', pageIndex: s.pageIndex, quads: [quad], coordinateSpace: 'pdf-user-space' },
    body,
  });

  const pxPerPt = (r: DOMRect): number => r.width / deps.viewport().width;

  /** Draws the points not yet drawn: from the one before the first new, so the line is whole. */
  const paint = (ts: number) => {
    const l = live;
    if (!l) return;
    l.frame = 0;
    if (!l.canvas.isConnected) placeLayer(pageDiv, l.canvas, 'learn-annot-live');
    const { s, ctx } = l;
    const n = s.points.length / 2;
    if (l.drawn >= n) return;
    ctx.beginPath();
    if (l.drawn === 0) {
      ctx.arc(s.points[0]!, s.points[1]!, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
    }
    const from = Math.max(l.drawn - 1, 0);
    ctx.moveTo(s.points[2 * from]!, s.points[2 * from + 1]!);
    for (let i = from + 1; i < n; i++) ctx.lineTo(s.points[2 * i]!, s.points[2 * i + 1]!);
    ctx.stroke();
    l.drawn = n;
    if (logging) {
      for (const eventMs of l.stamps) latencyLog.push({ eventMs, frameMs: ts });
      if (latencyLog.length > LATENCY_CAP) latencyLog.splice(0, latencyLog.length - LATENCY_CAP);
    }
    l.stamps = [];
  };

  const save = (l: NonNullable<typeof live>, final: boolean) => {
    if (l.refused) return;
    const { s } = l;
    // The size of the page when the stroke began: its points are pixels of that page, whatever the page is now (a zoom with no pointer move in between).
    const r = { width: l.width, height: l.height };
    const plan = final ? (s.created ? 'update' : 'create') : tickPlan({ created: s.created, saved: l.saved, points: s.points.length });
    if (plan === 'none') return;
    const { body, quad } = bodyOf(s, r);
    const store = annotationsStore.getState();
    if (plan === 'create') {
      const why = deps.full(body.points.length / 2);
      if (why !== null) {
        l.refused = true;
        deps.refuse(why);
        return;
      }
      const record = recordOf(s, body, final ? quad : pageBoxQuad(pageBoxOf()), deps.revisionId, new Date().toISOString());
      s.created = true;
      l.saved = s.points.length;
      store.act(s.itemId, [{ kind: 'create', record }], { when: 'now', undo: final });
      return;
    }
    l.saved = s.points.length;
    if (!final) {
      store.act(s.itemId, [{ kind: 'update', id: s.id, body }], { when: 'now', undo: false });
      return;
    }
    // The last save is the one undo step of the stroke: its undo takes the whole stroke away, its redo brings it back with the points.
    store.act(s.itemId, [{ kind: 'update', id: s.id, body }], { when: 'now', undo: true, inverse: [{ kind: 'delete', id: s.id }], forward: [{ kind: 'restore', id: s.id }, { kind: 'update', id: s.id, body }] });
  };

  const schedule = () => {
    const l = live;
    if (!l) return;
    l.tick = setTimeout(() => {
      if (live !== l) return;
      save(l, false);
      if (l.s.created) deps.hide(l.s.id);
      schedule();
    }, STROKE_SAVE_MS);
  };

  const finish = () => {
    const l = live;
    if (!l || l.ended) return;
    l.ended = true;
    if (l.tick !== null) clearTimeout(l.tick);
    if (l.outside !== null) clearTimeout(l.outside);
    cancelAnimationFrame(l.frame);
    pageDiv.removeEventListener('pointermove', onMove);
    pageDiv.removeEventListener('pointerup', onUp);
    pageDiv.removeEventListener('pointercancel', onUp);
    pageDiv.removeEventListener('lostpointercapture', onUp);
    try {
      pageDiv.releasePointerCapture(l.pointerId);
    } catch {
      // The capture was already gone.
    }
    live = null;
    save(l, true);
    l.canvas.remove();
    deps.hide(null);
  };

  function onMove(e: PointerEvent) {
    const l = live;
    if (!l || e.pointerId !== l.pointerId) return;
    const r = box();
    // The page was zoomed or turned under the pen: the points of the stroke no longer stand where they were drawn.
    if (Math.abs(r.width - l.width) > 0.5 || Math.abs(r.height - l.height) > 0.5) {
      finish();
      return;
    }
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const list = events.length > 0 ? events : [e];
    let inside = true;
    for (const ev of list) {
      const p = local(ev, r);
      inside = p.inside;
      l.s.points.push(p.x, p.y);
      l.stamps.push(ev.timeStamp);
    }
    if (inside) {
      if (l.outside !== null) clearTimeout(l.outside);
      l.outside = null;
    } else if (l.outside === null) l.outside = setTimeout(finish, OUTSIDE_PAGE_MS);
    if (l.s.points.length / 2 >= ANNOTATION_LIMITS.inkPoints) {
      finish();
      return;
    }
    if (l.frame === 0) l.frame = requestAnimationFrame(paint);
  }

  function onUp(e: PointerEvent) {
    if (live && e.pointerId === live.pointerId) finish();
  }

  const onDown = (e: PointerEvent) => {
    if (live || !deps.active(e)) return;
    const r = box();
    if (r.width === 0 || r.height === 0) return;
    const { size, color } = deps.settings();
    const canvas = document.createElement('canvas');
    canvas.className = 'learn-annot-live';
    canvas.setAttribute('aria-hidden', 'true');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const paintColor = deps.color(color);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = INK_SIZES.pdfPt[size - 1]! * pxPerPt(r);
    ctx.strokeStyle = paintColor;
    ctx.fillStyle = paintColor;
    placeLayer(pageDiv, canvas, 'learn-annot-live');
    const p = local(e, r);
    const s: PenSession = { itemId: deps.itemId, pageIndex: deps.pageIndex, id: crypto.randomUUID(), size, color, started: performance.now(), created: false, points: [p.x, p.y] };
    live = { s, pointerId: e.pointerId, canvas, ctx, width: r.width, height: r.height, drawn: 0, stamps: [e.timeStamp], frame: 0, tick: null, outside: null, saved: 0, ended: false, refused: false };
    try {
      pageDiv.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is gone cannot be captured; the stroke is the press alone.
    }
    pageDiv.addEventListener('pointermove', onMove);
    pageDiv.addEventListener('pointerup', onUp);
    pageDiv.addEventListener('pointercancel', onUp);
    pageDiv.addEventListener('lostpointercapture', onUp);
    live.frame = requestAnimationFrame(paint);
    schedule();
  };

  pageDiv.addEventListener('pointerdown', onDown);
  return () => {
    pageDiv.removeEventListener('pointerdown', onDown);
    finish();
  };
}
