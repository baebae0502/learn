import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AnnotationTool } from '@learn/domain';

/** What one reader tab keeps of its annotating while it is open: never saved, gone with the tab (spec 7.6). */
export interface AnnotateTab {
  tool: AnnotationTool;
  /** The annotation selected, by id. */
  selected: string | null;
  /** The annotation whose popover is open, by id. */
  popover: string | null;
  /** The card (by id) a still frame is being drawn on, or null. */
  frameDrawing: string | null;
}

export type AnnotateTabStore = StoreApi<AnnotateTab & { patch(p: Partial<AnnotateTab>): void }>;

export function createAnnotateTab(): AnnotateTabStore {
  return createStore<AnnotateTab & { patch(p: Partial<AnnotateTab>): void }>()((set) => ({
    tool: 'select',
    selected: null,
    popover: null,
    frameDrawing: null,
    patch: (p) => set(p),
  }));
}

/** A tool's key or button (spec 5.4): the tool is the tab's; the tool already on is pressed again → the select tool. */
export function pressTool(tab: AnnotateTabStore, tool: AnnotationTool): void {
  const { tool: now, patch } = tab.getState();
  patch({ tool: tool !== 'select' && tool === now ? 'select' : tool });
}

/** What one esc did: the first of a list that applied, never two. `frame` is the end of a card's drawing, which Task 18 carries out. */
export type EscapeStep = 'popover' | 'selection' | 'tool' | 'frame';

/** esc (spec 5.4): close the popover → let go of the selected mark → the select tool → end the drawing on a still frame. One per press. */
export function escapeStep(tab: AnnotateTabStore): EscapeStep | null {
  const s = tab.getState();
  if (s.popover !== null) {
    s.patch({ popover: null });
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
