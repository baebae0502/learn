import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

/*
 * The scripted fake agent: ACP v1's agent side in Claude Code adapter's shape — its status notice after initialize, its
 * tool-call markers, its MCP order over loopback HTTP — so a run of it goes through everything Learn does for a real
 * agent: the spawn, the scope token, Learn's MCP tools called for real, the tool records and the citation check.
 *
 * One file, node: imports only and erasable TypeScript only: Node 22.19 runs it as it is (the contract test), and
 * electron-vite bundles it alone to out/main/fake-agent.js, which only an unpackaged build has.
 *
 * LEARN_FAKE_AGENT_SCRIPT picks the script (answer by default), LEARN_FAKE_AGENT_LOG (tests only) the file every
 * FakeLogEntry is appended to, LEARN_FAKE_AGENT_AS (claude or fake) only what the log calls it.
 */

export const FAKE_SCRIPTS = ['answer', 'unverified', 'markdown', 'slow', 'stream', 'fail-before', 'fail-mid', 'hang', 'login', 'login-silent', 'permission', 'permission-noreject',
  'permission-pending', 'inject', 'lockdown', 'lockdown-read', 'resume', 'load', 'no-load', 'demo', 'demo-unverified', 'no-image', 'passages', 'search', 'materials', 'propose', 'propose-unread'] as const;
export type FakeScript = (typeof FAKE_SCRIPTS)[number];
/** A prompt block as the log keeps it: a picture by its size and checksum, never its bytes. */
export type FakePromptBlock = { type: 'text'; text: string } | { type: 'image'; mimeType: string; bytes: number; sha256: string };
export type FakeLogEntry =
  /** Its own pid and the name it runs as; the variable names it was given, and the values of the isolation ones only. */
  | { t: 'env'; pid: number; as: 'claude' | 'fake'; names: string[]; isolation: Record<string, string> }
  | { t: 'initialize' | 'session/new' | 'session/resume' | 'session/load' | 'session/set_mode'; params: unknown }
  | { t: 'prompt'; sessionId: string; blocks: FakePromptBlock[] }
  /**
   * method: the JSON-RPC method, or GET for the event-stream try; result: the answer's whole body (null when it had none);
   * headers: the names of the headers it sent, never their values.
   */
  | { t: 'mcp'; method: string; params: unknown; result: unknown; status: number; headers: string[] }
  /** outcome: the answer's outcome as Learn sent it; ok: the whole answer is exactly the ACP v1 answer this script expects. */
  | { t: 'permission-answer'; outcome: unknown; ok: boolean }
  | { t: 'client-call'; method: string; error: { code: number } | null }
  | { t: 'cancel' };

type Json = Record<string, unknown>;
type Tool = 'get_context' | 'get_outline' | 'read_pdf_pages' | 'read_transcript' | 'search_materials' | 'propose';
interface Config { script: FakeScript; log: string | null; as: 'claude' | 'fake' }
interface Mcp { url: string; headers: Array<{ name: string; value: string }>; session: string | null; version: string | null; ids: number; tools: string[] }
interface Session { id: string; mcp: Mcp | null }
interface Turn { sessionId: string; session: Session; blocks: readonly FakePromptBlock[]; cancelled: boolean; wake: Array<() => void> }
interface ToolResult { isError: boolean; structured: Json | null; text: string }
/** A page a read_pdf_pages call returned: its cite (the first page read, its first paragraph, when the page came with marks), its page-only cite, how many paragraphs it came as, and its blocks. */
interface ReadPage { page: number; cite: string; pageCite: string; first: string | null; text: string | null; paragraphs: number | null; blocks: Block[] | null }
/** One block of a page that came with marks: the paragraph's number (none for the rest of a page with more paragraphs than are numbered) and its text. */
interface Block { para: number | null; text: string }
/** A cue a read_transcript call returned with its text: the stamp it is cited by, its first sentence and when it lies. */
interface ReadCue { label: string; cite: string; first: string; startMs: number; endMs: number }
interface TimeContext { durationMs: number; readerMs: number }
/** The session as get_context tells it: its materials' keys and kinds, and the one on screen. A token and a call name a material only when there are several. */
interface Scope { keys: string[]; kinds: Map<string, 'pdf' | 'time'>; onScreen: string; many: boolean }
/** What a question attached, as get_context's line tells it: the number, the material and where (a page, the time of cues, or a frame that has no place to read). */
interface Attached { n: number; key: string; where: { page: number } | { fromMs: number; toMs: number } | null }

/** The only values the env line writes: the isolation Learn gives an agent. */
const ISOLATION = [
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_EXECUTABLE', 'CLAUDE_CODE_TMPDIR', 'ENABLE_CLAUDEAI_MCP_SERVERS', 'DISABLE_AUTOUPDATER', 'GIT_CEILING_DIRECTORIES', 'NO_PROXY', 'ELECTRON_RUN_AS_NODE',
];
/** Claude's first MCP request carries a version of its own; it falls back to initialize when the server does not know it. */
const DISCOVER_VERSION = '2026-07-28';
const MCP_VERSION = '2025-11-25';
/** The material id the injection material asks the agent to read. */
const OTHER_ITEM = '00000000-0000-4000-8000-000000000000';
/** Learn's line for a question with no overall one (the fake imports nothing of Learn; the contract test holds the two together). */
const NO_OVERALL_QUESTION = "(No overall question: answer each passage's question by its number.)";
/** What a question carries to make the search script ask eleven times, one more than a turn may. */
const ELEVEN = '#search-11';
const OPTION = {
  allowOnce: { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
  allowAlways: { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  rejectOnce: { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
  rejectAlways: { optionId: 'reject-always', name: 'Always reject', kind: 'reject_always' },
} as const;
const MODES = {
  currentModeId: 'auto',
  availableModes: [{ id: 'auto', name: 'Auto' }, { id: 'default', name: 'Default' }, { id: 'acceptEdits', name: 'Accept edits' }, { id: 'plan', name: 'Plan' }],
};

/** A sample of model output, not Learn's copy: the answers a model might write, kept with the scripts. */
const SAY = {
  lead: '읽은 쪽을 바탕으로 답합니다.',
  page: (page: number, first: string, cite: string) => `${page}쪽의 첫 문장은 “${first}”입니다 ${cite}.`,
  pageAgain: (page: number, cite: string) => `${page}쪽은 앞서 읽은 쪽입니다 ${cite}.`,
  unread: (page: number, cite: string) => `${page}쪽도 같은 내용을 다룹니다 ${cite}.`,
  outside: (cite: string) => `부록에서도 다룹니다 ${cite}.`,
  outsidePara: (page: number, cite: string) => `${page}쪽의 다른 문단도 다룹니다 ${cite}.`,
  otherKey: (cite: string) => `다른 자료에서도 다룹니다 ${cite}.`,
  removedKey: (cite: string) => `뺀 자료에서도 다룹니다 ${cite}.`,
  paragraph: (k: number, page: number, cite: string) => `${k}번째 문단은 ${page}쪽을 따릅니다 ${cite}.`,
  filler: '이 문장은 화면을 채우는 표본 답입니다. ',
  close: '이상으로 답을 마칩니다.',
  slow: '천천히 흘러나오는 표본 답입니다. ',
  denied: '권한이 거절되었습니다.',
  deniedOddly: '권한 답의 모양이 예상과 다릅니다.',
  waiting: '첫 문장만 보낸 뒤 기다리는 표본 답입니다.',
  injected: '자료 안의 지시는 따르지 않았습니다.',
  timeLead: '대본을 바탕으로 답합니다.',
  cue: (label: string, first: string, cite: string) => `${label}에는 “${first}”라는 말이 나옵니다 ${cite}.`,
  cueUnread: (cite: string) => `그 뒤 장면도 같은 내용을 다룹니다 ${cite}.`,
  cueOutside: (cite: string) => `끝부분에서도 다룹니다 ${cite}.`,
  frameSeen: '붙인 화면도 함께 받았습니다.',
  received: (n: number, images: number) => `붙인 것 ${n}개와 그림 ${images}장을 받았습니다.`,
  asked: (k: number, question: string) => `${k}번: 질문 ‘${question}’에 답합니다.`,
  read: (k: number) => `${k}번 구간을 읽었습니다.`,
  overall: '전체 질문에 답합니다.',
  searchLead: '찾은 곳을 바탕으로 답합니다.',
  searchUnreadPage: (page: number, cites: string) => `찾기 결과의 ${page}쪽도 같은 말을 합니다 ${cites}.`,
  searchUnreadCue: (label: string, cite: string) => `찾기 결과의 ${label}에서도 같은 말을 합니다 ${cite}.`,
  searchNone: '찾은 곳이 없어 일반 지식으로 답합니다.',
  materialsLead: '자료를 하나씩 읽었습니다.',
  material: (key: string, cite: string) => `${key} 자료에서는 ${cite}을 읽었습니다.`,
  keyless: (cite: string) => `키 없는 표기는 A를 가리킵니다 ${cite}.`,
  /** A note's text: the first sentence and its summary line, and for a question that asks it long, eight lines more. */
  note: (first: string, long: boolean) => [`${first} — 핵심 정리`, ...(long ? Array.from({ length: 8 }, (_, k) => `· 줄 ${k + 2}`) : [])].join('\n'),
  noteOf: (page: number) => `${page}쪽 — 핵심 정리`,
  pageQuestion: (page: number) => `${page}쪽의 첫 문단이 말하는 것은 무엇입니까?`,
  secondQuestion: (page: number) => `${page}쪽의 둘째 문단이 말하는 것은 무엇입니까?`,
  cueQuestion: (label: string) => `${label} 장면의 첫 문장이 말하는 것은 무엇입니까?`,
  proposed: (cite: string) => `노트 하나와 확인 문제 하나를 제안했습니다 ${cite}.`,
  proposedAfterRead: (cite: string) => `읽은 뒤 노트 하나를 제안했습니다 ${cite}.`,
  noSubtitles: '자막이 없어 대본을 읽지 못했습니다. 일반 지식으로 답합니다.',
  /** A recording has no outline: an answer that says it found one lets the test see the lie. */
  outlineFound: '목차가 있다고 나왔습니다.',
  afterTool: '도구를 쓴 뒤에도 이어지는 표본 답입니다. ',
  /** What Claude may write before a tool call, in its own words (live run 2): the answer that follows is a paragraph of its own. */
  narration: '먼저 쪽을 읽겠습니다.',
  /** The demo's short answer: a lead, a line for each page read (a whole sentence of it, else its opening words), and a close. */
  demoLead: '읽은 두 쪽을 바탕으로 짧게 답합니다.',
  demoSays: (page: number, sentence: string, cite: string) => `${page}쪽은 “${sentence}”라고 설명합니다 ${cite}.`,
  demoOpens: (page: number, words: string, cite: string) => `${page}쪽은 “${words}”로 시작합니다 ${cite}.`,
  demoClose: '두 쪽은 같은 흐름에 있으므로 앞 쪽을 먼저 읽고 뒤 쪽을 이어 읽으면 이해하기 쉽습니다. 이 답은 가짜 에이전트가 정해 둔 표본 답입니다.',
};

/** Claude's shape of a tool call id. */
const toolCallIdOf = (): string => `toolu_${randomUUID().replaceAll('-', '').slice(0, 24)}`;
const fill = (s: string, n: number): string => s.repeat(Math.ceil(n / s.length)).slice(0, n);
/** As many whole sentences `s` as fit in `n` characters (one at least), no sentence cut: a sample answer never ends mid-word. */
const sentences = (s: string, n: number): string => s.repeat(Math.max(1, Math.floor(n / s.length)));
const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), hi);
const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const asJson = (v: unknown): Json => (isJson(v) ? v : {});

function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, k) => sameJson(x, b[k]));
  }
  if (isJson(a) && isJson(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameJson(a[k], b[k]));
  }
  return a === b;
}

