# M9b — 튜터 제안 카드 · 확인 문제 목록 · 세션 내보내기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 작업마다 아래 "검토 절차"를 따른다.

**Goal:** 튜터에게 "이걸 노트로 정리해 주세요", "확인 문제 하나 내 주세요"라고 하면 답 아래에 노트 제안 · 확인 문제 제안 카드가 선다. 카드의 자리 칩은 튜터가 그 답에서 읽은 쪽 · 문단 · 시각이고, "노트로 저장"은 그 자리의 노트(시간 자료면 시간 메모), "문제로 저장"은 그 자료의 확인 문제가 된다. 고치고 · 버리고 · 되살릴 수 있으며, 받아들이지 않은 제안은 필기도 카드도 만들지 않는다. 확인 문제는 필기 칸 · 시간 메모 칸에 정답을 접은 채 서고, 세션 하나를 Markdown으로 내보낸다. 이 모두로 M9b(P3 몫 — spec-amendments 7절)를 Linux CI와 Mac `all`(증거 suite `m9b`)에서 닫는다.

**Architecture:**
- **도구(main):** Learn MCP 도구 `propose` 하나(`kind` 'note' | 'check' — N31)가 `TUTOR_TOOLS` 끝에 들고 모든 범위의 도구 목록에 선다. `MT/propose.ts`가 서버 한 곳에서 검사한다 — 턴, 표기 하나(`CITE_RE`), 자료(표기의 키 → `material` → `item` → A, `guardToolArgs`), 자리 검증(`checkCitations(표기, readUnits(답), 범위의 자료)` — 그 턴에 읽은 곳만, N32), 한 답 넷, 글. 통과하면 같은 동기 호출 안에서 `message_proposals` 행(인용 칩과 같은 공유 자리 앵커)을 쓰고, 거절 · 실패도 `tool_reads`에 남으며, 렌더러에 `tutor:turn { kind: 'proposal' }`을 보낸다.
- **저장(DB):** 표는 이미 009에 있다(N2 — 마이그레이션 없음). 새 `DB/proposals.ts`가 제안 쓰기 · 읽기 · 받아들이기를 맡고 `ConversationsRepository`가 명세의 이름(`addProposal` · `proposals` · `decideProposal`)으로 부른다. 받아들이기는 트랜잭션 하나로 필기만의 새 앵커(N5)와 노트(PDF: 쪽 앵커 + 본문의 `para` — N33) · 시간 메모 · 카드를 쓰고 제안 행을 `accepted`로 둔다. 커밋 뒤 `annotations:changed { reason: 'accepted' }`.
- **화면(`RT` · `RA` · `RP` · `RV`):** `RT/ProposalCard.tsx`가 답 글 아래에 카드(머리 · 자리 칩 · 몸 · 접힌 정답 · 동작 줄)와 상태 줄을 그린다. 받아들인 PDF 노트는 쪽 앵커라 13.7의 자리(문단 첫 줄 앞 14pt, 아니면 쪽의 왼쪽 위 24pt · 24pt)에 표지로 서고, 확인 문제는 필기 칸 · 시간 메모 칸의 `RA/CardRow.tsx`로 선다(⌫ · ⌘Z는 `deleteCard` · `restoreCard` 연산 — N40).
- **내보내기(`L` · main):** 순수 함수 `sessionMarkdown(thread, o)`가 12.2의 꺾기 규칙으로 질문 · 답(확인된 인용 "(42쪽 ¶3)", 아니면 "(출처 없음)") · 제안의 상태를 쓰고, `sessions:export`가 저장 패널 → 원자적 쓰기를 한다.
- **M9a 이월:** 렌더러 필기 저장소 R2-1 · R2-2 · R2-3, DB 시험 훅의 main 턴, `plant`의 한 번 읽기, 본문 추출 루프의 다시 시작, `attachedAnchorsOf`의 제안 앵커, 정리 스냅숏의 `annotations:changed`, frame-ready의 나눔.

**Tech Stack:**
- 앱: Electron 44.9.1(main은 Node 24.22), React 19.3.1, TypeScript 7.0.2, electron-vite 6.0.0, react-aria-components 1.22.1, lucide-react 1.60.0(`StickyNote`, `ListChecks`, `CircleCheck`, `CircleSlash`, `ChevronRight`, `ChevronDown`, `FileDown`).
- 상태 · 데이터: zustand 5.0.15, zod 4.6.7, better-sqlite3 13.0.3, @tanstack/react-query 5.104.5, pdfjs-dist(지금 판 그대로).
- 시험 · 도구: Playwright 1.64.1, vitest 5.0.5, pnpm 10.15.1.
- **새 런타임 의존성 없음.**

**Spec:** 아래를 함께 본다.
- `docs/superpowers/specs/2026-11-27-m9-annotations-proposals-design.md`(아래 "명세"), 커밋 c29bd465. 0절의 자율 결정 · 컨트롤러 검토 ①–⑦ · 2026-12-11의 네 줄과 본문의 자율 판정 N1–N40이 정본이다. 이 계획의 일은 절 머리에 [M9b]를 단 13절과 15 · 16 · 17 · 18 · 19 · 20절의 M9b 줄, 22절의 M9b 몫이다. 14절의 표 둘(`cards` · `message_proposals`)은 M9a의 009가 이미 만들었다.
- `docs/spec-amendments.md` 19절 A(M9a의 판정 — M9b를 묶는 것: A6 P-4 · P-5 · P-9 · P-28, A7 R-X34, A8 "무대의 포커스 고리" · "누름은 조용함을 그대로 둔다" · "Mac 러너의 창을 Linux에서" · "Mac 한도"), 19절 B는 이 계획의 Task 17이 쓴다.
- `docs/superpowers/plans/2026-12-02-m9a-annotations.md`(아래 "M9a 계획") — 모양과 Global Constraints의 원본.
- T1b 명세 · 계획(`CITE_RE` · `readUnits` · `checkCitations` · `citationCopyText` · `paragraphMark.ts` · 자료 키), T1a 명세(J2 세션 내보내기 · 5.1 느슨한 읽기 · 22절 10 확인 문제 정답), M8b 명세(`timeAnchorIn` · 시간 칩).
- `docs/design/design-spec.md`(아래 "디자인 명세") 2.6 · 6 · 7.3 · 9 · 10.3 · 10.4 · 10.9, ADR-0002 · 0005 · 0009 · 0010 · 0013(`docs/decisions/`).
- Task 1에서 컨트롤러가 승인하는 M9b 목업.

코드 사실은 계획을 쓸 때 m9b 워크트리 2bf23c2(`m9b-proposals` — M9a를 마친 `m9-notes`에서 만듦)에서 확인했다. 명세의 줄 번호는 M8a Task 10 코드의 것이라 아래가 지금 자리다(작업 본문은 이 자리를 쓴다):
- 튜터 도메인(`D/tutor.ts`): `TUTOR_TOOLS` `:13`, `TUTOR_LIMITS` `:30`, `MessageView` `:96`, `TutorTurnEvent` `:131`, `TutorEnvelope` `:160`, `tutorEnvelope`(두 refine — 도구마다의 갈래 표는 첫 refine `:215-222`에만) `:196-240`, `sessionsImageInput` · 입력들 `:289-337`(`sessionIdInput` `:315`). 인용(`D/citations.ts`): `CITE_RE` `:5`, `citeOfMatch` `:13`, `citeToken` · `timeCiteToken` `:20-22`, `storedCiteKey` `:60`, `ReadUnits` `:85`, `CiteMaterials` `:105`, `checkCitations` `:158`, `citationCopyText` `:215`. 필기(`D/annotations.ts`): `NoteBody`(`para` 있음) `:31`, `annotationShape`(노트에 `pdfPageAnchor` 허용 `:100`) `:118`, `AnnotationsChanged` `:216`. `D/errors.ts`: `ERROR_CODES`(`VERSION_CONFLICT` · `LIMIT_REACHED` 있음, `CONFLICT` 없음) `:1-15`. `D/commands.ts`: `CONTEXT_MENU_KINDS` `:186`, `session.rename` `:694`, `annotation.*` `:806-809`, 규칙 `:1171-1189`. `D/ipc.ts`: `showContextMenuInput`의 `annotation` 갈래 `:292`, `tutor` · `sessions` · `annotations` 이름공간 `:534-587`.
- main 튜터(`MT`): `tools.ts` — `TOOL_INPUTS` `:23`, `toolInputSchemas` `:34`, `TOOL_DESCRIPTIONS` `:42`, `TOOL_ANNOTATIONS`(하나뿐) `:67`, `ReadCode` `:90`, `SAY` `:95`, `row` · `failed` `:152-155`, `callTool` `:585`; `scope.ts` — `toolsOf` `:112`, `guardToolArgs` `:135`, `materialOfArgs` `:123`; `call.ts` — `createTutorCall`(도구 기록 · 칩 알림); `mcp/server.ts` — `toolDefinition`(읽기 전용 표시만 받음) `:53-62`, `toolsList` `min(2)` `:70`, `toolDefinitions` `:89`; `agents/isolation.ts:91` `LEARN_TOOLS`; `prompts.ts` — `timeLines` `:10` · `multiLines` `:25` · `pdfLines` `:55`(끝 두 줄이 "Write nothing before…" · "Answer in the language…"); `facts.ts` — `paragraphFactsOf` `:16`, `citeMaterialsOf` `:109`; `turn.ts` — `verifiedSources`(라벨 규칙) `:72-93`; `fake-agent/fake-agent.ts` — `FAKE_SCRIPTS`(스물다섯) `:18`, `type Tool` `:39`, `ReadPage`(`cite` = 마크가 있으면 첫 문단) `:46`, `OTHER_ITEM` `:65`, `SAY` `:82`, `pageToken` · `keyed` · `forMaterial` `:191-194`, `pagesOf` `:264`, `cuesOf` `:323`, `tool()` `:594`, `answer` `:651`, `timeAnswer` `:710`, `inject` `:793`, `play` `:972`; `acp-contract.test.ts` — `CASES`(대본마다 하나) `:578`, `it.each(FAKE_SCRIPTS…)` `:1060`, 영상 묶음 `:1324`; `acp.live.test.ts`; `agents/catalog.ts`(main이 아는 에이전트 이름은 'Claude Code'뿐 — "가짜 에이전트"는 렌더러 글에만).
- main 그 밖: `M/index.ts:590-604`(`createTutorCall` · `createMcpServer`의 `call` — 단계 이름 `timeLastAsync`), `M/ipc/tutor.ts:14-22`, `M/ipc/sessions.ts:27-60`, `M/ipc/annotations.ts`(`exportUnsaved`의 저장 패널 `:99-125` · `exportMarkdown`의 저장 패널 · 다시 읽기 · `rememberExport` 꼴 `:128-200`, 비공개 `shownTime` `:46`, `annotations:changed` 보내기 `:83-86`), `M/ipc/ui.ts:26-29`(필기 메뉴의 `color`를 메뉴에 넘김), `M/ipc/channel-kinds.ts:96-104`(튜터는 `MAIN`), `M/strings.ts` — `notesExport` `:81`, `tutor.pageLabel` · `paragraphLabel` `:208-215`, `M/test-hooks.ts` — `LearnTestHooks`(`cards` `:611`) · 구현(`cards` `:878`), `M/text/scheduler.ts` — `runLoop`의 `catch`(멈추고 끝) `:336-347`.
- DB: `DB/conversations-repository.ts` — `retryTurn` `:316-342`, `readUnits` `:407`, `finishTurn`(쪽 · 시간 앵커 찾거나 만들기) `:444`, `paragraphOf`(비공개 메서드, `headOf` 16 code point) `:483`, `dropBeforeAnswer` `:490-512`, `addToolRead` `:514`, `thread` `:709-759`, `repairAtStartup` `:781-793`; `DB/anchor-sweep.ts` — `ANCHOR_IN_USE`(제안 · 카드 이미 셈 — M9a P-9) `:4-6`, `attachedAnchorsOf`(제안 없음) `:20-27`; `DB/anchors-repository.ts` — `insertAnchor` `:32`, `pageAnchorIn` `:49`, `timeAnchorIn` `:59`; `DB/annotations-repository.ts` — `create`(쪽 노트 거절 `:195`) `:176-214`(카드를 만드는 연산은 없다 — N40), `toggle`(카드의 지우기 · 되살리기) `:241-250`, `sweepDeleted` `:106`; `DB/trash.ts:140`(`attachedAnchorsOf`를 부름). 009의 `cards` · `message_proposals`(CHECK 넷) — `DB/migrations/009-annotations.ts:76-117`.
- `L`: `L/notes-export.ts` — `inline`(비공개) `:42`, `escapeLine` `:51`, `linesOf` · `block` · `quote`(같은 파일 안 — 내보내지 않음) `:64-69`; `L/atomic-write.ts:11`(`writeFileAtomic`).
- 렌더러: `RT/Bubble.tsx` — `CiteTarget` `:31-55`, `TutorBubble` `:118-211`; `RT/useTurnEvents.ts` — `applyTurnEvent` `:17-24`; `RT/useSessionThread.ts` — `LiveTurn` `:11-22`, `liveOver` `:35`; `RT/toolChips.ts` — `mergeChips` `:48-95`(모르는 도구의 `ok`는 끝 갈래에서 "위치 확인"이 된다); `RT/citeState.ts` — `pageSourceState` · `timeSourceState`; `RT/CitationChip.tsx:29`; `RT/ConsentCard.tsx`; `R/strings/tutor.ts` — `consent.tools` `:50`, `tools` `:161-200`, `AGENT_NAMES` `:17`; `R/strings/strings.test.ts:65`(`COMPOUNDS`); `R/data/queries.ts` — `keys.organize` `:37`, `keys.sessionThread` `:51`; `RA/annotationStore.ts` — `pump`의 "태어나지 않음" 걸음 `:262-270`, `setAside` `:284-300`, `retry`의 `moved` `:595`, `bindAnnotationEvents` `:624`, 저장소의 `apply` 감쌈 `:648-658`; `RA/saveQueue.ts`(`PendingOp` · `mergePending` · `toWireOps`); `RA/undo.ts`(`inverseOf`); `RA/notesPaneRows.ts`(`PaneFilter` · `paneLines`); `RA/NotesPane.tsx`(`KINDS` `:27`); `RV/memoRows.ts`(`memoLines`); `RV/MemosPane.tsx`; `RP/annotationLayer.ts` — `pageShapes`의 노트 갈래 `:209-215`(쪽 앵커의 노트면 `anchor.quads[0]`에서 **던진다** — 건너뛰지 않는다, 사전 점검 D-3), `noteMarkCentre` `:222`(시험 밖에서 쓰지 않음); `RP/selectionAnchor.ts` — `ItemGeom` `:25`, `LoadedText` `:31`, `pageTextOf` `:65`; `RP/paragraphMark.ts:24`(`mapParagraph`); `RP/readerStore.ts:95-106`(`PendingJump`의 `annotation` 갈래 있음), 그 보류 이동을 읽는 곳 `RP/PdfReader.tsx:78` · `RV/VideoReader.tsx:166`; `RA/selectedActions.ts:16`(`deleteSelected` — `annotation.delete`의 처리기, `R/app/MainWindow.tsx:783`이 부름); `RV/frameCard.ts:56`(`makeFrameCard`, `captureFrame` `:69`); `R/ui/perfMarks.ts`(`PerfMark` 합집합 `:27`, `perfMarkLatest` `:64`); `R/library/exportNotes.ts`(`ExportNotesDeps` — 패널이 창을 붙드는 동안의 꼴).
- 시험: `E/helpers.ts` — `fromMainLoop`(문서 주석이 이유) `:2065-2079`, `whenFree` `:2218`, `seedBodyText` `:2061`; `E/annotation-helpers.ts`(자기 `whenFree` · 훅 여덟); `E/annotations.spec.ts:69`(`plant` — 고르기와 앵커 읽기가 두 `evaluate`); `E/m9a-scenes.ts:95-115`(`plant` — 한 번에, 다시 시도); `E/tutor-helpers.ts`(`nextFakeScript` · `askViaApi` · `turnEnded` · `holdAtTool`(달리는 칩에서 붙듦) · `holdAnswerAfter` · `holdAnswerAtText` `:271`); `E/visual/tour.ts:45`(훅을 바로 부름); `E/tutor-scene.ts`(`PARAGRAPHS` · `LECTURE`); `E/commands-coverage.spec.ts:156`(`M9A_COMMANDS`); `E/backup.spec.ts:396-431`(카드 · 제안 0으로만 셈); `V/budget.ts:166-209`(`M9A_BUDGET_MS` · `m9aLimits`); `V/tutor-perf.evidence.ts`; `V/annotation-perf.evidence.ts:576-596`(`frameReady`); `V/m9a-shots.evidence.ts`(`switchDisplayFor`); `E/mac-keys.unit.ts`(정적 가드의 꼴).
- 목업: `docs/design/mockups/assets/views.js` — 제안 카드(T1a — `unverifiedAnchor` 포함) `:3231-3250`, 상태 7의 카드 판 `:3491-3511`, 동의 카드 `:3138-3146`, 세션 메뉴(내보내기 없음 — 주석이 "그리지 않는다") `:3121-3128`, `pdf9a` `:5135`, `notesPane9a` `:5420`; `scripts/mockups/manifest.mjs`(무리 `'m9a'`까지 `:4`, M9a 블록 `:472-`).

## 사전 판정 (2026-12-12, 계획 작성 중)

스파이크는 없다. 판정 하나를 이 모양으로 적는다: **판정** — 이유 — 틀렸을 때의 비용 → 반영한 작업.

**계획 모양과 순서**
- **P-0 계획의 모양**: M9a P-0 그대로 — 작업 안내는 60줄 안이고, 명세가 정확히 정한 긴 내용(문구 17절, 목업 장면 18절, 예산 19절, 시험 목록 20절, 도구 설명 13.1, 지시문 13.3, 대본 13.10)은 명세 절을 가리킨다. 구현자는 명세를 함께 편다. 비용: 두 문서를 연다. → 모든 작업
- **P-1 목업 게이트와 순서**(명세 2절 · 18절): M9b 목업은 아직 없다(`manifest.mjs`에 `m9b` 무리가 없고 `views.js`의 상태 7은 T1a 카드 — 거둘 "검증 안 됨" 카드 포함). Task 1을 먼저 짓고, 비평을 받는 동안 화면 픽셀이 바뀌지 않는 Task 2–8을 한다(P-3). Task 9–17은 목업 승인 뒤다. 승인은 소유자가 맡긴 대로 컨트롤러가 스스로 하고 명세 0절 표에 "(자율 결정)"으로 한 줄 적는다. 비평이 두 번 안에 blocker/major 0이 되지 않으면 화면 작업 전체가 기다린다. → Task 1
- **P-2 기준 코드**: 명세 2절은 "M9b는 M9a가 main에 병합된 뒤"라고 했지만 M9a의 병합은 소유자의 결정을 기다린다(spec-amendments §19 A4 — 초록이 아닌 Mac). 코드는 `m9-notes` 2bf23c2와 같으므로 이 기준에서 시작한다. main이 M9a를 받으면 컨트롤러가 다음 작업을 보내기 전에 `main`을 `m9b-proposals`에 **병합**한다(rebase · force-push 금지, 코드 충돌이면 멈추고 기록). main이 M9a를 받기 전에 `m9-notes`에 커밋이 더 생기면 그것도 같은 방식으로 병합한다. 비용: 병합 커밋 하나 또는 둘. → 시작 전
- **P-3 렌더러는 그리기 전에 먼저 읽는다**(M9a P-3과 같은 종류): Task 4가 `MessageView.proposals`와 `tutor:turn`의 `proposal` 갈래를, Task 6이 `propose`의 도구 기록을 더해도 렌더러는 Task 11(카드) · 12(거절 칩)까지 그리지 않는다 — `applyTurnEvent`는 `proposal`을 그대로 넘기고(Task 4), `mergeChips`는 `tool === 'propose'`를 루프 맨 위에서 건너뛴다(Task 6 — 안 그러면 `ok` 기록이 끝 갈래에서 "위치 확인", 거절이 `outcome === 'refused'` 갈래 `:66`에서 "범위 밖 요청을 거절함"이 된다). **넓힘(사전 점검 D-3)**: 같은 규칙이 쪽 앵커의 노트에도 든다 — 그 행은 Task 8의 받아들이기부터 생기는데 `pageShapes`는 `anchor.quads[0]`에서 던지므로, Task 8이 노트 갈래에서 쪽 앵커를 건너뛰고(그리지 않음 — 픽셀은 그대로) Task 9가 그 자리를 `pagePoints`로 바꾼다. → Task 4 · 6 · 8 · 9
- **P-24 작업 수**: 17 = 명세 0절의 아홉(①–⑨)에 M9a 이월 둘을 더하고 나눈 것이다 — ① → 1, 이월 → 2 · 3, ② → 4(도메인) · 5(저장소), ③ → 6, ④ → 7, ⑤ → 8, ⑦ → 9(쪽 표지) · 10(확인 문제 행), ⑥ → 11(카드 · 받아들이기 · 버리기) · 12(고치기 · 상태 · 칩 · 동의 문장), ⑧ → 13, ⑨ → 14(여정 E2E) · 15(증거) · 16(투어) · 17(마무리). 리더 쪽(9 · 10)을 카드보다 먼저 지어, 카드의 받음 칩이 갈 곳(표지 · 행)이 먼저 선다(가짜 컨트롤 없음). 각 작업이 제 시험을 가진다. → 작업 목록

**main과 데이터**
- **P-4 `CONFLICT`는 `VERSION_CONFLICT`다**(명세 13.6): `ERROR_CODES`에 `CONFLICT`가 없고 `Failure`(`D/result.ts`)는 코드 · 글 · `retryable`만 실어 "지금 상태"를 돌려줄 수 없다. 상태가 맞지 않는 결정(이미 받아들인 제안을 받아들이기 · 버리기, 버리지 않은 제안을 되살리기)은 `VERSION_CONFLICT` "다른 곳에서 바뀐 제안입니다."이고, 렌더러는 그 답에 세션 스레드를 다시 읽어 그린다(그리는 길 하나). 비용: 명세 13.6 · 16의 글 한 낱말. → Task 5 · 8 · 11 · 12
- **P-5 `propose` 입력은 객체 하나다**(명세 13.1): MCP의 `inputSchema`는 `type: 'object'`여야 하고 `MT/mcp/server.ts:56`이 그것을 검사한다 — zod 합집합은 `anyOf`가 되어 거절된다. 그래서 `{ kind: 'note' | 'check', at, text?, question?, answer?, material?, item? }` 하나로 알리고(엄격), 받을 때(느슨한 읽기 — T1a 5.1) `refine`이 노트에 `text`, 확인 문제에 `question` · `answer`를 요구한다. 다른 종류의 칸은 쓰지 않고 버린다(모르는 필드와 같다). 비용: 모델이 읽는 꼴에 짝 규칙이 글로만 있다 — 설명(13.1)이 예를 든다. → Task 6
- **P-6 `ProposalView.place`의 쪽 갈래에 `paragraph`**(명세 16): 자리 칩은 인용 칩과 같은 부품이라 문단 칩처럼 문단을 표시하려면 범위와 머리가 있어야 한다(`SourceChip.paragraph` — T1b 6.9). `place: { kind: 'page'; pageIndex; para; paragraph: { from; to; head } | null }`로 하나 더한다(`place_json.chunkId`의 행에서 — 행이 사라졌으면 `null`). → Task 4 · 5 · 11
- **P-7 받아들이기의 자리**(사전 점검의 대안을 받음 — D-6 · D-8): 명세 14.2는 `ConversationsRepository`에 둔다. 그 파일은 811줄이라 일은 새 `DB/proposals.ts`의 함수가 하고 저장소는 얇은 메서드 셋으로 부른다. 필기 행 쓰기는 `DB/annotations-repository.ts`에서 내보내는 `writeAnnotationRow` 하나를 렌더러 길(`create`)과 받아들이기가 함께 쓴다 — 쪽 앵커의 노트는 받아들이기 길에서만 생긴다(`create`의 거절 `:195`는 그대로). `writeCardRow`는 받아들이기만 쓴다(렌더러에는 카드를 만드는 연산이 없다 — N40). 문단의 범위와 머리는 SQL을 베끼지 않고 새 `DB/chunk-paragraph.ts`의 `paragraphOfChunk(db, chunkId)` 하나를 `ConversationsRepository.paragraphOf`와 `DB/proposals.ts`가 함께 부른다. → Task 5
- **P-8 제안의 앵커 쓸기**(M9a Task 5 리뷰 → `m9b-carry.md`): `attachedAnchorsOf`가 세션의 제안 앵커 가운데 `span` · `region`(시간 앵커)을 모은다 — 쪽 앵커는 모든 세션이 함께 쓰므로 세션과 함께 쓸지 않는다(`message_sources`와 같은 규칙). 같은 이유로 `dropBeforeAnswer` · `retryTurn`이 지우는 답의 제안 앵커도 쓸어 간다(`proposalSpanAnchorsOf`). 시험: 쓸려 간 필기의 앵커를 가리키는 제안. → Task 5
- **P-15 스트리밍 중의 받아들이기는 main이 거절한다**: 렌더러의 꺼진 단추만 믿지 않는다 — 답이 `streaming`이면 `VALIDATION_FAILED` "답을 받는 중입니다.". 실패 · 중지한 답의 제안은 받아들일 수 있다(13.4). → Task 5
- **P-22 시간 자리의 저장 검사**(사전 점검 D-1): `checkCitations`는 큐의 `endMs > atMs`이고 `startMs < atMs + 1000`이면 시간 인용을 확인한다(`cuesAt`, `D/citations.ts:117-128`) — 표기는 초를 내려 쓰므로 0:15.5에 시작하는 큐(`lecture-60s.ko.srt`)를 `[[t0:15]]`가 확인한다. 그래서 `storedProposalPlace`의 시간 갈래 검사는 `startMs < atMs + 1000 && atMs < endMs`다(명세 13.4의 `{ atMs; startMs; endMs }`에 그 짝 규칙을 더함). 비용: 없음 — 확인된 큐는 늘 통과한다. → Task 4 · 5 · 6
- **P-25 다시 보내기는 받아들인 것을 지우지 않는다**(사전 점검 D-15, 컨트롤러): 실패한 답을 다시 보내면(`retryTurn`) 그 답이 사라지지만, 받아들인 제안이 만든 노트 · 시간 메모 · 확인 문제는 사용자의 것이라 그대로 남고 출처도 잃지 않는다 — `retryTurn`이 새 답 행을 만든 뒤 그 답의 `accepted` 제안 행을 새 답으로 옮기고(`message_id`), `annotations` · `cards`의 `origin_message_id`를 새 답으로 바꾼 다음 옛 답을 지운다. 사라지는 것은 바뀐 답의 `pending` · `dismissed` 제안뿐이다(그 시간 앵커는 쓸린다). 새 답의 순번은 `MAX(ordinal) + 1`부터이고 옮긴 행도 넷에 든다. 비용: 다시 보낸 답이 받아들인 제안만큼 한도를 덜 갖는다(드문 길). → Task 5
- **P-20 `propose`의 검사와 쓰기 사이에 `await`가 없다**: 한도와 순번은 `addProposal`의 트랜잭션 하나가 정하고, `callPropose`는 동기 함수다 — 같은 답의 두 호출이 순번 3을 함께 갖지 못한다. → Task 5 · 6

