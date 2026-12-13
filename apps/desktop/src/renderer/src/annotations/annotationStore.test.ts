import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { annotationsApplyInput, type AnnotationOp, type AnnotationRecord, type AnnotationsApplied, type AnnotationsApplyInput, type AnnotationsList, type CardRecord, type ErrorCode } from '@learn/domain';
import { bindAnnotationEvents, createAnnotationsStore, failureKind, hasRoom, organizeAfter, threadsAfterSave, touchesSavedProposals, type AnnotationNotice, type AnnotationsDeps, type ItemAnnotations } from './annotationStore';
import { check, frame, highlight, ITEM, memo, uid } from './testkit';

type ApplyInput = Parameters<AnnotationsDeps['apply']>[0];
class Fail extends Error { constructor(readonly code: ErrorCode) { super(code); } }

function setup(initial: AnnotationRecord[] = [], o: { persist?: boolean; cards?: CardRecord[] } = {}) {
  let ids = 1000;
  let now = 5_000;
  const applied: ApplyInput[] = [];
  const notices: Array<[string, AnnotationNotice]> = [];
  const gates: Array<{ resolve(): void; reject(e: unknown): void }> = [];
  // The library's check questions keep their versions and their deletion as main's cards table does (pre-flight #2): a read lists the live ones.
  const state = { records: initial, cards: (o.cards ?? []).map((card) => ({ card, deleted: false })), gate: false, failNext: [] as ErrorCode[], lists: 0, ok: [] as ApplyInput[] };
  const deps: AnnotationsDeps = {
    list: vi.fn(async (): Promise<AnnotationsList> => {
      state.lists += 1;
      return { annotations: structuredClone(state.records), cards: structuredClone(state.cards.filter((c) => !c.deleted).map((c) => c.card)) };
    }),
    apply: vi.fn(async (input: ApplyInput): Promise<AnnotationsApplied> => {
      applied.push(structuredClone(input));
      const fail = state.failNext.shift();
      const done = (): AnnotationsApplied => ({ versions: input.ops.map((op) => ({ id: op.op === 'create' ? op.annotation.id : op.id, version: op.op === 'create' ? 1 : (op as { expectedVersion: number }).expectedVersion + 1 })) });
      if (state.gate) {
        await new Promise<void>((resolve, reject) => gates.push({ resolve, reject }));
      }
      if (fail) throw new Fail(fail);
      // As main's IPC wrapper does: an input its schema refuses (an update of version 0, say) is VALIDATION_FAILED.
      if (!annotationsApplyInput.safeParse(input).success) throw new Fail('VALIDATION_FAILED');
      // As main does (annotations-repository create): a card is refused without its picture.
      if (input.ops.some((o) => o.op === 'create' && o.annotation.type === 'frame' && o.annotation.image === undefined)) throw new Fail('VALIDATION_FAILED');
      if (o.persist) {
        state.ok.push(structuredClone(input));
        for (const op of input.ops) {
          if (op.op === 'create') state.records = [...state.records, { ...(op.annotation as unknown as AnnotationRecord), version: 1 }];
          else if (op.op === 'deleteCard' || op.op === 'restoreCard') {
            state.cards = state.cards.map((c) => (c.card.id !== op.id ? c : { card: { ...c.card, version: c.card.version + 1 }, deleted: op.op === 'deleteCard' }));
          } else state.records = state.records.map((r) => (r.id !== op.id ? r : ({ ...r, version: r.version + 1, ...(op.op === 'update' && op.body !== undefined ? { body: op.body } : {}), ...(op.op === 'update' && op.color !== undefined ? { color: op.color } : {}) } as AnnotationRecord)));
        }
      }
      return done();
    }),
    newId: () => uid((ids += 1)),
    nowIso: () => new Date((now += 1)).toISOString(),
    nowMs: () => now,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    notice: (itemId, n) => notices.push([itemId, n]),
  };
  const store = createAnnotationsStore(deps);
  return { store, deps, applied, notices, gates, state, get: () => store.getState().items[ITEM]! };
}
const flushMicro = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const focusOf = (r: AnnotationRecord) => ({ id: r.id, pageIndex: 0, atMs: null });
const NOW = { when: 'now', undo: false } as const;
const kinds = (input: ApplyInput) => input.ops.map((o: AnnotationOp) => o.op);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('act: memory first', () => {
  it('a create is in records, byPage and byTime at once; a delete moves it to the stash; a restore brings it back', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight({ page: 2 });
    const m = memo({ atMs: 500 });
    const m2 = memo({ atMs: 100 });
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }, { kind: 'create', record: m }, { kind: 'create', record: m2 }], { ...NOW, focus: focusOf(h) });
    expect(t.get().records.has(h.id)).toBe(true);
    expect(t.get().byPage.get(2)).toEqual([h.id]);
    expect(t.get().byTime).toEqual([m2.id, m.id]);
    expect(t.get().save.touched).toBe(true);
    expect(t.get().save.unsaved).toBe(3);
    t.store.getState().act(ITEM, [{ kind: 'delete', id: h.id }], { ...NOW, focus: focusOf(h) });
    expect(t.get().records.has(h.id)).toBe(false);
    expect(t.get().stash.has(h.id)).toBe(true);
    expect(t.get().byPage.get(2)).toBeUndefined();
    t.store.getState().act(ITEM, [{ kind: 'restore', id: h.id }], { ...NOW, focus: focusOf(h) });
    expect(t.get().records.has(h.id)).toBe(true);
    expect(t.get().byPage.get(2)).toEqual([h.id]);
  });

  it('an update changes the record in memory', async () => {
    const h = highlight({ version: 3 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 6, body: { comment: 'hi' } }], { ...NOW, focus: focusOf(h) });
    expect(t.get().records.get(h.id)).toMatchObject({ color: 6, body: { comment: 'hi' }, version: 3 });
  });

  it('a create that is deleted before it is sent sends nothing', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight();
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }], { when: 'debounce', undo: false, focus: focusOf(h) });
    t.store.getState().act(ITEM, [{ kind: 'delete', id: h.id }], { when: 'debounce', undo: false, focus: focusOf(h) });
    expect(t.get().save.unsaved).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.applied).toHaveLength(0);
  });

  it('a record the renderer made has no anchorId, and nothing needs one: it is sent, undone and redone without it (R-X15)', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight();
    expect(h.anchorId).toBe('');
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }], { when: 'now', undo: true, focus: focusOf(h) });
    await flushMicro();
    expect(JSON.stringify(t.applied[0])).not.toContain('anchorId');
    expect(t.store.getState().undo(ITEM)).toEqual(focusOf(h));
    await flushMicro();
    expect(kinds(t.applied[1]!)).toEqual(['delete']);
  });
});

