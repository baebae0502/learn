import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationsRepository, LibraryRepository, ReadingRepository, SubtitlesRepository, TextRepository, type AssetRow, type Db } from '@learn/db';
import {
  CONSENT_VERSION, LearnError, newId, nowIso, type AgentId, type AgentsReport, type AgentState, type AgentStatus, type ErrorCode, type FrameInput, type PdfSpanAnchor, type SessionsChanged,
  type TutorAskInput, type TutorTurnEvent,
} from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import type { LibraryContext } from '../library-context';
import { openPrefsStore, type PrefsStore } from '../prefs';
import type { PromptBlock, PromptOutcome, SessionUpdate } from './acp/client';
import { RpcError } from './acp/jsonrpc';
import type { AgentDetector } from './agents/detect';
import { historyDirs } from './agents/isolation';
import type { SessionKey, Supervisor } from './agents/supervisor';
import type { AgentSession, StartInput, TutorBackend } from './backend';
import { frameLead, frameUnsentLead, INSTRUCTIONS, regroundInstruction, regroundTimeInstruction } from './prompts';
import { createScopeRegistry, type ScopeRegistry } from './scope';
import { createTutorService, type TutorService } from './service';
import { tutorLog } from './log';
import { lastMs } from '../perf';

// The log line is watched; its code helpers stay real.
vi.mock('./log', async (importOriginal) => ({ ...(await importOriginal<typeof import('./log')>()), tutorLog: vi.fn() }));

const NOW = '2026-11-10T09:31:00.000Z';
const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const READER = { pageIndex: 2, pageCount: 12, outline: [{ title: 'Intro', depth: 0, pageIndex: 0 }], outlineComplete: true, outlineTotal: 1 };
const OK: PromptOutcome = { stopReason: 'end_turn', lockdown: false, model: null, inputTokens: null, outputTokens: null };
const ANSWER = '답입니다.';
const span = (revisionId: string, pageIndex = 1): PdfSpanAnchor => ({
  kind: 'pdf', revisionId, precision: 'span', pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } },
});
const textOf = (b: PromptBlock): string => (b.type === 'text' ? b.text : `[${b.type}]`);
const sameKey = (a: SessionKey, b: SessionKey) => a.itemId === b.itemId && a.conversationId === b.conversationId;
const status = (id: AgentId, state: AgentState): AgentStatus => ({ id, name: id, state, cliVersion: null, adapterVersion: null, minimum: null, command: null, note: null });
const report = (claude: AgentState = 'ready', fake: AgentState = 'ready'): AgentsReport => ({ agents: [status('claude', claude)], fake: status('fake', fake) });

/** A promise the test settles by hand. */
function gate<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const p = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { p, resolve, reject };
}

/** Timers that never fire on their own: the turn's clocks stay quiet unless a test needs them. */
const quietTimers = { setTimer: () => ({}), clearTimer: () => {} };

/** The supervisor's answer reservation and its live process, as far as the service uses them. */
function fakeSupervisor() {
  let answer: SessionKey | null = null;
  let live: { key: SessionKey; agent: AgentId; streaming: boolean } | null = null;
  /** A closed process is gone: the next start is a new process and a new ACP session. */
  let generation = 0;
  const log = { views: [] as Array<SessionKey | null>, ended: [] as SessionKey[], rekeys: [] as Array<[SessionKey, SessionKey]>, closes: 0, shutdowns: [] as number[], touches: 0, timeouts: [] as unknown[], closedConversations: [] as string[] };
  /** What closeConversation waits for: its process's group ending. */
  let closing: Promise<void> = Promise.resolve();
  const sup = {
    view: (k: SessionKey | null) => log.views.push(k),
    current: () => live,
    busyWith: (key: SessionKey) => (answer && !sameKey(answer, key) ? { ...answer } : null),
    rekey(from: SessionKey, to: SessionKey) {
      log.rekeys.push([{ ...from }, { ...to }]);
      if (answer && sameKey(answer, from)) answer = { ...to };
    },
    streaming(key: SessionKey, on: boolean) {
      if (on) answer = { ...key };
      else {
        log.ended.push({ ...key });
        if (answer && sameKey(answer, key)) answer = null;
        if (live && sameKey(live.key, key)) live = { ...live, streaming: false };
      }
    },
    touch: () => {
      log.touches += 1;
    },
    close: async () => {
      log.closes += 1;
      live = null;
      generation += 1;
    },
    closeConversation: (id: string) => {
      log.closedConversations.push(id);
      return closing;
    },
    shutdown: async (ms: number) => {
      log.shutdowns.push(ms);
    },
    killNow: () => {},
    processes: () => ({ count: 0, max: 0, conversationIds: [] }),
    resetMax: () => {},
    setTimeouts: (t: unknown) => log.timeouts.push(t),
  };
  return {
    sup: sup as unknown as Supervisor<unknown>, log,
    /** What the real backend's acquire does at the call: the key is reserved for an answer. */
    reserve: (key: SessionKey) => {
      answer = { ...key };
    },
    setLive: (l: typeof live) => {
      live = l;
    },
    /** closeConversation resolves only when `until` does. */
    holdClose: (until: Promise<void>) => {
      closing = until;
    },
    generation: () => generation,
  };
}

/** One ACP session per key and agent; a stored session opened by the same agent is resumed. */
function fakeBackend(sup: ReturnType<typeof fakeSupervisor>, scopes: ScopeRegistry, order: string[], images: boolean) {
  const starts: StartInput[] = [];
  const prompts: PromptBlock[][] = [];
  const interrupts: Array<'always' | 'if-not-ended'> = [];
  const sessions = new Map<string, AgentSession>();
  let closes = 0;
  let n = 0;
  const open = (i: StartInput): AgentSession => {
    const id = `${sup.generation()}|${i.key.itemId}|${i.key.conversationId}|${i.agent}`;
    let s = sessions.get(id);
    if (!s) {
      const c = i.conversation;
      const resumed = c !== null && c.agentSessionId !== null && c.agentOfSession === i.agent;
      s = {
        key: i.key, agent: i.agent, sessionId: c === null ? null : resumed ? c.agentSessionId : `acp-${++n}`,
        scope: c === null ? null : scopes.open({ ...c.scopeInit, bindMcpSession: true }), firstPrompt: true, resumedBy: c === null ? null : resumed ? 'resume' : 'new', images,
      };
      sessions.set(id, s);
    }
    return s;
  };
  const ctl = {
    start: async (i: StartInput): Promise<AgentSession> => open(i),
    prompt: async (_s: AgentSession, _b: unknown, on: (u: SessionUpdate) => void): Promise<PromptOutcome> => {
      on({ kind: 'text', text: ANSWER });
      return OK;
    },
  };
  const backend: TutorBackend = {
    start(i) {
      starts.push(i);
      if (i.streaming) sup.reserve(i.key);
      sup.setLive({ key: { ...i.key }, agent: i.agent, streaming: i.streaming === true });
      return ctl.start(i);
    },
    prompt(s, b, on) {
      prompts.push(b);
      order.push('prompt');
      return ctl.prompt(s, b, on);
    },
    interrupt(_s, k) {
      interrupts.push(k);
    },
    async close() {
      closes += 1;
    },
    killNow: () => {},
    probe: async () => 'ok',
  };
  return { backend, ctl, starts, prompts, interrupts, sessions, open, closes: () => closes };
}

