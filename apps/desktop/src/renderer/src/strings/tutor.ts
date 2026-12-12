// The tutor's copy (spec 13: 합니다체; U+00A0 binds a determiner to its noun, a kind to its count, "Claude Code" and "이 Mac" into one
// piece). T1a has one real agent and one company: the card says Claude Code and Anthropic, as the approved mockup does.
// Rows join this file with the task that draws them: the mode segment, the consent card, the off state, the agent chooser, the
// conversation (Task 17: the empty session, the chips, the sent-scope line and list, the lines under an answer, 최신으로), the
// composer with its agent button and menu (Task 18), the passage attached to a question, what a failed turn, an answer with
// unverified cites and a PDF without readable text say, and the session list.
import { SPIKE_FACTS, TUTOR_LIMITS, type AgentId } from '@learn/domain';
import { eulReul, euroRo, iGa, waGwa } from './josa';

/** A run of pages as the chips write it: "42" or "41–42" (1-based). */
const pages = (from: number, to: number): string => (from === to ? `${from}` : `${from}–${to}`);

const citeKeyRemoved = (key: string): string => `${key}\u00a0자료는 이\u00a0세션에서 뺐습니다`;
const citeKeyTrashed = (key: string): string => `${key}\u00a0자료는 휴지통에 있습니다`;
const citeKeyPurged = (key: string): string => `${key}\u00a0자료는 삭제되었습니다`;

const AGENT_NAMES: Readonly<Record<AgentId, string>> = { claude: 'Claude Code', fake: '가짜 에이전트' };

/** An agent's name with 이/가 after it ("Claude Code가", "가짜 에이전트가"). */
const subject = (agent: string): string => `${agent}${iGa(agent)}`;

/** Pages as a list says them: "57쪽", "57쪽과 61쪽", "2쪽, 3쪽과 9쪽" (1-based). */
function pageList(pages: readonly number[]): string {
  const words = pages.map((p) => `${p}쪽`);
  if (words.length < 2) return words[0] ?? '';
  const before = words.slice(0, -1).join(', ');
  return `${before}${waGwa(before)} ${words.at(-1)!}`;
}

/** The "Learn 전용 설정" line: its second sentence only while the spike found the separate login, its third while it found the records. */
export const consentConfigText = (facts: { separateLogin: boolean; historyLine: boolean }): string =>
  [
    '에이전트는 평소 설정과 따로, Learn\u00a0전용\u00a0설정\u00a0폴더를 씁니다.',
    ...(facts.separateLogin ? ['그래서 처음 한 번 따로 로그인해야 합니다.'] : []),
    ...(facts.historyLine ? ['에이전트도 대화 기록을 이 폴더에 남깁니다.'] : []),
  ].join(' ');

