import { z } from 'zod';
import {
  ANNOTATION_LIMITS, LearnError, TUTOR_LIMITS, materialKeySchema, proposalBodySchema, storedProposalPlace,
  type AnnotationColor, type MaterialKey, type ProposalBody, type ProposalKind, type ProposalPlace, type ProposalState, type ProposalView, type SourceAnchor,
  type StoredProposalPlace, type TimeMedia,
} from '@learn/domain';
import { pageAnchorIn, timeAnchorIn } from './anchors-repository';
import { checkAnnotationRoom, writeAnnotationRow, writeCardRow } from './annotations-repository';
import { paragraphOfChunk } from './chunk-paragraph';
import type { Db } from './connection';
import { OWN_REVISION } from './conversations-repository';

export interface AddProposalInput {
  messageId: string; kind: ProposalKind; key: MaterialKey; label: string; body: ProposalBody; place: StoredProposalPlace;
  /** The place's shared anchor, found or made here (13.4): the page's (pageAnchorIn) or the cue's span (timeAnchorIn). */
  anchor: { kind: 'page'; revisionId: string; pageIndex: number } | { kind: 'time'; media: TimeMedia; revisionId: string; startMs: number; endMs: number };
}
export type AddProposalResult = { ok: true; view: ProposalView } | { ok: false; code: 'PROPOSAL_BUDGET' };
export interface DecideInput { messageId: string; ordinal: number; action: 'accept' | 'dismiss' | 'restore'; edited?: ProposalBody }
export interface DecideDeps { color: AnnotationColor; newId(): string; now: string }
export interface Decided { view: ProposalView; changed: { itemId: string; ids: string[] } | null }

// The words of the renderer's disabled reasons, so a refusal and a greyed button say the same.
const BAD = '세션 요청이 올바르지 않습니다.';
const GONE = '제안을 찾을 수 없습니다.';
const STREAMING = '답을 받는 중입니다.';
const STALE = '다른 곳에서 바뀐 제안입니다.';
const REMOVED = '이 자료는 이 세션에서 뺐습니다.';
const PURGED = '삭제된 자료입니다.';
const TRASHED = '이 자료가 휴지통에 있습니다.';
const MISFIT = '이 자료에 맞지 않는 자리입니다.';

const idSchema = z.string().min(1).max(64);
const timeSchema = z.string().min(1).max(64);
const ms = z.number().int().min(0);
const addSchema = z.object({
  messageId: idSchema, kind: z.enum(['note', 'check']), key: materialKeySchema, label: z.string().min(1).max(32), body: z.unknown(), place: storedProposalPlace,
  anchor: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('page'), revisionId: z.uuid(), pageIndex: z.number().int().min(0) }).strict(),
    z.object({ kind: z.literal('time'), media: z.enum(['video', 'audio']), revisionId: z.uuid(), startMs: ms, endMs: ms }).strict(),
  ]),
}).strict().refine((i) => (i.place.kind === 'page'
  ? i.anchor.kind === 'page' && i.anchor.pageIndex === i.place.pageIndex
  : i.anchor.kind === 'time' && i.anchor.startMs === i.place.startMs && i.anchor.endMs === i.place.endMs), { message: 'the anchor is the place\'s own' });
const decideSchema = z.object({
  messageId: idSchema, ordinal: z.number().int().min(0).max(TUTOR_LIMITS.proposalsPerTurn - 1), action: z.enum(['accept', 'dismiss', 'restore']), edited: z.unknown().optional(),
}).strict().refine((i) => i.edited === undefined || i.action === 'accept', { message: 'edited goes with accept only' });
/** What the user may save after editing: a note up to the annotation limit, a question and an answer up to the proposal's own; each of its kind only. */
const editedSchema: { [K in ProposalKind]: z.ZodType<ProposalBody> } = {
  note: z.object({ text: z.string().normalize('NFC').trim().min(1).max(ANNOTATION_LIMITS.textChars) }).strict(),
  check: proposalBodySchema.check,
};
const bodySchema = proposalBodySchema as { [K in ProposalKind]: z.ZodType<ProposalBody> };

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new LearnError('VALIDATION_FAILED', BAD);
  return r.data;
}
const refuse = (message: string): never => { throw new LearnError('VALIDATION_FAILED', message); };