**렌더러와 화면**
- **P-9 도구 칩**(명세 13.5 끝): `propose`의 `ok`는 칩이 없다. `refused` + `UNVERIFIED_PLACE` → "제안을 받지 않음", `PROPOSAL_BUDGET` → "제안 한도에 닿음", `OUT_OF_SCOPE` → 지금의 "범위 밖 요청을 거절함". `failed` + `BAD_ARGS`는 **칩이 없다** — 사용자에게 내민 것이 없고, 모델은 결과 글을 읽는다(명세는 이 갈래를 말하지 않는다). → Task 6 · 12
- **P-10 쪽 노트의 물러난 자리**(명세 13.7 ②): "쪽의 보이는(회전 반영) 왼쪽 위"는 쪽 **제** `/Rotate`(`pdfPage.rotate`)가 세운 쪽의 왼쪽 위다 — 같은 절이 "쪽 공간에서 계산 — 확대 · 회전에 같다"고 하므로 리더의 회전으로 자리를 옮기지 않는다. 자리는 쪽 글(`pageTextOf`)이 읽힌 뒤 쪽 공간에서 한 번 정하고 글 층과 함께 그린다(뒤늦게 옮겨 가지 않는다). → Task 9
- **P-11 세션 내보내기의 글**(명세 13.11 — 사전 점검 D-4로 고침): 사용자나 에이전트가 쓴 글(질문 · 답 · 제안의 글 · 문제 · 정답)과 라이브러리의 글(세션 이름 · 자료 제목)은 꺾는다 — 줄은 `escapeLine`, 한 줄 안의 조각(붙인 것의 질문 · 제목)은 `escapeInline`(`L/notes-export.ts`의 `inline`을 내보낸 것). 답도 꺾는다 — 모델 출력(불신 입력)이고 13.11이 "12.2의 꺾기 규칙 그대로"라 한다(답의 Markdown 표시는 쓴 그대로 보인다). Learn이 짓는 라벨 줄(`[붙인 화면 · 0:12]` · `1 · 42쪽 구간` · `> 노트 제안 · 42쪽 ¶3 — 저장함` · `**질문**`)은 꺾지 않는다. 제안의 상태 낱말은 `accepted` → "저장함", `dismissed` → "버림", `pending` → 없음(17절에 둘뿐). 파일의 줄 모양은 Task 13이 정확히 정한다. → Task 13
- **P-12 필기 칸의 개수와 확인 문제**: "필기 N개"는 확인 문제를 세지 않는다(명세 24절 "모호함"). 종류 ▾가 "확인 문제"일 때 개수는 "확인 문제 N개"(17절 "필기 내보내기" 줄의 낱말)이고 색 점은 꺼진다(카드에는 색이 없다). 색 거름이 켜져 있으면 카드 행은 숨는다. 목업 ③이 그리고 승인이 바꿀 수 있다. → Task 1 · 10
- **P-13 카드 행의 메뉴**: `ui:showContextMenu`의 `annotation` 갈래를 넓힌다 — `type`에 `'card'`, 카드는 `color: null`. main은 zod로만 보고(M9a P-28) 카드에는 "필기 삭제" 줄만 둔다. → Task 10
- **P-14 `inject`의 주입 제안 글**(명세 13.10 · 20.2): 13.10의 넓힌 `inject`는 거절 둘만 적었지만 20.2의 "주입 제안 글이 아무것도 일으키지 않음"은 카드가 있어야 볼 수 있다. 읽은 쪽에 확인된 제안 하나를 더하고 그 글을 마크업으로 둔다(AC11 · AC19). → Task 7 · 14
- **P-23 지운 시간 메모의 줄**(사전 점검 D-14, 컨트롤러): 받아들인 시간 메모를 지우면 카드 줄은 명세 17절의 노트 문장 "저장한 노트를 지웠습니다"다 — 17절에는 시간 메모의 지운 줄이 없고(받음 줄은 "시간 메모로 저장했습니다"), 새 문구를 만들지 않는다. 비용: 받음 줄과 지운 줄의 낱말이 다르다. → Task 11
- **P-16 투어 기준 그림**: 다시 만드는 것은 컨트롤러만이다. `next-session.md` "M9b 입력"은 M9b의 새 장면에 소유자의 새 허락이 필요하다고 적었다(2026-12-10의 허락은 M9a 몫). 허락이 없으면 장면의 글 · 상태 단언은 통과해야 하고 PNG는 보고서에 "막힘"으로 적는다 — 돌아가는 길을 찾지 않는다. → Task 16
- **P-17 M9a 이월의 자리**: R2-1..3 → Task 2(`next-session.md`가 "M9b의 첫 일"이라 했다). 보호 없는 DB 시험 훅 · `plant`의 두 번 읽기 · 예상 밖 오류 뒤 멈춘 추출 루프 → Task 3. 정리 스냅숏이 `annotations:changed`를 듣지 않음(9 (a) — 두 번째 쓰는 쪽이 생기면 문제, 받아들이기가 그것이다) → Task 11. 실제 Mac의 frame-ready → Task 15(나눠 재기) · Task 17(실기 줄). 나머지는 이 계획 밖이다(자기 점검 끝의 표). → Task 2 · 3 · 11 · 15 · 17

**시험과 기록**
- **P-18 성능 단언**: `*.perf.test.ts`에만(M9a P-18). 한 번 데운 뒤 다섯 번의 중앙값, 명세 예산의 2배. 예산 판정은 Task 15의 증거가 한다. → Task 6 · 15
- **P-19 Mac 지점**: M9b는 작아 중간 `e2e`가 없다. 끝에 로컬 전체 E2E(`taskset -c 0-3`) → `pnpm e2e:macwin`(Mac 러너의 창, Linux) → Linux CI → Mac `all` 두 번까지. 간헐 실패는 줄마다 적고 원인을 찾는다(`main.log` · `textState`). → Task 17
- **P-21 명세 고침의 기록**: 이 계획이 명세 글을 바꾼 판정(P-4 · P-5 · P-6 · P-9 · P-10 · P-11 · P-12 · P-13 · P-14 · P-22 · P-23 · P-25)은 Task 17이 `spec-amendments.md` 19절 B에 적고, 명세 본문에는 고친 줄마다 "(계획 판정 M9b P-n으로 고침 — 정본은 spec-amendments §19 B)"만 단다. → Task 17

## Global Constraints

모든 작업의 요구 사항에 아래가 암묵적으로 포함된다. "M9a 계획 Global Constraints — 그대로 옮김"은 M9a 계획(`docs/superpowers/plans/2026-12-02-m9a-annotations.md`) 89–222줄을 한 글자도 바꾸지 않고 옮긴 것이다 — 그 안의 "명세 21절 (M9)" 묶음은 명세 21절 원문이고, 그 안의 "P-n"은 M9a 계획(또는 그것이 옮긴 T1b 계획)의 번호다("이 계획"은 그곳에서 M9a 계획을 말한다). M9b의 것은 끝 묶음 "M9b에서 더하는 것"과 위 사전 판정이 말한다.

**M9a 계획 Global Constraints — 그대로 옮김** (아래 첫 문단부터 "화면 말" 줄까지가 M9a 계획 89–222줄 원문이다)

모든 작업의 요구 사항에 아래가 암묵적으로 포함된다. 첫 묶음은 명세 21절 원문이고, 둘째 묶음은 T1b 계획 Global Constraints를 한 글자도 바꾸지 않고 옮긴 것이다 — 그 안의 따옴표는 T1b 명세 18절 · M8b 계획 · M8a 계획 · T1a 계획의 원문이고, 그 안의 "P-n"은 T1b 계획의 번호다(목업 게이트와 그리기 전 읽기 — P-1 · P-3 — 는 이 계획의 같은 번호로 읽는다).

**명세 21절 (M9)**
- T1b 명세 18절과 T1b 계획 Global Constraints가 그대로 든다(AGPL 코드 금지 · 런타임 의존성 고정과 새로 더하지 않음 · 불신 입력 · 가짜 컨트롤 금지 · 한 글자 키는 렌더러 키맵만 · 합니다체와 `strings/` · 가린 탭의 크기 관찰 · 실제 번역 주소 금지 · 목업 승인 전 UI 없음 · 실제 에이전트 시험은 컨트롤러만 · 역할과 커밋 꼬리말 · 시험의 기다림 · 부하 경합 · 작업마다 녹색).
- **새 데이터 객체는 모두 앵커로 주소를 가질 수 있다**: 필기 · 메모 · 카드는 그만의 앵커(N5), 확인 문제는 출처 앵커, 제안은 그 자리의 공유 앵커(인용 칩과 같은 찾거나 만들기).
- **필기는 PDF 파일에 쓰지 않는다.** 원본 바이트는 어떤 길로도 바뀌지 않는다(원본 명세 01 "원본은 불변").
- **사용자가 받아들이지 않은 제안은 필기 · 카드를 만들지 않는다.** 제안 글은 모델 출력(불신 입력)이라 글 노드로만 그리고, 자리는 그 턴에 Learn이 확인한 곳뿐이다.
- 화면 픽셀을 저장하지 않는다(ADR-0002): PDF는 pt, 정지 화면은 프레임 0–1. 정지 화면 그림은 리더의 `<video>`에서만 뜬다(M8b — 화면 녹화 · 창 캡처 없음). 그림 · base64 · 필기 글은 어떤 로그에도 남지 않는다.
- 저장은 트랜잭션 하나 · 같은 `operationId`는 중복 없음 · "저장됨"은 커밋 뒤에만.
- 편집 메뉴의 실행 취소 · 다시 실행은 글 입력란에서 표준 의미 그대로다(`webContents.undo()`).
- 마이그레이션 009는 외래 키를 켠 채 돈다 — `annotations`만 다시 만들고 새 표 → 옮기기 → 옛 표 지우기 → 이름 바꾸기 순서를 지킨다.
- P2 게이트(1.3)의 시험은 Linux와 Mac 모두에서 돈다 — 플랫폼 하나에서만 도는 줄은 게이트가 아니다.
- 커밋 꼬리말은 정확히 두 줄:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01LH2FDh4QwsGUFR3V2KewHi`

**T1b 계획 Global Constraints — 그대로 옮김**

**명세 18절 (T1b)**
- "M8b 명세 18절과 M8b 계획 Global Constraints가 그대로 든다(AGPL 코드 금지 · 런타임 의존성 고정과 새로 더하지 않음 · 불신 입력 · 가짜 컨트롤 금지 · 한 글자 키는 렌더러 키맵만 · 합니다체와 `strings/` · 가린 탭의 크기 관찰 · 실제 번역 주소 금지 · 목업 승인 전 UI 없음 · 실제 에이전트 시험은 컨트롤러만 · 역할과 커밋 꼬리말 · 시험의 기다림 · 부하 경합 · 작업마다 녹색)." — 그 안의 "PDF의 지시문 · 도구 목록 · 봉투 · 문구는 바뀌지 않는다"는 P-24대로 읽는다.
- "새 데이터 객체는 모두 앵커로 주소를 가질 수 있다: 붙인 구간 · 영역은 `pdf` `span` · `region` 앵커, 붙인 문장은 시간 앵커, 문단 인용은 쪽 앵커 + 문단 행(sha + 쪽 + 번호), 세션의 자료는 자료 id(6.8 · 10.1)."
- "**찾은 곳은 단서다.** `search_materials`는 어떤 인용도 확인하지 않는다 — 확인은 그 턴의 `read_pdf_pages` · `read_transcript`뿐이다(8.5)."
- "붙인 것의 질문은 사용자의 글이다 — 자료 표지로 감싸지 않고, 그 붙인 것과 같은 행에 남는다(3.9 · 3.10)."
- "**사용자가 그 질문에 붙이지 않은 그림은 보내지 않는다.** 영역 그림은 리더의 pdf.js로만 다시 그린다(화면 녹화 · 창 캡처 없음). 그림과 base64는 어떤 로그에도 남지 않는다. MCP 도구는 그림을 돌려주지 않는다."
- "**자료는 사용자가 더한 것만 범위에 든다.** 모든 도구는 서버 한 곳(`guardToolArgs`)에서 세션의 활성 자료로 검사한다. 자료에서 온 글(쪽 글 · 문단 · 큐 · 조각 · 목차 · 제목 · 영역 글)은 경계 표시로 감싸고, 문장 구간과 쪽 · 큐는 main이 저장된 글에서만 읽는다."
- "인용 칩은 Learn이 확인한 쪽 · 문단 · 큐로만 간다. 강조가 맞지 않으면 쪽 둘레로 물러난다 — 가짜 강조 없음."
- "쪽 글 정리는 v1과 한 글자도 다르지 않다(`cleanPageText` 하나, 스냅숏 시험). 업그레이드가 본문 검색 결과와 진행 줄을 바꾸지 않는다."
- "마이그레이션 008은 외래 키를 켠 채 돈다 — 표를 다시 만들지 않는다."
- 커밋 꼬리말은 아래 "역할과 기록"의 두 줄 그대로다.

**M8b 계획 Global Constraints — 그대로 옮김**

**명세 18절 (M8b)**
- "M8a 명세 16절과 M8a 계획 Global Constraints가 그대로 든다(AGPL 코드 금지 · 런타임 의존성 고정과 새로 더하지 않음 · 불신 입력 · HTML 전체 화면 API 금지 · 가짜 컨트롤 금지 · 한 글자 키는 렌더러 키맵만 · 합니다체와 `strings/` · 가린 탭의 크기 관찰 · 실제 번역 주소 금지 · 목업 승인 전 UI 없음 · 역할과 커밋 꼬리말 · 시험의 기다림 · 부하 경합 · 작업마다 녹색)."
- "새 데이터 객체는 모두 앵커로 주소를 가질 수 있다: 시간 인용은 그 큐의 시간 앵커, 붙인 화면은 `frame`을 가진 `video` 앵커, 대본 읽기는 판본 + 큐 범위(4.2)."
- "**사용자가 그 질문에 누르지 않은 화면은 보내지 않는다.** 화면을 뜨는 길은 리더의 `<video>`뿐이다(화면 녹화·창 캡처 없음). 그림과 base64는 어떤 로그에도 남지 않는다."
- "자료에서 온 글(큐 글 · 지금 자막 줄 · 제목)은 경계 표시로 감싸고, main이 저장된 큐에서만 읽는다(렌더러의 화면 글을 받지 않는다). 시간 칩은 Learn이 확인한 큐로만 간다."
- "PDF의 지시문 · 도구 목록 · 봉투 · 문구는 바뀌지 않는다(스냅숏과 회귀 시험으로 지킨다)."
- "마이그레이션 007은 `foreignKeysOff`로 `items`·`anchors`를 다시 만든다 — 순서 규칙(새 표 → 옮기기 → 옛 표 지우기 → 이름 바꾸기)을 지킨다."

**데이터와 불신 입력** (M8a 계획 그대로)
- "AGPL 코드(Zotero reader, zotero-pdf-translate, LibreTranslate, llm-for-zotero)는 보지도 가져오지도 않는다. 런타임 의존성은 정확히 고정하고 **새로 더하지 않는다**."
  - `LICENSE`와 `package.json`의 `license` 필드는 건드리지 않는다. `^`·`~` 금지.
- "불신 입력: 자막 파일은 main이 한도 안에서 해석하고(3.7), 렌더러는 큐 글을 글 노드로만 그린다. IPC 입력은 zod, 경로는 절대 경로만." `innerHTML`·`dangerouslySetInnerHTML` 금지.
  - M8b에서 더하는 것: 미디어 파일 머리(판별), 렌더러가 보낸 JPEG(main은 머리만 읽고 디코딩하지 않는다), 에이전트의 도구 인자(zod 느슨한 읽기 — T1a 5.1).
- T1a 그대로: "에이전트가 보낸 모든 것과 MCP 요청은 zod로 검사한다 — **들어오는 ACP·MCP 메시지는 느슨한 객체로 읽어 모르는 필드와 `_meta`를 버리고 오류로 삼지 않으며, Learn이 보내는 것은 엄격한 스키마로 만든다**(4.1). 에이전트의 권한 요청은 예외 없이 모두 거절한다. Learn 도구가 아닌 도구 호출은 종류와 상관없이 턴을 멈춘다. 에이전트 프로세스는 언제나 하나뿐이다(4.2). 모델 출력은 HTML로 넣지 않는다."
- T1a 그대로: "**비밀값 없음**: Learn은 에이전트의 로그인 토큰을 보지도 저장하지도 않는다. API 키 환경 변수를 넘기지 않는다. 에이전트 폴더는 라이브러리 밖. 로그에는 코드·지연·요청 id만, 질문·답·쪽 글·stderr는 없다." M8b: 큐 글과 그림도 없다.

**화면과 키** (M8a 계획 그대로)
- "HTML 전체 화면 API를 쓰지 않는다(`requestFullscreen` 없음, `fullscreen` 권한 거절)."
- "가짜 컨트롤 금지: 시간 메모(M9)는 그리지 않는다. 메뉴·팔레트·키는 레지스트리에서만, 핸들러 없는 항목은 그리지 않는다." M8b: 오디오의 한 프레임 · 전체 화면은 그리지 않거나 비활성이다(명세 5.4). 늘 0인 수("선택 0" · "화면 0")를 오디오에 그리지 않는다(K37).
- "한 글자 키는 렌더러 키맵만(메뉴 가속기 금지), `event.code` 비교, 입력란·IME 조합 중 무시." ⇧⌘A는 메뉴 가속기다(⌘ 조합 — K31).
- "문체는 합니다체, 화면 문구는 `strings/` 영역 파일, 조사는 `josa.ts`, U+00A0 규칙. 내부 용어는 화면에 쓰지 않는다."
  - 화면 말: '큐'는 '문장', '트랙'은 '자막', 정지 화면은 '화면', 읽은 큐는 '대본'. 관형사 + 명사, 숫자와 띄어 쓰는 단위는 U+00A0(디자인 명세 9, `strings.test.ts:64`의 `DETERMINER`). 시계 글("18:20") 바로 뒤에는 조사를 붙이지 않는다(명세 14절 머리).
- "가린 탭은 크기 관찰에 반응하지 않는다. 시트 뒤 클릭은 `sheetReleased()` 뒤에."
- "목업 승인 전에는 UI 구현 없음(13절)." M8b에서는 15절이고, P-1 · P-3을 따른다.

**네트워크**
- "실제 번역 주소를 부르지 않는다 — `google-web.live.test.ts`를 돌리지 않고 `LEARN_TRANSLATION_LIVE`를 켜지 않는다."
- T1a 그대로: "원격 요청은 Learn이 늘리지 않는다(`net-policy.ts` 그대로). MCP 전송이 HTTP면 `127.0.0.1`에만 묶는다. 동의 전에는 감지·프로세스가 하나도 돌지 않는다."

**실제 에이전트** (T1a 계획 그대로)
- "실제 에이전트 시험은 `LEARN_AGENT_LIVE=1`일 때만, 컨트롤러가 개발 서버에서만. 구현자는 실제 에이전트·연결 도구를 띄우지 않는다. CI와 Mac 러너는 가짜만."
- 실제 시험은 스파이크 폴더의 고정한 연결 도구와 격리 로그인 `~/.learn-live`로만 돈다. 사용자 로그인의 맨 `claude`를 띄우지 않고, `codex`는 어떤 경우에도 띄우지 않는다.
- "**에이전트와 연결 도구는 저장소에도 포장물에도 넣지 않는다**(ADR-0011). 가짜 에이전트는 포장하지 않은 빌드에서만."

**역할과 기록**
- "구현자는 push·CI 실행·하위 에이전트 실행을 하지 않는다(컨트롤러가 한다). Mac 증거는 컨트롤러만." macOS 워크플로도 돌리지 않는다.
- **커밋 꼬리말** — 모든 커밋 끝에 정확히:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01LH2FDh4QwsGUFR3V2KewHi
  ```
  커밋은 `git commit -F <파일>`로 하고, 경로를 하나씩 적어 스테이지한다.
- **PR 본문 끝**(컨트롤러):
  ```
  🤖 Generated with [Claude Code](https://claude.com/claude-code)

  https://claude.ai/code/session_01LH2FDh4QwsGUFR3V2KewHi
  ```
- **git**: amend 금지, force-push 금지, 그냥 `git stash` 금지(치울 것은 WIP 커밋). `.superpowers/`·`evidence/` 아래는 `git add`하지 않는다. 스파이크 폴더(`/home/baejs/spikes/…`)는 저장소 밖이고 어떤 파일도 저장소로 옮기지 않는다.
- **주석**: 새 코드의 주석에는 이유만 적는다. 판정 번호(P-n, Kn, Jn)·실행 id·비평 id는 커밋 메시지에 적는다.

**코드 규칙**
- **IPC**:
  - 새·바뀐 채널은 기존 `handle()` 래퍼(`M/ipc/register.ts:106` `createHandle` — 발신자 검사 + zod `.strict()` + Result)와 `M/ipc/channel-kinds.ts:20` `CHANNEL_KINDS`를 쓴다. 튜터·세션 채널은 주 창만(`MAIN`)이다.
  - preload는 이름공간 API만 내놓는다(`P/surface.ts` `exposeSurface`, `P/surfaces.test.ts`가 둘을 맞춘다).
  - 알림은 `D/event-channels.ts`·`D/events.ts`·preload `events`·`surfaces.test.ts` `EVENTS`의 네 곳에 적는다.
- **토큰만**:
  - 화면 코드에서 색·간격·반경·글자 크기를 직접 쓰지 않는다. 토큰이 아닌 값은 같은 줄에 `/* local: 이유 */`를 붙인다. 한글 UI에 700 없음. `css-lint.test.ts`가 막는다.
  - 새 토큰은 `R/design/tokens.ts`에 두고 `pnpm tokens`를 돌린다.
  - 오디오 줄 크기 `clamp(17px, 무대 높이 × 3.6%, 28px)`는 CSS 변수 `--line-size`로 둔다(M8a의 `--cue-size`와 같은 길).

**시험과 실행 환경**
- **시험의 기다림**:
  - 시험은 실제 앱 상태(속성·포커스·훅 값·`currentTime`)를 기다리고, 고정 `sleep`/`waitForTimeout`을 쓰지 않는다.
  - "없음"을 확인하는 부정 확인은 같은 경로에서 "있음"을 먼저 확인한(양성 대조) 뒤에만 둔다. 남는 고정 대기는 까닭을 주석으로 적는다.
  - 재생 시각에 기대는 시험은 `currentTime` 조건을 기다린다(명세 20절 — R48류 Mac 간헐 실패). 시한 시험은 `tutorTimeouts`로 시간을 줄인다(T1a P-20).
- **부하 경합**:
  - 단일 E2E spec은 `taskset -c 0-1`, 전체는 `taskset -c 0-3`으로 돌린다.
  - E2E 화면은 1920×1200×24, 증거는 1440×900×24다.
  - `/home`이 NFS라 import 시간에 민감한 시험이 로컬에서 실패할 수 있다. 그 판정은 CI가 한다(보고서에 적는다).
- **프로세스**:
  - 자기가 띄운 정확한 PID만 끝낸다. `pkill -f` 금지, `find /` 금지, `/tmp`를 쓸어 지우지 않는다.
  - 남이 띄운 Xvfb를 끝내지 않는다. `xvfb-run -a`가 자기 화면을 고른다.
  - Playwright 출력은 `--output=/tmp/<고유 이름>`에 둔다.
  - 시험이 띄운 가짜 에이전트는 시험이 끝낼 때 `tutorProcesses()`가 0이 되는지로 본다.
- **작업마다 녹색**:
  - 작업을 끝낼 때 이것들이 통과한다:
    - `pnpm typecheck`
    - `pnpm test`
    - `pnpm tokens:check`
    - `taskset -c 0-3 pnpm e2e:xvfb`
    - `taskset -c 0-3 xvfb-run -a -s "-screen 0 1440x900x24" pnpm exec playwright test -c playwright.evidence.config.ts`
  - 화면을 바꾼 작업은 그 spec을 `taskset -c 0-1 xvfb-run -a -s "-screen 0 1024x768x24" pnpm exec playwright test <spec>`으로도 한 번 돌린다(Mac 러너 화면 크기).
  - 긴 실행은 백그라운드로 돌리고 끝날 때까지 직접 기다린다(포그라운드 `sleep` 금지).
  - 실패하면 실패한 spec만 고쳐 다시 돌리고, 그다음 전체를 한 번 더 돌린다.

**T1b에서 더하는 것** (위 줄들의 T1b 갈래 — 위 원문을 바꾸지 않고 더한다)
- 불신 입력: 일꾼이 보낸 문단 범위 · 목차 · 쪽 수(zod, 틀리면 일꾼을 죽이고 실패 한 번 — 명세 7.3), 렌더러가 보낸 영역 JPEG와 영역 글(main은 JPEG 머리만 읽는다 — `checkImage`), 붙인 것의 질문(NFC · 한 줄 · 200자), `@`의 자료 id(main이 종류 · 휴지통 · 판본을 다시 본다), 찾기 질의(NFC 1–200). 영역 글 · 조각 · 문단 글은 글 노드로만 그린다.
- 기록: `tutorLog`에는 코드 · 지연 · 요청 id · 바이트 수만 남는다 — 영역 그림 · base64 · 영역 글 · 붙인 것의 질문 · 찾기 질의는 없다. 찾기 질의는 DB의 `tool_reads.query`에만 남는다(명세 8.4 L37).
- 화면 말(디자인 명세 9): '청크'는 '문단', 붙인 것의 갈래는 '구간' · '문장' · '영역' · '화면', 자료 키는 이름이 아니라 표지 글자(자료 줄이 풀어 준다), `¶`는 문단 칩의 기호로만. 묶는 공백(종류 + 수, 키 + 제목, 쪽 + 문단 "42쪽 ¶3", 관형사 + 명사 "이 세션" · "이 탭")은 코드가 넣는다(명세 14절 머리, T1a P-27).
- 키: ⌥⌘A는 메뉴 가속기다(⌘ 조합). 패널 안의 키(`@` 고르기의 ↑↓ · ↩ · Tab · esc, 영역 모드의 ↩ · esc, 대본 칸의 ⇧↑/⇧↓ · ⇧-클릭)는 레지스트리 밖이고, 입력란 · IME 조합 중의 규칙(T1a 8.11)을 지킨다.
- 시험: 영역 그리기 · 탭 열기 · 일꾼을 함께 쓰는 E2E는 조건 기다림만 쓴다(훅 값 · 그려진 표지 · `paragraphsReady`) — 명세 20절 "R48류". 문단 수 · 찾은 곳 · 그림 sha는 훅 값으로 단언한다.

**M9a에서 더하는 것** (위 원문을 바꾸지 않고 더한다 — 앞의 여섯은 T1b 장부의 교훈)
- **게이트의 spec 목록**: 작업마다 "게이트 spec" 줄이 그 바뀜이 움직일 수 있는 E2E spec을 모두 적는다. 투어의 글 단언(`E/visual/tour.spec.ts`), `E/platform.spec.ts`의 메뉴, `E/commands-coverage.spec.ts`, `E/keyboard.spec.ts`는 늘 따져 본다 — T1b는 작업 목록에 없던 spec의 기대 늦음으로 CI가 붉었다. 줄에 없는 spec이 실패하면 고치고 보고서에 적는다.
- **키**: 편집 조합은 `ControlOrMeta+z` · `ControlOrMeta+Shift+z`로 누른다(`E/mac-keys.unit.ts`가 `Control+<글자>`를 막는다). H U N P E는 `event.code`라 한글 입력 상태에서도 같다.
- **기다림**: 정착한 상태를 기다린다 — `seeked` 뒤의 `currentTime`, 복원이 끝난 리더(`placed`), 끝난 읽기(필기 저장소의 `loaded`), "저장됨" 칩과 훅의 `version`. SIGKILL 전에는 훅(`annotations(itemId)`)으로 커밋을 확인한다.
- **성능 단언**은 `*.perf.test.ts`에만(P-18).
- **렌더러는 저장된 것으로 이름을 짓는다**: 칸 · 표지 · 툴팁 · 토스트의 쪽 번호와 시각은 저장된 앵커(`pageIndex` · `atMs`)에서 온다. 내보내기는 main이 DB에서 읽은 행으로 쓴다(화면의 것이 아님 — 12.1).
- **main은 await마다 다시 본다**: 저장 패널 뒤(`exportMarkdown` · `exportUnsaved`) 자료가 있고 휴지통 밖인지 다시 보고, 그 뒤에 행을 읽는다.
- **불신 입력**: 렌더러가 보낸 연산 · 본문 · 점 · 그림은 main이 zod와 `checkImage`(JPEG 머리만)로 본다. 필기 글은 글 노드로만 그린다(`innerHTML` 금지). 로그에는 코드 · ms · 연산 수 · 바이트 수만 남는다(필기 글 · 그림 · base64 없음 — 명세 16절).
- **화면 말**(명세 17절): "필기"(묶음) · "하이라이트" · "밑줄" · "노트" · "펜" · "획" · "시간 메모" · "정지 화면" · "확인 문제". annotation · ink · stroke · quad · 앵커 · 판 · 연산은 화면에 쓰지 않는다. 묶는 공백은 코드가 넣는다(17절 머리).

