import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ translation: { cancel: async () => ({ ok: true, data: undefined }) } }) }));

const { createTutorTabStore, currentCiteOfJump, draftKey, forgetTutorTab, ringedChip, sentFrameUrl } = await import('./tutorStore');
const { useTutorRun } = await import('./tutorRun');
const { createReaderScope } = await import('../viewers/readerScope');

describe('the picture a sent question\'s bubble draws, by the passage\'s number', () => {
  const shot = (url: string) => ({ atMs: 1, decodedWidth: 1, decodedHeight: 1, image: { width: 1, height: 1, data: 'A' }, url, clock: '0:01' });
  const text = (n: number) => ({ id: `t${n}`, itemId: 'i', question: null, kind: 'text' as const, sel: { text: 't' } as never });
  const pic = (n: number, url: string) => ({ id: `f${n}`, itemId: 'i', question: null, kind: 'frame' as const, frame: shot(url) });
  const sentTurn = (passages: unknown[]) => ({
    kind: 'question' as const, tutorMessageId: 'tm', conversationId: 'c', from: null, text: '', userMessageId: 'um', afterSeq: 0, agent: 'fake' as const, passages: passages as never,
  });
  it('a question that carried only the picture has it at number 0; behind a selection it is number 1', () => {
    const alone = createTutorTabStore();
    alone.getState().setSent(sentTurn([pic(0, 'blob:sent')]));
    expect(sentFrameUrl(alone.getState(), 'um', 0)).toBe('blob:sent');
    expect(sentFrameUrl(alone.getState(), 'um', 1)).toBeNull();
    const behind = createTutorTabStore();
    behind.getState().setSent(sentTurn([text(0), pic(1, 'blob:sent')]));
    expect(sentFrameUrl(behind.getState(), 'um', 1)).toBe('blob:sent');
    expect(sentFrameUrl(behind.getState(), 'um', 0)).toBeNull();
    expect(sentFrameUrl(behind.getState(), 'um', 5)).toBeNull();
  });
  it('several passages: each picture is found by its own number, a text passage has none', () => {
    const tab = createTutorTabStore();
    tab.getState().setSent(sentTurn([text(0), pic(1, 'blob:one'), text(2), pic(3, 'blob:two')]));
    expect([0, 1, 2, 3, 4].map((n) => sentFrameUrl(tab.getState(), 'um', n))).toEqual([null, 'blob:one', null, 'blob:two', null]);
  });
  it('without a number it is the question\'s first picture, as before; another question has none', () => {
    const tab = createTutorTabStore();
    tab.getState().setSent(sentTurn([text(0), pic(1, 'blob:sent')]));
    expect(sentFrameUrl(tab.getState(), 'um')).toBe('blob:sent');
    expect(sentFrameUrl(tab.getState(), 'other', 1)).toBeNull();
    expect(sentFrameUrl(createTutorTabStore().getState(), 'um', 0)).toBeNull();
  });
  it('a closed tab lets go of the pictures of the turn it sent; a text-only turn has none to let go', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    forgetTutorTab('item-x', { sent: sentTurn([text(0)]) });
    expect(revoke).not.toHaveBeenCalled();
    forgetTutorTab('item-x', { sent: sentTurn([pic(0, 'blob:a'), text(1), pic(2, 'blob:b')]) });
    expect(revoke.mock.calls.map((c) => c[0])).toEqual(['blob:a', 'blob:b']);
    revoke.mockRestore();
  });
});

