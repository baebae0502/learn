import { describe, expectTypeOf, it } from 'vitest';
import type * as Ipc from '../src/ipc';
import type { LearnApi } from '../src/ipc';
import type { ImportQueueState, ImportReport, LibraryItem, SearchText } from '../src/library';
import type { LearnEventMap } from '../src/events';
import type { LibraryColumnId } from '../src/library-columns';
import type { Result } from '../src/result';
import type { PickedCommand } from '../src/commands';

type P<F> = F extends (i: infer I) => unknown ? I : never;

describe('LearnApi inputs are the schema input types', () => {
  it('matches at the type level', () => {
    expectTypeOf<P<LearnApi['library']['detail']>>().toEqualTypeOf<Ipc.ItemIdInput>();
    expectTypeOf<P<LearnApi['library']['trash']>>().toEqualTypeOf<Ipc.ItemIdsInput>();
    expectTypeOf<P<LearnApi['library']['restore']>>().toEqualTypeOf<Ipc.ItemIdsInput>();
    expectTypeOf<P<LearnApi['library']['updateMetadata']>>().toEqualTypeOf<Ipc.UpdateMetadataInput>();
    expectTypeOf<P<LearnApi['library']['import']>>().toEqualTypeOf<Ipc.ImportPathsInput>();
    expectTypeOf<P<LearnApi['library']['pickAndRelink']>>().toEqualTypeOf<Ipc.ItemIdInput>();
    expectTypeOf<P<LearnApi['collections']['create']>>().toEqualTypeOf<Ipc.CreateCollectionInput>();
    expectTypeOf<P<LearnApi['collections']['rename']>>().toEqualTypeOf<Ipc.RenameCollectionInput>();
    expectTypeOf<P<LearnApi['collections']['move']>>().toEqualTypeOf<Ipc.MoveCollectionInput>();
    expectTypeOf<P<LearnApi['collections']['remove']>>().toEqualTypeOf<Ipc.CollectionIdInput>();
    expectTypeOf<P<LearnApi['collections']['addItems']>>().toEqualTypeOf<Ipc.CollectionItemsInput>();
    expectTypeOf<P<LearnApi['tags']['create']>>().toEqualTypeOf<Ipc.CreateTagInput>();
    expectTypeOf<P<LearnApi['tags']['rename']>>().toEqualTypeOf<Ipc.RenameTagInput>();
    expectTypeOf<P<LearnApi['tags']['setColor']>>().toEqualTypeOf<Ipc.SetTagColorInput>();
    expectTypeOf<P<LearnApi['tags']['remove']>>().toEqualTypeOf<Ipc.TagIdInput>();
    expectTypeOf<P<LearnApi['tags']['assign']>>().toEqualTypeOf<Ipc.TagItemsInput>();
    expectTypeOf<P<LearnApi['tags']['togglePosition']>>().toEqualTypeOf<Ipc.TogglePositionInput>();
    expectTypeOf<P<LearnApi['settings']['get']>>().toEqualTypeOf<Ipc.SettingGetInput>();
    expectTypeOf<P<LearnApi['settings']['set']>>().toEqualTypeOf<Ipc.SettingSetInput>();
    expectTypeOf<P<LearnApi['prefs']['set']>>().toEqualTypeOf<Ipc.PrefsSetInput>();
    expectTypeOf<P<LearnApi['reader']['open']>>().toEqualTypeOf<Ipc.ItemIdInput>();
    expectTypeOf<P<LearnApi['reader']['getPosition']>>().toEqualTypeOf<Ipc.ItemIdInput>();
    expectTypeOf<P<LearnApi['reader']['savePosition']>>().toEqualTypeOf<Ipc.SavePositionInput>();
    expectTypeOf<P<LearnApi['ui']['showContextMenu']>>().toEqualTypeOf<Ipc.ShowContextMenuInput>();
    expectTypeOf<P<LearnApi['ui']['showColumnMenu']>>().toEqualTypeOf<Ipc.ShowColumnMenuInput>();
    expectTypeOf<P<LearnApi['ui']['reportContext']>>().toEqualTypeOf<Ipc.CommandContextInput>();
    expectTypeOf<P<LearnApi['ui']['stage']>>().toEqualTypeOf<Ipc.StageInput>();
    expectTypeOf<P<LearnApi['sheet']['resolve']>>().toEqualTypeOf<Ipc.SheetResultInput>();
    // A context-menu pick carries its row's value: the renderer runs the command with it.
    expectTypeOf<ReturnType<LearnApi['ui']['showContextMenu']>>().toEqualTypeOf<Promise<Result<PickedCommand | null>>>();
    expectTypeOf<P<LearnApi['library']['exportCopy']>>().toEqualTypeOf<Ipc.ItemIdInput>();
    // The renderer learns only whether a copy was saved, never where: revealExport shows it.
    expectTypeOf<ReturnType<LearnApi['library']['exportCopy']>>().toEqualTypeOf<Promise<Result<{ saved: boolean }>>>();
    expectTypeOf<ReturnType<LearnApi['library']['revealExport']>>().toEqualTypeOf<Promise<Result<void>>>();
  });
  it('library.searchTexts takes nothing and answers the long texts; the list row carries the publisher', () => {
    expectTypeOf<Parameters<LearnApi['library']['searchTexts']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<LearnApi['library']['searchTexts']>>().toEqualTypeOf<Promise<Result<SearchText[]>>>();
    expectTypeOf<SearchText>().toEqualTypeOf<{ id: string; abstract: string | null; extra: string | null }>();
    expectTypeOf<LibraryItem['publisher']>().toEqualTypeOf<string | null>();
  });
  it('the renderer never sends a library path (R4): prefs.set takes no libraryRoot; main\'s own patch does', () => {
    expectTypeOf<Ipc.PrefsSetInput>().not.toHaveProperty('libraryRoot');
    expectTypeOf<Ipc.PrefsPatch>().toHaveProperty('libraryRoot');
    expectTypeOf<Parameters<LearnApi['app']['chooseLibraryFolder']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<LearnApi['app']['chooseLibraryFolder']>>().toEqualTypeOf<Promise<Result<{ relaunching: boolean }>>>();
  });
  it('context menus are typed by kind; the column header has its own menu (P-9)', () => {
    expectTypeOf<Ipc.ShowContextMenuInput['kind']>().toEqualTypeOf<'item' | 'collection' | 'tag' | 'trash' | 'tab' | 'session' | 'pdfSelection' | 'annotation'>();
    expectTypeOf<ReturnType<LearnApi['ui']['showColumnMenu']>>().toEqualTypeOf<Promise<Result<{ toggle: LibraryColumnId } | { reset: true } | null>>>();
  });
  it('togglePosition reports which tag was toggled and how (null when nothing to toggle)', () => {
    expectTypeOf<ReturnType<LearnApi['tags']['togglePosition']>>()
      .toEqualTypeOf<Promise<Result<{ tagId: string; assigned: boolean; itemIds: string[] } | null>>>();
  });
  it('the import channels answer at once with the run\'s total and the outcome is pushed; no duplicate channel (spec 3.7, P-1)', () => {
    expectTypeOf<ReturnType<LearnApi['library']['pickAndImport']>>().toEqualTypeOf<Promise<Result<{ queued: number }>>>();
    expectTypeOf<ReturnType<LearnApi['library']['import']>>().toEqualTypeOf<Promise<Result<{ queued: number }>>>();
    expectTypeOf<Parameters<LearnApi['library']['cancelImport']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<LearnApi['library']['cancelImport']>>().toEqualTypeOf<Promise<Result<void>>>();
    expectTypeOf<LearnApi['ui']>().not.toHaveProperty('confirmDuplicate');
    expectTypeOf<LearnEventMap['import:progress']>().toEqualTypeOf<ImportQueueState>();
    expectTypeOf<LearnEventMap['import:finished']>().toEqualTypeOf<{ report: ImportReport }>();
    expectTypeOf<LearnEventMap['item:openRequested']>().toEqualTypeOf<{ itemId: string }>();
  });
});