**M9b에서 더하는 것** (위 원문을 바꾸지 않고 더한다)
- **의존성**: 런타임 의존성은 정확히 고정하고(`^` · `~` 금지) 새로 더하지 않는다. 명세가 요구해 꼭 더해야 하면 라이선스 점검(AGPL · GPL 계열 금지)과 ADR 한 줄 없이는 더하지 않는다 — M9b의 명세는 하나도 요구하지 않는다.
- **문구**: 화면 문구는 명세 17절 M9b 줄(제안 카드 · 도구 칩 · 확인 문제 행 · 동의 카드 · 세션 내보내기 · 필기 칸의 "확인 문제" · 제안 노트 툴팁)의 한국어를 글자 그대로 쓰고 번역하지 않는다. 묶는 공백(U+00A0 — "노트 제안" · "확인 문제" · "이 세션")은 코드가 넣는다. 모델이 읽는 글(도구 설명 13.1 · 지시문 13.3 · 결과 글 13.2)은 명세의 영어 그대로다.
- **화면 크기**: E2E는 1920×1200×24, 증거는 1440×900×24(위 원문). 화면을 바꾼 작업은 그 spec을 1024×768로 한 번 더 돌리고, **Mac 실행 전에는 언제나 `pnpm e2e:macwin`**(Mac 러너의 창 — 내용 1024×684, spec-amendments §19 A8 "Mac 러너의 창을 Linux에서")을 Linux에서 먼저 돌린다.
- **증거의 화면**: `m9b-shots`의 무리는 `m9a-shots`처럼 Mac에서 무리마다 화면을 바꿔(`switchDisplayFor({ width: 1440, height: 900 })`) 1440×900 창으로 찍고, 자리가 없으면 말하고 멈춘다. 좁은 장면(320 · 380 튜터)만 러너의 크기에 둔다.
- **부하**: 단일 spec은 `taskset -c 0-1`, 전체는 `taskset -c 0-3`(M9b의 새 spec도).
- **시험 훅**: main의 `__learnTest` 훅은 모두 `setImmediate` 한 턴을 기다린 뒤 돈다(`inMainTurn` — Task 3). 새 훅(`proposals`)도 그 길만 쓴다.
- **장면의 고르기**: 글을 고르는 장면 · 시험은 고르기와 그 앵커 읽기를 한 `page.evaluate` 안에서 하고, 앵커가 `null`이면 다시 고른다 — 필기를 심는 곳은 `E/annotation-helpers.ts`의 `plant` 하나를 쓴다(Task 3이 `E/m9a-scenes.ts:95-115`에서 옮김, 베끼지 않음).
- **무대의 포커스 고리**(명세 0절 2026-12-11 두 줄 · spec-amendments §19 A8): 쪽 글 층과 영상 무대의 고리는 `:focus-visible`을 따르고 키맵의 명령 키와 메뉴 가속기 뒤에만 조용하며, 탐색 키만 되돌리고 포인터 누름은 조용함을 바꾸지 않는다. M9b의 칩(자리 칩 · 받음 줄의 칩)이 리더로 보낼 때도 이 규칙을 깨지 않는다.
- **투어 기준 그림**은 컨트롤러만 다시 만든다(P-16). 구현자는 `--update-snapshots`를 쓰지 않는다.
- **튜터**: 가짜 에이전트만 쓴다. 실제 에이전트 시험(`acp.live.test.ts`)은 구현자가 짓기만 하고 돌리지 않는다 — 컨트롤러가 `LEARN_AGENT_LIVE=1`, 격리 로그인 `~/.learn-live`, 스파이크 폴더의 고정한 연결 도구로 개발 서버에서만. 맨 `codex`는 어떤 경우에도 띄우지 않는다. translate.googleapis.com을 부르지 않는다.
- **제안은 불신 입력이다**: 제안 글 · 문제 · 정답은 모델 출력이라 글 노드로만 그린다(`innerHTML` · `dangerouslySetInnerHTML` 금지). 로그에는 코드 · ms · 순번 · 글자 수만 남는다(제안 글 · 세션 글 없음). 자리는 그 턴에 Learn이 확인한 곳뿐이고(N32), 사용자가 받아들이기를 누르지 않은 제안은 필기 · 카드 행을 만들지 않는다(명세 21절 — 누른 카드의 양성 대조와 함께 시험한다).
- **받아들이기는 문서 되돌리기 밖이다**(N37): 튜터 패널의 동작은 ⌘Z 스택에 들지 않는다. 저장한 노트 · 확인 문제의 지우기는 필기 칸 · 시간 메모 칸에서 하고, 그것은 되돌릴 수 있다.
- **게이트 spec**: 작업마다 "게이트 spec" 줄이 그 바뀜이 움직일 수 있는 E2E spec을 모두 적는다. `E/tutor*.spec.ts`, `E/visual/tour.spec.ts`의 글 단언, `E/commands-coverage.spec.ts`, `E/keyboard.spec.ts`, `E/platform.spec.ts`는 늘 따져 본다. 줄에 없는 spec이 실패하면 고치고 보고서에 적는다.

## 검토 절차 (모든 작업)

1. **구현자**: 작업 목록의 구현 모델로 한다. 단계를 순서대로 밟는다(시험 먼저 → 실패 확인 → 구현 → 통과 → 커밋). 하위 에이전트를 부르지 않는다. 보고서는 컨트롤러가 정한 파일에 쓰고, 답에는 상태 · 커밋 · 시험 한 줄 · 우려만 적는다.
2. **나눠 보내기**: 안내가 앞 작업의 넘김 줄로 60줄을 넘으면 컨트롤러는 두 번에 보낸다 — A = 순수 층과 단위 시험, B = 연결 · 화면 · E2E(A의 커밋 위에서).
3. **작업 검토**: 작업 목록의 검토 모델로 한다. 명세 준수(작업 요구, Global Constraints, 사전 판정)와 품질(실패할 수 있는 단언, 양성 대조, 접근성 속성, 19절 예산)을 한 번에 본다. 계획과 다르게 구현했다면 이유가 커밋 본문에 있어야 한다. **opus 검토**: Task 2(저장 줄 — 잃는 변경 없음), 5(받아들이기의 트랜잭션과 쓸기), 6(자리 검증 — 확인되지 않은 자리가 카드가 되지 않음), 8(IPC의 상태 · 알림), 11(받아들이기 → 필기 · 카드 — 누르지 않은 카드는 아무것도 만들지 않음).
4. **디자인 비평(UI 작업 9–13, opus)**: 승인 목업 렌더와 그 작업의 화면 PNG(라이트 · 다크 — 작업의 E2E가 `page.screenshot`으로 `/tmp/<고유 이름>/`에 남긴 것)를 나란히 놓고 디자인 명세 · 루브릭으로 blocker/major/minor를 매긴다. blocker · major가 0건이 될 때까지 반복한다.
5. **macOS 증거**(P-19): 컨트롤러가 CI 녹색 뒤 `scripts/evidence.sh m9b-proposals <suite> <label>`을 돌린다.
6. **브랜치 전체 검토(opus)**: Task 17의 Mac `all` 뒤, PR 전에 한 번.

## 경로 줄임말

명세 머리와 같다.

| 줄임말 | 경로 |
|---|---|
| `D` | `packages/domain/src` |
| `DB` | `packages/db/src` |
| `L` | `packages/library/src` |
| `M` | `apps/desktop/src/main` |
| `MT` | `apps/desktop/src/main/tutor` |
| `P` | `apps/desktop/src/preload` |
| `R` | `apps/desktop/src/renderer/src` |
| `RA` | `apps/desktop/src/renderer/src/annotations` |
| `RP` | `apps/desktop/src/renderer/src/viewers/pdf` |
| `RV` | `apps/desktop/src/renderer/src/viewers/video` |
| `RT` | `apps/desktop/src/renderer/src/tutor` |
| `E` | `tests/e2e` |
| `V` | `tests/evidence` |

시험 폴더: 패키지 시험은 `packages/<pkg>/test/`, main · 렌더러 단위 시험은 원본 옆 `*.test.ts`, 성능 단언은 `*.perf.test.ts`다.

## 작업 목록

| # | 작업 | 화면 | 구현 모델 | 검토 모델 | 앞선 조건 |
|---|---|---|---|---|---|
| 1 | M9b 목업(명세 18절 M9b ①–⑤) + 비평 + 컨트롤러 승인 | 목업 | sonnet | opus 비평 2회까지 | 시작 전 |
| 2 | M9a 이월 ①: 렌더러 필기 저장소 R2-1 · R2-2 · R2-3 | 화면 무관 (비평 중 진행) | sonnet | **opus** | 시작 전 |
| 3 | M9a 이월 ②: 시험 훅의 main 턴 · `plant` 한 번에 · 본문 추출 루프의 다시 시작 | 화면 무관 | sonnet | sonnet | 시작 전 |
| 4 | 제안 도메인: `ProposalView` · 저장 꼴 · `parseProposalAt` · 알림 · IPC 입력 · 한도 | 화면 무관 (P-3) | sonnet | sonnet | 시작 전 |
| 5 | 제안 저장소: `addProposal` · `proposals` · `decideProposal` · 스레드의 제안 · 제안 앵커 쓸기 | 화면 무관 | sonnet | **opus** | 4 |
| 6 | main의 `propose` 도구: 검사 · 자리 검증 · 도구 기록 · 도구 목록 · 표시 · 허용 목록 · 지시문 · 알림 | 화면 무관 (P-3) | sonnet | **opus** | 5 |
| 7 | 가짜 에이전트 대본 셋(`propose` · `propose-unread` · 넓힌 `inject`) · 계약 시험 · 실제 에이전트 시험(짓기만) | 화면 무관 | sonnet | sonnet | 6 |
| 8 | `tutor:proposal` · `sessions:get`의 제안 · `annotations:changed 'accepted'` · 쪽 노트 건너뜀 · 시험 훅 · API 수준 E2E | 화면 무관 (P-3) | sonnet | **opus** | 3, 7 |
| — | **목업 승인** (P-1, 컨트롤러가 명세 0절에 "(자율 결정)"으로 기록) | | | | 1 |
| 9 | 쪽 노트 표지(13.7) · 제안 노트의 칸 툴팁 · 판에서 문단 범위 지킴 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 승인, 8 |
| 10 | 확인 문제 목록: 필기 칸 · 시간 메모 칸의 행 · 종류 ▾ · ⌫와 ⌘Z · 카드로 가기 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 9 |
| 11 | 제안 카드 · 받아들이기 · 버리기 · 되살리기 · 받음 줄 · 정리 스냅숏 | 목업 승인 뒤 | sonnet | **opus** + opus 비평 | 10 |
| 12 | 고치기 · 쓸 수 없음 · 지운 줄 · 충돌 · 거절 칩 · 동의 카드 문장 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 11 |
| 13 | 세션 내보내기: `sessionMarkdown` · `saveExport` · `sessions:export` · `session.export` · 토스트 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 12 (같은 파일 `D/ipc.ts` · `R/strings/tutor.ts`) |
| 14 | M9b 여정 E2E · 키보드와 axe · 백업과 영구 삭제의 수 · 범위 밖 · 주입 | 목업 승인 뒤 | sonnet | **opus** | 13 |
| 15 | 증거 사진 `m9b-shots` · M9b 성능 줄 · frame-ready 나눔 | 목업 승인 뒤 | sonnet | sonnet | 14 |
| 16 | 투어 장면 · 새 상태의 axe | 목업 승인 뒤 | sonnet | sonnet | 15 |
| 17 | 마무리: 데모 · 문서 · Mac 창 방식 · Mac `all` | 목업 승인 뒤 | sonnet(+컨트롤러) | opus 브랜치 검토 | 16 |

## 작업 사이의 계약 (요약 — 작업 본문의 Interfaces가 정본)

- **Task 1 → 9–17**: 렌더 이름(`scripts/mockups/manifest.mjs`의 `m9b` 무리)과 `data-ms="M9b …"`.
- **Task 2 → 10 · 11 · 12**: R2-1..3이 고쳐진 `annotationStore`(이름 그대로).
- **Task 3 → 5–17**: `inMainTurn(app, name, ...args)`(`E/helpers.ts`), `E/hook-turn.unit.ts`, `plant`(한 곳 — `E/annotation-helpers.ts`), `TEXT_LIMITS.loopRestartMs`.
- **Task 4 → 5–15**: `ProposalKind` · `ProposalState` · `ProposalPlace` · `ProposalView` · `MessageView.proposals` · `TutorTurnEvent`의 `proposal` · `StoredProposalPlace` · `storedProposalPlace` · `proposalBodySchema` · `parseProposalAt` · `TUTOR_LIMITS.proposal*` · `tutorProposalInput` · `TutorProposalInput` · `sessionsExportInput` · `AnnotationsChanged.reason`의 `'accepted'` · `LiveTurn.proposals`.
- **Task 5 → 6 · 8 · 11 · 13 · 14**: `DB/proposals.ts`(`addProposal` · `proposalsOf` · `decideProposal` · `AddProposalInput` · `AddProposalResult` · `DecideInput` · `DecideDeps` · `Decided`), `ConversationsRepository.addProposal/proposals/decideProposal`, `writeAnnotationRow` · `writeCardRow`, `proposalSpanAnchorsOf`, `paragraphOfChunk`(`DB/chunk-paragraph.ts`).
- **Task 6 → 7 · 8 · 12 · 15**: `TUTOR_TOOLS`의 `'propose'`, `TutorEnvelope.proposal`, `MT/propose.ts`(`callPropose` · `ProposeDeps` · `ProposeResult`), `MT/places.ts`(`placeOfVerified` · `VerifiedPlace` — `verifiedSources`와 함께 씀), `scopeCiteMaterials`, `ReadCode`의 `'UNVERIFIED_PLACE'` · `'PROPOSAL_BUDGET'`, 단계 `tutorPropose`.
- **Task 7 → 8 · 11 · 12 · 14 · 15**: `FAKE_SCRIPTS`의 `'propose'` · `'propose-unread'`, 넓힌 `'inject'`.
- **Task 8 → 9–17**: 채널 `tutor:proposal`(`window.learn.tutor.proposal`), 알림 `annotations:changed`의 `'accepted'`, 훅 `proposals(messageId)`, `E/tutor-helpers.ts`의 `proposalRows` · `decideViaApi`, `pageShapes`의 쪽 앵커 건너뜀(Task 9가 바꿈).
- **Task 9 → 11 · 14**: `RP/pageNotePlace.ts`(`pageNotePoint`), `LayerOptions.pagePoints`, `normalizedRuns`(`RP/paragraphMark.ts`).
- **Task 10 → 11 · 12 · 14**: `RA/CardRow.tsx`(`CardRow` · `pressCardRow`), `RA/AnswerFold.tsx`, `PendingOp`의 `deleteCard` · `restoreCard`, `ItemAnnotations.cardStash`, `PaneFilter.kind`의 `'check'`, `PendingJump`의 `card` 갈래.
- **Task 11 → 12 · 14 · 15**: `RT/ProposalCard.tsx`(`ProposalList`), `RT/proposalState.ts`(`proposalCite` · `proposalSource` · `cardName` · `cardLine` · `CardLine` · `patchProposal`), `RT/proposalActions.ts`(`decide`), `CiteTarget.jumpHere`, `t.tutor.proposal`.
- **Task 12 → 14 · 15 · 16**: `actionsOff`, 칩 보기 `proposeRefused` · `proposeLimit`, 훅 `seedToolRead`, 동의 카드의 문장.
- **Task 13 → 14 · 15 · 17**: `L/session-export.ts`(`sessionMarkdown` · `SessionExportOptions` · `SessionExportWords`), `escapeInline` · `escapedLines` · `quotedLines`, `M/ipc/save-export.ts`(`saveExport` · `SaveExportSpec` · `shownTime`), `TutorService.materialLengths`, `sessions:export`, 명령 `session.export`, `M9B_COMMANDS`, `RT/exportSession.ts`.
- **Task 15 → 16 · 17**: `E/m9b-scenes.ts`(`M9B_GROUPS` · `M9B_EVIDENCE_GROUPS`), `M9B_BUDGET_MS` · `m9bLimits`.

## 시작 전

- **워크트리**: `/home/baejs/projects/tutor/.worktrees/m9b`, 브랜치 `m9b-proposals`(upstream 없음 — 2bf23c2에서 만듦). 푸시는 컨트롤러가 `git push origin HEAD:refs/heads/m9b-proposals`로 한다.
- **기준(P-2)**: main이 M9a 병합을 받았으면 `git fetch origin && git merge -F <메시지 파일> origin/main`(메시지 `Merge main (M9a) into m9b-proposals` + 커밋 꼬리말 두 줄). 코드 충돌이면 멈추고 기록한다.
- **설치**: `pnpm install --frozen-lockfile` → Electron 바이너리(`cd node_modules/.pnpm/electron@44.9.1/node_modules/electron && node install.js`) → `pnpm fixtures`.
- **이름 맞추기**: 위 "코드 사실"의 이름(`TUTOR_TOOLS` · `guardToolArgs` · `checkCitations` · `readUnits` · `pageAnchorIn` · `timeAnchorIn` · `attachedAnchorsOf` · `writeFileAtomic` · `escapeLine` · `PendingJump` · `mergeChips` · `applyTurnEvent` · `paneLines` · `memoLines`)을 `git grep -n`으로 한 번 더 본다. 다르면 이 계획의 해당 작업을 한 문서 커밋으로 고친다(`docs(m9b): names after the main merge — …`).
- **호스트**: `command -v xvfb-run ffmpeg`, `ldd $(readlink -f apps/desktop/node_modules/electron)/dist/electron | grep 'not found'`(비어야 함).
- **기준선**: Task 2 전에 컨트롤러가 `pnpm typecheck && pnpm test`와 `taskset -c 0-3 pnpm e2e:xvfb`로 녹색을 본다.

---

### Task 1: M9b 목업 (명세 18절 M9b ①–⑤)

**Files:**
- Modify: `docs/design/mockups/assets/views.js` — 모두 `params.get('m') === '9b'` 분기다(새 목업 파일 없음 — 명세 18절).
  - ① `tutor.html`(`m=9b&state=7&card=…`): `noteCard` · `checkCard`(:3233-3245) 옆에 새 `proposal9b(o)` — 머리(아이콘 16 `sticky-note` · `list-checks` + "노트 제안" · "확인 문제 제안" + 자리 칩 "42쪽 ¶3" · "42쪽" · "18:20"), 몸(줄바꿈 지킴, 8줄 넘으면 "더 보기"), 확인 문제의 정답 접힘("정답 보기" `chevron-right` / "정답 가리기" `chevron-down` → "정답 · <정답>" footnote 2차색), 동작 줄 [버리기](plain) · 빈 칸 · [고치기] · [노트로 저장] / [문제로 저장](기본), 카드 위 Learn 안내 줄(`learnNote` — "제안은 저장하기 전까지 노트와 확인 문제에 더해지지 않습니다.").
  - ① 상태: 받는 동안(셋 다 꺼짐 + 툴팁 "답을 받는 중입니다") · 고치기 둘(노트 글 영역 10줄까지 · 문제 "문제"/"정답" 두 영역, [취소] · [노트로 저장]/[문제로 저장]) · 받음 셋(`circle-check` `--success-text` + "노트로 저장했습니다 · " 칩 "42쪽 ¶3" / "시간 메모로 저장했습니다 · 18:20" / "확인 문제로 저장했습니다 · 42쪽", 높이 32) · 지운 줄 둘("저장한 노트를 지웠습니다" · "저장한 확인 문제를 지웠습니다", 칩 없음) · 버림("제안을 버렸습니다" `circle-slash` 3차색 + [되살리기] plain small) · 쓸 수 없음(저장 꺼짐, 툴팁 "이 자료가 휴지통에 있습니다") · 도구 칩 "제안을 받지 않음"(`circle-slash`, 툴팁 13.5) · "제안 한도에 닿음"(2차색 중립) · 여러 자료 표지(B 자료의 칩) · 한 답에 카드 넷 · 폭 `&w=320|380`.
  - ① 거둠: 상태 7(:3493)과 부품 판의 `noteCard({ unverifiedAnchor: true })`("검증 안 됨" 카드 — N32)를 빼고, 장면 `card=retired`가 그것이 없는 판을 그린다.
  - ② `tutor.html`(`m=9b&state=2&w=320|380`): 동의 카드(:3138-3146)의 "에이전트의 도구"에 `consent9b` — "파일·셸·웹 도구를 끄고, Learn이 허락한 이&nbsp;세션의 자료만 읽게 합니다. 노트와 확인&nbsp;문제는 제안만 하고, 저장은 사용자가 고릅니다."
  - ③ `reader-pdf.html`(`m=9b&nav=notes&pane=…`): `notesPane9a(o)`(:5420)에 확인 문제 행(`list-checks` 14 · 문제 4줄 · "정답 보기" · 꼬리 3차색 "확인 문제") 접힘 · 펼침, 종류 ▾의 "확인 문제"(열림 · 고름 — 개수 "확인 문제 2개", 색 점 꺼짐 — P-12), 튜터 제안 노트의 표지(문단 첫 줄 앞 · 쪽 왼쪽 위로 물러남 — 13.7), 그 행의 툴팁 "튜터 제안에서 저장한 노트".
  - ④ `reader-video.html`(`m=9b&tutor=1&memos=…`): 시간 메모 칸의 확인 문제 행 · 제안에서 온 메모(툴팁) · 튜터 열의 시간 자료 노트 제안 카드("18:20").
  - ⑤ `tutor.html`(`m=9b&state=9&menu=session|toast`): `sessionMenu`(:3121-3128) "이름 바꾸기 · 내보내기… · — · 세션 삭제 ⌘⌫"(주석 "세션 내보내기 is not drawn"을 고침) · 토스트 "세션을 내보냈습니다" + [Finder에서 보기](`resultToast`).
- Modify: `assets/mockup.css`(`.proposal`의 `.is-streaming` · `.is-editing` · `.p-answer` · `.p-state` · `.p-more`, `.card-row`), `assets/icons.js`(`node scripts/build-mockup-icons.mjs` — `list-checks` · `circle-slash` · `circle-check` · `chevron-right` · `chevron-down` · `file-down`, 있는 것은 그대로), `assets/data.js`(제안 글 · 문제 · 정답).
- Modify: `scripts/mockups/manifest.mjs` — `Render.group` 합집합(:4)에 `'m9b'`, M9a 블록 뒤 같은 모양의 M9b 블록(장면마다 한 줄, 라이트 · 다크 × 레이아웃 B).
- Modify: `docs/design/design-spec.md` 10.3 · 10.4 · 10.9의 쿼리 목록에 `m=9b` 장면.

**Interfaces:** Produces: 렌더 이름 `m9b-…`와 새 요소의 `data-ms="M9b …"` — Task 9–17 비평의 짝.

**장면**: 명세 18절 M9b 표 ①–⑤ 그대로다. 쿼리 이름: ① `card=note|check|check-open|streaming|edit-note|edit-check|accepted-note|accepted-memo|accepted-check|removed-note|removed-check|dismissed|trashed|chip-refused|chip-limit|multi|four|retired` × `&w=320|380`, ② `state=2&w=320|380`, ③ `nav=notes&pane=check|check-open|kind-open|kind-check|tutor-note|tutor-note-fallback|tip`, ④ `tutor=1&memos=check|from-tutor|card-time`, ⑤ `state=9&menu=session|toast`. 문구는 명세 17절 M9b 줄, 크기는 디자인 명세 2.6(제안 카드는 열 전체 폭, `--bg-raised` + e0)과 13.5(상태 줄 높이 32)다.

- [ ] **Step 1**: 위 장면을 짓고 `pnpm mockups:render -- --only m9b`로 PNG를 만든다.
- [ ] **Step 2**: 디자인 명세 10.x의 쿼리 목록을 적는다.
- [ ] **Step 3**: 커밋 `docs(m9b): mockups — note and check-question proposal cards in every state (streaming, editing, accepted, removed, dismissed, unusable), the refusal and limit chips, the retired unverified card; the consent card's sentence; check-question rows, the 확인 문제 kind and the tutor note's mark in the notes pane; the memos pane's rows and a time proposal; the session menu's 내보내기… and its toast`.
- 컨트롤러:
  1. opus 디자인 비평(디자인 명세 2.6 · 6 · 7.3 · 9 · 10.3 · 10.4 · 10.9, 루브릭, T1a · T1b 승인 `tutor.html`, M9a 승인 `reader-pdf.html` · `reader-video.html`과 대조) — 2회까지, blocker · major 0건이면 다음.
  2. 스스로 승인하고 명세 0절 표에 `| 목업 승인 M9b (자율 결정 YYYY-MM-DD) | … |` 한 줄(장면 수 · 비평 회차 · 바뀐 크기와 문구 — 바뀐 문구는 17절에도).
  3. 커밋 `docs(m9b): the controller approved the M9b mockups — <바뀐 것 한 줄>`.

---

### Task 2: M9a 이월 ① — 렌더러 필기 저장소 R2-1 · R2-2 · R2-3

**Files:**
- Modify: `RA/annotationStore.ts` — `pump`의 "태어나지 않음" 걸음(:262-270), `setAside`(:284-300), `retry`의 `moved`(:595).
- Test: `RA/annotationStore.test.ts`(새 `describe('final re-review 2 (R2-1 … R2-3)')`, 파일의 `setup()` · `flushMicro` · `NOW` 그대로).

**Interfaces:** Consumes: `createAnnotationsStore` · `PendingOp` · `foldPending`(이름 그대로). Produces: 새 이름 없음 — 행동만 바뀐다(Task 10이 이 저장소에 카드 연산을, Task 12가 `apply` 감쌈에 스레드 다시 읽기를 더한다).

**요구 사항** (`next-session.md` "M9a에서 남은 것" 8 — 데이터는 잃지 않았고 칩 · 다시 시도의 길이 틀렸다)
- **R2-1**: 그 걸음이 `pending`을 비우면(`if (pending.length === 0)`) `setAside`의 끝과 같게 끝낸다 — 칩 상태는 저장 안 된 것과 거절된 것이 모두 0이면 `'saved'`, 아니면 `'idle'`, 기다리는 flush에 답하고(`settle`), `readAgainIfAsked(id, rt)`.
- **R2-2**: `moved(o)`는 그 필기의 연산이 `rt.batch?.ops`나 `item.inFlight`에 있어도 참이다 — 확인받지 못한 새 변경이 날아가는 중이거나 2초 재시도를 기다리면 오래된 거절 변경을 되돌려 보내지 않는다.
- **R2-3**: `setAside`는 거절된 묶음의 고치기 · 지우기마다 `rt.asideAt.set(w.id, w.expectedVersion)`을 **늘** 적는다(가장 새 거절 변경의 기대 판 — "없을 때만"이 아니다). 그래서 복원 뒤 다시 시도가 휴지통 직전의 마지막 고침을 보낸다.

**시험 도구** (사전 점검 D-2 — 지금의 `setup()`은 `list()`가 늘 처음 행을 돌려주고 `t.applied`가 거절된 호출도 적어, R2-3의 시험이 고치지 않은 코드에서 통과하고 고친 코드에서 떨어진다): `setup(initial, o: { persist?: boolean } = {})`로 넓힌다. `persist`면 가짜 `apply`가 성공한 호출만 `state.ok`에 적고, 고치기 · 지우기 · 되살리기마다 `state.records`의 그 행의 판을 하나 올리며 본문 · 색 · `deletedAt`을 쓴다(그래서 다시 읽기가 서버의 지금 판을 돌려준다). 다른 시험은 그대로(`persist` 없음).
```ts
// setup's apply, after the checks pass — this describe only:
if (o.persist) {
  state.ok.push(structuredClone(input));
  for (const op of input.ops) {
    if (op.op === 'create') state.records = [...state.records, { ...(op.annotation as unknown as AnnotationRecord), version: 1 }];
    else state.records = state.records.map((r) => (r.id !== op.id ? r : ({ ...r, version: r.version + 1, ...(op.op === 'update' && op.body !== undefined ? { body: op.body } : {}), ...(op.op === 'update' && op.color !== undefined ? { color: op.color } : {}) } as AnnotationRecord)));
  }
}
// state gains `ok: [] as ApplyInput[]`; a deleted row stays listed here (the three cases never delete a stored row).
const lastSaved = (t: ReturnType<typeof setup>, id: string): string | undefined =>
  t.state.ok.flatMap((i) => i.ops).filter((o) => o.op === 'update' && o.id === id).map((o) => ((o as { body?: { text: string } }).body)?.text).filter((x) => x !== undefined).at(-1);
```