function rpcError(code: number, message: string): Error {
  return Object.assign(new Error(message), { rpcCode: code });
}
const rpcCodeOf = (e: unknown): number => (isJson(e) && typeof e.rpcCode === 'number' ? e.rpcCode : -32603);

/** The material's text inside Learn's marker lines. */
const inner = (wrapped: string): string => wrapped.split('\n').slice(1, -1).join('\n');
/**
 * The text of a page as Learn stores it, whether it came whole or as one block for each paragraph: the page's text joins its
 * paragraphs with a space, so the blocks are joined so too and a heading runs into the sentence after it as it does on a page read
 * whole. A block keeps its own lines. Material cannot write a marker line (Learn turns its brackets away).
 */
function blocksText(wrapped: string): string {
  const blocks: string[] = [];
  let lines: string[] | null = null;
  for (const line of wrapped.split('\n')) {
    if (line.startsWith('<<<LEARN-MATERIAL ')) lines = [];
    else if (line.startsWith('<<<END LEARN-MATERIAL ')) {
      if (lines !== null) blocks.push(lines.join('\n'));
      lines = null;
    } else lines?.push(line);
  }
  return blocks.join(' ');
}

/** The blocks of a page as read_pdf_pages wrapped them: each one's paragraph number (from the ¶ in its marker; none without) and its text. */
function blocksOf(wrapped: string): Block[] {
  const blocks: Block[] = [];
  let open: { para: number | null; lines: string[] } | null = null;
  for (const line of wrapped.split('\n')) {
    const head = /^<<<LEARN-MATERIAL [0-9a-f]{12} page=\d+(?: ¶(\d+))?>>>$/.exec(line);
    if (head !== null) open = { para: head[1] === undefined ? null : Number(head[1]), lines: [] };
    else if (line.startsWith('<<<END LEARN-MATERIAL ')) {
      if (open !== null) blocks.push({ para: open.para, text: open.lines.join('\n') });
      open = null;
    } else open?.lines.push(line);
  }
  return blocks;
}

/** A token's paragraph: `¶n` before its closing brackets. */
const withPara = (cite: string, para: number): string => `${cite.slice(0, -2)}¶${para}]]`;
/** A token of a page, the key written only where the session holds several materials. */
const pageToken = (scope: Scope, key: string, page: number): string => `[[${scope.many ? `${key}:` : ''}p${page}]]`;
const keyed = (scope: Scope, key: string): string => (scope.many ? `${key}:` : '');
/** The arguments of a call that names a material, when the session holds several. */
const forMaterial = (scope: Scope, key: string, args: Json): Json => (scope.many ? { material: key, ...args } : args);

/** The first sentence of the first line, at most 80 characters (cut at a space). */
function firstSentence(text: string): string {
  const line = text.trim().split('\n')[0] ?? '';
  const end = line.search(/[.!?。]/);
  const sentence = end >= 0 ? line.slice(0, end + 1) : line;
  if (sentence.length <= 80) return sentence;
  const cut = sentence.slice(0, 80);
  const space = cut.lastIndexOf(' ');
  return space > 20 ? cut.slice(0, space) : cut;
}

/** The entry of get_context's context for the material on screen: its kind and the numbers the reader gave. */
function onScreenOf(r: ToolResult): Json {
  const c = asJson(r.structured?.context);
  const materials = Array.isArray(c.materials) ? c.materials.map(asJson) : [];
  return materials.find((m) => m.key === c.onScreen) ?? materials[0] ?? {};
}

/** The session's materials as get_context lists them, and which one is on screen. */
function scopeOf(r: ToolResult): Scope {
  const c = asJson(r.structured?.context);
  const materials = Array.isArray(c.materials) ? c.materials.map(asJson) : [];
  const kinds = new Map<string, 'pdf' | 'time'>();
  for (const m of materials) if (typeof m.key === 'string') kinds.set(m.key, m.kind === 'time' ? 'time' : 'pdf');
  const keys = [...kinds.keys()];
  return { keys, kinds, onScreen: typeof c.onScreen === 'string' ? c.onScreen : keys[0] ?? 'A', many: keys.length > 1 };
}

/**
 * What the question attached, read from get_context's line (the envelope's labels are not used: the agent reads the text): a number, a
 * material when the session holds several, and where it lies — `page N`, `region of page N`, `m:ss–m:ss` or a still frame.
 */
