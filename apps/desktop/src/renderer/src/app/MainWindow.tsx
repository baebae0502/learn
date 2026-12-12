import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { columnsMask, commandById, commandLabel, commandMention, tagPositionsMask, type AnnotationColor, type AppInfo, type LibraryItem, type Prefs, type RecentSessions, type Result, type SessionSummary, type SessionThread, type StorageMode } from '@learn/domain';
import { ApiError, api, unwrap } from '../api';
import { CommandProvider } from '../commands/CommandProvider';
import { useKeymap } from '../commands/keymap';
import { runCommand, runPicked, type CommandEnv } from '../commands/registry';
import { commandTargets } from '../commands/targets';
import { EmptyTrashButton } from '../trash/EmptyTrashButton';
import { trashActions } from '../trash/actions';
import { splitTrashSelection, trashSelectionCount, withTrashTargets } from '../trash/trashRows';
import { leaveTrashView, useInTrash, useLeaveEmptyTrash, useTrash } from '../trash/useTrashSource';
import { useReportContext } from '../commands/useReportContext';
import { useMenuCommands } from '../commands/useMenuCommands';
import { keys, useItems, useLibrarySync, usePrefs, useSessionsSync, useSubtitlesSync } from '../data/queries';
import { queryClient } from '../data/query-client';
import { useBusyScreen } from '../library/busyScreen';
import { visibleColumns } from '../library/columns';
import { sortFromArgs } from '../library/sort';
import { createExportCopy } from '../library/exportCopy';
import { createExportNotes, notesFileName } from '../library/exportNotes';
import { whenPanelCloses } from '../library/fileActions';
import { runFileAction } from '../library/runFileAction';
import { EmptyLibrary } from '../library/EmptyLibrary';
import { afterEditing } from '../inspector/editGuard';
import { Inspector } from '../inspector/Inspector';
import { InspectorToggle } from '../inspector/InspectorToggle';
import { startEditing } from '../inspector/startEditing';
import { KeepAllDuplicatesButton } from '../library/KeepAllDuplicatesButton';
import { ImportMenuButton } from '../library/ImportMenuButton';
import { LibrarySearch, focusQuickSearch } from '../library/LibrarySearch';
import { useBodyProgressSync } from '../library/useBodySearch';
import { LibraryLoading } from '../library/LibraryLoading';
import { LibraryView } from '../library/LibraryView';
import { ListFailed } from '../library/ListFailed';
import { inTableOrder, selectionCounts, selectionTagPositions } from '../library/selection';
import { useImportQueue } from '../library/useImportQueue';
import { useBackupJob } from '../jobs/backupJob';
import { restoreRefused, useRestoreJob } from '../jobs/restoreJob';
import { importBusy, importBusyTotal, useJobProgress } from '../jobs/jobProgress';
import { useLibrarySettings } from '../library/useLibrarySettings';
import { LibraryToolbar } from '../library/LibraryToolbar';
import { ScopeViewProvider } from '../library/ScopeViewContext';
import { useScopeView } from '../library/useScopeView';
import { Palette, openPalette } from '../palette/Palette';
import { createTextSizeSetter } from '../settings/textSize';
import { useLearnEvent } from '../events';
import { askInSheet } from '../ui/sheetAsk';
import { useApplyTheme } from '../settings/theme';
import { useApplyPrefs } from '../settings/useApplyPrefs';
import { DemoOverlay } from '../shell/DemoOverlay';
import { SubtitleDropOverlay } from '../shell/SubtitleDropOverlay';
import { DropOverlay } from '../shell/DropOverlay';
import { Launcher } from '../shell/Launcher';
import { focusPane } from '../shell/panes';
import { Shell } from '../shell/Shell';
import { revealInspector, showInspectorMode, useInspectorHidden, useToggleInspector } from '../shell/useInspector';
import { useInspectorMode } from '../shell/inspectorMode';
import { useTutorPrefs } from '../tutor/useTutorPrefs';
import { createExportSession, sessionFileName } from '../tutor/exportSession';
import { useAgentsReread } from '../tutor/useAgents';
import { useTutorPanelState } from '../tutor/TutorPanel';
import { useTutorTab } from '../tutor/tutorStore';
import { useTurnEvents } from '../tutor/useTurnEvents';
import { attachCues } from '../tutor/attachCues';
import { attachFrame } from '../tutor/attachFrame';
import { stopAnswer, useWaitingSends } from '../tutor/useSend';
import { useAnswerComing } from '../tutor/useSessionThread';
import { useTutorView } from '../tutor/useTutorView';
import { chooseTutorMode, deleteSession, openSessionWith, startRename } from '../tutor/sessions/sessionActions';
import { focusedSessionRow, neighborRow } from '../tutor/sessions/SessionRow';
import { useSessionEdit } from '../tutor/sessions/sessionEdit';
import { useSessionRowFocused } from '../tutor/sessions/useSessionFocus';
import { useTabsPersistence } from './useTabsPersistence';
import { usePanePersistence, useSidebarHidden, useToggleSidebar } from '../shell/useSidebar';
import { useWindowState } from '../shell/useWindowState';
import { duplicateActions, membershipCommands } from '../organize/actions';
import type { OrganizeModel } from '../organize/model';
import { SCOPE_ALL } from '../organize/scope';
import { useRestoreView } from '../organize/useRestoreView';
import { setDndGate } from '../dnd/dragState';
import { installDndEvents } from '../dnd/events';
import { collectionActions } from '../sidebar/actions';
import { importTarget, type ImportTarget } from '../sidebar/importTarget';
import { LibrarySidebar } from '../sidebar/LibrarySidebar';
import { useExpandedRead } from '../sidebar/useExpanded';
import { tagActions } from '../tags/actions';
import { TagSelector } from '../tags/TagSelector';
import { useLibrary } from '../state/library-store';
import { useShell } from '../state/shell-store';
import { TabBar } from '../shell/TabBar';
import { tabId, tabPanelId, useTabPanelsMounted } from '../shell/tabPanels';
import { useTabKind } from '../shell/useTabItem';
import { t } from '../strings';
import { currentPlatform, readWindowParams } from '../ui/platform';
import { afterPaintOr } from '../ui/afterPaint';
import { clearImportMarks, perfMark } from '../ui/perfMarks';
import { countRender } from '../ui/renderCount';
import { Toasts, showToast } from '../ui/toasts';
import { ReaderSidebar } from '../viewers/pdf/ReaderSidebar';
import { readerActions } from '../viewers/pdf/readerActions';
import { videoActions } from '../viewers/video/videoActions';
import { useVideoSettings } from '../viewers/video/useVideoSettings';
import { flashMemo } from '../viewers/video/memoFlash';
import { evictGonePictures } from '../viewers/video/pictureEvict';
import { imageKey } from '../viewers/video/thumbMath';
import { patchMemos, useVideo } from '../viewers/video/videoStore';
import { useVideoStage } from '../shell/videoStage';
import { useReader, type PendingJump } from '../viewers/pdf/readerStore';
import { canGoBack, canGoForward } from '../viewers/pdf/history';
import { reopenSelection, useSelection } from '../translation/useSelectionText';
import { ReaderTabs } from '../viewers/ReaderTabs';
import { endFrameDrawing } from '../annotations/annotateTab';
import { currentScope, readerScopes, useAnnotate } from '../viewers/readerScope';
import { annotationsStore, setAnnotationNoticeHandler, startAnnotationEvents } from '../annotations/annotationStore';
import { closeAfterFlush, flushItems, isClosing, startAnnotationFlush } from '../annotations/flush';
import { followUndo } from '../annotations/followUndo';
import { runAnnotationUndo } from '../annotations/undoShown';
import { setDrawColor } from '../annotations/drawSettings';
import { annotateSelection, cancelPick, liveTextSelection } from '../annotations/annotateSelection';
import { deleteSelected, editSelected, recolorSelected } from '../annotations/selectedActions';
import { attachTargetOf } from '../viewers/video/transcriptMarks';
import { addMaterial, shownComposerInput } from '../tutor/addMaterial';
import { toggleRegionMode } from '../tutor/attachRegion';
import { lastInput } from '../ui/inputModality';
import { useReportIdle } from './useReportIdle';
import { useWarmUp } from './useWarmUp';

