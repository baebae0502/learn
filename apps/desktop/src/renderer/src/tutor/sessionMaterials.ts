import { MATERIAL_KEYS, TUTOR_LIMITS, countedMaterials, type LibraryItem, type MaterialKey, type SessionMaterial, type SessionThread } from '@learn/domain';
import { materialRows, type MaterialRowState } from './materialRows';

type TabItem = Pick<LibraryItem, 'id' | 'title' | 'type' | 'revisionId'>;
type Row = ReturnType<typeof materialRows>[number];

/** What the picker needs of the session: the materials it has (a new session's own tab is its home material A), the pending ones, and the keys used. */
export interface PickerSession {
  active: SessionMaterial[];
  pending: string[];
  /** Counted materials (active and trashed) and pending ones: the five of spec 5.1, as main counts them. */
  count: number;
  /** Keys ever used in a stored session (a removed one keeps its key, spec 5.2). */
  used: number;
  /** Items taken out of the session earlier: adding one gives its key back. */
  removedItems: ReadonlySet<string>;
}

const kindOf = (type: TabItem['type']): 'pdf' | 'video' | 'audio' | null => (type === 'pdf' || type === 'video' || type === 'audio' ? type : null);

/**
 * A new empty session has no row yet (spec 5.2): its material is the tab's item, so the picker reads it as the home material. A stored
 * session reads its own materials, the removed ones left out of the count.
 */
export function pickerSession(thread: Pick<SessionThread, 'materials'> | null, tabItem: TabItem, pending: readonly string[]): PickerSession {
  if (thread === null) {
    const home: SessionMaterial = { key: 'A', itemId: tabItem.id, title: tabItem.title, type: kindOf(tabItem.type), revisionId: tabItem.revisionId, state: 'active', home: true, addedAt: '' };
    return { active: [home], pending: [...pending], count: 1 + pending.length, used: 1, removedItems: new Set() };
  }
  // The rows main counts toward the five: active and trashed (a restore brings one back); removed and purged ones are free.
  const active = countedMaterials(thread.materials);
  const removedItems = new Set(thread.materials.flatMap((m) => (m.state === 'removed' && m.itemId !== null ? [m.itemId] : [])));
  return { active, pending: [], count: active.length, used: thread.materials.length, removedItems };
}

/**
 * The picker's list (spec 5.1): the rows, or the one line that takes their place — five active materials, or no key left (26) with no row
 * that is a material taken out earlier — or, with nothing matching, "none".
 */
export function pickerList(items: readonly LibraryItem[], query: string, s: PickerSession): { rows: Row[]; note: 'full' | 'keysUsed' | 'none' | null } {
  if (s.count >= TUTOR_LIMITS.materialsPerSession) return { rows: [], note: 'full' };
  let rows = materialRows(items, query, { active: s.active, pending: s.pending });
  if (s.used >= MATERIAL_KEYS.length) {
    const had = rows.length > 0;
    rows = rows.filter((r) => s.removedItems.has(r.item.id));
    if (had && rows.length === 0) return { rows, note: 'keysUsed' };
  }
  return { rows, note: rows.length === 0 ? 'none' : null };
}

export type MaterialChipState = 'active' | 'pending' | 'trashed' | 'purged';
export interface MaterialChip {
  key: MaterialKey;
  itemId: string | null;
  title: string;
  type: 'pdf' | 'video' | 'audio' | null;
  state: MaterialChipState;
  home: boolean;
}

/**
 * The materials row's chips (spec 5.4): a new session's A is the tab's item and B, C … its pending materials; a stored session's are its
 * own, in key order, the removed ones not drawn. The row stands only when two or more are drawn.
 */
export function materialChips(thread: Pick<SessionThread, 'materials'> | null, tabItem: TabItem, pending: readonly string[], items: readonly LibraryItem[]): { row: boolean; chips: MaterialChip[] } {
  let chips: MaterialChip[];
  if (thread === null) {
    chips = [{ key: 'A', itemId: tabItem.id, title: tabItem.title, type: kindOf(tabItem.type), state: 'active', home: true }];
    pending.forEach((id, n) => {
      const it = items.find((x) => x.id === id);
      const key = MATERIAL_KEYS[n + 1];
      if (it !== undefined && key !== undefined) chips.push({ key, itemId: id, title: it.title, type: kindOf(it.type), state: 'pending', home: false });
    });
  } else {
    chips = thread.materials
      .filter((m) => m.state !== 'removed')
      .map((m) => ({ key: m.key, itemId: m.itemId, title: m.title, type: m.type, state: m.state as MaterialChipState, home: m.home }))
      .sort((a, b) => MATERIAL_KEYS.indexOf(a.key) - MATERIAL_KEYS.indexOf(b.key));
  }
  return { row: chips.length >= 2, chips };
}

export type { MaterialRowState };

/**
 * The length each recording's clocks are written by: the thread's (main's, for every material of a session with several) and this tab's own
 * from its reader, which is the more recent for it. A material with none known is left out — its clock is written without an hour form
 * only where nothing is known, never by another material's length. A tab whose key is not known yet is the first material's.
 */
export function clockLengths(materials: readonly Pick<SessionMaterial, 'key' | 'durationMs'>[], own: { key: MaterialKey | null; durationMs: number }): Map<MaterialKey, number> {
  const lengths = new Map<MaterialKey, number>();
  for (const m of materials) if (m.durationMs !== undefined && m.durationMs !== null && m.durationMs > 0) lengths.set(m.key, m.durationMs);
  if (own.durationMs > 0) lengths.set(own.key ?? 'A', own.durationMs);
  return lengths;
}
