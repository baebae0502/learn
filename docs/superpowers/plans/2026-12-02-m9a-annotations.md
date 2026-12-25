# M9a — 필기 · 시간 메모 · 정지 화면 카드 · 필기 검색 · 필기 내보내기 · P2 게이트 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 작업마다 아래 "검토 절차"를 따른다.

**Goal:** 논문 PDF에 하이라이트 · 밑줄 · 노트 · 펜으로 필기하고 지우개로 지운다. 확대 · 회전을 바꿔도 필기는 같은 글자 위에 있고, 앱을 강제로 끝내도 "저장됨" 뒤의 필기는 돌아오며, ⌘Z / ⇧⌘Z로 되돌리고 다시 한다. 강의 영상과 녹음에 ⇧⌘M으로 시간 메모를 남기고, 동영상 한 장면을 정지 화면 카드로 떠서 그 위에 펜으로 표시하고 글을 단다. 메모 · 카드 · 스크러버의 점을 누르면 그 시각으로 간다. 사이드바의 "필기" 칸과 "시간 메모" 칸에서 모두 보고, 라이브러리 본문 검색이 노트 글을 찾으며, 자료 하나의 필기를 Markdown으로 내보낸다. 이 모두로 P2 게이트(명세 1.3의 G1–G7)를 Linux CI와 Mac `all`에서 닫는다.

**Architecture:**
- **저장(main):** 스키마 v9(마이그레이션 009)가 `annotations`를 자료별로 다시 만든다(`item_id` CASCADE · 색 칸 정수 · 종류 여섯 · `origin_message_id`). 필기 글은 정수 키 표 `annotation_texts`와 FTS5에, 정지 화면 그림은 `annotation_images`에 두고, M9b의 `cards` · `message_proposals`도 이때 만든다. `AnnotationsRepository.apply`가 연산 묶음 하나를 트랜잭션 하나로 검사하고 쓴다 — 필기마다 제 앵커(N5), 같은 `operationId`는 중복 없음, 판(`version`)이 어긋나면 전체를 되돌린다.
- **렌더러 저장(`RA`):** 창 하나의 저장소가 자료마다 메모리를 먼저 바꾸고 연산을 줄에 쌓는다. 자료마다 보내는 호출은 하나이고, 동작 끝은 바로 · 글은 500ms 디바운스 · 긴 획은 500ms마다 보낸다. 한 번은 저절로 다시 보내고, 두 번째 실패부터 "저장하지 못함"이다. 되돌리기는 자료마다 200단계의 앞 · 거꾸로 연산 쌍이다.
- **PDF 층(`RP`):** 쪽 div마다 SVG 둘(면 · 선)과 표지 div를 둔다. 배율 1 뷰포트의 viewBox라 CSS 확대를 그대로 따라가고, 회전 · 다시 그리기는 `pagerender` · `pagerendered`에서 다시 짓는다. 맞히기는 쪽 div의 `pointerup`을 PDF 좌표로 바꿔 한다.
- **키와 메뉴:** 새 맥락 `annotate`(H U N P E esc ⌫ — 렌더러 키맵). ⌘Z / ⇧⌘Z는 편집 메뉴의 역할 대신 main이 가진 레지스트리 명령이다 — 입력란이면 `webContents.undo()`, 아니면 보이는 리더 탭 자료의 필기 되돌리기. 본문 선택과 필기 위에는 네이티브 메뉴가 뜬다.
- **시간(`RV`):** ⇧⌘M 메모, 사이드바 [대본 | 시간 메모 | 세션], 스크러버 메모 점, 정지 화면 카드(M8b의 `captureFrame` → `annotation_images`, 그리기 모드, 멈춘 시각에만 그리는 겹침 — 프레임 상자의 0–1 좌표).
- **찾기와 내보내기(main):** `searchBody`의 셋째 원천(필기 글), `searchMatches`의 `note` 행, 순수 함수 `notesMarkdown`과 그림 폴더.
- **P2 게이트:** `E/p2-gate.spec.ts`(G1)와 AC03 · AC04 · AC05 · AC06 · AC17 · G7 시험(명세 20.3 증명표).

**Tech Stack:**
- 앱: Electron 44.9.1(main은 Node 24.22), React 19.3.1, TypeScript 7.0.2, electron-vite 6.0.0, react-aria-components 1.22.1, lucide-react 1.60(`Highlighter`, `Underline`, `StickyNote`, `PenLine`, `Eraser`, `MessageSquare`, `MessageSquarePlus`, `Camera`, `CircleAlert`, `Check`, `Trash2`, `ChevronDown`).
- 상태 · 데이터: zustand 5.0.15, zod 4.6.7, better-sqlite3 13.0.3(FTS5 trigram), @tanstack/react-virtual 3.14.22, @tanstack/react-query 5.104.5, pdfjs-dist(지금 판 그대로).
- 시험 · 도구: Playwright 1.64.1, vitest 5.0.5, pnpm 10.15.1, ffmpeg(픽스처 생성만).
- **새 런타임 의존성 없음.**

**Spec:** 아래를 함께 본다.
- `docs/superpowers/specs/2026-11-27-m9-annotations-proposals-design.md`(아래 "명세"), 커밋 731a0f6. 0절의 자율 결정과 "컨트롤러 검토 (2026-11-27)" 줄(나누기 N1 — 이 계획은 M9a만, 바로잡은 일곱 ①–⑦), 본문의 자율 판정 N1–N40이 정본이다. 소유자의 전권 위임(2026-11-26)으로 컨트롤러가 스스로 승인했다. 절 머리에 [M9b]를 단 것(13절)은 이 계획의 일이 아니다 — 14절의 M9b 표 둘만 009가 만든다(N2).
- `docs/design/design-spec.md`(아래 "디자인 명세").
- T1b 명세 · 계획(`docs/superpowers/specs/2026-11-26-t1b-tutor-design.md`, `docs/superpowers/plans/2026-11-26-t1b-tutor.md` — P-0…P-29, Global Constraints)과 그 앞의 M8b · M8a · T1a 명세 · 계획.
- ADR-0002 · 0003 · 0005 · 0006 · 0007 · 0008 · 0009(`docs/decisions/`).
- Task 1에서 컨트롤러가 승인하는 M9a 목업.

코드 사실은 계획을 쓸 때 m9 워크트리 96302d5(`m9-notes` — 731a0f6에 `t1b-tutor` b58fe9f를 병합, P-2)에서 확인했다. 명세의 줄 번호는 M8a Task 10 코드의 것이라 아래가 지금 자리다(작업 본문은 이 자리를 쓴다):
- `ANCHOR_IN_USE` · `sweepAnchors` → `DB/anchor-sweep.ts:4-13`(명세는 `DB/conversations-repository.ts:114-115`). `insertAnchor` `DB/anchors-repository.ts:32-46`, `toRecord` `:21-30`, `pageAnchorIn` `:49-56` — 앞의 둘은 내보내지 않는다.
- `RP/selectionAnchor.ts`: `pageTextOf` `:65`, `quadsOf` `:138`, `spanAnchor` `:165`, `attachableSelection` `:280`. `RP/PdfDocumentView.tsx`: `pagerendered` `:552`, `pagerender` `:586`, `markPage` `:592-599`. `drawAttached` `RP/attachedMark.ts:220-234`. `RP/readerStore.ts`: `CITE_FLASH_MS` `:79`, `PendingJump` `:87-94`. `RP/ReaderSidebar.tsx`: `EMPTY` `:21-30`, 시간 세그먼트 `:62-81`, PDF 세그먼트 `:83-101`. PDF 도구 막대 `RP/PdfReader.tsx:285-347`.
- `RV/VideoToolbar.tsx:10-19`, `RV/Scrubber.tsx:15`, 무대 `RV/VideoReader.tsx:368-389`, `RV/pictureRect.ts:14-20`, `RV/captureFrame.ts`, `RV/videoStore.ts`(`VideoHandle` `:10-32`, `VideoStore` `:58-88`). 탭마다의 저장소 묶음 `R/viewers/readerScope.tsx:16-40`.
- `D/commands.ts`: `READER_NAVS` `:146`, `VIDEO_NAVS` `:149`, `CommandContext` `:159`, `CONTEXT_MENU_KINDS` `:164`, `item.exportCopy` `:446-455`, `reader.showOutline` · `showSessions` `:627-637`, `video.exitFullScreen`(esc) `:739`, `MAIN_OWNED_COMMANDS` `:817`, `CommandContextState` `:820-920`, `commandAvailable` `:1240-1250`. `D/submenus.ts:9-15`(`SUBMENU_SOURCES`). `D/ipc.ts`: `commandContextInput` `:142`, `showContextMenuInput` `:264-275`. `D/errors.ts`: `ERROR_CODES` `:1-12`, `MAPPED` `:59-71`. `D/body-search.ts:29-32`(`BodyMatch`). `D/settings.ts:36-88`(`SETTINGS`).
- `R/commands/keymap.ts`: `keyCommand` `:17-29`, `isEditing` `:39-45`, `useKeymap` `:59-91`. `R/inspector/editGuard.ts:17-29`(`__learnFlushEdits`). `R/inspector/BodyMatchesSection.tsx:27`. `R/shell/layout.ts:22`(`READER_CONTENT_MIN` 440). `R/design/tokens.ts`: `tagColors` `:240-249`, `pageThemes` `:256-264`, `highlightAlpha` `:267`.
- `M/index.ts:369-387`(`dispatchMenuCommand`), `:921`(`RUN_STARTED_AT`을 `runCheck`에). `M/menu/app-menu.ts`: `registryItems` `:156`, 편집 메뉴 `:208-215`. `M/menu/edit-context-menu.ts:10-23`. `M/edit-flush.ts`: `FlushResult` `:6`, `FLUSH_SCRIPT` `:10`. `M/library-check.ts`: 시작 블록 `:43-62`, 점검 시트 내용 `:218`. `M/ipc/library.ts`: `exportError` `:51-61`, `exportCopy` `:184-208`(`lastExport`). `M/ipc/ui.ts:157-164`(`confirmPurge`). `M/ipc/trash.ts:37`(`libraryChanged` purge). `M/ipc/all.ts:20`(`MODULES`). `MT/image.ts:34`(`checkImage`).
- `DB/trash.ts`: `removeItems` `:124-144`, `removeUnusedAssets` `:153-196`, `purgeTrash` `:200-208`. `DB/conversations-repository.ts:795-801`(`purgeCount`). `DB/library-repository.ts`: `LibraryCounts` `:42-65`, `counts()` `:496-525`. `L/backup.ts:137-156`(매니페스트 `counts`). `L/check.ts:136`(`items`). `D/library.ts:213-216`(`LibraryCheck`). `D/sheets.ts`: 영구 삭제 내용 `:88`, `LibraryCheckPayload` `:138-147`. `R/strings/check.ts:14`(`records`), `R/strings/sheets.ts:58-60`(세션 문장).
- `packages/db/test/migrate.test.ts`: `toBe(8)` `:40`, v8 묶음 `:832-1057`(모든 마이그레이션을 쓰는 부름 `:903` · `:946`), `migrate.perf.test.ts:394-395`(008 시간).
- `E/helpers.ts`: `stubSaveDialog` `:483`, `stubContextMenu` `:1291`, `hardKill` `:1830`, `videoReady` `:1262`. 목업 `docs/design/mockups/assets/views.js`: `pdfSidebar` `:1016`, `pdfToolbar` `:1103`(도구 묶음 `:1124-1132`), `pdfT1b` 분기 `:1689`, `videoControls` 메모 점 `:1851-1855`, 시간 메모 단추 `:1880`, `videoSidebar8a` `:1970`, `videoControls8a` `:2030`, `videoStage8a` `:2077`, `resultToast` `:2382`, `purgeSheet` `:2439`, `recoverySheet` `:2506`, `componentsBoard` `:2582`, `stage` `:3020`, `readerWindow` `:3040`, `timeWindow8b` `:4009`, `libraryWindow7c` `:633`, `matchSectionTime` `:613`.

## 사전 판정 (2026-12-02, 계획 작성 중)

스파이크는 없다. 명세가 기대는 사실(pdf.js 뷰포트의 `convertToViewportPoint` · `convertToPdfPoint`, `getCoalescedEvents`, `captureFrame`의 크기 · 품질, FTS5 trigram)은 앞 마일스톤과 ADR-0009 스파이크가 확인했다.

판정 하나를 이 모양으로 적는다: **판정** — 이유 — 틀렸을 때의 비용 → 반영한 작업.

**계획 모양과 순서**
- **P-0 계획의 모양**: T1b P-0의 절약형에 T1b 장부의 교훈을 더한다.
  - 작업 안내는 60줄 안이다 — 100줄을 넘는 안내에서 구현자의 맥락이 끊겼다(T1b Task 9 · 10 · 13). 큰 화면 일은 논리와 화면을 다른 작업으로 둔다(Task 8 → 10–15, Task 7 → 19).
  - 명세가 정확히 정한 긴 내용(009 SQL 14.1, 문구 17절, 목업 장면 18절, 성능 표 19절, 내보내기 모양 12.2, 시험 목록 20절)은 명세 절을 가리킨다. 구현자는 명세를 함께 편다.
  - 비용: 구현자가 두 문서를 연다. → 모든 작업
- **P-1 목업 게이트와 순서**(명세 2절 "순서", 18절): Task 1(목업)을 먼저 짓고, 비평을 받는 동안 Task 2–9를 한다(화면 픽셀이 바뀌지 않는다 — P-3). Task 10–22는 목업 승인 뒤다. 승인은 컨트롤러가 스스로 하고 명세 0절 표에 한 줄로 적는다. 비평이 두 번 안에 blocker/major 0이 되지 않으면 화면 작업 전체가 기다린다. → Task 1
- **P-2 병합과 기준 코드**: `m9-notes`는 `t1b-tutor` b58fe9f를 96302d5로 병합했다(T1b의 main 병합은 투어 기준 PNG에 대한 소유자 허락을 기다린다). 명세 2절은 "T1b가 main에 병합된 뒤"라고 했지만 코드는 같은 커밋이라 기다려도 바뀌는 것이 없다 — 그래서 Task 2부터 이 기준에서 한다. main이 T1b 병합(과 그 기준 PNG 커밋)을 받으면 컨트롤러가 다음 작업을 보내기 전에 `main`을 `m9-notes`에 **병합**한다(rebase · force-push 금지). 충돌은 문서 · 기준 PNG에서만 나야 하고, 코드 충돌이면 멈추고 기록한다. 비용: 병합 커밋 하나. → 시작 전
- **P-3 렌더러는 그리기 전에 먼저 읽는다**(T1b P-3과 같은 종류): Task 5가 영구 삭제 · 점검 시트의 내용에 `annotations`를 더하고 Task 7이 `search:matches`에 `note` 행을 더해도, 렌더러는 Task 15 · 19까지 그것을 그리지 않는다 — `BodyMatchesSection`은 `kind !== 'note'`만 쓰고, 시트는 새 필드를 읽지 않는다. → Task 5 · 7
- **P-24 작업 수**: 22 = 명세 0절의 스물에 둘을 나눈 것이다(② → 009 · 저장소, ⑤ → 렌더러 저장소 · ⌘Z). ④ → Task 5 · 6, ⑥ + ⑰ → 15, ⑨ → 12 · 13, ⑮ → 7 · 19, ⑯ → 19, ⑱ → 기능 작업마다의 E2E와 Task 20, ⑲와 ⑳의 증거 → 21. 컨트롤러 규칙의 22개 안이다. → 작업 목록

**main과 데이터**
- **P-4 오류 코드**: `ERROR_CODES`에 `'VERSION_CONFLICT'` · `'LIMIT_REACHED'`를 더한다. 명세의 `READ_ONLY` · `SAVE_FAILED`는 코드가 아니다 — `SQLITE_READONLY` · `SQLITE_CANTOPEN`은 이미 `PERMISSION_DENIED`다(`D/errors.ts:68-69`). 실패 판의 원인 줄은 `DISK_FULL` → 디스크 문장, `PERMISSION_DENIED` → 쓸 수 없음 문장, 그 밖 → "잠시 뒤" 문장(`saveFailureCause(code)`). 시험 훅 `failAnnotationSaves({ n, code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL' })`는 `.code`가 `SQLITE_FULL` · `SQLITE_READONLY` · `SQLITE_IOERR`인 오류를 던진다. 비용: 명세 7.4 · 17절의 코드 이름 셋이 원인 이름이 된다. → Task 6 · 15
- **P-5 'purged' · 'restored' 알림 대신 `libraryChanged`**: main은 이미 `libraryChanged { reason: 'purge' | 'restore', itemIds }`를 보낸다(`M/ipc/trash.ts:37`, `M/ipc/library.ts:132`). 필기 저장소는 그것을 듣는다(purge → 버림, restore → 다시 읽음). `annotations:changed.reason`은 M9a에서 `'saved'` 하나다(M9b가 `'accepted'`를 더함). 이유: 휴지통 비우기가 자료마다 알림을 보내지 않게. → Task 6 · 8
- **P-9 `ANCHOR_IN_USE`에 `cards` · `message_proposals`**: 009가 두 표를 만들고 M9a의 쓸기(영구 삭제 · 시작)가 그것을 봐야 한다(명세 14.2는 M9b에 두었다). 둘 다 M9b까지 비어 있다. → Task 5
- **P-10 시작 쓸기의 시점**: `sweepDeleted(before)`는 `deleted_at < RUN_STARTED_AT`인 행만 지운다(`repairAtStartup`의 세션 규칙과 같다). 나눠 쓰는 동안 이번 실행이 지운 필기는 되돌릴 수 있게 남는다. → Task 5
- **P-11 정지 화면 획의 점 한도 16,000**: 3.1의 "점 합 20,000"은 본문 CHECK `length(body_json) <= 262144`에 들지 않는다(숫자 40,000 × "0.1234," 7자 = 280,000). `ANNOTATION_LIMITS.framePoints`를 16,000으로 둔다(최악 ≈ 224,000 + 획 머리 · 글 4,000자 ≈ 236,000). 비용: 카드 하나의 점이 4,000 줄어든다. → Task 3
- **P-12 그림 검사의 자리**: `checkImage`(`MT/image.ts:34`)는 main에 있고 DB 꾸러미는 main을 가져올 수 없다. `annotations:apply` 처리기가 `frame` 만들기의 그림을 풀어 검사하고 `images: Map<id, CheckedFrameImage>`로 `AnnotationsRepository.apply`에 넘긴다. 검사한 그림이 없는 `frame` 만들기는 `VALIDATION_FAILED`다. → Task 4 · 6
- **P-13 앵커 함수 공개**: `insertAnchor`와 `toRecord`(이름 `anchorOfRow`로)를 내보낸다 — 필기 저장소의 트랜잭션 안에서 쓴다. → Task 4
- **P-16 점검 수와 백업 수는 둘이다**: 점검 줄의 M은 살아 있는 자료의 지우지 않은 필기(`LibraryRepository.liveAnnotations()`), 백업 `counts().annotations`는 휴지통 자료 포함(14.4). → Task 5
- **P-17 영구 삭제 시트의 수**: `purgeCount` → `{ sessions, annotations, items }`(annotations = 지우지 않은 필기 + 카드, items = 세션이나 필기가 있는 자료). 시트 내용에 `annotations?`를 더하고 `sessionItems`는 이름 그대로 그 자료 수다. → Task 5 · 15
- **P-15 내보내기 폴더와 "Finder에서 보기"**: 필기 내보내기는 사본 내보내기의 `lastExport`(`M/ipc/library.ts`)를 함께 쓴다 — `rememberExport(path)`와 `lastExportFolder()`를 내보내 기본 폴더가 마지막 폴더이고, 토스트 단추는 `library:revealExport`다. → Task 19

**렌더러와 키**
- **P-6 같은 키의 명령**: `keyCommand`는 레지스트리의 첫 일치만 본다(`keymap.ts:23`) — esc가 `video.exitFullScreen`과 `annotate.select` 둘이다. `keyCommands`가 일치를 레지스트리 순서로 모두 돌려주고 `useKeymap`이 쓸 수 있는 첫 명령(`isCommandEnabled`)을 돌린다. 하나만 맞는 키는 결과가 같다. → Task 11
- **P-7 ⌘Z의 자리**: `edit.undo` · `edit.redo`는 `MAIN_OWNED_COMMANDS`다(늘 켜짐 — 7.6). `dispatchMenuCommand`(`M/index.ts:369`)는 주 창이 아닌 창이 포커스면 그 `webContents.undo()/redo()`, 아니면 주 창에 보낸다. 렌더러 처리기는 `document.activeElement`를 `isEditing`(`keymap.ts:39`)으로 보고 `ui:nativeEdit` 또는 보이는 리더 탭 자료의 필기 되돌리기를 한다. 편집 메뉴는 레지스트리 묶음 0(실행 취소 · 다시 실행) → 네이티브 잘라내기 · 복사 · 붙이기 · 모두 선택 → 레지스트리 묶음 1 이상(`registryItems(name, opts, groups?)`). 팔레트에는 넣지 않는다. → Task 9
- **P-8 `editableFocus`는 두지 않는다**: 읽는 규칙이 없다 — 키맵은 입력란에서 키를 건너뛰고(`keymap.ts:26`) ⌘Z는 돌 때 포커스를 본다(7.6). → Task 9
- **P-14 여러 쪽 선택**: `RP/selectionAnchor.ts`에 `selectionSpans(o)`를 더한다 — 범위의 쪽 부분마다 span 앵커 하나(`attachableSelection`의 도움 함수, 4,000 낱말 접기 없음). 12,000자를 넘는 쪽 부분은 건너뛰고 토스트를 띄운다. → Task 12
- **P-21 G4의 카드 줄**: "a memo, a card and a dot seek within 500 ms"는 카드가 있어야 하므로 Task 17이 메모와 점으로 쓰고 Task 18이 카드를 더한다. → Task 17 · 18
- **P-22 어둡게 쪽 면의 불투명도**: `highlightAlpha.dark` 0.32 → 0.26(3.2). → Task 10
- **P-23 `frameBox` 하나**: 도메인 `frameBox`는 `pictureRect`(`RV/pictureRect.ts:14`)의 규칙이고, `pictureRect`는 그것을 부른다. → Task 3
- **P-26 ⇧⌘Z의 이름은 "실행 복귀"**: 명세 7.6은 "명령 이름 · 키 · 메뉴 자리는 역할의 것 그대로"라고 하고, 지금 메뉴의 이름이 "실행 복귀"다(`mainStrings.menu.edit.redo` — macOS의 표준 이름). 15절 · 디자인 명세 7.4의 "다시 실행"을 고친다. 비용: 없음(메뉴가 그대로다). → Task 9 · 22
- **P-27 본문 선택 메뉴의 복사 줄**은 지금 글 선택의 편집 메뉴 줄(`mainStrings.menu.edit.copy`, 역할 `copy`)이다 — 같은 선택에 이름이 둘이 되지 않게(명세 17절의 "복사"를 고침). → Task 12
- **P-28 필기 메뉴의 입력**은 `{ kind: 'annotation', annotationId, color, type, x, y }`다 — 막 만든 필기는 아직 커밋 전일 수 있어 main이 DB에서 색 · 종류를 읽을 수 없다. main은 zod로만 본다. → Task 12
- **P-29 메뉴 막대의 "필기 내보내기…"**는 선택 수로만 판정한다 — 메뉴 막대의 대상은 수에서 지은 것이라 종류가 없다(`selectionTargets`, `D/commands.ts:1039`). 이미지 · 필기 없는 자료는 처리기가 토스트 "내보낼 필기가 없습니다"로 답한다(누르면 사실을 말하므로 가짜 컨트롤이 아니다). → Task 19

