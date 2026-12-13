# ADR-0009: 앵커 허브와 연결 — 모든 소비자는 `anchor_id`를 가리킨다

- 상태: 채택 (2026-11-04) · 제안 2026-10-22, M7a 스파이크로 검증 · M9a: 6절 M9 줄 채택(스키마 v9), 4절 소비자 둘, 아래 "M9a 결과"(2026-12) · M9b: 아래 "M9b 결과"(2026-12 — 제안의 공유 자리 앵커, 받아들인 것의 제 앵커, 세션과 함께 쓸리는 제안 앵커) · 관련: ADR-0002(앵커 좌표, 그대로 유효), ADR-0010(튜터 백엔드), 명세 05·06·08·10, `docs/design/design-spec.md` 1.1, `docs/spec-amendments.md` 1절, `packages/domain/src/anchors.ts`, `packages/db/src/migrations/001-initial.ts`
- 근거 합의: 2026-10-22 제품 방향 합의 2a·2b·2c, 1c(포맷 계열), 1c 추가(GitHub 저장소)

## 맥락
- 제품 원칙 B(디자인 명세 1.1): 노트·질문·답변·기억은 앵커를 거쳐 원문 위치로 돌아간다. 그러려면 앵커가 필기만의 것이 아니라 모든 연결이 모이는 허브여야 한다.
- 지금 스키마 v2: `anchors`(`revision_id`, `kind`, `locator_json`, `quote`, `status`, `schema_version`)와 `annotations.anchor_id`가 있고, `anchors.ts`의 zod 유니언이 pdf·video·epub·web·slide 다섯 kind를 검증한다. 앵커를 만들거나 읽는 저장소·IPC·화면은 아직 없다. 튜터·기억 테이블은 명세 08절에만 있다.
- 포맷이 늘어난다(`spec-amendments.md` 1절): 이미지·오디오·Markdown·GitHub 저장소, 그리고 커넥터의 영상 링크와 튜터의 웹 인용.
- `items.type` CHECK는 `'slides'`, `anchors.kind` CHECK는 `'slide'`다(`001-initial.ts`). 같은 형식을 두 이름으로 부른다.

## 결정

### 1. 앵커는 하이브리드 허브다
kind별 타입 유니언이 정본이고, 좌표는 ADR-0002 그대로다. 그 위에 공통 필드 둘과 새 kind를 더한다.

```ts
{
  kind,          // 'pdf' | 'video' | 'epub' | 'web' | 'slides'           (ADR-0002)
                 // | 'image' | 'audio' | 'markdown' | 'link' | 'code'    (새로)
  revisionId,    // 불변 revision (ADR-0002)
  precision,     // 'item' | 'span' | 'region'
  text: {        // 재앵커 근거. kind별 필수 여부는 M7 스파이크에서 정한다
    quote:    { exact, prefix, suffix },
    position: { start, end },
  },
  ...좌표        // kind별 좌표: quads·startMs/endMs·cfi·textPosition … (ADR-0002)
}
// 코드: { kind:'code', revisionId, commit, path, lineStart, lineEnd } + text.quote
```

- **`precision`**: `item` = 자료 전체(예: 저장소 하나), `span` = 자료 안의 구간(글·시간·줄 범위, 저장소 안의 파일 하나), `region` = 쪽·프레임 위의 영역. kind마다 어떤 값을 허용하는지는 M7 스파이크와 각 kind의 마이그레이션에서 정한다.
- **`text`**: W3C의 TextQuote·TextPosition과 같은 짝이다. revision이 바뀌면 이것으로 재앵커를 시도하고 결과를 `ok/review/orphan`으로 남긴다(ADR-0002, 명세 06절). 기존 kind의 `quote`(locator 안과 `anchors.quote` 열)와 `text.quote`의 관계는 M7 마이그레이션에서 정한다.
- **새 kind**

  | kind | 계열 | 위치 | 처음 쓰는 곳 |
  |---|---|---|---|
  | `image` | 쪽 | 쪽 계열의 영역 좌표. 필드는 M7에서 정한다 | M7 |
  | `audio` | 시간 | 시간 계열의 구간 `startMs`/`endMs`(그림이 없으므로 `frame`·`rect` 없음 — M8b에서 정했다, 아래 "M8b 결과") | M8b |
  | `markdown` | 재배치 | 재배치 계열의 텍스트 위치 + quote | M11(README), M12 |
  | `link` | 링크 | 링크 항목 안의 위치(영상 링크 + 시간, 합의 4b)와 웹 인용(ADR-0010 3절). 필드는 M13에서 정한다 | M13 |
  | `code` | 코드 | `{commit, path, lineStart, lineEnd}` + quote. `precision`은 `item`(저장소) 또는 `span`(파일·줄 범위) | M11 |

- **코드 앵커**: 저장소 항목은 commit SHA에 고정한 스냅샷이고 revision = commit이다. 새 commit으로 갱신하면 새 revision이 생기고, 앵커는 `ok/review/orphan`으로 재앵커된다.
- **`'slides'`/`'slide'` 불일치**는 M7 마이그레이션에서 한 이름으로 맞춘다. 어느 쪽으로 맞출지는 그때 정한다.

### 2. 포맷 계열
포맷은 계열로 설계한다. 계열마다 viewer 하나와 앵커 형 하나를 공유한다.

| 계열 | 형식 |
|---|---|
| 쪽(paged) | PDF, 슬라이드(PPTX의 파생 PDF), **이미지** |
| 시간(timed) | 동영상, **오디오**(튜터용 전사) |
| 재배치(reflow) | EPUB, 웹 스냅샷, **Markdown**(가져온 `.md`) |
| 링크(link) | URL만 있는 항목(영상 링크 등, 보관하지 않음) |
| 코드(code) | **GitHub 저장소** 스냅샷 |

