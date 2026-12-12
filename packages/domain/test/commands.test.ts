import { describe, expect, it } from 'vitest';
import { acceleratorKeys, acceleratorLabel, keySpecKeys } from '../src/accelerator';
import {
  ACCELERATOR_SYNTAX, SHOWN_ITEM_COMMANDS, COMMANDS, commandAvailable, IMAGE_BACKGROUNDS, COMMAND_IDS, CONTEXT_MENU_KINDS, MAIN_OWNED_COMMANDS, NO_LIBRARY_VIEW, SUBMENUS, availableMenuCommands, commandById, commandLabel, commandMention, inPalette, isCommandAvailable, paletteLabel,
  READER_NAVS, VIDEO_NAVS, SESSION_TARGET, TRASH_TARGET, sameCommandContext, selectionTargets, submenuProblems, type CommandContextState, type CommandId, type CommandSpec, type CommandTargetInfo, type ItemTargetInfo,
} from '../src/commands';
import { commandContextInput } from '../src/ipc';
import { Channels } from '../src/ipc-channels';
import { EventChannels } from '../src/event-channels';
import { TAG_COLORS } from '../src/tag-colors';
import { readingLocatorSchema } from '../src/reading';

const flatten = (o: Record<string, Record<string, string>>): string[] => Object.values(o).flatMap((ns) => Object.values(ns));

describe('channels', () => {
  it('all request channels are ns:verb and unique', () => {
    const all = flatten(Channels);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((c) => /^[a-z]+:[a-zA-Z]+$/.test(c))).toBe(true);
    expect(new Set(all).size).toBe(all.length);
  });
  it('event channels are evt:kebab and unique', () => {
    const all = Object.values(EventChannels);
    expect(all.every((c) => /^evt:[a-z-]+$/.test(c))).toBe(true);
    expect(new Set(all).size).toBe(all.length);
    const reqs = new Set(flatten(Channels));
    expect(all.some((c) => reqs.has(c))).toBe(false);
  });
});

/** An empty library with nothing selected (the counts every fixture starts from). */
const NONE = { libraryCount: 0, selectionCount: 0, selectionAvailable: 0, selectionRelinkable: 0 } as const;
const LIB: CommandContextState = { view: 'library', blocked: false, textSize: 13, ...NONE, ...NO_LIBRARY_VIEW };
const VIEWER: CommandContextState = { view: 'viewer', blocked: false, textSize: 13, ...NONE, ...NO_LIBRARY_VIEW };
const linkedMissing: ItemTargetInfo = { kind: 'item', storageMode: 'linked', availability: 'missing' };
const managedOk: ItemTargetInfo = { kind: 'item', storageMode: 'managed', availability: 'available' };
const managedMissing: ItemTargetInfo = { kind: 'item', storageMode: 'managed', availability: 'missing' };
/** A library of 9 items with a selection of `count`, `available` of them with their file, `relinkable` linked and missing. */
const selecting = (count: number, available: number, relinkable = 0, view: CommandContextState['view'] = 'library'): CommandContextState => ({
  ...LIB, view, libraryCount: 9, selectionCount: count, selectionAvailable: available, selectionRelinkable: relinkable,
});

describe('command registry', () => {
  it('has unique ids and resolves by id', () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of COMMANDS) expect(commandById(c.id)).toBe(c);
    expect(COMMAND_IDS).toEqual(COMMANDS.map((c) => c.id)); // zod enums (ipc.ts, settings.ts) are built from it, in registry order
  });
  it('gives every accelerator and every single key to one command (one native menu serves every view in M3)', () => {
    // Compared per platform after mapping (⌃⌘ → Ctrl+Shift off macOS) and sorting modifiers, so 'Shift+CmdOrCtrl+X'
    // and 'CmdOrCtrl+Shift+X' collide. Hidden twins and Electron's role defaults are checked in app-menu.test.ts.
    for (const platform of ['darwin', 'linux', 'win32']) {
      const accels = COMMANDS.flatMap((c) => (c.accelerator ? [acceleratorLabel(c.accelerator, platform)] : []));
      expect(accels.filter((a, i) => accels.indexOf(a) !== i), platform).toEqual([]);
    }
    // A bare Cmd (without the OrCtrl part, and not the ⌃⌘ pair) would be the Super key on Linux/Windows.
    for (const c of COMMANDS) {
      if (!c.accelerator) continue;
      for (const platform of ['linux', 'win32']) expect(acceleratorKeys(c.accelerator, platform), c.id).not.toContain('Super');
    }
    const keys = COMMANDS.flatMap((c) => [c.key, c.alsoKey].flatMap((k) => (k ? [`${k.shift ? 'Shift+' : ''}${k.code}`] : [])));
    // One key is shared on purpose: esc is the video stage's and the annotation tools' (the keymap runs the first one available, P-6).
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual(['Escape']);
    // ⌘[ / ⌘] belong to PDF history (M7b, design-spec 7.4): these two commands hold them, and nothing else does.
    const holders = (label: string) => COMMANDS.filter((c) => c.accelerator && acceleratorLabel(c.accelerator, 'darwin') === label).map((c) => c.id);
    expect(holders('⌘[')).toEqual(['nav.historyBack']);
    expect(holders('⌘]')).toEqual(['nav.historyForward']);
  });
  it('labels every command in Korean; placements use known menus; context menus use known kinds', () => {
    for (const c of COMMANDS) {
      expect(c.label, c.id).toMatch(/[가-힣]/);
      if (c.menu) expect(['app', 'file', 'edit', 'view', 'go', 'window', 'help'], c.id).toContain(c.menu.menu);
      for (const kind of c.contextMenu?.kinds ?? []) expect(CONTEXT_MENU_KINDS, c.id).toContain(kind);
      if (c.contextMenu?.kinds.includes('item')) expect(c.contexts, c.id).toContain('item');
    }
  });
  it('accepts every accelerator shape the design spec uses (7.4)', () => {
    const re = ACCELERATOR_SYNTAX;
    for (const a of ['CmdOrCtrl+,', 'CmdOrCtrl+/', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'CmdOrCtrl+Plus', 'CmdOrCtrl+-', 'CmdOrCtrl+0', 'CmdOrCtrl+Backspace', 'Ctrl+Cmd+S', 'Alt+CmdOrCtrl+I', 'Shift+CmdOrCtrl+R', 'CmdOrCtrl+[', 'CmdOrCtrl+1', 'Ctrl+Cmd+F']) {
      expect(a).toMatch(re);
    }
    for (const c of COMMANDS) if (c.accelerator) expect(c.accelerator, c.id).toMatch(re);
  });
  it('gives palette commands Korean search words (초성 search works on them)', () => {
    for (const c of COMMANDS.filter(inPalette)) {
      expect(c.keywords?.length ?? 0, c.id).toBeGreaterThan(0);
      expect(c.keywords!.some((k) => /[가-힣]/.test(k)), c.id).toBe(true);
    }
    expect(inPalette(commandById('item.open'))).toBe(false);
    expect(inPalette(commandById('file.importManaged'))).toBe(true);
    expect(inPalette(commandById('app.palette'))).toBe(false); // the palette does not list itself
  });
  it('⌥⌘I shows or hides the right panel: 보기 after the sidebar toggle, the library with items and the reader with a PDF open, named by what it does', () => {
    const c = commandById('view.toggleInspector');
    expect(c).toMatchObject({
      label: '오른쪽 패널 보기/가리기', accelerator: 'Alt+CmdOrCtrl+I', menu: { menu: 'view', group: 2, order: 2 }, contexts: ['library', 'viewer'],
      stateLabels: { inspector: { shown: '오른쪽 패널 가리기', hidden: '오른쪽 패널 보기' } },
    });
    expect(inPalette(c)).toBe(true);
    expect(acceleratorLabel(c.accelerator!, 'darwin')).toBe('⌥⌘I');
    const withItems: CommandContextState = { ...LIB, libraryCount: 3 };
    expect(isCommandAvailable('view.toggleInspector', withItems)).toBe(true);
    expect(isCommandAvailable('view.toggleInspector', LIB)).toBe(false); // libraryCount 0: no panel to show (design-spec 2.4)
    expect(isCommandAvailable('view.toggleInspector', { ...VIEWER, libraryCount: 3 })).toBe(false); // no PDF open: no info panel
    expect(isCommandAvailable('view.toggleInspector', { ...VIEWER, pdfOpen: true })).toBe(true);
    expect(isCommandAvailable('translation.translateSelection', { ...VIEWER, pdfOpen: true })).toBe(false);
    expect(isCommandAvailable('translation.translateSelection', { ...VIEWER, pdfOpen: true, pdfSelection: true })).toBe(true);
    expect(isCommandAvailable('translation.translateSelection', { ...VIEWER, pdfSelection: true })).toBe(false);
    // Off while translation is switched off; on while the choice is not made yet (running it shows the consent) (final review m-5).
    expect(isCommandAvailable('translation.translateSelection', { ...VIEWER, pdfOpen: true, pdfSelection: true, translationOff: true })).toBe(false);
    expect(isCommandAvailable('translation.translateSelection', { ...VIEWER, pdfOpen: true, pdfSelection: true, translationOff: false })).toBe(true);
    expect(isCommandAvailable('view.toggleInspector', { ...withItems, blocked: true })).toBe(false);
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(c, platform, { inspector: 'shown' })).toBe('오른쪽 패널 가리기');
      expect(commandLabel(c, platform, { inspector: 'hidden' })).toBe('오른쪽 패널 보기');
      expect(commandLabel(c, platform)).toBe('오른쪽 패널 보기/가리기');
      expect(commandLabel(c, platform, { sidebar: 'hidden' })).toBe('오른쪽 패널 보기/가리기'); // the sidebar's state never names it
    }
    const menu = availableMenuCommands(withItems);
    expect(menu.indexOf('view.toggleInspector')).toBe(menu.indexOf('view.toggleSidebar') + 1);
    expect(c.keywords).toEqual(expect.arrayContaining(['오른쪽 패널', '튜터']));
  });
  it('답 중지 is the palette\'s (the panel\'s esc is not the registry\'s): no key, no menu item, on while the tab\'s session has an answer coming', () => {
    const c = commandById('tutor.stop');
    expect(c).toMatchObject({ label: '답 중지', contexts: ['viewer'] });
    expect(c.accelerator).toBeUndefined();
    expect(c.key).toBeUndefined();
    expect(c.menu).toBeUndefined();
    expect(inPalette(c)).toBe(true);
    expect(isCommandAvailable('tutor.stop', { ...VIEWER, pdfOpen: true, inspectorMode: 'tutor', tutorStreaming: true })).toBe(true);
    expect(isCommandAvailable('tutor.stop', { ...VIEWER, pdfOpen: true, inspectorMode: 'tutor' })).toBe(false);
    expect(isCommandAvailable('tutor.stop', { ...VIEWER, pdfOpen: true, inspectorMode: 'tutor', tutorStreaming: true, blocked: true })).toBe(false);
    expect(c.keywords).toEqual(expect.arrayContaining(['중지', '튜터']));
  });
  it('⌃⌘1 and ⌃⌘2 pick the reader\'s right panel mode: one key each, a PDF open, 보기 between the toggle and the thumbnails', () => {
    const info = commandById('view.inspectorInfo');
    const tutor = commandById('view.inspectorTutor');
    expect(info).toMatchObject({ label: '정보 보기', accelerator: 'Ctrl+Cmd+1', menu: { menu: 'view', group: 2, order: 2.1 }, contexts: ['viewer'] });
    expect(tutor).toMatchObject({ label: '튜터 보기', accelerator: 'Ctrl+Cmd+2', menu: { menu: 'view', group: 2, order: 2.2 }, contexts: ['viewer'] });
    expect(acceleratorLabel(info.accelerator!, 'darwin')).toBe('⌃⌘1');
    expect(acceleratorLabel(tutor.accelerator!, 'darwin')).toBe('⌃⌘2');
    // One command per key: none of the other keys is ⌃⌘1 or ⌃⌘2 (⌃⌘S and ⌃⌘F are other keys).
    expect(COMMANDS.filter((c) => c.accelerator === 'Ctrl+Cmd+1').map((c) => c.id)).toEqual(['view.inspectorInfo']);
    expect(COMMANDS.filter((c) => c.accelerator === 'Ctrl+Cmd+2').map((c) => c.id)).toEqual(['view.inspectorTutor']);
    for (const id of ['view.inspectorInfo', 'view.inspectorTutor'] as const) {
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true })).toBe(true);
      expect(isCommandAvailable(id, VIEWER)).toBe(false);
      expect(isCommandAvailable(id, { ...LIB, libraryCount: 3 })).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true, blocked: true })).toBe(false);
    }
    const menu = availableMenuCommands({ ...VIEWER, pdfOpen: true });
    const at = (id: CommandId) => menu.indexOf(id);
    const view = ['view.toggleSidebar', 'view.toggleInspector', 'view.inspectorInfo', 'view.inspectorTutor', 'reader.showThumbnails', 'reader.showOutline'] as const;
    expect(view.map(at)).toEqual([...view.map(at)].sort((a, b) => a - b));
    expect(view.every((id) => at(id) >= 0)).toBe(true);
    // The palette lists them right after the toggle.
    const ids = COMMANDS.map((c) => c.id);
    expect(ids.indexOf('view.inspectorInfo')).toBe(ids.indexOf('view.toggleInspector') + 1);
    expect(ids.indexOf('view.inspectorTutor')).toBe(ids.indexOf('view.toggleInspector') + 2);
  });
  it('defines the registry commands with the design-spec labels and keys', () => {
    expect(COMMANDS.map((c) => c.id).sort()).toEqual([
      'annotate.eraser', 'annotate.highlight', 'annotate.highlightSelection', 'annotate.note', 'annotate.noteSelection', 'annotate.pen', 'annotate.select', 'annotate.underline', 'annotate.underlineSelection', 'annotation.delete', 'annotation.edit', 'annotation.setColor',
      'app.palette', 'app.settings', 'app.shortcuts', 'collection.addItems', 'collection.delete', 'collection.importInto', 'collection.new', 'collection.newChild', 'collection.removeItems', 'collection.rename', 'duplicates.keepOne', 'duplicates.keepOneAll', 'edit.redo', 'edit.undo', 'file.backup', 'file.cancelImport', 'file.checkLibrary', 'file.importLinked', 'file.importManaged',
      'file.restore', 'item.editInfo', 'item.exportCopy', 'item.exportNotes', 'item.open', 'item.openExternally', 'item.openInBackground', 'item.relink', 'item.restore', 'item.showInFolder', 'item.trash', 'library.find', 'library.findEverywhere', 'library.sortBy', 'nav.back', 'nav.historyBack', 'nav.historyForward',
      'reader.findNext', 'reader.findPrevious', 'reader.findSelection', 'reader.goToPage', 'reader.imageBackgroundChecker', 'reader.imageBackgroundDark', 'reader.imageBackgroundLight', 'reader.pageColorAuto', 'reader.pageColorDark', 'reader.pageColorOriginal', 'reader.pageColorSepia', 'reader.rotateCcw', 'reader.rotateCw', 'reader.scrollHorizontal', 'reader.scrollPage', 'reader.scrollVertical', 'reader.showNotes', 'reader.showOutline', 'reader.showSessions', 'reader.showThumbnails', 'reader.spreadEven', 'reader.spreadNone', 'reader.spreadOdd', 'reader.zoomAuto', 'reader.zoomPageFit', 'reader.zoomPageWidth',
      'session.export', 'session.rename', 'tab.close', 'tab.closeOthers', 'tab.goTo2', 'tab.goTo3', 'tab.goTo4', 'tab.goTo5', 'tab.goTo6', 'tab.goTo7', 'tab.goTo8', 'tab.last', 'tab.moveLeft', 'tab.moveRight', 'tab.next', 'tab.previous', 'tab.reopenClosed', 'tab.revealInLibrary',
      'tag.clearColor', 'tag.color1', 'tag.color2', 'tag.color3', 'tag.color4', 'tag.color5', 'tag.color6', 'tag.color7', 'tag.color8', 'tag.delete', 'tag.rename', 'tag.setColor', 'tags.clearFilter', 'translation.translateSelection', 'trash.empty', 'tutor.addMaterial', 'tutor.attach', 'tutor.attachRegion', 'tutor.chooseAgent', 'tutor.newSession', 'tutor.stop',
      'video.addMemo', 'video.addSubtitles', 'video.back10', 'video.back5', 'video.exitFullScreen', 'video.faster', 'video.forward10', 'video.forward5', 'video.frameBack', 'video.frameForward', 'video.frameMemo', 'video.playPause', 'video.slower', 'video.toggleCaptions', 'video.toggleFullScreen', 'video.toggleMute',
      'view.inspectorInfo', 'view.inspectorTutor', 'view.nextPane', 'view.previousPane', 'view.textBigger', 'view.textReset', 'view.textSmaller', 'view.toggleInspector', 'view.toggleSidebar',
    ]);
    expect(commandById('file.importManaged')).toMatchObject({ label: '파일 가져오기…', accelerator: 'CmdOrCtrl+O' });
    expect(commandById('file.importLinked')).toMatchObject({ label: '외부 파일 연결…', accelerator: 'Alt+CmdOrCtrl+O' });
    // ⌘F (design-spec 7.4 라이브러리): 편집 › after the system's edit items, while the library has items.
    expect(commandById('library.find')).toMatchObject({ label: '빠른 검색', accelerator: 'CmdOrCtrl+F', menu: { menu: 'edit', group: 1, order: 1 }, contexts: ['library', 'viewer'] });
    expect(commandById('nav.back')).toMatchObject({ label: '라이브러리', accelerator: 'CmdOrCtrl+1', contexts: ['viewer'] });
    expect(commandById('view.toggleSidebar')).toMatchObject({
      label: '사이드바 보기/가리기', accelerator: 'Ctrl+Cmd+S', menu: { menu: 'view', group: 2, order: 1 }, contexts: ['app'],
      stateLabels: { sidebar: { shown: '사이드바 가리기', hidden: '사이드바 보기' } },
    });
    expect(commandById('app.shortcuts')).toMatchObject({
      label: '단축키 도움말', accelerator: 'CmdOrCtrl+/', menu: { menu: 'help', group: 1, order: 1 }, contexts: ['app'],
    });
    // ⌘, (design-spec 7.4): the macOS app menu, the end of 파일 elsewhere; main runs it (MAIN_OWNED_COMMANDS).
    expect(commandById('app.settings')).toMatchObject({ label: '설정…', accelerator: 'CmdOrCtrl+,', menu: { menu: 'app', group: 1, order: 1 }, contexts: ['app'] });
    // ⌘+ / ⌘− / ⌘0: the library's text size (design-spec 7.4 라이브러리), one 보기 group; the reader's zoom under the same keys (P-9).
    expect(commandById('view.textBigger')).toMatchObject({ label: '글자 크게', accelerator: 'CmdOrCtrl+Plus', menu: { menu: 'view', group: 3, order: 1 }, contexts: ['library', 'viewer'] });
    expect(commandById('view.textSmaller')).toMatchObject({ label: '글자 작게', accelerator: 'CmdOrCtrl+-', menu: { menu: 'view', group: 3, order: 2 }, contexts: ['library', 'viewer'] });
    expect(commandById('view.textReset')).toMatchObject({ label: '기본 글자 크기', accelerator: 'CmdOrCtrl+0', menu: { menu: 'view', group: 3, order: 3 }, contexts: ['library', 'viewer'] });
    // F6 / ⇧F6 (design-spec 8.3): renderer keymap keys, also from a text field; no menu item and not in the palette.
    expect(commandById('view.nextPane')).toEqual({ id: 'view.nextPane', label: '다음 패널로 이동', key: { code: 'F6', inText: true }, contexts: ['app'], palette: false, duringWork: true });
    expect(commandById('view.previousPane')).toEqual({ id: 'view.previousPane', label: '이전 패널로 이동', key: { code: 'F6', shift: true, inText: true }, contexts: ['app'], palette: false, duringWork: true });
    // Only focus movement runs during work in progress (Task 12 polish ruling); nothing that changes data.
    expect(COMMANDS.filter((c) => c.duringWork).map((c) => c.id)).toEqual(['view.nextPane', 'view.previousPane']);
    // ⌘K heads 보기; last in the registry (R-10: menu-bar and palette lists keep the registry order).
    expect(commandById('app.palette')).toMatchObject({
      label: '명령 팔레트…', accelerator: 'CmdOrCtrl+K', menu: { menu: 'view', group: 1, order: 1 }, contexts: ['app'], palette: false,
    });
    expect(COMMANDS.at(-1)!.id).toBe('app.palette');
  });
});

