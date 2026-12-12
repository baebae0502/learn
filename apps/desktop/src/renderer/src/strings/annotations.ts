// The annotation tools' words (spec 17: 합니다체; the short compounds "필기 색" and "필기 도구" are bound with U+00A0 as strings.test.ts asks).
export const annotations = {
  /** The tool group's accessible name, and the folded button's name and tooltip. */
  toolsGroup: '필기 도구',
  folded: '필기',
  /** The colour button's tooltip: the name, then the colour in force. */
  colorTip: (colorName: string) => `필기 색 · ${colorName}`,
  colorMenu: '필기 색',
  sizeMenu: '굵기',
  sizes: { 1: '가늘게', 2: '보통', 3: '굵게' },
  /** After a pressed tool's keys in its tooltip. */
  pressAgain: '다시 누르면 선택 도구로',
  /** The select row of the folded menu. */
  select: '선택',
  /** Said politely to a screen reader (the stage's live region) as the keyboard picks and marks. */
  said: { picked: '줄을 골랐습니다', noTextInView: '화면에 고를 글이 없습니다', highlighted: '하이라이트했습니다', underlined: '밑줄을 그었습니다', noteSaved: '노트를 저장했습니다' },
  /** The save-state chip (spec 7.7) and its failure pop-over (spec 17); the sheet over a quit with unsaved annotations (spec 7.8). */
  save: {
    saving: '저장하는 중',
    saved: '저장됨',
    failed: '저장하지 못함',
    tipSaving: '필기를 저장하는 중입니다',
    tipSaved: (time: string) => `필기를 모두 저장했습니다 · ${time}`,
    tipFailed: '필기를 저장하지 못했습니다 — 누르면 다시 시도할 수 있습니다',
    /** The trashed tab's chip: a retry cannot work while the item is in the trash, so the tip promises none. */
    tipTrashed: '필기를 저장하지 못했습니다 — 자료가 휴지통에 있습니다',
    /** The trashed pop-over's primary button: the notice's own 복원, which sends the set-aside changes again. */
    restore: '복원',
    /** Read once, assertively, when the state turns to failed. */
    announceFailed: '필기를 저장하지 못했습니다',
    panelTitle: '필기를 저장하지 못했습니다',
    cause: {
      diskFull: '디스크\u00a0공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.',
      readOnly: '라이브러리 폴더에 쓸 수 없습니다. 폴더 권한을 확인한 뒤 다시 시도하세요.',
      other: '잠시 뒤 다시 시도하세요.',
      /** Main refused the change for good (a bad request): it is set aside, so nothing after it waits for it. */
      refused: '저장할 수 없는 필기입니다. 임시로 내보내 두면 파일에서 내용을 확인할 수 있습니다.',
      /** The tab's item is in the trash, where nothing is saved. */
      trashed: '이\u00a0자료가 휴지통에 있어 저장할 수 없습니다. 복원하면 다시 저장합니다.',
    },
    kept: (n: number) => `저장하지 못한 필기\u00a0${n}개는 이\u00a0창을 닫기 전까지 남아 있습니다.`,
    export: '임시\u00a0내보내기…',
    retry: '다시 시도',
    exportFailed: '저장하지 못한 필기를 내보내지 못했습니다',
  },
  /** 필기 내보내기… (spec 12.1): the toasts. `none` is main's NOT_FOUND message before any panel, word for word (strings.test). */
  exportNotes: {
    saved: '필기를 내보냈습니다',
    failed: '필기를 내보내지 못했습니다',
    none: '내보낼 필기가 없습니다',
    /** The file name's tail: "<제목> 필기.md" (main's panel says the same). */
    nameTail: '필기',
    failedBody: '내보내는 중에 문제가 생겼습니다. 잠시 뒤에 다시 내보내 보세요.',
  },
  unsavedSheet: {
    title: (n: number) => `필기\u00a0${n}개를 저장하지 못했습니다`,
    body: '끝내면 저장하지 못한 필기를 잃습니다. 임시로 내보내 두면 파일에서 내용을 확인할 수 있습니다.',
    quit: '끝내기',
    cancel: '취소',
    export: '임시\u00a0내보내기…',
  },

  /** The pop-over of an annotation (spec 6.5, 17): the colour group, the note field's name and its placeholders, the count past 3,800, the delete button. */
  popover: {
    label: '필기',
    /** The dialog's name is its mark's type (carry-over 13). */
    labels: { highlight: '하이라이트', underline: '밑줄', note: '노트', ink: '펜' },
    colors: '필기\u00a0색',
    noteField: '노트',
    /** A highlight's or underline's field asks for a note; a note's own field is the note. */
    placeholder: { mark: '노트 추가', note: '노트' },
    count: (n: number, max: number) => `${n.toLocaleString('en-US')}/${max.toLocaleString('en-US')}`,
    delete: '필기 삭제',
    /** The note changed elsewhere while it is being typed here: the newer text is shown, and one button takes it. */
    newer: '다른\u00a0곳에서 바뀐 글',
    takeNewer: '이\u00a0글로 바꾸기',
  },

  /** The reader sidebar's 필기 pane (spec 8, 17): the segment, the head, the page heads, the rows and the empty states. */
  pane: {
    segment: '필기',
    /** The list's accessible name. */
    list: '필기',
    kindButton: '종류로 거르기',
    kindAll: '모든\u00a0종류',
    /** The kinds of the 종류 ▾ menu: the four of 필기, and past a separator the check questions (spec 13.8 — shown while there are some). */
    kinds: { highlight: '하이라이트', underline: '밑줄', note: '노트', ink: '펜', check: '확인\u00a0문제' },
    colorsGroup: '색으로 거르기',
    /** Why the colour dots are off under the kind 확인 문제 (spec 17): a check question has no colour. */
    colorsOff: '확인\u00a0문제에는 색이 없습니다',
    /** The count at the head's end: "필기 12개", and "5개 / 12개" while a filter is on. */
    count: (n: number) => `필기\u00a0${n.toLocaleString('en-US')}개`,
    /** The count under the kind 확인 문제: the check questions, which "필기 N개" leaves out. */
    checkCount: (n: number) => `확인\u00a0문제\u00a0${n.toLocaleString('en-US')}개`,
    countFiltered: (shown: number, total: number) => `${shown.toLocaleString('en-US')}개\u00a0/\u00a0${total.toLocaleString('en-US')}개`,
    pageHead: (pageIndex: number) => `${pageIndex + 1}쪽`,
    /** A page's pen strokes are one row. */
    strokes: (n: number) => `펜\u00a0필기\u00a0${n}획`,
    /** Read before a row's words (hidden on screen, the row's name is its content: the icon says the kind to the eye). */
    rowKind: (kind: string) => `${kind}, `,
    /** A highlight or underline with no quoted text and no note. */
    noText: '인용한 글이 없습니다',
    /** The tooltip and the description of the row of a note saved from a tutor proposal (spec 13.7, 17). */
    fromTutor: '튜터 제안에서 저장한 노트',
    emptyTitle: '필기가 없습니다',
    emptyText: '본문을 골라 하이라이트하거나 도구 막대의 노트와 펜으로 필기하세요.',
    noneTitle: '맞는 필기가 없습니다',
    clearFilter: '거름 지우기',
  },
  /**
   * A check question's row (spec 13.8, 17) in the 필기 and the 시간 메모 panes, and the folded answer it shares with the proposal card (13.5): the tail,
   * the fold's two words, and the answer under it.
   */
  card: {
    tail: '확인\u00a0문제',
    show: '정답 보기',
    hide: '정답 가리기',
    answer: (a: string) => `정답 · ${a}`,
  },
  /** The time memos (spec 9, 17): the toolbar button, the 시간 메모 pane of the video's sidebar, its rows and the scrubber's dots. */
  /** A still frame kept as a card and drawn on (spec 10). */
  frame: {
    /** The one line over the stage for three seconds when the frame could not be kept (10.2). */
    failed: '이\u00a0화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요.',
    /** A stroke the card has no room for: 200 strokes, or 16,000 points. */
    full: '이\u00a0메모에는 획을 더 남길 수 없습니다',
    /** The drawing bar's name for a screen reader, and its words (10.3): the clock is given, nothing follows it. */
    bar: '정지\u00a0화면 그리기',
    drawing: (clock: string) => `정지\u00a0화면 · ${clock} · 그리는 중`,
    write: '메모\u00a0쓰기',
    done: '완료',
    doneTip: '그리기 끝내기',
    writeTip: '카드의 글로 가기',
    /** A card row's empty words (10.5) and its thumbnail's names. */
    placeholder: '메모\u00a0쓰기',
    thumb: (clock: string) => `정지\u00a0화면 · ${clock}`,
    thumbFailed: '그림을 불러오지 못했습니다',
  },
  memos: {
    button: '시간\u00a0메모',
    segment: '시간\u00a0메모',
    list: '시간\u00a0메모',
    count: (n: number) => `메모\u00a0${n.toLocaleString('en-US')}개`,
    /** The draft's placeholder: the clock, then the request. */
    draftPlaceholder: (clock: string) => `${clock} · 메모를 쓰세요`,
    draftName: '새\u00a0메모',
    colorButton: '메모\u00a0색',
    editButton: '메모 편집',
    /** The text field of a row being edited. */
    fieldName: '메모',
    emptyTitle: '시간\u00a0메모가 없습니다',
    /** `keys`: the platform's label of 현재 시간에 메모's key (⇧⌘M on a Mac, Ctrl+Shift+M elsewhere). The button under it is that command's own label. */
    emptyText: (keys: string) => `재생하다가 ${keys}을 누르면 그\u00a0시간에 메모를 남길 수 있습니다.`,
    /** A card's tail after its clock (Task 18 draws card rows; the dots' tip names them already). */
    frameTail: '정지\u00a0화면',
    /** The dots' name for a screen reader. */
    dots: '메모\u00a0점',
    /** The clock, then the memo's first line. */
    tip: (clock: string, text: string) => `${clock} · ${text}`,
    tipFrame: (clock: string, text: string) => (text === '' ? `${clock} · 정지\u00a0화면` : `${clock} · 정지\u00a0화면 · ${text}`),
  },
} as const;
