import type { CueRow, SubtitlesRepository, TextRepository, ToolReadInput } from '@learn/db';
import {
  DAY_MS, LearnError, PDF_TEXT_EXTRACTOR, SUBTITLE_PARSER, TUTOR_LIMITS, TUTOR_TOOLS, citeToken, formatClock, timeCiteToken,
  type BodyTextFailure, type ToolChip, type ToolOutcome, type TutorEnvelope, type TutorTool,
} from '@learn/domain';
import { z } from 'zod';
import { mainStrings } from '../strings';
import { wrapMaterial } from './boundary';
import { TOOLS_OF, guardPromptSelection, guardToolArgs, type AcpScope, type ActiveTurn, type Material, type PdfMaterial, type TimeMaterial } from './scope';

export { TOOLS_OF };

const page = z.number().int().min(1).max(100_000);
const item = z.uuid().optional();

/** The arguments as Learn reads them: the fields it uses, checked; any other field dropped, not refused. */
export const TOOL_INPUTS = {
  get_context: z.object({}),
  get_outline: z.object({ item }),
  read_pdf_pages: z.object({ item, from: page, to: page.optional() })
    .refine((a) => a.to === undefined || a.to >= a.from, { message: 'to comes after from', path: ['to'] }),
  read_transcript: z.object({ item, from_ms: z.number().int().min(0).max(DAY_MS - 1), to_ms: z.number().int().min(1).max(DAY_MS).optional() })
    .refine((a) => a.to_ms === undefined || a.to_ms > a.from_ms, { message: 'to_ms comes after from_ms', path: ['to_ms'] }),
} satisfies Record<TutorTool, z.ZodObject>;
/** The same shapes strict, for the inputSchema the agent is told. */
export const toolInputSchemas = {
  get_context: TOOL_INPUTS.get_context.strict(),
  get_outline: TOOL_INPUTS.get_outline.strict(),
  read_pdf_pages: TOOL_INPUTS.read_pdf_pages.strict(),
  read_transcript: TOOL_INPUTS.read_transcript.strict(),
} satisfies Record<TutorTool, z.ZodObject>;

export const TOOL_DESCRIPTIONS: Record<TutorTool, string> = {
  get_context: 'Where the user is and what they attached, as of the question.',
  get_outline: 'The document\'s table of contents with page numbers.',
  read_pdf_pages: `Text of pages from..to (1-based), at most ${TUTOR_LIMITS.pagesPerCall} pages per call. Each page comes with its cite token.`,
  read_transcript: `Transcript of the recording from from_ms to to_ms (milliseconds from the start; to_ms defaults to from_ms + ${TUTOR_LIMITS.transcriptWindowMs}): `
    + `at most ${TUTOR_LIMITS.transcriptWindowMs / 60_000} minutes, ${TUTOR_LIMITS.cuesPerCall} cues and ${TUTOR_LIMITS.charsPerCall} characters per call. `
    + 'Each cue line starts with its [m:ss] stamp ([h:mm:ss] in a recording of an hour or more); cite a cue as [[tm:ss]].',
};

/** What the agent is told of a tool on a material: a recording has no table of contents, and says so in the listing. */
export function toolDescription(tool: TutorTool, kind: Material['kind']): string {
  return kind === 'time' && tool === 'get_outline' ? 'A recording has no table of contents: this returns an empty list.' : TOOL_DESCRIPTIONS[tool];
}

