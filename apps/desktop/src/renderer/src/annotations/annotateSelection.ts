import { type AnnotationColor } from '@learn/domain';
import { queryClient } from '../data/query-client';
import { keys } from '../data/queries';
import { t } from '../strings';
import { showToast } from '../ui/toasts';
import { selectionSpans } from '../viewers/pdf/selectionAnchor';
import type { ReaderScope } from '../viewers/readerScope';
import { drawColorNow } from './drawSettings';
import { annotationsStore } from './annotationStore';
import { openPopover } from './annotateTab';
import { commitStep, noticeToast, selectionStep } from './fromSelection';

/** What the selection of the reader's text was made into: `none` when nothing could be made of it (no selection, a page not drawn, the item's limit, a quote too long). */
export type SelectionMade = 'made' | 'none';

/** The words of the selection are gone from the page and from the tab's selection: the annotation took its place (spec 6.1). */
export function releaseSelection(scope: ReaderScope): void {
  window.getSelection()?.removeAllRanges();
  scope.selection.setState({ range: null, text: '', open: false, lastText: '' });
  scope.pick.current = null;
}

/** esc over a keyboard pick the stage still holds: the pick is let go and true is answered; a pick somebody replaced since, or none, answers false. */
export function cancelPick(scope: ReaderScope): boolean {
  const held = scope.pick.current;
  if (held === null) return false;
  const live = window.getSelection();
  const same = live !== null && live.rangeCount > 0 && !live.isCollapsed && live.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, held) === 0 && live.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END, held) === 0;
  scope.pick.current = null;
  if (!same) return false;
  live.removeAllRanges();
  return true;
}

/**
 * Highlights or underlines the live selection of a reader tab in the colour in force (or the one named): one annotation per page it touches, one undo step
 * (spec 6.1, N14a). The one function the tools' release, H and U over a selection and the selection menu all call. The selection is let go when annotations
 * were made. A part over 12,000 characters is not made and says so; an item at its 20,000 makes nothing and says so.
 */
export async function annotateSelection(scope: ReaderScope, type: 'highlight' | 'underline', o: { range?: Range; color?: AnnotationColor; /** N: the first mark's pop-over opens with the focus in its note field (spec 5.4, N13). */ note?: boolean } = {}): Promise<SelectionMade> {
  const handle = scope.reader.getState().handle;
  const doc = handle?.document() ?? null;
  const viewer = handle?.viewer() ?? null;
  const live = window.getSelection();
  const range = o.range ?? (live && live.rangeCount > 0 && !live.isCollapsed ? live.getRangeAt(0).cloneRange() : null);
  const revisionId = queryClient.getQueryData<{ revisionId: string }>(keys.item(scope.id))?.revisionId;
  if (doc === null || viewer === null || range === null || revisionId === undefined) return 'none';
  const spans = await selectionSpans({ doc, viewer, revisionId, range });
  const step = selectionStep({ itemId: scope.id, spans, type, color: o.color ?? drawColorNow(), newId: () => crypto.randomUUID(), now: new Date().toISOString() });
  let first: string | null = null;
  const made = commitStep({
    step,
    held: annotationsStore.getState().items[scope.id]?.records.size ?? 0,
    act: (ops, focus) => {
      first = focus.id;
      annotationsStore.getState().act(scope.id, ops, { when: 'now', undo: true, focus });
    },
    notify: (n) => showToast({ kind: 'info', ...noticeToast(n) }),
  });
  if (!made) return 'none';
  scope.say.current?.(type === 'highlight' ? t.annotations.said.highlighted : t.annotations.said.underlined);
  releaseSelection(scope);
  if (o.note === true && first) openPopover(scope.annotate, first, { focusNote: true });
  return 'made';
}

/** Text of a PDF's page is selected right now (the live selection, not the store's 300 ms read): H and U draw on it. */
export function liveTextSelection(): boolean {
  const live = window.getSelection();
  if (!live || live.rangeCount === 0 || live.isCollapsed) return false;
  const node = live.getRangeAt(0).startContainer;
  return (node instanceof Element ? node : node.parentElement)?.closest('.pdfViewer .textLayer') != null;
}
