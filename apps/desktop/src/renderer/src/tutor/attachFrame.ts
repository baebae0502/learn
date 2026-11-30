import type { ReaderScope } from '../viewers/readerScope';
import { questionOnTheWay } from './useSend';
import { answerComingIn } from './useSessionThread';

/**
 * ⇧⌘A and the composer's button (spec 9.1): the tutor is shown, the video's own picture is taken and becomes the tab's chip — a new one
 * replaces the one before — and the composer takes the focus. While this tab's question waits, is on its way or has an answer coming,
 * nothing is done: that question's chip is already part of it. A picture that comes back after one of those began is let go. A capture
 * that fails (a tainted canvas, a picture too large, none yet) leaves the chip as it was and says so in one line.
 */
export async function attachFrame(scope: ReaderScope, showTutor: () => void): Promise<void> {
  const held = (): boolean => questionOnTheWay(scope.id) || scope.tutor.getState().waiting !== null || answerComingIn(scope) !== null;
  if (held()) return;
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
  if (held()) {
    URL.revokeObjectURL(frame.url);
    return;
  }
  const tab = scope.tutor.getState();
  tab.setFrame(frame);
  tab.focusComposer();
}