**시험과 기록**
- **P-18 성능 단언**: `*.perf.test.ts`에만 둔다(T1b 장부 — 병렬 시험의 부하가 숫자를 정했다). 한 번 데운 뒤 다섯 번의 중앙값, 명세 예산의 2배(마이그레이션은 명세의 단위 상한 2초 그대로). 예산 판정은 Task 21의 증거가 한다. → Task 2 · 4 · 7 · 8 · 19
- **P-19 투어 기준 PNG**: T1b의 기준 PNG 23장이 소유자 허락을 기다린다(T1b 장부 Task 16 · 20 — 하위 에이전트의 `--update-snapshots`가 거절됨). 모든 게이트에서 투어의 글 · 상태 단언은 통과해야 한다. 새 장면은 쓰되 PNG는 그 허락이 있을 때만 다시 만들고, 없으면 보고서에 "막힘"으로 적는다 — 돌아가는 길을 찾지 않는다. → Task 10–21
- **P-20 Mac 지점**: 중간 `e2e`는 Task 16 뒤(PDF 필기와 필기 칸 — 명세 20.5 "PDF 필기가 끝난 중간 지점"), 그 전에 로컬 전체 E2E 한 번(`taskset -c 0-3` — T1b 장부). 그 전에 Linux CI(100분)와 Mac E2E 단계의 한도를 잰 시간으로 다시 셈한다. 끝은 최종 코드에서 `all` 두 번까지. → Task 16 · 21 · 22
- **P-25 명세 고침의 기록**: 이 계획이 명세 글을 바꾼 판정(P-4 · P-5 · P-8 · P-11 · P-17 · P-26 · P-27 · P-28 · P-29)은 Task 22가 `spec-amendments.md` 19절에 적고, 명세 본문에는 고친 줄마다 "(계획 판정 P-n으로 고침)"만 단다. → Task 22

## Global Constraints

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

## 검토 절차 (모든 작업)

1. **구현자**: 작업 목록의 구현 모델로 한다. 단계를 순서대로 밟는다(시험 먼저 → 실패 확인 → 구현 → 통과 → 커밋). 하위 에이전트를 부르지 않는다. 보고서는 컨트롤러가 정한 파일에 쓰고, 답에는 상태 · 커밋 · 시험 한 줄 · 우려만 적는다.
2. **나눠 보내기**: 안내가 앞 작업의 넘김 줄로 60줄을 넘으면 컨트롤러는 두 번에 보낸다 — A = 순수 층과 단위 시험, B = 연결 · 화면 · E2E(A의 커밋 위에서). 둘 다 하면서 커밋한다.
3. **작업 검토**: 작업 목록의 검토 모델로 한다. 명세 준수(작업 요구, Global Constraints, 사전 판정)와 품질(실패할 수 있는 단언, 양성 대조, 접근성 속성, 19절 예산)을 한 번에 본다. 계획과 다르게 구현했다면 이유가 커밋 본문에 있어야 한다. **opus 검토**: Task 2(실데이터 v8 → v9, 외래 키를 켠 채 다시 만들기), 4(검사 · 같은 `operationId` · 판 — 필기를 잃지 않음), 5(영구 삭제의 순서와 남는 것), 8(저장 줄 — 잃는 연산이 없음), 9(⌘Z의 길 — 글 되돌리기가 두 번 되지 않음), 14(펜의 반응과 긴 획 저장), 15(실패 · 끝내기), 18(프레임 좌표 — AC04), 20(P2 게이트).
4. **디자인 비평(UI 작업 10–19, opus)**: 승인 목업 렌더와 그 작업의 화면 PNG(라이트 · 다크 — 작업의 E2E가 `page.screenshot`으로 `/tmp/<고유 이름>/`에 남긴 것)를 나란히 놓고 디자인 명세 · 루브릭으로 blocker/major/minor를 매긴다. blocker · major가 0건이 될 때까지 반복한다.
5. **macOS 증거**(P-20): 컨트롤러가 CI 녹색 뒤 `scripts/evidence.sh m9-notes <suite> <label>`을 돌린다.
6. **브랜치 전체 검토(opus)**: Task 22의 Mac `all` 뒤, PR 전에 한 번.

## 경로 줄임말

명세 머리와 같다.

| 줄임말 | 경로 |
|---|---|
| `D` | `packages/domain/src` |
| `DB` | `packages/db/src` |
| `L` | `packages/library/src` |
| `M` | `apps/desktop/src/main` |
| `MT` | `apps/desktop/src/main/tutor` |
| `MX` | `apps/desktop/src/main/text` |
| `P` | `apps/desktop/src/preload` |
| `R` | `apps/desktop/src/renderer/src` |
| `RA` | `apps/desktop/src/renderer/src/annotations`(새 폴더) |
| `RP` | `apps/desktop/src/renderer/src/viewers/pdf` |
| `RV` | `apps/desktop/src/renderer/src/viewers/video` |
| `E` | `tests/e2e` |
| `V` | `tests/evidence` |
| `F` | `fixtures` |

시험 폴더: 패키지 시험은 `packages/<pkg>/test/`, main · 렌더러 단위 시험은 원본 옆 `*.test.ts`, 성능 단언은 `*.perf.test.ts`다. 생성 픽스처는 `F/generated/`(E2E의 `FIXTURES`)다.

## 작업 목록

| # | 작업 | 화면 | 구현 모델 | 검토 모델 | 앞선 조건 |
|---|---|---|---|---|---|
| 1 | M9a 목업(명세 18절 ①–⑨) + 비평 + 컨트롤러 승인 | 목업 | sonnet | opus 비평 2회까지 | 시작 전 |
| 2 | 스키마 v9: 마이그레이션 009 | 화면 무관 (비평 중 진행) | sonnet | **opus** | 시작 전 |
| 3 | 필기 도메인: 종류 · 본문 · 앵커 짝 · 연산 · 한도 · 기하 · 순서 · 설정 키 | 화면 무관 | sonnet | sonnet | 시작 전 |
| 4 | 필기 저장소: `list` · `apply` · 글 색인 · 그림 · 한도 · 같은 `operationId` | 화면 무관 | sonnet | **opus** | 2, 3 |
| 5 | 영구 삭제 · 시작 쓸기 · 백업과 점검의 수 | 화면 무관 (P-3) | sonnet | **opus** | 4 |
| 6 | main IPC · 알림 · 오류 코드 · 시험 훅 · API 수준 E2E | 화면 무관 | sonnet | sonnet | 5 |
| 7 | 필기 본문 검색(질의) | 화면 무관 (P-3) | sonnet | sonnet | 4 |
| 8 | 렌더러 필기 저장소 · 저장 줄 · 되돌리기(논리) | 화면 무관 | sonnet | **opus** | 6 |
| 9 | ⌘Z / ⇧⌘Z · `annotate` 맥락과 맥락 필드 · 탭의 필기 상태 | 화면 무관 (메뉴 이름 그대로) | sonnet | **opus** | 8 |
| — | **목업 승인** (P-1, 컨트롤러가 명세 0절에 기록) | | | | 1 |
| 10 | PDF 필기 층 · 색 토큰 · 맞히기 · `__learnAnnotations` | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 승인, 9 |
| 11 | 도구 묶음 · 필기 색 ▾ · 필기 ▾ · 도구 키 · 커서 · 같은 키 후보 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 10 |
| 12 | 하이라이트 · 밑줄 · 본문 선택 메뉴 · 필기 메뉴 · ⌫ | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 11 |
| 13 | 필기 판 · 점 노트 · 선택의 N | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 12 |
| 14 | 펜 · 지우개 · 긴 획 저장 | 목업 승인 뒤 | sonnet | **opus** + opus 비평 | 13 |
| 15 | 저장 상태 칩 · 실패 판 · 끝낼 때와 탭 닫기 · 시트 문장 · AC06 | 목업 승인 뒤 | sonnet | **opus** + opus 비평 | 14 |
| 16 | 필기 칸 · ⌥⌘4 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 15 |
| — | **로컬 전체 E2E → Mac 중간 `e2e`** (P-20, 컨트롤러) | | | | 16 |
| 17 | 시간 메모 · 메모 칸 · 메모 점 · ⇧⌘M · AC05 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 16 |
| 18 | 정지 화면 카드 · 그리기 모드 · 겹침 · AC04 | 목업 승인 뒤 | sonnet | **opus** + opus 비평 | 17 |
| 19 | 라이브러리 쪽: 본문 일치의 필기 행 · 필기 내보내기 | 목업 승인 뒤 | sonnet | sonnet + opus 비평 | 18 |
| 20 | P2 게이트 E2E · AC03 기하 · G7 키보드 여정 · 백업 줄 | 목업 승인 뒤 | sonnet | **opus** | 19 |
| 21 | 증거 사진 `m9a-shots` · AC17 성능 증거 · 투어 · axe · 명령 원장 | 목업 승인 뒤 | sonnet | sonnet | 20 |
| 22 | 마무리: 데모 · 문서 · Mac `all` | 목업 승인 뒤 | sonnet(+컨트롤러) | opus 브랜치 검토 | 21 |

## 작업 사이의 계약 (요약 — 작업 본문의 Interfaces가 정본)

- **Task 1 → 10–21**: 렌더 이름(`scripts/mockups/manifest.mjs`의 `m9a` 묶음)과 `data-ms="M9a …"`.
- **Task 2 → 4 · 5**: 스키마 v9(명세 14.1), `LATEST_SCHEMA_VERSION` 9.
- **Task 3 → 4–21**: `D/annotations.ts`(`ANNOTATION_TYPES` · `AnnotationType` · `AnnotationColor` · `InkSize` · `ANNOTATION_LIMITS` · `INK_SIZES` · 본문 갈래 · `AnnotationRecord` · `CardRecord` · `annotationShape` · `annotationOpSchema` · `AnnotationOp` · `searchTextOf` · IPC 입력 · `AnnotationsList` · `AnnotationsApplied` · `AnnotationImage` · `AnnotationsChanged`), `D/annotation-geometry.ts`, `D/annotations-order.ts`, 설정 `annotations.color` · `annotations.inkSize`, `ANNOTATION_TOOLS` · `AnnotationTool`(`D/commands.ts`).
- **Task 4 → 5 · 6 · 7 · 19**: `AnnotationsRepository`(`list` · `apply` · `image` · `exportRows` · `sweepDeleted`), `CheckedFrameImage`, `insertAnchor` · `anchorOfRow`.
- **Task 5 → 6 · 15**: `purgeCount`의 `annotations`, 시트 내용 `annotations?`, `LibraryCounts`의 넷, `LibraryCheck.annotations`, `LibraryContext.annotations`.
- **Task 6 → 8–21**: 채널 `annotations:list/apply/image/exportUnsaved` · `ui:nativeEdit`, 알림 `annotations:changed`, `window.learn.annotations.*` · `window.learn.ui.nativeEdit`, 오류 코드 둘, 훅 여섯, `E/annotation-helpers.ts`.
- **Task 7 → 19**: `NoteMatch` · `BodyMatch`의 `note` 갈래, `noteItemIds` · `noteLikeChunks` · `noteMatches`.
- **Task 8 → 9–19**: `RA/annotationStore.ts`(`annotationsStore` · `useItemAnnotations` · `ItemAnnotations` · `SaveState` · `act` · `undo` · `redo` · `flushItem` · `retry`), `RA/saveQueue.ts`(`PendingOp` · `mergePending` · `toWireOps`), `RA/undo.ts`(`UndoStep` · `UndoStacks`).
- **Task 9 → 10–18**: 명령 `edit.undo` · `edit.redo`, 맥락 `annotate`, 맥락 필드 넷, `RA/annotateTab.ts`(`AnnotateTab` · `useAnnotate`), `ReaderScope.annotate`.
- **Task 10 → 11–21**: `RP/annotationLayer.ts`(`drawPageAnnotations`), `RA/hitTest.ts`(`hitAnnotation`), `window.__learnAnnotations`(`drawn` · `toPdf` · `state`), 토큰 `--annot-{n}-…`.
- **Task 11 → 12–18**: `annotate.*` 명령 여섯, `keyCommands`, `RP/AnnotationTools.tsx`, `RA/ColorMenu.tsx`, `RP/toolbarLadder.ts`(`ladderStep`), `R/strings/annotations.ts`.
- **Task 12 → 13 · 16**: `selectionSpans`, `RA/fromSelection.ts`(`selectionStep`), 명령 `annotate.highlightSelection` · `.underlineSelection` · `annotation.setColor` · `annotation.delete`, 메뉴 종류 `pdfSelection` · `annotation`, 하위 메뉴 원천 `annotationColors`.
- **Task 13 → 14–17**: `RA/AnnotationPopover.tsx`, `RA/drafts.ts`(`draftStep`), 명령 `annotate.noteSelection` · `annotation.edit`.
- **Task 14 → 18 · 21**: `RP/penInput.ts`(`PenSession`), `RP/eraser.ts`(`eraseHits`), 훅 `latency()`.
- **Task 15 → 16–22**: `RA/SaveState.tsx`, `RA/flush.ts`, 시트 `unsavedAnnotations`, `FlushResult`의 `'unsaved'`.
- **Task 16 → 17 · 19 · 20**: `RA/NotesPane.tsx`, `reader.showNotes`, `READER_NAVS`의 `'notes'`, `PdfViewHandle.goToAnnotation`.
- **Task 17 → 18 · 20**: `RV/MemosPane.tsx`, `RV/MemoDots.tsx`, `video.addMemo`, `VIDEO_NAVS`의 `'memos'`.
- **Task 18 → 20 · 21**: `RV/FrameDraw.tsx`, `RV/frameOverlay.ts`, `video.frameMemo`, 훅 `framePaths()`, 픽스처 둘.
- **Task 19 → 20 · 21**: `L/notes-export.ts`(`notesMarkdown`), `annotations:exportMarkdown`, `item.exportNotes`, `PendingJump`의 `annotation` 갈래.

## 시작 전

- **워크트리**: `/home/baejs/projects/tutor/.worktrees/m9`, 브랜치 `m9-notes`(upstream 없음). 푸시는 컨트롤러가 `git push origin HEAD:refs/heads/m9-notes`로 한다.
- **기준(P-2)**: `t1b-tutor` b58fe9f가 96302d5로 병합되어 있다. main이 T1b 병합을 받았으면 `git fetch origin && git merge -F <메시지 파일> origin/main`(메시지 `Merge main (T1b) into m9-notes` + 커밋 꼬리말 두 줄). 코드 충돌이면 멈추고 기록한다.
- **설치**: `pnpm install --frozen-lockfile` → Electron 바이너리(`cd node_modules/.pnpm/electron@44.9.1/node_modules/electron && node install.js`) → `pnpm fixtures`.
- **이름 맞추기**: 위 "코드 사실"의 이름과 명세 머리의 T1b 이름(`CITE_RE` · `readUnits` · `checkCitations(text, units, materials)` · `conversation_materials` · `extracted_chunks` · `paragraphMark.ts` · `IMAGE_LIMITS` · `checkImage` · `captureFrame` · `PendingJump` · `env.openAt` · `video.nav` · `formatClock`)을 `git grep -n`으로 한 번 더 본다. 다르면 이 계획의 해당 작업을 한 문서 커밋으로 고친다(`docs(m9a): names after the main merge — …`).
- **호스트**: `command -v xvfb-run ffmpeg`, `ldd $(readlink -f apps/desktop/node_modules/electron)/dist/electron | grep 'not found'`(비어야 함).
- **기준선**: Task 2 전에 컨트롤러가 `pnpm typecheck && pnpm test`와 `taskset -c 0-3 pnpm e2e:xvfb`로 녹색을 본다. 투어 PNG 차이는 P-19대로 판정한다.

---

### Task 1: M9a 목업 (명세 18절 ①–⑨)

**Files:**
- Modify: `docs/design/mockups/assets/views.js` — 모두 `params.get('m') === '9a'` 분기다(새 목업 파일 없음).
  - PDF ①–④: `pdfToolbar({ tools })`(:1103 — 도구 묶음 :1124-1132)에 도구 다섯의 눌림 · 비활성 · 필기 색 ▾(8색 + 굵기) · 저장 상태 칩 넷과 실패 판 · "필기 ▾"; `stage(…)`(:3020)에 `marks`(쪽 위 필기 — 명세 4.2의 그림 규칙) · `pop`(필기 판) · 고리 · 깜박임 · 그리는 중의 획 · 지우개 커서; `pdfSidebar(nav, { notes })`(:1016)에 필기 칸(`nav=notes`). 진입은 `reader-pdf.html` 분기(:1689 `pdfT1b()` 옆)의 새 `pdf9a()` — `readerWindow(…)`(:3040) 꼴.
  - 시간 ⑤⑥: `timeWindow8b()`(:4009) · `videoSidebar8a(o)`(:1970 — [대본 | 시간 메모 | 세션]) · `videoControls8a(o)`(:2030 — 메모 점, 지금 `videoControls`의 :1851-1855 꼴) · `videoStage8a(o)`(:2077 — 그리기 막대 · 겹침 · letterbox/pillarbox)에 `m=9a` 선택지. 진입 `reader-video.html`(:2203).
  - 라이브러리 ⑦: `libraryWindow7c()`(:633) · `matchSectionTime(kind)`(:613)에 필기 행과 합친 머리 개수, 자료 컨텍스트 메뉴의 "필기 내보내기…", 토스트 둘(`resultToast` :2382).
  - 시트 ⑧: `recoverySheet(kind)`(:2506)의 "자료와 필기" 줄, `purgeSheet()`(:2439)의 필기 수 문장 넷, 새 `unsavedSheet()`(끝낼 때 — M6 시트 문법).
  - 부품 ⑨: `componentsBoard()`(:2582)에 `m=9a` 판.
  - 거둠: 도구 툴팁의 "(1–8)"(명세 5.2 — 색에는 키가 없다).
- Modify: `assets/mockup.css`(`.annot-wash` · `.annot-ink` · `.annot-note` · `.annot-tail` · `.annot-ring` · `.tool-group [aria-pressed]` · `.save-chip` · `.annot-pop` · `.notes-pane` · `.notes-row` · `.memo-row` · `.frame-row` · `.memo-mark` 상태 · `.frame-bar` · `.frame-overlay`), `assets/data.js`(필기 열둘 — 쪽 셋, 메모 다섯, 카드 둘, 노트 글 · 인용), `assets/icons.js`(`node scripts/build-mockup-icons.mjs` — `highlighter` · `underline` · `sticky-note` · `pen-line` · `eraser` · `message-square` · `message-square-plus` · `camera` · `circle-alert` · `check` · `trash-2`; 있는 것은 그대로).
- Modify: `scripts/mockups/manifest.mjs` — `Render.group` 합집합(:4)에 `'m9a'`, T1b 블록과 같은 모양의 M9a 블록(장면마다 한 줄, 라이트 · 다크 × 레이아웃 B).
- Modify: `docs/design/design-spec.md` 10.1 · 10.3 · 10.4 · 10.7 · 10.8의 쿼리 목록에 `m=9a` 장면.

**Interfaces:** Produces: 렌더 이름 `m9a-…`와 새 요소의 `data-ms="M9a …"` — Task 10–21 비평의 짝.

**장면**: 명세 18절 M9a 표 ①–⑨ 그대로다. 쿼리 이름: ① `tools=normal|pressed-<도구>|opening|color|chip-<상태>|failed-pop|folded|folded-open` × `&w=1440|1024|960`, ② `marks=colors-<쪽 색>|underline|ink|notes|tail|ring-<종류>|flash|drawing|eraser|rotated|find|attached`, ③ `pop=highlight|highlight-note|underline|note-draft|note-typing|note-count|ink|flipped|menu-selection|menu-annotation`, ④ `nav=notes&pane=normal|kind-open|filtered|ellipsis|cursor|cursor-blur|empty|filtered-empty|flash`, ⑤ `media=video|audio&memos=…&w=1440|1024|960`, ⑥ `frame=bar|pen|eraser|drawing|letterbox|pillarbox|overlay|thumb|failed`, ⑦ `matches=pdf|video|count&menu=item&toast=done|none`, ⑧ `scene=check-notes|purge-notes-<넷>|unsaved`, ⑨ `board=m9a`. 문구는 명세 17절, 크기는 명세 24절이 적은 시작점(표지 20 · 꼬리표 12 · 판 280 · 썸네일 112×63 · 그리기 막대 40 · 칩 아이콘 12)이다.

- [ ] **Step 1**: 위 장면을 짓고 `pnpm mockups:render -- --only m9a`로 PNG를 만든다.
- [ ] **Step 2**: 디자인 명세 10.x의 쿼리 목록을 적는다.
- [ ] **Step 3**: 커밋 `docs(m9a): mockups — the annotation tools with the colour menu, the save chip and its failure, the folded 필기 menu; marks on the page in three page colours, notes and tails, rings and flashes, the pen and the eraser; the annotation pop-over and the two native menus; the notes pane; time memos, scrubber dots and frame cards with the drawing mode; body-match rows and the notes export; the check, purge and unsaved sheets; the components board`.
- 컨트롤러:
  1. opus 디자인 비평(디자인 명세 2.1 · 2.5 · 3.1 · 6 · 7.3 · 7.4 · 9 · 10.x, 루브릭, M7a · M7b 승인 `reader-pdf.html`, M8a · M8b 승인 `reader-video.html`, M6 `dialogs.html`, M4 `library.html` · `components.html`과 대조) — 2회까지, blocker · major 0건이면 다음.
  2. 스스로 승인하고 명세 0절 표에 `| 목업 승인 (YYYY-MM-DD) | … |` 한 줄(장면 수 · 비평 회차 · 바뀐 크기와 문구 — 바뀐 문구는 17절에도).
  3. 커밋 `docs(m9a): the controller approved the M9a mockups — <바뀐 것 한 줄>`.

---

### Task 2: 스키마 v9 — 마이그레이션 009

**Files:**
- Create: `DB/migrations/009-annotations.ts` — `export const sql` = 명세 14.1의 SQL 그대로 + 생략된 세 트리거 `annotation_texts_ai/_ad/_au`(`004-images-text.ts:61-69`의 `page_texts` 트리거와 같은 꼴, `content_rowid = 'id'`). 머리 주석: `annotations`를 가리키는 표가 없어 외래 키를 켠 채 다시 만든다 — 새 표 → 옮기기 → 옛 표 지우기 → 이름 바꾸기, 새 표 셋은 이름을 바꾼 뒤에 만든다.
- Modify: `DB/migrations/index.ts` — `import { sql as annotations } from './009-annotations'`, `{ version: 9, name: 'annotations', sql: annotations }`(`foreignKeysOff` 없음).
- Modify: `packages/db/test/migrate.test.ts` — `toBe(8)`(:40) → `toBe(9)`; v8 묶음의 모든 마이그레이션 부름(:903 · :946)에 `migrations: MIGRATIONS.filter((m) => m.version <= 8)`; 새 `describe('migration v9 (annotations)')`.
- Modify: `packages/db/test/migrate.perf.test.ts` — 009 시간.

