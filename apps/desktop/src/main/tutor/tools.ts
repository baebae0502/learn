import type { CueRow, SubtitlesRepository, TextRepository, ToolReadInput } from '@learn/db';
import {
  DAY_MS, LearnError, PARAGRAPH_LIMITS, PDF_CHUNKER, PDF_TEXT_EXTRACTOR, PDF_TEXT_EXTRACTOR_V1, SUBTITLE_PARSER, TUTOR_LIMITS, TUTOR_TOOLS, citeToken, formatClock, timeCiteToken,
  type BodyTextFailure, type MaterialKey, type PdfContext, type TimeContext, type ToolChip, type ToolOutcome, type TutorEnvelope, type TutorTool,
} from '@learn/domain';
import { z } from 'zod';
import { mainStrings } from '../strings';
import { wrapMaterial } from './boundary';
import { outlineOf } from './facts';
import { searchMaterials } from './search';
import {
  guardToolArgs, materialOfArgs, scopeKeys, toolsOf, type AcpScope, type ActiveTurn, type PdfMaterial, type ScopeMaterial, type TimeMaterial, type TurnPassage,
} from './scope';

export { toolsOf };

const page = z.number().int().min(1).max(100_000);
const item = z.uuid().optional();
/** The material a call names by its key: one capital letter, A when left out (spec 6.3). */
const material = z.string().regex(/^[A-Z]$/).optional();
/**
 * The characters an agent's text may not hold: C0 but tab, newline and return (they only separate words and lines), DEL and C1 (U+0080–U+009F) —
 * NUL breaks FTS5 and SQLite's length(), and a search's query and an accepted proposal's text both reach an index —, and the bidi controls (ALM,
 * LRM · RLM, the embeddings and overrides LRE … RLO, the isolates LRI … PDI), which would turn the card's, the saved note's and the exported
 * file's text around.
 */
const REFUSED_IN_AGENT_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/;
/** Whether an agent's text holds a character it may not (above): the one check `search_materials` and `propose` share. */
export const refusedInAgentText = (text: string): boolean => REFUSED_IN_AGENT_TEXT.test(text);
/** A text the agent writes: NFC, 1 to `max` characters, refused when it holds a character it may not (refusedInAgentText). */
const agentText = (max: number) => z.string().normalize('NFC').min(1).max(max).refine((q) => !refusedInAgentText(q), { message: 'no control characters' });

/** The arguments as Learn reads them: the fields it uses, checked; any other field dropped, not refused. */
export const TOOL_INPUTS = {
  get_context: z.object({ material }),
  get_outline: z.object({ item, material }),
  read_pdf_pages: z.object({ item, material, from: page, to: page.optional() })
    .refine((a) => a.to === undefined || a.to >= a.from, { message: 'to comes after from', path: ['to'] }),
  read_transcript: z.object({ item, material, from_ms: z.number().int().min(0).max(DAY_MS - 1), to_ms: z.number().int().min(1).max(DAY_MS).optional() })
    .refine((a) => a.to_ms === undefined || a.to_ms > a.from_ms, { message: 'to_ms comes after from_ms', path: ['to_ms'] }),
  // A control character makes the call a bad one.
  search_materials: z.object({ query: agentText(TUTOR_LIMITS.searchQuery), material }),
  // One object, not a union of the two kinds: an MCP inputSchema must be of type object, and a union is written as anyOf.
  propose: z.object({
    kind: z.enum(['note', 'check']),
    at: z.string().min(1).max(TUTOR_LIMITS.proposalAtChars),
    text: agentText(TUTOR_LIMITS.proposalNoteChars).optional(),
    question: agentText(TUTOR_LIMITS.proposalQuestionChars).optional(),
    answer: agentText(TUTOR_LIMITS.proposalAnswerChars).optional(),
    material,
    item,
  }).refine((a) => (a.kind === 'note' ? a.text !== undefined : a.question !== undefined && a.answer !== undefined), { message: 'a note needs text; a check question needs question and answer' }),
} satisfies Record<TutorTool, z.ZodObject>;
/** The same shapes strict, for the inputSchema the agent is told. */
export const toolInputSchemas = {
  get_context: TOOL_INPUTS.get_context.strict(),
  get_outline: TOOL_INPUTS.get_outline.strict(),
  read_pdf_pages: TOOL_INPUTS.read_pdf_pages.strict(),
  read_transcript: TOOL_INPUTS.read_transcript.strict(),
  search_materials: TOOL_INPUTS.search_materials.strict(),
  propose: TOOL_INPUTS.propose.strict(),
} satisfies Record<TutorTool, z.ZodObject>;

export const TOOL_DESCRIPTIONS: Record<TutorTool, string> = {
  get_context: 'Where the user is and what they attached, as of the question.',
  get_outline: 'The document\'s table of contents with page numbers.',
  read_pdf_pages: `Text of pages from..to (1-based), at most ${TUTOR_LIMITS.pagesPerCall} pages per call. Each page comes with its cite token.`,
  read_transcript: `Transcript of the recording from from_ms to to_ms (milliseconds from the start; to_ms defaults to from_ms + ${TUTOR_LIMITS.transcriptWindowMs}): `
    + `at most ${TUTOR_LIMITS.transcriptWindowMs / 60_000} minutes, ${TUTOR_LIMITS.cuesPerCall} cues and ${TUTOR_LIMITS.charsPerCall} characters per call. `
    + 'Each cue line starts with its [m:ss] stamp ([h:mm:ss] in a recording of an hour or more); cite a cue as [[tm:ss]].',
  search_materials: 'Find where words appear in this conversation\'s materials (all of them, or one by its key): pages and paragraphs of documents, cues of recordings. '
    + 'Words of three or more letters are matched by an index, two-letter words as written, one-letter words are ignored; every word must appear in the same page or cue. '
    + `At most ${TUTOR_LIMITS.searchHits} places, each with a short snippet and the token to cite once you have read it. `
    + 'A place found here is a lead, not a read: cite it only after read_pdf_pages or read_transcript returns it.',
  propose: 'Propose a note or a check question for the user to save. Learn shows it as a card under your answer; nothing is saved unless the user accepts it. '
    + '`at` is one cite token of a place you read with read_pdf_pages or read_transcript in this answer, exactly as the tool gave it '
    + `(for example [[p42¶3]], [[p42]], [[t18:20]], [[B:p3]]). At most ${TUTOR_LIMITS.proposalsPerTurn} proposals per answer.`,
};

