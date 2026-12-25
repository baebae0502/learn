export const toast = {
  imported: (n: number) => `자료 ${n}개를 가져왔습니다`,
  /** Appended to the success sentence: the subtitles that came in with the videos. */
  withSubtitles: (n: number) => `\u00a0· 자막 ${n}개`,
  linked: (n: number) => `자료 ${n}개를 연결했습니다`,
  failedTitle: (n: number) => `파일 ${n}개를 가져오지 못했습니다`,
  more: (n: number) => `외 ${n}개`,
  importFailed: '가져오지 못했습니다',
  /** An import into the collection being viewed (spec 3.7): the collection named, and the existing items 가져오지 않음 filed. */
  importedInto: (name: string, n: number) => `‘${name}’\u2060에 자료 ${n}개를 가져왔습니다`,
  linkedInto: (name: string, n: number) => `‘${name}’\u2060에 자료 ${n}개를 연결했습니다`,
  filedExisting: (name: string, n: number) => `이미 있는 자료 ${n}개를 ‘${name}’\u2060에 넣었습니다`,
  /** A run stopped by 취소 (spec 3.3): how many of the files put in came in. */
  importedOf: (requested: number, imported: number) => `${requested}개 중 ${imported}개를 가져왔습니다`,
  linkedOf: (requested: number, imported: number) => `${requested}개 중 ${imported}개를 연결했습니다`,
  /** The second line of a stopped run's result: the files 취소 left out. */
  cancelledRest: (n: number) => `취소해서 남은 ${n}개는 가져오지 않았습니다.`,
  cancelledRestLinked: (n: number) => `취소해서 남은 ${n}개는 연결하지 않았습니다.`,
  /** A run stopped before any file came in: said as what happened, not as a success. */
  importCancelled: '가져오기를 취소했습니다',
  cancelledNone: (n: number) => `파일 ${n}개를 가져오지 않았습니다.`,
  /** The verb on a result toast that can be taken back (collection deleted, items moved or taken out). */
  undo: '실행 취소',
  undoFailed: '되돌리지 못했습니다',
  dropNoPathTitle: (n: number) => `놓은 파일 ${n}개를 가져오지 못했습니다`,
  /** `command`: 파일 가져오기 as prose names it (commandMention: no "…", critic T14-n2). */
  dropNoPathBody: (command: string) => `파일 위치를 확인할 수 없습니다. 파일 › ${command}로 다시 시도하세요.`,
  actionFailed: '작업을 마치지 못했습니다',
  /** A first copy in main past 300 ms: what is being made; the file's original name is the line under it. */
  busy: { open: '여는 중…', reveal: '여는 중…', export: '내보내는 중…' },
  /** 사본 내보내기…: saved, with the reveal action; or why not (main's cause and next step as the body). */
  exportSaved: '사본을 저장했습니다',
  exportFailed: '사본을 저장하지 못했습니다',
  /** When the call itself failed (the channel, not main's answer): no cause to name, so the next step only. */
  exportFailedBody: '내보내는 중에 문제가 생겼습니다. 잠시 뒤에 다시 내보내 보세요.',
  /** The annotation store's notices (spec 7.4): a save met another version, or the item's limit. */
  annotationsReloaded: '다른\u00a0곳에서 바뀐 필기를 다시 불러왔습니다',
  /** A highlight or underline over 12,000 characters of one page is not made (spec 6.1). */
  annotationQuoteTooLong: '한\u00a0쪽에서 12,000자까지 하이라이트할 수 있습니다',
  /** A highlight or underline of a selection that holds no text of a drawn page (a space, a page not drawn). */
  annotationNoText: '선택한 곳에 글이 없습니다',
  /** The pen's own limit (spec 6.3): 1,000,000 points of strokes in one item. */
  annotationPenLimit: '이\u00a0자료에는 펜\u00a0필기를 더 남길 수 없습니다',
  annotationsLimit: '이\u00a0자료에는 필기를 더 남길 수 없습니다(2만\u00a0개까지)',
} as const;
