import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationsRepository, LibraryRepository, type Db } from '@learn/db';
import { LearnError, formatClock, nowIso, type MaterialKey, type Result, type SessionSummary, type SessionThread } from '@learn/domain';
import { sessionMarkdown } from '@learn/library';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import type { LibraryContext } from '../library-context';
import { tutor as tutorCopy } from '../../renderer/src/strings/tutor';
import { mainStrings } from '../strings';
import { fakeSender, stubDeps } from './test-deps';

type Listener = (event: unknown, raw: unknown) => Promise<Result<unknown>>;
const handlers = new Map<string, Listener>();
const sent: Array<[string, unknown]> = [];
const fakeWindow = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (ch: string, p: unknown) => sent.push([ch, p]) } };
/** The save panel: its answer, what it was asked to show, and what happens while it is up. */
const panel = { answer: null as string | null, calls: [] as Array<{ parent: unknown; options: { title?: string; defaultPath?: string; filters?: Array<{ extensions: string[] }> } }>, during: null as (() => void) | null };
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Listener) => handlers.set(channel, fn) },
  BrowserWindow: { getAllWindows: () => [fakeWindow], fromWebContents: () => 'MAIN' },
  dialog: {
    showSaveDialog: async (parent: unknown, options: never) => {
      panel.calls.push({ parent, options });
      panel.during?.();
      return panel.answer === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: panel.answer };
    },
  },
  app: { getPath: () => '/dl' },
  shell: {},
}));

const { createHandle } = await import('./register');
const { registerSessionsIpc } = await import('./sessions');

let db: Db;
let ctx: LibraryContext | null;
/** The tutor's own stop of a session's answer, with whether the session was still live when it was asked. */
const stopped: Array<{ conversationId: string; live: boolean }> = [];
/** What the tutor service was asked to do for a session's materials (its own rules are the service's tests'). */
const asked: Array<[string, unknown]> = [];
const stopConversation = (conversationId: string) => void stopped.push({ conversationId, live: ctx!.conversations.conversation(conversationId)?.deleted === false });
/** The recordings' lengths the service tells (its own rule is the service's tests'). */
const lengths = new Map<MaterialKey, number | null>();
/** What the service judged of each answer's cites (its own rule is the service's tests'): none unless a test says. */
let judge: ((thread: SessionThread) => SessionThread) | null = null;
registerSessionsIpc(createHandle(null), stubDeps({
  getContext: () => {
    if (!ctx) throw new LearnError('LIBRARY_UNAVAILABLE', 'no library');
    return ctx;
  },
  tutor: {
    stopConversation,
    addMaterial: (i: unknown) => {
      asked.push(['add', i]);
      return { key: 'B' };
    },
    removeMaterial: (i: unknown) => void asked.push(['remove', i]),
    thread: (id: string) => {
      if (!ctx) throw new LearnError('LIBRARY_UNAVAILABLE', 'no library');
      const thread = { ...ctx.conversations.thread(id), judged: true };
      return judge ? judge(thread) : thread;
    },
    materialLengths: () => lengths } as never,
}));
const MAIN_PAGE = fakeSender(51, 'main');
const SETTINGS_PAGE = fakeSender(52, 'settings');
const call = (channel: string, raw?: unknown, sender = MAIN_PAGE) => handlers.get(channel)!({ sender, senderFrame: { url: 'learn://app/index.html?window=main' } }, raw);
async function data<T>(channel: string, raw?: unknown): Promise<T> {
  const r = await call(channel, raw);
  if (!r.ok) throw new Error(`${channel}: ${r.code}`);
  return r.data as T;
}
const CHANGED = 'evt:sessions-changed';
const notices = () => sent.filter(([ch]) => ch === CHANGED).map(([, p]) => p);

/** A session of a new item, made as a first question makes one. */
function session(title = '어텐션이 뭐야?') {
  const item = seedItem(db);
  const b = ctx!.conversations.beginTurn({
    conversationId: null, itemId: item.itemId, revisionId: item.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
    user: { kind: 'question', text: title, sent: { selection: 0, replayedTurns: 0, preamble: true }, passages: [] }, now: nowIso(),
  });
  return { itemId: item.itemId, conversationId: b.conversationId, userMessageId: b.userMessageId };
}

