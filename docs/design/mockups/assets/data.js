/*
 * Mockup content. Every person, publisher and title here is fictional; no real people or
 * organisations are depicted. Numbers are internally consistent across screens
 * (e.g. the open PDF is page 42 of 68 = 62 %, the open lecture is 18:20 of 52:10 = 35 %).
 */
window.MockupData = (() => {
  const tags = {
    important: { name: '중요', color: 1 },
    exam: { name: '시험 범위', color: 2 },
    review: { name: '다시 보기', color: 4 },
    question: { name: '질문 있음', color: 5 },
  };
  const plainTags = [
    '수용체', 'G 단백질', '2차 전령', '인산화', '세포 주기', '막 단백질', '강의', '논문', '실험', '영어',
  ];
  const dimTags = ['회귀분석', '표본 추출', '실험 설계'];

  const collections = [
    { id: 'molbio', name: '분자생물학', count: 48, open: true, children: [
      { id: 'ch6', name: '6장 · 신호 전달', count: 14 },
      { id: 'ch7', name: '7장 · 세포 주기', count: 9 },
      { id: 'lab', name: '실험 노트', count: 6 },
    ] },
    { id: 'stats', name: '통계', count: 31, children: [{ id: 'reg', name: '회귀분석', count: 12 }] },
    { id: 'methods', name: '연구 방법', count: 22 },
    { id: 'journal', name: '논문 읽기 모임', count: 15 },
    { id: 'english', name: '영어 원서', count: 7 },
    { id: 'conf', name: '학회 준비', count: 0 },
  ];

  // kind: pdf | video. progress: 0–100 or null (never opened). flags: linked, missing.
  const items = [
    { id: 1, kind: 'pdf', title: '분자생물학 6장 · 신호 전달', authors: '한서진 외', year: 2024, progress: 62, added: '어제 오후 8:40', tags: [1, 2] },
    { id: 2, kind: 'video', title: '강의 04 · 세포 신호', authors: '윤재하', year: 2025, progress: 35, added: '어제 오후 8:38', tags: [2] },
    { id: 3, kind: 'pdf', title: 'G Protein–Coupled Receptor Dynamics in Live Cells', authors: 'Okafor, Lindqvist', year: 2023, progress: 18, added: '어제 오후 4:41', tags: [4] },
    { id: 4, kind: 'pdf', title: '신호 증폭의 정량 모델', authors: '배유나', year: 2022, progress: null, added: '어제 오후 4:40', tags: [] },
    { id: 5, kind: 'video', title: '강의 05 · 2차 전령', authors: '윤재하', year: 2025, progress: null, added: '2026. 10. 17.', tags: [] },
    { id: 6, kind: 'pdf', title: 'Kinase Cascades: A Primer', authors: 'Marlowe', year: 2021, progress: 100, added: '2026. 10. 16.', tags: [] },
    { id: 7, kind: 'video', title: '수용체 탈감작 세미나 녹화', authors: '정민호', year: 2026, progress: null, added: '2026. 10. 15.', tags: [5], linked: true, unplayable: true },
    { id: 8, kind: 'pdf', title: 'Calcium Signaling Revisited', authors: 'Ishikawa, Petrov', year: 2024, progress: null, added: '2026. 10. 14.', tags: [], linked: true, missing: true },
    { id: 9, kind: 'pdf', title: '분자생물학 7장 · 세포 주기', authors: '한서진 외', year: 2024, progress: 8, added: '2026. 10. 12.', tags: [] },
    { id: 10, kind: 'video', title: '강의 06 · 세포 주기 조절', authors: '윤재하', year: 2025, progress: null, added: '2026. 10. 12.', tags: [] },
    { id: 11, kind: 'pdf', title: '실험 3 · 웨스턴 블롯 프로토콜', authors: '연구실 공용', year: 2026, progress: 100, added: '2026. 10. 10.', tags: [] },
    { id: 12, kind: 'pdf', title: 'Phosphorylation Switches in Signal Relay', authors: 'Abernathy, Sato', year: 2020, progress: 45, added: '2026. 10. 9.', tags: [4] },
    { id: 13, kind: 'pdf', title: '세포막 수용체 정리', authors: '—', year: 2026, progress: 100, added: '2026. 10. 8.', tags: [1] },
    { id: 14, kind: 'video', title: '강의 03 · 막 단백질', authors: '윤재하', year: 2025, progress: 100, added: '2026. 10. 6.', tags: [] },
    { id: 15, kind: 'pdf', title: 'Second Messengers at a Glance', authors: 'Varga, Ndlovu', year: 2022, progress: 30, added: '2026. 10. 5.', tags: [] },
    { id: 16, kind: 'pdf', title: '중간고사 대비 문제 풀이', authors: '김하린', year: 2026, progress: null, added: '2026. 10. 4.', tags: [2] },
    { id: 17, kind: 'pdf', title: '세포 신호 그림 모음', authors: '한서진', year: 2024, progress: 5, added: '2026. 10. 3.', tags: [] },
    { id: 18, kind: 'video', title: '강의 02 · 세포 소기관', authors: '윤재하', year: 2025, progress: 100, added: '2026. 9. 29.', tags: [] },
    { id: 19, kind: 'pdf', title: 'Receptor Tyrosine Kinases: Structure and Function', authors: 'Brennan, Osei', year: 2019, progress: null, added: '2026. 9. 28.', tags: [5] },
    { id: 20, kind: 'pdf', title: '분자생물학 5장 · 막 수송', authors: '한서진 외', year: 2024, progress: 100, added: '2026. 9. 26.', tags: [] },
    { id: 21, kind: 'video', title: '강의 01 · 오리엔테이션', authors: '윤재하', year: 2025, progress: 100, added: '2026. 9. 22.', tags: [] },
    { id: 22, kind: 'pdf', title: '효소 반응 속도론 요약', authors: '배유나', year: 2021, progress: 70, added: '2026. 9. 20.', tags: [] },
    { id: 23, kind: 'pdf', title: 'Ion Channels in Excitable Membranes', authors: 'Lindqvist', year: 2018, progress: null, added: '2026. 9. 18.', tags: [] },
    { id: 24, kind: 'pdf', title: '실험 2 · 단백질 정량', authors: '연구실 공용', year: 2026, progress: 100, added: '2026. 9. 15.', tags: [] },
    { id: 25, kind: 'pdf', title: '분자생물학 4장 · 단백질 구조', authors: '한서진 외', year: 2024, progress: 100, added: '2026. 9. 12.', tags: [] },
    { id: 26, kind: 'video', title: '실습 영상 · 피펫 사용법', authors: '연구실 공용', year: 2026, progress: 100, added: '2026. 9. 10.', tags: [] },
    { id: 27, kind: 'pdf', title: 'Signal Transduction Problem Set', authors: 'Okafor', year: 2023, progress: null, added: '2026. 9. 8.', tags: [] },
    { id: 28, kind: 'pdf', title: '막 수용체 결합 실험 데이터', authors: '연구실 공용', year: 2026, progress: null, added: '2026. 9. 6.', tags: [] },
    { id: 29, kind: 'video', title: '강의 07 · 세포 사멸', authors: '윤재하', year: 2025, progress: null, added: '2026. 9. 5.', tags: [] },
    { id: 30, kind: 'pdf', title: 'Allosteric Regulation Revisited', authors: 'Sato', year: 2017, progress: 22, added: '2026. 9. 3.', tags: [] },
    { id: 31, kind: 'pdf', title: '분자생물학 3장 · 효소', authors: '한서진 외', year: 2024, progress: 100, added: '2026. 9. 2.', tags: [] },
    { id: 32, kind: 'video', title: '세미나 · 단일 세포 이미징', authors: '정민호', year: 2026, progress: 40, added: '2026. 8. 29.', tags: [4], linked: true },
    { id: 33, kind: 'pdf', title: '기말 요약 노트 (작년)', authors: '김하린', year: 2025, progress: null, added: '2026. 8. 28.', tags: [] },
    { id: 34, kind: 'pdf', title: 'Cell Signaling Glossary', authors: 'Varga', year: 2020, progress: 100, added: '2026. 8. 27.', tags: [] },
  ];

  const selectedItem = {
    kind: 'PDF 문서',
    title: '분자생물학 6장 · 신호 전달',
    authors: '한서진, 윤재하, 배유나',
    info: [
      ['저자', '한서진, 윤재하, 배유나'],
      ['연도', '2024'],
      ['판', '3판'],
      ['쪽수', '68쪽'],
      ['언어', '한국어'],
      ['추가일', '2026. 10. 20. 오후 8:40'],
      ['수정일', '2026. 10. 21. 오전 9:30'],
    ],
    reading: { page: 42, pages: 68, percent: 62, opened: '오늘 오전 9:24' },
    file: [
      ['보관', '복사본 · 라이브러리 안'],
      ['크기', '4.2 MB'],
      ['원래 이름', 'molbio_ch06_signaling.pdf'],
    ],
    sha: '9c417a2e…',
    shaFull: '9c417a2e5d0b7f13c8e4a96d2b1f07e3a5c86d49f0e2b7a13c5d8e6f051d8e07b',
    tags: [1, 2],
    plainTags: ['수용체', 'G 단백질', '2차 전령'],
    collections: [['분자생물학'], ['분자생물학', '6장 · 신호 전달']],
  };

  const outline = [
    { t: '6.1 세포 신호의 종류', p: 2, lvl: 0 },
    { t: '6.2 수용체의 구조', p: 14, lvl: 0 },
    { t: '6.3 G 단백질 연결 수용체', p: 27, lvl: 0 },
    { t: '6.4 신호 증폭', p: 41, lvl: 0, open: true },
    { t: '연쇄 반응과 증폭 배율', p: 42, lvl: 1, current: true },
    { t: '2차 전령의 역할', p: 44, lvl: 1 },
    { t: '신호의 종료', p: 46, lvl: 1 },
    { t: '6.5 수용체 타이로신 인산화효소', p: 49, lvl: 0 },
    { t: '6.6 신호 통합과 교차 대화', p: 57, lvl: 0 },
    { t: '6장 정리', p: 64, lvl: 0 },
    { t: '연습 문제', p: 66, lvl: 0 },
  ];

  // Transcript cues for 강의 04 · 세포 신호 (current position 18:20).
  const cues = [
    ['17:02', '자, 그러면 수용체가 활성화된 다음에 무슨 일이 일어나는지 볼게요.'],
    ['17:09', '활성화된 수용체는 세포막 안쪽에 있는 G\u00a0단백질과 만납니다.'],
    ['17:18', 'G\u00a0단백질은 GDP를 내놓고 GTP와 결합하면서 켜진 상태가 돼요.'],
    ['17:31', '여기서 중요한 건, 수용체 하나가 G\u00a0단백질을 한 개만 켜는 게 아니라는 점입니다.'],
    ['17:44', '수용체가 붙어 있는 동안 계속해서 여러 개를 차례로 활성화합니다.'],
    ['18:02', '그다음 단계인 아데닐산 고리화효소도 마찬가지예요.'],
    ['18:14', '효소 하나가 cAMP를 수백, 수천 개씩 만들어 냅니다.'],
    ['18:20', '그래서 이 단계에서 신호가 수백 배로 증폭됩니다.', 'current'],
    ['18:29', '교과서 42쪽 그림 6-4를 같이 보시면 단계마다 화살표가 굵어지죠.'],
    ['18:41', '이게 바로 증폭 배율이 곱해진다는 뜻입니다.'],
    ['18:52', '반대로 신호를 끄는 쪽도 생각해 봐야 하는데요,'],
    ['19:03', 'GTP가 GDP로 가수분해되면 G\u00a0단백질은 다시 꺼집니다.'],
    ['19:15', '그리고 포스포다이에스터레이스가 cAMP를 분해하죠.'],
    ['19:28', '켜는 속도와 끄는 속도의 균형이 반응의 크기를 정합니다.'],
    ['19:40', '다음 시간에는 2차 전령을 하나씩 자세히 보겠습니다.'],
  ];

  // ── M8a (docs/superpowers/specs/2026-11-23-m8a-video-subtitles-design.md) ─────────────────────────────────────────
  // Two subtitle tracks of 강의 04 (한국어 first, 영어 second). The Korean track is `cues` up to 19:28, then two cues about the
  // calcium pump (the ?state=match scene) and the rest of the lecture, closing with the old last cue; `cueLong` is one cue of more
  // than three lines in the 240 px pane. The English track is a translation, not a copy: it has its own cue times.
  const NBSP = ' ';
  const cues8a = [
    ...cues.slice(0, 14),
    ['19:34', '칼슘 펌프는 ATP를 써서 칼슘을 세포 밖으로 다시 내보냅니다.'],
    ['19:47', '칼슘 펌프가 멈추면 세포질의 칼슘이 오래 높게 유지됩니다.'],
    ['20:03', '칼슘 이온도 같은 원리로 신호를 전달하는데요, 이쪽은 속도가 훨씬 빠릅니다.'],
    ['20:16', '소포체에 저장된 칼슘이 한꺼번에 방출되기 때문입니다.'],
    ['20:29', '이때 IP₃가 소포체 막의 수용체에 붙어 통로를 엽니다.'],
    ['20:44', cues[14][1]],
  ];
  const cueLong = [
    '18:29',
    '교과서 42쪽 그림 6-4를 같이 보시면 단계마다 화살표가 굵어지는데요, 이건 수용체 하나가 G 단백질 수백 개를 켜고, 그 하나하나가 다시 효소를 수백 개씩 켜기 때문에 생기는 차이라고 생각하시면 됩니다.',
  ];
  // The audio reader's three-line version of the same cue (the gate scene `&cue=long`; the four-line one is `&cue=longer`).
  const cueLong3 = '교과서 42쪽 그림 6-4를 같이 보시면 단계마다 화살표가 굵어지는데요, 이건 수용체 하나가 G 단백질 수백 개를 켜기 때문입니다.';
  // 18:14 and 18:20 are on screen together (the two-line subtitle): the English 18:14 cue runs to 18:26 as well.
  const cuesEn = [
    ['17:02', 'So, let me show you what happens once the receptor is activated.'],
    ['17:09', 'The activated receptor meets a G protein on the inner side of the membrane.'],
    ['17:18', 'The G protein gives up GDP, binds GTP and switches on.'],
    ['17:31', 'The key point is that one receptor does not switch on just one G protein.'],
    ['17:44', 'While it stays bound, it keeps activating several of them in turn.'],
    ['18:02', 'The next step, adenylyl cyclase, works the same way.'],
    ['18:14', 'One enzyme makes hundreds of cAMP molecules each time it fires.'],
    ['18:20', 'So this step turns one cAMP signal into hundreds more.'],
    ['18:29', 'See Figure 6-4 on page 42: the arrows get thicker at every step.'],
    ['18:41', 'That is what it means for the amplification factors to multiply.'],
    ['18:52', 'But we also have to think about how the signal is switched off.'],
    ['19:03', 'When GTP is hydrolysed to GDP, the G protein turns off again.'],
    ['19:15', 'And phosphodiesterase breaks down cAMP.'],
    ['19:28', 'The balance between turning on and turning off sets the size of the response.'],
    ['19:34', 'The calcium pump uses ATP to push calcium back out of the cell.'],
    ['19:47', 'If the pump stops, cytosolic calcium stays high for a long time.'],
    ['20:03', 'Calcium ions relay signals in the same way, only much faster.'],
    ['20:16', 'That is because the calcium stored in the ER is released all at once.'],
    ['20:29', 'IP3 binds a receptor on the ER membrane and opens the channel.'],
    ['20:44', 'Next time we will look at each second messenger in detail.'],
  ];
  // The item panel's 본문 일치 rows are subtitle cues, whole (a snippet is cut from one cue's text only; the line clamp adds the
  // ellipsis when it does not fit): [time, text with <mark>, track]. 증폭 (one track) — the first three are the "time" scene.
  const timeMany = [
    ['3:12', '오늘은 신호가 단계마다 <mark>증폭</mark>되는 원리를 먼저 보겠습니다.'],
    ['5:48', '수용체 하나가 만드는 <mark>증폭</mark> 효과가 왜 중요한지 생각해 봅시다.'],
    ['9:30', '<mark>증폭</mark>이 없다면 세포는 아주 많은 수용체를 가져야 할 겁니다.'],
    ['12:04', '그림 6-3은 <mark>증폭</mark>이 일어나는 첫 단계를 보여 줍니다.'],
    ['14:51', `G${NBSP}단백질 단계의 <mark>증폭</mark> 배율은 대략 백 배라고 보면 됩니다.`],
    ['16:20', `이${NBSP}<mark>증폭</mark> 과정에 쓰이는 효소를 효과기라고 부릅니다.`],
    ['18:20', '그래서 이 단계에서 신호가 수백 배로 <mark>증폭</mark>됩니다.'],
    ['18:41', '이게 바로 <mark>증폭</mark> 배율이 곱해진다는 뜻입니다.'],
    ['21:07', '<mark>증폭</mark>된 cAMP는 단백질 인산화효소 A를 깨웁니다.'],
    ['23:45', '인산화효소 쪽에서 한 번 더 <mark>증폭</mark>이 일어납니다.'],
    ['25:18', '여기까지 합치면 <mark>증폭</mark> 배율이 수만 배에 이릅니다.'],
    ['27:35', '<mark>증폭</mark>된 신호는 핵까지 전달되어 유전자 발현을 바꿉니다.'],
    ['29:02', '칼슘 경로에서도 <mark>증폭</mark>의 원리는 같습니다.'],
    ['31:08', '단계마다 <mark>증폭</mark> 효소를 두는 편이 훨씬 효율적입니다.'],
    ['32:40', '<mark>증폭</mark>이 지나치면 세포가 과하게 반응하게 됩니다.'],
    ['34:52', '신호가 <mark>증폭</mark>되는 만큼 잡음도 같이 커집니다.'],
    ['36:10', '그래서 <mark>증폭</mark> 단계마다 억제 장치가 함께 있습니다.'],
    ['38:14', '칼슘으로 <mark>증폭</mark>되는 경로는 속도가 빨라서 근육 수축에 쓰입니다.'],
    ['41:27', '<mark>증폭</mark> 배율을 직접 재는 실험은 다음 주에 해 보겠습니다.'],
    ['44:03', '오늘 배운 <mark>증폭</mark>의 원리를 정리하면 세 가지입니다.'],
  ];
  // Two tracks (the query cAMP): a match is one cue of one track, so two tracks matching at the same start are two rows.
  const timeTwoTracks = [
    ['18:14', '효소 하나가 <mark>cAMP</mark>를 수백, 수천 개씩 만들어 냅니다.', '한국어'],
    ['18:14', 'One enzyme makes hundreds of <mark>cAMP</mark> molecules each time it fires.', '영어'],
    ['18:20', 'So this step turns one <mark>cAMP</mark> signal into hundreds more.', '영어'],
    ['19:15', '그리고 포스포다이에스터레이스가 <mark>cAMP</mark>를 분해하죠.', '한국어'],
  ];

  const memos = [
    { at: 0.16, color: 1 },
    { at: 0.33, color: 2 },
    { at: 0.352, color: 4 },
    { at: 0.61, color: 1 },
  ];


  // ── M8b (docs/superpowers/specs/2026-11-26-m8b-audio-video-tutor-design.md §15) ──────────────────────────────────────
  // The lecture's first half minute (the tutor reads it in the conversation scenes: "0:00–0:30 대본 읽음"), in front of the M8a track.
  const cues8b = [
    ['0:00', '오늘은 세포가 바깥에서 오는 신호를 어떻게 받아들이는지 살펴보겠습니다.'],
    ['0:12', '먼저 신호 분자가 세포막의 수용체에 붙는 단계부터 시작합니다.'],
    ['0:23', '수용체가 바뀌면 그 변화가 세포 안으로 이어집니다.'],
    ...cues8a,
  ];
  // The audio item (kind `audio`, an M4A: `audio/mp4`): the same lecture's recording; the title and length are what the table and the panel show.
  const audio8b = { id: 501, kind: 'audio', title: '세포막 강의 녹음', authors: '윤재하', year: 2025, progress: 35, added: '어제 오후 8:36', tags: [], mime: 'audio/mp4', length: '52:10' };
  // Sessions of the open time item (the reader sidebar's 세션 칸), newest first, grouped by day.
  const timeSessions = {
    video: [
      { group: '오늘', rows: [
        { title: '이 강의는 처음에 무엇부터 설명하나요?', at: '오전 9:31', current: true },
        { title: '18:20 근처에서 말한 ‘수백 배’가 무슨 뜻인가요?', at: '오전 8:50' },
      ] },
      { group: '어제', rows: [{ title: '칼슘 펌프 설명을 세 줄로 요약해 주세요', at: '오후 9:12' }] },
      { group: '2026. 11. 19.', rows: [{ title: 'IP₃는 어느 부분에서 나오나요?', at: '10월 22일' }] },
    ],
    audio: [
      { group: '오늘', rows: [
        { title: '이 녹음은 처음에 무엇부터 설명하나요?', at: '오전 9:31', current: true },
        { title: '세포막의 수용체는 어디서 나오나요?', at: '오전 8:50' },
      ] },
      { group: '어제', rows: [{ title: '칼슘 펌프 설명을 세 줄로 요약해 주세요', at: '오후 9:12' }] },
      { group: '2026. 11. 19.', rows: [{ title: 'IP₃는 어느 부분에서 나오나요?', at: '10월 22일' }] },
    ],
  };

  // Tutor (T1 mockup, tutor.html). The open PDF is 분자생물학 6장 at p. 42 (opened 오늘 오전 9:24);
  // the session started at 9:31. Pages and quotes are the PDF's own text (views.js pageBody 41–42).
  // A session is named after its first question (T1); the user can rename it.
  const tutor = {
    item: '분자생물학 6장 · 신호 전달',
    session: '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주세요',
    started: '오늘 오전 9:31',
    selection: { page: 42, text: '전체 증폭 배율은 각 단계 배율의 곱으로 근사할 수 있다.' },
    // Sessions of the open item, newest first, grouped by day. Rows show no time (the day group says the
    // day); `at` is the row's tooltip.
    itemSessions: [
      { group: '오늘', rows: [
        { title: '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주세요', at: '오전 9:31', current: true },
        { title: 'cAMP와 칼슘 이온은 어떻게 다른가요?', at: '오전 8:50', rename: true },
      ] },
      { group: '어제', rows: [{ title: '6.3절을 다섯 줄로 요약해 주세요', at: '오후 9:12' }] },
      { group: '지난 7일', rows: [
        { title: '연습 문제 3번 풀이가 맞는지 봐 주세요', at: '10월 22일' },
        { title: '그림 6-2는 어떻게 읽나요?', at: '10월 21일' },
      ] },
    ],
    // Library-wide sessions, grouped by item, item groups ordered by their latest session (no times: the
    // order is the information; the date is in the tooltip). Up to 5 items × 3 sessions.
    recentSessions: [
      { item: '분자생물학 6장 · 신호 전달', kind: 'pdf', rows: [
        { title: '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주세요', at: '오늘 오전 9:31' },
        { title: 'cAMP와 칼슘 이온은 어떻게 다른가요?', at: '오늘 오전 8:50' },
      ] },
      { item: 'G Protein–Coupled Receptor Dynamics in Live Cells', kind: 'pdf', rows: [{ title: '초록을 한국어로 정리해 주세요', at: '어제 오후 4:52' }] },
    ],
    // The detected agent (T1a: Claude Code only — Codex is out of T1a, Gemini CLI and opencode come later). The row has five
    // states (spec 4.3, in decision order); each has its row text (spec 13) and, where the user must act in a terminal, the
    // command to copy. Claude Code reaches Learn through a separate adapter (`adapter`), pinned by the spike.
    agents: [{ id: 'claude', name: 'Claude Code', status: 'ready' }],
    agentStates: {
      ready: { text: '바로 쓸 수 있습니다.' },
      adapter: {
        text: 'Learn과 연결하는 도구를 설치해야 합니다. 터미널에서 아래 명령을 실행한 뒤 다시 확인하세요. 설치할 때 약\u00a0350\u00a0MB를 내려받습니다.',
        cmd: 'npm install -g @agentclientprotocol/claude-agent-acp@0.103.0',
      },
      login: {
        text: 'Learn 전용 설정으로 한 번 로그인해야 합니다. 터미널에서 아래 명령을 실행한 뒤 다시 확인하세요.',
        cmd: 'CLAUDE_CONFIG_DIR="$HOME/Library/Application Support/Learn/Tutor/agents/claude" claude auth login', // macOS; under a non-home folder the full path
      },
      old: { text: 'Claude\u00a0Code\u00a02.1.318 이상과 연결\u00a0도구\u00a00.103.0 이상이 필요합니다. 업데이트한 뒤 다시 확인하세요.' },
      missing: {
        text: '설치되어 있지 않습니다. 터미널에서 아래 명령으로 설치한 뒤 다시 찾기를 누르세요. 연결 도구는 설치할 때 약\u00a0350\u00a0MB를 내려받습니다.',
        cmd: 'npm install -g @anthropic-ai/claude-code @agentclientprotocol/claude-agent-acp@0.103.0',
      },
    },
  };

  // M6 (docs/superpowers/specs/2026-10-31-m6-p1-gate-design.md §13). The trash holds 2 collection rows and 7
  // items (sidebar count 9, spec 4.3); the first three went together, so they share one deleted time.
  const trash = {
    // `count`: the items still in the library (a trashed collection's items stay there, spec 4.2).
    collections: [
      { name: '지난 학기 통계 스터디', count: 6, deleted: '2026. 10. 12.' },
      { name: '임시 모음', count: 3, deleted: '2026. 10. 3.' },
    ],
    items: [
      { id: 101, kind: 'pdf', title: '세포 호흡 요약 (작년 판)', authors: '김하린', year: 2025, progress: null, added: '2026. 9. 1.', deleted: '오늘 오전 9:12', tags: [] },
      { id: 102, kind: 'video', title: '강의 03 · 막 단백질 (재업로드)', authors: '윤재하', year: 2025, progress: null, added: '2026. 10. 7.', deleted: '오늘 오전 9:12', tags: [] },
      { id: 103, kind: 'pdf', title: 'Signal Transduction Problem Set (draft)', authors: 'Okafor', year: 2023, progress: 12, added: '2026. 9. 8.', deleted: '오늘 오전 9:12', tags: [] },
      { id: 104, kind: 'pdf', title: '중간고사 대비 문제 풀이 (초안)', authors: '김하린', year: 2026, progress: 20, added: '2026. 10. 2.', deleted: '어제 오후 6:05', tags: [2] },
      { id: 105, kind: 'pdf', title: '실험 1 · 시약 준비', authors: '연구실 공용', year: 2026, progress: 100, added: '2026. 9. 14.', deleted: '2026. 10. 18.', tags: [] },
      { id: 106, kind: 'pdf', title: '통계 과제 2 풀이', authors: '배유나', year: 2026, progress: null, added: '2026. 9. 30.', deleted: '2026. 10. 15.', tags: [] },
      { id: 107, kind: 'pdf', title: '학회 포스터 초안', authors: '정민호', year: 2026, progress: null, added: '2026. 9. 20.', deleted: '2026. 10. 9.', tags: [] },
    ],
    // The selected trashed item's panel (read-only).
    selected: {
      kind: 'PDF 문서',
      pages: 24,
      title: '세포 호흡 요약 (작년 판)',
      authors: '김하린',
      year: 2025,
      deleted: '오늘 오전 9:12',
      info: [
        ['저자', '김하린'],
        ['연도', '2025'],
        ['쪽수', '24쪽'],
        ['언어', '한국어'],
        ['추가일', '2026. 9. 1. 오후 3:20'],
        ['수정일', '2026. 9. 1. 오후 3:20'],
      ],
      file: [
        ['보관', '복사본 · 라이브러리 안'],
        ['크기', '1.8 MB'],
        ['원래 이름', 'cell-respiration-2025.pdf'],
      ],
      sha: '4be1c09d…',
      shaFull: '4be1c09d73a2f5e86b0d14c9a7e3f2b58d61c0a94e7f3b2d5c8a1e6f09b4d7c2',
      plainTags: ['기말'],
      collections: [['분자생물학']],
    },
  };

  // 중복 항목 (M5): two groups of the same file — 2 + 3 items (sidebar count 5). The view keeps a group's rows together
  // whatever the sort (here 추가일, newest first, inside and between groups); `kept` = the earliest import, which stays.
  const duplicates = [
    { id: 203, kind: 'pdf', title: '분자생물학 6장 · 신호 전달', authors: '한서진 외', year: 2024, progress: null, added: '오늘 오전 9:02', tags: [] },
    { id: 1, kind: 'pdf', title: '분자생물학 6장 · 신호 전달', authors: '한서진 외', year: 2024, progress: 62, added: '어제 오후 8:40', tags: [1, 2], kept: true },
    { id: 202, kind: 'pdf', title: 'Kinase Cascades: A Primer', authors: 'Marlowe', year: 2021, progress: null, added: '어제 오후 4:12', tags: [4], groupStart: true },
    { id: 201, kind: 'pdf', title: 'Kinase Cascades: A Primer', authors: 'Marlowe', year: 2021, progress: null, added: '2026. 10. 19.', tags: [] },
    { id: 6, kind: 'pdf', title: 'Kinase Cascades: A Primer', authors: 'Marlowe', year: 2021, progress: 100, added: '2026. 10. 16.', tags: [], kept: true },
  ];

  // An item with one copy that another app changed (spec 6): `<제목> (수정본 YYYY-MM-DD HHmm).<확장자>`.
  const edited = {
    row: { id: 301, kind: 'pdf', title: '세포생물학 3장', authors: '배유나', year: 2023, progress: 64, added: '2026. 10. 13.', tags: [4] },
    selected: {
      kind: 'PDF 문서',
      pages: 52,
      title: '세포생물학 3장',
      authors: '배유나',
      year: 2023,
      reading: { page: 33, pages: 52, percent: 64, opened: '어제 오후 2:05' },
      info: [
        ['저자', '배유나'],
        ['연도', '2023'],
        ['쪽수', '52쪽'],
        ['언어', '한국어'],
        ['추가일', '2026. 10. 13. 오전 10:48'],
        ['수정일', '2026. 10. 13. 오전 10:48'],
      ],
      file: [
        ['보관', '복사본 · 라이브러리 안'],
        ['크기', '6.3 MB'],
        ['원래 이름', 'cellbio_ch03.pdf'],
      ],
      tags: [4],
      sha: 'd07a5e31…',
      shaFull: 'd07a5e3194c2b8f60e1a7d53c9b4f2e8a6d01c7395e4b2f8a0c6d1e93b7f5a24',
      plainTags: ['세포 주기'],
      collections: [['분자생물학', '7장 · 세포 주기']],
      copies: [{ name: '세포생물학 3장 (수정본 2026-10-30 1412).pdf', at: '2026. 10. 30. 오후 2:12' }],
    },
  };

  // M7c (docs/superpowers/specs/2026-11-08-m7c-images-search-perf-design.md §12): image rows of the library, the image the
  // item panel and the reader show (a 4032 × 3024 photo drawn by the mockup itself), and the 본문 일치 pieces.
  const imageRows = [
    { id: 401, kind: 'image', title: '수용체 분포 형광 현미경 사진', authors: '연구실 공용', year: 2026, progress: 100, added: '어제 오후 8:36', tags: [], w: 4032, h: 3024 },
    { id: 402, kind: 'image', title: '세포막 수용체 모식도', authors: '배유나', year: 2025, progress: null, added: '어제 오후 8:34', tags: [2], w: 1920, h: 1080 },
    { id: 403, kind: 'image', title: '웨스턴 블롯 결과 스캔', authors: '연구실 공용', year: 2026, progress: 100, added: '2026. 10. 17.', tags: [], w: 2480, h: 3508 },
  ];
  const imageItem = {
    image: true,
    kind: '이미지',
    kindIcon: 'image',
    kindText: '이미지\u00a0· 4032\u00a0×\u00a03024',
    title: '수용체 분포 형광 현미경 사진',
    authors: '연구실 공용',
    year: 2026,
    info: [['저자', '연구실 공용'], ['연도', '2026'], ['추가일', '어제 오후 8:36']],
    reading: { done: true, opened: '어제' },
    file: [['보관', '복사본 · 라이브러리 안'], ['크기', '6.8 MB'], ['원래 이름', 'receptor_fluorescence_0412.jpg']],
    sha: '7e20c4b9…',
    shaFull: '7e20c4b9a15d3f68e0b27c41d9a6f3e5081b4c7da29e6f10b35d8c4a7e2f9013',
    tags: [],
    plainTags: ['수용체', '실험'],
    collections: [['분자생물학'], ['분자생물학', '실험 노트']],
  };
  // 본문 일치 snippets (fictional): the page and a short passage around the word, as the extractor cuts it.
  const snippets = [
    '…수용체를 <mark>형광</mark> 단백질에 이어 붙이면 살아 있는 세포에서 수용체의 위치를 따라갈 수 있다. 이때 …',
    '…<mark>형광</mark> 공명 에너지 전이는 두 단백질이 10\u00a0나노미터 안에 있을 때만 일어나므로 상호작용의 …',
    '…칼슘 농도가 오르면 <mark>형광</mark> 세기가 커지는 지시약을 넣어 2차 전령의 변화를 실시간으로 …',
    '…그림 6-4의 <mark>형광</mark> 사진에서 초록 신호는 세포막에, 붉은 신호는 핵 주변에 모여 있다. …',
    '…항체에 <mark>형광</mark> 물질을 붙여 수용체가 놓인 자리를 표시하는 방법을 면역 <mark>형광</mark> 염색이라고 한다. …',
    '…<mark>형광</mark> 세기를 시간에 따라 재면 cAMP가 만들어지고 사라지는 속도를 비교할 수 있다. …',
  ];
  const matchPages = [12, 14, 15, 21, 22, 27, 28, 30, 31, 33, 35, 36, 38, 40, 41, 44, 47, 49, 52, 55];

  // ── T1b (docs/superpowers/specs/2026-11-26-t1b-tutor-design.md §15) ─────────────────────────────────────────────
  // One session over three materials: A = the open PDF (68 pages, the session's home), B = the lecture recording (a video), C = a second
  // PDF (12 pages). Keys are the session's own and never change (spec 5.2). The five passages are what the basket holds, in the order
  // they were attached; each may carry its own question (spec 3.1, the controller's review ①).
  const t1b = {
    A: tutor.item,
    B: '세포막 강의',
    C: '세포 신호 전달 리뷰',
    pagesC: 12,
    // `text`: a PDF span · `cues`: transcript sentences · `region`: a drawn region of a page · `frame`: the playing video's picture.
    passages: [
      { n: 1, kind: 'text', key: 'A', page: 42, label: '42쪽', text: '전체 증폭 배율은 각 단계 배율의 곱으로 근사할 수 있다.', q: '이 근사는 언제까지 맞나요?' },
      { n: 2, kind: 'region', key: 'A', page: 7, label: '7쪽 영역', text: '', q: null },
      { n: 3, kind: 'frame', key: 'B', at: '18:20', label: '지금 화면 · 18:20', text: '', q: null },
      { n: 4, kind: 'cues', key: 'B', label: '18:20–18:42', text: '그래서 이 단계에서 신호가 수백 배로 증폭됩니다. 교과서 42쪽 그림 6-4를 같이 보시면 단계마다 화살표가 굵어지죠. 이게 바로 증폭 배율이 곱해진다는 뜻입니다.', q: '강의의 수백 배와 교재의 만 배는 어떻게 다른가요?' },
      { n: 5, kind: 'text', key: 'A', page: 41, label: '41쪽', text: '경로의 각 단계는 신호를 키우거나, 다른 경로의 신호와 합치거나, 신호를 세포의 여러 부분으로 나누어 보내는 역할을 한다.', q: null },
    ],
    // The overall question, and the passages' own questions as the user's bubble shows them.
    overall: '두 자료가 증폭을 같은 방식으로 설명하나요?',
    // Sessions seen by the palette and the lists: one over three materials, and the ordinary ones.
    multi: { title: '교재의 증폭 배율과 강의의 설명을 비교해 주세요', at: '오늘 오전 9:31', n: 3 },
    paletteSessions: [
      { name: '세포막 강의와 교재가 신호 증폭을 어떻게 설명하는지 비교해 주세요', kind: 'multi', home: '분자생물학 6장 · 신호 전달', others: 2, at: '오늘 오전 9:31' },
      { name: '신호를 끄는 반응이 없으면 배율이 끝없이 커지나요?', kind: 'single', home: '분자생물학 6장 · 신호 전달', others: 0, at: '오늘 오전 8:50' },
      { name: '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주세요', kind: 'single', home: '분자생물학 6장 · 신호 전달', others: 0, at: '어제 오후 9:12', byQuestion: true },
      { name: '신호 전달 경로를 세 줄로 정리해 주세요', kind: 'fake', home: '강의 04 · 세포 신호', others: 0, at: '2026. 10. 12.' },
      { name: '수용체가 신호를 받는 순서를 알려 주세요', kind: 'single', home: '강의 04 · 세포 신호', others: 0, at: '2026. 10. 12.' },
    ],
  };

  // ── M9a (docs/superpowers/specs/2026-11-27-m9-annotations-proposals-design.md §18): the annotations ──────────────────────────
  // The 필기 칸 of the textbook: 12 rows on five pages (spec 8.3). `type`: highlight | underline | note | ink (`strokes` = 펜 필기 N획).
  // `color` = the tag position 1–8. A highlight or an underline may carry a note (`note`); `quote` is the text it covers.
  const notes9a = {
    rows: [
      { id: 'a1', page: 12, type: 'highlight', color: 1, quote: '수용체에 신호 분자가 결합하면 수용체의 입체 구조가 바뀌고, 이 변화가 세포질 쪽에 있는 단백질을 활성화한다.', note: '' },
      { id: 'a2', page: 12, type: 'underline', color: 4, quote: '활성화된 단백질은 다시 다른 단백질을 활성화하거나 작은 분자를 만들어 신호를 이어 간다.', note: '연쇄 반응이라는 말의 뜻' },
      { id: 'a3', page: 31, type: 'note', color: 7, text: '시험에 나온다고 하셨던 부분. 증폭 배율이 같은 말인지 튜터에게 물어볼 것.' },
      {
        id: 'a4', page: 31, type: 'highlight', color: 2,
        quote: '각 단계에서 활성화된 분자는 다음 단계의 분자를 여러 개 활성화하므로, 처음의 작은 신호는 단계를 거칠수록 커진다. 하나의 활성 수용체는 결합해 있는 동안 수백 개의 G 단백질을 활성화할 수 있고, 활성화된 아데닐산 고리화효소 하나는 1초에 수천 개의 cAMP를 만든다.',
        note: '강의 18:20의 슬라이드와 같은 계산이다. 수용체 하나에서 G 단백질 수백 개, 거기서 cAMP 수천 개가 나오는데, 교재는 이것을 단계마다 곱해지는 배율로 설명하고 강의는 같은 그림을 화살표의 굵기로 보여 준다. 두 설명이 같은 말인지 튜터에게 물어볼 것.',
      },
      { id: 'a7', page: 42, type: 'note', color: 3, text: '그림 6-4의 화살표 굵기가 신호의 세기.' },
      { id: 'a6', page: 42, type: 'highlight', color: 1, quote: '하나의 활성 수용체는 결합해 있는 동안 수백 개의 G 단백질을 활성화할 수 있고', note: '증폭 배율 = 단계 배율의 곱' },
      { id: 'a5', page: 42, type: 'ink', color: 2, strokes: 4 },
      { id: 'a8', page: 42, type: 'underline', color: 5, quote: '실제 세포에서는 신호를 끄는 반응이 동시에 일어나므로 배율은 이보다 작다.', note: '' },
      { id: 'a9', page: 44, type: 'highlight', color: 6, quote: 'G 단백질 연결 수용체는 일곱 번 세포막을 통과하는 구조를 가진 수용체로', note: '' },
      { id: 'a10', page: 44, type: 'note', color: 8, text: '빛, 냄새, 맛을 감지하는 수용체도 같은 무리.' },
      { id: 'a11', page: 51, type: 'underline', color: 3, quote: '평소에는 세포질의 칼슘 농도가 매우 낮게 유지되지만', note: '' },
      { id: 'a12', page: 51, type: 'ink', color: 2, strokes: 2 },
    ],
  };
  // The 시간 메모 칸 of lecture 04 (52:10): three memos and two still-frame cards (spec 9.4, 10.5). `ms` is the start in seconds.
  const memos9a = [
    { id: 'm1', at: '3:12', sec: 192, type: 'memo', color: 1, text: '수용체와 리간드가 열쇠와 자물쇠처럼 맞아야 한다고 설명. 시험에 비유로 나온다고 함.' },
    { id: 'm2', at: '8:40', sec: 520, type: 'memo', color: 4, text: 'G 단백질이 GDP를 놓고 GTP를 잡는 단계. 다시 볼 것.' },
    { id: 'c1', at: '18:20', sec: 1100, type: 'frame', color: 2, text: '화살표가 굵어지는 만큼 신호가 커진다' },
    { id: 'm3', at: '18:29', sec: 1109, type: 'memo', color: 7, text: '100 × 100 = 10,000배 — 교재 42쪽과 같은 계산' },
    { id: 'c2', at: '27:35', sec: 1655, type: 'frame', color: 3, text: '' },
  ];

  // ── M9b (same spec §13, §18 M9b ①–⑤): the tutor's proposals ──────────────────────────────────────────────────────────────
  // What the agent proposed (model output — drawn as text nodes, line breaks kept). A note's place is a paragraph or a cue
  // ("42쪽 ¶3" · "18:20"), a check question's a page or a cue ("42쪽" · "18:29"); `long` is past eight lines (더 보기).
  const m9b = {
    note: '증폭 배율 = 각 단계 배율의 곱\n수용체 하나 → G 단백질 약 100개\n고리화효소 하나 → cAMP 약 100개\n두 단계로 100 × 100 = 10,000배. 실제로는 끄는 반응 때문에 더 작다.',
    check: { q: '수용체 하나가 G 단백질 50개를 켜고, 고리화효소 하나가 cAMP 200개를 만든다면 두 단계의 배율은 얼마입니까?', a: '50 × 200 = 10,000배' },
    long:
      '연쇄 반응과 증폭 배율 정리\n' +
      '1. 신호 분자 하나가 수용체에 붙으면 세포 안에서 효소 반응이 차례로 일어난다.\n' +
      '2. 각 단계에서 켜진 분자는 다음 단계의 분자를 여러 개씩 켠다 — 배율은 더해지지 않고 곱해진다.\n' +
      '3. 활성 수용체 하나 → G 단백질 수백 개, 고리화효소 하나 → 1초에 cAMP 수천 개.\n' +
      '4. 두 단계만 곱해도 100 × 100 = 10,000배.\n' +
      '5. 실제 세포에서는 신호를 끄는 반응이 동시에 일어나 배율이 이보다 작다.\n' +
      '6. 신호의 세기는 증폭뿐 아니라 각 분자가 켜져 있는 시간에도 달려 있다.',
    note41: '경로의 각 단계가 하는 일 — 신호를 키우기 · 다른 경로의 신호와 합치기 · 세포의 여러 부분으로 나누어 보내기.',
    check2: { q: '신호를 끄는 반응이 없다면 배율은 어떻게 됩니까? 실제 세포에서는 왜 그렇지 않습니까?', a: '단계 배율의 곱만큼 커진다. 실제로는 G 단백질의 GTP 가수분해처럼 신호를 끄는 반응이 동시에 일어나 배율이 작아진다.' },
    note43: 'G 단백질 연결 수용체 — 세포막을 일곱 번 통과하는 수용체. 사람 유전체에서 가장 큰 수용체 무리.',
    noteC: '리뷰 3쪽: 2차 전령은 cAMP · 칼슘 이온 · IP3 세 가지로 나눈다.',
    // The lecture (a time material): a note at 18:20 (saved as a time memo) and a check question at 18:29.
    timeNote: '신호가 단계마다 수백 배로 커진다.\n교재 42쪽 그림 6-4와 같은 그림 — 화살표의 굵기가 신호의 세기.',
    timeCheck: { q: '강의에서 그림 6-4의 화살표가 단계마다 굵어지는 것은 무엇을 뜻합니까?', a: '각 단계에서 켜지는 분자의 수가 늘어 신호가 커진다(증폭)는 것.' },
    // The 필기 칸 of the textbook after two check questions and one tutor note were saved (spec 13.7, 13.8).
    cards: [
      { id: 'k2', page: 12, q: '수용체에 신호 분자가 결합하면 수용체에서 무엇이 바뀝니까?', a: '수용체의 입체 구조가 바뀌어 세포질 쪽에 있는 단백질을 활성화한다.' },
      { id: 'k1', page: 42, q: '수용체 하나가 G 단백질 50개를 켜고, 고리화효소 하나가 cAMP 200개를 만든다면 두 단계의 배율은 얼마입니까?', a: '50 × 200 = 10,000배' },
    ],
    tutorNote: { id: 't1', page: 42, type: 'note', color: 1, origin: 'tutor', text: '증폭 배율 = 각 단계 배율의 곱. 두 단계로 100 × 100 = 10,000배. 실제로는 끄는 반응 때문에 더 작다.' },
  };

  return { m9b, notes9a, memos9a, t1b, imageRows, imageItem, snippets, matchPages, tags, plainTags, dimTags, collections, items, selectedItem, outline, cues, cues8a, cues8b, audio8b, timeSessions, cueLong, cueLong3, cuesEn, timeMany, timeTwoTracks, memos, tutor, trash, duplicates, edited };
})();
