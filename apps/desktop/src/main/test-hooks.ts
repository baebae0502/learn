import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  PDF_TEXT_EXTRACTOR_V1, SUBTITLE_MIMES, TEXT_LIMITS, TUTOR_LIMITS, citeToken, extractKey, newId, nowIso, type ImportQueueState, type JobProgress, type LibraryCheck, type ImportReport, type LearnEventMap, type StorageMode,
  type AgentId, type AnnotationColor, type AnnotationOp, type AnnotationRecord, type CardRecord, type MaterialKey, type ProposalBody, type ProposalKind, type ProposalState, type SessionMaterial, type SourceAnchor, type StoredProposalPlace, type TagColorId,
} from '@learn/domain';
import {
  SqliteError, type AnnotationsRepository, type CollectionsRepository, type ConversationsRepository, type Db, type LibraryRepository, type SubtitlesRepository, type TagsRepository, type TextRepository, type ToolReadInput,
} from '@learn/db';
import { fsyncDir, fsyncFile, managedRelativePath, type ImportHooks, type Importer, type LibraryLayout } from '@learn/library';
import type { BackupJob } from './jobs/backup-job';
import type { RestoreJob } from './jobs/restore-job';
import type { ImportQueue } from './jobs/import-queue';
import type { JobKind, JobLane } from './jobs/lane';
import type { FirstIdleReport } from './first-idle';
import type { AutoOutcome } from './library-check';
import type { ExtractOutcome, TextExtractor } from './text/extractor';
import { seedBodyText, type SeedBodyTextInput } from './text/seed-body-text';
import { seedCues, type SeedCuesInput } from './text/seed-cues';
import type { TextScheduler, TextSchedulerState } from './text/scheduler';
import type { ExtractLimits } from './text/messages';
import type { FakeMode } from './translation/fake';
import type { RecordedRequest, TranslationNetIntercept } from './translation/net-intercept';
import { mainStrings } from './strings';
import type { FakeLogEntry, FakeScript } from './tutor/fake-agent/fake-agent';
import type { TutorService } from './tutor/service';

const TEXT_LIMITS_FOR_HOOK: ExtractLimits = { maxPages: TEXT_LIMITS.maxPages, maxPageChars: TEXT_LIMITS.maxPageChars, maxDocChars: TEXT_LIMITS.maxDocChars, maxFileBytes: TEXT_LIMITS.maxFileBytes };

/** One seeded item's facts, as E2E sends them (tests/e2e/helpers.ts seedRows): main keeps no sample data itself. */
export interface SeedRow {
  title: string;
  creators: string[];
  year: number | null;
  createdAt: string;
  abstract?: string;
  extra?: string;
}
export interface SeedItemsInput {
  fromItemId: string;
  rows: SeedRow[];
}
export type SeedRepo = Pick<LibraryRepository, 'getItem' | 'insertItemsForAsset'>;

/** A seeded row's metadata as updateMetadata would store it (schema v1). */
const seedMetadataJson = (r: SeedRow): string =>
  JSON.stringify({
    creators: r.creators.map((name) => ({ name, role: 'author' })),
    ...(r.year === null ? {} : { date: String(r.year) }),
    ...(r.abstract ? { abstract: r.abstract } : {}),
    ...(r.extra ? { extra: r.extra } : {}),
  });

/**
 * Items for `rows` that share the file of the managed item `fromItemId` — its asset and revision — written in one
 * transaction (LibraryRepository.insertItemsForAsset). A large library in seconds, without copying a file per item.
 */
export function seedItems(repo: SeedRepo, input: SeedItemsInput, makeId: () => string = newId): string[] {
  const from = repo.getItem(input.fromItemId);
  if (!from) throw new Error('seedItems: unknown source item');
  if (from.storageMode !== 'managed') throw new Error('seedItems: the source item must be a managed copy');
  const rows = input.rows.map((r) => ({
    id: makeId(),
    type: from.type,
    title: r.title,
    createdAt: r.createdAt,
    metadataJson: seedMetadataJson(r),
    assetId: from.assetId,
    revisionId: from.revisionId,
  }));
  repo.insertItemsForAsset(rows);
  return rows.map((r) => r.id);
}

export interface SeedOrganizeInput {
  /** Ids of the items to organise, in the order every index below counts them by. */
  items: string[];
  /** `parent` is the index of an earlier entry, or null for a top-level collection. */
  collections: Array<{ name: string; parent: number | null }>;
  /** [collection index, item index] */
  memberships: Array<[number, number]>;
  /** A coloured tag has both `color` and `position` (1–8); an uncoloured one has neither. */
  tags: Array<{ name: string; color: TagColorId | null; position: number | null }>;
  /** [tag index, item index] */
  assignments: Array<[number, number]>;
  /**
   * Item-index groups that share one file. Given, every other item gets a file of its own, so these groups are the
   * library's only duplicates; left out, the items keep the one file seedItems gave them all.
   */
  duplicates?: number[][];
}
export interface SeedOrganizeResult {
  collectionIds: string[];
  tagIds: string[];
}
export interface OrganizeSeedDeps {
  db: Db;
  collections: CollectionsRepository;
  tags: TagsRepository;
}

interface FileRow {
  storage_mode: string;
  relative_path: string | null;
  external_path: string | null;
  original_name: string;
  mime: string;
  size: number;
  availability: string;
  created_at: string;
  checked_at: string | null;
}

/**
 * Items that share one file are one duplicate group for the snapshot (same sha256), and seedItems makes every item share
 * one. Each group gets one asset row of its own and every other item another, all pointing at the original's stored
 * file with a made-up hash (and the revision row an asset must have), so the groups are exactly the duplicates.
 */
function giveFiles(db: Db, itemIds: readonly string[], groups: readonly number[][]): void {
  const groupOf = new Map<number, number>();
  groups.forEach((g, k) =>
    g.forEach((i) => {
      if (groupOf.has(i)) throw new Error(`seedOrganize: item ${i} is in two duplicate groups`);
      groupOf.set(i, k);
    }),
  );
  const read = db.prepare(
    `SELECT a.storage_mode, a.relative_path, a.external_path, a.original_name, a.mime, a.size, a.availability, a.created_at, a.checked_at
       FROM item_assets ia JOIN assets a ON a.id = ia.asset_id WHERE ia.item_id = ? AND ia.role = 'original'`,
  );
  const insertAsset = db.prepare(
    `INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
     VALUES (@id, @sha256, @storage_mode, @relative_path, @external_path, @original_name, @mime, @size, @availability, @created_at, @checked_at)`,
  );
  const insertRevision = db.prepare('INSERT INTO source_revisions (id, asset_id, hash, created_at) VALUES (?, ?, ?, ?)');
  const repoint = db.prepare(`UPDATE item_assets SET asset_id = ? WHERE item_id = ? AND role = 'original'`);
  const groupAsset = new Map<number, string>();
  itemIds.forEach((itemId, i) => {
    const g = groupOf.get(i);
    let assetId = g === undefined ? undefined : groupAsset.get(g);
    if (assetId === undefined) {
      const file = read.get(itemId) as FileRow | undefined;
      if (!file) throw new Error(`seedOrganize: item ${i} has no original file`);
      assetId = newId();
      const sha256 = createHash('sha256').update(g === undefined ? `seed-file:item-${i}` : `seed-file:group-${g}`).digest('hex');
      insertAsset.run({ id: assetId, sha256, ...file });
      insertRevision.run(newId(), assetId, sha256, file.created_at);
      if (g !== undefined) groupAsset.set(g, assetId);
    }
    repoint.run(assetId, itemId);
  });
}

/**
 * The organise fixture (collections, memberships, tags, assignments, duplicate groups) in one transaction through the
 * repositories, so every rule they enforce (names, positions, live items only) holds for the seed too. Seed-only: ids
 * are fresh each time; what is deterministic is the structure the indexes describe.
 */
