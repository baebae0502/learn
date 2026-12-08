import { describe, expect, it } from 'vitest';
import { INK_SIZES } from '@learn/domain';
import { pageBoxQuad, strokeBody, tickPlan } from './penInput';

/** A 200 × 100 pt page with its origin at the lower left: a point of the page div (CSS px at 1:1) is (x, 100 - y). */
const toPdf = (x: number, y: number): number[] => [x, 100 - y];
const PAGE = [0, 0, 200, 100] as const;

describe('strokeBody: a pen stroke as its body and the box it lies in (spec 6.3)', () => {
  it('a straight line of 300 points is two points', () => {
    const line = Array.from({ length: 300 }, (_, i) => [10 + i * 0.5, 20]).flat();
    const { body } = strokeBody(line, toPdf, 2, PAGE);
    expect(body).toEqual({ size: 2, points: [10, 80, 159.5, 80] });
  });

  it('one point is the same point twice, a dot', () => {
    const { body, quad } = strokeBody([50, 50], toPdf, 3, PAGE);
    expect(body.points).toEqual([50, 50, 50, 50]);
    // The box grown by half the stroke's width (4 pt): 2 pt round it.
    expect(quad).toEqual([48, 52, 52, 52, 48, 48, 52, 48]);
  });

  it('two presses on one spot are a dot as well', () => {
    expect(strokeBody([5, 5, 5, 5], toPdf, 1, PAGE).body.points).toEqual([5, 95, 5, 95]);
  });

  it('keeps a corner and drops what is within 0.2 pt of the line', () => {
    const { body } = strokeBody([0, 0, 50, 0.1, 100, 0, 100, 50], toPdf, 1, PAGE);
    expect(body.points).toEqual([0, 100, 100, 100, 100, 50]);
  });

  it('cuts a stroke to the page: a point outside is put on the edge, in the page\'s own space', () => {
    const { body, quad } = strokeBody([-30, 10, 100, 10, 250, 10], toPdf, 2, PAGE);
    expect(body.points).toEqual([0, 90, 200, 90]);
    expect(quad).toEqual([0, 91, 200, 91, 0, 89, 200, 89]);
    const off = strokeBody([10, -40, 10, 140], toPdf, 2, PAGE).body.points;
    expect(off).toEqual([10, 100, 10, 0]);
  });

  it('rounds to two decimals and never writes -0', () => {
    const { body } = strokeBody([0.123456, 33.33333], (x, y) => [x - 0.123456, y], 1, PAGE);
    expect(body.points).toEqual([0, 33.33, 0, 33.33]);
    expect(Object.is(body.points[0], -0)).toBe(false);
  });

  it('the width of each size is the domain\'s (1, 2 and 4 pt)', () => {
    for (const size of [1, 2, 3] as const) {
      const { quad } = strokeBody([50, 50], toPdf, size, PAGE);
      expect(quad[1] - quad[5]).toBeCloseTo(INK_SIZES.pdfPt[size - 1]!, 6);
    }
  });
});

describe('pageBoxQuad and tickPlan: a long stroke saved while it is drawn (N15)', () => {
  it('the box of a stroke still being drawn is the whole page', () => {
    expect(pageBoxQuad(PAGE)).toEqual([0, 100, 200, 100, 0, 0, 200, 0]);
  });

  it('nothing is saved before 500 ms; the first tick makes the stroke, every later one updates it, and a tick with nothing new saves nothing', () => {
    expect(tickPlan({ created: false, saved: 0, points: 12 })).toBe('create');
    expect(tickPlan({ created: true, saved: 12, points: 20 })).toBe('update');
    expect(tickPlan({ created: true, saved: 20, points: 20 })).toBe('none');
  });

  it('a stroke of no point is not made', () => {
    expect(tickPlan({ created: false, saved: 0, points: 0 })).toBe('none');
  });
});