**Interfaces:** Produces: 스키마 v9(명세 14.1), `LATEST_SCHEMA_VERSION` 9, 열 때 `library.sqlite.pre-v9.bak`.

**`migrate.test.ts`에 더할 것** (v8 묶음 :832의 틀 — `seedV7`을 v8로 올린 `seedV8`)
- `seedV8(db)`: v8까지 올린 DB에 PDF · 동영상 · 오디오 · 이미지 · 휴지통 자료, 쪽 글 · 큐 · `extracted_chunks`, 대화 · 출처 · 도구 기록 · `message_images` · `conversation_materials`, 쪽 · 시간 앵커, 그리고 합성 v8 필기 셋: (a) PDF 앵커의 `highlight`(`color '3'`), (b) PDF 앵커의 `stroke`(`color NULL`), (c) 고아 — 어느 자료도 원본으로 쓰지 않는 자산의 판본에 단 앵커의 `note`.
- 그 뒤 `migrate` → `{ from: 8, to: 9, backupFile: \`${file}.pre-v9.bak\` }`:
  - `annotations` 밖 v8의 모든 표(`sqlite_` · `*_fts*` · `schema_migrations` 밖)의 `SELECT rowid AS _rowid, * … ORDER BY rowid`가 같다. `foreign_key_check` 빈 배열, `foreign_keys = 1`.
  - (a) → `item_id` = PDF 자료, `type 'highlight'`, `color 3`. (b) → `type 'ink'`, `color 1`. (c) → 없음.
  - 새 표 `annotation_texts` · `annotation_images` · `cards` · `message_proposals`와 `annotation_texts_fts`, 색인 `annotations_anchor` · `annotations_item` · `annotations_deleted` · `annotations_origin` · `cards_item` · `cards_anchor` · `cards_origin` · `message_proposals_anchor` · `message_proposals_annotation` · `message_proposals_card`가 있다. 스냅숏을 열면 `currentVersion(snap) === 8`.
- 새 CHECK(각각 양성 대조 한 줄 뒤에): `type 'stroke'` · `color 0` · `color 9` · `body_json 'x'` · 262,145자 본문 → 실패. 같은 `operation_id` 두 행 → 됨(UNIQUE 없음). `annotation_texts`의 `''` · 4,001자 · 같은 `annotation_id` 둘 → 실패. `annotation_images`의 `mime 'image/png'` · `width 1281` · 1 MiB + 1 바이트 · 63자 `sha256` → 실패. `cards`의 `kind 'x'` · 문제 501자 · 정답 1,001자 → 실패. `message_proposals`의 `ordinal 4`와 짝 넷(`pending` + `decided_at` · `dismissed` + `annotation_id` · `annotation_id`와 `card_id` 둘 다 · `note` + `card_id`) → 실패.
- FTS 트리거: 글 행을 넣기 · 고치기 · 지우기 할 때마다 `annotation_texts_fts MATCH '세포막'`의 수가 1 · 0(바꾼 글) · 0.
- 지움: 자료 행을 지우면 필기 · 글 · FTS 행 · 그림 · 카드가 사라진다(CASCADE). 메시지를 지우면 `annotations.origin_message_id`가 `NULL`이고 제안 행이 사라진다. 필기를 지우면 제안의 `annotation_id`가 `NULL`이다. 필기가 가리키는 앵커를 지우면 실패한다(RESTRICT).
- 실패 사례: `[...v8, { version: 9, name: 'bad', sql: 'CREATE TABLE cards(x); CREATE TABLE cards(y);' }]` → `/^v9 업데이트에 실패했습니다\. 데이터베이스는 v8 상태입니다\./`, `currentVersion` 8, `annotations` 행 수 그대로, `tables(db)`에 `cards` 없음, `foreign_keys` 1.
- `migrate.perf.test.ts`(008 줄 :394의 틀): v8 DB에 자료 10,000 · 앵커 10,000 · 합성 필기 10,000 → `console.log('[measure] migrate-009', ms)`, `< 2000`(명세 14.6).

**게이트 spec**: `E/smoke.spec.ts` · `E/restore.spec.ts`(v8 백업을 복원하면 009가 돈다) · `E/backup.spec.ts` · `E/platform.spec.ts`.

- [ ] **Step 1**: 시험을 쓴다 → 실패(009 없음, `toBe(9)`).
- [ ] **Step 2**: 009를 쓴다 → 통과. v8 시험의 고정(:903 · :946)이 v8 시험을 녹색으로 두는지 본다.
- [ ] **Step 3**: 작업마다 녹색. 커밋 `feat(db): schema v9 — annotations rebuilt per item with six types, a colour slot, its own anchor and the proposal it came from; annotation_texts with a trigram index, annotation_images, and M9b's cards and message_proposals; run with foreign keys on`.

---

### Task 3: 필기 도메인 — 종류 · 본문 · 앵커 짝 · 연산 · 한도 · 기하 · 순서 · 설정 키

**Files:**
- Create: `D/annotations.ts`, `D/annotation-geometry.ts`, `D/annotations-order.ts`(+ `packages/domain/test/annotations.test.ts` · `annotation-geometry.test.ts` · `annotations-order.test.ts`).
- Modify: `D/commands.ts`(`READER_NAVS` 옆 — 타입만), `D/settings.ts`(`SETTINGS`), `D/index.ts`, `RV/pictureRect.ts`(`frameBox`를 부른다 — P-23).

**Interfaces:** Consumes: `sourceAnchor` · `pdfSpanAnchor` · `Quad`(`D/anchors.ts`), `imageInputSchema` · `ImageInput`(`D/tutor.ts`). Produces:
```ts
// D/annotations.ts
export const ANNOTATION_TYPES = ['highlight', 'underline', 'note', 'ink', 'memo', 'frame'] as const;  export type AnnotationType = (typeof ANNOTATION_TYPES)[number];
export type AnnotationColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;  export type InkSize = 1 | 2 | 3;  export const annotationColorSchema: z.ZodType<AnnotationColor>;  export const inkSizeSchema: z.ZodType<InkSize>;
export const ANNOTATION_LIMITS = { textChars: 4_000, quoteChars: 12_000, inkPoints: 4_000, framePoints: 16_000 /* P-11 */, frameStrokes: 200, bodyBytes: 262_144, perItem: 20_000,
  inkPointsPerItem: 1_000_000, opsPerApply: 500, undoDepth: 200, saveDebounceMs: 500, strokeSaveMs: 500, retryMs: 2_000, savingShownAfterMs: 300 } as const;
export const INK_SIZES = { pdfPt: [1, 2, 4], frameShare: [0.003, 0.006, 0.012] } as const;
export interface HighlightBody { comment: string } /* highlight · underline (N12) */  export interface MemoBody { text: string }  export interface NoteBody { text: string; para?: { index: number; from: number; to: number; head: string } /* M9b */ }
export interface InkBody { size: InkSize; points: number[] /* [x0, y0, x1, y1, …] PDF pt */ }
export interface FrameStroke { color: AnnotationColor; size: InkSize; points: number[] /* 0–1 of the frame box */ }  export interface FrameBody { text: string; strokes: FrameStroke[] }
export interface AnnotationBodies { highlight: HighlightBody; underline: HighlightBody; note: NoteBody; ink: InkBody; memo: MemoBody; frame: FrameBody }
interface RecordBase { id: string; itemId: string; color: AnnotationColor; anchorId: string; anchor: SourceAnchor; version: number; createdAt: string; updatedAt: string; originMessageId: string | null; image: { width: number; height: number } | null }
export type AnnotationRecord = { [T in AnnotationType]: RecordBase & { type: T; body: AnnotationBodies[T] } }[AnnotationType];
export interface CardRecord { id: string; itemId: string; kind: 'check'; anchorId: string; anchor: SourceAnchor; question: string; answer: string; version: number; createdAt: string; updatedAt: string; originMessageId: string | null }
export const ITEM_TYPES_OF: Readonly<Record<AnnotationType, readonly ('pdf' | 'video' | 'audio')[]>>;
export function annotationShape<T extends AnnotationType>(type: T, anchor: SourceAnchor, body: unknown): { ok: true; body: AnnotationBodies[T] } | { ok: false; reason: string };
export type AnnotationOp =
  | { op: 'create'; annotation: { id: string; type: AnnotationType; color: AnnotationColor; anchor: SourceAnchor; body: unknown; image?: ImageInput } }
  | { op: 'update'; id: string; expectedVersion: number; color?: AnnotationColor; body?: unknown } | { op: 'delete' | 'restore' | 'deleteCard' | 'restoreCard'; id: string; expectedVersion: number };
export const annotationOpSchema: z.ZodType<AnnotationOp>; /* strict; the body is checked by annotationShape */  export function searchTextOf(type: AnnotationType, body: AnnotationBodies[AnnotationType]): string | null;
export const annotationsListInput /* { itemId } */, annotationsImageInput /* { annotationId } */, annotationsApplyInput /* { itemId, operationId: uuid, ops 1–500 } */,
  unsavedExportSchema /* 명세 7.4의 JSON */, annotationsExportUnsavedInput /* { itemId, payload } */;
export interface AnnotationsList { annotations: AnnotationRecord[]; cards: CardRecord[] }  export interface AnnotationsApplied { versions: Array<{ id: string; version: number }> }
export interface AnnotationImage { mime: 'image/jpeg'; data: string; width: number; height: number }  export interface AnnotationsChanged { itemId: string; reason: 'saved'; ids?: string[]; origin?: number } /* P-5 */
// D/annotation-geometry.ts
export function simplifyPoints(points: readonly number[], tolerance: number): number[];   // RDP; first and last kept; one point → [x, y, x, y]
export function roundPoints(points: readonly number[], digits: 2 | 4): number[];  export function pointQuad(x: number, y: number): Quad;
export function inkQuad(points: readonly number[], sizePt: number, pageBox: readonly [number, number, number, number]): Quad;
export function distanceToPolyline(x: number, y: number, points: readonly number[]): number;  export function quadsBounds(quads: readonly Quad[]): { x0: number; y0: number; x1: number; y1: number };
export interface FrameBox { left: number; top: number; width: number; height: number }  export function frameBox(stage: { width: number; height: number }, video: { width: number; height: number }): FrameBox | null;
export function toFrameShare(x: number, y: number, box: FrameBox): [number, number] /* clamped 0–1, 4 digits */;  export function fromFrameShare(nx: number, ny: number, box: FrameBox): [number, number];
// D/annotations-order.ts
export interface ReadingPlace { pageIndex: number | null; atMs: number | null; top: number; left: number }  export function readingPlace(anchor: SourceAnchor): ReadingPlace;
export function compareReading(a: { anchor: SourceAnchor; createdAt: string; id: string }, b: { anchor: SourceAnchor; createdAt: string; id: string }): number;
export type PaneRow = { kind: 'one'; id: string } | { kind: 'ink'; pageIndex: number; ids: string[] };  export interface PaneGroup { pageIndex: number | null; rows: PaneRow[] }  export function paneGroups(records: readonly AnnotationRecord[]): PaneGroup[];
// D/commands.ts: export const ANNOTATION_TOOLS = ['select', 'highlight', 'underline', 'note', 'pen', 'eraser'] as const; export type AnnotationTool = (typeof ANNOTATION_TOOLS)[number];
// D/settings.ts SETTINGS += 'annotations.color': annotationColorSchema, 'annotations.inkSize': inkSizeSchema
```

**요구 사항**
- 본문(명세 3.1): strict zod, 글은 `normalize('NFC')`, `comment` 0–4,000 · 노트 · 메모 1–4,000 · 카드 글 0–4,000, `para`는 `index` 0–399 · `from ≥ 0` · `to > from` · `head` 1–16. 점은 유한수 · 짝수 개, 펜 4–8,000개, 카드 획은 0–1 · 획마다 4–8,000개 · 200획 · 점 합 16,000(P-11). `JSON.stringify(body).length ≤ bodyBytes`.
- 앵커 짝(3.4): highlight · underline = `pdfSpanAnchor`이고 `text.quote.exact` ≤ 12,000자; note = `pdf` `region` 쿼드 하나 · 글 없음(퇴화 쿼드 허용 — N11) 또는 `pdfPageAnchor`(M9b 행을 읽기 위해); ink = `pdf` `region` 쿼드 하나; memo = `video`(frame · rect 없음) 또는 `audio`, `startMs = endMs`; frame = `video`, `frame` 있음, `startMs = endMs = frame.atMs`, rect 없음.
- `searchTextOf`: highlight · underline → `comment`(다듬어 빈 글이면 `null`), note · memo → `text`, frame → `text` 또는 `null`, ink → `null`.
- `readingPlace`: PDF는 첫 쿼드의 위 변(회전 전 공간의 큰 y — `top`)과 왼쪽 x, 쪽 앵커는 `top = +Infinity`(쪽 맨 위); 시간은 `atMs = startMs`. `compareReading` = 쪽 → `top` 내림 → `left` 오름 → `createdAt` → `id`. `paneGroups`는 쪽마다 한 묶음, 그 쪽의 ink를 맨 위 획 자리의 행 하나로 접는다(N9b), 시간 자료는 묶음 하나(시각 → 만든 순).

**시험** (명세 20.1 "도메인" 줄 전부 — 아래는 더하는 것)
| 시험 | 사례 → 기대 |
|---|---|
| `annotations.test.ts` | 종류마다 본문 한도 · NFC · 홀수 점 · 0–1 밖 → 거절; 하이라이트에 region · 메모에 frame → 거절; `annotationOpSchema` 모르는 필드 · `ops` 501 → 거절; `searchTextOf` 여섯 |
| `annotation-geometry.test.ts` · `annotations-order.test.ts` | `simplifyPoints` 직선 100점 → 2점 · 원 → 허용 0.2 안 · 점 하나 → 둘 · 4,000점; `inkQuad`가 쪽 상자로 자름; `frameBox` = `RV/pictureRect.test.ts`의 사례(16:9 영상의 4:3 · 21:9 · 정사각 무대); 회전된 쪽 · 두 단 · 같은 높이의 차례; 쪽의 펜 획 셋 → 행 하나(맨 위 획 자리) |

**게이트 spec**: 화면 무관 — `pnpm typecheck && pnpm test`와 `E/video.spec.ts`(자막 자리 — `pictureRect`).
- [ ] **Step 1**: 세 시험 파일 → 실패. **Step 2**: 세 파일과 설정 키 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(domain): annotations — six types and their bodies, the anchor each may have, the operations, limits and pen sizes, the geometry of ink, points and the frame box, the reading order of the notes pane, the colour and pen-size settings`.

---

### Task 4: 필기 저장소 — `list` · `apply` · 글 색인 · 그림 · 한도 · 같은 `operationId`

**Files:**
- Create: `DB/annotations-repository.ts`(+ `packages/db/test/annotations-repository.test.ts`, `annotations-repository.perf.test.ts`).
- Modify: `DB/anchors-repository.ts`(`insertAnchor` 내보냄, `toRecord` → `export const anchorOfRow` — P-13), `DB/index.ts`.

**Interfaces:** Consumes: Task 3 전부, `insertAnchor`. Produces:
```ts
export interface CheckedFrameImage { bytes: Buffer; sha256: string; width: number; height: number }
export class AnnotationsRepository {
  constructor(db: Db);
  list(itemId: string): AnnotationsList;
  apply(itemId: string, operationId: string, ops: readonly AnnotationOp[], now: string, images?: ReadonlyMap<string, CheckedFrameImage>): AnnotationsApplied;
  image(annotationId: string): { bytes: Buffer; width: number; height: number } | null;
  exportRows(itemId: string): AnnotationsList;          // list in compareReading order (명세 12.2)
}
```

**요구 사항** (명세 7.3 · 14.2)
- `list`: 지우지 않은 필기 · 카드, 앵커는 `anchors` 조인 한 번(`anchorOfRow`), 그림은 크기만. 앵커나 본문이 `annotationShape`에 맞지 않는 행은 `console.warn('ANNOTATION_INVALID', id)` 뒤 건너뛴다.
- `apply`는 트랜잭션 하나다:
  1. **같은 `operationId`**: 묶음의 모든 대상 행이 이미 `operation_id = operationId`이면 아무것도 쓰지 않고 지금 판을 돌려준다.
  2. 자료가 없으면 `NOT_FOUND`, 휴지통이면 `VALIDATION_FAILED`.
  3. 만들기: `annotationShape` · `ITEM_TYPES_OF[type]`에 자료 종류 · 앵커 판본이 그 자료의 원본 판본(명세 14.2의 SQL) · note의 쪽 앵커 거절(M9a의 렌더러는 만들지 않는다) · `frame`은 `images.get(id)`가 있어야 함(P-12) · 같은 id의 다른 행 → `VALIDATION_FAILED`. 쓰기 = `insertAnchor` + 필기 행(`version 1`) + 글 행(`searchTextOf`가 `null`이 아니면) + 그림 행.
  4. 고치기 · 지우기 · 되살리기 · 카드 둘: 그 자료의 행이고 `expectedVersion = version`이 아니면 `VERSION_CONFLICT`(트랜잭션 전체 되돌림). 고치기는 본문을 그 행의 종류 · 앵커로 다시 검사하고 글 행을 고치거나 지운다. 지우기는 살아 있는 행에 `deleted_at`, 되살리기는 지운 행의 `deleted_at NULL`. 모두 `version + 1` · `updated_at` · `operation_id`.
  5. 쓴 뒤 한도: 살아 있는 필기 > 20,000 또는 살아 있는 ink 점 합 > 1,000,000 → `LIMIT_REACHED`(되돌림).
- 오류 글(한국어, DB 꾸러미 안 — `anchors-repository.ts`의 꼴): "필기 요청이 올바르지 않습니다." · "다른 곳에서 바뀐 필기입니다." · "이 자료에는 필기를 더 남길 수 없습니다."

**시험** — 명세 20.1의 "저장소" 줄 가운데 `sweepDeleted` · 영구 삭제 · `purgeCount` · `counts` · 점검 수 밖의 전부(그것들은 Task 5). 그리고:
| 사례 | 기대 |
|---|---|
| 만들기 → 같은 `operationId`로 다시 | 행 하나, 판 1 |
| 고치기 둘의 묶음, 둘째 판이 어긋남 | `VERSION_CONFLICT`, 첫째도 쓰이지 않음 |
| 다른 자료의 판본에 단 하이라이트 · 오디오에 `frame` · 동영상에 `ink` | 거절 |
| 그림이 없는 `frame` 만들기 | `VALIDATION_FAILED` |
| 글 칸 `''` → `'세포막'` → `''` | 글 행 없음 → 있음(FTS 1) → 없음(FTS 0) |
| 필기 20,000개에 하나 더 · ink 점 합 1,000,001 | `LIMIT_REACHED` |
| `list`에 본문이 망가진 행 하나 | 그 행만 빠지고 경고 |
| 각 필기의 앵커 | 새 행 — `pageAnchorIn`의 공유 앵커가 아님 |
- `*.perf.test.ts`(P-18): 1,000점 획 하나 · 지우개 50획 묶음의 `apply` 중앙값 ≤ 40ms, 필기 5,000(펜 1,000획 × 200점 포함) `list` ≤ 240ms.

**게이트 spec**: 화면 무관 — `pnpm typecheck && pnpm test`.

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 저장소 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(db): the annotations repository — one transaction per batch, each annotation on an anchor of its own, the same operation id writes nothing twice, a stale version rolls the batch back, text rows for the index, frame pictures, and the per-item limits`.

---

### Task 5: 영구 삭제 · 시작 쓸기 · 백업과 점검의 수

**Files:**
- Modify: `DB/anchor-sweep.ts`(`ANCHOR_IN_USE` +`cards` · `message_proposals` — P-9), `DB/trash.ts`(`removeItems` :124 · `removeUnusedAssets` :153 · `purgeTrash` :200), `DB/annotations-repository.ts`(`sweepDeleted`), `DB/conversations-repository.ts`(`purgeCount` :795), `DB/library-repository.ts`(`LibraryCounts` · `counts()` · `liveAnnotations()`), `L/backup.ts`(매니페스트 :137), `D/library.ts`(`LibraryCheck`), `L/check.ts:136`, `D/sheets.ts`(영구 삭제 내용 :88, `LibraryCheckPayload` :138), `M/library-check.ts`(시작 블록 :43, 내용 :218), `M/index.ts:921`, `M/ipc/ui.ts:160-161`, `M/library-context.ts`(`annotations: new AnnotationsRepository(db)`).
- 시험: `packages/db/test/trash.test.ts` · `annotations-repository.test.ts` · `conversations-repository.test.ts` · `library-repository.test.ts`, `packages/library/test/backup.test.ts` · `check.test.ts`, `M/library-check.test.ts`, `M/ipc/ui.test.ts`.

**Interfaces:** Consumes: Task 4. Produces:
```ts
AnnotationsRepository.sweepDeleted(before: string, limit?: number /* 10_000 */): number;   // rows removed this call
ConversationsRepository.purgeCount(input): { sessions: number; annotations: number; items: number };   // P-17
interface LibraryCounts { /* the fields as they are */ annotations: number; annotationImages: number; cards: number; messageProposals: number }
LibraryRepository.liveAnnotations(): number;                                                // P-16
interface LibraryCheck { /* the fields as they are */ annotations: number }   interface LibraryCheckPayload { /* the fields as they are */ annotations: number }
// D/sheets.ts purge: { kind: 'purge'; variant; items; collections; name?; sessions?: number; sessionItems?: number; annotations?: number }
runCheck(ctx, announce, opts: { startup?; tutor?; removeFiles?; annotationsBefore?: string })                            // M/library-check.ts
interface LibraryContext { /* the repositories as they are */ annotations: AnnotationsRepository }
```

**요구 사항** (명세 14.3 · 14.4)
- `removeItems`: 자료 행을 지우기 전에 `SELECT anchor_id FROM annotations WHERE item_id = ? UNION SELECT anchor_id FROM cards WHERE item_id = ?`를 모아 돌려주고(`noteAnchors`), `purgeTrash`가 `removeUnusedAssets` 뒤에 `sweepAnchors`로 쓸어 간다. `removeUnusedAssets`는 `delAnnotations` 옆에 같은 꼴의 `delCards`를 `delAnchors` 앞에 둔다.
- `sweepDeleted(before)`: `deleted_at < before`인 필기 · 카드를 `limit`개까지 — 그 앵커를 먼저 모으고, 지우고(글 · 그림 CASCADE, 제안 결과 `SET NULL`), `sweepAnchors`. 시작 블록(`runCheck`의 `opts.startup`)에서 `annotationsBefore`(= `RUN_STARTED_AT`, P-10)로 0이 될 때까지 부르고 사이마다 `await new Promise(setImmediate)`. 실패는 `console.warn('[check] the deleted annotations were not swept: <code>')`.
- `purgeCount`: `annotations` = 대상 자료의 지우지 않은 필기 + 카드, `items` = 세션이나 필기가 있는 대상 자료 수(`DISTINCT`). `confirmPurge`가 `annotations > 0`이면 내용에 싣는다. 시트는 Task 15까지 그것을 읽지 않는다(P-3).
- `counts()`: `annotations`(지우지 않은 필기 — 휴지통 자료 포함), `annotationImages`(그 필기의 그림), `cards`(지우지 않은 카드), `messageProposals`(지우지 않은 세션의 제안). 매니페스트는 넷을 선택 필드로 — 옛 백업은 비교에서 빠진다.
- `liveAnnotations()` = 살아 있는 자료의 지우지 않은 필기. `LibraryCheck.annotations`와 점검 시트 내용이 그 값을 싣는다.

