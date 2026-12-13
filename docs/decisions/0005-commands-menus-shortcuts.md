# ADR-0005: 명령·메뉴·단축키 — 단일 명령 레지스트리

- 상태: **채택** (2026-10-21, M3) · M2에서 골격, M3에서 가용성·메뉴 상태·팔레트·단축키 시트 연결 · M5: 하위 메뉴·체크·값·대상을 더함(1, 4절), 1–8 키(3절), 팔레트의 컬렉션(5절) · M9a: `edit.undo` · `edit.redo`, 맥락 `annotate`, 같은 키의 명령, 메뉴 종류 `pdfSelection` · `annotation`(3 · 4절) · M9b: `session.export`, 확인 문제 행의 필기 메뉴(3 · 4절) · 관련: `docs/design/design-spec.md` 7절, ADR-0004

## 맥락
메뉴 막대, ⌘K 팔레트, 컨텍스트 메뉴, 도구 막대 버튼, 단축키 도움말(⌘/)이 같은 명령을 각자 정의하면 레이블·단축키·활성 조건이 어긋나고, 핸들러 없는 "가짜 컨트롤"이 생긴다. 현재 앱은 Electron 기본 메뉴(⌘R 새로 고침, DevTools 노출)를 그대로 쓰고 단축키가 없다. 한국어 입력기(IME)는 한 글자 단축키와 충돌한다.

## 결정

### 1. 레지스트리
- `packages/domain/src/commands.ts`에 모든 명령을 데이터로 둔다(zod 없음, 순수 TS).
  ```ts
  type CommandContext = 'app' | 'library' | 'viewer' | 'item' | 'collection' | 'tag'; // item·collection·tag: 그 종류의 대상이 있어야 한다
  type MenuName = 'app' | 'file' | 'edit' | 'view' | 'go' | 'window' | 'help'; // app: macOS 앱 메뉴(그 밖에는 파일 끝)
  type ContextMenuKind = 'item' | 'collection' | 'tag' | 'column';
  interface CommandSpec {
    id: CommandId;               // 'file.importManaged', 'nav.back', 'item.relink' …
    label: string;               // 한국어, 메뉴 표기 그대로('파일 가져오기…')
    labelOff?: string;           // macOS 앱 이름(Finder)이 들어간 레이블의 Linux/Windows 판
    accelerator?: string;        // Electron 형식 'Alt+CmdOrCtrl+O' — 메뉴가 소유
    key?: KeySpec;               // { code: 'KeyJ', shift?, inText? } 한 글자 단축키 — 렌더러 키맵이 소유
    menu?: { menu: MenuName; group: number; order: number };
    contextMenu?: { kinds: readonly ContextMenuKind[]; group: number; order: number; onlyWhenAvailable?: boolean };
    contexts: CommandContext[];
    palette?: boolean;           // 기본: 대상 자료가 필요 없는 명령이면 true
    keywords?: readonly string[]; // 팔레트 검색어: 한국어 먼저(초성 검색), 영어는 습관용
    submenu?: 'collections' | 'tagColors' | 'sortColumns'; // 값 하위 메뉴: 줄마다 값(args)이 붙는 같은 명령
    paletteLabel?: string;       // 팔레트에서만 다른 이름('컬렉션 이름 바꾸기')
  }
  ```
- 값과 대상: `CommandArgs = { collectionId?; position?; column?; direction?; addSelection? }`, `CommandTarget = { itemIds?; collectionIds?; tagIds?; args? }`. 렌더러 처리기는 `(env, target: CommandTarget) => void`이고 메뉴 막대·팔레트·키맵·컨텍스트 메뉴가 같은 대상으로 부른다(`runPicked({ commandId, args }, env, target)`). `CommandTargetInfo`는 종류가 붙은 합집합(`item | collection | tag`)이라 자료 규칙은 자료 대상만 본다.
- 묶음 하위 메뉴: 명령 여럿을 한 하위 메뉴에 모으는 것은 별도 `SUBMENUS: SubmenuSpec[]`(`{ id; label; commands; menu?; contextMenu? }`, 첫 사용은 색 태그 `tag.color1`–`8`)다. 키맵·⌘/·팔레트가 명령마다 키를 알아야 해서 명령을 하나로 합치지 않는다. 처리기 없는 줄은 여전히 생길 수 없다(`submenuProblems`가 검사한다).
- 가용성은 `isCommandAvailable(id, ctx, targets)` 하나다. main(메뉴 막대·컨텍스트 메뉴)과 렌더러(팔레트·도구 막대·키맵)가 같은 함수를 쓴다. 렌더러는 핸들러 표(`COMMAND_HANDLERS`)만 갖는다.
- 단축키 도움말(⌘/), 팔레트 목록, 메뉴 막대, 컨텍스트 메뉴, 도구 막대 툴팁의 단축키 표기는 모두 레지스트리에서 생성한다.

