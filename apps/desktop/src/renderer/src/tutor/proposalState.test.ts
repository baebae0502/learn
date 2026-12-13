import { describe, expect, it } from 'vitest';
import type { MessageView, ProposalView, SessionThread } from '@learn/domain';
import { actionsOff, cardLine, cardName, draftOf, editedOf, lineSaid, patchProposal, proposalCite, proposalSource } from './proposalState';

const NB = ' ';
const A1 = '0b5c8f7e-9d3a-4e21-b6f0-2c4d8a1e7f30';
const C1 = '5e2f1a9c-7b3d-4c80-9e6a-1f0d3b8c2a47';
const para = { from: 0, to: 120, head: '세포 밖의 신호 분자 하나가 수용' };

const view = (over: Partial<ProposalView> = {}): ProposalView => ({
  ordinal: 0, kind: 'note', key: 'A', label: `42쪽${NB}¶3`, place: { kind: 'page', pageIndex: 41, para: 2, paragraph: para }, anchorId: 'an1', revisionId: 'rev1',
  note: { text: '증폭 배율 = 각 단계 배율의 곱' }, check: null, state: 'pending', result: null, ...over,
});
const pageCheck = (over: Partial<ProposalView> = {}): ProposalView =>
  view({ ordinal: 1, kind: 'check', label: '42쪽', place: { kind: 'page', pageIndex: 41, para: null, paragraph: null }, note: null, check: { question: '배율은?', answer: '10,000배' }, ...over });
const timeNote = (over: Partial<ProposalView> = {}): ProposalView => view({ key: 'B', label: '18:20', place: { kind: 'time', atMs: 1_100_000, startMs: 1_099_400 }, ...over });
const timeCheck = (over: Partial<ProposalView> = {}): ProposalView => timeNote({ kind: 'check', note: null, check: { question: '그 장면은?', answer: '증폭' }, ...over });

describe('the card\'s name, its place as a cite and as a stored source', () => {
  it('names the group by its kind and its place, each compound one piece (U+00A0)', () => {
    expect(cardName(view())).toBe(`노트${NB}제안 · 42쪽${NB}¶3`);
    expect(cardName(pageCheck())).toBe(`확인${NB}문제 제안 · 42쪽`);
    expect(cardName(timeNote())).toBe(`노트${NB}제안 · 18:20`);
    expect(cardName(timeCheck())).toBe(`확인${NB}문제 제안 · 18:20`);
  });
  it('in a session of several materials the place carries its letter', () => {
    expect(cardName(timeNote(), { multi: true })).toBe(`노트${NB}제안 · B${NB}18:20`);
  });
  it('the place as a cite of its key: a page and its paragraph, or a time (another material keeps its key)', () => {
    expect(proposalCite(view())).toEqual({ key: 'A', kind: 'page', pageIndex: 41, para: 2 });
    expect(proposalCite(pageCheck())).toEqual({ key: 'A', kind: 'page', pageIndex: 41, para: null });
    expect(proposalCite(timeNote())).toEqual({ key: 'B', kind: 'time', atMs: 1_100_000 });
  });
  it('the place as a stored source: the paragraph\'s range from the place, the cue\'s start for a time', () => {
    expect(proposalSource(view())).toEqual({ key: 'A', para: 2, paragraph: para, pageIndex: 41, atMs: null, startMs: null, frame: false, label: `42쪽${NB}¶3`, anchorId: 'an1', revisionId: 'rev1', quote: null });
    expect(proposalSource(pageCheck())).toMatchObject({ para: null, paragraph: null, pageIndex: 41 });
    expect(proposalSource(timeNote())).toEqual({ key: 'B', para: null, paragraph: null, pageIndex: null, atMs: 1_100_000, startMs: 1_099_400, frame: false, label: '18:20', anchorId: 'an1', revisionId: 'rev1', quote: null });
  });
});