const NAME_THE_MATERIAL = ' Name the material by its key with material (A when left out); get_context lists the keys.';
/**
 * What the agent is told of a tool in this scope: a scope of recordings only has no table of contents, and says so in the listing;
 * with several materials the reading tools end by telling how to name one.
 */
export function toolDescription(tool: TutorTool, scope: Pick<AcpScope, 'materials'>): string {
  const kinds = new Set([...scope.materials.values()].map((m) => m.material.kind));
  const base = tool === 'get_outline' && !kinds.has('pdf') ? 'A recording has no table of contents: this returns an empty list.' : TOOL_DESCRIPTIONS[tool];
  return scope.materials.size > 1 && (tool === 'get_outline' || tool === 'read_pdf_pages' || tool === 'read_transcript') ? `${base}${NAME_THE_MATERIAL}` : base;
}

const READS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const);
/**
 * Each tool's hints, fixed for the app's life: harmless for Claude, and what a later read-only agent needs before it runs a tool unasked. propose
 * leaves a card in the conversation, so calling it is neither read-only nor the same twice; it is allowed without a prompt all the same (isolation.ts).
 */
export const TOOL_ANNOTATIONS = Object.freeze({
  get_context: READS, get_outline: READS, read_pdf_pages: READS, read_transcript: READS, search_materials: READS,
  propose: Object.freeze({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const),
}) satisfies Record<TutorTool, { readOnlyHint: boolean; destructiveHint: false; idempotentHint: boolean; openWorldHint: false }>;

export interface ToolDeps {
  text: Pick<TextRepository, 'pages' | 'stateOf' | 'paragraphs' | 'paragraphsReady' | 'paragraphsFailed' | 'docFacts'>;
  /** What a search asks of the stored texts: where each word lies in a file's pages and in a track's cues, and whether a file has text to search. */
  search: Pick<TextRepository, 'bodyHits' | 'cueHits' | 'stateOf'>;
  cues: Pick<SubtitlesRepository, 'cueRun' | 'cuesAt'>;
  prioritize(sha256: string): void;
  delay(ms: number): Promise<void>;
  now(): number;
}

export interface ToolCallResult {
  isError: boolean;
  /** The one human-readable text block. */
  text: string;
  /** structuredContent, when the MCP version takes it. */
  envelope: TutorEnvelope | null;
  /** The tool_reads row; null when there is no answer to record it on. */
  read: ToolReadInput | null;
}

/** Why a read was not ok, as tool_reads keeps it. */
export type ReadCode =
  | 'BAD_ARGS' | 'OUT_OF_SCOPE' | 'PAGE_BUDGET' | 'TEXT_PENDING' | 'BEYOND_INDEX'
  | 'TEXT_EMPTY' | 'TEXT_LOCKED' | 'TEXT_DAMAGED' | 'TEXT_TOO_LARGE' | 'TEXT_GAVE_UP' | 'TRANSCRIPT_BUDGET' | 'NO_TRANSCRIPT' | 'NO_WORDS' | 'SEARCH_BUDGET'
  | 'UNVERIFIED_PLACE' | 'PROPOSAL_BUDGET';

/** What the model reads: English, like the tool descriptions. */
export const SAY = {
  outside: 'This material is outside this conversation.',
  badArgs: 'Invalid arguments.',
  ended: 'This question has ended; the result was not kept.',
  pending: 'Page text is still being prepared; try again in a moment.',
  noText: (why: string) => `This PDF has no readable text (${why}).`,
  beyond: 'This page is beyond the part of the PDF whose text Learn indexed.',
  budget: `Page budget for this question is used up (${TUTOR_LIMITS.pagesPerTurn} pages). Answer with what you have read.`,
  duplicate: 'already returned earlier in this conversation',
  truncated: `truncated to ${TUTOR_LIMITS.charsPerPage} characters`,
  noOutline: 'No outline: read from page 1 or from the page the user is on.',
  outlineUnknown: 'outline not known yet: read from page 1 or use search_materials',
  outlineCut: `outline shortened to its first ${TUTOR_LIMITS.outlineEntries} entries`,
  outlineLoading: 'outline still loading: some entries have no page yet',
  noTranscript: 'This recording has no subtitles, so it has no transcript to read.',
  transcriptBudget: `Transcript budget for this question is used up (${TUTOR_LIMITS.cuesPerTurn} cues). Answer with what you have read.`,
  noSubtitles: 'subtitles: none — read_transcript has nothing to read',
  noTimeOutline: 'No outline: a recording has no table of contents. Read the transcript with read_transcript from the user\'s time.',
  citeTime: 'To cite a time, read the transcript there with read_transcript first.',
  noCues: (from: string, to: string) => `no cues between ${from} and ${to}`,
  passagesNote: '(their text and the user\'s questions about them are in the prompt)',
  imageUnsent: ', but this agent cannot take images, so it was not sent',
  noWords: 'Search needs a word of two or more letters.',
  searchBudget: `Search budget for this question is used up (${TUTOR_LIMITS.searchesPerTurn} searches). Answer with what you have read.`,
  searchLeads: 'these places are leads, not reads: a place can be cited only after read_pdf_pages or read_transcript returns it',
  searchMore: 'more places match: narrow the query or name one material',
  citeKeyed: 'Cite with the material\'s key: [[A:p42¶3]], [[B:t18:20]]. Read a place with read_pdf_pages or read_transcript before citing it: search_materials only shows where to read.',
  proposeAt: 'at must be one cite token such as [[p42]] or [[t18:20]].',
  unverifiedPlace: (at: string) => `Learn could not verify ${at} in this answer: read it with read_pdf_pages (or read_transcript) first, then propose again.`,
  proposalBudget: `This answer already has ${TUTOR_LIMITS.proposalsPerTurn} proposals.`,
  /** `what` is "a note on page 42 ¶3", "a check question on 18:20" or "a note on material B, page 3". */
  proposed: (what: string, n: number) => `Proposed ${what} (card ${n} of this answer). The user decides whether to save it.`,
} as const;

export const NO_TEXT: Record<'empty' | BodyTextFailure, { why: string; code: ReadCode }> = {
  empty: { why: 'no text layer', code: 'TEXT_EMPTY' },
  locked: { why: 'password-protected', code: 'TEXT_LOCKED' },
  damaged: { why: 'damaged', code: 'TEXT_DAMAGED' },
  'too-large': { why: 'too large', code: 'TEXT_TOO_LARGE' },
  'gave-up': { why: 'could not be read', code: 'TEXT_GAVE_UP' },
};

const PENDING_POLL_MS = 250;

type ReadArgs = z.infer<typeof TOOL_INPUTS.read_pdf_pages>;
type TranscriptArgs = z.infer<typeof TOOL_INPUTS.read_transcript>;
export type Row = Omit<ToolReadInput, 'tool' | 'ms'>;
/** A result before the turn is checked: `commit` marks its pages returned once it is known to be kept. */
export interface Built { isError: boolean; text: string; envelope: TutorEnvelope | null; row: Row; commit?: () => void }

export const isTutorTool = (name: string): name is TutorTool => (TUTOR_TOOLS as readonly string[]).includes(name);
const yesNo = (b: boolean): string => (b ? 'yes' : 'no');
export const several = (scope: Pick<AcpScope, 'materials'>): boolean => scope.materials.size > 1;
/** The key a token or a head carries: only a scope of several materials names them (a token without a key is A's). */
export const keyIn = (scope: Pick<AcpScope, 'materials'>, sm: ScopeMaterial): MaterialKey | undefined => (several(scope) ? sm.key : undefined);
const materialTail = (scope: Pick<AcpScope, 'materials'>, sm: ScopeMaterial): string => (several(scope) ? ` · material ${sm.key}` : '');
/** Which extractor cut the text a PDF is read from: v2 once its paragraphs are in, v1 until then. */
export const provenance = (sm: ScopeMaterial, deps: Pick<ToolDeps, 'text'>): TutorEnvelope['provenance'] => ({
  revisionId: sm.revisionId, sha256: sm.sha256,
  parser: sm.material.kind === 'time' ? SUBTITLE_PARSER : deps.text.paragraphsReady(sm.sha256) ? PDF_TEXT_EXTRACTOR : PDF_TEXT_EXTRACTOR_V1,
});
export const itemOf = (s: AcpScope, sm: ScopeMaterial): NonNullable<TutorEnvelope['item']> => ({ id: sm.itemId, title: wrapMaterial(sm.title, s.nonce, 'title'), key: sm.key });
export const row = (outcome: ToolOutcome, sm: ScopeMaterial | null, errorCode: ReadCode | null, rest: Partial<Row> = {}): Row => ({
  outcome, revisionId: sm?.revisionId ?? null, materialKey: sm?.key ?? null, chunker: null, query: null, places: null, pageFrom: null, pageTo: null, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 0, errorCode, ...rest,
});
export const failed = (text: string, r: Row): Built => ({ isError: true, text, envelope: null, row: r });

/** At most `n` UTF-16 units, never ending inside a surrogate pair. */
function cut(text: string, n: number): string {
  if (text.length <= n) return text;
  const head = text.slice(0, n);
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

/** A time as the material's own length writes it; a length not known writes the time by its own size. */
export const clockIn = (m: TimeMaterial | undefined, ms: number): string => formatClock(ms, m?.durationMs ?? ms);

/** What one passage is called in get_context: where it lies, and for a picture that did not go, that it did not. */
function passageLabel(scope: AcpScope, p: TurnPassage): string {
  const m = scope.materials.get(p.key)?.material;
  const time = m?.kind === 'time' ? m : undefined;
  const unsent = p.image === 'unsent' ? SAY.imageUnsent : '';
  switch (p.kind) {
    case 'text': return `page ${(p.pageIndex ?? 0) + 1}`;
    case 'cues': return `${clockIn(time, p.startMs ?? 0)}–${clockIn(time, p.endMs ?? p.startMs ?? 0)}`;
    case 'region': return `region of page ${(p.pageIndex ?? 0) + 1}${unsent}`;
    case 'frame': return `still frame ${clockIn(time, p.startMs ?? 0)}${unsent}`;
  }
}

const langOf = (language: string | null): string => (language !== null && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(language) ? language : 'unlabelled');
/** A cue's own line breaks as the model reads them. */
const oneLine = (text: string): string => text.replace(/\r\n|\r|\n/g, ' / ');

function getContext(scope: AcpScope, turn: ActiveTurn, deps: ToolDeps): Built {
  const on = scope.materials.get(scope.onScreen)!;
  const many = several(scope);
  const passages = turn.passages.map((p) => ({ n: p.n, key: p.key, label: passageLabel(scope, p) }));
  const entries = passages.flatMap((p) => [`${p.n}`, ...(many ? [p.key] : []), p.label]);
  const passageLine = passages.length === 0 ? 'attached passages: none' : `attached passages: ${passages.length} · ${entries.join(' · ')} ${SAY.passagesNote}`;
  const keys = scopeKeys(scope);

  // The line showing is read from the stored cues of the turn's track, never from what the reader drew.
  const nowOf = (sm: ScopeMaterial): string => {
    const m = sm.material;
    if (m.kind !== 'time' || m.track === null || m.readerMs === null) return '';
    return deps.cues.cuesAt(m.track.sha256, m.readerMs).map((c) => oneLine(c.text)).join(' / ');
  };
  const currentOf = (sm: ScopeMaterial): string | null => {
    const now = nowOf(sm);
    return now === '' ? null : wrapMaterial(now, scope.nonce, 'subtitle');
  };
  const trackLine = (m: TimeMaterial): string => (m.track === null ? SAY.noSubtitles : `subtitles: ${langOf(m.track.language)} · ${m.track.cues} cues`);
  const currentLines = (sm: ScopeMaterial, current: string | null): string[] => {
    const m = sm.material;
    return m.kind === 'time' && m.readerMs !== null && current !== null ? [`subtitle at ${clockIn(m, m.readerMs)}:`, current] : [];
  };

  const contexts: Array<PdfContext | TimeContext> = keys.map((k) => {
    const sm = scope.materials.get(k)!;
    const m = sm.material;
    if (m.kind === 'pdf') return { key: k, kind: 'pdf', pageCount: m.pageCount, readerPage: m.readerPage === null ? null : m.readerPage + 1, outline: m.outline === null ? 'unknown' : 'known' };
    return {
      key: k, kind: 'time', media: m.media, durationMs: m.durationMs, readerMs: m.readerMs, track: m.track === null ? null : { language: m.track.language, cues: m.track.cues },
      current: k === scope.onScreen ? currentOf(sm) : null,
    };
  });
  const onNow = nowOf(on);
  const onCurrent = onNow === '' ? null : wrapMaterial(onNow, scope.nonce, 'subtitle');

  const title = (sm: ScopeMaterial): string => wrapMaterial(sm.title, scope.nonce, 'title');
  const lines: string[] = [];
  if (!many) {
    const m = on.material;
    if (m.kind === 'pdf') {
      lines.push(`get_context · ${title(on)} · item ${on.itemId} · ${m.pageCount} pages · materials in scope: 1`);
      if (m.readerPage !== null) lines.push(`the user is on page ${m.readerPage + 1}`);
      lines.push(passageLine);
    } else {
      lines.push(`get_context · ${title(on)} · item ${on.itemId} · ${m.media} · length ${m.durationMs === null ? 'unknown' : clockIn(m, m.durationMs)} · materials in scope: 1`);
      if (m.readerMs !== null) lines.push(`the user is at ${clockIn(m, m.readerMs)}`);
      lines.push(trackLine(m), ...currentLines(on, onCurrent), passageLine, SAY.citeTime);
    }
  } else {
    lines.push(`get_context · materials in scope: ${scope.materials.size} · on screen: ${scope.onScreen}`);
    for (const k of keys) {
      const sm = scope.materials.get(k)!;
      const m = sm.material;
      if (m.kind === 'pdf') {
        lines.push(`${k} · pdf · ${title(sm)} · item ${sm.itemId} · ${m.pageCount} pages${m.readerPage === null ? '' : ` · the user is on page ${m.readerPage + 1}`}${m.outline === null ? ' · outline not known yet' : ''}`);
      } else {
        lines.push(`${k} · ${m.media} · ${title(sm)} · item ${sm.itemId} · length ${m.durationMs === null ? 'unknown' : clockIn(m, m.durationMs)} · ${m.track === null ? 'subtitles: none' : `subtitles ${langOf(m.track.language)} · ${m.track.cues} cues`}`);
        if (k === scope.onScreen && m.readerMs !== null) lines.push(`the user is at ${clockIn(m, m.readerMs)}`, ...currentLines(sm, onCurrent));
      }
    }
    lines.push(passageLine, SAY.citeKeyed);
  }
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: {
      tool: 'get_context', item: itemOf(scope, on), context: { onScreen: scope.onScreen, materials: contexts, passages },
      returned: 1, total: 1, limited: false, next: null, provenance: provenance(on, deps),
    },
    row: row('ok', on, null, { chars: onNow.length }),
  };
}

/** What the extractor found of a file's outline, as the scope takes it; null until the extractor has one (facts.ts keeps the rule). */
const docOutline = (deps: ToolDeps, sha256: string): PdfMaterial['outline'] => outlineOf(deps.text, sha256);

/** Waits (at most pendingWaitMs) for another document's outline to be written, asking the scheduler once; stops early when the turn ends. */
async function awaitOutline(sm: ScopeMaterial, m: PdfMaterial, deps: ToolDeps, current: () => boolean): Promise<void> {
  const fill = (): boolean => {
    const o = docOutline(deps, sm.sha256);
    if (o !== null) m.outline = o;
    return o !== null;
  };
  if (fill()) return;
  deps.prioritize(sm.sha256);
  const until = deps.now() + TUTOR_LIMITS.pendingWaitMs;
  while (current() && deps.now() < until) {
    await deps.delay(PENDING_POLL_MS);
    if (fill()) return;
  }
}

function getOutline(scope: AcpScope, sm: ScopeMaterial, m: PdfMaterial, deps: ToolDeps): Built {
  const it = itemOf(scope, sm);
  const tail = materialTail(scope, sm);
  const key = keyIn(scope, sm);
  const outlineSnapshot = m.outline;
  const all = outlineSnapshot?.entries ?? [];
  const entries = all.slice(0, TUTOR_LIMITS.outlineEntries);
  const total = Math.max(outlineSnapshot?.total ?? 0, all.length);
  const limited = total > TUTOR_LIMITS.outlineEntries;
  const outline = entries.map((e) => ({
    title: wrapMaterial(e.title, scope.nonce, 'outline'),
    depth: e.depth,
    page: e.pageIndex === null ? null : e.pageIndex + 1,
    cite: e.pageIndex === null ? null : citeToken(e.pageIndex, key === undefined ? {} : { key }),
  }));
  const lines = [`get_outline · ${it.title} · returned ${entries.length} of ${total} entries · limited: ${yesNo(limited)} · next: none${tail}`];
  if (outlineSnapshot === null) lines.push(SAY.outlineUnknown);
  else if (entries.length === 0) lines.push(SAY.noOutline);
  else {
    if (limited) lines.push(SAY.outlineCut);
    if (!outlineSnapshot.complete) lines.push(SAY.outlineLoading);
    outline.forEach((e, k) => {
      lines.push(`entry ${k + 1} · depth ${e.depth} · ${e.page === null ? 'no page' : `page ${e.page} · cite ${e.cite}`}`, e.title);
    });
  }
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: { tool: 'get_outline', item: it, outline, returned: entries.length, total, limited, next: null, provenance: provenance(sm, deps) },
    row: row(limited ? 'limited' : 'ok', sm, null, { chars: entries.reduce((n, e) => n + e.title.length, 0) }),
  };
}

