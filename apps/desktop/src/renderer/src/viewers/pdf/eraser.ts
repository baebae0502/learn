import { INK_SIZES, distanceToPolyline, fromFrameShare, type AnnotationRecord, type FrameBox, type FrameStroke } from '@learn/domain';
import { inkCurve } from '../inkSmooth';
import type { AnnotationsState } from '../../annotations/annotationStore';
import type { PendingOp } from '../../annotations/saveQueue';

/** The path of a drag as samples no further apart than half the reach, so a quick drag does not step over a thin stroke. */
function walk(path: readonly number[], reach: number): number[] {
  const n = Math.floor(path.length / 2);
  const step = Math.max(reach / 2, 1e-3);
  const samples: number[] = [path[0]!, path[1]!];
  for (let i = 1; i < n; i++) {
    const [ax, ay, bx, by] = [path[2 * i - 2]!, path[2 * i - 1]!, path[2 * i]!, path[2 * i + 1]!];
    const parts = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 1; k <= parts; k++) samples.push(ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts);
  }
  return samples;
}

/**
 * The pen strokes a path of the eraser passes (spec 6.4, N10), by id in the order of `records`. `path` is a flat list of points of the page in PDF
 * points; `tolPt` is the ring's reach of 6 CSS pixels in points, and the stroke adds half its own width: a ring that touches the ink takes it. A highlight, an underline and a note are not
 * pen strokes and are never taken. The distance is to the stroke's drawn curve (the one the layer and the live canvas draw), not to the chords between its points. The path is walked at no more than half the reach between samples, so a quick drag does not step over a thin stroke.
 */
/** A stroke's curve as a polyline, made once for as long as its points array stands (a drag asks for it at every sample). */
const curves = new WeakMap<readonly number[], number[]>();
const curveOf = (points: readonly number[]): number[] => {
  let c = curves.get(points);
  if (c === undefined) curves.set(points, (c = inkCurve(points)));
  return c;
};

export function eraseHits(records: readonly AnnotationRecord[], path: readonly number[], tolPt: number): string[] {
  const n = Math.floor(path.length / 2);
  if (n === 0) return [];
  const samples = walk(path, tolPt);
  const hits: string[] = [];
  for (const r of records) {
    if (r.type !== 'ink') continue;
    const reach = tolPt + INK_SIZES.pdfPt[r.body.size - 1]! / 2;
    for (let i = 0; i + 1 < samples.length; i += 2) {
      if (distanceToPolyline(samples[i]!, samples[i + 1]!, curveOf(r.body.points)) <= reach) {
        hits.push(r.id);
        break;
      }
    }
  }
  return hits;
}

/** What the page and the store give the eraser while a drag is on. */
export interface EraserDeps {
  /** The page's annotations (the saved ones; those already taken are left out by the session). */
  records(pageIndex: number): readonly AnnotationRecord[];
  /** The reach of 6 CSS pixels in this page's points. */
  tolPt(pageIndex: number): number;
  /** The strokes the eraser has under it now (all of them, not only the new ones): the layer leaves them out. */
  hide(ids: ReadonlySet<string>): void;
  /** The one undo step of the drag. */
  erase(ids: string[]): void;
}

export interface EraserSession {
  /** A point of the drag, in PDF points of page `pageIndex`; the first of a page is a press. */
  point(pageIndex: number, x: number, y: number): void;
  /** The pointer is lifted: every stroke hidden is deleted in one step. */
  end(): void;
  /** The drag is over and nothing is deleted (the tab went, the page was lost): the strokes come back. */
  cancel(): void;
}

/** One drag of the eraser (N10): strokes are hidden at once as the pointer passes and deleted together when it lifts. */
export function createEraserSession(deps: EraserDeps): EraserSession {
  const taken = new Set<string>();
  let last: { pageIndex: number; x: number; y: number } | null = null;
  return {
    point(pageIndex, x, y) {
      const path = last !== null && last.pageIndex === pageIndex ? [last.x, last.y, x, y] : [x, y];
      last = { pageIndex, x, y };
      const fresh = eraseHits(deps.records(pageIndex).filter((r) => !taken.has(r.id)), path, deps.tolPt(pageIndex));
      if (fresh.length === 0) return;
      for (const id of fresh) taken.add(id);
      deps.hide(new Set(taken));
    },
    end() {
      const ids = [...taken];
      taken.clear();
      last = null;
      if (ids.length > 0) deps.erase(ids);
      deps.hide(new Set());
    },
    cancel() {
      taken.clear();
      last = null;
      deps.hide(new Set());
    },
  };
}

