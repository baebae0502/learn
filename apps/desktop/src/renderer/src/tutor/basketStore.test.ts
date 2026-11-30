import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PdfRegionAnchor, PdfSpanAnchor } from '@learn/domain';
import { basketAdd, basketKeyOf, createBasketStore, inactiveItems, regionsOnPage, spansOnPage, toPassageInput, type BasketPassage } from './basketStore';

const ITEM = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
const OTHER = '9b1f7a52-0c44-4a77-9d0e-6f3c2b8a1d20';
const TRACK = '5a7e2c31-8d0b-4f66-a3c9-7e1d4b9f0a52';
const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

let seq = 0;
const text = (over: { start?: number; end?: number; page?: number; rev?: string; item?: string; question?: string | null; chars?: number } = {}): BasketPassage => {
  const start = over.start ?? 0;
  const end = over.end ?? start + 10;
  const anchor = {
    kind: 'pdf', revisionId: over.rev ?? REV, precision: 'span', pageIndex: over.page ?? 0, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space',
    text: { quote: { exact: 'x', prefix: '', suffix: '' }, position: { start, end } },
  } as PdfSpanAnchor;
  return {
    id: `t${(seq += 1)}`, itemId: over.item ?? ITEM, question: over.question ?? null, kind: 'text',
    sel: { anchor, text: 'x'.repeat(over.chars ?? 10), pageIndex: over.page ?? 0, multipage: false, long: false, margin: null },
  };
};
const cues = (from: number, to: number, over: { track?: string; question?: string | null; quote?: string } = {}): BasketPassage => ({
  id: `c${(seq += 1)}`, itemId: ITEM, question: over.question ?? null, kind: 'cues', trackId: over.track ?? TRACK, fromCue: from, toCue: to, startMs: from * 1000, endMs: (to + 1) * 1000, quote: over.quote ?? '대본',
});
const frame = (atMs = 1000, url = `blob:frame-${seq + 1}`, itemId = ITEM): BasketPassage => ({
  id: `f${(seq += 1)}`, itemId, question: null, kind: 'frame',
  frame: { atMs, decodedWidth: 1920, decodedHeight: 1080, image: { width: 640, height: 360, data: 'AAAA' }, url, clock: '0:01' },
});
const region = (over: { page?: number; url?: string; text?: string; x0?: number; rev?: string; item?: string } = {}): BasketPassage => {
  const anchor: PdfRegionAnchor = { kind: 'pdf', revisionId: over.rev ?? REV, precision: 'region', pageIndex: over.page ?? 0, quads: [[over.x0 ?? 10, 90, 60, 90, over.x0 ?? 10, 40, 60, 40]], coordinateSpace: 'pdf-user-space' };
  return { id: `r${(seq += 1)}`, itemId: over.item ?? ITEM, question: null, kind: 'region', region: { anchor, text: over.text ?? '', image: { width: 200, height: 100, data: 'BBBB' }, url: over.url ?? `blob:region-${seq + 1}`, pageIndex: over.page ?? 0 } };
};
const ids = (list: readonly BasketPassage[]) => list.map((p) => p.id);

afterEach(() => vi.restoreAllMocks());

