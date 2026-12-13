import { type AnnotationColor, type AnnotationRecord } from '@learn/domain';
import type { StoreApi } from 'zustand/vanilla';
import type { AnnotateTabStore } from '../../annotations/annotateTab';
import type { AnnotationsState } from '../../annotations/annotationStore';
import { t } from '../../strings';
import { perfMarkLatest } from '../../ui/perfMarks';
import type { VideoStore } from './videoStore';

/** How long the one line over the stage stays when the frame could not be kept (spec 10.2). */
export const FRAME_NOTE_MS = 3_000;

export interface FrameCardDeps {
  /** The shown video's own stores: the item's id, the video's handle and revision, and the tab's annotating. */
  scope: { id: string; video: StoreApi<VideoStore>; annotate: AnnotateTabStore };
  act: AnnotationsState['act'];
  /** The card's picture goes to the renderer's cache under its id, so its row shows it at once and asks the library for nothing. */
  seedImage(id: string, image: { width: number; height: number; data: string }): void;
  /** The colour in force (spec 3.3). */
  color(): AnnotationColor;
  newId(): string;
  now(): string;
  /** The sidebar opens if it is folded. */
  unfold(): void;
  /** The sidebar shows the 시간 메모 pane (`video.nav = 'memos'`). */
  showNav(): void;
  /** Lets go of the capture's `blob:` address. */
  revoke(url: string): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  /** Whether the item can take one more annotation; when it cannot, the limit's notice is shown (final review M1). */
  room(): boolean;
}

/** The items a card is being made for, so a second press while the first capture is on its way makes no second card. */
const making = new Set<string>();
/** The three seconds of each item's line: one item's failure never restarts another's. */
const noteTimers = new Map<string, unknown>();

/** The one line over the stage for three seconds; a second one on the same item starts the time again. */
function say(deps: FrameCardDeps, text: string): void {
  const id = deps.scope.id;
  const old = noteTimers.get(id);
  if (old !== undefined) deps.clearTimer(old);
  deps.scope.video.getState().patch({ frameNote: text });
  noteTimers.set(id, deps.setTimer(() => {
    noteTimers.delete(id);
    deps.scope.video.getState().patch({ frameNote: null });
  }, FRAME_NOTE_MS));
}

/**
 * 정지 화면으로 메모 (spec 10.2): the video is stopped, the frame under the playhead is taken from the video element (a long side of 1,280, JPEG; the tutor's own capture),
 * and the card is made in one write with its picture — an anchor on the instant with the decoded size of the video, no words, no strokes, the colour in force — one undo step.
 * Then the sidebar opens on the 시간 메모 pane with the new card selected, and the card is drawn on (the pen tool, `frameDrawing`). A capture that fails makes nothing and says
 * one line for three seconds. Resolves to the card's id, or null when nothing was made (no player or revision yet, a card already drawn on, one on its way, a failed capture).
 */
export async function makeFrameCard(deps: FrameCardDeps): Promise<string | null> {
  const { scope } = deps;
  const video = scope.video;
  const handle = video.getState().handle;
  if (!handle || video.getState().revisionId === null) return null;
  if (scope.annotate.getState().frameDrawing !== null || making.has(scope.id)) return null;
  // Asked before the video stops: a full item keeps playing and says so.
  if (!deps.room()) return null;
  making.add(scope.id);
  try {
    handle.pause();
    let frame: Awaited<ReturnType<typeof handle.captureFrame>>;
    try {
      frame = await handle.captureFrame();
      perfMarkLatest('frame:captured');
    } catch (e) {
      console.warn(`[video] frame card not made: ${(e as Error | undefined)?.name ?? 'Error'}`);
      say(deps, t.annotations.frame.failed);
      return null;
    }
    // The card never uses the capture's address: its picture is read back from the library (spec 10.5).
    deps.revoke(frame.url);
    // The reader went away (or its revision changed) while the picture was taken: a card would stand on nothing.
    const revisionId = video.getState().revisionId;
    if (video.getState().handle === null || revisionId === null) return null;
    const id = deps.newId();
    const now = deps.now();
    const record = {
      id, itemId: scope.id, type: 'frame', color: deps.color(), anchorId: '', version: 0, createdAt: now, updatedAt: now, originMessageId: null,
      image: { width: frame.image.width, height: frame.image.height },
      anchor: { kind: 'video', revisionId, startMs: frame.atMs, endMs: frame.atMs, frame: { atMs: frame.atMs, width: frame.decodedWidth, height: frame.decodedHeight } },
      body: { text: '', strokes: [] },
    } as AnnotationRecord;
    deps.act(scope.id, [{ kind: 'create', record, image: frame.image }], { when: 'now', undo: true });
    deps.seedImage(id, frame.image);
    deps.unfold();
    deps.showNav();
    // Drawn on, not selected: the bar's colour is the next stroke's, and a selected card would take it as its own (spec 3.1, 10.3).
    scope.annotate.getState().patch({ selected: null, popover: null, popoverFocus: false, frameDrawing: id, tool: 'pen' });
    return id;
  } finally {
    making.delete(scope.id);
  }
}
