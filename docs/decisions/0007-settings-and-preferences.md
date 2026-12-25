# ADR-0007: 설정·환경설정·읽기 위치 — 세 저장소의 구분

- 상태: 채택 (2026-10-21) · M2 · M4에서 라이브러리 설정 키를 더함(1절) · M5에서 네 키를 더함(1절) · M6에서 라이브러리 키 셋과 환경설정 필드 하나를 더함(1절) · M7c에서 라이브러리 키 둘을 더함(1절) · T1a에서 라이브러리 키 하나와 값·열쇠 하나씩, 환경설정 필드 하나를 더함(1절) · M9a에서 라이브러리 키 둘과 `reader.nav` · `video.nav`의 값 하나씩을 더함(1절) · 관련: ADR-0003(저장 구조), ADR-0005(명령·메뉴), 명세 09·12

## 맥락
M2에서 테마·밀도·정렬·창 배치·읽기 위치를 저장하기 시작한다. 이것들을 한 곳에 몰면 둘 중 하나가 깨진다. 라이브러리 위치 자체는 라이브러리 DB 안에 둘 수 없고(DB를 열려면 위치를 먼저 알아야 한다), 읽기 위치는 자료·revision과 함께 지워지고 복원돼야 한다. 또 사용자 홈이 여러 서버에 NFS로 공유되는 환경도 있어 기기 값과 라이브러리 값이 섞이면 기기마다 다른 설정이 서로를 덮어쓴다.

## 결정
저장소는 셋이고, 값은 "누구에게 속하는가"로 나눈다.

| 저장소 | 위치 | 속하는 것 | 스키마 |
|---|---|---|---|
| 기기 환경설정 | `userData/preferences.json` (라이브러리 밖) | 이 기기·이 사용자 계정의 값 | `prefsSchema`(`packages/domain/src/settings.ts`) |
| 라이브러리 설정 | `library.sqlite`의 `settings(key, value)` KV | 이 라이브러리를 어떻게 보여 줄지 | `SETTINGS` zod 키 레지스트리 |
| 읽기 위치 | `library.sqlite`의 `reading_positions` 테이블 | 자료(item)·revision에 묶인 구조화 데이터 | 마이그레이션 `002-organize.ts` |

