import { useEffect } from 'react';
import type { SessionThread } from '@learn/domain';
import { keys, useItem } from '../data/queries';
import { queryClient } from '../data/query-client';
import { attachableSelection } from '../viewers/pdf/selectionAnchor';
import { useReaderScope, type ReaderScope } from '../viewers/readerScope';
import { basketKeyOf, basketStore } from './basketStore';
import { questionOnTheWay } from './useSend';

/**
 * Whether this tab's material is one the session it shows may be asked about (spec 3.3): a session read in this window that does not
 * hold the item as an active material (the tab is of a material that was taken out) takes no passage from it. A session not read yet,
 * and a new empty one, are the tab's own.
 */
export function materialInSession(scope: ReaderScope): boolean {
  const conversationId = scope.tutor.getState().conversationId;
  if (conversationId === null) return true;
  const thread = queryClient.getQueryData<SessionThread>(keys.sessionThread(conversationId));
  return thread === undefined || thread.materials.some((m) => m.itemId === scope.id && m.state === 'active');
}

/**
 * The rules useAttachSelection follows, apart from React: every new selection range of the tab's reader (a pointer's at once, a
 * keyboard's after 300 ms) is made into an attachable passage and added to the basket of the session the tab shows — one overlapping
 * the last passage of its page is that passage grown, the same one again does nothing (basketAdd); when several are being made, the
 * latest wins. A range that goes leaves the basket as it is. While the tab's question waits for another answer or is on its way, the
 * basket is part of it: a selection made then is not taken, then or later — the reader selects again. A passage the basket refuses
 * says why in the composer's one line. Answers the unsubscribe.
 */
export function watchSelections(scope: ReaderScope, revisionId: string, make: typeof attachableSelection = attachableSelection): () => void {
  const held = () => scope.tutor.getState().waiting !== null || questionOnTheWay(scope.id);
  let last = 0;
  const stop = scope.selection.subscribe((now, before) => {
    const range = now.range;
    if (range === before.range || range === null || held() || !materialInSession(scope)) return;
    const handle = scope.reader.getState().handle;
    const doc = handle?.document() ?? null;
    const viewer = handle?.viewer() ?? null;
    if (doc === null || viewer === null) return;
    const mine = ++last;
    make({ doc, viewer, revisionId, range }).then(
      (sel) => {
        if (mine !== last || sel === null || held() || !materialInSession(scope)) return;
        const tab = scope.tutor.getState();
        const result = basketStore.getState().add(basketKeyOf(tab.conversationId, scope.id), { id: crypto.randomUUID(), itemId: scope.id, question: null, kind: 'text', sel });
        if (result === 'full' || result === 'images' || result === 'chars') tab.refuse(result);
      },
      (e: unknown) => console.warn(`[tutor] selection not attached: ${(e as Error)?.name ?? 'Error'}`),
    );
  });
  return () => {
    last += 1;
    stop();
  };
}

/** While the composer can be seen (spec 8.4), the reader's selections go into the session's basket (watchSelections). */
export function useAttachSelection(visible: boolean): void {
  const scope = useReaderScope();
  const revisionId = useItem(scope.id).data?.revisionId ?? null;
  useEffect(() => {
    if (!visible || revisionId === null) return;
    return watchSelections(scope, revisionId);
  }, [visible, scope, revisionId]);
}
