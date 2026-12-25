import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNSAVED_EXPORT_MAX_CHARS, unsavedExportSchema, type AnnotationsApplied, type AnnotationsApplyInput, type AnnotationsList, type ErrorCode } from '@learn/domain';
import { createAnnotationsStore, type AnnotationsDeps } from './annotationStore';
import { createFlush, FLUSH_ALL_MS, type FlushDeps } from './flush';
import { frame, highlight, uid } from './testkit';

const A = uid(901);
const B = uid(902);
const C = uid(903);
class Fail extends Error { constructor(readonly code: ErrorCode) { super(code); } }

function rig() {
  let ids = 5000;
  const applied: AnnotationsApplyInput[] = [];
  const st = { fail: [] as Array<ErrorCode | 'hang'>, exported: [] as Array<{ itemId: string; payload: Record<string, unknown> }>, exportAnswer: { path: '/x.json' } as { path: string } | null };
  const deps: AnnotationsDeps = {
    list: vi.fn(async (): Promise<AnnotationsList> => ({ annotations: [], cards: [] })),
    apply: vi.fn(async (input: AnnotationsApplyInput): Promise<AnnotationsApplied> => {
      applied.push(structuredClone(input));
      const f = st.fail.shift();
      if (f === 'hang') return new Promise<AnnotationsApplied>(() => {});
      if (f) throw new Fail(f);
      return { versions: input.ops.map((op) => ({ id: op.op === 'create' ? op.annotation.id : op.id, version: 1 })) };
    }),
    newId: () => uid((ids += 1)),
    nowIso: () => '2026-12-08T03:12:00.000Z',
    nowMs: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    notice: () => undefined,
  };
  const store = createAnnotationsStore(deps);
  const flushDeps: FlushDeps = {
    store,
    titleOf: (id) => ({ [A]: 'Alpha', [B]: 'Beta' } as Record<string, string>)[id],
    nowIso: () => '2026-12-08T03:12:30.000Z',
    exportFile: vi.fn(async (itemId, payload) => {
      st.exported.push({ itemId, payload: payload as unknown as Record<string, unknown> });
      return st.exportAnswer;
    }),
  };
  const flush = createFlush(flushDeps);
  const make = async (item: string, when: 'now' | 'debounce' = 'debounce') => {
    await store.getState().load(item);
    const h = { ...highlight(), itemId: item };
    store.getState().act(item, [{ kind: 'create', record: h }], { when, undo: true });
    return h;
  };
  return { store, applied, st, flush, make, flushDeps };
}
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('flushAll (spec 7.8: everything is sent before a close or a quit)', () => {
  it('has the page 2.5 s of the gate\'s 3', () => {
    expect(FLUSH_ALL_MS).toBe(2500);
  });
  it('is clean when nothing was changed or everything is already sent', async () => {
    const t = rig();
    await t.store.getState().load(A);
    expect(await t.flush.flushAll()).toBe('clean');
    await t.make(A, 'now');
    await vi.advanceTimersByTimeAsync(10);
    expect(t.store.getState().items[A]!.save.state).toBe('saved');
    expect(await t.flush.flushAll()).toBe('clean');
  });
  it('sends every item that has something waiting, at once, not after their 500 ms, and answers saved', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    await t.store.getState().load(C); // nothing changed: not sent
    expect(t.applied).toHaveLength(0);
    const p = t.flush.flushAll();
    await vi.advanceTimersByTimeAsync(5);
    expect(await p).toBe('saved');
    expect(t.applied.map((a) => a.itemId).sort()).toEqual([A, B].sort());
    expect(t.store.getState().items[A]!.save.unsaved).toBe(0);
  });
  it('answers unsaved when one item could not be sent, and still sends the others', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    t.st.fail = ['DISK_FULL', 'DISK_FULL', 'DISK_FULL', 'DISK_FULL'];
    const p = t.flush.flushAll();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toBe('unsaved');
  });
  it('a save that hangs is given up at the deadline: unsaved after 2.5 s, not before', async () => {
    const t = rig();
    await t.make(A);
    t.st.fail = ['hang'];
    let answer: string | null = null;
    void t.flush.flushAll().then((a) => { answer = a; });
    await vi.advanceTimersByTimeAsync(2499);
    expect(answer).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    expect(answer).toBe('unsaved');
  });
  it('an item already failed gets one more try; if the disk is better now it is saved', async () => {
    const t = rig();
    t.st.fail = ['DISK_FULL', 'DISK_FULL'];
    await t.make(A, 'now');
    await vi.advanceTimersByTimeAsync(2500); // the call, the 2 s retry, then failed
    expect(t.store.getState().items[A]!.save.state).toBe('failed');
    const p = t.flush.flushAll();
    await vi.advanceTimersByTimeAsync(5);
    expect(await p).toBe('saved');
  });
});

