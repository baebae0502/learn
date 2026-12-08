import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './atomic-write';

export interface NotesExportWrite {
  /** The Markdown file's path: the one the save panel answered. Its folder is the only one written to. */
  file: string;
  /** The picture folder's wanted name (one plain name); a name taken gets " 2", " 3"… */
  folderName: string;
  /** The frame pictures (JPEG bytes main already checked), by file name. */
  pictures: ReadonlyArray<{ name: string; bytes: Uint8Array }>;
  /** The file's text, made once the folder's final name is known (the links name it). */
  markdown(folder: string | null): string;
}

/** A picture file's name is what `imageFileName` makes (digits and dashes, `.jpg`), possibly with a `-2` after the time: nothing else is written. */
const PICTURE_NAME = /^[0-9]{2,}(?:-[0-9]{2,3})+(?:-[0-9]+)?\.jpg$/;
const MAX_FOLDER_TRIES = 1000;

const plainName = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[/\\\u0000]/.test(name);

/**
 * Writes an item's notes (spec 12.2): the pictures into a new folder beside the file, then the file, each through a temporary name
 * (`writeFileAtomic`), so the file is never there with a picture missing. A failure removes the folder this call made and rethrows
 * as it came. Returns the folder's name, or null when there was no picture (no folder is made then).
 */
export async function writeNotesExport(w: NotesExportWrite): Promise<{ folder: string | null }> {
  const names = new Set<string>();
  for (const p of w.pictures) {
    if (!PICTURE_NAME.test(p.name) || names.has(p.name)) throw new Error('A picture name that is not the export\'s own');
    names.add(p.name);
  }
  if (w.pictures.length > 0 && !plainName(w.folderName)) throw new Error('A folder name that is not one plain name');
  const parent = path.dirname(w.file);

  let made: string | null = null;
  let folder: string | null = null;
  try {
    if (w.pictures.length > 0) {
      // mkdir without `recursive` is the claim: it fails for a name taken by a folder or a file, so nothing there is ever entered.
      for (let n = 1; made === null; n += 1) {
        if (n > MAX_FOLDER_TRIES) throw new Error('No free folder name');
        const name = n === 1 ? w.folderName : `${w.folderName} ${n}`;
        try {
          await fs.mkdir(path.join(parent, name));
          made = path.join(parent, name);
          folder = name;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        }
      }
      for (const p of w.pictures) await writeFileAtomic(path.join(made, p.name), p.bytes);
    }
    await writeFileAtomic(w.file, w.markdown(folder));
  } catch (e) {
    if (made !== null) await fs.rm(made, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  return { folder };
}
