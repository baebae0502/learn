/**
 * The open 정보 편집, as the rest of the window sees it (spec §5.3): whatever leaves the item — another row, the reader —
 * asks it first and goes on only if it let go. Closing the window and quitting ask too, from main (M/edit-flush.ts):
 * main runs the page's `__learnFlushEdits` before either. One editor at a time (InfoEditor registers).
 */
export interface EditSession {
  itemId: string;
  /** Changes that saving would write. */
  dirty(): boolean;
  /** No change: ends. Valid changes: saves, then ends. Invalid ones, or a failed save: stays. True when the caller may go on. */
  leave(): Promise<boolean>;
}

/** What main's flush gets back (the same four words as M/edit-flush.ts FlushResult): the worst of the editor's and every flusher's answer. */
export type FlushResult = 'saved' | 'clean' | 'invalid' | 'unsaved';
/** The page's global main reaches with executeJavaScript (no IPC channel): present only while an editor is open. */
const host = globalThis as { __learnFlushEdits?: () => Promise<FlushResult> };

let session: EditSession | null = null;
/** What else must be sent before a close or a quit (the annotations, renderer annotations/flush.ts). */
const flushers = new Set<() => Promise<FlushResult>>();
/** The hook stands while an editor is open or a flusher is registered. */
const syncHost = (): void => {
  if (session || flushers.size > 0) host.__learnFlushEdits = flushEdits;
  else delete host.__learnFlushEdits;
};
let leaving: Promise<boolean> | null = null;

/** The editor's registration; the returned function ends it (a stale one never ends a newer session). */
export function openEditSession(s: EditSession): () => void {
  session = s;
  syncHost();
  return () => {
    if (session !== s) return;
    session = null;
    syncHost();
  };
}

/** Adds something main's close and quit flush must wait for; the returned function takes it away again (twice is nothing). */
export function registerFlusher(fn: () => Promise<FlushResult>): () => void {
  const own = (): Promise<FlushResult> => fn();
  flushers.add(own);
  syncHost();
  return () => {
    flushers.delete(own);
    syncHost();
  };
}

export const editSession = (): EditSession | null => session;

/** Asks the open editor to let go; callers that come while it decides share one answer. */
export function leaveEditing(): Promise<boolean> {
  const s = session;
  if (!s) return Promise.resolve(true);
  leaving ??= s.leave().finally(() => {
    leaving = null;
  });
  return leaving;
}

/** Runs `run` now with no editor open, else once the editor let go (never if it stayed). */
export function afterEditing(run: () => void): void {
  if (!session) {
    run();
    return;
  }
  void leaveEditing().then((ok) => {
    if (ok) run();
  });
}

const RANK: Record<FlushResult, number> = { clean: 0, saved: 1, unsaved: 2, invalid: 3 };

/** The window is about to close or the app to quit (main asks): the edit lets go if it can, the annotations are sent, and the worst answer is given. */
export function flushEdits(): Promise<FlushResult> {
  const s = session;
  const editor = ((): Promise<FlushResult> => {
    if (!s) return Promise.resolve('clean');
    const changed = s.dirty();
    // A leave that rejects did not let go: the window stays (main would read a rejected page call as nothing to save).
    return leaveEditing().then(
      (ok): FlushResult => (!ok ? 'invalid' : changed ? 'saved' : 'clean'),
      (): FlushResult => 'invalid',
    );
  })();
  // Run together: the annotations have 2.5 s of main's 3 and must not wait for a form. A flusher that throws left something we cannot vouch for.
  const others = [...flushers].map((f) => new Promise<FlushResult>((resolve) => resolve(f())).catch((): FlushResult => 'unsaved'));
  return Promise.all([editor, ...others]).then((answers) => answers.reduce<FlushResult>((worst, a) => (RANK[a] > RANK[worst] ? a : worst), 'clean'));
}
