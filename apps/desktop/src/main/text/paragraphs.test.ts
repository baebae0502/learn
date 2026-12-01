import { buildPageText, cleanPageText, PARAGRAPH_LIMITS } from '@learn/domain';
import { describe, expect, it } from 'vitest';
import { clipParagraphs, paragraphsOfText, splitParagraphs, type ParaItem } from './paragraphs';

const line = (y: number, x0: number, text: string, o: { h?: number; eol?: boolean; rot?: boolean } = {}): ParaItem => {
  const { h = 10, eol = true, rot = false } = o;
  return { str: text, hasEOL: eol, transform: rot ? [0, h, -h, 0, x0, y] : [h, 0, 0, h, x0, y], width: text.length * h * 0.5, height: h };
};
const pageText = (items: readonly ParaItem[]): string => cleanPageText(buildPageText(items).text);

/** The paragraphs as text, after checking that no range starts or ends with a blank and that they follow each other. */
const parts = (items: readonly ParaItem[]): string[] => {
  const text = pageText(items);
  const ranges = splitParagraphs(items);
  let at = 0;
  return ranges.map(([from, to]) => {
    expect(from).toBeGreaterThanOrEqual(at);
    expect(to).toBeGreaterThan(from);
    expect(to).toBeLessThanOrEqual(text.length);
    const s = text.slice(from, to);
    expect(s).toBe(s.trim());
    at = to;
    return s;
  });
};

const LONG = 'alpha beta gamma delta epsilon zeta eta theta iota'; // 50 chars, 250 wide at 10pt
const word = (n: number): string => `${LONG.slice(0, 43)} ${String(n).padStart(5, '0')}`.slice(0, 49) + 'x';

describe('splitParagraphs: where a page is split', () => {
  it('splits at a blank line', () => {
    const items = [line(700, 56, 'First paragraph here'), line(688, 56, ' '), line(676, 56, 'Second one here')];
    expect(parts(items)).toEqual(['First paragraph here', 'Second one here']);
  });

  it('splits at a gap of more than P + half a line, and only there', () => {
    const base = [line(700, 56, word(1)), line(688, 56, word(2)), line(676, 56, word(3))];
    expect(parts([...base, line(664, 56, word(4))])).toHaveLength(1);
    expect(parts([...base, line(652, 56, word(4))])).toEqual([`${word(1)} ${word(2)} ${word(3)}`, word(4)]);
  });

  it('splits before a line indented 1.8 lines of text, but not before a first-line indent or an indent past 6', () => {
    const body = [line(700, 56, word(1)), line(688, 56, word(2))];
    expect(parts([...body, line(676, 74, word(3))])).toEqual([`${word(1)} ${word(2)}`, word(3)]);
    expect(parts([line(700, 56, word(1)), line(688, 74, word(2))])).toHaveLength(1);
    expect(parts([...body, line(676, 126, word(3))])).toHaveLength(1);
  });

  it('splits after a short line that ends a sentence, not after one that ends with a comma', () => {
    const long = [line(700, 56, word(1)), line(688, 56, word(2))];
    const ending = (end: string): ParaItem[] => [...long, line(676, 56, `Short end of it${end}`), line(664, 56, word(4))];
    expect(parts(ending('.'))).toEqual([`${word(1)} ${word(2)} Short end of it.`, word(4)]);
    expect(parts(ending(','))).toHaveLength(1);
    expect(parts(ending('?'))).toHaveLength(2);
  });

  it('splits where the text size changes', () => {
    expect(parts([line(700, 56, 'A heading', { h: 18 }), line(680, 56, word(1)), line(668, 56, word(2))])).toEqual(['A heading', `${word(1)} ${word(2)}`]);
  });

  it('does not split at a hyphen join, even before an indent (the indent splits without one)', () => {
    const joined = [line(700, 56, word(1)), line(688, 56, 'and then infor-'), line(676, 74, 'mation follows')];
    expect(parts(joined)).toEqual([`${word(1)} and then information follows`]);
    const plain = [line(700, 56, word(1)), line(688, 56, 'and then infor,'), line(676, 74, 'mation follows')];
    expect(parts(plain)).toHaveLength(2);
  });

  it('does not split where a column ends and the next begins above it', () => {
    const left = [700, 688, 676].map((y) => line(y, 56, word(y).slice(0, 46)));
    const right = [700, 688].map((y) => line(y, 304, word(y + 1).slice(0, 46)));
    expect(parts([...left, ...right])).toHaveLength(1);
    expect(parts([...left, line(664, 56, ' '), ...right])).toHaveLength(2);
  });

  it('splits only at blank lines when a line is not horizontal', () => {
    const items = [line(700, 56, 'one', { rot: true }), line(600, 56, 'two', { rot: true }), line(588, 56, ' ', { rot: true }), line(576, 56, 'three', { rot: true })];
    expect(parts(items)).toEqual(['one two', 'three']);
  });

  it('splits only at blank lines when an item has no transform', () => {
    const bare = { str: 'bare', hasEOL: true, transform: [0, 0, 0, 0, 0, 0], width: 0, height: 0 } satisfies ParaItem;
    expect(parts([line(700, 56, word(1)), bare, line(640, 56, word(2))])).toHaveLength(1);
  });

  it('is one paragraph when the pieces do not rebuild the page text', () => {
    const odd = [line(700, 56, 'infor-\u0007', { h: 10 }), line(688, 56, 'mation', { h: 18 })];
    expect(splitParagraphs(odd)).toEqual([[0, 'information'.length]]);
    const sane = [line(700, 56, 'infor.', { h: 10 }), line(688, 56, 'mation', { h: 18 })];
    expect(parts(sane)).toEqual(['infor.', 'mation']);
  });

  it('puts a line whose items carry no line end together with the next ones', () => {
    const items = [line(700, 56, 'Hello ', { eol: false }), line(700, 90, 'world', { eol: true }), line(688, 56, 'again')];
    expect(parts(items)).toEqual(['Hello world again']);
  });

  it('has no paragraphs on a page without text', () => {
    expect(splitParagraphs([])).toEqual([]);
    expect(splitParagraphs([line(700, 56, ' \n ')])).toEqual([]);
  });

  it('gives the same ranges for the same items', () => {
    const items = [line(700, 56, word(1)), line(688, 56, word(2)), line(664, 56, word(3)), line(652, 74, word(4))];
    expect(splitParagraphs(items)).toEqual(splitParagraphs(items));
  });
});

