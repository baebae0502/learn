import { describe, expect, it, vi } from 'vitest';
import { followUndo } from './followUndo';

const at = (focus: { pageIndex: number | null; atMs: number | null }) => ({ id: 'a', ...focus });

describe('followUndo: the reader goes where the undone step was', () => {
  it('a PDF goes to the step\'s page when it is not the one shown (1-based), and stays when it is', () => {
    const jumpToPage = vi.fn();
    followUndo(at({ pageIndex: 4, atMs: null }), { pageNumber: 2, jumpToPage });
    expect(jumpToPage).toHaveBeenCalledWith(5);
    jumpToPage.mockClear();
    followUndo(at({ pageIndex: 1, atMs: null }), { pageNumber: 2, jumpToPage });
    expect(jumpToPage).not.toHaveBeenCalled();
  });
  it('a time reader seeks to the step\'s time when the playhead is not there', () => {
    const seekTo = vi.fn();
    followUndo(at({ pageIndex: null, atMs: 12_000 }), { timeMs: 3_000, seekTo });
    expect(seekTo).toHaveBeenCalledWith(12_000);
    seekTo.mockClear();
    followUndo(at({ pageIndex: null, atMs: 3_000 }), { timeMs: 3_000, seekTo });
    expect(seekTo).not.toHaveBeenCalled();
  });
  it('no handle (nothing open) or no place in the step: nothing moves', () => {
    expect(() => followUndo(at({ pageIndex: 1, atMs: null }), {})).not.toThrow();
    const jumpToPage = vi.fn();
    followUndo(at({ pageIndex: null, atMs: null }), { pageNumber: 1, jumpToPage });
    expect(jumpToPage).not.toHaveBeenCalled();
  });
});
