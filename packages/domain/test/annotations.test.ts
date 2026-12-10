import { describe, expect, it } from 'vitest';
import { newId } from '../src/ids';
import { parseSetting } from '../src/settings';
import type { Quad, SourceAnchor } from '../src/anchors';
import {
  ANNOTATION_LIMITS, ANNOTATION_TYPES, DEFAULT_ANNOTATION_COLOR, DEFAULT_INK_SIZE, INK_SIZES, ITEM_TYPES_OF, annotationColorSchema, annotationOpSchema, annotationShape, annotationsApplyInput,
  annotationsExportUnsavedInput, annotationsImageInput, annotationsListInput, inkSizeSchema, searchTextOf, unsavedExportSchema,
  type AnnotationType,
} from '../src/annotations';
import { ANNOTATION_TOOLS } from '../src/commands';

const rev = newId();
const Q: Quad = [10, 20, 50, 20, 10, 10, 50, 10];
const span = (extra: Record<string, unknown> = {}, text: Record<string, unknown> = {}): SourceAnchor =>
  ({ kind: 'pdf', revisionId: rev, precision: 'span', pageIndex: 0, quads: [Q], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'cell', prefix: '', suffix: '', ...text } }, ...extra }) as SourceAnchor;
const region = (quads: Quad[] = [Q]): SourceAnchor => ({ kind: 'pdf', revisionId: rev, precision: 'region', pageIndex: 2, quads, coordinateSpace: 'pdf-user-space' });
const page: SourceAnchor = { kind: 'pdf', revisionId: rev, precision: 'page', pageIndex: 3 };
const time = (ms = 5000, extra: Record<string, unknown> = {}): SourceAnchor => ({ kind: 'video', revisionId: rev, startMs: ms, endMs: ms, ...extra }) as SourceAnchor;
const audio = (a = 5000, b = 5000): SourceAnchor => ({ kind: 'audio', revisionId: rev, startMs: a, endMs: b });
const frameAnchor = (extra: Record<string, unknown> = {}): SourceAnchor => time(5000, { frame: { atMs: 5000, width: 1920, height: 1080 }, ...extra });
const pts = (n: number, v = 1): number[] => Array.from({ length: n }, () => v);
const ok = (t: AnnotationType, a: SourceAnchor, b: unknown) => annotationShape(t, a, b);
const bad = (t: AnnotationType, a: SourceAnchor, b: unknown) => { const r = annotationShape(t, a, b); expect(r.ok, JSON.stringify(r)).toBe(false); return r; };

describe('constants', () => {
  it('names the six types, the limits and the pen sizes', () => {
    expect(ANNOTATION_TYPES).toEqual(['highlight', 'underline', 'note', 'ink', 'memo', 'frame']);
    expect(ANNOTATION_LIMITS).toEqual({ textChars: 4_000, quoteChars: 12_000, inkPoints: 4_000, framePoints: 16_000, frameStrokes: 200, bodyBytes: 262_144, perItem: 20_000,
      inkPointsPerItem: 1_000_000, opsPerApply: 500, undoDepth: 200, saveDebounceMs: 500, strokeSaveMs: 500, retryMs: 2_000, savingShownAfterMs: 300 });
    expect(INK_SIZES).toEqual({ pdfPt: [1, 2, 4], frameShare: [0.003, 0.006, 0.012] });
    expect(ANNOTATION_TOOLS).toEqual(['select', 'highlight', 'underline', 'note', 'pen', 'eraser']);
  });
  it('says which items take which type', () => {
    expect(ITEM_TYPES_OF).toEqual({ highlight: ['pdf'], underline: ['pdf'], note: ['pdf'], ink: ['pdf'], memo: ['video', 'audio'], frame: ['video'] });
  });
  it('colours are 1-8 and pen sizes 1-3; the two settings keys read them', () => {
    for (const c of [1, 8]) expect(annotationColorSchema.safeParse(c).success).toBe(true);
    for (const c of [0, 9, 1.5, '1', null]) expect(annotationColorSchema.safeParse(c).success, String(c)).toBe(false);
    for (const s of [1, 2, 3]) expect(inkSizeSchema.safeParse(s).success).toBe(true);
    for (const s of [0, 4, '2']) expect(inkSizeSchema.safeParse(s).success, String(s)).toBe(false);
    expect([DEFAULT_ANNOTATION_COLOR, DEFAULT_INK_SIZE]).toEqual([1, 2]);
    expect(parseSetting('annotations.color', 5)).toBe(5);
    expect(parseSetting('annotations.inkSize', 3)).toBe(3);
    expect(() => parseSetting('annotations.color', 9)).toThrow();
    expect(() => parseSetting('annotations.inkSize', 0)).toThrow();
  });
});

