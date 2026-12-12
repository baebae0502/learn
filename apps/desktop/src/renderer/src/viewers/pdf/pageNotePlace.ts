import { buildPageText, type NoteBody } from '@learn/domain';
import type { Turn } from './attachedMark';
import { mapParagraph } from './paragraphMark';
import type { ItemGeom } from './selectionAnchor';

/** How far before its paragraph's first line a note on a page anchor stands, and how far in from the page's top left it stands when it has none (spec 13.7). */
export const PAGE_NOTE_GAP_PT = 14;
export const PAGE_NOTE_CORNER_PT = 24;

/** The way a line runs on the page, by its item's turn. */
const DIRECTION: Record<Turn, readonly [number, number]> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/** The start of the item the paragraph's first character falls in, on the layer's items; null when the paragraph cannot be moved onto them or that item is set at a slant. */
function firstLineAt(para: NonNullable<NoteBody['para']>, text: NonNullable<Parameters<typeof pageNotePoint>[0]['text']>): NonNullable<ItemGeom['at']> | null {
  const range = mapParagraph({ normalized: text.normalized, layer: text.runs, from: para.from, to: para.to, head: para.head });
  if (range === null) return null;
  const { starts } = buildPageText(text.runs);
  const item = text.runs.findIndex((r, i) => r.str !== '' && starts[i]! <= range.start && range.start < starts[i]! + r.str.length);
  return item === -1 ? null : (text.items[item]?.at ?? null);
}

/**
 * Spec 13.7: where a note on a page anchor stands, in page space (PDF user units) — the same at every zoom and rotation of the reader. ① The note's
 * paragraph moved onto the layer's items (mapParagraph): 14 pt before the start of its first line, against the text's direction, at the middle of that
 * line's height. ② Otherwise 24 pt · 24 pt in from the top left of the page as its own /Rotate stands it up (P-10).
 */
export function pageNotePoint(o: {
  para: NoteBody['para'];
  text: { normalized: ReadonlyArray<{ str: string; hasEOL: boolean }>; runs: ReadonlyArray<{ str: string; hasEOL: boolean }>; items: readonly ItemGeom[] } | null;
  view: readonly [number, number, number, number];
  pageRotate: 0 | 90 | 180 | 270;
}): [number, number] {
  const at = o.para !== undefined && o.text !== null ? firstLineAt(o.para, o.text) : null;
  if (at !== null) {
    const [dx, dy] = DIRECTION[at.turn];
    // Up from the line: the direction turned a quarter counter-clockwise (page space runs y up).
    const [ux, uy] = [-dy, dx];
    return [at.x - PAGE_NOTE_GAP_PT * dx + (at.h / 2) * ux, at.y - PAGE_NOTE_GAP_PT * dy + (at.h / 2) * uy];
  }
  const [x0, y0, x1, y1] = o.view;
  const c = PAGE_NOTE_CORNER_PT;
  switch (o.pageRotate) {
    case 90:
      return [x0 + c, y0 + c];
    case 180:
      return [x1 - c, y0 + c];
    case 270:
      return [x1 - c, y1 - c];
    default:
      return [x0 + c, y1 - c];
  }
}