describe('availability (one predicate for the menu bar, palette, toolbar and context menus)', () => {
  it('follows the view, and nothing runs while blocked', () => {
    expect(isCommandAvailable('file.importManaged', LIB)).toBe(true);
    expect(isCommandAvailable('file.importManaged', VIEWER)).toBe(false);
    expect(isCommandAvailable('nav.back', LIB)).toBe(false);
    expect(isCommandAvailable('nav.back', VIEWER)).toBe(true);
    // ⌘[ ⌘]: the open PDF, and a place to go to that way.
    const withHistory = { ...VIEWER, pdfOpen: true, historyBack: true };
    expect(isCommandAvailable('nav.historyBack', withHistory)).toBe(true);
    expect(isCommandAvailable('nav.historyForward', withHistory)).toBe(false);
    expect(isCommandAvailable('nav.historyForward', { ...withHistory, historyForward: true })).toBe(true);
    expect(isCommandAvailable('nav.historyBack', { ...VIEWER, historyBack: true })).toBe(false);
    expect(isCommandAvailable('nav.historyBack', { ...LIB, pdfOpen: true, historyBack: true })).toBe(false);
    for (const c of COMMANDS) expect(isCommandAvailable(c.id, { ...VIEWER, blocked: true }, [linkedMissing]), c.id).toBe(MAIN_OWNED_COMMANDS.has(c.id) || c.id === 'tab.close');
  });
  it('⌘F needs the library view and an item to find (spec 3.5: no search field in the empty library)', () => {
    expect(isCommandAvailable('library.find', LIB)).toBe(false); // libraryCount 0
    expect(isCommandAvailable('library.find', { ...LIB, libraryCount: 1 })).toBe(true);
    expect(isCommandAvailable('library.find', { ...VIEWER, libraryCount: 1 })).toBe(false);
    expect(isCommandAvailable('library.find', { ...LIB, libraryCount: 1, blocked: true })).toBe(false);
  });
  it('내 라이브러리 전체에서 찾기 needs a search and a view other than 내 라이브러리 (spec 7.1, 9.3)', () => {
    const searching = { ...LIB, libraryCount: 3, searchActive: true, scope: 'collection' as const };
    expect(isCommandAvailable('library.findEverywhere', searching)).toBe(true);
    for (const scope of ['recent', 'unfiled', 'duplicates'] as const) expect(isCommandAvailable('library.findEverywhere', { ...searching, scope }), scope).toBe(true);
    expect(isCommandAvailable('library.findEverywhere', { ...searching, scope: 'all' })).toBe(false); // already everywhere
    expect(isCommandAvailable('library.findEverywhere', { ...searching, searchActive: false })).toBe(false); // nothing to keep
    expect(isCommandAvailable('library.findEverywhere', { ...VIEWER, libraryCount: 3, searchActive: true, scope: 'collection' as const })).toBe(false);
    expect(isCommandAvailable('library.findEverywhere', { ...searching, blocked: true })).toBe(false);
  });
  it('내 라이브러리 전체에서 찾기 is a palette command only: no menu, key, accelerator or context menu', () => {
    const c = commandById('library.findEverywhere');
    expect(c).toMatchObject({ label: '내 라이브러리 전체에서 찾기', contexts: ['library'] });
    expect(c.menu ?? c.key ?? c.accelerator ?? c.contextMenu).toBeUndefined();
    expect(inPalette(c)).toBe(true);
    expect(c.keywords!.some((k) => /[가-힣]/.test(k))).toBe(true);
  });
  it('item commands need targets: 열기 one item or several (a tab each), 다시 연결… one linked item whose file is missing', () => {
    expect(isCommandAvailable('item.open', LIB)).toBe(false);
    expect(isCommandAvailable('item.open', LIB, [managedOk])).toBe(true);
    expect(isCommandAvailable('item.open', LIB, [managedOk, managedOk])).toBe(true);
    // 열기 also for a missing file — the reader's 원본 없음 notice is where it is relinked.
    expect(isCommandAvailable('item.open', LIB, [linkedMissing])).toBe(true);
    expect(isCommandAvailable('item.open', LIB, [managedMissing])).toBe(true);
    expect(isCommandAvailable('item.relink', LIB, [linkedMissing])).toBe(true);
    expect(isCommandAvailable('item.relink', LIB, [managedOk])).toBe(false);
    expect(isCommandAvailable('item.relink', LIB, [{ kind: 'item', storageMode: 'linked', availability: 'available' }])).toBe(false);
    expect(isCommandAvailable('item.relink', LIB, [{ kind: 'item', storageMode: 'managed', availability: 'missing' }])).toBe(false);
    expect(isCommandAvailable('item.relink', LIB, [linkedMissing, linkedMissing])).toBe(false);
  });
  it('정보 편집 is a palette command for one item in the library (P-15): no menu, no context menu, no key', () => {
    const c = commandById('item.editInfo');
    expect(c).toMatchObject({ label: '정보 편집', contexts: ['item'], palette: true });
    expect(c.menu).toBeUndefined();
    expect(c.contextMenu).toBeUndefined();
    expect(c.accelerator).toBeUndefined();
    expect(inPalette(c)).toBe(true);
    expect(isCommandAvailable('item.editInfo', LIB, [managedOk])).toBe(true);
    expect(isCommandAvailable('item.editInfo', LIB, [linkedMissing])).toBe(true); // a missing file's info is still its own
    expect(isCommandAvailable('item.editInfo', LIB, [managedOk, managedOk])).toBe(false);
    expect(isCommandAvailable('item.editInfo', LIB)).toBe(false);
    expect(isCommandAvailable('item.editInfo', VIEWER, [managedOk])).toBe(false); // the reader's own info comes with M7
    expect(isCommandAvailable('item.editInfo', { ...LIB, blocked: true }, [managedOk])).toBe(false);
  });
  it('Finder에서 보기 / 기본 앱으로 열기 need one item whose file exists', () => {
    for (const id of ['item.showInFolder', 'item.openExternally'] as const) {
      expect(isCommandAvailable(id, LIB, [managedOk])).toBe(true);
      expect(isCommandAvailable(id, VIEWER, [{ kind: 'item', storageMode: 'linked', availability: 'available' }])).toBe(true);
      expect(isCommandAvailable(id, LIB, [linkedMissing])).toBe(false);
      expect(isCommandAvailable(id, LIB, [managedOk, managedOk])).toBe(false);
      expect(isCommandAvailable(id, LIB)).toBe(false);
    }
    expect(commandLabel(commandById('item.showInFolder'), 'darwin')).toBe('Finder에서 보기');
    expect(commandLabel(commandById('item.showInFolder'), 'linux')).toBe('폴더에서 보기');
    // ⇧⌘R and 파일 › act on the table selection (design-spec 7.4); the palette lists them while the selection allows.
    expect(commandById('item.showInFolder')).toMatchObject({
      accelerator: 'Shift+CmdOrCtrl+R', menu: { menu: 'file', group: 2, order: 1 }, contexts: ['item'],
      contextMenu: { kinds: ['item', 'tab'], group: 2, order: 1 }, palette: true,
    });
    expect(commandById('item.openExternally')).toMatchObject({ label: '기본 앱으로 열기', menu: { menu: 'file', group: 2, order: 3 }, contexts: ['item'], palette: true });
    // Still no item context-menu entry (design-spec 7.3 lists none) and no shortcut of its own.
    expect(commandById('item.openExternally').contextMenu).toBeUndefined();
    expect(commandById('item.openExternally').accelerator).toBeUndefined();
    // 열기 and 다시 연결… stay with the table and the notices: never palette rows.
    expect(inPalette(commandById('item.open'))).toBe(false);
    expect(inPalette(commandById('item.relink'))).toBe(false);
  });
  it('사본 내보내기… needs one item whose file exists; 파일 menu and the item menu after Finder에서 보기 (design-spec 7.3)', () => {
    expect(commandById('item.exportCopy')).toEqual({
      id: 'item.exportCopy',
      label: '사본 내보내기…',
      menu: { menu: 'file', group: 2, order: 2 },
      contexts: ['item'],
      contextMenu: { kinds: ['item'], group: 2, order: 2 },
      palette: true,
      keywords: ['내보내기', '사본', '저장', '복사', 'export', 'save'],
    });
    expect(isCommandAvailable('item.exportCopy', LIB, [managedOk])).toBe(true);
    expect(isCommandAvailable('item.exportCopy', VIEWER, [{ kind: 'item', storageMode: 'linked', availability: 'available' }])).toBe(true);
    expect(isCommandAvailable('item.exportCopy', LIB, [linkedMissing])).toBe(false);
    expect(isCommandAvailable('item.exportCopy', LIB, [managedOk, managedOk])).toBe(false);
    expect(isCommandAvailable('item.exportCopy', LIB)).toBe(false);
    expect(inPalette(commandById('item.exportCopy'))).toBe(true);
    // The menu bar judges it on the reported selection: exactly one item, and its file is there.
    const one: CommandContextState = { ...LIB, libraryCount: 3, selectionCount: 1, selectionAvailable: 1 };
    expect(availableMenuCommands(one)).toContain('item.exportCopy');
    expect(availableMenuCommands({ ...one, selectionAvailable: 0, selectionRelinkable: 1 })).not.toContain('item.exportCopy');
    expect(availableMenuCommands({ ...one, selectionCount: 2, selectionAvailable: 2 })).not.toContain('item.exportCopy');
    expect(availableMenuCommands({ ...one, blocked: true })).not.toContain('item.exportCopy');
  });
  it('필기 내보내기… follows 사본 내보내기… in 파일 and the item menu; one item, its file there, not in the trash; a reader judges the shown tab (spec 12.1)', () => {
    expect(commandById('item.exportNotes')).toEqual({
      id: 'item.exportNotes',
      label: '필기\u00a0내보내기…',
      menu: { menu: 'file', group: 2, order: 2.5 },
      contexts: ['item'],
      contextMenu: { kinds: ['item'], group: 2, order: 2.5 },
      palette: true,
      keywords: expect.any(Array),
    });
    expect(inPalette(commandById('item.exportNotes'))).toBe(true);
    expect(isCommandAvailable('item.exportNotes', LIB, [managedOk])).toBe(true);
    expect(isCommandAvailable('item.exportNotes', LIB, [managedOk, managedOk])).toBe(false);
    expect(isCommandAvailable('item.exportNotes', LIB)).toBe(false);
    // A reader: the shown tab's item, when a PDF with its pages or a recording that plays is shown and its item is outside the trash (notesShown says so).
    const shown = [{ kind: 'item', storageMode: 'managed', availability: 'available' }] as const;
    const reader = { ...VIEWER, notesShown: true };
    expect(isCommandAvailable('item.exportNotes', reader, shown)).toBe(true);
    expect(isCommandAvailable('item.exportNotes', { ...VIEWER, pdfOpen: true, pdfAnnotatable: true }, shown)).toBe(false); // the context says it, not a side effect of another field
    expect(isCommandAvailable('item.exportNotes', { ...VIEWER, videoOpen: true }, shown)).toBe(false);
    expect(isCommandAvailable('item.exportNotes', { ...VIEWER, imageOpen: true }, shown)).toBe(false);
    expect(isCommandAvailable('item.exportNotes', VIEWER, shown)).toBe(false);
    // The trash: a shown recording or PDF whose item is in it, whichever way the target says so.
    expect(isCommandAvailable('item.exportNotes', reader, [{ ...shown[0], trashed: true }])).toBe(false);
    expect(isCommandAvailable('item.exportNotes', { ...LIB }, [{ ...shown[0], trashed: true }])).toBe(false);
    // A missing file still has its notes in the database (spec 12.1): the library judges the trash only.
    expect(isCommandAvailable('item.exportNotes', LIB, [linkedMissing])).toBe(true);
    expect(isCommandAvailable('item.exportNotes', LIB, [{ kind: 'item', storageMode: 'managed', availability: 'missing' }])).toBe(true);
    // The menu bar knows no target in a reader: it judges the shown tab as one item, for this command only.
    expect(availableMenuCommands(reader)).toContain('item.exportNotes');
    expect(availableMenuCommands({ ...VIEWER, pdfOpen: true, pdfAnnotatable: true })).not.toContain('item.exportNotes');
    expect(availableMenuCommands(VIEWER)).not.toContain('item.exportNotes');
    expect(availableMenuCommands({ ...reader, blocked: true })).not.toContain('item.exportNotes');
    for (const id of ['item.exportCopy', 'item.showInFolder', 'item.openExternally'] as const) expect(availableMenuCommands(reader)).not.toContain(id);
    expect([...SHOWN_ITEM_COMMANDS]).toEqual(['item.exportNotes']);
    // The library: one selected item, its file there.
    const one: CommandContextState = { ...LIB, libraryCount: 3, selectionCount: 1, selectionAvailable: 1 };
    expect(availableMenuCommands(one)).toContain('item.exportNotes');
    expect(availableMenuCommands({ ...one, selectionAvailable: 0, selectionRelinkable: 1 })).toContain('item.exportNotes'); // a file that went missing
    expect(availableMenuCommands({ ...one, selectionCount: 2, selectionAvailable: 2 })).not.toContain('item.exportNotes');
    expect(availableMenuCommands(LIB)).not.toContain('item.exportNotes');
  });
  it('lists the menu-bar commands of a view (the item commands only with a selection)', () => {
    expect(availableMenuCommands(LIB)).toEqual(['file.importManaged', 'file.importLinked', 'collection.new', 'file.checkLibrary', 'file.restore', 'edit.undo', 'edit.redo', 'tab.close', 'view.toggleSidebar', 'app.shortcuts', 'app.settings', 'view.textBigger', 'view.textSmaller', 'app.palette']);
    expect(availableMenuCommands(VIEWER)).toEqual(['file.checkLibrary', 'file.restore', 'edit.undo', 'edit.redo', 'nav.back', 'tab.close', 'view.toggleSidebar', 'app.shortcuts', 'app.settings', 'app.palette']);
    // Blocked: only the main-owned 설정… and ⌘W (a tab or the window closes whatever holds the window).
    expect(availableMenuCommands({ ...LIB, blocked: true })).toEqual(['edit.undo', 'edit.redo', 'tab.close', 'app.settings']);
  });
  it("the 파일 menu's item commands follow the reported selection: exactly one item, and its file is there", () => {
    const one: CommandContextState = { ...LIB, libraryCount: 3, selectionCount: 1, selectionAvailable: 1 };
    expect(availableMenuCommands(one)).toEqual([
      'file.importManaged', 'file.importLinked', 'collection.new', 'file.checkLibrary', 'file.backup', 'file.restore', 'edit.undo', 'edit.redo', 'library.find', 'item.openInBackground', 'tab.close', 'item.showInFolder', 'item.openExternally', 'item.exportCopy', 'item.exportNotes', 'collection.addItems', 'item.trash', 'tag.color1', 'tag.color2', 'tag.color3', 'tag.color4', 'tag.color5', 'tag.color6', 'tag.color7', 'tag.color8', 'view.toggleSidebar', 'view.toggleInspector', 'library.sortBy', 'app.shortcuts', 'app.settings', 'view.textBigger', 'view.textSmaller', 'app.palette',
    ]);
    const refused: CommandContextState[] = [
      LIB, // nothing selected
      { ...one, selectionCount: 2, selectionAvailable: 2 }, // two
      { ...one, selectionAvailable: 0, selectionRelinkable: 1 }, // a linked file that went missing
      { ...one, selectionAvailable: 0 }, // a managed copy that went missing
      { ...one, blocked: true },
    ];
    for (const ctx of refused) {
      expect(availableMenuCommands(ctx), JSON.stringify(ctx)).not.toContain('item.showInFolder');
      expect(availableMenuCommands(ctx), JSON.stringify(ctx)).not.toContain('item.openExternally');
    }
  });
  it('turns the reported selection counts into targets: available first, then linked and missing, then the rest (P-2)', () => {
    const targets = (count: number, available: number, relinkable: number) => selectionTargets(selecting(count, available, relinkable));
    expect(targets(0, 0, 0)).toEqual([]);
    expect(targets(1, 1, 0)).toEqual([managedOk]);
    expect(targets(1, 0, 1)).toEqual([linkedMissing]);
    expect(targets(1, 0, 0)).toEqual([managedMissing]);
    expect(targets(3, 1, 1)).toEqual([managedOk, linkedMissing, managedMissing]);
    // Counts that do not add up never make more targets than items selected.
    expect(targets(2, 5, 5)).toEqual([managedOk, managedOk]);
    expect(targets(2, 1, 5)).toEqual([managedOk, linkedMissing]);
  });
  it('judges a menu-bar item command on the selection, in the library view only (P-2, spec 6)', () => {
    // A variant of the registry stands in for 다시 연결…, which has no menu placement (availability is still by id).
    const placed: CommandSpec[] = [
      { ...commandById('item.showInFolder'), menu: { menu: 'file', group: 2, order: 1 } },
      { ...commandById('item.relink'), menu: { menu: 'file', group: 2, order: 2 } },
      commandById('file.importManaged'),
    ];
    expect(availableMenuCommands(LIB, placed)).toEqual(['file.importManaged']);
    expect(availableMenuCommands(selecting(1, 1), placed)).toEqual(['item.showInFolder', 'file.importManaged']);
    expect(availableMenuCommands(selecting(2, 2), placed)).toEqual(['file.importManaged']);
    expect(availableMenuCommands(selecting(1, 0, 1), placed)).toEqual(['item.relink', 'file.importManaged']);
    expect(availableMenuCommands(selecting(1, 0, 0), placed)).toEqual(['file.importManaged']);
    // The reader shows no table: the menu bar's item commands are off there whatever the counts say.
    expect(availableMenuCommands(selecting(1, 1, 0, 'viewer'), placed)).toEqual([]);
    expect(availableMenuCommands({ ...selecting(1, 1), blocked: true }, placed)).toEqual([]);
  });
  it('focus movement (duringWork) runs while work holds the window, never under a modal surface; main, which knows no surface, keeps blocked', () => {
    const importing = { ...LIB, blocked: true };
    for (const id of ['view.nextPane', 'view.previousPane'] as const) {
      expect(isCommandAvailable(id, importing, [], { modal: false }), id).toBe(true); // an import runs: F6 still moves
      expect(isCommandAvailable(id, importing, [], { modal: true }), id).toBe(false); // a sheet over it
      expect(isCommandAvailable(id, LIB, [], { modal: true }), id).toBe(false); // the palette or the drop overlay
      expect(isCommandAvailable(id, LIB, [], { modal: false }), id).toBe(true);
      expect(isCommandAvailable(id, importing), id).toBe(false); // main's view: blocked is blocked
      expect(isCommandAvailable(id, LIB), id).toBe(true);
    }
    // Everything else still stops while blocked, whatever the surface.
    expect(isCommandAvailable('view.toggleSidebar', importing, [], { modal: false })).toBe(false);
    expect(isCommandAvailable('file.importManaged', importing, [], { modal: false })).toBe(false);
    expect(isCommandAvailable('view.toggleSidebar', LIB, [], { modal: true })).toBe(true); // a menu command closes the palette first
  });
  it('settings is main-owned: available even while blocked', () => {
    expect(MAIN_OWNED_COMMANDS.has('app.settings')).toBe(true);
    expect(isCommandAvailable('app.settings', { ...LIB, blocked: true })).toBe(true);
  });
  it('text size steps stay within 12–15 and reset only away from 13', () => {
    expect(isCommandAvailable('view.textBigger', { ...LIB, textSize: 15 })).toBe(false);
    expect(isCommandAvailable('view.textBigger', { ...LIB, textSize: 14 })).toBe(true);
    expect(isCommandAvailable('view.textSmaller', { ...LIB, textSize: 12 })).toBe(false);
    expect(isCommandAvailable('view.textSmaller', { ...LIB, textSize: 13 })).toBe(true);
    expect(isCommandAvailable('view.textReset', LIB)).toBe(false);
    expect(isCommandAvailable('view.textReset', { ...LIB, textSize: 14 })).toBe(true);
    expect(isCommandAvailable('view.textReset', { ...LIB, textSize: 12 })).toBe(true);
    expect(isCommandAvailable('view.textBigger', { ...VIEWER, textSize: 13 })).toBe(false); // the reader zooms only with a PDF open (P-9)
    expect(isCommandAvailable('view.textReset', { ...LIB, textSize: 14, blocked: true })).toBe(false);
  });
  it('compares reported contexts field by field (main skips a report that changes nothing)', () => {
    expect(sameCommandContext(LIB, { view: 'library', blocked: false, textSize: 13, ...NONE, ...NO_LIBRARY_VIEW })).toBe(true);
    expect(sameCommandContext(LIB, { ...LIB, textSize: 14 })).toBe(false);
    expect(sameCommandContext(LIB, VIEWER)).toBe(false);
    expect(sameCommandContext(LIB, { ...LIB, blocked: true })).toBe(false);
    // A field only one side has (a later task's field against an older report) is a difference.
    expect(sameCommandContext(LIB, { ...LIB, extra: 1 } as CommandContextState)).toBe(false);
    // The sidebar state is part of the report (it relabels the menu), so a change is a new context.
    expect(sameCommandContext({ ...LIB, sidebar: 'shown' }, { ...LIB, sidebar: 'shown' })).toBe(true);
    expect(sameCommandContext({ ...LIB, sidebar: 'shown' }, { ...LIB, sidebar: 'hidden' })).toBe(false);
    expect(sameCommandContext({ ...LIB, inspector: 'shown' }, { ...LIB, inspector: 'hidden' })).toBe(false);
    // The counts enable the menu bar's item commands: each one alone is a new context.
    for (const k of ['libraryCount', 'selectionCount', 'selectionAvailable', 'selectionRelinkable'] as const) {
      expect(sameCommandContext(LIB, { ...LIB, [k]: 1 }), k).toBe(false);
    }
    // The view fields enable and label the menu bar's library items: each one alone is a new context too.
    for (const [k, v] of [['scope', 'collection'], ['collectionCount', 1], ['tagPositions', 1], ['tagFilterCount', 1], ['searchActive', true], ['sortColumn', 'title'], ['sortDirection', 'asc'], ['columnsShown', 1]] as const) {
      expect(sameCommandContext(LIB, { ...LIB, [k]: v }), k).toBe(false);
    }
  });
  it('a toggle is named by what it does now (Mac pattern, design-spec 7.4); the neutral name where no state applies', () => {
    const c = commandById('view.toggleSidebar');
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(c, platform, { sidebar: 'shown' })).toBe('사이드바 가리기');
      expect(commandLabel(c, platform, { sidebar: 'hidden' })).toBe('사이드바 보기');
      expect(commandLabel(c, platform)).toBe('사이드바 보기/가리기');
    }
    // The sidebar state never decides availability.
    expect(isCommandAvailable('view.toggleSidebar', { ...LIB, sidebar: 'hidden' })).toBe(true);
    expect(commandLabel(commandById('nav.back'), 'darwin', { sidebar: 'hidden' })).toBe('라이브러리');
  });

  it('names a toggle after its own pane: one state-label key per command besides `focus` (P-3)', () => {
    for (const c of COMMANDS) if (c.stateLabels) expect(Object.keys(c.stateLabels).filter((k) => k !== 'focus'), c.id).toHaveLength(1);
    // The item panel's toggle follows `inspector`; the sidebar's follows `sidebar`. Neither reads the other.
    const panel: CommandSpec = { ...commandById('view.toggleSidebar'), label: '항목 패널 보기/가리기', stateLabels: { inspector: { shown: '항목 패널 가리기', hidden: '항목 패널 보기' } } };
    const sidebar = commandById('view.toggleSidebar');
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(panel, platform, { inspector: 'shown' }), platform).toBe('항목 패널 가리기');
      expect(commandLabel(panel, platform, { inspector: 'hidden', sidebar: 'shown' }), platform).toBe('항목 패널 보기');
      expect(commandLabel(panel, platform, { sidebar: 'hidden' }), platform).toBe('항목 패널 보기/가리기');
      expect(commandLabel(sidebar, platform, { sidebar: 'hidden', inspector: 'shown' }), platform).toBe('사이드바 보기');
      expect(commandLabel(sidebar, platform, { inspector: 'shown' }), platform).toBe('사이드바 보기/가리기');
    }
    expect(commandMention(panel, 'darwin', { inspector: 'hidden' })).toBe('항목 패널 보기');
  });

  it('prose names a command by its label without the trailing ellipsis (critic T14-n2)', () => {
    // The labels keep "…" where the command asks for more input (menus, buttons, the palette, the ⌘/ sheet).
    expect(commandById('file.importManaged').label).toBe('파일 가져오기…');
    expect(commandMention(commandById('file.importManaged'), 'darwin')).toBe('파일 가져오기');
    expect(commandMention(commandById('app.palette'), 'linux')).toBe('명령 팔레트');
    expect(commandMention(commandById('app.settings'), 'darwin')).toBe('설정');
    // Platform names and state names come through as commandLabel gives them; a label without "…" is unchanged.
    expect(commandMention(commandById('item.showInFolder'), 'linux')).toBe('폴더에서 보기');
    expect(commandMention(commandById('view.toggleSidebar'), 'darwin', { sidebar: 'shown' })).toBe('사이드바 가리기');
    expect(commandMention(commandById('nav.back'), 'darwin')).toBe('라이브러리');
  });
  it('names macOS apps only on macOS', () => {
    const c = { ...commandById('file.importManaged'), labelOff: '다른 이름' };
    expect(commandLabel(c, 'darwin')).toBe('파일 가져오기…');
    expect(commandLabel(c, 'linux')).toBe('다른 이름');
    expect(commandLabel(commandById('file.importManaged'), 'linux')).toBe('파일 가져오기…');
  });
  it('가져오기 취소 is a palette command only, while the import queue has files to finish, from any view (spec 11.1)', () => {
    const c = commandById('file.cancelImport');
    expect(c).toMatchObject({ label: '가져오기 취소', contexts: ['app'], palette: true });
    expect([c.menu, c.contextMenu, c.accelerator, c.key]).toEqual([undefined, undefined, undefined, undefined]);
    expect(inPalette(c)).toBe(true);
    expect(isCommandAvailable('file.cancelImport', LIB)).toBe(false);
    expect(isCommandAvailable('file.cancelImport', { ...LIB, importRunning: true })).toBe(true);
    expect(isCommandAvailable('file.cancelImport', { ...VIEWER, importRunning: true })).toBe(true);
    // Under the duplicate question's sheet the window is held: the sheet is answered first.
    expect(isCommandAvailable('file.cancelImport', { ...LIB, importRunning: true, blocked: true })).toBe(false);
  });
});

