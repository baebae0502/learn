import { describe, expect, it } from 'vitest';
import { colorOf, inkSizeOf } from './drawSettings';

describe('the colour and pen size settings read', () => {
  it('as the slot or size stored, and as the default when nothing or nonsense is stored', () => {
    expect([colorOf(undefined), colorOf(null), colorOf(9), colorOf('3'), colorOf(3)]).toEqual([1, 1, 1, 1, 3]);
    expect([inkSizeOf(undefined), inkSizeOf(0), inkSizeOf(4), inkSizeOf(3)]).toEqual([2, 2, 2, 3]);
  });
});
