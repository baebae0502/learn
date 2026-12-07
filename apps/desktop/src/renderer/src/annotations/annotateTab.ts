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
