import { describe, expect, it } from 'vitest';
import { hugWidth, rowExtents, wrapGeometry } from './Tooltip';

const PANEL = { left: 1060, right: 1440 }; // the 380 panel at a 1440 window

describe('a wrapping tooltip stays inside the right panel\'s 16 px gutters', () => {
  it('is the column\'s width (panel − 32) up to 300, and a 320 panel gives 288', () => {
    expect(wrapGeometry({ left: 1200, width: 40 }, PANEL).width).toBe(300);
    expect(wrapGeometry({ left: 1200, width: 40 }, { left: 1000, right: 1320 }).width).toBe(288);
  });
  it('is centred on a chip in the middle of the column', () => {
    expect(wrapGeometry({ left: 1220, width: 40 }, PANEL).crossOffset).toBe(0);
  });
  it('moves right for a chip near the left edge, so the box starts at the gutter (1076), never over the video', () => {
    const g = wrapGeometry({ left: 1090, width: 50 }, PANEL);
    const left = 1090 + 25 - g.width / 2 + g.crossOffset;
    expect(left).toBe(1076);
  });
  it('moves left for a chip near the right edge, so the box ends at 1424', () => {
    const g = wrapGeometry({ left: 1380, width: 50 }, PANEL);
    expect(1380 + 25 + g.width / 2 + g.crossOffset).toBe(1424);
  });
  it('has nothing to keep it in outside a panel: centred, 300', () => {
    expect(wrapGeometry({ left: 10, width: 10 }, null)).toEqual({ width: 300, crossOffset: 0 });
  });
});

describe('a wrapping tooltip measured to its lines keeps inside the gutters', () => {
  it('takes the measured width under the column\'s, and is centred or kept at the gutter by that width', () => {
    expect(wrapGeometry({ left: 1220, width: 40 }, PANEL, 212).width).toBe(212);
    expect(wrapGeometry({ left: 1220, width: 40 }, PANEL, 400).width).toBe(300);
    const g = wrapGeometry({ left: 1090, width: 50 }, PANEL, 212);
    expect(1090 + 25 - g.width / 2 + g.crossOffset).toBe(1076);
    expect(wrapGeometry({ left: 10, width: 10 }, null, 212)).toEqual({ width: 212, crossOffset: 0 });
  });
});

describe('a tooltip that wrapped hugs its widest line (critique 4)', () => {
  it('is the widest line plus the padding when that is under the box, and is left alone when the box already hugs, or has one line', () => {
    expect(hugWidth(300, [195, 188], 16)).toBe(212);
    expect(hugWidth(300, [284, 120], 16)).toBeNull();
    expect(hugWidth(300, [250], 16)).toBeNull();
    expect(hugWidth(300, [], 16)).toBeNull();
  });
});

describe('a tooltip row is measured by its full extent (21A follow-up)', () => {
  const r = (top: number, left: number, right: number) => ({ top, left, right, width: right - left, height: 14 });
  it('joins the text rects that share a row: a label and its reason side by side are one line', () => {
    expect(rowExtents([r(10, 8, 60), r(10, 64, 200), r(28, 8, 150)])).toEqual([192, 142]);
  });
  it('leaves a single line, and a label with its shortcut, as the one extent they span', () => {
    expect(rowExtents([r(10, 8, 120)])).toEqual([112]);
    expect(rowExtents([r(10, 8, 70), r(10, 80, 100)])).toEqual([92]);
  });
  it('ignores empty rects', () => {
    expect(rowExtents([r(10, 8, 8), r(10, 8, 90)])).toEqual([82]);
  });
});