describe('unsavedSummary (window.__learnUnsaved: main reads it after an unsaved answer)', () => {
  it('counts the annotations that are not on disk and names their items', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    await t.make(B);
    await t.make(C);
    const s = t.flush.unsavedSummary();
    expect(s.count).toBe(4);
    expect(s.items).toEqual([{ itemId: A, title: 'Alpha' }, { itemId: B, title: 'Beta' }, { itemId: C, title: '' }]);
  });
  it('is empty once saved', async () => {
    const t = rig();
    await t.make(A, 'now');
    await vi.advanceTimersByTimeAsync(10);
    expect(t.flush.unsavedSummary()).toEqual({ count: 0, items: [] });
  });
});

describe('exportUnsaved (임시 내보내기: spec 7.4 file)', () => {
  it('writes the format, the title, the unsent ops and the records they touch; answers saved', async () => {
    const t = rig();
    const h = await t.make(A);
    t.st.fail = ['DISK_FULL'];
    t.store.getState().retry(A);
    await vi.advanceTimersByTimeAsync(10);
    expect(await t.flush.exportUnsaved(A)).toBe('saved');
    const sent = t.st.exported[0]!;
    expect(sent.itemId).toBe(A);
    expect(sent.payload).toMatchObject({ format: 'learn-unsaved-annotations', formatVersion: 1, exportedAt: '2026-12-08T03:12:30.000Z', item: { id: A, title: 'Alpha' } });
    const ops = sent.payload.ops as Array<{ op: string; annotation: { id: string } }>;
    expect(ops.map((o) => [o.op, o.annotation.id])).toEqual([['create', h.id]]);
    const records = sent.payload.annotations as Array<{ id: string; anchorId: string }>;
    expect(records.map((r) => r.id)).toEqual([h.id]);
    expect(records[0]!.anchorId).toMatch(/^[0-9a-f-]{36}$/); // a record not yet stored has no anchor row: the file still has a valid id
  });
  it('a file that would pass main\'s 16 MiB leaves the cards\' pictures out, the cards themselves kept, so the export still writes (final review M8); under it they stay', async () => {
    const t = rig();
    await t.store.getState().load(A);
    const card = (data: string) => {
      const c = frame();
      t.store.getState().act(A, [{ kind: 'create', record: { ...c.record, itemId: A }, image: { ...c.image, data } }], { when: 'debounce', undo: false });
    };
    card('A'.repeat(1_000));
    expect(await t.flush.exportUnsaved(A)).toBe('saved');
    expect((t.st.exported[0]!.payload.ops as Array<{ annotation: { image?: unknown } }>)[0]!.annotation.image).toMatchObject({ data: 'A'.repeat(1_000) });
    for (let i = 0; i < 12; i++) card('B'.repeat(1_398_000));
    expect(await t.flush.exportUnsaved(A)).toBe('saved');
    const payload = t.st.exported[1]!.payload;
    expect(JSON.stringify(payload).length).toBeLessThanOrEqual(UNSAVED_EXPORT_MAX_CHARS);
    const ops = payload.ops as Array<{ op: string; annotation: { type: string; image?: unknown } }>;
    expect(ops).toHaveLength(13);
    expect(ops.every((o) => o.op === 'create' && o.annotation.type === 'frame' && o.annotation.image === undefined)).toBe(true);
    expect(unsavedExportSchema.safeParse(payload).success).toBe(true);
    expect(UNSAVED_EXPORT_MAX_CHARS).toBe(16 * 1024 * 1024);
  });
  it('N1: words typed on after the first failed save are in the file as the one create with the latest words, never an update of version 0, and the file passes main\'s schema', async () => {
    const t = rig();
    await t.store.getState().load(A);
    const h = { ...highlight({ comment: 'first' }), itemId: A };
    t.st.fail = ['DISK_FULL', 'DISK_FULL'];
    t.store.getState().act(A, [{ kind: 'create', record: h }], { when: 'now', undo: true });
    await vi.advanceTimersByTimeAsync(2_100);
    expect(t.store.getState().items[A]!.save.state).toBe('failed');
    t.store.getState().act(A, [{ kind: 'update', id: h.id, body: { comment: 'first and more' } }], { when: 'debounce', undo: true });
    t.store.getState().act(A, [{ kind: 'update', id: h.id, color: 5 }], { when: 'debounce', undo: true });
    expect(await t.flush.exportUnsaved(A)).toBe('saved');
    const payload = t.st.exported[0]!.payload;
    expect(payload.ops).toEqual([{ op: 'create', annotation: expect.objectContaining({ id: h.id, color: 5, body: { comment: 'first and more' } }) }]);
    expect(unsavedExportSchema.safeParse(payload).success).toBe(true);
    // Not a change to what is sent: the failed call is still sent again as it was (R-X9).
    t.store.getState().retry(A);
    await vi.advanceTimersByTimeAsync(10);
    expect(t.applied.at(-2)).toEqual(t.applied[0]);
  });
  it('a cancelled save panel is cancelled; an item with nothing unsaved is cancelled without a panel', async () => {
    const t = rig();
    await t.make(A);
    t.st.exportAnswer = null;
    expect(await t.flush.exportUnsaved(A)).toBe('cancelled');
    expect(await t.flush.exportUnsaved(B)).toBe('cancelled');
    expect(t.st.exported).toHaveLength(1);
  });
});

