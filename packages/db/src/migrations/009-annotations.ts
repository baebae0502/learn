/**
 * Migration 009 (schema v9): annotations per item with six types, a colour slot, an origin message;
 * annotation_texts (trigram FTS), annotation_images, and M9b's cards and message_proposals.
 *
 * Nothing references `annotations`, so it is rebuilt with foreign keys ON (no `foreignKeysOff`):
 * new table -> copy -> drop the old table -> rename. The three new tables that point at
 * `annotations` are created only after the rename, so they reference the final name.
 */
export const sql = `
-- 1. annotations: 자료별, 새 종류, 색 칸, 제안의 출처. 새 표 → 옮기기 → 옛 표 지우기 → 이름 바꾸기(005의 순서 규칙).
CREATE TABLE annotations_v9 (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('highlight','underline','note','ink','memo','frame')),
  color INTEGER NOT NULL CHECK (color BETWEEN 1 AND 8),
  body_json TEXT NOT NULL CHECK (json_valid(body_json) AND length(body_json) <= 262144),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  operation_id TEXT NOT NULL CHECK (length(operation_id) BETWEEN 1 AND 64),
  origin_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
INSERT INTO annotations_v9 (rowid, id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at, deleted_at)
  SELECT a.rowid, a.id, o.item_id, a.anchor_id,
         CASE a.type WHEN 'stroke' THEN 'ink' ELSE a.type END,
         CASE WHEN a.color GLOB '[1-8]' THEN CAST(a.color AS INTEGER) ELSE 1 END,
         CASE WHEN json_valid(a.body_json) AND length(a.body_json) <= 262144 THEN a.body_json ELSE '{}' END,
         a.version, a.operation_id, a.created_at, a.updated_at, a.deleted_at
  FROM annotations a
  JOIN (SELECT an.id AS anchor_id,
               (SELECT ia.item_id FROM item_assets ia JOIN items i ON i.id = ia.item_id
                 WHERE ia.asset_id = r.asset_id AND ia.role = 'original' ORDER BY i.created_at, i.rowid LIMIT 1) AS item_id
          FROM anchors an JOIN source_revisions r ON r.id = an.revision_id) o ON o.anchor_id = a.anchor_id
  WHERE o.item_id IS NOT NULL;
DROP TABLE annotations;
ALTER TABLE annotations_v9 RENAME TO annotations;
CREATE INDEX annotations_anchor ON annotations(anchor_id);
CREATE INDEX annotations_item ON annotations(item_id, type) WHERE deleted_at IS NULL;
CREATE INDEX annotations_deleted ON annotations(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX annotations_origin ON annotations(origin_message_id) WHERE origin_message_id IS NOT NULL;

-- 2. 필기 글과 색인(11.1). 정수 기본 키라 VACUUM이 열쇠를 바꾸지 않는다.
CREATE TABLE annotation_texts (
  id INTEGER PRIMARY KEY,
  annotation_id TEXT NOT NULL UNIQUE REFERENCES annotations(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000)
);
CREATE VIRTUAL TABLE annotation_texts_fts USING fts5(
  text, content = 'annotation_texts', content_rowid = 'id', tokenize = 'trigram remove_diacritics 2'
);
CREATE TRIGGER annotation_texts_ai AFTER INSERT ON annotation_texts BEGIN
  INSERT INTO annotation_texts_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER annotation_texts_ad AFTER DELETE ON annotation_texts BEGIN
  INSERT INTO annotation_texts_fts(annotation_texts_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER annotation_texts_au AFTER UPDATE ON annotation_texts BEGIN
  INSERT INTO annotation_texts_fts(annotation_texts_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO annotation_texts_fts(rowid, text) VALUES (new.id, new.text);
END;

-- 3. 정지 화면 카드의 그림(10.2). 필기와 함께 지워진다.
CREATE TABLE annotation_images (
  annotation_id TEXT PRIMARY KEY REFERENCES annotations(id) ON DELETE CASCADE,
  mime TEXT NOT NULL CHECK (mime = 'image/jpeg'),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1280),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 1280),
  bytes BLOB NOT NULL CHECK (typeof(bytes) = 'blob' AND length(bytes) BETWEEN 1 AND 1048576),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  created_at TEXT NOT NULL
);

-- 4. 확인 문제(M9b 13.6, M10이 복습에 쓴다). 자료별, 제 앵커.
CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind = 'check'),
  question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 500),
  answer TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 1000),
  origin_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  operation_id TEXT NOT NULL CHECK (length(operation_id) BETWEEN 1 AND 64),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX cards_item ON cards(item_id) WHERE deleted_at IS NULL;
CREATE INDEX cards_anchor ON cards(anchor_id);
CREATE INDEX cards_origin ON cards(origin_message_id) WHERE origin_message_id IS NOT NULL;

-- 5. 튜터 제안(M9b 13.4). 답과 함께 지워진다. 받아들인 결과는 필기 · 카드를 가리킨다.
CREATE TABLE message_proposals (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 0 AND 3),
  kind TEXT NOT NULL CHECK (kind IN ('note','check')),
  material_key TEXT NOT NULL DEFAULT 'A' CHECK (length(material_key) = 1 AND material_key BETWEEN 'A' AND 'Z'),
  anchor_id TEXT REFERENCES anchors(id) ON DELETE SET NULL,
  place_json TEXT NOT NULL CHECK (json_valid(place_json) AND length(place_json) <= 1000),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 32),
  body_json TEXT NOT NULL CHECK (json_valid(body_json) AND length(body_json) <= 16000),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','dismissed')),
  annotation_id TEXT REFERENCES annotations(id) ON DELETE SET NULL,
  card_id TEXT REFERENCES cards(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  PRIMARY KEY (message_id, ordinal),
  CHECK ((state = 'pending') = (decided_at IS NULL)),
  CHECK (state = 'accepted' OR (annotation_id IS NULL AND card_id IS NULL)),
  CHECK (annotation_id IS NULL OR card_id IS NULL),
  CHECK (kind = 'check' OR card_id IS NULL)
);
CREATE INDEX message_proposals_anchor ON message_proposals(anchor_id) WHERE anchor_id IS NOT NULL;
CREATE INDEX message_proposals_annotation ON message_proposals(annotation_id) WHERE annotation_id IS NOT NULL;
CREATE INDEX message_proposals_card ON message_proposals(card_id) WHERE card_id IS NOT NULL;
`;
