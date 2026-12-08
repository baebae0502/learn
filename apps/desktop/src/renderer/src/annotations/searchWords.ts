import { searchTextOf, type AnnotationBodies, type AnnotationOp, type AnnotationType } from '@learn/domain';

/** A record as far as the search is concerned: its type and body (the store's records and its stash fit). */
export type SearchRecord = { type: AnnotationType; body: unknown } | undefined;

const textOf = (r: NonNullable<SearchRecord>): string | null => searchTextOf(r.type, r.body as AnnotationBodies[AnnotationType]);

/**
 * Whether a save can change what the body search finds (spec 11.1: the words of a note, a comment, a memo or a card): a text made, changed, emptied,
 * deleted or restored. A pen stroke, a colour and a comment that stays empty cannot. A record that is not known counts, to be safe.
 */
export function touchesSearchText(ops: readonly AnnotationOp[], recordOf: (id: string) => SearchRecord): boolean {
  return ops.some((op) => {
    if (op.op === 'create') return searchTextOf(op.annotation.type, op.annotation.body as AnnotationBodies[AnnotationType]) !== null;
    if (op.op === 'update') {
      if (op.body === undefined) return false;
      // The store has applied the edit by the time the save is sent, so the record may already hold the emptied body: whether the old text was empty
      // cannot be told. Any body change of a type that carries text counts (a stroke's points have no text).
      const r = recordOf(op.id);
      return r === undefined || r.type !== 'ink';
    }
    if (op.op === 'delete' || op.op === 'restore') {
      const r = recordOf(op.id);
      return r === undefined || textOf(r) !== null;
    }
    return true;
  });
}

export interface SearchWordsDeps {
  /** Marks the body search's answers stale. */
  invalidate(): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
  ms: number;
}

/**
 * The window's answers of the body search follow a note's words: a save of this window that touches text, or a notice of another window's save, marks
 * them stale once, `ms` after the last one (main pushes nothing to the window that saved, and the cache is never stale by itself).
 */
export function createSearchWords(deps: SearchWordsDeps): { saved(ops: readonly AnnotationOp[], recordOf: (id: string) => SearchRecord): void; changedElsewhere(): void } {
  let timer: unknown = null;
  const mark = (): void => {
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(() => {
      timer = null;
      deps.invalidate();
    }, deps.ms);
  };
  return {
    saved: (ops, recordOf) => {
      if (touchesSearchText(ops, recordOf)) mark();
    },
    changedElsewhere: mark,
  };
}
