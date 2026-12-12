import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMANDS, NO_LIBRARY_VIEW, SESSION_TARGET, type CommandId, type CommandTargetInfo } from '@learn/domain';
import { createAnnotateTab } from '../annotations/annotateTab';
import { COMMAND_HANDLERS, contextOf, isCommandEnabled, menuTarget, reportedContext, runCommand, runPicked, yieldsToText, type CommandEnv, type CommandTarget } from './registry';

const ID = '7d3f3c3e-8a51-4f7e-9d7c-2b1f0f6f8f10';
const OTHER = '0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0';
/** An empty library with nothing selected, as every report starts: the counts and the default library view. */
const COUNTS = { libraryCount: 0, selectionCount: 0, selectionAvailable: 0, selectionRelinkable: 0, ...NO_LIBRARY_VIEW } as const;
const missingLinked: CommandTargetInfo = { kind: 'item', storageMode: 'linked', availability: 'missing' };
/** The items of a target, all with a file there. */
const available = (target: CommandTarget): CommandTargetInfo[] => (target.itemIds ?? []).map(() => ({ kind: 'item', storageMode: 'managed', availability: 'available' }));
const env = (over: Partial<CommandEnv> = {}): CommandEnv => ({
  view: 'library',
  blocked: false,
  textSize: 13,
  ...COUNTS,
  selection: () => [],
  targetsOf: (target) => (target.itemIds ?? []).map(() => missingLinked),
  importFiles: vi.fn(),
  video: vi.fn(),
  backup: vi.fn(),
  restoreBackup: vi.fn(),
  checkLibrary: vi.fn(),
  newCollection: vi.fn(),
  renameCollection: vi.fn(),
  deleteCollection: vi.fn(),
  toggleTagPosition: vi.fn(),
  renameTag: vi.fn(),
  setTagColor: vi.fn(),
  clearTagColor: vi.fn(),
  deleteTag: vi.fn(),
  clearTagFilter: vi.fn(),
  back: vi.fn(),
  openItems: vi.fn(),
  openAt: vi.fn(),
  closeTab: vi.fn(),
  reopenClosedTab: vi.fn(),
  selectRelativeTab: vi.fn(),
  selectTabAt: vi.fn(),
  selectLastTab: vi.fn(),
  moveTab: vi.fn(),
  closeOtherTabs: vi.fn(),
  revealInLibrary: vi.fn(),
  relink: vi.fn(),
  toggleSidebar: vi.fn(),
  toggleInspector: vi.fn(),
  setInspectorMode: vi.fn(),
  chooseAgent: vi.fn(),
  newSession: vi.fn(),
  stopAnswer: vi.fn(),
  attach: vi.fn(),
  toggleRegionMode: vi.fn(),
  addMaterial: vi.fn(),
  showShortcuts: vi.fn(),
  openPalette: vi.fn(),
  showInFolder: vi.fn(),
  openExternally: vi.fn(),
  exportCopy: vi.fn(),
  exportNotes: vi.fn(),
  shownItem: () => null,
  editInfo: vi.fn(),
  addToCollection: vi.fn(),
  trashSelection: () => ({ itemIds: [], collectionIds: [] }),
  trashItems: vi.fn(),
  restore: vi.fn(),
  purge: vi.fn(),
  emptyTrash: vi.fn(),
  removeFromCollection: vi.fn(),
  focusSearch: vi.fn(),
  findEverywhere: vi.fn(),
  sortBy: vi.fn(),
  openSettings: vi.fn(),
  setTextSize: vi.fn(),
  zoom: vi.fn(),
  setZoom: vi.fn(),
  rotate: vi.fn(),
  setPageColor: vi.fn(),
  setImageBackground: vi.fn(),
  setScroll: vi.fn(),
  setSpread: vi.fn(),
  goToPage: vi.fn(),
  history: vi.fn(),
  openFind: vi.fn(),
  findAgain: vi.fn(),
  findSelection: vi.fn(),
  translateSelection: vi.fn(),
  showReaderNav: vi.fn(),
  focusPane: vi.fn(),
  keepOneOfDuplicates: vi.fn(),
  keepAllDuplicates: vi.fn(),
  cancelImport: vi.fn(),
  renameSession: vi.fn(),
  exportSession: vi.fn(),
  deleteSession: vi.fn(),
  openSession: vi.fn(),
  currentSession: () => null,
  focusedSession: () => null,
  annotationUndo: vi.fn(),
  annotateStore: () => null,
  hasTextSelection: () => false,
  cancelKeyboardPick: () => false,
  annotateSelection: vi.fn(),
  noteSelection: vi.fn(),
  editAnnotation: vi.fn(),
  setAnnotationColor: vi.fn(),
  deleteAnnotation: vi.fn(),
  modal: false,
  ...over,
});

