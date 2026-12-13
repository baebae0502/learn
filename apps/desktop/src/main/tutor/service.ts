import fs from 'node:fs';
import {
  CONSENT_VERSION, LearnError, TUTOR_TIMEOUTS, checkStored, citeMarks, formatClock, isTimeSnapshot, regroundTargets, sourceCiteKey,
  type AgentId, type AnnotationsChanged, type CiteMaterials, type UnverifiedCite, type AgentsReport, type AgentStatus, type ErrorCode, type MaterialKey, type MaterialSnapshot, type SessionMaterial, type SessionThread, type SessionsChanged, type SourceChip,
  type TutorAgentsInput, type TutorAskAnswer, type TutorAskInput, type TutorPrefs, type TutorRetryInput, type TutorTurnEvent, type TutorWarmInput,
} from '@learn/domain';
import type { ConversationsRepository } from '@learn/db';
import type { LibraryContext } from '../library-context';
import type { PrefsStore } from '../prefs';
import { timeLast } from '../perf';
import type { PromptBlock, PromptOutcome } from './acp/client';
import type { AgentDetector } from './agents/detect';
import { agentHomePath, historyDirs, isLoginRequired, workDirPath } from './agents/isolation';
import type { Supervisor } from './agents/supervisor';
import type { AgentSession, StartInput, TutorBackend } from './backend';
import { citeMaterialsOf, scopeMaterialsOf, type FactsDeps } from './facts';
import { codeOf, tutorLog } from './log';
import { attachedOf, checkPassages, promptPassageOf, replayWhereOf, turnPassageOf, type Attached } from './passages';
import { buildPrompt, promptMaterialsOf, regroundCitesInstruction, replayWindow, type ReplayTurn } from './prompts';
import { scopeMaterialOf, type AcpScope, type ScopeMaterialInit, type ScopeRegistry } from './scope';
import { sameKey, type SessionKey } from './session-key';
import { runTurn, verifiedSources, type TurnDeps, type TurnEnd, type TurnMaterials } from './turn';

export interface TutorServiceDeps {
  context(): LibraryContext; prefs: PrefsStore; prefsChanged(): void;
  backend: TutorBackend; detector: AgentDetector; supervisor: Supervisor<unknown>; scopes: ScopeRegistry;
  /** tutorNetwork (E2E) wins over isOnline when it is set. */
  isOnline(): boolean; network(): 'online' | 'offline' | null;
  prioritize(sha256: string): void;
  emitTurn(e: TutorTurnEvent): void; emitSessions(e: SessionsChanged): void;
  /** annotations:changed to every window: a resend took the origin of these items' rows (P-25), which their stores read again. */
  emitAnnotations(e: AnnotationsChanged): void;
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
  /** Spec 5.2 and 5.3: AGENT_BUSY while that session's answer streams, VALIDATION_FAILED for what the repository refuses. */
  addMaterial(i: { conversationId: string; itemId: string }): SessionMaterial;
  removeMaterial(i: { conversationId: string; key: MaterialKey }): void;
  /** These sessions' active materials changed (a material added, taken out, trashed or restored): a live scope drops what left it and the idle process closes. */
  materialsChanged(conversationIds: readonly string[]): void;
  /** The session as the list reads it: every finished answer carries the cites its stored sources do not hold, judged by main. */
  thread(conversationId: string): SessionThread;
  /** Each active recording's length (null when it cannot be read) from the facts the cites are judged by, in one read: what an export's clocks are written by. */
  materialLengths(conversationId: string): ReadonlyMap<MaterialKey, number | null>;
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

/** The one turn that may run: the supervisor lets one key answer at a time. */
interface Turn {
  readonly key: SessionKey;
  readonly agent: AgentId;
  readonly conversationId: string;
  /** The items of the session's active materials as the turn began: the lists of every one of them hear of its end. */
  readonly itemIds: readonly string[];
  /** The material the tab showed (its key in this session) and the reader's numbers of it. */
  readonly onScreen: MaterialKey;
  readonly reader: MaterialSnapshot;
  readonly userMessageId: string;
  readonly tutorMessageId: string;
  readonly userSeq: number;
  readonly question: string;
  /** What the question carries, as main checked it; a resend takes it from the stored rows. */
  readonly attached: readonly Attached[];
  /** A question or a reground drops its pair when it fails before an answer; a resend leaves a failed answer. */
  readonly beforeAnswer: 'drop-pair' | 'keep-failed';
  session: AgentSession | null;
  stopped: boolean;
  /** The session's materials changed while it answered: its process closes once the answer ends. */
  closeAfter: boolean;
}

/** What a stop before the prompt was sent ends with: no prompt, the answer stopped. */
const NOT_SENT: PromptOutcome = { stopReason: 'cancelled', lockdown: false, model: null, inputTokens: null, outputTokens: null };
const invalid = () => new LearnError('VALIDATION_FAILED', 'This tutor request does not fit the session.');
/** Learn is quitting: never told as a failure, and nothing is written or started. */
const quitting = () => new LearnError('CANCELLED', 'Learn is quitting.');
const consented = (t: TutorPrefs): boolean => t.consent?.version === CONSENT_VERSION;

/** What a session of these materials may be asked: their numbers as main knows them, and which one the tab shows. */
interface Basket { rows: SessionMaterial[]; mats: ScopeMaterialInit[]; onScreen: MaterialKey }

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