### 1. 무엇이 어디에 가는가
- **기기 환경설정**: `theme`(`system`·`light`·`dark`), `density`(`compact`·`regular`·`comfortable`, 행 높이 24/28/32, 기본 `regular`), `fontSize`(12·13·14·15pt, 기본 13), `libraryRoot`(절대 경로 또는 `null`). 라이브러리를 열기 전에 필요한 값(라이브러리 위치)과 창이 뜨기 전에 적용해야 하는 값(테마)이 여기 있다. 사용자 단축키 재지정(P6)도 여기에 둘 계획이다(ADR-0005, 아직 필드 없음).
- **라이브러리 설정(KV)**: `library.sort`(정렬 열·방향 — M4에서 열 `updatedAt`·`storageMode`·`size`·`originalName`을 더했다, M5에서 열 `openedAt`을 더했다. 값을 더하기만 해서 저장된 값은 그대로 유효하다), `library.columns`(M4: 보이는 열·순서·폭 `{ visible, order, widths }`. 읽을 때 모르는 열 id는 버리고, `title`은 늘 보이며, 폭은 열마다 최소–1200으로 자른다. 그래서 이후 마일스톤에서 열이 늘거나 줄어도 저장값이 깨지지 않는다. `order`는 M5의 머리 끌기가 쓴다(제목과 강제 열은 끌 수 없다). 쓰는 쪽에 `visible`·`order`·`widths` 개수 상한 64를 둔다(`STORED_COLUMN_IDS_MAX`). M5에서 열 id `openedAt`("마지막으로 연 날")을 더했다), `palette.recent`(M4: 최근 실행한 명령 id, 최대 20개. 기록된 명령이 없어진 빌드에서는 값 전체가 스키마에 맞지 않아 빈 기록으로 읽힌다 — 2절), `layout.panes`(패널 폭, 0–4000 정수 — M4에서 항목 패널의 `inspector.info`(260–480)와 `inspectorCollapsed`(0/1)를 더했다. 렌더러는 두 패널을 한 기록으로 읽고 통째로 써서, 어느 쓰기도 다른 패널의 키를 지우지 않는다), `library.view`(M5: 보던 범위 `LibraryScope`. 모르거나 없어진 컬렉션은 읽을 때 `all`로 해석한다), `library.sort.recent`(M5: 최근 연 자료 보기의 정렬, 기본 `openedAt` 내림차순), `sidebar.expanded`(M5: 펼친 컬렉션 id, 최대 2,000개 uuid. 모르는 id는 렌더러가 읽을 때 버린다), `tags.selector`(M5: `{ show: 'view' | 'all', sort: 'name' | 'count' }`, 기본 `view`·`name`), `ui.lastOpenItemId`(uuid 또는 `null`). 라이브러리 폴더를 다른 기기로 복원하면 따라가야 하는 화면 상태다. 값은 JSON 문자열로 저장하고 쓸 때 `parseSetting`으로, 읽을 때 같은 스키마로 다시 검증한다. M4와 M5는 화면 상태 키만 더했고 기기 환경설정 필드와 테이블은 그대로다(판별 규칙 (b); 자료 선택과 검색어, 태그 필터는 저장하지 않는다 — 검색어와 태그 필터는 세션 동안만).
- **M6가 더한 것**(명세 7·8절, 판별 규칙대로):
  - 라이브러리 설정(KV, 규칙 (b)): `library.sort.trash`(휴지통 보기의 정렬 — 기본 삭제한 날짜 최근순, `library.sort`와 같은 스키마), `recovery.lastShown`(마지막으로 사용자에게 보인 점검 목록의 지문, 64자리 16진수 — 같은 목록은 자동 시트를 다시 열지 않는다), `backup.last`(`{ at, folder }` — 마지막 백업의 시각과 폴더 경로. 설정 창은 `app.backupInfo`로 시각과 폴더 **이름**만 받는다. 라이브러리와 함께 복원되지만 경로는 그 기기의 것이다).
  - **`MAIN_WRITTEN_SETTINGS`**(Q-8e): `recovery.lastShown`과 `backup.last`는 main만 쓴다. 페이지의 `settings:set`은 이 둘을 `VALIDATION_FAILED`로 거부한다 — 특히 `backup.last`는 main이 Finder에서 보여 주는 폴더라, 페이지가 임의의 경로를 가리키게 하면 안 된다(R4). 읽기는 열려 있다.
  - 기기 환경설정(규칙 (a)): `backupDir`(절대 경로 또는 `null`, 기본 `null`, 상대 경로는 저장을 거부한다, P-21) — 마지막으로 백업 폴더를 고른 위치이고 폴더 패널이 거기서 시작한다(백업 만들기와 복원 모두, Q-10j). `libraryRoot`처럼 렌더러의 `prefs.set` 입력에서 빠진다(main의 것). 기기 값이라 백업에 들어가지 않는다(5절).
