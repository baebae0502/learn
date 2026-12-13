import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageView, ProposalView, Result, SessionThread, TutorProposalInput } from '@learn/domain';

const calls = vi.hoisted(() => ({ proposal: [] as unknown[], answer: null as unknown }));
vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  api: () => ({
    tutor: {
      proposal: async (input: unknown) => {
        calls.proposal.push(input);
        return calls.answer;
      },
    },
  }),
}));
vi.mock('../ui/toasts', () => ({ showToast: vi.fn(() => 'k') }));

const { decide } = await import('./proposalActions');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');
const { showToast } = await import('../ui/toasts');

const C = '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f00';
const M = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
const pending: ProposalView = {
  ordinal: 0, kind: 'note', key: 'A', label: '1쪽 ¶1', place: { kind: 'page', pageIndex: 0, para: 0, paragraph: null }, anchorId: 'an', revisionId: 'rev',
  note: { text: '노트' }, check: null, state: 'pending', result: null,
};
const answer = (proposals: ProposalView[]): MessageView => ({
  id: M, seq: 2, role: 'tutor', kind: 'answer', text: 'a', status: 'complete', stopReason: 'end_turn', errorCode: null, agent: 'fake', createdAt: '2026-12-12T00:00:00.000Z',
  passages: [], sources: [], tools: [], sent: null, unverified: [], proposals,
});
const question: MessageView = { ...answer([]), id: 'q', seq: 1, role: 'user', kind: 'question' };
const thread = (): SessionThread => ({
  session: { id: C, itemId: 'i', title: 'q', renamed: false, agent: 'fake', mixedAgents: false, createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', materials: 1, materialTitles: [] },
  item: { id: 'i', title: 'paper' }, materials: [], messages: [question, answer([pending])],
});
const input: TutorProposalInput = { messageId: M, ordinal: 0, action: 'accept' };
const cached = () => queryClient.getQueryData<SessionThread>(keys.sessionThread(C));
const fail = (code: string, message: string): Result<ProposalView> => ({ ok: false, code: code as never, message, retryable: false });

beforeEach(() => {
  calls.proposal.length = 0;
  queryClient.clear();
  vi.mocked(showToast).mockClear();
  queryClient.setQueryData(keys.sessionThread(C), thread());
});

describe('a card\'s decision (tutor:proposal)', () => {
  it('done: the answer\'s proposal in the thread already read is main\'s view, the question untouched, and no toast', async () => {
    const accepted: ProposalView = { ...pending, state: 'accepted', result: { kind: 'annotation', id: 'n1', live: true } };
    calls.answer = { ok: true, data: accepted };
    const before = cached()!;
    expect(await decide(C, input)).toBe('ok');
    expect(calls.proposal).toEqual([input]);
    const after = cached()!;
    expect(after.messages[1]!.proposals).toEqual([accepted]);
    expect(after.messages[0]).toBe(before.messages[0]);
    expect(showToast).not.toHaveBeenCalled();
  });
  it('VERSION_CONFLICT (decided elsewhere): the thread is read again, and nothing is said', async () => {
    calls.answer = fail('VERSION_CONFLICT', '다른 곳에서 바뀐 제안입니다.');
    const before = cached();
    expect(await decide(C, input)).toBe('conflict');
    expect(queryClient.getQueryState(keys.sessionThread(C))?.isInvalidated).toBe(true);
    expect(cached()).toBe(before);
    expect(showToast).not.toHaveBeenCalled();
  });
  it('any other refusal: one error toast titled with main\'s words, the thread as it was until it is read again — the card then shows main\'s state (a trashed or removed material\'s save off with its reason)', async () => {
    for (const [code, message] of [['VALIDATION_FAILED', '이 자료가 휴지통에 있습니다.'], ['NOT_FOUND', '제안을 찾을 수 없습니다.']] as const) {
      queryClient.clear();
      queryClient.setQueryData(keys.sessionThread(C), thread());
      vi.mocked(showToast).mockClear();
      calls.answer = fail(code, message);
      const before = cached();
      expect(await decide(C, input)).toBe('failed');
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(vi.mocked(showToast).mock.calls[0]![0]).toMatchObject({ kind: 'error', title: message });
      expect(cached()).toBe(before);
      expect(queryClient.getQueryState(keys.sessionThread(C))?.isInvalidated, code).toBe(true);
    }
  });
  it('a call that threw (the bridge, not main\'s refusal): the toast, and the thread read again too', async () => {
    calls.answer = Promise.reject(new Error('연결이 끊겼습니다.'));
    expect(await decide(C, input)).toBe('failed');
    expect(vi.mocked(showToast).mock.calls[0]![0]).toMatchObject({ kind: 'error', title: '연결이 끊겼습니다.' });
    expect(queryClient.getQueryState(keys.sessionThread(C))?.isInvalidated).toBe(true);
  });
});
