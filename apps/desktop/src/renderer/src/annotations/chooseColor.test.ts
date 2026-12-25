import { describe, expect, it } from 'vitest';
import { colorChange } from './chooseColor';

describe('colorChange: a colour row with a mark selected', () => {
  it('is one update of the colour', () => {
    expect(colorChange('a1', { color: 1 }, 4)).toEqual([{ kind: 'update', id: 'a1', color: 4 }]);
  });
  it('is nothing with no selection, a mark that is gone, or the colour it has already (no empty undo step)', () => {
    expect(colorChange(null, { color: 1 }, 4)).toEqual([]);
    expect(colorChange('a1', undefined, 4)).toEqual([]);
    expect(colorChange('a1', { color: 4 }, 4)).toEqual([]);
  });
});

describe('colorChange while drawing on a frame (spec 3.1, 10.3)', () => {
  it('the bar\'s colour is the next stroke\'s only: a selected annotation is not recoloured', () => {
    expect(colorChange('a', { color: 1 }, 2, false)).toEqual([]);
    expect(colorChange('a', { color: 1 }, 2)).toEqual([{ kind: 'update', id: 'a', color: 2 }]);
  });
});
