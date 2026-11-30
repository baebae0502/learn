/**
 * Rebuilds `items` and `anchors` because SQLite cannot change a CHECK: `items.type` and `anchors.kind` both gain 'audio'.
 * Runs with foreign keys off (the runner's foreignKeysOff path, as 004 and 005). Order is the rule: create the new
 * table, copy with rowid, DROP the old one, then rename the new one. Renaming the old table first makes SQLite 3.26+
 * rewrite the children's REFERENCES to the old name even with foreign keys off, leaving them pointing at a dropped
 * table. The column additions and the new table ride along so one pending migration means one `.pre-v7.bak`.
 */
export const sql = `
-- 1. items: type CHECK에 'audio'. 004의 열 그대로, rowid를 지킨다(정렬이 i.rowid로 동점을 가른다).
CREATE TABLE items_v7 (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('pdf','video','epub','slides','web','image','audio')),
  title TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
INSERT INTO items_v7 (rowid, id, type, title, metadata_json, created_at, updated_at, deleted_at)
  SELECT rowid, id, type, title, metadata_json, created_at, updated_at, deleted_at FROM items;
DROP TABLE items;
ALTER TABLE items_v7 RENAME TO items;
CREATE INDEX items_deleted_at ON items(deleted_at);

-- 2. anchors: kind CHECK에 'audio'. 005의 열과 CHECK 그대로, rowid를 지킨다(listByRevision ORDER BY rowid).
CREATE TABLE anchors_v7 (
  id TEXT PRIMARY KEY,
  revision_id TEXT NOT NULL REFERENCES source_revisions(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('pdf','video','epub','web','slides','image','audio')),
  locator_json TEXT NOT NULL,
  quote TEXT,
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','review','orphan')),
  schema_version INTEGER NOT NULL,
  precision TEXT NOT NULL DEFAULT 'span' CHECK (precision IN ('item','span','region','page')),
  text_json TEXT,
  CHECK (precision <> 'page' OR kind = 'pdf')
);
INSERT INTO anchors_v7 (rowid, id, revision_id, kind, locator_json, quote, status, schema_version, precision, text_json)
  SELECT rowid, id, revision_id, kind, locator_json, quote, status, schema_version, precision, text_json FROM anchors;
DROP TABLE anchors;
ALTER TABLE anchors_v7 RENAME TO anchors;
CREATE INDEX anchors_revision ON anchors(revision_id);

-- 3. tool_reads: 대본 읽기가 돌려준 시간과 큐(7.8).
ALTER TABLE tool_reads ADD COLUMN ms_from INTEGER CHECK (ms_from IS NULL OR (ms_from >= 0 AND page_from IS NULL));
ALTER TABLE tool_reads ADD COLUMN ms_to INTEGER CHECK ((ms_to IS NULL) = (ms_from IS NULL) AND (ms_to IS NULL OR ms_to > ms_from));
ALTER TABLE tool_reads ADD COLUMN cue_from INTEGER CHECK (cue_from IS NULL OR (cue_from >= 0 AND ms_from IS NOT NULL));
ALTER TABLE tool_reads ADD COLUMN cue_to INTEGER CHECK ((cue_to IS NULL) = (cue_from IS NULL) AND (cue_to IS NULL OR cue_to >= cue_from));
ALTER TABLE tool_reads ADD COLUMN track_sha256 TEXT CHECK ((track_sha256 IS NULL) = (cue_from IS NULL) AND (track_sha256 IS NULL OR length(track_sha256) = 64));

-- 4. message_sources: 시간 인용의 초(cited)와 붙인 화면의 시각(attached).
ALTER TABLE message_sources ADD COLUMN at_ms INTEGER CHECK (at_ms IS NULL OR (at_ms >= 0 AND page_index IS NULL));
CREATE UNIQUE INDEX message_sources_cited_time ON message_sources(message_id, at_ms) WHERE role = 'cited' AND at_ms IS NOT NULL;

-- 5. 붙인 화면의 그림(9.4). 메시지와 함께 지워진다.
CREATE TABLE message_images (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  mime TEXT NOT NULL CHECK (mime = 'image/jpeg'),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1280),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 1280),
  bytes BLOB NOT NULL CHECK (typeof(bytes) = 'blob' AND length(bytes) BETWEEN 1 AND 1048576),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, ordinal)
);
`;