### 2. 메뉴가 소유하는 단축키
- ⌘·⌃·⌥ 조합은 **네이티브 메뉴 막대**가 소유한다. 한국어 메뉴: Learn · 파일 · 편집 · 보기 · 이동 · 윈도우 · 도움말(macOS 한국어 표준 이름 '윈도우'). "다시 불러오기(⌘R)"는 없고, DevTools는 개발 빌드에서만.
- 메뉴 클릭(또는 가속기)은 main이 **항상 메인 창**의 렌더러로 `menu:command { id }`를 보낸다(설정·시트 창이 포커스를 가져도 같다. 메인 창이 포커스가 없으면 먼저 포커스한다). main 소유 명령(`MAIN_OWNED_COMMANDS`, M3 Task 10의 설정)은 렌더러로 보내지 않고 main이 직접 실행한다. 렌더러는 같은 조합을 `keydown`으로 다시 듣지 않는다(⌘K가 **정확히 1번** 처리됨을 E2E로 확인).
- 렌더러는 `CommandContextState`(`view`, `blocked`, M3 Task 10부터 `textSize`)를 바뀔 때마다 `ui:reportContext`로 보내고, main은 `availableMenuCommands(ctx)`로 활성 항목을 정한다. 메뉴는 시작할 때 한 번 만들고(플랫폼·레이블이 바뀔 때만 다시 만든다. 아직 그런 경우는 없다), 보고는 상황이 달라졌을 때만 각 레지스트리 항목과 숨은 짝의 `enabled`를 그 자리에서 바꾼다(`applyMenuEnabled`, 항목 id는 `menuItemIds`). 다시 만들지 않으므로 열린 메뉴가 닫히지 않고, 창마다 `setMenu`가 다시 돌지 않으며, ⌘+/− 같은 잦은 보고에도 가볍다. 메인 창 밖에서 온 보고는 무시한다. 첫 보고 전과 메인 창이 닫힌 뒤(또는 렌더러가 죽은 뒤)에는 레지스트리 항목이 모두 비활성이다. `MAIN_OWNED_COMMANDS`(설정)는 항상 활성.
- 표기: 기호 순서 ⌃⌥⇧⌘, 대화상자를 여는 항목은 "…", 위험 동작은 그룹 맨 아래. 키캡·한 줄 표기와 플랫폼 가속기는 `accelerator.ts`(`acceleratorKeys`·`acceleratorLabel`·`platformAccelerator`)가 만든다. ⌃⌘ 조합은 Linux/Windows에서 Ctrl+Shift가 되고, ⌘+에는 US 자판의 ⌘=를 받는 숨은 짝 항목이 있다.
- ⌘[/⌘]는 PDF 이동 기록(M7)이므로 M3의 라이브러리로 돌아가기는 ⌘1(첫 탭).

### 3. 렌더러 키맵(한 글자 단축키)
- 대상: 1–8(색 태그), J/K/L·스페이스·쉼표/마침표·C·M·F(영상), H/U/N/P/E(필기 도구, M9), 리더의 화살표·스페이스 스크롤.
- **무시 조건**: `event.isComposing` 또는 `keyCode === 229`(IME 조합 중), 포커스가 `input`·`textarea`·`[contenteditable]`·RAC 텍스트 필드, ⌘/⌃/⌥가 눌림(이건 메뉴 몫).
- 글자 키는 `event.key`가 아니라 **`event.code`**(물리 키, `KeyJ`)로 비교한다. 한국어 두벌식 상태에서 J는 `key: 'ㅓ'`지만 `code: 'KeyJ'`이므로 입력 소스와 무관하게 동작한다.
- 한 글자 단축키도 레지스트리의 `key`에서 오므로 도움말에 나온다.
- **1–8 (M5)**: `tag.color1`–`8`은 `key: { code: 'Digit1' }`…를 가진 레지스트리 명령이고 가속기를 갖지 않는다. 숫자 키패드의 `Numpad1`–`8`도 같은 키로 받는다. Linux·Windows 메뉴 막대의 "색 태그 ▸"는 "1"…"8"을 표시만 하고 등록하지 않는다(`registerAccelerator: false`) — 등록하면 글자 칸의 숫자 입력까지 메뉴가 가로챈다. macOS에서는 `registerAccelerator: false`가 듣지 않고, AppKit이 ⌘ 없는 키도 웹 보기보다 먼저 메인 메뉴에 주므로(Chromium `RenderWidgetHostViewCocoa`가 "메인 메뉴에 ⌘ 없는 키 등가를 두지 말라"고 가정한다) 메뉴 막대의 그 줄에는 숫자를 아예 두지 않는다. 컨텍스트 메뉴는 모든 플랫폼에서 숫자를 보이고, 팝업은 모달이라 렌더러가 키를 볼 수 없으므로 숫자로 고른 줄(`triggeredByAccelerator`)도 실행한다. 메뉴 막대의 숫자 줄을 가속기로 고른 것은 무시한다(키는 렌더러 키맵 몫). 자리에 태그가 없어도 명령은 돌고 처리기가 토스트로 말한다. 팔레트는 그 자리에 태그가 있을 때만 이 명령을 보이고(`paletteListed`), ⌘/ 시트는 "정리" 묶음에 한 줄 "1–8 · 색 태그 붙이기/떼기"로 접어 보인다.

