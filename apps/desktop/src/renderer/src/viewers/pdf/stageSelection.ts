import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import { layerModel, pageTextOf, place, type PageModel, type PageView } from './selectionAnchor';

/**
 * Text picked by the keyboard on the PDF stage (R-D21): nothing in Chromium or in the product places a caret on a text layer, so the stage does it.
 * ↩ takes the line nearest the centre of what is visible, ⇧→ ⇧← extend it by a word, ⇧↓ ⇧↑ by a line, esc lets go. The result is a real DOM range in
 * `getSelection()`, so the 300 ms read of the translation pop-up and the tutor's basket, H and U, the selection menu all take it as they take a pointer's.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The index of the box nearest the centre of `view` (0 away when it holds the centre), among those that are in view at all; null when none is. */
export function nearestBox(boxes: readonly Box[], view: Box): number | null {
  const cx = (view.left + view.right) / 2;
  const cy = (view.top + view.bottom) / 2;
  let best: number | null = null;
  let bestAway = Infinity;
  boxes.forEach((b, i) => {
    if (b.right <= view.left || b.left >= view.right || b.bottom <= view.top || b.top >= view.bottom) return;
    const away = Math.hypot(Math.max(b.left - cx, 0, cx - b.right), Math.max(b.top - cy, 0, cy - b.bottom));
    if (away < bestAway) {
      best = i;
      bestAway = away;
    }
  });
  return best;
}

export interface LineRange {
  start: number;
  end: number;
}

/** The lines of a page's text in page-text offsets: a line ends after an item that says it does; an empty item ends one but adds no text to it. */
export function lineRanges(starts: readonly number[], lens: readonly number[], hasEOL: readonly boolean[]): LineRange[] {
  const lines: LineRange[] = [];
  let open: LineRange | null = null;
  starts.forEach((s, i) => {
    if ((lens[i] ?? 0) > 0) {
      if (open === null) lines.push((open = { start: s, end: s + lens[i]! }));
      else open.end = s + lens[i]!;
    }
    if (hasEOL[i]) open = null;
  });
  return lines;
}

export type FocusMove = 'wordForward' | 'wordBack' | 'lineDown' | 'lineUp';
const SPACE = /\s/u;

/** Where the moving end of a selection goes (the other end stays): by a word to the end of the next one or the start of the one before, by a line to the end of the next or the one before. */
export function moveFocus(text: string, lines: readonly LineRange[], focus: number, move: FocusMove): number {
  if (move === 'wordForward') {
    let i = focus;
    while (i < text.length && SPACE.test(text[i]!)) i++;
    while (i < text.length && !SPACE.test(text[i]!)) i++;
    return i;
  }
  if (move === 'wordBack') {
    let i = focus;
    while (i > 0 && SPACE.test(text[i - 1]!)) i--;
    while (i > 0 && !SPACE.test(text[i - 1]!)) i--;
    return i;
  }
  if (lines.length === 0) return focus;
  // The line the end stands in (an end at a line's end is in that line); one in a gap is in the next line.
  let at = lines.findIndex((l) => focus > l.start && focus <= l.end);
  if (at < 0) at = lines.findIndex((l) => l.end >= focus);
  if (at < 0) at = lines.length - 1;
  if (move === 'lineDown') return (lines[at + 1] ?? lines[at]!).end;
  return lines[at - 1]?.end ?? lines[at]!.start;
}

interface Held {
  pageIndex: number;
  anchor: number;
  focus: number;
  /** The range as it was set, to tell it from a selection somebody else made since. */
  range: Range;
}

export interface StageSelection {
  /** The pick this stage still holds and the page still shows, or null (somebody selected something else since, or it was let go). */
  heldRange(): Range | null;
  /** ↩: the line nearest the centre of the visible stage; false when there is no text in view. */
  selectLine(): Promise<boolean>;
  /** ⇧ and an arrow: the held selection's moving end; false when no selection of this was made (or it was changed since). */
  extend(move: FocusMove): Promise<boolean>;
  /** esc: whatever is selected in the stage goes; false when nothing was. */
  clear(): boolean;
}

const sameRange = (a: Range, b: Range): boolean =>
  a.compareBoundaryPoints(Range.START_TO_START, b) === 0 && a.compareBoundaryPoints(Range.END_TO_END, b) === 0;