describe('sending', () => {
  it("'now' sends in the next microtask, with the created record's content and the result's version kept", async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight({ comment: 'c' });
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }], { ...NOW, focus: focusOf(h) });
    expect(t.applied).toHaveLength(0);
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]).toMatchObject({ itemId: ITEM, ops: [{ op: 'create', annotation: { id: h.id, type: 'highlight', body: { comment: 'c' } } }] });
    expect(t.get().records.get(h.id)!.version).toBe(1);
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0, code: null });
    expect(t.get().save.savedAt).not.toBeNull();
    expect(t.get().pending).toEqual([]);
    expect(t.get().inFlight).toEqual([]);
  });

  it("'debounce' sends 500 ms after the last act", async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    const text = (comment: string) => t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, body: { comment } }], { when: 'debounce', undo: false, focus: focusOf(h) });
    text('a');
    await vi.advanceTimersByTimeAsync(400);
    text('ab');
    await vi.advanceTimersByTimeAsync(499);
    expect(t.applied).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 1, body: { comment: 'ab' } }]);
  });

  it('one call at a time: what comes while one is out waits for its answer, and takes the version it made', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    expect(t.get().inFlight).toHaveLength(1);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 3 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    expect(t.get().pending).toHaveLength(1);
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 2, color: 3 }]);
    expect(t.applied[1]!.operationId).not.toBe(t.applied[0]!.operationId);
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(t.get().records.get(h.id)!.version).toBe(3);
    expect(t.get().save.state).toBe('saved');
  });

  it('501 ops are two calls: 500, then 1 after the first is answered', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const rs = Array.from({ length: 501 }, () => highlight());
    t.state.gate = true;
    t.store.getState().act(ITEM, rs.map((record) => ({ kind: 'create' as const, record })), { ...NOW, focus: focusOf(rs[0]!) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]!.ops).toHaveLength(500);
    expect(t.get().save.unsaved).toBe(501);
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toHaveLength(1);
    expect(t.applied[1]!.ops[0]).toMatchObject({ annotation: { id: rs[500]!.id } });
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0 });
  });
});

describe('failing', () => {
  it('the first failure is sent again by itself after 2 s, byte for byte, with the same operation id', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('INTERNAL');
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    expect(t.get().save.state).toBe('saving');
    await vi.advanceTimersByTimeAsync(1_999);
    expect(t.applied).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]).toEqual(t.applied[0]);
    expect(t.get().save).toMatchObject({ state: 'saved', code: null, unsaved: 0 });
    expect(t.get().failures).toBe(0);
  });

  it('a change made while the resend waits is not put into the resend: the resend stays identical, the change goes in a call with a new id', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('INTERNAL');
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 5 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.applied).toHaveLength(3);
    expect(t.applied[1]).toEqual(t.applied[0]);
    expect(t.applied[2]!.operationId).not.toBe(t.applied[0]!.operationId);
    expect(t.applied[2]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 2, color: 5 }]);
  });

  it('every new call has a new operation id', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    for (let i = 0; i < 3; i++) {
      const r = highlight();
      t.store.getState().act(ITEM, [{ kind: 'create', record: r }], { ...NOW, focus: focusOf(r) });
      await flushMicro();
    }
    expect(new Set(t.applied.map((a) => a.operationId)).size).toBe(3);
  });

  it('the second failure is failed with its code, and nothing is sent by itself after; retry sends at once and keeps the id', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('DISK_FULL', 'DISK_FULL');
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.applied).toHaveLength(2);
    expect(t.get().save).toMatchObject({ state: 'failed', code: 'DISK_FULL', unsaved: 1 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.applied).toHaveLength(2);
    // A later change piles up; nothing is sent.
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 4 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.get().records.get(h.id)!.color).toBe(4);
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(4);
    expect(t.applied[2]).toEqual(t.applied[0]);
    expect(t.applied[3]!.operationId).not.toBe(t.applied[0]!.operationId);
    expect(t.applied[3]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 2, color: 4 }]);
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0, code: null });
  });

  it('VERSION_CONFLICT clears pending and the stacks, reads again and says "reloaded"', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { when: 'now', undo: true, focus: focusOf(h) });
    expect(t.get().stacks.undo).toHaveLength(1);
    t.state.failNext.push('VERSION_CONFLICT');
    t.state.records = [{ ...h, color: 7, version: 5 }];
    await flushMicro();
    expect(t.state.lists).toBe(2);
    expect(t.notices).toEqual([[ITEM, 'reloaded']]);
    expect(t.get().stacks).toEqual({ undo: [], redo: [] });
    expect(t.get().pending).toEqual([]);
    expect(t.get().inFlight).toEqual([]);
    expect(t.get().records.get(h.id)).toMatchObject({ color: 7, version: 5 });
    expect(t.get().save).toMatchObject({ unsaved: 0, state: 'idle' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.applied).toHaveLength(1);
  });

  it('LIMIT_REACHED reads again and says "limit"', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    t.state.failNext.push('LIMIT_REACHED');
    const r = highlight();
    t.store.getState().act(ITEM, [{ kind: 'create', record: r }], { ...NOW, focus: focusOf(r) });
    await flushMicro();
    expect(t.notices).toEqual([[ITEM, 'limit']]);
    expect(t.get().records.size).toBe(0);
  });

  it('unsavedOps names what was not written', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    t.state.failNext.push('DISK_FULL', 'DISK_FULL');
    const a = highlight();
    t.store.getState().act(ITEM, [{ kind: 'create', record: a }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    await vi.advanceTimersByTimeAsync(2_000);
    const b = highlight();
    t.store.getState().act(ITEM, [{ kind: 'create', record: b }], { ...NOW, focus: focusOf(b) });
    const ops = t.store.getState().unsavedOps(ITEM);
    expect(ops.map((o) => (o.op === 'create' ? o.annotation.id : o.id))).toEqual([a.id, b.id]);
  });
});

