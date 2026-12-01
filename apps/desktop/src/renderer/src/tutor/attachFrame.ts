import type { ReaderScope } from '../viewers/readerScope';
import { basketKeyOf, basketStore } from './basketStore';
import { materialInSession } from './watchSelections';
import { questionOnTheWay } from './useSend';
import { answerComingIn } from './useSessionThread';

/**
 * ⇧⌘A and the composer's button (spec 9.1, 3.5): the tutor is shown, the video's own picture is taken and joins the session's basket — a
 * new one is added after the others, never replacing one — and the composer takes the focus. While this tab's question waits, is on its way or has an answer coming,
 * nothing is done: that question's chip is already part of it. A picture that comes back after one of those began, or that the basket will not take (eight passages, four pictures), is let go. A capture
 * that fails (a tainted canvas, a picture too large, none yet) leaves the chip as it was and says so in one line.
 */
export async function attachFrame(scope: ReaderScope, showTutor: () => void): Promise<void> {
  const held = (): boolean => questionOnTheWay(scope.id) || scope.tutor.getState().waiting !== null || answerComingIn(scope) !== null;
  // A material taken out of the session shown cannot put a passage into its basket (spec 3.3, 3.5).
  if (held() || !materialInSession(scope)) return;
  showTutor();
  const handle = scope.video.getState().handle;
  if (handle === null) return;
  let frame: Awaited<ReturnType<typeof handle.captureFrame>>;
  try {
    frame = await handle.captureFrame();
  } catch (e) {
    console.warn(`[tutor] frame not attached: ${(e as Error | undefined)?.name ?? 'Error'}`);
    scope.tutor.getState().failFrame();
    return;
  }
  if (held() || !materialInSession(scope)) {
    URL.revokeObjectURL(frame.url);
    return;
  }
  const tab = scope.tutor.getState();
  // The basket lets go of a picture it refuses, so a refusal has no address left to revoke here.
  const result = basketStore.getState().add(basketKeyOf(tab.conversationId, scope.id), { id: crypto.randomUUID(), itemId: scope.id, question: null, kind: 'frame', frame });
  if (result === 'full' || result === 'images' || result === 'chars') tab.refuse(result);
  tab.focusComposer();
}
