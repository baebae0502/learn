import { describe, expect, it, vi } from 'vitest';
import { pdfRegionAnchor } from '@learn/domain';
import { captureRegion, regionSize, regionText, type RegionRect } from './captureRegion';
import type { ItemGeom } from './selectionAnchor';

describe('regionSize (spec 4.3: s = min(4, 1280 / the longer side), the picture swapped at a quarter turn)', () => {
  it.each([
    [612, 792, 0, 989, 1280],
    [595, 842, 0, 905, 1280],
    [100, 50, 0, 400, 200],
    [612, 792, 90, 1280, 989],
    [612, 792, 270, 1280, 989],
    [612, 792, 180, 989, 1280],
    [0.1, 0.1, 0, 1, 1],
  ] as const)('%d × %d pt at %d° is %d × %d', (w, h, rotation, width, height) => {
    expect(regionSize(w, h, rotation)).toMatchObject({ width, height });
  });
  it('never scales a small rectangle past 4, and a long one down to 1,280', () => {
    expect(regionSize(100, 50, 0).scale).toBe(4);
    expect(regionSize(2000, 10, 0)).toMatchObject({ width: 1280, height: 6 });
  });
});

const rect: RegionRect = { pageIndex: 0, x0: 100, y0: 100, x1: 300, y1: 200 };
const item = (x: number, y: number, over: Partial<NonNullable<ItemGeom['at']>> = {}, eol = true): ItemGeom => ({ hasEOL: eol, at: { x, y, w: 40, h: 10, turn: 0, ...over } });

describe('regionText (spec 4.4: the items whose box centre lies inside, in item order)', () => {
  it('takes an item whose centre is inside, leaves one that only reaches into the rectangle, and one set at an angle', () => {
    const items: ItemGeom[] = [
      item(150, 150), // centre (170, 155): inside
      item(290, 150), // centre (310, 155): its box reaches into the rectangle, its centre does not
      { hasEOL: true, at: null }, // set at an angle
      item(120, 120), // inside
    ];
    expect(regionText(items, ['Figure 1.', 'beside', 'tilted', 'Calcium pump'], rect)).toBe('Figure 1. Calcium pump');
  });
  it('finds the centre of text that runs upward by its turn, and is empty for a picture alone', () => {
    // Turned 90°: the baseline starts at (150, 110) and runs up 40 pt, the glyph height going to its left: the centre is (145, 130).
    expect(regionText([item(150, 110, { turn: 90 })], ['up'], rect)).toBe('up');
    expect(regionText([item(150, 110, { turn: 90 })], ['up'], { ...rect, x0: 150 })).toBe('');
    expect(regionText([], [], rect)).toBe('');
  });
  it('is cut to 4,000 characters', () => {
    expect(regionText([item(150, 150)], ['가'.repeat(5000)], rect)).toHaveLength(4000);
  });
});

/** A page whose viewport maps a point by a scale and an offset (turns are the real pdf.js's: the shift is by the corners' minimum). */
function fakeDoc(over: { sizeOf?: (quality: number) => number } = {}) {
  const renders: unknown[] = [];
  const qualities: number[] = [];
  const page = {
    getViewport: (o: { scale: number; rotation: number; offsetX?: number; offsetY?: number }) => ({ ...o, convertToViewportPoint: (x: number, y: number) => [x * o.scale + (o.offsetX ?? 0), -y * o.scale + (o.offsetY ?? 0)] }),
    render: (p: unknown) => (renders.push(p), { promise: Promise.resolve() }),
    getTextContent: async () => ({ items: [{ str: 'Figure 1.', hasEOL: true, transform: [1, 0, 0, 10, 150, 150], width: 40 }, { str: 'beside', hasEOL: true, transform: [1, 0, 0, 10, 400, 150], width: 40 }] }),
  };
  const doc = { getPage: async () => page } as never;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillStyle: '', fillRect: vi.fn() }),
    toBlob: (done: (b: Blob | null) => void, _type: string, quality: number) => {
      qualities.push(quality);
      done(new Blob([new Uint8Array(over.sizeOf?.(quality) ?? 10)], { type: 'image/jpeg' }));
    },
  };
  return { doc, renders, qualities, makeCanvas: () => canvas };
}
const REV = '11111111-1111-4111-8111-111111111111';
const MIB = 1_048_576;

