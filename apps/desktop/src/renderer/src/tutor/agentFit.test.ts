import { describe, expect, it } from 'vitest';
import { HYSTERESIS, stateWordsFit, statusFits, type FootMeasure, type StatusMeasure } from './agentFit';

// Foot 300: others 28 + 28 + 36 and a spacer, 4 gaps of 8: the button has 300 - 92 - 32 = 176 for its 100 base and the words.
const foot = (over: Partial<FootMeasure> = {}): FootMeasure => ({ footWidth: 300, otherWidths: [28, 28, 0, 36], gap: 8, baseWidth: 100, stateWidth: 70, shown: true, ...over });

describe('whether the agent state words fit', () => {
  it('fit while the room is as wide as they are, and not when it is narrower', () => {
    expect(stateWordsFit(foot({ stateWidth: 76, shown: true }))).toBe(true);
    expect(stateWordsFit(foot({ stateWidth: 77, shown: true }))).toBe(false);
  });
  it('wider words need a wider foot', () => {
    expect(stateWordsFit(foot({ stateWidth: 90 }))).toBe(false);
    expect(stateWordsFit(foot({ stateWidth: 90, footWidth: 330 }))).toBe(true);
  });
  it('shown words are never cut: they go as soon as they miss; hidden words return only with HYSTERESIS px to spare', () => {
    expect(stateWordsFit(foot({ stateWidth: 77, shown: true }))).toBe(false);
    expect(stateWordsFit(foot({ stateWidth: 76, shown: false }))).toBe(false);
    expect(stateWordsFit(foot({ stateWidth: 76 - HYSTERESIS, shown: false }))).toBe(true);
    expect(stateWordsFit(foot({ stateWidth: 76 - HYSTERESIS + 1, shown: false }))).toBe(false);
  });
  it('a foot with more items has less room', () => {
    expect(stateWordsFit(foot({ stateWidth: 70, otherWidths: [28, 28, 0, 36, 28] }))).toBe(false);
  });
});

// "답하는 중…" (design-spec 6 튜터 입력창): foot 300 holds @ 28, the region button 28, the agent button 120 at its full width, a spacer and 중지 60;
// five gaps of 8 between six items leave 300 - 236 - 40 = 24 for the status.
const status = (over: Partial<StatusMeasure> = {}): StatusMeasure => ({ footWidth: 300, otherWidths: [28, 28, 120, 0, 60], gap: 8, statusWidth: 24, shown: true, ...over });

describe('whether the status of the moment fits the foot whole', () => {
  it('fits while the foot holds it beside the others at their full widths, and not a pixel narrower', () => {
    expect(statusFits(status({ statusWidth: 24 }))).toBe(true);
    expect(statusFits(status({ statusWidth: 25 }))).toBe(false);
  });
  it('the mockup\'s measure: a 316 px line fits 335 (380) and steps aside at 299 (344) and 275 (320)', () => {
    const line = (footWidth: number) => statusFits({ footWidth, otherWidths: [28, 28, 98, 0, 62], gap: 8, statusWidth: 316 - 216 - 40, shown: true });
    expect([line(335), line(316), line(315), line(299), line(275)]).toEqual([true, true, false, false, false]);
  });
  it('a status that stepped aside comes back only with HYSTERESIS px to spare, so a foot at the edge settles', () => {
    expect(statusFits(status({ statusWidth: 24, shown: false }))).toBe(false);
    expect(statusFits(status({ statusWidth: 24 - HYSTERESIS, shown: false }))).toBe(true);
  });
});