describe('the item\'s limit, checked before a create (final review M1)', () => {
  it('hasRoom: up to 20,000 annotations an item takes one more, not past', () => {
    const it20k = { records: { size: 20_000 } } as unknown as ItemAnnotations;
    const it19k = { records: { size: 19_999 } } as unknown as ItemAnnotations;
    expect(hasRoom(undefined)).toBe(true);
    expect(hasRoom(it19k)).toBe(true);
    expect(hasRoom(it19k, 2)).toBe(false);
    expect(hasRoom(it20k)).toBe(false);
  });

  it('a create that would pass the limit is not made: the limit is said, and the unsent changes and the stacks stay', async () => {
    const full = Array.from({ length: 20_000 }, (_, i) => highlight({ id: uid(100_000 + i), version: 1 }));
    const t = setup(full);
    await t.store.getState().load(ITEM);
    const a = full[0]!;
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 5 }], { when: 'debounce', undo: true, focus: focusOf(a) });
    const m = memo();
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], { when: 'now', undo: true, focus: focusOf(m) });
    expect(t.notices).toEqual([[ITEM, 'limit']]);
    expect(t.get().records.has(m.id)).toBe(false);
    expect(t.get().pending).toEqual([{ kind: 'update', id: a.id, color: 5 }]);
    expect(t.get().stacks.undo).toHaveLength(1);
    // A change that adds nothing goes through; with one deleted there is room again.
    t.store.getState().act(ITEM, [{ kind: 'delete', id: full[1]!.id }], { when: 'debounce', undo: true, focus: focusOf(full[1]!) });
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], { when: 'debounce', undo: true, focus: focusOf(m) });
    expect(t.get().records.has(m.id)).toBe(true);
    expect(t.notices).toHaveLength(1);
  });
});

describe('a refusal that will not pass by itself (final review I2)', () => {
  it('sorts each code: a moved version reloads, the limit says so, a bad request or a gone item is set aside, anything else is sent again', () => {
    expect(failureKind('VERSION_CONFLICT')).toBe('reload');
    expect(failureKind('LIMIT_REACHED')).toBe('limit');
    expect(failureKind('VALIDATION_FAILED')).toBe('lasting');
    expect(failureKind('NOT_FOUND')).toBe('lasting');
    for (const code of ['DISK_FULL', 'PERMISSION_DENIED', 'INTERNAL', 'LIBRARY_UNAVAILABLE'] as const) expect(failureKind(code), code).toBe('transient');
  });

  it.each(['VALIDATION_FAILED', 'NOT_FOUND'] as const)('%s: the batch is set aside, not sent again; it stays in the count and the export, the item is read again, and later changes are sent', async (code) => {
    const a = highlight({ version: 1 });
    const b = highlight({ version: 1 });
    const t = setup([a, b]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push(code);
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { comment: '거절된 글' } }], { ...NOW, focus: focusOf(a) });
    const flushed = t.store.getState().flushItem(ITEM, 3_000);
    await flushMicro();
    await expect(flushed).resolves.toBe('unsaved');
    expect(t.applied).toHaveLength(1);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1, code });
    expect(t.get().save.state).not.toBe('failed');
    expect(t.get().inFlight).toEqual([]);
    expect(t.store.getState().unsavedOps(ITEM)).toEqual(t.applied[0]!.ops);
    // Memory is what the library holds again: the refused text is not shown as if it were kept.
    expect(t.state.lists).toBe(2);
    expect(t.get().records.get(a.id)?.body).toEqual({ comment: '' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.applied).toHaveLength(1);
    // A later change is not held behind it.
    t.store.getState().act(ITEM, [{ kind: 'update', id: b.id, color: 4 }], { ...NOW, focus: focusOf(b) });
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toEqual([{ op: 'update', id: b.id, expectedVersion: 1, color: 4 }]);
    expect(t.get().save).toMatchObject({ state: 'saved', refused: 1, unsaved: 1 });
    expect(t.store.getState().unsavedOps(ITEM)).toEqual(t.applied[0]!.ops);
    // A flush still has something it could not save.
    await expect(t.store.getState().flushItem(ITEM, 3_000)).resolves.toBe('saved');
    expect(t.get().save.unsaved).toBe(1);
  });

  it('다시 시도 sends the set-aside changes once more, in a new call (main rolled the refused one back); refused again they are set aside again, stored they leave the count and the item is read again', async () => {
    const a = highlight({ version: 1 });
    const t = setup([a]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 3 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    expect(t.get().save.refused).toBe(1);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toEqual(t.applied[0]!.ops);
    expect(t.applied[1]!.operationId).not.toBe(t.applied[0]!.operationId);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.applied).toHaveLength(2);
    const lists = t.state.lists;
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(3);
    expect(t.applied[2]!.ops).toEqual(t.applied[0]!.ops);
    expect(t.get().save).toMatchObject({ state: 'saved', refused: 0, unsaved: 0 });
    expect(t.store.getState().unsavedOps(ITEM)).toEqual([]);
    expect(t.state.lists).toBe(lists + 1);
  });

  it('a set-aside batch sent again and answered with a moved version stays aside: nothing else is dropped and the stacks stay', async () => {
    const a = highlight({ version: 1 });
    const b = highlight({ version: 1 });
    const t = setup([a, b]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 3 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: b.id, color: 5 }], { when: 'now', undo: true, focus: focusOf(b) });
    await flushMicro();
    t.state.failNext.push('VERSION_CONFLICT');
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.notices).toEqual([]);
    expect(t.get().stacks.undo).toHaveLength(1);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
  });

  it('the item back from the trash sends what was set aside once more: stored, it leaves the count', async () => {
    const a = highlight({ version: 1 });
    const t = setup([a]);
    await t.store.getState().load(ITEM);
    const handlers: Record<string, (p: unknown) => void> = {};
    bindAnnotationEvents(t.store, ((name: string, cb: (p: unknown) => void) => { handlers[name] = cb; return () => undefined; }) as never);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 3 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    expect(t.get().save.refused).toBe(1);
    handlers['libraryChanged']!({ reason: 'restore', itemIds: [ITEM] });
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toEqual(t.applied[0]!.ops);
    expect(t.get().save).toMatchObject({ refused: 0, unsaved: 0, state: 'saved' });
  });

  it('N2: a mark made in a batch main refused for good, then edited, is written on 다시 시도 as one create with its latest words: nothing stays refused', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const m = memo({ text: 'first' });
    // The first call is held while the words go on, then refused for good (the item went to the trash).
    t.state.gate = true;
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'first and more' } }], NOW);
    await flushMicro();
    t.state.gate = false;
    t.gates.shift()!.resolve();
    await flushMicro();
    await vi.advanceTimersByTimeAsync(5_000);
    // The edit was not sent by itself with a version 0 (main could only refuse it): it waits with its create.
    expect(t.applied).toHaveLength(1);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.applied[1]!.ops).toMatchObject([{ op: 'create', annotation: { id: m.id, body: { text: 'first and more' } } }]);
    expect(t.applied[1]!.ops).toHaveLength(1);
    expect(t.get().save).toMatchObject({ state: 'saved', refused: 0, unsaved: 0 });
  });

  it('N2: the edit already sent with the refused create\'s successor is folded in too: refused twice, then 다시 시도 writes one create; no call ever carries a version 0', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const m = memo({ text: 'a' });
    t.state.gate = true;
    t.state.failNext.push('DISK_FULL', 'VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'ab' } }], NOW);
    await flushMicro();
    t.gates.shift()!.resolve();
    await flushMicro();
    // The transient failure's resend (R-X9: the same call) is refused for good. The third edit is made while it waits for its 2 s: once it is
    // refused the item is read again (R2-1) and memory no longer holds a mark main never stored.
    t.state.gate = false;
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'abc' } }], NOW);
    await vi.advanceTimersByTimeAsync(2_000);
    t.gates.shift()?.resolve();
    await flushMicro();
    t.store.getState().retry(ITEM);
    await flushMicro();
    const sent = t.applied.flatMap((a) => a.ops);
    expect(sent.some((o) => o.op !== 'create' && o.expectedVersion === 0)).toBe(false);
    expect(t.applied.at(-1)!.ops).toMatchObject([{ op: 'create', annotation: { id: m.id, body: { text: 'abc' } } }]);
    expect(t.get().save).toMatchObject({ state: 'saved', refused: 0, unsaved: 0 });
  });

  it('a set-aside edit of a stored mark that was changed and saved since stays aside on 다시 시도: it never writes over the newer change', async () => {
    const a = highlight({ version: 1 });
    const t = setup([a]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 3 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    expect(t.get().save.refused).toBe(1);
    // The person changes the mark again (memory was read again: version 1), and that is saved: version 2.
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 5 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    expect(t.get().records.get(a.id)?.color).toBe(5);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    expect(t.store.getState().unsavedOps(ITEM)).toEqual([{ op: 'update', id: a.id, expectedVersion: 2, color: 3 }]);
  });

  it('a reset (a moved version on a later change) keeps what was set aside', async () => {
    const a = highlight({ version: 1 });
    const b = highlight({ version: 1 });
    const t = setup([a, b]);
    await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 3 }], { ...NOW, focus: focusOf(a) });
    await flushMicro();
    t.state.failNext.push('VERSION_CONFLICT');
    t.store.getState().act(ITEM, [{ kind: 'update', id: b.id, color: 5 }], { ...NOW, focus: focusOf(b) });
    await flushMicro();
    expect(t.notices).toEqual([[ITEM, 'reloaded']]);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    expect(t.store.getState().unsavedOps(ITEM)).toEqual(t.applied[0]!.ops);
  });
});

