import { z } from 'zod';
import { agentIdSchema, type AgentId } from './agents';
import { audioAnchor, pdfPageAnchor, pdfRegionAnchor, pdfSpanAnchor, videoAnchor, type AudioAnchor, type PdfPageAnchor, type VideoAnchor } from './anchors';
import { PARAGRAPH_LIMITS, PDF_TEXT_EXTRACTOR, PDF_TEXT_EXTRACTOR_V1 } from './body-search';
import type { UnverifiedCite } from './citations';
import type { ErrorCode } from './errors';
import type { ItemType } from './library';
import { SUBTITLE_PARSER } from './subtitles';

/** A day or more is not a recording's time. */
export const DAY_MS = 86_400_000;

export const TUTOR_TOOLS = ['get_context', 'get_outline', 'read_pdf_pages', 'read_transcript', 'search_materials', 'propose'] as const;
export type TutorTool = (typeof TUTOR_TOOLS)[number];
export const TOOL_OUTCOMES = ['ok', 'limited', 'duplicate', 'refused', 'failed', 'pending'] as const;
export type ToolOutcome = (typeof TOOL_OUTCOMES)[number];
export type MessageStatus = 'streaming' | 'complete' | 'failed' | 'stopped';
export const STOP_REASONS = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled', 'too_long', 'interrupted'] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export const MATERIAL_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'] as const;
export type MaterialKey = (typeof MATERIAL_KEYS)[number];
export const materialKeySchema = z.enum(MATERIAL_KEYS);
/** A key is never given twice in a session, so the next is the letter after the last one ever used (not the first gap); null once Z is taken. */
export function nextMaterialKey(used: readonly MaterialKey[]): MaterialKey | null {
  const last = used.reduce((m, k) => Math.max(m, MATERIAL_KEYS.indexOf(k)), -1);
  return MATERIAL_KEYS[last + 1] ?? null;
}

export const TUTOR_LIMITS = {
  pagesPerCall: 5, charsPerCall: 24_000, charsPerPage: 12_000, pagesPerTurn: 40, outlineEntries: 300, outlineTitle: 300, outlineDepth: 8,
  selectionChars: 4_000, questionChars: 8_000, replayChars: 16_000, answerChars: 100_000, saveEveryMs: 2_000, saveEveryChars: 2_000,
  textBatchMs: 33, pendingWaitMs: 10_000, sessionTitle: 200,
  /** A transcript read: the span it may ask for, the cues one call lists (duplicates too) and the new cues one turn may read in all. */
  transcriptWindowMs: 600_000, cuesPerCall: 400, cuesPerTurn: 2_000,
  idleCloseMs: 300_000, // a Claude process group holds 315–433 MB, so five minutes, not ten
  /** What one question may carry (passages, images, the characters of each and of all) and what the session's basket and search may hold. */
  passagesPerQuestion: 8, imagesPerQuestion: 4, passageChars: 4_000, passagesChars: 16_000, cuesPerPassage: 60, passageQuestionChars: 200,
  materialsPerSession: 5, searchHits: 20, searchSnippet: 240, searchesPerTurn: 10, searchQuery: 200,
  proposalsPerTurn: 4, proposalAtChars: 40, proposalNoteChars: 2_000, proposalQuestionChars: 500, proposalAnswerChars: 1_000,
} as const;

/** The picture a question carries (a frame or a region): its longest side, the JPEG quality and its retry, and the most bytes sent. */
export const IMAGE_LIMITS = { maxSide: 1280, quality: 0.85, retryQuality: 0.7, maxBytes: 1_048_576 } as const;
export type TimeMedia = 'video' | 'audio';

export const TUTOR_TIMEOUTS = {
  initializeMs: 20_000, sessionMs: 30_000, firstUpdateMs: 90_000, betweenMs: 180_000, turnMs: 900_000,
  cancelGraceMs: 3_000, // a cancel took 91 ms on the dev server
  termGraceMs: 2_000, probeMs: 20_000, quitMs: 2_000, versionMs: 5_000, loginShellMs: 3_000,
  authStatusMs: 3_000, // how long after initialize the auth status notification is waited for
} as const;

