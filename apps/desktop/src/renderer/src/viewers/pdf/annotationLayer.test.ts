import { describe, expect, it } from 'vitest';
import { pointQuad, type AnnotationRecord, type Quad } from '@learn/domain';
import { noteMarkCentre, pageShapes, type LayerOptions } from './annotationLayer';

/** A 200 × 100 pt page at scale 1, turned by `rotation` (pdf.js's viewport: y runs up on the page and down on the screen). */
function viewportAt(rotation: 0 | 90 | 180 | 270) {
  const [w, h] = [200, 100];
  const [width, height] = rotation % 180 === 0 ? [w, h] : [h, w];
  const convertToViewportPoint = (x: number, y: number): number[] => {
    switch (rotation) {
      case 0: return [x, h - y];
      case 90: return [y, x];
      case 180: return [w - x, y];
      case 270: return [h - y, w - x];
    }
  };
  return { width, height, scale: 1, convertToViewportPoint };
}
const opts = (over: Partial<LayerOptions> = {}): LayerOptions => ({ pageColor: 'original', selected: null, flash: new Set(), hidden: new Set(), ...over });
const base = { itemId: 'i', color: 3 as const, anchorId: '', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null, image: null };
const anchor = (precision: 'span' | 'region', quads: Quad[]) => ({ kind: 'pdf' as const, revisionId: 'r', precision, pageIndex: 0, quads, coordinateSpace: 'pdf-user-space' as const, ...(precision === 'span' ? { text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start: 0, end: 1 } } } : {}) });
const box = (x0: number, y0: number, x1: number, y1: number): Quad => [x0, y1, x1, y1, x0, y0, x1, y0];
const highlight = (id: string, quads: Quad[], comment = '', type: 'highlight' | 'underline' = 'highlight'): AnnotationRecord => ({ ...base, id, type, anchor: anchor('span', quads) as never, body: { comment } });
const ink = (id: string, points: number[], size: 1 | 2 | 3): AnnotationRecord => ({ ...base, id, type: 'ink', anchor: anchor('region', [box(0, 0, 10, 10)]) as never, body: { size, points } });
const note = (id: string, x: number, y: number): AnnotationRecord => ({ ...base, id, type: 'note', anchor: anchor('region', [pointQuad(x, y)]) as never, body: { text: 'n' } });

