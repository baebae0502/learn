import { safeBaseName } from '@learn/domain';
import { ApiError } from '../api';
import { t } from '../strings';
import type { ToastData } from '../ui/toasts';

/** The file name the save panel offers for an item's notes (main's own rule: "<제목> 필기.md" through safeBaseName), the busy toast's second line. */
export const notesFileName = (title: string): string => `${safeBaseName(`${title} ${t.annotations.exportNotes.nameTail}`)}.md`;

export interface ExportNotesDeps {
  /** The save panel is up (a sheet that holds the window) or gone. */
  setPanel(open: boolean): void;
  /** Resolves `closed` when the panel has closed (the windowState push); `stop` unsubscribes. */
  watchPanel(): { closed: Promise<void>; stop(): void };
  /** The item's notes that main has not got yet are sent first (spec 12.1): main writes what it stored, not what the page shows. */
  flush(itemId: string): Promise<void>;
  /** The call, behind the busy toast whose clock starts when the panel has closed; null when the panel was cancelled. */
  run(itemId: string, countFrom: Promise<void>): Promise<{ path: string } | null>;
  /** The saved toast's action: its label and what it does (shows the file in its folder). */
  revealLabel: string;
  reveal(): void;
  show(data: ToastData): void;
  log(e: unknown): void;
}

/**
 * 필기 내보내기…, one at a time (as 사본 내보내기 is: main remembers one last export, and the window is held while the panel is up).
 * Nothing to export is a notice, not a failure: main answers NOT_FOUND with its own words before any panel opens.
 */
export function createExportNotes(deps: ExportNotesDeps): (itemId: string) => Promise<void> {
  let running = false;
  return async function exportNotes(itemId: string): Promise<void> {
    if (running) return;
    running = true;
    deps.setPanel(true);
    const panel = deps.watchPanel();
    void panel.closed.then(() => deps.setPanel(false));
    try {
      // A notes store that cannot send (the save is failing) must not stop the export of what is stored.
      await deps.flush(itemId).catch(() => undefined);
      const saved = await deps.run(itemId, panel.closed);
      if (saved)
        deps.show({ kind: 'success', title: t.annotations.exportNotes.saved, testId: 'export-notes-done', action: { label: deps.revealLabel, testId: 'export-reveal', onAction: deps.reveal } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND' && e.message === t.annotations.exportNotes.none) {
        deps.show({ kind: 'info', title: t.annotations.exportNotes.none, testId: 'export-notes-none' });
      } else {
        if (!(e instanceof ApiError)) deps.log(e);
        deps.show({ kind: 'error', title: t.annotations.exportNotes.failed, body: e instanceof ApiError ? e.message : t.annotations.exportNotes.failedBody, testId: 'export-notes-failed' });
      }
    } finally {
      panel.stop();
      deps.setPanel(false);
      running = false;
    }
  };
}
