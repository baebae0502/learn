import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentsReport, ErrorCode, MessageStatus } from '@learn/domain';

/** A call to main that the test answers when it wants: the IPC's order, and what crosses it, are the test's. */
interface Pending<T> { input: unknown; settle(r: T): void }
type Res = { ok: true; data: unknown } | { ok: false; code: string; message: string; retryable: boolean };
const asks: Array<Pending<Res>> = [];
const reads: Array<Pending<Res>> = [];
const resends: Array<Pending<Res>> = [];
const regrounds: Array<Pending<Res>> = [];
const later = <T,>(list: Array<Pending<T>>) => (input: unknown) => new Promise<T>((settle) => list.push({ input, settle }));
vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  api: () => ({
    tutor: { ask: later(asks), agents: later([]), stop: async () => ({ ok: true, data: undefined }), resend: later(resends), reground: later(regrounds) },
    sessions: { get: later(reads) },
    translation: { cancel: async () => ({ ok: true, data: undefined }) },
  }),
}));

const { regroundAnswer, resendAnswer, sendQuestion, waitEnded } = await import('./useSend');
const { hearTurn } = await import('./useTurnEvents');
const { answerComingIn } = await import('./useSessionThread');
const { readerScopes } = await import('../viewers/readerScope');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');
const { draftKey } = await import('./tutorStore');
const { basketKeyOf, basketStore } = await import('./basketStore');

const ITEM = '5d0c0c60-2b49-4d7b-9a3e-6b1c9d1f0a11';
const OTHER = { conversationId: '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f00', messageId: '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11' };
const MADE = { conversationId: '9b1c2d3e-4f50-4a6b-8c7d-0e1f2a3b4c5d', userMessageId: 'u-1', tutorMessageId: 't-1' };
const READY: AgentsReport = { agents: [], fake: { id: 'fake', name: 'fake', state: 'ready', cliVersion: null, adapterVersion: null, minimum: null, command: null, note: null } };
const ok = (data: unknown): Res => ({ ok: true, data });
const fail = (code: string): Res => ({ ok: false, code, message: '', retryable: false });
const thread = (status: MessageStatus) => ok({ session: {}, item: {}, messages: [{ id: OTHER.messageId, role: 'tutor', status }] });
/** Lets every settled promise run on. */
const drain = () => new Promise<void>((r) => setTimeout(r, 0));

const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();
/** What the basket of the session the tab shows (or `conversationId`) holds. */
const basket = (conversationId: string | null = tab().conversationId) => basketStore.getState().baskets[basketKeyOf(conversationId, ITEM)] ?? [];
let numbered = 0;
/** A span passage of the tab's item, put into the basket of the session the tab shows now. */
function attach(sel: unknown, question: string | null = null, conversationId: string | null = tab().conversationId) {
  const p = { id: `p${(numbered += 1)}`, itemId: ITEM, question, kind: 'text' as const, sel: sel as never };
  expect(basketStore.getState().add(basketKeyOf(conversationId, ITEM), p)).toBe('added');
  return p;
}
/** The new empty session's composer holds `text`; ↩ sends it, and main answers busy with another session's answer. */
async function waitingWith(text: string): Promise<{ sent: Promise<void> }> {
  tab().setDraft(draftKey(null, ITEM), text);
  const sent = sendQuestion(scope, text, 'fake');
  await drain();
  expect(asks).toHaveLength(1);
  asks[0]!.settle(ok({ busyWith: OTHER }));
  await drain();
  expect(tab().waiting).toMatchObject({ text, busyWith: OTHER });
  expect(reads).toHaveLength(1); // the other answer's status, read at once
  return { sent }; // (wrapped: an async function would wait for it)
}

// Whatever a test left on its way ends, so the next one starts with no question of the tab on its way: a wait let go of, the rest refused.
afterEach(async () => {
  tab().setWaiting(null);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // A status read that fails otherwise is tried again: NOT_FOUND ends it at once.
  for (let round = 0; round < 3; round += 1) {
    for (const p of reads) p.settle(fail('NOT_FOUND'));
    for (const list of [asks, resends, regrounds]) for (const p of list) p.settle(fail('CANCELLED'));
    await drain();
  }
  warn.mockRestore();
});

beforeEach(() => {
  asks.length = 0;
  reads.length = 0;
  resends.length = 0;
  regrounds.length = 0;
  tab().setConversation(null);
  tab().setWaiting(null);
  tab().setSent(null);
  tab().setNotice(null);
  basketStore.setState({ baskets: {} });
  tab().setLive(null);
  for (const k of Object.keys(tab().drafts)) tab().setDraft(k, '');
  scope.tutor.setState({ droppedAnswers: [], alert: null, retryRefused: null, pendingMaterials: [] });
  scope.reader.getState().setPdf({ ready: true, pagesCount: 10, pageNumber: 1 });
  queryClient.setQueryData(keys.tutorAgents, READY);
  queryClient.setQueryData(keys.prefs, { tutor: { consent: { version: 1, at: '2026-11-14T00:00:00.000Z' }, agent: 'fake' } });
});

