import { describe, expect, it, vi } from 'vitest';
import type { SourceChip } from '@learn/domain';
import { pageSourceState, timeSourceState } from './citeState';

const source = (over: Partial<SourceChip> = {}): SourceChip => ({ pageIndex: null, atMs: 4000, startMs: 4000, frame: false, label: '0:04', anchorId: 'a1', revisionId: 'r1', quote: null, key: 'A', para: null, paragraph: null, ...over });
const target = () => ({ revisionId: 'r1' as string | null, go: vi.fn(), goRegion: vi.fn(), goTime: vi.fn() });

describe('a time source\'s chip', () => {
  it('goes to its cue\'s start in its revision when the anchor is there and the revision is the open one', () => {
    const t = target();
    const state = timeSourceState(source(), t);
    expect(state.kind).toBe('go');
    if (state.kind === 'go') state.onPress();
    expect(t.goTime).toHaveBeenCalledWith(4000, 'r1');
  });
  it('is lost — and presses nothing — without an anchor, without a start, or in another revision', () => {
    for (const over of [{ anchorId: null }, { startMs: null }, { revisionId: 'r0' }, { revisionId: null }]) {
      const t = target();
      expect(timeSourceState(source(over), t), JSON.stringify(over)).toEqual({ kind: 'lost' });
      expect(t.goTime).not.toHaveBeenCalled();
    }
  });
  it('the page source behaves the same way for pages', () => {
    const t = target();
    const state = pageSourceState(source({ pageIndex: 41, startMs: null, atMs: null }), t, 'k');
    if (state.kind === 'go') state.onPress();
    expect(t.go).toHaveBeenCalledWith(41, 'k', 'r1');
    expect(pageSourceState(source({ pageIndex: 41, anchorId: null }), t, 'k')).toEqual({ kind: 'lost' });
  });
});