**시험** (명세 20.1 "저장소" 줄의 `sweepDeleted` · 영구 삭제 · `purgeCount` · `counts` · 점검 수)
| 시험 | 사례 → 기대 |
|---|---|
| `annotations-repository.test.ts` | `sweepDeleted(before)` → 그 전에 지운 행 · 앵커 · 글 · 그림이 없고 제안 결과 `SET NULL`; `before` 뒤에 지운 행은 남음(P-10) |
| `trash.test.ts` | 영구 삭제 → 그 자료의 필기 · 카드 · 앵커 · 글 · FTS · 그림 0; 같은 파일의 다른 자료 필기 · 앵커 · 자산은 남음; 다른 세션의 인용 앵커는 남음 |
| `conversations-repository.test.ts` · `library-repository.test.ts` | `purgeCount` 넷 갈래의 `{ sessions, annotations, items }`; `counts()` 넷; `liveAnnotations`가 휴지통 자료를 뺌 |
| `backup.test.ts` · `check.test.ts` · `library-check.test.ts` | 필기 · 그림이 있는 라이브러리의 백업 → 복원 `countsMatch` 참; 점검 내용의 `annotations`; 시작 쓸기가 나눠 돎 |

**게이트 spec**: `E/trash-data.spec.ts` · `E/trash.spec.ts` · `E/backup.spec.ts` · `E/restore.spec.ts` · `E/recovery.spec.ts`(시트 내용 모양) · `E/tutor.spec.ts`(세션 영구 삭제 문장 그대로).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 구현 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(db): purging an item takes its annotations, cards, texts, pictures and their anchors and leaves a twin item's; deleted annotations are swept at the next start; backups count annotations, pictures, cards and proposals; the check and the purge sheet hear how many annotations there are`.

---

### Task 6: main IPC · 알림 · 오류 코드 · 시험 훅 · API 수준 E2E

**Files:**
- Modify: `D/ipc-channels.ts`(`annotations: { list, apply, image, exportUnsaved }`, `ui.nativeEdit`), `D/ipc.ts`(`LearnApi.annotations` · `ui.nativeEdit`, `uiNativeEditInput = z.object({ action: z.enum(['undo', 'redo']) }).strict()`), `D/event-channels.ts` · `D/events.ts`(`'annotations:changed'`), `D/errors.ts`(`'VERSION_CONFLICT'` · `'LIMIT_REACHED'` — P-4).
- Create: `M/ipc/annotations.ts`(`registerAnnotationsIpc`), `L/atomic-write.ts`(`writeFileAtomic(file, data)` — 임시 이름 → `fsyncFile` → rename → `fsyncDir`), `E/annotation-helpers.ts`, `E/annotation-save.spec.ts`(API 줄).
- Modify: `M/ipc/ui.ts`(`ui:nativeEdit`), `M/ipc/channel-kinds.ts`(annotations는 `MAIN`, `ui:nativeEdit`는 main · settings · sheet), `M/ipc/all.ts:20`, `P/surface.ts` · `P/surfaces.test.ts`, `M/test-hooks.ts`, `M/ipc/all.test.ts`.

**Interfaces:** Consumes: Task 3–5. Produces:
```ts
window.learn.annotations.list(input: { itemId }): Promise<Result<AnnotationsList>>;
window.learn.annotations.apply(input: AnnotationsApplyInput): Promise<Result<AnnotationsApplied>>;
window.learn.annotations.image(input: { annotationId }): Promise<Result<AnnotationImage>>;
window.learn.annotations.exportUnsaved(input: AnnotationsExportUnsavedInput): Promise<Result<{ path: string } | null>>;
window.learn.ui.nativeEdit(input: { action: 'undo' | 'redo' }): Promise<Result<void>>;
events.on('annotations:changed', (e: AnnotationsChanged) => void);
// test hooks (LEARN_E2E)
annotations(itemId): Array<AnnotationRecord & { operationId: string; deletedAt: string | null }>;   // deleted included
annotationImage(id): { sha256: string; width: number; height: number; bytes: number } | null;
annotationTexts(itemId): Array<{ annotationId: string; text: string }>;   cards(itemId): CardRecord[];
failAnnotationSaves(input: { n: number; code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL' }): void;
seedAnnotations(input: { itemId: string; highlights?: number; notes?: number; ink?: { strokes: number; points: number }; memos?: number; pages?: number }): { ids: string[] };
// E/annotation-helpers.ts
applyOps(page, itemId, ops): Promise<Result<AnnotationsApplied>>;  annotationRows(app, itemId);  seedAnnotations(app, input);  waitSaved(page): Promise<void>;
```

**요구 사항**
- `annotations:apply`: (1) 훅의 실패가 남았으면 `.code`가 `SQLITE_FULL` · `SQLITE_READONLY` · `SQLITE_IOERR`인 오류를 던진다(P-4 — `toLearnError`가 코드로 바꾼다). (2) `frame` 만들기마다 `checkImage(image)`(`MT/image.ts:34`) → `null`이면 `VALIDATION_FAILED`, 아니면 `images`에 `{ bytes, sha256, width, height }`(P-12). (3) `repo.apply(…, nowIso(), images)`. (4) 커밋 뒤 보낸 창 **밖의** 앱 창에 `annotations:changed { itemId, reason: 'saved', ids, origin }`. (5) 기록 `[annotations] apply ok ops=N bytes=B ms=T` · `failed code=C ops=N` — 글 · 그림 없음(명세 16절).
- `annotations:image` → base64, 없으면 `NOT_FOUND`. `annotations:list` → `repo.list`.
- `annotations:exportUnsaved`: `JSON.stringify(payload).length` > 16 MiB → `VALIDATION_FAILED`. 저장 패널(시트 — `deps.windows.asSheet`, 제목 "저장하지 못한 필기 내보내기", 기본 이름 "<제목> 저장하지 못한 필기 YYYY-MM-DD HHmm.json" — 제목은 DB에서, `safeBaseName`). 패널 **뒤에** 자료를 다시 읽는다(없으면 `NOT_FOUND`). `writeFileAtomic`, 오류는 `exportError`(`M/ipc/library.ts:51`). 취소 → `null`.
- `ui:nativeEdit` → `event.sender.undo()` / `redo()`.
- `seedAnnotations`는 자료의 원본 판본으로 실제 앵커를 짓고 `repo.apply`로 500개씩 쓴다(PDF: 쪽 `i % pages`의 합성 쿼드, 메모: 길이에 고르게 놓은 `atMs`).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `M/ipc/annotations.test.ts` | 실패 훅 → 코드(P-4); 깨진 JPEG → `VALIDATION_FAILED`; 알림은 보낸 창 밖에만; 기록에 글 · base64 없음(`console.log` 가로채기) |
| `surfaces.test.ts` · `channel-kinds.test.ts` · `all.test.ts` | 새 채널 다섯이 이름공간 · 창 종류 · 등록에서 맞음 |
| `E/annotation-save.spec.ts`(API) | "the same operationId twice makes one row" · "a stale version rolls the whole batch back" · "a frame with a broken JPEG is refused" · "the temporary export writes the JSON it was given"(`stubSaveDialog`) |

**게이트 spec**: `E/annotation-save.spec.ts` · `E/smoke.spec.ts` · `E/hardening.spec.ts`(채널 발신자 검사).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 구현 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(main): annotations over IPC — list, apply with checked frame pictures, the picture, the temporary export written atomically, the native undo for text fields, the changed event for other windows, two error codes and the test hooks`.

---

### Task 7: 필기 본문 검색 (질의)

**Files:**
- Modify: `D/body-search.ts`(`NoteMatch`, `BodyMatch`, `BodyMatches.noteTotal`), `DB/body-search.ts`(`noteItemIds` · `noteLikeChunks` · `noteMatches`), `DB/index.ts`, `MX/search.ts`(`searchBody` :12 · `searchMatches` :40), `R/inspector/BodyMatchesSection.tsx`(P-3).
- 시험: `packages/db/test/note-search.test.ts`(새), `note-search.perf.test.ts`(새), `MX/search.test.ts`.

**Interfaces:** Consumes: Task 4(`annotation_texts` 행). Produces:
```ts
export interface NoteMatch { kind: 'note'; annotationId: string; type: AnnotationType; pageIndex: number | null; atMs: number | null; snippet: string }
export type BodyMatch = PageMatch | TimeMatch | NoteMatch;
export interface BodyMatches { matches: BodyMatch[]; total: number; noteTotal: number }   // total counts every kind
export function noteItemIds(db: Db, words: BodyWords): string[];
export function* noteLikeChunks(db: Db, like: readonly string[], chunk?: number): Generator<string[], void, void>;
export function noteMatches(db: Db, itemId: string, words: BodyWords): { matches: NoteMatch[]; total: number };   // ≤ 20, reading order
```

**요구 사항** (명세 11.1 · 11.2)
- 원천은 `annotation_texts` ⋈ `annotations`(`deleted_at IS NULL`) ⋈ `items`(`deleted_at IS NULL`). 3글자 이상 낱말은 FTS5(`ftsMatch`), 2글자는 `LIKE_CHUNK_SQL`과 같은 꼴의 덩어리 훑기, 1글자는 정보만. 여러 낱말은 **필기 하나 안의 AND**.
- 조각: FTS는 `markedPlaces`(`DB/body-search.ts:88`)처럼 `highlight(annotation_texts_fts, 0, char(57344), char(57345))`, 2글자는 `likeSnippet` — 지금 쪽 조각과 같은 길이.
- `searchBody`: 쪽 · 큐 다음 셋째 원천(FTS 갈래와 LIKE 갈래 모두, 신호 확인 그대로). `searchMatches`: PDF는 쪽 순서로 쪽 행과 섞고 같은 쪽이면 쪽 행 다음, 시간 자료는 시각 순(`atMs` ↔ 큐 `startMs`). 20행으로 자르고 `total` = 갈래 합, `noteTotal` = 필기 수. 진행 줄은 그대로(필기는 쓸 때 색인).
- `BodyMatchesSection`은 Task 19까지 `kind !== 'note'`만 그리고 개수는 `total − noteTotal`을 쓴다(P-3).

**시험** (명세 20.1 "검색" 줄 전부 — 아래는 더하는 것)
| 시험 | 사례 → 기대 |
|---|---|
| `note-search.test.ts` | 두 낱말이 같은 자료의 다른 필기에 하나씩 → 없음(양성 대조: 한 필기에 둘); 휴지통 자료 · 지운 필기 → 없음; 2글자 훑기 |
| `MX/search.test.ts` | 21개 → 20행 + `total` 21 · `noteTotal`; PDF 섞임 차례(2쪽 쪽 행 → 2쪽 필기 → 5쪽 쪽 행); 시간 자료는 시각 순 |
| `note-search.perf.test.ts`(P-18) | 필기 글 20,000에서 `noteItemIds` 3글자 두 낱말 중앙값 ≤ 600ms; 필기 1,000개 자료의 `noteMatches` ≤ 200ms |

**게이트 spec**: `E/body-search.spec.ts` · `E/search.spec.ts` · `E/organize-search.spec.ts` · `E/inspector.spec.ts` · 투어의 검색 장면(글 단언).

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 구현 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(search): the body search reads what the user wrote in annotations — every word in one annotation, two-letter words scanned, trashed items and deleted notes left out — and an item's matches carry note rows in reading order (drawn later)`.

---

### Task 8: 렌더러 필기 저장소 · 저장 줄 · 되돌리기 (논리)

**Files:**
- Create: `RA/saveQueue.ts`, `RA/undo.ts`, `RA/annotationStore.ts`(+ 옆의 `*.test.ts` 셋). 화면은 없다.

**Interfaces:** Consumes: Task 3, Task 6의 `window.learn.annotations` · `annotations:changed`, `libraryChanged`(P-5). Produces:
```ts
// RA/saveQueue.ts
export type PendingOp =
  | { kind: 'create'; record: AnnotationRecord; image?: ImageInput }
  | { kind: 'update'; id: string; color?: AnnotationColor; body?: AnnotationBodies[AnnotationType] }
  | { kind: 'delete' | 'restore'; id: string };
export function mergePending(pending: readonly PendingOp[], next: PendingOp): PendingOp[];
export function toWireOps(pending: readonly PendingOp[], versionOf: (id: string) => number): AnnotationOp[];
// RA/undo.ts
export interface UndoStep { forward: PendingOp[]; inverse: PendingOp[]; focus: { id: string; pageIndex: number | null; atMs: number | null }; key?: string }
export interface UndoStacks { undo: UndoStep[]; redo: UndoStep[] }
export const EMPTY_STACKS: UndoStacks;
export function pushStep(s: UndoStacks, step: UndoStep, depth?: number): UndoStacks;   // a step with the top's key merges into it; clears redo
export function popUndo(s: UndoStacks): { stacks: UndoStacks; step: UndoStep } | null;
export function popRedo(s: UndoStacks): { stacks: UndoStacks; step: UndoStep } | null;
export function inverseOf(op: PendingOp, before: AnnotationRecord | undefined): PendingOp;
// RA/annotationStore.ts
export interface SaveState { state: 'idle' | 'saving' | 'saved' | 'failed'; since: number; savedAt: string | null; code: ErrorCode | null; unsaved: number; touched: boolean }
export interface ItemAnnotations { itemId: string; loaded: boolean; records: Map<string, AnnotationRecord>; stash: Map<string, AnnotationRecord>; cards: CardRecord[];
  byPage: Map<number, string[]>; byTime: string[]; pending: PendingOp[]; inFlight: PendingOp[]; stacks: UndoStacks; save: SaveState; failures: number }
export type AnnotationNotice = 'reloaded' | 'limit';
export interface AnnotationsDeps { list(itemId: string): Promise<AnnotationsList>; apply(input: AnnotationsApplyInput): Promise<AnnotationsApplied>; newId(): string;
  nowIso(): string; nowMs(): number; setTimer(fn: () => void, ms: number): unknown; clearTimer(t: unknown): void; notice(itemId: string, n: AnnotationNotice): void }
export interface AnnotationsState {
  items: Record<string, ItemAnnotations>;
  load(itemId: string): Promise<void>;  drop(itemId: string): void;
  act(itemId: string, forward: PendingOp[], opts: { when: 'now' | 'debounce'; undo: boolean; focus: UndoStep['focus']; key?: string; inverse?: PendingOp[] }): void;   // inverse: a step whose undo is not inverseOf(forward) — a long stroke's last update undoes as a delete
  undo(itemId: string): UndoStep['focus'] | null;  redo(itemId: string): UndoStep['focus'] | null;
  flushItem(itemId: string, timeoutMs?: number): Promise<'saved' | 'unsaved'>;  retry(itemId: string): void;  unsavedOps(itemId: string): AnnotationOp[];
}
export function createAnnotationsStore(deps: AnnotationsDeps): StoreApi<AnnotationsState>;
export const annotationsStore: StoreApi<AnnotationsState>;            // the window's (window.learn, crypto.randomUUID, toasts wired in Task 15)
export function useItemAnnotations<T>(itemId: string, select: (s: ItemAnnotations | undefined) => T): T;
```

**요구 사항** (명세 7.1 · 7.2 · 7.3의 렌더러 몫 · 7.4 · 7.5)
- `act`: 메모리를 먼저 바꾼다(create → `records`, delete → `records`에서 `stash`로, restore → 되돌림, update → 고침) → `byPage`(첫 쿼드 쪽) · `byTime`(`startMs` → `createdAt`)을 고친다 → `mergePending` → `undo`면 `pushStep`(거꾸로 연산은 `inverseOf`, 같은 `key`는 한 단계로 합침 — 판이 닫힐 때까지의 글 고침, 7.5). `touched = true`.
- 합치기(7.2): 만들기 + 고치기 → 마지막 내용의 만들기, 고치기 + 고치기 → 하나, 보내지 않은 만들기 + 지우기 → 둘 다 버림, 보내지 않은 지우기 + 되살리기 → 둘 다 버림.
- 보내기: `'now'`는 다음 마이크로태스크, `'debounce'`는 마지막 것에서 500ms. 자료마다 `inFlight` 하나 — 보내는 동안 쌓인 것은 끝난 뒤. 한 번에 500개까지, 넘으면 나눠 차례로. `operationId`는 보낼 때마다 새것, 판은 보낼 때 `versionOf`(직전 결과로 고친 판). 결과의 판으로 `records`를 고치고 `savedAt` = 끝난 시각.
- 실패: 첫 실패는 2,000ms 뒤 저절로 다시, 두 번째부터 `failed` + `code`, 저절로 보내지 않음(N16). `retry()`는 바로. `VERSION_CONFLICT` · `LIMIT_REACHED` → `pending` · `stacks`를 비우고 다시 읽고 `notice('reloaded' | 'limit')`. `unsaved` = `pending` · `inFlight`가 건드리는 필기 id 수.
- 되돌리기: 깊이 200, 새 동작이 다시 하기를 비움. `undo()`는 거꾸로 연산을 `'now'`로 보내고 그 단계의 `focus`를 돌려준다(그리로 가기 · 깜박임은 Task 9 · 10).
- `annotations:changed` → 그 자료가 읽혀 있으면 다시 읽기. `libraryChanged` purge → `drop`, restore → 다시 읽기(P-5).

**시험** (명세 20.1 "렌더러" 줄의 저장 줄 · 되돌리기 몫, 가짜 시계 `vi.useFakeTimers`)
| 시험 | 사례 → 기대 |
|---|---|
| `saveQueue.test.ts` | 합치기 넷; `toWireOps`의 판 |
| `annotationStore.test.ts` | 즉시 · 디바운스 500ms; 보내는 중 하나(둘째 `act`는 첫 호출 뒤); 501개 → 호출 둘; 실패 한 번 → 2초 뒤 성공; 두 번 → `failed`와 멈춤; `retry`; `VERSION_CONFLICT` → 다시 읽기 · 스택 비움 · `notice('reloaded')`; purge → `drop` |
| `undo.test.ts` | 만들기 · 고치기 · 지우기 · 색 · 여러 쪽 묶음의 되돌리기와 다시 하기; 깊이 201 → 200; 새 동작이 다시 하기를 비움; 같은 `key`의 글 고침 셋 → 한 단계; `inverse`가 있으면 그것 |

**게이트 spec**: 화면 무관 — `pnpm typecheck && pnpm test`.

- [ ] **Step 1**: 세 시험 파일 → 실패. **Step 2**: 구현 → 통과. **Step 3**: 작업마다 녹색. 커밋 `feat(annotations): the renderer's annotation store — memory first, a save line per item that merges, debounces and sends one call at a time, one silent retry then a failed state, a reload on a conflict, and an undo stack of 200 steps per item`.

---

### Task 9: ⌘Z / ⇧⌘Z · `annotate` 맥락과 맥락 필드 · 탭의 필기 상태

**Files:**
- Modify: `D/commands.ts`(`'edit.undo' | 'edit.redo'` · `MAIN_OWNED_COMMANDS` :817 · `CommandContext` :159에 `'annotate'` · `commandAvailable` :1248 · `CommandContextState` :820), `D/ipc.ts`(`commandContextInput` :142), `M/menu/app-menu.ts`(`registryItems` :156에 `groups?` · 편집 메뉴 :208), `M/index.ts`(`dispatchMenuCommand` :369), `R/commands/registry.ts`(처리기 · 맥락), `R/app/MainWindow.tsx`(맥락 보고 · `annotationUndo`), `R/viewers/readerScope.tsx`(`annotate`), `R/sheets/shortcuts.ts`(짝 줄), `R/strings/sheets.ts`(짝 이름).
- Create: `RA/annotateTab.ts`(+ test).

**Interfaces:** Consumes: Task 6(`ui.nativeEdit`), Task 8(`annotationsStore.undo/redo`). Produces:
```ts
// D/commands.ts
{ id: 'edit.undo', label: '실행 취소', accelerator: 'CmdOrCtrl+Z', menu: { menu: 'edit', group: 0, order: 1 }, contexts: ['app'], palette: false }
{ id: 'edit.redo', label: '실행 복귀', accelerator: 'Shift+CmdOrCtrl+Z', menu: { menu: 'edit', group: 0, order: 2 }, contexts: ['app'], palette: false }
export type CommandContext = 'app' | 'library' | 'viewer' | 'item' | 'collection' | 'tag' | 'trash' | 'session' | 'video' | 'annotate';
// CommandContextState += pdfAnnotatable?: boolean; annotationTool?: AnnotationTool; annotationSelected?: boolean; frameDrawing?: boolean   (P-8: no editableFocus)
// RA/annotateTab.ts — one per reader tab, never saved
export interface AnnotateTab { tool: AnnotationTool; selected: string | null; popover: string | null; frameDrawing: string | null /* the card drawn on */ }
export function createAnnotateTab(): StoreApi<AnnotateTab & { patch(p: Partial<AnnotateTab>): void }>;
export const useAnnotate: <T>(select: (s: AnnotateTab) => T) => T;     // readerScope's scopedHook, like useReader
// CommandEnv += annotationUndo(action: 'undo' | 'redo'): void
```

**요구 사항** (명세 7.6, P-7)
- 이름은 지금 메뉴의 것 그대로다(`mainStrings.menu.edit` — "실행 취소" · "실행 복귀"; 명세 7.6 "역할의 것 그대로" — P-26). 편집 메뉴 = `join(reg('edit', g => g === 0), [잘라내기 · 복사 · 붙이기 · 모두 선택 역할], reg('edit', g => g > 0))`.
- `dispatchMenuCommand`: `edit.undo/redo`이고 포커스 창이 주 창이 아니면 그 창의 `webContents.undo()/redo()`, 아니면 주 창에 `menuCommand`.
- 렌더러 처리기: `isEditing(document.activeElement)`(`keymap.ts:39`)이면 `api().ui.nativeEdit({ action })`, 아니면 `env.annotationUndo(action)` — 보이는 리더 탭의 자료 id로 `annotationsStore.undo/redo`, 돌려받은 `focus`가 지금 쪽 · 시각이 아니면 PDF는 `jumpToPage(pageIndex + 1)`, 시간은 `seekTo(atMs)`(깜박임은 Task 10). 단계가 없으면 아무것도 안 한다.
- `commandAvailable`의 맥락: `spec.contexts.includes('annotate') && ctx.view === 'viewer'`도 맞는다.
- 맥락 보고(MainWindow): `pdfAnnotatable` = `pdfOpen`이고 자료가 휴지통 밖, `annotationTool` · `annotationSelected`(= `selected !== null`) · `frameDrawing`(= `frameDrawing !== null`)은 보이는 탭의 `annotate`에서. 이 작업에서는 값이 늘 기본(`'select'` · 거짓)이다.
- ⌘/ 시트: 디자인 명세 7.4의 "⌘Z / ⇧⌘Z" 줄을 짝 줄(`pair('edit.undo', 'edit.redo', …)`, 이름 "실행 취소 / 실행 복귀")로 — 디자인 명세에 이미 있는 줄이라 목업 장면이 아니다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `app-menu.test.ts` | 편집 메뉴 = 실행 취소 · 실행 복귀(레지스트리 id) → 잘라내기 · 복사 · 붙이기 · 모두 선택 → 레지스트리 묶음 1–3; `undo` · `redo` 역할 없음 |
| `registry.test.ts` | 입력란 포커스 → `nativeEdit`; 아니면 `annotationUndo`; 단계 없음 → 아무것도 안 함 |
| `commands.test.ts` · `annotateTab.test.ts` · 시트 시험 | `annotate` 맥락은 리더에서만; `edit.*`는 `blocked`에서도 켜짐; 탭 상태 기본값; ⌘/ 짝 줄 "실행 취소 / 실행 복귀" |

