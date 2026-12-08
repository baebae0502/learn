import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AUDIO_FORMATS, IMAGE_FORMATS, LearnError, extractKey, VIDEO_FORMATS, newId, nowIso, toLearnError, type ImportOutcome, type StorageMode } from '@learn/domain';
import type { AssetRow, LibraryRepository } from '@learn/db';
import { withManagedPath } from './asset-lock';
import { fsyncDir, fsyncFile } from './fsync';
import { sha256File } from './hash';
import { managedRelativePath, type LibraryLayout } from './layout';
import { IMAGE_HEAD_BYTES, imageSize } from './image-size';
import { sniffFile, type SniffResult } from './sniff';

/** A stopped file's outcome message. The queue leaves stopped files out of its report, so it is never shown. */
const CANCELLED_MESSAGE = '가져오기를 취소했습니다.';

/** Fault-injection points for tests. Production passes none. */
export interface ImportHooks {
  afterStage?(stagingFile: string): void | Promise<void>;
  afterPlace?(assetFile: string): void | Promise<void>;
  beforeCommit?(): void | Promise<void>;
}

export interface ImportOptions {
  mode: StorageMode;
  allowDuplicate?: boolean;
  /** File each imported item into this collection in the item's own transaction; a collection gone by then is skipped. */
  collectionId?: string | null;
  /**
   * Stops this file at its next checkpoint: during the source hash, right after the copy, during the staging copy's
   * hash, before the rename into assets/. Stopped, the file leaves no staging copy and no row, and its outcome is
   * failed with CANCELLED. The copy itself is not cut short (an APFS clone is instant; another disk's copy finishes
   * first). Past the rename it goes on to its commit: a copy in assets/ is not left without its row.
   */
  signal?: AbortSignal;
  /** The source bytes read for its hash, chunk by chunk (the import queue's progress bar). The staging check is not counted. */
  onBytes?: (bytes: number) => void;
  /** The new item's title instead of the file name's (an edited copy, a copy the library check brings back). */
  title?: string;
}

export class Importer {
  private hooks: ImportHooks | undefined;
  /** The staging copies place() is writing now, by file name: the library check leaves them alone. */
  private readonly staged = new Set<string>();

  constructor(private readonly deps: { layout: LibraryLayout; repo: LibraryRepository; hooks?: ImportHooks | undefined }) {
    this.hooks = deps.hooks;
  }

  /** E2E only (main's test hooks): fault points for the importer the library context made without them. */
  setHooks(hooks: ImportHooks | undefined): void {
    this.hooks = hooks;
  }

  /** Staging names an import is writing now (a live view, read again by each check and cleanup). */
  stagingInUse(): ReadonlySet<string> {
    return this.staged;
  }

  /**
   * 다시 연결… of a managed copy that went missing (the library check, spec 7.2): the picked file must hold the asset's
   * exact bytes. It is placed at the asset's path the way an import places a copy (staging, check, flush, rename) and the
   * asset is available again. Nothing else about the item changes.
   */
  async restoreCopy(src: string, assetId: string, opts: { signal?: AbortSignal } = {}): Promise<void> {
    const { repo } = this.deps;
    const asset = repo.getAsset(assetId);
    if (!asset) throw new LearnError('NOT_FOUND', '자료를 찾을 수 없습니다.');
    if (asset.storageMode !== 'managed') throw new LearnError('VALIDATION_FAILED', '외부 연결 자료는 원본 위치를 다시 지정하세요.');
    const abs = path.resolve(src);
    const st = await fs.stat(abs).catch(() => null);
    if (!st?.isFile()) throw new LearnError('NOT_FOUND', '선택한 파일을 찾을 수 없습니다.');
    if ((await sha256File(abs, { signal: opts.signal })) !== asset.sha256) {
      throw new LearnError('HASH_MISMATCH', '선택한 파일의 내용이 원래 자료와 다릅니다. 같은 파일을 선택하세요.');
    }
    await withManagedPath(managedRelativePath(asset.sha256), async () => {
      await this.place(abs, asset.sha256, opts.signal);
      repo.setAvailability(asset.id, 'available', nowIso());
    });
  }

  /** Sequential on purpose: one writer, predictable disk usage. */
  async importMany(paths: readonly string[], opts: ImportOptions): Promise<ImportOutcome[]> {
    const outcomes: ImportOutcome[] = [];
    for (const p of paths) outcomes.push(await this.importOne(p, opts));
    return outcomes;
  }

