import type { Supervisor } from './agents/supervisor';

const LOOK_MS = 25;
const lookAgain = () => new Promise<void>((resolve) => setTimeout(resolve, LOOK_MS));

/**
 * E2E (the tutorFakeScript hook), after the fake's next script was set: no fake started with the script before it is left to answer the
 * next question. A fake that is idle is closed. One still starting — the composer's focus warms one, and on the Mac runner its start
 * outlasted the test's next steps (run 47842265195) — or still closing is waited for: closed once it is ready, gone once its group has
 * ended. A fake answering, and another agent, are left as they are. Resolves when none of them is left; the supervisor's own time limits
 * end every start and close, so the wait ends too.
 */
export async function closeFakeAhead(
  supervisor: Pick<Supervisor, 'current' | 'processes' | 'close'>,
  onError: (e: unknown) => void,
  pause: () => Promise<void> = lookAgain,
): Promise<void> {
  for (;;) {
    const live = supervisor.current();
    if (live !== null) {
      if (live.agent !== 'fake' || live.streaming) return;
      await supervisor.close().catch(onError);
    } else if (supervisor.processes().count === 0) {
      return;
    } else {
      await pause();
    }
  }
}