describe('a question that waits for another session\'s answer is sent once that answer ends, and never lost', () => {
  it('waits while the read says the answer still comes; its end notice sends it, once', async () => {
    const { sent } = await waitingWith('다음 질문');
    reads[0]!.settle(thread('streaming'));
    await sent;
    expect(asks).toHaveLength(1);
    expect(tab().waiting).not.toBeNull();
    waitEnded(OTHER.messageId);
    await drain();
    expect(asks).toHaveLength(2);
    expect(asks[1]!.input).toMatchObject({ text: '다음 질문', conversationId: null });
    asks[1]!.settle(ok(MADE));
    await drain();
    expect(tab().waiting).toBeNull();
    expect(tab().conversationId).toBe(MADE.conversationId);
    expect(tab().drafts).toEqual({});
    // A second notice of the same end sends nothing more.
    waitEnded(OTHER.messageId);
    await drain();
    expect(asks).toHaveLength(2);
  });
  it('sends at once when the read finds that answer ended already', async () => {
    const { sent } = await waitingWith('다음 질문');
    reads[0]!.settle(thread('complete'));
    await drain();
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await sent;
    expect(tab().waiting).toBeNull();
  });
  it('keeps an end notice that comes while the read is on its way: when a stale read says it still comes, the question goes', async () => {
    const { sent } = await waitingWith('다음 질문');
    waitEnded(OTHER.messageId); // main ended the turn after it answered busy, and this notice crossed the read
    await drain();
    expect(asks).toHaveLength(1); // not twice: the read is still out
    reads[0]!.settle(thread('streaming'));
    await drain();
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await sent;
    expect(tab().waiting).toBeNull();
    waitEnded(OTHER.messageId);
    await drain();
    expect(asks).toHaveLength(2);
  });
  it('a session that is gone (deleted, or its only question failed before any answer) has no answer coming: sent at once', async () => {
    const { sent } = await waitingWith('다음 질문');
    reads[0]!.settle(fail('NOT_FOUND'));
    await drain();
    expect(reads).toHaveLength(1);
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await sent;
    expect(tab().waiting).toBeNull();
  });
  it('another failed read is tried once more; a second failure ends the wait and sends', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sent } = await waitingWith('다음 질문');
    reads[0]!.settle(fail('INTERNAL'));
    await drain();
    expect(reads).toHaveLength(2);
    expect(asks).toHaveLength(1);
    reads[1]!.settle(fail('INTERNAL'));
    await drain();
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await sent;
    expect(tab().waiting).toBeNull();
    warn.mockRestore();
  });
  it('a failed read whose retry says the answer still comes waits for the end notice', async () => {
    const { sent } = await waitingWith('다음 질문');
    reads[0]!.settle(fail('INTERNAL'));
    await drain();
    reads[1]!.settle(thread('streaming'));
    await sent;
    expect(asks).toHaveLength(1);
    waitEnded(OTHER.messageId);
    await drain();
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await drain();
    expect(tab().waiting).toBeNull();
  });
  it('보내지 않기 while the read is out: nothing is sent, whatever the read and the notices say', async () => {
    const { sent } = await waitingWith('다음 질문');
    tab().setWaiting(null);
    reads[0]!.settle(thread('complete'));
    await sent;
    waitEnded(OTHER.messageId);
    await drain();
    expect(asks).toHaveLength(1);
  });
});

