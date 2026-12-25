import { describe, expect, it } from 'vitest';
import { distanceToPolyline, frameBox, fromFrameShare, inkQuad, pointQuad, quadsBounds, roundPoints, simplifyPoints, toFrameShare } from '../src/annotation-geometry';
import type { Quad } from '../src/anchors';

const xy = (p: readonly number[]): Array<[number, number]> => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i]!, p[2 * i + 1]!]);
/** The farthest any original point is from the simplified polyline. */
const worst = (orig: readonly number[], simple: readonly number[]) => Math.max(...xy(orig).map(([x, y]) => distanceToPolyline(x, y, simple)));

describe('simplifyPoints (Ramer-Douglas-Peucker)', () => {
  it('a straight line of 100 points becomes its two ends', () => {
    const line = Array.from({ length: 100 }, (_, i) => [i, 2 * i]).flat();
    expect(simplifyPoints(line, 0.2)).toEqual([0, 0, 99, 198]);
  });
  it('a circle stays within the tolerance of its drawn points and loses points', () => {
    const circle = Array.from({ length: 360 }, (_, i) => [100 + 50 * Math.cos((i * Math.PI) / 180), 100 + 50 * Math.sin((i * Math.PI) / 180)]).flat();
    const out = simplifyPoints(circle, 0.2);
    expect(out.length).toBeLessThan(circle.length / 2);
    expect(out.length).toBeGreaterThan(20);
    expect(worst(circle, out)).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(out.slice(0, 2)).toEqual(circle.slice(0, 2));
    expect(out.slice(-2)).toEqual(circle.slice(-2));
  });
  it('one point becomes the same point twice; none stays none; two stay two', () => {
    expect(simplifyPoints([3, 4], 0.2)).toEqual([3, 4, 3, 4]);
    expect(simplifyPoints([], 0.2)).toEqual([]);
    expect(simplifyPoints([1, 2, 5, 6], 0.2)).toEqual([1, 2, 5, 6]);
  });
  it('keeps a corner, and a repeated point does not break it', () => {
    expect(simplifyPoints([0, 0, 5, 0, 10, 0, 10, 5, 10, 10], 0.2)).toEqual([0, 0, 10, 0, 10, 10]);
    expect(simplifyPoints([1, 1, 1, 1, 1, 1], 0.2)).toEqual([1, 1, 1, 1]);
  });
  it('4,000 points of a wobbly line simplify without a deep recursion, and stay within the tolerance', () => {
    const wobble = Array.from({ length: 4000 }, (_, i) => [i * 0.1, Math.sin(i / 20) * 30]).flat();
    const out = simplifyPoints(wobble, 0.2);
    expect(out.length).toBeLessThan(wobble.length);
    expect(worst(wobble, out)).toBeLessThanOrEqual(0.2 + 1e-9);
    const straight = Array.from({ length: 4000 }, (_, i) => [i, 0]).flat();
    expect(simplifyPoints(straight, 0.2)).toEqual([0, 0, 3999, 0]);
  });
  it('does not change its input', () => {
    const p = [0, 0, 1, 0.01, 2, 0];
    const copy = [...p];
    simplifyPoints(p, 0.2);
    expect(p).toEqual(copy);
  });
});

describe('roundPoints', () => {
  it('rounds to two or four digits', () => {
    expect(roundPoints([1.23456, 2.006, -0.004], 2)).toEqual([1.23, 2.01, 0]);
    expect(roundPoints([0.123456, 0.99999, 1], 4)).toEqual([0.1235, 1, 1]);
  });
});

describe('pointQuad and inkQuad', () => {
  it('a point is a quad of four equal corners (N11)', () => {
    expect(pointQuad(7, 8)).toEqual([7, 8, 7, 8, 7, 8, 7, 8]);
  });
  it('the box of the points grown by half the pen width: upper left, upper right, lower left, lower right', () => {
    expect(inkQuad([10, 20, 30, 40], 4, [0, 0, 100, 100])).toEqual<Quad>([8, 42, 32, 42, 8, 18, 32, 18]);
  });
  it('is cut to the page box', () => {
    expect(inkQuad([1, 2, 99, 98], 10, [0, 0, 100, 100])).toEqual<Quad>([0, 100, 100, 100, 0, 0, 100, 0]);
    expect(inkQuad([-5, -5, 3, 3], 2, [0, 0, 100, 100])).toEqual<Quad>([0, 4, 4, 4, 0, 0, 4, 0]);
  });
  it('a page box that does not start at the origin', () => {
    expect(inkQuad([60, 60], 2, [50, 50, 150, 150])).toEqual<Quad>([59, 61, 61, 61, 59, 59, 61, 59]);
  });
});