export const CONSENT_VERSION = 1;
export const tutorPrefsSchema = z.object({
  consent: z.object({ version: z.literal(CONSENT_VERSION), at: z.string().min(1).max(64) }).strict().nullable(),
  agent: agentIdSchema.nullable(),
}).strict();
export type TutorPrefs = z.infer<typeof tutorPrefsSchema>;
export const DEFAULT_TUTOR_PREFS: TutorPrefs = { consent: null, agent: null };

const upTo8 = z.number().int().min(0).max(TUTOR_LIMITS.passagesPerQuestion);
export const sentScopeSchema = z.object({
  selection: upTo8, // text and cue passages; an older record's 0 or 1 still reads
  replayedTurns: z.number().int().min(0), preamble: z.boolean(), frame: z.enum(['sent', 'unsupported']).optional(),
  passages: z.object({ text: upTo8, cues: upTo8, regions: upTo8, frames: upTo8 }).strict().optional(),
  imagesUnsent: z.number().int().min(0).max(TUTOR_LIMITS.imagesPerQuestion).optional(),
  materials: z.number().int().min(1).max(TUTOR_LIMITS.materialsPerSession).optional(),
}).strict();
export type SentScope = z.infer<typeof sentScopeSchema>;

export const PASSAGE_KINDS = ['text', 'cues', 'region', 'frame'] as const;
export type PassageKind = (typeof PASSAGE_KINDS)[number];

export interface SourceChip {
  /** The material a cite is of, and the paragraph it names (null for a page cite). */
  key: MaterialKey; para: number | null;
  /** The paragraph's range in the stored page text and its first 16 code points; null for a page cite or a paragraph row that is gone. */
  paragraph: { from: number; to: number; head: string } | null;
  pageIndex: number | null; atMs: number | null; startMs: number | null; frame: boolean;
  label: string; anchorId: string | null; revisionId: string | null; quote: string | null;
}
export interface ToolChip {
  tool: TutorTool; outcome: ToolOutcome; pageFrom: number | null; pageTo: number | null; msFrom: number | null; msTo: number | null; withSelection: boolean;
  /** The read's error code (a failed or refused one): what its chip says went wrong. */
  errorCode: string | null;
  /** The material read, the search asked and how many places it found; null where the tool has none. */
  key: MaterialKey | null; query: string | null; places: number | null;
}
/** One passage a question carried, in the order the user attached it. */
export interface PassageView {
  ordinal: number; kind: PassageKind; key: MaterialKey; label: string; quote: string | null; question: string | null;
  anchorId: string | null; revisionId: string | null; pageIndex: number | null; atMs: number | null; startMs: number | null; /** A run of cues' last end (its time anchor's); null for the others. */ endMs: number | null; image: { width: number; height: number } | null;
  /** A region's rectangle on its page (the anchor's one quad, page space, 8 numbers), for the outline a pressed picture draws; absent for the others. */
  quad?: number[] | null;
}
export type ProposalKind = 'note' | 'check';
export type ProposalState = 'pending' | 'accepted' | 'dismissed';
export type ProposalPlace =
  | { kind: 'page'; pageIndex: number; para: number | null; paragraph: { from: number; to: number; head: string } | null }
  | { kind: 'time'; atMs: number; startMs: number };
export interface ProposalView {
  ordinal: number; kind: ProposalKind; key: MaterialKey; label: string; place: ProposalPlace; anchorId: string | null; revisionId: string | null;
  note: { text: string } | null; check: { question: string; answer: string } | null; state: ProposalState;
  /** What accepting made and whether it is still there; null before, and once its row was swept (the state stays 'accepted'). */
  result: { kind: 'annotation' | 'card'; id: string; live: boolean } | null;
}
/**
 * An accepted proposal whose note, time memo or check question was deleted since (deleted, or swept with the result columns cleared): the card's
 * line under the answer and the session export both say "저장한 … 지웠습니다" for it (spec 13.5, 13.11), never "저장했습니다" or "저장함".
 */
