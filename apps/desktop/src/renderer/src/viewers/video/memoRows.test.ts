import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, CardRecord } from '@learn/domain';
import { memoLines, pressPlan } from './memoRows';

let n = 0;
const memo = (atMs: number, text: string, createdAt = `2026-12-01T00:00:${String(n++).padStart(2, '0')}Z`, color: 1 | 2 | 3 = 1, type: 'memo' | 'frame' = 'memo', kind: 'video' | 'audio' = 'video'): AnnotationRecord =>
  ({
    id: `id-${n}-${atMs}`, itemId: 'i', type, color, anchorId: 'a', version: 1, createdAt, updatedAt: createdAt, originMessageId: null, image: null,
    anchor: { kind, revisionId: 'r', startMs: atMs, endMs: atMs },
    body: type === 'frame' ? { text, strokes: [] } : { text },
  }) as unknown as AnnotationRecord;

describe('memoLines (spec 9.4)', () => {
  it('lists by time, and by the time made at one instant', () => {
    const late = memo(5_000, 'later', '2026-12-01T00:10:00Z');
    const early = memo(5_000, 'earlier', '2026-12-01T00:01:00Z');
    const first = memo(1_000, 'first');
    expect(memoLines([late, first, early], null).map((l) => (l.kind === 'draft' || l.kind === 'card' ? '' : l.text))).toEqual(['first', 'earlier', 'later']);
  });
  it('names each row by the clock of its stored time, its colour and its kind', () => {
    const lines = memoLines([memo(1_100_000, 'x', undefined, 3), memo(60_000, 'y', undefined, 2, 'frame')], null);
    expect(lines).toMatchObject([{ kind: 'frame', clock: '1:00', color: 2 }, { kind: 'memo', clock: '18:20', color: 3, atMs: 1_100_000, text: 'x' }]);
  });
  it('stands the draft at its place in time, after the memos made at that instant', () => {
    const a = memo(1_000, 'a');
    const b = memo(9_000, 'b');
    const c = memo(5_000, 'c');
    expect(memoLines([a, b, c], { atMs: 5_000 }).map((l) => (l.kind === 'draft' || l.kind === 'card' ? l.kind : l.text))).toEqual(['a', 'c', 'draft', 'b']);
    expect(memoLines([a], { atMs: 0 })[0]).toEqual({ kind: 'draft', atMs: 0, clock: '0:00' });
    expect(memoLines([], { atMs: 2_000 })).toEqual([{ kind: 'draft', atMs: 2_000, clock: '0:02' }]);
  });
  it('spells a clock over an hour as h:mm:ss for the whole list when the recording is that long', () => {
    expect(memoLines([memo(3_723_000, 'a')], null)[0]).toMatchObject({ clock: '1:02:03' });
    expect(memoLines([memo(5_000, 'a')], null, 4_000_000)[0]).toMatchObject({ clock: '0:00:05' });
    expect(memoLines([memo(5_000, 'a')], null)[0]).toMatchObject({ clock: '0:05' });
  });
  it('a card row carries its strokes and the frame\'s own size, which its thumbnail is drawn from', () => {
    const card = { ...memo(1_000, '', undefined, 1, 'frame'), anchor: { kind: 'video', revisionId: 'r', startMs: 1_000, endMs: 1_000, frame: { atMs: 1_000, width: 2560, height: 1080 } }, body: { text: '', strokes: [{ color: 2, size: 1, points: [0, 0, 1, 1] }] } } as unknown as AnnotationRecord;
    expect(memoLines([card], null)[0]).toMatchObject({ kind: 'frame', size: { width: 2560, height: 1080 }, strokes: [{ color: 2, size: 1, points: [0, 0, 1, 1] }] });
    expect(memoLines([memo(1, 'm')], null)[0]).not.toHaveProperty('strokes');
  });
  it('leaves out what is not a time memo (a PDF mark)', () => {
    const pdf = { ...memo(1, 'x'), type: 'note', anchor: { kind: 'pdf', revisionId: 'r', pageIndex: 0, precision: 'page' } } as unknown as AnnotationRecord;
    expect(memoLines([pdf], null)).toEqual([]);
  });
});

