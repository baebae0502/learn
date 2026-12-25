import { describe, expect, it, vi } from 'vitest';
import type { AnnotationOp, AnnotationType } from '@learn/domain';
import { createSearchWords, touchesSearchText } from './searchWords';

const rec = (type: AnnotationType, body: unknown) => ({ type, body }) as never;
const known: Record<string, ReturnType<typeof rec>> = {
  ink1: rec('ink', { points: [0, 0, 1, 1], size: 2 }),
  note1: rec('note', { text: '글' }),
  hl1: rec('highlight', { comment: '' }),
  hl2: rec('highlight', { comment: '주석' }),
  // The store has applied the edit before the save is sent: the record already holds the emptied body (the pre-edit text is gone).
  emptied: rec('note', { text: '' }),
  emptiedHl: rec('highlight', { comment: '' }),
};
const recordOf = (id: string) => known[id];
const create = (type: AnnotationType, body: unknown): AnnotationOp => ({ op: 'create', annotation: { id: 'x', type, color: 1, anchor: {} as never, body } });

describe('which saves can change what the body search finds (review I2)', () => {
  it('a stroke, a colour change and an empty comment change nothing', () => {
    expect(touchesSearchText([create('ink', { points: [0, 0, 1, 1], size: 2 })], recordOf)).toBe(false);
    expect(touchesSearchText([create('highlight', { comment: '' })], recordOf)).toBe(false);
    expect(touchesSearchText([{ op: 'update', id: 'note1', expectedVersion: 1, color: 3 }], recordOf)).toBe(false);
    expect(touchesSearchText([{ op: 'update', id: 'ink1', expectedVersion: 1, body: { points: [0, 0, 2, 2], size: 2 } }], recordOf)).toBe(false);
    expect(touchesSearchText([{ op: 'delete', id: 'ink1', expectedVersion: 1 }, { op: 'delete', id: 'hl1', expectedVersion: 1 }], recordOf)).toBe(false);
  });
  it('a note text made, changed, emptied, deleted or restored does', () => {
    expect(touchesSearchText([create('note', { text: '새 글' })], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'update', id: 'note1', expectedVersion: 1, body: { text: '고침' } }], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'update', id: 'hl2', expectedVersion: 1, body: { comment: '' } }], recordOf)).toBe(true);
    // Emptied: the record is read after the optimistic edit, so old and new bodies are both empty and the update still counts.
    expect(touchesSearchText([{ op: 'update', id: 'emptied', expectedVersion: 1, body: { text: '' } }], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'update', id: 'emptiedHl', expectedVersion: 1, body: { comment: '' } }], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'delete', id: 'note1', expectedVersion: 1 }], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'restore', id: 'hl2', expectedVersion: 2 }], recordOf)).toBe(true);
    expect(touchesSearchText([{ op: 'delete', id: 'unknown', expectedVersion: 1 }], recordOf)).toBe(true);
  });
});

describe('the invalidation of the search answers', () => {
  function clock() {
    let timer: (() => void) | null = null;
    const invalidate = vi.fn();
    const words = createSearchWords({ invalidate, setTimer: (fn) => ((timer = fn), 1), clearTimer: () => (timer = null), ms: 300 });
    return { words, invalidate, fire: () => { const fn = timer; timer = null; fn?.(); } };
  }
  it('a stroke save does not invalidate; note-text saves in a burst invalidate once', () => {
    const c = clock();
    c.words.saved([create('ink', { points: [0, 0, 1, 1], size: 2 })], recordOf);
    c.fire();
    expect(c.invalidate).not.toHaveBeenCalled();
    c.words.saved([create('note', { text: 'a' })], recordOf);
    c.words.saved([create('note', { text: 'b' })], recordOf);
    c.words.changedElsewhere();
    expect(c.invalidate).not.toHaveBeenCalled();
    c.fire();
    c.fire();
    expect(c.invalidate).toHaveBeenCalledTimes(1);
  });
});
