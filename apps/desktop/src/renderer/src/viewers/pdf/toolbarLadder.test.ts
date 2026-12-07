import { describe, expect, it } from 'vitest';
import { CHIP_SLOT, LADDER_HYSTERESIS, barMinContent, countedWidth, ladderStep, unfoldedNeed } from './toolbarLadder';

describe('the PDF toolbar ladder (spec 5.3, R-D9: one step, the tool group folds into 필기 ▾)', () => {
  // The bar's min-content with the five tools (step 0) and folded (step 1), the chip's slot counted in both.
  const MIN = [470, 428] as const;

  it('the tools stay while the reader holds the bar\'s full min-content, and fold one pixel below it', () => {
    expect(ladderStep(MIN, 470, 0)).toBe(0);
    expect(ladderStep(MIN, 600, 0)).toBe(0);
    expect(ladderStep(MIN, 469, 0)).toBe(1);
    expect(ladderStep(MIN, 100, 0)).toBe(1); // narrower than the folded bar too: the ladder has no further step
  });
  it('an unfold needs the 8 px of hysteresis, so a width at the edge does not flicker', () => {
    expect(LADDER_HYSTERESIS).toBe(8);
    expect(ladderStep(MIN, 470, 1)).toBe(1);
    expect(ladderStep(MIN, 477, 1)).toBe(1);
    expect(ladderStep(MIN, 478, 1)).toBe(0);
    expect(ladderStep(MIN, 469, 1)).toBe(1);
    // Walking the width down and up across the edge changes the step once each way.
    let step: 0 | 1 = 0;
    const seen: number[] = [];
    for (const w of [480, 472, 470, 469, 475, 477, 478, 480, 472]) {
      step = ladderStep(MIN, w, step);
      seen.push(step);
    }
    expect(seen).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 0]);
  });
  it('the step starts at the unfolded one when none is given', () => {
    expect(ladderStep(MIN, 470)).toBe(0);
    expect(ladderStep(MIN, 469)).toBe(1);
  });
  it('the chip\'s slot (100) is always counted: a measure with the chip drawn narrower or absent is made the same', () => {
    expect(CHIP_SLOT).toBe(100);
    expect(countedWidth(470, 100)).toBe(470); // the chip is in its slot
    expect(countedWidth(370, 0)).toBe(470); // no chip yet: the slot is added, so a first mark does not fold the bar
    expect(countedWidth(448, 78)).toBe(470); // a chip narrower than its slot
    expect(countedWidth(520, 150)).toBe(470); // a chip wider than the slot is counted at the slot
  });
});

describe('barMinContent', () => {
  it('counts the drawn parts, the gaps between them and the padding; spacers and hidden parts count nothing', () => {
    const parts = [
      { width: 28, spacer: false, hidden: false },
      { width: 99, spacer: true, hidden: false },
      { width: 48, spacer: false, hidden: false },
      { width: 34, spacer: false, hidden: true },
    ];
    // 24 padding + 28 + 48, and two gaps of 4 for three drawn parts (the spacer is a part that takes a gap's place)
    expect(barMinContent(parts, 4, 24)).toBe(24 + 28 + 48 + 8);
    expect(barMinContent([], 4, 24)).toBe(24);
  });
  it('the unfolded need is the folded measure plus what the group took beyond the folded button', () => {
    expect(unfoldedNeed(400, 150)).toBe(550);
  });
});
