import { compareReading, formatClock, type AnnotationColor, type AnnotationRecord, type FrameStroke } from '@learn/domain';

export type MemoLine =
  | { kind: 'memo'; id: string; atMs: number; clock: string; color: AnnotationColor; text: string }
  /** A card: its strokes and the decoded size of its frame, which the thumbnail is laid out from (spec 10.5). */
  | { kind: 'frame'; id: string; atMs: number; clock: string; color: AnnotationColor; text: string; strokes: readonly FrameStroke[]; size: { width: number; height: number } }
  | { kind: 'draft'; atMs: number; clock: string };

/** The clock as the rows spell it: the whole list takes the shape of the longest time (a recording of an hour or more is h:mm:ss throughout). */
export const memoClock = (atMs: number, durationMs = 0): string => formatClock(atMs, Math.max(durationMs, atMs));

const isTimed = (r: AnnotationRecord): r is Extract<AnnotationRecord, { type: 'memo' | 'frame' }> => r.type === 'memo' || r.type === 'frame';
const atOf = (r: AnnotationRecord): number => (r.anchor.kind === 'video' || r.anchor.kind === 'audio' ? r.anchor.startMs : 0);

/** The time memos and cards of an item by time, then by the time made (spec 9.4), the saved records in `compareReading`'s order. */
export function timedRecords(records: readonly AnnotationRecord[]): Array<Extract<AnnotationRecord, { type: 'memo' | 'frame' }>> {
  return records.filter(isTimed).sort(compareReading);
}

/**
 * The 시간 메모 pane's lines (spec 9.4): the saved memos and cards by the time they stand on, and the draft at its own place in time — after
 * what stands on the same instant, as the newest. The clock is of the stored time.
 */
export function memoLines(records: readonly AnnotationRecord[], draft: { atMs: number } | null, durationMs = 0): MemoLine[] {
  const lines: MemoLine[] = timedRecords(records).map((r): MemoLine => {
    const line = { id: r.id, atMs: atOf(r), clock: memoClock(atOf(r), durationMs), color: r.color, text: r.body.text };
    if (r.type !== 'frame') return { kind: 'memo', ...line };
    const frame = r.anchor.kind === 'video' ? r.anchor.frame : undefined;
    return { kind: 'frame', ...line, strokes: r.body.strokes, size: { width: frame?.width ?? 16, height: frame?.height ?? 9 } };
  });
  if (!draft) return lines;
  let at = lines.length;
  while (at > 0 && lines[at - 1]!.atMs > draft.atMs) at--;
  lines.splice(at, 0, { kind: 'draft', atMs: draft.atMs, clock: memoClock(draft.atMs, durationMs) });
  return lines;
}

/**
 * What a press on a row does (spec 9.4, 10.3): a memo selects and seeks, leaving the playing; a card pauses and seeks. The card being drawn on moves nothing and is
 * not selected — it stands on its time already, and the press is how its words are written, which the drawing must survive.
 */
export function pressPlan(kind: 'memo' | 'frame', id: string, drawingId: string | null): { select: boolean; pause: boolean; seek: boolean } {
  if (id === drawingId) return { select: false, pause: false, seek: false };
  return { select: true, pause: kind === 'frame', seek: true };
}
