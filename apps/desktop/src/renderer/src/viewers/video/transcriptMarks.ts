export type CueRun = { from: number; to: number };

/** The most sentences one passage carries (TUTOR_LIMITS.cuesPerPassage). */
export const MAX_MARKED = 60;

/** The run between the cursor row and `end`, in order, at most 60 rows and inside the list. */
function between(cursor: number, end: number, count: number): CueRun {
  const clamped = Math.min(Math.max(end, 0, cursor - (MAX_MARKED - 1)), count - 1, cursor + (MAX_MARKED - 1));
  return { from: Math.min(cursor, clamped), to: Math.max(cursor, clamped) };
}

/**
 * ⇧↑/⇧↓ from the cursor row and ⇧-click to a row (spec 3.4): the cursor row is the run's fixed end and the other end moves, so a key
 * back shortens what a key forward made. A run the cursor has left (it moved without ⇧) starts again from the cursor row.
 */
export function markRange(marked: CueRun | null, cursor: number, move: { by: -1 | 1 } | { to: number }, count: number): CueRun {
  if (count <= 0) return { from: 0, to: 0 };
  if ('to' in move) return between(cursor, move.to, count);
  const held = marked !== null && (marked.from === cursor || marked.to === cursor);
  const end = !held ? cursor : marked.from === cursor ? marked.to : marked.from;
  return between(cursor, end + move.by, count);
}

/**
 * Spec 3.6: what ⇧⌘A attaches in a time reader — 'cues' with the list focused or a mark, else 'frame' for a video, 'cueNow' for an audio with a
 * cue on, and nothing for an audio with none.
 */
export function attachTargetOf(s: { media: 'video' | 'audio'; listFocused: boolean; marked: boolean; cueNow: boolean }): 'cues' | 'frame' | 'cueNow' | undefined {
  if (s.listFocused || s.marked) return 'cues';
  if (s.media === 'video') return 'frame';
  return s.cueNow ? 'cueNow' : undefined;
}

/**
 * The run a press of 붙이기 attaches (spec 3.4): the mark, else the cursor row, else the sentences on at the playhead (the run they span),
 * else the last sentence that has started (`nearest`, -1 before the first). Inside the list and at most 60 rows; none when there are no cues.
 */
export function runToAttach(s: { marked: CueRun | null; cursor: number; active: CueRun | null; nearest: number; count: number }): CueRun | null {
  if (s.count <= 0) return null;
  const last = s.count - 1;
  const cap = (from: number, to: number): CueRun => {
    const a = Math.min(Math.max(from, 0), last);
    return { from: a, to: Math.min(Math.max(to, a), last, a + MAX_MARKED - 1) };
  };
  if (s.marked !== null) return cap(s.marked.from, s.marked.to);
  if (s.cursor >= 0 && s.cursor <= last) return cap(s.cursor, s.cursor);
  if (s.active !== null) return cap(s.active.from, s.active.to);
  return cap(s.nearest, s.nearest);
}
