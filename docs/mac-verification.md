# macOS 검증 기록 (M0 증거 레인)

- 갱신: 2026-12(M9a — 아래 "M9a": 중간 `e2e` run 48174279360과 그 원인 일곱, Mac 창 방식, 최종 `all` 두 번 run 48703731432 · 48798224524, 아래 "M9a" 둘의 원인과 비평) · 2026-11-27(M8a — 아래 "M8a": 중간 `e2e` run 45899814765, 전체 화면 해제 멈춤은 무대 모드로 해결, 최종 `all` 두 번(run 45968030204, 45985418322)과 그 뒤 `e2e` run 46000403137) · 2026-11-10(mac-index-hang PR #15의 `perf` run 42774413580이 성공 — 아래 "mac-index-hang") · 2026-11-10(M7c — 아래 "M7c": Linux CI run 42654046397의 값, 중간 `e2e` run 42660475115는 러너를 받지 못해 취소, 최종 `all` 두 번(42704566004 · 42716660692)은 기능 E2E 녹색, 증거는 매번 다른 시험 하나 실패; mac-flakes PR #13의 `all` run 42479810434가 전부 녹색 — 아래 "mac-flakes") · 2026-11-05(M7a 최종 `all` run 41917866220, c83064d가 전부 녹색 — 아래 "M7a"; 중간 `e2e` run 41740397794) · 2026-10-30(M5 정리, 최종 `all` run 41024983289, af807d6이 전부 녹색 — 아래 "M5 정리") · 2026-10-28(M5 정리, run 40708161452) · 2026-10-26(M4 라이브러리, 최종 `all` run 40242680541이 전부 녹색 — 아래 "M4 라이브러리") · 2026-10-23(M3 셸 Task 14 반영, 5차 run 39920413383까지 — 아래 "M3 셸 (Task 14)") · 처음: 2026-10-20(수정 1회차 반영) · 브랜치 `m0-evidence` · 계획: [`superpowers/plans/2026-10-20-m0-macos-evidence.md`](superpowers/plans/2026-10-20-m0-macos-evidence.md)
- 이 문서의 수치는 모두 아래 실행 기록의 artifact(`env.json`, `baseline.json`, `spikes.json`, Playwright 리포트)에서 옮겼다. GitHub 러너는 M1 **가상 머신**이므로 성능·코덱 값은 참고값이고, AC16 판정은 기준 장비(Apple Silicon 16 GB 실기)에서 한다.

## 목적

Mac이 없는 헤드리스 Linux 서버(Intel Xeon)에서 실제 macOS(Apple Silicon)로 앱을 빌드·실행하고, 네이티브 창·메뉴바가 찍힌 스크린샷과 녹화, 측정값을 받아 오는 증거 레인을 만든다. 쓰는 법은 [README의 "macOS 증거 레인"](../README.md#macos-증거-레인), 구성은 다음과 같다.

| 구성 요소 | 역할 |
|---|---|
| `.github/workflows/macos-evidence.yml` | 수동 실행만. `fixtures` 잡(ubuntu, ffmpeg로 fixture 생성 → artifact) → `mac` 잡(설치·빌드·선택적 패키지·증거 suite·기능 E2E → `evidence-<label>-<run_id>`, `demo-<label>-<run_id>` artifact, 보관 14일) |
| `.github/workflows/ci.yml` | Linux push(main)/PR/수동: typecheck, vitest, build, Xvfb E2E, **증거 하네스(Linux)** |
| `scripts/evidence.sh` | 서버에서 dispatch → 새 run id 식별 → 대기 → 다운로드(`evidence/<label>/<run_id>/`) → 잡별 분·다운로드 속도·테스트 수를 `run.json`으로 |
| `tests/evidence/` | `capture.ts`(page/window/full-screen 샷, `screencapture -v` 녹화, CDP 화면 녹화 대체, CDP 실제 글꼴), `env.ts`, `baseline.evidence.ts`(`@baseline`), `spikes.evidence.ts`(`@evidence`) |
| `apps/desktop/electron-builder.yml` | 서명 없는 `--dir` 패키지(appId `app.learn.desktop`, productName `Learn`) — 증거용 |

## 러너 사양 (env.json)

| 항목 | macos-15 (run 39443464837) | macos-26 (run 39444862608) |
|---|---|---|
| 이미지 | `macos15` 20260907.0337.1 | `macos26` 20261013.0424.1 |
| macOS | 15.7.9 (24G830), Darwin 24.6.0 | 26.6.2 (25G83), Darwin 25.6.0 |
| 하드웨어 | Apple M1 (Virtual), `VirtualMac2,1`, 3 vCPU, 7 GiB | 같음 |
| 디스플레이 | 1024×768, scaleFactor 1(Retina 아님), workArea 1024×684 | 1024×768 @1x, workArea 1024×677 |
| 앱 창 | 요청 1440×900 → 화면에 맞춰 1024×684(콘텐츠 1024×656) | 1024×677(콘텐츠 1024×645) |
| Electron / Chromium / Node | 44.9.1 / 152.0.7977.167 / 24.22.0 | 같음 |
| GPU 기능 상태 | gpu_compositing·rasterization·video_decode·webgpu `enabled`, skia_graphite·opengl `enabled_on` | 같음 |
| 로캘 | en-US | en-US |

- `system_profiler SPDisplaysDataType`은 두 이미지 모두 **빈 출력**이었다(가상 디스플레이). 해상도는 Electron `screen` 값이 근거다.
- 비교용 Linux: 이 서버 Xvfb 1440×900(Xeon), GitHub ubuntu-24.04(Xeon Platinum 8573C, 2 vCPU, 7.8 GiB, Xvfb 1440×900).

## 실행 기록

macOS 분은 잡마다 분 단위로 올림되고, 비공개 저장소는 macOS 1분이 포함 분 10분으로 차감된다. fixture 잡(ubuntu)은 run마다 1분(×1).

| # | run id | suite / 러너 / 패키지 | mac 잡 (초 → 과금 분) | 결과 | 비고 |
|---|---|---|---|---|---|
| 1 | [39442173392](https://github.com/baebae0502/learn/actions/runs/39442173392) | baseline / macos-15 / 아니오 | 214초 → 4분 | 실패 | 증거 suite 6/6 통과. 당시 baseline에 넣었던 기능 E2E가 5/6(아래 "전체 화면 해제 멈춤"). 이후 기능 E2E는 `e2e`/`all` suite로만 돌린다 |
| 2 | [39443464837](https://github.com/baebae0502/learn/actions/runs/39443464837) | baseline / macos-15 / 아니오 | 76초 → 2분 | **성공** | Task 4 완료 조건 실행: PNG 18장(전체 화면 6), `env.json`, `baseline.json` |
| 3 | [39443865113](https://github.com/baebae0502/learn/actions/runs/39443865113) | evidence / macos-15 / 예 | 114초 → 2분 | 성공 | 스파이크 4개 테스트 통과, 패키지 앱 실행 |
| 4 | [39444862608](https://github.com/baebae0502/learn/actions/runs/39444862608) | all / macos-26 / 예 | 297초 → 5분 | 실패 | 증거 10/10 통과, 기능 E2E 5/6(같은 전체 화면 멈춤). 메뉴 열기 수정 확인 |
| 5 | [39451895620](https://github.com/baebae0502/learn/actions/runs/39451895620) | all / macos-15 / 아니오 (label `m0-fix1`) | 164초 → 3분 | **성공** | 수정 1회차 확인: 증거 9 통과 + 1 skip(패키지 스파이크, packaged=false), 기능 E2E 6/6 통과 + darwin 특성 테스트 1개 예상 실패(`test.fail`). 메뉴 열기 ①·② macOS 15에서도 성공 |
| 6 | [39534378577](https://github.com/baebae0502/learn/actions/runs/39534378577) | all / macos-15 / 예 (M2) | → 7분 | **성공** | 아래 "M2 실행" |
| 7 | [39617644850](https://github.com/baebae0502/learn/actions/runs/39617644850) | evidence / macos-15 / 아니오 (label `m3-chrome`) | 212초 → 4분 | 실패 | M3 창 크롬 1회차: 증거 12 통과 · 1 skip(패키지 스파이크) · 판정 테스트 1 실패 — 하네스 원인 2건(비교 창 빈 캡처, 화면보다 넓은 복원 요청), 아래 "M3 창 크롬" |
| 8 | [39618864364](https://github.com/baebae0502/learn/actions/runs/39618864364) | evidence / macos-15 / 아니오 (label `m3-chrome`) | 144초 → 3분 | 실패 | 하네스 수정 후 2회차: 증거 12 통과 · 1 skip · 판정 테스트 1 실패 — 앱 판정 16개 모두 통과, 하네스 원인 1건(최소 폭보다 좁은 복원 요청)은 9b7a1a5에서 고침(확인은 Task 14 실행) |

| 9 | [39629607271](https://github.com/baebae0502/learn/actions/runs/39629607271) | evidence / macos-15 / 아니오 (label `m3-chrome-2`) | 176초 → 3분 | 실패 | Task 8 수정 1회차: 메뉴 테스트의 하드 단언(툴팁이 열려야 함)이 실패해 직렬 모드에서 뒤 테스트 7개가 건너뛰어짐(하네스). 그 앞 판정은 모두 통과 |
| 10 | [39631541294](https://github.com/baebae0502/learn/actions/runs/39631541294) | evidence / macos-15 / 아니오 (label `m3-chrome-2`) | 171초 → 3분 | 실패 | 하네스 수정 후: 테스트 전부 실행. 판정 29개 중 26개 통과, 3개는 앱 결함 하나(시트가 닫힌 뒤 창이 비활성으로 남음 — 38e3a9e에서 고침, 확인은 Task 14) 때문 — 아래 "M3 창 크롬 수정 1회차" |

| 11 | [39640208719](https://github.com/baebae0502/learn/actions/runs/39640208719) | evidence / macos-15 / 아니오 (label `m3-chrome-3`) | 264초 → 5분 | 실패 | Task 8 수정 2회차 1차: R2-1 실험(보기의 전체 화면 항목 세 변형). 기본(역할 항목)은 열린 메뉴에 2행. 변형 앱이 앞으로 오지 못해 실험의 행 수·⌃⌘F 판정은 하네스 결함으로 비었고, 클릭 캡처를 다시 세어 결정 — 아래 "M3 창 크롬 수정 2회차" |
| 12 | [39642950406](https://github.com/baebae0502/learn/actions/runs/39642950406) | evidence / macos-15 / 아니오 (label `m3-chrome-3`) | 198초 → 4분 | **성공** | 고른 변형(우리 항목, ⌃⌘F) 확인: 판정 35개 모두 통과 |

| 13 | [39652039788](https://github.com/baebae0502/learn/actions/runs/39652039788) | evidence / macos-15 / 아니오 (label `m3-chrome-4`) | 189초 → 4분 | 성공 | Task 8 수정 3회차: 판정 40개 모두 통과. 다만 m3-09h(전체 화면, 사이드바 가림)는 포인터가 화면 위에 남아 메뉴 막대와 제목 띠가 도구 막대를 덮은 채 찍혔다(하네스) — 아래 "M3 창 크롬 수정 3회차" |
| 14 | [39653189858](https://github.com/baebae0502/learn/actions/runs/39653189858) | evidence / macos-15 / 아니오 (label `m3-chrome-4`) | 210초 → 4분 | **성공** | 포인터를 실제로 옮기고 캡처의 신호등 픽셀을 판정에 넣은 뒤: 판정 41개 모두 통과 |

**합계: macOS 14회(M0 5 · M2 1 · M3 8), 53분(포함 분 530분 차감).** M0은 예산 8회 중 5회. M3은 Task 8이 2회, Task 8 수정 1·2·3회차가 각 2회(통제자 허용, 무료 한도 안 — C-9: 지출 한도 $0이라 과금 없음)를 썼다. Task 14의 1회가 남았다(그 뒤의 합계는 아래 "M3 셸 (Task 14)" 절). fixture 잡(ubuntu)은 run마다 1분(×1). Linux CI(ci.yml): [39438095006](https://github.com/baebae0502/learn/actions/runs/39438095006)(main push), [39441722726](https://github.com/baebae0502/learn/actions/runs/39441722726), [39443445899](https://github.com/baebae0502/learn/actions/runs/39443445899), [39444840391](https://github.com/baebae0502/learn/actions/runs/39444840391), [39446596760](https://github.com/baebae0502/learn/actions/runs/39446596760), [39451860358](https://github.com/baebae0502/learn/actions/runs/39451860358) 모두 성공.

## 기준선 실측

측정 방법: 렌더러 안에서 `performance.now()`로 "열기" 클릭부터 준비 상태까지 2ms 간격 확인. PDF = 캔버스 `data-rendered ≥ 1`, MP4 = `<video>.readyState ≥ 2`. 각 5회(매번 뷰어를 닫고 다시 열기), 첫 값이 앱 실행 후 첫 열기(콜드). seek는 0초에서 재생 중 7.3초로 이동해 `seeked` 시점의 `currentTime` 오차.

| 항목 (ms) | macos-15 run 2 | macos-15 run 1 | macos-26 run 4 | Linux CI (Xvfb) | 이 서버 (Xvfb) | 목표 |
|---|---|---|---|---|---|---|
| 첫 PDF 쪽: 콜드 / 웜 중앙값 | 553 / 122 | 1,589 / 220 | 1,389 / 175 | 140 / 129 | 353 / 185 | ≤ 2,000 (AC16) |
| 한글 경로 PDF(웜) | 103 | 189 | 291 | 122 | 195 | — |
| 첫 MP4 프레임: 콜드 / 웜 중앙값 | 134 / 57 | 984 / 39 | 1,571 / 50 | 16 / 10 | 47 / 16 | ≤ 3,000 (AC16) |
| seek 오차: 중앙값 / 최대 | 0.3 / 0.5 | 1.0 / 1.7 | 0.3 / 0.8 | 0.4 / 0.6 | 0.7 / 4.5 | ≤ 500 (AC05) |
| seek 소요: 중앙값 / 최대 | 71 / 139 | 169 / 362 | 142 / 182 | 104 / 126 | 102 / 131 | — |
| 실행 → `app-ready` (Playwright 포함) | 4,334 | 3,627 | 4,484 | 842 | 972 | (냉시작 ≤ 1,500은 실기에서) |
| 미지원 코덱 안내까지 | 30 | 19 | 38 | 12 | 14 | — |

- 같은 러너에서도 콜드 값이 run마다 크게 다르다(PDF 553 vs 1,589ms). VM이라 결정적이지 않다. 웜 값과 seek 오차는 안정적이다.
- run 5(macOS 15, `all`)의 같은 측정: 첫 PDF 콜드 1,648 / 웜 중앙값 174, 첫 MP4 콜드 882 / 웜 27, seek 오차 중앙값 0.4 / 최대 1.9, 실행 → app-ready 4,754.
- **HEVC (`sample-hevc.mp4`, hvc1 640×360)**: macOS 15·26 모두 재생된다 — `readyState 4`, 640×360, 오류 없음, `canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"')` = `probably`, `mediaCapabilities.decodingInfo` = supported·smooth·powerEfficient 모두 true. 창 스크린샷에 첫 프레임이 보인다(`05-hevc.window.png`). 다만 열자마자 캔버스로 읽은 프레임은 run 1·4에서 **검은색**(mean RGB 0,0,0), run 2·5에서는 정상이었고, 0.7초 재생 후 다시 읽은 값은 측정한 run 2·4·5 모두 정상(약 123,130,127)이었다(run 1 이후 추가한 측정) → 하드웨어 디코딩 직후 `drawImage` 읽기가 비결정적. Linux(Chromium)는 HEVC 미지원(`MEDIA_ERR_SRC_NOT_SUPPORTED`, `DEMUXER_ERROR_NO_SUPPORTED_STREAMS`). 판정 기준 아님, 실기에서 확정.
- **미지원 코덱(MPEG-4 Part 2)**: macOS도 Linux와 같이 `MediaError.code=4`, `DEMUXER_ERROR_NO_SUPPORTED_STREAMS: FFmpegDemuxer: no supported streams`, 한국어 안내 표시(`06-unsupported.*.png`).
- **H.264 디코딩 확인**: 7.3초 정지 프레임을 캔버스로 읽어 mean RGB 130,125,132, 밝은 픽셀 100%(검은/초록 프레임 아님).
- **기본 라이브러리 경로**: `LEARN_LIBRARY_DIR`/`LEARN_USER_DATA_DIR` 없이 실행 → `libraryRoot` = `/Users/runner/Library/Application Support/Learn/Library`(기대값과 일치, 폴더 생성됨, schemaVersion 1, libraryError 없음), userData `/Users/runner/Library/Application Support/Learn`. macOS 15·26 같음. (실제 홈을 건드리므로 darwin + CI에서만 실행)
- **실제 사용 글꼴** (CDP `CSS.getPlatformFontsForNode`, CSS는 `system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`):

  | 요소 | macOS 15·26 | Linux |
  |---|---|---|
  | `LEARN`(굵게) | `.SF NS` (.SFNS-Bold) | DejaVu Sans Bold |
  | 사이드바 제목 "라이브러리" | Apple SD Gothic Neo Bold | WenQuanYi Zen Hei |
  | 버튼 "자료 가져오기 (복사)" | .SF NS Regular 4글리프 + Apple SD Gothic Neo Regular 8글리프 | DejaVu Sans + WenQuanYi Zen Hei |
  | 항목 "한글 경로 (테스트) #1"(굵게) | .SF NS Bold + Apple SD Gothic Neo SemiBold | WenQuanYi Zen Hei + DejaVu Sans Bold |

## 스파이크 결과

| # | 스파이크 | 결과 | 근거 |
|---|---|---|---|
| 1 | Node 자식 프로세스(Playwright 워커)에서 `screencapture` 창/전체/녹화 | **통과** — 권한 프롬프트·멈춤 없음, 내용이 찍힌다(배경화면만 찍히는 TCC 거부 증상 없음) | run 3·4 `spike1-window.window.png`(1024×684 / 1024×677, CGWindowID 28), `spike1-screen.screen.png`(1024×768). 기준선 18장도 모두 같은 경로로 찍음 |
| 2 | `screencapture -v -V 10` 녹화 재생 가능 여부 | **통과** — 서버에서 ffprobe/ffmpeg 전체 디코드 오류 없음, H.264 1024×768. 프레임을 타일로 뽑아 보니 PDF 1·2쪽 → 라이브러리 → 영상 재생 순서가 정상(초록·깨짐 없음) | run 3: 9.57초, 490프레임(약 51fps), 1.50 MB. run 4(macOS 26): 10.0초, 114프레임(약 11fps), 0.78 MB. `demo-*/spike2-screen-recording.mov` |
| 2b | 대체: Playwright `recordVideo` | **사용 불가** — Playwright 1.64.1 + Electron 44.9.1에서 `recordVideo`를 주면 첫 창이 탐색 전(`url ''`, `isLoading`)에 멈춘다. 최소 앱(`show:true`/`false` 모두)으로 이 서버에서 재현, `recordVideo`를 빼면 정상 | 대신 CDP `Page.startScreencast` 프레임 저장(`*.frames/`) → `evidence.sh`가 ffmpeg로 mp4 조립. run 3: 62프레임/9.0초, run 4: 88프레임/7.7초 |
| 3 | 열린 네이티브 컨텍스트 메뉴 캡처 | **통과** — main에서 `Menu.buildFromTemplate(...).popup()` 뒤 전체 화면 샷에 한국어 메뉴(열기, Finder에서 보기, 태그 ›, 휴지통으로 이동)가 찍힘. 메뉴가 열린 동안에도 `app.evaluate`가 응답해 `closePopup()`으로 29–55ms에 닫힘 | `spike3-context-menu.screen.png` (run 3·4) |
| 4 | 메뉴바 메뉴 열기 → 전체 화면 샷 | **통과(방식 교체 후)**. run 3(macOS 15): `ignoring application responses` 안의 `click`은 즉시 0으로 끝났지만 열린 메뉴가 찍히지 않음. 교체한 ① 막히는 `click`을 백그라운드로 돌리며 캡처, ② ⌃F2 → → → ↓ 키보드 경로가 run 4(macOS 26)·run 5(macOS 15) 모두 **File 메뉴(Close Window ⌘W)가 열린 상태로 찍힘**. System Events로 메뉴 이름 읽기는 두 OS 모두 성공. 대체 수단 `Menu.getApplicationMenu()` JSON 덤프도 항상 저장 | `spike4-menubar-click.screen.png`, `spike4-menubar-keyboard.screen.png`(run 4·5), `menu.json`. System Events 재시작(`killall`)은 CI에서만 |
| 5 | 패키지 빌드(`electron-builder --dir --mac`) + Playwright `executablePath` | **통과** — electron-builder 26.17.0으로 `Learn.app` 생성(CFBundleName `Learn`, id `app.learn.desktop`), 첫 시도에 실행(#43247 재시도 불필요, 2회 모두). `isPackaged: true`, PDF 열기 정상, **메뉴바 앱 이름 "Learn"**(System Events: `Apple, Learn, File, Edit, View, Window`), 앱 메뉴 About/Hide/Quit Learn | `spike5-packaged.screen.png`, `spike5-packaged-appmenu-click.screen.png`(run 4). 주의: `identity: null`이면 원래 Electron 서명이 깨진 채로 남아 `codesign --verify`가 "code has no resources but signature indicates they must be present"로 실패 → 워크플로가 ad-hoc 서명(`codesign --force --deep --sign -`) 후 실행. 서명 없는 원본 그대로 실행되는지는 시험하지 않음 |
| 6 | 서버로의 artifact 다운로드 속도 | **문제 없음** — 6.56 MB를 4.90초/5.06초(1.34 / 1.30 MB/s). 작은 artifact는 고정 지연(약 2–3초)이 지배: 1.77 MB 3.24초, 1.41 MB 3.37초, 2.92 MB 3.37초, 3.56 MB 3.59초, 3.02 MB 3.60초 | `evidence/<label>/<run_id>/run.json`. 릴리스 다운로드에서 보던 연결당 20–60 KB/s 제한은 artifact(blob)에는 없다. 참고로 오늘은 GitHub 릴리스 자산(actionlint 2.4 MB)도 1초 안에 받아져 그 제한이 재현되지 않았다 |

### 추가 발견: HTML 전체 화면 해제 멈춤 (macOS 전용)

- **해결(M8a): 무대 모드로 — 빠른 토글 시험 Mac 통과.** 앱이 HTML 전체 화면 API를 쓰지 않는다. 아래 "M8a"를 본다.

- 기존 기능 E2E `first-session.spec.ts`가 macOS 15·26 모두에서 `video.requestFullscreen()` 직후 `document.exitFullscreen()`의 Promise가 끝나지 않아 120초 시간 초과로 실패했다(run 1·4, trace: 마지막 Evaluate에 끝 이벤트 없음). 나머지 5개 E2E는 macOS에서 통과. Linux에서는 6/6 통과.
- 스파이크(`x-html-fullscreen`, run 3·4)로 특성 확인:
  - 진입 후 **2.5초 기다렸다가** 해제: 정상(해제 90–139ms, 창 `isFullScreen` false, `document.fullscreenElement` null).
  - **진입 직후 바로** 해제(네이티브 전체 화면 전환 애니메이션 중): 해제 Promise가 15초 넘게 끝나지 않고, 창은 전체 화면에서 빠졌는데 문서는 여전히 전체 화면 상태로 남는다. `BrowserWindow.setFullScreen(false)`로도 문서 상태가 풀리지 않음 — `spikeX-fullscreen-after.screen.png`에서 창은 일반 크기(메뉴바·제목줄 보임)인데 영상이 창을 가득 채운 채 "전체 화면 종료" 아이콘이 보인다.
- 사용자가 전체 화면을 빠르게 켰다 끄면 같은 상태에 빠질 수 있다. 앱 동작은 이번 범위에서 바꾸지 않았고, M8(영상 리더 v2, 컨테이너 전체 화면) 입력으로 넘긴다.
- **수정 1회차(테스트)**: 사용자 여정 테스트는 목적(우리 페이지에 전체 화면 허용)대로 진입 → main의 `isFullScreen()`이 true가 될 때까지 대기 → macOS에서는 `enter-full-screen` 이벤트(최대 5초, 없으면 1.5초 고정 대기)까지 기다린 뒤 해제 → 창 `isFullScreen()` false와 `document.fullscreenElement === null`을 확인한다. 빠른 토글 경합은 별도 darwin 전용 특성 테스트 `macOS: exiting fullscreen during the enter transition settles`(`test.fail()`)로 남겨, Electron이 고치면 "예상 밖 통과"로 드러나게 했다. run 5(macOS 15): 여정 테스트 통과(8.2초), 특성 테스트는 예상대로 실패("unsettled after 10 s"), 기능 E2E 실패 0.

## Linux와 다른 점

- **화면**: 러너 화면이 1024×768 @1x라 1440×900 창이 1024×684로 줄어든다. 표 열이 좁아져 "보관", "복사본", "동영상", "사용 가능"이 **글자 단위로 줄바꿈**되고(`word-break: keep-all` 없음), 날짜가 3줄로 접힌다(`01-library.*.png`). Linux 1440×900에서는 한 줄. M1 타입 규칙(`keep-all`)과 M4 표 열 폭에 반영할 것.
- **스크롤바**: macOS에서는 가운데 영역 오른쪽에 항상 보이는 스크롤바가 생긴다(마우스 연결 기본값의 레거시 스크롤바, `01-library.window.png`).
- **글꼴**: macOS는 SF + Apple SD Gothic Neo, Linux는 DejaVu Sans + WenQuanYi Zen Hei. 같은 문구라도 폭이 달라 줄바꿈 위치가 다르다.
- **메뉴바**: 비패키지 실행은 메뉴바 앱 이름이 "Electron"(`app.setName('Learn')`으로 바뀌지 않음), 패키지 앱은 "Learn". 기본 메뉴는 Electron 기본값(`menu.json`: Learn/File/Edit/View/Window, View에 Reload·Force Reload·Toggle Developer Tools 포함, 모두 영어) — M2에서 교체(아래 M2 실행).
- **창 크롬**: 신호등 3색과 제목 "Learn"이 찍힌다. macOS 26은 제목이 왼쪽 정렬이고 모서리가 더 둥글다.
- **HEVC**: macOS는 재생, Linux는 미지원.
- **전체 화면**: macOS에서는 HTML 전체 화면이 네이티브 전체 화면 공간으로 전환되고, 전환 중 해제 시 위의 멈춤이 생긴다. Linux(Xvfb)에서는 즉시 전환.
- **오류 문구 넘침**: 미지원 코덱 안내의 기술 문자열 `PipelineStatus::DEMUXER_ERROR_NO_SUPPORTED_STREAMS:`가 상자 밖으로 넘친다(macOS 좁은 창에서 확인, `06-unsupported.page.png`).

## M2 실행 (run 39534378577, 2026-10-21, macos-15 arm64, `suite=all`, 패키지 포함, 7분)

- 증거 테스트 11개, 기능 E2E 20개 모두 기대대로(실패 0, 건너뜀 0, 불안정 0). 전체 화면 빠른 전환 경합은 기존처럼 `test.fail()`로 기대 실패.
- **메뉴바**: 레지스트리 기반 한국어 메뉴로 교체됨. 비패키지 `Electron`/패키지 `Learn` · 파일 · 편집 · 보기 · 이동 · 윈도우. 파일 메뉴에 "파일 가져오기… ⌘O"(M2 당시 레이블 '자료 가져오기…', M3에서 '파일 가져오기…'로 바뀜), "외부 파일 연결… ⌥⌘O", "창 닫기 ⌘W". Reload·Force Reload·개발자 도구 없음(`spike4-menubar-click`, `spike5-packaged-appmenu-click`). 앱 메뉴는 "Learn 정보 · 서비스 · Learn 가리기 · 기타 가리기 · 모두 보기 · Learn 종료".
- **⌘O 정확히 1회**: Playwright의 CDP 키는 NSMenu 키 등가물에 닿지 않으므로, 앱을 맨 앞으로 가져온 뒤(System Events가 앱의 main pid를 frontmost로 보고할 때까지 대기) `osascript`로 `keystroke "o" using command down`을 보냈다. 러너 이미지는 `/usr/bin/osascript`에 손쉬운 사용·Apple Events 권한을 미리 준다(actions/runner-images `configure-tccdb-macos.sh`). 결과: 대화상자 1회, 항목 1개. 헬퍼 `nativeKeystroke`는 M3의 ⌘K·⌘, 검증에 재사용한다.
- **읽기 위치**: 영상 7.0005초에서 일시정지 → SIGKILL → 재실행 → 7.001초. PDF는 다시 열면 떠난 쪽.
- 이 실행 뒤 M2 최종 리뷰 수정에서 기능 E2E 2개(`position.spec.ts` "opening a PDF records openedAt even when the page never changes", `platform.spec.ts` "ui.windowState() answers the current fullscreen and focus state that main sees")가 추가돼 지금은 22개다. 추가분은 macOS에서 아직 돌리지 않았다(다음 macOS 실행에서 확인).

## M3 창 크롬 (run 39617644850 · 39618864364, 2026-10-21, macos-15 arm64, `suite=evidence`, 4분 + 3분)

`tests/evidence/shell.evidence.ts`가 한 세션(직렬)으로 재고, 값은 `m3-shell.json`(`checks`에 판정과 근거 값), 캡처는 `m3-chrome/m3-0*·m3-1*.window.png`·`.screen.png`. 아래 값은 2회차(39618864364), 1회차와 다르면 함께 적었다. 러너 화면 1024×768 @1x, 창 1024×684.

| Step 9 | 값 | 판정 · 보정 |
|---|---|---|
| 1 신호등 | 닫기 단추 중심 (24.5, 25.5)pt, 확대 단추 중심 x 64.5(오른쪽 끝 약 70.5 < 84), 1pt = 1px. 두 회 같음 | 기준 y 26 ± 1.5, x 24 안 → **보정 없음**(`trafficLightPosition` (18, 18) 유지). 토큰 y 18은 단추 프레임 원점이고 원은 그보다 약 1.5 아래에 그려져 명세의 "묶음 원점 (18, 20)"과 화면상 일치 |
| 2 비브런시 | 사이드바(120, 500) 비브런시 246,246,246 · 불투명(`LEARN_VIBRANCY=0`) 238,241,243(= `--bg-sidebar`) → sidebarDelta 8. 내용(700, 500) 255,255,255 · 255,255,255 → contentDelta 0 | 재질이 보이고 그 위 조상은 모두 투명, 내용 면은 불투명 → **기본값 켬 유지**. 1회차는 비교 창이 빈 캡처(창 배경과 신호등만)라 sidebarDelta 2로 잘못 나왔다(하네스: 같은 자리에 겹친 창은 Chromium이 그리지 않음 → 2회차는 메인 창을 숨기고 찍음) |
| 3 메뉴 막대 | `Learn`(System Events 이름은 비패키지라 `Electron`) · 파일 · 편집 · 보기 · 이동 · 윈도우 · 도움말. `m3-09-menu-view-*.screen.png`에 "사이드바 보기/숨기기 ⌃⌘S" | 통과. 단 보기 메뉴에 **"전체 화면"이 두 번**(`fn F`와 `⌃⌘F`) — macOS가 붙이는 전체 화면 항목과 우리 `togglefullscreen`이 겹친다(아래 발견) |
| 4 실제 단축키 | ⌃⌘S 두 번(숨김 → 보임), PDF에서 ⌘1 → 라이브러리: `ok` | 통과 |
| 5 창 상태 | 닫기 직전 (40, 65, 960×604) → 재시작 후 (40, 65, 960×604) | `windowStatePersistence`가 macOS에서 그대로 복원 → **Step 10 대체 구현 불필요**. 1회차는 1024pt 화면에 x 40·폭 1000을 요청해 복원이 x 24로 화면 안에 맞췄고(y·크기는 정확), 2회차는 요청 폭 944가 최소 폭 960보다 좁아 960이 됐다(둘 다 하네스, 9b7a1a5에서 최소 크기와 작업 영역에 맞춤) |

이어 받은 확인(Task 6·7):
- **비활성 단축키**: 라이브러리에서(라이브러리로 돌아가기 비활성) 실제 ⌘1 → 창 1개 그대로, 라이브러리 표 그대로, `[app]` 콘솔 오류 없음. 통과.
- **시트의 실제 ↩·esc**(System Events `key code` 36·53, 키 창은 시트): 중복 시트 ↩ → 83ms에 닫힘, 항목 3개 그대로(건너뛰기), 가져오기 메뉴 다시 켜짐. 단축키 시트 esc → 22ms에 닫힘. 통과.
- **이유 있는 비활성 컨트롤의 초점 고리**: PDF 1쪽의 이전 쪽(`첫 쪽입니다`)에 키보드 초점 → `data-focus-visible`, 고리 solid 2px `--focus`, 단추 불투명도 1(아이콘만 0.4). 창 캡처 뒤에도 같음. `m3-10-soft-disabled-focus.window.png`.
- **치명 화면**: 위 52px 띠(`.fatal-drag`)가 `drag`, 신호등 아래(24, 26)와 오른쪽 끝 모두 띠 안이고 `no-drag` 요소 없음(맨 위 요소는 `app-region`이 없는 가운데 정렬 상자라 끌기를 막지 않는다). `m3-11-fatal.window.png`. 임시 폴더가 홈 밖(`/var/folders/…`)이라 경로가 `~`로 줄지 않는 것은 예상대로.
- **Finder에서 보기**(행 컨텍스트 메뉴 → 레지스트리 → `shell.showItemInFolder` 1회): 210ms(1회차 168ms) 뒤 맨 앞 앱이 Finder. 통과.
- **리더 열기 지연**(페이지 안 `performance.now()`, 보고만): PDF는 클릭부터 캔버스 표시까지 14ms(1회차 29), 빈 내용 구간(ViewerHost의 IPC 1회 왕복)도 그 안. 재생할 수 없는 동영상은 내용이 다시 차기까지 86ms(48), 안내가 보이기까지 896ms(1,312) — 미디어 오류가 늦게 온다.
- **VoiceOver**는 러너에서 돌릴 수 없다: 실기에서 손으로 확인하는 항목이다(아래 "남은 실기 확인 항목").

보정: 없음(신호등 토큰, 비브런시 기본값, 창 상태 대체 구현 모두 측정값이 기준 안). 다음 macOS 실행(Task 14)에서 9b7a1a5의 창 상태 판정이 통과하는지 본다.

발견(디자인 비평·후속 작업 판단용):
- 시트(중복·단축키)가 도구 막대 아래에 붙지 않고 창의 세로 가운데에 뜬다(`m3-07`·`m3-08-*.screen.png`). `setSheetOffset(52)`가 이 macOS에서 시트 위치를 정하지 않는 것으로 보인다.
- 보기 메뉴의 "전체 화면" 중복(`fn F`, `⌃⌘F`).
- 같은 자리에 겹친 두 번째 앱의 창은 캡처가 늦게 갱신된다(2회차 비교 창 캡처에 첫 그림의 빈 목록이 찍힘. 표본 두 점은 빈 영역이라 판정에는 영향 없음).
- Linux E2E는 Xvfb 화면을 1920×1200으로 키웠다: 숨긴 제목 막대(프레임 없는 창)는 화면과 크기가 같으면 Chromium이 1px 줄여, 1440×900 화면에서는 투어의 1440×900 뷰포트를 만들 수 없다. 증거 하네스(Linux)는 1440×900 그대로.

## M3 창 크롬 수정 1회차 (run 39629607271 · 39631541294, 2026-10-21, macos-15 arm64, `suite=evidence`, 3분 + 3분)

디자인 비평(critic-t8 round1)의 M1(다크·비활성 캡처가 없었음) 이후 다시 잰 값. 아래는 run 39631541294, 증거는 `evidence/m3-chrome-2/39631541294/`.

- **정직한 다크**: 모든 실행이 `colorScheme: null`로 페이지가 테마 설정을 따른다. 다크 `.page.png`의 내용 면 = 다크 `--bg-content`(24,26,27). 이전 두 실행의 "다크"는 다크 재질 위의 라이트 페이지였다.
- **신호등(기하 중심, n3)**: 닫기 (25.0, 26.0), 확대 x 65.0 — 52px 막대 세로 가운데. 토큰 그대로.
- **비브런시 재질과 사이드바 글자(M2)**: 라이트 재질 246,246,246 · 다크 56,56,56(`#383838`). 다크에서 3차 글자 4.39:1(기본 토큰이면 2.74:1), 선택 행 개수 6.57:1, 1차 9.84:1. 라이트 3차 3.65:1, 선택 행 개수 5.08:1. 모두 8.3 기준 이상.
- **비활성 창**(Finder를 앞으로, 창에 포커스를 주지 않고 캡처): 닫기 단추 회색(라이트 219,219,219 · 다크 53,53,53), 사이드바 목록의 강조 선택이 중립 채움으로 바뀜. 다크 비활성에서는 재질이 거의 검정으로 어두워진다(`m3-03b`).
- **메뉴**: 보기에 전체 화면이 하나라고 판정했으나 이는 닫힌 메뉴의 System Events 목록으로 센 잘못된 판정이었다(열린 메뉴에는 둘 — 수정 2회차 R2-1에서 바로잡음). 이름은 상태에 따라 "사이드바 가리기"/"사이드바 보기"(m2, System Events와 Electron이 같은 값). 파일은 "윈도우 닫기"(n4). AppKit이 스스로 붙이는 항목은 비패키지 앱이라 영어: 파일 "Close All"(⌥ 대체 항목), 편집 "AutoFill", "Start Dictation…", "Emoji & Symbols" — 한국어 지역화를 선언한 패키지 앱(P6)에서 다시 본다.
- **툴팁(m1)**: 메뉴로 사이드바를 두 번 접고 펴도 툴팁 없음. 메뉴 막대 메뉴가 열리면 `nativeMenu` 신호가 오고 닫힘까지 짝이 맞는다(열기·닫기 3쌍).
- **실제 키**: 중복 시트 ↩ 133ms(건너뛰기, 키를 보낸 뒤에 닫힌 것만 인정), 단축키 시트 esc 76ms, 라이브러리의 비활성 ⌘1 무시, ⌃⌘S·⌘1 `ok`, Finder에서 보기 139ms.
- **창 상태**: 닫기 직전 (40, 65, 960×604) = 재시작 후. 9b7a1a5의 요청도 그대로 받아들여짐.
- **글꼴(n6)**: 600 Latin 제목("sample")이 `.SFNS-Bold`로 그려진다(한글은 Apple SD Gothic Neo SemiBold) — Chromium이 600을 SF Bold로 고른다. 디자인 판단 필요.
- **리더 열기 지연(보고만)**: PDF 23ms, 재생할 수 없는 동영상 안내 652ms.
- **찾은 앱 결함**: 시트가 닫힌 뒤 메인 창이 키 창(`isFocused()` true)인데 마지막 windowState 푸시는 "비활성" — macOS는 시트가 끝날 때 부모를 다시 키 창으로 만들면서 Electron 'focus'를 내지 않는다. 그 결과 선택이 중립색으로 남고 툴팁이 막혔다(판정 3개 실패의 원인). 38e3a9e: 시트 창이 닫히면 main이 부모 상태를 다시 읽어 보낸다. macOS 확인은 Task 14 실행.
- VoiceOver는 여전히 실기 수동 확인 항목이다.

## M3 창 크롬 수정 2회차 (run 39640208719 · 39642950406, 2026-10-21, macos-15 arm64, `suite=evidence`, 5분 + 4분)

비평 2회차(critic-t8 round2)의 R2-1(보기에 전체 화면이 여전히 둘, 닫힌 메뉴의 System Events 목록으로 센 판정은 하나라고 보고)과 R2-2–R2-6, n6. 증거: `evidence/m3-chrome-3/39642950406/`(확인), `evidence/m3-chrome-3/39640208719/`(실험).

- **열린 메뉴로 센다**: 판정은 이제 열린 보기 메뉴 캡처의 픽셀로 글자 행과 구분선을 센다(`tests/evidence/menu-rows.ts`, 단위 테스트는 run 39631541294 캡처 조각에서 전체 화면 행 2개). 열린 메뉴의 System Events 목록도 기록하는데, **열린 상태에서도 AppKit이 덧붙인 행을 보여 주지 않는다**(2행일 때도 이름은 하나).
- **R2-1 실험(run 39640208719, 클릭 캡처를 같은 계수기로 셈)**:
  - (b) Electron `togglefullscreen` 역할(단축키 지정 없음): **2행** — "전체 화면 시작 fn F", "전체 화면 시작 ⌃⌘F". 두 행 모두 우리 제목이고 상태 이름도 함께 바뀐다: AppKit이 `toggleFullScreenMode:` 항목의 사본을 보이게 띄운다(Electron #49074는 숨은 사본만 지운다). 이전 `registerDefaults`는 아무 효과가 없었다.
  - (a) 우리 항목 없음: **0행** — AppKit은 아무것도 넣지 않는다. 그러니 fn F 행은 AppKit 자신의 "Enter Full Screen"이 아니었다.
  - (c) 역할 없는 우리 항목(⌃⌘F, 메인 창 전체 화면 토글) + 앱 기본값 `NSFullScreenMenuItemEverywhere = false`: **1행**.
  - 이 실행에서 변형 앱이 앞으로 오지 못해(같은 "Electron" 앱이 이미 앞에 있음) 실제 ⌃⌘F 판정이 비었다 → (c)를 제품 경로로 두고 run 39642950406의 주 세션이 확인했다.
- **확인(run 39642950406, 판정 35/35)**:
  - 보기는 사이드바가 보일 때·가려졌을 때·전체 화면에서 모두 **1행**(패널 y 25–90). 이름은 "전체 화면 시작" → 실제 ⌃⌘F로 들어가면 "전체 화면 종료"(m3-09f) → 다시 ⌃⌘F로 나온다.
  - 38e3a9e: 시트가 닫히고 255·275ms 안에 활성으로 돌아오고 선택은 다시 강조색.
  - 툴팁: 메뉴로 접고 펴도 없음 [0, 0]. m3-10의 비활성 이유 툴팁 "이전 쪽 · 첫 쪽입니다" 다시 보임.
  - 비활성 창: 키보드 커서 없음, 도구 막대 제목·사이드바 행 아이콘이 `--text-secondary`.
- **하네스 남은 점(Task 14)**: 다크 재질 위 툴팁(m3-14)과 메뉴 아래 툴팁은 DOM으로는 열려 있었지만, 캡처 직전 `focusApp`이 창을 잠깐 비활성으로 만들어 툴팁이 닫혔다(푸시 기록에 "unfocused"가 메뉴 열림보다 먼저). 6847751에서 앞으로 가져온 뒤 다시 포커스하지 않게 고쳤다 — Task 14 실행에서 확인한다.
- **Finder 기준**(`ref-finder-*`, 같은 러너):

  | 상태 | 제목 막대 면 → 제목 글자 | 사이드바 면 → 글자 | 사이드바의 가장 짙은 색(아이콘) |
  |---|---|---|---|
  | 라이트 활성 | 254 → 77 | 248 → 73 | (10,122,255) 강조 파랑 |
  | 라이트 비활성 | 236 → **172** | 236 → 34 | (236,204,162) 회색에 가까움 |
  | 다크 활성 | 38 → 233 | 56 → 255 | 강조색 |
  | 다크 비활성 | 20 → **85** | 23 → 255 | (27,64,104) 흐림 |

  Finder는 비활성에서 제목을 크게 흐리고(라이트 172/236), 사이드바 아이콘의 강조색을 뺀다. 사이드바 글자는 그대로다. 우리 R2-3(제목 `--text-secondary`, 아이콘 회색)과 방향이 같고 Finder가 더 흐리다 — 비평이 판단한다.
- **n6(semibold)**: 15px에서 잉크 합은 라틴 500 166 · 590 264 · 600 209 · 700 235, 한글 500 209 · 590 237 · 600 236 · 700 265.
  - 라틴 600은 CDP 이름만 `.SFNS-Bold`이고 잉크는 500과 700 사이다(가변 글꼴의 중간 굵기).
  - 라틴 590은 `.SFNS-Regular`인데 잉크가 700보다 많아 합성 굵게로 보인다.
  - 한글 590은 600과 같다(Apple SD Gothic Neo SemiBold).
  - 결론: **600 유지**(spec 4에 기록).
- 그 밖(두 실행 같음):
  - 다크 시트(m3-07b)와 Finder 참고 캡처 4장.
  - 편집의 AppKit 항목은 여전히 영어(비패키지).
  - 열기 지연: PDF 40ms, 재생 불가 안내 657ms.

## M3 창 크롬 수정 3회차 (run 39652039788 · 39653189858, 2026-10-21, macos-15 arm64, `suite=evidence`, 4분 + 4분)

비평 3회차(critic-t8 round3)의 R3-1–R3-6과 재검토의 잔여 2건. 증거: `evidence/m3-chrome-4/39653189858/`(최종), `evidence/m3-chrome-4/39652039788/`(1차). 판정은 1차 40/40, 2차 41/41(m3-09h 픽셀 판정 추가).

- **R3-1 전체 화면 왕복**: ⌃⌘F 전 `getBounds()`와 나온 뒤가 같고 작업 영역 안이어야 한다. 두 실행 모두 전 = 후 = (0, 25, 1024×681), 작업 영역 (0, 25, 1024×684). 이전 run 39640208719·39642950406에서는 창이 1440×900을 요청해 보일 때 macOS가 화면에 맞췄다가, 전체 화면에서 나올 때 요청한 틀로 돌아가 x −416, 너비 1440이 됐다. 같은 판정이었다면 같지도 않고 안에도 없어 실패했다. 이제 기본 틀이 작업 영역에 맞춰지고(`defaultFrame`), 나온 뒤에는 들어가기 전 틀을 다시 적용한다(`frameAfterFullScreen`). 캡처는 m3-09g(창·화면).
- **R3-5 전체 화면 + 사이드바 가림**: 도구 막대 왼쪽 여백 12(신호등이 없으니 84가 아님). 1차의 m3-09h는 러너의 포인터가 (10, 10)에 있어 메뉴 막대와 제목 띠(신호등, 창 제목 "내 라이브러리")가 드러난 채였다. 2차는 포인터를 (512, 620)으로 옮긴 뒤 찍었고, 창 캡처 왼쪽 위에 닫기 버튼 빨강이 0픽셀(1차는 112)이다. 창 제목은 보기를 따른다: 윈도우 메뉴의 창 이름과 제목 띠가 "내 라이브러리".
- **R3-2/R3-4 키 창과 메인 창**:
  - 다른 앱이 앞에 있으면 키도 메인도 아니다. 도구 막대 제목·개수·아이콘·가져오기 버튼, 사이드바 섹션 이름·행 이름·개수가 `--text-inactive`(primary 30%)이고, 행 아이콘은 이 실행 당시 `--accent-text-inactive`(라이트·다크 모두 판정). 다듬기 라운드에서 그 토큰을 없앴다: 지금은 행 아이콘이 `--accent-text`를 `--opacity-inactive`로 통째로 옅게 하고, 선택 행 글자는 `--text-inactive-selected`(primary 35%)다(Task 14 실행에서 확인).
  - 그린 제목의 잉크: 라이트 180 on 246 = **1.90:1**(Finder 172 on 236 = 1.92), 다크 95 on 36 = **2.44:1**(Finder 85 on 20 = 2.47).
  - 중복 시트 아래에서는 키가 아니지만 메인이다: 링·커서 없음, 크롬은 흐리지 않음(제목 = `--text-primary`).
- **R3-3/R3-6 Finder 기준(다운로드 폴더, 사이드바에 선택 행)**: 요소별 측정값(면 → 잉크, 대비). 실색 = 극값 ±2 안에 20픽셀 이상.

  | 상태 | 도구 막대 면 | 제목 | 도구 막대 글리프 | 섹션 머리 | 행 글자 | 행 아이콘 | 선택 행(면 → 글자) |
  |---|---|---|---|---|---|---|---|
  | 라이트 활성 | 255 | 77, 8.45 | 115, 4.74 (실색 아님 16px) | 182 on 246, 1.88 | 73, 8.33 | (10,122,255), 3.71 | 221 → 66, 7.4 |
  | 라이트 비활성 | 236 | **172, 1.92** | 172, 1.92 (실색 아님 18px) | 172 on 235, 1.90 | **172, 1.92** | (167,200,240), 1.46 | 211 → **147, 2.05** |
  | 다크 활성 | 38 | 233, 12.46 | 166, 6.22 (실색 아님 16px) | 121 on 56, 2.69 | 235, 9.84 | (26,148,255), 3.75 | 81 → 238, 6.84 |
  | 다크 비활성 | 20 | **85, 2.47** | 84, 2.43 (실색 아님 17px) | 85 on 20, 2.47 | **85, 2.47** | (27,64,104), 1.74 | 46 → **111, 2.70** |

  Finder는 비활성에서 제목·글리프·섹션 머리·행 글자를 같은 회색(라이트 172, 다크 85)으로 흐리고, 아이콘은 색상을 남긴 채 흐린다. **선택 행의 글자도 흐린다**(라이트 147 on 211, 다크 111 on 46). 우리는 브리프대로 선택 행 글자를 primary로 두었다 — 비평 4회차가 정한다. 도구 막대 면도 비활성에서 255 → 236(라이트), 38 → 20(다크)으로 바뀌지만, 우리 도구 막대 면은 비활성에서도 바뀌지 않는다(비활성 라이트 246).
- **R3-6 메뉴와 툴팁**:
  - 윈도우(m3-17): 최소화, Minimize All, 확대/축소, Zoom All, Fill, Center, Move & Resize ▸, Full Screen Tile ▸(타일 배치 하위 메뉴), Remove Window from Set, 모두 앞으로 가져오기, Arrange in Front, ✓ 내 라이브러리. **전체 화면 명령은 없다.**
  - 다크 재질 위 툴팁(m3-14): 캡처의 툴팁 상자 안 70%가 툴팁 바탕색.
  - 열린 툴팁 위로 보기를 클릭해 연 캡처(m3-18, 다크): 0%. 메뉴가 열리기 전에 창이 비활성이 된 적 없음. 수정 2회차가 Task 14로 넘긴 확인이 여기서 끝났다.
- **n6 비교 띠**(m3-16, page 이미지): "sample", "라이브러리"를 500 / 590 / 600 / 700으로. 수치는 수정 2회차와 같다(라틴 590이 가장 굵어 보이고 600은 그보다 가늘다).

## M3 셸 (Task 14, 2026-10-22–23, macos-15 arm64)

Task 14의 macOS 실행. 마지막 `all` 실행(**run 39920413383, 18efa56 — PR의 최종 코드**)이 녹색이다: 증거 30/0, 셸 판정 65/65, 기능 E2E 129 통과 · 0 실패 · 10 건너뜀(Linux 전용과 시각 투어), 데모는 첫 시도에 녹화됐다(아래 "4·5차 실행"). 아래 셸 판정 값·데모 절은 3차(run 39892840988, b156e77)에서 옮긴 것이고, 4·5차에서 바뀐 값은 "4·5차 실행" 절에 있다. 러너: 이미지 macos-15-arm64 20260907.0337.1, Apple M1 (Virtual), macOS 15.7.9, 1024×768 @1x. 아래 값은 모두 `evidence/m3/39892840988/evidence/evidence-results/`의 JSON(`m3-shell.json`, `perf.json`, `open-latency.json`, `theme-switch.json`, `spikes.json`, `e2e-report.json`)과 데모 파일에서 옮겼다.

### 실행 기록 (이어서)

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 15 | [39729419115](https://github.com/baebae0502/learn/actions/runs/39729419115) | 10-22 05:41 | demo / 아니오 / e547c6b (Task 13) | 393초 → 7분 | **성공**: Mac 데모 분기 첫 확인(화면 1600×900 전환과 복원, CGEvent 커서, 이름 바꾼 Learn.app, Dock, 전체 화면, Finder) |
| 16 | [39779536146](https://github.com/baebae0502/learn/actions/runs/39779536146) | 10-22 12:35 | all / 예 / 2a7f918 | 957초 → 16분 | 실패: 데모 녹화 유실, 판정 5개, 기능 E2E 7개(아래 "1차 실행") |
| 17–22 | [39785581887](https://github.com/baebae0502/learn/actions/runs/39785581887) · [39788948612](https://github.com/baebae0502/learn/actions/runs/39788948612) · [39792501184](https://github.com/baebae0502/learn/actions/runs/39792501184) · [39795175858](https://github.com/baebae0502/learn/actions/runs/39795175858) · [39796931020](https://github.com/baebae0502/learn/actions/runs/39796931020) · [39799538851](https://github.com/baebae0502/learn/actions/runs/39799538851) | 10-22 13:17–14:52 | 진단 t14-diag1–6(demo 탐침 · e2e · evidence · demo · evidence+3 spec · evidence) | 460 · 394 · 251 · 354 · 318 · 279초 → 8 · 7 · 5 · 6 · 6 · 5분 | 진단(1차 실행 수정 라운드): 녹화 유실 원인 탐침, 기능 E2E와 판정 재확인 |
| 23 | [39884763777](https://github.com/baebae0502/learn/actions/runs/39884763777) | 10-23 01:34 | all / 예 / d119c0d | 936초 → 16분 | **성공**: 증거 29/0, 판정 64/64, E2E 124/0/10. 데모에 앱 결함 하나(성공 토스트가 닫히지 않음, b2f0e55에서 고침) |
| 24 | [39892840988](https://github.com/baebae0502/learn/actions/runs/39892840988) | 10-23 03:02 | all / 예 / b156e77 | 963초 → 17분 | **성공**: 증거 29/0, 판정 64/64, E2E 127/0/10, 데모 첫 시도 녹화 |
| 25 | [39913204254](https://github.com/baebae0502/learn/actions/runs/39913204254) | 10-23 06:43 | all / 예 / 7175385 (최종 리뷰 수정) | 981초 → 17분 | **성공**: 증거 30/0, 판정 65/65(기본 앱 조회 추가), E2E 128/0/10, 데모 첫 시도 녹화 |
| 26 | [39920413383](https://github.com/baebae0502/learn/actions/runs/39920413383) | 10-23 07:49 | all / 예 / 18efa56 (잔여 수정, 최종) | 935초 → 16분(공개 저장소: 무료) | **성공**: 증거 30/0, 판정 65/65, E2E 129/0/10, 데모 첫 시도 녹화 |

**합계: macOS 26회, 179분.** M0 5회 · M2 1회 · M3 20회. M3은 Task 8 창 크롬 8회(30분), Task 13 데모 1회(7분), Task 14 11회(119분: `all` 5회 82분, 진단 6회 37분). fixture 잡(ubuntu)은 run마다 1분(×1).
- **한도**: 비공개 저장소일 때는 macOS 1분이 포함 분 10분, Linux 1분이 1분으로 같은 월 2,000분에서 빠진다. 25차(run 39913204254)까지 macOS 166분(1,660) + Linux CI 약 373분으로 2026-10 한도를 다 썼다(이 문서의 이전 합계는 macOS만 셌다). 계정의 Actions 예산이 $0(사용 차단)이라 과금은 없었다.
- **2026-10-23 공개 전환**: 저장소를 공개한 뒤로 GitHub 호스트 러너(macOS 포함)는 무료다. 26차(run 39920413383)는 공개 뒤 실행이다.

### 1차 실행에서 2차까지 (run 39779536146 → 39884763777)
- **데모 녹화 유실**: `screencapture -v`가 1600×900 전환 뒤 8.1초 만에 종료 1("capture error")로 끝났다. 탐침 run 39785581887에서 같은 모드로 12초 녹화 5개(커서 이동 0·30·60·120 Hz)가 모두 성공했고, 성공한 녹화도 같은 `IOServiceMatchingfailed … AppleM2ScalerParavirtDriver` 줄을 남긴다. 그래서 그 줄은 원인이 아니며, 원인은 가상 디스플레이 캡처의 일시 실패다. 대응(b0f6d32, 68369e2):
  - 데모 시작 전 종료, 파일 없는 끝, 부분 파일, 프레임 없는 화면 캐스트를 모두 유실로 본다;
  - 유실되면 같은 모드로 한 번 더, 그다음 러너의 원래 모드로, 마지막으로 메인 창의 CDP 화면 캐스트로 다시 녹화한다(560초 예산, 한 번에 320초 이상 남을 때만). 마지막 계획까지 잃으면 테스트가 실패한다;
  - 화면 모드·Dock·바탕 화면 복원은 시험 시간 초과 뒤에도 `afterAll`이 돌린다;
  - 증거 단계 최악: 285 + 620 + 45 = 950초(제한 960초).
- **판정 5개**: 하네스 4개(툴팁 포커스 단계, 메뉴 행 세기 임계값, 남은 열기 대화상자 스텁)와 앱 결함 1개(⌃⌘S 뒤 툴팁이 남음, 9840eda·20a204d·152f05a).
- **기능 E2E 7개**: macOS 값으로 고친 테스트 5개(앱 홈은 macOS에서 실제 홈 — `HOME`을 따르지 않음, 비브런시 창 배경은 투명, 1024 화면, 비활성 재질), 실제 접근성 결함 1개(⌘/ 시트 본문이 스크롤되는데 키보드로 닿지 않음, 5dd1700), 예상 실패 1개(전체 화면 진입 중 해제 경합, `test.fail`).
- **1차 비평의 minor**: 남는 툴팁(m1), 설정 창 자기 시트 아래의 링(m2, 13e7645), 768 높이 ⌘/ 시트(m3), 앱 메뉴 "Learn 정보" → **"Learn에 관하여"**(m4, c28acc5 — 위 M2 절의 "Learn 정보"는 그때 기록이라 그대로 둔다).

### 셸 판정 값 (run 39892840988)
- **신호등과 84 여백**: 닫기 단추 중심 (25, 26), 초록 오른쪽 끝 71 < 84(`trafficLights`). 접은 도구 막대 왼쪽 여백 84, 오른쪽 12(오버레이 env 없음). 전체 화면에서 사이드바를 가리면 12(신호등 없음).
- **비브런시**: 사이드바 246(재질) 대 불투명 대체 238,241,243 → `sidebarDelta` 8, 내용은 255 그대로(`contentDelta` 0). 다크 재질 56 > 도구 막대 36 > 내용 24.
- **메인이 아닐 때**: 도구 막대 캡처 236(라이트) / 20(다크), 회색 신호등 219 / 53, 다크에서 사이드바 경계와 도구 막대 아래 선이 (0,0,0). 선택 행 글자 대비 2.02:1 / 2.70:1(Finder 2.05 / 2.70).
- **실제 단축키**(System Events 키 입력): ⌃⌘S와 ⌘1이 네이티브 메뉴에 닿는다. 라이브러리에서 비활성인 ⌘1은 아무것도 하지 않는다. 중복 시트의 실제 ↩은 건너뛰기(93ms), 단축키 시트의 실제 esc는 닫기(85ms). 기능 E2E `platform.spec.ts` "⌘O (파일 가져오기…) opens the dialog exactly once" 통과.
- **창 상태 복원**: (40, 65, 960×604)를 요청 → 닫기 전 같은 값 → 재시작 뒤 같은 값. 전체 화면 왕복은 기본 틀(0, 25, 1024×684)·사용자 틀·확대된 창 모두 원래 틀로 돌아온다.
- **SF 글꼴**: 도구 막대 제목 "내 라이브러리"는 `.SFNS-Bold`(라틴)와 `AppleSDGothicNeo-SemiBold`(한글). 굵기 탐침은 Task 8과 같다(라틴 600 잉크 209, 590 264, 한글 600 236).
- **나머지 판정(9.10)**: 파일 메뉴 "윈도우 닫기", 윈도우 메뉴에 전체 화면 항목 없음, 보기에 전체 화면 행 하나(사이드바 두 상태와 전체 화면에서), 전체 화면에서 포인터를 치우면 신호등·제목 띠가 도구 막대를 덮지 않음, 치명 화면 위 띠로 창 끌기, Finder에서 보기 → Finder가 앞으로(172ms), 비활성 시 링 없는 포커스와 이유 툴팁, 메뉴 토글 뒤 툴팁 0개(키보드 2회·포인터 2회), 시트 아래 창은 메인 유지, 다크 재질 위 툴팁이 캡처에 있음(첫 캡처, 70%), 메뉴가 열린 툴팁을 닫음(0%) — 모두 통과.
- **설정 창**: ⌘, 실제 키 입력으로 600폭 "설정" 창, 아래 메인 창은 키도 메인도 아님. 폴더 선택 패널과 재시작 확인이 설정 창의 시트로 뜨고 그 아래 설정 창은 메인이지만 키가 아니다(링 없음, `underSheet.notKey` true). 실제 esc로 취소하면 다시 키. 전체 화면 위에서 ⌘,도 같은 Space에 보인다.
- **패키지·메뉴 언어**(스파이크 5·6): 패키지 앱이 "Learn"으로 실행되고, `-AppleLanguages (ko)`에서 AppKit이 넣는 항목도 한국어다("Korean as built: no bundle change needed").

### 성능 (참고값, 판정은 기준 장비)
- **냉시작 중앙값**(`perf.json`, 실행 5회): app-ready 683ms, 창 표시 575, 첫 페인트 521, main 준비 193(이전 Mac 실행 611 / 520). 같은 head의 Linux CI(ubuntu, Xvfb)는 app-ready 555ms, 이 서버는 882ms. 1.5초 예산(AC16)은 기준 장비(Apple Silicon 16 GB)에서 판정한다.
- **번들**: JS 2,607,919 B, PDF.js 워커 1,264,342 B, CSS 84,428 B, 글꼴(Pretendard) 2,057,688 B.
- **시트·설정 창 열기**(`open-latency.json`, 메뉴 클릭 → 창 표시, main 시계; 목표 250ms):

  | 실행 | ⌘/ 시트 중앙값(5회) | 설정 창 중앙값(5회) | 새 세션 첫 열기(3세션 중앙값) |
  |---|---|---|---|
  | 1차 run 39779536146 | 274ms (439, 267, 274, 268, 309) | 224ms | — |
  | 2차 run 39884763777 | 292ms (311, 215, 257, 292, 308) | 197ms | — |
  | 3차 run 39892840988 | **311ms** (349, 275, 330, 311, 286) | **245ms** (289, 208, 245, 207, 270) | 시트 329ms, 설정 284ms |
  | Linux CI 39892159224 (b156e77) | 225ms | 222ms | 251 / 263ms |

  ⌘/ 시트 중앙값은 세 실행 모두 **목표 250ms를 넘는다**(2배 실패선 500ms 안). 체크리스트 7.1 규칙대로 **보고만 하고 고치지 않았다**. 데모 영상에서 본 첫 열기: 2차 ⌘/ 1.20초 · 설정 0.87초, 3차 ⌘/ 0.48초 · 설정 0.38초(키·메뉴 제목 깜박임부터 창의 첫 프레임까지). Linux에서 새 세션 첫 열기는 HEAD가 e547c6b보다 60–70ms 빠르다(회귀 아님). 줄이는 방법(시트·설정 렌더러 미리 띄우기)은 M4 입력이다.
- **테마 전환**(`theme-switch.json`, 다크 → 라이트 → 다크): 클릭부터 페이지 표시 16–27ms, 네이티브 테마 적용 37–42ms, `nativeTheme` updated 47–53ms, 세 번 모두 `nativeAppliedBecause: shown`. 2095fba부터 **크로스페이드는 어느 플랫폼에서도 쓰지 않는다**: 2차 영상에서 View Transition의 첫 프레임이 늦어 네이티브 제목 막대·사이드바가 웹 내용보다 183–283ms 먼저 어두워졌다. 3차 영상(60fps)에서는 웹 내용이 먼저 한 프레임에 바뀌고(120.717초) 네이티브 부분이 3프레임 뒤(120.767초) 따라온다 — 밝은 내용 위의 어두운 제목 막대 프레임은 없다.
- **리더 열기 빈 화면**(`openLatencyMs`): PDF 5ms(준비 20ms), 재생 불가 안내 9ms(준비 102ms) — 보이지 않는다.

### 데모 (run 39892840988)
- artifact `demo-m3-39892840988`, 파일 `m3-demo.final.mov`: 174.5초, 1600×900, H.264, 60fps, 장 17개 내장. 첫 시도(같은 화면 모드, `screencapture`), `notes` 없음, 커서 `system`, 네이티브 키 13회.
- 장 목록(`m3-demo.chapters.txt`, 영상 시각):

  | 시각 | 장 |
  |---|---|
  | 0:02 | Learn을 처음 열면 빈 라이브러리가 가져오는 방법을 안내합니다. |
  | 0:06 | 파일을 창으로 끌어 오면 창 전체가 놓을 곳이 됩니다. ⌥ 키를 누르고 있으면 연결로 바뀝니다. (끌기는 스크립트로 재현합니다) |
  | 0:16 | 놓으면 사본으로 가져오고, 결과를 알림으로 보여 줍니다. |
  | 0:21 | ⌘O 키로도 가져올 수 있습니다. (데모에서는 파일 선택 창을 건너뜁니다) |
  | 0:26 | F6 / ⇧F6 키로 사이드바, 표, 알림 패널 사이를 옮겨 다닙니다. |
  | 0:36 | PDF를 열어 다음 쪽으로 넘깁니다. |
  | 0:46 | ⌃⌘F 키로 전체 화면에 들어가도 위쪽 제목 띠에 지금 보는 화면의 이름이 나옵니다. |
  | 1:03 | 재생할 수 없는 동영상은 이유를 알리고 ‘Finder에서 보기’와 ‘기본 앱으로 열기’를 권합니다. |
  | 1:16 | ⌃⌘S 키로 사이드바를 접고, 경계를 끌어 폭을 바꿉니다. |
  | 1:33 | ⌘K 키로 여는 명령 팔레트는 초성으로도 찾습니다: ㅅㅈ → 설정. |
  | 1:42 | 설정은 따로 뜨는 창이고, 뒤의 메인 창은 흐려집니다. |
  | 1:46 | 밀도와 글자 크기는 메인 창에 바로 반영됩니다. |
  | 2:00 | 테마는 두 창이 함께 바뀝니다. |
  | 2:08 | 다크 모드에서도 같은 화면, 같은 정보입니다. |
  | 2:31 | 다른 앱이 앞에 오면 Learn 창은 비활성으로 흐려집니다. |
  | 2:38 | ⌘/ 키로 단축키 도움말을 엽니다. F6 / ⇧F6도 있습니다. |
  | 2:47 | Learn 둘러보기를 마칩니다. |
- 2차 실행 영상의 결함과 3차 영상에서 확인한 것(60fps 프레임):
  - 드롭의 성공 토스트("자료 8개를 가져왔습니다")가 2차에서는 끝까지 남았다(react-aria 토스트 타이머의 경합: 마감 직후, 타이머 작업보다 먼저 포인터가 토스트에 오면 남은 시간이 0 아래로 내려가 다시 시작하지 않는다). b2f0e55부터 우리 타이머가 센다. 3차에서는 16.82초에 나타나 21.45초에 닫힌다. 화면에 보인 시간은 4.6초다: 타이머가 첫 페인트가 아니라 마운트부터 셌다. eec201d부터 첫 페인트부터 센다(4차에서 다시 잰다);
  - ⌘W로 설정 창을 닫을 때 빈 본문 2프레임 → 3차는 제목 막대와 본문이 같은 프레임에 사라진다(aca0582);
  - 설정 창을 옆으로 옮기는 동작이 한 프레임 396px 점프 → 3차는 0.28초에 걸친 계단식 이동(da6be9c);
  - ⌘/ 시트: 도구 막대가 시트 첫 프레임보다 1프레임(17ms) 먼저 흐려진다(T13M-n4, 지각 불가);
  - Finder 창 680×380(목록 보기). 가로 스크롤 막대와 잘린 이름은 남았다;
  - 남은 것: PDF 다음 쪽 누름의 클릭 고리는 한 프레임(41.267)만 보였다. 첫 장 자막은 영상에 1.77초(불투명 1.42초) 있었다. 그 앞 3.42초 동안 영상에 움직이는 것이 없었다(페이지는 약 1.6초에 자막을 시작했다).
- 3차 실행(run 39892840988)의 Mac 비평(`critic-t14/mac3`, opus) 판정: **통과**. 차단 0, 주요 0, 부차 3, 사소 7.
  - 2차의 주요 결함 M1(드롭 토스트)은 Mac에서 닫혔다.
  - 부차 3은 다음과 같고, 모두 최종 수정 묶음에서 고쳤다(4차에서 확인):
    - m2: 첫 장 자막(행 7.9). Mac 사전 녹화를 4.5초로 늘리고, `finish-demo.sh`가 멈춘 머리를 0.5초로 자른다(a9766bf);
    - m4: 테마 전환 때 네이티브 사이드바·제목 막대가 페이지보다 3프레임(50ms) 늦다(행 7.3). 페이지가 바꾼 직후에 알린다(01d2312);
    - m5: ⌘O 토스트로 가는 포인터 이동(a9766bf).
  - 사소한 것도 같은 묶음에서 고쳤다:
    - n3: 클릭 고리(32b92c7);
    - n4: Finder 열 숨기기(a9766bf);
    - n5: 장 표시를 실제 파일 길이로 놓기(a9766bf);
    - n6: 드롭 뒤 0.55초 멈춤과 100ms 바쁨 문구. 표시를 더하고 고쳤다(36ad37d, eec201d). Mac 원인은 4차의 `drop-import.json`이 말한다;
    - n7: 불투명 비교 캡처(2a743b1).
  - 위 3차 영상 수치(테마, 토스트, 설정 창 이동·닫기, 시트)는 구현자가 60fps 프레임에서 잰 값이고, 비평의 값과 같다.

### 4·5차 실행 (run 39913204254 · 39920413383, 최종 리뷰 수정과 잔여 수정)
- **기본 앱으로 열기·Finder에서 보기**(최종 리뷰 I1): 관리형 사본의 저장 파일(`assets/<2>/<sha256>`, 확장자 없음)은 macOS에서 **TextEdit**로 열린다(LaunchServices 조회, 실행 없이). 이름 붙인 읽기 전용 사본(`derived/open/<assetId>/<제목>.<확장자>`)은 PDF → **Preview**, MP4 → **QuickTime Player**(5차, 종류마다 자기 경로로 확인). 4차는 PDF → Preview.
- **시트·설정 창 열기**(`open-latency.json`, 목표 250ms):

  | 실행 | ⌘/ 시트 중앙값(5회) | 설정 창 중앙값(5회) | 새 세션 첫 열기(3세션 중앙값) |
  |---|---|---|---|
  | 4차 run 39913204254 (7175385) | 518ms (585, 605, 518, 474, 402) | 282ms | 시트 521ms, 설정 357ms |
  | 5차 run 39920413383 (18efa56) | **300ms** (426, 300, 258, 275, 315) | **204ms** (204, 234, 197, 197, 215) | 시트 329ms, 설정 272ms |

  4차의 시트 값만 튀었다. 그 사이 시트 경로의 변경(`measure.ts`의 `executeJavaScript(…, false)`, ⌘/ 시트의 전체 화면 행)은 Linux에서 b156e77 · 7175385 · 7175385+`true`를 번갈아 10회씩 재도 차이가 없었고(시트 378.5–384ms, 첫 열기 444–450.5ms), 5차가 다시 300ms라 러너 편차로 본다. 5차도 ⌘/ 시트는 목표 250ms 위(보고만, M4 미리 띄우기 입력).
- **테마 전환**(5차, `theme-switch.json`): 네이티브 테마 적용 23–33ms, 세 번 모두 `shown`. 데모 60fps 프레임(다크 클릭, 탐침: 메인 사이드바·도구 막대·내용, 설정 제목 막대·본문·카드): 설정 페이지 119.517초 → 메인 페이지 119.550초(+2프레임) → 네이티브 부분(메인 사이드바 재질, 설정 제목 막대) 119.583초. **네이티브가 페이지보다 앞서는 프레임은 없다.** 메인 창은 자기 페이지 뒤 2프레임(허용 1–2) 안이고, 설정 창 제목 막대는 자기 페이지보다 4프레임(67ms) 늦다 — `nativeTheme`은 두 창에 한 번에 적용되므로 두 페이지가 같은 프레임에 바뀌어야 줄어든다(M4 입력).
- **드롭**(`drop-import.json`, 8개 파일): 4차 — 오버레이 지움 17ms, 응답 109ms, 토스트 363ms, 페이지 최장 프레임 간격 317ms, main 최장 정지 5ms. 5차 — 27 / 97 / 247ms, 프레임 간격 200ms, main 7ms, 바쁨 문구 없음. 3차 영상의 0.55초 멈춤은 main이 아니라 렌더러 쪽이다(M4에서 프로파일).
- **냉시작 중앙값**(`perf.json`): app-ready 4차 679ms, 5차 586ms.
- **데모**: 4차 175.7초, 5차 172.6초(artifact `demo-m3-39920413383`, `m3-demo.final.mov`, 1600×900, 60fps, 장 17개), 둘 다 첫 시도 녹화, `notes` 없음. 5차 장 목록은 3차와 같은 17장이고 시각만 몇 초 다르다(앞머리 자르기와 토스트 기다림).

## M4 표 스파이크 (Task 1, 2026-10-24, macos-15 arm64, `suite=perf`, 브랜치 `m4-spike`)

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 27(앞 기록의 마지막이 26) | [40034565009](https://github.com/baebae0502/learn/actions/runs/40034565009) | 10-23 22:35 | perf / 아니오 / 13e44c3 (Task 1 스파이크) | 213초 → 4분(공개 저장소: 무료) | **성공**: RAC 떨어짐(sort·select·keyboard·filter), TanStack 통과 → 결정 TanStack |

**합계: macOS 27회, 183분.** 값은 `evidence/m4-spike/40034565009/evidence/evidence-results/table-spike.json`·`table-spike-tanstack.json`, 결정과 표는 ADR-0004 "M4 표". 같은 실행의 `perf.json`·`open-latency.json`·`theme-switch.json`·`drop-import.json`은 M3 코드 그대로의 참고값이다.

## M4 작업별 실행 (브랜치 `m4-library`, macos-15 arm64)

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 28 | [40097296461](https://github.com/baebae0502/learn/actions/runs/40097296461) | 10-24 13:14 | library / 아니오 / 71bd6fc (Task 3 표) | 112초 → 2분(공개 저장소: 무료) | **성공**: 증거 테스트 4개, `m4-library.json` 확인 11개 모두 ok(실제 ⌘A, 비활성 창, 네이티브 열 메뉴 포함) |
| 29 | [40098108104](https://github.com/baebae0502/learn/actions/runs/40098108104) | 10-24 13:26 | library / 아니오 / a47d52e (Task 3 비활성 창 증거 수정 1) | 83초 → 2분(무료) | **실패**: 비활성 창 캡처는 맞게 찍혔으나(행 225,226,226, 도구 막대 236) 판정이 반투명 토큰 문자열과 비교 — 10/11 ok |
| 30 | [40098357693](https://github.com/baebae0502/learn/actions/runs/40098357693) | 10-24 13:29 | library / 아니오 / bf52a9e (수정 2) | 78초 → 2분(무료) | **실패**: 기준 PNG(포커스 없는 선택)를 라벨 폴더 밖에서 찾음 — 10/11 ok |
| 31 | [40098617639](https://github.com/baebae0502/learn/actions/runs/40098617639) | 10-24 13:33 | library / 아니오 / 1c9d1da (수정 3) | 70초 → 2분(무료) | **성공**: 증거 테스트 4개, 확인 11개 모두 ok — 비활성 창은 캡처 픽셀로 판정(행 = 포커스 없는 선택의 그려진 채움, 도구 막대 236) |
| 32 | [40100366921](https://github.com/baebae0502/learn/actions/runs/40100366921) | 10-24 13:57 | library / 아니오 / 0d8733b (Task 4 선택 → 명령) | 103초 → 2분(무료) | **실패**: 16/18 ok — 메뉴 캡처가 메뉴를 닫으려 보낸 여분의 Esc가 표의 선택을 지워(표의 Esc = 선택 해제) 실제 ⇧⌘R에 대상이 없었고, 다음 ⌘-클릭이 선택을 켰다 |
| 33 | [40100757864](https://github.com/baebae0502/learn/actions/runs/40100757864) | 10-24 14:02 | library / 아니오 / 3c9c9f4 (검사가 자기 행을 고른다) | 73초 → 2분(무료) | **성공**: 증거 테스트 5개, 확인 18개 모두 ok — 실제 ⇧⌘R이 네이티브로 고른 행을 보였다(이름 붙은 사본), 파일 메뉴 둘 다 켜짐/꺼짐, ⌘/ 시트 두 열·자연 높이 562 |
| 34 | [40105921816](https://github.com/baebae0502/learn/actions/runs/40105921816) | 10-24 15:12 | library / 아니오 / 3ee388f (Task 5 빠른 검색) | 104초 → 2분(무료) | **성공**: 증거 테스트 6개, 확인 23개 모두 ok — 실제 ⌘F 네이티브, 편집 메뉴의 빠른 검색은 역할 항목 뒤(그 뒤의 AutoFill·받아쓰기·이모티콘은 macOS가 붙인다), 앞 작업의 선택 검사 회귀 없음 |
| 35 | [40107292541](https://github.com/baebae0502/learn/actions/runs/40107292541) | 10-24 15:30 | library / 아니오 / 5db52b2 (Task 5 수정: 투어 경쟁, 균형 잡힌 빈 상태 문구, Linux 선택 색) | 106초 → 2분(무료) | **성공**: 확인 23개 모두 ok — 결과 없음 설명이 두 줄로 고르게 나뉜다(고아 어절 없음) |
| 36 | [40112125869](https://github.com/baebae0502/learn/actions/runs/40112125869) | 10-24 16:33 | library / 아니오 / 6babaff (Task 6 인스펙터) | 111초 → 2분(무료) | **성공**: 증거 테스트 7개, 확인 27개 모두 ok — 1024 창에서 항목 패널은 기본으로 접힘, 실제 ⌥⌘I가 네이티브로 열었다(320, y 52), 보기 메뉴의 "항목 패널 가리기 ⌥⌘I" |
| 37 | [40114025717](https://github.com/baebae0502/learn/actions/runs/40114025717) | 10-24 16:58 | library / 아니오 / e42c46c (Task 6 수정: 원본 없음 머리의 원인 표시, 검사가 실제 비교) | 93초 → 2분(무료) | **성공**: 확인 27개 모두 ok |
| 38 | [40117002928](https://github.com/baebae0502/learn/actions/runs/40117002928) | 10-24 17:38 | library / 아니오 / 8f8c26d (Task 7 정보 편집) | 119초 → 2분(무료) | **성공**: 증거 테스트 8개, 확인 30개 모두 ok — 실제 ⌘↩가 폼에 닿아 저장, 표시한 필드 앞에서 실제 ⌘W는 창을 닫지 않고 실제 ⌘Q는 종료를 취소(flush 기록 close·quit 모두 invalid) |
| 39 | [40118510941](https://github.com/baebae0502/learn/actions/runs/40118510941) | 10-24 17:57 | library / 아니오 / 7e434be (Task 7 수정 1: flush 안전, 막힌 떠나기의 포커스, 한 번에 저장 하나) | 100초 → 2분(무료) | **성공**: 확인 30개 모두 ok |
| 40 | [40119488421](https://github.com/baebae0502/learn/actions/runs/40119488421) | 10-24 18:10 | library / 아니오 / d325421 (Task 7 수정 2: 막힌 떠나기가 그리기를 기다리지 않고 바로 답함) | 119초 → 2분(무료) | **성공**: 확인 30개 모두 ok |
| 41 | [40123090917](https://github.com/baebae0502/learn/actions/runs/40123090917) | 10-24 18:57 | library / 아니오 / c031b33 (Task 8 사본 내보내기) | 130초 → 3분(무료) | **성공**: 증거 테스트 9개, 확인 35개 모두 ok — 저장 패널이 시트로 다운로드 폴더에서 열렸고, 바쁨 토스트가 949ms에 나타났다 |
| 42 | [40125361565](https://github.com/baebae0502/learn/actions/runs/40125361565) | 10-24 19:27 | library / 아니오 / 9b9987f (Task 8 수정: 라이브러리 안·원본 위 저장 거부, 한 번에 하나, 토스트 링크 위치) | 131초 → 3분(무료) | **성공**: 확인 35개 모두 ok |
| 43 | [40127825772](https://github.com/baebae0502/learn/actions/runs/40127825772) | 10-24 20:00 | library / 아니오 / 58800ab (Task 9 팔레트 자료 결과) | 140초 → 3분(무료) | **실패**: 팔레트 증거 테스트가 둘째 앱을 띄웠는데 공유 세션의 Electron이 맨 앞에 남아 실제 ⌘K 앞의 앞으로 가져오기가 실패 — 팔레트 확인과 PNG 없음 |
| 44 | [40130074939](https://github.com/baebae0502/learn/actions/runs/40130074939) | 10-24 20:30 | library / 아니오 / aa99063 (⌘K를 공유 세션에서) | 109초 → 2분(무료) | **성공**: 증거 테스트 10개, 확인 39개 모두 ok — 실행기 "검색 및 명령", 자료가 명령 위, 초성 예, 결과 없음에도 검색 행 |
| 45 | [40134381407](https://github.com/baebae0502/learn/actions/runs/40134381407) | 10-24 21:28 | perf / 아니오 / acca1f7 (Task 10 1만 항목과 드롭 프로파일) | 101초 → 2분(무료) | **성공**: 1만 항목 목록 IPC 중앙값 90, 첫 그리기 39, 입력→그리기 p95 30, 검색 p95 2.7, 스크롤 p95 18.7, 정렬 21, 항목 패널 18(ms) — 드롭 뒤 최장 프레임 간격 202ms(목표 100), 긴 프레임 항목 없음(`unmeasured`) → 수정 W·I |
| 46 | [40136294230](https://github.com/baebae0502/learn/actions/runs/40136294230) | 10-24 21:54 | perf / 아니오 / 3a3670b (Task 10 수정 W·I) | 145초 → 3분(무료) | **성공(목표 미달)**: 드롭 뒤 최장 간격 201ms, 원인 script, 가장 긴 프레임 1660ms(스크립트·스타일 0), 완료 토스트 1284ms — 목록 IPC 159·정렬 45처럼 수정과 무관한 값도 느렸다 |
| 47 | [40136585407](https://github.com/baebae0502/learn/actions/runs/40136585407) | 10-24 21:59 | perf / 아니오 / acca1f7 (임시 브랜치 `m4-t10-base`, 수정 전 비교) | 125초 → 3분(무료) | **성공**: 수정 전 코드에서도 최장 간격 166ms, 가장 긴 프레임 1121ms(스크립트·스타일 0), 완료 토스트 1341ms — 같은 현상 |
| 48 | [40136618624](https://github.com/baebae0502/learn/actions/runs/40136618624) | 10-24 21:59 | perf / 아니오 / 3a3670b (47과 같은 시각) | 113초 → 2분(무료) | **성공**: 최장 간격 132ms, 가장 긴 프레임 1462ms(스크립트 0, 스타일 1), 완료 토스트 1260ms — 판정: 원인을 알 수 없는 1.1–1.7초 프레임은 러너(GPU 없는 가상 Mac) 현상이고 수정 W·I의 효과는 이 잡음 속에서 가를 수 없다. 실기 Mac 확인으로 넘긴다 |
| 49 | [40142306581](https://github.com/baebae0502/learn/actions/runs/40142306581) | 10-24 23:20 | evidence / 아니오 / ab3eef6 (Task 11 창마다 다른 preload, 시트 부모 판정, main 문구) | 238초 → 4분(무료) | **성공**: 증거 테스트 16개(2개 건너뜀), `m3-shell.json` 확인 66개 모두 ok — m5: 시트 아래 메인 창은 메인으로 남고, 설정 창이 키를 가져가면 흐려지며, 시트가 키를 되찾으면 돌아온다; 시트·설정 창이 각자의 preload만으로 동작 |
| 50 | [40149289047](https://github.com/baebae0502/learn/actions/runs/40149289047) | 10-25 01:06 | perf / 아니오 / 910b7e0 (Task 12 미리 준비한 설정 창, 시트 측정, 같은 프레임의 테마) | 170초 → 3분(무료) | **성공**: 설정 창 첫 열기 30ms(미리 준비, 목표 300), 이후 새 창 274–363, 테마 두 페이지 차이 0–20ms — ⌘/ 시트 중앙값 406ms(목표 250) |
| 51 | [40149559452](https://github.com/baebae0502/learn/actions/runs/40149559452) | 10-25 01:10 | demo / 아니오 / 910b7e0 (테마 프레임) | 370초 → 7분(무료) | **성공**: 데모 테스트 1개 |
| 52 | [40150161469](https://github.com/baebae0502/learn/actions/runs/40150161469) | 10-25 01:19 | perf / 아니오 / 910b7e0 (시트 지연 재측정) | 144초 → 3분(무료) | **성공**: ⌘/ 시트 중앙값 290ms(231–328 — M3의 292·300·311과 같은 수준, 50의 406은 잡음), 설정 첫 열기 50ms, 테마 차이 최대 1ms — 시트 250 목표는 러너에서 미달, 실기 확인으로 넘긴다 |
| 53 | [40154334711](https://github.com/baebae0502/learn/actions/runs/40154334711) | 10-25 02:24 | all / 예 / 013eee0 (Task 13 첫 `all` + 데모) | 1199초 → 20분(무료) | **실패**: 증거 42/42 ok(셸 판정·라이브러리 판정 모두), 기능 E2E 9 — 하네스: 1024px 화면이 항목 패널 도우미를 위해 넓어지지 못함(6), 갤러리의 Linux 레이블, 첫 응답자 없는 모두 선택, 사이드바 위 88px 비교. 고침: d02da2a, bfe3b9b |
| 54 | [40158520631](https://github.com/baebae0502/learn/actions/runs/40158520631) | 10-25 03:31 | e2e / 아니오 / bfe3b9b (위 고침 확인) | 647초 → 11분(무료) | **실패**: 181 통과, 5 — 위 88px 비교 2개, 툴팁 3개(러너의 변덕으로 판단, 진단 추가). 고침: 3a7981b |
| 55 | [40162034858](https://github.com/baebae0502/learn/actions/runs/40162034858) | 10-25 04:29 | all / 예 / a2f5add (Task 13 최종 `all` + 데모) | 1335초 → 23분(무료) | **실패**(기능 E2E만): 증거 42/42 ok, 셸 69/69, 라이브러리 39/39, 데모 첫 시도에 녹화, 기능 E2E 184 통과 · 3 실패(사이드바 위 88px 비교 2개, `drop.spec.ts` 드롭 문구 시간 단언). 고침: 1d2b91e(3라운드) |
| 56 | [40164735397](https://github.com/baebae0502/learn/actions/runs/40164735397) | 10-25 05:13 | e2e / 아니오 / 1d2b91e (3라운드 확인) | 690초 → 12분(무료) | **실패**: 183 통과, 4 — 사이드바 위 88px 비교 1개, 호버 툴팁 3개(react-aria는 포인터로 움직인 것이 확인된 뒤에만 호버 툴팁을 연다 — 키를 누른 뒤 컨트롤 위로 바로 옮긴 포인터는 무시). 고침: cc146f9(토글을 왼쪽에서 정수 픽셀에), 011fca7 |
| 57 | [40166026616](https://github.com/baebae0502/learn/actions/runs/40166026616) | 10-25 05:34 | e2e / 아니오 / 011fca7 (4라운드 확인) | 610초 → 11분(무료) | **실패**: 185 통과, 2 — 툴팁은 통과, 남은 것은 위 88px 비교 2개(반투명 재질 위 글리프 가장자리). 고침: c030271(macOS만 불투명 색에 합성해 비교) |
| 58 | [40167674805](https://github.com/baebae0502/learn/actions/runs/40167674805) | 10-25 06:02 | e2e / 아니오 / c030271 (5라운드 확인) | 887초 → 15분(무료) | **실패**: 170 통과, 3, 32 건너뜀 — 위 88px 비교 2개(런처 오른쪽 둥근 모서리 6픽셀의 알파 180 대 152, 두 시험이 같은 값), axe 시험의 포커스 경합(팔레트 입력란이 포커스를 받기 전에 친 글자가 빠른 검색으로 가서 행이 걸러짐). 그 시험이 잘못된 편집을 남긴 채 끝나 앱이 종료를 거부했고(제품 동작은 맞다) 작업자 정리 120초에 묶여 전체 840초 한도를 넘었다(14개 미실행). 고침: 8e2e0b0 이후 0a2b409(입력 전 포커스 대기, 닫기 10초 뒤 강제 종료, macOS 모서리 픽셀 8개 허용) |
| 59 | [40242680541](https://github.com/baebae0502/learn/actions/runs/40242680541) | 10-25 22:59 | all / 예 / 0a2b409 (M4 최종 `all` + 데모) | 1338초 → 23분(무료) | **성공**: 증거 42/42, 셸 판정 69/69, 라이브러리 판정 39/39, 기능 E2E 189 통과 · 0 실패 · 18 건너뜀, 데모 `m4-demo.final.mov` 158초 16장 첫 시도에 녹화. 드롭 뒤 최장 프레임 간격 36ms, 바쁨 토스트는 저장 패널이 닫힌 뒤 345ms |

**합계: macOS 59회, 362분.** Task 3의 판정 값과 PNG는 `evidence/m4-t3d/40098617639/evidence/evidence-results/`, Task 4는 `evidence/task4b/40100757864/evidence/evidence-results/`(`m4-library.json`, `task4b/m4-04*.png`), Task 5는 `evidence/task5b/40107292541/evidence/evidence-results/`(`task5b/m4-05*.png`), Task 6은 `evidence/m4-t6/40112125869/evidence/evidence-results/`(`m4-t6/m4-inspector-*.png`), Task 7은 `evidence/m4-t7c/40119488421/evidence/evidence-results/`(`m4-t7c/m4-inspector-edit-*.png`), Task 8은 `evidence/m4-t8b/40125361565/evidence/evidence-results/`(`m4-t8b/m4-08-*.png`), Task 9는 `evidence/m4-t9b/40130074939/evidence/evidence-results/`(`m4-t9b/m4-09-*.png`). 28회의 비활성 창 PNG는 키 창 상태로 찍혀 있었다(디자인 비평이 찾음): 그 실행의 검사는 계산된 스타일만 읽어 통과했다.

## 튜터 목업 (브랜치 `tutor-mockup`, macos-15 arm64, `suite=mockups`)
| # | run | 머리 | 분 | 결과 |
|---|---|---|---|---|
| 1 | [40307407842](https://github.com/baebae0502/learn/actions/runs/40307407842) | 2026-10-26 초안 | 3 | 성공 · PNG 130 · SF 렌더의 리더 도구 막대 글자 폭이 Linux Pretendard와 1px 안(디자인 명세 2.5) |
| 2 | [40472701331](https://github.com/baebae0502/learn/actions/runs/40472701331) | c7fa4c9 (소유자 결정·말풍선) | 2 | 성공 · PNG 131 · 말풍선·인용 칩·안내 카드가 SF/Apple SD Gothic Neo에서 라이트·다크 모두 읽힌다(통제자 확인) |

이 두 실행(5분)은 M4·M5 절의 합계에 들어 있지 않고, 두 브랜치를 병합한 뒤 M5 절 끝의 전체 합계에 넣었다.

## M4 라이브러리 (2026-10-25, macos-15 arm64)

M4의 macOS 실행. 마지막 `all` 실행(**run 40162034858, a2f5add**)에서 증거 42/0, 셸 판정 69/69, 라이브러리 판정 39/39, 데모는 첫 시도에 녹화됐다. 같은 실행의 기능 E2E는 184 통과 · 3 실패 · 18 건너뜀(사이드바 위 88px 비교 2개와 `drop.spec.ts`의 드롭 문구 시간 단언)이었고, 3라운드 수정(1d2b91e, 테스트만)이 그 셋을 고쳤다. 그 뒤 기능 E2E만 세 번 더 돌려(표 56–58) 남은 Mac 차이를 고쳤고, 최종 검토 수정까지 들어간 **최종 `all`(run 40242680541, 0a2b409)은 처음으로 전부 녹색**이다: 증거 42/42, 셸 판정 69/69, 라이브러리 판정 39/39, 기능 E2E 189 통과 · 0 실패, 데모 158초 16장. 아래의 자세한 판정 값은 40162034858의 것이고, 최종 실행의 값도 모두 ok다(바뀐 숫자: 바쁨 토스트 345ms, 드롭 뒤 최장 프레임 간격 36ms). 아래 값은 `evidence/<label>/<run>/evidence/evidence-results/`의 JSON(`m4-library.json`, `m3-shell.json`, `library-perf.json`, `perf.json`, `open-latency.json`, `theme-switch.json`, `drop-import.json`, `e2e-report.json`)과 데모 파일에서 옮겼다. UI 작업마다 컨트롤러가 `library` suite를 한 번씩 돌렸다(P-25). 실행 기록은 위 "M4 표 스파이크"와 "M4 작업별 실행" 표이고, 거기서 Task 1 스파이크 1회(27), Task 3–9 `library`, Task 10·12 `perf`, Task 11 `evidence`, Task 12 `demo`, Task 13 `all` 2회와 `e2e` 1회(53–55)로 M4는 모두 29회다. 저장소가 공개라 모두 무료다.

### 라이브러리 판정 값 (`m4-library.json`, run 40162034858)
39개 모두 ok. Task 3–9의 판정 전부다. 요약: 실제 ⌘A가 모든 행을 고른다, 비활성 창은 중립 선택에 고리가 없다(캡처 픽셀로 판정), 네이티브 열 머리 메뉴를 잡았다, 실제 ⇧⌘R은 네이티브, 실제 ⌘F는 네이티브, 1024 폭에서 항목 패널이 접혀 있다가 실제 ⌥⌘I로 열린다(320px, y 52), 실제 ⌘↩가 저장한다, ⌘W는 창을 유지하고 ⌘Q는 잘못된 칸 앞에서 취소된다(flush 기록 close/invalid, quit/invalid), 저장 패널은 다운로드 폴더의 시트이고 바쁨 토스트는 패널이 닫힌 뒤 863ms에(Task 8 run에서는 949ms), 라이브러리 안이나 원본으로의 내보내기는 거절한다, 팔레트는 자료가 명령 위이고 초성 힌트는 라이브러리 제목에서 나오며 일치가 없어도 검색 행이 남는다.

- header 28 px, rows 28 px at 보통, first row 4 px under the header — {header: 28, row: 28, pitch: 28, gap: 4}
- header labels follow the column catalogue: 제목 · 저자 · 연도 · 종류 · 추가일 — {labels: [제목, 저자, 연도, 종류, 추가일], want: [제목, 저자, 연도, 종류, 추가일]}
- the sorted header (추가일, newest first) is primary 500 with a 12 px chevron — {ariaSort: descending, weight: 500, color: oklch(0.23 0.008 250), primary: oklch(0.23 0.008 250), arrow: 12}
- stripes on every second row — {row0: rgba(0, 0, 0, 0), row1: oklch(0.984 0.0015 250), row2: rgba(0, 0, 0, 0), alt: oklch(0.984 0.0015 250)}
- focused selection: accent fill and white text — {fill: oklch(0.53 0.088 190), accent: oklch(0.53 0.088 190), text: oklch(1 0 0), onAccent: oklch(1 0 0)}
- multiple selection with the keyboard cursor: a 75 % white ring on the filled cursor row — {selected: 3, ring: oklch(1 0 0 / 0.75) 0px 0px 0px 2px inset}
- unfocused selection: neutral fill — {fill: oklch(0.23 0.01 250 / 0.13), neutral: oklch(0.23 0.01 250 / 0.13)}
- ⌘A on the keyboard selects every row, not the page text — {drawn: 30, pageText: 0}
- inactive window: neutral selection and no cursor ring — {ring: none, neutral: oklch(0.23 0.01 250 / 0.13), toolbarPoint: [600, 26], rowPixel: [225, 226, 226], toolbarPixel: [236, 236, 236], referencePixel: [225, 226, 226]}
- column menu: the real native menu was captured — {}
- column menu: every catalogue column, the shown ones checked, 제목 fixed, then 열 구성 되돌리기 — {items: [[제목, true, false], [저자, true, true], [연도, true, true], [종류, true, true], [추가일, true, true], [수정일, false, true], [보관, false, true], [크기, false, true], [원래 파일 이…
- selection: a row to select was imported — [imported]
- selection: one selected row enables both 파일 items — [true, true]
- selection: 파일 lists Finder에서 보기 and 기본 앱으로 열기 — {names: [파일 가져오기…, 외부 파일 연결…, -, Finder에서 보기, 사본 내보내기…, 기본 앱으로 열기, -, 윈도우 닫기, Close All], selectedAfterMenu: false}
- selection: ⇧⌘R reveals the selected row — {native: true, namedCopy: true}
- selection: no selected row greys both 파일 items — [false, false]
- selection: ⌘/ lists ⇧⌘R under 자료 — [Finder에서 보기⇧⌘R⇧⌘R]
- selection: the ⌘/ sheet has two columns and fits the 806 pt room — {columns: [[앱, 라이브러리], [자료, 리더, 팔레트·대화상자]], natural: 620}
- search: a row to find was imported — [imported]
- search: ⌘F focuses the quick search field — {native: true}
- search: 초성 ㅅㅎ finds the row and marks 신호 — {count: 3개 / 50개, mark: 신호}
- search: 편집 lists 빠른 검색 — {names: [실행 취소, 실행 복귀, -, 오려두기, 복사하기, 붙여넣기, 모두 선택, -, 빠른 검색, -, AutoFill, Start Dictation…, Emoji & Symbols]}
- search: no results in dark says which query — {title: ‘효소 억제제’와 일치하는 자료가 없습니다}
- inspector: shown exactly when 240 + 520 + 320 fit (it folds before the sidebar) — {width: 1024, state: hidden}
- inspector: ⌥⌘I reaches the 보기 item and toggles the panel — {native: true, after: shown}
- inspector: under the 52 px toolbar, flush with the right edge, the toolbar over both — {panel: {x: 704, y: 52, width: 320, height: 632}, toolbarRight: 1024, vw: 1024}
- inspector: 보기 lists 항목 패널 가리기 with ⌥⌘I, and no 개발자 도구 — [명령 팔레트…, -, 사이드바 가리기, 항목 패널 가리기, -, 글자 크게, 글자 작게, 기본 글자 크기, -, 전체 화면 시작]
- edit: ⌘↩ saves — {native: true, publisher: 학습출판}
- edit: closing the window over a marked field keeps it open — {native: true, open: true}
- edit: quitting over a marked field is called off (the app stays) — {native: true, alive: true, flushLog: [{action: close, result: invalid}, {action: quit, result: invalid}]}
- export: the save panel opens as a sheet on the title-named default in Downloads — {name: 세포 신호 개요.pdf, inDownloads: true, sheet: true}
- export: no busy toast while the save panel is up — {shown: 0}
- export: 내보내는 중… from 300 ms after the panel closed, while the copy runs — {ms: 863}
- export: nothing at the chosen path before the copy is whole — {there: false}
- export: 사본을 저장했습니다, and its Finder에서 보기 reveals the saved copy — {left: [세포 신호 개요.pdf], label: Finder에서 보기, revealedTheCopy: true}
- palette: the launcher says 검색 및 명령 — {text: 검색 및 명령⌘K}
- palette: 자료 above 명령, the cursor on the first item, 라이브러리에서 ‘신호’ 검색 last — {via: keystroke, groups: [자료, 명령], cursorOnItem: true, lastIsSearch: true, hint: ↑↓이동↩열기esc닫기초성 검색 지원 · ㅎㄱ → 형광}
- palette: the 초성 hint comes from the library (ㅅㅎ → 신호) — {hint: ↑↓이동↩열기esc닫기초성 검색 지원 · ㅎㄱ → 형광}
- palette: with no match the notice and the search row stay — {searchRow: 1, foot: [↩실행, esc닫기]}

### 셸 판정 (M4에서 더한 것, `m3-shell.json`)
- **실제 ⌘O 패널**(`openPanel`): 시트로 붙음 443ms, 그 아래 메인 창 `notKey` true · `notMain` false, 가져오기 명령 거절(`importEnabled` false), 실제 esc 뒤 사라짐, 다시 키 창이고 포커스 `content`, 가져온 것 없음(행 3 → 3). 캡처 `m4-shell-01-open-panel.screen.png`(링·커서 없음: 판정 필드는 기록하고, 확인은 Mac 비평이 캡처로 한다).
- **하네스 정리**: 확대 테스트 뒤 틀 20, 45, 984×644(`zoomed` false), ⌘, 전체 화면 정리 `backAtFrame` true.

### 성능 (참고값, 판정은 기준 장비)
| 측정(명세 9절) | 예산 | Linux(xvfb, Task 10) | Mac run 40134381407 | Mac run 40162034858 |
|---|---|---|---|---|
| 1만 항목 목록 IPC | ≤ 150ms | 269 | 90 | 121 |
| 첫 표 그리기 | ≤ 500ms | 98 | 39 | 57 |
| 검색 입력 → 그리기 p95 | ≤ 50ms | 54 | 30 | 31 |
| 메타데이터 검색 p95 | ≤ 300ms | 5.9 | 2.7 | 5.7 |
| 스크롤 프레임 간격 p95 | ≤ 16.7ms | 16.7 | 18.7 | 18.5 |
| 정렬 열 바꾸기 → 그리기 | ≤ 100ms | 48 | 21 | 25 |
| 인스펙터: 선택 → 정보 | ≤ 100ms | 26 | 18 | 21 |
- Linux CI는 예산의 2배(목록 IPC 300, 입력 → 그리기 100)에서 실패한다. 위 Linux 값은 Task 10의 로컬 xvfb 실행이고, GitHub의 Linux CI는 PR #5의 run 40244798965(24d139e, 녹색)다. Mac 러너는 스크롤 p95 18.7·18.5가 예산 16.7을 넘는다 — 그 러너는 가만히 있어도 p95가 약 33ms라 60Hz를 못 지킨다.
- **시트·설정 창 열기**(`open-latency.json`, 목표 250ms / 설정 첫 열기 300ms, P-4 뒤): run 40149289047 — ⌘/ 시트 중앙값 406(403 · 463 · 406 · 343 · 416), 설정 중앙값 284, 첫 열기 시트 403 · 설정 30(미리 만든 창), 새 세션 첫 열기 설정 중앙값 42. run 40150161469 — 시트 290(290 · 231 · 257 · 328 · 310; 앞 실행의 406은 잡음), 설정 190(첫 열기 50), 새 세션 첫 열기 설정 27. run 40162034858 — 시트 305, 설정 246(첫 열기 41), 새 세션 첫 열기 시트 341 · 설정 41. M3의 시트 중앙값은 274 · 292 · 311 · 518 · 300이라 같은 수준이고, 250 목표는 러너에서 미달한다(M5 입력). 미리 만든 설정 창의 메모리: 렌더러 작업 집합 124,880 KB(메인 창 렌더러 146,416 KB).
- **테마 전환**(`theme-switch.json`): 두 페이지 차 0–1ms(같은 프레임), 네이티브 적용은 두 페이지가 보인 뒤(`nativeAppliedBecause` shown). 데모 13장의 60fps 프레임 판독은 영상 비평에서 확인한다(열린 항목).
- **드롭**(`drop-import.json`, 8개): 최종 run 페이지 최장 프레임 간격 34ms, main 최장 정지 3ms, 긴 프레임 하나(62ms, 스크립트 0ms), 원인 none. 이전 러너 실행(40136585407 · 40136294230 · 40136618624)은 132–202ms였고 1.1–1.7초의 긴 프레임에 귀속이 없어 러너의 효과로 판단했다(M5 입력으로 실기 확인).
- **냉시작·번들**(`perf.json`): app-ready 중앙값 687ms, JS 2,858,393 B(M3 2,607,919 B), CSS 104,083 B, PDF.js 워커 1,264,342 B.
- **시트 부모**(Task 11, run 40142306581): 시트 아래에서 메인 창은 계속 메인이고, 설정 창이 키를 가져가면 흐려진다.

### 데모 (run 40162034858, 최종 run 40242680541)
- 최종: artifact `demo-m4-final2-40242680541`, 파일 `m4-demo.final.mov`: 158초(157.6), 1600×900, 60fps, 장 16개, 첫 시도에 녹화. 장 목록과 장면은 아래(40162034858)와 같다.
- artifact `demo-m4-40162034858`, 파일 `m4-demo.final.mov`: 158초, 1600×900, 60fps, 장 16개 내장. 첫 시도에 녹화, `notes` 없음, 커서 `system`, 네이티브 키 6회. 러너 화면을 1600×900으로 바꿔 녹화했다(`displaySwitch` switched).
- 장 목록(`m4-demo.final.chapters.txt`, 완성된 영상의 시각):

     | 시각 | 장 |
     |---|---|
     | 0:00 | Learn을 처음 열면 빈 라이브러리가 가져오는 방법을 안내합니다. |
     | 0:04 | 자료 파일을 창으로 끌어 놓으면 사본으로 가져옵니다. (끌기는 스크립트로 재현합니다) |
     | 0:14 | 열 머리를 누르면 그 열로 정렬하고, 한 번 더 누르면 순서를 뒤집습니다. (저자·연도는 데모에서 미리 적어 두었습니다) |
     | 0:27 | 열 머리를 오른쪽 클릭하면 보일 열을 고르고, 경계를 끌어 폭을 바꿉니다. (메뉴 고르기는 스크립트로 재현합니다) |
     | 0:38 | ⇧ 클릭으로 범위를, ⌘ 클릭으로 하나씩 더 고릅니다. 항목 패널이 고른 자료를 요약합니다. |
     | 0:50 | ⌘F 키로 빠른 검색에 들어갑니다. 초성으로도 찾습니다: ㅅㅍ → 세포. |
     | 1:01 | 항목 패널에서 정보를 바로 고칩니다. 저장하면 표에도 반영됩니다. |
     | 1:17 | ⌘K 팔레트에서도 자료를 찾아 바로 엽니다. |
     | 1:28 | ⌘1 키로 라이브러리로 돌아갑니다. 정렬과 열은 그대로입니다. |
     | 1:33 | ‘사본 내보내기…’로 자료의 사본을 원하는 곳에 저장합니다. (메뉴 고르기와 저장 창은 스크립트로 재현합니다) |
     | 1:41 | ‘Finder에서 보기’를 누르면 Finder가 앞에 오고, Learn 창은 비활성으로 흐려집니다. |
     | 1:52 | 창이 좁아지면 표 자리를 지키려고 항목 패널이 먼저 접힙니다. 넓히면 다시 나옵니다. |
     | 2:01 | ⌘, 설정 창에서 테마를 바꾸면 두 창이 같은 순간에 바뀝니다. |
     | 2:12 | 다크 모드에서도 같은 화면, 같은 정보입니다. |
     | 2:22 | ⌘/ 키로 단축키 도움말을 엽니다. ⌘F 빠른 검색과 ⇧⌘R ‘Finder에서 보기’도 들어 있습니다. |
     | 2:32 | Learn 둘러보기를 마칩니다. |
- 영상에서 확인할 것(열린 항목, 컨트롤러의 Mac 비평이 채운다): 장마다 자막과 화면이 맞는지, 15장의 첫 ⌘/ 열기(키 → 시트 첫 프레임 초), 13장의 테마 프레임, 비평(opus) 판정과 남은 부차·사소.

## M5 작업별 실행 (브랜치 `m5-organize`, macos-15 arm64)

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 60 | [40335921797](https://github.com/baebae0502/learn/actions/runs/40335921797) | 10-26 14:02 | evidence / 아니오 / 755300c (Task 4 메뉴 기반) | 335초 → 6분(무료) | **성공(캡처 틀림)**: 18 통과 · 2 건너뜀, PNG 74장 — 그러나 `m5-04*-menu-view-sort-keyboard.screen.png` 둘이 보기 › 정렬 기준 ▸이 아니라 이동 메뉴를 보였다. 줄·표시 읽기는 맞았는데(`submenuItems`는 열리지 않은 메뉴의 구조도 읽는다) 고정된 ↓ 횟수가 macOS의 키보드 이동(꺼진 줄을 건너뛴다)과 달라 → 가 다음 메뉴로 갔다. 고침: `captureOpenSubmenu`가 ↓를 한 줄씩 누르며 AXSelected를 보고, `opened`를 단언(ecab07f · 44e0cfd) |
| 61 | [40391961051](https://github.com/baebae0502/learn/actions/runs/40391961051) | 10-26 20:01 | organize / 아니오 / 44e0cfd (Task 5 사이드바·컬렉션) | 91초 → 2분(무료) | **성공**: 증거 테스트 5개, PNG 20장 — 트리 기하 28/16/12/16, 선택은 중립 채움 → 포커스에서 강조 채움, 이름 칸 22 + 후광, 힌트 각주 3차색, 컨텍스트 메뉴 순서·구분선, 삭제 시트 ‘학회 준비’를 삭제하겠습니까? / 자료는 내 라이브러리에 남습니다. / 취소·삭제(기본) |
| 62 | [40392351200](https://github.com/baebae0502/learn/actions/runs/40392351200) | 10-26 20:04 | evidence / 아니오 / 44e0cfd (60의 캡처 고침 확인) | 308초 → 6분(무료) | **성공**: 18 통과 — `opened`·`selected`·`stillSelected` 모두 참, PNG에 보기 › 정렬 기준 ▸이 열려 ✓추가일 ✓내림차순(다음 장 ✓오름차순) |
| 63 | [40420653407](https://github.com/baebae0502/learn/actions/runs/40420653407) | 10-26 23:34 | organize / 아니오 / 44532e4 (Task 6 태그) | 46초 → 1분(무료) | **실패(빌드)**: `R/tags/tagDots.ts` 옆의 `TagDots.tsx` — 대소문자를 가리지 않는 Mac 볼륨에서 `'../tags/TagDots'`가 `tagDots.ts`를 열어 `MISSING_EXPORT`. Linux CI는 볼 수 없는 결함. 고침: 3d5ef7d(`dotTags.ts`로 이름 바꿈 + 대소문자만 다른 파일 이름을 거부하는 `scripts/case-collisions.test.ts`), 임시 가지 `m5-t6-macfix`에서 확인 |
| 64 | [40421156644](https://github.com/baebae0502/learn/actions/runs/40421156644) | 10-26 23:38 | organize / 아니오 / c949cd5 (빌드 고침) | 97초 → 2분(무료) | **실패**: 7 통과 · 판정 1 — 행에서 친 숫자가 태그를 바꾸지 않음(0번과 2번을 가르지 못하는 검사). 팝업 메뉴 둘은 System Events가 주소를 못 잡아 정해진 ↓ 수로 열렸고 그림은 맞다. 고침: a8dc575(macOS 메뉴 막대의 숫자 줄은 가속기 없음 — Chromium은 ⌘ 없는 키를 페이지보다 먼저 메인 메뉴에 준다; 팝업은 숫자 표시 유지) |
| 65 | [40422803394](https://github.com/baebae0502/learn/actions/runs/40422803394) | 10-26 23:53 | organize / 아니오 / 072497c (메뉴 막대 고침 + 키·IPC 계수) | 146초 → 3분(무료) | **실패**: 행의 키는 페이지에 닿았지만 `code` = `Numpad1`(러너의 `keystroke "1"`이 키패드 1을 보냄) → 키맵이 `Digit1`만 맞춰 0번; 항목 패널 단계는 없는 `year` 칸을 찾음(칸은 `date`). 선택이 있고 메뉴 줄이 켜진 채 검색 칸에 "1"이 들어감. 고침: c1c2fab(키맵이 키패드 숫자를 같은 숫자로, 증거는 `key code 18`) |
| 66 | [40423691145](https://github.com/baebae0502/learn/actions/runs/40423691145) | 10-27 00:01 | organize / 아니오 / cdd8fa1 (키패드 + `date` 칸) | 152초 → 3분(무료) | **성공**: 증거 테스트 8개, 확인 11개 모두 ok — 검색 칸·날짜 칸에 "1"(메뉴 줄 켜짐, 태그 그대로), 행에서 `Digit1` 1번 · `tags:togglePosition` 1번 · 그 행만 태그가 빠짐, 파일 › 색 태그 ▸에 숫자 없음. Mac 비평: 다크 비브런시에서 선택기 위 구분선 1.04:1(major) · 색 태그 ▸ 줄의 색 점 · 메뉴 점의 안쪽 테두리 → Task 7 수정에서 |
| 67 | [40441148476](https://github.com/baebae0502/learn/actions/runs/40441148476) | 10-27 02:54 | organize / 아니오 / b7e967b (Task 7 항목 메뉴·컬렉션에 추가 + Task 6 Mac M-1–M-3) | 144초 → 3분(무료) | **성공**: 증거 테스트 10개, 확인 16개 모두 ok, PNG 48장. Mac 비평(opus): blocker·major 0 — M-1(다크 선택기 위 구분선 (75,76,76) 대 (56,56,56)), M-2(팝업과 메뉴 막대의 색 태그 ▸ 줄에 색 점, darwin 메뉴 막대에 숫자 없음), M-3(점 테두리 1px 더 어둡게) 고쳐짐, 패널은 Linux와 같음. 남은 것: 메뉴 막대의 색 태그 ▸이 모든 선택 항목에 있는 태그에 ✓를 그리지 않음(Mac-1, 팝업은 그림 — Task 8 뒤 작은 수정), `m5-07-menu-item-add` PNG가 컬렉션에 추가 ▸ 대신 색 태그 ▸을 보임(캡처 결함, 같은 수정), 1024px 폭에서 표가 가로로 넘침(Task 9) |
| 68 | [40580792933](https://github.com/baebae0502/learn/actions/runs/40580792933) | 10-28 05:44 | organize / 아니오 / 674674e (Task 8 드래그 앤 드롭 + 작은 수정: 메뉴 막대 색 태그 ✓, 항목 메뉴 캡처) | 145초 → 3분(무료) | **성공**: 증거 테스트 12개, 확인 19개 모두 ok, PNG 58장. 메뉴 막대 파일 › 색 태그 ▸에 모든 선택 항목에 있는 태그의 ✓가 그려짐(Mac-1 확인). 항목 메뉴 캡처는 여전히 색 태그 ▸: System Events가 팝업을 읽지 못해 계산한 ↓4를 눌렀는데, 앞 테스트의 세 항목 선택이 남아 열기·Finder에서 보기·사본 내보내기가 꺼져 있었고 macOS는 꺼진 줄을 건너뛰며 맨 아래에서 돌아가지 않음(Task 9 수정에서 sample 하나만 선택하고 우클릭). Mac 비평(opus): blocker 0, major 1 — 실제 비브런시 위 사이드바 드롭 행과 Finder 끌기 중 키가 아닌 창이 PNG에 없음(같은 PNG의 재질 합성으로 계산하면 글자 4.5:1·고리 3:1 모두 넘음, CSS 수정 없음, 캡처는 Task 9 수정에서 더함). nit 2: 보드 첫 줄이 신호등 밑, 보드 창 캡처가 빈 media source id로 실패했는데 테스트는 통과(둘 다 Task 9 수정에서). 드롭 표시 셋·배지·오버레이는 Linux와 1단위 안에서 같음 |
| 69 | [40611580860](https://github.com/baebae0502/learn/actions/runs/40611580860) | 10-28 09:53 | organize / 아니오 / 905b108 (Task 9 표 머리 분리·열 끌기 + Task 10 검색·팔레트 + Task 8 증거 보강) | 158초 → 3분(무료) | **성공**: 증거 테스트 14개, 확인 41개 모두 ok, PNG 87장. 항목 메뉴 캡처가 이제 컬렉션에 추가 ▸을 엶(sample 하나만 선택: 계산 ↓4 = 실제 ↓4, System Events는 여전히 팝업을 못 읽어 계산값으로 누름). 옛 스크롤 막대 15px가 머리 아래(y 80)에서 시작하고 머리는 막대 열 앞에서 끝남, 열 어긋남 0. 재질 위 행 드롭: 고리 대 재질 3.95–6.21:1, 개수 대 채움 5.23–11.74:1(키 창·Finder 앞 모두). 팔레트 묶음 자료·컬렉션·명령, "분자생물학 안 · 1개". Mac 비평(opus): blocker 0, major 1 — Finder 끌기를 취소한 뒤 "6장 · 신호 전달" 행의 드롭 고리가 세션 끝까지 남음(뒤 PNG 넷에 찍힘; 원인 조사와 수정은 Task 11 뒤 묶음). 보드 창 캡처 둘은 빈 media source id로 실패, 데이터로 기록 |

**합계: macOS 69회, 394분.** Task 5 Mac 비평(opus, 61의 PNG): blocker·major 0, 부차 하나(모든 `ui.confirm`이 `warning` 종류라 되돌릴 수 있는 컬렉션 삭제에도 주의 삼각형 — Task 6에서 `caution` 선택 항목으로 고침).

## M5 정리 (2026-10-28, macos-15 arm64)

M5의 macOS 실행. 최종 `all` 실행(**run 41024983289, af807d6 — PR의 최종 코드**)이 녹색이다: 증거 61/61, 셸 판정 69/69, 라이브러리 판정 39/39, 정리 판정 45개 중 42 ok · 못 읽음 3 · 실패 0, 기능 E2E 291 통과 · 0 예상 밖 · 27 건너뜀, PNG 321장, 데모 `m5-demo.final.mov` 206.4초 · 장 17개. 아래 값은 `evidence/m5e/41024983289/evidence/evidence-results/`의 JSON(`m5-organize.json`, `organize-perf.json`, `library-perf.json`, `perf.json`, `open-latency.json`, `drop-import.json`)과 `run.json`, 그리고 `perf` 실행 run 40653779499의 `organize-perf.json`에서 옮겼다. 앞선 `all` 실행(72–75)의 값은 아래 실행 기록에 있다. UI 작업마다 컨트롤러가 `organize` suite를 한 번씩 돌렸다(P-17, 위 "M5 작업별 실행").

### M5 끌어 놓기 스파이크 (Task 1, 2026-10-26, `suite=perf`, 브랜치 `m5-spike`)
run [40269632733](https://github.com/baebae0502/learn/actions/runs/40269632733)(`m5-spike` e3925b4). 측정 표와 판정은 [ADR-0004](decisions/0004-ui-stack.md) "M5 끌어 놓기"에 있다 — P1 외 전부 통과, 트리는 `Virtualizer` 안의 RAC `Tree`(전부 펼친 200행 마운트 Mac 257ms → `Virtualizer`로 44ms). 이 실행은 위 실행 기록의 번호에 들어 있지 않다(그 과금 분은 이 갱신의 입력에 없다). 실기 목록(Q-33): 실제 esc 뒤 드롭 표시 없음, 실제 ⌘ = 이동(커서 배지가 이동으로 바뀜), Retina에서 끌기 미리보기, Finder 파일 끌기 중 오버레이가 사이드바 안에서 사라짐, 끄는 중 키 입력이 앱에 안 감.

### 실행 기록 (이어서)

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 70 | [40645177814](https://github.com/baebae0502/learn/actions/runs/40645177814) | 10-28 15:39 | perf / 아니오 / b7ae0d8 (Task 11 + 드롭 표시 정리) | 174초 → 3분(무료) | **실패**: 5 통과 · 1 실패. 정리 성능 시험(`organize-perf.evidence.ts`)이 컬렉션 행을 누르다 시간이 다 됐다 — 러너의 1024×768 화면에서는 사이드바가 짧아 `Virtualizer`가 그 행을 그리지 않았다. `library-perf`는 ok: 목록 IPC 중앙값 132ms(예산 150), 첫 그리기 153ms. 고침: d649d9e(시계를 켜기 전에 트리를 그 행까지 스크롤한다), Linux 1024×768에서 먼저 실패를 봤다 |
| 71 | [40653779499](https://github.com/baebae0502/learn/actions/runs/40653779499) | 10-28 17:00 | perf / 아니오 / d649d9e | 172초 → 3분(무료) | **성공**: 6/6. 정리 성능 중앙값(darwin-arm64) 대 예산: `library:organize` 38.4/50, 보기 전환 45.5/100, 태그 필터 43.1/100, `1` 키 하나 69.3/100 · 10,001개 134.8/300, 100행 드롭 59/200, 1만 선택 컨텍스트 메뉴 97/150 — 모두 예산 안 |
| 72 | [40656813184](https://github.com/baebae0502/learn/actions/runs/40656813184) | 10-28 17:26 | all / 예 / 15b69a3 (Task 12 시험 + Step 9 한도) | 2080초 → 35분(무료) | **실패**: 증거 60/60, 판정 m3-shell 69/69 · m4-library 39/39 · m5-organize 43/43, 데모 ok(196.6초, 장 17개). 기능 E2E 282 통과 · 3 실패 · 32 건너뜀. 원인(러너의 1024×684 창으로 Linux에서 재현): (1) dnd (e) — (d)의 트리 가장자리 드롭 뒤 Chromium의 끌기 자동 스크롤과 React Aria의 300ms 포인터 이벤트 멈춤 때문에 (e)의 클릭이 트리로 갔고, Playwright의 재시도가 `overflow:hidden`인 셸을 112px 스크롤했다. 앱 고침: `.window`를 `overflow: clip`으로(21c99a4). (2) 표 "first list read" — 300ms 간격을 MutationObserver 콜백에서 쟀다. 이제 삽입 안에서 기록한다(간격 310ms, 하한 290은 그대로). (3) 키보드 "axe at every M5 state" — 1024px에서는 항목 패널이 접혀 있어 시험이 먼저 연다(9872d2f). 첫 실행 전체 화면 시험은 설계상 `test.fail`이다(알려진 Electron/macOS 결함) |
| 73 | [40708161452](https://github.com/baebae0502/learn/actions/runs/40708161452) | 10-28 23:39 | all / 예 / 9872d2f | 2385초 → 40분(무료) | **성공**: 증거 60/60, 기능 E2E 290 통과 · 0 예상 밖 · 27 건너뜀. 판정 69/69, 39/39, 43/43, PNG 321장. M5 데모 `m5-demo.final.mov` 200.7초, 장 17개, 첫 시도. Step 9 한도: `globalTimeout` 1620초, 증거 단계 28분, 기능 E2E 1406초 / 25분, 잡 63분. 정리 판정 43은 40 ok와 null 셋(System Events가 팝업을 읽지 못해 PNG로 판정; 아래 "정리 판정 값"). Mac 비평(opus) 1회차: blocker 0, major 2, minor 7, nit 4 — 모두 고침(아래 "데모"의 비평 줄) |
| 74 | [40902667278](https://github.com/baebae0502/learn/actions/runs/40902667278) | 10-30 00:32 KST | all / 예 / da4ca6a (1회차 비평 고침과 문서) | 1515초 → 26분(무료) | **실패**: 증거 61/61, 판정 69/69 · 39/39 · 45/45, 데모 194.0초 · 장 17개. 기능 E2E 281 통과 · 2 실패 · 34 건너뜀: (1) dnd (c) — esc가 React Aria의 첫 끌기 프레임에서 사라졌다. 시험이 이제 첫 드롭 대상을 기다린다. (2) table-columns 머리 — 옛 스크롤 막대의 여백을 한 프레임 늦게 쟀다. 앱 고침: 행 수나 행 높이가 바뀌면 레이아웃 효과에서 잰다. Mac 비평(opus) 2회차(이 실행): blocker·major 0, 데모 minor 4 — dec86b4에서 고침 |
| 75 | [41002306047](https://github.com/baebae0502/learn/actions/runs/41002306047) | 10-30 13:20 KST | all / 예 / 1227372 (최종 검토 고침) | 1777초 → 30분(무료) | **실패**: 증거 61/61, 판정 69/69 · 39/39 · 42/45 + 못 읽음 3, 데모 200.8초. 기능 E2E 288 통과 · 1 실패: dnd (i), 화면 읽기 프로그램 클릭(포인터 없는 클릭)의 키보드 드롭 — React Aria의 가상 모드가 미룬 포커스가 `Virtualizer`가 다시 쓴 행에 떨어져 보기가 바뀌었다. 앱 고침: 977676d → 774cbbc → af807d6. 놓은 뒤 React Aria가 어느 행으로든 옮기는 포커스·선택을 붙잡아 둔다. 붙잡기는 React Aria의 늦은 이동(드롭 렌더, 그 50ms 기다림, 렌더 한 번, 프레임 하나, 그다음 자신의 runAfterTransition)이 다 지난 뒤 끝나고, 그 뒤로는 VoiceOver 탐색이 보기를 따른다 |
| 76 | [41024983289](https://github.com/baebae0502/learn/actions/runs/41024983289) | 10-30 17:13 KST | all / 예 / af807d6 (PR의 최종 코드) | 1907초 → 32분(무료) | **성공**: 증거 61/61, 기능 E2E 291 통과 · 0 예상 밖 · 27 건너뜀. 판정 m3-shell 69/69 · m4-library 39/39 · m5-organize 42/45 ok + 못 읽음 3(System Events 팝업 탐침, `ok: null`로 따로 셈 — 아래 "정리 판정 값"), PNG 321장. M5 데모 `m5-demo.final.mov` 206.4초, 장 17개 |
| 77 | [41080539766](https://github.com/baebae0502/learn/actions/runs/41080539766) | 10-31 00:25 KST | organize / 아니오 / 316eba5 (M5 후속: 열 머리 끌기의 유령 칸, 놓기 가드가 놓기의 변경이 그려질 때까지 기다림) | 178초 → 3분(무료) | **성공**: 증거 15/15, 정리 판정 42/45 ok + 읽지 못함 3(System Events 팝업). `m5-09-column-drag-{light,dark}`에 유령 칸(`--bg-raised` + e1)이 포인터 곁에, 원래 칸은 눌린 채움, 2px `--accent-ring` 선이 그 위 — Linux 투어와 같다 |

**합계: macOS 76회, 563분.** M5 17회 201분(Task 4 `evidence` 2회 12분, Task 5–10 `organize` 8회 20분, Task 11 `perf` 2회 6분, Task 12 `all` 5회 163분 — Task 1 스파이크 run 40269632733은 번호 밖). 저장소가 공개라 모두 무료다.

**전체 합계(튜터 목업 2회 5분 포함): macOS 79회, 571분.** 2026-10-30 두 PR 병합 뒤 78회 568분, M5 후속(run 77) 3분.

### 정리 판정 값 (`m5-organize.json`, run 41024983289)
판정 45개: ok 42 · 못 읽음 3 · 실패 0(`tally`). 못 읽음 셋은 System Events가 러너에서 네이티브 팝업 메뉴를 주소로 잡지 못하는 탐침이고, 값을 `ok: null`로 남겨 ok와 따로 센다. 메뉴는 메뉴 줄에서 계산한 ↓ 수로 열고 PNG로 본다:
- "tag menus: ran and, where System Events can tell, the submenus opened" — 칩 메뉴(↓2)와 항목 메뉴(↓5)의 색 태그 하위 메뉴(`tagMenus`의 `opened: null`, `m5-06-menu-tag-colors`·`m5-06-menu-item-color-tags`);
- "item menu: the 컬렉션에 추가 ▸ submenu opened (where System Events can tell)" — 계산한 ↓4 = 보인 메뉴의 ↓4(`itemMenu`의 `mismatch: false`, `m5-07-menu-item-add`);
- "item menu: the submenu that opened lists 새 컬렉션 first (where System Events can read it)" — 같은 이유로 읽지 못했다.

ok 42의 값: 트리 행 28 · 수준 16 · 화살표 12 · 여백 16, 이름 칸 22, 태그 선택기 칩 22 · 점 8 · 사이드바의 15.6%, 숫자 키는 검색 칸·날짜 칸에서 태그를 바꾸지 않고 행에서는 `Digit1` 한 번에 토글 한 번, 재질 위 행 드롭 고리 대 재질 라이트 4.66(키 창)·4.26(Finder 앞) · 다크 3.95·6.21, 개수 대 채움 라이트 5.69·5.23 · 다크 7.48·11.74, 옛 스크롤 막대 15px가 머리 아래(y 80)에서 시작하고 열 어긋남 0, 열 끌기 선 2×28px(저자 앞 경계), 팔레트 묶음 자료 → 컬렉션 → 명령("분자생물학 안 · 1개"). 상태 보드의 `.window` 캡처 둘은 여전히 빈 media source id로 실패해 `shotFailures`에 남았다(판정은 그 PNG에 기대지 않는다, `next-session.md` "PR 남은 것" E3). 앞선 run 40708161452의 43/43은 이런 판정을 통과로 센 값이었다.

### 성능 (참고값, 판정은 기준 장비)
| 측정(명세 12절) | 예산 | Linux 로컬(Task 11, 부하 9–11) | Mac `all` run 41024983289 | Mac `perf` run 40653779499 |
|---|---|---|---|---|
| `library:organize` IPC | ≤ 50ms | 87.7 | 60.7 | 38.4 |
| 목록 IPC(조직 픽스처 위) | ≤ M4 269ms | 288 | 260 | — |
| 보기 전환 → 첫 행 | ≤ 100ms | 115.2 | 70.7 | 45.5 |
| 태그 필터 → 그리기 | ≤ 100ms | 86.5 | 49.8 | 43.1 |
| `1` 키 → 점, 하나 / 1만 개 | ≤ 100 / 300ms | 108.7 / 348.5 | 붙임 119.1 · 뗌 83.8 / 붙임 208.9 · 뗌 185.8 | 69.3 / 134.8 |
| 100행 드롭 → 대상 개수 | ≤ 200ms | 157.1 | 91.1 | 59 |
| 컨텍스트 메뉴 열기(1만 선택, `popup`까지) | ≤ 150ms | 191.9 | 120.4 | 97 |
| 검색 입력 p95(태그 필드) | ≤ 50ms | 77–96 | 57 | — |
| 팔레트 입력 p95(컬렉션 200) | ≤ 50ms | 21–22 | 15 | — |
- Linux CI는 예산의 2배에서 실패한다(`limitFailures`). Linux CI run 41022999803(af807d6)이 그 선 안에서 녹색이다 — 그 실행의 값은 이 갱신의 입력에 없어, Linux 열은 Task 11의 로컬 증거 실행 값이다. **예산을 넘었다**: Linux 로컬의 `library:organize`·보기 전환·`1` 키 둘·컨텍스트 메뉴·검색 입력 p95, Mac `all`의 `library:organize`(60.7), `1` 키 하나의 붙임(119.1)과 검색 입력 p95(57). Mac `all`의 컨텍스트 메뉴는 120.4로 예산 안이다(앞선 run 40708161452는 189.6). `perf` 단독 실행(run 40653779499)은 일곱 줄 모두 예산 안이고, 같은 시험의 `library:organize`가 run 40708161452에서는 38.4였다. `all` 실행 사이의 차이는 VM 값의 흔들림으로 보이며, 판정은 기준 장비에서 한다.
- 컨텍스트 메뉴는 main의 `Menu.popup` 호출까지이고 OS가 메뉴를 그리는 시간은 들어 있지 않다(실기 목록). 100행 드롭은 실제 마우스 끌기·복사 연산이며 이동(⌘)은 시간 재지 않는다. 픽스처: `seedOrganize`는 E2E 전용 시드 훅이고, 자료마다 파일을 따로 주어(중복 묶음 50개만 나눠 쓴다) 스냅샷의 `duplicates`가 명세 12절의 50묶음이 되게 한다(1만 1개 항목, 중복 묶음의 자료 163개, `library:organize` 페이로드 2,001,990 B).
- M4가 실기로 넘긴 셋(`open-latency.json`, `drop-import.json`, `library-perf.json`의 스크롤): ⌘/ 시트 중앙값 288ms(목표 250 — 넘었다), 드롭 뒤 페이지 최장 프레임 간격 33ms(목표 100 — 안이다. main의 최장 멈춤은 9ms, 앞선 run 40708161452는 550ms), 스크롤 p95 18.3ms(예산 16.7 — 넘었다. 러너는 가만히 있어도 p95가 약 33ms).
- **냉시작·번들**(`perf.json`): app-ready 중앙값 867ms(예산 1500), JS 3,509,097 B(M4 2,858,393 B).

### 데모 (run 41024983289)
- artifact의 `m5-demo.final.mov`: 206.4초, 장 17개 내장. 해상도·프레임률·`notes`·커서·네이티브 키 수는 이 갱신의 입력에 없어 옮기지 않았고, `m5-demo.chapters.json`(`overlayClashes`)도 입력에 없다. 앞선 `all` 실행의 데모: run 40656813184 196.6초 · 장 17개, 40708161452 200.7초 · 장 17개, 40902667278 194.0초 · 장 17개, 41002306047 200.8초.
- 장 시각표(`m5-demo.final.chapters.txt`):

  | 시각 | 자막 |
  |---|---|
  | 0:03 | Learn을 처음 열면 빈 라이브러리가 가져오는 방법을 안내합니다. |
  | 0:10 | 자료 파일을 창으로 끌어 놓으면 사본으로 가져옵니다. (끌기는 스크립트로 재현하고, 저자⁠·연도와 태그는 데모에서 넣었습니다) |
  | 0:20 | ⇧⌘N 키로 새 컬렉션을 만듭니다. 이름은 트리 안에서 바로 적습니다. |
  | 0:28 | 컬렉션을 오른쪽 클릭하면 새 하위 컬렉션을 만들 수 있습니다. (메뉴 고르기는 스크립트로 재현합니다) |
  | 0:37 | 표의 행을 끌어 컬렉션에 놓으면 그 컬렉션에 넣습니다. 여러 행도 한 번에 넣습니다. (끌기는 스크립트로 재현합니다) |
  | 0:50 | 컬렉션 안에서 ⌘ 키를 누른 채 놓으면 옮깁니다. 토스트의 ‘실행 취소’⁠로 되돌립니다. (끌기는 스크립트로 재현합니다) |
  | 1:04 | 태그의 색을 정하면 번호가 키가 됩니다. 1 키로 붙이고 다시 누르면 뗍니다. (태그는 미리 만들었고, 메뉴 고르기는 스크립트로 재현합니다) |
  | 1:36 | 태그 칩을 누르면 그 태그가 붙은 자료만 보입니다. 여러 개를 누르면 모두 가진 자료만 남습니다. |
  | 1:46 | 항목 패널에서 태그를 더합니다. 새 이름을 쓰고 ↩를 누르면 만들어 붙입니다. |
  | 1:59 | 컬렉션을 보는 중에 파일을 놓으면 그 컬렉션에도 넣습니다. (끌기는 스크립트로 재현합니다) |
  | 2:11 | Finder에서 파일을 끌어 컬렉션 행에 놓으면 그 컬렉션으로 가져옵니다. (끌기는 스크립트로 재현합니다) |
  | 2:21 | ⌘K 팔레트에서 컬렉션도 찾아 바로 갑니다. |
  | 2:33 | 컬렉션을 지우면 확인 시트가 뜨고, 지운 뒤에는 토스트의 ‘실행 취소’⁠로 되돌립니다. (메뉴 고르기와 확인 시트는 스크립트로 재현합니다) |
  | 2:47 | ⌘, 설정 창에서 테마를 바꾸면 두 창이 같은 순간에 바뀝니다. |
  | 2:58 | 다크 모드에서도 같은 화면, 같은 정보입니다. |
  | 3:08 | ⌘/ 키로 단축키 도움말을 엽니다. ⇧⌘N ‘새 컬렉션’⁠과 1–8 색 태그 키도 들어 있습니다. |
  | 3:20 | Learn 둘러보기를 마칩니다. |

- Mac 비평(opus) 판정: 1회차 blocker 0 · major 2 · minor 7 · nit 4, 모두 고침. 2회차(run 40902667278) blocker·major 0, minor 4, dec86b4에서 고침.
  - 1회차(run 40708161452의 PNG와 데모): blocker 0, major 2, minor 7, nit 4. 모두 고쳤다 — f34685c, fd13096, e7335d1, 25dd830, a575fe6, 06aee54. nit (c)(‘컬렉션에 추가’의 두 순서: 네이티브 하위 메뉴는 새 컬렉션이 처음, 웹 팝업은 끝)는 설계로 두고 명세 6.2에 적었다.
  - 2회차 대상 실행:
    run 40902667278
  - 2회차 대상 head:
    da4ca6a
  - 2회차 판정: blocker·major 0, 데모 minor 4. 1회차 13건은 모두 FIXED(nit (c)는 설계로 유지). minor 넷은 dec86b4에서 고쳤다: ch16 캡션이 ⌘/ 시트가 어둡게 한 창 아래에 남음(이제 시트가 뜨기 전에 다 읽히고 시트와 함께 사라진다), ch11·ch12 캡션이 두 줄로 늘어난 태그 선택기의 머리를 가림(캡션이 선택기 위 16px로 올라간다), 쉬는 화살표가 태그 칩 위(트리의 빈 곳, 캡션 위로 옮김), ch2 "스크립트로 재현" 꼬리표가 실행기와 ‘라이브러리’ 이름을 가림(내용 영역 왼쪽 위, 표 머리 아래로 옮김). 데모 스크립트가 이제 캡션·꼬리표·쉬는 화살표가 사이드바의 이름·실행기·태그 칩과 겹치는지 재서 `m5-demo.chapters.json`의 `overlayClashes`에 남긴다.

## M6 작업별 실행 (브랜치 `m6-p1-gate`, macos-15 arm64)

M6의 macOS 실행. 화면을 바꾼 작업마다 CI가 녹색인 뒤 컨트롤러가 그 작업의 suite(`p1`)를 한 번 돌리고 Mac PNG로 비평했다. 저장소가 공개라 모두 무료다. fixture 잡(ubuntu)은 run마다 1분. 날짜는 UTC(run 생성 시각), 번호는 위 M5 표에서 이어진다. 값은 `evidence/<label>/<run id>/evidence/evidence-results/m6-p1.json`·`p1-perf.json`과 `run.json`에서 옮겼다.

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (초 → 과금 분) | 결과 |
|---|---|---|---|---|---|
| 78 | [41220178903](https://github.com/baebae0502/learn/actions/runs/41220178903) | 10-31 16:32 | p1 / 아니오 / e8bb6f6 (Task 4 가져오기 큐) | 128초 → 3분(무료) | **성공**: 증거 테스트 4개, 판정 5/5 ok, PNG 16장 — 진행 토스트·진행 알림·중복 체크박스. Mac 비평(opus) blocker 0 · major 3 · minor 3 |
| 79 | [41282680141](https://github.com/baebae0502/learn/actions/runs/41282680141) | 11-01 06:54 | p1 / 아니오 / 82ef257 (Task 6 휴지통) | 79초 → 2분(무료) | **성공**: 6/6, 판정 10/10 ok, PNG 24장. Mac 비평(opus) blocker 0 · major 1 · minor 4 |
| 80 | [41287153431](https://github.com/baebae0502/learn/actions/runs/41287153431) | 11-01 09:02 | p1 / 아니오 / 7a21c6e (Task 6 수정 1회차) | 69초 → 2분(무료) | **성공**: 6/6, 판정 10/10 ok, PNG 24장. 재확인 blocker·major 0 — 안내 줄·삭제한 날짜·정렬 머리가 그림으로 보임 |
| 81 | [41294293848](https://github.com/baebae0502/learn/actions/runs/41294293848) | 11-01 09:42 | p1 / 아니오 / 113089e (Task 7 중복 정리·수정본) | 81초 → 2분(무료) | **성공**: 7/7, 판정 14/14 ok, PNG 42장 |
| 82 | [41304040298](https://github.com/baebae0502/learn/actions/runs/41304040298) | 11-01 11:55 | p1 / 아니오 / 8a3f40d (Task 7 수정 1회차) | 101초 → 2분(무료) | **성공**: 7/7, 판정 16/16 ok, PNG 45장 — m6-10b 옆 넘침 없음, m6-11 수정 시각과 스크롤, m6-11b 정리 뒤 |
| 83 | [41308308524](https://github.com/baebae0502/learn/actions/runs/41308308524) | 11-01 12:49 | p1 / 아니오 / 54bf654 (Task 8 라이브러리 점검) | 83초 → 2분(무료) | **성공**: 8/8, 판정 19/19 ok, PNG 57장 |
| 84 | [41315155521](https://github.com/baebae0502/learn/actions/runs/41315155521) | 11-01 14:13 | p1 / 아니오 / c6f57db (Task 8 수정 1회차) | 119초 → 2분(무료) | **성공**: 8/8, 판정 19/19 ok, PNG 60장 — m6-21 macOS에서 점검 시트가 커지기만 함(창 아래 남는 높이), m6-21a 줄 안 확인이 빨간 "지우기"와 "취소" |
| 85 | [41322048555](https://github.com/baebae0502/learn/actions/runs/41322048555) | 11-01 15:36 | p1 / 아니오 / 3b31871 (Task 9 백업) | 112초 → 2분(무료) | **성공**: 9/9, 판정 22/22 ok, PNG 73장. 백업 처리량 79.4 MB를 604ms에 = 131.5 MB/s. Mac 비평(opus) blocker 0 · major 3 · minor 3 · nit 3 |
| 86 | [41329295193](https://github.com/baebae0502/learn/actions/runs/41329295193) | 11-01 17:01 | p1 / 아니오 / d1aba7c (Task 9 수정 1회차) | 122초 → 3분(무료) | **성공**: 9/9, 판정 22/22 ok, PNG 73장. 백업 796ms = 99.8 MB/s. 수정 확인: 토스트 순서(백업이 위), 가운데 줄임 위치, 가로 [지우기] [취소], 설정 창 |
| 87 | [41338833344](https://github.com/baebae0502/learn/actions/runs/41338833344) | 11-01 18:52 | p1 / 아니오 / 001447b (Task 10 복원·치명 화면) | 139초 → 3분(무료) | **성공**: 10/10, 판정 26/26 ok, PNG 89장. 백업 615ms = 129.1 MB/s, 복원 638ms. 비평 blocker 0 · major 0 · minor 3 · nit 2 |
| 88 | [41345032757](https://github.com/baebae0502/learn/actions/runs/41345032757) | 11-01 20:05 | p1 / 아니오 / 793638f (Task 10 수정 1회차) | 131초 → 3분(무료) | **성공**: 10/10, 판정 26/26 ok, PNG 89장. 백업 917ms = 86.6 MB/s(러너 편차), 복원 846ms(`quick_check` 포함, 전에는 638). 복원 시트의 위치·문제 줄 간격·카드의 0 칸 없음·치명 화면 확인 |
| 89 | [41350654113](https://github.com/baebae0502/learn/actions/runs/41350654113) | 11-01 21:10 | perf / 아니오 / 1de711a (Task 11 `p1-perf`) | 202초 → 4분(무료) | **성공**: 증거 테스트 10개, `p1-perf.json` 일곱 줄 모두 — 아래 "M6 성능" |
| 90 | [41366843253](https://github.com/baebae0502/learn/actions/runs/41366843253) | 11-02 00:22 | all / 예 / 0c52c22 (M6 첫 `all`) | 31분(무료) | **실패**: 기능 E2E 340/7, 증거 71/2 — M6 기능 E2E와 데모가 처음 Mac에서 돌았다. 러너 화면 1024×768: 항목 패널이 접힌 폭, 시트가 닫힌 뒤 250ms 창 붙잡기, 데모 2장 행 순서, 목업 치명 화면의 글꼴 탐침 → 테스트 수정 5개(0cbf016…e3f1055) |
| 91 | [41380108893](https://github.com/baebae0502/learn/actions/runs/41380108893) | 11-02 02:53 | all / 예 / b7cba47 (최종 검토 수정 뒤) | 37분(무료) | **실패**: 기능 E2E 346/1(commands-coverage: 단축키 시트가 닫히고 216–233ms 뒤의 더블클릭이 붙잡힘 → cac74bc), 증거 73/0, 데모 3:15. Mac 비평(opus) blocker 0 · major 0 · minor 2 · nit 4 |
| 92 | [41384034285](https://github.com/baebae0502/learn/actions/runs/41384034285) | 11-02 03:36 | e2e / 아니오 / cac74bc | 28분(무료) | **실패**: 기능 E2E 346/1 — commands-coverage는 통과, M3 `shell.spec.ts:513`이 탐침 창을 만드는 `app.evaluate`에서 멈춤(러너 탓으로 판정, 다음 두 실행에서 통과) |
| 93 | [41387123318](https://github.com/baebae0502/learn/actions/runs/41387123318) | 11-02 04:12 | all / 예 / 139fec5 (Mac 비평 수정 뒤) | 32분(무료) | **실패**: 기능 E2E 345/2(진행 알림 초당 11 → 스로틀 주기를 알림 끝에서 잼 7eb5b9e, 붙잡기 전 재개 경쟁 → 39b84f2), 증거 71/2(데모 녹화 유실 뒤 버려진 시도가 화면을 1600×900으로 남김 → 0dca24e, M3 툴팁 확인은 그 여파) |
| 94 | [41392677791](https://github.com/baebae0502/learn/actions/runs/41392677791) | 11-02 05:12 | all / 예 / 0dca24e (Mac 비평·디버그 수정 뒤) | 40분(무료) | **성공**: 증거 73/0(건너뜀 2), 기능 E2E 347/0(건너뜀 36), 데모 3:13 · 장 10개, PNG 496장. `p1-perf`: 아래 "M6 최종 `all` 값" |
| 95 | [41465193458](https://github.com/baebae0502/learn/actions/runs/41465193458) | 11-02 14:46 | all / 예 / 1de7f19 (**PR의 최종 코드** — 소유자 문구 결정 다섯) | 39분(무료) | **성공**: 증거 73/0(건너뜀 2), 기능 E2E 348/0(건너뜀 36), 데모 3:16 · 장 10개, PNG 496장 |

**합계(`all` 전): macOS 12회, 30분**(`p1` 11회 26분 — Task 4 3, Task 6 2+2, Task 7 2+2, Task 8 2+2, Task 9 2+3, Task 10 3+3 — 와 `perf` 1회 4분). 전체 합계는 위 M5까지의 79회 571분에 이것을 더해 91회 601분이고, 최종 단계의 6회(`all` 5회와 `e2e` 1회, 207분: 31·37·28·32·40·39)를 더하면 **M6은 18회 237분, 전체 97회 808분**이다(공개 저장소라 무료).

## M6 P1 게이트 (2026-11-02, macos-15 arm64)

- 최종 `all` 실행: **run 41465193458, 1de7f19 — 성공**(증거 73/0, 기능 E2E 348/0). 바로 앞의 run 41392677791(0dca24e, 성공)과의 차이는 소유자의 문구 결정 다섯뿐이다. 그 전의 `all` 세 번과 `e2e` 한 번이 남긴 실패와 고침은 위 표 90–93줄에 있다. 아래 "M6 최종 `all` 값" 밖의 값은 작업별 `p1` 실행과 `perf` 실행에서 옮겼다.
- **최종 run 41465193458의 `p1-perf`**(문구만 바뀐 코드라 아래 run 41392677791 값과의 차이는 러너 편차다): 가져오기 답 고르기 중앙 20.2ms · 놓기 16.7ms, 진행 알림 평균 9.9 · 최대 11, **토스트 그리기 p95 17.3ms(128 표본) — 예산 16.7을 넘었다**, 냉시작 app-ready 중앙 948ms(예산 1.5초 안, M5 867보다 느림 — 같은 코드의 앞 실행은 622), 시작 점검 778ms · 창 생성 뒤 0ms, 휴지통 다시 그리기 86.6ms · 보기 41.4ms, 1,000개 영구 삭제 트랜잭션 112.2ms · 파일 960ms, 백업 176.1 MB/s · 복원 233.3 MB/s, fsync import당 중앙 4.3ms · p95 8.5ms.
- **M6 최종 `all` 값**(`p1-perf.json`, run 41392677791): 가져오기 답 고르기 중앙 14.2ms · 놓기 12.6ms(예산 50), 진행 알림 평균 초당 9.9 · 최대 11(렌더러 도착 시각으로 센 값. main의 보내기 간격은 7eb5b9e부터 100ms 이상 — 단위 테스트, 기능 E2E의 main 쪽 세기는 10 이하로 통과), 토스트 그리기 p95 16.6ms(68 표본, 예산 16.7 — 이번 한 번은 안이다), 냉시작 app-ready 중앙 622ms(M5 867), 시작 점검 중앙 729ms · 창 생성 뒤 0ms, 휴지통 1만 항목 다시 그리기 중앙 68.7ms · 보기 44.8ms, 1,000개 영구 삭제 트랜잭션 79.2ms · 파일 698.6ms, 백업 191.2 MB/s · 복원 276.5 MB/s(64 MB), fsync import당 중앙 2.5ms · p95 4.5ms.
- Mac `all`은 `p1-gate.spec.ts`의 Mac 통과(Q-11m)와 M6 키보드 여정·axe·명령 전수를 포함한다. 시간 한도는 증거 단계 37분(`globalTimeout` 2,160초), 기능 E2E 단계 32분(`--global-timeout` 1,860초), 작업 79분이다(Q-11l: 새 suite가 더한 최악 시간 × 1.5, Q-11l 제안 아래로 내리지 않음).

### P1 판정 값 (`m6-p1.json`, 마지막 실행 run 41345032757)
판정 26개 모두 ok(`tally`: 못 읽음 0 · 실패 0). 실행마다 판정이 늘었다: 5(Task 4) → 10(Task 6) → 16(Task 7) → 19(Task 8) → 22(Task 9) → 26(Task 10). 백업·복원 처리량은 같은 라이브러리(79.4 MB)에서 쟀다.

### M6 성능 (참고값, 판정은 기준 장비)
| 측정(명세 14절) | 예산 | Linux CI run 41348572589 (1de711a) | Mac `perf` run 41350654113 (1de711a) |
|---|---|---|---|
| 가져오기 명령 → 큐 답(1,000 경로), 고르기 / 놓기 | ≤ 50ms (실패선 100) | 17.5 / 11.2 | 14.3 / 8.5 |
| 진행 알림 최대 / 초 | ≤ 10 (실패선 20) | 10 (평균 9.6) | 10 |
| **토스트 그리기 p95** | ≤ 16.7ms (실패선 33.4) | **17.0 (37표본) — 예산을 한 프레임쯤 넘었다** | **18.1 (41표본, 최대 53) — 예산을 한 프레임쯤 넘었다** |
| 냉시작 → app-ready 중앙값 | ≤ M5 값(Linux CI 675, Mac 867) | 569 | 477 |
| 시작 점검(자산 1만) | ≤ 2,000ms, 창 생성 뒤 | 442 (`checkAfterWindow` 모두 ≥ 0) | 377 (최소 0 · 최대 1) |
| 휴지통으로 이동(1,000개) → 표 다시 그림 | ≤ 300ms | 77 | 51 |
| 휴지통 보기 열기(1,000개) | ≤ 300ms | 31.5 | 30.2 |
| 영구 삭제 DB 트랜잭션 / 파일 지우기 | ≤ 500ms / 보고 | 113.9 / 361.5 | 61.1 / 377.8 |
| 백업 / 복원 처리량 | 보고만 | 126.9 / 149.2 MB/s | 345.9 / 463.1 MB/s |
| import당 fsync 중앙값 | 보고만 | 4.9ms (p95 5.3) | 1.3ms (p95 1.9) |

- **토스트 그리기 p95는 Linux CI와 Mac 모두 예산 16.7ms를 한 프레임쯤 넘었다. 통과로 적지 않는다.** 판정 규칙(Task 11 수정)은 20번 이상의 그리기가 필요하고 빗나가면 한 번 다시 재며 모든 시행을 `p1-perf.json`에 남긴다. 수정 뒤 Linux CI run 41351630447은 16ms(36표본, 다시 재지 않음)였고 진행 알림 최대는 11/초(실패선 20 안)였다. 한 번의 값이라 위 표의 17.0을 지우지 않는다. 기준 장비에서 다시 잰다(next-session "M6에서 나온 M7 입력").
- 냉시작은 M5보다 Linux CI에서 106ms, Mac에서 390ms 짧다. `fsync`는 러너 VM의 디스크라 `F_FULLFSYNC`의 실제 디스크 비용을 대표하지 않는다(실기).
- Linux CI 한 번의 시간: 작업 22분 15초(기능 E2E 15분 56초, 증거 5분 01초). Mac `p1` 한 번은 mac 잡 69–139초.

### M6 백업·복원 처리량 (macos-15 arm64, 79.4 MB)
| run | 백업 | 복원 |
|---|---|---|
| 41322048555 (m6-t9) | 604ms = 131.5 MB/s | — |
| 41329295193 (m6-t9b) | 796ms = 99.8 MB/s | — |
| 41338833344 (m6-t10) | 615ms = 129.1 MB/s | 638ms |
| 41345032757 (m6-t10b) | 917ms = 86.6 MB/s | 846ms (`quick_check` 포함 — 전의 638ms에는 없었다) |
| 41350654113 (perf) | 345.9 MB/s | 463.1 MB/s |

- 백업 값은 복사마다 `F_FULLFSYNC`를 포함한다(쓰고, 플러시하고, 다시 읽어 해시를 비교하는 시간까지). 복사는 APFS 복제가 아니라 진짜 복사다(Q-9g).
- 같은 라이브러리에서 86.6–131.5 MB/s로 흔들린다: 러너의 임시 디스크 편차다. 실제 하드웨어의 내장·외장 디스크 처리량은 실기에서 잰다(남은 실기 확인 항목).

### 데모 (`m6-demo.*`)
- 장 10개: ① 큰 폴더 가져오기와 진행 토스트 ② 창을 쓰며 더 넣기 ③ 취소 ④ 중복 같은 선택 ⑤ 휴지통으로 이동과 실행 취소 ⑥ 휴지통 보기에서 복원·영구 삭제 ⑦ 중복 정리 ⑧ 백업 ⑨ 복원과 결과 시트(전환은 재시작이라 결과 시트까지 — 자막이 밝힌다) ⑩ 점검 시트. Linux 보조 녹화 180.9초(전속 3.2분). ⑦ 중복 정리 장은 Mac에서 항목의 네이티브 컨텍스트 메뉴를 열어 "하나만 남기고 휴지통으로"가 "휴지통으로 이동" 위에 있음을 보인다(Linux 투어에는 네이티브 메뉴 그림이 없다 — 러너의 글꼴이 깨진다). 장 1–3은 가져오기 멈춤 훅으로 느리게 한 것이고 자막이 그렇게 말한다.
- Mac 최종본 `m6-demo.final.mov`(run 41465193458, 소유자 문구 반영): 195.7초, 장 10개. 앞 run 41392677791본: 193.5초, 장 10개 — 0:00 가져오기 진행 · 0:08 창을 쓰며 더 넣기 · 0:25 취소 · 0:39 중복 시트 · 1:03 휴지통·실행 취소 · 1:24 복원·영구 삭제 · 1:49 중복 정리 · 2:11 백업 · 2:28 복원 · 2:47 점검.
- Mac 비평(opus, run 41380108893의 창 사진 27장·목업·데모 11장): blocker 0 · major 0 · minor 2 · nit 4. 고친 것: 진행 토스트가 파일 사이에서 파일 이름 줄을 잃고 15px 줄던 것(bbab698, 제품), 데모 7장 네이티브 메뉴의 강조를 고를 줄로 옮김(3c18e57·139fec5 — run 41392677791에서 확인), 데모 포인터 자리·`~/` 경로, 증거 사진의 토스트. 닫은 것: Task 9 C-6의 줄임표 뒤 3px(Chromium 줄임의 남은 폭, CSS로 없앨 수 없음).

## M7a (2026-11-04, macos-15 arm64, 브랜치 `m7a-reader`)

M7a의 macOS 실행. 리더 화면 작업이 끝난 중간 지점(Task 9 뒤)에서 `e2e` 한 번, 끝에 `all` 한 번이다(M7a 명세 12절). 저장소가 공개라 모두 무료다. 번호는 위 M6 표에서 이어진다. 값은 `run.json`과 로그(`evidence/m7a-mid-e2e/41740397794/`)에서 옮겼다.

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (과금 분) | 결과 |
|---|---|---|---|---|---|
| 96 | [41740397794](https://github.com/baebae0502/learn/actions/runs/41740397794) | 11-03 23:35 | e2e / 아니오 / a2e2969 (Task 9 뒤, 번역 이전 코드) | 26분(무료) | **실패**: 기능 E2E 375 통과 · 5 실패 · 36 건너뜀 · flaky 0. 실패 5개는 모두 시험 쪽이다(러너 1024×768 기하) — 아래 "중간 실행의 실패 다섯" |
| 97 | [41797171352](https://github.com/baebae0502/learn/actions/runs/41797171352) | 11-04 08:08 | all / 예 / 6c9b540 (최종 검토 고침 뒤) | 51분(무료) | **실패**: 기능 E2E 397 통과 · 6 실패 · 37 건너뜀, 증거 76 통과 · 2 실패, PNG 569장. 모두 시험 쪽 — 러너 작업 영역 1024×684에서 설정 창 높이가 제한됨(설정 넷 + 데모 오버레이, R-19), 작은 화면에서 pdf.js가 더하는 세부 캔버스(엄격 모드 위반), 메뉴 증거가 M7a의 새 줄('진행', 쪽 색 ▸)을 몰랐음. 이 실행의 데모 프레임으로 Mac 디자인 비평을 했다(아래) |
| 98 | [41806531028](https://github.com/baebae0502/learn/actions/runs/41806531028) | 11-04 09:19 | all / 예 / 1cf261b | 48분(무료) | **실패**: 기능 E2E 402 통과 · 1 실패, 증거 77 통과 · 1 실패. 경합 둘 — 번역 시험의 클립보드 읽기, 정리 성능 증거의 사이드바 행 드러내기 |
| 99 | [41828758808](https://github.com/baebae0502/learn/actions/runs/41828758808) | 11-04 12:22 | all / 예 / 8d26b80 (Mac 비평 고침 A·B) | 49분(무료) | **실패**: 기능 E2E 419 통과 · 0 실패, 증거 76 통과 · 2 실패. 리더 성능의 끌어 선택이 마지막 마침표를 놓침(끌기를 3 px씩 나눔, `dragAlong`), 셸 증거의 확대 정리에 허용 오차가 없었음. 이 실행의 프레임으로 재비평했다(아래) |
| 100 | [41837267944](https://github.com/baebae0502/learn/actions/runs/41837267944) | 11-04 13:21 | all / 예 / 3fedc3e | 48분(무료) | **실패**: 기능 E2E 417 통과 · 2 실패, 증거 78 통과 · 0 실패. 깜빡임 둘 — 100 % 폭을 pdf.js가 캔버스를 바꾸는 중에 읽음(0), 창이 숨은 동안 다시 열기 표본기의 rAF가 멈춤 |
| 101 | [41846187098](https://github.com/baebae0502/learn/actions/runs/41846187098) | 11-04 14:18 | all / 예 / 8554525 | 45분(무료) | **실패**: 기능 E2E 415 통과 · 2 실패 · 39 건너뜀, 증거 78 통과 · 0 실패. 깜빡임 둘 — 한 쪽 PDF 맞춤 시험이 저장된 위치가 적용되기 전에 확대를 바꿈(위치 적용이 덮어씀; `setPdfZoom`이 기다리게 함), M5의 dnd (i) 키보드 놓기(아래) |
| 102 | [41858980059](https://github.com/baebae0502/learn/actions/runs/41858980059) | 11-04 15:33 | all / 예 / 67edbc3 | 0분(러너 없음) | **취소**: mac 잡이 15분 동안 러너를 받지 못했다("The job was not acquired by Runner of type hosted even after multiple attempts", macOS arm64 용량 부족 공지). 시험은 돌지 않았다 |
| 103 | [41862004946](https://github.com/baebae0502/learn/actions/runs/41862004946) | 11-04 15:51 | all / 예 / 67edbc3 | 0분(러너 없음) | **취소**: 같은 이유(러너를 받지 못함) |
| 104 | [41876033771](https://github.com/baebae0502/learn/actions/runs/41876033771) | 11-04 17:21 | all / 예 / f8a7d53 (R-25 다시 열기 고침) | 54분(무료) | **실패(시간 한도)**: 증거 78 통과 · 0 실패, 기능 E2E는 314 통과 · 0 실패에서 31분 한도(`--global-timeout`)에 멈췄다(143개는 돌지 않음). 걸린 시험은 없고, 이 러너는 기능 E2E 동안 spec마다 run 41846187098보다 1.7–2.3배 느렸다(리더와 상관없는 settings·library도 같은 비율). 기능 E2E 단계 한도를 40분, 작업을 87분으로 올렸다 |
| 105 | [41886248509](https://github.com/baebae0502/learn/actions/runs/41886248509) | 11-04 18:20 | all / 예 / c83064d | 0분(러너 없음) | **실패(러너 없음)**: 102·103과 같은 이유로 mac 잡이 러너를 받지 못했다. 시험은 돌지 않았다. 부하가 적은 시간으로 3시간 미뤄 다시 보냈다 |
| 106 | [41917866220](https://github.com/baebae0502/learn/actions/runs/41917866220) | 11-04 21:37 | all / 예 / c83064d (**PR #11의 최종 코드**) | 52분(무료) | **성공**: 증거 78 통과 · 0 실패, 기능 E2E 420 통과 · 0 실패 · 37 건너뜀 · flaky 0, PNG 569장, 데모 `m7a-demo.final.mov` 129.2초 · 장 11개 |

**합계: M7a 11회 373분**(중간 `e2e` 1회 26분, `all` 10회 347분: 51·48·49·48·45·0·0·54·0·52 — 0분 셋은 러너를 받지 못한 실행). M6까지의 97회 808분에 더하면 **108회 1,181분**이다(공개 저장소라 무료).

### 중간 실행의 실패 다섯 (run 41740397794, a2e2969)
진단은 읽기 전용 하위 에이전트가 했고(`mac-mid-diagnosis.md`), 다섯 모두 앱이 아니라 시험이 러너의 1024×768 화면을 가정하지 못한 것이다. 고침은 시험만 바꿨다(31dd54d, 컨트롤러의 정리 0facac3) — Mac 확인은 최종 `all`에서 한다.
- `first-session.spec.ts:184`(빠른 쪽·확대 전환): 250ms 안에 이어진 전환에서 느린 러너의 pdf.js가 낡은 위치로 다시 스크롤해 쪽 필드가 2가 아니라 3이었다. 쪽 필드 확인을 확대 전으로 옮기고 확대 뒤에는 오류 없음·그려짐·잉크만 본다(중간 확신 — Linux에서 재현되지 않았다).
- `sheets.spec.ts:305`와 `:188`(⌘/ 시트가 스크롤하지 않음): 시트의 자연 높이는 754인데 러너의 1440×900 요청 창은 1024×684로 줄어 자리가 652였다. 시트가 스크롤하는지를 "자연 높이 > 상한"과 비교하게 하고(상한은 `main/sheet-geometry.ts`의 `sheetMaxHeight`), 실제 Mac 1440×900을 위해 자연 높이는 770 이하로 지킨다. 시트는 두 단을 유지하고 자리가 모자라면 스크롤한다(R-14).
- `shell.spec.ts:267`(리더 사이드바 위 88px): 시험 도우미가 `--bg-sidebar`를 캔버스에 칠하는데 `light-dark()`를 해석하지 못해 검정으로 떨어졌다. 탐침 요소로 색을 풀고 검정이면 던진다(Linux에서 `[0,0,0,255]` → `[238,241,243,255]`로 재현).
- `table-columns.spec.ts:636`(열 끌기 줄): 기본으로 켜진 진행 열(88)이 최근 연 보기에서 추가일을 1024 화면 밖으로 밀었다. 저장된 폭을 좁게 두고 1024에서 Linux가 먼저 재현하게 했다.

### 앵커 스파이크 (`anchors-spike.spec.ts`, 같은 run)
- 64칸(확대 50·100·200·400% × 회전 4 × 선택 넷) 모두 통과. 최대 **0.78 pt**(50% 확대, `korean.pdf` 1쪽), 100%에서 0. 허용 2 pt 안이다. 같은 시험의 Linux @1x 최대는 1.51 pt(ADR-0009 "시험 행렬과 최대 거리").
- **이 러너는 1024×768 @1x(DPR 1)다(위 "러너 사양" 표).** Retina(DPR 2)의 여유는 여기서 잴 수 없다. 오차는 CSS 픽셀 하나가 몇 pt인지, 곧 1/DPR에 비례하므로 DPR 2는 오차를 줄이기만 할 수 있다. 실제 Retina 값은 실기에서 본다(`next-session.md` "실기에서만 확인할 것 (M7a)").

### 최종 `all` 실행
- Mac `all` 실행: **run 41917866220, c83064d — 성공**(PR #11의 최종 코드, Linux CI run 41886234388과 같은 head). 그 전의 `all` 아홉 번이 남긴 실패와 고침은 위 표 97–105줄에 있다.
- 증거 78 통과 · 0 실패, 기능 E2E 420 통과 · 0 실패 · 37 건너뜀(Linux 기준 그림의 투어 35, Linux 전용 설정 2) · flaky 0, PNG 569장, 데모 `m7a-demo.final.mov` 129.2초 · 장 11개, mac 잡 52분(디스패치부터 52분 8초).
- M7a 시험이 Mac에서 모두 통과했다: `translation.spec.ts` 19, `reader-pdf.spec.ts` 42, `position.spec.ts` 7(R-25 다시 열기 포함), `keyboard.spec.ts` 20, `anchors-spike.spec.ts` 3, `selection-commands.spec.ts` 5, `commands-coverage.spec.ts` 1, `dnd.spec.ts` 24.
- 리더 성능(`reader-perf.json`, 보고값 — 판정은 기준 장비): 첫 쪽 표시 중앙값 173.9ms(예산 2,000), 스크롤 프레임 간격 p95 17.8ms(예산 16.7 — 넘었다, 2배선 33.4 안; 426프레임 중 33ms를 넘은 것 4), 확대 단계 18.7ms(250), 찾기 첫 결과 270ms(500), 썸네일 94ms(1,000), 캐시된 팝업 p95 79.3ms(100).
- Mac에서 처음 도는 것: 번역 시험(`translation.spec.ts`), 리더 성능 `reader-perf.evidence.ts`(Mac 값은 보고값), M7a 투어 장면, M7a 데모(11장 — 12a는 Mac에서 장 10의 종료 후 다시 열기와 1024×684 창을 시험하지 못했다), 중간 실행의 시험 고침 다섯.

## M7b (2026-11-08, macos-15 arm64, 브랜치 `m7b-reader`)

M7b의 macOS 실행. 탭과 뒤로/앞으로가 들어간 중간 지점(Task 7 뒤)에서 `e2e` 한 번, 끝에 `all` 한 번이다(M7b 명세 13절, P-19). 저장소가 공개라 모두 무료다. 값은 로그(`evidence/m7b-mid-e2e/42161659263/`)와 진단(`mac-mid-diagnosis.md`)에서 옮겼다.

### 중간 실행 (run 42161659263, 02d9a61)
[run 42161659263](https://github.com/baebae0502/learn/actions/runs/42161659263) — 11-06 04:17 UTC에 `e2e` / 아니오로 보내 30분(1,804초) 만에 실패로 끝났다. 기능 E2E 464 예상대로 통과(그 가운데 `test.fail` 하나) · 3 예상 밖 실패 · 39 건너뜀 · flaky 0(재시도 없음). 진단은 읽기 전용으로 했고, 넷 모두 앱이 아니라 시험 쪽이다 — M7b 앱의 회귀는 없다. 첫째와 셋째는 M7b가 더한 앱 변경(ebf3579, 자동·너비 맞춤이 문서에서 가장 넓은 쪽 기준이 됨)이 드러냈다. 고침은 시험만 바꿨고 Mac 확인은 최종 `all`에서 한다(R17).
- `first-session.spec.ts`(가져오기 → PDF·영상 열기): 어두운 픽셀 236 ≤ 300. ebf3579 뒤 `sample.pdf`의 1쪽(세로 A4)이 2쪽(가로)의 폭에 맞춰져 캔버스가 282×399로 작아졌다(잉크는 둘 다 캔버스의 0.2%). 문턱이 옛 캔버스(1,422 / 497k px)의 절대값이었다. Linux 1024에서도 재현된다(217). 문턱을 비율(> 0.001)로 바꿨다.
- `first-session.spec.ts` "macOS: exiting fullscreen during the enter transition settles": "unsettled after 10 s" — 실패가 아니다. 알려진 Electron 44 / macOS 경합을 기록한 `test.fail(true)`라 실패가 통과로 센다. 첫째 실패가 `toggleFullscreen` 앞에서 끝나 이 실행은 주 여정의 Mac 전체 화면 경로를 돌리지 못했다 — 첫째를 고친 뒤 최종 `all`에서 다시 본다.
- `readers.spec.ts` "a page that cannot be drawn says so on its own stage…": `data-rendered`가 3을 넘지 못했다(Mac은 늘, Linux는 8번 중 1번). 쪽이 작아져 세 쪽이 한 번에 그려지면 처음 읽은 값이 이미 3이라 더 커질 수 없다. 카운터를 버리고 3쪽 캔버스 폭이 0보다 커질 때까지 기다리게 했다(`pdfCanvas`).
- `tabs.spec.ts` "eleven items ask first…": 확인 시트 호출 기대 1, 실제 0. `Control+a`는 macOS에서 전체 선택이 아니라(⌃A, `gridKeys.test.ts`) 한 자료만 골라져 시트가 불리지 않았다. `ControlOrMeta+a`로 바꿨다. 이 고침 뒤의 macOS 확인 시트 경로는 Mac에서 처음 도는 것이다.

### `all` 실행 (최종 코드까지)
| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (과금 분) | 결과 |
|---|---|---|---|---|---|
| 107 | [42161659263](https://github.com/baebae0502/learn/actions/runs/42161659263) | 11-06 04:17 | e2e / 아니오 / 02d9a61 | 30분(무료) | **실패**: 위 "중간 실행" |
| 108 | [42414868844](https://github.com/baebae0502/learn/actions/runs/42414868844) | 11-07 21:14 | all / 예 / ea66816 (최종 검토 고침 뒤) | 54분(무료) | **실패**: 기능 E2E 496 · 1 예상 밖, 증거 76 · 2 예상 밖. 네이티브 ⌘W가 정보 편집 위에서 창을 닫음 — Task 6부터의 앱 결함(페이지의 `window.close()`는 main의 편집 저장 보호를 지나지 않는다; 32367d1). 데모 7장의 탭 끌기가 취소됨 — 시스템 커서를 옮기는 네이티브 이동이 단추 없는 이동이라 M2가 끌기를 끝냄(R35, 9d2eb19). 실패 썸네일 표시 대비 2.41(아래 109) |
| 109 | [42426802870](https://github.com/baebae0502/learn/actions/runs/42426802870) | 11-07 23:47 | all / 예 / a0c97c1 | 49분(무료) | **실패**: 기능 E2E 497 · 1, 증거 81 · 0, 데모 183.6초 · 9장. 실패 썸네일 대비 — 비브런시로 사이드바가 투명해 page 샷의 그 자리 픽셀은 반투명 홈 색뿐이었다. 시험이 픽셀을 `--bg-sidebar` 위에 얹어 잰다(R37, 98b18dc). 이 실행의 데모로 Mac 디자인 비평(opus): blocker 0 · major 3 · minor 3 · nit 4 |
| 110 | [42439011165](https://github.com/baebae0502/learn/actions/runs/42439011165) | 11-08 02:32 | all / 예 / 00be50d (Mac 비평 고침) | 49분(무료) | **실패**: 기능 E2E 497 · 3, 증거 81 · 0, 데모 183.7초. R39 시험이 1024 러너에서 라이브러리의 접힌 패널부터 세었고(설계대로 접힌다), 키보드 여정이 저장된 자리 적용 전에 F6을 눌러 쪽 필드를 지나쳤다(둘 다 시험, 1017f28). M5 dnd (i)(아래). 이 실행의 데모로 재비평: blocker 0 · major 0 |
| 111 | [42443540025](https://github.com/baebae0502/learn/actions/runs/42443540025) | 11-08 03:38 | all / 예 / 1017f28 | 53분(무료) | **실패**: 기능 E2E 501 · 1 — 첫 실행 여정이 저장된 자리 적용의 다시 그리기 중에 폭 0 캔버스를 읽음(시험, 41457d8). 증거 68 · 2 · 11 건너뜀 — ⌘F 시스템 키 입력이 앞에 있는 앱에 닿지 않았고 M5 사이드바 "주 창이 아닐 때"의 첫 호출이 190초 멈춤. 같은 앱 코드가 110과 112에서 증거 81개를 모두 통과했다(러너 일회성, R45) |
| 112 | [42447639094](https://github.com/baebae0502/learn/actions/runs/42447639094) | 11-08 04:38 | all / 예 / 41457d8 (최종 코드) | 51분(무료) | **실패**: 기능 E2E 499 통과 · 1 실패 · 47 건너뜀(2개는 실패 뒤 돌지 않음), 증거 81 · 0, PNG 609장. 실패는 M5 dnd (i) 하나(아래). M7b 시험은 모두 통과: `tabs` 37 · `history` 13 · `keyboard` 22 · `view-modes` 10 · `position` 10 · `reader-pdf` 53 · `commands-coverage` 1 |
| 113 | [42451371771](https://github.com/baebae0502/learn/actions/runs/42451371771) | 11-08 05:35 | all / 예 / 41457d8 (최종 코드, 다시) | 43분(무료) | **실패**: 기능 E2E 501 통과 · 1 실패 · 45 건너뜀 — `readers.spec.ts` "a page that cannot be drawn…": 확대 1로 돌린 뒤 '다음 쪽'에서 쪽 필드가 2에 머묾(108–112와 Linux에서는 통과). dnd (i)는 통과. 증거 80 · 1 — M4 증거의 ⌘F 시스템 키 입력(111과 같은 모양: 포커스가 '사이드바 가리기'에 있음, 바로 앞 시험이 실제 ⇧⌘R로 Finder를 앞으로 띄운다). 여기서 멈췄다: 최종 코드의 두 실행이 서로 다른 흔들림 하나씩으로 실패했고 각 실패는 다른 실행에서 통과했다(R48) |

- **M5 dnd (i)**(120개 컬렉션 트리, 키보드 놓기의 '클릭' 변형): 놓은 뒤 보기가 포커스를 받지 않은 행으로 옮겨 갔다. Mac에서만 세 번 — M7a run 41846187098, 그리고 110 · 112. Linux는 재현되지 않는다. M7b는 사이드바 코드를 바꾸지 않았다. 67edbc3이 더한 진단 문구가 이번에 보기를 가져간 행과 포커스 기록을 남겼다(R43, `next-session.md` "PR 남은 것").
- Mac 탭 성능(112, `tabs-perf.json`, 보고값): 살려 둔 탭 전환 43.4ms · 내려간 탭 156.9ms · 뒤로 19.9ms · 냉시작 5탭 672ms, 렌더러 `workingSetSize` 탭 1개 260,528KB · 4개 390,480KB.

**합계: M7b 7회 329분**(중간 `e2e` 1회 30분, `all` 6회 299분: 54·49·49·53·51·43). M7a까지의 108회 1,181분에 더하면 **115회 1,510분**이다(공개 저장소라 무료).

## mac-flakes (2026-11-08, macos-15 arm64, 브랜치 `mac-flakes`, PR #13)

M7b의 최종 `all` 두 번(112·113)과 그 앞 실행들이 남긴 Mac 간헐 실패 넷을 M7c 앞의 작은 PR로 고쳤다(M7c 명세 0절 "범위"). 셋은 원인을 찾아 고쳤다: M5 `dnd.spec` (i)의 키보드 놓기(bc82f33 — 키가 React Aria의 첫 드롭 대상을 기다린다), `reader-pdf.spec`의 "offsetParent is not set"(194f49c — 저장된 자리는 탭이 보이는 동안에만 적용), `readers.spec`의 확대 뒤 쪽 넘김(f82a4f3 · d543edb — 쪽 넘김이 pdf.js의 자리를 바로 새로 고침). M4 증거의 ⌘F 시스템 키 입력은 진단만 더했다(fcd77b1 · d2b34f6 — 원인은 모른다). 2026-11-08에 main으로 병합했다(d2598a1). 값은 `run.json`(`evidence/flakes1/42479810434/`)에서 옮겼다.

| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (과금 분) | 결과 |
|---|---|---|---|---|---|
| 114 | [42479810434](https://github.com/baebae0502/learn/actions/runs/42479810434) | 11-08 12:20 | all / 예 / 70e798b (PR #13의 최종 코드) | 52분(무료) | **성공**: 증거 81 통과 · 0 실패, 기능 E2E 504 통과 · 0 실패 · 45 건너뜀 · flaky 0, PNG 609장, 데모 `m7b-demo.final.mov` 191.7초 · 장 9개 |

**합계: mac-flakes 1회 52분.** M7b까지의 115회 1,510분에 더하면 **116회 1,562분**이다(공개 저장소라 무료).

## M7c (2026-11-10, macos-15 arm64, 브랜치 `m7c-images-search`)

M7c의 macOS 실행. 이미지 리더와 본문 검색이 모두 들어간 중간 지점(Task 15 뒤)에서 `e2e` 한 번, 끝에 `all`이다. 최종 코드에서 `all`은 두 번까지 보내고 서로 다른 간헐 실패는 줄마다 적는다(M7c 명세 14절, 계획 P-27). 판정은 Linux CI와 기준 장비이고 Mac 러너 값은 보고값이다.

### Linux 값 (CI run 42654046397, a197d45 — Task 15까지)
Mac 값과 나란히 보려고 옮긴다(예산은 M7c 명세 6·13절, CI는 2배를 넘을 때만 실패한다).

| 줄 | Linux CI | 예산 |
|---|---|---|
| 본문 검색 `search:body` p95(PDF 1,000개, 질의 7종 × 20) | 29.1 ms | 300 ms |
| '본문 일치' `search:pages` p95 | 3.6 ms | 100 ms |
| 추출이 도는 동안 표 스크롤 프레임 p95 | 16.7 ms | 16.7 ms |
| 추출 처리량 · 묶음 쓰기 | 초당 320.9쪽 · 중앙값 13.7 ms(최대 49.7) | 보고값 |
| 1,000 PDF 시드의 DB 크기 | 221,137,352 B | 보고값 |
| 검색 입력 → 정보 결과 그리기 p95(P6) | 40 ms(정보) · 41 ms(정보와 본문) | 50 ms |
| 이미지 탭 열기 → 그림이 보이는 첫 프레임(4032×3024 JPEG, 5회) | 중앙값 **49.3 ms**(47.5–50.7, 처음 연 것 60.2) | 500 ms |
| `library:organize` · 페이로드(P1) | 35.9 ms · 635,433 B | 50 ms · 800,000 B |
| `1` 키 하나 붙임 · 뗌(P3) | 42.8 · 48.5 ms | 100 ms |
| ⌘/ 시트 열기 중앙값(P7) | 99 ms(닫은 뒤 바로 다시 열기 194, 새 세션 103) | 250 ms |
| 표 스크롤 프레임 p95(P8) | 16.8 ms(0.1 넘음 — 2배선 안) | 16.7 ms |
| 토스트 그리기 p95(P9) | 14 ms(표본 23) | 16.7 ms |
| 냉시작 → app-ready | 466 ms | 1,500 ms |

### 중간 실행 (run 42660475115 → 42667344829, a197d45)
[run 42660475115](https://github.com/baebae0502/learn/actions/runs/42660475115) — 11-09 17:01 UTC에 `e2e` / 아니오로 보냈다. mac 잡이 15분 동안 러너를 받지 못해("not acquired by Runner of type hosted even after multiple attempts", GitHub macOS arm64 용량) **시험 전에 취소됐다**. artifact도 시험 결과도 없다. 러너를 받지 못한 것은 시험 결과가 아니다. 컨트롤러 판정 R72: 같은 head로 약 25분 뒤 한 번만 다시 보내고, 또 받지 못하면 중간 실행을 건너뛰어 최종 `all`이 Mac 확인을 맡는다. 다시 보낸 [run 42667344829](https://github.com/baebae0502/learn/actions/runs/42667344829)(11-09 17:43 UTC, a197d45)는 러너를 받아 끝났다: 기능 E2E 574 통과 · 1 실패 · 45 건너뜀. 실패는 `settings.spec.ts:451` 하나이고 시험 쪽 경합이다 — P7이 미리 만든 시트 창을 시험이 설정 창으로 센다. 앱은 설계대로 동작한다(컨트롤러 판정 R74: 최종 확인이 설정 창 하나와 주 창만 세도록 고친다). 중간 확인은 이 실행이 했고, 최종 `all`이 고침을 확인한다.

### `all` 실행 (최종 코드)
| # | run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (과금 분) | 결과 |
|---|---|---|---|---|---|
| 115 | [42660475115](https://github.com/baebae0502/learn/actions/runs/42660475115) | 11-09 17:01 | e2e / 아니오 / a197d45 | 0분(러너 없음) | **취소**: 위 "중간 실행"(같은 head로 다시 보냄 → 116) |
| 116 | [42667344829](https://github.com/baebae0502/learn/actions/runs/42667344829) | 11-09 17:43 | e2e / 아니오 / a197d45 | 29분 | **574 통과 · 1 실패 · 45 건너뜀**: `settings.spec.ts:451` — 시험 쪽 경합(P7이 미리 만든 시트 창을 창 수에 셈), R74로 고침. 위 "중간 실행" |

- Mac `all` (M7c): 최종 코드에서 두 번 돌렸고(두 번 규칙) 기능 E2E는 두 번 다 녹색, 증거는 매번 다른 시험 하나가 실패했다. **조건은 채우지 못했다.**
  - `all` 1회, run 42704566004 (fd5eb6d, 과금 60 분): 기능 E2E 578 통과 · 0 실패 · 49 건너뜀 · 0 불안정, 증거 80 통과 · 1 실패 · 2 건너뜀. 실패는 `perf.evidence.ts:116` — `expectWindow`가 "다음에 새로 생기는 창"을 기다리다 P7이 미리 만든 ⌘/ 시트 창을 잡았다(시험 쪽 경합). b9f48eb에서 고쳤다(R82). Mac 데모 `m7c-demo.final.mov`: 192.6 초 · 9 장면 · ⌘ 키캡, 소유자에게 보냈다.
  - `all` 2회, run 42716660692 (b9f48eb, 과금 71 분): 기능 E2E 578 통과 · 0 실패 · 49 건너뜀 · 0 불안정, 증거 80 통과 · 1 실패 · 2 건너뜀. 실패는 `search-perf.evidence.ts:21` — 논문 20편을 가져온 뒤 `textIdle`에서 600 초 멈췄다. 그 DB에는 추출 작업 20개가 모두 `queued`에 시도 0회였고 그 쪽 글은 하나도 쓰이지 않았다. 그 세션에서 색인이 그 파일들에 시작되지 않았다는 뜻이다. 같은 시험이 1회에서는 통과(28.4 초)했고 Linux CI 세 번과 로컬 1코어 5/5도 통과했다. 원인은 찾지 못했다 — main의 로그가 증거에 남지 않는다. 확인하지 못한 후보 하나: main의 첫 유휴 처리기(`index.ts`의 `prepareSettings`)에서 `text?.firstIdle()`이 `settingsWindow.prepare()`와 `sheets.prepare()` 뒤에 불리므로, 둘 중 하나가 던지면 그 세션에는 일정기가 시작되지 않는다.
  - 두 번 규칙에 따라 세 번째 실행은 하지 않았다. 판단은 소유자가 한다.

## mac-index-hang (2026-11-10, macos-15 arm64, 브랜치 `mac-index-hang`, PR #15)

M7c 판정 R84의 작은 PR이다. M7c `all` 2회(run 42716660692)의 `search-perf.evidence.ts:21` 멈춤을 다음에 가릴 수 있게 기록을 남기고, 원인과 상관없이 고칠 수 있는 순서 하나를 고쳤다. **원인은 아직 모른다.**

- **조사.** 그 실행의 DB에서 추출 작업 20개는 모두 `queued`·시도 0회였고 `updated_at`이 만든 시각 그대로였다(정상 종료, 다음 작업 SQL은 20개를 모두 돌려준다). M7c에 적은 후보 "`prepareSettings`가 던졌다"는 반박됐다 — 코드 캐시에 설정 창과 ⌘/ 시트 창의 preload가 둘 다 컴파일돼 있었다. 남은 후보는 (a) 시작 점검이 끝나지 않음, (b) 루프가 작업 줄이 비기를 기다림, (c) 루프가 작업 시작 전에 던짐(그 뒤로 깨울 것이 없다)이다. 로컬에서 셋을 강제로 일으키면 모두 Mac과 같은 DB가 남았고, 늦게라도 끝나는 점검은 그런 DB를 남기지 않았다. 재현은 되지 않았다(고치기 전 6/6, 고친 뒤 3/3, `taskset -c 0`).
- **바뀐 것.** 일정기는 최근 64단계의 발자취를 남기고 `state()`로 플래그·현재 작업·줄·마지막 오류 코드·보류를 알린다(동작은 그대로). 첫 유휴는 화면과 본문 신호를 먼저 보내고, 설정 창과 시트 창을 각각 따로 준비한다(던지면 `[window] first idle: <단계> failed: <코드>`). 시험용 `textState` 훅이 생겼다. `textIdle`은 min(240 초, 시험 제한의 절반) 뒤에 작업 수와 `textState`를 담아 실패한다. `launch()`는 main의 stdout/stderr를 시험 출력 폴더의 `main.log`에 남기므로 Mac artifact에도 올라간다. search-perf는 통과할 때도 `textState`를 `search-perf.json`에 남긴다.
- **다음 실패에서 읽을 곳**(`textState`의 필드):
  - (a): `sawChecked` false, `main.checkStart`는 있고 `checkEnd`는 없다. 발자취는 `control now` 다음에 `start-waits startupChecked`.
  - (b): `live` · `looping` · `laneBusy`가 모두 true다. 발자취에 `lane-wait`가 있고 `lane-free`는 없다.
  - (c): `looping` false, `lastError`에 코드가 있다. 발자취는 `loop-error`, `loop-end error`이고 `main.log`에 같은 코드가 남는다.
  - 첫 유휴가 일정기에 닿지 않음: `sawFirstIdle` false. `main.firstIdle`이 null이면 신호가 오지 않은 것이고, `text`가 `ok`가 아니면 그 단계가 던진 것이다.
  - 작업이 일꾼 안에서 멈춤: 발자취에 `job-start`는 있고 `job-end`는 없다.
  - main의 JS가 막힘: "no state: main did not answer textState within 10000 ms".

| run id | 날짜(UTC) | suite / 패키지 / head | mac 잡 (과금 분) | 결과 |
|---|---|---|---|---|
| [42774413580](https://github.com/baebae0502/learn/actions/runs/42774413580) | 11-10 07:19 | perf / 아니오 / d2916c1 (PR #15의 최종 코드) | 9분 | **성공**: 증거 18 통과 · 0 실패 · 0 건너뜀 |

- **이 실행의 search-perf**(darwin-arm64, 보고값): `search:body` p95 65.7 ms(예산 300), '본문 일치' p95 9.4 ms(100), 1,000쪽 책 39.7 ms(100), 추출 중 표 스크롤 p95 19.5 ms(16.7 — 러너 한계, M4부터 같다), 처리량 초당 242.2쪽.
- **이 실행의 `textState`**:
  - 첫 유휴의 네 단계(screen · text · settings · sheets)가 모두 `ok`였다. 시작 점검은 87 ms에 끝났다.
  - 발자취의 순서는 `startupChecked` → `firstIdle` → 가져오기 → `control now` → `begin` → `loop-start` → `job-start`였고, 마지막은 `loop-end empty` · `idle-settled`였다. `lastError`는 없었다.
  - 이 실행에서는 순서 변경이 한 일이 없다. 창 준비가 던졌거나 돌아오지 않았다면 그 단계가 `ok`가 아니거나 `firstIdle`이 비었을 텐데, 네 단계 모두 `ok`였다. 그러니 멈춤은 재발하지 않은 것이다.
- 같은 head의 Linux CI run 42768842540: 단위 2,845 통과, E2E 623 통과 · 4 건너뜀, 증거 75 통과 · 8 건너뜀.

**합계: mac-index-hang 1회 9분.**

## T1a (macos-15 arm64, 브랜치 `t1a-tutor`)

T1a의 macOS 실행. 계획은 화면이 모두 들어간 중간 지점(Task 21 뒤)의 `e2e` 한 번과 끝의 `all`이다(T1a 명세 16.5, 계획 P-23). 최종 코드에서 `all`은 두 번까지 보내고 서로 다른 간헐 실패는 줄마다 적는다. CI와 Mac 러너는 가짜 에이전트만 쓴다(`LEARN_AGENT_LIVE`를 켜지 않는다). 판정은 Linux CI와 기준 장비이고 Mac 러너 값은 보고값이다 — 아래 셋만은 Mac 값이 PR 전의 일을 정한다.

### Mac `all`이 재고 정하는 것
결과는 2회차(최종, `520bcd3`) 기준이고, 값은 아래 "all 실행 2회차"의 표에 있다.
- **P-43 답 끝의 다시 그리기**: 답이 끝나 저장된 메시지로 대화 열을 다시 그리는 한 번(`tutor-perf.json`의 끝 다시 그리기 줄 — 가장 긴 작업과 프레임 간격). 받는 동안의 프레임과 따로 보고하는 예산 없는 줄이다(판정 R35). 기준은 Mac에서 50 ms였다.
  - 결과: **닫힘**. 1회차 긴 작업 0 · 간격 37 ms, 2회차 긴 작업 0 · 간격 34 ms라 줄이지 않았다.
  - 이 서버(xvfb, 부하 약 80)의 최종 값(`9a74f5d`)은 긴 작업 0 · 최장 간격 33 ms다.
- **P-45 긴 대화에서 보내기 → 말풍선**: 한 세션이 길어진 뒤의 보내기 → 사용자 말풍선과 "답하는 중…" p95, 예산 100 ms(CI 선 200).
  - 결과: **닫힘**. Mac 1회차 61.6 ms, 2회차 44.3 ms.
  - 이 서버는 63.5 ms(`9a74f5d`, 보고값).
- **P-48 세션 바꾸기**: 메시지 100개 · 답마다 인용 4개인 두 세션을 오가는 p95, 예산 150 ms(CI 선 300).
  - 결과: **닫힘**. Mac 1회차 133.5 ms, 2회차 103.3 ms.
  - 이 서버는 184.1 ms로 예산을 넘는다(xvfb 부하 탓, 보고값). Linux CI는 92.2 ms.
- **데모** `t1a-demo`(`tests/evidence/demo.evidence.ts`, 명세 16.5): 가짜 에이전트로 3–4분, 장 11개(튜터 켜기와 동의 → 에이전트 고르기 → 구간 선택과 질문 → 도구 칩과 흘러나오는 답 → 인용 칩 → 그 쪽과 둘레 → 출처 없음과 원문 근거로 다시 묻기 → 오프라인 실패와 입력창의 질문 → 세션 칸과 이름 바꾸기 → 삭제와 실행 취소 → 라이브러리 "세션" 묶음). Mac 녹화는 ⌘ 키캡이다.
  - 결과: **닫힘**. Linux 녹화는 3:30(고침 2회차 `010d769` 뒤), Mac 2회차 녹화는 3:18.5 · 장 11개.
- **라이트 · 다크 PNG 비평**: Mac 데모 프레임과 Mac 증거 PNG를 라이트 · 다크 모두 디자인 비평(opus)에 낸다 — blocker · major 0건이 T1a의 완료 조건이다(명세 1절).
  - 결과: **닫힘**. 데모는 1회차가 고쳐야 함(0/2/3)이었고 다섯 모두 고쳐 2회차가 승인(0/0/0)이다. 튜터의 라이트 · 다크 Mac 그림은 아래 "튜터 라이트·다크 화면"의 실행에서 승인(0/0/1)이다.
- **스트리밍 프레임**(P-53, 1회차에 더한 보고 줄): 1회차 p95 33.3 ms였고 2회차 16.7 ms로 예산 안이라 **닫힘**.

### Linux에서 Mac 러너의 창으로 (`LEARN_E2E_MAC_WINDOW=1`)
- `tests/e2e/helpers.ts`의 `LEARN_E2E_MAC_WINDOW=1`(기본 꺼짐, `pnpm e2e:macwin`)은 주 창을 macos-15 러너처럼 띄운다: 내용 1024 × 684로 열고, 그 뒤로는 높이만 684로 묶고 폭은 요청대로 둔다(macOS가 창 높이만 작업 영역에 맞추는 것과 같다). xvfb `-screen 0 1024x684x24`로 돌려 페이지의 `screen.avail*`도 러너와 같게 한다(pdf.js가 캔버스를 화면 넓이로 묶어 쪽 상자의 반올림이 바뀐다).
- M9a 중간 Mac 실행(48174279360)의 실패 22개가 이 모드에서 Mac과 같은 수로 재현됐다(1024 × 656으로 묶던 이전 모드는 폭까지 묶어 일부만 맞았다).
- T1a의 spec(`tutor` · `tutor-layout` · `tutor-citations` · `tutor-failures` · `tutor-scope`), `keyboard`, `sidebar`, `collections`와 튜터 증거 파일이 이 크기에서 통과한다. 1024 창에서 깨지던 T1a의 폭을 이것으로 찾아 고쳤다(ff8dd7d).
- 마일스톤이 Mac 실행 전에 크기를 확인하는 방법이다 — 러너 시간을 쓰기 전에 Linux에서 `pnpm e2e:macwin`으로 전체 E2E를 한 번 돌린다(M9a부터 Mac 실행마다).
- 창은 화면의 작업 영역을 따른다(Mac `all` 1 디버그 d4c11e7): `-screen 0 1024x684x24`에서는 위와 같은 창이고, `-screen 0 1600x1175x24`에서는 m9a-shots가 표시 모드를 1600 × 1200으로 바꾼 뒤의 러너다(1600 × 900은 작업 영역이 875라 1440 × 900 창을 담지 못한다). `m9a-shots.evidence.ts`도 Mac 실행 전에 이 모드로 두 번 돌린다: 1024x684에서는 narrow · trash 묶음과 AC03 · 열림 시험이 통과하고 나머지 여섯 묶음은 "the display holds the window…"에서 바로 멈춘다(표시 모드를 바꾸지 못한 Mac이 보일 모습), 1600x1175에서는 그 여섯이 통과한다.

### 단계 한도 (ad11c0b)
- Mac 기능 E2E 단계 62분(`--global-timeout` 61분 — M7c의 37.6분 × 1.317 = 49.5 + 25 %), 증거 단계 37분(그대로 — 21.6분 × 1.19 = 25.8 + 25 % = 32.2가 그 안), Mac 잡 109분(준비 5 + 증거 37 + 기능 E2E 62 + 5), Linux CI 잡 76분. 워크플로마다 주석이 숫자의 근거를 적는다.
- 근거: `eacaeed` 뒤 T1a가 더한 시험이 69f9ea1의 Linux 전체 E2E 59.0분 가운데 14.2분이었다(718개 가운데 114개 — tutor.spec 6.6, 투어 1.7, tutor-failures 1.5, tutor-scope 1.0, dnd 1.0(제목만 바뀐 시험), tutor-layout 0.9, tutor-citations 0.7, keyboard 0.4분 — 큰 것만 적었고, 나머지는 작은 spec들이다). 그래서 나머지를 59.0 / 44.8 = 1.317배로 잡았다. 증거 묶음은 tutor-perf를 더해(13.6분 가운데 2.2분, T1a 데모가 M7c 데모를 대신한다) 1.19배.

### all 실행 1회차 (081bc88)
run 43681139993, macos-15 arm64, 1024×768 화면.
- 증거 82 통과 · 2 건너뜀 · 0 실패.
- 기능 E2E 665 통과 · 4 실패 · 57 건너뜀.
- 청구 82 + 1분.
- 실패 넷은 모두 시험 쪽이었다.
  - `tutor.spec`, `sheets.spec`: 창 도달 helper가 macOS는 창 높이를 화면(684)으로 묶는다는 것을 무시했다. 이제 화면으로 묶는다(`fe65cbf`).
  - `tutor-layout`: 다시 시작할 때 macOS가 1440 폭의 창을 1024 폭 화면에 맞춘다. 그 폭에서는 디자인 명세 2.5가 360 정보 패널을 접으므로 0이 맞았다. 이제 시험이 창을 화면 안의 크기로 잡는다(`1e917a8`).
  - `tutor-scope`: `__CF_USER_TEXT_ENCODING`은 CoreFoundation이 에이전트 프로세스 안에서 정하며 Learn이 넘기지 않는다. macOS에서만 시험이 제외하고(`f1fe4a5`) 명세 4.4가 그렇게 적는다.
- 데모 비평: 고쳐야 함, 0/2/3. 다음을 찾았다.
  - 끌기가 아무것도 선택하지 못했다.
  - ⌘⌫ 알약이 실행 취소 토스트를 가렸다.
  - 인용 칩 앞에 받는 동안 "[[" 가 보였다(제품 고침 `d417470`).
  - 심은 태그가 남았다.
  - 실행 취소가 너무 일찍 왔다.
- 다섯 모두 고쳤다: `a6a7c9f`, `b69fcf0`, `010d769`.
- tutor-perf p95(ms): 말풍선 61.6, 목차 300항목 92.6, 첫 글 83.3, 세션 전환 133.5, 세션 창 43.9, 새 세션 첫 글 253.2, 스트리밍 프레임 33.3.

### all 실행 2회차 (최종, 520bcd3)
run 43702890663, macos-15 arm64. 제품 코드는 `0e49937`과 같다(투어는 macOS에서 건너뛴다). 제품 코드의 마지막 변경은 `9a74f5d`다.
- 증거 82 통과 · 2 건너뜀 · 0 실패.
- 기능 E2E 669 통과 · 0 실패 · 57 건너뜀 · 불안정 0.
- PNG 729장.
- Mac 잡 4,591초, 청구 77 + 1분. T1a의 Mac 두 번 합계는 159 + 2 = 161분이다.
- 데모 `t1a-demo.final.mov`: 3:18.5, 장 11개, 1600×900 화면.
- 데모 비평(opus): **승인**, blocker 0 · major 0 · minor 0.
  - 1회차의 다섯과 3장 자막 유지가 실제 Mac에서 고쳐졌다. 끌기는 화살표 아래에서 바로 선택되고, 알약과 실행 취소 알림은 떨어져 있으며, 받는 동안 "[[" 가 보이지 않고, 태그도 남지 않는다.
  - 사소한 점 둘은 보류한다.
    - 튜터가 보이는 동안 키 알약이 4장부터 왼쪽 아래에 선다(알림이 있을 때만 옆으로 가는 규칙은 다시 녹화해야 확인된다).
    - 실행 취소 위에 쉬는 화살표가 "소"의 오른쪽 반을 가린다. 글자는 읽힌다.
- 이 실행에는 튜터를 찍는 Mac 증거 PNG가 없고 데모는 라이트뿐이었다. 명세 1절의 "라이트·다크 프레임 모두"를 채우려고 소유자 승인으로 아래 좁은 실행을 더했다.

### 튜터 라이트·다크 화면 (suite `t1a`, a93c2d4)
run [43716038526](https://github.com/baebae0502/learn/actions/runs/43716038526), macos-15 arm64, 1024×768 화면(창 내용 최대 1024×684).
- `tests/evidence/t1a-shots.evidence.ts`(`@t1a`): 시험 5개, 상태 15개 × 라이트 · 다크. Mac은 창 그림(`screencapture -l`, 신호등과 사이드바 재질)과 페이지 그림을 함께 찍어 PNG 60장이다.
  - 상태: 동의 카드, 에이전트 고르기, 빈 세션, 붙인 구간, 오는 답, 인용 칩이 붙은 답, 출처 없음과 안내, 오프라인 실패, 날짜별 세션 칸, 이름 바꾸기, 튜터 옆의 실행 취소 알림, 라이브러리 "세션" 묶음, 1024 화면의 좁힘과 접힘.
- 5 통과 · 0 실패, 청구 3분.
- 디자인 비평(opus): **승인**, blocker 0 · major 0 · minor 1.
  - 15개 상태가 라이트 · 다크 모두 실제 Mac에서 통과했다.
  - minor 하나는 보류한다(P-55): 344 px 튜터의 에이전트 고르기에서 "설치 안 됨" 행의 "연결 도구"가 두 줄로 끊긴다. 고치려면 `strings/tutor.ts`에서 U+00A0로 묶고 `strings.test.ts`의 `COMPOUNDS`에 더한다.
- 이로써 명세 1절의 Mac 디자인 비평 조건(라이트 · 다크, blocker · major 0)을 채웠다.

tutor-perf p95(`tutor-perf.json`), **모두 예산 안**:

| 항목 | p95 | 예산 |
|---|---|---|
| 보내기 → 말풍선 | 44.3 ms | 100 |
| 목차 300항목 | 54.3 ms | 100 |
| 보내기 → 첫 글 | 63.8 ms | 500 |
| 스트리밍 프레임 | 16.7 ms | 16.7 |
| 스트리밍 긴 작업 | 0 | 0 |
| 에이전트 시작 | 156.1 ms | 800 |
| main 질문 | 2.3 ms | 20 |
| main 쪽 읽기 | 2.6 ms | 20 |
| 세션 전환 | 103.3 ms | 150 |
| 세션 창 | 58.7 ms | 100 |

- 보고 줄: 새 세션 첫 글 200.1 ms, 끝의 다시 그리기 긴 작업 0 · 최장 간격 34 ms.
- 스트리밍 프레임은 287개 가운데 두 프레임 간격 11개다(1회차 277개 가운데 35개, p95 33.3). P-53은 닫혔다.

## M8a (2026-11-27, macos-15 arm64, 브랜치 `m8a-video`)

M8a의 macOS 실행. 계획은 영상 리더와 자막이 끝난 중간 지점의 `e2e` 한 번과 끝의 `all`이다(M8a 명세 15절). `all`은 최종 코드에서 두 번까지 보내고 서로 다른 간헐 실패는 줄마다 적는다. 새 증거 spec `m8a-shots.evidence.ts`(suite `m8a`, `@m8a`)는 13절 ①–⑦의 상태를 라이트 · 다크로 찍는다.

### HTML 전체 화면 해제 멈춤 — M8a에서 무대 모드로 해결 (빠른 토글 시험 Mac 통과)
- 위 "추가 발견"의 원인은 HTML 전체 화면 API(`requestFullscreen`/`exitFullscreen`)와 네이티브 전환 애니메이션의 경합이었다. M8a는 그 API를 쓰지 않는다: F · 단추 · esc · ⌃⌘F는 main의 무대 제어기(`video-stage.ts`)가 `BrowserWindow.setFullScreen`을 한 번에 하나씩, 마지막 바람이 이기게 처리하고, 렌더러는 창 상태(`windowState`의 `stage`)만 따라 무대 모드를 그린다. 페이지가 들어갈 길도 막았다 — `APP_PERMISSIONS`에서 `fullscreen`을 뺐고 Electron 44에서 `requestFullscreen()`은 거절도 오류도 없이 보류로 남는다(시험은 아무것도 바뀌지 않음을 본다).
- **중간 `e2e` run 45899814765**(`93d0649` — Task 13까지, 청구 53분 · 3,169초): 기능 E2E 716 통과 · 0 실패 · 0 불안정 · 57 건너뜀. `first-session.spec.ts`의 "quick toggles settle: five F presses 50 ms apart end on the stage with the window in full screen"와 `video-stage.spec.ts`의 넷이 **macOS에서 통과했고**, 옛 darwin 전용 특성 시험(`test.fail()`)은 지웠다.
- 같은 실행에서 `will-change: transform`을 준 대본 사이드바의 vibrancy는 기능 E2E로 보이지 않는다(그림 시험의 일). 그 판단은 아래 최종 `all`의 `m8a` 창 사진이다.

### 최종 `all`
- **실행 1: run [45968030204](https://github.com/baebae0502/learn/actions/runs/45968030204)**(`d5d6e65`): 증거 95 통과 · 2 실패 · 2 건너뜀(28.1분), 기능 E2E 695 통과 · 3 건너뜀 · 98 못 돎 · **0 실패**(61분 한도에 걸림). 실패는 셋이고 모두 고쳤다.
  - 데모(`demo.evidence.ts`): 라이브러리 드롭 요약이 "파일 2개(동영상 1 · 기타 1)"였다. macOS는 끄는 중의 `.srt`에 형식을 주지 않는다(`m8a-drop-types.json`: `.srt` → 빈 값, `.vtt` → `text/vtt`, `.mp4` → `video/mp4`, `.pdf` → `application/pdf`, `.txt` → `text/plain`). **Mac의 제품 버그**였다: 영상과 함께 끌린, 형식이 빈 파일을 '자막'으로 센다(`5dbb2a0`, spec-amendments §16 "Mac의 빈 MIME"). 영상 탭 드롭은 빈 형식을 처음부터 받아 Mac에서도 됐다.
  - 목업(`mockups.evidence.ts`): 무대 장면 넷(`reader-video--m8a-full*`)은 글꼴을 잴 탭 · 툴바 제목이 없어 빈 목록이었다 → 탐침이 무대의 자막을 잰다(`5dbb2a0`).
  - 기능 E2E: 796개를 그 러너는 개당 5.27초로 돌렸다 → 전체 한도 88분(5280초), 단계 89분, 잡 142분.
- **실행 2: run [45985418322](https://github.com/baebae0502/learn/actions/runs/45985418322)**(`5dbb2a0`): 증거 **97 통과 · 2 건너뜀 · 0 실패**(33.3분), 기능 E2E 735 통과 · 60 건너뜀 · 1 실패(1.1시간, 새 한도 안). 앞서 같은 커밋에서 suite `demo` run 45983189797과 `mockups` run 45984505608이 성공했다.
  - 실패: `settings.spec.ts:454`(R-22, 1회차에서는 3.2초에 통과). 설정 창만 남긴 뒤 곧바로 온 `activate`에서 `new BrowserWindow({ name: 'main' })`이 "Window name 'main' is already in use"를 던졌다 — Electron은 창이 없어진 뒤 잠시 있다가 창 상태 이름을 놓는다. 창을 닫자마자 Dock을 누르면 창이 안 열리고 main에 잡히지 않은 오류가 나는 **좁은 제품 경합**이었다 → activate 게이트가 25ms마다, 모두 약 1초 동안 다시 시도한다(`00bf482`).
- **`all` 두 번 뒤 확인: suite `e2e` run [46000403137](https://github.com/baebae0502/learn/actions/runs/46000403137)**(`00bf482`): 기능 E2E **736 통과 · 60 건너뜀 · 0 실패**(42.7분). `00bf482`는 main의 activate 게이트만 바꿨고 R-22는 darwin 전용이라 `all` 대신 기능 묶음으로 확인했다. 그 뒤 커밋은 대본 아래 선의 vibrancy CSS 한 줄(`cff01c2`, M8b의 Mac 실행에서 본다)과 시험 · 문서다.
- **무대 재실행(`stage-relaunch.evidence.ts`, 1회차)**: 무대에서 끈 앱은 다음 실행에서 창으로, 사용자가 직접 연 전체 화면은 그대로 복원(창을 보인 뒤 +1006ms에 전체 화면 진입 — 최종 검토가 걱정한 순서라 창을 만들 때 복원을 끄는 고침이 맞았다), 무대에서 죽은 앱도 창으로 돌아온다.
- **Mac 성능(1회차)**: 자막 일치 `cueMatches` p95 33.4ms · 늦게 붙인 트랙 36ms(예산 100), `search.body` 187.5ms(300), 대본 검색 → 강조 p95 33.2ms(50, 입력부터는 195.4ms — 디바운스 150ms 포함), 문장 바뀜 → 오버레이 0ms. 대본 스크롤과 2× 재생의 프레임 p95는 18.1ms로 예산 16.7ms를 넘는다 — 같은 실행의 라이브러리 스크롤도 19.1ms이고, 러너가 60Hz를 지키지 못하는 앞 마일스톤들과 같은 모습이다. 실제 Mac에서 다시 잰다.
- **데모 `m8a-demo.mov`(2회차)**: 장 열한 개 · 1600×900 · 길이 199초(3:19) — 녹화 파일은 300초로 찍고 뒤에 자른다(`recordSeconds` 300, 길이는 장 기록의 `demoSeconds`). Linux 1440×900의 같은 대본은 전체 속도 198.3초(3:18)였고 명세 15절의 3–4분 안이다.
- **Mac 디자인 비평**(1회차 창 사진, `m8a-shots` 39 상태 × 라이트 · 다크): blocker 0 · major 1 · minor 2. **vibrancy는 문제없다** — `will-change: transform`과 −12px 아래 여백을 준 대본 사이드바가 같은 실행의 라이브러리 · PDF 사이드바와 같은 재질(라이트 #F6F6F6, 다크 #383838)이고 이음매가 없다. major: 다크에서 "현재 위치 따라가기" 막대 위 선이 재질 위에서 1.04:1로 사라졌다 → `--separator-on-surface`(`cff01c2`, M5 태그 선택기와 같은 고침). minor(→ M8b): 마우스만 있는 Mac의 고전 스크롤 막대 트랙이 재질 위에 불투명한 띠로 그려진다, 라이트 `scrubber-hover` 창 사진에 말풍선이 늦게 그려졌다(증거만). 러너 화면이 1×라 Retina와, 전체 화면 무대 위의 토스트는 이 실행으로 보지 못했다. 데모 프레임은 따로 비평하지 않았다.

### Mac `all`이 재고 정하는 것
- **실제 영상 재생과 한 프레임 이동**: Mac의 Chromium이 H.264/AAC 재생 · 프레임 단위 이동(`,` `.`)과 `requestVideoFrameCallback`의 프레임 간격 추정이 Linux와 같은지(명세 18절). `video-perf` 줄의 Mac 값과 함께 본다.
- **실제 창 전체 화면 전환**: 무대 모드의 들어가기 · 나오기와 빠른 다섯 번 토글이 `all`에서도 서는지(위 중간 실행은 통과). 들어가기 · 나가기 사건이 2초 넘게 늦으면 창이 전체 화면인 채 무대 없이 남을 수 있다(Task 9 리뷰의 남은 minor) — 이 실행에서 보인 바가 없는지.
- **무대로 끝낸 창(최종 리뷰 M6 · 재검토 N1)**: `stage-relaunch.evidence.ts`(`@m8a`)의 세 시험이 판정한다 — 무대에서 끝내면 다음 실행은 창이고 무대는 꺼져 있다, 사용자가 연 전체 화면(main의 `setFullScreen(true)`)은 끝낸 뒤에도 5초 동안 전체 화면이고 F · esc는 무대만 켜고 끈다, 무대에서 main을 SIGKILL하면 다음 실행은 창이고 진행 중인 것이 없다. `stage-relaunch.json`의 `stageLines`에 실행마다 창을 만들 때의 `isFullScreen`과 `show` · `enter-full-screen`의 순서가 있다. Linux Xvfb에서 이 앱의 창은 전체 화면으로 끝내도 창으로 저장되므로 둘째 시험의 되살리기는 Linux에서 기록만 한다(`restored: false`).
- **대본 사이드바의 vibrancy**: `will-change: transform`과 하단 −12 px 여백이 macOS의 사이드바 재질을 깨지 않는지(`m8a-shots`의 창 사진).
- **끌기 종류**: 플랫폼이 끌기 중에 보고하는 파일 형식(`DataTransferItem.type` — Linux는 `.vtt`를 `text/vtt`, `.srt`를 `application/x-subrip`으로 보고한다)을 `m8a-drop-types.json`이 Mac에서 읽는다. 값이 비면 끌기 관문(5.3)이 영상 탭의 자막 드롭을 놓칠 수 있다.
- **데모**: 열한 장(첫 장 끌어 놓기 · 열기와 재생 키 · 자막 오버레이 · 대본 · 영어 자막 끌어 놓기 · 자막 고르기와 C · F 전체 화면 · 라이브러리 검색 · 시간 행 · 제거와 실행 취소 · 다시 실행)이 `RECORD_SECONDS`(300초) 안에 끝나는지. 두 끌어 놓기는 Finder가 아니라 합성 끌기 사건이며 자막과 태그가 그렇게 말한다.

## M8b (2026-11-30, macos-15 arm64, 브랜치 `m8b-audio-tutor`)

M8b의 macOS 실행. 계획은 시간 리더의 튜터가 끝난 중간 지점의 `e2e` 한 번과 끝의 `all`이다(최종 코드에서 두 번까지 — 중간 `e2e`를 세지 않는다, M8b 명세 17절 · 계획 P-30). 새 증거 spec `m8b-shots.evidence.ts`(suite `m8b`, `@m8b`)는 명세 15절 ①–⑥의 상태를 라이트 · 다크 창 사진과 페이지 사진으로 찍는다. 간헐 실패는 줄마다 적고 원인을 찾는다.

### 중간 `e2e` — run 46287080293 (`b856cb9`, 시간 리더의 튜터 · 화면 붙이기까지)
- 기능 E2E **796 통과 · 5 실패 · 61 건너뜀**(1.1시간). 실패 다섯은 모두 **시험의 가정**이었고 제품 결함이 없었다(고침 `b3bb9524`):
  - `platform.spec.ts:322` 편집 메뉴: Task 15가 편집 메뉴에 "지금 화면 붙이기"(구분선 뒤 한 묶음)를 더했는데 기대 목록이 몰랐다(Linux CI에서도 실패했을 시험).
  - `tutor-time.spec.ts:156`: "열 수 없는 동영상"으로 `sample-hevc.mp4`를 썼다 — **macOS는 HEVC를 재생한다.** 두 플랫폼에서 재생되지 않는 MPEG-4 Part 2 파일(`sample-mpeg4part2.mp4`, M8a와 같다)로 바꿨다.
  - `video.spec.ts:215 · :248 · :327`: 음량 막대를 시험하는데 막대가 접혀 있었다. Task 13의 오른쪽 패널이 동영상 옆에 서자 Mac 러너의 리더가 560 아래가 되어 M8a의 접힘 보호 장치가 처음 닿았다(M8a 비평 Q4의 예고 그대로) — 이 시험들은 막대 자체를 시험하므로 오른쪽 패널을 먼저 접는다.
- 같은 실행에서 오디오 · 무대 · 스크롤 막대 트랙의 기능 시험은 통과했다. 대본의 고전 스크롤 막대 트랙은 기능 E2E로 보이지 않는다(그림 시험의 일 — 아래).

### 최종 `all`
- **실행 1: run [46310713554](https://github.com/baebae0502/learn/actions/runs/46310713554)**(`851fd70`): 증거 **112 통과 · 0 실패** · 2 건너뜀(41.2분), 기능 E2E **809 통과 · 0 실패** · 66 건너뜀(1.5시간).
- **실행 2: run [46327327998](https://github.com/baebae0502/learn/actions/runs/46327327998)**(`a8be103`, 최종 — 그 사이 로그 맨 아래 고정의 제품 버그 고침 `c0e0ec9`, 사이드바 스크롤 막대 규칙 `a8aabcb`, Linux CI 한도 `a8be103`): 증거 **112 통과 · 0 실패** · 2 건너뜀(37.5분), 기능 E2E **810 통과 · 0 실패** · 66 건너뜀(1.3시간). 두 실행 모두 간헐 실패가 없었다.
- **일곱 오디오 형식의 실제 재생**(2회차 `m8b-audio-playback.json`, darwin-arm64): MP3 · M4A · WAV · Opus(OGG) · Vorbis(OGG) · FLAC · AAC 모두 `played: true`, 재생 위치가 0에서 308–785 ms로 늘었다. 소리만 든 MP4는 이 기록에 없다(판별은 단위 시험이 맡고, 이미 가져온 소리만 든 MP4는 동영상 자료로 남는다 — 알려진 한계).
- **캔버스 캡처**: Mac 창 사진 `m8b-frame-chip-{light,dark}`에서 입력창 칩의 썸네일이 시험 영상의 컬러바를 그대로 보인다(평평한 색이 아니다) — 하드웨어로 디코딩된 프레임도 캔버스로 잡힌다. 실제 에이전트 시험에서 그림 한 장은 56,554 바이트로 갔다(ADR-0010).
- **스크롤 막대 트랙**("스크롤 막대 항상 보기"를 켠 두 실행): 홈통 15 px, 트랙 화소는 라이트 246 · 다크 56으로 재질 그 자체(#F6F6F6 · #383838)이고 불투명한 띠(#2B2B2B = 43)가 아니다. 대본 사진 넷 모두 띠가 없다. 1회차 비평이 찾은 PDF 썸네일 열의 띠는 사이드바 전체에 상속되는 규칙으로 고쳤고 썸도 시스템 무게로 낮췄다(`a8aabcb`). 비교용 '재질' 표본이 창 밖([0,0,0])을 찍는 작은 증거 버그가 남았다.
- **데모 `m8b-demo.mov`**(2회차): Mac `demoSeconds` **195.2초(3:15)** · 장 여덟 개 · 겹침 0건 · 1600×900 화면(창 1440×875). Linux 1440×900 전체 속도는 **194.5초(3:14) · 장 여덟 개 · 겹침 0건**이다. M8a는 Linux 198.3초가 Mac에서 199초(3:19, 녹화 파일은 300초로 찍고 뒤에 자른다)였으므로 Mac도 Linux와 비슷하게 나올 것으로 본다(Mac에서 195.2초로 맞았다). 두 끌어 놓기는 Finder가 아니라 합성 끌기 사건이며 자막과 태그가 그렇게 말한다.
- **Mac 디자인 비평**(1회차 창 사진, 73 상태 × 라이트 · 다크): blocker 0 · major 0 · minor 4. vibrancy는 온전하다(사이드바 140 프레임 모두 재질, 인스펙터는 design-spec 8.2대로 불투명). M8a의 다크 구분선 고침도 유지된다(대본 아래 선 1.36 · 1.34:1). 고친 것: m1 PDF 썸네일 열의 불투명 트랙, m2 대본 썸의 무게(`a8aabcb`). 다음 마일스톤으로 넘긴 것: m3 짝 없는 자막 토스트가 Mac 글꼴에서 "notes.ko…"로 잘린다(두 줄로 감싸거나 가운데를 줄인다), m4 증거만(다시 묻기 말풍선이 사진 밖, 1024 화면에서 `consent-380`이 실제로는 344).

### Mac `all`이 재고 정하는 것
- **일곱 오디오 형식의 실제 재생**: Electron의 Chromium이 MP3 · M4A(AAC) · AAC(ADTS) · WAV · Ogg Opus · Ogg Vorbis · FLAC을 macOS에서 다 재생하는지(Linux는 E2E가 지킨다). `m8b-audio-playback.json`이 형식마다 시계가 느는 것을 남긴다. 소리만 든 `mp4`가 오디오로 열리는지와 M4P · Theora는 가져오지 않는지.
- **캔버스 캡처(하드웨어 디코딩된 프레임)**: 지금 화면 붙이기가 `<video>`를 캔버스에 그린다(M8b 명세 9.2). 하드웨어 디코딩 · HDR · 회전 정보가 있는 영상에서는 그림이 다를 수 있다 — 이 실행이 실제 캡처를 사진으로 남기고 크기(≤ 1280) · JPEG 크기(≤ 1 MiB) · 평평한 색이 아님을 본다. 오염된 캔버스는 실패 한 줄로 끝난다.
- **대본 사이드바의 스크롤 막대 트랙과 vibrancy**: M8a가 넘긴 것 둘 — 마우스만 있는 Mac(트랙패드가 아닌)의 고전 스크롤 막대 트랙이 재질 위에서 어떻게 보이는지(`scrollbar-color … transparent`), `cff01c2`의 vibrancy 선. 워크플로의 "Always show scroll bars" 단계는 suite `organize` · `all`과 함께 `m8b`에서도 돈다. 트랙 화소 비교는 **기록만 하고 단정하지 않는다** — 다크 재질 #383838과 불투명 트랙 #2B2B2B가 채널당 13밖에 다르지 않아 이 실행을 읽기 전에는 문턱을 정할 수 없다. 컨트롤러가 사진과 `m8b-scroll-track.json`을 읽고 판정한다.
- **튜터 옆의 동영상**: 동영상 옆에 튜터가 서면 리더가 560 아래가 되어 음량 접힘이 닿는다(위). 토스트 자리(튜터 칸 왼쪽에서 16)와 무대 모드의 패널 숨김이 Mac에서도 서는지.
- **⇧⌘A와 한글 입력**: 입력창에 포커스가 있어도 ⇧⌘A가 메뉴 가속기로 닿는지(Linux의 시험은 `runMenuAccelerator`).
- **프레임 간격과 시간**: 튜터를 연 동영상의 스크롤 · 2× 재생 프레임 p95가 Mac 러너에서도 18 ms 근처인지(M8a와 같은 러너 한계 — 실제 Mac에서 다시 잰다), 오디오 열기 → `loadeddata`, `read_transcript` · 시간 검증 · 화면 붙이기 값(`tutor-perf.json`).
- **Mac 한도**: 증거 단계 52분(Playwright `globalTimeout` 3,060 s), 기능 E2E 96분(5,700 s), 잡 158분 — Linux 시간에서 다시 계산한 값(spec-amendments 17절 F)이 이 러너에 맞는지.
- **데모**: 여덟 장(끌어 놓기 · 오디오 열기 · 튜터에게 묻기 · 시간 칩 · ⇧⌘A · 화면 질문 · 출처 없음과 다시 묻기 · 라이브러리의 오디오 행과 시간 행)이 `RECORD_SECONDS`(300초) 안에 끝나는지, 3–4분 안인지.

## T1b (macos-15 arm64, 브랜치 `t1b-tutor`)

T1b의 macOS 실행. 계획은 바구니 · 여러 자료가 끝난 Task 17 뒤의 중간 `e2e` 한 번과 끝의 `all`이다(최종 코드에서 두 번까지 — 중간 `e2e`를 세지 않는다, T1b 계획 P-26). 새 증거 spec `t1b-shots.evidence.ts`(suite `t1b`, `@t1b`)는 명세 15절 ①–⑪의 상태를 라이트 · 다크 페이지 사진 230장과 Mac의 창 사진으로 찍는다. 아직 값이 없는 자리는 ‹…›로 남겼다. 간헐 실패는 줄마다 적고 원인을 찾는다(Mac `all` 두 번을 넘기지 않는다 — 두 번 뒤에는 멈추고 줄마다 보고한다).

### 중간 `e2e` (Task 17 뒤)
- run 46592408115(`5a673ff`, macos-15): 기능 E2E 875 통과 · 67 건너뜀 · 12 실패(잡 92분). 원인 셋: macOS에서 Control+a가 줄 처음으로 가는 시험의 가정(열 시험 — `41f3908`, `ControlOrMeta+a`와 Control+글자를 막는 단위 시험), 시작 중인 가짜가 옛 대본을 받던 시험 도우미 경합(`35189f1`), 휴지통에 간 탭의 복원(`d91b316`).

### 최종 `all`
- **실행 1**: run 47799817672(`f38340c`, macos-15): 증거(55분) 119 통과 · 5 실패 · 2 건너뜀 · 11 못 돎, 기능 E2E(106분) 전체 한도 6,360 s에서 멈춤 — 826 통과 · 5 실패 · 5 건너뜀 · 140 못 돎. 실패: 증거 `m8b-shots:382` · `m8b-shots:555` · `organize:245` · `t1b-shots:341`, E2E `palette-sessions:24` · `tutor-materials:734` · `:926` · `tutor-scope:427` · `tutor:644`(`tutor:644`는 한도에 잘렸을 뿐 실패가 아니다). 원인 다섯 묶음: (1) 러너 창이 낮다(684) — `t1b-shots:341`의 끌기 시작을 안내 막대 아래로(`3503a36`), `palette-sessions:24`는 684에서 스크롤을 기대(`3c20cf0`); (2) 느린 러너의 빠진 기다림 — `tutor-materials:734`가 복사 전에 클립보드를 읽고 `:926`이 첫 프레임 전에 ⌥⌘5를 누름(`daba53e`, Linux에서 지연으로 재현); (3) `m8b-shots:382` · `:555` — T1b의 자료 표본이 목록 상자 왼쪽(x −1)을 찾아 한 번도 돌지 않은 증거 코드 버그(`5e6c76a`, 단위 시험 더함); (4) `organize:245` — 임시 창이 보인 지 약 50 ms에 닫혀 Electron이 닫힌 창을 건드리고 TypeError 대화상자가 main을 3분 잡아 같은 `describe`의 11개가 건너뜀(`467fdea`, 닫기 도우미); (5) 앱 종료 15초(`ab7360f`의 진단, `915e39b`: `tutor-scope:427`은 깨끗한 종료를 30초까지 기다림). 한도는 `560e052`.
- **실행 2**: run 47842265195(`915e39b`, macos-15): 증거(53분) 132 통과 · 3 실패 · 2 건너뜀, 기능 E2E(2.0시간) 897 통과 · 1 실패 · 77 건너뜀(투어 72 + 5). 간헐 실패 넷 — 모두 시험 경합 또는 하네스 버그로 제품 버그가 아니다: `m8b-shots:706`(M8b ④ 지금 화면 붙이기) — `ask()`가 앞 답을 기다려 둘째 질문의 보낸 목록이 어긋남(`fa8ed63`, `tutor-time:515`와 같은 경합); `t1b-shots:515`(② 영역)와 `:971`(⑨ 대본) — ↩ 뒤 칩이 한 프레임 늦게 포커스를 되찾고 그 포커스가 툴팁을 여는데 시험이 먼저 blur함(`88721a4`, `blurChipBody()`가 포커스를 기다린다. ①도 같은 모양); `tutor-search:153` — 시작 중인 가짜가 옛 대본으로 답함(`c5b121e`, `closeFakeAhead`가 시작 중인 가짜를 기다린다). 모두 지역에서 시간을 늘려 재현(Mac 줄에서 빨강)한 뒤 초록: E2E 237 · 증거 40 · `pnpm test`. 시도 47838092576은 러너를 얻지 못해 취소(단계 없음)되어 세지 않는다. 앱 종료 15초는 시험 #713부터 200번 되풀이됐다(아래 "한도"). Mac `all`은 둘 다 썼다.
- **영역 그림의 크기**(`t1b-region-size.json`, 명세 4.3의 규칙 대 저장한 크기 — 모든 플랫폼에서 쓴다): **실행 2/2에서는 기록이 없다** — `t1b-shots:515`가 기록(`:585`) 앞의 `:175`에서 떨어졌다. Mac 러너의 `devicePixelRatio`는 1(`env.json` scaleFactor 1)이다. 같은 실행의 E2E `tutor-region.spec:124`(끌기)와 `:214`(↩, 보이는 쪽)는 Mac에서 통과했고 둘 다 저장한 그림이 규칙의 크기이고 보낸 블록의 `sha256`이 저장한 것임을 단정한다. **미확인**: 2× 화면에서의 크기(Mac 러너에 2× 화면이 없다), 저장한 크기와 규칙의 크기의 값. 비교용 Linux: 쪽 상자 242 × 205.84 pt에서 968 × 823(규칙과 같다, 이 서버의 Task 20 부분 A). Mac이 규칙과 달라도 이 파일이 남도록 크기를 단정하기 **전**에 쓴다(Task 20 부분 A 리뷰의 판정).
- **문단 강조의 줄 사각형**(`t1b-paragraphs.json`과 `t1b-para-*` · 쪽마다 문단을 칠한 사진): 생성 PDF 여섯(`paper-100` 두 단 · `paragraphs` · `figure` · `injection` · `korean` · `search-30`)에서 저장한 문단마다 텍스트 층의 줄 사각형이 하나 이상 찾아졌는지 — Linux는 `paper-100` 21 · `paragraphs` 5(단언) · `figure` 1 · `injection` 1 · `korean` 1 · `search-30` 1이고 모두 줄을 찾았다. Mac(실행 2/2): **줄 사각형이 짧다 — 실패(M1)**. 라틴 줄이 4–5 %(48 %에서 9–18 px) 짧아 줄 끝 단어가 강조 밖이고(`para-one-column`의 ¶2 줄 셋이 12 · 16 · 9 px 짧음), 한글 줄은 온전하다. 두 단 문단은 단마다 따로 막대가 선다(설계대로). 원인과 고침 `41c0005`(`lang=""`)는 아래 "Mac 디자인 비평". 문단 수와 찾은 줄 수의 값은 읽지 못했다. **Mac에서 다시 찍어야 증명된다.** 한 PDF의 선택이 사각형을 내지 못하면 그 문단은 "표시 못 함"으로 JSON에 남는다(가짜 강조가 아니라 쪽 둘레로 물러난다).
- **페이지 사진**(Mac의 창 사진): 230장 × 라이트 · 다크, 증거 단계 53분(실행 2/2 — 실행 1/2는 55분). 데모 `t1b-demo.mov`: Mac `demoSeconds` **236.2초**(장 열한 개; 생 녹화는 299.6초, 1600×900 60 fps. Linux 1440×900 전체 속도 demoSeconds는 **223.6초**, 마감한 영상 **226.2초** · 장 열한 개). 데모의 끌기(본문 선택 · 영역)는 Playwright의 마우스 합성이다 — 마지막 데모 커밋의 `dragAlong`이 Mac에서 시스템 커서를 끌기의 단계마다 옮기는데(T1a의 끌기는 화살표가 따라가지 않았다) Mac 실행은 아직 시험하지 않았다. 프레임에서 화살표가 끌기를 따라가는지 본다.
- **Mac 디자인 비평**(opus, 실행 2/2의 Mac 창 사진과 데모 프레임 라이트 · 다크): **blocker 0 · major 1 · minor 7** — Needs fixes. major M1 = 텍스트 층 너비(위, `41c0005`로 고쳤고 **Mac에서 증명 안 됨**). 비평의 minor 일곱은 [`next-session.md`](next-session.md) "T1b에서 남은 것" 8번에 있다: m1 답을 받는 동안 칩 툴팁이 이유를 안 말함 · m2 344에서 `@` 판의 비활성 행 툴팁이 커서 행의 끝을 가림 · m3 칩 다섯째 줄의 윗부분이 6 px 안쪽 여백으로 비침 · m4 ⌘/ 시트 772가 802 pt 창에서 2 px 스크롤 · m5 자료 줄 툴팁이 패널 구분선에서 3 px · m6 데모 문단 칩이 2쪽 머리글에 닿음 · m7 증거가 못 본 상태들. 고친 것 하나(M1), 넘긴 것 minor 일곱. 따로 볼 것 넷(carry-21)의 결과:
  1. 줄바꿈 툴팁의 첫 프레임 폭: **보지 못했다 — 닫음**(정지 사진은 글에 맞고, 데모의 60 fps에서 툴팁이 처음 그려진 프레임부터 글에 맞는 상자였다(≈ 200 px, 한도 300). 표본 하나).
  2. 한글 IME 조합(다크): **확인 못 함 — 열림**. 조합 중인 글이 든 Mac 사진이 없다(데모는 `keyboard.type`이라 IME가 없고 `ime.spec`은 기능만 통과). 닫으려면 2-Set 한국어 입력원과 System Events 키 입력으로 조합 중에 찍는 Mac 증거 상태가 필요하다.
  3. 영역 그림의 크기: 기록 없음(위). 규칙은 Mac 1×에서 E2E로 통과, **2×는 미확인**.
  4. 문단 줄 사각형: **실패 = M1**.
- **두 실행 뒤에 들어온 고침(Mac 미증명, 2026-12-08)**: 에이전트 단추 상태 말의 맞춤 P1 `dee4dd9` · 사이드바 제목 P2 `29e34d4` · 가짜 에이전트 `pageLine` P3 `13b2a14`는 Linux에서만 시험했다(M1의 `41c0005`와 같다). 소유자는 줄마다 적은 초록이 아닌 Mac `all`로 병합하는 것을 허락했다.

### Mac `all`이 재고 정하는 것
- **영역 그림의 크기와 캡처**(명세 4.3): 리더가 pdf.js로 영역을 다시 그린다 — Retina(`devicePixelRatio` 2)에서도 긴 변 1280 이하 · JPEG 1 MiB 이하 · 규칙이 낸 크기와 같은지, 가짜 기록의 그림 `sha256`이 `messageImage()`의 것과 같은지. 위 `t1b-region-size.json`.
- **문단 강조의 줄 사각형**(명세 7.7): 실제 Mac의 텍스트 층에서 문단 글 범위가 줄 사각형으로 옮겨지는지(항목 수와 글 길이가 일꾼과 같아야 한다 — 다르면 쪽 둘레로 물러난다), 하이픈 이음 · 단을 넘는 문단이 줄마다 · 단마다 따로 서는지. `t1b-paragraphs.json`.
- **한글 입력 · ⇧⌘A · ⌥⌘A**: 질문 판과 `@` 고르기의 한글 조합이 ↩를 삼키는지(조합 중 ↩ 무시), 입력창에 포커스가 있어도 두 편집 메뉴 가속기가 닿는지(Linux의 시험은 `runMenuAccelerator`). **다크 테마의 한글 조합 상자**: Chromium의 시험용 조합 상자는 다크에서 글이 읽기 어려웠다(Task 16 비평 재확인) — Mac의 실제 IME 조합이 읽을 만한지 본다.
- **줄바꿈하는 툴팁의 첫 프레임 폭**(Task 15 재검토가 넘긴 것): 줄바꿈하는 변형의 툴팁(영역 단추 · 비활성 이유 · 칩 툴팁)이 처음 한 프레임에 전체 폭으로 그려졌다가 글에 맞게 좁아지지 않는지 — 프레임 열 장을 본다.
- **고전 스크롤 막대**("스크롤 막대 항상 보기"를 켠 `t1b`): 칩 줄(네 줄 100)의 스크롤과 `@` 판 · 질문 판이 막대 자리 때문에 흔들리지 않는지. 대본 칸 막대는 M8b의 기록(`m8b-scroll-track.json`)이 정본이다.
- **실패 토스트의 이름 줄**: Task 20이 "이름 + 까닭" 토스트의 이름을 제 줄에 두도록 바꿨다(`toast.css`, 승인된 렌더와 같다). `m8b-library-import-unpaired`가 Mac 글꼴에서도 잘리지 않는지(M8b 비평 m3의 "notes.ko…" 잘림과 같은 줄이다) 본다.
- **C3 '재질' 표본**(M8b가 넘긴 증거 버그): `m8b-shots`의 스크롤 막대 비교가 `material` 표본을 페이지 사진에서 알파 0인 점으로 골라 창 사진으로 옮긴 뒤 `[0,0,0]`(창 밖)이 아닌지 단정한다(Task 20 부분 A, Mac 전용 코드). 점이 없으면 건너뛰지 않고 까닭을 대고 실패한다 — Mac 첫 실행이 이 경로를 처음 돈다.
- **프레임 간격과 시간**: 위 항목의 성능 줄 — `read_pdf_pages` · `search_materials` · `tutor:ask` main, 영역 놓기 → 썸네일, 문단 칩 → 강조, 다른 자료의 칩 → 탭 + 강조, 세션 칸, 팔레트의 세션 묶음 · `sessions:search`, `@` 고르기, v2 다시 뽑기 처리량(`search-perf`의 한 줄 — Linux 136.7쪽/초, M7c Mac 기록과 견준다). Mac 값(실행 2/2, p95, 괄호는 예산): `read_pdf_pages` main 2.4 ms(20) · `search_materials` main 20.5 ms(60) · `tutorCheck` 1 ms(10) · `tutor:ask` main 20.8 ms(40, 구간 8 · 그림 4) · 보내기 → 말풍선 88 ms(100) · 영역 놓기 → 썸네일 84.4 ms(250, 80번) · 문단 칩 같은 탭 62.3 ms(150) · 다른 자료의 탭 283 ms(400) · 세션 칸(세션 200개) 56.6 ms(100) · `sessions:search` main 14.4 ms(30). **예산 위 넷(2배 선 안)**: 팔레트 세션 묶음 그림 **146.3 ms(80, 1.83배)** · `@` 고르기 **61 ms(50, 1.22배)** · v2 다시 뽑기 **188.5쪽/초(290 이상 — 아래, CI 바닥 145는 지킴)** · 다시 뽑는 동안 표 스크롤 **18.3 ms(16.7, 1.10배)**. 팔레트 줄은 예산과 디바운스가 부딪칠 수 있다(`next-session.md` "T1b에서 남은 것" 13번).
- **한도**(`560e052`): 증거 단계 **85분**(Playwright `globalTimeout` 5,040 s, 실제 55분 · 53분), 기능 E2E 전체 한도 **9,480 s**(단계 **159분**, 잡 **254분**). 처음 한도(107분 · 6,360 s · 잡 202분 — 963개 × 5.27초 × 1.25)는 낮았다: Mac은 시험당 **7.65초**(975개)였고 실행 1/2가 6,360 s에서 826개째에 멈췄다. 새 값 = (6,360 + 1,180) × 1.25 = 9,425 s → 9,480 s, 평균법 898 × 7.65 × 1.25 = 143분보다 큰 쪽. 실제 시간: 증거 55분 · 53분, 기능 E2E 실행 2/2 2.0시간(한도 안). 앱 종료 15초(시험 #713부터)가 실행당 약 25분을 더했다(실행 1/2의 추정).
- **앱 종료 15초**(두 실행 모두): 시험 #713(`tutor-frame.spec:480`)의 둘째 실행부터 실행 2/2의 끝까지 200번 실행이 모두 15.26초 이상 살았고 46번은 `launch()`의 10초에 SIGKILL로 끝났다(앞의 755번은 1.02초 이하, 증거 단계 124번은 0.96초 이하). 실행 1/2도 같은 지점(#713의 둘째 실행)에서 시작했다 — 시각이 아니라 시험 순서의 자리다. main의 종료(`before-quit` → `will-quit` → `exit code=0`)는 평균 0.25초(최대 0.46초)에 끝나고 그 뒤 Electron Helper 하나(`ps`의 `?<E`, 추정: 시작 순서로 GPU 프로세스)만 끝나는 중에 남아 main이 `__wait4`로 기다린다(`sample` 104개 중 100개). Learn의 종료 코드 탓이 아니며 **무엇이 이 상태를 켜는지는 열려 있다**(영상을 풀고 프레임을 잡는 `tutor-frame`의 시험이 GPU 프로세스에 일을 시키는 것이 의심되나 시험하지 않았다). 다음 실행에서 `child-process-gone` · `app.getAppMetrics()`로 helper 종류와 pid를 기록하고 `tutor-frame.spec`을 옮긴 실행으로 가린다.
- **실제 에이전트**: 컨트롤러가 개발 서버에서만 돌린다(Mac 러너가 아니다) — ADR-0010 "T1b 결과"(`acp.live.test.ts` 13/13 통과, `tutor-live.spec.ts`의 PDF · 바구니 질문 통과, 화면 질문 시험은 `2e0fe82`의 탐색 기다림(최대 3초) 뒤 `tutor-live.spec.ts` 3/3 통과 — PDF 질문 22.4초 · 화면 질문 · 바구니 질문).

## M9a (macos-15 arm64, 브랜치 `m9-notes`)

M9a의 macOS 실행. 계획은 PDF 필기와 필기 칸이 끝난 뒤의 중간 `e2e` 한 번과 끝의 `all`이다(최종 코드에서 두 번까지 — 중간 `e2e`를 세지 않는다, M9a 계획 P-20). 새 증거 spec `m9a-shots.evidence.ts`(suite `m9a`, `@m9a`)는 명세 18절 ①–⑨의 상태를 라이트 · 다크 페이지 사진과 Mac의 창 사진으로 찍는다(86상태 · 라이트 · 다크 172장, Linux 증거 153 통과 · 50.9분). **Mac 실행마다 먼저 Linux에서 Mac 창 방식(`pnpm e2e:macwin` — 위 T1a의 "Linux에서 Mac 러너의 창으로")으로 전체 E2E를 한 번 돌린다**(Mac 중간 실행 판정). 간헐 실패는 줄마다 적고 원인을 찾는다(`main.log` · `textState` — PR #15). Mac `all` 두 번을 넘기지 않는다. 아직 값이 없는 자리는 ‹…›로 남겼다.

### 중간 `e2e` — run 48174279360(`4c510c2`, macos-15, Task 20 뒤)
- 기능 E2E **1,017 통과 · 22 실패 · 107 건너뜀**, 2.4시간. 한도(`0ecff0c` · `4c510c2`): Mac 기능 E2E 1,074개(목록 1,146 − 투어 72)에 T1b의 9,425 s × 1,074 / 898 = 11,272 s → 전체 한도 **188분(11,280 s)**, 단계 189분, 잡 284분 — 한도 안. 넘치거나 잘린 배치는 하나도 없었다.
- 원인 일곱(분석은 `.superpowers/sdd/2026-12-02-m9a-annotations/mac-mid-debug.md`, git 제외):
  1. **실패 14 — 제품**: M9a의 CSS 단계가 리더 < 480에서 쪽 넘김 ‹ ›를 숨기는데 Mac의 기본 리더가 464다(1024 − 사이드바 240 − 정보 320). 쪽 넘김을 누르는 시험(`first-session` · `history` · `position` · `readers` · `view-modes` · `keyboard :47 · :141`)이 30초 클릭 시간 초과, `reader-pdf :1174` · `tabs :1316`은 막대 기하. 그 단계를 지우기만 하면 리더 463의 막대가 33 px 넘친다. 판정: 쪽 넘김은 Mac 기본에서 서야 한다(M7이 승인했다) — 싼 것부터 내주게 다시 쟀다(`d69a52b`: 쪽 수 < 570 · 확대 ▾ < 520 · 보기의 낱말 < 500 · 쪽 넘김 < 460 — `spec-amendments.md` 19절 A "접는 사다리").
  2. 러너 화면이 창 높이를 684로 묶는다(1440 × 900을 물으면 1440 × 684) — `annotations`의 판 뒤집힘(`:2092`)과 `frame-cards`의 AC04 `portrait-9x16`(`:210`)이 그 높이를 가정했다(시험).
  3. AC03(`annotations-geometry :262`, 200% · 90° 획): pdf.js가 Mac 화면에서 쪽 상자를 `--scale-round-x`(8 px)로 내린다 — 기대를 그 상자로(시험).
  4. 필기 칸(`notes-pane :351 · :483`): darwin의 비침은 진짜라 머리가 끈적이지 않는다 — 설계대로이고 시험이 그것을 몰랐다.
  5. 선택 메뉴(`annotations :1253`): Mac Blink가 컨텍스트 클릭 아래 낱말을 고른다 — 시험. 고르지 않은 낱말의 실제 오른쪽 클릭이 선택 메뉴를 주는지는 다음 Mac 실행이 답한다(`annotations :1304`).
  6. `ime :237`: Mac에서 ⌘ 키가 조합을 끝낸다(제거법으로 정함) — 시험.
  7. `annotations :1220`(두 쪽에 걸친 선택의 필기 하나): **원인을 못 찾음** — 진단을 더했다(`92fc17c`: `selectionSpans`가 버린 쪽과 까닭을 남기고, 프로브가 그려진 쪽을 기다린다).
- 고침(`m9-notes`, 2026-12-10): `d69a52b`(제품, 원인 1) · `d526a40`(시험, 원인 2–6과 `:1304`) · `92fc17c`(진단) · `fa1a892`(Mac 창 방식과 `pnpm e2e:macwin`, README) · `6ecb111`(제품 — 창 방식이 찾음: 튜터 에이전트 단추의 상태 말이 한 번 물러나면 돌아오지 않았다) · `579b704`(시험). 이 서버: Mac 창 방식 전체 1,041 통과 · 6 실패 → 고친 뒤 바뀐 spec 넷 183 통과 · 0 실패, 보통 방식 전체 1,047 통과 · 0 실패(1.6시간).

### 최종 `all`
- 실행 전 Linux의 Mac 창 방식(`pnpm e2e:macwin`): 첫 `all` 앞 `910c446`에서 전체 1,058 통과 · 36 건너뜀 · 0 실패(1.5시간). 고친 뒤마다 다시 돌렸다 — `4d33f2c`에서 전체 **1,061 통과 · 0 실패 · 36 건너뜀**(1.6시간, 보통 방식도 1,061 · 0), 마지막 고침 `876782d`에서 건드린 spec 다섯(`annotations` · `keyboard` · `reader-pdf` · `notes-pane` · `time-memos`)이 두 방식 모두 189 통과 · 0 실패 · 15 건너뜀. 이 방식으로는 아래 실행 1의 제품 버그(오른쪽 클릭)가 보이지 않았다 — 방식은 Mac의 판정을 대신하지 않는다(`next-session.md` "M9a에서 남은 것" 4).
- **실행 1**: run 48703731432(`a00d278`, macos-15) **실패** — 증거 148 통과 · 4 실패 · 2 건너뜀(1.2시간), 기능 E2E 1,057 통과 · 2 실패 · 114 건너뜀(2.7시간). 여섯 실패와 원인(분석은 `.superpowers/sdd/2026-12-02-m9a-annotations/mac-all-1-debug.md`, git 제외):
  1. `m9a-shots` M9a pdf와 3. library — 러너의 1024×684 창에서 1440×900용 장면이 돌았다(시험). 고침 `d4c11e7`: 묶음마다 화면을 1600×1200으로 바꿔 1440×900 창을 열고, 자리가 없으면 그 말과 함께 멈춘다(`displayplacer`, `macos-evidence.yml`).
  2. `m9a-shots` M9a video — 쪽 사진은 비침을 거의 검정으로 그려 대비를 틀리게 쟀고(2.37), 실제 재질 위에서 **다크의 고른 행 2차 글이 3.5:1**(`#404040`) · 3.9:1(`#383838`)이었다. 틀린 잼과 제품 결함이 겹쳤다. 고침 `e444303`(고른 행의 글이 `--sidebar-count-selected`를 쓴다 · `cssContrast`가 재질 위에서 잰다) · `cefa6e1` · `e6918a2`(`inkContrast`가 알파를 합성).
  4. `organize-perf.evidence.ts:158` — M9a의 제품 회귀(중복 항목이 들어갈 때마다 스냅숏을 읽음), Linux CI 1에서 이미 고쳤다(`21fc6f0` · `f1198d8`).
  5. `annotations.spec.ts:1308` — **제품 버그**. Chromium 152.0.7977.167은 Mac의 낱말 고르기를 `contextmenu`의 **기본 동작**(`ContextMenuController` → `UpdateSelectionForContextMenuEvent`)에서 해서, 어떤 리스너도 그 낱말을 보지 못했고 실제 오른쪽 클릭은 편집 메뉴의 복사하기 하나만 띄웠다. Linux의 시험이 낱말 고르기를 `contextmenu` 앞으로 흉내 내 통과하고 있었다. 고침 `f574067`: darwin에서 무대가 낱말(`RP/contextWord.ts`)을 직접 고르고 기본 동작을 막아 선택 메뉴를 띄운다.
  6. `tutor-frame.spec.ts:268` — T1b의 시험. 영상이 15초 동안 'opening'이었고 증거에 원인이 없다(미디어 이벤트가 오지 않았다 — main의 프로토콜이 범위 요청에 답하지 않았거나 미디어 파이프라인이 멈춘 두 후보). **원인을 모른다.** `videoReady`가 실패하면 요소의 상태 · 2바이트 범위 요청 · IPC 왕복을 말하게 했다(`6ed9fe1`). 실행 2에서 다시 나지 않았다.
- **실행 2**: run 48798224524(`b0e9fa3`, macos-15, 마지막 Mac 실행) **증거만 실패** — 기능 E2E **1,062 통과 · 0 실패 · 114 건너뜀**(M9a의 첫 전부 녹색 Mac 기능 E2E), 증거 151 통과 · 1 실패 · 2 건너뜀: `m9a-shots` board 묶음의 심기(`m9a-scenes.ts:969`)가 `readingPlace`에 null 앵커를 넘겼다. **시험 문제**: 심기가 필기의 앵커를 선택과 다른 단계에서 읽었고, 그 사이 패널을 닫은 뒤의 쪽 맞춤 새로 고침이 글 층을 숨기며 선택을 버려 앵커가 null이었다(Linux에서는 새로 고침이 먼저 와서 가려졌다). 제품의 모든 필기 만들기는 null이 아닌 앵커를 만든다. 고침 `76f1743`(선택과 읽기를 한 단계에서, 앵커가 생길 때까지 다시) — Linux 보통 · Mac 창 방식에서 입증, Mac에서는 다시 돌리지 않았다. 같은 날 Linux CI 3의 `annotation-perf` @1(시험 훅이 main의 질의 안에서 돎, `8a57c9b`)은 `acceptance.md`의 Linux CI ③.
- **두 번을 다 썼다.** 실행 2는 초록이 아니고, 큰 지적 7(스테이지 고리)의 고침은 그 뒤에 들어와 Mac에서 보지 못했다. 병합 결정: ‹대기: 소유자 결정 — 컨트롤러›.
- 실행 2가 답한 것: ① `annotations:1332`(옛 `:1308`) — 고르지 않은 낱말의 실제 오른쪽 클릭이 선택 메뉴를 열고 밑줄이 그 낱말에 선다(통과 — 위 분석이 맞았다). ② 화면 바꾸기: 1440×900용 묶음이 1600×1200 모드에서 1440×900 창으로 찍혔고 narrow · trash 묶음은 러너의 1024×684에 남았다. ③ 고른 행 대비(다크, 창 사진, 칠 `#525252`): 필기 칸 인용 · 시간 메모 시계 **6.54:1**(고치기 전 3.92), 카드 행의 시계 · 꼬리 6.54 / 6.35(3.79), 힌트 6.48. 라이트는 그대로 5.05(행 · 시계) · 4.83(꼬리) · 4.97(힌트). ④ 데모에서 고리가 보이는 시간 54초 → 1.8초(도구 키 뒤 고리는 사라졌고, 남은 것은 큰 지적 7과 esc 뒤 무대의 고리 — 후자는 판정대로). ⑤ 38상태가 모두 찍혔다. ⑥ 15 pt 휴지통 판은 칩 위로 4 px 열리고 타일 모서리가 보이지 않는다. ⑦ `organize-perf`가 통과했다.
- **실행 2의 보고값**(판정은 기준 장비 P6; 괄호는 Mac 실행 1 · Linux CI 3): 영상 seek 오차 0 ms · seek 379 ms(1280×720); 펜 반응 p95 31.6 ms(Mac 1 31.3 · Linux CI 3 31.2), 추출 중 프레임 p95 18.7 ms(예산 16.7, 2배 선 안 — Mac 1 18.9), 가장 긴 프레임 62.6(74.3), 펜을 뗀 뒤 저장까지 p95 68.5(60.5), 저장 main p95 획 6.7 · 지우개 8.8(4.8 · 11.9), 층 다시 그리기 p95 3.5(2.7 · Linux 1.6), 확대 프레임 0, 되돌리기 → 화면 p95 31.2(35.7 · 22.8), `annotations:list` main 142.8(350.6 · 102.2, 예산 120) · renderer 107.4(308.7 · 35.8, 예산 100), 필기 칸 열기 67.4(119.8 · 52.2), 칸 스크롤 프레임 p95 18.8(35.5 · 16.8), 메모 더하기 포커스 p95 30.5(26.6 · 17.5), 다섯 획 다시 그리기 4.5(5.9 · 2.2), 3,000점 펜 33(32.6 · 31.2). **정지 화면으로 메모 → 그리기 모드 준비(`frameReadyP95`, 1280×720)는 Mac 실행 2에서 513.9 ms(Mac 1 800.9, 예산 200 · Linux CI의 2배 선 400, Linux CI 3 44.4)로 2배 선을 넘는다** — Mac 러너에서 Linux의 약 11배이고 원인은 조사하지 않았다(러너는 VM이라 영상 프레임 읽기가 소프트웨어 길을 탈 수 있다는 추정뿐). 보고값이고 판정은 기준 장비다. `mac-verification` 아래 "남은 실기 확인 항목"과 `next-session.md`에 실기 확인과 M9b의 미룬 일로 적었다.
- 증거 suite `m9a`의 사진: 비평이 읽은 것은 창 사진 186장(93상태 × 라이트 · 다크)과 쪽 사진, `manifest.json` · `env.json` · `m9a-retina-ac03.json` · `m9a-real-pointer.json`(artifact `evidence-adhoc-48798224524`). board 묶음은 그 실행에서 떨어졌다. 데모 `m9a-demo.mov`: Mac 녹화 1600×900 **299.1초**(비평이 잰 길이, artifact `demo-adhoc-48798224524`; `demoSeconds` 필드는 읽지 못했고 실행 로그의 데모 시험은 5.5분이었다. 끝의 라이브러리 25초는 `finish-demo.sh`가 자른다), Linux 1440×900 228.4초 13장. 이 데모는 큰 지적 7의 고침 앞의 코드다.
- **Mac 디자인 비평**(opus, Mac 창 사진과 데모 프레임 라이트 · 다크, 조건 blocker · major 0): **조건에 못 미쳤다.** 1회차(실행 1): 고쳐야 함, blocker 0 · major 4 · minor 2. 재검토 1(실행 2): 고쳐야 함 — 지적 1 · 3 · 5 · 6 고침, 2 일부(고리 54초 → 1.8초), 4는 실기 확인으로 판정, 새 **major 7**(도구 키 H 뒤 하이라이트를 누르면 쪽 전체에 고리가 선다 — 누름이 포커스를 옮기지 않아 `:focus-visible`이 되살아났다), minor 8(밑줄 아래 판이 선택 고리에 닿음, 라이트에서 고리 y 307 · 판 테두리 308), minor 9(다크에서 고른 카드의 힌트 "메모 쓰기"가 메모 글과 같은 (232,234,236) 대 (233,235,238)). 고침: `4bb68b0`(누름은 조용함을 그대로 둔다 — 도구 키 뒤 하이라이트를 눌러도 쪽 · 무대에 고리가 서지 않는다, E2E를 먼저 빨갛게), `5729630`(판이 고리 바깥 가장자리에서 2 px), `876782d`(`--sidebar-hint-selected`, 다크 oklch 87% — 재질 `#404040` 위 4.74:1). Linux 두 방식에서 다섯 spec 189 · 0 실패, 투어는 `m9a-pop-underline` 둘만 다시 찍음(`5591afb`, 갱신 없는 투어 79/79). **큰 지적 7은 실제 Mac에서 아직 보지 못했다** — 다음 Mac 실행이나 실기에서 먼저 볼 것(아래 "남은 실기 확인 항목"의 M9a 줄)이다.

### Mac `all`이 재고 정하는 것
- **펜 반응(AC17 Mac 값)**: `annotation-perf.json`의 세 줄 — 펜 입력 → 화면 p95, `big-1000.pdf` 추출 중 그리기 프레임 p95 · 가장 긴 프레임(보고값, 판정은 기준 장비 P6). 러너는 합성 포인터이고 트랙패드 · 실제 포인터는 실기다. Linux 첫 값(Task 14, 두 코어, 획 하나 85점): 중앙값 6.1 ms · p95 11.3 ms · 최대 15.2 ms.
- **AC03 · AC04**: 러너는 1×라 AC03의 Retina(2×) 오차는 잴 수 없다(ADR-0009 스파이크와 같다 — 오차는 1/DPR로 줄기만 한다). AC04는 하드웨어 디코딩 프레임 위의 정지 화면 카드 획.
- **한글 IME(다크)**: 필기 판의 노트 칸 · 메모 칸 · 카드 글에서 **실제** IME 조합을 다크 테마로 찍는다 — 숫자가 아니라 한글 음절(예: "의")을 조합한다. Chromium의 노란 조합 바탕(#FFDD55)이 보이면 **모든 글 칸의 blocker**다(Task 13 비평 판정). ⌘↩, 네이티브 메뉴의 "노트 추가" / "노트 편집" 줄, 노트 칸에서 조합 뒤 한글 ↩(Task 13). T1b가 남긴 같은 항목(질문 판 · `@` 고르기)과 함께 닫는다.
- **오른쪽 클릭과 메뉴**(Task 12): 필기 위의 실제 오른쪽 클릭이 필기 메뉴를 여는지(누르기 전의 선택 규칙), 고르지 않은 낱말의 오른쪽 클릭(`annotations :1304`), 선택 메뉴 "복사하기"의 ⌘C 표시.
- **2× 래스터**(Mac PNG 비평): 지우개 커서 고리(Task 11 부분 B), 선택 고리의 끝이 줄의 마지막 글자에 닿지 않는지(Task 12 비평 재확인 B — 평범한 하이라이트 장면은 끌기를 낱말 가장자리에서 시작 · 끝내게 다시 찍는다). 1×에서 밑줄의 고리와 필기 판의 가장자리가 닿는지 — 닿으면 판의 4 px를 선이 아니라 고리에서 잰다(Task 13 비평).
- **비침 사이드바**: 필기 칸의 쪽 머리가 비침 위에 불투명한 띠를 그리지 않는지 — 필기 칸을 다크로 한 번 스크롤한다(Task 16). 시간 메모 칸을 다크로 비침 아래에서 한 번 본다(Task 17).
- **Mac 기본 창의 PDF 도구 막대**: 리더 464에서 쪽 넘김이 쪽 필드 4 px 뒤에 서고 확대 ▾와 보기의 낱말이 물러난 모습, 리더 460–499의 보기 아이콘(lucide `Eye`, 28×28 · 안쪽 고리 · ▾ 없음 — Linux에서 디자인 확인을 끝냈다, 이 Mac 사진은 2×의 확인).
- **`annotations :1220`**: 떨어지면 `main.log`에서 `selectionSpans`가 버린 쪽과 까닭을 읽는다.
- **한도**: 최종 실행의 한도는 Task 21 부분 B가 잰 Linux 시간으로 다시 셈했다(사전 점검 R-D19b — 증거 50.9분 · E2E 89.3분): 증거 단계 110분 · 전체 109분, 기능 E2E 단계 192분 · 전체 191분, Mac 잡 312분(Linux 잡 141분).
- **실제 에이전트**: M9a에는 튜터의 새 길이 없다(제안 카드는 M9b). P2 게이트 G1의 질문은 가짜 에이전트다.
- **Mac 사진이 없는 것**(Mac 비평 재검토 1): 러너에 확대(2×) 방식이 없어 선택 고리의 끝(C3) · 지우개 커서의 2× 래스터(C12 — 1×는 찍힘) · AC03의 Retina 오차는 사진이 없고, 투어가 Mac에서 건너뛰어(79장면 건너뜀) `tutor-narrow-980`의 15 pt(C9)도 없다. 네이티브 메뉴와 IME 조합은 CI가 찍을 수 없다. 필기 칸의 사진은 모두 스크롤 전이라(C4) 다크로 스크롤한 모습이 없다. 아래 "남은 실기 확인 항목"의 M9a 줄이 이것이다.

## M9b (macos-15 arm64, 브랜치 `m9b-proposals`)

M9b의 macOS 실행. M9b는 작아 중간 `e2e`가 없고 끝에 `all` — 최종 코드에서 두 번까지다(M9b 계획 P-19). 그 전에 이 서버에서 로컬 전체 E2E(`taskset -c 0-3`) → **`pnpm e2e:macwin`**(Mac 러너의 창, Linux) → Linux CI 녹색. 간헐 실패는 줄마다 적고 원인을 찾는다(`main.log` · `textState`). 새 증거 spec `m9b-shots.evidence.ts`(suite `m9b`, `@m9b`)는 명세 18절 M9b ①–⑤의 상태를 라이트 · 다크 페이지 사진과 Mac의 창 사진으로 찍는다(7시험 · 40상태 · 페이지 사진 80장 — Mac은 창 사진 80장을 더한다; 1440 묶음은 M9a처럼 화면을 바꿔 1440×900 창에서, `narrow`는 러너의 기본 창에서 튜터 380 · 320). `@m9b`는 그 일곱과 `tutor-perf`의 M9b 줄을 고른다. **M9b는 M9a에 기댄다** — M9a의 병합(초록이 아닌 Mac `all`)은 소유자의 결정을 기다린다. 아직 값이 없는 자리는 ‹…›로 남겼다.

### 실행 전 — Linux의 Mac 창 방식
- Task 14(`8c19d3a`, `LEARN_E2E_MAC_WINDOW=1`, xvfb 1024×684, `taskset -c 20-23`): 1,203개 가운데 **1,087 통과 · 79 실패 · 37 건너뜀**(2.0시간). 79는 모두 투어다 — 방식이 창 높이를 러너의 684로 묶어 투어의 1440×900 창이 첫 크기 검사(`tour.ts`)에서 떨어진다(어느 머리에서나, 실패도 버그도 아니다). **투어 밖 실패 0.** 투어는 Mac에서 곧바로 건너뛴다.
- 그 전의 튜터 spec(Mac 창 방식): `6f254ab` 216 통과 · 3 건너뜀 · 0 실패(28.1분), `e5f93d3`(+ `ime`) 229 통과 · 3 건너뜀 · 0 실패.
- 최종 머리: ‹대기: `pnpm e2e:macwin`(최종 머리) — 컨트롤러›.

### 최종 `all`
- 한도(M9b Task 15에서 다시 셈, Task 17이 반올림을 고침 — `spec-amendments.md` 19절 B4 "Mac 한도"): 증거 — Linux 57.7분 · 창 사진 252장에서 124.3분 → **Playwright 전체 125분(7,500 s) · 단계 126분**; 기능 E2E — 1,124개(목록 1,203 − 투어 79) × T1b의 율 → **전체 197분(11,820 s) · 단계 198분**; 잡 **334분**(5 + 126 + 198 + 5, GitHub 최대 360).
- **실행 1**: ‹대기: Mac `all` 실행 1(run id · 머리 · 증거 / 기능 E2E 수 · 실패와 원인) — 컨트롤러›.
- **실행 2**: ‹대기: Mac `all` 실행 2(run id · 머리 · 증거 / 기능 E2E 수 · 실패와 원인) — 컨트롤러›.
- 병합: ‹대기: 소유자 결정(M9a의 병합 뒤, 초록이 아닌 Mac이면 소유자) — 컨트롤러›.
- 데모 `m9b-demo`(7장, 1분): Linux 1440×900 전속 **60.9초**, Mac ‹대기: Mac 데모 길이 — 컨트롤러›.
- **Mac 디자인 비평**(opus, Mac 창 사진 `m9b-shots`와 데모 프레임, 라이트 · 다크, 조건 blocker · major 0): ‹대기: Mac 디자인 비평 — 컨트롤러›.

### Mac `all`이 재고 정하는 것
- **frame-ready의 나눔**(M9a의 이월 — 위 "M9a"의 실행 2 보고값): 정지 화면으로 메모 → 그리기 모드 준비가 Mac 러너에서 513.9 ms(실행 1 800.9, 예산 200 · 2배 선 400)였다. M9b Task 15가 `annotation-perf.json`에 `captureP95`(누름 → `learn:frame:captured` — `<video>` 프레임을 떠서 JPEG로) · `drawP95`(그 표 → 면과 막대가 선 첫 프레임)를 더했다. Linux: 전체 83.3 · 캡처 **38.4** · 그리기 **49.2** ms(반반). Mac: ‹대기: Mac frame-ready 나눔(전체 · 캡처 · 그리기) — 컨트롤러›. 판정은 기준 장비(P6)이고, 느린 쪽이 캡처면 프레임 캡처 길을, 그리기면 그리기 모드의 첫 그림을 프로파일한다(`next-session.md` "실기에서만 확인할 것 (M9b)").
- **M9b의 성능 두 줄**(`tutor-perf-m9b.json`): `propose` main p95(예산 10 — Linux 9.8 ms는 이 서버의 NFS 홈, 로컬 디스크 5.0)와 노트로 저장 → 표지 · 칸의 행 p95(예산 150 — Linux 111.7 ms). Mac: ‹대기: Mac `propose` · 받아들이기 p95 — 컨트롤러›.
- **카드 글 영역의 한글 IME(다크)**: 제안 카드의 고치기 칸(노트 · 문제 · 정답)에서 실제 IME 조합을 다크로 — 노란 조합 바탕(#FFDD55)이면 모든 글 칸의 blocker(M9a의 같은 줄과 함께). CI는 IME 조합을 찍을 수 없다 — 실기.
- **VoiceOver**: 제안 카드(`group` "노트 제안 · 42쪽 ¶3", Tab 순서 자리 칩 → 정답 보기 → 버리기 → 고치기 → 저장), 받음 · 지움 · 버림 줄(`status` — 결정 뒤 포커스가 바뀐 줄의 컨트롤로), 필기 칸의 확인 문제 행(`option`의 Space · 설명 "정답 보기" / "정답 가리기, 정답 · …" · 리더의 읽기 영역이 말하는 여닫음)과 시간 메모 칸의 행(접힘 단추). 러너는 VoiceOver를 돌리지 않는다 — 실기.
- **네이티브 메뉴**: 확인 문제 행의 필기 메뉴(필기 삭제 ⌫ 한 줄)와 세션 메뉴(이름 바꾸기 · 내보내기… · — · 세션 삭제)는 `m9b-shots`에서 main이 기록한 줄로 그린 대역이다(사진 설명이 말한다 — 그림 안에는 표시가 없다, `next-session.md` "M9b에서 남은 것"). 실제 메뉴는 실기.
- **토스트의 자리**: 세션 내보내기 토스트가 튜터 칸 왼쪽 16에 서고 입력창의 에이전트 단추 · 보내기를 덮지 않는지(Mac 기본 창 1024 · 1440×900 창 모두 — Linux E2E가 1440에서 본다).
- **M9a에서 넘어온 것**: `annotations:1220`(두 쪽 선택의 필기 하나)과 `tutor-frame.spec.ts:268`(영상 15초 'opening')이 다시 나면 진단 줄(`selectionSpans`의 기록 · `videoReady`의 상태 · 범위 요청 · IPC 왕복)을 읽는다.
- **실제 에이전트**: 러너에서는 실제 에이전트를 띄우지 않는다 — M9b의 실제 시험은 개발 서버에서 컨트롤러가 돌린다(ADR-0010 "M9b 결과").

## 알려진 한계

- 러너는 M1 가상 머신(3 vCPU, 가상 GPU, 1024×768 @1x)이다. 콜드 시간은 run마다 2–3배 차이가 나고, Retina(@2x) 렌더링·실제 GPU·트랙패드는 확인할 수 없다.
- 해상도는 러너가 정한다. 비교용 스크린샷은 Playwright page 샷을 쓰고, 창/전체 화면 샷은 OS 크롬 확인용이다.
- `screencapture -v` 녹화 프레임률이 이미지마다 다르다(macOS 15 약 51fps, 26 약 11fps).
- 패키지 앱은 ad-hoc 서명 상태로만 실행했다. 실제 서명·공증·hardened runtime은 P6.
- `pnpm dev`(Vite dev server) 경로는 러너에서 돌리지 않았다.
- 데모용 커서·키 입력 오버레이(`LEARN_DEMO_OVERLAY`)는 M3에서 생겼다(녹화 전용, 비패키지 실행에서만 켜진다).
- `NSFullScreenMenuItemEverywhere = false`는 비패키지 실행에서도 쓴다(최종 리뷰 m11). 증거가 비패키지 앱의 보기 메뉴에서 전체 화면 줄이 하나인지 세기 때문이다. 비패키지 앱의 defaults 도메인은 Electron 자신의 것(`com.github.Electron`)이라, 그 Mac의 모든 비패키지 Electron 앱에 이 키가 남는다. AppKit이 읽는 힌트일 뿐 다른 앱에 해가 없고, `defaults delete com.github.Electron NSFullScreenMenuItemEverywhere`로 지운다. 패키지 앱은 Learn 자신의 도메인(`app.learn.desktop`)에 쓴다.
- **M3 실행에서 받아들인 러너 한계**(Task 14 Mac 비평 1–3차):
  - @1x 렌더링: 1.5pt 획이 반쯤 덮인 두 열에 걸친다(메인이 아닌 토글 획 206 on 236). 다크 툴팁의 3차 글자 ⌃⌘S는 2.94:1로 그려진다(토큰 3.20).
  - 영어 시스템과 비패키지 앱: 메뉴 막대의 "Electron", Dock과 NSAlert의 Electron 아이콘, AppKit이 넣는 영어 항목(편집의 AutoFill 등, 윈도우의 타일 항목, 앱 메뉴의 숨은 "Quit and Keep Windows"), 열기 패널의 영어 문구. 패키지·`ko` 실행(스파이크 5·6)은 Learn과 한국어다.
  - 가상 디스플레이와 마우스: 바탕 화면 그림이 없어 재질이 평평하다(246 / 56), 항상 보이는 옛 스크롤 막대(표에 15pt 여백, PDF와 ⌘/ 시트의 스크롤러), `.screen` 캡처 아래쪽 30–40pt의 Dock 그림자, 화면 녹화 점, Metal 디스플레이 정보 없음.
  - 1600×900 모드에서 가장 높은 부모 창이 802pt라 806pt의 ⌘/ 시트(1440×900 Mac + Dock)는 실기 항목으로 남는다. ⌘/ 시트는 10fa0bb의 전체 화면 줄로 29pt 높아졌다(802 부모에서 743 → 약 772pt).
  - `screencapture -v`의 첫 몇 초는 화면을 늦게 담는다. 시작 직후 수백 프레임이 거의 같은 시각(pts 2.78초 부근)에 몰리고, 3차에서는 3.42초까지 움직이는 것이 없었다. 페이지의 그리기 시점으로는 이것을 알 수 없다. 그래서 Mac 데모는 사전 녹화 4.5초 뒤에 첫 장을 시작하고, `finish-demo.sh`가 멈춘 머리를 0.5초로 자른다(a9766bf).
  - M4: 러너의 1024×768 모드(녹화를 두 번 잃은 뒤의 계획)에서는 1024 − 240 − 320 = 464 < 520이라 항목 패널이 처음부터 접힌다. 데모는 그때 ⌥⌘I로 보이고 좁은 창 장을 뺀다(notes). 이번 최종 데모는 1600×900 모드로 녹화돼 좁은 창 장이 들어 있다.
  - M5: OS의 끌기 미리보기 그림은 Playwright가 가로챈 끌기에 찍히지 않는다. 데모의 끌기는 합성이라 시스템 화살표가 출발 행에 쉬고 그 사실을 자막과 꼬리표가 말한다. 러너의 1024×768 모드에서는 항목 패널이 처음부터 접힌다(run 40656813184의 axe 시험 실패가 이것이었다).
  - M5: System Events가 러너에서 네이티브 팝업 메뉴를 주소로 잡지 못한다. 항목 메뉴 캡처는 메뉴 줄에서 계산한 ↓ 수를 누르고, 그 수가 run 40611580860에서 보인 메뉴와 맞았다.
  - M6: 점검 시트는 macOS에서 열려 있는 동안 커지기만 한다(가운데에 놓인 네이티브 시트가 줄어들면 머리가 포인터 밑으로 움직인다) — 러너의 m6-21 PNG에서 목록 아래에 남는 높이가 보인다. 네이티브 항목 컨텍스트 메뉴("하나만 남기고 휴지통으로")는 Linux 투어에서 글꼴이 깨져 그림을 두지 않았다(순서는 메뉴 템플릿 단위 시험이 지킨다). System Events의 팝업 메뉴 탐침이 읽지 못하는 한계는 M5와 같다.
  - 스파이크 X(HTML `<video>` 전체 화면): `exitFullscreen()`이 끝나지 않는 현상이 M3 실행에서도 같다(run 39892840988: "exitFullscreen did not resolve"). 위 "추가 발견" 참고.

## 남은 실기 확인 항목

- VoiceOver로 라이브러리·뷰어 탐색(AC18).
- 트랙패드 스크롤·핀치 확대, 관성 스크롤.
- Finder에서 드래그 & 드롭 가져오기.
- HEVC 재생 확정(실제 하드웨어 디코더, 캔버스 읽기 포함).
- AC16 기준 장비(Apple Silicon 16 GB)에서 첫 PDF·첫 MP4·냉시작 시간.
- Retina @2x에서 PDF 캔버스 선명도와 글꼴 렌더링.
- 전체 화면 빠른 토글 시 멈춤이 실기에서도 나는지(M8a에서 앱이 HTML 전체 화면 API를 쓰지 않게 해 러너에서는 풀렸다 — 아래 "M8a". 실기에서의 신호등과 ⌃⌘F 섞어 누르기는 `next-session.md` "실기에서만 확인할 것 (M8a)"에 있다).
- 서명·공증된 패키지(P6)에서 PDF·영상(AC20).
- **M4 라이브러리**:
  - VoiceOver: 표(grid — 행, 열 머리, 정렬 상태, 선택 알림), 항목 패널 폼(칸 이름, 오류 문구가 읽히는지), 팔레트 자료 결과;
  - 검색 필드에서 실제 한국어 IME(조합 중 거르기, esc·↩). E2E는 CDP 조합과 keyCode 229만 확인한다;
  - 트랙패드로 1만 행 스크롤(관성), Retina @2x의 표 글자;
  - 실제 저장 패널(사본 내보내기, 덮어쓰기 확인). Mac 증거와 데모는 저장 패널을 건너뛴다;
  - 1440×900 Mac(Dock 포함)에서 항목 패널과 사이드바가 함께 보이는지(1440 − 240 − 320 = 880 ≥ 520). 러너의 1024 모드에서는 항목 패널이 처음부터 접힌다;
  - 드롭 뒤 멈춤과 ⌘/ 시트 열기 지연이 실제 Mac에서도 나는지(러너 값은 위 "성능").
- **M3 셸**(Task 14 체크리스트의 실기 항목):
  - fn-F / Globe-F 전체 화면. 메뉴에는 우리 ⌃⌘F 항목만 보여야 한다(2.5);
  - VoiceOver: 팔레트 콤보박스·리스트박스, 실행기의 `aria-keyshortcuts`(⌘K)(2.6, 6.3);
  - 팔레트에서 실제 한국어 IME(2.7, 4.6);
  - 라이브러리 위치를 고른 뒤의 실제 재시작(5.7);
  - 실제 Finder 드래그: 오버레이, ⌥로 연결 전환, 커서 배지(5.9); 드롭 뒤 중복 시트 전에 창이 앞으로 오는지(macOS 14+ 협력적 활성화, 5.10); `dragenter` 때 `DataTransferItem.type`(5.11); 가만히 들고 있을 때 오버레이가 깜박이지 않는지(5.12);
  - 1440×900 Mac(Dock 포함 작업 영역 약 806pt)에서 ⌘/ 시트가 스크롤 없이 다 보이는지(6.1의 806 경우).
- **M5 정리**:
  - 끌기: 실제 손으로 끄는 중 esc → 표시가 남지 않음, 실제 ⌘ = 이동(커서 배지), 끌기 이미지(Retina 라이트·다크), Finder 파일이 사이드바 행 위에서 오버레이 없이 행 표시, 끄는 동안 키가 앱에 가지 않음, VoiceOver 키보드 끌기, 태그 칩 끌기, 스프링 로딩과 가장자리 자동 스크롤의 느낌, 트랙패드 열 머리 끌기(4px 문턱, 화살표 커서), 빠른 가로 스크롤에서 머리, Finder 끌기를 행 위에서 esc → 창 밖 → ⌘-Tab 뒤 고리 없음(자세히는 [`next-session.md`](next-session.md) "실기에서만 확인할 것 (M5)");
  - IME: 실제 한글 IME로 새 컬렉션 이름·칩 이름 바꾸기·태그 필터 칸·태그 추가 칸·팔레트 컬렉션 행;
  - VoiceOver: 트리(구역·수준·펼침·개수), 태그 칩 묶음, 항목 패널의 칩과 경로 줄, 네이티브 하위 메뉴의 체크, ⇧F10·VO-⇧-M, 트리에 포커스가 있을 때 Finder 파일 드롭의 "선택 안 됨"/"선택됨" 한 번;
  - 키보드·화면: 실제 숫자 1–8(한국어 입력 소스에서도), 컬렉션 범위의 실제 ⌘O 패널, Retina에서 12px 펼침 화살표의 대비;
  - 네이티브 메뉴: 색 점 아이콘, 메뉴 막대 다시 만들기가 열린 메뉴를 닫거나 깜박이게 하지 않는지, 1만 개 선택에서 오른쪽 클릭이 머뭇거리지 않는지; 편집 flush 관문과 로그아웃·재시동, M4 러너 측정 셋(드롭 뒤 멈춤, ⌘/ 시트 열기, 스크롤 p95)을 실제 Mac에서.
- **M6 P1 게이트**:
  - 입력란에 포커스가 있을 때 메뉴로 들어온 ⌘⌫·⇧⌘⌫가 무시되는지, 표에서는 동작하는지(실제 키);
  - "다시 연결…"의 열기 패널이 점검 시트 위에 붙고 취소하면 시트로 돌아오는지;
  - `F_FULLFSYNC` 비용, 백업 사본의 복사 속도와 큰 파일 복사 중 취소 대기(내장·외장 디스크), 외장 디스크를 뺀 채 시작, 실제 전원 차단 뒤 0바이트 없음;
  - 미리보기에서 고친 PDF의 수정본 흐름;
  - VoiceOver: 진행 토스트의 알림, 점검 시트의 줄, 영구 삭제 시트의 단추 읽기;
  - 진행 토스트의 갱신이 깜빡이지 않는지와 토스트 그리기 p95(위 "M6 성능");
  - 가져오는 중·백업 중 실제 ⌘Q의 확인 문구와 기본 단추.
- **M7c**(`next-session.md` "실기에서만 확인할 것 (M7c, M14 전)"):
  - 포장한 앱(asar)에서 본문 색인 일꾼이 `out/renderer/pdfjs`의 cMap·글꼴을 `fs`로 읽는지(러너의 패키지 실행은 기능 E2E만 돌린다);
  - 실제 논문 1,000편의 DB 크기와 백업·복원 시간(합성 시드 221,137,352 B);
  - 트랙패드 핀치로 이미지를 확대하는 실제 손맛(시험은 합성 `ctrl` 휠);
  - 5,000만 화소 근처 사진을 열 때의 디코드 메모리와 반응;
  - VoiceOver로 검색 범위 메뉴(정보 · 정보와 본문, 진행 줄), '본문 일치' 행("12쪽, …"), 이미지 무대("이미지").
- **M9a**(`next-session.md` "실기에서만 확인할 것 (M9a)"):
  - 트랙패드 · 실제 포인터의 펜 반응과 획의 모양(AC17), Retina @2x의 AC03 오차와 고리 · 지우개 커서;
  - 실제 한글 IME로 필기 판 · 메모 칸 · 카드 글(다크), VoiceOver로 저장 칩의 실패 알림 · 무대의 고르기 알림 · 필기 칸(listbox) · 시간 메모 목록;
  - 실제 저장 패널(필기 내보내기 · 임시 내보내기)과 Finder에서 보기, 실제 ⌘Q가 저장하지 못한 필기의 시트에서 멈추는지;
  - 정지 화면으로 메모 → 그리기 모드가 서는 시간(`frameReadyP95`)을 실제 Mac에서 잰다(러너에서 513.9 ms, 2배 선 400 초과);
  - Mac 비평이 못 본 것: 도구 키 H 뒤 하이라이트를 눌러도 쪽에 고리가 서지 않는지(큰 지적 7), ⌘C의 복사하기 · 네이티브 "노트 추가" / "노트 편집" 줄 · 다크 한글 IME 조합(C1 · C5 · C7), 2× 선택 고리의 끝(C3) · 2× 지우개 커서(C12), 다크로 스크롤한 필기 칸(C4), `tutor-narrow-980` 15 pt(C9).
- **M9b**(`next-session.md` "실기에서만 확인할 것 (M9b)"):
  - 실제 한글 IME로 제안 카드의 고치기 칸(다크), VoiceOver로 카드 · 받음 줄(저장 · 버리기 뒤 튜터 칸의 읽기 영역 `tutor-said`가 "노트로 저장했습니다 · 42쪽 ¶3"을 한 번 말하는지 — 최종 리뷰 M1) · 확인 문제 행(시간 메모 칸에서 Space로 여닫을 때 `video-said`가 말하는지 — M2) · 제안에서 온 시간 메모 행의 설명 "튜터 제안에서 저장한 노트"(I1);
  - frame-ready(정지 화면으로 메모 → 그리기 모드)를 실제 Mac에서 캡처 · 그리기로 나눠 잰다(M9a 러너 513.9 ms의 이월);
  - 실제 Claude Code로 노트 · 확인 문제를 부탁하고 묻지 않은 질문에는 제안이 없는지(명세 23절), 실제 저장 패널의 세션 내보내기와 Finder에서 보기, 네이티브 메뉴의 "필기 삭제"(확인 문제 행) · "내보내기…"(세션), 2×의 표지와 자리 칩.
- **T1a**(`next-session.md` "소유자 할 일 (T1a)" — 명세 16.6):
  - 실제 Claude Code로 연결 도구 설치 · Learn 전용 로그인 · 실제 논문의 질문과 인용 칩;
  - 키체인의 로그인 항목이 Learn 전용 폴더와 평소 폴더에 따로 있는지;
  - macOS의 MCP 디버그 기록 자리(`~/Library/Caches/claude-cli-nodejs/<작업 폴더 이름>/` 예상 — 영구 삭제 뒤 남지 않는지);
  - `fs_usage`로 본 이름 붙인 예외(명세 16.3), 강제로 끝낸 CLI의 `sessions/<pid>.*`(P-50);
  - 러너에서는 실제 에이전트를 띄우지 않는다. 포장 앱의 `RunAsNode` 퓨즈는 M14 실기다.