- **영상 리더의 키(M8a)**: J / K / L · 스페이스 · ← / → · , / . · ⇧, / ⇧. · C · M · F · esc는 모두 위 규칙의 한 글자 키다. **메뉴 항목도 가속기도 없다**(J9): Electron 메뉴의 수식 키 없는 가속기는 입력란 안에서도 먼저 잡혀, 대본 검색에 K를 칠 수 없게 된다. 키는 렌더러 키맵만 처리하고 팔레트와 ⌘/ 시트에 키와 함께 보인다. 레지스트리가 이를 위해 얻은 것:
  - `CommandContext`에 `'video'`와 상황 필드 `videoOpen`(재생할 수 있는 영상 리더가 보임) · `videoCaptions`(트랙 있음) · `videoStage`(무대 모드) · `videoPlaying`, `videoCaptionsOn`, `videoMuted`. `commandAvailable`은 맥락 `video`를 `view === 'viewer'`일 때만 맥락 안으로 본다.
  - `KeySpec.yields?: true` — 포커스된 컨트롤이 그 키를 쓰면 키맵이 비킨다(스페이스·↩는 단추의 것, ←/→는 슬라이더의 것, esc는 열린 메뉴의 것). `KeySpec.noRepeat?: true` — 눌러 둔 K·스페이스·M·C·F는 한 번만 토글한다(`e.repeat` 무시, 건너뛰기 J/L/←/→는 반복한다). 한 글자 키는 팝업 메뉴가 열려 있는 동안 꺼진다(메뉴의 첫 글자 이동을 가로채지 않는다).
  - `CommandSpec.alsoKey` — 한 명령의 두 번째 키(재생의 K와 스페이스). 한 키는 한 명령에만 속하는 규칙은 `alsoKey`에도 같다.
  - `stateLabels.video` — 지금 누르면 할 동작으로 이름을 바꾸는 토글(재생/일시정지, 자막 켜기/끄기, 음소거/음소거 해제, 전체 화면으로 보기/끝내기). 중립 이름은 ⌘/ 시트와 키 표에 쓴다.
  - `video.exitFullScreen`(esc, 팔레트에 없음, 규칙 `videoStage`)은 명세 6.3의 esc를 위해 더한 열네 번째 `video.*` 명령이다(P-18).
- **⌘F는 `reader.find`가 아니라 `library.find`다**(P-19, J8): 라이브러리에서는 "빠른 검색", 리더에서는 "찾기"로 이름이 바뀌는 한 명령이고, 리더 종류가 찾는 곳을 정한다 — PDF 리더는 찾기 막대, 영상 리더는 대본 검색 칸(사이드바가 접혀 있으면 펴고, 자막이 있을 때만 켜진다: `videoOpen && videoCaptions`). 이미지 리더에서는 꺼져 있다. 명령 · 가속기 · 메뉴 항목은 하나 그대로다.
- **⌘/ 시트는 연 리더의 키만 싣는다**(M8a, 소유자 위임 판정): 영상 리더에서 연 시트는 PDF·이미지 전용 키를 빼고 "동영상" 묶음을 더하며, PDF·이미지 리더에서 연 시트는 동영상 묶음을 뺀다(여는 중·재생 불가·열기 실패의 영상은 PDF·이미지 시트다 — 알려진 모서리). 영상 시트는 1440×900에서 774 중 772 px이고(`natural ≤ 774` 단언) 라이브러리의 시트는 그대로다.