/** A failed relink, context-menu or file call: the message comes from main and is already Korean (cause + next step). */
const actionFailed = (e: unknown) => showToast({ kind: 'error', title: t.toast.actionFailed, body: (e as Error).message, testId: 'action-error' });

/** The busy toast's second line: the file being copied, by the name it came with. */
const fileNameOf = (itemId: string): string => queryClient.getQueryData<LibraryItem[]>(keys.items)?.find((i) => i.id === itemId)?.originalName ?? '';

/** Finder에서 보기 / 기본 앱으로 열기: main re-checks the file and makes its named copy (busy past 300 ms); a failure is a toast. */
/** The file 필기 내보내기… writes, as the panel names it by default: the busy toast's second line. */
const notesFileNameOf = (itemId: string): string => {
  const title = queryClient.getQueryData<LibraryItem[]>(keys.items)?.find((i) => i.id === itemId)?.title;
  return title === undefined ? '' : notesFileName(title);
};
/** The file 세션 내보내기… writes, as the panel names it by default: the busy toast's second line, from the session's name as the window last read it. */
const sessionFileNameOf = (conversationId: string): string => {
  const listed = (): SessionSummary[] => [
    ...queryClient.getQueriesData<SessionSummary[]>({ queryKey: ['sessions', 'list'] }).flatMap(([, data]) => data ?? []),
    ...(queryClient.getQueryData<RecentSessions>(keys.sessionsRecent)?.groups.flatMap((g) => g.sessions) ?? []),
  ];
  const title = queryClient.getQueryData<SessionThread>(keys.sessionThread(conversationId))?.session.title ?? listed().find((x) => x.id === conversationId)?.title;
  return title === undefined ? '' : sessionFileName(title);
};
const fileAction = (kind: 'open' | 'reveal', itemId: string, call: () => Promise<Result<void>>): void => void runFileAction(kind, fileNameOf(itemId), call).catch(actionFailed);
/** A window that paints no frame after a drop (hidden at once) still starts the import after this long. */
const DROP_CLEAR_FALLBACK_MS = 250;
/** Items opened at once past which the window asks first (spec 3.3). */
const MANY_TABS = 11;
/** The list before its first read: one array, so the command env's memo holds. */
const NO_ITEMS: readonly LibraryItem[] = [];

