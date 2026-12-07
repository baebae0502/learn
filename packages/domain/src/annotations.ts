import { z } from 'zod';
import { pdfPageAnchor, pdfRegionAnchor, pdfSpanAnchor, sourceAnchor, audioAnchor, videoAnchor, type SourceAnchor } from './anchors';
import { imageInputSchema, type ImageInput } from './tutor';

/** The six kinds of note a reader writes: PDF's highlight, underline, point note and pen stroke; a recording's memo; a video's still-frame card. */
export const ANNOTATION_TYPES = ['highlight', 'underline', 'note', 'ink', 'memo', 'frame'] as const;
export type AnnotationType = (typeof ANNOTATION_TYPES)[number];

/** A slot of the eight tag colours (D/tag-colors.ts); the pen sizes are three fixed widths. */
export type AnnotationColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type InkSize = 1 | 2 | 3;
export const annotationColorSchema: z.ZodType<AnnotationColor> = z.literal([1, 2, 3, 4, 5, 6, 7, 8]);
export const inkSizeSchema: z.ZodType<InkSize> = z.literal([1, 2, 3]);

export const ANNOTATION_LIMITS = {
  textChars: 4_000, quoteChars: 12_000, inkPoints: 4_000,
  /** The points of all strokes of one card: 16,000 points of four digits and a comma are 224,000 bytes, inside bodyBytes (P-11). */
  framePoints: 16_000,
  frameStrokes: 200, bodyBytes: 262_144, perItem: 20_000,
  inkPointsPerItem: 1_000_000, opsPerApply: 500, undoDepth: 200, saveDebounceMs: 500, strokeSaveMs: 500, retryMs: 2_000, savingShownAfterMs: 300,
} as const;

/** A pen's width: PDF points, or a share of the frame's height. */
export const INK_SIZES = { pdfPt: [1, 2, 4], frameShare: [0.003, 0.006, 0.012] } as const;

export interface HighlightBody { comment: string }
export interface MemoBody { text: string }
export interface NoteBody { text: string; para?: { index: number; from: number; to: number; head: string } }
export interface InkBody { size: InkSize; points: number[] }
export interface FrameStroke { color: AnnotationColor; size: InkSize; points: number[] }
export interface FrameBody { text: string; strokes: FrameStroke[] }
export interface AnnotationBodies { highlight: HighlightBody; underline: HighlightBody; note: NoteBody; ink: InkBody; memo: MemoBody; frame: FrameBody }

interface RecordBase {
  id: string; itemId: string; color: AnnotationColor; anchorId: string; anchor: SourceAnchor; version: number; createdAt: string; updatedAt: string;
  originMessageId: string | null; image: { width: number; height: number } | null;
}
export type AnnotationRecord = { [T in AnnotationType]: RecordBase & { type: T; body: AnnotationBodies[T] } }[AnnotationType];
export interface CardRecord {
  id: string; itemId: string; kind: 'check'; anchorId: string; anchor: SourceAnchor; question: string; answer: string; version: number;
  createdAt: string; updatedAt: string; originMessageId: string | null;
}

/** Which kinds of item take which type (main checks it against the item). */
export const ITEM_TYPES_OF: Readonly<Record<AnnotationType, readonly ('pdf' | 'video' | 'audio')[]>> = {
  highlight: ['pdf'], underline: ['pdf'], note: ['pdf'], ink: ['pdf'], memo: ['video', 'audio'], frame: ['video'],
};