describe('tag colors and reading locator', () => {
  it('has 8 unique colors', () => {
    expect(TAG_COLORS).toHaveLength(8);
    expect(new Set(TAG_COLORS.map((c) => c.id)).size).toBe(8);
    expect(TAG_COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c.hex))).toBe(true);
  });
  it('discriminates locator kinds', () => {
    expect(readingLocatorSchema.safeParse({ kind: 'pdf', pageIndex: 3, scale: 1.5 }).success).toBe(true);
    expect(readingLocatorSchema.safeParse({ kind: 'video', timeMs: 1000 }).success).toBe(true);
    expect(readingLocatorSchema.safeParse({ kind: 'pdf', pageIndex: -1 }).success).toBe(false);
    expect(readingLocatorSchema.safeParse({ kind: 'pdf', pageIndex: 1.5 }).success).toBe(false);
    expect(readingLocatorSchema.safeParse({ kind: 'video', timeMs: 1.5 }).success).toBe(false);
    expect(readingLocatorSchema.safeParse({ kind: 'epub', cfi: 'x' }).success).toBe(false);
    expect(readingLocatorSchema.safeParse({ kind: 'pdf', pageIndex: 0, scale: 0 }).success).toBe(false);
  });
});

describe('collection commands (M5 spec 3.4, 9.3)', () => {
  const coll = (id: string): CommandTargetInfo => ({ kind: 'collection', id });
  const lib: CommandContextState = { ...LIB, libraryCount: 3 };

  it('are the five of 9.3, named as the spec names them (U+00A0 after 새 and 이)', () => {
    expect(commandById('collection.new')).toMatchObject({ label: '새\u00a0컬렉션', accelerator: 'Shift+CmdOrCtrl+N', menu: { menu: 'file', group: 1, order: 3 }, contexts: ['library'] });
    expect(commandById('collection.newChild').label).toBe('새\u00a0하위 컬렉션');
    expect(commandById('collection.rename').label).toBe('이름 바꾸기');
    expect(commandById('collection.importInto').label).toBe('이\u00a0컬렉션으로 가져오기…');
    expect(commandById('collection.delete').label).toBe('휴지통으로 이동');
  });
  it('새 컬렉션 is ⇧⌘N in 파일 right after the two imports; it works wherever the library shows and not in the reader', () => {
    expect(isCommandAvailable('collection.new', lib)).toBe(true);
    expect(isCommandAvailable('collection.new', LIB)).toBe(true); // the empty library can have collections too
    expect(isCommandAvailable('collection.new', VIEWER)).toBe(false);
    expect(isCommandAvailable('collection.new', { ...lib, blocked: true })).toBe(false);
    const file = availableMenuCommands(lib).filter((id) => commandById(id).menu?.menu === 'file');
    expect(file.slice(0, 3)).toEqual(['file.importManaged', 'file.importLinked', 'collection.new']);
  });
  it('the other four act on exactly one collection; only the import needs the library view', () => {
    for (const id of ['collection.newChild', 'collection.rename', 'collection.importInto', 'collection.delete'] as const) {
      expect(isCommandAvailable(id, lib, [coll('a')]), id).toBe(true);
      expect(isCommandAvailable(id, lib), `${id} with no target`).toBe(false);
      expect(isCommandAvailable(id, lib, [coll('a'), coll('b')]), `${id} with two`).toBe(false);
      expect(isCommandAvailable(id, lib, [managedOk]), `${id} with an item`).toBe(false);
      expect(isCommandAvailable(id, { ...lib, blocked: true }, [coll('a')]), `${id} blocked`).toBe(false);
    }
    expect(isCommandAvailable('collection.rename', VIEWER, [coll('a')])).toBe(true); // the sidebar stays beside the reader
    expect(isCommandAvailable('collection.importInto', VIEWER, [coll('a')])).toBe(false);
  });
  it('the collection menu lists them in the spec order — 새 하위 · 이름 바꾸기 | 가져오기 | 삭제 — and none of them is on the menu bar but 새 컬렉션', () => {
    const menu = COMMANDS.filter((c) => c.contextMenu?.kinds.includes('collection')).sort((a, b) => a.contextMenu!.group - b.contextMenu!.group || a.contextMenu!.order - b.contextMenu!.order);
    expect(menu.map((c) => [c.id, c.contextMenu!.group])).toEqual([['collection.newChild', 1], ['collection.rename', 1], ['collection.importInto', 2], ['collection.delete', 3]]);
    for (const id of ['collection.newChild', 'collection.rename', 'collection.importInto', 'collection.delete'] as const) expect(commandById(id).menu, id).toBeUndefined();
  });
  it('the palette lists all five; the rename carries the longer name the palette needs, the others keep theirs', () => {
    for (const id of ['collection.new', 'collection.newChild', 'collection.rename', 'collection.importInto', 'collection.delete'] as const) expect(inPalette(commandById(id)), id).toBe(true);
    expect(paletteLabel(commandById('collection.rename'), 'darwin')).toBe('컬렉션 이름 바꾸기');
    expect(commandLabel(commandById('collection.rename'), 'darwin')).toBe('이름 바꾸기');
    expect(paletteLabel(commandById('collection.delete'), 'darwin')).toBe('컬렉션을 휴지통으로 이동');
  });
});