- **M7c가 더한 것**(명세 4.3·9절, 규칙 (b)): 라이브러리 설정(KV) `reader.imageBackground`(`light`·`dark`·`checker`, 라이브러리마다 하나) — 이미지 리더의 그림 뒤 바탕이다. 값이 없으면 앱 테마를 따라 `light`·`dark`로 읽고(기본값을 저장하지 않는다), 모르는 값은 스키마가 거부한다. 값만 더하므로 이전 라이브러리는 그대로 유효하다. 테마가 아니라 리더의 선택이라 두 테마에서 같은 색이다(토큰 `--image-bg-light`·`--image-bg-dark`·`--image-checker-a/-b`). 라이브러리 설정(KV) `library.searchScope`(`metadata`·`fulltext`, 명세 5.8) — 빠른 검색의 범위 ▾에서 고른 '정보' / '정보와 본문'이다. 값이 없거나 모르는 값이면 `metadata`(본문 검색 전과 같은 동작)로 읽고 기본값을 저장하지 않는다. 라이브러리마다 하나인 화면 상태라 규칙 (b)이고, 창이 처음 그려지기 전에 읽어 검색 필드의 자리표시가 처음부터 고른 범위의 것이다. 검색어 자체는 여전히 저장하지 않는다.
- **T1a가 더한 것**(T1a 명세 12절, 판별 규칙대로):
  - 라이브러리 설정(KV, 규칙 (b)): `reader.inspectorMode`(`info`·`tutor`) — 리더의 오른쪽 패널 모드다. 값이 없으면 `tutor`로 읽어 처음 리더를 연 사람이 그 자리에서 동의 카드를 본다(T1a 명세 J43). 사용자가 ⌃⌘1/⌃⌘2나 세그먼트로 고르면 그 모드를 기억한다. 라이브러리는 정보 하나라 키가 없다. `reader.nav`(리더 사이드바가 보이는 것)에 값 `'sessions'`(⌥⌘5 "세션" 칸)를 더했다 — `thumbnails`·`outline`·`sessions`, 값이 없으면 썸네일. `layout.panes`에 열쇠 `inspector.tutor`(튜터 폭 320–560, 없으면 380)를 더했다 — 정보 모드의 `inspector.info`와 같은 규칙으로 모드마다 따로 기억하고, 렌더러는 패널 기록 하나를 통째로 쓴다(`parsePanes`·`serializePanes`). 모두 값이나 열쇠만 더했으므로 이전 라이브러리는 그대로 유효하다.
  - 기기 환경설정(규칙 (a)): `tutor: { consent: { version: 1, at } | null, agent: 'claude' | 'fake' | null }`(기본 `{ consent: null, agent: null }`) — 튜터 사용 동의(카드 판 1)와 고른 에이전트다. 동의는 기기에서 하는 것이고 에이전트는 그 기기에 설치된 것이라 기기 값이다. **main만 쓴다**: 동의는 `tutor:consent`, 에이전트는 준비됨을 확인한 뒤 `tutor:chooseAgent`. 렌더러의 `prefs.set` 입력(`prefsSetInput`)에서 빠져 `tutor` 열쇠는 `VALIDATION_FAILED`다(`libraryRoot`·`backupDir`와 같다) — 얕은 병합에서 두 길이 서로 덮지 않게 한다. 렌더러는 `prefs:get`·`prefsChanged`로 읽기만 한다. 카드의 판을 올리면(지원하는 에이전트가 늘 때) 다시 묻는다. 다른 판의 값은 스키마가 거부해 그 필드만 기본값(동의 전)으로 읽힌다(2절).
  - 비밀값(6절 그대로): 에이전트의 로그인 정보는 Learn이 보지도 저장하지도 않는다. 에이전트의 Learn 전용 설정 폴더(`userData/Tutor/agents/<agent>`)는 라이브러리 밖이라 백업에 들어가지 않는다.