describe('splitParagraphs: the limits', () => {
  const sentences = (n: number): string => {
    let s = '';
    for (let i = 0; s.length < n; i++) s += `Sentence number ${i} is a plain one. `;
    return s.trim();
  };

  it('cuts a paragraph over 3,000 characters after the last sentence end inside 3,000', () => {
    const text = sentences(5000);
    const got = parts([line(700, 56, text)]);
    expect(got).toHaveLength(2);
    const window = text.slice(0, 3000);
    const cut = Math.max(...['. ', '! ', '? '].map((e) => window.lastIndexOf(e))) + 1;
    expect(got[0]).toBe(text.slice(0, cut));
    expect(got[0]!.endsWith('.')).toBe(true);
    expect(got[0]!.length).toBeLessThanOrEqual(PARAGRAPH_LIMITS.chars);
    expect(got.join(' ')).toBe(text);
  });

  it('cuts after the last blank inside 3,000 when there is no sentence end', () => {
    const text = 'abcdefghi '.repeat(350).trim();
    const got = parts([line(700, 56, text)]);
    expect(got).toHaveLength(2);
    expect(got[0]).toBe(text.slice(0, text.slice(0, 3000).lastIndexOf(' ')));
    expect(got.join(' ')).toBe(text);
  });

  it('cuts at 3,000 when there is no blank, but never inside a surrogate pair', () => {
    const text = `${'a'.repeat(2999)}😀${'a'.repeat(498)}`;
    const ranges = splitParagraphs([line(700, 56, text)]);
    expect(ranges).toEqual([[0, 2999], [2999, text.length]]);
    const plain = splitParagraphs([line(700, 56, 'a'.repeat(3500))]);
    expect(plain).toEqual([[0, 3000], [3000, 3500]]);
  });

  it('keeps the first 400 paragraphs of a page', () => {
    const items = Array.from({ length: 450 }, (_, i) => [line(800 - i * 24, 56, `Para ${i}`), line(788 - i * 24, 56, ' ')]).flat();
    const ranges = splitParagraphs(items);
    expect(ranges).toHaveLength(PARAGRAPH_LIMITS.perPage);
    expect(pageText(items).slice(...ranges[399]!)).toBe('Para 399');
  });
});

describe('paragraphsOfText and clipParagraphs', () => {
  it('makes a text one paragraph, cut at 3,000, or none when it is empty', () => {
    expect(paragraphsOfText('')).toEqual([]);
    expect(paragraphsOfText('some words')).toEqual([[0, 10]]);
    expect(paragraphsOfText('a'.repeat(3001))).toEqual([[0, 3000], [3000, 3001]]);
  });
  it('clips the ranges to a text that was cut short', () => {
    expect(clipParagraphs([[0, 5], [6, 20], [21, 30]], 'abcde fgh ')).toEqual([[0, 5], [6, 9]]);
    expect(clipParagraphs([[0, 5]], '')).toEqual([]);
  });
});
