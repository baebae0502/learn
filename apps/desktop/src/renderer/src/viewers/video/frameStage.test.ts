import { inkPathPoints } from '../inkSmooth';
import { describe, expect, it } from 'vitest';
import type { FrameStroke } from '@learn/domain';
import { overlayDraw, stageFrameBox } from './frameStage';

describe('stageFrameBox: the frame box in the stage\'s own px (spec 10.3)', () => {
  it('is the picture\'s rectangle inside the video element, which the drawing bar\'s band moves down', () => {
    const box = stageFrameBox({ left: 0, top: 40, width: 1000, height: 400 }, { width: 1920, height: 1080 })!;
    expect(box.width).toBeCloseTo(711.111, 2);
    expect(box.height).toBe(400);
    expect(box.left).toBeCloseTo(144.444, 2);
    expect(box.top).toBe(40);
  });
  it('a letterboxed picture is centred in the element\'s height', () => {
    const box = stageFrameBox({ left: 0, top: 40, width: 600, height: 600 }, { width: 2560, height: 1080 })!;
    expect(box.width).toBe(600);
    expect(box.height).toBeCloseTo(253.125, 3);
    expect(box.top).toBeCloseTo(40 + (600 - 253.125) / 2, 3);
  });
  it('is null while the element or the video has no size', () => {
    expect(stageFrameBox({ left: 0, top: 0, width: 0, height: 0 }, { width: 1920, height: 1080 })).toBeNull();
    expect(stageFrameBox({ left: 0, top: 0, width: 500, height: 300 }, { width: 0, height: 0 })).toBeNull();
  });
});

describe('overlayDraw: which strokes of a card the overlay draws, and how', () => {
  const s = (n: number): FrameStroke => ({ color: 2, size: 2, points: [0, 0, 0.5, 0.1 * n, 1, 1] });
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  it('draws every stroke with its index, in the box\'s own space', () => {
    const out = overlayDraw([s(1), s(2)], null, new Set(), box);
    expect(out.map((p) => p.index)).toEqual([0, 1]);
    expect(inkPathPoints(out[0]!.d)).toEqual([[0, 0], [500, 50], [1000, 500]]);
    expect(out.every((p) => !p.going)).toBe(true);
  });
  it('leaves out the stroke the live canvas shows, and marks the ones under the eraser as going', () => {
    const out = overlayDraw([s(1), s(2), s(3)], 1, new Set([2]), box);
    expect(out.map((p) => [p.index, p.going])).toEqual([[0, false], [2, true]]);
  });
});