export function MainWindow(_props: { info: AppInfo }) {
  countRender('MainWindow');
  useApplyPrefs();
  useWindowState();
  useLibrarySync();
  useSessionsSync();
  useSubtitlesSync();
  useBodyProgressSync();
  const scopeReady = useRestoreView();
  usePanePersistence();
  useTabsPersistence();
  const items = useItems();
  // The trash view (spec 4.3): its own list and collection rows; an emptied trash closes it.
  const inTrash = useInTrash();
  const trash = useTrash();
  useLeaveEmptyTrash();
  const prefs = usePrefs().data;
  useApplyTheme(prefs?.theme);
  // The first rows' fonts and Intl data, at an idle moment once the list has settled (spec 8, the drop stall).
  useWarmUp(items.isSuccess || items.isError);
  // Once the first list has settled and the page is idle, main prepares the settings window hidden.
  useReportIdle(items.isSuccess || items.isError);
  const view = useShell((s) => s.view);
  // Reader tabs make the tab strip the window's top bar; the library's own head then moves under it.
  const tabCount = useShell((s) => s.tabs.tabs.length);
  const tabsOpen = tabCount > 0;
  const closedTabs = useShell((s) => s.tabs.closed);
  const selectTab = useShell((s) => s.selectTab);
  const overlayOpen = useShell((s) => s.paletteOpen || s.dropOverlay);
  const toggleSidebar = useToggleSidebar();
  const sidebarHidden = useSidebarHidden();
  // Cold-start mark (Task 13 perf): the first render in which the library list has settled, not the mount (R-18).
  const readyAt = useRef(0);
  if (readyAt.current === 0 && (items.isSuccess || items.isError)) readyAt.current = Date.now();

  // Where an import goes, read when it runs (spec 3.7): the collection being viewed, if any. Refs, so the command env and the
  // drop handler do not change with the view.
  const intoRef = useRef<ImportTarget | null>(null);
  const modelRef = useRef<OrganizeModel | undefined>(undefined);
  // Main's import queue (spec 3): imports run behind the window; this window puts files in and shows their progress.
  const { runner: imports, panelOpen: importPanel } = useImportQueue((id) => modelRef.current?.node(id)?.name ?? null);
  const importRunning = useJobProgress((s) => s.import.state !== 'idle');
  /** The queue asks about a duplicate (spec 3.4): its sheet holds this window once it shows. */
  const waitingChoice = useJobProgress((s) => s.import.state === 'waiting-choice');
  const busyTotal = useJobProgress(importBusyTotal);
  // main's backup on the work line (spec 8): its toast here; its result sheet comes from main.
  useBackupJob();
  const backupRunning = useJobProgress((s) => s.backup.state !== 'idle');
  /** 백업 만들기…'s folder panel is up (a sheet on this window), as 파일 가져오기…'s: it holds the window. */
  const [backupPanel, setBackupPanel] = useState(false);
  const startBackup = useCallback(async () => {
    setBackupPanel(true);
    try {
      await unwrap(api().backup.create());
    } catch (e) {
      actionFailed(e);
    } finally {
      setBackupPanel(false);
    }
  }, []);
  // main's restore on the work line (spec 9): its toast here; its result sheet comes from main.
  useRestoreJob();
  const restoreRunning = useJobProgress((s) => s.restore.state !== 'idle');
  /** 백업에서 복원…'s two folder panels are up (sheets on this window), as 백업 만들기…'s: they hold the window. */
  const [restorePanel, setRestorePanel] = useState(false);
  const startRestore = useCallback(async () => {
    setRestorePanel(true);
    try {
      await unwrap(api().backup.restore());
    } catch (e) {
      // Refused before it ran (not a backup, a newer one, a place it cannot use): the toast a failed restore shows.
      showToast(restoreRefused(e));
    } finally {
      setRestorePanel(false);
    }
  }, []);
  /** 다시 연결…'s open panel is up: a sheet on this window (follow-up D), which holds it like ours do (blocked). */
  const [relinking, setRelinking] = useState(false);
  /** 사본 내보내기…'s save panel is up: a sheet on this window, which holds it like 다시 연결…'s panel (blocked). */
  const [exportPanel, setExportPanel] = useState(false);
  /** ⌘/ asked for and not answered yet: from the request until the sheet has closed. */
  const [sheetRequested, setSheetRequested] = useState(false);
  /** Main says one of our sheets hangs over this window: pushed when it shows (windowState.sheetOpen). */
  const [sheetShown, setSheetShown] = useState(false);
  useLearnEvent('windowState', (state) => setSheetShown(state.sheetOpen));
  /** A question main asks in one of our sheets for this window (the purge sheet, ui/sheetAsk.ts): held as ⌘/ is. */
  const sheetAsked = useShell((s) => s.sheetAsks > 0);
  const asked = sheetRequested || sheetAsked;
  /** The ⌘/ sheet or the purge sheet is modal: commands (and drops) stay disabled until it closes. */
  const sheetOpen = asked && sheetShown;
  /** A duplicate question of the import queue hangs on this window: main asked, and its sheet is up. */
  const questionOpen = waitingChoice && sheetShown;
  // T13M-n4: until a sheet is on screen nothing greys — the window would read as lagging — but every command is refused
  // already (env.held), main's menu included: from the request, or from the queue's waiting-choice notice.
  const held = (asked || waitingChoice) && !sheetShown;
  // An import no longer holds the window (spec 3.2): only what hangs on it does — a sheet (⌘/ or a duplicate question)
  // and the panels of 파일 가져오기…, 다시 연결… and 사본 내보내기…. The registry (env.blocked), main's menu and the
  // window's drop target follow this one value.
  // A sheet main opened by itself (the backup's result) holds the window as the ones this window asked for do.
  const blocked = sheetOpen || questionOpen || importPanel || relinking || exportPanel || backupPanel || restorePanel || sheetShown;
  // The one modal predicate (Task 12 polish): a surface that owns the keyboard — a sheet (⌘/ or a duplicate question), the
  // palette, the drop overlay. The keymap's `active` and the registry's `duringWork` rule both read this value.
  const modal = sheetOpen || questionOpen || overlayOpen;
  const showShortcuts = useCallback(async () => {
    setSheetRequested(true);
    try {
      await unwrap(api().ui.showShortcuts());
    } catch (e) {
      actionFailed(e);
    } finally {
      setSheetRequested(false);
    }
  }, []);
  /**
   * 파일 › 라이브러리 점검…, and the automatic sheet main asks for (recovery:show, spec 7.1): main checks and shows the sheet
   * over this window, held from the request to its close as any sheet this window asks for (Task 6 askInSheet).
   */
  const checkLibrary = useCallback((auto: boolean) => {
    void askInSheet(() => unwrap(api().library.check(auto ? { auto: true } : undefined))).catch(actionFailed);
  }, []);
  useLearnEvent('recovery:show', () => checkLibrary(true));

  // ⌘+ / ⌘− / ⌘0 step from the newest size (also before prefsChanged has come back); applied through prefsChanged
  // (useApplyPrefs), like a change made in the settings window; a refused write is a toast.
  const setTextSize = useMemo(
    () =>
      createTextSizeSetter({
        known: () => queryClient.getQueryData<Prefs>(keys.prefs)?.fontSize ?? 13,
        write: (fontSize) => unwrap(api().prefs.set({ fontSize })),
        failed: actionFailed,
      }),
    [],
  );

  const relink = useCallback(async (itemId: string) => {
    try {
      const item = await unwrap(api().library.get({ itemId }));
      if (item.storageMode !== 'linked') return;
      if (item.availability !== 'missing') {
        void queryClient.invalidateQueries({ queryKey: keys.items });
        return;
      }
      setRelinking(true);
      try {
        await unwrap(api().library.pickAndRelink({ itemId }));
      } finally {
        setRelinking(false);
      }
    } catch (e) {
      actionFailed(e);
    }
  }, []);

  const exportCopy = useMemo(
    () =>
      createExportCopy({
        setPanel: setExportPanel,
        watchPanel: () => whenPanelCloses((cb) => api().on('windowState', cb)),
        run: (itemId, fileName, countFrom) => runFileAction('export', fileName, () => api().library.exportCopy({ itemId }), { countFrom }),
        fileName: fileNameOf,
        revealLabel: commandLabel(commandById('item.showInFolder'), currentPlatform()),
        reveal: () => void unwrap(api().library.revealExport()).catch(actionFailed),
        show: showToast,
        log: (e) => console.error(`[export] the call failed: ${e instanceof ApiError ? e.code : ((e as Error)?.name ?? 'Error')}`),
      }),
    [],
  );

  const exportNotes = useMemo(
    () =>
      createExportNotes({
        setPanel: setExportPanel,
        watchPanel: () => whenPanelCloses((cb) => api().on('windowState', cb)),
        flush: (itemId) => flushItems([itemId]),
        run: (itemId, countFrom) => runFileAction('export', notesFileNameOf(itemId), () => api().annotations.exportMarkdown({ itemId }), { countFrom }),
        revealLabel: commandLabel(commandById('item.showInFolder'), currentPlatform()),
        reveal: () => void unwrap(api().library.revealExport()).catch(actionFailed),
        show: showToast,
        log: (e) => console.error(`[export] the notes call failed: ${e instanceof ApiError ? e.code : ((e as Error)?.name ?? 'Error')}`),
      }),
    [],
  );

  const exportSession = useMemo(
    () =>
      createExportSession({
        setPanel: setExportPanel,
        watchPanel: () => whenPanelCloses((cb) => api().on('windowState', cb)),
        run: (conversationId, countFrom) => runFileAction('export', sessionFileNameOf(conversationId), () => api().sessions.export({ conversationId }), { countFrom }),
        revealLabel: commandLabel(commandById('item.showInFolder'), currentPlatform()),
        reveal: () => void unwrap(api().library.revealExport()).catch(actionFailed),
        show: showToast,
        log: (e) => console.error(`[export] the session call failed: ${e instanceof ApiError ? e.code : ((e as Error)?.name ?? 'Error')}`),
      }),
    [],
  );

  const onDrop = useCallback(
    (paths: string[], mode: StorageMode, unresolved: number, target?: ImportTarget | null) => {
      clearImportMarks(true);
      perfMark('drop');
      // The collection being viewed, unless the drop says where it goes: a sidebar row (a collection, or null for 내 라이브러리).
      const into = target === undefined ? intoRef.current : target;
      // The overlay leaves in the frame after the drop (Mac run 3, critique n6): the files go to main's queue once the
      // frame without the overlay has been painted, so main's work cannot keep that frame off screen.
      const cleared = new Promise<void>((resolve) =>
        afterPaintOr(DROP_CLEAR_FALLBACK_MS, () => {
          perfMark('drop:clear');
          resolve();
        }),
      );
      // Files without a location on disk are named in a toast; the others are still imported.
      if (unresolved > 0) showToast({ kind: 'error', title: t.toast.dropNoPathTitle(unresolved), body: t.toast.dropNoPathBody(commandMention(commandById('file.importManaged'), currentPlatform())), testId: 'drop-failed' });
      if (paths.length > 0) {
        leaveTrashView();
        void imports.drop(paths, mode, into, cleared);
      }
    },
    [imports],
  );

  // A failed refresh keeps the last list on screen and says so once (a StrictMode re-run sees the same error object).
  // A failed first read has no list to keep: the content column shows the list-failed notice instead (below).
  const shownListError = useRef<unknown>(null);
  const refreshFailed = items.isError && items.data !== undefined;
  useEffect(() => {
    if (!refreshFailed || shownListError.current === items.error) return;
    shownListError.current = items.error;
    showToast({ kind: 'error', title: t.shell.listFailed, body: items.error!.message, testId: 'list-error' });
  }, [refreshFailed, items.error]);

  // The failed first read stays on screen while 다시 시도 reads again: a refetch without data puts the query back to
  // pending (error cleared), which alone would blank the notice and drop its focused button.
  const [lastListFailure, setLastListFailure] = useState<string | null>(null);
  useEffect(() => {
    if (items.isError && items.data === undefined) setLastListFailure(items.error.message);
    else if (items.data !== undefined) setLastListFailure(null);
  }, [items.isError, items.data, items.error]);
  const listFailure = items.data !== undefined ? null : items.isError ? items.error.message : lastListFailure;

  const list = items.data ?? NO_ITEMS;
  const count = list.length;
  /** What the table shows: the trash's items in the trash view, else the library. */
  const viewList = inTrash ? (trash.data?.items ?? NO_ITEMS) : list;
  // The toolbar (LibraryToolbar) names the view and counts its rows; it subscribes to the quick search itself, so a
  // keystroke does not render this window.
  const scopeView = useScopeView(viewList);
  modelRef.current = scopeView.model;
  intoRef.current = importTarget(scopeView.model, scopeView.scope, undefined);
  const sidebarReady = useExpandedRead().isFetched;
  const tagCount = useLibrary((s) => s.tagFilter.size);
  // The command env does not depend on the list (a re-read list is a new array every time); targetsOf reads the newest
  // one here when a command is judged.
  const listRef = useRef(list);
  listRef.current = list;
  /** A closed tab's item is still in the library (not in the trash, not deleted): ⇧⌘T has something to open. */
  const closedOpenable = useMemo(() => closedTabs.some((id) => list.some((i) => i.id === id)), [closedTabs, list]);
  /** The trash view's read while it shows: the trash rows' targets and selection (P-10), read when a command is judged. */
  const trashRef = useRef(trash.data);
  trashRef.current = inTrash ? trash.data : undefined;
  // The table selection for the command context: counts only, so the context stays flat and a re-read list with the
  // same facts changes nothing.
  const selected = useLibrary((s) => s.selected);
  // In the trash view the selection is trash rows, which have no file facts that a command reads (P-10).
  const selection = useMemo(
    () => (inTrash ? { count: trashSelectionCount(trash.data, selected), available: 0, relinkable: 0 } : selectionCounts(list, selected)),
    [inTrash, trash.data, list, selected],
  );
  /** The sort in force, read (like listRef) when a menu or palette item command takes the selection in table order. */
  const { sort, setSort, columns, forced } = useLibrarySettings();
  const sortRef = useRef(sort);
  sortRef.current = sort;
  // What the menu bar's 정렬 기준 and the 1–8 keys need to know, as flat values (the reported context has no arrays).
  const columnsShown = useMemo(() => columnsMask(visibleColumns(columns, forced).map((c) => c.id)), [columns, forced]);
  // The colour tags every selected item has: the menu bar's 색 태그 ▸ draws the ✓ (a mask, so the report stays flat).
  const sharedTagPositions = useMemo(() => selectionTagPositions(scopeView.model, viewList, selected), [scopeView.model, viewList, selected]);
  const tagPositions = useMemo(() => tagPositionsMask((scopeView.model?.tags ?? []).map((tag) => tag.position)), [scopeView.model]);
  // What the table shows now, read when 라이브러리에서 보기 runs: a row it hides sends the view to 내 라이브러리.
  const filteredRef = useRef(scopeView.filtered);
  filteredRef.current = scopeView.filtered;
  const scopeKind = scopeView.scope.kind;
  const collectionCount = scopeView.model?.collectionCount ?? 0;
  // 중복 N묶음 모두 정리 needs two groups and names the count (a number, so the reported context stays flat).
  const duplicateGroupCount = scopeView.model?.duplicateGroups.length ?? 0;
  const trashCount = scopeView.model?.trashCount ?? 0;
  // Whether a query is typed, not what it found: the answer follows every keystroke, this only turns over when the field
  // empties or fills.
  const searching = useLibrary((s) => s.query.trim() !== '');
  // An import into the empty library: a quiet screen, then "자료 N개를 가져오는 중…" (N: the queue's total, spec 3.2) past
  // 300 ms, held its minimum time; more files joining change N only.
  const busy = useBusyScreen(count === 0 && !inTrash ? busyTotal : null);
  // The quick search goes with the table: not in the empty library or on its busy screen (spec 3.5, design-spec 2.4); the
  // trash view has its table whatever the library holds.
  const tableShown = inTrash ? trash.data !== undefined : items.data !== undefined && count > 0 && !busy?.holding;
  // The first list is on its way (not failed): that is not an empty library. The toolbar's right group and the item
  // panel stay where they will be, disabled, so 가져오기 and the columns do not jump when the list arrives (design-spec
  // 6: transient states keep their controls).
  const listPending = inTrash ? trash.data === undefined && !trash.isError : items.data === undefined && listFailure === null;
  // The item panel is where the table is (spec 5.1, design-spec 2.4): not on the first-run or busy screen, not after a
  // failed first read, and not in the reader, whose right slot is the tutor's.
  const showsTable = view.kind === 'library' && (tableShown || listPending);
  // A PDF with its pages shown: the reader's view commands and its zoom keys are on only then.
  const pdfOpen = useReader((s) => s.pdf?.ready === true);
  // A picture drawn in the shown reader tab: its zoom, fits and turns are on only then (the store is the shown tab's).
  const imageDrawn = useReader((s) => s.image?.status === 'shown');
  // A video with its first frame in the shown reader tab: the video commands (K J L ← → , . ⇧, ⇧. M) are on only then; its play and mute
  // state name the toggles. The mute is the remembered setting.
  const videoReady = useVideo((s) => s.status === 'ready');
  const audioReady = useVideo((s) => s.status === 'ready' && s.media === 'audio');
  const videoPlaying = useVideo((s) => s.playing);
  const videoMuted = useVideoSettings().muted;
  const videoStage = useVideoStage((s) => s.on);
  const videoCaptions = useVideo((s) => s.trackId !== null);
  const videoCaptionsOn = useVideo((s) => s.trackId !== null && s.captionsOn);
  // What ⇧⌘A attaches (spec 3.6): the menu bar, the palette and the bar's tooltip name it.
  const attachTarget = useVideo((s) => attachTargetOf({ media: s.media, listFocused: s.transcript.listFocused, marked: s.transcript.marked !== null, cueNow: s.activeCueRange !== null }));
  const pdfScroll = useReader((s) => s.pdf?.scroll);
  // The shown PDF tab's region mode (spec 4.2): the menu draws ✓ on 영역 붙이기 while it is on.
  const regionMode = useReader((s) => s.regionMode);
  // A PDF with its pages whose item is outside the trash takes marks (M9): the annotation commands need it. Its tab's tool, selection and card drawn on are the
  // tab's own (annotations/annotateTab.ts).
  const pdfAnnotatable = useReader((s) => s.pdf?.ready === true && s.noPages.host !== 'trashed');
  const shownTrashed = useReader((s) => s.noPages.host === 'trashed');
  const annotationTool = useAnnotate((s) => s.tool);
  const annotationSelected = useAnnotate((s) => s.selected !== null);
  const frameDrawing = useAnnotate((s) => s.frameDrawing !== null);
  const historyBack = useReader((s) => canGoBack(s.history));
  const historyForward = useReader((s) => canGoForward(s.history));
  // A PDF that is still opening keeps the item panel's place, width and fold, its translation section disabled (R39, design-spec 6:
  // a transient state keeps its controls). The ends that need the person (not opened, password, no file, trash) and the video
  // reader have none: their reader says so in `noPages`, or the kind is not a PDF.
  const readerKind = useTabKind(view.kind === 'reader' ? view.itemId : null);
  const pdfEnded = useReader((s) => (s.noPages.host ?? s.noPages.reader) !== null);
  const pdfOpening = view.kind === 'reader' && readerKind === 'pdf' && !pdfEnded && !pdfOpen;
  // A video or an audio that is opening keeps the panel's place the same way; the ends that need the person have none.
  const timeOpening = view.kind === 'reader' && (readerKind === 'video' || readerKind === 'audio') && !pdfEnded && !videoReady;
  const showsInspector = showsTable || (view.kind === 'reader' && (pdfOpen || pdfOpening || videoReady || timeOpening));
  const inspectorHidden = useInspectorHidden(showsInspector);
  // The right panel's mode: the reader's remembered one (튜터 until one is chosen), the library's 정보 alone.
  const inspectorMode = useInspectorMode();
  // The session the active tab's tutor shows, while it can be seen (not the card, the off state, the chooser, 정보 or a folded panel):
  // the one place that tells main is here, with the active tab's value.
  const tutorState = useTutorPanelState();
  const tutorConversation = useTutorTab((s) => s.conversationId);
  const tutorShown = view.kind === 'reader' && showsInspector && !inspectorHidden && inspectorMode === 'tutor' && tutorState === 'ready';
  // The tutor leaving the screen ends a region mode with no capture (spec 4.2); only the leaving does, so the turn-on that shows the tutor is not taken for it.
  const tutorWasShown = useRef(tutorShown);
  useEffect(() => {
    if (tutorWasShown.current && !tutorShown && view.kind === 'reader') readerScopes.get(view.itemId).reader.getState().setRegionMode(false);
    tutorWasShown.current = tutorShown;
  }, [tutorShown]);
  useTutorView(tutorShown ? { itemId: view.itemId, conversationId: tutorConversation } : null);
  // 새 세션 needs a session with a question on screen; 답 중지 an answer of the active tab's session still coming, shown or not.
  const tutorHasMessages = tutorShown && tutorConversation !== null;
  const answerComing = useAnswerComing(tutorConversation) !== null;
  const tutorStreaming = view.kind === 'reader' && answerComing;
  // What main says about answers goes to the tab that shows their session, shown or not.
  useTurnEvents();
  // A question that waited for another session's answer goes once that answer ends, in whatever tab it waits.
  useWaitingSends();
  // The consent main recorded: 에이전트 고르기… needs it.
  const tutorConsented = useTutorPrefs().consent !== null;
  // A session row of the sidebar has the focus: ⌘⌫ is 세션 삭제 and deletes it.
  const sessionFocused = useSessionRowFocused();
  // A turn that failed on the login or the lockdown makes the agents report of this run stale, whatever the panel shows.
  useAgentsReread();
  // Text of the page is selected: 선택한 글 번역 is on (translation/useSelectionText.ts).
  const pdfSelection = useSelection((s) => s.text !== '');
  // Translation is switched off (the settings window, the pop-up's 사용 안 함): 선택한 글 번역 does nothing then. Not yet chosen asks, so it stays on.
  const translationOff = prefs?.translation.enabled === false;
  const toggleInspector = useToggleInspector();
  /**
   * One tab per item (spec 3.3), the first one's shown unless `background`. Eleven or more are asked first. Going to a reader
   * leaves the library, so an open 정보 편집 is asked first (saved, or nothing to save); a tab behind it leaves nothing.
   */
  const openItems = useCallback((itemIds: readonly string[], background: boolean) => {
    if (itemIds.length === 0) return;
    const open = () => {
      const run = () => useShell.getState().openTabs(itemIds, { background });
      if (background) run();
      else afterEditing(run);
    };
    if (itemIds.length < MANY_TABS) return open();
    askInSheet(() => unwrap(api().ui.confirm({ message: t.shell.openMany(itemIds.length), confirm: t.shell.openManyConfirm })))
      .then((ok) => {
        if (ok) open();
      })
      .catch(actionFailed);
  }, []);
  /**
   * A 본문 일치 row (spec 5.8): item.open's way — an open 정보 편집 is asked first, then the tab rules. The reader of the item's tab
   * is told the page or time and the query before the tab shows, so a new reader is placed there and one already placed jumps. A
   * refused edit leaves nothing behind.
   */
  const openAt = useCallback((itemId: string, at: PendingJump | null, opts?: { conversationId?: string }) => afterEditing(() => {
    const scope = readerScopes.get(itemId);
    if (at !== null) scope.reader.getState().setPendingJump(at);
    // A material's tab on the session it shares (spec 6.9 ③): the tab shows that session, the panel opens on 튜터 as a session row's press does.
    if (opts?.conversationId !== undefined) scope.tutor.getState().setConversation(opts.conversationId);
    useShell.getState().openTabs([itemId]);
    if (opts?.conversationId !== undefined) {
      chooseTutorMode();
      revealInspector('tutor');
    }
  }), []);
  /** 라이브러리에서 보기: the library tab, the row selected and brought into view; a view that hides it gives way to 내 라이브러리. */
  const revealInLibrary = useCallback((itemId: string) => afterEditing(() => {
    const library = useLibrary.getState();
    if (library.query.trim() !== '') library.setQuery('');
    if (filteredRef.current.some((i) => i.id === itemId) && !inTrash) {
      library.setSelected([itemId]);
      library.setLastOpened(itemId);
    } else {
      library.setScope(SCOPE_ALL, { keepSelected: itemId });
      library.setLastOpened(itemId);
    }
    useShell.getState().selectTab('library');
  }), [inTrash]);
  // Built from stable inputs only (state, the list, and callbacks that keep their identity), so CommandProvider's
  // context value and the menu and keymap hooks see a new env only when something in it changed (final review nit).
  const viewKind = view.kind;
  const textSize = prefs?.fontSize ?? 13;
  const env = useMemo<CommandEnv>(() => ({
    view: viewKind === 'reader' ? 'viewer' : 'library',
    blocked,
    importRunning,
    backupRunning,
    restoreRunning,
    held,
    ...(pdfOpen ? { pdfOpen: true } : {}),
    ...(pdfOpen && pdfAnnotatable ? { pdfAnnotatable: true, annotationTool, annotationSelected } : {}),
    ...(viewKind === 'reader' && !shownTrashed && (pdfOpen || videoReady) ? { notesShown: true } : {}),
    ...(imageDrawn && viewKind === 'reader' ? { imageOpen: true } : {}),
    // Named by the stage too (전체 화면으로 보기 / 끝내기): reported as true or false while a video is open, and as true alone when it is not.
    ...(videoReady && viewKind === 'reader' ? { videoOpen: true, ...(audioReady ? { audioOpen: true } : {}), videoPlaying, videoMuted, videoStage, videoCaptions, videoCaptionsOn, ...(attachTarget ? { attachTarget } : {}), ...(frameDrawing && !audioReady ? { frameDrawing: true } : {}) } : videoStage ? { videoStage: true } : {}),
    ...(pdfOpen && regionMode ? { regionMode: true } : {}),
    ...(pdfOpen && pdfScroll ? { pdfScroll } : {}),
    ...(pdfOpen && historyBack ? { historyBack: true } : {}),
    ...(pdfOpen && historyForward ? { historyForward: true } : {}),
    ...(pdfSelection ? { pdfSelection: true } : {}),
    ...(translationOff ? { translationOff: true } : {}),
    // The 보기 menu names what ⌃⌘S does now (사이드바 가리기 / 사이드바 보기).
    sidebar: sidebarHidden ? 'hidden' : 'shown',
    // The 보기 menu names what ⌥⌘I does now; where there is no panel no state is reported, so it says the neutral name.
    inspector: showsInspector ? (inspectorHidden ? 'hidden' : 'shown') : undefined,
    // The reader's right panel mode, reported while a PDF or a time reader is open (⌃⌘1 / ⌃⌘2 and the menu bar follow it).
    ...(pdfOpen || videoReady ? { inspectorMode } : {}),
    ...(tutorConsented ? { tutorConsented: true } : {}),
    ...(tutorHasMessages ? { tutorHasMessages: true } : {}),
    ...(tutorStreaming ? { tutorStreaming: true } : {}),
    ...(sessionFocused ? { sessionFocused: true } : {}),
    // ⌘+ / ⌘− stop at 15 / 12 and ⌘0 is off at 13 (prefs.fontSize; the default until prefs are read).
    textSize,
    libraryCount: count,
    selectionCount: selection.count,
    selectionAvailable: selection.available,
    selectionRelinkable: selection.relinkable,
    selectionTagPositions: sharedTagPositions,
    scope: scopeKind,
    collectionCount,
    ...(duplicateGroupCount > 0 ? { duplicateGroups: duplicateGroupCount } : {}), // absent with none, so a library without any reports what it did before
    tagPositions,
    tagFilterCount: tagCount,
    searchActive: searching,
    sortColumn: sort.column,
    sortDirection: sort.direction,
    columnsShown,
    trashCount,
    tabCount,
    closedOpenable,
    // Item commands from the menu bar and the palette run on these ids, in the order the table shows them.
    selection: () => inTableOrder(listRef.current, useLibrary.getState().selected, sortRef.current),
    // The freshest fact: the item's own read while it is current (library.get re-checked the file), else the list row; the
    // trash view's rows are trash targets (P-10).
    targetsOf: (target) => withTrashTargets(trashRef.current, target, (rest) => commandTargets(queryClient, listRef.current, rest)),
    trashSelection: () => splitTrashSelection(trashRef.current, useLibrary.getState().selected),
    importFiles: (mode, collectionId) => {
      leaveTrashView(); // the files land in 내 라이브러리 (the trash view has no 가져오기)
      const into = collectionId === undefined ? intoRef.current : importTarget(modelRef.current, { kind: 'all' }, collectionId);
      void imports.pick(mode, into);
    },
    cancelImport: () => {
      void unwrap(api().library.cancelImport()).catch(actionFailed);
    },
    backup: () => void startBackup(),
    restoreBackup: () => void startRestore(),
    newCollection: (opts) => collectionActions.startNew(opts),
    renameCollection: (id) => collectionActions.startRename(id),
    deleteCollection: (id) => void collectionActions.remove(id),
    trashItems: (itemIds) => void trashActions.trashItems(itemIds),
    restore: (rows) => void trashActions.restore(rows),
    purge: (rows) => void trashActions.purge(rows),
    emptyTrash: () => void trashActions.emptyTrash(),
    toggleTagPosition: (position, itemIds) => void tagActions.togglePosition(position, itemIds),
    renameTag: (tagId) => tagActions.startRename(tagId),
    setTagColor: (tagId, position) => void tagActions.setColor(tagId, position),
    clearTagColor: (tagId) => void tagActions.clearColor(tagId),
    deleteTag: (tagId) => void tagActions.remove(tagId),
    clearTagFilter: () => useLibrary.getState().clearTagFilter(),
    back: () => afterEditing(() => selectTab('library')),
    openItems: (itemIds, opts) => openItems(itemIds, opts?.background === true),
    openAt,
    closeTab: (itemId) => {
      const shell = useShell.getState();
      const id = itemId ?? shell.tabs.active;
      // The library's tab has nothing to close: ⌘W closes the window. The page's window.close() does not pass main's close
      // handler (the edit flush), so the open edit form is asked here: invalid changes keep the window, valid ones are saved.
      if (id === 'library') afterEditing(() => window.close());
      // The shown tab leaves with its tab: an open 정보 편집 is asked first (a tab behind it leaves nothing).
      // The tab's annotations are sent first (spec 7.8): the close waits for them, 3 s at most, and goes on whatever came of it.
      else if (id === shell.tabs.active) afterEditing(() => closeAfterFlush([id], () => useShell.getState().closeTab(id)));
      else closeAfterFlush([id], () => useShell.getState().closeTab(id));
    },
    reopenClosedTab: () => afterEditing(() => useShell.getState().reopenClosedTab((id) => listRef.current.some((i) => i.id === id))),
    selectRelativeTab: (delta) => afterEditing(() => useShell.getState().selectRelativeTab(delta)),
    selectTabAt: (index) => afterEditing(() => useShell.getState().selectTabAt(index)),
    selectLastTab: () => afterEditing(() => useShell.getState().selectLastTab()),
    moveTab: (delta, itemId) => {
      const shell = useShell.getState();
      const id = itemId ?? shell.tabs.active;
      const at = shell.tabs.tabs.indexOf(id);
      if (at >= 0) shell.moveTab(id, at + delta);
    },
    closeOtherTabs: (itemId) => {
      const shell = useShell.getState();
      const id = itemId ?? shell.tabs.active;
      if (id === 'library') return;
      // Closing the others shows this one: when another is shown now, it leaves with its tab.
      // Read when it runs, not now: the close may have waited for an open 정보 편집, and tabs can come and go meanwhile.
      // A tab already waiting to close is not waited for again (closeAfterFlush would drop the whole call for it): it goes by its own close, and the others go now.
      const go = () => {
        const leaving = useShell.getState().tabs.tabs.filter((other) => other !== id && isClosing(other));
        closeAfterFlush(useShell.getState().tabs.tabs.filter((other) => other !== id && !leaving.includes(other)), () => useShell.getState().closeOtherTabs(id, leaving));
      };
      if (shell.tabs.active !== id) afterEditing(go);
      else go();
    },
    revealInLibrary: (itemId) => revealInLibrary(itemId),
    relink: (itemId) => void relink(itemId),
    toggleSidebar,
    toggleInspector,
    setInspectorMode: showInspectorMode,
    // The shown tab's tutor goes to the chooser (its store is the active reader's), and the panel shows the tutor.
    chooseAgent: () => {
      currentScope().tutor.getState().setChoosing(true);
      showInspectorMode('tutor');
    },
    // The shown tab's tutor goes to a new empty session; the one it showed stays in the session list.
    newSession: () => currentScope().tutor.getState().setConversation(null),
    // The answer the shown tab's session receives stops (the panel's esc and 중지 do the same).
    stopAnswer: () => stopAnswer(currentScope()),
    // What the context names goes to the next question of the shown tab (the marked sentences, the video's picture, an audio's sentence now); the panel shows the tutor first.
    attach: (only) => {
      const scope = currentScope();
      const t = scope.video.getState();
      const target = only ?? attachTargetOf({ media: t.media, listFocused: t.transcript.listFocused, marked: t.transcript.marked !== null, cueNow: t.activeCueRange !== null });
      const show = () => showInspectorMode('tutor');
      if (target === 'frame') void attachFrame(scope, show);
      else if (target !== undefined) attachCues(scope, show, target === 'cueNow' ? 'now' : undefined);
    },
    // The shown PDF tab's region mode turns on after the tutor is shown (the same way ⌃⌘2 shows it), or off when it is on.
    // The panel is shown without its focus request: the mode's keys (↩, esc) are the stage's, so the focus stays on the pages.
    toggleRegionMode: () =>
      toggleRegionMode(currentScope(), () => {
        chooseTutorMode();
        revealInspector('tutor');
      }),
    // 자료 더하기…: the panel shows the tutor (without the focus request: the composer's text area takes it with the @), the @ goes in, the picker opens.
    addMaterial: () =>
      addMaterial(currentScope(), shownComposerInput(), () => {
        chooseTutorMode();
        revealInspector('tutor');
      }),
    // A session's row becomes its name field: in the reader the 세션 pane shows first (the palette names the tutor's session).
    renameSession: (conversationId) => {
      if (viewKind === 'reader') readerActions.showReaderNav('sessions');
      startRename(conversationId);
    },
    exportSession: (conversationId) => void exportSession(conversationId),
    // At once, with 실행 취소; the focus goes on to the next row when it was on this one (and is still there once it is done).
    deleteSession: (conversationId) => {
      // From the row last pressed, focused or given a menu, which need not be the focused one.
      const acting = useSessionEdit.getState().lastRow;
      void deleteSession(conversationId, acting?.id === conversationId ? neighborRow(conversationId, acting.rowKey) : null);
    },
    openSession: openSessionWith({
      afterEditing,
      scope: (itemId) => readerScopes.get(itemId),
      openTab: (itemId) => useShell.getState().openTabs([itemId]),
      showTutor: () => {
        chooseTutorMode();
        revealInspector('tutor');
      },
    }),
    currentSession: () => (viewKind === 'reader' ? currentScope().tutor.getState().conversationId : null),
    focusedSession: focusedSessionRow,
    showShortcuts: () => void showShortcuts(),
    checkLibrary: () => checkLibrary(false),
    openPalette,
    showInFolder: (itemId) => fileAction('reveal', itemId, () => api().library.showInFolder({ itemId })),
    openExternally: (itemId) => fileAction('open', itemId, () => api().library.openExternally({ itemId })),
    exportCopy: (itemId) => void exportCopy(itemId),
    exportNotes: (itemId) => void exportNotes(itemId),
    shownItem: () => {
      const { view: shown } = useShell.getState();
      return shown.kind === 'reader' ? shown.itemId : null;
    },
    // Opens the edit form on the selected item, showing a folded panel first (inspector/startEditing.ts).
    editInfo: startEditing,
    addToCollection: membershipCommands.add,
    removeFromCollection: (itemIds) => void membershipCommands.remove(itemIds),
    keepOneOfDuplicates: (itemIds) => void duplicateActions.keepOne(itemIds),
    keepAllDuplicates: () => void duplicateActions.keepAll(),
    openSettings: () => void unwrap(api().ui.openSettings()).catch(actionFailed),
    setTextSize,
    ...readerActions,
    ...videoActions,
    translateSelection: reopenSelection,
    focusPane,
    focusSearch: focusQuickSearch,
    findEverywhere: () => useLibrary.getState().setScope(SCOPE_ALL),
    sortBy: (args) => {
      const next = sortFromArgs(sortRef.current, args);
      if (next) setSort(next);
    },
    // ⌘Z / ⇧⌘Z away from a text field: the shown tab's item undoes its newest annotation step, and the reader goes to its page or time (spec 7.6).
    // H U N P E and esc act on the shown tab's annotating.
    annotateStore: () => currentScope().annotate,
    endFrameDrawing: () => endFrameDrawing(currentScope().annotate),
    hasTextSelection: liveTextSelection,
    cancelKeyboardPick: () => cancelPick(currentScope()),
    annotateSelection: (type, color) => void annotateSelection(currentScope(), type, color === undefined ? {} : { color: color as AnnotationColor }),
    noteSelection: () => void annotateSelection(currentScope(), 'highlight', { note: true }),
    editAnnotation: () => {
      const scope = currentScope();
      const id = scope.annotate.getState().selected;
      const rec = id === null ? undefined : annotationsStore.getState().items[scope.id]?.records.get(id);
      // A memo's or a card's words are changed in its row of the time memo pane, not in a pop-over (spec 9.4, 10.5): a video tab draws none.
      if (rec?.type === 'memo' || rec?.type === 'frame') {
        readerActions.showReaderNav('notes');
        patchMemos(scope.video, { editing: rec.id });
        return;
      }
      editSelected(scope.id, scope.annotate, annotationsStore.getState());
    },
    setAnnotationColor: (color) => {
      const scope = currentScope();
      // As the colour menu of the toolbar does (spec 5.2): the colour of the next annotation follows, so the 필기 색 button never names another colour than the one just picked.
      setDrawColor(color as AnnotationColor);
      recolorSelected(scope.id, scope.annotate, annotationsStore.getState(), color as AnnotationColor);
    },
    deleteAnnotation: () => {
      const scope = currentScope();
      deleteSelected(scope.id, scope.annotate, annotationsStore.getState());
    },
    annotationUndo: (action) => {
      const shown = useShell.getState().view;
      const pdf = useReader.getState();
      const video = useVideo.getState();
      runAnnotationUndo(action, {
        itemId: shown.kind === 'reader' ? shown.itemId : null,
        trashed: pdf.noPages.host === 'trashed',
        step: (a, id) => annotationsStore.getState()[a](id),
        follow: (focus) =>
          followUndo(focus, {
            ...(pdf.handle ? { pageNumber: pdf.pdf?.pageNumber ?? 0, jumpToPage: (n: number) => pdf.handle!.jumpToPage(n) } : {}),
            ...(video.handle ? { timeMs: video.timeMs, seekTo: (ms: number) => video.handle!.seekTo(ms) } : {}),
          }),
        flash: (ids) => {
          const it = shown.kind === 'reader' ? annotationsStore.getState().items[shown.itemId] : undefined;
          // A check question brought back (spec 13.8) is a row of the memos list too: it rings and is chosen as a memo is.
          const exists = (id: string) => it?.records.has(id) === true || it?.cards.some((c) => c.id === id) === true;
          if (video.handle) flashMemo(currentScope().video, currentScope().annotate, ids, exists);
          else pdf.handle?.flashAnnotation(ids);
        },
      });
    },
    modal,
  }), [viewKind, blocked, held, pdfOpen, pdfAnnotatable, shownTrashed, annotationTool, annotationSelected, frameDrawing, imageDrawn, videoReady, audioReady, videoPlaying, videoMuted, videoStage, videoCaptions, videoCaptionsOn, attachTarget, regionMode, pdfScroll, historyBack, historyForward, pdfSelection, translationOff, sidebarHidden, showsInspector, inspectorHidden, inspectorMode, tutorConsented, tutorHasMessages, tutorStreaming, sessionFocused, textSize, count, imports, importRunning, backupRunning, startBackup, restoreRunning, startRestore, selectTab, openItems, openAt, revealInLibrary, tabCount, closedOpenable, relink, exportCopy, toggleSidebar, toggleInspector, showShortcuts, checkLibrary, setTextSize, modal, selection.count, selection.available, selection.relinkable, sharedTagPositions, scopeKind, collectionCount, duplicateGroupCount, tagPositions, tagCount, searching, sort.column, sort.direction, columnsShown, trashCount, setSort]);
  useStageLeaves(videoStage, videoReady && viewKind === 'reader' ? (view.kind === 'reader' ? view.itemId : null) : null);
  useMenuCommands(env);
  // What main and the library say about annotations reaches this window's store (another window's save, a restore, a purge); its notices are toasts.
  useEffect(() => {
    const stop = startAnnotationEvents();
    // A close or a quit sends every item's annotations first (spec 7.8); main reads what is left and asks.
    // A card that is gone (deleted, or its creation undone) takes the picture seeded for it out of the cache.
    const stopEvict = evictGonePictures(annotationsStore, (id) => queryClient.removeQueries({ queryKey: imageKey(id) }));
    const stopFlush = startAnnotationFlush((itemId) => queryClient.getQueryData<LibraryItem[]>(keys.items)?.find((i) => i.id === itemId)?.title);
    setAnnotationNoticeHandler((_itemId, notice) =>
      showToast({ kind: 'info', title: notice === 'reloaded' ? t.toast.annotationsReloaded : t.toast.annotationsLimit, testId: `annotation-notice-${notice}` }),
    );
    return () => {
      stop();
      stopEvict();
      stopFlush();
      setAnnotationNoticeHandler(() => undefined);
    };
  }, []);
  useReportContext(env);
  useKeymap(env, !modal);
  const envRef = useRef(env);
  useEffect(() => {
    envRef.current = env;
  });
  // An item deleted for good takes its tab (spec 3.8); a trashed one keeps it and shows the trash notice.
  useLearnEvent('libraryChanged', (change) => {
    if (change.reason !== 'purge') return;
    for (const id of change.itemIds ?? []) {
      useShell.getState().removeTab(id);
      readerScopes.drop(id);
    }
  });
  // The library tab chosen with the pointer hands the focus to the library, as a reader tab hands it to its reader; chosen with
  // the keyboard, or by a command while the focus is in the strip, it stays on the tab.
  const wasLibrary = useRef(view.kind === 'library');
  useEffect(() => {
    const entered = view.kind === 'library' && !wasLibrary.current;
    wasLibrary.current = view.kind === 'library';
    if (!entered || lastInput() === 'keyboard') return;
    if (!(document.activeElement instanceof Element && document.activeElement.closest('.tab-bar'))) return;
    requestAnimationFrame(() => {
      if (document.activeElement instanceof Element && document.activeElement.closest('.tab-bar')) document.querySelector<HTMLElement>('[data-testid="library-table"]')?.focus();
    });
  }, [view.kind]);
  // Every way into the reader passes here, so the table can show that row again on return (spec 3.3).
  const setLastOpened = useLibrary((s) => s.setLastOpened);
  useEffect(() => {
    if (view.kind === 'reader') setLastOpened(view.itemId);
  }, [view, setLastOpened]);

  /**
   * The menu for the table's selection, in table order (right-click selected first, design-spec 7.1): the trash rows' own menu
   * in the trash view (P-10: 복원 · — · 영구 삭제…), the item menu elsewhere.
   */
  const showItemMenu = useCallback(async (itemIds: readonly string[], x: number, y: number) => {
    try {
      const trashView = trashRef.current;
      if (trashView) {
        const rows = splitTrashSelection(trashView, new Set(itemIds));
        const picked = await unwrap(api().ui.showContextMenu({ kind: 'trash', ...rows, x, y }));
        if (picked) runPicked(picked, envRef.current, rows);
        return;
      }
      const picked = await unwrap(api().ui.showContextMenu({ kind: 'item', itemIds: [...itemIds], x, y }));
      if (picked) runPicked(picked, envRef.current, { itemIds });
    } catch (e) {
      actionFailed(e);
    }
  }, []);

  /** Open from the list through the registry: refused while an import or a sheet holds the window (blocked). */
  const openFromList = useCallback((itemIds: readonly string[]) => runCommand('item.open', envRef.current, { itemIds }), []);

  // The screen before the list (first run, or the list-failed notice) had focus and left with it, so focus fell to
  // <body>: hand it to the table, whose grid passes it on to its first row; keyboard users keep their place. The
  // virtualizer draws the rows once it has measured its view, so the hand-over waits one frame (and does nothing if
  // the focus went somewhere meanwhile). An import's rows arrive while it runs: the hand-over waits for its end, so the
  // first row is the newest of them all and not the first one that came.
  const leftWithFocus = useRef(false);
  const handOver = useRef(false);
  const importActive = useJobProgress(importBusy);
  useLayoutEffect(() => {
    if (leftWithFocus.current) handOver.current = true;
    leftWithFocus.current = false;
    // Leaving the library drops the pending hand-over: coming back later must not pull the focus.
    if (view.kind !== 'library') handOver.current = false;
    if (!handOver.current || view.kind !== 'library' || count === 0 || importActive) return;
    handOver.current = false;
    requestAnimationFrame(() => {
      if (document.activeElement === null || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-testid="library-table"]')?.focus();
    });
  }, [view.kind, count, importActive]);

  // Every drag and drop of the window goes through one gate (spec 8.4: a held window ignores drops): the library shows and
  // nothing holds the window. The overlay, the rows, the chips and the sidebar all follow it.
  const dndOpen = view.kind === 'library' && !blocked && !held;
  useEffect(() => setDndGate(dndOpen), [dndOpen]);
  // The second gate (spec 5.3): subtitle files on a shown, playable video tab. PDF and picture tabs take no drop.
  const subsDropOpen = view.kind === 'reader' && videoReady && !blocked && !held;
  const onSubtitleDrop = useCallback((paths: string[], unresolved: number) => {
    if (unresolved > 0) showToast({ kind: 'error', title: t.toast.dropNoPathTitle(unresolved), body: t.toast.dropNoPathBody(commandMention(commandById('file.importManaged'), currentPlatform())), testId: 'drop-failed' });
    if (paths.length > 0) useVideo.getState().handle?.attachPaths(paths);
  }, []);
  useEffect(() => installDndEvents(), []);
  const libraryBar = (place: 'toolbar' | 'head') => (
    <LibraryToolbar
      place={place}
      title={scopeView.label}
      titleTip={scopeView.tooltip}
      items={viewList}
      scoped={scopeView.scoped.length}
      filtered={scopeView.filtered}
      actions={
        <>
          <KeepAllDuplicatesButton />
          {/* The trash view's head (approved mockup): 휴지통 비우기… in 가져오기's place — what is imported goes to 내 라이브러리. */}
          {inTrash ? <EmptyTrashButton /> : <ImportMenuButton />}
          {(tableShown || listPending) && <LibrarySearch disabled={blocked || listPending} />}
          {showsTable && <InspectorToggle pending={listPending} />}
        </>
      }
      trailing={<Launcher />}
    />
  );
  const toolbar = tabsOpen ? <TabBar trailing={<Launcher />} /> : libraryBar('toolbar');
  // N-5: until the first list has arrived the count is unknown, not 0 — show neither the first-run screen nor the
  // list (no empty-library flash). A first read that failed says so where the list would be, with a retry.
  const library = inTrash ? (
    trash.data !== undefined ? (
      <LibraryView items={viewList} onOpen={openFromList} onItemMenu={(itemIds, x, y) => void showItemMenu(itemIds, x, y)} />
    ) : trash.isError ? (
      <ListFailed message={trash.error.message} retrying={trash.isFetching} onRetry={() => void trash.refetch()} focusOnLeave={leftWithFocus} />
    ) : (
      <LibraryLoading />
    )
  ) : items.data === undefined ? (
      listFailure !== null ? (
        <ListFailed message={listFailure} retrying={items.isFetching} onRetry={() => void items.refetch()} focusOnLeave={leftWithFocus} />
      ) : (
        <LibraryLoading />
      )
    ) : count === 0 || busy?.holding ? (
      <EmptyLibrary busy={busy} focusOnLeave={leftWithFocus} />
    ) : (
      <LibraryView items={list} onOpen={openFromList} onItemMenu={(itemIds, x, y) => void showItemMenu(itemIds, x, y)} />
    );

  return (
    <CommandProvider env={env}>
      <ScopeViewProvider view={scopeView}>
      <Shell
        sidebar={view.kind === 'reader' ? <ReaderSidebar key={view.itemId} video={readerKind === 'video' || readerKind === 'audio'} /> : <LibrarySidebar onFilesDrop={onDrop} />}
        sidebarFoot={showsTable ? <TagSelector /> : undefined}
        launcher={<Launcher />}
        toolbar={toolbar}
        head={view.kind === 'library' && tabsOpen ? libraryBar('head') : undefined}
        inspector={showsInspector ? <Inspector mode={inspectorMode} switchable={view.kind === 'reader'} hidden={inspectorHidden} /> : undefined}
        overlays={
          <>
            <Palette />
            {/* Finder → window while the library shows and nothing holds the window; a file drag closes the palette. */}
            <DropOverlay enabled={dndOpen} onDrop={onDrop} intoName={intoRef.current?.name} />
            <SubtitleDropOverlay enabled={subsDropOpen} audio={audioReady} onDrop={onSubtitleDrop} />
            <Toasts />
            {/* Demo recordings only (main sets demo=1 for LEARN_DEMO_OVERLAY=1 in an unpackaged build). */}
            {readWindowParams(location.search).demo && <DemoOverlay />}
          </>
        }
      >
        {view.kind === 'library' && <LibraryPanel tabs={tabsOpen}>{library}</LibraryPanel>}
        <ReaderTabs />
      </Shell>
      </ScopeViewProvider>
      {(items.isSuccess || items.isError) && scopeReady && sidebarReady && <div data-testid="app-ready" data-at={readyAt.current} hidden />}
      <ImportQueueMarker />
    </CommandProvider>
  );
}

