import { describe, expect, it, vi } from 'vitest';
import type { MessageView, SessionThread, ToolChip, TutorTurnEvent } from '@learn/domain';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({}) }));

const { applyTurnEvent, createdSession, hearTurn } = await import('./useTurnEvents');
const { queryClient } = await import('../data/query-client');
const { readerScopes } = await import('../viewers/readerScope');
const { keys } = await import('../data/queries');
const { comingAnswer, liveOver } = await import('./useSessionThread');

const C = '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f00';
const M = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
const read = (from: number, to = from, outcome: ToolChip['outcome'] = 'ok'): ToolChip => ({ tool: 'read_pdf_pages', outcome, pageFrom: from, pageTo: to, msFrom: null, msTo: null, withSelection: false, errorCode: null, key: null, query: null, places: null });
/** A notice's own part, each kind on its own (Omit over the union would merge them). */
type Body = TutorTurnEvent extends infer E ? (E extends TutorTurnEvent ? Omit<E, 'conversationId' | 'messageId'> : never) : never;
const ev = (e: Body & { messageId?: string }): TutorTurnEvent => ({ conversationId: C, messageId: M, ...e }) as TutorTurnEvent;

describe('the live turn: what the window heard of an answer still coming', () => {
  it('appends the text, shows a tool while it runs and keeps it once recorded, its pages verified so far', () => {
    let live = applyTurnEvent(null, ev({ kind: 'tool', chip: read(41, 42), running: true }));
    expect(live).toMatchObject({ tutorMessageId: M, text: '', tools: [], running: read(41, 42) });
    expect(live!.readSoFar).toEqual([]);
    live = applyTurnEvent(live, ev({ kind: 'tool', chip: read(41, 42), running: false }));
    expect(live).toMatchObject({ tools: [read(41, 42)], running: null });
    live = applyTurnEvent(live, ev({ kind: 'tool', chip: read(44, 44, 'duplicate'), running: false }));
    live = applyTurnEvent(live, ev({ kind: 'tool', chip: read(50, 50, 'refused'), running: false }));
    expect(live!.readSoFar).toEqual([{ key: 'A', from: 41, to: 42, marks: false }, { key: 'A', from: 44, to: 44, marks: false }]);
    live = applyTurnEvent(live, ev({ kind: 'text', append: '앞 ' }));
    live = applyTurnEvent(live, ev({ kind: 'text', append: '[[p42]]' }));
    expect(live!.text).toBe('앞 [[p42]]');
  });
  it('a notice of another answer starts that one over; the end of the turn leaves the live turn for the stored one to replace', () => {
    const first = applyTurnEvent(null, ev({ kind: 'text', append: 'a' }));
    const other = applyTurnEvent(first, ev({ kind: 'text', append: 'b', messageId: 'other' }));
    expect(other).toMatchObject({ tutorMessageId: 'other', text: 'b', tools: [] });
    expect(applyTurnEvent(first, ev({ kind: 'done', status: 'complete', stopReason: 'end_turn', sources: [], unverified: [] }))).toBe(first);
    expect(applyTurnEvent(first, ev({ kind: 'failed', phase: 'during', code: 'AGENT_EXITED' }))).toBe(first);
  });
  it('proposal notices stand in the live turn in their ordinal\'s order, whatever order they come in; the same ordinal again takes its place', () => {
    const proposal = (ordinal: number, text: string) => ({ ordinal, kind: 'note' as const, key: 'A' as const, label: '1쪽', place: { kind: 'page' as const, pageIndex: 0, para: null, paragraph: null }, anchorId: null, revisionId: null, note: { text }, check: null, state: 'pending' as const, result: null });
    let live = applyTurnEvent(null, ev({ kind: 'text', append: 'a' }));
    live = applyTurnEvent(live, ev({ kind: 'proposal', proposal: proposal(1, 'second') }));
    live = applyTurnEvent(live, ev({ kind: 'proposal', proposal: proposal(0, 'first') }));
    expect(live!.proposals.map((p) => [p.ordinal, p.note!.text])).toEqual([[0, 'first'], [1, 'second']]);
    expect(live!.text).toBe('a');
    live = applyTurnEvent(live, ev({ kind: 'proposal', proposal: proposal(1, 'again') }));
    expect(live!.proposals.map((p) => [p.ordinal, p.note!.text])).toEqual([[0, 'first'], [1, 'again']]);
    // A proposal heard first starts the live turn, as any notice does.
    expect(applyTurnEvent(null, ev({ kind: 'proposal', proposal: proposal(0, 'n') }))).toMatchObject({ tutorMessageId: M, text: '', proposals: [proposal(0, 'n')] });
  });
});

