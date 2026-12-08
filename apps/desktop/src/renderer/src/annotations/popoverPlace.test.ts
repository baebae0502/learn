import { describe, expect, it } from 'vitest';
import { GAP_TEXT, popoverPlace } from './popoverPlace';

const room = { width: 1000, height: 700 };
const size = { width: 280 as const, height: 160 };

describe('popoverPlace: under the annotation, over it when there is no room, null when it left the view', () => {
  it('stands 8 under the box, centred on it', () => {
    expect(popoverPlace({ left: 400, top: 100, right: 600, bottom: 120 }, room, size)).toEqual({ left: 360, top: 128, flipped: false });
  });
  it('turns over when the room under the box cannot hold it', () => {
    expect(popoverPlace({ left: 400, top: 560, right: 600, bottom: 580 }, room, size)).toEqual({ left: 360, top: 392, flipped: true });
  });
  it('keeps 8 from the edges sideways', () => {
    expect(popoverPlace({ left: 0, top: 100, right: 40, bottom: 120 }, room, size)?.left).toBe(8);
    expect(popoverPlace({ left: 960, top: 100, right: 1000, bottom: 120 }, room, size)?.left).toBe(712);
  });
  it('with room on neither side it takes the side with more and stays inside', () => {
    const p = popoverPlace({ left: 400, top: 100, right: 600, bottom: 600 }, { width: 1000, height: 700 }, { width: 280, height: 300 });
    // 84 of room under the box and 84 over it: equal rooms go under it, pushed inside.
    expect(p).toEqual({ left: 360, top: 392, flipped: false });
    // With more room over the box than under it, it goes over, pushed inside.
    expect(popoverPlace({ left: 400, top: 250, right: 600, bottom: 690 }, { width: 1000, height: 700 }, { width: 280, height: 300 })).toEqual({ left: 360, top: 8, flipped: true });
  });
  it('a mark of text asks for a gap of 4 (just outside its ring), under it and over it', () => {
    expect(popoverPlace({ left: 400, top: 100, right: 600, bottom: 120 }, room, size, GAP_TEXT)).toEqual({ left: 360, top: 124, flipped: false });
    expect(popoverPlace({ left: 400, top: 560, right: 600, bottom: 580 }, room, size, GAP_TEXT)).toEqual({ left: 360, top: 396, flipped: true });
  });
  it('the room is the scroll port: a mark at its right edge keeps the pop-over 8 inside it, so it never covers a scroll bar 15 px wide', () => {
    const port = { width: 1000 - 15, height: 700 - 15 };
    const p = popoverPlace({ left: 960, top: 100, right: 980, bottom: 120 }, port, size)!;
    expect(p.left + 280).toBeLessThanOrEqual(port.width - 8);
    const low = popoverPlace({ left: 400, top: 650, right: 600, bottom: 670 }, port, size)!;
    expect(low.flipped).toBe(true);
  });
  it('null when the annotation is wholly above, below or beside the room', () => {
    expect(popoverPlace({ left: 400, top: -50, right: 600, bottom: -2 }, room, size)).toBeNull();
    expect(popoverPlace({ left: 400, top: 702, right: 600, bottom: 730 }, room, size)).toBeNull();
    expect(popoverPlace({ left: 1010, top: 100, right: 1100, bottom: 120 }, room, size)).toBeNull();
    expect(popoverPlace({ left: -90, top: 100, right: -1, bottom: 120 }, room, size)).toBeNull();
  });
  it('an annotation that shows only in part still has its pop-over', () => {
    expect(popoverPlace({ left: 400, top: -10, right: 600, bottom: 10 }, room, size)).toEqual({ left: 360, top: 18, flipped: false });
  });
});
