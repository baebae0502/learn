import { describe, expect, it } from 'vitest';
import { focusOwnsKey, inOpenPopup } from './focusOwnsKey';

/** The few members of an element focusOwnsKey reads (the unit tests run without a DOM). */
interface FakeEl {
  tagName: string;
  attrs: Record<string, string>;
  parentElement: FakeEl | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
}
const el = (tagName: string, attrs: Record<string, string> = {}, parent: FakeEl | null = null): FakeEl => ({
  tagName: tagName.toUpperCase(),
  attrs,
  parentElement: parent,
  getAttribute: (n) => attrs[n] ?? null,
  hasAttribute: (n) => n in attrs,
});
const owns = (target: FakeEl | null, code: string) => focusOwnsKey(target as unknown as EventTarget | null, code);

describe('⌫ and Delete: the annotation command\'s on the reader\'s stage and in the note fields, the focus\'s everywhere else (M9a spec 6.6)', () => {
  it('a tab of the strip and a tag chip keep their own ⌫ and Delete', () => {
    for (const code of ['Backspace', 'Delete']) {
      expect(owns(el('div', { role: 'tab' }), code), code).toBe(true);
      expect(owns(el('button', { 'data-testid': 'tag-chip' }), code), code).toBe(true);
      expect(owns(el('div', { tabindex: '0' }, el('div', {})), code), code).toBe(true);
    }
  });
  it('the stage, a note field and anything inside them leave the keys to the command', () => {
    const stage = el('div', { 'data-annotation-keys': '', tabindex: '0' }, el('body'));
    const field = el('div', { 'data-annotation-keys': '' });
    for (const code of ['Backspace', 'Delete']) {
      expect(owns(stage, code), code).toBe(false);
      expect(owns(el('div', { class: 'textLayer' }, stage), code), code).toBe(false);
      expect(owns(el('button', {}, field), code), code).toBe(false);
    }
  });
  it('the body of the document owns neither', () => {
    expect(owns(el('body'), 'Backspace')).toBe(false);
    expect(owns(el('html'), 'Delete')).toBe(false);
  });
  it('the other keys are not touched by it', () => {
    expect(owns(el('div', { 'data-annotation-keys': '' }), 'Space')).toBe(false);
    expect(owns(el('div', { role: 'tab' }), 'Space')).toBe(true);
  });
});

