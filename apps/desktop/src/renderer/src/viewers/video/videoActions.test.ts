import { afterEach, describe, expect, it, vi } from 'vitest';

const saved: Array<[string, unknown]> = [];
vi.mock('../../data/saveSetting', async (original) => ({ ...(await original<typeof import('../../data/saveSetting')>()), saveSetting: (k: string, v: unknown) => void saved.push([k, v]) }));
const unfold = vi.fn();
vi.mock('../pdf/readerActions', () => ({ unfoldSidebar: () => unfold() }));

const { createReaderScope, setActiveReaderScope } = await import('../readerScope');
const { videoActions } = await import('./videoActions');
const { useVideo } = await import('./videoStore');

afterEach(() => {
  setActiveReaderScope(null);
  saved.length = 0;
  unfold.mockClear();
});

describe('⇧⌘M and the 시간 메모 button (spec 9.3)', () => {
  const shown = (timeMs: number) => {
    const scope: ReturnType<typeof createReaderScope> = createReaderScope('v');
    scope.video.getState().patch({ revisionId: 'rev', timeMs, handle: { togglePlay: vi.fn(), nowMs: () => scope.video.getState().timeMs } as never });
    setActiveReaderScope(scope);
    return scope;
  };
  it('opens the sidebar on the memos with a draft at the playhead, and never touches the playing', () => {
    const scope = shown(18_234);
    const toggle = scope.video.getState().handle!.togglePlay as ReturnType<typeof vi.fn>;
    videoActions.video('addMemo');
    expect(unfold).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([['video.nav', 'memos']]);
    expect(useVideo.getState().memos.draft).toMatchObject({ atMs: 18_234, color: 1 });
    expect(useVideo.getState().memos.draft?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(toggle).not.toHaveBeenCalled();
  });
  it('makes no draft before the item\'s revision is known (a field would take words that are never saved)', () => {
    const scope = shown(1_000);
    scope.video.getState().patch({ revisionId: null });
    videoActions.video('addMemo');
    expect(scope.video.getState().memos.draft).toBeNull();
    expect(saved).toEqual([]);
  });
  it('a second press takes a new draft at the new time', () => {
    const scope = shown(1_000);
    videoActions.video('addMemo');
    const first = scope.video.getState().memos.draft!.id;
    scope.video.getState().patch({ timeMs: 9_000 });
    videoActions.video('addMemo');
    expect(scope.video.getState().memos.draft).toMatchObject({ atMs: 9_000 });
    expect(scope.video.getState().memos.draft!.id).not.toBe(first);
  });
});
