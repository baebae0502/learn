import { describe, expect, it } from 'vitest';
import { simplifyPoints } from '@learn/domain';
import { LIVE_TAIL, inkOpAt, inkPathD, inkPathPoints, newLiveInk, repaintInk } from './inkSmooth';

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);

/** Points along the stroke's curve: each op sampled `per` times (a cubic at its parameter, a line along it). */
function sampled(p: number[], per = 20): Array<[number, number]> {
  const n = p.length / 2;
  const out: Array<[number, number]> = [[p[0]!, p[1]!]];
  for (let k = 1; k < n; k++) {
    const op = inkOpAt(p, n, k);
    const [x0, y0] = [p[2 * (k - 1)]!, p[2 * (k - 1) + 1]!];
    for (let i = 1; i <= per; i++) {
      const t = i / per;
      if (op.k === 'C') {
        const u = 1 - t;
        out.push([u * u * u * x0 + 3 * u * u * t * op.c1x + 3 * u * t * t * op.c2x + t * t * t * op.x, u * u * u * y0 + 3 * u * u * t * op.c1y + 3 * u * t * t * op.c2y + t * t * t * op.y]);
      } else if (op.k === 'L') out.push([x0 + (op.x - x0) * t, y0 + (op.y - y0) * t]);
    }
  }
  return out;
}
const distanceToCurve = (pt: [number, number], curve: Array<[number, number]>) => Math.min(...curve.map((c) => Math.hypot(c[0] - pt[0], c[1] - pt[1])));

