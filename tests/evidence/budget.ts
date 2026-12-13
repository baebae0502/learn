// V/budget.ts
/** One measured value against its spec budget. */
export interface Limit {
  what: string;
  value: number;
  budget: number;
  /** The value's unit in the failure line; 'ms' when absent (a rate says '/s'). */
  unit?: string;
  /** A rate, where more is better: it fails when the value falls under the budget divided by the factor. */
  floor?: true;
  /**
   * A frame gap (a p95 of the gaps between animation frames, budget one 60 Hz frame): judged in whole frames, `round(gap / 16.67)`, and failed beyond twice the
   * budget's frames — at most one dropped frame. A gap is a multiple of the frame time, so a limit of 2 × 16.7 ms = 33.4 ms sat on the edge of 33.3 (two frames) and
   * 50 (three): the ms value is still reported, the verdict is the frame count (M9a, Task 21D, ruling I4).
   */
  frames?: true;
}

/** One frame at 60 Hz, ms. */
export const FRAME_MS = 1000 / 60;

/**
 * The Linux CI rule (spec 1 condition 2, spec 12; M6 spec 1 condition 5): a value fails beyond `factor` times its budget.
 * Every failure is returned, not the first, so one run shows which measurements went over.
 */
/** A gap in whole 60 Hz frames. */
export const wholeFrames = (ms: number): number => Math.round(ms / FRAME_MS);

