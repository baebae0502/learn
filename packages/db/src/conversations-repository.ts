import { z } from 'zod';
import {
  ERROR_CODES, IMAGE_LIMITS, LearnError, STOP_REASONS, SUBTITLE_LIMITS, TOOL_OUTCOMES, TUTOR_LIMITS, TUTOR_TOOLS, agentIdSchema, countsTowardLimit, likePattern, materialKeySchema, materialState, newId, nextMaterialKey,
  passageQuestionSchema, pdfRegionAnchor, pdfSpanAnchor, sentScopeSchema, storedCiteKey, videoAnchor,
  type AgentId, type CueSpan, type ErrorCode, type ItemType, type MaterialKey, type MessageStatus, type MessageView, type PassageKind, type PassageView, type PdfRegionAnchor, type PdfSpanAnchor,
  type ProposalView, type PurgeVariant, type ReadUnits, type RecentSessions, type SentScope, type SessionHit, type SessionMaterial, type SessionSummary, type SessionThread, type SourceChip, type StopReason,
  type TimeMedia, type ToolChip, type ToolOutcome, type TutorTool,
} from '@learn/domain';
import { AnchorsRepository, pageAnchorIn, timeAnchorIn } from './anchors-repository';
import { attachedAnchorsOf, proposalSpanAnchorsOf, sweepAnchors } from './anchor-sweep';
import { paragraphOfChunk } from './chunk-paragraph';
import type { Db } from './connection';
import { addProposal, decideProposal, proposalsOf, type AddProposalInput, type AddProposalResult, type DecideDeps, type DecideInput, type Decided } from './proposals';

const ANSWER_COLUMN_MAX = 200_000;
/** The revision is one of this item's own: a source or an anchor never reaches across materials. */
export const OWN_REVISION = `SELECT EXISTS (SELECT 1 FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = ? AND ia.role = 'original' AND r.id = ?)`;
/** The revision of an item's original file: one asset has one revision, so two items share it exactly when they share the file. */
const ORIGINAL_REVISION = `SELECT r.id FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = ? AND ia.role = 'original' ORDER BY r.rowid DESC LIMIT 1`;
const LABEL = z.string().min(1).max(32);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const MEDIA = z.enum(['video', 'audio']);
const TITLE_SNAPSHOT = `substr(COALESCE(NULLIF(i.title, ''), '–'), 1, 500)`;
/** What a session may hold: documents and recordings (spec 5.2). */
const SESSION_TYPES: readonly string[] = ['pdf', 'video', 'audio'];

const NO_ROOM = '이 세션에는 자료를 더 더할 수 없습니다.';

// main read only the image's header: here the size limits and the sha's form are checked again, not the sha against the bytes.
const imageSchema = z.object({
  width: z.number().int().min(1).max(IMAGE_LIMITS.maxSide), height: z.number().int().min(1).max(IMAGE_LIMITS.maxSide),
  bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength >= 1 && b.byteLength <= IMAGE_LIMITS.maxBytes), sha256: SHA256,
}).strict();
const questionSchema = passageQuestionSchema.nullable();
const quoteSchema = z.string().min(1).max(TUTOR_LIMITS.passageChars);

const passageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), key: materialKeySchema, revisionId: z.uuid(), anchor: pdfSpanAnchor, quote: quoteSchema, label: LABEL, question: questionSchema }).strict(),
  z.object({
    kind: z.literal('cues'), key: materialKeySchema, revisionId: z.uuid(), media: MEDIA, startMs: z.number().int().min(0), endMs: z.number().int().min(0),
    quote: quoteSchema, label: LABEL, question: questionSchema,
  }).strict().refine((p) => p.endMs >= p.startMs),
  z.object({ kind: z.literal('region'), key: materialKeySchema, revisionId: z.uuid(), anchor: pdfRegionAnchor, quote: quoteSchema.nullable(), label: LABEL, question: questionSchema, image: imageSchema }).strict(),
  z.object({
    kind: z.literal('frame'), key: materialKeySchema, revisionId: z.uuid(), atMs: z.number().int().min(0),
    decoded: z.object({ width: z.number().int().min(1).max(16_384), height: z.number().int().min(1).max(16_384) }).strict(), label: LABEL, question: questionSchema, image: imageSchema,
  }).strict(),
]);
export interface StoredImageInput { width: number; height: number; bytes: Uint8Array; sha256: string }
/** One passage a question carries; spelled out because the schema's refinements do not reach its input type. */
export type PassageRecord =
  | { kind: 'text'; key: MaterialKey; revisionId: string; anchor: PdfSpanAnchor; quote: string; label: string; question: string | null }
  | { kind: 'cues'; key: MaterialKey; revisionId: string; media: TimeMedia; startMs: number; endMs: number; quote: string; label: string; question: string | null }
  | { kind: 'region'; key: MaterialKey; revisionId: string; anchor: PdfRegionAnchor; quote: string | null; label: string; question: string | null; image: StoredImageInput }
  | { kind: 'frame'; key: MaterialKey; revisionId: string; atMs: number; decoded: { width: number; height: number }; label: string; question: string | null; image: StoredImageInput };

const beginTurnSchema = z.object({
  conversationId: z.uuid().nullable(),
  itemId: z.uuid(),
  revisionId: z.uuid(),
  agent: agentIdSchema,
  openedAt: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('page'), pageIndex: z.number().int().min(0) }).strict(),
    z.object({ kind: z.literal('time'), ms: z.number().int().min(0) }).strict(),
  ]),
  /** The pending materials of a new session (the keys B… in order); the title is what the picker showed, the stored one is read from the item. */
  materials: z.array(z.object({ itemId: z.uuid(), title: z.string().max(1000) }).strict()).max(TUTOR_LIMITS.materialsPerSession - 1).default([]),
  user: z.object({
    kind: z.enum(['question', 'reground']),
    text: z.string().max(TUTOR_LIMITS.questionChars),
    sent: sentScopeSchema,
    passages: z.array(passageSchema).max(TUTOR_LIMITS.passagesPerQuestion),
  }).strict()
    .refine((u) => u.passages.filter((p) => p.kind === 'region' || p.kind === 'frame').length <= TUTOR_LIMITS.imagesPerQuestion, { message: 'a question carries four pictures at most' })
    .refine((u) => u.text.trim() !== '' || u.passages.some((p) => p.question !== null), { message: 'an empty text needs a passage with a question' }),
  now: z.string().min(1).max(64),
}).strict().refine((i) => i.conversationId === null || i.materials.length === 0, { message: 'a session\'s materials are added by addMaterial' });
type BeginTurnShape = z.input<typeof beginTurnSchema>;
export type BeginTurnInput = Omit<BeginTurnShape, 'user'> & { user: Omit<BeginTurnShape['user'], 'passages'> & { passages: PassageRecord[] } };

const verifiedSchema = z.array(z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('page'), key: materialKeySchema, revisionId: z.uuid(), pageIndex: z.number().int().min(0), para: z.number().int().min(0).max(399).nullable(),
    chunkId: z.number().int().min(1).nullable(), label: LABEL,
  }).strict().refine((c) => c.para !== null || c.chunkId === null),
  z.object({
    kind: z.literal('time'), key: materialKeySchema, revisionId: z.uuid(), media: MEDIA, atMs: z.number().int().min(0), startMs: z.number().int().min(0), endMs: z.number().int().min(0), label: LABEL,
  }).strict().refine((t) => t.endMs >= t.startMs),
])).refine((v) => new Set(v.map(unitOf)).size === v.length, { message: 'a page, a paragraph or a time is cited once' });
function unitOf(c: { kind: 'page'; key: MaterialKey; pageIndex: number; para: number | null } | { kind: 'time'; key: MaterialKey; atMs: number }): string {
  return storedCiteKey(c.kind === 'page' ? { key: c.key, kind: 'page', pageIndex: c.pageIndex, para: c.para } : { key: c.key, kind: 'time', atMs: c.atMs });
}

