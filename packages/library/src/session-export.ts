import { citationCopyText, cueCountOf, sourceCiteKey, type AgentId, type MaterialKey, type MessageView, type PassageView, type ProposalView, type SessionThread } from '@learn/domain';
import { escapeInline, escapedLines, oneLine, quotedLines } from './notes-export';

/** The file's own words (main's strings): the heads, the labels and the proposals' states. */
export interface SessionExportWords {
  material: string; started: string; agent: string; question: string; answer: string; noSource: string; noAnswer: string;
  noteProposal: string; checkProposal: string; saved: string; dismissed: string; picture: string; problem: string; solution: string;
  /** The passage kinds' words: 구간 · 문장. */
  text: string; cues: string;
}
export interface SessionExportOptions {
  words: SessionExportWords;
  /** The start time as the file reads it (shownTime). */
  shown(iso: string): string;
  agentName(id: AgentId): string;
  /** A time by its own material's length (materialLengths, else the time itself). */
  clock(atMs: number, key: MaterialKey): string;
  /** "42쪽" · "42쪽 ¶3" (U+00A0 as the screen has it). */
  page(page1: number, para1: number | null): string;
}

/** A text's lines without the blank ones at its start and its end: they would only widen the gap between two blocks. */
function trimmed(lines: string[]): string[] {
  let from = 0;
  let to = lines.length;
  while (from < to && lines[from]!.trim() === '') from += 1;
  while (to > from && lines[to - 1]!.trim() === '') to -= 1;
  return lines.slice(from, to);
}

/**
 * Spec 13.11: one session as Markdown — a pure function, so the same thread always makes the same text. The user's, the agent's and the
 * library's text is escaped by the rules of the notes' file (12.2): a line through escapeLine, a piece of a line through escapeInline. The lines
 * Learn builds (the heads, a passage's number and place, a proposal's head, **질문**, **답**, the failed answer's line) stay as they are.
 * Blocks are apart by one empty line; LF line ends, one final newline.
 */
export function sessionMarkdown(thread: SessionThread, o: SessionExportOptions): string {
  const w = o.words;
  const inline = (text: string): string => escapeInline(oneLine(text));
  const multi = thread.materials.length > 1;
  const titles = new Map(thread.materials.map((m) => [m.key, oneLine(m.title)] as const));

  /** "1 · 42쪽 구간", "2 · 0:12–0:20 문장", "3 · 7쪽 영역", "4 · [붙인 화면 · 0:12]", with " — ‘<질문>’" when the passage has its own question. */
  const passageLine = (p: PassageView): string => {
    let where: string;
    if (p.kind === 'text') where = `${o.page((p.pageIndex ?? 0) + 1, null)} ${w.text}`;
    else if (p.kind === 'cues') {
      const from = o.clock(p.startMs ?? p.atMs ?? 0, p.key);
      where = `${cueCountOf(p.quote ?? '') <= 1 ? from : `${from}–${o.clock(p.endMs ?? p.startMs ?? 0, p.key)}`} ${w.cues}`;
    } else if (p.kind === 'region') where = p.label;
    else where = `[${w.picture} · ${o.clock(p.atMs ?? 0, p.key)}]`;
    return `${p.ordinal + 1} · ${where}${p.question === null ? '' : ` — ‘${inline(p.question)}’`}`;
  };

  /** The answer as it is copied (a verified cite "(42쪽 ¶3)", any other "(출처 없음)", the legend when keyed), then escaped line by line. */
  const answerLines = (m: MessageView): string[] => {
    const verified = new Set(m.sources.flatMap((s) => sourceCiteKey(s) ?? []));
    const copied = citationCopyText(m.text, verified, { page: o.page, time: o.clock, none: `(${w.noSource})` }, titles);
    const lines = trimmed(escapedLines(copied));
    return m.status === 'failed' ? [...lines, ...(lines.length > 0 ? [''] : []), `(${w.noAnswer})`] : lines;
  };

  /** "> 노트 제안 · 42쪽 ¶3 — 저장함" and the note, or the question and its answer; a proposal still waiting has no state word. */
  const proposalLines = (p: ProposalView): string[] => {
    const state = p.state === 'accepted' ? ` — ${w.saved}` : p.state === 'dismissed' ? ` — ${w.dismissed}` : '';
    const head = `> ${p.kind === 'note' ? w.noteProposal : w.checkProposal} · ${multi ? `${p.key} ` : ''}${p.label}${state}`;
    if (p.kind === 'note') return [head, ...quotedLines(p.note?.text ?? '')];
    const labelled = (label: string, text: string): string[] => {
      const [first = '', ...rest] = escapedLines(text);
      return [`> ${label}: ${first}`, ...rest.map((l) => (l.trim() === '' ? '>' : `> ${l}`))];
    };
    return [head, ...labelled(w.problem, p.check?.question ?? ''), ...labelled(w.solution, p.check?.answer ?? '')];
  };

  const head = multi
    ? [`- ${w.material}:`, ...thread.materials.map((m) => `  - ${m.key} · ${inline(m.title)}`)]
    : [`- ${w.material}: ${inline(thread.materials[0]?.title ?? thread.item.title)}`];
  const blocks: string[][] = [[`# ${inline(thread.session.title)}`], [...head, `- ${w.started}: ${o.shown(thread.session.createdAt)}`, `- ${w.agent}: ${o.agentName(thread.session.agent)}`]];
  for (const m of thread.messages) {
    if (m.role === 'user') {
      blocks.push([`**${w.question}**`], [...m.passages.map(passageLine), ...trimmed(escapedLines(m.text))]);
      continue;
    }
    blocks.push([`**${w.answer}**`], answerLines(m));
    for (const p of [...m.proposals].sort((a, b) => a.ordinal - b.ordinal)) blocks.push(proposalLines(p));
  }
  return `${blocks.filter((b) => b.length > 0).map((b) => b.join('\n')).join('\n\n')}\n`;
}
