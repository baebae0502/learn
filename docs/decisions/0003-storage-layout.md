# ADR-0003: 저장 구조

- 상태: 채택 (2026-10-20), 스키마 v2 반영 (2026-10-21, M2), 점검·백업·복원·영구 삭제 반영 (2026-11-02, M6) · 관련: spec 08·09·12, ADR-0007 · 스키마 v6 반영 (2026-11, M8a) · 스키마 v8 반영 (2026-12, T1b) · 스키마 v9 반영 (2026-12, M9a)

## 결정
- 라이브러리 = 한 폴더: `library.sqlite`, `assets/<sha256 앞 2자>/<sha256>`, `staging/`, `derived/`, `exports/`. 기본 위치 macOS `~/Library/Application Support/Learn/Library`, Linux `~/.config/Learn/Library`(앱 이름 `Learn`), `LEARN_LIBRARY_DIR`로 바꿀 수 있다.
  - `derived/`는 다시 만들 수 있는 파생물을 두는 곳이지만, `derived/open/<assetId>/`는 예외다(M3, 최종 리뷰 I1). 기본 앱으로 열기의 이름 붙은 복사본과, 사용자가 다른 앱에서 고친 수정본(`<제목> (수정본 <날짜 시각>).<확장자>`)이 여기 있다. 그래서 `derived/`를 지우거나 다시 만드는 복구·캐시 정리·복원은 `derived/open/`을 빼야 한다.
  - (M6) 영구 삭제의 정리는 `derived/open/<assetId>/`에서 **이름 붙은 읽기 전용 복사본과 `.DS_Store`만** 지운다(Q-5j). 수정본(`<제목> (수정본 …)`)은 어떤 코드 경로도 지우거나 덮어쓰지 않는다. 복사본이 수정을 담았을 수 있으면(잠금이 풀렸거나 크기가 다르면 — 열기 때와 같은 판정) 지우지 않고 수정본 이름으로 비켜 둔다. 그 폴더는 빈 뒤에만 지운다. 다른 점 파일은 남긴다. 수정본을 지우는 유일한 길은 사용자가 "새 자료로 가져오기"를 눌러 가져오기가 커밋되고 해시가 확인된 뒤의 그 수정본이다. ADR-0006 6절.
- 관리형 파일 이름은 해시뿐이다. 표시 이름은 DB에 둔다. 외부 연결은 경로만 기록하며 이식 불가능하다(백업에는 참조로만 남김).
- 가져오기: staging 복사 → 해시 재검증 → 원자적 rename → 단일 트랜잭션 커밋 → 추출 job 등록. 중간 실패는 DB에 흔적을 남기지 않고, 남은 파일은 라이브러리 점검이 보인다(M6: 파일 › 라이브러리 점검…과 정리할 것이 있을 때의 자동 시트). 앱은 사용자가 시트에서 고르기 전에 아무것도 지우지 않는다.
  - 이미 관리형으로 배치된 같은 해시의 자산을 재사용할 때는 디스크의 파일을 해시로 검증하고, 파일이 없으면 원본에서 복원한다(`ensurePlaced`). 대상이 손상돼 있으면 삭제하지 않고 `staging/corrupt-<sha256>-<id>`로 격리한 뒤 검증된 복사본을 배치하며(점검 시트의 "따로 보관한 손상된 사본" 줄이 보인다 — "Finder에서 보기"만 있고 앱은 지우지 않는다), 복사 중 원본이 바뀐 경우도 감지한다. 커밋이 실패한 뒤 재시도하면 이미 배치된 파일(inode)을 재사용한다.
  - **점검 시트의 처리(M6, 명세 7절)**: `staging/*.part`는 "임시 파일 정리"로 지운다(쓰는 중인 `.part`와 점(`.`)으로 시작하는 파일, `.DS_Store`는 세지도 지우지도 않는다 — Q-8k). `staging/corrupt-*`는 위의 격리 사본이라 보이기만 한다. `assets/` 아래 DB에 없는 관리 사본은 "쓰이지 않는 사본"으로 "자료로 되살리기"(가져오기 큐, 같은 해시라 다시 복사하지 않음) 또는 "정리…"(그 줄 안의 확인 뒤 삭제, 기본 단추는 남김 — Q-8h)로 처리한다. DB에는 있으나 사본이 사라진 관리 자산은 "다시 연결…"로 같은 바이트의 파일에서 사본을 되돌린다(Q-8b). 점검은 `derived/open/`을 정리 대상으로 삼지 않는다. 주인 없는 수정본(자산 행이 없는 `derived/open/<id>/`의 수정본)은 "새 자료로 가져오기"와 "Finder에서 보기"만 있다.
  - **관리 경로 잠금(M6, Q-5b)**: 관리 경로 하나에는 한 번에 하나만 손댄다(`withManagedPath`, main 프로세스 안). 가져오기는 그 파일의 자산을 찾는 순간부터 커밋까지, 영구 삭제·되돌림·정리는 그 사본을 건드리는 동안 그 경로를 쥔다. 영구 삭제 직후 같은 파일의 가져오기가 곧 지워질 사본을 다시 쓰는 경쟁을 막는다(ADR-0006 5절).
