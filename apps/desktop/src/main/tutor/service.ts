import fs from 'node:fs';
import {
  CONSENT_VERSION, LearnError, TUTOR_TIMEOUTS, checkCitations, checkStored, formatClock, isTimeSnapshot, pdfSpanAnchor, regroundTargets, sourceCiteKey,
  type AgentId, type AgentsReport, type AgentStatus, type ErrorCode, type ItemType, type MaterialSnapshot, type PdfSpanAnchor, type SessionMaterial, type SessionsChanged, type SourceChip, type TimeMedia, type TimeSnapshot, type TutorAgentsInput,
  type TutorAskAnswer, type TutorAskInput, type TutorPrefs, type TutorRetryInput, type TutorTurnEvent, type TutorWarmInput,
} from '@learn/domain';
import type { BeginTurnInput, ConversationsRepository, StoredPassage } from '@learn/db';
import type { LibraryContext } from '../library-context';
import type { PrefsStore } from '../prefs';
import { timeLast } from '../perf';
import { mainStrings } from '../strings';
import type { PromptBlock, PromptOutcome } from './acp/client';
import type { AgentDetector } from './agents/detect';
import { agentHomePath, historyDirs, isLoginRequired, workDirPath } from './agents/isolation';
import type { Supervisor } from './agents/supervisor';
import type { AgentSession, StartInput, TutorBackend } from './backend';
import { checkFrame } from './frame';
import { codeOf, tutorLog } from './log';
import { buildPrompt, promptMaterialOf, regroundInstruction, regroundTimeInstruction, replayWindow, type ReplayTurn } from './prompts';
import { paragraphFactsOf, scopeMaterialsOf, type FactsDeps } from './facts';
import type { AcpScope, ScopeRegistry, TurnPassage } from './scope';
import { sameKey, type SessionKey } from './session-key';
import { materialsOf, runTurn, verifiedSources, type TurnDeps, type TurnEnd, type TurnMaterial } from './turn';

export interface TutorServiceDeps {
  context(): LibraryContext; prefs: PrefsStore; prefsChanged(): void;
  backend: TutorBackend; detector: AgentDetector; supervisor: Supervisor<unknown>; scopes: ScopeRegistry;
  /** tutorNetwork (E2E) wins over isOnline when it is set. */
  isOnline(): boolean; network(): 'online' | 'offline' | null;
  prioritize(sha256: string): void;
  emitTurn(e: TutorTurnEvent): void; emitSessions(e: SessionsChanged): void;
  userData: string; tutorHome: string; home: string; fakeAvailable: boolean; now(): string; timers: TurnDeps['timers'];
}

export interface TutorService {
  consent(): void;
  agents(i: TutorAgentsInput): Promise<AgentsReport>;
  chooseAgent(agent: AgentId): Promise<void>;
  view(v: SessionKey | null): void;
  warm(i: TutorWarmInput): Promise<void>;
  ask(i: TutorAskInput): Promise<TutorAskAnswer>;
  stop(messageId: string): void;
  /** The answer of this session, if one is coming, stops as stop() stops it: a session deleted meanwhile keeps no answer coming. */
  stopConversation(conversationId: string): void;
  resend(i: TutorRetryInput): Promise<{ tutorMessageId: string }>;
  reground(i: TutorRetryInput): Promise<{ userMessageId: string; tutorMessageId: string }>;
  /** The folders of conversations whose rows are gone (a purge, the startup purge): their answer and process end first. */
  removeWorkFolders(conversationIds: readonly string[]): Promise<void>;
  setTimeouts(t: Partial<{ firstUpdateMs: number; betweenMs: number; idleMs: number }>): void;
  /** E2E only (test hook): the next `n` tutor:agents calls fail with INTERNAL, as a detection that threw. */
  failNextAgents(n: number): void;
  processes(): { count: number; max: number; conversationIds: Array<string | null> };
  resetProcessMax(): void;
  killAgent(): void;
  shutdown(maxMs: number): Promise<void>;
}

/** The item a turn reads: a PDF, video or audio outside the trash, as of now. */
interface Target { itemId: string; revisionId: string; sha256: string; title: string; kind: ItemType }

/** The one turn that may run: the supervisor lets one key answer at a time. */
interface Turn {
  readonly key: SessionKey;
  readonly agent: AgentId;
  readonly target: Target;
  readonly conversationId: string;
  readonly userMessageId: string;
  readonly tutorMessageId: string;
  readonly userSeq: number;
  readonly question: string;
  readonly selection: { anchor: PdfSpanAnchor; text: string } | null;
  readonly reader: MaterialSnapshot;
  /** The still frame the question carries, main's checked bytes; a resend takes it from the stored one. */
  readonly frame: { atMs: number; clock: string; bytes: Buffer } | null;
  /** A question or a reground drops its pair when it fails before an answer; a resend leaves a failed answer. */
  readonly beforeAnswer: 'drop-pair' | 'keep-failed';
  session: AgentSession | null;
  stopped: boolean;
}

