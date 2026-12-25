import { describe, expect, it } from 'vitest';
import { COMMANDS, type CommandSpec } from '@learn/domain';
import { heldToggle, keyCommand, keyCommands, type KeyLike } from './keymap';

const C: CommandSpec[] = [
  { id: 'view.nextPane', label: '다음 패널로 이동', key: { code: 'F6', inText: true }, contexts: ['app'] },
  { id: 'view.previousPane', label: '이전 패널로 이동', key: { code: 'F6', shift: true, inText: true }, contexts: ['app'] },
  // A letter shortcut as M8 will add (J), to pin the guards now.
  { id: 'nav.back', label: '10초 뒤로', key: { code: 'KeyJ' }, contexts: ['viewer'] },
];
const k = (over: Partial<KeyLike>): KeyLike => ({ code: 'F6', key: 'F6', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 117, ...over });

describe('renderer keymap (ADR-0005 §3)', () => {
  it('matches by physical key and shift', () => {
    expect(keyCommand(k({}), false, C)).toBe('view.nextPane');
    expect(keyCommand(k({ shiftKey: true }), false, C)).toBe('view.previousPane');
    expect(keyCommand(k({ code: 'KeyJ', key: 'ㅓ', keyCode: 74 }), false, C)).toBe('nav.back'); // Korean input source: key is ㅓ, code is KeyJ
  });
  it('ignores IME composition and modifier chords (those belong to the menu)', () => {
    expect(keyCommand(k({ isComposing: true }), false, C)).toBeNull();
    expect(keyCommand(k({ keyCode: 229 }), false, C)).toBeNull();
    expect(keyCommand(k({ metaKey: true }), false, C)).toBeNull();
    expect(keyCommand(k({ ctrlKey: true }), false, C)).toBeNull();
    expect(keyCommand(k({ altKey: true }), false, C)).toBeNull();
  });
  it('letters never fire while typing; keys marked inText (F6) do', () => {
    expect(keyCommand(k({ code: 'KeyJ', key: 'j', keyCode: 74 }), true, C)).toBeNull();
    expect(keyCommand(k({}), true, C)).toBe('view.nextPane');
  });
  it('reads the registry by default: F6 / ⇧F6 are the pane commands', () => {
    expect(keyCommand(k({}), false)).toBe('view.nextPane');
    expect(keyCommand(k({ shiftKey: true }), true)).toBe('view.previousPane');
    expect(keyCommand(k({ code: 'F7', key: 'F7', keyCode: 118 }), false)).toBeNull();
  });
});

describe('the colour keys 1–8 of the registry (spec 4.2)', () => {
  const digit = (n: number, over: Partial<KeyLike> = {}) => k({ code: `Digit${n}`, key: String(n), keyCode: 48 + n, ...over });
  it('are matched by the physical digit key, whatever the input source', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) expect(keyCommand(digit(n), false), `${n}`).toBe(`tag.color${n}`);
    expect(keyCommand(digit(3, { key: 'ㄷ' }), false)).toBe('tag.color3');
  });
  it('never act in a text field, during a composition (keyCode 229 too), with ⌘ ⌃ ⌥ held, or with ⇧ (that is !)', () => {
    expect(keyCommand(digit(1), true)).toBeNull();
    expect(keyCommand(digit(1, { isComposing: true }), false)).toBeNull();
    expect(keyCommand(digit(1, { keyCode: 229 }), false)).toBeNull();
    for (const mod of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey'] as const) expect(keyCommand(digit(1, { [mod]: true }), false), mod).toBeNull();
  });
  it('are 1–8 only: 9 and 0 are not colour keys', () => {
    expect(keyCommand(digit(9), false)).toBeNull();
    expect(keyCommand(k({ code: 'Digit0', key: '0', keyCode: 48 }), false)).toBeNull();
    expect(keyCommand(k({ code: 'Numpad9', key: '9', keyCode: 105 }), false)).toBeNull();
  });
  it('the numeric keypad is the same key: Numpad1–8 run the colour, and do nothing in a text field', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) expect(keyCommand(k({ code: `Numpad${n}`, key: String(n), keyCode: 96 + n }), false), `${n}`).toBe(`tag.color${n}`);
    expect(keyCommand(k({ code: 'Numpad1', key: '1', keyCode: 97 }), true)).toBeNull();
    expect(keyCommand(k({ code: 'Numpad1', key: '1', keyCode: 97, shiftKey: true }), false)).toBeNull();
    expect(keyCommand(digit(1), false)).toBe('tag.color1');
  });
});

