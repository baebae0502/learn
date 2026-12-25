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

const comparePlaced = (a: { o: Ordered; p: ReadingPlace }, b: { o: Ordered; p: ReadingPlace }): number =>
  asc(a.p.pageIndex, b.p.pageIndex) || asc(a.p.atMs, b.p.atMs) || -asc(a.p.top, b.p.top) || asc(a.p.left, b.p.left) || str(a.o.createdAt, b.o.createdAt) || str(a.o.id, b.o.id);

/** Page, then the higher upper edge first, then the left, then the time made, then the id. Time is its start, then the time made. */
export function compareReading(a: Ordered, b: Ordered): number {
  return comparePlaced({ o: a, p: readingPlace(a.anchor, a.body) }, { o: b, p: readingPlace(b.anchor, b.body) });
}

/**
 * `list` in reading order (compareReading), a new array, each one's place read once: a pen stroke's place scans all its points, and a sort that
 * read it at every comparison scanned them some fifteen times over at 20,000 annotations.
 */
export function sortReading<T extends Ordered>(list: readonly T[]): T[] {
  return list.map((o) => ({ o, p: readingPlace(o.anchor, o.body) })).sort(comparePlaced).map((k) => k.o);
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
    const sorted = sortReading(byPage.get(page)!);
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