- **M8b가 더한 것**: 라이브러리 설정(KV, 규칙 (b)) `video.nav`(`'transcript' | 'sessions'`, 기본 `'transcript'`) — 동영상 · 오디오 리더 사이드바의 [대본 | 세션]에서 고른 칸. 리더의 모드가 아니라 어느 자료에서든 같은 하나의 값이고(PDF의 `reader.nav`와 따로), `reader.showOutline` · `reader.showSessions`의 처리기와 세그먼트가 고친다. 백업에 든다(라이브러리의 KV). 새 prefs 파일 필드는 없다.
- **M9a가 더한 것**(M9 명세 3.3 · 14.5, 판별 규칙 (b)): 라이브러리 설정(KV) `annotations.color`(1–8, 값이 없으면 1 노랑) · `annotations.inkSize`(1–3, 값이 없으면 2 보통) — 필기 색 ▾가 쓰고 PDF의 하이라이트 · 밑줄 · 노트 · 펜, 시간 메모, 정지 화면 카드와 그 획이 같은 값을 쓴다(M9b의 제안도). 자료마다가 아니라 라이브러리에 하나다 — 색과 굵기는 자료의 성질이 아니라 쓰는 사람의 습관이다. 필기 메뉴(컨텍스트)의 색 ▸로 고른 필기를 고쳐도 이 값을 쓴다(필기 색 단추와 다음 필기가 따라온다 — M9a Task 12 판정). 필기 판의 색 줄은 그 필기만 바꾸고 이 값을 쓰지 않는다(판은 그 필기의 것 — Task 13 판정). 정지 화면 그리기 막대의 색 메뉴는 같은 메뉴라 이 값을 쓰고, 그리는 카드의 색은 바꾸지 않는다 — 다음 획의 색이다(그리는 동안 새 카드는 고른 필기가 아니다 — Task 18 부분 B 판정). `reader.nav`의 값에 `'notes'`(필기 칸 — [썸네일 | 목차 | 필기 | 세션]), `video.nav`의 값에 `'memos'`(시간 메모 칸 — [대본 | 시간 메모 | 세션]). 도구와 필기 칸의 거름은 탭마다의 일시 상태라 저장하지 않는다. 백업에 든다(라이브러리의 KV). 새 prefs 파일 필드는 없다.
- **M8a가 더한 것**(M8a 명세 4.4, 판별 규칙대로):
  - 라이브러리 설정(KV, 규칙 (b)) 셋: `video.playbackRate`(0.5 · 0.75 · 1 · 1.25 · 1.5 · 1.75 · 2 가운데 하나, 값이 없으면 1), `video.volume`(0–1, 값이 없으면 1), `video.muted`(값이 없으면 `false`). 영상마다가 아니라 라이브러리 전체에 하나다 — 속도·음량은 자료의 성질이 아니라 보는 사람의 습관이고, 모르는 값은 스키마가 거부해 기본값으로 읽는다. 기본값은 저장하지 않으며 값만 더하므로 이전 라이브러리는 그대로 유효하다. 음량은 슬라이더를 놓을 때(`onChangeEnd`) 저장한다.
  - **읽기 위치의 locator(규칙 (c))**: `{ kind: 'video', timeMs, captions?: { assetId, on } }`. 고른 자막 트랙과 켬·끔이 자료마다 하나이고 자료·판본에 묶이는 값이라 `reading_positions`의 locator에 둔다(PDF의 확대·회전·보기 모드가 이미 거기 있다 — J5). `captions`가 없는 옛 값도 유효하고, 그 자산이 더는 붙어 있지 않으면 읽을 때 기본 트랙(언어 `ko`의 첫 트랙, 없으면 처음 트랙)으로 해석한다. 트랙을 바꾸거나 C를 누르면 위치 저장을 바로 내보낸다(`flush`) — 시각은 위치 저장기의 제 박자를 따른다.
  - 저장하지 않는 것: 대본의 "현재 위치 따라가기"는 탭을 열 때마다 켜진다(기억하지 않는 화면 상태).
  - 라이브러리 설정(KV, 규칙 (b)) `ui.stageFullScreen`(참·거짓, M8a 최종 리뷰 — 컨트롤러, 2026-11-27): 주 창의 전체 화면이 영상 무대의 것인지. 무대가 창을 전체 화면으로 데려가 켜지면 참, 창이 전체 화면에서 나오면 거짓이다(무대 전에 이미 전체 화면이던 창은 사용자의 것이라 적지 않는다). 창은 끝낼 때의 표시 상태로 돌아오므로(Electron `windowStatePersistence`의 `displayMode`), 다음 실행에서 값이 참이면 main이 그 실행의 창을 **`displayMode: false`로 만들고**(크기와 자리는 되살린다) 만든 뒤 값을 지운다 — 무대에서 끝내거나 죽은 앱은 창으로 열리고, 시스템이 창을 보이고 전체 화면을 되살리는 순서에 기대지 않는다(재검토 N1). 그 실행에서 사용자가 들어간 전체 화면은 Electron이 그대로 저장해 다음 실행에 돌아온다(Linux에서 확인). `ui.tabs`처럼 앱을 끝낼 때의 창 상태라 KV에 둔다. **`MAIN_WRITTEN_SETTINGS`에 넣었다** — 페이지가 쓰면 다음 실행이 사용자의 전체 화면을 되살리지 않는다. 검증: `video-stage.test.ts` "a full screen the stage brought is remembered for the next launch"와 "the launch after one that quit on the stage", `settings.test.ts` "ui.stageFullScreen", `apps/desktop/src/main/ipc/settings.test.ts`(페이지의 쓰기 거절), 증거 `stage-relaunch.evidence.ts`(@m8a — macOS가 판정하고 Linux는 기록만 한다: Linux Xvfb에서 이 앱의 창은 전체 화면으로 끝내도 창으로 저장된다).
  - 검증: `settings.test.ts`의 세 키, `position.spec.ts`·`video.spec.ts` "the speed, the volume and the mute are remembered after a restart", `subtitles.spec.ts` "the track and its on or off are remembered per video across a restart".
