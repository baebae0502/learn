// Closing the main window or quitting while 정보 편집 is open (spec §5.3) or annotations are unsent (M9a 7.8): main asks the
// page first. Valid changes are saved and the close or quit goes on; nothing changed lets it go; marked fields keep the
// window and call the quit off, the form saying why; annotations that could not be saved stop it behind a sheet (끝내기 ·
// 취소 · 임시 내보내기…). A page that cannot answer in time never holds either.

/** The page's answer (renderer inspector/editGuard.ts flushEdits): the worst of the editor's and the annotations': invalid > unsaved > saved > clean. */
export type FlushResult = 'saved' | 'clean' | 'invalid' | 'unsaved';
/** What the gate logs: the page's answer, or 'timeout' when none came in time (a slow save stays visible in the log; it lets go like 'clean'). */
export type FlushOutcome = FlushResult | 'timeout';
export interface UnsavedSummary {
  count: number;
  items: Array<{ itemId: string; title: string }>;
}
export type UnsavedChoice = 'quit' | 'cancel' | 'export';
/** Run in the page's main world, where the renderer installs the hook while an editor is open (no IPC channel). */
export const FLUSH_SCRIPT = 'window.__learnFlushEdits ? window.__learnFlushEdits() : "clean"';
/** After an 'unsaved' answer: how many annotations the page could not save and in which items (renderer annotations/flush.ts unsavedSummary). */
export const UNSAVED_SCRIPT = 'window.__learnUnsaved ? window.__learnUnsaved() : { count: 0, items: [] }';
/** One item's 임시 내보내기 (renderer annotations/flush.ts exportUnsaved): it waits for the save panel, so it has no timeout of its own. */
export const exportScript = (itemId: string): string => `window.__learnExportUnsaved ? window.__learnExportUnsaved(${JSON.stringify(itemId)}) : "cancelled"`;
/** Longer than a save takes; a hung, crashed or still-loading page past it counts as having nothing to save. */
export const FLUSH_TIMEOUT_MS = 3000;
/** The quit's own window close comes at once; a pass still set this long after app.quit() belongs to a quit that did not happen. */
export const QUIT_PASS_MS = 1000;

/** The main window as far as the gate needs it (a BrowserWindow fits). */
export interface FlushWindow {
  isDestroyed(): boolean;
  close(): void;
  webContents: { executeJavaScript(code: string, userGesture?: boolean): Promise<unknown> };
}
export interface PreventableEvent {
  preventDefault(): void;
}
type Action = 'close' | 'quit';

export interface FlushGateDeps {
  /** The main window now, or null (not open yet, or closed). */
  mainWindow(): FlushWindow | null;
  /** app.quit(): the quit again, once the page let go. */
  quit(): void;
  timeoutMs?: number;
  /** A quit this gate called off because the form is invalid: the app stays. */
  onStay?(): void;
  /** Every decision, for the E2E log (index.ts). */
  record?(entry: { action: Action; result: FlushOutcome; choice?: 'quit' | 'cancel' }): void;
  /**
   * The sheet over the window for annotations that could not be saved (index.ts: sheets.open): `export` writes them out and asks again.
   * A sheet that went away unanswered (null) is a 취소. Left out, the gate lets go as before M9a.
   */
  askUnsaved?(win: FlushWindow, count: number): Promise<UnsavedChoice | null>;
  /** How long a quit's own close may come after app.quit() before the pass is dropped (a quit another listener called off). */
  passMs?: number;
}

/** The page's answer; 'timeout' when none comes in time, 'clean' when the call fails or it answers anything else. */
export function askToFlush(win: FlushWindow, timeoutMs = FLUSH_TIMEOUT_MS): Promise<FlushOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: FlushOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    // A call that throws at once (a destroyed webContents) must not leave the promise pending.
    try {
      win.webContents.executeJavaScript(FLUSH_SCRIPT, true).then(
        (answer) => finish(answer === 'saved' || answer === 'invalid' || answer === 'unsaved' ? answer : 'clean'),
        () => finish('clean'),
      );
    } catch {
      finish('clean');
    }
  });
}

