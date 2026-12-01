import { describe, expect, it } from 'vitest';
import { atInsertion, atQuery } from './atTrigger';

describe('atQuery (spec 5.1)', () => {
  it('opens on an @ at the start of the text, the query running to the caret', () => {
    expect(atQuery('@세포', 3)).toEqual({ at: 0, query: '세포' });
    expect(atQuery('@', 1)).toEqual({ at: 0, query: '' });
  });
  it('opens on an @ after a space, a no-break space or a line break', () => {
    expect(atQuery('이것 @세포', 6)).toEqual({ at: 3, query: '세포' });
    expect(atQuery('이것 @세포', 6)).toEqual({ at: 3, query: '세포' });
    expect(atQuery('이것\n@세포', 6)).toEqual({ at: 3, query: '세포' });
  });
  it('takes the query up to the caret only, spaces included', () => {
    expect(atQuery('@세포 분열 뒤', 6)).toEqual({ at: 0, query: '세포 분열' });
  });
  it('is closed inside a word', () => {
    expect(atQuery('a@b', 3)).toBeNull();
    expect(atQuery('메일@세포', 5)).toBeNull();
  });
  it('is closed for a query of 61 characters, open at 60', () => {
    expect(atQuery(`@${'가'.repeat(60)}`, 61)?.query).toHaveLength(60);
    expect(atQuery(`@${'가'.repeat(61)}`, 62)).toBeNull();
  });
  it('is closed when the query holds a line break', () => {
    expect(atQuery('@세\n포', 4)).toBeNull();
  });
  it('is closed when the caret is before the @ or at its start', () => {
    expect(atQuery('@세포', 0)).toBeNull();
    expect(atQuery('질문 @세포', 1)).toBeNull();
  });
  it('counts text being composed as the query', () => {
    expect(atQuery('@세ㅍ', 3)).toEqual({ at: 0, query: '세ㅍ' });
  });
  it('uses the nearest @ before the caret', () => {
    expect(atQuery('@가 @나', 5)).toEqual({ at: 3, query: '나' });
    expect(atQuery('@가@나', 4)).toBeNull();
  });
});

describe('atInsertion', () => {
  it('is the bare @ at the start and after a space, a no-break space or a line break', () => {
    expect(atInsertion('', 0)).toBe('@');
    for (const sep of [' ', '\u00a0', '\n']) expect(atInsertion(`질문${sep}`, 3)).toBe('@');
  });
  it('takes a space first when a letter stands before the caret, and the result opens the picker', () => {
    expect(atInsertion('질문', 2)).toBe(' @');
    expect(atQuery(`질문${atInsertion('질문', 2)}`, 4)).toEqual({ at: 3, query: '' });
    expect(atInsertion('질문 끝', 2)).toBe(' @');
  });
});
