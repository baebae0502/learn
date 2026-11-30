import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapturedFrame } from '../viewers/video/captureFrame';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ tutor: { ask: () => new Promise(() => {}) }, sessions: { get: () => new Promise(() => {}) } }) }));

const { attachFrame } = await import('./attachFrame');
const { readerScopes } = await import('../viewers/readerScope');
const { sendQuestion } = await import('./useSend');
const { draftKey } = await import('./tutorStore');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');

const ITEM = '4e5f6071-8293-4a4b-9c5d-6e7f80919a2b';
const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();
const shot = (url: string, atMs = 12_000): CapturedFrame => ({ atMs, decodedWidth: 1920, decodedHeight: 1080, image: { width: 1280, height: 720, data: 'AAAA' }, url, clock: '0:12' });
const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
let capture: ReturnType<typeof vi.fn<() => Promise<CapturedFrame>>>;

beforeEach(() => {
  capture = vi.fn<() => Promise<CapturedFrame>>();
  scope.video.getState().patch({ status: 'ready', durationMs: 60_000 });
  scope.video.getState().setHandle({ captureFrame: capture } as never);
  tab().setFrame(null);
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
    expect(tab().frame).toMatchObject({ url: 'blob:a', clock: '0:12' });
    expect(tab().composerFocus).toBe(focus + 1);
  });
  it('a second press replaces the chip and lets go of the first address', async () => {
    capture.mockResolvedValueOnce(shot('blob:a')).mockResolvedValueOnce(shot('blob:b', 20_000));
    await attachFrame(scope, () => {});
    await attachFrame(scope, () => {});
    expect(tab().frame?.url).toBe('blob:b');
    expect(revoke).toHaveBeenCalledWith('blob:a');
  });
  it('a failed capture leaves the chip as it was and counts one failure for the line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    capture.mockResolvedValueOnce(shot('blob:a')).mockRejectedValueOnce(new DOMException('tainted', 'SecurityError'));
    await attachFrame(scope, () => {});
    const failed = tab().frameFailed;
    await attachFrame(scope, () => {});
    expect(tab().frame?.url).toBe('blob:a');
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
    expect(tab().frame).toBeNull();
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
    expect(tab().frame).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:late');
    capture.mockClear();
    await attachFrame(scope, () => {});
    expect(capture).not.toHaveBeenCalled();
  });
});
