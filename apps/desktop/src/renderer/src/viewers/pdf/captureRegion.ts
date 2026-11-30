import type { PDFDocumentProxy } from 'pdfjs-dist';
import { IMAGE_LIMITS, TUTOR_LIMITS, buildPageText, cleanPageText, pdfRegionAnchor, type ImageInput, type PdfRegionAnchor } from '@learn/domain';
import { base64, jpegUnderLimit } from '../video/captureFrame';
import { clipAttached, pageTextOf, type ItemGeom } from './selectionAnchor';

type Rotation = 0 | 90 | 180 | 270;

/** A rectangle of one page in PDF user space (pt), x0 < x1 and y0 < y1. */
export interface RegionRect {
  pageIndex: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Spec 4.3 ②: the scale that puts the longer side at 1,280 pixels, never above 4; the picture is `round(w·s)` by `round(h·s)`, swapped at a
 * quarter turn, and never under one pixel.
 */
export function regionSize(w: number, h: number, rotation: Rotation): { width: number; height: number; scale: number } {
  const scale = Math.min(4, IMAGE_LIMITS.maxSide / Math.max(w, h));
  const cut = (n: number): number => Math.min(IMAGE_LIMITS.maxSide, Math.max(1, Math.round(n)));
  const [across, down] = [cut(w * scale), cut(h * scale)];
  return rotation % 180 === 0 ? { width: across, height: down, scale } : { width: down, height: across, scale };
}

/** The middle of an item's box in page space: its baseline start, half its length along the text and half its height across it. */
function centreOf(at: NonNullable<ItemGeom['at']>): [number, number] {
  const rad = (at.turn * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(rad)), Math.round(Math.sin(rad))];
  return [at.x + (at.w / 2) * cos - (at.h / 2) * sin, at.y + (at.w / 2) * sin + (at.h / 2) * cos];
}

/**
 * Spec 4.4: the page's items whose box centre lies inside the rectangle, in item order — one set at an angle is left out, and so is a neighbour
 * column's line that only reaches into the rectangle — as the page's text is built, cleaned and cut to 4,000 characters. '' when none.
 */
export function regionText(items: readonly ItemGeom[], strs: readonly string[], rect: RegionRect): string {
  const inside = items.flatMap((item, i) => {
    if (item.at === null) return [];
    const [cx, cy] = centreOf(item.at);
    return cx >= rect.x0 && cx <= rect.x1 && cy >= rect.y0 && cy <= rect.y1 ? [{ str: strs[i] ?? '', hasEOL: item.hasEOL }] : [];
  });
  return clipAttached(cleanPageText(buildPageText(inside).text)).text.slice(0, TUTOR_LIMITS.passageChars);
}

/** The items' own strings, cut back out of the page text built from them (it holds each string and the line end after it). */
export function itemStrings(page: { text: string; starts: readonly number[] }, items: readonly ItemGeom[]): string[] {
  return items.map((item, i) => page.text.slice(page.starts[i]!, (page.starts[i + 1] ?? page.text.length) - (item.hasEOL ? 1 : 0)));
}

/** The part of a canvas the capture uses, so a test can stand one in. */
export interface RegionCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): { fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void } | null;
  toBlob(done: (blob: Blob | null) => void, type: string, quality: number): void;
}

export interface CapturedRegion {
  anchor: PdfRegionAnchor;
  /** The words inside the rectangle; '' for a picture alone. */
  text: string;
  image: ImageInput;
  /** A blob: address of the same JPEG, for the chip and the bubble (the caller revokes it). */
  url: string;
  pageIndex: number;
}

/**
 * Spec 4.3: the rectangle drawn again by pdf.js on a white canvas at the cut scale (never the screen's pixels, so zoom, colours, find marks and
 * the page marks are not in it), as a JPEG — 0.85, once more at 0.70 when over 1 MiB; throws when it is still too large, the drawing fails or
 * the rectangle is not one. `rotation` is the one the page is shown at (the view's turn and the page's own /Rotate); `annotationMode` is the reader's.
 */
export async function captureRegion(o: {
  doc: PDFDocumentProxy;
  revisionId: string;
  rect: RegionRect;
  rotation: Rotation;
  annotationMode: number;
  makeCanvas?: () => RegionCanvas;
}): Promise<CapturedRegion> {
  const { doc, rect, rotation } = o;
  const { x0, y0, x1, y1 } = rect;
  // A rectangle with no area (or not a number) is no region: nothing is drawn.
  if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) throw new Error('the region has no area');
  const anchor = pdfRegionAnchor.parse({ kind: 'pdf', revisionId: o.revisionId, precision: 'region', pageIndex: rect.pageIndex, quads: [[x0, y1, x1, y1, x0, y0, x1, y0]], coordinateSpace: 'pdf-user-space' });
  const { width, height, scale } = regionSize(x1 - x0, y1 - y0, rotation);
  const page = await doc.getPage(rect.pageIndex + 1);
  // The rectangle's top left corner, as the shown page has it, goes to (0, 0): the offsets are what the unshifted viewport puts there.
  const base = page.getViewport({ scale, rotation });
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => base.convertToViewportPoint(x!, y!));
  const viewport = page.getViewport({ scale, rotation, offsetX: -Math.min(...corners.map((c) => c[0]!)), offsetY: -Math.min(...corners.map((c) => c[1]!)) });
  const canvas = (o.makeCanvas ?? (() => document.createElement('canvas') as RegionCanvas))();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no 2d canvas');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport, annotationMode: o.annotationMode }).promise;
  const blob = await jpegUnderLimit(canvas);
  const data = base64(new Uint8Array(await blob.arrayBuffer()));
  const loaded = await pageTextOf(doc, rect.pageIndex);
  return { anchor, text: regionText(loaded.items, itemStrings(loaded.page, loaded.items), rect), image: { width, height, data }, url: URL.createObjectURL(blob), pageIndex: rect.pageIndex };
}
