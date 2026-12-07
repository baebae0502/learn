import type { AnnotationColor } from '@learn/domain';
import type { AnnotateTabStore } from './annotateTab';
import type { AnnotationsState } from './annotationStore';
import { colorChange } from './chooseColor';

type Store = Pick<AnnotationsState, 'items' | 'act'>;

/** ⌫, Delete and 필기 삭제 (spec 6.6): the selected annotation is deleted in one undo step — no sheet, no toast — and the selection and its popover let go. */
export function deleteSelected(itemId: string, tab: AnnotateTabStore, annotations: Store): boolean {
  const id = tab.getState().selected;
  if (id === null || !annotations.items[itemId]?.records.has(id)) return false;
  annotations.act(itemId, [{ kind: 'delete', id }], { when: 'now', undo: true });
  tab.getState().patch({ selected: null, popover: null });
  return true;
}

/** 색 ▸ of the annotation menu: the selected annotation takes the colour in one undo step and stays selected; the colour of the next one is not changed. */
export function recolorSelected(itemId: string, tab: AnnotateTabStore, annotations: Store, color: AnnotationColor): boolean {
  const selected = tab.getState().selected;
  const ops = colorChange(selected, selected === null ? undefined : annotations.items[itemId]?.records.get(selected), color);
  if (ops.length === 0) return false;
  annotations.act(itemId, ops, { when: 'now', undo: true });
  return true;
}
