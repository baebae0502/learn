// No fake controls (quality spec): every registry command that is enabled in the library — with one item selected, so
// that the 파일 menu's item commands are on — and in the reader runs through its real menu item without a page
// error; the item context-menu commands run through the native menu path, 정보 편집 through the palette (its only
// place), 기본 앱으로 열기 also through its notice button. The rest of the registry is accounted for in COVERED_ELSEWHERE.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { COMMANDS, commandById, type CommandArgs, type CommandId } from '../../packages/domain/src/commands';
import { askViaApi, consentAndChoose, turnEnded } from './tutor-helpers';
import {
  FIXTURES, assignTag, clickToCloseSheet, closeSheet, confirmCalls, createCollection, enabledMenuCommands, expectWindow, importPause, importPaths, isCloseNoise, importResume, importWaiting, imageState, launch, makeTags,
  libraryTab, menuItemEnabled, menuSnapshot, openDialogCalls, openItem, organizeSnapshot, readerTab, recordedPopups, rowByTitle, runMenuCommand, runPalette, saveDialogCalls, sheetReleased, shellCalls, specialRow, stubConfirm,
  closeReaderTab, stageState, stubContextMenu, stubFolderPicker, stubFolderPicks, stubOpenDialog, stubSaveDialog, stubShell, tagChip, trashItems, treeRow, tutorFakeScript, videoReady, videoState, waitImportIdle,
  type MenuNode,
} from './helpers';

const PDF = path.join(FIXTURES, 'sample.pdf');
const PHOTO = path.join(FIXTURES, 'photo-4032.jpg');
const MPEG4 = path.join(FIXTURES, 'sample-mpeg4part2.mp4');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const KO_PDF = path.join(FIXTURES, '한글 경로 (테스트) #1.pdf');
/** The Korean fixture's title (titleFromFile). */
const KO = '한글 경로 (테스트) #1';
const REVEAL = process.platform === 'darwin' ? 'Finder에서 보기' : '폴더에서 보기';

/** Closes what a command opened: sheets by Escape once they rendered, other windows directly, then the palette. */
async function closeTransient(app: ElectronApplication, main: Page): Promise<void> {
  await main.waitForTimeout(250);
  // The settings window main keeps prepared, hidden, is not something a command opened: it stays.
  const shown = new Set(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible()).map((w) => w.webContents.getURL())),
  );
  for (const w of app.windows()) {
    if (w === main || w.isClosed() || (w.url().includes('window=settings') && !shown.has(w.url()))) continue;
    // The ⌘/ sheet window main keeps prepared is a sheet page with nothing in it until a sheet opens.
    if (w.url().includes('window=sheet') && (await w.locator('[data-sheet-root]').count().catch(() => 0)) === 0) continue;
    await w.waitForLoadState('domcontentloaded').catch(() => {});
    if (w.url().includes('window=sheet')) {
      // The sheet handles Escape only after its payload arrived and rendered; wait for it, then for the close.
      await w.locator('[data-sheet-root]').waitFor({ timeout: 5_000 });
      const closed = w.waitForEvent('close');
      await w.keyboard.press('Escape').catch(() => {}); // the window can be gone before the key-up
      await closed;
    } else await w.close().catch(() => {});
  }
  if (await main.getByTestId('palette').count()) await main.keyboard.press('Escape');
  await main.waitForTimeout(150);
}

/** The `?window=` kinds of the windows on screen other than the main one (a prepared settings window is hidden). */
const otherWindows = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed() && w.isVisible())
      .map((w) => /[?&]window=(\w+)/.exec(w.webContents.getURL())?.[1] ?? '')
      .filter((kind) => kind !== 'main'),
  );
const fontSize = (page: Page) =>
  page.evaluate(async () => {
    const r = await window.learn.prefs.get();
    if (!r.ok) throw new Error(`prefs.get failed: ${r.code}`);
    return r.data.fontSize;
  });
/** The application menu's label for a registry command now (main relabels a toggle with its state). */
async function menuLabel(app: ElectronApplication, id: CommandId): Promise<string | null> {
  const flat = (nodes: MenuNode[]): MenuNode[] => nodes.flatMap((n) => [n, ...flat(n.submenu ?? [])]);
  return flat(await menuSnapshot(app)).find((n) => n.id === id)?.label ?? null;
}
/** The id of the live item titled `title`. */
const organizeIdOf = (page: Page, title: string) =>
  page.evaluate(async (t) => {
    const r = await window.learn.library.list();
    return r.ok ? (r.data.find((i) => i.title === t)?.id ?? null) : null;
  }, title);
const escaped = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A value submenu's command runs from one of its rows: this value; the other rows are the menu unit tests'. */
const REPRESENTATIVE_ARGS: Partial<Record<CommandId, CommandArgs>> = { 'library.sortBy': { column: 'year' } };

/** Every command the organise milestone put in the registry: this test runs each of them itself (none is left to another test). */
const M5_COMMANDS: readonly CommandId[] = [
  'collection.new', 'collection.newChild', 'collection.rename', 'collection.importInto', 'collection.delete', 'collection.addItems', 'collection.removeItems',
  'tag.color1', 'tag.color2', 'tag.color3', 'tag.color4', 'tag.color5', 'tag.color6', 'tag.color7', 'tag.color8',
  'tag.rename', 'tag.setColor', 'tag.clearColor', 'tag.delete', 'tags.clearFilter', 'library.findEverywhere', 'library.sortBy',
] as CommandId[];

/** Every command the trash, duplicates, library check, backup and import queue put in the registry (M6): each runs here, none is left to another test. */
const M6_COMMANDS: readonly CommandId[] = [
  'item.trash', 'item.restore', 'trash.empty', 'duplicates.keepOne', 'duplicates.keepOneAll', 'file.checkLibrary', 'file.backup', 'file.restore', 'file.cancelImport',
] as CommandId[];

/**
 * Every command the PDF reader v2 and the selection translation put in the registry (M7a; `git diff bede719 HEAD -- packages/domain/src/commands.ts`):
 * the fifteen reader.* commands run in the menu loop's reader pass, 선택한 글 번역 is the palette's and is named in COVERED_ELSEWHERE.
 */
const M7A_COMMANDS: readonly CommandId[] = [
  'reader.zoomAuto', 'reader.zoomPageWidth', 'reader.zoomPageFit', 'reader.rotateCw', 'reader.rotateCcw', 'reader.goToPage',
  'reader.findNext', 'reader.findPrevious', 'reader.findSelection', 'reader.showThumbnails', 'reader.showOutline',
  'reader.pageColorAuto', 'reader.pageColorOriginal', 'reader.pageColorSepia', 'reader.pageColorDark',
  'translation.translateSelection',
] as CommandId[];

/**
 * Every command the tabs put in the registry (M7b; the history and view-mode commands joined it with theirs): the menu loop leaves them
 * to a block of their own at its end, because running them in the loop would change what the loop runs on (a tab switch, a closed
 * window, a new tab). Each ran there, from the menu, the tab menu or the palette (`tab.moveLeft` / `tab.moveRight`).
 */
const M7B_COMMANDS: readonly CommandId[] = [
  'item.openInBackground', 'tab.close', 'tab.reopenClosed', 'tab.next', 'tab.previous',
  'tab.goTo2', 'tab.goTo3', 'tab.goTo4', 'tab.goTo5', 'tab.goTo6', 'tab.goTo7', 'tab.goTo8', 'tab.last',
  'tab.moveLeft', 'tab.moveRight', 'tab.closeOthers', 'tab.revealInLibrary', 'nav.historyBack', 'nav.historyForward',
  'reader.scrollVertical', 'reader.scrollHorizontal', 'reader.scrollPage', 'reader.spreadNone', 'reader.spreadOdd', 'reader.spreadEven',
] as CommandId[];

/**
 * The three backgrounds the picture reader's 보기 menu holds (M7c): only a drawn picture enables them, so the menu loop (a PDF) never
 * reaches them; a block of their own runs each from the menu bar on a picture.
 */
const M7C_COMMANDS: readonly CommandId[] = ['reader.imageBackgroundLight', 'reader.imageBackgroundDark', 'reader.imageBackgroundChecker'] as CommandId[];

/**
 * The video reader's keys (M8a spec 10): no menu item (a bare letter is never a menu accelerator), so the menu loop never reaches them. A block
 * of their own opens a video and runs each one from the palette, which lists them with their keys (esc, 전체 화면 끝내기, is not in the palette: it runs from its key on the stage).
 */
const M8A_COMMANDS: readonly CommandId[] = [
  'video.playPause', 'video.back10', 'video.forward10', 'video.back5', 'video.forward5', 'video.frameBack', 'video.frameForward', 'video.slower', 'video.faster', 'video.toggleMute',
  'video.toggleFullScreen', 'video.exitFullScreen', 'video.toggleCaptions', 'video.addSubtitles',
] as CommandId[];

/**
 * T1a's commands (the tutor, spec 11): each one is run here — the menu bar's in the reader pass below (세션 보기 among them), 에이전트 고르기…
 * (the palette's) after the consent, 새 세션 (the palette's) after a question, 답 중지 (the palette's) while an answer comes, 이름 바꾸기 from a
 * session row's menu and from the palette — and none is left to another test. item.trash's session way (세션 삭제) runs from a session row's
 * menu too. The ledger's assertions below read this list.
 */
const T1A_COMMANDS: readonly CommandId[] = ['view.inspectorInfo', 'view.inspectorTutor', 'reader.showSessions', 'tutor.newSession', 'tutor.chooseAgent', 'tutor.stop', 'session.rename'];

/**
 * M8b's command (the video's frame for the next question, spec 9.1): it has a menu item (편집), so the video block below runs it from the menu bar
 * with the consent given, and the ledger reads this list. Its audio rules (off for an audio, the stage, an answer coming) are tutor-frame.spec's.
 */
const M8B_COMMANDS: readonly CommandId[] = ['tutor.attach'];

/**
 * T1b's commands: 영역 붙이기 (spec 4.1) is a PDF tab's menu item, which turns the region mode on and off with the consent given; 자료 더하기… (spec 5.1)
 * is the palette's alone, off while 정보 is shown and on with the tutor, and puts an @ in the composer.
 */
const T1B_COMMANDS: readonly CommandId[] = ['tutor.attachRegion', 'tutor.addMaterial'];

/**
 * M9a's commands. ⌘Z and ⇧⌘Z (spec 7.6, P-7) are 편집 menu items, enabled in both views and while blocked: the loops above run each from the menu bar
 * (a text field's undo, the item's annotations, and nothing to undo, are annotation-save.spec's and the field specs' cases). The six tool commands (spec 5.4,
 * Task 11) are the palette's and a PDF tab's keys, run in the PDF block below (the tool is read from the context main has been told). 필기 보기 (⌥⌘4, Task 16) is a PDF tab's 보기 item (and a time reader's, Task 17: 시간 메모 보기): the reader pass below runs it from the menu bar and the ledger reads it as a reader.* id.
 * 현재 시간에 메모 (⇧⌘M, Task 17) and 정지 화면으로 메모 (Task 18, no key) are the video commands with a menu item (편집 묶음 3): the video block runs them from the menu bar (the audio test below runs the first and finds the second off), and the pen and the eraser are run again in the drawing mode. The six rows of the selection menu and the annotation menu (spec 5.5, 15) run in the PDF block through the stubbed native popup: each is picked, and its mark is made, recoloured, opened or deleted.
 */
