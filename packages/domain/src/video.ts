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