- **구조화 테이블 `reading_positions`**: item당 한 행(`item_id` PK) — `revision_id`, `locator_json`, `progress`(0–1 또는 NULL), `opened_at`, `updated_at`. 자료에 외래 키(`ON DELETE CASCADE`)로 묶이므로 자료가 지워지면 같이 사라지고, `listItems`가 `LEFT JOIN`으로 진행률·마지막 연 시각을 목록에 싣는다. KV가 아니라 테이블인 이유는 정렬·조인·무결성 제약(`progress` CHECK, FK)이 필요하고, 값이 자료 수만큼 늘어나기 때문이다. 키 레지스트리에 항목별 키를 만들면 레지스트리가 데이터가 된다.
  - `opened_at`은 "마지막으로 연 시각"이다. 뷰어가 열릴 때마다 렌더러가 `reader.open({itemId})`을 한 번 부른다. main은 행이 있으면 `opened_at`만 지금으로 바꾸고, 없으면 자료 종류의 시작 위치(`{kind:'pdf',pageIndex:0}`·`{kind:'video',timeMs:0}`), 자료의 최신 revision, `progress` NULL로 행을 만든다. 그래서 쪽이나 시각을 바꾸지 않고 닫아도 열람이 기록된다. `reader.getPosition`은 읽기만 하고, `reader.savePosition`은 `opened_at`을 바꾸지 않는다(비어 있을 때만 채운다). 열기는 `libraryChanged`로 알리지 않는다(M2 목록은 이 값을 표시하지 않는다).

판별 규칙: (a) 라이브러리를 열기 전에 필요하거나 기기마다 달라야 하면 환경설정, (b) 라이브러리 전체에 하나뿐인 화면 상태면 KV, (c) 자료·revision마다 하나씩 있거나 조회·정렬·무결성이 필요하면 테이블.

### 2. 레지스트리와 검증
- 라이브러리 설정은 `SETTINGS`에 등록된 키만 받는다. 미등록 키는 쓰기·읽기 모두 `VALIDATION_FAILED`. 저장된 값이 깨졌거나(JSON 오류) 스키마와 맞지 않으면 `get`은 예외 대신 `undefined`(= 기본값)를 돌려주고 코드만 로그에 남긴다.
- 키를 추가하려면 레지스트리에 zod 스키마를 넣는다. DB 마이그레이션은 필요 없다.
- 환경설정은 필드마다 따로 검증한다(`prefsFields`). 파일에 없는 필드는 기본값을 쓰고, 값이 잘못된 필드는 **그 필드만** 기본값으로 쓰며 로그에는 `PREFS_FIELD_INVALID <필드 이름>`만 남긴다. 나머지 필드, 특히 `libraryRoot`는 그대로 쓴다. 필드 하나 때문에 파일 전체를 기본값으로 되돌리거나 격리하지 않는다(§3).
- 모르는 키는 앱에 노출하지 않지만 버리지도 않는다. 저장할 때 패치를 **파일에 저장돼 있던 객체 위에** 덮어 쓰므로, 더 새로운 빌드가 쓴 키와 이 빌드가 읽지 못하는 값은 이전 빌드가 다른 값을 저장해도 남는다. 파일에 없던 알려진 필드는 현재 값(기본값)으로 채워 쓴다.
- 패치 자체는 엄격하게 검증한다(알려진 필드만, `strict`): 렌더러가 보내는 `prefs.set`은 `prefsSetInput`(`libraryRoot` 없음, 아래 "라이브러리 위치"), main 안의 저장소 입력은 `prefsPatchInput`이다. 모르는 키나 잘못된 값은 `VALIDATION_FAILED`이고 아무것도 쓰지 않는다. 패치에서 `undefined`로 온 키는 "변경 없음"이지 기본값으로 되돌리는 것이 아니다. 상대 경로 `libraryRoot`는 저장을 거부하고, 손으로 고친 상대 경로는 무시한다.