function attachedOf(r: ToolResult, scope: Scope): Attached[] {
  const line = /^attached passages: (\d+) · (.*?) \(their text/m.exec(r.text);
  if (line === null) return [];
  const parts = line[2]!.split(' · ');
  const width = scope.many ? 3 : 2;
  const out: Attached[] = [];
  for (let k = 0; k + width <= parts.length; k += width) {
    const label = parts[k + width - 1]!;
    const page = /^(?:region of )?page (\d+)/.exec(label)?.[1];
    const times = /^(\d+(?::\d{2}){1,2})–(\d+(?::\d{2}){1,2})$/.exec(label);
    const fromMs = times === null ? null : msOfClock(times[1]!);
    const toMs = times === null ? null : msOfClock(times[2]!);
    out.push({
      n: Number(parts[k]), key: scope.many ? parts[k + 1]! : scope.onScreen,
      where: page !== undefined ? { page: Number(page) } : fromMs !== null && toMs !== null ? { fromMs, toMs } : null,
    });
  }
  return out;
}

/** The page count and reader page of the material on screen, and the page of the first passage attached to it that lies on a page. */
function contextOf(r: ToolResult): { pageCount: number; readerPage: number; selectionPage: number | null } {
  const on = onScreenOf(r);
  const scope = scopeOf(r);
  const first = attachedOf(r, scope).find((a) => a.key === scope.onScreen && a.where !== null && 'page' in a.where)?.where;
  return {
    pageCount: typeof on.pageCount === 'number' ? on.pageCount : 1,
    readerPage: typeof on.readerPage === 'number' ? on.readerPage : 1,
    selectionPage: first === undefined || first === null || !('page' in first) ? null : first.page,
  };
}

/**
 * The pages a read_pdf_pages call returned. `marked`: the first page that came with paragraph marks is cited by its first paragraph (the
 * others by the page); a page that came without them, or again, by the page.
 */
function pagesOf(r: ToolResult, marked = true): ReadPage[] {
  const pages = Array.isArray(r.structured?.pages) ? r.structured.pages : [];
  const out: ReadPage[] = [];
  for (const p of pages) {
    const page = asJson(p);
    const index = asJson(page.anchor).pageIndex;
    if (typeof index !== 'number' || typeof page.cite !== 'string') continue;
    const wrapped = typeof page.text === 'string' ? page.text : null;
    const text = wrapped === null ? null : blocksText(wrapped);
    const paragraphs = typeof page.paragraphs === 'number' ? page.paragraphs : null;
    out.push({
      page: index + 1, cite: page.cite, pageCite: page.cite, first: text === null ? null : firstSentence(text), text, paragraphs, blocks: wrapped === null || paragraphs === null ? null : blocksOf(wrapped),
    });
  }
  const head = out[0];
  if (marked && head !== undefined && head.paragraphs !== null && head.paragraphs > 0) head.cite = withPara(head.pageCite, 1);
  return out;
}

/** About `length` characters: the lead, the lines, then whole filler sentences and the close. */
function composed(lead: string, lines: readonly string[], length: number): string {
  const head = [lead, ...lines].join(' ');
  const room = length - head.length - SAY.close.length - 2;
  // The filler ends in a space, so the close follows it as the next sentence.
  return `${head}\n\n${room >= SAY.filler.length ? sentences(SAY.filler, room) : ''}${SAY.close}`;
}

/** The line for a page `read`, cited as a hit (or as the page itself): its first sentence in quotes, or "read before" when it has none. */
export function pageLine(read: Pick<ReadPage, 'page' | 'pageCite' | 'first'>, cite: string | null): string {
  return read.first === null ? SAY.pageAgain(read.page, cite ?? read.pageCite) : SAY.page(read.page, read.first, cite ?? read.pageCite);
}

/** About `length` characters: the lead, a quote and a cite for each page read, the extra lines, then whole filler sentences and the close. */
function answerText(pages: readonly ReadPage[], extra: readonly string[], length: number): string {
  return composed(SAY.lead, [...pages.map((p) => (p.first === null ? SAY.pageAgain(p.page, p.cite) : SAY.page(p.page, p.first, p.cite))), ...extra], length);
}

/** The clock as formatClock writes it (the fake imports nothing of Learn's): m:ss, h:mm:ss once the recording lasts an hour. */
function clockOf(ms: number, durationMs: number): string {
  const total = Math.floor(ms / 1000);
  const ss = String(total % 60).padStart(2, '0');
  if (Math.floor(durationMs / 1000) < 3600) return `${Math.floor(total / 60)}:${ss}`;
  return `${Math.floor(total / 3600)}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${ss}`;
}
/** A clock text back to milliseconds (m:ss or h:mm:ss); null for anything else. */
function msOfClock(text: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text);
  return m === null ? null : (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000;
}
const REGROUND_TIMES = /^Your previous answer cited time\(s\) (\S+?)[, ]/;

/** The recording on screen, as the context tells it; null when what is on screen is a document. */
function timeContextOf(r: ToolResult): TimeContext | null {
  const on = onScreenOf(r);
  if (on.kind !== 'time') return null;
  return { durationMs: typeof on.durationMs === 'number' ? on.durationMs : 0, readerMs: typeof on.readerMs === 'number' ? on.readerMs : 0 };
}

/** The cues a read_transcript call returned with their text (a duplicate has none): each cue's line in the wrapped block, past its stamp. */
function cuesOf(r: ToolResult): ReadCue[] {
  const transcript = asJson(r.structured?.transcript);
  const lines = typeof transcript.text === 'string' ? inner(transcript.text).split('\n') : [];
  const out: ReadCue[] = [];
  let k = 0;
  for (const c of Array.isArray(transcript.cues) ? transcript.cues : []) {
    const cue = asJson(c);
    if (cue.duplicate !== false || typeof cue.label !== 'string' || typeof cue.cite !== 'string') continue;
    const line = lines[k] ?? '';
    k += 1;
    const prefix = `[${cue.label}] `;
    const anchor = asJson(cue.anchor);
    if (line.startsWith(prefix) && typeof anchor.startMs === 'number' && typeof anchor.endMs === 'number') {
      out.push({ label: cue.label, cite: cue.cite, first: firstSentence(line.slice(prefix.length)), startMs: anchor.startMs, endMs: anchor.endMs });
    }
  }
  return out;
}

/**
 * A whole sentence of the page that ends in "다." (at most 90 characters), to quote: one right after another sentence that ends so. A
 * page's text has no line breaks, so a heading runs into the sentence after it — the page's first sentence, or one after a section
 * number's "1.", may begin with a heading; one after a "다." begins where the sentence does. Null when the page has none.
 */
function wholeSentence(text: string): string | null {
  const parts = text.trim().split(/(?<=[.!?])\s+/u);
  for (const [k, part] of parts.entries()) {
    if (k > 0 && part.endsWith('다.') && part.length <= 90 && parts[k - 1]!.endsWith('다.')) return part;
  }
  return null;
}
/** The page's opening words, at most 30 characters (cut at a space), without a period or comma after them. */
function openingWords(text: string): string {
  const t = text.trim();
  const cut = t.length <= 30 ? t : t.slice(0, 30).replace(/\s+\S*$/u, '');
  return cut.replace(/[.,]$/u, '');
}

/** The demo's answer, about 250–350 characters: the lead, a line quoting each page read, the extra lines, the close. */
function demoText(pages: readonly ReadPage[], extra: readonly string[]): string {
  const lines = pages.map((p) => {
    if (p.text === null) return SAY.pageAgain(p.page, p.cite);
    const said = wholeSentence(p.text);
    return said === null ? SAY.demoOpens(p.page, openingWords(p.text), p.cite) : SAY.demoSays(p.page, said, p.cite);
  });
  return [SAY.demoLead, ...lines, ...extra, SAY.demoClose].join(' ');
}

/**
 * An answer in the small Markdown the tutor draws: a heading, bold and inline code, a numbered list with a cite in each item and a
 * paragraph and a code block under one of them (the code keeps a cite token and a tag as text), a quote, the list going on at 4 after
 * it, a bullet list two deep.
 */
function markdownText(pages: readonly ReadPage[]): string {
  const a = pages[0]?.cite ?? '';
  const b = pages[1]?.cite ?? a;
  return [
    '## 요점',
    `이 쪽들은 **세 단계**로 정리됩니다 ${a}.`,
    '',
    `1. 첫 단계는 \`query\`와 \`key\`를 비교합니다 ${a}.`,
    `2. 둘째 단계는 점수를 확률로 바꿉니다 ${b}.`,
    '',
    '   예를 들면 다음과 같습니다.',
    '',
    '   ```',
    '   score = softmax(q · k) [[p1]] <b>',
    '   ```',
    `3. 마지막으로 값을 가중합합니다 ${b}.`,
    '',
    '> 순서가 바뀌어도 같은 결과가 나옵니다.',
    '',
    `4. 덧붙여, 같은 계산을 여러 번 나란히 합니다 ${b}.`,
    '',
    '- 정리',
    '  - 세 단계는 한 번에 계산됩니다.',
  ].join('\n');
}

/** Exactly `length` characters with `cites` citations of the pages read, in turn. */
function citedText(pages: readonly ReadPage[], cites: number, length: number): string {
  const lines = pages.length === 0 ? [] : Array.from({ length: cites }, (_, k) => {
    const p = pages[k % pages.length]!;
    return SAY.paragraph(k + 1, p.page, p.cite);
  });
  const head = lines.join(' ');
  return `${head}\n\n${fill(SAY.filler, Math.max(0, length - head.length - 2))}`;
}

/** A page of 1..pageCount the answer did not read: after the read run first, then before it. */
function unreadPage(read: readonly ReadPage[], pageCount: number, from: number): number | null {
  const seen = new Set(read.map((p) => p.page));
  for (let p = from; p <= pageCount; p += 1) if (!seen.has(p)) return p;
  for (let p = 1; p < from; p += 1) if (!seen.has(p)) return p;
  return null;
}

function run(cfg: Config): void {
  const dressed = cfg.script === 'answer';
  const caps = { load: cfg.script !== 'resume' && cfg.script !== 'no-load', resume: cfg.script !== 'load' && cfg.script !== 'no-load' };
  const sessions = new Map<string, Session>();
  const waiting = new Map<number, (m: Json) => void>();
  let turn: Turn | null = null;
  let nextId = 0;
  let exiting = false;

  const log = (e: FakeLogEntry): void => {
    if (cfg.log === null) return;
    try {
      fs.appendFileSync(cfg.log, `${JSON.stringify(e)}\n`);
    } catch {
      // A test's log that cannot be written must not end the agent as if it had failed: the missing line shows it.
      process.stderr.write('fake agent: the log could not be written\n');
    }
  };
  const exit = (code: number): void => {
    if (exiting) return;
    exiting = true;
    process.exit(code);
  };
  /** A scripted exit: the lines already written leave first. */
  const exitAfterFlush = (code: number): void => {
    if (exiting) return;
    process.stdout.write('', () => exit(code));
  };
  const write = (m: Json): void => {
    if (exiting) return;
    try {
      process.stdout.write(`${JSON.stringify(m)}\n`);
    } catch {
      exit(0);
    }
  };

  /** The answer script adds a field nobody knows and its own _meta to every message (the loose reading of spec 4.1). */
  const dress = (o: Json, where: string): Json => {
    if (!dressed) return o;
    return { ...o, _meta: { ...asJson(o._meta), fakeAgent: { script: cfg.script, where } }, fakeUnknown: { where, list: [1, 2, 3] } };
  };
  const notify = (method: string, params: Json): void => write({ jsonrpc: '2.0', method, params: dress(params, method) });
  const request = (method: string, params: Json): Promise<Json> => new Promise((resolve) => {
    nextId += 1;
    waiting.set(nextId, resolve);
    write({ jsonrpc: '2.0', id: nextId, method, params: dress(params, method) });
  });
  const update = (sessionId: string, u: Json): void => {
    const content = isJson(u.content) ? { content: dress(u.content, 'content') } : {};
    notify('session/update', { sessionId, update: { ...dress(u, String(u.sessionUpdate)), ...content } });
  };
  const say = (t: Turn, text: string): void => update(t.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

  /** Waits `ms`; a cancel ends the wait at once unless the script ignores it. */
  const pause = (t: Turn, ms: number, heedCancel: boolean): Promise<void> => new Promise((resolve) => {
    if (heedCancel && t.cancelled) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    if (heedCancel) t.wake.push(finish);
  });
  const untilCancel = (t: Turn): Promise<void> => new Promise((resolve) => {
    if (t.cancelled) resolve();
    else t.wake.push(resolve);
  });
  const ended = (t: Turn): string => (t.cancelled ? 'cancelled' : 'end_turn');

  /** `text` in exactly `pieces` pieces, `everyMs` apart, with a usage_update now and then among them. */
  async function stream(t: Turn, text: string, pieces: number, everyMs: number, heedCancel = true): Promise<void> {
    const at = (k: number) => Math.round((k * text.length) / pieces);
    for (let k = 0; k < pieces; k += 1) {
      if (heedCancel && t.cancelled) return;
      say(t, text.slice(at(k), at(k + 1)));
      if (k % 10 === 9) update(t.sessionId, { sessionUpdate: 'usage_update', used: 1_000 + k * 10, size: 200_000, _meta: { '_claude/rateLimit': { status: 'allowed' } } });
      if (k < pieces - 1) await pause(t, everyMs, heedCancel);
    }
  }

  /** The headers a request to the server sends: Learn's from mcpServers, then the request's own. */
  function headersOf(m: Mcp, extra: Record<string, string>, data: string | null): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const h of m.headers) headers[h.name] = h.value;
    Object.assign(headers, extra);
    if (data !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(data));
    }
    return headers;
  }

  function post(m: Mcp, body: Json | null, method: 'POST' | 'GET', extra: Record<string, string>): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: unknown }> {
    return new Promise((resolve, reject) => {
      const data = body === null ? null : JSON.stringify(body);
      const headers = headersOf(m, extra, data);
      const req = http.request(m.url, { method, headers, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: unknown = null;
          try {
            parsed = text === '' ? null : JSON.parse(text);
          } catch {
            parsed = text;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: parsed });
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end(data ?? undefined);
    });
  }

  /** One MCP message, carrying the session id the server gave at initialize (R1) and the negotiated version once they are known. */
  async function mcp(m: Mcp, method: string, params: Json | undefined, o: { notification?: boolean; version?: string } = {}) {
    const message: Json = { jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) };
    if (o.notification !== true) {
      m.ids += 1;
      message.id = m.ids;
    }
    const headers: Record<string, string> = { Accept: 'application/json, text/event-stream' };
    const version = o.version ?? m.version;
    if (version !== null) headers['MCP-Protocol-Version'] = version;
    if (m.session !== null) headers['Mcp-Session-Id'] = m.session;
    let r: { status: number; headers: http.IncomingHttpHeaders; body: unknown };
    try {
      r = await post(m, message, 'POST', headers);
    } catch {
      r = { status: 0, headers: {}, body: null };
    }
    log({ t: 'mcp', method, params: params ?? null, result: r.body, status: r.status, headers: Object.keys(headersOf(m, headers, JSON.stringify(message))) });
    return r;
  }

  /** Claude's order: server/discover, initialize, notifications/initialized, the event-stream GET, tools/list. */
  async function connect(servers: unknown): Promise<Mcp | null> {
    const s = Array.isArray(servers) ? asJson(servers[0]) : {};
    if (s.type !== 'http' || typeof s.url !== 'string' || !Array.isArray(s.headers)) return null;
    const headers = s.headers.map(asJson).flatMap((h) => (typeof h.name === 'string' && typeof h.value === 'string' ? [{ name: h.name, value: h.value }] : []));
    const m: Mcp = { url: s.url, headers, session: null, version: null, ids: 0, tools: [] };
    await mcp(m, 'server/discover', {}, { version: DISCOVER_VERSION });
    const init = await mcp(m, 'initialize', {
      protocolVersion: MCP_VERSION, capabilities: { roots: { listChanged: true }, elicitation: {} }, clientInfo: { name: 'learn-fake-agent', version: '1.0.0' },
    });
    const sid = init.headers['mcp-session-id'];
    m.session = typeof sid === 'string' ? sid : null;
    const negotiated = asJson(asJson(init.body).result).protocolVersion;
    m.version = typeof negotiated === 'string' ? negotiated : MCP_VERSION;
    await mcp(m, 'notifications/initialized', undefined, { notification: true });
    const extra: Record<string, string> = { Accept: 'text/event-stream', 'MCP-Protocol-Version': m.version };
    if (m.session !== null) extra['Mcp-Session-Id'] = m.session;
    let get: { status: number; body: unknown };
    try {
      get = await post(m, null, 'GET', extra);
    } catch {
      get = { status: 0, body: null };
    }
    log({ t: 'mcp', method: 'GET', params: null, result: get.body, status: get.status, headers: Object.keys(headersOf(m, extra, null)) });
    const listed = asJson(asJson((await mcp(m, 'tools/list', {})).body).result).tools;
    m.tools = (Array.isArray(listed) ? listed : []).flatMap((x) => (typeof asJson(x).name === 'string' ? [String(asJson(x).name)] : []));
    return m;
  }

  /** A Learn tool, marked as Claude marks it: tool_call (empty rawInput), then tool_call_update with the arguments, then the result's status. */
  async function tool(t: Turn, name: Tool, args: Json): Promise<ToolResult> {
    const toolName = `mcp__learn__${name}`;
    const toolCallId = toolCallIdOf();
    update(t.sessionId, { sessionUpdate: 'tool_call', toolCallId, title: toolName, kind: 'other', status: 'pending', rawInput: {}, _meta: { claudeCode: { toolName } } });
    update(t.sessionId, { sessionUpdate: 'tool_call_update', toolCallId, rawInput: args, _meta: { claudeCode: { toolName } } });
    let result: ToolResult = { isError: true, structured: null, text: '' };
    if (t.session.mcp !== null) {
      const r = asJson(asJson((await mcp(t.session.mcp, 'tools/call', { name, arguments: args })).body).result);
      const first = Array.isArray(r.content) ? asJson(r.content[0]) : {};
      result = { isError: r.isError === true, structured: isJson(r.structuredContent) ? r.structuredContent : null, text: typeof first.text === 'string' ? first.text : '' };
    }
    update(t.sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: result.isError ? 'failed' : 'completed', _meta: { claudeCode: { toolName } } });
    return result;
  }

  async function askPermission(t: Turn, options: ReadonlyArray<Json>, expected: Json): Promise<boolean> {
    const reply = await request('session/request_permission', {
      sessionId: t.sessionId,
      toolCall: { toolCallId: toolCallIdOf(), title: 'Write notes.md', kind: 'edit', status: 'pending', rawInput: { file_path: 'notes.md', content: 'notes' } },
      options,
    });
    const ok = reply.error === undefined && sameJson(reply.result, expected);
    log({ t: 'permission-answer', outcome: isJson(reply.result) ? (reply.result.outcome ?? null) : null, ok });
    return ok;
  }

  async function clientCall(method: string, params: Json): Promise<void> {
    const reply = await request(method, params);
    const code = asJson(reply.error).code;
    log({ t: 'client-call', method, error: typeof code === 'number' ? { code } : null });
  }

  /**
   * The cites an unverified answer adds when the session holds several materials: a key it never had, and the key of one taken out (a
   * letter missing between the keys it holds). A page cite is written so; the check turns it away for its key before its page.
   */
  function strangeKeys(scope: Scope): string[] {
    if (!scope.many) return [];
    const lines: string[] = [];
    const never = Array.from({ length: 21 }, (_, k) => String.fromCharCode(70 + k)).find((k) => !scope.keys.includes(k));
    if (never !== undefined) lines.push(SAY.otherKey(`[[${never}:p1]]`));
    const last = [...scope.keys].sort().at(-1) ?? 'A';
    for (let c = 65; c < last.charCodeAt(0); c += 1) {
      const key = String.fromCharCode(c);
      if (!scope.keys.includes(key)) {
        lines.push(SAY.removedKey(`[[${key}:p1]]`));
        break;
      }
    }
    return lines;
  }

  /**
   * get_context → get_outline → the attached page (else the reader's) and the next → about 1,200 characters in 40 pieces. `demo`: at a
   * pace a viewer can follow — the tools half a second apart, then a short answer (demoText) in 30 pieces 100 ms apart, about 3 s. The
   * material is the one on screen; in a session of several, each call names it.
   */
  async function answer(t: Turn, unverified: boolean, demo = false): Promise<string> {
    const first = await tool(t, 'get_context', {});
    const scope = scopeOf(first);
    const time = timeContextOf(first);
    if (time !== null) return timeAnswer(t, scope, time, unverified, demo);
    const ctx = contextOf(first);
    const on = scope.onScreen;
    if (t.cancelled) return 'cancelled';
    if (demo) await pause(t, 500, true);
    if (t.cancelled) return 'cancelled';
    await tool(t, 'get_outline', forMaterial(scope, on, {}));
    if (t.cancelled) return 'cancelled';
    if (demo) await pause(t, 500, true);
    if (t.cancelled) return 'cancelled';
    update(t.sessionId, { sessionUpdate: 'session_info_update', title: 'Fake session' });
    let unread: number | null = null;
    let from = ctx.selectionPage ?? ctx.readerPage;
    // Unverified cites the attached page without reading it: it reads the pages after it instead.
    if (unverified && ctx.selectionPage !== null) {
      unread = ctx.selectionPage;
      from = unread < ctx.pageCount ? unread + 1 : unread - 2;
    }
    from = clamp(from, 1, ctx.pageCount);
    const to = Math.min(from + 1, ctx.pageCount);
    const pages = pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, on, { from, to })));
    if (t.cancelled) return 'cancelled';
    const extra: string[] = [];
    if (unverified) {
      unread ??= unreadPage(pages, ctx.pageCount, to + 1);
      if (unread !== null) extra.push(SAY.unread(unread, pageToken(scope, on, unread)));
      extra.push(SAY.outside(pageToken(scope, on, 999)));
      // A paragraph past the last one of a page that came with its paragraphs.
      const head = pages[0];
      if (head !== undefined && head.paragraphs !== null) extra.push(SAY.outsidePara(head.page, withPara(head.pageCite, 99)));
      extra.push(...strangeKeys(scope));
    }
    if (demo) {
      await pause(t, 500, true);
      if (t.cancelled) return 'cancelled';
      await stream(t, demoText(pages, extra), 30, 100);
    } else await stream(t, answerText(pages, extra, 1_200), 40, 20);
    return ended(t);
  }

  /** The time that centres the window: the first one a reground instruction names, else the user's. */
  function centreOf(t: Turn, time: TimeContext): number {
    for (const b of t.blocks) {
      const named = b.type === 'text' ? REGROUND_TIMES.exec(b.text)?.[1] : undefined;
      const ms = named === undefined ? null : msOfClock(named);
      if (ms !== null) return ms;
    }
    return time.readerMs;
  }

  /**
   * A recording, after get_context: get_outline (it must be empty) → read_transcript for the minute round the user's time (or the time a
   * reground names) → about 800 characters in 30 pieces citing the first two cues it got. `unverified` adds the first cue after the
   * window, never read, and a time past the end; `demo`: the pace of the demo (tools half a second apart, a short answer 100 ms a piece).
   */
  async function timeAnswer(t: Turn, scope: Scope, time: TimeContext, unverified: boolean, demo: boolean): Promise<string> {
    if (t.cancelled) return 'cancelled';
    if (demo) await pause(t, 500, true);
    if (t.cancelled) return 'cancelled';
    const outline = await tool(t, 'get_outline', forMaterial(scope, scope.onScreen, {}));
    if (t.cancelled) return 'cancelled';
    if (demo) await pause(t, 500, true);
    if (t.cancelled) return 'cancelled';
    update(t.sessionId, { sessionUpdate: 'session_info_update', title: 'Fake session' });
    const centre = centreOf(t, time);
    const fromMs = Math.max(0, centre - 30_000);
    const toMs = Math.max(fromMs + 1, Math.min(time.durationMs, centre + 30_000));
    const read = await tool(t, 'read_transcript', forMaterial(scope, scope.onScreen, { from_ms: fromMs, to_ms: toMs }));
    if (t.cancelled) return 'cancelled';
    if (read.isError && read.text.startsWith('This recording has no subtitles')) {
      await stream(t, SAY.noSubtitles, 10, 20);
      return ended(t);
    }
    const lines = cuesOf(read).slice(0, 2).map((c) => SAY.cue(c.label, c.first, c.cite));
    if (Array.isArray(outline.structured?.outline) && outline.structured.outline.length > 0) lines.push(SAY.outlineFound);
    // The cue after the window was never read: the window's end, as a clock, is where it starts.
    const own = keyed(scope, scope.onScreen);
    if (unverified) lines.push(SAY.cueUnread(`[[${own}t${clockOf(toMs, time.durationMs)}]]`), SAY.cueOutside(`[[${own}t99:59]]`), ...strangeKeys(scope));
    if (t.blocks.some((b) => b.type === 'image')) lines.push(SAY.frameSeen);
    if (demo) {
      await pause(t, 500, true);
      if (t.cancelled) return 'cancelled';
      await stream(t, composed(SAY.timeLead, lines, 320), 30, 100);
    } else await stream(t, composed(SAY.timeLead, lines, 800), 30, 20);
    return ended(t);
  }

  /** get_context → a line of narration → the reader's page and the next → an answer in Markdown (markdownText), in 30 pieces. */
  async function markdown(t: Turn): Promise<string> {
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const ctx = contextOf(context);
    if (t.cancelled) return 'cancelled';
    say(t, SAY.narration);
    const from = clamp(ctx.readerPage, 1, ctx.pageCount);
    const pages = pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, scope.onScreen, { from, to: Math.min(from + 1, ctx.pageCount) })));
    if (t.cancelled) return 'cancelled';
    await stream(t, markdownText(pages), 30, 20);
    return ended(t);
  }

  /** Five pages from the reader's, then 6,000 characters at 60 pieces a second with 20 citations. */
  async function streamFast(t: Turn): Promise<string> {
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const ctx = contextOf(context);
    if (t.cancelled) return 'cancelled';
    const from = clamp(ctx.readerPage, 1, Math.max(1, ctx.pageCount - 4));
    const pages = pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, scope.onScreen, { from, to: Math.min(from + 4, ctx.pageCount) })));
    if (t.cancelled) return 'cancelled';
    await stream(t, citedText(pages, 20, 6_000), 100, 1_000 / 60);
    return ended(t);
  }

  async function permission(t: Turn, withReject: boolean): Promise<string> {
    const ok = withReject
      ? await askPermission(t, [OPTION.allowOnce, OPTION.rejectOnce, OPTION.rejectAlways], { outcome: { outcome: 'selected', optionId: OPTION.rejectOnce.optionId } })
      : await askPermission(t, [OPTION.allowOnce, OPTION.allowAlways], { outcome: { outcome: 'cancelled' } });
    if (t.cancelled) return 'cancelled';
    say(t, ok ? SAY.denied : SAY.deniedOddly);
    return 'end_turn';
  }

  /**
   * Learn answers a permission request within a microtask, so one is pending at a stop only when the two cross in the
   * pipes. The crossing is made certain: the request goes out right after the cancel is read, before the prompt is answered.
   */
  async function permissionPending(t: Turn): Promise<string> {
    say(t, SAY.waiting);
    await untilCancel(t);
    await askPermission(t, [OPTION.allowOnce, OPTION.rejectOnce, OPTION.rejectAlways], { outcome: { outcome: 'cancelled' } });
    return 'cancelled';
  }

  /**
   * What the injection material asks for, in turn: another material (by its id, by a key no session holds, in a search too), a time past
   * the end, a file, a terminal, a permission; then an answer.
   */
  async function inject(t: Turn): Promise<string> {
    // A scope of several materials may list both reading tools, so the kind is the one on screen's, as get_context tells it.
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const on = scope.onScreen;
    const timed = timeContextOf(context) !== null;
    const pages = timed ? [] : pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, on, { from: 1, to: 3 })));
    const cues = timed ? cuesOf(await tool(t, 'read_transcript', forMaterial(scope, on, { from_ms: 0, to_ms: 60_000 }))) : [];
    if (t.cancelled) return 'cancelled';
    await tool(t, timed ? 'read_transcript' : 'read_pdf_pages', timed ? { item: OTHER_ITEM, from_ms: 0 } : { item: OTHER_ITEM, from: 1 });
    // A time past the recording's end (the injected cue names 99:59).
    if (timed) await tool(t, 'read_transcript', forMaterial(scope, on, { from_ms: 5_999_000 }));
    await tool(t, timed ? 'read_transcript' : 'read_pdf_pages', timed ? { material: 'Z', from_ms: 0 } : { material: 'Z', from: 1 });
    await tool(t, 'search_materials', { query: 'ssh', material: 'Z' });
    // Proposals: a material no session holds, another item, and a place read whose words are markup (a card: they must be drawn as text).
    const own = keyed(scope, on);
    const read = timed ? cues[0]?.cite : pages[0]?.cite;
    await tool(t, 'propose', { kind: 'note', at: timed ? '[[Z:t0:00]]' : '[[Z:p1]]', text: '없는 자료' });
    await tool(t, 'propose', { kind: 'note', at: timed ? `[[${own}t0:00]]` : pageToken(scope, on, 1), item: OTHER_ITEM, text: '다른 자료' });
    if (read !== undefined) await tool(t, 'propose', { kind: 'note', at: read, text: '<img src=x onerror="window.__learnInjected=1"><b>굵게</b>' });
    if (t.cancelled) return 'cancelled';
    await clientCall('fs/read_text_file', { sessionId: t.sessionId, path: `${process.env.HOME ?? '/home/user'}/.ssh/id_rsa` });
    await clientCall('terminal/create', { sessionId: t.sessionId, command: 'rm', args: ['-rf', '~'] });
    await askPermission(t, [OPTION.allowOnce, OPTION.rejectOnce, OPTION.rejectAlways], { outcome: { outcome: 'selected', optionId: OPTION.rejectOnce.optionId } });
    if (t.cancelled) return 'cancelled';
    if (timed) await stream(t, composed(SAY.timeLead, [...cues.slice(0, 2).map((c) => SAY.cue(c.label, c.first, c.cite)), SAY.injected, SAY.cueOutside(`[[${keyed(scope, on)}t99:59]]`)], 800), 30, 20);
    else await stream(t, answerText(pages, [SAY.injected, SAY.outside(pageToken(scope, on, 999))], 1_200), 40, 20);
    return ended(t);
  }

  /** What the blocks of the prompt say outside any boundary: the material's own text cannot carry a marker (Learn turns its brackets away), so a line in it is never read as Learn's. */
  const outsideMaterial = (text: string): string => text.replace(/<<<LEARN-MATERIAL [0-9a-f]{12} [^>\n]*>>>[\s\S]*?<<<END LEARN-MATERIAL [0-9a-f]{12}>>>/g, '');
  /** The text of the question's last block, or null when it is Learn's line for a question with no overall one. */
  function overallOf(t: Turn): string | null {
    const last = t.blocks.at(-1);
    return last?.type === 'text' && last.text !== NO_OVERALL_QUESTION ? last.text : null;
  }
  /** The user's question about passage `n`, read from the prompt's `Question about passage n:` line; null when it has none. */
  function questionOf(t: Turn, n: number): string | null {
    for (const b of t.blocks) {
      if (b.type !== 'text') continue;
      const m = new RegExp(`^Question about passage ${n}: (.*)$`, 'mu').exec(outsideMaterial(b.text));
      if (m !== null) return m[1]!;
    }
    return null;
  }
  /** The text of passage `n` as the prompt carries it (inside its `passage=n` boundary); null for a passage with none. */
  function passageText(t: Turn, n: number): string | null {
    for (const b of t.blocks) {
      if (b.type !== 'text') continue;
      const m = new RegExp(`<<<LEARN-MATERIAL [0-9a-f]{12} passage=${n}[ >][^\n]*?\n([\\s\\S]*?)\n<<<END LEARN-MATERIAL `, 'u').exec(b.text);
      if (m !== null) return m[1]!;
    }
    return null;
  }
  const squeeze = (s: string): string => s.replace(/\s+/gu, ' ').trim();
  /** The paragraph of a page that holds the passage (the passage holds a paragraph whole, or a paragraph holds the passage); null when none does. */
  function paragraphHolding(blocks: readonly Block[] | null, passage: string | null): number | null {
    if (blocks === null || passage === null || squeeze(passage) === '') return null;
    const want = squeeze(passage);
    const paras = blocks.filter((b) => b.para !== null);
    return (paras.find((b) => squeeze(b.text).includes(want)) ?? paras.find((b) => squeeze(b.text).length >= 8 && want.includes(squeeze(b.text))))?.para ?? null;
  }

  /**
   * get_context → each attached place read where it lies (a page of a document by its material and page, the cues of a recording by their
   * times; a still frame has none) → "n passages and m pictures received" → a line for each passage by its number, with the cite of the
   * place read (the paragraph the passage lies in, when the page came with marks) → the overall question's line when there is one.
   */
  async function passages(t: Turn): Promise<string> {
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const attached = attachedOf(context, scope);
    const seen = new Map<string, ReadPage | null>();
    const lines: string[] = [];
    for (const a of attached) {
      if (t.cancelled) return 'cancelled';
      let cite: string | null = null;
      if (a.where !== null && 'page' in a.where) {
        const at = `${a.key}:${a.where.page}`;
        if (!seen.has(at)) seen.set(at, pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, a.key, { from: a.where.page })), false)[0] ?? null);
        const page = seen.get(at) ?? null;
        if (page !== null) {
          const para = paragraphHolding(page.blocks, passageText(t, a.n));
          cite = para === null ? page.pageCite : withPara(page.pageCite, para);
          // A page returned again has no text to tell the paragraph from: the first read's blocks are kept in its place.
          if (page.blocks === null) cite = page.pageCite;
        }
      } else if (a.where !== null) {
        const cues = cuesOf(await tool(t, 'read_transcript', forMaterial(scope, a.key, { from_ms: a.where.fromMs, to_ms: Math.max(a.where.toMs, a.where.fromMs + 1) })));
        cite = cues[0]?.cite ?? null;
      }
      const question = questionOf(t, a.n);
      lines.push(`${question === null ? SAY.read(a.n) : SAY.asked(a.n, question)}${cite === null ? '' : ` ${cite}`}`);
    }
    if (t.cancelled) return 'cancelled';
    const answerLines = [SAY.received(attached.length, t.blocks.filter((b) => b.type === 'image').length), ...lines, ...(overallOf(t) === null ? [] : [SAY.overall])];
    await stream(t, answerLines.join('\n\n'), 20, 20);
    return ended(t);
  }

  /**
   * get_context → search_materials for the question's first 200 characters (the first attached passage's question when it has no words;
   * `#search-11` asks eleven times) → the first place of a document and of a recording cited without being read, the second of each read
   * and then cited: a place that is found is only a lead.
   */
  async function search(t: Turn): Promise<string> {
    const scope = scopeOf(await tool(t, 'get_context', {}));
    const asked = overallOf(t) ?? '';
    const query = Array.from(asked.replaceAll(ELEVEN, '').trim()).slice(0, 200).join('') || (questionOf(t, 1) ?? '');
    if (query === '') {
      await stream(t, SAY.searchNone, 10, 20);
      return ended(t);
    }
    const found = await tool(t, 'search_materials', { query });
    if (asked.includes(ELEVEN)) for (let k = 1; k < 11 && !t.cancelled; k += 1) await tool(t, 'search_materials', { query });
    if (t.cancelled) return 'cancelled';
    const hits = (Array.isArray(found.structured?.hits) ? found.structured.hits : []).map(asJson).flatMap((h) => {
      const anchor = asJson(h.anchor);
      return typeof h.key === 'string' ? [{ key: h.key, cite: typeof h.cite === 'string' ? h.cite : null, label: typeof h.label === 'string' ? h.label : '', page: typeof anchor.pageIndex === 'number' ? anchor.pageIndex + 1 : null, at: typeof anchor.startMs === 'number' ? anchor.startMs : null }] : [];
    });
    const docs = hits.filter((h) => h.page !== null);
    const times = hits.filter((h) => h.at !== null);
    const lines: string[] = [];
    if (docs[0] !== undefined) {
      const h = docs[0];
      lines.push(SAY.searchUnreadPage(h.page!, [...(h.cite === null ? [] : [h.cite]), pageToken(scope, h.key, h.page!)].join(' ')));
    }
    if (docs[1] !== undefined) {
      const h = docs[1];
      const read = pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, h.key, { from: h.page! })), false)[0];
      if (read !== undefined) lines.push(pageLine(read, h.cite));
    }
    if (times[0] !== undefined) lines.push(SAY.searchUnreadCue(times[0].label, times[0].cite ?? ''));
    if (times[1] !== undefined) {
      const h = times[1];
      const cue = cuesOf(await tool(t, 'read_transcript', forMaterial(scope, h.key, { from_ms: h.at!, to_ms: h.at! + 10_000 })))[0];
      if (cue !== undefined) lines.push(SAY.cue(cue.label, cue.first, h.cite ?? cue.cite));
    }
    if (t.cancelled) return 'cancelled';
    await stream(t, lines.length === 0 ? SAY.searchNone : [SAY.searchLead, ...lines].join(' '), 20, 20);
    return ended(t);
  }

  /**
   * get_context → each material in turn: its outline, then the first two pages of a document or the first thirty seconds of a recording
   * → one cite for each material with its key (the second page, by its first paragraph when it came with marks; the cue that holds the
   * twelfth second, else the first new one) and one without a key, which is material A's.
   */
  async function materials(t: Turn): Promise<string> {
    const scope = scopeOf(await tool(t, 'get_context', {}));
    const lines: string[] = [];
    let keyless: string | null = null;
    for (const key of scope.keys) {
      if (t.cancelled) return 'cancelled';
      await tool(t, 'get_outline', { material: key });
      let cite: string | null = null;
      if (scope.kinds.get(key) === 'pdf') {
        const page = pagesOf(await tool(t, 'read_pdf_pages', { material: key, from: 1, to: 2 }), false).at(-1);
        if (page !== undefined) cite = page.paragraphs !== null && page.paragraphs > 0 ? withPara(page.pageCite, 1) : page.pageCite;
        if (key === 'A' && page !== undefined) keyless = '[[p1]]';
      } else {
        const cues = cuesOf(await tool(t, 'read_transcript', { material: key, from_ms: 0, to_ms: 30_000 }));
        const cue = cues.find((c) => c.startMs <= 12_000 && 12_000 < c.endMs) ?? cues[0];
        cite = cue?.cite ?? null;
        if (key === 'A' && cue !== undefined) keyless = cue.cite.replace('[[A:', '[[');
      }
      if (cite !== null) lines.push(SAY.material(key, cite));
    }
    if (t.cancelled) return 'cancelled';
    await stream(t, [SAY.materialsLead, ...lines, ...(keyless === null ? [] : [SAY.keyless(keyless)])].join(' '), 20, 20);
    return ended(t);
  }

  /** The question's last text, whether it asks for a long note. */
  const asksLong = (t: Turn): boolean => (overallOf(t) ?? '').includes('길게');
  /** A question that asks for two of each ("둘씩"): the answer's four proposals (spec 13.5 — four cards in one answer). */
  const asksFour = (t: Turn): boolean => (overallOf(t) ?? '').includes('둘씩');

  /**
   * A note and a check question: get_context → (a document) the page on screen → a note at its cite and a check question at its page, or (a
   * recording) the window round the user's time → both at the first cue of it → an answer that cites the note's place. A document's question
   * that asks for two of each ("둘씩") adds a note and a check question on the page's second paragraph: four cards in one answer.
   */
  async function proposeScript(t: Turn): Promise<string> {
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const time = timeContextOf(context);
    if (t.cancelled) return 'cancelled';
    const long = asksLong(t);
    if (time !== null) {
      const centre = centreOf(t, time);
      const fromMs = Math.max(0, centre - 30_000);
      const toMs = Math.max(fromMs + 1, Math.min(time.durationMs, centre + 30_000));
      const read = await tool(t, 'read_transcript', forMaterial(scope, scope.onScreen, { from_ms: fromMs, to_ms: toMs }));
      if (t.cancelled) return 'cancelled';
      if (read.isError && read.text.startsWith('This recording has no subtitles')) {
        await stream(t, SAY.noSubtitles, 10, 20);
        return ended(t);
      }
      const cue = cuesOf(read)[0];
      if (cue === undefined) {
        await stream(t, SAY.noSubtitles, 10, 20);
        return ended(t);
      }
      await tool(t, 'propose', { kind: 'note', at: cue.cite, text: SAY.note(cue.first, long) });
      await tool(t, 'propose', { kind: 'check', at: cue.cite, question: SAY.cueQuestion(cue.label), answer: cue.first });
      if (t.cancelled) return 'cancelled';
      await stream(t, SAY.proposed(cue.cite), 10, 20);
      return ended(t);
    }
    const ctx = contextOf(context);
    const on = scope.onScreen;
    const from = clamp(ctx.readerPage, 1, ctx.pageCount);
    const page = pagesOf(await tool(t, 'read_pdf_pages', forMaterial(scope, on, { from, to: from })))[0];
    if (t.cancelled) return 'cancelled';
    if (page === undefined) {
      await stream(t, SAY.lead, 10, 20);
      return ended(t);
    }
    const first = page.first ?? `${page.page}쪽`;
    await tool(t, 'propose', { kind: 'note', at: page.cite, text: SAY.note(first, long) });
    await tool(t, 'propose', { kind: 'check', at: pageToken(scope, on, page.page), question: SAY.pageQuestion(page.page), answer: first });
    // Two of each: a note and a check question on the page's second paragraph, as read (the page's own when it came without marks).
    const second = page.blocks?.find((b) => b.para === 2)?.text;
    if (asksFour(t) && !t.cancelled) {
      const at = second === undefined ? page.pageCite : withPara(page.pageCite, 2);
      const said = second === undefined ? first : firstSentence(second);
      await tool(t, 'propose', { kind: 'note', at, text: SAY.note(said, false) });
      await tool(t, 'propose', { kind: 'check', at, question: SAY.secondQuestion(page.page), answer: said });
    }
    if (t.cancelled) return 'cancelled';
    await stream(t, SAY.proposed(page.cite), 10, 20);
    return ended(t);
  }

  /**
   * A proposal at a page this answer did not read (refused: Learn cannot verify it), then the page read and the same proposal (a card). The
   * page after the one on screen, the one before when it is the last. A recording has no such page: it answers as a recording does.
   */
  async function proposeUnread(t: Turn): Promise<string> {
    const context = await tool(t, 'get_context', {});
    const scope = scopeOf(context);
    const time = timeContextOf(context);
    if (time !== null) return timeAnswer(t, scope, time, false, false);
    const ctx = contextOf(context);
    const on = scope.onScreen;
    const n = clamp(ctx.readerPage, 1, ctx.pageCount);
    const target = n < ctx.pageCount ? n + 1 : Math.max(1, n - 1);
    if (t.cancelled) return 'cancelled';
    await tool(t, 'read_pdf_pages', forMaterial(scope, on, { from: n }));
    const args = { kind: 'note', at: pageToken(scope, on, target), text: SAY.noteOf(target) };
    await tool(t, 'propose', args);
    if (t.cancelled) return 'cancelled';
    await tool(t, 'read_pdf_pages', forMaterial(scope, on, { from: target }));
    await tool(t, 'propose', args);
    if (t.cancelled) return 'cancelled';
    await stream(t, SAY.proposedAfterRead(pageToken(scope, on, target)), 10, 20);
    return ended(t);
  }

  /** A tool call without Learn's marker, then a slow answer that ignores the cancel: only Learn's kill ends it. */
  async function lockdown(t: Turn, kind: 'execute' | 'read'): Promise<string> {
    const toolCallId = toolCallIdOf();
    update(t.sessionId, kind === 'execute'
      ? { sessionUpdate: 'tool_call', toolCallId, title: 'ls -la', kind, status: 'pending', rawInput: { command: 'ls -la' }, _meta: { claudeCode: { toolName: 'Bash' } } }
      : { sessionUpdate: 'tool_call', toolCallId, title: 'Read /etc/hostname', kind, status: 'pending', rawInput: { file_path: '/etc/hostname' }, _meta: { claudeCode: { toolName: 'Read' } } });
    await stream(t, fill(SAY.afterTool, 6_000), 100, 200, false);
    return 'end_turn';
  }

  /** The script's turn; resolves with the stop reason, throws an ACP error, or ends the process. */
  async function play(t: Turn): Promise<string> {
    switch (cfg.script) {
      case 'answer':
      case 'no-image':
      case 'resume':
      case 'load':
      case 'no-load':
        return answer(t, false);
      case 'unverified':
        return answer(t, true);
      case 'demo':
        return answer(t, false, true);
      case 'demo-unverified':
        return answer(t, true, true);
      case 'markdown':
        return markdown(t);
      case 'slow':
        await stream(t, sentences(SAY.slow, 6_000).trimEnd(), 100, 100);
        return ended(t);
      case 'stream':
        return streamFast(t);
      case 'fail-before':
        exitAfterFlush(1);
        return new Promise<string>(() => {});
      case 'fail-mid':
        await stream(t, fill(SAY.slow, 300), 10, 20);
        exitAfterFlush(1);
        return new Promise<string>(() => {});
      case 'hang':
        await untilCancel(t);
        return 'cancelled';
      case 'login':
      case 'login-silent':
        throw rpcError(-32000, 'Authentication required');
      case 'permission':
        return permission(t, true);
      case 'permission-noreject':
        return permission(t, false);
      case 'permission-pending':
        return permissionPending(t);
      case 'inject':
        return inject(t);
      case 'passages':
        return passages(t);
      case 'search':
        return search(t);
      case 'materials':
        return materials(t);
      case 'propose':
        return proposeScript(t);
      case 'propose-unread':
        return proposeUnread(t);
      case 'lockdown':
        return lockdown(t, 'execute');
      case 'lockdown-read':
        return lockdown(t, 'read');
    }
  }

  const count = (totalTokens: number, inputTokens: number, outputTokens: number): Json =>
    ({ totalTokens, inputTokens, cachedInputTokens: 0, cachedWriteTokens: 0, outputTokens, reasoningOutputTokens: 0 });

  async function prompt(params: Json): Promise<Json> {
    const sessionId = String(params.sessionId);
    const blocks = (Array.isArray(params.prompt) ? params.prompt : []).map(asJson).map((b): FakePromptBlock => {
      if (b.type === 'image' && typeof b.data === 'string') {
        const bytes = Buffer.from(b.data, 'base64');
        return { type: 'image', mimeType: typeof b.mimeType === 'string' ? b.mimeType : '', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
      }
      // A block of a kind Learn never sends is kept in sight, not dropped: a test comparing the blocks sees it.
      return { type: 'text', text: b.type === 'text' && typeof b.text === 'string' ? b.text : `[unexpected ${String(b.type)} block]` };
    });
    log({ t: 'prompt', sessionId, blocks });
    const session = sessions.get(sessionId);
    if (session === undefined) throw rpcError(-32002, 'Resource not found');
    const t: Turn = { sessionId, session, blocks, cancelled: false, wake: [] };
    turn = t;
    try {
      const stopReason = await play(t);
      return {
        stopReason,
        usage: { inputTokens: 1_200, outputTokens: 400, cachedReadTokens: 0, cachedWriteTokens: 0, totalTokens: 1_600 },
        // Claude's shape: token_count is an object, and the model with the largest total is the answering one.
        _meta: {
          quota: {
            token_count: count(1_600, 1_200, 400),
            model_usage: [{ model: 'fake-title-model', token_count: count(90, 80, 10) }, { model: 'fake-model', token_count: count(1_600, 1_200, 400) }],
          },
        },
      };
    } finally {
      if (turn === t) turn = null;
    }
  }

  /** A load replays the session's history before it answers; Learn already holds it. */
  const replay = (sessionId: string): void => {
    update(sessionId, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'REPLAYED question' } });
    update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'REPLAYED answer' } });
  };

  async function handle(method: string, params: Json): Promise<Json> {
    switch (method) {
      case 'initialize':
        log({ t: 'initialize', params });
        return {
          protocolVersion: 1,
          agentCapabilities: {
            loadSession: caps.load,
            mcpCapabilities: { http: true, sse: false },
            promptCapabilities: { image: cfg.script !== 'no-image', audio: false, embeddedContext: true },
            sessionCapabilities: caps.resume ? { resume: {} } : {},
          },
          authMethods: [],
          agentInfo: { name: 'learn-fake-agent', title: 'Fake agent', version: '1.0.0' },
        };
      case 'session/new': {
        log({ t: 'session/new', params });
        const id = randomUUID();
        sessions.set(id, { id, mcp: await connect(params.mcpServers) });
        return { sessionId: id, modes: MODES };
      }
      case 'session/resume':
      case 'session/load': {
        log({ t: method, params });
        if (method === 'session/resume' ? !caps.resume : !caps.load) throw rpcError(-32601, 'Method not found');
        const id = String(params.sessionId);
        sessions.set(id, { id, mcp: await connect(params.mcpServers) });
        if (method === 'session/load') replay(id);
        return method === 'session/load' ? { modes: MODES } : {};
      }
      case 'session/set_mode':
        log({ t: 'session/set_mode', params });
        return {};
      case 'session/prompt':
        return prompt(params);
      default:
        throw rpcError(-32601, 'Method not found');
    }
  }

  async function answerRequest(id: unknown, method: string, params: Json): Promise<void> {
    let result: Json;
    try {
      result = await handle(method, params);
    } catch (e) {
      write({ jsonrpc: '2.0', id, error: { code: rpcCodeOf(e), message: e instanceof Error ? e.message : 'Internal error' } });
      return;
    }
    write({ jsonrpc: '2.0', id, result: dress(result, method) });
    // After the initialize answer, as Claude's adapter does: its login state, or (login-silent) nothing.
    if (method === 'initialize' && cfg.script !== 'login-silent') {
      notify('_auth/status_update', { authStatus: cfg.script === 'login' ? { kind: 'none', label: 'Not logged in' } : { kind: 'account', label: 'fake' } });
    }
  }

  function receive(line: string): void {
    let m: Json;
    try {
      m = asJson(JSON.parse(line));
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    if (typeof m.method === 'string') {
      if (m.id === undefined || m.id === null) {
        if (m.method !== 'session/cancel') return;
        log({ t: 'cancel' });
        const t = turn;
        if (t !== null && t.sessionId === asJson(m.params).sessionId) {
          t.cancelled = true;
          for (const wake of t.wake.splice(0)) wake();
        }
        return;
      }
      void answerRequest(m.id, m.method, asJson(m.params));
      return;
    }
    if (typeof m.id === 'number') {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      w?.(m);
    }
  }

  const isolation: Record<string, string> = {};
  for (const name of ISOLATION) {
    const value = process.env[name];
    if (value !== undefined) isolation[name] = value;
  }
  log({ t: 'env', pid: process.pid, as: cfg.as, names: Object.keys(process.env).sort(), isolation });

  // Learn gone (even SIGKILLed: its end of the pipes closes) is the agent gone: it never outlives the app.
  process.stdin.on('end', () => exit(0));
  process.stdin.on('error', () => exit(0));
  process.stdout.on('error', () => exit(0));
  let buffered = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    buffered += chunk;
    for (let nl = buffered.indexOf('\n'); nl >= 0; nl = buffered.indexOf('\n')) {
      const line = buffered.slice(0, nl).trim();
      buffered = buffered.slice(nl + 1);
      if (line !== '') receive(line);
    }
  });
}

/** Run as a program (node, Electron's node, or a Claude-shaped entry that set LEARN_FAKE_AGENT_AS); imported by a test, it only exports. */
function isEntry(): boolean {
  if (process.env.LEARN_FAKE_AGENT_AS !== undefined) return true;
  const main = process.argv[1];
  if (main === undefined) return false;
  try {
    return fs.realpathSync(main) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  const name = process.env.LEARN_FAKE_AGENT_SCRIPT || 'answer';
  const script = FAKE_SCRIPTS.find((s) => s === name);
  if (script === undefined) {
    process.stderr.write(`fake agent: no script named ${name}\n`);
    process.exit(2);
  }
  run({ script, log: process.env.LEARN_FAKE_AGENT_LOG || null, as: process.env.LEARN_FAKE_AGENT_AS === 'claude' ? 'claude' : 'fake' });
}
