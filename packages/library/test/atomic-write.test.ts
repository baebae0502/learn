import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeFileAtomic } from '../src/index';
import { cleanupTemp, tempDir } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
  cleanupTemp();
});

describe('writeFileAtomic', () => {
  it('writes the bytes under the chosen name and leaves no temporary file', async () => {
    const d = tempDir();
    const f = path.join(d, '필기.json');
    await writeFileAtomic(f, '{"a":1}');
    expect(fs.readFileSync(f, 'utf8')).toBe('{"a":1}');
    expect(fs.readdirSync(d)).toEqual(['필기.json']);
  });

  it('replaces a file already there in one step', async () => {
    const d = tempDir();
    const f = path.join(d, 'a.json');
    fs.writeFileSync(f, 'old');
    await writeFileAtomic(f, Buffer.from('new'));
    expect(fs.readFileSync(f, 'utf8')).toBe('new');
  });

  it('flushes the file before the rename and the folder after it', async () => {
    const d = tempDir();
    const f = path.join(d, 'a.json');
    const seen: string[] = [];
    const rename = fsp.rename.bind(fsp);
    vi.spyOn(fsp, 'rename').mockImplementation(async (a, b) => {
      seen.push('rename');
      return rename(a, b);
    });
    const fh = await fsp.open(d, 'r');
    await fh.close();
    const proto = Object.getPrototypeOf(fh) as { sync(): Promise<void> };
    const sync = proto.sync;
    vi.spyOn(proto, 'sync').mockImplementation(async function (this: unknown) {
      seen.push('sync');
      return sync.call(this);
    });
    await writeFileAtomic(f, 'x');
    expect(seen).toEqual(['sync', 'rename', 'sync']);
  });

  it('removes its temporary file and keeps the old one when the write fails', async () => {
    const d = tempDir();
    const f = path.join(d, 'a.json');
    fs.writeFileSync(f, 'old');
    vi.spyOn(fsp, 'rename').mockRejectedValue(Object.assign(new Error('x'), { code: 'EACCES' }));
    await expect(writeFileAtomic(f, 'new')).rejects.toMatchObject({ code: 'EACCES' });
    expect(fs.readFileSync(f, 'utf8')).toBe('old');
    expect(fs.readdirSync(d)).toEqual(['a.json']);
  });
});
