import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANNOTATION_LIMITS, INK_SIZES, type FrameBody, type FrameBox, type FrameStroke } from '@learn/domain';
import { cardRoom, frameStrokeOf } from './penInput';

const BOX: FrameBox = { left: 100, top: 50, width: 800, height: 450 };

describe('frameStrokeOf: a pen stroke on a still frame as shares of the frame box (spec 10.3)', () => {
  it('a point is its place in the box as a share, four decimals', () => {
    expect(frameStrokeOf([100, 50, 500, 275, 700, 50, 900, 500], BOX, 2, 4)).toEqual({ color: 4, size: 2, points: [0, 0, 0.5, 0.5, 0.75, 0, 1, 1] });
    expect(frameStrokeOf([100 + 800 / 3, 50 + 450 / 7, 300, 300], BOX, 1, 1).points.slice(0, 2)).toEqual([0.3333, 0.1429]);
  });
  it('cuts a stroke to the box: a point beyond is put on the edge, so a letterbox takes none of it', () => {
    expect(frameStrokeOf([-30, 20, 500, 275, 2000, 275, 2000, 900], BOX, 2, 1).points).toEqual([0, 0, 0.5, 0.5, 1, 0.5, 1, 1]);
  });
  it('one point is the same point twice, a dot; two presses on one spot are a dot as well', () => {
    expect(frameStrokeOf([300, 162.5], BOX, 3, 1).points).toEqual([0.25, 0.25, 0.25, 0.25]);
    expect(frameStrokeOf([300, 162.5, 300, 162.5], BOX, 3, 1).points).toEqual([0.25, 0.25, 0.25, 0.25]);
  });
  it('a straight line of 400 points is two, and a corner is kept: what is within a quarter of a px of the line goes', () => {
    const line = Array.from({ length: 400 }, (_, i) => [100 + i * 2, 275 + (i % 2) * 0.1]).flat();
    expect(frameStrokeOf(line, BOX, 2, 1).points).toEqual([0, 0.5, 0.9975, 0.5002]);
    const corner = frameStrokeOf([100, 50, 500, 50.1, 900, 50, 900, 275], BOX, 2, 1);
    expect(corner.points).toEqual([0, 0, 1, 0, 1, 0.5]);
  });
  it('never writes -0', () => {
    const s = frameStrokeOf([100, 50, 100, 50], BOX, 1, 1);
    expect(s.points.every((v) => !Object.is(v, -0))).toBe(true);
  });
  it('a box of no size makes a stroke of zeros rather than a NaN', () => {
    expect(frameStrokeOf([5, 5], { left: 0, top: 0, width: 0, height: 0 }, 1, 1).points).toEqual([0, 0, 0, 0]);
  });
});

describe('cardRoom: what a card can take (the schema\'s 200 strokes and 16,000 points)', () => {
  const stroke = (n: number): FrameStroke => ({ color: 1, size: 1, points: Array.from({ length: 2 * n }, () => 0.5) });
  it('has room for a stroke on a card of fewer', () => {
    expect(cardRoom([stroke(5)], 100)).toBeNull();
  });
  it('is full of strokes at 200 whatever the points', () => {
    expect(cardRoom(Array.from({ length: ANNOTATION_LIMITS.frameStrokes }, () => stroke(2)), 2)).toBe('strokes');
    expect(cardRoom(Array.from({ length: ANNOTATION_LIMITS.frameStrokes - 1 }, () => stroke(2)), 2)).toBeNull();
  });
  it('is full of points when the stroke would take it past 16,000', () => {
    expect(cardRoom([stroke(15_000)], 1_000)).toBeNull();
    expect(cardRoom([stroke(15_000)], 1_001)).toBe('points');
  });
});

