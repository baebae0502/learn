// The organize screens' copy (spec 3, 4). 합니다체; the scope names are design-spec 6 "트리" (특수 보기).
import { euroRo, iGa } from './josa';

export const organize = {
  scopes: {
    recent: '최근 연 자료',
    unfiled: '미분류',
    duplicates: '중복 항목',
    trash: '휴지통',
  },
  /** Between the names of a collection's path, in the toolbar title's tooltip: "분자생물학 › 6장 · 신호 전달". */
  pathSeparator: ' › ',
  sidebar: {
    /** The tree's accessible name (the special views and the collections are one tree). */
    tree: '라이브러리와 컬렉션',
    collections: '컬렉션',
    /** What a new collection starts as and an empty name falls back to (Finder's new folder). */
    newName: '새\u00a0컬렉션',
    newTip: '새\u00a0컬렉션',
    /** The "+" while the reader shows: 새 컬렉션 is a library command (its disabled reason). */
    newInReader: '라이브러리로 돌아가면 만들 수 있습니다',
    emptyHint: '컬렉션이 없습니다. 자료를 묶으려면 새\u00a0컬렉션을 만드세요.',
    nameLabel: '컬렉션 이름',
    nameTooLong: '컬렉션 이름은 200자까지 쓸 수 있습니다.',
  },
  /** The table body and the item panel while a view has nothing in it (spec 3.6). */
  empty: {
    collectionTitle: '이\u00a0컬렉션은 비어 있습니다',
    collectionBody: (name: string) => `다른\u00a0컬렉션의 자료를 사이드바의 ‘${name}’\u2060${euroRo(name)} 끌어\u00a0놓거나, 파일을 바로 이\u00a0컬렉션으로 가져오세요.`,
    collectionMeta: (made: string) => `자료 0개\u00a0· ${made} 만듦`, // drawn in the item panel: its stats line's U+00A0 (design-spec 9)
    recent: '최근 30일 안에 연 자료가 없습니다',
    unfiled: '모든\u00a0자료가 컬렉션에 들어 있습니다',
    duplicates: '중복된 자료가 없습니다',
  },
  /** The tag selector and what comes of tags (spec 4, 5.1). 합니다체; "이 보기", "모든 태그" bound with U+00A0. */
  tags: {
    heading: '태그',
    /** The chip group's name (a toolbar of toggle chips). */
    listLabel: '태그 목록',
    /** The "…" button's name (its tooltip) and the menu's captions. */
    moreLabel: '태그 표시',
    show: '표시',
    showView: '현재 보기의 태그만',
    showAll: '모든\u00a0태그',
    sort: '정렬',
    sortName: '이름순',
    sortCount: '많이 쓴 순',
    filterLabel: '태그 필터',
    filterPlaceholder: '태그 필터',
    /** In the cloud: the filter field matches no tag / the view has no tagged item. */
    noMatch: '일치하는 태그가 없습니다',
    noneInView: '이\u00a0보기에는 태그가 없습니다',
    /** Read after a dim chip's name: it has no item in the view shown. */
    notInView: '이\u00a0보기에 없음',
    nameLabel: '태그 이름',
    nameTooLong: '태그 이름은 200자까지 쓸 수 있습니다.',
    removeLabel: (name: string) => `‘${name}’ 태그 떼기`,
    /** The table row's description (spec 5.1): the coloured tags, the way the dots show them. */
    description: (names: string) => `태그: ${names}`, // the names joined by descriptionSeparator
    descriptionSeparator: ', ',
    /** The palette's row for a colour key: the slot and the tag that holds it. */
    paletteName: (slot: number, name: string) => `색 태그 ${slot} · ${name}`,
    /** A colour key pressed with no tag at its slot (spec 4.2). */
    noSlot: (slot: number) => `색 태그 ${slot}${iGa(slot)} 없습니다. 태그의 컨텍스트 메뉴에서 색을 지정하세요.`,
    /** Renaming a tag to another's name (spec 4.1): the sheet. */
    mergeMessage: (existing: string) => `‘${existing}’ 태그가 이미 있습니다. 두 태그를 합치겠습니까?`,
    mergeDetail: (from: string, into: string) => `‘${from}’ 태그의 자료는 ‘${into}’\u2060${euroRo(into)} 옮겨지고, ‘${from}’ 태그는 없어집니다.`,
    mergeConfirm: '합치기',
    /** 태그 삭제… (spec 4.1): the sheet; there is no undo. */
    deleteMessage: (name: string) => `‘${name}’ 태그를 삭제하겠습니까?`,
    deleteDetail: (items: number) => (items > 0 ? `자료 ${items}개에서 떼어집니다.` : '붙어 있는 자료가 없습니다.'),
    deleteConfirm: '삭제',
    /** The table body when the chosen tags leave no item and nothing is typed in the search (spec 3.6). */
    filterEmpty: '고른 태그를 모두 가진 자료가 없습니다',
    /**
     * Under it: how many tags were chosen, and which when there are few ("태그 N개" never breaks across lines; the names are a
     * spaced list that can wrap, so U+00A0 before each "·" keeps any "·" from starting a line: design-spec 9).
     */
    filterEmptyBody: (count: number, names: string) => `고른 태그\u00a0${count}개${names === '' ? '' : `(${names})`}로 거른 결과입니다.`,
    filterEmptySeparator: '\u00a0· ',
  },
  /** The item panel's 태그 and 컬렉션 sections, what several items have in common, and 컬렉션에 추가 ▾ (M5 spec 6.1, 6.2). */
  panel: {
    tags: {
      title: '태그',
      commonTitle: '공통 태그',
      /** The chips' group name for a screen reader. */
      group: '붙은 태그',
      add: '태그 추가',
      addAll: '모두에 태그 추가',
      /** The add field's placeholder. */
      field: '태그 이름',
      suggestions: '태그 제안',
      /** Under the field while the typed name is no tag yet: what ↩ will do. */
      create: (name: string) => `↩ 새 태그 ‘${name}’ 만들기`,
      tooLong: '태그 이름은 200자까지 쓸 수 있습니다.',
      noCommon: '고른 자료에 함께 붙은 태그가 없습니다.',
    },
    collections: {
      title: '컬렉션',
      none: '컬렉션에 없음',
      noCommon: '고른 자료가 함께 든 컬렉션이 없습니다.',
    },
    addToCollection: '컬렉션에 추가',
    newCollection: '새 컬렉션',
    /** The undo toast of 이 컬렉션에서 빼기 (spec 9.2): `n` items, however many memberships went. */
    removed: (collection: string, n: number) => `‘${collection}’\u2060에서 자료 ${n}개를 뺐습니다.`,
    /** m-6: a 이 컬렉션에서 빼기 refused part-way — what went before it, with 실행 취소 in the error toast. */
    removedPart: (collection: string, n: number) => `‘${collection}’\u2060에서 자료 ${n}개만 뺐습니다.`,
  },
  /** 중복 정리 (M6 spec 5): the table's mark on the row that stays, and the toast (with 실행 취소). */
  duplicates: {
    kept: '남김',
    keptTitle: '모두 정리하면 이\u00a0자료가 남습니다(필기가 있는 자료, 없으면 가장 먼저 가져온 자료)',
    done: (n: number) => `중복 항목 ${n}개를 휴지통으로 옮겼습니다`,
    /** Copies the clean-up left because they hold notes of their own: none with notes is ever trashed. The body of the result toast, or the info toast alone when nothing moved. */
    spared: (n: number) => `필기가 있는 중복 항목 ${n}개는 그대로 두었습니다.`,
    /** The tail of such a copy's row in 중복 항목: why its group stays. */
    sparedMark: '필기 있음',
    sparedTitle: '필기가 있어 정리해도 휴지통으로 옮기지 않습니다. 필요 없으면 직접 휴지통으로 옮기세요.',
  },
  /** Drag and drop (spec 8.2): the badge on the drag image, its plain-text form for other apps, and the move toast (sentence as the spec has it). */
  dnd: {
    badge: (n: number) => `자료 ${n}개`,
    plain: (n: number) => `자료 ${n}개`,
    moved: (n: number, target: string) => `자료 ${n}개를 ‘${target}’\u2060${euroRo(target)} 옮겼습니다.`,
  },
} as const;
