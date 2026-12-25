import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

/** The group's buttons in order. */
const buttonsOf = (group: HTMLElement | null): HTMLElement[] => (group ? Array.from(group.querySelectorAll<HTMLElement>('button')) : []);

/**
 * One tab stop and the arrows between the buttons of a tool group (a toolbar's roving focus; ← → Home End), shared by the PDF toolbar's tools and the still-frame
 * drawing bar's pen, eraser and colour. The group is a toolbar of its own inside a bar, which a react-aria Toolbar would turn into a plain group; it carries
 * `data-arrow-group`, which tells the window's keymap that the arrows are the group's (commands/focusOwnsKey.ts). `tabbable(i)` says which button is in the tab order.
 */
export function useToolRoving() {
  const group = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState(0);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
    const buttons = buttonsOf(group.current);
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const to = e.key === 'ArrowRight' ? (at + 1) % buttons.length : e.key === 'ArrowLeft' ? (at + buttons.length - 1) % buttons.length : e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    buttons[to]!.focus();
  };
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const at = buttonsOf(group.current).indexOf(e.target as HTMLElement);
    if (at >= 0) setStop(at);
  };
  return { group, onKeyDown, onFocus, tabbable: (i: number) => stop === i };
}
