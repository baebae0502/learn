import { api } from '../api';
import { readerScopes } from '../viewers/readerScope';

/**
 * Spec 5.3: a material taken out of a session is no longer a tab's own, so the tab that showed that session goes to a new empty session
 * (the way T1a 8.8's NOT_FOUND takes a tab off a session it cannot read). Which tab it is comes from the session as main has it now: an open
 * tab showing the session whose item is the session's removed material. A material in the trash or deleted is still the session's.
 */
export async function leaveRemovedMaterialTabs(conversationId: string): Promise<void> {
  const showing = readerScopes.ids().flatMap((id) => {
    const scope = readerScopes.peek(id);
    return scope?.tutor.getState().conversationId === conversationId ? [scope] : [];
  });
  if (showing.length === 0) return;
  try {
    const r = await api().sessions.get({ conversationId });
    if (!r.ok) return;
    const removed = new Set(r.data.materials.flatMap((m) => (m.state === 'removed' && m.itemId !== null ? [m.itemId] : [])));
    for (const scope of showing) {
      const tab = scope.tutor.getState();
      // Read again: the tab may have gone to another session while the read was out.
      if (removed.has(scope.id) && tab.conversationId === conversationId) tab.setConversation(null);
    }
  } catch {
    console.warn('[tutor] removed material not checked: INTERNAL');
  }
}
