import { describe, expect, it } from 'vitest';
import { inkOpAt, inkPathD, paintInk } from './inkSmooth';

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);

describe('inkPathD: midpoint quadratic smoothing', () => {
  it('two points are a line, one point is nothing', () => {
    expect(inkPathD([0, 0, 10, 4], fmt)).toBe('M0 0L10 4');
    expect(inkPathD([3, 3], fmt)).toBe('M3 3');
    expect(inkPathD([], fmt)).toBe('');
  });
  it('a dot (two equal points) is a move and a line to the same place', () => {
    expect(inkPathD([5, 5, 5, 5], fmt)).toBe('M5 5L5 5');
  });
  it('each middle point is a control point and the midpoints are the knots; the last point is where it ends', () => {
    // 0,0 -> 10,0 -> 10,10 -> 20,10: knots at (10,5) and (15,10).
    expect(inkPathD([0, 0, 10, 0, 10, 10, 20, 10], fmt)).toBe('M0 0Q10 0 10 5Q10 10 15 10L20 10');
  });
  it('passes through the first and last points and never leaves the polyline\'s hull on sparse input', () => {
    const p = [0, 0, 100, 0, 100, 100, 0, 100];
    const d = inkPathD(p, fmt);
    expect(d.startsWith('M0 0')).toBe(true);
    expect(d.endsWith('L0 100')).toBe(true);
    // No segment is a chord across the corner: every middle point is a control point, not a vertex the path goes to.
    expect(d.match(/L/g)).toHaveLength(1);
  });
});

describe('paintInk: the live canvas draws the same ops, as many as are settled', () => {
  const recorder = () => {
    const calls: string[] = [];
    const ctx = {
      lineWidth: 6,
      beginPath: () => calls.push('begin'),
      arc: (x: number, y: number) => calls.push(`arc ${x} ${y}`),
      fill: () => calls.push('fill'),
      moveTo: (x: number, y: number) => calls.push(`M${x} ${y}`),
      lineTo: (x: number, y: number) => calls.push(`L${x} ${y}`),
      quadraticCurveTo: (a: number, b: number, x: number, y: number) => calls.push(`Q${a} ${b} ${x} ${y}`),
      stroke: () => calls.push('stroke'),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  };
  const p = [0, 0, 10, 0, 10, 10, 20, 10];

  it('the first point is a dot and the curves follow only once the next point is in', () => {
    const { ctx, calls } = recorder();
    let done = paintInk(ctx, p, 1, 0);
    expect(done).toBe(1);
    expect(calls).toEqual(['begin', 'arc 0 0', 'fill', 'begin']);
    calls.length = 0;
    done = paintInk(ctx, p, 2, done);
    expect(done).toBe(1);
    expect(calls).toEqual([]);
    done = paintInk(ctx, p, 3, done);
    expect(done).toBe(2);
    expect(calls).toEqual(['begin', 'M0 0', 'Q10 0 10 5', 'stroke']);
  });
  it('what the live canvas painted is what the saved path is, op for op', () => {
    const { ctx, calls } = recorder();
    paintInk(ctx, p, 3, 1);
    paintInk(ctx, p, 4, 2);
    expect(calls.filter((c) => /^[MQL]/.test(c))).toEqual(['M0 0', 'Q10 0 10 5', 'M10 5', 'Q10 10 15 10']);
    expect(inkPathD(p, String)).toBe('M0 0Q10 0 10 5Q10 10 15 10L20 10');
  });
  it('inkOpAt gives the op of an index: M, then Q, and L last', () => {
    expect(inkOpAt(p, 4, 0)).toEqual({ k: 'M', x: 0, y: 0 });
    expect(inkOpAt(p, 4, 1)).toEqual({ k: 'Q', cx: 10, cy: 0, x: 10, y: 5 });
    expect(inkOpAt(p, 4, 3)).toEqual({ k: 'L', x: 20, y: 10 });
  });
});
