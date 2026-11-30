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
  it('⇧Tab leaves backwards and ⇧↩ breaks the line: neither is the picker\'s', () => {
    expect(pickerKey(key('Tab', { shiftKey: true }), { canPick: true })).toBeNull();
    expect(pickerKey(key('Enter', { shiftKey: true }), { canPick: true })).toBeNull();
  });
});

describe('nextActive: ↑↓ skip the rows that cannot be taken, and stop at the ends', () => {
  const ok = [false, true, false, true, true];
  it('moves to the next and the previous row that can be taken', () => {
    expect(nextActive(ok, 1, 1)).toBe(3);
    expect(nextActive(ok, 3, -1)).toBe(1);
    expect(nextActive(ok, 3, 1)).toBe(4);
  });
  it('stays at the last and the first taken row; takes the first from nothing', () => {
    expect(nextActive(ok, 4, 1)).toBe(4);
    expect(nextActive(ok, 1, -1)).toBe(1);
    expect(nextActive(ok, -1, 1)).toBe(1);
    expect(nextActive(ok, -1, -1)).toBe(4);
  });
  it('is nothing when no row can be taken', () => {
    expect(nextActive([false, false], -1, 1)).toBe(-1);
    expect(nextActive([], -1, 1)).toBe(-1);
  });
});
