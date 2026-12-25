import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, shell, type IpcMainInvokeEvent, type OpenDialogOptions, type SaveDialogOptions } from 'electron';
import {
  Channels, LearnError, commandById, commandMention, emptyInput, getItemsInput, importPathsInput, itemIdInput, itemIdsInput, packOrganize, pickAndImportInput, updateMetadataInput,
  type StorageMode,
} from '@learn/domain';
import { readOrganizeSnapshot } from '@learn/db';
import { exportDestinationRefusal, exportFile, openExtension, openableFile, openableName, relinkAsset, resolveAssetPath, safeBaseName } from '@learn/library';
import { broadcast } from '../events';
import { refreshItemAvailability } from '../item-availability';
import type { ImportBatch } from '../jobs/import-queue';
import { mainStrings } from '../strings';
import type { Handle, IpcDeps } from './register';

/** The open panels' type filters (import, relink, the library check's 다시 연결…). */
export const IMPORT_FILTERS: OpenDialogOptions['filters'] = [
  { name: mainStrings.importFilters.media, extensions: ['pdf', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'm4b', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] },
  { name: mainStrings.importFilters.all, extensions: ['*'] },
];

/** A video's subtitle files (자막 파일 추가…, the library check's 다시 연결… of a lost subtitle copy). */
export const SUBTITLE_FILTERS: OpenDialogOptions['filters'] = [
  { name: mainStrings.importFilters.subtitles, extensions: ['srt', 'vtt'] },
  { name: mainStrings.importFilters.all, extensions: ['*'] },
];

/** 파일 가져오기…'s filters: the media, and the subtitle files that come in with their videos. */
export const IMPORT_PICK_FILTERS: OpenDialogOptions['filters'] = [
  { name: mainStrings.importFilters.media, extensions: ['pdf', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'm4b', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'srt', 'vtt'] },
  { name: mainStrings.importFilters.all, extensions: ['*'] },
];

/**
 * The open panel, hung on the asking window as a sheet (macOS) through windows.asSheet, like the settings window's
 * dialogs: the window stays main but is not key under it (no rings, no tooltips, 전체 화면 waits), and is re-read once
 * it is key again (follow-up D: before, the main window kept its rings under its own ⌘O panel). Without a window the
 * panel stands alone, as before.
 */
export async function showOpen(deps: IpcDeps, event: IpcMainInvokeEvent, options: OpenDialogOptions): Promise<string[]> {
  const win = BrowserWindow.fromWebContents(event.sender);
  const res = win ? await deps.windows.asSheet(win, () => dialog.showOpenDialog(win, options)) : await dialog.showOpenDialog(options);
  return res.canceled ? [] : res.filePaths;
}

/**
 * A copy that could not be written, in the user's words (cause + next step). The IPC wrapper would turn an errno into a
 * generic line with no next step (or "알 수 없는 오류"), so every error from the write is named here; the original
 * stays as the cause. An error that is already a LearnError is kept.
 */
export function exportError(e: unknown): unknown {
  if (e instanceof LearnError) return e;
  const code = (e as NodeJS.ErrnoException | null)?.code;
  const words = mainStrings.exportCopy;
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return new LearnError('PERMISSION_DENIED', words.notWritable, { cause: e });
  if (code === 'ENOSPC' || code === 'EDQUOT') return new LearnError('DISK_FULL', words.diskFull, { cause: e, retryable: true });
  if (code === 'ENOENT') return new LearnError('NOT_FOUND', words.folderGone, { cause: e });
  if (code === 'ENAMETOOLONG') return new LearnError('VALIDATION_FAILED', words.nameTooLong, { cause: e });
  if (code === 'EISDIR') return new LearnError('VALIDATION_FAILED', words.isFolder, { cause: e });
  return new LearnError('INTERNAL', words.failed, { cause: e, retryable: true });
}

/** One put-in for the import queue from a channel's input: its duplicate questions hang on the window that sent it. */
function batchOf(paths: string[], input: { mode: StorageMode; allowDuplicate: boolean; collectionId?: string | null | undefined }, owner: number): ImportBatch {
  return { paths, mode: input.mode, collectionId: input.collectionId ?? null, owner, ...(input.allowDuplicate ? { allowDuplicate: true } : {}) };
}

