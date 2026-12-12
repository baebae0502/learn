import { describe, expect, it } from 'vitest';
import { buildPageText, cleanPageTextMap } from '@learn/domain';
import { PAGE_NOTE_CORNER_PT, PAGE_NOTE_GAP_PT, noteGround, pageNotePoint } from './pageNotePlace';
import type { ItemGeom } from './selectionAnchor';

const VIEW = [0, 0, 612, 792] as const;
/** A heading, then a paragraph whose first line is the second item: the note of that paragraph stands beside that item. */
const runs = [
  { str: 'A heading', hasEOL: true },
  { str: 'The paragraph starts on this line ', hasEOL: false },
  { str: 'and goes on to the next one.', hasEOL: true },
];
/** The stored paragraph: [from, to) of the cleaned page text of the items the worker read, and its first 16 code points. */
const text = cleanPageTextMap(buildPageText(runs).text).text;
const from = text.indexOf('The paragraph');
const para = { index: 1, from, to: text.length, head: [...text.slice(from)].slice(0, 16).join('') };
const geom = (first: ItemGeom['at']): ItemGeom[] => [
  { hasEOL: true, at: { x: 72, y: 730, h: 18, w: 120, turn: 0 } },
  { hasEOL: false, at: first },
  { hasEOL: true, at: { x: 72, y: 686, h: 12, w: 180, turn: 0 } },
];
const pageText = (first: ItemGeom['at'], normalized = runs) => ({ normalized, runs, items: geom(first) });
const UPRIGHT = { x: 72, y: 700, h: 12, w: 200, turn: 0 } as const;
/** Two points the same to a millionth of a point (the line box's offset is a product of shares). */
const near = (got: readonly number[], want: readonly number[]) => {
  expect(got).toHaveLength(2);
  expect(got[0]).toBeCloseTo(want[0]!, 6);
  expect(got[1]).toBeCloseTo(want[1]!, 6);
};

describe('pageNotePoint: where a note on a page alone stands, in page space (spec 13.7)', () => {
  it('the constants are 14 pt before the line and 24 pt in from the corner', () => {
    expect([PAGE_NOTE_GAP_PT, PAGE_NOTE_CORNER_PT]).toEqual([14, 24]);
  });

  it('② a note with no paragraph stands 24 pt · 24 pt in from the top left of the page as its own /Rotate stands it up', () => {
    const at = (pageRotate: 0 | 90 | 180 | 270) => pageNotePoint({ para: undefined, text: pageText(UPRIGHT), view: VIEW, pageRotate });
    expect([at(0), at(90), at(180), at(270)]).toEqual([[24, 768], [24, 24], [588, 24], [588, 768]]);
    // A page box that does not start at the origin: the corner is the box's own.
    expect(pageNotePoint({ para: undefined, text: null, view: [10, 20, 622, 812], pageRotate: 0 })).toEqual([34, 788]);
  });

  it('① a paragraph moved onto the layer\'s items: 14 pt before its first line\'s start, against the text\'s direction, at the middle of the line\'s box in the text layer', () => {
    // pdf.js's default share above the baseline, 0.8: the box is [baseline − 0.2h, baseline + 0.8h], its middle 0.3h up.
    near(pageNotePoint({ para, text: pageText(UPRIGHT), view: VIEW, pageRotate: 0 }), [58, 703.6]);
    // Text that runs up the page (a quarter turn): back along it is down, and up from the line is to its left.
    near(pageNotePoint({ para, text: pageText({ x: 100, y: 72, h: 10, w: 150, turn: 90 }), view: VIEW, pageRotate: 90 }), [97, 58]);
    // The page's own turn does not move a mark that found its paragraph.
    near(pageNotePoint({ para, text: pageText(UPRIGHT), view: VIEW, pageRotate: 180 }), [58, 703.6]);
  });

  it('① the line box is the text layer\'s: its share above the baseline moves the middle (0.9 → 0.4h up, 0.5 → on the baseline), along the line\'s own up', () => {
    near(pageNotePoint({ para, text: pageText({ ...UPRIGHT, ascent: 0.9 }), view: VIEW, pageRotate: 0 }), [58, 704.8]);
    near(pageNotePoint({ para, text: pageText({ ...UPRIGHT, ascent: 0.5 }), view: VIEW, pageRotate: 0 }), [58, 700]);
    // Upside-down text (180): back along it is +x, up from it is −y.
    near(pageNotePoint({ para, text: pageText({ x: 500, y: 100, h: 10, w: 150, turn: 180, ascent: 0.9 }), view: VIEW, pageRotate: 0 }), [514, 96]);
  });

  it('falls back to ② when the paragraph cannot be placed: another head, another number of items, text set at a slant, no text read', () => {
    const corner: [number, number] = [24, 768];
    near(pageNotePoint({ para, text: pageText(UPRIGHT), view: VIEW, pageRotate: 0 }), [58, 703.6]); // positive control
    expect(pageNotePoint({ para: { ...para, head: 'Another paragrap' }, text: pageText(UPRIGHT), view: VIEW, pageRotate: 0 })).toEqual(corner);
    expect(pageNotePoint({ para, text: pageText(UPRIGHT, [...runs, { str: 'one more', hasEOL: true }]), view: VIEW, pageRotate: 0 })).toEqual(corner);
    expect(pageNotePoint({ para, text: pageText(null), view: VIEW, pageRotate: 0 })).toEqual(corner);
    expect(pageNotePoint({ para, text: null, view: VIEW, pageRotate: 0 })).toEqual(corner);
  });
});

describe('noteGround: what a page\'s notes are placed by, read once', () => {
  it('a page whose text cannot be read (its page or its text refused) still places its notes: at the corner, not nowhere', async () => {
    const ground = await noteGround({ view: [0, 0, 612, 792], rotate: 0, text: () => Promise.reject(new Error('page refused')) });
    expect(ground).toEqual({ text: null, view: [0, 0, 612, 792], rotate: 0 });
    expect(pageNotePoint({ para, text: ground.text, view: ground.view, pageRotate: ground.rotate })).toEqual([24, 768]);
    // The positive control: the text read, the paragraph places the note.
    const read = await noteGround({ view: [0, 0, 612, 792], rotate: 0, text: async () => pageText(UPRIGHT) });
    near(pageNotePoint({ para, text: read.text, view: read.view, pageRotate: read.rotate }), [58, 703.6]);
  });
  it('takes the page\'s own box and /Rotate as pdf.js gives them (a turn named past a full one or below zero is one of the four)', async () => {
    const text = async () => pageText(UPRIGHT);
    expect((await noteGround({ view: [0, 0, 612, 792], rotate: -90, text })).rotate).toBe(270);
    expect((await noteGround({ view: [0, 0, 612, 792], rotate: 450, text })).rotate).toBe(90);
    expect((await noteGround({ view: [10, 20, 622, 812], rotate: 180, text })).view).toEqual([10, 20, 622, 812]);
  });
});
