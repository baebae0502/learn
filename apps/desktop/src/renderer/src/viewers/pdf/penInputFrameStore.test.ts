import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnotationRecord, AnnotationsApplied, AnnotationsApplyInput, FrameBody, FrameStroke } from '@learn/domain';
import { createAnnotationsStore, type AnnotationsDeps } from '../../annotations/annotationStore';
import { ITEM, uid } from '../../annotations/testkit';
import { eraseFrameCard } from './eraser';

/** The writes of the pen and the eraser on a card, run through the real store: what its undo and redo do with them (spec 10.3, 7.5). */
const card = (id: string): AnnotationRecord => ({
  id, itemId: ITEM, type: 'frame', color: 1, anchorId: '', version: 0, createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z', originMessageId: null, image: { width: 1280, height: 720 },
  anchor: { kind: 'video', revisionId: 'r', startMs: 9_000, endMs: 9_000, frame: { atMs: 9_000, width: 1920, height: 1080 } },
  body: { text: '', strokes: [] },
}) as AnnotationRecord;
const stroke = (n: number): FrameStroke => ({ color: 2, size: 2, points: [0, n / 10, 1, n / 10] });

function setup() {
  const applied: AnnotationsApplyInput[] = [];
  let ids = 5;
  const deps: AnnotationsDeps = {
    list: vi.fn(async () => ({ annotations: [], cards: [] })),
    apply: vi.fn(async (input: AnnotationsApplyInput): Promise<AnnotationsApplied> => {
      applied.push(structuredClone(input));
      return { versions: input.ops.map((op) => ({ id: op.op === 'create' ? op.annotation.id : op.id, version: 1 })) };
    }),
    newId: () => uid((ids += 1)), nowIso: () => '2026-12-08T00:00:00.000Z', nowMs: () => 1, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>), notice: () => undefined,
  };
  const store = createAnnotationsStore(deps);
  const body = (id: string) => store.getState().items[ITEM]!.records.get(id)!.body as FrameBody;
  return { store, applied, body };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('a card on the real store', () => {
  it('is made with its picture in one create, one undo step that deletes it, and redo brings it back', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    const c = card('card-a');
    t.store.getState().act(ITEM, [{ kind: 'create', record: c, image: { width: 1280, height: 720, data: 'AAAA' } }], { when: 'now', undo: true });
    await vi.advanceTimersByTimeAsync(10);
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]!.ops).toEqual([{ op: 'create', annotation: expect.objectContaining({ id: 'card-a', type: 'frame', image: { width: 1280, height: 720, data: 'AAAA' }, body: { text: '', strokes: [] } }) }]);
    t.store.getState().undo(ITEM);
    expect(t.store.getState().items[ITEM]!.records.has('card-a')).toBe(false);
    t.store.getState().redo(ITEM);
    expect(t.store.getState().items[ITEM]!.records.has('card-a')).toBe(true);
  });

  it('a long stroke (updates that are no step, then the lift with its own inverse) is one undo step that goes back to the card before the stroke, and redo returns the whole stroke', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'create', record: card('c') }], { when: 'now', undo: true });
    const first = stroke(1);
    t.store.getState().act(ITEM, [{ kind: 'update', id: 'c', body: { text: '', strokes: [first] } }], { when: 'now', undo: true });
    const base = t.body('c');
    expect(base.strokes).toEqual([first]);
    // The second stroke: saved twice on the way, then the lift.
    const partial: FrameStroke = { color: 3, size: 1, points: [0.1, 0.5, 0.2, 0.5] };
    const whole: FrameStroke = { color: 3, size: 1, points: [0.1, 0.5, 0.2, 0.5, 0.9, 0.9] };
    t.store.getState().act(ITEM, [{ kind: 'update', id: 'c', body: { text: '', strokes: [first, partial] } }], { when: 'now', undo: false });
    t.store.getState().act(ITEM, [{ kind: 'update', id: 'c', body: { text: '', strokes: [first, whole] } }], { when: 'now', undo: true, inverse: [{ kind: 'update', id: 'c', body: base }] });
    expect(t.store.getState().items[ITEM]!.stacks.undo).toHaveLength(3);
    t.store.getState().undo(ITEM);
    expect(t.body('c')).toEqual({ text: '', strokes: [first] });
    t.store.getState().redo(ITEM);
    expect(t.body('c')).toEqual({ text: '', strokes: [first, whole] });
    // And the step below it is the first stroke's own.
    t.store.getState().undo(ITEM);
    t.store.getState().undo(ITEM);
    expect(t.body('c')).toEqual({ text: '', strokes: [] });
  });

  it('the eraser\'s lift is one step: undo brings the strokes back in their places, redo takes them again', async () => {
    const t = setup();
    await t.store.getState().load(ITEM);
    t.store.getState().act(ITEM, [{ kind: 'create', record: card('c') }], { when: 'now', undo: true });
    const strokes = [stroke(1), stroke(2), stroke(3)];
    t.store.getState().act(ITEM, [{ kind: 'update', id: 'c', body: { text: 'words', strokes } }], { when: 'now', undo: true });
    const record = t.store.getState().items[ITEM]!.records.get('c') as Extract<AnnotationRecord, { type: 'frame' }>;
    eraseFrameCard((...a) => t.store.getState().act(...a), record, [0, 2]);
    expect(t.body('c')).toEqual({ text: 'words', strokes: [strokes[1]] });
    t.store.getState().undo(ITEM);
    expect(t.body('c')).toEqual({ text: 'words', strokes });
    t.store.getState().redo(ITEM);
    expect(t.body('c')).toEqual({ text: 'words', strokes: [strokes[1]] });
  });
});
