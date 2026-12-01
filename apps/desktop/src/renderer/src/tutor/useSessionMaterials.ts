import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LibraryItem, MaterialKey } from '@learn/domain';
import { useItem, useItems } from '../data/queries';
import { useReaderScope } from '../viewers/readerScope';
import { useDurationMs } from './material';
import { clockLengths, materialChips, pickerSession, type MaterialChip, type PickerSession } from './sessionMaterials';
import { useTutorTab } from './tutorStore';
import { threadQuery } from './useSessionThread';

/**
 * The materials of the tab's session as the composer's two parts read them (spec 5): the picker's session (what it has, to name the rows it
 * cannot take) and the row's chips. A new empty session has no thread: its home is the tab's item and its other materials are the pending ones.
 * Nothing until the tab's item is read.
 */
export function useSessionMaterials(): { items: readonly LibraryItem[]; session: PickerSession | null; chips: readonly MaterialChip[]; row: boolean; ownItemId: string; multi: boolean; keyOf(itemId: string): MaterialKey | null; lengthOf(itemId: string): number } {
  const scope = useReaderScope();
  const conversationId = useTutorTab((s) => s.conversationId);
  const pending = useTutorTab((s) => s.pendingMaterials);
  const home = useItem(scope.id).data;
  const items = useItems().data;
  const durationMs = useDurationMs();
  const thread = useQuery({ ...threadQuery(conversationId), enabled: conversationId !== null }).data ?? null;
  return useMemo(() => {
    const list = items ?? [];
    const none = { multi: false, keyOf: () => null, lengthOf: () => 0 };
    if (home === undefined || (conversationId !== null && thread === null)) return { items: list, session: null, chips: [], row: false, ownItemId: scope.id, ...none };
    const tabItem = { id: home.id, title: home.title, type: home.type, revisionId: home.revisionId };
    const { chips, row } = materialChips(thread, tabItem, pending, list);
    // The letters show once the session has ever had two materials (a removed one keeps its key), and a clock of another material is
    // written by that material's own length (this tab's from its reader).
    const keyed = new Map(chips.flatMap((c) => (c.itemId === null ? [] : [[c.itemId, c.key] as const])));
    const lengths = clockLengths(thread?.materials ?? [], { key: keyed.get(scope.id) ?? null, durationMs });
    const multi = row || (thread?.materials.length ?? 0) >= 2;
    return {
      items: list,
      session: pickerSession(thread, tabItem, pending),
      chips,
      row,
      ownItemId: scope.id,
      multi,
      keyOf: (itemId) => keyed.get(itemId) ?? null,
      lengthOf: (itemId) => (itemId === scope.id ? durationMs : (lengths.get(keyed.get(itemId) ?? 'A') ?? 0)),
    };
  }, [items, home, thread, conversationId, pending, scope.id, durationMs]);
}