const finishTurnSchema = z.object({
  status: z.enum(['complete', 'stopped', 'failed']),
  text: z.string().max(ANSWER_COLUMN_MAX),
  stopReason: z.enum(STOP_REASONS).nullable(),
  errorCode: z.enum(ERROR_CODES).nullable(),
  // No count of its own: a verified page is inside the document (checkCitations), and pages read again are free of the turn's budget.
  verified: verifiedSchema,
  agentVersion: z.string().max(64).nullable().optional(),
  model: z.string().max(128).nullable().optional(),
  inputTokens: z.number().int().min(0).nullable().optional(),
  outputTokens: z.number().int().min(0).nullable().optional(),
}).strict();
export type VerifiedSource =
  | { kind: 'page'; key: MaterialKey; revisionId: string; pageIndex: number; para: number | null; chunkId: number | null; label: string }
  | { kind: 'time'; key: MaterialKey; revisionId: string; media: TimeMedia; atMs: number; startMs: number; endMs: number; label: string };
export interface FinishTurnInput {
  status: 'complete' | 'stopped' | 'failed'; text: string; stopReason: StopReason | null; errorCode: ErrorCode | null;
  verified: VerifiedSource[];
  agentVersion?: string | null; model?: string | null; inputTokens?: number | null; outputTokens?: number | null;
}

