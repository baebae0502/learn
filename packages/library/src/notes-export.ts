import { TAG_COLORS, compareReading, readingPlace, sortReading, type AnnotationRecord, type AnnotationsList, type CardRecord, type ReadingPlace } from '@learn/domain';

/** U+00A0: the compounds and the kind + count of the file are bound as the rest of the app's copy is (spec 17). */
const NB = ' ';

const TYPE_NAME = { pdf: 'PDF', video: '동영상', audio: '오디오' } as const;

export interface NotesExportItem { title: string; type: 'pdf' | 'video' | 'audio'; authors: string | null; year: string | null }
export interface NotesExportOptions {
  /** The local time as the person reads it ("2026. 12. 2. 오후 3:12"): the caller formats it, so this stays pure. */
  exportedAt: string;
  /** The picture folder's name, beside the file: the links read `<imageDir>/<name>`. */
  imageDir: string;
  imageName(atMs: number): string;
  /** A card whose picture is not there gets no link (main writes only pictures it could read and check). Every card has one when absent. */
  hasImage?(annotationId: string): boolean;
}

const two = (n: number): string => String(n).padStart(2, '0');
const whole = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0);

/** `HH-MM-SS-mmm.jpg`, `MM-SS-mmm.jpg` under an hour: digits and dashes only, so the name is safe on every volume whatever it is given. */
export function imageFileName(atMs: number): string {
  const ms = whole(atMs);
  const milli = String(ms % 1000).padStart(3, '0');
  const s = two(Math.floor(ms / 1000) % 60);
  const m = two(Math.floor(ms / 60_000) % 60);
  const h = Math.floor(ms / 3_600_000);
  return h > 0 ? `${two(h)}-${m}-${s}-${milli}.jpg` : `${m}-${s}-${milli}.jpg`;
}

/** The clock of a place: m:ss, and h:mm:ss from an hour on. */
function clockOf(atMs: number): string {
  const total = Math.floor(whole(atMs) / 1000);
  const s = two(total % 60);
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return h > 0 ? `${h}:${two(m)}:${s}` : `${Math.floor(total / 60)}:${s}`;
}