describe('collection.addItems and collection.removeItems (M5 spec 9.2, 9.3)', () => {
  const viewing = (scope: CommandContextState['scope']): CommandContextState => ({ ...LIB, libraryCount: 3, selectionCount: 1, selectionAvailable: 1, scope });

  it('are named as the spec names them: the add is a value submenu with no palette line, the remove a palette command', () => {
    expect(commandById('collection.addItems')).toMatchObject({ label: '컬렉션에 추가', submenu: 'collections', palette: false, contexts: ['item'] });
    expect(commandById('collection.removeItems')).toMatchObject({ label: '이 컬렉션에서 빼기', palette: true, contexts: ['item'] });
    expect(inPalette(commandById('collection.addItems'))).toBe(false);
    expect(inPalette(commandById('collection.removeItems'))).toBe(true);
    expect(submenuProblems(COMMANDS, SUBMENUS)).toEqual([]); // a value submenu has a place and no palette line
  });
  it('컬렉션에 추가 works on any selection in the library — a missing file is filed too — and not in the reader, with no selection or while blocked', () => {
    expect(isCommandAvailable('collection.addItems', viewing('all'), [managedOk])).toBe(true);
    expect(isCommandAvailable('collection.addItems', viewing('unfiled'), [managedOk, linkedMissing])).toBe(true);
    expect(isCommandAvailable('collection.addItems', viewing('collection'), [managedOk])).toBe(true);
    expect(isCommandAvailable('collection.addItems', viewing('all'))).toBe(false);
    expect(isCommandAvailable('collection.addItems', { ...viewing('all'), view: 'viewer' }, [managedOk])).toBe(false);
    expect(isCommandAvailable('collection.addItems', { ...viewing('all'), blocked: true }, [managedOk])).toBe(false);
  });
  it('이 컬렉션에서 빼기 needs a collection to be viewed (the scope the owner chose to take out of, with what is below it)', () => {
    expect(isCommandAvailable('collection.removeItems', viewing('collection'), [managedOk])).toBe(true);
    for (const scope of ['all', 'recent', 'unfiled', 'duplicates'] as const) expect(isCommandAvailable('collection.removeItems', viewing(scope), [managedOk]), scope).toBe(false);
    expect(isCommandAvailable('collection.removeItems', viewing('collection'))).toBe(false);
    expect(isCommandAvailable('collection.removeItems', { ...viewing('collection'), blocked: true }, [managedOk])).toBe(false);
  });
  it('the menu bar judges them on the reported selection: the add everywhere in the library, the remove only inside a collection', () => {
    expect(availableMenuCommands(viewing('all'))).toContain('collection.addItems');
    expect(availableMenuCommands(viewing('all'))).not.toContain('collection.removeItems');
    expect(availableMenuCommands(viewing('collection'))).toEqual(expect.arrayContaining(['collection.addItems', 'collection.removeItems']));
    expect(availableMenuCommands({ ...viewing('collection'), selectionCount: 0, selectionAvailable: 0 })).not.toContain('collection.addItems');
  });
  it('both follow 기본 앱으로 열기 in 파일, and sit in their own group of the item menu after 사본 내보내기… (7.3 order: 추가 · 빼기)', () => {
    const file = COMMANDS.filter((c) => c.menu?.menu === 'file').sort((a, b) => a.menu!.group - b.menu!.group || a.menu!.order - b.menu!.order).map((c) => c.id);
    expect(file.slice(-2)).toEqual(['tab.close', 'tab.reopenClosed']); // the last group, above 창 닫기
    expect(file.slice(-13, -7)).toEqual(['item.showInFolder', 'item.exportCopy', 'item.exportNotes', 'item.openExternally', 'collection.addItems', 'collection.removeItems']);
    expect(file.slice(-7, -4)).toEqual(['file.checkLibrary', 'file.backup', 'file.restore']); // 파일's third group, before the trash's
    const item = COMMANDS.filter((c) => c.contextMenu?.kinds.includes('item')).sort((a, b) => a.contextMenu!.group - b.contextMenu!.group || a.contextMenu!.order - b.contextMenu!.order);
    expect(item.map((c) => [c.id, c.contextMenu!.group])).toEqual([
      ['item.relink', 0], ['item.open', 1], ['item.openInBackground', 1], ['item.showInFolder', 2], ['item.exportCopy', 2], ['item.exportNotes', 2], ['collection.addItems', 3], ['collection.removeItems', 3], ['duplicates.keepOne', 4], ['item.trash', 4],
    ]);
    expect(commandById('collection.removeItems').contextMenu?.onlyWhenAvailable).toBe(true); // absent outside a collection, not greyed
    expect(commandById('collection.addItems').contextMenu?.onlyWhenAvailable).toBeUndefined();
  });
});

describe('duplicate clean-up (M6 spec 5, 11.1)', () => {
  const dupes: CommandContextState = { ...LIB, libraryCount: 5, scope: 'duplicates', selectionCount: 1, selectionAvailable: 1 };
  it('하나만 남기고 휴지통으로: rows of 중복 항목 in any file state, only there, never while blocked', () => {
    expect(isCommandAvailable('duplicates.keepOne', dupes, [managedOk])).toBe(true);
    expect(isCommandAvailable('duplicates.keepOne', dupes, [linkedMissing, managedOk])).toBe(true);
    expect(isCommandAvailable('duplicates.keepOne', dupes, [])).toBe(false);
    expect(isCommandAvailable('duplicates.keepOne', { ...dupes, scope: 'all' }, [managedOk])).toBe(false);
    expect(isCommandAvailable('duplicates.keepOne', { ...dupes, view: 'viewer' }, [managedOk])).toBe(false);
    expect(isCommandAvailable('duplicates.keepOne', { ...dupes, blocked: true }, [managedOk])).toBe(false);
    const c = commandById('duplicates.keepOne');
    expect(c).toMatchObject({ label: '하나만 남기고 휴지통으로', contexts: ['item'], palette: true, contextMenu: { kinds: ['item'], onlyWhenAvailable: true } });
    expect(c.menu ?? c.accelerator ?? c.key).toBeUndefined();
  });
  it('중복 N묶음 모두 정리: two groups or more in the library view; its name says how many', () => {
    expect(isCommandAvailable('duplicates.keepOneAll', { ...LIB, duplicateGroups: 2 })).toBe(true);
    expect(isCommandAvailable('duplicates.keepOneAll', { ...LIB, duplicateGroups: 1 })).toBe(false);
    expect(isCommandAvailable('duplicates.keepOneAll', LIB)).toBe(false);
    expect(isCommandAvailable('duplicates.keepOneAll', { ...VIEWER, duplicateGroups: 3 })).toBe(false);
    expect(isCommandAvailable('duplicates.keepOneAll', { ...LIB, duplicateGroups: 3, blocked: true })).toBe(false);
    const c = commandById('duplicates.keepOneAll');
    expect(commandLabel(c, 'darwin', { duplicateGroups: 3 })).toBe('중복 3묶음 모두 정리');
    expect(paletteLabel(c, 'linux', { duplicateGroups: 2 })).toBe('중복 2묶음 모두 정리');
    expect(commandLabel(c, 'darwin')).toBe('중복 묶음 모두 정리');
    expect(commandLabel(commandById('item.open'), 'darwin', { duplicateGroups: 3 })).toBe('열기');
    expect(inPalette(c)).toBe(true);
    expect(c.menu ?? c.contextMenu ?? c.accelerator ?? c.key).toBeUndefined();
  });
});

describe('the reader commands (P-9, P-14)', () => {
  const PDF_OPEN: CommandContextState = { ...VIEWER, pdfOpen: true };
  const SHARED = ['view.textBigger', 'view.textSmaller', 'view.textReset'] as const;
  const READER = COMMANDS.filter((c) => c.id.startsWith('reader.') && !c.id.startsWith('reader.imageBackground'));

  it('stateLabels.view names both views: the library keeps its text size names, the reader zooms', () => {
    const names = Object.fromEntries(SHARED.map((id) => [id, commandById(id).stateLabels?.view]));
    expect(names).toEqual({
      'view.textBigger': { library: '글자 크게', viewer: '확대' },
      'view.textSmaller': { library: '글자 작게', viewer: '축소' },
      'view.textReset': { library: '기본 글자 크기', viewer: '실제 크기' },
    });
    for (const id of SHARED) {
      const c = commandById(id);
      expect(c.contexts, id).toEqual(['library', 'viewer']);
      expect(Object.keys(c.stateLabels!), id).toEqual(['view']); // one key per command (P-3)
      for (const platform of ['darwin', 'linux', 'win32']) {
        expect(commandLabel(c, platform, { view: 'library' }), id).toBe(c.stateLabels!.view!.library);
        expect(commandLabel(c, platform, { view: 'viewer' }), id).toBe(c.stateLabels!.view!.viewer);
        expect(commandLabel(c, platform), id).toBe(c.label); // the neutral name where no view applies
      }
      expect(c.keywords?.some((k) => /[가-힣]/.test(k)), id).toBe(true);
    }
    // ⌘F is the same kind of shared key: the library's quick search, the reader's find bar.
    const find = commandById('library.find');
    expect(find.stateLabels).toEqual({ view: { library: '빠른 검색', viewer: '찾기' } });
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(find, platform, { view: 'viewer' })).toBe('찾기');
      expect(commandLabel(find, platform, { view: 'library' })).toBe('빠른 검색');
      expect(commandLabel(find, platform)).toBe('빠른 검색');
    }
    expect(isCommandAvailable('library.find', VIEWER)).toBe(false);
    expect(isCommandAvailable('library.find', PDF_OPEN)).toBe(true);
    expect(isCommandAvailable('library.find', { ...PDF_OPEN, blocked: true })).toBe(false);
    expect(isCommandAvailable('library.find', { ...LIB, libraryCount: 2 })).toBe(true);
    expect(isCommandAvailable('library.find', { ...LIB, libraryCount: 0 })).toBe(false);
  });
  it('lets ⌘+ ⌘− ⌘0 run in the reader with a PDF open, by the zoom rule, and in the library by the text size rule', () => {
    for (const id of SHARED) {
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
      expect(isCommandAvailable(id, PDF_OPEN), id).toBe(true);
      expect(isCommandAvailable(id, { ...PDF_OPEN, blocked: true }), id).toBe(false);
      expect(isCommandAvailable(id, { ...PDF_OPEN, textSize: 15 }), id).toBe(true); // the text size does not limit zoom
    }
    expect(isCommandAvailable('view.textBigger', { ...LIB, pdfOpen: true, textSize: 15 })).toBe(false);
    expect(isCommandAvailable('view.textReset', { ...LIB, pdfOpen: true })).toBe(false);
    expect(availableMenuCommands(PDF_OPEN)).toEqual(expect.arrayContaining(['view.textBigger', 'view.textSmaller', 'view.textReset']));
  });
  it('every reader.* command needs pdfOpen in the viewer, and exists nowhere else', () => {
    expect(READER.map((c) => c.id).sort()).toEqual([
      'reader.findNext', 'reader.findPrevious', 'reader.findSelection', 'reader.goToPage', 'reader.pageColorAuto', 'reader.pageColorDark', 'reader.pageColorOriginal', 'reader.pageColorSepia', 'reader.rotateCcw', 'reader.rotateCw', 'reader.scrollHorizontal', 'reader.scrollPage', 'reader.scrollVertical', 'reader.showNotes', 'reader.showOutline', 'reader.showSessions', 'reader.showThumbnails', 'reader.spreadEven', 'reader.spreadNone', 'reader.spreadOdd', 'reader.zoomAuto', 'reader.zoomPageFit', 'reader.zoomPageWidth',
    ]);
    for (const c of READER) {
      expect(c.contexts, c.id).toEqual(['viewer']);
      expect(isCommandAvailable(c.id, VIEWER), c.id).toBe(false);
      expect(isCommandAvailable(c.id, { ...VIEWER, pdfOpen: false }), c.id).toBe(false);
      expect(isCommandAvailable(c.id, PDF_OPEN), c.id).toBe(true);
      expect(isCommandAvailable(c.id, { ...PDF_OPEN, blocked: true }), c.id).toBe(false);
      expect(isCommandAvailable(c.id, { ...LIB, pdfOpen: true }), c.id).toBe(false);
      expect(inPalette(c), c.id).toBe(true);
      expect(c.keywords?.some((k) => /[가-힣]/.test(k)), `${c.id}: a Korean keyword`).toBe(true);
    }
  });
  it('places the find and sidebar commands after ⌘F in 편집 and after the item panel in 보기', () => {
    expect(commandById('reader.findNext')).toMatchObject({ label: '다음 찾기', accelerator: 'CmdOrCtrl+G', menu: { menu: 'edit', group: 1, order: 2 } });
    expect(commandById('reader.findPrevious')).toMatchObject({ label: '이전 찾기', accelerator: 'Shift+CmdOrCtrl+G', menu: { menu: 'edit', group: 1, order: 3 } });
    expect(commandById('reader.findSelection')).toMatchObject({ label: '선택한 글로 찾기', accelerator: 'CmdOrCtrl+E', menu: { menu: 'edit', group: 1, order: 4 } });
    expect(commandById('reader.showThumbnails')).toMatchObject({ label: '썸네일 보기', accelerator: 'Alt+CmdOrCtrl+2', menu: { menu: 'view', group: 2, order: 4 } });
    expect(commandById('reader.showOutline')).toMatchObject({ label: '목차 보기', accelerator: 'Alt+CmdOrCtrl+3', menu: { menu: 'view', group: 2, order: 5 } });
  });
  it('names and places the reader commands', () => {
    expect(commandById('reader.zoomAuto')).toMatchObject({ label: '자동 맞춤', menu: { menu: 'view', group: 4, order: 1 } });
    expect(commandById('reader.zoomPageWidth')).toMatchObject({ label: '너비에 맞춤', menu: { menu: 'view', group: 4, order: 2 } });
    expect(commandById('reader.zoomPageFit')).toMatchObject({ label: '한 쪽 전체 보기', menu: { menu: 'view', group: 4, order: 3 } });
    expect(commandById('reader.rotateCw')).toMatchObject({ label: '시계 방향으로 회전', accelerator: 'CmdOrCtrl+R', menu: { menu: 'view', group: 5, order: 1 } });
    expect(commandById('reader.rotateCcw')).toMatchObject({ label: '반시계 방향으로 회전', accelerator: 'CmdOrCtrl+L', menu: { menu: 'view', group: 5, order: 2 } });
    expect(commandById('reader.goToPage')).toMatchObject({ label: '쪽으로 이동…', accelerator: 'Alt+CmdOrCtrl+G', menu: { menu: 'go', group: 1, order: 2 } });
    const colours = ['Auto', 'Original', 'Sepia', 'Dark'].map((n) => commandById(`reader.pageColor${n}` as never));
    expect(colours.map((c) => c.label)).toEqual(['앱 테마 따르기', '원본', '세피아', '어둡게']);
    expect(colours.map((c) => paletteLabel(c, 'darwin'))).toEqual(['쪽 색: 앱 테마 따르기', '쪽 색: 원본', '쪽 색: 세피아', '쪽 색: 어둡게']);
    for (const c of colours) expect(c.menu, c.id).toBeUndefined(); // the group 쪽 색 ▸ holds the position (P-14)
  });
  it('lists 스크롤 ▸ and 펼침 ▸ in 보기 after 쪽 색 ▸, as groups whose members carry no placement', () => {
    const scroll = SUBMENUS.find((s) => s.id === 'scrollMode')!;
    const spread = SUBMENUS.find((s) => s.id === 'spreadMode')!;
    expect(scroll).toMatchObject({ label: '스크롤', menu: { menu: 'view', group: 5, order: 4 } });
    expect(spread).toMatchObject({ label: '펼침', menu: { menu: 'view', group: 5, order: 5 } });
    expect(scroll.commands).toEqual(['reader.scrollVertical', 'reader.scrollHorizontal', 'reader.scrollPage']);
    expect(spread.commands).toEqual(['reader.spreadNone', 'reader.spreadOdd', 'reader.spreadEven']);
    expect(submenuProblems(COMMANDS, SUBMENUS)).toEqual([]);
    for (const id of [...scroll.commands, ...spread.commands]) {
      const c = commandById(id);
      expect(c.menu, id).toBeUndefined();
      expect(c.accelerator, id).toBeUndefined();
      expect(c.contexts, id).toEqual(['viewer']);
    }
    expect([...scroll.commands, ...spread.commands].map((id) => commandById(id).label)).toEqual(['세로로 이어서', '가로로 이어서', '한 쪽씩', '펼치지 않음', '홀수 쪽부터', '짝수 쪽부터']);
    expect(paletteLabel(commandById('reader.scrollPage'), 'darwin')).toBe('스크롤: 한 쪽씩');
    expect(paletteLabel(commandById('reader.spreadOdd'), 'darwin')).toBe('펼침: 홀수 쪽부터');
  });
  it('turns the three spread commands off while the scroll is horizontal, and the others never', () => {
    for (const id of ['reader.spreadNone', 'reader.spreadOdd', 'reader.spreadEven'] as const) {
      expect(isCommandAvailable(id, PDF_OPEN), id).toBe(true);
      expect(isCommandAvailable(id, { ...PDF_OPEN, pdfScroll: 'vertical' }), id).toBe(true);
      expect(isCommandAvailable(id, { ...PDF_OPEN, pdfScroll: 'page' }), id).toBe(true);
      expect(isCommandAvailable(id, { ...PDF_OPEN, pdfScroll: 'horizontal' }), id).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfScroll: 'vertical' }), id).toBe(false);
    }
    for (const id of ['reader.scrollVertical', 'reader.scrollHorizontal', 'reader.scrollPage'] as const) {
      expect(isCommandAvailable(id, { ...PDF_OPEN, pdfScroll: 'horizontal' }), id).toBe(true);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
    }
  });
  it('lists 쪽 색 ▸ in 보기 after the rotation, as a group of the four colour commands', () => {
    const group = SUBMENUS.find((s) => s.id === 'pageColor')!;
    expect(group).toMatchObject({ label: '쪽 색', menu: { menu: 'view', group: 5, order: 3 } });
    expect(group.commands).toEqual(['reader.pageColorAuto', 'reader.pageColorOriginal', 'reader.pageColorSepia', 'reader.pageColorDark']);
    expect(submenuProblems(COMMANDS, SUBMENUS)).toEqual([]);
    const menu = availableMenuCommands(PDF_OPEN);
    expect(menu).toEqual(expect.arrayContaining(['reader.zoomAuto', 'reader.rotateCw', 'reader.goToPage', ...group.commands]));
    expect(availableMenuCommands(VIEWER).filter((id) => id.startsWith('reader.'))).toEqual([]);
    expect(availableMenuCommands({ ...LIB, pdfOpen: true }).filter((id) => id.startsWith('reader.'))).toEqual([]);
  });
});

