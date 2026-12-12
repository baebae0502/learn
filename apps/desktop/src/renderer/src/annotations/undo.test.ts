import { describe, expect, it } from 'vitest';
import { EMPTY_STACKS, inverseOf, popRedo, popUndo, pushStep, type UndoStep } from './undo';
import { check, highlight, uid } from './testkit';
import type { PendingOp } from './saveQueue';

const focus = (id: string, pageIndex: number | null = 0) => ({ id, pageIndex, atMs: null });
const step = (id: string, tag: string, key?: string): UndoStep => ({
  forward: [{ kind: 'update', id, color: 2 }], inverse: [{ kind: 'update', id, color: 1 }], focus: focus(id), ...(key ? { key } : {}), ...({ tag } as object),
});

describe('inverseOf', () => {
  it('a create is undone by a delete, and a delete by a restore, and back', () => {
    const r = highlight();
    expect(inverseOf({ kind: 'create', record: r }, undefined)).toEqual({ kind: 'delete', id: r.id });
    expect(inverseOf({ kind: 'delete', id: r.id }, r)).toEqual({ kind: 'restore', id: r.id });
    expect(inverseOf({ kind: 'restore', id: r.id }, r)).toEqual({ kind: 'delete', id: r.id });
  });

  it('an update is undone by an update of the same fields to what they were', () => {
    const r = highlight({ color: 3, comment: 'old' });
    expect(inverseOf({ kind: 'update', id: r.id, color: 5 }, r)).toEqual({ kind: 'update', id: r.id, color: 3 });
    expect(inverseOf({ kind: 'update', id: r.id, body: { comment: 'new' } }, r)).toEqual({ kind: 'update', id: r.id, body: { comment: 'old' } });
    expect(inverseOf({ kind: 'update', id: r.id, color: 5, body: { comment: 'new' } }, r)).toEqual({ kind: 'update', id: r.id, color: 3, body: { comment: 'old' } });
  });
});

describe('the stacks', () => {
  it('create, update, delete, a colour and a many-page bundle undo and redo, newest first', () => {
    const a = highlight();
    const pages = [highlight({ page: 0 }), highlight({ page: 1 })];
    const steps: UndoStep[] = [
      { forward: [{ kind: 'create', record: a }], inverse: [{ kind: 'delete', id: a.id }], focus: focus(a.id) },
      { forward: [{ kind: 'update', id: a.id, body: { comment: 'x' } }], inverse: [{ kind: 'update', id: a.id, body: { comment: '' } }], focus: focus(a.id) },
      { forward: [{ kind: 'update', id: a.id, color: 4 }], inverse: [{ kind: 'update', id: a.id, color: 1 }], focus: focus(a.id) },
      { forward: [{ kind: 'delete', id: a.id }], inverse: [{ kind: 'restore', id: a.id }], focus: focus(a.id) },
      { forward: pages.map((r): PendingOp => ({ kind: 'create', record: r })), inverse: pages.map((r): PendingOp => ({ kind: 'delete', id: r.id })), focus: focus(pages[0]!.id, 0) },
    ];
    let s = EMPTY_STACKS;
    for (const st of steps) s = pushStep(s, st);
    expect(s.undo).toHaveLength(5);
    const undone: UndoStep[] = [];
    for (let i = 0; i < 5; i++) {
      const p = popUndo(s)!;
      s = p.stacks;
      undone.push(p.step);
    }
    expect(undone).toEqual([...steps].reverse());
    expect(popUndo(s)).toBeNull();
    expect(s.redo).toHaveLength(5);
    const redone: UndoStep[] = [];
    for (let i = 0; i < 5; i++) {
      const p = popRedo(s)!;
      s = p.stacks;
      redone.push(p.step);
    }
    expect(redone).toEqual(steps);
    expect(popRedo(s)).toBeNull();
    expect(s.undo).toHaveLength(5);
    expect(s.redo).toHaveLength(0);
  });

  it('a 201st step drops the oldest: the depth is 200', () => {
    let s = EMPTY_STACKS;
    for (let i = 0; i < 201; i++) s = pushStep(s, { ...step(uid(1), String(i)), forward: [{ kind: 'delete', id: String(i) }] });
    expect(s.undo).toHaveLength(200);
    expect(s.undo[0]!.forward[0]).toEqual({ kind: 'delete', id: '1' });
    expect(s.undo[199]!.forward[0]).toEqual({ kind: 'delete', id: '200' });
  });

  it('a new step empties redo', () => {
    let s = pushStep(EMPTY_STACKS, step(uid(), 'a'));
    s = popUndo(s)!.stacks;
    expect(s.redo).toHaveLength(1);
    s = pushStep(s, step(uid(), 'b'));
    expect(s.redo).toEqual([]);
  });

  it('three text edits with one key are one step: undo goes back to before the first, redo forward to the last', () => {
    const id = uid();
    const edit = (from: string, to: string): UndoStep => ({
      forward: [{ kind: 'update', id, body: { comment: to } }], inverse: [{ kind: 'update', id, body: { comment: from } }], focus: focus(id), key: `note:${id}`,
    });
    let s = EMPTY_STACKS;
    s = pushStep(s, edit('', 'a'));
    s = pushStep(s, edit('a', 'ab'));
    s = pushStep(s, edit('ab', 'abc'));
    expect(s.undo).toHaveLength(1);
    const step1 = s.undo[0]!;
    // Undo runs the inverses in order: the newest edit's first, the first edit's last, so the text ends as it was before the first.
    expect(step1.inverse.map((o) => (o as { body: { comment: string } }).body.comment)).toEqual(['ab', 'a', '']);
    expect(step1.forward.map((o) => (o as { body: { comment: string } }).body.comment)).toEqual(['a', 'ab', 'abc']);
    s = pushStep(s, { forward: [{ kind: 'delete', id }], inverse: [{ kind: 'restore', id }], focus: focus(id) });
    s = pushStep(s, edit('abc', 'abcd'));
    expect(s.undo).toHaveLength(3);
  });

  it('steps without a key never merge', () => {
    let s = pushStep(EMPTY_STACKS, step(uid(), 'a'));
    s = pushStep(s, step(uid(), 'b'));
    expect(s.undo).toHaveLength(2);
  });

  it('does not change what it is given', () => {
    const s = pushStep(EMPTY_STACKS, step(uid(), 'a'));
    const before = JSON.stringify(s);
    popUndo(s);
    pushStep(s, step(uid(), 'b'));
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('inverseOf a check question\'s op (spec 13.8, N40)', () => {
  it('a deleteCard is undone by a restoreCard, and back', () => {
    const c = check();
    expect(inverseOf({ kind: 'deleteCard', id: c.id }, c)).toEqual({ kind: 'restoreCard', id: c.id });
    expect(inverseOf({ kind: 'restoreCard', id: c.id }, c)).toEqual({ kind: 'deleteCard', id: c.id });
    expect(inverseOf({ kind: 'deleteCard', id: c.id }, undefined)).toEqual({ kind: 'restoreCard', id: c.id });
  });
});