  async importOne(inputPath: string, opts: ImportOptions): Promise<ImportOutcome> {
    const src = path.resolve(inputPath);
    try {
      return await this.run(src, opts);
    } catch (e) {
      // Once asked to stop, whatever ended the file (a checkpoint, or a hash read the signal cut short) is the stop.
      if (opts.signal?.aborted) return { status: 'failed', path: src, code: 'CANCELLED', message: CANCELLED_MESSAGE };
      const le = toLearnError(e, '가져오기에 실패했습니다.');
      return { status: 'failed', path: src, code: le.code, message: le.message };
    }
  }

  private async run(src: string, opts: ImportOptions): Promise<ImportOutcome> {
    const st = await fs.stat(src);
    if (!st.isFile()) throw new LearnError('UNSUPPORTED_TYPE', '일반 파일만 가져올\u00a0수 있습니다.');
    const kind = await sniffFile(src);
    if (!kind) throw new LearnError('UNSUPPORTED_TYPE', `지원하지 않는 형식입니다. 지금은 PDF, 동영상\u2060(${VIDEO_FORMATS}), 오디오\u2060(${AUDIO_FORMATS}), 이미지\u2060(${IMAGE_FORMATS})를 가져올\u00a0수 있습니다.`);
    const sha256 = await sha256File(src, { signal: opts.signal, onBytes: opts.onBytes });
    // First checkpoint: nothing has been written yet.
    opts.signal?.throwIfAborted();
    // From the look-up of the file's assets to the commit, no purge removes this sha's managed copy (asset-lock.ts).
    return withManagedPath(managedRelativePath(sha256), () => this.settle(src, opts, st, kind, sha256));
  }

  /** The import of a hashed file: duplicate check, the asset to use or place, and the commit. */
  private async settle(src: string, opts: ImportOptions, st: Stats, kind: SniffResult, sha256: string): Promise<ImportOutcome> {
    const { repo } = this.deps;
    const hooks = this.hooks;
    const existing = repo.findAssetsBySha(sha256);
    const existingItemId = existing.map((a) => repo.itemIdsForAsset(a.id, 'original')[0]).find((id) => id !== undefined);
    if (existingItemId && !opts.allowDuplicate) return { status: 'duplicate', path: src, existingItemId };

    // The size is read before the commit from the first MiB only; a file it cannot read is imported without one.
    const size = kind.type === 'image' ? imageSize(await readHead(src, IMAGE_HEAD_BYTES), kind.mime) : null;

    const now = nowIso();
    const reusable =
      opts.mode === 'managed'
        ? existing.find((a) => a.storageMode === 'managed')
        : existing.find((a) => a.storageMode === 'linked' && a.externalPath === src);
    const fresh = (relativePath: string | null): AssetRow => ({
      id: newId(), sha256, storageMode: opts.mode, relativePath, externalPath: opts.mode === 'linked' ? src : null,
      originalName: displayFileName(src), mime: kind.mime, size: st.size, availability: 'available', createdAt: now, checkedAt: now,
      width: size?.width ?? null, height: size?.height ?? null,
    });
    // A managed copy found in place is checked (and put back) now; the new asset's copy is placed now.
    if (reusable && opts.mode === 'managed') await this.ensurePlaced(src, sha256, opts.signal);
    let asset = reusable ?? fresh(opts.mode === 'managed' ? await this.place(src, sha256, opts.signal) : null);

    await hooks?.beforeCommit?.();
    // A purge commits without this path's lock: a reused asset whose row is gone is replaced by a new one (its copy is in place).
    const reused = reusable ? repo.getAsset(reusable.id) : undefined;
    if (reusable && !reused) asset = fresh(opts.mode === 'managed' ? managedRelativePath(sha256) : null);
    else if (reused && opts.mode === 'managed' && reused.availability === 'missing') repo.setAvailability(reused.id, 'available', now);

    // An asked-for title (an edited copy's name) is NFC like a file's; a blank one falls back to the file's.
    const item = { id: newId(), type: kind.type, title: opts.title !== undefined && opts.title.trim() !== '' ? opts.title.normalize('NFC') : fileTitle(src), createdAt: now };
    const collectionId = opts.collectionId ?? null;
    const filed = repo.insertImported({
      item,
      asset,
      assetIsNew: !reused,
      revision: reused ? null : { id: newId(), createdAt: now },
      job: kind.type === 'pdf' ? { id: newId(), kind: 'extract', dedupeKey: extractKey(sha256), payload: { sha256, type: 'pdf', nextPage: 0, pages: null, numPages: null, chars: 0, truncated: false } } : null,
      collectionId,
    });
    const saved = repo.getItem(item.id);
    if (!saved) throw new LearnError('INTERNAL', '가져온 항목을 다시 읽지 못했습니다.');
    // The outcome names the collection only when the membership really exists: the renderer counts from it.
    return filed && collectionId !== null ? { status: 'imported', path: src, item: saved, collectionId } : { status: 'imported', path: src, item: saved };
  }

