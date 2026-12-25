import { describe, expect, it } from 'vitest';
import { wordsAt } from './contextWord';

describe('the word a caret stands in or at an end of (the Mac\'s word under a context click)', () => {
  it('inside a word, and at either end of it', () => {
    const text = '세포 신호 전달';
    expect(wordsAt(text, 1)).toEqual([{ start: 0, end: 2 }]);
    expect(wordsAt(text, 0)).toEqual([{ start: 0, end: 2 }]);
    expect(wordsAt(text, 2)).toEqual([{ start: 0, end: 2 }]);
    expect(wordsAt(text, 3)).toEqual([{ start: 3, end: 5 }]);
    expect(wordsAt(text, 8)).toEqual([{ start: 6, end: 8 }]);
  });
  it('where two words meet with nothing between, both (the point decides); a word ends at its punctuation', () => {
    // ICU parts a Latin word from the Korean particle after it.
    expect(wordsAt('the PDF를 읽고', 6)).toEqual([{ start: 4, end: 7 }]);
    expect(wordsAt('the PDF를 읽고', 7)).toEqual([{ start: 4, end: 7 }, { start: 7, end: 8 }]);
    expect(wordsAt('receptors, taken', 3)).toEqual([{ start: 0, end: 9 }]);
    expect(wordsAt('receptors, taken', 9)).toEqual([{ start: 0, end: 9 }]);
  });
  it('none between words or on punctuation alone', () => {
    expect(wordsAt('receptors, taken', 10)).toEqual([]);
    expect(wordsAt('a  b', 2)).toEqual([]);
    expect(wordsAt(' — ', 1)).toEqual([]);
    expect(wordsAt('', 0)).toEqual([]);
  });
});