describe('renderer command registry', () => {
  it('⌘[ and ⌘] go back and forward in the open PDF only while its history has a place that way', () => {
    const e = env({ view: 'viewer', pdfOpen: true, historyBack: true });
    runCommand('nav.historyBack', e);
    expect(e.history).toHaveBeenCalledWith('back');
    expect(runCommand('nav.historyForward', e)).toBe(false); // nothing ahead
    const both = env({ view: 'viewer', pdfOpen: true, historyBack: true, historyForward: true });
    runCommand('nav.historyForward', both);
    expect(both.history).toHaveBeenCalledWith('forward');
    for (const off of [env({ view: 'viewer', historyBack: true }), env({ pdfOpen: true, historyBack: true }), env({ view: 'viewer', pdfOpen: true })]) expect(runCommand('nav.historyBack', off)).toBe(false);
    expect(contextOf(e)).toMatchObject({ historyBack: true });
    expect(contextOf(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('historyBack');
  });
  describe('⌘Z and ⇧⌘Z (P-7)', () => {
    /** The page the handler asks: `document.activeElement` and the preload's nativeEdit, in a node run. */
    const page = (editing: boolean) => {
      class El { isContentEditable = false; getAttribute(): null { return null; } }
      class Input extends El {}
      vi.stubGlobal('HTMLElement', El);
      vi.stubGlobal('HTMLInputElement', Input);
      vi.stubGlobal('HTMLTextAreaElement', class extends El {});
      vi.stubGlobal('HTMLSelectElement', class extends El {});
      vi.stubGlobal('document', { activeElement: editing ? new Input() : new El() });
      const nativeEdit = vi.fn(() => Promise.resolve({ ok: true }));
      vi.stubGlobal('window', { learn: { ui: { nativeEdit } } });
      return nativeEdit;
    };
    afterEach(() => vi.unstubAllGlobals());

    it('a text field has the focus: the field undoes (ui.nativeEdit), the annotations stay', () => {
      const nativeEdit = page(true);
      const e = env({ view: 'viewer' });
      expect(runCommand('edit.undo', e)).toBe(true);
      expect(runCommand('edit.redo', e)).toBe(true);
      expect(nativeEdit.mock.calls).toEqual([[{ action: 'undo' }], [{ action: 'redo' }]]);
      expect(e.annotationUndo).not.toHaveBeenCalled();
    });
    it('anything else has the focus: the shown item\'s annotations undo or redo', () => {
      const nativeEdit = page(false);
      const e = env({ view: 'viewer' });
      runCommand('edit.undo', e);
      runCommand('edit.redo', e);
      expect((e.annotationUndo as ReturnType<typeof vi.fn>).mock.calls).toEqual([['undo'], ['redo']]);
      expect(nativeEdit).not.toHaveBeenCalled();
    });
    it('they are available in either view and while blocked, but a held or modal window or an import leaves the annotations alone', () => {
      page(false);
      for (const e of [env(), env({ view: 'viewer' }), env({ blocked: true }), env({ modal: true })]) expect(isCommandEnabled('edit.undo', e)).toBe(true);
      for (const over of [{ blocked: true }, { modal: true }, { held: true }] as const) {
        const e = env({ view: 'viewer', ...over });
        runCommand('edit.undo', e);
        expect(e.annotationUndo, JSON.stringify(over)).not.toHaveBeenCalled();
      }
    });
    it('an open palette keeps its field: a text field undoes under a modal surface too', () => {
      const nativeEdit = page(true);
      runCommand('edit.undo', env({ view: 'viewer', modal: true }));
      expect(nativeEdit).toHaveBeenCalledWith({ action: 'undo' });
    });
    it('reports the annotation fields only with a PDF that takes marks, and only the non-default ones', () => {
      expect(contextOf(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('pdfAnnotatable');
      const base = contextOf(env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true }));
      expect(base).toMatchObject({ pdfAnnotatable: true });
      for (const k of ['annotationTool', 'annotationSelected', 'frameDrawing']) expect(base).not.toHaveProperty(k);
      expect(contextOf(env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true, annotationTool: 'pen', annotationSelected: true }))).toMatchObject({ annotationTool: 'pen', annotationSelected: true });
      expect(contextOf(env({ view: 'viewer', annotationTool: 'pen', annotationSelected: true }))).not.toHaveProperty('annotationTool');
    });
    it('reports a card being drawn on only from a video that has a picture (Task 9 review): never with a PDF, an audio or nothing open', () => {
      expect(contextOf(env({ view: 'viewer', videoOpen: true, frameDrawing: true }))).toMatchObject({ frameDrawing: true });
      expect(contextOf(env({ view: 'viewer', videoOpen: true }))).not.toHaveProperty('frameDrawing');
      expect(contextOf(env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true, frameDrawing: true }))).not.toHaveProperty('frameDrawing');
      expect(contextOf(env({ view: 'viewer', videoOpen: true, audioOpen: true, frameDrawing: true }))).not.toHaveProperty('frameDrawing');
      expect(contextOf(env({ view: 'viewer', frameDrawing: true }))).not.toHaveProperty('frameDrawing');
    });
  });
  describe('the annotation tools (M9a Task 11)', () => {
    const pdf = (over: Partial<CommandEnv> = {}) => {
      const tab = createAnnotateTab();
      const e = env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true, annotateStore: () => tab, endFrameDrawing: vi.fn(), ...over });
      return { tab, e };
    };
    const TOOLS = [['annotate.highlight', 'highlight'], ['annotate.underline', 'underline'], ['annotate.note', 'note'], ['annotate.pen', 'pen'], ['annotate.eraser', 'eraser']] as const;
    it('each tool command sets its tool on the shown tab, and the same tool twice goes back to select', () => {
      for (const [id, tool] of TOOLS) {
        const { tab, e } = pdf();
        expect(runCommand(id, e), id).toBe(true);
        expect(tab.getState().tool, id).toBe(tool);
        expect(runCommand(id, { ...e, annotationTool: tool }), id).toBe(true);
        expect(tab.getState().tool, id).toBe('select');
      }
    });
    it('H and U over selected text mark it once in the colour in force and leave the tool; with none they are the tool\'s key (N13)', () => {
      for (const [id, type] of [['annotate.highlight', 'highlight'], ['annotate.underline', 'underline']] as const) {
        const over = pdf({ hasTextSelection: () => true, annotateSelection: vi.fn() });
        expect(runCommand(id, over.e), id).toBe(true);
        expect(over.e.annotateSelection).toHaveBeenCalledWith(type);
        expect(over.tab.getState().tool, id).toBe('select');
        const none = pdf({ annotateSelection: vi.fn() });
        runCommand(id, none.e);
        expect(none.e.annotateSelection).not.toHaveBeenCalled();
        expect(none.tab.getState().tool, id).toBe(type);
      }
    });
    it('the selection menu\'s rows mark the selection: 하이라이트 ▸ with the row\'s colour, 밑줄 with the colour in force; the annotation menu\'s rows recolour and delete', () => {
      const { e } = pdf({ pdfSelection: true, annotationSelected: true, annotateSelection: vi.fn(), setAnnotationColor: vi.fn(), deleteAnnotation: vi.fn() });
      expect(runPicked({ commandId: 'annotate.highlightSelection', args: { position: 4 } }, e, {})).toBe(true);
      expect(e.annotateSelection).toHaveBeenCalledWith('highlight', 4);
      runPicked({ commandId: 'annotate.underlineSelection' }, e, {});
      expect(e.annotateSelection).toHaveBeenLastCalledWith('underline');
      runPicked({ commandId: 'annotation.setColor', args: { position: 6 } }, e, {});
      expect(e.setAnnotationColor).toHaveBeenCalledWith(6);
      runPicked({ commandId: 'annotation.setColor' }, e, {});
      expect(e.setAnnotationColor).toHaveBeenCalledTimes(1); // a head with no value is no row
      runPicked({ commandId: 'annotation.delete' }, e, {});
      expect(e.deleteAnnotation).toHaveBeenCalledTimes(1);
    });
    it('⌫ is annotation.delete while a mark is selected, and not a command otherwise', () => {
      const on = pdf({ annotationSelected: true, deleteAnnotation: vi.fn() });
      expect(runCommand('annotation.delete', on.e)).toBe(true);
      expect(on.e.deleteAnnotation).toHaveBeenCalledTimes(1);
      expect(runCommand('annotation.delete', pdf().e)).toBe(false);
    });
    it('esc lets go of a held keyboard pick first, and the tool stays; the next esc is the tool\'s', () => {
      const { tab, e } = pdf({ annotationTool: 'highlight', cancelKeyboardPick: vi.fn().mockReturnValueOnce(true).mockReturnValue(false) });
      tab.getState().patch({ tool: 'highlight' });
      runCommand('annotate.select', e);
      expect(tab.getState().tool).toBe('highlight');
      runCommand('annotate.select', e);
      expect(tab.getState().tool).toBe('select');
    });
    it('N over selected text marks it with a highlight and opens its note field (N13); with none it is the note tool', () => {
      const over = pdf({ hasTextSelection: () => true, noteSelection: vi.fn() });
      expect(runCommand('annotate.note', over.e)).toBe(true);
      expect(over.e.noteSelection).toHaveBeenCalledTimes(1);
      expect(over.tab.getState().tool).toBe('select');
      const none = pdf({ noteSelection: vi.fn() });
      runCommand('annotate.note', none.e);
      expect(none.e.noteSelection).not.toHaveBeenCalled();
      expect(none.tab.getState().tool).toBe('note');
    });
    it('the menus\' 노트 추가 and 노트 편집 rows are the same two actions', () => {
      const { e } = pdf({ pdfSelection: true, annotationSelected: true, noteSelection: vi.fn(), editAnnotation: vi.fn() });
      expect(runPicked({ commandId: 'annotate.noteSelection' }, e, {})).toBe(true);
      expect(e.noteSelection).toHaveBeenCalledTimes(1);
      expect(runPicked({ commandId: 'annotation.edit' }, e, {})).toBe(true);
      expect(e.editAnnotation).toHaveBeenCalledTimes(1);
    });
    it('another tool replaces the one on', () => {
      const { tab, e } = pdf();
      runCommand('annotate.pen', e);
      runCommand('annotate.eraser', { ...e, annotationTool: 'pen' });
      expect(tab.getState().tool).toBe('eraser');
    });
    it('none runs where the PDF takes no marks (not drawn, trashed), in the library, or while blocked', () => {
      for (const over of [{ pdfAnnotatable: false }, { view: 'library' as const }, { blocked: true }, { pdfOpen: false, pdfAnnotatable: false }]) {
        const { tab, e } = pdf(over);
        for (const [id] of TOOLS) expect(runCommand(id, e), `${id} ${JSON.stringify(over)}`).toBe(false);
        expect(tab.getState().tool).toBe('select');
      }
    });
    it('esc steps: the popover, the selected mark, the tool, one per press; with nothing to leave it is not a command', () => {
      const { tab, e } = pdf({ annotationTool: 'pen', annotationSelected: true });
      tab.getState().patch({ tool: 'pen', selected: 'a', popover: 'a' });
      expect(runCommand('annotate.select', e)).toBe(true);
      expect(tab.getState()).toMatchObject({ popover: null, selected: 'a', tool: 'pen' });
      runCommand('annotate.select', e);
      expect(tab.getState()).toMatchObject({ selected: null, tool: 'pen' });
      runCommand('annotate.select', { ...e, annotationSelected: false });
      expect(tab.getState().tool).toBe('select');
      expect(runCommand('annotate.select', env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true, annotateStore: () => tab }))).toBe(false);
    });
    it('with no tab store the key is available and changes nothing (no throw)', () => {
      const tab = createAnnotateTab();
      expect(runCommand('annotate.pen', env({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true }))).toBe(true);
      expect(tab.getState().tool).toBe('select');
    });
  });
  it('has a handler for every registry command and nothing else (no fake controls)', () => {
    expect(Object.keys(COMMAND_HANDLERS).sort()).toEqual(COMMANDS.map((c) => c.id).sort());
  });
  it('reports only the context fields, never the handlers', () => {
    expect(contextOf(env({ view: 'viewer' }))).toEqual({ view: 'viewer', blocked: false, textSize: 13, ...COUNTS });
    expect(contextOf(env({ textSize: 15, sidebar: 'hidden' }))).toEqual({ view: 'library', blocked: false, textSize: 15, sidebar: 'hidden', ...COUNTS });
  });
  it('reports the video fields only while a video can play, and runs a video command through its handler', () => {
    expect(contextOf(env({ view: 'viewer' }))).not.toHaveProperty('videoOpen');
    expect(contextOf(env({ view: 'viewer', videoOpen: true, videoPlaying: true }))).toMatchObject({ videoOpen: true, videoPlaying: true, videoMuted: false });
    const e = env({ view: 'viewer', videoOpen: true });
    expect(runCommand('video.back10', e)).toBe(true);
    expect(e.video).toHaveBeenCalledWith('back10');
    expect(runCommand('video.frameForward', env({ view: 'viewer', videoOpen: true, videoPlaying: true }))).toBe(false);
    expect(runCommand('video.playPause', env({ view: 'viewer' }))).toBe(false);
  });
  it('reports the stage only while the window is on it; the stage commands ask main through the video handler', () => {
    expect(contextOf(env({ view: 'viewer' }))).not.toHaveProperty('videoStage');
    expect(contextOf(env({ view: 'viewer', videoOpen: true }))).toMatchObject({ videoStage: false });
    expect(contextOf(env({ view: 'viewer', videoOpen: true, videoStage: true }))).toMatchObject({ videoStage: true });
    const off = env({ view: 'viewer', videoOpen: true });
    expect(runCommand('video.toggleFullScreen', off)).toBe(true);
    expect(off.video).toHaveBeenCalledWith('toggleFullScreen');
    expect(runCommand('video.exitFullScreen', off)).toBe(false); // esc is a command on the stage only
    const on = env({ view: 'viewer', videoOpen: true, videoStage: true });
    expect(runCommand('video.exitFullScreen', on)).toBe(true);
    expect(on.video).toHaveBeenCalledWith('exitFullScreen');
  });
  it('reports the subtitle flags only with a video open; both commands go through the video handler', () => {
    expect(contextOf(env({ view: 'viewer' }))).not.toHaveProperty('videoCaptions');
    expect(contextOf(env({ view: 'viewer', videoOpen: true }))).toMatchObject({ videoCaptions: false, videoCaptionsOn: false });
    expect(contextOf(env({ view: 'viewer', videoOpen: true, videoCaptions: true, videoCaptionsOn: true }))).toMatchObject({ videoCaptions: true, videoCaptionsOn: true });
    const none = env({ view: 'viewer', videoOpen: true });
    expect(runCommand('video.toggleCaptions', none)).toBe(false); // no track: C is no command
    expect(runCommand('video.addSubtitles', none)).toBe(true);
    expect(none.video).toHaveBeenCalledWith('addSubtitles');
    const some = env({ view: 'viewer', videoOpen: true, videoCaptions: true });
    expect(runCommand('video.toggleCaptions', some)).toBe(true);
    expect(some.video).toHaveBeenCalledWith('toggleCaptions');
  });
  it('reports the library and selection counts and the item panel state, never the selected ids (P-2)', () => {
    const e = env({ inspector: 'shown', libraryCount: 48, selectionCount: 3, selectionAvailable: 2, selectionRelinkable: 1, selection: () => [ID, OTHER] });
    expect(contextOf(e)).toEqual({ view: 'library', blocked: false, textSize: 13, inspector: 'shown', libraryCount: 48, selectionCount: 3, selectionAvailable: 2, selectionRelinkable: 1, ...NO_LIBRARY_VIEW });
    expect(contextOf(e)).not.toHaveProperty('selection');
  });
  it('runs a menu-bar item command on the table selection, in table order, in the library view only (P-2, spec 6)', () => {
    const one = env({ selection: () => [ID], targetsOf: available });
    expect(menuTarget('item.showInFolder', one)).toEqual({ itemIds: [ID] });
    expect(menuTarget('file.importManaged', one)).toEqual({});
    expect(menuTarget('file.nope' as CommandId, one)).toEqual({});
    expect(runCommand('item.showInFolder', one, menuTarget('item.showInFolder', one))).toBe(true);
    expect(one.showInFolder).toHaveBeenCalledWith(ID);
    // Two selected: a one-item command is refused (main has its menu item disabled too).
    const two = env({ selection: () => [ID, OTHER], targetsOf: available });
    expect(menuTarget('item.openExternally', two)).toEqual({ itemIds: [ID, OTHER] });
    expect(runCommand('item.openExternally', two, menuTarget('item.openExternally', two))).toBe(false);
    // Nothing selected (the table reports none yet), or the reader, which shows no table: nothing to act on.
    const none = env({ targetsOf: available });
    expect(runCommand('item.showInFolder', none, menuTarget('item.showInFolder', none))).toBe(false);
    const reader = env({ view: 'viewer', selection: () => [ID], targetsOf: available });
    expect(menuTarget('item.showInFolder', reader)).toEqual({ itemIds: [] });
    expect(runCommand('item.showInFolder', reader, menuTarget('item.showInFolder', reader))).toBe(false);
    expect(two.openExternally).not.toHaveBeenCalled();
    expect(none.showInFolder).not.toHaveBeenCalled();
    expect(reader.showInFolder).not.toHaveBeenCalled();
  });
  it('runs the collection commands on the one collection handed over; the library menu command on none; the import needs the library view', () => {
    const targetsOf = (t: { collectionIds?: readonly string[] }): CommandTargetInfo[] => (t.collectionIds ?? []).map((id) => ({ kind: 'collection', id }));
    const e = env({ targetsOf });
    expect(runCommand('collection.new', e)).toBe(true);
    expect(e.newCollection).toHaveBeenLastCalledWith();
    expect(runCommand('collection.newChild', e, { collectionIds: ['c1'] })).toBe(true);
    expect(e.newCollection).toHaveBeenLastCalledWith({ parentId: 'c1' });
    expect(runCommand('collection.rename', e, { collectionIds: ['c1'] })).toBe(true);
    expect(e.renameCollection).toHaveBeenCalledWith('c1');
    expect(runCommand('collection.importInto', e, { collectionIds: ['c1'] })).toBe(true);
    expect(e.importFiles).toHaveBeenLastCalledWith('managed', 'c1');
    expect(runCommand('collection.delete', e, { collectionIds: ['c1'] })).toBe(true);
    expect(e.deleteCollection).toHaveBeenCalledWith('c1');
    // none or two collections: refused
    expect(runCommand('collection.rename', e)).toBe(false);
    expect(runCommand('collection.delete', e, { collectionIds: ['a', 'b'] })).toBe(false);
    // the reader: the sidebar beside it renames and deletes, but nothing is imported into a collection and no library menu command runs
    const viewer = env({ view: 'viewer', targetsOf });
    expect(runCommand('collection.new', viewer)).toBe(false);
    expect(runCommand('collection.importInto', viewer, { collectionIds: ['c1'] })).toBe(false);
    expect(runCommand('collection.rename', viewer, { collectionIds: ['c1'] })).toBe(true);
    // a context-menu pick runs with the target the menu was opened for
    expect(runPicked({ commandId: 'collection.delete' }, e, { collectionIds: ['c2'] })).toBe(true);
    expect(e.deleteCollection).toHaveBeenLastCalledWith('c2');
  });
  it('runs a colour key on the items handed over — any slot, in the library view with a selection — and the chip commands on the tag handed over', () => {
    const targetsOf = (t: { itemIds?: readonly string[]; tagIds?: readonly string[] }): CommandTargetInfo[] => [
      ...(t.itemIds ?? []).map((): CommandTargetInfo => ({ kind: 'item', storageMode: 'managed', availability: 'available' })),
      ...(t.tagIds ?? []).map((id): CommandTargetInfo => ({ kind: 'tag', id, hasColor: id === 'coloured' })),
    ];
    const e = env({ targetsOf, selection: () => [ID, OTHER] });
    expect(runCommand('tag.color3', e, menuTarget('tag.color3', e))).toBe(true);
    expect(e.toggleTagPosition).toHaveBeenCalledExactlyOnceWith(3, [ID, OTHER]);
    // Nothing selected, or the reader (no table): refused — the key map then leaves the key alone.
    const none = env({ targetsOf });
    expect(runCommand('tag.color1', none, menuTarget('tag.color1', none))).toBe(false);
    const reader = env({ view: 'viewer', targetsOf, selection: () => [ID] });
    expect(runCommand('tag.color1', reader, menuTarget('tag.color1', reader))).toBe(false);
    // The chip's commands act on the one tag handed over; 색 해제 needs a colour.
    expect(runCommand('tag.rename', e, { tagIds: ['t1'] })).toBe(true);
    expect(e.renameTag).toHaveBeenCalledExactlyOnceWith('t1');
    expect(runCommand('tag.delete', e, { tagIds: ['t1'] })).toBe(true);
    expect(e.deleteTag).toHaveBeenCalledExactlyOnceWith('t1');
    expect(runCommand('tag.clearColor', e, { tagIds: ['plain'] })).toBe(false);
    expect(runCommand('tag.clearColor', e, { tagIds: ['coloured'] })).toBe(true);
    expect(e.clearTagColor).toHaveBeenCalledExactlyOnceWith('coloured');
    // A picked row of 색 지정 ▸ carries its slot; the head without a row does nothing.
    expect(runPicked({ commandId: 'tag.setColor', args: { position: 3 } }, e, { tagIds: ['t1'] })).toBe(true);
    expect(e.setTagColor).toHaveBeenCalledExactlyOnceWith('t1', 3);
    runPicked({ commandId: 'tag.setColor' }, e, { tagIds: ['t1'] });
    expect(e.setTagColor).toHaveBeenCalledTimes(1);
    // 태그 선택 해제 runs only while a filter is set.
    expect(runCommand('tags.clearFilter', e)).toBe(false);
    const filtered = env({ tagFilterCount: 2 });
    expect(runCommand('tags.clearFilter', filtered)).toBe(true);
    expect(filtered.clearTagFilter).toHaveBeenCalledOnce();
  });
  it('runs through the shared availability predicate', () => {
    const lib = env();
    expect(runCommand('file.importManaged', lib)).toBe(true);
    expect(runCommand('file.importLinked', lib)).toBe(true);
    expect(lib.importFiles).toHaveBeenNthCalledWith(1, 'managed');
    expect(lib.importFiles).toHaveBeenNthCalledWith(2, 'linked');
    expect(runCommand('nav.back', lib)).toBe(false);
    const viewer = env({ view: 'viewer' });
    expect(runCommand('nav.back', viewer)).toBe(true);
    expect(viewer.back).toHaveBeenCalledTimes(1);
  });
  it('⌃⌘S toggles the sidebar in every view, but not while the window is blocked', () => {
    for (const view of ['library', 'viewer'] as const) {
      const e = env({ view });
      expect(runCommand('view.toggleSidebar', e)).toBe(true);
      expect(e.toggleSidebar).toHaveBeenCalledTimes(1);
    }
    const blocked = env({ blocked: true });
    expect(runCommand('view.toggleSidebar', blocked)).toBe(false);
    expect(blocked.toggleSidebar).not.toHaveBeenCalled();
  });
  it('⌘/ opens the shortcut sheet in every view, but not while the window is blocked (a sheet is already up)', () => {
    for (const view of ['library', 'viewer'] as const) {
      const e = env({ view });
      expect(runCommand('app.shortcuts', e)).toBe(true);
      expect(e.showShortcuts).toHaveBeenCalledTimes(1);
    }
    const blocked = env({ blocked: true });
    expect(runCommand('app.shortcuts', blocked)).toBe(false);
    expect(blocked.showShortcuts).not.toHaveBeenCalled();
  });
  it('⌘K opens the palette in every view, but not while the window is blocked (an import or a sheet holds it)', () => {
    for (const view of ['library', 'viewer'] as const) {
      const e = env({ view });
      expect(runCommand('app.palette', e)).toBe(true);
      expect(e.openPalette).toHaveBeenCalledTimes(1);
    }
    const blocked = env({ blocked: true });
    expect(runCommand('app.palette', blocked)).toBe(false);
    expect(blocked.openPalette).not.toHaveBeenCalled();
  });
  it('F6 / ⇧F6 move to the next / previous pane in every view and during an import, never under a modal surface', () => {
    for (const view of ['library', 'viewer'] as const) {
      const e = env({ view });
      expect(runCommand('view.nextPane', e)).toBe(true);
      expect(runCommand('view.previousPane', e)).toBe(true);
      expect(vi.mocked(e.focusPane).mock.calls).toEqual([[1], [-1]]);
    }
    // An import holds the window (blocked, nothing modal): F6 still moves the focus (Task 12 polish ruling).
    const importing = env({ blocked: true });
    expect(runCommand('view.nextPane', importing)).toBe(true);
    expect(importing.focusPane).toHaveBeenCalledWith(1);
    // A sheet, the palette or the drop overlay owns the keyboard: nothing moves.
    for (const e of [env({ blocked: true, modal: true }), env({ modal: true })]) {
      expect(runCommand('view.nextPane', e)).toBe(false);
      expect(runCommand('view.previousPane', e)).toBe(false);
      expect(e.focusPane).not.toHaveBeenCalled();
    }
    expect(contextOf(env({ modal: true }))).not.toHaveProperty('modal'); // never reported: main's blocked is unchanged
  });
  it('⌘, opens the settings window in every view, even while the window is blocked (main-owned)', () => {
    for (const e of [env(), env({ view: 'viewer' }), env({ blocked: true })]) {
      expect(runCommand('app.settings', e)).toBe(true);
      expect(e.openSettings).toHaveBeenCalledTimes(1);
    }
  });
  it('steps the text size: ⌘+ / ⌘− one point within 12–15 from the latest size (a functional update), ⌘0 back to 13, in the library only', () => {
    const at = (textSize: 12 | 13 | 14 | 15, view: 'library' | 'viewer' = 'library') => env({ textSize, view });
    /** The update a command passed, applied to `current` (the newest size, which may be ahead of env.textSize). */
    const applied = (e: CommandEnv, current: 12 | 13 | 14 | 15) => vi.mocked(e.setTextSize).mock.calls.at(-1)![0](current);
    let e = at(13);
    expect(runCommand('view.textBigger', e)).toBe(true);
    expect(applied(e, 13)).toBe(14);
    expect(applied(e, 14)).toBe(15); // a second ⌘+ before prefsChanged came back steps on from 14
    expect(applied(e, 15)).toBe(15);
    e = at(13);
    expect(runCommand('view.textSmaller', e)).toBe(true);
    expect(applied(e, 13)).toBe(12);
    expect(applied(e, 12)).toBe(12);
    e = at(15);
    expect(runCommand('view.textBigger', e)).toBe(false);
    expect(runCommand('view.textReset', e)).toBe(true);
    expect(applied(e, 15)).toBe(13);
    expect(e.setTextSize).toHaveBeenCalledTimes(1);
    e = at(12);
    expect(runCommand('view.textSmaller', e)).toBe(false);
    expect(runCommand('view.textReset', at(13))).toBe(false);
    e = at(14, 'viewer');
    expect(runCommand('view.textBigger', e)).toBe(false); // no PDF with pages: nothing to zoom
    expect(runCommand('view.textReset', e)).toBe(false);
    expect(e.setTextSize).not.toHaveBeenCalled();
  });
  it('zooms the open PDF with the same keys in the reader, and leaves the text size alone (P-9)', () => {
    const e = env({ view: 'viewer', pdfOpen: true, textSize: 15 });
    expect(runCommand('view.textBigger', e)).toBe(true); // the text size at its end does not stop the zoom
    expect(runCommand('view.textSmaller', e)).toBe(true);
    expect(runCommand('view.textReset', e)).toBe(true);
    expect(vi.mocked(e.zoom).mock.calls).toEqual([['in'], ['out'], ['actual']]);
    expect(e.setTextSize).not.toHaveBeenCalled();
    const lib = env({ pdfOpen: true });
    expect(runCommand('view.textBigger', lib)).toBe(true);
    expect(lib.zoom).not.toHaveBeenCalled();
    expect(lib.setTextSize).toHaveBeenCalledTimes(1);
  });
  it('zooms, fits and turns a drawn picture through the same handlers, and reports it', () => {
    const picture = env({ view: 'viewer', imageOpen: true });
    expect(runCommand('view.textBigger', picture)).toBe(true);
    expect(picture.zoom).toHaveBeenCalledWith('in');
    expect(runCommand('view.textReset', picture)).toBe(true);
    expect(picture.zoom).toHaveBeenCalledWith('actual');
    expect(runCommand('reader.zoomPageFit', picture)).toBe(true);
    expect(picture.setZoom).toHaveBeenCalledWith('page-fit');
    expect(runCommand('reader.rotateCcw', picture)).toBe(true);
    expect(picture.rotate).toHaveBeenCalledWith(-90);
    expect(runCommand('reader.zoomAuto', picture)).toBe(false); // the PDF's own
    expect(contextOf(picture)).toMatchObject({ imageOpen: true });
    expect(contextOf(env({ view: 'viewer' }))).not.toHaveProperty('imageOpen');
  });
  it('turns the spread commands off while the PDF scrolls horizontally and reports how it scrolls', () => {
    const horizontal = env({ view: 'viewer', pdfOpen: true, pdfScroll: 'horizontal' });
    for (const id of ['reader.spreadNone', 'reader.spreadOdd', 'reader.spreadEven'] as const) expect(runCommand(id, horizontal), id).toBe(false);
    expect(horizontal.setSpread).not.toHaveBeenCalled();
    expect(runCommand('reader.scrollVertical', horizontal)).toBe(true);
    expect(contextOf(horizontal)).toMatchObject({ pdfScroll: 'horizontal' });
    expect(contextOf(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('pdfScroll');
    expect(contextOf(env({ view: 'viewer', pdfScroll: 'page' }))).not.toHaveProperty('pdfScroll');
  });
  it('runs the three backgrounds on a drawn picture only', () => {
    const ids = ['reader.imageBackgroundLight', 'reader.imageBackgroundDark', 'reader.imageBackgroundChecker'] as const;
    const pdf = env({ view: 'viewer', pdfOpen: true });
    expect(ids.map((id) => runCommand(id, pdf))).toEqual([false, false, false]);
    expect(pdf.setImageBackground).not.toHaveBeenCalled();
    const image = env({ view: 'viewer', imageOpen: true });
    expect(ids.map((id) => runCommand(id, image))).toEqual([true, true, true]);
    expect(vi.mocked(image.setImageBackground).mock.calls).toEqual([['light'], ['dark'], ['checker']]);
  });
  it('runs the reader commands on the open PDF only', () => {
    const e = env({ view: 'viewer', pdfOpen: true });
    const run = (id: CommandId) => runCommand(id, e);
    expect([run('reader.zoomAuto'), run('reader.zoomPageWidth'), run('reader.zoomPageFit')]).toEqual([true, true, true]);
    expect(vi.mocked(e.setZoom).mock.calls).toEqual([['auto'], ['page-width'], ['page-fit']]);
    run('reader.rotateCw');
    run('reader.rotateCcw');
    expect(vi.mocked(e.rotate).mock.calls).toEqual([[90], [-90]]);
    for (const id of ['reader.pageColorAuto', 'reader.pageColorOriginal', 'reader.pageColorSepia', 'reader.pageColorDark'] as const) run(id);
    expect(vi.mocked(e.setPageColor).mock.calls).toEqual([['auto'], ['original'], ['sepia'], ['dark']]);
    for (const id of ['reader.scrollVertical', 'reader.scrollHorizontal', 'reader.scrollPage'] as const) run(id);
    expect(vi.mocked(e.setScroll).mock.calls).toEqual([['vertical'], ['horizontal'], ['page']]);
    for (const id of ['reader.spreadNone', 'reader.spreadOdd', 'reader.spreadEven'] as const) run(id);
    expect(vi.mocked(e.setSpread).mock.calls).toEqual([['none'], ['odd'], ['even']]);
    run('reader.goToPage');
    expect(e.goToPage).toHaveBeenCalledTimes(1);
    for (const off of [env({ view: 'viewer' }), env({ pdfOpen: true }), env({ view: 'viewer', pdfOpen: true, blocked: true })]) {
      expect(runCommand('reader.rotateCw', off)).toBe(false);
      expect(off.rotate).not.toHaveBeenCalled();
    }
    expect(contextOf(e)).toMatchObject({ view: 'viewer', pdfOpen: true });
    expect(contextOf(env({ view: 'viewer' }))).not.toHaveProperty('pdfOpen');
  });
  it('선택한 글 번역 runs with a PDF open and a text selected, and is in the palette only there', () => {
    const e = env({ view: 'viewer', pdfOpen: true, pdfSelection: true });
    expect(runCommand('translation.translateSelection', e)).toBe(true);
    expect(e.translateSelection).toHaveBeenCalledTimes(1);
    for (const over of [{ view: 'viewer' as const, pdfOpen: true }, { view: 'viewer' as const, pdfSelection: true }, { pdfOpen: true, pdfSelection: true, libraryCount: 2 }]) {
      const off = env(over);
      expect(runCommand('translation.translateSelection', off), JSON.stringify(over)).toBe(false);
      expect(off.translateSelection).not.toHaveBeenCalled();
    }
    expect(contextOf(e)).toMatchObject({ pdfSelection: true });
    expect(contextOf(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('pdfSelection');
    // The bit travels only when translation is switched off (final review m-5).
    expect(contextOf(env({ view: 'viewer', pdfOpen: true, pdfSelection: true, translationOff: true }))).toMatchObject({ translationOff: true });
    expect(contextOf(e)).not.toHaveProperty('translationOff');
    const off = env({ view: 'viewer', pdfOpen: true, pdfSelection: true, translationOff: true });
    expect(runCommand('translation.translateSelection', off)).toBe(false);
    expect(off.translateSelection).not.toHaveBeenCalled();
  });
  it('⌃⌘1 and ⌃⌘2 set the reader\'s right panel mode with a PDF open, and the context reports the mode only then', () => {
    const e = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor' });
    expect(runCommand('view.inspectorInfo', e)).toBe(true);
    expect(runCommand('view.inspectorTutor', e)).toBe(true);
    expect(vi.mocked(e.setInspectorMode).mock.calls).toEqual([['info'], ['tutor']]);
    for (const off of [env({ view: 'viewer' }), env({ libraryCount: 3 }), env({ view: 'viewer', pdfOpen: true, blocked: true })]) {
      expect(runCommand('view.inspectorTutor', off)).toBe(false);
      expect(off.setInspectorMode).not.toHaveBeenCalled();
    }
    expect(reportedContext(e)).toMatchObject({ inspectorMode: 'tutor' });
    expect(reportedContext(env({ view: 'viewer', inspectorMode: 'info' }))).not.toHaveProperty('inspectorMode'); // no PDF open
    expect(reportedContext(env({ libraryCount: 3, inspectorMode: 'info' }))).not.toHaveProperty('inspectorMode');
  });
  it('에이전트 고르기… runs only with a PDF open and the consent recorded, and the context reports the consent only then', () => {
    const e = env({ view: 'viewer', pdfOpen: true, tutorConsented: true });
    expect(runCommand('tutor.chooseAgent', e)).toBe(true);
    expect(e.chooseAgent).toHaveBeenCalledTimes(1);
    for (const off of [env({ view: 'viewer', pdfOpen: true }), env({ view: 'viewer', tutorConsented: true }), env({ libraryCount: 3, tutorConsented: true }), env({ view: 'viewer', pdfOpen: true, tutorConsented: true, blocked: true })]) {
      expect(runCommand('tutor.chooseAgent', off)).toBe(false);
      expect(off.chooseAgent).not.toHaveBeenCalled();
    }
    expect(reportedContext(e)).toMatchObject({ tutorConsented: true });
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('tutorConsented');
    expect(reportedContext(env({ view: 'viewer', tutorConsented: true }))).not.toHaveProperty('tutorConsented');
  });
  it('붙이기 runs only with a target the reader reports, the consent recorded and no answer coming; the context reports the target only for an open time reader', () => {
    const e = env({ view: 'viewer', videoOpen: true, tutorConsented: true, attachTarget: 'frame' });
    expect(runCommand('tutor.attach', e)).toBe(true);
    expect(e.attach).toHaveBeenCalledTimes(1);
    expect(e.attach).toHaveBeenCalledWith(undefined);
    // The composer's screen button names the frame, whatever the context names.
    expect(runCommand('tutor.attach', env({ view: 'viewer', videoOpen: true, tutorConsented: true, attachTarget: 'cues' }), { args: { attach: 'frame' } })).toBe(true);
    for (const target of ['cues', 'cueNow'] as const) {
      const on = env({ view: 'viewer', videoOpen: true, audioOpen: target === 'cueNow', tutorConsented: true, attachTarget: target });
      expect(runCommand('tutor.attach', on)).toBe(true);
      expect(on.attach).toHaveBeenCalledTimes(1);
      expect(reportedContext(on)).toMatchObject({ attachTarget: target });
    }
    for (const off of [
      env({ view: 'viewer', videoOpen: true, attachTarget: 'frame' }),
      env({ view: 'viewer', videoOpen: true, audioOpen: true, tutorConsented: true }),
      env({ view: 'viewer', videoOpen: true, videoStage: true, tutorConsented: true, attachTarget: 'frame' }),
      env({ view: 'viewer', videoOpen: true, tutorConsented: true, tutorStreaming: true, attachTarget: 'frame' }),
      env({ view: 'viewer', pdfOpen: true, tutorConsented: true }),
      env({ view: 'viewer', videoOpen: true, tutorConsented: true, attachTarget: 'frame', blocked: true }),
    ]) {
      expect(runCommand('tutor.attach', off)).toBe(false);
      expect(off.attach).not.toHaveBeenCalled();
    }
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true, tutorConsented: true, attachTarget: 'frame' }))).not.toHaveProperty('attachTarget');
    expect(reportedContext(env({ view: 'viewer', videoOpen: true, tutorConsented: true, tutorStreaming: true, attachTarget: 'frame' }))).toMatchObject({ tutorStreaming: true });
  });
  it('영역 붙이기 toggles the region mode of a PDF with the consent recorded and no answer coming, and the context reports the mode only with a PDF open', () => {
    const e = env({ view: 'viewer', pdfOpen: true, tutorConsented: true });
    expect(runCommand('tutor.attachRegion', e)).toBe(true);
    expect(e.toggleRegionMode).toHaveBeenCalledTimes(1);
    for (const off of [
      env({ view: 'viewer', pdfOpen: true }),
      env({ view: 'viewer', pdfOpen: true, tutorConsented: true, tutorStreaming: true }),
      env({ view: 'viewer', pdfOpen: true, tutorConsented: true, blocked: true }),
      env({ view: 'viewer', videoOpen: true, tutorConsented: true, attachTarget: 'frame' }),
    ]) {
      expect(runCommand('tutor.attachRegion', off)).toBe(false);
      expect(off.toggleRegionMode).not.toHaveBeenCalled();
    }
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true, tutorConsented: true, regionMode: true }))).toMatchObject({ regionMode: true });
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true, tutorConsented: true }))).not.toHaveProperty('regionMode');
    expect(reportedContext(env({ view: 'viewer', videoOpen: true, regionMode: true }))).not.toHaveProperty('regionMode');
  });
  it('자료 더하기… runs with a PDF or a video and the tutor shown, consented to and not answering, and not on the stage or with a picture', () => {
    const on = env({ view: 'viewer', pdfOpen: true, tutorConsented: true, inspectorMode: 'tutor' });
    expect(runCommand('tutor.addMaterial', on)).toBe(true);
    expect(on.addMaterial).toHaveBeenCalledTimes(1);
    const video = env({ view: 'viewer', videoOpen: true, tutorConsented: true, inspectorMode: 'tutor' });
    expect(runCommand('tutor.addMaterial', video)).toBe(true);
    for (const off of [
      env({ view: 'viewer', pdfOpen: true, tutorConsented: true, inspectorMode: 'info' }),
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor' }),
      env({ view: 'viewer', pdfOpen: true, tutorConsented: true, inspectorMode: 'tutor', tutorStreaming: true }),
      env({ view: 'viewer', videoOpen: true, tutorConsented: true, inspectorMode: 'tutor', videoStage: true }),
      env({ view: 'viewer', imageOpen: true, tutorConsented: true, inspectorMode: 'tutor' }),
      env({ view: 'library', tutorConsented: true, inspectorMode: 'tutor' }),
    ]) {
      expect(runCommand('tutor.addMaterial', off)).toBe(false);
      expect(off.addMaterial).not.toHaveBeenCalled();
    }
  });
  it('새 세션 runs only while the tutor shows a session with a question, beside a PDF, a video or an audio, and the context reports that only with one of them open', () => {
    for (const open of [{ pdfOpen: true }, { videoOpen: true }, { videoOpen: true, audioOpen: true }]) {
      const e = env({ view: 'viewer', ...open, inspectorMode: 'tutor', tutorHasMessages: true });
      expect(runCommand('tutor.newSession', e)).toBe(true);
      expect(e.newSession).toHaveBeenCalledTimes(1);
      expect(reportedContext(e)).toMatchObject({ inspectorMode: 'tutor', tutorHasMessages: true });
    }
    for (const off of [
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor' }), // an empty session
      env({ view: 'viewer', videoOpen: true, inspectorMode: 'tutor' }),
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'info', tutorHasMessages: true }), // 정보 is shown
      env({ view: 'viewer', videoOpen: true, inspectorMode: 'info', tutorHasMessages: true }),
      env({ view: 'viewer', inspectorMode: 'tutor', tutorHasMessages: true }), // no reader that has a tutor open
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorHasMessages: true, blocked: true }),
      env({ view: 'viewer', videoOpen: true, inspectorMode: 'tutor', tutorHasMessages: true, blocked: true }),
    ]) {
      expect(runCommand('tutor.newSession', off)).toBe(false);
      expect(off.newSession).not.toHaveBeenCalled();
    }
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor' }))).not.toHaveProperty('tutorHasMessages');
    expect(reportedContext(env({ view: 'viewer', tutorHasMessages: true }))).not.toHaveProperty('tutorHasMessages');
  });
  it('답 중지 runs only while the tab\'s session has an answer coming, and the context reports that only with a PDF open', () => {
    const e = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorHasMessages: true, tutorStreaming: true });
    expect(runCommand('tutor.stop', e)).toBe(true);
    expect(e.stopAnswer).toHaveBeenCalledTimes(1);
    // The tutor not on screen (정보 shown): the answer still comes, and 답 중지 still stops it.
    const info = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'info', tutorStreaming: true });
    expect(runCommand('tutor.stop', info)).toBe(true);
    expect(info.stopAnswer).toHaveBeenCalledTimes(1);
    for (const off of [
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorHasMessages: true }), // the answer ended
      env({ view: 'viewer', inspectorMode: 'tutor', tutorStreaming: true }), // no PDF open
      env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorStreaming: true, blocked: true }),
    ]) {
      expect(runCommand('tutor.stop', off)).toBe(false);
      expect(off.stopAnswer).not.toHaveBeenCalled();
    }
    expect(reportedContext(e)).toMatchObject({ tutorStreaming: true });
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor' }))).not.toHaveProperty('tutorStreaming');
    expect(reportedContext(env({ view: 'viewer', tutorStreaming: true }))).not.toHaveProperty('tutorStreaming');
  });
  it('⌘F finds in the reader and quick-searches in the library; ⌘G ⇧⌘G ⌘E and the sidebar lists run on the open PDF only', () => {
    const e = env({ view: 'viewer', pdfOpen: true });
    for (const id of ['library.find', 'reader.findNext', 'reader.findPrevious', 'reader.findSelection', 'reader.showThumbnails', 'reader.showOutline'] as const) expect(runCommand(id, e)).toBe(true);
    expect(e.openFind).toHaveBeenCalledTimes(1);
    expect(e.focusSearch).not.toHaveBeenCalled();
    expect(vi.mocked(e.findAgain).mock.calls).toEqual([[false], [true]]);
    expect(e.findSelection).toHaveBeenCalledTimes(1);
    expect(vi.mocked(e.showReaderNav).mock.calls).toEqual([['thumbnails'], ['outline']]);
    // An empty library has nothing to quick-search; a reader with no PDF has nothing to find in.
    const lib = env({ libraryCount: 3 });
    expect(runCommand('library.find', lib)).toBe(true);
    expect(lib.focusSearch).toHaveBeenCalledTimes(1);
    expect(lib.openFind).not.toHaveBeenCalled();
    for (const off of [env({ view: 'viewer' }), env({ view: 'viewer', pdfOpen: true, blocked: true })]) expect(runCommand('library.find', off)).toBe(false);
    expect(runCommand('reader.findNext', env({ libraryCount: 3 }))).toBe(false);
  });
  it('⌘F in a video with a track runs the same find handler (the reader\'s action takes it to the transcript search); with no track it is off', () => {
    const e = env({ view: 'viewer', videoOpen: true, videoCaptions: true });
    expect(runCommand('library.find', e)).toBe(true);
    expect(e.openFind).toHaveBeenCalledTimes(1);
    expect(runCommand('library.find', env({ view: 'viewer', videoOpen: true }))).toBe(false);
  });
  it('item commands use the targets of the given items', () => {
    const e = env();
    expect(isCommandEnabled('item.relink', e, { itemIds: [ID] })).toBe(true);
    expect(isCommandEnabled('item.relink', env({ targetsOf: available }), { itemIds: [ID] })).toBe(false);
    expect(runCommand('item.open', e, { itemIds: [ID] })).toBe(true);
    expect(e.openItems).toHaveBeenCalledWith([ID]);
  });
  it('Finder에서 보기 / 기본 앱으로 열기 run for one item whose file exists, in any view, never while blocked', () => {
    for (const view of ['library', 'viewer'] as const) {
      const e = env({ view, targetsOf: available });
      expect(runCommand('item.showInFolder', e, { itemIds: [ID] })).toBe(true);
      expect(runCommand('item.openExternally', e, { itemIds: [ID] })).toBe(true);
      expect(e.showInFolder).toHaveBeenCalledWith(ID);
      expect(e.openExternally).toHaveBeenCalledWith(ID);
    }
    const missing = env();
    expect(runCommand('item.showInFolder', missing, { itemIds: [ID] })).toBe(false);
    expect(runCommand('item.openExternally', missing, { itemIds: [ID] })).toBe(false);
    const blocked = env({ blocked: true, targetsOf: available });
    expect(runCommand('item.openExternally', blocked, { itemIds: [ID] })).toBe(false);
    expect(blocked.openExternally).not.toHaveBeenCalled();
    expect(missing.showInFolder).not.toHaveBeenCalled();
  });
  it('runs a context-menu pick (main already judged it) unless the window is blocked', () => {
    const e = env({ targetsOf: () => [] });
    expect(runPicked({ commandId: 'item.relink' }, e, { itemIds: [ID] })).toBe(true);
    expect(e.relink).toHaveBeenCalledWith(ID);
    expect(runPicked({ commandId: 'item.open' }, env({ blocked: true }), { itemIds: [ID] })).toBe(false);
  });
  it('a held window (a sheet asked for, not up yet) refuses what the sheet will refuse, but draws nothing disabled', () => {
    const held = env({ held: true });
    // Drawn as before: the toolbar and the list do not grey ahead of the sheet (T13M-n4).
    expect(isCommandEnabled('file.importManaged', held)).toBe(true);
    expect(isCommandEnabled('app.palette', held)).toBe(true);
    // Judged as the blocked, modal window it is about to be.
    for (const id of ['file.importManaged', 'app.palette', 'app.shortcuts', 'view.toggleSidebar', 'view.nextPane'] as const) {
      expect(runCommand(id, held), id).toBe(false);
    }
    expect(held.importFiles).not.toHaveBeenCalled();
    expect(held.showShortcuts).not.toHaveBeenCalled();
    expect(held.focusPane).not.toHaveBeenCalled();
    expect(runCommand('app.settings', held)).toBe(true); // main-owned: allowed under a sheet as well
    expect(runPicked({ commandId: 'item.relink' }, held, { itemIds: [ID] })).toBe(false);
    // Main's menu bar refuses them too.
    expect(reportedContext(held)).toEqual({ view: 'library', blocked: true, textSize: 13, ...COUNTS });
    expect(reportedContext(env())).toEqual(contextOf(env()));
  });
  it('⌘F focuses the quick search in the library while it has items, not in the reader', () => {
    const lib = env({ libraryCount: 2 });
    expect(runCommand('library.find', lib)).toBe(true);
    expect(lib.focusSearch).toHaveBeenCalledTimes(1);
    expect(runCommand('library.find', env({ libraryCount: 0 }))).toBe(false);
    expect(runCommand('library.find', env({ view: 'viewer', libraryCount: 2 }))).toBe(false);
  });
  it("내 라이브러리 전체에서 찾기 runs the env's switch only while a search is active outside 내 라이브러리", () => {
    const outside = env({ libraryCount: 3, scope: 'collection', searchActive: true });
    expect(runCommand('library.findEverywhere', outside)).toBe(true);
    expect(outside.findEverywhere).toHaveBeenCalledTimes(1);
    const everywhere = env({ libraryCount: 3, scope: 'all', searchActive: true });
    expect(runCommand('library.findEverywhere', everywhere)).toBe(false);
    expect(everywhere.findEverywhere).not.toHaveBeenCalled();
    const noQuery = env({ libraryCount: 3, scope: 'unfiled', searchActive: false });
    expect(runCommand('library.findEverywhere', noQuery)).toBe(false);
  });
  it('ignores unknown ids', () => {
    expect(runCommand('file.nope' as CommandId, env())).toBe(false);
    expect(runPicked({ commandId: 'file.nope' as CommandId }, env(), { itemIds: [ID] })).toBe(false);
    expect(runPicked({ commandId: 'toString' as CommandId }, env(), { itemIds: [ID] })).toBe(false); // not fooled by Object.prototype
  });
  it('⌥⌘I toggles the item panel in the library with items and in the reader with a PDF open, never in the empty library, a reader without pages or while blocked', () => {
    const e = env({ libraryCount: 2 });
    expect(runCommand('view.toggleInspector', e)).toBe(true);
    expect(e.toggleInspector).toHaveBeenCalledTimes(1);
    const reader = env({ view: 'viewer', pdfOpen: true });
    expect(runCommand('view.toggleInspector', reader)).toBe(true);
    expect(reader.toggleInspector).toHaveBeenCalledTimes(1);
    for (const over of [{ libraryCount: 0 }, { view: 'viewer' as const, libraryCount: 2 }, { libraryCount: 2, blocked: true }, { view: 'viewer' as const, pdfOpen: true, blocked: true }]) {
      const off = env(over);
      expect(runCommand('view.toggleInspector', off), JSON.stringify(over)).toBe(false);
      expect(off.toggleInspector).not.toHaveBeenCalled();
    }
  });
  it('reports the item panel state only while the view has one (the menu relabels from it)', () => {
    expect(contextOf(env({ inspector: 'hidden' }))).toMatchObject({ inspector: 'hidden' });
    expect(Object.hasOwn(contextOf(env()), 'inspector')).toBe(false);
  });
  it('사본 내보내기… runs for one item whose file is there, with that item', () => {
    const e = env({ targetsOf: available });
    expect(runCommand('item.exportCopy', e, { itemIds: [ID] })).toBe(true);
    expect(e.exportCopy).toHaveBeenCalledWith(ID);
    expect(runCommand('item.exportCopy', env(), { itemIds: [ID] })).toBe(false); // the factory's target has no file
  });
  it('필기 내보내기… runs with the one item it was given; in a reader the menu, the keys and the palette hand it the shown tab\'s item', () => {
    const e = env({ targetsOf: available });
    expect(runCommand('item.exportNotes', e, { itemIds: [ID] })).toBe(true);
    expect(e.exportNotes).toHaveBeenCalledWith(ID);
    expect(runCommand('item.exportNotes', env({ targetsOf: () => [missingLinked] }), { itemIds: [ID] })).toBe(true); // a missing file: its notes are in the database
    expect(runCommand('item.exportNotes', env({ targetsOf: () => [{ kind: 'item', storageMode: 'managed', availability: 'available', trashed: true }] }), { itemIds: [ID] })).toBe(false);
    const sel = vi.fn(() => ['table-row']);
    // The library: the table's selection. A reader: its shown item, never the table's.
    expect(menuTarget('item.exportNotes', env({ selection: sel }))).toEqual({ itemIds: ['table-row'] });
    const reader = env({ view: 'viewer', selection: sel, shownItem: () => 'shown-tab', notesShown: true, targetsOf: available });
    expect(menuTarget('item.exportNotes', reader)).toEqual({ itemIds: ['shown-tab'] });
    expect(sel).toHaveBeenCalledTimes(1);
    expect(menuTarget('item.exportNotes', env({ view: 'viewer', shownItem: () => null }))).toEqual({ itemIds: [] });
    // The other item commands have no target in a reader.
    expect(menuTarget('item.exportCopy', reader)).toEqual({ itemIds: [] });
    expect(runCommand('item.exportNotes', reader, menuTarget('item.exportNotes', reader))).toBe(true);
    expect(reader.exportNotes).toHaveBeenCalledWith('shown-tab');
    // A reader with an image (or nothing that has notes) is refused whatever the target.
    expect(isCommandEnabled('item.exportNotes', env({ view: 'viewer', imageOpen: true, shownItem: () => 'x', targetsOf: available }), { itemIds: ['x'] })).toBe(false);
  });
  it('정보 편집 edits the one target in the library; never in the reader or for several', () => {
    const e = env();
    expect(runCommand('item.editInfo', e, { itemIds: [ID] })).toBe(true);
    expect(e.editInfo).toHaveBeenCalledWith(ID);
    expect(runCommand('item.editInfo', env(), { itemIds: [ID, ID] })).toBe(false);
    expect(runCommand('item.editInfo', env({ view: 'viewer' }), { itemIds: [ID] })).toBe(false);
  });
  it('백업 만들기… runs with something to back up and no backup on the line; the context says when one is (Task 9)', () => {
    const e = env({ libraryCount: 2 });
    expect(runCommand('file.backup', e)).toBe(true);
    expect(e.backup).toHaveBeenCalledTimes(1);
    expect(runCommand('file.backup', env({ libraryCount: 2, backupRunning: true }))).toBe(false);
    expect(runCommand('file.backup', env())).toBe(false);
    expect(contextOf(env({ backupRunning: true }))).toMatchObject({ backupRunning: true });
    expect(contextOf(env())).not.toHaveProperty('backupRunning');
  });
});