export function seedOrganize(deps: OrganizeSeedDeps, input: SeedOrganizeInput): SeedOrganizeResult {
  const item = (i: number, what: string): string => {
    const id = input.items[i];
    if (id === undefined) throw new Error(`seedOrganize: ${what} points at item ${i}, and there are ${input.items.length}`);
    return id;
  };
  return deps.db.transaction(() => {
    const collectionIds: string[] = [];
    input.collections.forEach((c, i) => {
      if (c.parent !== null && !(c.parent >= 0 && c.parent < i)) throw new Error(`seedOrganize: collection ${i} has parent ${c.parent}, which is not an earlier entry`);
      collectionIds.push(deps.collections.create({ name: c.name, parentId: c.parent === null ? null : collectionIds[c.parent]! }).id);
    });
    const members = new Map<number, string[]>();
    for (const [c, i] of input.memberships) {
      if (collectionIds[c] === undefined) throw new Error(`seedOrganize: a membership points at collection ${c}`);
      const list = members.get(c) ?? [];
      list.push(item(i, 'a membership'));
      members.set(c, list);
    }
    for (const [c, ids] of members) {
      const added = deps.collections.addItemsChanged(collectionIds[c]!, ids);
      if (added.length !== ids.length) throw new Error(`seedOrganize: collection ${c} took ${added.length} of ${ids.length} memberships (a repeated pair?)`);
    }
    const tagIds = input.tags.map((t) => {
      if ((t.color === null) !== (t.position === null)) throw new Error(`seedOrganize: tag ${t.name} needs both colour and position, or neither`);
      const made = deps.tags.create(t.name);
      return t.color === null ? made.id : deps.tags.setColor(made.id, t.color, t.position).id;
    });
    const tagged = new Map<number, string[]>();
    for (const [t, i] of input.assignments) {
      if (tagIds[t] === undefined) throw new Error(`seedOrganize: an assignment points at tag ${t}`);
      const list = tagged.get(t) ?? [];
      list.push(item(i, 'an assignment'));
      tagged.set(t, list);
    }
    for (const [t, ids] of tagged) {
      const added = deps.tags.assignChanged(tagIds[t]!, ids);
      if (added.length !== ids.length) throw new Error(`seedOrganize: tag ${t} took ${added.length} of ${ids.length} assignments (a repeated pair?)`);
    }
    if (input.duplicates) {
      input.duplicates.forEach((g) => g.forEach((i) => item(i, 'a duplicate group')));
      giveFiles(deps.db, input.items, input.duplicates);
    }
    return { collectionIds, tagIds };
  })();
}

/** The import-commit failures an E2E can stage, with the sentence SQLite gives each (sqlite3_errstr). */
const STAGED_SQLITE_ERRORS = { SQLITE_FULL: 'database or disk is full', SQLITE_READONLY: 'attempt to write a readonly database' } as const;
export type StagedSqliteError = keyof typeof STAGED_SQLITE_ERRORS;

/**
 * Wraps the repository's import commit so that, while a code is set, it throws what SQLite throws on a full disk or a
 * read-only library: the importer, toLearnError and the failure toast then run as for the real thing (no small insert
 * fills a real database on cue). Returns the setter; null lets commits through again.
 */
export function stageCommitFailures(repo: Pick<LibraryRepository, 'insertImported'>): (code: StagedSqliteError | null) => void {
  let failing: StagedSqliteError | null = null;
  const commit = repo.insertImported.bind(repo);
  repo.insertImported = (rec) => {
    if (failing !== null) throw new SqliteError(STAGED_SQLITE_ERRORS[failing], failing);
    return commit(rec);
  };
  return (code) => {
    failing = code;
  };
}

export type ImportPausePoint = 'afterStage' | 'afterPlace' | 'beforeCommit';

export interface ImportPause {
  hooks: ImportHooks;
  /** The next file to reach `at` waits there until resume() — one file: the ones after it run on. null calls it off. */
  pause(at: ImportPausePoint | null): void;
  resume(): void;
  /** Where a file waits now, or null. */
  waiting(): ImportPausePoint | null;
}

/**
 * E2E only: the importer's fault points as places a file can be held (afterStage: its verified copy is in staging/;
 * afterPlace: its copy is in assets/, no row yet; beforeCommit). A test holds a file there, then kills the app.
 */
export function createImportPause(): ImportPause {
  let armed: ImportPausePoint | null = null;
  let waitingAt: ImportPausePoint | null = null;
  let release: (() => void) | null = null;
  const point = (at: ImportPausePoint) => async (): Promise<void> => {
    if (armed !== at) return;
    armed = null;
    waitingAt = at;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    waitingAt = null;
  };
  return {
    hooks: { afterStage: point('afterStage'), afterPlace: point('afterPlace'), beforeCommit: point('beforeCommit') },
    pause(at) {
      armed = at;
    },
    resume() {
      const go = release;
      release = null;
      go?.();
    },
    waiting: () => waitingAt,
  };
}

export interface SeedAssetsInput {
  /** One item each, in this order (seedRows: newest first). */
  rows: SeedRow[];
  /** Rows from this index on are linked to a file of their own in `linkedDir`; the rows before it are managed copies. Default: none linked. */
  linkedFrom?: number;
  /** Absolute; made when missing. */
  linkedDir?: string;
}
export interface SeedAssetsResult {
  /** In the rows' order. */
  itemIds: string[];
  /** Each item's file hash, in the rows' order. */
  sha256: string[];
}
export interface SeedAssetsDeps {
  db: Db;
  repo: Pick<LibraryRepository, 'insertItemsForAsset'>;
  layout: Pick<LibraryLayout, 'root'>;
}

/**
 * Items that each have a file of their own — what a library of many imports is to the library check, a purge and a
 * backup — without importing them one by one: a small PDF per row (bytes unique to this call), written where an import
 * puts it (assets/<xx>/<sha256>, or `linkedDir` for a linked row), then every row in one transaction. E2E only.
 */
export function seedAssets(deps: SeedAssetsDeps, input: SeedAssetsInput, makeId: () => string = newId): SeedAssetsResult {
  const linkedFrom = input.linkedFrom ?? input.rows.length;
  if (!Number.isInteger(linkedFrom) || linkedFrom < 0) throw new Error('seedAssets: linkedFrom must be a row index');
  const linkedDir = input.linkedDir;
  if (linkedFrom < input.rows.length && (linkedDir === undefined || !path.isAbsolute(linkedDir))) throw new Error('seedAssets: linked rows need an absolute linkedDir');
  const batch = makeId();
  const now = nowIso();
  const files = input.rows.map((row, i) => {
    const bytes = Buffer.from(`%PDF-1.4\n% learn seed ${batch} ${i + 1}\n%%EOF\n`);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const linked = i >= linkedFrom;
    const relativePath = linked ? null : managedRelativePath(sha256);
    const target = relativePath === null ? path.join(linkedDir!, `seed-${i + 1}.pdf`) : path.join(deps.layout.root, ...relativePath.split('/'));
    return { row, i, bytes, sha256, linked, relativePath, target, assetId: makeId(), revisionId: makeId(), itemId: makeId() };
  });
  // The files first: a row is written only for a file that is there.
  const folders = new Set<string>();
  for (const f of files) {
    const folder = path.dirname(f.target);
    if (!folders.has(folder)) {
      fs.mkdirSync(folder, { recursive: true });
      folders.add(folder);
    }
    fs.writeFileSync(f.target, f.bytes);
  }
  const insertAsset = deps.db.prepare(
    `INSERT INTO assets (id, sha256, storage_mode, relative_path, external_path, original_name, mime, size, availability, created_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', ?, 'available', ?, ?)`,
  );
  const insertRevision = deps.db.prepare('INSERT INTO source_revisions (id, asset_id, hash, created_at) VALUES (?, ?, ?, ?)');
  deps.db.transaction(() => {
    for (const f of files) {
      insertAsset.run(f.assetId, f.sha256, f.linked ? 'linked' : 'managed', f.relativePath, f.linked ? f.target : null, `seed-${f.i + 1}.pdf`, f.bytes.length, f.row.createdAt, now);
      insertRevision.run(f.revisionId, f.assetId, f.sha256, f.row.createdAt);
    }
    deps.repo.insertItemsForAsset(
      files.map((f) => ({ id: f.itemId, type: 'pdf' as const, title: f.row.title, createdAt: f.row.createdAt, metadataJson: seedMetadataJson(f.row), assetId: f.assetId, revisionId: f.revisionId })),
    );
  })();
  return { itemIds: files.map((f) => f.itemId), sha256: files.map((f) => f.sha256) };
}

