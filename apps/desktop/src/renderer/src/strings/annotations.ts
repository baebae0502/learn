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
    /** Read once, assertively, when the state turns to failed. */
    announceFailed: '필기를 저장하지 못했습니다',
    panelTitle: '필기를 저장하지 못했습니다',
    cause: {
      diskFull: '디스크\u00a0공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.',
      readOnly: '라이브러리 폴더에 쓸 수 없습니다. 폴더 권한을 확인한 뒤 다시 시도하세요.',
      other: '잠시 뒤 다시 시도하세요.',
    },
    kept: (n: number) => `저장하지 못한 필기\u00a0${n}개는 이\u00a0창을 닫기 전까지 남아 있습니다.`,
    export: '임시\u00a0내보내기…',
    retry: '다시 시도',
    exportFailed: '저장하지 못한 필기를 내보내지 못했습니다',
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
} as const;