export function limitFailures(limits: readonly Limit[], factor = 2): string[] {
  return limits
    .filter((l) => (l.frames === true ? wholeFrames(l.value) > factor * Math.max(1, wholeFrames(l.budget)) : l.floor === true ? l.value < l.budget / factor : l.value > factor * l.budget))
    .map((l) => {
      const unit = l.unit ?? 'ms';
      if (l.frames === true) return `${l.what}: ${l.value} ms is ${wholeFrames(l.value)} frames against the Linux CI limit of ${factor * Math.max(1, wholeFrames(l.budget))} frames (budget ${l.budget} ms)`;
      return l.floor === true
        ? `${l.what}: ${l.value} ${unit} against the Linux CI floor ${l.budget / factor} ${unit} (budget ${l.budget} ${unit})`
        : `${l.what}: ${l.value} ${unit} against the Linux CI limit ${factor * l.budget} ${unit} (budget ${l.budget} ${unit})`;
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

/**
 * T1b spec 16, the extraction and the table: the throughput of a v2 re-extraction of 20 real papers (paragraph marks and outline included) is a floor,
 * pages a second; the table's frame gap while it runs is the M7c line. search-perf.json, the second test.
 */
export const T1B_EXTRACT_BUDGET = { pagesPerSecond: 290, scrollP95: 16.7 } as const;

export function t1bExtractLimits(values: Readonly<Record<keyof typeof T1B_EXTRACT_BUDGET, number>>): Limit[] {
  return [
    { what: 'v2 re-extraction throughput, 20 real papers over a v1 library (paragraphs and outline included)', value: values.pagesPerSecond, budget: T1B_EXTRACT_BUDGET.pagesPerSecond, unit: 'pages/s', floor: true },
    { what: 'table scroll frame gap p95 while the v2 re-extraction runs', value: values.scrollP95, budget: T1B_EXTRACT_BUDGET.scrollP95 },
  ];
}

/**
 * T1b spec 16, the tutor's lines (tutor-perf.json, the third test); ms, p95 of 20 runs. The first five are main's own step times (`__learnLastMs`: the
 * page reads, the search and the turn end's check on the fake turn, tutor:ask with eight passages and four pictures); the rest are page times: the ↩ to
 * the user bubble with the same basket, a region dropped to its thumbnail in the composer, a paragraph chip to its drawn mark (the tab it is in, then
 * another material's tab brought to the front), and the 세션 pane opened on 200 sessions of several materials.
 */
export const T1B_TUTOR_BUDGET_MS = {
  readParagraphPagesMainP95: 20,
  searchMaterialsMainP95: 60,
  checkMainP95: 10,
  askBasketMainP95: 40,
  sendBasketToBubbleP95: 100,
  regionToThumbP95: 250,
  paragraphChipSameTabP95: 150,
  paragraphChipOtherTabP95: 400,
  sessionsPaneMultiP95: 100,
} as const;

const T1B_TUTOR_WHAT: Record<keyof typeof T1B_TUTOR_BUDGET_MS, string> = {
  readParagraphPagesMainP95: 'read_pdf_pages in main p95 (5 pages × 4,000 characters, 12 paragraphs a page)',
  searchMaterialsMainP95: 'search_materials in main p95 (5 materials: a 1,000-page book, three papers of 12 pages, 2,000 cues; two 3-letter words)',
  checkMainP95: 'the turn end\'s check in main p95 (the fake turn)',
  askBasketMainP95: 'tutor:ask in main p95 (8 passages, 4 pictures)',
  sendBasketToBubbleP95: 'send → user bubble p95 (8 passages, 4 pictures)',
  regionToThumbP95: 'region dropped → thumbnail in the composer p95 (half an A4 page → 1280)',
  paragraphChipSameTabP95: 'paragraph chip → its mark drawn p95 (same tab, page drawn)',
  paragraphChipOtherTabP95: 'chip of another material → its tab in front with the mark p95 (tab open)',
  sessionsPaneMultiP95: '세션 pane opened → 200 multi-material session rows drawn p95',
};

/** The lines the values name (the tests of the tutor's T1b lines each measure some of them). */
export function t1bTutorLimits(values: Readonly<Partial<Record<keyof typeof T1B_TUTOR_BUDGET_MS, number>>>): Limit[] {
  return (Object.keys(T1B_TUTOR_BUDGET_MS) as Array<keyof typeof T1B_TUTOR_BUDGET_MS>).flatMap((k) => {
    const value = values[k];
    return value === undefined ? [] : [{ what: T1B_TUTOR_WHAT[k], value, budget: T1B_TUTOR_BUDGET_MS[k] }];
  });
}

/** T1b spec 16, perf.evidence.ts: the palette's session group after an input (10,000 sessions; main's search step apart) and the `@` picker's list (10,000 items). */
export const T1B_PALETTE_BUDGET_MS = { sessionsPaintP95: 80, sessionsSearchMainP95: 30, pickerPaintP95: 50 } as const;

export function t1bPaletteLimits(values: Readonly<Record<keyof typeof T1B_PALETTE_BUDGET_MS, number>>): Limit[] {
  return [
    { what: 'palette input → session group drawn p95 (10,000 sessions)', value: values.sessionsPaintP95, budget: T1B_PALETTE_BUDGET_MS.sessionsPaintP95 },
    { what: 'sessions:search in main p95 (10,000 sessions)', value: values.sessionsSearchMainP95, budget: T1B_PALETTE_BUDGET_MS.sessionsSearchMainP95 },
    { what: '@ picker input → list drawn p95 (10,000 items)', value: values.pickerPaintP95, budget: T1B_PALETTE_BUDGET_MS.pickerPaintP95 },
  ];
}

/**
 * M9a spec 19, annotation-perf.evidence.ts (annotation-perf.json); ms. The pen's reaction is the p95 over 20 strokes of 300 points at 60 Hz from CDP
 * (the frame that drew a point, plus one frame, less the event's own time: `latency()`); with `big-1000.pdf` being extracted the same input's frame gap
 * p95 and its longest frame (AC17). The saves are main's own step times (`__learnLastMs`), the rest are page times. The Mac's values are reported and
 * judged on the reference machine (P6); Linux CI fails beyond twice each.
 */
export const M9A_BUDGET_MS = {
  penReactionP95: 50,
  extractFrameP95: 16.7,
  extractLongestFrame: 100,
  penUpToSavedP95: 150,
  applyStrokeMainP95: 20,
  applyEraseMainP95: 20,
  listMain: 120,
  listRenderer: 100,
  rebuildLayerP95: 16,
  zoomFrameP95: 16.7,
  paneOpen: 100,
  paneScrollFrameP95: 16.7,
  undoToScreenP95: 50,
  addMemoFocusP95: 100,
  frameReadyP95: 200,
} as const;

const M9A_WHAT: Record<keyof typeof M9A_BUDGET_MS, string> = {
  penReactionP95: 'AC17 pen input → drawn on screen p95 (60 Hz pointer, 20 strokes × 300 points, paper-100.pdf, 1440 × 900)',
  extractFrameP95: 'AC17 frame gap p95 of the same pen input while big-1000.pdf is extracted',
  extractLongestFrame: 'AC17 longest frame of the same pen input while big-1000.pdf is extracted',
  penUpToSavedP95: 'pen lifted → 저장됨 p95 (a stroke of 1,000 points)',
  applyStrokeMainP95: 'annotations:apply in main p95 (one stroke of 1,000 points)',
  applyEraseMainP95: 'annotations:apply in main p95 (50 strokes erased in one batch)',
  listMain: 'annotations:list in main (5,000 annotations, 1,000 strokes of 200 points among them)',
  listRenderer: 'annotations:list in the renderer, the index built from the answer (the same 5,000)',
  rebuildLayerP95: 'the layer of a page with 200 strokes built again (rotation, redraw) p95',
  zoomFrameP95: 'frame gap p95 during a ⌘+ zoom on a page with 200 strokes, less the same zoom on a page with none (the pdf.js draw is the page\'s, not the strokes\')',
  paneOpen: '필기 칸 opened with 5,000 annotations',
  paneScrollFrameP95: '필기 칸 scroll frame gap p95 (5,000 annotations)',
  undoToScreenP95: '⌘Z → the screen changed p95',
  addMemoFocusP95: '⇧⌘M → the draft field focused p95 (lecture-60s.mp4)',
  frameReadyP95: '정지 화면으로 메모 → the drawing mode ready p95 (1280 × 720)',
};

/** The lines the values name (the tests of the M9a lines each measure some of them). */
export function m9aLimits(values: Readonly<Partial<Record<keyof typeof M9A_BUDGET_MS, number>>>): Limit[] {
  return (Object.keys(M9A_BUDGET_MS) as Array<keyof typeof M9A_BUDGET_MS>).flatMap((k) => {
    const value = values[k];
    return value === undefined ? [] : [{ what: M9A_WHAT[k], value, budget: M9A_BUDGET_MS[k], ...(M9A_FRAME_LINES.has(k) ? { frames: true as const } : {}) }];
  });
}

/** The lines that are a p95 of frame gaps: judged in whole frames (see Limit.frames). */
const M9A_FRAME_LINES: ReadonlySet<keyof typeof M9A_BUDGET_MS> = new Set(['extractFrameP95', 'zoomFrameP95', 'paneScrollFrameP95']);

/**
 * M9b spec 19, tutor-perf.evidence.ts (the fourth test, tutor-perf-m9b.json); ms, p95 of 20 runs. `propose` in main is main's own step time
 * (`__learnLastMs.tutorPropose`: the checks, the place verified against what the turn read, the row written), one each turn of the fake agent's
 * `propose` script; the accept is a page time: 노트로 저장 pressed on a note card → the first frame in which the note's mark stands on its page and its row
 * in the 필기 칸. The Mac's values are reported and judged on the reference machine; Linux CI fails beyond twice each.
 */
export const M9B_BUDGET_MS = { proposeMainP95: 10, acceptToMarkP95: 150 } as const;

const M9B_WHAT: Record<keyof typeof M9B_BUDGET_MS, string> = {
  proposeMainP95: 'propose in main p95 (checks and the place verified against the turn\'s reads, the row written; the fake agent\'s propose script, 20 turns)',
  acceptToMarkP95: '노트로 저장 pressed → the note\'s mark on its page and its row in the 필기 칸 drawn p95 (20 note cards, paragraphs.pdf)',
};

/** The lines the values name (a test may measure one of them). */
export function m9bLimits(values: Readonly<Partial<Record<keyof typeof M9B_BUDGET_MS, number>>>): Limit[] {
  return (Object.keys(M9B_BUDGET_MS) as Array<keyof typeof M9B_BUDGET_MS>).flatMap((k) => {
    const value = values[k];
    return value === undefined ? [] : [{ what: M9B_WHAT[k], value, budget: M9B_BUDGET_MS[k] }];
  });
}
