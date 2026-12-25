import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterEditing, editSession, flushEdits, leaveEditing, openEditSession, registerFlusher, type EditSession, type FlushResult } from './editGuard';

const closers: Array<() => void> = [];
const open = (over: Partial<EditSession> = {}): EditSession => {
  const s: EditSession = { itemId: 'a', dirty: () => true, leave: vi.fn(async () => true), ...over };
  closers.push(openEditSession(s));
  return s;
};
/** Where main's executeJavaScript finds the flush (M/edit-flush.ts FLUSH_SCRIPT): the page's global. */
const host = globalThis as { __learnFlushEdits?: () => Promise<string> };
afterEach(() => {
  while (closers.length > 0) closers.pop()!();
});

describe('leaving an open edit (spec §5.3)', () => {
  it('lets anything go on at once while nothing is being edited', async () => {
    const run = vi.fn();
    afterEditing(run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await leaveEditing()).toBe(true);
  });
  it('goes on only once the editor let go (nothing changed, or saved); never while it stays', async () => {
    const s = open();
    const run = vi.fn();
    afterEditing(run);
    expect(run).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(s.leave).toHaveBeenCalledTimes(1);
    closers.pop()!();
    open({ leave: vi.fn(async () => false) });
    const stays = vi.fn();
    afterEditing(stays);
    await new Promise((r) => setTimeout(r, 0));
    expect(stays).not.toHaveBeenCalled();
  });
  it('asks once for callers that come together (the first click of a double-click, then the double-click)', async () => {
    let release!: (ok: boolean) => void;
    const s = open({ leave: vi.fn(() => new Promise<boolean>((r) => (release = r))) });
    const a = leaveEditing();
    const b = leaveEditing();
    expect(s.leave).toHaveBeenCalledTimes(1);
    release(true);
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    const later = leaveEditing();
    expect(s.leave).toHaveBeenCalledTimes(2); // a later attempt asks again
    release(true);
    await later; // left pending it would hold the shared answer for the next test
  });
  it('a closer closes only its own session', () => {
    const first = openEditSession({ itemId: 'a', dirty: () => false, leave: async () => true });
    const second = open({ itemId: 'b' });
    first();
    expect(editSession()).toBe(second);
  });
  it('answers main before a close or a quit — clean, saved or invalid — through a hook that exists only while an editor is open', async () => {
    expect(host.__learnFlushEdits).toBeUndefined();
    expect(await flushEdits()).toBe('clean');
    open({ dirty: () => false });
    expect(host.__learnFlushEdits).toBe(flushEdits);
    expect(await host.__learnFlushEdits!()).toBe('clean');
    closers.pop()!();
    expect(host.__learnFlushEdits).toBeUndefined();
    open({ dirty: () => true });
    expect(await flushEdits()).toBe('saved');
    closers.pop()!();
    open({ dirty: () => true, leave: vi.fn(async () => false) }); // a marked field: the form stays and says why
    expect(await flushEdits()).toBe('invalid');
    closers.pop()!();
    open({ dirty: () => true, leave: vi.fn(async () => Promise.reject(new Error('save blew up'))) });
    expect(await flushEdits()).toBe('invalid'); // a rejected leave keeps the window, never reads as clean
  });

  describe('flushers (annotations register one; M9a spec 7.8)', () => {
    const flushers: Array<() => void> = [];
    const flusher = (answer: FlushResult | Error): (() => Promise<FlushResult>) => {
      const fn = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
      flushers.push(registerFlusher(fn));
      return fn;
    };
    afterEach(() => {
      while (flushers.length > 0) flushers.pop()!();
    });
    it('the hook lives while one is registered, with no editor open, and goes with the last', async () => {
      expect(host.__learnFlushEdits).toBeUndefined();
      const off = registerFlusher(async () => 'saved');
      expect(host.__learnFlushEdits).toBe(flushEdits);
      expect(await host.__learnFlushEdits!()).toBe('saved');
      off();
      expect(host.__learnFlushEdits).toBeUndefined();
    });
    it('the hook stays while either an editor or a flusher is there', () => {
      const off = registerFlusher(async () => 'clean');
      open();
      off();
      expect(host.__learnFlushEdits).toBe(flushEdits);
      closers.pop()!();
      expect(host.__learnFlushEdits).toBeUndefined();
    });
    it('a closer unregisters only its own flusher, and twice is nothing', async () => {
      const a = registerFlusher(async () => 'unsaved');
      flushers.push(registerFlusher(async () => 'clean'));
      a();
      a();
      expect(await flushEdits()).toBe('clean');
    });
    it('the worst answer wins: invalid > unsaved > saved > clean', async () => {
      const cases: Array<[FlushResult[], boolean, FlushResult]> = [
        [['clean'], false, 'clean'],
        [['saved', 'clean'], false, 'saved'],
        [['unsaved', 'saved'], false, 'unsaved'],
        [['clean'], true, 'saved'], // the editor changed, saved
      ];
      for (const [answers, editing, want] of cases) {
        const offs = answers.map((a) => registerFlusher(async () => a));
        if (editing) open({ dirty: () => true });
        expect(await flushEdits()).toBe(want);
        offs.forEach((o) => o());
        while (closers.length > 0) closers.pop()!();
      }
    });
    it('a marked form says invalid even when annotations are unsaved, and both are run (in parallel, not one after the other)', async () => {
      const order: string[] = [];
      const off = registerFlusher(async () => {
        order.push('annotations');
        return 'unsaved';
      });
      open({ dirty: () => true, leave: vi.fn(async () => { order.push('editor'); return false; }) });
      expect(await flushEdits()).toBe('invalid');
      expect(order.sort()).toEqual(['annotations', 'editor']);
      off();
    });
    it('a flusher that throws counts as unsaved (main asks), never as clean', async () => {
      flusher(new Error('blew up'));
      expect(await flushEdits()).toBe('unsaved');
    });
    it('every flusher runs, not only the first', async () => {
      const a = flusher('saved');
      const b = flusher('clean');
      await flushEdits();
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });
  });
});
