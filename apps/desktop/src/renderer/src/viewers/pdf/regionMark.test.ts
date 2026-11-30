import { describe, expect, it } from 'vitest';
import type { Quad } from '@learn/domain';
import { regionShare } from './regionMark';

/** A 200 × 100 pt page shown at 2 px per point, turned by `rotation` — pdf.js's viewport: y runs up on the page and down on the screen. */
function viewportAt(rotation: 0 | 90 | 180 | 270) {
  const [w, h, s] = [200, 100, 2];
  const [width, height] = rotation % 180 === 0 ? [w * s, h * s] : [h * s, w * s];
  const convertToViewportPoint = (x: number, y: number): number[] => {
    switch (rotation) {
      case 0: return [x * s, (h - y) * s];
      case 90: return [y * s, x * s];
      case 180: return [(w - x) * s, y * s];
      case 270: return [(h - y) * s, (w - x) * s];
    }
  };
  return { width, height, convertToViewportPoint };
}
// The region x 50–150, y 20–60, as the anchor stores it: upper left, upper right, lower left, lower right.
const quad: Quad = [50, 60, 150, 60, 50, 20, 150, 20];

describe('regionShare: a region as the share of the page shown (spec 4.5)', () => {
  const near = (a: { left: number; top: number; width: number; height: number }, b: typeof a) => {
    for (const k of ['left', 'top', 'width', 'height'] as const) expect(a[k], k).toBeCloseTo(b[k], 6);
  };
  it('upright: from the left quarter, 40 % down, half the width and 40 % of the height', () => {
    near(regionShare(quad, viewportAt(0)), { left: 0.25, top: 0.4, width: 0.5, height: 0.4 });
  });
  it('turned a quarter: the width and the height swap places and the region follows its corner round', () => {
    near(regionShare(quad, viewportAt(90)), { left: 0.2, top: 0.25, width: 0.4, height: 0.5 });
  });
  it('turned half: the region stands at the far corner', () => {
    near(regionShare(quad, viewportAt(180)), { left: 0.25, top: 0.2, width: 0.5, height: 0.4 });
  });
  it('turned three quarters', () => {
    near(regionShare(quad, viewportAt(270)), { left: 0.4, top: 0.25, width: 0.4, height: 0.5 });
  });
});
