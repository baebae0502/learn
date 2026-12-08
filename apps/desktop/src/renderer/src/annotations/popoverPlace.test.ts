import { describe, expect, it } from 'vitest';
import { popoverPlace } from './popoverPlace';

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
    expect(p).not.toBeNull();
    expect(p!.top).toBeGreaterThanOrEqual(8);
    expect(p!.top + 300).toBeLessThanOrEqual(692);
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