  /**
   * A verified managed copy of a file that is not an item (a subtitle), through the import's staging → hash → rename. The
   * hash is the one the caller read the bytes with: a file that changed since fails as HASH_MISMATCH. Under the path's
   * lock, which a purge's file removal waits for; a purge's rows commit without it, so the caller re-reads what it reuses.
   * Returns the library-relative path.
   */
  placeManaged(src: string, sha256: string, signal?: AbortSignal): Promise<string> {
    return withManagedPath(managedRelativePath(sha256), () => this.place(src, sha256, signal));
  }

  /** Reused managed asset: make sure a verified file sits at the hash-addressed target. */
  private async ensurePlaced(src: string, sha256: string, signal: AbortSignal | undefined): Promise<void> {
    await this.place(src, sha256, signal);
  }

  /**
   * staging copy → verify hash → flush → atomic rename into assets/ → flush the folder. Returns the library-relative
   * path. A target already present with the right hash is reused. A target with the wrong hash is quarantined into
   * staging/ (never deleted) and replaced by the verified copy. A stop is seen right after the copy, during the staging
   * hash and before anything is made in assets/; past that the copy goes on to its commit.
   */
  private async place(src: string, sha256: string, signal: AbortSignal | undefined): Promise<string> {
    const { layout } = this.deps;
    const hooks = this.hooks;
    const rel = managedRelativePath(sha256);
    const target = path.join(layout.root, ...rel.split('/'));
    const shard = path.dirname(target);
    const staging = path.join(layout.stagingDir, `${newId()}.part`);
    const stagedName = path.basename(staging);
    this.staged.add(stagedName);
    try {
      // Not cut short: an APFS clone is instant, and another disk's copy finishes before the file stops.
      await fs.copyFile(src, staging);
      signal?.throwIfAborted();
      if ((await sha256File(staging, { signal })) !== sha256) {
        throw new LearnError('HASH_MISMATCH', '복사하는 동안 원본\u00a0파일이 바뀌었습니다. 다시 시도하세요.', { retryable: true });
      }
      await hooks?.afterStage?.(staging);
      signal?.throwIfAborted();
      // A shard folder made just now is a new entry of its parent, which has to reach the disk as well.
      const made = await fs.mkdir(shard, { recursive: true });
      if (made !== undefined) await fsyncDir(path.dirname(made));
      if (await exists(target)) {
        // Still before any rename: a stop while reading the target leaves nothing behind (its shard folder was there).
        if ((await sha256File(target, { signal })) === sha256) {
          // intact: reuse
        } else {
          // The bytes reach the disk before the name does: after a power cut the name holds the old file or the whole new one.
          await fsyncFile(staging);
          await fs.rename(target, path.join(layout.stagingDir, `corrupt-${sha256}-${newId()}`));
          await fs.rename(staging, target);
          await fsyncDir(layout.stagingDir);
          await fsyncDir(shard);
        }
      } else {
        await fsyncFile(staging);
        await fs.rename(staging, target);
        await fsyncDir(shard);
      }
      await hooks?.afterPlace?.(target);
      return rel;
    } finally {
      await fs.rm(staging, { force: true });
      this.staged.delete(stagedName);
    }
  }
}

/** A file's name as the library stores and shows it: macOS hands over decomposed Hangul (NFD), the library keeps NFC. The path itself stays as the disk has it. */
export const displayFileName = (filePath: string): string => path.basename(filePath).normalize('NFC');

/** The title a file gets on import: its NFC name without the extension (the whole name when that leaves nothing). */
export function fileTitle(filePath: string): string {
  const name = displayFileName(filePath);
  return path.basename(name, path.extname(name)) || name;
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** The first `max` bytes of a file (all of it when smaller). */
async function readHead(file: string, max: number): Promise<Uint8Array> {
  const fh = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(max);
    const { bytesRead } = await fh.read(buf, 0, max, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}
