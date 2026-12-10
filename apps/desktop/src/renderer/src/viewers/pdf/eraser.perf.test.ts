import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, Quad } from '@learn/domain';
import { hitAnnotation } from '../../annotations/hitTest';
import { eraseHits } from './eraser';

// M9a Task 21I (review I2): what one pointermove of the eraser, or one press that picks an ink, costs on a page of 200 strokes of 300 points: at most 4 ms.
const box: Quad = [0, 10, 100, 10, 0, 0, 100, 0];
const region = { kind: 'pdf' as const, revisionId: 'r', precision: 'region' as const, pageIndex: 0, quads: [box], coordinateSpace: 'pdf-user-space' as const };
const strokes: AnnotationRecord[] = Array.from({ length: 200 }, (_, s) => ({
  itemId: 'i', color: 3 as const, anchorId: '', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null,
  id: `s${s}`, type: 'ink' as const, anchor: region as never,
  body: { size: 2 as const, points: Array.from({ length: 600 }, (_, k) => (k % 2 === 0 ? 20 + ((k / 2) * 1.5) % 500 : 30 + (s % 40) * 15 + ((k / 2) % 2) * 8)) },
}));

describe('the cost of a pointermove of the eraser and of a press over 200 strokes of 300 points', () => {
  it('is at most 4 ms (the median of 50 moves, the strokes\' curves made once before: a drag asks for them at each sample)', () => {
    eraseHits(strokes, [300, 400], 4); // the first sample makes the curves (once per stroke, while the stroke stands)
    const times: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t = performance.now();
      eraseHits(strokes, [100 + i * 7, 300 + (i % 9) * 30], 4);
      hitAnnotation(strokes, { x: 100 + i * 7, y: 300 + (i % 9) * 30 }, 4, () => false);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const median = times[25]!;
    console.log(`[perf] eraser + press per pointermove over 200 x 300 points: median ${median.toFixed(2)} ms, max ${times[49]!.toFixed(2)} ms`);
    expect(median).toBeLessThanOrEqual(4);
  });
});
