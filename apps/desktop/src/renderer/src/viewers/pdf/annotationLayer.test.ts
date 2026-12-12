import { describe, expect, it } from 'vitest';
import { pointQuad, type AnnotationRecord, type Quad } from '@learn/domain';
import { TAIL_OFFSET_PX, affineOf, carry, noteMarkCentre, pageShapes, type LayerOptions } from './annotationLayer';

type Point = [number, number];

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
const opts = (over: Partial<LayerOptions> = {}): LayerOptions => ({ pageColor: 'original', selected: null, flash: new Set(), hidden: new Set(), going: new Set(), ...over });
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

  it('an underline is the lower edge, as thick as the larger of 1 pt and 7 % of the quad height, stepped down by half of that', () => {
    const tall = pageShapes([highlight('u', [box(10, 40, 110, 60)], '', 'underline')], viewportAt(0), opts()).lines[0]!; // height 20: 1.4
    expect(tall.width).toBeCloseTo(1.4, 6);
    expect([tall.x1, tall.x2]).toEqual([10, 110]);
    expect(tall.y1).toBeCloseTo(60 + 0.7, 6);
    expect(tall.y2).toBeCloseTo(60 + 0.7, 6);
    const thin = pageShapes([highlight('u', [box(10, 40, 110, 50)], '', 'underline')], viewportAt(0), opts()).lines[0]!; // height 10: 0.7 < 1
    expect(thin.width).toBe(1);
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
    expect(s.tails).toEqual([{ id: 'h', color: 3, at: [0.4, 0.62], dir: [1, 0] }]);
  });

  it('a note on a page alone (an accepted proposal) stands at the point found for it (spec 13.7), turned with the page, and is ringed as a point note is', () => {
    const pageNote = { ...note('p', 0, 0), anchor: { kind: 'pdf', revisionId: 'r', precision: 'page', pageIndex: 0 } as never };
    const pagePoints = new Map([['p', [20, 90] as const]]);
    const s = pageShapes([pageNote, note('n', 50, 25)], viewportAt(0), opts({ selected: 'p', pagePoints }));
    expect(s.notes).toEqual([{ id: 'p', color: 3, at: [0.1, 0.1] }, { id: 'n', color: 3, at: [0.25, 0.75] }]);
    expect(s.rings).toEqual([{ id: 'p', flash: false, pad: [2, 2], box: { left: 0.1, top: 0.1, width: 0, height: 0 } }]);
    // The reader's quarter turn carries the page-space point as it carries a point note's: viewport (y, x) of a 100 × 200 page.
    expect(pageShapes([pageNote], viewportAt(90), opts({ pagePoints })).notes).toEqual([{ id: 'p', color: 3, at: [0.9, 0.1] }]);
  });

  it('a note on a page alone with no point yet (its page\'s text not read) is not drawn and throws nothing; the point note beside it is still drawn', () => {
    const pageNote = { ...note('p', 0, 0), anchor: { kind: 'pdf', revisionId: 'r', precision: 'page', pageIndex: 0 } as never };
    for (const pagePoints of [undefined, new Map([['other', [1, 1] as const]])]) {
      const s = pageShapes([pageNote, note('n', 50, 25)], viewportAt(0), opts({ selected: 'p', ...(pagePoints ? { pagePoints } : {}) }));
      expect(s.notes).toEqual([{ id: 'n', color: 3, at: [0.25, 0.75] }]);
      expect(s.rings).toEqual([]);
    }
  });

  it('the tail\'s corner follows a quarter turn', () => {
    // Last quad's upper right (80, 38) at 90°: viewport (y, x) = (38, 80) of a 100 × 200 page.
    const s = pageShapes([highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)], 'c')], viewportAt(90), opts());
    expect(s.tails[0]!.at[0]).toBeCloseTo(38 / 100, 6);
    expect(s.tails[0]!.at[1]).toBeCloseTo(80 / 200, 6);
    // Reading on down the column: the tail is pushed +7 px down (TAIL_OFFSET_PX along dir), not across.
    expect(s.tails[0]!.dir).toEqual([0, 1]);
  });

  it('the tail stands 7 px past the line\'s end along the reading direction (half its 12 px and 1 px), at 0° and 90°', () => {
    expect(TAIL_OFFSET_PX).toBe(7);
    for (const rotation of [0, 90] as const) {
      const t = pageShapes([highlight('h', [box(10, 40, 110, 60)], 'c')], viewportAt(rotation), opts()).tails[0]!;
      expect(Math.hypot(...t.dir)).toBeCloseTo(1, 9);
      // The offset applied (CSS px) moves the centre only along the direction the text runs: its component across is nil.
      const across: Point = [-t.dir[1], t.dir[0]];
      expect(across[0] * (t.dir[0] * TAIL_OFFSET_PX) + across[1] * (t.dir[1] * TAIL_OFFSET_PX)).toBeCloseTo(0, 9);
      expect(t.dir).toEqual(rotation === 0 ? [1, 0] : [0, 1]);
    }
  });

  it('no tail for an empty comment, none for an underline-less note; the eraser\'s hidden ones are left out', () => {
    const records = [highlight('h', [box(10, 40, 110, 60)]), note('n', 50, 25), ink('s', [1, 1, 2, 2], 2)];
    expect(pageShapes(records, viewportAt(0), opts()).tails).toEqual([]);
    const hid = pageShapes(records, viewportAt(0), opts({ hidden: new Set(['h', 'n', 's']) }));
    expect([hid.wash, hid.strokes, hid.notes]).toEqual([[], [], []]);
  });

  it('a stroke the eraser is passing over is still drawn, marked as going, with a dash that keeps a gap open under its round caps; hidden is still left out', () => {
    const records = [ink('s', [10, 10, 20, 10], 3), ink('t', [10, 30, 20, 30], 1), highlight('h', [box(10, 40, 110, 60)])];
    const s = pageShapes(records, viewportAt(0), opts({ going: new Set(['s', 'h']), scale: 2 }));
    expect(s.strokes.map((x) => [x.id, x.going])).toEqual([['s', true], ['t', false]]);
    // 3 and 5 CSS px at twice the page's size are 1.5 and 2.5 page units, and the gap is let out by the width (4 pt for size 3) so the caps do not close it.
    expect(s.strokes[0]!.dash).toEqual([1.5, 2.5 + 4]);
    expect(s.strokes[1]!.dash).toBeNull();
    expect(s.wash, 'only strokes go: a highlight is never given to the eraser').toHaveLength(1);
    expect(pageShapes(records, viewportAt(0), opts({ going: new Set(['s']), hidden: new Set(['s']) })).strokes.map((x) => x.id)).toEqual(['t']);
  });

  it('a selected group (a pen row\'s strokes) is ringed stroke by stroke, the one `selected` and the rest of `group`', () => {
    const strokes = [ink('a', [10, 10, 20, 10], 2), ink('b', [10, 30, 20, 30], 2), ink('c', [10, 50, 20, 50], 2)];
    const s = pageShapes(strokes, viewportAt(0), opts({ selected: 'a', group: new Set(['a', 'b']) }));
    expect(s.rings.map((r) => r.id)).toEqual(['a', 'b']);
    expect(pageShapes(strokes, viewportAt(0), opts({ selected: 'a' })).rings.map((r) => r.id)).toEqual(['a']);
  });

  it('rings: the selected one and the flashing ones, each around what it is — a ring for each line of a highlight, a stroke\'s box, a note\'s mark', () => {
    const records = [highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)]), ink('s', [10, 10, 20, 10], 2), note('n', 50, 25)];
    const s = pageShapes(records, viewportAt(0), opts({ selected: 'h', flash: new Set(['s', 'n']) }));
    expect(s.rings.map((r) => [r.id, r.flash])).toEqual([['h', false], ['h', false], ['s', true], ['n', true]]);
    const boxes = (id: string) => s.rings.filter((r) => r.id === id).map((r) => [r.box.left, r.box.top, r.box.width, r.box.height].map((v) => +v.toFixed(4)));
    // Line one: x 10–110, y 40–60 of the 200 × 100 page; line two: x 10–80, y 62–80 — two boxes, not their bounding box (x 10–110, y 40–80).
    expect(boxes('h')).toEqual([[0.05, 0.4, 0.5, 0.2], [0.05, 0.62, 0.35, 0.18]]);
    expect(boxes('s')).toEqual([[0.045, 0.89, 0.06, 0.02]]); // the stroke's points x 10-20 on the line y 90 (from the top), and half its 2 pt width (1) on every side: the round ends stand inside the ring
  });

  it('quads on one line are one run, however many pieces: a ring for each line, not for each quad', () => {
    const pieces = highlight('h', [box(10, 40, 50, 60), box(52, 40, 110, 60), box(10, 20, 80, 38)]);
    const s = pageShapes([pieces], viewportAt(0), opts({ selected: 'h' }));
    expect(s.rings).toHaveLength(2);
    expect(s.rings[0]!.box.width).toBeCloseTo(0.5, 6); // x 10–110
  });

  it('a ring stands 1 px out along the text and 0.5 px across it (a word space is 3.5 px: 2 px and the stroke filled it); a stroke\'s box 2 px all round', () => {
    const line = pageShapes([highlight('h', [box(10, 40, 110, 60)])], viewportAt(0), opts({ selected: 'h' })).rings[0]!;
    expect(line.pad).toEqual([1, 0.5]);
    // Turned a quarter the lines run down the page: along is y.
    const column = pageShapes([highlight('h', [box(10, 40, 110, 60)])], viewportAt(90), opts({ selected: 'h' })).rings[0]!;
    expect(column.pad).toEqual([0.5, 1]);
    expect(pageShapes([ink('s', [10, 10, 20, 10], 2)], viewportAt(0), opts({ selected: 's' })).rings[0]!.pad).toEqual([2, 2]);
  });

  it('a selected underline is rung whole: the ring\'s lower edge is below the line\'s lower edge (the line stands under the quad, stepped down by half its width)', () => {
    const line = pageShapes([highlight('u', [box(10, 40, 110, 60)], '', 'underline')], viewportAt(0), opts({ selected: 'u' }));
    const ring = line.rings[0]!;
    const under = line.lines[0]!;
    const ringBottom = (ring.box.top + ring.box.height) * 100; // page units, 100 high
    expect(ringBottom).toBeGreaterThanOrEqual(under.y1 + under.width / 2);
    expect(ringBottom).toBeCloseTo(60 + under.width + 0.5, 6); // down to the quad's bottom (y 40 of 100 from the top) and the line's width and 0.5 more
    // A highlight keeps its box as it was.
    expect(pageShapes([highlight('h', [box(10, 40, 110, 60)])], viewportAt(0), opts({ selected: 'h' })).rings[0]!.box.height).toBeCloseTo(0.2, 6);
  });

  it('a stroke\'s ring contains every point and half the stroke\'s width round it, whatever box its anchor holds (a long stroke is saved before it is finished)', () => {
    // The box of `ink` is 0–10 square; the points go on past it.
    const s = pageShapes([ink('s', [10, 10, 40, 30], 3)], viewportAt(0), opts({ selected: 's' }));
    const r = s.rings[0]!;
    const half = 2; // size 3 is 4 pt
    expect(r.box.left * 200).toBeCloseTo(10 - half, 6);
    expect((r.box.left + r.box.width) * 200).toBeCloseTo(40 + half, 6);
    // The page is 100 high and the points are in the page's own space (y up): 10 and 30 are 90 and 70 from the top.
    expect(r.box.top * 100).toBeCloseTo(70 - half, 6);
    expect((r.box.top + r.box.height) * 100).toBeCloseTo(90 + half, 6);
  });

  it('a column of text on a turned page is run by its own direction: the same count of runs', () => {
    const s = pageShapes([highlight('h', [box(10, 40, 110, 60), box(10, 20, 80, 38)])], viewportAt(90), opts({ selected: 'h' }));
    expect(s.rings).toHaveLength(2);
  });
});