/** On every tool: harmless for Claude, and what a later read-only agent needs before it runs a tool unasked. */
export const TOOL_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export interface ToolDeps {
  text: Pick<TextRepository, 'pages' | 'stateOf'>;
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
type ReadCode =
  | 'BAD_ARGS' | 'OUT_OF_SCOPE' | 'PAGE_BUDGET' | 'TEXT_PENDING' | 'BEYOND_INDEX'
  | 'TEXT_EMPTY' | 'TEXT_LOCKED' | 'TEXT_DAMAGED' | 'TEXT_TOO_LARGE' | 'TEXT_GAVE_UP' | 'TRANSCRIPT_BUDGET' | 'NO_TRANSCRIPT';

/** What the model reads: English, like the tool descriptions. */
const SAY = {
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
  outlineCut: `outline shortened to its first ${TUTOR_LIMITS.outlineEntries} entries`,
  outlineLoading: 'outline still loading: some entries have no page yet',
  citeFirst: (n: number) => `To cite page ${n}, read it with read_pdf_pages first.`,
  noTranscript: 'This recording has no subtitles, so it has no transcript to read.',
  transcriptBudget: `Transcript budget for this question is used up (${TUTOR_LIMITS.cuesPerTurn} cues). Answer with what you have read.`,
  noSubtitles: 'subtitles: none — read_transcript has nothing to read',
  noTimeOutline: 'No outline: a recording has no table of contents. Read the transcript with read_transcript from the user\'s time.',
  frame: (clock: string, sent: boolean) => `attached still frame: ${clock} (in the question)${sent ? '' : ', but this agent cannot take images, so it was not sent'}`,
  citeTime: 'To cite a time, read the transcript there with read_transcript first.',
  noCues: (from: string, to: string) => `no cues between ${from} and ${to}`,
} as const;

const NO_TEXT: Record<'empty' | BodyTextFailure, { why: string; code: ReadCode }> = {
  empty: { why: 'no text layer', code: 'TEXT_EMPTY' },
  locked: { why: 'password-protected', code: 'TEXT_LOCKED' },
  damaged: { why: 'damaged', code: 'TEXT_DAMAGED' },
  'too-large': { why: 'too large', code: 'TEXT_TOO_LARGE' },
  'gave-up': { why: 'could not be read', code: 'TEXT_GAVE_UP' },
};

const PENDING_POLL_MS = 250;

type ReadArgs = z.infer<typeof TOOL_INPUTS.read_pdf_pages>;
type TranscriptArgs = z.infer<typeof TOOL_INPUTS.read_transcript>;
type Row = Omit<ToolReadInput, 'tool' | 'ms'>;
/** A result before the turn is checked: `commit` marks its pages returned once it is known to be kept. */
interface Built { isError: boolean; text: string; envelope: TutorEnvelope | null; row: Row; commit?: () => void }

export const isTutorTool = (name: string): name is TutorTool => (TUTOR_TOOLS as readonly string[]).includes(name);
const yesNo = (b: boolean): string => (b ? 'yes' : 'no');
const provenance = (s: AcpScope): TutorEnvelope['provenance'] => ({
  revisionId: s.revisionId, sha256: s.sha256, parser: s.material.kind === 'pdf' ? PDF_TEXT_EXTRACTOR : SUBTITLE_PARSER,
});
const itemOf = (s: AcpScope): TutorEnvelope['item'] => ({ id: s.itemId, title: wrapMaterial(s.title, s.nonce, 'title') });
const row = (outcome: ToolOutcome, revisionId: string | null, errorCode: ReadCode | null, rest: Partial<Row> = {}): Row => ({
  outcome, revisionId, materialKey: revisionId === null ? null : 'A', chunker: null, query: null, places: null, pageFrom: null, pageTo: null, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 0, errorCode, ...rest,
});
const failed = (text: string, r: Row): Built => ({ isError: true, text, envelope: null, row: r });

/** At most `n` UTF-16 units, never ending inside a surrogate pair. */
function cut(text: string, n: number): string {
  if (text.length <= n) return text;
  const head = text.slice(0, n);
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

function getContext(scope: AcpScope, turn: ActiveTurn, m: PdfMaterial): Built {
  const it = itemOf(scope);
  const sel = turn.selection;
  const selection = sel === null ? null : { page: sel.anchor.pageIndex + 1, text: wrapMaterial(sel.text, scope.nonce, 'selection') };
  const lines = [
    `get_context · ${it.title} · item ${scope.itemId} · ${m.pageCount} pages · materials in scope: 1`,
    `the user is on page ${m.readerPage + 1}`,
    ...(selection === null
      ? ['attached selection: none']
      : [`attached selection · page ${selection.page}`, selection.text, SAY.citeFirst(selection.page)]),
  ];
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: {
      tool: 'get_context', item: it,
      context: { pageCount: m.pageCount, readerPage: m.readerPage + 1, selection, materials: 1 },
      returned: 1, total: 1, limited: false, next: null, provenance: provenance(scope),
    },
    row: row('ok', scope.revisionId, null, { chars: sel?.text.length ?? 0 }),
  };
}

function getOutline(scope: AcpScope, m: PdfMaterial): Built {
  const it = itemOf(scope);
  const all = m.outline.entries;
  const entries = all.slice(0, TUTOR_LIMITS.outlineEntries);
  const total = Math.max(m.outline.total, all.length);
  const limited = total > TUTOR_LIMITS.outlineEntries;
  const outline = entries.map((e) => ({
    title: wrapMaterial(e.title, scope.nonce, 'outline'),
    depth: e.depth,
    page: e.pageIndex === null ? null : e.pageIndex + 1,
    cite: e.pageIndex === null ? null : citeToken(e.pageIndex),
  }));
  const lines = [`get_outline · ${it.title} · returned ${entries.length} of ${total} entries · limited: ${yesNo(limited)} · next: none`];
  if (entries.length === 0) lines.push(SAY.noOutline);
  else {
    if (limited) lines.push(SAY.outlineCut);
    if (!m.outline.complete) lines.push(SAY.outlineLoading);
    outline.forEach((e, k) => {
      lines.push(`entry ${k + 1} · depth ${e.depth} · ${e.page === null ? 'no page' : `page ${e.page} · cite ${e.cite}`}`, e.title);
    });
  }
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: { tool: 'get_outline', item: it, outline, returned: entries.length, total, limited, next: null, provenance: provenance(scope) },
    row: row(limited ? 'limited' : 'ok', scope.revisionId, null, { chars: entries.reduce((n, e) => n + e.title.length, 0) }),
  };
}

