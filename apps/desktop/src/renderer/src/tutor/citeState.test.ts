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

describe('a chip of another material of the session (spec 6.9 L26)', () => {
  const other = (over: Partial<{ itemId: string | null; revisionId: string | null; state: 'active' | 'removed' | 'trashed' | 'purged' }> = {}) => ({ itemId: 'itemB' as string | null, revisionId: 'r1' as string | null, state: 'active' as const, ...over });
  const targetOf = (m = other()) => ({ ...target(), key: 'A' as const, material: () => m, goMaterial: vi.fn() });
  it('opens that material\'s tab at its page and paragraph, with no query', () => {
    const t = targetOf();
    const paragraph = { from: 4, to: 40, head: 'abc' };
    const state = pageSourceState(source({ key: 'B', pageIndex: 1, para: 0, paragraph }), t, 'k');
    expect(state.kind).toBe('go');
    if (state.kind === 'go') state.onPress();
    expect(t.goMaterial).toHaveBeenCalledWith('B', { kind: 'page', pageIndex: 1, query: '', paragraph, ring: { key: 'k', revisionId: 'r1' } });
    expect(t.go).not.toHaveBeenCalled();
  });
  it('opens a recording\'s tab at the sentence', () => {
    const t = targetOf();
    const state = timeSourceState(source({ key: 'C', startMs: 12_000 }), t);
    if (state.kind === 'go') state.onPress();
    expect(t.goMaterial).toHaveBeenCalledWith('C', { kind: 'time', startMs: 12_000, query: '', track: null, from: { revisionId: 'r1' } });
  });
  it('is not pressable when that material left, was deleted, or the source is of another revision than it was added at', () => {
    for (const m of [other({ state: 'trashed' }), other({ state: 'removed' }), other({ itemId: null, state: 'purged' }), other({ revisionId: 'r0' })]) {
      const t = targetOf(m);
      expect(pageSourceState(source({ key: 'B', pageIndex: 1 }), t, 'k'), JSON.stringify(m)).toEqual({ kind: 'lost' });
    }
    expect(pageSourceState(source({ key: 'B', pageIndex: 1, anchorId: null }), targetOf(), 'k')).toEqual({ kind: 'lost' });
  });
  it('the tab\'s own material goes here with its paragraph', () => {
    const t = targetOf();
    const paragraph = { from: 1, to: 9, head: 'h' };
    const state = pageSourceState(source({ key: 'A', pageIndex: 3, para: 1, paragraph }), t, 'k');
    if (state.kind === 'go') state.onPress();
    expect(t.go).toHaveBeenCalledWith(3, 'k', 'r1', paragraph);
    expect(t.goMaterial).not.toHaveBeenCalled();
  });
});
