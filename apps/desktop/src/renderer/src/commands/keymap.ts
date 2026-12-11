import { useEffect, useLayoutEffect, useRef } from 'react';
import { setInteractionModality } from 'react-aria-components';
import { COMMANDS, type CommandId, type CommandSpec, type KeySpec } from '@learn/domain';
import { isComposingKey } from '../ui/ime';
import { noteKey } from '../ui/inputModality';
import { noteRingInput } from '../viewers/stageFocus';
import { focusOwnsKey, inOpenPopup } from './focusOwnsKey';
import { isEditing } from './isEditing';
import { isCommandEnabled, menuTarget, runCommand, type CommandEnv } from './registry';

export type KeyLike = Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey' | 'isComposing' | 'keyCode'> & { repeat?: boolean };

/**
 * Single-key and function-key shortcuts from the registry's `key` (ADR-0005 §3): compared by `event.code` so the
 * Korean input source does not matter; never during an IME composition, never with ⌘/⌃/⌥ (the menu owns those),
 * and letters never while a text field has focus (only keys marked `inText`, such as F6). A key marked `yields` is left to the
 * focused control when that control uses the key itself (focusOwnsKey). Every command that holds the key is returned, in registry order (P-6):
 * esc is the video stage's and the annotation tools'.
 */
export function keyCommands(e: KeyLike, editing: boolean, commands: readonly CommandSpec[] = COMMANDS, owns: (code: string) => boolean = () => false): CommandId[] {
  if (isComposingKey(e)) return [];
  if (e.altKey || e.ctrlKey || e.metaKey) return [];
  // The numeric keypad is the same key as the digit row ("Numpad1" is "Digit1"), so an external keyboard tags too.
  const code = e.code.replace(/^Numpad(\d)$/, 'Digit$1');
  const matches = (k: KeySpec | undefined): k is KeySpec => k !== undefined && k.code === code && Boolean(k.shift) === e.shiftKey;
  const ids: CommandId[] = [];
  for (const c of commands) {
    const spec = matches(c.key) ? c.key : matches(c.alsoKey) ? c.alsoKey : undefined;
    if (!spec) continue;
    if (editing && !spec.inText) continue;
    // The focused control's own use of the key comes first (Space on a button, the arrows on a slider): the key is left to it.
    if (spec.yields && owns(code)) continue;
    ids.push(c.id);
  }
  return ids;
}

/** The first command `keyCommands` finds: for a key one command holds, the command; the keymap hook itself runs the first one that is available (esc is two). */
export function keyCommand(e: KeyLike, editing: boolean, commands: readonly CommandSpec[] = COMMANDS, owns: (code: string) => boolean = () => false): CommandId | null {
  return keyCommands(e, editing, commands, owns)[0] ?? null;
}

/** A held key that must not run its command again (a toggle: `noRepeat`): the key is still the command's, so it is swallowed, not run. */
export function heldToggle(e: KeyLike, commands: readonly CommandSpec[] = COMMANDS): boolean {
  if (e.repeat !== true) return false;
  const code = e.code.replace(/^Numpad(\d)$/, 'Digit$1');
  return commands.some((c) => [c.key, c.alsoKey].some((k) => k?.noRepeat === true && k.code === code && Boolean(k.shift) === e.shiftKey));
}

export { isEditing };

/**
 * Window-level keydown → registry, in the capture phase on window: ahead of react-aria's LandmarkManager, a document
 * capture listener that takes F6 while a toast is visible (R-1). A key the keymap handles stops here.
 *
 * `active` is false while a modal surface (a sheet, the palette, the drop overlay: MainWindow's one modal predicate,
 * also `env.modal`) owns the keyboard. Its keys then do nothing and still stop here, so that nothing else moves the
 * focus out of that surface either (F6 to a toast). Otherwise the registry decides, an import included: F6 is a
 * `duringWork` command.
 *
 * Because the keys it handles stop before the document, react-aria's focus-visible tracking and ours
 * (ui/inputModality.ts) never see them: both are told the keyboard is in use, as their own keydown would have done,
 * so the focus that F6 moves shows its ring and the sidebar's focus rescue treats it as keyboard navigation.
 */
export function useKeymap(env: CommandEnv, active: boolean): void {
  const envRef = useRef(env);
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    envRef.current = env;
    activeRef.current = active;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // An open menu's or list's typeahead is a text entry too: only the keys marked `inText` (F6) go through it.
      const inField = isEditing(e.target) || inOpenPopup(e.target);
      const ring = { kind: 'key', key: e.key, modified: e.metaKey || e.ctrlKey || e.altKey, inField } as const;
      // A navigation key lets the stages' rings follow :focus-visible again (stageFocus.ts); a command key, below, quiets them.
      noteRingInput({ ...ring, command: false });
      const ids = keyCommands(e, inField, COMMANDS, (code) => focusOwnsKey(e.target, code));
      if (ids.length === 0) return;
      // Esc belongs to whatever modal surface is open (a sheet, the palette): a key that is only sometimes a command is not taken for them.
      if (!activeRef.current && e.code === 'Escape') return;
      noteKey(e);
      setInteractionModality('keyboard');
      // A key two commands hold (esc) runs the first of them that is available now; a key none can use is not ours to stop (another view's key).
      // An item command (1–8) acts on the table's selection wherever the focus is (spec 4.2); the others take no target.
      // Holding a toggle's key is not a second press: the first one ran, the repeats are taken and do nothing.
      const env = envRef.current;
      if (activeRef.current) {
        const held = heldToggle(e);
        const taken = ids.some((id) => (held ? isCommandEnabled(id, env, menuTarget(id, env)) : runCommand(id, env, menuTarget(id, env))));
        if (!taken) return;
        noteRingInput({ ...ring, command: true });
      }
      e.preventDefault();
      e.stopPropagation();
    };
    // A pointer press lets the stages' rings follow :focus-visible again (Chromium's own rule then hides a mouse focus's ring).
    const onPointer = () => noteRingInput({ kind: 'pointer' });
    addEventListener('keydown', onKey, { capture: true });
    addEventListener('pointerdown', onPointer, { capture: true });
    return () => {
      removeEventListener('keydown', onKey, { capture: true });
      removeEventListener('pointerdown', onPointer, { capture: true });
    };
  }, []);
}
