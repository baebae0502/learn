import type { ItemType, StorageMode } from './library';

/** Modal sheet windows (design-spec 6 시트). Types only (no zod): the preload never needs the schemas. */
export type DuplicateChoice = 'open' | 'add' | 'skip';

export interface DuplicateCard {
  title: string;
  type: ItemType;
  size: number;
  createdAt: string;
  storageMode: StorageMode;
}

/** What 영구 삭제… or 휴지통 비우기… asks about (P-25): its title and text follow. */
export type PurgeVariant = 'items' | 'collections' | 'mixed' | 'empty';

/**
 * 백업을 만들었습니다 (spec 8.2, dialogs.html?scene=backup): what the result sheet says. The location is shown, never
 * sent back: Finder에서 보기 is an act main carries out with its own copy of it.
 */
export interface BackupDoneSheet {
  kind: 'backupDone';
  /** When the backup is of (its manifest's createdAt), and how long it took. */
  at: string;
  tookMs: number;
  /** Items outside the trash, and in it. */
  items: number;
  trashed: number;
  /** Managed copies written and read back, and their bytes. */
  files: number;
  bytes: number;
  /** Items kept as a location only (linked), and items whose managed copy was already gone. */
  linked: number;
  missing: number;
  /** The backup folder, and the home folder it is shown under as "~/…". */
  location: string;
  homeDir: string;
}

/** A kind of problem on the restore result sheet (spec 9.3): how many files, and the first items they belong to. */
export interface RestoreIssue {
  count: number;
  /** Two items' titles at most, live items first (the check sheet's rule, P-26). */
  titles: string[];
  /** Items past those: 외 N개. */
  more: number;
}

/**
 * 백업을 복원했습니다 (spec 9.3, dialogs.html?scene=restore, ?scene=restore-issues): what came back into the new folder and
 * what did not. Main keeps this payload for the sheet's acts (Finder에서 보기, 전환): the page sends no path back.
 */
export interface RestoreDoneSheet {
  kind: 'restoreDone';
  /** When the backup was made (its manifest). */
  backupAt: string;
  /** Items outside the trash and in it, live collections, tags — as restored. */
  items: number;
  trashed: number;
  collections: number;
  tags: number;
  /** Managed copies the backup lists, and those read back as it recorded them. */
  files: number;
  verified: number;
  /** Files the backup lacks; files whose contents changed; records that disagree with its list (null: none). */
  missing: RestoreIssue | null;
  damaged: RestoreIssue | null;
  records: RestoreIssue | null;
  /** The counts the backup recorded are the counts restored. */
  countsMatch: boolean;
  /** The new library folder, and the home folder it is shown under as "~/…". */
  location: string;
  homeDir: string;
}

export type SheetPayload =
  /** `remaining`: the other duplicates of this import still to settle; above 0 the sheet offers one answer for all. */
  | { kind: 'duplicate'; fileName: string; existing: DuplicateCard; remaining: number }
  /**
   * `view`: the view the list is read in, so ⌘+ ⌘− ⌘0 are named as that view's menu names them (P-9). `video`: the reader of a video that
   * can play: a viewer's list with the video's keys added.
   */
  | { kind: 'shortcuts'; view?: 'library' | 'viewer' | 'video' | 'audio' }
  /**
   * `name`: the one row's title or name when exactly one is chosen; the sheet's title names it. `sessions`: the tutor sessions that go
   * with the items, as main counted them, and `sessionItems` the items they belong to (T1a spec 6.2): the text says so when there are some. `annotations`: the live annotations and cards that go too (M9a; the sheet reads it from Task 15).
   */
  /** `annotations`: the 필기 that go with the items; `cards`: their check questions, which are no 필기 (M9b P-12); `sessionItems`: the items holding any. */
  | { kind: 'purge'; variant: PurgeVariant; items: number; collections: number; name?: string; sessions?: number; sessionItems?: number; annotations?: number; cards?: number }
  | LibraryCheckPayload
  | BackupDoneSheet
  | RestoreDoneSheet
  /** Quitting or closing the window with annotations that could not be saved (M9a spec 7.8): `count` is how many, as the page counted them. */
  | { kind: 'unsavedAnnotations'; count: number };