**게이트 spec**: `E/platform.spec.ts`(:322 편집 메뉴 — 레지스트리 항목으로 기대를 고침), `E/menus.spec.ts`, `E/keyboard.spec.ts`, `E/ime.spec.ts`와 `E/inspector-edit.spec.ts`(글 칸의 ⌘Z가 **한 번만** 되돌림 — 두 번 고친 뒤 ⌘Z 한 번이면 첫 고침이 남음, Linux), `E/settings.spec.ts`(설정 창 글 칸의 ⌘Z), `E/sheets.spec.ts`(⌘/ 짝 줄), `E/commands-coverage.spec.ts`(새 `M9A_COMMANDS = ['edit.undo', 'edit.redo']` — 메뉴 고리에서 실행), 투어의 ⌘/ 장면(글 단언 · PNG는 P-19), `V/menus.evidence.ts`.

- [ ] **Step 1**: 시험 → 실패. **Step 2**: 구현 → 통과. **Step 3**: 게이트 spec. **Step 4**: 작업마다 녹색. 커밋 `feat(commands): ⌘Z and ⇧⌘Z become main-owned registry commands — a text field undoes as before, anything else undoes the shown item's annotations; the annotate context, its four context fields and each tab's annotation state`.

---

### Task 10: PDF 필기 층 · 색 토큰 · 맞히기 · `__learnAnnotations` (목업 승인 뒤)

**Files:**
- Create: `RP/annotationLayer.ts`(+ test), `RA/hitTest.ts`(+ test), `RP/annotationProbe.ts`(e2e 전용 — `RP/anchorProbe.ts`처럼 `e2e=1`일 때 동적 import), `R/styles/screens/annotations.css`(`R/styles/index.ts`에 등록), `E/annotations.spec.ts`(층 몫).
- Modify: `RP/PdfDocumentView.tsx`(`markPage` :592가 필기 층도 짓는다, 저장소 구독), `RP/PdfReader.tsx`(탭이 열리면 `annotationsStore.load(item.id)`), `RP/readerStore.ts`(`PdfViewHandle.flashAnnotation`), `R/app/MainWindow.tsx`(`annotationUndo`의 깜박임), `R/design/color.ts`(`toOklch`), `R/design/tokens.ts`(`annotationInks` · `highlightAlpha.dark` 0.26 — P-22), `R/design/tokens.test.ts`, 생성 `tokens.css`(`pnpm tokens`).

**Interfaces:** Consumes: Task 3 · 8 · 9. Produces:
```ts
// RP/annotationLayer.ts
export interface LayerOptions { pageColor: 'original' | 'sepia' | 'dark'; selected: string | null; flash: ReadonlySet<string>; hidden: ReadonlySet<string> /* the eraser's, Task 14 */ }
/** The page's three layers from its records; `base` is the page's viewport at scale 1 in the current rotation (MarkViewport, attachedMark.ts:10). */
export function drawPageAnnotations(pageDiv: HTMLElement, records: readonly AnnotationRecord[], base: MarkViewport, opts: LayerOptions): void;
export function noteMarkCentre(anchor: PdfAnchor, base: MarkViewport, pageCss: { width: number; height: number }): [number, number];   // 4 px inside
// RA/hitTest.ts — the order of 4.3: mark → ink → underline · highlight
export function hitAnnotation(records: readonly AnnotationRecord[], at: { x: number; y: number }, tolPt: number, onMark: (id: string) => boolean): string | null;
// PdfViewHandle += flashAnnotation(id: string): void            (CITE_FLASH_MS, --accent-ring)
// R/design/tokens.ts
export const annotationInks: ReadonlyArray<{ position: 1|2|3|4|5|6|7|8; washDark: string; inkOriginal: string; inkSepia: string; inkDark: string }>;   // → --annot-{n}-…
// window.__learnAnnotations (e2e=1)
drawn(pageIndex: number): Array<{ id: string; type: AnnotationType; box: { left: number; top: number; right: number; bottom: number }; points?: Array<[number, number]>; mark?: [number, number] }>;
toPdf(pageIndex: number, x: number, y: number): [number, number];
state(itemId: string): { loaded: boolean; save: SaveState; undo: number; redo: number; tool: AnnotationTool; selected: string | null };
```

**요구 사항** (명세 4.1 · 4.2 · 4.3 · 3.2)
- 층 셋과 자리: `svg.learn-annot-wash`(`.canvasWrapper` 바로 뒤) → T1a · T1b 붙인 표시(`drawAttached`) → `svg.learn-annot-ink` → `.textLayer` → `div.learn-annot-marks`(표지만 `pointer-events: auto`). 두 SVG는 `viewBox = "0 0 W₁ H₁"`(배율 1 · 지금 회전의 뷰포트), `width/height: 100%`, `preserveAspectRatio="none"`, 점은 그 뷰포트의 `convertToViewportPoint`.
- 다시 짓기: `pagerender` · `pagerendered`(지금 `markPage`의 두 사건)와 그 쪽의 `byPage`가 바뀔 때만(쪽마다 배열 비교). 그린 적 없는 쪽 · 썸네일에는 그리지 않는다. 고른 필기와 깜박임은 `AnnotateTab.selected`와 `flashAnnotation`의 집합.
- 그림은 명세 4.2 그대로(하이라이트 다각형 · 밑줄 `max(0.75pt, 쿼드 높이 × 0.07)` · 펜 `path` round · 노트 표지 20 · 꼬리표 12 · 고리 1.5px `--accent`). 아이콘은 lucide 아이콘 모듈의 `__iconNode`로 `createElementNS`가 짓는다(`RP/regionMark.ts:34`의 꼴 — 그 판이 내보내지 않으면 경로 데이터를 `RA/iconPaths.ts`에 옮긴다, ISC). `innerHTML` 없음.
- 색(3.2): 원본 · 세피아 쪽의 면은 태그 색 · `multiply` · `.4`, 어둡게 쪽은 `--annot-{n}-wash-dark` · `normal` · `.26`. 선 · 펜 · 표지 테두리는 쪽 색의 `--annot-{n}-ink-<쪽 색>`. `annotationInks`는 `tagColors`의 hue · chroma에서 L만 옮겨 그 쪽 종이색 대비 3:1 이상이 되는 가장 밝은(어둡게는 가장 어두운) 값, `washDark`는 L 88%이고 색역 안으로 chroma를 줄인다.
- 맞히기(4.3): 선택 도구 · 왼쪽 단추 · 끈 거리 < 4px · 글 선택 없음일 때 쪽 div의 `pointerup`을 `convertToPdfPoint`로 바꿔 `hitAnnotation`(허용 = max(굵기/2, 6 CSS px를 pt로)) → `annotate.patch({ selected })`. 링크는 지금처럼 먼저 받는다. 판(6.5)은 Task 13.
- 되돌리기의 깜박임(7.5): `annotationUndo`가 그 쪽으로 간 뒤 `flashAnnotation(focus.id)`.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `annotationLayer.test.ts` | 쿼드 → 다각형 점; 밑줄 굵기; 펜 굵기 단계; 표지 4px 안쪽; 회전 90°의 꼬리표 모서리 |
| `hitTest.test.ts` · `tokens.test.ts` | 차례 · 허용 · 퇴화 쿼드 노트; 여덟 색 × 쪽 색 셋의 `-ink-*` ≥ 3:1, `-wash-dark` 색역 안, 표지 아이콘 ≥ 4.5:1(명세 20.1) |
| `E/annotations.spec.ts`(층) | 심은 필기가 그 쪽에(`drawn` 수); 쪽 색 셋에서 칠이 바뀜; 썸네일에 없음; 회전 · ⌘+ 뒤 `toPdf`로 되돌린 값이 저장 좌표와 ≤ 2pt(넓은 시험은 Task 20); 고른 필기의 고리 — 비평용 PNG(라이트 · 다크) |

