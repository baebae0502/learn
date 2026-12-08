import { LearnError, TUTOR_LIMITS, checkCitations, formatClock, type CiteMaterials, type ErrorCode, type MaterialKey, type SourceChip, type StopReason, type TimeMedia, type TutorTurnEvent, type UnverifiedCite } from '@learn/domain';
import type { ConversationsRepository, FinishTurnInput } from '@learn/db';
import { mainStrings } from '../strings';
import { timeLast } from '../perf';
import type { PromptBlock, PromptOutcome, SessionUpdate } from './acp/client';
import { RpcError } from './acp/jsonrpc';
import { isLoginRequired } from './agents/isolation';
import { tutorLog } from './log';

/**
 * What a finished answer's cites are checked against, and what each verified one is stamped with: `check` is the session's materials as
 * the check takes them, `of` the revision (and for a recording its media and length) of the material a key names now; null when it is gone.
 */
export interface TurnMaterials {
  check: CiteMaterials;
  of(key: MaterialKey): { revisionId: string; kind: 'pdf' } | { revisionId: string; kind: 'time'; media: TimeMedia; durationMs: number | null } | null;
}

export interface TurnInput {
  conversationId: string; tutorMessageId: string; userMessageId: string;
  /** Read when the answer is in, not before: a material trashed meanwhile is judged as it is then. */
  materials(): TurnMaterials;
  /** The stored paragraph a verified paragraph cite names (null: no row). */
  chunkOf(key: MaterialKey, pageIndex: number, para: number): number | null;
  /** The cites of a stored answer that main cannot vouch for, by the thread's own rule. */
  judge(text: string, sources: readonly SourceChip[]): UnverifiedCite[];
  blocks: PromptBlock[];
  /** What a failure before the answer does: a question or a reground drops its pair; a resend keeps the question and leaves a failed answer. */
  beforeAnswer: 'drop-pair' | 'keep-failed';
}

export interface TurnDeps {
  /** The backend's prompt for this ACP session. */
  prompt(blocks: TurnInput['blocks'], on: (u: SessionUpdate) => void): Promise<PromptOutcome>;
  /** Cancel and kill: 'always' after a lockdown, 'if-not-ended' after a stop, a timeout or the length limit. */
  interrupt(kill: 'always' | 'if-not-ended'): void;
  repo: Pick<ConversationsRepository, 'saveText' | 'finishTurn' | 'dropBeforeAnswer' | 'readUnits'>;
  emit(e: TutorTurnEvent): void;
  timers: { setTimer(fn: () => void, ms: number): unknown; clearTimer(id: unknown): void };
  now(): string;
  timeouts: { firstUpdateMs: number; betweenMs: number; turnMs: number };
  stopRequested(): boolean;
  /** The app is quitting: the turn writes and announces nothing, and the row stays streaming for the next start to mend. */
  shuttingDown(): boolean;
}

export type TurnEnd =
  | { phase: 'before'; code: ErrorCode; answered: false }
  | { phase: 'during' | 'end'; status: 'complete' | 'stopped' | 'failed'; code: ErrorCode | null; answered: boolean }
  | { phase: 'abandoned'; answered: boolean };

/** Claude's failure shapes (RESULTS 5.15): a lockdown first, then Learn's own codes, then -32000, then -32603 by its data, then by its message. */
export function classifyFailure(e: unknown, lockedDown: boolean): ErrorCode {
  if (lockedDown) return 'AGENT_LOCKDOWN';
  if (e instanceof LearnError) return e.code;
  if (isLoginRequired(e)) return 'AGENT_LOGIN';
  if (e instanceof RpcError && e.rpcCode === -32603 && typeof e.data === 'object' && e.data !== null && 'startupFailureReason' in e.data) return 'AGENT_START_FAILED';
  // A server_error, "process exited unexpectedly", -32002 "Resource not found" and any other error reply all mean the session is gone.
  return 'AGENT_EXITED';
}

/** Claude also streams its error message as an answer chunk before the error reply; the part at the end of the text that is that message goes. */
export function stripErrorTail(text: string, message: string): string {
  const trimmed = text.trimEnd();
  const bare = message.replace(/^Internal error: /, '');
  for (const m of [message, bare]) {
    if (m.trimEnd().length > 0 && trimmed.endsWith(m.trimEnd())) return trimmed.slice(0, trimmed.length - m.trimEnd().length).trimEnd();
  }
  return text;
}

/**
 * The sources a finished answer stores: its verified cites, each stamped with the revision of its own material and labelled (a page by
 * mainStrings, a paragraph with its page, a time by formatClock), and the cites left unverified for the renderer to judge.
 */
