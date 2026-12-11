import type { AnnotationOp, OrganizeSnapshot } from '@learn/domain';

/**
 * A save main stored may have changed which copies of 중복 항목 hold notes (OrganizeSnapshot.duplicateNotes, M9a final review M5): the item is a copy
 * in a duplicate group, and the save made, deleted or brought back a mark or a card (an edit leaves a copy with notes one). A note saved changes no
 * row, so main sends no library notice: the window that saved reads the snapshot again then. Not as 중복 항목 is entered — a view switch reads
 * nothing from main (M5 spec 12), and that read made two of the whole snapshot in organize-perf's ring of switches (CI 48694231272).
 */
export function changesDuplicateNotes(snapshot: OrganizeSnapshot | undefined, itemId: string, ops: readonly AnnotationOp[]): boolean {
  if (snapshot === undefined || !ops.some((o) => o.op !== 'update')) return false;
  return snapshot.duplicates.some((group) => group.includes(itemId));
}