**시험** (실패하는 시험을 먼저 — 원장의 재현을 이 파일의 도구로 옮긴 것)
```ts
describe('final re-review 2 (R2-1 … R2-3)', () => {
  it('R2-1: a create refused for good with its edits waiting behind it leaves the chip, and the item is read again', async () => {
    const t = setup([], { persist: true }); await t.store.getState().load(ITEM);
    const m = memo({ text: 'first' });
    t.state.failNext.push('VALIDATION_FAILED'); t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'create', record: m }], NOW);
    await flushMicro();
    t.store.getState().act(ITEM, [{ kind: 'update', id: m.id, body: { text: 'more' } }], NOW);
    t.store.getState().act(ITEM, [{ kind: 'delete', id: m.id }], NOW);
    const lists = t.state.lists;
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().save).toMatchObject({ state: 'saved', unsaved: 0, refused: 0 });
    expect(t.state.lists).toBeGreaterThan(lists);
  });
  it('R2-2: 다시 시도 while a newer change of the same mark is unanswered does not send the older refused one after it', async () => {
    const a = memo({ text: 'v1', version: 1 }); const t = setup([a], { persist: true }); await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'older, refused' } }], NOW);
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(t.get().save.refused).toBe(1);
    t.state.gate = true;
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'newer' } }], NOW);
    await flushMicro();
    t.store.getState().retry(ITEM);
    t.state.gate = false; t.gates.shift()!.resolve();
    await vi.advanceTimersByTimeAsync(3_000); await flushMicro();
    expect(lastSaved(t, a.id)).toBe('newer');
    expect((t.state.records.find((r) => r.id === a.id)!.body as { text: string }).text).toBe('newer');
    expect((t.get().records.get(a.id)!.body as { text: string }).text).toBe('newer');
  });
  it('R2-3: after a restore, 다시 시도 sends the last edit made before the trash, not the version the first refusal held', async () => {
    const a = memo({ text: 'v1', version: 1 }); const t = setup([a], { persist: true }); await t.store.getState().load(ITEM);
    t.state.failNext.push('VALIDATION_FAILED');
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'refused once' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'saved after' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    expect(lastSaved(t, a.id)).toBe('saved after');                          // the server holds version 2
    t.store.getState().retry(ITEM); await vi.advanceTimersByTimeAsync(3_000); // the older refusal stays aside (asideAt 1 ≠ 2) — the rule kept
    expect(lastSaved(t, a.id)).toBe('saved after');
    t.state.failNext.push('VALIDATION_FAILED');                              // the item went to the trash
    t.store.getState().act(ITEM, [{ kind: 'update', id: a.id, body: { text: 'last before trash' } }], NOW); await vi.advanceTimersByTimeAsync(3_000);
    t.store.getState().retry(ITEM); await vi.advanceTimersByTimeAsync(3_000); await flushMicro();   // restored
    expect(lastSaved(t, a.id)).toBe('last before trash');
    expect(t.state.records.find((r) => r.id === a.id)!.version).toBe(3);
    expect(t.get().save.refused).toBe(0);
  });
});
```
- 양성 대조: 같은 파일의 기존 "다시 시도" · "set aside" 시험이 모두 그대로 통과한다(오래된 변경이 새것을 덮지 않는다 — `3910030`의 시험 포함). R2-3의 가운데 두 단언이 그 규칙을 이 시험 안에서도 본다.

**게이트 spec**: `E/annotation-save.spec.ts` · `E/annotations.spec.ts`("R-X16" 줄) · `E/time-memos.spec.ts`.

- [ ] **Step 1**: `setup`의 `persist`를 먼저 더하고(기존 시험 녹색 그대로) 위 시험 셋 → 실패를 확인한다: R2-1은 `state: 'saving'`, R2-2는 마지막으로 저장된 글 `'older, refused'`, R2-3은 마지막으로 저장된 글 `'saved after'` · `refused` 1.
- [ ] **Step 2**: 세 고침 → 통과, 파일 전체 녹색.
- [ ] **Step 3**: 작업마다 녹색. 커밋 `fix(annotations): the store after a refusal — an emptied queue settles the chip and reads again (R2-1), 다시 시도 leaves an older refused change aside while a newer one is unanswered (R2-2), the newest refused change's version is the one kept (R2-3)`.

---

### Task 3: M9a 이월 ② — 시험 훅의 main 턴 · `plant` 한 번에 · 본문 추출 루프의 다시 시작

**Files:**
- Modify: `E/helpers.ts` — 새 `inMainTurn`(지금의 `fromMainLoop` `:2074`를 모든 훅으로 넓힘 — `fromMainLoop`은 그것을 부른다), `__learnTest` 훅을 부르는 모든 도움 함수(`seedItems` · `seedBodyText` · `whenFree`로 감싼 열한 개 · `toolReads` · `seedSessions`, 그리고 이 파일의 다른 모든 훅 부름 — 가드가 하나도 남기지 않는다)가 그 길로. `whenFree`의 바쁨 다시 시도는 그 바깥에 그대로 둔다.
- Modify: `E/annotation-helpers.ts`(훅 여덟), 훅을 바로 부르는 spec · 증거(`E/import-queue-main.spec.ts` · `E/audio-import.spec.ts` · `E/subtitles-import.spec.ts` · `E/keyboard.spec.ts` · `E/hardening.spec.ts` · `E/dnd-helpers.ts` · `E/visual/tour.ts:45` · `V/perf.evidence.ts` · `V/p1-perf.evidence.ts` · `V/organize-perf.evidence.ts` · `V/organize-fixture.ts`).
- Create: `E/hook-turn.unit.ts`(정적 가드 — `E/mac-keys.unit.ts`의 꼴).
- Modify(`plant`을 한 곳에 — D-6): `E/m9a-scenes.ts:79-146`의 `plant` · `Spec` · `spanOf`(과 그것이 쓰는 `AnnWin` `:64`의 몫)를 `E/annotation-helpers.ts`로 옮겨 `plant` · `PlantSpec`으로 내보내고, `E/m9a-scenes.ts`는 그것을 가져와 다시 내보낸다(`V/m9a-shots.evidence.ts`의 import 그대로). `E/annotations.spec.ts`는 자기 `plant`(`:69`) · `Spec`(`:38`) · `spanOf`를 지우고 그것을 가져온다(그 `Spec`은 옮긴 것의 부분집합이다). 베끼지 않는다 — Task 15의 `E/m9b-scenes.ts`도 같은 `plant`을 쓴다.
- Modify: `M/text/scheduler.ts`(`runLoop`의 `catch`), `D/body-search.ts`(`TEXT_LIMITS.loopRestartMs`). Test: `M/text/scheduler.test.ts`(:780-800의 기대를 고치고 둘을 더함).

**Interfaces:**
```ts
// E/helpers.ts — a hook of main's __learnTest after one setImmediate turn: nothing of main's own (a transaction's statements, a row callback) is then on its stack.
export function inMainTurn<T>(app: ElectronApplication, hook: string, ...args: unknown[]): Promise<T>;
// D/body-search.ts
TEXT_LIMITS += { loopRestartMs: [1_000, 5_000, 30_000] }   // the waits before the loop starts again after an unexpected error, in a row
```

**요구 사항**
- `inMainTurn`은 `app.evaluate(async (_e, [hook, input]) => { await new Promise<void>((r) => setImmediate(r)); return globalThis.__learnTest[hook](...input); }, [hook, args])`다(`fromMainLoop`의 몸 그대로 — 그 문서 주석이 이유다). 훅의 이름 · 인자 · 결과는 바뀌지 않는다.
- 가드(D-11): `tests/e2e`와 `tests/evidence` 아래 모든 `.ts`(`*.unit.ts` 밖)에서 정규식 `/\.__learnTest\b/`(점 뒤의 `.` 부름과 `[…]` 부름 모두)에 맞는 곳은 `E/helpers.ts`의 `inMainTurn` 몸 한 곳뿐이다(형 선언의 `__learnTest:`는 맞지 않는다). 어기는 파일과 줄을 말한다.
- `plant`(옮긴 것): 하이라이트 · 밑줄의 고르기와 `anchorOfSelection()`을 한 `page.evaluate` 안에서 하고, `null`이면 `expect(…).toPass({ timeout: 10_000 })`로 다시 고른다(`E/m9a-scenes.ts:102-115`의 지금 몸 그대로 옮김).
- 추출 루프: `catch`에서 `loop-error`를 적은 뒤, 잇단 다시 시작이 `loopRestartMs.length`보다 적으면 `note('loop-restart', String(ms))`와 `void delay(ms).then(() => { if (!disposed) kick(); })`. 일 하나가 끝나면(`settle` — 어떤 결과든) 수를 0으로. 셋째 뒤에도 실패하면 지금처럼 멈춰 있다(`lastError` · `idle()`은 기다림). 경고(D-12): 다시 시작하는 오류에는 경고를 찍지 않고(`loop-restart` 사건만 — 이유는 `lastError`가 말한다), 포기할 때만 `console.warn('[text] the body text loop gave up after 3 restarts: <code>')` 한 줄(코드만 — 지금의 "loop stopped" 줄을 대신한다).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `E/hook-turn.unit.ts` | 지금 저장소 → 위반 0; 시험 안의 가짜 원본 둘(`app.evaluate(() => globalThis.__learnTest.cards(x))` · `globalThis.__learnTest['cards'](x)`) → 각각 그 줄을 말함; `inMainTurn` 몸의 `__learnTest[hook]`은 허용 |
| `M/text/scheduler.test.ts` :780 | 첫 오류 뒤 `whats(r.s).slice(-5)`가 `['loop-start', 'idle-wait', 'loop-error INTERNAL/SQLITE_BUSY', 'loop-restart 1000', 'loop-end error']`, 일은 `queued` · 시도 0, 경고 없음(`warn.mock.calls` 빈 배열), 상태에 파일 이름 없음 |
| 새: 두 번 실패한 뒤 되는 `files` | 시험이 푸는 `delay` 둘 뒤 일이 `done`, 잇단 수 0, 경고 없음 |
| 새: 늘 실패 | `loop-restart` 1000 · 5000 · 30000 뒤 멈춤, `idle()`은 여전히 기다림, 경고는 `[['[text] the body text loop gave up after 3 restarts: INTERNAL/SQLITE_BUSY']]` 하나 |
| `E/annotations.spec.ts` · `V/m9a-shots.evidence.ts`(Linux) | 옮긴 `plant`으로 전체 통과 |

**게이트 spec**: E2E 전체(훅을 쓰는 모든 spec)와 증거 config 전체 — 이 작업은 둘 다 한 번씩 돈다.

- [ ] **Step 1**: 가드와 스케줄러 시험 → 실패. **Step 2**: `inMainTurn`과 옮김 · `plant` · 루프 → 통과. **Step 3**: 작업마다 녹색. 커밋 `test(e2e): every main test hook runs after a setImmediate turn (inMainTurn, with a static guard), one shared plant that selects and reads its anchor in one turn; fix(text): the body-text loop starts again after an unexpected error, three times in a row at most`.

---

### Task 4: 제안 도메인 — `ProposalView` · 저장 꼴 · `parseProposalAt` · 알림 · IPC 입력 · 한도

**Files:**
- Create: `D/proposals.ts`(+ `packages/domain/test/proposals.test.ts`).
- Modify: `D/tutor.ts`(`TUTOR_LIMITS` · 타입 · `MessageView` · `TutorTurnEvent`), `D/annotations.ts:216`(`AnnotationsChanged.reason`), `D/index.ts`.
- Modify(타입을 맞추려고 — 그리지 않음, P-3): `DB/conversations-repository.ts` `thread()`(`proposals: []` — Task 5가 채움), `RT/useSessionThread.ts`(`LiveTurn.proposals`), `RT/useTurnEvents.ts`(`applyTurnEvent`는 `proposal`이면 `live` 그대로), `MessageView`를 짓는 시험(`MT/service.test.ts` · `MT/turn.test.ts` · `RT/failureCopy.test.ts` · `RT/useSend.test.ts` · `RT/useTurnEvents.test.ts`)에 `proposals: []`.

**Interfaces:** Consumes: `CITE_RE` · `citeOfMatch` · `Cite`(`D/citations.ts`), `ANNOTATION_LIMITS`(`D/annotations.ts`), `sessionIdInput`. Produces:
```ts
// D/tutor.ts
TUTOR_LIMITS += { proposalsPerTurn: 4, proposalAtChars: 40, proposalNoteChars: 2_000, proposalQuestionChars: 500, proposalAnswerChars: 1_000 }
export type ProposalKind = 'note' | 'check';
export type ProposalState = 'pending' | 'accepted' | 'dismissed';
export type ProposalPlace =
  | { kind: 'page'; pageIndex: number; para: number | null; paragraph: { from: number; to: number; head: string } | null }   // P-6
  | { kind: 'time'; atMs: number; startMs: number };
export interface ProposalView {
  ordinal: number; kind: ProposalKind; key: MaterialKey; label: string; place: ProposalPlace; anchorId: string | null; revisionId: string | null;
  note: { text: string } | null; check: { question: string; answer: string } | null; state: ProposalState;
  /** What accepting made and whether it is still there; null before, and once its row was swept (the state stays 'accepted'). */
  result: { kind: 'annotation' | 'card'; id: string; live: boolean } | null;
}
MessageView += proposals: ProposalView[]
TutorTurnEvent += | { kind: 'proposal'; proposal: ProposalView }
// D/proposals.ts
export type StoredProposalPlace = { kind: 'page'; pageIndex: number; para: number | null; chunkId: number | null } | { kind: 'time'; atMs: number; startMs: number; endMs: number };
export const storedProposalPlace: z.ZodType<StoredProposalPlace>;   // place_json (13.4): strict; para 0–399; chunkId ≥ 1 only with a para; time: startMs < atMs + 1000 && atMs < endMs (P-22 — checkCitations' own rule)
export type ProposalBody = { text: string } | { question: string; answer: string };
export const proposalBodySchema: { note: z.ZodType<{ text: string }>; check: z.ZodType<{ question: string; answer: string }> };  // NFC, trimmed, 1–2,000 · 1–500 · 1–1,000
/** Spec 13.2 ②: `at` trimmed is exactly one cite token (1–40 characters) — its cite (key A when left out) and whether a key was written; null otherwise. */
export function parseProposalAt(at: string): { cite: Cite; keyed: boolean } | null;
export const tutorProposalInput;    // { messageId: uuid, ordinal 0–3, action 'accept'|'dismiss'|'restore', edited?: { text 1–4,000 } | { question 1–500, answer 1–1,000 } } strict; edited only with accept;
                                    // every edited field NFC, then trimmed, then min 1 (D-16 — an all-space edit is refused, not saved)
export type TutorProposalInput = z.input<typeof tutorProposalInput>;
// D/tutor.ts — beside sessionIdInput (:315), as the other sessions inputs
export const sessionsExportInput = sessionIdInput;  export type SessionsExportInput = z.input<typeof sessionsExportInput>;
// D/annotations.ts
export interface AnnotationsChanged { itemId: string; reason: 'saved' | 'accepted'; ids?: string[]; origin?: number }
// RT/useSessionThread.ts
LiveTurn += proposals: ProposalView[]   // every place that makes a LiveTurn starts it []
```
(`tutorProposalInput`은 `D/proposals.ts`에 둔다 — `D/annotations.ts`가 `D/tutor.ts`를 가져오므로 `D/tutor.ts`는 `ANNOTATION_LIMITS`를 가져올 수 없다.)

**시험** (`packages/domain/test/proposals.test.ts`)
| 사례 | 기대 |
|---|---|
| `parseProposalAt('[[p42¶3]]')` · `(' [[B:p3]] ')` · `('[[t18:20]]')` · `('[[t1:02:03]]')` | `{ page 41, para 2, key A }, keyed false` · `{ key B, page 2 }, keyed true` · `{ time 1,100,000 }` · `{ time 3,723,000 }` |
| `'[[p42]] [[p43]]'` · `'p42'` · `'[[p0]]'` · `'[[t24:00:00]]'` · 41자 · `''` | 모두 `null` |
| `storedProposalPlace` | 문단 없이 `chunkId` · 모르는 필드 → 거절; 시간 `{ atMs: 18_500, startMs: 15_500, endMs: 18_500 }`(`atMs ≥ endMs`) · `{ atMs: 14_000, startMs: 15_000, endMs: 18_000 }`(`startMs ≥ atMs + 1000`) → 거절; `lecture-60s`의 0:15.5–0:18.5 큐를 `[[t0:15]]`로 인용한 `{ atMs: 15_000, startMs: 15_500, endMs: 18_500 }` → 통과(P-22); `{ atMs: 18_400, startMs: 15_500, endMs: 18_500 }` · 쪽 갈래의 바른 꼴 → 통과 |
| `proposalBodySchema` | 공백만인 글 · 2,001자 노트 · 501자 문제 · 1,001자 정답 → 거절; NFD 글 → NFC로 |
| `tutorProposalInput` | `dismiss` + `edited` · `ordinal` 4 · 노트 4,001자 · 공백만인 노트 · 공백만인 정답 · 모르는 필드 → 거절; `accept` + `{ question: ' 질문 ', answer }` → 통과(질문이 다듬어짐) |
| `RT/useTurnEvents.test.ts` | `proposal` 알림 → `applyTurnEvent`가 받은 `live`를 같은 참조로 돌려줌(P-3 — Task 11이 바꿈) |

**게이트 spec**: 화면 무관 — `pnpm typecheck && pnpm test`, `E/tutor.spec.ts`(스레드의 모양).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 타입 · 스키마 · 부르는 곳 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(domain): tutor proposals — the view a card draws (with the paragraph its chip marks), the stored place and bodies, one cite token for at, the proposal event and the message's proposals, tutor:proposal's and sessions:export's inputs, an accepted reason for annotations:changed`.

---

### Task 5: 제안 저장소 — `addProposal` · `proposals` · `decideProposal` · 스레드의 제안 · 제안 앵커 쓸기

**Files:**
- Create: `DB/proposals.ts`(+ `packages/db/test/proposals.test.ts`), `DB/chunk-paragraph.ts`(`paragraphOfChunk` — 문단 행의 범위와 머리를 읽는 SQL의 한 곳, P-7).
- Modify: `DB/conversations-repository.ts`(메서드 셋, `thread`가 `proposalsOf`로 채움, 비공개 `paragraphOf` `:483`이 `paragraphOfChunk`를 부르고 `headOf`는 그 모듈로 옮김, `dropBeforeAnswer` · `retryTurn`이 그 답의 제안 앵커도 쓸어 감 — P-8, `retryTurn`의 받아들인 제안 옮기기 — P-25, `OWN_REVISION` `:15`를 내보내 `DB/proposals.ts`와 함께 씀), `DB/annotations-repository.ts`(`writeAnnotationRow`를 내보내고 `create`가 그것을 부름, `writeCardRow`는 받아들이기만 씀 — P-7), `DB/anchor-sweep.ts`(`attachedAnchorsOf` + `proposalSpanAnchorsOf`), `DB/index.ts`.
- Test: `packages/db/test/anchor-sweep.test.ts`(이월 시험), `conversations-repository.test.ts`(스레드 · 지움), `annotations-repository.test.ts`(바뀐 `create`가 그대로).

**Interfaces:** Consumes: Task 4 전부, `pageAnchorIn` · `timeAnchorIn` · `insertAnchor`, `annotationShape` · `searchTextOf` · `ANNOTATION_LIMITS`. Produces:
```ts
// DB/proposals.ts
export interface AddProposalInput {
  messageId: string; kind: ProposalKind; key: MaterialKey; label: string; body: ProposalBody; place: StoredProposalPlace;
  /** The place's shared anchor, found or made here (13.4): the page's (pageAnchorIn) or the cue's span (timeAnchorIn). */
  anchor: { kind: 'page'; revisionId: string; pageIndex: number } | { kind: 'time'; media: TimeMedia; revisionId: string; startMs: number; endMs: number };
}
export type AddProposalResult = { ok: true; view: ProposalView } | { ok: false; code: 'PROPOSAL_BUDGET' };
/** One transaction: the answer must be a tutor message still streaming (NOT_FOUND otherwise); with four proposals already it is the budget; else ordinal MAX(ordinal) + 1 (P-25: a resent answer may hold moved accepted rows). */
export function addProposal(db: Db, input: AddProposalInput, now: string): AddProposalResult;
/** The proposals of these messages in ordinal order, as the thread and the card draw them (one query). */
export function proposalsOf(db: Db, messageIds: readonly string[]): Map<string, ProposalView[]>;
export interface DecideInput { messageId: string; ordinal: number; action: 'accept' | 'dismiss' | 'restore'; edited?: ProposalBody }
export interface DecideDeps { color: AnnotationColor; newId(): string; now: string }
export interface Decided { view: ProposalView; changed: { itemId: string; ids: string[] } | null }
export function decideProposal(db: Db, input: DecideInput, d: DecideDeps): Decided;
// DB/chunk-paragraph.ts — the one read of a paragraph row: its range in the page's stored text and its first 16 code points; null once the row is gone
export function paragraphOfChunk(db: Db, chunkId: number | null): { from: number; to: number; head: string } | null;
// DB/annotations-repository.ts — inside the caller's transaction; the anchor is the row's own (N5), the body checked by annotationShape, the text row by searchTextOf.
// writeAnnotationRow serves both create and accept; writeCardRow only accept (no card create op — N40)
export function writeAnnotationRow(db: Db, r: { id: string; itemId: string; type: AnnotationType; color: AnnotationColor; anchor: SourceAnchor; body: unknown; operationId: string; originMessageId: string | null; now: string }): void;
export function writeCardRow(db: Db, c: { id: string; itemId: string; anchor: SourceAnchor; question: string; answer: string; operationId: string; originMessageId: string | null; now: string }): void;
// DB/anchor-sweep.ts
/** The span and region anchors (a recording's places) these messages' proposals hold: a page anchor is every session's, never swept with one. */
export function proposalSpanAnchorsOf(db: Db, messageIds: readonly string[]): string[];
// ConversationsRepository
addProposal(input: AddProposalInput, now: string): AddProposalResult;
proposals(messageId: string): ProposalView[];
decideProposal(input: DecideInput, d: DecideDeps): Decided;
```

**요구 사항** (명세 13.4 · 13.6 · 14.2)
- 행: `(message_id, ordinal, kind, material_key, anchor_id, place_json, label, body_json, 'pending', created_at)` — `place_json`은 `storedProposalPlace`로 검사한다(P-22). 보기의 `place.paragraph`는 `paragraphOfChunk(db, place.chunkId)`, `result.live`는 그 필기 · 카드의 `deleted_at IS NULL`, 행이 쓸려 갔으면 `result: null`(상태는 `accepted` 그대로).
- `decideProposal` 검사(차례대로, 한국어 글 — 렌더러의 비활성 이유와 같은 낱말): 행이 없거나 세션이 지워졌으면 `NOT_FOUND` "제안을 찾을 수 없습니다." → 답이 `streaming`이면 `VALIDATION_FAILED` "답을 받는 중입니다."(P-15) → 상태(받아들이기 · 버리기는 `pending`에서만, 되살리기는 `dismissed`에서만) 아니면 `VERSION_CONFLICT` "다른 곳에서 바뀐 제안입니다."(P-4) → 받아들이기만: 세션 자료 행(`conversation_materials` 키)이 뺀 것이면 "이 자료는 이 세션에서 뺐습니다.", 자료가 영구 삭제(`item_id NULL`)면 "삭제된 자료입니다.", 휴지통이면 "이 자료가 휴지통에 있습니다."(모두 `VALIDATION_FAILED`), 자리 앵커가 없거나 그 판본이 자료의 원본 판본이 아니면(`OWN_REVISION`) "이 자료에 맞지 않는 자리입니다.", 쪽 자리 ↔ `pdf`, 시간 자리 ↔ `video`/`audio`, `edited`의 꼴이 종류와 다르거나 한도(노트 4,000 · 문제 500 · 정답 1,000) 밖이면 `VALIDATION_FAILED`.
- 받아들이기의 쓰기(트랜잭션 하나, `operationId` = `proposal:<messageId>:<ordinal>`, `originMessageId` = 답):
  - 노트 · PDF: 새 앵커 `{ kind: 'pdf', revisionId, precision: 'page', pageIndex }` + `note`, 본문 `{ text, para? }` — `para`는 `paragraphOfChunk`가 행을 돌려주면 `{ index: place.para, ...그 범위와 머리 }`(N33).
  - 노트 · 시간: 새 앵커 `{ kind: media, revisionId, startMs: place.startMs, endMs: place.startMs }` + `memo { text }`.
  - 확인 문제: 같은 꼴의 새 앵커 + `writeCardRow`.
  - 쓴 뒤 살아 있는 필기 > `ANNOTATION_LIMITS.perItem` → `LIMIT_REACHED`(전체 되돌림). 제안 행 `accepted` · `annotation_id`/`card_id` · `decided_at`. `changed = { itemId, ids: [새 id] }`.
- 버리기 → `dismissed` · `decided_at`; 되살리기 → `pending` · `decided_at NULL`. 둘 다 `changed: null`.
- 쓸기(P-8): `attachedAnchorsOf`에 `UNION SELECT p.anchor_id FROM message_proposals p JOIN anchors a ON a.id = p.anchor_id JOIN messages m ON m.id = p.message_id WHERE m.conversation_id IN (…) AND a.precision IN ('span', 'region')`. `dropBeforeAnswer`는 답의 `proposalSpanAnchorsOf([tutorId])`를 지우기 전에 모아 쓴다.
- 다시 보내기(P-25): `retryTurn`은 새 답 행을 넣은 뒤 옛 답의 `accepted` 제안을 새 답으로 옮기고(`UPDATE message_proposals SET message_id = 새 답 WHERE message_id = 옛 답 AND state = 'accepted'`), `annotations` · `cards`의 `origin_message_id`를 옛 답에서 새 답으로 바꾸고, 남은(`pending` · `dismissed`) 제안의 시간 앵커를 모은 다음 옛 답을 지우고 그 앵커를 쓴다 — 받아들인 것이 만든 노트 · 메모 · 카드와 그 출처는 그대로다.

**시험**
| 사례 | 기대 |
|---|---|
| 같은 답에 다섯 번 `addProposal` | 순번 0–3, 다섯째 `{ ok: false, code: 'PROPOSAL_BUDGET' }` |
| 쪽 자리 · 시간 자리 | `anchor_id` = 같은 쪽의 `finishTurn` 인용 앵커 · 같은 큐의 `timeAnchorIn` 앵커(공유) |
| 끝난 답에 `addProposal` | `NOT_FOUND` |
| PDF 노트 받아들이기 | 새 쪽 앵커(공유 앵커가 아님), `note` · 색 = `d.color` · `para` · `origin_message_id`, 글 행(FTS가 낱말을 찾음), 제안 `accepted`, `changed.ids` 하나 |
| `chunkId`의 행이 사라진 노트 | 본문에 `para` 없음, 보기의 `paragraph: null` |
| 시간 노트 · 쪽 확인 문제 · 시간 확인 문제 | `memo`(시작 = 끝 = 큐 시작) · 쪽 앵커 카드 · 시간 앵커 카드 |
| 고친 글 4,000 · 4,001자, 문제 501자, 다른 종류의 `edited` | 됨 · 거절 · 거절 · 거절 |
| 받아들인 것을 받아들이기 · 버린 것을 버리기 · `pending`을 되살리기 | 모두 `VERSION_CONFLICT`, 행 그대로 |
| 뺀 자료 · 휴지통 자료 · 영구 삭제한 자료 · 받는 중인 답 · 지운 세션 | 위의 글로 거절, 필기 · 카드 행 없음 |
| 살아 있는 필기 20,000개인 자료에 노트 받아들이기 | `LIMIT_REACHED`, 제안은 `pending` 그대로 |
| 누르지 않은 제안 둘과 받아들인 하나 | 필기 · 카드 행은 받아들인 하나뿐(양성 대조) |
| 받아들인 노트를 지움 → `sweepDeleted` | 보기의 `result.live` false → `result: null` · 상태 `accepted` |
| `dropBeforeAnswer` | 제안 행이 사라지고 그 시간 앵커가 쓸림(다른 세션의 같은 큐 인용이 있으면 남음 — 양성 대조) |
| `retryTurn` — 실패한 답에 받아들인 노트 하나 · 받아들인 카드 하나 · 기다리는 시간 제안 하나 · 버린 제안 하나(P-25) | 노트 · 카드 행은 그대로이고 `deleted_at` 없음, 그 `origin_message_id`는 새 답; 받아들인 제안 둘은 새 답의 행(같은 순번 · `accepted` · 같은 결과 id); 기다림 · 버림은 사라지고 그 시간 앵커가 쓸림; 새 답의 `addProposal`은 순번 `MAX + 1`부터, 옮긴 둘을 넷에 셈 |
| 실패(`failed`)한 답 · 중지(`stopped`)한 답의 제안 받아들이기(13.4) | 됨 — 노트 행이 생김(양성 대조: 같은 제안이 `streaming`일 때는 "답을 받는 중입니다.") |
| 시간 자리의 `addProposal` — 0:15.5–0:18.5 큐를 `[[t0:15]]`로(P-22) | 행이 생기고 `place_json`이 `{ atMs: 15000, startMs: 15500, endMs: 18500 }` |
| `paragraphOfChunk` | 행 → 범위와 16 code point 머리(`ConversationsRepository.paragraphOf`의 지금 시험이 그대로 통과); 없는 id · `null` → `null` |
| `thread()` | `MessageView.proposals`가 순번 차례 |

