// V/budget.ts
/** One measured value against its spec budget. */
export interface Limit {
  what: string;
  value: number;
  budget: number;
  /** The value's unit in the failure line; 'ms' when absent (a rate says '/s'). */
  unit?: string;
}

/**
 * The Linux CI rule (spec 1 condition 2, spec 12; M6 spec 1 condition 5): a value fails beyond `factor` times its budget.
 * Every failure is returned, not the first, so one run shows which measurements went over.
 */
export function limitFailures(limits: readonly Limit[], factor = 2): string[] {
  return limits
    .filter((l) => l.value > factor * l.budget)
    .map((l) => {
      const unit = l.unit ?? 'ms';
      return `${l.what}: ${l.value} ${unit} against the Linux CI limit ${factor * l.budget} ${unit} (budget ${l.budget} ${unit})`;
    });
}

/**
 * M8a spec 14, the video's lines (video-perf.json); ms. The transcript's scroll and the playing list with the overlay are p95 of the frame
 * gap (one 60 Hz frame); the cue switch is the p95 lag, at 1×, from the video frame that crossed a cue's start to the start of the frame that paints the
 * overlay's DOM change (one frame); the search is the p95 from the search starting (the debounce over) to the frame that paints its matches.
 */
export const VIDEO_BUDGET_MS = { transcriptScrollP95: 16.7, playingFollowP95: 16.7, cueSwitchP95: 16.7, transcriptSearchP95: 50 } as const;

const VIDEO_WHAT: Record<keyof typeof VIDEO_BUDGET_MS, string> = {
  transcriptScrollP95: 'transcript scroll frame gap p95 (2,000 cues, follow off)',
  playingFollowP95: 'frame gap p95 while playing at 2× for 20 s (follow on, overlay on)',
  cueSwitchP95: 'cue switch → overlay text painted p95 (40 cues, 1×)',
  transcriptSearchP95: 'transcript search → matches painted p95 (2,000 cues)',
};

/**
 * M8b spec 16: an audio tab opened → playable (`loadeddata`); ms. The same 3 s as the MP4's line (AC16); Linux CI fails beyond twice it.
 */
export const AUDIO_BUDGET_MS = { audioOpenMs: 3000 } as const;

export function audioLimits(values: Readonly<Record<keyof typeof AUDIO_BUDGET_MS, number>>): Limit[] {
  return [{ what: 'audio tab open → loadeddata (median of 5)', value: values.audioOpenMs, budget: AUDIO_BUDGET_MS.audioOpenMs }];
}

export function videoLimits(values: Readonly<Record<keyof typeof VIDEO_BUDGET_MS, number>>): Limit[] {
  return (Object.keys(VIDEO_BUDGET_MS) as Array<keyof typeof VIDEO_BUDGET_MS>).map((k) => ({ what: VIDEO_WHAT[k], value: values[k], budget: VIDEO_BUDGET_MS[k] }));
}

/**
 * M8b spec 16, the tutor's lines for a recording (tutor-perf.json, the second test); ms, p95 of 20 runs. The transcript read and the tutor:ask
 * line are main's own step times (`__learnLastMs`); the time check is not main's step: the test process times `checkCitations` itself (2,000
 * cues, 50 citations, 20 runs); the others are page times: the press to the thumbnail drawn, and the ↩ to the bubble with its picture drawn.
 */
export const TUTOR_TIME_BUDGET_MS = { readTranscriptMainP95: 20, timeCheckP95: 10, frameThumbP95: 150, frameSendP95: 100, frameAskMainP95: 30 } as const;

const TUTOR_TIME_WHAT: Record<keyof typeof TUTOR_TIME_BUDGET_MS, string> = {
  readTranscriptMainP95: 'read_transcript in main p95 (400 cues, 24,000 characters, the real database)',
  timeCheckP95: 'the turn end\'s time check p95 (2,000 returned cues, 50 citations)',
  frameThumbP95: '지금 화면 붙이기 pressed → its thumbnail drawn p95 (lecture-60s.mp4)',
  frameSendP95: 'send with a frame → the bubble and its picture drawn p95',
  frameAskMainP95: 'tutor:ask in main up to its rows p95 (with a frame)',
};

export function tutorTimeLimits(values: Readonly<Record<keyof typeof TUTOR_TIME_BUDGET_MS, number>>): Limit[] {
  return (Object.keys(TUTOR_TIME_BUDGET_MS) as Array<keyof typeof TUTOR_TIME_BUDGET_MS>).map((k) => ({ what: TUTOR_TIME_WHAT[k], value: values[k], budget: TUTOR_TIME_BUDGET_MS[k] }));
}

/** M8b spec 16: the transcript's scroll and the playing list with the overlay, measured once more with the tutor open beside the video; p95 of the frame gap. */
export const VIDEO_TUTOR_BUDGET_MS = { transcriptScrollTutorP95: 16.7, playingFollowTutorP95: 16.7 } as const;

export function videoTutorLimits(values: Readonly<Record<keyof typeof VIDEO_TUTOR_BUDGET_MS, number>>): Limit[] {
  return [
    { what: 'transcript scroll frame gap p95 with the tutor open (2,000 cues, follow off)', value: values.transcriptScrollTutorP95, budget: VIDEO_TUTOR_BUDGET_MS.transcriptScrollTutorP95 },
    { what: 'frame gap p95 while playing at 2× for 20 s with the tutor open (follow on, overlay on)', value: values.playingFollowTutorP95, budget: VIDEO_TUTOR_BUDGET_MS.playingFollowTutorP95 },
  ];
}