describe('the line that stands for a decided card', () => {
  it('a pending one is the card; a dismissed one its line', () => {
    expect(cardLine(view())).toEqual({ kind: 'card' });
    expect(cardLine(view({ state: 'dismissed' }))).toEqual({ kind: 'dismissed' });
  });
  it('accepted, with what it made still there: the words and the place, and the jump to the note, the time memo or the check question', () => {
    expect(cardLine(view({ state: 'accepted', result: { kind: 'annotation', id: A1, live: true } }))).toEqual({ kind: 'accepted', text: '노트로 저장했습니다 · ', label: `42쪽${NB}¶3`, jump: { kind: 'annotation', annotationId: A1 } });
    expect(cardLine(timeNote({ state: 'accepted', result: { kind: 'annotation', id: A1, live: true } }))).toEqual({ kind: 'accepted', text: `시간${NB}메모로 저장했습니다 · `, label: '18:20', jump: { kind: 'annotation', annotationId: A1 } });
    expect(cardLine(pageCheck({ state: 'accepted', result: { kind: 'card', id: C1, live: true } }))).toEqual({ kind: 'accepted', text: `확인${NB}문제로 저장했습니다 · `, label: '42쪽', jump: { kind: 'card', cardId: C1 } });
    expect(cardLine(timeCheck({ state: 'accepted', result: { kind: 'card', id: C1, live: true } }))).toMatchObject({ kind: 'accepted', text: `확인${NB}문제로 저장했습니다 · `, label: '18:20' });
  });
  it('accepted, and what it made deleted since (or its row swept): a note and a time memo alike say the note was deleted, a card the check question', () => {
    expect(cardLine(view({ state: 'accepted', result: { kind: 'annotation', id: A1, live: false } }))).toEqual({ kind: 'removed', text: '저장한 노트를 지웠습니다' });
    expect(cardLine(timeNote({ state: 'accepted', result: { kind: 'annotation', id: A1, live: false } }))).toEqual({ kind: 'removed', text: '저장한 노트를 지웠습니다' });
    expect(cardLine(view({ state: 'accepted', result: null }))).toEqual({ kind: 'removed', text: '저장한 노트를 지웠습니다' });
    expect(cardLine(pageCheck({ state: 'accepted', result: { kind: 'card', id: C1, live: false } }))).toEqual({ kind: 'removed', text: `저장한 확인${NB}문제를 지웠습니다` });
    expect(cardLine(timeCheck({ state: 'accepted', result: null }))).toEqual({ kind: 'removed', text: `저장한 확인${NB}문제를 지웠습니다` });
  });
});

describe('what a decided card\'s line says aloud (the tutor\'s polite region)', () => {
  it('a save: its words and the place its chip shows; a dismissal: 제안을 버렸습니다; a deletion since: its line; a card: nothing', () => {
    expect(lineSaid(cardLine(view({ state: 'accepted', result: { kind: 'annotation', id: A1, live: true } })))).toBe(`노트로 저장했습니다 · 42쪽${NB}¶3`);
    expect(lineSaid(cardLine(timeNote({ state: 'accepted', result: { kind: 'annotation', id: A1, live: true } })))).toBe(`시간${NB}메모로 저장했습니다 · 18:20`);
    expect(lineSaid(cardLine(pageCheck({ state: 'accepted', result: { kind: 'card', id: C1, live: true } })))).toBe(`확인${NB}문제로 저장했습니다 · 42쪽`);
    expect(lineSaid(cardLine(view({ state: 'dismissed' })))).toBe('제안을 버렸습니다');
    expect(lineSaid(cardLine(view({ state: 'accepted', result: null })))).toBe('저장한 노트를 지웠습니다');
    expect(lineSaid(cardLine(view()))).toBeNull();
  });
});