function getTimeOutline(scope: AcpScope, sm: ScopeMaterial, deps: ToolDeps): Built {
  const it = itemOf(scope, sm);
  return {
    isError: false,
    text: [`get_outline · ${it.title} · returned 0 of 0 entries · limited: no · next: none${materialTail(scope, sm)}`, SAY.noTimeOutline].join('\n'),
    envelope: { tool: 'get_outline', item: it, outline: [], returned: 0, total: 0, limited: false, next: null, provenance: provenance(sm, deps) },
    row: row('ok', sm, null),
  };
}

const cueKey = (m: TimeMaterial, c: CueRow): string => `${m.track?.sha256 ?? ''}:${c.index}`;

/**
 * The cues of a window of at most ten minutes, whole, as far as every limit allows: 400 cues listed a call (duplicates too), 24,000 characters
 * of new cues (text only; one cue is at most 1,000), the turn's 2,000 new cues. A cue this ACP session already returned comes back as a
 * duplicate, without its text and without counting. What comes back is one run of consecutive cue numbers, and that run is
 * what the read records — the citation check counts every cue in it as returned.
 */
function readTranscript(scope: AcpScope, sm: ScopeMaterial, m: TimeMaterial, turn: ActiveTurn, args: TranscriptArgs, deps: ToolDeps): Built {
  const track = m.track;
  if (track === null) return failed(SAY.noTranscript, row('failed', sm, 'NO_TRANSCRIPT'));
  const from = args.from_ms;
  const wide = from + TUTOR_LIMITS.transcriptWindowMs;
  const end = Math.min(args.to_ms ?? wide, wide, m.durationMs ?? DAY_MS);
  // A call that gave no to_ms asked for the default window: nothing was cut from it.
  const cutShort = args.to_ms !== undefined && args.to_ms > wide && wide < (m.durationMs ?? DAY_MS);
  // A length not known writes a time by its own size: the cite parses all the same.
  const clock = (ms: number): string => clockIn(m, ms);
  const key = keyIn(scope, sm);

  const found = deps.cues.cueRun(track.sha256, from, end);
  // Cue numbers must follow one another for the record to be one range: the run ends where they do not.
  const run: CueRow[] = [];
  for (const c of found) {
    if (run.length > 0 && c.index !== run[run.length - 1]!.index + 1) break;
    run.push(c);
  }
  // A call that would fill its listing with cues that began before from_ms never reaches the window, and a next from there walks on one
  // millisecond at a time: it restarts at the first cue that starts at or after from_ms.
  const reached = run.findIndex((c) => c.startMs >= from);
  const lead = reached >= 0 ? reached : run.length > TUTOR_LIMITS.cuesPerCall ? run.length : 0;
  if (lead >= TUTOR_LIMITS.cuesPerCall) run.splice(0, lead);
  const budgetLeft = TUTOR_LIMITS.cuesPerTurn - turn.cuesReturned;
  // A used-up budget cannot return a new cue: refused unless the chunk begins with one already returned.
  if (run.length > 0 && budgetLeft <= 0 && !m.returnedCues.has(cueKey(m, run[0]!))) {
    return failed(SAY.transcriptBudget, row('refused', sm, 'TRANSCRIPT_BUDGET'));
  }

  const room = Math.min(TUTOR_LIMITS.cuesPerCall, budgetLeft);
  const out: Array<{ cue: CueRow; duplicate: boolean }> = [];
  let chars = 0;
  let fresh = 0;
  let stopAt: CueRow | null = null;
  // Why the call stopped: the cues listed (duplicates included) reached the call's ceiling, or no new cue fit.
  let listFull = false;
  for (const cue of run) {
    // A crafted track must not make one call list thousands of duplicates: they count toward the call's cues, as pages do.
    if (out.length >= TUTOR_LIMITS.cuesPerCall) {
      stopAt = cue;
      listFull = true;
      break;
    }
    if (m.returnedCues.has(cueKey(m, cue))) {
      out.push({ cue, duplicate: true });
      continue;
    }
    if (fresh >= room || chars + cue.text.length > TUTOR_LIMITS.charsPerCall) {
      stopAt = cue;
      break;
    }
    chars += cue.text.length;
    fresh += 1;
    out.push({ cue, duplicate: false });
  }
  // No new cue fit and the call is not full: only the turn's budget can be spent, and a next from here would walk on one cue at a time.
  if (fresh === 0 && stopAt !== null && !listFull) return failed(SAY.transcriptBudget, row('refused', sm, 'TRANSCRIPT_BUDGET'));

  const it = itemOf(scope, sm);
  const limited = stopAt !== null || cutShort;
  // A call with no new cue goes on only where the next cue lies after its start: the same answer is never given twice.
  const stopNext = stopAt === null ? null : fresh > 0 ? { from_ms: Math.max(stopAt.startMs, from + 1) } : stopAt.startMs > from ? { from_ms: stopAt.startMs } : null;
  const next = stopAt !== null ? stopNext : cutShort ? { from_ms: end } : null;
  const msFrom = out.length === 0 ? from : out[0]!.cue.startMs;
  const msTo = out.length === 0 ? end : Math.max(...out.map((o) => o.cue.endMs));
  const head = `read_transcript · ${it.title} · ${clock(msFrom)}–${clock(msTo)} of ${m.durationMs === null ? 'unknown length' : clock(m.durationMs)} · subtitles ${langOf(track.language)}`
    + ` · returned ${out.length} of ${track.cues} cues · limited: ${yesNo(limited)} · next: ${next === null ? 'none' : `from_ms ${next.from_ms}`}${materialTail(scope, sm)}`;

  const news = out.filter((o) => !o.duplicate);
  const block = news.length === 0 ? null : wrapMaterial(news.map((o) => `[${clock(o.cue.startMs)}] ${oneLine(o.cue.text)}`).join('\n'), scope.nonce, 'transcript');
  const lines = [head];
  if (out.length === 0) lines.push(SAY.noCues(clock(from), clock(end)));
  if (news.length > 0) lines.push(`cite a cue by its stamp: [${clock(news[0]!.cue.startMs)}] gives ${timeCiteToken(news[0]!.cue.startMs, m.durationMs ?? news[0]!.cue.startMs, key)}`);
  if (block !== null) lines.push(block);
  // One line for each run of duplicates, after the block: the cues themselves are not repeated.
  for (let k = 0; k < out.length; k += 1) {
    if (!out[k]!.duplicate) continue;
    let last = k;
    while (out[last + 1]?.duplicate === true) last += 1;
    const a = clock(out[k]!.cue.startMs);
    const b = clock(out[last]!.cue.startMs);
    lines.push(`${a === b ? `[${a}]` : `[${a}]–[${b}]`} · ${SAY.duplicate}`);
    k = last;
  }

  const duplicates = out.length - news.length;
  const cues = out.map((o) => ({
    anchor: { kind: m.media, revisionId: sm.revisionId, startMs: o.cue.startMs, endMs: o.cue.endMs },
    label: clock(o.cue.startMs), cite: timeCiteToken(o.cue.startMs, m.durationMs ?? o.cue.startMs, key), duplicate: o.duplicate,
  }));
  const range = out.length === 0 ? {} : { cueFrom: out[0]!.cue.index, cueTo: out[out.length - 1]!.cue.index, trackSha256: track.sha256 };
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: {
      tool: 'read_transcript', item: it, transcript: { text: block, cues }, returned: out.length, total: track.cues, limited, next,
      provenance: { revisionId: sm.revisionId, sha256: track.sha256, parser: SUBTITLE_PARSER },
    },
    row: row(out.length > 0 && duplicates === out.length ? 'duplicate' : limited ? 'limited' : 'ok', sm, null, { msFrom, msTo, duplicatePages: duplicates, chars, ...range }),
    commit: () => {
      for (const o of news) m.returnedCues.add(cueKey(m, o.cue));
      turn.cuesReturned += news.length;
    },
  };
}