describe('flushItem', () => {
  it("sends at once, past the debounce, and answers 'saved'", async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, body: { comment: 'x' } }], { when: 'debounce', undo: false, focus: focusOf(h) });
    const p = t.store.getState().flushItem(ITEM, 3_000);
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    await expect(p).resolves.toBe('saved');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.applied).toHaveLength(1);
  });

  it("answers 'unsaved' on a failed save and on the time running out; 'saved' with nothing to send", async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    await expect(t.store.getState().flushItem(ITEM)).resolves.toBe('saved');
    t.state.failNext.push('DISK_FULL', 'DISK_FULL');
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { when: 'debounce', undo: false, focus: focusOf(h) });
    const p = t.store.getState().flushItem(ITEM, 3_000);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toBe('unsaved');
    t.state.gate = true;
    t.store.getState().retry(ITEM);
    await flushMicro();
    const slow = t.store.getState().flushItem(ITEM, 100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(slow).resolves.toBe('unsaved');
  });
});

describe('undo and redo', () => {
  it('undo sends the inverse at once and returns the step focus; redo sends the forward again', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight({ page: 4 });
    const f = { id: h.id, pageIndex: 4, atMs: null };
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }], { when: 'now', undo: true, focus: f });
    await flushMicro();
    expect(t.store.getState().undo(ITEM)).toEqual(f);
    expect(t.get().records.has(h.id)).toBe(false);
    await flushMicro();
    expect(t.applied[1]!.ops).toEqual([{ op: 'delete', id: h.id, expectedVersion: 1 }]);
    expect(t.get().stacks.redo).toHaveLength(1);
    expect(t.store.getState().redo(ITEM)).toEqual(f);
    await flushMicro();
    // The row is in the database, deleted: coming back is a restore, not a second create.
    expect(t.applied[2]!.ops).toEqual([{ op: 'restore', id: h.id, expectedVersion: 2 }]);
    expect(t.get().records.has(h.id)).toBe(true);
    expect(t.store.getState().redo(ITEM)).toBeNull();
  });

  it('a create undone before it was sent, then redone, is sent as a create', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const h = highlight();
    t.store.getState().act(ITEM, [{ kind: 'create', record: h }], { when: 'debounce', undo: true, focus: focusOf(h) });
    t.store.getState().undo(ITEM);
    expect(t.get().save.unsaved).toBe(0);
    t.store.getState().redo(ITEM);
    await flushMicro();
    expect(kinds(t.applied[0]!)).toEqual(['create']);
  });

  it('an update undoes to the colour it had; a new act empties redo; no step: null', async () => {
    const h = highlight({ version: 1, color: 3 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    expect(t.store.getState().undo(ITEM)).toBeNull();
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 6 }], { when: 'now', undo: true, focus: focusOf(h) });
    await flushMicro();
    t.store.getState().undo(ITEM);
    expect(t.get().records.get(h.id)!.color).toBe(3);
    await flushMicro();
    expect(t.applied[1]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 2, color: 3 }]);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 8 }], { when: 'now', undo: true, focus: focusOf(h) });
    expect(t.get().stacks.redo).toEqual([]);
  });

  it('acts with the same key are one step; a given inverse is the step undo (a long stroke undoes as a delete)', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const ink = highlight();
    const f = focusOf(ink);
    t.store.getState().act(ITEM, [{ kind: 'create', record: ink }], { when: 'debounce', undo: true, focus: f, key: 'stroke' });
    t.store.getState().act(ITEM, [{ kind: 'update', id: ink.id, body: { comment: 'more' } }], { when: 'now', undo: true, focus: f, key: 'stroke', inverse: [{ kind: 'delete', id: ink.id }] });
    expect(t.get().stacks.undo).toHaveLength(1);
    await flushMicro();
    t.store.getState().undo(ITEM);
    expect(t.get().records.has(ink.id)).toBe(false);
    await flushMicro();
    expect(kinds(t.applied[1]!)).toEqual(['delete']);
  });

  it('a step of several annotations names them all in its focus (undo rings each); one annotation names only itself', async () => {
    const a = highlight({ version: 1 });
    const b = highlight({ version: 1 });
    const t = setup([a, b]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'delete', id: a.id }, { kind: 'delete', id: b.id }], { when: 'now', undo: true });
    expect(t.store.getState().undo(ITEM)).toMatchObject({ id: a.id, ids: [a.id, b.id] });
    await flushMicro();
    expect(t.store.getState().redo(ITEM)).toMatchObject({ ids: [a.id, b.id] });
    await flushMicro();
    t.store.getState().undo(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'delete', id: a.id }], { when: 'now', undo: true });
    expect(t.store.getState().undo(ITEM)).not.toHaveProperty('ids');
  });

  it('a long stroke redoes as it was drawn: its last save undoes as a delete and a given forward brings the stroke back with its points', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const ink = highlight();
    const f = focusOf(ink);
    t.store.getState().act(ITEM, [{ kind: 'create', record: ink }], { when: 'now', undo: false, focus: f });
    await flushMicro();
    const body = { comment: 'final' };
    t.store.getState().act(ITEM, [{ kind: 'update', id: ink.id, body }], { when: 'now', undo: true, focus: f, inverse: [{ kind: 'delete', id: ink.id }], forward: [{ kind: 'restore', id: ink.id }, { kind: 'update', id: ink.id, body }] });
    await flushMicro();
    t.store.getState().undo(ITEM);
    expect(t.get().records.has(ink.id)).toBe(false);
    await flushMicro();
    t.store.getState().redo(ITEM);
    expect(t.get().records.get(ink.id)?.body).toEqual(body);
    expect(t.get().stacks.undo).toHaveLength(1);
  });

  it('a step whose rows are gone is skipped: undo takes the next one, and the gone one is not moved to redo', async () => {
    const a = highlight({ version: 1 });
    const b = highlight({ version: 1 });
    const t = setup([a, b]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, color: 2 }], { ...NOW, undo: true, focus: focusOf(a) });
    t.store.getState().act(ITEM, [{ kind: 'update', id: b.id, color: 2 }], { ...NOW, undo: true, focus: focusOf(b) });
    await flushMicro();
    t.state.records = [{ ...a, color: 2, version: 2 }];
    await t.store.getState().reload(ITEM);
    expect(t.get().records.has(b.id)).toBe(false);
    const focus = t.store.getState().undo(ITEM);
    expect(focus?.id).toBe(a.id);
    expect(t.get().records.get(a.id)?.color).toBe(1);
    expect(t.get().stacks.redo).toHaveLength(1);
    expect(t.store.getState().undo(ITEM)).toBeNull();
  });

  it('a card made while the saves fail, undone and redone before any save lands, goes out as its create with its picture once they come back; the video saves on', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const m = memo();
    // The first change fails twice: the item is failed, and what follows waits in `pending`.
    t.state.failNext.push('DISK_FULL', 'DISK_FULL');
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], { ...NOW, focus: focusOf(m) });
    await flushMicro();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.get().save.state).toBe('failed');
    const card = frame();
    t.store.getState().act(ITEM, [{ kind: 'create', record: card.record, image: card.image }], { when: 'now', undo: true });
    t.store.getState().undo(ITEM);
    t.store.getState().redo(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(2);
    t.store.getState().retry(ITEM);
    await flushMicro();
    const sent = t.applied.slice(2).flatMap((a) => a.ops).find((o) => o.op === 'create' && o.annotation.id === card.record.id);
    expect(sent).toMatchObject({ op: 'create', annotation: { type: 'frame', image: card.image } });
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0 });
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'later' } }], { ...NOW, focus: focusOf(m) });
    await flushMicro();
    expect(t.applied.at(-1)!.ops).toEqual([{ op: 'update', id: m.id, expectedVersion: 1, body: { text: 'later' } }]);
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0 });
  });

  it('a card deleted before it was ever saved, and brought back by undo, goes out as its create with its picture', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const card = frame();
    t.store.getState().act(ITEM, [{ kind: 'create', record: card.record, image: card.image }], { when: 'debounce', undo: true });
    t.store.getState().act(ITEM, [{ kind: 'delete', id: card.record.id }], { when: 'debounce', undo: true });
    expect(t.get().save.unsaved).toBe(0);
    t.store.getState().undo(ITEM);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]!.ops).toMatchObject([{ op: 'create', annotation: { id: card.record.id, image: card.image } }]);
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0 });
  });

  it('once main has a card, the stacks keep no copy of its picture; its undo and redo are a delete and a restore', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const card = frame();
    t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'create', record: card.record, image: card.image }], { when: 'now', undo: true });
    await flushMicro();
    // Not yet answered: the step still holds the picture (a redo might have to make the card again).
    expect(JSON.stringify(t.get().stacks)).toContain(card.image.data);
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(JSON.stringify(t.get().stacks)).not.toContain(card.image.data);
    t.state.gate = false;
    t.store.getState().undo(ITEM);
    await flushMicro();
    t.store.getState().redo(ITEM);
    await flushMicro();
    expect(t.applied.slice(1).map(kinds)).toEqual([['delete'], ['restore']]);
    expect(JSON.stringify(t.get().stacks)).not.toContain(card.image.data);
  });

  it('the stack is 200 deep per item', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    for (let i = 0; i < 201; i++) t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: ((i % 8) + 1) as 1 }], { when: 'debounce', undo: true, focus: focusOf(h) });
    expect(t.get().stacks.undo).toHaveLength(200);
  });
});

