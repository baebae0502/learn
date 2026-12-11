import { useEffect, type RefObject } from 'react';

/**
 * A reader stage's ring is for keyboard navigation (Mac critique M2). Chromium makes the focused element `:focus-visible` after any key
 * pressed without ⌘, ⌥ or ctrl, and keeps every later focus visible until a pointer press focuses another element
 * (KeyboardEventManager → Node::UpdateHadKeyboardEvent; Element::SetFocused; SelectorChecker::MatchesFocusVisiblePseudoClass, Chromium 152).
 * So after a click on the page a tool key (H, P …) rang the page's text layer (pdf.js gives each a tab stop), and a command that put the
 * focus back on the stage rang the stage: 54 of the Mac demo's 132 PDF seconds.
 *
 * The stage says how the focus came into it, `data-focus-from`: "keyboard" when it came by keyboard navigation (Tab and ⇧Tab, F6, esc out of a
 * field or a pop-up, ↩ or space on a control that hands the focus on), "other" when it came by a pointer press or by the app after a shortcut
 * or a command. The screens' CSS draws the ring for "keyboard" only. A shortcut key or a command inside the stage leaves the mark as it was.
 */
export const isNavigationKey = (e: Pick<KeyboardEvent, 'key'>, active: Element | null): boolean =>
  e.key === 'Tab' ||
  e.key === 'F6' ||
  // esc out of a field or a pop-up; or with the focus let go to the body while a pop-up is up (its pressed button went with its state).
  (e.key === 'Escape' && active !== null && (isField(active) || active.closest(POPUP) !== null || (active === document.body && document.querySelector(POPUP) !== null))) ||
  // ↩ or space on a control that hands the focus on (영역 붙이기's button, a pop-up's row, the page field): the keyboard user's own move.
  ((e.key === 'Enter' || e.key === ' ') && active !== null && active.matches(ACTIVATES));

const isField = (el: Element): boolean => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
const POPUP = '[role="dialog"], [role="menu"], [role="listbox"]';
const CONTROLS = `${POPUP}, [role="toolbar"], button, input, textarea, select, a[href]`;
const ACTIVATES = 'button, a[href], input, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="tab"]';

/** How long after a navigation key a focus arriving counts as its: a pop-up's close gives the focus back a render or two after its esc. */
export const NAVIGATION_FOCUS_MS = 300;

export function trackFocusOrigin(stage: HTMLElement, now: () => number = () => performance.now()): () => void {
  let navigatedAt = Number.NEGATIVE_INFINITY;
  let byKeyboard = false;
  const onKey = (e: KeyboardEvent) => {
    if (isNavigationKey(e, document.activeElement)) navigatedAt = now();
  };
  // The first focus move after a navigation key is that key's, wherever it lands; any later one is not (a menu's esc gives the focus to its
  // button first, and a focus the app moves in afterwards is the app's). Taken on the document's capture, before the stage hears of it.
  const onAnyFocus = () => {
    byKeyboard = now() - navigatedAt <= NAVIGATION_FOCUS_MS;
    navigatedAt = Number.NEGATIVE_INFINITY;
  };
  const onFocusIn = () => stage.setAttribute('data-focus-from', byKeyboard ? 'keyboard' : 'other');
  // A press on the page while the stage has the focus already moves none: the focus is the pointer's from now on. A press on a control or a
  // pop-up in the stage (the find bar, the selection pop-up, a mark's pop-over) is not one on the page and leaves the mark as it was.
  const onPointer = (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest(CONTROLS) !== null) return;
    stage.setAttribute('data-focus-from', 'other');
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onAnyFocus, true);
  stage.addEventListener('focusin', onFocusIn);
  stage.addEventListener('pointerdown', onPointer, true);
  return () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onAnyFocus, true);
    stage.removeEventListener('focusin', onFocusIn);
    stage.removeEventListener('pointerdown', onPointer, true);
  };
}

/** trackFocusOrigin on the stage the ref holds, for as long as the reader is mounted. */
export function useFocusOriginRing(stageRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    return trackFocusOrigin(stage);
  }, [stageRef]);
}