export interface FsyncProbeInput {
  /** Absolute, and new: the probe makes staging/ and assets/<xx>/ in it. */
  dir: string;
  /** 1–256: one new shard each. */
  files: number;
  bytes: number;
}
export interface FsyncProbeResult {
  /** fsyncDir of assets/ after a new shard was made in it. */
  parentMs: number[];
  /** fsyncFile of the staging copy before its rename. */
  fileMs: number[];
  /** fsyncDir of the shard after the rename. */
  shardMs: number[];
  /** This process's libuv (macOS: F_FULLFSYNC since 1.25.0, Q-2c). */
  uv: string;
}
export interface FsyncIo {
  fsyncFile(file: string): Promise<void>;
  fsyncDir(dir: string): Promise<void>;
}

/**
 * One import's flushes as Importer.place makes them on a new shard — its parent, the staging copy before the rename,
 * the shard after it — `files` times on random files of `bytes` in `dir` (the test's folder, on the library's disk), with
 * the importer's own fsyncFile and fsyncDir: a Mac run measures F_FULLFSYNC as the app pays it. E2E evidence only.
 */
export async function fsyncProbe(input: FsyncProbeInput, io: FsyncIo = { fsyncFile, fsyncDir }): Promise<FsyncProbeResult> {
  if (!path.isAbsolute(input.dir)) throw new Error('fsyncProbe: dir must be absolute');
  if (!Number.isInteger(input.files) || input.files < 1 || input.files > 256) throw new Error('fsyncProbe: 1 to 256 files (one new shard each)');
  if (!Number.isInteger(input.bytes) || input.bytes < 1) throw new Error('fsyncProbe: bytes must be a positive integer');
  const staging = path.join(input.dir, 'staging');
  const assets = path.join(input.dir, 'assets');
  await fsp.mkdir(staging, { recursive: true });
  await fsp.mkdir(assets, { recursive: true });
  const out: FsyncProbeResult = { parentMs: [], fileMs: [], shardMs: [], uv: process.versions.uv };
  const timed = async (list: number[], run: () => Promise<void>): Promise<void> => {
    const start = performance.now();
    await run();
    list.push(performance.now() - start);
  };
  for (let i = 0; i < input.files; i++) {
    const name = i.toString(16).padStart(2, '0');
    const staged = path.join(staging, `${name}.part`);
    await fsp.writeFile(staged, randomBytes(input.bytes));
    const shard = path.join(assets, name);
    await fsp.mkdir(shard);
    await timed(out.parentMs, () => io.fsyncDir(assets));
    await timed(out.fileMs, () => io.fsyncFile(staged));
    await fsp.rename(staged, path.join(shard, name));
    await timed(out.shardMs, () => io.fsyncDir(shard));
  }
  return out;
}

export interface SeedSessionsInput {
  itemId: string;
  sessions: number;
  /** Questions and answers in turn: an even number. */
  messagesPerSession: number;
  /** Each answer cites the pages from the first on, each one verified (0 to 40). */
  citationsPerAnswer: number;
  /** When the first question was asked (ISO): sessions of another day for the session list's groups. Now by default. */
  startedAt?: string;
  /** The first question of the first sessions, one each: the names the list shows. */
  questions?: readonly string[];
  /** Whose answers they are: the fake agent's unless named. */
  agent?: AgentId;
  /** Items added to every seeded session as B, C, … with its first question (documents or recordings, not the home's own file). */
  materials?: readonly string[];
  /** A second line of the first question of the first sessions, one each: a word the name does not hold. */
  searchable?: readonly string[];
}
export interface SessionSeedDeps {
  db: Db;
  repo: Pick<LibraryRepository, 'getItem'>;
  conversations: Pick<ConversationsRepository, 'beginTurn' | 'finishTurn'>;
}

/**
 * The sessions fixture (spec 15's session switch and session list): finished sessions of one PDF, written through the
 * repository in one transaction, so every rule it keeps (one page anchor per page, the answer's sources) holds for them too.
 * Each question and answer is a millisecond after the one before, so the lists' order is the order written. E2E only.
 */
export function seedSessions(deps: SessionSeedDeps, input: SeedSessionsInput): { conversationIds: string[] } {
  const { sessions, messagesPerSession, citationsPerAnswer } = input;
  if (!Number.isInteger(sessions) || sessions < 1) throw new Error('seedSessions: one session or more');
  if (!Number.isInteger(messagesPerSession) || messagesPerSession < 2 || messagesPerSession % 2 !== 0) {
    throw new Error('seedSessions: messagesPerSession is an even number (a question, then its answer)');
  }
  if (!Number.isInteger(citationsPerAnswer) || citationsPerAnswer < 0 || citationsPerAnswer > TUTOR_LIMITS.pagesPerTurn) {
    throw new Error(`seedSessions: 0 to ${TUTOR_LIMITS.pagesPerTurn} citations an answer`);
  }
  const item = deps.repo.getItem(input.itemId);
  // A recording has no pages to cite: its sessions carry no sources, and open at its start.
  const timed = item?.type === 'video' || item?.type === 'audio';
  if (!item || (!timed && item.type !== 'pdf')) throw new Error('seedSessions: the item must be a PDF, a video or an audio in the library');
  if (timed && citationsPerAnswer > 0) throw new Error('seedSessions: a video or an audio has no pages to cite');
  const pages = Array.from({ length: citationsPerAnswer }, (_, p) => p);
  const verified = pages.map((p) => ({ kind: 'page' as const, key: 'A' as const, revisionId: item.revisionId, pageIndex: p, para: null, chunkId: null, label: mainStrings.tutor.pageLabel(p + 1) }));
  const materials = (input.materials ?? []).map((id) => {
    const m = deps.repo.getItem(id);
    if (!m) throw new Error('seedSessions: a material must be an item in the library');
    return { itemId: id, title: m.title };
  });
  const base = input.startedAt === undefined ? Date.now() : Date.parse(input.startedAt);
  if (!Number.isFinite(base)) throw new Error('seedSessions: startedAt is an ISO time');
  let tick = 0;
  const at = () => new Date(base + tick++).toISOString();
  return deps.db.transaction(() => {
    const conversationIds: string[] = [];
    for (let s = 0; s < sessions; s += 1) {
      let conversationId: string | null = null;
      for (let k = 0; k < messagesPerSession / 2; k += 1) {
        const b = deps.conversations.beginTurn({
          conversationId, itemId: item.id, revisionId: item.revisionId, agent: input.agent ?? 'fake', openedAt: timed ? { kind: 'time', ms: 0 } : { kind: 'page', pageIndex: 0 },
          materials: k === 0 ? materials : [],
          user: { kind: 'question', text: [(k === 0 ? input.questions?.[s] : undefined) ?? `Seeded question ${k + 1} of session ${s + 1}`, ...(k === 0 && input.searchable?.[s] !== undefined ? [input.searchable[s]!] : [])].join('\n'),
            sent: { selection: 0, replayedTurns: 0, preamble: k === 0, materials: 1 + materials.length }, passages: [] },
          now: at(),
        });
        conversationId = b.conversationId;
        const text = [`Seeded answer ${k + 1} of session ${s + 1}.`, ...pages.map((p) => `Page ${p + 1} says so ${citeToken(p)}.`)].join(' ');
        deps.conversations.finishTurn(b.tutorMessageId, { status: 'complete', text, stopReason: 'end_turn', errorCode: null, verified }, at());
      }
      conversationIds.push(conversationId!);
    }
    return { conversationIds };
  })();
}