describe('focusOwnsKey (the focused control keeps its own keys, M8a spec 6.3)', () => {
  it('a button owns Space and Enter; the stage (a tabindex div) owns nothing', () => {
    expect(owns(el('button'), 'Space')).toBe(true);
    expect(owns(el('button'), 'Enter')).toBe(true);
    expect(owns(el('div', { tabindex: '0', role: 'region' }), 'Space')).toBe(false);
    expect(owns(el('div', { tabindex: '0' }), 'ArrowLeft')).toBe(false);
  });
  it('a link and the button-like roles own Space and Enter', () => {
    expect(owns(el('a', { href: '/x' }), 'Space')).toBe(true);
    expect(owns(el('a'), 'Space')).toBe(false);
    for (const role of ['button', 'link', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'tab', 'checkbox', 'radio', 'switch']) {
      expect(owns(el('div', { role }), 'Space'), role).toBe(true);
      expect(owns(el('div', { role }), 'Enter'), role).toBe(true);
    }
    expect(owns(el('div', { role: 'slider' }), 'Space')).toBe(false);
  });
  it('an element that names Space or Enter as its own key (aria-keyshortcuts) owns it: the 시간 메모 pane\'s check question folds with Space, not the video\'s play', () => {
    expect(owns(el('div', { role: 'listitem', 'aria-keyshortcuts': 'Space' }), 'Space')).toBe(true);
    expect(owns(el('div', { role: 'listitem', 'aria-keyshortcuts': 'Enter Space' }), 'Enter')).toBe(true);
    // The other keys it does not name stay the commands', and so does a row that names none (a memo's: Space plays).
    expect(owns(el('div', { role: 'listitem', 'aria-keyshortcuts': 'Space' }), 'Enter')).toBe(false);
    expect(owns(el('div', { role: 'listitem', 'aria-keyshortcuts': 'Shift+Space' }), 'Space')).toBe(false);
    expect(owns(el('div', { role: 'listitem' }), 'Space')).toBe(false);
  });
  it('a slider owns the arrows, Home, End and the page keys (a range input too)', () => {
    for (const code of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
      expect(owns(el('div', { role: 'slider' }), code), code).toBe(true);
      expect(owns(el('input', { type: 'range' }), code), code).toBe(true);
    }
    expect(owns(el('input', { type: 'text' }), 'ArrowLeft')).toBe(false);
  });
  it('a button inside a tool group that moves with the arrows owns them (the PDF toolbar\'s tools, the drawing bar\'s pen); a button elsewhere does not', () => {
    const group = el('div', { role: 'toolbar', 'data-arrow-group': '' });
    const inner = el('span', {}, group);
    for (const code of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      expect(owns(el('button', {}, group), code), code).toBe(true);
      expect(owns(el('button', {}, inner), code), code).toBe(true);
      expect(owns(el('button', {}, el('div', { role: 'toolbar' })), code), `${code} in a toolbar with no arrows of its own`).toBe(false);
    }
  });
  it('a tab, a radio, a menu item, a tree item, a row, a cell and a spin button own the arrows', () => {
    for (const role of ['tab', 'radio', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'treeitem', 'row', 'gridcell', 'spinbutton']) {
      expect(owns(el('div', { role }), 'ArrowLeft'), role).toBe(true);
      expect(owns(el('div', { role }), 'ArrowDown'), role).toBe(true);
    }
  });
  it('an option owns the vertical arrows and the ends, not the horizontal ones', () => {
    expect(owns(el('div', { role: 'option' }), 'ArrowRight')).toBe(false);
    expect(owns(el('div', { role: 'option' }), 'ArrowLeft')).toBe(false);
    for (const code of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown']) expect(owns(el('div', { role: 'option' }), code), code).toBe(true);
  });
  it('Escape belongs to an open menu or dialog around the focus', () => {
    const menu = el('div', { role: 'menu' });
    expect(owns(el('div', { role: 'menuitemradio' }, menu), 'Escape')).toBe(true);
    const dialog = el('div', { role: 'dialog' });
    expect(owns(el('button', {}, el('div', {}, dialog)), 'Escape')).toBe(true);
    expect(owns(el('div', { tabindex: '0' }), 'Escape')).toBe(false);
  });
  it('no focus, a non-element target and other keys own nothing', () => {
    expect(focusOwnsKey(null, 'Space')).toBe(false);
    expect(focusOwnsKey({} as EventTarget, 'Space')).toBe(false);
    expect(owns(el('button'), 'KeyK')).toBe(false);
    expect(owns(el('button'), 'Comma')).toBe(false);
  });
});

describe('focusOwnsKey: a tree row keeps its letters for typeahead (the P of "Part 3" is not the pen)', () => {
  it('a row, a tree item and a grid cell own the letter keys; a plain stage and a button do not', () => {
    for (const role of ['row', 'treeitem', 'gridcell']) {
      expect(owns(el('div', { role }), 'KeyP'), role).toBe(true);
      expect(owns(el('div', { role }), 'KeyH'), role).toBe(true);
    }
    expect(owns(el('div', { role: 'option' }), 'KeyP'), 'a listbox option').toBe(true);
    expect(owns(el('div', { role: 'row' }), 'Digit3')).toBe(false);
    expect(owns(el('div', { tabindex: '0' }), 'KeyP')).toBe(false);
    expect(owns(el('button'), 'KeyP')).toBe(false);
  });
  it('anything inside a listbox or a tree keeps its letters too (a row\'s own child, the list itself)', () => {
    const list = el('div', { role: 'listbox' });
    expect(owns(el('div', { tabindex: '0' }, list), 'KeyN')).toBe(true);
    expect(owns(list, 'KeyN')).toBe(true);
    const tree = el('div', { role: 'treegrid' });
    expect(owns(el('span', {}, el('div', { role: 'row' }, tree)), 'KeyE')).toBe(true);
    expect(owns(el('div', { tabindex: '0' }, el('div', { role: 'region' })), 'KeyN')).toBe(false);
  });
});

describe('inOpenPopup (typeahead of an open menu or list keeps its letters)', () => {
  it('is true inside a react-aria popover and false anywhere else', () => {
    const popover = el('div', { 'data-trigger': 'MenuTrigger' });
    const menu = el('div', { role: 'menu' }, popover);
    expect(inOpenPopup(el('div', { role: 'menuitemradio' }, menu) as unknown as EventTarget)).toBe(true);
    expect(inOpenPopup(el('div', { role: 'option' }, el('div', { role: 'listbox' }, el('div', { 'data-trigger': 'Select' }))) as unknown as EventTarget)).toBe(true);
    expect(inOpenPopup(el('div', { tabindex: '0' }) as unknown as EventTarget)).toBe(false);
    expect(inOpenPopup(el('div', { role: 'listbox' }) as unknown as EventTarget)).toBe(false); // a list in the page (the transcript) is not a pop-up
    expect(inOpenPopup(null)).toBe(false);
  });
});
