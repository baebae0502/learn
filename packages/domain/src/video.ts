/** The video reader's speeds (spec 6.2): ⇧, and ⇧. move one step, and nothing in between is offered. */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];
export const RATE_STEP = 0.25;

/**
 * controlsIdleMs: a still pointer hides the stage's controls after this long (spec 6.6). stageSettleMs: how long main waits
 * for a full-screen change it asked for before it asks again or believes the window (video-stage.ts). frameFallbackMs: one
 * frame step when the video does not say its frame rate. skipShortMs / skipLongMs: ← → and J L.
 */
export const VIDEO_TIMING = { controlsIdleMs: 2000, stageSettleMs: 2000, frameFallbackMs: 1000 / 30, skipShortMs: 5000, skipLongMs: 10000 } as const;

export const isPlaybackRate = (n: number): n is PlaybackRate => (PLAYBACK_RATES as readonly number[]).includes(n);

const whole = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0);

/**
 * The clock beside the scrubber and in a time cite: m:ss, and h:mm:ss for the whole recording once it lasts an hour or more, so the
 * digits do not change shape while it plays. Rounded down, as a player's clock is: 18.9 s still reads 0:18.
 */
export function formatClock(ms: number, durationMs: number): string {
  const total = whole(ms);
  const s = String(total % 60).padStart(2, '0');
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return whole(durationMs) >= 3600 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${Math.floor(total / 60)}:${s}`;
}

/** One cue as the prompt and read_transcript list it: its clock in brackets, then its text with a line break as " / " (spec P-13). */
export const cueLine = (cue: { startMs: number; text: string }, durationMs: number): string => `[${formatClock(cue.startMs, durationMs)}] ${cue.text.replace(/\r?\n/g, ' / ')}`;

/**
 * The cues of a passage in the prompt's form, one `cueLine` per line: whole cues up to `maxChars` (a first cue that alone is longer is cut,
 * not split in a surrogate pair). `used` is how many cues went in. This is the one place the form is made; `cueWordsOf` reads it back.
 */
export function joinCueLines(cues: readonly { startMs: number; text: string }[], durationMs: number, maxChars: number): { text: string; used: number } {
  let text = '';
  let used = 0;
  for (const cue of cues) {
    const line = cueLine(cue, durationMs);
    const next = used === 0 ? line : `${text}\n${line}`;
    if (next.length > maxChars) {
      if (used === 0) {
        const end = line.charCodeAt(maxChars - 1);
        text = line.slice(0, end >= 0xd800 && end <= 0xdbff ? maxChars - 1 : maxChars);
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
 * The plain words of cue lines for the screen: each line's `[m:ss] ` or `[h:mm:ss] ` head dropped, the " / " that stood for a line break
 * and the lines themselves joined by a space. A cue whose own text has " / " reads the same way (the form cannot tell the two apart).
 */
export const cueWordsOf = (quote: string): string =>
  quote
    .split('\n')
    .map((line) => line.replace(/^\[\d+(?::\d{2})+\] /, '').replaceAll(' / ', ' '))
    .join(' ')
    .trim();

/** How many cues a prompt-form quote holds: one line each (a cue's own line break is " / ", so no cue takes two). */
export const cueCountOf = (quote: string): number => (quote === '' ? 0 : quote.split('\n').length);