describe('basketAdd (spec 3.2 L5)', () => {
  it('the same passage twice does nothing: the same revision, page and span; the same track and cues', () => {
    const a = text({ start: 0, end: 10 });
    const once = basketAdd([], a);
    expect(once.result).toBe('added');
    const again = basketAdd(once.list, { ...text({ start: 0, end: 10 }) });
    expect(again.result).toBe('same');
    expect(ids(again.list)).toEqual([a.id]);
    const c = basketAdd([], cues(2, 4));
    expect(basketAdd(c.list, cues(2, 4)).result).toBe('same');
    // The positive controls: another span, another page, another cue range are other passages.
    expect(basketAdd(once.list, text({ start: 0, end: 11 })).result).toBe('replaced');
    expect(basketAdd(once.list, text({ start: 0, end: 10, page: 1 })).result).toBe('added');
    expect(basketAdd(c.list, cues(2, 5)).result).toBe('replaced');
  });

  it('a span overlapping the last one of its page replaces it in place: the same number, the question kept, the new words', () => {
    const first = text({ start: 0, end: 10, question: '왜?' });
    const grown = text({ start: 0, end: 25 });
    const { list, result } = basketAdd([first], grown);
    expect(result).toBe('replaced');
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe(first.id);
    expect(list[0]!.question).toBe('왜?');
    expect(list[0]!.kind === 'text' && list[0]!.sel.anchor.text.position).toEqual({ start: 0, end: 25 });
    // Shrinking the selection from the other end replaces too.
    expect(basketAdd(list, text({ start: 5, end: 12 })).result).toBe('replaced');
  });

  it('a span that only touches the last one does not overlap it', () => {
    expect(basketAdd([text({ start: 0, end: 10 })], text({ start: 10, end: 20 })).result).toBe('added');
  });

  it('a span overlapping one that is not the last is added', () => {
    const list = [text({ start: 0, end: 10 }), text({ start: 50, end: 60, page: 1 })];
    const { list: next, result } = basketAdd(list, text({ start: 5, end: 15 }));
    expect(result).toBe('added');
    expect(next).toHaveLength(3);
    // The positive control: the same span next to the last one replaces it.
    expect(basketAdd(list, text({ start: 55, end: 70, page: 1 })).result).toBe('replaced');
  });

  it('another page or another revision is added, not a replacement', () => {
    const last = text({ start: 0, end: 10 });
    expect(basketAdd([last], text({ start: 0, end: 10, page: 1 })).result).toBe('added');
    expect(basketAdd([last], text({ start: 0, end: 10, rev: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' })).result).toBe('added');
    expect(basketAdd([last], text({ start: 2, end: 8 })).result).toBe('replaced');
  });

  it('cue runs overlap by their cue numbers, and only on the same track', () => {
    const last = cues(10, 20, { question: 'q' });
    const grown = basketAdd([last], cues(15, 30));
    expect(grown.result).toBe('replaced');
    expect(grown.list[0]).toMatchObject({ id: last.id, question: 'q', fromCue: 15, toCue: 30 });
    expect(basketAdd([last], cues(21, 30)).result).toBe('added');
    expect(basketAdd([last], cues(15, 30, { track: 'b0b0b0b0-8d0b-4f66-a3c9-7e1d4b9f0a52' })).result).toBe('added');
  });

  it('a span and a run of cues never replace each other', () => {
    expect(basketAdd([text()], cues(0, 1)).result).toBe('added');
    expect(basketAdd([cues(0, 1)], text()).result).toBe('added');
  });

  it('the eighth is added, the ninth is full', () => {
    let list: BasketPassage[] = [];
    for (let n = 0; n < 8; n += 1) {
      const r = basketAdd(list, text({ start: n * 100, end: n * 100 + 10, page: n }));
      expect(r.result).toBe('added');
      list = r.list;
    }
    const ninth = basketAdd(list, text({ start: 900, end: 910, page: 9 }));
    expect(ninth.result).toBe('full');
    expect(ninth.list).toHaveLength(8);
    // A full basket still takes a replacement of its last, which adds none.
    expect(basketAdd(list, text({ start: 705, end: 720, page: 7 })).result).toBe('replaced');
  });

  it('the fifth picture is refused (images); the fourth is added, and text still goes in beside four pictures', () => {
    let list: BasketPassage[] = [];
    for (let n = 0; n < 4; n += 1) {
      const r = basketAdd(list, frame(n * 1000));
      expect(r.result).toBe('added');
      list = r.list;
    }
    const fifth = basketAdd(list, frame(9000));
    expect(fifth.result).toBe('images');
    expect(fifth.list).toHaveLength(4);
    expect(basketAdd(list, text()).result).toBe('added');
  });

  it('a region is a picture: four screens and a region make the fifth picture (images), and a region ends its own page\'s mark list in order', () => {
    let list: BasketPassage[] = [];
    for (let n = 0; n < 4; n += 1) list = basketAdd(list, frame(n * 1000)).list;
    const fifth = basketAdd(list, region());
    expect(fifth.result).toBe('images');
    expect(fifth.list).toHaveLength(4);
    // The positive control: with three screens the region is the fourth picture and goes in.
    expect(basketAdd(list.slice(0, 3), region()).result).toBe('added');
  });

  it('a region counts its words toward the 16,000 characters and is the same region only at the same page and rectangle', () => {
    const [a, b] = [region({ text: 'x'.repeat(16_000) }), region({ text: 'y', x0: 11 })];
    expect(basketAdd([a], b).result).toBe('chars');
    expect(basketAdd([region()], region()).result).toBe('same');
    expect(basketAdd([region()], region({ x0: 11 })).result).toBe('added');
    expect(basketAdd([region()], region({ page: 1 })).result).toBe('added');
  });

  it('the characters of all the passages stay within 16,000: 16,000 fit, one more is refused (chars)', () => {
    let list: BasketPassage[] = [];
    for (let n = 0; n < 3; n += 1) list = basketAdd(list, text({ start: n * 5000, end: n * 5000 + 10, page: n, chars: 4000 })).list;
    list = basketAdd(list, cues(0, 5, { quote: 'c'.repeat(3999) })).list;
    expect(list).toHaveLength(4);
    const fits = basketAdd(list, text({ start: 0, end: 10, page: 7, chars: 1 }));
    expect(fits.result).toBe('added');
    expect(basketAdd(fits.list, text({ start: 0, end: 10, page: 8, chars: 1 })).result).toBe('chars');
  });

  it('two frames of the same moment are both added: a picture is never the same one', () => {
    const one = basketAdd([], frame(5000));
    const two = basketAdd(one.list, frame(5000));
    expect(one.result).toBe('added');
    expect(two.result).toBe('added');
    expect(two.list).toHaveLength(2);
  });

  it('a replacement that would push the characters over the limit is refused and leaves the basket as it was', () => {
    let list: BasketPassage[] = [];
    for (let n = 0; n < 3; n += 1) list = basketAdd(list, text({ start: n * 5000, end: n * 5000 + 10, page: n, chars: 4000 })).list;
    list = basketAdd(list, text({ start: 0, end: 10, page: 3, chars: 100 })).list;
    const grown = basketAdd(list, text({ start: 0, end: 50, page: 3, chars: 4001 }));
    expect(grown.result).toBe('chars');
    expect(grown.list.at(-1)).toBe(list.at(-1));
    expect(basketAdd(list, text({ start: 0, end: 50, page: 3, chars: 4000 })).result).toBe('replaced');
  });
});

describe('toPassageInput', () => {
  it('a span carries its item, anchor and text; a run its track and cues; a frame its picture and sizes, not its address or clock', () => {
    const t = text({ start: 3, end: 9 });
    expect(toPassageInput(t)).toEqual({ kind: 'text', itemId: ITEM, anchor: t.kind === 'text' ? t.sel.anchor : null, text: 'x'.repeat(10) });
    expect(toPassageInput(cues(2, 4))).toEqual({ kind: 'cues', itemId: ITEM, trackId: TRACK, fromCue: 2, toCue: 4 });
    expect(toPassageInput(frame(7000))).toEqual({ kind: 'frame', itemId: ITEM, atMs: 7000, decodedWidth: 1920, decodedHeight: 1080, image: { width: 640, height: 360, data: 'AAAA' } });
  });
  it('the question goes with its passage, and a passage without one has no field at all', () => {
    expect(toPassageInput(text({ question: '왜 필요한가요?' }))).toMatchObject({ question: '왜 필요한가요?' });
    expect('question' in toPassageInput(text())).toBe(false);
    expect('question' in toPassageInput(cues(0, 0))).toBe(false);
  });
});

describe('the basket store', () => {
  const KEY = 'conv-1';

  it('adds in order, says what happened, and keeps one basket per key', () => {
    const s = createBasketStore();
    const a = text({ start: 0, end: 10 });
    const b = text({ start: 100, end: 110, page: 1 });
    expect(s.getState().add(KEY, a)).toBe('added');
    expect(s.getState().add(KEY, b)).toBe('added');
    expect(s.getState().add(KEY, text({ start: 100, end: 110, page: 1 }))).toBe('same');
    expect(s.getState().add('conv-2', text())).toBe('added');
    expect(ids(s.getState().baskets[KEY]!)).toEqual([a.id, b.id]);
    expect(s.getState().baskets['conv-2']).toHaveLength(1);
  });

  it('removes one passage and drops a basket that is empty', () => {
    const s = createBasketStore();
    const a = text();
    const b = text({ page: 1 });
    s.getState().add(KEY, a);
    s.getState().add(KEY, b);
    s.getState().remove(KEY, a.id);
    expect(ids(s.getState().baskets[KEY]!)).toEqual([b.id]);
    s.getState().remove(KEY, 'no-such');
    expect(s.getState().baskets[KEY]).toHaveLength(1);
    s.getState().remove(KEY, b.id);
    expect(s.getState().baskets).toEqual({});
  });

  it('sets a passage\'s question as one trimmed line, and an empty one is none', () => {
    const s = createBasketStore();
    const a = text();
    s.getState().add(KEY, a);
    s.getState().setQuestion(KEY, a.id, '  이 가정은 왜 필요한가요?  ');
    expect(s.getState().baskets[KEY]![0]!.question).toBe('이 가정은 왜 필요한가요?');
    s.getState().setQuestion(KEY, a.id, '첫 줄\n둘째 줄');
    expect(s.getState().baskets[KEY]![0]!.question).toBe('첫 줄 둘째 줄');
    s.getState().setQuestion(KEY, a.id, '   ');
    expect(s.getState().baskets[KEY]![0]!.question).toBeNull();
    s.getState().setQuestion(KEY, 'no-such', 'x');
    expect(s.getState().baskets[KEY]![0]!.question).toBeNull();
  });

  it('a replacement keeps its number and the question set on it', () => {
    const s = createBasketStore();
    const a = text({ start: 0, end: 10 });
    s.getState().add(KEY, a);
    s.getState().setQuestion(KEY, a.id, '왜?');
    expect(s.getState().add(KEY, text({ start: 0, end: 30 }))).toBe('replaced');
    expect(s.getState().baskets[KEY]![0]).toMatchObject({ id: a.id, question: '왜?' });
  });

  it('take empties the basket and hands the passages over; giveBack puts the sent first and what came meanwhile after', () => {
    const s = createBasketStore();
    const sent = [text({ page: 0 }), text({ page: 1 }), text({ page: 2 })];
    for (const p of sent) s.getState().add(KEY, p);
    const taken = s.getState().take(KEY);
    expect(ids(taken)).toEqual(ids(sent));
    expect(s.getState().baskets).toEqual({});
    const meanwhile = [3, 4, 5, 6, 7, 8].map((n) => text({ page: n }));
    for (const p of meanwhile) s.getState().add(KEY, p);
    expect(s.getState().giveBack(KEY, taken)).toBe('full');
    // The sent three first, then five of the six (the ninth passage on is dropped): the order they were in.
    expect(ids(s.getState().baskets[KEY]!)).toEqual([...ids(sent), ...ids(meanwhile.slice(0, 5))]);
  });

  it('giveBack with room for all returns nothing refused, and into a basket of the session that has none', () => {
    const s = createBasketStore();
    const a = text({ question: '질문' });
    s.getState().add(KEY, a);
    const taken = s.getState().take(KEY);
    expect(s.getState().giveBack(KEY, taken)).toBeNull();
    expect(s.getState().baskets[KEY]).toEqual([a]);
  });

  it('giveBack drops over the picture and character limits from the end too, naming what stopped it', () => {
    const s = createBasketStore();
    const sent = [frame(1000), frame(2000), frame(3000)];
    for (const p of sent) s.getState().add(KEY, p);
    const taken = s.getState().take(KEY);
    s.getState().add(KEY, frame(4000));
    s.getState().add(KEY, frame(5000));
    const same = s.getState().baskets[KEY]!;
    expect(s.getState().giveBack(KEY, taken)).toBe('images');
    expect(s.getState().baskets[KEY]!.map((p) => p.kind)).toEqual(['frame', 'frame', 'frame', 'frame']);
    expect(ids(s.getState().baskets[KEY]!)).toEqual([...ids(taken), same[0]!.id]);

    const t = createBasketStore();
    const big = [0, 1, 2, 3].map((n) => text({ page: n, chars: 4000 }));
    for (const p of big) t.getState().add(KEY, p);
    const took = t.getState().take(KEY);
    t.getState().add(KEY, text({ page: 9, chars: 5 }));
    expect(t.getState().giveBack(KEY, took)).toBe('chars');
    expect(ids(t.getState().baskets[KEY]!)).toEqual(ids(big));
  });

  it('rekey moves a new session\'s basket to the session it became, and leaves the other baskets', () => {
    const s = createBasketStore();
    const a = text();
    const other = text({ page: 4 });
    s.getState().add('new:tab-1', a);
    s.getState().add('conv-9', other);
    s.getState().rekey('new:tab-1', 'conv-1');
    expect(s.getState().baskets).toEqual({ 'conv-1': [a], 'conv-9': [other] });
    s.getState().rekey('conv-1', 'conv-1');
    expect(s.getState().baskets['conv-1']).toEqual([a]);
  });

  it('dropItem takes only that material\'s passages out of every basket, and a basket that empties goes', () => {
    const s = createBasketStore();
    const mine = text({ item: ITEM });
    const theirs = text({ item: OTHER, page: 2 });
    s.getState().add('c1', mine);
    s.getState().add('c1', theirs);
    s.getState().add('c2', text({ item: ITEM, page: 3 }));
    s.getState().dropItem(ITEM);
    expect(s.getState().baskets).toEqual({ c1: [theirs] });
  });

  it('giveBack and rekey leave no two equal passages: one that came meanwhile and is the sent one again is let go, the sent one keeps its number', () => {
    const s = createBasketStore();
    const sent = text({ start: 0, end: 10, question: '왜?' });
    s.getState().add(KEY, sent);
    const taken = s.getState().take(KEY);
    // The reader selected the same span again while the answer was on its way (a positive control: another page stays).
    s.getState().add(KEY, text({ start: 0, end: 10 }));
    const other = text({ start: 0, end: 10, page: 3 });
    s.getState().add(KEY, other);
    expect(s.getState().giveBack(KEY, taken)).toBeNull();
    expect(ids(s.getState().baskets[KEY]!)).toEqual([sent.id, other.id]);
    expect(s.getState().baskets[KEY]![0]!.question).toBe('왜?');

    const t = createBasketStore();
    const moved = text({ start: 0, end: 10 });
    t.getState().add('new:tab', moved);
    t.getState().add('conv-1', text({ start: 0, end: 10 }));
    t.getState().rekey('new:tab', 'conv-1');
    expect(ids(t.getState().baskets['conv-1']!)).toEqual([moved.id]);
  });

  it('dropItem with a key takes the material out of that session\'s basket only', () => {
    const s = createBasketStore();
    const kept = text({ item: ITEM, page: 1 });
    s.getState().add('c1', text({ item: ITEM }));
    s.getState().add('c2', kept);
    s.getState().dropItem(ITEM, 'c1');
    expect(s.getState().baskets).toEqual({ c2: [kept] });
  });

  it('dropKey empties one session\'s basket and nothing else', () => {
    const s = createBasketStore();
    const keep = text();
    s.getState().add('c1', text());
    s.getState().add('c2', keep);
    s.getState().dropKey('c1');
    expect(s.getState().baskets).toEqual({ c2: [keep] });
  });
});

describe('the blob: address of a picture belongs to the basket', () => {
  const KEY = 'conv-1';
  const revoke = () => vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

  it('a passage taken off with × is let go; one that stays is not', () => {
    const spy = revoke();
    const s = createBasketStore();
    const a = frame(1000, 'blob:a');
    const b = frame(2000, 'blob:b');
    s.getState().add(KEY, a);
    s.getState().add(KEY, b);
    expect(spy).not.toHaveBeenCalled();
    s.getState().remove(KEY, a.id);
    expect(spy.mock.calls).toEqual([['blob:a']]);
  });

  it('a picture the basket refuses (a fifth) is let go at once, so it is not kept by no one', () => {
    const spy = revoke();
    const s = createBasketStore();
    for (let n = 0; n < 4; n += 1) s.getState().add(KEY, frame(n, `blob:${n}`));
    expect(spy).not.toHaveBeenCalled();
    expect(s.getState().add(KEY, frame(9, 'blob:fifth'))).toBe('images');
    expect(spy.mock.calls).toEqual([['blob:fifth']]);
  });

  it('a region goes to main as its anchor, its words and its picture, with its question; its marks are those on its own page and revision', () => {
    const r = { ...region({ text: 'Figure 1.', page: 2 }), question: '이 그림은?' } as BasketPassage;
    expect(toPassageInput(r)).toEqual({ kind: 'region', itemId: ITEM, anchor: (r as { region: { anchor: unknown } }).region.anchor, text: 'Figure 1.', image: { width: 200, height: 100, data: 'BBBB' }, question: '이 그림은?' });
    const list = [r, region({ page: 2, rev: OTHER }), region({ page: 3 }), text(), region({ page: 2, item: OTHER })];
    expect(regionsOnPage(list, ITEM, REV, 2)).toEqual([[10, 90, 60, 90, 10, 40, 60, 40]]);
    expect(regionsOnPage(list, ITEM, REV, 0)).toEqual([]);
  });

  it('a region\'s address is let go with it, as a screen\'s is', () => {
    const spy = revoke();
    const s = createBasketStore();
    const r = region({ url: 'blob:r1' });
    s.getState().add(KEY, r);
    s.getState().remove(KEY, r.id);
    expect(spy.mock.calls).toEqual([['blob:r1']]);
  });

  it('dropItem, dropKey and the dropped end of giveBack let their pictures go; text has none to let go', () => {
    const spy = revoke();
    const s = createBasketStore();
    s.getState().add('c1', frame(1, 'blob:item', ITEM));
    s.getState().add('c1', frame(2, 'blob:other', OTHER));
    s.getState().add('c1', text());
    s.getState().dropItem(ITEM);
    expect(spy.mock.calls).toEqual([['blob:item']]);
    s.getState().dropKey('c1');
    expect(spy.mock.calls).toEqual([['blob:item'], ['blob:other']]);

    spy.mockClear();
    const t = createBasketStore();
    const sent = [frame(1, 'blob:s1'), frame(2, 'blob:s2'), frame(3, 'blob:s3')];
    for (const p of sent) t.getState().add(KEY, p);
    const taken = t.getState().take(KEY);
    t.getState().add(KEY, frame(4, 'blob:m1'));
    t.getState().add(KEY, frame(5, 'blob:m2'));
    expect(spy).not.toHaveBeenCalled();
    t.getState().giveBack(KEY, taken);
    expect(spy.mock.calls).toEqual([['blob:m2']]);
  });

  it('a taken passage\'s address passes to the caller: take and giveBack let none go', () => {
    const spy = revoke();
    const s = createBasketStore();
    s.getState().add(KEY, frame(1, 'blob:sent'));
    const taken = s.getState().take(KEY);
    expect(spy).not.toHaveBeenCalled();
    expect(s.getState().giveBack(KEY, taken)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(s.getState().baskets[KEY]).toEqual(taken);
  });

  it('rekey moves the addresses with their passages, and the ones it cannot keep are let go', () => {
    const spy = revoke();
    const s = createBasketStore();
    s.getState().add('new:t', frame(1, 'blob:new'));
    s.getState().rekey('new:t', 'c1');
    expect(spy).not.toHaveBeenCalled();
    expect(s.getState().baskets['c1']).toHaveLength(1);
    // Four more arrive in a basket that already holds one: the moved ones stand first and the one over the limit, the last, goes.
    for (let n = 0; n < 4; n += 1) s.getState().add('new:u', frame(n, `blob:u${n}`));
    s.getState().rekey('new:u', 'c1');
    expect(spy.mock.calls).toEqual([['blob:new']]);
    expect(s.getState().baskets['c1']!.map((p) => p.kind === 'frame' && p.frame.url)).toEqual(['blob:u0', 'blob:u1', 'blob:u2', 'blob:u3']);
  });
});

describe('the key of a basket', () => {
  it('is the conversation, or for a new empty session the tab\'s own', () => {
    expect(basketKeyOf('conv-1', 'tab-1')).toBe('conv-1');
    expect(basketKeyOf(null, 'tab-1')).toBe('new:tab-1');
    expect(basketKeyOf(null, 'tab-2')).not.toBe(basketKeyOf(null, 'tab-1'));
    // Two tabs showing the same session see the same basket.
    expect(basketKeyOf('conv-1', 'tab-1')).toBe(basketKeyOf('conv-1', 'tab-2'));
  });
});

describe('the spans a page shows (spec 3.3)', () => {
  it('one mark per span of the page, in the order attached; none for another page, revision or material, a run or a picture', () => {
    const a = text({ page: 2, start: 0, end: 10 });
    const b = text({ page: 2, start: 20, end: 30 });
    const list = [a, text({ page: 3 }), b, text({ page: 2, rev: OTHER }), text({ page: 2, item: OTHER }), cues(1, 2), frame()];
    const marks = spansOnPage(list, ITEM, REV, 2);
    expect(marks).toEqual([(a as { sel: unknown }).sel, (b as { sel: unknown }).sel]);
    expect(spansOnPage(list, ITEM, REV, 3)).toHaveLength(1);
    expect(spansOnPage(list, ITEM, REV, 9)).toEqual([]);
  });
});

describe('the materials a session\'s basket may no longer carry (spec 3.2 end)', () => {
  it('names the items of the basket that the session does not hold as active ones; active ones stay (the positive control)', () => {
    const list = [text({ item: ITEM }), text({ item: OTHER, page: 1 }), text({ item: OTHER, page: 2 })];
    expect(inactiveItems(list, [{ itemId: ITEM, state: 'active' }, { itemId: OTHER, state: 'active' }])).toEqual([]);
    expect(inactiveItems(list, [{ itemId: ITEM, state: 'active' }, { itemId: OTHER, state: 'removed' }])).toEqual([OTHER]);
    expect(inactiveItems(list, [{ itemId: ITEM, state: 'trashed' }, { itemId: null, state: 'purged' }])).toEqual([ITEM, OTHER]);
    expect(inactiveItems([], [])).toEqual([]);
  });
});