describe('the image reader’s commands (M7c spec 9)', () => {
  const IMAGE_OPEN: CommandContextState = { ...VIEWER, imageOpen: true };
  const SHARED = ['view.textBigger', 'view.textSmaller', 'view.textReset', 'reader.zoomPageWidth', 'reader.zoomPageFit', 'reader.rotateCw', 'reader.rotateCcw'] as const;

  it('zooms, fits and turns a picture that is drawn, as it does a PDF', () => {
    for (const id of SHARED) {
      expect(isCommandAvailable(id, IMAGE_OPEN), id).toBe(true);
      expect(isCommandAvailable(id, { ...IMAGE_OPEN, blocked: true }), id).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, imageOpen: false }), id).toBe(false); // opening, or one that cannot be drawn
    }
    // The library sizes its text by its own rule whatever a hidden reader reports.
    expect(isCommandAvailable('view.textBigger', { ...LIB, imageOpen: true, textSize: 15 })).toBe(false);
    expect(isCommandAvailable('reader.zoomPageFit', { ...LIB, imageOpen: true })).toBe(false);
    expect(availableMenuCommands(IMAGE_OPEN)).toEqual(expect.arrayContaining([...SHARED]));
  });
  it('keeps the PDF’s own commands off: the automatic fit, the page colours, the flow, find, pages, history and the item panel', () => {
    const pdfOnly = COMMANDS.filter((c) => c.id.startsWith('reader.') && !(SHARED as readonly string[]).includes(c.id) && !c.id.startsWith('reader.imageBackground')).map((c) => c.id);
    expect(pdfOnly).toEqual(expect.arrayContaining(['reader.zoomAuto', 'reader.pageColorAuto', 'reader.scrollVertical', 'reader.spreadOdd', 'reader.findNext', 'reader.goToPage', 'reader.showThumbnails']));
    for (const id of [...pdfOnly, 'library.find', 'nav.historyBack', 'nav.historyForward', 'view.toggleInspector', 'translation.translateSelection'] as const) {
      expect(isCommandAvailable(id, { ...IMAGE_OPEN, historyBack: true, historyForward: true, pdfSelection: true }), id).toBe(false);
    }
  });
  it('names 한 쪽 전체 보기 창에 맞춤 for a picture, ahead of the view, in every surface', () => {
    const fit = commandById('reader.zoomPageFit');
    expect(fit.stateLabels).toEqual({ reader: { image: '창에 맞춤' } });
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(fit, platform, { view: 'viewer', imageOpen: true }), platform).toBe('창에 맞춤');
      expect(commandLabel(fit, platform, { view: 'viewer' }), platform).toBe('한 쪽 전체 보기');
      expect(commandLabel(fit, platform, { view: 'viewer', imageOpen: false }), platform).toBe('한 쪽 전체 보기');
      expect(commandLabel(fit, platform), platform).toBe('한 쪽 전체 보기');
      expect(paletteLabel(fit, platform, { view: 'viewer', imageOpen: true }), platform).toBe('창에 맞춤');
    }
    // The other zoom names do not change for a picture: 너비에 맞춤, and 확대 · 축소 · 실제 크기 by the view.
    expect(commandLabel(commandById('reader.zoomPageWidth'), 'darwin', { view: 'viewer', imageOpen: true })).toBe('너비에 맞춤');
    expect(commandLabel(commandById('view.textBigger'), 'darwin', { view: 'viewer', imageOpen: true })).toBe('확대');
    expect(commandLabel(commandById('view.textReset'), 'darwin', { view: 'viewer', imageOpen: true })).toBe('실제 크기');
  });
  it('has the three backgrounds as commands of the picture alone, grouped as 배경 ▸ in 보기, with a palette name and no key', () => {
    const ids = ['reader.imageBackgroundLight', 'reader.imageBackgroundDark', 'reader.imageBackgroundChecker'] as const;
    expect(ids.map((id) => [commandById(id).label, commandById(id).paletteLabel])).toEqual([['밝게', '배경: 밝게'], ['어둡게', '배경: 어둡게'], ['체크무늬', '배경: 체크무늬']]);
    for (const id of ids) {
      const c = commandById(id);
      expect(c.contexts, id).toEqual(['viewer']);
      expect(c.menu, id).toBeUndefined();
      expect(c.accelerator, id).toBeUndefined();
      expect(inPalette(c), id).toBe(true);
      expect(isCommandAvailable(id, IMAGE_OPEN), id).toBe(true);
      expect(isCommandAvailable(id, { ...IMAGE_OPEN, blocked: true }), id).toBe(false);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, imageOpen: false }), id).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true }), id).toBe(false); // a PDF has page colours instead
      expect(isCommandAvailable(id, { ...LIB, imageOpen: true }), id).toBe(false);
      expect(c.keywords?.some((k) => /[가-힣]/.test(k)), `${id}: a Korean keyword`).toBe(true);
    }
    expect(IMAGE_BACKGROUNDS).toEqual(['light', 'dark', 'checker']);
    expect(SUBMENUS.find((s) => s.id === 'imageBackground')).toEqual({
      id: 'imageBackground', label: '배경', commands: [...ids], menu: { menu: 'view', group: 5, order: 6 },
    });
    expect(submenuProblems(COMMANDS, SUBMENUS)).toEqual([]);
  });
  it('carries imageOpen like the other flat fields', () => {
    expect(sameCommandContext(IMAGE_OPEN, { ...VIEWER, imageOpen: true })).toBe(true);
    expect(sameCommandContext(IMAGE_OPEN, VIEWER)).toBe(false);
  });
});

describe('tab commands (M7b spec 3.4, 9)', () => {
  const TABS = ['tab.close', 'tab.reopenClosed', 'tab.next', 'tab.previous', 'tab.goTo2', 'tab.goTo3', 'tab.goTo4', 'tab.goTo5', 'tab.goTo6', 'tab.goTo7', 'tab.goTo8', 'tab.last', 'tab.moveLeft', 'tab.moveRight', 'tab.closeOthers', 'tab.revealInLibrary'] as const;
  const withTabs = (n: number, over: Partial<CommandContextState> = {}): CommandContextState => ({ ...VIEWER, tabCount: n, ...over });

  it('names the keys and places the commands as the table says', () => {
    expect(commandById('item.openInBackground')).toMatchObject({ label: '새\u00a0탭에서 열기', accelerator: 'CmdOrCtrl+Enter', contexts: ['item'], menu: { menu: 'file' }, contextMenu: { kinds: ['item'] } });
    expect(commandById('tab.close')).toMatchObject({ label: '탭 닫기', accelerator: 'CmdOrCtrl+W', menu: { menu: 'file' }, contexts: ['app'], contextMenu: { kinds: ['tab'], group: 1 } });
    expect(commandById('tab.reopenClosed')).toMatchObject({ label: '닫은 탭 다시 열기', accelerator: 'Shift+CmdOrCtrl+T', menu: { menu: 'file' } });
    expect(commandById('tab.next')).toMatchObject({ label: '다음 탭', accelerator: 'Ctrl+Tab', menu: { menu: 'window' } });
    expect(commandById('tab.previous')).toMatchObject({ label: '이전 탭', accelerator: 'Ctrl+Shift+Tab', menu: { menu: 'window' } });
    for (let n = 2; n <= 8; n++) expect(commandById(`tab.goTo${n}` as never), String(n)).toMatchObject({ label: `${n}번째 탭`, accelerator: `CmdOrCtrl+${n}`, menu: { menu: 'window', hidden: true } });
    expect(commandById('tab.last')).toMatchObject({ label: '마지막 탭', accelerator: 'CmdOrCtrl+9', menu: { menu: 'window', hidden: true } });
    expect(commandById('tab.closeOthers')).toMatchObject({ label: '다른\u00a0탭 닫기', contextMenu: { kinds: ['tab'] } });
    expect(commandById('tab.revealInLibrary')).toMatchObject({ label: '라이브러리에서 보기', contextMenu: { kinds: ['tab'] } });
    expect(commandById('item.showInFolder').contextMenu!.kinds).toEqual(['item', 'tab']);
    expect(acceleratorLabel('Ctrl+Tab', 'darwin')).toBe('⌃⇥');
    expect(acceleratorLabel('Shift+CmdOrCtrl+T', 'darwin')).toBe('⇧⌘T');
    expect(acceleratorLabel('CmdOrCtrl+Enter', 'darwin')).toBe('⌘↩');
  });
  it('moves a tab by keys of the tab strip: no accelerator, no menu item (R2), but the palette runs it', () => {
    for (const id of ['tab.moveLeft', 'tab.moveRight'] as const) {
      const c = commandById(id);
      expect(c.accelerator, id).toBeUndefined();
      expect(c.key, id).toBeUndefined();
      expect(c.menu, id).toBeUndefined();
      expect(inPalette(c), id).toBe(true);
    }
  });
  it('keeps every new accelerator unique on all three platforms, and ⌘1 the library\'s', () => {
    for (const platform of ['darwin', 'linux', 'win32']) {
      const accels = COMMANDS.flatMap((c) => (c.accelerator ? [acceleratorLabel(c.accelerator, platform)] : []));
      expect(accels.filter((a, i) => accels.indexOf(a) !== i), platform).toEqual([]);
      for (const id of TABS) {
        const c = commandById(id);
        if (c.accelerator) expect(accels.filter((a) => a === acceleratorLabel(c.accelerator!, platform)), `${platform} ${id}`).toHaveLength(1);
      }
    }
    expect(commandById('nav.back').accelerator).toBe('CmdOrCtrl+1');
  });
  it('hides a menu item only in 윈도우, and a tab-kind context menu command is an app-context command', () => {
    const hidden = COMMANDS.filter((c) => c.menu?.hidden);
    expect(hidden.map((c) => c.id)).toEqual(['tab.goTo2', 'tab.goTo3', 'tab.goTo4', 'tab.goTo5', 'tab.goTo6', 'tab.goTo7', 'tab.goTo8', 'tab.last']);
    for (const c of hidden) expect(c.menu!.menu, c.id).toBe('window');
    for (const c of COMMANDS.filter((x) => x.contextMenu?.kinds.includes('tab') && x.id !== 'item.showInFolder')) expect(c.contexts, c.id).toEqual(['app']);
    expect(CONTEXT_MENU_KINDS).toContain('tab');
  });
  it('switches only to tabs that exist (the library tab is the first; reader tabs are 2…)', () => {
    expect(isCommandAvailable('tab.next', LIB)).toBe(false);
    expect(isCommandAvailable('tab.next', withTabs(1))).toBe(true);
    expect(isCommandAvailable('tab.previous', withTabs(1, { view: 'library' }))).toBe(true); // also from the library tab
    expect(isCommandAvailable('tab.last', withTabs(1))).toBe(true);
    expect(isCommandAvailable('tab.last', LIB)).toBe(false);
    expect(isCommandAvailable('tab.goTo2', withTabs(1))).toBe(true);
    expect(isCommandAvailable('tab.goTo3', withTabs(1))).toBe(false);
    expect(isCommandAvailable('tab.goTo3', withTabs(2))).toBe(true);
    expect(isCommandAvailable('tab.goTo8', withTabs(6))).toBe(false);
    expect(isCommandAvailable('tab.goTo8', withTabs(7))).toBe(true);
  });
  it('closes any time (blocked too), closes the others with two tabs, reopens only what can open, moves with two tabs in the reader', () => {
    expect(isCommandAvailable('tab.close', LIB)).toBe(true); // the library tab closes the window
    expect(isCommandAvailable('tab.close', withTabs(1, { blocked: true }))).toBe(true); // ⌘W stays on under a sheet or a panel, as the window role it replaced
    expect(isCommandAvailable('tab.close', { ...LIB, blocked: true })).toBe(true);
    expect(isCommandAvailable('tab.next', withTabs(1, { blocked: true }))).toBe(false);
    expect(isCommandAvailable('tab.close', withTabs(1, { blocked: true }), [], { modal: true })).toBe(false); // not under a sheet's question or the palette
    expect(isCommandAvailable('tab.closeOthers', withTabs(1))).toBe(false);
    expect(isCommandAvailable('tab.closeOthers', withTabs(2))).toBe(true);
    expect(isCommandAvailable('tab.reopenClosed', withTabs(0))).toBe(false);
    expect(isCommandAvailable('tab.reopenClosed', { ...LIB, closedOpenable: true })).toBe(true);
    expect(isCommandAvailable('tab.moveLeft', withTabs(1))).toBe(false);
    expect(isCommandAvailable('tab.moveLeft', withTabs(2))).toBe(true);
    expect(isCommandAvailable('tab.moveRight', withTabs(2, { view: 'library' }))).toBe(false);
  });
  it('shows an item in the library unless it is in the trash', () => {
    expect(isCommandAvailable('tab.revealInLibrary', withTabs(1), [managedOk])).toBe(true);
    expect(isCommandAvailable('tab.revealInLibrary', withTabs(1), [{ ...managedOk, trashed: true }])).toBe(false);
    expect(isCommandAvailable('tab.revealInLibrary', withTabs(1), [])).toBe(false);
  });
  it('shows a file in the folder unless its item is in the trash (main answers NOT_FOUND for it)', () => {
    expect(isCommandAvailable('item.showInFolder', withTabs(1), [managedOk])).toBe(true);
    expect(isCommandAvailable('item.showInFolder', withTabs(1), [{ ...managedOk, trashed: true }])).toBe(false);
  });
  it('opens several items as tabs, in the background too, but not from the trash view or without a selection', () => {
    expect(isCommandAvailable('item.open', selecting(3, 3), [managedOk, managedOk, managedOk])).toBe(true);
    expect(isCommandAvailable('item.openInBackground', selecting(1, 1), [managedOk])).toBe(true);
    expect(isCommandAvailable('item.openInBackground', selecting(3, 3), [managedOk, managedOk, managedOk])).toBe(true);
    expect(isCommandAvailable('item.openInBackground', selecting(0, 0), [])).toBe(false);
    expect(isCommandAvailable('item.openInBackground', { ...selecting(1, 1), scope: 'trash' }, [managedOk])).toBe(false);
    expect(isCommandAvailable('item.openInBackground', selecting(1, 1, 0, 'viewer'), [managedOk])).toBe(false);
    expect(availableMenuCommands(selecting(2, 2))).toContain('item.openInBackground');
    expect(availableMenuCommands(selecting(0, 0))).not.toContain('item.openInBackground');
  });
  it('names the open commands with the number when several items are chosen', () => {
    expect(commandLabel(commandById('item.open'), 'darwin', { selectionCount: 1 })).toBe('열기');
    expect(commandLabel(commandById('item.open'), 'darwin', { selectionCount: 3 })).toBe('탭 3개로 열기');
    expect(commandLabel(commandById('item.openInBackground'), 'darwin')).toBe('새\u00a0탭에서 열기');
    expect(commandLabel(commandById('item.openInBackground'), 'darwin', { selectionCount: 12 })).toBe('새\u00a0탭 12개로 열기');
  });
  it('lists the tab commands for the palette with Korean words, except the numbered ones', () => {
    for (const id of ['tab.close', 'tab.reopenClosed', 'tab.next', 'tab.previous', 'tab.moveLeft', 'tab.moveRight'] as const) expect(inPalette(commandById(id)), id).toBe(true);
    for (const id of ['tab.goTo2', 'tab.last', 'tab.closeOthers', 'tab.revealInLibrary'] as const) expect(inPalette(commandById(id)), id).toBe(false);
  });
});

