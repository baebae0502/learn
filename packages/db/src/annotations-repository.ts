import {
  ANNOTATION_LIMITS, ITEM_TYPES_OF, LearnError, annotationColorSchema, annotationShape, proposalBodySchema, searchTextOf, sortReading, sourceAnchor,
  type AnnotationBodies, type AnnotationColor, type AnnotationOp, type AnnotationRecord, type AnnotationType, type AnnotationsApplied, type AnnotationsList, type CardRecord,
  type SourceAnchor,
} from '@learn/domain';
import type { Db } from './connection';
import { sweepAnchors } from './anchor-sweep';
import { anchorOfRow, insertAnchor, type AnchorDbRow } from './anchors-repository';

/** A frame's picture that main has already checked (`checkImage`: the header and size agree with the JPEG's own). */
export interface CheckedFrameImage { bytes: Buffer; sha256: string; width: number; height: number }

const BAD = '필기 요청이 올바르지 않습니다.';
const STALE = '다른 곳에서 바뀐 필기입니다.';
const FULL = '이 자료에는 필기를 더 남길 수 없습니다.';
const IMAGE_MAX_BYTES = 1_048_576;
const IMAGE_MAX_SIDE = 1_280;

const bad = (): LearnError => new LearnError('VALIDATION_FAILED', BAD);
const stale = (): LearnError => new LearnError('VERSION_CONFLICT', STALE);

interface AnnotationDbRow {
  id: string; item_id: string; type: AnnotationType; color: number; body_json: string; version: number; operation_id: string; origin_message_id: string | null;
  created_at: string; updated_at: string; deleted_at: string | null; anchor_id: string;
  a_id: string; locator_json: string; text_json: string | null; a_status: AnchorDbRow['status']; a_schema: number; img_w: number | null; img_h: number | null;
}
interface CardDbRow {
  id: string; item_id: string; kind: 'check'; question: string; answer: string; version: number; operation_id: string; origin_message_id: string | null;
  created_at: string; updated_at: string; deleted_at: string | null; anchor_id: string;
  a_id: string; locator_json: string; text_json: string | null; a_status: AnchorDbRow['status']; a_schema: number;
}

const ANNOTATION_SELECT = `SELECT n.id, n.item_id, n.type, n.color, n.body_json, n.version, n.operation_id, n.origin_message_id, n.created_at, n.updated_at, n.deleted_at, n.anchor_id,
  a.id AS a_id, a.locator_json, a.text_json, a.status AS a_status, a.schema_version AS a_schema, i.width AS img_w, i.height AS img_h
  FROM annotations n JOIN anchors a ON a.id = n.anchor_id LEFT JOIN annotation_images i ON i.annotation_id = n.id`;
const CARD_SELECT = `SELECT c.id, c.item_id, c.kind, c.question, c.answer, c.version, c.operation_id, c.origin_message_id, c.created_at, c.updated_at, c.deleted_at, c.anchor_id,
  a.id AS a_id, a.locator_json, a.text_json, a.status AS a_status, a.schema_version AS a_schema
  FROM cards c JOIN anchors a ON a.id = c.anchor_id`;

const anchorRow = (r: { a_id: string; locator_json: string; text_json: string | null; a_status: AnchorDbRow['status']; a_schema: number }): AnchorDbRow =>
  ({ id: r.a_id, locator_json: r.locator_json, text_json: r.text_json, status: r.a_status, schema_version: r.a_schema });

/** The stored row as a record, or undefined (warning with its id) when its anchor or body no longer fits its type. */
function toAnnotation(r: AnnotationDbRow): AnnotationRecord | undefined {
  const anchor = anchorOfRow(anchorRow(r))?.anchor;
  if (anchor) {
    let stored: unknown;
    try { stored = JSON.parse(r.body_json); } catch { stored = undefined; }
    const shaped = annotationShape(r.type, anchor, stored);
    if (shaped.ok) {
      return {
        id: r.id, itemId: r.item_id, type: r.type, color: r.color as AnnotationColor, anchorId: r.anchor_id, anchor, body: shaped.body, version: r.version,
        createdAt: r.created_at, updatedAt: r.updated_at, originMessageId: r.origin_message_id, image: r.img_w === null || r.img_h === null ? null : { width: r.img_w, height: r.img_h },
      } as AnnotationRecord;
    }
  }
  console.warn('ANNOTATION_INVALID', r.id);
  return undefined;
}

