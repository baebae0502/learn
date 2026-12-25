import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AnnotationColor, PlaybackRate, SubtitleTrack } from '@learn/domain';
import type { CapturedFrame } from './captureFrame';
import type { CueHit } from './transcriptSearch';

/** opening: before the first frame; ready: it plays; unplayable: the engine cannot decode it; failed: it did not open for another reason. */
export type VideoStatus = 'opening' | 'ready' | 'unplayable' | 'failed';

/** What the commands and the controls do to the shown video, whoever presses. */
export interface VideoHandle {
  togglePlay(): void;
  /** Stops the playing (a paused video stays as it is): a still frame's card is made on a picture that does not move. */
  pause(): void;
  seekBy(ms: number): void;
  seekTo(ms: number): void;
  /** The element's own time now, in ms (the store's `timeMs` follows it a frame or an event behind): what a memo stands on. */
  nowMs(): number;
  frame(dir: -1 | 1): void;
  setRate(rate: PlaybackRate): void;
  nudgeRate(dir: -1 | 1): void;
  toggleMute(): void;
  setVolume(v: number): void;
  /** C: the shown track on or off (nothing without a track). */
  toggleCaptions(): void;
  /** The menu's choice of a track: it is shown from now on, and remembered. */
  selectTrack(assetId: string): void;
  captionsOff(): void;
  /** 자막 파일 추가…: the open panel, then the toasts and the new track on. */
  addSubtitles(): void;
  /** Files dropped on the tab: the ones that are no subtitle are failure rows, the rest are attached as the panel's pick is. */
  attachPaths(paths: readonly string[]): void;
  /** 이 자막 제거: takes the shown track off, with a toast that brings it back. `name` is how the screen calls it. */
  removeTrack(name: string): void;
  /** The picture on screen now, for the tutor's next question (spec 9.2): a video's own frame; rejects for an audio and when the picture cannot be read. */
  captureFrame(): Promise<CapturedFrame>;
}

/**
 * The transcript pane's state (spec 7), kept with the video so a tab that leaves the sidebar and comes back finds its search as it was.
 * `follow` is on whenever a tab opens (never saved); `query` is the field's text and `hits` the cues it found at the last search; `hit` is
 * the match marked current (the last ↩'s, or before one the first on or after the playhead; -1: none); `cursor` is the keyboard row of the list (-1: none); `wrapped` says the last ↩ came round from the end.
 */
export interface TranscriptState {
  follow: boolean;
  query: string;
  hits: CueHit[];
  hit: number;
  /** The last ↩ has gone to `hit`: until then `hit` is only the match marked on the playhead's side, and the first ↩ starts from the playhead. */
  arrived: boolean;
  cursor: number;
  wrapped: boolean;
  /** The sentences marked to attach (spec 3.4), by cue number, at most 60 rows; null when none is. Click, ↩, esc, a track change and an attach clear it. */
  marked: { from: number; to: number } | null;
  /** The list holds the focus now: what makes ⇧⌘A attach sentences (spec 3.6). */
  listFocused: boolean;
}

/**
 * The 시간 메모 pane's state (spec 9.3), kept with the video so a tab that leaves the pane and comes back finds it as it was. `draft` is a memo that exists
 * in memory only until its text is not blank (N14; the colour is the one in force when it was opened); `editing` is the memo whose text is being changed.
 */
export interface MemosState {
  draft: { id: string; atMs: number; color: AnnotationColor } | null;
  editing: string | null;
  /** The memo an undo or a redo just went to: its row rings for 1.5 s (spec 7.5). */
  flash: string | null;
}
export const INITIAL_MEMOS: MemosState = { draft: null, editing: null, flash: null };

export const INITIAL_TRANSCRIPT: TranscriptState = { follow: true, query: '', hits: [], hit: -1, arrived: false, cursor: -1, wrapped: false, marked: null, listFocused: false };

export interface VideoStore {
  /** What the reader plays: the picture's stage or the audio's. Set when the reader mounts; the commands' rules and the controls read it. */
  media: 'video' | 'audio';
  status: VideoStatus;
  playing: boolean;
  timeMs: number;
  durationMs: number;
  bufferedMs: number;
  /** One frame in ms, as far as the player has shown it (frameStep.ts). */
  frameMs: number;
  /** The volume bar's value while it is being dragged: the sound follows it at once, the setting is written when the drag ends. */
  volumeDraft: number | null;
  /** The video's subtitle tracks in their order (read by the reader), the one chosen, whether it shows, and the overlay's text (for tests). */
  tracks: SubtitleTrack[];
  trackId: string | null;
  captionsOn: boolean;
  cueText: string | null;
  /** The cues on at the playhead as the run they span, written beside `cueText` while the lines are drawn (spec 3.4 ③); null when none is on. */
  activeCueRange: { from: number; to: number } | null;
  transcript: TranscriptState;
  memos: MemosState;
  /** The item's current revision: what a time memo is anchored to (set when the reader mounts). */
  revisionId: string | null;
  /** ⌘F asked for the transcript search field's focus: the pane takes it and clears it, so a pane that is drawn only after the request (from 세션) answers too. */
  transcriptFocus: boolean;
  /** A line over the stage for three seconds (spec 10.2: a frame that could not be kept as a card), or null; the reader draws it and the card's logic clears it. */
  frameNote: string | null;
  handle: VideoHandle | null;
  patch(p: Partial<Omit<VideoStore, 'patch' | 'setHandle'>>): void;
  setHandle(h: VideoHandle | null): void;
}

/** One video reader's state; the store of each document is made with its scope (viewers/readerScope). */
export function createVideoStore(): StoreApi<VideoStore> {
  return createStore<VideoStore>()((set) => ({
    media: 'video',
    status: 'opening',
    playing: false,
    timeMs: 0,
    durationMs: 0,
    bufferedMs: 0,
    frameMs: 1000 / 30,
    volumeDraft: null,
    tracks: [],
    trackId: null,
    captionsOn: false,
    cueText: null,
    activeCueRange: null,
    transcript: INITIAL_TRANSCRIPT,
    memos: INITIAL_MEMOS,
    revisionId: null,
    transcriptFocus: false,
    frameNote: null,
    handle: null,
    patch: (p) => set(p),
    setHandle: (handle) => set({ handle }),
  }));
}

/** Changes some of the transcript's fields. */
export function patchTranscript(store: StoreApi<VideoStore>, p: Partial<TranscriptState>): void {
  store.getState().patch({ transcript: { ...store.getState().transcript, ...p } });
}

/** Changes some of the memo pane's fields. */
export function patchMemos(store: StoreApi<VideoStore>, p: Partial<MemosState>): void {
  store.getState().patch({ memos: { ...store.getState().memos, ...p } });
}

/** The shown reader's video state (the scope's, like useReader). */
export { useVideoScoped as useVideo } from '../readerScope';

/** What a test reads of the video: the element's own values beside the store's (E2E only, window.__learnVideo). */
export interface VideoProbe {
  media: 'video' | 'audio';
  status: VideoStatus;
  timeMs: number;
  paused: boolean;
  /** The store's play state, which the keys' rules read (videoPlaying): it follows the element's play and pause events. */
  playing: boolean;
  rate: number;
  volume: number;
  muted: boolean;
  frameMs: number;
  trackId: string | null;
  captionsOn: boolean;
  /** The text the overlay shows (the cues on, one line each), null while it shows nothing. */
  cueText: string | null;
}
