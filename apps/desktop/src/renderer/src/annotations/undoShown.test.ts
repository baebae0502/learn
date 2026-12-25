import { describe, expect, it, vi } from 'vitest';
import { runAnnotationUndo } from './undoShown';

const focus = { id: 'a1', pageIndex: 2, atMs: null };
const deps = (over: Partial<Parameters<typeof runAnnotationUndo>[1]> = {}) => ({
  itemId: 'item-1' as string | null,
  trashed: false,
  step: vi.fn((_a: 'undo' | 'redo', _id: string) => focus as typeof focus | null),
  follow: vi.fn(),
  flash: vi.fn(),
  ...over,
});

describe('runAnnotationUndo: ⌘Z and ⇧⌘Z on the shown item', () => {
  it('takes the shown item\'s newest step, follows it and rings what it left', () => {
    const d = deps();
    runAnnotationUndo('undo', d);
    expect(d.step).toHaveBeenCalledWith('undo', 'item-1');
    expect(d.follow).toHaveBeenCalledWith(focus);
    expect(d.flash).toHaveBeenCalledWith(['a1']);
  });

  it('a step of several annotations rings every one of them (an eraser drag, a selection over two pages)', () => {
    const d = deps({ step: vi.fn(() => ({ ...focus, ids: ['a1', 'a2', 'a3'] })) });
    runAnnotationUndo('redo', d);
    expect(d.flash).toHaveBeenCalledWith(['a1', 'a2', 'a3']);
  });

  it('an item in the trash takes no step either way: the store is not asked and nothing moves', () => {
    for (const action of ['undo', 'redo'] as const) {
      const d = deps({ trashed: true });
      runAnnotationUndo(action, d);
      expect(d.step).not.toHaveBeenCalled();
      expect(d.follow).not.toHaveBeenCalled();
      expect(d.flash).not.toHaveBeenCalled();
    }
  });

  it('no shown item, or no step left: nothing moves', () => {
    const none = deps({ itemId: null });
    runAnnotationUndo('redo', none);
    expect(none.step).not.toHaveBeenCalled();
    const empty = deps({ step: vi.fn(() => null) });
    runAnnotationUndo('undo', empty);
    expect(empty.follow).not.toHaveBeenCalled();
    expect(empty.flash).not.toHaveBeenCalled();
  });
});