describe('the handler target and the value of a menu row (P-2, spec 9.1)', () => {
  it('hands a handler the whole target, including the row\'s value, from every way in', () => {
    const lib = env({ libraryCount: 3 });
    expect(runCommand('library.sortBy', lib, { args: { column: 'year' } })).toBe(true);
    expect(lib.sortBy).toHaveBeenCalledWith({ column: 'year' });
    expect(runPicked({ commandId: 'library.sortBy', args: { direction: 'asc' } }, lib, {})).toBe(true);
    expect(lib.sortBy).toHaveBeenLastCalledWith({ direction: 'asc' });
    // The head of the submenu is not a row: with no value there is nothing to sort by.
    expect(runCommand('library.sortBy', lib)).toBe(true);
    expect(lib.sortBy).toHaveBeenCalledTimes(2);
  });
  it('a value picked from a menu is added to the target it was opened for, and replaces none of it', () => {
    const e = env({ libraryCount: 3, targetsOf: () => [] });
    expect(runPicked({ commandId: 'item.open', args: { column: 'year' } }, e, { itemIds: [ID], collectionIds: ['c1'] })).toBe(true);
    expect(e.openItems).toHaveBeenCalledWith([ID]);
  });
  it('judges a command on every kind of the target it is given', () => {
    const targetsOf = vi.fn(() => [] as CommandTargetInfo[]);
    const e = env({ targetsOf });
    isCommandEnabled('item.open', e, { itemIds: [ID], collectionIds: ['c1'], tagIds: ['t1'], args: { column: 'year' } });
    expect(targetsOf).toHaveBeenCalledWith({ itemIds: [ID], collectionIds: ['c1'], tagIds: ['t1'], args: { column: 'year' } });
  });
  it('sorts in the library view while it has items: not in the reader, not in the empty library, not under a sheet', () => {
    for (const over of [{ view: 'viewer', libraryCount: 3 }, { libraryCount: 0 }, { libraryCount: 3, blocked: true }] as const) {
      const e = env(over);
      expect(runCommand('library.sortBy', e, { args: { column: 'year' } }), JSON.stringify(over)).toBe(false);
      expect(e.sortBy).not.toHaveBeenCalled();
    }
  });
  it('reports the library view for the menu bar: the scope, the counts, the sort, the columns drawn — no handlers, no ids', () => {
    const e = env({ scope: 'collection', collectionCount: 2, tagPositions: 0b101, tagFilterCount: 1, searchActive: true, sortColumn: 'year', sortDirection: 'asc', columnsShown: 0b111 });
    expect(contextOf(e)).toMatchObject({ scope: 'collection', collectionCount: 2, tagPositions: 5, tagFilterCount: 1, searchActive: true, sortColumn: 'year', sortDirection: 'asc', columnsShown: 7 });
    expect(Object.keys(contextOf(e)).sort()).toEqual(
      ['blocked', 'collectionCount', 'columnsShown', 'libraryCount', 'scope', 'searchActive', 'selectionAvailable', 'selectionCount', 'selectionRelinkable', 'selectionTagPositions', 'sortColumn', 'sortDirection', 'tagFilterCount', 'tagPositions', 'textSize', 'trashCount', 'view'].sort(),
    );
  });
  it('컬렉션에 추가 passes the target items and the row\'s value to the env, in the library, for any file state', () => {
    const e = env({ libraryCount: 3 });
    expect(runCommand('collection.addItems', e, { itemIds: [ID, OTHER], args: { collectionId: 'c1' } })).toBe(true);
    expect(e.addToCollection).toHaveBeenLastCalledWith([ID, OTHER], { collectionId: 'c1' });
    expect(runCommand('collection.addItems', e, { itemIds: [ID], args: { addSelection: true } })).toBe(true);
    expect(e.addToCollection).toHaveBeenLastCalledWith([ID], { addSelection: true });
    expect(runCommand('collection.addItems', e, { itemIds: [ID] })).toBe(true); // a bare run (no row): the env decides there is nothing to file into
    expect(e.addToCollection).toHaveBeenLastCalledWith([ID], {});
  });
  it('컬렉션에 추가 is refused in the reader, while blocked and with no target', () => {
    expect(runCommand('collection.addItems', env({ view: 'viewer' }), { itemIds: [ID], args: { collectionId: 'c1' } })).toBe(false);
    expect(runCommand('collection.addItems', env({ blocked: true }), { itemIds: [ID], args: { collectionId: 'c1' } })).toBe(false);
    expect(runCommand('collection.addItems', env(), { args: { collectionId: 'c1' } })).toBe(false);
  });
  it('이 컬렉션에서 빼기 runs only while a collection is viewed', () => {
    const inside = env({ scope: 'collection' });
    expect(runCommand('collection.removeItems', inside, { itemIds: [ID, OTHER] })).toBe(true);
    expect(inside.removeFromCollection).toHaveBeenCalledWith([ID, OTHER]);
    for (const scope of ['all', 'recent', 'unfiled', 'duplicates'] as const) expect(runCommand('collection.removeItems', env({ scope }), { itemIds: [ID] }), scope).toBe(false);
  });
  it('a pick from the item menu reaches the env with its value (main judged it)', () => {
    const e = env();
    expect(runPicked({ commandId: 'collection.addItems', args: { collectionId: 'c1' } }, e, { itemIds: [ID] })).toBe(true);
    expect(e.addToCollection).toHaveBeenCalledWith([ID], { collectionId: 'c1' });
  });
  it('가져오기 취소 runs while the import queue works and nothing holds the window; the flag is reported only then (Q-4c)', () => {
    const idle = env();
    expect(runCommand('file.cancelImport', idle)).toBe(false);
    expect(contextOf(idle)).not.toHaveProperty('importRunning');
    const running = env({ importRunning: true });
    expect(contextOf(running)).toMatchObject({ importRunning: true });
    expect(runCommand('file.cancelImport', running)).toBe(true);
    expect(running.cancelImport).toHaveBeenCalledTimes(1);
    expect(runCommand('file.cancelImport', env({ importRunning: true, blocked: true }))).toBe(false); // under the question's sheet
  });
  it('백업에서 복원… runs unless a restore is on the line — also in an empty library; the context says when one is (Task 10)', () => {
    const e = env();
    expect(runCommand('file.restore', e)).toBe(true);
    expect(e.restoreBackup).toHaveBeenCalledTimes(1);
    expect(runCommand('file.restore', env({ restoreRunning: true }))).toBe(false);
    expect(contextOf(env({ restoreRunning: true }))).toMatchObject({ restoreRunning: true });
    expect(contextOf(env())).not.toHaveProperty('restoreRunning');
  });
});