/** A cue's own line breaks as the model reads them. */
const oneLine = (text: string): string => text.replace(/\r\n|\r|\n/g, ' / ');
/** The track's language as the model reads it: only a language tag is printed outside a marker, anything else is as good as none. */
const langOf = (language: string | null): string => (language !== null && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(language) ? language : 'unlabelled');
const cueKey = (m: TimeMaterial, c: CueRow): string => `${m.track?.sha256 ?? ''}:${c.index}`;

function getTimeContext(scope: AcpScope, turn: ActiveTurn, m: TimeMaterial, deps: ToolDeps): Built {
  const it = itemOf(scope);
  const clock = (ms: number): string => formatClock(ms, m.durationMs);
  // The line showing is read from the stored cues of the turn's track, never from what the reader drew.
  const now = m.track === null ? '' : deps.cues.cuesAt(m.track.sha256, m.readerMs).map((c) => oneLine(c.text)).join(' / ');
  const current = now === '' ? null : wrapMaterial(now, scope.nonce, 'subtitle');
  const lines = [
    `get_context · ${it.title} · item ${scope.itemId} · ${m.media} · length ${clock(m.durationMs)} · materials in scope: 1`,
    `the user is at ${clock(m.readerMs)}`,
    m.track === null ? SAY.noSubtitles : `subtitles: ${langOf(m.track.language)} · ${m.track.cues} cues`,
    ...(current === null ? [] : [`subtitle at ${clock(m.readerMs)}:`, current]),
    ...(m.media === 'video' ? [turn.frame === null ? 'attached still frame: none' : SAY.frame(clock(turn.frame.atMs), turn.frame.sent)] : []),
    SAY.citeTime,
  ];
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: {
      tool: 'get_context', item: it,
      context: {
        kind: 'time', media: m.media, durationMs: m.durationMs, readerMs: m.readerMs,
        track: m.track === null ? null : { language: m.track.language, cues: m.track.cues }, current, frame: turn.frame && { atMs: turn.frame.atMs }, materials: 1,
      },
      returned: 1, total: 1, limited: false, next: null, provenance: provenance(scope),
    },
    row: row('ok', scope.revisionId, null, { chars: now.length }),
  };
}

function getTimeOutline(scope: AcpScope): Built {
  const it = itemOf(scope);
  return {
    isError: false,
    text: [`get_outline · ${it.title} · returned 0 of 0 entries · limited: no · next: none`, SAY.noTimeOutline].join('\n'),
    envelope: { tool: 'get_outline', item: it, outline: [], returned: 0, total: 0, limited: false, next: null, provenance: provenance(scope) },
    row: row('ok', scope.revisionId, null),
  };
}

