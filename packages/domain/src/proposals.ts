import { z } from 'zod';
import { ANNOTATION_LIMITS } from './annotations';
import { CITE_RE, citeOfMatch, type Cite } from './citations';
import { TUTOR_LIMITS } from './tutor';

/** What place_json holds (spec 13.4). A time place is verified when startMs < atMs + 1000 && atMs < endMs: a cue may start up to 999 ms after the cited second (P-22). */
export type StoredProposalPlace =
  | { kind: 'page'; pageIndex: number; para: number | null; chunkId: number | null }
  | { kind: 'time'; atMs: number; startMs: number; endMs: number };

const pagePlace = z.object({
  kind: z.literal('page'), pageIndex: z.number().int().min(0), para: z.number().int().min(0).max(399).nullable(), chunkId: z.number().int().min(1).nullable(),
}).strict().refine((p) => p.chunkId === null || p.para !== null, { message: 'a chunk needs a paragraph', path: ['chunkId'] });
const timePlace = z.object({
  kind: z.literal('time'), atMs: z.number().int().min(0), startMs: z.number().int().min(0), endMs: z.number().int().min(0),
}).strict().refine((p) => p.startMs < p.atMs + 1000 && p.atMs < p.endMs, { message: 'the cue must hold the cited second' });
export const storedProposalPlace = z.union([pagePlace, timePlace]) as unknown as z.ZodType<StoredProposalPlace>;

export type ProposalBody = { text: string } | { question: string; answer: string };
const body = (max: number) => z.string().normalize('NFC').trim().min(1).max(max);
const checkBody = z.object({ question: body(TUTOR_LIMITS.proposalQuestionChars), answer: body(TUTOR_LIMITS.proposalAnswerChars) }).strict();
/** What the user saves after 고치기: a note up to the annotation limit (not the proposal's), a check question by the proposal's own limits. */
const editedNote = z.object({ text: body(ANNOTATION_LIMITS.textChars) }).strict();
export const proposalBodySchema: { note: z.ZodType<{ text: string }>; check: z.ZodType<{ question: string; answer: string }> } = {
  note: z.object({ text: body(TUTOR_LIMITS.proposalNoteChars) }).strict(),
  check: checkBody,
};
/** The edited body by kind (D-16: NFC, trimmed, at least one character) — the IPC input's `edited` and the repository's read of it are this one shape. */
export const proposalEditedSchema: { note: z.ZodType<{ text: string }>; check: z.ZodType<{ question: string; answer: string }> } = { note: editedNote, check: checkBody };

/** Spec 13.2 ②: `at` trimmed is exactly one cite token (1–40 characters) — its cite (key A when left out) and whether a key was written; null otherwise. */
export function parseProposalAt(at: string): { cite: Cite; keyed: boolean } | null {
  const s = at.trim();
  if (s.length < 1 || s.length > TUTOR_LIMITS.proposalAtChars) return null;
  const m = [...s.matchAll(CITE_RE)];
  if (m.length !== 1 || m[0]!.index !== 0 || m[0]![0].length !== s.length) return null;
  const cite = citeOfMatch(m[0]!);
  return cite === null ? null : { cite, keyed: m[0]![1] !== undefined };
}

export const tutorProposalInput = z.object({
  messageId: z.uuid(),
  ordinal: z.number().int().min(0).max(TUTOR_LIMITS.proposalsPerTurn - 1),
  action: z.enum(['accept', 'dismiss', 'restore']),
  edited: z.union([editedNote, checkBody]).optional(),
}).strict().refine((i) => i.edited === undefined || i.action === 'accept', { message: 'edited goes with accept only', path: ['edited'] });
export type TutorProposalInput = z.input<typeof tutorProposalInput>;
