import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnotateTab } from '../../annotations/annotateTab';
import { createVideoStore } from './videoStore';
import { flashMemo } from './memoFlash';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the flash of an undone or redone memo (spec 7.5)', () => {
  it('rings the memo for 1.5 s and makes it the selected one', () => {
    const video = createVideoStore();
    const annotate = createAnnotateTab();
    flashMemo(video, annotate, ['m1']);
    expect(video.getState().memos.flash).toBe('m1');
    expect(annotate.getState().selected).toBe('m1');
    vi.advanceTimersByTime(1_499);
    expect(video.getState().memos.flash).toBe('m1');
    vi.advanceTimersByTime(2);
    expect(video.getState().memos.flash).toBeNull();
  });
  it('a second flash restarts the time and an older timer does not end it', () => {
    const video = createVideoStore();
    const annotate = createAnnotateTab();
    flashMemo(video, annotate, ['a']);
    vi.advanceTimersByTime(1_000);
    flashMemo(video, annotate, ['b']);
    vi.advanceTimersByTime(700);
    expect(video.getState().memos.flash).toBe('b');
    vi.advanceTimersByTime(900);
    expect(video.getState().memos.flash).toBeNull();
  });
  it('an undo that took the memo away rings and selects nothing, and lets go of its selection and pop-over', () => {
    const video = createVideoStore();
    const annotate = createAnnotateTab();
    annotate.getState().patch({ selected: 'gone', popover: 'gone' });
    flashMemo(video, annotate, ['gone'], () => false);
    expect(video.getState().memos.flash).toBeNull();
    expect(annotate.getState().selected).toBeNull();
    expect(annotate.getState().popover).toBeNull();
  });
  it('leaves another memo\'s selection alone and ends an earlier flash', () => {
    const video = createVideoStore();
    const annotate = createAnnotateTab();
    flashMemo(video, annotate, ['a']);
    annotate.getState().patch({ selected: 'b' });
    flashMemo(video, annotate, ['gone'], (id) => id !== 'gone');
    expect(annotate.getState().selected).toBe('b');
    expect(video.getState().memos.flash).toBeNull();
    vi.advanceTimersByTime(5_000);
    expect(video.getState().memos.flash).toBeNull();
  });
  it('the card being drawn on rings but is not selected (esc stays tool, then drawing)', () => {
    const video = createVideoStore();
    const annotate = createAnnotateTab();
    annotate.getState().patch({ frameDrawing: 'card', tool: 'pen' });
    flashMemo(video, annotate, ['card']);
    expect(video.getState().memos.flash).toBe('card');
    expect(annotate.getState().selected).toBeNull();
  });
});