/**
 * The cues of a window of at most ten minutes, whole, as far as every limit allows: 400 cues listed a call (duplicates too), 24,000 characters
 * of new cues (text only; one cue is at most 1,000), the turn's 2,000 new cues. A cue this ACP session already returned comes back as a
 * duplicate, without its text and without counting. What comes back is one run of consecutive cue numbers, and that run is
 * what the read records — the citation check counts every cue in it as returned.
 */
function readTranscript(scope: AcpScope, m: TimeMaterial, turn: ActiveTurn, args: TranscriptArgs, deps: ToolDeps): Built {
  const track = m.track;
  if (track === null) return failed(SAY.noTranscript, row('failed', scope.revisionId, 'NO_TRANSCRIPT'));
  const from = args.from_ms;
  const wide = from + TUTOR_LIMITS.transcriptWindowMs;
  const end = Math.min(args.to_ms ?? wide, wide, m.durationMs);
  // A call that gave no to_ms asked for the default window: nothing was cut from it.
  const cutShort = args.to_ms !== undefined && args.to_ms > wide && wide < m.durationMs;
  const clock = (ms: number): string => formatClock(ms, m.durationMs);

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
    return failed(SAY.transcriptBudget, row('refused', scope.revisionId, 'TRANSCRIPT_BUDGET'));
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
  if (fresh === 0 && stopAt !== null && !listFull) return failed(SAY.transcriptBudget, row('refused', scope.revisionId, 'TRANSCRIPT_BUDGET'));

  const it = itemOf(scope);
  const limited = stopAt !== null || cutShort;
  // A call with no new cue goes on only where the next cue lies after its start: the same answer is never given twice.
  const stopNext = stopAt === null ? null : fresh > 0 ? { from_ms: Math.max(stopAt.startMs, from + 1) } : stopAt.startMs > from ? { from_ms: stopAt.startMs } : null;
  const next = stopAt !== null ? stopNext : cutShort ? { from_ms: end } : null;
  const msFrom = out.length === 0 ? from : out[0]!.cue.startMs;
  const msTo = out.length === 0 ? end : Math.max(...out.map((o) => o.cue.endMs));
  const head = `read_transcript · ${it.title} · ${clock(msFrom)}–${clock(msTo)} of ${clock(m.durationMs)} · subtitles ${langOf(track.language)}`
    + ` · returned ${out.length} of ${track.cues} cues · limited: ${yesNo(limited)} · next: ${next === null ? 'none' : `from_ms ${next.from_ms}`}`;

  const news = out.filter((o) => !o.duplicate);
  const block = news.length === 0 ? null : wrapMaterial(news.map((o) => `[${clock(o.cue.startMs)}] ${oneLine(o.cue.text)}`).join('\n'), scope.nonce, 'transcript');
  const lines = [head];
  if (out.length === 0) lines.push(SAY.noCues(clock(from), clock(end)));
  if (news.length > 0) lines.push(`cite a cue by its stamp: [${clock(news[0]!.cue.startMs)}] gives ${timeCiteToken(news[0]!.cue.startMs, m.durationMs)}`);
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
    anchor: { kind: m.media, revisionId: scope.revisionId, startMs: o.cue.startMs, endMs: o.cue.endMs },
    label: clock(o.cue.startMs), cite: timeCiteToken(o.cue.startMs, m.durationMs), duplicate: o.duplicate,
  }));
  const range = out.length === 0 ? {} : { cueFrom: out[0]!.cue.index, cueTo: out[out.length - 1]!.cue.index, trackSha256: track.sha256 };
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: {
      tool: 'read_transcript', item: it, transcript: { text: block, cues }, returned: out.length, total: track.cues, limited, next,
      provenance: { revisionId: scope.revisionId, sha256: track.sha256, parser: SUBTITLE_PARSER },
    },
    row: row(out.length > 0 && duplicates === out.length ? 'duplicate' : limited ? 'limited' : 'ok', scope.revisionId, null, { msFrom, msTo, duplicatePages: duplicates, chars, ...range }),
    commit: () => {
      for (const o of news) m.returnedCues.add(cueKey(m, o.cue));
      turn.cuesReturned += news.length;
    },
  };
}