describe('annotationShape: highlight and underline', () => {
  for (const t of ['highlight', 'underline'] as const) {
    it(`${t}: a span anchor and a comment of 0-4,000 characters, strict`, () => {
      expect(ok(t, span(), { comment: '' })).toEqual({ ok: true, body: { comment: '' } });
      expect(ok(t, span(), { comment: 'x'.repeat(4000) }).ok).toBe(true);
      bad(t, span(), { comment: 'x'.repeat(4001) });
      bad(t, span(), {});
      bad(t, span(), { comment: 'a', extra: 1 });
      bad(t, span(), { comment: 5 });
      bad(t, span(), null);
    });
    it(`${t}: a comment is stored NFC`, () => {
      const r = ok(t, span(), { comment: '한' });
      expect(r).toEqual({ ok: true, body: { comment: '한' } });
    });
    it(`${t}: refuses an anchor that is not a span, or is on another kind of item`, () => {
      bad(t, region(), { comment: '' });
      bad(t, page, { comment: '' });
      bad(t, time(), { comment: '' });
    });
    it(`${t}: bounds the anchor (R-X4): 12,000 quads, and 12,000 characters of each quote part`, () => {
      expect(ok(t, span({ quads: Array.from({ length: 12_000 }, () => Q) }), { comment: '' }).ok).toBe(true);
      bad(t, span({ quads: Array.from({ length: 12_001 }, () => Q) }), { comment: '' });
      expect(ok(t, span({}, { exact: 'e'.repeat(12_000), prefix: 'p'.repeat(12_000), suffix: 's'.repeat(12_000) }), { comment: '' }).ok).toBe(true);
      bad(t, span({}, { exact: 'e'.repeat(12_001) }), { comment: '' });
      bad(t, span({}, { prefix: 'p'.repeat(12_001) }), { comment: '' });
      bad(t, span({}, { suffix: 's'.repeat(12_001) }), { comment: '' });
      bad(t, span({ quads: [[1, 2, 3, 4, 5, 6, 7, Number.NaN] as unknown as Quad] }), { comment: '' });
    });
  }
});

describe('annotationShape: note', () => {
  it('a region with one quad and no text, a degenerate quad allowed (N11), or a page anchor', () => {
    expect(ok('note', region([[7, 8, 7, 8, 7, 8, 7, 8]]), { text: 'a' })).toEqual({ ok: true, body: { text: 'a' } });
    expect(ok('note', page, { text: 'a' }).ok).toBe(true);
    bad('note', region([Q, Q]), { text: 'a' });
    bad('note', span(), { text: 'a' });
    bad('note', { ...region(), text: { quote: { exact: 'x', prefix: '', suffix: '' } } } as SourceAnchor, { text: 'a' });
    bad('note', time(), { text: 'a' });
  });
  it('text 1-4,000, NFC, strict', () => {
    expect(ok('note', region(), { text: 'x'.repeat(4000) }).ok).toBe(true);
    bad('note', region(), { text: '' });
    bad('note', region(), { text: 'x'.repeat(4001) });
    bad('note', region(), { text: 'a', color: 1 });
    expect(ok('note', region(), { text: '한' })).toEqual({ ok: true, body: { text: '한' } });
  });
  it('para.head counts code points after NFC: 16 astral characters pass, 17 fail, an NFD head equals its NFC text', () => {
    const h = (head: string) => ok('note', page, { text: 'a', para: { index: 0, from: 0, to: 5, head } });
    expect(h('\u{1F600}'.repeat(16)).ok).toBe(true);
    expect(h('\u{1F600}'.repeat(17)).ok).toBe(false);
    expect(h('\u1112\u1161\u11ab'.repeat(16))).toEqual({ ok: true, body: { text: 'a', para: { index: 0, from: 0, to: 5, head: '\ud55c'.repeat(16) } } });
    expect(h('\u1112\u1161\u11ab'.repeat(17)).ok).toBe(false);
    expect(h('').ok).toBe(false);
  });
  it('para (M9b): index 0-399, from >= 0, to > from, head 1-16', () => {
    const p = (o: Record<string, unknown>) => ({ text: 'a', para: { index: 0, from: 0, to: 5, head: 'Intro', ...o } });
    expect(ok('note', page, p({})).ok).toBe(true);
    expect(ok('note', page, p({ index: 399, head: 'h'.repeat(16) })).ok).toBe(true);
    for (const o of [{ index: 400 }, { index: -1 }, { from: -1 }, { to: 0 }, { from: 3, to: 3 }, { head: '' }, { head: 'h'.repeat(17) }, { extra: 1 }, { index: 1.5 }]) bad('note', page, p(o));
  });
});

