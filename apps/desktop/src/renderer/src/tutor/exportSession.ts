import { safeBaseName } from '@learn/domain';
import { ApiError } from '../api';
import { t } from '../strings';
import type { ToastData } from '../ui/toasts';

/** The file name the save panel offers for a session (main's own rule: "<세션 이름>.md" through safeBaseName), the busy toast's second line. */
export const sessionFileName = (title: string): string => `${safeBaseName(title)}.md`;

/** ExportNotesDeps' shape without the flush: a session has nothing unsent (the window is held while the sheet is up). */
export interface ExportSessionDeps {
  /** The save panel is up (a sheet that holds the window) or gone. */
  setPanel(open: boolean): void;
  /** Resolves `closed` when the panel has closed (the windowState push); `stop` unsubscribes. */
  watchPanel(): { closed: Promise<void>; stop(): void };
  /** The call, behind the busy toast whose clock starts when the panel has closed; null when the panel was cancelled. */
  run(conversationId: string, countFrom: Promise<void>): Promise<{ path: string } | null>;
  /** The done toast's action: its label and what it does (shows the file in its folder). */
  revealLabel: string;
  reveal(): void;
  show(data: ToastData): void;
  log(e: unknown): void;
}

/**
 * 세션 내보내기…, one at a time (as the other exports: main remembers one last export, and the window is held while the panel is up). A failure is
 * one error toast titled with main's cause, which already says what to do (spec 17 has no line of its own for it).
 */
export function createExportSession(deps: ExportSessionDeps): (conversationId: string) => Promise<void> {
  let running = false;
  return async function exportSession(conversationId: string): Promise<void> {
    if (running) return;
    running = true;
    deps.setPanel(true);
    const panel = deps.watchPanel();
    void panel.closed.then(() => deps.setPanel(false));
    try {
      const saved = await deps.run(conversationId, panel.closed);
      if (saved) deps.show({ kind: 'success', title: t.tutor.exportSession.saved, testId: 'export-session-done', action: { label: deps.revealLabel, testId: 'export-reveal', onAction: deps.reveal } });
    } catch (e) {
      if (!(e instanceof ApiError)) deps.log(e);
      deps.show({ kind: 'error', title: e instanceof ApiError ? e.message : t.toast.actionFailed, testId: 'export-session-failed' });
    } finally {
      panel.stop();
      deps.setPanel(false);
      running = false;
    }
  };
}