describe('the passage attached in the composer goes with the question, and the answer is heard from its start', () => {
  const passage = {
    anchor: { kind: 'pdf', revisionId: '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11', precision: 'span', pageIndex: 0, quads: [[0, 1, 1, 1, 0, 0, 1, 0]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: '구간', prefix: '', suffix: '' } } },
    text: '구간', pageIndex: 0, multipage: false, long: false, margin: null,
  } as const;
  let placed: ReturnType<typeof attach>;
  beforeEach(() => {
    placed = attach(passage);
    tab().setLive(null);
    scope.reader.getState().setOutline({ rows: [], flat: [], pages: new Map(), resolvedUpTo: 0 });
  });

  it('carries the chip and the outline as cached; its rows written, the chip goes and the tab hears the answer from its start', async () => {
    tab().setDraft(draftKey(null, ITEM), '이 구간은?');
    const sent = sendQuestion(scope, '이 구간은?', 'fake');
    await drain();
    expect(asks[0]!.input).toMatchObject({ passages: [{ kind: 'text', itemId: ITEM, anchor: passage.anchor, text: '구간' }], reader: { pageIndex: 0, pageCount: 10, outline: [], outlineComplete: true, outlineTotal: 0 } });
    expect(basket(), 'the passage is the question\'s while it is on its way').toEqual([]);
    asks[0]!.settle(ok(MADE));
    await sent;
    expect(basket()).toEqual([]);
    expect(tab().sent!.passages).toEqual([placed]);
    expect(tab().live).toMatchObject({ tutorMessageId: MADE.tutorMessageId, text: '', fromStart: true });
  });

  it('a new session\'s first question: the tab moved to the session main made before tutor:ask answered — still heard from its start', async () => {
    const sent = sendQuestion(scope, '이 구간은?', 'fake');
    await drain();
    // main's notice that the session was made comes before its answer to tutor:ask, and moves the tab there.
    tab().setConversation(MADE.conversationId);
    asks[0]!.settle(ok(MADE));
    await sent;
    expect(tab().conversationId).toBe(MADE.conversationId);
    expect(tab().live).toMatchObject({ tutorMessageId: MADE.tutorMessageId, fromStart: true });
  });

  it('a failure before any answer whose notice came before tutor:ask\'s answer leaves no answer coming', async () => {
    const sent = sendQuestion(scope, '이 구간은?', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_START_FAILED' });
    asks[0]!.settle(ok(MADE));
    await sent;
    expect(tab().live).toBeNull();
    expect(answerComingIn(scope)).toBeNull();
  });

  it('keeps the chip when main refuses the question before any row, and while it waits for another session\'s answer', async () => {
    const sent = sendQuestion(scope, '이 구간은?', 'fake');
    await drain();
    asks[0]!.settle(fail('AGENT_NOT_READY'));
    await sent;
    expect(basket()).toEqual([placed]);
    expect(tab().live).toBeNull();
    asks.length = 0;
    await waitingWith('이 구간은?');
    expect(basket()).toEqual([placed]);
  });
});

