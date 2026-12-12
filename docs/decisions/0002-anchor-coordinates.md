# ADR-0002: 앵커 좌표계 (schema v1)

- 상태: 채택 (2026-10-20) · 관련: spec 06·08, `packages/domain/src/anchors.ts`
- 이번 세션에는 타입·스키마만 정의했다. 앵커 생성·표시(필기)는 P2에서 구현하며 이 좌표 규칙이 그때의 검증 기준이다. → **M9a(P2 게이트, 2026-12)가 필기를 지었다** — 아래 "필기 (M9a)".

## 결정
- 모든 앵커는 불변 `revisionId`에 귀속하고 `schema_version`을 함께 저장한다. 원본 revision이 바뀌면 조용히 옮기지 않고 `ok/review/orphan` 상태로 구분한다.
- **PDF**: `pageIndex`(0부터) + 회전 전 PDF user space의 quad 배열(`[x1,y1,…,x4,y4]`, 점 순서는 왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래(ADR-0009 스파이크 결과), 단위 pt, 원점 좌하단) + `coordinateSpace:'pdf-user-space'` + 선택 시 quote(exact/prefix/suffix). 화면 좌표는 viewport 변환의 역변환으로 얻는다. 확대·회전과 무관하게 같은 값이어야 한다(AC03, 허용 오차 2pt).
- **동영상**: `startMs`/`endMs`(정수 ms) + 정지 프레임 `frame{atMs,width,height}`(디코딩 해상도) + `rect[x,y,w,h]`를 letterbox를 제외한 프레임 기준 0–1로 정규화(AC04, 허용 오차 0.5%).
- **오디오**(M8b): `startMs`/`endMs`(정수 ms)만 — 그림이 없으므로 프레임도 영역도 없다. 좌표 규칙이 바뀌지 않으므로 `ANCHOR_SCHEMA_VERSION`은 2 그대로다(`audioAnchor`는 `.strict()`: 새 kind라 모르는 필드를 받지 않는다). 시간 인용이 가리키는 것은 그 시각을 품은 큐의 `[startMs, endMs]`다.
- **동영상의 붙인 화면**(M8b): 사용자가 "지금 화면 붙이기"를 누른 질문의 화면은 `video` 앵커 `{ startMs = endMs = atMs, frame: { atMs, width, height } }`다(`width`·`height`는 디코딩 해상도 — 위 동영상 규칙 그대로, 보낸 JPEG의 크기가 아니다). `rect`는 없다(영역 지정은 M9의 정지 프레임 필기). `frame`이 있는 앵커는 시간 인용의 `frame` 없는 앵커와 섞이지 않는다.
- **PDF의 붙인 영역**(T1b): 사용자가 "영역 붙이기"로 고른 영역은 `pdf` 앵커의 `precision: 'region'` — `{ pageIndex, quads: [사각형의 quad 하나], coordinateSpace: 'pdf-user-space' }`이고 `text`(quote)는 없다(영역 안의 글은 질문 행의 `quote_snapshot`이 가진다). 점 순서 · 단위 · 원점은 위 PDF 규칙 그대로라 확대 · 회전에 상관없이 같은 값이다. 좌표 규칙은 바뀌지 않으므로 `ANCHOR_SCHEMA_VERSION`은 2 그대로다. 쪽의 점선 표시는 이 quad를 viewport로 옮겨 그린다.
- **필기 (M9a — M9 명세 3.4 · 10.2, 스키마 v9)**: 하이라이트 · 밑줄 · 노트 · 펜 획 · 시간 메모 · 정지 화면 카드는 저마다 **그만의 앵커 행**을 만든다(`insertAnchor` — 인용 칩의 찾거나 만들기 `pageAnchorIn` · `timeAnchorIn`은 쓰지 않는다, 명세 N5 · ADR-0009 "M9a 결과"). 좌표 규칙은 위 PDF · 동영상 · 오디오 그대로라 `ANCHOR_SCHEMA_VERSION`은 2 그대로다. 앵커의 판본은 그 자료의 원본 판본(`item_assets.role = 'original'`)이어야 한다(main이 `apply`에서 검사).
  - 하이라이트 · 밑줄: `pdf` `span` — 쪽 부분의 quad + `text.quote`(12,000자까지) + `text.position`. 여러 쪽에 걸친 선택은 쪽마다 필기 하나다(N14a — quad는 한 쪽의 것이다).
  - 점 노트: `pdf` `region`에 quad 하나, **네 꼭짓점이 모두 누른 점 `(x, y)`인 퇴화 quad**(N11). 표지는 확대와 상관없이 화면 20 px이라 쪽 위 상자가 뜻이 없고 점이 표지의 가운데다. `pdfAnchor`에 넓이 검사가 없어 그대로 지난다.
  - 펜: 획 하나가 `ink` 필기 하나다(N9). 그리는 것은 `body.points` — 회전 전 PDF user space의 **pt 점 목록**(납작한 `[x0, y0, x1, y1, …]`, Ramer–Douglas–Peucker 0.2 pt로 줄이고 소수 둘째 자리, 점 2–4,000, 누르기만 한 점은 같은 점 둘)이고 굵기도 pt(1 · 2 · 4 — 종이처럼 확대에 따라 굵어진다)다. 앵커는 `pdf` `region`에 **점들의 상자를 굵기 반만큼 넓힌 quad 하나**(쪽 안으로 자름) — 찾기 · 상자 계산용이다. 500 ms마다 저장하는 긴 획은 고치기가 앵커를 바꿀 수 없어 쪽 전체 상자를 앵커로 두고, 필기 칸 · 내보내기의 읽는 순서는 점들의 상자 왼쪽 위를 읽는다(`readingPlace`, M9a Task 14 리뷰 I2). 화면의 선은 저장한 모든 점을 지나는 구심 Catmull–Rom 곡선이다(그리는 중의 캔버스와 저장한 SVG가 같은 함수 `inkSmooth`이고 같은 단순화한 점으로 그린다, 그리는 중은 한 프레임에 500점까지 — Task 21 부분 A · `feb7d9b`; 앞의 중점 2차 곡선은 성긴 점의 모서리를 깎아 그림과 저장이 달랐다). 회전 · 확대는 층을 변환으로 옮기고 경로를 다시 짓지 않는다(`0ddfe1a`).
  - 시간 메모: `video` · `audio` `{ startMs = endMs = atMs }`(`frame` 없음).
  - 정지 화면 카드: `video` `{ startMs = endMs = atMs, frame: { atMs, width, height } }`(디코딩 해상도 — 위 "동영상의 붙인 화면"과 같은 꼴). 획은 앵커가 아니라 카드 `body.strokes` 안에 있고 **프레임 0–1 정규화 좌표**다(letterbox · pillarbox를 뺀 실제 프레임 상자 = `object-fit: contain`의 내용 사각형, 소수 넷째 자리, 굵기는 프레임 높이의 비율 0.003 · 0.006 · 0.012). **`rect`는 쓰지 않는다** — 카드의 획이 이미 프레임 좌표라 영역 지정(`rect`)을 쓰는 곳은 아직 없다.
  - 회전: 제 `/Rotate`로 돌아간 쪽은 그릴 때 `pdfPage.rotate`로 꼭짓점 차례를 정해 밑줄 · 꼬리표가 글의 진행 방향을 따른다(M9a Task 10 비평 판정). 회전하지 않은 쪽 안에 옆으로 놓인 글의 밑줄 · 꼬리표는 쪽 가장자리를 따른다 — 알려진 한계다(저장 좌표는 맞고 그림의 방향만 다르다).
  - 검증(Linux, M9a Task 20): AC03 `annotations-geometry.spec.ts` — 하이라이트 · 밑줄 · 점 노트 · 펜을 실제 도구로 100% · 0°에서 만들고 확대 50 · 100 · 200 · 400% × 회전 0 · 90 · 180 · 270°에서 그린 상자 · 점 · 표지 가운데를 `toPdf`로 되돌린 오차가 80칸(`korean.pdf` 한 줄 포함) 최대 **0.5 pt**(밑줄이 일부러 아래로 비킨 거리 — 하이라이트 · 노트 ≤ 0.03 pt, 펜 0), 200% · 90°와 50% · 270°에서 그린 획의 저장 점도 2 pt 안. AC04 `frame-cards.spec.ts` — 1440×900 · 1024×768 · 960×800 창과 `wide-21x9`(letterbox) · `portrait-9x16`(pillarbox)에서 정규화 오차 ≤ 0.005. Mac 값(`all` 2/2, run 48798224524): AC03은 1×에서 200% · 90° 획의 오차 0.005 pt(`m9a-retina-ac03.json`)이고 두 시험이 기능 E2E 0 실패 안에서 통과했다. 2×의 오차와 AC04의 하드웨어 디코딩 프레임 값은 재지 않았다(실기).
- **EPUB**: `spineHref` + `cfi` + quote. **웹**: 스냅샷 revision의 텍스트 위치 + quote. **슬라이드**: 원본 revision + 파생 PDF revision + `slideIndex` + 파생 쪽 quad.
- 화면 픽셀을 그대로 저장하지 않는다.

## 근거
렌더 배율·회전·창 크기·글꼴이 바뀌어도 같은 원문 위치를 가리켜야 하고, 텍스트가 바뀐 revision에서 재앵커를 시도할 근거(quote)가 필요하다.
