import { describe, expect, it } from 'vitest';
import { MIN_SIDE_PX, isChoice, visibleOf } from './regionArea';

const stage = { left: 0, top: 100, right: 800, bottom: 700 };
const FLOOR = 132; // the guide bar's bottom: its 32 px under the stage's top

describe('isChoice (spec 4.2: both sides 16 CSS px or more)', () => {
  it('takes 16 and more, refuses 15.9 in either side', () => {
    expect(MIN_SIDE_PX).toBe(16);
    expect(isChoice(16, 16)).toBe(true);
    expect(isChoice(300, 400)).toBe(true);
    expect(isChoice(15.9, 400)).toBe(false);
    expect(isChoice(400, 15.9)).toBe(false);
    expect(isChoice(0, 0)).toBe(false);
  });
});

describe('visibleOf: what ↩ takes is below the guide bar (critique 1)', () => {
  it('mid-document the page is cut at the bar\'s bottom, not at the stage\'s top', () => {
    // The page began 400 px above the stage's top and runs on below it.
    expect(visibleOf({ left: 20, top: -300, width: 760, height: 1000 }, stage, FLOOR)).toEqual({ l: 20, r: 780, t: FLOOR, b: 700 });
  });
  it('a page whose top edge stands under the bar keeps that edge, so a fitted page is whole (the positive control)', () => {
    expect(visibleOf({ left: 20, top: 108, width: 760, height: 560 }, stage, FLOOR)).toEqual({ l: 20, r: 780, t: 108, b: 668 });
    // A page whose edge is already below the bar is cut by nothing.
    expect(visibleOf({ left: 20, top: 140, width: 760, height: 400 }, stage, FLOOR)).toEqual({ l: 20, r: 780, t: 140, b: 540 });
  });
  it('a page that began above the stage and whose bottom is under the bar shows nothing; one cut by the stage\'s sides is cut to them', () => {
    expect(visibleOf({ left: 20, top: -500, width: 760, height: 600 }, stage, FLOOR)).toBeNull();
    expect(visibleOf({ left: -100, top: 140, width: 1000, height: 100 }, stage, FLOOR)).toEqual({ l: 0, r: 800, t: 140, b: 240 });
  });
  it('a sliver of the page at the stage\'s foot is no choice', () => {
    const v = visibleOf({ left: 20, top: 690, width: 760, height: 600 }, stage, FLOOR)!;
    expect(isChoice(v.r - v.l, v.b - v.t)).toBe(false);
  });
});