### 3. 환경설정 파일의 쓰기와 손상 처리 (`apps/desktop/src/main/prefs.ts`)
- 쓰기는 원자적이다: 같은 폴더에 프로세스·호스트·난수가 들어간 임시 파일 → fsync → rename → 폴더 fsync. 크래시 후에는 옛 파일이나 새 파일 중 하나가 남고 반쪽 파일은 없다(홈이 NFS로 공유될 수 있어 임시 이름에 호스트를 넣는다).
- 파일이 없으면 기본값으로 시작하고, 첫 변경 때까지 파일을 만들지 않는다.
- 파일을 JSON으로 읽을 수 없거나, JSON이지만 객체가 아니거나(배열·`null`·문자열·숫자), 읽기 오류(ENOENT 제외)가 나면 파일을 지우지 않고 `preferences.invalid-<타임스탬프>.json`으로 옮기고(같은 이름이 있으면 `-1`, `-2`…) 기본값으로 시작한다. 객체 안의 필드 값이 잘못된 것은 격리 사유가 아니다(§2, 그 필드만 기본값).
- 옮기는 것까지 실패하면 이번 실행은 **읽기 전용**이다. 기본값으로 동작하되 `set`은 `PREFS_UNAVAILABLE`로 거부한다. 우리가 한 번도 읽지 못한 파일을 덮어쓰는 것이 더 나쁘기 때문이다.
- 로그에는 errno 코드만 남기고 경로·메시지는 남기지 않는다.

### 4. 우선순위
- 라이브러리 위치: `LEARN_LIBRARY_DIR`(환경 변수) > `preferences.json`의 `libraryRoot`(절대 경로일 때만) > `userData/Library`. 환경 변수는 테스트·개발·임시 실행용 덮어쓰기라서 환경설정 파일을 읽은 뒤에도 항상 이긴다.
- 같은 이름의 값은 기기 환경설정과 라이브러리 설정에 중복해서 두지 않는다(출처가 둘이면 우선순위 규칙이 또 필요하다). 둘 사이에 겹치는 키는 현재 없다.
- 라이브러리 설정에서 값이 없거나 깨졌으면 기본값을 쓴다.

### 5. 백업에 포함되는 것
- 백업은 `VACUUM INTO`로 만든 DB 스냅샷이다(ADR-0003). 따라서 **`settings` 테이블과 `reading_positions` 테이블은 스냅샷에 통째로 들어가고** 빈 폴더로 복원하면 그대로 돌아온다.
- manifest `counts`에는 `readingPositions`가 포함된다(복원 시 개수 대조). `settings`는 개수에 넣지 않는다. 설정 값은 자료가 아니라 화면 상태이므로 개수 일치로 검증할 대상이 아니다. `collections`·`collectionItems`·`tags`·`itemTags`·`readingPositions`는 v2에서 추가돼 구 manifest에서는 선택 필드이고, 복원 시 manifest에 있는 필드만 비교한다.
- **`preferences.json`은 백업에 들어가지 않는다.** 기기 값이라 다른 기기로 옮기면 안 되고(특히 `libraryRoot`는 그 기기의 경로다), 라이브러리 폴더 밖에 있다. 새 기기에서는 기본값으로 시작한다.
- 복원된 읽기 위치의 `revision_id`·`item_id`는 같이 복원되는 행을 가리키므로 일관된다. 관리형 파일이 빠진 자산은 missing으로 표시되지만 위치 행은 남는다.

