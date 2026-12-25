import { afterEach, describe, expect, it, vi } from 'vitest';

const saved: Array<[string, unknown]> = [];
vi.mock('../../data/saveSetting', async (original) => ({ ...(await original<typeof import('../../data/saveSetting')>()), saveSetting: (k: string, v: unknown) => void saved.push([k, v]) }));
const unfold = vi.fn();
vi.mock('../pdf/readerActions', () => ({ unfoldSidebar: () => unfold() }));

const made = vi.fn(async (_: unknown) => 'card-1');
vi.mock('./frameCard', () => ({ makeFrameCard: (d: unknown) => made(d) }));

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

describe('정지 화면으로 메모 (spec 10.2)', () => {
  it('hands the shown reader\'s own stores to the card\'s logic, and with the colour in force and the pane\'s two calls', () => {
    const scope = createReaderScope('v');
    scope.video.getState().patch({ revisionId: 'rev', handle: { pause: vi.fn() } as never });
    setActiveReaderScope(scope);
    videoActions.video('frameMemo');
    expect(made).toHaveBeenCalledTimes(1);
    const deps = made.mock.calls[0]![0] as { scope: unknown; color(): number; unfold(): void; showNav(): void };
    expect(deps.scope).toBe(scope);
    expect(deps.color()).toBe(1);
    deps.unfold();
    deps.showNav();
    expect(unfold).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([['video.nav', 'memos']]);
  });
  it('does nothing without a player', () => {
    setActiveReaderScope(createReaderScope('v'));
    made.mockClear();
    videoActions.video('frameMemo');
    expect(made).not.toHaveBeenCalled();
  });
});
