import type { AddProposalInput, ConversationsRepository } from '@learn/db';
import { LearnError, TUTOR_LIMITS, checkCitations, citeToken, parseProposalAt, timeCiteToken, type ProposalBody, type ProposalView } from '@learn/domain';
import { scopeCiteMaterials } from './facts';
import { tutorLog } from './log';
import { placeOfVerified, type PlaceMaterial } from './places';
import { guardToolArgs, materialOfArgs, type AcpScope, type ScopeMaterial } from './scope';
import { SAY, TOOL_INPUTS, failed, itemOf, provenance, row, several, type Built, type ToolCallResult, type ToolDeps } from './tools';

export interface ProposeDeps {
  tools: Pick<ToolDeps, 'text' | 'now'>;
  conversations(): Pick<ConversationsRepository, 'readUnits' | 'proposals' | 'addProposal'>;
  nowIso(): string;
}

export interface ProposeResult extends ToolCallResult { proposal: ProposalView | null }

/** The material a place is stamped with, as the scope holds it. */
const placeMaterialOf = (sm: ScopeMaterial): PlaceMaterial => {
  const m = sm.material;
  return m.kind === 'pdf' ? { revisionId: sm.revisionId, kind: 'pdf' } : { revisionId: sm.revisionId, kind: 'time', media: m.media, durationMs: m.durationMs };
};

/** The text, the question and the answer as they are kept: NFC and trimmed; null when one of them is left empty. */
function bodyOf(args: { kind: 'note' | 'check'; text?: string | undefined; question?: string | undefined; answer?: string | undefined }): ProposalBody | null {
  const clean = (s: string | undefined): string => (s ?? '').normalize('NFC').trim();
  if (args.kind === 'note') {
    const text = clean(args.text);
    return text === '' ? null : { text };
  }
  const question = clean(args.question);
  const answer = clean(args.answer);
  return question === '' || answer === '' ? null : { question, answer };
}

/**
 * Spec 13.2, synchronous (P-20): no await lies between the checks and the write. In order: a question being answered; arguments that read
 * and an `at` that is one cite token; the material (the token's key, else `material`, `item`, A); the place verified against this answer's
 * reads alone, as its cites are; four proposals an answer; a text that is not blank. Then one proposal row on the place's shared anchor,
 * placed by placeOfVerified as the answer's cites are. Every call with an answer to put it on has its record, refusals and failures too.
 */
