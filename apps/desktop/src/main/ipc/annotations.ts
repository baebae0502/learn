import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { app, BrowserWindow, dialog, type SaveDialogOptions } from 'electron';
import type { AnnotationsRepository, CheckedFrameImage } from '@learn/db';
import { Channels, LearnError, annotationsApplyInput, annotationsExportMarkdownInput, annotationsExportUnsavedInput, annotationsImageInput, annotationsListInput, nowIso, toLearnError, type AnnotationsApplied } from '@learn/domain';
import { cardImageNames, exportDestinationRefusal, imageFileName, notesMarkdown, safeBaseName, writeFileAtomic, writeNotesExport } from '@learn/library';
import { sendEvent } from '../events';
import { timeLast } from '../perf';
import { mainStrings } from '../strings';
import { checkImage, checkImageBytes } from '../tutor/image';
import { exportError, lastExportFolder, rememberExport } from './library';
import type { Handle, IpcDeps } from './register';

/** The unsaved export is refused above this many characters of JSON (spec 16: 16 MiB). */
const EXPORT_MAX_CHARS = 16 * 1024 * 1024;

/** E2E only (test-hooks.ts failAnnotationSaves): the next `n` applies fail as SQLite fails, with this code of the three the user can meet. */
interface AnnotationFailures { n: number; code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL' }
const SQLITE_CODE = { DISK_FULL: 'SQLITE_FULL', PERMISSION_DENIED: 'SQLITE_READONLY', INTERNAL: 'SQLITE_IOERR' } as const;
function injectedFailure(): void {
  const fails = (globalThis as { __learnAnnotationFails?: AnnotationFailures }).__learnAnnotationFails;
  if (!fails || fails.n <= 0) return;
  fails.n -= 1;
  // What better-sqlite3 throws: toLearnError reads `.code` (SQLITE_FULL → DISK_FULL, SQLITE_READONLY → PERMISSION_DENIED, the rest INTERNAL).
  throw Object.assign(new Error('injected annotation save failure'), { code: SQLITE_CODE[fails.code] });
}

/** E2E only (test-hooks.ts installs the table): how many saves committed and how many failed, so a test can wait for a save main has seen. */
function countSave(kind: 'ok' | 'failed'): void {
  const saves = (globalThis as { __learnAnnotationSaves?: { ok: number; failed: number } }).__learnAnnotationSaves;
  if (saves) saves[kind] += 1;
}

/** `2026-12-02 0912`: the local time in the default name of an export. */
function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;
}

/** `exportError`, with the notes' own words where it has only the copy's generic line (a cause the person can act on keeps its text). */
function notesExportError(e: unknown): unknown {
  const mapped = exportError(e);
  if (mapped instanceof LearnError && mapped.code === 'INTERNAL' && mapped.message === mainStrings.exportCopy.failed) return new LearnError('INTERNAL', mainStrings.notesExport.failed, { cause: e, retryable: true });
  return mapped;
}

/** The local time as it is read in the file ("2026. 12. 2. 오후 3:12"). */
function shownTime(d: Date): string {
  return d.toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
}

/**
 * The reader's notes (spec 16): the main window only. The log line holds counts, a code and a time — never a note's text or a picture.
 */