/** Waits (at most pendingWaitMs) for the first asked page of a PDF whose text is pending; stops early when the turn ends. */
async function awaitText(scope: AcpScope, first: number, deps: ToolDeps, current: () => boolean) {
  let state = deps.text.stateOf(scope.sha256);
  if (state.state !== 'pending') return state;
  deps.prioritize(scope.sha256);
  const until = deps.now() + TUTOR_LIMITS.pendingWaitMs;
  const arrived = () => deps.text.pages(scope.sha256, first, first).length > 0;
  while (state.state === 'pending' && !arrived() && current() && deps.now() < until) {
    await deps.delay(PENDING_POLL_MS);
    state = deps.text.stateOf(scope.sha256);
  }
  return state;
}

/**
 * The asked pages from the first on, as far as every limit allows: five a call, 24,000 characters a call (whole pages),
 * 12,000 a page (cut), the turn's 40 new pages. A page this ACP session already returned comes back as a duplicate,
 * without its text. What comes back is always one contiguous run from the first asked page, and that run is what the
 * read records — the citation check counts every page in it as returned.
 */
function readPages(scope: AcpScope, m: PdfMaterial, turn: ActiveTurn, args: ReadArgs, deps: ToolDeps, pending: boolean): Built {
  const first = args.from - 1;
  const last = (args.to ?? args.from) - 1;
  const rows = new Map(deps.text.pages(scope.sha256, first, Math.min(last, first + TUTOR_LIMITS.pagesPerCall - 1)).map((r) => [r.pageIndex, r.text]));
  const remaining = Math.max(0, TUTOR_LIMITS.pagesPerTurn - turn.pagesReturned);
  const out: Array<{ pageIndex: number; text: string | null; truncated: boolean }> = [];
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
      out.push({ pageIndex: p, text: null, truncated: false });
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
    out.push({ pageIndex: p, text: kept, truncated: kept.length < text.length });
  }

  if (out.length === 0) {
    if (stop?.why === 'budget') return failed(SAY.budget, row('refused', scope.revisionId, 'PAGE_BUDGET'));
    if (stop?.why === 'pending') return failed(SAY.pending, row('pending', scope.revisionId, 'TEXT_PENDING'));
    return failed(SAY.beyond, row('failed', scope.revisionId, 'BEYOND_INDEX'));
  }

  const it = itemOf(scope);
  const limited = stop !== null;
  const next = stop !== null && (stop.why === 'call' || stop.why === 'pending') ? { from: stop.at + 1 } : null;
  const pages = out.map((o) => ({
    anchor: { kind: 'pdf' as const, revisionId: scope.revisionId, precision: 'page' as const, pageIndex: o.pageIndex },
    label: mainStrings.tutor.pageLabel(o.pageIndex + 1),
    cite: citeToken(o.pageIndex),
    text: o.text === null ? null : wrapMaterial(o.text, scope.nonce, { page: o.pageIndex + 1 }),
    duplicate: o.text === null,
    truncated: o.truncated,
  }));
  const lines = [
    `read_pdf_pages · ${it.title} · returned ${out.length} of ${m.pageCount} pages · limited: ${yesNo(limited)} · next: ${next === null ? 'none' : `from ${next.from}`}`,
  ];
  for (const p of pages) {
    const head = `page ${p.anchor.pageIndex + 1} · cite ${p.cite}`;
    if (p.text === null) lines.push(`${head} · ${SAY.duplicate}`);
    else lines.push(p.truncated ? `${head} · ${SAY.truncated}` : head, p.text);
  }
  if (stop?.why === 'budget') lines.push(SAY.budget);
  if (stop?.why === 'beyond') lines.push(`page ${stop.at + 1} · ${SAY.beyond}`);
  if (stop?.why === 'pending') lines.push(`page ${stop.at + 1} · ${SAY.pending}`);
  const duplicates = pages.filter((p) => p.duplicate).length;
  const newPages = out.filter((o) => o.text !== null).map((o) => o.pageIndex);
  return {
    isError: false,
    text: lines.join('\n'),
    envelope: { tool: 'read_pdf_pages', item: it, pages, returned: out.length, total: m.pageCount, limited, next, provenance: provenance(scope) },
    row: row(duplicates === out.length ? 'duplicate' : limited ? 'limited' : 'ok', scope.revisionId, null, {
      pageFrom: first, pageTo: first + out.length - 1, duplicatePages: duplicates, chars,
    }),
    commit: () => {
      for (const p of newPages) m.returnedPages.add(p);
      turn.pagesReturned += newPages.length;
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
  const tool = name;
  const started = deps.now();
  const parsed = TOOL_INPUTS[tool].safeParse(rawArgs === undefined ? {} : rawArgs);
  const args = parsed.success ? (parsed.data as { item?: string; from?: number; to?: number; from_ms?: number; to_ms?: number }) : null;
  const verdict = guardToolArgs(scope, tool, args ?? {});
  const turn = scope.activeTurn;
  if (turn === null || (!verdict.ok && verdict.code === 'NO_TURN')) return { isError: true, text: SAY.outside, envelope: null, read: null };

  const messageId = turn.tutorMessageId;
  const current = (): boolean => scope.activeTurn?.tutorMessageId === messageId;
  const asked = tool === 'read_pdf_pages' && args?.from !== undefined ? { from: args.from - 1, to: (args.to ?? args.from) - 1 } : null;
  const msFrom = tool === 'read_transcript' && args?.from_ms !== undefined ? args.from_ms : null;
  onStart?.({ tool, outcome: 'ok', pageFrom: asked?.from ?? null, pageTo: asked?.to ?? null, msFrom, msTo: null, withSelection: turn.selection !== null, errorCode: null, key: null, query: null, places: null });

  // The question ended (stopped, failed, or another began) before the result was ready: nothing is kept or recorded.
  const ended = (): ToolCallResult => ({ isError: true, text: SAY.ended, envelope: null, read: null });
  const finish = (b: Built): ToolCallResult => {
    if (!current()) return ended();
    b.commit?.();
    return { isError: b.isError, text: b.text, envelope: b.envelope, read: { tool, ...b.row, ms: Math.max(0, Math.round(deps.now() - started)) } };
  };

  const outside = (): Built => failed(SAY.outside, row('refused', null, 'OUT_OF_SCOPE'));
  if (args === null) return finish(failed(SAY.badArgs, row('failed', null, 'BAD_ARGS')));
  if (!verdict.ok) return finish(outside());
  const material = scope.material;
  if (tool === 'get_context') {
    if (!guardPromptSelection(scope, turn.selection).ok) return finish(outside());
    return finish(material.kind === 'pdf' ? getContext(scope, turn, material) : getTimeContext(scope, turn, material, deps));
  }
  if (tool === 'get_outline') return finish(material.kind === 'pdf' ? getOutline(scope, material) : getTimeOutline(scope));
  if (tool === 'read_transcript') {
    // The guard let only a recording's scope through; this keeps the narrowing honest.
    return finish(material.kind === 'time' ? readTranscript(scope, material, turn, args as TranscriptArgs, deps) : outside());
  }

  if (material.kind !== 'pdf') return finish(outside());
  const read = args as ReadArgs;
  // A used-up budget cannot return a new page: refused before the scheduler is asked or anything is waited for.
  if (turn.pagesReturned >= TUTOR_LIMITS.pagesPerTurn && !material.returnedPages.has(read.from - 1)) {
    return finish(failed(SAY.budget, row('refused', scope.revisionId, 'PAGE_BUDGET')));
  }
  const state = await awaitText(scope, read.from - 1, deps, current);
  const still = scope.activeTurn;
  if (still === null || !current()) return ended();
  if (state.state === 'empty' || state.state === 'failed') {
    const why = NO_TEXT[state.state === 'empty' ? 'empty' : state.reason];
    return finish(failed(SAY.noText(why.why), row('failed', scope.revisionId, why.code)));
  }
  return finish(readPages(scope, material, still, read, deps, state.state === 'pending'));
}