describe('a decided proposal in the thread already read', () => {
  const message = (id: string, proposals: ProposalView[]): MessageView => ({
    id, seq: 2, role: 'tutor', kind: 'answer', text: 'a', status: 'complete', stopReason: 'end_turn', errorCode: null, agent: 'fake', createdAt: '2026-12-12T00:00:00.000Z',
    passages: [], sources: [], tools: [], sent: null, unverified: [], proposals,
  });
  const thread = (...messages: MessageView[]): SessionThread => ({
    session: { id: 'c', itemId: 'i', title: 'q', renamed: false, agent: 'fake', mixedAgents: false, createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z', materials: 1, materialTitles: [] },
    item: { id: 'i', title: 'paper' }, materials: [], messages,
  });
  it('replaces that message\'s proposal of the same ordinal; every other message and proposal keeps its identity', () => {
    const other = message('m1', [view()]);
    const note = view();
    const check = pageCheck();
    const target = message('m2', [note, check]);
    const before = thread(other, target);
    const accepted = view({ state: 'accepted', result: { kind: 'annotation', id: A1, live: true } });
    const after = patchProposal(before, 'm2', accepted);
    expect(after).not.toBe(before);
    expect(after.messages[0]).toBe(other);
    expect(after.messages[1]).not.toBe(target);
    expect(after.messages[1]!.proposals).toEqual([accepted, check]);
    expect(after.messages[1]!.proposals[1]).toBe(check);
    expect(before.messages[1]!.proposals[0]).toBe(note);
  });
  it('a proposal the message did not list yet goes in its ordinal\'s place', () => {
    const after = patchProposal(thread(message('m2', [pageCheck()])), 'm2', view());
    expect(after.messages[0]!.proposals.map((p) => p.ordinal)).toEqual([0, 1]);
  });
});

describe('why the save is off (spec 13.5 쓸 수 없음)', () => {
  it('while the answer still comes, whatever the material', () => {
    expect(actionsOff(view(), { streaming: true, material: 'active' })).toBe('답을 받는 중입니다');
    expect(actionsOff(view(), { streaming: true, material: 'trashed' })).toBe('답을 받는 중입니다');
  });
  it('the material in the trash, taken out of the session, deleted for good — each in its words (U+00A0 in "이 자료", "이 세션")', () => {
    expect(actionsOff(view(), { streaming: false, material: 'trashed' })).toBe(`이${NB}자료가 휴지통에 있습니다`);
    expect(actionsOff(timeCheck(), { streaming: false, material: 'removed' })).toBe(`이${NB}자료는 이${NB}세션에서 뺐습니다`);
    expect(actionsOff(pageCheck(), { streaming: false, material: 'purged' })).toBe('삭제된 자료입니다');
  });
  it('an active material, or one the thread does not list yet: nothing stops the save', () => {
    expect(actionsOff(view(), { streaming: false, material: 'active' })).toBeNull();
    expect(actionsOff(view(), { streaming: false, material: undefined })).toBeNull();
  });
});

describe('the fields of 고치기 and what they save (spec 13.5, 13.6)', () => {
  it('start from the proposal\'s own words: a note\'s text, a check question\'s question and answer', () => {
    expect(draftOf(view())).toEqual({ text: '증폭 배율 = 각 단계 배율의 곱' });
    expect(draftOf(pageCheck())).toEqual({ question: '배율은?', answer: '10,000배' });
  });
  it('save what was written; a field left blank (spaces and line breaks only) saves nothing', () => {
    expect(editedOf({ text: '고친 노트\n둘째 줄' })).toEqual({ text: '고친 노트\n둘째 줄' });
    expect(editedOf({ question: '배율은 얼마입니까?', answer: '10,000배' })).toEqual({ question: '배율은 얼마입니까?', answer: '10,000배' });
    expect(editedOf({ text: '' })).toBeNull();
    expect(editedOf({ text: ' \n\t ' })).toBeNull();
    expect(editedOf({ question: '배율은?', answer: '  ' })).toBeNull();
    expect(editedOf({ question: '', answer: '10,000배' })).toBeNull();
  });
});