describe('the tutor store of one reader tab', () => {
  it('starts on a new empty session', () => {
    expect(createTutorTabStore().getState()).toMatchObject({ conversationId: null });
  });
  it('owes the conversation column the focus until it takes it, and never across another session', () => {
    const a = createTutorTabStore();
    a.getState().setConversation('3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11');
    a.getState().setLogFocus(true);
    expect(a.getState().logFocus).toBe(true);
    a.getState().setConversation(null);
    expect(a.getState().logFocus).toBe(false);
  });
  it('keeps the session this tab shows apart from every other tab\'s', () => {
    const a = createTutorTabStore();
    const b = createTutorTabStore();
    const id = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
    a.getState().setConversation(id);
    expect(a.getState().conversationId).toBe(id);
    expect(b.getState().conversationId).toBeNull();
    b.getState().setConversation(null);
    expect(a.getState().conversationId).toBe(id);
    a.getState().setConversation(null);
    expect(a.getState().conversationId).toBeNull();
  });
  it('holds nothing but the tab\'s own fields', () => {
    expect(Object.keys(createTutorTabStore().getState()).sort()).toEqual([
      'alert', 'choosing', 'composerFocus', 'conversationId', 'currentCite', 'drafts', 'droppedAnswers', 'failFrame', 'failRegion', 'focusComposer', 'frameFailed', 'live', 'logFocus', 'noteDropped', 'notice',
      'pendingMaterials', 'pickerOpen', 'refuse', 'refused', 'regionFailed', 'retryRefused', 'say', 'sent', 'setChoosing', 'setConversation', 'setCurrentCite', 'setDraft', 'setLive', 'setLogFocus', 'setNotice', 'setPendingMaterials', 'setPickerOpen', 'setRetryRefused', 'setSent',
      'setWaiting', 'waiting',
    ]);
  });
  it('remembers the newest few answers that failed before any answer, once each, with their code', () => {
    const a = createTutorTabStore();
    for (let i = 0; i < 10; i++) a.getState().noteDropped(`m${i}`, 'AGENT_EXITED');
    a.getState().noteDropped('m5', 'AGENT_TIMEOUT');
    expect(a.getState().droppedAnswers.map((d) => d.messageId)).toEqual(['m2', 'm3', 'm4', 'm6', 'm7', 'm8', 'm9', 'm5']);
    expect(a.getState().droppedAnswers.at(-1)).toEqual({ messageId: 'm5', code: 'AGENT_TIMEOUT' });
  });
  it('says why a passage was not attached, each refusal a new one (the composer shows it for 3 s)', () => {
    const a = createTutorTabStore();
    expect(a.getState().refused).toBeNull();
    a.getState().refuse('full');
    const first = a.getState().refused;
    expect(first).toMatchObject({ why: 'full' });
    a.getState().refuse('full');
    expect(a.getState().refused!.at).toBe(first!.at + 1);
    a.getState().refuse('images');
    expect(a.getState().refused).toMatchObject({ why: 'images' });
    expect(createTutorTabStore().getState().refused).toBeNull();
  });
  it('another session drops the live answer of the one before; the same one keeps it', () => {
    const a = createTutorTabStore();
    const live = { tutorMessageId: 'm', text: '답', tools: [], running: null, readSoFar: [], proposals: [] };
    a.getState().setConversation('3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11');
    a.getState().setLive(live);
    a.getState().setConversation('3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11');
    expect(a.getState().live).toBe(live);
    a.getState().setCurrentCite({ key: 'm:0', pageIndex: 41, revisionId: 'r1', shown: true });
    a.getState().setConversation(null);
    expect(a.getState().live).toBeNull();
    expect(a.getState().currentCite).toBeNull(); // the chip it named is not on screen any more
  });
  it('keeps the session a tab shows for a reload of the window (this window\'s storage), and forgets it when the tab closes', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    try {
      const id = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
      createTutorTabStore('item-a').getState().setConversation(id);
      expect(createTutorTabStore('item-a').getState().conversationId).toBe(id); // the window reloaded
      expect(createTutorTabStore('item-b').getState().conversationId).toBeNull();
      expect(createTutorTabStore().getState().conversationId).toBeNull(); // no tab: nothing kept
      forgetTutorTab('item-a');
      expect(createTutorTabStore('item-a').getState().conversationId).toBeNull();
      const b = createTutorTabStore('item-b');
      b.getState().setConversation(id);
      b.getState().setConversation(null);
      expect(createTutorTabStore('item-b').getState().conversationId).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps 에이전트 고르기… apart per tab', () => {
    const a = createTutorTabStore();
    const b = createTutorTabStore();
    expect(a.getState().choosing).toBe(false);
    a.getState().setChoosing(true);
    expect(a.getState().choosing).toBe(true);
    expect(b.getState().choosing).toBe(false);
  });
  it('is one of the reader scope\'s stores: a document\'s tab has its own', () => {
    const x = createReaderScope('x');
    const y = createReaderScope('y');
    x.tutor.getState().setConversation('3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11');
    expect(y.tutor.getState().conversationId).toBeNull();
    expect(x.tutor).not.toBe(y.tutor);
  });
});

