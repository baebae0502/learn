import { z } from 'zod';
import {
  ERROR_CODES, IMAGE_LIMITS, LearnError, STOP_REASONS, SUBTITLE_LIMITS, TOOL_OUTCOMES, TUTOR_LIMITS, TUTOR_TOOLS, agentIdSchema, newId, pdfSpanAnchor, sentScopeSchema,
  type AgentId, type CueSpan, type ErrorCode, type ItemType, type MessageStatus, type MessageView, type PdfSpanAnchor, type PurgeVariant, type PassageView, type RecentSessions, type SessionMaterial, type SentScope,
  type SessionSummary, type SessionThread, type SourceChip, type StopReason, type TimeMedia, type ToolChip, type ToolOutcome, type TutorTool,
} from '@learn/domain';
import { AnchorsRepository, pageAnchorIn, timeAnchorIn } from './anchors-repository';
import type { Db } from './connection';

const ANSWER_COLUMN_MAX = 200_000;
/** The revision is one of this item's own: a source or an anchor never reaches across materials. */
const OWN_REVISION = `SELECT EXISTS (SELECT 1 FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = ? AND ia.role = 'original' AND r.id = ?)`;
const LABEL = z.string().min(1).max(32);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);

const beginTurnSchema = z.object({
  conversationId: z.uuid().nullable(),
  itemId: z.uuid(),
  revisionId: z.uuid(),
  agent: agentIdSchema,
  openedAt: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('page'), pageIndex: z.number().int().min(0) }).strict(),
    z.object({ kind: z.literal('time'), ms: z.number().int().min(0) }).strict(),
  ]),
  user: z.object({
    kind: z.enum(['question', 'reground']),
    text: z.string().min(1).max(TUTOR_LIMITS.questionChars),
    sent: sentScopeSchema,
    attached: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('span'), anchor: pdfSpanAnchor, quote: z.string().min(1).max(TUTOR_LIMITS.selectionChars), label: LABEL }).strict(),
      // main read only the image's header: here the size limits and the sha's form are checked again, not the sha against the bytes.
      z.object({
        kind: z.literal('frame'), atMs: z.number().int().min(0),
        decoded: z.object({ width: z.number().int().min(1).max(16_384), height: z.number().int().min(1).max(16_384) }).strict(),
        image: z.object({
          width: z.number().int().min(1).max(IMAGE_LIMITS.maxSide), height: z.number().int().min(1).max(IMAGE_LIMITS.maxSide),
          bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength >= 1 && b.byteLength <= IMAGE_LIMITS.maxBytes), sha256: SHA256,
        }).strict(),
        label: LABEL,
      }).strict(),
    ]).nullable(),
  }).strict(),
  now: z.string().min(1).max(64),
}).strict();
export type BeginTurnInput = z.input<typeof beginTurnSchema>;

const finishTurnSchema = z.object({
  status: z.enum(['complete', 'stopped', 'failed']),
  text: z.string().max(ANSWER_COLUMN_MAX),
  stopReason: z.enum(STOP_REASONS).nullable(),
  errorCode: z.enum(ERROR_CODES).nullable(),
  revisionId: z.uuid(),
  // No count of its own: a verified page is inside the document (checkCitations), and pages read again are free of the turn's budget.
  verified: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('page'), pageIndex: z.number().int().min(0), label: LABEL }).strict(),
    z.object({ kind: z.literal('time'), atMs: z.number().int().min(0), startMs: z.number().int().min(0), endMs: z.number().int().min(0), label: LABEL }).strict()
      .refine((t) => t.endMs >= t.startMs),
  ]))
    .refine((v) => new Set(v.flatMap((c) => (c.kind === 'page' ? [c.pageIndex] : []))).size === v.filter((c) => c.kind === 'page').length, { message: 'a page is cited once' })
    .refine((v) => new Set(v.flatMap((c) => (c.kind === 'time' ? [c.atMs] : []))).size === v.filter((c) => c.kind === 'time').length, { message: 'a time is cited once' }),
  anchorKind: z.enum(['video', 'audio']).optional(),
  agentVersion: z.string().max(64).nullable().optional(),
  model: z.string().max(128).nullable().optional(),
  inputTokens: z.number().int().min(0).nullable().optional(),
  outputTokens: z.number().int().min(0).nullable().optional(),
}).strict().refine((f) => f.anchorKind !== undefined || !f.verified.some((c) => c.kind === 'time'), { message: 'a time source needs its media kind' });
export type VerifiedSource = { kind: 'page'; pageIndex: number; label: string } | { kind: 'time'; atMs: number; startMs: number; endMs: number; label: string };
export interface FinishTurnInput {
  status: 'complete' | 'stopped' | 'failed'; text: string; stopReason: StopReason | null; errorCode: ErrorCode | null;
  revisionId: string; verified: VerifiedSource[];
  /** Required when a time source is verified: the item's kind (the anchor made is of it). */
  anchorKind?: TimeMedia;
  agentVersion?: string | null; model?: string | null; inputTokens?: number | null; outputTokens?: number | null;
}