describe('distanceToPolyline and quadsBounds', () => {
  it('measures to the nearest segment, to its end past the end, and to a lone point', () => {
    expect(distanceToPolyline(5, 3, [0, 0, 10, 0])).toBe(3);
    expect(distanceToPolyline(13, 4, [0, 0, 10, 0])).toBe(5);
    expect(distanceToPolyline(5, 5, [0, 0, 10, 0, 10, 10])).toBe(5);
    expect(distanceToPolyline(3, 4, [0, 0])).toBe(5);
    expect(distanceToPolyline(1, 1, [])).toBe(Infinity);
    expect(distanceToPolyline(1, 1, [2, 2, 2, 2])).toBeCloseTo(Math.SQRT2);
  });
  it('the bounds of every corner of every quad', () => {
    expect(quadsBounds([[1, 9, 4, 9, 1, 5, 4, 5], [10, 3, 12, 3, 10, -2, 12, -2]])).toEqual({ x0: 1, y0: -2, x1: 12, y1: 9 });
  });
});

describe('frameBox (the same cases as the picture of object-fit: contain)', () => {
  const near = (a: ReturnType<typeof frameBox>, b: { left: number; top: number; width: number; height: number }) => {
    expect(a).not.toBeNull();
    for (const k of ['left', 'top', 'width', 'height'] as const) expect(a![k]).toBeCloseTo(b[k], 3);
  };
  it('a 16:9 video in a 4:3 stage is letterboxed', () => {
    near(frameBox({ width: 1000, height: 750 }, { width: 1920, height: 1080 }), { left: 0, top: 93.75, width: 1000, height: 562.5 });
  });
  it('a 16:9 video in a 21:9 stage is pillarboxed', () => {
    near(frameBox({ width: 2100, height: 900 }, { width: 1920, height: 1080 }), { left: 250, top: 0, width: 1600, height: 900 });
  });
  it('a 16:9 video in a square stage', () => {
    near(frameBox({ width: 800, height: 800 }, { width: 1920, height: 1080 }), { left: 0, top: 175, width: 800, height: 450 });
  });
  it('fills a stage of its own shape, scaling a small picture up', () => {
    near(frameBox({ width: 1600, height: 900 }, { width: 160, height: 90 }), { left: 0, top: 0, width: 1600, height: 900 });
  });
  it('is nothing while either has no size', () => {
    expect(frameBox({ width: 1000, height: 800 }, { width: 0, height: 0 })).toBeNull();
    expect(frameBox({ width: 0, height: 0 }, { width: 1920, height: 1080 })).toBeNull();
  });
});

describe('toFrameShare and fromFrameShare', () => {
  const box = { left: 100, top: 50, width: 800, height: 450 };
  it('the box corners are 0 and 1, and the middle is a half', () => {
    expect(toFrameShare(100, 50, box)).toEqual([0, 0]);
    expect(toFrameShare(900, 500, box)).toEqual([1, 1]);
    expect(toFrameShare(500, 275, box)).toEqual([0.5, 0.5]);
  });
  it('clamps outside the box and rounds to four digits', () => {
    expect(toFrameShare(-20, 9999, box)).toEqual([0, 1]);
    expect(toFrameShare(100 + 800 / 3, 50 + 450 / 7, box)).toEqual([0.3333, 0.1429]);
  });
  it('never returns NaN: a missing input or a box of no size reads as 0', () => {
    expect(toFrameShare(Number.NaN, 5, box)).toEqual([0, expect.any(Number)]);
    expect(toFrameShare(5, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual([0, 0]);
  });
  it('comes back to the stage within a thousandth of a pixel for a share of four digits', () => {
    const [x, y] = fromFrameShare(0.25, 0.75, box);
    expect([x, y]).toEqual([300, 387.5]);
    const [nx, ny] = toFrameShare(x, y, box);
    expect([nx, ny]).toEqual([0.25, 0.75]);
  });
});
