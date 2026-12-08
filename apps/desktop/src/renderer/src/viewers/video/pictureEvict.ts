/** The part of the annotations store the eviction reads: each item's records by id. */
export interface PictureSource {
  subscribe(listener: (s: { items: Record<string, { records: ReadonlyMap<string, { type: string }> } | undefined> }) => void): () => void;
}

/**
 * A card made now has its picture seeded into the query cache (spec 10.5), and a seeded entry with no row to read it is never collected. When a card leaves an
 * item's records (deleted, or its creation undone) its picture is evicted; a redo or a restore reads it from the library again. An item that is dropped from the
 * store (its tab closed) evicts nothing: its cards still exist. Returns what stops the watching.
 */
export function evictGonePictures(source: PictureSource, evict: (cardId: string) => void): () => void {
  const last = new Map<string, { records: ReadonlyMap<string, { type: string }>; cards: Set<string> }>();
  return source.subscribe((s) => {
    for (const [itemId, it] of Object.entries(s.items)) {
      if (!it) continue;
      const before = last.get(itemId);
      // The records of an unchanged item are the same map: a pending write or a save tick costs one comparison.
      if (before?.records === it.records) continue;
      const cards = new Set<string>();
      for (const [id, r] of it.records) if (r.type === 'frame') cards.add(id);
      if (before) for (const id of before.cards) if (!cards.has(id)) evict(id);
      last.set(itemId, { records: it.records, cards });
    }
    for (const itemId of [...last.keys()]) if (!s.items[itemId]) last.delete(itemId);
  });
}
