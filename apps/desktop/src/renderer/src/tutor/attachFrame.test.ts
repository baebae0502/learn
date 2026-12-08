import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapturedFrame } from '../viewers/video/captureFrame';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ tutor: { ask: () => new Promise(() => {}) }, sessions: { get: () => new Promise(() => {}) } }) }));

const { attachFrame } = await import('./attachFrame');
const { materialInSession } = await import('./watchSelections');
const { readerScopes } = await import('../viewers/readerScope');
const { sendQuestion } = await import('./useSend');
const { draftKey } = await import('./tutorStore');
const { basketKeyOf, basketStore } = await import('./basketStore');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');

const ITEM = '4e5f6071-8293-4a4b-9c5d-6e7f80919a2b';
const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();
/** The frames of the basket of the session the tab shows, by their addresses. */
const chips = () => (basketStore.getState().baskets[basketKeyOf(tab().conversationId, ITEM)] ?? []).map((p) => (p.kind === 'frame' ? p.frame.url : p.kind));
const shot = (url: string, atMs = 12_000): CapturedFrame => ({ atMs, decodedWidth: 1920, decodedHeight: 1080, image: { width: 1280, height: 720, data: 'AAAA' }, url, clock: '0:12' });
const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
let capture: ReturnType<typeof vi.fn<() => Promise<CapturedFrame>>>;

beforeEach(() => {
  capture = vi.fn<() => Promise<CapturedFrame>>();
  scope.video.getState().patch({ status: 'ready', durationMs: 60_000 });
  scope.video.getState().setHandle({ captureFrame: capture } as never);
  basketStore.setState({ baskets: {} });
  tab().setWaiting(null);
  tab().setConversation(null);
  revoke.mockClear();
});

describe('지금 화면 붙이기 (spec 9.1)', () => {
  it('shows the tutor, makes the capture the tab\'s chip and asks for the composer\'s focus', async () => {
    const show = vi.fn();
    capture.mockResolvedValue(shot('blob:a'));
    const focus = tab().composerFocus;
    await attachFrame(scope, show);
    expect(show).toHaveBeenCalledTimes(1);
    expect(chips()).toEqual(['blob:a']);
    expect(tab().composerFocus).toBe(focus + 1);
  });
  it('a second press adds another chip, never replacing the first: two screens, two numbers, both addresses kept', async () => {
    capture.mockResolvedValueOnce(shot('blob:a')).mockResolvedValueOnce(shot('blob:b', 20_000));
    await attachFrame(scope, () => {});
    await attachFrame(scope, () => {});
    expect(chips()).toEqual(['blob:a', 'blob:b']);
    expect(revoke).not.toHaveBeenCalled();
  });
  it('the fifth picture is not attached: its address is let go and the composer says why; the fourth is (the positive control)', async () => {
    for (let n = 1; n <= 4; n += 1) capture.mockResolvedValueOnce(shot(`blob:${n}`, n * 1000));
    for (let n = 1; n <= 4; n += 1) await attachFrame(scope, () => {});
    expect(chips()).toHaveLength(4);
    expect(tab().refused).toBeNull();
    capture.mockResolvedValueOnce(shot('blob:5', 5000));
    await attachFrame(scope, () => {});
    expect(chips()).toEqual(['blob:1', 'blob:2', 'blob:3', 'blob:4']);
    expect(revoke).toHaveBeenCalledWith('blob:5');
    expect(tab().refused).toMatchObject({ why: 'images' });
  });
  it('a failed capture leaves the chip as it was and counts one failure for the line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    capture.mockResolvedValueOnce(shot('blob:a')).mockRejectedValueOnce(new DOMException('tainted', 'SecurityError'));
    await attachFrame(scope, () => {});
    const failed = tab().frameFailed;
    await attachFrame(scope, () => {});
    expect(chips()).toEqual(['blob:a']);
    expect(tab().frameFailed).toBe(failed + 1);
    expect(warn).toHaveBeenCalledWith('[tutor] frame not attached: SecurityError');
    warn.mockRestore();
  });
  it('does nothing while this tab\'s question waits for another answer: the capture is not even taken', async () => {
    tab().setWaiting({ text: '질문', busyWith: { conversationId: 'c', messageId: 'm' } });
    const show = vi.fn();
    await attachFrame(scope, show);
    expect(capture).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
    expect(chips()).toEqual([]);
  });
  it('does nothing while the question is on its way, and a capture that comes back after it started is let go', async () => {
    queryClient.setQueryData(keys.tutorAgents, { agents: [], fake: { id: 'fake', name: 'fake', state: 'ready', cliVersion: null, adapterVersion: null, minimum: null, command: null, note: null } });
    scope.video.getState().patch({ status: 'ready', durationMs: 60_000, timeMs: 1_000 });
    let release!: (f: CapturedFrame) => void;
    capture.mockReturnValue(new Promise((r) => (release = r)));
    const going = attachFrame(scope, () => {});
    tab().setDraft(draftKey(null, ITEM), '질문');
    void sendQuestion(scope, '질문', 'fake');
    await new Promise((r) => setTimeout(r, 0));
    release(shot('blob:late'));
    await going;
    expect(chips()).toEqual([]);
    expect(revoke).toHaveBeenCalledWith('blob:late');
    capture.mockClear();
    await attachFrame(scope, () => {});
    expect(capture).not.toHaveBeenCalled();
  });
  it('a tab whose material is not an active one of the session it shows takes no screen: nothing is captured; an active one does (the positive control)', async () => {
    // Its own tab: the one above leaves a question on its way for good.
    const OWN = '5f6a7182-93a4-4b5c-8d6e-7f8091a2b3c4';
    const scope = readerScopes.get(OWN);
    const tab = () => scope.tutor.getState();
    const chips = () => (basketStore.getState().baskets[basketKeyOf(tab().conversationId, OWN)] ?? []).map((p) => (p.kind === 'frame' ? p.frame.url : p.kind));
    const capture = vi.fn<() => Promise<CapturedFrame>>();
    scope.video.getState().patch({ status: 'ready', durationMs: 60_000 });
    scope.video.getState().setHandle({ captureFrame: capture } as never);
    const conversationId = '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f00';
    tab().setConversation(conversationId);
    const thread = (state: string) => ({ session: {}, item: {}, messages: [], materials: [{ key: 'A', itemId: OWN, state }] });
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    expect(materialInSession(scope)).toBe(true);
    capture.mockResolvedValue(shot('blob:in'));
    await attachFrame(scope, () => {});
    expect(chips()).toEqual(['blob:in']);
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    capture.mockClear();
    const show = vi.fn();
    await attachFrame(scope, show);
    expect(capture, 'no picture is taken for a material that is out of the session').not.toHaveBeenCalled();
    expect(chips()).toEqual(['blob:in']);
    // A material taken out while the capture was on its way: the picture that comes back is let go.
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    let release!: (f: CapturedFrame) => void;
    capture.mockReturnValue(new Promise((r) => (release = r)));
    const going = attachFrame(scope, () => {});
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    release(shot('blob:late'));
    await going;
    expect(chips()).toEqual(['blob:in']);
    expect(revoke).toHaveBeenCalledWith('blob:late');
    tab().setConversation(null);
  });
});
