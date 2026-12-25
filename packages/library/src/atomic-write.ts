import fs from 'node:fs/promises';
import path from 'node:path';
import { fsyncDir, fsyncFile } from './fsync';
import { exportTempName } from './openable';

/**
 * Writes `data` to `file` so that a reader sees the old file or the whole new one, never a part: a hidden temporary name in
 * the same folder (one volume, so the rename is atomic), flushed, renamed over `file`, and the folder flushed. A failure
 * removes the temporary file and is rethrown as it came (the caller names it for the user).
 */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = path.join(path.dirname(file), exportTempName(path.basename(file)));
  try {
    await fs.writeFile(tmp, data, { flag: 'wx' });
    await fsyncFile(tmp);
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  await fsyncDir(path.dirname(file));
}
