import type { PassageRecord, StoredPassage } from '@learn/db';
import type { CueRow, TrackRef } from '@learn/db';
import { TUTOR_LIMITS, formatClock, type MaterialKey, type PassageInput, type PassageKind } from '@learn/domain';
import { mainStrings } from '../strings';
import { wrapMaterial } from './boundary';
import { checkImage } from './image';
import { passageShortWhere, passageWhere, type PromptPassage } from './prompts';
import type { AcpScope, ScopeMaterialInit, TurnPassage } from './scope';

/** One passage of a question as main holds it once checked: the same shape whether it came from the renderer or from the stored row of a resend. */
export interface Attached {
  n: number; key: MaterialKey; kind: PassageKind; question: string | null;
  pageIndex: number | null; startMs: number | null; endMs: number | null;
  /** The text main holds (a span's, a region's, the cues' joined lines); null for a frame and for a region with no text. */
  text: string | null;
  bytes: Buffer | null;
  /** A frame's moment or a run of cues, as a clock. */
  clocks: string;
}

export interface PassageEnv {
  /** The scope's numbers: the reader's for the material on screen, what main knows for the others. */
  mats: readonly ScopeMaterialInit[];
  trackRefs(itemId: string): TrackRef[];
  cueSpan(sha256: string, fromCue: number, toCue: number): CueRow[];
}

export type Checked = { ok: true; attached: Attached[]; records: PassageRecord[] } | { ok: false; bytes: number };

/** Bytes a base64 picture holds, for a log line that must never carry the picture. */
const sizeOf = (p: PassageInput): number => (p.kind === 'region' || p.kind === 'frame' ? Math.floor((p.image.data.length * 3) / 4) : 0);

/** A text cut at `max` characters without splitting a surrogate pair. */
const cut = (text: string, max: number): string => {
  const end = text.charCodeAt(max - 1);
  return text.slice(0, end >= 0xd800 && end <= 0xdbff ? max - 1 : max);
};

/** Spec P-13: cue lines in the form read_transcript lists them, whole cues up to the passage limit (the first cue alone is cut). */
function joinCues(rows: readonly CueRow[], durationMs: number): { text: string; used: number } {
  let text = '';
  let used = 0;
  for (const r of rows) {
    const line = `[${formatClock(r.startMs, durationMs)}] ${r.text.replace(/\r?\n/g, ' / ')}`;
    const next = used === 0 ? line : `${text}\n${line}`;
    if (next.length > TUTOR_LIMITS.passageChars) {
      if (used === 0) {
        text = cut(line, TUTOR_LIMITS.passageChars);
        used = 1;
      }
      break;
    }
    text = next;
    used += 1;
  }
  return { text, used };
}

/**
 * The passages of one question against the materials of its session (spec 3.8): each belongs to a material the session holds, is of
 * a kind that fits it, lies inside what main knows of it and carries a picture that is a JPEG of the size it says. Anything else is
 * refused whole, with the picture bytes alone to count in the log.
 */
export function checkPassages(env: PassageEnv, given: readonly PassageInput[]): Checked {
  const refused: Checked = { ok: false, bytes: given.reduce((sum, p) => sum + sizeOf(p), 0) };
  if (given.length > TUTOR_LIMITS.passagesPerQuestion) return refused;
  if (given.filter((p) => p.kind === 'region' || p.kind === 'frame').length > TUTOR_LIMITS.imagesPerQuestion) return refused;
  const attached: Attached[] = [];
  const records: PassageRecord[] = [];
  let chars = 0;
  for (const [index, p] of given.entries()) {
    const mat = env.mats.find((m) => m.itemId === p.itemId);
    if (mat === undefined) return refused;
    const n = index + 1;
    const question = p.question ?? null;
    const m = mat.material;
    const base = { n, key: mat.key, question };
    if (p.kind === 'text' || p.kind === 'region') {
      if (m.kind !== 'pdf' || p.anchor.revisionId !== mat.revisionId || p.anchor.pageIndex >= m.pageCount) return refused;
      if (p.kind === 'text') {
        chars += p.text.length;
        attached.push({ ...base, kind: 'text', pageIndex: p.anchor.pageIndex, startMs: null, endMs: null, text: p.text, bytes: null, clocks: '' });
        records.push({ kind: 'text', key: mat.key, revisionId: mat.revisionId, anchor: p.anchor as Extract<PassageRecord, { kind: 'text' }>['anchor'], quote: p.text, label: mainStrings.tutor.pageLabel(p.anchor.pageIndex + 1), question });
        continue;
      }
      const image = checkImage(p.image);
      if (image === null) return refused;
      chars += p.text.length;
      attached.push({ ...base, kind: 'region', pageIndex: p.anchor.pageIndex, startMs: null, endMs: null, text: p.text === '' ? null : p.text, bytes: image.bytes, clocks: '' });
      records.push({
        kind: 'region', key: mat.key, revisionId: mat.revisionId, anchor: p.anchor as Extract<PassageRecord, { kind: 'region' }>['anchor'], quote: p.text === '' ? null : p.text,
        label: mainStrings.tutor.regionLabel(p.anchor.pageIndex + 1), question, image: { width: p.image.width, height: p.image.height, bytes: image.bytes, sha256: image.sha256 },
      });
      continue;
    }
    if (m.kind !== 'time') return refused;
    if (p.kind === 'cues') {
      const track = env.trackRefs(mat.itemId).find((t) => t.assetId === p.trackId);
      if (track === undefined) return refused;
      const rows = env.cueSpan(track.sha256, p.fromCue, p.toCue);
      if (rows.length !== p.toCue - p.fromCue + 1) return refused;
      const duration = m.durationMs ?? rows.at(-1)!.endMs;
      const { text, used } = joinCues(rows, duration);
      const first = rows[0]!;
      const last = rows[used - 1]!;
      const clocks = mainStrings.tutor.cuesLabel(formatClock(first.startMs, duration), formatClock(last.endMs, duration));
      chars += text.length;
      attached.push({ ...base, kind: 'cues', pageIndex: null, startMs: first.startMs, endMs: last.endMs, text, bytes: null, clocks });
      records.push({ kind: 'cues', key: mat.key, revisionId: mat.revisionId, media: m.media, startMs: first.startMs, endMs: last.endMs, quote: text, label: clocks, question });
      continue;
    }
    // A frame: only a video has one, and its moment is inside the recording as far as main knows it.
    // A length main does not know is no bound (the on-screen recording always has one).
    if (m.media !== 'video' || (m.durationMs !== null && p.atMs > m.durationMs)) return refused;
    const image = checkImage(p.image);
    if (image === null) return refused;
    const clock = formatClock(p.atMs, m.durationMs ?? p.atMs);
    attached.push({ ...base, kind: 'frame', pageIndex: null, startMs: p.atMs, endMs: null, text: null, bytes: image.bytes, clocks: clock });
    records.push({
      kind: 'frame', key: mat.key, revisionId: mat.revisionId, atMs: p.atMs, decoded: { width: p.decodedWidth, height: p.decodedHeight }, label: mainStrings.tutor.frameLabel(clock), question,
      image: { width: p.image.width, height: p.image.height, bytes: image.bytes, sha256: image.sha256 },
    });
  }
  if (chars > TUTOR_LIMITS.passagesChars) return refused;
  return { ok: true, attached, records };
}