/**
 * The library's content: the panel of the library tab while reader tabs exist. The box is always there (the strip appearing or going
 * must not move the list under it to another parent, which would drop its scroll and focus); only its panel attributes come and go.
 */
function LibraryPanel({ tabs, children }: { tabs: boolean; children: ReactNode }) {
  useTabPanelsMounted('library', tabs ? ['library'] : []);
  return (
    <div className="tab-panel" id={tabs ? tabPanelId('library') : undefined} role={tabs ? 'tabpanel' : undefined} aria-labelledby={tabs ? tabId('library') : undefined} data-testid="library-panel">
      {children}
    </div>
  );
}

/** E2E (waitImportIdle): where the import stands for this window — main's state, files being handed over, an end being shown. */
function ImportQueueMarker() {
  const state = useJobProgress((s) => s.import.state);
  const sending = useJobProgress((s) => s.sending);
  const settling = useJobProgress((s) => s.settling > 0);
  return <div data-testid="import-queue" data-state={state} data-sending={sending} data-settling={settling ? 'true' : undefined} hidden />;
}

/**
 * The stage belongs to the video that was shown when it began: when the shown tab stops being that video (another tab, the library,
 * the tab closed or trashed) or the video can no longer play, the stage is asked to end. Main answers with the window state, as always.
 * `shownVideo`: the item of the shown tab while it is a video that plays, else null.
 */
function useStageLeaves(stage: boolean, shownVideo: string | null): void {
  const stageVideo = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!stage) {
      stageVideo.current = undefined;
      return;
    }
    if (stageVideo.current === undefined) stageVideo.current = shownVideo;
    if (shownVideo !== null && shownVideo === stageVideo.current) return;
    void unwrap(api().ui.stage({ action: 'exit' })).catch((e: unknown) => console.warn('[video] leaving the stage failed', e));
  }, [stage, shownVideo]);
}