- SQLite: WAL, `foreign_keys=ON`, main 프로세스 단일 연결 = 단일 쓰기 큐. `assets.sha256`은 관리형에만 부분 유일 인덱스. job 등록은 `ON CONFLICT(dedupe_key) DO NOTHING`으로 멱등하며, `setAvailability`/`setExternalPath`는 일치하는 행이 없으면 예외를 던진다.
- 스냅샷·백업은 `VACUUM INTO`(WAL 상태에서도 일관된 단일 파일) + 자산 manifest(sha256) + schema version. 복원은 빈 폴더에만 하고 해시·개수를 검증한다. 마이그레이션 전에는 `library.sqlite.pre-v<N>.bak` 스냅샷을 남긴다.
  - manifest는 zod로 검증한다(format, schemaVersion이 앱 버전 이하일 것). 관리형 경로는 manifest 문자열이 아니라 sha256에서 유도하므로 경로 탈출이 불가능하다.
  - **백업 폴더의 모양(M6, 명세 8절, Q-9c)**: 사용자가 고른 위치 안의 `Learn 백업 YYYY-MM-DD HHmm`(같은 이름이 있으면 ` 2`, ` 3`) 폴더에 `library.sqlite`(`VACUUM INTO` 스냅샷), 관리 사본(`managedRelativePath(sha)`로 sha에서 유도한 경로), `manifest.json`이 있다. `derived/`·`staging/`·`exports/`는 넣지 않는다. 휴지통의 자료와 그 사본은 넣는다. manifest `counts`: `items`는 살아 있는 자료, `trashedItems`·`trashedCollections`가 휴지통의 것이다(구 manifest에는 없으니 선택 필드이고 복원은 있는 필드만 대조한다). 외부 연결 자산은 파일 없이 위치만 적는다.
  - **백업 사본은 복제가 아니라 복사다(Q-9g)**: APFS 복제(`COPYFILE_FICLONE`)는 블록을 공유해 원본이 손상되면 백업도 같이 손상된다. 그래서 스트림으로 진짜 읽어 쓰고, 쓴 파일을 flush(fsync)한 뒤 다시 읽어 해시를 확인한다. 폴더 fsync는 만들 때와 복원할 때 모두 한다(Q-2d). 라이브러리 폴더 안에는 백업하지 않고(Q-9h), 백업 폴더 안에는 복원하지 않는다(Q-10g).
  - 복원은 새 빈 폴더(`Learn 복원 YYYY-MM-DD HHmm`)에만 하고 지금 라이브러리는 건드리지 않는다. 복원한 DB에는 `migrate` 뒤에 `PRAGMA quick_check`를 돌려 통과하지 못하면 거부하고(SQLite 손상 코드만 "백업의 라이브러리 데이터가 손상되었습니다"로 매핑한다), DB의 자산 행과 manifest 항목을 교차 확인한다(명세 9.2, Q-2i). 다시 읽어 다른 사본은 `staging/corrupt-<sha>-<id>`로 비킨다(Q-10e).
  - 백업과 복원은 모두 전부 성공 또는 전부 무효다. 형제 임시 폴더에 쓴 뒤 rename하며, 실패 시 임시 폴더를 정리한다.
  - 라이브 라이브러리에서 관리형 파일이 사라져 있으면 백업은 실패하지 않고 그 자산을 `included:false`로 기록한다. 복원 시 해당 자산은 missing으로 표시된다.
- 비밀키는 DB에 저장하지 않는다(OS keychain, P3).
  - (2026-10-22) 튜터는 ACP로 사용자의 에이전트를 띄우고 로그인은 각 공급사 CLI가 맡는다. 그래서 Learn이 비밀을 다루는 것은 나중의 API 키 어댑터부터다(ADR-0010, `docs/spec-amendments.md`). 규칙(DB에 두지 않고 키체인에 둔다)은 그대로다.

