import { MARK_END, MARK_START, type BodyMatch, type BodyTextState, type TimeMatch } from '@learn/domain';
import { t } from '../strings';
import { formatClock } from '../viewers/video/videoTime';

/**
 * Where a PDF's body index stands, as the file section's 본문 검색 line and the 본문 일치 section say it (spec 5.8): every
 * state that is not done. A done index is quiet (null), unless it stopped at a limit: then how far it went.
 */
export function bodyStateLine(s: BodyTextState): string | null {
  switch (s.state) {
    case 'pending':
      return t.inspector.bodyText.pending;
    case 'empty':
      return t.inspector.bodyText.empty;
    case 'failed':
      return t.inspector.bodyText.failed[s.reason];
    case 'done':
      return s.truncated ? t.inspector.bodyText.truncated(s.pages) : null;
  }
}

/**
 * The state line where the index will be read (spec 5.7): none for an item in the trash, whose job waits for its restore, nor
 * for one whose original is missing, which cannot be read (the head says the original is missing).
 */
export function bodyLineFor(text: BodyTextState | null, where: { trashed: boolean; missing: boolean }): string | null {
  if (text === null || where.trashed || where.missing) return null;
  return bodyStateLine(text);
}

/**
 * What 본문 일치 shows for a PDF once its matching pages are known (`total`, 0 for a body not read): while the body is not read,
 * its state line in place of the rows; a read body's rows, then the line of an index cut at a limit (that line alone when nothing
 * matched, so no match does not read as none in the whole file); nothing when a whole index has no match, or for a missing
 * original that has nothing to show.
 */
export function matchesView(text: BodyTextState, missing: boolean, total: number, noteTotal = 0): { rows: boolean; line: string | null } | null {
  const line = bodyLineFor(text, { trashed: false, missing });
  // The notes are the user's own words, in the database: their rows show whatever state the body is in (spec 11.3).
  const rows = (text.state === 'done' && total > 0) || noteTotal > 0;
  return rows || line !== null ? { rows, line } : null;
}

export interface SnippetPart {
  text: string;
  mark: boolean;
}

/**
 * A search:matches snippet in parts, the marked ones between U+E000 and U+E001: the screen draws each part as text (a mark
 * as <mark>), so nothing in a PDF's text is ever read as HTML. Marks that do not pair up mark nothing: the text alone.
 */
export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let open = false;
  let text = '';
  const flush = (mark: boolean) => {
    if (text !== '') parts.push({ text, mark });
    text = '';
  };
  for (const c of snippet) {
    if (c === MARK_START || c === MARK_END) {
      if (open === (c === MARK_START)) return unmarked(snippet);
      flush(open);
      open = !open;
    } else text += c;
  }
  if (open) return unmarked(snippet);
  flush(false);
  // Two plain parts meet where an empty mark was dropped: one part.
  return parts.reduce<SnippetPart[]>((out, p) => {
    const last = out[out.length - 1];
    if (last && last.mark === p.mark) last.text += p.text;
    else out.push({ ...p });
    return out;
  }, []);
}

const unmarked = (snippet: string): SnippetPart[] => {
  const text = snippet.replaceAll(MARK_START, '').replaceAll(MARK_END, '');
  return text === '' ? [] : [{ text, mark: false }];
};

/** A video's match as a row of 본문 일치: the clock (with the track's name when the video has several) and the snippet in parts. */
export interface TimeRowView {
  /** Two tracks matching at one time are two rows, so the time alone is no key. */
  key: string;
  startMs: number;
  track: string | null;
  label: string;
  clock: string;
  /** What the screen calls the track, when the video has several and this one is still attached. */
  trackName: string | null;
  parts: SnippetPart[];
  name: string;
}

/**
 * The rows of a video's matches. The clocks take the shape of the video's length when it is known (h:mm:ss for an hour or more, as the
 * player's clock does), else of the longest start in the list; `names` maps a track's asset to what the screen calls it.
 */