describe('a failure before any answer gives the question back to the composer that sent it (spec 8.8) — nothing is sent again by itself', () => {
  const passage = {
    anchor: { kind: 'pdf', revisionId: '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11', precision: 'span', pageIndex: 0, quads: [[0, 1, 1, 1, 0, 0, 1, 0]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: '구간', prefix: '', suffix: '' } } },
    text: '구간', pageIndex: 0, multipage: false, long: false, margin: null,
  } as const;
  const CONV = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
  const failedBefore = (conversationId: string, messageId: string, code: ErrorCode = 'AGENT_EXITED') =>
    hearTurn({ conversationId, messageId, kind: 'failed', phase: 'before', code });
  /** The tab's composer holds `text` (and the passage), and ↩ sends it; main writes the rows (a new session's notice first). */
  async function sent(text: string, made = MADE): Promise<void> {
    const key = draftKey(tab().conversationId, ITEM);
    tab().setDraft(key, text);
    attach(passage);
    const going = sendQuestion(scope, text, 'fake');
    await drain();
    if (tab().conversationId === null) tab().setConversation(made.conversationId); // main's notice that the session was made
    asks.at(-1)!.settle(ok(made));
    await going;
  }

  it('a new session\'s first question: its text and chip back, the tab on a new empty session again, the notice there, the focus asked', async () => {
    const focus = tab().composerFocus;
    await sent('첫 질문');
    expect(tab().drafts).toEqual({});
    expect(basket()).toEqual([]);
    expect(tab().sent).toMatchObject({ kind: 'question', tutorMessageId: MADE.tutorMessageId, from: null, text: '첫 질문' });
    const gone = tab().sent!.passages;
    expect(gone).toHaveLength(1);
    failedBefore(MADE.conversationId, MADE.tutorMessageId);
    expect(tab().conversationId).toBeNull();
    expect(tab().drafts).toEqual({ [draftKey(null, ITEM)]: '첫 질문' });
    expect(basket(), 'the passage is back in the basket of the new empty session').toEqual(gone);
    expect(tab().notice).toEqual({ code: 'AGENT_EXITED', afterSeq: 0, agent: 'fake' });
    expect(tab().alert).toMatchObject({ code: 'AGENT_EXITED', phase: 'before', agent: 'fake' });
    expect(tab().composerFocus).toBe(focus + 1);
    expect(tab().sent).toBeNull();
    expect(tab().live).toBeNull();
    expect(asks).toHaveLength(1); // never sent again by itself
  });

  it('a question in a session: back under that session\'s draft, the notice after the turn before it', async () => {
    tab().setConversation(CONV);
    queryClient.setQueryData(keys.sessionThread(CONV), { session: {}, item: {}, messages: [{ id: 'q1', seq: 1, role: 'user', status: 'complete' }, { id: 'a1', seq: 2, role: 'tutor', status: 'complete' }] });
    const made = { conversationId: CONV, userMessageId: 'u-2', tutorMessageId: 't-2' };
    await sent('둘째 질문', made);
    expect(tab().drafts).toEqual({});
    failedBefore(CONV, made.tutorMessageId, 'AGENT_TIMEOUT');
    expect(tab().conversationId).toBe(CONV);
    expect(tab().drafts).toEqual({ [CONV]: '둘째 질문' });
    expect(tab().notice).toEqual({ code: 'AGENT_TIMEOUT', afterSeq: 2, agent: 'fake' });
  });

  it('a failure whose notice beats tutor:ask\'s answer: nothing leaves the composer, and the tab stays on its new empty session', async () => {
    tab().setDraft(draftKey(null, ITEM), '첫 질문');
    const kept = attach(passage);
    const going = sendQuestion(scope, '첫 질문', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    failedBefore(MADE.conversationId, MADE.tutorMessageId, 'AGENT_START_FAILED');
    asks[0]!.settle(ok(MADE));
    await going;
    expect(tab().conversationId).toBeNull();
    expect(tab().drafts).toEqual({ [draftKey(null, ITEM)]: '첫 질문' });
    expect(basket()).toEqual([kept]);
    expect(tab().notice).toMatchObject({ code: 'AGENT_START_FAILED', afterSeq: 0 });
    expect(tab().live).toBeNull();
    expect(tab().sent).toBeNull();
  });

  it('a send main refused (offline, the agent not ready, its login): the text and chip stay, the notice stands, the focus is asked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const focus = tab().composerFocus;
    tab().setDraft(draftKey(null, ITEM), '질문');
    const kept = attach(passage);
    const going = sendQuestion(scope, '질문', 'fake');
    await drain();
    asks[0]!.settle(fail('OFFLINE'));
    await going;
    expect(tab().drafts).toEqual({ [draftKey(null, ITEM)]: '질문' });
    expect(basket()).toEqual([kept]);
    expect(tab().notice).toEqual({ code: 'OFFLINE', afterSeq: 0, agent: 'fake' });
    expect(tab().composerFocus).toBe(focus + 1);
    // The next send takes the notice away (and is the one send: nothing went by itself).
    const again = sendQuestion(scope, '질문', 'fake');
    expect(tab().notice).toBeNull();
    await drain();
    expect(asks).toHaveLength(2);
    asks[1]!.settle(ok(MADE));
    await again;
    warn.mockRestore();
  });

  it('the passages come back first and what was attached meanwhile after them, each with its question', async () => {
    tab().setConversation(CONV);
    const made = { conversationId: CONV, userMessageId: 'u-2', tutorMessageId: 't-2' };
    attach({ ...passage, pageIndex: 3, text: '앞 구간', anchor: { ...passage.anchor, pageIndex: 3 } }, '왜 그런가요?');
    await sent('둘째 질문', made);
    const gone = tab().sent!.passages.map((p) => p.id);
    expect(gone).toHaveLength(2);
    const since = attach({ ...passage, pageIndex: 5, text: '새 구간', anchor: { ...passage.anchor, pageIndex: 5 } });
    failedBefore(CONV, made.tutorMessageId);
    expect(basket().map((p) => p.id)).toEqual([...gone, since.id]);
    expect(basket()[0]!.question).toBe('왜 그런가요?');
    expect(tab().drafts).toEqual({ [CONV]: '둘째 질문' });
  });

  it('the passages go back to the session\'s basket although the tab shows another session now; the text still goes to that session\'s draft, the notice stays unsaid', async () => {
    tab().setConversation(CONV);
    const made = { conversationId: CONV, userMessageId: 'u-2', tutorMessageId: 't-2' };
    await sent('둘째 질문', made);
    tab().setConversation(OTHER.conversationId);
    failedBefore(CONV, made.tutorMessageId);
    expect(basket(OTHER.conversationId)).toEqual([]);
    expect(basket(CONV)).toHaveLength(1);
    expect(tab().drafts).toEqual({ [CONV]: '둘째 질문' });
    expect(tab().notice).toBeNull();
  });

  it('what no longer fits comes back no further: the basket\'s refusal line says what stopped it', async () => {
    tab().setConversation(CONV);
    const made = { conversationId: CONV, userMessageId: 'u-2', tutorMessageId: 't-2' };
    await sent('둘째 질문', made);
    for (let n = 1; n <= 8; n += 1) attach({ ...passage, pageIndex: n, text: `구간 ${n}`, anchor: { ...passage.anchor, pageIndex: n } });
    const refused = tab().refused?.at ?? 0;
    failedBefore(CONV, made.tutorMessageId);
    expect(basket()).toHaveLength(8);
    expect(tab().refused).toEqual({ why: 'full', at: refused + 1 });
  });

  it('refused for consent: the prefs are read again (the card shows), the question stays, and no failure notice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    tab().setDraft(draftKey(null, ITEM), '질문');
    const going = sendQuestion(scope, '질문', 'fake');
    await drain();
    asks[0]!.settle(fail('TUTOR_CONSENT_REQUIRED'));
    await going;
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.prefs });
    expect(tab().drafts).toEqual({ [draftKey(null, ITEM)]: '질문' });
    expect(tab().notice).toBeNull();
    expect(tab().alert).toBeNull();
    invalidate.mockRestore();
    warn.mockRestore();
  });

  it('only the tab that sent it: another tab on the same session gets nothing back and no notice', async () => {
    const other = readerScopes.get('2b7e1c4d-5f6a-4b8c-9d0e-1f2a3b4c5d6e');
    other.tutor.getState().setConversation(MADE.conversationId);
    await sent('첫 질문');
    failedBefore(MADE.conversationId, MADE.tutorMessageId);
    expect(other.tutor.getState().notice).toBeNull();
    expect(other.tutor.getState().drafts).toEqual({});
    expect(tab().notice).not.toBeNull();
    expect(basket(null), 'the first question\'s session is gone: its passages are the new empty session\'s again').toHaveLength(1);
    other.tutor.getState().setConversation(null);
  });

  it('a failure after the answer began gives nothing back: the failed answer says it, the tab says it once', async () => {
    await sent('첫 질문');
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'text', append: '부분' });
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'during', code: 'AGENT_EXITED' });
    expect(tab().drafts).toEqual({});
    expect(tab().notice).toBeNull();
    expect(tab().sent).toBeNull();
    expect(tab().conversationId).toBe(MADE.conversationId);
    expect(tab().alert).toMatchObject({ code: 'AGENT_EXITED', phase: 'during' });
  });
});