## 스키마 v2 (M2, `packages/db/src/migrations/002-organize.ts`)
v1은 `001`의 테이블 그대로다(`items`, `assets`, `item_assets`, `source_revisions`, `collections`, `collection_items`, `tags`, `item_tags`, `anchors`, `annotations`, `jobs`, `settings`). v2는 열·인덱스·테이블을 더하는 마이그레이션이라 v1 데이터는 그대로 남는다. 예외는 하나다. v1의 `tags.name UNIQUE`는 대소문자를 구분했으므로, 대소문자만 다른 이름의 태그는 가장 먼저 만든 태그(가장 작은 rowid)로 합친다. 할당(`item_tags`)은 그 태그로 옮기고(중복은 하나만) 나머지 태그는 지운다. 그래야 `tags_name_nocase`를 만들 수 있다. 적용 전에는 스냅샷 `library.sqlite.pre-v<N>.bak`을 남긴다(N은 첫 대기 마이그레이션 버전이므로 v1→v2에서는 `library.sqlite.pre-v2.bak`).

변경된 것:
- `collections`: `updated_at`, `deleted_at`(휴지통) 열 추가. 인덱스 `collections_parent(parent_id)`.
- `collection_items`: `added_at` 열 추가. 인덱스 `collection_items_item(item_id)`.
- `tags`: `color`, `position`(NULL 또는 1–8 CHECK — 색 태그 단축키 1–8), `created_at` 열 추가. 유일 인덱스 `tags_position`(position이 NULL이 아닐 때), `tags_name_nocase`(`name COLLATE NOCASE` — 대소문자만 다른 같은 이름 거부. v1에 이미 있던 그런 이름은 위 규칙으로 합친 뒤 만든다).
- 새 테이블 `reading_positions`: `item_id` PK(→ `items`, CASCADE), `revision_id`(→ `source_revisions`, CASCADE), `locator_json`, `progress`(NULL 또는 0–1), `opened_at`, `updated_at`. 인덱스 `reading_positions_revision(revision_id)`. 자료당 한 행이며 저장 정책은 ADR-0007.
- 외래 키 자식 열과 조회 열 인덱스(v1에서 빠져 있던 것): `item_tags_tag(tag_id)`, `items_deleted_at(deleted_at)`, `anchors_revision(revision_id)`, `annotations_anchor(anchor_id)`, `jobs_state(state)`, `source_revisions_parent(parent_revision_id)`.
- 코드 쪽: `LATEST_SCHEMA_VERSION`은 `MIGRATIONS` 배열에서 유도한다(상수를 따로 올리지 않는다). 업그레이드가 실패하면 오류 문구가 어디까지 적용됐는지("데이터베이스는 v<M> 상태입니다")와 다음 행동("앱을 다시 시작해 보세요")을 알리고, 백업을 만들었을 때만 그 파일 이름을 넣는다("업데이트 전 백업(library.sqlite.pre-v<N>.bak)이 라이브러리 폴더에 있습니다").
- 백업: manifest `counts`에 `collections`, `collectionItems`, `tags`, `itemTags`, `readingPositions`를 추가했다. v1 때 만든 manifest에는 없으므로 선택 필드이고, 복원 시 manifest에 있는 필드만 대조한다. DB 스냅샷이 전체이므로 `settings`·`reading_positions` 내용은 개수와 무관하게 복원된다(ADR-0007).

## 스키마 v4 (M7c, `packages/db/src/migrations/004-images-text.ts`)
SQLite는 CHECK를 고칠 수 없어 `items`와 `anchors`를 다시 만든다. `items.type`에 `image`를 더하고, `anchors.kind`는 `slide`를 `slides`로 바꾸며 `image`를 더한다(`slide` 행은 열과 `locator_json`의 `kind`를 함께 `slides`로 고친다. JSON이 아닌 `locator_json`은 그대로 옮긴다). 두 표 모두 rowid를 그대로 옮긴다(정렬의 동점 처리가 `i.rowid`, `listByRevision`이 `rowid`를 쓴다). 002의 색인 `items_deleted_at`·`anchors_revision`은 다시 만든다.

- 순서가 규칙이다. 새 표를 만들고, 옮기고, 옛 표를 지우고, 새 표의 이름을 바꾼다. 옛 표의 이름을 먼저 바꾸면 SQLite 3.26+는 외래 키가 꺼져 있어도 자식 표의 `REFERENCES`를 옛 이름으로 고쳐 쓴다.
- `assets.width`·`assets.height`(NULL 또는 양수): 이미지의 표시용 크기. 읽지 못하면 둘 다 NULL이고 가져오기는 성공한다.
- `page_texts(id, sha256, page_index, text)`(`UNIQUE(sha256, page_index)`)와 외부 내용 FTS5 표 `page_texts_fts`(`content='page_texts'`, `tokenize='trigram remove_diacritics 2'`). 넣기·지우기·고치기 트리거 셋이 색인을 맞춘다.
- 아무도 소비하지 않은 `extract:*:text-v0` 작업을 지운다.