/** Waits (at most pendingWaitMs) for the first asked page of a PDF whose text is pending; stops early when the turn ends. */
async function awaitText(sha256: string, first: number, deps: ToolDeps, current: () => boolean) {
  let state = deps.text.stateOf(sha256);
  if (state.state !== 'pending') return state;
  deps.prioritize(sha256);
  const until = deps.now() + TUTOR_LIMITS.pendingWaitMs;
  const arrived = () => deps.text.pages(sha256, first, first).length > 0;
  while (state.state === 'pending' && !arrived() && current() && deps.now() < until) {
    await deps.delay(PENDING_POLL_MS);
    state = deps.text.stateOf(sha256);
  }
  return state;
}

/** One block of a page: a paragraph under its number, or the rest of a page that has more than 400 paragraphs (no number). */
interface Chunk { para: number | null; text: string }

/**
 * The page's paragraphs as they are carried: those that start inside the page's returned text (a paragraph that runs past it is cut
 * with the page), and, on a page with the most paragraphs there are, what lies after the last one. null: the page has no paragraph to carry.
 */
function chunksOf(kept: string, paras: ReadonlyArray<{ from: number; to: number }>): Chunk[] | null {
  const chunks: Chunk[] = [];
  let end = 0;
  for (const [i, r] of paras.entries()) {
    if (r.from >= kept.length) break;
    chunks.push({ para: i + 1, text: kept.slice(r.from, Math.min(r.to, kept.length)) });
    end = r.to;
  }
  if (chunks.length === 0) return null;
  if (paras.length >= PARAGRAPH_LIMITS.perPage && end < kept.length) {
    const rest = kept.slice(end).trim();
    if (rest !== '') chunks.push({ para: null, text: rest });
  }
  return chunks;
}

