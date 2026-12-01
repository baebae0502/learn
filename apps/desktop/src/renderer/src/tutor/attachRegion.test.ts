import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapturedRegion } from '../viewers/pdf/captureRegion';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ tutor: { ask: () => new Promise(() => {}) }, sessions: { get: () => new Promise(() => {}) } }) }));

const { attachRegion, toggleRegionMode } = await import('./attachRegion');
const { readerScopes } = await import('../viewers/readerScope');
const { basketKeyOf, basketStore } = await import('./basketStore');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');

const ITEM = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f708192a3';
const REV = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();
const urls = () => (basketStore.getState().baskets[basketKeyOf(tab().conversationId, ITEM)] ?? []).map((p) => (p.kind === 'region' ? p.region.url : p.kind));
const shot = (url: string, page = 0): CapturedRegion => ({
  anchor: { kind: 'pdf', revisionId: REV, precision: 'region', pageIndex: page, quads: [[10, 90, 60, 90, 10, 40, 60, 40]], coordinateSpace: 'pdf-user-space' },
  text: 'Figure 1.', image: { width: 200, height: 100, data: 'AAAA' }, url, pageIndex: page,
});
const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
const rect = { pageIndex: 0, x0: 10, y0: 40, x1: 60, y1: 90 };
let capture: ReturnType<typeof vi.fn<() => Promise<CapturedRegion>>>;
const run = () => attachRegion(scope, { doc: {} as never, revisionId: REV, rect, rotation: 0, annotationMode: 2, capture });

beforeEach(() => {
  capture = vi.fn<() => Promise<CapturedRegion>>();
  basketStore.setState({ baskets: {} });
  tab().setWaiting(null);
  tab().setConversation(null);
  revoke.mockClear();
});

describe('영역 붙이기 (spec 4)', () => {
  it('makes the capture the tab\'s next chip, after the others, and asks for the composer\'s focus', async () => {
    capture.mockResolvedValueOnce(shot('blob:a')).mockResolvedValueOnce(shot('blob:b', 1));
    const focus = tab().composerFocus;
    await run();
    await run();
    expect(urls()).toEqual(['blob:a', 'blob:b']);
    expect(tab().composerFocus).toBe(focus + 2);
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ revisionId: REV, rect, rotation: 0, annotationMode: 2 }));
  });
  it('a fifth picture is refused with its reason and let go; the four before it stay', async () => {
    for (let n = 0; n < 4; n += 1) {
      capture.mockResolvedValueOnce(shot(`blob:${n}`, n));
      await run();
    }
    expect(tab().refused).toBeNull();
    capture.mockResolvedValueOnce(shot('blob:5', 5));
    await run();
    expect(urls()).toEqual(['blob:0', 'blob:1', 'blob:2', 'blob:3']);
    expect(revoke).toHaveBeenCalledWith('blob:5');
    expect(tab().refused).toMatchObject({ why: 'images' });
  });
  it('a failed drawing leaves the basket as it was and counts one failure for the line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    capture.mockResolvedValueOnce(shot('blob:a')).mockRejectedValueOnce(new Error('draw'));
    await run();
    const failed = tab().regionFailed;
    await run();
    expect(urls()).toEqual(['blob:a']);
    expect(tab().regionFailed).toBe(failed + 1);
    warn.mockRestore();
  });
  it('does nothing while this tab\'s question waits for another answer: nothing is drawn', async () => {
    tab().setWaiting({ text: '질문', busyWith: { conversationId: 'c', messageId: 'm' } });
    await run();
    expect(capture).not.toHaveBeenCalled();
    expect(urls()).toEqual([]);
  });
  it('a material out of the session shown takes no region, and a drawing that returns after it left is let go; an active one takes it (the positive control)', async () => {
    const conversationId = '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f01';
    tab().setConversation(conversationId);
    const thread = (state: string) => ({ session: {}, item: {}, messages: [], materials: [{ key: 'A', itemId: ITEM, state }] });
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    capture.mockResolvedValueOnce(shot('blob:in'));
    await run();
    expect(urls()).toEqual(['blob:in']);
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    capture.mockClear();
    await run();
    expect(capture, 'no picture is drawn for a material that is out of the session').not.toHaveBeenCalled();
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    let release!: (r: CapturedRegion) => void;
    capture.mockReturnValue(new Promise((r) => (release = r)));
    const going = run();
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    release(shot('blob:late'));
    await going;
    expect(urls()).toEqual(['blob:in']);
    expect(revoke).toHaveBeenCalledWith('blob:late');
    tab().setConversation(null);
  });
});

describe('⌥⌘A (spec 4.1)', () => {
  const mode = () => scope.reader.getState().regionMode;
  beforeEach(() => scope.reader.getState().setRegionMode(false));
  it('shows the tutor and turns the mode on, and turns it off again', () => {
    const show = vi.fn();
    toggleRegionMode(scope, show);
    expect(mode()).toBe(true);
    expect(show).toHaveBeenCalledTimes(1);
    toggleRegionMode(scope, show);
    expect(mode()).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
  });
  it('does nothing while this tab\'s question waits for another answer', () => {
    tab().setWaiting({ text: '질문', busyWith: { conversationId: 'c', messageId: 'm' } });
    const show = vi.fn();
    toggleRegionMode(scope, show);
    expect(mode()).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });
  it('with four pictures in the basket it says so in the one line and the mode stays off; with three it turns on (the positive control)', async () => {
    for (let n = 0; n < 3; n += 1) {
      capture.mockResolvedValueOnce(shot(`blob:${n}`, n));
      await run();
    }
    const refusedBefore = tab().refused;
    toggleRegionMode(scope, () => {});
    expect(mode()).toBe(true);
    expect(tab().refused).toBe(refusedBefore);
    scope.reader.getState().setRegionMode(false);
    capture.mockResolvedValueOnce(shot('blob:3', 3));
    await run();
    toggleRegionMode(scope, () => {});
    expect(mode()).toBe(false);
    expect(tab().refused).toMatchObject({ why: 'images' });
    expect(tab().refused).not.toBe(refusedBefore);
  });
});
