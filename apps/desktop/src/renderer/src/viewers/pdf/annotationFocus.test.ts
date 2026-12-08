import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, Quad, SourceAnchor } from '@learn/domain';
import { annotationBounds, edgeTop, stageDelta } from './annotationFocus';

const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];
const span = (page: number, quads: Quad[]): SourceAnchor => ({ kind: 'pdf', revisionId: REV, precision: 'span', pageIndex: page, quads, coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start: 0, end: 1 } } }) as SourceAnchor;
const region = (page: number, q: Quad): SourceAnchor => ({ kind: 'pdf', revisionId: REV, precision: 'region', pageIndex: page, quads: [q], coordinateSpace: 'pdf-user-space' }) as SourceAnchor;
const rec = (type: string, anchor: SourceAnchor, body: unknown): AnnotationRecord => ({ id: 'x', type, anchor, body }) as unknown as AnnotationRecord;

describe('annotationBounds', () => {
  it('a highlight or an underline is the box round all its quads, on its page', () => {
    expect(annotationBounds(rec('highlight', span(3, [box(10, 100, 50, 110), box(10, 80, 30, 90)]), { comment: '' }))).toEqual({ pageIndex: 3, x0: 10, y0: 80, x1: 50, y1: 110 });
  });
  it('a note is its point', () => {
    expect(annotationBounds(rec('note', region(0, box(100, 200, 120, 220)), { text: 'a' }))).toEqual({ pageIndex: 0, x0: 100, y0: 200, x1: 120, y1: 220 });
  });
  it('a pen stroke is the box of its points, not of its anchor (a long stroke is anchored on its whole page)', () => {
    expect(annotationBounds(rec('ink', region(1, box(0, 0, 600, 800)), { size: 2, points: [120, 300, 200.5, 410, 150, 350] }))).toEqual({ pageIndex: 1, x0: 120, y0: 300, x1: 200.5, y1: 410 });
  });
  it('a page anchor is the whole page top; a time annotation has no place on a page', () => {
    expect(annotationBounds(rec('note', { kind: 'pdf', revisionId: REV, precision: 'page', pageIndex: 2 } as SourceAnchor, { text: 'a' }))).toEqual({ pageIndex: 2, page: true });
    expect(annotationBounds(rec('memo', { kind: 'video', revisionId: REV, startMs: 5, endMs: 5 } as SourceAnchor, { text: 'm' }))).toBeNull();
  });
});

describe('stageDelta', () => {
  it('moves the stage so the top edge stands a third of the way down it', () => {
    expect(stageDelta(1000, { top: 100, height: 600 })).toBe(1000 - (100 + 200));
    expect(stageDelta(300, { top: 100, height: 600 })).toBe(0);
    expect(stageDelta(120, { top: 100, height: 600 })).toBe(-180);
  });
});

describe('edgeTop: the client y the stage is scrolled by (the top edge of what is jumped to)', () => {
  // A 200 x 100 pt page at scale 1 turned by 0 or 90, as pdf.js's viewport reports it; its div is drawn at client y 1000.
  const vp = (rotation: 0 | 90) => ({ width: rotation === 0 ? 200 : 100, height: rotation === 0 ? 100 : 200, convertToViewportPoint: (x: number, y: number): number[] => (rotation === 0 ? [x, 100 - y] : [y, x]) });
  const div = (h: number) => ({ top: 1000, left: 0, width: 200, height: h });
  it('a box is its upper edge through the viewport', () => {
    expect(edgeTop({ pageIndex: 0, x0: 10, y0: 20, x1: 50, y1: 80 }, vp(0), div(100))).toBe(1020);
    expect(edgeTop({ pageIndex: 0, x0: 10, y0: 20, x1: 50, y1: 80 }, vp(90), div(200))).toBe(1000 + 10);
  });
  it('a page anchor is the top of the page, at either rotation (not its bottom-left corner)', () => {
    expect(edgeTop({ pageIndex: 0, page: true }, vp(0), div(100))).toBe(1000);
    expect(edgeTop({ pageIndex: 0, page: true }, vp(90), div(200))).toBe(1000);
  });
});