describe('pageShapes on a page with its own /Rotate: corners are named in the frame that makes its text upright', () => {
  // A word whose page-space box is x 40–52 (the line\'s height) by y 10–60 (along the text) on a 200 × 100 page /Rotate-ed: the lines run along y.
  const word = (rotate: 0 | 90 | 180 | 270, quad: Quad) => pageShapes([highlight('u', [quad], 'c', 'underline')], viewportAt(rotate), opts({ pageRotate: rotate }));

  it('/Rotate 90: the underline runs along the text\'s lower side at the normal width, and the tail stands at the text\'s end', () => {
    const s = word(90, box(40, 10, 52, 60));
    const line = s.lines[0]!;
    expect(line.width).toBe(1);
    expect(line.x1).toBeCloseTo(10, 6);
    expect(line.x2).toBeCloseTo(60, 6);
    expect(line.y1).toBeCloseTo(52.5, 6);
    expect(line.y2).toBeCloseTo(52.5, 6);
    expect(s.tails[0]!.at[0]).toBeCloseTo(60 / 100, 6);
    expect(s.tails[0]!.at[1]).toBeCloseTo(40 / 200, 6);
    expect(s.tails[0]!.dir).toEqual([1, 0]);
  });

  it('without the page\'s own turn the same quad would be a bar across the word\'s end (what this fixes)', () => {
    const wrong = pageShapes([highlight('u', [box(40, 10, 52, 60)], 'c', 'underline')], viewportAt(90), opts());
    expect(wrong.lines[0]!.width).toBeGreaterThan(3);
  });

  it('/Rotate 180: lower side below the text, the end to the right', () => {
    const s = word(180, box(100, 30, 150, 42));
    const line = s.lines[0]!;
    expect([line.x1, line.x2]).toEqual([50, 100]);
    expect(line.y1).toBeCloseTo(42.5, 6);
    expect(line.width).toBe(1);
    expect(s.tails[0]!.at).toEqual([100 / 200, 30 / 100]);
    expect(s.tails[0]!.dir).toEqual([1, 0]);
  });

  it('/Rotate 270', () => {
    const s = word(270, box(40, 10, 52, 60));
    const line = s.lines[0]!;
    expect([line.x1, line.x2]).toEqual([40, 90]);
    expect(line.y1).toBeCloseTo(160.5, 6);
    expect(line.width).toBe(1);
    expect(s.tails[0]!.at[0]).toBeCloseTo(90 / 100, 6);
    expect(s.tails[0]!.at[1]).toBeCloseTo(148 / 200, 6);
    expect(s.tails[0]!.dir).toEqual([1, 0]);
  });

  it('the reader\'s own turn on top of /Rotate moves the drawing with the page: /Rotate 90 and a quarter more is the 180° picture of the same text', () => {
    const turned = pageShapes([highlight('u', [box(40, 10, 52, 60)], 'c', 'underline')], viewportAt(180), opts({ pageRotate: 90 }));
    // Upright text at the page\'s 90 now reads upside down at 180: its lower side is the screen\'s upper one — the underline is above the text.
    const upright = word(90, box(40, 10, 52, 60)).lines[0]!;
    expect(turned.lines[0]!.width).toBe(upright.width);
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
  it('a note on a page alone takes the point found for it, as a point note at that point would', () => {
    const pageAnchor = { kind: 'pdf', revisionId: 'r', precision: 'page', pageIndex: 0 } as never;
    expect(noteMarkCentre(pageAnchor, viewportAt(0), page, [100, 50])).toEqual(at(100, 50));
    expect(noteMarkCentre(pageAnchor, viewportAt(0), page, [0, 0])).toEqual(at(0, 0));
    expect(() => noteMarkCentre(pageAnchor, viewportAt(0), page)).toThrow();
  });
});

describe('a stroke is converted once while its body and the page stay (the rebuild of a page reuses it)', () => {
  it('the same record on the same page gives the same points; a turn, or a new body, gives new ones', () => {
    const r = ink('c', [10, 10, 20, 10, 30, 40], 2);
    const first = pageShapes([r], viewportAt(0), opts()).strokes[0]!.points;
    expect(pageShapes([r], viewportAt(0), opts({ selected: 'c' })).strokes[0]!.points, 'a selection or a colour reuses them').toBe(first);
    expect(pageShapes([r], viewportAt(90), opts()).strokes[0]!.points, 'a turn of the page does not').not.toBe(first);
    const changed = { ...r, version: 2, body: { size: 2 as const, points: [10, 10, 20, 10, 30, 41] } } as AnnotationRecord;
    expect(pageShapes([changed], viewportAt(0), opts()).strokes[0]!.points, 'a new body does not').not.toBe(first);
    expect(pageShapes([changed], viewportAt(0), opts()).strokes[0]!.points).toEqual([[10, 90], [20, 90], [30, 59]]);
  });
});

describe('carry: what was drawn for one turn of the page, moved to another by one matrix', () => {
  it('takes every point of a stroke from its place in one turn of the page to its place in another', () => {
    const turns = [0, 90, 180, 270] as const;
    for (const from of turns) {
      for (const to of turns) {
        const [vf, vt] = [viewportAt(from), viewportAt(to)];
        const [a, b, c, d, e, f] = carry(affineOf(vf), affineOf(vt));
        for (const [x, y] of [[10, 10], [150, 60], [0, 99.5], [200, 0]] as const) {
          const [px, py] = vf.convertToViewportPoint(x, y) as [number, number];
          const [qx, qy] = vt.convertToViewportPoint(x, y) as [number, number];
          expect(a * px + c * py + e).toBeCloseTo(qx, 6);
          expect(b * px + d * py + f).toBeCloseTo(qy, 6);
        }
      }
    }
  });
});
