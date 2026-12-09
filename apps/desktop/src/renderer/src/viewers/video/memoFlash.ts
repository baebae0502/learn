import type { StoreApi } from 'zustand/vanilla';
import type { AnnotateTabStore } from '../../annotations/annotateTab';
import { CITE_FLASH_MS } from '../pdf/readerStore';
import { patchMemos, type VideoStore } from './videoStore';

const timers = new WeakMap<StoreApi<VideoStore>, ReturnType<typeof setTimeout>>();

/**
 * An undo or a redo of a memo (spec 7.5): its row rings for CITE_FLASH_MS and is the selected one, the pane scrolls it into view. The video has gone to its
 * time already (followUndo). The sidebar is not switched or opened: the seek alone is the cue when the pane is not shown.
 * A step that took the memo away (the undo of its creation) has no row to ring: the id is not selected or flashed, and a selection of it is let go.
 */
export function flashMemo(video: StoreApi<VideoStore>, annotate: AnnotateTabStore, ids: readonly string[], exists: (id: string) => boolean = () => true): void {
  const id = ids[0];
  if (id === undefined) return;
  const old = timers.get(video);
  if (old !== undefined) clearTimeout(old);
  if (!exists(id)) {
    timers.delete(video);
    const a = annotate.getState();
    if (a.selected === id) a.patch({ selected: null });
    if (a.popover === id) a.patch({ popover: null });
    patchMemos(video, { flash: null });
    return;
  }
  // The card being drawn on rings but is not selected: a selection would add a step to esc (tool, then drawing).
  if (annotate.getState().frameDrawing !== id) annotate.getState().patch({ selected: id });
  patchMemos(video, { flash: id });
  timers.set(video, setTimeout(() => {
    timers.delete(video);
    patchMemos(video, { flash: null });
  }, CITE_FLASH_MS));
}
