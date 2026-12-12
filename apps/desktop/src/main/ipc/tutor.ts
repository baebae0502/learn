import { performance } from 'node:perf_hooks';
import { BrowserWindow } from 'electron';
import {
  Channels, annotationColorSchema, DEFAULT_ANNOTATION_COLOR, LearnError, newId, nowIso, toLearnError, tutorAgentsInput, tutorAskInput, tutorChooseAgentInput, tutorConsentInput, tutorProposalInput, tutorRetryInput, tutorStopInput, tutorViewInput, tutorWarmInput,
} from '@learn/domain';
import { sendEvent } from '../events';
import { mainStrings } from '../strings';
import type { TutorService } from '../tutor/service';
import type { Handle, IpcDeps } from './register';

/** The tutor (spec 12): every channel is the main window's (channel-kinds.ts); the service exists once the library is open. */
export function registerTutorIpc(handle: Handle, deps: IpcDeps): void {
  const tutor = (): TutorService => {
    if (!deps.tutor) throw new LearnError('LIBRARY_UNAVAILABLE', mainStrings.library.unavailable);
    return deps.tutor;
  };
  handle(Channels.tutor.consent, tutorConsentInput, () => tutor().consent());
  handle(Channels.tutor.agents, tutorAgentsInput, (input) => tutor().agents(input));
  handle(Channels.tutor.chooseAgent, tutorChooseAgentInput, ({ agent }) => tutor().chooseAgent(agent));
  handle(Channels.tutor.view, tutorViewInput, ({ view }) => tutor().view(view));
  handle(Channels.tutor.warm, tutorWarmInput, (input) => tutor().warm(input));
  handle(Channels.tutor.ask, tutorAskInput, (input) => tutor().ask(input));
  handle(Channels.tutor.stop, tutorStopInput, ({ messageId }) => tutor().stop(messageId));
  handle(Channels.tutor.resend, tutorRetryInput, (input) => tutor().resend(input));
  handle(Channels.tutor.reground, tutorRetryInput, (input) => tutor().reground(input));

  // Accept, dismiss or restore a proposal (spec 13.6): one transaction in storage; an accept is main's write, so every window — the sender too — reads the item's notes again.
  handle(Channels.tutor.proposal, tutorProposalInput, (input) => {
    const started = performance.now();
    const ms = () => Math.round(performance.now() - started);
    const ctx = deps.getContext();
    try {
      const { view, changed } = ctx.conversations.decideProposal(input, { color: annotationColorSchema.catch(DEFAULT_ANNOTATION_COLOR).parse(ctx.settings.get('annotations.color')), newId, now: nowIso() });
      console.log(`[tutor] proposal ${input.action} ok ordinal=${input.ordinal} ms=${ms()}`);
      if (changed) {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) sendEvent(win.webContents, 'annotations:changed', { itemId: changed.itemId, reason: 'accepted', ids: changed.ids });
        }
      }
      return view;
    } catch (e) {
      console.log(`[tutor] proposal ${input.action} failed code=${toLearnError(e).code} ordinal=${input.ordinal} ms=${ms()}`);
      throw e;
    }
  });
}