function toCard(r: CardDbRow): CardRecord | undefined {
  const anchor = anchorOfRow(anchorRow(r))?.anchor;
  if (!anchor) { console.warn('ANNOTATION_INVALID', r.id); return undefined; }
  return { id: r.id, itemId: r.item_id, kind: r.kind, anchorId: r.anchor_id, anchor, question: r.question, answer: r.answer, version: r.version,
    createdAt: r.created_at, updatedAt: r.updated_at, originMessageId: r.origin_message_id };
}

const SOURCE_REVISION_OF_ITEM = `SELECT 1 FROM source_revisions r JOIN item_assets ia ON ia.asset_id = r.asset_id AND ia.role = 'original' WHERE ia.item_id = ? AND r.id = ?`;

/**
 * Inside the caller's transaction: one annotation on an anchor of its own (N5), its body checked with its anchor, and its text row for the body
 * search. Both the renderer's create and an accepted proposal write here; the caller has checked the item, the type and the revision.
 */
export function writeAnnotationRow(db: Db, r: {
  id: string; itemId: string; type: AnnotationType; color: AnnotationColor; anchor: SourceAnchor; body: unknown; operationId: string; originMessageId: string | null; now: string;
}): void {
  if (!annotationColorSchema.safeParse(r.color).success) throw bad();
  const shaped = annotationShape(r.type, r.anchor, r.body);
  if (!shaped.ok) throw bad();
  const anchorId = insertAnchor(db, r.anchor).id;
  db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, origin_message_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`)
    .run(r.id, r.itemId, anchorId, r.type, r.color, JSON.stringify(shaped.body), r.operationId, r.originMessageId, r.now, r.now);
  const text = searchTextOf(r.type, shaped.body as AnnotationBodies[AnnotationType]);
  if (text !== null) db.prepare('INSERT INTO annotation_texts (annotation_id, text) VALUES (?, ?)').run(r.id, text);
}

/** A check question sits where its proposal pointed: on a page, or on one instant of a recording. */
function cardAnchorFits(anchor: SourceAnchor): boolean {
  if (anchor.kind === 'pdf') return anchor.precision === 'page';
  if (anchor.kind !== 'video' && anchor.kind !== 'audio') return false;
  return anchor.startMs === anchor.endMs && !('frame' in anchor && anchor.frame) && !('rect' in anchor && anchor.rect);
}

/** Inside the caller's transaction: one check question on an anchor of its own. Only accepting a proposal makes one (no create op — N40). */
export function writeCardRow(db: Db, c: { id: string; itemId: string; anchor: SourceAnchor; question: string; answer: string; operationId: string; originMessageId: string | null; now: string }): void {
  const parsed = sourceAnchor.safeParse(c.anchor);
  if (!parsed.success || !cardAnchorFits(parsed.data)) throw bad();
  const body = proposalBodySchema.check.safeParse({ question: c.question, answer: c.answer });
  if (!body.success) throw bad();
  const anchorId = insertAnchor(db, parsed.data).id;
  db.prepare(`INSERT INTO cards (id, item_id, anchor_id, kind, question, answer, origin_message_id, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'check', ?, ?, ?, 1, ?, ?, ?)`)
    .run(c.id, c.itemId, anchorId, body.data.question, body.data.answer, c.originMessageId, c.operationId, c.now, c.now);
}

/** Inside the caller's transaction, after its writes: more live annotations than an item may hold undo them all. */
export function checkAnnotationRoom(db: Db, itemId: string): void {
  if (count(db, 'SELECT COUNT(*) FROM annotations WHERE item_id = ? AND deleted_at IS NULL', itemId) > ANNOTATION_LIMITS.perItem) throw new LearnError('LIMIT_REACHED', FULL);
}

/** Annotations of one item: each on an anchor of its own, written in one transaction per batch (spec 7.3, 14.2). */
export class AnnotationsRepository {
  constructor(private readonly db: Db) {}

  list(itemId: string): AnnotationsList {
    const annotations = (this.db.prepare(`${ANNOTATION_SELECT} WHERE n.item_id = ? AND n.deleted_at IS NULL ORDER BY n.rowid`).all(itemId) as AnnotationDbRow[])
      .flatMap((r) => toAnnotation(r) ?? []);
    const cards = (this.db.prepare(`${CARD_SELECT} WHERE c.item_id = ? AND c.deleted_at IS NULL ORDER BY c.rowid`).all(itemId) as CardDbRow[])
      .flatMap((r) => toCard(r) ?? []);
    return { annotations, cards };
  }

  /** E2E hooks only: every row of the item, the deleted too, each with its operation id and the time it was deleted. */
  withDeleted(itemId: string): { annotations: Array<AnnotationRecord & { operationId: string; deletedAt: string | null }>; cards: Array<CardRecord & { operationId: string; deletedAt: string | null }> } {
    const annotations = (this.db.prepare(`${ANNOTATION_SELECT} WHERE n.item_id = ? ORDER BY n.rowid`).all(itemId) as AnnotationDbRow[])
      .flatMap((r) => { const rec = toAnnotation(r); return rec ? [{ ...rec, operationId: r.operation_id, deletedAt: r.deleted_at }] : []; });
    const cards = (this.db.prepare(`${CARD_SELECT} WHERE c.item_id = ? ORDER BY c.rowid`).all(itemId) as CardDbRow[])
      .flatMap((r) => { const rec = toCard(r); return rec ? [{ ...rec, operationId: r.operation_id, deletedAt: r.deleted_at }] : []; });
    return { annotations, cards };
  }

  /** The list in reading order, which is the order of the exported file (spec 12.2). */
  exportRows(itemId: string): AnnotationsList {
    const { annotations, cards } = this.list(itemId);
    return { annotations: sortReading(annotations), cards: sortReading(cards) };
  }

  image(annotationId: string): { bytes: Buffer; width: number; height: number } | null {
    const row = this.db.prepare('SELECT bytes, width, height FROM annotation_images WHERE annotation_id = ?').get(annotationId) as { bytes: Buffer; width: number; height: number } | undefined;
    return row ? { bytes: Buffer.from(row.bytes), width: row.width, height: row.height } : null;
  }

  /**
   * Removes the annotations and cards deleted before `before` (at most `limit`, annotations first), with their texts and pictures (cascade),
   * and the anchors nothing else points at; a proposal's link to one is cleared. One transaction; returns the rows removed, 0 once none is left.
   */
  sweepDeleted(before: string, limit = 10_000): number {
    return this.db.transaction((): number => {
      const pick = (table: 'annotations' | 'cards', max: number) =>
        this.db.prepare(`SELECT id, anchor_id AS anchorId FROM ${table} WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY deleted_at, rowid LIMIT ?`).all(before, max) as Array<{ id: string; anchorId: string }>;
      const notes = pick('annotations', limit);
      const cards = pick('cards', limit - notes.length);
      const drop = (table: 'annotations' | 'cards', rows: Array<{ id: string }>) => {
        const del = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
        for (const r of rows) del.run(r.id);
      };
      drop('annotations', notes);
      drop('cards', cards);
      sweepAnchors(this.db, [...notes, ...cards].map((r) => r.anchorId));
      return notes.length + cards.length;
    })();
  }

  apply(itemId: string, operationId: string, ops: readonly AnnotationOp[], now: string, images?: ReadonlyMap<string, CheckedFrameImage>): AnnotationsApplied {
    if (operationId.length < 1 || operationId.length > 64) throw bad();
    return this.db.transaction(() => {
      const touched: string[] = [];
      for (const op of ops) {
        const id = op.op === 'create' ? op.annotation.id : op.id;
        if (!touched.includes(id)) touched.push(id);
      }
      const versions = (): AnnotationsApplied => ({ versions: touched.map((id) => ({ id, version: this.versionOf(itemId, id) })) });

      // A resent batch writes nothing: every row it names already carries this call's operation id.
      if (touched.length > 0 && touched.every((id) => this.operationOf(itemId, id) === operationId)) return versions();

      const item = this.db.prepare('SELECT type, deleted_at FROM items WHERE id = ?').get(itemId) as { type: string; deleted_at: string | null } | undefined;
      if (!item) throw new LearnError('NOT_FOUND', '자료를 찾을 수 없습니다.');
      if (item.deleted_at !== null) throw bad();

      const createdHere = new Set<string>();
      let adds = false;
      let inkChanged = false;
      for (const op of ops) {
        if (op.op === 'create') {
          const done = this.create(itemId, item.type, operationId, op, now, images, createdHere);
          adds = true;
          inkChanged ||= op.annotation.type === 'ink' && done;
        } else if (op.op === 'update') {
          inkChanged ||= this.update(itemId, operationId, op, now) === 'ink';
        } else if (op.op === 'delete' || op.op === 'restore') {
          const type = this.toggle('annotations', itemId, operationId, op.id, op.expectedVersion, op.op === 'restore', now);
          if (op.op === 'restore') { adds = true; inkChanged ||= type === 'ink'; }
        } else {
          this.toggle('cards', itemId, operationId, op.id, op.expectedVersion, op.op === 'restoreCard', now);
        }
      }
      if (adds) checkAnnotationRoom(this.db, itemId);
      if (inkChanged && inkPoints(this.db, itemId) > ANNOTATION_LIMITS.inkPointsPerItem) throw new LearnError('LIMIT_REACHED', FULL);
      return versions();
    })();
  }

  private operationOf(itemId: string, id: string): string | undefined {
    const row = (this.db.prepare('SELECT operation_id FROM annotations WHERE id = ? AND item_id = ?').get(id, itemId)
      ?? this.db.prepare('SELECT operation_id FROM cards WHERE id = ? AND item_id = ?').get(id, itemId)) as { operation_id: string } | undefined;
    return row?.operation_id;
  }

  private versionOf(itemId: string, id: string): number {
    const row = (this.db.prepare('SELECT version FROM annotations WHERE id = ? AND item_id = ?').get(id, itemId)
      ?? this.db.prepare('SELECT version FROM cards WHERE id = ? AND item_id = ?').get(id, itemId)) as { version: number } | undefined;
    return row?.version ?? 0;
  }

  /** Returns whether it wrote a row (false: the row was already there from this very operation). */
  private create(
    itemId: string, itemType: string, operationId: string, op: Extract<AnnotationOp, { op: 'create' }>, now: string,
    images: ReadonlyMap<string, CheckedFrameImage> | undefined, createdHere: Set<string>,
  ): boolean {
    const { id, type, color } = op.annotation;
    if (createdHere.has(id)) throw bad();
    createdHere.add(id);
    const existing = this.db.prepare('SELECT item_id, operation_id FROM annotations WHERE id = ?').get(id) as { item_id: string; operation_id: string } | undefined;
    if (existing) {
      if (existing.item_id === itemId && existing.operation_id === operationId) return false;
      throw bad();
    }
    if (!Object.hasOwn(ITEM_TYPES_OF, type) || !(ITEM_TYPES_OF[type] as readonly string[]).includes(itemType)) throw bad();
    const parsed = sourceAnchor.safeParse(op.annotation.anchor);
    if (!parsed.success) throw bad();
    const anchor: SourceAnchor = parsed.data;
    if (!this.db.prepare(SOURCE_REVISION_OF_ITEM).get(itemId, anchor.revisionId)) throw bad();
    // The renderer makes no page notes in M9a; a note sits on a point of a page.
    if (type === 'note' && anchor.kind === 'pdf' && anchor.precision === 'page') throw bad();
    const image = type === 'frame' ? images?.get(id) : undefined;
    if (type === 'frame') {
      if (!image || image.bytes.length < 1 || image.bytes.length > IMAGE_MAX_BYTES || image.sha256.length !== 64
        || !(image.width >= 1 && image.width <= IMAGE_MAX_SIDE && image.height >= 1 && image.height <= IMAGE_MAX_SIDE)) throw bad();
    }
    writeAnnotationRow(this.db, { id, itemId, type, color, anchor, body: op.annotation.body, operationId, originMessageId: null, now });
    if (image) {
      this.db.prepare(`INSERT INTO annotation_images (annotation_id, mime, width, height, bytes, sha256, created_at) VALUES (?, 'image/jpeg', ?, ?, ?, ?, ?)`)
        .run(id, image.width, image.height, image.bytes, image.sha256, now);
    }
    return true;
  }

  /** Returns the row's type. The body is shaped with the stored row's type and anchor: an update carries no type. */
  private update(itemId: string, operationId: string, op: Extract<AnnotationOp, { op: 'update' }>, now: string): AnnotationType {
    const row = this.db.prepare(`${ANNOTATION_SELECT} WHERE n.id = ? AND n.item_id = ?`).get(op.id, itemId) as AnnotationDbRow | undefined;
    if (!row || row.version !== op.expectedVersion) throw stale();
    if (row.deleted_at !== null) throw bad();
    if (op.color === undefined && op.body === undefined) throw bad();
    if (op.color !== undefined && !annotationColorSchema.safeParse(op.color).success) throw bad();
    let bodyJson = row.body_json;
    if (op.body !== undefined) {
      const anchor = anchorOfRow(anchorRow(row))?.anchor;
      if (!anchor) throw bad();
      const shaped = annotationShape(row.type, anchor, op.body);
      if (!shaped.ok) throw bad();
      bodyJson = JSON.stringify(shaped.body);
      const text = searchTextOf(row.type, shaped.body as AnnotationBodies[AnnotationType]);
      const has = this.db.prepare('SELECT 1 FROM annotation_texts WHERE annotation_id = ?').get(row.id) !== undefined;
      if (text === null) {
        if (has) this.db.prepare('DELETE FROM annotation_texts WHERE annotation_id = ?').run(row.id);
      } else if (has) this.db.prepare('UPDATE annotation_texts SET text = ? WHERE annotation_id = ?').run(text, row.id);
      else this.db.prepare('INSERT INTO annotation_texts (annotation_id, text) VALUES (?, ?)').run(row.id, text);
    }
    this.db.prepare('UPDATE annotations SET color = ?, body_json = ?, version = version + 1, updated_at = ?, operation_id = ? WHERE id = ?')
      .run(op.color ?? row.color, bodyJson, now, operationId, row.id);
    return row.type;
  }

  /** Delete or restore one row of `table`; returns its type for annotations. */
  private toggle(table: 'annotations' | 'cards', itemId: string, operationId: string, id: string, expected: number, restore: boolean, now: string): string | undefined {
    const row = this.db.prepare(`SELECT version, deleted_at${table === 'annotations' ? ', type' : ''} FROM ${table} WHERE id = ? AND item_id = ?`).get(id, itemId) as
      { version: number; deleted_at: string | null; type?: string } | undefined;
    if (!row || row.version !== expected) throw stale();
    if ((row.deleted_at !== null) !== restore) throw bad();
    this.db.prepare(`UPDATE ${table} SET deleted_at = ?, version = version + 1, updated_at = ?, operation_id = ? WHERE id = ?`).run(restore ? null : now, now, operationId, id);
    return row.type;
  }
}

const count = (db: Db, sql: string, ...params: unknown[]): number => db.prepare(sql).pluck().get(...params) as number;

/** The points of every live pen stroke: its body holds x and y in one list. */
const inkPoints = (db: Db, itemId: string): number =>
  count(db, `SELECT COALESCE(SUM(json_array_length(body_json, '$.points')), 0) / 2 FROM annotations WHERE item_id = ? AND type = 'ink' AND deleted_at IS NULL`, itemId);
