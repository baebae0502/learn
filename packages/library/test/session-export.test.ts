import { describe, expect, it } from 'vitest';
import { formatClock, type MaterialKey, type MessageView, type PassageView, type ProposalView, type SessionMaterial, type SessionThread, type SourceChip } from '@learn/domain';
import { sessionMarkdown, type SessionExportOptions } from '../src/session-export';

const NB = ' ';
const REV = '00000000-0000-4000-8000-000000000001';
const REV_B = '00000000-0000-4000-8000-000000000002';
const AT = '2026-12-12T06:12:00.000Z';

/** The words main gives (M/strings.ts sessionExport): the same text and the same U+00A0. */
const WORDS: SessionExportOptions['words'] = {
  material: '자료', started: '시작', agent: '에이전트', question: '질문', answer: '답', noSource: '출처 없음', noAnswer: '답을 받지 못했습니다',
  noteProposal: `노트${NB}제안`, checkProposal: `확인${NB}문제 제안`, saved: '저장함', dismissed: '버림', picture: `붙인${NB}화면`, problem: '문제', solution: '정답',
  text: '구간', cues: '문장', reground: '원문 근거 요청',
  // The transcript's lines for a saved note or check question deleted since (main passes the renderer's own, strings/tutor.ts `proposal`).
  removedNote: '저장한 노트를 지웠습니다', removedCheck: '저장한 확인 문제를 지웠습니다',
};
const LENGTHS = new Map<MaterialKey, number>([['B', 60_000]]);
const OPTIONS: SessionExportOptions = {
  words: WORDS,
  shown: (iso) => (iso === AT ? '2026. 12. 12. 오후 3:12' : iso),
  agentName: (id) => ({ claude: 'Claude Code', fake: '가짜 에이전트' })[id],
  clock: (ms, key) => formatClock(ms, LENGTHS.get(key) ?? ms),
  page: (page1, para1) => (para1 === null ? `${page1}쪽` : `${page1}쪽${NB}¶${para1}`),
  // The bubble's words in short (main passes the renderer's own, strings/tutor.ts `unverified`).
  regroundWords: {
    placePage: (page) => `${page}쪽`,
    placePara: (page, para) => `${page}쪽${NB}문단${NB}${para}`,
    placeTimes: (first, ...more) => `${[first, ...more].join(', ')} 대본`,
    joined: (first, ...more) => [first, ...more].join('과 '),
    placeKeyed: (key, place) => `${key}${NB}${place}`,
    askPlaces: (first, ...more) => `${[first, ...more].join(', ')}을 먼저 읽고 다시 답해 주세요.`,
  },
};

const material = (key: MaterialKey, title: string, type: SessionMaterial['type'] = 'pdf'): SessionMaterial => ({
  key, itemId: `item-${key}`, title, type, revisionId: key === 'A' ? REV : REV_B, state: 'active', home: key === 'A', addedAt: AT,
});
const passage = (ordinal: number, kind: PassageView['kind'], o: Partial<PassageView> = {}): PassageView => ({
  ordinal, kind, key: 'A', label: '', quote: null, question: null, anchorId: null, revisionId: REV, pageIndex: null, atMs: null, startMs: null, endMs: null, image: null, ...o,
});
const source = (o: Partial<SourceChip>): SourceChip => ({
  key: 'A', para: null, paragraph: null, pageIndex: null, atMs: null, startMs: null, frame: false, label: '', anchorId: 'anchor', revisionId: REV, quote: null, ...o,
});
const proposal = (ordinal: number, o: Partial<ProposalView>): ProposalView => ({
  ordinal, kind: 'note', key: 'A', label: '42쪽', place: { kind: 'page', pageIndex: 41, para: null, paragraph: null }, anchorId: 'anchor', revisionId: REV,
  note: null, check: null, state: 'pending', result: null, ...o,
});
let seq = 0;
const message = (role: 'user' | 'tutor', text: string, o: Partial<MessageView> = {}): MessageView => ({
  id: `m-${seq}`, seq: seq++, role, kind: role === 'user' ? 'question' : 'answer', text, status: 'complete', stopReason: role === 'tutor' ? 'end_turn' : null, errorCode: null,
  agent: 'fake', createdAt: AT, passages: [], sources: [], tools: [], sent: null, unverified: role === 'tutor' ? [] : null, proposals: [], ...o,
});
const thread = (title: string, materials: SessionMaterial[], messages: MessageView[]): SessionThread => ({
  session: {
    id: 'c-1', itemId: 'item-A', title, renamed: true, agent: 'fake', mixedAgents: false, createdAt: AT, updatedAt: AT,
    materials: materials.length, materialTitles: materials.map((m) => m.title),
  },
  item: { id: 'item-A', title: materials[0]!.title },
  materials,
  messages,
});

