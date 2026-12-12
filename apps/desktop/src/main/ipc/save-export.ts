import path from 'node:path';
import { BrowserWindow, dialog, type IpcMainInvokeEvent, type SaveDialogOptions } from 'electron';
import { LearnError } from '@learn/domain';
import { exportDestinationRefusal } from '@learn/library';
import { mainStrings } from '../strings';
import { rememberExport } from './library';
import type { IpcDeps } from './register';

/** What an export writes and how, for the one save-panel path (saveExport). */
export interface SaveExportSpec<T> {
  options: SaveDialogOptions;
  /** Read again after the panel (what is exported may be gone); throws NOT_FOUND to stop. */
  reread(): T;
  write(file: string, value: T): Promise<void>;
  /** What a failed write is told as (exportError, or the notes' own words). */
  failure(e: unknown): unknown;
  /** Whether the folder is the next panel's default (rememberExport). */
  remember: boolean;
}

/** The local time as it is read in an exported file ("2026. 12. 2. 오후 3:12"). */
export function shownTime(d: Date): string {
  return d.toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
}

/**
 * The save panel of every export but the copy's (임시 내보내기, 필기 내보내기…, 세션 내보내기…): a sheet on the asking window; nothing into
 * the library; what is exported read again after the last wait and before the write (the panel may have been up a long time); the folder
 * remembered once written, when asked. null when the panel was cancelled.
 */
export async function saveExport<T>(event: IpcMainInvokeEvent, deps: IpcDeps, spec: SaveExportSpec<T>): Promise<{ path: string } | null> {
  const win = BrowserWindow.fromWebContents(event.sender);
  const res = win ? await deps.windows.asSheet(win, () => dialog.showSaveDialog(win, spec.options)) : await dialog.showSaveDialog(spec.options);
  if (res.canceled || !res.filePath) return null;
  if (!path.isAbsolute(res.filePath)) throw new LearnError('VALIDATION_FAILED', mainStrings.badRequest);
  const file = res.filePath;
  try {
    // Never into the library (the root, assets/, staging/): a stored copy could be replaced, and the check lists strays under assets/.
    // The helper compares a source with the destination; the library's own folder stands in for it, so only "inside the library" answers.
    const root = deps.getContext().layout.root;
    if ((await exportDestinationRefusal(root, file, root)) !== null) throw new LearnError('VALIDATION_FAILED', mainStrings.exportCopy.inLibrary);
  } catch (e) {
    throw spec.failure(e);
  }
  // After the last wait: what is written is what is there now.
  const value = spec.reread();
  try {
    await spec.write(file, value);
  } catch (e) {
    throw spec.failure(e);
  }
  if (spec.remember) rememberExport(file);
  return { path: file };
}