const toolReadSchema = z.object({
  tool: z.enum(TUTOR_TOOLS),
  outcome: z.enum(TOOL_OUTCOMES),
  revisionId: z.uuid().nullable(),
  materialKey: materialKeySchema.nullable(),
  chunker: z.string().min(1).max(32).nullable(),
  query: z.string().min(1).max(TUTOR_LIMITS.searchQuery).nullable(),
  places: z.number().int().min(0).max(TUTOR_LIMITS.searchHits).nullable(),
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
    && (r.cueFrom === null || (r.msFrom !== null && r.cueTo! >= r.cueFrom && r.cueTo! - r.cueFrom < SUBTITLE_LIMITS.cues)), { message: 'a cue range has both ends, a track and a time range, within a track' })
  .refine((r) => (r.materialKey === null) === (r.revisionId === null), { message: 'a read names its material exactly when it names a revision' })
  .refine((r) => r.chunker === null || r.tool === 'read_pdf_pages', { message: 'only a page read has a paragraph marker' })
  .refine((r) => r.query === null || r.tool === 'search_materials', { message: 'only a search has a query' })
  .refine((r) => r.places === null || (r.tool === 'search_materials' && (r.outcome === 'ok' || r.outcome === 'limited')), { message: 'only a search that answered has its places' });
export interface ToolReadInput {
  tool: TutorTool; outcome: ToolOutcome; revisionId: string | null; materialKey: MaterialKey | null; chunker: string | null; query: string | null; places: number | null;
  pageFrom: number | null; pageTo: number | null;
  msFrom: number | null; msTo: number | null; cueFrom: number | null; cueTo: number | null; trackSha256: string | null;
  duplicatePages: number; chars: number; errorCode: string | null; ms: number;
}
export interface StoredImage { mime: 'image/jpeg'; width: number; height: number; bytes: Buffer; sha256: string }
export type StoredPassage =
  | (Extract<PassageRecord, { kind: 'text' | 'cues' }> & { ordinal: number; anchorId: string | null })
  | (Omit<Extract<PassageRecord, { kind: 'region' }>, 'image'> & { ordinal: number; anchorId: string | null; image: StoredImage })
  | (Omit<Extract<PassageRecord, { kind: 'frame' }>, 'image'> & { ordinal: number; anchorId: string | null; image: StoredImage });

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
const refuse = (message = '세션 요청이 올바르지 않습니다.'): never => { throw new LearnError('VALIDATION_FAILED', message); };

interface SummaryRow {
  id: string; item_id: string; title: string | null; agent: AgentId; created_at: string; updated_at: string; first_text: string | null; first_question: string | null; agents: number;
  materials: number; material_titles: string;
}
interface MessageRow {
  id: string; conversation_id: string; seq: number; role: 'user' | 'tutor'; kind: MessageView['kind']; text: string; status: MessageStatus;
  stop_reason: StopReason | null; error_code: ErrorCode | null; agent: AgentId | null; sent_json: string | null; created_at: string;
}
interface SourceRow {
  message_id: string; role: 'cited' | 'attached'; page_index: number | null; at_ms: number | null; start_ms: number | null; end_ms: number | null; label: string;
  quote_snapshot: string | null; anchor_id: string | null; revision_id: string | null; material_key: MaterialKey; passage: PassageKind | null; question: string | null;
  para_index: number | null; chunk_id: number | null; ordinal: number; quad_json: string | null;
}
interface ToolRow {
  message_id: string; seq: number; tool: TutorTool; outcome: ToolOutcome; revision_id: string | null; material_key: MaterialKey | null; chunker: string | null; query: string | null; places: number | null;
  page_from: number | null; page_to: number | null;
  ms_from: number | null; ms_to: number | null; cue_from: number | null; cue_to: number | null; track_sha256: string | null; duplicate_pages: number; chars: number; error_code: string | null; ms: number;
}

/** A session's name is its renamed title, else the first line of its first question, else (an empty text) the first passage question. */
/** `materials` and `materialTitles` are the ACTIVE materials: not taken out, and the item neither in the trash nor deleted (spec 6.11, 5.5). */
const SUMMARY = `
SELECT c.id, c.item_id, c.title, c.agent, c.created_at, c.updated_at, fm.text AS first_text,
  (SELECT s.question FROM message_sources s WHERE s.message_id = fm.id AND s.role = 'attached' AND s.question IS NOT NULL ORDER BY s.ordinal LIMIT 1) AS first_question,
  (SELECT COUNT(DISTINCT m.agent) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'tutor') AS agents,
  (SELECT COUNT(*) FROM conversation_materials cm JOIN items i ON i.id = cm.item_id AND i.deleted_at IS NULL WHERE cm.conversation_id = c.id AND cm.removed_at IS NULL) AS materials,
  (SELECT json_group_array(t) FROM (SELECT i.title AS t FROM conversation_materials cm JOIN items i ON i.id = cm.item_id AND i.deleted_at IS NULL
                                    WHERE cm.conversation_id = c.id AND cm.removed_at IS NULL ORDER BY cm.key)) AS material_titles
FROM conversations c
LEFT JOIN messages fm ON fm.id = (SELECT m.id FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user' ORDER BY m.seq LIMIT 1)`;
/** A live session of an item that is not in the trash. */
const VISIBLE = `c.deleted_at IS NULL AND c.item_id IN (SELECT id FROM items WHERE deleted_at IS NULL)`;
/** The conversations an item is an active material row of. */
const ACTIVE_IN = `SELECT conversation_id FROM conversation_materials WHERE item_id = ? AND removed_at IS NULL`;

function firstLine(text: string | null): string {
  const line = (text ?? '').split(/\r\n|\r|\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
  return line.slice(0, TUTOR_LIMITS.sessionTitle);
}

/** LIKE folds the case of ASCII letters only, so the name's check does the same. */
const asciiFold = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

function toSummary(r: SummaryRow): SessionSummary {
  return {
    id: r.id, itemId: r.item_id, title: r.title ?? (firstLine(r.first_text) || firstLine(r.first_question)), renamed: r.title !== null, agent: r.agent,
    mixedAgents: r.agents > 1, createdAt: r.created_at, updatedAt: r.updated_at,
    materials: r.materials, materialTitles: JSON.parse(r.material_titles) as string[],
  };
}

function toToolChip(r: { tool: TutorTool; outcome: ToolOutcome; page_from: number | null; page_to: number | null; ms_from: number | null; ms_to: number | null; error_code: string | null;
  material_key: MaterialKey | null; query: string | null; places: number | null }, withSelection: boolean): ToolChip {
  return { tool: r.tool, outcome: r.outcome, pageFrom: r.page_from, pageTo: r.page_to, msFrom: r.ms_from, msTo: r.ms_to, withSelection, errorCode: r.error_code, key: r.material_key, query: r.query, places: r.places };
}

interface MaterialFacts { itemId: string; type: string; revisionId: string | null }

/** Sessions (conversations), their materials, messages, the pages answers cited and the passages a question carried, and every tool read (spec 6). */
export class ConversationsRepository {
  private readonly anchors: AnchorsRepository;

  constructor(private readonly db: Db) {
    this.anchors = new AnchorsRepository(db);
  }

  beginTurn(input: BeginTurnInput): BeginTurnResult {
    const i = parse(beginTurnSchema, input);
    return this.db.transaction((): BeginTurnResult => {
      const home = this.db.prepare('SELECT type, deleted_at FROM items WHERE id = ?').get(i.itemId) as { type: string; deleted_at: string | null } | undefined;
      // The item's kind decides which opening makes sense (a page of a recording is nothing).
      if (home === undefined) return refuse('이 자료의 세션이 아닙니다.');
      const timed = home.type === 'video' || home.type === 'audio';
      if (this.db.prepare(OWN_REVISION).pluck().get(i.itemId, i.revisionId) !== 1) return refuse('이 자료의 판본이 아닙니다.');
      let conversationId = i.conversationId;
      const created = conversationId === null;
      if (conversationId === null) {
        if ((i.openedAt.kind === 'time') !== timed) return refuse('이 자료를 열 수 없는 위치입니다.');
        if (home.deleted_at !== null || !SESSION_TYPES.includes(home.type)) return refuse('이 자료의 세션이 아닙니다.');
        conversationId = newId();
        this.db.prepare(`INSERT INTO conversations (id, item_id, title, agent, agent_session_id, created_at, updated_at) VALUES (?, ?, NULL, ?, NULL, ?, ?)`)
          .run(conversationId, i.itemId, i.agent, i.now, i.now);
        const seen = new Set([i.revisionId]);
        [i.itemId, ...i.materials.map((m) => m.itemId)].forEach((itemId, n) => {
          if (n > 0) this.checkAddable(itemId, seen);
          this.db.prepare(`INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at, removed_at)
                           SELECT ?, ?, i.id, ${TITLE_SNAPSHOT}, ?, NULL FROM items i WHERE i.id = ?`).run(conversationId, String.fromCharCode(65 + n), i.now, itemId);
        });
        const opened = i.openedAt.kind === 'page' ? pageAnchorIn(this.db, i.revisionId, i.openedAt.pageIndex) : timeAnchorIn(this.db, home.type as TimeMedia, i.revisionId, i.openedAt.ms, i.openedAt.ms);
        this.db.prepare(`INSERT INTO conversation_context (conversation_id, anchor_id, role, created_at) VALUES (?, ?, 'opened_from', ?)`).run(conversationId, opened.id, i.now);
      } else {
        const row = this.db.prepare('SELECT deleted_at FROM conversations WHERE id = ?').get(conversationId) as { deleted_at: string | null } | undefined;
        const active = this.db.prepare(`SELECT EXISTS (SELECT 1 FROM conversation_materials cm JOIN items i ON i.id = cm.item_id
                                        WHERE cm.conversation_id = ? AND cm.item_id = ? AND cm.removed_at IS NULL AND i.deleted_at IS NULL)`).pluck().get(conversationId, i.itemId) === 1;
        if (!row || row.deleted_at !== null || !active) return refuse('이 자료의 세션이 아닙니다.');
      }
      const held = new Map((this.db.prepare(`SELECT cm.key, cm.item_id, i.type FROM conversation_materials cm JOIN items i ON i.id = cm.item_id
                                             WHERE cm.conversation_id = ? AND cm.removed_at IS NULL AND i.deleted_at IS NULL`).all(conversationId) as Array<{ key: MaterialKey; item_id: string; type: string }>)
        .map((m) => [m.key, m] as const));
      for (const p of i.user.passages) {
        const m = held.get(p.key);
        const fits = p.kind === 'text' || p.kind === 'region' ? m?.type === 'pdf' : p.kind === 'frame' ? m?.type === 'video' : m?.type === p.media;
        const anchorHere = p.kind === 'text' || p.kind === 'region' ? p.anchor.revisionId === p.revisionId : true;
        if (!m || !fits || !anchorHere || this.db.prepare(OWN_REVISION).pluck().get(m.item_id, p.revisionId) !== 1) return refuse('붙인 것이 이 세션의 자료의 것이 아닙니다.');
      }
      const seq = (this.db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 FROM messages WHERE conversation_id = ?').pluck().get(conversationId) as number);
      const userMessageId = newId();
      const tutorMessageId = newId();
      const insert = this.db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, sent_json, created_at)
                                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      insert.run(userMessageId, conversationId, seq, 'user', i.user.kind, i.user.text, 'complete', null, JSON.stringify(i.user.sent), i.now);
      const source = this.db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, anchor_id, page_index, at_ms, label, quote_snapshot, material_key, passage, question)
                                      VALUES (?, 'attached', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const picture = this.db.prepare(`INSERT INTO message_images (message_id, ordinal, mime, width, height, bytes, sha256, created_at) VALUES (?, ?, 'image/jpeg', ?, ?, ?, ?, ?)`);
      i.user.passages.forEach((p, ordinal) => {
        if (p.kind === 'text') {
          source.run(userMessageId, ordinal, this.anchors.create(p.anchor).id, p.anchor.pageIndex, null, p.label, p.quote, p.key, 'text', p.question);
        } else if (p.kind === 'cues') {
          source.run(userMessageId, ordinal, timeAnchorIn(this.db, p.media, p.revisionId, p.startMs, p.endMs).id, null, p.startMs, p.label, p.quote, p.key, 'cues', p.question);
        } else if (p.kind === 'region') {
          source.run(userMessageId, ordinal, this.anchors.create(p.anchor).id, p.anchor.pageIndex, null, p.label, p.quote, p.key, 'region', p.question);
          picture.run(userMessageId, ordinal, p.image.width, p.image.height, Buffer.from(p.image.bytes), p.image.sha256, i.now);
        } else {
          const record = this.anchors.create({ kind: 'video', revisionId: p.revisionId, startMs: p.atMs, endMs: p.atMs, frame: { atMs: p.atMs, width: p.decoded.width, height: p.decoded.height } });
          source.run(userMessageId, ordinal, record.id, null, p.atMs, p.label, null, p.key, 'frame', p.question);
          picture.run(userMessageId, ordinal, p.image.width, p.image.height, Buffer.from(p.image.bytes), p.image.sha256, i.now);
        }
      });
      insert.run(tutorMessageId, conversationId, seq + 1, 'tutor', 'answer', '', 'streaming', i.agent, null, i.now);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(i.now, conversationId);
      return { conversationId, userMessageId, tutorMessageId, created };
    })();
  }

  /** What every material must be to join a session (spec 5.2): a document or a recording, live, and of a file the session does not hold yet. */
  private checkAddable(itemId: string, heldRevisions: Set<string>): void {
    const item = this.db.prepare('SELECT type, deleted_at FROM items WHERE id = ?').get(itemId) as { type: string; deleted_at: string | null } | undefined;
    if (!item || item.deleted_at !== null || !SESSION_TYPES.includes(item.type)) return refuse();
    const revision = this.db.prepare(ORIGINAL_REVISION).pluck().get(itemId) as string | undefined;
    if (revision === undefined || heldRevisions.has(revision)) return refuse();
    heldRevisions.add(revision);
  }

  /**
   * A resend (P-25): the failed answer's row goes with its proposals; the notes and cards they made stay, their origin NULL (009's SET NULL).
   * `unlinked`: the items whose rows lost their origin — main tells their windows to read them again, so no row keeps "튜터 제안에서 저장한 노트".
   */
  retryTurn(failedTutorMessageId: string, agent: AgentId, now: string): { conversationId: string; userMessageId: string; tutorMessageId: string; unlinked: string[] } {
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
      // A failure during the answer stored the times it had verified and the places it proposed; their anchors are its own unless another row still
      // points at one. Its proposals go with it, accepted ones too; the notes and cards they made are the user's and stay, with no origin (SET NULL).
      const spans = this.db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id
                                     WHERE s.message_id = ? AND s.role = 'cited' AND a.precision = 'span'`).pluck().all(id) as string[];
      const proposed = proposalSpanAnchorsOf(this.db, [id]);
      // Read before the delete nulls them: deleted rows too (a stash's undo brings one back with what it held).
      const unlinked = this.db.prepare(`SELECT item_id FROM annotations WHERE origin_message_id = ? UNION SELECT item_id FROM cards WHERE origin_message_id = ?`)
        .pluck().all(id, id) as string[];
      this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
      sweepAnchors(this.db, [...spans, ...proposed]);
      const tutorMessageId = newId();
      this.db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, ?, ?, 'tutor', 'answer', '', 'streaming', ?, ?)`)
        .run(tutorMessageId, row.conversation_id, row.seq, a, at);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(at, row.conversation_id);
      return { conversationId: row.conversation_id, userMessageId: user, tutorMessageId, unlinked };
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

  /** The passages a question carried, by number, images included (a resend sends them again). A region or frame whose picture is gone (a failure before the answer, or a purge) cannot be sent again and is left out. */
  passagesOf(userMessageId: string): StoredPassage[] {
    const id = parse(idSchema, userMessageId);
    const rows = this.db.prepare(`SELECT s.ordinal, s.anchor_id, s.at_ms, s.label, s.quote_snapshot, s.material_key, s.passage, s.question, a.revision_id
                                  FROM message_sources s LEFT JOIN anchors a ON a.id = s.anchor_id WHERE s.message_id = ? AND s.role = 'attached' ORDER BY s.ordinal`)
      .all(id) as Array<{ ordinal: number; anchor_id: string | null; at_ms: number | null; label: string; quote_snapshot: string | null; material_key: MaterialKey; passage: PassageKind | null; question: string | null; revision_id: string | null }>;
    const out: StoredPassage[] = [];
    for (const r of rows) {
      const record = r.anchor_id === null ? undefined : this.anchors.get(r.anchor_id);
      if (!record || r.revision_id === null) continue;
      const base = { ordinal: r.ordinal, anchorId: r.anchor_id, key: r.material_key, revisionId: r.revision_id, label: r.label, question: r.question };
      const kind = r.passage ?? (r.at_ms !== null ? 'frame' : 'text');
      if (kind === 'text') {
        const anchor = pdfSpanAnchor.safeParse(record.anchor);
        if (anchor.success && r.quote_snapshot !== null) out.push({ ...base, kind, anchor: anchor.data, quote: r.quote_snapshot });
      } else if (kind === 'cues') {
        const anchor = record.anchor;
        if ((anchor.kind === 'video' || anchor.kind === 'audio') && r.quote_snapshot !== null) out.push({ ...base, kind, media: anchor.kind, startMs: anchor.startMs, endMs: anchor.endMs, quote: r.quote_snapshot });
      } else if (kind === 'region') {
        const anchor = pdfRegionAnchor.safeParse(record.anchor);
        const image = this.messageImage(id, r.ordinal);
        if (anchor.success && image) out.push({ ...base, kind, anchor: anchor.data, quote: r.quote_snapshot, image });
      } else {
        const anchor = videoAnchor.safeParse(record.anchor);
        const image = this.messageImage(id, r.ordinal);
        if (anchor.success && anchor.data.frame && r.at_ms !== null && image) {
          out.push({ ...base, kind, atMs: r.at_ms, decoded: { width: anchor.data.frame.width, height: anchor.data.frame.height }, image });
        }
      }
    }
    return out;
  }

  messageImage(messageId: string, ordinal: number): StoredImage | null {
    const r = this.db.prepare('SELECT mime, width, height, bytes, sha256 FROM message_images WHERE message_id = ? AND ordinal = ?')
      .get(parse(idSchema, messageId), parse(z.number().int().min(0).max(TUTOR_LIMITS.passagesPerQuestion), ordinal)) as
      { mime: 'image/jpeg'; width: number; height: number; bytes: Buffer; sha256: string } | undefined;
    return r ?? null;
  }

  /** The image of a message of a session the list shows (the same rule as the thread: not deleted, its item not in the trash). */
  visibleMessageImage(messageId: string, ordinal: number): StoredImage | null {
    const id = parse(idSchema, messageId);
    const visible = this.db.prepare(`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? AND ${VISIBLE}`).get(id);
    return visible ? this.messageImage(id, ordinal) : null;
  }

  /**
   * The turn's reads for checking (spec 6.7): read_pdf_pages ranges with their material and whether they carried paragraph marks, and per material the cues
   * read_transcript returned (ok, limited, duplicate), each once, by start. A search is only a clue and holds nothing (8.5).
   */
  readUnits(tutorMessageId: string): ReadUnits {
    const id = parse(idSchema, tutorMessageId);
    const pages = (this.db.prepare(`SELECT material_key AS key, page_from AS "from", page_to AS "to", chunker IS NOT NULL AS marks FROM tool_reads
                                    WHERE message_id = ? AND tool = 'read_pdf_pages' AND outcome IN ('ok', 'limited', 'duplicate') AND page_from IS NOT NULL AND material_key IS NOT NULL
                                    ORDER BY seq`).all(id) as Array<{ key: MaterialKey; from: number; to: number; marks: number }>).map((r) => ({ key: r.key, from: r.from, to: r.to, marks: r.marks === 1 }));
    // Nothing bounds how often a turn reads the same window again, so the reads' ranges are joined first: each cue is fetched once,
    // and the result is at most the tracks' cues, however many reads listed them.
    const ranges = this.db.prepare(`SELECT DISTINCT material_key AS key, track_sha256 AS sha, cue_from AS cueFrom, cue_to AS cueTo FROM tool_reads
                                    WHERE message_id = ? AND tool = 'read_transcript' AND outcome IN ('ok', 'limited', 'duplicate') AND track_sha256 IS NOT NULL AND material_key IS NOT NULL
                                    ORDER BY key, sha, cueFrom, cueTo`).all(id) as Array<{ key: MaterialKey; sha: string; cueFrom: number; cueTo: number }>;
    const joined: typeof ranges = [];
    for (const r of ranges) {
      const last = joined.at(-1);
      if (last !== undefined && last.key === r.key && last.sha === r.sha && r.cueFrom <= last.cueTo + 1) last.cueTo = Math.max(last.cueTo, r.cueTo);
      else joined.push({ ...r });
    }
    const cuesOf = this.db.prepare('SELECT start_ms, end_ms FROM cue_texts WHERE sha256 = ? AND cue_index BETWEEN ? AND ?');
    const cues = new Map<MaterialKey, CueSpan[]>();
    for (const r of joined) {
      const list = cues.get(r.key) ?? [];
      for (const c of cuesOf.all(r.sha, r.cueFrom, r.cueTo) as Array<{ start_ms: number; end_ms: number }>) list.push({ startMs: c.start_ms, endMs: c.end_ms });
      cues.set(r.key, list);
    }
    for (const [key, list] of cues) {
      list.sort((x, y) => x.startMs - y.startMs || x.endMs - y.endMs);
      if (list.length === 0) cues.delete(key);
    }
    return { pages, cues };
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
      // A cite names its material's own revision and the kind that material is, whether the material is still in the session or not: a cut taken out in the middle of a turn keeps what the turn verified.
      // A material deleted for good has no item left to check against: its cite is dropped (출처 없음) and the answer and the other sources are kept.
      const material = this.db.prepare(`SELECT cm.item_id, i.type FROM conversation_materials cm LEFT JOIN items i ON i.id = cm.item_id WHERE cm.conversation_id = ? AND cm.key = ?`);
      const checked = new Map<MaterialKey, { item_id: string | null; type: string | null } | undefined>();
      const verified = f.verified.filter((cite) => {
        if (!checked.has(cite.key)) checked.set(cite.key, material.get(row.conversation_id, cite.key) as { item_id: string | null; type: string | null } | undefined);
        const m = checked.get(cite.key);
        if (m !== undefined && m.item_id === null) return false;
        const fits = cite.kind === 'page' ? m?.type === 'pdf' : m?.type === cite.media;
        if (!m || !fits || this.db.prepare(OWN_REVISION).pluck().get(m.item_id, cite.revisionId) !== 1) throw new LearnError('VALIDATION_FAILED', '이 자료에 맞지 않는 출처입니다.');
        return true;
      });
      const insert = this.db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, material_key, anchor_id, page_index, para_index, chunk_id, at_ms, label) VALUES (?, 'cited', ?, ?, ?, ?, ?, ?, ?, ?)`);
      const chips = verified.map((cite, ordinal): SourceChip => {
        if (cite.kind === 'page') {
          const anchor = pageAnchorIn(this.db, cite.revisionId, cite.pageIndex);
          insert.run(id, ordinal, cite.key, anchor.id, cite.pageIndex, cite.para, cite.chunkId, null, cite.label);
          return { pageIndex: cite.pageIndex, atMs: null, startMs: null, frame: false, label: cite.label, anchorId: anchor.id, revisionId: cite.revisionId, quote: null, key: cite.key, para: cite.para, paragraph: this.paragraphOf(cite.chunkId) };
        }
        const anchor = timeAnchorIn(this.db, cite.media, cite.revisionId, cite.startMs, cite.endMs);
        insert.run(id, ordinal, cite.key, anchor.id, null, null, null, cite.atMs, cite.label);
        return { pageIndex: null, atMs: cite.atMs, startMs: cite.startMs, frame: false, label: cite.label, anchorId: anchor.id, revisionId: cite.revisionId, quote: null, key: cite.key, para: null, paragraph: null };
      });
      this.db.prepare(`UPDATE messages SET status = ?, text = ?, stop_reason = ?, error_code = ?, completed_at = ?, agent_version = ?, model = ?, input_tokens = ?, output_tokens = ? WHERE id = ?`)
        .run(f.status, f.text, f.stopReason, f.errorCode, at, f.agentVersion ?? null, f.model ?? null, f.inputTokens ?? null, f.outputTokens ?? null, id);
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(at, row.conversation_id);
      return chips;
    })();
  }

  /** The paragraph a stored cite names: its range in the page's text and its first words; null once the page's text was written again. */
  private paragraphOf(chunkId: number | null): SourceChip['paragraph'] {
    return paragraphOfChunk(this.db, chunkId);
  }

  dropBeforeAnswer(userMessageId: string, tutorMessageId: string): { conversationDeleted: boolean } {
    const userId = parse(idSchema, userMessageId);
    const tutorId = parse(idSchema, tutorMessageId);
    return this.db.transaction(() => {
      const user = this.db.prepare(`SELECT conversation_id, seq FROM messages WHERE id = ? AND role = 'user'`).get(userId) as { conversation_id: string; seq: number } | undefined;
      const tutor = this.db.prepare(`SELECT conversation_id, seq, status FROM messages WHERE id = ? AND role = 'tutor'`).get(tutorId) as { conversation_id: string; seq: number; status: MessageStatus } | undefined;
      if (!user || !tutor || user.conversation_id !== tutor.conversation_id) throw new LearnError('NOT_FOUND', '지울 메시지를 찾을 수 없습니다.');
      if (tutor.status !== 'streaming' || user.seq !== tutor.seq - 1) throw new LearnError('VALIDATION_FAILED', '지울 수 없는 메시지입니다.');
      // The pictures, sources and (of a new session) material rows go with their rows; the anchors a passage made are its own unless another row points at one.
      // The answer's proposals go with it (cascade), and the time anchors they named with them unless another row points at one.
      const anchors = this.db.prepare(`SELECT s.anchor_id FROM message_sources s JOIN anchors a ON a.id = s.anchor_id
                                       WHERE s.message_id = ? AND s.role = 'attached' AND a.precision IN ('span', 'region')`).pluck().all(userId) as string[];
      const proposed = proposalSpanAnchorsOf(this.db, [tutorId]);
      this.db.prepare('DELETE FROM messages WHERE id IN (?, ?)').run(userId, tutorId);
      sweepAnchors(this.db, [...anchors, ...proposed]);
      const left = this.db.prepare(`SELECT COUNT(*) FROM messages WHERE conversation_id = ? AND role = 'user'`).pluck().get(user.conversation_id) as number;
      if (left > 0) return { conversationDeleted: false };
      // The opening anchor of a session made now is the question's own: a time anchor no one else points at would stay for good.
      const opened = this.db.prepare(`SELECT c.anchor_id FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND a.precision = 'span'`)
        .pluck().all(user.conversation_id) as string[];
      this.db.prepare('DELETE FROM conversations WHERE id = ?').run(user.conversation_id);
      sweepAnchors(this.db, opened);
      return { conversationDeleted: true };
    })();
  }

  /** A proposal of the answer still streaming, on its place's shared anchor (spec 13.4); see `addProposal`. */
  addProposal(input: AddProposalInput, now: string): AddProposalResult {
    return addProposal(this.db, input, now);
  }

  /** The answer's proposals in ordinal order. */
  proposals(messageId: string): ProposalView[] {
    const id = parse(idSchema, messageId);
    return proposalsOf(this.db, [id]).get(id) ?? [];
  }

  /** Accept, dismiss or restore one proposal in one transaction (spec 13.6); see `decideProposal`. */
  decideProposal(input: DecideInput, d: DecideDeps): Decided {
    return decideProposal(this.db, input, d);
  }

  addToolRead(tutorMessageId: string, read: ToolReadInput, now: string): ToolChip {
    const r = parse(toolReadSchema, read);
    const at = parse(timeSchema, now);
    const id = parse(idSchema, tutorMessageId);
    return this.db.transaction((): ToolChip => {
      const row = this.db.prepare(`SELECT conversation_id, seq FROM messages WHERE id = ? AND role = 'tutor'`).get(id) as { conversation_id: string; seq: number } | undefined;
      if (!row) throw new LearnError('NOT_FOUND', '답을 찾을 수 없습니다.');
      const seq = this.db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 FROM tool_reads WHERE message_id = ?').pluck().get(id) as number;
      this.db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, material_key, chunker, query, places, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, duplicate_pages, chars, error_code, ms, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, seq, r.tool, r.outcome, r.revisionId, r.materialKey, r.chunker, r.query, r.places, r.pageFrom, r.pageTo, r.msFrom, r.msTo, r.cueFrom, r.cueTo, r.trackSha256, r.duplicatePages, r.chars, r.errorCode, r.ms, at);
      const withSelection = this.db.prepare(`SELECT EXISTS (SELECT 1 FROM messages u JOIN message_sources s ON s.message_id = u.id AND s.role = 'attached'
                                                           WHERE u.conversation_id = ? AND u.seq = ? AND u.role = 'user')`).pluck().get(row.conversation_id, row.seq - 1) === 1;
      return toToolChip({ tool: r.tool as TutorTool, outcome: r.outcome, page_from: r.pageFrom, page_to: r.pageTo, ms_from: r.msFrom, ms_to: r.msTo, error_code: r.errorCode, material_key: r.materialKey, query: r.query, places: r.places }, withSelection);
    })();
  }

  toolReads(tutorMessageId: string): Array<ToolReadInput & { seq: number }> {
    return (this.db.prepare(`SELECT message_id, seq, tool, outcome, revision_id, material_key, chunker, query, places, page_from, page_to, ms_from, ms_to, cue_from, cue_to, track_sha256, duplicate_pages, chars, error_code, ms FROM tool_reads WHERE message_id = ? ORDER BY seq`)
      .all(parse(idSchema, tutorMessageId)) as ToolRow[]).map((r) => ({
      seq: r.seq, tool: r.tool, outcome: r.outcome, revisionId: r.revision_id, materialKey: r.material_key, chunker: r.chunker, query: r.query, places: r.places, pageFrom: r.page_from, pageTo: r.page_to,
      msFrom: r.ms_from, msTo: r.ms_to, cueFrom: r.cue_from, cueTo: r.cue_to, trackSha256: r.track_sha256, duplicatePages: r.duplicate_pages, chars: r.chars, errorCode: r.error_code, ms: r.ms,
    }));
  }

  /** The earlier question and answer pairs with the passages each question carried (n is the number the user saw: the ordinal and one). */
  replayTurns(conversationId: string, beforeSeq: number): Array<{
    question: string; answer: string;
    passages: Array<{ n: number; key: MaterialKey; kind: PassageKind; pageIndex: number | null; atMs: number | null; endMs: number | null; question: string | null }>;
  }> {
    const id = parse(idSchema, conversationId);
    const turns = this.db.prepare(`SELECT u.id, u.text AS question, t.text AS answer FROM messages u
                                   JOIN messages t ON t.conversation_id = u.conversation_id AND t.seq = u.seq + 1 AND t.role = 'tutor' AND t.status IN ('complete', 'stopped')
                                   WHERE u.conversation_id = ? AND u.role = 'user' AND t.seq < ? ORDER BY u.seq`).all(id, parse(z.number().int(), beforeSeq)) as Array<{ id: string; question: string; answer: string }>;
    const byMessage = new Map<string, Array<{ n: number; key: MaterialKey; kind: PassageKind; pageIndex: number | null; atMs: number | null; endMs: number | null; question: string | null }>>();
    for (const p of this.db.prepare(`SELECT s.message_id, s.ordinal, s.material_key, s.passage, s.page_index, s.at_ms, json_extract(a.locator_json, '$.endMs') AS end_ms, s.question
                                     FROM message_sources s JOIN messages m ON m.id = s.message_id LEFT JOIN anchors a ON a.id = s.anchor_id
                                     WHERE m.conversation_id = ? AND s.role = 'attached' ORDER BY s.message_id, s.ordinal`).all(id) as Array<{ message_id: string; ordinal: number; material_key: MaterialKey;
      passage: PassageKind | null; page_index: number | null; at_ms: number | null; end_ms: number | null; question: string | null }>) {
      const list = byMessage.get(p.message_id) ?? [];
      list.push({ n: p.ordinal + 1, key: p.material_key, kind: p.passage ?? (p.at_ms !== null ? 'frame' : 'text'), pageIndex: p.page_index, atMs: p.at_ms, endMs: p.at_ms === null ? null : p.end_ms, question: p.question });
      byMessage.set(p.message_id, list);
    }
    return turns.map((t) => ({ question: t.question, answer: t.answer, passages: byMessage.get(t.id) ?? [] }));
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

  /** The live sessions the item is an active material of (the home is one), the newest first; none while the item or the session's home is in the trash. */
  list(itemId: string): SessionSummary[] {
    const id = parse(idSchema, itemId);
    return (this.db.prepare(`${SUMMARY} WHERE c.id IN (${ACTIVE_IN}) AND ${VISIBLE} AND EXISTS (SELECT 1 FROM items WHERE id = ? AND deleted_at IS NULL)
                             ORDER BY c.updated_at DESC, c.rowid DESC`).all(id, id) as SummaryRow[]).map(toSummary);
  }

  recent(items = 5, perItem = 3): RecentSessions {
    // Newest session first, and each session names its live materials: the walk stops once `items` items are known and the sessions left are older than the last of them
    // (a session of the same moment may still bring an item that wins the tie), so a library of thousands of sessions is not read whole.
    const last = new Map<string, { last: string; rowid: number; title: string; type: ItemType }>();
    let boundary: string | null = null;
    for (const r of this.db.prepare(`SELECT c.updated_at, i.id, i.rowid AS rid, i.title, i.type FROM conversations c INDEXED BY conversations_recent
                                     JOIN conversation_materials cm ON cm.conversation_id = c.id AND cm.removed_at IS NULL
                                     JOIN items i ON i.id = cm.item_id AND i.deleted_at IS NULL
                                     WHERE ${VISIBLE} ORDER BY c.updated_at DESC, c.rowid DESC`).iterate() as IterableIterator<{ updated_at: string; id: string; rid: number; title: string; type: ItemType }>) {
      if (boundary !== null && r.updated_at < boundary) break;
      if (!last.has(r.id)) {
        last.set(r.id, { last: r.updated_at, rowid: r.rid, title: r.title, type: r.type });
        if (last.size === items) boundary = r.updated_at;
      }
    }
    const itemRows = [...last].sort(([, x], [, y]) => (x.last < y.last ? 1 : x.last > y.last ? -1 : y.rowid - x.rowid)).slice(0, items).map(([id, x]) => ({ id, title: x.title, type: x.type }));
    const sessions = this.db.prepare(`${SUMMARY} WHERE c.id IN (${ACTIVE_IN}) AND ${VISIBLE} ORDER BY c.updated_at DESC, c.rowid DESC LIMIT ?`);
    return { groups: itemRows.map((item) => ({ item, sessions: (sessions.all(item.id, perItem) as SummaryRow[]).map(toSummary) })) };
  }

  /** The live sessions that hold any of these items as an active material row (a trash or a restore of those items changes what those sessions can ask). */
  sessionsOfItems(itemIds: readonly string[]): string[] {
    const ids = parse(z.array(z.string().min(1).max(64)).max(1_000_000), itemIds);
    if (ids.length === 0) return [];
    return this.db.prepare(`SELECT DISTINCT cm.conversation_id FROM conversation_materials cm JOIN conversations c ON c.id = cm.conversation_id
                            WHERE c.deleted_at IS NULL AND cm.removed_at IS NULL AND cm.item_id IN (SELECT value FROM json_each(?))`).pluck().all(JSON.stringify(ids)) as string[];
  }

  /**
   * Sessions whose name or first question holds every word (the first eight distinct ones of the query), the name's first word first, then the newest.
   * The name is the renamed title or the first line of the first question (or its first passage question); the first question is its text and its passages' questions.
   */
  search(query: string, limit = 5): SessionHit[] {
    const q = parse(z.string().normalize('NFC').max(TUTOR_LIMITS.searchQuery), query);
    const max = parse(z.number().int().min(1).max(TUTOR_LIMITS.searchHits), limit);
    const words = [...new Set(q.split(/\s+/).filter((w) => w !== ''))].slice(0, 8);
    if (words.length === 0) return [];
    // A word has no whitespace, so it never spans the joins of title, text and questions: each is tested alone, and the questions only when the others do not hold it.
    const holds = words.map((_, n) => `(c.title LIKE @w${n} ESCAPE '\\' OR fm.text LIKE @w${n} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM message_sources s WHERE s.message_id = fm.id AND s.role = 'attached' AND s.question LIKE @w${n} ESCAPE '\\'))`).join(' AND ');
    // A word few sessions hold is looked up in each place alone first (three scans, cut at 200), so a word nothing holds ends the search without a probe per session.
    // The words are tried in order and the first rare one narrows the walk: a common first word (cut after 201 holders, so cheap) must not leave a later word that no
    // session holds to be found out one session at a time. When every word is common the sessions are walked newest first, which stops at the fifth that names the first word.
    const firstOf = `(SELECT f.id FROM messages f WHERE f.conversation_id = m.conversation_id AND f.role = 'user' ORDER BY f.seq LIMIT 1)`;
    const holdersOf = this.db.prepare(`SELECT id FROM conversations WHERE title LIKE @h ESCAPE '\\'
      UNION SELECT m.conversation_id FROM messages m WHERE m.role = 'user' AND m.text LIKE @h ESCAPE '\\' AND m.id = ${firstOf}
      UNION SELECT m.conversation_id FROM message_sources s JOIN messages m ON m.id = s.message_id WHERE s.role = 'attached' AND s.question LIKE @h ESCAPE '\\' AND m.id = ${firstOf}
      LIMIT 201`).pluck();
    let few: string | null = null;
    for (const w of words) {
      const holders = holdersOf.all({ h: likePattern(w) }) as string[];
      if (holders.length <= 200) {
        few = JSON.stringify(holders);
        break;
      }
    }
    const rows = this.db.prepare(`SELECT c.id, c.title, fm.text AS first_text,
        CASE WHEN c.title IS NULL THEN
          (SELECT s.question FROM message_sources s WHERE s.message_id = fm.id AND s.role = 'attached' AND s.question IS NOT NULL ORDER BY s.ordinal LIMIT 1) END AS first_question
      FROM conversations c INDEXED BY conversations_recent JOIN messages fm ON fm.id = (SELECT m.id FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user' ORDER BY m.seq LIMIT 1)
      WHERE ${VISIBLE} AND ${few === null ? '1' : 'c.id IN (SELECT value FROM json_each(@few))'} AND ${holds} ORDER BY c.updated_at DESC, c.rowid DESC`);
    // The newest first, so the walk ends with the fifth session that names the first word; the rest follow in the order they came.
    const named: string[] = [];
    const rest: string[] = [];
    const first = asciiFold(words[0]!);
    for (const r of rows.iterate({ ...Object.fromEntries(words.map((w, n) => [`w${n}`, likePattern(w)])), ...(few === null ? {} : { few }) }) as IterableIterator<{ id: string; title: string | null; first_text: string; first_question: string | null }>) {
      const name = r.title ?? (firstLine(r.first_text) || firstLine(r.first_question));
      if (asciiFold(name).includes(first)) named.push(r.id);
      else if (rest.length < max) rest.push(r.id);
      if (named.length === max) break;
    }
    const summary = this.db.prepare(`${SUMMARY} WHERE c.id = ?`);
    const home = this.db.prepare('SELECT id, title, type FROM items WHERE id = ?');
    return [...named, ...rest].slice(0, max).map((id): SessionHit => {
      const row = summary.get(id) as SummaryRow;
      return { session: toSummary(row), home: home.get(row.item_id) as SessionHit['home'], others: Math.max(0, row.materials - 1) };
    });
  }

  /** Every material row of the session, in key order, with its state now (spec 5.4). */
  materials(conversationId: string): SessionMaterial[] {
    const rows = this.db.prepare(`SELECT cm.key, cm.item_id, cm.title_snapshot, cm.added_at, cm.removed_at, i.title, i.type, i.deleted_at,
                                         (SELECT r.id FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = cm.item_id AND ia.role = 'original' ORDER BY r.rowid DESC LIMIT 1) AS revision_id
                                  FROM conversation_materials cm LEFT JOIN items i ON i.id = cm.item_id WHERE cm.conversation_id = ? ORDER BY cm.key`)
      .all(parse(idSchema, conversationId)) as Array<{ key: MaterialKey; item_id: string | null; title_snapshot: string; added_at: string; removed_at: string | null; title: string | null; type: ItemType | null; deleted_at: string | null; revision_id: string | null }>;
    return rows.map((r): SessionMaterial => ({
      key: r.key, itemId: r.item_id, title: r.title ?? r.title_snapshot, revisionId: r.revision_id, home: r.key === 'A', addedAt: r.added_at,
      type: r.type === 'pdf' || r.type === 'video' || r.type === 'audio' ? r.type : null,
      state: materialState({ removedAt: r.removed_at, itemId: r.item_id, itemDeletedAt: r.deleted_at }),
    }));
  }

  /** Spec 5.2's checks but the busy one (the service's): a removed row comes back under its key, else the next key; anything else is VALIDATION_FAILED. */
  addMaterial(conversationId: string, itemId: string, now: string): SessionMaterial {
    const cid = parse(idSchema, conversationId);
    const iid = parse(idSchema, itemId);
    const at = parse(timeSchema, now);
    return this.db.transaction((): SessionMaterial => {
      const session = this.db.prepare(`SELECT c.deleted_at, h.deleted_at AS home_deleted FROM conversations c JOIN items h ON h.id = c.item_id WHERE c.id = ?`)
        .get(cid) as { deleted_at: string | null; home_deleted: string | null } | undefined;
      if (!session || session.deleted_at !== null || session.home_deleted !== null) return refuse();
      const held = this.db.prepare(`SELECT cm.key, cm.item_id, cm.removed_at, i.deleted_at AS item_deleted_at FROM conversation_materials cm LEFT JOIN items i ON i.id = cm.item_id WHERE cm.conversation_id = ? ORDER BY cm.key`)
        .all(cid) as Array<{ key: MaterialKey; item_id: string | null; removed_at: string | null; item_deleted_at: string | null }>;
      const mine = held.find((m) => m.item_id === iid);
      if (mine?.removed_at === null) return refuse();
      // The five counts what is, or can come back as, active (domain `countsTowardLimit`): a trashed material can be restored, a purged or removed one cannot.
      const counted = held.filter((m) => countsTowardLimit(materialState({ removedAt: m.removed_at, itemId: m.item_id, itemDeletedAt: m.item_deleted_at })));
      if (counted.length >= TUTOR_LIMITS.materialsPerSession) return refuse(NO_ROOM);
      // The revisions the session still counts: a removed or purged copy of the same file may come back, but not beside its twin.
      const revisionOf = this.db.prepare(ORIGINAL_REVISION).pluck();
      const revisions = new Set(counted.flatMap((m) => (m.item_id === null ? [] : [(revisionOf.get(m.item_id) as string | undefined) ?? ''])));
      this.checkAddable(iid, revisions);
      const key = mine?.key ?? nextMaterialKey(held.map((m) => m.key));
      if (key === null) return refuse(NO_ROOM);
      const title = this.db.prepare(`SELECT ${TITLE_SNAPSHOT} FROM items i WHERE i.id = ?`).pluck().get(iid) as string;
      if (mine) this.db.prepare('UPDATE conversation_materials SET removed_at = NULL, title_snapshot = ? WHERE conversation_id = ? AND key = ?').run(title, cid, key);
      else this.db.prepare('INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at, removed_at) VALUES (?, ?, ?, ?, ?, NULL)').run(cid, key, iid, title, at);
      return this.materials(cid).find((m) => m.key === key)!;
    })();
  }

  /** removed_at = now; the home, a removed row, an unknown key and a deleted session (as addMaterial refuses it) are VALIDATION_FAILED (spec 5.3). */
  removeMaterial(conversationId: string, key: MaterialKey, now: string): void {
    const k = parse(materialKeySchema, key);
    const r = this.db.prepare(`UPDATE conversation_materials SET removed_at = ? WHERE conversation_id = ? AND key = ? AND key <> 'A' AND removed_at IS NULL
                               AND conversation_id IN (SELECT id FROM conversations WHERE deleted_at IS NULL)`)
      .run(parse(timeSchema, now), parse(idSchema, conversationId), k);
    if (r.changes === 0) refuse();
  }

  thread(conversationId: string): SessionThread {
    const id = parse(idSchema, conversationId);
    const summary = this.db.prepare(`${SUMMARY} WHERE c.id = ? AND ${VISIBLE}`).get(id) as SummaryRow | undefined;
    if (!summary) throw new LearnError('NOT_FOUND', '세션을 찾을 수 없습니다.');
    const item = this.db.prepare('SELECT id, title FROM items WHERE id = ?').get(summary.item_id) as { id: string; title: string };
    const rows = this.db.prepare(`SELECT id, conversation_id, seq, role, kind, text, status, stop_reason, error_code, agent, sent_json, created_at FROM messages WHERE conversation_id = ? ORDER BY seq`).all(id) as MessageRow[];
    const sources = new Map<string, SourceRow[]>();
    for (const s of this.db.prepare(`SELECT s.message_id, s.role, s.ordinal, s.page_index, s.at_ms, json_extract(a.locator_json, '$.startMs') AS start_ms, json_extract(a.locator_json, '$.endMs') AS end_ms, json_extract(a.locator_json, '$.quads[0]') AS quad_json, s.label, s.quote_snapshot, s.anchor_id, a.revision_id,
                                            s.material_key, s.passage, s.question, s.para_index, s.chunk_id
                                     FROM message_sources s JOIN messages m ON m.id = s.message_id LEFT JOIN anchors a ON a.id = s.anchor_id
                                     WHERE m.conversation_id = ? ORDER BY s.message_id, s.role, s.ordinal`).all(id) as SourceRow[]) {
      const list = sources.get(s.message_id);
      if (list) list.push(s);
      else sources.set(s.message_id, [s]);
    }
    const pictures = new Map<string, { width: number; height: number }>();
    for (const p of this.db.prepare(`SELECT i.message_id, i.ordinal, i.width, i.height FROM message_images i JOIN messages m ON m.id = i.message_id WHERE m.conversation_id = ?`)
      .all(id) as Array<{ message_id: string; ordinal: number; width: number; height: number }>) pictures.set(`${p.message_id}:${p.ordinal}`, { width: p.width, height: p.height });
    const paragraphs = new Map<number, SourceChip['paragraph']>();
    for (const s of [...sources.values()].flat()) if (s.chunk_id !== null && !paragraphs.has(s.chunk_id)) paragraphs.set(s.chunk_id, this.paragraphOf(s.chunk_id));
    const tools = new Map<string, ToolRow[]>();
    for (const t of this.db.prepare(`SELECT t.message_id, t.seq, t.tool, t.outcome, t.revision_id, t.material_key, t.query, t.places, t.page_from, t.page_to, t.ms_from, t.ms_to, t.duplicate_pages, t.chars, t.error_code, t.ms
                                     FROM tool_reads t JOIN messages m ON m.id = t.message_id WHERE m.conversation_id = ? ORDER BY t.message_id, t.seq`).all(id) as ToolRow[]) {
      const list = tools.get(t.message_id);
      if (list) list.push(t);
      else tools.set(t.message_id, [t]);
    }
    const chip = (s: SourceRow): SourceChip => ({
      pageIndex: s.page_index, atMs: s.at_ms, startMs: s.role === 'cited' ? s.start_ms : null, frame: s.role === 'attached' && s.at_ms !== null, label: s.label, anchorId: s.anchor_id, revisionId: s.revision_id,
      quote: s.quote_snapshot, key: s.material_key, para: s.para_index, paragraph: s.chunk_id === null ? null : paragraphs.get(s.chunk_id) ?? null,
    });
    const passage = (s: SourceRow): PassageView => ({
      ordinal: s.ordinal, kind: s.passage ?? (s.at_ms !== null ? 'frame' : 'text'), key: s.material_key, label: s.label, quote: s.quote_snapshot, question: s.question, anchorId: s.anchor_id, revisionId: s.revision_id,
      pageIndex: s.page_index, atMs: s.at_ms, startMs: s.at_ms === null ? null : s.start_ms, endMs: s.passage === 'cues' ? s.end_ms : null, image: pictures.get(`${s.message_id}:${s.ordinal}`) ?? null,
      ...(s.passage === 'region' && s.quad_json !== null ? { quad: JSON.parse(s.quad_json) as number[] } : {}),
    });
    const selectionBySeq = new Map(rows.map((m) => [m.seq, (sources.get(m.id) ?? []).some((s) => s.role === 'attached')] as const));
    const proposals = proposalsOf(this.db, rows.filter((m) => m.role === 'tutor').map((m) => m.id));
    const messages = rows.map((m): MessageView => {
      const own = sources.get(m.id) ?? [];
      return {
        id: m.id, seq: m.seq, role: m.role, kind: m.kind, text: m.text, status: m.status, stopReason: m.stop_reason, errorCode: m.error_code, agent: m.agent, createdAt: m.created_at,
        passages: own.filter((s) => s.role === 'attached').map(passage),
        sources: own.filter((s) => s.role === 'cited').map(chip),
        tools: (tools.get(m.id) ?? []).map((t) => toToolChip(t, selectionBySeq.get(m.seq - 1) === true)),
        sent: m.sent_json === null ? null : (JSON.parse(m.sent_json) as SentScope),
        unverified: null,
        proposals: proposals.get(m.id) ?? [],
      };
    });
    return { session: toSummary(summary), item, materials: this.materials(id), messages };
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
      const swept = attachedAnchorsOf(this.db, purged);
      const del = this.db.prepare('DELETE FROM conversations WHERE id = ?');
      for (const id of purged) del.run(id);
      sweepAnchors(this.db, swept);
      return { interrupted, purged };
    })();
  }

  /**
   * What a purge takes besides the items: their live sessions, their live annotations, apart their live check questions (a check question is no
   * 필기, so "필기 N개" counts none — M9b P-12; P-17 counted them together), and how many of the items hold any of them.
   */
  purgeCount(input: { variant: PurgeVariant; itemIds: readonly string[] }): { sessions: number; annotations: number; cards: number; items: number } {
    const i = parse(purgeCountSchema, input);
    if (i.variant === 'collections') return { sessions: 0, annotations: 0, cards: 0, items: 0 };
    const of = i.variant === 'empty' ? `SELECT id FROM items WHERE deleted_at IS NOT NULL` : `SELECT value FROM json_each(@ids)`;
    const args = i.variant === 'empty' ? {} : { ids: JSON.stringify(i.itemIds) };
    return this.db.prepare(`
      WITH target(id) AS (${of}),
      s AS (SELECT item_id FROM conversations WHERE deleted_at IS NULL AND item_id IN target),
      n AS (SELECT item_id FROM annotations WHERE deleted_at IS NULL AND item_id IN target),
      c AS (SELECT item_id FROM cards WHERE deleted_at IS NULL AND item_id IN target)
      SELECT (SELECT COUNT(*) FROM s) AS sessions, (SELECT COUNT(*) FROM n) AS annotations, (SELECT COUNT(*) FROM c) AS cards,
             (SELECT COUNT(DISTINCT item_id) FROM (SELECT item_id FROM s UNION ALL SELECT item_id FROM n UNION ALL SELECT item_id FROM c)) AS items`)
      .get(args) as { sessions: number; annotations: number; cards: number; items: number };
  }
}

export interface BeginTurnResult { conversationId: string; userMessageId: string; tutorMessageId: string; created: boolean }