export function callPropose(scope: AcpScope, rawArgs: unknown, deps: ProposeDeps): ProposeResult {
  const turn = scope.activeTurn;
  if (turn === null) return { isError: true, text: SAY.outside, envelope: null, read: null, proposal: null };
  const started = deps.tools.now();
  const messageId = turn.tutorMessageId;
  const current = (): boolean => scope.activeTurn?.tutorMessageId === messageId;
  // The question ended while the call ran: nothing is kept or recorded.
  const ended = (): ProposeResult => ({ isError: true, text: SAY.ended, envelope: null, read: null, proposal: null });
  const result = (b: Built, proposal: ProposalView | null): ProposeResult =>
    ({ isError: b.isError, text: b.text, envelope: b.envelope, read: { tool: 'propose', ...b.row, ms: Math.max(0, Math.round(deps.tools.now() - started)) }, proposal });
  const finish = (b: Built): ProposeResult => (current() ? result(b, null) : ended());
  const badArgs = (text: string = SAY.badArgs): ProposeResult => finish(failed(text, row('failed', null, 'BAD_ARGS')));

  const parsed = TOOL_INPUTS.propose.safeParse(rawArgs === undefined ? {} : rawArgs);
  if (!parsed.success) return badArgs();
  const args = parsed.data;
  const at = parseProposalAt(args.at);
  if (at === null) return badArgs(SAY.proposeAt);

  // A key the token writes is the material; `material` may only say it again. A token without one is of the material the call names.
  const keyed = at.keyed ? at.cite.key : undefined;
  if (keyed !== undefined && args.material !== undefined && args.material !== keyed) return badArgs();
  const material = keyed ?? args.material;
  const named = { ...(material === undefined ? {} : { material }), ...(args.item === undefined ? {} : { item: args.item }) };
  const verdict = guardToolArgs(scope, 'propose', named);
  if (!verdict.ok) {
    if (verdict.code === 'BAD_ARGS') return badArgs();
    return finish(failed(verdict.text ?? SAY.outside, row('refused', materialOfArgs(scope, named), 'OUT_OF_SCOPE')));
  }
  const sm = verdict.material;
  if (sm === null) return finish(failed(SAY.outside, row('refused', null, 'OUT_OF_SCOPE')));

  // The token checked is the place in the material it was resolved to, its key written out, so the check reads it as nothing else.
  const cite = at.cite;
  const durationMs = sm.material.kind === 'time' ? sm.material.durationMs : null;
  const token = cite.kind === 'page' ? citeToken(cite.pageIndex, { key: sm.key, para: cite.para }) : timeCiteToken(cite.atMs, durationMs ?? cite.atMs, sm.key);
  const conversations = deps.conversations();
  const check = checkCitations(token, conversations.readUnits(messageId), scopeCiteMaterials(scope, deps.tools.text));
  const verified = check.verified[0];
  const place = verified === undefined ? null
    : placeOfVerified(verified, placeMaterialOf(sm), (pageIndex, para) => deps.tools.text.paragraphs(sm.sha256, pageIndex)[para]?.id ?? null);
  if (place === null) return finish(failed(SAY.unverifiedPlace(args.at.trim()), row('refused', sm, 'UNVERIFIED_PLACE')));

  const budget = (): ProposeResult => finish(failed(SAY.proposalBudget, row('refused', sm, 'PROPOSAL_BUDGET')));
  if (conversations.proposals(messageId).length >= TUTOR_LIMITS.proposalsPerTurn) return budget();

  const body = bodyOf(args);
  if (body === null) return badArgs();
  if (!current()) return ended();

  // The place and its anchor carry the same page, or the same cue's start and end: the repository refuses them apart.
  const input: AddProposalInput = place.kind === 'page'
    ? {
      messageId, kind: args.kind, key: sm.key, label: place.label, body,
      place: { kind: 'page', pageIndex: place.pageIndex, para: place.para, chunkId: place.chunkId }, anchor: { kind: 'page', revisionId: place.revisionId, pageIndex: place.pageIndex },
    }
    : {
      messageId, kind: args.kind, key: sm.key, label: place.label, body,
      place: { kind: 'time', atMs: place.atMs, startMs: place.startMs, endMs: place.endMs },
      anchor: { kind: 'time', media: place.media, revisionId: place.revisionId, startMs: place.startMs, endMs: place.endMs },
    };
  let added: ReturnType<typeof conversations.addProposal>;
  try {
    added = conversations.addProposal(input, deps.nowIso());
  } catch (e) {
    // The answer is no longer one being written: as for any call whose question ended, nothing is left.
    if (e instanceof LearnError && e.code === 'NOT_FOUND') {
      tutorLog('propose-not-kept', { code: e.code });
      return ended();
    }
    // The session's material no longer fits the place (taken out for good, or not the file the scope read): the agent is told, as for a material outside.
    if (e instanceof LearnError && e.code === 'VALIDATION_FAILED') {
      tutorLog('propose-misfit');
      return finish(failed(SAY.outside, row('refused', sm, 'OUT_OF_SCOPE')));
    }
    // Anything else (a database error) is no answer for the agent to act on: the server answers it as an internal error, as for a read.
    throw e;
  }
  if (!added.ok) return budget();

  const view = added.view;
  const n = view.ordinal + 1;
  const where = place.kind === 'page' ? `page ${place.pageIndex + 1}${place.para === null ? '' : ` ¶${place.para + 1}`}` : place.label;
  const what = `${args.kind === 'note' ? 'a note' : 'a check question'} on ${several(scope) ? `material ${sm.key}, ` : ''}${where}`;
  const chars = 'text' in body ? body.text.length : body.question.length + body.answer.length;
  // Written: the card is the answer's now, so the result says so whatever happens next.
  return result({
    isError: false,
    text: SAY.proposed(what, n),
    envelope: {
      tool: 'propose', item: itemOf(scope, sm), proposal: { n, kind: args.kind, label: place.label },
      returned: 1, total: 1, limited: false, next: null, provenance: provenance(sm, deps.tools),
    },
    row: row('ok', sm, null, { chars }),
  }, view);
}
