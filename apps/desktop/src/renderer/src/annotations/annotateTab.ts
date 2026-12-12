import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AnnotationRecord, AnnotationTool } from '@learn/domain';
import { NO_FILTER, type PaneFilter } from './notesPaneRows';

/** What one reader tab keeps of its annotating while it is open: never saved, gone with the tab (spec 7.6). */
export interface AnnotateTab {
  tool: AnnotationTool;
  /** The annotation selected, by id. */
  selected: string | null;
  /** The annotation whose popover is open, by id (a draft note's too). */
  popover: string | null;
  /** The popover was opened to write: its note field takes the focus once, and this is let go when it has. */
  popoverFocus: boolean;
  /** A point note that exists in memory only, until its text is not blank (spec 6.2, N14): the layer draws it, the store does not hold it. */
  draft: AnnotationRecord | null;
  /** The card (by id) a still frame is being drawn on, or null. */
  frameDrawing: string | null;
  /** The notes pane's filter (spec 8.2): this tab's own, a transient state that is never saved. */
  paneFilter: PaneFilter;
  /** The pen strokes a pen row of the notes pane selected together (`selected` is the topmost); ⌫ and a colour act on all. Let go when the selection is set another way. */
  group: readonly string[] | null;
  /**
   * A row the notes pane is to show, take the cursor to and flash once (by its annotation's or check question's id): a jump to a check question's row
   * (spec 13.8) asks before the pane may be drawn, and the pane lets it go when it has.
   */
  rowFlash: string | null;
}

export type AnnotateTabStore = StoreApi<AnnotateTab & { patch(p: Partial<AnnotateTab>): void }>;

export function createAnnotateTab(): AnnotateTabStore {
  return createStore<AnnotateTab & { patch(p: Partial<AnnotateTab>): void }>()((set) => ({
    tool: 'select',
    selected: null,
    popover: null,
    popoverFocus: false,
    draft: null,
    frameDrawing: null,
    paneFilter: NO_FILTER,
    group: null,
    rowFlash: null,
    // A selection set without its group (a press on the page, esc, the pop-over) is a selection of one.
    patch: (p) => set('selected' in p && !('group' in p) ? { ...p, group: null } : p),
  }));
}

/** A tool's key or button (spec 5.4): the tool is the tab's; the tool already on is pressed again → the select tool. */
export function pressTool(tab: AnnotateTabStore, tool: AnnotationTool): void {
  const { tool: now, patch } = tab.getState();
  patch({ tool: tool !== 'select' && tool === now ? 'select' : tool });
}

/** The popover of an annotation opens, and the annotation is the selected one; `focusNote` asks for the note field's focus (N, 노트 편집, a new point note). */
export function openPopover(tab: AnnotateTabStore, id: string, o: { focusNote?: boolean } = {}): void {
  tab.getState().patch({ selected: id, popover: id, popoverFocus: o.focusNote === true });
}

/** The popover closes and the annotation stays selected (esc's next step lets go of it). */
export function closePopover(tab: AnnotateTabStore): void {
  tab.getState().patch({ popover: null, popoverFocus: false });
}

/**
 * The drawing on a still frame ends (spec 10.3): the card keeps its strokes, the pen is put down, and the card it ends becomes the selected one (⌫ and the
 * annotation menu are for it, now that the bar's colour menu is gone). A card that is no longer there (`exists` says so: undone away, the tab going) is not selected.
 */
export function endFrameDrawing(tab: AnnotateTabStore, exists: (id: string) => boolean = () => true): void {
  const id = tab.getState().frameDrawing;
  tab.getState().patch({ frameDrawing: null, tool: 'select', ...(id !== null && exists(id) ? { selected: id } : {}) });
}

/** What one esc did: the first of a list that applied, never two. `frame` is the end of a card's drawing, which Task 18 carries out. */
export type EscapeStep = 'popover' | 'selection' | 'tool' | 'frame';

/** esc (spec 5.4): close the popover → let go of the selected mark → the select tool → end the drawing on a still frame. One per press. */
export function escapeStep(tab: AnnotateTabStore): EscapeStep | null {
  const s = tab.getState();
  if (s.popover !== null) {
    closePopover(tab);
    return 'popover';
  }
  if (s.selected !== null) {
    s.patch({ selected: null });
    return 'selection';
  }
  if (s.tool !== 'select') {
    s.patch({ tool: 'select' });
    return 'tool';
  }
  return s.frameDrawing !== null ? 'frame' : null;
}