describe('pageShapes: the three layers of a page from its records (spec 4.2)', () => {
  it('a highlight quad is a polygon upper left, upper right, lower right, lower left, in the viewport at scale 1', () => {
    const s = pageShapes([highlight('h', [box(10, 40, 110, 60)])], viewportAt(0), opts());
    expect(s.wash).toEqual([{ id: 'h', color: 3, points: [[10, 40], [110, 40], [110, 60], [10, 60]] }]);
  });

  it('turned a quarter the corners follow the viewport', () => {
    const s = pageShapes([highlight('h', [box(10, 40, 110, 60)])], viewportAt(90), opts());
    expect(s.wash[0]!.points).toEqual([[60, 10], [60, 110], [40, 110], [40, 10]]);
  });

  it('an underline is the lower edge, as thick as the larger of 0.75 pt and 7 % of the quad height, stepped down by half of that', () => {
    const tall = pageShapes([highlight('u', [box(10, 40, 110, 60)], '', 'underline')], viewportAt(0), opts()).lines[0]!; // height 20: 1.4
    expect(tall.width).toBeCloseTo(1.4, 6);
    expect([tall.x1, tall.x2]).toEqual([10, 110]);
    expect(tall.y1).toBeCloseTo(60 + 0.7, 6);
    expect(tall.y2).toBeCloseTo(60 + 0.7, 6);
    const thin = pageShapes([highlight('u', [box(10, 40, 110, 50)], '', 'underline')], viewportAt(0), opts()).lines[0]!; // height 10: 0.7 < 0.75
    expect(thin.width).toBe(0.75);
  });

  it('an underline on a page turned a quarter steps off its text the same way, along the turned lower edge', () => {
    const line = pageShapes([highlight('u', [box(10, 40, 110, 60)], '', 'underline')], viewportAt(90), opts()).lines[0]!;
    // Lower edge (10,40)-(110,40) lands on x = 40, running down from y = 10; "down" for the text is toward x = 40 - ... (away from the quad's upper edge at x = 60).
    expect(line.x1).toBeCloseTo(40 - 0.7, 6);
    expect(line.x2).toBeCloseTo(40 - 0.7, 6);
    expect([line.y1, line.y2]).toEqual([10, 110]);
  });

  it('a pen stroke is a path of the viewport points, as wide as its size: 1, 2 and 4 pt', () => {
    for (const [size, width] of [[1, 1], [2, 2], [3, 4]] as const) {
      const s = pageShapes([ink('s', [10, 10, 20, 10, 20, 30], size)], viewportAt(0), opts()).strokes[0]!;
      expect(s.width).toBe(width);
      expect(s.points).toEqual([[10, 90], [20, 90], [20, 70]]);
    }
  });

  it('a note is a mark at the point of its quad as shares of the page; a highlight with a note has a tail at the last quad\'s upper end corner', () => {
    const s = pageShapes([note('n', 50, 25), highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)], 'a comment')], viewportAt(0), opts());
    expect(s.notes).toEqual([{ id: 'n', color: 3, at: [0.25, 0.75] }]);
    expect(s.tails).toEqual([{ id: 'h', color: 3, at: [0.4, 0.62] }]);
  });

  it('the tail\'s corner follows a quarter turn', () => {
    // Last quad's upper right (80, 38) at 90°: viewport (y, x) = (38, 80) of a 100 × 200 page.
    const s = pageShapes([highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)], 'c')], viewportAt(90), opts());
    expect(s.tails[0]!.at[0]).toBeCloseTo(38 / 100, 6);
    expect(s.tails[0]!.at[1]).toBeCloseTo(80 / 200, 6);
  });

  it('no tail for an empty comment, none for an underline-less note; the eraser\'s hidden ones are left out', () => {
    const records = [highlight('h', [box(10, 40, 110, 60)]), note('n', 50, 25), ink('s', [1, 1, 2, 2], 2)];
    expect(pageShapes(records, viewportAt(0), opts()).tails).toEqual([]);
    const hid = pageShapes(records, viewportAt(0), opts({ hidden: new Set(['h', 'n', 's']) }));
    expect([hid.wash, hid.strokes, hid.notes]).toEqual([[], [], []]);
  });

  it('rings: the selected one and the flashing ones, each around what it is — the quads\' box, a stroke\'s box, a note\'s mark', () => {
    const records = [highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)]), ink('s', [10, 10, 20, 10], 2), note('n', 50, 25)];
    const s = pageShapes(records, viewportAt(0), opts({ selected: 'h', flash: new Set(['s', 'n']) }));
    expect(s.rings.map((r) => [r.id, r.flash])).toEqual([['h', false], ['s', true], ['n', true]]);
    const stroke = s.rings[1]!.box; // the stroke's quad box(0,0,10,10): x 0-10, y 90-100 of the 200 × 100 page
    expect([stroke.left, stroke.top, stroke.width, stroke.height].map((v) => +v.toFixed(4))).toEqual([0, 0.9, 0.05, 0.1]);
    const h = s.rings[0]!.box;
    expect([h.left, h.top, h.width, h.height].map((v) => +v.toFixed(4))).toEqual([0.05, 0.4, 0.5, 0.4]);
  });
});

describe('noteMarkCentre: the mark\'s centre in CSS pixels of the page, kept 4 px inside it', () => {
  const page = { width: 400, height: 200 };
  const at = (x: number, y: number, rotation: 0 | 90 | 180 | 270 = 0) => noteMarkCentre({ kind: 'pdf', revisionId: 'r', precision: 'region', pageIndex: 0, quads: [pointQuad(x, y)], coordinateSpace: 'pdf-user-space' } as never, viewportAt(rotation), rotation % 180 === 0 ? page : { width: 200, height: 400 });

  it('is the point itself where the mark fits', () => {
    expect(at(100, 50)).toEqual([200, 100]);
  });
  it('pushes a mark at a corner in: its 20 px box stands 4 px from every edge', () => {
    expect(at(0, 0)).toEqual([14, 200 - 14]);
    expect(at(200, 100)).toEqual([400 - 14, 14]);
  });
  it('follows a quarter turn', () => {
    expect(at(100, 50, 90)).toEqual([50 * 2, 100 * 2]);
  });
});
