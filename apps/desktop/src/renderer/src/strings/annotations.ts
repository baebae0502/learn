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
  said: { picked: '줄을 골랐습니다', noTextInView: '화면에 고를 글이 없습니다', highlighted: '하이라이트했습니다', underlined: '밑줄을 그었습니다' },
} as const;