describe('the session list (T1a spec 8.9, 11)', () => {
  const PDF: CommandContextState = { ...VIEWER, pdfOpen: true };
  it('the reader\'s sidebar lists thumbnails, the outline or sessions; ⌥⌘5 is 세션 보기, after 목차 보기 in 보기, with a PDF open', () => {
    expect(READER_NAVS).toEqual(['thumbnails', 'outline', 'notes', 'sessions']);
    const c = commandById('reader.showSessions');
    expect(c).toMatchObject({ label: '세션 보기', accelerator: 'Alt+CmdOrCtrl+5', menu: { menu: 'view', group: 2, order: 5.1 }, contexts: ['viewer'] });
    expect(acceleratorLabel(c.accelerator!, 'darwin')).toBe('⌥⌘5');
    expect(inPalette(c)).toBe(true);
    expect(c.keywords).toEqual(expect.arrayContaining(['세션', '튜터']));
    expect(isCommandAvailable('reader.showSessions', PDF)).toBe(true);
    expect(isCommandAvailable('reader.showSessions', VIEWER)).toBe(false);
    expect(isCommandAvailable('reader.showSessions', { ...LIB, libraryCount: 3 })).toBe(false);
    const menu = availableMenuCommands(PDF);
    expect(menu.indexOf('reader.showSessions')).toBe(menu.indexOf('reader.showOutline') + 2);
  });
  it('⌥⌘4 is 필기 보기, between 목차 보기 and 세션 보기 in 보기, with a PDF open and no other reader (M9a spec 8.1)', () => {
    const c = commandById('reader.showNotes');
    expect(c).toMatchObject({ label: '필기 보기', accelerator: 'Alt+CmdOrCtrl+4', menu: { menu: 'view', group: 2, order: 5.05 }, contexts: ['viewer'] });
    expect(acceleratorLabel(c.accelerator!, 'darwin')).toBe('⌥⌘4');
    expect(inPalette(c)).toBe(true);
    expect(c.keywords).toEqual(expect.arrayContaining(['필기', '하이라이트']));
    expect(isCommandAvailable('reader.showNotes', PDF)).toBe(true);
    expect(isCommandAvailable('reader.showNotes', VIEWER)).toBe(false);
    expect(isCommandAvailable('reader.showNotes', { ...LIB, libraryCount: 3 })).toBe(false);
    expect(isCommandAvailable('reader.showNotes', { ...PDF, blocked: true })).toBe(false);
    const menu = availableMenuCommands(PDF);
    expect(menu.indexOf('reader.showNotes')).toBe(menu.indexOf('reader.showOutline') + 1);
  });
  it('a time reader takes ⌥⌘4 as 시간 메모 보기 (M9a spec 9.2), off the stage; the segment order is 대본, 시간 메모, 세션', () => {
    const open = { ...VIEWER, videoOpen: true };
    expect(isCommandAvailable('reader.showNotes', open)).toBe(true);
    expect(isCommandAvailable('reader.showNotes', { ...open, videoStage: true })).toBe(false);
    expect(isCommandAvailable('reader.showNotes', { ...open, audioOpen: true })).toBe(true);
    expect(commandLabel(commandById('reader.showNotes'), 'linux', { videoOpen: true })).toBe('시간\u00a0메모 보기');
    expect(commandLabel(commandById('reader.showNotes'), 'linux', {})).toBe('필기 보기');
    expect(VIDEO_NAVS).toEqual(['transcript', 'memos', 'sessions']);
  });
  it('⇧⌘M is 현재 시간에 메모, in 편집 group 3 after 붙이기, for a time reader off the stage and not while a card is drawn (M9a spec 9.1)', () => {
    const c = commandById('video.addMemo');
    expect(c).toMatchObject({ label: '현재 시간에 메모', accelerator: 'Shift+CmdOrCtrl+M', menu: { menu: 'edit', group: 3, order: 1 }, contexts: ['video'] });
    expect(acceleratorLabel(c.accelerator!, 'darwin')).toBe('⇧⌘M');
    const open = { ...VIEWER, videoOpen: true };
    expect(isCommandAvailable('video.addMemo', open)).toBe(true);
    expect(isCommandAvailable('video.addMemo', { ...open, audioOpen: true })).toBe(true);
    expect(isCommandAvailable('video.addMemo', { ...open, videoStage: true })).toBe(false);
    expect(isCommandAvailable('video.addMemo', { ...open, frameDrawing: true })).toBe(false);
    expect(isCommandAvailable('video.addMemo', { ...open, blocked: true })).toBe(false);
    expect(isCommandAvailable('video.addMemo', VIEWER)).toBe(false);
    expect(isCommandAvailable('video.addMemo', { ...VIEWER, pdfOpen: true })).toBe(false);
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(COMMANDS.filter((x) => x.accelerator && acceleratorLabel(x.accelerator, platform) === acceleratorLabel('Shift+CmdOrCtrl+M', platform)).map((x) => x.id), platform).toEqual(['video.addMemo']);
    }
  });
  it('정지 화면으로 메모 is in 편집 group 3 right after 현재 시간에 메모, with no key, for a video off the stage and not while a card is drawn (M9a spec 10.1, N26)', () => {
    const c = commandById('video.frameMemo');
    expect(c).toMatchObject({ label: '정지\u00a0화면으로 메모', menu: { menu: 'edit', group: 3, order: 2 }, contexts: ['video'] });
    expect(c.accelerator).toBeUndefined();
    expect(c.key).toBeUndefined();
    const open = { ...VIEWER, videoOpen: true };
    expect(isCommandAvailable('video.frameMemo', open)).toBe(true);
    // An audio has no picture to keep (N26).
    expect(isCommandAvailable('video.frameMemo', { ...open, audioOpen: true })).toBe(false);
    expect(isCommandAvailable('video.frameMemo', { ...open, videoStage: true })).toBe(false);
    expect(isCommandAvailable('video.frameMemo', { ...open, frameDrawing: true })).toBe(false);
    expect(isCommandAvailable('video.frameMemo', { ...open, blocked: true })).toBe(false);
    expect(isCommandAvailable('video.frameMemo', VIEWER)).toBe(false);
    expect(isCommandAvailable('video.frameMemo', { ...VIEWER, pdfOpen: true })).toBe(false);
    expect(isCommandAvailable('video.frameMemo', { ...VIEWER, pdfOpen: true, pdfAnnotatable: true, frameDrawing: true })).toBe(false);
  });
  it('⌥⌘5 is one command\'s, and ⌥⌘4 another\'s; ⌥⌘1 is no command\'s', () => {
    for (const platform of ['darwin', 'linux', 'win32']) {
      const holders = (a: string) => COMMANDS.filter((c) => c.accelerator && acceleratorLabel(c.accelerator, platform) === acceleratorLabel(a, platform)).map((c) => c.id);
      expect(holders('Alt+CmdOrCtrl+5'), platform).toEqual(['reader.showSessions']);
      expect(holders('Alt+CmdOrCtrl+1'), platform).toEqual([]);
      expect(holders('Alt+CmdOrCtrl+4'), platform).toEqual(['reader.showNotes']);
    }
  });
  it('a session row has its own context menu: 이름 바꾸기 · 내보내기…, then 세션 삭제 — the one ⌘⌫ command, item.trash', () => {
    expect(CONTEXT_MENU_KINDS).toContain('session');
    expect(commandById('session.rename')).toMatchObject({
      label: '이름 바꾸기', paletteLabel: '세션 이름 바꾸기', contexts: ['viewer', 'session'], contextMenu: { kinds: ['session'], group: 1, order: 1 },
    });
    // M9b spec 13.11: 내보내기… after 이름 바꾸기 in the same group; the palette names it 세션 내보내기….
    expect(commandById('session.export')).toMatchObject({
      label: '내보내기…', paletteLabel: '세션 내보내기…', contexts: ['viewer', 'session'], contextMenu: { kinds: ['session'], group: 1, order: 2 },
    });
    expect(commandById('session.export').accelerator).toBeUndefined();
    expect(commandById('session.export').menu).toBeUndefined();
    const trash = commandById('item.trash');
    expect(trash.contexts).toContain('session');
    expect(trash.contextMenu).toMatchObject({ kinds: expect.arrayContaining(['item', 'trash', 'session']), group: 4 });
    expect(trash.accelerator).toBe('CmdOrCtrl+Backspace');
    const menu = COMMANDS.filter((c) => c.contextMenu?.kinds.includes('session')).sort((a, b) => a.contextMenu!.group - b.contextMenu!.group || a.contextMenu!.order - b.contextMenu!.order);
    expect(menu.map((c) => c.id)).toEqual(['session.rename', 'session.export', 'item.trash']);
    // A session is no palette target of its own: 세션 이름 바꾸기 and 세션 내보내기… are listed (they fall back on the tutor's session).
    expect(inPalette(commandById('session.rename'))).toBe(true);
    expect(inPalette(commandById('session.export'))).toBe(true);
  });
  it('⌘⌫ is named 세션 삭제 while a session row has the focus — before the trash view\'s 영구 삭제…', () => {
    const c = commandById('item.trash');
    expect(c.stateLabels).toEqual({ scope: { trash: '영구 삭제…' }, focus: { session: '세션 삭제' } });
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(commandLabel(c, platform, { sessionFocused: true, scope: 'trash' }), platform).toBe('세션 삭제');
      expect(commandLabel(c, platform, { sessionFocused: true, view: 'viewer' }), platform).toBe('세션 삭제');
      expect(commandLabel(c, platform, { scope: 'trash' }), platform).toBe('영구 삭제…');
      expect(commandLabel(c, platform, { sessionFocused: false, scope: 'all' }), platform).toBe('휴지통으로 이동');
    }
    // A focused session row names no other command.
    expect(commandLabel(commandById('view.toggleSidebar'), 'darwin', { sessionFocused: true, sidebar: 'shown' })).toBe('사이드바 가리기');
    expect(paletteLabel(commandById('item.trash'), 'darwin', { sessionFocused: true })).toBe('세션 삭제');
  });
  it('item.trash takes the focused session in any view, and only then in the reader', () => {
    expect(isCommandAvailable('item.trash', { ...PDF, sessionFocused: true }, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable('item.trash', PDF, [SESSION_TARGET])).toBe(false);
    expect(isCommandAvailable('item.trash', PDF)).toBe(false);
    expect(isCommandAvailable('item.trash', { ...PDF, sessionFocused: true })).toBe(false); // no session to delete
    expect(isCommandAvailable('item.trash', { ...PDF, sessionFocused: true, blocked: true }, [SESSION_TARGET])).toBe(false);
    // In the library a focused session row is the target, not the table's selection.
    const lib: CommandContextState = { ...selecting(1, 1), sessionFocused: true };
    expect(isCommandAvailable('item.trash', lib, [managedOk])).toBe(false);
    expect(isCommandAvailable('item.trash', lib, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable('item.trash', selecting(1, 1), [managedOk])).toBe(true); // unfocused: the selection as before
    const trashView: CommandContextState = { ...lib, scope: 'trash' };
    expect(isCommandAvailable('item.trash', trashView, [TRASH_TARGET])).toBe(false);
    expect(isCommandAvailable('item.trash', trashView, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable('item.trash', { ...trashView, sessionFocused: undefined }, [TRASH_TARGET])).toBe(true);
  });
  it('the menu bar turns ⌘⌫ on for a focused session row, in the reader and in the library', () => {
    expect(availableMenuCommands({ ...PDF, sessionFocused: true })).toContain('item.trash');
    expect(availableMenuCommands(PDF)).not.toContain('item.trash');
    expect(availableMenuCommands({ ...LIB, libraryCount: 3, sessionFocused: true })).toContain('item.trash'); // nothing selected in the table
    expect(availableMenuCommands({ ...LIB, libraryCount: 3 })).not.toContain('item.trash');
    expect(availableMenuCommands({ ...PDF, sessionFocused: true, blocked: true })).not.toContain('item.trash');
  });
  it.each(['session.rename', 'session.export'] as const)('%s: a session row\'s (its menu or the focused row), or from the palette the tutor\'s session that has a question', (id) => {
    expect(isCommandAvailable(id, { ...PDF, sessionFocused: true }, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable(id, { ...LIB, libraryCount: 3, sessionFocused: true }, [SESSION_TARGET])).toBe(true); // the library's section
    expect(isCommandAvailable(id, { ...PDF, inspectorMode: 'tutor', tutorHasMessages: true })).toBe(true); // the palette
    expect(isCommandAvailable(id, { ...PDF, inspectorMode: 'tutor' })).toBe(false); // a new empty session
    expect(isCommandAvailable(id, { ...LIB, libraryCount: 3 })).toBe(false);
    expect(isCommandAvailable(id, { ...PDF, tutorHasMessages: true, blocked: true })).toBe(false);
  });
  it('the reported focus is part of the context and renames the menu bar\'s ⌘⌫ line', () => {
    expect(sameCommandContext(PDF, { ...PDF, sessionFocused: true })).toBe(false);
  });
});

describe('the video stage commands (M8a spec 6.6, P-16)', () => {
  const OPEN: CommandContextState = { ...VIEWER, videoOpen: true };
  const STAGE: CommandContextState = { ...OPEN, videoStage: true };

  it('F toggles the stage and esc leaves it, esc yielding to an open menu', () => {
    expect(commandById('video.toggleFullScreen')).toMatchObject({ label: '전체 화면', key: { code: 'KeyF', noRepeat: true }, contexts: ['video'] });
    expect(commandById('video.exitFullScreen')).toMatchObject({ label: '전체 화면 끝내기', key: { code: 'Escape', yields: true }, contexts: ['video'], palette: false });
    for (const id of ['video.toggleFullScreen', 'video.exitFullScreen'] as const) {
      expect(commandById(id).menu, id).toBeUndefined();
      expect(commandById(id).accelerator, id).toBeUndefined();
    }
    expect(inPalette(commandById('video.toggleFullScreen'))).toBe(true);
    expect(inPalette(commandById('video.exitFullScreen'))).toBe(false);
  });
  it('the toggle is on with a playable video (also in the stage), the exit only in the stage', () => {
    expect(isCommandAvailable('video.toggleFullScreen', OPEN)).toBe(true);
    expect(isCommandAvailable('video.toggleFullScreen', STAGE)).toBe(true);
    expect(isCommandAvailable('video.toggleFullScreen', VIEWER)).toBe(false);
    expect(isCommandAvailable('video.toggleFullScreen', { ...OPEN, blocked: true })).toBe(false);
    expect(isCommandAvailable('video.exitFullScreen', STAGE)).toBe(true);
    expect(isCommandAvailable('video.exitFullScreen', OPEN)).toBe(false);
    expect(isCommandAvailable('video.exitFullScreen', { ...VIEWER, videoStage: true })).toBe(true); // a video that went unplayable still lets the stage go
    expect(isCommandAvailable('video.exitFullScreen', { ...LIB, videoStage: true })).toBe(false);
  });
  it('the toggle is named by what it does now', () => {
    const c = commandById('video.toggleFullScreen');
    expect(commandLabel(c, 'linux', { videoStage: true })).toBe('전체 화면 끝내기');
    expect(commandLabel(c, 'linux', { videoStage: false })).toBe('전체 화면으로 보기');
    expect(commandLabel(c, 'linux')).toBe('전체 화면');
  });
  it('carries the stage like the other flat fields', () => {
    expect(sameCommandContext(STAGE, { ...OPEN, videoStage: true })).toBe(true);
    expect(sameCommandContext(STAGE, OPEN)).toBe(false);
  });
});

describe('video commands (M8a spec 6.3, 10)', () => {
  const IDS = ['video.playPause', 'video.back10', 'video.forward10', 'video.back5', 'video.forward5', 'video.frameBack', 'video.frameForward', 'video.slower', 'video.faster', 'video.toggleMute'] as const;
  const OPEN: CommandContextState = { ...VIEWER, videoOpen: true };
  const PLAYING: CommandContextState = { ...OPEN, videoPlaying: true };

  it('names the keys as the table says: one key each, two for play/pause, the focused control first on Space and the arrows', () => {
    expect(commandById('video.playPause')).toMatchObject({ label: '재생/일시정지', key: { code: 'KeyK', noRepeat: true }, alsoKey: { code: 'Space', yields: true, noRepeat: true }, contexts: ['video'] });
    expect(commandById('video.back10')).toMatchObject({ label: '10초 뒤로', key: { code: 'KeyJ' } });
    expect(commandById('video.forward10')).toMatchObject({ label: '10초 앞으로', key: { code: 'KeyL' } });
    expect(commandById('video.back5')).toMatchObject({ label: '5초 뒤로', key: { code: 'ArrowLeft', yields: true } });
    expect(commandById('video.forward5')).toMatchObject({ label: '5초 앞으로', key: { code: 'ArrowRight', yields: true } });
    expect(commandById('video.frameBack')).toMatchObject({ label: '한 프레임 뒤로', key: { code: 'Comma' } });
    expect(commandById('video.frameForward')).toMatchObject({ label: '한 프레임 앞으로', key: { code: 'Period' } });
    expect(commandById('video.slower')).toMatchObject({ label: '재생 속도 느리게', key: { code: 'Comma', shift: true } });
    expect(commandById('video.faster')).toMatchObject({ label: '재생 속도 빠르게', key: { code: 'Period', shift: true } });
    expect(commandById('video.toggleMute')).toMatchObject({ label: '음소거', key: { code: 'KeyM', noRepeat: true } });
    // A held key repeats a seek or a frame step, never a toggle.
    for (const id of ['video.back10', 'video.forward10', 'video.back5', 'video.forward5', 'video.frameBack', 'video.frameForward']) expect(commandById(id as CommandId).key?.noRepeat, id).toBeUndefined();
    for (const id of IDS) {
      const c = commandById(id);
      expect(c.contexts, id).toEqual(['video']);
      expect(c.menu, id).toBeUndefined(); // a bare letter is never a menu accelerator (J9)
      expect(c.accelerator, id).toBeUndefined();
      expect(inPalette(c), id).toBe(true);
      expect(c.keywords?.some((k) => /[가-힣]/.test(k)), `${id}: a Korean keyword`).toBe(true);
    }
  });
  it('a video command is available only with a playable video shown, in the reader and not in the library', () => {
    for (const id of IDS) {
      if (id === 'video.frameBack' || id === 'video.frameForward') continue;
      expect(isCommandAvailable(id, OPEN), id).toBe(true);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, videoOpen: false }), id).toBe(false);
      expect(isCommandAvailable(id, { ...OPEN, blocked: true }), id).toBe(false);
      expect(isCommandAvailable(id, { ...LIB, videoOpen: true }), id).toBe(false); // the library view has no video, whatever a stale flag says
    }
  });
  it('a frame step needs the video paused', () => {
    for (const id of ['video.frameBack', 'video.frameForward'] as const) {
      expect(isCommandAvailable(id, OPEN), id).toBe(true);
      expect(isCommandAvailable(id, PLAYING), id).toBe(false);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
    }
    expect(isCommandAvailable('video.slower', PLAYING)).toBe(true);
  });
  it('an audio reader has no frame step and no full screen, and keeps the rest (K14)', () => {
    const AUDIO: CommandContextState = { ...OPEN, audioOpen: true, videoCaptions: true };
    const FOUR = ['video.frameBack', 'video.frameForward', 'video.toggleFullScreen', 'video.exitFullScreen'] as const;
    // Positive control: a video reader still has the four.
    for (const id of ['video.frameBack', 'video.frameForward', 'video.toggleFullScreen'] as const) expect(isCommandAvailable(id, { ...OPEN, videoCaptions: true }), id).toBe(true);
    expect(isCommandAvailable('video.exitFullScreen', { ...OPEN, videoStage: true })).toBe(true);
    for (const id of FOUR) expect(isCommandAvailable(id, { ...AUDIO, videoStage: true }), id).toBe(false);
    for (const id of ['video.playPause', 'video.toggleCaptions', 'video.back10', 'video.toggleMute'] as const) expect(isCommandAvailable(id, AUDIO), id).toBe(true);
  });
  it('names a toggle by what it does now', () => {
    const play = commandById('video.playPause');
    const mute = commandById('video.toggleMute');
    expect(commandLabel(play, 'darwin', { videoPlaying: true })).toBe('일시정지');
    expect(commandLabel(play, 'darwin', { videoPlaying: false })).toBe('재생');
    expect(commandLabel(play, 'darwin')).toBe('재생/일시정지');
    expect(commandLabel(mute, 'linux', { videoMuted: true })).toBe('음소거 해제');
    expect(commandLabel(mute, 'linux', { videoMuted: false })).toBe('음소거');
    expect(commandLabel(mute, 'linux')).toBe('음소거');
  });
  it('carries the video fields like the other flat fields', () => {
    expect(sameCommandContext(OPEN, { ...VIEWER, videoOpen: true })).toBe(true);
    expect(sameCommandContext(OPEN, VIEWER)).toBe(false);
    expect(sameCommandContext(OPEN, PLAYING)).toBe(false);
  });
  it('the keycaps spell the space bar, the arrows and the punctuation', () => {
    expect(keySpecKeys({ code: 'Space' }, 'darwin')).toEqual(['스페이스']);
    expect(keySpecKeys({ code: 'ArrowLeft' }, 'linux')).toEqual(['←']);
    expect(keySpecKeys({ code: 'Comma', shift: true }, 'darwin')).toEqual(['⇧', ',']);
    expect(keySpecKeys({ code: 'Period' }, 'linux')).toEqual(['.']);
    expect(keySpecKeys({ code: 'KeyK' }, 'linux')).toEqual(['K']);
  });
});

