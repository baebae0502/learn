import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnError, type AgentsReport, type Result } from '@learn/domain';
import type { TutorService } from '../tutor/service';
import type { IpcDeps } from './register';
import { fakeSender, stubDeps } from './test-deps';

type Listener = (event: unknown, raw: unknown) => Promise<Result<unknown>>;
const handlers = new Map<string, Listener>();
const sent: Array<{ win: number; channel: string; payload: unknown }> = [];
function win(id: number) {
  return { isDestroyed: () => false, webContents: { id, isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ win: id, channel, payload }) } };
}
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Listener) => handlers.set(channel, fn) },
  BrowserWindow: { getAllWindows: () => [win(41), win(42)] },
}));

const { createHandle } = await import('./register');
const { registerTutorIpc } = await import('./tutor');
const { onBroadcast } = await import('../events');
/** What main's own observers hear (events.ts onBroadcast) — the same broadcast the windows get. */
const heard: Array<{ name: string; payload: unknown }> = [];
onBroadcast((e) => void heard.push(e));

const ITEM = '3f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
const CONV = '4f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
const MSG = '5f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
const READER = { pageIndex: 0, pageCount: 10, outline: [], outlineComplete: true, outlineTotal: 0 };
const REPORT: AgentsReport = { agents: [], fake: null };
const ROWS = { conversationId: CONV, userMessageId: MSG, tutorMessageId: ITEM };

function fakeService() {
  return {
    consent: vi.fn(() => {}),
    agents: vi.fn(async () => REPORT),
    chooseAgent: vi.fn(async () => {}),
    view: vi.fn(() => {}),
    warm: vi.fn(async () => {}),
    ask: vi.fn(async (): Promise<Awaited<ReturnType<TutorService['ask']>>> => ROWS),
    stop: vi.fn(() => {}),
    stopConversation: vi.fn(() => {}),
    resend: vi.fn(async () => ({ tutorMessageId: MSG })),
    reground: vi.fn(async () => ({ userMessageId: MSG, tutorMessageId: ITEM })),
    removeWorkFolders: vi.fn(async () => {}),
    setTimeouts: vi.fn(() => {}),
    processes: vi.fn(() => ({ count: 0, max: 0, conversationIds: [] })),
    resetProcessMax: vi.fn(() => {}),
    killAgent: vi.fn(() => {}),
    failNextAgents: vi.fn(() => {}),
    shutdown: vi.fn(async () => {}),
    addMaterial: vi.fn(() => ({}) as never),
    removeMaterial: vi.fn(() => {}),
    materialsChanged: vi.fn(() => {}),
    thread: vi.fn(() => ({}) as never),
    materialLengths: vi.fn(() => new Map()),
  } satisfies TutorService;
}

let service = fakeService();
const deps: IpcDeps = stubDeps({ tutor: service });
registerTutorIpc(createHandle(null), deps);
const MAIN_PAGE = fakeSender(41, 'main');
const SETTINGS_PAGE = fakeSender(42, 'settings');
const SHEET_PAGE = fakeSender(43, 'sheet');
const call = (channel: string, raw: unknown, sender = MAIN_PAGE) => handlers.get(channel)!({ sender, senderFrame: { url: 'learn://app/index.html?window=main' } }, raw);

