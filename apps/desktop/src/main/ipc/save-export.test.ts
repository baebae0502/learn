import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnError } from '@learn/domain';
import type { LibraryContext } from '../library-context';
import { mainStrings } from '../strings';
import { stubDeps } from './test-deps';

const panel = { answer: null as string | null, calls: [] as Array<{ parent: unknown; options: unknown }> };
const order: string[] = [];
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: (sender: { id: number }) => (sender.id === 0 ? null : 'ASKING') },
  dialog: {
    showSaveDialog: async (...args: unknown[]) => {
      order.push('panel');
      panel.calls.push(args.length > 1 ? { parent: args[0], options: args[1] } : { parent: null, options: args[0] });
      return panel.answer === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: panel.answer };
    },
  },
  app: { getPath: () => '/dl' },
  shell: {},
}));

const { saveExport, shownTime } = await import('./save-export');
const { lastExportFolder, exportError } = await import('./library');

let tmp: string;
let root: string;
const sheets: unknown[] = [];
const deps = stubDeps({
  getContext: () => ({ layout: { root } }) as unknown as LibraryContext,
  windows: { openSettings: () => {}, asSheet: (owner, show) => (sheets.push(owner), show()) },
});
const event = (id = 7) => ({ sender: { id } }) as never;
const OPTIONS = { title: '세션 내보내기', defaultPath: '/dl/a.md', properties: ['createDirectory', 'showOverwriteConfirmation'] as Array<'createDirectory' | 'showOverwriteConfirmation'> };

function spec(over: Partial<Parameters<typeof saveExport<string>>[2]> = {}) {
  return {
    options: OPTIONS,
    reread: () => (order.push('reread'), '내용'),
    write: async (file: string, value: string) => {
      order.push('write');
      fs.writeFileSync(file, value);
    },
    failure: exportError,
    remember: false,
    ...over,
  };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-save-export-'));
  root = path.join(tmp, 'library');
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'out'));
  panel.answer = null;
  panel.calls.length = 0;
  order.length = 0;
  sheets.length = 0;
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('saveExport: the one save panel of the exports (D-6)', () => {
  it('a cancelled panel answers null: nothing is read again or written', async () => {
    expect(await saveExport(event(), deps, spec())).toBeNull();
    expect(order).toEqual(['panel']);
  });

  it('the panel is a sheet on the asking window with the options given; the value is read again after it and that value is written', async () => {
    const file = path.join(tmp, 'out', 'a.md');
    panel.answer = file;
    let reads = 0;
    expect(await saveExport(event(), deps, spec({ reread: () => (order.push('reread'), `읽음 ${(reads += 1)}`) }))).toEqual({ path: file });
    expect(sheets).toEqual(['ASKING']);
    expect(panel.calls).toEqual([{ parent: 'ASKING', options: OPTIONS }]);
    expect(order).toEqual(['panel', 'reread', 'write']);
    expect(fs.readFileSync(file, 'utf8')).toBe('읽음 1');
  });

  it('a window gone is a panel of its own', async () => {
    panel.answer = path.join(tmp, 'out', 'b.md');
    await saveExport(event(0), deps, spec());
    expect(sheets).toEqual([]);
    expect(panel.calls).toEqual([{ parent: null, options: OPTIONS }]);
  });

  it('a read again that throws is that error: nothing is written', async () => {
    panel.answer = path.join(tmp, 'out', 'c.md');
    const gone = new LearnError('NOT_FOUND', '없음');
    await expect(saveExport(event(), deps, spec({ reread: () => { throw gone; } }))).rejects.toBe(gone);
    expect(fs.existsSync(panel.answer)).toBe(false);
  });

  it('a path inside the library is refused in the copy\'s words, through failure(), and nothing is read or written', async () => {
    panel.answer = path.join(root, 'assets', 'd.md');
    const failure = vi.fn(exportError);
    await expect(saveExport(event(), deps, spec({ failure }))).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: mainStrings.exportCopy.inLibrary });
    expect(failure).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['panel']);
    expect(fs.existsSync(panel.answer)).toBe(false);
  });

  it('the library check comes before the read again: a path inside the library is refused even when what is exported is gone, which is never read', async () => {
    panel.answer = path.join(root, 'd.md');
    const reread = vi.fn(() => {
      throw new LearnError('NOT_FOUND', '없음');
    });
    await expect(saveExport(event(), deps, spec({ reread }))).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: mainStrings.exportCopy.inLibrary });
    expect(reread).not.toHaveBeenCalled();
  });

  it('a relative path is a bad request', async () => {
    panel.answer = 'relative.md';
    await expect(saveExport(event(), deps, spec())).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: mainStrings.badRequest });
    expect(order).toEqual(['panel']);
  });

  it('a write that fails is told as failure() names it', async () => {
    panel.answer = path.join(tmp, 'out', 'e.md');
    const told = new LearnError('INTERNAL', '필기를 쓰지 못했습니다.');
    const failure = vi.fn(() => told);
    const broken = Object.assign(new Error('disk'), { code: 'EIO' });
    await expect(saveExport(event(), deps, spec({ failure, write: async () => { throw broken; } }))).rejects.toBe(told);
    expect(failure).toHaveBeenCalledWith(broken);
  });

  it('remembers the folder for the next panel only when asked, and only after the write', async () => {
    const before = lastExportFolder();
    panel.answer = path.join(tmp, 'out', 'f.md');
    await saveExport(event(), deps, spec({ remember: false }));
    expect(lastExportFolder()).toBe(before);
    panel.answer = path.join(tmp, 'out', 'g.md');
    await expect(saveExport(event(), deps, spec({ remember: true, write: async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } }))).rejects.toMatchObject({ code: 'DISK_FULL' });
    expect(lastExportFolder()).toBe(before);
    await saveExport(event(), deps, spec({ remember: true }));
    expect(lastExportFolder()).toBe(path.join(tmp, 'out'));
  });
});

describe('shownTime', () => {
  it('is the local time as the file reads it', () => {
    expect(shownTime(new Date(2026, 11, 2, 15, 12))).toBe('2026. 12. 2. 오후 3:12');
  });
});
