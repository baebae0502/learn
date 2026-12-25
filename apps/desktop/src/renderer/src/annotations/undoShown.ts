import type { UndoStep } from './undo';

/** What ⌘Z and ⇧⌘Z need of the window: the shown item and whether it is in the trash, the store's step, and what the reader does with the place it left. */
export interface UndoShownDeps {
  itemId: string | null;
  /** The item is in the trash: it takes no annotation step (the check `pdfAnnotatable` makes). */
  trashed: boolean;
  step(action: 'undo' | 'redo', itemId: string): UndoStep['focus'] | null;
  follow(focus: UndoStep['focus']): void;
  /** Every annotation the step touched (one for most). */
  flash(ids: readonly string[]): void;
}

/** The shown item undoes (or redoes) its newest annotation step; the reader goes to its place and rings it (spec 7.5). Nothing for a trashed item, none shown, or no step left. */
export function runAnnotationUndo(action: 'undo' | 'redo', d: UndoShownDeps): void {
  if (d.itemId === null || d.trashed) return;
  const focus = d.step(action, d.itemId);
  if (!focus) return;
  d.follow(focus);
  d.flash(focus.ids ?? [focus.id]);
}
