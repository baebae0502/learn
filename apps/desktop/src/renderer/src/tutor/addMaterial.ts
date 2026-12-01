import { TUTOR_LIMITS } from '@learn/domain';
import { atInsertion } from './atTrigger';
import { draftKey } from './tutorStore';
import type { ReaderScope } from '../viewers/readerScope';

/** The part of the composer's text area this needs (a fake one in the unit test). */
export interface ComposerInput {
  value: string;
  selectionEnd: number | null;
  readOnly: boolean;
  disabled: boolean;
  maxLength?: number;
  focus(): void;
  setRangeText(text: string, start: number, end: number, mode: 'end'): void;
  dispatchEvent(e: Event): boolean;
}

/** The composer's text area that is on screen: the panels of tabs not shown are hidden, so only the one the user sees has boxes. */
export function shownComposerInput(): HTMLTextAreaElement | null {
  if (typeof document === 'undefined') return null;
  for (const el of document.querySelectorAll<HTMLTextAreaElement>('[data-testid="tutor-input"]')) if (el.getClientRects().length > 0) return el;
  return null;
}

/**
 * 자료 더하기… (spec 5.1: the palette's and the composer button's way): the tutor is shown, an @ goes in at the caret of the composer's text —
 * with a space first when a letter stands before it — and the picker is asked for (the tab's `pickerOpen`, which the picker reads).
 * The text goes in through the text area, so its own change handling keeps the draft; where it cannot be reached (the panel was folded and
 * is not drawn yet) the @ goes to the end of the draft and the composer is asked for the focus. A read-only composer (a question on its
 * way or waiting) takes nothing, and the picker is not asked for.
 */
export function addMaterial(scope: ReaderScope, input: ComposerInput | null, show: () => void): void {
  show();
  const tab = scope.tutor.getState();
  if (input !== null) {
    if (input.readOnly || input.disabled) return;
    const caret = input.selectionEnd ?? input.value.length;
    input.focus();
    // setRangeText ignores maxLength, so a full field takes nothing rather than going over it.
    const put = atInsertion(input.value, caret);
    if (input.value.length + put.length > (input.maxLength !== undefined && input.maxLength > 0 ? input.maxLength : TUTOR_LIMITS.questionChars)) return;
    input.setRangeText(put, caret, caret, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    const key = draftKey(tab.conversationId, scope.id);
    const text = tab.drafts[key] ?? '';
    const put = atInsertion(text, text.length);
    if (text.length + put.length > TUTOR_LIMITS.questionChars) return;
    tab.setDraft(key, text + put);
    tab.focusComposer();
  }
  tab.setPickerOpen(true);
}
