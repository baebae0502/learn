// V/budget.test.ts
import { describe, expect, it } from 'vitest';
import { M9A_BUDGET_MS, M9B_BUDGET_MS, limitFailures, m9aLimits, m9bLimits, wholeFrames, t1bExtractLimits, t1bPaletteLimits, t1bTutorLimits, tutorTimeLimits, videoLimits, videoTutorLimits } from './budget';

describe('the Linux CI limit is twice the budget', () => {
  it('passes at the limit and fails above it, naming the measurement, its value and both numbers', () => {
    expect(limitFailures([{ what: 'scope switch, median', value: 200, budget: 100 }])).toEqual([]);
    expect(limitFailures([{ what: 'scope switch, median', value: 201, budget: 100 }])).toEqual([
      'scope switch, median: 201 ms against the Linux CI limit 200 ms (budget 100 ms)',
    ]);
  });
  it('reports every measurement beyond its limit at once, and only those', () => {
    const out = limitFailures([
      { what: 'a', value: 10, budget: 50 },
      { what: 'b', value: 101, budget: 50 },
      { what: 'c', value: 301, budget: 150 },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatch(/^b: 101 ms/);
    expect(out[1]).toMatch(/^c: 301 ms/);
  });
  it('takes another factor', () => {
    expect(limitFailures([{ what: 'x', value: 151, budget: 100 }], 1.5)).toHaveLength(1);
  });
  it('names another unit, for a rate', () => {
    expect(limitFailures([{ what: 'notices in one second', value: 21, budget: 10, unit: '/s' }])).toEqual([
      'notices in one second: 21 /s against the Linux CI limit 20 /s (budget 10 /s)',
    ]);
    expect(limitFailures([{ what: 'notices in one second', value: 20, budget: 10, unit: '/s' }])).toEqual([]);
  });
});

describe('the video lines (M8a spec 14)', () => {
  const ok = { transcriptScrollP95: 16.7, playingFollowP95: 16.8, cueSwitchP95: 10, transcriptSearchP95: 30 };
  it('names each measurement and fails only beyond twice its budget', () => {
    expect(videoLimits(ok).map((l) => l.budget)).toEqual([16.7, 16.7, 16.7, 50]);
    expect(limitFailures(videoLimits(ok))).toEqual([]);
    expect(limitFailures(videoLimits({ ...ok, transcriptScrollP95: 33.5, transcriptSearchP95: 101 })).map((f) => f.split(':')[0])).toEqual([
      'transcript scroll frame gap p95 (2,000 cues, follow off)',
      'transcript search → matches painted p95 (2,000 cues)',
    ]);
    expect(limitFailures(videoLimits({ ...ok, transcriptSearchP95: 100 }))).toEqual([]);
  });
});

describe('the tutor lines for a recording (M8b spec 16)', () => {
  const ok = { readTranscriptMainP95: 20, timeCheckP95: 10, frameThumbP95: 150, frameSendP95: 100, frameAskMainP95: 30 };
  it('names each measurement with its budget and fails only beyond twice it', () => {
    expect(tutorTimeLimits(ok).map((l) => l.budget)).toEqual([20, 10, 150, 100, 30]);
    expect(limitFailures(tutorTimeLimits({ ...ok, readTranscriptMainP95: 41, timeCheckP95: 21 })).map((f) => f.split(':')[0])).toEqual([
      'read_transcript in main p95 (400 cues, 24,000 characters, the real database)',
      'the turn end\'s time check p95 (2,000 returned cues, 50 citations)',
    ]);
    expect(limitFailures(tutorTimeLimits({ ...ok, frameThumbP95: 300, frameSendP95: 200, frameAskMainP95: 60 }))).toEqual([]);
  });
  it('holds the transcript lines with the tutor open to one frame, failing beyond two', () => {
    expect(limitFailures(videoTutorLimits({ transcriptScrollTutorP95: 33.4, playingFollowTutorP95: 16.7 }))).toEqual([]);
    expect(limitFailures(videoTutorLimits({ transcriptScrollTutorP95: 16.7, playingFollowTutorP95: 33.5 }))).toHaveLength(1);
  });
});

describe('the T1b lines (spec 16)', () => {
  it('holds the extraction throughput as a floor: half the budget passes, under it fails, and the table line is an ordinary limit', () => {
    expect(limitFailures(t1bExtractLimits({ pagesPerSecond: 145, scrollP95: 33.4 }))).toEqual([]);
    expect(limitFailures(t1bExtractLimits({ pagesPerSecond: 144.9, scrollP95: 16.7 }))).toEqual([
      'v2 re-extraction throughput, 20 real papers over a v1 library (paragraphs and outline included): 144.9 pages/s against the Linux CI floor 145 pages/s (budget 290 pages/s)',
    ]);
    expect(limitFailures(t1bExtractLimits({ pagesPerSecond: 400, scrollP95: 33.5 }))).toHaveLength(1);
  });
  it('names the nine tutor lines with their budgets and fails each beyond twice its own', () => {
    const ok = { readParagraphPagesMainP95: 20, searchMaterialsMainP95: 60, checkMainP95: 10, askBasketMainP95: 40, sendBasketToBubbleP95: 100, regionToThumbP95: 250, paragraphChipSameTabP95: 150, paragraphChipOtherTabP95: 400, sessionsPaneMultiP95: 100 };
    expect(t1bTutorLimits(ok).map((l) => l.budget)).toEqual([20, 60, 10, 40, 100, 250, 150, 400, 100]);
    expect(limitFailures(t1bTutorLimits({ ...ok, searchMaterialsMainP95: 120, paragraphChipOtherTabP95: 800 }))).toEqual([]);
    expect(limitFailures(t1bTutorLimits({ ...ok, searchMaterialsMainP95: 121, regionToThumbP95: 501 }))).toHaveLength(2);
  });
  it('judges only the lines a test measured', () => {
    expect(t1bTutorLimits({ checkMainP95: 21, regionToThumbP95: 100 }).map((l) => [l.budget, l.value])).toEqual([[10, 21], [250, 100]]);
    expect(t1bTutorLimits({})).toEqual([]);
  });
  it('names the palette and picker lines', () => {
    expect(t1bPaletteLimits({ sessionsPaintP95: 80, sessionsSearchMainP95: 30, pickerPaintP95: 50 }).map((l) => l.budget)).toEqual([80, 30, 50]);
    expect(limitFailures(t1bPaletteLimits({ sessionsPaintP95: 161, sessionsSearchMainP95: 60, pickerPaintP95: 101 })).map((f) => f.split(':')[0])).toEqual([
      'palette input → session group drawn p95 (10,000 sessions)',
      '@ picker input → list drawn p95 (10,000 items)',
    ]);
  });
});

describe('the M9a lines (spec 19)', () => {
  const all = Object.fromEntries(Object.entries(M9A_BUDGET_MS).map(([k, v]) => [k, v])) as Record<keyof typeof M9A_BUDGET_MS, number>;
  it('names the fifteen lines with the spec\'s budgets', () => {
    expect(m9aLimits(all).map((l) => l.budget)).toEqual([50, 16.7, 100, 150, 20, 20, 120, 100, 16, 16.7, 100, 16.7, 50, 100, 200]);
  });
  it('passes at twice the budget and fails above it, naming the line', () => {
    expect(limitFailures(m9aLimits(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v * 2])) as typeof all))).toEqual([]);
    expect(limitFailures(m9aLimits({ ...all, penReactionP95: 100.1, extractLongestFrame: 201 })).map((f) => f.split(':')[0])).toEqual([
      'AC17 pen input → drawn on screen p95 (60 Hz pointer, 20 strokes × 300 points, paper-100.pdf, 1440 × 900)',
      'AC17 longest frame of the same pen input while big-1000.pdf is extracted',
    ]);
  });
  it('judges the frame-gap lines in whole frames: two frames pass, three fail, and the ms value stays in the line', () => {
    expect(wholeFrames(33.3)).toBe(2);
    expect(wholeFrames(33.4)).toBe(2);
    expect(wholeFrames(50)).toBe(3);
    expect(limitFailures(m9aLimits({ zoomFrameP95: 33.3, extractFrameP95: 33.4, paneScrollFrameP95: 16.7 }))).toEqual([]);
    expect(limitFailures(m9aLimits({ zoomFrameP95: 50 }))).toEqual(['frame gap p95 during a ⌘+ zoom on a page with 200 strokes, less the same zoom on a page with none (the pdf.js draw is the page\'s, not the strokes\'): 50 ms is 3 frames against the Linux CI limit of 2 frames (budget 16.7 ms)']);
    expect(limitFailures(m9aLimits({ zoomFrameP95: 41.6 }))).toEqual([]); // 2.5 frames round to 2
    expect(limitFailures(m9aLimits({ zoomFrameP95: 42 }))).toHaveLength(1); // 2.52 round to 3
    expect(limitFailures(m9aLimits({ extractLongestFrame: 200 }))).toEqual([]); // the longest frame stays in ms
    expect(limitFailures(m9aLimits({ extractLongestFrame: 201 }))).toHaveLength(1);
  });
  it('judges only the lines a test measured', () => {
    expect(m9aLimits({ listMain: 130 }).map((l) => [l.budget, l.value])).toEqual([[120, 130]]);
    expect(m9aLimits({})).toEqual([]);
  });
});