### 6. 비밀값 금지
- 세 저장소 어디에도 API 키·토큰·비밀번호를 두지 않는다. `preferences.json`은 평문이고 `library.sqlite`는 백업·내보내기로 다른 곳에 복사된다. 키 레지스트리와 `prefsSchema`에도 그런 필드를 추가하지 않는다.
- 외부 서비스 키는 P3에서 OS 키체인(macOS Keychain)에 저장하고, 설정에는 "키가 설정됨" 같은 상태 표시나 키체인 항목 이름만 둔다.
  - (2026-10-22) 시점이 바뀌었다: ACP 튜터(T1)는 Learn이 키나 토큰을 다루지 않으므로 키체인은 나중의 API 키 어댑터에서 쓴다(ADR-0010). 저장 규칙은 그대로다.
- 로그에는 환경설정·설정 값을 남기지 않는다(오류 코드만).

## 근거
- 라이브러리 위치는 DB 밖에 있어야 DB를 열 수 있다. 테마는 창을 만들기 전에 알아야 해서 DB를 기다릴 수 없다. 이 둘이 기기 파일을 따로 두는 이유다.
- 정렬·패널 폭은 라이브러리를 복원하면 같이 돌아오는 편이 자연스럽고, 단일 DB 트랜잭션·백업 경로를 그대로 쓴다.
- 읽기 위치를 KV에 JSON으로 넣으면 진행률 정렬·조인·자료 삭제 시 정리를 직접 구현해야 한다. 테이블이면 FK 하나로 끝난다.
- 기기 파일의 손상 처리는 "이전 값을 잃어도 되지만 읽지 못한 파일을 덮어쓰면 안 된다"는 기준이다. 환경설정은 재생성할 수 있지만 사용자가 손으로 고친 파일은 복구 여지가 있어야 한다.