export function verifiedSources(text: string, repo: TurnDeps['repo'], tutorMessageId: string, m: TurnMaterials, chunkOf: TurnInput['chunkOf']):
  FinishTurnInput['verified'] {
  const check = timeLast('tutorCheck', () => checkCitations(text, repo.readUnits(tutorMessageId), m.check));
  const verified = check.verified.flatMap((v): FinishTurnInput['verified'] => {
    const material = m.of(v.key);
    if (material === null) return [];
    if (v.kind === 'page') {
      if (material.kind !== 'pdf') return [];
      return [{
        kind: 'page', key: v.key, revisionId: material.revisionId, pageIndex: v.pageIndex, para: v.para,
        chunkId: v.para === null ? null : chunkOf(v.key, v.pageIndex, v.para),
        label: v.para === null ? mainStrings.tutor.pageLabel(v.pageIndex + 1) : mainStrings.tutor.paragraphLabel(v.pageIndex + 1, v.para + 1),
      }];
    }
    if (material.kind !== 'time') return [];
    return [{ kind: 'time', key: v.key, revisionId: material.revisionId, media: material.media, atMs: v.atMs, startMs: v.cue.startMs, endMs: v.cue.endMs, label: formatClock(v.atMs, material.durationMs ?? v.atMs) }];
  });
  return verified;
}

