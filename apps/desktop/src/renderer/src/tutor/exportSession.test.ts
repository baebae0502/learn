import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { mainStrings } from '../../../main/strings';
import { t } from '../strings';
import type { ToastData } from '../ui/toasts';
import { createExportSession, sessionFileName, type ExportSessionDeps } from './exportSession';

function setup(run: ExportSessionDeps['run'], closed: Promise<void> = new Promise<void>(() => {})) {
  const shown: ToastData[] = [];
  const order: string[] = [];
  const logged: unknown[] = [];
  let countFrom: Promise<void> | null = null;
  const deps: ExportSessionDeps = {
    setPanel: (open) => void order.push(open ? 'panel on' : 'panel off'),
    watchPanel: () => ({ closed, stop: () => void order.push('stop') }),
    run: async (id, from) => {
      order.push(`run ${id}`);
      countFrom = from;
      return run(id, from);
    },
    revealLabel: 'Finder에서 보기',
    reveal: () => void order.push('reveal'),
    show: (d) => void shown.push(d),
    log: (e) => void logged.push(e),
  };
  return { exportSession: createExportSession(deps), shown, order, logged, countFrom: () => countFrom };
}

describe('세션 내보내기… (spec 13.11)', () => {
  it('holds the window while the panel is up, asks main, then says it exported, with the action that shows the file', async () => {
    const s = setup(async () => ({ path: '/x/세션.md' }));
    await s.exportSession('c-1');
    expect(s.order).toEqual(['panel on', 'run c-1', 'stop', 'panel off']);
    expect(s.shown).toEqual([expect.objectContaining({ kind: 'success', title: '세션을 내보냈습니다', testId: 'export-session-done', action: expect.objectContaining({ label: 'Finder에서 보기', testId: 'export-reveal' }) })]);
    s.shown[0]!.action!.onAction();
    expect(s.order.at(-1)).toBe('reveal');
  });

  it('lets the window go when the panel closes, before the write is done, and counts the busy time from then', async () => {
    let close: () => void = () => {};
    const closed = new Promise<void>((r) => (close = r));
    let finish: (v: { path: string } | null) => void = () => {};
    const s = setup(() => new Promise((r) => (finish = r)), closed);
    const running = s.exportSession('c-1');
    await vi.waitFor(() => expect(s.order).toContain('run c-1'));
    expect(s.countFrom()).toBe(closed);
    close();
    await vi.waitFor(() => expect(s.order).toContain('panel off'));
    expect(s.shown).toEqual([]);
    finish({ path: '/x/a.md' });
    await running;
    expect(s.shown).toHaveLength(1);
  });

  it('says nothing for a cancelled panel', async () => {
    const s = setup(async () => null);
    await s.exportSession('c-1');
    expect(s.shown).toEqual([]);
    expect(s.order).toEqual(['panel on', 'run c-1', 'stop', 'panel off']);
  });

  it('a failure is one error toast titled with main\'s own cause; a call that broke is logged by name and told generically', async () => {
    const gone = setup(async () => Promise.reject(new ApiError('NOT_FOUND', '세션을 찾을 수 없습니다.', false)));
    await gone.exportSession('c-1');
    expect(gone.shown).toEqual([expect.objectContaining({ kind: 'error', title: '세션을 찾을 수 없습니다.', testId: 'export-session-failed' })]);
    expect(gone.shown[0]!.body).toBeUndefined();
    expect(gone.logged).toEqual([]);
    const full = setup(async () => Promise.reject(new ApiError('DISK_FULL', mainStrings.exportCopy.diskFull, true)));
    await full.exportSession('c-1');
    expect(full.shown[0]).toMatchObject({ kind: 'error', title: mainStrings.exportCopy.diskFull });
    const broken = setup(async () => Promise.reject(new Error('channel closed')));
    await broken.exportSession('c-1');
    expect(broken.shown[0]).toMatchObject({ kind: 'error', title: t.toast.actionFailed });
    expect(broken.logged).toHaveLength(1);
    expect(broken.order.at(-1)).toBe('panel off');
  });

  it('is one at a time: a second press while the first runs is ignored', async () => {
    let done: (v: { path: string } | null) => void = () => {};
    const run = vi.fn(() => new Promise<{ path: string } | null>((r) => (done = r)));
    const s = setup(run);
    const first = s.exportSession('a');
    await s.exportSession('b');
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    done({ path: '/p.md' });
    await first;
    expect(s.order.filter((o) => o === 'panel on')).toHaveLength(1);
    await setup(async () => null).exportSession('c');
  });
});

describe('the busy toast names the file as the save panel does (safeBaseName)', () => {
  it('is the session\'s name and .md', () => {
    expect(sessionFileName('세포막 정리')).toBe('세포막 정리.md');
    expect(sessionFileName('A/B: C?')).toBe('A B C.md');
  });
});
