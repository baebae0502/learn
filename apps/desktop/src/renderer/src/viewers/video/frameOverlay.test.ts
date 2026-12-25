import { inkPathPoints } from '../inkSmooth';
import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, FrameStroke } from '@learn/domain';
import { overlayCards, strokePaths } from './frameOverlay';

const FRAME_MS = 1000 / 30;

const card = (id: string, atMs: number, over: Partial<AnnotationRecord> = {}): AnnotationRecord =>
  ({
    id, itemId: 'v', type: 'frame', color: 1, anchorId: '', version: 1, createdAt: 't', updatedAt: 't', originMessageId: null, image: { width: 1280, height: 720 },
    anchor: { kind: 'video', revisionId: 'r', startMs: atMs, endMs: atMs, frame: { atMs, width: 1920, height: 1080 } },
    body: { text: '', strokes: [] },
    ...over,
  }) as AnnotationRecord;
const memo = (id: string, atMs: number): AnnotationRecord =>
  ({ id, itemId: 'v', type: 'memo', color: 1, anchorId: '', version: 1, createdAt: 't', updatedAt: 't', originMessageId: null, image: null, anchor: { kind: 'video', revisionId: 'r', startMs: atMs, endMs: atMs }, body: { text: 'x' } }) as AnnotationRecord;

describe('overlayCards: the cards whose strokes show over the paused frame (N25)', () => {
  it('shows a card only while paused and within one frame of its time, the bounds included', () => {
    const records = [card('a', 10_000)];
    const at = (timeMs: number, paused = true) => overlayCards(records, { paused, timeMs, frameMs: FRAME_MS });
    expect(at(10_000)).toEqual(['a']);
    expect(at(10_000 + FRAME_MS)).toEqual(['a']);
    expect(at(10_000 - FRAME_MS)).toEqual(['a']);
    expect(at(10_000 + FRAME_MS + 1)).toEqual([]);
    expect(at(10_000 - FRAME_MS - 1)).toEqual([]);
  });
  it('shows nothing while the video plays, even on the very frame', () => {
    expect(overlayCards([card('a', 10_000)], { paused: false, timeMs: 10_000, frameMs: FRAME_MS })).toEqual([]);
  });
  it('draws every card of the same instant, in the order given, and no memo', () => {
    const records = [card('a', 5_000), memo('m', 5_000), card('b', 5_000), card('c', 9_000)];
    expect(overlayCards(records, { paused: true, timeMs: 5_010, frameMs: FRAME_MS })).toEqual(['a', 'b']);
  });
  it('a bad frame time still shows the card on its own instant', () => {
    expect(overlayCards([card('a', 3_000)], { paused: true, timeMs: 3_000, frameMs: 0 })).toEqual(['a']);
    expect(overlayCards([card('a', 3_000)], { paused: true, timeMs: 3_001, frameMs: Number.NaN })).toEqual([]);
  });
});

describe('strokePaths: strokes as paths over the frame box (AC04)', () => {
  const stroke = (points: number[], size: 1 | 2 | 3 = 2, color: FrameStroke['color'] = 3): FrameStroke => ({ color, size, points });
  it('puts a share of the box at that place of the stage, whatever the letterbox', () => {
    const box = { left: 100, top: 50, width: 800, height: 450 };
    const [p] = strokePaths([stroke([0, 0, 1, 1, 0.5, 0.5])], box);
    // The curve goes through the three points (it ends at each of them), the box's own place for each share.
    expect(inkPathPoints(p!.d)).toEqual([[100, 50], [900, 500], [500, 275]]);
    expect(p!.color).toBe(3);
  });
  it('the width is the size\'s share of the box\'s height', () => {
    const box = { left: 0, top: 0, width: 1600, height: 900 };
    expect(strokePaths([stroke([0, 0, 1, 1], 1), stroke([0, 0, 1, 1], 2), stroke([0, 0, 1, 1], 3)], box).map((p) => p.width)).toEqual([2.7, 5.4, 10.8]);
  });
  it('a dot is a move and a line to the same place, which a round cap draws', () => {
    const [p] = strokePaths([stroke([0.25, 0.5, 0.25, 0.5])], { left: 0, top: 0, width: 400, height: 200 });
    expect(p!.d).toBe('M100 100L100 100');
  });
  it('the unit box gives the shares themselves, for a thumbnail drawn in a viewBox of 0 0 1 1', () => {
    const [p] = strokePaths([stroke([0.1234, 0.5, 0.9, 0.0001], 3)], { left: 0, top: 0, width: 1, height: 1 });
    expect(p!.d).toBe('M0.1234 0.5L0.9 0.0001');
    expect(p!.width).toBe(0.012);
  });
  it('rounds to four decimals (the share digits), keeps the order and the colours, and has no path for a box of no size', () => {
    const box = { left: 0, top: 0, width: 333, height: 111 };
    const paths = strokePaths([stroke([1 / 3, 1 / 3, 2 / 3, 2 / 3], 2, 5), stroke([0, 1, 1, 0], 1, 8)], box);
    expect(paths.map((p) => [p.d, p.color])).toEqual([['M111 37L222 74', 5], ['M0 111L333 0', 8]]);
    expect(strokePaths([stroke([0, 0, 1, 1])], { left: 0, top: 0, width: 0, height: 0 })).toEqual([]);
  });
  it('a stroke of fewer than two points is not drawn', () => {
    expect(strokePaths([stroke([0.5, 0.5])], { left: 0, top: 0, width: 10, height: 10 })).toEqual([]);
  });
});