describe('다시 보내기 and 원문 근거로 다시 묻기', () => {
  const CONV = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
  beforeEach(() => {
    tab().setConversation(CONV);
    queryClient.setQueryData(keys.sessionThread(CONV), { session: {}, item: {}, messages: [{ id: 'q1', seq: 1, role: 'user', status: 'complete' }, { id: 'a1', seq: 2, role: 'tutor', status: 'failed' }] });
  });

  it('a resend asks main with the reader as it is; the new answer is heard from its start', async () => {
    const going = resendAnswer(scope, 'a1');
    await drain();
    expect(resends[0]!.input).toMatchObject({ messageId: 'a1', reader: { pageIndex: 0, pageCount: 10 } });
    resends[0]!.settle(ok({ tutorMessageId: 'a2' }));
    await going;
    expect(tab().live).toMatchObject({ tutorMessageId: 'a2', fromStart: true });
    expect(tab().retryRefused).toBeNull();
  });

  it('a resend main refused (nothing changed): that code over the failed answer, the composer as it was', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    tab().setDraft(CONV, '쓰던 글');
    const going = resendAnswer(scope, 'a1');
    await drain();
    resends[0]!.settle(fail('OFFLINE'));
    await going;
    expect(tab().retryRefused).toEqual({ messageId: 'a1', code: 'OFFLINE' });
    expect(tab().alert).toMatchObject({ code: 'OFFLINE', phase: 'during' });
    expect(tab().drafts).toEqual({ [CONV]: '쓰던 글' });
    expect(tab().notice).toBeNull();
    // A second press is the one that goes: the refusal's words go with it.
    const again = resendAnswer(scope, 'a1');
    expect(tab().retryRefused).toBeNull();
    await drain();
    resends[1]!.settle(ok({ tutorMessageId: 'a2' }));
    await again;
    warn.mockRestore();
  });

  it('one press at a time: a second while the first is on its way does nothing', async () => {
    const going = resendAnswer(scope, 'a1');
    void resendAnswer(scope, 'a1');
    await drain();
    expect(resends).toHaveLength(1);
    resends[0]!.settle(ok({ tutorMessageId: 'a2' }));
    await going;
  });

  it('a reground that fails before its answer: only its turn goes, nothing comes back to the composer, its title stands', async () => {
    const focus = tab().composerFocus;
    const going = regroundAnswer(scope, 'a1');
    await drain();
    expect(regrounds[0]!.input).toMatchObject({ messageId: 'a1', reader: { pageCount: 10 } });
    regrounds[0]!.settle(ok({ userMessageId: 'u-2', tutorMessageId: 't-2' }));
    await going;
    expect(tab().live).toMatchObject({ tutorMessageId: 't-2', fromStart: true });
    hearTurn({ conversationId: CONV, messageId: 't-2', kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    expect(tab().notice).toEqual({ code: 'AGENT_EXITED', afterSeq: 2, agent: 'fake', reground: true });
    expect(tab().drafts).toEqual({});
    expect(tab().composerFocus).toBe(focus);
    expect(tab().conversationId).toBe(CONV);
  });

  it('a reground main refused: its title stands after the answer, nothing else', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const going = regroundAnswer(scope, 'a1');
    await drain();
    regrounds[0]!.settle(fail('AGENT_NOT_READY'));
    await going;
    expect(tab().notice).toEqual({ code: 'AGENT_NOT_READY', afterSeq: 2, agent: 'fake', reground: true });
    warn.mockRestore();
  });
});