describe('annotationShape: ink', () => {
  it('a region with one quad; size 1-3; 4-8,000 even finite numbers', () => {
    expect(ok('ink', region(), { size: 2, points: [1, 2, 3, 4] }).ok).toBe(true);
    expect(ok('ink', region(), { size: 1, points: pts(8000) }).ok).toBe(true);
    bad('ink', region(), { size: 2, points: pts(8001) });
    bad('ink', region(), { size: 2, points: [1, 2] });
    bad('ink', region(), { size: 2, points: [1, 2, 3, 4, 5] });
    bad('ink', region(), { size: 2, points: [1, 2, 3, Number.NaN] });
    bad('ink', region(), { size: 2, points: [1, 2, 3, Number.POSITIVE_INFINITY] });
    bad('ink', region(), { size: 4, points: [1, 2, 3, 4] });
    bad('ink', region(), { points: [1, 2, 3, 4] });
    bad('ink', region(), { size: 2, points: [1, 2, 3, 4], x: 1 });
    bad('ink', region([Q, Q]), { size: 2, points: [1, 2, 3, 4] });
    bad('ink', span(), { size: 2, points: [1, 2, 3, 4] });
    bad('ink', page, { size: 2, points: [1, 2, 3, 4] });
  });
  it('the whole body fits 262,144 bytes', () => {
    // 8,000 numbers of 20 characters each is 160,000 and still fits; 8,000 numbers at the limit of the string form cannot be made larger than that by the point count alone
    expect(ok('ink', region(), { size: 3, points: pts(8000, -123456.78) }).ok).toBe(true);
  });
});

describe('annotationShape: memo', () => {
  it('a video or audio anchor at one instant, no frame and no rect; text 1-4,000', () => {
    expect(ok('memo', time(), { text: 'a' })).toEqual({ ok: true, body: { text: 'a' } });
    expect(ok('memo', audio(), { text: 'a' }).ok).toBe(true);
    bad('memo', time(), { text: '' });
    bad('memo', time(), { text: 'x'.repeat(4001) });
    bad('memo', time(5000, { frame: { atMs: 5000, width: 10, height: 10 } }), { text: 'a' });
    bad('memo', time(5000, { rect: [0, 0, 0.5, 0.5] }), { text: 'a' });
    bad('memo', { ...time(), endMs: 5001 } as SourceAnchor, { text: 'a' });
    bad('memo', audio(1, 2), { text: 'a' });
    bad('memo', region(), { text: 'a' });
    bad('memo', time(), { text: 'a', size: 1 });
  });
});