/** One material, a first question with two passages (a span with its own question, a screen), its answer with one verified cite, three proposals, a failed second answer. */
const THREAD = thread('세포막 정리', [material('A', '세포 생물학')], [
  message('user', '# 세포막은 무엇인가요?', {
    passages: [
      passage(0, 'text', { label: '42쪽', pageIndex: 41, quote: '세포막은…', question: '이 구간을 풀어 주세요' }),
      passage(1, 'frame', { label: `지금${NB}화면 · 0:12`, atMs: 12_000, image: { width: 640, height: 360 } }),
    ],
  }),
  message('tutor', '세포막은 인지질 이중층입니다 [[p42¶3]]. 부록도 보세요 [[p99]]. <b>굵게</b>', {
    sources: [source({ pageIndex: 41, para: 2, label: `42쪽${NB}¶3` })],
    proposals: [
      proposal(2, { label: '43쪽', place: { kind: 'page', pageIndex: 42, para: null, paragraph: null }, note: { text: '두 번째 노트' } }),
      proposal(0, { label: `42쪽${NB}¶3`, place: { kind: 'page', pageIndex: 41, para: 2, paragraph: null }, note: { text: '세포막 — 핵심 정리' }, state: 'accepted', result: { kind: 'annotation', id: 'n-1', live: true } }),
      proposal(1, { kind: 'check', check: { question: '세포막의 주성분은?', answer: '인지질' }, state: 'dismissed' }),
    ],
  }),
  message('user', '다음 질문'),
  message('tutor', '', { status: 'failed', stopReason: null, errorCode: 'AGENT_EXITED' }),
]);

