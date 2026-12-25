import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeNotesExport } from '../src/notes-export-write';
import { cleanupTemp, tempDir } from './helpers';
afterEach(cleanupTemp);

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const pic = (name: string, extra = 0) => ({ name, bytes: Buffer.concat([JPEG, Buffer.alloc(extra, 1)]) });
const listing = (dir: string): string[] => fs.readdirSync(dir).sort();

describe('writeNotesExport', () => {
  it('writes the pictures into a new folder beside the file, then the file that links it; nothing else stays', async () => {
    const dir = tempDir();
    const file = path.join(dir, '강의 필기.md');
    const r = await writeNotesExport({ file, folderName: '강의 필기 그림', pictures: [pic('00-05-000.jpg'), pic('18-20-000.jpg', 3)], markdown: (folder) => `![](<${folder}/00-05-000.jpg>)\n` });
    expect(r.folder).toBe('강의 필기 그림');
    expect(listing(dir)).toEqual(['강의 필기 그림', '강의 필기.md']);
    expect(fs.readFileSync(file, 'utf8')).toBe('![](<강의 필기 그림/00-05-000.jpg>)\n');
    expect(listing(path.join(dir, '강의 필기 그림'))).toEqual(['00-05-000.jpg', '18-20-000.jpg']);
    expect(fs.readFileSync(path.join(dir, '강의 필기 그림', '18-20-000.jpg')).equals(Buffer.concat([JPEG, Buffer.alloc(3, 1)]))).toBe(true);
  });

  it('takes " 2", " 3" for a folder name that is there already, a file with the name too, and never touches what was there', async () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'N 그림'));
    fs.writeFileSync(path.join(dir, 'N 그림', 'old.jpg'), 'old');
    fs.writeFileSync(path.join(dir, 'N 그림 2'), 'a file');
    const seen: string[] = [];
    const r = await writeNotesExport({ file: path.join(dir, 'N.md'), folderName: 'N 그림', pictures: [pic('00-01-000.jpg')], markdown: (f) => (seen.push(f ?? ''), 'x') });
    expect(r.folder).toBe('N 그림 3');
    expect(seen).toEqual(['N 그림 3']);
    expect(listing(path.join(dir, 'N 그림'))).toEqual(['old.jpg']);
    expect(fs.readFileSync(path.join(dir, 'N 그림 2'), 'utf8')).toBe('a file');
    expect(listing(path.join(dir, 'N 그림 3'))).toEqual(['00-01-000.jpg']);
  });

  it('makes no folder when there is no picture, and answers null for it', async () => {
    const dir = tempDir();
    const r = await writeNotesExport({ file: path.join(dir, 'a.md'), folderName: 'a 그림', pictures: [], markdown: () => '# a\n' });
    expect(r.folder).toBeNull();
    expect(listing(dir)).toEqual(['a.md']);
  });

  it('replaces a file that was there whole, and leaves no temporary file', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'a.md');
    fs.writeFileSync(file, 'old');
    await writeNotesExport({ file, folderName: 'g', pictures: [], markdown: () => 'new' });
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
    expect(listing(dir)).toEqual(['a.md']);
  });

  it('is atomic: a write that fails leaves the target as it was or absent, removes the folder it made, and no temporary file stays', async () => {
    const dir = tempDir();
    // A folder stands where the file should go: the rename fails after the pictures were written.
    const file = path.join(dir, 'a.md');
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'keep'), 'k');
    await expect(writeNotesExport({ file, folderName: 'a 그림', pictures: [pic('00-01-000.jpg')], markdown: () => 'x' })).rejects.toThrow();
    expect(listing(dir)).toEqual(['a.md']);
    expect(listing(file)).toEqual(['keep']);
    // The folder of the file is gone: the first write fails and nothing is made.
    await expect(writeNotesExport({ file: path.join(dir, 'gone', 'a.md'), folderName: 'g', pictures: [pic('00-01-000.jpg')], markdown: () => 'x' })).rejects.toThrow();
    expect(listing(dir)).toEqual(['a.md']);
    // The text itself fails to be made: the pictures are taken back.
    await expect(writeNotesExport({ file: path.join(dir, 'b.md'), folderName: 'b 그림', pictures: [pic('00-01-000.jpg')], markdown: () => { throw new Error('boom'); } })).rejects.toThrow('boom');
    expect(listing(dir)).toEqual(['a.md']);
  });

  it.each(['../x.jpg', 'a/b.jpg', 'a\\b.jpg', '..', '.', '', 'x.png', '00-01-000.jpg/', 'CON.jpg', '.hidden.jpg', '00-01-000.JPG'])('refuses a picture named %j before it writes anything', async (name) => {
    const dir = tempDir();
    await expect(writeNotesExport({ file: path.join(dir, 'a.md'), folderName: 'a 그림', pictures: [pic('00-01-000.jpg'), pic(name)], markdown: () => 'x' })).rejects.toThrow();
    expect(listing(dir)).toEqual([]);
  });

  it.each(['../x', 'a/b', '..', '.', '', 'a\\b'])('refuses a folder name of %j: one plain name only', async (folderName) => {
    const dir = tempDir();
    await expect(writeNotesExport({ file: path.join(dir, 'a.md'), folderName, pictures: [pic('00-01-000.jpg')], markdown: () => 'x' })).rejects.toThrow();
    expect(listing(dir)).toEqual([]);
  });

  it('refuses two pictures of one name rather than write the second over the first', async () => {
    const dir = tempDir();
    await expect(writeNotesExport({ file: path.join(dir, 'a.md'), folderName: 'g', pictures: [pic('00-01-000.jpg'), pic('00-01-000.jpg')], markdown: () => 'x' })).rejects.toThrow();
    expect(listing(dir)).toEqual([]);
  });

  it('reads each picture when it writes it (one in memory at a time), leaves out one that gives nothing, and says which were written', async () => {
    const dir = tempDir();
    let live = 0;
    let most = 0;
    const lazy = (name: string, bytes: Buffer | null) => ({ name, bytes: () => { live += 1; most = Math.max(most, live); const b = bytes; live -= 1; return b; } });
    const seen: string[][] = [];
    const r = await writeNotesExport({
      file: path.join(dir, 'a.md'), folderName: 'a 그림',
      pictures: [lazy('00-01-000.jpg', JPEG), lazy('00-02-000.jpg', null), lazy('00-03-000.jpg', JPEG)],
      markdown: (_f, written) => (seen.push([...written]), 'x'),
    });
    expect(r).toEqual({ folder: 'a 그림', written: ['00-01-000.jpg', '00-03-000.jpg'] });
    expect(seen).toEqual([['00-01-000.jpg', '00-03-000.jpg']]);
    expect(listing(path.join(dir, 'a 그림'))).toEqual(['00-01-000.jpg', '00-03-000.jpg']);
    expect(most).toBe(1);
  });

  it('makes no folder when no picture gives anything', async () => {
    const dir = tempDir();
    const r = await writeNotesExport({ file: path.join(dir, 'a.md'), folderName: 'a 그림', pictures: [{ name: '00-01-000.jpg', bytes: () => null }], markdown: (f) => `folder=${f}` });
    expect(r).toEqual({ folder: null, written: [] });
    expect(listing(dir)).toEqual(['a.md']);
    expect(fs.readFileSync(path.join(dir, 'a.md'), 'utf8')).toBe('folder=null');
  });
});