describe('annotationShape: frame', () => {
  const stroke = (o: Record<string, unknown> = {}) => ({ color: 3, size: 2, points: [0, 0, 0.5, 0.5], ...o });
  it('a video anchor with a frame at the instant, no rect; text 0-4,000; strokes in 0-1', () => {
    expect(ok('frame', frameAnchor(), { text: '', strokes: [] }).ok).toBe(true);
    expect(ok('frame', frameAnchor(), { text: 'x'.repeat(4000), strokes: [stroke(), stroke({ points: [0, 1, 1, 0] })] }).ok).toBe(true);
    bad('frame', frameAnchor(), { text: 'x'.repeat(4001), strokes: [] });
    bad('frame', time(), { text: '', strokes: [] });
    bad('frame', frameAnchor({ rect: [0, 0, 1, 1] }), { text: '', strokes: [] });
    bad('frame', frameAnchor({ frame: { atMs: 4000, width: 10, height: 10 } }), { text: '', strokes: [] });
    bad('frame', { ...frameAnchor(), endMs: 5001 } as SourceAnchor, { text: '', strokes: [] });
    bad('frame', audio(), { text: '', strokes: [] });
    bad('frame', frameAnchor(), { strokes: [] });
    bad('frame', frameAnchor(), { text: '' });
  });
  it('strokes: colour 1-8, size 1-3, points 0-1, even, 4-8,000 each, 200 strokes, 16,000 points in all (P-11)', () => {
    for (const s of [stroke({ points: [0, 0, 1.0001, 0] }), stroke({ points: [-0.1, 0, 0, 0] }), stroke({ points: [0, 0, 0.5] }), stroke({ points: [0, 0] }),
      stroke({ points: pts(8002, 0.5) }), stroke({ color: 9 }), stroke({ size: 0 }), stroke({ x: 1 }), stroke({ points: [0, 0, 0, Number.NaN] })]) bad('frame', frameAnchor(), { text: '', strokes: [s] });
    expect(ok('frame', frameAnchor(), { text: '', strokes: [stroke({ points: pts(8000, 0.5) })] }).ok).toBe(true);
    expect(ok('frame', frameAnchor(), { text: '', strokes: Array.from({ length: 200 }, () => stroke()) }).ok).toBe(true);
    bad('frame', frameAnchor(), { text: '', strokes: Array.from({ length: 201 }, () => stroke()) });
    const full = Array.from({ length: 4 }, () => stroke({ points: pts(8000, 0.1234) })); // 16,000 points
    expect(ok('frame', frameAnchor(), { text: '', strokes: full }).ok).toBe(true);
    bad('frame', frameAnchor(), { text: '', strokes: [...full, stroke()] }); // 16,002 points
  });
  it('a body of 16,000 four-digit points stays under the stored limit', () => {
    const full = Array.from({ length: 4 }, () => stroke({ points: pts(8000, 0.1234) }));
    expect(JSON.stringify({ text: 'x'.repeat(4000), strokes: full }).length).toBeLessThanOrEqual(ANNOTATION_LIMITS.bodyBytes);
  });
});

describe('annotationShape: byte limit and unknown types', () => {
  it('refuses a body over 262,144 bytes even when each part is in range', () => {
    // 200 strokes each with a long enough point list stays within the points sum, so the bytes are checked on their own
    const s = { color: 1, size: 1, points: pts(160, 0.123456789012345) };
    const r = annotationShape('frame', frameAnchor(), { text: 'x'.repeat(4000), strokes: Array.from({ length: 200 }, () => s) });
    expect(r.ok).toBe(false);
  });
  it('refuses a type that does not exist', () => {
    expect(annotationShape('stroke' as AnnotationType, region(), {}).ok).toBe(false);
  });
});

describe('searchTextOf', () => {
  it('gives the text each of the six types is searched by', () => {
    expect(searchTextOf('highlight', { comment: 'why' })).toBe('why');
    expect(searchTextOf('highlight', { comment: '  ' })).toBeNull();
    expect(searchTextOf('underline', { comment: 'u' })).toBe('u');
    expect(searchTextOf('underline', { comment: '' })).toBeNull();
    expect(searchTextOf('note', { text: 'n' })).toBe('n');
    expect(searchTextOf('memo', { text: 'm' })).toBe('m');
    expect(searchTextOf('frame', { text: 'f', strokes: [] })).toBe('f');
    expect(searchTextOf('frame', { text: '', strokes: [] })).toBeNull();
    expect(searchTextOf('ink', { size: 1, points: [0, 0, 1, 1] })).toBeNull();
  });
});