describe('a time reader\'s snapshot (spec 7.1)', () => {
  const TIME = '7a1d2e3f-4b5c-4d6e-8f70-81920a3b4c5d';
  const time = readerScopes.get(TIME);
  const reader = () => (asks.at(-1)!.input as { reader: unknown }).reader;
  const ask = async (): Promise<void> => {
    time.tutor.getState().setDraft(draftKey(null, TIME), '이 부분은?');
    void sendQuestion(time, '이 부분은?', 'fake');
    await drain();
  };
  it('while the video opens nothing is sent: no snapshot', async () => {
    time.video.getState().patch({ status: 'opening', durationMs: 0 });
    await ask();
    expect(asks).toHaveLength(0);
    time.video.getState().patch({ status: 'ready', durationMs: 0 });
    await ask();
    expect(asks).toHaveLength(0);
  });
  it('once it plays the question carries the clock, the length and the shown track, the time never past the length', async () => {
    time.video.getState().patch({ status: 'ready', durationMs: 60_000.4, timeMs: 12_345.6, trackId: '3b8f1c2d-0a4e-4f6b-9c7d-5e1a2b3c4d5e' });
    await ask();
    expect(reader()).toEqual({ kind: 'time', timeMs: 12_346, durationMs: 60_000, trackId: '3b8f1c2d-0a4e-4f6b-9c7d-5e1a2b3c4d5e' });
    asks.at(-1)!.settle(fail('CANCELLED'));
    await drain();
    time.video.getState().patch({ timeMs: 99_000, trackId: null });
    await ask();
    expect(reader()).toEqual({ kind: 'time', timeMs: 60_000, durationMs: 60_000, trackId: null });
  });
});