describe('inkPathD: centripetal Catmull–Rom smoothing through the points', () => {
  it('two points are a line, one point is nothing', () => {
    expect(inkPathD([0, 0, 10, 4], fmt)).toBe('M0 0L10 4');
    expect(inkPathD([3, 3], fmt)).toBe('M3 3');
    expect(inkPathD([], fmt)).toBe('');
  });
  it('a dot (two equal points) is a move and a line to the same place', () => {
    expect(inkPathD([5, 5, 5, 5], fmt)).toBe('M5 5L5 5');
  });
  it('the path goes through every point, begins at the first and ends at the last', () => {
    const p = [0, 0, 100, 0, 100, 100, 0, 100, -30, 40];
    const d = inkPathD(p, fmt);
    expect(d.startsWith('M0 0C')).toBe(true);
    expect(inkPathPoints(d)).toEqual([[0, 0], [100, 0], [100, 100], [0, 100], [-30, 40]]);
    expect(d.match(/L/g)).toBeNull();
  });
  it('repeated points and a straight run give no NaN and stay on the line', () => {
    const d = inkPathD([0, 0, 0, 0, 10, 0, 20, 0, 20, 0], fmt);
    expect(d).not.toMatch(/NaN|Infinity/);
    for (const [, y] of sampled([0, 0, 0, 0, 10, 0, 20, 0, 20, 0])) expect(Math.abs(y)).toBeLessThan(1e-9);
  });
  it('a zig-zag keeps its corners: a peak 39 px from its trough is drawn 39 px, not 22 (the midpoint curve cut it)', () => {
    const zig = Array.from({ length: 9 }, (_, i) => [20 + i * 24, i % 2 === 0 ? 0 : 39]).flat();
    const ys = sampled(zig).map((q) => q[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(38.9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(40.5); // and it does not overshoot
  });
  it('the live stroke is drawn from the same simplified points as the saved one: for a zig-zag made of interpolated moves the two curves are the same within 0.01 px', () => {
    const zig = Array.from({ length: 9 }, (_, i) => [20 + i * 24, i % 2 === 0 ? 0 : 39] as [number, number]);
    const live: number[] = [];
    for (let i = 0; i < zig.length - 1; i++) {
      const steps = Math.ceil(Math.hypot(zig[i + 1]![0] - zig[i]![0], zig[i + 1]![1] - zig[i]![1]) / 3);
      for (let s = 0; s < steps; s++) live.push(zig[i]![0] + ((zig[i + 1]![0] - zig[i]![0]) * s) / steps, zig[i]![1] + ((zig[i + 1]![1] - zig[i]![1]) * s) / steps);
    }
    live.push(...zig[zig.length - 1]!);
    const kept = simplifyPoints(live, 0.2);
    expect(kept, 'the simplification keeps exactly the vertices').toEqual(zig.flat());
    const savedCurve = sampled(zig.flat(), 40);
    const liveCurve = sampled(kept, 40);
    expect(Math.max(...liveCurve.map((q) => distanceToCurve(q, savedCurve)))).toBeLessThan(0.01);
  });
});

describe('repaintInk: the live canvas draws the stroke as it will be saved', () => {
  const recorder = () => {
    const calls: string[] = [];
    const ctx = {
      lineWidth: 6,
      clearRect: (...a: number[]) => calls.push(`clear ${a.join(' ')}`),
      beginPath: () => calls.push('begin'),
      arc: (x: number, y: number) => calls.push(`arc ${x} ${y}`),
      fill: () => calls.push('fill'),
      moveTo: (x: number, y: number) => calls.push(`M${x} ${y}`),
      lineTo: (x: number, y: number) => calls.push(`L${x} ${y}`),
      bezierCurveTo: (a: number, b: number, c: number, d: number, x: number, y: number) => calls.push(`C${a.toFixed(3)} ${b.toFixed(3)} ${c.toFixed(3)} ${d.toFixed(3)} ${x} ${y}`),
      stroke: () => calls.push('stroke'),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  };
  it('clears the canvas, dots the first point, and draws one stroke; a tap is a dot only', () => {
    const { ctx, calls } = recorder();
    repaintInk(ctx, [5, 5], 0.2, 100, 50);
    expect(calls.slice(0, 3)).toEqual(['clear 0 0 100 50', 'begin', 'arc 5 5']);
    repaintInk(ctx, [], 0.2, 100, 50);
  });
  it('draws the ops of the saved path, op for op, from the simplified points', () => {
    const raw = [0, 0, 5, 0.01, 10, 0, 10, 10, 20, 10]; // the point at 5,0.01 is within the tolerance of the line and is dropped
    const { ctx, calls } = recorder();
    repaintInk(ctx, raw, 0.2, 100, 50);
    const kept = simplifyPoints(raw, 0.2);
    expect(kept).toEqual([0, 0, 10, 0, 10, 10, 20, 10]);
    const saved = inkPathD(kept, (v) => v.toFixed(3));
    const live = calls.filter((c) => /^[MC]/.test(c));
    expect(live).toHaveLength(4);
    expect(inkPathPoints(saved)).toEqual([[0, 0], [10, 0], [10, 10], [20, 10]]);
    expect(live[live.length - 1]).toMatch(/ 20 10$/);
    expect(calls.at(-1)).toBe('stroke');
  });
});

describe('repaintInk: the cost of a frame is bounded for a long stroke (Task 21G)', () => {
  it('a stroke of 3,000 points redraws at most LIVE_TAIL points a frame, keeps the rest in a copy of the canvas, and ends where the whole stroke would', () => {
    let curves = 0;
    let copies = 0;
    const canvas = { width: 100, height: 50 };
    const ctx = {
      canvas, lineWidth: 6,
      clearRect: () => undefined, beginPath: () => undefined, arc: () => undefined, fill: () => undefined, moveTo: () => undefined, lineTo: () => undefined, stroke: () => undefined,
      drawImage: () => undefined, bezierCurveTo: () => { curves += 1; },
    } as unknown as CanvasRenderingContext2D;
    // One copy canvas serves the whole stroke (Task 21I, M6): a commit is the canvas drawn onto it, so the commits are counted there.
    const copyCanvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => { copies += 1; } }) } as unknown as HTMLCanvasElement;
    const copy = () => copyCanvas;
    const live = newLiveInk();
    const raw: number[] = [];
    let worst = 0;
    for (let i = 0; i < 3_000; i++) {
      raw.push(i * 0.5, i % 2 === 0 ? 0 : 39); // a zig-zag: every point is a vertex the simplification keeps
      if (i % 50 === 49) {
        curves = 0;
        repaintInk(ctx, raw, 0.2, 100, 50, live, copy);
        worst = Math.max(worst, curves);
      }
    }
    expect(worst, 'curves drawn in one frame').toBeLessThanOrEqual(LIVE_TAIL + 60);
    expect(copies, 'the settled part was copied more than once, not at every frame').toBeGreaterThan(2);
    expect(copies).toBeLessThan(40);
    expect(live.from, 'the redrawn part begins late in the stroke').toBeGreaterThan(2_000);
  });
});