describe('annotationOpSchema', () => {
  const id = newId();
  const create = { op: 'create', annotation: { id, type: 'note', color: 2, anchor: region(), body: { text: 'a' } } };
  it('accepts each operation', () => {
    expect(annotationOpSchema.safeParse(create).success).toBe(true);
    expect(annotationOpSchema.safeParse({ op: 'update', id, expectedVersion: 1, color: 3, body: { text: 'b' } }).success).toBe(true);
    expect(annotationOpSchema.safeParse({ op: 'update', id, expectedVersion: 1 }).success).toBe(true);
    for (const op of ['delete', 'restore', 'deleteCard', 'restoreCard']) expect(annotationOpSchema.safeParse({ op, id, expectedVersion: 2 }).success, op).toBe(true);
    const img = { width: 10, height: 10, data: 'AAAA' };
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { id, type: 'frame', color: 1, anchor: frameAnchor(), body: { text: '', strokes: [] }, image: img } }).success).toBe(true);
  });
  it('refuses an unknown field anywhere, a bad id, colour, version or operation', () => {
    expect(annotationOpSchema.safeParse({ ...create, extra: 1 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { ...create.annotation, extra: 1 } }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'update', id, expectedVersion: 1, extra: 1 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'delete', id, expectedVersion: 1, extra: 1 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'delete', id: 'x', expectedVersion: 1 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'delete', id, expectedVersion: 0 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'update', id, expectedVersion: 1, color: 9 }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { ...create.annotation, color: 0 } }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { ...create.annotation, type: 'stroke' } }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { ...create.annotation, image: { width: 2000, height: 1, data: 'A' } } }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'purge', id, expectedVersion: 1 }).success).toBe(false);
  });
  it('a create carries its body (checked later by annotationShape)', () => {
    const { body: _b, ...noBody } = create.annotation;
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: noBody }).success).toBe(false);
    expect(annotationOpSchema.safeParse({ op: 'create', annotation: { ...create.annotation, body: { anything: 1 } } }).success).toBe(true);
  });
});