- **T1b: `tutor.attach` · `tutor.attachRegion` · `tutor.addMaterial`**(T1b 명세 3.6 · 12절):
  - **`tutor.attach`**(M8b의 `tutor.attachFrame`을 넓힘 — 레지스트리는 한 맥락에 같은 키의 명령 둘을 두지 않으므로 ⇧⌘A는 명령 하나이고, 무엇을 붙이는지는 맥락이 말한다): 이름 "붙이기", 편집 메뉴 묶음 2, ⇧⌘A. 맥락 필드 `attachTarget`(`'cues' | 'frame' | 'cueNow'`, 렌더러가 `ui:reportContext`로 보고 — 대본 목록에 포커스가 있거나 표시가 있으면 `cues`, 그 밖의 동영상이면 `frame`, 오디오이면 `cueNow`)가 상태 이름을 고른다(`stateLabels`: "문장 붙이기" · "지금 화면 붙이기" · "지금 문장 붙이기"). 규칙은 `attachTarget !== undefined && tutorConsented && tutorStreaming !== true && videoStage !== true`다. 오디오의 `cueNow`는 재생 위치의 지금 큐(자막을 보이든 감추든, 고른 트랙이 있어야 한다)를 가리킨다. PDF에는 `attachTarget`이 없다 — PDF 구간은 선택이 붙는다.
  - **`tutor.attachRegion`**(새): "영역 붙이기" ⌥⌘A, 편집 메뉴 묶음 2의 `tutor.attach` 다음. 규칙 `pdfOpen && tutorConsented && tutorStreaming !== true`. 맥락 필드 `regionMode`(영역 모드가 켜져 있으면 메뉴에 ✓)가 모드를 보고한다. ⌥⌘A는 레지스트리의 가속기 목록에 없던 키다. 영역 모드 안의 ↩ · esc는 레지스트리 밖의 패널 키다.
  - **`tutor.addMaterial`**(새): "자료 더하기…", 키 없음, 메뉴 없음 — 팔레트와 입력창 단추 · `@`로만 닿는다. 규칙은 시간 · PDF 리더 + 인스펙터가 튜터 모드 + 동의 + 답을 받는 중이 아님이다.
  - 패널 안의 키는 레지스트리 밖이다: `@` 고르기의 ↑↓ · ↩ · Tab · esc, 대본 칸의 ⇧↑/⇧↓ · ⇧-클릭. 같은 그림의 장부는 `T1B_COMMANDS = ['tutor.attachRegion', 'tutor.addMaterial']`과 `tutor.attach`의 세 상태이고 `commands-coverage.spec.ts`가 PDF · 동영상 · 오디오 탭에서 돈다. 팔레트의 "세션" 묶음은 명령이 아니다(ADR-0010 · T1b 명세 9절).
- **⇧⌘A와 시간 리더의 이름(M8b)**: `tutor.attachFrame`("지금 화면 붙이기", ⇧⌘A)은 레지스트리의 **편집 메뉴 항목**이다(찾기 묶음 다음 구분선 뒤). 한 글자 키는 입력창 안에서 쓰이지 않으므로(위 규칙) 질문을 쓰다가 붙이려면 ⌘ 조합이어야 하고, ⌘ 조합은 메뉴가 가진다 — 입력창에 포커스가 있어도 닿는다. 규칙은 `videoOpen && !audioOpen && !videoStage && tutorConsented && !tutorStreaming`이다(동영상만, 무대 모드에서는 꺼짐). `videoOpen`은 재생할 수 있는 시간 리더(동영상 · 오디오) 전체를 뜻하고 `audioOpen`이 오디오를 말한다 — 같은 `video.*` 키가 두 종류에서 하나의 명령이다. 오디오는 한 프레임 키와 F · esc에서 꺼진다(같은 규칙이 ⌘/ 시트에서도 그 줄을 뺀다). 패널과 사이드바의 명령(⌃⌘S · ⌥⌘I · ⌃⌘1 / ⌃⌘2 · ⌥⌘3 / ⌥⌘5, 팔레트에서만 도는 에이전트 고르기… · 새 세션 · 리더의 세션 이름 바꾸기)은 모두 무대 모드에서 꺼진다. 상태에 따라 이름이 바뀌는 명령은 `stateLabels`를 쓰고 시간 리더에서는 `stateLabels.reader.time`이 `reader.showOutline`을 "대본 보기"로 쓴다(PDF는 "목차 보기"). ⌘/ 시트의 영상 · 오디오 묶음은 재생 키, ⌘F, 영상만 ⇧⌘A를 싣고 패널 키는 앱 묶음에 선다(영상 772, 오디오 743, 774 안 — 디자인 명세 6 · 7.4).