export function registerAnnotationsIpc(handle: Handle, deps: IpcDeps): void {
  const repo = (): AnnotationsRepository => deps.getContext().annotations;

  handle(Channels.annotations.list, annotationsListInput, ({ itemId }) => timeLast('annotationsList', () => repo().list(itemId)));

  handle(Channels.annotations.apply, annotationsApplyInput, (input, event) => {
    const started = performance.now();
    const count = input.ops.length;
    let applied: AnnotationsApplied;
    try {
      injectedFailure();
      // The renderer sends a picture's size and bytes only: main reads the header, and the digest is of the bytes main holds.
      const images = new Map<string, CheckedFrameImage>();
      for (const op of input.ops) {
        if (op.op !== 'create') continue;
        const { id, type, image } = op.annotation;
        if (image === undefined) continue;
        const checked = type === 'frame' ? checkImage(image) : null;
        if (!checked) throw new LearnError('VALIDATION_FAILED', mainStrings.badRequest);
        images.set(id, { bytes: checked.bytes, sha256: checked.sha256, width: image.width, height: image.height });
      }
      applied = timeLast('annotationsApply', () => repo().apply(input.itemId, input.operationId, input.ops, nowIso(), images));
    } catch (e) {
      countSave('failed');
      console.log(`[annotations] apply failed code=${toLearnError(e).code} ops=${count}`);
      throw e;
    }
    countSave('ok');
    console.log(`[annotations] apply ok ops=${count} bytes=${JSON.stringify(input.ops).length} ms=${Math.round(performance.now() - started)}`);
    // After the commit: every other window reads again; the one that wrote knows (its own answer carries the versions).
    const changed = { itemId: input.itemId, reason: 'saved', ids: applied.versions.map((v) => v.id), origin: event.sender.id } as const;
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents.id !== event.sender.id) sendEvent(win.webContents, 'annotations:changed', changed);
    }
    return applied;
  });

  handle(Channels.annotations.image, annotationsImageInput, ({ annotationId }) => {
    const image = repo().image(annotationId);
    if (!image) throw new LearnError('NOT_FOUND', mainStrings.imageMissing);
    return { mime: 'image/jpeg' as const, data: Buffer.from(image.bytes).toString('base64'), width: image.width, height: image.height };
  });

  // 임시 내보내기 (spec 7.4): the notes the page could not save, as a file for a person to read. The title is the stored one; the
  // library is read again after the panel (the item may have been purged while it was up). An item in the trash is read too: a
  // save that reached it after it went there was refused, and this file is what is left of those notes (final review I2).
  handle(Channels.annotations.exportUnsaved, annotationsExportUnsavedInput, async ({ itemId, payload }, event) => {
    if (payload.item.id !== itemId || JSON.stringify(payload).length > EXPORT_MAX_CHARS) throw new LearnError('VALIDATION_FAILED', mainStrings.badRequest);
    const title = deps.getContext().repo.findItem(itemId)?.title;
    if (title === undefined) throw new LearnError('NOT_FOUND', mainStrings.itemFile.noItem);
    const words = mainStrings.unsavedExport;
    const options: SaveDialogOptions = {
      title: words.title,
      defaultPath: path.join(app.getPath('downloads'), `${safeBaseName(title)} ${words.nameTail} ${stamp(new Date())}.json`),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
      filters: [{ name: words.filterName, extensions: ['json'] }],
    };
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = win ? await deps.windows.asSheet(win, () => dialog.showSaveDialog(win, options)) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    // The panel may have been up a long time: the item must still be there (in the trash or not) to be written about.
    if (!deps.getContext().repo.findItem(itemId)) throw new LearnError('NOT_FOUND', mainStrings.itemFile.noItem);
    try {
      // Never into the library (the root, assets/, staging/): a stored copy could be replaced, and the check lists strays under assets/.
      // The helper compares a source with the destination; the library's own folder stands in for it, so only "inside the library" answers.
      const root = deps.getContext().layout.root;
      if ((await exportDestinationRefusal(root, res.filePath, root)) !== null) throw new LearnError('VALIDATION_FAILED', mainStrings.exportCopy.inLibrary);
      await writeFileAtomic(res.filePath, JSON.stringify(payload, null, 2));
    } catch (e) {
      throw exportError(e);
    }
    return { path: res.filePath };
  });

  // 필기 내보내기… (spec 12): the stored notes as Markdown with a folder of the cards' pictures. Nothing to export answers NOT_FOUND before any
  // panel; the panel is a sheet on the asking window; the item and its rows are read again after it (it may have been trashed, or its notes
  // deleted, while the panel was up); the folder is the one the panel answered and nothing outside it is written.
  handle(Channels.annotations.exportMarkdown, annotationsExportMarkdownInput, async ({ itemId }, event) => {
    const none = (): LearnError => new LearnError('NOT_FOUND', mainStrings.notesExport.none);
    const readItem = () => {
      const found = deps.getContext().repo.getItem(itemId);
      if (!found) throw new LearnError('NOT_FOUND', mainStrings.itemFile.noItem);
      return found;
    };
    const readRows = (type: string) => {
      const rows = type === 'pdf' || type === 'video' || type === 'audio' ? repo().exportRows(itemId) : { annotations: [], cards: [] };
      if (rows.annotations.length === 0 && rows.cards.length === 0) throw none();
      return rows;
    };
    const first = readItem();
    readRows(first.type);

    const words = mainStrings.notesExport;
    const options: SaveDialogOptions = {
      title: words.title,
      defaultPath: path.join(lastExportFolder() ?? app.getPath('downloads'), `${safeBaseName(`${first.title} ${words.nameTail}`)}.md`),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
      filters: [{ name: words.filterName, extensions: ['md'] }],
    };
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = win ? await deps.windows.asSheet(win, () => dialog.showSaveDialog(win, options)) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    if (!path.isAbsolute(res.filePath)) throw new LearnError('VALIDATION_FAILED', mainStrings.badRequest);

    // The panel may have been up a long time: the item, then its rows, are read again.
    const item = readItem();
    const rows = readRows(item.type);
    const started = performance.now();
    try {
      const root = deps.getContext().layout.root;
      if ((await exportDestinationRefusal(root, res.filePath, root)) !== null) throw new LearnError('VALIDATION_FAILED', mainStrings.exportCopy.inLibrary);
      // The pictures are the stored bytes, checked again (their header and size) as each is written, one in memory at a time; a card whose picture does not
      // pass is written without it.
      const names = cardImageNames(rows, imageFileName);
      const owners = new Map<string, string>();
      const pictures = rows.annotations.flatMap((r) => {
        if (r.type !== 'frame' || r.image === null) return [];
        const name = names.get(r.id)!;
        owners.set(r.id, name);
        return [{
          name,
          bytes: () => {
            const stored = repo().image(r.id);
            return stored ? (checkImageBytes(stored.bytes as Buffer<ArrayBuffer>, stored.width, stored.height)?.bytes ?? null) : null;
          },
        }];
      });
      const written = await writeNotesExport({
        file: res.filePath,
        folderName: safeBaseName(`${item.title} ${words.folderTail}`),
        pictures,
        markdown: (folder, done) =>
          notesMarkdown(
            { title: item.title, type: item.type as 'pdf' | 'video' | 'audio', authors: item.creators.length > 0 ? item.creators.join(', ') : null, year: item.year === null ? null : String(item.year) },
            rows,
            { exportedAt: shownTime(new Date()), imageDir: folder ?? '', imageName: imageFileName, hasImage: (id) => done.has(owners.get(id) ?? '') },
          ),
      });
      console.log(`[annotations] export ok notes=${rows.annotations.length} cards=${rows.cards.length} pictures=${written.written.length} folder=${written.folder !== null} ms=${Math.round(performance.now() - started)}`);
    } catch (e) {
      const failure = notesExportError(e);
      console.log(`[annotations] export failed code=${toLearnError(failure).code}`);
      throw failure;
    }
    rememberExport(res.filePath);
    return { path: res.filePath };
  });
}