describe('the trash commands (P-10, P-11)', () => {
  const TRASH: CommandTargetInfo = { kind: 'trash' };
  const asTrash = (target: CommandTarget): CommandTargetInfo[] => [...(target.itemIds ?? []), ...(target.collectionIds ?? [])].map(() => TRASH);
  it('⌘⌫ moves the live selection to the trash; in the trash view it asks to purge the trash rows; 복원 restores them', () => {
    const e = env({ libraryCount: 3, selectionCount: 2, targetsOf: available, selection: () => [ID, OTHER] });
    expect(runCommand('item.trash', e, menuTarget('item.trash', e))).toBe(true);
    expect(e.trashItems).toHaveBeenCalledExactlyOnceWith([ID, OTHER]);
    expect(runCommand('item.restore', e, menuTarget('item.restore', e))).toBe(false);
    const rows = { itemIds: [ID], collectionIds: [OTHER] };
    const t = env({ libraryCount: 3, scope: 'trash', trashCount: 2, selectionCount: 2, targetsOf: asTrash, trashSelection: () => rows });
    expect(menuTarget('item.trash', t)).toEqual(rows);
    expect(runCommand('item.trash', t, menuTarget('item.trash', t))).toBe(true);
    expect(t.purge).toHaveBeenCalledExactlyOnceWith(rows);
    expect(t.trashItems).not.toHaveBeenCalled();
    expect(runCommand('item.restore', t, menuTarget('item.restore', t))).toBe(true);
    expect(t.restore).toHaveBeenCalledExactlyOnceWith(rows);
    // A trash row's menu pick runs on the rows the menu was opened for.
    expect(runPicked({ commandId: 'item.restore' }, t, { itemIds: [OTHER], collectionIds: [] })).toBe(true);
    expect(t.restore).toHaveBeenLastCalledWith({ itemIds: [OTHER], collectionIds: [] });
    // The reader: no ⌘⌫ (spec 4.1: the item commands are off there).
    const reader = env({ view: 'viewer', selectionCount: 1, targetsOf: available, selection: () => [ID] });
    expect(runCommand('item.trash', reader, menuTarget('item.trash', reader))).toBe(false);
  });
  it('휴지통 비우기… runs while the trash has something; the reported context carries the count', () => {
    expect(runCommand('trash.empty', env({ trashCount: 0 }))).toBe(false);
    const full = env({ trashCount: 5 });
    expect(runCommand('trash.empty', full)).toBe(true);
    expect(full.emptyTrash).toHaveBeenCalledTimes(1);
    expect(contextOf(full).trashCount).toBe(5);
  });
  it('⌘⌫ and ⇧⌘⌫ are the keys a text field keeps (Q-6e)', () => {
    expect(yieldsToText('item.trash')).toBe(true);
    expect(yieldsToText('trash.empty')).toBe(true);
    expect(yieldsToText('library.find')).toBe(false);
    expect(yieldsToText('item.restore')).toBe(false);
  });
  it('하나만 남기고 휴지통으로 runs on the rows handed over, in 중복 항목 only; 모두 정리 needs two groups; the count is reported (M6 spec 5)', () => {
    const dupes = env({ scope: 'duplicates', targetsOf: available, duplicateGroups: 2 });
    expect(runCommand('duplicates.keepOne', dupes, { itemIds: [ID, OTHER] })).toBe(true);
    expect(dupes.keepOneOfDuplicates).toHaveBeenCalledWith([ID, OTHER]);
    const all = env({ targetsOf: available, duplicateGroups: 2 });
    expect(runCommand('duplicates.keepOne', all, { itemIds: [ID] })).toBe(false);
    expect(runCommand('duplicates.keepOneAll', all)).toBe(true);
    expect(all.keepAllDuplicates).toHaveBeenCalledOnce();
    expect(runCommand('duplicates.keepOneAll', env({ duplicateGroups: 1 }))).toBe(false);
    expect(contextOf(all)).toMatchObject({ duplicateGroups: 2 });
    expect(contextOf(env())).not.toHaveProperty('duplicateGroups');
    const picked = env({ scope: 'duplicates' });
    expect(runPicked({ commandId: 'duplicates.keepOne' }, picked, { itemIds: [OTHER] })).toBe(true);
    expect(picked.keepOneOfDuplicates).toHaveBeenCalledWith([OTHER]);
  });
});