const toolReadSchema = z.object({
  tool: z.enum(TUTOR_TOOLS),
  outcome: z.enum(TOOL_OUTCOMES),
  revisionId: z.uuid().nullable(),
  pageFrom: z.number().int().min(0).nullable(),
  pageTo: z.number().int().min(0).nullable(),
  msFrom: z.number().int().min(0).nullable(),
  msTo: z.number().int().min(0).nullable(),
  cueFrom: z.number().int().min(0).nullable(),
  cueTo: z.number().int().min(0).nullable(),
  trackSha256: SHA256.nullable(),
  duplicatePages: z.number().int().min(0),
  chars: z.number().int().min(0),
  errorCode: z.string().min(1).max(64).nullable(),
  ms: z.number().int().min(0),
}).strict()
  .refine((r) => (r.pageFrom === null) === (r.pageTo === null) && (r.pageFrom === null || r.pageTo! >= r.pageFrom), { message: 'a page range has both ends, in order' })
  .refine((r) => r.pageFrom === null || r.msFrom === null, { message: 'a page range and a time range do not come together' })
  .refine((r) => (r.msFrom === null) === (r.msTo === null) && (r.msFrom === null || r.msTo! > r.msFrom), { message: 'a time range has both ends, in order' })
  .refine((r) => (r.cueFrom === null) === (r.cueTo === null) && (r.cueFrom === null) === (r.trackSha256 === null)
    && (r.cueFrom === null || (r.msFrom !== null && r.cueTo! >= r.cueFrom && r.cueTo! - r.cueFrom < SUBTITLE_LIMITS.cues)), { message: 'a cue range has both ends, a track and a time range, within a track' });
export interface ToolReadInput {
  tool: TutorTool; outcome: ToolOutcome; revisionId: string | null; pageFrom: number | null; pageTo: number | null;
  msFrom: number | null; msTo: number | null; cueFrom: number | null; cueTo: number | null; trackSha256: string | null;
  duplicatePages: number; chars: number; errorCode: string | null; ms: number;
}
export interface StoredImage { mime: 'image/jpeg'; width: number; height: number; bytes: Buffer; sha256: string }
export type AttachedOf =
  | { kind: 'span'; anchor: PdfSpanAnchor; quote: string; label: string }
  | { kind: 'frame'; atMs: number; label: string; image: StoredImage };

const titleSchema = z.string().normalize('NFC').trim().min(1).max(TUTOR_LIMITS.sessionTitle).nullable();
const idSchema = z.string().min(1).max(64);
const timeSchema = z.string().min(1).max(64);
const purgeCountSchema = z.object({
  variant: z.enum(['items', 'collections', 'mixed', 'empty']),
  itemIds: z.array(z.string()).max(1_000_000),
}).strict();

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new LearnError('VALIDATION_FAILED', '세션 요청이 올바르지 않습니다.');
  return r.data;
}

interface SummaryRow {
  id: string; item_id: string; title: string | null; agent: AgentId; created_at: string; updated_at: string; first_text: string | null; agents: number;
}
interface MessageRow {
  id: string; conversation_id: string; seq: number; role: 'user' | 'tutor'; kind: MessageView['kind']; text: string; status: MessageStatus;
  stop_reason: StopReason | null; error_code: ErrorCode | null; agent: AgentId | null; sent_json: string | null; created_at: string;
}
interface SourceRow {
  message_id: string; role: 'cited' | 'attached'; page_index: number | null; at_ms: number | null; start_ms: number | null; label: string;
  quote_snapshot: string | null; anchor_id: string | null; revision_id: string | null;
}
interface ToolRow {
  message_id: string; seq: number; tool: TutorTool; outcome: ToolOutcome; revision_id: string | null; page_from: number | null; page_to: number | null;
  ms_from: number | null; ms_to: number | null; cue_from: number | null; cue_to: number | null; track_sha256: string | null; duplicate_pages: number; chars: number; error_code: string | null; ms: number;
}

const SUMMARY = `
SELECT c.id, c.item_id, c.title, c.agent, c.created_at, c.updated_at,
  (SELECT m.text FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user' ORDER BY m.seq LIMIT 1) AS first_text,
  (SELECT COUNT(DISTINCT m.agent) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'tutor') AS agents
FROM conversations c`;
/** A live session of an item that is not in the trash. */
const VISIBLE = `c.deleted_at IS NULL AND c.item_id IN (SELECT id FROM items WHERE deleted_at IS NULL)`;