- **M9a: 필기의 키**(M9 명세 5.4 · 7.6 · 15절, M9a 계획 P-6 · P-7 · P-8):
  - **`edit.undo` · `edit.redo`가 편집 메뉴의 역할을 대신한다**(명세 N17): 역할(`role: 'undo' / 'redo'`) 그대로는 Chromium이 글 입력란에만 보내 필기에 닿지 않는다. 이름 · 키 · 자리는 역할의 것 그대로다 — "실행 취소" ⌘Z · **"실행 복귀"** ⇧⌘Z(`mainStrings.menu.edit.redo` — macOS의 이름, 계획 P-26. 명세 15절 · 디자인 명세 7.4의 "다시 실행"을 고쳤다), 편집 메뉴 묶음 0. 둘은 `MAIN_OWNED_COMMANDS`라 늘 켜져 있고(main은 입력란의 되돌릴 수 있음을 모른다) 팔레트에는 없다(P-7). 처리: 주 창이 아닌 창(설정 · 시트)이 포커스면 main이 그 `webContents.undo()/redo()`, 아니면 주 창의 렌더러가 `document.activeElement`를 `isEditing`으로 보고 입력란 · 글 영역 · contenteditable이거나 팔레트가 열렸으면 `ui:nativeEdit`(글 되돌리기 그대로 — 사전 점검 R-X18), 아니면 보이는 리더 탭 자료의 필기 되돌리기다. 다른 렌더러 면이 키를 가진 동안(`env.modal`)은 필기를 건드리지 않는다. 맥락 필드 `editableFocus`는 두지 않았다 — 읽는 규칙이 없다(P-8). Windows의 Ctrl+Y는 입력란 밖에서 닿지 않는다(역할이 주던 것; Windows 전용 `alsoKey`로 나중에 — `next-session.md` "M9a에서 남은 것").
  - 새 맥락 `annotate`(PDF 리더와 정지 화면 그리기의 한 글자 키)와 상황 필드 `pdfAnnotatable`(그려진 PDF가 보이고 휴지통 · 암호 · 실패가 아님) · `annotationTool` · `annotationSelected` · `frameDrawing` · `notesShown`(리더에서 필기를 내보낼 수 있는 자료가 보임 — M9a Task 19 리뷰 I1).
  - **H U N P E · esc**(`annotate.highlight` · `.underline` · `.note` · `.pen` · `.eraser` · `.select`, 모두 `yields` · `noRepeat` — 누르고 있어도 도구가 깜박이지 않는다): 글을 고른 채 H · U는 그 선택에 바로 긋고 도구는 그대로다(명세 N13). 펜 · 지우개 · esc는 정지 화면 그리기에서도 받는다. **같은 키의 명령**(계획 P-6): `keyCommand`는 첫 일치만 보던 것을 `keyCommands`가 레지스트리 순서로 모두 돌려주고 `useKeymap`이 쓸 수 있는 첫 명령을 돌린다 — esc가 `video.exitFullScreen`과 `annotate.select` 둘이다. **esc와 포인터는 한 번에 한 모드의 것**(사전 점검 R-X22): 무대가 제 esc를 쓸 일(선택 팝업 · 찾기 막대)이 있는 동안 `annotate.select`는 꺼지고, T1b의 영역 모드와 필기 도구는 서로를 끈다(⌥⌘A가 도구를 선택으로, 도구를 고르면 영역 모드가 끝남). 영역 모드가 켜져 있으면 esc는 그 모드를 먼저 끝낸다(안내 막대가 esc를 약속한다 — Task 11 판정). 한 글자 키는 트리 행 · 목록 옵션의 타자 고르기(typeahead)에 비킨다(`focusOwnsKey` — 목차에서 "Part 3"을 치면 펜이 골라지던 것을 Task 11 부분 B가 고쳤다).
  - **⌫ · Delete**(`annotation.delete`, `alsoKey`): 고른 필기(필기 칸의 커서 행 포함)를 지운다. 탭 줄의 Delete(탭 닫기)와는 포커스 맥락이 다르다.
  - **무대의 키보드 고르기**(사전 점검 R-D21의 결과, Task 12 판정): 무대에 포커스가 있으면 ↩가 보이는 가운데에 가장 가까운 글 줄을 고르고, ⇧→ / ⇧←가 낱말, ⇧↓ / ⇧↑가 줄만큼 늘이며, esc가 푼다. 고른 것은 둘째 ↩(도구가 있으면 긋는다)나 esc까지 그대로 있고 300 ms 타이머로 필기가 되지 않는다. 이 키들은 레지스트리 밖(무대의 키)이고 ⌘/ 시트 줄이 없다 — 무대의 `aria-description`이 말한다.
  - **새 메뉴 항목**: `reader.showNotes` "필기 보기" ⌥⌘4(보기 묶음 2, 시간 리더에서는 `stateLabels.reader.time`으로 "시간 메모 보기", 무대 모드에서 꺼짐), `video.addMemo` "현재 시간에 메모" ⇧⌘M과 `video.frameMemo` "정지 화면으로 메모"(키 없음 — ⌥⌘M은 macOS의 "모두 최소화")는 편집 메뉴 새 묶음 3, `item.exportNotes` "필기 내보내기…"는 파일 묶음 2와 자료 컨텍스트 메뉴. 편집 메뉴는 레지스트리 묶음 0(실행 취소 · 실행 복귀) → 네이티브 잘라내기 · 복사 · 붙이기 · 모두 선택 → 레지스트리 묶음 1 이상(`registryItems(name, opts, groups?)`)이다.
  - **`item.exportNotes`의 대상**: 리더에는 자료 명령의 대상이 없었으므로 이 명령에만 **보이는 탭의 자료**를 대상으로 준다(`menuTarget`의 한 갈래 — 사전 점검 R-X33). 규칙은 대상 하나 · 휴지통 밖 · (라이브러리이거나 `notesShown`)이고 종류는 보지 않는다 — 메뉴 막대의 대상은 수에서 지은 것이라 종류가 없다(계획 P-29). 이미지 · 필기 없는 자료는 처리기가 토스트 "내보낼 필기가 없습니다"로 답한다. 원본이 없는 자료도 내보낸다(필기와 그림은 DB에 있다 — Task 19 리뷰 I2).
  - **⌘/ 시트**(사전 점검 R-X19 — 네 시트 모두 772를 지킨다, M8a의 "1440 × 900 Mac에 든다"): ⌘Z / ⇧⌘Z는 한 짝 줄(라이브러리 · PDF는 앱 묶음, 시간 시트는 재생 묶음의 ⇧⌘A 뒤), 도구는 PDF 시트의 리더 묶음에 한 줄 "H U N P E, esc"(`ANNOTATE_KEYS`), ⌘+ / ⌘− / ⌘0은 한 줄, ⌥⌘4는 ⌥⌘2 · ⌥⌘3과 한 줄(`moreKeys` — 범위 "⌥⌘ 2–4"로 그리고 "⌥⌘2 / ⌥⌘3 / ⌥⌘4"로 읽는다, ⌘1–8과 같은 그림. 시간 시트는 ⌥⌘3 · ⌥⌘4 · ⌥⌘5가 같은 꼴), ⇧⌘M은 ⇧⌘A 다음, ⌫는 줄이 없다.