외래 키를 끄는 실행기(`Migration.foreignKeysOff`, 004만 켠다)의 규칙 다섯:
1. 트랜잭션 밖에서 `PRAGMA foreign_keys = OFF`를 하고(트랜잭션 안에서는 효과가 없다) 값이 0인지 읽어 확인한다. 트랜잭션 안에서 불리면 거절한다.
2. SQL은 한 트랜잭션 안에서 돈다.
3. 커밋 전, 같은 트랜잭션 안에서 `PRAGMA foreign_key_check`를 하고 한 행이라도 있으면 던져 되돌린다. 실패 문구는 다른 마이그레이션과 같다.
4. `schema_migrations` 행은 같은 트랜잭션에서 쓴다(일반 길과 같은 `record()`).
5. 성공이든 실패든 `finally`에서 `PRAGMA foreign_keys = ON`으로 되돌린다. 설정은 연결마다라서 도중에 앱이 죽어도 저널이 되돌리고 다음 연결이 다시 켠다.

백업은 그대로다(대기 중인 첫 마이그레이션 앞에서 `library.sqlite.pre-v4.bak`).

## 스키마 v5 (T1a, `packages/db/src/migrations/005-tutor.ts`)
`anchors`를 다시 만든다(실행기의 `foreignKeysOff` 길, 순서 규칙은 v4와 같다). `precision`의 CHECK에 `'page'`를 더하는 것은 표를 다시 만들어야만 되고, `annotations.anchor_id`(RESTRICT)가 이 표를 가리키므로 외래 키를 끄고 커밋 전 `foreign_key_check`를 한다. 열 순서와 rowid는 그대로 옮기고 `CHECK (precision <> 'page' OR kind = 'pdf')`를 더한다. 색인 `anchors_revision`은 다시 만든다.

새 표 다섯(비어 있다):
- `conversations(id, item_id, parent_id, title, agent, agent_session_id, created_at, updated_at, deleted_at)`: `item_id`는 `items`에 `CASCADE`(자료를 영구 삭제하면 세션도 지워진다), `parent_id`는 자기 자신에 `SET NULL`.
- `messages`: `conversation_id`에 `CASCADE`, `UNIQUE (conversation_id, seq)`. 사용자 행과 튜터 행의 열 조합은 표 CHECK가 지킨다.
- `message_sources`: `message_id`에 `CASCADE`, `anchor_id`는 `anchors`에 `SET NULL`(앵커가 사라져도 `label`·`quote_snapshot` 표기는 남는다). 한 메시지의 `cited` 쪽은 부분 고유 색인으로 하나씩이다.
- `conversation_context`: 대화와 앵커 둘 다 `CASCADE`. 대화마다 `opened_from`은 하나(부분 고유 색인).
- `tool_reads`: `message_id`에 `CASCADE`, `revision_id`는 `source_revisions`에 `CASCADE`. 질문·답·쪽 글은 담지 않는다.

에이전트·도구 이름 열은 목록 CHECK가 아니라 형식 CHECK(`GLOB`)와 도메인 zod다. 에이전트가 늘 때마다 표를 다시 만들지 않기 위해서다. 상태처럼 안정된 집합은 CHECK다.

백업은 대기 중인 첫 마이그레이션 앞에서 `library.sqlite.pre-v5.bak`. 1만 앵커를 다시 만드는 시간은 단위 시험이 1초 미만으로 지킨다.

## 스키마 v6 (M8a, `packages/db/src/migrations/006-subtitles.ts`)
새 표만 더하므로 `foreignKeysOff`가 필요 없다(실행기의 보통 길, 외래 키를 켠 채). 새 표 둘과 FTS 표 하나(비어 있다):
- `subtitle_tracks(item_id, asset_id, role, language, position, created_at)`: 기본 키 `(item_id, asset_id)`, `role`은 `'subtitle'`만(CHECK), `language`는 `NULL`이거나 2–35자. `(item_id, asset_id, role)`이 `item_assets`의 기본 키를 `ON DELETE CASCADE`로 가리킨다 — 자막과 영상의 연결은 지금 있는 `item_assets(role = 'subtitle')`가 맡고, 이 표는 그 행의 언어와 순서만 든다. 연결 행을 지우면(트랙 제거, 자료 영구 삭제) 트랙 행이 따라 지워진다. 그래서 언어는 다시 알 길이 없어 되돌리기가 `RemovedTrack = { position, language }`로 실어 보낸다(spec-amendments 16절 P-7). 색인 `subtitle_tracks_asset`.
- `cue_texts(id, sha256, cue_index, start_ms, end_ms, text)`: 열쇠는 자막 **파일 내용**(`UNIQUE (sha256, cue_index)`)이라 같은 자막을 붙인 영상이 몇이든 한 벌이다(`page_texts`와 같은 규칙, ADR-0008 J35). 색인 `cue_texts_time(sha256, start_ms)`가 시간 범위를 읽는다 — M8b의 `read_transcript`가 쓸 길이다. 쪽 열쇠의 `page_texts`에 섞지 않았다: 한 표에 두면 두 질의가 모두 종류를 가려야 한다(J3).
- `cue_texts_fts`: `cue_texts`를 가리키는 외부 내용 FTS5(`tokenize = 'trigram remove_diacritics 2'`)와 `page_texts`와 같은 세 트리거(`cue_texts_ai`·`_ad`·`_au`).