describe('reading and events', () => {
  it('load reads once; a second load while loaded does not read again', async () => {
    const t = setup([highlight(), highlight({ page: 3 })]);
    await Promise.all([t.store.getState().load(ITEM), t.store.getState().load(ITEM)]);
    await t.store.getState().load(ITEM);
    expect(t.state.lists).toBe(1);
    expect(t.get().loaded).toBe(true);
    expect(t.get().records.size).toBe(2);
    expect(t.get().byPage.get(3)).toHaveLength(1);
  });

  it('annotations:changed reads a loaded item again and ignores one that is not loaded; purge drops; restore reads again', async () => {
    const h = highlight();
    const t = setup([h]);
    const handlers: Record<string, (p: unknown) => void> = {};
    const off = bindAnnotationEvents(t.store, ((name: string, cb: (p: unknown) => void) => { handlers[name] = cb; return () => undefined; }) as never);
    handlers['annotations:changed']!({ itemId: ITEM, reason: 'saved' });
    await flushMicro();
    expect(t.state.lists).toBe(0);
    await t.store.getState().load(ITEM);
    t.state.records = [h, highlight()];
    handlers['annotations:changed']!({ itemId: ITEM, reason: 'saved' });
    await flushMicro();
    expect(t.get().records.size).toBe(2);
    handlers['libraryChanged']!({ reason: 'restore', itemIds: [ITEM] });
    await flushMicro();
    expect(t.state.lists).toBe(3);
    handlers['libraryChanged']!({ reason: 'trash', itemIds: [ITEM] });
    await flushMicro();
    expect(t.store.getState().items[ITEM]).toBeDefined();
    handlers['libraryChanged']!({ reason: 'purge', itemIds: [ITEM] });
    expect(t.store.getState().items[ITEM]).toBeUndefined();
    off();
  });

  it('annotations:changed \'unlinked\' (a resend took the rows\' origin — P-25): the loaded item is read again and its tutor note no longer names the answer, at the same version', async () => {
    const MESSAGE = '7d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6';
    const note = { ...highlight({ version: 1 }), type: 'note', body: { text: '노트' }, originMessageId: MESSAGE } as AnnotationRecord;
    const t = setup([note]);
    await t.store.getState().load(ITEM);
    expect(t.get().records.get(note.id)?.originMessageId).toBe(MESSAGE);
    const handlers: Record<string, (p: unknown) => void> = {};
    bindAnnotationEvents(t.store, ((name: string, cb: (p: unknown) => void) => { handlers[name] = cb; return () => undefined; }) as never);
    // main's SET NULL moves no version: the row is the same but for its origin.
    t.state.records = [{ ...note, originMessageId: null }];
    handlers['annotations:changed']!({ itemId: ITEM, reason: 'unlinked' });
    await flushMicro();
    expect(t.state.lists).toBe(2);
    expect(t.get().records.get(note.id)).toMatchObject({ version: 1, originMessageId: null });
  });

  it('a read that comes while changes are unsaved waits until they are saved, so they are not wiped', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    const handlers: Record<string, (p: unknown) => void> = {};
    bindAnnotationEvents(t.store, ((name: string, cb: (p: unknown) => void) => { handlers[name] = cb; return () => undefined; }) as never);
    t.state.records = [{ ...h, color: 2, version: 2 }];
    handlers['annotations:changed']!({ itemId: ITEM, reason: 'saved' });
    await flushMicro();
    expect(t.state.lists).toBe(1);
    t.gates.shift()!.resolve();
    await flushMicro();
    expect(t.state.lists).toBe(2);
  });

  it('a list answer that started before a local change cannot overwrite it: it is dropped and the item is read again', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    let answerStale!: (l: AnnotationsList) => void;
    vi.mocked(t.deps.list).mockImplementationOnce(() => new Promise((resolve) => { answerStale = resolve; }));
    const reading = t.store.getState().reload(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied).toHaveLength(1);
    t.state.records = [{ ...h, color: 2, version: 2 }];
    answerStale({ annotations: [h], cards: [] });
    await reading;
    await flushMicro();
    expect(t.get().records.get(h.id)?.color).toBe(2);
    expect(t.state.lists).toBe(2);
  });

  it('of two reads the later one wins, however they are answered', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    const answers: Array<(l: AnnotationsList) => void> = [];
    vi.mocked(t.deps.list).mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const first = t.store.getState().reload(ITEM);
    const second = t.store.getState().reload(ITEM);
    answers[1]!({ annotations: [{ ...h, color: 3, version: 3 }], cards: [] });
    await second;
    answers[0]!({ annotations: [{ ...h, color: 2, version: 2 }], cards: [] });
    await first;
    expect(t.get().records.get(h.id)?.color).toBe(3);
  });

  it('a dropped item is forgotten with its timers: nothing is sent later', async () => {
    const h = highlight({ version: 1 });
    const t = setup([h]);
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 2 }], { when: 'debounce', undo: false, focus: focusOf(h) });
    t.store.getState().drop(ITEM);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.applied).toHaveLength(0);
    expect(t.store.getState().items[ITEM]).toBeUndefined();
  });
});