describe('a key that yields to the focused control, and a command with a second key', () => {
  const V: CommandSpec[] = [
    { id: 'video.playPause', label: '재생/일시정지', key: { code: 'KeyK' }, alsoKey: { code: 'Space', yields: true }, contexts: ['video'] },
    { id: 'video.back5', label: '5초 뒤로', key: { code: 'ArrowLeft', yields: true }, contexts: ['video'] },
  ];
  const owns = (...codes: string[]) => (code: string) => codes.includes(code);
  it('finds a command by its second key', () => {
    expect(keyCommand(k({ code: 'Space', key: ' ' }), false, V)).toBe('video.playPause');
    expect(keyCommand(k({ code: 'KeyK', key: 'ㅏ' }), false, V)).toBe('video.playPause');
  });
  it('leaves a yielding key to the control that uses it, and only that key', () => {
    expect(keyCommand(k({ code: 'Space', key: ' ' }), false, V, owns('Space'))).toBeNull();
    expect(keyCommand(k({ code: 'ArrowLeft', key: 'ArrowLeft' }), false, V, owns('ArrowLeft'))).toBeNull();
    expect(keyCommand(k({ code: 'KeyK', key: 'k' }), false, V, owns('Space', 'KeyK'))).toBe('video.playPause'); // K does not yield
    expect(keyCommand(k({ code: 'Space', key: ' ' }), false, V, owns('ArrowLeft'))).toBe('video.playPause');
  });
  it('still ignores a letter in a text field', () => {
    expect(keyCommand(k({ code: 'KeyK', key: 'k' }), true, V)).toBeNull();
    expect(keyCommand(k({ code: 'Space', key: ' ' }), true, V)).toBeNull();
  });
});


describe('a held key', () => {
  const V: CommandSpec[] = [
    { id: 'video.playPause', label: '재생/일시정지', key: { code: 'KeyK', noRepeat: true }, alsoKey: { code: 'Space', yields: true, noRepeat: true }, contexts: ['video'] },
    { id: 'video.forward10', label: '10초 앞으로', key: { code: 'KeyL' }, contexts: ['video'] },
    { id: 'video.toggleMute', label: '음소거', key: { code: 'KeyM', noRepeat: true }, contexts: ['video'] },
  ];
  it('does not repeat a toggle: K, Space and M are held toggles, and only while repeating', () => {
    expect(heldToggle(k({ code: 'KeyK', key: 'k', repeat: true }), V)).toBe(true);
    expect(heldToggle(k({ code: 'Space', key: ' ', repeat: true }), V)).toBe(true);
    expect(heldToggle(k({ code: 'KeyM', key: 'm', repeat: true }), V)).toBe(true);
    expect(heldToggle(k({ code: 'KeyK', key: 'k', repeat: false }), V)).toBe(false);
    expect(heldToggle(k({ code: 'KeyK', key: 'k' }), V)).toBe(false);
  });
  it('lets a seek repeat, and a key no command has is no held toggle', () => {
    expect(heldToggle(k({ code: 'KeyL', key: 'l', repeat: true }), V)).toBe(false);
    expect(heldToggle(k({ code: 'KeyQ', key: 'q', repeat: true }), V)).toBe(false);
  });
  it('holds the real registry the same way: play and mute do not repeat; J L ← → , . do', () => {
    for (const code of ['KeyK', 'Space', 'KeyM']) expect(heldToggle(k({ code, key: code, repeat: true })), code).toBe(true);
    for (const code of ['KeyJ', 'KeyL', 'ArrowLeft', 'ArrowRight', 'Comma', 'Period']) expect(heldToggle(k({ code, key: code, repeat: true })), code).toBe(false);
  });
});