export function timeRows(matches: ReadonlyArray<Pick<TimeMatch, 'startMs' | 'snippet' | 'track'>>, names: ReadonlyMap<string, string>, durationMs?: number): TimeRowView[] {
  const length = durationMs ?? matches.reduce((max, m) => Math.max(max, m.startMs), 0);
  return matches.map((m, i) => {
    const parts = snippetParts(m.snippet);
    const clock = formatClock(m.startMs, length);
    const trackName = m.track === null ? null : (names.get(m.track) ?? null);
    const label = t.inspector.matches.time(clock, trackName);
    return { key: String(i), startMs: m.startMs, track: m.track, label, clock, trackName, parts, name: t.inspector.matches.timeRowName(label, parts.map((part) => part.text).join('')) };
  });
}

/** The head's count: the pages' or sentences', then the notes' ("쪽 3개 · 필기 2개"); a kind with none is left out. */
export function matchCount(video: boolean, total: number, noteTotal: number): string {
  const parts: string[] = [];
  if (total > 0) parts.push(video ? t.inspector.matches.cueCount(total) : t.inspector.matches.count(total));
  if (noteTotal > 0) parts.push(t.inspector.matches.noteCount(noteTotal));
  return parts.join(' · ');
}

/** What is past the rows shown, kind by kind ("외 14쪽 · 필기 2개"); null when every match is shown. */
export function moreLine(video: boolean, total: number, shownMain: number, noteTotal: number, shownNotes: number): string | null {
  const main = total - shownMain;
  const notes = noteTotal - shownNotes;
  if (main > 0) {
    const line = video ? t.inspector.matches.moreCues(main) : t.inspector.matches.more(main);
    return notes > 0 ? `${line} · ${t.inspector.matches.moreNotes(notes)}` : line;
  }
  return notes > 0 ? t.inspector.matches.moreOnlyNotes(notes) : null;
}

/** A note's row of 본문 일치: the place, what the note is under it, and the snippet in parts. */
export interface NoteRowView {
  kind: 'note';
  key: string;
  annotationId: string;
  label: string;
  sub: string;
  parts: SnippetPart[];
  name: string;
}
export interface PageRowView {
  kind: 'page';
  key: string;
  pageIndex: number;
  label: string;
  parts: SnippetPart[];
  name: string;
}
export type MatchRowView = PageRowView | (TimeRowView & { kind: 'time' }) | NoteRowView;

/**
 * The rows of 본문 일치 in the answer's order: each kind as its own row, keyed apart (a page, a sentence by its place in the list, a note by its id).
 * The clocks of the times and the notes take the shape of the video's length when it is known, else of the latest start in the rows.
 */
export function matchRowViews(rows: ReadonlyArray<BodyMatch>, o: { video: boolean; names: ReadonlyMap<string, string>; durationMs?: number }): MatchRowView[] {
  const starts = rows.map((r) => (r.kind === 'time' ? r.startMs : r.kind === 'note' ? (r.atMs ?? 0) : 0));
  const length = o.durationMs ?? starts.reduce((max, ms) => Math.max(max, ms), 0);
  let times = 0;
  return rows.map((r): MatchRowView => {
    const parts = snippetParts(r.snippet);
    const plain = parts.map((part) => part.text).join('');
    if (r.kind === 'page') {
      return { kind: 'page', key: `p:${r.pageIndex}`, pageIndex: r.pageIndex, label: t.inspector.matches.page(r.pageIndex + 1), parts, name: t.inspector.matches.rowName(r.pageIndex + 1, plain) };
    }
    if (r.kind === 'time') {
      const [row] = timeRows([r], o.names, length);
      return { ...row!, kind: 'time', key: `t:${times++}` };
    }
    const label = o.video || r.pageIndex === null ? formatClock(r.atMs ?? 0, length) : t.inspector.matches.page(r.pageIndex + 1);
    const sub = r.type === 'memo' ? t.inspector.matches.noteKind.memo : r.type === 'frame' ? t.inspector.matches.noteKind.frame : t.inspector.matches.noteKind.pdf;
    return { kind: 'note', key: `n:${r.annotationId}`, annotationId: r.annotationId, label, sub, parts, name: t.inspector.matches.noteRowName(label, sub, plain) };
  });
}
