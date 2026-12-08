import { z } from 'zod';

/** Coordinate rules are part of schema v1 — see docs/decisions/0002-anchor-coordinates.md. */
export const ANCHOR_SCHEMA_VERSION = 2;

export const anchorPrecision = z.enum(['item', 'span', 'region', 'page']);

export const textQuoteSchema = z.object({ exact: z.string().min(1), prefix: z.string(), suffix: z.string() });
/** UTF-16 offsets into the page text; the W3C target converts them to code points. */
export const textPositionSchema = z.object({ start: z.number().int().min(0), end: z.number().int().min(0) }).refine((p) => p.end > p.start, {
  message: 'end must be after start',
});
export const anchorTextSchema = z.object({ quote: textQuoteSchema, position: textPositionSchema.optional() });
export type TextQuote = z.infer<typeof textQuoteSchema>;
/** UTF-16 offsets into a PageText.text. */
export interface TextSpan { start: number; end: number }

const quote = textQuoteSchema;
/** Upper-left, upper-right, lower-left, lower-right, in the page's unrotated space. */
export type Quad = [number, number, number, number, number, number, number, number];
const quad = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]);
const unit = z.number().min(0).max(1);

export const pdfAnchor = z
  .object({
    kind: z.literal('pdf'),
    revisionId: z.uuid(),
    precision: z.enum(['span', 'region']),
    pageIndex: z.number().int().min(0),
    quads: z.array(quad).min(1),
    coordinateSpace: z.literal('pdf-user-space'),
    text: anchorTextSchema.optional(),
  })
  .refine((a) => a.precision !== 'span' || a.text !== undefined, { message: 'a span anchor carries its text' });
export type PdfAnchor = z.infer<typeof pdfAnchor>;

/** A whole page of a PDF (citations and session starts): no coordinates, no text, because main never opens the PDF. */
export const pdfPageAnchor = z
  .object({ kind: z.literal('pdf'), revisionId: z.uuid(), precision: z.literal('page'), pageIndex: z.number().int().min(0) })
  .strict();
export type PdfPageAnchor = z.infer<typeof pdfPageAnchor>;

/** A selected span (the passage a question carries): a pdfAnchor with span precision and its text. */
export const pdfSpanAnchor = pdfAnchor.refine(
  (a): a is PdfAnchor & { precision: 'span'; text: NonNullable<PdfAnchor['text']> } => a.precision === 'span' && a.text !== undefined,
  { message: 'a span anchor has span precision and its text' },
);
export type PdfSpanAnchor = z.infer<typeof pdfSpanAnchor>;

/** A dragged rectangle of one page (spec 4.5): a pdfAnchor with region precision, one quad and no text. */
export const pdfRegionAnchor = pdfAnchor.refine(
  (a): a is PdfAnchor & { precision: 'region' } => a.precision === 'region' && a.quads.length === 1 && a.text === undefined,
  { message: 'a region anchor has region precision, one quad and no text' },
);
export type PdfRegionAnchor = z.infer<typeof pdfRegionAnchor>;

export const videoAnchor = z
  .object({
    kind: z.literal('video'),
    revisionId: z.uuid(),
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    frame: z.object({ atMs: z.number().int().min(0), width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
    /** [x, y, w, h] normalized to the decoded frame, letterbox excluded. */
    rect: z.tuple([unit, unit, unit, unit]).optional(),
  })
  .refine((a) => a.endMs >= a.startMs, { message: 'endMs must be >= startMs' })
  .refine((a) => !a.rect || (a.rect[0] + a.rect[2] <= 1 && a.rect[1] + a.rect[3] <= 1), { message: 'rect must stay inside the frame' });

export type VideoAnchor = z.infer<typeof videoAnchor>;

/** A span of a recording: no frame or region, because a recording has no picture. ANCHOR_SCHEMA_VERSION stays 2. */
export const audioAnchor = z
  .object({ kind: z.literal('audio'), revisionId: z.uuid(), startMs: z.number().int().min(0), endMs: z.number().int().min(0) })
  .strict()
  .refine((a) => a.endMs >= a.startMs, { message: 'endMs must be >= startMs' });
export type AudioAnchor = z.infer<typeof audioAnchor>;

export const epubAnchor = z.object({
  kind: z.literal('epub'),
  revisionId: z.uuid(),
  spineHref: z.string().min(1),
  cfi: z.string().startsWith('epubcfi('),
  quote,
});

export const webAnchor = z.object({
  kind: z.literal('web'),
  revisionId: z.uuid(),
  textPosition: z.object({ start: z.number().int().min(0), end: z.number().int().min(0) }),
  quote,
});

export const slideAnchor = z.object({
  kind: z.literal('slides'),
  revisionId: z.uuid(),
  derivedRevisionId: z.uuid(),
  slideIndex: z.number().int().min(0),
  quads: z.array(quad),
});

export const imageAnchor = z
  .object({
    kind: z.literal('image'),
    revisionId: z.uuid(),
    precision: z.literal('region'),
    /** [x, y, w, h] in 0-1 of the unrotated image (as Chromium draws it with the EXIF orientation applied), origin upper left, y down. */
    rect: z.tuple([unit, unit, unit, unit]),
  })
  .refine((a) => a.rect[2] > 0 && a.rect[3] > 0, { message: 'rect has an area' })
  .refine((a) => a.rect[0] + a.rect[2] <= 1 + 1e-9 && a.rect[1] + a.rect[3] <= 1 + 1e-9, { message: 'rect must stay inside the image' });

export const sourceAnchor = z.union([pdfAnchor, pdfPageAnchor, videoAnchor, audioAnchor, epubAnchor, webAnchor, slideAnchor, imageAnchor]);
export type SourceAnchor = z.infer<typeof sourceAnchor>;
