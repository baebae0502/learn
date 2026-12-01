import type { LearnEventMap } from '@learn/domain';
import { ApiError } from '../api';

/** The reader and the trash (spec 4.6): `yes` the notice shows; `back` restored, the notice stays until the item reads again. */
export type TrashedState = 'no' | 'yes' | 'back';

/** The state after a library notice: only one about this item counts — trashed, restored, or purged (then the not-found notice). */
export function trashedAfter(state: TrashedState, change: Pick<LearnEventMap['libraryChanged'], 'reason' | 'itemIds'>, itemId: string): TrashedState {
  if (!change.itemIds?.includes(itemId)) return state;
  if (change.reason === 'trash') return 'yes';
  if (change.reason === 'restore') return state === 'no' ? 'no' : 'back';
  if (change.reason === 'purge') return 'no';
  return state;
}

/**
 * What the read a tab opens with says: `wait` for it; `notFound` (library.get hides the trash, so it is asked where the trash is visible);
 * `read`. Fetched but pending again is no outcome: another reader of the item (the inspector's 정보 pane) that subscribes right after a
 * failed read reads it again, and TanStack Query v5 puts a query with no data back to pending for that read — the tab may never have
 * been drawn with the failure. It waits for that read.
 */
export type OpeningRead = 'wait' | 'notFound' | 'read';
export function openingRead(read: { isFetchedAfterMount: boolean; isPending: boolean; isError: boolean; error: unknown }): OpeningRead {
  if (!read.isFetchedAfterMount || read.isPending) return 'wait';
  return read.isError && read.error instanceof ApiError && read.error.code === 'NOT_FOUND' ? 'notFound' : 'read';
}

/** The reader gives way to its open-failed notice only when the item could not be read at all, or is gone (NOT_FOUND). */
export function readerLost(read: { isError: boolean; data: unknown; error: unknown }): boolean {
  if (!read.isError) return false;
  return read.data === undefined || (read.error instanceof ApiError && read.error.code === 'NOT_FOUND');
}