- **M9b: 세션 내보내기와 확인 문제의 키**(M9 명세 13.5 · 13.8 · 13.11 · 15절, M9b 계획 P-13):
  - **`session.export`** "내보내기…"(팔레트 이름 "세션 내보내기…", 키 없음): 세션 컨텍스트 메뉴 묶음 1의 이름 바꾸기 다음(이름 바꾸기 · 내보내기… · — · 세션 삭제 ⌘⌫), 맥락 `viewer` · `session`. 규칙은 `session.rename`과 한 함수(`sessionCommand` — 세션 행이거나 튜터가 세션을 보일 때)라 둘이 어긋나지 않는다. 처리기의 대상은 행 · 포커스된 행 · 팔레트에서는 튜터가 보이는 세션이다. 장부 `M9B_COMMANDS = ['session.export']`를 `commands-coverage.spec.ts`가 실행한다.
  - 확인 문제 행의 ⌫는 `annotation.delete`가 `deleteCard` 연산으로 지우고 ⌘Z는 같은 `edit.undo`가 되살린다(N40 — 한 칸 안의 행이 둘 다 ⌫와 ⌘Z로 같게 움직인다). **받아들이기는 문서 되돌리기에 들지 않는다**(N37 — 튜터 패널의 동작이고 그 자료의 탭이 아닐 수 있다. ⌘Z는 리더의 필기를 되돌리고 받아들인 노트는 남는다).
  - 제안 카드의 고치기에서 ⌘↩(저장) · esc(취소)는 카드 안의 키다 — 레지스트리 밖이고 ⌘/ 시트 줄이 없으며 단추의 툴팁이 키를 말한다(`Button`의 `accelerator`). esc는 고치는 카드 안에 포커스가 있을 때만 창의 capture 단계에서 잡고, 튜터 패널의 esc 막기는 그 카드를 건너뛴다(대화상자 · 메뉴 · 리더는 포커스가 카드 밖이라 esc를 잃지 않는다). 새 레지스트리 키는 없다.

