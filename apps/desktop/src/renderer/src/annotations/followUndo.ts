/** Where an undo or a redo takes the reader: the page (0-based) or the time of the step it undid. */
export interface UndoFocus {
  id: string;
  pageIndex: number | null;
  atMs: number | null;
}

/** What the shown reader offers: a PDF's page and its jump, a time reader's playhead and its seek. Absent where that reader is not open. */
export interface FollowTarget {
  pageNumber?: number;
  jumpToPage?(pageNumber: number): void;
  timeMs?: number;
  seekTo?(ms: number): void;
}

/** The reader goes to the page or the time of the undone step, if it is not there already (spec 7.6). */
export function followUndo(focus: UndoFocus, to: FollowTarget): void {
  if (focus.pageIndex !== null) {
    if (to.jumpToPage && to.pageNumber !== focus.pageIndex + 1) to.jumpToPage(focus.pageIndex + 1);
  } else if (focus.atMs !== null) {
    if (to.seekTo && to.timeMs !== focus.atMs) to.seekTo(focus.atMs);
  }
}