describe('the subtitle commands (M8a spec 6.5, 10)', () => {
  const OPEN: CommandContextState = { ...VIEWER, videoOpen: true };
  const WITH_TRACK: CommandContextState = { ...OPEN, videoCaptions: true };

  it('C turns the shown track on or off and has no menu item; the picker has no key', () => {
    expect(commandById('video.toggleCaptions')).toMatchObject({ label: '자막 켜기/끄기', key: { code: 'KeyC', noRepeat: true }, contexts: ['video'] });
    expect(commandById('video.addSubtitles')).toMatchObject({ label: '자막\u00a0파일 추가…', contexts: ['video'] });
    expect(commandById('video.addSubtitles').key).toBeUndefined();
    for (const id of ['video.toggleCaptions', 'video.addSubtitles'] as const) {
      expect(commandById(id).menu, id).toBeUndefined();
      expect(commandById(id).accelerator, id).toBeUndefined();
      expect(inPalette(commandById(id)), id).toBe(true);
    }
  });
  it('C needs a track, the picker needs only a video', () => {
    expect(isCommandAvailable('video.toggleCaptions', WITH_TRACK)).toBe(true);
    expect(isCommandAvailable('video.toggleCaptions', OPEN)).toBe(false);
    expect(isCommandAvailable('video.toggleCaptions', { ...WITH_TRACK, blocked: true })).toBe(false);
    expect(isCommandAvailable('video.toggleCaptions', { ...VIEWER, videoCaptions: true })).toBe(false);
    expect(isCommandAvailable('video.addSubtitles', OPEN)).toBe(true);
    expect(isCommandAvailable('video.addSubtitles', WITH_TRACK)).toBe(true);
    expect(isCommandAvailable('video.addSubtitles', VIEWER)).toBe(false);
    expect(isCommandAvailable('video.addSubtitles', { ...OPEN, blocked: true })).toBe(false);
  });
  it('⌘F finds in a video once it has a track (its transcript search), and not before; the PDF-only finds stay off', () => {
    expect(isCommandAvailable('library.find', WITH_TRACK)).toBe(true);
    expect(isCommandAvailable('library.find', OPEN)).toBe(false);
    expect(isCommandAvailable('library.find', { ...WITH_TRACK, blocked: true })).toBe(false);
    expect(isCommandAvailable('library.find', { ...VIEWER, videoCaptions: true })).toBe(false);
    for (const id of ['reader.findNext', 'reader.findPrevious', 'reader.findSelection'] as const) expect(isCommandAvailable(id, WITH_TRACK), id).toBe(false);
  });
  it('⌘F is off on the stage, which hides the sidebar and its transcript search, and back once the stage ends', () => {
    expect(isCommandAvailable('library.find', { ...WITH_TRACK, videoStage: false })).toBe(true);
    expect(isCommandAvailable('library.find', { ...WITH_TRACK, videoStage: true })).toBe(false);
  });
  it('the toggle is named by what it does now', () => {
    const c = commandById('video.toggleCaptions');
    expect(commandLabel(c, 'linux', { videoCaptionsOn: true })).toBe('자막 끄기');
    expect(commandLabel(c, 'linux', { videoCaptionsOn: false })).toBe('자막 켜기');
    expect(commandLabel(c, 'linux')).toBe('자막 켜기/끄기');
  });
  it('carries the two flags like the other flat fields', () => {
    expect(sameCommandContext({ ...WITH_TRACK, videoCaptionsOn: true }, { ...WITH_TRACK, videoCaptionsOn: true })).toBe(true);
    expect(sameCommandContext({ ...WITH_TRACK, videoCaptionsOn: true }, { ...WITH_TRACK, videoCaptionsOn: false })).toBe(false);
    expect(sameCommandContext(WITH_TRACK, OPEN)).toBe(false);
  });
});