  const factsDeps = (): FactsDeps => {
    const c = d.context();
    return { text: c.text, reading: c.reading, subtitles: c.subtitles, repo: c.repo };
  };

  /** The tutor's key for a tab: a session that exists is keyed by its home, so its tabs share one process (spec 6.1); a new empty one by the tab's material. */
  const keyOf = (itemId: string, conversationId: string | null): SessionKey => {
    if (conversationId === null) return { itemId, conversationId };
    try {
      return { itemId: repo().conversation(conversationId)?.itemId ?? itemId, conversationId };
    } catch {
      return { itemId, conversationId };
    }
  };

  const activeRows = (conversationId: string): SessionMaterial[] => repo().materials(conversationId).filter((m) => m.state === 'active');

  /** A session's active materials as a question reads them, with the one the tab shows; null when the tab's material is not one of them. */
  const basketOf = (ctx: LibraryContext, tabItemId: string, conversationId: string | null, pending: readonly string[], reader: MaterialSnapshot | null): Basket | null => {
    let rows: SessionMaterial[];
    if (conversationId !== null) {
      const c = ctx.conversations.conversation(conversationId);
      if (!c || c.deleted || c.itemTrashed) return null;
      rows = activeRows(conversationId);
    } else {
      const ids = [tabItemId, ...pending];
      rows = [];
      for (const [n, itemId] of ids.entries()) {
        const item = ctx.repo.getItem(itemId);
        if (!item || (item.type !== 'pdf' && item.type !== 'video' && item.type !== 'audio')) return null;
        rows.push({ key: String.fromCharCode(65 + n) as MaterialKey, itemId, title: item.title, type: item.type, revisionId: item.revisionId, state: 'active', home: n === 0, addedAt: d.now() });
      }
    }
    const on = rows.find((r) => r.itemId === tabItemId);
    if (on === undefined) return null;
    const mats = scopeMaterialsOf(factsDeps(), rows, { key: on.key, snapshot: reader });
    // A material whose item or original is gone is left out of the scope; one that a new session was to start with makes it invalid.
    if (conversationId === null && mats.length !== rows.length) return null;
    if (!mats.some((m) => m.key === on.key)) return null;
    return { rows, mats, onScreen: on.key };
  };

  /** A document is read with a page snapshot and a recording with a time one: no other pairing is a request this session can answer. */
  const fits = (b: Basket, reader: MaterialSnapshot): boolean => b.mats.find((m) => m.key === b.onScreen)!.material.kind === 'time' === isTimeSnapshot(reader);

  /** The material a resend or reground reads against: the tab's own, one of the session's active ones whose kind the reader's snapshot fits (as basketOf does). */
  const onScreenFor = (rows: readonly SessionMaterial[], mats: readonly ScopeMaterialInit[], itemId: string, reader: MaterialSnapshot): MaterialKey | null => {
    const on = rows.find((r) => r.itemId === itemId);
    const m = on === undefined ? undefined : mats.find((x) => x.key === on.key);
    return on !== undefined && m !== undefined && (m.material.kind === 'time') === isTimeSnapshot(reader) ? on.key : null;
  };

