import { describe, expect, it } from 'vitest';
import { RING_QUIET_ATTRIBUTE, isNavigationKey, noteRingInput, ringsQuietAfter, type RingInput } from './stageFocus';

const key = (k: string, o: { command?: boolean; modified?: boolean; inField?: boolean } = {}): RingInput => ({ kind: 'key', key: k, command: o.command ?? false, modified: o.modified ?? false, inField: o.inField ?? false });

describe('the keys that move the focus (they let the stage rings follow :focus-visible again)', () => {
  it('Tab, ⇧Tab, F6, ⇧F6 and the four arrows', () => {
    for (const k of ['Tab', 'F6', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) expect(isNavigationKey({ key: k, modified: false, inField: false }), k).toBe(true);
  });
  it('esc out of a field or a pop-up, and not on the stage (there it is the tools\' esc, a command)', () => {
    expect(isNavigationKey({ key: 'Escape', modified: false, inField: true })).toBe(true);
    expect(isNavigationKey({ key: 'Escape', modified: false, inField: false })).toBe(false);
  });
  it('not a chord (⌃Tab, ⌥⌘← are commands), and not ↩, space or a letter', () => {
    expect(isNavigationKey({ key: 'Tab', modified: true, inField: false })).toBe(false);
    expect(isNavigationKey({ key: 'ArrowLeft', modified: true, inField: false })).toBe(false);
    for (const k of ['Enter', ' ', 'h', 'z']) expect(isNavigationKey({ key: k, modified: false, inField: false }), k).toBe(false);
  });
});

describe('the stage rings after an input (ruling on review I1)', () => {
  it('a command key quiets them: H, U, N, P, E, esc on the stage, K', () => {
    for (const k of ['h', 'u', 'n', 'p', 'e', 'Escape', 'k']) expect(ringsQuietAfter(false, key(k, { command: true })), k).toBe(true);
  });
  it('a menu accelerator quiets them: ⌘Z, ⇧⌘Z, ⌘R, ⌥⌘4', () => {
    expect(ringsQuietAfter(false, { kind: 'accelerator' })).toBe(true);
  });
  it('a navigation key or a pointer press wakes them, even when the key also runs a command (F6, ← on a video)', () => {
    expect(ringsQuietAfter(true, key('Tab'))).toBe(false);
    expect(ringsQuietAfter(true, key('F6', { command: true }))).toBe(false);
    expect(ringsQuietAfter(true, key('ArrowLeft', { command: true }))).toBe(false);
    expect(ringsQuietAfter(true, key('Escape', { inField: true }))).toBe(false);
    expect(ringsQuietAfter(true, { kind: 'pointer' })).toBe(false);
  });
  it('any other key leaves them as they were: ↩ that opens a reader, ↩ on the stage, typing', () => {
    expect(ringsQuietAfter(false, key('Enter'))).toBe(false);
    expect(ringsQuietAfter(true, key('Enter'))).toBe(true);
    expect(ringsQuietAfter(true, key('a', { inField: true }))).toBe(true);
    expect(ringsQuietAfter(false, key('a', { inField: true }))).toBe(false);
  });
  it('the sequence of the review: ↩ opens (rings), H (quiet), ⌘Z (quiet), Tab (rings)', () => {
    let quiet = false;
    quiet = ringsQuietAfter(quiet, key('Enter'));
    expect(quiet).toBe(false);
    quiet = ringsQuietAfter(quiet, key('h', { command: true }));
    expect(quiet).toBe(true);
    quiet = ringsQuietAfter(quiet, { kind: 'accelerator' });
    expect(quiet).toBe(true);
    quiet = ringsQuietAfter(quiet, key('Tab'));
    expect(quiet).toBe(false);
  });
});

describe('the root carries the state', () => {
  it('sets and clears its attribute only when the state changes', () => {
    const attrs = new Set<string>();
    let writes = 0;
    const root = {
      hasAttribute: (n: string) => attrs.has(n),
      toggleAttribute: (n: string, on: boolean) => {
        writes++;
        if (on) attrs.add(n);
        else attrs.delete(n);
        return on;
      },
    } as unknown as HTMLElement;
    noteRingInput(key('Tab'), root);
    expect(writes).toBe(0);
    noteRingInput(key('h', { command: true }), root);
    expect(attrs.has(RING_QUIET_ATTRIBUTE)).toBe(true);
    noteRingInput({ kind: 'accelerator' }, root);
    expect(writes).toBe(1);
    noteRingInput({ kind: 'pointer' }, root);
    expect(attrs.has(RING_QUIET_ATTRIBUTE)).toBe(false);
    expect(writes).toBe(2);
  });
});