const M9A_COMMANDS: readonly CommandId[] = ['edit.undo', 'edit.redo', 'annotate.highlight', 'annotate.underline', 'annotate.note', 'annotate.pen', 'annotate.eraser', 'annotate.select', 'annotate.highlightSelection', 'annotate.underlineSelection', 'annotate.noteSelection', 'annotation.setColor', 'annotation.edit', 'annotation.delete', 'reader.showNotes', 'video.addMemo', 'video.frameMemo', 'item.exportNotes'];

/**
 * M9b's command. 내보내기… (spec 13.11) is a session row's menu item and the palette's 세션 내보내기… (no menu-bar item, no key): the session block
 * runs it from both, through the stubbed save panel, and reads the file each wrote. Its file's text is session-export.spec's.
 */
const M9B_COMMANDS: readonly CommandId[] = ['session.export'];

/**
 * Enabled in the library with one row selected, but running them here would trash the one sample the rest of the loop
 * (and the reader pass) needs: ⌘⌫ is 휴지통으로 이동. Their test is the COVERED_ELSEWHERE entry of the same id.
 */
const DESTRUCTIVE: ReadonlySet<CommandId> = new Set<CommandId>(['item.trash']);

/**
 * Commands this test does not run, each with the test that does (`<spec file> › <test title>`): F6 / ⇧F6 are keys of
 * the renderer keymap, with no menu item to click.
 */
const COVERED_ELSEWHERE: Partial<Record<CommandId, string>> = {
  // Palette only, and only with text selected in the page: translation.spec selects a sentence, closes the pop-up and brings it back through the palette (R-1).
  'translation.translateSelection': 'translation.spec.ts › 선택한 글 번역 from the palette shows the pop-up again for the selected text',
  'view.nextPane': 'keyboard.spec.ts › F6 / ⇧F6 cycle sidebar ↔ content, also out of a text field; a folded sidebar is skipped',
  'view.previousPane': 'keyboard.spec.ts › F6 / ⇧F6 cycle sidebar ↔ content, also out of a text field; a folded sidebar is skipped',
};