export const savedThenDeleted = (p: Pick<ProposalView, 'state' | 'result'>): boolean => p.state === 'accepted' && (p.result === null || !p.result.live);
export interface MessageView {
  id: string; seq: number; role: 'user' | 'tutor'; kind: 'question' | 'reground' | 'answer'; text: string; status: MessageStatus;
  stopReason: StopReason | null; errorCode: ErrorCode | null; agent: AgentId | null; createdAt: string;
  passages: PassageView[]; sources: SourceChip[]; tools: ToolChip[]; sent: SentScope | null;
  /** What the answer cited that no stored source holds, with the reason; null while it streams (the thread fills it). */
  unverified: UnverifiedCite[] | null;
  proposals: ProposalView[];
}
export interface SessionSummary {
  id: string; itemId: string; title: string; renamed: boolean; agent: AgentId; mixedAgents: boolean; createdAt: string; updatedAt: string;
  /** The active materials and their titles in key order; itemId stays the home. */
  materials: number; materialTitles: string[];
}
export type SessionMaterialState = 'active' | 'removed' | 'trashed' | 'purged';
/** A row's state from what is stored: a removed row is removed, one whose item is gone is purged, then the item's trash decides. */
export function materialState(row: { removedAt: string | null; itemId: string | null; itemDeletedAt: string | null }): SessionMaterialState {
  return row.removedAt !== null ? 'removed' : row.itemId === null ? 'purged' : row.itemDeletedAt !== null ? 'trashed' : 'active';
}
/**
 * The session's five (spec 5.1) counts the materials that are, or can come back as, active: active and trashed (a restore returns them).
 * Removed ones are out by the user's choice, and a purged one can never come back, so neither takes a slot. Main and the picker use this one rule.
 */
export const countsTowardLimit = (state: SessionMaterialState): boolean => state === 'active' || state === 'trashed';
export const countedMaterials = <T extends { state: SessionMaterialState }>(materials: readonly T[]): T[] => materials.filter((m) => countsTowardLimit(m.state));
export interface SessionMaterial {
  key: MaterialKey; itemId: string | null; title: string; type: 'pdf' | 'video' | 'audio' | null; revisionId: string | null;
  state: SessionMaterialState; home: boolean; addedAt: string;
  /**
   * A recording's length as main knows it (null when it has none or cannot be read), told by the thread of a session with several materials so
   * a clock of another material is written by that material's length; absent from the rows a single-material thread or the repository gives.
   */
  durationMs?: number | null;
}
export interface SessionThread { session: SessionSummary; item: { id: string; title: string }; materials: SessionMaterial[]; messages: MessageView[] }
export interface SessionHit { session: SessionSummary; home: { id: string; title: string; type: ItemType }; others: number }
export interface RecentSessions { groups: Array<{ item: { id: string; title: string; type: ItemType }; sessions: SessionSummary[] }> }
export type TutorTurnEvent = { conversationId: string; messageId: string } & (
  | { kind: 'text'; append: string }
  | { kind: 'tool'; chip: ToolChip; running: boolean }
  | { kind: 'proposal'; proposal: ProposalView }
  | { kind: 'done'; status: 'complete' | 'stopped'; stopReason: StopReason | null; sources: SourceChip[]; unverified: UnverifiedCite[] }
  | { kind: 'failed'; phase: 'before' | 'during'; code: ErrorCode });
/** tutor:ask's answer: the rows it wrote, or the other session's answer this question waits for (no row written). */
export type TutorAskAnswer = { conversationId: string; userMessageId: string; tutorMessageId: string } | { busyWith: { conversationId: string; messageId: string } };
export interface SessionsChanged { reason: 'created' | 'updated' | 'renamed' | 'deleted' | 'restored' | 'materials'; itemIds: string[]; conversationIds: string[] }

