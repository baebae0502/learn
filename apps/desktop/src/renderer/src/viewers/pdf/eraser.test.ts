import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, Quad } from '@learn/domain';
import { inkCurve } from '../inkSmooth';
import { eraseHits } from './eraser';

const base = { itemId: 'i', color: 3 as const, anchorId: '', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null };
const box: Quad = [0, 10, 100, 10, 0, 0, 100, 0];
const region = { kind: 'pdf' as const, revisionId: 'r', precision: 'region' as const, pageIndex: 0, quads: [box], coordinateSpace: 'pdf-user-space' as const };
const ink = (id: string, points: number[], size: 1 | 2 | 3 = 1): AnnotationRecord => ({ ...base, id, type: 'ink', anchor: region as never, body: { size, points } });
const highlight = (id: string): AnnotationRecord => ({
  ...base, id, type: 'highlight', body: { comment: '' },
  anchor: { ...region, precision: 'span', text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start: 0, end: 1 } } } as never,
});
const note = (id: string): AnnotationRecord => ({ ...base, id, type: 'note', anchor: region as never, body: { text: 'n' } });

describe('eraseHits: the strokes a drag of the eraser passes (spec 6.4, N10)', () => {
  const line = ink('s', [0, 50, 100, 50]);

  it('a point on a stroke takes it, and a press alone is a path of one point', () => {
    expect(eraseHits([line], [40, 50], 2)).toEqual(['s']);
  });

  it('a point within the tolerance takes it, a point beyond does not', () => {
    // The reach is the tolerance and half the stroke's width (1 pt: 0.5): the ring that touches the ink takes it.
    expect(eraseHits([line], [40, 52.4], 2)).toEqual(['s']);
    expect(eraseHits([line], [40, 52.6], 2)).toEqual([]);
  });

  it('the reach is the tolerance plus half the stroke\'s width: a ring that touches a thick stroke\'s edge takes it', () => {
    const thick = ink('t', [0, 50, 100, 50], 3); // 4 pt: 2 pt either side of the line
    expect(eraseHits([thick], [40, 52.9], 1)).toEqual(['t']); // 1 + 2 = 3
    expect(eraseHits([thick], [40, 53.1], 1)).toEqual([]);
    expect(eraseHits([thick], [40, 47.1], 1)).toEqual(['t']);
  });

  it('a drag that jumps over a stroke between two samples still takes it', () => {
    expect(eraseHits([line], [40, 40, 40, 60], 2)).toEqual(['s']);
  });

  it('a drag takes every stroke it passes, once each, in the order of the records', () => {
    const a = ink('a', [10, 0, 10, 10]);
    const b = ink('b', [50, 0, 50, 10]);
    expect(eraseHits([a, b], [0, 5, 60, 5], 1)).toEqual(['a', 'b']);
    expect(eraseHits([a, b], [0, 5, 60, 5, 0, 5, 60, 5], 1)).toEqual(['a', 'b']);
  });

  it('takes pen strokes only: a highlight, an underline or a note under the path stays', () => {
    expect(eraseHits([highlight('h'), note('n'), line], [40, 5, 40, 50], 2)).toEqual(['s']);
    expect(eraseHits([highlight('h'), note('n')], [40, 5], 2)).toEqual([]);
  });

  it('a stroke that is a dot is taken by a press on it', () => {
    expect(eraseHits([ink('d', [30, 30, 30, 30])], [31, 30], 2)).toEqual(['d']);
  });

  it('an empty path takes nothing', () => {
    expect(eraseHits([line], [], 2)).toEqual([]);
  });
});

describe('eraseHits against the drawn curve (Task 21G)', () => {
  it('every point of the curve between the vertices is within the eraser\'s reach; the chord\'s middle, which the ink does not touch, is not', () => {
    // Sparse vertices, as a fast stroke saves them: the drawn curve bulges away from the chords between them.
    const points = [0, 0, 60, 80, 120, 0, 180, 80];
    const stroke = ink('z', points, 1);
    const curve = inkCurve(points, 40);
    for (let i = 0; i < curve.length; i += 2) expect(eraseHits([stroke], [curve[i]!, curve[i + 1]!], 1), `the curve at ${curve[i]!.toFixed(1)}, ${curve[i + 1]!.toFixed(1)}`).toEqual(['z']);
    // The curve leaves the chord 0,0 -> 60,80 by several points near its middle: a point on that chord is not on the ink.
    const away = Math.max(...Array.from({ length: curve.length / 2 }, (_, i) => Math.abs((curve[2 * i]! - 0) * 80 - (curve[2 * i + 1]! - 0) * 60) / 100));
    expect(away, 'the curve bulges off the chords').toBeGreaterThan(2);
  });
});