### 4. 컨텍스트 메뉴
- 네이티브 `Menu.popup`. 렌더러가 `learn.ui.showContextMenu({ kind, …대상, x, y })`를 호출 → main이 레지스트리에서 `contextMenu.kinds`에 그 종류가 있는 명령을 모아 `isCommandAvailable`로 활성 상태를 정해 메뉴를 만든다. 선택한 명령은 `ui:showContextMenu` invoke의 **반환값**(`{ commandId, args? } | null`)으로 돌아오고, 렌더러는 `runPicked`로 실행한다(main이 새 파일 상태로 이미 판정). 종류는 `item | collection | tag`(열 머리 메뉴는 자기 채널 `ui:showColumnMenu`)이고, 어느 명령도 올리지 않은 종류는 DB를 읽기 전에 null을 돌려준다. `onlyWhenAvailable` 명령(다시 연결…)은 쓸 수 없으면 빠진다. 오른쪽 클릭은 먼저 선택을 바꾼다(명세 7.1).
- **하위 메뉴·체크·값 (M5)**: 메뉴 줄은 레지스트리 명령 + 값에서만 나온다. 값 하위 메뉴(컬렉션에 추가 ▸, 색 지정 ▸, 정렬 기준 ▸)의 줄은 항목 id `cmd?k=v`, 묶음 하위 메뉴의 머리는 `submenu.<id>`이다. 체크 표시(`checkbox`·`radio`)와 줄 오른쪽 힌트("1"…"8"), 색 지정·색 태그 줄의 16px 색 점 이미지, 이름 속 `&`의 두 번 쓰기(Q-28)를 구성기(`M/menu/submenus.ts`)가 만든다. 자료 메뉴의 체크는 질의 한 번의 소속·붙임으로 계산하고, 1만 개 선택에서는 자료 전체 대신 판정에 쓰는 두 열만 읽는다(`targetFacts`, M5 Task 11).
- **메뉴 막대는 동적이다 (M5)**: 컬렉션 트리·색 태그·정렬 열은 main이 DB와 보고된 맥락(`CommandContextState`의 `scope`·`collectionCount`·`tagPositions`·`selectionTagPositions`·`sortColumn`·`sortDirection`·`columnsShown` …)에서 만든다. `libraryChanged`(`collections`·`tags`)와 맥락 변화에서 100ms 디바운스로 다시 만들고, 네이티브 메뉴가 열려 있는 동안(`nativeMenu { open }`)과 닫힌 뒤 100ms는 미룬다(열린 메뉴가 닫히지 않게). 활성 상태만 바뀌면 다시 만들지 않고 그 자리에서 `enabled`를 바꾼다. 메뉴 막대의 "컬렉션에 추가 ▸"에는 체크가 없다(main이 선택의 소속을 모른다). "색 태그 ▸"는 고른 자료가 모두 가진 색 태그에 체크한다 — 렌더러가 그 자리들을 비트 마스크 `selectionTagPositions`(0–255)로 보고하고, 마스크가 바뀔 때만 다시 만든다.
- **키보드로 열기 (M5)**: ⇧F10과 메뉴 키가 포커스된 표 행·트리 행·태그 칩 아래에 메뉴를 연다(`R/ui/contextMenuKey.ts`). 같은 키가 `keydown`과 `contextmenu`로 두 번 오므로 500ms 안의 둘째는 무시한다.
- **확인 시트 `ui:confirm` (M5)**: `{ message, detail?, confirm }` → boolean. 메인 창 전용이고 메인 창의 시트로 붙는 `dialog.showMessageBox`이며 단추는 [확인, 취소](기본 = 확인)다. 주의 아이콘은 `caution`일 때만이고(실행 취소가 있는 컬렉션 삭제는 앱 아이콘), 문구는 렌더러의 `strings/`가 만든다(조사 함수가 렌더러에 있다).
- **M9a의 두 종류**(M9 명세 5.5, 사전 점검 R-X24, 계획 P-27 · P-28): `CONTEXT_MENU_KINDS`에 `'pdfSelection'`(쪽 글 층에서 선택이 있는 채 오른쪽 클릭 — 하이라이트 ▸ · 밑줄 · 노트 추가 · — · 복사하기 ⌘C)과 `'annotation'`(필기 위 · 필기 칸 · 시간 메모 칸의 행 — 색 ▸ · 노트 편집 / 메모 편집 · — · 필기 삭제 ⌫). 두 종류는 main이 마지막 보고된 맥락이 아니라 **입력으로** 판정한다 — 렌더러가 필기를 고르자마자 메뉴를 묻기 때문이다(세션 종류의 `sessionFocused`가 앞선 예). `'annotation'`의 입력은 `{ annotationId, color, type, x, y }`이고(막 만든 필기는 아직 커밋 전일 수 있어 main이 DB에서 색 · 종류를 읽을 수 없다 — P-28) main은 zod로만 본다. 복사 줄은 글 선택의 편집 메뉴 줄 그대로(`mainStrings.menu.edit.copy` "복사하기", 역할 `copy` — P-27, 한 선택에 이름이 둘이 되지 않게). 색 ▸의 하위 메뉴 원천은 `annotationColors`(`SubmenuSource`, 메뉴 막대에는 없음, 색 태그와 같은 점 그림)다. 어느 메뉴인지는 **누르기 전의 선택**이 정한다(Mac Blink는 오른쪽 클릭 아래 낱말을 먼저 고른다 — Task 12 비평 판정), 그리고 darwin의 ctrl+클릭도 컨텍스트 누름이다(누름은 뗀 뒤 300 ms까지 살아 있다 — Task 12 고침 2회).
- **M9b: 확인 문제 행의 메뉴**(M9b 계획 P-13): `'annotation'` 종류의 입력을 넓혀 `type`에 `'card'`를 더하고 카드는 `color: null`이다 — main은 zod로만 보고(M9a P-28) 카드에는 "필기 삭제 ⌫" 한 줄만 둔다(색 ▸ · 노트 편집 줄 없음 — 저장한 확인 문제는 고치지 않는다, 13.8). 필기 칸 · 시간 메모 칸의 카드 행이 이 입력으로 메뉴를 열고(`NotesPane` · `MemosPane`), 그 줄과 ⌫는 `RA/selectedActions.ts`의 `deleteCard` 한 단계다(되돌리기 · 다시 하기가 리더를 그 쪽 · 그 시각으로 데려간다). 세션 종류의 메뉴는 이름 바꾸기 · 내보내기… · — · 세션 삭제다(`session-export.spec.ts`가 기록된 팝업의 줄을 본다).
- 입력란에는 별도의 편집 메뉴(잘라내기·복사·붙여넣기·모두 선택, 맞춤법 없음).
- 웹으로 그리는 팝업 메뉴는 내용 안의 팝업 버튼(확대 비율, 자막 선택)에만 쓰고, 항목은 역시 레지스트리 명령이다.

