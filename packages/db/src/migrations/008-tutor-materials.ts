/**
 * Adds columns, new tables and replaces two indexes only, so it runs with foreign keys on (as 006). No table is
 * rebuilt: `passage` stays unchecked for "attached rows have one" because the old rows are NULL when the column
 * arrives, and a CHECK added after the backfill would need a rebuild; the repository's zod keeps that pairing.
 * One pending migration makes one `.pre-v8.bak`.
 */
export const sql = `
-- 1. 세션의 자료(5절). 키는 세션 안에서 영구, A는 집.
CREATE TABLE conversation_materials (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (length(key) = 1 AND key BETWEEN 'A' AND 'Z'),
  item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
  title_snapshot TEXT NOT NULL CHECK (length(title_snapshot) BETWEEN 1 AND 500),
  added_at TEXT NOT NULL,
  removed_at TEXT,
  PRIMARY KEY (conversation_id, key),
  CHECK (key <> 'A' OR removed_at IS NULL)
);
CREATE UNIQUE INDEX conversation_materials_item ON conversation_materials(conversation_id, item_id) WHERE item_id IS NOT NULL;
CREATE INDEX conversation_materials_by_item ON conversation_materials(item_id, conversation_id) WHERE item_id IS NOT NULL AND removed_at IS NULL;
INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at, removed_at)
  SELECT c.id, 'A', c.item_id, substr(COALESCE(NULLIF(i.title, ''), '–'), 1, 500), c.created_at, NULL
  FROM conversations c JOIN items i ON i.id = c.item_id;

-- 2. 문단(7절). 쪽 글 행과 함께 지워진다.
CREATE TABLE extracted_chunks (
  id INTEGER PRIMARY KEY,
  sha256 TEXT NOT NULL,
  page_index INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 399),
  char_from INTEGER NOT NULL CHECK (char_from >= 0),
  char_to INTEGER NOT NULL CHECK (char_to > char_from AND char_to - char_from <= 3000),
  chunker TEXT NOT NULL CHECK (length(chunker) BETWEEN 1 AND 32),
  UNIQUE (sha256, page_index, chunk_index),
  FOREIGN KEY (sha256, page_index) REFERENCES page_texts(sha256, page_index) ON DELETE CASCADE
);

-- 3. 추출기가 찾은 쪽 수와 목차(6.2 · 7.3).
CREATE TABLE extracted_docs (
  sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  extractor TEXT NOT NULL CHECK (length(extractor) BETWEEN 1 AND 32),
  page_count INTEGER NOT NULL CHECK (page_count BETWEEN 1 AND 1000000),
  outline_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(outline_json) AND length(outline_json) <= 200000),
  outline_total INTEGER NOT NULL DEFAULT 0 CHECK (outline_total >= 0)
);

-- 4. 출처: 자료 키 · 문단 · 붙인 것의 갈래와 질문(3.1 · 3.9 · 6.8).
ALTER TABLE message_sources ADD COLUMN material_key TEXT NOT NULL DEFAULT 'A' CHECK (length(material_key) = 1 AND material_key BETWEEN 'A' AND 'Z');
ALTER TABLE message_sources ADD COLUMN para_index INTEGER CHECK (para_index IS NULL OR (para_index BETWEEN 0 AND 399 AND page_index IS NOT NULL));
ALTER TABLE message_sources ADD COLUMN chunk_id INTEGER REFERENCES extracted_chunks(id) ON DELETE SET NULL;
ALTER TABLE message_sources ADD COLUMN passage TEXT CHECK (passage IS NULL OR passage IN ('text','cues','region','frame'));
ALTER TABLE message_sources ADD COLUMN question TEXT CHECK (question IS NULL OR (role = 'attached' AND length(question) BETWEEN 1 AND 200));
UPDATE message_sources SET passage = CASE WHEN at_ms IS NOT NULL THEN 'frame' ELSE 'text' END WHERE role = 'attached';
DROP INDEX message_sources_cited_page;
DROP INDEX message_sources_cited_time;
CREATE UNIQUE INDEX message_sources_cited_page ON message_sources(message_id, material_key, page_index, COALESCE(para_index, -1)) WHERE role = 'cited' AND page_index IS NOT NULL;
CREATE UNIQUE INDEX message_sources_cited_time ON message_sources(message_id, material_key, at_ms) WHERE role = 'cited' AND at_ms IS NOT NULL;
CREATE INDEX message_sources_chunk ON message_sources(chunk_id) WHERE chunk_id IS NOT NULL;

-- 5. 도구 기록: 자료 키 · 문단 표지 · 찾기의 질의와 수(7.5 · 8.4). 찾은 곳의 위치는 남기지 않는다(8.5).
ALTER TABLE tool_reads ADD COLUMN material_key TEXT CHECK (material_key IS NULL OR (length(material_key) = 1 AND material_key BETWEEN 'A' AND 'Z'));
ALTER TABLE tool_reads ADD COLUMN chunker TEXT CHECK (chunker IS NULL OR length(chunker) BETWEEN 1 AND 32);
ALTER TABLE tool_reads ADD COLUMN query TEXT CHECK (query IS NULL OR length(query) BETWEEN 1 AND 200);
UPDATE tool_reads SET material_key = 'A' WHERE revision_id IS NOT NULL;
ALTER TABLE tool_reads ADD COLUMN places INTEGER CHECK (places IS NULL OR places BETWEEN 0 AND 20);
`;
