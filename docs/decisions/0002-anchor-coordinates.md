# ADR-0002: 앵커 좌표계 (schema v1)

- 상태: 채택 (2026-10-20) · 관련: spec 06·08, `packages/domain/src/anchors.ts`
- 이번 세션에는 타입·스키마만 정의했다. 앵커 생성·표시(필기)는 P2에서 구현하며 이 좌표 규칙이 그때의 검증 기준이다.

## 결정
- 모든 앵커는 불변 `revisionId`에 귀속하고 `schema_version`을 함께 저장한다. 원본 revision이 바뀌면 조용히 옮기지 않고 `ok/review/orphan` 상태로 구분한다.
- **PDF**: `pageIndex`(0부터) + 회전 전 PDF user space의 quad 배열(`[x1,y1,…,x4,y4]`, 점 순서는 왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래(ADR-0009 스파이크 결과), 단위 pt, 원점 좌하단) + `coordinateSpace:'pdf-user-space'` + 선택 시 quote(exact/prefix/suffix). 화면 좌표는 viewport 변환의 역변환으로 얻는다. 확대·회전과 무관하게 같은 값이어야 한다(AC03, 허용 오차 2pt).
- **동영상**: `startMs`/`endMs`(정수 ms) + 정지 프레임 `frame{atMs,width,height}`(디코딩 해상도) + `rect[x,y,w,h]`를 letterbox를 제외한 프레임 기준 0–1로 정규화(AC04, 허용 오차 0.5%).
- **오디오**(M8b): `startMs`/`endMs`(정수 ms)만 — 그림이 없으므로 프레임도 영역도 없다. 좌표 규칙이 바뀌지 않으므로 `ANCHOR_SCHEMA_VERSION`은 2 그대로다(`audioAnchor`는 `.strict()`: 새 kind라 모르는 필드를 받지 않는다). 시간 인용이 가리키는 것은 그 시각을 품은 큐의 `[startMs, endMs]`다.
- **동영상의 붙인 화면**(M8b): 사용자가 "지금 화면 붙이기"를 누른 질문의 화면은 `video` 앵커 `{ startMs = endMs = atMs, frame: { atMs, width, height } }`다(`width`·`height`는 디코딩 해상도 — 위 동영상 규칙 그대로, 보낸 JPEG의 크기가 아니다). `rect`는 없다(영역 지정은 M9의 정지 프레임 필기). `frame`이 있는 앵커는 시간 인용의 `frame` 없는 앵커와 섞이지 않는다.
- **PDF의 붙인 영역**(T1b): 사용자가 "영역 붙이기"로 고른 영역은 `pdf` 앵커의 `precision: 'region'` — `{ pageIndex, quads: [사각형의 quad 하나], coordinateSpace: 'pdf-user-space' }`이고 `text`(quote)는 없다(영역 안의 글은 질문 행의 `quote_snapshot`이 가진다). 점 순서 · 단위 · 원점은 위 PDF 규칙 그대로라 확대 · 회전에 상관없이 같은 값이다. 좌표 규칙은 바뀌지 않으므로 `ANCHOR_SCHEMA_VERSION`은 2 그대로다. 쪽의 점선 표시는 이 quad를 viewport로 옮겨 그린다.
- **EPUB**: `spineHref` + `cfi` + quote. **웹**: 스냅샷 revision의 텍스트 위치 + quote. **슬라이드**: 원본 revision + 파생 PDF revision + `slideIndex` + 파생 쪽 quad.
- 화면 픽셀을 그대로 저장하지 않는다.

## 근거
렌더 배율·회전·창 크기·글꼴이 바뀌어도 같은 원문 위치를 가리켜야 하고, 텍스트가 바뀐 revision에서 재앵커를 시도할 근거(quote)가 필요하다.
