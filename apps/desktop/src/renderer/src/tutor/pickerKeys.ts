import { isComposingKey } from '../ui/ime';

/**
 * What a key does while the @ picker is open: move the cursor row, pick it, close, or (↩ with nothing to pick) only keep the question from
 * being sent. `leave`: Tab on a row that cannot be taken takes nothing and is not the picker's — the focus moves on as it always does, and the
 * picker closes with the blur.
 */
export type PickerKey = 'next' | 'prev' | 'pick' | 'close' | 'swallow' | 'leave' | null;

/**
 * Spec 5.1: ↑↓ move the cursor row, ↩ and Tab pick it, esc closes (the text stays). A key of a Korean composition is the IME's (T1a 8.11).
 * The cursor may stand on a row that cannot be taken (its reason is then shown): ↩ does nothing there and is the picker's all the same (it must
 * not send the question), while Tab takes nothing and lets the focus move on.
 * With no row at all ↩ is still the picker's, so the question is not sent with its "@…"; Tab then goes on to the next control.
 */
export function pickerKey(e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }, s: { canPick: boolean; onRow?: boolean }): PickerKey {
  if (isComposingKey(e)) return null;
  if (e.key === 'ArrowDown') return 'next';
  if (e.key === 'ArrowUp') return 'prev';
  if (e.key === 'Escape') return 'close';
  if (e.shiftKey) return null;
  if (e.key === 'Enter') return s.canPick ? 'pick' : 'swallow';
  if (e.key === 'Tab') return s.canPick ? 'pick' : s.onRow === true ? 'leave' : null;
  return null;
}

/** The cursor row after ↑ (`dir` -1) or ↓ (1) over `count` rows: the next one, the end where there is none; from nowhere (-1) the first (↓) or the last (↑); -1 with no rows. */
export function nextActive(count: number, from: number, dir: 1 | -1): number {
  if (count === 0) return -1;
  if (from < 0) return dir === 1 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, from + dir));
}
