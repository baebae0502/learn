/**
 * Namespaced request channels: every value is `ns:verb`.
 * Names only — kept free of zod so the sandboxed preload bundle stays tiny.
 */
export const Channels = {
  app: { info: 'app:info', showLibraryFolder: 'app:showLibraryFolder', chooseLibraryFolder: 'app:chooseLibraryFolder', backupInfo: 'app:backupInfo', revealBackup: 'app:revealBackup', revealUpdateBackup: 'app:revealUpdateBackup' },
  library: {
    pickAndImport: 'library:pickAndImport', import: 'library:import', cancelImport: 'library:cancelImport', list: 'library:list', get: 'library:get',
    pickAndRelink: 'library:pickAndRelink', detail: 'library:detail',
    updateMetadata: 'library:updateMetadata', trash: 'library:trash', restore: 'library:restore', trashView: 'library:trashView',
    purge: 'library:purge', emptyTrash: 'library:emptyTrash', keepOneOfDuplicates: 'library:keepOneOfDuplicates',
    keepOneOfAllDuplicates: 'library:keepOneOfAllDuplicates', undoKeepOne: 'library:undoKeepOne',
    duplicateGroups: 'library:duplicateGroups', showInFolder: 'library:showInFolder', openExternally: 'library:openExternally',
    exportCopy: 'library:exportCopy', revealExport: 'library:revealExport',
    searchTexts: 'library:searchTexts', organize: 'library:organize', getItems: 'library:getItems', check: 'library:check',
    editedCopies: 'library:editedCopies', importEditedCopy: 'library:importEditedCopy', revealEditedCopy: 'library:revealEditedCopy',
  },
  collections: {
    list: 'collections:list', create: 'collections:create', rename: 'collections:rename', move: 'collections:move',
    remove: 'collections:remove', restore: 'collections:restore', addItems: 'collections:addItems', removeItems: 'collections:removeItems',
  },
  tags: {
    list: 'tags:list', create: 'tags:create', rename: 'tags:rename', setColor: 'tags:setColor', remove: 'tags:remove',
    assign: 'tags:assign', unassign: 'tags:unassign', togglePosition: 'tags:togglePosition',
  },
  settings: { get: 'settings:get', set: 'settings:set' },
  prefs: { get: 'prefs:get', set: 'prefs:set' },
  reader: { open: 'reader:open', getPosition: 'reader:getPosition', savePosition: 'reader:savePosition' },
  search: { body: 'search:body', matches: 'search:matches', progress: 'search:progress' },
  backup: { create: 'backup:create', cancel: 'backup:cancel', restore: 'backup:restore' },
  ui: {
    showContextMenu: 'ui:showContextMenu', windowState: 'ui:windowState', reportContext: 'ui:reportContext', confirm: 'ui:confirm', confirmPurge: 'ui:confirmPurge',
    showShortcuts: 'ui:showShortcuts', openSettings: 'ui:openSettings', themeShown: 'ui:themeShown', reportIdle: 'ui:reportIdle', showColumnMenu: 'ui:showColumnMenu',
    stage: 'ui:stage', nativeEdit: 'ui:nativeEdit',
  },
  subtitles: { list: 'subtitles:list', cues: 'subtitles:cues', pick: 'subtitles:pick', attach: 'subtitles:attach', remove: 'subtitles:remove', restore: 'subtitles:restore' },
  translation: { translate: 'translation:translate', cancel: 'translation:cancel' },
  tutor: {
    consent: 'tutor:consent', agents: 'tutor:agents', chooseAgent: 'tutor:chooseAgent', view: 'tutor:view', warm: 'tutor:warm', ask: 'tutor:ask',
    stop: 'tutor:stop', resend: 'tutor:resend', reground: 'tutor:reground', proposal: 'tutor:proposal',
  },
  sessions: { list: 'sessions:list', recent: 'sessions:recent', get: 'sessions:get', rename: 'sessions:rename', delete: 'sessions:delete', restore: 'sessions:restore', image: 'sessions:image', addMaterial: 'sessions:addMaterial', removeMaterial: 'sessions:removeMaterial', search: 'sessions:search', export: 'sessions:export' },
  annotations: { list: 'annotations:list', apply: 'annotations:apply', image: 'annotations:image', exportUnsaved: 'annotations:exportUnsaved', exportMarkdown: 'annotations:exportMarkdown' },
  sheet: { payload: 'sheet:payload', resolve: 'sheet:resolve', act: 'sheet:act' },
} as const;