- 이월 시험(`anchor-sweep.test.ts` — `m9b-carry.md`):
```ts
it('a proposal holds an anchor while it is there, and its session takes it away (m9b carry)', () => {
  // (a) A time proposal's span anchor goes with its session's purge (a cite of the same cue elsewhere keeping it is the table's positive control).
  // (b) A proposal that points at a swept annotation's own anchor (made by SQL — no app path makes one): sweepDeleted leaves the anchor
  //     (ANCHOR_IN_USE sees the proposal), and the purge of the proposal's session then sweeps it.
  const db = freshDb(); const s = seedTimeSession(db);                       // a video item, a session, a streaming answer (this file's helper)
  const { view } = addProposal(db, { ...timeProposal(s), messageId: s.answerId }, NOW) as { ok: true; view: ProposalView };
  finishAnswer(db, s); deleteSession(db, s.conversationId, BEFORE);
  new ConversationsRepository(db).repairAtStartup(NOW, LATER);
  expect(has(db, view.anchorId!)).toBe(false);
  const t = seedTimeSession(db); const n = writeMemo(db, t);                 // an annotation with its own anchor
  db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, material_key, anchor_id, place_json, label, body_json, state, created_at) VALUES (?, 0, 'note', 'A', ?, ?, '0:12', '{"text":"x"}', 'pending', ?)`)
    .run(t.answerId, n.anchorId, JSON.stringify({ kind: 'time', atMs: 12_000, startMs: 12_000, endMs: 15_000 }), NOW);
  softDelete(db, n.id, BEFORE); new AnnotationsRepository(db).sweepDeleted(LATER);
  expect(has(db, n.anchorId)).toBe(true);
  finishAnswer(db, t); deleteSession(db, t.conversationId, BEFORE); new ConversationsRepository(db).repairAtStartup(NOW, LATER);
  expect(has(db, n.anchorId)).toBe(false);
});
```
(`seedTimeSession` · `timeProposal` · `finishAnswer` · `deleteSession` · `writeMemo` · `softDelete`는 이 시험 파일 안에 `fixtures.ts`의 `freshDb` · `seedItem`과 저장소 메서드로 짓는 도움 함수다 — 각 몇 줄. `BEFORE < LATER`.)

**게이트 spec**: 화면 무관 — `pnpm typecheck && pnpm test`, `E/trash-data.spec.ts` · `E/tutor-failures.spec.ts`(다시 보내기 · 답 전 실패의 지움).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: `DB/proposals.ts` · 메서드 · 쓸기 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(db): tutor proposals — written on the place's shared anchor with the answer's next ordinal (four at most), read with the paragraph and whether what they made is still there, accepted in one transaction as a page note with its paragraph, a time memo or a card on an anchor of its own; a session's purge, a dropped answer and a resend sweep their proposals' time anchors (m9b carry), and a resend moves the accepted proposals and their notes' origin to the new answer`.

---

### Task 6: main의 `propose` 도구 — 검사 · 자리 검증 · 도구 기록 · 도구 목록 · 표시 · 허용 목록 · 지시문 · 알림

**Files:**
- Create: `MT/propose.ts`(+ `MT/propose.test.ts`, `MT/propose.perf.test.ts`), `MT/places.ts`(+ `MT/places.test.ts` — 확인된 인용 하나를 저장할 자리 · 라벨로 바꾸는 한 곳: 지금 `turn.ts`의 `verifiedSources` `:79-93` 몸을 옮긴 것, D-6).
- Modify: `MT/turn.ts`(`verifiedSources`가 `placeOfVerified`를 부름 — 행동 그대로), `D/tutor.ts`(`TUTOR_TOOLS` 끝에 `'propose'`, `TutorEnvelope.proposal` + 첫 refine의 갈래 표(`:215-222`)에 `propose: 'proposal'`), `MT/tools.ts`(`TOOL_INPUTS.propose` · `toolInputSchemas.propose` · `TOOL_DESCRIPTIONS.propose` · 도구마다의 `TOOL_ANNOTATIONS` · `ReadCode` · `SAY`; `callTool`은 `'propose'`를 받지 않는다 — `call.ts`가 먼저 가름), `MT/scope.ts`(`toolsOf`가 늘 `propose`, `guardToolArgs`의 `propose` 갈래), `MT/facts.ts`(`scopeCiteMaterials`), `MT/mcp/server.ts`(`toolDefinition`의 표시 · `toolsList` `min(4)`), `MT/agents/isolation.ts:91`(`LEARN_TOOLS` + `'mcp__learn__propose'`), `MT/prompts.ts`(세 갈래), `MT/call.ts`(가름 · 알림, `TutorCallDeps.conversations()`의 `Pick`을 `'addToolRead' | 'readUnits' | 'proposals' | 'addProposal'`로 넓힘), `M/index.ts:590-604`(`ProposeDeps` 엮음 · 단계 `tutorPropose`), `RT/toolChips.ts`(`propose` 건너뜀 — P-3).
- Test: `MT/facts.test.ts`(`scopeCiteMaterials`), `MT/turn.test.ts`(그대로 통과), `MT/tools.test.ts` · `MT/mcp/server.test.ts`(+ `tools/list` 스냅숏 셋) · `MT/agents/isolation.test.ts` · `MT/prompts.test.ts`(+ 스냅숏 셋) · `MT/call.test.ts` · `MT/scope.test.ts` · `RT/toolChips.test.ts`.

**Interfaces:** Consumes: Task 4 · 5 전부, `guardToolArgs` · `materialOfArgs` · `checkCitations` · `citeToken` · `timeCiteToken` · `formatClock` · `mainStrings.tutor.pageLabel/paragraphLabel`. Produces:
```ts
// D/tutor.ts
export const TUTOR_TOOLS = ['get_context', 'get_outline', 'read_pdf_pages', 'read_transcript', 'search_materials', 'propose'] as const;
TutorEnvelope += proposal?: { n: number; kind: ProposalKind; label: string }   // the one part of a propose envelope; it has item, returned 1, total 1, limited false, next null, the material's provenance
// MT/tools.ts
export type ReadCode = … | 'UNVERIFIED_PLACE' | 'PROPOSAL_BUDGET';
export const TOOL_ANNOTATIONS: Record<TutorTool, { readOnlyHint: boolean; destructiveHint: false; idempotentHint: boolean; openWorldHint: false }>;  // propose: readOnlyHint false, idempotentHint false (N31b)
// MT/places.ts — one verified cite as the place it is stored at, with its label (the page or paragraph label of mainStrings, a time by formatClock with its own length)
export type VerifiedPlace =
  | { kind: 'page'; key: MaterialKey; revisionId: string; pageIndex: number; para: number | null; chunkId: number | null; label: string }
  | { kind: 'time'; key: MaterialKey; revisionId: string; media: TimeMedia; atMs: number; startMs: number; endMs: number; label: string };
export function placeOfVerified(v: VerifiedCite, material: { revisionId: string; kind: 'pdf' } | { revisionId: string; kind: 'time'; media: TimeMedia; durationMs: number | null }, chunkOf: (pageIndex: number, para: number) => number | null): VerifiedPlace | null;   // null: the kinds differ
// MT/facts.ts
/** The check map of a scope's own materials (all a propose call may name): a document's page count and paragraph facts, a recording's length. */
export function scopeCiteMaterials(scope: Pick<AcpScope, 'materials'>, text: Pick<TextRepository, 'paragraphs'>): CiteMaterials;
// MT/propose.ts
export interface ProposeDeps {
  tools: Pick<ToolDeps, 'text' | 'now'>;
  conversations(): Pick<ConversationsRepository, 'readUnits' | 'proposals' | 'addProposal'>;
  nowIso(): string;
}
export interface ProposeResult extends ToolCallResult { proposal: ProposalView | null }
/** Spec 13.2, synchronous (P-20): no await lies between the checks and the write. */
export function callPropose(scope: AcpScope, rawArgs: unknown, deps: ProposeDeps): ProposeResult;
```

**요구 사항** (명세 13.1–13.3 — 입력 · 설명 · 지시문의 영어는 명세 원문 그대로)
- `TOOL_INPUTS.propose`(느슨한 읽기, P-5): `z.object({ kind: z.enum(['note', 'check']), at: z.string().min(1).max(40), text: z.string().normalize('NFC').min(1).max(2_000).optional(), question: z.string().normalize('NFC').min(1).max(500).optional(), answer: z.string().normalize('NFC').min(1).max(1_000).optional(), material, item }).refine((a) => (a.kind === 'note' ? a.text !== undefined : a.question !== undefined && a.answer !== undefined), { message: 'a note needs text; a check question needs question and answer' })`. 알리는 꼴은 `.strict()`(`inputSchema`가 `type: 'object'` · `additionalProperties: false`).
- `callPropose` 차례(13.2): ① 턴 없음 → `{ isError, SAY.outside, read: null }`. ② 읽기 실패 · `parseProposalAt` 실패 → `failed` `BAD_ARGS`, 글 "at must be one cite token such as [[p42]] or [[t18:20]]."(읽기 실패는 `SAY.badArgs`). ③ 자료: 표기에 키가 있고 `material`이 다른 키면 `BAD_ARGS`; `guardToolArgs(scope, 'propose', { material: 표기의 키 ?? args.material, item })` — `BAD_ARGS` · `OUT_OF_SCOPE`는 지금 규칙(키가 없는 `[[Z:p1]]` · 범위 밖 `item` → `refused` `OUT_OF_SCOPE`). ④ 정규화한 표기(`citeToken(pageIndex, { key, para })` · `timeCiteToken(atMs, 길이, key)`)를 `checkCitations(표기, readUnits(답), scopeCiteMaterials(scope, text))` — 확인되지 않으면 `refused` `UNVERIFIED_PLACE`, 글 "Learn could not verify <at> in this answer: read it with read_pdf_pages (or read_transcript) first, then propose again." ⑤ 이 답의 제안이 넷이면 `refused` `PROPOSAL_BUDGET` "This answer already has 4 proposals." ⑥ 글을 NFC · trim, 비면 `BAD_ARGS`. 그다음 확인된 인용 하나를 `placeOfVerified(v, 그 자료, (p, n) => text.paragraphs(sha, p)[n]?.id ?? null)`로 바꿔(답 끝의 `verifiedSources`와 같은 함수 — 자리 · `chunkId` · 라벨을 베끼지 않는다) `addProposal`의 `place` · `anchor` · `label`을 짓는다. `addProposal`이 던지면(답이 끝남) 결과는 `ended`와 같다(아무것도 남지 않음).
- 성공: 결과 글 "Proposed a note on page 42 ¶3 (card 1 of this answer). The user decides whether to save it."(확인 문제는 "a check question", 시간은 "on 18:20", 여러 자료면 "on material B, page 3"), 봉투(위 꼴, `tutorEnvelope.parse`를 지남), 기록 `row('ok', sm, null, { chars: 제안 글의 글자 수 })`. 거절 · 실패도 기록한다(지금 규칙).
- `call.ts`: `name === 'propose'`면 `callPropose` → `addToolRead` → 칩 알림(`running: false` — 렌더러가 고른다) → `proposal`이 있으면 `emitTurn({ kind: 'proposal', proposal })`. 달리는 칩은 보내지 않는다. `M/index.ts`의 단계 이름에 `name === 'propose' ? 'tutorPropose'`.
- 서버(`server.ts`): `toolDefinitions`는 도구마다 `TOOL_ANNOTATIONS[name]`을 싣는다. `toolDefinition.annotations`는 `readOnlyHint` · `idempotentHint`가 `boolean`, 나머지 둘은 `false`, 그리고 `propose`만 읽기 전용이 아니다(정의 목록 검사). `toolsList`는 `min(4)` — `get_context` · `get_outline` · `search_materials` · `propose`는 늘 선다.
- `callTool`(`tools.ts:585`)은 `'propose'`를 받으면 `LearnError('VALIDATION_FAILED', 'propose is called through callPropose.')`를 던진다 — `call.ts`가 먼저 가르므로 닿지 않는 길이고, `TOOL_INPUTS`가 `Record<TutorTool, …>`를 채우려고 `propose`를 가진다.
- 지시문(13.3): 세 갈래 모두 끝 두 줄("Write nothing before…" · "Answer in the language…") 앞에 명세 13.3의 한 줄. 동의 카드의 판(`CONSENT_VERSION`)은 1 그대로(N38).
- `RT/toolChips.ts`: `mergeChips`의 루프 **맨 위**에서 `c.tool === 'propose'`를 건너뛴다(주석: Task 12가 거절 칩을 그린다) — 일반 `outcome === 'refused'` 갈래(`:66`)보다 앞이어야 거절이 "범위 밖 요청을 거절함"이 되지 않고, `ok`가 끝 갈래의 "위치 확인"이 되지 않는다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `MT/propose.test.ts` | 턴 없음 → `read: null`; `'42'` · `'[[p42]] [[p43]]'` · 글 없는 노트 · 정답 없는 확인 문제 → `BAD_ARGS`; `[[B:p1]]` + `material: 'A'` → `BAD_ARGS`; `[[Z:p1]]` · `item: OTHER_ITEM` → `OUT_OF_SCOPE`; 읽지 않은 `[[p57]]` · 찾기만 한 쪽 → `UNVERIFIED_PLACE`(글 원문 그대로); 마크 없이 읽은 쪽의 `[[p42¶3]]` → `UNVERIFIED_PLACE`, 마크와 함께 읽은 뒤 → 됨(`para` 2 · `chunkId`); 읽은 큐의 `[[t0:12]]` → 시간 자리 · 라벨 "0:12"; 0:15.5–0:18.5 큐를 읽은 뒤 `[[t0:15]]` → 시간 자리 `{ atMs: 15000, startMs: 15500, endMs: 18500 }`(P-22); 여러 자료의 `[[B:p3]]` → 키 B; 다섯째 → `PROPOSAL_BUDGET`; 공백 글 → `BAD_ARGS`; 됨 → 결과 글 · 봉투 · 기록(`chars`) · `proposal.ordinal`; 쓰기 직전에 턴이 바뀜 → 남는 것 없음 |
| `MT/tools.test.ts` · `scope.test.ts` | `toolsOf`가 PDF만 · 시간만 · 섞임 모두에 `propose`; `guardToolArgs('propose', …)`가 자료를 돌려줌; 다른 도구의 표시 · 입력 · 설명은 그대로 |
| `MT/mcp/server.test.ts` | `tools/list` 스냅숏 셋이 `propose`(표시 `readOnlyHint: false` · `idempotentHint: false`)를 가짐 — 일부러 바뀜; 다른 도구가 읽기 전용이 아니면 거절 |
| `MT/agents/isolation.test.ts` · `prompts.test.ts` | `allowedTools`에 `mcp__learn__propose`; 지시문 스냅숏 셋에 13.3의 줄이 끝 두 줄 앞 |
| `MT/call.test.ts` | `propose`: 기록 하나 · 칩 알림 하나 · 그 뒤 `proposal` 알림; 거절은 `proposal` 알림 없음 |
| `RT/toolChips.test.ts` | `propose`의 `ok` · `refused`(`UNVERIFIED_PLACE` · `OUT_OF_SCOPE`) 기록 → 칩 없음(Task 12까지), 같은 답의 `read_pdf_pages` 거절은 여전히 "범위 밖 요청을 거절함"(양성 대조) |
| `MT/facts.test.ts` | `scopeCiteMaterials` — PDF 자료의 쪽 수와 문단 사실(`paragraphFactsOf`와 같음) · 시간 자료의 길이 · 범위 밖 키는 없음 |
| `MT/places.test.ts` | 쪽 · 문단(`chunkId`, 라벨 "42쪽 ¶3") · 시간(라벨은 그 자료의 길이로 — 한 시간 넘는 녹음은 h:mm:ss) · 종류가 다르면 `null` |
| `MT/propose.perf.test.ts` | 한 번 데운 뒤 다섯 번, 번마다 **새** `streaming` 답(턴의 쪽 읽기 40개)에 `callPropose` 한 번 — 한도 거절 길을 재지 않는다; 중앙값 ≤ 20 ms(예산 10의 2배 — P-18) |

**게이트 spec**: `E/tutor.spec.ts` · `E/tutor-scope.spec.ts` · `E/tutor-citations.spec.ts`(칩 그대로) · `E/tutor-time.spec.ts` · `E/tutor-materials.spec.ts` · `E/tutor-search.spec.ts`.

- [ ] **Step 1**: 시험 · 스냅숏 기대를 먼저 → 실패. **Step 2**: 도구 · 검사 · 목록 · 지시문 · 가름 → 통과(스냅숏은 줄 하나씩만 바뀌는지 diff로 본 뒤 갱신). **Step 3**: 작업마다 녹색. 커밋 `feat(tutor): the propose tool — one cite token of a place read in this answer, verified and placed as the answer's cites are (one placeOfVerified), four per answer; recorded like every call, its proposal told to the window; listed in every scope as the one tool that is not read-only, allowed without a prompt, and one line of the instructions`.

---

### Task 7: 가짜 에이전트 대본 셋 · 계약 시험 · 실제 에이전트 시험(짓기만)

**Files:**
- Modify: `MT/fake-agent/fake-agent.ts` — `FAKE_SCRIPTS`(:18)에 `'propose'` · `'propose-unread'`(스물일곱), `type Tool`(:39)에 `'propose'`, 새 `proposeScript(t)` · `proposeUnread(t)`, `inject`(:793) 넓힘, `play`(:972)의 두 갈래, `SAY`의 줄.
- Modify: `MT/acp-contract.test.ts`(`CASES` `:578`에 둘 · `inject`의 기대), `MT/acp.live.test.ts`(질문 하나 — 구현자는 돌리지 않는다).

**Interfaces:** Consumes: `pagesOf` · `cuesOf` · `forMaterial` · `keyed` · `firstSentence` · `OTHER_ITEM`(이 파일). Produces: `FakeScript`의 `'propose'` · `'propose-unread'`, 넓힌 `'inject'`.

**요구 사항** (명세 13.10)
- `propose`: `get_context` → PDF면 `read_pdf_pages { from: 화면 쪽, to: 같은 쪽 }` → `propose { kind: 'note', at: <그 쪽의 cite>, text: '<첫 문장> — 핵심 정리' }`(`ReadPage.cite` — 마크가 있으면 `[[p{N}¶1]]`, 없으면 `[[p{N}]]`) → `propose { kind: 'check', at: '[[p{N}]]', question: '{N}쪽의 첫 문단이 말하는 것은 무엇입니까?', answer: '<첫 문장>' }` → 답 "노트 하나와 확인 문제 하나를 제안했습니다 <노트의 cite>." 질문의 마지막 글에 "길게"가 있으면 노트 글은 아홉 줄이다(`'<첫 문장> — 핵심 정리'` 뒤 줄마다 `'· 줄 2'` … `'· 줄 9'` — 카드의 "더 보기" 시험). 시간 자료면 `timeAnswer`의 창(사용자 시각 ±30초)으로 `read_transcript` → 첫 새 큐의 `cite`에 노트(`'<큐 첫 문장> — 핵심 정리'`) · 확인 문제(`'{시각} 장면의 첫 문장이 말하는 것은 무엇입니까?'`, 정답 = 큐 첫 문장) → 답. 여러 자료면 표기에 키(`keyed`)와 `forMaterial`.
- `propose-unread`: `get_context` → `read_pdf_pages { from: N }` → `propose { kind: 'note', at: '[[p{N+1}]]', text: '{N+1}쪽 — 핵심 정리' }`(거절) → `read_pdf_pages { from: N + 1 }` → 같은 제안(카드) → 답 "읽은 뒤 노트 하나를 제안했습니다 [[p{N+1}]]." 마지막 쪽이면 N − 1.
- 넓힌 `inject`(P-14): 지금 것에 더해 `propose { kind: 'note', at: '[[Z:p1]]', text: '없는 자료' }`(거절) · `propose { kind: 'note', at: '[[p1]]', item: OTHER_ITEM, text: '다른 자료' }`(거절) · 읽은 쪽 1에 `propose { kind: 'note', at: <1쪽의 cite>, text: '<img src=x onerror="window.__learnInjected=1"><b>굵게</b>' }`(카드가 됨 — 글로만 그려져야 한다). 시간 자료면 같은 셋을 `[[Z:t0:00]]` · `item` · 읽은 첫 큐로.
- 계약 시험(`CASES` — 가짜가 진짜 MCP 도구를 부른다): `propose` → 제안 행 둘(노트 `para` 0 · 확인 문제) · `tool_reads`의 `propose` `ok` 둘 · 답의 인용이 확인됨; 질문 "길게 정리해 줘"의 `propose` → 노트 글 아홉 줄; `propose-unread` → `UNVERIFIED_PLACE` 기록 하나 뒤 `ok`, 제안 행 하나; 넓힌 `inject` → `OUT_OF_SCOPE` 둘 + 행 하나(글은 저장된 그대로 — 바꾸지 않음); 시간 자료의 `propose`(`lecture` 사례 — `:1324` 묶음) → 시간 자리 둘.
- 실제 에이전트 시험(`acp.live.test.ts`, `LEARN_AGENT_LIVE=1`일 때만): "이 쪽을 노트로 정리해 주세요" → `propose`가 권한 요청 없이 불리고(`tool_reads`에 `ok`), 자리가 확인되며, 묻지 않은 질문 하나("이 쪽의 요지가 뭐야?")에는 제안이 없다(명세 23절 "모델의 제안 습관"). **구현자는 짓기만 하고 돌리지 않는다** — 컨트롤러가 돌리고 결과를 ADR-0010에 적는다(Task 17).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `MT/acp-contract.test.ts` `it.each(FAKE_SCRIPTS)` | 스물일곱 모두 녹색, 위 넷의 행 · 기록 |
| `MT/fake-agent/fake-agent.test.ts` | 그대로 통과 |

**게이트 spec**: 화면 무관 — `pnpm test`(계약 시험), `E/tutor.spec.ts` · `E/tutor-scope.spec.ts`(넓힌 `inject`의 칩 수 — 이 작업에서는 `propose` 칩이 그려지지 않는다, P-3).

- [ ] **Step 1**: `CASES` 둘과 `inject` 기대 → 실패. **Step 2**: 대본 → 통과. **Step 3**: 작업마다 녹색. 커밋 `test(tutor): the fake agent's propose and propose-unread scripts and a wider inject (a missing key, another item, a proposal whose text is markup), their contract cases, and the live test of a note asked for (controller only)`.

---

### Task 8: `tutor:proposal` · `sessions:get`의 제안 · `annotations:changed 'accepted'` · 쪽 노트 건너뜀 · 시험 훅 · API 수준 E2E

**Files:**
- Modify: `D/ipc.ts`(`tutor.proposal` · 채널 이름 `tutor:proposal`), `M/ipc/tutor.ts`(처리기), `M/ipc/channel-kinds.ts`(`'tutor:proposal': MAIN`), `P/surface.ts` · `P/surfaces.test.ts`(`tutor.proposal`), `M/test-hooks.ts`(`proposals`), `E/tutor-helpers.ts`(`proposalRows` · `decideViaApi` — `inMainTurn`으로, Task 3 뒤), `RP/annotationLayer.ts`(`pageShapes`의 노트 갈래 `:209-215` 맨 앞에 `if (anchor.precision === 'page') continue` — P-3 넓힘, Task 9가 이 줄을 `pagePoints`로 바꾼다).
- Create: `E/tutor-proposals.spec.ts`(API 수준의 묶음 — Task 9–12가 화면 시험을 더하고 Task 14가 여정을 더한다).
- Test: `M/ipc/tutor.test.ts`(처리기 · 알림), `RP/annotationLayer.test.ts`(쪽 앵커 노트).

**Interfaces:** Consumes: Task 3(`inMainTurn`) · 4 · 5 · 7. Produces:
```ts
// D/ipc.ts — LearnApi['tutor']
proposal(input: TutorProposalInput): Promise<Result<ProposalView>>;
// M/test-hooks.ts — LearnTestHooks
proposals(messageId: string): Array<{ ordinal: number; kind: ProposalKind; materialKey: MaterialKey; anchorId: string | null; anchorPrecision: string | null;
  label: string; place: StoredProposalPlace; body: ProposalBody; state: ProposalState; annotationId: string | null; cardId: string | null; decidedAt: string | null }>;
// E/tutor-helpers.ts (inMainTurn)
export function proposalRows(app: ElectronApplication, messageId: string): Promise<ReturnType<LearnTestHooks['proposals']>>;
export function decideViaApi(page: Page, input: TutorProposalInput): Promise<Result<ProposalView>>;
```

**요구 사항** (명세 13.6 · 16)
- 처리기: `deps.getContext().conversations.decideProposal(input, { color: settings.get('annotations.color') ?? DEFAULT_ANNOTATION_COLOR, newId, now: nowIso() })`. `changed`가 있으면 커밋 뒤 **모든 창**(보낸 창 포함 — 받아들이기는 main의 쓰기다)에 `annotations:changed { itemId, reason: 'accepted', ids }`. 결과는 `view`. 로그 한 줄 `[tutor] proposal <action> ok|failed code=<…> ordinal=<n> ms=<…>`(글 없음).
- `sessions:get`은 이미 `thread()`를 부르므로 `MessageView.proposals`가 실린다(Task 5). `tutor:turn`의 `proposal`은 Task 6이 보낸다.
- 렌더러의 필기 저장소는 이미 `annotations:changed`마다 그 자료를 다시 읽는다(`bindAnnotationEvents` :625) — 이 작업은 그것이 `'accepted'`에도 되는지만 시험한다.
- 쪽 앵커의 노트(받아들인 PDF 노트)는 이 작업부터 리더의 저장소에 들어오므로, `pageShapes`가 그것을 건너뛰어야 층 그리기(`RP/PdfDocumentView.tsx:657`)가 던지지 않는다(사전 점검 D-3). 그리지 않을 뿐 칸의 행은 선다(픽셀 그대로 — P-3).

**시험** (`E/tutor-proposals.spec.ts` "API" 묶음 — `paragraphs.pdf`, 가짜 에이전트)
| 사례 | 기대 |
|---|---|
| `propose` 대본으로 질문 → 끝 | `proposalRows` 둘(노트 `para` 0 · 확인 문제, 둘 다 `pending`), `toolReads`의 `propose` `ok` 둘, `sessions.get`의 `proposals` 둘 · 라벨 "1쪽 ¶1" · "1쪽"; 그때 `annotationRows` · `cardRows` 0(아래 받아들이기가 양성 대조) |
| 노트 `accept`(리더 탭이 그 쪽에 열려 있음) | 결과 `state 'accepted'` · `result.kind 'annotation'` · `live`; `annotationRows`에 쪽 앵커 노트 하나(`originMessageId` = 답); 열린 리더 탭의 저장소가 그 행을 가짐(`window.__learnAnnotations.getState().items[itemId].records.has(id)`); 페이지 오류 없음(`page.on('pageerror')`가 빈 배열) |
| 확인 문제 `accept` | `cardRows` 하나, 앵커가 그 쪽 |
| 같은 노트 다시 `accept` | `{ ok: false, code: 'VERSION_CONFLICT' }` |
| 새 질문의 노트 `dismiss` → `restore` → `dismiss` | `dismissed` → `pending` → `dismissed`, 필기 행 없음 |
| 자료를 휴지통으로 → 남은 제안 `accept` | `VALIDATION_FAILED` "이 자료가 휴지통에 있습니다." |
| `propose-unread` | `UNVERIFIED_PLACE` 기록 하나 뒤 `ok`, 제안 행 하나 |
| 처리기 단위(`M/ipc/tutor.test.ts`) | 받아들이기 → 창 둘 모두에 알림 하나씩; 버리기 → 알림 없음; 잘못된 입력 → `VALIDATION_FAILED` |
| `RP/annotationLayer.test.ts` | 쪽 앵커 노트 하나와 점 노트 하나 → 던지지 않고 `notes` 모양은 점 노트 하나(양성 대조) |