export type SheetResult =
  /** `applyToRest`: the same choice for the remaining duplicates (always false when `remaining` was 0). */
  | { kind: 'duplicate'; choice: DuplicateChoice; applyToRest: boolean }
  | { kind: 'shortcuts' }
  | { kind: 'purge'; confirmed: boolean }
  | { kind: 'libraryCheck' }
  | { kind: 'backupDone' }
  | { kind: 'restoreDone'; switch: boolean }
  /** 끝내기 lets go and the notes are lost, 취소 stays, 임시 내보내기… writes them out and asks again. */
  | { kind: 'unsavedAnnotations'; choice: 'quit' | 'cancel' | 'export' };

// ---- 라이브러리 점검 (M6 spec 7, P-16/P-17/P-26) ----

/** The check sheet's rows in the spec's table order (7.2); the 자료 기록 row is not one of them (it is always last). */
export const CHECK_ROW_KINDS = ['staging', 'unreferenced', 'missingManaged', 'missingLinked', 'corrupt', 'orphanEdits'] as const;
export type CheckRowKind = (typeof CHECK_ROW_KINDS)[number];
/** How a row was fixed in the sheet — its ok sentence; `none` when it went by itself. */
export type CheckFix = 'cleaned' | 'revived' | 'relinked' | 'imported' | 'none';
/** `auto`: opened by itself after the startup check; `manual`: 파일 › 라이브러리 점검…. */
export type CheckMode = 'auto' | 'manual';
/** A name the row shows: an item to relink (its title, a linked one's original location), or the first copy's name. */
export interface CheckEntry {
  itemId: string | null;
  label: string;
  /** A linked item's original location, as recorded; the sheet shows it home-relative with the whole path as its tooltip. */
  path: string | null;
  /** The lost copy is not the item's own file but one of its other assets (a video's subtitle): 다시 연결… restores this one. */
  assetId?: string;
}
export interface CheckRow {
  kind: CheckRowKind;
  /** `todo`: something left to do; `done`: fixed (or gone) since the sheet opened — it keeps its place as an ok row. */
  state: 'todo' | 'done';
  count: number;
  /** What its files take (staging, unused, corrupt and orphan copies); 0 for the item rows. */
  bytes: number;
  /** Two names at most (P-26); the sheet adds 외 N개 for the rest of `count`. */
  entries: CheckEntry[];
  /** Set on a done row. */
  fix: CheckFix | null;
  /** The unused copies the 쓰이지 않는 사본 row lists (library keys); [정리…] removes these and no others. Empty on every other row. */
  keys: string[];
}
/** What the last action could not finish, in main's words, under its row. */
export interface CheckFailure {
  kind: CheckRowKind;
  message: string;
}
export interface LibraryCheckPayload {
  kind: 'libraryCheck';
  mode: CheckMode;
  /** Live items (the 자료 기록 row). */
  items: number;
  /** The annotations on them (M9a P-16). */
  annotations: number;
  /** The rows there are or were since the sheet opened, in table order. */
  rows: CheckRow[];
  homeDir: string;
  failed: CheckFailure | null;
}
/** The check sheet's row actions; 다시 연결… names an item (and the asset of a line that is not its own file), never a path (R4). */
export const CHECK_ACTS = ['cleanStaging', 'revive', 'revealCorrupt', 'importOrphanEdits', 'revealOrphanEdit'] as const;
/** 지우기 names the copies the row listed when the user was asked; one that came later is left for the next check. */
export type CheckAction =
  | { kind: 'libraryCheck'; act: (typeof CHECK_ACTS)[number] }
  | { kind: 'libraryCheck'; act: 'relink'; itemId: string; assetId?: string }
  | { kind: 'libraryCheck'; act: 'cleanUnreferenced'; keys: string[] };
/** The backup result sheet's own action: Finder에서 보기 on the folder it made (main has its path). */
export type BackupAction = { kind: 'backupDone'; act: 'reveal' };
/** The restore result sheet's own action: Finder에서 보기 on the folder it made (main has its path). */
export type RestoreAction = { kind: 'restoreDone'; act: 'reveal' };
/** What an open sheet asks main to do (sheet:act). */
export type SheetAction = CheckAction | BackupAction | RestoreAction;
