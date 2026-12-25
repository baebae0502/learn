import { describe, expect, it, vi } from 'vitest';
import type { AnnotationRecord, FrameBox, FrameStroke } from '@learn/domain';
import { createFrameEraserSession, eraseFrameCard, eraseFrameHits, frameStrokesWithout } from './eraser';

const BOX: FrameBox = { left: 100, top: 50, width: 800, height: 450 };
const stroke = (points: number[], size: 1 | 2 | 3 = 1): FrameStroke => ({ color: 2, size, points });
/** A horizontal line across the middle of the box (y = 275 px) and a vertical one down its middle (x = 500 px). */
const across = stroke([0, 0.5, 1, 0.5]);
const down = stroke([0.5, 0, 0.5, 1]);

describe('eraseFrameHits: the strokes of a card a path of the eraser passes (spec 10.3), by index', () => {
  it('a press alone takes the stroke under it, and only it', () => {
    expect(eraseFrameHits([across, down], [300, 275], BOX, 6)).toEqual([0]);
    expect(eraseFrameHits([across, down], [500, 100], BOX, 6)).toEqual([1]);
  });
  it('measures in CSS px of the box: a share is placed by the box first, so the same reach is the same px in any letterbox', () => {
    // The width of size 1 is 0.003 of 450 px = 1.35 px: the reach is 6 + 0.675 px.
    expect(eraseFrameHits([across], [300, 275 + 6.6], BOX, 6)).toEqual([0]);
    expect(eraseFrameHits([across], [300, 275 + 6.8], BOX, 6)).toEqual([]);
    const wide: FrameBox = { left: 0, top: 100, width: 1600, height: 900 };
    expect(eraseFrameHits([across], [300, 550 + 6.6 + 0.675], wide, 6)).toEqual([0]);
    expect(eraseFrameHits([across], [300, 550 + 6.7 + 0.675 + 0.2], wide, 6)).toEqual([]);
  });
  it('a thick stroke reaches further by half its width, which is a share of the box\'s height', () => {
    const thick = stroke([0, 0.5, 1, 0.5], 3); // 0.012 of 450 = 5.4 px, half is 2.7
    expect(eraseFrameHits([thick], [300, 275 + 8.6], BOX, 6)).toEqual([0]);
    expect(eraseFrameHits([thick], [300, 275 + 8.8], BOX, 6)).toEqual([]);
  });
  it('walks the path, so a quick drag does not step over a thin stroke', () => {
    expect(eraseFrameHits([across], [300, 200, 300, 350], BOX, 6)).toEqual([0]);
  });
  it('a dot is taken by a press on it', () => {
    expect(eraseFrameHits([stroke([0.25, 0.25, 0.25, 0.25])], [300, 162.5], BOX, 6)).toEqual([0]);
  });
  it('returns indices in order, once each, and none for a box of no size', () => {
    expect(eraseFrameHits([across, down], [100, 50, 500, 275, 900, 500], BOX, 6)).toEqual([0, 1]);
    expect(eraseFrameHits([across], [300, 275], { left: 0, top: 0, width: 0, height: 0 }, 6)).toEqual([]);
  });
});

describe('createFrameEraserSession: one drag of the eraser on a card', () => {
  const setup = (strokes: FrameStroke[] = [across, down]) => {
    const hide = vi.fn();
    const erase = vi.fn();
    const session = createFrameEraserSession({ strokes: () => strokes, box: () => BOX, reachPx: 6, hide, erase });
    return { session, hide, erase };
  };
  it('hides the strokes at once as the pointer passes them and takes them together when it lifts: one erase', () => {
    const { session, hide, erase } = setup();
    session.point(300, 275);
    expect(hide).toHaveBeenLastCalledWith(new Set([0]));
    session.point(300, 400);
    expect(hide).toHaveBeenCalledTimes(1);
    session.point(500, 400);
    session.point(500, 100);
    expect(hide).toHaveBeenLastCalledWith(new Set([0, 1]));
    expect(erase).not.toHaveBeenCalled();
    session.end();
    expect(erase).toHaveBeenCalledTimes(1);
    expect(erase).toHaveBeenCalledWith([0, 1]);
    expect(hide).toHaveBeenLastCalledWith(new Set());
  });
  it('a drag that passes nothing erases nothing', () => {
    const { session, erase } = setup();
    session.point(150, 80);
    session.end();
    expect(erase).not.toHaveBeenCalled();
  });
  it('cancel brings the strokes back and the lift after it erases nothing', () => {
    const { session, hide, erase } = setup();
    session.point(300, 275);
    session.cancel();
    expect(hide).toHaveBeenLastCalledWith(new Set());
    session.end();
    expect(erase).not.toHaveBeenCalled();
  });
  it('a stroke already taken is not taken twice, and a new drag starts with the card\'s own strokes', () => {
    const { session, erase } = setup();
    session.point(300, 275);
    session.point(400, 275);
    session.end();
    session.point(500, 100);
    session.end();
    expect(erase.mock.calls).toEqual([[[0]], [[1]]]);
  });
  it('no box (the stage is not shown) takes nothing', () => {
    const erase = vi.fn();
    const session = createFrameEraserSession({ strokes: () => [across], box: () => null, reachPx: 6, hide: vi.fn(), erase });
    session.point(300, 275);
    session.end();
    expect(erase).not.toHaveBeenCalled();
  });
});

describe('frameStrokesWithout and eraseFrameCard: the card as the lift leaves it', () => {
  const card = { id: 'c', itemId: 'v', type: 'frame', color: 1, body: { text: 'words', strokes: [across, down, stroke([0, 0, 1, 1])] } } as unknown as Extract<AnnotationRecord, { type: 'frame' }>;
  it('drops the indices and keeps the order of the rest', () => {
    expect(frameStrokesWithout(card.body.strokes, [0, 2])).toEqual([down]);
    expect(frameStrokesWithout(card.body.strokes, [])).toEqual(card.body.strokes);
  });
  it('one update of the card with its words and the strokes left, one undo step, written now', () => {
    const act = vi.fn();
    eraseFrameCard(act, card, [1]);
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith('v', [{ kind: 'update', id: 'c', body: { text: 'words', strokes: [across, card.body.strokes[2]] } }], { when: 'now', undo: true });
  });
  it('nothing to erase is no step', () => {
    const act = vi.fn();
    eraseFrameCard(act, card, []);
    expect(act).not.toHaveBeenCalled();
  });
});
