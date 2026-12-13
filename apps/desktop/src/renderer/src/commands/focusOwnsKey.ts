/*
 * The renderer keymap sits in the window's capture phase, ahead of the element that has the focus, so a key a focused control
 * uses itself would be taken before the control sees it. A command's key spec marked `yields` gives way when this says the
 * focus owns the key: Space on a button presses it, the arrows on a slider move it, esc inside a menu closes the menu.
 */

/** The part of an element this reads; the unit tests give it without a DOM. */
interface Focused {
  tagName: string;
  parentElement: Focused | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
}

const isElement = (t: EventTarget | null): t is EventTarget & Focused => t !== null && typeof (t as Partial<Focused>).getAttribute === 'function';

const PRESS_ROLES: ReadonlySet<string> = new Set(['button', 'link', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'tab', 'checkbox', 'radio', 'switch']);
const ARROW_ROLES: ReadonlySet<string> = new Set(['slider', 'tab', 'radio', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'treeitem', 'row', 'gridcell', 'spinbutton']);
const PRESS_KEYS: ReadonlySet<string> = new Set(['Space', 'Enter']);
const MOVE_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
const TYPEAHEAD_ROLES: ReadonlySet<string> = new Set(['row', 'treeitem', 'gridcell', 'option', 'listbox', 'tree', 'treegrid', 'grid']);
/** A list box moves along its list only: left and right are not its keys. */
const LIST_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * ⌫ and Delete are the annotation command's (annotation.delete) only where the marks are: the reader's stage and the fields of notes and
 * memos, which carry `data-annotation-keys`, and the document's body. Anywhere else the focus keeps them: the tab strip closes its tab, a
 * tag chip takes its tag off, and a control that deletes with them keeps doing it.
 */
const DELETE_KEYS: ReadonlySet<string> = new Set(['Backspace', 'Delete']);
function ownsDelete(target: Focused): boolean {
  const tag = target.tagName.toLowerCase();
  if (tag === 'body' || tag === 'html') return false;
  for (let el: Focused | null = target; el; el = el.parentElement) if (el.hasAttribute('data-annotation-keys')) return false;
  return true;
}

function inArrowGroup(target: Focused): boolean {
  for (let el: Focused | null = target; el; el = el.parentElement) if (el.hasAttribute('data-arrow-group')) return true;
  return false;
}

/** Whether the element names `code` (Space or Enter, unmodified) among its own keys in aria-keyshortcuts. */
const namesKey = (target: Focused, code: string): boolean => (target.getAttribute('aria-keyshortcuts') ?? '').split(/\s+/).includes(code);

export function focusOwnsKey(target: EventTarget | null, code: string): boolean {
  if (!isElement(target)) return false;
  if (DELETE_KEYS.has(code)) return ownsDelete(target);
  const role = target.getAttribute('role') ?? '';
  const tag = target.tagName.toLowerCase();
  // A focus that names the key as its own (aria-keyshortcuts — the 시간 메모 pane's check question folds with Space) keeps it too.
  if (PRESS_KEYS.has(code)) return tag === 'button' || (tag === 'a' && target.hasAttribute('href')) || PRESS_ROLES.has(role) || namesKey(target, code);
  if (MOVE_KEYS.has(code)) {
    if (role === 'option') return LIST_KEYS.has(code);
    // A button of a tool group that moves along its buttons with the arrows (the PDF toolbar's tools, the drawing bar's pen, eraser and colour).
    if (tag === 'button' && inArrowGroup(target)) return true;
    return ARROW_ROLES.has(role) || (tag === 'input' && target.getAttribute('type') === 'range');
  }
  // A tree's or grid's own typeahead: a letter typed on a row, an option or anything inside such a list finds the item, so the single-letter commands (H U N P E) stay out of it.
  if (code.startsWith('Key')) {
    for (let el: Focused | null = target; el; el = el.parentElement) if (TYPEAHEAD_ROLES.has(el.getAttribute('role') ?? '')) return true;
  }
  if (code === 'Escape') {
    for (let el: Focused | null = target; el; el = el.parentElement) {
      const r = el.getAttribute('role');
      if (r === 'menu' || r === 'dialog') return true;
    }
  }
  return false;
}

/**
 * The focus is inside an open menu or list pop-up (react-aria marks its popover with `data-trigger`): the letters there are the list's
 * own typeahead, so the registry's single-letter keys stay out of it.
 */
export function inOpenPopup(target: EventTarget | null): boolean {
  if (!isElement(target)) return false;
  for (let el: Focused | null = target; el; el = el.parentElement) if (el.hasAttribute('data-trigger')) return true;
  return false;
}
