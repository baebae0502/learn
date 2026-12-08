import { describe, expect, it } from 'vitest';
import { attachTargetOf, markRange, runToAttach } from './transcriptMarks';

type Run = { from: number; to: number } | null;
const down = (m: Run, cursor: number, count = 200): Run => markRange(m, cursor, { by: 1 }, count);
const up = (m: Run, cursor: number, count = 200): Run => markRange(m, cursor, { by: -1 }, count);

describe('markRange (spec 3.4: ⇧↑ ⇧↓ from the cursor row, ⇧-click to a row)', () => {
  it('three ⇧↓ from cursor 5 mark 5–8, and one ⇧↑ then takes the end back to 7', () => {
    let m: Run = null;
    for (let i = 0; i < 3; i += 1) m = down(m, 5);
    expect(m).toEqual({ from: 5, to: 8 });
    expect(up(m, 5)).toEqual({ from: 5, to: 7 });
  });
  it('⇧↑ from nothing marks the row above and the cursor row: 4–5', () => {
    expect(up(null, 5)).toEqual({ from: 4, to: 5 });
    expect(up(up(null, 5), 5)).toEqual({ from: 3, to: 5 });
  });
  it('the run that shrinks back to the cursor row is that one row, never an inverted run', () => {
    expect(up(down(null, 5), 5)).toEqual({ from: 5, to: 5 });
    expect(down(up(null, 5), 5)).toEqual({ from: 5, to: 5 });
  });
  it('the ends of the list stop it: no row before 0, none after the last', () => {
    expect(up(null, 0)).toEqual({ from: 0, to: 0 });
    expect(down(down(down(null, 5, 7), 5, 7), 5, 7)).toEqual({ from: 5, to: 6 });
  });
  it('⇧-click goes from the cursor row to the row pressed, either way, and stops at 60 rows', () => {
    expect(markRange(null, 5, { to: 9 }, 200)).toEqual({ from: 5, to: 9 });
    expect(markRange(null, 9, { to: 5 }, 200)).toEqual({ from: 5, to: 9 });
    expect(markRange(null, 5, { to: 70 }, 200)).toEqual({ from: 5, to: 64 });
    expect(markRange(null, 100, { to: 20 }, 200)).toEqual({ from: 41, to: 100 });
    expect(markRange(null, 5, { to: 500 }, 12)).toEqual({ from: 5, to: 11 });
  });
  it('⇧↓ stops at 60 rows (positive control: the sixtieth row is reached)', () => {
    let m: Run = null;
    for (let i = 0; i < 59; i += 1) m = down(m, 0);
    expect(m).toEqual({ from: 0, to: 59 });
    expect(down(m, 0)).toEqual({ from: 0, to: 59 });
  });
  it('a mark the cursor has left starts again from the cursor row', () => {
    expect(down({ from: 2, to: 4 }, 10)).toEqual({ from: 10, to: 11 });
  });
});

describe('attachTargetOf (spec 3.6)', () => {
  const base = { media: 'video' as const, listFocused: false, marked: false, cueNow: false };
  it('is cues with the list focused or a mark, in a video and in an audio', () => {
    expect(attachTargetOf({ ...base, listFocused: true })).toBe('cues');
    expect(attachTargetOf({ ...base, marked: true })).toBe('cues');
    expect(attachTargetOf({ ...base, media: 'audio', listFocused: true })).toBe('cues');
    expect(attachTargetOf({ ...base, media: 'audio', marked: true })).toBe('cues');
  });
  it('is the frame for any other video, whether or not a cue is on', () => {
    expect(attachTargetOf(base)).toBe('frame');
    expect(attachTargetOf({ ...base, cueNow: true })).toBe('frame');
  });
  it('is the sentence now for an audio with a cue on, and nothing for an audio without', () => {
    expect(attachTargetOf({ ...base, media: 'audio', cueNow: true })).toBe('cueNow');
    expect(attachTargetOf({ ...base, media: 'audio' })).toBeUndefined();
  });
});

describe('runToAttach (spec 3.4: the mark, else the cursor row, else the sentence now)', () => {
  const none = { marked: null, cursor: -1, active: null, nearest: 3, count: 10 };
  it('takes the mark first, then the cursor row, then the sentences on, then the nearest', () => {
    expect(runToAttach({ ...none, marked: { from: 2, to: 4 }, cursor: 7, active: { from: 1, to: 1 } })).toEqual({ from: 2, to: 4 });
    expect(runToAttach({ ...none, cursor: 7, active: { from: 1, to: 1 } })).toEqual({ from: 7, to: 7 });
    expect(runToAttach({ ...none, active: { from: 1, to: 2 } })).toEqual({ from: 1, to: 2 });
    expect(runToAttach(none)).toEqual({ from: 3, to: 3 });
  });
  it('keeps to the list and to 60 rows, and has nothing for no cues', () => {
    expect(runToAttach({ ...none, active: { from: 0, to: 9 }, count: 3 })).toEqual({ from: 0, to: 2 });
    expect(runToAttach({ ...none, active: { from: 5, to: 400 }, count: 500 })).toEqual({ from: 5, to: 64 });
    expect(runToAttach({ ...none, nearest: -1 })).toEqual({ from: 0, to: 0 });
    expect(runToAttach({ ...none, count: 0 })).toBeNull();
  });
});