const lastSaved = (t: ReturnType<typeof setup>, id: string): string | undefined =>
  t.state.ok.flatMap((i) => i.ops).filter((o) => o.op === 'update' && o.id === id).map((o) => ((o as { body?: { text: string } }).body)?.text).filter((x) => x !== undefined).at(-1);

describe('final re-review 2 (R2-1 … R2-3)', () => {
  it('R2-1: a create refused for good with its edits waiting behind it leaves the chip, and the item is read again', async () => {
    const t = setup([], { persist: true }); await t.store.getState().load(ITEM);
    const m = memo({ text: 'first' });
    t.state.failNext.push('VALIDATION_FAILED'); t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'more' } }], NOW);
    t.store.getState().act(ITEM, [{ kind: 'delete', id: m.id }], NOW);
    const lists = t.state.lists;
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0, refused: 0 });
    expect(t.state.lists).toBeGreaterThan(lists);
  });
  it('R2-2: 다시 시도 while a newer change of the same mark is unanswered does not send the older refused one after it', async () => {
    const a = memo({ text: 'v1', version: 1 }); const t = setup([a], { persist: true }); await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'older, refused' } }], NOW);
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().save.refused).toBe(1);
    t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'newer' } }], NOW);
    await flushMicro();
    t.store.getState().retry(ITEM);
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(lastSaved(t, a.id)).toBe('newer');
    expect((t.state.records.find((r) => r.id === a.id)!.body as { text: string }).text).toBe('newer');
    expect((t.get().records.get(a.id)!.body as { text: string }).text).toBe('newer');
  });
  it('R2-3: after a restore, 다시 시도 sends the last edit made before the trash, not the version the first refusal held', async () => {
    const a = memo({ text: 'v1', version: 1 }); const t = setup([a], { persist: true }); await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'refused once' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'saved after' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    expect(lastSaved(t, a.id)).toBe('saved after');
    t.store.getState().retry(ITEM); await vi.advanceTimersByTimeAsync(3_000);
    expect(lastSaved(t, a.id)).toBe('saved after');
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'last before trash' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    t.store.getState().retry(ITEM); await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(lastSaved(t, a.id)).toBe('last before trash');
    expect(t.state.records.find((r) => r.id === a.id)!.version).toBe(3);
    expect(t.get().save.refused).toBe(0);
  });
  it('R2-1 round 1: a flush waiting while the create is refused for good with its edits behind it answers unsaved, not saved', async () => {
    const t = setup([], { persist: true }); await t.store.getState().load(ITEM);
    const m = memo({ text: 'first' });
    t.state.failNext.push('VALIDATION_FAILED'); t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'more' } }], NOW);
    const flushed = t.store.getState().flushItem(ITEM, 10_000);
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    await expect(flushed).resolves.toBe('unsaved');
    expect(t.get().save.refused).toBe(1);
  });
  it('R2-1 round 1: an edit made after the create was refused for good is a no-op (the mark left the screen; its words live in the aside create)', async () => {
    const t = setup([], { persist: true }); await t.store.getState().load(ITEM);
    const m = memo({ text: 'first' });
    t.state.failNext.push('VALIDATION_FAILED'); t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'more' } }], NOW);
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().records.has(m.id)).toBe(false);
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'after' } }], NOW);
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().pending).toEqual([]);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    expect(t.store.getState().unsavedOps(ITEM)).toMatchObject([{ op: 'create', annotation: { id: m.id, body: { text: 'more' } } }]);
  });
});