/** A valid input of each channel, and the service call it becomes. */
const VALID: Record<string, { input: unknown; called: (s: ReturnType<typeof fakeService>) => unknown[][]; args: unknown[] }> = {
  'tutor:consent': { input: { grant: true }, called: (s) => s.consent.mock.calls, args: [] },
  'tutor:agents': { input: { mode: 'cached' }, called: (s) => s.agents.mock.calls, args: [{ mode: 'cached' }] },
  'tutor:chooseAgent': { input: { agent: 'fake' }, called: (s) => s.chooseAgent.mock.calls, args: ['fake'] },
  'tutor:view': { input: { view: { itemId: ITEM, conversationId: null } }, called: (s) => s.view.mock.calls, args: [{ itemId: ITEM, conversationId: null }] },
  'tutor:warm': { input: { itemId: ITEM, conversationId: CONV }, called: (s) => s.warm.mock.calls, args: [{ itemId: ITEM, conversationId: CONV }] },
  'tutor:ask': {
    input: { itemId: ITEM, conversationId: null, text: '어텐션이 뭐야?', reader: READER },
    called: (s) => s.ask.mock.calls, args: [{ itemId: ITEM, conversationId: null, text: '어텐션이 뭐야?', passages: [], materials: [], reader: READER }],
  },
  'tutor:stop': { input: { messageId: MSG }, called: (s) => s.stop.mock.calls, args: [MSG] },
  'tutor:resend': { input: { messageId: MSG, itemId: MSG, reader: READER }, called: (s) => s.resend.mock.calls, args: [{ messageId: MSG, itemId: MSG, reader: READER }] },
  'tutor:reground': { input: { messageId: MSG, itemId: MSG, reader: READER }, called: (s) => s.reground.mock.calls, args: [{ messageId: MSG, itemId: MSG, reader: READER }] },
};
const CHANNELS = Object.keys(VALID);
const ALL_CHANNELS = [...CHANNELS, 'tutor:proposal'];

beforeEach(() => {
  service = fakeService();
  deps.tutor = service;
  sent.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});