describe('attachFramePen: the pen on a still frame', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const SURFACE = { width: 1000, height: 550 };
  const CARD: FrameBody = { text: 'words', strokes: [{ color: 2, size: 1, points: [0, 0, 1, 1] }] };
  const setup = async (o: { body?: () => FrameBody | null; active?: () => boolean } = {}) => {
    const refuse = vi.fn();
    const hide = vi.fn();
    const act = vi.fn();
    let current: FrameBody | null = CARD;
    vi.doMock('../../annotations/annotationStore', () => ({ annotationsStore: { getState: () => ({ act }) } }));
    vi.resetModules();
    const { attachFramePen } = await import('./penInput');
    const listeners = new Map<string, (e: unknown) => void>();
    let size = { ...SURFACE };
    const canvases: Array<{ removed: boolean; className: string }> = [];
    const surface = {
      getBoundingClientRect: () => ({ left: 0, top: 0, ...size }),
      addEventListener: (t: string, f: (e: unknown) => void) => listeners.set(t, f),
      removeEventListener: (t: string) => listeners.delete(t),
      setPointerCapture() {},
      releasePointerCapture() {},
      appendChild() {},
    };
    const ctx = { scale() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, stroke() {} };
    vi.stubGlobal('document', { createElement: () => { const c = { removed: false, className: '', setAttribute() {}, getContext: () => ctx, remove() { c.removed = true; }, isConnected: true }; canvases.push(c); return c; } });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const stop = attachFramePen(surface as never, {
      itemId: 'v', cardId: 'c', box: () => BOX, settings: () => ({ color: 3, size: 2 }), active: o.active ?? (() => true), body: o.body ?? (() => current), hide, refuse, color: () => 'red',
    });
    const fire = (type: string, x: number, y: number) => listeners.get(type)?.({ type, clientX: x, clientY: y, pointerId: 1, timeStamp: 0 });
    return { act, hide, refuse, fire, stop, listeners, canvases, resize: (w: number, h: number) => (size = { width: w, height: h }), setBody: (b: FrameBody | null) => (current = b) };
  };

  it('a short stroke is one update of the card: its words, its strokes and the new one, one step that goes back to the strokes it had', async () => {
    const { act, fire, canvases, stop } = await setup();
    fire('pointerdown', 100, 50);
    fire('pointermove', 500, 275);
    fire('pointerup', 900, 500);
    expect(act).toHaveBeenCalledTimes(1);
    const [itemId, ops, opts] = act.mock.calls[0]!;
    expect(itemId).toBe('v');
    expect(ops).toEqual([{ kind: 'update', id: 'c', body: { text: 'words', strokes: [...CARD.strokes, { color: 3, size: 2, points: [0, 0, 0.5, 0.5] }] } }]);
    expect(opts).toEqual({ when: 'now', undo: true, inverse: [{ kind: 'update', id: 'c', body: CARD }] });
    expect(canvases[0]!.removed).toBe(true);
    stop();
  });
  it('the colour and size are the ones at the press', async () => {
    const { act, fire, stop } = await setup();
    fire('pointerdown', 300, 162.5);
    fire('pointerup', 300, 162.5);
    expect(act.mock.calls[0]![1][0].body.strokes[1]).toEqual({ color: 3, size: 2, points: [0.25, 0.25, 0.25, 0.25] });
    stop();
  });
  it('a press outside the frame box does nothing (the letterbox is not a drawing surface), and so does a press the tool does not want', async () => {
    const out = await setup();
    out.fire('pointerdown', 50, 20);
    out.fire('pointerup', 50, 20);
    expect(out.act).not.toHaveBeenCalled();
    expect(out.canvases).toHaveLength(0);
    out.stop();
    const off = await setup({ active: () => false });
    off.fire('pointerdown', 300, 200);
    off.fire('pointerup', 300, 200);
    expect(off.act).not.toHaveBeenCalled();
    off.stop();
  });
  it('a stroke that runs out of the box is cut to its edge', async () => {
    const { act, fire, stop } = await setup();
    fire('pointerdown', 500, 275);
    fire('pointermove', 2000, 275);
    fire('pointerup', 2000, 275);
    expect(act.mock.calls[0]![1][0].body.strokes[1].points).toEqual([0.5, 0.5, 1, 0.5]);
    stop();
  });
  it('a long stroke is saved every 500 ms as an update that is no step, and its lift is the one step that goes back to the card before the stroke', async () => {
    vi.useFakeTimers();
    const { act, hide, fire, stop } = await setup();
    fire('pointerdown', 100, 50);
    fire('pointermove', 300, 100);
    expect(act).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(act).toHaveBeenCalledTimes(1);
    expect(act.mock.calls[0]![2]).toEqual({ when: 'now', undo: false });
    expect(act.mock.calls[0]![1][0].body.strokes).toHaveLength(2);
    expect(hide).toHaveBeenLastCalledWith(1);
    vi.advanceTimersByTime(500);
    expect(act).toHaveBeenCalledTimes(1);
    fire('pointermove', 500, 275);
    vi.advanceTimersByTime(500);
    expect(act).toHaveBeenCalledTimes(2);
    fire('pointermove', 900, 500);
    fire('pointerup', 900, 500);
    expect(act).toHaveBeenCalledTimes(3);
    const [, ops, opts] = act.mock.calls[2]!;
    expect(ops[0].body.strokes).toHaveLength(2);
    expect(ops[0].body.strokes[1].points).toEqual([0, 0, 0.25, 0.1111, 0.5, 0.5, 1, 1]);
    expect(opts).toEqual({ when: 'now', undo: true, inverse: [{ kind: 'update', id: 'c', body: CARD }] });
    expect(hide).toHaveBeenLastCalledWith(null);
    stop();
  });
  it('the words typed meanwhile stay: a save writes the card\'s text of that moment', async () => {
    vi.useFakeTimers();
    const { act, fire, setBody, stop } = await setup();
    fire('pointerdown', 100, 50);
    fire('pointermove', 300, 100);
    setBody({ ...CARD, text: 'more words' });
    fire('pointerup', 300, 100);
    expect(act.mock.calls[0]![1][0].body.text).toBe('more words');
    stop();
  });
  it('a card that is gone saves nothing', async () => {
    const { act, fire, setBody, stop } = await setup();
    fire('pointerdown', 100, 50);
    setBody(null);
    fire('pointerup', 100, 50);
    expect(act).not.toHaveBeenCalled();
    stop();
  });
  it('a card with no room for a stroke refuses it once however long it is held: no save, one word said', async () => {
    vi.useFakeTimers();
    const full: FrameBody = { text: '', strokes: Array.from({ length: ANNOTATION_LIMITS.frameStrokes }, () => ({ color: 1 as const, size: 1 as const, points: [0, 0, 1, 1] })) };
    const { act, refuse, fire, stop } = await setup({ body: () => full });
    fire('pointerdown', 100, 50);
    fire('pointermove', 300, 100);
    vi.advanceTimersByTime(1_600);
    fire('pointerup', 300, 100);
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(refuse).toHaveBeenCalledWith('strokes');
    expect(act).not.toHaveBeenCalled();
    stop();
  });
  it('a refused stroke stops drawing on the live canvas at once: its canvas goes and later points are not painted', async () => {
    vi.useFakeTimers();
    const full: FrameBody = { text: '', strokes: Array.from({ length: ANNOTATION_LIMITS.frameStrokes }, () => ({ color: 1 as const, size: 1 as const, points: [0, 0, 1, 1] })) };
    const { refuse, fire, canvases, stop } = await setup({ body: () => full });
    fire('pointerdown', 100, 50);
    fire('pointermove', 300, 100);
    vi.advanceTimersByTime(600);
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(canvases[0]!.removed).toBe(true);
    stop();
  });
  it('the room is counted in the points the card will keep (simplified), not the raw points of the hand', async () => {
    // 15,990 points on the card; a straight drag of 400 raw points keeps two: it fits, though 400 raw points would not.
    const near: FrameBody = { text: '', strokes: Array.from({ length: 79 }, () => ({ color: 1 as const, size: 1 as const, points: Array.from({ length: 400 }, () => 0.5) })).concat([{ color: 1 as const, size: 1 as const, points: Array.from({ length: 380 }, () => 0.5) }]) };
    const { act, refuse, fire, stop } = await setup({ body: () => near });
    fire('pointerdown', 100, 275);
    for (let i = 1; i <= 400; i++) fire('pointermove', 100 + i, 275);
    fire('pointerup', 500, 275);
    expect(refuse).not.toHaveBeenCalled();
    expect(act).toHaveBeenCalledTimes(1);
    expect(act.mock.calls[0]![1][0].body.strokes[80].points).toEqual([0, 0.5, 0.5, 0.5]);
    stop();
  });
  it('the window resized under the pen ends the stroke at the size it was drawn on, and the box it saves in is the one at the press', async () => {
    const { act, fire, resize, stop } = await setup();
    fire('pointerdown', 100, 50);
    fire('pointermove', 500, 275);
    resize(500, 275);
    fire('pointermove', 400, 200);
    expect(act).toHaveBeenCalledTimes(1);
    expect(act.mock.calls[0]![1][0].body.strokes[1].points).toEqual([0, 0, 0.5, 0.5]);
    fire('pointerup', 400, 200);
    expect(act).toHaveBeenCalledTimes(1);
    stop();
  });
  it('taking the pen off ends a stroke in hand like a lift, and the listeners are gone', async () => {
    const { act, fire, stop, listeners } = await setup();
    fire('pointerdown', 100, 50);
    fire('pointermove', 300, 100);
    stop();
    expect(act).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });
  it('the width the stroke is drawn at is the size\'s share of the box\'s height', () => {
    expect(INK_SIZES.frameShare[1]! * BOX.height).toBeCloseTo(2.7, 6);
  });
});