interface ProposalRow {
  message_id: string; ordinal: number; kind: ProposalKind; material_key: MaterialKey; anchor_id: string | null; revision_id: string | null; place_json: string; label: string;
  body_json: string; state: ProposalState; annotation_id: string | null; card_id: string | null; annotation_live: number; card_live: number;
}
const SELECT = `SELECT p.message_id, p.ordinal, p.kind, p.material_key, p.anchor_id, a.revision_id, p.place_json, p.label, p.body_json, p.state, p.annotation_id, p.card_id,
  n.deleted_at IS NULL AS annotation_live, c.deleted_at IS NULL AS card_live
  FROM message_proposals p LEFT JOIN anchors a ON a.id = p.anchor_id LEFT JOIN annotations n ON n.id = p.annotation_id LEFT JOIN cards c ON c.id = p.card_id`;

/** The stored place and body, or undefined (warning with the row's address) when either no longer reads, so one bad row never hides the others. */
function storedOf(r: { message_id: string; ordinal: number; kind: ProposalKind; place_json: string; body_json: string }): { place: StoredProposalPlace; body: ProposalBody } | undefined {
  try {
    const place = storedProposalPlace.safeParse(JSON.parse(r.place_json));
    const body = Object.hasOwn(bodySchema, r.kind) ? bodySchema[r.kind].safeParse(JSON.parse(r.body_json)) : undefined;
    if (place.success && body?.success) return { place: place.data, body: body.data };
  } catch {
    // falls through to the warning
  }
  console.warn('PROPOSAL_INVALID', r.message_id, r.ordinal);
  return undefined;
}

/** The proposals of these messages in ordinal order, as the thread and the card draw them (one query). */
export function proposalsOf(db: Db, messageIds: readonly string[]): Map<string, ProposalView[]> {
  const out = new Map<string, ProposalView[]>();
  if (messageIds.length === 0) return out;
  const rows = db.prepare(`${SELECT} WHERE p.message_id IN (SELECT value FROM json_each(?)) ORDER BY p.message_id, p.ordinal`).all(JSON.stringify(messageIds)) as ProposalRow[];
  const paragraphs = new Map<number, ReturnType<typeof paragraphOfChunk>>();
  const paragraphOf = (chunkId: number | null) => {
    if (chunkId === null) return null;
    if (!paragraphs.has(chunkId)) paragraphs.set(chunkId, paragraphOfChunk(db, chunkId));
    return paragraphs.get(chunkId) ?? null;
  };
  for (const r of rows) {
    const stored = storedOf(r);
    if (!stored) continue;
    const place: ProposalPlace = stored.place.kind === 'page'
      ? { kind: 'page', pageIndex: stored.place.pageIndex, para: stored.place.para, paragraph: paragraphOf(stored.place.chunkId) }
      : { kind: 'time', atMs: stored.place.atMs, startMs: stored.place.startMs };
    // The result columns are cleared when the row they name is swept: the state stays accepted, with nothing to point at.
    const result: ProposalView['result'] = r.state !== 'accepted' ? null
      : r.annotation_id !== null ? { kind: 'annotation', id: r.annotation_id, live: r.annotation_live === 1 }
      : r.card_id !== null ? { kind: 'card', id: r.card_id, live: r.card_live === 1 } : null;
    const view: ProposalView = {
      ordinal: r.ordinal, kind: r.kind, key: r.material_key, label: r.label, place, anchorId: r.anchor_id, revisionId: r.revision_id,
      note: r.kind === 'note' ? stored.body as { text: string } : null, check: r.kind === 'check' ? stored.body as { question: string; answer: string } : null, state: r.state, result,
    };
    const list = out.get(r.message_id);
    if (list) list.push(view);
    else out.set(r.message_id, [view]);
  }
  return out;
}