describe('the tutor beside a time reader (M8b spec 6.1, 12)', () => {
  const VIDEO: CommandContextState = { ...VIEWER, videoOpen: true };
  const AUDIO: CommandContextState = { ...VIDEO, audioOpen: true };
  const TUTOR_IDS = ['view.toggleInspector', 'view.inspectorInfo', 'view.inspectorTutor', 'reader.showOutline', 'reader.showSessions'] as const;

  it('the panel, its two modes and the sessions list are on for a video and an audio, as for a PDF, and off for a picture and an unopened reader', () => {
    for (const id of TUTOR_IDS) {
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true }), `${id} pdf`).toBe(true);
      expect(isCommandAvailable(id, VIDEO), `${id} video`).toBe(true);
      expect(isCommandAvailable(id, AUDIO), `${id} audio`).toBe(true);
      expect(isCommandAvailable(id, { ...VIDEO, blocked: true }), `${id} blocked`).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, imageOpen: true }), `${id} image`).toBe(false);
      expect(isCommandAvailable(id, VIEWER), `${id} nothing open`).toBe(false);
      expect(isCommandAvailable(id, { ...LIB, videoOpen: true }), `${id} library`).toBe(false);
    }
  });
  it('the agent chooser needs the consent too; the item pencil needs one target', () => {
    expect(isCommandAvailable('tutor.chooseAgent', { ...VIDEO, tutorConsented: true })).toBe(true);
    expect(isCommandAvailable('tutor.chooseAgent', VIDEO)).toBe(false);
    expect(isCommandAvailable('tutor.chooseAgent', { ...VIEWER, imageOpen: true, tutorConsented: true })).toBe(false);
    expect(isCommandAvailable('item.editInfo', VIDEO, [{ kind: 'item', storageMode: 'managed', availability: 'available' }])).toBe(true);
    expect(isCommandAvailable('item.editInfo', { ...VIEWER, imageOpen: true }, [{ kind: 'item', storageMode: 'managed', availability: 'available' }])).toBe(false);
  });
  it('자료 더하기… (palette only: no key, no menu) needs a PDF or time reader, the tutor shown and consented to, no answer coming and no stage', () => {
    const ready: CommandContextState = { ...VIEWER, pdfOpen: true, tutorConsented: true, inspectorMode: 'tutor' };
    const spec = commandById('tutor.addMaterial');
    expect(spec).toMatchObject({ label: '자료\u00a0더하기…', contexts: ['viewer'] });
    expect(spec.accelerator).toBeUndefined();
    expect(spec.menu).toBeUndefined();
    expect(isCommandAvailable('tutor.addMaterial', ready)).toBe(true);
    expect(isCommandAvailable('tutor.addMaterial', { ...VIDEO, tutorConsented: true, inspectorMode: 'tutor' })).toBe(true);
    expect(isCommandAvailable('tutor.addMaterial', { ...ready, inspectorMode: 'info' })).toBe(false);
    expect(isCommandAvailable('tutor.addMaterial', { ...ready, tutorStreaming: true })).toBe(false);
    expect(isCommandAvailable('tutor.addMaterial', { ...ready, tutorConsented: false })).toBe(false);
    expect(isCommandAvailable('tutor.addMaterial', { ...VIEWER, imageOpen: true, tutorConsented: true, inspectorMode: 'tutor' })).toBe(false);
    expect(isCommandAvailable('tutor.addMaterial', { ...VIDEO, tutorConsented: true, inspectorMode: 'tutor', videoStage: true })).toBe(false);
    expect(availableMenuCommands(ready)).not.toContain('tutor.addMaterial');
  });
  it('영역 붙이기 (⌥⌘A, 편집 묶음 2 after 붙이기) is on with a PDF, the consent and no answer coming, and is checked while the region mode is on', () => {
    const ready: CommandContextState = { ...VIEWER, pdfOpen: true, tutorConsented: true };
    const spec = commandById('tutor.attachRegion');
    expect(spec).toMatchObject({ label: '영역\u00a0붙이기', accelerator: 'Alt+CmdOrCtrl+A', menu: { menu: 'edit', group: 2, order: 2 }, contexts: ['viewer'] });
    expect(isCommandAvailable('tutor.attachRegion', ready)).toBe(true);
    expect(isCommandAvailable('tutor.attachRegion', { ...ready, tutorStreaming: true })).toBe(false);
    expect(isCommandAvailable('tutor.attachRegion', { ...ready, tutorConsented: false })).toBe(false);
    expect(isCommandAvailable('tutor.attachRegion', { ...ready, pdfOpen: false })).toBe(false);
    expect(isCommandAvailable('tutor.attachRegion', { ...VIDEO, tutorConsented: true, attachTarget: 'frame' })).toBe(false);
    expect(spec.checked?.(ready)).toBe(false);
    expect(spec.checked?.({ ...ready, regionMode: true })).toBe(true);
    // One command owns the key, and the neighbour keeps ⇧⌘A.
    expect(COMMANDS.filter((c) => c.accelerator === 'Alt+CmdOrCtrl+A').map((c) => c.id)).toEqual(['tutor.attachRegion']);
    expect(availableMenuCommands(ready).filter((id) => commandById(id).menu?.menu === 'edit').slice(-1)).toEqual(['tutor.attachRegion']);
  });
  it('붙이기 (⇧⌘A, 편집 묶음 2) is named by what the context attaches and is on only with a target, the consent, no answer coming and no stage', () => {
    const ready: CommandContextState = { ...VIDEO, tutorConsented: true, attachTarget: 'frame' };
    expect(commandById('tutor.attach')).toMatchObject({ label: '붙이기', accelerator: 'Shift+CmdOrCtrl+A', menu: { menu: 'edit', group: 2, order: 1 }, contexts: ['viewer'] });
    expect(() => commandById('tutor.attachFrame' as never)).toThrow();
    const spec = commandById('tutor.attach');
    expect(commandLabel(spec, 'darwin', { attachTarget: 'cues' })).toBe('문장\u00a0붙이기');
    expect(commandLabel(spec, 'darwin', { attachTarget: 'frame' })).toBe('지금\u00a0화면 붙이기');
    expect(commandLabel(spec, 'darwin', { attachTarget: 'cueNow' })).toBe('지금\u00a0문장\u00a0붙이기');
    expect(commandLabel(spec, 'darwin', {})).toBe('붙이기');
    expect(isCommandAvailable('tutor.attach', ready)).toBe(true);
    expect(isCommandAvailable('tutor.attach', { ...ready, attachTarget: 'cues' })).toBe(true);
    expect(isCommandAvailable('tutor.attach', { ...ready, audioOpen: true, attachTarget: 'cueNow' })).toBe(true);
    const { attachTarget: _t, ...noTarget } = ready;
    expect(isCommandAvailable('tutor.attach', noTarget)).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...ready, videoStage: true })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...ready, tutorStreaming: true })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...ready, tutorConsented: false })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...VIDEO, attachTarget: 'frame' })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...VIEWER, pdfOpen: true, tutorConsented: true })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...ready, blocked: true })).toBe(false);
    expect(isCommandAvailable('tutor.attach', { ...LIB, videoOpen: true, tutorConsented: true, attachTarget: 'frame' })).toBe(false);
    expect(COMMANDS.filter((c) => c.accelerator === 'Shift+CmdOrCtrl+A').map((c) => c.id)).toEqual(['tutor.attach']);
    // After ⌘F's group in the edit menu, never in the same group; 현재 시간에 메모 is the group after it (M9a).
    expect(availableMenuCommands(ready).filter((id) => commandById(id).menu?.menu === 'edit').slice(-3)).toEqual(['tutor.attach', 'video.addMemo', 'video.frameMemo']);
  });
  it('the thumbnails stay the PDF’s alone', () => {
    expect(isCommandAvailable('reader.showThumbnails', VIDEO)).toBe(false);
    expect(isCommandAvailable('reader.showThumbnails', { ...VIEWER, pdfOpen: true })).toBe(true);
  });
  it('⌥⌘3 is named 대본 보기 where a time reader is open and 목차 보기 elsewhere', () => {
    const outline = commandById('reader.showOutline');
    expect(outline.stateLabels).toEqual({ reader: { time: '대본 보기' } });
    for (const platform of ['darwin', 'linux']) {
      expect(commandLabel(outline, platform, { view: 'viewer', videoOpen: true }), platform).toBe('대본 보기');
      expect(commandLabel(outline, platform, { view: 'viewer' }), platform).toBe('목차 보기');
      expect(commandLabel(outline, platform, { view: 'viewer', imageOpen: true }), platform).toBe('목차 보기');
      expect(paletteLabel(outline, platform, { view: 'viewer', videoOpen: true }), platform).toBe('대본 보기');
    }
  });
  it('⌃⌘1 / ⌃⌘2 are off on the video stage, which hides the panel, and back once it ends; the toggle and the lists keep their rules', () => {
    for (const id of ['view.inspectorInfo', 'view.inspectorTutor'] as const) {
      expect(isCommandAvailable(id, { ...VIDEO, videoStage: false }), `${id} off the stage`).toBe(true);
      expect(isCommandAvailable(id, { ...VIDEO, videoStage: true }), `${id} on the stage`).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true }), `${id} pdf`).toBe(true);
    }
  });
  it('every panel and sidebar command is off on the video stage, which hides both, and on again after it (⌃⌘S, ⌥⌘I, ⌃⌘1, ⌃⌘2, ⌥⌘3, ⌥⌘5)', () => {
    const PANE_IDS = ['view.toggleSidebar', 'view.toggleInspector', 'view.inspectorInfo', 'view.inspectorTutor', 'reader.showOutline', 'reader.showSessions'] as const;
    for (const id of PANE_IDS) {
      expect(isCommandAvailable(id, { ...VIDEO, videoStage: false }), `${id} off the stage`).toBe(true);
      expect(isCommandAvailable(id, { ...VIDEO, videoStage: true }), `${id} on the stage`).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true }), `${id} pdf`).toBe(true);
    }
    // The library has no stage: its sidebar toggle never reads it.
    expect(isCommandAvailable('view.toggleSidebar', LIB)).toBe(true);
  });
  it('the palette\'s keyless panel and sidebar commands are off on the stage too (에이전트 고르기…, 새 세션, 세션 이름 바꾸기): each would show or choose in what the stage hides', () => {
    const TALKED: CommandContextState = { ...VIDEO, tutorConsented: true, tutorHasMessages: true, inspectorMode: 'tutor' };
    for (const id of ['tutor.chooseAgent', 'tutor.newSession', 'session.rename', 'session.export'] as const) {
      expect(isCommandAvailable(id, { ...TALKED, videoStage: false }), `${id} off the stage`).toBe(true);
      expect(isCommandAvailable(id, { ...TALKED, videoStage: true }), `${id} on the stage`).toBe(false);
      expect(isCommandAvailable(id, { ...VIEWER, pdfOpen: true, tutorConsented: true, tutorHasMessages: true, inspectorMode: 'tutor' }), `${id} pdf`).toBe(true);
    }
    // A session row's rename: on the stage no row is drawn to name; the library's section has no stage and keeps it.
    expect(isCommandAvailable('session.rename', { ...VIDEO, videoStage: true, sessionFocused: true }, [SESSION_TARGET])).toBe(false);
    expect(isCommandAvailable('session.rename', { ...VIDEO, sessionFocused: true }, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable('session.rename', { ...LIB, libraryCount: 3, sessionFocused: true, videoStage: true }, [SESSION_TARGET])).toBe(true);
    expect(isCommandAvailable('session.export', { ...VIDEO, videoStage: true, sessionFocused: true }, [SESSION_TARGET])).toBe(false);
    expect(isCommandAvailable('session.export', { ...VIDEO, sessionFocused: true }, [SESSION_TARGET])).toBe(true);
  });
});

describe('⌘Z and ⇧⌘Z (M9a, P-7)', () => {
  it('are main-owned registry commands in 편집 group 0, named as the menu names them, and not in the palette', () => {
    expect(commandById('edit.undo')).toMatchObject({ label: '실행 취소', accelerator: 'CmdOrCtrl+Z', menu: { menu: 'edit', group: 0, order: 1 }, contexts: ['app'], palette: false });
    expect(commandById('edit.redo')).toMatchObject({ label: '실행 복귀', accelerator: 'Shift+CmdOrCtrl+Z', menu: { menu: 'edit', group: 0, order: 2 }, contexts: ['app'], palette: false });
    expect(MAIN_OWNED_COMMANDS.has('edit.undo') && MAIN_OWNED_COMMANDS.has('edit.redo')).toBe(true);
  });
  it('are on in both views and while blocked', () => {
    for (const id of ['edit.undo', 'edit.redo'] as const) {
      for (const ctx of [LIB, VIEWER, { ...LIB, blocked: true }, { ...VIEWER, blocked: true }]) expect(isCommandAvailable(id, ctx), id).toBe(true);
    }
  });
  it("an 'annotate' command is judged in the reader only (its rule says more)", () => {
    const probe: CommandSpec = { id: 'app.shortcuts', label: 'x', contexts: ['annotate'] };
    expect(commandAvailable(probe, LIB)).toBe(false);
    expect(commandAvailable(probe, VIEWER)).toBe(true);
    expect(commandAvailable(probe, { ...VIEWER, blocked: true })).toBe(false);
  });
  it('the four annotation context fields are reported strictly and take part in sameCommandContext', () => {
    const ctx = { ...VIEWER, pdfOpen: true, pdfAnnotatable: true, annotationTool: 'pen' as const, annotationSelected: true, frameDrawing: true };
    expect(commandContextInput.parse(ctx)).toEqual(ctx);
    expect(commandContextInput.safeParse({ ...VIEWER, annotationTool: 'laser' }).success).toBe(false);
    expect(commandContextInput.safeParse({ ...VIEWER, editableFocus: true }).success).toBe(false);
    expect(sameCommandContext(ctx, { ...ctx, annotationTool: 'eraser' })).toBe(false);
    expect(sameCommandContext(ctx, { ...ctx })).toBe(true);
  });
});

describe('the annotation tool commands (M9a Task 11)', () => {
  const PDF = { ...VIEWER, pdfOpen: true, pdfAnnotatable: true };
  const FRAME = { ...VIEWER, frameDrawing: true };
  it('are six palette commands of the annotate context, keyed H U N P E and esc (esc yields to a menu)', () => {
    const keys = { 'annotate.highlight': 'KeyH', 'annotate.underline': 'KeyU', 'annotate.note': 'KeyN', 'annotate.pen': 'KeyP', 'annotate.eraser': 'KeyE' } as const;
    for (const [id, code] of Object.entries(keys)) expect(commandById(id as CommandId), id).toMatchObject({ contexts: ['annotate'], key: { code, noRepeat: true } });
    expect(commandById('annotate.select')).toMatchObject({ label: '선택 도구', key: { code: 'Escape', yields: true, noRepeat: true }, contexts: ['annotate'] });
    expect(COMMANDS.filter((c) => c.id.startsWith('annotate.') && !c.id.endsWith('Selection')).map((c) => [c.id, c.label, c.palette !== false, c.accelerator, c.menu])).toEqual([
      ['annotate.highlight', '하이라이트', true, undefined, undefined], ['annotate.underline', '밑줄', true, undefined, undefined], ['annotate.note', '노트', true, undefined, undefined],
      ['annotate.pen', '펜', true, undefined, undefined], ['annotate.eraser', '지우개', true, undefined, undefined], ['annotate.select', '선택 도구', true, undefined, undefined],
    ]);
  });
  it('highlight, underline and note need a PDF that takes marks; pen and eraser also a still frame being drawn on', () => {
    for (const id of ['annotate.highlight', 'annotate.underline', 'annotate.note'] as const) {
      expect(isCommandAvailable(id, PDF), id).toBe(true);
      expect(isCommandAvailable(id, { ...PDF, pdfAnnotatable: false }), id).toBe(false);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
      expect(isCommandAvailable(id, FRAME), id).toBe(false);
      expect(isCommandAvailable(id, { ...LIB, pdfAnnotatable: true }), id).toBe(false);
      expect(isCommandAvailable(id, { ...PDF, blocked: true }), id).toBe(false);
    }
    for (const id of ['annotate.pen', 'annotate.eraser'] as const) {
      expect(isCommandAvailable(id, PDF), id).toBe(true);
      expect(isCommandAvailable(id, FRAME), id).toBe(true);
      expect(isCommandAvailable(id, VIEWER), id).toBe(false);
    }
  });
  it('esc is a command while a tool is on, a mark is selected or a card is drawn on, and otherwise left to the reader', () => {
    expect(isCommandAvailable('annotate.select', PDF)).toBe(false); // the select tool, nothing selected: the stage's own esc
    expect(isCommandAvailable('annotate.select', { ...PDF, annotationTool: 'pen' })).toBe(true);
    expect(isCommandAvailable('annotate.select', { ...PDF, annotationSelected: true })).toBe(true);
    expect(isCommandAvailable('annotate.select', FRAME)).toBe(true);
    expect(isCommandAvailable('annotate.select', { ...PDF, pdfAnnotatable: false, annotationTool: 'pen' })).toBe(false);
    expect(isCommandAvailable('annotate.select', { ...LIB, frameDrawing: true })).toBe(false);
  });
  it('region mode keeps its own esc: it leaves first, then the tool (X22)', () => {
    expect(isCommandAvailable('annotate.select', { ...PDF, annotationTool: 'pen', regionMode: true })).toBe(false);
    expect(isCommandAvailable('annotate.select', { ...PDF, annotationSelected: true, regionMode: true })).toBe(false);
    expect(isCommandAvailable('annotate.select', { ...PDF, annotationTool: 'pen' })).toBe(true);
  });
  it('esc is two commands: the stage of a video and the tools share it, and a video reader has no tool to leave', () => {
    expect(COMMANDS.filter((c) => c.key?.code === 'Escape').map((c) => c.id)).toEqual(['video.exitFullScreen', 'annotate.select']);
    expect(isCommandAvailable('annotate.select', { ...VIEWER, videoOpen: true, videoStage: true })).toBe(false);
    expect(isCommandAvailable('video.exitFullScreen', { ...PDF, annotationTool: 'pen' })).toBe(false);
  });
});

describe('the selection menu and the annotation menu (M9a spec 5.5, 15)', () => {
  const PDFX: CommandContextState = { ...VIEWER, pdfOpen: true, pdfAnnotatable: true };
  it('the kinds, the rows and their places', () => {
    expect(CONTEXT_MENU_KINDS).toEqual(expect.arrayContaining(['pdfSelection', 'annotation']));
    expect(commandById('annotate.highlightSelection')).toMatchObject({ label: '하이라이트', submenu: 'annotationColors', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['pdfSelection'], group: 1, order: 1 } });
    expect(commandById('annotate.underlineSelection')).toMatchObject({ label: '밑줄', contextMenu: { kinds: ['pdfSelection'], group: 1, order: 2 } });
    expect(commandById('annotation.setColor')).toMatchObject({ label: '색', submenu: 'annotationColors', contextMenu: { kinds: ['annotation'], group: 1, order: 1 } });
    expect(commandById('annotation.delete')).toMatchObject({ label: '필기 삭제', key: { code: 'Backspace', yields: true }, alsoKey: { code: 'Delete', yields: true }, contextMenu: { kinds: ['annotation'], group: 2, order: 1 } });
    expect(submenuProblems(COMMANDS, SUBMENUS)).toEqual([]);
  });
  it('the selection rows need a selected text of an annotatable PDF, the annotation rows a selected mark; ⌫ has no other key with it', () => {
    for (const id of ['annotate.highlightSelection', 'annotate.underlineSelection'] as const) {
      expect(isCommandAvailable(id, { ...PDFX, pdfSelection: true }), id).toBe(true);
      expect(isCommandAvailable(id, PDFX), id).toBe(false);
    }
    for (const id of ['annotation.setColor', 'annotation.delete'] as const) {
      expect(isCommandAvailable(id, { ...PDFX, annotationSelected: true }), id).toBe(true);
      expect(isCommandAvailable(id, PDFX), id).toBe(false);
    }
    expect(COMMANDS.filter((c) => c.key?.code === 'Backspace' || c.alsoKey?.code === 'Delete').map((c) => c.id)).toEqual(['annotation.delete']);
  });
});

describe('the pop-over commands (M9a Task 13)', () => {
  const PDFX: CommandContextState = { ...VIEWER, pdfOpen: true, pdfAnnotatable: true };
  it('노트 추가 closes the selection menu\'s first group, 노트 편집 stands second in the annotation menu', () => {
    expect(commandById('annotate.noteSelection')).toMatchObject({ label: '노트 추가', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['pdfSelection'], group: 1, order: 3 } });
    expect(commandById('annotation.edit')).toMatchObject({ label: '노트 편집', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['annotation'], group: 1, order: 2 } });
    expect(commandById('annotate.noteSelection').key).toBeUndefined();
    expect(commandById('annotation.edit').key).toBeUndefined();
  });
  it('노트 추가 needs selected text, 노트 편집 a selected mark, both in an annotatable PDF', () => {
    expect(isCommandAvailable('annotate.noteSelection', { ...PDFX, pdfSelection: true })).toBe(true);
    expect(isCommandAvailable('annotate.noteSelection', PDFX)).toBe(false);
    expect(isCommandAvailable('annotation.edit', { ...PDFX, annotationSelected: true })).toBe(true);
    expect(isCommandAvailable('annotation.edit', PDFX)).toBe(false);
  });
});