const ctxReading = (): ReadingRepository => new ReadingRepository(db);
let db: Db;
let dir: string;
beforeEach(() => {
  db = freshDb();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-tutor-service-'));
});
afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface RigOptions { consent?: boolean; agent?: AgentId | null; cached?: AgentsReport | null; online?: boolean; network?: 'online' | 'offline' | null; fakeAvailable?: boolean; emitThrows?: boolean; images?: boolean }
function rig(o: RigOptions = {}) {
  const seed = seedItem(db);
  const ctx = { db, repo: new LibraryRepository(db), conversations: new ConversationsRepository(db), text: new TextRepository(db), subtitles: new SubtitlesRepository(db), reading: new ReadingRepository(db) } as unknown as LibraryContext;
  const repo = ctx.conversations;
  const prefs: PrefsStore = openPrefsStore(fs.mkdtempSync(path.join(dir, 'prefs-')));
  if (o.consent !== false) prefs.set({ tutor: { consent: { version: CONSENT_VERSION, at: NOW }, agent: o.agent === undefined ? 'claude' : o.agent } });
  const order: string[] = [];
  const events: TutorTurnEvent[] = [];
  const sessions: SessionsChanged[] = [];
  const supCtl = fakeSupervisor();
  const scopes = createScopeRegistry();
  const be = fakeBackend(supCtl, scopes, order, o.images ?? true);
  let cached: AgentsReport | null = o.cached === undefined ? report() : o.cached;
  const detector = {
    report: vi.fn(async () => cached ?? report()),
    cachedReport: vi.fn(() => cached),
    detected: vi.fn(() => null),
    markLockedOut: vi.fn((a: AgentId) => order.push(`markLockedOut:${a}`)),
    markLogin: vi.fn((a: AgentId) => order.push(`markLogin:${a}`)),
  } satisfies AgentDetector;
  const net = { online: o.online ?? true, network: o.network ?? null };
  const prefsChanged = vi.fn();
  const prioritize = vi.fn();
  const userData = path.join(dir, 'userData');
  const service: TutorService = createTutorService({
    context: () => ctx, prefs, prefsChanged, backend: be.backend, detector, supervisor: supCtl.sup, scopes,
    isOnline: () => net.online, network: () => net.network, prioritize,
    emitTurn: (e) => {
      order.push(e.kind === 'failed' ? `emit:failed:${e.code}` : `emit:${e.kind}`);
      events.push(e);
      if (o.emitThrows) throw new Error('the window is gone');
    },
    emitSessions: (e) => {
      sessions.push(e);
      if (o.emitThrows) throw new Error('the window is gone');
    },
    userData, tutorHome: path.join(userData, 'Tutor'), home: path.join(dir, 'home'), fakeAvailable: o.fakeAvailable ?? true, now: () => NOW, timers: quietTimers,
  });
  const ask = (over: Partial<TutorAskInput> = {}): ReturnType<TutorService['ask']> =>
    service.ask({ itemId: seed.itemId, conversationId: null, text: '어텐션이 뭐야?', selection: null, reader: READER, ...over });
  const count = (table = 'messages') => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get() as number;
  /** The turn has ended: its answer was released to the supervisor. */
  const ended = (n = 1) => vi.waitFor(() => expect(supCtl.log.ended.length).toBeGreaterThanOrEqual(n), { interval: 1 });
  /** A conversation with one answered question, written as the repository would after a turn. */
  const answered = (text = ANSWER, over: { status?: 'complete' | 'stopped' | 'failed'; code?: ErrorCode | null; attached?: boolean; conversationId?: string } = {}) => {
    const t = repo.beginTurn({
      conversationId: over.conversationId ?? null, itemId: seed.itemId, revisionId: seed.revisionId, agent: 'claude', openedAt: { kind: 'page', pageIndex: 0 },
      user: { kind: 'question', text: '어텐션이 뭐야?', sent: SENT, passages: over.attached ? [{ kind: 'text', key: 'A', revisionId: seed.revisionId, anchor: span(seed.revisionId), quote: '붙인 구간의 글', label: '2쪽', question: null }] : [] }, now: NOW,
    });
    const status = over.status ?? 'complete';
    repo.finishTurn(t.tutorMessageId, {
      status, text, stopReason: status === 'failed' ? null : 'end_turn', errorCode: status === 'failed' ? (over.code ?? 'AGENT_EXITED') : null, verified: [],
    }, NOW);
    return t;
  };
  return { service, seed, ctx, repo, prefs, prefsChanged, prioritize, detector, supCtl, be, events, sessions, order, ask, count, ended, answered, net, scopes, setCached: (r: AgentsReport | null) => { cached = r; }, userData };
}

/** A conversation's work folder and Claude's records of it, made as the agent would have written them. */
function agentFolders(userData: string, conversationId: string): string[] {
  const work = path.join(userData, 'Tutor', 'work', conversationId);
  const folders = [work, ...historyDirs({ agentHome: path.join(userData, 'Tutor', 'agents', 'claude'), work, home: path.join(dir, 'home') })];
  for (const p of folders) {
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'transcript'), 'x');
  }
  return folders;
}

const askIds = (a: Awaited<ReturnType<TutorService['ask']>>) => {
  if ('busyWith' in a) throw new Error('the ask waited for another answer');
  return a;
};
const code = async (p: Promise<unknown>): Promise<ErrorCode | 'resolved'> => p.then(() => 'resolved' as const, (e: unknown) => (e instanceof LearnError ? e.code : 'INTERNAL'));