/**
 * The asked pages from the first on, as far as every limit allows: five a call, 24,000 characters a call (whole pages),
 * 12,000 a page (cut), the turn's 40 new pages. A page this ACP session already returned comes back as a duplicate,
 * without its text. What comes back is always one contiguous run from the first asked page, and that run is what the
 * read records — the citation check counts every page in it as returned. With the file's paragraphs ready, a page comes as one
 * block for each paragraph under its ¶ number; the limits count the page's text, not the marks.
 */
function readPages(scope: AcpScope, sm: ScopeMaterial, m: PdfMaterial, turn: ActiveTurn, args: ReadArgs, deps: ToolDeps, pending: boolean, ready: boolean): Built {
  const first = args.from - 1;
  const last = (args.to ?? args.from) - 1;
  const rows = new Map(deps.text.pages(sm.sha256, first, Math.min(last, first + TUTOR_LIMITS.pagesPerCall - 1)).map((r) => [r.pageIndex, r.text]));
  const remaining = Math.max(0, TUTOR_LIMITS.pagesPerTurn - turn.pagesReturned);
  const out: Array<{ pageIndex: number; text: string | null; truncated: boolean; chunks: Chunk[] | null; marked: boolean }> = [];
  let chars = 0;
  let fresh = 0;
  let stop: { at: number; why: 'call' | 'budget' | 'pending' | 'beyond' } | null = null;
  for (let p = first; p <= last; p += 1) {
    if (out.length === TUTOR_LIMITS.pagesPerCall) {
      stop = { at: p, why: 'call' };
      break;
    }
    const text = rows.get(p);
    if (text === undefined) {
      stop = { at: p, why: pending ? 'pending' : 'beyond' };
      break;
    }
    if (m.returnedPages.has(p)) {
      out.push({ pageIndex: p, text: null, truncated: false, chunks: null, marked: m.returnedPages.get(p) === PDF_CHUNKER });
      continue;
    }
    if (fresh >= remaining) {
      stop = { at: p, why: 'budget' };
      break;
    }
    const kept = cut(text, TUTOR_LIMITS.charsPerPage);
    if (chars + kept.length > TUTOR_LIMITS.charsPerCall) {
      stop = { at: p, why: 'call' };
      break;
    }
    chars += kept.length;
    fresh += 1;
    const chunks = ready ? chunksOf(kept, deps.text.paragraphs(sm.sha256, p)) : null;
    // A blank page has no paragraph to mark once the file's paragraphs are done, so it must neither break the call's marks nor stay unmarked.
    out.push({ pageIndex: p, text: kept, truncated: kept.length < text.length, chunks, marked: chunks !== null || (ready && kept.trim() === '') });
  }

  if (out.length === 0) {
    if (stop?.why === 'budget') return failed(SAY.budget, row('refused', sm, 'PAGE_BUDGET'));
    if (stop?.why === 'pending') return failed(SAY.pending, row('pending', sm, 'TEXT_PENDING'));
    return failed(SAY.beyond, row('failed', sm, 'BEYOND_INDEX'));
  }

  const it = itemOf(scope, sm);
  const key = keyIn(scope, sm);
  const keyed = key === undefined ? {} : { key };
  const limited = stop !== null;
  const next = stop !== null && (stop.why === 'call' || stop.why === 'pending') ? { from: stop.at + 1 } : null;
  /** How many paragraphs the page came as; the tail has no number. */
  const countOf = (o: (typeof out)[number]): number | null => (o.chunks === null ? null : o.chunks.filter((c) => c.para !== null).length);
  const pages = out.map((o) => ({
    anchor: { kind: 'pdf' as const, revisionId: sm.revisionId, precision: 'page' as const, pageIndex: o.pageIndex },
    label: mainStrings.tutor.pageLabel(o.pageIndex + 1),
    cite: citeToken(o.pageIndex, keyed),
    text: o.text === null ? null
      : o.chunks === null ? wrapMaterial(o.text, scope.nonce, { page: o.pageIndex + 1 })
        : o.chunks.map((c) => wrapMaterial(c.text, scope.nonce, c.para === null ? { page: o.pageIndex + 1 } : { page: o.pageIndex + 1, para: c.para })).join('\n'),
    duplicate: o.text === null,
    truncated: o.truncated,
    paragraphs: countOf(o),
  }));
  const lines = [
    `read_pdf_pages · ${it.title} · returned ${out.length} of ${m.pageCount} pages · limited: ${yesNo(limited)} · next: ${next === null ? 'none' : `from ${next.from}`}${materialTail(scope, sm)}`,
  ];
  for (const [k, p] of pages.entries()) {
    const marks = p.paragraphs === null ? '' : ` · paragraphs ¶1–¶${p.paragraphs}: cite one as ${citeToken(p.anchor.pageIndex, { ...keyed, para: 0 })}`;
    const head = `page ${p.anchor.pageIndex + 1} · cite ${p.cite}`;
    if (p.text === null) lines.push(`${head} · ${SAY.duplicate}`);
    else {
      lines.push(`${head}${marks}${p.truncated ? ` · ${SAY.truncated}` : ''}`);
      for (const c of out[k]!.chunks ?? [{ para: null, text: out[k]!.text! }]) {
        lines.push(wrapMaterial(c.text, scope.nonce, c.para === null ? { page: p.anchor.pageIndex + 1 } : { page: p.anchor.pageIndex + 1, para: c.para }));
      }
    }
  }
  if (stop?.why === 'budget') lines.push(SAY.budget);
  if (stop?.why === 'beyond') lines.push(`page ${stop.at + 1} · ${SAY.beyond}`);
  if (stop?.why === 'pending') lines.push(`page ${stop.at + 1} · ${SAY.pending}`);
  const duplicates = pages.filter((p) => p.duplicate).length;
  const newPages = out.filter((o) => o.text !== null);
  // One record holds the whole range, so its marks are the call's only when every page in it, a duplicate too, went with them first.
  const marked = out.every((o) => o.marked);
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: { tool: 'read_pdf_pages', item: it, pages, returned: out.length, total: m.pageCount, limited, next, provenance: provenance(sm, deps) },
    row: row(duplicates === out.length ? 'duplicate' : limited ? 'limited' : 'ok', sm, null, {
      pageFrom: first, pageTo: first + out.length - 1, duplicatePages: duplicates, chars, chunker: marked ? PDF_CHUNKER : null,
    }),
    commit: () => {
      for (const o of newPages) if (!m.returnedPages.has(o.pageIndex)) m.returnedPages.set(o.pageIndex, o.marked ? PDF_CHUNKER : null);
      turn.pagesReturned += newPages.length;
      m.paragraphs = ready;
    },
  };
}