test('every registry command runs without a page error (library and reader menus with a selection, item menu, palette, notice buttons)', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const errors: string[] = [];
  const watch = (p: Page) => {
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
    p.on('console', (m) => {
      // pdf.js's own line for a getPage in flight when a document is closed on purpose; nothing else is let through.
      if (m.type() === 'error' && !isCloseNoise(m.text())) errors.push(`${p.url()}: ${m.text()}`);
    });
  };
  watch(page);
  for (const p of app.windows()) if (p !== page) watch(p); // the prepared settings window
  app.on('window', watch);
  const sidebar = () => page.getByTestId('shell').getAttribute('data-sidebar');
  const inspector = () => page.getByTestId('shell').getAttribute('data-inspector');
  const searchInput = page.getByTestId('search-field').getByRole('searchbox');
  const findField = page.getByTestId('pdf-find-field').getByRole('searchbox');
  const findCount = page.getByTestId('pdf-find-count');
  let selectedWord = '';
  /** The state a reader find command acts on: a query with its first match current (⇧⌘G: its second), or a word selected in the page (⌘E). */
  const prepareFind = async (id: CommandId) => {
    if (id === 'reader.findSelection') {
      await expect(page.locator('.page[data-page-number="1"] .textLayer span').first()).toBeAttached(); // the text layer is drawn after the canvas
      selectedWord = await page.evaluate(() => {
        const text = [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')].map((s) => s.firstChild).find((n): n is Text => n instanceof Text && /\w{4,}/.test(n.data))!;
        const at = text.data.search(/\w{4,}/);
        const word = /\w+/.exec(text.data.slice(at))![0];
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + word.length);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        return word;
      });
      return;
    }
    if (id !== 'reader.findNext' && id !== 'reader.findPrevious') return;
    // A search starts from the page in view: back to page 1 first, so its first match is the first one.
    await page.getByTestId('pdf-page-field').fill('1');
    await page.getByTestId('pdf-page-field').press('Enter');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', '1');
    await runMenuCommand(app, 'library.find');
    await findField.fill(''); // a new search each time: the same text again would keep the match it was on
    await findField.fill('page');
    await expect(findCount).toHaveText(/^1 \/ \d+$/);
    if (id === 'reader.findPrevious') {
      await runMenuCommand(app, 'reader.findNext');
      await expect(findCount).toHaveText(/^2 \/ \d+$/);
    }
  };
  /** The reader shows a PDF now: the shared keys act on it, not on the text size. */
  const scale = async () => Number(await page.getByTestId('pdf-viewer').getAttribute('data-scale'));
  let scaleBefore = 0;
  let inspectorBefore: string | null = null;
  const readerOpen = async () => (await page.getByTestId('pdf-viewer').count()) > 0;
  /** Named copies under derived/open/<uuid>/ with the type's extension. */
  const openDir = path.join(testInfo.outputPath('library'), 'derived', 'open');
  const namedCopy = (file: string) => expect.stringMatching(new RegExp(`^${escaped(openDir)}[\\\\/][0-9a-f-]{36}[\\\\/]${escaped(file)}$`));
  const lastShell = async () => (await shellCalls(app)).at(-1) ?? null;
  const exported = testInfo.outputPath('exported');
  fs.mkdirSync(exported, { recursive: true });
  const exportFromMenu = path.join(exported, 'from-menu.pdf');
  const exportFromItemMenu = path.join(exported, 'from-item-menu.pdf');
  let filedId = '';
  let filing = '';
  /** What each command must visibly have done, beyond running without an error. */
  const effects: Partial<Record<CommandId, () => Promise<void>>> = {
    'app.settings': () => expect.poll(() => otherWindows(app)).toContain('settings'),
    'app.shortcuts': () => expect.poll(() => otherWindows(app)).toContain('sheet'),
    // 라이브러리 점검… (spec 7.1): a fresh check in its sheet (문제가 없습니다 here); closeTransient closes it with esc.
    'file.checkLibrary': () => expect.poll(() => otherWindows(app)).toContain('sheet'),
    'app.palette': () => expect(page.getByTestId('palette')).toBeVisible(),
    // 새 컬렉션 starts the row in the tree and names it in place; esc drops it (collections.spec creates one for real).
    'collection.new': async () => {
      await expect(page.getByTestId('rename-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('rename-input')).toHaveCount(0);
    },
    // Both states: hidden, then shown again by the same command.
    'view.toggleSidebar': async () => {
      await expect.poll(sidebar).toBe('hidden');
      await runMenuCommand(app, 'view.toggleSidebar');
      await expect.poll(sidebar).toBe('shown');
    },
    // The item panel, both states as for the sidebar; the menu item says what it will do next. The library hides the panel
    // from where it stood (shown, 1440 wide) and the reader likewise: the command flips the state it found, and a second
    // run puts it back (a narrower window shows a folded panel on demand instead).
    'view.toggleInspector': async () => {
      const first = inspectorBefore === 'shown' ? 'hidden' : 'shown';
      const next = (state: string) => (state === 'hidden' ? '오른쪽 패널 보기' : '오른쪽 패널 가리기');
      await expect.poll(inspector).toBe(first);
      await expect.poll(() => menuLabel(app, 'view.toggleInspector')).toBe(next(first));
      await runMenuCommand(app, 'view.toggleInspector');
      await expect.poll(inspector).toBe(inspectorBefore!);
      await expect.poll(() => menuLabel(app, 'view.toggleInspector')).toBe(next(inspectorBefore!));
    },
    // ⌃⌘1 and ⌃⌘2 (T1a): the reader's right panel shows 정보 or 튜터. The tutor's run puts 정보 back, so the rest of this test reads the info panel as before.
    'view.inspectorInfo': () => expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info'),
    'view.inspectorTutor': async () => {
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
    },
    // One key, two views (P-9): the library's quick search field, or the reader's find bar with its field focused.
    'library.find': async () => {
      if (await readerOpen()) await expect(findField).toBeFocused();
      else await expect(searchInput).toBeFocused();
    },
    // Each find command is run from a state it can change (see `prepareFind`): the current match moves, or the word is taken.
    'reader.findNext': () => expect(page.getByTestId('pdf-find-count')).toHaveText(/^2 \/ \d+$/),
    'reader.findPrevious': () => expect(page.getByTestId('pdf-find-count')).toHaveText(/^1 \/ \d+$/),
    'reader.findSelection': () => expect(findField).toHaveValue(selectedWord),
    'reader.showThumbnails': () => expect(page.getByTestId('pdf-thumbnails')).toBeVisible(),
    // sample.pdf has no outline: the sidebar says so.
    'reader.showOutline': () => expect(page.getByTestId('reader-sidebar-empty')).toContainText('이 PDF에는 목차가 없습니다'),
    // No question asked yet in this pass: the 세션 pane says where sessions come from.
    // The sample has no annotations: the pane says where they come from.
    'reader.showNotes': () => expect(page.getByTestId('notes-empty')).toContainText('필기가 없습니다'),
    'reader.showSessions': () => expect(page.getByTestId('reader-sessions-empty')).toContainText('세션이 없습니다'),
    // 보기 › 정렬 기준 ▸ 연도: the column row keeps the direction, so the table is sorted by 연도, newest first as it was.
    'library.sortBy': () => expect(page.locator('[data-testid="column-header"][data-col="year"]')).toHaveAttribute('aria-sort', 'descending'),
    // 컬렉션에 추가 ▸ 전수 시험: the selected sample is filed there (main has it, not only the screen).
    'collection.addItems': () => expect.poll(async () => (await organizeSnapshot(page)).members[filing] ?? []).toEqual([filedId]),
    // A pref round trip: ⌘+ and ⌘− in menu order, 13 → 14 → 13. In the reader the same keys zoom: the scale is a number, not a fit mode, and the pref stays.
    'view.textBigger': async () => {
      if (await readerOpen()) await expect.poll(scale).toBeGreaterThan(scaleBefore);
      else await expect.poll(() => fontSize(page)).toBe(14);
    },
    'view.textSmaller': async () => {
      if (await readerOpen()) await expect.poll(scale).toBeLessThan(scaleBefore);
      else await expect.poll(() => fontSize(page)).toBe(13);
    },
    // The reader's own: each does what its name says on the open PDF (run in registry order, so the page colours end on 어둡게).
    'view.textReset': async () => {
      if (await readerOpen()) await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
    },
    'reader.zoomAuto': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto'),
    'reader.zoomPageWidth': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'page-width'),
    'reader.zoomPageFit': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'page-fit'),
    'reader.rotateCw': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90'),
    'reader.rotateCcw': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0'),
    'reader.goToPage': async () => {
      await expect(page.getByTestId('pdf-page-field')).toBeFocused();
      await page.getByTestId('pdf-stage').focus();
    },
    'reader.pageColorAuto': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', /^(original|dark)$/),
    'reader.pageColorOriginal': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'original'),
    'reader.pageColorSepia': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'sepia'),
    'reader.pageColorDark': () => expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark'),
    // The 파일 menu's item commands, on the selected sample.
    'item.showInFolder': () => expect.poll(lastShell).toEqual(['reveal', namedCopy('sample.pdf')]),
    'item.openExternally': () => expect.poll(lastShell).toEqual(['open', namedCopy('sample.pdf')]),
    // A sample with no notes: no panel opens, and the notice says so (spec 12.1). The reader's pass runs it on the shown tab.
    'item.exportNotes': async () => {
      await expect(page.getByTestId('export-notes-none').last()).toBeVisible();
    },
    'item.exportCopy': async () => {
      await expect.poll(() => saveDialogCalls(app)).toBe(1);
      await expect(page.getByTestId('export-done').last()).toBeVisible();
      expect(fs.existsSync(exportFromMenu)).toBe(true);
      expect(fs.readFileSync(exportFromMenu).equals(fs.readFileSync(PDF))).toBe(true);
    },
  };
  try {
    filedId = (await importPaths(page, [PDF]))[0]!.id;
    filing = await createCollection(page, '전수 시험'); // 컬렉션에 추가 ▸ runs from one of its rows: this collection's
    await stubOpenDialog(app, []); // import dialogs come back empty
    await stubShell(app); // no Finder and no other app on CI: main's shell calls are recorded instead
    await stubSaveDialog(app, exportFromMenu);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as typeof dialog.showMessageBox;
    });
    const ran = new Set<CommandId>();
    for (const view of ['library', 'reader'] as const) {
      if (view === 'library') {
        // The 파일 menu's item commands are judged on the table selection: select the row, then wait for main's menu
        // (the renderer reports the selection asynchronously; the list below is read once).
        await rowByTitle(page, 'sample').click();
        await expect(rowByTitle(page, 'sample')).toHaveAttribute('aria-selected', 'true');
        await expect.poll(() => menuItemEnabled(app, 'item.showInFolder')).toBe(true);
      } else {
        // The library pass ends with a sheet (단축키): on macOS main holds the window for up to 250 ms after it closes and
        // refuses a double-click in that gap, so the reader never opened (Mac run 41380108893).
        await sheetReleased(page);
        await openItem(page, 'sample'); // a double-click: a single click only selects
        // The menu is read once below: wait until the reader is up and main's menu has followed.
        await expect(page.locator('[data-testid="tab"][aria-selected="true"]')).toBeVisible();
        await expect.poll(() => menuLabel(app, 'library.find')).toBe('찾기');
        // The reader's commands follow the PDF's pages, which main hears of a moment after the toolbar shows.
        await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
        await expect.poll(() => menuItemEnabled(app, 'reader.rotateCw')).toBe(true);
      }
      const ids = (await enabledMenuCommands(app)).sort((a, b) => Number(a === 'nav.back') - Number(b === 'nav.back')); // leave the reader last
      expect(ids.length).toBeGreaterThan(3);
      const libraryOnly = ids.filter((id) => id.startsWith('item.') || id === 'collection.addItems' || id === 'library.find' || id === 'library.sortBy' || id === 'view.toggleInspector');
      // Spec 6: the 자료 commands, 컬렉션에 추가, ⌘F, 정렬 기준 and the item panel belong to the library view; the reader's menu has them greyed.
      // The reader's own commands (zoom modes, rotation, page colours, 쪽으로 이동…, the find keys, the sidebar lists) are on there and nowhere else.
      // ⌘F (찾기) and ⌥⌘I (the reader's own panel) are the library commands that are also on in the reader.
      const readerOwn = ids.filter((id) => id.startsWith('reader.'));
      if (view === 'library') expect(readerOwn).toEqual([]);
      else expect(readerOwn.sort()).toEqual(COMMANDS.filter((c) => c.id.startsWith('reader.') && !M7C_COMMANDS.includes(c.id)).map((c) => c.id).sort()); // a PDF's: the picture's backgrounds are off
      if (view === 'library') expect(libraryOnly.sort()).toEqual(['collection.addItems', 'item.exportCopy', 'item.exportNotes', 'item.openExternally', 'item.openInBackground', 'item.showInFolder', 'item.trash', 'library.find', 'library.sortBy', 'view.toggleInspector']);
      else expect(libraryOnly.sort()).toEqual(['item.exportNotes', 'library.find', 'view.toggleInspector']); // ⌥⌘I is the reader's too while a PDF is open; 필기 내보내기… takes the shown tab
      for (const id of ids) {
        if (DESTRUCTIVE.has(id) || M7B_COMMANDS.includes(id)) continue; // the tab commands have a block of their own below
        if (id === 'collection.addItems') await expect.poll(() => menuItemEnabled(app, `collection.addItems?collectionId=${filing}`)).toBe(true); // the menu bar is rebuilt after the collection exists
        if (view === 'reader') scaleBefore = await scale();
        if (id === 'view.toggleInspector') inspectorBefore = await inspector();
        if (view === 'reader') await prepareFind(id);
        await runMenuCommand(app, id, id === 'collection.addItems' ? { collectionId: filing } : REPRESENTATIVE_ARGS[id]);
        await effects[id]?.();
        await closeTransient(app, page);
        ran.add(id);
      }
    }
    await expect(page.getByTestId('library-table')).toBeVisible(); // nav.back ran last
    // ⌘0 is enabled only away from 13: one more round trip for it, restored to 13.
    await runMenuCommand(app, 'view.textBigger');
    await expect.poll(() => fontSize(page)).toBe(14);
    await runMenuCommand(app, 'view.textReset');
    await expect.poll(() => fontSize(page)).toBe(13);
    ran.add('view.textReset');

    // 이 컬렉션에서 빼기 is on only inside a collection: view the one the sample was just filed into, run it from the menu bar.
    await treeRow(page, filing).click();
    await rowByTitle(page, 'sample').click();
    await runMenuCommand(app, 'collection.removeItems');
    await expect(page.getByTestId('undo-toast')).toContainText('‘전수 시험’\u2060에서 자료 1개를 뺐습니다.');
    await expect.poll(async () => (await organizeSnapshot(page)).members[filing] ?? []).toEqual([]);
    await specialRow(page, 'all').click();
    ran.add('collection.removeItems');

    // The item context menu, through the native menu path: 열기, Finder에서 보기, 사본 내보내기… (design-spec 7.3).
    // A right-click selects the row first (spec 3.3).
    await stubContextMenu(app, '열기');
    await rowByTitle(page, 'sample').click({ button: 'right' });
    await expect(page.getByTestId('pdf-viewer')).toBeVisible();
    ran.add('item.open');
    await runMenuCommand(app, 'nav.back');
    const before = (await shellCalls(app)).length;
    await stubContextMenu(app, REVEAL);
    await rowByTitle(page, 'sample').click({ button: 'right' });
    await expect.poll(async () => (await shellCalls(app)).length).toBe(before + 1);
    expect(await lastShell()).toEqual(['reveal', namedCopy('sample.pdf')]);
    // 사본 내보내기… from the item menu: one more save panel, and the whole copy at the path it answered.
    await stubSaveDialog(app, exportFromItemMenu); // calls recorded from none again
    await stubContextMenu(app, '사본 내보내기…');
    await rowByTitle(page, 'sample').click({ button: 'right' });
    await expect.poll(() => saveDialogCalls(app)).toBe(1);
    await expect.poll(() => fs.existsSync(exportFromItemMenu)).toBe(true);
    expect(fs.readFileSync(exportFromItemMenu).equals(fs.readFileSync(PDF))).toBe(true);

    // 다시 연결… (first in the item menu for a linked item whose file is gone): the dialog picks the moved file.
    const src = testInfo.outputPath('src');
    fs.mkdirSync(src, { recursive: true });
    const linked = path.join(src, 'linked.pdf');
    fs.copyFileSync(PDF, linked);
    await importPaths(page, [linked], { mode: 'linked', allowDuplicate: true });
    await expect(page.getByTestId('item-row')).toHaveCount(2);
    const moved = path.join(src, 'moved.pdf');
    fs.renameSync(linked, moved);
    await stubOpenDialog(app, [moved]);
    await stubContextMenu(app, '다시 연결…');
    await rowByTitle(page, 'linked').click({ button: 'right' });
    await expect.poll(() => openDialogCalls(app)).toBe(1);
    await expect.poll(() => page.evaluate(async () => {
      const r = await window.learn.library.list();
      return r.ok ? r.data.filter((i) => i.storageMode === 'linked').map((i) => i.availability) : null;
    })).toEqual(['available']);
    ran.add('item.relink');

    // 정보 편집 lives in the palette (and the panel's pencil): ⌘K, its name, ↩ opens the form; 취소 closes it. No title
    // matches the query, so the cursor is on the first command row, above the 라이브러리에서 검색 row.
    await rowByTitle(page, 'sample').click();
    await runMenuCommand(app, 'app.palette');
    await expect(page.getByTestId('palette-input')).toBeFocused(); // the keys go to the field that has the focus when they arrive
    await page.keyboard.type('정보 편집');
    await expect(page.getByTestId('palette-result')).toHaveCount(0);
    await expect(page.locator('.palette [role="option"][data-focused]')).toHaveAttribute('data-command-id', 'item.editInfo');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('info-editor')).toBeVisible();
    await page.getByTestId('editor-cancel').click();
    await expect(page.getByTestId('info-editor')).toHaveCount(0);
    ran.add('item.editInfo');

    // 기본 앱으로 열기 is also a notice button (the unplayable video, 10.7); it runs the same registry command.
    await importPaths(page, [MPEG4]);
    await openItem(page, 'sample-mpeg4part2');
    const opens = (await shellCalls(app)).length;
    await page.getByTestId('codec-open').click();
    await expect.poll(async () => (await shellCalls(app)).length).toBe(opens + 1);
    const [kind, opened] = (await lastShell())!;
    expect(kind).toBe('open');
    expect(opened).toMatch(/[\\/]derived[\\/]open[\\/][0-9a-f-]{36}[\\/]sample-mpeg4part2\.mp4$/);
    expect(fs.existsSync(opened)).toBe(true);
    await runMenuCommand(app, 'nav.back');

    // Tag commands, on tags made for the purpose: 1 from 파일 › 색 태그 ▸ (the other seven keys further down), the chip menu's
    // rows through the native menu path, 태그 선택 해제 through the palette.
    await rowByTitle(page, 'sample').click();
    const sampleId = await page.evaluate(async () => {
      const r = await window.learn.library.list();
      return r.ok ? (r.data.find((i) => i.title === 'sample')?.id ?? null) : null;
    });
    const [coloured, plain] = await makeTags(page, [{ name: '중요', slot: 1 }, { name: '복습' }]);
    await expect.poll(() => menuItemEnabled(app, 'tag.color1')).toBe(true);
    await runMenuCommand(app, 'tag.color1');
    await expect.poll(async () => (await organizeSnapshot(page)).tagged[coloured]).toEqual([sampleId]);
    ran.add('tag.color1');
    await assignTag(page, plain!, [sampleId!]);
    await stubContextMenu(app, ['색 지정', '3 초록']);
    await tagChip(page, plain!).click({ button: 'right' });
    await expect.poll(async () => (await organizeSnapshot(page)).tags.find((t) => t.id === plain)?.position).toBe(3);
    ran.add('tag.setColor');
    await stubContextMenu(app, '색 해제');
    await tagChip(page, plain!).click({ button: 'right' });
    await expect.poll(async () => (await organizeSnapshot(page)).tags.find((t) => t.id === plain)?.position).toBeNull();
    ran.add('tag.clearColor');
    await stubContextMenu(app, '이름 바꾸기');
    await tagChip(page, plain!).click({ button: 'right' });
    await expect(page.getByTestId('tag-rename-input')).toBeFocused();
    await page.keyboard.press('Escape');
    ran.add('tag.rename');
    await tagChip(page, plain!).click(); // the filter, so there is one to clear
    await expect(tagChip(page, plain!)).toHaveAttribute('aria-pressed', 'true');
    await runPalette(page, app, '태그 선택 해제', 'tags.clearFilter');
    await expect(tagChip(page, plain!)).toHaveAttribute('aria-pressed', 'false');
    ran.add('tags.clearFilter');
    await stubConfirm(app, 'confirm');
    await stubContextMenu(app, '태그 삭제…');
    await tagChip(page, plain!).click({ button: 'right' });
    await expect(page.getByTestId(`tag-chip-${plain}`)).toHaveCount(0);
    ran.add('tag.delete');

    {
      // The collection commands, on a collection made for the purpose, through the native menu path of its tree row (a right
      // click selects the row first, so each command acts on it).
      const parent = await createCollection(page, '정리 시험');
      await expect(treeRow(page, parent)).toBeVisible();
      const nameField = page.getByTestId('rename-input');

      await stubContextMenu(app, commandById('collection.newChild').label);
      await treeRow(page, parent).click({ button: 'right' });
      await expect(nameField).toBeFocused();
      await page.keyboard.type('하위');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await organizeSnapshot(page)).collections.some((c) => c.name === '하위' && c.parentId === parent)).toBe(true);
      ran.add('collection.newChild');

      await stubContextMenu(app, commandById('collection.rename').label);
      await treeRow(page, parent).click({ button: 'right' });
      await expect(nameField).toBeFocused();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('정리 시험 2');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await organizeSnapshot(page)).collections.find((c) => c.id === parent)?.name).toBe('정리 시험 2');
      ran.add('collection.rename');

      await stubOpenDialog(app, [KO_PDF]);
      await stubContextMenu(app, commandById('collection.importInto').label);
      await treeRow(page, parent).click({ button: 'right' });
      await expect.poll(async () => (await organizeSnapshot(page)).members[parent]?.length ?? 0).toBe(1);
      ran.add('collection.importInto');

      // 휴지통으로 이동 (M6 spec 4.2): no question; the collection (and its child) go to the trash, 실행 취소 brings them back.
      await stubConfirm(app, 'confirm');
      await stubContextMenu(app, commandById('collection.delete').label);
      await treeRow(page, parent).click({ button: 'right' });
      await expect(treeRow(page, parent)).toHaveCount(0);
      expect(await confirmCalls(app)).toEqual([]);
      await expect(page.getByTestId('undo-toast')).toContainText('‘정리 시험 2’ 컬렉션을 휴지통으로 옮겼습니다');
      await page.getByTestId('undo-action').click();
      await expect(treeRow(page, parent)).toBeVisible();
      ran.add('collection.delete');

      // The other seven colour keys, from 파일 › 색 태그 ▸ on the selected sample (1 ran above): each puts its slot's tag on it.
      await specialRow(page, 'all').click();
      await rowByTitle(page, 'sample').click();
      const target = await page.evaluate(async () => {
        const r = await window.learn.library.list();
        return r.ok ? (r.data.find((i) => i.title === 'sample')?.id ?? null) : null;
      });
      const slots = await makeTags(page, [2, 3, 4, 5, 6, 7, 8].map((n) => ({ name: `색 ${n}`, slot: n })));
      for (const [i, id] of slots.entries()) {
        const command = `tag.color${i + 2}` as CommandId;
        await runMenuCommand(app, command);
        await expect.poll(async () => (await organizeSnapshot(page)).tagged[id] ?? [], { message: command }).toEqual([target]);
        ran.add(command);
      }

      // 내 라이브러리 전체에서 찾기: listed in the palette only for a search outside 내 라이브러리; it keeps the query.
      await treeRow(page, parent).click();
      await runMenuCommand(app, 'library.find');
      await expect(searchInput).toBeFocused(); // keys go where the focus is when they arrive
      await page.keyboard.type('zzzz');
      await runPalette(page, app, '내 라이브러리 전체에서 찾기', 'library.findEverywhere');
      await expect(specialRow(page, 'all')).toHaveAttribute('aria-selected', 'true');
      await expect(searchInput).toHaveValue('zzzz');
      await page.getByTestId('search-field-clear').click();
      ran.add('library.findEverywhere');
    }

    {
      // The trash (M6 spec 4). ⌘⌫ has two names: 휴지통으로 이동 in the library (menu bar, then undone), 영구 삭제… in the trash view.
      const trashToast = page.getByTestId('trash-undo');
      await rowByTitle(page, 'sample-mpeg4part2').click();
      await expect.poll(() => menuLabel(app, 'item.trash')).toBe('휴지통으로 이동');
      await runMenuCommand(app, 'item.trash');
      await expect(trashToast).toContainText('휴지통으로 옮겼습니다');
      await expect(rowByTitle(page, 'sample-mpeg4part2')).toHaveCount(0);
      ran.add('item.trash');

      // 복원 is a row-menu command (and the panel's button): the trashed row's menu picks it.
      await specialRow(page, 'trash').click();
      await stubContextMenu(app, '복원');
      await rowByTitle(page, 'sample-mpeg4part2').click({ button: 'right' });
      await expect(specialRow(page, 'trash')).toHaveCount(0);
      await expect(page.getByTestId('toolbar-title')).toHaveText('내 라이브러리');
      await expect(rowByTitle(page, 'sample-mpeg4part2')).toBeVisible();
      ran.add('item.restore');

      // The second name: in the trash view the same ⌘⌫ asks the permanent-delete question in its sheet, and 영구 삭제 answers it.
      await trashItems(page, [(await organizeIdOf(page, 'sample-mpeg4part2'))!]);
      await specialRow(page, 'trash').click();
      await rowByTitle(page, 'sample-mpeg4part2').click();
      await expect.poll(() => menuLabel(app, 'item.trash')).toBe('영구 삭제…');
      const purge = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'item.trash'));
      await clickToCloseSheet(purge, purge.getByTestId('purge-confirm'));
      await expect(page.getByTestId('purge-done')).toHaveText('자료 1개를 영구히 삭제했습니다');
      await expect(specialRow(page, 'trash')).toHaveCount(0);

      // 휴지통 비우기…: one more item in the trash, then the whole trash is asked about and emptied.
      await trashItems(page, [(await organizeIdOf(page, KO))!]);
      await specialRow(page, 'trash').click();
      await expect(page.getByTestId('item-row')).toHaveCount(1);
      const emptied = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'trash.empty'));
      await expect(emptied.getByTestId('purge-title')).toHaveText('휴지통을 비우겠습니까?');
      await clickToCloseSheet(emptied, emptied.getByTestId('purge-confirm'));
      await expect(page.getByTestId('purge-done').last()).toHaveText('휴지통을 비웠습니다');
      await expect(page.getByTestId('toolbar-title')).toHaveText('내 라이브러리');
      ran.add('trash.empty');

      // 중복 정리: the same file imported twice more makes two groups. 모두 정리 from the palette keeps the earliest of each (undone by
      // its toast), 하나만 남기고 휴지통으로 from a row menu of 중복 항목 cleans one group.
      await importPaths(page, [PDF], { allowDuplicate: true });
      await importPaths(page, [KO_PDF]); // the Korean file went with the emptied trash: new once, then twice
      await importPaths(page, [KO_PDF], { allowDuplicate: true });
      await specialRow(page, 'duplicates').click();
      const groups = await page.getByTestId('item-row').count();
      expect(groups).toBeGreaterThanOrEqual(4);
      await expect(page.getByTestId('keep-all-duplicates')).toBeVisible();
      await runPalette(page, app, '모두 정리', 'duplicates.keepOneAll');
      await expect(page.getByTestId('undo-toast')).toContainText('휴지통으로 옮겼습니다');
      await expect(specialRow(page, 'duplicates')).toHaveCount(0);
      ran.add('duplicates.keepOneAll');
      await page.getByTestId('undo-action').click();
      await expect(specialRow(page, 'duplicates')).toBeVisible();
      await specialRow(page, 'duplicates').click();
      await expect(page.getByTestId('item-row')).toHaveCount(groups);
      await stubContextMenu(app, '하나만 남기고 휴지통으로');
      await page.getByTestId('item-row').last().click({ button: 'right' });
      await expect(page.getByTestId('undo-toast').last()).toContainText('휴지통으로 옮겼습니다');
      expect((await recordedPopups(app)).length).toBeGreaterThan(0);
      await expect.poll(() => page.getByTestId('item-row').count()).toBeLessThan(groups);
      ran.add('duplicates.keepOne');
      await specialRow(page, 'all').click();

      // 가져오기 취소: an import held at its checkpoint is stopped from the palette; the file stays out.
      const before = await page.getByTestId('item-row').count();
      const unseen = path.join(testInfo.outputPath('src'), 'never-in.pdf');
      fs.writeFileSync(unseen, '%PDF-1.4\n% never in\n%%EOF\n');
      await importPause(app, 'afterStage');
      await stubOpenDialog(app, [unseen]);
      await runMenuCommand(app, 'file.importManaged');
      await expect.poll(() => importWaiting(app)).toBe('afterStage');
      await runPalette(page, app, '가져오기 취소', 'file.cancelImport');
      await importResume(app);
      await expect(page.getByTestId('import-done')).toContainText('가져오기를 취소했습니다');
      await waitImportIdle(page);
      await expect(page.getByTestId('item-row')).toHaveCount(before);
      ran.add('file.cancelImport');

      // 백업 만들기… and 백업에서 복원…, the folder panels stubbed: the result sheet of each.
      const backups = testInfo.outputPath('backups');
      const restores = testInfo.outputPath('restores');
      for (const dir of [backups, restores]) fs.mkdirSync(dir, { recursive: true });
      await stubFolderPicker(app, backups);
      const made = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'file.backup'));
      await expect(made.getByTestId('backup-title')).toHaveText('백업을 만들었습니다');
      await clickToCloseSheet(made, made.getByTestId('backup-done'));
      const [backup] = fs.readdirSync(backups);
      expect(backup).toMatch(/^Learn 백업 /);
      ran.add('file.backup');
      await stubFolderPicks(app, [path.join(backups, backup!), restores]);
      await expect.poll(() => menuItemEnabled(app, 'file.restore')).toBe(true);
      const restored = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'file.restore'));
      await expect(restored.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
      await closeSheet(restored, 'Escape');
      expect(fs.readdirSync(restores)).toHaveLength(1);
      ran.add('file.restore');
      // 라이브러리 점검… ran in the menu loop above (its sheet opened); once more with the sheet's answer read.
      const check = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'file.checkLibrary'));
      await expect(check.locator('[data-sheet-root]')).toBeVisible();
      await closeSheet(check, 'Escape');
      ran.add('file.checkLibrary');
    }

    // The tab commands (M7b): eight more items opened behind the library with ⌘↩, then each tab command from its menu item, the tab
    // menu or the palette. The rows are the sample file again with a byte more each, so none is a duplicate.
    {
      const tabsDir = testInfo.outputPath('tabs-src');
      fs.mkdirSync(tabsDir, { recursive: true });
      const copies = Array.from({ length: 8 }, (_, i) => {
        const file = path.join(tabsDir, `tabs-${String(i + 1).padStart(2, '0')}.pdf`);
        fs.copyFileSync(PDF, file);
        fs.appendFileSync(file, `\n% tab copy ${i + 1}\n`);
        return file;
      });
      const added = await importPaths(page, copies);
      const tabId = (n: number) => added.find((i) => i.title === `tabs-${String(n).padStart(2, '0')}`)!.id;
      const strip = () => page.locator('[data-testid="tab"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')!));
      const shown = () => page.locator('[data-testid="tab"][aria-selected="true"]').getAttribute('data-item-id');
      await specialRow(page, 'all').click();
      if (await libraryTab(page).count()) await libraryTab(page).click();
      await expect(page.getByTestId('library-table')).toBeVisible();
      const before = (await strip()).filter((id) => id !== 'library');
      await rowByTitle(page, 'tabs-01').click();
      await rowByTitle(page, 'tabs-08').click({ modifiers: ['Shift'] });
      await runMenuCommand(app, 'item.openInBackground');
      ran.add('item.openInBackground');
      await expect.poll(async () => (await strip()).length).toBe(1 + before.length + 8);
      await expect.poll(shown).toBe('library');
      const readers = (await strip()).slice(1);
      expect(readers.slice(before.length)).toEqual(Array.from({ length: 8 }, (_, i) => tabId(8 - i))); // newest first, as the table lists them
      // Next and previous go round through the library tab; ⌘2…⌘8 pick by place, ⌘9 the last.
      await runMenuCommand(app, 'tab.next');
      await expect.poll(shown, { message: 'tab.next' }).toBe(readers[0]);
      ran.add('tab.next');
      await runMenuCommand(app, 'tab.previous');
      await expect.poll(shown, { message: 'tab.previous' }).toBe('library');
      ran.add('tab.previous');
      for (let n = 2; n <= 8; n++) {
        const id = `tab.goTo${n}` as CommandId;
        await runMenuCommand(app, id);
        await expect.poll(shown, { message: id }).toBe(readers[n - 2]);
        ran.add(id);
      }
      await runMenuCommand(app, 'tab.last');
      await expect.poll(shown, { message: 'tab.last' }).toBe(readers.at(-1));
      ran.add('tab.last');
      // Back and forward (⌘[ ⌘]) of the shown reader: off until a jump, then back to page 1 and forward to where it left.
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('1');
      await expect.poll(() => menuItemEnabled(app, 'reader.goToPage')).toBe(true); // this reader's context has been reported: a PDF with its pages
      expect(await menuItemEnabled(app, 'nav.historyBack')).toBe(false);
      await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { jumpToPage(n: number): void } } } }).__learnReader.getState().handle.jumpToPage(3));
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('3');
      await expect.poll(() => menuItemEnabled(app, 'nav.historyBack')).toBe(true);
      await runMenuCommand(app, 'nav.historyBack');
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('1');
      ran.add('nav.historyBack');
      await expect.poll(() => menuItemEnabled(app, 'nav.historyForward')).toBe(true);
      await runMenuCommand(app, 'nav.historyForward');
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('3');
      ran.add('nav.historyForward');
      // The view modes (스크롤 ▸ and 펼침 ▸): each from the menu bar, in an order that keeps the spread rows on until horizontal ends them.
      const viewerEl = page.getByTestId('pdf-viewer');
      for (const [id, attr, value] of [
        ['reader.spreadOdd', 'data-spread', 'odd'], ['reader.spreadEven', 'data-spread', 'even'], ['reader.spreadNone', 'data-spread', 'none'],
        ['reader.scrollPage', 'data-scroll', 'page'], ['reader.scrollHorizontal', 'data-scroll', 'horizontal'], ['reader.scrollVertical', 'data-scroll', 'vertical'],
      ] as const) {
        await runMenuCommand(app, id);
        await expect(viewerEl, id).toHaveAttribute(attr, value);
        ran.add(id);
      }
      await runMenuCommand(app, 'reader.scrollHorizontal'); // and the spread rows are off while it is
      await expect.poll(() => menuItemEnabled(app, 'reader.spreadOdd')).toBe(false);
      await runMenuCommand(app, 'reader.scrollVertical');
      await expect.poll(() => menuItemEnabled(app, 'reader.spreadOdd')).toBe(true);
      // The palette moves the shown tab a place each way.
      await runPalette(page, app, '탭을 왼쪽으로', 'tab.moveLeft');
      await expect.poll(async () => (await strip()).slice(1)).toEqual([...readers.slice(0, -2), readers.at(-1)!, readers.at(-2)!]);
      ran.add('tab.moveLeft');
      await runPalette(page, app, '탭을 오른쪽으로', 'tab.moveRight');
      await expect.poll(async () => (await strip()).slice(1)).toEqual(readers);
      ran.add('tab.moveRight');
      // The tab menu: 라이브러리에서 보기 selects the row, 다른 탭 닫기 keeps one tab, 탭 닫기 closes a tab that is not shown.
      const mid = readers[3]!;
      await stubContextMenu(app, '라이브러리에서 보기');
      await readerTab(page, mid).click({ button: 'right' });
      await expect(libraryTab(page)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('[data-testid="item-row"][aria-selected="true"]')).toHaveCount(1);
      ran.add('tab.revealInLibrary');
      await stubContextMenu(app, '탭 닫기');
      await readerTab(page, mid).click({ button: 'right' });
      await expect(readerTab(page, mid)).toHaveCount(0);
      await expect.poll(() => menuItemEnabled(app, 'tab.reopenClosed')).toBe(true);
      ran.add('tab.close');
      await runMenuCommand(app, 'tab.reopenClosed');
      await expect.poll(shown).toBe(mid);
      ran.add('tab.reopenClosed');
      await stubContextMenu(app, '다른\u00a0탭 닫기');
      await readerTab(page, mid).click({ button: 'right' });
      await expect.poll(strip).toEqual(['library', mid]);
      ran.add('tab.closeOthers');
      await runMenuCommand(app, 'tab.close'); // and from the menu bar: the shown tab
      await expect.poll(strip).toEqual([]); // the last reader tab gone: no strip
    }

    // 에이전트 고르기… (T1a, the palette's own): off until the tutor is consented to; after the consent (and the fake chosen) the palette runs it and the chooser shows.
    {
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
      await consentAndChoose(page, 'fake');
      await expect(page.getByTestId('tutor-panel')).toHaveCount(0); // 정보 is shown: no tutor panel yet
      await runPalette(page, app, '에이전트 고르기', 'tutor.chooseAgent');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
      await expect(page.getByTestId('tutor-chooser')).toBeVisible();
      ran.add('tutor.chooseAgent');
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // The annotation tools (M9a Task 11): palette rows of a PDF that takes marks. Each sets the shown tab's tool (the context main was told says which), the same
    // one again goes back to select, and esc (also a key) leaves a tool; none is a row where no PDF is shown.
    {
      const tool = () => app.evaluate(() => (globalThis as { __learnMenuContext?: { annotationTool?: string } }).__learnMenuContext?.annotationTool ?? 'select');
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('하이라이트');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="annotate.highlight"]'), 'no PDF, no tool').toHaveCount(0);
      await page.keyboard.press('Escape');
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await expect.poll(() => app.evaluate(() => (globalThis as { __learnMenuContext?: { pdfAnnotatable?: boolean } }).__learnMenuContext?.pdfAnnotatable ?? false)).toBe(true);
      const tools = [['하이라이트', 'annotate.highlight', 'highlight'], ['밑줄', 'annotate.underline', 'underline'], ['노트', 'annotate.note', 'note'], ['펜', 'annotate.pen', 'pen'], ['지우개', 'annotate.eraser', 'eraser']] as const;
      for (const [label, id, name] of tools) {
        await runPalette(page, app, label, id);
        await expect.poll(tool, id).toBe(name);
        ran.add(id);
      }
      await runPalette(page, app, '지우개', 'annotate.eraser'); // the tool on, pressed again
      await expect.poll(tool).toBe('select');
      // esc is a command while a tool is on: the palette's own row, and the key.
      await runPalette(page, app, '펜', 'annotate.pen');
      await expect.poll(tool).toBe('pen');
      await runPalette(page, app, '선택 도구', 'annotate.select');
      await expect.poll(tool).toBe('select');
      ran.add('annotate.select');
      await runPalette(page, app, '펜', 'annotate.pen');
      await expect.poll(tool).toBe('pen');
      await page.keyboard.press('Escape');
      await expect.poll(tool, 'esc leaves the tool').toBe('select');
      await page.keyboard.press('KeyH');
      await expect.poll(tool, 'H is the highlighter').toBe('highlight');
      await page.keyboard.press('Escape');
      await expect.poll(tool).toBe('select');
      // With the select tool and nothing selected esc is not a command: the palette does not list it.
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('선택 도구');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="annotate.select"]'), 'nothing to leave').toHaveCount(0);
      await page.keyboard.press('Escape');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // The rows of the selection menu and the annotation menu (M9a spec 5.5, 15): native popup rows, so each is run through the stubbed popup — the row is picked by
    // its label from the menu main built (its command ids are the registry's), and what it does is read from the page's own drawing.
    {
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await page.waitForFunction(() => (window as unknown as { __learnAnnotations?: { drawn?: unknown } }).__learnAnnotations?.drawn !== undefined);
      type Ann = { __learnAnnotations: { drawn(n: number): Array<{ id: string; type: string; box: { left: number; top: number; right: number; bottom: number } }>; state(id: string): { popover: string | null; selected: string | null } } };
      const drawnNow = () => page.evaluate(() => (window as unknown as Ann).__learnAnnotations.drawn(0));
      const itemId = await page.evaluate(async () => {
        const r = await window.learn.library.list();
        return r.ok ? r.data.find((i) => i.title === 'sample')!.id : '';
      });
      const select = async (from: number, to: number) => {
        await page.evaluate(async ([f, t]) => {
          (document.activeElement as HTMLElement | null)?.blur();
          const text = await window.__learnPdf!.pageText(0);
          const words = [...text.matchAll(/\S+/g)];
          await window.__learnPdf!.selectText(0, words[f!]!.index!, words[t!]!.index! + words[t!]![0].length);
        }, [from, to] as const);
        return page.evaluate(() => {
          const r = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
      };
      const rightClick = async (at: { x: number; y: number }, pick: string | string[]) => {
        await stubContextMenu(app, pick);
        await page.mouse.click(at.x, at.y, { button: 'right' });
      };
      await expect.poll(() => app.evaluate(() => (globalThis as { __learnMenuContext?: { pdfAnnotatable?: boolean } }).__learnMenuContext?.pdfAnnotatable ?? false)).toBe(true);
      // 하이라이트 ▸ 초록 and 밑줄: the selection becomes a mark.
      await rightClick(await select(0, 1), ['하이라이트', '초록']);
      await expect.poll(async () => (await drawnNow()).map((d) => d.type)).toEqual(['highlight']);
      ran.add('annotate.highlightSelection');
      await rightClick(await select(3, 4), '밑줄');
      await expect.poll(async () => (await drawnNow()).map((d) => d.type).sort()).toEqual(['highlight', 'underline']);
      ran.add('annotate.underlineSelection');
      // 노트 추가: the words are highlighted and their note field opens.
      await rightClick(await select(6, 7), '노트 추가');
      await expect.poll(async () => (await drawnNow()).length).toBe(3);
      await expect(page.getByRole('dialog').first()).toBeVisible();
      ran.add('annotate.noteSelection');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // The annotation menu of the first mark: 색 ▸ 파랑 recolours it, 노트 편집 opens its pop-over, 필기 삭제 deletes it.
      const first = (await drawnNow()).find((d) => d.type === 'highlight')!;
      const box = (await page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
      const centre = { x: box.x + (first.box.left + first.box.right) / 2, y: box.y + (first.box.top + first.box.bottom) / 2 };
      await rightClick(centre, ['색', '파랑']);
      await expect.poll(() => page.evaluate(([iid, id]) => (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, { color: number }> } | undefined> } } }).__learnAnnotations.getState().items[iid!]?.records.get(id!)?.color ?? 0, [itemId, first.id] as const), 'the mark took blue').toBe(4);
      ran.add('annotation.setColor');
      await rightClick(centre, '노트 편집');
      await expect(page.getByRole('dialog').first()).toBeVisible();
      ran.add('annotation.edit');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const before = (await drawnNow()).length;
      await rightClick(centre, '필기 삭제');
      await expect.poll(async () => (await drawnNow()).length).toBe(before - 1);
      ran.add('annotation.delete');
      // The last pop-up (each stub keeps its own record) is the annotation menu: the rows of the commands of this block.
      const [menu] = await recordedPopups(app);
      expect(menu!.filter((r) => r.type !== 'separator').map((r) => r.label.replace(/\u00a0/g, ' ')), 'the annotation menu\'s rows').toEqual(['색', '노트 편집', '필기 삭제']);
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // 새 세션 (T1a, the palette's and the tutor head's): off on a new empty session; once a question made a session (askViaApi, the
    // composer's call), the palette runs it and the tutor shows a new empty session.
    {
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('tutor-empty')).toBeVisible(); // consented and the fake chosen in the block above
      // The palette lists only what can run: for "튜터" it lists 튜터 보기 (the positive control on the same path), not 새 세션 yet.
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('튜터');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="view.inspectorTutor"]')).toBeVisible();
      await expect(page.locator('[data-testid="palette-item"][data-command-id="tutor.newSession"]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('palette-input')).toHaveCount(0);
      const pages = Number(await page.getByTestId('pdf-viewer').getAttribute('data-pages'));
      const itemId = await page.evaluate(async () => {
        const r = await window.learn.library.list();
        return r.ok ? r.data.find((i) => i.title === 'sample')!.id : '';
      });
      const asked = await askViaApi(page, { itemId, conversationId: null, text: '이 자료는 무엇을 다루나요?', reader: { pageIndex: 0, pageCount: pages, outline: [], outlineComplete: true, outlineTotal: 0 } });
      if ('busyWith' in asked) throw new Error('the question waited for another answer');
      // The session its question made is on screen: 새 세션 runs while the answer still comes (its pages wait for the body text, which this
      // test does not extract — a main-side hook that reads the database here can land inside a running query).
      await expect(page.getByTestId('tutor-question')).toBeVisible();
      await runPalette(page, app, '새 세션', 'tutor.newSession');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      ran.add('tutor.newSession');
      await turnEnded(page, asked.conversationId, asked.tutorMessageId);
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // 영역 붙이기 (T1b spec 4.1): on a PDF tab with the consent given the 편집 item turns the region mode on (the guide bar over the stage, the tutor shown, the
    // item checked) and the same item turns it off; off in the library, where no PDF is shown.
    {
      await expect.poll(() => menuItemEnabled(app, 'tutor.attachRegion')).toBe(false);
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
      await expect(page.getByTestId('region-bar')).toHaveCount(0);
      // 붙이기's third state (spec 12): on a PDF tab it has no target — the selection joins the basket by itself — so the item is off and keeps its own
      // name, while 영역 붙이기 beside it is on under the same consent (the positive control for the off).
      await expect.poll(() => menuItemEnabled(app, 'tutor.attachRegion')).toBe(true);
      await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
      expect(await attachName(app), 'a PDF has no state of 붙이기').toBe('붙이기');
      await runMenuCommand(app, 'tutor.attachRegion');
      await expect(page.getByTestId('region-bar')).toBeVisible();
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
      await expect.poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('tutor.attachRegion')?.checked)).toBe(true);
      await runMenuCommand(app, 'tutor.attachRegion');
      await expect(page.getByTestId('region-bar')).toHaveCount(0);
      await expect.poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('tutor.attachRegion')?.checked)).toBe(false);
      ran.add('tutor.attachRegion');
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // 자료 더하기… (T1b spec 5.1, 12): the palette's own. With 정보 shown it is not listed (the positive control is 튜터 보기 on the same query); with the tutor shown it
    // focuses the composer and puts the @ in.
    {
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('튜터');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="view.inspectorTutor"]')).toBeVisible();
      await expect(page.locator('[data-testid="palette-item"][data-command-id="tutor.addMaterial"]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('palette-input')).toHaveCount(0);
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await runPalette(page, app, '자료 더하기', 'tutor.addMaterial');
      await expect(page.getByTestId('tutor-input')).toHaveValue('@');
      await expect(page.getByTestId('tutor-input')).toBeFocused();
      ran.add('tutor.addMaterial');
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // 답 중지 (T1a, the palette's; the panel's esc and 중지 are the panel's own keys, not the registry's): off with no answer coming; while
    // the fake's slow answer comes the palette runs it and the answer ends stopped.
    {
      await tutorFakeScript(app, 'slow');
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('튜터');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="view.inspectorTutor"]')).toBeVisible();
      await expect(page.locator('[data-testid="palette-item"][data-command-id="tutor.stop"]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('palette-input')).toHaveCount(0);
      const pages = Number(await page.getByTestId('pdf-viewer').getAttribute('data-pages'));
      const itemId = await page.evaluate(async () => {
        const r = await window.learn.library.list();
        return r.ok ? r.data.find((i) => i.title === 'sample')!.id : '';
      });
      const asked = await askViaApi(page, { itemId, conversationId: null, text: '천천히 답해 주세요.', reader: { pageIndex: 0, pageCount: pages, outline: [], outlineComplete: true, outlineTotal: 0 } });
      if ('busyWith' in asked) throw new Error('the question waited for another answer');
      await expect(page.getByTestId('tutor-answering')).toBeAttached();
      await runPalette(page, app, '답 중지', 'tutor.stop');
      ran.add('tutor.stop');
      expect((await turnEnded(page, asked.conversationId, asked.tutorMessageId)).status).toBe('stopped');
      await expect(page.getByTestId('tutor-ended')).toHaveText('중지함');
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // A session row (T1a spec 8.9): its menu's 이름 바꾸기 and the palette's 세션 이름 바꾸기 name it in place; its menu's 세션 삭제 is item.trash's
    // session way, undone by its toast. The two blocks above left sample.pdf two sessions.
    let sessionWay = false;
    {
      await tutorFakeScript(app, 'answer');
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'reader.showSessions');
      const rows = page.getByTestId('reader-sessions').getByTestId('session-row');
      await expect(rows).toHaveCount(2);
      const row = rows.first();
      const field = page.getByTestId('session-name-input');
      await stubContextMenu(app, '이름 바꾸기');
      await row.click({ button: 'right' });
      await expect(field).toBeFocused();
      await page.keyboard.insertText('메뉴에서 바꾼 이름');
      await page.keyboard.press('Enter');
      await expect(row).toHaveText('메뉴에서 바꾼 이름');
      // The right click selected the row: the tutor shows its session, which has a question, so the palette offers the rename.
      await expect(page.getByTestId('tutor-question').first()).toBeVisible();
      await runPalette(page, app, '세션 이름 바꾸기', 'session.rename');
      await expect(field).toBeFocused();
      await page.keyboard.insertText('팔레트에서 바꾼 이름');
      await page.keyboard.press('Enter');
      await expect(row).toHaveText('팔레트에서 바꾼 이름');
      ran.add('session.rename');
      // 내보내기… from the row's menu, then 세션 내보내기… from the palette (the tutor shows the same session): each through the save panel, each a
      // file with the session's name as its head, and the toast that says so.
      const sessionFiles = [path.join(exported, 'from-session-menu.md'), path.join(exported, 'from-session-palette.md')];
      await stubSaveDialog(app, sessionFiles[0]!);
      await stubContextMenu(app, '내보내기…');
      await row.click({ button: 'right' });
      await expect(page.getByTestId('export-session-done').last()).toContainText('세션을 내보냈습니다');
      await stubSaveDialog(app, sessionFiles[1]!);
      await runPalette(page, app, '세션 내보내기', 'session.export');
      await expect.poll(() => saveDialogCalls(app)).toBe(1);
      await expect.poll(() => fs.existsSync(sessionFiles[1]!)).toBe(true);
      for (const file of sessionFiles) expect(fs.readFileSync(file, 'utf8').startsWith('# 팔레트에서 바꾼 이름\n'), file).toBe(true);
      ran.add('session.export');
      await stubSaveDialog(app, exportFromMenu);
      await stubContextMenu(app, '세션 삭제');
      await row.click({ button: 'right' });
      await expect(page.getByTestId('session-undo')).toContainText('세션을 삭제했습니다');
      await expect(rows).toHaveCount(1);
      sessionWay = true;
      await page.getByTestId('session-undo').getByTestId('undo-action').click();
      await expect(rows).toHaveCount(2);
      await runMenuCommand(app, 'reader.showThumbnails');
      await runMenuCommand(app, 'view.inspectorInfo');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    }

    // The picture reader's commands (M7c): off with a PDF shown (the loop above) and on with a drawn picture, each run from the menu bar.
    {
      const [photo] = await importPaths(page, [PHOTO]);
      await openItem(page, 'photo-4032');
      await expect.poll(async () => (await imageState(page, photo!.id))?.status).toBe('shown');
      expect((await enabledMenuCommands(app)).filter((id) => id.startsWith('reader.imageBackground')).sort()).toEqual([...M7C_COMMANDS].sort());
      const stage = page.getByTestId('image-stage');
      const wanted: Record<string, string> = { 'reader.imageBackgroundLight': 'light', 'reader.imageBackgroundDark': 'dark', 'reader.imageBackgroundChecker': 'checker' };
      for (const id of M7C_COMMANDS) {
        await runMenuCommand(app, id);
        await expect(stage).toHaveAttribute('data-bg', wanted[id]!);
        ran.add(id);
      }
      await runMenuCommand(app, 'tab.close');
      await expect.poll(() => menuItemEnabled(app, 'reader.imageBackgroundLight')).toBe(false);
    }

    // The video reader's commands (M8a): not in the menu bar, so each runs from the palette on a playable video, and not on a library view.
    {
      await importPaths(page, [LECTURE]);
      await openItem(page, 'lecture-60s');
      await expect.poll(async () => (await videoState(page))?.status).toBe('ready');
      const state = async () => (await videoState(page))!;
      // Only the two memos (현재 시간에 메모, ⇧⌘M, a ⌘ chord; 정지 화면으로 메모, no key) have a menu item: a bare letter is never an accelerator.
      expect((await enabledMenuCommands(app)).filter((id) => id.startsWith('video.')), 'no video command but the memos are in the menu bar').toEqual(['video.addMemo', 'video.frameMemo']);
      const run = async (query: string, id: CommandId) => {
        await runPalette(page, app, query, id);
        await expect(page.getByTestId('palette')).toHaveCount(0);
        ran.add(id);
      };
      await run('재생', 'video.playPause');
      await expect.poll(async () => (await state()).paused).toBe(false);
      await run('일시정지', 'video.playPause'); // named by what it does now
      await expect.poll(async () => (await state()).paused).toBe(true);
      // 현재 시간에 메모 runs from the menu bar: a draft stands in the memo pane, and esc takes the blank one away.
      await runMenuCommand(app, 'video.addMemo');
      ran.add('video.addMemo');
      await expect(page.getByTestId('memo-draft')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('memo-draft')).toHaveCount(0);
      // 정지 화면으로 메모 runs from the menu bar: the card is made and drawn on, so the command is off while it is (the context reports the drawing); esc takes the
      // selection, then the pen, then the drawing away, one a press, and the command is on again.
      await runMenuCommand(app, 'video.frameMemo');
      ran.add('video.frameMemo');
      await expect.poll(() => menuItemEnabled(app, 'video.frameMemo')).toBe(false);
      // The drawing mode takes the pen and the eraser (annotate.pen and annotate.eraser are on for a PDF that takes marks or a frame being drawn): the palette's rows, read from
      // the frame bar's own buttons.
      {
        const pressed = (id: string) => page.getByTestId(id).getAttribute('aria-pressed');
        await expect.poll(() => pressed('frame-pen'), 'the drawing mode begins with the pen').toBe('true');
        await runPalette(page, app, '지우개', 'annotate.eraser');
        await expect.poll(() => pressed('frame-eraser')).toBe('true');
        await expect.poll(() => pressed('frame-pen')).toBe('false');
        await runPalette(page, app, '펜', 'annotate.pen');
        await expect.poll(() => pressed('frame-pen')).toBe('true');
      }
      for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
      await expect.poll(() => menuItemEnabled(app, 'video.frameMemo')).toBe(true);
      // The memo pane is the sidebar's list now: the transcript's (the cases below) comes back with 목차 보기, 대본 보기 in a time reader.
      await runMenuCommand(app, 'reader.showOutline');
      await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();
      await run('10초 앞으로', 'video.forward10');
      await expect.poll(async () => (await state()).timeMs).toBeGreaterThanOrEqual(10_000);
      await run('10초 뒤로', 'video.back10');
      await expect.poll(async () => (await state()).timeMs).toBeLessThan(1_000);
      await run('5초 앞으로', 'video.forward5');
      await expect.poll(async () => (await state()).timeMs).toBeGreaterThanOrEqual(4_500);
      await run('5초 뒤로', 'video.back5');
      await expect.poll(async () => (await state()).timeMs).toBeLessThan(1_000);
      await run('5초 앞으로', 'video.forward5'); // a frame is stepped from a place that is not the start
      const base = (await state()).timeMs;
      await run('한 프레임 앞으로', 'video.frameForward');
      await expect.poll(async () => (await state()).timeMs).toBeGreaterThan(base);
      const stepped = (await state()).timeMs;
      await run('한 프레임 뒤로', 'video.frameBack');
      await expect.poll(async () => (await state()).timeMs).toBeLessThan(stepped);
      await run('속도 빠르게', 'video.faster');
      await expect.poll(async () => (await state()).rate).toBe(1.25);
      await run('속도 느리게', 'video.slower');
      await expect.poll(async () => (await state()).rate).toBe(1);
      await run('음소거', 'video.toggleMute');
      await expect.poll(async () => (await state()).muted).toBe(true);
      await run('음소거 해제', 'video.toggleMute');
      await expect.poll(async () => (await state()).muted).toBe(false);
      // Subtitles: with no track C is no command (the palette does not list it); the picker attaches one, which then shows, and C turns it off and on
      // (named by what it does now). The picker's panel is stubbed to a subtitle file.
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('자막');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.addSubtitles"]')).toHaveCount(1);
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.toggleCaptions"]'), 'no track, no 자막 켜기/끄기').toHaveCount(0);
      await page.keyboard.press('Escape');
      await stubOpenDialog(app, [path.join(FIXTURES, 'lecture-60s.ko.srt')]);
      await run('자막', 'video.addSubtitles');
      await expect(page.getByTestId('subtitle-attached')).toBeVisible();
      await expect.poll(async () => (await state()).captionsOn).toBe(true);
      await run('자막 끄기', 'video.toggleCaptions');
      await expect.poll(async () => (await state()).captionsOn).toBe(false);
      await run('자막 켜기', 'video.toggleCaptions');
      await expect.poll(async () => (await state()).captionsOn).toBe(true);
      // The stage: the palette's 전체 화면으로 보기 puts the window on it (named by what it does now), esc, a key and no palette row, leaves it.
      await run('전체 화면으로 보기', 'video.toggleFullScreen');
      await expect.poll(async () => (await stageState(app)).stage).toBe(true);
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('전체 화면');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.exitFullScreen"]'), 'esc is not a palette row').toHaveCount(0);
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.toggleFullScreen"]')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('palette')).toHaveCount(0);
      expect((await stageState(app)).stage, 'esc closed the palette only').toBe(true);
      await page.getByTestId('video-stage').focus();
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await stageState(app)).stage).toBe(false);
      ran.add('video.exitFullScreen');
      // Playing, a frame step is off: the palette does not list it.
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('한 프레임');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.frameForward"]')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await run('재생', 'video.playPause');
      await expect.poll(async () => (await state()).paused).toBe(false);
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('한 프레임');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.frameForward"]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      // 지금 화면 붙이기 (M8b): the consent is given above, so the video's 편집 item is on, and running it puts the frame on the composer as a chip.
      await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
      await expect(page.locator('[data-testid="passage-chip"][data-kind="frame"]')).toHaveCount(0);
      await runMenuCommand(app, 'tutor.attach');
      await expect(page.locator('[data-testid="passage-chip"][data-kind="frame"]')).toBeVisible();
      ran.add('tutor.attach');
      // 붙이기's second state (T1b spec 3.6): with the transcript's list focused the same item is 문장 붙이기 and puts the sentence of the cursor row in the basket.
      expect(await attachName(app), 'the video outside the list attaches its screen').toBe('지금 화면 붙이기');
      await page.locator('[data-testid="cue-row"]').first().focus();
      await expect.poll(() => attachName(app)).toBe('문장 붙이기');
      await runMenuCommand(app, 'tutor.attach');
      await expect(page.locator('[data-testid="passage-chip"][data-kind="cues"]')).toHaveCount(1);
      await runMenuCommand(app, 'tab.close');
      // The library view has no video: the keys are not commands there.
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('음소거');
      await expect(page.locator('[data-testid="palette-item"][data-command-id="video.toggleMute"]')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }

    // The ledger: every registry command ran here, or is named with the test that runs it. A command added later fails
    // here until it is in one of the two; a ledger entry for a command that is gone fails too.
    const all = COMMANDS.map((c) => c.id);
    // The M5 commands, all run here: a command added to the registry later fails this until it is run above.
    const m5 = all.filter((id) => /^(collection|tag|tags)\./.test(id) || id === 'library.findEverywhere' || id === 'library.sortBy').sort();
    expect(m5, 'the M5 commands in the registry').toEqual([...M5_COMMANDS].sort());
    expect(m5.filter((id) => !ran.has(id)), 'M5 commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M5_COMMANDS.includes(id as CommandId)), 'M5 commands left to another test').toEqual([]);
    // The M6 commands, all run above: none is left to another test, and every one is in the registry.
    expect(M6_COMMANDS.filter((id) => !all.includes(id)), 'M6 commands gone from the registry').toEqual([]);
    expect(M6_COMMANDS.filter((id) => !ran.has(id)), 'M6 commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M6_COMMANDS.includes(id as CommandId)), 'M6 commands left to another test').toEqual([]);
    // The M7b commands (the tabs, the history and the view modes): each ran in the block above, none is left to another test, and every one is in the registry.
    expect(M7B_COMMANDS.filter((id) => !all.includes(id)), 'M7b commands gone from the registry').toEqual([]);
    expect(M7B_COMMANDS.filter((id) => !ran.has(id)), 'M7b commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M7B_COMMANDS.includes(id as CommandId)), 'M7b commands left to another test').toEqual([]);
    // The M7c commands (the picture's backgrounds): each ran in the block above, none is left to another test, and every one is in the registry.
    expect(M7C_COMMANDS.filter((id) => !all.includes(id)), 'M7c commands gone from the registry').toEqual([]);
    expect(M7C_COMMANDS.filter((id) => !ran.has(id)), 'M7c commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M7C_COMMANDS.includes(id as CommandId)), 'M7c commands left to another test').toEqual([]);
    // The M8a commands (the video reader's keys): each ran in the block above, none is left to another test, and every one is in the registry.
    expect(M8A_COMMANDS.filter((id) => !all.includes(id)), 'M8a commands gone from the registry').toEqual([]);
    expect(M8A_COMMANDS.filter((id) => !ran.has(id)), 'M8a commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M8A_COMMANDS.includes(id as CommandId)), 'M8a commands left to another test').toEqual([]);
    expect(all.filter((id) => id.startsWith('video.')).sort(), 'the video commands in the registry').toEqual([...M8A_COMMANDS, ...M9A_COMMANDS.filter((id) => id.startsWith('video.'))].sort());
    // The T1a commands (the right panel's modes): each ran in the reader pass above, none is left to another test, and every one is in the registry.
    expect(T1A_COMMANDS.filter((id) => !all.includes(id)), 'T1a commands gone from the registry').toEqual([]);
    expect(T1A_COMMANDS.filter((id) => !ran.has(id)), 'T1a commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => T1A_COMMANDS.includes(id as CommandId)), 'T1a commands left to another test').toEqual([]);
    // The M8b command (the frame): ran in the video block, none is left to another test, and it is in the registry.
    expect(M8B_COMMANDS.filter((id) => !all.includes(id)), 'M8b commands gone from the registry').toEqual([]);
    expect(M8B_COMMANDS.filter((id) => !ran.has(id)), 'M8b commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M8B_COMMANDS.includes(id as CommandId)), 'M8b commands left to another test').toEqual([]);
    expect(T1B_COMMANDS.filter((id) => !all.includes(id)), 'T1b commands gone from the registry').toEqual([]);
    expect(T1B_COMMANDS.filter((id) => !ran.has(id)), 'T1b commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => T1B_COMMANDS.includes(id as CommandId)), 'T1b commands left to another test').toEqual([]);
    expect(M9A_COMMANDS.filter((id) => !all.includes(id)), 'M9a commands gone from the registry').toEqual([]);
    expect(M9A_COMMANDS.filter((id) => !ran.has(id)), 'M9a commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M9A_COMMANDS.includes(id as CommandId)), 'M9a commands left to another test').toEqual([]);
    expect(M9B_COMMANDS.filter((id) => !all.includes(id)), 'M9b commands gone from the registry').toEqual([]);
    expect(M9B_COMMANDS.filter((id) => !ran.has(id)), 'M9b commands this test did not run itself').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M9B_COMMANDS.includes(id as CommandId)), 'M9b commands left to another test').toEqual([]);
    expect(all.filter((id) => id.startsWith('session.')).sort(), 'the session commands in the registry').toEqual([...T1A_COMMANDS.filter((id) => id.startsWith('session.')), ...M9B_COMMANDS].sort());
    // The 편집 and annotation commands in the registry are exactly M9a's (the reader, video and item ones are counted with their own prefixes).
    expect(all.filter((id) => id.startsWith('edit.') || id.startsWith('annotate.') || id.startsWith('annotation.')).sort(), 'the 편집 and annotation commands in the registry').toEqual(M9A_COMMANDS.filter((id) => !id.startsWith('reader.') && !id.startsWith('video.') && !id.startsWith('item.')).sort());
    expect(all.filter((id) => id.startsWith('tutor.attach')).sort(), 'the attach commands in the registry').toEqual([...M8B_COMMANDS, ...T1B_COMMANDS.filter((id) => id.startsWith('tutor.attach'))].sort());
    expect(sessionWay, 'item.trash ran its session way (세션 삭제) from a session row\'s menu').toBe(true);
    // The M7a commands: each ran here or is named in COVERED_ELSEWHERE with the test that runs it. The reader's and the translation's commands
    // are exactly the two lists' (M7a's and M7b's), compared by id: a new one is added to the list of the milestone that made it.
    expect(M7A_COMMANDS.filter((id) => !all.includes(id)), 'M7a commands gone from the registry').toEqual([]);
    const readerOrTranslation = all.filter((id) => id.startsWith('reader.') || id.startsWith('translation.')).sort();
    expect(readerOrTranslation, 'the reader and translation commands in the registry').toEqual(
      [...M7A_COMMANDS, ...M7B_COMMANDS.filter((id) => id.startsWith('reader.')), ...M7C_COMMANDS, ...T1A_COMMANDS.filter((id) => id.startsWith('reader.')), ...M9A_COMMANDS.filter((id) => id.startsWith('reader.'))].sort(),
    );
    expect(all.filter((id) => (id.startsWith('tab.') || id === 'item.openInBackground' || id.startsWith('nav.history'))).sort(), 'the tab and history commands in the registry').toEqual([...M7B_COMMANDS.filter((id) => !id.startsWith('reader.'))].sort());
    expect(M7A_COMMANDS.filter((id) => !ran.has(id) && !(id in COVERED_ELSEWHERE)), 'M7a commands neither run here nor covered elsewhere').toEqual([]);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => M7A_COMMANDS.includes(id as CommandId)), 'M7a commands named as covered elsewhere').toEqual(['translation.translateSelection']);
    expect(Object.keys(COVERED_ELSEWHERE).filter((id) => !all.includes(id as CommandId)), 'stale coveredElsewhere entries').toEqual([]);
    // The backstop for M5 commands outside the prefix filter above: they still have to run here or be covered elsewhere.
    expect(all.filter((id) => !ran.has(id) && !(id in COVERED_ELSEWHERE)), 'commands neither run here nor covered elsewhere').toEqual([]);
    for (const [id, where] of Object.entries(COVERED_ELSEWHERE)) {
      const [file, title] = where.split(' › ') as [string, string];
      expect(fs.readFileSync(path.join(import.meta.dirname, file), 'utf8'), `${id}: ${where}`).toContain(`test('${title}'`);
    }
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

/**
 * The audio reader's rule ledger (M8b K14): the video commands are the time reader's, and four of them need a picture — the two frame steps and
 * the full screen (esc is no palette row). A paused video lists them, a paused audio does not, and what an audio shares stays.
 */
const NEEDS_A_PICTURE = ['video.frameBack', 'video.frameForward', 'video.toggleFullScreen'] as const;
const SHARED = ['video.playPause', 'video.back10', 'video.forward10', 'video.back5', 'video.forward5', 'video.slower', 'video.faster', 'video.toggleMute', 'video.addSubtitles'] as const;

test('the commands an audio reader does not have: no frame step and no full screen in the palette or the key map; the rest of the video commands stay', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const items = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.mp4'), path.join(FIXTURES, 'lecture-60s.mp3')]);
    const listed = async (): Promise<string[]> => {
      await runMenuCommand(app, 'app.palette');
      await page.getByTestId('palette-input').fill('');
      const rows = page.locator('[data-testid="palette-item"]');
      await expect(rows.first()).toBeVisible();
      const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-command-id') ?? ''));
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('palette-input')).toHaveCount(0);
      return ids;
    };
    await page.locator(`[data-testid="item-row"][data-item-id="${items.find((i) => i.type === 'video')!.id}"]`).dblclick();
    await videoReady(page);
    const onVideo = await listed();
    for (const id of [...NEEDS_A_PICTURE, ...SHARED]) expect(onVideo, `video: ${id}`).toContain(id);
    await closeReaderTab(page);

    await page.locator(`[data-testid="item-row"][data-item-id="${items.find((i) => i.type === 'audio')!.id}"]`).dblclick();
    await videoReady(page);
    const onAudio = await listed();
    for (const id of SHARED) expect(onAudio, `audio: ${id}`).toContain(id);
    for (const id of NEEDS_A_PICTURE) expect(onAudio, `audio: ${id}`).not.toContain(id);
    // 현재 시간에 메모 runs on an audio tab (the same memo list, no picture) and 정지 화면으로 메모 is off there: no picture to keep.
    await runMenuCommand(app, 'video.addMemo');
    await expect(page.getByTestId('memo-draft')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('memo-draft')).toHaveCount(0);
    expect(await menuItemEnabled(app, 'video.frameMemo'), 'an audio has no still frame to keep').toBe(false);
  } finally {
    await app.close();
  }
});

/** What the 편집 menu calls 붙이기 now (it follows what the context attaches). */
async function attachName(app: ElectronApplication): Promise<string> {
  const flat = (nodes: Awaited<ReturnType<typeof menuSnapshot>>): Awaited<ReturnType<typeof menuSnapshot>> => nodes.flatMap((n) => [n, ...flat(n.submenu ?? [])]);
  return (flat(await menuSnapshot(app)).find((n) => n.id === 'tutor.attach')?.label ?? '').replace(/\u00a0/g, ' ');
}

test('붙이기 on an audio is 지금 문장 붙이기 (T1b spec 3.6): on while a sentence is on, off between two sentences, and it puts that sentence in the basket from the menu', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [audio] = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.mp3')]);
    expect(await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: audio!.id, paths: [path.join(FIXTURES, 'lecture-60s.ko.srt')] })).toMatchObject({ ok: true });
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await consentAndChoose(page, 'fake');
    const seek = (seconds: number) => page.evaluate((x) => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="audio"]') as HTMLMediaElement).currentTime = x), seconds);
    // Between two sentences (3.5–4 s) none is on: off (the negative before the positive).
    await seek(3.75);
    await expect.poll(async () => (await videoState(page))!.cueText).toBeNull();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
    await seek(1);
    await expect.poll(async () => (await videoState(page))!.cueText).not.toBeNull();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    expect(await attachName(app)).toBe('지금 문장 붙이기');
    await runMenuCommand(app, 'tutor.attach');
    await expect(page.locator('[data-testid="passage-chip"][data-kind="cues"]')).toHaveCount(1);
    // The sentence now follows the playhead, not the captions: with them off nothing is drawn and the item is still on, naming the sentence at 5 s.
    await runPalette(page, app, '자막 끄기', 'video.toggleCaptions');
    await expect.poll(async () => (await videoState(page))!.captionsOn).toBe(false);
    await seek(5);
    await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThanOrEqual(5000);
    expect((await videoState(page))!.cueText, 'no line is drawn with the captions off').toBeNull();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    expect(await attachName(app)).toBe('지금 문장 붙이기');
    await runMenuCommand(app, 'tutor.attach');
    await expect(page.locator('[data-testid="passage-chip"][data-kind="cues"]')).toHaveCount(2);
    // Between two sentences it is off again, captions on or not.
    await seek(3.75);
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
  } finally {
    await app.close();
  }
});

