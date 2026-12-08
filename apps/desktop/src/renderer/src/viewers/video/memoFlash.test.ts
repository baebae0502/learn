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
});