/** What the page could not save; a page that cannot say (a call that fails, an answer of another shape) has none. */
export async function readUnsaved(win: FlushWindow, timeoutMs = FLUSH_TIMEOUT_MS): Promise<UnsavedSummary> {
  const none: UnsavedSummary = { count: 0, items: [] };
  try {
    const answer = await Promise.race([
      win.webContents.executeJavaScript(UNSAVED_SCRIPT, true),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs).unref?.()),
    ]);
    const a = answer as Partial<UnsavedSummary> | null;
    if (!a || typeof a.count !== 'number' || !Number.isFinite(a.count) || a.count < 1 || !Array.isArray(a.items)) return none;
    const items = a.items.filter((i): i is { itemId: string; title: string } => !!i && typeof i.itemId === 'string' && typeof i.title === 'string');
    return { count: Math.floor(a.count), items };
  } catch {
    return none;
  }
}

/** 임시 내보내기 of every item that holds unsaved annotations, one save panel each; a cancelled panel stops the run (the sheet asks again). */
async function exportAll(win: FlushWindow, items: UnsavedSummary['items']): Promise<void> {
  for (const item of items) {
    try {
      const answer = await win.webContents.executeJavaScript(exportScript(item.itemId), true);
      if (answer !== 'saved') return;
    } catch {
      return; // a panel that failed shows its own error; the sheet asks again
    }
  }
}

export interface FlushGate {
  /** The main window's 'close' (⌘W, its close button, win.close(), and each window a quit closes). */
  onClose(win: FlushWindow, event: PreventableEvent): void;
  /** The app's 'before-quit' (⌘Q, the Dock, app.quit(), a relaunch). */
  onBeforeQuit(event: PreventableEvent): void;
}

export function createFlushGate(deps: FlushGateDeps): FlushGate {
  /** The attempt the page answered for: its repeat passes, and for a quit the window's close inside it too. */
  let passing: Action | null = null;
  /** An answer is awaited, for this action ('quit' wins: ⌘Q while a ⌘W waits quits). */
  let asking: Action | null = null;

  /** The sheet for the annotations left, again after each 임시 내보내기…; none left (the page has none to count now) lets go. */
  const decideUnsaved = async (win: FlushWindow): Promise<'quit' | 'cancel'> => {
    if (!deps.askUnsaved) return 'quit';
    for (;;) {
      if (win.isDestroyed()) return 'quit';
      const summary = await readUnsaved(win, deps.timeoutMs);
      if (summary.count === 0) return 'quit';
      const answer = await deps.askUnsaved(win, summary.count).catch(() => null);
      if (answer === 'quit') return 'quit';
      if (answer !== 'export') return 'cancel';
      await exportAll(win, summary.items);
    }
  };

  const ask = (win: FlushWindow, action: Action) => {
    if (asking !== null) {
      if (action === 'quit') asking = 'quit';
      return;
    }
    asking = action;
    void askToFlush(win, deps.timeoutMs).then(async (result) => {
      // Annotations the page could not save: the sheet decides, with `asking` held so no second ask starts under it.
      let choice: 'quit' | 'cancel' | undefined;
      if (result === 'unsaved') choice = await decideUnsaved(win);
      const wanted = asking ?? action;
      asking = null;
      deps.record?.({ action: wanted, result, ...(choice !== undefined ? { choice } : {}) });
      if (result === 'invalid' || choice === 'cancel') {
        if (wanted === 'quit') deps.onStay?.();
        return; // the window stays, the quit is off: the form shows why, or the person chose to stay
      }
      passing = wanted;
      if (wanted === 'quit') {
        deps.quit();
        // The window's own close comes inside the quit; if none does (another listener called the quit off, or no main
        // window is left) the pass must not outlive the attempt and wave a later ⌘W or ⌘Q through unasked.
        const drop = setTimeout(() => {
          if (passing === 'quit') passing = null;
        }, deps.passMs ?? QUIT_PASS_MS);
        drop.unref?.();
      } else if (!win.isDestroyed()) win.close();
      else passing = null;
    });
  };

  return {
    onClose(win, event) {
      if (passing !== null) {
        passing = null; // the attempt that was asked for
        return;
      }
      if (win.isDestroyed()) return;
      event.preventDefault();
      ask(win, 'close');
    },
    onBeforeQuit(event) {
      if (passing === 'quit') return; // our own repeat
      const win = deps.mainWindow();
      if (!win || win.isDestroyed()) return;
      event.preventDefault();
      ask(win, 'quit');
    },
  };
}