## 검증
- 단위: `prefs.test.ts`(기본값·병합·undefined 무시·필드별 기본값과 `libraryRoot` 유지·모르는 키 보존·패치 검증·원자적 쓰기·폴더 fsync·손상/읽기 불가 격리·읽기 전용·`LEARN_LIBRARY_DIR` 우선), `settings-repository.test.ts`, `settings.test.ts`, `migrate.test.ts` "migration v2 (organize)", `backup.test.ts`(v2 counts에 `readingPositions`), `reading-repository.test.ts`(`markOpened`: 행이 없으면 시작 위치로 생성, 있으면 `opened_at`만 갱신), `apps/desktop/src/main/ipc/reader.test.ts`(`getPosition`은 순수 읽기, `open`은 알림 없음).
- E2E(`tests/e2e/platform.spec.ts`): "prefs: theme dark survives a restart and drives nativeTheme.themeSource", "settings: library.sort survives a restart; an unregistered key is VALIDATION_FAILED". `position.spec.ts`: 읽기 위치 복원, "opening a PDF records openedAt even when the page never changes".
- M3: `packages/domain/test/settings.test.ts` "prefs inputs (R4)", `apps/desktop/src/main/library-folder.test.ts`, `apps/desktop/src/main/ipc/app.test.ts`, E2E `tests/e2e/settings.spec.ts`.
- M4: `packages/domain/test/library-columns.test.ts`·`packages/domain/test/settings.test.ts`·`packages/db/test/settings-repository.test.ts`·`apps/desktop/src/renderer/src/library/columns.test.ts`·`apps/desktop/src/renderer/src/palette/recent.test.ts`·`apps/desktop/src/renderer/src/shell/layout.test.ts`·`apps/desktop/src/main/ipc/settings.test.ts`·`apps/desktop/src/main/settings-window.test.ts`(열 구성 파싱 — 모르는 id·폭 범위, `palette.recent`, 늘린 `library.sort`, `layout.panes`의 두 패널), E2E `table.spec.ts` › "the column header menu shows and hides columns … all survive a restart"·"a header press sorts by its column … the sort survives a restart", `inspector.spec.ts` › "⌥⌘I and the toolbar toggle hide and show the panel … survive a restart", `palette.spec.ts` › "recent: commands run from the palette come first … survive a restart"(열 폭·정렬·패널 폭·최근 명령이 다시 시작해도 남는다).
- T1a: `packages/domain/test/settings.test.ts` › "reader.inspectorMode"·"prefs.tutor", `packages/domain/test/tutor.test.ts` › "prefs.tutor refuses another consent version", `apps/desktop/src/main/prefs.test.ts` › "keeps the tutor consent and agent that main wrote, across a reopen", `apps/desktop/src/renderer/src/shell/layout.test.ts`(튜터 폭 320–560과 좁은 창), E2E `tutor-layout.spec.ts` › "each mode keeps its own width, which a restart keeps too", "a first reader opens on 튜터 with the consent card; ⌃⌘1 shows 정보 and the reader is 60 wider; the choice is remembered", `tutor.spec.ts` › "the card comes first and nothing runs before 동의; 나중에 turns the tutor off for this run; 동의 is recorded by main".
- M5: `packages/domain/test/settings.test.ts`·`packages/domain/test/library-columns.test.ts`·`packages/domain/test/organize-view.test.ts`·`packages/db/test/settings-repository.test.ts`·`apps/desktop/src/renderer/src/library/columns.test.ts`·`apps/desktop/src/renderer/src/organize/viewSettings.test.ts`·`apps/desktop/src/renderer/src/organize/scope.test.ts`·`apps/desktop/src/renderer/src/state/library-store.test.ts`(`library.view`·`library.sort.recent`·`sidebar.expanded`·`tags.selector` 파싱, 열 `openedAt`, 개수 상한 64, 모르는 컬렉션 id), E2E `sidebar.spec.ts` › "the open collections and the view are remembered across a restart", `tags.spec.ts` › "chips: colour tags first by slot with an 8 px dot, the rest by name; 현재 보기의 태그만 / 모든 태그 (the rest dim) and 이름순 / 많이 쓴 순 from the … menu, remembered", `table-columns.spec.ts` › "a dragged header cell lands where the 2 px accent line showed, saved on release and kept over a restart; 열 구성 되돌리기 puts the order back; the cells follow"(보던 컬렉션·펼침·태그 선택기 표시와 정렬·열 순서가 다시 시작해도 남는다).

## 라이브러리 위치 (M3)
- `libraryRoot`는 렌더러가 바꿀 수 없다(`prefs.set` 입력에서 제외). 설정 창의 "다른 폴더 선택…"은 `app.chooseLibraryFolder`를 부르고, main이 폴더 대화상자를 띄워 존재·디렉터리·쓰기 가능 여부를 확인한 뒤, "다시 시작해야 합니다" 확인을 받고 저장·재시작한다. 렌더러는 경로를 보내지 않는다(이 채널은 입력이 없다).
- 두 대화상자(폴더 선택, 다시 시작 확인)는 설정 창에 붙는 시트다(macOS). 시트가 열린 동안 설정 창은 메인 창으로 남고, 닫힌 뒤 키 창이 되면 창 상태를 다시 읽는다(메인 창의 시트와 같은 규칙).
- 변경은 **재시작 후** 적용된다(라이브러리 DB를 실행 중에 바꾸지 않는다). 새 폴더에 라이브러리가 없으면 첫 실행처럼 만든다. 이전 라이브러리는 그대로 남는다.
- `LEARN_LIBRARY_DIR` 환경 변수는 여전히 우선한다(개발·E2E). E2E(`LEARN_E2E=1`)에서는 재시작 대신 요청만 기록한다(Playwright는 재시작한 프로세스를 따라갈 수 없다).
- 라이브러리를 열지 못한 화면에서도 위치를 바꿀 수 있다: "설정…"(⌘,)은 main이 직접 여는 명령(`MAIN_OWNED_COMMANDS`)이고, 그 화면의 "설정 열기" 단추도 같은 창을 연다.