/** What get_context says of a document: the numbers it can tell, and whether its outline is known yet (a document off screen may not be read yet). */
export interface PdfContext { key: MaterialKey; kind: 'pdf'; pageCount: number; readerPage: number | null; outline: 'known' | 'unknown' }
/** What get_context says of a recording: the numbers may be unknown for a material off screen; what is attached is in the passages. */
export interface TimeContext {
  key: MaterialKey; kind: 'time'; media: TimeMedia; durationMs: number | null; readerMs: number | null;
  track: { language: string | null; cues: number } | null; current: string | null;
}
/** A cue a transcript read returned, with the time cite the tutor may write for it. */
export interface TranscriptCue { anchor: { kind: TimeMedia; revisionId: string; startMs: number; endMs: number }; label: string; cite: string; duplicate: boolean }

/** What a search's provenance says: the places come from the stored texts by Learn's own rules, not from one file's extraction. */
export const SEARCH_PARSER = 'search-1';
/** A place a search found: a page or paragraph of a document, or a cue; `cite` is what to write once it is read (null for a page with no paragraph marks yet). */
export interface SearchHit {
  key: MaterialKey; anchor: PdfPageAnchor | VideoAnchor | AudioAnchor; label: string;
  /** The token to cite after reading it; null for a page with no paragraph marks yet. */
  cite: string | null; para: number | null; text: string;
}

/**
 * What a tool returns (sent, so strict): read_pdf_pages' pages, get_context's context, get_outline's outline, read_transcript's cues,
 * search_materials' places (that one has no item) or the proposal propose made (its number in the answer, 1–4).
 */
