// The item panel (spec §5, design-spec 2.5). 합니다체; U+00A0 binds a number and its unit, a kind and its count, so the
// stats line breaks only at its middots (design-spec 4). SHA-256 is named in the file section only (design-spec 9
// 기술 값; strings.test.ts allows exactly fileSha and copySha).
export const inspector = {
  /** The right slot's name in both views (R22): the panel and its resize handle, as 사이드바 names the left one. */
  panel: '오른쪽 패널',
  loading: '불러오는 중…',
  detailFailed: '자료 정보를 불러오지 못했습니다',
  /** Under detailFailed: no internal code, the retry is the next action. */
  detailFailedBody: '잠시 뒤 다시 시도해 주세요.',
  /** The head's kind line: "PDF · 68쪽" (the duration comes from format.ts formatDuration). */
  pages: (n: number) => `${n}쪽`,
  /** An image's kind line: "이미지 · 4032 × 3024", the kind alone while its size is unknown. */
  imageKind: (width: number | undefined, height: number | undefined) => (width === undefined || height === undefined ? '이미지' : `이미지\u00a0· ${width}\u00a0×\u00a0${height}`),
  /** Nothing selected (library.html?state=none); reading progress joins the sentence in M7. */
  noneTitle: '선택한 자료 없음',
  noneBody: '표에서 자료를 고르면 정보가 여기에 보입니다.',
  /** "내 라이브러리 · 자료 48개(PDF 35 · 동영상 13) · 1.9 GB"; `kinds` and `size` arrive bound (summary.ts). */
  stats: (scope: string, count: number, kinds: string, size: string, collections = '') => `${scope}\u00a0· 자료 ${count}개(${kinds})${collections}\u00a0· ${size}`,
  /** A view with no items yet (a new collection): no kinds, no size. */
  statsNone: (scope: string, collections = '') => `${scope}\u00a0· 자료 0개${collections}`,
  /** The trash view's part for its trashed collections, after the items: "휴지통 · 자료 3개(…) · 컬렉션 1개 · 4.5 MB". */
  statsCollections: (n: number) => `\u00a0· 컬렉션 ${n}개`,
  kindCount: (kind: string, n: number) => `${kind} ${n}`,
  kindItems: (kind: string, n: number) => `${kind} ${n}개`,
  total: (size: string) => `합계 ${size}`,
  /** Several selected (library.html?state=multi): the title and the "외 N개" line under the first eight titles. */
  multiTitle: (n: number) => `자료 ${n}개 선택`,
  more: (n: number) => `외 ${n}개`,
  sections: { matches: '본문\u00a0일치', reading: '읽기', info: '정보', file: '파일' },
  /** 본문 일치 (M7c spec 5.8, 11): the pages of a PDF whose body has the quick search's words, each with a marked snippet. */
  matches: {
    /** The head's count, in the app's count grammar, so it is not read as a page ("12쪽"): "쪽 34개". */
    count: (n: number) => `쪽\u00a0${n}개`,
    /** A row's page: "12쪽". */
    page: (n: number) => `${n}쪽`,
    /** The pages past the twenty shown: "외 14쪽". */
    more: (n: number) => `외 ${n}쪽`,
    /** A video's head count: sentences, not pages ("문장 34개"; two tracks matching at one time are two sentences). */
    cueCount: (n: number) => `문장\u00a0${n}개`,
    /** The sentences past the twenty shown: "외 14문장". */
    moreCues: (n: number) => `외 ${n}문장`,
    /** A time row's label: "18:20", with the track's name when the video has several ("18:14 · 한국어"). */
    time: (clock: string, track?: string | null) => (track ? `${clock}\u00a0· ${track}` : clock),
    /** A time row's name: its label and the snippet's text. */
    timeRowName: (label: string, snippet: string) => `${label}, ${snippet}`,
    /** The head's count of notes ("필기 2개"), said after the pages' or sentences': "쪽 3개 · 필기 2개". */
    noteCount: (n: number) => `필기\u00a0${n}개`,
    /** The notes past the twenty shown, after the pages' line ("외 14쪽 · 필기 2개") or alone ("외 필기 2개"). */
    moreNotes: (n: number) => `필기\u00a0${n}개`,
    moreOnlyNotes: (n: number) => `외 필기\u00a0${n}개`,
    /** What a note row calls what it matched, under its place: a PDF's notes, a memo, a frame card (spec 11.3). */
    noteKind: { pdf: '필기', memo: '메모', frame: '정지\u00a0화면' },
    /** A note row's name: its place and kind, then the snippet's text ("42쪽 · 필기, ..."). */
    noteRowName: (label: string, kind: string, snippet: string) => `${label} · ${kind}, ${snippet}`,
    searching: '찾는 중…',
    /** A row's name: its page and the snippet's text (the typeahead's text too). */
    rowName: (page: number, snippet: string) => `${page}쪽, ${snippet}`,
  },
  /** Where a PDF's body index stands (M7c spec 5.8, 11): the file section's 본문 검색 line and the 본문 일치 section. */
  bodyText: {
    label: '본문 검색',
    pending: '본문을 색인하는 중입니다.',
    empty: '글자를 찾지 못했습니다. 스캔한 PDF일 수 있습니다.',
    failed: {
      locked: '암호로 보호된 PDF라 본문을 색인하지 않았습니다.',
      damaged: '파일 내용이 손상되어 본문을 색인하지 못했습니다.',
      'too-large': '파일이 너무 커서 본문을 색인하지 않았습니다.',
      'gave-up': '본문을 색인하지 못했습니다. 파일이 복잡하거나 손상되었을 수 있습니다.',
    },
    /** A done index that stopped at a limit: the pages it holds ("앞 5,000쪽까지"). */
    truncated: (pages: number) => `앞 ${pages.toLocaleString('ko-KR')}쪽까지 색인했습니다.`,
  },
  /** 읽기 section's line: where reading stopped; number and unit, and the date's words, bind with U+00A0 (design-spec 9). */
  reading: {
    stoppedAtPage: (page: number, pages: number | undefined) => `${pages === undefined ? `${page}` : `${page}\u00a0/\u00a0${pages}`}쪽에서\u00a0멈춤`,
    stoppedAtTime: (time: string) => `${time}에서\u00a0멈춤`,
    /** An image has no place to stop at: it was opened, on this day. */
    viewed: (date: string) => `열어\u00a0봄\u00a0· ${date}`,
    line: (where: string, date: string) => `${where}\u00a0· ${date}`,
  },
  fields: {
    creators: '저자',
    date: '날짜',
    /** A date that is a year only reads as one (spec §5.3 "연도만 있으면 연도"). */
    year: '연도',
    publisher: '출판사',
    duration: '길이',
    language: '언어',
    url: 'URL',
    abstract: '초록',
    extra: '메모',
    createdAt: '추가일',
    updatedAt: '수정일',
  },
  roles: { author: '저자', editor: '편집자', lecturer: '강연자', other: '기타' },
  /** A creator who is not an author: "윤재하 (편집자)". */
  creatorWithRole: (name: string, role: string) => `${name} (${role})`,
  monthDate: (y: number, m: number) => `${y}. ${m}.`,
  dayDate: (y: number, m: number, d: number) => `${y}. ${m}. ${d}.`,
  /** No info at all yet: what writing it gives (the pencil beside 정보 is the way). */
  noInfo: '저자와 연도를 적어 두면 표에서 정렬하고 찾을\u00a0수 있습니다.',
  showMore: '더 보기',
  showLess: '접기',
  file: { storage: '보관', size: '크기', originalName: '원래 이름', location: '위치', subtitles: '자막' },
  /** The 자막 line's parts (spec 6.8): the middot stays with the name before it, and "외 N개" with its number (subtitleLine). */
  subtitleSeparator: '\u00a0· ',
  subtitleMore: (n: number) => `\u00a0외\u00a0${n}개`,
  /** 보관 values (design-spec 9: "관리형" → "사본"). */
  storage: { managed: '사본 · 라이브러리 안', linked: '외부 연결' },
  fileSha: 'SHA-256',
  copySha: '전체 SHA-256 복사',
  /** The copy button's tooltip for 1.5 s after a copy (spec §5.3: no toast). */
  copied: '복사했습니다',
  copyFailedTitle: '복사하지 못했습니다',
  copyFailedBody: '클립보드에 쓸 수 없습니다. 창을 한 번 누른 뒤 다시 복사하세요.',
  /** 다른 앱에서 고친 수정본 (M6 spec 6): the 파일 section's card, only while there is one. */
  editedCopies: {
    head: (n: number) => `다른\u00a0앱에서 고친 수정본 ${n}개`,
    importNew: '새\u00a0자료로 가져오기',
    /** Why 새 자료로 가져오기 is off for a copy already put in the queue (until that import is done). */
    importing: '가져오는 중입니다',
  },
  /** 정보 편집 (spec §5.3). A field's footnote: the cause, then what to write (design-spec 9). */
  editor: {
    form: '정보 편집',
    title: '제목',
    creators: '저자',
    creatorName: (n: number) => `저자 ${n} 이름`,
    creatorRole: (n: number) => `저자 ${n} 역할`,
    creatorUp: (n: number) => `저자 ${n} 위로`,
    creatorDown: (n: number) => `저자 ${n} 아래로`,
    /** Why an arrow is dimmed (the first author cannot move up, the last cannot move down). */
    creatorFirst: '첫 번째 저자입니다',
    creatorLast: '마지막 저자입니다',
    creatorRemove: (n: number) => `저자 ${n} 지우기`,
    addCreator: '저자 추가',
    date: '날짜',
    datePlaceholder: '2024-03-15',
    publisher: '출판사',
    language: '언어',
    languagePlaceholder: '한국어',
    url: 'URL',
    urlPlaceholder: 'https://',
    abstract: '초록',
    extra: '메모',
    save: '저장',
    discard: '버리기',
    /** Above the form when something tried to leave it with a field still marked (spec §5.3). */
    unsaved: '저장하지 못한 변경이 있습니다. 표시한 칸을 고치거나 변경을 버리세요.',
    saveFailed: '정보를 저장하지 못했습니다',
    errors: {
      titleEmpty: '제목은 비워 둘 수 없습니다. 자료를 알아볼 이름을 적으세요.',
      titleLong: '제목은 500자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
      nameLong: '이름은 200자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
      date: '날짜는 2024, 2024-03, 2024-03-15처럼 적어 주세요.',
      publisherLong: '출판사는 500자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
      languageLong: '언어는 35자까지 쓸 수 있습니다. 한국어나 ko처럼 짧게 적으세요.',
      url: 'http:// 또는 https://로 시작하는 주소를 적어 주세요.',
      urlLong: 'URL은 2048자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
      abstractLong: '초록은 10,000자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
      extraLong: '메모는 10,000자까지 쓸 수 있습니다. 줄여서 다시 적으세요.',
    },
  },
} as const;
