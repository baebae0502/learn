import type { AnnotationColor } from '@learn/domain';
import { annotationsStore } from './annotationStore';
import type { AnnotateTabStore } from './annotateTab';
import { setDrawColor } from './drawSettings';
import type { PendingOp } from './saveQueue';

/** The change a colour row makes to the selected annotation: one update (one undo step), or nothing when it already has that colour or is gone. */
export function colorChange(selected: string | null, current: { color: AnnotationColor } | undefined, color: AnnotationColor, recolor = true): PendingOp[] {
  if (!recolor || selected === null || current === undefined || current.color === color) return [];
  return [{ kind: 'update', id: selected, color }];
}

/** A colour row of the colour menu or of 필기 ▾ (spec 5.2): the setting for the next annotation, and the colour of the one selected. */
/** `recolor: false` (the drawing bar's menu) sets the next stroke's colour only. */
export function chooseColor(itemId: string, tab: AnnotateTabStore, color: AnnotationColor, recolor = true): void {
  setDrawColor(color);
  const selected = tab.getState().selected;
  const ops = colorChange(selected, selected === null ? undefined : annotationsStore.getState().items[itemId]?.records.get(selected), color, recolor);
  if (ops.length > 0) annotationsStore.getState().act(itemId, ops, { when: 'now', undo: true });
}
