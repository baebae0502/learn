import type { WindowKind } from '../window-kinds';
import type { Channel } from './register';

const MAIN: readonly WindowKind[] = ['main'];
const SETTINGS: readonly WindowKind[] = ['settings'];
const MAIN_AND_SETTINGS: readonly WindowKind[] = ['main', 'settings'];
const SHEET: readonly WindowKind[] = ['sheet'];

/**
 * The window kinds that may call each channel. createHandle refuses any other sender — by the kind main gave its
 * webContents when it created the window (window-kinds.ts) — the way it refuses a foreign page. Each window's preload
 * exposes exactly its kind's channels (preload/surfaces.test.ts holds the two together).
 *
 * - main: the library window — all but the settings window's library location and the sheets' own channels. Channels
 *   no page calls yet (collections, tags, trash, the library check) are the main window's (M5, M6) — and the fatal
 *   screen's 업데이트 전 백업 (it is the main window's page). The tutor and its sessions are the main window's alone.
 * - settings: what SettingsApp calls. Not ui.openSettings: its ⌘, is the menu's, which main runs itself.
 * - sheet: its payload and its answer.
 */
export const CHANNEL_KINDS: Readonly<Record<Channel, readonly WindowKind[]>> = {
  'app:info': MAIN_AND_SETTINGS,
  'app:showLibraryFolder': SETTINGS,
  'app:chooseLibraryFolder': SETTINGS,
  'app:backupInfo': SETTINGS,
  'app:revealBackup': SETTINGS,
  'app:revealUpdateBackup': MAIN,

  'library:pickAndImport': MAIN,
  'library:import': MAIN,
  'library:cancelImport': MAIN,
  'library:list': MAIN,
  'library:get': MAIN,
  'library:pickAndRelink': MAIN,
  'library:check': MAIN,
  'library:detail': MAIN,
  'library:updateMetadata': MAIN,
  'library:trash': MAIN,
  'library:restore': MAIN,
  'library:trashView': MAIN,
  'library:purge': MAIN,
  'library:emptyTrash': MAIN,
  'library:keepOneOfDuplicates': MAIN,
  'library:keepOneOfAllDuplicates': MAIN,
  'library:undoKeepOne': MAIN,
  'library:editedCopies': MAIN,
  'library:importEditedCopy': MAIN,
  'library:revealEditedCopy': MAIN,
  'library:duplicateGroups': MAIN,
  'library:showInFolder': MAIN,
  'library:openExternally': MAIN,
  'library:searchTexts': MAIN,
  'library:organize': MAIN,
  'library:getItems': MAIN,
  'library:exportCopy': MAIN,
  'library:revealExport': MAIN,

  'backup:create': MAIN,
  'backup:cancel': MAIN,
  'backup:restore': MAIN,

  'collections:list': MAIN,
  'collections:create': MAIN,
  'collections:rename': MAIN,
  'collections:move': MAIN,
  'collections:remove': MAIN,
  'collections:restore': MAIN,
  'collections:addItems': MAIN,
  'collections:removeItems': MAIN,

  'tags:list': MAIN,
  'tags:create': MAIN,
  'tags:rename': MAIN,
  'tags:setColor': MAIN,
  'tags:remove': MAIN,
  'tags:assign': MAIN,
  'tags:unassign': MAIN,
  'tags:togglePosition': MAIN,

  'settings:get': MAIN,
  'settings:set': MAIN,

  'prefs:get': MAIN_AND_SETTINGS,
  'prefs:set': MAIN_AND_SETTINGS,

  'reader:open': MAIN,
  'reader:getPosition': MAIN,
  'reader:savePosition': MAIN,

  'search:body': MAIN,
  'search:matches': MAIN,
  'search:progress': MAIN,

  'translation:translate': MAIN,
  'translation:cancel': MAIN,

  'tutor:consent': MAIN,
  'tutor:agents': MAIN,
  'tutor:chooseAgent': MAIN,
  'tutor:view': MAIN,
  'tutor:warm': MAIN,
  'tutor:ask': MAIN,
  'tutor:stop': MAIN,
  'tutor:resend': MAIN,
  'tutor:reground': MAIN,
  'tutor:proposal': MAIN,

  'sessions:list': MAIN,
  'sessions:recent': MAIN,
  'sessions:get': MAIN,
  'sessions:rename': MAIN,
  'sessions:delete': MAIN,
  'sessions:restore': MAIN,
  'sessions:image': MAIN,
  'sessions:addMaterial': MAIN,
  'sessions:removeMaterial': MAIN,
  'sessions:search': MAIN,
  'sessions:export': MAIN,

  'subtitles:list': MAIN,
  'subtitles:cues': MAIN,
  'subtitles:pick': MAIN,
  'subtitles:attach': MAIN,
  'subtitles:remove': MAIN,
  'subtitles:restore': MAIN,

  'ui:showContextMenu': MAIN,
  'ui:windowState': MAIN_AND_SETTINGS,
  'ui:reportContext': MAIN,
  'ui:confirm': MAIN,
  'ui:confirmPurge': MAIN,
  'ui:showShortcuts': MAIN,
  'ui:openSettings': MAIN,
  'ui:themeShown': MAIN_AND_SETTINGS,
  'ui:showColumnMenu': MAIN,
  'ui:reportIdle': MAIN,
  'ui:stage': MAIN,
  // The page's own undo and redo: main only (P-7 has main undo a focused settings window or sheet itself, so neither calls this).
  'ui:nativeEdit': MAIN,

  'annotations:list': MAIN,
  'annotations:apply': MAIN,
  'annotations:image': MAIN,
  'annotations:exportUnsaved': MAIN,
  'annotations:exportMarkdown': MAIN,

  'sheet:payload': SHEET,
  'sheet:resolve': SHEET,
  'sheet:act': SHEET,
};