/**
 * The tutor beside a time reader's rule ledger (M8b spec 12): the panel, its two modes and the sidebar's lists are the reader's with a PDF, a
 * video or an audio shown, and nothing else — the thumbnails stay the PDF's, a picture and the library have none of them.
 */
const TUTOR_BESIDE = ['view.toggleInspector', 'view.inspectorInfo', 'view.inspectorTutor', 'reader.showOutline', 'reader.showSessions'] as const;

test('the panel and the sidebar commands are on for a video, an audio and a PDF, and off for a picture; the thumbnails are the PDF\'s alone', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const items = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.mp4'), path.join(FIXTURES, 'lecture-60s.mp3'), PDF, PHOTO]);
    const open = async (type: string) => {
      // A window with no reader tab has no strip: the library is already shown.
      if ((await libraryTab(page).count()) > 0) await libraryTab(page).click();
      await page.locator(`[data-testid="item-row"][data-item-id="${items.find((i) => i.type === type)!.id}"]`).dblclick();
    };
    const enabled = async () => new Set(await enabledMenuCommands(app));

    await open('pdf');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect.poll(async () => (await enabled()).has('reader.showThumbnails')).toBe(true);
    for (const id of TUTOR_BESIDE) expect(await enabled(), `pdf: ${id}`).toContain(id);

    await open('video');
    await videoReady(page);
    await expect.poll(async () => (await enabled()).has('reader.showSessions')).toBe(true);
    for (const id of TUTOR_BESIDE) expect(await enabled(), `video: ${id}`).toContain(id);
    expect(await enabled(), 'video: thumbnails').not.toContain('reader.showThumbnails');

    await open('audio');
    await videoReady(page);
    await expect.poll(async () => (await enabled()).has('reader.showSessions')).toBe(true);
    for (const id of TUTOR_BESIDE) expect(await enabled(), `audio: ${id}`).toContain(id);
    expect(await enabled(), 'audio: thumbnails').not.toContain('reader.showThumbnails');

    await open('image');
    await expect.poll(async () => (await imageState(page))?.status).toBe('shown');
    for (const id of [...TUTOR_BESIDE, 'reader.showThumbnails']) expect(await enabled(), `image: ${id}`).not.toContain(id);
  } finally {
    await app.close();
  }
});