큐는 **붙이는 트랜잭션 안에서** 쓴다(자산 → `item_assets` → `subtitle_tracks` → `cue_texts`, 같은 sha의 큐가 있으면 `ON CONFLICT DO NOTHING`) — M7c의 `jobs` 길을 쓰지 않는다(J4, ADR-0008 9절). 영구 삭제는 sha에 자산이 하나도 남지 않을 때만 `cue_texts`를 지운다(다른 영상이 같은 자막 파일을 쓰면 남는다). 검증: `migrate.test.ts` "migration v6 (subtitles)" — v5 실데이터 라이브러리에서 모든 행과 rowid가 같고 `foreign_key_check`가 비며 `.pre-v6.bak`이 v5인 것, 트랙이 연결 행을 따라 지워지고 자막 역할의 연결만 트랙을 가지는 것, 006이 실패하면 v5가 남는 것. 1만 항목 라이브러리의 006은 1.15 ms였다(Task 4 보고값, 단위 시험의 한도는 1초).

백업은 대기 중인 첫 마이그레이션 앞에서 `library.sqlite.pre-v6.bak`. 자막 사본은 `allAssets()`에 이미 들어가므로 백업이 그대로 복사하고, 매니페스트 개수에 `subtitleTracks`를 더했다(복원 뒤 일치 확인, AC15).

## 스키마 v7 (M8b, `packages/db/src/migrations/007-audio-time.ts`, 이름 `audio-time`, `foreignKeysOff: true`)
`items`와 `anchors`의 CHECK에 `'audio'`를 더해야 하는데 SQLite는 CHECK를 바꾸지 못하므로 두 표를 004 · 005와 같은 길로 다시 만든다 — 순서 규칙(새 표 → 열과 rowid를 그대로 옮기기 → 옛 표 지우기 → 이름 바꾸기)을 지킨다. 옛 표 이름을 먼저 바꾸면 SQLite 3.26+는 외래 키를 꺼도 자식 표의 `REFERENCES`를 옛 이름으로 다시 쓴다. 나머지는 열 더하기와 새 표라서 같은 마이그레이션에 넣어 대기 중인 마이그레이션이 하나면 `.pre-v7.bak`도 하나다.
- `items.type`: `('pdf','video','epub','slides','web','image','audio')`. `anchors.kind`: `('pdf','video','epub','web','slides','image','audio')`, 005의 `CHECK (precision <> 'page' OR kind = 'pdf')`는 그대로. 색인 `items_deleted_at` · `anchors_revision`은 다시 만든다. rowid를 지킨다(정렬이 `i.rowid`로 동점을 가르고 `listByRevision`이 `ORDER BY rowid`).
- `tool_reads`에 대본 읽기가 돌려준 것: `ms_from` · `ms_to`(둘은 함께, `ms_to > ms_from`, 쪽 범위와 함께 오지 않는다) · `cue_from` · `cue_to`(돌려준 큐 번호, 이어진다) · `track_sha256`(큐 범위와 함께, 64자). 대본 글은 담지 않는다. 시간 검증은 `returnedCues`가 이 열로 `cue_texts`를 범위로 읽는다(`UNIQUE (sha256, cue_index)`가 받친다).
- `message_sources.at_ms`: `cited`이면 인용한 초 × 1000, `attached`이면 붙인 화면의 시각(쪽 `page_index`와 함께 오지 않는다). 부분 고유 색인 `message_sources_cited_time(message_id, at_ms) WHERE role = 'cited' AND at_ms IS NOT NULL` — 시간 인용은 쪽 인용처럼 답마다 한 번이다.
- **새 표 `message_images(message_id, ordinal, mime, width, height, bytes, sha256, created_at)`**: 기본 키 `(message_id, ordinal)`(T1b의 여러 그림이 표를 다시 만들지 않게 — M8b는 늘 `ordinal` 0), `message_id`는 `messages`에 `CASCADE`, `mime = 'image/jpeg'`, 너비·높이 1–1280, `bytes`는 BLOB 1 B–1 MiB(`typeof(bytes) = 'blob'`), `sha256` 64자.

