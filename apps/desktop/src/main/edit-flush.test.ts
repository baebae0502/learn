import { describe, expect, it, vi } from 'vitest';
import { FLUSH_SCRIPT, UNSAVED_SCRIPT, askToFlush, createFlushGate, exportScript, readUnsaved, type FlushGate, type FlushWindow, type UnsavedChoice } from './edit-flush';

interface Ev {
  prevented: boolean;
  preventDefault(): void;
}
const ev = (): Ev => ({
  prevented: false,
  preventDefault() {
    this.prevented = true;
  },
});

/** A main window and an app the way Electron drives the gate: close() emits 'close', quit() emits 'before-quit', then closes. */
function rig(answers: Array<() => Promise<unknown>>, opts: { quitCloses?: boolean; passMs?: number } = {}) {
  const calls = { scripts: 0, stays: 0, exited: false, records: [] as Array<{ action: string; result: string }> };
  let gate!: FlushGate;
  const win: FlushWindow & { destroyed: boolean } = {
    destroyed: false,
    isDestroyed: () => win.destroyed,
    close: () => {
      const e = ev();
      gate.onClose(win, e);
      if (!e.prevented) win.destroyed = true;
    },
    webContents: {
      executeJavaScript: (code: string) => {
        expect(code).toBe(FLUSH_SCRIPT);
        calls.scripts++;
        return (answers.shift() ?? (() => Promise.resolve('clean')))();
      },
    },
  };
  const quit = () => {
    const e = ev();
    gate.onBeforeQuit(e);
    if (e.prevented) return;
    if (opts.quitCloses === false) return; // another before-quit listener called the quit off
    if (!win.destroyed) win.close();
    calls.exited = win.destroyed;
  };
  gate = createFlushGate({ mainWindow: () => (win.destroyed ? null : win), quit, timeoutMs: 50, passMs: opts.passMs ?? 20, record: (r) => calls.records.push(r), onStay: () => void calls.stays++ });
  return { win, quit, calls };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('closing or quitting over an open 정보 편집 (spec §5.3; M/edit-flush.ts)', () => {
  it('saved: the close is held while the page saves, then goes on; the repeat is not asked again', async () => {
    const r = rig([() => Promise.resolve('saved')]);
    r.win.close();
    expect(r.win.destroyed).toBe(false);
    await vi.waitFor(() => expect(r.win.destroyed).toBe(true));
    expect(r.calls.scripts).toBe(1);
    expect(r.calls.records).toEqual([{ action: 'close', result: 'saved' }]);
  });
  it('clean: a quit goes on and really quits (the window closes inside it unasked)', async () => {
    const r = rig([() => Promise.resolve('clean')]);
    r.quit();
    expect(r.calls.exited).toBe(false);
    await vi.waitFor(() => expect(r.calls.exited).toBe(true));
    expect(r.calls.scripts).toBe(1);
  });
  it('invalid: the window stays and the quit is off; a later attempt asks again', async () => {
    const r = rig([() => Promise.resolve('invalid'), () => Promise.resolve('invalid')]);
    r.win.close();
    await tick();
    expect(r.win.destroyed).toBe(false);
    r.quit();
    await tick();
    expect(r.calls.exited).toBe(false);
    expect(r.calls.scripts).toBe(2);
    expect(r.calls.records).toEqual([{ action: 'close', result: 'invalid' }, { action: 'quit', result: 'invalid' }]);
  });
  it('invalid: a quit that is called off tells onStay (a library switch waiting for it is dropped); a close does not', async () => {
    const r = rig([() => Promise.resolve('invalid'), () => Promise.resolve('invalid')]);
    r.win.close();
    await tick();
    expect(r.calls.stays).toBe(0);
    r.quit();
    await tick();
    expect(r.calls.stays).toBe(1);
  });
  it('a page that does not answer in time, throws or says something else holds nothing (counts as clean)', async () => {
    const hung = rig([() => new Promise(() => {})]);
    hung.quit();
    await vi.waitFor(() => expect(hung.calls.exited).toBe(true));
    expect(hung.calls.records).toEqual([{ action: 'quit', result: 'timeout' }]); // a slow save stays visible in the log
    const thrown = rig([() => Promise.reject(new Error('render process gone'))]);
    thrown.win.close();
    await vi.waitFor(() => expect(thrown.win.destroyed).toBe(true));
    const odd = rig([() => Promise.resolve(42)]);
    odd.win.close();
    await vi.waitFor(() => expect(odd.win.destroyed).toBe(true));
  });
  it('no re-entry: a second close while the page decides asks nothing more; ⌘Q meanwhile turns it into a quit', async () => {
    let release!: (v: unknown) => void;
    const r = rig([() => new Promise((res) => (release = res))]);
    r.win.close();
    r.win.close();
    r.quit();
    expect(r.calls.scripts).toBe(1);
    release('saved');
    await vi.waitFor(() => expect(r.calls.exited).toBe(true));
    expect(r.calls.scripts).toBe(1);
    expect(r.calls.records).toEqual([{ action: 'quit', result: 'saved' }]);
  });
  it('without a main window a quit is not held (Linux after the window closed, macOS with only settings left)', () => {
    const r = rig([]);
    r.win.destroyed = true;
    r.quit();
    expect(r.calls.exited).toBe(true);
    expect(r.calls.scripts).toBe(0);
  });
  it('a call that throws at once (a destroyed webContents) neither hangs nor leaves the gate asking', async () => {
    const r = rig([() => {
      throw new Error('Object has been destroyed');
    }]);
    r.win.close();
    await vi.waitFor(() => expect(r.win.destroyed).toBe(true));
    const again = rig([() => {
      throw new Error('Object has been destroyed');
    }, () => Promise.resolve('invalid')]);
    again.quit();
    await vi.waitFor(() => expect(again.calls.exited).toBe(true));
    again.win.destroyed = false;
    again.win.close(); // asked again: `asking` was reset
    await tick();
    expect(again.calls.scripts).toBe(2);
  });
  it('a quit another listener called off does not leave a pass that waves the next close through', async () => {
    const r = rig([() => Promise.resolve('clean'), () => Promise.resolve('invalid')], { quitCloses: false, passMs: 20 });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    await new Promise((res) => setTimeout(res, 40));
    r.win.close();
    await tick();
    expect(r.calls.scripts).toBe(2); // asked, not passed
    expect(r.win.destroyed).toBe(false);
  });
});

/** The gate with the page of M9a: it answers the flush, then the count, then the exports; `sheet` answers the sheet in turn. */
function annotRig(o: { flush: unknown; summaries: unknown[]; sheet: Array<UnsavedChoice | null>; exports?: Array<unknown>; quitCloses?: boolean }) {
  const calls = { scripts: [] as string[], sheets: [] as number[], stays: 0, exited: false, records: [] as Array<Record<string, unknown>> };
  const summaries = [...o.summaries];
  const sheet = [...o.sheet];
  const exports = [...(o.exports ?? [])];
  let gate!: FlushGate;
  const win: FlushWindow & { destroyed: boolean } = {
    destroyed: false,
    isDestroyed: () => win.destroyed,
    close: () => {
      const e = ev();
      gate.onClose(win, e);
      if (!e.prevented) win.destroyed = true;
    },
    webContents: {
      executeJavaScript: (code: string) => {
        calls.scripts.push(code);
        if (code === FLUSH_SCRIPT) return Promise.resolve(o.flush);
        if (code === UNSAVED_SCRIPT) return Promise.resolve(summaries.length > 1 ? summaries.shift() : summaries[0]);
        return Promise.resolve(exports.shift() ?? 'saved');
      },
    },
  };
  const quit = () => {
    const e = ev();
    gate.onBeforeQuit(e);
    if (e.prevented) return;
    if (!win.destroyed) win.close();
    calls.exited = win.destroyed;
  };
  gate = createFlushGate({
    mainWindow: () => (win.destroyed ? null : win),
    quit,
    timeoutMs: 50,
    passMs: 20,
    record: (r) => calls.records.push(r),
    onStay: () => void calls.stays++,
    askUnsaved: (_w, count) => {
      calls.sheets.push(count);
      return Promise.resolve(sheet.shift() ?? null);
    },
  });
  return { win, quit, calls };
}
const two = { count: 3, items: [{ itemId: 'a', title: 'A' }, { itemId: 'b', title: 'B' }] };

describe('quitting with annotations that could not be saved (M9a spec 7.8; R-X28)', () => {
  it('askToFlush passes unsaved on, and still reads anything else as clean', async () => {
    const win = (answer: unknown): FlushWindow => ({ isDestroyed: () => false, close: () => {}, webContents: { executeJavaScript: () => Promise.resolve(answer) } });
    expect(await askToFlush(win('unsaved'), 50)).toBe('unsaved');
    expect(await askToFlush(win('nonsense'), 50)).toBe('clean');
  });
  it('readUnsaved reads the count and the items, and nothing from a reply of another shape', async () => {
    const win = (answer: unknown): FlushWindow => ({ isDestroyed: () => false, close: () => {}, webContents: { executeJavaScript: () => Promise.resolve(answer) } });
    expect(await readUnsaved(win(two), 50)).toEqual(two);
    expect(await readUnsaved(win({ count: 0, items: [] }), 50)).toEqual({ count: 0, items: [] });
    expect(await readUnsaved(win('x'), 50)).toEqual({ count: 0, items: [] });
    expect(await readUnsaved(win({ count: 2, items: [{ itemId: 1 }, { itemId: 'a', title: 'A' }] }), 50)).toEqual({ count: 2, items: [{ itemId: 'a', title: 'A' }] });
  });
  it('unsaved, 취소: the quit is called off and onStay is told; the sheet had the count', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: ['cancel'] });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.sheets).toEqual([3]);
    expect(r.calls.stays).toBe(1);
    expect(r.win.destroyed).toBe(false);
    expect(r.calls.records[0]).toEqual({ action: 'quit', result: 'unsaved', choice: 'cancel' });
  });
  it('unsaved, 끝내기: the quit goes on and really quits', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: ['quit'] });
    r.quit();
    await vi.waitFor(() => expect(r.win.destroyed).toBe(true));
    expect(r.calls.records[0]).toEqual({ action: 'quit', result: 'unsaved', choice: 'quit' });
    expect(r.calls.stays).toBe(0);
  });
  it('unsaved, 임시 내보내기…: every item is exported one after the other, then the sheet asks again', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: ['export', 'cancel'] });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.sheets).toEqual([3, 3]);
    expect(r.calls.scripts.filter((s) => s !== FLUSH_SCRIPT && s !== UNSAVED_SCRIPT)).toEqual([exportScript('a'), exportScript('b')]);
    expect(r.win.destroyed).toBe(false);
  });
  it('a cancelled save panel stops the exports of the other items and the sheet comes back', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: ['export', 'cancel'], exports: ['cancelled'] });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.scripts.filter((s) => s === exportScript('b'))).toHaveLength(0);
    expect(r.calls.sheets).toHaveLength(2);
  });
  it('a sheet that went away unanswered is a 취소 (the app stays)', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: [null] });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.records[0]).toMatchObject({ choice: 'cancel' });
    expect(r.calls.stays).toBe(1);
  });
  it('unsaved on a close, 취소: the window stays and onStay is not told (a close is not a quit)', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: ['cancel'] });
    r.win.close();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.stays).toBe(0);
    expect(r.win.destroyed).toBe(false);
    r.win.close(); // asked again, not passed
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(2));
  });
  it('no second ask starts under the sheet; ⌘Q meanwhile turns a close into a quit', async () => {
    let answer!: (c: UnsavedChoice) => void;
    const r = annotRig({ flush: 'unsaved', summaries: [two], sheet: [] });
    const gate = createFlushGate({
      mainWindow: () => r.win,
      quit: () => {},
      timeoutMs: 50,
      record: (e) => r.calls.records.push(e),
      onStay: () => void r.calls.stays++,
      askUnsaved: () => new Promise((res) => { answer = res; }),
    });
    const e1 = ev();
    gate.onClose(r.win, e1);
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    const scripts = r.calls.scripts.length;
    gate.onBeforeQuit(ev());
    gate.onClose(r.win, ev());
    expect(r.calls.scripts).toHaveLength(scripts);
    answer('cancel');
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.records[0]).toMatchObject({ action: 'quit', choice: 'cancel' });
    expect(r.calls.stays).toBe(1);
  });
  it('the page has none to count after all (a retry succeeded meanwhile): nothing to ask, the quit goes on', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [{ count: 0, items: [] }], sheet: [] });
    r.quit();
    await vi.waitFor(() => expect(r.win.destroyed).toBe(true));
    expect(r.calls.sheets).toEqual([]);
  });
  it('a count that cannot be read in time lets go (a timeout is not held): the annotations go with the quit', async () => {
    const r = annotRig({ flush: 'unsaved', summaries: [new Promise(() => {})], sheet: [] });
    r.quit();
    await vi.waitFor(() => expect(r.win.destroyed).toBe(true), { timeout: 1000 });
    expect(r.calls.sheets).toEqual([]);
  });
  it('invalid stays first: the page answers invalid when the form is marked, whatever the annotations say, and no sheet shows', async () => {
    const r = annotRig({ flush: 'invalid', summaries: [two], sheet: [] });
    r.quit();
    await vi.waitFor(() => expect(r.calls.records).toHaveLength(1));
    expect(r.calls.sheets).toEqual([]);
    expect(r.calls.stays).toBe(1);
  });
  it('a gate with no sheet dep lets unsaved go (as 3000 ms of silence does)', async () => {
    const gate = createFlushGate({
      mainWindow: () => win,
      quit: () => {},
      timeoutMs: 50,
      record: () => {},
    });
    const closes: boolean[] = [];
    const win: FlushWindow = { isDestroyed: () => false, close: () => closes.push(true), webContents: { executeJavaScript: () => Promise.resolve('unsaved') } };
    gate.onClose(win, ev());
    await vi.waitFor(() => expect(closes).toEqual([true]));
  });
});