describe('a key that two commands share (P-6): every match comes back, in registry order', () => {
  const esc = (over: Partial<KeyLike> = {}) => k({ code: 'Escape', key: 'Escape', keyCode: 27, ...over });
  it('esc is the stage\'s and the annotation tools\'', () => {
    expect(keyCommands(esc(), false)).toEqual(['video.exitFullScreen', 'annotate.select']);
    expect(keyCommand(esc(), false)).toBe('video.exitFullScreen'); // the first match; the available one is the keymap hook's choice
  });
  it('the guards apply to each match: a control that uses esc itself yields it to none of them', () => {
    expect(keyCommands(esc(), false, COMMANDS, (code) => code === 'Escape')).toEqual([]);
    expect(keyCommands(esc(), true)).toEqual([]); // a text field: esc has no `inText`
    expect(keyCommands(esc({ isComposing: true }), false)).toEqual([]);
    expect(keyCommands(esc({ metaKey: true }), false)).toEqual([]);
  });
  it('a key with one command returns it alone, a key with none returns nothing', () => {
    expect(keyCommands(k({ code: 'KeyH', key: 'ㅗ', keyCode: 72 }), false)).toEqual(['annotate.highlight']);
    expect(keyCommands(k({ code: 'KeyH', key: 'h', keyCode: 72 }), true)).toEqual([]); // typing
    expect(keyCommands(k({ code: 'KeyH', key: 'ㅗ', keyCode: 229, isComposing: true }), false)).toEqual([]); // an IME composition
    expect(keyCommands(k({ code: 'F9', key: 'F9', keyCode: 120 }), false)).toEqual([]);
    for (const [code, id] of [['KeyU', 'annotate.underline'], ['KeyN', 'annotate.note'], ['KeyP', 'annotate.pen'], ['KeyE', 'annotate.eraser']] as const) expect(keyCommands(k({ code, key: 'x', keyCode: 65 }), false), code).toEqual([id]);
  });
  it('a command with both keys is found by either, once', () => {
    const two: CommandSpec[] = [{ id: 'video.playPause', label: 'x', key: { code: 'KeyK' }, alsoKey: { code: 'Space' }, contexts: ['video'] }, { id: 'video.slower', label: 'y', key: { code: 'Space' }, contexts: ['video'] }];
    expect(keyCommands(k({ code: 'Space', key: ' ', keyCode: 32 }), false, two)).toEqual(['video.playPause', 'video.slower']);
  });
});

describe('a held annotation key acts once per press (review fix 1)', () => {
  it('H U N P E and esc are held toggles: a repeat is swallowed, the first press is not', () => {
    for (const code of ['KeyH', 'KeyU', 'KeyN', 'KeyP', 'KeyE', 'Escape']) {
      expect(heldToggle(k({ code, key: code, repeat: true })), `${code} held`).toBe(true);
      expect(heldToggle(k({ code, key: code, repeat: false })), `${code} first`).toBe(false);
    }
  });
});

describe('the tool letters H U N P E yield to a tree row that types ahead', () => {
  it('with the focus owning the letter the tool key is left to it; otherwise it is the tool', () => {
    const k = (code: string): KeyLike => ({ code, key: code.slice(3).toLowerCase(), shiftKey: false, altKey: false, ctrlKey: false, metaKey: false } as KeyLike);
    for (const [code, id] of [['KeyH', 'annotate.highlight'], ['KeyU', 'annotate.underline'], ['KeyN', 'annotate.note'], ['KeyP', 'annotate.pen'], ['KeyE', 'annotate.eraser']] as const) {
      expect(keyCommands(k(code), false, COMMANDS, () => true), code).toEqual([]);
      expect(keyCommands(k(code), false, COMMANDS, () => false), code).toEqual([id]);
    }
  });
});