describe('the IPC inputs', () => {
  const id = newId();
  const op = { op: 'delete', id, expectedVersion: 1 };
  it('list and image', () => {
    expect(annotationsListInput.safeParse({ itemId: id }).success).toBe(true);
    expect(annotationsListInput.safeParse({ itemId: id, x: 1 }).success).toBe(false);
    expect(annotationsListInput.safeParse({ itemId: 'x' }).success).toBe(false);
    expect(annotationsImageInput.safeParse({ annotationId: id }).success).toBe(true);
    expect(annotationsImageInput.safeParse({ annotationId: 'x' }).success).toBe(false);
  });
  it('apply: an operation id and 1-500 operations', () => {
    const ops = (n: number) => Array.from({ length: n }, () => op);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: newId(), ops: ops(1) }).success).toBe(true);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: newId(), ops: ops(500) }).success).toBe(true);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: newId(), ops: ops(501) }).success).toBe(false);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: newId(), ops: [] }).success).toBe(false);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: 'x', ops: ops(1) }).success).toBe(false);
    expect(annotationsApplyInput.safeParse({ itemId: id, operationId: newId(), ops: ops(1), x: 1 }).success).toBe(false);
  });
  it('the unsaved export file (spec 7.4)', () => {
    const payload = { format: 'learn-unsaved-annotations', formatVersion: 1, exportedAt: '2026-11-27T15:12:00.000Z', item: { id, title: '제목' }, ops: [op], annotations: [] };
    expect(unsavedExportSchema.safeParse(payload).success).toBe(true);
    expect(annotationsExportUnsavedInput.safeParse({ itemId: id, payload }).success).toBe(true);
    expect(annotationsExportUnsavedInput.safeParse({ itemId: id, payload: { ...payload, formatVersion: 2 } }).success).toBe(false);
    expect(annotationsExportUnsavedInput.safeParse({ itemId: id, payload: { ...payload, format: 'x' } }).success).toBe(false);
    expect(annotationsExportUnsavedInput.safeParse({ itemId: id, payload: { ...payload, x: 1 } }).success).toBe(false);
    expect(annotationsExportUnsavedInput.safeParse({ itemId: id, payload: { ...payload, ops: [{ op: 'nope' }] } }).success).toBe(false);
    const rec = { id, itemId: id, type: 'memo', color: 1, anchorId: id, anchor: time(), body: { text: 'a' }, version: 1, createdAt: 'a', updatedAt: 'b', originMessageId: null, image: null };
    expect(unsavedExportSchema.safeParse({ ...payload, annotations: [rec] }).success).toBe(true);
    expect(unsavedExportSchema.safeParse({ ...payload, annotations: [{ ...rec, body: { text: '' } }] }).success).toBe(false);
    // A mark that never reached the library has no version yet (0): it is exactly what this file is for.
    expect(unsavedExportSchema.safeParse({ ...payload, annotations: [{ ...rec, version: 0 }] }).success).toBe(true);
    expect(unsavedExportSchema.safeParse({ ...payload, annotations: [{ ...rec, version: -1 }] }).success).toBe(false);
  });
  describe('the unsaved export is bounded like live operations (R-X4)', () => {
    const base = { format: 'learn-unsaved-annotations', formatVersion: 1, exportedAt: '2026-11-27T15:12:00.000Z', item: { id, title: 't' }, annotations: [] };
    const mk = (annotation: Record<string, unknown>) => ({ op: 'create', annotation: { id: newId(), type: 'highlight', color: 1, anchor: span(), body: { comment: 'c' }, ...annotation } });
    it('a realistic file passes: creates of several types, an update, a delete', () => {
      const ops = [mk({}), mk({ type: 'note', anchor: region(), body: { text: 'n' } }), mk({ type: 'ink', anchor: region(), body: { size: 2, points: pts(400) } }),
        { op: 'update', id, expectedVersion: 2, body: { comment: 'x' } }, { op: 'delete', id, expectedVersion: 3 }];
      expect(unsavedExportSchema.safeParse({ ...base, ops }).success).toBe(true);
    });
    it('a create whose body is oversized is refused', () => {
      expect(unsavedExportSchema.safeParse({ ...base, ops: [mk({ body: { comment: 'x'.repeat(4001) } })] }).success).toBe(false);
      expect(unsavedExportSchema.safeParse({ ...base, ops: [mk({ type: 'ink', anchor: region(), body: { size: 1, points: pts(8002) } })] }).success).toBe(false);
    });
    it('a create whose anchor is uncapped is refused', () => {
      expect(unsavedExportSchema.safeParse({ ...base, ops: [mk({ anchor: span({ quads: Array.from({ length: 12_001 }, () => Q) }) })] }).success).toBe(false);
      expect(unsavedExportSchema.safeParse({ ...base, ops: [mk({ anchor: span({}, { prefix: 'p'.repeat(12_001) }) })] }).success).toBe(false);
      expect(unsavedExportSchema.safeParse({ ...base, ops: [mk({ type: 'memo', anchor: region(), body: { text: 'a' } })] }).success).toBe(false);
    });
    it('an update whose body is over the stored limit is refused', () => {
      expect(unsavedExportSchema.safeParse({ ...base, ops: [{ op: 'update', id, expectedVersion: 1, body: { text: 'x'.repeat(262_200) } }] }).success).toBe(false);
    });
    it('a file over 16 MiB in all is refused (spec 16, main\'s own cap), though each part is in range', () => {
      const one = { op: 'update', id, expectedVersion: 1, body: { text: 'x'.repeat(200_000) } };
      const ops = Array.from({ length: 90 }, () => one);
      expect(JSON.stringify(ops).length).toBeGreaterThan(16 * 1024 * 1024);
      expect(unsavedExportSchema.safeParse({ ...base, ops }).success).toBe(false);
      expect(JSON.stringify(ops.slice(0, 80)).length).toBeLessThan(16 * 1024 * 1024 - 1_000);
      expect(unsavedExportSchema.safeParse({ ...base, ops: ops.slice(0, 80) }).success).toBe(true);
    });
  });
});