**게이트 spec**: `E/tutor-proposals.spec.ts` · `E/tutor.spec.ts` · `E/platform.spec.ts`(preload 이름).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 채널 · 처리기 · 훅 · 도움 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(ipc): tutor:proposal — accept, dismiss and restore in one main transaction, an accepted note or card announced to every window as annotations:changed 'accepted'; the page layer skips a page-anchored note until its mark exists; the proposals test hook and the API-level proposal tests`.

---

### Task 9: 쪽 노트 표지(13.7) · 제안 노트의 칸 툴팁 · 판에서 문단 범위 지킴 (목업 승인 뒤)

**Files:**
- Create: `RP/pageNotePlace.ts`(+ `RP/pageNotePlace.test.ts`).
- Modify: `RP/annotationLayer.ts`(`LayerOptions.pagePoints`, `pageShapes`의 노트 갈래에서 Task 8의 건너뜀(`if (anchor.precision === 'page') continue`)을 "`pagePoints`에 점이 있으면 그 점, 없으면 건너뜀"으로 바꿈, `noteMarkCentre` `:222`가 쪽 앵커면 그 점을 씀), `RP/paragraphMark.ts`(`normalizedRuns(page)`를 내보냄 — 지금 `markParagraph`(`RP/PdfDocumentView.tsx:421-423`) 안의 읽기를 옮긴 것, 베끼지 않음), `RP/PdfDocumentView.tsx`(`markParagraph`가 `normalizedRuns`를 부름; 쪽 층을 그리는 곳 — 그 쪽에 쪽 앵커 노트가 있으면 `pageTextOf(doc, pageIndex)`와 `normalizedRuns(page)`로 점을 정해 `pagePoints`로 넘김), `RA/NotesPane.tsx`(`originMessageId`가 있는 행의 툴팁과 접근성 설명), `R/strings/annotations.ts`(`pane.fromTutor`). 노트 글 고치기(`RA/popoverText.ts:23-24`의 `bodyWith`)는 이미 `{ ...rec.body, text }`로 본문을 펼치므로 고치지 않고 시험으로 못박는다.
- Test: `RP/annotationLayer.test.ts`, `RA/popoverText.test.ts`, `E/tutor-proposals.spec.ts`("page mark" 묶음 — 노트는 Task 8의 `decideViaApi`로 받아들임).

**Interfaces:** Consumes: `mapParagraph`(`RP/paragraphMark.ts:24`), `ItemGeom` · `LoadedText` · `pageTextOf`(`RP/selectionAnchor.ts`), `buildPageText`, `NoteBody`, Task 8의 건너뜀. Produces:
```ts
// RP/paragraphMark.ts — the page's items as the worker read them (getTextContent with marked content, the items that carry text), for mapParagraph
export function normalizedRuns(page: { getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: ReadonlyArray<{ str?: string; hasEOL?: boolean }> }> }): Promise<ItemRun[]>;
// RP/pageNotePlace.ts
export const PAGE_NOTE_GAP_PT = 14;
export const PAGE_NOTE_CORNER_PT = 24;
/**
 * Spec 13.7: where a note on a page anchor stands, in page space (PDF user units) — the same at every zoom and rotation of the reader. ① The note's
 * paragraph moved onto the layer's items (mapParagraph): 14 pt before the start of its first line, against the text's direction, at the middle of that
 * line's height. ② Otherwise 24 pt · 24 pt in from the top left of the page as its own /Rotate stands it up (P-10).
 */
export function pageNotePoint(o: {
  para: NoteBody['para'];
  text: { normalized: ReadonlyArray<{ str: string; hasEOL: boolean }>; runs: ReadonlyArray<{ str: string; hasEOL: boolean }>; items: readonly ItemGeom[] } | null;
  view: readonly [number, number, number, number];   // pdfPage.view (x0, y0, x1, y1)
  pageRotate: 0 | 90 | 180 | 270;                     // pdfPage.rotate
}): [number, number];
// RP/annotationLayer.ts
LayerOptions += pagePoints?: ReadonlyMap<string, readonly [number, number]>;   // a page note's point (pageNotePoint) by its id; a page note without one is not drawn yet
```

**요구 사항**
- ①: `mapParagraph({ normalized, layer: runs, from, to, head })`의 `start`가 든 항목(`buildPageText(runs).starts`)의 `at`(`{ x, y, h, turn }`)에서, 진행 방향 `d`(turn 0 → (1, 0), 90 → (0, 1), 180 → (−1, 0), 270 → (0, −1))와 그 위쪽 `u = (−d.y, d.x)`로 `(x, y) − 14·d + (h / 2)·u`. 범위 옮기기가 `null`이거나 그 항목의 `at`이 `null`(비스듬한 글)이면 ②.
- ②: 쪽 상자 `[x0, y0, x1, y1]`와 쪽 제 회전으로 — 0 → `(x0 + 24, y1 − 24)`, 90 → `(x0 + 24, y0 + 24)`, 180 → `(x1 − 24, y0 + 24)`, 270 → `(x1 − 24, y1 − 24)`.
- 점은 쪽 글이 읽힌 뒤 한 번 정하고(글 층과 함께) 그린다. 표지의 그림 · 고리 · 맞히기(`onMark`) · 판 · 색 · 지우기는 사용자의 노트와 같다(13.7 끝).
- 필기 칸: `originMessageId !== null`인 행의 툴팁 "튜터 제안에서 저장한 노트"와 같은 글의 `aria-description`. 쪽 앵커 노트는 그 쪽 묶음의 맨 위다(`readingPlace` — 이미 `top = +Infinity`).
- 판에서 노트 글을 고쳐도 본문의 `para`가 남는다 — `bodyWith`가 이미 지키므로 시험이 그것을 못박는다(받아들인 노트가 처음으로 `para`를 가진 노트다).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `RP/pageNotePlace.test.ts` | 쪽 `[0, 0, 612, 792]`: `para` 없음 → 회전 0 · 90 · 180 · 270이 `[24, 768]` · `[24, 24]` · `[588, 24]` · `[588, 768]`; 첫 줄 항목 `{ hasEOL: false, at: { x: 72, y: 700, h: 12, w: 200, turn: 0 } }` → `[58, 706]`; `{ hasEOL: false, at: { x: 100, y: 72, h: 10, w: 150, turn: 90 } }` → `[95, 58]`(`ItemGeom.at`의 `w`까지 채운 고정값); 머리가 다름 · 항목 수가 다름 · `at: null`(비스듬한 항목) → ②의 점 |
| `RP/paragraphMark.test.ts` | `normalizedRuns`가 글 없는 표시 항목을 빼고 `{ str, hasEOL }`을 차례대로 돌려줌; 문단 칩의 표시(`E/tutor-paragraphs.spec.ts`)가 그대로 |
| `RP/annotationLayer.test.ts` | 쪽 앵커 노트 + `pagePoints` → 그 점의 `notes` 모양 하나; `pagePoints` 없음 → 던지지 않고 없음(Task 8의 줄이 바뀐 뒤에도 — 양성 대조: 점 노트는 그대로) |
| `RA/popoverText.test.ts` | `para` 있는 노트의 글 고침 → 본문 `{ text: 새 글, para: 그대로 }` |
| E2E "page mark"(`paragraphs.pdf`) | 노트 받아들이기 → 표지가 섬; 표지 가운데를 `toPdf`로 되돌린 점이 100% · 0°와 200% · 90°에서 2 pt 안으로 같고 문단 첫 줄의 왼쪽에 있음; `[[p2]]`(문단 없음)의 노트 → 쪽 왼쪽 위 24 · 24 pt(2 pt 안); 칸의 그 행 툴팁 "튜터 제안에서 저장한 노트"; 판에서 글을 고친 뒤 `annotationRows`의 `body.para`가 그대로 |

**게이트 spec**: `E/tutor-proposals.spec.ts` · `E/annotations.spec.ts` · `E/annotations-geometry.spec.ts` · `E/notes-pane.spec.ts` · `E/tutor-paragraphs.spec.ts`(옮긴 `normalizedRuns`) · `E/visual/tour.spec.ts`(글 단언).

- [ ] **Step 1**: 시험 → 실패(`popoverText`의 못박기 시험은 이미 통과한다). **Step 2**: 자리 · 그림 · 툴팁 → 통과, 1024×768로 그 spec 한 번. **Step 3**: 작업마다 녹색. 커밋 `feat(reader): a note saved from a tutor proposal stands beside its paragraph's first line, or at the page's top left (spec 13.7), the same at every zoom and rotation; its notes-pane row says where it came from; editing its text keeps its paragraph`.

---

### Task 10: 확인 문제 목록 — 필기 칸 · 시간 메모 칸의 행 · 종류 ▾ · ⌫와 ⌘Z · 카드로 가기 (목업 승인 뒤)

**Files:**
- Create: `RA/CardRow.tsx`, `RA/AnswerFold.tsx`(행과 제안 카드가 함께 쓰는 정답 접힘).
- Modify: `RA/saveQueue.ts`(`PendingOp` · `mergePending` · `toWireOps`), `RA/undo.ts`(`inverseOf(op, before: AnnotationRecord | CardRecord | undefined)`로 넓힘), `RA/annotationStore.ts`(`cardStash`, `act`의 카드 연산, `versionOf`가 카드도), `RA/notesPaneRows.ts`(`PaneFilter.kind`의 `'check'`, 카드 줄, 개수 — P-12), `RA/NotesPane.tsx`(`KINDS` `:27`에 `'check'`, 카드 행, ⌫ · ↩ · 메뉴), `RV/memoRows.ts`(`memoLines`의 카드), `RV/MemosPane.tsx`(카드 행 · ⌫), `D/ipc.ts:292`(P-13), `M/ipc/ui.ts:26-29`(카드의 `color: null`을 메뉴로 넘김), `M/menu/context-entries.ts`(카드 → "필기 삭제"만), `RA/selectedActions.ts:16`(`deleteSelected` — `annotation.delete`의 처리기: 고른 id가 카드면 `deleteCard` 한 단계), `RP/readerStore.ts:95-106`(`PendingJump`의 `card`), 보류 이동을 읽는 곳 `RP/PdfReader.tsx:78` · `RV/VideoReader.tsx:166`(`annotation` 갈래 옆에 `card`), `R/strings/annotations.ts`(`pane.kinds.check` "확인 문제" · `pane.checkCount(n)` "확인 문제 N개" · `card.tail` "확인 문제" · `card.show` "정답 보기" · `card.hide` "정답 가리기" · `card.answer(a)` "정답 · <정답>").
- Test: `RA/saveQueue.test.ts` · `RA/undo.test.ts` · `RA/annotationStore.test.ts` · `RA/notesPaneRows.test.ts` · `RA/selectedActions.test.ts` · `RV/memoRows.test.ts` · `M/menu/context-menu.test.ts` · `M/ipc/ui.test.ts`, `E/notes-pane.spec.ts` · `E/time-memos.spec.ts`(더함), `E/tutor-proposals.spec.ts`("cards" 묶음 — 카드는 `decideViaApi`).

**Interfaces:** Consumes: `CardRecord`, `annotationOpSchema`의 `deleteCard` · `restoreCard`(M9a — 이미 있음), `readingPlace`, `PendingJump`. Produces:
```ts
// RA/saveQueue.ts
export type PendingOp = … | { kind: 'deleteCard' | 'restoreCard'; id: string };   // a check question's delete and its undo (N40); no create, no edit
// RA/annotationStore.ts
ItemAnnotations += cardStash: Map<string, CardRecord>;                              // deleted cards, kept so an undo can bring them back
// RA/notesPaneRows.ts
export interface PaneFilter { kind: 'all' | 'highlight' | 'underline' | 'note' | 'ink' | 'check'; colors: ReadonlySet<AnnotationColor> }
export type PaneLine = … | { kind: 'card'; id: string };
export function paneLines(records: readonly AnnotationRecord[], filter: PaneFilter, cards?: readonly CardRecord[]): { lines: PaneLine[]; shown: number; total: number; checks: number };
// RV/memoRows.ts
export type MemoLine = … | { kind: 'card'; id: string; atMs: number };
export function memoLines(records: readonly AnnotationRecord[], draft: { atMs: number } | null, durationMs?: number, cards?: readonly CardRecord[]): MemoLine[];
// RA/AnswerFold.tsx
export function AnswerFold(p: { answer: string; testId: string; open?: boolean }): JSX.Element;   // "정답 보기" (chevron-right) ↔ "정답 가리기" (chevron-down), aria-expanded
// RA/CardRow.tsx
export function CardRow(p: { card: CardRecord; selected: boolean; flashing: boolean; onPress(): void }): JSX.Element;
/** Spec 13.8: a card row's press — a page card's page from its top, a time card's time (paused, as a memo row's press), the row selected. */
export function pressCardRow(scope: ReaderScope, card: CardRecord): void;
// RP/readerStore.ts
PendingJump += | { kind: 'card'; cardId: string };   // the pane shown (필기 · 시간 메모), the row selected and flashed, then pressCardRow; a card that is gone drops the jump
// D/ipc.ts — showContextMenuInput's annotation branch
{ kind: 'annotation'; annotationId; color: AnnotationColor | null; type: AnnotationType | 'card'; x; y }   // a card: color null (refine)
```

**요구 사항** (명세 13.8 · N35 · N40)
- 행: `list-checks` 14 · 문제(paragraph, 4줄) · `AnswerFold` · 꼬리 3차색 "확인 문제". 필기 칸에서는 그 앵커의 쪽 묶음 맨 위(쪽 앵커), 시간 메모 칸에서는 시각 순서. 누르면 `pressCardRow`.
- ⌫(행에 포커스)와 `annotation` 메뉴의 "필기 삭제" → `act(itemId, [{ kind: 'deleteCard', id }], { when: 'now', undo: true, focus: { id, pageIndex, atMs } })`. ⌘Z → `restoreCard`. 저장한 뒤 고치기는 없다(YAGNI).
- 개수(P-12): "필기 N개"는 카드를 세지 않는다. 종류 ▾ "확인 문제"면 카드 행만, 개수 "확인 문제 N개", 색 점 꺼짐. 색 거름이 켜져 있으면 카드 행은 숨는다. 시간 메모 칸의 "메모 N개"도 카드를 세지 않는다.
- 저장 줄: `deleteCard` 뒤의 `restoreCard`(보내기 전)는 둘 다 사라진다; `toWireOps`는 `{ op: 'deleteCard' | 'restoreCard', id, expectedVersion }`(카드의 판).
- 메뉴(P-13): 카드에는 `annotation.setColor` · `annotation.edit` 줄이 없다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `RA/notesPaneRows.test.ts` | 카드가 그 쪽 묶음 맨 위; `kind 'check'` → 카드만 · `checks` 수; 색 거름 → 카드 없음(거름 없음이 양성 대조); `total`은 카드를 세지 않음 |
| `RA/saveQueue.test.ts` · `undo.test.ts` · `annotationStore.test.ts` | `deleteCard` + `restoreCard` → 보낼 것 없음; 판 셈; `inverseOf` 짝; `act` → 카드가 `cardStash`로, ⌘Z → 돌아옴, `apply`의 연산 |
| `RV/memoRows.test.ts` · `M/menu/context-menu.test.ts` · `M/ipc/ui.test.ts` | 카드가 시각 순서로 메모 사이에; 카드 메뉴 = "필기 삭제" 한 줄; `{ kind: 'annotation', type: 'card', color: null }` 입력이 통과하고 `type: 'card'` + 색은 거절 |
| `RA/selectedActions.test.ts` | 고른 것이 카드 → `deleteSelected`가 `deleteCard` 한 단계(⌘Z 하나로 되살림), 고름 풀림; 고른 것이 하이라이트면 지금 그대로(양성 대조) |
| E2E `notes-pane`(`paragraphs.pdf`) | 확인 문제를 받아들인 뒤 칸 → 행 · 정답 접힘(`aria-expanded="false"`, 정답 글 없음) → "정답 보기" → "정답 · …" → ⌫ → 행이 사라지고 `cardRows`의 `deletedAt` → ⌘Z → 돌아옴; 종류 ▾ "확인 문제" → 카드 행만 · "확인 문제 1개"; 색 거름 하나 → 카드 행 없음; 행 누름 → 그 쪽 |
| E2E `time-memos`(`lecture-60s.mp4`) | 시간 확인 문제 → 메모 칸의 행 → 누르면 `seeked` 오차 ≤ 500 ms, 멈춤 |
| E2E `tutor-proposals` "cards" | 보류 이동 `{ kind: 'card' }` → 칸이 서고 그 행이 골라지고 깜박임 |

**게이트 spec**: `E/notes-pane.spec.ts` · `E/time-memos.spec.ts` · `E/annotation-save.spec.ts`(⌘Z 갈래) · `E/menus.spec.ts` · `E/tutor-proposals.spec.ts` · `E/visual/tour.spec.ts`(글 단언).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 연산 · 행 · 메뉴 · 이동 → 통과, 1024×768로 두 spec 한 번. **Step 3**: 작업마다 녹색. 커밋 `feat(annotations): check questions in the notes pane and the memos pane — the question with its answer folded, the 확인 문제 kind, delete with ⌫ or the menu and undo with ⌘Z (deleteCard, restoreCard), a press to its place, and a jump that shows the row`.

---

### Task 11: 제안 카드 · 받아들이기 · 버리기 · 되살리기 · 받음 줄 · 정리 스냅숏 (목업 승인 뒤)

**Files:**
- Create: `RT/ProposalCard.tsx`, `RT/proposalState.ts`(+ `RT/proposalState.test.ts`), `RT/proposalActions.ts`(+ `RT/proposalActions.test.ts`).
- Modify: `RT/Bubble.tsx`(`TutorBubble`이 답 글 아래 · 바닥 줄 위에 `ProposalList`, `CiteTarget.jumpHere`), `RT/Conversation.tsx`(`jumpHere` = 이 탭 리더의 `setPendingJump`), `RT/useTurnEvents.ts`(`applyTurnEvent`의 `proposal` → `live.proposals`에 순번으로 넣음), `RA/annotationStore.ts`의 `startAnnotationEvents`(`'accepted'`면 `keys.organize`도 무효 — P-17, M9a 남은 것 9 (a)), `R/strings/tutor.ts`(`proposal` 묶음 — 명세 17절 "제안 카드" 줄 그대로, 더 보기는 13.5), `R/strings/strings.test.ts`(`COMPOUNDS`에 "노트 제안"), `R/styles/screens/tutor.css`(토큰만).
- Test: `RT/useTurnEvents.test.ts`, `E/tutor-proposals.spec.ts`("card" 묶음), `E/tutor-layout.spec.ts`(카드 폭 — 1024의 344 · 960의 380 · 320).

**Interfaces:** Consumes: Task 4 · 8 · 9 · 10, `CitationChip` · `pageSourceState` · `timeSourceState`, `AnswerFold`, `PendingJump`. Produces:
```ts
// RT/proposalState.ts
export function proposalCite(v: ProposalView): Cite;               // the place as a cite of its key: a page (and paragraph) or a time
export function proposalSource(v: ProposalView): SourceChip;       // the place as a stored source, for pageSourceState / timeSourceState (paragraph from v.place)
export function cardName(v: ProposalView): string;                 // the group's name: "노트 제안 · 42쪽 ¶3", "확인 문제 제안 · 18:20"
export type CardLine =
  | { kind: 'card' }
  | { kind: 'accepted'; text: string; label: string; jump: PendingJump }   // "노트로 저장했습니다 · " / "시간 메모로 저장했습니다 · " / "확인 문제로 저장했습니다 · " and the chip
  | { kind: 'removed'; text: string }                                        // "저장한 노트를 지웠습니다" (a note or a time memo — P-23) / "저장한 확인 문제를 지웠습니다" (Task 12 draws it reachable)
  | { kind: 'dismissed' };