export type TutorEnvelope = {
  tool: TutorTool;
  item?: { id: string; title: string; key: MaterialKey };
  /** paragraphs: how many paragraph blocks the page came as (null: the page came whole). */
  pages?: Array<{ anchor: PdfPageAnchor; label: string; cite: string; text: string | null; duplicate: boolean; truncated: boolean; paragraphs: number | null }>;
  context?: { onScreen: MaterialKey; materials: Array<PdfContext | TimeContext>; passages: Array<{ n: number; key: MaterialKey; label: string }> };
  outline?: Array<{ title: string; depth: number; page: number | null; cite: string | null }>;
  transcript?: { text: string | null; cues: TranscriptCue[] };
  hits?: SearchHit[];
  proposal?: { n: number; kind: ProposalKind; label: string };
  returned: number;
  total: number;
  limited: boolean;
  next: { from: number } | { from_ms: number } | null;
  provenance: { revisionId: string; sha256: string; parser: typeof PDF_TEXT_EXTRACTOR_V1 | typeof PDF_TEXT_EXTRACTOR | typeof SUBTITLE_PARSER } | { parser: typeof SEARCH_PARSER };
};
const timeMedia = z.enum(['video', 'audio']);
const pdfContext = z.object({
  key: materialKeySchema, kind: z.literal('pdf'), pageCount: z.number().int().min(1).max(1_000_000), readerPage: z.number().int().min(1).nullable(), outline: z.enum(['known', 'unknown']),
}).strict();
const timeContext = z.object({
  key: materialKeySchema, kind: z.literal('time'), media: timeMedia, durationMs: z.number().int().min(0).max(DAY_MS).nullable(), readerMs: z.number().int().min(0).max(DAY_MS).nullable(),
  track: z.object({ language: z.string().nullable(), cues: z.number().int() }).strict().nullable(), current: z.string().nullable(),
}).strict();
const envelopeContext = z.object({
  onScreen: materialKeySchema,
  materials: z.array(z.union([pdfContext, timeContext])).min(1).max(TUTOR_LIMITS.materialsPerSession),
  passages: z.array(z.object({ n: z.number().int().min(1), key: materialKeySchema, label: z.string() }).strict()).max(TUTOR_LIMITS.passagesPerQuestion),
}).strict();
const transcriptCue = z.object({
  anchor: z.object({ kind: timeMedia, revisionId: z.string(), startMs: z.number().int(), endMs: z.number().int() }).strict(),
  label: z.string(), cite: z.string(), duplicate: z.boolean(),
}).strict();
const searchHit = z.object({
  key: materialKeySchema, anchor: z.union([pdfPageAnchor, videoAnchor, audioAnchor]), label: z.string(), cite: z.string().nullable(),
  para: z.number().int().min(1).max(PARAGRAPH_LIMITS.perPage).nullable(), text: z.string(),
}).strict();
export const tutorEnvelope: z.ZodType<TutorEnvelope> = z.object({
  tool: z.enum(TUTOR_TOOLS),
  item: z.object({ id: z.string(), title: z.string(), key: materialKeySchema }).strict().optional(),
  pages: z.array(z.object({
    anchor: pdfPageAnchor, label: z.string(), cite: z.string(), text: z.string().nullable(), duplicate: z.boolean(), truncated: z.boolean(),
    paragraphs: z.number().int().min(1).max(PARAGRAPH_LIMITS.perPage).nullable(),
  }).strict()).optional(),
  context: envelopeContext.optional(),
  outline: z.array(z.object({ title: z.string(), depth: z.number().int(), page: z.number().int().nullable(), cite: z.string().nullable() }).strict()).optional(),
  transcript: z.object({ text: z.string().nullable(), cues: z.array(transcriptCue) }).strict().optional(),
  hits: z.array(searchHit).max(TUTOR_LIMITS.searchHits).optional(),
  proposal: z.object({ n: z.number().int().min(1).max(TUTOR_LIMITS.proposalsPerTurn), kind: z.enum(['note', 'check']), label: z.string().min(1) }).strict().optional(),
  returned: z.number().int(),
  total: z.number().int(),
  limited: z.boolean(),
  next: z.union([z.object({ from: z.number().int() }).strict(), z.object({ from_ms: z.number().int() }).strict()]).nullable(),
  provenance: z.union([
    z.object({ revisionId: z.string(), sha256: z.string(), parser: z.enum([PDF_TEXT_EXTRACTOR_V1, PDF_TEXT_EXTRACTOR, SUBTITLE_PARSER]) }).strict(),
    z.object({ parser: z.literal(SEARCH_PARSER) }).strict(),
  ]),
}).strict().refine(
  (e) => {
    const given = (['pages', 'context', 'outline', 'transcript', 'hits', 'proposal'] as const).filter((k) => e[k] !== undefined);
    const parts: Record<string, string> = { read_pdf_pages: 'pages', get_context: 'context', read_transcript: 'transcript', search_materials: 'hits', propose: 'proposal' };
    const want = parts[e.tool] ?? 'outline';
    return given.length === 1 && given[0] === want;
  },
  { message: 'an envelope holds exactly the part its tool returns' },
).refine(
  // A search names no one material (it reads the stored texts of all of them), so it has no item, no file's provenance and nothing to go on to.
  (e) => (e.tool === 'search_materials') === (e.item === undefined) && (e.tool === 'search_materials') === !('sha256' in e.provenance) && (e.tool !== 'search_materials' || e.next === null),
  { message: 'a search has no item and its own provenance, and no other tool has them' },
);

const nfc = (min: number, max: number) => z.string().normalize('NFC').min(min).max(max);

/** One line the user wrote about one passage (spec 3.1). */
export const passageQuestionSchema = z.string().normalize('NFC').trim().min(1).max(TUTOR_LIMITS.passageQuestionChars).regex(/^[^\r\n]+$/);

/** The reader's own numbers, which main cannot get because it never opens the PDF. */
export const readerSnapshotSchema = z.object({
  pageIndex: z.number().int().min(0),
  pageCount: z.number().int().min(1).max(100_000),
  outline: z.array(z.object({
    title: z.string().max(TUTOR_LIMITS.outlineTitle), depth: z.number().int().min(0).max(TUTOR_LIMITS.outlineDepth), pageIndex: z.number().int().min(0).nullable(),
  }).strict()).max(TUTOR_LIMITS.outlineEntries),
  outlineComplete: z.boolean(),
  outlineTotal: z.number().int().min(0),
}).strict().refine(
  (s) => s.pageIndex < s.pageCount && s.outline.every((e) => e.pageIndex === null || e.pageIndex < s.pageCount),
  { message: 'the reader\'s page and the outline\'s pages are inside the document' },
);
export type ReaderSnapshot = z.input<typeof readerSnapshotSchema>;