// --- bodies (spec 3.1): strict, text NFC, every number finite ---
const text = (min: number, max: number) => z.string().transform((s) => s.normalize('NFC')).pipe(z.string().min(min).max(max));
const evenCount = (a: readonly unknown[]) => a.length % 2 === 0;
const EVEN = { message: 'points come in pairs' };
const highlightBody = z.object({ comment: text(0, ANNOTATION_LIMITS.textChars) }).strict();
const memoBody = z.object({ text: text(1, ANNOTATION_LIMITS.textChars) }).strict();
const noteBody = z.object({
  text: text(1, ANNOTATION_LIMITS.textChars),
  para: z.object({ index: z.number().int().min(0).max(399), from: z.number().int().min(0), to: z.number().int(), head: text(1, 16) }).strict()
    .refine((p) => p.to > p.from, { message: 'to must be after from' }).optional(),
}).strict();
const inkBody = z.object({
  size: inkSizeSchema,
  points: z.array(z.number()).min(4).max(2 * ANNOTATION_LIMITS.inkPoints).refine(evenCount, EVEN),
}).strict();
const frameStroke = z.object({
  color: annotationColorSchema,
  size: inkSizeSchema,
  points: z.array(z.number().min(0).max(1)).min(4).max(2 * ANNOTATION_LIMITS.inkPoints).refine(evenCount, EVEN),
}).strict();
const frameBody = z.object({
  text: text(0, ANNOTATION_LIMITS.textChars),
  strokes: z.array(frameStroke).max(ANNOTATION_LIMITS.frameStrokes),
}).strict().refine((b) => b.strokes.reduce((n, s) => n + s.points.length / 2, 0) <= ANNOTATION_LIMITS.framePoints, { message: 'too many points on the card' });

const BODY_SCHEMAS: { [T in AnnotationType]: z.ZodType<AnnotationBodies[T], unknown> } = {
  highlight: highlightBody, underline: highlightBody, note: noteBody, ink: inkBody, memo: memoBody, frame: frameBody,
};

const COORDINATE_LIMIT = 12_000;
/** The anchor each type may have (spec 3.4), bounded at this door because `anchors.locator_json` has no CHECK of its own (R-X4). */
function anchorReason(type: AnnotationType, anchor: SourceAnchor): string | null {
  switch (type) {
    case 'highlight':
    case 'underline': {
      const r = pdfSpanAnchor.safeParse(anchor);
      if (!r.success) return 'a highlight or underline sits on a span of text';
      const q = r.data.text.quote;
      if (r.data.quads.length > COORDINATE_LIMIT) return 'too many quads';
      if (q.exact.length > ANNOTATION_LIMITS.quoteChars || q.prefix.length > ANNOTATION_LIMITS.quoteChars || q.suffix.length > ANNOTATION_LIMITS.quoteChars) return 'the quoted text is too long';
      return null;
    }
    case 'note':
      return pdfRegionAnchor.safeParse(anchor).success || pdfPageAnchor.safeParse(anchor).success ? null : 'a note sits on a point of a page, or on a page';
    case 'ink':
      return pdfRegionAnchor.safeParse(anchor).success ? null : 'a stroke sits on one box of a page';
    case 'memo': {
      const v = videoAnchor.safeParse(anchor);
      if (v.success) return v.data.frame || v.data.rect || v.data.startMs !== v.data.endMs ? 'a memo sits on one instant, without a frame or a region' : null;
      const a = audioAnchor.safeParse(anchor);
      return a.success && a.data.startMs === a.data.endMs ? null : 'a memo sits on one instant of a video or a recording';
    }
    case 'frame': {
      const v = videoAnchor.safeParse(anchor);
      if (!v.success || !v.data.frame || v.data.rect) return 'a card sits on a frame of a video';
      return v.data.startMs === v.data.frame.atMs && v.data.endMs === v.data.frame.atMs ? null : 'a card sits on the instant of its frame';
    }
  }
}

/** Checks the anchor and the body of one type together; the body comes back with its text in NFC. */
export function annotationShape<T extends AnnotationType>(type: T, anchor: SourceAnchor, body: unknown): { ok: true; body: AnnotationBodies[T] } | { ok: false; reason: string } {
  const schema = Object.hasOwn(BODY_SCHEMAS, type) ? BODY_SCHEMAS[type] : undefined;
  if (!schema) return { ok: false, reason: 'unknown type' };
  const why = anchorReason(type, anchor);
  if (why) return { ok: false, reason: why };
  const r = schema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, reason: i ? `${i.path.join('.') || 'body'}: ${i.message}` : 'body' };
  }
  if (JSON.stringify(r.data).length > ANNOTATION_LIMITS.bodyBytes) return { ok: false, reason: 'the body is too large' };
  return { ok: true, body: r.data };
}