export function createStageSelection(o: { doc: PDFDocumentProxy; viewer: PDFViewer; scroller: HTMLElement; /** Told whenever the held pick changes (null: let go), so the 300 ms read of a pointer's selection knows a keyboard's pick is not its own. */ onHold?(range: Range | null): void }): StageSelection {
  let held: Held | null = null;
  /** One key at a time: a held ⇧→ asks again before the last answer came, and each move starts from where the one before ended. */
  let chain: Promise<unknown> = Promise.resolve();
  const queued = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };

  const model = async (pageIndex: number): Promise<{ m: PageModel; lines: LineRange[] } | null> => {
    const view = o.viewer.getPageView(pageIndex) as PageView | undefined;
    if (!view?.textLayer) return null;
    const loaded = await pageTextOf(o.doc, pageIndex);
    if (view.textLayer === null) return null;
    try {
      const m = layerModel(view, loaded);
      const lens = loaded.page.starts.map((_, i) => m.spans[i]?.firstChild?.textContent?.length ?? 0);
      return { m, lines: lineRanges(loaded.page.starts, lens, loaded.runs.map((r) => r.hasEOL)) };
    } catch {
      return null; // the layer is still being laid out
    }
  };

  /** The selection from `anchor` to `focus` of a page's text, kept with its direction. */
  const apply = (pageIndex: number, m: PageModel, anchor: number, focus: number): void => {
    const forward = focus >= anchor;
    const a = place(m, anchor, forward ? 'start' : 'end');
    const f = place(m, focus, forward ? 'end' : 'start');
    const sel = window.getSelection()!;
    sel.setBaseAndExtent(m.spans[a.item]!.firstChild!, a.offset, m.spans[f.item]!.firstChild!, f.offset);
    held = { pageIndex, anchor, focus, range: sel.getRangeAt(0).cloneRange() };
    o.onHold?.(held.range);
    scrollToFocus(m, focus);
  };

  /** The moving end of the pick is kept in view inside the scroller, 24 px from its edge (a text field's caret does the same). */
  const scrollToFocus = (m: PageModel, focus: number): void => {
    const end = place(m, focus, 'end');
    const node = m.spans[end.item]?.firstChild;
    if (!node) return;
    const r = document.createRange();
    r.setStart(node, Math.max(0, end.offset - 1));
    r.setEnd(node, end.offset);
    const box = r.getBoundingClientRect();
    const at = o.scroller.getBoundingClientRect();
    // What is visible is the scroller less its scroll bars (clientWidth, clientHeight).
    const view = { left: at.left, top: at.top, right: at.left + o.scroller.clientWidth, bottom: at.top + o.scroller.clientHeight };
    if (box.height === 0) return;
    const by = (lo: number, hi: number, from: number, to: number): number => (hi > to - 24 ? hi - (to - 24) : lo < from + 24 ? lo - (from + 24) : 0);
    const top = by(box.top, box.bottom, view.top, view.bottom);
    const left = by(box.left, box.right, view.left, view.right);
    if (top !== 0 || left !== 0) o.scroller.scrollBy({ top, left });
  };

  const release = (): void => {
    held = null;
    o.onHold?.(null);
  };

  return {
    heldRange() {
      const sel = window.getSelection();
      if (!held || !sel || sel.rangeCount === 0 || sel.isCollapsed || !sameRange(sel.getRangeAt(0), held.range)) return null;
      return held.range;
    },
    selectLine: () => queued(async () => {
      const at = o.scroller.getBoundingClientRect();
      let best: { pageIndex: number; span: HTMLElement; away: number } | null = null;
      const centre = { x: (at.left + at.right) / 2, y: (at.top + at.bottom) / 2 };
      for (let i = 0; i < o.viewer.pagesCount; i++) {
        const view = o.viewer.getPageView(i) as PageView | undefined;
        const layer = view?.textLayer?.div;
        if (!layer) continue;
        const spans = [...layer.querySelectorAll<HTMLElement>('span:not(.markedContent)')].filter((s) => (s.textContent ?? '').trim() !== '');
        const boxes = spans.map((s) => s.getBoundingClientRect());
        const k = nearestBox(boxes, at);
        if (k === null) continue;
        const b = boxes[k]!;
        const away = Math.hypot(Math.max(b.left - centre.x, 0, centre.x - b.right), Math.max(b.top - centre.y, 0, centre.y - b.bottom));
        if (best === null || away < best.away) best = { pageIndex: i, span: spans[k]!, away };
      }
      if (best === null) return false;
      const got = await model(best.pageIndex);
      if (got === null) return false;
      const item = got.m.spans.indexOf(best.span);
      const at0 = item < 0 ? -1 : got.m.page.starts[item]!;
      const line = got.lines.find((l) => at0 >= l.start && at0 < l.end);
      if (!line) return false;
      apply(best.pageIndex, got.m, line.start, line.end);
      return true;
    }),
    extend: (move) => queued(async () => {
      const sel = window.getSelection();
      if (!held || !sel || sel.rangeCount === 0 || !sameRange(sel.getRangeAt(0), held.range)) {
        release();
        return false;
      }
      const now = held;
      const got = await model(now.pageIndex);
      if (got === null) return false;
      const focus = moveFocus(got.m.page.text, got.lines, now.focus, move);
      if (focus === now.focus) return true;
      apply(now.pageIndex, got.m, now.anchor, focus);
      return true;
    }),
    clear() {
      const sel = window.getSelection();
      const had = sel !== null && !sel.isCollapsed;
      sel?.removeAllRanges();
      release();
      return had;
    },
  };
}