describe('the tutor service', () => {
  describe('consent (J9, M4)', () => {
    it('before consent: agents, chooseAgent, ask, resend and reground refuse, view, stop and warm do nothing — no detection, no process', async () => {
      const r = rig({ consent: false });
      expect(await code(r.service.agents({ mode: 'cached' }))).toBe('TUTOR_CONSENT_REQUIRED');
      expect(await code(r.service.chooseAgent('claude'))).toBe('TUTOR_CONSENT_REQUIRED');
      expect(await code(r.ask())).toBe('TUTOR_CONSENT_REQUIRED');
      const id = '0d4f5b8e-1c2a-4e7f-9a3b-5c6d7e8f9a01';
      expect(await code(r.service.resend({ messageId: id, reader: READER }))).toBe('TUTOR_CONSENT_REQUIRED');
      expect(await code(r.service.reground({ messageId: id, reader: READER }))).toBe('TUTOR_CONSENT_REQUIRED');
      await expect(r.service.warm({ itemId: r.seed.itemId, conversationId: null })).resolves.toBeUndefined();
      r.service.view({ itemId: r.seed.itemId, conversationId: null });
      r.service.stop(id);
      expect(r.be.starts).toEqual([]);
      expect(r.detector.report).not.toHaveBeenCalled();
      expect(r.supCtl.log.views).toEqual([]);
      expect(r.count()).toBe(0);
    });

    it('consent writes prefs.tutor.consent with its version and tells the windows', () => {
      const r = rig({ consent: false });
      r.service.consent();
      expect(r.prefs.get().tutor).toEqual({ consent: { version: CONSENT_VERSION, at: NOW }, agent: null });
      expect(r.prefsChanged).toHaveBeenCalledTimes(1);
    });
  });

  describe('choosing the agent', () => {
    it('writes prefs.tutor.agent for a ready agent; AGENT_NOT_READY for one that is not', async () => {
      const r = rig({ agent: null, cached: report('login') });
      expect(await code(r.service.chooseAgent('claude'))).toBe('AGENT_NOT_READY');
      expect(r.prefs.get().tutor.agent).toBeNull();
      await r.service.chooseAgent('fake');
      expect(r.prefs.get().tutor.agent).toBe('fake');
      expect(r.prefsChanged).toHaveBeenCalledTimes(1);
      const packaged = rig({ agent: null, fakeAvailable: false });
      expect(await code(packaged.service.chooseAgent('fake'))).toBe('AGENT_NOT_READY');
    });

    it('closes the idle process of another agent, not one that is answering (C1)', async () => {
      const r = rig();
      const key = { itemId: r.seed.itemId, conversationId: null };
      r.supCtl.setLive({ key, agent: 'claude', streaming: true });
      await r.service.chooseAgent('fake');
      expect(r.supCtl.log.closes).toBe(0);
      r.supCtl.setLive({ key, agent: 'claude', streaming: false });
      await r.service.chooseAgent('claude');
      expect(r.supCtl.log.closes).toBe(0);
      await r.service.chooseAgent('fake');
      expect(r.supCtl.log.closes).toBe(1);
    });
  });

  describe('a question\'s refusals before any row (J49, P-28, P-35)', () => {
    it('offline: OFFLINE, no row, no start — the fake agent skips the real check but follows the test hook', async () => {
      const r = rig({ online: false });
      expect(await code(r.ask())).toBe('OFFLINE');
      expect([r.count(), r.be.starts.length]).toEqual([0, 0]);
      r.net.network = 'online';
      askIds(await r.ask());
      await r.ended();

      const f = rig({ agent: 'fake', online: false });
      askIds(await f.ask());
      await f.ended();
      f.net.network = 'offline';
      const before = f.count();
      expect(await code(f.ask())).toBe('OFFLINE');
      expect(f.count()).toBe(before);
    });

    it('a chosen agent the cached report has as not ready: AGENT_NOT_READY (AGENT_LOGIN for a login), no row', async () => {
      const r = rig({ cached: report('adapter') });
      expect(await code(r.ask())).toBe('AGENT_NOT_READY');
      r.setCached(report('login'));
      expect(await code(r.ask())).toBe('AGENT_LOGIN');
      expect([r.count(), r.be.starts.length]).toEqual([0, 0]);
      const none = rig({ agent: null });
      expect(await code(none.ask())).toBe('AGENT_NOT_READY');
    });

    it('no cached report (I5): the rows are written and answered at once; a detection that finds it not ready fails before the answer, leaving no row', async () => {
      const r = rig({ cached: null });
      const started = gate<AgentSession>();
      r.be.ctl.start = () => started.p;
      const a = askIds(await r.ask());
      expect(r.count()).toBe(2);
      expect(r.detector.report).not.toHaveBeenCalled();
      started.reject(new LearnError('AGENT_NOT_READY', 'not ready'));
      await r.ended();
      expect(r.events).toEqual([{ conversationId: a.conversationId, messageId: a.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_NOT_READY' }]);
      expect(r.count()).toBe(0);
      expect(r.count('conversations')).toBe(0);
      expect(r.sessions.map((s) => s.reason)).toEqual(['created', 'deleted']);
    });

    it('another session is answering: the turn it waits for, no row (P-35)', async () => {
      const r = rig();
      const started = gate<AgentSession>();
      r.be.ctl.start = () => started.p;
      const first = askIds(await r.ask());
      const other = seedItem(db);
      const rows = r.count();
      await expect(r.ask({ itemId: other.itemId })).resolves.toEqual({ busyWith: { conversationId: first.conversationId, messageId: first.tutorMessageId } });
      expect(r.count()).toBe(rows);
      expect(r.be.starts).toHaveLength(1);
    });

    it('a conversation of another item, a trashed item, or a passage of another revision: VALIDATION_FAILED, no row', async () => {
      const r = rig();
      const a = r.answered();
      const other = seedItem(db);
      const rows = r.count();
      expect(await code(r.ask({ itemId: other.itemId, conversationId: a.conversationId }))).toBe('VALIDATION_FAILED');
      expect(await code(r.ask({ selection: { anchor: span(other.revisionId), text: '구간' } }))).toBe('VALIDATION_FAILED');
      const video = seedItem(db, { type: 'video' });
      expect(await code(r.ask({ itemId: video.itemId }))).toBe('VALIDATION_FAILED');
      r.ctx.repo.trash([other.itemId]);
      expect(await code(r.ask({ itemId: other.itemId }))).toBe('VALIDATION_FAILED');
      expect(r.count()).toBe(rows);
      expect(r.be.starts).toEqual([]);
    });
  });

  describe('a question', () => {
    it('times its work in main up to the rows it writes, for tutor-perf (__learnLastMs.tutorAsk), a refused one too', async () => {
      const r = rig();
      delete lastMs.tutorAsk;
      askIds(await r.ask());
      expect(lastMs.tutorAsk).toBeGreaterThanOrEqual(0);
      await r.ended();
      delete lastMs.tutorAsk;
      expect(await code(r.ask({ itemId: '0d4f5b8e-1c2a-4e7f-9a3b-5c6d7e8f9a01' }))).toBe('VALIDATION_FAILED');
      expect(lastMs.tutorAsk).toBeGreaterThanOrEqual(0);
    });

    it('answers with the rows before the agent starts, the key reserved at that moment (I3)', async () => {
      const r = rig();
      const started = gate<AgentSession>();
      r.be.ctl.start = () => started.p;
      const a = askIds(await r.ask());
      expect(r.repo.message(a.userMessageId)).toMatchObject({ role: 'user', kind: 'question', text: '어텐션이 뭐야?' });
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ role: 'tutor', status: 'streaming' });
      const key = { itemId: r.seed.itemId, conversationId: a.conversationId };
      expect(r.supCtl.sup.busyWith({ itemId: 'another', conversationId: null })).toEqual(key);
      expect(r.supCtl.log.rekeys).toEqual([[{ itemId: r.seed.itemId, conversationId: null }, key]]);
      expect(r.be.starts[0]).toMatchObject({ key, agent: 'claude', streaming: true, conversation: { id: a.conversationId, agentSessionId: null, agentOfSession: 'claude' } });
      expect(r.sessions).toEqual([{ reason: 'created', itemIds: [r.seed.itemId], conversationIds: [a.conversationId] }]);
      started.resolve(r.be.open(r.be.starts[0]!));
      await r.ended();
      expect(r.supCtl.log.ended).toEqual([key]);
      expect(r.supCtl.sup.busyWith({ itemId: 'another', conversationId: null })).toBeNull();
    });

    it('sends the instructions, the passage and the question; keeps what was sent, the session it opened, and the answer (P-15)', async () => {
      const r = rig();
      const a = askIds(await r.ask({ selection: { anchor: span(r.seed.revisionId), text: '붙인 구간의 글' } }));
      await r.ended();
      const s = r.be.sessions.values().next().value!;
      const blocks = r.be.prompts[0]!.map(textOf);
      expect(blocks[0]).toBe(INSTRUCTIONS(s.scope!.nonce));
      expect(blocks[1]).toContain('page 2');
      expect(blocks[1]).toContain('붙인 구간의 글');
      expect(blocks.at(-1)).toBe('어텐션이 뭐야?');
      expect(r.repo.thread(a.conversationId).messages.map((m) => [m.role, m.status, m.text, m.sent])).toEqual([
        ['user', 'complete', '어텐션이 뭐야?', { selection: 1, replayedTurns: 0, preamble: true }],
        ['tutor', 'complete', ANSWER, null],
      ]);
      expect(r.repo.conversation(a.conversationId)).toMatchObject({ agent: 'claude', agentSessionId: s.sessionId });
      expect(s.scope).toMatchObject({ onScreen: 'A', activeTurn: null });
      expect(s.scope!.materials.get('A')!.material).toMatchObject({ kind: 'pdf', pageCount: 12, readerPage: 2, outline: { entries: READER.outline, complete: true, total: 1 } });
      expect(s.firstPrompt).toBe(false);
      expect(r.prioritize).toHaveBeenCalledWith(r.seed.asset.sha256);
      expect(r.events.map((e) => e.kind)).toEqual(['text', 'done']);
      expect(r.sessions.map((e) => e.reason)).toEqual(['created', 'updated']);
      expect(r.supCtl.log.touches).toBe(1);
    });

    it('the scope holds the turn while it runs', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const a = askIds(await r.ask({ selection: { anchor: span(r.seed.revisionId), text: '붙인 구간의 글' } }));
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      const s = r.be.sessions.values().next().value!;
      // The selection is the question's one passage, a text one of the material on screen, on the page it was made on (span's page).
      expect(s.scope!.activeTurn).toEqual({
        tutorMessageId: a.tutorMessageId, pagesReturned: 0, cuesReturned: 0, searches: 0,
        passages: [{ n: 1, key: 'A', kind: 'text', pageIndex: 1, startMs: null, endMs: null, image: null }],
      });
      answer.resolve(OK);
      await r.ended();
      expect(s.scope!.activeTurn).toBeNull();
    });

    it('a start that fails before the answer leaves no row and tells failed{before}', async () => {
      const r = rig();
      r.be.ctl.start = async () => {
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.events).toEqual([{ conversationId: a.conversationId, messageId: a.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_START_FAILED' }]);
      expect([r.count(), r.count('conversations')]).toEqual([0, 0]);
      expect(r.sessions.map((s) => s.reason)).toEqual(['created', 'deleted']);
    });

    it('a question to a switched agent opens a new ACP session, replays the earlier turns and records the new agent (J23)', async () => {
      const r = rig();
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.repo.conversation(a.conversationId)).toMatchObject({ agent: 'claude', agentSessionId: 'acp-1' });
      await r.service.chooseAgent('fake');
      askIds(await r.ask({ conversationId: a.conversationId, text: '다음 질문' }));
      await r.ended(2);
      expect(r.be.starts[1]).toMatchObject({ agent: 'fake', conversation: { id: a.conversationId, agentSessionId: 'acp-1', agentOfSession: 'claude' } });
      const blocks = r.be.prompts[1]!.map(textOf);
      const s = [...r.be.sessions.values()].find((x) => x.agent === 'fake')!;
      expect(blocks[0]).toBe(INSTRUCTIONS(s.scope!.nonce));
      expect(blocks[1]).toContain(`LEARN-HISTORY ${s.scope!.nonce}`);
      expect(blocks[1]).toContain('어텐션이 뭐야?');
      expect(blocks[1]).toContain(ANSWER);
      expect(blocks.at(-1)).toBe('다음 질문');
      expect(r.repo.conversation(a.conversationId)).toMatchObject({ agent: 'fake', agentSessionId: 'acp-2' });
      expect(r.repo.thread(a.conversationId).messages[2]!.sent).toEqual({ selection: 0, replayedTurns: 1, preamble: true });
    });

    it('stop interrupts the running turn once, if-not-ended; another message is not stopped', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const a = askIds(await r.ask());
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      r.service.stop(a.userMessageId);
      expect(r.be.interrupts).toEqual([]);
      r.service.stop(a.tutorMessageId);
      expect(r.be.interrupts).toEqual(['if-not-ended']);
      answer.resolve({ ...OK, stopReason: 'cancelled' });
      await r.ended();
      expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'stopped' });
    });

    it('stopConversation stops the answer of that session only (a deleted session keeps no answer coming)', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const a = askIds(await r.ask());
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      r.service.stopConversation('9f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b');
      expect(r.be.interrupts).toEqual([]);
      r.service.stopConversation(a.conversationId);
      expect(r.be.interrupts).toEqual(['if-not-ended']);
      answer.resolve({ ...OK, stopReason: 'cancelled' });
      await r.ended();
      expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'stopped' });
      r.service.stopConversation(a.conversationId); // nothing runs any more
      expect(r.be.interrupts).toEqual(['if-not-ended']);
    });

    it('a stop before the ACP session is ready ends the answer stopped and costs the session nothing: its next prompt still carries the head and the replay', async () => {
      const r = rig();
      const prior = r.answered();
      const setSent = vi.spyOn(r.repo, 'setSent');
      const started = gate<AgentSession>();
      r.be.ctl.start = () => started.p;
      const a = askIds(await r.ask({ conversationId: prior.conversationId }));
      r.service.stop(a.tutorMessageId);
      const s = r.be.open(r.be.starts[0]!);
      started.resolve(s);
      await r.ended();
      expect(r.be.prompts).toEqual([]);
      expect(r.events).toEqual([{ conversationId: prior.conversationId, messageId: a.tutorMessageId, kind: 'done', status: 'stopped', stopReason: 'cancelled', sources: [] }]);
      const thread = r.repo.thread(prior.conversationId).messages;
      expect(thread.map((m) => [m.id, m.status, m.text, m.stopReason])).toEqual([
        [prior.userMessageId, 'complete', '어텐션이 뭐야?', null], [prior.tutorMessageId, 'complete', ANSWER, 'end_turn'],
        [a.userMessageId, 'complete', '어텐션이 뭐야?', null], [a.tutorMessageId, 'stopped', '', 'cancelled'],
      ]);
      expect(setSent).not.toHaveBeenCalled();
      expect(thread[2]!.sent).toEqual({ selection: 0, replayedTurns: 0, preamble: false });
      expect(r.repo.conversation(prior.conversationId)!.agentSessionId).toBeNull();
      expect(s.firstPrompt).toBe(true);
      expect(s.scope!.activeTurn).toBeNull();

      r.be.ctl.start = async (i) => r.be.open(i);
      askIds(await r.ask({ conversationId: prior.conversationId, text: '다시 묻기' }));
      await r.ended(2);
      const blocks = r.be.prompts[0]!.map(textOf);
      expect(blocks[0]).toBe(INSTRUCTIONS(s.scope!.nonce));
      expect(blocks[1]).toContain(`LEARN-HISTORY ${s.scope!.nonce}`);
      expect(blocks.at(-1)).toBe('다시 묻기');
      expect(s.firstPrompt).toBe(false);
    });

    it('a turn whose storage fails ends anyway: failed INTERNAL, the key released, the scope\'s turn cleared', async () => {
      const r = rig();
      vi.spyOn(r.repo, 'finishTurn').mockImplementationOnce(() => {
        throw new LearnError('INTERNAL', 'disk');
      });
      const a = askIds(await r.ask());
      await r.ended();
      const s = r.be.sessions.values().next().value!;
      expect(r.events.at(-1)).toEqual({ conversationId: a.conversationId, messageId: a.tutorMessageId, kind: 'failed', phase: 'during', code: 'INTERNAL' });
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'INTERNAL' });
      expect(s.scope!.activeTurn).toBeNull();
      expect(r.supCtl.sup.busyWith({ itemId: 'another', conversationId: null })).toBeNull();
      askIds(await r.ask());
      await r.ended(2);
      expect(r.events.at(-1)).toMatchObject({ kind: 'done', status: 'complete' });
    });

    it('a turn that fails after its text was saved keeps that text, as a turn failed during its answer does', async () => {
      const r = rig();
      // Past the save threshold: written at once, while the answer comes.
      const long = '가'.repeat(2_500);
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: long });
        return OK;
      };
      vi.spyOn(r.repo, 'finishTurn').mockImplementationOnce(() => {
        throw new LearnError('INTERNAL', 'disk');
      });
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.events.at(-1)).toEqual({ conversationId: a.conversationId, messageId: a.tutorMessageId, kind: 'failed', phase: 'during', code: 'INTERNAL' });
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'INTERNAL', text: long });
    });

    it('a window that cannot be told strands nothing: an emit that throws is logged by its code and the turn still ends', async () => {
      const r = rig({ emitThrows: true });
      vi.mocked(tutorLog).mockClear();
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'complete', text: ANSWER });
      expect(r.events.map((e) => e.kind)).toEqual(['text', 'done']);
      expect(r.sessions.map((e) => e.reason)).toEqual(['created', 'updated']);
      expect(vi.mocked(tutorLog).mock.calls.filter(([event]) => event === 'emit-failed')).toEqual([
        ['emit-failed', { code: 'Error' }], ['emit-failed', { code: 'Error' }], ['emit-failed', { code: 'Error' }], ['emit-failed', { code: 'Error' }],
      ]);
      expect(r.supCtl.sup.busyWith({ itemId: 'another', conversationId: null })).toBeNull();
      r.be.ctl.start = async () => {
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      askIds(await r.ask());
      await r.ended(2);
      expect(r.count('conversations')).toBe(1);
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'before', code: 'AGENT_START_FAILED' });
    });

    it('a lockdown marks the agent locked out before the failure is told (P-26)', async () => {
      const r = rig();
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'tool', call: { toolCallId: 'b', title: 'Bash', kind: 'execute', toolName: null, rawInput: null }, learn: false });
        return { ...OK, stopReason: 'cancelled', lockdown: true };
      };
      askIds(await r.ask());
      await r.ended();
      expect(r.detector.markLockedOut).toHaveBeenCalledWith('claude');
      expect(r.order.slice(-2)).toEqual(['markLockedOut:claude', 'emit:failed:AGENT_LOCKDOWN']);
    });

    it('a turn that got no answer leaves the next prompt the session\'s first (M12)', async () => {
      const r = rig();
      const prior = r.answered();
      r.be.ctl.prompt = async () => {
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      askIds(await r.ask({ conversationId: prior.conversationId }));
      await r.ended();
      const s = r.be.sessions.values().next().value!;
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'before', code: 'AGENT_TIMEOUT' });
      expect(s.firstPrompt).toBe(true);
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: ANSWER });
        return OK;
      };
      askIds(await r.ask({ conversationId: prior.conversationId }));
      await r.ended(2);
      expect(textOf(r.be.prompts[1]![0]!)).toBe(INSTRUCTIONS(s.scope!.nonce));
      expect(s.firstPrompt).toBe(false);
    });

    it('an answer that ends AGENT_EXITED closes that process, so the next question resumes on a new one (P-38)', async () => {
      const r = rig();
      askIds(await r.ask());
      await r.ended();
      expect(r.be.closes()).toBe(0);
      r.be.ctl.prompt = async () => {
        throw new RpcError(-32002, 'Resource not found', { sessionId: 'acp-1' });
      };
      askIds(await r.ask());
      await r.ended(2);
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', code: 'AGENT_EXITED' });
      expect(r.be.closes()).toBe(1);
    });

    it('a login the agent reports at its first prompt: markLogin once, before the failure is told (I3)', async () => {
      const r = rig();
      r.be.ctl.prompt = async () => {
        throw new RpcError(-32000, 'Authentication required');
      };
      askIds(await r.ask());
      await r.ended();
      expect(r.detector.markLogin).toHaveBeenCalledTimes(1);
      expect(r.detector.markLogin).toHaveBeenCalledWith('claude');
      expect(r.order).toEqual(['prompt', 'markLogin:claude', 'emit:failed:AGENT_LOGIN']);
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'before', code: 'AGENT_LOGIN' });

      const s = rig();
      s.be.ctl.start = async () => {
        throw new LearnError('AGENT_LOGIN', 'login');
      };
      askIds(await s.ask());
      await s.ended();
      expect(s.detector.markLogin).toHaveBeenCalledTimes(1);
      expect(s.order).toEqual(['markLogin:claude', 'emit:failed:AGENT_LOGIN']);
    });

    it('a quit while the agent starts: when the start then resolves nothing is written, started or told, the answer stays streaming (I2)', async () => {
      const r = rig();
      const setSent = vi.spyOn(r.repo, 'setSent');
      const setAgentSession = vi.spyOn(r.repo, 'setAgentSession');
      const started = gate<AgentSession>();
      r.be.ctl.start = () => started.p;
      const a = askIds(await r.ask());
      await r.service.shutdown(2000);
      expect(r.be.interrupts).toEqual([]);
      started.resolve(r.be.open(r.be.starts[0]!));
      await r.ended();
      expect(setSent).not.toHaveBeenCalled();
      expect(setAgentSession).not.toHaveBeenCalled();
      expect(r.prioritize).not.toHaveBeenCalled();
      expect(r.be.prompts).toEqual([]);
      expect(r.events).toEqual([]);
      expect(r.sessions.map((e) => e.reason)).toEqual(['created']);
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'streaming' });
    });

    it('once quitting began nothing new is asked, detected or started: CANCELLED, no row', async () => {
      const r = rig();
      const failed = r.answered('부분', { status: 'failed' });
      const doubted = r.answered('x [[p2]]');
      const rows = r.count();
      await r.service.shutdown(2000);
      expect(await code(r.ask())).toBe('CANCELLED');
      expect(await code(r.service.resend({ messageId: failed.tutorMessageId, reader: READER }))).toBe('CANCELLED');
      expect(await code(r.service.reground({ messageId: doubted.tutorMessageId, reader: READER }))).toBe('CANCELLED');
      expect(await code(r.service.agents({ mode: 'recheck', agent: 'claude' }))).toBe('CANCELLED');
      expect(await code(r.service.chooseAgent('fake'))).toBe('CANCELLED');
      await expect(r.service.warm({ itemId: r.seed.itemId, conversationId: null })).resolves.toBeUndefined();
      expect(r.count()).toBe(rows);
      expect(r.be.starts).toEqual([]);
      expect(r.detector.report).not.toHaveBeenCalled();
      expect(r.prefs.get().tutor.agent).toBe('claude');
      expect(r.repo.message(failed.tutorMessageId)).toMatchObject({ status: 'failed' });
    });

    it('a quit in the middle of a turn writes and tells nothing: the answer stays streaming (I2)', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const a = askIds(await r.ask());
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      await r.service.shutdown(2000);
      expect(r.be.interrupts).toEqual(['if-not-ended']);
      expect(r.supCtl.log.shutdowns).toEqual([2000]);
      answer.resolve({ ...OK, stopReason: 'cancelled' });
      await r.ended();
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'streaming' });
      expect(r.events).toEqual([]);
      expect(r.sessions.map((s) => s.reason)).toEqual(['created']);
    });
  });

  describe('a resend (I1, P-41, J47)', () => {
    it('offline, waiting or not ready: refused before the failed answer is touched', async () => {
      const r = rig();
      const t = r.answered('부분', { status: 'failed' });
      const retry = vi.spyOn(r.repo, 'retryTurn');
      r.net.online = false;
      expect(await code(r.service.resend({ messageId: t.tutorMessageId, reader: READER }))).toBe('OFFLINE');
      r.net.online = true;
      r.supCtl.reserve({ itemId: 'another', conversationId: 'another' });
      expect(await code(r.service.resend({ messageId: t.tutorMessageId, reader: READER }))).toBe('AGENT_BUSY');
      r.supCtl.sup.streaming({ itemId: 'another', conversationId: 'another' }, false);
      r.setCached(report('old'));
      expect(await code(r.service.resend({ messageId: t.tutorMessageId, reader: READER }))).toBe('AGENT_NOT_READY');
      expect(retry).not.toHaveBeenCalled();
      expect(r.repo.message(t.tutorMessageId)).toMatchObject({ status: 'failed', text: '부분' });
    });

    it('only a failed answer that is not a lockdown is resent', async () => {
      const r = rig();
      const done = r.answered();
      const locked = r.answered('', { status: 'failed', code: 'AGENT_LOCKDOWN' });
      for (const t of [done, locked]) expect(await code(r.service.resend({ messageId: t.tutorMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      expect(await code(r.service.resend({ messageId: done.userMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      expect(r.be.starts).toEqual([]);
    });

    it('only the conversation\'s last answer: an older failed one is refused before anything is touched', async () => {
      const r = rig();
      const older = r.answered('부분', { status: 'failed' });
      r.answered(ANSWER, { conversationId: older.conversationId });
      const retry = vi.spyOn(r.repo, 'retryTurn');
      expect(await code(r.service.resend({ messageId: older.tutorMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      expect(retry).not.toHaveBeenCalled();
      expect(r.be.starts).toEqual([]);
      expect(r.count()).toBe(4);
    });

    it('asks the same question with its passage again, in a new answer row', async () => {
      const r = rig();
      const t = r.answered('부분', { status: 'failed', attached: true });
      const { tutorMessageId } = await r.service.resend({ messageId: t.tutorMessageId, reader: READER });
      expect(tutorMessageId).not.toBe(t.tutorMessageId);
      await r.ended();
      const blocks = r.be.prompts[0]!.map(textOf);
      expect(blocks.some((b) => b.includes('page 2') && b.includes('붙인 구간의 글'))).toBe(true);
      expect(blocks.at(-1)).toBe('어텐션이 뭐야?');
      expect(r.repo.thread(t.conversationId).messages.map((m) => [m.id, m.status, m.text])).toEqual([
        [t.userMessageId, 'complete', '어텐션이 뭐야?'],
        [tutorMessageId, 'complete', ANSWER],
      ]);
      expect(r.be.starts[0]).toMatchObject({ streaming: true });
    });

    it('restarts the agent: a process that outlived the failed turn is closed first, and the resend runs in a new ACP session with the head (J47)', async () => {
      const r = rig();
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: '부분' });
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_TIMEOUT' });
      const first = r.be.sessions.values().next().value!;
      expect(r.supCtl.sup.current()).toMatchObject({ agent: 'claude', streaming: false });
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: ANSWER });
        return OK;
      };
      const { tutorMessageId } = await r.service.resend({ messageId: a.tutorMessageId, reader: READER });
      expect(r.supCtl.log.closes).toBe(1);
      await r.ended(2);
      const second = [...r.be.sessions.values()].find((x) => x !== first);
      expect(second).toMatchObject({ sessionId: 'acp-1', resumedBy: 'resume' });
      expect(second!.scope!.nonce).not.toBe(first.scope!.nonce);
      expect(textOf(r.be.prompts[1]![0]!)).toBe(INSTRUCTIONS(second!.scope!.nonce));
      expect(r.repo.message(tutorMessageId)).toMatchObject({ status: 'complete', text: ANSWER });
    });

    it('a resent turn that fails before its answer keeps the question and leaves a failed answer that can be resent again', async () => {
      const r = rig();
      const t = r.answered('부분', { status: 'failed' });
      r.be.ctl.start = async () => {
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      const first = await r.service.resend({ messageId: t.tutorMessageId, reader: READER });
      await r.ended();
      expect(r.events).toEqual([{ conversationId: t.conversationId, messageId: first.tutorMessageId, kind: 'failed', phase: 'during', code: 'AGENT_START_FAILED' }]);
      expect(r.repo.thread(t.conversationId).messages.map((m) => [m.id, m.status, m.errorCode])).toEqual([
        [t.userMessageId, 'complete', null],
        [first.tutorMessageId, 'failed', 'AGENT_START_FAILED'],
      ]);
      r.be.ctl.prompt = async () => {
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      r.be.ctl.start = async (i) => r.be.open(i);
      const second = await r.service.resend({ messageId: first.tutorMessageId, reader: READER });
      await r.ended(2);
      expect(r.events.at(-1)).toEqual({ conversationId: t.conversationId, messageId: second.tutorMessageId, kind: 'failed', phase: 'during', code: 'AGENT_TIMEOUT' });
      expect(r.repo.message(second.tutorMessageId)).toMatchObject({ status: 'failed', errorCode: 'AGENT_TIMEOUT' });
      expect(r.repo.message(t.userMessageId)).toBeDefined();
    });
  });

  describe('a reground (I1, M6, P-10)', () => {
    it('only an answer with an unverified cite inside the document is asked again', async () => {
      const r = rig();
      const failed = r.answered('x [[p2]]', { status: 'failed' });
      const outside = r.answered('x [[p999]]');
      const clean = r.answered('x');
      for (const t of [failed, outside, clean]) expect(await code(r.service.reground({ messageId: t.tutorMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      r.supCtl.reserve({ itemId: 'another', conversationId: 'another' });
      const doubted = r.answered('x [[p2]] y [[p999]]');
      expect(await code(r.service.reground({ messageId: doubted.tutorMessageId, reader: READER }))).toBe('AGENT_BUSY');
      expect(r.count()).toBe(8);
    });

    it('only the conversation\'s last answer: the turn goes at the end, and asks about the answer right before it', async () => {
      const r = rig();
      const older = r.answered('x [[p2]]');
      const last = r.answered('y [[p5]]', { conversationId: older.conversationId });
      expect(await code(r.service.reground({ messageId: older.tutorMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      expect(r.count()).toBe(4);
      expect(r.be.starts).toEqual([]);
      const g = await r.service.reground({ messageId: last.tutorMessageId, reader: READER });
      await r.ended();
      expect(r.repo.message(g.userMessageId)).toMatchObject({ kind: 'reground', text: regroundInstruction([5]), seq: 4 });
    });

    it('asks with the reground instruction as a visible user turn', async () => {
      const r = rig();
      const t = r.answered('x [[p2]] y [[p5]] z [[p999]]');
      const g = await r.service.reground({ messageId: t.tutorMessageId, reader: READER });
      await r.ended();
      const instruction = regroundInstruction([2, 5]);
      expect(r.repo.message(g.userMessageId)).toMatchObject({ kind: 'reground', text: instruction, seq: 2 });
      expect(textOf(r.be.prompts[0]!.at(-1)!)).toBe(instruction);
      expect(r.repo.message(g.tutorMessageId)).toMatchObject({ status: 'complete' });
    });

    it('a reground that fails before its answer drops only its own pair', async () => {
      const r = rig();
      const t = r.answered('x [[p2]]');
      r.be.ctl.start = async () => {
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      const g = await r.service.reground({ messageId: t.tutorMessageId, reader: READER });
      await r.ended();
      expect(r.events).toEqual([{ conversationId: t.conversationId, messageId: g.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_START_FAILED' }]);
      expect(r.repo.thread(t.conversationId).messages.map((m) => m.id)).toEqual([t.userMessageId, t.tutorMessageId]);
      expect(r.sessions.map((s) => s.reason)).toEqual(['updated']);
    });
  });

  describe('warm, view and the rest', () => {
    it('opens the scope with every active material of the session: the one on screen from the reader, the others from what main keeps of them', async () => {
      const r = rig();
      const t = r.answered();
      const other = seedItem(db, { title: 'Second paper' });
      r.repo.addMaterial(t.conversationId, other.itemId, NOW);
      ctxReading().save({ itemId: other.itemId, revisionId: other.revisionId, locator: { kind: 'pdf', pageIndex: 0, pages: 33 }, progress: null });
      await r.service.warm({ itemId: r.seed.itemId, conversationId: t.conversationId });
      const init = r.be.starts[0]!.conversation!.scopeInit;
      expect(init).toMatchObject({ conversationId: t.conversationId, onScreen: 'A' });
      expect(init.materials.map((m) => [m.key, m.itemId])).toEqual([['A', r.seed.itemId], ['B', other.itemId]]);
      // A warm has no reader numbers: the home stands at its start, the other is told by its saved place and has no outline known yet.
      expect(init.materials[0]!.material).toMatchObject({ kind: 'pdf', readerPage: 0 });
      expect(init.materials[1]).toMatchObject({ title: 'Second paper', sha256: other.asset.sha256, material: { kind: 'pdf', pageCount: 33, readerPage: null, outline: null } });
      // A material taken out of the session is not in the scope.
      r.repo.removeMaterial(t.conversationId, 'B', NOW);
      await r.service.warm({ itemId: r.seed.itemId, conversationId: t.conversationId });
      expect(r.be.starts[1]!.conversation!.scopeInit.materials.map((m) => m.key)).toEqual(['A']);
    });

    it('warm starts the chosen ready agent without reserving, prioritizes a pending body, and stays quiet when it cannot', async () => {
      const r = rig();
      await r.service.warm({ itemId: r.seed.itemId, conversationId: null });
      expect(r.be.starts).toEqual([{ key: { itemId: r.seed.itemId, conversationId: null }, agent: 'claude', conversation: null }]);
      expect(r.prioritize).toHaveBeenCalledWith(r.seed.asset.sha256);
      const t = r.answered();
      await r.service.warm({ itemId: r.seed.itemId, conversationId: t.conversationId });
      expect(r.be.starts[1]).toMatchObject({ key: { itemId: r.seed.itemId, conversationId: t.conversationId }, conversation: { id: t.conversationId, agentOfSession: 'claude' } });
      expect(r.be.starts[1]!.streaming).toBeFalsy();

      r.supCtl.reserve({ itemId: 'another', conversationId: 'another' });
      await r.service.warm({ itemId: r.seed.itemId, conversationId: null });
      r.supCtl.sup.streaming({ itemId: 'another', conversationId: 'another' }, false);
      r.setCached(null);
      await r.service.warm({ itemId: r.seed.itemId, conversationId: null });
      r.setCached(report('login'));
      await r.service.warm({ itemId: r.seed.itemId, conversationId: null });
      r.be.ctl.start = async () => {
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      r.setCached(report());
      await expect(r.service.warm({ itemId: r.seed.itemId, conversationId: null })).resolves.toBeUndefined();
      expect(r.be.starts).toHaveLength(3);
    });

    it('view goes to the supervisor once consented; the process numbers and the kill are the supervisor\'s', () => {
      const r = rig();
      r.service.view({ itemId: r.seed.itemId, conversationId: null });
      r.service.view(null);
      expect(r.supCtl.log.views).toEqual([{ itemId: r.seed.itemId, conversationId: null }, null]);
      expect(r.service.processes()).toEqual({ count: 0, max: 0, conversationIds: [] });
      r.service.setTimeouts({ idleMs: 5, firstUpdateMs: 10 });
      expect(r.supCtl.log.timeouts).toEqual([{ idleMs: 5 }]);
    });

    it('a new session that fails before its answer leaves no work folder: its process ends first, then its folders go (P-40)', async () => {
      const r = rig();
      // The agent wrote the question's transcript before it failed (a login missing after the send).
      let folders: string[] = [];
      r.be.ctl.prompt = async (s) => {
        folders = agentFolders(r.userData, s.key.conversationId!);
        throw new RpcError(-32000, 'Authentication required');
      };
      const hold = gate<void>();
      r.supCtl.holdClose(hold.p);
      const a = askIds(await r.ask());
      await r.ended();
      expect(r.events.at(-1)).toMatchObject({ kind: 'failed', phase: 'before', code: 'AGENT_LOGIN' });
      expect(r.count('conversations')).toBe(0);
      await vi.waitFor(() => expect(r.supCtl.log.closedConversations).toEqual([a.conversationId]), { interval: 1 });
      // Until its process has ended, the folders stay: the agent may still write there.
      await new Promise((resolve) => setImmediate(resolve));
      for (const p of folders) expect(fs.existsSync(p)).toBe(true);
      hold.resolve();
      await vi.waitFor(() => expect(folders.filter((p) => fs.existsSync(p))).toEqual([]), { interval: 1 });

      // A start that fails before the prompt (failBefore) does the same.
      r.be.ctl.start = async (i) => {
        folders = agentFolders(r.userData, i.key.conversationId!);
        throw new LearnError('AGENT_START_FAILED', 'no');
      };
      const b = askIds(await r.ask());
      await r.ended(2);
      await vi.waitFor(() => expect(r.supCtl.log.closedConversations).toEqual([a.conversationId, b.conversationId]), { interval: 1 });
      await vi.waitFor(() => expect(folders.filter((p) => fs.existsSync(p))).toEqual([]), { interval: 1 });

      // Positive control: a failure that leaves its session (an earlier turn is kept) leaves its process and folders.
      const prior = r.answered();
      r.be.ctl.start = async (i) => r.be.open(i);
      r.be.ctl.prompt = async () => {
        throw new RpcError(-32000, 'Authentication required');
      };
      const kept = agentFolders(r.userData, prior.conversationId);
      askIds(await r.ask({ conversationId: prior.conversationId }));
      await r.ended(3);
      expect(r.count('conversations')).toBe(1);
      await new Promise((resolve) => setImmediate(resolve));
      expect(r.supCtl.log.closedConversations).toEqual([a.conversationId, b.conversationId]);
      for (const p of kept) expect(fs.existsSync(p)).toBe(true);
    });

    it('removing the folders of a session that is answering stops its answer and ends its process before anything goes (a purge, P-40)', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const a = askIds(await r.ask());
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      const folders = agentFolders(r.userData, a.conversationId);
      const hold = gate<void>();
      r.supCtl.holdClose(hold.p);
      const removing = r.service.removeWorkFolders([a.conversationId]);
      expect(r.be.interrupts).toEqual(['if-not-ended']);
      expect(r.supCtl.log.closedConversations).toEqual([a.conversationId]);
      await new Promise((resolve) => setImmediate(resolve));
      for (const p of folders) expect(fs.existsSync(p)).toBe(true);
      hold.resolve();
      await removing;
      for (const p of folders) expect(fs.existsSync(p)).toBe(false);
      answer.resolve({ ...OK, stopReason: 'cancelled' });
      await r.ended();
    });

    it('removes a work folder and Claude\'s records of it, with no conversation row left (P-40, N3)', async () => {
      const r = rig();
      const id = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091';
      const work = path.join(r.userData, 'Tutor', 'work', id);
      const [projects, cache] = historyDirs({ agentHome: path.join(r.userData, 'Tutor', 'agents', 'claude'), work, home: path.join(dir, 'home') });
      for (const p of [work, projects!, cache!]) {
        fs.mkdirSync(p, { recursive: true });
        fs.writeFileSync(path.join(p, 'f'), 'x');
      }
      expect(r.repo.conversation(id)).toBeUndefined();
      await r.service.removeWorkFolders([id]);
      for (const p of [work, projects!, cache!]) expect(fs.existsSync(p)).toBe(false);
      await expect(r.service.removeWorkFolders(['../escape'])).resolves.toBeUndefined();
    });
  });
});

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
/** A JPEG's marker skeleton: SOI, APP0, one SOF0, SOS with a byte of scan, EOI. */
function jpeg(o: { w?: number; h?: number; soi?: boolean; eoi?: boolean; pad?: number } = {}): Buffer {
  const head = [...(o.soi === false ? [] : [0xff, 0xd8]), 0xff, 0xe0, ...u16(4), 0x4a, 0x46, 0xff, 0xc0, ...u16(11), 8, ...u16(o.h ?? 720), ...u16(o.w ?? 1280), 1, 1, 0x11, 0, 0xff, 0xda, ...u16(3), 0, 0];
  return Buffer.concat([Buffer.from(head), Buffer.alloc(o.pad ?? 0, 0x41), Buffer.from(o.eoi === false ? [0x7f] : [0x7f, 0xff, 0xd9])]);
}
const frameOf = (b: Buffer, over: Partial<FrameInput> = {}): FrameInput => ({ atMs: 12_000, width: 1280, height: 720, decodedWidth: 1920, decodedHeight: 1080, data: b.toString('base64'), ...over });
const DURATION = 3_000_000;
const TIME = { kind: 'time' as const, timeMs: 1_100_000, durationMs: DURATION, trackId: null };

let trackSeq = 0;
describe('the tutor service on a recording', () => {
  /** A video or audio item with one subtitle track per language, in the order given. */
  function timed(media: 'video' | 'audio' = 'video', languages: Array<string | null> = ['ko']) {
    const v = seedItem(db, { type: media });
    const assets = languages.map((language, i): AssetRow => {
      const sha = (++trackSeq * 16 + i).toString(16).padStart(64, 'e');
      const a: AssetRow = { id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null, originalName: `${i}.srt`, mime: 'application/x-subrip', size: 9,
        availability: 'available', createdAt: nowIso(), checkedAt: nowIso() };
      new SubtitlesRepository(db).attach({ itemId: v.itemId, asset: a, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language,
        cues: [{ startMs: 1_000, endMs: 4_000, text: `큐 ${language}` }, { startMs: 1_100_000, endMs: 1_104_000, text: '다음 큐' }], createdAt: nowIso() });
      return a;
    });
    return { ...v, assets };
  }
  const askTime = (r: ReturnType<typeof rig>, item: { itemId: string }, over: Partial<TutorAskInput> = {}) =>
    r.service.ask({ itemId: item.itemId, conversationId: null, text: '이 장면이 뭐야?', selection: null, reader: TIME, ...over });
  const frames = (r: ReturnType<typeof rig>) => r.count('message_images');
  const logged = () => vi.mocked(tutorLog).mock.calls;

  describe('the still frame', () => {
    it('sends [head, frame notice, image, question], stores the frame with its time and what was sent, and opens at the reader\'s time', async () => {
      const r = rig();
      const v = timed();
      const b = jpeg();
      const a = askIds(await askTime(r, v, { frame: frameOf(b) }));
      await r.ended();
      const s = r.be.sessions.values().next().value!;
      expect(r.be.prompts[0]).toEqual([
        { type: 'text', text: INSTRUCTIONS(s.scope!.nonce, { kind: 'time', media: 'video' }) },
        { type: 'text', text: frameLead('0:12') },
        { type: 'image', mimeType: 'image/jpeg', data: b.toString('base64') },
        { type: 'text', text: '이 장면이 뭐야?' },
      ]);
      const [user, tutor] = r.repo.thread(a.conversationId).messages;
      expect(user).toMatchObject({ sent: { selection: 0, replayedTurns: 0, preamble: true, frame: 'sent' }, passages: [{ kind: 'frame', key: 'A', atMs: 12_000, label: '0:12', ordinal: 0 }] });
      expect(tutor).toMatchObject({ status: 'complete', text: ANSWER });
      expect(r.repo.messageImage(a.userMessageId, 0)).toMatchObject({ width: 1280, height: 720, mime: 'image/jpeg' });
      expect(r.prioritize).not.toHaveBeenCalled();
      expect(s.scope).toMatchObject({ onScreen: 'A', activeTurn: null });
      expect(s.scope!.materials.get('A')!.material).toMatchObject({ kind: 'time', media: 'video', durationMs: DURATION, readerMs: 1_100_000 });
    });

    it('holds the frame\'s time on the turn while it runs', async () => {
      const r = rig();
      const answer = gate<PromptOutcome>();
      r.be.ctl.prompt = () => answer.p;
      const v = timed();
      const a = askIds(await askTime(r, v, { frame: frameOf(jpeg()) }));
      await vi.waitFor(() => expect(r.be.prompts).toHaveLength(1), { interval: 1 });
      expect(r.be.sessions.values().next().value!.scope!.activeTurn).toEqual({
        tutorMessageId: a.tutorMessageId, pagesReturned: 0, cuesReturned: 0, searches: 0,
        passages: [{ n: 1, key: 'A', kind: 'frame', pageIndex: null, startMs: 12_000, endMs: null, image: 'sent' }],
      });
      answer.resolve(OK);
      await r.ended();
    });

    it('an agent that takes no images is told so, gets no image block, and the frame stays on the question', async () => {
      const r = rig({ images: false });
      const v = timed();
      const a = askIds(await askTime(r, v, { frame: frameOf(jpeg()) }));
      await r.ended();
      expect(r.be.prompts[0]!.map((b) => b.type)).toEqual(['text', 'text', 'text']);
      expect(textOf(r.be.prompts[0]![1]!)).toBe(frameUnsentLead('0:12'));
      expect(r.repo.thread(a.conversationId).messages[0]).toMatchObject({ sent: { frame: 'unsupported' }, passages: [{ kind: 'frame' }] });
      expect(frames(r)).toBe(1);
    });

    it('refuses a frame main cannot vouch for: nothing is written and no log line holds the picture', async () => {
      const r = rig();
      const v = timed();
      // The positive control: a good frame on the same item is taken, so the refusals below are the check's.
      askIds(await askTime(r, v, { frame: frameOf(jpeg()) }));
      await r.ended();
      const before = [r.count(), r.count('conversations'), frames(r)];
      vi.mocked(tutorLog).mockClear();
      const bad: Array<[string, FrameInput]> = [
        ['no SOI', frameOf(jpeg({ soi: false }))],
        ['no EOI', frameOf(jpeg({ eoi: false }))],
        ['a header of another size', frameOf(jpeg({ h: 719 }))],
        ['over 1 MiB', frameOf(jpeg({ pad: 1_048_576 }))],
        ['not base64', frameOf(jpeg(), { data: '*'.repeat(8) })],
        ['past the end', frameOf(jpeg(), { atMs: DURATION + 1 })],
      ];
      for (const [why, frame] of bad) expect(await code(askTime(r, v, { frame })), why).toBe('VALIDATION_FAILED');
      expect([r.count(), r.count('conversations'), frames(r)]).toEqual(before);
      expect(logged().map((c) => c[0])).toEqual(bad.map(() => 'frame-refused'));
      expect(logged().every((c) => c[1]?.code === 'VALIDATION_FAILED' && typeof c[1]?.bytes === 'number')).toBe(true);
      const everything = JSON.stringify(logged());
      for (const [, frame] of bad) expect(everything).not.toContain(frame.data.slice(0, 24));
    });

    it('refuses a frame on audio and on a document', async () => {
      const r = rig();
      const au = timed('audio');
      askIds(await askTime(r, timed(), { frame: frameOf(jpeg()) }));
      await r.ended();
      const before = [r.count(), frames(r)];
      expect(await code(askTime(r, au, { frame: frameOf(jpeg()) }))).toBe('VALIDATION_FAILED');
      expect(await code(r.ask({ frame: frameOf(jpeg()) }))).toBe('VALIDATION_FAILED');
      expect([r.count(), frames(r)]).toEqual(before);
    });

    it('a resend carries the same frame again, byte for byte, with its notice', async () => {
      const r = rig();
      const v = timed();
      const b = jpeg({ pad: 64 });
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: '부분' });
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      const a = askIds(await askTime(r, v, { frame: frameOf(b) }));
      await r.ended();
      expect(r.repo.message(a.tutorMessageId)).toMatchObject({ status: 'failed' });
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: ANSWER });
        return OK;
      };
      const { tutorMessageId } = await r.service.resend({ messageId: a.tutorMessageId, reader: TIME });
      await r.ended(2);
      const second = r.be.prompts[1]!;
      expect(second.map((x) => x.type)).toEqual(['text', 'text', 'image', 'text']);
      expect(textOf(second[1]!)).toBe(frameLead('0:12'));
      expect(Buffer.from((second[2] as { data: string }).data, 'base64').equals(b)).toBe(true);
      expect(r.repo.message(tutorMessageId)).toMatchObject({ status: 'complete' });
      expect(r.repo.thread(a.conversationId).messages[0]).toMatchObject({ sent: { frame: 'sent' } });
      expect(frames(r)).toBe(1);
    });

    it('a resend to an agent that takes no images keeps the frame on the question and says it was not sent', async () => {
      const r = rig({ images: false });
      const v = timed();
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: '부분' });
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      const a = askIds(await askTime(r, v, { frame: frameOf(jpeg()) }));
      await r.ended();
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: ANSWER });
        return OK;
      };
      await r.service.resend({ messageId: a.tutorMessageId, reader: TIME });
      await r.ended(2);
      expect(textOf(r.be.prompts[1]![1]!)).toBe(frameUnsentLead('0:12'));
      expect(r.repo.thread(a.conversationId).messages[0]).toMatchObject({ sent: { frame: 'unsupported' }, passages: [{ kind: 'frame' }] });
    });

    it('a new ACP session replays the earlier turn with its frame named and never sends the picture again', async () => {
      const r = rig();
      const v = timed();
      const a = askIds(await askTime(r, v, { frame: frameOf(jpeg()) }));
      await r.ended();
      await r.service.chooseAgent('fake');
      askIds(await askTime(r, v, { conversationId: a.conversationId, text: '다음 질문' }));
      await r.ended(2);
      const second = r.be.prompts[1]!;
      expect(second.some((b) => b.type === 'image')).toBe(false);
      expect(textOf(second[1]!)).toContain(`(with a still frame at 0:12, not sent again) 이 장면이 뭐야?\nA: ${ANSWER}`);
    });
  });

  describe('which snapshot goes with which material', () => {
    it('a recording takes a time snapshot, a document its own, and neither takes the other\'s', async () => {
      const r = rig();
      const v = timed();
      const au = timed('audio');
      askIds(await askTime(r, au));
      await r.ended();
      const before = [r.count(), r.count('conversations')];
      expect(await code(r.service.ask({ itemId: v.itemId, conversationId: null, text: 'q', selection: null, reader: READER }))).toBe('VALIDATION_FAILED');
      expect(await code(r.ask({ reader: TIME }))).toBe('VALIDATION_FAILED');
      expect([r.count(), r.count('conversations')]).toEqual(before);
    });

    it('a recording has no passage to attach', async () => {
      const r = rig();
      const v = timed();
      expect(await code(askTime(r, v, { selection: { anchor: span(v.revisionId), text: 'x' } }))).toBe('VALIDATION_FAILED');
      expect(r.count()).toBe(0);
    });

    it('an audio recording\'s first prompt carries the audio instructions, no frame and no passage', async () => {
      const r = rig();
      const au = timed('audio');
      askIds(await askTime(r, au, { text: '무슨 얘기야?' }));
      await r.ended();
      const s = r.be.sessions.values().next().value!;
      expect(r.be.prompts[0]).toEqual([{ type: 'text', text: INSTRUCTIONS(s.scope!.nonce, { kind: 'time', media: 'audio' }) }, { type: 'text', text: '무슨 얘기야?' }]);
      expect(s.scope!.materials.get('A')!.material).toMatchObject({ kind: 'time', media: 'audio' });
    });

    it('a resend and a reground refuse the other kind\'s snapshot as well', async () => {
      const r = rig();
      const v = timed();
      r.be.ctl.prompt = async (_s, _b, on) => {
        on({ kind: 'text', text: '부분' });
        throw new LearnError('AGENT_TIMEOUT', 'late');
      };
      const a = askIds(await askTime(r, v));
      await r.ended();
      expect(await code(r.service.resend({ messageId: a.tutorMessageId, reader: READER }))).toBe('VALIDATION_FAILED');
      const p = r.answered('x [[p2]]');
      expect(await code(r.service.reground({ messageId: p.tutorMessageId, reader: TIME }))).toBe('VALIDATION_FAILED');
    });
  });

  describe('the track', () => {
    const trackOf = async (r: ReturnType<typeof rig>, v: { itemId: string }, trackId: string | null) => {
      askIds(await askTime(r, v, { reader: { ...TIME, trackId } }));
      await r.ended();
      return [...r.be.sessions.values()].at(-1)!.scope!.materials.get('A')!.material;
    };
    it('is the one the reader showed, else the first Korean one, else the first (a dropped track is no refusal)', async () => {
      const r = rig();
      const v = timed('video', ['en', 'ko', 'ja']);
      const [en, ko, ja] = v.assets;
      expect(await trackOf(r, v, ja!.id)).toMatchObject({ track: { assetId: ja!.id, sha256: ja!.sha256, language: 'ja', cues: 2 } });
      expect(await trackOf(r, v, null)).toMatchObject({ track: { assetId: ko!.id, language: 'ko' } });
      expect(await trackOf(r, v, newId())).toMatchObject({ track: { assetId: ko!.id } });
      const noKo = timed('video', ['en', 'ja']);
      expect(await trackOf(r, noKo, newId())).toMatchObject({ track: { assetId: noKo.assets[0]!.id } });
      expect(en!.id).not.toBe(ko!.id);
    });
    it('is none for a recording without subtitles', async () => {
      const r = rig();
      expect(await trackOf(r, timed('audio', []), null)).toMatchObject({ kind: 'time', track: null });
    });
  });

  describe('the answer\'s time sources', () => {
    it('stores the cues the agent read and cited as sources of the right kind, and not those it did not', async () => {
      const r = rig();
      const v = timed();
      r.be.ctl.prompt = async (s, _b, on) => {
        const id = db.prepare(`SELECT id FROM messages WHERE role = 'tutor' ORDER BY rowid DESC`).pluck().get() as string;
        r.repo.addToolRead(id, { tool: 'read_transcript', outcome: 'ok', revisionId: v.revisionId, materialKey: 'A', chunker: null, query: null, places: null, pageFrom: null, pageTo: null, msFrom: 0, msTo: 600_000, cueFrom: 0, cueTo: 0, trackSha256: v.assets[0]!.sha256, duplicatePages: 0, chars: 5, errorCode: null, ms: 1 }, NOW);
        on({ kind: 'text', text: '처음 [[t0:03]] 그리고 [[t18:21]]' });
        void s;
        return OK;
      };
      const a = askIds(await askTime(r, v));
      await r.ended();
      const tutor = r.repo.thread(a.conversationId).messages[1]!;
      expect(tutor.sources).toMatchObject([{ atMs: 3_000, startMs: 1_000, label: '0:03', frame: false }]);
      expect(r.repo.thread(a.conversationId).messages[0]!.passages).toEqual([]);
    });
  });

  describe('a reground of times', () => {
    const answeredTime = (r: ReturnType<typeof rig>, v: { itemId: string; revisionId: string }, text: string) => {
      const t = r.repo.beginTurn({ conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'claude', openedAt: { kind: 'time', ms: 0 }, user: { kind: 'question', text: '질문', sent: SENT, passages: [] }, now: NOW });
      r.repo.finishTurn(t.tutorMessageId, { status: 'complete', text, stopReason: 'end_turn', errorCode: null, verified: [] }, NOW);
      return t;
    };
    it('asks to read the unread times inside the recording first, in clock words; a time past the end is not listed', async () => {
      const r = rig();
      const v = timed();
      const t = answeredTime(r, v, '앞 [[t18:20]] 뒤 [[t21:05]] 끝 [[t99:00]]');
      const g = await r.service.reground({ messageId: t.tutorMessageId, reader: TIME });
      await r.ended();
      const instruction = regroundTimeInstruction(['18:20', '21:05']);
      expect(r.repo.message(g.userMessageId)).toMatchObject({ kind: 'reground', text: instruction, seq: 2 });
      expect(textOf(r.be.prompts[0]!.at(-1)!)).toBe(instruction);
      expect(r.be.prompts[0]!.some((b) => b.type === 'image')).toBe(false);
      expect(r.repo.message(g.tutorMessageId)).toMatchObject({ status: 'complete' });
      expect(r.prioritize).not.toHaveBeenCalled();
    });
    it('decides what to read again from the answer\'s stored sources, as its bubble does: a track removed since (its cues swept) does not make a verified time unread', async () => {
      const r = rig();
      const v = timed();
      const [track] = v.assets;
      const t = r.repo.beginTurn({ conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'claude', openedAt: { kind: 'time', ms: 0 }, user: { kind: 'question', text: '질문', sent: SENT, passages: [] }, now: NOW });
      // The answer read the first cue only: 0:03 is verified and stored, 18:20 was cited without its cue being read.
      r.repo.addToolRead(t.tutorMessageId, { tool: 'read_transcript', outcome: 'ok', revisionId: v.revisionId, materialKey: 'A', chunker: null, query: null, places: null, pageFrom: null, pageTo: null, msFrom: 1_000, msTo: 4_000, cueFrom: 0, cueTo: 0, trackSha256: track!.sha256, duplicatePages: 0, chars: 4, errorCode: null, ms: 1 }, NOW);
      r.repo.finishTurn(t.tutorMessageId, { status: 'complete', text: '처음 [[t0:03]] 그리고 [[t18:20]]', stopReason: 'end_turn', errorCode: null,
        verified: [{ kind: 'time', key: 'A', revisionId: v.revisionId, media: 'video', atMs: 3_000, startMs: 1_000, endMs: 4_000, label: '0:03' }] }, NOW);
      const subtitles = new SubtitlesRepository(db);
      subtitles.remove(v.itemId, track!.id);
      subtitles.sweepOrphans();
      // Positive control: the cues are gone, the stored source is not.
      expect(subtitles.cueTextCount({ sha256: track!.sha256 })).toBe(0);
      expect(r.repo.thread(t.conversationId).messages[1]!.sources).toMatchObject([{ atMs: 3_000, frame: false }]);
      const g = await r.service.reground({ messageId: t.tutorMessageId, reader: TIME });
      await r.ended();
      expect(r.repo.message(g.userMessageId)).toMatchObject({ kind: 'reground', text: regroundTimeInstruction(['18:20']) });
    });
    it('is refused when every cite is read or past the end', async () => {
      const r = rig();
      const v = timed();
      const t = answeredTime(r, v, '끝 [[t99:00]]');
      const none = answeredTime(r, v, '인용 없음');
      for (const x of [t, none]) expect(await code(r.service.reground({ messageId: x.tutorMessageId, reader: TIME }))).toBe('VALIDATION_FAILED');
      expect(r.be.starts).toEqual([]);
    });
  });

  it('warm of a recording starts the agent and asks for no text to be extracted', async () => {
    const r = rig();
    const v = timed();
    await r.service.warm({ itemId: v.itemId, conversationId: null });
    expect(r.be.starts).toHaveLength(1);
    expect(r.prioritize).not.toHaveBeenCalled();
  });
});
