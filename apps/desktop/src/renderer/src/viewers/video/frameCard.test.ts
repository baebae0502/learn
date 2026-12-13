import { describe, expect, it, vi } from 'vitest';
import type { AnnotationColor } from '@learn/domain';
import { FRAME_NOTE_MS, makeFrameCard, type FrameCardDeps } from './frameCard';
import { createVideoStore } from './videoStore';
import { createAnnotateTab } from '../../annotations/annotateTab';

const CAPTURED = { atMs: 18_234, decodedWidth: 2560, decodedHeight: 1080, image: { width: 1280, height: 540, data: 'AAAA' }, url: 'blob:x', clock: '00:18' };

const setup = (o: { capture?: () => Promise<typeof CAPTURED>; revisionId?: string | null; hasHandle?: boolean; color?: AnnotationColor; room?: boolean } = {}) => {
  const video = createVideoStore();
  const annotate = createAnnotateTab();
  const order: string[] = [];
  const pause = vi.fn(() => void order.push('pause'));
  const captureFrame = vi.fn(() => (order.push('capture'), (o.capture ?? (() => Promise.resolve(CAPTURED)))()));
  video.getState().patch({ revisionId: o.revisionId === undefined ? 'rev-1' : o.revisionId, ...(o.hasHandle === false ? {} : { handle: { pause, captureFrame } as never }) });
  const act = vi.fn(() => void order.push('act'));
  const unfold = vi.fn(() => void order.push('unfold'));
  const nav = vi.fn(() => void order.push('nav'));
  const revoke = vi.fn();
  const seed = vi.fn();
  const room = vi.fn(() => o.room ?? true);
  const timers: Array<() => void> = [];
  const deps: FrameCardDeps = {
    scope: { id: 'item-1', video, annotate }, act, seedImage: seed, color: () => o.color ?? 3, newId: () => 'card-1', now: () => '2026-12-08T00:00:00.000Z', unfold, showNav: nav, revoke, room,
    setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => undefined,
  };
  return { seed, deps, video, annotate, order, pause, captureFrame, act, unfold, nav, revoke, timers, room };
};

