import type { JobProgress } from './backup';
import type { CommandArgs, CommandId } from './commands';
import type { AnnotationsChanged } from './annotations';
import type { ImportQueueState, ImportReport } from './library';
import type { Prefs } from './settings';
import type { SessionsChanged, TutorTurnEvent } from './tutor';

/** The window's state as its renderer draws it: pushed on change (windowState event) and answered by `ui.windowState()`. */
export interface WindowState {
  fullscreen: boolean;
  /** The key window (macOS): rings, keyboard cursor and the accent selection only here. */
  focused: boolean;
  /**
   * One of our sheets (a sheet window or a native dialog) hangs on this window, from just before it shows until the
   * window is key again after it closed: the window is held (the main window's `blocked`).
   */
  sheetOpen: boolean;
  /**
   * AppKit's main window: key, or carrying one of our sheets while no other window of ours has the key. Only a window
   * that is not main dims its chrome (design-spec 2.1).
   */
  main: boolean;
  /**
   * The video stage (spec 6.6): the main window is full screen for the video, and the page shows only the stage and its
   * controls. Main turns it on and off (ui.stage); it is never on outside full screen, nor in the settings window.
   */
  stage: boolean;
}

/** Why `libraryChanged` was sent; the renderer decides from it what to read again. */
export type LibraryChangeReason =
  | 'import' | 'relink' | 'metadata' | 'trash' | 'restore' | 'purge' | 'collections' | 'tags' | 'availability' | 'opened' | 'position' | 'text';

export interface LearnEventMap {
  /** A menu-bar click or accelerator; `args` is the value of a submenu row (정렬 기준 › 연도). */
  /** `byKey`: the item was reached by its key, not a click (Q-6e: ⌘⌫ typed in a text field is the field's). */
  menuCommand: { commandId: CommandId; args?: CommandArgs; byKey?: true };
  /**
   * Sent only when something changed. `itemIds`: the items that actually changed (absent when the change is not
   * per item, e.g. a collection or tag was created, renamed or removed).
   * `collections` / `tags`: the collection tree or memberships / the tag list or assignments changed.
   * `availability`: a file was found missing (or back) when an item was opened or right-clicked.
   * `opened`: the reader opened the item, so its `openedAt` changed.
   * `text`: the body text of these items' PDFs moved on (read, failed, given up); their detail and the body search read again.
   * `purge`: items (`itemIds`) or collections left the trash for good (영구 삭제, 휴지통 비우기); no ids when only collections did.
   */
  libraryChanged: {
    reason: LibraryChangeReason;
    itemIds?: string[];
  };
  windowState: WindowState;
  settingsChanged: { keys: string[] };
  prefsChanged: { prefs: Prefs };
  /** A menu-bar menu opened or closed (the window stays key on macOS): tooltips close while one is open. */
  nativeMenu: { open: boolean };
  /**
   * Demo recordings only (LEARN_DEMO_OVERLAY=1, unpackaged): a menu item that main runs itself — 설정… and the macOS
   * 전체 화면, which send no menuCommand — ran, so the demo overlay can show its shortcut. Never sent otherwise.
   */
  demoShortcut: { accelerator: string; label: string };
  /** The import queue (spec 3.3): at most 10 a second while it works, and once more when it is idle again. */
  'import:progress': ImportQueueState;
  /** One import run ended: done, or stopped by 취소 or quitting; what it did, for the result toasts. */
  'import:finished': { report: ImportReport };
  /** A duplicate was answered 기존 자료 열기 (spec 3.4): sent to the window it was answered on, which opens the item. */
  'item:openRequested': { itemId: string };
  /**
   * Main found something the app left or lost at startup, not the list shown last (spec 7.1): the main window asks for the
   * automatic check sheet itself (library.check({ auto: true })), so it is held as under any sheet it asks for (Q-8d).
   */
  'recovery:show': Record<string, never>;
  /** A backup (or a restore, Task 10) on main's work line: its state at most ten times a second, and its end (P-20). */
  'job:progress': JobProgress;
  /** How many of the PDFs outside the trash have an answer for their body text (spec 5.8); at most once a second while it works, and once more at the end. */
  'search:progress': { done: number; total: number };
  /** The answer being written (spec 12): its text in 33 ms batches, its tool chips, its end. Sent to the main window only. */
  'tutor:turn': TutorTurnEvent;
  /** Sessions made, renamed, deleted, restored or changed by an answer: every window reads its session lists again. */
  'sessions:changed': SessionsChanged;
  /** A video's subtitles changed (attached, removed, brought back): the open reader and the item panel read them again. */
  'subtitles:changed': { itemId: string };
  /** Annotations were saved in one window: every other window of the app reads that item's again (P-5). */
  'annotations:changed': AnnotationsChanged;
}