**붙인 화면의 그림을 DB에 두는 이유(K33)**: `derived/`는 다시 만들 수 있는 것만 두는 곳이라 백업에 들지 않는다. 관리형 자산으로 두면 `item_assets`로 자료와 이어져, 역할을 가리지 않는 가용성 알림과 점검(M8a P-9)이 그림 파일이 없을 때 그 동영상을 문제로 보고하고 세션을 지울 때 따로 치워야 한다. DB 행은 메시지와 함께 `CASCADE`로 지워지고(답 전 실패의 `dropBeforeAnswer` · 세션 삭제의 다음 시작 영구 삭제 · 자료의 영구 삭제) `VACUUM INTO` 백업에 그대로 들어간다 — 백업과 영구 삭제를 코드 없이 지킨다. 그림은 파일이 아니므로 라이브러리 점검은 보지 않는다(`PRAGMA quick_check`가 DB를 본다). 비용: 그림만큼 커지는 DB(장당 많아야 1 MiB — 많이 붙이는 사용자는 `VACUUM INTO` 백업이 길어진다. 지운 그림의 자리는 SQLite가 다음 쓰기에 다시 쓴다). 백업 매니페스트 `counts`에 선택 필드 `messageImages`를 더했다(복원의 `countsMatch`는 있는 필드만 보므로 옛 백업과 맞는다).

검증: `migrate.test.ts` "migration v7" — v6 실데이터(PDF · 동영상 · 이미지, 휴지통, 쪽 글, 자막과 큐, 대화 · 메시지 · 출처 · 도구 기록, 쪽 앵커, 필기)에서 모든 행과 rowid가 같고 `foreign_key_check`가 비며 트리거가 남고 `.pre-v7.bak`이 v6인 것, `items` · `anchors` CHECK(`audio` 들어감 · 쪽과 시간 범위 함께 거절 · `ms_to ≤ ms_from` 거절 · 1 MiB 넘는 그림 거절), `message_images`의 `CASCADE`, 실패하는 007이 v6을 남기는 것, 1만 항목 · 1만 앵커 · 1만 도구 기록이 2초 안(단위 상한)이다. 이전 마이그레이션의 시험은 `version <= 6`(`<= 4`, `<= 5`)으로 고정했다.

## 스키마 v8 (T1b, `packages/db/src/migrations/008-tutor-materials.ts`, 이름 `tutor-materials`)
열 더하기 · 새 표 · 색인 바꾸기만이라 `foreignKeysOff`가 필요 없다(M8a의 006과 같은 보통 길, 외래 키를 켠 채 — 표를 다시 만들지 않는다). 대기 중인 마이그레이션이 하나면 `.pre-v8.bak`도 하나다.
- **새 표 `conversation_materials(conversation_id, key, item_id, title_snapshot, added_at, removed_at)`**: 세션의 자료(T1b 명세 5절). 기본 키 `(conversation_id, key)`, `key`는 `A`–`Z` 한 글자이고 세션 안에서 영구하다. `conversation_id`는 `conversations`에 `CASCADE`, `item_id`는 `items`에 `SET NULL`(자료를 영구 삭제하면 칩과 자료 줄이 `title_snapshot`으로 이름을 말한다), `CHECK (key <> 'A' OR removed_at IS NULL)`(집은 빼지 못한다). 부분 고유 색인 `(conversation_id, item_id) WHERE item_id IS NOT NULL`이 같은 자료를 두 번 더하지 못하게 한다. 008이 **대화마다 `A` 행 하나**를 채운다(`conversations.item_id`와 그 제목 사본).
- **새 표 `extracted_chunks`**(문단, ADR-0008 8절)와 **`extracted_docs`**(추출기가 찾은 쪽 수 · 목차, `outline_json` ≤ 200,000자 · `page_count` 1–1,000,000): 비어 있고 첫 실행의 v2 다시 뽑기가 채운다. `extracted_chunks`는 `(sha256, page_index)`로 `page_texts`에 `CASCADE`다. 영구 삭제가 쪽 글을 지우는 같은 자리에서 `extracted_docs`도 지운다.
- **`message_sources`의 새 열**: `material_key`(기본 `'A'`), `para_index`(0–399, 쪽 인용에만), `chunk_id`(`extracted_chunks`에 `SET NULL`), `passage`(`text` · `cues` · `region` · `frame` — 붙인 행에만, 008이 옛 붙인 행을 `frame`(`at_ms`가 있으면) 또는 `text`로 채운다), `question`(붙인 행에만, 1–200자). 부분 고유 색인 `message_sources_cited_page` · `_cited_time`을 **자료 키와 문단을 넣어 다시 만든다**(한 답에서 같은 쪽의 문단 둘, 다른 자료의 같은 쪽이 따로 선다). `passage`를 붙인 행에 반드시 두는 CHECK는 열을 더하는 순간 옛 행이 `NULL`이라 열과 함께 걸 수 없고, 채운 뒤에 걸려면 표를 다시 만들어야 하므로 저장소 zod가 지킨다.
- **`tool_reads`의 새 열**: `material_key`(옛 쪽 · 대본 읽기는 `'A'`로 채운다), `chunker`(그 호출이 `¶` 표지를 실었으면 `pdf-para-1`), `query` · `places`(`search_materials`의 질의와 돌려준 찾은 곳 수 0–20 — 찾은 곳의 위치는 남기지 않는다).
- `message_images(message_id, ordinal)`(M8b)는 그대로다 — `ordinal`이 붙인 것의 번호다. `messages.sent_json`과 읽기 위치 locator의 `durationMs`는 JSON이라 마이그레이션이 없다. 시간 자료의 길이는 이제 그 JSON이 말해 준다.
- 백업은 `VACUUM INTO`라 새 표가 코드 없이 들어가고, 매니페스트 `counts`에 선택 필드 `conversationMaterials` · `paragraphs`가 더해졌다(복원의 `countsMatch`는 있는 필드만 본다 — 옛 백업과 맞는다). v7 백업을 복원하면 008이 돈다. 점검(M6)은 새 줄이 없다 — 문단은 쪽 글의 외래 키에, 세션 자료는 대화 · 자료의 외래 키에 묶여 고아 행이 생길 수 없다.