// --- operations (spec 3.5) ---
export type AnnotationOp =
  | { op: 'create'; annotation: { id: string; type: AnnotationType; color: AnnotationColor; anchor: SourceAnchor; body: unknown; image?: ImageInput } }
  | { op: 'update'; id: string; expectedVersion: number; color?: AnnotationColor; body?: unknown }
  | { op: 'delete' | 'restore' | 'deleteCard' | 'restoreCard'; id: string; expectedVersion: number };

const version = z.number().int().min(1);
export const annotationOpSchema: z.ZodType<AnnotationOp> = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('create'),
    annotation: z.object({
      id: z.uuid(), type: z.enum(ANNOTATION_TYPES), color: annotationColorSchema, anchor: sourceAnchor, body: z.unknown(), image: imageInputSchema.optional(),
    }).strict().refine((a) => 'body' in a, { message: 'a created annotation has its body' }),
  }).strict(),
  z.object({ op: z.literal('update'), id: z.uuid(), expectedVersion: version, color: annotationColorSchema.optional(), body: z.unknown().optional() }).strict(),
  z.object({ op: z.enum(['delete', 'restore', 'deleteCard', 'restoreCard']), id: z.uuid(), expectedVersion: version }).strict(),
]) as unknown as z.ZodType<AnnotationOp>;

/** The text the body search indexes, or null when there is none (spec 11). */
export function searchTextOf(type: AnnotationType, body: AnnotationBodies[AnnotationType]): string | null {
  const nonEmpty = (s: unknown): string | null => (typeof s === 'string' && s.trim() !== '' ? s : null);
  switch (type) {
    case 'highlight':
    case 'underline':
      return nonEmpty((body as HighlightBody).comment);
    case 'note':
    case 'memo':
    case 'frame':
      return nonEmpty((body as MemoBody).text);
    case 'ink':
      return null;
  }
}

// --- IPC ---
export const annotationsListInput = z.object({ itemId: z.uuid() }).strict();
export const annotationsImageInput = z.object({ annotationId: z.uuid() }).strict();
export const annotationsApplyInput = z.object({
  itemId: z.uuid(), operationId: z.uuid(), ops: z.array(annotationOpSchema).min(1).max(ANNOTATION_LIMITS.opsPerApply),
}).strict();

const recordSchema = z.object({
  id: z.uuid(), itemId: z.uuid(), type: z.enum(ANNOTATION_TYPES), color: annotationColorSchema, anchorId: z.uuid(), anchor: sourceAnchor, body: z.unknown(),
  version, createdAt: z.string().max(40), updatedAt: z.string().max(40), originMessageId: z.string().max(64).nullable(),
  image: z.object({ width: z.number().int().min(1), height: z.number().int().min(1) }).strict().nullable(),
}).strict().refine((r) => annotationShape(r.type, r.anchor, r.body).ok, { message: 'the annotation does not fit its type' });

/** The file "임시 내보내기" writes when saving failed (spec 7.4): a record for a person to read, with no way back in. */
export const unsavedExportSchema = z.object({
  format: z.literal('learn-unsaved-annotations'),
  formatVersion: z.literal(1),
  exportedAt: z.string().min(1).max(40),
  item: z.object({ id: z.uuid(), title: z.string().max(1_000) }).strict(),
  ops: z.array(annotationOpSchema).max(50_000),
  annotations: z.array(recordSchema).max(ANNOTATION_LIMITS.perItem),
}).strict();
export const annotationsExportUnsavedInput = z.object({ itemId: z.uuid(), payload: unsavedExportSchema }).strict();

export interface AnnotationsList { annotations: AnnotationRecord[]; cards: CardRecord[] }
export interface AnnotationsApplied { versions: Array<{ id: string; version: number }> }
export interface AnnotationImage { mime: 'image/jpeg'; data: string; width: number; height: number }
/** After a commit: another window reads again; `origin` is the window that wrote, which ignores it (P-5). */
export interface AnnotationsChanged { itemId: string; reason: 'saved'; ids?: string[]; origin?: number }
