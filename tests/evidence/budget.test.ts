// V/budget.test.ts
import { describe, expect, it } from 'vitest';
import { limitFailures, tutorTimeLimits, videoLimits, videoTutorLimits } from './budget';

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
  const ok = { readTranscriptMainP95: 20, timeCheckMainP95: 10, frameThumbP95: 150, frameSendP95: 100, frameAskMainP95: 30 };
  it('names each measurement with its budget and fails only beyond twice it', () => {
    expect(tutorTimeLimits(ok).map((l) => l.budget)).toEqual([20, 10, 150, 100, 30]);
    expect(limitFailures(tutorTimeLimits({ ...ok, readTranscriptMainP95: 41, timeCheckMainP95: 21 })).map((f) => f.split(':')[0])).toEqual([
      'read_transcript in main p95 (400 cues, 24,000 characters, the real database)',
      'the turn end\'s time check in main p95 (400 cues, 2 citations)',
    ]);
    expect(limitFailures(tutorTimeLimits({ ...ok, frameThumbP95: 300, frameSendP95: 200, frameAskMainP95: 60 }))).toEqual([]);
  });
  it('holds the transcript lines with the tutor open to one frame, failing beyond two', () => {
    expect(limitFailures(videoTutorLimits({ transcriptScrollTutorP95: 33.4, playingFollowTutorP95: 16.7 }))).toEqual([]);
    expect(limitFailures(videoTutorLimits({ transcriptScrollTutorP95: 16.7, playingFollowTutorP95: 33.5 }))).toHaveLength(1);
  });
});
