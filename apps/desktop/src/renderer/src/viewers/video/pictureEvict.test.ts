import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { evictGonePictures, type PictureSource } from './pictureEvict';

type Rec = { type: string };
const make = () => {
  const store = createStore<{ items: Record<string, { records: Map<string, Rec> } | undefined> }>(() => ({ items: {} }));
  const set = (itemId: string, records: Array<[string, string]>) => store.setState((s) => ({ items: { ...s.items, [itemId]: { records: new Map(records.map(([id, type]) => [id, { type }])) } } }));
  const evicted: string[] = [];
  const stop = evictGonePictures(store as unknown as PictureSource, (id) => evicted.push(id));
  return { store, set, evicted, stop };
};

describe('evictGonePictures: a card that leaves the item\'s records takes its seeded picture out of the cache', () => {
  it('evicts the card that was there and is not, and only cards', () => {
    const t = make();
    t.set('v', [['card', 'frame'], ['memo', 'memo'], ['keep', 'frame']]);
    expect(t.evicted).toEqual([]);
    t.set('v', [['memo', 'memo'], ['keep', 'frame']]);
    expect(t.evicted).toEqual(['card']);
    t.set('v', [['keep', 'frame']]);
    expect(t.evicted, 'a memo has no picture').toEqual(['card']);
    t.stop();
  });
  it('a change that leaves the records as they were evicts nothing, and an item that is dropped is not "deleted"', () => {
    const t = make();
    t.set('v', [['card', 'frame']]);
    t.store.setState((s) => ({ items: { ...s.items } }));
    expect(t.evicted).toEqual([]);
    t.store.setState({ items: {} });
    expect(t.evicted).toEqual([]);
    t.set('v', []);
    expect(t.evicted, 'a card is judged against what the store last held of that item, not an earlier drop').toEqual([]);
    t.stop();
  });
  it('stops watching when told', () => {
    const t = make();
    t.set('v', [['card', 'frame']]);
    t.stop();
    t.set('v', []);
    expect(t.evicted).toEqual([]);
  });
});
