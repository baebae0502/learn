import { ANNOTATION_LIMITS, type AnnotationRecord } from '@learn/domain';
import type { PendingOp } from './saveQueue';

/** One user action: what it did and what takes it back, and where the reader looks when it is undone or redone (spec 7.5). */
export interface UndoStep {
  forward: PendingOp[];
  inverse: PendingOp[];
  /** `ids`: every annotation of a step that touches more than one (an eraser drag), so an undo rings them all. */
  focus: { id: string; pageIndex: number | null; atMs: number | null; ids?: string[] };
  /** A step that arrives with the top step's key is part of it (text typed in one popover, until it closes). */
  key?: string;
}
export interface UndoStacks { undo: UndoStep[]; redo: UndoStep[] }
export const EMPTY_STACKS: UndoStacks = { undo: [], redo: [] };

/** Puts a step on the undo stack (the oldest beyond `depth` falls off) and empties redo. A step with the top's key joins the top. */
export function pushStep(s: UndoStacks, step: UndoStep, depth: number = ANNOTATION_LIMITS.undoDepth): UndoStacks {
  const top = s.undo[s.undo.length - 1];
  if (top && step.key !== undefined && top.key === step.key) {
    // Undo runs the inverses newest first, so the text ends as it was before the first edit; redo runs the forwards oldest first.
    const joined: UndoStep = { forward: [...top.forward, ...step.forward], inverse: [...step.inverse, ...top.inverse], focus: step.focus, key: step.key };
    return { undo: [...s.undo.slice(0, -1), joined], redo: [] };
  }
  const undo = [...s.undo, step];
  return { undo: undo.length > depth ? undo.slice(undo.length - depth) : undo, redo: [] };
}

/** Takes the newest step off undo and puts it on redo; null when there is none. */
export function popUndo(s: UndoStacks): { stacks: UndoStacks; step: UndoStep } | null {
  const step = s.undo[s.undo.length - 1];
  if (!step) return null;
  return { step, stacks: { undo: s.undo.slice(0, -1), redo: [...s.redo, step] } };
}

/** Takes the newest step off redo and puts it back on undo; null when there is none. */
export function popRedo(s: UndoStacks): { stacks: UndoStacks; step: UndoStep } | null {
  const step = s.redo[s.redo.length - 1];
  if (!step) return null;
  return { step, stacks: { undo: [...s.undo, step], redo: s.redo.slice(0, -1) } };
}

/** What takes `op` back: a create is undone by a delete, a delete by a restore and back, an update by an update to what its fields were in `before`. */
export function inverseOf(op: PendingOp, before: AnnotationRecord | undefined): PendingOp {
  switch (op.kind) {
    case 'create': return { kind: 'delete', id: op.record.id };
    case 'delete': return { kind: 'restore', id: op.id };
    case 'restore': return { kind: 'delete', id: op.id };
    case 'update':
      return { kind: 'update', id: op.id, ...(op.color !== undefined && before ? { color: before.color } : {}), ...(op.body !== undefined && before ? { body: before.body } : {}) };
  }
}
