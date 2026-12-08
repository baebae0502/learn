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