describe('sessionMarkdown (spec 13.11)', () => {
  it('a session as Markdown: passages, a question that looks like a heading, verified and unverified cites, three proposals, a failed answer', () => {
    expect(sessionMarkdown(THREAD, OPTIONS)).toBe([
      '# 세포막 정리', '', '- 자료: 세포 생물학', '- 시작: 2026. 12. 12. 오후 3:12', '- 에이전트: 가짜 에이전트', '',
      '**질문**', '', '1 · 42쪽 구간 — ‘이 구간을 풀어 주세요’', '2 · [붙인 화면 · 0:12]', '\\# 세포막은 무엇인가요?', '',
      '**답**', '', '세포막은 인지질 이중층입니다 (42쪽 ¶3). 부록도 보세요 (출처 없음). &lt;b>굵게&lt;/b>', '',
      '> 노트 제안 · 42쪽 ¶3 — 저장함', '> 세포막 — 핵심 정리', '',
      '> 확인 문제 제안 · 42쪽 — 버림', '> 문제: 세포막의 주성분은?', '> 정답: 인지질', '',
      '> 노트 제안 · 43쪽', '> 두 번째 노트', '',
      '**질문**', '', '다음 질문', '', '**답**', '', '(답을 받지 못했습니다)', '',
    ].join('\n'));
  });

  it('two materials (a document and a recording): each on its line under 자료, a cite of the recording by its key and its own length, the legend under the answer, the proposals by key', () => {
    const md = sessionMarkdown(thread('비교', [material('A', '세포 생물학'), material('B', '강의 04', 'video')], [
      message('user', '둘을 비교해 주세요', { passages: [passage(0, 'cues', { key: 'B', revisionId: REV_B, label: '엉뚱', atMs: 12_000, startMs: 12_000, endMs: 20_000, quote: '[0:12] 하나\n[0:16] 둘' })] }),
      message('tutor', '문서는 [[p42]], 강의는 [[B:t0:12]]입니다.', {
        sources: [source({ pageIndex: 41 }), source({ key: 'B', atMs: 12_000, startMs: 12_000, revisionId: REV_B })],
        proposals: [proposal(0, { key: 'B', label: '0:12', place: { kind: 'time', atMs: 12_000, startMs: 12_000 }, note: { text: '강의 메모' }, state: 'accepted', result: { kind: 'annotation', id: 'n-2', live: true } })],
      }),
    ]), OPTIONS);
    expect(md).toBe([
      '# 비교', '', '- 자료:', '  - A · 세포 생물학', '  - B · 강의 04', '- 시작: 2026. 12. 12. 오후 3:12', '- 에이전트: 가짜 에이전트', '',
      '**질문**', '', '1 · 0:12–0:20 문장', '둘을 비교해 주세요', '',
      '**답**', '', '문서는 (A: 42쪽), 강의는 (B: 0:12)입니다.', '', 'A: 세포 생물학', 'B: 강의 04', '',
      `> 노트${NB}제안 · B 0:12 — 저장함`, '> 강의 메모', '',
    ].join('\n'));
  });

  it('a saved note, time memo or check question deleted since says so as the transcript\'s line does, not 저장함: a result deleted (live false) or swept (none)', () => {
    const md = sessionMarkdown(thread('지운 것', [material('A', '세포 생물학'), material('B', '강의 04', 'video')], [
      message('user', '정리해 주세요'),
      message('tutor', '답', {
        proposals: [
          proposal(0, { note: { text: '지운 노트' }, state: 'accepted', result: { kind: 'annotation', id: 'n-1', live: false } }),
          proposal(1, { kind: 'check', check: { question: '문제?', answer: '정답' }, state: 'accepted', result: { kind: 'card', id: 'c-1', live: false } }),
          proposal(2, { key: 'B', label: '0:12', place: { kind: 'time', atMs: 12_000, startMs: 12_000 }, note: { text: '지운 메모' }, state: 'accepted', result: null }),
          proposal(3, { note: { text: '남은 노트' }, state: 'accepted', result: { kind: 'annotation', id: 'n-2', live: true } }),
          proposal(4, { note: { text: '버린 노트' }, state: 'dismissed' }),
        ],
      }),
    ]), OPTIONS);
    expect(md).toContain([
      `> 노트${NB}제안 · A 42쪽 — 저장한 노트를 지웠습니다`, '> 지운 노트', '',
      `> 확인${NB}문제 제안 · A 42쪽 — 저장한 확인 문제를 지웠습니다`, '> 문제: 문제?', '> 정답: 정답', '',
      // A time memo's line is the note's (P-23).
      `> 노트${NB}제안 · B 0:12 — 저장한 노트를 지웠습니다`, '> 지운 메모', '',
      `> 노트${NB}제안 · A 42쪽 — 저장함`, '> 남은 노트', '',
      `> 노트${NB}제안 · A 42쪽 — 버림`, '> 버린 노트', '',
    ].join('\n'));
  });

  it('turns off Markdown and HTML in the question, the answer and a proposal\'s text, line by line (12.2)', () => {
    const md = sessionMarkdown(thread('제목', [material('A', '문서')], [
      message('user', '> 인용처럼\n- 항목처럼\n1. 번호처럼\n<script>x</script>'),
      message('tutor', '# 답의 제목\n\n<img src=x onerror=1>', {
        proposals: [proposal(0, { kind: 'check', check: { question: '# 문제\n둘째 줄', answer: '- 정답\n\n<b>' } }), proposal(1, { note: { text: '> 노트\n\n3) 셋' } })],
      }),
    ]), OPTIONS);
    expect(md).toContain('**질문**\n\n\\> 인용처럼\n\\- 항목처럼\n1\\. 번호처럼\n&lt;script>x&lt;/script>\n\n');
    expect(md).toContain('**답**\n\n\\# 답의 제목\n\n&lt;img src=x onerror=1>\n\n');
    expect(md).toContain(`> 확인${NB}문제 제안 · 42쪽\n> 문제: \\# 문제\n> 둘째 줄\n> 정답: \\- 정답\n>\n> &lt;b>\n\n`);
    expect(md).toContain(`> 노트${NB}제안 · 42쪽\n> \\> 노트\n>\n> 3\\) 셋\n`);
    expect(md).not.toMatch(/<(script|img|b)/);
  });

  it('turns off a link and HTML in a passage\'s question, the session\'s name and a material\'s title, and keeps Learn\'s own labels as they are (D-4)', () => {
    const md = sessionMarkdown(thread('<i>제목</i>', [material('A', 'A & B [1]')], [
      message('user', '', {
        passages: [
          passage(0, 'text', { pageIndex: 41, question: '[링크](x) <b>' }),
          passage(1, 'frame', { atMs: 12_000 }),
          passage(2, 'region', { label: '7쪽 영역', pageIndex: 6, question: '여기는?' }),
        ],
      }),
      message('tutor', '답'),
    ]), OPTIONS);
    expect(md.split('\n').slice(0, 3)).toEqual(['# &lt;i>제목&lt;/i>', '', '- 자료: A & B \\[1\\]']);
    expect(md).toContain('**질문**\n\n1 · 42쪽 구간 — ‘\\[링크\\](x) &lt;b>’\n2 · [붙인 화면 · 0:12]\n3 · 7쪽 영역 — ‘여기는?’\n\n**답**\n\n답\n');
  });

  it('writes a name with a line break on one line, a claude session by its agent\'s name, and a failed answer\'s words after what came of it', () => {
    const one = { ...thread('첫 줄\n둘째 줄', [material('A', '문서')], [message('user', '질문'), message('tutor', '반쯤 온 답', { status: 'failed', errorCode: 'AGENT_EXITED' })]) };
    one.session.agent = 'claude';
    const md = sessionMarkdown(one, OPTIONS);
    expect(md.startsWith('# 첫 줄 둘째 줄\n')).toBe(true);
    expect(md).toContain('- 에이전트: Claude Code\n');
    expect(md.endsWith('**답**\n\n반쯤 온 답\n\n(답을 받지 못했습니다)\n')).toBe(true);
  });

  it('a reground turn is written as the transcript shows it — the places its answer is to read first, else 원문 근거 요청 — never the instruction Learn sent the agent', () => {
    const INSTRUCTION = 'Your previous answer cited page 57 without reading it in that answer. Read those places with Learn\'s tools first, then answer the previous question again, citing only what you read. Answer in the language of the previous question.';
    const reground = (unverified: MessageView['unverified']) => sessionMarkdown(thread('다시', [material('A', '문서'), material('B', '강의', 'video')], [
      message('user', '질문'),
      message('tutor', '답 [[p57]] [[B:t0:30]] [[p999]]', { unverified }),
      message('user', INSTRUCTION, { kind: 'reground' }),
      message('tutor', '읽고 다시 답합니다.'),
    ]), OPTIONS);
    const md = reground([
      { cite: { key: 'A', kind: 'page', pageIndex: 56, para: null }, outside: false, detail: null },
      { cite: { key: 'B', kind: 'time', atMs: 30_000 }, outside: false, detail: null },
      { cite: { key: 'A', kind: 'page', pageIndex: 998, para: null }, outside: 'length', detail: 100 },
    ]);
    expect(md).toContain(`**질문**\n\nA${NB}57쪽, B${NB}0:30 대본을 먼저 읽고 다시 답해 주세요.\n\n**답**\n\n읽고 다시 답합니다.\n`);
    expect(md).not.toContain('Your previous answer');
    expect(md).not.toContain('Answer in the language');
    // Nothing inside a material to name (every cite outside, or not judged): the request's own name.
    for (const none of [[{ cite: { key: 'A', kind: 'page', pageIndex: 998, para: null }, outside: 'length', detail: 100 }], null] as Array<MessageView['unverified']>) {
      const plain = reground(none);
      expect(plain).toContain('**질문**\n\n원문 근거 요청\n\n**답**');
      expect(plain).not.toContain('Your previous answer');
    }
  });
});