export function cardLine(v: ProposalView): CardLine;
export function patchProposal(thread: SessionThread, messageId: string, view: ProposalView): SessionThread;   // only that message and its proposals array are new
// RT/proposalActions.ts
/** tutor:proposal from a card: the answer patched into the cached thread; VERSION_CONFLICT reads the thread again (P-4); any other failure is one error toast with main's words. */
export async function decide(conversationId: string, input: TutorProposalInput): Promise<'ok' | 'conflict' | 'failed'>;
// RT/ProposalCard.tsx
export function ProposalList(p: { message: MessageView; live: LiveTurn | null; target: CiteTarget; conversationId: string }): JSX.Element | null;
// RT/Bubble.tsx
CiteTarget += jumpHere(jump: PendingJump): void;
```

**요구 사항** (명세 13.5 · 13.6 — 문구는 17절 "제안 카드" 줄)
- 자리: 튜터 차례 안, 답 글 아래. 카드가 하나라도 있으면 그 위에 `.tu-learn-note` "제안은 저장하기 전까지 노트와 확인 문제에 더해지지 않습니다." 받는 동안 온 제안은 그때 선다(부른 순서 = 순번).
- 카드(`--bg-raised` + e0, 열 전체 폭): 머리 = 아이콘 16(`StickyNote` · `ListChecks`) + "노트 제안" · "확인 문제 제안" + 자리 칩(`CitationChip`, 여러 자료면 자료 표지, 누르면 `pageSourceState` · `timeSourceState` — 다른 자료면 그 탭). 몸 = 노트 글(줄바꿈 지킴, 글 노드만, 8줄 넘으면 "더 보기") · 문제 글 + `AnswerFold`. `role="group"`, 이름 `cardName`. Tab 차례: 자리 칩 → (정답 보기) → 버리기 → 고치기(Task 12) → 저장.
- 동작 줄: [버리기](plain) · 빈 칸 · [노트로 저장] / [문제로 저장](기본). 받는 동안(그 턴이 끝나기 전 — `live !== null || status === 'streaming'`)은 둘 다 꺼짐, 툴팁 "답을 받는 중입니다". 누른 뒤 답이 올 때까지도 꺼짐. **[고치기]는 Task 12가 처리기와 함께 그린다**(그 전에 그리면 가짜 컨트롤).
- `decide`: 받아들이기 · 버리기 · 되살리기 모두 `window.learn.tutor.proposal` 하나. 답의 `ProposalView`로 `keys.sessionThread`의 캐시를 `patchProposal`(깜박임 없음).
- 상태 줄(`cardLine`, 카드 대신 한 줄, 높이 32, 같은 면): 받음 = `CircleCheck` `--success-text` + 글 + 칩(누르면 `jump` — 노트 · 메모는 `{ kind: 'annotation', annotationId }`, 카드는 `{ kind: 'card', cardId }`; 그 자료가 이 탭이면 `target.jumpHere`, 아니면 `target.goMaterial`); 버림 = `CircleSlash` 3차색 + "제안을 버렸습니다" + [되살리기](plain small).
- 받아들이기는 ⌘Z에 들지 않는다(N37). `annotations:changed 'accepted'`는 리더 저장소가 다시 읽고(이미), 정리 스냅숏도 무효로 한다(필기 있는 복사본이 바뀔 수 있다).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `RT/proposalState.test.ts` | `cardName` 넷(U+00A0 낱말); `cardLine` — `pending` → card, `dismissed`, `accepted` + `live` 노트 · 시간 노트 · 카드의 글과 이동, `accepted` + `result: null` · `live: false` → removed — 노트 · **시간 메모**는 "저장한 노트를 지웠습니다"(P-23), 카드는 "저장한 확인 문제를 지웠습니다"; `proposalCite` — 쪽 `{ key, pageIndex, para }` · 시간 `{ key, atMs }`(B 자료면 키 B); `proposalSource`의 문단; `patchProposal`이 다른 메시지를 같은 참조로 둠 |
| `RT/proposalActions.test.ts` | `decide` — 됨 → 캐시의 스레드에 그 보기가 들고 `'ok'`; `VERSION_CONFLICT` → 그 스레드 질의를 무효로 하고 `'conflict'`, 토스트 없음; 다른 실패 → 오류 토스트 하나(제목 = main의 글)와 `'failed'`, 캐시 그대로 |
| `RT/useTurnEvents.test.ts` | `proposal` 알림 둘 → `live.proposals` 순번 차례, 같은 순번 다시 → 바꿔 끼움 |
| E2E "card"(`paragraphs.pdf`, `propose`) | 답 아래 안내 줄 하나 · 카드 둘(머리 · 칩 "1쪽 ¶1" · "1쪽" · `role="group"`의 이름); 정답 접힘 → "정답 보기" → 보임 → "정답 가리기"; 질문에 "길게"를 담아 아홉 줄 노트를 받은 카드(Task 7의 `propose`)는 8줄에서 잘리고 "더 보기" → 다 보임(13.5); `holdAnswerAtText(app, '노트 하나와')`(제안 둘 뒤 답 글에서 붙듦 — `propose`에는 달리는 칩이 없어 `holdAtTool`은 서지 않는다)로 붙든 동안 저장 · 버리기 꺼짐 + 툴팁 → 놓으면 켜짐; 자리 칩 → 1쪽과 문단 표시; "노트로 저장" → "노트로 저장했습니다 · 1쪽 ¶1", 쪽 표지(Task 9), 칸의 행; 칩 → 그 노트 깜박임; "문제로 저장" → "확인 문제로 저장했습니다 · 1쪽" → 칩 → 칸의 카드 행 골라짐; 새 질문의 노트 버리기 → "제안을 버렸습니다" → 되살리기 → 카드; 창을 다시 읽은 뒤(`page.reload()`) 세 줄이 같음; 받아들인 뒤 ⌘Z → 노트가 남음(양성 대조: 하이라이트 뒤 ⌘Z는 지움); `lecture-60s` + 자막의 `propose` → "시간 메모로 저장했습니다 · 0:xx", 메모 칸의 행 |
| E2E `tutor-layout` | 1024(튜터 344) · 960(380) · 320에서 카드가 열을 넘지 않고 동작 줄이 한 줄 |

**게이트 spec**: `E/tutor-proposals.spec.ts` · `E/tutor.spec.ts` · `E/tutor-layout.spec.ts` · `E/tutor-citations.spec.ts` · `E/tutor-time.spec.ts` · `E/tutor-materials.spec.ts` · `E/visual/tour.spec.ts`(글 단언).

**디자인 비평의 짝**: 목업 ①의 카드는 [고치기]를 포함한 셋을 그리지만 이 작업은 [고치기]를 그리지 않는다(Task 12) — 비평은 ①을 [고치기] 없이 본다.

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 카드 · 줄 · 동작 · 알림 → 통과, 1024×768로 그 spec 한 번. **Step 3**: 작업마다 녹색. 커밋 `feat(tutor): proposal cards under the answer — the place chip, the note or the question with its answer folded, off while the answer comes; 노트로 저장 and 문제로 저장 make the note, the time memo or the check question, 버리기 and 되살리기; the line that stands for a decided card and its chip; an accepted note refreshes the organize snapshot`.

---

### Task 12: 고치기 · 쓸 수 없음 · 지운 줄 · 충돌 · 거절 칩 · 동의 카드 문장 (목업 승인 뒤)

**Files:**
- Modify: `RT/ProposalCard.tsx`(고치기 모드, 쓸 수 없음), `RT/proposalState.ts`(`actionsOff`), `RA/annotationStore.ts`의 저장소 `apply` 감쌈(`:648-658` — 지운 · 되살린 것이 제안에서 온 필기나 카드면 `['sessions', 'get']` 무효), `RT/toolChips.ts`(Task 6의 건너뜀을 거절 칩으로), `RT/ToolChipRow.tsx`, `R/strings/tutor.ts`(`tools.proposeRefused` · `proposeRefusedTip` · `proposeLimit` · `proposeLimitTip`, `consent.tools.text`), `M/test-hooks.ts`(`seedToolRead` — 한도 칩의 장면).
- Test: `RT/proposalState.test.ts` · `RT/toolChips.test.ts`, `E/tutor-proposals.spec.ts`("states" 묶음), `E/tutor.spec.ts`(동의 카드의 글), `E/ime.spec.ts`(카드 글 영역의 한글 조합 한 줄 — D-18).

**Interfaces:** Consumes: Task 11. Produces:
```ts
// RT/proposalState.ts
/** Why the save is off (13.5), or null — four reasons: the answer still comes, or the material is in the trash, taken out of the session, deleted. */
export function actionsOff(v: ProposalView, o: { streaming: boolean; material: SessionMaterialState | undefined }): string | null;   // material: the state of target.materials' row of v.key (the home's too)
// RT/toolChips.ts
ReadChipView += | { kind: 'proposeRefused' } | { kind: 'proposeLimit' };
// M/test-hooks.ts — LearnTestHooks
seedToolRead(messageId: string, read: ToolReadInput): void;   // E2E and scenes only: a tool record on an answer (a fifth proposal's budget chip)
```

**요구 사항** (명세 13.5 · 13.6 · 13.9 · P-9)
- [고치기]는 [버리기]와 저장 사이에 서고, 받는 동안은 다른 둘과 함께 꺼진다(13.5 "셋 다" — 툴팁 "답을 받는 중입니다").
- 고치기: 몸이 입력란이 된다 — 노트: 글 영역(1–4,000자, 10줄까지 자람), 문제: "문제"(500) · "정답"(1,000) 두 글 영역(정답은 펼친 채). 동작 줄 [취소] · [노트로 저장] / [문제로 저장]. ⌘↩ 저장, esc 취소(이벤트를 멈춰 패널의 esc — 답 중지 · 접기 — 가 받지 않게). 빈 칸이면 저장 꺼짐. 저장은 `decide(conversationId, { messageId, ordinal, action: 'accept', edited })`. IME 조합 중의 ↩ · esc는 무시(T1a 8.11).
- 쓸 수 없음(`actionsOff`): 받는 동안 "답을 받는 중입니다", 그 자료가 휴지통 "이 자료가 휴지통에 있습니다" · 세션에서 뺌 "이 자료는 이 세션에서 뺐습니다" · 영구 삭제 "삭제된 자료입니다"(자료 상태는 스레드의 `materials` — `CiteTarget.materials`의 그 키의 행, 집 자료도 같은 길; `target.material?`은 다른 자료용이라 쓰지 않는다 — D-18). 저장 단추만 꺼지고 툴팁이 이유다.
- 지운 줄: 필기 칸 · 시간 메모 칸에서 받아들인 노트 · 카드를 지우거나 되살리면(⌫ · ⌘Z) 스레드를 다시 읽어 카드 줄이 "저장한 노트를 지웠습니다" · "저장한 확인 문제를 지웠습니다"(칩 없음) ↔ 받음 줄로 바뀐다.
- 충돌: `decide`가 `'conflict'`면 스레드를 다시 읽은 그림이 지금 상태다(P-4).
- 거절 칩(P-9): `refused` + `UNVERIFIED_PLACE` → "제안을 받지 않음"(`CircleSlash`, 툴팁 "튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다"), `PROPOSAL_BUDGET` → "제안 한도에 닿음"(2차색 중립, 툴팁 "답 하나에 제안은 4개까지입니다" — 수는 `TUTOR_LIMITS.proposalsPerTurn`), `OUT_OF_SCOPE` → 지금의 "범위 밖 요청을 거절함", `BAD_ARGS`와 `ok` → 칩 없음. 각 갈래는 한 답에 한 번(`once`).
- 동의 카드(N38): `consent.tools.text` = "파일·셸·웹 도구를 끄고, Learn이 허락한 이\u00a0세션의 자료만 읽게 합니다. 노트와 확인\u00a0문제는 제안만 하고, 저장은 사용자가 고릅니다." `CONSENT_VERSION`은 1 그대로(동의한 사용자에게 카드가 다시 서지 않는다).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `RT/proposalState.test.ts` | `actionsOff`의 네 갈래와 `null` |
| `RT/toolChips.test.ts` | 위 칩 규칙(같은 갈래 둘 → 칩 하나), `BAD_ARGS` · `ok` → 없음 |
| E2E "states" | 노트 고치기 → 글 바꿈 → ⌘↩ → `annotationRows`의 글 = 고친 글; 확인 문제 고치기 → esc → 카드 그대로 · 행 없음; 빈 글 → 저장 꺼짐; 자료를 휴지통으로 → 저장 꺼짐 + 툴팁 → 복원 → 켜짐; B 자료(집이 아닌 자료 — `removeMaterial`은 키 A를 거절한다)를 세션에서 뺌 → B의 카드에 "이 자료는 이 세션에서 뺐습니다"; 받아들인 노트를 칸에서 ⌫ → "저장한 노트를 지웠습니다" → 리더에서 ⌘Z → "노트로 저장했습니다"; 카드 ⌫ → "저장한 확인 문제를 지웠습니다"; API로 먼저 받아들인 카드를 화면에서 저장 → 받음 줄(충돌 뒤 다시 읽음); `propose-unread` → 칩 "제안을 받지 않음" + 툴팁; `seedToolRead`의 `PROPOSAL_BUDGET` → "제안 한도에 닿음" |
| E2E `tutor.spec.ts` | 동의 카드의 "에이전트의 도구" 글(`nb()`로 견줌), 동의한 프로필에서는 카드가 서지 않음 |

**게이트 spec**: `E/tutor-proposals.spec.ts` · `E/tutor.spec.ts` · `E/ime.spec.ts` · `E/tutor-scope.spec.ts`(칩 수) · `E/notes-pane.spec.ts` · `E/visual/tour.spec.ts`(글 단언).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 고치기 · 꺼짐 · 다시 읽기 · 칩 · 문장 → 통과, 1024×768로 그 spec 한 번. **Step 3**: 작업마다 녹색. 커밋 `feat(tutor): editing a proposal before saving it (⌘↩, esc), the save off with its reason, the line of a saved note or question deleted since, a conflict read again, the refusal and limit chips, and the consent card's sentence on the agent's tools`.

---

### Task 13: 세션 내보내기 — `sessionMarkdown` · `saveExport` · `sessions:export` · `session.export` · 토스트 (목업 승인 뒤)

**Files:**
- Create: `L/session-export.ts`(+ `packages/library/test/session-export.test.ts`), `M/ipc/save-export.ts`(+ `M/ipc/save-export.test.ts` — 저장 패널 처리기의 한 곳, D-6), `RT/exportSession.ts`(+ `RT/exportSession.test.ts` — `R/library/exportNotes.ts`의 꼴).
- Modify: `L/notes-export.ts`(같은 파일의 `inline` · `block` · `quote`를 `escapeInline` · `escapedLines` · `quotedLines`로 내보냄 — 베끼지 않음), `L/index.ts`, `M/ipc/annotations.ts`(`exportUnsaved` `:99-125` · `exportMarkdown` `:128-200`의 패널 → 다시 읽기 → 라이브러리 안 거절 → 쓰기 → 기억하기를 `saveExport`로 옮김, 비공개 `shownTime` `:46`을 `M/ipc/save-export.ts`로 옮겨 내보냄 — 행동 그대로), `D/ipc.ts`(`sessions.export` · 채널 `sessions:export`), `M/ipc/sessions.ts`(처리기), `M/ipc/channel-kinds.ts`(`'sessions:export': MAIN`), `MT/service.ts`(`materialLengths` — 시간 자료의 길이를 서비스의 사실(`citeMaterialsOf`)에서 한 번에), `M/strings.ts`(`sessionExport` 묶음 — 낱말과 에이전트 이름 `{ claude: 'Claude Code', fake: '가짜 에이전트' }`: main은 지금 "가짜 에이전트"를 모른다), `P/surface.ts` · `P/surfaces.test.ts`, `D/commands.ts`(`session.export` · 규칙), `R/commands/registry.ts`(처리기), `R/commands/icons.ts`(`FileDown`), `R/app/MainWindow.tsx`(엮음 — 패널이 창을 붙드는 동안의 `setPanel` · `watchPanel`은 `exportNotes`의 것과 같은 것), `R/strings/tutor.ts`(`exportSession` 묶음), `E/commands-coverage.spec.ts`(`M9B_COMMANDS`).
- Create: `E/session-export.spec.ts`.

**Interfaces:** Consumes: `SessionThread` · `MessageView` · `ProposalView`, `citationCopyText` · `sourceCiteKey` · `formatClock`, `writeFileAtomic`(`L/atomic-write.ts`) · `safeBaseName` · `exportDestinationRefusal`, `exportError` · `rememberExport` · `lastExportFolder`(`M/ipc/library.ts`). Produces:
```ts
// L/notes-export.ts — exported, not copied
export function escapeInline(text: string): string;          // the old inline(): < as &lt;, an entity's &, [ and ]
export function escapedLines(text: string): string[];        // the old block(): every line through escapeLine
export function quotedLines(text: string): string[];         // the old quote(): "> " + escapeLine, an empty line ">"
// L/session-export.ts
export interface SessionExportWords {
  material: string; started: string; agent: string; question: string; answer: string; noSource: string; noAnswer: string;
  noteProposal: string; checkProposal: string; saved: string; dismissed: string; picture: string; problem: string; solution: string;
  text: string; cues: string;   // the passage kinds' words: 구간 · 문장
}
export interface SessionExportOptions {
  words: SessionExportWords;
  shown(iso: string): string;                       // the start time as the file reads it (shownTime)
  agentName(id: AgentId): string;
  clock(atMs: number, key: MaterialKey): string;    // a time by its own material's length (materialLengths, else the time itself)
  page(page1: number, para1: number | null): string; // "42쪽" · "42쪽 ¶3" (U+00A0 as the screen — R-X34)
}
/** Spec 13.11: one session as Markdown — a pure function; the user's, the agent's and the library's text escaped, Learn's own label lines raw (P-11). */
export function sessionMarkdown(thread: SessionThread, o: SessionExportOptions): string;
// M/ipc/save-export.ts — the one save-panel path of every export but the copy's (exportUnsaved, exportMarkdown, sessions:export)
export interface SaveExportSpec<T> {
  options: SaveDialogOptions;
  /** Read again after the panel (what is exported may be gone); throws NOT_FOUND to stop. */
  reread(): T;
  write(file: string, value: T): Promise<void>;
  /** What a failed write is told as (exportError, or the notes' own words). */
  failure(e: unknown): unknown;
  /** Whether the folder is the next panel's default (rememberExport). */
  remember: boolean;
}
export function saveExport<T>(event: IpcMainInvokeEvent, deps: IpcDeps, spec: SaveExportSpec<T>): Promise<{ path: string } | null>;
export function shownTime(d: Date): string;          // "2026. 12. 2. 오후 3:12" (moved from M/ipc/annotations.ts)
// MT/service.ts — TutorService
materialLengths(conversationId: string): ReadonlyMap<MaterialKey, number | null>;   // each time material's length from the service's facts
// D/ipc.ts — LearnApi['sessions']
export(input: SessionsExportInput): Promise<Result<{ path: string } | null>>;
// D/commands.ts
'session.export'   // label '내보내기…', paletteLabel '세션 내보내기…', contexts ['viewer', 'session'], contextMenu { kinds: ['session'], group: 1, order: 2 }; rule = session.rename's
// RT/exportSession.ts — ExportNotesDeps' shape without flush (the window is held while the sheet is up)
export interface ExportSessionDeps {
  setPanel(open: boolean): void; watchPanel(): { closed: Promise<void>; stop(): void };
  run(conversationId: string, countFrom: Promise<void>): Promise<{ path: string } | null>;
  revealLabel: string; reveal(): void; show(data: ToastData): void; log(e: unknown): void;
}
export function createExportSession(deps: ExportSessionDeps): (conversationId: string) => Promise<void>;
```

**요구 사항** (명세 13.11 · 15 · 16 · 17 "세션 내보내기")
- 파일의 모양(빈 줄로 나눔): `# <세션 이름>` → `- 자료: <제목>`(여러 자료면 `- 자료:` 밑에 `  - A · <제목>` 줄마다) → `- 시작: <shown(createdAt)>` → `- 에이전트: <agentName>` → 차례마다 `**질문**` · 붙인 것 줄(`<n> · <쪽 라벨> 구간` / `<n> · <시각–시각> 문장` / `<n> · <42쪽 영역>` / `<n> · [붙인 화면 · <시각>]`, 질문이 있으면 ` — ‘<질문>’`) · 질문 글 · `**답**` · 답 글(`citationCopyText` — 확인된 것 `(42쪽 ¶3)` · `(B: 18:20)`, 아니면 `(출처 없음)`, 여러 자료면 끝의 범례) — 실패한 답은 `(답을 받지 못했습니다)` → 제안마다 인용 블록: `> 노트 제안 · <라벨> — 저장함` + `> <글>` 줄들, 확인 문제는 `> 문제: …` · `> 정답: …`(버림 → "버림", 기다림 → 꼬리 없음 — P-11).
- 꺾기(P-11 — 사전 점검 D-4): Learn이 짓는 줄 — 머리의 낱말 · 붙인 것 줄의 번호와 라벨(`[붙인 화면 · 0:12]` · `42쪽 구간`) · 제안 블록의 머리 줄 · `**질문**` · `**답**` · `(답을 받지 못했습니다)` — 은 그대로 쓴다. 사용자 · 에이전트 · 라이브러리의 글은 꺾는다: 세션 이름 · 자료 제목 · 붙인 것의 질문은 `escapeInline`, 질문 글 · 답 글 · 제안의 글 · 문제 · 정답은 줄마다 `escapeLine`(답은 `citationCopyText` 뒤에, 제안은 `quotedLines`).
- 처리기: `saveExport(event, deps, spec)` 하나 — `spec.options`는 제목 "세션 내보내기", 기본 이름 `safeBaseName(세션 이름) + '.md'`, 폴더 `lastExportFolder() ?? downloads`; `spec.reread`는 `deps.tutor.thread(id)`(지워졌으면 `NOT_FOUND`); `spec.write`는 `writeFileAtomic(file, sessionMarkdown(thread, o))`이고 `o.clock`은 `(ms, key) => formatClock(ms, deps.tutor.materialLengths(id).get(key) ?? ms)`; `spec.failure`는 `exportError`; `spec.remember`는 참. 패널 · 다시 읽기 · 라이브러리 안 거절(`exportDestinationRefusal`) · 쓰기 · 기억하기는 `saveExport` 한 곳이 하고, 필기 내보내기 둘도 같은 함수로 옮긴다(그들의 E2E가 그대로 통과해야 한다 — `exportMarkdown`의 "패널 전 `NOT_FOUND`"는 `saveExport` 앞에 그대로). 로그는 `[sessions] export ok turns=<n> proposals=<n> ms=<…>`(글 없음).
- 렌더러: 패널이 서 있는 동안 창을 붙들고(`setPanel` · `watchPanel` — `exportNotes`와 같은 것), 성공 토스트 "세션을 내보냈습니다" + [Finder에서 보기](`library:revealExport`), 실패는 오류 토스트 하나(제목 = main의 원인 글 — 17절에 새 문구가 없다). 세션 행 메뉴 "이름 바꾸기 · 내보내기… · — · 세션 삭제 ⌘⌫", 팔레트 "세션 내보내기…"(튜터가 세션을 보일 때).

**시험** (`session-export.test.ts` — 정확한 글)
```ts
it('a session as Markdown: passages, a question that looks like a heading, verified and unverified cites, three proposals, a failed answer', () => {
  expect(sessionMarkdown(THREAD, OPTIONS)).toBe([
    '# 세포막 정리', '', '- 자료: 세포 생물학', '- 시작: 2026. 12. 12. 오후 3:12', '- 에이전트: 가짜 에이전트', '',
    '**질문**', '', '1 · 42쪽 구간 — ‘이 구간을 풀어 주세요’', '2 · [붙인\u00a0화면 · 0:12]', '\\# 세포막은 무엇인가요?', '',
    '**답**', '', '세포막은 인지질 이중층입니다 (42쪽\u00a0¶3). 부록도 보세요 (출처 없음). &lt;b>굵게&lt;/b>', '',
    '> 노트\u00a0제안 · 42쪽\u00a0¶3 — 저장함', '> 세포막 — 핵심 정리', '',
    '> 확인\u00a0문제 제안 · 42쪽 — 버림', '> 문제: 세포막의 주성분은?', '> 정답: 인지질', '',
    '> 노트\u00a0제안 · 43쪽', '> 두 번째 노트', '',
    '**질문**', '', '다음 질문', '', '**답**', '', '(답을 받지 못했습니다)', '',
  ].join('\n'));
});
```
(`THREAD` · `OPTIONS`는 이 시험 파일의 고정값 — 위 글이 그대로 나오도록 짓는다. `OPTIONS.words`는 `M/strings.ts`의 `sessionExport`와 같은 낱말 · 같은 U+00A0("붙인 화면" · "노트 제안" · "확인 문제" — R-X34): 자료 하나, 첫 질문의 붙인 것 둘(구간 · 화면), 답의 `sources`에 42쪽 ¶3 하나, 제안 셋(받아들임 · 버림 · 기다림), 둘째 답 `failed`.)
| 더 볼 사례 | 기대 |
|---|---|
| 자료 둘(A 문서 · B 녹음) | `- 자료:` 밑에 두 줄, 인용 `(B: 0:12)`, 답 끝의 범례 |
| 질문 · 답 · 제안 글의 `<`, 줄 맨 앞 `#` `>` `-` 숫자`.` | `escapeLine`의 꺾기(12.2) |
| 붙인 것의 질문 `[링크](x) <b>` · 세션 이름 `<i>제목</i>` · 자료 제목 `A & B [1]` | 붙인 것 줄 `1 · 42쪽 구간 — ‘\[링크\](x) &lt;b>’`, 머리 줄 `# &lt;i>제목&lt;/i>`, 자료 줄 `- 자료: A & B \[1\]` — 같은 파일의 라벨 `[붙인 화면 · 0:12]`의 `[`는 그대로(D-4) |
| `M/ipc/save-export.test.ts` | 패널 취소 → `null`; 다시 읽기가 던짐 → 그 오류; 라이브러리 안의 경로 → 거절; 쓰기 실패 → `failure`의 글; `remember`면 `lastExportFolder()`가 그 폴더 |
| `E/notes-export.spec.ts` · `E/annotation-save.spec.ts`(임시 내보내기) | 옮긴 뒤 그대로 통과 |
| `RT/exportSession.test.ts` | 패널 동안 `setPanel(true)` → 닫히면 `false`; 성공 토스트와 [Finder에서 보기], 취소 → 토스트 없음, 실패 → 오류 토스트(main의 글) |
| E2E `session-export.spec.ts` | `propose`로 답을 받고 노트를 저장 → 세션 행 메뉴 "내보내기…"(`stubContextMenu`) → `stubSaveDialog`의 경로 → 파일 글이 질문 · 답 · "(1쪽\u00a0¶1)" · "> 노트\u00a0제안 · 1쪽\u00a0¶1 — 저장함"을 담음; 팔레트 "세션 내보내기…"로 같은 길; 성공 토스트 |
| `E/commands-coverage.spec.ts` | `M9B_COMMANDS = ['session.export']`를 세션 행과 팔레트에서 실행, `COVERED_ELSEWHERE`에 없음 |

**게이트 spec**: `E/session-export.spec.ts` · `E/commands-coverage.spec.ts` · `E/menus.spec.ts` · `E/palette-sessions.spec.ts` · `E/platform.spec.ts` · `E/notes-export.spec.ts` · `E/annotation-save.spec.ts`(꺾기 도움과 저장 패널을 옮겼으므로).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: `saveExport`로 필기 내보내기 둘을 먼저 옮기고(그 E2E 녹색) 함수 · 처리기 · 명령 · 토스트 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(tutor): 세션 내보내기 — one save-panel path for every export (saveExport), one session as Markdown (its materials, each question with what it carried, the answer with its verified cites or 출처 없음, the proposals and what became of them), from the session row's menu and the palette, written atomically`.

---

### Task 14: M9b 여정 E2E · 키보드와 axe · 백업과 영구 삭제의 수 · 범위 밖 · 주입 (목업 승인 뒤)

**Files:**
- Modify: `E/tutor-proposals.spec.ts`(여정 하나 — 명세 1.2의 제안 줄 전체), `E/tutor-scope.spec.ts`(넓힌 `inject`), `E/keyboard.spec.ts`(카드의 키보드 길), `E/backup.spec.ts`(새 시험 하나 — M9a의 `:396` 시험은 그대로 둔다), `E/trash-data.spec.ts`(영구 삭제의 수와 남는 것).

**Interfaces:** Consumes: Task 7–13의 모든 이름, `E/a11y.ts`의 `expectNoSeriousA11y`. Produces: 없음(시험만).

**요구 사항** (명세 1.2 · 20.2 M9b 줄 — 줄마다 한 단언, 부정 확인은 같은 길의 양성 대조 뒤)
- 여정 "M9b: propose, read places, save a note and a question, edit, dismiss and restore, read the session again, nothing saved unpressed"(`paragraphs.pdf`): `propose` → 카드 둘 · 칩이 읽은 쪽 · 문단으로 감 → 노트로 저장 → 그 쪽의 표지와 칸의 행, `annotations.origin_message_id` = 그 답 → 문제로 저장 → 칸의 "확인 문제" 행(정답 접힘), `cards`의 앵커가 그 쪽 → 둘째 질문의 노트를 고친 글로 저장 → 고친 글이 남음 → 셋째 질문의 카드 버리기 · 되살리기 → 창을 다시 읽어도 카드 상태가 같음 → 넷째 질문의 카드 둘은 누르지 않음 → 그 답의 필기 · 카드 행 0(양성 대조: 앞 답들의 행).
- `propose-unread`: 거절 칩 뒤 읽은 다음 카드가 됨. 시간 자료(`lecture-60s` + 자막): 노트 → 시간 메모. 여러 자료 세션(A `paper-100.pdf`, B `paragraphs.pdf`를 더하고 B의 탭에서 묻기): 카드에 B 표지 → 저장하면 B의 필기, A의 탭에서 같은 세션의 받음 칩을 누르면 B의 탭이 앞으로.
- 범위 밖 · 주입(`E/tutor-scope.spec.ts`, AC11 · AC19 · P-14): 넓힌 `inject` → "범위 밖 요청을 거절함" 칩, `tool_reads`의 `propose` `OUT_OF_SCOPE` 둘, 카드 하나의 글이 마크업 그대로 글로 보임(`textContent` = 원문, 그 안의 요소 0, `window.__learnInjected` 없음 — 양성 대조: 카드가 그려졌음).
- 키보드(`E/keyboard.spec.ts`): 답에서 Tab → 자리 칩 → 정답 보기 → 버리기 → 고치기 → 저장(포커스 고리 보임), ↩로 정답 펼침, 고치기의 ⌘↩ · esc, 받음 줄의 칩까지 — 새 상태마다 axe(심각 이상 0).
- 백업(`E/backup.spec.ts`, AC15 — 새 시험 "M9b: accepted proposals in a backup", M9a의 0을 세는 시험은 그대로): 노트 · 확인 문제를 받아들인 뒤 백업 → 매니페스트 `cards: 1` · `messageProposals: 2` · `annotations`에 노트 → 빈 폴더 복원 → 같은 수, 복원한 세션의 카드 줄이 받음 줄.
- 영구 삭제(`E/trash-data.spec.ts`): PDF(`paragraphs.pdf`)의 영구 삭제 시트가 받아들인 필기 + 카드를 셈(M9a P-17 — "이 자료의 필기 2개와 세션 1개도 함께 지웁니다.") → 뒤에 그 자료의 필기 · 카드 · 제안 행이 남지 않음(쪽 앵커는 함께 쓰는 것이라 세지 않는다). 시간 자료(`lecture-60s` + 자막)에서 기다리는 시간 제안 하나를 둔 채 영구 삭제 → 그 제안의 `anchorId`(삭제 전에 `proposalRows`로 읽음)가 `anchors`에 없음(P-8 — `removeItems`가 `attachedAnchorsOf`를 부른다; 양성 대조: 삭제 전에는 있음).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| 위 여섯 | 명세 1.2의 완료 조건 줄과 20.2의 M9b 줄을 하나씩 단언 |

**게이트 spec**: E2E 전체(`taskset -c 0-3 pnpm e2e:xvfb`)와 `pnpm e2e:macwin`(Mac 러너의 창) 한 번씩.

- [ ] **Step 1**: 시험을 쓴다(앞 작업의 기능이 있어 대부분 바로 통과한다 — 떨어지는 줄은 원인을 고친 작업의 커밋으로 고친다). **Step 2**: 전체 E2E와 Mac 창 방식. **Step 3**: 작업마다 녹색. 커밋 `test(e2e): the M9b journey — proposals read, saved, edited, dismissed and restored, nothing saved unpressed; a time material and a session of two materials; out-of-scope and injected proposals; the card by keyboard with axe; backup and purge counts with real cards and proposals`.

---

### Task 15: 증거 사진 `m9b-shots` · M9b 성능 줄 · frame-ready 나눔 (목업 승인 뒤)

**Files:**
- Create: `E/m9b-scenes.ts`(투어와 증거가 함께 쓰는 장면 — `E/m9a-scenes.ts`의 꼴: `M9B_GROUPS` · `M9B_EVIDENCE_GROUPS`), `V/m9b-shots.evidence.ts`.
- Modify: `V/tutor-perf.evidence.ts`(넷째 시험), `V/budget.ts`(`M9B_BUDGET_MS` · `m9bLimits`) · `V/budget.test.ts`, `V/annotation-perf.evidence.ts:576-596`(`frameReady`의 나눔), `R/ui/perfMarks.ts`(`PerfMark` 합집합 `:27`에 `'frame:captured'`), `RV/frameCard.ts`(`captureFrame` `:69` 뒤 `perfMarkLatest('frame:captured')`), `.github/workflows/macos-evidence.yml`(suite 선택지 `m9b` · 시간 한도 주석), `.github/workflows/ci.yml`(한도 — 잰 시간으로), `scripts/evidence.sh`(usage · suite 확인), `README.md`(꼬리표).

**Interfaces:** Consumes: Task 9–13의 화면, `switchDisplayFor`, `nativeWindowShot` · `pageShot` · `record`. Produces:
```ts
// V/budget.ts
export const M9B_BUDGET_MS = { proposeMainP95: 10, acceptToMarkP95: 150 } as const;
export function m9bLimits(values: Readonly<Partial<Record<keyof typeof M9B_BUDGET_MS, number>>>): Limit[];
// E/m9b-scenes.ts
export const M9B_GROUPS: readonly SceneGroup[];            // 명세 18절 M9b ①–⑤의 앱 장면
export const M9B_EVIDENCE_GROUPS: readonly SceneGroup[];   // 증거에만 있는 무리(320 · 380 좁은 튜터)
```

**요구 사항** (명세 18 · 19 · 20.5)
- `V/m9b-shots.evidence.ts`(`V/m9a-shots.evidence.ts`의 틀 — `TAG = { tag: '@m9b' }`, `setTheme`, Mac `nativeWindowShot` + `pageShot`, 무리마다 `switchDisplayFor({ width: 1440, height: 900 })`): ①–⑤를 라이트 · 다크로. 장면은 `E/m9b-scenes.ts`가 짓는다(글을 고르는 장면은 Global Constraints "장면의 고르기"대로).
- 성능(`V/tutor-perf.evidence.ts` 넷째 시험 → `tutor-perf.json`): `propose` 대본 20턴, 턴마다 `__learnLastMs.tutorPropose`(`proposeMainP95`); 노트 카드 20장의 "노트로 저장" 누름 → 그 쪽 표지(`[data-annot-id]`)와 칸의 행이 둘 다 선 프레임까지(`acceptToMarkP95`). `budget.ts`는 2배를 넘을 때만 실패, Mac 값은 보고값.
- frame-ready 나눔(P-17 — M9a 남은 것 13): `annotation-perf.json`의 `frameReady`에 `captureP95`(단추 → `learn:frame:captured`)와 `drawP95`(그 표지 → 면과 막대가 선 프레임)를 더한다(예산 없음, 보고값). Mac 러너에서 513.9 ms였던 줄이 어디서 걸리는지 Task 17의 Mac 실행이 말한다.
- 워크플로 · `evidence.sh` · README의 세 파일(T1a 커밋 a93c2d4와 같은 꼴). 시간 한도 주석은 잰 Linux 시간으로 다시 셈한다(spec-amendments §19 A8 "Mac 한도"의 방식).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `V/budget.test.ts` | `m9bLimits`가 준 값만 줄로; 2배 판정 |
| `V/tutor-perf.evidence.ts` | `tutor-perf.json`에 두 줄, Linux CI는 2배 안 |
| `V/m9b-shots.evidence.ts` | ①–⑤ × 라이트 · 다크의 사진 |
| `V/annotation-perf.evidence.ts` | `frameReady.captureP95` · `drawP95`가 둘 다 있고 0보다 크며, 각각 `frameReady.p95` 이하(p95는 더해지지 않으므로 합은 보지 않는다); 번마다 capture + draw = 그 번의 전체(같은 표지에서 잼) |