  const conversationInput = (conversationId: string, agent: AgentId, onScreen: MaterialKey, reader: MaterialSnapshot | null): NonNullable<StartInput['conversation']> => {
    const c = repo().conversation(conversationId);
    return {
      id: conversationId,
      agentSessionId: c?.agentSessionId ?? null,
      agentOfSession: c?.agent ?? agent,
      scopeInit: { conversationId, materials: scopeMaterialsOf(factsDeps(), activeRows(conversationId), { key: onScreen, snapshot: reader }), onScreen },
    };
  };

  /** The turn's numbers into the scope the session already holds: the reader's for the material on screen, what main knows for the others. What was returned stays. */
  const refreshScope = (scope: AcpScope, t: Turn): void => {
    const active = scopeMaterialsOf(factsDeps(), activeRows(t.conversationId), { key: t.onScreen, snapshot: t.reader });
    // A material that left the active rows while the agent started is not readable in this turn (P-15 1).
    for (const key of [...scope.materials.keys()]) if (!active.some((m) => m.key === key)) scope.materials.delete(key);
    if (scope.materials.has(t.onScreen)) scope.onScreen = t.onScreen;
    for (const fresh of active) {
      const held = scope.materials.get(fresh.key);
      if (held === undefined || held.material.kind !== fresh.material.kind) continue;
      held.revisionId = fresh.revisionId;
      held.title = fresh.title;
      Object.assign(held.material, fresh.material);
    }
  };

  /** Spec 7.4 (6): the documents of a scope whose paragraphs are not ready go to the front of the queue, the one on screen last (the scheduler takes the last one first). */
  const prioritizeScope = (mats: ReadonlyArray<{ key: MaterialKey; sha256: string; kind: 'pdf' | 'time' }>, onScreen: MaterialKey): void => {
    const text = d.context().text;
    const pdfs = mats.filter((m) => m.kind === 'pdf');
    for (const m of [...pdfs.filter((p) => p.key !== onScreen), ...pdfs.filter((p) => p.key === onScreen)]) {
      if (text.stateOf(m.sha256).state === 'pending' || !text.paragraphsReady(m.sha256)) d.prioritize(m.sha256);
    }
  };

  /** What a window that cannot be told must not strand: the rows and the reservation still end. */
  const tell = (send: () => void) => {
    try {
      send();
    } catch (e) {
      tutorLog('emit-failed', { code: codeOf(e) });
    }
  };

  /** A created session is announced by the tab's material alone (the tab that asked follows it); any other change reaches every material's list. */
  const sessionsChanged = (reason: SessionsChanged['reason'], t: { itemIds: readonly string[]; conversationId: string }) => {
    tell(() => d.emitSessions({ reason, itemIds: [...t.itemIds], conversationIds: [t.conversationId] }));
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
    sessionsChanged(deleted ? 'deleted' : 'updated', t);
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
    emitTurn(t.agent, { conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'done', status: 'stopped', stopReason: 'cancelled', sources, unverified: [] });
    sessionsChanged('updated', t);
  };

  /** The session the turn runs on is the conversation's from now: a new one (or one of another agent) is stored with its agent. */
  const keepSession = (t: Turn, s: AgentSession) => {
    const c = repo().conversation(t.conversationId);
    if (c && s.sessionId !== null && (c.agentSessionId !== s.sessionId || c.agent !== t.agent)) repo().setAgentSession(t.conversationId, t.agent, s.sessionId, d.now());
  };

  /** The cites of a stored answer main cannot vouch for: the thread's rule, from the stored sources and what main knows of each material. */
  const judgeStored = (conversationId: string, text: string, sources: readonly SourceChip[], facts?: () => CiteMaterials): UnverifiedCite[] =>
    citeMarks(text).length === 0 ? [] : checkStored(text, new Set(sources.flatMap((s) => sourceCiteKey(s) ?? [])), facts?.() ?? citeMaterialsOf(factsDeps(), repo().materials(conversationId)));

  /** What a finished answer's cites are checked and stamped against: the session's materials as they are when the answer is in. */
  const turnMaterials = (t: Turn): TurnMaterials => {
    const rows = repo().materials(t.conversationId);
    const scope = t.session?.scope ?? undefined;
    const check = citeMaterialsOf(factsDeps(), rows, scope);
    return {
      check,
      of: (key) => {
        const row = rows.find((r) => r.key === key && r.state === 'active');
        const held = check.get(key);
        const revisionId = scope?.materials.get(key)?.revisionId ?? row?.revisionId ?? null;
        if (row === undefined || revisionId === null || held === undefined || held === 'removed' || held === 'inactive') return null;
        if (held.kind === 'pdf') return { revisionId, kind: 'pdf' };
        return row.type === 'video' || row.type === 'audio' ? { revisionId, kind: 'time', media: row.type, durationMs: held.durationMs } : null;
      },
    };
  };

