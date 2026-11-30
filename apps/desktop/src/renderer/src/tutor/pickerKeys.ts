import { isComposingKey } from '../ui/ime';

/** What a key does while the @ picker is open: move the cursor row, pick it, close, or (↩ with nothing to pick) only keep the question from being sent. */
export type PickerKey = 'next' | 'prev' | 'pick' | 'close' | 'swallow' | null;

/**
 * Spec 5.1: ↑↓ move the cursor row, ↩ and Tab pick it, esc closes (the text stays). A key of a Korean composition is the IME's (T1a 8.11).
 * With no row to take ↩ is still the picker's, so the question is not sent with its "@…"; Tab then goes on to the next control.
 */
export function pickerKey(e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }, s: { canPick: boolean }): PickerKey {
  if (isComposingKey(e)) return null;
  if (e.key === 'ArrowDown') return 'next';
  if (e.key === 'ArrowUp') return 'prev';
  if (e.key === 'Escape') return 'close';
  if (e.shiftKey) return null;
  if (e.key === 'Enter') return s.canPick ? 'pick' : 'swallow';
  if (e.key === 'Tab') return s.canPick ? 'pick' : null;
  return null;
}

/** The cursor row after ↑ (`dir` -1) or ↓ (1): the next row that can be taken, the end where there is none; -1 when no row can be taken. */
export function nextActive(canTake: readonly boolean[], from: number, dir: 1 | -1): number {
  if (!canTake.some(Boolean)) return -1;
  if (from < 0) return dir === 1 ? canTake.indexOf(true) : canTake.lastIndexOf(true);
  for (let i = from + dir; i >= 0 && i < canTake.length; i += dir) if (canTake[i]) return i;
  return from;
}
