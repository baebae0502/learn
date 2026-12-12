import { describe, expect, it } from 'vitest';
import { foldPending, mergePending, toWireOps, type PendingOp } from './saveQueue';
import { highlight, uid } from './testkit';

describe('mergePending', () => {
  it('a create then an update is one create with the last content', () => {
    const r = highlight({ comment: 'a' });
    const merged = mergePending([{ kind: 'create', record: r }], { kind: 'update', id: r.id, body: { comment: 'b' }, color: 3 });
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ kind: 'create', record: { id: r.id, color: 3, body: { comment: 'b' } } });
  });

  it('an update then an update is one, the later fields over the earlier', () => {
    const id = uid();
    const a: PendingOp = { kind: 'update', id, color: 2 };
    const merged = mergePending([a], { kind: 'update', id, body: { comment: 'z' } });
    expect(merged).toEqual([{ kind: 'update', id, color: 2, body: { comment: 'z' } }]);
    expect(mergePending(merged, { kind: 'update', id, color: 5 })).toEqual([{ kind: 'update', id, color: 5, body: { comment: 'z' } }]);
  });

  it('an unsent create then a delete drops both', () => {
    const r = highlight();
    const other: PendingOp = { kind: 'delete', id: uid() };
    expect(mergePending([{ kind: 'create', record: r }, other], { kind: 'delete', id: r.id })).toEqual([other]);
  });

  it('an unsent delete then a restore drops both, and the other way round', () => {
    const id = uid();
    expect(mergePending([{ kind: 'delete', id }], { kind: 'restore', id })).toEqual([]);
    expect(mergePending([{ kind: 'restore', id }], { kind: 'delete', id })).toEqual([]);
  });

  it('other pairs stay in order: an update then a delete are both sent', () => {
    const id = uid();
    const u: PendingOp = { kind: 'update', id, color: 4 };
    expect(mergePending([u], { kind: 'delete', id })).toEqual([u, { kind: 'delete', id }]);
  });

  it('only the last op of the same id is looked at; other ids are left alone', () => {
    const a = uid();
    const b = uid();
    const out = mergePending([{ kind: 'update', id: a, color: 2 }, { kind: 'update', id: b, color: 3 }], { kind: 'update', id: a, color: 6 });
    expect(out).toEqual([{ kind: 'update', id: a, color: 6 }, { kind: 'update', id: b, color: 3 }]);
  });

  it('does not change its input', () => {
    const id = uid();
    const input: PendingOp[] = [{ kind: 'update', id, color: 2 }];
    mergePending(input, { kind: 'update', id, color: 3 });
    expect(input).toEqual([{ kind: 'update', id, color: 2 }]);
  });
});

describe('toWireOps', () => {
  it('maps each kind, reading the version of every id but a create', () => {
    const r = highlight({ comment: 'hi' });
    const u = uid();
    const d = uid();
    const s = uid();
    const versions: Record<string, number> = { [u]: 4, [d]: 7, [s]: 2 };
    const wire = toWireOps(
      [{ kind: 'create', record: r }, { kind: 'update', id: u, color: 2 }, { kind: 'delete', id: d }, { kind: 'restore', id: s }],
      (id) => versions[id] ?? 0,
    );
    expect(wire).toEqual([
      { op: 'create', annotation: { id: r.id, type: 'highlight', color: r.color, anchor: r.anchor, body: { comment: 'hi' } } },
      { op: 'update', id: u, expectedVersion: 4, color: 2 },
      { op: 'delete', id: d, expectedVersion: 7 },
      { op: 'restore', id: s, expectedVersion: 2 },
    ]);
  });

  it('carries a picture, and an update carries only what it changes', () => {
    const r = highlight();
    const image = { mime: 'image/jpeg', data: 'AA==' } as never;
    const wire = toWireOps([{ kind: 'create', record: r, image }, { kind: 'update', id: uid(), body: { comment: 'x' } }], () => 1);
    expect(wire[0]).toMatchObject({ op: 'create', annotation: { image } });
    expect(wire[1]).toEqual({ op: 'update', id: expect.any(String), expectedVersion: 1, body: { comment: 'x' } });
    expect('color' in wire[1]!).toBe(false);
  });

  it('a second op on one id in a batch expects the version the first one made', () => {
    const id = uid();
    const wire = toWireOps([{ kind: 'update', id, color: 2 }, { kind: 'delete', id }], () => 3);
    expect(wire.map((w) => ('expectedVersion' in w ? w.expectedVersion : null))).toEqual([3, 4]);
    const r = highlight();
    const w2 = toWireOps([{ kind: 'create', record: r }, { kind: 'update', id: r.id, color: 2 }], () => 0);
    expect(w2[1]).toMatchObject({ expectedVersion: 1 });
  });
});

describe('foldPending (re-review N1, N2): changes as they stand now', () => {
  it('folds an unstored mark\'s edits into its create, two updates into one, and a create then a delete into nothing, keeping the rest in order', () => {
    const a = highlight({ comment: 'a' });
    const b = highlight({ version: 2 });
    const c = highlight();
    expect(foldPending([
      { kind: 'create', record: a },
      { kind: 'update', id: b.id, color: 3 },
      { kind: 'update', id: a.id, body: { comment: 'ab' } },
      { kind: 'create', record: c },
      { kind: 'update', id: b.id, body: { comment: 'b' } },
      { kind: 'delete', id: c.id },
      { kind: 'update', id: a.id, color: 6 },
    ])).toEqual([
      { kind: 'create', record: { ...a, color: 6, body: { comment: 'ab' } } },
      { kind: 'update', id: b.id, color: 3, body: { comment: 'b' } },
    ]);
    expect(foldPending([])).toEqual([]);
  });
});

describe('a check question\'s delete and its undo (spec 13.8, N40)', () => {
  it('an unsent deleteCard then a restoreCard leave nothing to send, and the other way round; a card\'s op does not fold into an annotation\'s', () => {
    const id = uid();
    expect(mergePending([{ kind: 'deleteCard', id }], { kind: 'restoreCard', id })).toEqual([]);
    expect(mergePending([{ kind: 'restoreCard', id }], { kind: 'deleteCard', id })).toEqual([]);
    const other: PendingOp = { kind: 'delete', id: uid() };
    expect(mergePending([other, { kind: 'deleteCard', id }], { kind: 'restoreCard', id })).toEqual([other]);
    // A deleteCard after a sent one's restoreCard is a new change: two of the same kind in a row stay two.
    expect(mergePending([{ kind: 'deleteCard', id }], { kind: 'deleteCard', id })).toEqual([{ kind: 'deleteCard', id }, { kind: 'deleteCard', id }]);
  });

  it('goes on the wire with the card\'s version, one higher for the second op of a batch', () => {
    const id = uid();
    expect(toWireOps([{ kind: 'deleteCard', id }], () => 1)).toEqual([{ op: 'deleteCard', id, expectedVersion: 1 }]);
    expect(toWireOps([{ kind: 'deleteCard', id }, { kind: 'restoreCard', id }], (x) => (x === id ? 4 : 0))).toEqual([
      { op: 'deleteCard', id, expectedVersion: 4 },
      { op: 'restoreCard', id, expectedVersion: 5 },
    ]);
  });
});