### 5. 팔레트(⌘K)
- 활성 명령(`inPalette`: `palette`가 없으면 대상 자료가 필요 없는 명령, 검색어는 `keywords`) + 자료·컬렉션 검색 결과를 한 목록에. 묶음 순서는 검색어와의 일치도(자료 → 컬렉션 → 명령이 기본, 명령 이름과 정확히 맞으면 명령이 위). 컬렉션 묶음(M5)은 최대 5개이고 순위는 질의의 모든 낱말이 이름에 맞는 것만 → 첫 낱말의 위치 → 경로 길이 → 이름이다. 오른쪽 보조 정보는 "<상위 이름> 안 · N개"(2차색, 상위 이름만 말줄임)이고 ↩는 그 컬렉션 보기로(`setScope`) 간다. 컬렉션 명령(새 하위·이름 바꾸기·가져오기·삭제)은 지금 보는 컬렉션이 대상이다. 자료 순위는 점수를 한 번 계산해 상위 5개만 고른다(글자 일치 > 초성 일치 > 다른 필드, 그다음 위치).
- 한국어: NFC 정규화 후 부분 일치 + 초성 일치(ㅅㅎ → 신호). 최근 실행·최근 연 자료에 가중치.
- ↩ 실행, ⌘↩ 새 탭에서 열기, esc 닫기. 열린 상태에서 메뉴 단축키는 팔레트를 닫고 실행한다.
- 팔레트 목록은 레지스트리를 그대로 따른다. 가져오기나 시트가 메인 창을 잡고 있는 동안(`blocked`)에는 그때도 실행할 수 있는 main 소유 명령(설정…)만 남고, 그 위에 까닭을 알리는 안내가 선택할 수 없는 머리로 붙는다. 남는 명령이 없으면 안내만 보인다.

### 6. 재지정
- 사용자 단축키 재지정은 P6. 그때 prefs에 덮어쓰기를 저장하고, 같은 맥락 안 충돌을 거부한다.

## 근거
- 하나의 원천이면 "메뉴에는 있는데 팔레트에는 없다", "툴팁 단축키가 실제와 다르다" 같은 불일치가 구조적으로 생기지 않는다(Codex/Linear식 명령 중심 UI).
- Mac에서 ⌘ 조합은 메뉴 막대가 처리하는 것이 관례이고, 메뉴를 열지 않아도 사용자가 찾을 수 있다(발견 가능성). 웹 `keydown`으로 중복 처리하면 IME·포커스에 따라 두 번 실행되거나 안 된다.
- `event.code` 비교와 조합 중 무시는 한국어 사용자가 입력 소스를 바꾸지 않고 리더를 조작할 수 있게 한다.

## 검증
- 단위: id 유일, `accelerator`·`key` 중복 없음(M3는 메뉴 막대 하나가 모든 화면을 맡으므로 맥락과 무관하게. 가속기는 플랫폼마다 변환·수식키 정렬 뒤 비교하고 숨은 짝과 Electron 역할 기본 단축키도 넣는다), Linux/Windows에서 Super 키가 되는 맨 `Cmd` 없음, 메뉴 경로가 있는 명령은 한국어 레이블. 위험 명령의 확인 대화상자 표시는 그런 명령이 처음 생길 때 레지스트리 필드와 검사를 함께 더한다(M3에는 없다).
- E2E: 메뉴 JSON 덤프(한국어, Reload 없음, 실제 메뉴의 단축키 겹침 없음), 보고한 화면에 따른 메뉴 활성 상태, 메뉴 명령 전달, ⌘K 정확히 1회, 컨텍스트 메뉴 stub, `commands.coverage.spec`(활성 명령을 모두 실행해 예외 없음. M5부터는 값 하위 메뉴의 명령을 대표 값 하나로, 컬렉션·태그 대상 명령을 준비한 대상 위에서 돌리고, M5 명령 22개를 글자 그대로 적은 단언이 새 명령을 막는다(`COVERED_ELSEWHERE`에는 키 명령 F6 둘만 남는다)), CI에서 "P[0-9] 단계" 문구 금지.
- macOS 증거: 메뉴 막대 스크린샷(한국어), 네이티브 컨텍스트 메뉴 캡처(가능하면).