export interface AnnotationHookDeps extends AnnotationSeedDeps {
  db: Db;
  annotations: Pick<AnnotationsRepository, 'apply' | 'withDeleted'>;
}
export interface SeedAnnotationsInput {
  itemId: string;
  /** PDF: highlights, notes and pen strokes, on pages `i % pages` (a quad of their own on each). */
  highlights?: number;
  notes?: number;
  ink?: { strokes: number; points: number };
  /** Video or audio: memos spread evenly over `durationMs`. */
  memos?: number;
  /** The pages the PDF's notes go round (10 by default). */
  pages?: number;
  /** The length of the recording the memos are spread over (10 minutes by default; main does not read it from the file). */
  durationMs?: number;
}
export interface AnnotationSeedDeps {
  repo: Pick<LibraryRepository, 'getItem'>;
  annotations: Pick<AnnotationsRepository, 'apply'>;
}
const SEED_BATCH = 500;

/**
 * The annotations fixture (spec 16; the performance and limit cases): real anchors on the item's original revision, written through the
 * repository 500 operations to a transaction, so every rule it keeps holds for them too. E2E only.
 */
export function seedAnnotations(deps: AnnotationSeedDeps, input: SeedAnnotationsInput): { ids: string[] } {
  const whole = (name: string, n: number | undefined, min = 0): number => {
    if (n === undefined) return min;
    if (!Number.isInteger(n) || n < min) throw new Error(`seedAnnotations: ${name} is a whole number of ${min} or more`);
    return n;
  };
  const highlights = whole('highlights', input.highlights);
  const notes = whole('notes', input.notes);
  const strokes = whole('ink.strokes', input.ink?.strokes);
  const strokePoints = input.ink ? whole('ink.points', input.ink.points, 2) : 0;
  const memos = whole('memos', input.memos);
  const pages = whole('pages', input.pages ?? 10, 1);
  const durationMs = whole('durationMs', input.durationMs ?? 600_000, 1);
  const item = deps.repo.getItem(input.itemId);
  if (!item) throw new Error('seedAnnotations: no such item');
  const timed = item.type === 'video' || item.type === 'audio';
  if (item.type !== 'pdf' && !timed) throw new Error('seedAnnotations: the item must be a pdf, a video or an audio');
  if (timed && highlights + notes + strokes > 0) throw new Error('seedAnnotations: highlights, notes and ink go on a pdf');
  if (!timed && memos > 0) throw new Error('seedAnnotations: memos go on a video or an audio');
  const colorOf = (i: number) => ((i % 8) + 1) as AnnotationColor;
  const ops: AnnotationOp[] = [];
  const quadAt = (i: number): [number, number, number, number, number, number, number, number] => {
    const x = 50 + (i % 5) * 100;
    const y = 80 + (Math.floor(i / 5) % 30) * 20;
    return [x, y, x + 90, y, x, y + 12, x + 90, y + 12];
  };
  const pdf = (i: number, precision: 'span' | 'region', text?: string): SourceAnchor => ({
    kind: 'pdf', revisionId: item.revisionId, precision, pageIndex: i % pages, quads: [quadAt(i)], coordinateSpace: 'pdf-user-space',
    ...(text === undefined ? {} : { text: { quote: { exact: text, prefix: '', suffix: '' } } }),
  }) as SourceAnchor;
  const add = (type: 'highlight' | 'note' | 'ink' | 'memo', i: number, anchor: SourceAnchor, body: unknown) =>
    ops.push({ op: 'create', annotation: { id: newId(), type, color: colorOf(i), anchor, body } });
  for (let i = 0; i < highlights; i += 1) add('highlight', i, pdf(i, 'span', `seed highlight ${i}`), { comment: '' });
  for (let i = 0; i < notes; i += 1) add('note', i, pdf(i, 'region'), { text: `seed note ${i}` });
  for (let i = 0; i < strokes; i += 1) {
    const points = Array.from({ length: strokePoints * 2 }, (_, k) => (k % 2 === 0 ? 50 + (k / 2) % 90 : 80 + (i % 30) * 20 + ((k / 2) % 12)));
    add('ink', i, pdf(i, 'region'), { size: 2, points });
  }
  for (let i = 0; i < memos; i += 1) {
    const atMs = Math.floor((i * durationMs) / memos);
    add('memo', i, { kind: item.type as 'video' | 'audio', revisionId: item.revisionId, startMs: atMs, endMs: atMs } as SourceAnchor, { text: `seed memo ${i}` });
  }
  const now = nowIso();
  for (let from = 0; from < ops.length; from += SEED_BATCH) deps.annotations.apply(item.id, newId(), ops.slice(from, from + SEED_BATCH), now);
  return { ids: ops.map((o) => (o.op === 'create' ? o.annotation.id : o.id)) };
}

export interface FillFrameCardInput {
  itemId: string;
  cardId: string;
  /** How many strokes the card holds afterwards (200, the card's limit, by default: a full card). */
  strokes?: number;
  /** The points of each stroke (2 by default; 4,000 each of 4 strokes is the 16,000-point limit). */
  points?: number;
}
export interface FillCardDeps {
  annotations: Pick<AnnotationsRepository, 'apply' | 'withDeleted'>;
}

/**
 * A still-frame card at its room (spec 10.3's limits; E2E only): the strokes of a card made in the app are replaced through the repository, in one update that keeps
 * the card's words, so the next stroke drawn on it meets the limit. The page reads the card again (`reload`) to see it.
 */
export function fillFrameCard(deps: FillCardDeps, input: FillFrameCardInput): { ids: string[] } {
  const count = input.strokes ?? 200;
  const each = input.points ?? 2;
  if (!Number.isInteger(count) || count < 0 || count > 200) throw new Error('fillFrameCard: strokes is a whole number of 0 to 200');
  if (!Number.isInteger(each) || each < 2 || each > 4_000) throw new Error('fillFrameCard: points is a whole number of 2 to 4000');
  const card = deps.annotations.withDeleted(input.itemId).annotations.find((a) => a.id === input.cardId && a.type === 'frame' && a.deletedAt === null);
  if (!card) throw new Error('fillFrameCard: no such card');
  const strokes = Array.from({ length: count }, (_, i) => ({
    color: ((i % 8) + 1) as AnnotationColor,
    size: 2 as const,
    points: Array.from({ length: each * 2 }, (_v, k) => (k % 2 === 0 ? ((k / 2) % 100) / 100 : Math.round((((i % 100) + ((k / 2) % 2)) / 101) * 1_000) / 1_000)),
  }));
  const body = { text: (card.body as { text: string }).text, strokes };
  deps.annotations.apply(input.itemId, newId(), [{ op: 'update', id: card.id, expectedVersion: card.version, body }], nowIso());
  return { ids: [card.id] };
}

/** The fake agents' log (LEARN_FAKE_AGENT_LOG): one entry a line; a line still being written is left for the next read. */
export function readFakeLog(file: string): FakeLogEntry[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  return text.split('\n').slice(0, -1).filter((l) => l !== '').map((l) => JSON.parse(l) as FakeLogEntry);
}

