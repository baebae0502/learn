import { describe, expect, it } from 'vitest';
import { nextActive, pickerKey } from './pickerKeys';

const key = (k: string, o: Partial<{ shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) => ({ key: k, shiftKey: false, isComposing: false, keyCode: 0, ...o });

describe('pickerKey: what a key does while the @ picker is open (spec 5.1)', () => {
  it('↑ ↓ move, ↩ and Tab pick, esc closes', () => {
    expect(pickerKey(key('ArrowDown'), { canPick: true })).toBe('next');
    expect(pickerKey(key('ArrowUp'), { canPick: true })).toBe('prev');
    expect(pickerKey(key('Enter'), { canPick: true })).toBe('pick');
    expect(pickerKey(key('Tab'), { canPick: true })).toBe('pick');
    expect(pickerKey(key('Escape'), { canPick: true })).toBe('close');
  });
  it('a key of a Korean composition is the IME\'s, whatever it is (positive control above)', () => {
    for (const k of ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape']) {
      expect(pickerKey(key(k, { isComposing: true }), { canPick: true })).toBeNull();
      expect(pickerKey(key(k, { keyCode: 229 }), { canPick: true })).toBeNull();
    }
  });
  it('with nothing to pick, ↩ is still the picker\'s (it never sends the question), Tab goes on to the next control', () => {
    expect(pickerKey(key('Enter'), { canPick: false })).toBe('swallow');
    expect(pickerKey(key('Tab'), { canPick: false })).toBeNull();
  });
  it('on a row that cannot be taken ↩ is the picker\'s and does nothing (the cursor stands there to say why); Tab takes nothing and leaves, as ⇧Tab does', () => {
    expect(pickerKey(key('Tab'), { canPick: true, onRow: true })).toBe('pick'); // positive control: the same key on a row that can be taken
    expect(pickerKey(key('Enter'), { canPick: false, onRow: true })).toBe('swallow');
    expect(pickerKey(key('Tab'), { canPick: false, onRow: true })).toBe('leave');
    expect(pickerKey(key('Tab', { shiftKey: true }), { canPick: false, onRow: true })).toBeNull();
  });
  it('⇧Tab leaves backwards and ⇧↩ breaks the line: neither is the picker\'s', () => {
    expect(pickerKey(key('Tab', { shiftKey: true }), { canPick: true })).toBeNull();
    expect(pickerKey(key('Enter', { shiftKey: true }), { canPick: true })).toBeNull();
  });
});

describe('nextActive: ↑↓ stand on every row, the ones that cannot be taken too, and stop at the ends', () => {
  it('moves one row and stays at the first and the last', () => {
    expect(nextActive(5, 1, 1)).toBe(2);
    expect(nextActive(5, 2, -1)).toBe(1);
    expect(nextActive(5, 4, 1)).toBe(4);
    expect(nextActive(5, 0, -1)).toBe(0);
  });
  it('takes the first from nowhere with ↓ and the last with ↑; is nothing with no rows', () => {
    expect(nextActive(5, -1, 1)).toBe(0);
    expect(nextActive(5, -1, -1)).toBe(4);
    expect(nextActive(0, -1, 1)).toBe(-1);
  });
});
