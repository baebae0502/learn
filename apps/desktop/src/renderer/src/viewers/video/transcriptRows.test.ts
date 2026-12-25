import { describe, expect, it } from 'vitest';
import { cursorAfter, rowInView, segments } from './transcriptRows';

describe('cursorAfter (the list box\'s keys)', () => {
  it('moves one row with the arrows and stops at the ends', () => {
    expect(cursorAfter('ArrowDown', 3, 10, 5)).toBe(4);
    expect(cursorAfter('ArrowUp', 3, 10, 5)).toBe(2);
    expect(cursorAfter('ArrowUp', 0, 10, 5)).toBe(0);
    expect(cursorAfter('ArrowDown', 9, 10, 5)).toBe(9);
  });
  it('goes to the ends with Home and End and a page with PageUp and PageDown', () => {
    expect(cursorAfter('Home', 6, 10, 5)).toBe(0);
    expect(cursorAfter('End', 2, 10, 5)).toBe(9);
    expect(cursorAfter('PageDown', 2, 10, 5)).toBe(7);
    expect(cursorAfter('PageDown', 8, 10, 5)).toBe(9);
    expect(cursorAfter('PageUp', 2, 10, 5)).toBe(0);
  });
  it('starts from the first row when there is no cursor yet, and answers nothing for another key', () => {
    expect(cursorAfter('ArrowDown', -1, 10, 5)).toBe(0);
    expect(cursorAfter('ArrowUp', -1, 10, 5)).toBe(0);
    expect(cursorAfter('a', 3, 10, 5)).toBeNull();
    expect(cursorAfter('ArrowDown', 0, 0, 5)).toBeNull();
  });
});

describe('segments (a cue\'s text cut at its matches)', () => {
  it('is the whole text when nothing matches', () => {
    expect(segments('칼슘 펌프', undefined)).toEqual([{ text: '칼슘 펌프', match: false }]);
    expect(segments('칼슘 펌프', [])).toEqual([{ text: '칼슘 펌프', match: false }]);
  });
  it('cuts at each range, in order, keeping the text between', () => {
    expect(segments('가 칼슘 펌프와 칼슘 펌프', [[2, 7], [9, 14]])).toEqual([
      { text: '가 ', match: false },
      { text: '칼슘 펌프', match: true },
      { text: '와 ', match: false },
      { text: '칼슘 펌프', match: true },
    ]);
  });
  it('keeps a match at the start and the end', () => {
    expect(segments('abc', [[0, 3]])).toEqual([{ text: 'abc', match: true }]);
  });
});

describe('rowInView (whether a key\'s row needs a scroll, judged on the list\'s scroll now)', () => {
  const pad = { start: 4, end: 8 };
  const view = (scrollTop: number) => ({ scrollTop, clientHeight: 660 });
  it('is true for a row wholly inside the view with the edge room kept: a ⇧↓ to it writes no scroll', () => {
    // CI 48931273607's 960 list: the cursor's scroll had put the list at 128 and the virtualizer still read 134; the next row is in view either way.
    expect(rowInView({ start: 206, end: 280 }, view(128), pad)).toBe(true);
    expect(rowInView({ start: 206, end: 280 }, view(134), pad)).toBe(true);
  });
  it('is false for a row cut by the top or the bottom, or inside the edge room', () => {
    expect(rowInView({ start: 132, end: 206 }, view(134), pad)).toBe(false);
    expect(rowInView({ start: 132, end: 206 }, view(128), pad)).toBe(false);
    expect(rowInView({ start: 720, end: 794 }, view(128), pad)).toBe(false);
    expect(rowInView({ start: 640, end: 782 }, view(128), pad)).toBe(false);
    expect(rowInView({ start: 640, end: 779 }, view(128), pad)).toBe(true);
  });
  it('is false for a row not measured yet', () => {
    expect(rowInView(undefined, view(0), pad)).toBe(false);
  });
});