describe('check questions: ⌫ and ⌘Z through the save store (spec 13.8, N40)', () => {
  it('a deleteCard moves the card to cardStash at once and sends its version; ⌘Z brings it back as a restoreCard of the next version, redo deletes it again; a read keeps the deleted one in cardStash', async () => {
    const c = check({ page: 3, version: 1 });
    const t = setup([], { cards: [c], persist: true });
    await t.store.getState().load(ITEM);
    expect(t.get().cards.map((x) => x.id)).toEqual([c.id]);
    const f = { id: c.id, pageIndex: 3, atMs: null };
    t.store.getState().act(ITEM, [{ kind: 'deleteCard', id: c.id }], { when: 'now', undo: true, focus: f });
    expect(t.get().cards).toEqual([]);
    expect(t.get().cardStash.get(c.id)).toMatchObject({ id: c.id, version: 1 });
    expect(t.get().save.unsaved).toBe(1);
    await flushMicro();
    expect(t.applied[0]!.ops).toEqual([{ op: 'deleteCard', id: c.id, expectedVersion: 1 }]);
    expect(t.get().cardStash.get(c.id)!.version).toBe(2);
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0 });
    expect(t.get().stacks.undo).toHaveLength(1);

    expect(t.store.getState().undo(ITEM)).toEqual(f);
    expect(t.get().cards.map((x) => x.id)).toEqual([c.id]);
    expect(t.get().cardStash.has(c.id)).toBe(false);
    await flushMicro();
    expect(t.applied[1]!.ops).toEqual([{ op: 'restoreCard', id: c.id, expectedVersion: 2 }]);
    expect(t.get().cards[0]!.version).toBe(3);

    expect(t.store.getState().redo(ITEM)).toEqual(f);
    await flushMicro();
    expect(t.applied[2]!.ops).toEqual([{ op: 'deleteCard', id: c.id, expectedVersion: 3 }]);
    await t.store.getState().reload(ITEM);
    expect(t.get().cards).toEqual([]);
    expect(t.get().cardStash.get(c.id)).toMatchObject({ version: 4 });
    // ⌘Z after the read still has the card to bring back.
    t.store.getState().undo(ITEM);
    await flushMicro();
    expect(t.applied[3]!.ops).toEqual([{ op: 'restoreCard', id: c.id, expectedVersion: 4 }]);
  });

  it('a deleteCard undone before it is sent sends nothing; a card that is not there makes no step and sends nothing', async () => {
    const c = check();
    const t = setup([], { cards: [c] });
    await t.store.getState().load(ITEM);
    const f = { id: c.id, pageIndex: 0, atMs: null };
    t.store.getState().act(ITEM, [{ kind: 'deleteCard', id: c.id }], { when: 'debounce', undo: true, focus: f });
    expect(t.get().save.unsaved).toBe(1);
    t.store.getState().undo(ITEM);
    expect(t.get().cards.map((x) => x.id)).toEqual([c.id]);
    expect(t.get().save.unsaved).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.applied).toHaveLength(0);
    const stacks = t.get().stacks;
    t.store.getState().act(ITEM, [{ kind: 'deleteCard', id: uid() }], { when: 'now', undo: true, focus: f });
    t.store.getState().act(ITEM, [{ kind: 'restoreCard', id: c.id }], { when: 'now', undo: true, focus: f });
    expect(t.get().stacks.undo).toHaveLength(stacks.undo.length);
    await flushMicro();
    expect(t.applied).toHaveLength(0);
  });

  it('a check question\'s delete refused for good goes aside with its version, the card shown again as the library has it; a later change is not held; 다시 시도 deletes it then — nothing lost', async () => {
    const c = check({ version: 1 });
    const h = highlight({ version: 1 });
    const t = setup([h], { cards: [c], persist: true });
    await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'deleteCard', id: c.id }], { when: 'now', undo: true, focus: { id: c.id, pageIndex: 0, atMs: null } });
    await flushMicro();
    const wire = [{ op: 'deleteCard', id: c.id, expectedVersion: 1 }];
    expect(t.applied[0]!.ops).toEqual(wire);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1, code: 'VALIDATION_FAILED' });
    // Kept for 임시 내보내기 and 다시 시도, as an annotation's change is.
    expect(t.store.getState().unsavedOps(ITEM)).toEqual(wire);
    // Memory is what the library holds again: the card stands, not stashed, at the version it has.
    expect(t.state.cards[0]).toMatchObject({ deleted: false, card: { version: 1 } });
    expect(t.get().cards.map((x) => [x.id, x.version])).toEqual([[c.id, 1]]);
    expect(t.get().cardStash.has(c.id)).toBe(false);
    // A later change goes out by itself.
    t.store.getState().act(ITEM, [{ kind: 'update', id: h.id, color: 4 }], { ...NOW, focus: focusOf(h) });
    await flushMicro();
    expect(t.applied[1]!.ops).toEqual([{ op: 'update', id: h.id, expectedVersion: 1, color: 4 }]);
    expect(t.get().save).toMatchObject({ refused: 1, unsaved: 1 });
    // 다시 시도: the delete once more, in a new call, against the card's version; stored, the counts empty and the item read again.
    t.store.getState().retry(ITEM);
    await flushMicro();
    expect(t.applied).toHaveLength(3);
    expect(t.applied[2]!.ops).toEqual(wire);
    expect(t.applied[2]!.operationId).not.toBe(t.applied[0]!.operationId);
    expect(t.state.cards[0]).toMatchObject({ deleted: true, card: { version: 2 } });
    expect(t.state.records.find((r) => r.id === h.id)).toMatchObject({ color: 4, version: 2 });
    expect(t.get().save).toMatchObject({ state: 'saved', refused: 0, unsaved: 0 });
    expect(t.store.getState().unsavedOps(ITEM)).toEqual([]);
    expect(t.get().cards).toEqual([]);
    expect(t.get().records.get(h.id)).toMatchObject({ color: 4 });
  });

  it('a read brings a card restored elsewhere back out of cardStash; the annotations are left as they were', async () => {
    const c = check({ version: 1 });
    const h = highlight({ version: 1 });
    const t = setup([h], { cards: [c], persist: true });
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'deleteCard', id: c.id }], { when: 'now', undo: true, focus: { id: c.id, pageIndex: 0, atMs: null } });
    await flushMicro();
    expect(t.get().records.has(h.id)).toBe(true);
    t.state.cards = t.state.cards.map((x) => ({ card: { ...x.card, version: 3 }, deleted: false }));
    await t.store.getState().reload(ITEM);
    expect(t.get().cards).toMatchObject([{ id: c.id, version: 3 }]);
    expect(t.get().cardStash.has(c.id)).toBe(false);
    expect(t.get().records.has(h.id)).toBe(true);
  });
});

