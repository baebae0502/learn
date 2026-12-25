import { useEffect, type RefObject } from 'react';
import { lastInput } from '../ui/inputModality';

/**
 * The reader stages' focus ring (Mac critique M2; review I1 and its ruling).
 *
 * The ring follows `:focus-visible`, as every ring in the app does: Chromium shows it after keyboard input. A registered command shortcut
 * quiets it: a key the keymap ran (H U N P E, esc, K J L …) or a menu accelerator (⌘Z ⇧⌘Z ⌘R ⌥⌘1–5 …: `menuCommand` with `byKey`).
 * Chromium counts any key without ⌘, ⌥ or ctrl as keyboard input (KeyboardEventManager → Node::UpdateHadKeyboardEvent) and keeps every later
 * focus visible until a pointer press focuses another element (Element::SetFocused, SelectorChecker::MatchesFocusVisiblePseudoClass,
 * Chromium 152). So after a drag and H the page's text layer (pdf.js gives each a tab stop) rang, and the stage rang whenever a command
 * gave it the focus back: 54 of the Mac demo's 132 PDF seconds. The next navigation key lets the ring follow `:focus-visible` again: Tab
 * and ⇧Tab, F6 and ⇧F6, the arrows, and esc out of a field or a pop-up (the keyboard's way back to the stage). A pointer press keeps the
 * state as it is (ruling on the Mac critique's re-check, finding 7): a press on a mark moves no focus, so the text layer stays
 * `:focus-visible` and a press that woke the rings brought H's ring back round the page; a press that does move the focus is a pointer
 * focus, which Chromium does not show anyway.
 *
 * The state is the root's `data-stage-ring-quiet`; the screens' CSS draws no stage ring under it (pdf-viewer.css, video.css).
 */
export type RingInput = { kind: 'pointer' } | { kind: 'key'; key: string; modified: boolean; inField: boolean; command: boolean } | { kind: 'accelerator' };

/** A key that moves the focus through the window, not a command. */
export function isNavigationKey(input: { key: string; modified: boolean; inField: boolean }): boolean {
  if (input.modified) return false;
  return input.key === 'Tab' || input.key === 'F6' || input.key.startsWith('Arrow') || (input.key === 'Escape' && input.inField);
}

/** Whether the stage rings are quiet after an input, from whether they were. */
export function ringsQuietAfter(quiet: boolean, input: RingInput): boolean {
  if (input.kind === 'pointer') return quiet;
  if (input.kind === 'accelerator') return true;
  if (isNavigationKey(input)) return false;
  return input.command ? true : quiet;
}

export const RING_QUIET_ATTRIBUTE = 'data-stage-ring-quiet';

/** Tells the rings about an input: the root's mark follows ringsQuietAfter. */
export function noteRingInput(input: RingInput, root: HTMLElement = document.documentElement): void {
  const quiet = root.hasAttribute(RING_QUIET_ATTRIBUTE);
  const next = ringsQuietAfter(quiet, input);
  if (next !== quiet) root.toggleAttribute(RING_QUIET_ATTRIBUTE, next);
}

/**
 * A reader opened from the keyboard (↩ on its row, the palette) takes the focus on its stage, as a reader shown again takes it back
 * (ReaderTabs): the keyboard user's next keys are the reader's and the ring shows where the focus is. Only when nothing has the focus (the
 * row that opened it went with the library's view), and never after a pointer: a double click leaves the focus where it was.
 */
export function useKeyboardOpenFocus(stageRef: RefObject<HTMLElement | null>, shown: boolean): void {
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !shown) return;
    const free = document.activeElement === null || document.activeElement === document.body;
    if (free && lastInput() === 'keyboard') stage.focus({ preventScroll: true });
  }, [stageRef, shown]);
}