function viewOf(db: Db, messageId: string, ordinal: number): ProposalView {
  const view = proposalsOf(db, [messageId]).get(messageId)?.find((p) => p.ordinal === ordinal);
  if (!view) throw new LearnError('NOT_FOUND', GONE);
  return view;
}

/** One transaction: the answer must be a tutor message still streaming (NOT_FOUND otherwise); with four proposals already it is the budget; else the next ordinal (0–3). */
export function addProposal(db: Db, input: AddProposalInput, now: string): AddProposalResult {
  const i = parse(addSchema, input);
  const body = parse(bodySchema[i.kind], i.body);
  const at = parse(timeSchema, now);
  return db.transaction((): AddProposalResult => {
    const answer = db.prepare(`SELECT conversation_id FROM messages WHERE id = ? AND role = 'tutor' AND status = 'streaming'`).get(i.messageId) as { conversation_id: string } | undefined;
    if (!answer) throw new LearnError('NOT_FOUND', '받는 중인 답을 찾을 수 없습니다.');
    // The tool verified the place against the session's materials; the row never names another material's file or a place of the wrong kind.
    const material = db.prepare(`SELECT cm.item_id, i.type FROM conversation_materials cm JOIN items i ON i.id = cm.item_id WHERE cm.conversation_id = ? AND cm.key = ?`)
      .get(answer.conversation_id, i.key) as { item_id: string; type: string } | undefined;
    const fits = i.anchor.kind === 'page' ? material?.type === 'pdf' : material?.type === i.anchor.media;
    if (!material || !fits || db.prepare(OWN_REVISION).pluck().get(material.item_id, i.anchor.revisionId) !== 1) return refuse(MISFIT);
    const ordinal = db.prepare('SELECT COUNT(*) FROM message_proposals WHERE message_id = ?').pluck().get(i.messageId) as number;
    if (ordinal >= TUTOR_LIMITS.proposalsPerTurn) return { ok: false, code: 'PROPOSAL_BUDGET' };
    const anchor = i.anchor.kind === 'page'
      ? pageAnchorIn(db, i.anchor.revisionId, i.anchor.pageIndex)
      : timeAnchorIn(db, i.anchor.media, i.anchor.revisionId, i.anchor.startMs, i.anchor.endMs);
    db.prepare(`INSERT INTO message_proposals (message_id, ordinal, kind, material_key, anchor_id, place_json, label, body_json, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
      .run(i.messageId, ordinal, i.kind, i.key, anchor.id, JSON.stringify(i.place), i.label, JSON.stringify(body), at);
    return { ok: true, view: viewOf(db, i.messageId, ordinal) };
  })();
}

interface DecideRow {
  message_id: string; ordinal: number; kind: ProposalKind; material_key: MaterialKey; anchor_id: string | null; place_json: string; body_json: string; state: ProposalState;
  status: string; conversation_id: string; session_deleted: string | null;
}

/**
 * Accept, dismiss or restore one proposal in one transaction (spec 13.6). Checked in order: the row and its live session (NOT_FOUND), an answer
 * still streaming, the state (VERSION_CONFLICT), then for an accept the material, the place and the edited text. Accepting writes a page note with
 * its paragraph, a time memo at the cue's start or a card, each on an anchor of its own, and names it on the row.
 */
export function decideProposal(db: Db, input: DecideInput, d: DecideDeps): Decided {
  const i = parse(decideSchema, input);
  const at = parse(timeSchema, d.now);
  return db.transaction((): Decided => {
    const row = db.prepare(`SELECT p.message_id, p.ordinal, p.kind, p.material_key, p.anchor_id, p.place_json, p.body_json, p.state, m.status, m.conversation_id, c.deleted_at AS session_deleted
                            FROM message_proposals p JOIN messages m ON m.id = p.message_id JOIN conversations c ON c.id = m.conversation_id
                            WHERE p.message_id = ? AND p.ordinal = ?`).get(i.messageId, i.ordinal) as DecideRow | undefined;
    const stored = row && storedOf(row);
    if (!row || !stored || row.session_deleted !== null) throw new LearnError('NOT_FOUND', GONE);
    if (row.status === 'streaming') return refuse(STREAMING);
    if (row.state !== (i.action === 'restore' ? 'dismissed' : 'pending')) throw new LearnError('VERSION_CONFLICT', STALE);
    if (i.action !== 'accept') {
      const dismiss = i.action === 'dismiss';
      db.prepare('UPDATE message_proposals SET state = ?, decided_at = ? WHERE message_id = ? AND ordinal = ?').run(dismiss ? 'dismissed' : 'pending', dismiss ? at : null, i.messageId, i.ordinal);
      return { view: viewOf(db, i.messageId, i.ordinal), changed: null };
    }

    const m = db.prepare(`SELECT cm.item_id, cm.removed_at, i.type, i.deleted_at FROM conversation_materials cm LEFT JOIN items i ON i.id = cm.item_id WHERE cm.conversation_id = ? AND cm.key = ?`)
      .get(row.conversation_id, row.material_key) as { item_id: string | null; removed_at: string | null; type: string | null; deleted_at: string | null } | undefined;
    if (!m) return refuse(MISFIT);
    if (m.removed_at !== null) return refuse(REMOVED);
    if (m.item_id === null) return refuse(PURGED);
    if (m.deleted_at !== null) return refuse(TRASHED);
    const itemId = m.item_id;
    const revisionId = row.anchor_id === null ? undefined : db.prepare('SELECT revision_id FROM anchors WHERE id = ?').pluck().get(row.anchor_id) as string | undefined;
    if (revisionId === undefined || db.prepare(OWN_REVISION).pluck().get(itemId, revisionId) !== 1) return refuse(MISFIT);
    const place = stored.place;
    const media = m.type === 'video' || m.type === 'audio' ? m.type : null;
    if (place.kind === 'page' ? m.type !== 'pdf' : media === null) return refuse(MISFIT);
    const body = i.edited === undefined ? stored.body : parse(editedSchema[row.kind], i.edited);

    const id = d.newId();
    const anchor: SourceAnchor = place.kind === 'page'
      ? { kind: 'pdf', revisionId, precision: 'page', pageIndex: place.pageIndex }
      : { kind: media as TimeMedia, revisionId, startMs: place.startMs, endMs: place.startMs };
    const base = { id, itemId, anchor, operationId: `proposal:${i.messageId}:${i.ordinal}`, originMessageId: i.messageId, now: at };
    if (row.kind === 'check') {
      const { question, answer } = body as { question: string; answer: string };
      writeCardRow(db, { ...base, question, answer });
    } else {
      const { text } = body as { text: string };
      // main knows no page coordinates (N33): a PDF note sits on its page and names its paragraph, which the reader finds again by range and head.
      const para = place.kind === 'page' && place.para !== null ? paragraphOfChunk(db, place.chunkId) : null;
      const noteBody = place.kind === 'page' && place.para !== null && para !== null && para.to > para.from && para.head !== '' ? { text, para: { index: place.para, ...para } } : { text };
      writeAnnotationRow(db, { ...base, type: place.kind === 'page' ? 'note' : 'memo', color: d.color, body: noteBody });
      checkAnnotationRoom(db, itemId);
    }
    db.prepare(`UPDATE message_proposals SET state = 'accepted', annotation_id = ?, card_id = ?, decided_at = ? WHERE message_id = ? AND ordinal = ?`)
      .run(row.kind === 'note' ? id : null, row.kind === 'check' ? id : null, at, i.messageId, i.ordinal);
    return { view: viewOf(db, i.messageId, i.ordinal), changed: { itemId, ids: [id] } };
  })();
}
