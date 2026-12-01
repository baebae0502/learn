import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * On macOS Playwright sends a chord with the Cocoa editing command the Mac binds to it: ⌃A is moveToBeginningOfParagraph, ⌃E the end,
 * ⌃K deleteToEndOfParagraph — not select all, which is ⌘A (Meta+KeyA: selectAll). A spec that presses Control+<letter> to edit a field passes on Linux and does
 * something else on the Mac runner: Mac run 46592408115 lost ten tests to `Control+a` then Delete, which took out the first character
 * instead of the text. ControlOrMeta is the chord that means the same on both.
 */
const DIR = path.dirname(new URL(import.meta.url).pathname);
const CONTROL_LETTER = /\b(?:press|down)\(\s*['"`]Control\+[A-Za-z]['"`]/g;

describe('the specs press no Control+<letter> chord (a Cocoa editing command on the Mac runner)', () => {
  it('every spec and helper uses ControlOrMeta for an editing chord', () => {
    const found: string[] = [];
    for (const name of fs.readdirSync(DIR)) {
      if (!name.endsWith('.ts') || name.endsWith('.unit.ts')) continue;
      const lines = fs.readFileSync(path.join(DIR, name), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (CONTROL_LETTER.test(line)) found.push(`${name}:${i + 1}: ${line.trim()}`);
        CONTROL_LETTER.lastIndex = 0;
      });
    }
    expect(found).toEqual([]);
  });
});