describe('beforeClosing (a tab closes: spec 7.8)', () => {
  it('an item with nothing waiting does not wait: closes in the same turn', async () => {
    const t = rig();
    await t.store.getState().load(A);
    const close = vi.fn();
    t.flush.closeAfterFlush([A], close);
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.store.getState().items[A]).toBeUndefined(); // nothing left to send: the store lets go of it
  });
  it('waits for the item\'s save, then closes, then lets go of the store', async () => {
    const t = rig();
    await t.make(A);
    const close = vi.fn();
    t.flush.closeAfterFlush([A], close);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5);
    expect(t.applied).toHaveLength(1);
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.store.getState().items[A]).toBeUndefined();
  });
  it('a save that cannot finish does not hold the tab past 3 s; the unsent store stays in the window', async () => {
    const t = rig();
    await t.make(A);
    t.st.fail = ['hang'];
    const close = vi.fn();
    t.flush.closeAfterFlush([A], close);
    await vi.advanceTimersByTimeAsync(2999);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(close).toHaveBeenCalledTimes(1);
    expect(t.store.getState().items[A]!.save.unsaved).toBe(1);
  });
  it('closing several tabs waits for them together (not 3 s each) and closes them with one call', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    const close = vi.fn();
    t.flush.closeAfterFlush([A, B], close);
    await vi.advanceTimersByTimeAsync(5);
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.store.getState().items[A]).toBeUndefined();
    expect(t.store.getState().items[B]).toBeUndefined();
  });
});

describe('closeAfterFlush: a second close while the first waits (review minor 1)', () => {
  it('is ignored, and the item is "closing" (a quiet busy state) from the first call until the close', async () => {
    const t = rig();
    await t.make(A);
    const first = vi.fn();
    const second = vi.fn();
    expect(t.flush.isClosing(A)).toBe(false);
    t.flush.closeAfterFlush([A], first);
    expect(t.flush.isClosing(A)).toBe(true);
    t.flush.closeAfterFlush([A], second);
    await vi.advanceTimersByTimeAsync(5);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(t.flush.isClosing(A)).toBe(false);
  });
  it('a close with nothing to wait for is never "closing", and tells the listeners when the busy state changes', async () => {
    const t = rig();
    await t.make(A);
    const seen: boolean[] = [];
    t.flush.subscribeClosing(() => seen.push(t.flush.isClosing(A)));
    t.flush.closeAfterFlush([A], () => undefined);
    await vi.advanceTimersByTimeAsync(5);
    expect(seen).toEqual([true, false]);
    const idle = vi.fn();
    t.flush.closeAfterFlush([B], idle);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(t.flush.isClosing(B)).toBe(false);
  });
});

describe('closeAfterFlush: a close that throws (review minor 4)', () => {
  it('still tells the listeners, so a dimmed tab is not left dimmed', async () => {
    const t = rig();
    const seen: boolean[] = [];
    t.flush.subscribeClosing(() => seen.push(t.flush.isClosing(B)));
    expect(() => t.flush.closeAfterFlush([B], () => { throw new Error('close failed'); })).toThrow('close failed');
    expect(seen.at(-1)).toBe(false);
    expect(seen.length).toBeGreaterThan(0);
  });
});

describe('flushItems (a trash, a keep-one: spec 7.2 last row)', () => {
  it('sends what the given items have waiting before it answers, whatever the outcome', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    const p = t.flush.flushItems([A]);
    await vi.advanceTimersByTimeAsync(5);
    await p;
    expect(t.applied.map((a) => a.itemId)).toEqual([A]);
  });
  it('flushLoaded sends every loaded item, as a clean-up that trashes items it chose itself needs', async () => {
    const t = rig();
    await t.make(A);
    await t.make(B);
    const p = t.flush.flushItems(null);
    await vi.advanceTimersByTimeAsync(5);
    await p;
    expect(t.applied.map((a) => a.itemId).sort()).toEqual([A, B].sort());
  });
  it('an item the window never read is nothing to wait for', async () => {
    const t = rig();
    await t.flush.flushItems([C]);
    expect(t.applied).toHaveLength(0);
  });
});
