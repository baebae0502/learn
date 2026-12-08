/** The longest query the picker takes (spec 5.1). */
export const AT_QUERY_MAX = 60;

const OPENS_AFTER = new Set([' ', ' ', '\n', '\r']);

/**
 * Spec 5.1: the query after the nearest @ before the caret, when that @ stands at the text's start or after a space (U+0020, U+00A0, a
 * line break). The query runs from the @ to the caret, spaces included; a line break in it, or more than 60 characters, closes the
 * picker, so does a caret at or before the @. Text being composed counts: the caret of a textarea is after it.
 */
export function atQuery(text: string, caret: number): { at: number; query: string } | null {
  const end = Math.min(Math.max(caret, 0), text.length);
  for (let i = end - 1; i >= 0 && end - i - 1 <= AT_QUERY_MAX; i -= 1) {
    const ch = text[i]!;
    if (ch === '\n' || ch === '\r') return null;
    if (ch !== '@') continue;
    if (i > 0 && !OPENS_AFTER.has(text[i - 1]!)) return null;
    return { at: i, query: text.slice(i + 1, end) };
  }
  return null;
}

/**
 * What the picker's other two ways (the composer's button, the palette's 자료 더하기…) put at the caret: an @ the trigger will take, so with a
 * space first unless the caret is at the text's start or after a space.
 */
export function atInsertion(text: string, caret: number): string {
  const before = text[Math.min(Math.max(caret, 0), text.length) - 1];
  return before === undefined || OPENS_AFTER.has(before) ? '@' : ' @';
}