/**
 * The file an export saved last in this run (사본 내보내기, 필기 내보내기): its folder is where the next save panel opens, and
 * revealExport shows it. One for the whole app, so the two exports share the folder and the toast's link shows the latest.
 */
let lastExport: string | null = null;
export function rememberExport(file: string): void {
  lastExport = file;
}
/** The folder the last export went to, or null before the first of the run (the panel then opens in the downloads folder). */
export function lastExportFolder(): string | null {
  return lastExport === null ? null : path.dirname(lastExport);
}

export function registerLibraryIpc(handle: Handle, deps: IpcDeps): void {
  const words = mainStrings.openPanels;
  // Into main's import queue (spec 3.7): answered at once with the run's total once these files are in (0: nothing was
  // picked). What becomes of them comes as import:progress and import:finished.
  handle(Channels.library.pickAndImport, pickAndImportInput, async (input, event) => {
    deps.getContext(); // no library (the fatal screen): refused before any panel opens
    const paths = await showOpen(deps, event, { title: words.import, message: input.mode === 'linked' ? words.linkMessage : words.importMessage, buttonLabel: input.mode === 'linked' ? words.linkButton : words.importButton, properties: ['openFile', 'multiSelections'], filters: IMPORT_PICK_FILTERS });
    return { queued: paths.length === 0 ? 0 : deps.imports.enqueue(batchOf(paths, input, event.sender.id)) };
  });

  handle(Channels.library.import, importPathsInput, (input, event) => {
    deps.getContext();
    return { queued: deps.imports.enqueue(batchOf(input.paths, input, event.sender.id)) };
  });

  // 취소 on the progress toast and 가져오기 취소 in the palette (spec 3.5, 11.1).
  handle(Channels.library.cancelImport, emptyInput, () => {
    deps.imports.cancel();
  });

  handle(Channels.library.list, emptyInput, () => deps.getContext().repo.listItems());
  handle(Channels.library.searchTexts, emptyInput, () => deps.getContext().repo.searchTexts());
  // The sidebar's data in one read; main's own handlers announce what changes it (collections, tags, import, trash).
  handle(Channels.library.organize, emptyInput, () => packOrganize(readOrganizeSnapshot(deps.getContext().db)));
  handle(Channels.library.getItems, getItemsInput, ({ ids }) => deps.getContext().repo.getItems(ids));

  // Re-checks the file; a changed availability is broadcast (libraryChanged{availability}).
  handle(Channels.library.get, itemIdInput, ({ itemId }) => refreshItemAvailability(deps.getContext(), itemId));

  // 다시 연결… from one item: its file is pointed at the picked one, every item on that file is announced, and the answer
  // is the item asked from (not whichever item shares the file first).
  handle(Channels.library.pickAndRelink, itemIdInput, async ({ itemId }, event) => {
    const ctx = deps.getContext();
    const item = ctx.repo.getItem(itemId);
    if (!item) throw new LearnError('NOT_FOUND', mainStrings.itemFile.noItem);
    const [picked] = await showOpen(deps, event, { title: words.relink, message: words.relinkMessage, buttonLabel: words.relinkButton, properties: ['openFile'], filters: IMPORT_FILTERS });
    if (!picked) return null;
    await relinkAsset(ctx.repo, item.assetId, picked);
    broadcast('libraryChanged', { reason: 'relink', itemIds: ctx.repo.itemIdsForAsset(item.assetId) });
    return ctx.repo.getItem(itemId) ?? null;
  });

  handle(Channels.library.detail, itemIdInput, ({ itemId }) => deps.getContext().repo.getItemDetail(itemId));

  handle(Channels.library.updateMetadata, updateMetadataInput, ({ itemId, title, metadata }) => {
    const item = deps.getContext().repo.updateMetadata(itemId, { title, metadata });
    // No field given: the repository wrote nothing, so there is nothing to announce.
    if (title !== undefined || metadata !== undefined) broadcast('libraryChanged', { reason: 'metadata', itemIds: [itemId] });
    return item;
  });

  // Only the items that actually moved are announced (already-trashed, live and unknown ids are skipped).
  handle(Channels.library.trash, itemIdsInput, ({ itemIds }) => {
    const ctx = deps.getContext();
    const changed = ctx.repo.trashChanged(itemIds);
    if (changed.length > 0) {
      broadcast('libraryChanged', { reason: 'trash', itemIds: changed });
      // A session that holds a trashed item loses it from its live scope.
      deps.tutor?.materialsChanged(ctx.conversations.sessionsOfItems(changed));
    }
    return changed.length;
  });

  handle(Channels.library.restore, itemIdsInput, ({ itemIds }) => {
    const ctx = deps.getContext();
    const changed = ctx.repo.restoreChanged(itemIds);
    if (changed.length > 0) {
      broadcast('libraryChanged', { reason: 'restore', itemIds: changed });
      deps.tutor?.materialsChanged(ctx.conversations.sessionsOfItems(changed));
    }
    return changed.length;
  });

  handle(Channels.library.duplicateGroups, emptyInput, () => deps.getContext().repo.duplicateGroups());

  /**
   * The item's file, re-checked first (a missing file is reported, never used): the item, its asset and where its bytes
   * are on disk. The renderer never sees a path.
   */
  async function availableAsset(itemId: string) {
    const ctx = deps.getContext();
    const item = await refreshItemAvailability(ctx, itemId);
    const copy = mainStrings.itemFile;
    if (item.availability === 'missing') throw new LearnError('NOT_FOUND', item.storageMode === 'managed' ? copy.managedMissing : copy.linkedMissing);
    const asset = ctx.repo.getAsset(item.assetId);
    if (!asset) throw new LearnError('NOT_FOUND', copy.noItem);
    return { ctx, item, asset, src: resolveAssetPath(ctx.layout, asset) };
  }

  /**
   * The file to hand the OS for an item: a name the OS can open by its extension (openableFile: the named copy under
   * derived/open/ for a managed asset, or for a linked file whose extension misleads).
   */
  async function existingFile(itemId: string): Promise<string> {
    const { ctx, item, asset, src } = await availableAsset(itemId);
    return openableFile(ctx.layout, asset, item.title, src);
  }

  // Finder에서 보기 / 기본 앱으로 열기 (design-spec 7.3, 10.7): the renderer has no shell; main resolves the path itself.
  handle(Channels.library.showInFolder, itemIdInput, async ({ itemId }) => {
    shell.showItemInFolder(await existingFile(itemId));
  });

  handle(Channels.library.openExternally, itemIdInput, async ({ itemId }) => {
    // openPath resolves with the OS's error text (English, may name the path): logged by code only, never shown.
    const failure = await shell.openPath(await existingFile(itemId));
    if (failure) throw new LearnError('INTERNAL', mainStrings.itemFile.noApp);
  });

  // 사본 내보내기… (spec §7): the save panel as a sheet on the asking window, then the copy through a temporary name in the
  // chosen folder (exportFile). The panel asks before replacing a file (showOverwriteConfirmation on Linux; macOS and
  // Windows always ask). The default name is the one 기본 앱으로 열기 gives its copy.
  handle(Channels.library.exportCopy, itemIdInput, async ({ itemId }, event) => {
    const { ctx, item, asset, src } = await availableAsset(itemId);
    const ext = openExtension(asset.mime, asset.originalName);
    const options: SaveDialogOptions = {
      title: commandMention(commandById('item.exportCopy'), process.platform),
      defaultPath: path.join(lastExportFolder() ?? app.getPath('downloads'), openableName(asset, item.title) ?? safeBaseName(asset.originalName)),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
      ...(ext ? { filters: [{ name: mainStrings.exportCopy.filterName[item.type], extensions: [ext] }] } : {}),
    };
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = win ? await deps.windows.asSheet(win, () => dialog.showSaveDialog(win, options)) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return { saved: false };
    try {
      // The file itself, never a link to it (a clone of a symlink is the symlink on macOS, as for the named copy).
      const source = await fs.realpath(src);
      // Never onto the source or into the library: the rename would replace a stored copy with its own copy.
      const refusal = await exportDestinationRefusal(source, res.filePath, ctx.layout.root);
      if (refusal !== null) throw new LearnError('VALIDATION_FAILED', refusal === 'source' ? mainStrings.exportCopy.onSource : mainStrings.exportCopy.inLibrary);
      await exportFile(source, res.filePath);
    } catch (e) {
      throw exportError(e);
    }
    rememberExport(res.filePath);
    return { saved: true };
  });

  handle(Channels.library.revealExport, emptyInput, () => {
    if (lastExport === null || !existsSync(lastExport)) throw new LearnError('NOT_FOUND', mainStrings.exportCopy.gone);
    shell.showItemInFolder(lastExport);
  });
}