  const shaOf = (itemId: string | null): string | null => {
    if (itemId === null) return null;
    const c = d.context();
    const item = c.repo.getItem(itemId);
    return (item && c.repo.getAsset(item.assetId)?.sha256) ?? null;
  };

  /** The earlier turn as the prompt replays it: what its passages were, told shortly and not sent again. */
  const replayTurnOf = (r: ReturnType<ConversationsRepository['replayTurns']>[number], scope: AcpScope): ReplayTurn => ({
    question: r.question, answer: r.answer,
    passages: r.passages.map((p) => ({ n: p.n, where: replayWhereOf(p, scope, p.key), question: p.question })),
  });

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
        scope.activeTurn = { tutorMessageId: t.tutorMessageId, passages: t.attached.map((a) => turnPassageOf(a, s.images)), pagesReturned: 0, cuesReturned: 0, searches: 0 };
        // The text a turn reads from is prepared first: a file whose text or paragraphs are not there yet goes to the front of the queue.
        prioritizeScope([...scope.materials.values()].map((m) => ({ key: m.key, sha256: m.sha256, kind: m.material.kind })), t.onScreen);
        keepSession(t, s);
        // A new ACP session that is not a resume knows nothing of this conversation: its first prompt carries it.
        const replay = s.firstPrompt && s.resumedBy === 'new' ? replayWindow(repo().replayTurns(t.conversationId, t.userSeq).map((r) => replayTurnOf(r, scope))) : null;
        const keyed = scope.materials.size > 1;
        const built = buildPrompt({
          nonce: scope.nonce, materials: promptMaterialsOf(scope), activeMaterials: scope.materials.size, first: s.firstPrompt, replay,
          passages: t.attached.map((a) => promptPassageOf(a, { nonce: scope.nonce, images: s.images, keyed })),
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
        conversationId: t.conversationId, tutorMessageId: t.tutorMessageId, userMessageId: t.userMessageId,
        materials: () => turnMaterials(t),
        judge: (text, sources) => judgeStored(t.conversationId, text, sources),
        chunkOf: (key, pageIndex, para) => {
          const sha = s.scope?.materials.get(key)?.sha256 ?? shaOf(repo().materials(t.conversationId).find((r) => r.key === key)?.itemId ?? null);
          return sha === null ? null : (d.context().text.paragraphs(sha, pageIndex)[para]?.id ?? null);
        },
        blocks, beforeAnswer: t.beforeAnswer,
      });
      if (end.phase === 'abandoned' || shuttingDown) return;
      // A turn the agent never answered may not have reached it: the next prompt carries the head again. One never
      // sent leaves the session as it was.
      if (prompted) s.firstPrompt = !end.answered;
      // The adapter may live on without the session: the next send starts a process and resumes there.
      if (end.code === 'AGENT_EXITED') void d.backend.close(s).catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
      // The pair may have taken its conversation with it.
      gone = repo().conversation(t.conversationId) === undefined;
      sessionsChanged(gone ? 'deleted' : 'updated', t);
    } catch (e) {
      tutorLog('turn-failed', { code: codeOf(e) });
      if (shuttingDown) return;
      try {
        // What was saved while the answer came stays, as a turn failed during its answer keeps its text; no source is stored, so nothing
        // that went wrong while checking one can leave the answer streaming.
        const r = repo();
        const text = r.message(t.tutorMessageId)?.text ?? '';
        r.finishTurn(t.tutorMessageId, { status: 'failed', text, stopReason: null, errorCode: 'INTERNAL', verified: [] }, d.now());
      } catch {
        // The row is gone or already ended; the event below still ends the turn on screen.
      }
      emitTurn(t.agent, { conversationId: t.conversationId, messageId: t.tutorMessageId, kind: 'failed', phase: 'during', code: 'INTERNAL' });
      sessionsChanged('updated', t);
    } finally {
      if (t.session?.scope?.activeTurn?.tutorMessageId === t.tutorMessageId) t.session.scope.activeTurn = null;
      if (active === t) active = null;
      d.supervisor.streaming(t.key, false);
      d.supervisor.touch();
      if (gone) void removeWorkFolders([t.conversationId]);
      // A material changed while the answer came: the process that held the old scope and tool list ends with it.
      else if (t.closeAfter && !shuttingDown) void d.supervisor.closeConversation(t.conversationId).catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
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

  /** A session's own answer is streaming: a material cannot be added or taken out until it ends. */
  const refuseOwnAnswer = (conversationId: string) => {
    if (active?.conversationId === conversationId) throw new LearnError('AGENT_BUSY', 'Another answer is streaming.');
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
    const rows = activeRows(c.id);
    const mats = scopeMaterialsOf(factsDeps(), rows, { key: 'A', snapshot: null });
    const onScreen = onScreenFor(rows, mats, i.itemId, i.reader);
    if (onScreen === null) throw invalid();
    const messages = ctx.conversations.thread(c.id).messages;
    // Only the conversation's last answer: what follows it would be asked again out of its place.
    if (messages.at(-1)?.id !== failed.id) throw invalid();
    const question = messages.find((m) => m.seq === failed.seq - 1 && m.role === 'user');
    if (!question) throw invalid();
    // The passages go again with the question: each is of a material the session still holds, at the revision the tools read.
    const stored = ctx.conversations.passagesOf(question.id);
    if (stored.length !== question.passages.length) throw invalid();
    if (stored.some((p) => { const m = mats.find((x) => x.key === p.key); return m === undefined || m.revisionId !== p.revisionId; })) throw invalid();
    return { agent, ctx, c, key, rows, onScreen, question, stored };
  };

  /** tutor:ask up to the rows it writes; the agent's part runs after it answers (launch). */
  const askNow = (i: TutorAskInput): TutorAskAnswer => {
    const agent = precheck();
    const asked = keyOf(i.itemId, i.conversationId);
    const busy = busyTurn(asked);
    if (busy === 'unknown') throw new LearnError('AGENT_BUSY', 'Another answer is streaming.');
    if (busy !== null) return { busyWith: { conversationId: busy.conversationId, messageId: busy.tutorMessageId } };
    const ctx = d.context();
    const pending = i.materials ?? [];
    const given = i.passages ?? [];
    if (i.conversationId !== null && pending.length > 0) throw invalid();
    const basket = basketOf(ctx, i.itemId, i.conversationId, pending, i.reader);
    if (basket === null || !fits(basket, i.reader)) throw invalid();
    // The two things the input schema says, held again for a caller that did not parse it.
    if (i.text.trim() === '' && !given.some((p) => p.question !== undefined)) throw invalid();
    const checked = checkPassages({ mats: basket.mats, trackRefs: (id) => ctx.subtitles.trackRefs(id), cueSpan: (sha, from, to) => ctx.subtitles.cueSpan(sha, from, to) }, given);
    if (!checked.ok) {
      // Only the size of what was refused: a picture, its base64, a region's text and a question never reach a log.
      tutorLog('passage-refused', { code: 'VALIDATION_FAILED', bytes: checked.bytes });
      throw invalid();
    }
    const on = basket.mats.find((m) => m.key === basket.onScreen)!;
    const time = isTimeSnapshot(i.reader) ? i.reader : null;
    const textCount = checked.attached.filter((a) => a.kind === 'text' || a.kind === 'cues').length;
    const b = ctx.conversations.beginTurn({
      conversationId: i.conversationId, itemId: i.itemId, revisionId: on.revisionId, agent,
      openedAt: time ? { kind: 'time', ms: time.timeMs } : { kind: 'page', pageIndex: (i.reader as { pageIndex: number }).pageIndex },
      materials: i.conversationId === null ? basket.rows.slice(1).map((r) => ({ itemId: r.itemId!, title: r.title })) : [],
      user: {
        kind: 'question', text: i.text,
        // The rest of what was sent is known once the prompt is built; the materials are the turn's scope now, so the line the window draws
        // while the answer comes does not say less than the agent was let read.
        sent: { selection: textCount, replayedTurns: 0, preamble: false, materials: basket.mats.length },
        passages: checked.records,
      },
      now: d.now(),
    });
    // The session's home is the material the first question's tab showed; a new session's tab is A.
    const key: SessionKey = { itemId: b.created ? i.itemId : asked.itemId, conversationId: b.conversationId };
    if (b.created) {
      d.supervisor.rekey(asked, key);
      sessionsChanged('created', { itemIds: [i.itemId], conversationId: b.conversationId });
    }
    const onScreen = b.created ? 'A' : basket.onScreen;
    const conversation = conversationInput(b.conversationId, agent, onScreen, i.reader);
    launch({
      key, agent, conversationId: b.conversationId, itemIds: basket.rows.map((r) => r.itemId!), onScreen, reader: i.reader,
      userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId, userSeq: ctx.conversations.message(b.userMessageId)!.seq, question: i.text,
      attached: checked.attached, beforeAnswer: 'drop-pair', session: null, stopped: false, closeAfter: false,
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

  /** A change in a session's materials: an idle process closes, a live scope drops what left (P-15). A local function, so a handler passed unbound still works. */
  const materialsChanged = (conversationIds: readonly string[]): void => {
    for (const id of conversationIds) {
      const t = active?.conversationId === id ? active : null;
      if (t === null) {
        // An idle process holds the old scope and tool list; the next question starts a new one.
        void d.supervisor.closeConversation(id).catch((e: unknown) => tutorLog('agent-close-failed', { code: codeOf(e) }));
        continue;
      }
      // The answer in flight goes on, but what left the session (a trashed material: adding and removing wait for the answer) is no longer readable.
      t.closeAfter = true;
      const scope = t.session?.scope;
      if (scope) {
        const rows = repo().materials(id);
        for (const key of [...scope.materials.keys()]) if (rows.find((r) => r.key === key)?.state !== 'active') scope.materials.delete(key);
      }
    }
  };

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
      d.supervisor.view(v === null ? null : keyOf(v.itemId, v.conversationId));
    },

    async warm(i) {
      try {
        const tutor = tutorPrefs();
        const agent = tutor.agent;
        if (shuttingDown || !consented(tutor) || agent === null) return;
        const report = d.detector.cachedReport();
        if (report === null || statusOf(report, agent)?.state !== 'ready') return;
        const key = keyOf(i.itemId, i.conversationId);
        if (busyTurn(key) !== null) return;
        const ctx = d.context();
        const basket = basketOf(ctx, i.itemId, i.conversationId, [], null);
        if (basket === null) return;
        const conversation = i.conversationId === null ? null : conversationInput(i.conversationId, agent, basket.onScreen, null);
        d.backend.start({ key, agent, conversation }).catch(() => {});
        prioritizeScope(basket.mats.map((m) => ({ key: m.key, sha256: m.sha256, kind: m.material.kind })), basket.onScreen);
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
      const { agent, ctx, c, key, rows, onScreen, question, stored } = r;
      const rt = ctx.conversations.retryTurn(i.messageId, agent, d.now());
      // The notes and cards its proposals made stay with no origin (P-25): the windows that hold them read them again, so their rows drop "튜터 제안에서 저장한 노트".
      for (const itemId of rt.unlinked) tell(() => d.emitAnnotations({ itemId, reason: 'unlinked' }));
      const durations = new Map(scopeMaterialsOf(factsDeps(), rows, { key: onScreen, snapshot: i.reader }).map((m) => [m.key, m.material.kind === 'time' ? m.material.durationMs : null] as const));
      // The same blocks, pictures and questions go again, from the stored rows: they are the ones the question was asked with.
      const conversation = conversationInput(c.id, agent, onScreen, i.reader);
      launch({
        key, agent, conversationId: c.id, itemIds: rows.map((m) => m.itemId!), onScreen, reader: i.reader,
        userMessageId: rt.userMessageId, tutorMessageId: rt.tutorMessageId, userSeq: question.seq, question: question.text,
        attached: stored.map((p) => attachedOf(p, (k) => durations.get(k) ?? null)), beforeAnswer: 'keep-failed', session: null, stopped: false, closeAfter: false,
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
      const rows = activeRows(c.id);
      const mats = scopeMaterialsOf(factsDeps(), rows, { key: 'A', snapshot: null });
      const onScreen = onScreenFor(rows, mats, i.itemId, i.reader);
      if (onScreen === null) throw invalid();
      const on = mats.find((m) => m.key === onScreen)!;
      // The answer's stored sources decide, as its bubble judges it; what is held here only tells the clocks of the instruction their lengths (the reader's for the recording on screen, main's for the rest).
      const inScope = scopeMaterialsOf(factsDeps(), rows, { key: onScreen, snapshot: i.reader });
      const held = { materials: new Map(inScope.map((m) => [m.key, scopeMaterialOf(m)] as const)) };
      const targets = regroundTargets({ unverified: judgeStored(c.id, doubted.text, last.sources) });
      if (targets.length === 0) throw invalid();
      const keyed = rows.length > 1 || targets.some((x) => x.key !== 'A');
      const text = regroundCitesInstruction(targets, {
        keyed,
        clock: (ms, key) => { const m = held.materials.get(key)?.material; return formatClock(ms, m?.kind === 'time' && m.durationMs !== null ? m.durationMs : ms); },
      });
      const b = ctx.conversations.beginTurn({
        conversationId: c.id, itemId: on.itemId, revisionId: on.revisionId, agent,
        openedAt: isTimeSnapshot(i.reader) ? { kind: 'time', ms: i.reader.timeMs } : { kind: 'page', pageIndex: i.reader.pageIndex },
        user: { kind: 'reground', text, sent: { selection: 0, replayedTurns: 0, preamble: false, materials: mats.length }, passages: [] }, now: d.now(),
      });
      const conversation = conversationInput(c.id, agent, onScreen, i.reader);
      launch({
        key: { itemId: c.itemId, conversationId: c.id }, agent, conversationId: c.id, itemIds: rows.map((m) => m.itemId!), onScreen, reader: i.reader,
        userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId, userSeq: ctx.conversations.message(b.userMessageId)!.seq, question: text,
        attached: [], beforeAnswer: 'drop-pair', session: null, stopped: false, closeAfter: false,
      }, conversation);
      return { userMessageId: b.userMessageId, tutorMessageId: b.tutorMessageId };
    },

    addMaterial(i) {
      const c = repo().conversation(i.conversationId);
      if (!c) throw invalid();
      refuseOwnAnswer(c.id);
      const m = repo().addMaterial(i.conversationId, i.itemId, d.now());
      sessionsChanged('materials', { itemIds: [...new Set([c.itemId, i.itemId])], conversationId: c.id });
      materialsChanged([c.id]);
      return m;
    },

    removeMaterial(i) {
      const c = repo().conversation(i.conversationId);
      if (!c) throw invalid();
      refuseOwnAnswer(c.id);
      const itemId = repo().materials(c.id).find((m) => m.key === i.key)?.itemId ?? null;
      repo().removeMaterial(i.conversationId, i.key, d.now());
      sessionsChanged('materials', { itemIds: [...new Set([c.itemId, ...(itemId === null ? [] : [itemId])])], conversationId: c.id });
      materialsChanged([c.id]);
    },

    materialsChanged,

    thread(conversationId) {
      const thread = repo().thread(conversationId);
      // The facts are read once for the whole thread: for the cites to judge, and the same read gives the recordings' lengths.
      let check: CiteMaterials | null = null;
      const facts = () => (check ??= citeMaterialsOf(factsDeps(), thread.materials));
      // A recording's length for the clocks that name another material's time (the tab's reader knows only its own), read only when something
      // in the thread writes such a clock: a time cite in an answer, or a sentence or screen a question carried.
      // A transcript read a tool chip or the sent list writes (a recording's range) needs its length too, though the answer cites no time.
      const writesClock = thread.messages.some((m) => (m.role === 'tutor' ? citeMarks(m.text).some((x) => x.cite.kind === 'time') || m.tools.some((c) => c.tool === 'read_transcript' && c.msFrom !== null) : m.passages.some((p) => p.kind === 'cues' || p.kind === 'frame')));
      if (writesClock && thread.materials.length > 1 && thread.materials.some((m) => m.type === 'video' || m.type === 'audio')) {
        for (const m of thread.materials) {
          const held = facts().get(m.key);
          if (held !== undefined && held !== 'removed' && held !== 'inactive' && held.kind === 'time') m.durationMs = held.durationMs;
        }
      }
      for (const m of thread.messages) {
        if (m.role !== 'tutor') continue;
        // An answer with no cite has nothing to judge, and its sources are not read for it.
        m.unverified = m.status === 'streaming' ? null : judgeStored(conversationId, m.text, m.sources, facts);
      }
      return thread;
    },

    materialLengths(conversationId) {
      const lengths = new Map<MaterialKey, number | null>();
      for (const [key, held] of citeMaterialsOf(factsDeps(), repo().materials(conversationId))) {
        if (held !== 'removed' && held !== 'inactive' && held.kind === 'time') lengths.set(key, held.durationMs);
      }
      return lengths;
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
