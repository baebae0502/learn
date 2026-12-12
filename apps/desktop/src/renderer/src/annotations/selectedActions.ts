import { readingPlace, type AnnotationColor } from '@learn/domain';
import type { AnnotateTabStore } from './annotateTab';
import type { AnnotationsState } from './annotationStore';
import { colorChange } from './chooseColor';
import { openPopover } from './annotateTab';

type Store = Pick<AnnotationsState, 'items' | 'act'>;

/** The strokes a pen row of the notes pane selected together, while the selection is still that row's. */
const selectedGroup = (tab: AnnotateTabStore, selected: string): readonly string[] | null => {
  const group = tab.getState().group;
  return group !== null && group.includes(selected) ? group : null;
};

/** ⌫, Delete and 필기 삭제 (spec 6.6): the selected annotation is deleted in one undo step — no sheet, no toast — and the selection and its popover let go. */
export function deleteSelected(itemId: string, tab: AnnotateTabStore, annotations: Store): boolean {
  const id = tab.getState().selected;
  // A draft note was never saved: deleting it only drops it.
  if (id !== null && tab.getState().draft?.id === id) {
    tab.getState().patch({ draft: null, selected: null, popover: null, popoverFocus: false });
    return true;
  }
  const records = annotations.items[itemId]?.records;
  if (id === null) return false;
  // A check question chosen in the notes pane (spec 13.8): its own delete, one step.
  if (!records?.has(id)) return deleteCard(itemId, tab, annotations, id);
  // A pen row's strokes go together, one undo step.
  const ids = (selectedGroup(tab, id) ?? [id]).filter((x) => records.has(x));
  annotations.act(itemId, ids.map((x) => ({ kind: 'delete' as const, id: x })), { when: 'now', undo: true });
  tab.getState().patch({ selected: null, popover: null, popoverFocus: false });
  return true;
}

/** 색 ▸ of the annotation menu: the selected annotation takes the colour in one undo step and stays selected; the colour of the next one is not changed. */
export function recolorSelected(itemId: string, tab: AnnotateTabStore, annotations: Store, color: AnnotationColor): boolean {
  const selected = tab.getState().selected;
  const records = annotations.items[itemId]?.records;
  const ops = (selected === null ? [] : (selectedGroup(tab, selected) ?? [selected])).flatMap((id) => colorChange(id, records?.get(id), color));
  if (ops.length === 0) return false;
  annotations.act(itemId, ops, { when: 'now', undo: true });
  return true;
}

/** 노트 편집 (spec 5.5): the pop-over of the selected annotation opens with the focus on its note field. A pen stroke has no note, so nothing opens for it. */
export function editSelected(itemId: string, tab: AnnotateTabStore, annotations: Store): boolean {
  const id = tab.getState().selected;
  const rec = id === null ? undefined : annotations.items[itemId]?.records.get(id);
  if (id === null || !rec || rec.type === 'ink') return false;
  openPopover(tab, id, { focusNote: true });
  return true;
}

/** The notes pane's ⌫ on a row: these annotations go in one undo step, and the selection and the pop-over of any of them are let go. */
export function deleteIds(itemId: string, tab: AnnotateTabStore, annotations: Store, ids: readonly string[]): boolean {
  const records = annotations.items[itemId]?.records;
  const live = ids.filter((id) => records?.has(id));
  if (live.length === 0) return false;
  annotations.act(itemId, live.map((id) => ({ kind: 'delete' as const, id })), { when: 'now', undo: true });
  const now = tab.getState();
  if ((now.selected !== null && live.includes(now.selected)) || (now.popover !== null && live.includes(now.popover))) now.patch({ selected: null, popover: null, popoverFocus: false });
  return true;
}

/**
 * A check question's ⌫ (its row's, or 필기 삭제 with it chosen — spec 13.8): one `deleteCard` step, whose undo and redo take the reader to its page or
 * its time; a selection of it is let go. False for a card the item does not hold.
 */
export function deleteCard(itemId: string, tab: AnnotateTabStore, annotations: Store, id: string): boolean {
  const card = annotations.items[itemId]?.cards.find((c) => c.id === id);
  if (!card) return false;
  const place = readingPlace(card.anchor);
  annotations.act(itemId, [{ kind: 'deleteCard', id }], { when: 'now', undo: true, focus: { id, pageIndex: place.pageIndex, atMs: place.atMs } });
  const now = tab.getState();
  if (now.selected === id) now.patch({ selected: null, popover: null, popoverFocus: false });
  return true;
}