/** What may not stay as it is anywhere in a line: HTML, what starts an entity, and the brackets of links and pictures (a quote from a PDF is not the user's). */
export function escapeInline(text: string): string {
  return text.replace(/&(?=#?[A-Za-z0-9]+;)/g, '&amp;').replace(/</g, '&lt;').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

/**
 * One line of a user's or a material's text, with what would turn it into Markdown structure turned off (spec 12.2): a marker at the head
 * of the line (`#` `>` `-` `*` `+` `` ` `` `|`, a number and its `.` or `)`, a line of `=` `_` or `~~~`) gets a backslash, a deep indent (code) a
 * space that is not one, and a line's end its hard break; `<` is `&lt;`, so the text never reads as HTML.
 */
export function escapeLine(line: string): string {
  // A loop from the end, not a regex: ` {2,}$` backtracks from every run of spaces in a long line, which a crafted quote could use to hold main.
  let end = line.length;
  while (end > 0 && line.charCodeAt(end - 1) === 0x20) end -= 1;
  const text = line.length - end >= 2 ? `${line.slice(0, end)} ` : line;
  const indent = /^[ \t]*/.exec(text)![0];
  const rest = text.slice(indent.length);
  if (indent.replace(/\t/g, '    ').length >= 4) return `&#32;${indent.slice(1)}${escapeInline(rest)}`;
  let head = rest;
  if (/^[#>\-*+`|]/.test(head) || /^=+\s*$/.test(head) || /^(?:_[ \t]*){3,}$/.test(head) || head.startsWith('~~~')) head = `\\${head}`;
  else head = head.replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2');
  // The backslash above is the one thing `escapeInline` must leave: it only rewrites < & [ ].
  return indent + escapeInline(head);
}

/** A text of any line ends, as lines. */
const linesOf = (text: string): string[] => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').split(/\r\n|[\r\n\u2028\u2029]/);
/** A user's, a material's or an agent's text of any line ends, every line through escapeLine. */
export const escapedLines = (text: string): string[] => linesOf(text).map(escapeLine);
/** A title as one line: its line ends and runs of white space one space each. */
export const oneLine = (text: string): string => linesOf(text).join(' ').replace(/\s+/g, ' ').trim();
/** The text as a quote: "> " and the escaped line, an empty line ">" alone. */
export const quotedLines = (text: string): string[] => linesOf(text).map((l) => (l.trim() === '' ? '>' : `> ${escapeLine(l)}`));

const colorName = (color: number): string => TAG_COLORS[color - 1]?.label ?? TAG_COLORS[0].label;

/** The picture file of every still-frame card, by the card's id, in reading order; two cards at one time get `-2`, `-3`… after the time. */
export function cardImageNames(rows: AnnotationsList, imageName: (atMs: number) => string): Map<string, string> {
  const taken = new Set<string>();
  const names = new Map<string, string>();
  for (const r of sortReading(rows.annotations)) {
    if (r.type !== 'frame') continue;
    const at = r.anchor.kind === 'video' ? (r.anchor.frame?.atMs ?? r.anchor.startMs) : 0;
    const name = imageName(at);
    let candidate = name;
    for (let n = 2; taken.has(candidate); n += 1) candidate = name.replace(/(\.[^.]*)?$/, `-${n}$1`);
    taken.add(candidate);
    names.set(r.id, candidate);
  }
  return names;
}

interface Entry { at: ReadingPlace; order: { anchor: AnnotationRecord['anchor']; createdAt: string; id: string; body?: unknown }; lines: string[] }

/**
 * The Markdown file of an item's notes (spec 12.2): pure, so the same rows always make the same text. Pages and times in reading order,
 * a page's pen strokes as one entry at the topmost stroke, the pictures linked into `imageDir`. LF line ends, no BOM, one final newline.
 */
export function notesMarkdown(item: NotesExportItem, rows: AnnotationsList, o: NotesExportOptions): string {
  const names = cardImageNames(rows, o.imageName);
  // A destination in <...> still decodes entities, so a folder named `R&amp;D` must be written with its own ampersand escaped.
  const dir = o.imageDir.replace(/[<>\r\n]/g, ' ').replace(/&(?=#?[A-Za-z0-9]+;)/g, '&amp;');
  const entries: Entry[] = [];

  const inkByPage = new Map<number, AnnotationRecord[]>();
  for (const r of rows.annotations) {
    if (r.type === 'ink') {
      const page = readingPlace(r.anchor, r.body).pageIndex ?? -1;
      const list = inkByPage.get(page);
      if (list) list.push(r);
      else inkByPage.set(page, [r]);
    }
  }
  for (const list of inkByPage.values()) {
    const first = sortReading(list)[0]!;
    entries.push({ at: readingPlace(first.anchor, first.body), order: first, lines: [`### 펜${NB}필기 · ${list.length}획`] });
  }

  for (const r of rows.annotations) {
    const at = readingPlace(r.anchor, r.body);
    const entry = (lines: string[]): void => void entries.push({ at, order: r, lines });
    switch (r.type) {
      case 'ink':
        break;
      case 'highlight':
      case 'underline': {
        const exact = r.anchor.kind === 'pdf' && r.anchor.precision === 'span' ? r.anchor.text?.quote.exact : undefined;
        const lines = [`### ${r.type === 'highlight' ? '하이라이트' : '밑줄'} · ${colorName(r.color)}`];
        if (exact) lines.push(...quotedLines(exact));
        if (r.body.comment.trim() !== '') lines.push(...(exact ? [''] : []), ...escapedLines(r.body.comment));
        entry(lines);
        break;
      }
      case 'note':
        entry([`### 노트 · ${colorName(r.color)}`, ...escapedLines(r.body.text)]);
        break;
      case 'memo':
        entry([`### 시간${NB}메모 · ${colorName(r.color)}`, ...escapedLines(r.body.text)]);
        break;
      case 'frame': {
        const strokes = r.body.strokes.length;
        const lines = [`### 정지${NB}화면${strokes > 0 ? ` · 펜${NB}필기${NB}${strokes}획` : ''}`];
        const name = names.get(r.id);
        if (name !== undefined && (o.hasImage?.(r.id) ?? true)) lines.push(`![정지${NB}화면 ${clockOf(at.atMs ?? 0)}](<${dir}/${name}>)`);
        if (r.body.text.trim() !== '') lines.push('', ...escapedLines(r.body.text));
        entry(lines);
        break;
      }
    }
  }

  for (const c of rows.cards) {
    const question = escapedLines(c.question);
    const answer = escapedLines(c.answer);
    entries.push({
      at: readingPlace(c.anchor),
      order: c,
      lines: [`### 확인${NB}문제`, `- 문제: ${question[0] ?? ''}`, ...question.slice(1).map((l) => `  ${l}`), `- 정답: ${answer[0] ?? ''}`, ...answer.slice(1).map((l) => `  ${l}`)],
    });
  }

  entries.sort((a, b) => compareReading(a.order, b.order));

  const out: string[] = [`# ${escapeLine(oneLine(item.title))}`, ''];
  const made: string[] = [TYPE_NAME[item.type]];
  if (item.authors !== null && oneLine(item.authors) !== '') made.push(escapeInline(oneLine(item.authors)));
  if (item.year !== null && oneLine(item.year) !== '') made.push(escapeInline(oneLine(item.year)));
  out.push(`- 자료: ${made.join(' · ')}`);
  out.push(`- 내보냄: ${escapeInline(oneLine(o.exportedAt))} · 필기${NB}${rows.annotations.length.toLocaleString('en-US')}개${rows.cards.length > 0 ? ` · 확인${NB}문제${NB}${rows.cards.length.toLocaleString('en-US')}개` : ''}`);

  let place: string | null = null;
  for (const e of entries) {
    const key = e.at.pageIndex !== null ? `p${e.at.pageIndex}` : e.at.atMs !== null ? `t${e.at.atMs}` : 'x';
    if (key !== place) {
      place = key;
      if (e.at.pageIndex !== null) out.push('', `## ${e.at.pageIndex + 1}쪽`);
      else if (e.at.atMs !== null) out.push('', `## ${clockOf(e.at.atMs)}`);
    }
    out.push('', ...e.lines);
  }
  return `${out.join('\n')}\n`;
}

export type { CardRecord };