/** The recording's own numbers, which main cannot get because it never plays it: where the reader is, how long it is, and the track showing. */
export const timeSnapshotSchema = z.object({
  kind: z.literal('time'),
  timeMs: z.number().int().min(0).max(86_399_999),
  durationMs: z.number().int().min(1).max(DAY_MS),
  trackId: z.uuid().nullable(),
}).strict().refine((s) => s.timeMs <= s.durationMs, { message: 'the reader\'s time is inside the recording' });
export type TimeSnapshot = z.input<typeof timeSnapshotSchema>;
export type MaterialSnapshot = ReaderSnapshot | TimeSnapshot;
export const isTimeSnapshot = (s: MaterialSnapshot): s is TimeSnapshot => 'kind' in s && s.kind === 'time';

/** A region's or a frame's still (the renderer encodes it; main reads only its header). */
export const imageInputSchema = z.object({
  width: z.number().int().min(1).max(IMAGE_LIMITS.maxSide), height: z.number().int().min(1).max(IMAGE_LIMITS.maxSide), data: z.string().min(1).max(1_398_104),
}).strict();
export type ImageInput = z.input<typeof imageInputSchema>;

/**
 * A selected span's anchor as the renderer sends it, bounded like the picture is: each part of the quote up to the basket's 16,000 characters
 * and one quad for each character of a passage at most (a real span has a quad per line). Not in the stored anchor, only at this door.
 */
const boundedSpanAnchor = pdfSpanAnchor.refine(
  (a) => a.quads.length <= TUTOR_LIMITS.passageChars && a.text !== undefined
    && [a.text.quote.exact, a.text.quote.prefix, a.text.quote.suffix].every((q) => q.length <= TUTOR_LIMITS.passagesChars),
  { message: 'a span anchor within the passage limits', path: ['anchor'] },
);

export const passageInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), itemId: z.uuid(), anchor: boundedSpanAnchor, text: nfc(1, TUTOR_LIMITS.passageChars), question: passageQuestionSchema.optional() }).strict(),
  z.object({ kind: z.literal('cues'), itemId: z.uuid(), trackId: z.uuid(), fromCue: z.number().int().min(0), toCue: z.number().int().min(0), question: passageQuestionSchema.optional() }).strict()
    .refine((p) => p.fromCue <= p.toCue && p.toCue <= p.fromCue + TUTOR_LIMITS.cuesPerPassage - 1, { message: 'a run of 1–60 cues', path: ['toCue'] }),
  z.object({ kind: z.literal('region'), itemId: z.uuid(), anchor: pdfRegionAnchor, text: nfc(0, TUTOR_LIMITS.passageChars), image: imageInputSchema, question: passageQuestionSchema.optional() }).strict(),
  z.object({
    kind: z.literal('frame'), itemId: z.uuid(), atMs: z.number().int().min(0), decodedWidth: z.number().int().min(1).max(16_384), decodedHeight: z.number().int().min(1).max(16_384),
    image: imageInputSchema, question: passageQuestionSchema.optional(),
  }).strict(),
]);
export type PassageInput = z.input<typeof passageInputSchema>;

/** sessions:image — the picture an asked message carried at a passage's number (0-based, as many as a question may attach). */
export const sessionsImageInput = z.object({ messageId: z.uuid(), ordinal: z.number().int().min(0).max(7) }).strict();
export type SessionsImageInput = z.input<typeof sessionsImageInput>;
export interface SessionImage { mime: 'image/jpeg'; data: string; width: number; height: number }

