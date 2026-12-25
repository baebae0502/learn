import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, Quad, SourceAnchor } from '@learn/domain';
import { NO_FILTER, paneLines } from './notesPaneRows';

/** The most annotations an item holds (ANNOTATION_LIMITS.perItem). The pane's lines are rebuilt on every change of the store. */
const COUNT = 20_000;
/**
 * Budget for `paneLines` over 20,000 annotations, in ms; the test fails above twice this (the median of five runs). Measured under taskset 0-3 on the 40-core host:
 * with the accumulators copied for every item it took 102 ms (one colour) and 79 ms (eight); pushing into them, 40-55 ms in both. The budget is 100 ms.
 */
const BUDGET_MS = 100;

const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];

/**
 * A mix of a page's highlights, notes and pen strokes over 200 pages; `colors` is how many colours the strokes and marks take. `inkPoints`: the
 * points of each stroke (2 by default; 200 is a real stroke, and 5,000 of them are the item's million points, the ink cap).
 */
function fixture(colors: number, inkPoints = 2): AnnotationRecord[] {
  const out: AnnotationRecord[] = [];
  for (let i = 0; i < COUNT; i += 1) {
    const page = i % 200;
    const top = 100 + ((i * 37) % 600);
    const type = i % 4 === 0 ? 'ink' : i % 4 === 1 ? 'note' : 'highlight';
    const region = type !== 'highlight';
    const anchor = { kind: 'pdf', revisionId: REV, precision: region ? 'region' : 'span', pageIndex: page, quads: [box(60, top - 12, 300, top)], coordinateSpace: 'pdf-user-space', ...(region ? {} : { text: { quote: { exact: `q${i}`, prefix: '', suffix: '' } } }) } as SourceAnchor;
    const stroke = (): number[] => {
      if (inkPoints === 2) return [60, top - 12, 300, top];
      const pts: number[] = [];
      for (let k = 0; k < inkPoints; k += 1) pts.push(60 + (240 * k) / inkPoints, top - 12 + (k % 12));
      return pts;
    };
    const body = type === 'ink' ? { size: 2, points: stroke() } : type === 'note' ? { text: `n${i}` } : { comment: '' };
    out.push({ id: `a${String(i).padStart(6, '0')}`, itemId: 'i', type, color: ((i % colors) + 1) as 1, anchorId: '', anchor, body, version: 1, createdAt: `2026-12-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, updatedAt: '', originMessageId: null, image: null } as AnnotationRecord);
  }
  return out;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe('the notes pane\'s lines at 20,000 annotations', () => {
  it.each([[1, 2], [8, 2], [1, 200]])('paneLines with %i colour(s), strokes of %i points, stays within twice its budget (median of five runs)', (colors, inkPoints) => {
    const records = fixture(colors, inkPoints);
    paneLines(records, NO_FILTER); // warm
    const times = Array.from({ length: 5 }, () => {
      const t0 = performance.now();
      paneLines(records, NO_FILTER);
      return performance.now() - t0;
    });
    const m = median(times);
    console.info(`[measure] paneLines, ${COUNT} annotations, ${colors} colour(s), ${inkPoints}-point strokes: median ${m.toFixed(1)} ms (budget ${BUDGET_MS} ms, fails above ${2 * BUDGET_MS} ms)`);
    expect(m).toBeLessThan(2 * BUDGET_MS);
  });
});