describe('check questions in the 시간 메모 pane (spec 13.8)', () => {
  const card = (id: string, atMs: number, createdAt = '2026-12-01T00:00:30Z', kind: 'video' | 'audio' | 'pdf' = 'video'): CardRecord =>
    ({
      id, itemId: 'i', kind: 'check', anchorId: 'a', question: `문제 ${id}`, answer: '정답', version: 1, createdAt, updatedAt: createdAt, originMessageId: null,
      anchor: kind === 'pdf' ? { kind, revisionId: 'r', precision: 'page', pageIndex: 0 } : { kind, revisionId: 'r', startMs: atMs, endMs: atMs },
    }) as unknown as CardRecord;
  it('stands a card among the memos by its time, after a memo made earlier at the same instant, and names it by id, time and clock; a page card is not here', () => {
    const a = memo(1_000, 'a', '2026-12-01T00:00:01Z');
    const b = memo(9_000, 'b', '2026-12-01T00:00:02Z');
    const same = memo(5_000, 'same', '2026-12-01T00:00:03Z');
    const lines = memoLines([a, b, same], null, 60_000, [card('k', 5_000, '2026-12-01T00:00:40Z'), card('p', 0, undefined, 'pdf'), card('au', 2_000, undefined, 'audio')]);
    expect(lines.map((l) => (l.kind === 'card' ? `card:${l.id}` : l.kind === 'draft' ? 'draft' : l.text))).toEqual(['a', 'card:au', 'same', 'card:k', 'b']);
    expect(lines.find((l) => l.kind === 'card' && l.id === 'k')).toEqual({ kind: 'card', id: 'k', atMs: 5_000, clock: '0:05' });
  });
  it('the draft stands after the cards of its instant too; no cards is the list as it was', () => {
    const lines = memoLines([memo(1_000, 'a')], { atMs: 5_000 }, 0, [card('k', 5_000)]);
    expect(lines.map((l) => l.kind)).toEqual(['memo', 'card', 'draft']);
    const one = memo(1_000, 'a');
    expect(memoLines([one], null, 0, [])).toEqual(memoLines([one], null));
  });
});

describe('memoLines: where a memo came from (§19 B3 — the 필기 pane\'s tooltip and description, reused)', () => {
  it('a memo or a card saved from a tutor proposal carries its answer\'s id; the reader\'s own, a check question and the draft carry none', () => {
    const tutor = { ...memo(1_000, 'from the tutor'), originMessageId: 'msg-1' } as AnnotationRecord;
    const own = memo(2_000, 'mine');
    const frame = { ...memo(3_000, 'drawn', undefined, 1, 'frame'), originMessageId: 'msg-2' } as AnnotationRecord;
    const lines = memoLines([tutor, own, frame], { atMs: 9_000 });
    expect(lines.map((l) => (l.kind === 'memo' || l.kind === 'frame' ? l.originMessageId : l.kind))).toEqual(['msg-1', null, 'msg-2', 'draft']);
  });
});

describe('pressPlan: what a press on a row does to the video and the selection (spec 10.3, 10.2.4)', () => {
  it('a memo seeks and leaves the playing; a card pauses then seeks', () => {
    expect(pressPlan('memo', 'a', null)).toEqual({ select: true, pause: false, seek: true });
    expect(pressPlan('frame', 'a', null)).toEqual({ select: true, pause: true, seek: true });
    expect(pressPlan('frame', 'a', 'other')).toEqual({ select: true, pause: true, seek: true });
  });
  it('the card being drawn on moves nothing and is not selected: the press is how its words are written', () => {
    expect(pressPlan('frame', 'a', 'a')).toEqual({ select: false, pause: false, seek: false });
  });
});
