import type { ToolChip, TutorTool, TutorTurnEvent } from '@learn/domain';
import type { ConversationsRepository } from '@learn/db';
import { codeOf, tutorLog } from './log';
import { callPropose } from './propose';
import type { AcpScope } from './scope';
import { callTool, type ToolCallResult, type ToolDeps } from './tools';

export interface TutorCallDeps {
  deps: ToolDeps;
  conversations(): Pick<ConversationsRepository, 'addToolRead' | 'readUnits' | 'proposals' | 'addProposal'>;
  emitTurn(e: TutorTurnEvent): void;
  now(): string;
}

/**
 * Learn's MCP server calls a tool through this. The read is kept on the answer of the question that was being answered
 * when the call came in; callTool says (read: null) when that question ended before the result was ready, and then
 * nothing is kept. The main window sees the chip running, then the chip as it was recorded. propose goes to callPropose:
 * it runs at once, so it has no running chip, and a proposal it wrote is told after its chip.
 */
export function createTutorCall(d: TutorCallDeps): (scope: AcpScope, name: TutorTool, args: unknown) => Promise<ToolCallResult> {
  return async (scope, name, args) => {
    const turn = scope.activeTurn;
    const emit = (e: TutorTurnEvent) => {
      try {
        d.emitTurn(e);
      } catch (err) {
        tutorLog('emit-failed', { code: codeOf(err) });
      }
    };
    const tell = (chip: ToolChip, running: boolean) => {
      if (turn !== null) emit({ conversationId: scope.conversationId, messageId: turn.tutorMessageId, kind: 'tool', chip, running });
    };
    /** The record on the answer, then its chip told; neither when the question ended first or the answer's row went. */
    const record = (r: ToolCallResult): void => {
      if (r.read === null || turn === null) return;
      let chip: ToolChip;
      try {
        chip = d.conversations().addToolRead(turn.tutorMessageId, r.read, d.now());
      } catch (e) {
        // The answer's row went (a quit, a failure before the answer): the agent still gets its pages.
        tutorLog('tool-read-failed', { code: codeOf(e) });
        return;
      }
      tell(chip, false);
    };

    if (name === 'propose') {
      const { proposal, ...r } = callPropose(scope, args, { tools: d.deps, conversations: d.conversations, nowIso: d.now });
      record(r);
      if (proposal !== null && turn !== null) emit({ conversationId: scope.conversationId, messageId: turn.tutorMessageId, kind: 'proposal', proposal });
      return r;
    }
    const r = await callTool(scope, name, args, d.deps, (chip) => tell(chip, true));
    record(r);
    return r;
  };
}