/** What a stop before the prompt was sent ends with: no prompt, the answer stopped. */
const NOT_SENT: PromptOutcome = { stopReason: 'cancelled', lockdown: false, model: null, inputTokens: null, outputTokens: null };
const invalid = () => new LearnError('VALIDATION_FAILED', 'This tutor request does not fit the session.');
/** Learn is quitting: never told as a failure, and nothing is written or started. */
const quitting = () => new LearnError('CANCELLED', 'Learn is quitting.');
const consented = (t: TutorPrefs): boolean => t.consent?.version === CONSENT_VERSION;

/** What the turn's cites are checked against once its answer is in. */
const turnMaterial = (t: Turn, text: FactsDeps['text']): TurnMaterial =>
  isTimeSnapshot(t.reader)
    ? { kind: 'time', media: t.target.kind as TimeMedia, durationMs: t.reader.durationMs }
    : {
      kind: 'pdf', pageCount: t.reader.pageCount,
      paragraphs: (p) => paragraphFactsOf(text, t.target.sha256, p),
      chunkId: (p, para) => text.paragraphs(t.target.sha256, p)[para]?.id ?? null,
    };

/** An earlier turn as the prompt replays it: a recording's frame is told by its clock, a document's passages are not told again. */
function replayTurnOf(r: ReturnType<ConversationsRepository['replayTurns']>[number], m: TurnMaterial): ReplayTurn {
  const frame = m.kind === 'time' ? r.passages.find((p) => p.kind === 'frame' && p.atMs !== null) : undefined;
  return { question: r.question, answer: r.answer, frameLabel: frame?.atMs == null || m.kind !== 'time' ? null : formatClock(frame.atMs, m.durationMs) };
}

/** A start's failure as the answer tells it: the agent's own code, else the start failed. */
function startCode(e: unknown): ErrorCode {
  if (e instanceof LearnError && e.code.startsWith('AGENT_')) return e.code;
  if (isLoginRequired(e)) return 'AGENT_LOGIN';
  return 'AGENT_START_FAILED';
}