describe('the M9b lines (spec 19)', () => {
  it('names the two lines with the spec\'s budgets: propose in main 10 ms, the accept to its mark and row 150 ms', () => {
    expect(M9B_BUDGET_MS).toEqual({ proposeMainP95: 10, acceptToMarkP95: 150 });
    expect(m9bLimits({ proposeMainP95: 3, acceptToMarkP95: 40 }).map((l) => [l.budget, l.value])).toEqual([[10, 3], [150, 40]]);
  });
  it('makes a line only of a value given', () => {
    expect(m9bLimits({ acceptToMarkP95: 90 }).map((l) => [l.budget, l.value])).toEqual([[150, 90]]);
    expect(m9bLimits({ proposeMainP95: 4 }).map((l) => [l.budget, l.value])).toEqual([[10, 4]]);
    expect(m9bLimits({})).toEqual([]);
  });
  it('passes at twice the budget and fails above it, naming the line, its value and both numbers', () => {
    expect(limitFailures(m9bLimits({ proposeMainP95: 20, acceptToMarkP95: 300 }))).toEqual([]);
    expect(limitFailures(m9bLimits({ proposeMainP95: 20.1, acceptToMarkP95: 300 }))).toEqual([
      'propose in main p95 (checks and the place verified against the turn\'s reads, the row written; the fake agent\'s propose script, 20 turns): 20.1 ms against the Linux CI limit 20 ms (budget 10 ms)',
    ]);
    expect(limitFailures(m9bLimits({ proposeMainP95: 9, acceptToMarkP95: 301 })).map((f) => f.split(':')[0])).toEqual([
      '노트로 저장 pressed → the note\'s mark on its page and its row in the 필기 칸 drawn p95 (20 note cards, paragraphs.pdf)',
    ]);
  });
  it('is judged in ms, not in frames: the accept is a page time, not a frame gap', () => {
    expect(m9bLimits({ acceptToMarkP95: 160 })[0]).not.toHaveProperty('frames');
  });
});
