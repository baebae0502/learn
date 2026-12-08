import { INK_SIZES, distanceToPolyline, type AnnotationRecord } from '@learn/domain';
import type { PendingOp } from '../../annotations/saveQueue';

/**
 * The pen strokes a path of the eraser passes (spec 6.4, N10), by id in the order of `records`. `path` is a flat list of points of the page in PDF
 * points; `tolPt` is the ring's reach of 6 CSS pixels in points, and the stroke adds half its own width: a ring that touches the ink takes it. A highlight, an underline and a note are not
 * pen strokes and are never taken. The path is walked at no more than half the reach between samples, so a quick drag does not step over a thin stroke.
 */
export function eraseHits(records: readonly AnnotationRecord[], path: readonly number[], tolPt: number): string[] {
  const n = Math.floor(path.length / 2);
  if (n === 0) return [];
  const step = Math.max(tolPt / 2, 1e-3);
  const samples: number[] = [path[0]!, path[1]!];
  for (let i = 1; i < n; i++) {
    const [ax, ay, bx, by] = [path[2 * i - 2]!, path[2 * i - 1]!, path[2 * i]!, path[2 * i + 1]!];
    const parts = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 1; k <= parts; k++) samples.push(ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts);
  }
  const hits: string[] = [];
  for (const r of records) {
    if (r.type !== 'ink') continue;
    const reach = tolPt + INK_SIZES.pdfPt[r.body.size - 1]! / 2;
    for (let i = 0; i + 1 < samples.length; i += 2) {
      if (distanceToPolyline(samples[i]!, samples[i + 1]!, r.body.points) <= reach) {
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
