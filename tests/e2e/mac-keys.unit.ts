import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * On macOS Playwright sends a chord with the Cocoa editing command the Mac binds to it: ⌃A is moveToBeginningOfParagraph, ⌃E the end,
 * ⌃K deleteToEndOfParagraph — not select all, which is ⌘A (Meta+KeyA: selectAll). A spec that presses Control+<letter> to edit a field passes on Linux and does
 * something else on the Mac runner: Mac run 46592408115 lost ten tests to `Control+a` then Delete, which took out the first character
 * instead of the text. ControlOrMeta is the chord that means the same on both.
 *
 * Any string literal that is exactly such a chord counts, not only the argument of press(): a chord kept in a constant or a table reaches press() later.
 * A line that picks the chord by platform (`IS_MAC ? 'Meta+V' : 'Control+V'`) is the safe form and passes. A template that builds one (`Control+${letter}`) cannot be read statically, so it is reported too.
 */
const DIR = path.dirname(new URL(import.meta.url).pathname);
export const CONTROL_LETTER = /(['"`])Control\+(?:Shift\+)?[A-Za-z]\1|`Control\+(?:Shift\+)?\$\{/;

/** A chord chosen by platform: Control+<letter> is what Linux and Windows get, the Meta one is the Mac's. */
const BY_PLATFORM = /IS_MAC\s*\?\s*['"`]Meta\+/;

/** Every .ts file under `dir` (visual/ and any other folder included) except the guards' own tests. */
export function specFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return specFiles(full);
    return e.name.endsWith('.ts') && !e.name.endsWith('.unit.ts') ? [full] : [];
  });
}

export function chordsIn(source: string): string[] {
  return source.split('\n').flatMap((line, i) => (CONTROL_LETTER.test(line) && !BY_PLATFORM.test(line) ? [`${i + 1}: ${line.trim()}`] : []));
}

describe('the specs press no Control+<letter> chord (a Cocoa editing command on the Mac runner)', () => {
  it('finds the chords it is meant to find (positive control)', () => {
    expect(chordsIn("await page.keyboard.press('Control+a');")).toHaveLength(1);
    expect(chordsIn('await page.keyboard.press("Control+Shift+k");')).toHaveLength(1);
    expect(chordsIn("const SELECT_ALL = 'Control+a';")).toHaveLength(1);
    expect(chordsIn('press(`Control+${letter}`)')).toHaveLength(1);
    expect(chordsIn("const V = IS_MAC ? 'Meta+V' : 'Control+V';")).toEqual([]);
    expect(chordsIn("press('ControlOrMeta+a'); press('Control+ArrowLeft'); press('Control')")).toEqual([]);
  });

  it('scans the folders below it too', () => {
    const files = specFiles(DIR).map((f) => path.relative(DIR, f));
    expect(files.some((f) => f.startsWith(`visual${path.sep}`))).toBe(true);
    expect(files).toContain('palette.spec.ts');
  });

  it('every spec and helper uses ControlOrMeta for an editing chord', () => {
    const found = specFiles(DIR).flatMap((file) => chordsIn(fs.readFileSync(file, 'utf8')).map((l) => `${path.relative(DIR, file)}:${l}`));
    expect(found).toEqual([]);
  });
});