/** A stored passage as a resend asks it again: the same text, the same picture, the same question. */
export function attachedOf(stored: StoredPassage, durationOf: (key: MaterialKey) => number | null): Attached {
  const base = { n: stored.ordinal + 1, key: stored.key, kind: stored.kind, question: stored.question };
  if (stored.kind === 'text') return { ...base, pageIndex: stored.anchor.pageIndex, startMs: null, endMs: null, text: stored.quote, bytes: null, clocks: '' };
  if (stored.kind === 'cues') {
    const duration = durationOf(stored.key) ?? stored.endMs;
    return { ...base, pageIndex: null, startMs: stored.startMs, endMs: stored.endMs, text: stored.quote, bytes: null,
      clocks: mainStrings.tutor.cuesLabel(formatClock(stored.startMs, duration), formatClock(stored.endMs, duration)) };
  }
  if (stored.kind === 'region') return { ...base, pageIndex: stored.anchor.pageIndex, startMs: null, endMs: null, text: stored.quote, bytes: stored.image.bytes, clocks: '' };
  return { ...base, pageIndex: null, startMs: stored.atMs, endMs: null, text: null, bytes: stored.image.bytes, clocks: formatClock(stored.atMs, durationOf(stored.key) ?? stored.atMs) };
}

/** What get_context tells of a passage (a picture an agent that takes no images was only told of). */
export const turnPassageOf = (a: Attached, images: boolean): TurnPassage => ({
  n: a.n, key: a.key, kind: a.kind, pageIndex: a.pageIndex, startMs: a.startMs, endMs: a.endMs, image: a.bytes === null ? null : images ? 'sent' : 'unsent',
});

/** The passage as the prompt carries it: its text inside a boundary of this ACP session's nonce, its picture as base64 or told of. */
export function promptPassageOf(a: Attached, o: { nonce: string; images: boolean; keyed: boolean }): PromptPassage {
  const image = a.bytes === null ? null : o.images;
  const where = a.kind === 'text' ? passageWhere({ kind: 'text', page1: a.pageIndex! + 1 })
    : a.kind === 'cues' ? passageWhere({ kind: 'cues', clocks: a.clocks })
      : a.kind === 'region' ? passageWhere({ kind: 'region', page1: a.pageIndex! + 1, image: image === true })
        : passageWhere({ kind: 'frame', clock: a.clocks, image: image === true });
  const text = a.text === null ? null
    : a.kind === 'text' ? wrapMaterial(a.text, o.nonce, { passage: a.n, page: a.pageIndex! + 1 })
      : a.kind === 'cues' ? wrapMaterial(a.text, o.nonce, { passage: a.n, transcript: true })
        : wrapMaterial(a.text, o.nonce, { passage: a.n, page: a.pageIndex! + 1, region: true });
  return { n: a.n, key: o.keyed ? a.key : null, kind: a.kind, where, text, image: a.bytes === null ? null : o.images ? { data: a.bytes.toString('base64') } : 'unsent', question: a.question };
}

/** An earlier turn's passage, in the short form the replay tells it (spec 3.13). */
export function replayWhereOf(p: { kind: PassageKind; pageIndex: number | null; atMs: number | null; endMs: number | null }, scope: Pick<AcpScope, 'materials'>, key: MaterialKey): string {
  const m = scope.materials.get(key)?.material;
  const duration = m?.kind === 'time' ? m.durationMs : null;
  const clock = (ms: number) => formatClock(ms, duration ?? ms);
  const clocks = p.atMs === null ? '' : p.kind === 'cues' ? mainStrings.tutor.cuesLabel(clock(p.atMs), clock(p.endMs ?? p.atMs)) : clock(p.atMs);
  return passageShortWhere({ kind: p.kind, page1: p.pageIndex === null ? null : p.pageIndex + 1, clocks });
}