/** The deletes of a drag, as the store takes them. */
export const deletesOf = (ids: readonly string[]): PendingOp[] => ids.map((id) => ({ kind: 'delete', id }));


/** The eraser's reach on a card, in CSS px of the frame box (spec 10.3: the distance is measured in px, as the PDF's 6 px are). */
export const FRAME_ERASER_REACH_PX = 6;

/**
 * The strokes of a card a path of the eraser passes, by index in ascending order (spec 10.3). Strokes are shares of the frame box and the path is in px of
 * the same space as `box`: each stroke is placed by the box first, so the reach is the same number of px in any letterbox. A stroke's reach is `reachPx` and
 * half its own width, the size's share of the box's height. A box of no size takes nothing.
 */
export function eraseFrameHits(strokes: readonly FrameStroke[], path: readonly number[], box: FrameBox, reachPx: number): number[] {
  const n = Math.floor(path.length / 2);
  if (n === 0 || !(box.width > 0 && box.height > 0)) return [];
  const samples = walk(path, reachPx);
  const hits: number[] = [];
  strokes.forEach((s, index) => {
    const px: number[] = [];
    for (let i = 0; i + 1 < s.points.length; i += 2) px.push(...fromFrameShare(s.points[i]!, s.points[i + 1]!, box));
    const reach = reachPx + (INK_SIZES.frameShare[s.size - 1]! * box.height) / 2;
    for (let i = 0; i + 1 < samples.length; i += 2) {
      if (distanceToPolyline(samples[i]!, samples[i + 1]!, px) <= reach) {
        hits.push(index);
        break;
      }
    }
  });
  return hits;
}

/** What the page gives the eraser while a drag is on a card. */
export interface FrameEraserDeps {
  /** The card's strokes now. */
  strokes(): readonly FrameStroke[];
  /** The frame box in the space the points are in (px of the surface), or null while the stage has no size. */
  box(): FrameBox | null;
  reachPx: number;
  /** The strokes (by index) the eraser has under it now: the overlay leaves them out, as the PDF's layer does. */
  hide(indices: ReadonlySet<number>): void;
  /** The one undo step of the drag: the strokes (by index, ascending) to take off the card. */
  erase(indices: number[]): void;
}

export interface FrameEraserSession {
  /** A point of the drag in px of the surface; the first is a press. */
  point(x: number, y: number): void;
  /** The pointer is lifted: every stroke hidden is taken off the card in one step. */
  end(): void;
  /** The drag is over and nothing is taken (esc, a tool put down, the stage lost). */
  cancel(): void;
}

/** One drag of the eraser on a card (spec 10.3): strokes hide at once and go together when the pointer lifts. */
export function createFrameEraserSession(deps: FrameEraserDeps): FrameEraserSession {
  const taken = new Set<number>();
  let last: [number, number] | null = null;
  return {
    point(x, y) {
      const box = deps.box();
      const path = last ? [last[0], last[1], x, y] : [x, y];
      last = [x, y];
      if (!box) return;
      const strokes = deps.strokes();
      const fresh = eraseFrameHits(strokes, path, box, deps.reachPx).filter((i) => !taken.has(i));
      if (fresh.length === 0) return;
      for (const i of fresh) taken.add(i);
      deps.hide(new Set(taken));
    },
    end() {
      const indices = [...taken].sort((a, b) => a - b);
      taken.clear();
      last = null;
      if (indices.length > 0) deps.erase(indices);
      deps.hide(new Set());
    },
    cancel() {
      taken.clear();
      last = null;
      deps.hide(new Set());
    },
  };
}

/** The strokes without the ones at `indices`, in their order. */
export const frameStrokesWithout = (strokes: readonly FrameStroke[], indices: readonly number[]): FrameStroke[] => strokes.filter((_, i) => !indices.includes(i));

/** The lift of the eraser: one update of the card with its words and the strokes left, one undo step (a pen stroke is one the same way). */
export function eraseFrameCard(act: AnnotationsState['act'], card: Extract<AnnotationRecord, { type: 'frame' }>, indices: readonly number[]): void {
  if (indices.length === 0) return;
  act(card.itemId, [{ kind: 'update', id: card.id, body: { text: card.body.text, strokes: frameStrokesWithout(card.body.strokes, indices) } }], { when: 'now', undo: true });
}
