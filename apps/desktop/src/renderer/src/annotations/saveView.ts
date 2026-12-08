import type { ErrorCode } from '@learn/domain';
import type { SaveState } from './annotationStore';

/** Why the save failed, as the failure pop-over words it (spec 17 has one sentence for each; P-4). */
export type SaveFailureCause = 'diskFull' | 'readOnly' | 'other';
/** What the save chip draws (spec 7.7). `saved.at` is the ISO time of the last committed save. */
export type ChipView = { kind: 'none' } | { kind: 'saving' } | { kind: 'saved'; at: string } | { kind: 'failed'; cause: SaveFailureCause };

/** A save shorter than this is never drawn as "저장하는 중": the chip goes straight to "저장됨" (no flicker). */
export const SAVING_SHOWN_AFTER_MS = 300;

export function saveFailureCause(code: ErrorCode | null): SaveFailureCause {
  if (code === 'DISK_FULL') return 'diskFull';
  if (code === 'PERMISSION_DENIED') return 'readOnly';
  return 'other';
}

/**
 * The chip for an item's save state at `nowMs` (the store's `nowMs` clock). It stands only once something was changed in this
 * tab (N19), and then for good. A save that has lasted under 300 ms keeps showing the last "저장됨"; the first save of a tab, which has
 * none yet, shows nothing for that long, so nothing flashes. A failure shows at once.
 */
export function chipView(save: SaveState, nowMs: number): ChipView {
  if (!save.touched) return { kind: 'none' };
  if (save.state === 'failed') return { kind: 'failed', cause: saveFailureCause(save.code) };
  const lastSaved: ChipView = save.savedAt !== null ? { kind: 'saved', at: save.savedAt } : { kind: 'none' };
  if (save.state === 'saving') return nowMs - save.since >= SAVING_SHOWN_AFTER_MS ? { kind: 'saving' } : lastSaved;
  // 'saved'; or 'idle' after a reset (a version conflict) or before the first change has left its 500 ms.
  return lastSaved;
}

/** Milliseconds until `chipView` changes with no state change (a young save turning into "saving"), or null: the caller sets one timer, not a ticker. */
export function chipDelay(save: SaveState, nowMs: number): number | null {
  if (!save.touched || save.state !== 'saving') return null;
  const left = SAVING_SHOWN_AFTER_MS - (nowMs - save.since);
  return left > 0 ? left : null;
}
