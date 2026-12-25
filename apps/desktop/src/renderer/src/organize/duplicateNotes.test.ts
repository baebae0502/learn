import { describe, expect, it } from 'vitest';
import type { AnnotationOp, OrganizeSnapshot } from '@learn/domain';
import { changesDuplicateNotes } from './duplicateNotes';

const snapshot = (duplicates: string[][]): OrganizeSnapshot => ({ collections: [], tags: [], members: {}, tagged: {}, duplicates, trashCount: 0 });
const create: AnnotationOp = { op: 'create', annotation: { id: 'n1', type: 'note', color: 1, anchor: { kind: 'pdf', revisionId: 'r', precision: 'region', pageIndex: 0, quads: [[0, 0, 0, 0, 0, 0, 0, 0]], coordinateSpace: 'pdf-user-space' }, body: { text: '노트' } } };
const update: AnnotationOp = { op: 'update', id: 'n1', expectedVersion: 1, body: { text: '고친 노트' } };
const gone = (op: 'delete' | 'restore' | 'deleteCard' | 'restoreCard'): AnnotationOp => ({ op, id: 'n1', expectedVersion: 1 });

describe('a save that may change which copies of 중복 항목 hold notes (M9a final review M5)', () => {
  const groups = snapshot([['p1', 'p2'], ['q1', 'q2', 'q3']]);
  it('is a mark or a card made, deleted or brought back on a copy in a group', () => {
    expect(changesDuplicateNotes(groups, 'p2', [create])).toBe(true);
    expect(changesDuplicateNotes(groups, 'q3', [gone('delete')])).toBe(true);
    expect(changesDuplicateNotes(groups, 'q1', [gone('restore')])).toBe(true);
    expect(changesDuplicateNotes(groups, 'p1', [gone('deleteCard')])).toBe(true);
    expect(changesDuplicateNotes(groups, 'p1', [gone('restoreCard')])).toBe(true);
    expect(changesDuplicateNotes(groups, 'p1', [update, create]), 'an edit with a new mark in the same save').toBe(true);
  });
  it('is not an edit alone: a copy with notes stays one', () => {
    expect(changesDuplicateNotes(groups, 'p1', [update, update])).toBe(false);
  });
  it('is not a save of an item that is no copy, nor one before the snapshot was read', () => {
    expect(changesDuplicateNotes(groups, 'x', [create])).toBe(false);
    expect(changesDuplicateNotes(snapshot([]), 'p1', [create])).toBe(false);
    expect(changesDuplicateNotes(undefined, 'p1', [create])).toBe(false);
  });
});