describe('the frame a question carries (spec 9.1, 9.7, K35, 3.5)', () => {
  const TIME = '6c2e3f40-5b6c-4e7f-9a81-92a3b4c5d6e7';
  const time = readerScopes.get(TIME);
  const ttab = () => time.tutor.getState();
  const MADE_F = { conversationId: '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f', userMessageId: 'uf-1', tutorMessageId: 'tf-1' };
  const shot = (url: string, atMs = 12_000) => ({ atMs, decodedWidth: 1920, decodedHeight: 1080, image: { width: 1280, height: 720, data: 'AAAA' }, url, clock: '0:12' });
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const mine = (conversationId: string | null = ttab().conversationId) => basketStore.getState().baskets[basketKeyOf(conversationId, TIME)] ?? [];
  /** A captured frame put into the basket of the session the tab shows, as ⇧⌘A does. */
  const capture = (url: string, atMs = 12_000) => {
    const p = { id: `f-${url}`, itemId: TIME, question: null, kind: 'frame' as const, frame: shot(url, atMs) };
    expect(basketStore.getState().add(basketKeyOf(ttab().conversationId, TIME), p)).toBe('added');
    return p;
  };
  beforeEach(() => {
    time.video.getState().patch({ status: 'ready', durationMs: 60_000, timeMs: 12_000, trackId: null });
    ttab().setConversation(null);
    basketStore.setState({ baskets: {} });
    ttab().setSent(null);
    ttab().setNotice(null);
    ttab().setWaiting(null);
    ttab().setLive(null);
    ttab().setDraft(draftKey(null, TIME), '');
    time.tutor.setState({ droppedAnswers: [] });
    revoke.mockClear();
  });
  async function send(text: string, made = MADE_F): Promise<void> {
    ttab().setDraft(draftKey(null, TIME), text);
    const going = sendQuestion(time, text, 'fake');
    await drain();
    if (ttab().conversationId === null) ttab().setConversation(made.conversationId);
    asks.at(-1)!.settle(ok(made));
    await going;
  }

  it('carries the picture and its sizes without the address and the clock, empties the basket, and the question\'s bubble draws the address while the turn is sent', async () => {
    const f = capture('blob:one');
    await send('이 화면은?');
    expect((asks[0]!.input as { passages: unknown }).passages).toEqual([{ kind: 'frame', itemId: TIME, atMs: 12_000, decodedWidth: 1920, decodedHeight: 1080, image: { width: 1280, height: 720, data: 'AAAA' } }]);
    expect(mine(null)).toEqual([]);
    expect(mine(MADE_F.conversationId)).toEqual([]);
    expect(ttab().sent).toMatchObject({ userMessageId: MADE_F.userMessageId, passages: [f] });
    expect(revoke).not.toHaveBeenCalled();
    const { sentFrameUrl } = await import('./tutorStore');
    expect(sentFrameUrl(ttab(), MADE_F.userMessageId)).toBe('blob:one');
    expect(sentFrameUrl(ttab(), 'another-question')).toBeNull();
  });
  it('once the answer is stored the window lets go of the picture — its address revoked, its bytes held nowhere — and the bubble reads the stored one', async () => {
    const { sentFrameUrl } = await import('./tutorStore');
    for (const end of ['done', 'failed during'] as const) {
      revoke.mockClear();
      ttab().setSent(null);
      ttab().setConversation(null);
      const f = capture(`blob:${end}`);
      await send('이 화면은?');
      // Positive control: while its answer comes the turn holds the picture and the bubble draws it.
      expect(sentFrameUrl(ttab(), MADE_F.userMessageId)).toBe(f.frame.url);
      hearTurn(end === 'done'
        ? { conversationId: MADE_F.conversationId, messageId: MADE_F.tutorMessageId, kind: 'done', status: 'complete', stopReason: 'end_turn', sources: [], unverified: [] }
        : { conversationId: MADE_F.conversationId, messageId: MADE_F.tutorMessageId, kind: 'failed', phase: 'during', code: 'AGENT_EXITED' });
      expect(revoke, end).toHaveBeenCalledWith(f.frame.url);
      expect(ttab().sent, end).toBeNull();
      expect(sentFrameUrl(ttab(), MADE_F.userMessageId), end).toBeNull();
    }
  });
  it('a closed tab lets go of the address its sent turn holds; the basket\'s are the basket\'s', async () => {
    const id = '7d3e4f50-6c7d-4e8f-9a01-a2b3c4d5e6f7';
    const closing = readerScopes.get(id);
    closing.video.getState().patch({ status: 'ready', durationMs: 60_000, timeMs: 12_000, trackId: null });
    const going = { id: 'f-going', itemId: id, question: null, kind: 'frame' as const, frame: shot('blob:going') };
    basketStore.getState().add(basketKeyOf(null, id), going);
    closing.tutor.getState().setDraft(draftKey(null, id), '질문');
    const sending = sendQuestion(closing, '질문', 'fake');
    await drain();
    closing.tutor.getState().setConversation(MADE_F.conversationId);
    asks.at(-1)!.settle(ok({ ...MADE_F, userMessageId: 'uf-closing', tutorMessageId: 'tf-closing' }));
    await sending;
    revoke.mockClear();
    readerScopes.drop(id);
    expect(revoke.mock.calls.map((c) => c[0])).toEqual(['blob:going']);
  });
  it('carries none when the basket is empty (the next question goes without)', async () => {
    await send('그 뒤는요?');
    expect((asks[0]!.input as { passages: unknown }).passages).toEqual([]);
  });
  it('a refusal leaves the basket as it was, address kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = capture('blob:refused');
    ttab().setDraft(draftKey(null, TIME), '질문');
    const going = sendQuestion(time, '질문', 'fake');
    await drain();
    asks[0]!.settle(fail('OFFLINE'));
    await going;
    expect(mine()).toEqual([f]);
    expect(revoke).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('a failure before the answer gives the picture back to the basket with the text, and it is no bubble\'s any more', async () => {
    const f = capture('blob:back');
    await send('질문');
    hearTurn({ conversationId: MADE_F.conversationId, messageId: MADE_F.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    expect(mine()).toEqual([f]);
    expect(ttab().drafts).toEqual({ [draftKey(null, TIME)]: '질문' });
    const { sentFrameUrl } = await import('./tutorStore');
    expect(sentFrameUrl(ttab(), MADE_F.userMessageId)).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
  });
  it('a screen taken since comes after the one that went: both are there, each its own number (a frame never replaces one)', async () => {
    const f = capture('blob:old');
    await send('질문');
    const since = capture('blob:newer', 12_000);
    hearTurn({ conversationId: MADE_F.conversationId, messageId: MADE_F.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    expect(mine().map((p) => p.id)).toEqual([f.id, since.id]);
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe('a question that asks only through its passages (spec 3.1 L2)', () => {
  it('goes with no text of its own when a passage of the basket asks something; with neither it does not go', async () => {
    const sel = { anchor: { kind: 'pdf', revisionId: '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11', precision: 'span', pageIndex: 0, quads: [[0, 1, 1, 1, 0, 0, 1, 0]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: '구간', prefix: '', suffix: '' } } }, text: '구간', pageIndex: 0, multipage: false, long: false, margin: null };
    // The negative first: a passage with no question and no text goes nowhere.
    attach(sel);
    void sendQuestion(scope, '', 'fake');
    await drain();
    expect(asks).toHaveLength(0);
    basketStore.setState({ baskets: {} });
    attach(sel, '이 가정은 왜 필요한가요?');
    const going = sendQuestion(scope, '', 'fake');
    await drain();
    expect(asks).toHaveLength(1);
    expect(asks[0]!.input).toMatchObject({ text: '', passages: [{ kind: 'text', question: '이 가정은 왜 필요한가요?' }] });
    asks[0]!.settle(ok(MADE));
    await going;
    expect(basket()).toEqual([]);
  });
});

describe('the materials a new session waits with go with its first question (spec 5.2)', () => {
  const B = '1b1b1b1b-2b49-4d7b-9a3e-6b1c9d1f0a11';
  const C = '2c2c2c2c-2b49-4d7b-9a3e-6b1c9d1f0a11';
  it('carry them with the first question of a new session and are gone once its rows are written', async () => {
    tab().setPendingMaterials([B, C]);
    tab().setDraft(draftKey(null, ITEM), '첫 질문');
    const going = sendQuestion(scope, '첫 질문', 'fake');
    await drain();
    expect(asks[0]!.input).toMatchObject({ conversationId: null, materials: [B, C] });
    expect(tab().pendingMaterials, 'still there until the rows are written').toEqual([B, C]);
    asks[0]!.settle(ok(MADE));
    await going;
    expect(tab().pendingMaterials).toEqual([]);
  });
  it('are not sent with a question of a session that exists (positive control: the same tab, a new session before)', async () => {
    const CONV = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
    tab().setConversation(CONV);
    tab().setPendingMaterials([B]);
    const going = sendQuestion(scope, '둘째 질문', 'fake');
    await drain();
    expect(asks[0]!.input).toMatchObject({ conversationId: CONV, materials: [] });
    asks[0]!.settle(ok({ ...MADE, conversationId: CONV }));
    await going;
    expect(tab().pendingMaterials, 'a session\'s own question does not take what a new one waits with').toEqual([B]);
  });
  it('stay when main refuses the question before any row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    tab().setPendingMaterials([B]);
    const going = sendQuestion(scope, '질문', 'fake');
    await drain();
    asks[0]!.settle(fail('AGENT_NOT_READY'));
    await going;
    expect(tab().pendingMaterials).toEqual([B]);
    warn.mockRestore();
  });
  it('stay while the question waits for another session\'s answer', async () => {
    tab().setPendingMaterials([B]);
    await waitingWith('질문');
    expect(tab().pendingMaterials).toEqual([B]);
  });
  it('come back with a failure before the answer, first, before what was picked meanwhile, four at most', async () => {
    tab().setPendingMaterials([B, C]);
    tab().setDraft(draftKey(null, ITEM), '첫 질문');
    const going = sendQuestion(scope, '첫 질문', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    asks[0]!.settle(ok(MADE));
    await going;
    expect(tab().pendingMaterials).toEqual([]);
    tab().setConversation(null);
    tab().setPendingMaterials(['d', B, 'e', 'f', 'g']);
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    expect(tab().conversationId).toBeNull();
    expect(tab().pendingMaterials).toEqual([B, C, 'd', 'e']);
  });
  it('do not come back onto a session the tab was moved to meanwhile (the case before this one is the positive control)', async () => {
    const ELSEWHERE = '8d8d8d8d-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
    tab().setPendingMaterials([B]);
    const going = sendQuestion(scope, '첫 질문', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    asks[0]!.settle(ok(MADE));
    await going;
    tab().setConversation(ELSEWHERE);
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_EXITED' });
    expect(tab().conversationId).toBe(ELSEWHERE);
    expect(tab().pendingMaterials, 'a shown session has no pending materials').toEqual([]);
  });
  it('come back when the failure beat tutor:ask\'s own answer', async () => {
    tab().setPendingMaterials([B]);
    tab().setDraft(draftKey(null, ITEM), '첫 질문');
    const going = sendQuestion(scope, '첫 질문', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'before', code: 'AGENT_START_FAILED' });
    asks[0]!.settle(ok(MADE));
    await going;
    expect(tab().pendingMaterials).toEqual([B]);
  });
  it('do not come back from a failure during the answer', async () => {
    tab().setPendingMaterials([B]);
    const going = sendQuestion(scope, '질문', 'fake');
    await drain();
    tab().setConversation(MADE.conversationId);
    asks[0]!.settle(ok(MADE));
    await going;
    hearTurn({ conversationId: MADE.conversationId, messageId: MADE.tutorMessageId, kind: 'failed', phase: 'during', code: 'AGENT_EXITED' });
    expect(tab().pendingMaterials).toEqual([]);
  });
});
