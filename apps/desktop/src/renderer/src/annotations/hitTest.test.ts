import { describe, expect, it } from 'vitest';
import { pointQuad, type AnnotationRecord, type Quad } from '@learn/domain';
import { hitAnnotation, pointInQuad } from './hitTest';

const base = { itemId: 'i', color: 1 as const, anchorId: '', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null };
const anchor = (precision: 'span' | 'region', quads: Quad[]) => ({ kind: 'pdf' as const, revisionId: 'r', precision, pageIndex: 0, quads, coordinateSpace: 'pdf-user-space' as const, ...(precision === 'span' ? { text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start: 0, end: 1 } } } : {}) });
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];
const highlight = (id: string, q: Quad, type: 'highlight' | 'underline' = 'highlight'): AnnotationRecord => ({ ...base, id, type, anchor: anchor('span', [q]) as never, body: { comment: '' } });
const note = (id: string, x: number, y: number): AnnotationRecord => ({ ...base, id, type: 'note', anchor: anchor('region', [pointQuad(x, y)]) as never, body: { text: 'n' } });
const ink = (id: string, points: number[], size: 1 | 2 | 3 = 2): AnnotationRecord => ({ ...base, id, type: 'ink', anchor: anchor('region', [box(0, 0, 100, 100)]) as never, body: { size, points } });
const never = () => false;

describe('hitAnnotation: the order of a click (spec 4.3): a mark, then a pen stroke, then an underline or a highlight', () => {
  it('a point in a highlight and an underline hits the underline, which is drawn above', () => {
    const records = [highlight('h', box(10, 10, 110, 30)), highlight('u', box(10, 10, 110, 30), 'underline')];
    expect(hitAnnotation(records, { x: 50, y: 20 }, 4, never)).toBe('u');
  });

  it('a stroke over a highlight wins; a mark over a stroke wins', () => {
    const records = [highlight('h', box(0, 0, 100, 100)), ink('s', [10, 50, 90, 50]), note('n', 50, 50)];
    expect(hitAnnotation(records, { x: 50, y: 50 }, 4, never)).toBe('s');
    expect(hitAnnotation(records, { x: 50, y: 50 }, 4, (id) => id === 'n')).toBe('n');
  });

  it('only what the mark callback says is a mark: a degenerate note quad is hit through its screen box, never by the quad', () => {
    const records = [note('n', 50, 50)];
    expect(hitAnnotation(records, { x: 50, y: 50 }, 4, never)).toBeNull();
    expect(hitAnnotation(records, { x: 50, y: 50 }, 4, (id) => id === 'n')).toBe('n');
  });

  it('a stroke is hit within the larger of half its width and the tolerance', () => {
    const records = [ink('s', [10, 50, 90, 50], 3)]; // width 4 pt: half is 2
    expect(hitAnnotation(records, { x: 50, y: 54 }, 4, never)).toBe('s');
    expect(hitAnnotation(records, { x: 50, y: 54.5 }, 4, never)).toBeNull();
    expect(hitAnnotation(records, { x: 50, y: 52.5 }, 1, never)).toBeNull(); // tolerance 1 < half width 2: 2.5 is out
    expect(hitAnnotation(records, { x: 50, y: 51.5 }, 1, never)).toBe('s');
  });

  it('of two annotations of one kind the later in the list (the one drawn on top) is hit', () => {
    const records = [highlight('a', box(0, 0, 100, 100)), highlight('b', box(0, 0, 100, 100))];
    expect(hitAnnotation(records, { x: 5, y: 5 }, 4, never)).toBe('b');
  });

  it('a point outside everything hits nothing; a memo or a frame (not a page annotation) is never hit', () => {
    const records: AnnotationRecord[] = [highlight('a', box(0, 0, 10, 10)), { ...base, id: 'm', type: 'memo', anchor: { kind: 'video', revisionId: 'r', startMs: 0, endMs: 0 } as never, body: { text: 't' } }];
    expect(hitAnnotation(records, { x: 50, y: 50 }, 4, never)).toBeNull();
    expect(hitAnnotation(records, { x: 5, y: 5 }, 4, (id) => id === 'm')).toBe('a');
  });

  it('a highlight is hit on any of its quads; a quad of no area is not hit', () => {
    const two = highlight('h', box(0, 0, 10, 10));
    (two.anchor as { quads: Quad[] }).quads.push(box(50, 0, 60, 10));
    expect(hitAnnotation([two], { x: 55, y: 5 }, 4, never)).toBe('h');
    expect(hitAnnotation([two], { x: 30, y: 5 }, 4, never)).toBeNull();
    expect(pointInQuad(box(5, 5, 5, 5), 5, 5)).toBe(false);
  });
});
