import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cue } from '@learn/domain';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ tutor: { ask: () => new Promise(() => {}) }, sessions: { get: () => new Promise(() => {}) } }) }));

const { attachCues } = await import('./attachCues');
const { readerScopes } = await import('../viewers/readerScope');
const { basketKeyOf, basketStore } = await import('./basketStore');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');
const { patchTranscript } = await import('../viewers/video/videoStore');

const ITEM = '6a7b8c9d-1e2f-4a3b-8c4d-5e6f70819a2b';
const TRACK = '7b8c9d1e-2f3a-4b4c-9d5e-6f7081920a3b';
const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();
const video = () => scope.video.getState();
const cues: Cue[] = Array.from({ length: 100 }, (_, i) => ({ startMs: i * 10_000, endMs: i * 10_000 + 9_000, text: `문장 ${i}번 ` }));
const basket = () => basketStore.getState().baskets[basketKeyOf(tab().conversationId, ITEM)] ?? [];
const attached = () => basket().map((p) => (p.kind === 'cues' ? [p.fromCue, p.toCue] : p.kind));

beforeEach(() => {
  queryClient.setQueryData(keys.subtitleCues(ITEM, TRACK), cues);
  video().patch({ status: 'ready', trackId: TRACK, timeMs: 0, activeCueRange: null });
  patchTranscript(scope.video, { marked: null, cursor: -1 });
  basketStore.setState({ baskets: {} });
  tab().setWaiting(null);
  tab().setConversation(null);
});

describe('sentences attached (spec 3.4, 3.6)', () => {
  it('the marked run joins the basket with its clocks and its words for the label, clears the mark, shows the tutor and asks for the composer', () => {
    patchTranscript(scope.video, { marked: { from: 2, to: 4 }, cursor: 9 });
    const show = vi.fn();
    const focus = tab().composerFocus;
    attachCues(scope, show);
    expect(show).toHaveBeenCalledTimes(1);
    expect(basket()).toMatchObject([{ kind: 'cues', itemId: ITEM, trackId: TRACK, fromCue: 2, toCue: 4, startMs: 20_000, endMs: 49_000, quote: '문장 2번 문장 3번 문장 4번', question: null }]);
    expect(video().transcript.marked).toBeNull();
    expect(tab().composerFocus).toBe(focus + 1);
  });
  it('with no mark the cursor row goes, then the sentences on now as the run they span, then the last that has started', () => {
    patchTranscript(scope.video, { cursor: 7 });
    attachCues(scope, () => {});
    patchTranscript(scope.video, { cursor: -1 });
    video().patch({ activeCueRange: { from: 20, to: 21 } });
    attachCues(scope, () => {});
    video().patch({ activeCueRange: null, timeMs: 35_000 });
    attachCues(scope, () => {});
    expect(attached()).toEqual([[7, 7], [20, 21], [3, 3]]);
  });
  it('지금 문장 (only: now) takes the sentences on and not the cursor row left from an earlier visit; with none on, the last that has started', () => {
    patchTranscript(scope.video, { cursor: 7 });
    video().patch({ activeCueRange: { from: 20, to: 20 }, timeMs: 205_000 });
    attachCues(scope, () => {}, 'now');
    video().patch({ activeCueRange: null, timeMs: 35_000 });
    attachCues(scope, () => {}, 'now');
    expect(attached()).toEqual([[20, 20], [3, 3]]);
  });
  it('a mark of more than 60 rows cannot be made here: the run is cut at 60 (positive control: 60 goes whole)', () => {
    patchTranscript(scope.video, { marked: { from: 0, to: 59 } });
    attachCues(scope, () => {});
    expect(attached()).toEqual([[0, 59]]);
    patchTranscript(scope.video, { marked: { from: 60, to: 130 } });
    attachCues(scope, () => {});
    expect(attached()).toEqual([[0, 59], [60, 99]]);
    // The same run again does nothing (spec 3.2 L5), and one overlapping the last grows it in place.
    patchTranscript(scope.video, { marked: { from: 60, to: 99 } });
    attachCues(scope, () => {});
    expect(attached()).toEqual([[0, 59], [60, 99]]);
  });
  it('does nothing while this tab\'s question waits, and with no track read yet (the positive control is every case above)', () => {
    patchTranscript(scope.video, { marked: { from: 2, to: 4 } });
    tab().setWaiting({ text: '질문', busyWith: { conversationId: 'c', messageId: 'm' } });
    const show = vi.fn();
    attachCues(scope, show);
    expect(show).not.toHaveBeenCalled();
    expect(basket()).toEqual([]);
    expect(video().transcript.marked).toEqual({ from: 2, to: 4 });
    tab().setWaiting(null);
    video().patch({ trackId: null });
    attachCues(scope, show);
    expect(basket()).toEqual([]);
    expect(show, 'the panel does not open for a press that attaches nothing').not.toHaveBeenCalled();
    // A track whose cues are not read yet is the same.
    video().patch({ trackId: '8c9d1e2f-3a4b-4c5d-8e6f-708192a3b4c5' });
    attachCues(scope, show);
    expect(show).not.toHaveBeenCalled();
    video().patch({ trackId: TRACK });
    attachCues(scope, show);
    expect(show, 'the positive control: with the track read it opens and attaches').toHaveBeenCalledTimes(1);
    expect(basket()).toHaveLength(1);
  });
  it('a material out of the session shown takes no sentences, as it takes no text or screen', () => {
    const conversationId = '9c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5';
    tab().setConversation(conversationId);
    const thread = (state: string) => ({ session: {}, item: {}, messages: [], materials: [{ key: 'A', itemId: ITEM, state }] });
    patchTranscript(scope.video, { marked: { from: 1, to: 2 } });
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    attachCues(scope, () => {});
    expect(attached()).toEqual([[1, 2]]);
    patchTranscript(scope.video, { marked: { from: 5, to: 6 } });
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    const show = vi.fn();
    attachCues(scope, show);
    expect(show).not.toHaveBeenCalled();
    expect(attached()).toEqual([[1, 2]]);
    tab().setConversation(null);
  });
  it('the ninth passage is refused with the composer\'s line', () => {
    for (let n = 0; n < 8; n += 1) {
      patchTranscript(scope.video, { marked: { from: n * 10, to: n * 10 } });
      attachCues(scope, () => {});
    }
    expect(basket()).toHaveLength(8);
    expect(tab().refused).toBeNull();
    patchTranscript(scope.video, { marked: { from: 90, to: 90 } });
    attachCues(scope, () => {});
    expect(basket()).toHaveLength(8);
    expect(tab().refused).toMatchObject({ why: 'full' });
  });
});