describe('drafts and the question that waits for another session\'s answer', () => {
  const A = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
  const B = '9b1c2d3e-4f50-4a6b-8c7d-0e1f2a3b4c5d';
  it('keeps a draft per session of the tab, the new empty session under its item, while the tab is open', () => {
    expect(draftKey(A, 'item-a')).toBe(A);
    expect(draftKey(null, 'item-a')).toBe('new:item-a');
    const a = createTutorTabStore('item-a');
    a.getState().setDraft(draftKey(null, 'item-a'), '처음 질문');
    a.getState().setConversation(A);
    expect(a.getState().drafts[draftKey(A, 'item-a')]).toBeUndefined();
    a.getState().setDraft(A, '이어서 묻기');
    a.getState().setConversation(null);
    // Back on either session, its own draft is there.
    expect(a.getState().drafts).toEqual({ 'new:item-a': '처음 질문', [A]: '이어서 묻기' });
    // Another tab has its own.
    expect(createTutorTabStore('item-b').getState().drafts).toEqual({});
    // An emptied draft is no draft.
    a.getState().setDraft(A, '');
    expect(a.getState().drafts).toEqual({ 'new:item-a': '처음 질문' });
  });
  it('is memory only: a store made again for the same tab (a reload, a new run) starts without drafts', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    try {
      const a = createTutorTabStore('item-a');
      a.getState().setConversation(A);
      a.getState().setDraft(A, '쓰던 글');
      const again = createTutorTabStore('item-a');
      expect(again.getState().conversationId).toBe(A); // the session is kept for a reload (positive control) ...
      expect(again.getState().drafts).toEqual({}); // ... the draft is not
      expect([...kept.values()].join()).not.toContain('쓰던 글');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('holds the question that waits for another session\'s answer until it is sent or let go; another session lets it go', () => {
    const a = createTutorTabStore();
    expect(a.getState().waiting).toBeNull();
    const waiting = { text: '다음 질문', busyWith: { conversationId: A, messageId: B } };
    a.getState().setWaiting(waiting);
    expect(a.getState().waiting).toBe(waiting);
    a.getState().setConversation(null); // the same (new empty) session: it still waits
    expect(a.getState().waiting).toBe(waiting);
    a.getState().setWaiting(null);
    expect(a.getState().waiting).toBeNull();
    a.getState().setWaiting(waiting);
    a.getState().setConversation(B);
    expect(a.getState().waiting).toBeNull();
  });
});

describe('a failure before the answer, and a resend main refused (spec 8.8)', () => {
  const A = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
  const B = '9b1c2d3e-4f50-4a6b-8c7d-0e1f2a3b4c5d';
  it('stands as a notice of the panel, not a row: kept on its session, gone with another session', () => {
    const a = createTutorTabStore();
    expect(a.getState().notice).toBeNull();
    const notice = { code: 'AGENT_EXITED' as const, afterSeq: 4, agent: 'fake' as const };
    a.getState().setConversation(A);
    a.getState().setNotice(notice);
    a.getState().setConversation(A); // the same session: it stays
    expect(a.getState().notice).toBe(notice);
    a.getState().setConversation(B);
    expect(a.getState().notice).toBeNull();
    a.getState().setNotice(notice);
    a.getState().setConversation(null);
    expect(a.getState().notice).toBeNull();
    a.getState().setNotice(notice);
    a.getState().setNotice(null);
    expect(a.getState().notice).toBeNull();
  });
  it('a refused resend says its code over that answer until another session', () => {
    const a = createTutorTabStore();
    a.getState().setConversation(A);
    a.getState().setRetryRefused({ messageId: B, code: 'OFFLINE' });
    expect(a.getState().retryRefused).toEqual({ messageId: B, code: 'OFFLINE' });
    a.getState().setConversation(null);
    expect(a.getState().retryRefused).toBeNull();
  });
  it('keeps the turn it sent until its answer begins or ends; another session does not drop it (its text still goes back)', () => {
    const a = createTutorTabStore();
    const sent = { kind: 'question' as const, tutorMessageId: B, conversationId: A, from: null, text: '질문', passages: [], userMessageId: null, afterSeq: 0, agent: 'fake' as const };
    a.getState().setSent(sent);
    a.getState().setConversation(A);
    a.getState().setConversation(null);
    expect(a.getState().sent).toBe(sent);
    a.getState().setSent(null);
    expect(a.getState().sent).toBeNull();
  });
  it('says each failure once, a new alert each time (the same words again too), and nothing after another session', () => {
    const a = createTutorTabStore();
    expect(a.getState().alert).toBeNull();
    a.getState().say({ code: 'OFFLINE', phase: 'before', agent: 'fake' });
    const first = a.getState().alert!;
    a.getState().say({ code: 'OFFLINE', phase: 'before', agent: 'fake' });
    expect(a.getState().alert).toMatchObject({ code: 'OFFLINE', phase: 'before', agent: 'fake' });
    expect(a.getState().alert!.at).toBeGreaterThan(first.at);
    a.getState().setConversation(A);
    expect(a.getState().alert).toBeNull();
  });
  it('asks the composer for the focus by a count, so every give-back asks again', () => {
    const a = createTutorTabStore();
    const before = a.getState().composerFocus;
    a.getState().focusComposer();
    a.getState().focusComposer();
    expect(a.getState().composerFocus).toBe(before + 2);
  });
});

describe('the chip the reader was sent to', () => {
  it('is ringed while the tab shows the revision it sent the reader to, and not in another revision', () => {
    const current = { key: 'm:1', pageIndex: 41, revisionId: 'r1', shown: true };
    expect(ringedChip(current, 'r1')).toBe('m:1');
    expect(ringedChip(current, 'r2')).toBeNull();
    expect(ringedChip(current, null)).toBeNull(); // the tab's document not known yet
    expect(ringedChip({ ...current, revisionId: null }, 'r1')).toBeNull();
    expect(ringedChip(null, 'r1')).toBeNull();
  });
});

describe('나중에 is the run\'s (spec 8.2)', () => {
  it('is one value for every tab, off at the start, and holds nothing else', () => {
    expect(useTutorRun.getState().later).toBe(false);
    const x = createReaderScope('x');
    const y = createReaderScope('y');
    useTutorRun.getState().setLater(true);
    expect(useTutorRun.getState().later).toBe(true);
    expect(Object.keys(x.tutor.getState())).not.toContain('later');
    expect(Object.keys(y.tutor.getState())).not.toContain('later');
    useTutorRun.getState().setLater(false);
    expect(useTutorRun.getState().later).toBe(false);
  });
});

describe('the materials a new empty session waits with (spec 5.2)', () => {
  const ids = ['a1', 'b2', 'c3', 'd4', 'e5'];
  it('starts empty, keeps what is set, in order, and takes four at most, once each', () => {
    const tab = createTutorTabStore();
    expect(tab.getState().pendingMaterials).toEqual([]);
    tab.getState().setPendingMaterials(['b2', 'c3']);
    expect(tab.getState().pendingMaterials).toEqual(['b2', 'c3']);
    tab.getState().setPendingMaterials(ids);
    expect(tab.getState().pendingMaterials).toEqual(['a1', 'b2', 'c3', 'd4']);
    tab.getState().setPendingMaterials(['a1', 'a1', 'b2']);
    expect(tab.getState().pendingMaterials).toEqual(['a1', 'b2']);
  });
  it('the picker flag opens and closes, and another session shown closes it', () => {
    const tab = createTutorTabStore();
    expect(tab.getState().pickerOpen).toBe(false);
    tab.getState().setPickerOpen(true);
    expect(tab.getState().pickerOpen).toBe(true);
    tab.getState().setConversation('c-1');
    expect(tab.getState().pickerOpen).toBe(false);
  });
  it('goes with the new empty session: another session shown lets them go, a new one again keeps them', () => {
    const tab = createTutorTabStore();
    tab.getState().setPendingMaterials(['b2']);
    tab.getState().setConversation(null);
    expect(tab.getState().pendingMaterials, 'a new empty session shown again').toEqual(['b2']);
    tab.getState().setConversation('c-1');
    expect(tab.getState().pendingMaterials).toEqual([]);
  });
});

describe('the chip that sent the reader to another material\'s tab (spec 6.9 ③: the ring is that tab\'s)', () => {
  it('the jump carries the chip, and the tab that takes it rings it while it shows that revision; the tab that pressed it rings nothing', () => {
    const jump = { pageIndex: 1, ring: { key: 'm1:0', revisionId: 'rB' } };
    const target = createTutorTabStore('b');
    target.getState().setConversation('c1');
    target.getState().setCurrentCite(currentCiteOfJump(jump));
    expect(target.getState().currentCite).toEqual({ key: 'm1:0', pageIndex: 1, revisionId: 'rB', shown: false });
    expect(ringedChip(target.getState().currentCite, 'rB')).toBe('m1:0');
    // The same key in another revision is not the ring (the tab shows another document).
    expect(ringedChip(target.getState().currentCite, 'rX')).toBeNull();
    const source = createTutorTabStore('a');
    source.getState().setConversation('c1');
    expect(ringedChip(source.getState().currentCite, 'rA')).toBeNull();
    // A jump with no chip (a 본문 일치 row) rings none.
    expect(currentCiteOfJump({ pageIndex: 1 })).toBeNull();
  });
});