검증: `migrate.test.ts` "migration v8 (tutor-materials)" — v7 실데이터 모양의 라이브러리에서 모든 행과 rowid가 같고 `foreign_key_check`가 비며 대화마다 `A` 행이 하나 생기고 `.pre-v8.bak`이 v7인 것, 새 CHECK · 고유 색인, 실패하는 008이 v7을 남기는 것. 시간은 `migrate.perf.test.ts`(`pnpm test`의 둘째 실행)가 대화 1만 · 출처 4만 · 도구 기록 4만을 2초 안(단위 상한)으로 지키고, 이 서버(`taskset -c 0-3`)에서 세 번 재어 491 · 492 · 524 ms다(007은 169 ms) — [`next-session.md`](../next-session.md) "T1b 결과". 이전 마이그레이션의 시험은 `version <= 7`로 고정했다.

## 스키마 v9 (M9a, `packages/db/src/migrations/009-annotations.ts`, 이름 `annotations`)
`annotations`만 **다시 만들고**(새 표 → 옮기기 → 옛 표 지우기 → 이름 바꾸기 — 005의 순서 규칙) 나머지는 새 표다. 이 표를 가리키는 표가 없으므로 **외래 키를 켠 채** 돈다(`foreignKeysOff` 없음 — 004 · 005 · 007과 다르다). 새 표 셋(`annotation_texts` · `annotation_images` · `message_proposals`)은 이름 바꾸기 뒤에 만들어 새 `annotations`를 가리킨다. 대기 중인 마이그레이션이 하나면 `.pre-v9.bak`도 하나다(M9 명세 14.1).
- **`annotations`를 다시 만든 이유**(명세 N4): 종류 CHECK(`'stroke','highlight','note'`)를 여섯(`highlight` · `underline` · `note` · `ink` · `memo` · `frame`)으로 넓혀야 하고, 자료별 열 `item_id`(`items`에 `CASCADE` — ADR-0006 9절), 색 칸 정수 `color`(1–8), 튜터 제안의 출처 `origin_message_id`(`messages`에 `SET NULL` — ADR-0009 6절)가 필요하며, `operation_id`의 `UNIQUE`는 한 호출이 여러 행을 쓰는 저장(명세 7.3 — 같은 `operationId`를 다시 보내면 아무것도 쓰지 않는다)과 맞지 않아 뺐다. `anchor_id`는 `anchors`에 `RESTRICT`, `body_json`은 `json_valid` · 262,144자, `version ≥ 1`, `deleted_at`(지우기 = 표시, 다음 시작에 영구히 — ADR-0006 9절). 색인: `anchor_id`, `(item_id, type) WHERE deleted_at IS NULL`, `deleted_at`, `origin_message_id`.
- **옮기기**: v8의 `annotations`에는 행이 없었지만(쓰는 코드가 없었다) 009는 옮길 수 있는 행을 모두 옮긴다 — rowid를 지키고, 앵커의 판본 → 그 자산을 원본으로 쓰는 가장 먼저 가져온 자료가 `item_id`, `stroke` → `ink`, 색 `GLOB '[1-8]'`가 아니면 1, 잘못되었거나 너무 긴 JSON은 `'{}'`, 자료를 찾지 못한 행(고아)은 버린다.
- **필기 글 `annotation_texts(id INTEGER PRIMARY KEY, annotation_id UNIQUE, text 1–4,000)` + 외부 내용 FTS5 `annotation_texts_fts`**(trigram `remove_diacritics 2`, `page_texts` · `cue_texts`와 같은 세 트리거): 글을 정수 키 표에 따로 두는 이유(명세 N27b) — `annotations`는 글 기본 키 표라 그 rowid를 FTS의 열쇠로 쓸 수 없다. SQLite의 `VACUUM`(백업의 `VACUUM INTO` 포함)은 명시한 `INTEGER PRIMARY KEY`가 없는 표의 rowid를 바꿀 수 있다. 저장소가 만들기 · 고치기에서 글 행을 쓰고(빈 글이면 행을 지움) 필기와 함께 `CASCADE`로 지워진다(ADR-0008 11절).
- **정지 화면 그림 `annotation_images(annotation_id PK, mime 'image/jpeg', width · height 1–1280, bytes 1 B–1 MiB, sha256)`**: 그림을 파일이 아니라 DB 행에 두는 이유(명세 N24)는 M8b `message_images`의 K33 그대로다 — 백업은 `VACUUM INTO` 하나이고, 영구 삭제는 `CASCADE`이며, 지울 파일이 없다. `message_images`에 넣지 않는다(메시지가 아니고 그 표의 기본 키가 메시지의 것이다). 그림은 `annotations:apply`의 `frame` 만들기에서만 들어오고 main이 먼저 `checkImage`(SOI · EOI · 첫 SOF의 크기)로 본다(M9a 계획 P-12).
- **M9b의 두 표도 009에 든다**(명세 N2 — "스키마 하나가 그 마일스톤 몫을 다"): `cards`(확인 문제 — 자료별 `item_id CASCADE`, 제 앵커 `RESTRICT`, 문제 1–500 · 정답 1–1,000자)와 `message_proposals(message_id, ordinal 0–3)`(튜터 제안 — 답과 함께 `CASCADE`, 받아들인 결과 `annotation_id` · `card_id`는 `SET NULL`, 상태 짝 CHECK 넷). M9b까지 비어 있고, M9a의 영구 삭제 · 시작 쓸기 · 백업 개수가 이미 그 둘을 센다(계획 P-9). M9b에는 마이그레이션이 없다.
- 백업은 `VACUUM INTO`라 새 표가 코드 없이 들어가고, 매니페스트 `counts`에 선택 필드 `annotations`(지우지 않은 필기, 휴지통 자료 포함) · `annotationImages` · `cards` · `messageProposals`가 더해졌다(복원의 `countsMatch`는 있는 필드만 본다 — 옛 백업과 맞는다). v8 백업을 복원하면 009가 돈다. 점검 줄의 필기 수는 살아 있는 자료의 지우지 않은 필기라 백업 수와 다르다(`LibraryRepository.liveAnnotations()`, 계획 P-16). 점검이 찾을 새 줄은 없다 — 필기 · 글 · 그림은 자료의 외래 키에 묶여 고아가 생길 수 없다.

