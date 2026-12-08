import { describe, expect, it } from 'vitest';
import { cleanPageText, cleanPageTextMap, guardStoredText } from '../src/index';

const CASES: Array<[string, string]> = [
  ['hyphen join', 'infor-\nmation'],
  ['mark inside a word', 'abcd ef'],
  ['mark between words', 'xy z'],
  ['control character', 'a\u0007b c'],
  ['whitespace runs', 'a  \n\t b'],
  ['outer whitespace', '  앞뒤  '],
  ['decomposed Hangul', '각 한글'.normalize('NFD')],
  ['mathematical letter', '𝐀 b'],
  ['join of astral letters', '𝐀-\n𝐁 c'],
  ['two joins in a row', 'a-\nb-\nc'],
  ['hyphen before a blank line', 'a-\n\nb'],
  ['combining accent', 'café noir'],
  ['only whitespace', ' \n\t '],
  ['empty', ''],
];

describe('cleanPageText and its map', () => {
  it.each(CASES)('the text is cleanPageText: %s', (_name, raw) => {
    expect(cleanPageTextMap(raw).text).toBe(cleanPageText(raw));
  });

  it.each(CASES)('the map never shrinks and ends at the raw length: %s', (_name, raw) => {
    const { text, map } = cleanPageTextMap(raw);
    expect(map).toHaveLength(text.length + 1);
    expect(map[text.length]).toBe(raw.length);
    for (let i = 1; i < map.length; i++) expect(map[i]!).toBeGreaterThanOrEqual(map[i - 1]!);
  });

  it('points every kept character at the raw character it came from', () => {
    const { text, map } = cleanPageTextMap('infor-\nmation  is\n\tfun');
    expect(text).toBe('information is fun');
    expect(map[0]).toBe(0);
    expect(text[5]).toBe('m');
    expect(map[5]).toBe(7); // past the hyphen and the line end
    expect(map[text.indexOf(' ')]).toBe(13); // a whitespace run is its first character
    expect(map[text.indexOf('f')]).toBe(raw('infor-\nmation  is\n\tfun').indexOf('f'));
  });

  it('drops what is deleted without moving the neighbours', () => {
    const { text, map } = cleanPageTextMap('a\u0007b c');
    expect(text).toBe('ab c');
    expect(map.slice(0, 4)).toEqual([0, 2, 3, 5]);
  });

  it('trims the outer whitespace out of the map', () => {
    const { text, map } = cleanPageTextMap('  앞뒤  ');
    expect(text).toBe('앞뒤');
    expect(map).toEqual([2, 3, 6]);
  });

  it('gives a composed character the first raw character of its group', () => {
    const decomposed = '각'.normalize('NFD');
    expect(decomposed.length).toBe(3);
    const { text, map } = cleanPageTextMap(`x ${decomposed}`);
    expect(text).toBe('x 각');
    expect(map).toEqual([0, 1, 2, 5]);
    const astral = cleanPageTextMap('𝐀 b');
    expect(astral.text).toBe('𝐀 b');
    expect(astral.map).toEqual([0, 0, 2, 3, 4]);
  });

  it('is empty for an empty or blank page', () => {
    expect(cleanPageTextMap('')).toEqual({ text: '', map: [0] });
    expect(cleanPageTextMap(' \n ')).toEqual({ text: '', map: [3] });
  });
});

const raw = (s: string): string => s;

describe('cleanPageText and guardStoredText (moved, unchanged)', () => {
  it('joins a word broken at a line end, collapses whitespace, composes, and drops controls and the snippet marks', () => {
    expect(cleanPageText('The dominant sequence transduc-\ntion models')).toBe('The dominant sequence transduction models');
    expect(cleanPageText('state-of-the-art  1990-\n2000')).toBe('state-of-the-art 1990- 2000');
    expect(cleanPageText('  주의\n\n메커니즘은\t중요합니다.  ')).toBe('주의 메커니즘은 중요합니다.');
    expect(cleanPageText('a\u0007b c')).toBe('ab c');
  });
  it('guards what is stored: marks gone, cut at the limit, no half a surrogate pair', () => {
    expect(guardStoredText('abcdef', 4)).toBe('abcd');
    expect(guardStoredText('ab😀', 3)).toBe('ab');
  });
});
