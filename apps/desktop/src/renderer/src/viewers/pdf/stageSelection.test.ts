import { describe, expect, it } from 'vitest';
import { lineRanges, moveFocus, nearestBox } from './stageSelection';

describe('the text a keyboard picks on the stage (R-D21: ↩ takes the line nearest the visible centre)', () => {
  const view = { left: 0, top: 0, right: 800, bottom: 600 };
  it('takes the box nearest the centre of what is visible, one that is inside first; null when nothing is in view', () => {
    const boxes = [
      { left: 100, top: 20, right: 300, bottom: 34 },
      { left: 100, top: 290, right: 300, bottom: 304 },
      { left: 100, top: 560, right: 300, bottom: 574 },
    ];
    expect(nearestBox(boxes, view)).toBe(1);
    expect(nearestBox([{ left: 0, top: 700, right: 100, bottom: 712 }], view)).toBeNull();
    expect(nearestBox([], view)).toBeNull();
  });
  it('a box that holds the centre wins over a sliver beside it; of two lines either side the nearer one wins', () => {
    expect(nearestBox([{ left: 390, top: 303, right: 410, bottom: 315 }, { left: 0, top: 294, right: 800, bottom: 306 }], view)).toBe(1);
    expect(nearestBox([{ left: 100, top: 250, right: 300, bottom: 264 }, { left: 100, top: 320, right: 300, bottom: 334 }], view)).toBe(1);
  });

  // "ab cd" ends a line, "ef" and "" (an empty item) and "gh ij" make the second, "kl" the third.
  const starts = [0, 6, 9, 9, 15];
  const lens = [5, 2, 0, 5, 2];
  const eol = [true, false, false, true, true];
  it('reads the lines from the items: a line ends where an item says it does, an empty item takes no part of it', () => {
    expect(lineRanges(starts, lens, eol)).toEqual([{ start: 0, end: 5 }, { start: 6, end: 14 }, { start: 15, end: 17 }]);
  });
  const text = 'ab cd\nef gh ij\nkl';
  const lines = lineRanges(starts, lens, eol);
  it('⇧→ and ⇧← move the end of the selection by a word', () => {
    expect(moveFocus(text, lines, 5, 'wordForward')).toBe(8);
    expect(moveFocus(text, lines, 8, 'wordForward')).toBe(11);
    expect(moveFocus(text, lines, 17, 'wordForward')).toBe(17);
    expect(moveFocus(text, lines, 8, 'wordBack')).toBe(6);
    expect(moveFocus(text, lines, 6, 'wordBack')).toBe(3);
    expect(moveFocus(text, lines, 0, 'wordBack')).toBe(0);
  });
  it('⇧↓ goes to the end of the next line, ⇧↑ to the end of the line before; the first line\'s up is its start, the last line\'s down its end', () => {
    expect(moveFocus(text, lines, 5, 'lineDown')).toBe(14);
    expect(moveFocus(text, lines, 14, 'lineDown')).toBe(17);
    expect(moveFocus(text, lines, 17, 'lineDown')).toBe(17);
    expect(moveFocus(text, lines, 17, 'lineUp')).toBe(14);
    expect(moveFocus(text, lines, 14, 'lineUp')).toBe(5);
    expect(moveFocus(text, lines, 5, 'lineUp')).toBe(0);
  });
});