/**
 * One tool call of an ACP session; the result is kept only if the call's question is still the scope's when it is ready.
 * `onStart` is called once for every call that has a question to answer — refused and bad-argument calls included —
 * with the asked range for read_pdf_pages and the asked start for read_transcript (null otherwise). Its chip's outcome is a placeholder, not yet known:
 * consumers tell a running chip by the event's `running` flag, never by the outcome.
 */
export async function callTool(
  scope: AcpScope, name: string, rawArgs: unknown, deps: ToolDeps, onStart?: (chip: ToolChip) => void,
): Promise<ToolCallResult> {
  if (!isTutorTool(name)) throw new LearnError('VALIDATION_FAILED', 'Unknown tool.');
  // Listed with the others so its input is one more TOOL_INPUTS entry; the caller sends it to callPropose before it gets here.
  if (name === 'propose') throw new LearnError('VALIDATION_FAILED', 'propose is called through callPropose.');
  const tool = name;
  const started = deps.now();
  const parsed = TOOL_INPUTS[tool].safeParse(rawArgs === undefined ? {} : rawArgs);
  const args = parsed.success ? (parsed.data as { material?: string; item?: string; from?: number; to?: number; from_ms?: number; to_ms?: number; query?: string }) : null;
  const verdict = guardToolArgs(scope, tool, args ?? {});
  const turn = scope.activeTurn;
  if (turn === null || (!verdict.ok && verdict.code === 'NO_TURN')) return { isError: true, text: SAY.outside, envelope: null, read: null };

  const messageId = turn.tutorMessageId;
  const current = (): boolean => scope.activeTurn?.tutorMessageId === messageId;
  const asked = tool === 'read_pdf_pages' && args?.from !== undefined ? { from: args.from - 1, to: (args.to ?? args.from) - 1 } : null;
  const msFrom = tool === 'read_transcript' && args?.from_ms !== undefined ? args.from_ms : null;
  // The material a refusal records: the one the call named, when the scope holds it and the key and the id agree.
  // A search names a material only when it says so: with none it reads all of them, and A is no default there.
  const named = args === null ? null : tool === 'get_context' || (tool === 'search_materials' && args.material === undefined) ? null : materialOfArgs(scope, args);
  const query = tool === 'search_materials' ? args?.query ?? null : null;
  onStart?.({
    tool, outcome: 'ok', pageFrom: asked?.from ?? null, pageTo: asked?.to ?? null, msFrom, msTo: null, withSelection: turn.passages.length > 0,
    errorCode: null, key: named?.key ?? null, query, places: null,
  });

  // The question ended (stopped, failed, or another began) before the result was ready: nothing is kept or recorded.
  const ended = (): ToolCallResult => ({ isError: true, text: SAY.ended, envelope: null, read: null });
  const finish = (b: Built): ToolCallResult => {
    if (!current()) return ended();
    b.commit?.();
    // Every search call received counts toward the turn's ten (spec 8): one that failed its arguments or the scope too.
    if (tool === 'search_materials' && b.commit === undefined) turn.searches += 1;
    return { isError: b.isError, text: b.text, envelope: b.envelope, read: { tool, ...b.row, ms: Math.max(0, Math.round(deps.now() - started)) } };
  };

  // The budget comes first: ten searches used, any further one (bad arguments included) is refused as over it.
  if (tool === 'search_materials' && turn.searches >= TUTOR_LIMITS.searchesPerTurn) {
    return finish({ ...failed(SAY.searchBudget, row('refused', named, 'SEARCH_BUDGET', { query })), commit: () => { turn.searches += 1; } });
  }
  if (args === null) return finish(failed(SAY.badArgs, row('failed', null, 'BAD_ARGS')));
  if (!verdict.ok) {
    if (verdict.code === 'BAD_ARGS') return finish(failed(SAY.badArgs, row('failed', null, 'BAD_ARGS')));
    return finish(failed(verdict.text ?? SAY.outside, row('refused', named, 'OUT_OF_SCOPE', { query })));
  }
  if (tool === 'get_context') {
    // The material on screen may have been trashed mid-answer: there is no context to tell, and that is an error the agent reads, not a throw.
    if (!scope.materials.has(scope.onScreen)) return finish(failed(SAY.outside, row('refused', null, 'OUT_OF_SCOPE')));
    return finish(getContext(scope, turn, deps));
  }
  if (tool === 'search_materials') return finish(await searchMaterials(scope, turn, { query: args.query!, ...(args.material === undefined ? {} : { material: args.material }) }, deps));
  const sm = verdict.material;
  const outside = (): ToolCallResult => finish(failed(SAY.outside, row('refused', named, 'OUT_OF_SCOPE')));
  // Only get_context names no material; a tool the scope does not list was refused by the guard.
  if (sm === null) return outside();
  const material = sm.material;
  if (tool === 'get_outline') {
    if (material.kind === 'time') return finish(getTimeOutline(scope, sm, deps));
    if (material.outline === null) await awaitOutline(sm, material, deps, current);
    if (!current()) return ended();
    // The material may have been trashed during the wait: it left the scope, so the tool refuses as the guard does.
    if (scope.materials.get(sm.key) !== sm) return outside();
    return finish(getOutline(scope, sm, material, deps));
  }
  if (tool === 'read_transcript') {
    // The guard let only a recording through; this keeps the narrowing honest.
    if (material.kind !== 'time') return outside();
    return finish(readTranscript(scope, sm, material, turn, args as TranscriptArgs, deps));
  }
  if (tool !== 'read_pdf_pages' || material.kind !== 'pdf') return outside();

  const read = args as ReadArgs;
  // A used-up budget cannot return a new page: refused before the scheduler is asked or anything is waited for.
  if (turn.pagesReturned >= TUTOR_LIMITS.pagesPerTurn && !material.returnedPages.has(read.from - 1)) {
    return finish(failed(SAY.budget, row('refused', sm, 'PAGE_BUDGET')));
  }
  const state = await awaitText(sm.sha256, read.from - 1, deps, current);
  const still = scope.activeTurn;
  if (still === null || !current()) return ended();
  if (scope.materials.get(sm.key) !== sm) return outside(); // trashed during the wait: it left the scope, so no page of it is returned or marked
  if (state.state === 'empty' || state.state === 'failed') {
    const why = NO_TEXT[state.state === 'empty' ? 'empty' : state.reason];
    return finish(failed(SAY.noText(why.why), row('failed', sm, why.code)));
  }
  // The paragraphs are looked for on every read, and asked for while they are not there (a pending file was asked for above).
  const ready = deps.text.paragraphsReady(sm.sha256);
  if (!ready && state.state !== 'pending') deps.prioritize(sm.sha256);
  return finish(readPages(scope, sm, material, still, read, deps, state.state === 'pending', ready));
}