검증: `migrate.test.ts` "migration v9 (annotations)" 아홉 시험 — 합성 v8 행 셋(옮겨짐 · `stroke` → `ink` · 고아 버림)으로 올리기, `annotations` · 글 · 그림 · 카드 · 제안의 CHECK(각각 양성 대조 뒤), FTS 트리거, `CASCADE` · `SET NULL` · `RESTRICT`, 실패하는 009가 v8을 남김. 몸 262,144 / 262,145자의 경계를 정확히 잰다. 시간은 `migrate.perf.test.ts`가 자료 1만 · 앵커 1만 · 필기 1만의 v8 DB를 2초 안(단위 상한)으로 지키고, 이 서버에서 **98 ms**다(같은 실행의 008은 557 ms — M9a Task 2). 이전 마이그레이션의 시험은 `version <= 8`로 고정했다(v1 꼴로 `annotations`에 쓰던 시험 여섯은 v9 꼴로 바꿨다 — 사전 점검 R-D2 · R-D3).

## 마이그레이션 번호 (M8b 계획의 사전 점검, 2026-11-27)
병합 순서 M8a → M8b → T1b → M9대로 번호를 정해 두었다: M8a `006`(`subtitles`), M8b `007`(`audio-time`), T1b `008`(`tutor-materials`, T1b 명세 10.1), M9 `009`(`annotations`, M9 명세 14.1). 이름이 저마다 다르고 스냅숏도 `.pre-v7.bak` · `.pre-v8.bak` · `.pre-v9.bak`로 따로다. 한 마이그레이션의 시험은 `version <=` 그 번호로 고정해 다음 번호가 들어와도 그대로 돈다(M8b 계획 P-10 · T1b 계획 P-5).

## 근거
원본 불변·재시작 복구·빈 프로필 복원(AC01·AC06·AC15)을 파일 시스템과 DB 양쪽에서 단순하게 보장하기 위해서다.
