import type { AnnotationBodies, AnnotationColor, AnnotationOp, AnnotationRecord, AnnotationType, ImageInput } from '@learn/domain';

/** A change not yet written (spec 7.2): one per user-visible effect on one annotation. */
export type PendingOp =
  | { kind: 'create'; record: AnnotationRecord; image?: ImageInput }
  | { kind: 'update'; id: string; color?: AnnotationColor; body?: AnnotationBodies[AnnotationType] }
  | { kind: 'delete' | 'restore'; id: string };

export const opId = (op: PendingOp): string => (op.kind === 'create' ? op.record.id : op.id);

/** The later update's fields over the earlier one's (an update names only what it changes). */
function overlay(a: { color?: AnnotationColor; body?: AnnotationBodies[AnnotationType] }, b: { color?: AnnotationColor; body?: AnnotationBodies[AnnotationType] }) {
  const color = b.color ?? a.color;
  const body = b.body ?? a.body;
  return { ...(color !== undefined ? { color } : {}), ...(body !== undefined ? { body } : {}) };
}

/**
 * Adds `next` to the unsent changes, folding it into the last change of the same annotation (spec 7.2): a create then an update is one create
 * with the last content, two updates are one, an unsent create then a delete (or a delete then a restore) leave nothing to send. Every
 * other pair stays as two, in order. Pure.
 */
export function mergePending(pending: readonly PendingOp[], next: PendingOp): PendingOp[] {
  const id = opId(next);
  let at = -1;
  for (let i = pending.length - 1; i >= 0; i--) if (opId(pending[i]!) === id) { at = i; break; }
  if (at < 0) return [...pending, next];
  const prev = pending[at]!;
  const without = (): PendingOp[] => pending.filter((_, i) => i !== at);
  const replace = (op: PendingOp): PendingOp[] => pending.map((p, i) => (i === at ? op : p));
  if (prev.kind === 'create' && next.kind === 'update') {
    const record = { ...prev.record, ...(next.color !== undefined ? { color: next.color } : {}), ...(next.body !== undefined ? { body: next.body } : {}) } as AnnotationRecord;
    return replace({ ...prev, record });
  }
  if (prev.kind === 'update' && next.kind === 'update') return replace({ kind: 'update', id, ...overlay(prev, next) });
  if (prev.kind === 'create' && next.kind === 'delete') return without();
  if ((prev.kind === 'delete' && next.kind === 'restore') || (prev.kind === 'restore' && next.kind === 'delete')) return without();
  return [...pending, next];
}

/**
 * The calls' operations, in order. A create has no version; every other op names the version the row has when it is sent, which is the
 * last result's. A row written twice in one batch is one version higher the second time (each write adds one).
 */
export function toWireOps(pending: readonly PendingOp[], versionOf: (id: string) => number): AnnotationOp[] {
  const made = new Map<string, number>();
  const expect = (id: string): number => {
    const v = made.get(id) ?? versionOf(id);
    made.set(id, v + 1);
    return v;
  };
  return pending.map((op): AnnotationOp => {
    if (op.kind === 'create') {
      made.set(op.record.id, 1);
      const r = op.record;
      return { op: 'create', annotation: { id: r.id, type: r.type, color: r.color, anchor: r.anchor, body: r.body, ...(op.image ? { image: op.image } : {}) } };
    }
    if (op.kind === 'update') {
      return { op: 'update', id: op.id, expectedVersion: expect(op.id), ...(op.color !== undefined ? { color: op.color } : {}), ...(op.body !== undefined ? { body: op.body } : {}) };
    }
    return { op: op.kind, id: op.id, expectedVersion: expect(op.id) };
  });
}