**게이트 spec**: `E/annotations.spec.ts` · `E/reader-pdf.spec.ts` · `E/view-modes.spec.ts` · `E/tutor-basket.spec.ts`(붙인 표시가 그대로, 층 순서) · `E/tutor-paragraphs.spec.ts` · `E/tutor-region.spec.ts` · `E/anchors-spike.spec.ts` · `E/translation.spec.ts`(글 선택이 층을 지남) · `E/components.spec.ts`(토큰) · 투어 리더 장면(글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 층 · 맞히기 · 토큰 → 통과. **Step 2**: 연결과 E2E. **Step 3**: 작업마다 녹색. 커밋 `feat(reader): annotations drawn on the page — a wash and an ink layer in page points that follow a CSS zoom and rebuild on a redraw, note marks above the text, page-colour inks with 3:1 on every page, the hit order of a click, and the undo's flash`.

---

### Task 11: 도구 묶음 · 필기 색 ▾ · 필기 ▾ · 도구 키 · 커서 · 같은 키 후보 (목업 승인 뒤)

**Files:**
- Create: `RP/AnnotationTools.tsx`, `RA/ColorMenu.tsx`, `RP/AnnotationsMenu.tsx`("필기 ▾"), `RP/toolbarLadder.ts`(+ test), `R/strings/annotations.ts`(`t.annotations` — 명세 17절 표의 줄들, `strings/index.ts`에 등록).
- Modify: `D/commands.ts`(명령 여섯과 규칙), `R/commands/keymap.ts`(P-6), `R/commands/registry.ts`(처리기), `RP/PdfReader.tsx:331-347`(확대 묶음 뒤 빈 칸 다음 · 찾기 앞에 묶음, 사다리), `R/styles/screens/annotations.css`(커서 · 눌림), `R/sheets/shortcuts.ts`(`ORDER`에 `'annotate'`, 묶음 이름 "필기"), `R/strings/sheets.ts`, `R/strings/strings.test.ts`(`COMPOUNDS` — 명세 17절 끝의 열 가운데 M9a 아홉; 지금 문구에 그 낱말이 있으면 U+00A0로 묶는다).

**Interfaces:** Consumes: Task 9(`AnnotateTab`, 맥락 필드), Task 8(`act` — 색 바꾸기), 설정 `annotations.color` · `annotations.inkSize`. Produces:
```ts
// D/commands.ts — contexts ['annotate'], palette yes
{ id: 'annotate.highlight', label: '하이라이트', key: { code: 'KeyH' } }   { id: 'annotate.underline', label: '밑줄', key: { code: 'KeyU' } }
{ id: 'annotate.note', label: '노트', key: { code: 'KeyN' } }            { id: 'annotate.pen', label: '펜', key: { code: 'KeyP' } }
{ id: 'annotate.eraser', label: '지우개', key: { code: 'KeyE' } }        { id: 'annotate.select', label: '선택 도구', key: { code: 'Escape', yields: true } }
// RULES: highlight · underline · note = pdfAnnotatable; pen · eraser = pdfAnnotatable || frameDrawing;
//        select = frameDrawing || (pdfAnnotatable && (annotationTool !== 'select' || annotationSelected))
// R/commands/keymap.ts
export function keyCommands(e: KeyLike, editing: boolean, commands?: readonly CommandSpec[], owns?: (code: string) => boolean): CommandId[];   // registry order
export function keyCommand(e: KeyLike, editing: boolean, commands?: readonly CommandSpec[], owns?: (code: string) => boolean): CommandId | null;   // keyCommands(e, editing, commands, owns)[0] ?? null
// RP/toolbarLadder.ts
export function ladderStep(minContent: readonly [number, number, number, number], readerWidth: number): 0 | 1 | 2 | 3;   // widths at steps 0–3
```

**요구 사항** (명세 5.1 · 5.2 · 5.3 · 5.4)
- 묶음(5.1): 단추 28 `icon-btn` 다섯(`Highlighter` · `Underline` · `StickyNote` · `PenLine` · `Eraser`) + 필기 색 단추(`with-caret`: 색 점 + `ChevronDown`), `role="toolbar"` 이름 "필기 도구", 화살표로 단추 사이. 지금 도구는 `aria-pressed="true"` + `--fill-pressed`, 다시 누르면 선택. 탭마다 일시 상태(탭을 열면 선택). 여는 중 · 그릴 수 없음 · 암호 · 원본 없음 · 휴지통이면 묶음 전체 비활성(이유 "PDF를 여는 중입니다").
- 필기 색 ▾(5.2): 웹 팝업 폭 232, "필기 색" 8줄(점 + 이름, ✓) · 구분선 · "굵기" 셋(선 미리보기 1 · 2 · 4px, ✓). 고르면 설정을 쓴다. 필기가 골라져 있으면 그 색도 바꾼다(`act` update 하나 — 되돌리기 한 단계).
- 사다리(5.3): 리더 폭이 지금 단계 전의 도구 막대 min-content보다 좁으면 다음 단계 — ① 묶음 → "필기 ▾"(지금 도구 아이콘 + "필기" + ▾, 메뉴 = 도구 여섯 ✓ · 필기 색 ▸ · 굵기 ▸) · 저장 칩 → 아이콘만, ② 리더 < 480 → "/ N" 숨김(M7b), ③ 확대 − · + 숨김. min-content는 실행 중에 잰다(`ResizeObserver` — 가린 탭은 재지 않는다). 13 · 14 · 15pt에서 3단계 뒤 ≤ 440이 목표이고, 넘으면 `READER_CONTENT_MIN`(`R/shell/layout.ts:22`)을 잰 값(10 단위 올림)으로 올리고 보고서에 수치를 적는다(Task 22가 디자인 명세 2.5에).
- 키(5.4, P-6): `keyCommands`가 같은 코드의 명령을 레지스트리 순서로 모두 돌려주고 `useKeymap`이 `isCommandEnabled`인 첫 명령을 돌린다. 처리기는 도구를 `annotate.patch`로 바꾸고, `select`는 판 닫기 → 고른 것 풀기 → 선택 도구 → 그리기 끝내기 중 하나만(그리기 끝내기는 Task 18이 채운다). 선택이 있는 H · U · N은 Task 12 · 13.
- 커서(5.4): 하이라이트 · 밑줄 = `text`, 노트 · 펜 = `crosshair`, 지우개 = 지름 12px 원의 SVG `data:` 커서(앱 안, 외부 요청 없음).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `keymap.test.ts` | esc — 무대 → `video.exitFullScreen`, 그리기 중 → `annotate.select`, 둘 다 아니면 null; H가 입력란 · IME 조합에서 무시 |
| `toolbarLadder.test.ts` · `registry.test.ts` | 단계 경계값; 같은 도구 두 번 → 선택 |
| `E/annotations.spec.ts`(도구) · `E/tutor-layout.spec.ts` | 명세 20.2 첫 줄의 도구 다섯 · esc · 한글 입력 상태의 키 · 다시 누르면 선택 · 휴지통 · 암호에서 비활성; 사다리 13 · 14 · 15pt × 1440 · 1024 · 1000 · 960 넘침 없음 · min-content 기록 |

**게이트 spec**: `E/annotations.spec.ts` · `E/tutor-layout.spec.ts` · `E/reader-pdf.spec.ts` · `E/keyboard.spec.ts`(Tab 순서) · `E/ime.spec.ts` · `E/video.spec.ts` · `E/video-stage.spec.ts`(esc가 무대를 끝냄 — P-6) · `E/sheets.spec.ts`(⌘/ "필기" 묶음) · `E/palette.spec.ts`(PDF에서만 도구 명령) · `E/commands-coverage.spec.ts`(`M9A_COMMANDS`에 여섯 — PDF 탭에서 실행) · `E/platform.spec.ts`(메뉴 막대에 없음) · 투어 리더 도구 막대 장면(글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 명령 · 키맵 · 사다리 → 통과. **Step 2**: 묶음 · 색 메뉴 · "필기 ▾" · 커서와 E2E. **Step 3**: 작업마다 녹색. 커밋 `feat(reader): the annotation tools — five tools and a colour and pen-size menu in the PDF toolbar, H U N P E and esc in the annotate context, a toolbar that folds into 필기 ▾ on a narrow reader, the tools' cursors; a key shared by two commands runs the one available`.

---

### Task 12: 하이라이트 · 밑줄 · 본문 선택 메뉴 · 필기 메뉴 · ⌫ (목업 승인 뒤)

**Files:**
- Create: `RA/fromSelection.ts`(+ test).
- Modify: `RP/selectionAnchor.ts`(`selectionSpans` — P-14), `RP/PdfReader.tsx` · `RP/PdfDocumentView.tsx`(도구의 놓기 · 키보드 선택 300ms · `contextmenu`), `R/commands/focusOwnsKey.ts`(⌫ · Delete), `D/commands.ts`(명령 넷 · `CONTEXT_MENU_KINDS` :164), `D/submenus.ts`(`annotationColors` 원천), `D/ipc.ts`(`showContextMenuInput` :264), `M/menu/context-menu.ts` · `M/menu/context-entries.ts` · `M/menu/submenus.ts`(색 줄 — `dot-png.ts`, ✓), `R/commands/registry.ts`(처리기 · H · U의 N13), `R/strings/annotations.ts`.

**Interfaces:** Consumes: Task 8 · 10 · 11. Produces:
```ts
// RP/selectionAnchor.ts
export async function selectionSpans(o: { doc: PDFDocumentProxy; viewer: PDFViewer; revisionId: string; range: Range }): Promise<Array<{ pageIndex: number; anchor: PdfSpanAnchor; chars: number }>>;
// RA/fromSelection.ts
export function selectionStep(o: { itemId: string; spans: ReadonlyArray<{ pageIndex: number; anchor: PdfSpanAnchor }>; type: 'highlight' | 'underline'; color: AnnotationColor;
  newId(): string; now: string }): { forward: PendingOp[]; focus: UndoStep['focus']; skipped: number /* parts over 12,000 */ };
// D/commands.ts
{ id: 'annotate.highlightSelection', label: '하이라이트', submenu: 'annotationColors', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['pdfSelection'], group: 1, order: 1 } }
{ id: 'annotate.underlineSelection', label: '밑줄', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['pdfSelection'], group: 1, order: 2 } }
{ id: 'annotation.setColor', label: '색', submenu: 'annotationColors', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['annotation'], group: 1, order: 1 } }
{ id: 'annotation.delete', label: '필기 삭제', key: { code: 'Backspace', yields: true }, alsoKey: { code: 'Delete', yields: true }, contexts: ['annotate'], contextMenu: { kinds: ['annotation'], group: 2, order: 1 } }
// CONTEXT_MENU_KINDS += 'pdfSelection', 'annotation';  SubmenuSource += 'annotationColors' (menuBar false, contextKinds ['pdfSelection', 'annotation'])
// showContextMenuInput += { kind: 'pdfSelection', x, y } | { kind: 'annotation', annotationId: uuid, color: 1–8, type: AnnotationType, x, y }   (P-28)
// the colour row's value: CommandArgs.position (1–8), as tag.setColor
```

**요구 사항** (명세 5.5 · 6.1 · 6.6 · N13 · N14a)
- 하이라이트 · 밑줄 도구에서 글을 고르고 포인터를 떼면(키보드 선택은 300ms 뒤 — T1a 8.4) `selectionSpans` → `selectionStep` → `act(…, { when: 'now', undo: true })`, 선택을 푼다. 여러 쪽은 쪽마다 필기 하나 · 되돌리기 한 단계(N14a). 12,000자를 넘는 쪽 부분은 만들지 않고 토스트 "한 쪽에서 12,000자까지 하이라이트할 수 있습니다". 자료의 필기가 20,000개면 만들지 않고 토스트 "이 자료에는 필기를 더 남길 수 없습니다(2만 개까지)".
- 선택 도구에서 글을 고른 채 H · U(N13): 그 선택에 지금 색으로 한 번 긋고 도구는 그대로. 선택이 없으면 도구를 바꾼다(Task 11).
- 본문 선택 메뉴(5.5): 글 층에서 선택이 있는 채 오른쪽 클릭 → 렌더러가 `contextmenu`를 막고 `{ kind: 'pdfSelection' }`: 하이라이트 ▸(8색) · 밑줄 · — · 복사(`role: 'copy'`, 이름 `mainStrings.menu.edit.copy` — 지금 글 선택의 편집 메뉴와 같은 줄, P-27). "노트 추가"는 Task 13이 더한다.
- 필기 메뉴: 4.3의 맞히기가 맞은 곳에서 오른쪽 클릭 → 그 필기를 고르고 `{ kind: 'annotation', annotationId, color, type }`(렌더러 저장소의 값 — 막 만든 필기는 아직 커밋 전일 수 있다, P-28): 색 ▸(✓ 지금 색) · — · 필기 삭제 ⌫. "노트 편집"은 Task 13.
- ⌫ · Delete(입력란 밖): 고른 필기 지우기 — 한 단계, 확인 시트 · 실행 취소 토스트 없음(6.6). 키맵은 창의 캡처 단계라 포커스의 키를 먼저 가져간다 — `focusOwnsKey`(`R/commands/focusOwnsKey.ts`)가 ⌫ · Delete를 리더 무대 · 필기 칸 · 시간 메모 칸(`data-annotation-keys` 조상)과 문서 몸 **밖**에서는 포커스의 것으로 본다: 탭 줄의 탭 닫기(`R/shell/TabBar.tsx:138`)와 정보 칸의 태그 칩(`R/tags/chipKeys.ts:29`)이 그대로다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `fromSelection.test.ts` · `selectionAnchor.test.ts` | 두 쪽 → 필기 둘 · 단계 하나; 12,000자 넘는 부분 건너뜀; `selectionSpans`의 쪽 나누기 |
| `focusOwnsKey.test.ts` · `context-menu.test.ts` · `submenus.test.ts` | ⌫는 탭 · 태그 칩의 것, 무대에서는 명령의 것; 두 메뉴의 줄 · ✓ · 복사 역할; `submenuProblems` 빈 배열 |
| `E/annotations.spec.ts` | 명세 20.2의 선택 있는 H · U · 여러 쪽 하이라이트 둘(되돌리기 한 번에 둘) · 본문 선택 메뉴 · 필기 메뉴 · ⌫(`stubContextMenu`) |

**게이트 spec**: `E/annotations.spec.ts` · `E/selection-commands.spec.ts` · `E/translation.spec.ts`(선택 팝업) · `E/tutor-basket.spec.ts`(선택 바구니 — 하이라이트 도구가 붙이기를 막지 않음) · `E/menus.spec.ts` · `E/commands-coverage.spec.ts`(넷 — 맥락 메뉴 고리) · `E/keyboard.spec.ts` · `E/tabs.spec.ts`(⌫가 탭 줄 포커스에서는 탭 닫기 그대로 — 필기를 고른 채) · `E/tags.spec.ts` · `E/organize-inspector.spec.ts`(태그 칩의 ⌫).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: E2E. **Step 3**: 작업마다 녹색. 커밋 `feat(reader): highlight and underline a selection — a tool's release, H and U over a selection, one annotation per page under one undo step; the native selection and annotation menus with eight colours; ⌫ deletes the selected annotation`.

---

### Task 13: 필기 판 · 점 노트 · 선택의 N (목업 승인 뒤)

**Files:**
- Create: `RA/AnnotationPopover.tsx`, `RA/popoverPlace.ts`(+ test), `RA/drafts.ts`(+ test).
- Modify: `RP/PdfReader.tsx` · `RP/PdfDocumentView.tsx`(노트 도구의 누름 · 무대의 ↩), `D/commands.ts`(명령 둘), `M/menu/context-menu.ts`("노트 편집" · "메모 편집"의 이름), `R/commands/registry.ts`(N13의 N · 맞힌 필기를 누르면 판), `R/strings/annotations.ts`.

**Interfaces:** Consumes: Task 8 · 10 · 12. Produces:
```ts
{ id: 'annotate.noteSelection', label: '노트 추가', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['pdfSelection'], group: 1, order: 3 } }
{ id: 'annotation.edit', label: '노트 편집', palette: false, contexts: ['annotate'], contextMenu: { kinds: ['annotation'], group: 1, order: 2 } }   // main names it 메모 편집 for memo · frame
// RA/popoverPlace.ts
export function popoverPlace(box: { left: number; top: number; right: number; bottom: number }, room: { width: number; height: number }, size: { width: 280; height: number }): { left: number; top: number; flipped: boolean } | null;   // null: the annotation left the view
// RA/drafts.ts — N14
export type DraftEvent = { kind: 'text'; text: string } | { kind: 'close' };
export function draftStep(d: { id: string; saved: boolean; text: string }, e: DraftEvent): { op: PendingOp['kind'] | null; text: string };   // first non-empty → create; emptied + close → delete; empty draft + close → nothing
```

**요구 사항** (명세 6.2 · 6.5 · N14)
- 판(6.5): 필기의 화면 상자에 붙어 뜬다(아래 → 자리가 없으면 위, 폭 280, `--bg-raised` · e2, `--radius-lg`, 안쪽 12). 포커스를 가져가지 않고 Tab으로 들어간다(M7a 선택 팝업과 같은 규칙). 스크롤에 붙어 있고 필기가 화면 밖이면 닫힌다. 내용: 색 점 여덟(라디오 묶음 "필기 색", 화살표), 노트 칸(하이라이트 · 밑줄 자리표시 "노트 추가", 노트 종류는 "노트", 1–8줄로 자라는 글 영역, 4,000자, 3,800자부터 "3,800/4,000"), 삭제 단추 `Trash2` "필기 삭제". 펜 획은 색과 삭제만.
- 글 쓰기 → `act(…, { when: 'debounce', undo: true, key: 'pop:<id>:<여는 번호>' })` — 판을 닫을 때까지 한 단계. ↩ 줄바꿈, ⌘↩ · esc 닫기(쓴 글은 남음), 판 밖을 누르면 닫힘. 다른 탭으로 가면 고르기가 풀린다.
- 점 노트(6.2): 노트 도구에서 쪽을 누르면 그 점(`convertToPdfPoint` → `pointQuad`)에 초안 → 판이 열리고 노트 칸에 포커스. 무대 포커스의 ↩는 무대 가운데 쪽의 보이는 부분 가운데(T1b L11 꼴). 도구는 노트 그대로, esc가 선택으로.
- 빈 초안(N14 — `draftStep`): 초안은 메모리에만 있고 글이 처음 비지 않게 된 뒤 500ms에 만들기, 빈 채 닫히면 사라진다. 저장된 노트의 글을 모두 지우고 닫으면 지우기(되돌릴 수 있음).
- 선택이 있는 N(N13): 하이라이트 + 판 + 노트 칸 포커스. `annotate.noteSelection`이 같다. `annotation.edit`는 판을 열고 노트 칸에 포커스. 선택 도구에서 필기를 누르면(Task 10의 맞히기) 고르고 판을 연다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `popoverPlace.test.ts` · `drafts.test.ts` | 아래 · 위로 뒤집힘 · 화면 밖 → null; N14 넷 |
| `E/annotations.spec.ts` | 명세 20.2의 판(색 · 노트 · 삭제 · 위로 뒤집힘) · 점 노트(누름 · ↩ · 빈 초안 사라짐 · 글을 비우면 지움) · 선택 있는 N |
| `E/ime.spec.ts` | 판의 조합 중 ↩ · esc가 판을 닫지 않음 |

**게이트 spec**: `E/annotations.spec.ts` · `E/ime.spec.ts` · `E/keyboard.spec.ts`(판의 Tab) · `E/menus.spec.ts` · `E/commands-coverage.spec.ts`(둘) · `E/translation.spec.ts`(선택 팝업과 판이 겹치지 않음).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 판 · 점 노트와 E2E, 비평용 PNG(③). **Step 3**: 작업마다 녹색. 커밋 `feat(reader): the annotation pop-over — colours, a note that saves as it is typed, delete — notes on a point of the page by a click or ↩, an empty draft that is never saved, and N over a selection`.

---

### Task 14: 펜 · 지우개 · 긴 획 저장 (목업 승인 뒤)

**Files:**
- Create: `RP/penInput.ts`(+ test — 순수 부분), `RP/eraser.ts`(+ test).
- Modify: `RP/PdfDocumentView.tsx` · `RP/PdfReader.tsx`(펜 · 지우개 도구의 포인터 처리), `RP/annotationLayer.ts`(`hidden`), `RP/annotationProbe.ts`(`latency()`), `R/styles/screens/annotations.css`(`canvas.learn-annot-live`).

**Interfaces:** Consumes: Task 3(`simplifyPoints` · `roundPoints` · `inkQuad` · `distanceToPolyline` · `INK_SIZES`), Task 8(`act`의 `inverse`), Task 10. Produces:
```ts
// RP/penInput.ts
export interface PenSession { itemId: string; pageIndex: number; id: string; size: InkSize; color: AnnotationColor; started: number; created: boolean; points: number[] /* CSS px */ }
export function strokeBody(points: readonly number[], toPdf: (x: number, y: number) => number[], size: InkSize, pageBox: readonly [number, number, number, number]): { body: InkBody; quad: Quad };
export function attachPen(pageDiv: HTMLElement, deps: { itemId: string; pageIndex: number; viewport: () => MarkViewport & { convertToPdfPoint(x: number, y: number): number[] }; settings: () => { color: AnnotationColor; size: InkSize } }): () => void;
// RP/eraser.ts
export function eraseHits(records: readonly AnnotationRecord[], path: readonly number[] /* PDF pt */, tolPt: number): string[];   // ink only (N10)
// window.__learnAnnotations += latency(): Array<{ eventMs: number; frameMs: number }>    (명세 19 — Task 21이 읽음)
```

**요구 사항** (명세 6.3 · 6.4 · N10 · N15)
- 펜: 쪽 위 `pointerdown`(왼쪽 단추 · 펜 · 터치) → 포인터 잡기 → `pointermove`마다 `getCoalescedEvents()`의 점을 모아 `requestAnimationFrame`마다 쪽 크기 캔버스(`devicePixelRatio` 배)에 이어 그린다(메모리 반응). 시작한 쪽 상자 안으로 자른다. 굵기 · 색은 획을 시작할 때의 설정.
- 끝(`pointerup` · `pointercancel` · 4,000점 · 쪽 밖 2초): `strokeBody` — `convertToPdfPoint` → `simplifyPoints(0.2pt)` → `roundPoints(2)`, 점 하나는 같은 점 둘. 캔버스를 비우고 SVG에 그린다. 펜 점 합이 1,000,000을 넘으면 만들지 않고 토스트 "이 자료에는 펜 필기를 더 남길 수 없습니다".
- 긴 획(N15): 누른 지 500ms면 그때까지의 점으로 `act([create], { when: 'now', undo: false })`, 그 뒤 500ms마다 `act([update 점 전체], { when: 'now', undo: false })`, 뗄 때 마지막 update를 `undo: true, inverse: [{ kind: 'delete', id }]`로 — 되돌리기 한 단계. 500ms 전에 떼면 create 하나 · 한 단계.
- 지우개(N10): 누르고 끄는 동안 지나간 점에서 그 쪽 펜 획까지 거리 ≤ max(굵기/2, 6 CSS px를 pt로)인 획을 `hidden`에 넣어 바로 감추고, 떼면 감춘 획 모두를 지우기 연산 한 묶음(`act(deletes, { when: 'now', undo: true })`). 누르기만 해도 그 점의 획을 지운다. 하이라이트 · 밑줄 · 노트는 지우지 않는다.
- `latency()`: 점마다 `event.timeStamp`와 그 점을 그린 `requestAnimationFrame`의 시각(e2e 전용).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `penInput.test.ts` · `eraser.test.ts` | 직선 300점 → 2점; 점 하나 → 둘; 쪽 밖 자름; 소수 둘째 자리; 지우개는 펜만 · 허용 · 하이라이트 위를 지나도 남음 |
| `E/annotations.spec.ts` | 명세 20.2의 펜(점 하나 · 긴 획 · 쪽 밖 자름) · 지우개(끌기 한 번 = 한 단계; 하이라이트는 남음 — 양성 대조: 같은 끌기가 펜 획은 지움); 긴 획 1.2초 동안 훅 행의 점 수가 늘어남 |

**게이트 spec**: `E/annotations.spec.ts` · `E/reader-pdf.spec.ts`(끌기 · 스크롤) · `E/tutor-region.spec.ts`(영역 모드의 포인터와 겹치지 않음) · `E/translation.spec.ts` · `E/keyboard.spec.ts` · `E/view-modes.spec.ts`(가로 스크롤 · 펼침에서 쪽 좌표).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 연결과 E2E. **Step 3**: 작업마다 녹색. 커밋 `feat(reader): the pen and the eraser — strokes drawn on a live canvas each frame and saved in page points when the pen lifts, a long stroke saved every 500 ms and undone in one step, an eraser that takes whole pen strokes only`.

---

### Task 15: 저장 상태 칩 · 실패 판 · 끝낼 때와 탭 닫기 · 시트 문장 · AC06 (목업 승인 뒤)

**Files:**
- Create: `RA/SaveState.tsx`, `RA/saveView.ts`(+ test), `RA/flush.ts`(+ test), `R/sheets/UnsavedAnnotationsSheet.tsx`.
- Modify: `RP/PdfReader.tsx`(묶음 뒤 칩), `RV/VideoToolbar.tsx:10-19`(오른쪽 패널 토글 앞 칩 — 메모 단추는 Task 17), `RA/annotationStore.ts`(알림 → 토스트), `R/inspector/editGuard.ts:17-29`(`registerFlusher`), `M/edit-flush.ts`(`'unsaved'`와 시트), `D/sheets.ts`(시트 내용 · 결과), `R/commands/registry.ts`(`tab.close`가 먼저 보냄), 영구 삭제 시트 문장(`R/strings/sheets.ts:58-60`과 그 시트), 점검 시트(`R/sheets/LibraryCheckSheet.tsx:121-127`, `R/strings/check.ts:14`), `R/strings/annotations.ts`.
- 시험 spec: `E/annotation-save.spec.ts`(AC06 넷), `E/trash-data.spec.ts`, `E/recovery.spec.ts`.

**Interfaces:** Consumes: Task 5 · 6 · 8 · 14. Produces:
```ts
// RA/saveView.ts
export type ChipView = { kind: 'none' } | { kind: 'saving' } | { kind: 'saved'; at: string } | { kind: 'failed'; cause: SaveFailureCause };
export type SaveFailureCause = 'diskFull' | 'readOnly' | 'other';                                  // P-4
export function saveFailureCause(code: ErrorCode | null): SaveFailureCause;                         // DISK_FULL · PERMISSION_DENIED · else
export function chipView(save: SaveState, nowMs: number): ChipView;                                 // nothing until touched (N19); saving after 300 ms
// RA/flush.ts
export function flushAll(timeoutMs?: number): Promise<'saved' | 'clean' | 'unsaved'>;
export function unsavedSummary(): { count: number; items: Array<{ itemId: string; title: string }> };   // window.__learnUnsaved
export function exportUnsaved(itemId: string): Promise<'saved' | 'cancelled'>;                        // window.__learnExportUnsaved — one panel per item
// R/inspector/editGuard.ts
export function registerFlusher(fn: () => Promise<FlushResult>): () => void;    // the hook lives while one is registered; invalid > unsaved > saved > clean
// M/edit-flush.ts
export type FlushResult = 'saved' | 'clean' | 'invalid' | 'unsaved';
// D/sheets.ts: SheetPayload += { kind: 'unsavedAnnotations'; count: number };  SheetResult += { kind: 'unsavedAnnotations'; choice: 'quit' | 'cancel' | 'export' }
```

**요구 사항** (명세 7.4 · 7.7 · 7.8 · 14.3 · 14.4 · 17절)
- 칩(7.7): 상태 넷과 문구 · 툴팁은 명세 7.7 표 그대로(`Spinner` 12 · `Check` 12 · `CircleAlert` 12 `--danger-text`). 이 탭에서 처음 바꾼 뒤에만 서고 탭을 닫을 때까지 선다(N19). 300ms보다 짧은 저장은 바로 "저장됨"(깜박임 없음). `failed`로 바뀌는 순간 한 번 `aria-live="assertive"` "필기를 저장하지 못했습니다". 좁은 리더에서는 아이콘만(Task 11의 사다리).
- 실패 판(7.4 · 7.7): "저장하지 못함"을 누르면 칩 아래 팝오버(폭 320 — 포커스 이동, esc 닫기): 제목, 원인 한 줄(`saveFailureCause` → 17절의 세 문장), "저장하지 못한 필기 N개는 이 창을 닫기 전까지 남아 있습니다.", [임시 내보내기…] [다시 시도](기본). 다시 시도 → `retry`. 임시 내보내기 → `exportUnsaved`(명세 7.4의 JSON — `annotations:exportUnsaved`).
- 저장소 알림: `'reloaded'` → 토스트 "다른 곳에서 바뀐 필기를 다시 불러왔습니다", `'limit'` → "이 자료에는 필기를 더 남길 수 없습니다(2만 개까지)".
- 탭 닫기(7.8): `tab.close`가 그 자료의 `flushItem(itemId, 3000)`을 기다린 뒤 닫는다(실패해도 닫힘 — 보낼 것이 남은 저장소는 창에 남고, 남은 것이 없으면 `drop` — 7.1).
- 창 닫기 · 끝내기(7.8): `RA/flush.ts`가 `registerFlusher`로 모든 자료를 보내고 기다린다(2.5초 — main의 3초 안). 남으면 `'unsaved'` → main은 끝내기를 멈추고 `{ kind: 'unsavedAnnotations', count }` 시트(M6 시트 문법 — [끝내기](위험) · [취소](기본) · [임시 내보내기…], 문구 17절). 끝내기 → 놓아 줌, 취소 → 머묾, 임시 내보내기 → `__learnExportUnsaved`를 자료마다 부른 뒤 시트로 돌아옴. 정보 편집의 `'invalid'`가 함께 있으면 그것이 먼저다.
- 시트 문장(P-3 해제): 영구 삭제 시트가 `annotations`를 읽어 17절의 네 문장(0인 쪽은 뺌, 세션만이면 T1a 문장 그대로). 점검 시트의 줄 "자료 기록" → "자료와 필기", 글 "자료 N개의 정보·컬렉션·태그와 필기 M개가 그대로입니다."(M = 내용의 `annotations`).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `saveView.test.ts` · `flush.test.ts` · `editGuard.test.ts` · `edit-flush.test.ts` | 300ms 문턱 · 상태 넷 · 원인 셋; 모든 자료 보내기 · 2.5초; `invalid > unsaved > saved > clean`; `'unsaved'` → 시트 → 셋 |
| `E/annotation-save.spec.ts`(AC06) | 명세 20.2 그 줄 전부 — "저장됨" 뒤 SIGKILL(그 전에 훅 `version`) · 긴 획 도중 SIGKILL(1.2초 → 다시 실행하면 ≥ 1초의 점) · ⌘Z · ⇧⌘Z(만들기 · 고치기 · 지우기 · 색; 판의 글 칸은 글 — 양성 대조: 칸 밖은 필기) · 다시 실행 뒤 ⌘Z 없음(양성 대조: 전에는 됨) · `failAnnotationSaves({ n: 2, code: 'DISK_FULL' })` → 재시도 한 번 → 실패 판 → 다시 시도 → "저장됨" · 임시 내보내기 파일(`stubSaveDialog`) · 실패 중 끝내기 → 시트 → 취소 · 끝내기 |
| `E/trash-data.spec.ts` · `E/recovery.spec.ts` | 영구 삭제 시트의 필기 수 · 뒤에 남는 것 없음(훅 넷); "자료와 필기" 줄 |

**게이트 spec**: `E/annotation-save.spec.ts` · `E/trash-data.spec.ts` · `E/trash.spec.ts` · `E/recovery.spec.ts` · `E/sheets.spec.ts` · `E/inspector-edit.spec.ts`(편집 중 끝내기 — 차례) · `E/shell.spec.ts` · `E/tabs.spec.ts`(탭 닫기) · `E/hardening.spec.ts` · `E/tutor-layout.spec.ts`(칩의 폭) · `E/video.spec.ts` · 투어의 점검 · 영구 삭제 시트 장면(글 단언 "자료와 필기").

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 칩 · 판 · 시트와 E2E, 비평용 PNG(①의 칩 · ⑧). **Step 3**: 작업마다 녹색. 커밋 `feat(annotations): the save chip and its failure pop-over with a retry and a temporary export; closing a tab waits for its annotations and quitting with unsaved ones asks; the purge and check sheets count annotations; AC06 end to end`.

---

### Task 16: 필기 칸 · ⌥⌘4 (목업 승인 뒤)

**Files:**
- Create: `RA/NotesPane.tsx`, `RA/notesPaneRows.ts`(+ test).
- Modify: `D/commands.ts`(`READER_NAVS` :146 · `reader.showNotes`), `RP/ReaderSidebar.tsx:83-101`(세그먼트), `RP/readerStore.ts`(`PdfViewHandle.goToAnnotation`), `RP/PdfDocumentView.tsx`(그 처리), `R/commands/registry.ts`(처리기), `R/sheets/shortcuts.ts`(⌥⌘2 · ⌥⌘3 짝 줄과 ⌥⌘4), `R/strings/reader.ts`(`navLabel` "썸네일·목차·필기·세션"), `R/strings/annotations.ts`.
- 시험 spec: `E/notes-pane.spec.ts`(새).

**Interfaces:** Consumes: Task 3(`paneGroups`), 8, 10, 12, 13. Produces:
```ts
export const READER_NAVS = ['thumbnails', 'outline', 'notes', 'sessions'] as const;
{ id: 'reader.showNotes', label: '필기 보기', accelerator: 'Alt+CmdOrCtrl+4', menu: { menu: 'view', group: 2, order: 5.05 }, contexts: ['viewer'] }   // RULE: pdfOpen (Task 17 widens it)
// RP/readerStore.ts
PdfViewHandle += goToAnnotation(id: string): void;   // its page (a jump — history), the annotation a third down the stage, a 1.5 s flash, selected, no pop-over
// RA/notesPaneRows.ts
export interface PaneFilter { kind: 'all' | 'highlight' | 'underline' | 'note' | 'ink'; colors: ReadonlySet<AnnotationColor> }
export type PaneLine = { kind: 'head'; pageIndex: number } | { kind: 'row'; row: PaneRow; color: AnnotationColor; type: AnnotationType };
export function paneLines(records: readonly AnnotationRecord[], filter: PaneFilter): { lines: PaneLine[]; shown: number; total: number };
```

**요구 사항** (명세 8.1–8.4)
- 자리: 세그먼트 [썸네일 | 목차 | 필기 | 세션](N20), testid `reader-nav-notes`, 툴팁 "필기 보기 ⌥⌘4". `reader.showNotes`는 `reader.nav = 'notes'`.
- 머리(높이 32): 종류 ▾(웹 팝업 — 모든 종류 ✓ · — · 하이라이트 · 밑줄 · 노트 · 펜), 색 거름 점 여덟(14px, `aria-pressed`, 이름 "색으로 거르기" · 점 툴팁 색 이름), 오른쪽 끝 "필기 12개" / "5개 / 12개". 거름은 탭마다 일시 상태.
- 목록: 쪽 머리 "42쪽"(caption 600 3차색, 끈적임), 쪽 순서 · 읽는 순서, 쪽의 펜 획은 행 하나 "펜 필기 N획"(N9b). 행 = 왼쪽 3px 색 막대 · 종류 아이콘 14 · 글(하이라이트 · 밑줄: 인용 3줄 + 노트 4줄, 노트: 4줄, 펜: "펜 필기 N획"). 쪽 번호는 저장된 `pageIndex`에서. `text-wrap: pretty` 없음. `@tanstack/react-virtual`로 가상화, 바뀌면 커서 행을 id로 지킨다.
- 누름 · ↩: `goToAnnotation`(펜 묶음 행은 그 쪽의 획 모두를 깜박이고 고름). 키보드: `listbox`, ↑↓ · Home/End · PageUp/PageDown, ⌫(펜 묶음은 그 쪽의 획 모두를 한 단계로), 오른쪽 클릭 · ⇧F10 → `annotation` 메뉴.
- 빈 상태(8.4): "필기가 없습니다" + 안내, 거른 빈 "맞는 필기가 없습니다" + [거름 지우기], 휴지통 · 암호 · 그릴 수 없음은 `EMPTY`(:21) 그대로.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `notesPaneRows.test.ts` | 쪽 묶음 · 차례 · 펜 접기 · 거름 · "5개 / 12개" |
| `E/notes-pane.spec.ts` | 명세 20.2 그 줄 전부(필기 5,000 시드의 가상화 — `seedAnnotations`) |

**게이트 spec**: `E/notes-pane.spec.ts` · `E/platform.spec.ts`(보기 메뉴의 "필기 보기 ⌥⌘4") · `E/menus.spec.ts` · `E/commands-coverage.spec.ts` · `E/keyboard.spec.ts`(F6이 필기 칸에 닿음) · `E/sheets.spec.ts` · `E/palette.spec.ts` · `E/sidebar.spec.ts` · `E/reader-pdf.spec.ts` · `E/tutor.spec.ts` · `E/tutor-materials.spec.ts`(세그먼트 묶음 이름) · `E/position.spec.ts`(`reader.nav` 복원) · 투어 리더 장면(세그먼트 넷 — 글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 칸 · 세그먼트와 E2E, 비평용 PNG(④). **Step 3**: 작업마다 녹색. 커밋 `feat(reader): the notes pane — every annotation by page in reading order with a type and colour filter, one row for a page's pen strokes, a press that goes to the annotation and flashes it, ⌥⌘4`.
- 컨트롤러(P-20): 로컬 전체 E2E(`taskset -c 0-3`) 한 번 → Linux CI · Mac 단계 한도를 다시 셈 → Mac 중간 `e2e`.

---

### Task 17: 시간 메모 · 메모 칸 · 메모 점 · ⇧⌘M · AC05 (목업 승인 뒤)

**Files:**
- Create: `RV/MemosPane.tsx`, `RV/memoRows.ts`(+ test), `RV/MemoDots.tsx`, `RV/memoDots.ts`(+ test), `E/time-memos.spec.ts`.
- Modify: `D/commands.ts`(`VIDEO_NAVS` :149 · `video.addMemo` · `reader.showNotes`의 규칙과 `stateLabels`), `RP/ReaderSidebar.tsx:62-81`(세그먼트 셋), `RV/VideoToolbar.tsx`(자막 ▾ 다음 단추), `RV/Scrubber.tsx`(점 층 — 손잡이 아래), `RV/VideoReader.tsx`(탭이 열리면 `annotationsStore.load`), `R/commands/registry.ts`, `R/sheets/shortcuts.ts`(`TIME_NAV` — 대본 ⌥⌘3 · 시간 메모 ⌥⌘4 · 세션 ⌥⌘5), `R/strings/video.ts`(`navLabel` "대본·시간 메모·세션"), `R/strings/annotations.ts`.

**Interfaces:** Consumes: Task 3 · 8 · 12(`annotation` 메뉴) · 13(`draftStep`) · 16. Produces:
```ts
export const VIDEO_NAVS = ['transcript', 'memos', 'sessions'] as const;
{ id: 'video.addMemo', label: '현재 시간에 메모', accelerator: 'Shift+CmdOrCtrl+M', menu: { menu: 'edit', group: 3, order: 1 }, contexts: ['video'] }   // RULE videoOpen && videoStage !== true
// reader.showNotes: RULE (pdfOpen || videoOpen) && videoStage !== true; stateLabels { reader: { time: '시간 메모 보기' } }; in a time reader it sets video.nav = 'memos'
// RV/memoRows.ts
export type MemoLine = { kind: 'memo' | 'frame'; id: string; atMs: number; clock: string; color: AnnotationColor; text: string } | { kind: 'draft'; atMs: number; clock: string };
export function memoLines(records: readonly AnnotationRecord[], draft: { atMs: number } | null): MemoLine[];   // atMs → createdAt
// RV/memoDots.ts
export interface MemoDot { id: string; left: number /* 0–1 */; color: AnnotationColor; tip: string }
export function memoDots(records: readonly AnnotationRecord[], durationMs: number): MemoDot[];   // later on top; tip "18:20 · <첫 줄 40자>" · "18:20 · 정지 화면 · <글>"
```

**요구 사항** (명세 9.1–9.6 · N21 · N22 · N23)
- 단추(9.1): `MessageSquarePlus` 16 + "시간 메모", 툴팁 "현재 시간에 메모 ⇧⌘M", 동영상과 오디오 모두. ⇧⌘M · 단추: 사이드바가 접혀 있으면 펴고 `video.nav = 'memos'`, 지금 시각(`Math.round(currentTime × 1000)`)의 초안 행이 시간 순서 자리에 서고 그 글 칸에 포커스. 재생은 멈추지 않는다(N22).
- 빈 초안은 노트와 같다(`draftStep` — N14): 글이 비지 않으면 500ms 뒤 `memo` 만들기(앵커 = `{ kind: video|audio, revisionId, startMs = endMs = 초안의 시각 }`, 판본은 그 자료의 원본), 빈 채 포커스가 나가거나 esc → 사라짐. 같은 시각에 여럿 가능.
- 칸(9.4): 개수 줄 "메모 5개"(높이 28 — 대본 칸 검색 칸 자리). 행 = 시간(footnote 3차색 `tabular-nums`, `formatClock(atMs)` — 저장된 값) · 색 점 단추("메모 색", 8색 팝업 → update) · 글(paragraph 13/20, 6줄). 행 누름 · ↩ → `seekTo(atMs)`, 재생 상태 그대로. 글을 누르면 그 자리에서 고침(↩ 끝 · ⇧↩ 줄바꿈 · esc 고치기 전으로, 500ms 디바운스, 판 닫기까지 한 단계). `listbox` ↑↓ · Home/End · ↩ · ⌫, "메모 편집" 단추(Tab으로 닿음), `annotation` 메뉴(이름 "메모 편집"). 빈 상태 9.4 그대로 + [현재 시간에 메모]. 자막이 없어도 칸은 그대로.
- 점(9.5): 메모 · 카드마다 8px 점(트랙 가운데 위, 바탕색 1.5px 고리 + 0.5px 선, 필기 색), 손잡이가 점 위. 호버 600ms → 툴팁(포인터 아래 가장 위의 점), 누름 = 행 누름. 점은 탭 자리를 갖지 않는다.
- ⌥⌘4는 시간 리더에서 "시간 메모 보기". 무대 모드에서는 ⇧⌘M이 없다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `memoRows.test.ts` · `memoDots.test.ts` | 차례 · 같은 시각 · 초안 자리 · 한 시간 넘는 시계; 점 자리 · 겹침 차례 · 툴팁 글 |
| `E/time-memos.spec.ts` | 명세 20.2 그 줄 전부(카드 몫은 Task 18 — P-21) |
| G4 "a memo, a card and a dot seek within 500 ms" | 메모 · 점 누름 → `seeked` → `abs(currentTime × 1000 − atMs) ≤ 500`(`lecture-60s.mp4`, `videoReady`로 기다림 — 고정 대기 없음) |

**게이트 spec**: `E/time-memos.spec.ts` · `E/video.spec.ts` · `E/audio.spec.ts` · `E/video-stage.spec.ts`(무대에서 ⇧⌘M 없음 — 양성 대조: 무대 밖) · `E/subtitles.spec.ts`(세그먼트 묶음 이름) · `E/tutor-time.spec.ts`(`video.nav`) · `E/platform.spec.ts`(편집 묶음 3) · `E/menus.spec.ts` · `E/commands-coverage.spec.ts`(동영상 · 오디오 탭) · `E/keyboard.spec.ts`(도구 막대 Tab) · `E/sheets.spec.ts`(⌘/ 시간 리더) · `E/palette.spec.ts` · `E/ime.spec.ts`(메모 칸 조합) · 투어 영상 장면(글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 단추 · 칸 · 점과 E2E, 비평용 PNG(⑤). **Step 3**: 작업마다 녹색. 커밋 `feat(video): time memos — ⇧⌘M or the toolbar button opens a draft at the playhead that saves once it has words, a 시간 메모 pane between the transcript and the sessions, coloured dots on the scrubber, and a press that seeks within 500 ms`.

---

### Task 18: 정지 화면 카드 · 그리기 모드 · 겹침 · AC04 (목업 승인 뒤)

**Files:**
- Create: `RV/FrameDraw.tsx`, `RV/frameOverlay.ts`(+ test), `RV/FrameThumb.tsx`, `E/frame-cards.spec.ts`.
- Modify: `D/commands.ts`(`video.frameMemo`), `RV/VideoToolbar.tsx`(`Camera` 28), `RV/VideoReader.tsx:368-389`(무대 위 그리기 면 · 겹침), `RV/MemosPane.tsx`(카드 행), `RP/penInput.ts` · `RP/eraser.ts`(정지 화면 갈래 — 0–1 좌표), `RA/annotateTab.ts`(`frameDrawing`), `R/commands/registry.ts`(`annotate.select`의 그리기 끝내기 · `annotate.pen/eraser`의 그리기 갈래), `RP/annotationProbe.ts`(`framePaths()`), `F/generate.mjs`(픽스처 둘), `E/time-memos.spec.ts`(G4의 카드 — P-21).

**Interfaces:** Consumes: Task 3(`frameBox` · `toFrameShare` · `fromFrameShare` · `INK_SIZES.frameShare`), 8, 14, 17, M8b `captureFrame`(`RV/captureFrame.ts`), Task 6 `annotations.image`. Produces:
```ts
{ id: 'video.frameMemo', label: '정지 화면으로 메모', menu: { menu: 'edit', group: 3, order: 2 }, contexts: ['video'] }   // RULE videoOpen && audioOpen !== true && videoStage !== true && frameDrawing !== true
// RV/frameOverlay.ts
export function overlayCards(records: readonly AnnotationRecord[], o: { paused: boolean; timeMs: number; frameMs: number }): string[];   // paused and |t − atMs| ≤ one frame (N25)
export function strokePaths(strokes: readonly FrameStroke[], box: FrameBox): Array<{ d: string; width: number; color: AnnotationColor }>;
// window.__learnAnnotations += framePaths(): { box: FrameBox; strokes: Array<Array<[number, number]>> /* client px */ }
// fixtures: F/generated/wide-21x9.mp4 (testsrc2 2560×1080, 10 s), F/generated/portrait-9x16.mp4 (720×1280, 5 s) — the generator's `need` rule
```

**요구 사항** (명세 10.1–10.5 · N24 · N25 · N26)
- 만들기(10.2): 재생 중이면 멈춤 → `captureFrame`(긴 변 1280 · JPEG 0.85 → 0.70 → 실패) → 실패면 무대 위 한 줄 3초 "이 화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요."이고 아무것도 만들지 않음 → `act([create frame { text: '', strokes: [] }, image], { when: 'now', undo: true })`(앵커 `{ kind: 'video', revisionId, startMs = endMs = atMs, frame: { atMs, width: videoWidth, height: videoHeight } }`, 색 = 지금 필기 색) → 사이드바를 펴고 `video.nav = 'memos'`, 카드 행을 고르고 보이게 → 포커스는 무대에 남고 그리기 모드.
- 그리기 모드(10.3): 무대 맨 위 안쪽 막대(높이 40, 무대 모드 컨트롤 막대의 바탕): "정지 화면 · 18:20에 그리는 중" · 펜(P, 눌림) · 지우개(E) · 필기 색 단추(Task 11의 메뉴) · [메모 쓰기] · [완료](기본, esc). 그리는 면은 `frameBox(무대 상자, videoWidth × videoHeight)` 위의 캔버스 — 그 밖의 누름은 아무것도 안 함. 점은 `toFrameShare`(0–1, 소수 넷째). 펜 · 지우개 규칙은 Task 14와 같다(굵기 = `INK_SIZES.frameShare[size − 1]` × 상자 높이, 지우개 거리는 CSS px). 펜을 뗄 때 · 지우개를 뗄 때 카드 update 하나(한 단계), 500ms 긴 획 저장도 같다. ⌘Z는 그 카드의 획 하나를 되돌린다(문서 스택).
- 끝내기: [완료] · esc · 재생(스페이스 · K) · 시각 이동(J · L · ← · → · 스크러버 · 대본 · 메모) · 탭 바꾸기 · 무대 모드. **창 크기 바꾸기는 끝내지 않는다** — 상자를 다시 계산해 그 자리에 다시 그린다(AC04).
- 겹침(10.4 · N25): `overlayCards`의 카드 획을 프레임 상자 위에 `pointer-events: none` SVG로, 획은 `-ink-dark` 값 + 1px `oklch(0% 0 0 / .5)` 그림자(3.2). 창 크기 · letterbox가 바뀌면 다시 계산.
- 카드 행 · 썸네일(10.5): 112×63(16:9, `object-fit: contain`, 바탕 `--video-stage`, `--radius-sm`) 위에 그림의 내용 상자에 맞춘 SVG(`viewBox="0 0 1 1"`, `preserveAspectRatio="none"`). 그림은 React Query `['annotations', 'image', id]` → `blob:` 주소(내려 놓을 때 거둠). 빈 글은 자리표시 "메모 쓰기". 카드 누름 → 멈춘 채 그 시각 + 겹침.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `frameOverlay.test.ts` | 한 프레임 안팎 · 재생 중 없음 · 상자 → 경로 |
| `E/frame-cards.spec.ts`(AC04) | 명세 20.2 그 줄 전부 — 1440×900 → 1024×768 → 960×800, `wide-21x9.mp4` · `portrait-9x16.mp4`로 letterbox ↔ pillarbox, `framePaths`를 지금 상자로 되돌린 오차 ≤ 0.005, 썸네일 점 = 같은 좌표, `annotationImage()` sha = 캡처 |
| `E/time-memos.spec.ts` G4 | 카드 누름 → 멈춘 그 시각 ≤ 500ms(P-21) |

**게이트 spec**: `E/frame-cards.spec.ts` · `E/time-memos.spec.ts` · `E/tutor-frame.spec.ts`(`captureFrame`을 함께 씀) · `E/video.spec.ts` · `E/video-stage.spec.ts` · `E/audio.spec.ts`(카메라 단추 없음) · `E/platform.spec.ts`(편집 묶음 3) · `E/commands-coverage.spec.ts`(그리기 모드에서 P · E · esc) · `E/keyboard.spec.ts` · `E/sheets.spec.ts` · `E/smoke.spec.ts`(새 픽스처) · 투어 영상 장면(글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 픽스처 · 그리기 모드 · 겹침 · 썸네일과 E2E, 비평용 PNG(⑥). **Step 3**: 작업마다 녹색. 커밋 `feat(video): frame cards — the frame under the playhead kept as a card with its picture, drawn on in frame coordinates that stay on the subject through any letterbox, shown over the paused frame and on the card's thumbnail`.

---

### Task 19: 라이브러리 쪽 — 본문 일치의 필기 행 · 필기 내보내기 (목업 승인 뒤)

**Files:**
- Create: `L/notes-export.ts`(+ `packages/library/test/notes-export.test.ts`), `E/notes-export.spec.ts`.
- Modify: `R/inspector/BodyMatchesSection.tsx`(P-3 해제), `R/strings/inspector.ts`, `R/strings/library.ts:48`(`fulltextDescription`) · `:61`(결과 없음 덧붙임), `RP/readerStore.ts:87-94`(`PendingJump`), `RP/PdfReader.tsx` · `RV/VideoReader.tsx`(그 갈래를 받음), `D/commands.ts`(`item.exportNotes`), `D/ipc-channels.ts` · `D/ipc.ts`(`annotations.exportMarkdown`), `M/ipc/annotations.ts`, `M/ipc/library.ts`(`rememberExport` · `lastExportFolder` — P-15), `M/ipc/channel-kinds.ts`, `P/surface.ts` · `P/surfaces.test.ts`, `R/commands/registry.ts`, `E/body-search.spec.ts`.

**Interfaces:** Consumes: Task 4(`exportRows` · `image`), 6(`writeFileAtomic`), 7, 16(`goToAnnotation`), 17. Produces:
```ts
// L/notes-export.ts — pure
export function notesMarkdown(item: { title: string; type: 'pdf' | 'video' | 'audio'; authors: string | null; year: string | null }, rows: AnnotationsList,
  o: { exportedAt: string /* the shown local time */; imageDir: string; imageName(atMs: number): string }): string;
export function imageFileName(atMs: number): string;          // HH-MM-SS-mmm.jpg, MM-SS-mmm.jpg under an hour
export function escapeLine(line: string): string;             // 명세 12.2의 꺾기 규칙
// D/commands.ts
{ id: 'item.exportNotes', label: '필기 내보내기…', menu: { menu: 'file', group: 2, order: 2.5 }, contexts: ['item'], contextMenu: { kinds: ['item'], group: 2, order: 2.5 }, palette: true }
window.learn.annotations.exportMarkdown(input: { itemId: string }): Promise<Result<{ path: string } | null>>;
PendingJump += { kind: 'annotation'; annotationId: string };   // RP/readerStore.ts
```

**요구 사항** (명세 11.3 · 12 · P-15)
- 본문 일치(11.3): 필기 행 = `StickyNote` 12 + "42쪽 · 필기" / "18:20 · 메모" / "18:20 · 정지 화면"(저장된 `pageIndex` · `atMs`에서) + 조각. 머리 개수는 갈래를 합쳐 "쪽 3개 · 필기 2개" · "문장 3개 · 필기 1개"(0인 갈래는 빼고, `noteTotal`). 누름 · ↩ → `env.openAt(itemId, { kind: 'annotation', annotationId })` → PDF는 `goToAnnotation`, 시간은 멈춘 채 그 시각 + 시간 메모 칸의 그 행을 고름. 찾기 막대 · 대본 검색에는 질의를 넣지 않는다. PDF의 본문이 아직 색인 중이어도 필기 행은 보인다. 범위 ▾ 설명 "PDF 본문·자막·필기 포함", 결과 없음 덧붙임 "·PDF 본문·자막·필기".
- 명령(12.1): 파일 메뉴 묶음 2(사본 내보내기… 다음) · 자료 메뉴 묶음 2. 규칙: 대상 하나 · 휴지통 밖. 메뉴 막대의 판정은 선택 수로만 하고(종류를 모름 — P-29), 이미지 · 필기 없음은 처리기가 토스트 "내보낼 필기가 없습니다"로 답한다. 리더에서는 보이는 탭의 자료(사본 내보내기…와 같은 길). 그 자료의 보낼 필기를 먼저 `flushItem`.
- `annotations:exportMarkdown`: 필기 · 카드가 하나도 없으면 패널을 띄우지 않고 `NOT_FOUND`를 돌려주고, 렌더러가 토스트 "내보낼 필기가 없습니다"를 띄운다(12.1). 저장 패널(시트, 제목 "필기 내보내기", 기본 이름 "<제목> 필기.md" — `safeBaseName`, 기본 폴더 `lastExportFolder()` 또는 내려받기). 패널 **뒤에** 자료를 다시 읽고 휴지통이면 `NOT_FOUND`. 카드가 있으면 그림 폴더 "<제목> 필기 그림"(있으면 " 2", " 3"…)에 카드마다 DB의 JPEG. 쓰기는 `writeFileAtomic`(UTF-8 BOM 없음 · LF), 오류는 `exportError`. 성공 → `rememberExport(path)` → 토스트 "필기를 내보냈습니다" + [Finder에서 보기](`library:revealExport`). 실패 "필기를 내보내지 못했습니다" + 사본 내보내기의 원인 문구.
- 파일 모양은 명세 12.2 그대로(쪽 · 시각 순서는 `compareReading`, 색 이름 `TAG_COLORS.label`, "펜 필기 N획"은 쪽마다 묶음). 확인 문제 줄은 카드가 있을 때만(M9a에서는 늘 없음).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `notes-export.test.ts` · `notes-export.perf.test.ts` | 명세 20.1 "내보내기" 줄 전부; 원자적 쓰기(실패하면 대상 파일이 없음); 필기 2,000 · 카드 그림 50 ≤ 2초(P-18) |
| `M/ipc/annotations.test.ts` | 패널 뒤 휴지통 → `NOT_FOUND`; 그림 폴더 " 2"; 필기 없음 → 패널 없이 `NOT_FOUND` |
| `E/notes-export.spec.ts` · `E/body-search.spec.ts` | 명세 20.2의 두 줄 — PDF · 동영상 파일 글과 그림 sha · 필기 없음 토스트; 노트 글로 표에 · 필기 행 · 누르면 그 필기 · 지운 필기 · 휴지통 제외 · 영구 삭제 뒤 `annotationTexts` 0 |

**게이트 spec**: `E/notes-export.spec.ts` · `E/body-search.spec.ts` · `E/search.spec.ts` · `E/inspector.spec.ts` · `E/export.spec.ts`(사본 내보내기의 폴더 · 보기 그대로) · `E/platform.spec.ts`(파일 메뉴) · `E/menus.spec.ts`(자료 메뉴) · `E/library.spec.ts` · `E/commands-coverage.spec.ts` · `E/palette.spec.ts` · `E/tabs.spec.ts`(리더에서 열기) · 투어 라이브러리 장면(글 단언).

- [ ] **Step 1**: 단위 시험 → 실패 → 구현 → 통과. **Step 2**: 행 · 명령 · E2E, 비평용 PNG(⑦). **Step 3**: 작업마다 녹색. 커밋 `feat(library): body matches list the annotations whose words were found and open the reader on them; 필기 내보내기… writes an item's annotations as Markdown with a folder of frame pictures`.

---

### Task 20: P2 게이트 E2E · AC03 기하 · G7 키보드 여정 · 백업 줄 (목업 승인 뒤)

**Files:**
- Create: `E/p2-gate.spec.ts`(`E/p1-gate.spec.ts`의 틀), `E/annotations-geometry.spec.ts`(`E/anchors-spike.spec.ts`의 틀).
- Modify: `E/keyboard.spec.ts`, `E/backup.spec.ts`, `E/annotation-helpers.ts`.

**Interfaces:** Consumes: Task 6 훅 · 10 `__learnAnnotations` · 14–19 전부, T1b `E/tutor-helpers.ts`(`cuesInput` · 가짜 에이전트 `passages` 대본). Produces: 명세 20.3의 시험 이름 셋 — "P2 gate: annotate a PDF and a video, kill, relaunch, ask, jump, search, back up and restore", AC03 두 시험, "keyboard only: select, highlight, note, the notes pane, undo — axe at every stop". 첨부 `annotation-geometry.json`(확대 × 회전마다 최대 오차 pt).

**요구 사항** (명세 1.3 · 20.2 · 20.3)
- G1(`p2-gate.spec.ts`): 명세 1.3 G1 줄의 차례 그대로 — `paper-100.pdf`와 `lecture-60s.mp4` + `lecture-60s.ko.srt`를 가져옴 → PDF에 하이라이트 · 밑줄 · 노트 · 펜(UI로) → "저장됨" + 훅의 `version` → `hardKill` → 다시 실행 → 같은 탭 · 같은 쪽 · 같은 필기(id · 판 · 본문, `drawn` 수) → 동영상 0:12에서 정지 화면 카드 + 펜 화살표(정규화 점 셋) + 글, ⇧⌘M 메모 → "저장됨" → `hardKill` → 다시 실행 → 같은 시각 · 같은 카드 · 같은 획 → 0:12–0:20 문장을 붙여 질문(가짜 에이전트, T1b 바구니) → 시간 칩 → `seeked` 뒤 ≤ 500ms → 메모 누름 → 그 시각 → 노트 글로 라이브러리 검색 → 그 자료가 표에 → 백업 → 빈 폴더 복원 → 필기 · 카드 · 그림 수가 같다(훅 + `countsMatch`). 기다림은 모두 상태(Global Constraints 추가 줄).
- G2 AC03(`annotations-geometry.spec.ts`): 하이라이트 · 밑줄 · 점 노트 · 펜 획을 100% · 0°에서 만든 뒤 확대 50 · 100 · 200 · 400% × 회전 0 · 90 · 180 · 270°마다 `drawn` 상자 · 점 · 표지 가운데를 `toPdf`로 되돌려 저장 좌표와의 최대 오차 ≤ 2pt; 200% · 90°와 50% · 270°에서 그린 획의 저장 점이 기대 PDF 점과 ≤ 2pt; `korean.pdf` 한 줄. 표를 `annotation-geometry.json`으로 첨부.
- G7(`keyboard.spec.ts`): 키보드만으로 자료 열기 → 글 고르기(⇧ 화살표) → H → N과 ↩(판의 노트 칸) → 글 쓰기 → ⌥⌘4 → ↓ ↩로 그 필기 → ⌘Z, 새 상태마다 `expectNoSeriousA11y`(심각 이상 0).
- 백업(`backup.spec.ts` — AC15 방식 한 줄): 필기 · 그림 · 카드 · 제안 수가 백업 매니페스트와 복원한 라이브러리에서 같다(카드 · 제안은 0이어도 필드가 있음).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `E/p2-gate.spec.ts` | G1 — 위 차례가 끝까지 통과(Linux · Mac) |
| `E/annotations-geometry.spec.ts` | G2 — 16 조합의 최대 오차 ≤ 2pt, 다른 확대 · 회전에서 그린 획 ≤ 2pt, `annotation-geometry.json` 첨부 |
| `E/keyboard.spec.ts` · `E/backup.spec.ts` | G7 — 멈춤마다 axe 심각 0; 백업 · 복원의 수가 같음 |

**게이트 spec**: 위 넷 + `E/p1-gate.spec.ts`(같은 픽스처) · `E/restore.spec.ts`. 모두 `taskset -c 0-1`로 `--repeat-each=3` 한 번(R48류 — 명세 23절), 그리고 1024×768 한 번.

- [ ] **Step 1**: 네 시험을 쓴다(앞 작업들이 지은 동작이라 바로 통과해야 한다 — 실패는 결함이므로 고치는 커밋을 따로 한다). **Step 2**: `--repeat-each=3`. **Step 3**: 작업마다 녹색. 커밋 `test(p2): the P2 gate — a PDF and a video annotated, killed and relaunched, asked about, jumped to, searched, backed up and restored; AC03 at four zooms and four turns; the keyboard-only annotation journey with axe; backup counts with annotations`.

---

### Task 21: 증거 사진 `m9a-shots` · AC17 성능 증거 · 투어 · axe · 명령 원장 (목업 승인 뒤)

**Files:**
- Create: `V/m9a-shots.evidence.ts`, `V/annotation-perf.evidence.ts`.
- Modify: `V/search-perf.evidence.ts`(필기 글 시드), `V/budget.ts`(+ 줄), `.github/workflows/macos-evidence.yml`(suite 선택지 `m9a` · 시간 한도 주석), `.github/workflows/ci.yml`(한도 — 잰 시간으로), `scripts/evidence.sh`(usage · suite 확인), `README.md`(꼬리표), `E/visual/tour.ts` · `E/visual/tour.spec.ts`, `E/commands-coverage.spec.ts`, `E/a11y.ts`를 쓰는 새 상태 시험들.

**요구 사항** (명세 18 · 19 · 20.5)
- `V/m9a-shots.evidence.ts`(`V/t1b-shots.evidence.ts`의 틀 — `TAG = { tag: '@m9a' }`, `setTheme`, `shootBoth`, Mac `nativeWindowShot` + `pageShot`): 명세 18절 ①–⑨의 앱 상태를 라이트 · 다크로. Mac에서 Retina의 AC03 오차(`annotation-geometry` 사례 둘)와 실제 포인터의 펜 반응을 `record`로.
- `V/annotation-perf.evidence.ts`(`@perf` → `annotation-perf.json`): 명세 19절 표의 M9a 줄 전부 — AC17 두 줄(CDP `Input.dispatchMouseEvent` 16.7ms 간격, 획 20 × 300점, `paper-100.pdf` 3쪽, 창 1440×900; 반응 = `latency()`의 그린 프레임 시각 + 16.7 − 사건 시각; `big-1000.pdf` 추출 동시의 프레임 p95와 가장 긴 프레임 — `V/long-frames.ts`), 펜 뗌 → "저장됨", `apply` main 표지, `list` main + 렌더러, 200획 쪽 다시 짓기 · ⌘+ 중 프레임, 필기 칸 열기 · 스크롤, ⌘Z → 화면, ⇧⌘M → 초안 포커스, 정지 화면 → 그리기 준비, 메모 누름 → `seeked`. `budget.ts`는 2배를 넘을 때만 실패(판정은 기준 장비 — P6).
- `search-perf`: 필기 글 2만 시드로 `search:body` p95 ≤ 300ms(M7c 줄 그대로), 필기 1,000개 자료의 `search:matches` p95 ≤ 100ms.
- 투어: 18절 ①–⑨의 앱 장면, 라이트 · 다크(PNG는 P-19). 새 상태마다 axe(`expectNoSeriousA11y` — 심각 이상 0).
- 명령 원장: `M9A_COMMANDS` = 명세 15절의 M9a 줄 전부(`edit.undo` · `edit.redo` · `annotate.*` 여섯 · `annotate.*Selection` 셋 · `annotation.setColor` · `annotation.edit` · `annotation.delete` · `reader.showNotes` · `video.addMemo` · `video.frameMemo` · `item.exportNotes`), `COVERED_ELSEWHERE`에 M9a 명령이 남지 않음. PDF · 동영상 · 오디오 탭과 그리기 모드에서 실행.
- 워크플로 · `evidence.sh` · README의 세 파일(T1a 커밋 a93c2d4와 같은 꼴). 시간 한도 주석은 잰 Linux 시간으로 다시 셈한다.

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `V/annotation-perf.evidence.ts` · `V/budget.test.ts` | 19절 M9a 줄마다 값이 `annotation-perf.json`에, Linux CI는 2배 안 |
| `V/m9a-shots.evidence.ts` | ①–⑨ × 라이트 · 다크의 사진, Mac `record` 둘 |
| `E/commands-coverage.spec.ts` · 투어 | `M9A_COMMANDS` 전부 실행, `COVERED_ELSEWHERE`에 M9a 없음; 새 상태 axe 심각 0 |

**게이트 spec**: Linux 증거 config 전체(`playwright.evidence.config.ts`) · `E/visual/tour.spec.ts` · `E/commands-coverage.spec.ts` · `E/components.spec.ts`.

- [ ] **Step 1–3**: 쓰기 → Linux 증거 config로 통과 → 투어 장면(P-19). **Step 4**: 작업마다 녹색. 커밋 `test(evidence): m9a shots in light and dark (suite m9a) with Retina AC03 and the pen on Mac, the annotation budgets of spec 19 with AC17, note texts in the search budget, tour scenes and axe, the M9a command ledger`.

---

### Task 22: 마무리 — 데모 · 문서 · Mac `all` (목업 승인 뒤)

**Files:**
- Modify: 데모 `V/demo.evidence.ts`(M9a 장), `scripts/record-demo-linux.sh` · `scripts/finish-demo.sh`(녹화 이름 `m9a-demo`).
- Modify(명세 22절의 M9a 몫): `docs/design/design-spec.md`(1–9), `docs/decisions/0002-anchor-coordinates.md` · `0003-storage-layout.md` · `0005-commands-menus-shortcuts.md` · `0006-trash.md` · `0007-settings-and-preferences.md` · `0008-body-search.md` · `0009-anchor-hub-and-links.md`, `docs/spec-amendments.md`(새 19절 A), 명세 파일(P-25의 표시, 목업 승인 뒤 바뀐 문구), `docs/acceptance.md`, `docs/next-session.md`, `docs/mac-verification.md`. ADR-0010 · 0013의 줄은 M9b 몫이다(제안 · `get_notes`).

**요구 사항**
- 데모(명세 20.5, 3–4분): 논문 열기 → H로 하이라이트 · 노트 달기 → 펜으로 화살표 · 지우개 → ⌘Z · ⇧⌘Z → 회전 · 확대해도 그 자리 → 필기 칸에서 거르고 누르기 → 강의 영상 ⇧⌘M 메모 → 정지 화면 카드에 펜 → 창 크기를 바꿔도 그 자리 → 메모 점 누르기 → 강제 종료 · 다시 실행 → 그대로 → 라이브러리 검색으로 노트 찾기 → 필기 내보내기. 장 제목과 시각은 `demo-chapters.json`.
- ADR(명세 22절 그대로): 0002(점 노트의 퇴화 쿼드 · 펜 pt 점 + 상자 쿼드 · 정지 화면 0–1, `rect` 안 씀), 0003("스키마 v9" — N27b · N24), 0005(`edit.undo/redo`가 역할을 대신함 · P-7, 맥락 `annotate`, H U N P E ⌫, 같은 키 후보 P-6, `annotationColors`, `pdfSelection` · `annotation`), 0006(4절 3의 결정 — 자료별 · 필기만의 앵커 · 영구 삭제의 순서 · 다음 시작), 0007(`annotations.color` · `annotations.inkSize`, `reader.nav` · `video.nav`의 새 값), 0008(필기 글 색인 · `note` 행), 0009(6절 M9 줄 "채택", 4절 소비자에 `cards.anchor_id` · `message_proposals.anchor_id`).
- 디자인 명세(22절 1–9): 2.1 사이드바, 2.5(N18 — Task 11이 잰 값), 3.1 토큰, 6 부품, 7.3 메뉴, 7.4 키(⇧⌘Z의 이름 "실행 복귀" — P-26), 8.3 키보드 여정, 9 문체, 10.x 쿼리와 "M9" 줄.
- `spec-amendments.md` 19절 A: 위 디자인 명세 바뀜, 원본 명세 06의 JSON 전체 충실도 · 평탄화 PDF → M14(N28), AC05를 P2 게이트로(N39), 이 계획의 판정 P-4 · P-5 · P-8 · P-11 · P-17 · P-26 · P-27 · P-28 · P-29.
- `acceptance.md`(명세 20.3): AC03 · AC04 · AC05 · AC06 → 통과(근거 줄), AC17 → 부분(CI 값, 판정은 기준 장비 P6), AC15 · AC16 · AC18 · AC19에 M9a 근거, "M9a 완료 조건"과 "P2 게이트" 줄. `next-session.md`: "필기가 생기면" 두 줄을 닫고 "M9a 결과"(측정값 — 009 · `apply` · AC17 · 검색 · 내보내기, Mac 실행 id)와 "M9b 입력"(Task 11의 리더 최소 폭, 판본이 바뀔 때의 재앵커, P-19의 투어 PNG). `mac-verification.md` "M9a".
- 컨트롤러:
  1. CI 녹색 뒤 Mac `all`(최종 코드에서 두 번까지 — 중간 `e2e`는 세지 않음, P-20). 간헐 실패는 줄마다 적고 원인을 찾는다(`main.log` · `textState` — T1b PR #15).
  2. Mac PNG와 데모 프레임(라이트 · 다크)으로 opus 디자인 비평(blocker/major 0 — 명세 1.1).
  3. 브랜치 전체 검토(opus) → PR(본문 끝 Global Constraints의 두 줄) → 병합(소유자의 전권 위임). M9b는 그 뒤 같은 방식으로 시작한다(명세 2절).

**시험**
| 시험 | 사례 → 기대 |
|---|---|
| `V/demo.evidence.ts`(Linux) | 장 목록 차례대로 끝까지, `demo-chapters.json`의 장 수 = 위 차례 |
| 작업마다 녹색 | `pnpm typecheck && pnpm test`(목업 승인 뒤 바뀐 문구가 있으면 `strings.test.ts`) · E2E 전체 · 증거 config |

- [ ] **Step 1**: 데모 장. **Step 2**: 문서. **Step 3**: 작업마다 녹색. 커밋 `docs(m9a): ADRs 0002, 0003, 0005, 0006, 0007, 0008 and 0009; design spec, amendments §19 A, acceptance with the P2 gate, next session and Mac verification; the M9a demo chapters`.

---

## 자기 점검 (2026-12-02)

### 명세 대응표 — M9a의 일이 필요한 절 · 항목마다 그것을 짓는 작업

| 명세 | 작업 |
|---|---|
| 0 결정 — 범위 · PDF 필기 층 · 도구와 키 · 저장 규칙 · 필기 칸 · 시간 메모 · 정지 화면 카드 · 검색 · 데이터 · P2 게이트 · 목업 게이트 · 의존성 | 2–22 · 10 · 11 · 8 · 16 · 17 · 18 · 7 · 2 · 20 · 1 · Tech Stack |
| 0 결정 — 튜터 제안 카드 | M9b(N1 — 이 계획 밖, 009의 표 둘만 Task 2) |
| 0 컨트롤러 검토 — 나누기(N1) · ① 지우개는 펜 획만 · ② 메모 · 카드는 `annotations`의 종류 · ③ AC05 · ④ JSON 충실도 · 평탄화 PDF는 M14 · ⑤–⑦(M9b) | 작업 목록 · 14 · 3 · 17 · 20 · 22(amendments) · M9b |
| 1.1 완료 조건 — Linux CI · Mac `all` · 비평 라이트 · 다크 | 21 · 22(P-20) |
| 1.1 — P2 게이트 G1–G7 | 20(G1 · G2 · G7) · 18(G3) · 17 · 18(G4, P-21) · 15(G5) · 21(G6) |
| 1.1 — 008→009 실데이터 · 실패하면 v8 | 2 |
| 1.1 — 백업 · 복원의 수 · 영구 삭제 뒤 남는 것 없음 | 5 · 20 · 15(E2E) · 19(검색 색인) |
| 1.1 — 성능 예산 | 21(P-18의 단위 상한은 2 · 4 · 7 · 19) |
| 1.3 P2 게이트 정의 | 20(증명표 20.3) |
| 2 범위 · 하지 않는 것 · 순서 | Global Constraints, P-1 · P-2, 시작 전 |
| 3.1 종류 · `ANNOTATION_LIMITS` | 3(P-11) |
| 3.2 8색 · 토큰 | 10 |
| 3.3 굵기 · 설정 | 3 · 11 |
| 3.4 앵커(N5 · N11) | 3 · 4 |
| 3.5 연산(N6) | 3 · 4 · 8 |
| 4.1 · 4.2 층과 그림 | 10 |
| 4.3 맞히기 | 10 · 13 |
| 5.1 · 5.2 도구 묶음 · 필기 색 ▾ | 11 |
| 5.3 좁은 리더(N18) | 11(잰 값) · 22(디자인 명세 2.5) |
| 5.4 키(N13) | 9(맥락) · 11 · 12 · 13 |
| 5.5 메뉴 둘 | 12 · 13 |
| 6.1 하이라이트 · 밑줄(N14a) | 12(P-14) |
| 6.2 점 노트(N14) | 13 |
| 6.3 펜(N15) | 14 |
| 6.4 지우개(N10) | 14 |
| 6.5 판 | 13 |
| 6.6 지우기 | 12 · 13 |
| 7.1 · 7.2 렌더러 저장소 · 쓰는 때 | 8 |
| 7.3 main `apply` | 4 · 6 |
| 7.4 실패(N16) | 8 · 15(P-4) |
| 7.5 되돌리기(N17a) | 8 · 9 · 10(깜박임) |
| 7.6 ⌘Z(N17) | 9(P-7 · P-8) |
| 7.7 저장 상태 칩(N19) | 15 |
| 7.8 끝낼 때 · 닫을 때 | 15 |
| 8 필기 칸(N20 · N9b) | 16 |
| 9 시간 메모(N21 · N22 · N23) · 9.6 AC05 | 17 · 18(P-21) |
| 10 정지 화면 카드(N24 · N25 · N26) | 18 |
| 11.1 · 11.2 색인 · 질의(N27 · N27b) | 2 · 4 · 7 |
| 11.3 화면 | 19 |
| 12 필기 내보내기(N28b) | 19(P-15) |
| 13 [M9b] | 이 계획 밖 |
| 14.1 마이그레이션 009(N2 · N4) | 2 |
| 14.2 도메인과 저장소 | 3 · 4 · 5(`sweepDeleted`) |
| 14.3 휴지통 · 영구 삭제 · 시작 쓸기 | 5(P-9 · P-10) · 15(시트 문장) |
| 14.4 백업 · 복원 · 점검 | 5(P-16) · 15(점검 줄) · 20 |
| 14.5 설정 | 3 · 16 · 17 |
| 14.6 실데이터 · 시간 | 2 |
| 15 명령 · 메뉴 · 키 | 9 · 11 · 12 · 13 · 16 · 17 · 18 · 19 · 21(원장) |
| 16 IPC · 알림 · 시험 훅 | 6(P-5) · 19(`exportMarkdown`) · 10 · 14 · 18(렌더러 훅) |
| 17 화면 문구 · `COMPOUNDS` | 11(파일과 `COMPOUNDS`) · 12–19 |
| 18 목업 게이트 | 1 |
| 19 성능 예산 | 21 |
| 20.1 단위 | 2–19 각 작업의 시험 |
| 20.2 E2E | 6 · 10–20 |
| 20.3 P2 게이트 증명표 | 15 · 17 · 18 · 20 · 21 |
| 20.4 픽스처 | 18 |
| 20.5 로컬 · Mac · 데모 · 비평 | 검토 절차 · 16(중간) · 21 · 22 |
| 21 Global Constraints | 위 절 |
| 22 문서(M9a 몫) | 22(P-25) |
| 23 위험 | T1b 겹침 → P-2 · 시작 전, ⌘Z → 9(한 번만 되돌림 시험), AC17 → 14 · 21, 저배율 AC03 → 10 · 20, 사다리 → 11, 긴 획 → 14(N15), 외부 원본 → 22(`next-session.md`), 지우개 해석 → 14(맞히기 함수 하나), DB 크기 → 5(다음 시작에 지움), R48류 → Global Constraints · 20(`--repeat-each`) |

### 그 밖의 점검
- **명세 고침과 판정**: P-4(오류 코드 이름) · P-5(알림의 reason) · P-8(`editableFocus` 없음) · P-11(점 한도 16,000) · P-17(`purgeCount`의 모양) · P-26(⇧⌘Z의 이름) · P-27(복사 줄) · P-28(필기 메뉴의 입력) · P-29(메뉴 막대의 판정)가 명세 글을 바꾼다. Task 22가 `spec-amendments.md` 19절 A에 모으고 명세 본문에 표시한다(P-25).
- **문구 검사**(명세 17절 끝): `COMPOUNDS`에 M9a의 아홉 — "필기 색" · "필기 도구" · "필기 칸" · "시간 메모" · "정지 화면" · "확인 문제" · "임시 내보내기" · "필기 내보내기" · "펜 필기"(Task 11). "노트 제안"은 M9b. main의 한국어는 `M/strings.ts`에만(저장 패널 제목 둘 · 시트).
- **이름의 일관성**: 아래 이름이 만드는 작업과 쓰는 작업에서 같은지 확인했다.
  - `AnnotationType` · `AnnotationColor` · `InkSize` · `ANNOTATION_LIMITS` · `INK_SIZES` · `AnnotationBodies` · `InkBody` · `FrameStroke` · `AnnotationRecord` · `CardRecord` · `annotationShape` · `AnnotationOp` · `annotationOpSchema` · `searchTextOf` · `AnnotationsList` · `AnnotationsApplied` · `AnnotationImage` · `AnnotationsChanged`(3) → 4 · 5 · 6 · 7 · 8 · 10–19.
  - `simplifyPoints` · `roundPoints` · `inkQuad` · `pointQuad` · `distanceToPolyline` · `frameBox` · `FrameBox` · `toFrameShare` · `fromFrameShare`(3) → 10 · 13 · 14 · 18. `readingPlace` · `compareReading` · `paneGroups` · `PaneRow`(3) → 4(`exportRows`) · 16 · 19. `ANNOTATION_TOOLS` · `AnnotationTool`(3) → 9 · 11.
  - `AnnotationsRepository`(`list` · `apply` · `image` · `exportRows` · `sweepDeleted`) · `CheckedFrameImage` · `insertAnchor` · `anchorOfRow`(4 · 5) → 5 · 6 · 19. `LibraryContext.annotations`(5) → 6 · 7 · 19.
  - `purgeCount` → `{ sessions, annotations, items }` · `liveAnnotations` · `LibraryCheck.annotations` · `LibraryCheckPayload.annotations`(5) → 15.
  - `window.learn.annotations.list/apply/image/exportUnsaved` · `ui.nativeEdit` · `annotations:changed` · `VERSION_CONFLICT` · `LIMIT_REACHED` · 훅 `annotations` · `annotationImage` · `annotationTexts` · `cards` · `failAnnotationSaves` · `seedAnnotations` · `writeFileAtomic`(6) → 8 · 9 · 15 · 19 · 20. `exportMarkdown`(19) → 20.
  - `NoteMatch` · `BodyMatches.noteTotal` · `noteItemIds` · `noteLikeChunks` · `noteMatches`(7) → 19 · 21.
  - `PendingOp` · `mergePending` · `toWireOps` · `UndoStep` · `UndoStacks` · `inverseOf` · `SaveState` · `ItemAnnotations` · `annotationsStore` · `useItemAnnotations` · `act`(…`key` · `inverse`) · `undo` · `redo` · `flushItem` · `retry` · `unsavedOps`(8) → 9–19.
  - `edit.undo` · `edit.redo` · `AnnotateTab` · `useAnnotate` · `annotationUndo` · 맥락 필드 `pdfAnnotatable` · `annotationTool` · `annotationSelected` · `frameDrawing`(9) → 10–18.
  - `drawPageAnnotations` · `LayerOptions.hidden` · `hitAnnotation` · `flashAnnotation` · `annotationInks` · `__learnAnnotations.drawn/toPdf/state`(10) → 11–20. `latency`(14) → 21. `framePaths`(18) → 20 · 21.
  - `annotate.highlight/underline/note/pen/eraser/select` · `keyCommands` · `ladderStep` · `t.annotations`(11) → 12–19 · 21. `selectionSpans` · `selectionStep` · `annotate.highlightSelection/underlineSelection` · `annotation.setColor/delete` · `annotationColors`(12) → 13 · 16 · 17 · 21. `annotate.noteSelection` · `annotation.edit` · `draftStep` · `popoverPlace`(13) → 16 · 17 · 21.
  - `saveFailureCause` · `chipView` · `flushAll` · `registerFlusher` · `FlushResult 'unsaved'` · 시트 `unsavedAnnotations`(15) → 17 · 18 · 22. `READER_NAVS 'notes'` · `reader.showNotes` · `goToAnnotation` · `paneLines`(16) → 17 · 19 · 20. `VIDEO_NAVS 'memos'` · `video.addMemo` · `memoLines` · `memoDots`(17) → 18 · 20. `video.frameMemo` · `overlayCards` · `strokePaths`(18) → 20 · 21. `notesMarkdown` · `imageFileName` · `item.exportNotes` · `rememberExport` · `lastExportFolder` · `PendingJump.annotation`(19) → 20 · 22.
- **작업마다 녹색**: 공유 형식을 바꾸는 작업이 부르는 곳을 함께 고친다(`BodyMatches.noteTotal` → Task 7이 렌더러를, `FlushResult` → Task 15가 `editGuard`를, `ERROR_CODES` → Task 6). 렌더러는 그리기 전에 먼저 읽는다(P-3) — Task 2–9 사이에 화면 픽셀이 바뀌는 곳은 ⌘/ 시트의 "⌘Z / ⇧⌘Z" 짝 줄 하나이고, 그 줄은 디자인 명세 7.4에 이미 있다(P-7).
- **자리표시 없음**: 값은 표 · 코드로 두었다. 긴 고정 내용(009 SQL, 문구, 목업 장면, 성능 표, 내보내기 모양, 시험 목록)은 명세 절을 가리킨다(P-0). 리더 최소 폭(5.3)만 실측이 정하고, 그 규칙과 기록할 곳을 Task 11 · 22가 적었다.
- **범위**: 결정에 없던 것은 더하지 않았다. 판정이 더한 것(`keyCommands` · `registerFlusher` · `writeFileAtomic` · `rememberExport` · `liveAnnotations` · `annotateTab` · `BodyMatches.noteTotal`)은 모두 명세가 요구한 동작을 지키기 위한 것이다. 새 런타임 의존성은 없다.