function firstLine(text: string | null): string {
  const line = (text ?? '').split(/\r\n|\r|\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
  return line.slice(0, TUTOR_LIMITS.sessionTitle);
}

function toSummary(r: SummaryRow): SessionSummary {
  return {
    id: r.id, itemId: r.item_id, title: r.title ?? firstLine(r.first_text), renamed: r.title !== null, agent: r.agent,
    mixedAgents: r.agents > 1, createdAt: r.created_at, updatedAt: r.updated_at,
    // The materials table arrives with the repository's reads (schema v8); until then a session holds its home alone.
    materials: 1, materialTitles: [],
  };
}

function toToolChip(r: { tool: TutorTool; outcome: ToolOutcome; page_from: number | null; page_to: number | null; ms_from: number | null; ms_to: number | null; error_code: string | null }, withSelection: boolean): ToolChip {
  return { tool: r.tool, outcome: r.outcome, pageFrom: r.page_from, pageTo: r.page_to, msFrom: r.ms_from, msTo: r.ms_to, withSelection, errorCode: r.error_code, key: null, query: null, places: null };
}

/** A span anchor a passage made is kept while a message, a session's context or an annotation still points at it. */
const ANCHOR_IN_USE = `SELECT EXISTS (SELECT 1 FROM message_sources WHERE anchor_id = @id) OR EXISTS (SELECT 1 FROM conversation_context WHERE anchor_id = @id)
                       OR EXISTS (SELECT 1 FROM annotations WHERE anchor_id = @id)`;

/** Sessions (conversations), their messages, the pages answers cited and the passage a question carried, and every tool read (spec 6). */
export class ConversationsRepository {
  private readonly anchors: AnchorsRepository;

  constructor(private readonly db: Db) {
    this.anchors = new AnchorsRepository(db);
  }

  beginTurn(input: BeginTurnInput): BeginTurnResult {
    const i = parse(beginTurnSchema, input);
    const attached = i.user.attached;
    if (attached?.kind === 'span' && attached.anchor.revisionId !== i.revisionId) throw new LearnError('VALIDATION_FAILED', '붙인 선택이 이 자료의 것이 아닙니다.');
    return this.db.transaction((): BeginTurnResult => {
      const type = this.db.prepare('SELECT type FROM items WHERE id = ?').pluck().get(i.itemId) as string | undefined;
      // The item's kind decides which opening and which attachment make sense (a page of a recording, a frame of audio, are nothing).
      if (type === undefined) throw new LearnError('VALIDATION_FAILED', '이 자료의 세션이 아닙니다.');
      const timed = type === 'video' || type === 'audio';
      if (attached?.kind === 'frame' && type !== 'video') throw new LearnError('VALIDATION_FAILED', '화면을 붙일 수 없는 자료입니다.');
      if (attached?.kind === 'span' && type !== 'pdf') throw new LearnError('VALIDATION_FAILED', '선택을 붙일 수 없는 자료입니다.');
      if (this.db.prepare(OWN_REVISION).pluck().get(i.itemId, i.revisionId) !== 1) throw new LearnError('VALIDATION_FAILED', '이 자료의 판본이 아닙니다.');
      let conversationId = i.conversationId;
      const created = conversationId === null;
      if (conversationId === null) {
        if ((i.openedAt.kind === 'time') !== timed) throw new LearnError('VALIDATION_FAILED', '이 자료를 열 수 없는 위치입니다.');
        const ok = this.db.prepare(`SELECT EXISTS (SELECT 1 FROM items i JOIN item_assets ia ON ia.item_id = i.id AND ia.role = 'original'
                                                 JOIN source_revisions r ON r.asset_id = ia.asset_id
                                                 WHERE i.id = ? AND i.deleted_at IS NULL AND r.id = ?)`).pluck().get(i.itemId, i.revisionId) === 1;
        if (!ok) throw new LearnError('VALIDATION_FAILED', '이 자료의 세션이 아닙니다.');
        conversationId = newId();
        this.db.prepare(`INSERT INTO conversations (id, item_id, title, agent, agent_session_id, created_at, updated_at) VALUES (?, ?, NULL, ?, NULL, ?, ?)`)
          .run(conversationId, i.itemId, i.agent, i.now, i.now);
        const opened = i.openedAt.kind === 'page' ? pageAnchorIn(this.db, i.revisionId, i.openedAt.pageIndex) : timeAnchorIn(this.db, type as TimeMedia, i.revisionId, i.openedAt.ms, i.openedAt.ms);
        this.db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES (?, ?, 'opened_from', ?)`).run(conversationId, opened.id, i.now);
      } else {
        const row = this.db.prepare('SELECT item_id, deleted_at FROM conversations WHERE id = ?').get(conversationId) as { item_id: string; deleted_at: string | null } | undefined;
        if (!row || row.item_id !== i.itemId || row.deleted_at !== null) throw new LearnError('VALIDATION_FAILED', '이 자료의 세션이 아닙니다.');
      }
      const seq = (this.db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 FROM messages WHERE conversation_id = ?').pluck().get(conversationId) as number);
      const userMessageId = newId();
      const tutorMessageId = newId();
      const insert = this.db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, sent_json, created_at)
                                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      insert.run(userMessageId, conversationId, seq, 'user', i.user.kind, i.user.text, 'complete', null, JSON.stringify(i.user.sent), i.now);
      if (attached?.kind === 'span') {
        const { anchor, quote, label } = attached;
        const record = this.anchors.create(anchor);
        this.db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, label, quote_snapshot) VALUES (?, 'attached', 0, ?, ?, ?, ?)`)
          .run(userMessageId, record.id, anchor.pageIndex, label, quote);
      } else if (attached) {
        const { atMs, decoded, image, label } = attached;
        const record = this.anchors.create({ kind: 'video', revisionId: i.revisionId, startMs: atMs, endMs: atMs, frame: { atMs, width: decoded.width, height: decoded.height } });
        this.db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, at_ms, label, quote_snapshot) VALUES (?, 'attached', 0, ?, NULL, ?, ?, NULL)`)
          .run(userMessageId, record.id, atMs, label);
        this.db.prepare(`INSERT INTO message_images (message_id, ordinal, mime, width, height, bytes, sha256, created_at) VALUES (?, 0, 'image/jpeg', ?, ?, ?, ?, ?)`)
          .run(userMessageId, image.width, image.height, Buffer.from(image.bytes), image.sha256, i.now);
      }
      insert.run(tutorMessageId, conversationId, seq + 1, 'tutor', 'answer', '', 'streaming', i.agent, null, i.now);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(i.now, conversationId);
      return { conversationId, userMessageId, tutorMessageId, created };
    })();
  }

  retryTurn(failedTutorMessageId: string, agent: AgentId, now: string): { conversationId: string; userMessageId: string; tutorMessageId: string } {
    const id = parse(idSchema, failedTutorMessageId);
    const a = parse(agentIdSchema, agent);
    const at = parse(timeSchema, now);
    return this.db.transaction(() => {
      const row = this.db.prepare(`SELECT conversation_id, seq, role, status, error_code FROM messages WHERE id = ?`).get(id) as
        { conversation_id: string; seq: number; role: string; status: MessageStatus; error_code: string | null } | undefined;
      if (!row) throw new LearnError('NOT_FOUND', '답을 찾을 수 없습니다.');
      if (row.role !== 'tutor' || row.status !== 'failed' || row.error_code === 'AGENT_LOCKDOWN') throw new LearnError('VALIDATION_FAILED', '다시 보낼 수 없는 답입니다.');
      const owner = this.db.prepare(`SELECT c.deleted_at, i.deleted_at AS item_deleted FROM conversations c JOIN items i ON i.id = c.item_id WHERE c.id = ?`)
        .get(row.conversation_id) as { deleted_at: string | null; item_deleted: string | null } | undefined;
      if (!owner || owner.deleted_at !== null || owner.item_deleted !== null) throw new LearnError('VALIDATION_FAILED', '이 자료의 세션이 아닙니다.');
      const user = this.db.prepare(`SELECT id FROM messages WHERE conversation_id = ? AND seq = ? AND role = 'user'`).pluck().get(row.conversation_id, row.seq - 1) as string | undefined;
      if (user === undefined) throw new LearnError('NOT_FOUND', '질문을 찾을 수 없습니다.');
      // A failure during the answer stored the times it had verified; their anchors are its own unless another row still points at one.
      const spans = this.db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id
                                     WHERE s.message_id = ? AND s.role = 'cited' AND a.precision = 'span'`).pluck().all(id) as string[];
      this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
      this.sweepAnchors(spans);
      const tutorMessageId = newId();
      this.db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, ?, ?, 'tutor', 'answer', '', 'streaming', ?, ?)`)
        .run(tutorMessageId, row.conversation_id, row.seq, a, at);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(at, row.conversation_id);
      return { conversationId: row.conversation_id, userMessageId: user, tutorMessageId };
    })();
  }

  setAgentSession(conversationId: string, agent: AgentId, agentSessionId: string | null, now: string): void {
    const a = parse(agentIdSchema, agent);
    const session = parse(z.string().min(1).max(256).nullable(), agentSessionId);
    const r = this.db.prepare('UPDATE conversations SET agent = ?, agent_session_id = ?, updated_at = ? WHERE id = ?').run(a, session, parse(timeSchema, now), parse(idSchema, conversationId));
    if (r.changes === 0) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
  }

  setSent(userMessageId: string, sent: SentScope): void {
    const s = parse(sentScopeSchema, sent);
    const r = this.db.prepare(`UPDATE messages SET sent_json = ? WHERE id = ? AND role = 'user'`).run(JSON.stringify(s), parse(idSchema, userMessageId));
    if (r.changes === 0) throw new LearnError('NOT_FOUND', '질문을 찾을 수 없습니다.');
  }

  attachedOf(userMessageId: string): AttachedOf | null {
    const id = parse(idSchema, userMessageId);
    const row = this.db.prepare(`SELECT anchor_id, quote_snapshot, label, at_ms FROM message_sources WHERE message_id = ? AND role = 'attached' AND ordinal = 0`)
      .get(id) as { anchor_id: string | null; quote_snapshot: string | null; label: string; at_ms: number | null } | undefined;
    if (!row) return null;
    if (row.at_ms !== null) {
      const image = this.messageImage(id);
      return image && { kind: 'frame', atMs: row.at_ms, label: row.label, image };
    }
    if (row.anchor_id === null || row.quote_snapshot === null) return null;
    const record = this.anchors.get(row.anchor_id);
    const parsed = record ? pdfSpanAnchor.safeParse(record.anchor) : undefined;
    return parsed?.success ? { kind: 'span', anchor: parsed.data, quote: row.quote_snapshot, label: row.label } : null;
  }

  messageImage(messageId: string): StoredImage | null {
    const r = this.db.prepare('SELECT mime, width, height, bytes, sha256 FROM message_images WHERE message_id = ? AND ordinal = 0').get(parse(idSchema, messageId)) as
      { mime: 'image/jpeg'; width: number; height: number; bytes: Buffer; sha256: string } | undefined;
    return r ?? null;
  }

  /** The image of a message of a session the list shows (the same rule as the thread: not deleted, its item not in the trash). */
  visibleMessageImage(messageId: string): StoredImage | null {
    const id = parse(idSchema, messageId);
    const visible = this.db.prepare(`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? AND ${VISIBLE}`).get(id);
    return visible ? this.messageImage(id) : null;
  }

  /** The cues read_transcript returned in this answer's turn (ok, limited, duplicate), each once, by start (spec 7.8). */
  returnedCues(tutorMessageId: string): CueSpan[] {
    // Nothing bounds how often a turn reads the same window again, so the reads' ranges are joined first: each cue is fetched once,
    // and the result is at most the tracks' cues, however many reads listed them.
    const ranges = this.db.prepare(`SELECT DISTINCT track_sha256 AS sha, cue_from AS cueFrom, cue_to AS cueTo FROM tool_reads
                                    WHERE message_id = ? AND tool = 'read_transcript' AND outcome IN ('ok', 'limited', 'duplicate') AND track_sha256 IS NOT NULL
                                    ORDER BY sha, cueFrom, cueTo`).all(parse(idSchema, tutorMessageId)) as Array<{ sha: string; cueFrom: number; cueTo: number }>;
    const joined: typeof ranges = [];
    for (const r of ranges) {
      const last = joined.at(-1);
      if (last !== undefined && last.sha === r.sha && r.cueFrom <= last.cueTo + 1) last.cueTo = Math.max(last.cueTo, r.cueTo);
      else joined.push({ ...r });
    }
    const cues = this.db.prepare('SELECT start_ms, end_ms FROM cue_texts WHERE sha256 = ? AND cue_index BETWEEN ? AND ?');
    return joined
      .flatMap((r) => (cues.all(r.sha, r.cueFrom, r.cueTo) as Array<{ start_ms: number; end_ms: number }>).map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })))
      .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  }

  /** The partial answer, while it comes. The session's time is left alone: it moves at a turn's start and end only. */
  saveText(tutorMessageId: string, text: string): void {
    const t = parse(z.string().max(ANSWER_COLUMN_MAX), text);
    const r = this.db.prepare(`UPDATE messages SET text = ? WHERE id = ? AND role = 'tutor' AND status = 'streaming'`).run(t, parse(idSchema, tutorMessageId));
    if (r.changes === 0) throw new LearnError('NOT_FOUND', '받는 중인 답을 찾을 수 없습니다.');
  }

  finishTurn(tutorMessageId: string, finish: FinishTurnInput, now: string): SourceChip[] {
    const f = parse(finishTurnSchema, finish);
    const at = parse(timeSchema, now);
    const id = parse(idSchema, tutorMessageId);
    return this.db.transaction((): SourceChip[] => {
      const row = this.db.prepare(`SELECT conversation_id, status FROM messages WHERE id = ? AND role = 'tutor'`).get(id) as { conversation_id: string; status: MessageStatus } | undefined;
      if (!row) throw new LearnError('NOT_FOUND', '답을 찾을 수 없습니다.');
      if (row.status !== 'streaming') throw new LearnError('VALIDATION_FAILED', '이미 끝난 답입니다.');
      if (f.verified.length > 0) {
        const item = this.db.prepare('SELECT i.id, i.type FROM conversations c JOIN items i ON i.id = c.item_id WHERE c.id = ?').get(row.conversation_id) as { id: string; type: string };
        if (this.db.prepare(OWN_REVISION).pluck().get(item.id, f.revisionId) !== 1) throw new LearnError('VALIDATION_FAILED', '이 자료의 판본이 아닙니다.');
        const kinds = f.verified.some((c) => c.kind === 'time') ? (f.verified.some((c) => c.kind === 'page') ? 'both' : 'time') : 'page';
        if (kinds === 'both' || (kinds === 'time') !== (item.type === 'video' || item.type === 'audio') || (kinds === 'time' && f.anchorKind !== item.type)) {
          throw new LearnError('VALIDATION_FAILED', '이 자료에 맞지 않는 출처입니다.');
        }
      }
      const insert = this.db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, at_ms, label) VALUES (?, 'cited', ?, ?, ?, ?, ?)`);
      const chips = f.verified.map((cite, ordinal): SourceChip => {
        if (cite.kind === 'page') {
          const anchor = pageAnchorIn(this.db, f.revisionId, cite.pageIndex);
          insert.run(id, ordinal, anchor.id, cite.pageIndex, null, cite.label);
          return { pageIndex: cite.pageIndex, atMs: null, startMs: null, frame: false, label: cite.label, anchorId: anchor.id, revisionId: f.revisionId, quote: null, key: 'A', para: null, paragraph: null };
        }
        const anchor = timeAnchorIn(this.db, f.anchorKind!, f.revisionId, cite.startMs, cite.endMs);
        insert.run(id, ordinal, anchor.id, null, cite.atMs, cite.label);
        return { pageIndex: null, atMs: cite.atMs, startMs: cite.startMs, frame: false, label: cite.label, anchorId: anchor.id, revisionId: f.revisionId, quote: null, key: 'A', para: null, paragraph: null };
      });
      this.db.prepare(`UPDATE messages SET status = ?, text = ?, stop_reason = ?, error_code = ?, completed_at = ?, agent_version = ?, model = ?, input_tokens = ?, output_tokens = ? WHERE id = ?`)
        .run(f.status, f.text, f.stopReason, f.errorCode, at, f.agentVersion ?? null, f.model ?? null, f.inputTokens ?? null, f.outputTokens ?? null, id);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(at, row.conversation_id);
      return chips;
    })();
  }

  dropBeforeAnswer(userMessageId: string, tutorMessageId: string): { conversationDeleted: boolean } {
    const userId = parse(idSchema, userMessageId);
    const tutorId = parse(idSchema, tutorMessageId);
    return this.db.transaction(() => {
      const user = this.db.prepare(`SELECT conversation_id, seq FROM messages WHERE id = ? AND role = 'user'`).get(userId) as { conversation_id: string; seq: number } | undefined;
      const tutor = this.db.prepare(`SELECT conversation_id, seq, status FROM messages WHERE id = ? AND role = 'tutor'`).get(tutorId) as { conversation_id: string; seq: number; status: MessageStatus } | undefined;
      if (!user || !tutor || user.conversation_id !== tutor.conversation_id) throw new LearnError('NOT_FOUND', '지울 메시지를 찾을 수 없습니다.');
      if (tutor.status !== 'streaming' || user.seq !== tutor.seq - 1) throw new LearnError('VALIDATION_FAILED', '지울 수 없는 메시지입니다.');
      const spans = this.db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id
                                     WHERE s.message_id = ? AND s.role = 'attached' AND a.precision = 'span'`).pluck().all(userId) as string[];
      this.db.prepare('DELETE FROM messages WHERE id IN (?, ?)').run(userId, tutorId);
      this.sweepAnchors(spans);
      const left = this.db.prepare(`SELECT COUNT(*) FROM messages WHERE conversation_id = ? AND role = 'user'`).pluck().get(user.conversation_id) as number;
      if (left > 0) return { conversationDeleted: false };
      // The opening anchor of a session made now is the question's own: a time anchor no one else points at would stay for good.
      const opened = this.db.prepare(`SELECT c.anchor_id FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND a.precision = 'span'`)
        .pluck().all(user.conversation_id) as string[];
      this.db.prepare('DELETE FROM conversations WHERE id = ?').run(user.conversation_id);
      this.sweepAnchors(opened);
      return { conversationDeleted: true };
    })();
  }

  private sweepAnchors(ids: readonly string[]): void {
    const used = this.db.prepare(ANCHOR_IN_USE).pluck();
    const del = this.db.prepare('DELETE FROM anchors WHERE id = ?');
    for (const id of ids) if (!used.get({ id })) del.run(id);
  }

  addToolRead(tutorMessageId: string, read: ToolReadInput, now: string): ToolChip {
    const r = parse(toolReadSchema, read);
    const at = parse(timeSchema, now);
    const id = parse(idSchema, tutorMessageId);
    return this.db.transaction((): ToolChip => {
      const row = this.db.prepare(`SELECT conversation_id, seq FROM messages WHERE id = ? AND role = 'tutor'`).get(id) as { conversation_id: string; seq: number } | undefined;
      if (!row) throw new LearnError('NOT_FOUND', '답을 찾을 수 없습니다.');
      const seq = this.db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 FROM tool_reads WHERE message_id = ?').pluck().get(id) as number;
      this.db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, duplicate_pages, chars, error_code, ms, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, seq, r.tool, r.outcome, r.revisionId, r.pageFrom, r.pageTo, r.msFrom, r.msTo, r.cueFrom, r.cueTo, r.trackSha256, r.duplicatePages, r.chars, r.errorCode, r.ms, at);
      const withSelection = this.db.prepare(`SELECT EXISTS (SELECT 1 FROM messages u JOIN message_sources s ON s.message_id = u.id AND s.role = 'attached' AND s.at_ms IS NULL
                                                           WHERE u.conversation_id = ? AND u.seq = ? AND u.role = 'user')`).pluck().get(row.conversation_id, row.seq - 1) === 1;
      return toToolChip({ tool: r.tool, outcome: r.outcome, page_from: r.pageFrom, page_to: r.pageTo, ms_from: r.msFrom, ms_to: r.msTo, error_code: r.errorCode }, withSelection);
    })();
  }

  toolReads(tutorMessageId: string): Array<ToolReadInput & { seq: number }> {
    return (this.db.prepare(`SELECT message_id, seq, tool, outcome, revision_id, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, duplicate_pages, chars, error_code, ms FROM tool_reads WHERE message_id = ? ORDER BY seq`)
      .all(parse(idSchema, tutorMessageId)) as ToolRow[]).map((r) => ({
      seq: r.seq, tool: r.tool, outcome: r.outcome, revisionId: r.revision_id, pageFrom: r.page_from, pageTo: r.page_to,
      msFrom: r.ms_from, msTo: r.ms_to, cueFrom: r.cue_from, cueTo: r.cue_to, trackSha256: r.track_sha256, duplicatePages: r.duplicate_pages, chars: r.chars, errorCode: r.error_code, ms: r.ms,
    }));
  }

  replayTurns(conversationId: string, beforeSeq: number): Array<{ question: string; answer: string; frameLabel: string | null }> {
    return this.db.prepare(`SELECT u.text AS question, t.text AS answer, f.label AS frameLabel FROM messages u
                            JOIN messages t ON t.conversation_id = u.conversation_id AND t.seq = u.seq + 1 AND t.role = 'tutor' AND t.status IN ('complete', 'stopped')
                            LEFT JOIN message_sources f ON f.message_id = u.id AND f.role = 'attached' AND f.at_ms IS NOT NULL
                            WHERE u.conversation_id = ? AND u.role = 'user' AND t.seq < ? ORDER BY u.seq`)
      .all(parse(idSchema, conversationId), parse(z.number().int(), beforeSeq)) as Array<{ question: string; answer: string; frameLabel: string | null }>;
  }

  conversation(conversationId: string): { id: string; itemId: string; agent: AgentId; agentSessionId: string | null; deleted: boolean; itemTrashed: boolean } | undefined {
    const r = this.db.prepare(`SELECT c.id, c.item_id, c.agent, c.agent_session_id, c.deleted_at, i.deleted_at AS item_deleted FROM conversations c JOIN items i ON i.id = c.item_id WHERE c.id = ?`)
      .get(parse(idSchema, conversationId)) as { id: string; item_id: string; agent: AgentId; agent_session_id: string | null; deleted_at: string | null; item_deleted: string | null } | undefined;
    return r && { id: r.id, itemId: r.item_id, agent: r.agent, agentSessionId: r.agent_session_id, deleted: r.deleted_at !== null, itemTrashed: r.item_deleted !== null };
  }

  message(messageId: string): { id: string; conversationId: string; seq: number; role: 'user' | 'tutor'; kind: MessageView['kind']; status: MessageStatus; errorCode: string | null; text: string } | undefined {
    const r = this.db.prepare('SELECT id, conversation_id, seq, role, kind, status, error_code, text FROM messages WHERE id = ?').get(parse(idSchema, messageId)) as
      { id: string; conversation_id: string; seq: number; role: 'user' | 'tutor'; kind: MessageView['kind']; status: MessageStatus; error_code: string | null; text: string } | undefined;
    return r && { id: r.id, conversationId: r.conversation_id, seq: r.seq, role: r.role, kind: r.kind, status: r.status, errorCode: r.error_code, text: r.text };
  }

  list(itemId: string): SessionSummary[] {
    return (this.db.prepare(`${SUMMARY} WHERE c.item_id = ? AND ${VISIBLE} ORDER BY c.updated_at DESC, c.rowid DESC`).all(parse(idSchema, itemId)) as SummaryRow[]).map(toSummary);
  }

  recent(items = 5, perItem = 3): RecentSessions {
    const itemRows = this.db.prepare(`SELECT i.id, i.title, i.type FROM items i JOIN
        (SELECT c.item_id, MAX(c.updated_at) AS last FROM conversations c WHERE ${VISIBLE} GROUP BY c.item_id) l ON l.item_id = i.id
      ORDER BY l.last DESC, i.rowid DESC LIMIT ?`).all(items) as Array<{ id: string; title: string; type: ItemType }>;
    const sessions = this.db.prepare(`${SUMMARY} WHERE c.item_id = ? AND c.deleted_at IS NULL ORDER BY c.updated_at DESC, c.rowid DESC LIMIT ?`);
    return { groups: itemRows.map((item) => ({ item, sessions: (sessions.all(item.id, perItem) as SummaryRow[]).map(toSummary) })) };
  }

  thread(conversationId: string): SessionThread {
    const id = parse(idSchema, conversationId);
    const summary = this.db.prepare(`${SUMMARY} WHERE c.id = ? AND ${VISIBLE}`).get(id) as SummaryRow | undefined;
    if (!summary) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
    const item = this.db.prepare('SELECT id, title FROM items WHERE id = ?').get(summary.item_id) as { id: string; title: string };
    const rows = this.db.prepare(`SELECT id, conversation_id, seq, role, kind, text, status, stop_reason, error_code, agent, sent_json, created_at FROM messages WHERE conversation_id = ? ORDER BY seq`).all(id) as MessageRow[];
    const sources = new Map<string, SourceRow[]>();
    for (const s of this.db.prepare(`SELECT s.message_id, s.role, s.page_index, s.at_ms, json_extract(a.locator_json, '$.startMs') AS start_ms, s.label, s.quote_snapshot, s.anchor_id, a.revision_id
                                     FROM message_sources s JOIN messages m ON m.id = s.message_id LEFT JOIN anchors a ON a.id = s.anchor_id
                                     WHERE m.conversation_id = ? ORDER BY s.message_id, s.role, s.ordinal`).all(id) as SourceRow[]) {
      const list = sources.get(s.message_id);
      if (list) list.push(s);
      else sources.set(s.message_id, [s]);
    }
    const tools = new Map<string, ToolRow[]>();
    for (const t of this.db.prepare(`SELECT t.message_id, t.seq, t.tool, t.outcome, t.revision_id, t.page_from, t.page_to, t.ms_from, t.ms_to, t.duplicate_pages, t.chars, t.error_code, t.ms
                                     FROM tool_reads t JOIN messages m ON m.id = t.message_id WHERE m.conversation_id = ? ORDER BY t.message_id, t.seq`).all(id) as ToolRow[]) {
      const list = tools.get(t.message_id);
      if (list) list.push(t);
      else tools.set(t.message_id, [t]);
    }
    const chip = (s: SourceRow): SourceChip => ({ pageIndex: s.page_index, atMs: s.at_ms, startMs: s.role === 'cited' ? s.start_ms : null, frame: s.role === 'attached' && s.at_ms !== null, label: s.label, anchorId: s.anchor_id, revisionId: s.revision_id, quote: s.quote_snapshot, key: 'A', para: null, paragraph: null });
    const passage = (s: SourceRow): PassageView => ({
      ordinal: 0, kind: s.at_ms !== null ? 'frame' : 'text', key: 'A', label: s.label, quote: s.quote_snapshot, question: null, anchorId: s.anchor_id, revisionId: s.revision_id,
      pageIndex: s.page_index, atMs: s.at_ms, startMs: null, image: null,
    });
    const attachedBySeq = new Map(rows.map((m) => [m.seq, (sources.get(m.id) ?? []).some((s) => s.role === 'attached' && s.at_ms === null)] as const));
    const messages = rows.map((m): MessageView => {
      const own = sources.get(m.id) ?? [];
      const attached = own.find((s) => s.role === 'attached');
      return {
        id: m.id, seq: m.seq, role: m.role, kind: m.kind, text: m.text, status: m.status, stopReason: m.stop_reason, errorCode: m.error_code, agent: m.agent, createdAt: m.created_at,
        attached: attached ? chip(attached) : null,
        passages: attached ? [passage(attached)] : [],
        sources: own.filter((s) => s.role === 'cited').map(chip),
        tools: (tools.get(m.id) ?? []).map((t) => toToolChip(t, attachedBySeq.get(m.seq - 1) === true)),
        sent: m.sent_json === null ? null : (JSON.parse(m.sent_json) as SentScope),
        unverified: null,
      };
    });
    const home = this.db.prepare(`SELECT i.type, (SELECT r.id FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = i.id AND ia.role = 'original' ORDER BY r.rowid DESC LIMIT 1) AS revision_id
                                  FROM items i WHERE i.id = ?`).get(item.id) as { type: ItemType; revision_id: string | null };
    const materials: SessionMaterial[] = [{
      key: 'A', itemId: item.id, title: item.title, type: home.type === 'pdf' || home.type === 'video' || home.type === 'audio' ? home.type : null,
      revisionId: home.revision_id, state: 'active', home: true, addedAt: summary.created_at,
    }];
    return { session: toSummary(summary), item, materials, messages };
  }

  /** The name alone: a rename is no talk, so the session keeps its last turn's time and its place in the lists. */
  rename(conversationId: string, title: string | null): SessionSummary {
    const t = parse(titleSchema, title);
    const id = parse(idSchema, conversationId);
    return this.db.transaction(() => {
      const r = this.db.prepare('UPDATE conversations SET title = ? WHERE id = ? AND deleted_at IS NULL').run(t, id);
      if (r.changes === 0) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
      return toSummary(this.db.prepare(`${SUMMARY} WHERE c.id = ?`).get(id) as SummaryRow);
    })();
  }

  remove(conversationId: string, now: string): void {
    const r = this.db.prepare('UPDATE conversations SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(parse(timeSchema, now), parse(idSchema, conversationId));
    if (r.changes === 0) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
  }

  restore(conversationId: string): void {
    const r = this.db.prepare('UPDATE conversations SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').run(parse(idSchema, conversationId));
    if (r.changes === 0) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
  }

  repairAtStartup(now: string, runStartedAt: string): { interrupted: number; purged: string[] } {
    const at = parse(timeSchema, now);
    const started = parse(timeSchema, runStartedAt);
    return this.db.transaction(() => {
      const interrupted = this.db.prepare(`UPDATE messages SET status = 'failed', stop_reason = 'interrupted', error_code = NULL, completed_at = ? WHERE status = 'streaming'`).run(at).changes;
      const purged = this.db.prepare('SELECT id FROM conversations WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY rowid').pluck().all(started) as string[];
      const spans = this.db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id JOIN messages m ON m.id = s.message_id
                                     WHERE m.conversation_id = ? AND a.precision = 'span'
                                     UNION SELECT c.anchor_id FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND a.precision = 'span'`).pluck();
      const del = this.db.prepare('DELETE FROM conversations WHERE id = ?');
      const swept: string[] = [];
      for (const id of purged) { swept.push(...(spans.all(id, id) as string[])); del.run(id); }
      this.sweepAnchors(swept);
      return { interrupted, purged };
    })();
  }

  purgeCount(input: { variant: PurgeVariant; itemIds: readonly string[] }): { sessions: number; items: number } {
    const i = parse(purgeCountSchema, input);
    if (i.variant === 'collections') return { sessions: 0, items: 0 };
    const items = i.variant === 'empty' ? `SELECT id FROM items WHERE deleted_at IS NOT NULL` : `SELECT value FROM json_each(?)`;
    const stmt = this.db.prepare(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT item_id) AS items FROM conversations WHERE deleted_at IS NULL AND item_id IN (${items})`);
    return (i.variant === 'empty' ? stmt.get() : stmt.get(JSON.stringify(i.itemIds))) as { sessions: number; items: number };
  }
}

export interface BeginTurnResult { conversationId: string; userMessageId: string; tutorMessageId: string; created: boolean }