/** What the tutor hooks reach (index.ts, E2E only, once the library is open). */
export interface TutorHooksDeps {
  service: Pick<TutorService, 'setTimeouts' | 'processes' | 'resetProcessMax' | 'killAgent' | 'failNextAgents'>;
  /** The script the next fake start runs; a fake that is not answering is closed, one still starting once it is ready (closeFakeAhead). */
  setFakeScript(name: FakeScript): Promise<void>;
  fakeLog(): FakeLogEntry[];
  setNetwork(mode: 'online' | 'offline' | null): void;
  /** The nonce of every ACP scope opened from now; null: random again. */
  setNonce(nonce: string | null): void;
  sessions(): Pick<ConversationsRepository, 'toolReads' | 'materials'>;
  images(): Pick<ConversationsRepository, 'messageImage'>;
  /** seedSessions in the open library, announced once. */
  seed(input: SeedSessionsInput): { conversationIds: string[] };
  /** A tool record written on an answer, and its session announced (the thread is read again where it is shown). */
  seedToolRead(messageId: string, read: ToolReadInput): void;
}

export interface LearnTestHooks {
  /** Every annotation of an item, the deleted ones too, with its operation id and the time it was deleted (null: live). */
  annotations(itemId: string): Array<AnnotationRecord & { operationId: string; deletedAt: string | null }>;
  /** A frame's stored picture: its sha256, size and byte count (not the bytes), or null. */
  annotationImage(id: string): { sha256: string; width: number; height: number; bytes: number } | null;
  /** The text rows the body search reads, for the item's annotations. */
  annotationTexts(itemId: string): Array<{ annotationId: string; text: string }>;
  /** The item's cards, the deleted too. */
  cards(itemId: string): Array<CardRecord & { operationId: string; deletedAt: string | null }>;
  /** How many annotations:apply calls have committed and how many have failed since launch (main's own count, not the page's chip). */
  annotationSaves(): { ok: number; failed: number };
  /** The next `n` annotations:apply calls fail as SQLite fails (a full disk, a read-only library, any other I/O error); 0 ends it. */
  failAnnotationSaves(input: { n: number; code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL' }): void;
  /** Seed-only: annotations on an item's original revision through the repository, 500 to a transaction (see seedAnnotations). */
  seedAnnotations(input: SeedAnnotationsInput): { ids: string[] };
  /** Seed-only: a card made in the app gets 200 strokes (or the given), so the next one drawn meets the card's limit (see fillFrameCard). */
  fillFrameCard(input: FillFrameCardInput): { ids: string[] };
  /** How many cue texts are stored for an item's subtitle files, or for one file content. */
  cueTextCount(input: { itemId: string } | { sha256: string }): number;
  /** The subtitle assets in the library: how many items link each, and whether its managed copy is on disk. */
  subtitleAssets(): Array<{ id: string; sha256: string; links: number; file: boolean }>;
  /** Returns how many items were added. */
  seedItems(input: SeedItemsInput): number;
  /** Seed-only: the organise fixture over items that exist (E2E, one transaction). */
  seedOrganize(input: SeedOrganizeInput): SeedOrganizeResult;
  /** Calls of these IPC channels wait `ms` before they run from now on (ipc/register.ts heldBack); 0 runs them at once again. */
  holdReplies(input: { channels: string[]; ms: number }): void;
  /** From now on every import commit fails as SQLite fails on a full disk or a read-only library; null ends it (stageCommitFailures). */
  failImportCommits(input: { code: StagedSqliteError | null }): void;
  /** Holds the next file of an import at that point (createImportPause); null calls it off. */
  importPause(input: { at: ImportPausePoint | null }): void;
  importResume(): void;
  importWaiting(): ImportPausePoint | null;
  /** Puts files in the import queue as the main window's import does, before any page can. */
  enqueueImport(input: { paths: string[]; mode?: StorageMode; collectionId?: string | null }): number;
  importQueueState(): ImportQueueState;
  /** Every import run's report since launch, oldest first. */
  importReports(): ImportReport[];
  /**
   * Holds the work line with a job of this kind until releaseJob, so an import put in meanwhile waits behind it (its
   * toast says 앞의 작업을 기다리는 중) before backups and restores exist. Quitting stops it like theirs.
   */
  holdJob(input: { kind: Exclude<JobKind, 'import'> }): void;
  releaseJob(): void;
  /**
   * The next backup holds its first copy once it is written, before it is read back (spec 8.1), until backupResume — so a
   * test sees its toast, presses its 취소, or changes the copy under it. `null` lifts it.
   */
  backupPause(input: { at: 'afterCopy' | null }): void;
  backupResume(): void;
  /** The held copy's path inside the backup being made, or null. */
  backupWaiting(): string | null;
  backupState(): JobProgress;
  /**
   * The next restore holds its first copy once written, before it is read back (spec 9.2), until restoreResume — so a
   * test sees its toast, presses its 취소, or quits while it runs. `null` lifts it.
   */
  restorePause(input: { at: 'afterCopy' | null }): void;
  restoreResume(): void;
  /** The held copy's path inside the library being made, or null. */
  restoreWaiting(): string | null;
  restoreState(): JobProgress;
  /** Items with a file each (seedAssets): copies in the library, the rows from `linkedFrom` on linked to files in `linkedDir`. */
  seedAssets(input: SeedAssetsInput): SeedAssetsResult;
  /** One import's flushes, `files` times, with the importer's own fsyncFile and fsyncDir (Q-2c's cost line). */
  fsyncProbe(input: FsyncProbeInput): Promise<FsyncProbeResult>;
  /** The newest library check and what the startup check did about the automatic sheet ('pending' until it decided). */
  libraryCheck(): { check: LibraryCheck | null; auto: AutoOutcome | 'pending' };
  /** A fresh check, then recovery:show to the main window: the automatic sheet again (the tour, after it sized the window). */
  requestLibraryCheck(): Promise<void>;
  /** Reads one PDF's body text through the app's worker and returns what it sent; nothing is written to the library. */
  extractFile(input: { file: string; startPage?: number; limits?: Partial<ExtractLimits> }): Promise<{
    outcome: ExtractOutcome;
    opened: number | null;
    outline: { total: number; entries: Array<{ title: string; depth: number; pageIndex: number | null }> } | null;
    batches: Array<{ from: number; texts: string[]; paras: Array<Array<[number, number]>> }>;
  }>;
  /** PDF items with their body text already stored: `docs` × `pages` pages of `chars` characters, finished jobs. */
  seedBodyText(input: SeedBodyTextInput): { itemIds: string[]; sha256: string[] };
  /** Video items with a subtitle track of `cuesEach` cues each, written to the tables with no files. */
  seedCues(input: SeedCuesInput): { itemIds: string[] };
  /** The body-text scheduler starts paused under E2E: 'resume' runs it after its usual delay, 'now' without the delay (the startup check is still waited for). */
  textExtraction(mode: 'pause' | 'resume' | 'now'): void;
  /** Resolves when no PDF outside the trash has a queued job and nothing runs. */
  textIdle(): Promise<void>;
  /** How many pages of text are stored for an item's file, or for a file content. */
  pageTextCount(input: { itemId: string } | { sha256: string }): number;
  textJobs(): ReturnType<TextRepository['jobs']>;
  /** The page's paragraphs with their text; none until the file's v2 job is done. */
  paragraphs(input: { sha256: string; pageIndex: number }): Array<{ index: number; from: number; to: number; text: string }>;
  /** What the extractor found for a file; null before a v2 run opened it. */
  extractedDoc(sha256: string): { pageCount: number; outlineTotal: number; extractor: string } | null;
  /** A library as v1 left it: this file's v2 job becomes a v1 job, its paragraphs and extracted_docs row go, and a new v2 job is queued as the startup's backfill would. */
  textAsV1(sha256: string): void;
  /** Holds the write of the next batch once a job has written `afterPages` pages or more; null lets go and forgets. */
  textHold(input: { afterPages: number | null }): void;
  textHeld(): boolean;
  textStats(): ReturnType<TextScheduler['stats']>;
  /** What the scheduler waits for and did last, and main's steps its first start waits on (codes only). */
  textState(): { scheduler: TextSchedulerState; main: TextMainState | null };
  /** Sets how the fake translation engine answers (E2E always runs on it). */
  translationFake(mode: FakeMode): void;
  /** How many requests the fake translation engine has taken since launch (a cache hit or a refusal takes none). */
  translationCalls(): number;
  /** What the test's translation host took and refused (only when the app runs the real engine over it, LEARN_TRANSLATION_NET=intercept). */
  translationNet(): { requests: RecordedRequest[]; refused: string[] };
  /**
   * The script the next fake agent start runs (answer until set); a fake that is not answering is closed — one still starting once it is
   * ready — so none answers with an old one. Resolves when none is left.
   */
  tutorFakeScript(name: FakeScript): Promise<void>;
  /** Everything the fake agents of this run logged (<userData>/fake-agent.log), oldest first. */
  tutorFakeLog(): FakeLogEntry[];
  /** The network as the tutor sees it from now; null: Electron's net.isOnline() again. */
  tutorNetwork(mode: 'online' | 'offline' | null): void;
  /** Every ACP scope opened after this carries `nonce` (12 lowercase hex digits) in its instructions; null: random again. */
  tutorNonce(nonce: string | null): void;
  /** Shorter turn limits and idle close, for the timing tests. */
  tutorTimeouts(input: Partial<{ firstUpdateMs: number; betweenMs: number; idleMs: number }>): void;
  /** The live agent processes (0 or 1) and the most at once since launch, or since `resetMax` (which goes first). */
  tutorProcesses(input?: { resetMax?: true }): { count: number; max: number; conversationIds: Array<string | null> };
  /** SIGKILL to the agent's group now, as a crash mid-answer. */
  tutorKillAgent(): void;
  /** The next `n` tutor:agents calls fail (a detection that threw). */
  tutorFailAgents(n: number): void;
  /** Finished sessions of one PDF (seedSessions), announced once. */
  seedSessions(input: SeedSessionsInput): { conversationIds: string[] };
  /** The tool reads recorded on an answer, in order. */
  toolReads(messageId: string): Array<ToolReadInput & { seq: number }>;
  /** E2E and scenes only: a tool record on an answer (a fifth proposal's budget chip — the fake agent proposes four at most), its session announced. */
  seedToolRead(messageId: string, read: ToolReadInput): void;
  /** The proposals stored on an answer as they are (the row, not the view), in ordinal order. */
  proposals(messageId: string): Array<{
    ordinal: number; kind: ProposalKind; materialKey: MaterialKey; anchorId: string | null; anchorPrecision: string | null;
    label: string; place: StoredProposalPlace; body: ProposalBody; state: ProposalState; annotationId: string | null; cardId: string | null; decidedAt: string | null;
  }>;
  /** Whether the library holds an anchor row of that id (a proposal's place swept with its session — spec 14.3, P-8). */
  anchorExists(id: string): boolean;
  /** The picture a message carried at a passage's number, as what main stored of it (never its bytes), or null. */
  messageImage(input: { messageId: string; ordinal: number }): { sha256: string; width: number; height: number; bytes: number } | null;
  /** Every material row of a session with its state now (active, removed, trashed, purged). */
  sessionMaterials(conversationId: string): SessionMaterial[];
  /** A stored page whose text no longer matches its PDF (the highlight's fallback test): the text is replaced, its paragraph rows kept. */
  replacePageText(input: { sha256: string; pageIndex: number; text: string }): void;
  /** The main window's video stage, its full screen, and whether a full-screen change is in flight (video-stage.ts). */
  stageState(): StageHookState;
}

export interface StageHookState {
  stage: boolean;
  fullScreen: boolean;
  pending: boolean;
}

/** Main's side of the body-text scheduler's first start (textState): what it waits on, as main saw it. */
export interface TextMainState {
  /** The main window's first idle, step by step; null before it came. */
  firstIdle: FirstIdleReport | null;
  /** The startup check's perf marks (epoch ms, 0 = not reached): checkEnd stays 0 when the check threw. */
  checkStart: number;
  checkEnd: number;
  /** What the startup check did about the automatic sheet ('pending' until it decided). */
  auto: AutoOutcome | 'pending';
  /** The work line's running job, and the import queue's state. */
  lane: JobKind | null;
  imports: ImportQueueState['state'];
}

/**
 * E2E only (index.ts installs it when isE2E): `globalThis.__learnTest`, which tests call through app.evaluate. One
 * libraryChanged{import} for the whole batch, without ids: the renderer reads the list once.
 */
export function installTestHooks(deps: {
  repo(): SeedRepo;
  /** The repository whose import commit failImportCommits wraps (the live library's). */
  importCommits(): Pick<LibraryRepository, 'insertImported'>;
  /** The import queue and the importer it runs (unit tests that do not need them leave this out). */
  imports?: {
    importer(): Pick<Importer, 'setHooks'>;
    queue: Pick<ImportQueue, 'enqueue' | 'state' | 'onFinished'>;
    /** The main window's webContents id, the owner of what a test puts in; null while it is not open. */
    mainWindowId(): number | null;
    /** The work line holdJob takes (unit tests that do not hold it leave it out). */
    lane?: Pick<JobLane, 'run'>;
  };
  /** The backup job (backupPause and its kin; tests that do not use them leave it out). */
  backup?: Pick<BackupJob<unknown>, 'setHooks' | 'state'>;
  /** The restore job (restorePause and its kin; tests that do not use them leave it out). */
  restore?: Pick<RestoreJob<unknown>, 'setHooks' | 'state'>;
  /** The open library seedAssets writes into (index.ts); absent in tests that do not seed files. */
  seedFiles?: () => SeedAssetsDeps;
  /** The library check (index.ts); absent in tests that do not use it. */
  check?: { state(): { check: LibraryCheck | null; auto: AutoOutcome | 'pending' }; request(): Promise<void> };
  /** The body-text extractor and the folder of pdf.js's data it reads (index.ts); absent in tests that do not extract. */
  text?: {
    extractor: TextExtractor;
    assetsDir: string;
    /** The scheduler (null while the library is not open) and the library's text repository. */
    scheduler?(): TextScheduler | null;
    repo?(): TextRepository;
    /** The sha256 of an item's original file, or null. */
    shaOf?(itemId: string): string | null;
    /** Main's steps the scheduler's first start waits on (textState). */
    main?(): TextMainState;
  };
  /** The fake translation engine (index.ts, E2E only). */
  translation?: { setMode(mode: FakeMode): void; calls(): number };
  /** The test's translation host (index.ts, E2E with LEARN_TRANSLATION_NET=intercept only). */
  translationNet?: Pick<TranslationNetIntercept, 'requests' | 'refused'>;
  organize(): OrganizeSeedDeps;
  broadcast(name: 'libraryChanged', payload: LearnEventMap['libraryChanged']): void;
  /** The tutor (index.ts, once the library is open); absent in tests that do not use it. */
  tutor?: TutorHooksDeps;
  /** The main window's stage (index.ts); absent in tests that do not use it. */
  stage?: () => StageHookState;
  /** The open library's annotations (index.ts); absent in tests that do not use them. */
  annotations?: () => AnnotationHookDeps;
  /** The open library's subtitles (index.ts); absent in tests that do not use them. */
  subtitles?: () => { db: Db; subtitles: Pick<SubtitlesRepository, 'cueTextCount'>; layout: LibraryLayout };
}): void {
  // The IPC call counter (ipc/register.ts countCall): a test reads which channels a change called.
  (globalThis as { __learnIpcCalls?: Record<string, number> }).__learnIpcCalls = {};
  // How long each channel's calls are held back (ipc/register.ts heldBack): a test makes main slow.
  // How many saves main committed or refused (ipc/annotations.ts countSave): annotationSaves reads it.
  const saves = { ok: 0, failed: 0 };
  (globalThis as { __learnAnnotationSaves?: typeof saves }).__learnAnnotationSaves = saves;
  const delays: Record<string, number> = {};
  (globalThis as { __learnIpcDelays?: Record<string, number> }).__learnIpcDelays = delays;
  let stage: ((code: StagedSqliteError | null) => void) | null = null;
  const pause = createImportPause();
  const reports: ImportReport[] = [];
  const imports = deps.imports;
  if (imports) {
    try {
      imports.importer().setHooks(pause.hooks);
    } catch {
      // No library is open (the fatal screen): there is no import to hold.
    }
    imports.queue.onFinished((report) => reports.push(report));
  }
  const queue = () => {
    if (!imports) throw new Error('installTestHooks: no import queue');
    return imports;
  };
  const textScheduler = (): TextScheduler => {
    const s = deps.text?.scheduler?.();
    if (!s) throw new Error('text hooks: no body-text scheduler');
    return s;
  };
  const textRepo = (): TextRepository => {
    if (!deps.text?.repo) throw new Error('text hooks: no text repository');
    return deps.text.repo();
  };
  let heldJob: (() => void) | null = null;
  let backupHeld: { file: string; go: () => void } | null = null;
  const backupJob = (): NonNullable<typeof deps.backup> => {
    if (!deps.backup) throw new Error('backup hooks: no backup job');
    return deps.backup;
  };
  let restoreHeld: { file: string; go: () => void } | null = null;
  const restoreJob = (): NonNullable<typeof deps.restore> => {
    if (!deps.restore) throw new Error('restore hooks: no restore job');
    return deps.restore;
  };
  const subtitlesOf = (hook: string): NonNullable<ReturnType<NonNullable<typeof deps.subtitles>>> => {
    if (!deps.subtitles) throw new Error(`${hook}: no subtitles (the library is not open)`);
    return deps.subtitles();
  };
  const annotationsOf = (hook: string): AnnotationHookDeps => {
    if (!deps.annotations) throw new Error(`${hook}: no annotations (the library is not open)`);
    return deps.annotations();
  };
  const tutor = (hook: string): TutorHooksDeps => {
    if (!deps.tutor) throw new Error(`${hook}: no tutor (the library is not open)`);
    return deps.tutor;
  };
  (globalThis as { __learnTest?: LearnTestHooks }).__learnTest = {
    annotations: (itemId) => annotationsOf('annotations').annotations.withDeleted(itemId).annotations,
    annotationImage(id) {
      const row = annotationsOf('annotationImage').db.prepare('SELECT sha256, width, height, length(bytes) AS bytes FROM annotation_images WHERE annotation_id = ?').get(id) as { sha256: string; width: number; height: number; bytes: number } | undefined;
      return row ?? null;
    },
    annotationTexts: (itemId) =>
      annotationsOf('annotationTexts').db.prepare('SELECT t.annotation_id AS annotationId, t.text FROM annotation_texts t JOIN annotations n ON n.id = t.annotation_id WHERE n.item_id = ? ORDER BY n.rowid').all(itemId) as Array<{ annotationId: string; text: string }>,
    cards: (itemId) => annotationsOf('cards').annotations.withDeleted(itemId).cards,
    annotationSaves: () => ({ ...saves }),
    failAnnotationSaves({ n, code }) {
      if (!Number.isInteger(n) || n < 0) throw new Error('failAnnotationSaves: n is a whole number of 0 or more');
      if (code !== 'DISK_FULL' && code !== 'PERMISSION_DENIED' && code !== 'INTERNAL') throw new Error('failAnnotationSaves: code is DISK_FULL, PERMISSION_DENIED or INTERNAL');
      (globalThis as { __learnAnnotationFails?: unknown }).__learnAnnotationFails = { n, code };
    },
    seedAnnotations: (input) => seedAnnotations(annotationsOf('seedAnnotations'), input),
    fillFrameCard: (input) => fillFrameCard(annotationsOf('fillFrameCard'), input),
    cueTextCount: (input) => subtitlesOf('cueTextCount').subtitles.cueTextCount(input),
    subtitleAssets() {
      const { db, layout } = subtitlesOf('subtitleAssets');
      const rows = db
        .prepare(
          `SELECT a.id, a.sha256, a.relative_path AS relativePath,
                  (SELECT COUNT(*) FROM item_assets ia WHERE ia.asset_id = a.id) AS links
           FROM assets a WHERE a.mime IN (?, ?) ORDER BY a.created_at, a.id`,
        )
        .all(...Object.values(SUBTITLE_MIMES)) as Array<{ id: string; sha256: string; relativePath: string | null; links: number }>;
      // A linked row has no managed copy; subtitles are always managed, so the path is the library's.
      return rows.map((r) => ({ id: r.id, sha256: r.sha256, links: r.links, file: r.relativePath !== null && fs.existsSync(path.join(layout.root, ...r.relativePath.split('/'))) }));
    },
    seedItems(input) {
      const ids = seedItems(deps.repo(), input);
      deps.broadcast('libraryChanged', { reason: 'import' });
      return ids.length;
    },
    seedOrganize(input) {
      const out = seedOrganize(deps.organize(), input);
      deps.broadcast('libraryChanged', { reason: 'import' });
      return out;
    },
    holdReplies({ channels, ms }) {
      for (const channel of channels) {
        if (ms > 0) delays[channel] = ms;
        else delete delays[channel];
      }
    },
    failImportCommits({ code }) {
      stage ??= stageCommitFailures(deps.importCommits());
      stage(code);
    },
    async extractFile({ file, startPage = 0, limits }) {
      if (!deps.text) throw new Error('extractFile: no extractor');
      const batches: Array<{ from: number; texts: string[]; paras: Array<Array<[number, number]>> }> = [];
      let opened: number | null = null;
      let outline: { total: number; entries: Array<{ title: string; depth: number; pageIndex: number | null }> } | null = null;
      const outcome = await deps.text.extractor.run(
        { jobId: newId(), file, startPage, limits: { ...TEXT_LIMITS_FOR_HOOK, ...limits }, assetsDir: deps.text.assetsDir },
        {
          opened: (pages) => {
            opened = pages;
          },
          outline: (o) => {
            outline = o;
          },
          pages: (from, texts, paras) => {
            batches.push({ from, texts, paras });
            return true;
          },
        },
      );
      return { outcome, opened, outline, batches };
    },
    seedBodyText(input) {
      if (!deps.seedFiles) throw new Error('seedBodyText: no library to seed');
      const out = seedBodyText(deps.seedFiles(), input);
      deps.broadcast('libraryChanged', { reason: 'import' });
      return out;
    },
    seedCues(input) {
      if (!deps.seedFiles) throw new Error('seedCues: no library to seed');
      const out = seedCues(deps.seedFiles(), input);
      deps.broadcast('libraryChanged', { reason: 'import' });
      return out;
    },
    textExtraction: (mode) => textScheduler().control(mode),
    textIdle: () => textScheduler().idle(),
    pageTextCount(input) {
      const sha256 = 'sha256' in input ? input.sha256 : deps.text?.shaOf?.(input.itemId);
      if (!sha256) throw new Error('pageTextCount: unknown item');
      return textRepo().pageCount(sha256);
    },
    textJobs: () => textRepo().jobs(),
    paragraphs({ sha256, pageIndex }) {
      const text = textRepo().pages(sha256, pageIndex, pageIndex)[0]?.text ?? '';
      return textRepo().paragraphs(sha256, pageIndex).map((p) => ({ index: p.index, from: p.from, to: p.to, text: text.slice(p.from, p.to) }));
    },
    extractedDoc(sha256) {
      if (!deps.seedFiles) throw new Error('extractedDoc: no library');
      const r = deps.seedFiles().db.prepare('SELECT page_count, outline_total, extractor FROM extracted_docs WHERE sha256 = ?').get(sha256) as
        | { page_count: number; outline_total: number; extractor: string }
        | undefined;
      return r ? { pageCount: r.page_count, outlineTotal: r.outline_total, extractor: r.extractor } : null;
    },
    textAsV1(sha256) {
      if (!deps.seedFiles) throw new Error('textAsV1: no library');
      const { db } = deps.seedFiles();
      db.transaction(() => {
        db.prepare('DELETE FROM jobs WHERE dedupe_key = ?').run(extractKey(sha256, PDF_TEXT_EXTRACTOR_V1));
        db.prepare('UPDATE jobs SET dedupe_key = ? WHERE dedupe_key = ?').run(extractKey(sha256, PDF_TEXT_EXTRACTOR_V1), extractKey(sha256));
        db.prepare('DELETE FROM extracted_chunks WHERE sha256 = ?').run(sha256);
        db.prepare('DELETE FROM extracted_docs WHERE sha256 = ?').run(sha256);
      })();
      // The startup's backfill, run now: the file gets the v2 job the next textExtraction('now') takes.
      textRepo().backfill(nowIso());
    },
    textHold: ({ afterPages }) => textScheduler().hold(afterPages),
    textHeld: () => textScheduler().held(),
    textStats: () => textScheduler().stats(),
    textState: () => ({ scheduler: textScheduler().state(), main: deps.text?.main?.() ?? null }),
    importPause: ({ at }) => pause.pause(at),
    importResume: () => pause.resume(),
    importWaiting: () => pause.waiting(),
    enqueueImport({ paths, mode = 'managed', collectionId = null }) {
      const q = queue();
      const owner = q.mainWindowId();
      if (owner === null) throw new Error('enqueueImport: no main window');
      return q.queue.enqueue({ paths, mode, collectionId, owner });
    },
    importQueueState: () => queue().queue.state(),
    importReports: () => [...reports],
    holdJob({ kind }) {
      const lane = queue().lane;
      if (!lane) throw new Error('holdJob: no work line');
      if (heldJob) throw new Error('holdJob: a job is held already');
      let release = (): void => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      heldJob = release;
      void lane
        .run(kind, (signal) => {
          signal.addEventListener('abort', () => release(), { once: true });
          return held;
        })
        .catch(() => {})
        .finally(() => {
          if (heldJob === release) heldJob = null;
        });
    },
    releaseJob() {
      const go = heldJob;
      heldJob = null;
      go?.();
    },
    backupPause({ at }) {
      if (at === null) {
        backupJob().setHooks(undefined);
        return;
      }
      let armed = true;
      backupJob().setHooks({
        afterCopy: (file) => {
          if (!armed) return undefined;
          armed = false; // once: the copies after it pass
          return new Promise<void>((resolve) => {
            backupHeld = { file, go: resolve };
          });
        },
      });
    },
    backupResume() {
      const held = backupHeld;
      backupHeld = null;
      held?.go();
    },
    backupWaiting: () => backupHeld?.file ?? null,
    backupState: () => backupJob().state(),
    restorePause({ at }) {
      if (at === null) {
        restoreJob().setHooks(undefined);
        return;
      }
      let armed = true;
      restoreJob().setHooks({
        afterCopy: (file) => {
          if (!armed) return undefined;
          armed = false; // once: the copies after it pass
          return new Promise<void>((resolve) => {
            restoreHeld = { file, go: resolve };
          });
        },
      });
    },
    restoreResume() {
      const held = restoreHeld;
      restoreHeld = null;
      held?.go();
    },
    restoreWaiting: () => restoreHeld?.file ?? null,
    restoreState: () => restoreJob().state(),
    seedAssets(input) {
      if (!deps.seedFiles) throw new Error('seedAssets: no library to seed');
      const out = seedAssets(deps.seedFiles(), input);
      deps.broadcast('libraryChanged', { reason: 'import' });
      return out;
    },
    fsyncProbe: (input) => fsyncProbe(input),
    libraryCheck() {
      if (!deps.check) throw new Error('libraryCheck: no library check');
      return deps.check.state();
    },
    translationFake(mode) {
      if (!deps.translation) throw new Error('translationFake: no fake engine');
      deps.translation.setMode(mode);
    },
    translationCalls() {
      if (!deps.translation) throw new Error('translationCalls: no fake engine');
      return deps.translation.calls();
    },
    translationNet() {
      if (!deps.translationNet) throw new Error('translationNet: the app does not run on the test host');
      return { requests: [...deps.translationNet.requests()], refused: [...deps.translationNet.refused()] };
    },
    async requestLibraryCheck() {
      if (!deps.check) throw new Error('requestLibraryCheck: no library check');
      await deps.check.request();
    },
    tutorFakeScript: (name) => tutor('tutorFakeScript').setFakeScript(name),
    tutorFakeLog: () => tutor('tutorFakeLog').fakeLog(),
    tutorNetwork: (mode) => tutor('tutorNetwork').setNetwork(mode),
    tutorNonce(nonce) {
      if (nonce !== null && !/^[0-9a-f]{12}$/.test(nonce)) throw new Error('tutorNonce: 12 lowercase hex digits or null');
      tutor('tutorNonce').setNonce(nonce);
    },
    tutorTimeouts: (input) => tutor('tutorTimeouts').service.setTimeouts(input),
    tutorProcesses(input) {
      const t = tutor('tutorProcesses');
      if (input?.resetMax) t.service.resetProcessMax();
      return t.service.processes();
    },
    tutorKillAgent: () => tutor('tutorKillAgent').service.killAgent(),
    tutorFailAgents: (n) => tutor('tutorFailAgents').service.failNextAgents(n),
    seedSessions: (input) => tutor('seedSessions').seed(input),
    toolReads: (messageId) => tutor('toolReads').sessions().toolReads(messageId),
    seedToolRead: (messageId, read) => tutor('seedToolRead').seedToolRead(messageId, read),
    proposals(messageId) {
      if (!deps.seedFiles) throw new Error('proposals: no library');
      const rows = deps.seedFiles().db.prepare(`SELECT p.ordinal, p.kind, p.material_key, p.anchor_id, a.precision, p.label, p.place_json, p.body_json, p.state, p.annotation_id, p.card_id, p.decided_at
        FROM message_proposals p LEFT JOIN anchors a ON a.id = p.anchor_id WHERE p.message_id = ? ORDER BY p.ordinal`).all(messageId) as Array<{
        ordinal: number; kind: ProposalKind; material_key: MaterialKey; anchor_id: string | null; precision: string | null; label: string; place_json: string; body_json: string;
        state: ProposalState; annotation_id: string | null; card_id: string | null; decided_at: string | null;
      }>;
      return rows.map((r) => ({
        ordinal: r.ordinal, kind: r.kind, materialKey: r.material_key, anchorId: r.anchor_id, anchorPrecision: r.precision, label: r.label, place: JSON.parse(r.place_json) as StoredProposalPlace,
        body: JSON.parse(r.body_json) as ProposalBody, state: r.state, annotationId: r.annotation_id, cardId: r.card_id, decidedAt: r.decided_at,
      }));
    },
    anchorExists(id) {
      if (!deps.seedFiles) throw new Error('anchorExists: no library');
      return deps.seedFiles().db.prepare('SELECT 1 FROM anchors WHERE id = ?').get(id) !== undefined;
    },
    messageImage({ messageId, ordinal }) {
      const image = tutor('messageImage').images().messageImage(messageId, ordinal);
      return image && { sha256: image.sha256, width: image.width, height: image.height, bytes: image.bytes.byteLength };
    },
    sessionMaterials: (conversationId) => tutor('sessionMaterials').sessions().materials(conversationId),
    replacePageText({ sha256, pageIndex, text }) {
      if (!deps.seedFiles) throw new Error('replacePageText: no library');
      const r = deps.seedFiles().db.prepare('UPDATE page_texts SET text = ? WHERE sha256 = ? AND page_index = ?').run(text, sha256, pageIndex);
      if (r.changes !== 1) throw new Error('replacePageText: no such page');
    },
    stageState() {
      if (!deps.stage) throw new Error('stageState: no stage to read');
      return deps.stage();
    },
  };
}