describe('tab commands (M7b)', () => {
  const tabs = (over: Partial<CommandEnv> = {}) => env({ tabCount: 3, closedOpenable: true, targetsOf: () => [{ kind: 'item', storageMode: 'managed', availability: 'available' }], ...over });
  it('opens the whole selection as tabs, in the background with ⌘↩', () => {
    const e = tabs({ libraryCount: 3 });
    expect(runCommand('item.open', e, { itemIds: [ID, 'b', 'c'] })).toBe(true);
    expect(e.openItems).toHaveBeenLastCalledWith([ID, 'b', 'c']);
    expect(runCommand('item.openInBackground', e, { itemIds: [ID] })).toBe(true);
    expect(e.openItems).toHaveBeenLastCalledWith([ID], { background: true });
    expect(runCommand('item.openInBackground', tabs({ view: 'viewer' }), { itemIds: [ID] })).toBe(false); // the reader has no table selection
  });
  it('closes the shown tab, or the tab a menu names', () => {
    const e = tabs();
    expect(runCommand('tab.close', e)).toBe(true);
    expect(e.closeTab).toHaveBeenLastCalledWith(undefined);
    expect(runPicked({ commandId: 'tab.close' }, e, { itemIds: [ID] })).toBe(true);
    expect(e.closeTab).toHaveBeenLastCalledWith(ID);
    expect(runPicked({ commandId: 'tab.closeOthers' }, e, { itemIds: [ID] })).toBe(true);
    expect(e.closeOtherTabs).toHaveBeenLastCalledWith(ID);
    expect(runPicked({ commandId: 'tab.revealInLibrary' }, e, { itemIds: [ID] })).toBe(true);
    expect(e.revealInLibrary).toHaveBeenCalledWith(ID);
  });
  it('switches by place: ⌘2 is the second place (index 1), ⌘9 the last, ⌃⇥ goes round', () => {
    const e = tabs();
    expect(runCommand('tab.goTo2', e)).toBe(true);
    expect(e.selectTabAt).toHaveBeenLastCalledWith(1);
    expect(runCommand('tab.goTo4', e)).toBe(true);
    expect(e.selectTabAt).toHaveBeenLastCalledWith(3);
    expect(runCommand('tab.goTo5', e)).toBe(false); // three reader tabs: no fifth place
    expect(runCommand('tab.last', e)).toBe(true);
    expect(e.selectLastTab).toHaveBeenCalledTimes(1);
    expect(runCommand('tab.next', e)).toBe(true);
    expect(e.selectRelativeTab).toHaveBeenLastCalledWith(1);
    expect(runCommand('tab.previous', e)).toBe(true);
    expect(e.selectRelativeTab).toHaveBeenLastCalledWith(-1);
    expect(runCommand('tab.next', env())).toBe(false); // the library alone
  });
  it('reopens only with something to reopen; moves the shown tab from the palette and the focused one from the strip', () => {
    expect(runCommand('tab.reopenClosed', tabs({ closedOpenable: false }))).toBe(false);
    const e = tabs({ view: 'viewer' });
    expect(runCommand('tab.reopenClosed', e)).toBe(true);
    expect(e.reopenClosedTab).toHaveBeenCalledTimes(1);
    expect(runCommand('tab.moveLeft', e)).toBe(true);
    expect(e.moveTab).toHaveBeenLastCalledWith(-1, undefined);
    expect(runPicked({ commandId: 'tab.moveRight' }, tabs(), { itemIds: [ID] })).toBe(true); // the strip: the tab with the focus, whichever tab shows
  });
  it('reports the tab facts only when there are some', () => {
    expect(contextOf(env())).not.toHaveProperty('tabCount');
    expect(contextOf(env())).not.toHaveProperty('closedOpenable');
    expect(contextOf(tabs())).toMatchObject({ tabCount: 3, closedOpenable: true });
  });
});

