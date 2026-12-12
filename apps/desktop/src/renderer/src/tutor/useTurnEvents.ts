import { pageReadsOf, type SessionsChanged, type SessionThread, type TutorTurnEvent } from '@learn/domain';
import { api } from '../api';
import { keys } from '../data/queries';
import { queryClient } from '../data/query-client';
import { useLearnEvent } from '../events';
import { readerScopes } from '../viewers/readerScope';
import { basketStore, inactiveItems } from './basketStore';
import { withProposal } from './proposalState';
import { leaveRemovedMaterialTabs } from './removedMaterial';
import { turnFailed, turnSettled } from './useSend';
import { startsLive, type LiveTurn } from './useSessionThread';

/**
 * The live answer after one notice of it: text appended, a tool shown while it runs and kept once recorded — its pages then
 * count as verified so far (spec 7) —, a proposal in its ordinal's place (its card stands at once, spec 13.5). A notice of another answer starts that one. The end (done, failed) changes nothing here:
 * the thread read again then takes over.
 */
export function applyTurnEvent(live: LiveTurn | null, e: TutorTurnEvent): LiveTurn | null {
  if (e.kind === 'done' || e.kind === 'failed') return live;
  const base: LiveTurn = live?.tutorMessageId === e.messageId ? live : { tutorMessageId: e.messageId, text: '', tools: [], running: null, readSoFar: [], proposals: [] };
  if (e.kind === 'text') return { ...base, text: base.text + e.append };
  if (e.kind === 'proposal') return { ...base, proposals: withProposal(base.proposals, e.proposal) };
  if (e.running) return { ...base, running: e.chip };
  const tools = [...base.tools, e.chip];
  return { ...base, tools, running: null, readSoFar: pageReadsOf(tools) };
}

/**
 * The session a question made, from main's notice: a `created` notice of one item and one session. A notice of several (the test
 * hook that seeds sessions) names no question's session.
 */
export function createdSession(c: SessionsChanged): { itemId: string; conversationId: string } | null {
  if (c.reason !== 'created' || c.itemIds.length !== 1 || c.conversationIds.length !== 1) return null;
  return { itemId: c.itemIds[0]!, conversationId: c.conversationIds[0]! };
}

/** The tutor stores of every open tab that shows this session: the tab of its home and the tabs of its other materials may show it together. */
function tabsShowing(conversationId: string) {
  const shown = [];
  for (const id of readerScopes.ids()) {
    const tutor = readerScopes.peek(id)?.tutor;
    if (tutor?.getState().conversationId === conversationId) shown.push(tutor);
  }
  return shown;
}

/**
 * One notice of an answer, for the tab that shows its session (useTurnEvents). An answer that ended has its thread read again. One that
 * failed before any answer is remembered as dropped, with its code, and its live turn goes: its rows may be gone, and no stored copy
 * would end it. A failure goes to the tab that sent its turn (what it gives back, what it says); an end lets go of the turn sent.
 */
export function hearTurn(e: TutorTurnEvent): void {
  if (e.kind === 'done' || e.kind === 'failed') {
    const dropped = e.kind === 'failed' && e.phase === 'before' ? e : null;
    if (dropped !== null) {
      for (const tab of tabsShowing(dropped.conversationId)) {
        tab.getState().noteDropped(dropped.messageId, dropped.code);
        if (tab.getState().live?.tutorMessageId === e.messageId) tab.getState().setLive(null);
      }
    }
    if (e.kind === 'failed') turnFailed(e);
    else {
      turnSettled(e.messageId);
      // What main judged of its cites goes into the thread already read, so the notice is there before the read that follows brings it.
      queryClient.setQueryData<SessionThread>(keys.sessionThread(e.conversationId), (old) => old && { ...old, messages: old.messages.map((m) => (m.id === e.messageId ? { ...m, unverified: e.unverified } : m)) });
    }
    void queryClient.invalidateQueries({ queryKey: keys.sessionThread(e.conversationId) });
    return;
  }
  for (const tab of tabsShowing(e.conversationId)) {
    const { live, setLive } = tab.getState();
    if (live?.tutorMessageId !== e.messageId) {
      const stored = queryClient.getQueryData<SessionThread>(keys.sessionThread(e.conversationId));
      // An answer heard from its middle (a reload, a session shown again) stays the stored one's, read again every 2 s.
      if (!startsLive(stored, e.messageId)) continue;
      // A new turn of a session already read (another question, a resend): its rows are read, so its bubbles are drawn.
      if (stored !== undefined && !stored.messages.some((m) => m.id === e.messageId)) void queryClient.invalidateQueries({ queryKey: keys.sessionThread(e.conversationId) });
    }
    setLive(applyTurnEvent(live, e));
  }
}

/**
 * Once per window (MainWindow): what main says about answers goes to the tab that shows their session, whether or not its panel is on
 * screen, so a panel shown later has the whole answer. An answer that ended has its thread read again (with its sources). A new
 * session main created for an item is the one that item's tab shows if the tab was on a new empty session: its question made it.
 */
export function useTurnEvents(): void {
  useLearnEvent('tutor:turn', hearTurn);
  useLearnEvent('sessions:changed', (c) => {
    const made = createdSession(c);
    if (made === null) return;
    const tutor = readerScopes.peek(made.itemId)?.tutor;
    if (tutor !== undefined && tutor.getState().conversationId === null) tutor.getState().setConversation(made.conversationId);
  });
  // A deleted session takes its basket with it; a material taken out of a session takes its passages out of that session's basket.
  useLearnEvent('sessions:changed', (c) => {
    if (c.reason === 'deleted') for (const id of c.conversationIds) basketStore.getState().dropKey(id);
    if (c.reason === 'materials') {
      for (const id of c.conversationIds) {
        void dropInactiveMaterials(id);
        void leaveRemovedMaterialTabs(id);
      }
    }
  });
  // A trashed or deleted material can be sent from no basket.
  useLearnEvent('libraryChanged', (c) => {
    if (c.reason === 'trash' || c.reason === 'purge') for (const id of c.itemIds ?? []) basketStore.getState().dropItem(id);
  });
}

/** The session's materials as main has them now: the basket's passages of one that is not active any more go (a session gone altogether, its whole basket). */
async function dropInactiveMaterials(conversationId: string): Promise<void> {
  const held = basketStore.getState().baskets[conversationId];
  if (held === undefined) return;
  try {
    const r = await api().sessions.get({ conversationId });
    if (!r.ok) {
      if (r.code === 'NOT_FOUND') basketStore.getState().dropKey(conversationId);
      return;
    }
    for (const itemId of inactiveItems(basketStore.getState().baskets[conversationId] ?? [], r.data.materials)) basketStore.getState().dropItem(itemId, conversationId);
  } catch {
    console.warn('[tutor] basket not checked: INTERNAL');
  }
}