let tmp: string;
beforeEach(() => {
  db = freshDb();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-sessions-ipc-'));
  fs.mkdirSync(path.join(tmp, 'library', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'out'));
  ctx = { db, repo: new LibraryRepository(db), conversations: new ConversationsRepository(db), layout: { root: path.join(tmp, 'library') } } as unknown as LibraryContext;
  panel.answer = null;
  panel.calls.length = 0;
  panel.during = null;
  lengths.clear();
  judge = null;
  sent.length = 0;
  stopped.length = 0;
  asked.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const CHANNELS = [
  'sessions:list', 'sessions:recent', 'sessions:get', 'sessions:rename', 'sessions:delete', 'sessions:restore', 'sessions:image', 'sessions:addMaterial', 'sessions:removeMaterial', 'sessions:search', 'sessions:export',
];
const inputOf = (channel: string, s: { itemId: string; conversationId: string; userMessageId: string }): unknown =>
  ({
    'sessions:list': { itemId: s.itemId },
    'sessions:recent': undefined,
    'sessions:get': { conversationId: s.conversationId },
    'sessions:rename': { conversationId: s.conversationId, title: '새 이름' },
    'sessions:delete': { conversationId: s.conversationId },
    'sessions:restore': { conversationId: s.conversationId },
    'sessions:image': { messageId: s.userMessageId, ordinal: 0 },
    'sessions:addMaterial': { conversationId: s.conversationId, itemId: s.itemId },
    'sessions:removeMaterial': { conversationId: s.conversationId, key: 'B' },
    'sessions:search': { query: '어텐션' },
    'sessions:export': { conversationId: s.conversationId },
  })[channel];

describe('sessions:* (spec 12)', () => {
  it('registers the eleven channels', () => {
    expect([...handlers.keys()].sort()).toEqual([...CHANNELS].sort());
  });

  it.each(CHANNELS)('%s: the settings window is refused before the library is read', async (channel) => {
    const s = session();
    expect(await call(channel, inputOf(channel, s), SETTINGS_PAGE)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(notices()).toEqual([]);
    expect(ctx!.conversations.conversation(s.conversationId)).toMatchObject({ deleted: false });
  });

  it.each(CHANNELS)('%s: an unknown key is VALIDATION_FAILED', async (channel) => {
    const s = session();
    expect(await call(channel, { ...((inputOf(channel, s) as object | undefined) ?? {}), extra: 1 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(notices()).toEqual([]);
  });

  it.each(CHANNELS)('%s: without a library it is LIBRARY_UNAVAILABLE', async (channel) => {
    const s = session();
    ctx = null;
    expect(await call(channel, inputOf(channel, s))).toMatchObject({ ok: false, code: 'LIBRARY_UNAVAILABLE' });
    expect(notices()).toEqual([]);
  });

  it('list, recent and get read the repository', async () => {
    const s = session('첫 질문입니다');
    expect((await data<SessionSummary[]>('sessions:list', { itemId: s.itemId })).map((x) => [x.id, x.title])).toEqual([[s.conversationId, '첫 질문입니다']]);
    expect(await data('sessions:recent')).toMatchObject({ groups: [{ item: { id: s.itemId }, sessions: [{ id: s.conversationId }] }] });
    const thread = await data<SessionThread>('sessions:get', { conversationId: s.conversationId });
    expect(thread.messages.map((m) => [m.role, m.status])).toEqual([['user', 'complete'], ['tutor', 'streaming']]);
    // The thread is the tutor's, which judges each answer's cites; the repository's own read is only what is stored.
    expect((thread as SessionThread & { judged?: boolean }).judged).toBe(true);
  });

  it('get: a deleted session and a session of an item in the trash are NOT_FOUND', async () => {
    const s = session();
    expect(await call('sessions:get', { conversationId: s.conversationId })).toMatchObject({ ok: true });
    ctx!.conversations.remove(s.conversationId, nowIso());
    expect(await call('sessions:get', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const t = session();
    expect(await call('sessions:get', { conversationId: t.conversationId })).toMatchObject({ ok: true });
    ctx!.repo.trash([t.itemId]);
    expect(await call('sessions:get', { conversationId: t.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('rename changes the row, then sessions:changed{renamed} once, to every window', async () => {
    const s = session();
    const renamed = await data<SessionSummary>('sessions:rename', { conversationId: s.conversationId, title: '  내 세션  ' });
    expect(renamed).toMatchObject({ id: s.conversationId, title: '내 세션', renamed: true });
    expect(notices()).toEqual([{ reason: 'renamed', itemIds: [s.itemId], conversationIds: [s.conversationId] }]);
    // null gives the first question back as the title.
    sent.length = 0;
    expect(await data<SessionSummary>('sessions:rename', { conversationId: s.conversationId, title: null })).toMatchObject({ renamed: false });
    expect(notices()).toHaveLength(1);
  });

  it('delete marks the session deleted and announces it; restore brings it back and announces that', async () => {
    const s = session();
    expect(await call('sessions:delete', { conversationId: s.conversationId })).toEqual({ ok: true, data: undefined });
    expect(ctx!.conversations.conversation(s.conversationId)).toMatchObject({ deleted: true });
    expect(await data<SessionSummary[]>('sessions:list', { itemId: s.itemId })).toEqual([]);
    expect(await call('sessions:restore', { conversationId: s.conversationId })).toEqual({ ok: true, data: undefined });
    expect(ctx!.conversations.conversation(s.conversationId)).toMatchObject({ deleted: false });
    expect(notices()).toEqual([
      { reason: 'deleted', itemIds: [s.itemId], conversationIds: [s.conversationId] },
      { reason: 'restored', itemIds: [s.itemId], conversationIds: [s.conversationId] },
    ]);
  });

  it('delete stops the session\'s answer first: no answer goes on coming in a deleted session (T1a spec 8.9)', async () => {
    const s = session();
    expect(await call('sessions:delete', { conversationId: s.conversationId })).toMatchObject({ ok: true });
    expect(stopped).toEqual([{ conversationId: s.conversationId, live: true }]);
    // Restoring brings nothing back to life: it starts nothing.
    expect(await call('sessions:restore', { conversationId: s.conversationId })).toMatchObject({ ok: true });
    expect(stopped).toHaveLength(1);
  });

  it('nothing is announced when nothing changed: an unknown session, a second delete, a restore of a live one', async () => {
    const s = session();
    const unknown = '9f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
    expect(await call('sessions:rename', { conversationId: unknown, title: 'x' })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await call('sessions:delete', { conversationId: unknown })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await call('sessions:restore', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(notices()).toEqual([]);
    expect(await call('sessions:delete', { conversationId: s.conversationId })).toMatchObject({ ok: true });
    expect(await call('sessions:delete', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(notices()).toHaveLength(1);
  });

  it('image: the stored frame as base64 of its bytes; NOT_FOUND for a message without one, a deleted session and an item in the trash', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const withFrame = () => {
      const item = seedItem(db, { type: 'video' });
      const b = ctx!.conversations.beginTurn({
        conversationId: null, itemId: item.itemId, revisionId: item.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 1000 },
        user: { kind: 'question', text: '이 화면은?', sent: { selection: 0, replayedTurns: 0, preamble: true },
          passages: [{ kind: 'frame', key: 'A', revisionId: item.revisionId, atMs: 1000, decoded: { width: 4, height: 3 }, image: { width: 4, height: 3, bytes: new Uint8Array(bytes), sha256: 'e'.repeat(64) }, label: '0:01', question: null }] },
        now: nowIso(),
      });
      return { ...b, itemId: item.itemId };
    };
    const plain = session();
    expect(await call('sessions:image', { messageId: plain.userMessageId, ordinal: 0 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const a = withFrame();
    expect(await data('sessions:image', { messageId: a.userMessageId, ordinal: 0 })).toEqual({ mime: 'image/jpeg', data: bytes.toString('base64'), width: 4, height: 3 });
    expect(await call('sessions:image', { messageId: a.tutorMessageId, ordinal: 0 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await call('sessions:image', { messageId: '9f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b', ordinal: 0 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(notices()).toEqual([]);
    ctx!.repo.trash([a.itemId]);
    expect(await call('sessions:image', { messageId: a.userMessageId, ordinal: 0 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const b = withFrame();
    expect(await call('sessions:image', { messageId: b.userMessageId, ordinal: 0 })).toMatchObject({ ok: true });
    ctx!.conversations.remove(b.conversationId, nowIso());
    expect(await call('sessions:image', { messageId: b.userMessageId, ordinal: 0 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
  it('image: an ordinal past a question\'s eight passages is VALIDATION_FAILED, and one with no picture is NOT_FOUND', async () => {
    const s = session();
    expect(await call('sessions:image', { messageId: s.userMessageId, ordinal: 8 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:image', { messageId: s.userMessageId, ordinal: -1 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:image', { messageId: s.userMessageId })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:image', { messageId: s.userMessageId, ordinal: 7 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('addMaterial and removeMaterial: the service does it; an unknown key, a lower-case key and a bad id are VALIDATION_FAILED and reach nothing', async () => {
    const s = session();
    expect(await call('sessions:addMaterial', { conversationId: s.conversationId, itemId: s.itemId })).toMatchObject({ ok: true, data: { key: 'B' } });
    expect(await call('sessions:removeMaterial', { conversationId: s.conversationId, key: 'B' })).toMatchObject({ ok: true });
    expect(asked).toEqual([['add', { conversationId: s.conversationId, itemId: s.itemId }], ['remove', { conversationId: s.conversationId, key: 'B' }]]);
    asked.length = 0;
    for (const key of ['a', '0', 'AA', '', 1]) expect(await call('sessions:removeMaterial', { conversationId: s.conversationId, key }), String(key)).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:addMaterial', { conversationId: 'not-an-id', itemId: s.itemId })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:addMaterial', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(asked).toEqual([]);
  });

  it('search: sessions whose name or first question holds the words; an empty or an over-long query is VALIDATION_FAILED', async () => {
    const a = session('어텐션이 뭐야?');
    session('다른 질문입니다');
    const hits = await data<Array<{ session: { id: string } }>>('sessions:search', { query: '어텐션' });
    expect(hits.map((h) => h.session.id)).toEqual([a.conversationId]);
    expect(await data('sessions:search', { query: '없는말없는말' })).toEqual([]);
    expect(await call('sessions:search', { query: '' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:search', { query: 'x'.repeat(201) })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('sessions:search', {})).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });

  describe('sessions:export (M9b spec 13.11)', () => {
    /** A session whose answer came, with a time cite of its own material by the length the service tells. */
    function answered(title: string) {
      const s = session(title);
      const b = ctx!.conversations.beginTurn({
        conversationId: s.conversationId, itemId: s.itemId, revisionId: ctx!.conversations.materials(s.conversationId)[0]!.revisionId!, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
        user: { kind: 'question', text: '두 번째 질문', sent: { selection: 0, replayedTurns: 1, preamble: false }, passages: [] }, now: nowIso(),
      });
      ctx!.conversations.finishTurn(b.tutorMessageId, { status: 'complete', text: '<b>답</b> [[t1:02:05]]', stopReason: 'end_turn', errorCode: null, verified: [] }, nowIso());
      return s;
    }

    it('the file words are spec 17\'s, U+00A0 where the screen binds them', () => {
      expect(mainStrings.sessionExport.file).toEqual({
        material: '자료', started: '시작', agent: '에이전트', question: '질문', answer: '답', noSource: '출처 없음', noAnswer: '답을 받지 못했습니다',
        noteProposal: '노트\u00a0제안', checkProposal: '확인\u00a0문제 제안', saved: '저장함', dismissed: '버림', picture: '붙인\u00a0화면', problem: '문제', solution: '정답',
        text: '구간', cues: '문장',
      });
      expect(mainStrings.sessionExport.agentNames).toEqual({ claude: 'Claude Code', fake: '가짜 에이전트' });
    });

    it('asks in a sheet with its title, the session\'s name and the Markdown filter, then writes sessionMarkdown of the thread read after the panel; the log has counts only', async () => {
      const s = answered('세포막/정리: <요약>');
      lengths.set('A', 4_000_000);
      const file = path.join(tmp, 'out', '세션.md');
      panel.answer = file;
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      expect(await data('sessions:export', { conversationId: s.conversationId })).toEqual({ path: file });
      expect(panel.calls).toHaveLength(1);
      expect(panel.calls[0]).toMatchObject({ parent: 'MAIN', options: { title: '세션 내보내기', defaultPath: path.join('/dl', '세포막 정리 요약.md'), filters: [{ extensions: ['md'] }] } });
      const thread = ctx!.conversations.thread(s.conversationId);
      const expected = sessionMarkdown(thread, {
        words: { ...mainStrings.sessionExport.file, reground: tutorCopy.scope.reground, removedNote: tutorCopy.proposal.removedNote, removedCheck: tutorCopy.proposal.removedCheck },
        shown: (iso) => new Date(iso).toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }),
        agentName: (id) => mainStrings.sessionExport.agentNames[id],
        clock: (ms, key) => formatClock(ms, lengths.get(key) ?? ms),
        page: (page1, para1) => (para1 === null ? `${page1}쪽` : `${page1}쪽\u00a0¶${para1}`),
        regroundWords: tutorCopy.unverified,
      });
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toBe(expected);
      // The answer's cite is unverified (no stored source): "(출처 없음)"; an hour-long recording's clock would read h:mm:ss.
      expect(text).toContain('**답**\n\n&lt;b>답&lt;/b> (출처 없음)\n');
      expect(text).toContain('- 에이전트: 가짜 에이전트\n');
      const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[sessions]'));
      expect(lines).toEqual([expect.stringMatching(/^\[sessions\] export ok turns=2 proposals=0 ms=\d+$/)]);
      // The next panel opens where this one wrote.
      panel.answer = null;
      await call('sessions:export', { conversationId: s.conversationId });
      expect(path.dirname(panel.calls[1]!.options.defaultPath!)).toBe(path.join(tmp, 'out'));
    });

    it('a reground turn is written as the transcript\'s bubble says it, in the renderer\'s own words — never the English instruction it sent the agent', async () => {
      const s = answered('다시 묻기');
      const INSTRUCTION = 'Your previous answer cited page 1 without reading it in that answer. Read those places with Learn\'s tools first, then answer the previous question again, citing only what you read. Answer in the language of the previous question.';
      const b = ctx!.conversations.beginTurn({
        conversationId: s.conversationId, itemId: s.itemId, revisionId: ctx!.conversations.materials(s.conversationId)[0]!.revisionId!, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
        user: { kind: 'reground', text: INSTRUCTION, sent: { selection: 0, replayedTurns: 0, preamble: false }, passages: [] }, now: nowIso(),
      });
      ctx!.conversations.finishTurn(b.tutorMessageId, { status: 'complete', text: '읽고 다시 답했습니다.', stopReason: 'end_turn', errorCode: null, verified: [] }, nowIso());
      // The answer before the reground cited page 1 without reading it (what the service judges): the bubble asks for page 1.
      const doubted = ctx!.conversations.thread(s.conversationId).messages.find((m) => m.role === 'tutor' && m.text.includes('[[t1:02:05]]'))!.id;
      judge = (thread) => ({ ...thread, messages: thread.messages.map((m) => (m.id === doubted ? { ...m, unverified: [{ cite: { key: 'A', kind: 'page', pageIndex: 0, para: null }, outside: false, detail: null }] } : m)) });
      const file = path.join(tmp, 'out', '다시.md');
      panel.answer = file;
      expect(await data('sessions:export', { conversationId: s.conversationId })).toEqual({ path: file });
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('**질문**\n\n1쪽을 먼저 읽고 다시 답해 주세요.\n\n**답**\n\n읽고 다시 답했습니다.\n');
      expect(text).not.toContain('Your previous answer');
      // Nothing to name: the request's own name, "원문 근거 요청".
      judge = null;
      expect(await data('sessions:export', { conversationId: s.conversationId })).toEqual({ path: file });
      expect(fs.readFileSync(file, 'utf8')).toContain('**질문**\n\n원문 근거 요청\n\n**답**\n\n읽고 다시 답했습니다.\n');
      expect(fs.readFileSync(file, 'utf8')).not.toContain('Your previous answer');
    });

    it('a cancelled panel answers null and writes nothing', async () => {
      const s = answered('취소');
      expect(await data('sessions:export', { conversationId: s.conversationId })).toBeNull();
      expect(fs.readdirSync(path.join(tmp, 'out'))).toEqual([]);
    });

    it('a session that is gone is NOT_FOUND before any panel; one deleted, or whose item went to the trash, while the panel was up is NOT_FOUND after it, and nothing is written', async () => {
      const gone = answered('지운 세션');
      ctx!.conversations.remove(gone.conversationId, nowIso());
      expect(await call('sessions:export', { conversationId: gone.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(panel.calls).toEqual([]);
      const s = answered('패널 동안 지움');
      panel.answer = path.join(tmp, 'out', 'a.md');
      panel.during = () => ctx!.conversations.remove(s.conversationId, nowIso());
      expect(await call('sessions:export', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      const t = answered('패널 동안 휴지통');
      panel.during = () => void ctx!.repo.trash([t.itemId]);
      expect(await call('sessions:export', { conversationId: t.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(panel.calls).toHaveLength(2);
      expect(fs.readdirSync(path.join(tmp, 'out'))).toEqual([]);
    });

    it('refuses a destination inside the library, and a folder that refuses the write answers in the export\'s words', async () => {
      const s = answered('거절');
      panel.answer = path.join(tmp, 'library', 'assets', 'a.md');
      expect(await call('sessions:export', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', message: mainStrings.exportCopy.inLibrary });
      panel.answer = path.join(tmp, 'gone', 'a.md');
      expect(await call('sessions:export', { conversationId: s.conversationId })).toMatchObject({ ok: false, code: 'NOT_FOUND', message: mainStrings.exportCopy.folderGone });
    });
  });
});
