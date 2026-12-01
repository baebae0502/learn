import type { ReactNode } from 'react';
import type { Match } from './hangul';

/** ASCII letters only fold, as the sessions search does (main: asciiFold). */
const fold = (c: string) => (c >= 'A' && c <= 'Z' ? c.toLowerCase() : c);

/** Where the first word of `query` first stands in `label`, or null: a session's name is marked by that word only, and not at all when it holds none. */
export function firstWordMatch(label: string, query: string): Match | null {
  const word = [...(query.trim().split(/\s+/)[0] ?? '').normalize('NFC')].map(fold);
  if (word.length === 0) return null;
  const chars = [...label.normalize('NFC')].map(fold);
  for (let start = 0; start + word.length <= chars.length; start++) {
    if (word.every((c, i) => chars[start + i] === c)) return { start, end: start + word.length, kind: 'substring' };
  }
  return null;
}

/** The matched code points of a label in <mark> (accent text, semibold — palette.css). */
export function highlight(label: string, match: Match | null): ReactNode {
  if (!match) return label;
  const chars = [...label.normalize('NFC')];
  return (
    <>
      {chars.slice(0, match.start).join('')}
      <mark>{chars.slice(match.start, match.end).join('')}</mark>
      {chars.slice(match.end).join('')}
    </>
  );
}