describe('makeFrameCard: the frame under the playhead kept as a card (spec 10.2)', () => {
  it('an item with no room for one more annotation makes no card: nothing is paused or captured, and the limit is said (room)', async () => {
    const t = setup({ room: false });
    expect(await makeFrameCard(t.deps)).toBeNull();
    expect(t.room).toHaveBeenCalledTimes(1);
    expect(t.order).toEqual([]);
    expect(t.act).not.toHaveBeenCalled();
    expect(t.annotate.getState().frameDrawing).toBeNull();
  });

  it('pauses, captures, makes the card with its picture in one write, opens the memo pane on it and enters the drawing', async () => {
    const t = setup();
    expect(await makeFrameCard(t.deps)).toBe('card-1');
    expect(t.order).toEqual(['pause', 'capture', 'act', 'unfold', 'nav']);
    expect(t.act).toHaveBeenCalledTimes(1);
    const [itemId, ops, opts] = t.act.mock.calls[0] as unknown as [string, Array<{ kind: string; record: Record<string, unknown>; image: unknown }>, unknown];
    expect(itemId).toBe('item-1');
    expect(opts).toEqual({ when: 'now', undo: true });
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'create', image: CAPTURED.image });
    expect(ops[0]!.record).toMatchObject({
      id: 'card-1', itemId: 'item-1', type: 'frame', color: 3, version: 0, image: { width: 1280, height: 540 },
      anchor: { kind: 'video', revisionId: 'rev-1', startMs: 18_234, endMs: 18_234, frame: { atMs: 18_234, width: 2560, height: 1080 } },
      body: { text: '', strokes: [] },
    });
    // The card is drawn on, not selected: the bar's colour is the next stroke's and never a recolour of the card (spec 3.1, 10.3).
    expect(t.annotate.getState()).toMatchObject({ selected: null, frameDrawing: 'card-1', tool: 'pen', popover: null });
    expect(t.seed).toHaveBeenCalledWith('card-1', CAPTURED.image);
  });
  it('the anchor carries the decoded size of the video (the cut picture is smaller), and the colour is the one in force', async () => {
    const t = setup({ color: 6 });
    await makeFrameCard(t.deps);
    const rec = (t.act.mock.calls[0] as unknown as [string, Array<{ record: { anchor: { frame: unknown }; color: number } }>])[1][0]!.record;
    expect(rec.anchor.frame).toEqual({ atMs: 18_234, width: 2560, height: 1080 });
    expect(rec.color).toBe(6);
  });
  it('marks the moment the frame came back (learn:frame:captured), after the capture and before the card is written; a failed capture marks nothing', async () => {
    performance.clearMarks('learn:frame:captured');
    const marked: string[] = [];
    const t = setup({ capture: () => Promise.reject(new Error('tainted')) });
    await makeFrameCard(t.deps);
    expect(performance.getEntriesByName('learn:frame:captured')).toHaveLength(0);
    const ok = setup();
    ok.act.mockImplementation(() => void marked.push(`act after ${performance.getEntriesByName('learn:frame:captured').length} mark`));
    ok.captureFrame.mockImplementation(() => (marked.push(`capture after ${performance.getEntriesByName('learn:frame:captured').length} mark`), Promise.resolve(CAPTURED)));
    await makeFrameCard(ok.deps);
    expect(marked).toEqual(['capture after 0 mark', 'act after 1 mark']);
    // The newest only: a second card leaves one mark.
    ok.annotate.getState().patch({ frameDrawing: null });
    await makeFrameCard(ok.deps);
    expect(performance.getEntriesByName('learn:frame:captured')).toHaveLength(1);
  });
  it('lets go of the capture\'s address (the card reads its picture from the library)', async () => {
    const t = setup();
    await makeFrameCard(t.deps);
    expect(t.revoke).toHaveBeenCalledWith('blob:x');
  });
  it('a capture that fails makes nothing, enters no drawing, and says one line for three seconds', async () => {
    const t = setup({ capture: () => Promise.reject(new Error('tainted')) });
    expect(await makeFrameCard(t.deps)).toBeNull();
    expect(t.act).not.toHaveBeenCalled();
    expect(t.unfold).not.toHaveBeenCalled();
    expect(t.annotate.getState().frameDrawing).toBeNull();
    expect(t.video.getState().frameNote).toBe('이 화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요.');
    expect(FRAME_NOTE_MS).toBe(3_000);
    t.timers[0]!();
    expect(t.video.getState().frameNote).toBeNull();
  });
  it('the failure line of one item is its own: a failure on another item does not restart this one\'s three seconds', async () => {
    const a = setup({ capture: () => Promise.reject(new Error('x')) });
    const b = setup({ capture: () => Promise.reject(new Error('x')) });
    b.deps.scope.id = 'item-2';
    const cleared: unknown[] = [];
    a.deps.clearTimer = (h) => cleared.push(h);
    b.deps.clearTimer = (h) => cleared.push(h);
    await makeFrameCard(a.deps);
    await makeFrameCard(b.deps);
    expect(cleared).toEqual([]);
    a.timers[0]!();
    expect(a.video.getState().frameNote).toBeNull();
    expect(b.video.getState().frameNote).not.toBeNull();
  });
  it('a second press while the capture is on its way makes no second card', async () => {
    let release: (v: typeof CAPTURED) => void = () => undefined;
    const t = setup({ capture: () => new Promise((resolve) => (release = resolve)) });
    const first = makeFrameCard(t.deps);
    expect(await makeFrameCard(t.deps)).toBeNull();
    release(CAPTURED);
    expect(await first).toBe('card-1');
    expect(t.act).toHaveBeenCalledTimes(1);
    // And once it is done a press works again (the drawing is over).
    t.annotate.getState().patch({ frameDrawing: null });
    const again = makeFrameCard(t.deps);
    release(CAPTURED);
    expect(await again).toBe('card-1');
  });
  it('makes nothing without a handle or before the revision is known (a card would be anchored to nothing)', async () => {
    const noHandle = setup({ hasHandle: false });
    expect(await makeFrameCard(noHandle.deps)).toBeNull();
    const noRevision = setup({ revisionId: null });
    expect(await makeFrameCard(noRevision.deps)).toBeNull();
    expect(noRevision.pause).not.toHaveBeenCalled();
    expect(noRevision.act).not.toHaveBeenCalled();
  });
  it('makes nothing while a card is already being drawn on', async () => {
    const t = setup();
    t.annotate.getState().patch({ frameDrawing: 'other' });
    expect(await makeFrameCard(t.deps)).toBeNull();
    expect(t.pause).not.toHaveBeenCalled();
  });
  it('a reader that was closed (no handle any more) while the capture ran keeps the card out and the address let go', async () => {
    let release: (v: typeof CAPTURED) => void = () => undefined;
    const t = setup({ capture: () => new Promise((resolve) => (release = resolve)) });
    const made = makeFrameCard(t.deps);
    t.video.getState().patch({ handle: null });
    release(CAPTURED);
    expect(await made).toBeNull();
    expect(t.act).not.toHaveBeenCalled();
    expect(t.revoke).toHaveBeenCalledWith('blob:x');
  });
});