describe('the organize snapshot after a note or a check question saved from the tutor (P-17)', () => {
  it('an accepted proposal reads the snapshot again (a duplicate copy may now hold notes); the store\'s own saves do not', async () => {
    const { queryClient } = await import('../data/query-client');
    const { keys } = await import('../data/queries');
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    try {
      organizeAfter({ itemId: ITEM, reason: 'saved', ids: [] });
      expect(spy).not.toHaveBeenCalled();
      organizeAfter({ itemId: ITEM, reason: 'accepted', ids: ['n'] });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]![0]).toEqual({ queryKey: keys.organize });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('a saved proposal\'s note or check question deleted or brought back here: the threads are read again (spec 13.5 지운 줄)', () => {
  const MESSAGE = '7d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6';
  const fromTutor = highlight({ id: uid() });
  const note = { ...fromTutor, type: 'note', body: { text: '노트' }, originMessageId: MESSAGE } as AnnotationRecord;
  const own = highlight({ id: uid() });
  const savedCard = { ...check({ id: uid() }), originMessageId: MESSAGE };
  const ownCard = check({ id: uid() });
  const live = { records: new Map([[note.id, note], [own.id, own]]), stash: new Map<string, AnnotationRecord>(), cards: [savedCard, ownCard], cardStash: new Map<string, CardRecord>() };
  // The store moves a deleted record to its stash before the call goes: what is looked up there is the same record.
  const gone = { records: new Map([[own.id, own]]), stash: new Map([[note.id, note]]), cards: [ownCard], cardStash: new Map([[savedCard.id, savedCard]]) };

  it('a delete or a restore of a note or a check question that a proposal made, found live or in the stash', () => {
    expect(touchesSavedProposals(gone, [{ op: 'delete', id: note.id, expectedVersion: 1 }])).toBe(true);
    expect(touchesSavedProposals(live, [{ op: 'restore', id: note.id, expectedVersion: 2 }])).toBe(true);
    expect(touchesSavedProposals(gone, [{ op: 'deleteCard', id: savedCard.id, expectedVersion: 1 }])).toBe(true);
    expect(touchesSavedProposals(live, [{ op: 'update', id: own.id, expectedVersion: 1, color: 2 }, { op: 'restoreCard', id: savedCard.id, expectedVersion: 2 }])).toBe(true);
  });
  it('the reader\'s own marks and cards, an edit of a saved note, a create, an unknown id or no item: nothing to read again', () => {
    expect(touchesSavedProposals(live, [{ op: 'delete', id: own.id, expectedVersion: 1 }, { op: 'deleteCard', id: ownCard.id, expectedVersion: 1 }])).toBe(false);
    expect(touchesSavedProposals(live, [{ op: 'update', id: note.id, expectedVersion: 1, body: { text: '고침' } }])).toBe(false);
    expect(touchesSavedProposals(live, [{ op: 'create', annotation: { id: uid(), type: 'highlight', color: 1, anchor: own.anchor, body: { comment: '' } } }])).toBe(false);
    expect(touchesSavedProposals(live, [{ op: 'delete', id: uid(), expectedVersion: 1 }])).toBe(false);
    expect(touchesSavedProposals(undefined, [{ op: 'delete', id: note.id, expectedVersion: 1 }])).toBe(false);
  });
  it('threadsAfterSave reads the session threads again only then', async () => {
    const { queryClient } = await import('../data/query-client');
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    try {
      threadsAfterSave(live, [{ op: 'delete', id: own.id, expectedVersion: 1 }]);
      expect(spy).not.toHaveBeenCalled();
      threadsAfterSave(gone, [{ op: 'delete', id: note.id, expectedVersion: 1 }]);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]![0]).toEqual({ queryKey: ['sessions', 'get'] });
    } finally {
      spy.mockRestore();
    }
  });
});
