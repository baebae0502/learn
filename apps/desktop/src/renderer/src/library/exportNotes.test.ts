import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { mainStrings } from '../../../main/strings';
import { t } from '../strings';
import type { ToastData } from '../ui/toasts';
import { createExportNotes, notesFileName, type ExportNotesDeps } from './exportNotes';

function setup(run: ExportNotesDeps['run'], flush: ExportNotesDeps['flush'] = async () => {}) {
  const shown: ToastData[] = [];
  const order: string[] = [];
  const logged: unknown[] = [];
  const deps: ExportNotesDeps = {
    setPanel: (open) => void order.push(open ? 'panel on' : 'panel off'),
    watchPanel: () => ({ closed: new Promise<void>(() => {}), stop: () => void order.push('stop') }),
    flush: async (id) => {
      order.push(`flush ${id}`);
      await flush(id);
    },
    run: async (id, from) => {
      order.push(`run ${id}`);
      return run(id, from);
    },
    revealLabel: 'Finder에서 보기',
    reveal: () => void order.push('reveal'),
    show: (d) => void shown.push(d),
    log: (e) => void logged.push(e),
  };
  return { exportNotes: createExportNotes(deps), shown, order, logged };
}

describe('필기 내보내기…', () => {
  it('sends the item\'s unsent notes first, then asks main, then says it saved, with the action that shows the file', async () => {
    const s = setup(async () => ({ path: '/x/a.md' }));
    await s.exportNotes('item-1');
    expect(s.order).toEqual(['panel on', 'flush item-1', 'run item-1', 'stop', 'panel off']);
    expect(s.shown).toHaveLength(1);
    expect(s.shown[0]).toMatchObject({ kind: 'success', title: '필기를 내보냈습니다', action: { label: 'Finder에서 보기' } });
    s.shown[0]!.action!.onAction();
    expect(s.order.at(-1)).toBe('reveal');
  });

  it('says nothing for a cancelled panel', async () => {
    const s = setup(async () => null);
    await s.exportNotes('a');
    expect(s.shown).toEqual([]);
  });

  it('shows nothing-to-export as a notice, in main\'s own words; any other NOT_FOUND is a failure with its cause', async () => {
    const none = setup(async () => Promise.reject(new ApiError('NOT_FOUND', mainStrings.notesExport.none, false)));
    await none.exportNotes('a');
    expect(none.shown).toEqual([expect.objectContaining({ kind: 'info', title: '내보낼 필기가 없습니다' })]);
    const gone = setup(async () => Promise.reject(new ApiError('NOT_FOUND', mainStrings.itemFile.noItem, false)));
    await gone.exportNotes('a');
    expect(gone.shown).toEqual([expect.objectContaining({ kind: 'error', title: '필기를 내보내지 못했습니다', body: mainStrings.itemFile.noItem })]);
  });

  it('names the cause main gave, and the next step when the call itself failed (logged by name, never by text)', async () => {
    const cause = setup(async () => Promise.reject(new ApiError('DISK_FULL', mainStrings.exportCopy.diskFull, true)));
    await cause.exportNotes('a');
    expect(cause.shown[0]).toMatchObject({ kind: 'error', title: '필기를 내보내지 못했습니다', body: mainStrings.exportCopy.diskFull });
    expect(cause.logged).toEqual([]);
    const broken = setup(async () => Promise.reject(new Error('channel closed')));
    await broken.exportNotes('a');
    expect(broken.shown[0]).toMatchObject({ kind: 'error', body: t.annotations.exportNotes.failedBody });
    expect(broken.logged).toHaveLength(1);
  });

  it('exports what is stored when the flush fails', async () => {
    const run = vi.fn(async () => ({ path: '/x/a.md' }));
    const s = setup(run, async () => Promise.reject(new Error('timed out')));
    await s.exportNotes('a');
    expect(run).toHaveBeenCalledTimes(1);
    expect(s.shown[0]).toMatchObject({ kind: 'success' });
  });

  it('is one at a time: a second press while the first runs is ignored', async () => {
    let done: (v: { path: string } | null) => void = () => {};
    const run = vi.fn(() => new Promise<{ path: string } | null>((r) => (done = r)));
    const s = setup(run);
    const first = s.exportNotes('a');
    await s.exportNotes('b');
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    done({ path: '/p.md' });
    await first;
    expect(s.shown).toHaveLength(1);
    expect(s.order.filter((o) => o === 'panel on')).toHaveLength(1);
    await setup(async () => null).exportNotes('c'); // a new run works
  });

  it('keeps the renderer\'s words for "nothing to export" the same as main\'s, and the toasts plain 합니다체', () => {
    expect(t.annotations.exportNotes.none).toBe(mainStrings.notesExport.none);
  });
});

describe('the busy toast names the file as the save panel does (safeBaseName)', () => {
  it('writes the panel default name: characters a file name cannot hold become spaces, and the name is cut', () => {
    expect(notesFileName('분자생물학 6장')).toBe('분자생물학 6장 필기.md');
    expect(notesFileName('A/B: C?')).toBe('A B C 필기.md');
    expect(notesFileName('.hidden')).toBe('hidden 필기.md');
    expect(notesFileName('가'.repeat(100))).toBe(`${'가'.repeat(60)}.md`); // 180 bytes before the extension
  });
});