describe('captureRegion (spec 4.3)', () => {
  it('draws the page again at the cut scale with the rectangle\'s top left at (0, 0), and gives the anchor, the words and the picture', async () => {
    const f = fakeDoc();
    const got = await captureRegion({ doc: f.doc, revisionId: REV, rect, rotation: 0, annotationMode: 2, makeCanvas: f.makeCanvas });
    expect(got.image).toMatchObject({ width: 800, height: 400 });
    expect(got.image.data.length).toBeGreaterThan(0);
    expect(got.text).toBe('Figure 1.');
    expect(got.pageIndex).toBe(0);
    expect(got.url.startsWith('blob:')).toBe(true);
    expect(pdfRegionAnchor.parse(got.anchor)).toMatchObject({ precision: 'region', pageIndex: 0, quads: [[100, 200, 300, 200, 100, 100, 300, 100]] });
    const drawn = f.renders[0] as { viewport: { scale: number; offsetX: number; offsetY: number }; annotationMode: number };
    expect(drawn.annotationMode).toBe(2);
    expect(drawn.viewport.scale).toBeCloseTo(4);
    // The rectangle's corner (100, 200), the top left on the page, lands at (0, 0).
    expect(100 * 4 + drawn.viewport.offsetX).toBeCloseTo(0);
    expect(-200 * 4 + drawn.viewport.offsetY).toBeCloseTo(0);
    URL.revokeObjectURL(got.url);
  });
  it('encodes at 0.85, and again at 0.70 only when that is over 1 MiB', async () => {
    const small = fakeDoc();
    URL.revokeObjectURL((await captureRegion({ doc: small.doc, revisionId: REV, rect, rotation: 0, annotationMode: 0, makeCanvas: small.makeCanvas })).url);
    expect(small.qualities).toEqual([0.85]);
    const retry = fakeDoc({ sizeOf: (q) => (q === 0.85 ? Math.round(1.2 * MIB) : Math.round(0.9 * MIB)) });
    const got = await captureRegion({ doc: retry.doc, revisionId: REV, rect, rotation: 0, annotationMode: 0, makeCanvas: retry.makeCanvas });
    expect(retry.qualities).toEqual([0.85, 0.7]);
    expect(atob(got.image.data)).toHaveLength(Math.round(0.9 * MIB));
    URL.revokeObjectURL(got.url);
  });
  it('throws when the picture is still too large, when the drawing fails and when the rectangle is not one', async () => {
    const big = fakeDoc({ sizeOf: () => Math.round(1.2 * MIB) });
    await expect(captureRegion({ doc: big.doc, revisionId: REV, rect, rotation: 0, annotationMode: 0, makeCanvas: big.makeCanvas })).rejects.toThrow(/too large/);
    const broken = fakeDoc();
    (await (broken.doc as { getPage(n: number): Promise<{ render: unknown }> }).getPage(1)).render = () => ({ promise: Promise.reject(new Error('draw')) });
    await expect(captureRegion({ doc: broken.doc, revisionId: REV, rect, rotation: 0, annotationMode: 0, makeCanvas: broken.makeCanvas })).rejects.toThrow('draw');
    // A rectangle with no area, an inverted one and one that is not a number draw nothing (the positive control: the same call with a real rectangle works above).
    const flat = fakeDoc();
    for (const bad of [{ ...rect, x1: rect.x0 }, { ...rect, y1: rect.y0 }, { ...rect, x0: 400 }, { ...rect, y1: Number.NaN }]) {
      await expect(captureRegion({ doc: flat.doc, revisionId: REV, rect: bad, rotation: 0, annotationMode: 0, makeCanvas: flat.makeCanvas }), JSON.stringify(bad)).rejects.toThrow(/no area/);
    }
    expect(flat.renders).toEqual([]);
    const ok = fakeDoc();
    await expect(captureRegion({ doc: ok.doc, revisionId: 'not an id', rect, rotation: 0, annotationMode: 0, makeCanvas: ok.makeCanvas })).rejects.toThrow();
  });
});
