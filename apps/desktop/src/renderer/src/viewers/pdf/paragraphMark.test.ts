import { describe, expect, it } from 'vitest';
import { buildPageText, cleanPageTextMap } from '@learn/domain';
import { blocksOf, normalizedRuns, paragraphScroll, mapParagraph, type Box, type ItemRun } from './paragraphMark';

const run = (str: string, hasEOL = false): ItemRun => ({ str, hasEOL });
/** The stored form a paragraph is kept in: the cleaned page text of the normalized items. */
const stored = (items: readonly ItemRun[]): string => cleanPageTextMap(buildPageText(items).text).text;
const headOf = (text: string, from: number): string => [...text.slice(from)].slice(0, 16).join('');

describe('moving a stored paragraph onto the text layer (spec 7.7 L35)', () => {
  const items = [run('Cells signal '), run('through receptors. ', true), run('A second paragraph '), run('follows here.', true)];
  const text = stored(items);

  it('items that are the same on both sides carry [from, to) over unchanged', () => {
    const from = text.indexOf('A second');
    const to = text.length;
    expect(mapParagraph({ normalized: items, layer: items, from, to, head: headOf(text, from) })).toEqual({ start: buildPageText(items).text.indexOf('A second'), end: buildPageText(items).text.trimEnd().length });
    // The positive control for the fallbacks below: the first paragraph maps too, inside its own items.
    const first = mapParagraph({ normalized: items, layer: items, from: 0, to: text.indexOf('A second') - 1, head: headOf(text, 0) });
    expect(first).toEqual({ start: 0, end: buildPageText(items).text.indexOf('receptors.') + 'receptors.'.length });
  });

  it('a ligature that is one character in the layer and two in the items moves the place by length', () => {
    // 'fi' x4 (8) in the items, 'ﬁ' x4 (4) in the layer: the paragraph [2, 6) of the item lies at [1, 3) of the layer's.
    const normalized = [run('Intro. ', true), run('fifififi', true)];
    const layer = [run('Intro. ', true), run('ﬁﬁﬁﬁ', true)];
    const t = stored(normalized);
    const base = t.indexOf('fifififi');
    const got = mapParagraph({ normalized, layer, from: base + 2, to: base + 6, head: 'fifi' });
    const at = buildPageText(layer).starts[1]!;
    expect(got).toEqual({ start: at + 1, end: at + 3 });
    // Without the ligature the same range keeps its own offsets (the control: only the length decides the move).
    expect(mapParagraph({ normalized, layer: normalized, from: base + 2, to: base + 6, head: 'fifi' })).toEqual({ start: at + 2, end: at + 6 });
  });

  it('falls back (null) when the stored head is not what the items now say there', () => {
    const from = text.indexOf('A second');
    expect(mapParagraph({ normalized: items, layer: items, from, to: text.length, head: headOf(text, from) })).not.toBeNull(); // positive control
    expect(mapParagraph({ normalized: items, layer: items, from, to: text.length, head: 'Another second' })).toBeNull();
    expect(mapParagraph({ normalized: items, layer: items, from: from + 2, to: text.length, head: headOf(text, from) })).toBeNull();
  });

  it('falls back (null) when the layer has other items than the worker read', () => {
    const from = text.indexOf('A second');
    const args = { normalized: items, from, to: text.length, head: headOf(text, from) };
    expect(mapParagraph({ ...args, layer: items })).not.toBeNull(); // positive control
    expect(mapParagraph({ ...args, layer: items.slice(0, 3) })).toBeNull();
    expect(mapParagraph({ ...args, layer: [...items, run('extra')] })).toBeNull();
  });

  it('a range that crossed the page-text cleaning (a hyphen at a line end, runs of white space) lands on the raw text', () => {
    const lines = [run('Intro line. ', true), run('The infor-', true), run('mation   is   kept ', false), run('whole.', true)];
    const t = stored(lines);
    expect(t).toContain('information is kept whole.');
    const from = t.indexOf('The infor');
    const to = t.indexOf('whole.') + 'whole.'.length;
    const raw = buildPageText(lines);
    const got = mapParagraph({ normalized: lines, layer: lines, from, to, head: headOf(t, from) })!;
    expect(raw.text.slice(got.start, got.end)).toBe('The infor-\nmation   is   kept whole.');
  });

  it('a layer item shorter by a ligature in an earlier line leaves the later items on their own offsets', () => {
    const normalized = [run('ﬁrst'.replace('ﬁ', 'fi') + ' line ', true), run('Second paragraph here.', true)];
    const layer = [run('ﬁrst line ', true), run('Second paragraph here.', true)];
    const t = stored(normalized);
    const from = t.indexOf('Second');
    const got = mapParagraph({ normalized, layer, from, to: t.length, head: headOf(t, from) })!;
    const layerText = buildPageText(layer).text;
    expect(layerText.slice(got.start, got.end)).toBe('Second paragraph here.');
  });

  it('an empty paragraph range is no range', () => {
    const from = text.indexOf('A second');
    expect(mapParagraph({ normalized: items, layer: items, from, to: from, head: headOf(text, from) })).toBeNull();
  });
});

