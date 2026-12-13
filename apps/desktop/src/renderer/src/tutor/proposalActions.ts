import type { ProposalView, Result, SessionThread, TutorProposalInput } from '@learn/domain';
import { api } from '../api';
import { keys } from '../data/queries';
import { queryClient } from '../data/query-client';
import { t } from '../strings';
import { showToast } from '../ui/toasts';
import { patchProposal } from './proposalState';

/**
 * tutor:proposal from a card (spec 13.6): accept, dismiss or restore. Done — main's view of the proposal goes into the thread already read, so the
 * card becomes its line at once; a read of the thread still on its way began before the decision and is dropped, and the thread is read again.
 * VERSION_CONFLICT — decided elsewhere (another window, a press that came twice): the thread is read again and shows what main has, with nothing
 * said. Any other failure — one error toast with main's words, and the thread read again too: a refusal says the card no longer stands as drawn
 * (its material trashed, taken out or deleted, the answer sent again), and the card shows main's state — its save off with the reason — rather
 * than a save that fails the same way at every press.
 */
export async function decide(conversationId: string, input: TutorProposalInput): Promise<'ok' | 'conflict' | 'failed'> {
  const queryKey = keys.sessionThread(conversationId);
  let r: Result<ProposalView>;
  try {
    r = await api().tutor.proposal(input);
  } catch (e) {
    showToast({ kind: 'error', title: e instanceof Error && e.message !== '' ? e.message : t.toast.actionFailed, testId: 'proposal-failed' });
    void queryClient.invalidateQueries({ queryKey });
    return 'failed';
  }
  if (r.ok) {
    const view = r.data;
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<SessionThread>(queryKey, (old) => old && patchProposal(old, input.messageId, view));
    void queryClient.invalidateQueries({ queryKey });
    return 'ok';
  }
  if (r.code === 'VERSION_CONFLICT') {
    void queryClient.invalidateQueries({ queryKey });
    return 'conflict';
  }
  console.warn(`[tutor] proposal ${input.action} refused: ${r.code}`);
  showToast({ kind: 'error', title: r.message, testId: 'proposal-failed' });
  void queryClient.invalidateQueries({ queryKey });
  return 'failed';
}
