import { describe, expect, it } from 'vitest';
import { HYSTERESIS, stateWordsFit, type FootMeasure } from './agentFit';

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