export function createTutorService(d: TutorServiceDeps): TutorService {
  const timeouts = { firstUpdateMs: TUTOR_TIMEOUTS.firstUpdateMs as number, betweenMs: TUTOR_TIMEOUTS.betweenMs as number, turnMs: TUTOR_TIMEOUTS.turnMs as number };
  let active: Turn | null = null;
  let shuttingDown = false;
  let agentsFailures = 0;

  const repo = () => d.context().conversations;
  const tutorPrefs = () => d.prefs.get().tutor;

  const requireConsent = (): TutorPrefs => {
    const t = tutorPrefs();
    if (!consented(t)) throw new LearnError('TUTOR_CONSENT_REQUIRED', 'The tutor needs consent first.');
    return t;
  };

  const statusOf = (report: AgentsReport, agent: AgentId): AgentStatus | null =>
    agent === 'fake' ? (d.fakeAvailable ? report.fake : null) : (report.agents.find((a) => a.id === agent) ?? null);
  const notReady = (s: AgentStatus | null): LearnError =>
    s?.state === 'login' ? new LearnError('AGENT_LOGIN', 'The agent needs its login.') : new LearnError('AGENT_NOT_READY', 'The agent is not ready.');

  /** Before anything is written, in order: consent, offline, the chosen agent ready in the cached report (with none cached, the start detects). */
  const precheck = (): AgentId => {
    if (shuttingDown) throw quitting();
    const agent = requireConsent().agent;
    // The fake needs no network; only the test hook takes it offline.
    const net = agent === 'fake' ? d.network() : (d.network() ?? (d.isOnline() ? 'online' : 'offline'));
    if (net === 'offline') throw new LearnError('OFFLINE', 'Learn is offline.');
    if (agent === null || (agent === 'fake' && !d.fakeAvailable)) throw notReady(null);
    const report = d.detector.cachedReport();
    if (report !== null) {
      const s = statusOf(report, agent);
      if (s?.state !== 'ready') throw notReady(s);
    }
    return agent;
  };

  /** The turn a send must wait for: another key's answer, or this key's own one still streaming. */
  const busyTurn = (key: SessionKey): Turn | 'unknown' | null => {
    const other = d.supervisor.busyWith(key);
    if (other !== null) return active !== null && sameKey(active.key, other) ? active : 'unknown';
    return active !== null && sameKey(active.key, key) ? active : null;
  };
  const refuseBusy = (key: SessionKey) => {
    if (busyTurn(key) !== null) throw new LearnError('AGENT_BUSY', 'Another answer is streaming.');
  };

  const targetOf = (ctx: LibraryContext, itemId: string, conversationId: string | null): Target | null => {
    const item = ctx.repo.getItem(itemId);
    if (!item || (item.type !== 'pdf' && item.type !== 'video' && item.type !== 'audio')) return null;
    if (conversationId !== null) {
      const c = ctx.conversations.conversation(conversationId);
      if (!c || c.itemId !== itemId || c.deleted) return null;
    }
    const asset = ctx.repo.getAsset(item.assetId);
    if (!asset) return null;
    return { itemId, revisionId: item.revisionId, sha256: asset.sha256, title: item.title, kind: item.type };
  };

  /** A document is read with a page snapshot and a recording with a time one: no other pairing is a request this session can answer. */
  const fits = (target: Target, reader: MaterialSnapshot): boolean => isTimeSnapshot(reader) === (target.kind !== 'pdf');

  const timeOf = (reader: MaterialSnapshot): TimeSnapshot => {
    if (!isTimeSnapshot(reader)) throw invalid();
    return reader;
  };

  const factsDeps = (): FactsDeps => {
    const c = d.context();
    return { text: c.text, reading: c.reading, subtitles: c.subtitles, repo: c.repo };
  };

  /** The session's active materials; one that has no row yet (a session opened a moment ago) is its home, the material the tab shows. */
  const activeMaterials = (conversationId: string, target: Target): SessionMaterial[] => {
    const rows = repo().materials(conversationId).filter((m) => m.state === 'active');
    if (rows.length > 0) return rows;
    return [{ key: 'A', itemId: target.itemId, title: target.title, type: target.kind === 'pdf' || target.kind === 'video' || target.kind === 'audio' ? target.kind : null, revisionId: target.revisionId, state: 'active', home: true, addedAt: d.now() }];
  };

  /** The session's home is the material its tab shows (6.1), so the scope opens with A on screen; a warm has no reader numbers yet. */
  const conversationInput = (conversationId: string, agent: AgentId, target: Target, reader: MaterialSnapshot | null): NonNullable<StartInput['conversation']> => {
    const c = repo().conversation(conversationId);
    return {
      id: conversationId,
      agentSessionId: c?.agentSessionId ?? null,
      agentOfSession: c?.agent ?? agent,
      scopeInit: { conversationId, materials: scopeMaterialsOf(factsDeps(), activeMaterials(conversationId, target), { key: 'A', snapshot: reader }), onScreen: 'A' },
    };
  };

  /** The turn's numbers into the scope the session already holds: the reader's for the material on screen, what main knows for the others. What was returned stays. */
  const refreshScope = (scope: AcpScope, t: Turn): void => {
    for (const fresh of scopeMaterialsOf(factsDeps(), activeMaterials(t.conversationId, t.target), { key: 'A', snapshot: t.reader })) {
      const held = scope.materials.get(fresh.key);
      if (held === undefined || held.material.kind !== fresh.material.kind) continue;
      held.revisionId = fresh.revisionId;
      held.title = fresh.title;
      Object.assign(held.material, fresh.material);
    }
  };

  /** What the question carries, as get_context tells it (a recording has no selection; a picture an agent that takes no images was not sent). */
  const passagesOf = (t: Turn, images: boolean): TurnPassage[] => {
    if (t.selection !== null) return [{ n: 1, key: 'A', kind: 'text', pageIndex: t.selection.anchor.pageIndex, startMs: null, endMs: null, image: null }];
    if (t.frame !== null) return [{ n: 1, key: 'A', kind: 'frame', pageIndex: null, startMs: t.frame.atMs, endMs: null, image: images ? 'sent' : 'unsent' }];
    return [];
  };

  /** A window that cannot be told must not strand a turn: the rows and the reservation still end. */
  const tell = (send: () => void) => {
    try {
      send();
    } catch (e) {
      tutorLog('emit-failed', { code: codeOf(e) });
    }
  };

  const sessionsChanged = (reason: SessionsChanged['reason'], t: { itemId: string; conversationId: string }) => {
    tell(() => d.emitSessions({ reason, itemIds: [t.itemId], conversationIds: [t.conversationId] }));
  };

  /** What the detector learns from a failure goes in before the failure is told: the renderer reads the report again when it hears it. */
  const emitTurn = (agent: AgentId, e: TutorTurnEvent) => {
    if (e.kind === 'failed') {
      if (e.code === 'AGENT_LOGIN') d.detector.markLogin(agent);
      if (e.code === 'AGENT_LOCKDOWN') d.detector.markLockedOut(agent);
    }
    tell(() => d.emitTurn(e));
  };

  /** A turn that failed before its prompt: the same rule as a failure before the answer. True when its pair took the conversation with it. */
  const failBefore = (t: Turn, code: ErrorCode): boolean => {
    if (shuttingDown) return false;
    let deleted = false;
    try {
      if (t.beforeAnswer === 'drop-pair') deleted = repo().dropBeforeAnswer(t.userMessageId, t.tutorMessageId).conversationDeleted;
      else repo().finishTurn(t.tutorMessageId, { status: 'failed', text: '', stopReason: null, errorCode: code, verified: [] }, d.now());
    } catch (e) {
      tutorLog('turn-end-failed', { code: codeOf(e) });
    }
    emitTurn(t.agent, { conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'failed', phase: t.beforeAnswer === 'drop-pair' ? 'before' : 'during', code });
    sessionsChanged(deleted ? 'deleted' : 'updated', { itemId: t.target.itemId, conversationId: t.conversationId });
    return deleted;
  };

  /** Stopped before the session was ready: nothing reached the agent, so the answer is kept, empty and stopped. */
  const endStopped = (t: Turn) => {
    let sources: SourceChip[] = [];
    try {
      sources = repo().finishTurn(t.tutorMessageId, { status: 'stopped', text: '', stopReason: 'cancelled', errorCode: null, verified: [] }, d.now());
    } catch (e) {
      tutorLog('turn-end-failed', { code: codeOf(e) });
    }
    emitTurn(t.agent, { conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'done', status: 'stopped', stopReason: 'cancelled', sources });
    sessionsChanged('updated', { itemId: t.target.itemId, conversationId: t.conversationId });
  };

  /** The session the turn runs on is the conversation's from now: a new one (or one of another agent) is stored with its agent. */
  const keepSession = (t: Turn, s: AgentSession) => {
    const c = repo().conversation(t.conversationId);
    if (c && s.sessionId !== null && (c.agentSessionId !== s.sessionId || c.agent !== t.agent)) repo().setAgentSession(t.conversationId, t.agent, s.sessionId, d.now());
  };

    /** Everything after the start was called: nothing here may throw, and the turn always ends. */
  const play = async (t: Turn, started: Promise<AgentSession>): Promise<void> => {
    /** The conversation went with the turn's pair: nothing can ever purge what the agent kept of it, so it goes now. */
    let gone = false;
    try {
      let s: AgentSession;
      try {
        s = await started;
      } catch (e) {
        gone = failBefore(t, startCode(e));
        return;
      }
      // Quitting began while the agent started: from here nothing is written (the key is still released below).
      if (shuttingDown) return;
      // Nothing was sent: the session's first prompt, its head and its replay are all still to come.
      if (t.stopped) {
        endStopped(t);
        return;
      }
      t.session = s;
      let blocks: PromptBlock[];
      try {
        const scope = s.scope;
        if (scope === null) throw new LearnError('AGENT_START_FAILED', 'The ACP session has no scope.');
        refreshScope(scope, t);
        scope.activeTurn = { tutorMessageId: t.tutorMessageId, passages: passagesOf(t, s.images), pagesReturned: 0, cuesReturned: 0, searches: 0 };
        // The text a turn reads from is prepared first: a file whose text or paragraphs are not there yet goes to the front of the queue.
        const sha = t.target.sha256;
        if (t.target.kind === 'pdf' && (d.context().text.stateOf(sha).state === 'pending' || !d.context().text.paragraphsReady(sha))) d.prioritize(sha);
        keepSession(t, s);
        // A new ACP session that is not a resume knows nothing of this conversation: its first prompt carries it.
        const replay = s.firstPrompt && s.resumedBy === 'new' ? replayWindow(repo().replayTurns(t.conversationId, t.userSeq).map((r) => replayTurnOf(r, turnMaterial(t, d.context().text)))) : null;
        const built = buildPrompt({
          nonce: scope.nonce, material: promptMaterialOf(scope), first: s.firstPrompt, replay,
          selection: t.selection && { pageIndex: t.selection.anchor.pageIndex, text: t.selection.text },
          // An agent that takes no images is told of the frame and sent none.
          frame: t.frame && { clock: t.frame.clock, data: s.images ? t.frame.bytes.toString('base64') : null },
          question: t.question,
        });
        repo().setSent(t.userMessageId, built.sent);
        blocks = built.blocks;
      } catch (e) {
        tutorLog('turn-prepare-failed', { code: codeOf(e) });
        gone = failBefore(t, startCode(e));
        return;
      }
      let prompted = false;
      const end: TurnEnd = await runTurn({
        prompt: (b, on) => {
          if (t.stopped) return Promise.resolve(NOT_SENT);
          prompted = true;
          return d.backend.prompt(s, b, on);
        },
        interrupt: (kill) => d.backend.interrupt(s, kill),
        repo: repo(),
        emit: (e) => emitTurn(t.agent, e),
        timers: d.timers,
        now: d.now,
        timeouts: { ...timeouts },
        stopRequested: () => t.stopped,
        shuttingDown: () => shuttingDown,
      }, {
        conversationId: t.conversationId, tutorMessageId: t.tutorMessageId, userMessageId: t.userMessageId, revisionId: t.target.revisionId,
        material: turnMaterial(t, d.context().text), blocks, beforeAnswer: t.beforeAnswer,
      });
      if (end.phase === 'abandoned' || shuttingDown) return;
      // A turn the agent never answered may not have reached it: the next prompt carries the head again. One never
      // sent leaves the session as it was.
      if (prompted) s.firstPrompt = !end.answered;
      // The adapter may live on without the session: the next send starts a process and resumes there.
      if (end.code === 'AGENT_EXITED') void d.backend.close(s).catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
      // The pair may have taken its conversation with it.
      gone = repo().conversation(t.conversationId) === undefined;
      sessionsChanged(gone ? 'deleted' : 'updated', { itemId: t.target.itemId, conversationId: t.conversationId });
    } catch (e) {
      tutorLog('turn-failed', { code: codeOf(e) });
      if (shuttingDown) return;
      try {
        // What was saved while the answer came stays, as a turn failed during its answer keeps its text.
        const r = repo();
        const text = r.message(t.tutorMessageId)?.text ?? '';
        const verified = verifiedSources(text, r, t.tutorMessageId, turnMaterial(t, d.context().text), t.target.revisionId);
        r.finishTurn(t.tutorMessageId, { status: 'failed', text, stopReason: null, errorCode: 'INTERNAL', verified }, d.now());
      } catch {
        // The row is gone or already ended; the event below still ends the turn on screen.
      }
      emitTurn(t.agent, { conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'failed', phase: 'during', code: 'INTERNAL' });
      sessionsChanged('updated', { itemId: t.target.itemId, conversationId: t.conversationId });
    } finally {
      if (t.session?.scope?.activeTurn?.tutorMessageId === t.tutorMessageId) t.session.scope.activeTurn = null;
      if (active === t) active = null;
      d.supervisor.streaming(t.key, false);
      d.supervisor.touch();
      if (gone) void removeWorkFolders([t.conversationId]);
    }
  };

  /** The start is called now, which reserves the key; the rest runs after the rows are answered, so the bubble never waits for the agent. */
  const launch = (t: Turn, conversation: NonNullable<StartInput['conversation']>) => {
    active = t;
    let started: Promise<AgentSession>;
    try {
      started = d.backend.start({ key: t.key, agent: t.agent, conversation, streaming: true });
    } catch (e) {
      started = Promise.reject(e);
    }
    void play(t, started);
  };

  /** Every refusal of a resend, before anything is changed: the order a question has, then the failed answer itself. */
  const resendable = (i: TutorRetryInput) => {
    const agent = precheck();
    const ctx = d.context();
    const failed = ctx.conversations.message(i.messageId);
    const c = failed && ctx.conversations.conversation(failed.conversationId);
    if (!failed || !c) throw invalid();
    const key: SessionKey = { itemId: c.itemId, conversationId: c.id };
    refuseBusy(key);
    if (failed.role !== 'tutor' || failed.status !== 'failed' || failed.errorCode === 'AGENT_LOCKDOWN' || c.deleted || c.itemTrashed) throw invalid();
    const target = targetOf(ctx, c.itemId, c.id);
    if (target === null) throw invalid();
    const messages = ctx.conversations.thread(c.id).messages;
    // Only the conversation's last answer: what follows it would be asked again out of its place.
    if (messages.at(-1)?.id !== failed.id) throw invalid();
    const question = messages.find((m) => m.seq === failed.seq - 1 && m.role === 'user');
    if (!question) throw invalid();
    // The passage goes again with the question: it must still be of the revision the tools read.
    if (question.passages.some((p) => p.revisionId !== null && p.revisionId !== target.revisionId)) throw invalid();
    if (!fits(target, i.reader)) throw invalid();
    return { agent, ctx, c, key, target, question };
  };

  /** The passage as a prompt carries it: the reader's span, read as one. */
  const passage = (sel: TutorAskInput['selection']): Turn['selection'] => {
    if (sel === null) return null;
    const anchor = pdfSpanAnchor.safeParse(sel.anchor);
    if (!anchor.success) throw invalid();
    return { anchor: anchor.data, text: sel.text };
  };

  /** tutor:ask up to the rows it writes; the agent's part runs after it answers (launch). */
  const askNow = (i: TutorAskInput): TutorAskAnswer => {
    const agent = precheck();
    const asked: SessionKey = { itemId: i.itemId, conversationId: i.conversationId };
    const busy = busyTurn(asked);
    if (busy === 'unknown') throw new LearnError('AGENT_BUSY', 'Another answer is streaming.');
    if (busy !== null) return { busyWith: { conversationId: busy.conversationId, messageId: busy.tutorMessageId } };
    const ctx = d.context();
    const target = targetOf(ctx, i.itemId, i.conversationId);
    if (target === null) throw invalid();
    if (!fits(target, i.reader)) throw invalid();
    const selection = passage(i.selection);
    // A recording has no passage; the snapshot schema says so too, and this holds for a caller that did not parse it.
    if (selection !== null && target.kind !== 'pdf') throw invalid();
    // The passage a prompt carries comes from the revision the tools read.
    if (selection !== null && selection.anchor.revisionId !== target.revisionId) throw invalid();
    const time = isTimeSnapshot(i.reader) ? i.reader : null;
    const given = i.frame ?? null;
    let frame: Turn['frame'] = null;
    let attachedFrame: Extract<BeginTurnInput['user']['passages'][number], { kind: 'frame' }> | null = null;
    if (given !== null) {
      const checked = target.kind === 'video' && time !== null ? checkFrame(given, time.durationMs) : null;
      if (checked === null || time === null) {
        // Only the size of what was refused: the picture and its base64 never reach a log.
        tutorLog('frame-refused', { code: 'VALIDATION_FAILED', bytes: Math.floor((given.data.length * 3) / 4) });
        throw invalid();
      }
      const label = formatClock(given.atMs, time.durationMs);
      frame = { atMs: given.atMs, clock: label, bytes: checked.bytes };
      attachedFrame = {
        kind: 'frame', key: 'A', revisionId: target.revisionId, question: null, atMs: given.atMs, decoded: { width: given.decodedWidth, height: given.decodedHeight },
        image: { width: given.width, height: given.height, bytes: checked.bytes, sha256: checked.sha256 }, label,
      };
    }
    const b = ctx.conversations.beginTurn({
      conversationId: i.conversationId, itemId: i.itemId, revisionId: target.revisionId, agent,
      openedAt: time ? { kind: 'time', ms: time.timeMs } : { kind: 'page', pageIndex: (i.reader as { pageIndex: number }).pageIndex },
      user: {
        kind: 'question', text: i.text,
        // What was sent is known once the prompt is built.
        sent: { selection: selection ? 1 : 0, replayedTurns: 0, preamble: false },
        // One material so far: its passages are keyed A.
        passages: attachedFrame ? [attachedFrame] : selection ? [{ kind: 'text' as const, key: 'A' as const, revisionId: target.revisionId, anchor: selection.anchor, quote: selection.text,
          label: mainStrings.tutor.pageLabel(selection.anchor.pageIndex + 1), question: null }] : [],
      },
      now: d.now(),
    });
    const key: SessionKey = { itemId: i.itemId, conversationId: b.conversationId };
    if (b.created) {
      d.supervisor.rekey(asked, key);
      sessionsChanged('created', { itemId: i.itemId, conversationId: b.conversationId });
    }
    const conversation = conversationInput(b.conversationId, agent, target, i.reader);
    launch({
      key, agent, target, conversationId: b.conversationId, userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId,
      userSeq: ctx.conversations.message(b.userMessageId)!.seq, question: i.text, selection, reader: i.reader, frame, beforeAnswer: 'drop-pair', session: null, stopped: false,
    }, conversation);
    return { conversationId: b.conversationId, userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId };
  };

  /** The running turn stops: before its session is known there is no prompt to cancel, and the turn sends none. */
  const stopTurn = (t: Turn) => {
    t.stopped = true;
    if (t.session !== null) d.backend.interrupt(t.session, 'if-not-ended');
  };

  /**
   * The work folders of conversations whose rows are gone, and Claude's records of them. What still runs for them ends first —
   * the answer stopped, the process closed and its group gone — or the agent would write the folders back.
   */
  async function removeWorkFolders(conversationIds: readonly string[]): Promise<void> {
    for (const id of conversationIds) if (active?.conversationId === id) stopTurn(active);
    await Promise.all(conversationIds.map((id) => d.supervisor.closeConversation(id).catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }))));
    // Claude's naming for every id: the conversation row is gone by now, and one session may have had two agents.
    const claudeHome = agentHomePath(d.tutorHome, 'claude');
    for (const id of conversationIds) {
      let work: string;
      try {
        work = workDirPath(d.userData, id);
      } catch {
        tutorLog('work-folder-skipped', { code: 'VALIDATION_FAILED' });
        continue;
      }
      for (const p of [work, ...historyDirs({ agentHome: claudeHome, work, home: d.home })]) {
        try {
          await fs.promises.rm(p, { recursive: true, force: true });
        } catch (e) {
          tutorLog('work-folder-remove-failed', { code: (e as NodeJS.ErrnoException).code ?? codeOf(e) });
        }
      }
    }
  }

  return {
    consent() {
      d.prefs.set({ tutor: { ...tutorPrefs(), consent: { version: CONSENT_VERSION, at: d.now() } } });
      d.prefsChanged();
    },

    async agents(i) {
      if (shuttingDown) throw quitting();
      requireConsent();
      if (agentsFailures > 0) {
        agentsFailures -= 1;
        throw new LearnError('INTERNAL', 'The agents could not be read.');
      }
      return d.detector.report(i.mode, i.agent);
    },

    async chooseAgent(agent) {
      if (shuttingDown) throw quitting();
      requireConsent();
      const report = await d.detector.report('cached');
      const s = statusOf(report, agent);
      if (s?.state !== 'ready') throw new LearnError('AGENT_NOT_READY', 'The agent is not ready.');
      d.prefs.set({ tutor: { ...tutorPrefs(), agent } });
      d.prefsChanged();
      // The next question goes to the new agent: another agent's idle process has no more use.
      const live = d.supervisor.current();
      if (live && live.agent !== agent && !live.streaming && active === null) void d.supervisor.close().catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
    },

    view(v) {
      if (!consented(tutorPrefs())) return;
      d.supervisor.view(v);
    },

    async warm(i) {
      try {
        const tutor = tutorPrefs();
        const agent = tutor.agent;
        if (shuttingDown || !consented(tutor) || agent === null) return;
        const report = d.detector.cachedReport();
        if (report === null || statusOf(report, agent)?.state !== 'ready') return;
        const key: SessionKey = { itemId: i.itemId, conversationId: i.conversationId };
        if (busyTurn(key) !== null) return;
        const ctx = d.context();
        const target = targetOf(ctx, i.itemId, i.conversationId);
        if (target === null) return;
        const conversation = i.conversationId === null ? null : conversationInput(i.conversationId, agent, target, null);
        d.backend.start({ key, agent, conversation }).catch(() => {});
        if (target.kind === 'pdf' && ctx.text.stateOf(target.sha256).state === 'pending') d.prioritize(target.sha256);
      } catch {
        // A warm is a guess at the next question: it never fails or says anything.
      }
    },

    // Timed for tutor-perf (spec 15: main's part of a send, up to the rows): all of it runs before the answer goes back.
    async ask(i) {
      return timeLast('tutorAsk', () => askNow(i));
    },

    stop(messageId) {
      if (active?.tutorMessageId === messageId) stopTurn(active);
    },

    stopConversation(conversationId) {
      if (active?.conversationId === conversationId) stopTurn(active);
    },

    async resend(i) {
      let r = resendable(i);
      // A resend asks again from the start in a new agent process: one that outlived the failed turn goes first.
      const live = d.supervisor.current();
      if (live && sameKey(live.key, r.key) && !live.streaming) {
        await d.supervisor.close().catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
        // Anything may have happened while it closed — a quit, another send, this same resend twice: every refusal again.
        r = resendable(i);
      }
      const { agent, ctx, c, key, target, question } = r;
      const rt = ctx.conversations.retryTurn(i.messageId, agent, d.now());
      const passages = ctx.conversations.passagesOf(rt.userMessageId);
      const text = passages.find((p): p is Extract<StoredPassage, { kind: 'text' }> => p.kind === 'text');
      const picture = passages.find((p): p is Extract<StoredPassage, { kind: 'frame' }> => p.kind === 'frame');
      const conversation = conversationInput(c.id, agent, target, i.reader);
      launch({
        key, agent, target, conversationId: c.id, userMessageId: rt.userMessageId, tutorMessageId: rt.tutorMessageId,
        userSeq: question.seq, question: question.text, selection: text ? { anchor: text.anchor, text: text.quote } : null, reader: i.reader,
        // The same picture goes again, from the stored row: it is the one the question was asked with.
        frame: picture ? { atMs: picture.atMs, clock: picture.label, bytes: picture.image.bytes } : null,
        beforeAnswer: 'keep-failed', session: null, stopped: false,
      }, conversation);
      return { tutorMessageId: rt.tutorMessageId };
    },

    async reground(i) {
      const agent = precheck();
      const ctx = d.context();
      const doubted = ctx.conversations.message(i.messageId);
      const c = doubted && ctx.conversations.conversation(doubted.conversationId);
      if (!doubted || !c) throw invalid();
      refuseBusy({ itemId: c.itemId, conversationId: c.id });
      if (doubted.role !== 'tutor' || (doubted.status !== 'complete' && doubted.status !== 'stopped') || c.deleted || c.itemTrashed) throw invalid();
      // Only the conversation's last answer: the turn goes at the end, and its instruction asks about the answer right before it.
      const last = ctx.conversations.thread(c.id).messages.at(-1);
      if (last?.id !== doubted.id) throw invalid();
      const target = targetOf(ctx, c.itemId, c.id);
      if (target === null || !fits(target, i.reader)) throw invalid();
      let text: string;
      let openedAt: Parameters<typeof ctx.conversations.beginTurn>[0]['openedAt'];
      if (target.kind === 'pdf') {
        const reader = i.reader as Exclude<MaterialSnapshot, TimeSnapshot>;
        const pages = regroundTargets(checkCitations(doubted.text, ctx.conversations.readUnits(doubted.id), materialsOf({ kind: 'pdf', pageCount: reader.pageCount })))
          .flatMap((c) => (c.kind === 'page' ? [c.pageIndex] : []));
        if (pages.length === 0) throw invalid();
        text = regroundInstruction(pages.map((p) => p + 1));
        openedAt = { kind: 'page', pageIndex: reader.pageIndex };
      } else {
        const reader = timeOf(i.reader);
        // The answer's stored sources, as its bubble judges them: the cues read then may be gone with a track removed since.
        const times = regroundTargets({ unverified: checkStored(doubted.text, new Set(last.sources.flatMap((s) => sourceCiteKey(s) ?? [])), materialsOf({ kind: 'time', durationMs: reader.durationMs })) })
          .flatMap((c) => (c.kind === 'time' ? [c.atMs] : []));
        if (times.length === 0) throw invalid();
        text = regroundTimeInstruction(times.map((ms) => formatClock(ms, reader.durationMs)));
        openedAt = { kind: 'time', ms: reader.timeMs };
      }
      const b = ctx.conversations.beginTurn({
        conversationId: c.id, itemId: c.itemId, revisionId: target.revisionId, agent, openedAt,
        user: { kind: 'reground', text, sent: { selection: 0, replayedTurns: 0, preamble: false }, passages: [] }, now: d.now(),
      });
      const conversation = conversationInput(c.id, agent, target, i.reader);
      launch({
        key: { itemId: c.itemId, conversationId: c.id }, agent, target, conversationId: c.id, userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId,
        userSeq: ctx.conversations.message(b.userMessageId)!.seq, question: text, selection: null, reader: i.reader, frame: null, beforeAnswer: 'drop-pair', session: null, stopped: false,
      }, conversation);
      return { userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId };
    },

    removeWorkFolders,

    failNextAgents(n) {
      agentsFailures = n;
    },

    setTimeouts(t) {
      if (t.firstUpdateMs !== undefined) timeouts.firstUpdateMs = t.firstUpdateMs;
      if (t.betweenMs !== undefined) timeouts.betweenMs = t.betweenMs;
      if (t.idleMs !== undefined) d.supervisor.setTimeouts({ idleMs: t.idleMs });
    },

    processes: () => d.supervisor.processes(),
    resetProcessMax: () => d.supervisor.resetMax(),
    killAgent: () => d.backend.killNow(),

    async shutdown(maxMs) {
      // First: the turn that is cut off writes nothing, and the next start mends its row as interrupted.
      shuttingDown = true;
      const t = active;
      if (t?.session) d.backend.interrupt(t.session, 'if-not-ended');
      await d.supervisor.shutdown(maxMs);
    },
  };
}
