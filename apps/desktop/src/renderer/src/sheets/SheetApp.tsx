import { useQuery } from '@tanstack/react-query';
import type { SheetResult } from '@learn/domain';
import { api, unwrap } from '../api';
import { DuplicateSheet } from './DuplicateSheet';
import { BackupDoneSheet } from './BackupDoneSheet';
import { RestoreDoneSheet } from './RestoreDoneSheet';
import { LibraryCheckSheet } from './LibraryCheckSheet';
import { PurgeSheet } from './PurgeSheet';
import { UnsavedAnnotationsSheet } from './UnsavedAnnotationsSheet';
import { ShortcutsSheet } from './ShortcutsSheet';

export const resolveSheet = (result: SheetResult): void => void api().sheet.resolve(result);

/** Renderer of a modal sheet window (?window=sheet). Main sizes the window to [data-sheet-root]. */
export function SheetApp() {
  const payload = useQuery({ queryKey: ['sheet', 'payload'], queryFn: () => unwrap(api().sheet.payload()) });
  if (!payload.data) return null;
  const p = payload.data;
  if (p.kind === 'duplicate') return <DuplicateSheet payload={p} />;
  if (p.kind === 'purge') return <PurgeSheet payload={p} />;
  if (p.kind === 'libraryCheck') return <LibraryCheckSheet payload={p} />;
  if (p.kind === 'backupDone') return <BackupDoneSheet payload={p} />;
  if (p.kind === 'restoreDone') return <RestoreDoneSheet payload={p} />;
  if (p.kind === 'unsavedAnnotations') return <UnsavedAnnotationsSheet payload={p} />;
  return <ShortcutsSheet view={p.kind === 'shortcuts' ? p.view : undefined} />;
}
