import { describe, expect, it } from 'vitest';
import { regionBox } from './BubblePassages';

describe('the bubble\'s region box (spec 3.11: 160 × 120 at most, the picture\'s own shape)', () => {
  it('fills 160 × 120 for a 4:3 picture, narrows for a tall one and flattens for a wide one', () => {
    expect(regionBox({ width: 800, height: 600 })).toEqual({ width: 160, height: 120 });
    expect(regionBox({ width: 989, height: 1280 })).toEqual({ width: 93, height: 120 });
    expect(regionBox({ width: 1280, height: 400 })).toEqual({ width: 160, height: 50 });
  });
  it('is the whole 160 × 120 with no picture known yet', () => {
    expect(regionBox(null)).toEqual({ width: 160, height: 120 });
  });
});