### 3. W3C Web Annotation은 내보내기·상호운용 변환기다
- `toWebAnnotation(anchor)`가 내부 앵커를 W3C Web Annotation Data Model(https://www.w3.org/TR/annotation-model/, 2017-02-23 Recommendation)의 선택자로 바꾼다. 저장 형식이 아니다.
  - 쪽: FragmentSelector `page=` (`conformsTo` http://tools.ietf.org/rfc/rfc3778)
  - 시간: FragmentSelector `t=` (Media Fragments, `conformsTo` http://www.w3.org/TR/media-frags/)
  - 줄: FragmentSelector `line=` (RFC 5147, `conformsTo` http://tools.ietf.org/rfc/rfc5147). 코드 앵커는 `#line=a,b`
  - 글: TextQuoteSelector `{exact, prefix, suffix}` + TextPositionSelector `{start, end}`
- W3C는 TextPosition을 유니코드 code point로 센다("in terms of unicode code points … not in terms of code units"). 내부 `position`의 단위는 M7 스파이크에서 정하고, W3C와 다르면 변환기가 바꾼다.
- EPUB: W3C "EPUB Annotations 1.0" 편집자 초안(https://w3c.github.io/epub-specs/epub34/annotations/)은 FragmentSelector의 `conformsTo`로 EPUB CFI를 허용하지 않는다("Other URLs MUST NOT be used"). EPUB의 내보내기 표기는 M12에서 정한다.

### 4. 모든 소비자는 `anchor_id`를 가리킨다
- `annotations.anchor_id`(있음 — M9a부터 필기 · 시간 메모 · 정지 화면 카드마다 제 앵커, 아래 "M9a 결과"), `message_sources.anchor_id`(명세 08절), `conversation_context.anchor_id`(새로, 5절), `cards.anchor_id`(확인 문제의 출처 — M9a 스키마 v9가 만들고 M9b가 쓴다), `message_proposals.anchor_id`(튜터 제안의 자리 — 인용 칩과 같은 공유 앵커, `SET NULL`, M9b).
- **클립**은 출처가 커넥터인 annotation이다. 클립 테이블을 따로 두지 않는다. 출처를 어떻게 적는지는 M13에서 정한다.
- **기억**은 `memory_evidence`를 거쳐 앵커에 닿는다. 근거는 message·annotation·study_event 가운데 하나다(명세 08절의 `event_id/message_id`에 annotation이 더해진다).

### 5. 전용 연결 테이블 + 쿼리로 얻는 역링크
- 명세 08절의 테이블에 다음을 더한다.

  | 추가 | 내용 |
  |---|---|
  | `conversation_context` | `(conversation_id, anchor_id, role)`. `role`은 `opened_from`(세션을 연 위치)이다. 붙인 맥락(`attached`)은 이 표에 두지 않는다 — 붙인 것은 질문마다의 것이라 `message_sources(role = 'attached')`가 맡는다(T1a · T1b) |
  | `conversation_materials`(T1b, 스키마 v8) | `(conversation_id, key, item_id, title_snapshot, added_at, removed_at)`. 세션의 자료와 그 자료 키(`A`–`Z`). **자료는 앵커가 아니라 자료 id로 범위에 든다**(앵커는 자료 안의 위치이고, 범위는 자료 전체다). 키는 세션 안에서 영구이고 `A`는 집이며, 빼도 행과 키가 남아(`removed_at`) 옛 답의 `[[B:…]]`가 그 자료를 계속 가리킨다. `title_snapshot`은 자료가 영구 삭제된 뒤에도 칩과 자료 줄이 이름을 말하게 하는 제목 사본이다(`item_id`는 `SET NULL`). 이 표가 ADR이 처음 그린 `conversation_context(role = 'attached')`를 대신한다 |
  | `annotations.origin_message_id` · `cards.origin_message_id` | 튜터 제안(`propose`, "노트로 저장" · "문제로 저장" — M9b)으로 만든 노트 · 시간 메모 · 확인 문제의 출처 메시지(`SET NULL` — 답이 지워지면 출처만 잃는다, 아래 "M9b 결과") |
  | `conversations.parent_id` | 부모 세션 |

- **이름**: 튜터 세션은 `conversations`다(화면 이름 "세션"). 명세 08절의 원시 관측(`sessions / events`, "append-only 원시 관측")은 `study_events`라는 이름이 된다. 명세의 `sessions`(관측 묶음) 테이블을 따로 둘지는 M10에서 정한다.
- **역링크**: 자료 하나의 세션·노트·그 자료를 인용한 답변과 그 답변에서 나온 기억은 앵커 허브를 거치는 쿼리로 얻는다(자료 → revision → `anchors` → `annotations` / `message_sources` → `messages` → `conversations` / `conversation_context` / `memory_evidence`). 역링크를 따로 저장하지 않는다.
- 범용 `links` 테이블은 사용자가 쓰는 위키 링크(`[[…]]`)가 생길 때까지 미룬다.

### 6. 마이그레이션은 쓰는 마일스톤에서
| 마일스톤 | 마이그레이션 |
|---|---|
| M7 | 앵커 확장: `precision`, `text`, 새 kind, `'slides'`/`'slide'` 정리 |
| T1a | 튜터 테이블: `conversations`(`parent_id` 포함)·`messages`·`message_sources`·`conversation_context`·`tool_reads`(스키마 v5) |
| T1b | 스키마 v8(008 `tutor-materials`): `conversation_materials`(세션의 자료, 5절) · `extracted_chunks`(문단) · `extracted_docs`(쪽 수 · 목차), `message_sources`에 `material_key` · `para_index` · `chunk_id` · `passage` · `question`, `tool_reads`에 `material_key` · `chunker` · `query` · `places` — 열 더하기 · 새 표 · 색인 바꾸기뿐이라 외래 키를 켠 채 돈다(ADR-0003 "스키마 v8") |
| M9 | **채택(M9a, 스키마 v9 — 009 `annotations`)**: `annotations`를 다시 만들어 `item_id`(자료별, `CASCADE`) · `origin_message_id`(노트 제안의 출처, `SET NULL`) · 색 칸 · 종류 여섯, 새 표 `annotation_texts`(+ FTS) · `annotation_images` · `cards` · `message_proposals`(M9b의 두 표도 009에 — M9 명세 N2). [ADR-0003](0003-storage-layout.md) "스키마 v9" |
| M10 | 기억·복습: `study_events`·`concepts`·`memory_claims`·`memory_evidence`·`reviews`·`review_attempts` |

- 새 kind 값을 `anchors.kind` CHECK에 M7에서 한 번에 넣을지, kind를 처음 쓰는 마일스톤마다 넣을지는 M7 스파이크에서 정한다.
- `extracted_chunks`(인용 가능한 최소 단위, FTS 연동)의 시점은 검색 ADR(ADR-0008, 예약)과 함께 정한다. → M7c의 [ADR-0008](0008-body-search.md)(본문 검색, 2026-11-10)이 쪽 글 표와 FTS를 정하고 `extracted_chunks`는 T1로 미뤘다(그 ADR 8절). → **T1b에서 정함 — 쪽 앵커 + 문단 행**: 문단 인용은 새 앵커 종류가 아니라 쪽 앵커와 `extracted_chunks`의 행(sha + 쪽 + 번호, 글자 범위)이다(아래 "T1b 결과", ADR-0008 8절). FTS는 문단에 걸지 않는다(찾기는 쪽 · 큐 단위의 기존 FTS를 쓴다).

### 7. 채택 조건 — M7 첫 작업의 스파이크
- (1) PDF 선택 → 앵커 → 확대·회전 뒤 다시 표시(AC03, 허용 오차 2pt). (2) Claude의 쪽 단위 인용 → 앵커. T1의 인용은 Citations API가 아니라, 프롬프트로 받은 인용을 그 턴의 도구 기록으로 검증한 것이다(ADR-0010 3절).
- 통과하면 상태를 "채택"으로 바꾼다. 결과가 이 결정과 맞지 않으면 명세 13절의 규칙("P0 결과가 요구와 충돌하면 ADR과 범위표를 먼저 수정한다")처럼 이 ADR을 먼저 고친다.
- 채택 뒤의 추적: `docs/acceptance.md` AC03(필기 위치), AC10(인용 → 같은 revision 위치), AC22(코드 앵커 재앵커).

### ADR-0002와의 관계
ADR-0002는 그대로 유효하다: 불변 revision 귀속, `schema_version`, `ok/review/orphan`, kind별 좌표(PDF user space quad, letterbox를 뺀 0–1 영상 좌표), 화면 픽셀 저장 금지. 이 ADR은 그 좌표를 감싸는 공통 필드, 새 kind, 소비자 연결을 더한다. ADR-0002의 "P2에서 구현"은 새 로드맵의 M7(앵커)과 M9(필기)다.

## 근거
- **정본은 타입 유니언**: kind마다 zod로 검증되는 정확한 좌표가 AC03·AC04의 기준이다(ADR-0002). 실제 구현도 저장 형식은 자체 형식이고 W3C 선택자는 일부에만 쓴다.
  - Zotero는 PDF 위치를 자체 JSON `PDFPosition { pageIndex, rects?, paths?, nextPageRects? }`로 저장하고(https://github.com/zotero/reader/blob/master/src/common/types.ts), W3C 선택자는 EPUB(CFI FragmentSelector)과 스냅샷(CssSelector + `refinedBy` TextPositionSelector)에만 쓴다(같은 저장소 `src/dom/epub/epub-view.ts`, `src/dom/snapshot/snapshot-view.ts`). 위치는 JSON 문자열로 저장하고 크기 상한 65000을 넘으면 나눈다(https://github.com/zotero/zotero/blob/main/chrome/content/zotero/xpcom/annotations.js).
  - Hypothesis는 W3C 선택자에 자체 `PageSelector`·`EPUBContentSelector`·`ShapeSelector`("PDF user space coordinates (points), with the origin at the bottom-left corner of the page")를 더하고, TextPosition을 W3C의 code point가 아니라 UTF-16 오프셋으로 센다(https://github.com/hypothesis/client/blob/main/src/types/api.ts).
- **재앵커에 quote와 position을 함께 둔다**: Hypothesis는 PDF에서 position을 먼저 시도하고("the fastest anchoring method") quote로 확인하며, 실패하면 예상 쪽에서 가까운 쪽부터 quote를 찾는다(https://github.com/hypothesis/client/blob/main/src/annotator/anchoring/pdf.ts). 퍼지 일치의 가중치는 quote 50, prefix 20, suffix 20, position 2다(`match-quote.ts`). HTML은 Range → TextPosition → TextQuote 순으로 시도하고 매번 quote로 확인한다(`html.ts`).
- **소비자가 `anchor_id`를 가리킨다**: revision이 바뀌어 앵커가 재앵커되면 노트·인용·세션 맥락이 한 곳의 상태(`ok/review/orphan`)를 함께 따른다.
- **전용 테이블**: 연결마다 FK와 삭제 규칙을 따로 건다(예: 명세 08절 `memory_evidence` "최소 한 근거; 근거 삭제 시 재검토", AC13). 범용 `links`는 사용자가 직접 쓰는 연결이 생길 때 필요해진다.

## 결과와 위험
- SQLite는 CHECK 제약을 바꾸려면 테이블을 다시 만들어야 한다. `anchors.kind`·`items.type`의 CHECK 변경은 테이블 재작성 마이그레이션이다(마이그레이션 전 백업 `.pre-vN.bak`, ADR-0003).
- 내부 `position` 단위, `precision` 허용 값, `text` 필수 여부, 기존 `quote`와 `text.quote`의 관계는 M7a 스파이크(아래 "M7a 스파이크 결과")로 정했다.
- 재검토 조건: M7 스파이크 결과가 1–6절과 맞지 않을 때, 또는 위키 링크처럼 앵커를 거치지 않는 연결이 필요해질 때.

## M7a 스파이크 결과 (2026-11-04)
7절의 두 조건을 실제 pdf.js 뷰어에서 시험했다(`tests/e2e/anchors-spike.spec.ts`, 첨부 `anchor-spike.json`). 도메인 함수(`D/anchors.ts`, `anchor-text.ts`, `anchor-geometry.ts`)는 Task 2가, 시험용 선택 훅(`window.__learnPdf`, 창 매개변수 `e2e=1`일 때만)은 `R/viewers/pdf/anchorProbe.ts`가 만든다. 훅은 글 레이어 `span`을 `getTextContent().items`에 맞춘다: 뷰어와 같은 요청(`includeMarkedContent`, `disableNormalization`)의 항목 가운데 `str`이 빈 문자열이 아닌 것이 `span:not(.markedContent)`와 순서대로 일대일이다(빈 `str`는 `span`을 만들지 않는다). 개수가 다르면 훅이 오류를 낸다.

### 판정
| 열린 질문 | 판정 | 근거 |
|---|---|---|
| `text.position` 단위 | **UTF-16 코드 단위, 쪽 글 안 오프셋**(항목을 이은 문자열 기준, 줄 끝은 `\n`). W3C 변환기가 code point로 바꾼다 | 두 시험 모두 이 단위로 통과: 선택의 오프셋이 DOM Range의 `(span, offset)`와 그대로 오가고, 인용 → 앵커의 `position`이 기대 오프셋과 같다 |
| `pdf`의 `precision` | `span`(글 선택), `region`(영역; M9 펜, M7c 이미지 영역). `item`은 쓰지 않는다 | 예상대로 |
| `text` 필수 여부 | `span`은 `text.quote` 필수, `region`은 없음. `text.position`은 선택 | 예상대로(`pdfAnchor`가 검증) |
| locator의 `quote` 와 `anchors.quote` 열 | locator의 `quote`는 `text.quote`로 옮긴다. `anchors.quote` 열은 표시·검색용 `exact`의 사본이다 | 예상대로 |
| `'slides'`/`'slide'` | 한 이름 `'slides'`로 맞추되 **M7c가 첫 새 kind(`image`)와 함께 `kind` CHECK를 한 번에 바꿨다**(마이그레이션 004). 도메인의 `slideAnchor`도 그때 `'slides'`가 됐다 | 예상과 다름(P-11): 마이그레이션 안의 `anchors` 재작성은 `annotations.anchor_id … ON DELETE RESTRICT`가 행이 있는 서재에서 막는다(앱의 마이그레이션은 외래 키를 켠 트랜잭션 안에서 돈다). M7c 때도 `annotations`는 비어 있다(필기는 M9) |
| 새 kind의 CHECK 시점 | kind를 처음 쓰는 마일스톤이 좌표 zod와 함께 더한다(M7c `image`). M7a는 kind 목록을 바꾸지 않는다 | 예상대로. 그래서 **마이그레이션 003은 열만 더한다**: `ALTER TABLE anchors ADD COLUMN precision TEXT NOT NULL DEFAULT 'span' CHECK (precision IN ('item','span','region'))`와 `ADD COLUMN text_json TEXT` |

**quad 점 순서(P-2)**: `[x1,y1,…,x4,y4]`는 **왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래**, 회전 전 쪽 공간(PDF 주석 QuadPoints의 실무 순서). 선택 사각형은 쪽 뷰포트의 `convertToPdfPoint`로 바꿔 축에 맞춘 상자로 만들고, 한 줄의 조각은 한 quad로 잇는다. 회전된 뷰어에서도 이 순서가 그대로여서 회전은 거리에 영향을 주지 않았다.

### 시험 행렬과 최대 거리
확대 50·100·200·400% × 회전 0·90·180·270 × 선택 넷(`paper-100.pdf` 1쪽 한 줄, 1쪽 두 줄에 걸친 선택, 3쪽 오른쪽 단의 한 줄, `korean.pdf` 1쪽 한국어 한 줄). 기준은 (100%, 0°)에서 만든 앵커이고, 조합마다 같은 글을 새로 골라 얻은 quad와의 최대 좌표 차(pt)를 쟀다. 앵커를 `quadToRect`로 화면에 되돌린 상자도 새 선택의 사각형 경계와 2pt(× 뷰포트 배율 px) 안이다.

| 확대 | 0° | 90° | 180° | 270° | 최대 |
|---|---|---|---|---|---|
| 50% | 1.51 | 1.51 | 1.51 | 1.51 | 1.51 |
| 100% | 0 | 0 | 0 | 0 | 0 |
| 200% | 0.49 | 0.49 | 0.49 | 0.49 | 0.49 |
| 400% | 0.36 | 0.36 | 0.36 | 0.36 | 0.36 |

- 전체 최대 **1.51 pt**(허용 2 pt). 같은 확대에서는 네 회전의 값이 같다.
- 50%의 1.5 pt는 글 레이어 `span`의 상자 높이(글자 크기를 양자화한 줄 높이)가 확대마다 조금 달라서 생긴다. 50%·DPR 1에서 CSS 픽셀 하나가 1.5 pt이므로 2 pt 허용 오차에는 0.49 pt의 여유뿐이다(Mac 러너 값은 아래 "Mac 러너 값"에 있다. 허용 오차는 그대로 둔다). 한계에 가까우므로 글 조각 기하를 쓰는 쪽(M9 필기 그리기)이 쪽을 낮은 배율로 그릴 때는 이 오차를 염두에 둔다.
- 쪽 인용 시험: 두 줄에 걸친 인용(줄바꿈 대신 공백), 하이픈 줄넘김(`transduc-` + 줄바꿈 + `tion`), NFD 쪽 글(`korean.pdf` 2쪽)을 NFC 인용으로 찾기 — 모두 앵커의 `position`이 기대 오프셋과 같고 quad가 같은 글을 새로 고른 것과 같다(0 pt). 없는 인용은 `NOT_FOUND`다.

### 스파이크가 찾아 고친 것
- **회전된 쪽의 글 레이어**(Task 6): pdf.js는 글·링크 레이어를 쪽 크기로 놓고 `data-main-rotation`만 붙이며 돌리는 일은 쪽의 CSS에 맡기는데, 앱의 `pdf-viewer.css`에 그 규칙이 없어서 회전하면 글 레이어가 캔버스와 어긋나 있었다(선택·링크 위치 오류). 규칙을 더했다.
- **글 레이어 크기**: 쪽과 레이어는 `round(down, …)`로 크기가 정해져 큰 쪽에서는 뷰포트보다 몇 px 작다. 글 위치는 레이어의 백분율이므로 quad는 레이어 크기로 잰다.
- **Task 2 함수**: `rectsToQuads`는 줄을 묶는 허용 오차가 비교 함수 안에 있어 이행적이지 않았다 — 줄을 먼저 위 가장자리 순서로 나누고 줄 안에서 정렬하도록 고쳤다(회전된 쪽의 병합은 PDF 공간에서 하므로 문제가 없음을 행렬로 확인). `findQuote`는 일치가 지워진 줄 끝 하이픈·soft hyphen 바로 앞에서 끝나면 그것을 범위에 넣었다 — 넣지 않도록 고쳤다. `1990-\n2000`의 하이픈이 남는다는 시험도 더했다.

### Mac 러너 값 (중간 `e2e`, run 41740397794, a2e2969)
- 같은 스파이크(64칸)를 macOS 러너에서 돌렸다. 최대 **0.78 pt**(50% 확대, `korean.pdf` 1쪽), 100%에서는 0이다. 허용 2 pt 안이다.
- **러너 화면은 1024×768 @1x(DPR 1)다**(`docs/mac-verification.md` 러너 사양). 그래서 Retina(DPR 2)의 여유는 이 러너에서 잴 수 없다. 스파이크의 오차는 CSS 픽셀 하나가 몇 pt인지에 비례한다 — 1/DPR로 줄어든다. 따라서 DPR 2는 오차를 줄이기만 할 수 있다(Linux @1x 최대 1.51 pt가 위쪽 경계다). 실제 Retina 값은 실기에서 확인한다(`docs/next-session.md` "M7a 리더 결과"의 실기 목록).

## M7c 결과 (2026-11)

| 항목 | 결정 | 예상과 비교 |
|---|---|---|
| 새 kind | `image` 하나만 더했다. `slides`는 004가 `'slide'`를 바꾼 이름이다 | 예상대로(위 판정 표의 "M7b가 …"는 M7c로 정정) |
| `image` 좌표 | `rect` = `[x, y, w, h]`, 회전 전 이미지(EXIF 방향을 적용해 그린 0° 그림)의 0–1 좌표, 왼쪽 위 원점. 보기 회전은 좌표에 영향이 없다 | 새로 정함 |
| `precision` | `region`만(이미지 전체는 `[0,0,1,1]`). `text`는 없고 `anchors.quote` 열은 `NULL` | 판정 표의 region 규칙 그대로 |

## T1a 결과 (2026-11)

| 항목 | 결정 |
|---|---|
| 쪽 앵커 | `pdf`의 `precision: 'page'`: `{ kind, revisionId, precision, pageIndex }`, 좌표·글 없음. main은 PDF를 열지 않아 쪽 상자 좌표를 모르기 때문이다. `anchors.quote`는 `NULL`, `ANCHOR_SCHEMA_VERSION`은 2 그대로(좌표 규칙이 바뀌지 않는다). 판본·쪽마다 하나이며 처음 물을 때 만든다(`pageAnchor`). W3C 대상은 `page=N` 조각 하나 |
| 대화와 자료 | `conversations.item_id`(CASCADE). 사본·중복 자료가 판본을 나눠 가져 판본으로는 자료가 정해지지 않고, 영구 삭제가 필기처럼 세션도 지운다 |
| 인용 이력 | `message_sources.anchor_id`는 `SET NULL`이고 `label`·`quote_snapshot`이 남는다. 앵커 삭제를 막지 않는다 |
| 재앵커(M9 이후) | `page` 앵커는 쪽 번호로만 옮긴다. 글 증거가 없으므로 인용문 일치는 쓰지 않는다 |


## M8a 결과 (2026-11)

M8a는 앵커를 만들지 않았다. 영상 자막은 새 데이터 객체이므로 이 ADR의 규칙(새 데이터 객체는 모두 앵커로 주소를 가질 수 있다)을 어떻게 지키는지만 적는다.

| 항목 | 결정 |
|---|---|
| 큐의 주소 | 큐는 그 영상 **판본**의 `video` 앵커 `{ kind: 'video', revisionId, startMs, endMs }`로 가리킬 수 있다(ADR-0002 좌표 그대로). 큐 글의 근거(quote의 출처)는 **자막 자산의 판본**이다 — 영상 판본이 바뀌어도 자막 파일은 그대로이고, 자막이 바뀌면 새 sha이므로 새 큐 표다(`cue_texts`의 열쇠는 파일 내용, ADR-0003 "스키마 v6") |
| 만드는 곳 | 없다. `anchors` 행도 `anchor_id`를 가리키는 표도 M8a가 더하지 않았다. 대본 칸·시간 행은 `startMs`를 직접 쓰는 화면 동작(`PendingJump`)이고 앵커가 아니다 |
| M8b | 시간 인용 칩과 `read_transcript`가 이 길을 쓴다: 튜터가 읽은 큐 범위(`cue_texts_time`)를 `video` 앵커로 만들어 `message_sources`가 가리키게 한다. `audio` 앵커 필드(`startMs`/`endMs`)는 오디오 자료(`items.type` CHECK를 다시 만드는 마이그레이션)와 함께 M8b에서 더한다 |
| M9 | 시간 메모와 정지 프레임 필기가 같은 `video` 앵커(`frame`·`rect` 선택 필드)를 쓴다. M8a의 대본 칸은 M9의 "시간 메모" 칸 자리를 세그먼트로 남겨 두지 않았다 — 칸 머리는 "대본" 한 줄이다 |

## M8b 결과 (2026-11)

M8b는 앵커를 처음으로 시간 계열에서 만든다 — 튜터의 시간 인용 칩과 붙인 화면이다. 이 ADR의 규칙(새 데이터 객체는 모두 앵커로 주소를 가질 수 있다)을 이렇게 지킨다.

| 항목 | 결정 |
|---|---|
| `audio` 앵커 | `{ kind: 'audio', revisionId, startMs, endMs }`(`.strict()`, `precision: 'span'`). `anchors.kind`의 CHECK에 `'audio'`를 더했다(ADR-0003 "스키마 v7"). `ANCHOR_SCHEMA_VERSION`은 2 그대로 |
| 시간 앵커 찾기-또는-만들기 | `timeAnchorIn(db, kind: 'video' \| 'audio', revisionId, startMs, endMs)` — 같은 판본 · 종류 · 구간이고 `frame`이 없는 행을 찾고 없으면 만든다(main이 유일한 쓰기, `pageAnchorIn`과 같은 규칙). 종류는 렌더러가 보내지 않고 저장소가 같은 트랜잭션에서 `items.type`으로 읽는다 |
| 시간 인용이 가리키는 것 | 확인된 시간 인용은 그 시각을 품은 큐의 시간 앵커다(`message_sources(cited, at_ms = 인용한 초 × 1000, anchor_id, label = formatClock(…))`). 큐 글의 근거는 **자막 자산의 판본**이고 앵커의 판본은 자료의 것이다. 세션을 연 위치(`conversation_context.opened_from`)는 재생 위치의 시간 앵커 `startMs = endMs = timeMs`다 — 답 전 실패로 세션까지 지울 때 다른 데서 쓰지 않는 `span` 앵커는 `sweepAnchors`가 함께 치운다 |
| 붙인 화면이 가리키는 것 | `video` 앵커 `{ startMs = endMs = atMs, frame: { atMs, width, height } }`(ADR-0002). `message_sources(attached, at_ms = atMs)`가 이 앵커를 가리키고 `frame`이 없는 시간 앵커와 섞이지 않는다 |
| 그림은 앵커가 아니라 메시지의 것 | 그림 바이트는 앵커에 두지 않고 `message_images(message_id, ordinal, …)`에 둔다(ADR-0003). 앵커는 "어디의 화면인가"를, 그림은 "그 질문에 실제로 간 것"을 말한다 — 같은 시각의 화면을 다시 붙여도 그림은 질문마다 따로이고, 세션을 지우면 그림이 함께 지워지며 앵커는 다른 데서 쓰이지 않을 때만 지워진다 |
| 대본 읽기 | 판본 + 큐 번호 범위 + 자막 sha(`tool_reads`). 필요할 때 시간 앵커로 가리킬 수 있다 — 지금은 화면에 앵커로 보이지 않는다 |
| T1b | `[[<자료 키>:p42]]`의 키 문법이 `t숫자`를 받으면 시간 표기 `[[t18:20]]`과 섞인다 — T1b가 키 문법을 정할 때 M8b 명세 8.1을 본다([`next-session.md`](../next-session.md) "M8b에서 나온 입력") |

## T1b 결과 (2026-12)

T1b는 앵커 종류를 새로 만들지 않았다 — 영역은 ADR-0002의 `region`을 처음 쓰고, 문단은 쪽 앵커 위의 행이다. 이 ADR의 규칙(새 데이터 객체는 모두 앵커로 주소를 가질 수 있다)을 이렇게 지킨다.

| 항목 | 결정 |
|---|---|
| 붙인 구간 · 영역 | 구간은 `pdf` `span`(T1a 그대로), 영역은 `pdf` `region`(quad 하나, `coordinateSpace: 'pdf-user-space'`, 글 없음 — ADR-0002). 붙인 문장은 M8b의 시간 앵커(`timeAnchorIn`, 첫 큐 시작 – 끝 큐 끝)이고 붙인 화면은 M8b의 `frame` 앵커다. 붙인 것마다 `message_sources(role = 'attached', ordinal, material_key, passage, anchor_id, question)` 행이 하나다 |
| 문단 인용 | 쪽 앵커(`pageAnchor`) + 문단 행: `message_sources(cited, material_key, page_index, para_index, chunk_id)`. 라벨은 "42쪽 ¶3". `chunk_id`는 `extracted_chunks(id)`에 `SET NULL`이라 문단 행이 사라져도(자료의 영구 삭제, v2 다시 뽑기의 뒤 쪽 지우기) 칩은 쪽으로만 간다. `ANCHOR_SCHEMA_VERSION`은 2 그대로 |
| 세션의 자료 | 앵커가 아니라 자료 id(`conversation_materials.item_id`). 집(`A`)은 `conversations.item_id`와 같고 영구 삭제하면 세션이 함께 간다(T1a J34) |
| 찾은 곳 | 앵커가 아니다. `search_materials`의 결과는 단서라 `tool_reads`에 질의와 찾은 곳 수만 남고 위치는 남기지 않으며, 인용 검증에 쓰이지 않는다(ADR-0013 3절, ADR-0010) |
| P-9 앵커 쓸기 | 답 전 실패와 세션의 영구 삭제가 지우는 붙인 것의 앵커는 `precision IN ('span','region')`이다(T1a는 `span`만). 다른 데서 쓰는 앵커(시간 앵커는 인용과 나눌 수 있다)는 지금처럼 `ANCHOR_IN_USE`가 남긴다(`DB/anchor-sweep.ts`) |
| 그림 | 영역 그림도 앵커가 아니라 메시지의 것이다: `message_images(message_id, ordinal)`(M8b 표 그대로, `ordinal` 0–7이 붙인 것의 번호) |

## M9a 결과 (2026-12)

M9a는 필기 · 시간 메모 · 정지 화면 카드를 만든다 — 사용자가 만드는 첫 앵커다. 이 ADR의 규칙(새 데이터 객체는 모두 앵커로 주소를 가질 수 있다)을 이렇게 지킨다.

| 항목 | 결정 |
|---|---|
| 필기마다 제 앵커 | 하이라이트 · 밑줄 · 노트 · 펜 획 · 시간 메모 · 정지 화면 카드는 만들 때 **새 앵커 행**을 만들고(`insertAnchor`) 다른 필기 · 인용과 나누지 않는다(M9 명세 N5). 쪽 · 시간 앵커의 찾거나 만들기(`pageAnchorIn` · `timeAnchorIn`)는 인용 칩과 M9b 제안의 자리 몫이다. 그래서 필기를 지울 때 앵커도 함께 지울 수 있고 다른 세션의 인용 칩이 앵커를 잃지 않는다 |
| 앵커 종류는 새로 없다 | PDF `span`(하이라이트 · 밑줄), `region`(점 노트의 퇴화 quad, 펜 획의 상자 quad), `video` · `audio`의 한 시각(메모), `video`의 `frame`(카드). `ANCHOR_SCHEMA_VERSION`은 2 그대로 — 좌표는 [ADR-0002](0002-anchor-coordinates.md) "필기 (M9a)" |
| 시간 메모 · 카드는 `annotations`의 종류 | 따로 표를 두지 않는다(N3): 저장 · 되돌리기 · 판 · 검색 색인 · 영구 삭제 · 백업 수가 한 길이고 4절 "모든 소비자는 `anchor_id`"를 그대로 따른다. 위 "M8a 결과"의 "`frame` · `rect` 선택 필드"는 `frame`만 쓴다 — 카드의 획이 카드 안의 프레임 좌표라 `rect`를 쓰는 곳이 없다 |
| 자료별 | `annotations.item_id`(`CASCADE`)로 자료의 필기를 바로 읽는다 — 앵커 → 판본 → 자산을 거치면 같은 파일의 두 자료가 필기를 나누게 된다. 영구 삭제의 순서와 앵커 쓸기는 [ADR-0006](0006-trash.md) 9절. `ANCHOR_IN_USE`는 `cards` · `message_proposals`도 본다(M9a 계획 P-9) |
| 필기 글 · 그림 | 글은 `annotation_texts`(+ FTS — ADR-0008 11절), 카드의 그림은 `annotation_images`(앵커가 아니라 필기의 것 — M8b의 "그림은 메시지의 것"과 같은 까닭) |
| M9b | `annotations.origin_message_id` · `cards` · `message_proposals`는 M9a의 009가 만들었고 M9b가 쓴다. 제안의 자리 앵커는 인용 칩과 같은 찾거나 만들기(공유)이고, 받아들이면 그 자리에 새 필기 앵커를 만든다(명세 13.4 · 13.6 — 아래 "M9b 결과") |

## M9b 결과 (2026-12)

M9b는 튜터 제안 카드를 짓는다 — 에이전트가 앵커를 가진 무언가를 내미는 첫 길이다(받아들이기 전에는 대화 기록일 뿐이다). 표는 M9a의 009가 이미 만들었고(M9 명세 N2 — 마이그레이션 없음) 앵커 종류도 새로 없다(`ANCHOR_SCHEMA_VERSION` 2). 이 ADR의 규칙(새 데이터 객체는 모두 앵커로 주소를 가질 수 있다)을 이렇게 지킨다.

| 항목 | 결정 |
|---|---|
| 제안의 자리 = 공유 앵커 | `message_proposals.anchor_id`는 인용 칩과 같은 찾거나 만들기다 — 쪽 `pageAnchorIn`, 시간 `timeAnchorIn`(그 큐의 시작–끝, M8b). 자리는 그 턴에 Learn이 확인한 곳뿐이고(M9 명세 N32 — ADR-0010 "M9b 결과"), 확인된 인용 → 자리 · 라벨의 사상은 `placeOfVerified` 하나(`MT/places.ts`), 문단의 범위 · 머리는 `paragraphOfChunk` 하나(`DB/chunk-paragraph.ts`)를 인용 칩과 카드가 함께 쓴다 — 같은 문단을 가리킨다(M9b 사전 점검 D-6). 행에는 `place_json`(쪽 · 문단 · `chunkId`, 또는 시각 · 큐의 시작 · 끝 — 저장 검사 `startMs < atMs + 1000 && atMs < endMs`, M9b P-22)과 `label`("42쪽 ¶3" · "42쪽" · "18:20")이 남는다. 저장은 자리와 앵커가 같은 쪽 · 같은 큐인지, 키가 세션의 것인지, 판본이 그 자료의 원본인지를 다시 본다(`addProposal` — 맞지 않으면 "이 자료에 맞지 않는 자리입니다.") |
| 받아들인 것은 제 앵커 | 받아들이기는 트랜잭션 하나에서 그 자리에 **필기만의 새 앵커**를 만든다(N5 — `insertAnchor`): PDF 노트는 쪽 앵커 + 본문 `para`(N33 — [ADR-0002](0002-anchor-coordinates.md) "튜터 제안 노트 (M9b)"), 시간 자료의 노트는 큐 시작의 시간 메모, 확인 문제는 같은 꼴의 앵커와 `cards` 행. 제안 행은 `state 'accepted'`와 `annotation_id` 또는 `card_id`를 갖고, 노트 · 카드의 `origin_message_id`가 그 답이다. 그래서 노트를 지우면 그 앵커가 함께 가고 다른 세션의 인용 칩과 제안의 자리 앵커는 남는다. 필기 행 쓰기는 렌더러 길과 받아들이기가 `writeAnnotationRow` 하나를 함께 쓰고(쪽 앵커의 노트는 받아들이기 길에서만 생긴다), `writeCardRow`는 받아들이기만 쓴다(렌더러에는 카드를 만드는 연산이 없다 — N40) |
| 세션과 함께 쓸리는 제안 앵커 | (M9b 계획 P-8, M9a Task 5 리뷰의 이월) `attachedAnchorsOf`가 세션의 제안 앵커 가운데 `span` · `region`(시간 앵커는 `span`)을 모으고, `dropBeforeAnswer` · `retryTurn`이 지우는 답의 제안 앵커도 쓴다(`proposalSpanAnchorsOf`). 쪽 앵커는 모든 세션이 함께 쓰므로 세션과 함께 쓸지 않는다 — `message_sources`와 같은 규칙(위 "T1b 결과"의 P-9). 다른 데서 쓰는 앵커는 지금처럼 `ANCHOR_IN_USE`(M9a P-9가 이미 `cards` · `message_proposals`를 본다)가 남긴다. 자료의 영구 삭제도 `removeItems` → `attachedAnchorsOf`로 같은 쓸기를 지난다. 시험: 단위 `anchor-sweep.test.ts`(시간 제안의 앵커를 둘 다 이름 대고, "(m9b carry)" — 쓸려 간 필기의 앵커를 가리키는 제안), E2E `trash-data.spec.ts` "M9b purge: a recording's pending time proposal …"(그 앵커가 영구 삭제와 함께 가고, 같은 파일의 다른 자료는 제 메모를 지킨다 — 같은 파일을 둘 들여 `removeUnusedAssets`가 앵커를 대신 가져가지 못하게) |
| 다시 보낸 답 | (M9b P-25) 실패한 답을 다시 보내면 그 답의 제안 행은 받아들인 것까지 `CASCADE`로 가고, 받아들인 제안이 만든 노트 · 시간 메모 · 확인 문제는 사용자의 것이라 남되 `origin_message_id`가 `NULL`이 된다(009의 두 외래 키가 이미 `ON DELETE SET NULL`). 새 답은 제안 0개로 시작한다 — 출처를 잘못 붙이지 않는다 |
| 영구 삭제 · 백업 | 자료의 영구 삭제는 그 자료의 노트 · 카드 · 제안을 남기지 않는다(`trash-data.spec.ts` "M9b purge: the sheet counts …" — 시트의 "필기 1개, 확인 문제 1개와 세션 1개": 확인 문제는 필기로 세지 않는다, spec-amendments §19 B4). 백업 수 `annotations` · `cards` · `messageProposals`가 진짜 카드 · 제안으로 맞고(`backup.spec.ts` "M9b: accepted proposals in a backup" — `{ annotations: 1, cards: 1, messageProposals: 2 }`), 복원한 라이브러리의 세션이 받음 줄 둘을 그대로 보인다(AC15) |
| 역링크 | 제안 → 답 → 세션, 노트 · 카드 → `origin_message_id` → 답은 쿼리로 얻는다(5절). 필기 칸의 "튜터 제안에서 저장한 노트"는 `origin_message_id`가 있는 노트에만 선다 |