const answer = (over: Partial<MessageView> = {}): MessageView => ({
  id: M, seq: 2, role: 'tutor', kind: 'answer', text: '', status: 'streaming', stopReason: null, errorCode: null, agent: 'fake', createdAt: '2026-11-12T00:00:00.000Z',
  passages: [], sources: [], tools: [], sent: null, unverified: null, proposals: [], ...over,
});
const thread = (...messages: MessageView[]): SessionThread => ({
  session: { id: C, itemId: 'i', title: 'q', renamed: false, agent: 'fake', mixedAgents: false, createdAt: '2026-11-12T00:00:00.000Z', updatedAt: '2026-11-12T00:00:00.000Z', materials: 1, materialTitles: [] },
  item: { id: 'i', title: 'paper' }, materials: [],
  messages,
});

describe('which of the live and the stored answer is drawn', () => {
  const live = { tutorMessageId: M, text: '읽은 쪽을 바탕으로', tools: [read(41, 42)], running: null, readSoFar: [{ key: 'A' as const, from: 41, to: 42, marks: false }], proposals: [] };
  it('the live one while it holds all the stored one has (the stored text is saved every 2 s, a prefix of it)', () => {
    expect(liveOver(null, live)).toBe(live);
    expect(liveOver(thread(), live)).toBe(live);
    expect(liveOver(thread(answer()), live)).toBe(live);
    expect(liveOver(thread(answer({ text: '읽은 쪽', tools: [read(41, 42)] })), live)).toBe(live);
    // main saves what it has not sent yet (the 33 ms batch): the stored text may be a little ahead of the live one.
    expect(liveOver(thread(answer({ text: '읽은 쪽을 바탕으로 답합', tools: [read(41, 42)] })), live)).toBe(live);
  });
  it('the live one of the tab\'s own question while the answer comes, even when the stored one is read ahead of the notices', () => {
    // main's notices and its answers to the window's reads travel apart: a read can bring a tool or text the notices have not yet.
    const own = { ...live, fromStart: true as const };
    expect(liveOver(thread(answer({ tools: [read(1), read(41, 42)] })), own)).toBe(own);
    expect(liveOver(thread(answer({ text: '앞서 받은 글 ', tools: [read(41, 42)] })), { ...own, text: '' })).toMatchObject({ fromStart: true });
    expect(liveOver(thread(answer({ status: 'complete', text: '읽은 쪽을 바탕으로' })), own)).toBeNull();
    // A notice keeps the mark.
    expect(applyTurnEvent(own, ev({ kind: 'text', append: ' 답' }))).toMatchObject({ fromStart: true, text: '읽은 쪽을 바탕으로 답' });
  });
  it('the stored one once the answer ended, or when the live one missed its beginning (a window reloaded mid-answer)', () => {
    expect(liveOver(thread(answer({ status: 'complete', text: '읽은 쪽을 바탕으로' })), live)).toBeNull();
    expect(liveOver(thread(answer({ text: '앞서 받은 글 ' })), { ...live, text: '그 뒤의 글' })).toBeNull();
    expect(liveOver(thread(answer({ tools: [read(1), read(41, 42)] })), live)).toBeNull();
    expect(liveOver(thread(answer()), null)).toBeNull();
  });
});