describe('tutor:* (spec 12)', () => {
  it('registers the ten channels', () => {
    expect(CHANNELS.every((c) => handlers.has(c))).toBe(true);
    expect([...handlers.keys()].filter((c) => c.startsWith('tutor:')).sort()).toEqual([...ALL_CHANNELS].sort());
  });

  it.each(CHANNELS)('%s: the main window\'s input reaches the service as it was parsed', async (channel) => {
    const v = VALID[channel]!;
    expect(await call(channel, v.input)).toMatchObject({ ok: true });
    expect(v.called(service)).toEqual([v.args]);
  });

  it.each(CHANNELS)('%s: the settings window and a sheet are refused before the service', async (channel) => {
    const v = VALID[channel]!;
    expect(await call(channel, v.input, SETTINGS_PAGE)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(await call(channel, v.input, SHEET_PAGE)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(v.called(service)).toEqual([]);
  });

  it.each(CHANNELS)('%s: an unknown key is VALIDATION_FAILED', async (channel) => {
    const v = VALID[channel]!;
    expect(await call(channel, { ...(v.input as object), extra: 1 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(v.called(service)).toEqual([]);
  });

  it('a question of 8,000 characters is taken, of 8,001 refused', async () => {
    const ask = VALID['tutor:ask']!.input as Record<string, unknown>;
    expect(await call('tutor:ask', { ...ask, text: 'a'.repeat(8000) })).toMatchObject({ ok: true });
    expect(await call('tutor:ask', { ...ask, text: 'a'.repeat(8001) })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(service.ask).toHaveBeenCalledTimes(1);
  });

  it('tutor:ask refuses the old selection and frame fields, and a question that is empty with no passage question', async () => {
    const ask = VALID['tutor:ask']!.input as Record<string, unknown>;
    expect(await call('tutor:ask', { ...ask, selection: null })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:ask', { ...ask, frame: null })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:ask', { ...ask, text: '' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(service.ask).not.toHaveBeenCalled();
  });

  it('tutor:view takes { view } — { view: null } is the panel showing no session — and refuses a bare key', async () => {
    expect(await call('tutor:view', { view: null })).toMatchObject({ ok: true });
    expect(service.view.mock.calls).toEqual([[null]]);
    expect(await call('tutor:view', { itemId: ITEM, conversationId: null })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:view', null)).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(service.view).toHaveBeenCalledTimes(1);
  });

  it('tutor:ask answers the rows, or the answer it waits for (busyWith) as it is', async () => {
    const ask = VALID['tutor:ask']!.input;
    expect(await call('tutor:ask', ask)).toEqual({ ok: true, data: ROWS });
    const busy = { busyWith: { conversationId: CONV, messageId: MSG } };
    service.ask.mockResolvedValueOnce(busy);
    expect(await call('tutor:ask', ask)).toEqual({ ok: true, data: busy });
  });

  it('a refusal of the service keeps its code', async () => {
    service.agents.mockRejectedValueOnce(new LearnError('TUTOR_CONSENT_REQUIRED', 'consent first'));
    expect(await call('tutor:agents', { mode: 'cached' })).toMatchObject({ ok: false, code: 'TUTOR_CONSENT_REQUIRED' });
    service.ask.mockRejectedValueOnce(new LearnError('AGENT_BUSY', 'busy'));
    expect(await call('tutor:ask', VALID['tutor:ask']!.input)).toMatchObject({ ok: false, code: 'AGENT_BUSY' });
  });

  it.each(CHANNELS)('%s: without a library (no service) it is LIBRARY_UNAVAILABLE', async (channel) => {
    const v = VALID[channel]!;
    deps.tutor = null;
    expect(await call(channel, v.input)).toMatchObject({ ok: false, code: 'LIBRARY_UNAVAILABLE' });
    expect(v.called(service)).toEqual([]);
  });
});

describe('tutor:proposal (spec 13.6)', () => {
  const VIEW = { ordinal: 0, kind: 'note', state: 'accepted' };
  const input = { messageId: MSG, ordinal: 0, action: 'accept' as const };
  const decideProposal = vi.fn();
  const settings = { get: vi.fn((): unknown => undefined) };
  let logged: string[] = [];
  beforeEach(() => {
    decideProposal.mockReset();
    settings.get.mockReset();
    deps.getContext = () => ({ conversations: { decideProposal }, settings }) as never;
    logged = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => { logged.push(line); });
  });

  it('an accept reaches storage with the drawing colour, an id and the time, answers the view and tells every window once — through broadcast(), so main\'s own observers hear it too', async () => {
    heard.length = 0;
    decideProposal.mockReturnValue({ view: VIEW, changed: { itemId: ITEM, ids: [CONV] } });
    settings.get.mockReturnValue(3);
    expect(await call('tutor:proposal', input)).toEqual({ ok: true, data: VIEW });
    const [got, d] = decideProposal.mock.calls[0]!;
    expect(got).toEqual(input);
    expect(d).toMatchObject({ color: 3 });
    expect(typeof d.newId()).toBe('string');
    expect(d.now).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(settings.get).toHaveBeenCalledWith('annotations.color');
    expect(sent).toEqual([41, 42].map((w) => ({ win: w, channel: 'evt:annotations-changed', payload: { itemId: ITEM, reason: 'accepted', ids: [CONV] } })));
    expect(heard).toEqual([{ name: 'annotations:changed', payload: { itemId: ITEM, reason: 'accepted', ids: [CONV] } }]);
    expect(logged.filter((l) => l.startsWith('[tutor] proposal accept ok'))).toHaveLength(1);
  });

  it('an unset colour is the default; a dismiss tells nobody', async () => {
    decideProposal.mockReturnValue({ view: VIEW, changed: null });
    expect(await call('tutor:proposal', { ...input, action: 'dismiss' })).toMatchObject({ ok: true });
    expect(decideProposal.mock.calls[0]![1]).toMatchObject({ color: 1 });
    expect(sent).toEqual([]);
  });

  it('a refusal of storage keeps its code and is logged without text; wrong input is VALIDATION_FAILED; other windows are refused', async () => {
    decideProposal.mockImplementation(() => { throw new LearnError('VERSION_CONFLICT', 'stale'); });
    expect(await call('tutor:proposal', input)).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
    expect(logged.some((l) => /^\[tutor\] proposal accept failed code=VERSION_CONFLICT ordinal=0 ms=\d+$/.test(l))).toBe(true);
    expect(sent).toEqual([]);
    decideProposal.mockClear();
    expect(await call('tutor:proposal', { ...input, ordinal: 9 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:proposal', { ...input, extra: 1 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:proposal', { ...input, action: 'dismiss', edited: { text: 'x' } })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('tutor:proposal', input, SETTINGS_PAGE)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(decideProposal).not.toHaveBeenCalled();
  });
});
