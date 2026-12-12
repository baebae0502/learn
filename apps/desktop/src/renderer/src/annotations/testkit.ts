import type { AnnotationRecord, CardRecord, PdfPageAnchor, PdfSpanAnchor, VideoAnchor } from '@learn/domain';

export const ITEM = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
let seq = 0;
/** A valid uuid-shaped id, numbered. */
export const uid = (n: number = (seq += 1)): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function highlight(over: { id?: string; page?: number; color?: AnnotationRecord['color']; comment?: string; version?: number } = {}): AnnotationRecord {
  const anchor = {
    kind: 'pdf', revisionId: REV, precision: 'span', pageIndex: over.page ?? 0, quads: [[0, 10, 5, 10, 0, 0, 5, 0]], coordinateSpace: 'pdf-user-space',
    text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start: 0, end: 1 } },
  } as PdfSpanAnchor;
  return {
    id: over.id ?? uid(), itemId: ITEM, type: 'highlight', color: over.color ?? 1, anchorId: '', anchor, body: { comment: over.comment ?? '' }, version: over.version ?? 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null,
  };
}

/** A still-frame card and the picture its create carries (the picture's bytes are not a JPEG: the store never reads them). */
export function frame(over: { id?: string; atMs?: number; version?: number } = {}): { record: AnnotationRecord; image: { width: number; height: number; data: string } } {
  const at = over.atMs ?? 2000;
  const anchor = { kind: 'video', revisionId: REV, startMs: at, endMs: at, frame: { atMs: at, width: 1920, height: 1080 } } as unknown as VideoAnchor;
  return {
    record: {
      id: over.id ?? uid(), itemId: ITEM, type: 'frame', color: 1, anchorId: '', anchor, body: { text: '', strokes: [] }, version: over.version ?? 0,
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: { width: 1280, height: 720 },
    } as AnnotationRecord,
    image: { width: 1280, height: 720, data: '/9j/picture' },
  };
}

export function memo(over: { id?: string; atMs?: number; text?: string; version?: number } = {}): AnnotationRecord {
  const at = over.atMs ?? 1000;
  const anchor = { kind: 'video', revisionId: REV, startMs: at, endMs: at } as unknown as VideoAnchor;
  return {
    id: over.id ?? uid(), itemId: ITEM, type: 'memo', color: 1, anchorId: '', anchor, body: { text: over.text ?? 'm' }, version: over.version ?? 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null,
  };
}

/** A check question (a card saved from a tutor proposal): on a PDF page (its page anchor), or at a time of a recording when `atMs` is given. */
export function check(over: { id?: string; page?: number; atMs?: number; version?: number; question?: string; answer?: string; createdAt?: string } = {}): CardRecord {
  const anchor = over.atMs !== undefined
    ? ({ kind: 'video', revisionId: REV, startMs: over.atMs, endMs: over.atMs } as unknown as VideoAnchor)
    : ({ kind: 'pdf', revisionId: REV, precision: 'page', pageIndex: over.page ?? 0 } as PdfPageAnchor);
  const at = over.createdAt ?? '2026-12-01T00:00:00.000Z';
  return {
    id: over.id ?? uid(), itemId: ITEM, kind: 'check', anchorId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', anchor, question: over.question ?? '문제', answer: over.answer ?? '정답',
    version: over.version ?? 1, createdAt: at, updatedAt: at, originMessageId: null,
  };
}