describe('normalizedRuns: the page\'s items as the worker read them, for mapParagraph', () => {
  it('reads the text with its marked content and keeps the items that carry text, in order, an empty string too; a missing line end is none', async () => {
    const asked: unknown[] = [];
    const page = {
      getTextContent: async (o: { includeMarkedContent: boolean }) => {
        asked.push(o);
        return { items: [{ type: 'beginMarkedContent', id: 'mc0' }, { str: 'Cells ', hasEOL: false }, { str: '', hasEOL: true }, { type: 'endMarkedContent' }, { str: 'signal.' }] as Array<{ str?: string; hasEOL?: boolean }> };
      },
    };
    expect(await normalizedRuns(page)).toEqual([run('Cells '), run('', true), run('signal.')]);
    // The normalized text (the worker's), not the layer's: no disableNormalization.
    expect(asked).toEqual([{ includeMarkedContent: true }]);
  });
});

describe('the blocks a paragraph\'s lines form (spec 7.7 "덩이마다")', () => {
  const box = (left: number, top: number, right: number, h = 12): Box => ({ left, top, right, bottom: top + h });
  it('the lines of one column are one block, the spans of one line one box', () => {
    const blocks = blocksOf([box(10, 10, 60), box(62, 10, 120), box(10, 24, 120), box(10, 38, 80)]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual([box(10, 10, 120), box(10, 24, 120), box(10, 38, 80)]);
  });
  it('a paragraph that runs on into the next column is two blocks, each with its own bar', () => {
    const blocks = blocksOf([box(10, 300, 100), box(10, 314, 100), box(140, 20, 230), box(140, 34, 200)]);
    expect(blocks.map((b) => b.length)).toEqual([2, 2]);
    // Positive control: the same lines in one column stay one block.
    expect(blocksOf([box(10, 300, 100), box(10, 314, 100), box(10, 328, 230), box(10, 342, 200)])).toHaveLength(1);
  });
  it('a gap of more than a line (a figure) opens another block, and a box with no size is dropped', () => {
    expect(blocksOf([box(10, 10, 100), box(10, 60, 100)])).toHaveLength(2);
    expect(blocksOf([box(10, 10, 10)])).toEqual([]);
  });
});

describe('where the stage scrolls for a paragraph (spec 7.7)', () => {
  const stage = { top: 100, height: 800 };
  it('a paragraph that fits is shown whole, a third of the stage less half its height from the top, and no nearer than 24 px', () => {
    // Two blocks of a paragraph that crosses columns: the right one is above the left one.
    const lines = [{ top: 500, bottom: 512 }, { top: 620, bottom: 632 }, { top: 40, bottom: 52 }, { top: 100, bottom: 112 }];
    expect(paragraphScroll(lines, stage)).toBe(40 - (100 + Math.max(24, 800 / 3 - (632 - 40) / 2)));
    // A short one stands at 1/3 − half its height; one nearly as tall as the stage is held 24 px from the top.
    expect(paragraphScroll([{ top: 500, bottom: 560 }], stage)).toBe(500 - (100 + (800 / 3 - 30)));
    expect(paragraphScroll([{ top: 500, bottom: 500 + 740 }], stage)).toBe(500 - (100 + 24));
  });
  it('one that does not fit keeps its first line a third of the way down', () => {
    const lines = [{ top: 500, bottom: 512 }, { top: 2_000, bottom: 2_012 }];
    expect(paragraphScroll(lines, stage)).toBe(500 - (100 + 800 / 3));
    expect(paragraphScroll([], stage)).toBe(0);
  });
});