/** What separates text that ends here from a new paragraph: nothing when it already ends one, the rest of the blank line otherwise. */
const paragraphBreak = (before: string): string => (before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n');

type TurnEvent = TutorTurnEvent extends infer E ? (E extends unknown ? Omit<E, 'conversationId' | 'messageId'> : never) : never;

type Reason = 'lockdown' | 'timeout' | 'too-long' | 'stopped' | 'error' | 'ok';

export async function runTurn(d: TurnDeps, t: TurnInput): Promise<TurnEnd> {
  const ids = { conversationId: t.conversationId, messageId: t.tutorMessageId };
  const timerIds = new Set<unknown>();
  const arm = (fn: () => void, ms: number): unknown => { const id = d.timers.setTimer(fn, ms); timerIds.add(id); return id; };
  const disarm = (id: unknown): void => { if (id !== null) { d.timers.clearTimer(id); timerIds.delete(id); } };
  const emit = (e: TurnEvent): void => {
    if (!d.shuttingDown()) d.emit({ ...ids, ...e });
  };

  let text = '';
  let pending = '';
  let savedLen = 0;
  let anyUpdate = false;
  let toolSeen = false;
  /** A new tool call came after some text: the next text starts a paragraph of its own (Claude narrates before a tool, then answers). */
  let toolAfterText = false;
  /** The tool calls of this turn so far: a later update of one (its completion) is not a new call, and breaks no text. */
  const calls = new Set<string>();
  let sawForeignTool = false;
  let timedOut = false;
  let failed = false;
  let saveFailed = false;
  let tooLong = false;
  let ended = false;
  let batchTimer: unknown = null;
  let saveTimer: unknown = null;
  let updateTimer: unknown = null;
  let turnTimer: unknown = null;

  const flush = (): void => {
    disarm(batchTimer); batchTimer = null;
    if (pending === '') return;
    const append = pending;
    pending = '';
    emit({ kind: 'text', append });
  };
  const save = (): void => {
    disarm(saveTimer); saveTimer = null;
    if (d.shuttingDown() || text.length === savedLen) return;
    try {
      d.repo.saveText(t.tutorMessageId, text);
      savedLen = text.length;
      saveFailed = false;
    } catch (e) {
      // A partial save is only a safety net; the end writes the text again and throws if the row is truly gone. One log line, then the next tick tries again.
      if (!saveFailed) tutorLog('save-failed', { code: e instanceof LearnError ? e.code : 'UNKNOWN' });
      saveFailed = true;
    }
  };
  const timeout = (): void => {
    // The first cause wins: a stop, a length cut or a lockdown already decided the end, and a clock in its grace must not change it.
    if (ended || timedOut || tooLong || sawForeignTool || d.stopRequested()) return;
    timedOut = true;
    d.interrupt('if-not-ended');
  };
  const restartUpdateClock = (ms: number): void => { disarm(updateTimer); updateTimer = arm(timeout, ms); };
  const clearAll = (): void => { for (const id of timerIds) d.timers.clearTimer(id); timerIds.clear(); };

  const on = (u: SessionUpdate): void => {
    if (ended) return;
    anyUpdate = true;
    restartUpdateClock(d.timeouts.betweenMs);
    if (u.kind === 'activity') return;
    if (u.kind === 'tool') {
      toolSeen = true;
      if (!calls.has(u.call.toolCallId)) {
        calls.add(u.call.toolCallId);
        if (text !== '') toolAfterText = true;
      }
      if (!u.learn && !sawForeignTool) { sawForeignTool = true; d.interrupt('always'); }
      return;
    }
    if (tooLong || sawForeignTool || u.text === '') return;
    // Text written before a tool call and text written after it are two paragraphs, never one glued line; nothing is dropped.
    const gap = toolAfterText ? paragraphBreak(text) : '';
    toolAfterText = false;
    const incoming = gap + u.text;
    const room = TUTOR_LIMITS.answerChars - text.length;
    const piece = incoming.length > room ? incoming.slice(0, room) : incoming;
    if (piece !== '') {
      text += piece;
      pending += piece;
      batchTimer ??= arm(() => { disarm(batchTimer); batchTimer = null; flush(); }, TUTOR_LIMITS.textBatchMs);
      if (text.length - savedLen >= TUTOR_LIMITS.saveEveryChars && !saveFailed) save();
      else saveTimer ??= arm(() => { save(); }, TUTOR_LIMITS.saveEveryMs);
    }
    if (piece.length < incoming.length) { tooLong = true; d.interrupt('if-not-ended'); }
  };

  let outcome: PromptOutcome | null = null;
  let failure: unknown = null;
  try {
    restartUpdateClock(d.timeouts.firstUpdateMs);
    turnTimer = arm(timeout, d.timeouts.turnMs);
    try { outcome = await d.prompt(t.blocks, on); } catch (e) { failure = e; failed = true; }
    ended = true;
    clearAll();
    batchTimer = saveTimer = updateTimer = turnTimer = null;

    // The app is quitting: nothing is written or announced, and the row stays streaming.
    if (d.shuttingDown()) return { phase: 'abandoned', answered: anyUpdate || outcome?.stopReason != null };

    const lockedDown = sawForeignTool || outcome?.lockdown === true;
    const reason: Reason = lockedDown ? 'lockdown' : timedOut ? 'timeout' : tooLong ? 'too-long'
      : d.stopRequested() || outcome?.stopReason === 'cancelled' ? 'stopped' : failed ? 'error' : 'ok';
    const failedCode: ErrorCode | null = reason === 'lockdown' ? 'AGENT_LOCKDOWN' : reason === 'timeout' ? 'AGENT_TIMEOUT' : reason === 'error' ? classifyFailure(failure, false) : null;

    if (failure instanceof RpcError && reason === 'error') {
      const kept = stripErrorTail(text, failure.message);
      // What was cut off the end is cut from the part not yet streamed too, so the error sentence is never sent out.
      pending = pending.slice(0, Math.max(0, pending.length - (text.length - kept.length)));
      text = kept;
    }

    const status = failedCode !== null ? 'failed' : reason === 'stopped' ? 'stopped' : 'complete';
    const stopReason: StopReason | null = reason === 'too-long' ? 'too_long' : reason === 'stopped' ? 'cancelled' : status === 'failed' ? null : outcome?.stopReason ?? null;
    const answered = anyUpdate || outcome?.stopReason != null;

    // Claude may have streamed nothing but its own error text: that is still a failure before any answer.
    if (status === 'failed' && reason !== 'lockdown' && !toolSeen && text === '') {
      if (t.beforeAnswer === 'drop-pair') {
        d.repo.dropBeforeAnswer(t.userMessageId, t.tutorMessageId);
        emit({ kind: 'failed', phase: 'before', code: failedCode! });
        return { phase: 'before', code: failedCode!, answered: false };
      }
      d.repo.finishTurn(t.tutorMessageId, { status: 'failed', text: '', stopReason: null, errorCode: failedCode, verified: [],
        model: outcome?.model ?? null, inputTokens: outcome?.inputTokens ?? null, outputTokens: outcome?.outputTokens ?? null }, d.now());
      emit({ kind: 'failed', phase: 'during', code: failedCode! });
      return { phase: 'during', status: 'failed', code: failedCode, answered: false };
    }

    flush();
    const verified = verifiedSources(text, d.repo, t.tutorMessageId, t.materials(), t.chunkOf);
    const sources = d.repo.finishTurn(t.tutorMessageId, {
      status, text, stopReason, errorCode: failedCode, verified,
      model: outcome?.model ?? null, inputTokens: outcome?.inputTokens ?? null, outputTokens: outcome?.outputTokens ?? null,
    }, d.now());
    if (status === 'failed') {
      emit({ kind: 'failed', phase: 'during', code: failedCode! });
      return { phase: 'during', status: 'failed', code: failedCode, answered: true };
    }
    // Judged as the thread judges it, from what the stored sources say and what main knows of each material (spec 6.7), so a restart changes nothing.
    // The answer is stored: a judge that cannot read its facts must not turn it into a failure that has no end, so the answer ends with no cite doubted.
    let unverified: UnverifiedCite[] = [];
    try {
      unverified = t.judge(text, sources);
    } catch {
      tutorLog('judge-failed', { code: 'INTERNAL' });
    }
    emit({ kind: 'done', status, stopReason, sources, unverified });
    return { phase: 'end', status, code: null, answered };
  } finally {
    ended = true;
    clearAll();
  }
}