describe('the answer still coming in a session: what 중지, esc and 답 중지 stop', () => {
  it('is the live one, or a stored answer still streaming (a window that joined late), else none', () => {
    expect(comingAnswer(null, M)).toBe(M); // the session not read yet
    expect(comingAnswer(thread(), M)).toBe(M); // its rows not read yet
    expect(comingAnswer(thread(answer()), null)).toBe(M);
    expect(comingAnswer(thread(answer({ status: 'complete' })), null)).toBeNull();
    expect(comingAnswer(thread(answer({ status: 'stopped' })), M)).toBeNull(); // ended: the live one is stale
    expect(comingAnswer(null, null)).toBeNull();
  });
  it('needs only the live answer\'s id: whatever its text says against the stored one, the same answer comes', () => {
    const live = { tutorMessageId: M, text: '그 뒤의 글', tools: [read(41, 42)], running: null, readSoFar: [], proposals: [] };
    // Stored text that is not a prefix of the live one, or more tools stored: the stored one is drawn, and it is the same answer.
    for (const stored of [answer({ text: '앞서 받은 글 ' }), answer({ tools: [read(1), read(41, 42)] })]) {
      expect(liveOver(thread(stored), live)).toBeNull();
      expect(comingAnswer(thread(stored), live.tutorMessageId)).toBe(M);
    }
  });
});

describe('the session a new question made, for the tab on a new empty session', () => {
  it('is named only by a one-to-one created notice', () => {
    expect(createdSession({ reason: 'created', itemIds: ['i'], conversationIds: [C] })).toEqual({ itemId: 'i', conversationId: C });
    expect(createdSession({ reason: 'created', itemIds: ['i'], conversationIds: [C, M] })).toBeNull(); // seeded sessions, several at once
    expect(createdSession({ reason: 'created', itemIds: ['i', 'j'], conversationIds: [C, M] })).toBeNull();
    expect(createdSession({ reason: 'updated', itemIds: ['i'], conversationIds: [C] })).toBeNull();
  });
});

describe('the end of an answer', () => {
  it('puts what main judged of its cites into the thread already read, for the answer that ended only', () => {
    const cite = { cite: { key: 'A' as const, kind: 'page' as const, pageIndex: 4, para: null }, outside: false as const, detail: null };
    queryClient.setQueryData(keys.sessionThread(C), thread(answer({ id: 'older', status: 'complete' }), answer({ status: 'streaming' })));
    hearTurn(ev({ kind: 'done', status: 'complete', stopReason: 'end_turn', sources: [], unverified: [cite] }));
    const read = queryClient.getQueryData<SessionThread>(keys.sessionThread(C))!;
    expect(read.messages.find((m) => m.id === M)!.unverified).toEqual([cite]);
    expect(read.messages.find((m) => m.id === 'older')!.unverified).toBeNull();
  });
});

describe('two tabs that show one session (a session of several materials, spec 6.1)', () => {
  it('both hear the answer coming, and both drop a turn that failed before any answer', () => {
    const home = readerScopes.get('0d4f5b8e-1c2a-4e7f-9a3b-5c6d7e8f9a01');
    const other = readerScopes.get('0d4f5b8e-1c2a-4e7f-9a3b-5c6d7e8f9a02');
    const alone = readerScopes.get('0d4f5b8e-1c2a-4e7f-9a3b-5c6d7e8f9a03');
    home.tutor.getState().setConversation(C);
    other.tutor.getState().setConversation(C);
    queryClient.setQueryData(keys.sessionThread(C), thread());
    hearTurn(ev({ kind: 'text', append: '앞 ' }));
    expect(home.tutor.getState().live).toMatchObject({ tutorMessageId: M, text: '앞 ' });
    expect(other.tutor.getState().live).toMatchObject({ tutorMessageId: M, text: '앞 ' });
    // The positive control above: a tab on another session hears nothing of it.
    expect(alone.tutor.getState().live).toBeNull();
    hearTurn(ev({ kind: 'failed', phase: 'before', code: 'AGENT_EXITED' }));
    expect([home, other].map((t) => t.tutor.getState().live)).toEqual([null, null]);
    expect([home, other].map((t) => t.tutor.getState().droppedAnswers.map((d) => d.messageId))).toEqual([[M], [M]]);
  });
});
