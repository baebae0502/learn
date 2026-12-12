// Every string main shows itself (spec §8: none inline elsewhere in main, strings.test.ts checks): window titles, native
// dialogs and menus, the messages its checks and requests send back to a page. strings.test.ts lints it with the
// renderer's copy (design-spec 9: 합니다체, verb buttons, U+00A0 groups; cause + next step). No Electron import.
export const mainStrings = {
  settingsWindow: { title: '설정' },
  /** The body-text worker's process name, the one Activity Monitor and Task Manager list. */
  textWorker: { serviceName: 'Learn 본문 색인' },
  /** The sheets ui:confirm shows: the confirming button's text comes from the page, the cancel button is main's. */
  confirmSheet: { cancel: '취소' },
  libraryFolder: {
    pickTitle: '라이브러리 폴더 선택',
    pickButton: '선택',
    confirmMessage: '다른 라이브러리를 열려면 Learn을 다시 시작해야 합니다',
    /** The chosen folder on its own line, then what happens to the two libraries. */
    confirmDetail: (folder: string) => `${folder}\n이 폴더에 라이브러리가 없으면 새로 만듭니다. 지금 라이브러리는 그대로 남아 있습니다.`,
    confirmButtons: ['다시 시작', '취소'],
    missing: '폴더를 찾을 수 없습니다. 다른 폴더를 고르세요.',
    notFolder: '폴더가 아닙니다. 다른 폴더를 고르세요.',
    /** A linked import of a file that lies inside the library folder, where the app's own cleanups work. */
    linkedInside: '라이브러리 폴더 안의 파일은 연결할 수 없습니다. 사본으로 가져오세요.',
    notWritable: '이 폴더에는 쓸 수 없습니다. 쓰기 권한이 있는 폴더를 고르세요.',
    revealMissing: '라이브러리 폴더를 찾을 수 없습니다. 폴더가 있는 디스크가 연결되어 있는지 확인하세요.',
    /** The fatal screen's Finder에서 보기 (spec 9.4) for a pre-update backup that is gone since the screen was drawn. */
    updateBackupMissing: '업데이트 전 백업 파일을 찾을 수 없습니다. 옮기거나 지웠는지 확인하세요.',
  },
  /** The open panels of 파일 가져오기…, 다시 연결… and 자막 파일 추가… (the filter names; middots bound as VIDEO_FORMATS, T14-n1). */
  importFilters: { media: 'PDF\u00a0·\u00a0동영상\u00a0·\u00a0오디오\u00a0·\u00a0이미지', subtitles: '자막(SRT\u00a0·\u00a0VTT)', all: '모든\u00a0파일' },
  /**
   * The open panels' titles: 파일 가져오기… and 다시 연결… (ipc/library.ts). macOS shows no title on a sheet, so each
   * panel also has a one-line message (shown on top) and its own button name: ⌘O, ⌥⌘O and 다시 연결 do not look alike.
   */
  openPanels: {
    import: '파일 가져오기',
    relink: '원본\u00a0파일 다시 연결',
    importMessage: '라이브러리에 사본으로 가져올 파일을 고르세요.',
    importButton: '가져오기',
    linkMessage: '원본\u00a0파일은 제자리에 두고 연결할 파일을 고르세요.',
    linkButton: '연결',
    relinkMessage: '옮겨진 원본\u00a0파일을 고르세요.',
    relinkButton: '다시 연결',
  },
  /** An item's file: Finder에서 보기 / 기본 앱으로 열기 / 사본 내보내기 (ipc/library.ts availableAsset); noItem for any item lookup (item-availability.ts too). */
  itemFile: {
    /** A linked file that is gone: it can be relinked. */
    linkedMissing: '원본\u00a0파일을 찾을 수 없습니다. 파일을 옮겼다면 다시 연결하세요.',
    /** A managed copy that is gone: it cannot be relinked, only imported again (final review m6). */
    managedMissing: '라이브러리 안의 사본을 찾을 수 없습니다. 원본\u00a0파일이 있으면 다시 가져오세요.',
    noItem: '자료를 찾을 수 없습니다.',
    noApp: '기본 앱으로 열지 못했습니다. 이\u00a0형식을 여는 앱이 설치되어 있는지 확인하세요.',
  },
  /** An edited copy the item panel named (ipc/edited-copies.ts) that is no longer there. */
  editedCopy: {
    gone: '이\u00a0수정본을 찾을 수 없습니다. 이미 가져왔거나 다른\u00a0곳으로 옮겼는지 확인하세요.',
  },
  /** 라이브러리 점검 (library-check.ts): the title main gives a copy brought back, its open panel's line, what an action could not finish. */
  libraryCheck: {
    /** A copy brought back from the library folder (spec 7.2): its own file name is only its hash. */
    revivedTitle: '이름 없는 자료',
    /** 다시 연결… of a managed copy that went missing (macOS shows no title on a sheet). */
    restoreMessage: '사라진 사본과 내용이 같은 원본 파일을 고르세요. 라이브러리에 다시 복사합니다.',
    stagingLeft: (n: number) => `임시 파일 ${n}개를 지우지 못했습니다. 다른 앱이 쓰고 있지 않은지 확인하고 다시 정리하세요.`,
    unreferencedLeft: (n: number) => `사본 ${n}개를 지우지 못했습니다. 파일 권한을 확인하고 다시 정리하세요.`,
    notRevived: (n: number) => `사본 ${n}개는 자료로 되살리지 못했습니다. 지원하지 않는 형식이면 정리할 수 있습니다.`,
    notImported: (n: number) => `수정본 ${n}개는 가져오지 못했습니다. 가져오기 알림에서 까닭을 확인하세요.`,
    gone: '이 파일을 찾을 수 없습니다. 이미 지웠는지 확인하고 다시 점검하세요.',
  },
  /** 사본 내보내기… (ipc/library.ts exportCopy): the save panel's type filter and what the copy can fail with. */
  exportCopy: {
    filterName: { pdf: 'PDF', video: '동영상', audio: '오디오', image: '이미지' },
    notWritable: '이\u00a0폴더에는 쓸 수 없습니다. 다른\u00a0폴더를 고르세요.',
    diskFull: '디스크\u00a0공간이 부족합니다. 공간을 확보하거나 다른\u00a0폴더를 고르세요.',
    inLibrary: '라이브러리 폴더 안에는 저장할 수 없습니다. 다른\u00a0폴더를 고르세요.',
    onSource: '원본\u00a0파일 자리에는 저장할 수 없습니다. 다른\u00a0폴더나 이름을 고르세요.',
    folderGone: '저장할 폴더를 찾을 수 없습니다. 폴더가 있는지 확인하고 다시 내보내세요.',
    nameTooLong: '파일\u00a0이름이 너무 깁니다. 더 짧은 이름으로 다시 내보내세요.',
    isFolder: '같은 이름의 폴더가 있습니다. 다른\u00a0이름으로 다시 내보내세요.',
    failed: '사본을 쓰지 못했습니다. 잠시 뒤에 다시 내보내거나 다른\u00a0폴더를 고르세요.',
    gone: '내보낸 사본을 찾을 수 없습니다. 옮기거나 지웠다면 다시 내보내세요.',
  },
  /** 필기 내보내기… (ipc/annotations.ts exportMarkdown): the save panel, the names beside the file, and the one thing that is not a failure. */
  notesExport: {
    title: '필기\u00a0내보내기',
    filterName: 'Markdown',
    /** After the title in the default file name ("<제목> 필기.md") and in the picture folder's ("<제목> 필기 그림"): plain spaces, a file name. */
    nameTail: '필기',
    folderTail: '필기 그림',
    /** NOT_FOUND before any panel; the renderer shows it as a notice, not a failure (it knows these words: strings.test). */
    none: '내보낼 필기가 없습니다',
    /** A write that failed for no cause the person can act on: the generic line of the notes' own. */
    failed: '필기를 쓰지 못했습니다. 잠시 뒤에 다시 내보내거나 다른\u00a0폴더를 고르세요.',
  },
  /** 임시 내보내기 (ipc/annotations.ts exportUnsaved): the save panel's title and filter, and the file's default name before its date. */
  unsavedExport: { title: '저장하지 못한 필기\u00a0내보내기', filterName: 'JSON', nameTail: '저장하지 못한 필기' },
  /**
   * 세션 내보내기… (ipc/sessions.ts export, M9b spec 13.11, 17): the save panel, the file's own words (U+00A0 in "붙인 화면", "노트 제안",
   * "확인 문제" as the screen has them) and the agents' names (the renderer's own: main otherwise knows only Claude Code's, from the catalog).
   */
  sessionExport: {
    title: '세션 내보내기',
    filterName: 'Markdown',
    file: {
      material: '자료', started: '시작', agent: '에이전트', question: '질문', answer: '답', noSource: '출처 없음', noAnswer: '답을 받지 못했습니다',
      noteProposal: '노트\u00a0제안', checkProposal: '확인\u00a0문제 제안', saved: '저장함', dismissed: '버림', picture: '붙인\u00a0화면', problem: '문제', solution: '정답',
      text: '구간', cues: '문장',
    },
    agentNames: { claude: 'Claude Code', fake: '가짜 에이전트' },
  },
  /** The table header's native column menu (menu/column-menu.ts); the column names come from the catalogue. */
  columnMenu: { reset: '열 구성 되돌리기' },
  /** A request that fails its schema (ipc/register.ts), or a sheet's answer of the wrong kind (sheets.ts). */
  badRequest: '잘못된 요청입니다.',
  /** ui.windowState from a page whose window is gone. */
  windowGone: '창을 찾을 수 없습니다.',
  /** Opening the library at startup (index.ts): a failure with no message of its own, and requests while there is none. */
  library: { openFailed: '라이브러리를 여는 중 오류가 발생했습니다.', unavailable: '라이브러리를 열 수 없습니다.' },
  /** The preferences file (prefs.ts). */
  prefs: {
    saveFailed: '환경설정을 저장하지 못했습니다.',
    readOnly: '환경설정 파일을 읽거나 옮길 수 없어 이번 실행에서는 변경 내용을 저장하지 않습니다. 파일 권한을 확인한 뒤 앱을 다시 시작하세요.',
    invalid: '환경설정 값이 올바르지 않습니다.',
    libraryRootRelative: '라이브러리 위치는 절대 경로여야 합니다.',
    backupDirRelative: '백업 위치는 절대 경로여야 합니다.',
  },
  /**
   * The application menu's own items (registry commands carry their labels in COMMANDS) and the edit context menu.
   * Apple Korean: "<앱>에 관하여" in the app menu ("정보" is the Windows Help › About wording), "윈도우 닫기" after the
   * 윈도우 menu; Linux/Windows say 창 and end 도움말 with "Learn 정보".
   */
  menu: {
    top: { app: 'Learn', file: '파일', edit: '편집', view: '보기', go: '이동', window: '윈도우', help: '도움말' },
    app: { about: 'Learn에 관하여', services: '서비스', hide: 'Learn 가리기', hideOthers: '기타 가리기', unhide: '모두 보기', quit: 'Learn 종료' },
    close: { mac: '윈도우 닫기', other: '창 닫기' },
    edit: { undo: '실행 취소', redo: '실행 복귀', cut: '오려두기', copy: '복사하기', paste: '붙여넣기', selectAll: '모두 선택' },
    /** macOS names the item by what it will do; the neutral name is spec 7.4's (Linux/Windows's role item). */
    fullScreen: { label: '전체 화면', windowed: '전체 화면 시작', fullscreen: '전체 화면 종료' },
    devTools: '개발자 도구',
    window: { minimize: '최소화', zoom: '확대/축소', front: '모두 앞으로 가져오기' },
    aboutOther: 'Learn 정보',
    /** The annotation menu's row for a time memo or a still-frame card (the registry's 노트 편집 is for a note). */
    editMemo: '메모 편집',
    /** 보기 › 정렬 기준 ▸ (menu/submenus.ts): the two directions; the columns are named by the catalogue. */
    sort: { asc: '오름차순', desc: '내림차순' },
    /** The first row of 컬렉션에 추가 ▸: a collection made for the selection (no dialog, spec 3.4). */
    newCollection: '새\u00a0컬렉션',
  },
  /** The About panel's credits, one line each (README "런타임 의존성 라이선스"). */
  about: {
    credits: [
      '글꼴: Pretendard Variable — SIL Open Font License 1.1 (OFL)',
      '아이콘: Lucide — ISC License',
      '컴포넌트: React Aria Components — Apache License 2.0',
      'PDF: PDF.js — Apache License 2.0',
      'React, react-resizable-panels, TanStack Query, TanStack Virtual, zustand, Zod, Electron, better-sqlite3 — MIT License',
    ],
  },
  /** The work line (jobs/lane.ts): a job dropped before it ran, as the app quits. A stopped job reports nothing, so it is never shown. */
  jobs: { cancelled: '작업을 멈췄습니다.' },
  /** The duplicate question when no main window is left to hang the sheet on (jobs/duplicate-asker.ts, spec 3.4). */
  duplicateQuestion: {
    message: '이미 라이브러리에 있는 파일입니다',
    detail: (file: string, title: string) => `${file}의 내용이 ‘${title}’ 자료와 완전히 같습니다. 어느\u00a0쪽을 골라도 원본\u00a0파일은 지우지 않습니다.`,
    add: '새\u00a0자료로 추가',
    skip: '건너뛰기',
    applyToRest: (n: number) => `남은 중복 파일 ${n}개에도 같은 선택 적용`,
  },
  /** before-quit while the work line runs (jobs/quit-guard.ts, spec 3.6): what is lost if the app quits now. */
  quitGuard: {
    import: { message: '가져오는 중입니다', detail: (n: number) => `끝내면 남은 ${n}개는 가져오지 않습니다.` },
    backup: { message: '백업을 만드는 중입니다', detail: '끝내면 만들던 백업은 남지 않습니다.' },
    restore: { message: '복원하는 중입니다', detail: '끝내면 만들던 라이브러리는 남지 않습니다.' },
    quit: '끝내기',
  },
  /** 백업 만들기… (jobs/backup-job.ts, ipc/backup.ts, spec 8): its folder panel, its folder's name, what it can fail with. */
  backup: {
    pickTitle: '백업 만들기',
    /** macOS shows no title on a sheet: the panel's one line says what the backup leaves out (spec 8.1). */
    pickMessage: '외부 연결 자료는 파일 없이 위치만 기록합니다.',
    pickButton: '여기에 만들기',
    /** The folder's name before its date and time: "Learn 백업 2026-10-30 2141". */
    folderPrefix: 'Learn 백업',
    inLibrary: '라이브러리 폴더 안에는 백업할 수 없습니다. 다른 폴더를 고르세요.',
    copyMismatch: '복사한 파일의 내용이 원래 자료와 달라 백업을 남기지 않았습니다. 다른 디스크나 폴더에 다시 만들어 보세요.',
    /** Under 백업을 만들지 못했습니다 when nothing more is known. */
    failed: '잠시 뒤에 다시 만들어 보세요. 계속 안 되면 다른 폴더를 고르세요.',
    revealMissing: '백업 폴더를 찾을 수 없습니다. 옮기거나 지웠는지 확인하세요.',
  },
  /** 백업에서 복원… (jobs/restore-job.ts, ipc/backup.ts, index.ts; spec 9): its two folder panels, its folder's name, its refusals. */
  restore: {
    pickBackupTitle: '백업에서 복원',
    /** macOS shows no title on a sheet: each panel's one line says what to pick. */
    pickBackupMessage: '복원할 백업 폴더를 고르세요.',
    pickBackupButton: '선택',
    pickParentTitle: '복원할 위치',
    pickParentMessage: '고른 폴더 안에 새 라이브러리 폴더를 만듭니다. 지금 라이브러리는 그대로 남습니다.',
    pickParentButton: '여기에 복원',
    /** The folder's name before its date and time: "Learn 복원 2026-10-31 2141". */
    folderPrefix: 'Learn 복원',
    inLibrary: '라이브러리 폴더 안에는 복원할 수 없습니다. 다른 폴더를 고르세요.',
    inBackup: '백업 폴더 안에는 복원할 수 없습니다. 다른 폴더를 고르세요.',
    /** Under 복원하지 못했습니다 when nothing more is known. */
    failed: '잠시 뒤에 다시 복원해 보세요. 계속 안 되면 다른 폴더를 고르세요.',
    revealMissing: '복원한 폴더를 찾을 수 없습니다. 옮기거나 지웠는지 확인하세요.',
    /** 전환 after the result sheet closed and could not be made: a native box over the main window, the cause under it. */
    switchFailed: '라이브러리를 전환하지 못했습니다',
    ok: '확인',
  },
  /** An IPC call from a window that may not make it (the settings window's channels, main-window-only channels). */
  callerRefused: '허용되지 않은 호출자입니다.',
  /** sessions:image for a message that has no picture, or whose session is gone. */
  imageMissing: '그림을 찾을 수 없습니다.',
  /** The fake translation engine E2E runs on (translation/fake.ts): a table of the recorded sentences, and a mark for any other. */
  fakeTranslation: {
    pairs: [
      ['Attention is all you need.', '주의가 필요한 전부입니다.'],
      ['The dominant sequence transduction models are based on complex recurrent neural networks.', '지배적 서열 변환 모델은 복잡한 순환 신경망을 기반으로 합니다.'],
      ['We propose a new simple network architecture.', '우리는 새롭고 간단한 네트워크 아키텍처를 제안합니다.'],
      ['It is based solely on attention mechanisms.', '이는 주의 메커니즘에만 기반을 두고 있습니다.'],
    ],
    unknownPrefix: '번역: ',
  },
  /** The tutor: a page as its tool envelope and its saved sources label it (n is the 1-based page number). */
  tutor: {
    pageLabel: (n: number) => `${n}쪽`,
    /** A paragraph's cite and a passage's label: page and paragraph are one unit (U+00A0), as is the video's own screen. */
    paragraphLabel: (page1: number, para1: number) => `${page1}쪽\u00a0¶${para1}`,
    regionLabel: (page1: number) => `${page1}쪽 영역`,
    frameLabel: (clock: string) => `지금\u00a0화면 · ${clock}`,
    cuesLabel: (a: string, b: string) => (a === b ? a : `${a}–${b}`),
  },
} as const;