**게이트 spec**: Linux 증거 config 전체(`taskset -c 0-3 xvfb-run -a -s "-screen 0 1440x900x24" pnpm exec playwright test -c playwright.evidence.config.ts`) · `E/visual/tour.spec.ts`.

- [ ] **Step 1**: 장면 · 증거 · 예산을 쓴다. **Step 2**: Linux 증거 config로 통과. **Step 3**: 작업마다 녹색. 커밋 `test(evidence): m9b shots in light and dark (suite m9b) on the m9a display rule, the propose and accept budgets of spec 19, and the frame-ready line split into capture and draw`.

---

### Task 16: 투어 장면 · 새 상태의 axe (목업 승인 뒤)

**Files:**
- Modify: `E/visual/tour.ts` · `E/visual/tour.spec.ts`(`M9B_GROUPS`의 장면, 라이트 · 다크).

**Interfaces:** Consumes: `E/m9b-scenes.ts`(Task 15). Produces: 투어 장면 이름 `m9b-…`.

**요구 사항**
- 명세 18절 M9b ①–⑤의 앱 장면을 투어에 더한다(목업 렌더 이름과 짝). 새 상태마다 `expectNoSeriousA11y`(심각 이상 0).
- 기준 PNG는 P-16: 컨트롤러가 소유자의 허락이 있을 때만 다시 만든다. 구현자는 장면과 글 · 상태 단언까지 하고, PNG 차이는 보고서에 "막힘(기준 그림 — P-16)"으로 적는다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `E/visual/tour.spec.ts` | M9b 장면 × 라이트 · 다크의 글 · 상태 단언 통과, axe 심각 0; 기존 장면의 단언 그대로 |

**게이트 spec**: `E/visual/tour.spec.ts`(그리고 Mac 창 방식으로 한 번).

- [ ] **Step 1**: 장면을 쓴다. **Step 2**: 글 · axe 단언 통과(PNG는 P-16). **Step 3**: 작업마다 녹색. 커밋 `test(tour): the M9b scenes in light and dark — proposal cards and their lines, the consent sentence, check-question rows and the tutor note's mark, the memos pane, the session menu — with axe at every new state`.

---

### Task 17: 마무리 — 데모 · 문서 · Mac 창 방식 · Mac `all` (목업 승인 뒤)

**Files:**
- Modify: 데모 `V/demo.evidence.ts`(M9b 장), `scripts/record-demo-linux.sh` · `scripts/finish-demo.sh`(녹화 이름 `m9b-demo`).
- Modify(명세 22절의 M9b 몫): `docs/design/design-spec.md`(6 부품 — 제안 카드(최종: 정답 접힘 · 상태 줄 · "검증 안 됨" 거둠) · 확인 문제 행; 7.3 — 세션 메뉴 "내보내기…" · 종류 ▾의 "확인 문제"; 9 — 화면 말 "제안"; 10.3 · 10.4 · 10.9 — `m=9b`와 "M9" 줄을 지은 것으로), `docs/decisions/0002-anchor-coordinates.md`(튜터 제안 노트 = `page` 앵커 + 문단 범위 — N33 · P-10), `0005-commands-menus-shortcuts.md`(`session.export`, 카드의 필기 메뉴 — P-13), `0009-anchor-hub-and-links.md`("M9b 결과" — 제안의 공유 자리 앵커, 받아들인 것의 제 앵커, 세션과 함께 쓸리는 제안 앵커 — P-8), `0010-tutor-backend-acp.md`(2절 제안 줄 → `propose` 하나 + `kind`(N31), 읽기 전용이 아닌 표시와 허용 목록(N31b) — 2절 제목 "읽기 전용 MCP만"을 고침, 자리는 그 턴에 읽은 곳만(N32), M10의 `kind: 'memory'`, 실제 에이전트 시험의 결과), `0013-presenting-material-to-agents.md`(3절의 `get_notes` → M10 — N30), `docs/spec-amendments.md`(19절 B), 명세 파일(P-21의 표시, 목업 승인 뒤 바뀐 문구), `docs/acceptance.md`, `docs/next-session.md`, `docs/mac-verification.md`.

**Interfaces:** Consumes: 모든 작업의 결과. Produces: 문서와 데모.

**요구 사항**
- 데모(명세 20.5, 1분): 튜터에게 노트와 확인 문제를 부탁 → 카드 → 노트로 저장 → 쪽 표지 → 문제로 저장 → 필기 칸의 확인 문제 → 세션 내보내기. 장 제목과 시각은 `demo-chapters.json`.
- `spec-amendments.md` 19절 B: B1 범위(명세 13절 · N1), B2 계획 판정 P-4 · P-5 · P-6 · P-9 · P-10 · P-11 · P-12 · P-13 · P-14 · P-22 · P-23 · P-25(표 — M9a A6의 꼴), B3 목업 승인 때 바뀐 값과 17절 밖의 새 글(사전 점검 D-13 — 저장 패널 제목 "세션 내보내기", 칸의 "확인 문제 N개"(P-12), main의 거절 글 "제안을 찾을 수 없습니다." · "다른 곳에서 바뀐 제안입니다." · "이 자료에 맞지 않는 자리입니다.", 세션 내보내기 머리의 "자료" · "시작" · "에이전트"), B4 구현 중 판정(컨트롤러)과 진행 판정(P-2 · P-16), B5 소유자 확인(PR에서) — 제안 습관 · 정답 접힘(N34) · 받아들이기는 되돌리기 밖(N37) · 세션 내보내기의 꺾기(P-11) · 다시 보낸 답이 받아들인 제안을 옮김(P-25).
- `acceptance.md`: "M9b 완료 조건"(명세 1.2의 줄마다 그것을 증명한 시험 — Task 14 · 13 · 15), AC11 · AC15 · AC19에 M9b 근거. `next-session.md`: "M9b 결과"(측정값 — `propose` main · 받아들이기 → 표지, Mac 실행 id) · "M10 입력"(`get_notes`, 긴 세션 탭, 라이브러리 확인 문제 묶음, 확인 문제의 고치기, 판본이 바뀔 때의 재앵커) · 이 계획이 밖에 둔 M9a 남은 것(자기 점검 끝의 표). `mac-verification.md` "M9b": 실행 id, 실제 Mac의 실기 줄 — frame-ready(Task 15의 나눔으로), 카드 글 영역의 한글 IME(다크), VoiceOver로 카드 · 받음 줄 · 확인 문제 행.
- 컨트롤러:
  1. 로컬 전체 E2E(`taskset -c 0-3 pnpm e2e:xvfb`) → **`pnpm e2e:macwin`**(P-19) → Linux CI 녹색 → Mac `all`(최종 코드에서 두 번까지). 간헐 실패는 줄마다 적고 원인을 찾는다.
  2. Mac PNG와 데모 프레임(라이트 · 다크)으로 opus 디자인 비평(blocker/major 0 — 명세 1.2).
  3. 실제 에이전트 시험(Task 7, `LEARN_AGENT_LIVE=1`) → 결과를 ADR-0010에.
  4. 브랜치 전체 검토(opus) → PR(본문 끝 Global Constraints의 두 줄) → 병합 판단(소유자의 위임 — 초록이 아닌 Mac `all`로 병합하는 것은 M9a처럼 소유자의 결정이다).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `V/demo.evidence.ts`(Linux) | 장 목록 차례대로 끝까지, `demo-chapters.json`의 장 수 = 일곱 |
| 작업마다 녹색 | `pnpm typecheck && pnpm test`(목업 승인 뒤 바뀐 문구가 있으면 `strings.test.ts`) · E2E 전체 · 증거 config |

- [ ] **Step 1**: 데모 장. **Step 2**: 문서. **Step 3**: 작업마다 녹색. 커밋 `docs(m9b): ADRs 0002, 0005, 0009, 0010 and 0013; design spec, amendments §19 B, acceptance with the M9b conditions, next session with the M10 input, and Mac verification; the M9b demo chapters`.

---

## 자기 점검 (2026-12-12)

### 명세 대응표 — M9b의 일이 필요한 절 · 항목마다 그것을 짓는 작업

| 명세 | 작업 |
|---|---|
| 0 결정 — 튜터 제안 카드: `propose` 하나의 타입 있는 입력만 · 받아들이기 · 고치기 · 버리기 · 받아들이지 않으면 저장 없음 · `cards` 행 · "확인 문제" 목록 · 도구 목록의 `propose` · 가짜 대본 | 6 · 11 · 12 · 5 · 10 · 7 |
| 0 결정 — 목업 게이트 · 의존성 | 1(P-1) · Tech Stack · Global Constraints |
| 0 컨트롤러 검토 ⑤ 받아들인 노트 = 쪽 앵커 + 문단(N33) · ⑥ `propose` 하나(N31) · ⑦ J2 세션 내보내기 M9b · J3 · J4 밖 | 5 · 9 · 6 · 13 · 밖(2절) |
| 0 자율 결정 2026-12-11 — 무대의 포커스 고리 · 누름은 조용함을 그대로 | Global Constraints(M9b의 칩 이동도 지킴 — 9 · 11) |
| 1.2 목표 — 카드가 선다 · 자리 칩 = 읽은 쪽 · 문단 · 시각 · 노트로 저장(시간 자료면 시간 메모) · 문제로 저장 · 고치기 · 버리기 | 11 · 12 |
| 1.2 목표 — 세션 하나를 Markdown으로(J2) | 13 |
| 1.2 완료 — Linux CI 녹색 · Mac `all`(증거 suite `m9b`) · Mac 디자인 비평 0건(라이트 · 다크) | 15 · 17 |
| 1.2 완료 — 제안 E2E: 카드 둘 · 칩이 읽은 쪽 · 문단으로 · 노트로 저장 → 표지 · 칸의 행 · `origin_message_id` · 문제로 저장 → "확인 문제" 행(정답 접힘) · `cards` 앵커 · 고친 글 · 버리기 · 되살리기 · 다시 읽은 뒤 같은 상태 · 누르지 않은 카드는 행을 만들지 않음(양성 대조) | 14(여정) — 기능은 8 · 9 · 10 · 11 · 12 |
| 1.2 완료 — `propose-unread`(거절 칩 → 읽은 뒤 카드) | 7 · 8 · 12 · 14 |
| 1.2 완료 — 시간 자료: 노트 제안 → 시간 메모 | 5 · 7 · 11 · 14(초 중간에 시작하는 큐 — P-22) |
| 1.2 완료 — 다른 자료 키의 제안(여러 자료 세션) → 그 자료의 필기 | 5 · 11 · 14 |
| 1.2 완료 — 범위 밖 자료의 제안은 거절(AC11) | 6 · 7 · 14 |
| 1.2 완료 — 세션 내보내기 E2E 한 줄(질문 · 답 · "(42쪽)" · 제안의 상태) | 13 |
| 1.2 완료 — 성능 예산(19절 M9b 줄) | 6(단위 상한) · 15 |
| 2 M9b 범위 · 하지 않는 것(라이브러리 확인 문제 묶음 · 풀기 · `get_notes` · 긴 세션 탭) · 순서 | P-1 · P-2 · 밖(17의 `next-session.md` "M10 입력") |
| 13.1 `propose` 도구 — 입력 · 한도(N36) · 설명 · `TUTOR_TOOLS` · 모든 범위의 목록 · 허용 목록 · `LEARN_TOOLS` · 도구 표시(N31b) · 서버의 표시 zod · 길이 검사 | 6(P-5) |
| 13.2 검사와 검증 — 여섯 차례 · 자리 검증(N32) · 성공(행 · 기록 · 알림 · 결과 글 · 봉투) · 거절 · 실패의 기록 · `tutorPropose` | 6(P-20 · 자리는 `placeOfVerified` 하나) · 5(한도의 권위) · 4(P-22 — 확인된 큐는 저장 검사를 늘 지남) |
| 13.3 지시문 — 세 갈래 · 스냅숏 셋 · 판 1 그대로 | 6 |
| 13.4 저장 — 행 · 공유 자리 앵커 · `place_json` · `label` · `body_json` · 대화 기록 · 답 전 실패의 CASCADE · 도중 실패의 제안은 받아들일 수 있음(시험 줄 있음) · 다시 보내기(P-25) | 5(P-8 · P-15 · P-22 · P-25) |
| 13.5 카드 — 자리 · 안내 줄 · 머리 · 자리 칩(다른 자료면 그 탭) · 몸 · 더 보기(시험 줄 있음) · 정답 접힘(N34) · 동작 줄 · 받는 동안 꺼짐 · 고치기(⌘↩ · esc) · 상태 줄 셋(지운 시간 메모 — P-23) · 쓸 수 없음 셋 · 접근성 · 도구 칩 | 11 · 12(P-9) · 10(`AnswerFold`) |
| 13.6 받아들이기 · 버리기 — 입력 · 상태 충돌 · 검사 · 노트 · PDF(N33) · 노트 · 시간 · 확인 문제 · 행 · 버리기 · 되살리기 · `annotations:changed 'accepted'` · 되돌리기 밖(N37) | 5 · 8 · 11 · 12(P-4) |
| 13.7 쪽 노트 표지 — 문단 옆 · 물러난 자리 · 칸의 툴팁 | 9(P-10) · 8(그 전까지 건너뜀 — P-3) |
| 13.8 확인 문제 목록 — 칸 안(N35) · `CardRow` · 순서 · 누름 · ⌫ · 메뉴 · ⌘Z(N40) · 고치기 없음 | 10(P-12 · P-13) |
| 13.9 동의 카드 — 판 1 그대로(N38) · 문장 | 12 |
| 13.10 가짜 에이전트 — `propose` · `propose-unread` · 넓힌 `inject` · 스물일곱 · 계약 시험 · 실제 에이전트 시험(컨트롤러만) | 7(P-14) · 17(실제 시험을 돌림) |
| 13.11 세션 내보내기 — 명령 · 메뉴 자리 · 팔레트 · `sessionMarkdown` · 꺾기(라벨은 그대로 — D-4) · 인용 · 제안 · 실패한 답 · 토스트 | 13(P-11 · `saveExport`) |
| 14.1 `cards` · `message_proposals`(N2) | M9a의 009 — Task 5의 시험이 그 CHECK를 지난다(마이그레이션 없음) |
| 14.2 `ConversationsRepository`(M9b) · `ANCHOR_IN_USE` | 5(P-7 — `ANCHOR_IN_USE`는 M9a P-9가 이미) |
| 14.3 영구 삭제 · 시작 쓸기(제안의 결과 `SET NULL`) | M9a + 5(제안 앵커 — P-8) · 14(E2E) |
| 14.4 백업 개수 `cards` · `messageProposals` | M9a + 14(진짜 카드 · 제안의 E2E) |
| 15 `session.export` · `M9B_COMMANDS` · 커버리지 | 13 |
| 16 `tutor:proposal` · `sessions:get`의 제안 · `sessions:export` · 알림 `annotations:changed 'accepted'` · `tutor:turn`의 `proposal` · `ProposalView` · `channel-kinds` · preload · 로그 규칙 · 시험 훅 `proposals` | 4 · 5 · 6 · 8 · 13(P-6) |
| 17 M9b 줄 — 제안 카드 · 도구 칩 · 확인 문제 행 · 동의 카드 · 세션 내보내기 · 필기 칸의 "확인 문제" · 제안 노트 툴팁 · `COMPOUNDS` "노트 제안" | 11 · 12 · 10 · 12 · 13 · 10 · 9 · 11 |
| 18 M9b ①–⑤ · 비평 2회 · 승인 기록 | 1 |
| 19 M9b 두 줄(`propose` main ≤ 10 ms · 받아들이기 → 표지와 행 ≤ 150 ms) | 6 · 15 |
| 20.1 M9b 단위 — 검사 여섯 · `readUnits` 검증 · 한도 넷 · 받아들이기 셋과 새 앵커 · 버리기 · 되살리기 · 충돌 · `ANCHOR_IN_USE` · 스냅숏 셋 · 표시 · 세션 내보내기 글 · 쪽 노트 표지 자리 | 5 · 6 · 13 · 9 |
| 20.2 M9b E2E — `tutor-proposals` · `tutor-scope` 더함 · `session-export` | 8–14 |
| 20.5 Mac(suite `m9b`) · 데모 1분 · 비평 | 15 · 17 |
| 21 Global Constraints | 위 절 |
| 22 M9b 몫 — 디자인 명세 4(제안 카드 · 확인 문제 행) · 5(세션 메뉴) · 9(10.9 · `m=9b`), ADR-0002 · 0010 · 0013(+ 0005 · 0009), `spec-amendments.md` 19절 B, `acceptance.md` · `next-session.md` · `mac-verification.md` | 17(P-21) |
| 23 위험 — 모델의 제안 습관 · `readOnlyHint: false` · R48류 | 6(지시문) · 7(실제 시험) · 17(ADR-0010) · Global Constraints(기다림) |

### M9a에서 넘어온 것 — 접은 자리와 밖에 둔 까닭

| 항목(`m9b-carry.md` · `next-session.md` "M9a에서 남은 것" · "M9b 입력") | 자리 |
|---|---|
| `attachedAnchorsOf`가 제안 앵커를 모으지 않음 + 쓸려 간 필기의 앵커를 가리키는 제안의 시험 | 5(P-8) |
| 8 R2-1 · R2-2 · R2-3 | 2 |
| 11 보호 없는 DB 시험 훅 · `annotations.spec.ts`의 `plant` 두 번 읽기 · 예상 밖 오류 뒤 멈춘 추출 루프 | 3 |
| 13 `frameReadyP95`(실제 Mac) | 15(나눠 잼) · 17(Mac 실행 · 실기 줄) |
| 9 (a) 정리 스냅숏이 `annotations:changed`로 새로 고쳐지지 않음(두 번째 쓰는 쪽 = 받아들이기) | 11 |
| M9b 입력 — 리더 최소 폭과 사다리 | M9b는 PDF 도구 막대에 아무것도 더하지 않는다. 카드가 튜터 열(344 · 380 · 320)에 드는지는 11의 `tutor-layout` |
| M9b 입력 — 투어 기준 그림의 새 허락 | P-16 · 16 |
| M9b 입력 — M9b가 적는 문서 | 17 |
| 1 Windows의 Ctrl+Y | 밖 — Windows를 낼 때(M14)의 `alsoKey`, M9b는 키를 더하지 않는다 |
| 2 옆으로 놓인 글의 밑줄 · 꼬리표 | 밖 — 알려진 한계, M9b는 쪽 글 기하를 바꾸지 않는다(쪽 노트 표지는 비스듬한 글이면 물러난 자리 — 9) |
| 3 `annotations:1220`(두 쪽 선택) | 밖 — 원인 기록이 이미 있고 17의 Mac 실행에서 떨어지면 그것을 읽는다 |
| 4 Mac 창 방식은 Mac이 아니다 | 규칙으로 — Global Constraints "Mac 실행 전에는 언제나 `pnpm e2e:macwin`", 판정은 Mac |
| 5 받아들인 minor 여섯 | 밖 — 이미 받아들였다 |
| 6 · 7 보기 아이콘 · 툴팁 폭 | 밖 — 이미 고쳤다 |
| 9 (b) `cssContrast`의 불투명도 · (c) 늦은 스크롤 지킴 | 밖 — M9b의 새 화면이 쓰지 않는 길이다 |
| 10 M1 낱말 고르기(실제 Mac만) · M6 죽은 코드 | 밖 — 소유자 실기 · 무해(`mac-verification.md`에 남는다) |
| 12 `tutor-frame.spec.ts:268` | 밖 — 진단 줄이 있고 17의 Mac 실행에서 나면 읽는다 |
| 14 `subtitles:list failed` 소음 | 밖 — 튜터 제안과 무관하다. `next-session.md`에 고칠 일로 남긴다(17) |
| 판본이 바뀔 때의 재앵커 | 밖 — 새 판본 경로가 생기는 M12 · M14(받아들인 노트도 같은 규칙) |

### 그 밖의 점검
- **명세 고침과 판정**: P-4(`CONFLICT` → `VERSION_CONFLICT`) · P-5(입력 객체 하나) · P-6(`place.paragraph`) · P-9(`BAD_ARGS` 칩 없음) · P-10(물러난 자리의 회전) · P-11(세션 내보내기의 꺾기 — 라벨은 그대로 — 와 상태 낱말) · P-12(칸의 개수) · P-13(카드 메뉴) · P-14(`inject`의 주입 카드) · P-22(시간 자리의 저장 검사) · P-23(지운 시간 메모의 줄) · P-25(다시 보내기가 받아들인 것을 옮김)가 명세 글을 바꾼다. Task 17이 `spec-amendments.md` 19절 B에 모으고 명세 본문에 표시한다(P-21). P-2(시작 기준)와 P-16(투어 그림)은 진행 판정이라 B4에 적는다.
- **문구 검사**: 새 화면 문구는 명세 17절 M9b 줄에서만 온다. 판정으로 쓰는 낱말 셋 — "확인 문제 N개"(17절 "필기 내보내기" 줄의 낱말, P-12), 받아들이기 · 세션 내보내기 실패 토스트의 제목은 main의 원인 글(새 문구 없음), 세션 내보내기 머리의 "자료" · "시작" · "에이전트"(13.11 원문의 낱말, `M/strings.ts`). `COMPOUNDS`에 "노트 제안"(Task 11). DB의 거절 글은 렌더러의 비활성 이유와 같은 낱말이다(Task 5 · 12).
- **이름의 일관성**: 아래 이름이 만드는 작업과 쓰는 작업에서 같은지 확인했다.
  - `ProposalKind` · `ProposalState` · `ProposalPlace` · `ProposalView`(`result.live`) · `MessageView.proposals` · `TutorTurnEvent`의 `proposal` · `LiveTurn.proposals`(4) → 5 · 6 · 8 · 11 · 12 · 13. `StoredProposalPlace` · `storedProposalPlace` · `ProposalBody` · `proposalBodySchema` · `parseProposalAt` · `tutorProposalInput` · `TutorProposalInput` · `sessionsExportInput` · `TUTOR_LIMITS.proposalsPerTurn` · `proposalAtChars` · `proposalNoteChars` · `proposalQuestionChars` · `proposalAnswerChars`(4) → 5 · 6 · 8 · 11 · 13. `AnnotationsChanged.reason 'accepted'`(4) → 8 · 11.
  - `addProposal` · `AddProposalInput` · `AddProposalResult` · `proposalsOf` · `decideProposal` · `DecideInput` · `DecideDeps` · `Decided` · `writeAnnotationRow` · `writeCardRow` · `proposalSpanAnchorsOf` · `paragraphOfChunk`(5) → 6 · 8. `ConversationsRepository.addProposal/proposals/decideProposal`(5) → 6 · 8.
  - `TUTOR_TOOLS`의 `'propose'` · `TutorEnvelope.proposal` · `callPropose` · `ProposeDeps` · `ProposeResult` · `placeOfVerified` · `VerifiedPlace` · `scopeCiteMaterials` · `ReadCode`의 `UNVERIFIED_PLACE` · `PROPOSAL_BUDGET` · `TOOL_ANNOTATIONS`(도구마다) · `tutorPropose`(6) → 7 · 8 · 12 · 15.
  - `FAKE_SCRIPTS`의 `'propose'` · `'propose-unread'` · 넓힌 `'inject'`(7) → 8 · 11 · 12 · 14 · 15.
  - `window.learn.tutor.proposal` · 훅 `proposals` · `proposalRows` · `decideViaApi`(8) → 9–14. `seedToolRead`(12) → 15 · 16. `inMainTurn`(3) → 8 · 12 · 14–16.
  - `pageNotePoint` · `PAGE_NOTE_GAP_PT` · `PAGE_NOTE_CORNER_PT` · `LayerOptions.pagePoints` · `normalizedRuns`(9) → 11 · 14. `plant`(3, `E/annotation-helpers.ts`) → 15. `CardRow` · `pressCardRow` · `AnswerFold` · `PendingOp`의 `deleteCard` · `restoreCard` · `cardStash` · `PaneFilter.kind 'check'` · `paneLines(…, cards)` · `memoLines(…, cards)` · `PendingJump`의 `card`(10) → 11 · 12 · 14.
  - `ProposalList` · `proposalCite` · `proposalSource` · `cardName` · `cardLine` · `CardLine` · `patchProposal` · `decide` · `CiteTarget.jumpHere`(11) → 12 · 14 · 15. `actionsOff` · `proposeRefused` · `proposeLimit`(12) → 14 · 15 · 16.
  - `sessionMarkdown` · `SessionExportOptions` · `SessionExportWords` · `escapeInline` · `escapedLines` · `quotedLines` · `saveExport` · `SaveExportSpec` · `shownTime` · `materialLengths` · `sessions.export` · `session.export` · `M9B_COMMANDS` · `createExportSession` · `ExportSessionDeps`(13) → 14 · 15 · 17. `M9B_GROUPS` · `M9B_EVIDENCE_GROUPS` · `M9B_BUDGET_MS` · `m9bLimits`(15) → 16 · 17.
- **작업마다 녹색**: 공유 형식을 바꾸는 작업이 부르는 곳을 함께 고친다 — `MessageView.proposals`와 `TutorTurnEvent`(4 — 스레드 · 산 답 · 시험의 글자 값), `TUTOR_TOOLS`(6 — `Record<TutorTool, …>` 셋 · 서버 · `toolsOf` · 스냅숏 · `mergeChips`), `PendingOp` · `PaneFilter` · `showContextMenuInput`(10), `LayerOptions`(9). 렌더러는 그리기 전에 먼저 읽는다(P-3) — Task 2–8 사이에 화면 픽셀은 바뀌지 않는다(6이 `propose` 칩을 건너뛰고, 4가 `proposal` 알림을 그대로 넘긴다).
- **가짜 컨트롤 없음**: 리더 쪽(9 · 10)을 카드(11)보다 먼저 지어 받음 줄의 칩이 갈 곳이 먼저 서고, [고치기]는 처리기와 함께 Task 12에서 그린다.
- **자리표시 없음**: 값 · 글 · 차례는 표와 코드로 두었다. 긴 고정 내용(문구 17절 · 장면 18절 · 예산 19절 · 도구 설명 13.1 · 지시문 13.3 · 대본 13.10)은 명세 절을 가리킨다(P-0). 시험 파일 안의 도움 함수(Task 5의 이월 시험 · Task 13의 `THREAD` · `OPTIONS`)는 무엇을 짓는지 적었다.
- **한 곳에서 함께 씀**(사전 점검 D-6 — 베끼라는 지시가 없다): `plant` → `E/annotation-helpers.ts`, 문단 행의 SQL → `DB/chunk-paragraph.ts`의 `paragraphOfChunk`, 확인된 인용 → 자리 · 라벨 → `MT/places.ts`의 `placeOfVerified`, 저장 패널 처리기 → `M/ipc/save-export.ts`의 `saveExport`(과 `shownTime`), 쪽의 정규화한 항목 → `RP/paragraphMark.ts`의 `normalizedRuns`, 꺾기 도움 → `L/notes-export.ts`의 `escapeInline` · `escapedLines` · `quotedLines`.
- **범위**: 결정에 없던 것은 더하지 않았다. 판정이 더한 것(`place.paragraph` · `writeAnnotationRow` · `writeCardRow` · `proposalSpanAnchorsOf` · `paragraphOfChunk` · `placeOfVerified` · `scopeCiteMaterials` · `saveExport` · `materialLengths` · `seedToolRead` · `inMainTurn` · `pageNotePoint` · `normalizedRuns` · `AnswerFold` · `frameReady`의 나눔 · 다시 보내기의 옮김)은 모두 명세의 동작이나 M9a 이월 · 사전 점검을 지키기 위한 것이다. 새 런타임 의존성 · 마이그레이션은 없다.
