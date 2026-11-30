import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LibraryItem } from '@learn/domain';
import { useItem, useItems } from '../data/queries';
import { useReaderScope } from '../viewers/readerScope';
import { materialChips, pickerSession, type MaterialChip, type PickerSession } from './sessionMaterials';
import { useTutorTab } from './tutorStore';
import { threadQuery } from './useSessionThread';

/**
 * The materials of the tab's session as the composer's two parts read them (spec 5): the picker's session (what it has, to name the rows it
 * cannot take) and the row's chips. A new empty session has no thread: its home is the tab's item and its other materials are the pending ones.
 * Nothing until the tab's item is read.
 */
export function useSessionMaterials(): { items: readonly LibraryItem[]; session: PickerSession | null; chips: readonly MaterialChip[]; row: boolean; ownItemId: string } {
  const scope = useReaderScope();
  const conversationId = useTutorTab((s) => s.conversationId);
  const pending = useTutorTab((s) => s.pendingMaterials);
  const home = useItem(scope.id).data;
  const items = useItems().data;
  const thread = useQuery({ ...threadQuery(conversationId), enabled: conversationId !== null }).data ?? null;
  return useMemo(() => {
    const list = items ?? [];
    if (home === undefined || (conversationId !== null && thread === null)) return { items: list, session: null, chips: [], row: false, ownItemId: scope.id };
    const tabItem = { id: home.id, title: home.title, type: home.type, revisionId: home.revisionId };
    const { chips, row } = materialChips(thread, tabItem, pending, list);
    return { items: list, session: pickerSession(thread, tabItem, pending), chips, row, ownItemId: scope.id };
  }, [items, home, thread, conversationId, pending, scope.id]);
}