describe('the session rows (T1a spec 8.9, 11)', () => {
  const S = '3c2b1a09-8f7e-4d6c-9b5a-0f1e2d3c4b5a';
  const T = '4d3c2b1a-0f9e-4d7c-8b6a-1f2e3d4c5b6a';
  /** Targets as the window builds them: a session for each conversation id, items as before. */
  const withSessions = (target: CommandTarget): CommandTargetInfo[] => [...available(target), ...(target.conversationIds ?? []).map(() => SESSION_TARGET)];
  const focused = (over: Partial<CommandEnv> = {}) => env({ sessionFocused: true, focusedSession: () => S, targetsOf: withSessions, ...over });
  it('⌘⌫ from the menu bar deletes the focused session row, in the reader and in the library (its trash view too), never the table\'s rows', () => {
    for (const e of [focused({ view: 'viewer', pdfOpen: true }), focused({ libraryCount: 3, selectionCount: 1, selectionAvailable: 1, selection: () => [ID] }), focused({ libraryCount: 3, scope: 'trash', trashCount: 2, selectionCount: 1 })]) {
      expect(menuTarget('item.trash', e)).toEqual({ conversationIds: [S] });
      expect(runCommand('item.trash', e, menuTarget('item.trash', e))).toBe(true);
      expect(e.deleteSession).toHaveBeenCalledExactlyOnceWith(S);
      expect(e.trashItems).not.toHaveBeenCalled();
      expect(e.purge).not.toHaveBeenCalled();
    }
    // No row with the focus: the reader has nothing to delete, the library its selection as before.
    const reader = env({ view: 'viewer', pdfOpen: true, targetsOf: withSessions });
    expect(runCommand('item.trash', reader, menuTarget('item.trash', reader))).toBe(false);
    const library = env({ libraryCount: 3, selectionCount: 1, selectionAvailable: 1, selection: () => [ID], targetsOf: withSessions });
    expect(menuTarget('item.trash', library)).toEqual({ itemIds: [ID] });
    expect(runCommand('item.trash', library, menuTarget('item.trash', library))).toBe(true);
    expect(library.trashItems).toHaveBeenCalledExactlyOnceWith([ID]);
    expect(library.deleteSession).not.toHaveBeenCalled();
  });
  it('a session row\'s menu: its pick runs on that session, whatever has the focus', () => {
    const e = env({ libraryCount: 3, scope: 'trash', trashCount: 2, targetsOf: withSessions, focusedSession: () => T });
    expect(runPicked({ commandId: 'item.trash' }, e, { conversationIds: [S] })).toBe(true);
    expect(e.deleteSession).toHaveBeenCalledExactlyOnceWith(S);
    expect(e.purge).not.toHaveBeenCalled();
    expect(runPicked({ commandId: 'session.rename' }, e, { conversationIds: [S] })).toBe(true);
    expect(e.renameSession).toHaveBeenCalledExactlyOnceWith(S);
    expect(runPicked({ commandId: 'session.export' }, e, { conversationIds: [S] })).toBe(true);
    expect(e.exportSession).toHaveBeenCalledExactlyOnceWith(S);
  });
  it('세션 내보내기…: the row\'s or the focused row\'s session, or from the palette the tutor\'s session once it has a question', () => {
    const row = focused({ view: 'viewer', pdfOpen: true, currentSession: () => T });
    expect(menuTarget('session.export', row)).toEqual({ conversationIds: [S] });
    expect(runCommand('session.export', row, menuTarget('session.export', row))).toBe(true);
    expect(row.exportSession).toHaveBeenCalledExactlyOnceWith(S);
    const palette = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorHasMessages: true, currentSession: () => T, targetsOf: withSessions });
    expect(runCommand('session.export', palette)).toBe(true);
    expect(palette.exportSession).toHaveBeenCalledExactlyOnceWith(T);
    const empty = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', currentSession: () => null, targetsOf: withSessions });
    expect(runCommand('session.export', empty)).toBe(false);
    expect(empty.exportSession).not.toHaveBeenCalled();
  });
  it('세션 이름 바꾸기: the focused row\'s session, or from the palette the tutor\'s session once it has a question', () => {
    const row = focused({ view: 'viewer', pdfOpen: true, currentSession: () => T });
    expect(menuTarget('session.rename', row)).toEqual({ conversationIds: [S] });
    expect(runCommand('session.rename', row, menuTarget('session.rename', row))).toBe(true);
    expect(row.renameSession).toHaveBeenCalledExactlyOnceWith(S);
    const palette = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', tutorHasMessages: true, currentSession: () => T, targetsOf: withSessions });
    expect(menuTarget('session.rename', palette)).toEqual({});
    expect(runCommand('session.rename', palette)).toBe(true);
    expect(palette.renameSession).toHaveBeenCalledExactlyOnceWith(T);
    const empty = env({ view: 'viewer', pdfOpen: true, inspectorMode: 'tutor', currentSession: () => null, targetsOf: withSessions });
    expect(runCommand('session.rename', empty)).toBe(false);
  });
  it('⌥⌘5 shows the sessions in the reader\'s sidebar, with a PDF open', () => {
    const e = env({ view: 'viewer', pdfOpen: true });
    expect(runCommand('reader.showSessions', e)).toBe(true);
    expect(e.showReaderNav).toHaveBeenCalledExactlyOnceWith('sessions');
    expect(runCommand('reader.showSessions', env({ view: 'viewer' }))).toBe(false);
  });
  it('⌥⌘4 shows the notes in the PDF\'s sidebar, with a PDF open and in no other view', () => {
    const e = env({ view: 'viewer', pdfOpen: true });
    expect(runCommand('reader.showNotes', e)).toBe(true);
    expect(e.showReaderNav).toHaveBeenCalledExactlyOnceWith('notes');
    expect(runCommand('reader.showNotes', env({ view: 'viewer' }))).toBe(false);
    expect(runCommand('reader.showNotes', env({ view: 'library' }))).toBe(false);
  });
  it('⌥⌘4 is the time reader\'s 시간 메모 보기 and ⇧⌘M adds a memo: both only with a time reader open and off the stage (M9a spec 9.1, 9.2)', () => {
    const e = env({ view: 'viewer', videoOpen: true });
    expect(runCommand('reader.showNotes', e)).toBe(true);
    expect(e.showReaderNav).toHaveBeenCalledExactlyOnceWith('notes');
    expect(runCommand('video.addMemo', e)).toBe(true);
    expect(e.video).toHaveBeenCalledWith('addMemo');
    const stage = env({ view: 'viewer', videoOpen: true, videoStage: true });
    expect(runCommand('reader.showNotes', stage)).toBe(false);
    expect(runCommand('video.addMemo', stage)).toBe(false);
    expect(runCommand('video.addMemo', env({ view: 'viewer', pdfOpen: true }))).toBe(false);
  });
  it('정지 화면으로 메모 runs for a video with a picture, off the stage and not while a card is drawn (M9a spec 10.1)', () => {
    const e = env({ view: 'viewer', videoOpen: true });
    expect(runCommand('video.frameMemo', e)).toBe(true);
    expect(e.video).toHaveBeenCalledWith('frameMemo');
    expect(runCommand('video.frameMemo', env({ view: 'viewer', videoOpen: true, audioOpen: true }))).toBe(false);
    expect(runCommand('video.frameMemo', env({ view: 'viewer', videoOpen: true, videoStage: true }))).toBe(false);
    expect(runCommand('video.frameMemo', env({ view: 'viewer', videoOpen: true, frameDrawing: true }))).toBe(false);
    expect(runCommand('video.frameMemo', env({ view: 'viewer', pdfOpen: true }))).toBe(false);
  });
  it('on a video\'s card being drawn on, P, E and esc are the annotate commands\' and the last esc ends the drawing', () => {
    const tab = createAnnotateTab();
    tab.getState().patch({ frameDrawing: 'card', tool: 'pen', selected: 'card' });
    const e = env({ view: 'viewer', videoOpen: true, frameDrawing: true, annotateStore: () => tab, endFrameDrawing: vi.fn() });
    expect(runCommand('annotate.eraser', e)).toBe(true);
    expect(tab.getState().tool).toBe('eraser');
    expect(runCommand('annotate.pen', e)).toBe(true);
    expect(tab.getState().tool).toBe('pen');
    // Esc: the selection, then the tool, then the drawing, one a press.
    expect(runCommand('annotate.select', e)).toBe(true);
    expect(tab.getState().selected).toBeNull();
    runCommand('annotate.select', e);
    expect(tab.getState().tool).toBe('select');
    expect(e.endFrameDrawing).not.toHaveBeenCalled();
    runCommand('annotate.select', e);
    expect(e.endFrameDrawing).toHaveBeenCalledTimes(1);
    // With no card drawn on, the same keys are not a video's.
    expect(runCommand('annotate.pen', env({ view: 'viewer', videoOpen: true, annotateStore: () => tab }))).toBe(false);
    expect(runCommand('annotate.select', env({ view: 'viewer', videoOpen: true, annotateStore: () => tab }))).toBe(false);
  });
  it('reports a focused session row only while there is one', () => {
    expect(reportedContext(focused({ view: 'viewer', pdfOpen: true }))).toMatchObject({ sessionFocused: true });
    expect(reportedContext(env({ view: 'viewer', pdfOpen: true }))).not.toHaveProperty('sessionFocused');
    expect(reportedContext(env({ sessionFocused: false }))).not.toHaveProperty('sessionFocused');
  });
});