export const tutor = {
  /** The reader's right panel: the segment that picks 정보 or 튜터 (the panel's own name is also its toolbar toggle's). */
  mode: { label: '오른쪽 패널', info: '정보', tutor: '튜터' },
  consent: {
    region: '튜터 사용 동의',
    title: '튜터는 이 Mac의 에이전트로 답합니다',
    lead: `튜터는 이 Mac에 설치한 에이전트 프로그램 ${AGENT_NAMES.claude}로 답합니다. 질문은 Anthropic이 처리합니다. 사용량과 요금은 ${AGENT_NAMES.claude}에 로그인한 계정에서 나갑니다.`,
    sends: {
      title: '보내는 것',
      text: '지금 질문, 질문에 붙인 구간·문장·영역·화면, 이\u00a0세션의 앞선 대화, 세션\u00a0자료의 이름과 목차, 지금 보는 쪽이나 재생\u00a0위치와 그때의 자막, 튜터가 세션의 자료에서 찾아 읽은 쪽과 대본',
    },
    notSent: { title: '보내지 않는 것', text: '세션에 더하지 않은 자료와 라이브러리 전체는 보내지 않습니다. 영역과 동영상\u00a0화면은 붙이기를 누른 질문에만 보냅니다.' },
    /** Since M9b the agent may propose notes and check questions; the user decides what is saved (spec 13.9, N38 — the card's version stays 1). */
    tools: { title: '에이전트의 도구', text: '파일·셸·웹 도구를 끄고, Learn이 허락한 이\u00a0세션의 자료만 읽게 합니다. 노트와 확인\u00a0문제는 제안만 하고, 저장은 사용자가 고릅니다.' },
    config: { title: 'Learn 전용 설정', text: consentConfigText(SPIKE_FACTS) },
    login: { title: '로그인', text: '로그인 정보는 에이전트 프로그램이 직접 다룹니다. Learn은 이를 보거나 저장하지 않습니다.' },
    note: '질문마다 보낸 범위가 질문 아래에 표시됩니다.',
    later: '나중에',
    agree: '동의',
    agreeTip: '동의 — 카드에 포커스가 있으면 ↩',
  },
  off: {
    title: '튜터가 꺼져 있습니다',
    body: '튜터를 쓰려면 먼저 에이전트에 보내는 범위에 동의해야 합니다. 자료 읽기와 필기는 튜터 없이도 모두 쓸 수 있습니다.',
    turnOn: '튜터 켜기…',
  },
  /** The chooser (spec 8.7, approved mockup state 3): copy as the mockup's data and view code have it, U+00A0 binds included. */
  agents: {
    title: '에이전트 고르기',
    lead: '튜터는 이\u00a0Mac에 설치된 Claude\u00a0Code로 답합니다. 로그인은 Claude\u00a0Code에서 합니다.',
    groupLabel: '에이전트',
    flag: { ready: '준비됨', login: '로그인 필요', missing: '설치 안 됨', old: '지원하지 않는 버전', adapter: '연결\u00a0도구 필요' },
    description: {
      ready: '바로 쓸 수 있습니다.',
      adapter: 'Learn과 연결하는 도구를 설치해야 합니다. 터미널에서 아래 명령을 실행한 뒤 다시 확인하세요. 설치할 때 약\u00a0350\u00a0MB를 내려받습니다.',
      login: 'Learn 전용 설정으로 한 번 로그인해야 합니다. 터미널에서 아래 명령을 실행한 뒤 다시 확인하세요.',
      missing: '설치되어 있지 않습니다. 터미널에서 아래 명령으로 설치한 뒤 다시 찾기를 누르세요. 연결\u00a0도구는 설치할 때 약\u00a0350\u00a0MB를 내려받습니다.',
      old: (min: { cli: string; adapter: string }) => `Claude\u00a0Code\u00a0${min.cli} 이상과 연결\u00a0도구\u00a0${min.adapter} 이상이 필요합니다. 업데이트한 뒤 다시 확인하세요.`,
      lockdown: '이\u00a0버전은 꺼 둔 도구를 쓰려 했습니다. 업데이트한 뒤 다시 확인하세요.',
      fake: '정해 둔 답과 인용을 돌려줍니다.',
    },
    fakeBadge: '개발용',
    devGroup: '개발·데모 빌드에서만 보입니다',
    recheck: '다시 확인',
    recheckTip: (name: string) => `${name}의 상태를 다시 확인합니다`,
    copy: '명령 복사',
    copied: '복사했습니다',
    research: '다시 찾기',
    researchTip: '설치된 에이전트를 다시 찾습니다',
    searching: '에이전트를 찾는 중…',
    start: '시작',
    startWith: (name: string) => `${name}${euroRo(name)} 시작`,
    startTip: '↩',
    notReady: 'Claude Code가 준비되지 않았습니다 — 안내를 따른 뒤 다시 확인하세요',
    searchingTip: '에이전트를 찾는 중입니다',
    /** Not approved copy: the controller's ruling for a read that got no answer. */
    failedLine: '에이전트를 확인하지 못했습니다. 다시 찾기를 누르세요.',
    failedTip: '에이전트를 확인하지 못했습니다',
    fakeBand: '가짜 에이전트 · 정해 둔 답을 돌려줍니다(개발·데모 빌드)',
  },
  /** The panel head's 새 세션 (spec 8.2): disabled with its reason while the session has no question. */
  newSession: { label: '새\u00a0세션', empty: '지금 세션이 비어 있습니다' },
  /**
   * The new empty session (spec 8.2, 13): its title is the item's, over what the tutor can do with it — with readable body text, or
   * without (the reassurance only where it is true): no text at all, or a text Learn could not read (locked, damaged, given
   * up, too large).
   */
  empty: {
    readable: '이\u00a0자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙고, @로 다른\u00a0자료를 더할 수 있습니다. 답에는 근거가 된 쪽과 문단이 함께 표시됩니다.',
    noText: '이\u00a0자료에 대해 물어보세요. 튜터는 일반\u00a0지식으로 답하고, 답의 쪽은 확인되지 않습니다. @로 다른\u00a0자료를 더할 수 있습니다.',
    unread: '이\u00a0자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙지만, 답의 쪽은 확인되지 않습니다. @로 다른\u00a0자료를 더할 수 있습니다.',
    /** A video or an audio (M8b spec 14): with subtitles the answer's times are checked; without, the tutor answers from what it knows. */
    video: '이\u00a0동영상에 대해 물어보세요. 지금\u00a0화면을 붙여 물을 수 있고, 답에는 근거가 된 대본의 시간이 함께 표시됩니다. @로 다른\u00a0자료를 더할 수 있습니다.',
    audio: '이\u00a0오디오에 대해 물어보세요. 답에는 근거가 된 대본의 시간이 함께 표시됩니다. @로 다른\u00a0자료를 더할 수 있습니다.',
    videoNoSubtitles: '이\u00a0동영상에 대해 물어보세요. 자막이 없어 튜터는 일반\u00a0지식과 붙인\u00a0화면으로 답하고, 답의 시간은 확인되지 않습니다. @로 다른\u00a0자료를 더할 수 있습니다.',
    audioNoSubtitles: '이\u00a0오디오에 대해 물어보세요. 자막이 없어 튜터는 일반\u00a0지식으로 답하고, 답의 시간은 확인되지 않습니다. @로 다른\u00a0자료를 더할 수 있습니다.',
  },
  /** The line over the session when a video or an audio has no subtitles (spec 10.1, 14); asking is not held back. */
  noSubtitles: '자막이 없어 튜터가 대본을 읽을 수 없습니다. 자막\u00a0파일을 붙이면 대본을 읽고 시간을 인용합니다.',
  /** The line over the session when the PDF's body text cannot be read (spec 8.2, 13; mockup ?state=4&text=…). */
  noText: {
    empty: '이\u00a0PDF에서 글자를 찾지 못해 튜터가 쪽을 읽을 수 없습니다. 스캔한 PDF일 수 있습니다.',
    locked: '암호로 보호된 PDF라 튜터가 본문을 읽을 수 없습니다.',
    failed: '본문을 읽지 못해 튜터가 쪽을 인용할 수 없습니다.',
    large: '파일이 너무 커서 튜터가 본문을 읽을 수 없습니다.',
  },
  /** The conversation column (spec 8.3): its name, 최신으로, and what the hidden status says once at a turn's end. */
  conversation: { label: '대화', latest: '최신으로', received: '답을 받았습니다', stopped: '답을 중지했습니다' },
  /** Citation chips (spec 7, 8.3, 13; the approved "42쪽"). */
  cite: {
    page: (n: number) => `${n}쪽`,
    go: (n: number) => `${n}쪽으로 이동`,
    /** A paragraph chip (spec 7.7, 14): the page and its paragraph are one unit, so no line breaks between them. */
    para: (n: number, para: number) => `${n}쪽\u00a0¶${para}`,
    paraGo: (n: number, para: number) => `${n}쪽\u00a0문단\u00a0${para}${euroRo(para)} 이동`,
    /** In a session of several materials the tooltip names the material: "B · <제목> · 42쪽 문단 3으로 이동". */
    inMaterial: (key: string, title: string, go: string) => `${key} · ${title} · ${go}`,
    checking: '확인 중',
    checkingTip: '인용을 확인하는 중입니다',
    none: '출처 없음',
    noneTip: (n: number) => `확인되지 않은 인용 · 튜터가 ${n}쪽을 가리켰지만 이번 답에서 그\u00a0쪽을 읽지 않았습니다`,
    outsideTip: (n: number) => `확인되지 않은 인용 · ${n}쪽은 이\u00a0자료에 없습니다`,
    /** A ¶ chip whose paragraph the answer never read (spec 14): the paragraph is what was not read, not the page; the page and the paragraph are one unit. */
    noneParaTip: (page: number, para: number) => `확인되지 않은 인용 · 튜터가 가리킨 ${page}쪽\u00a0문단\u00a0${para}${eulReul(para)} 이번 답에서 읽지 않았습니다`,
    /** A ¶ past the page's paragraphs, and a page not divided into paragraphs yet (spec 14). */
    paraOutsideTip: (page: number, count: number) => `확인되지 않은 인용 · ${page}쪽에는 문단 ${count}개가 있습니다`,
    paraNoMarksTip: (page: number) => `확인되지 않은 인용 · ${page}쪽은 아직 문단으로 나뉘지 않았습니다`,
    /** A cite of a material that is not the session's, or that left it (spec 14): by its letter, which the materials row explains. */
    keyMissingTip: (key: string) => `확인되지 않은 인용 · 이\u00a0세션에 ${key}\u00a0자료가 없습니다`,
    keyRemovedTip: (key: string) => `확인되지 않은 인용 · ${citeKeyRemoved(key)}`,
    keyTrashedTip: (key: string) => `확인되지 않은 인용 · ${citeKeyTrashed(key)}`,
    keyPurgedTip: (key: string) => `확인되지 않은 인용 · ${citeKeyPurged(key)}`,
    /** The same reasons alone, for a cite that was verified in its own answer and whose material left the session since: nothing there is unverified. */
    keyRemoved: citeKeyRemoved,
    keyTrashed: citeKeyTrashed,
    keyPurged: citeKeyPurged,
    lostTip: '이\u00a0쪽이 있던 판본을 찾을 수 없습니다',
    /** A time chip (M8b spec 8.4, 14): the clock is formatted by the caller (formatClock); no particle follows it but 까지. */
    timeGo: (clock: string) => `${clock} 지점으로 이동`,
    timeNoneTip: (clock: string) => `확인되지 않은 인용 · 튜터가 가리킨 ${clock} 대본을 이번 답에서 읽지 않았습니다`,
    timeOutsideTip: (end: string) => `확인되지 않은 인용 · 이\u00a0자료는 ${end}까지입니다`,
    timeLostTip: '이\u00a0시간이 있던 판본을 찾을 수 없습니다',
  },
  /** The tool chips over an answer (spec 8.3, 13): what Learn's tools did in the turn; a status with its tooltip. */
  tools: {
    selection: '붙인 것 확인',
    selectionTip: '질문에 붙인 것과 위치를 확인했습니다',
    position: '위치 확인',
    positionTip: '사용자가 보던 쪽과 자료를 확인했습니다',
    outline: '목차 확인',
    outlineTip: '목차를 확인했습니다',
    read: (from: number, to: number) => `${pages(from, to)}쪽 읽음`,
    readTip: (from: number, to: number) => `${pages(from, to)}쪽 본문을 읽었습니다`,
    /** A session that has had several materials says whose pages (mockup ④: "B 자료의 1–2쪽 본문을 읽었습니다"). */
    readTipIn: (key: string, from: number, to: number) => `${key}\u00a0자료의 ${pages(from, to)}쪽 본문을 읽었습니다`,
    reading: (from: number, to: number) => `${pages(from, to)}쪽 읽는 중`,
    refused: '범위 밖 요청을 거절함',
    refusedTip: '이\u00a0대화의 범위 밖 자료를 읽으려 해 거절했습니다',
    unread: '쪽을 읽지 못함',
    unreadTip: '본문을 아직 읽을 수 없어 쪽을 돌려주지 못했습니다',
    /** A time material's transcript reads (K36): the range first, then what was read; clocks are the caller's. */
    transcript: (from: string, to: string) => `${from}–${to} 대본 읽음`,
    transcriptTip: (from: string, to: string) => `${from}–${to} 대본을 읽었습니다`,
    transcriptTipIn: (key: string, from: string, to: string) => `${key}\u00a0자료의 ${from}–${to} 대본을 읽었습니다`,
    transcriptReading: (from: string) => `${from}부터 대본 읽는 중`,
    noTranscript: '대본을 읽지 못함',
    noTranscriptTip: '이\u00a0자료에 자막이 없어 대본을 읽지 못했습니다',
    /** Any other failed read (a malformed call): the material may well have subtitles, so the tip names no cause of its own. */
    transcriptUnreadTip: '요청을 처리하지 못해 대본을 돌려주지 못했습니다',
    positionTimeTip: '사용자가 보거나 듣던 시간과 자료를 확인했습니다',
    outlineTimeTip: '이\u00a0자료에는 목차가 없습니다',
    /** search_materials (spec 8.6, 14): the query as the tutor wrote it, in single quotes. */
    search: (query: string, places: number) => `‘${query}’ 찾음 · ${places}곳`,
    searchTip: (query: string, places: number) => `세션의 자료에서 ‘${query}’\u2060${eulReul(query)} 찾아 ${places}곳을 보았습니다`,
    searching: (query: string) => `‘${query}’ 찾는 중`,
    searchNone: (query: string) => `‘${query}’ 찾은 곳 없음`,
    searchLimit: '찾기 한도에 닿음',
    searchLimitTip: `이번 질문에서 찾기는 ${TUTOR_LIMITS.searchesPerTurn}번까지입니다`,
    /** propose refused (spec 13.5 끝, P-9): a place this answer had not read, and the answer's budget of proposals. */
    proposeRefused: '제안을 받지 않음',
    proposeRefusedTip: '튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다',
    proposeLimit: '제안 한도에 닿음',
    proposeLimitTip: `답 하나에 제안은 ${TUTOR_LIMITS.proposalsPerTurn}개까지입니다`,
  },
  /** The sent-scope line under a question and its list (spec 8.5): what went out, what the agent was let read, the pages it read. */
  scope: {
    /** The sent line of spec 3.12: a kind and its count, one unit. */
    passages: (n: number) => `구간\u00a0${n}`,
    pictures: (n: number) => `그림\u00a0${n}`,
    materials: (n: number) => `자료\u00a0${n}`,
    /** A count said aloud: "구간 2" is "구간 2개". */
    counted: (label: string) => `${label}개`,
    /** The line read aloud: what went (the groups that have a count), what the agent was let read, and that a press opens the list. */
    describe: (went: string, materials: string) => `${went === '' ? '' : `보낸 것 ${went}, `}읽게 열어 둔 것 ${materials} — 누르면 목록이 열립니다`,
    transcript: '읽은\u00a0대본',
    sent: '보낸 것',
    open: '읽게 열어 둔 것',
    read: '읽은 쪽',
    /** The list's 찾은 것 (spec 14): a search's query and how many places it found. */
    found: '찾은 것',
    foundValue: (query: string, places: number) => `‘${query}’ · ${places}곳`,
    /** Several materials: each is "A 제목" and what was read of it "B · 41–42쪽" (key and title are one unit). */
    material: (key: string, title: string) => `${key}\u00a0${title}`,
    keyed: (key: string, what: string) => `${key} · ${what}`,
    agent: '에이전트',
    question: '질문',
    replayed: (n: number) => `앞선 대화 ${n}개`,
    reground: '원문 근거 요청',
    pages: (from: number, to: number) => `${pages(from, to)}쪽`,
    none: '없음',
  },
  /** Under an answer (spec 8.3, 13): copying it, and the one line of how it ended. */
  answer: {
    copy: '답 복사',
    copied: '복사했습니다',
    stopped: '중지함',
    cut: '답이 길이 한도에서 끊겼습니다.',
    steps: '에이전트가 한 답에서 할 수 있는 단계를 다 썼습니다.',
    refused: '에이전트가 이\u00a0질문에 답하지 않았습니다.',
    /** After the last line of an answer that failed midway: the part that came, cut off (mockup .tu-cut). */
    cutMark: '\u00a0…',
  },
  /**
   * `@` materials (spec 5, 14): the composer's button, the picker over the text area with the reasons of its disabled rows and its lines,
   * and the materials row with its tooltips. A determiner and its noun, "자료 더하기" and a kind with its count keep to one line (U+00A0).
   */
  material: {
    /** The button's name is both; its tooltip draws the @ as the key it is, after the words. */
    button: '자료\u00a0더하기 @',
    buttonName: '자료\u00a0더하기',
    list: '자료\u00a0더하기',
    off: {
      inSession: '이미 이\u00a0세션에 있습니다',
      sameFile: '같은\u00a0파일의 자료가 이미 이\u00a0세션에 있습니다',
      missing: '원본\u00a0파일이 없습니다',
    },
    full: '자료는 다섯 개까지 더할 수 있습니다',
    keysUsed: '이\u00a0세션에는 자료를 더 더할 수 없습니다',
    none: '맞는 자료가 없습니다',
    /** The one line under the picker when main refused the add (AGENT_BUSY, VALIDATION_FAILED). */
    busy: '답을 받는 중에는 자료를 더할 수 없습니다',
    refused: '이\u00a0자료를 더하지 못했습니다',
    /** A removal main refused (the × is off while the window knows an answer comes): an answer it had not heard, or anything else. */
    removeBusy: '답을 받는 중에는 자료를 뺄 수 없습니다',
    removeFailed: '이\u00a0자료를 빼지 못했습니다',
    row: '이\u00a0세션의 자료',
    kind: { pdf: 'PDF', video: '동영상', audio: '오디오' },
    /** "A · <제목> · PDF · 세션을 연 자료"; a deleted material has no kind left, and one in the trash or deleted says so. */
    tip: (key: string, title: string, kind: string, home: boolean, gone?: 'trashed' | 'purged') =>
      [key, title, kind === '' ? null : kind, home ? '세션을 연 자료' : null, gone === 'trashed' ? '휴지통에 있음' : gone === 'purged' ? '삭제된 자료' : null].filter((x) => x !== null).join(' · '),
    remove: '이\u00a0세션에서 빼기',
    removeTab: '이\u00a0탭의 자료는 뺄 수 없습니다',
    removeReceiving: '답을 받는 중입니다',
    trashed: '휴지통에 있음',
    deleted: '삭제된 자료',
  },
  /**
   * The composer (spec 8.4, 13; the approved mockup's .tu-composer and its tooltips). A disabled 보내기 says its name and then why,
   * as every control disabled with a reason does ("보내기 — 질문을 입력하면 보낼 수 있습니다").
   */
  composer: {
    placeholder: '질문을 입력하세요',
    receiving: '답을 받는 중입니다',
    opening: '자료를 여는 중입니다',
    send: '보내기',
    sendEmpty: '질문을 입력하면 보낼 수 있습니다',
    sendOpening: '자료를 여는 중입니다',
    sendWaiting: '다른\u00a0세션의 답이 끝나면 보냅니다',
    stop: '중지',
    answering: '답하는 중…',
    /** Above the composer while another session's answer comes (AGENT_BUSY): the question waits in the composer. */
    waiting: '다른\u00a0세션의 답이 끝나면 보냅니다',
    dontSend: '보내지 않기',
  },
  /**
   * The passage attached to the next question (spec 8.4; the approved mockup's chip and its tooltip): its page and words on one
   * line, the tooltip's second line when only part of the selection goes, and the ×.
   */
  attached: {
    chip: (n: number, text: string) => `${n}쪽 · ${text}`,
    tip: (n: number) => `질문에 붙은 구간 · ${n}쪽 — 질문과 함께 보냅니다`,
    multipage: '여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다.',
    long: '앞 4,000자만 보냅니다.',
    remove: '구간 떼기',
  },
  /**
   * The passages of a question's basket (spec 3.7, 3.12, 14): the chip's label and tooltip, the question panel's head and the sent list's
   * line. A clock takes no particle; "지금 화면" is one word, and a number keeps to the word before it (U+00A0).
   */
  passage: {
    /** A chip's label: where the passage is, then its words — or its question, once it has one. */
    /** A region's place, as its chip says it. */
    regionWhere: (page1: number) => `${page1}쪽 영역`,
    chipText: (where: string, text: string) => `${where} · ${text}`,
    chipAsked: (where: string, question: string) => `${where} · ‘${question}’`,
    /** The kind's own word, in the tooltip ("질문에 붙은 구간 · …"), the panel's head and the sent list. */
    kind: { text: '구간', cues: '문장', region: '영역', frame: '화면' },
    tip: {
      text: (where: string) => `질문에 붙은 구간 · ${where} — 질문과 함께 보냅니다`,
      cues: (where: string) => `질문에 붙은 문장 · ${where} — 질문과 함께 보냅니다`,
      region: (page: number, withText: boolean) => `질문에 붙은 영역 · ${page}쪽 — ${withText ? '그림과 그\u00a0안의 글을' : '그림을'} 질문과 함께 보냅니다`,
      frame: (clock: string) => `질문에 붙은 화면 · ${clock} — 질문과 함께 보냅니다`,
    },
    /** With a question: the passage's words (cut by the caller) and the question, whatever its kind. */
    tipAsked: (kind: string, where: string, words: string, question: string) => `질문에 붙은 ${kind} · ${where} — ${words === '' ? '' : `${words} · `}질문: ${question}`,
    /** The panel's head: "1 · 42쪽 구간에 묻기"; a screen's clock stands last, so no particle follows it. */
    ask: { text: (where: string) => `${where} 구간에 묻기`, cues: (where: string) => `${where} 문장에 묻기`, region: (where: string) => `${where}에 묻기`, frame: (clock: string) => `지금\u00a0화면에 묻기 · ${clock}` },
    /** The sent list's line: "1 · 42쪽 구간", the picture that did not go, and the passage's question. */
    row: { text: (where: string) => `${where} 구간`, cues: (where: string) => `${where} 문장` },
    unsentRegion: ' — 그림은 보내지 못함',
    asked: (question: string) => `‘${question}’`,
    /** The chip area's name, and the × of each kind. */
    area: '질문에 붙인 것',
    remove: { text: '구간 떼기', cues: '문장 떼기', region: '영역 떼기', frame: '화면 떼기' },
    /** The chip body's description: it opens the question panel. */
    bodyDescription: '질문\u00a0달기 — 누르면 이\u00a0붙인 것에 묻는 질문을 씁니다',
    /** The question panel: its field's placeholder by kind, the count from 180 characters, and why it does not open while an answer comes. */
    placeholder: { text: '이\u00a0구간에 대해 물을 것', cues: '이\u00a0문장에 대해 물을 것', region: '이\u00a0영역에 대해 물을 것', frame: '이\u00a0화면에 대해 물을 것' },
    count: (n: number, max: number) => `${n}/${max}`,
    panelReceiving: '답을 받는 중입니다',
    /** The text area's placeholder while a passage of the basket asks something: the overall question may stay empty. */
    overall: '전체\u00a0질문 — 비워 두어도 됩니다',
    /** Why a passage was not added (the one line over the composer for 3 s). */
    refused: { full: '질문 하나에 붙일 수 있는 것은 8개까지입니다', images: '질문 하나에 그림은 4장까지 붙습니다', chars: '붙인 글이 너무 길어 더 붙이지 못했습니다' },
    /** The user's bubble: a region's picture, the fold of what comes after the third. */
    bubblePicture: (page: number) => `붙인\u00a0영역 · ${page}쪽`,
    more: (n: number) => `붙인 것 ${n}개 더 보기`,
    less: '접기',
  },
  /**
   * The video's frame attached to the next question (spec 9.1, 9.8, 14): the composer's button (its name is the command's; off, its reason
   * after the name), the chip over the text area, the one line when it could not be taken, the bubble's picture and the sent list's
   * line. A clock takes no particle; "지금 화면" and "붙인 화면" are one word each.
   */
  frame: {
    button: '지금\u00a0화면 붙이기',
    opening: '동영상을 여는 중입니다',
    receiving: '답을 받는 중입니다',
    /** The button's description while it is off: its name, then why. */
    off: (reason: string) => `지금\u00a0화면 붙이기 — ${reason}`,
    chip: (clock: string) => `지금\u00a0화면 · ${clock}`,
    tip: (clock: string) => `질문에 붙은 화면 · ${clock} — 질문과 함께 보냅니다`,
    remove: '화면 떼기',
    failed: '이\u00a0화면을 붙이지 못했습니다. 잠시 뒤 다시 누르세요.',
    bubble: (clock: string) => `붙인\u00a0화면 · ${clock}`,
    /** After the sent list's line when the agent takes no pictures: its own words, in the secondary colour. */
    unsentTail: ' — 보내지 못함',
  },
  /**
   * 영역 붙이기 (spec 4, 14): the composer's button (its name is the command's; off, the reason after it), the guide bar over the stage while
   * the mode is on, and the one line when the region could not be drawn.
   */
  region: {
    button: '영역\u00a0붙이기',
    opening: 'PDF를 여는 중입니다',
    receiving: '답을 받는 중입니다',
    images: '질문 하나에 그림은 4장까지 붙습니다',
    off: (reason: string) => `영역\u00a0붙이기 — ${reason}`,
    /** The bar's one line: the drag, the key for the visible page, the key that leaves. */
    bar: '붙일 영역을 끌어서 고르세요 · ↩ 보이는 쪽 전체 · esc 취소',
    failed: '이\u00a0영역을 붙이지 못했습니다. 다시 골라 주세요.',
    /** The stage's name for a reader that reads the drag layer. */
    layer: '붙일 영역 고르기',
  },
  /**
   * The composer's agent button and its menu (spec 8.4, 8.7; the approved mockup: the button's tooltip, the disabled row's reason by
   * state, the fake row's tooltip). The agent's name is one piece wherever a tooltip may wrap.
   */
  agentMenu: {
    /** After the name, a piece of its own ("Claude Code" + " · 로그인 필요"): it may step aside whole while the name stays. */
    stateAfterName: (state: string) => `\u00a0· ${state}`,
    tip: (name: string, state: string) => `에이전트: ${String(name).replace(/ /g, '\u00a0')} · ${state} — 누르면 에이전트를 바꿉니다`,
    fakeTip: '가짜 에이전트 · 개발·데모 빌드에서만 보입니다',
    disabled: (name: string, state: string) => `${name} — ${state}`,
    why: {
      adapter: 'Learn과 연결하는 도구를 설치한 뒤 에이전트 고르기에서 다시 확인하세요',
      login: 'Learn 전용 설정으로 로그인한 뒤 에이전트 고르기에서 다시 확인하세요',
      old: '업데이트한 뒤 에이전트 고르기에서 다시 확인하세요',
      missing: '설치한 뒤 에이전트 고르기에서 다시 찾으세요',
    },
    fakeRowTip: '개발·데모 빌드에서만 보입니다',
  },
  /**
   * What a failed turn says (spec 8.8, 13; the approved mockup ?state=8&fail=…): before any answer the question is back in the composer;
   * during one the part that came stays, with 다시 보내기. A resend that could not go, or whose turn failed before its answer, says its
   * code's fact over the failed answer and keeps 다시 보내기.
   */
  failure: {
    offline: '인터넷에 연결되어 있지 않습니다',
    offlineBody: '질문을 보내지 못했습니다. 연결을 확인한 뒤 입력창에서 ↩\u2060로 보내세요. 질문은 입력창에 그대로 있습니다.',
    login: (agent: string) => `${agent} 로그인이 필요합니다`,
    loginBody: '질문을 보내지 못했습니다. 터미널에서 아래 명령으로 로그인한 뒤 입력창에서 ↩\u2060로 보내세요. 질문은 입력창에 그대로 있습니다.',
    notReady: (agent: string) => `${subject(agent)} 준비되지 않았습니다`,
    startFailed: (agent: string) => `${subject(agent)} 시작하지 못했습니다`,
    chooseBody: '질문을 보내지 못했습니다. 에이전트 고르기에서 상태를 확인한 뒤 다시 보내세요. 질문은 입력창에 그대로 있습니다.',
    timeout: (agent: string) => `${subject(agent)} 답하지 않습니다`,
    stoppedBefore: (agent: string) => `${subject(agent)} 답하기 전에 멈췄습니다`,
    /** A refusal before the answer that is not the agent's: the approved bodies' first sentence. */
    notSent: '질문을 보내지 못했습니다',
    againBody: '답을 받지 못했습니다. 잠시 뒤 입력창에서 ↩\u2060로 다시 보내세요. 질문은 입력창에 그대로 있습니다.',
    stoppedDuring: (agent: string) => `${subject(agent)} 답하는 도중 멈췄습니다`,
    stoppedDuringBody: '에이전트 프로그램이 예기치 않게 종료되어 답이 중간에 끊겼습니다. 다시 보내면 에이전트를 다시 시작하고 같은 질문을 처음부터 묻습니다.',
    timeoutDuring: (agent: string) => `${agent}의 답이 멈췄습니다`,
    timeoutDuringBody: '한동안 새\u00a0글이 오지 않아 답을 멈췄습니다. 다시 보내면 같은 질문을 처음부터 묻습니다.',
    lockdown: '꺼 둔 도구를 쓰려 해 답을 멈췄습니다',
    lockdownBody: (agent: string) => `${subject(agent)} Learn이 꺼 둔 도구를 쓰려 했습니다. 에이전트를 업데이트한 뒤 다시 확인하세요.`,
    interrupted: '답을 받는 도중 Learn이 종료되었습니다',
    resendBody: '다시 보내면 같은 질문을 처음부터 묻습니다.',
    busy: '다른\u00a0세션이 답을 받는 중입니다',
    notResent: {
      offline: '질문을 다시 보내지 못했습니다. 연결을 확인한 뒤 다시 보내세요.',
      login: '질문을 다시 보내지 못했습니다. 터미널에서 아래 명령으로 로그인한 뒤 다시 보내세요.',
      choose: '질문을 다시 보내지 못했습니다. 에이전트 고르기에서 상태를 확인한 뒤 다시 보내세요.',
      busy: '질문을 다시 보내지 못했습니다. 그\u00a0답이 끝난 뒤 다시 보내세요.',
    },
    resend: '다시 보내기',
    resendTip: '같은 질문을 처음부터 다시 묻습니다',
    /** A session whose thread could not be read: its notice in the column, with 다시 시도 (the app's retry). */
    thread: '세션을 열지 못했습니다',
  },
  /** Under an answer that cited pages it did not read in its turn (spec 7, 8.3, 13; mockup ?state=6), and the reground turn's bubble. */
  unverified: {
    title: (n: number) => `인용 ${n}개를 확인하지 못했습니다`,
    body: '튜터가 이번 답에서 읽지 않은 쪽을 가리켰습니다. 원문\u00a0근거로 다시 물으면 튜터가 먼저 그\u00a0쪽을 읽고 답하게 합니다. 이번에도 읽지 않은 쪽을 가리키면 다시 표시합니다.',
    bodyTime: '튜터가 이번 답에서 읽지 않은 대본의 시간을 가리켰습니다. 원문\u00a0근거로 다시 물으면 튜터가 먼저 그\u00a0시간의 대본을 읽고 답하게 합니다. 이번에도 읽지 않은 시간을 가리키면 다시 표시합니다.',
    /** Only times past the material's end: why, with no button (the end is the caller's clock). */
    outsideTime: (end: string) => `튜터가 이\u00a0자료의 길이(${end}) 밖의 시간을 가리켰습니다.`,
    /** The body when the places are pages and times together, or paragraphs (a page-only or time-only answer keeps `body` and `bodyTime`). */
    bodyMixed: '튜터가 이번 답에서 읽지 않은 곳을 가리켰습니다. 원문\u00a0근거로 다시 물으면 튜터가 먼저 그곳을 읽고 답하게 합니다. 이번에도 읽지 않은 곳을 가리키면 다시 표시합니다.',
    /** Every cite lies outside the session's materials: the cause, with no button. */
    outsideAll: '튜터가 이\u00a0세션에 없는 자료나 문단을 가리켰습니다.',
    reground: '원문 근거로 다시 묻기',
    /** "18:20, 21:05 대본을 먼저 읽고 다시 답해 주세요." — the clocks as the reader writes them; a clock takes no particle. */
    askTimes: (first: string, ...more: string[]) => `${[first, ...more].join(', ')} 대본을 먼저 읽고 다시 답해 주세요.`,
    /** "57쪽을 먼저 읽고 다시 답해 주세요." — the pages 1-based, in the order the answer cited them. */
    ask: (first: number, ...more: number[]) => {
      const list = pageList([first, ...more]);
      return `${list}${eulReul(list)} 먼저 읽고 다시 답해 주세요.`;
    },
    /** "A 57쪽 문단 3, B 18:20 대본을 먼저 읽고 다시 답해 주세요." — the places as asked() names them, in order, joined by commas. */
    askPlaces: (first: string, ...more: string[]) => `${[first, ...more].join(', ')}${eulReul(more.at(-1) ?? first)} 먼저 읽고 다시 답해 주세요.`,
    /** One place of that list: a page, a paragraph of a page, and a recording's times; `key` stands first when the answer cited more than A. */
    placePage: (page: number) => `${page}쪽`,
    placePara: (page: number, para: number) => `${page}쪽\u00a0문단\u00a0${para}`,
    placeTimes: (first: string, ...more: string[]) => `${[first, ...more].join(', ')} 대본`,
    /** The pages and paragraphs of one material as T1a lists pages: "57쪽", "57쪽과 61쪽 문단 3", "2쪽, 3쪽과 9쪽". */
    joined: (first: string, ...more: string[]): string => {
      if (more.length === 0) return first;
      const before = [first, ...more.slice(0, -1)].join(', ');
      return `${before}${waGwa(before)} ${more.at(-1)!}`;
    },
    placeKeyed: (key: string, place: string) => `${key}\u00a0${place}`,
  },
  /**
   * The session list (spec 8.9, 13; the approved mockup's reader segment, its empty state, the library's section): a row's tooltip
   * is its name and when it was last talked in, and says so of a fake agent's session.
   */
  sessions: {
    segment: '세션',
    tree: '세션',
    libraryHeading: '세션',
    emptyTitle: '이\u00a0자료의 세션이 없습니다',
    emptyText: '튜터에게 질문하면 여기에 생깁니다.',
    /** When it was last talked in, and the fake agent's mark: a row's description, and its tooltip after the name — one piece, so a long name wraps before it. */
    when: (time: string, fake: boolean, materials = 1) => `${time}${fake ? ' · 가짜 에이전트' : ''}${materials >= 2 ? ` · 자료 ${materials}개` : ''}`.replace(/ /g, '\u00a0'),
    /** The row's tooltip: the name, then `when` (the dot stays with the name when it wraps). */
    tip: (name: string, when: string) => `${name}\u00a0· ${when}`,
    /** The pane's read that failed: its title (the library list's own words, for this list). */
    listFailed: '세션 목록을 불러오지 못했습니다',
    nameLabel: '세션 이름',
    nameTooLong: '세션 이름은 200자까지 쓸 수 있습니다.',
    deleted: '세션을 삭제했습니다',
    deleteFailed: '세션을 삭제하지 못했습니다',
    renameFailed: '세션 이름을 바꾸지 못했습니다',
  },
  /**
   * The tutor's proposal cards under an answer (spec 13.5, 17 "제안 카드"): Learn's line over them, the head of each kind, the actions,
   * and the one line that stands for a decided card. "노트 제안", "확인 문제" and "시간 메모" are one piece each; the place follows its words.
   */
  proposal: {
    learnNote: '제안은 저장하기 전까지 노트와 확인 문제에 더해지지 않습니다.',
    note: '노트 제안',
    check: '확인 문제 제안',
    /** The card's group name: its kind, then its place ("노트 제안 · 42쪽 ¶3"); in a session of several materials the place carries its letter. */
    name: (kind: string, place: string) => `${kind} · ${place}`,
    /** A note longer than its eight lines (spec 13.5). */
    more: '더 보기',
    dismiss: '버리기',
    saveNote: '노트로 저장',
    saveCheck: '문제로 저장',
    /** Why the actions are off while the answer still comes. */
    receiving: '답을 받는 중입니다',
    /** A card accepted: these words, then its place's chip. */
    acceptedNote: '노트로 저장했습니다 · ',
    acceptedMemo: '시간 메모로 저장했습니다 · ',
    acceptedCheck: '확인 문제로 저장했습니다 · ',
    /** What it made was deleted since (a note and a time memo alike). */
    removedNote: '저장한 노트를 지웠습니다',
    removedCheck: '저장한 확인 문제를 지웠습니다',
    dismissed: '제안을 버렸습니다',
    restore: '되살리기',
    /** 고치기 (spec 13.5): the button, the fields' names, and 취소. */
    edit: '고치기',
    noteField: '노트',
    questionField: '문제',
    answerField: '정답',
    cancel: '취소',
    /** Why the save is off (spec 13.5 쓸 수 없음): the material in the trash, taken out of the session, deleted for good. */
    offTrashed: '이\u00a0자료가 휴지통에 있습니다',
    offRemoved: '이\u00a0자료는 이\u00a0세션에서 뺐습니다',
    offPurged: '삭제된 자료입니다',
  },
  /** The copied answer's cites (citationCopyText puts the label in parentheses): "42쪽", "42쪽 ¶3", "18:20", and "(출처 없음)". */
  copy: { page: (n: number, para: number | null) => (para === null ? `${n}쪽` : `${n}쪽 ¶${para}`), time: (clock: string) => clock, none: '(출처 없음)' },
  /** 세션 내보내기… (M9b spec 13.11, 17): the toast once the file is written (its action is 사본 내보내기's); a failure is titled with main's own cause. */
  exportSession: { saved: '세션을 내보냈습니다' },
  /** An agent's name as a sentence has it: "Claude Code" is one piece. Anything but a known agent reads as the fake's neutral name. */
  agentName: (id: AgentId): string => AGENT_NAMES[id] ?? AGENT_NAMES.fake,
} as const;
