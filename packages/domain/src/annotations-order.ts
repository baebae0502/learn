import type { SourceAnchor } from './anchors';
import type { AnnotationRecord } from './annotations';

export interface ReadingPlace { pageIndex: number | null; atMs: number | null; top: number; left: number }

/**
 * Where an annotation sits in reading order. A PDF's place is the upper edge (the larger y of the unrotated page space) and the left x of its
 * first quad; a page anchor is the top of its page. Time is its start.
 */
export function readingPlace(anchor: SourceAnchor, body?: unknown): ReadingPlace {
  if (anchor.kind === 'pdf') {
    // A pen stroke is placed by its points: one saved while it was drawn is anchored on its whole page (an update cannot move an anchor).
    const pts = anchor.precision === 'region' && body !== null && typeof body === 'object' ? (body as { points?: unknown }).points : undefined;
    if (Array.isArray(pts) && pts.length >= 2 && 'size' in (body as object)) {
      let left = Number.POSITIVE_INFINITY;
      let top = Number.NEGATIVE_INFINITY;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        left = Math.min(left, pts[i] as number);
        top = Math.max(top, pts[i + 1] as number);
      }
      return { pageIndex: anchor.pageIndex, atMs: null, top, left };
    }
    if (anchor.precision === 'page') return { pageIndex: anchor.pageIndex, atMs: null, top: Number.POSITIVE_INFINITY, left: 0 };
    const q = anchor.quads[0];
    if (!q) return { pageIndex: anchor.pageIndex, atMs: null, top: Number.POSITIVE_INFINITY, left: 0 };
    return { pageIndex: anchor.pageIndex, atMs: null, top: Math.max(q[1], q[3], q[5], q[7]), left: Math.min(q[0], q[2], q[4], q[6]) };
  }
  if (anchor.kind === 'video' || anchor.kind === 'audio') return { pageIndex: null, atMs: anchor.startMs, top: 0, left: 0 };
  return { pageIndex: null, atMs: null, top: 0, left: 0 };
}

/** Numbers ascending, a missing one last; never NaN, even for two infinities. */
const asc = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
};
const str = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type Ordered = { anchor: SourceAnchor; createdAt: string; id: string; body?: unknown };

/** Page, then the higher upper edge first, then the left, then the time made, then the id. Time is its start, then the time made. */
export function compareReading(a: Ordered, b: Ordered): number {
  const pa = readingPlace(a.anchor, a.body);
  const pb = readingPlace(b.anchor, b.body);
  return asc(pa.pageIndex, pb.pageIndex) || asc(pa.atMs, pb.atMs) || -asc(pa.top, pb.top) || asc(pa.left, pb.left) || str(a.createdAt, b.createdAt) || str(a.id, b.id);
}

export type PaneRow = { kind: 'one'; id: string } | { kind: 'ink'; pageIndex: number; ids: string[] };
export interface PaneGroup { pageIndex: number | null; rows: PaneRow[] }

/**
 * The notes pane's groups: one per PDF page in page order, and one for time (no page, by time then made) last. A page's pen strokes fold
 * into one row at the place of the topmost stroke (N9b).
 */
export function paneGroups(records: readonly AnnotationRecord[]): PaneGroup[] {
  const byPage = new Map<number | null, AnnotationRecord[]>();
  for (const r of records) {
    const page = readingPlace(r.anchor, r.body).pageIndex;
    const list = byPage.get(page);
    if (list) list.push(r);
    else byPage.set(page, [r]);
  }
  const groups: PaneGroup[] = [];
  for (const page of [...byPage.keys()].sort(asc)) {
    const sorted = [...byPage.get(page)!].sort(compareReading);
    const ink = page === null ? [] : sorted.filter((r) => r.type === 'ink');
    const rows: PaneRow[] = [];
    for (const r of sorted) {
      if (page !== null && r.type === 'ink') {
        if (r === ink[0]) rows.push({ kind: 'ink', pageIndex: page, ids: ink.map((i) => i.id) });
      } else rows.push({ kind: 'one', id: r.id });
    }
    groups.push({ pageIndex: page, rows });
  }
  return groups;
}