export const tutorConsentInput = z.object({ grant: z.literal(true) }).strict();
export const tutorAgentsInput = z.object({ mode: z.enum(['cached', 'recheck', 'research']), agent: agentIdSchema.optional() }).strict()
  .refine((v) => v.mode !== 'recheck' || v.agent !== undefined, { message: 'recheck names its agent', path: ['agent'] });
export const tutorChooseAgentInput = z.object({ agent: agentIdSchema }).strict();
export const tutorViewInput = z.object({ view: z.object({ itemId: z.uuid(), conversationId: z.uuid().nullable() }).strict().nullable() }).strict();
export const tutorWarmInput = z.object({ itemId: z.uuid(), conversationId: z.uuid().nullable() }).strict();
export const tutorAskInput = z.object({
  itemId: z.uuid(),
  conversationId: z.uuid().nullable(),
  text: nfc(0, TUTOR_LIMITS.questionChars),
  passages: z.array(passageInputSchema).max(TUTOR_LIMITS.passagesPerQuestion).default([]),
  materials: z.array(z.uuid()).max(TUTOR_LIMITS.materialsPerSession - 1).default([]),
  reader: z.union([readerSnapshotSchema, timeSnapshotSchema]),
}).strict()
  .refine((i) => i.text.trim() !== '' || i.passages.some((p) => p.question !== undefined), { message: 'a question or a passage with its question', path: ['text'] })
  .refine((i) => i.passages.filter((p) => p.kind === 'region' || p.kind === 'frame').length <= TUTOR_LIMITS.imagesPerQuestion, { message: 'four pictures at most', path: ['passages'] })
  .refine((i) => i.materials.length === 0 || (i.conversationId === null && new Set(i.materials).size === i.materials.length && !i.materials.includes(i.itemId)), { message: 'pending materials belong to a new session, once each', path: ['materials'] });
export const tutorStopInput = z.object({ messageId: z.uuid() }).strict();
/** Resend and reground: the failed or doubted answer, and the reader as it is now. */
export const tutorRetryInput = z.object({ messageId: z.uuid(), itemId: z.uuid(), reader: z.union([readerSnapshotSchema, timeSnapshotSchema]) }).strict();
export const sessionsListInput = z.object({ itemId: z.uuid() }).strict();
/** sessions:get, delete and restore. */
export const sessionIdInput = z.object({ conversationId: z.uuid() }).strict();
export const sessionsExportInput = sessionIdInput;
export const sessionsRenameInput = z.object({
  conversationId: z.uuid(),
  title: z.string().normalize('NFC').trim().min(1).max(TUTOR_LIMITS.sessionTitle).nullable(),
}).strict();
export const sessionsAddMaterialInput = z.object({ conversationId: z.uuid(), itemId: z.uuid() }).strict();
export const sessionsRemoveMaterialInput = z.object({ conversationId: z.uuid(), key: materialKeySchema }).strict();
export const sessionsSearchInput = z.object({ query: z.string().normalize('NFC').min(1).max(200) }).strict();

export type TutorConsentInput = z.input<typeof tutorConsentInput>;
export type TutorAgentsInput = z.input<typeof tutorAgentsInput>;
export type TutorChooseAgentInput = z.input<typeof tutorChooseAgentInput>;
export type TutorViewInput = z.input<typeof tutorViewInput>;
export type TutorWarmInput = z.input<typeof tutorWarmInput>;
export type TutorAskInput = z.input<typeof tutorAskInput>;
export type TutorStopInput = z.input<typeof tutorStopInput>;
export type TutorRetryInput = z.input<typeof tutorRetryInput>;
export type SessionsListInput = z.input<typeof sessionsListInput>;
export type SessionIdInput = z.input<typeof sessionIdInput>;
export type SessionsExportInput = z.input<typeof sessionsExportInput>;
export type SessionsRenameInput = z.input<typeof sessionsRenameInput>;
export type SessionsAddMaterialInput = z.input<typeof sessionsAddMaterialInput>;
export type SessionsRemoveMaterialInput = z.input<typeof sessionsRemoveMaterialInput>;
export type SessionsSearchInput = z.input<typeof sessionsSearchInput>;
