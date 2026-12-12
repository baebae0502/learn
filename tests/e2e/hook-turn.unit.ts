import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Playwright's app.evaluate reaches main through the Node inspector, which runs it at the next interrupt check of whatever JavaScript main is
 * running: between the statements of one of main's transactions, or inside better-sqlite3's row callback, where a hook's first statement is
 * refused ("This database connection is busy executing a query"; CI 48798218441 and the M9a Linux runs). A hook of main's `__learnTest` is
 * therefore called through `inMainTurn` (helpers.ts), which waits one setImmediate turn first. This test reads every spec, helper and
 * evidence file and reports each place that reaches `__learnTest` any other way: `.__learnTest.hook(…)` and `.__learnTest['hook'](…)` both.
 * The type declarations (`{ __learnTest: … }`) have no dot before the name and are not reported.
 */
const DIR = path.dirname(new URL(import.meta.url).pathname);
export const HOOK_REACH = /\.__learnTest\b/;

/** Every .ts file under `dir` except the guards' own tests. */
export function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : tsFiles(full);
    return e.name.endsWith('.ts') && !e.name.endsWith('.unit.ts') ? [full] : [];
  });
}

/** The lines (1-based) of `source` that reach a hook directly; the body of `function inMainTurn` is the one place that may, when `isHelpers`. */
export function directReaches(source: string, isHelpers: boolean): string[] {
  const lines = source.split('\n');
  let allowedFrom = -1;
  let allowedTo = -1;
  if (isHelpers) {
    allowedFrom = lines.findIndex((l) => /^export function inMainTurn\b/.test(l));
    if (allowedFrom >= 0) allowedTo = lines.findIndex((l, i) => i > allowedFrom && l === '}');
  }
  return lines.flatMap((line, i) => (HOOK_REACH.test(line) && !(i >= allowedFrom && i <= allowedTo) ? [`${i + 1}: ${line.trim()}`] : []));
}

describe('every hook of main is called through inMainTurn (one setImmediate turn first)', () => {
  it('finds the reaches it is meant to find (positive control)', () => {
    expect(directReaches('await app.evaluate(() => globalThis.__learnTest.cards(x));', false)).toEqual(['1: await app.evaluate(() => globalThis.__learnTest.cards(x));']);
    expect(directReaches("a\nawait app.evaluate(() => globalThis.__learnTest['cards'](x));", false)).toEqual(["2: await app.evaluate(() => globalThis.__learnTest['cards'](x));"]);
    expect(directReaches('type G = { __learnTest: Hooks };', false)).toEqual([]);
    expect(directReaches('x.__learnTest.cards(x)', true)).toHaveLength(1);
  });

  it('allows the body of inMainTurn in helpers.ts and nothing else there', () => {
    const helpers = [
      'export function inMainTurn<T>(app, hook, ...args) {',
      '  return app.evaluate(async () => {',
      '    return (globalThis).__learnTest[name](...input);',
      '  });',
      '}',
      'const x = (globalThis).__learnTest.cards(1);',
    ].join('\n');
    expect(directReaches(helpers, true)).toEqual(['6: const x = (globalThis).__learnTest.cards(1);']);
    expect(directReaches(helpers, false)).toHaveLength(2);
  });

  it('is kept by every file of tests/e2e and tests/evidence', () => {
    const found = [path.join(DIR, '..', 'e2e'), path.join(DIR, '..', 'evidence')].flatMap((dir) => tsFiles(dir)).flatMap((file) => {
      const isHelpers = file === path.join(DIR, 'helpers.ts');
      return directReaches(fs.readFileSync(file, 'utf8'), isHelpers).map((hit) => `${path.relative(path.join(DIR, '..'), file)}:${hit}`);
    });
    expect(found, 'call the hook as inMainTurn(app, name, …args) (tests/e2e/helpers.ts)').toEqual([]);
  });
});
