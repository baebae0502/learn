import { TUTOR_LIMITS, type Cue } from '@learn/domain';
import { keys } from '../data/queries';
import { queryClient } from '../data/query-client';
import type { ReaderScope } from '../viewers/readerScope';
import { cueIndexAt, indexCues } from '../viewers/video/activeCues';
import { patchTranscript } from '../viewers/video/videoStore';
import { runToAttach } from '../viewers/video/transcriptMarks';
import { basketKeyOf, basketStore } from './basketStore';
import { questionOnTheWay } from './useSend';
import { answerComingIn } from './useSessionThread';
import { materialInSession } from './watchSelections';

/**
 * ⇧⌘A on sentences and the transcript bar's 문장 붙이기 (spec 3.4, 3.6): the marked run, else the cursor row, else the sentences on now
 * (the run they span) joins the basket of the session the tab shows, the mark is cleared, and the composer takes the focus. The tutor is
 * shown first, as 지금 화면 붙이기 does. While this tab's question waits, is on its way or has an answer coming, nothing is done (that question's
 * chips are already part of it), and a material out of the session shown takes no passage. The cues come from the track's cached read (the
 * pane may not be drawn); `only: 'now'` is an audio's 지금 문장 붙이기, which leaves the cursor row and the mark out. The `quote` is for the chip's label only, main reads the sentences itself from the stored cues (P-13).
 */
export function attachCues(scope: ReaderScope, showTutor: () => void, only?: 'now'): void {
  const held = (): boolean => questionOnTheWay(scope.id) || scope.tutor.getState().waiting !== null || answerComingIn(scope) !== null;
  if (held() || !materialInSession(scope)) return;
  const video = scope.video.getState();
  const trackId = video.trackId;
  const cues = trackId === null ? undefined : queryClient.getQueryData<Cue[]>(keys.subtitleCues(scope.id, trackId));
  if (trackId === null || cues === undefined) return;
  const ix = indexCues(cues);
  const run = runToAttach({ marked: only === 'now' ? null : video.transcript.marked, cursor: only === 'now' ? -1 : video.transcript.cursor, active: video.activeCueRange, nearest: cueIndexAt(ix, video.timeMs), count: cues.length });
  if (run === null) return;
  // The panel opens once there is something to attach (a track not read yet attaches nothing and leaves the view as it is).
  showTutor();
  const first = ix.cues[run.from]!;
  const picked = ix.cues.slice(run.from, run.to + 1);
  const quote = picked.map((c) => c.text.replace(/\s+/g, ' ').trim()).join(' ').slice(0, TUTOR_LIMITS.passageChars);
  const tab = scope.tutor.getState();
  // Cues may overlap, so the run ends where the latest of them does.
  const endMs = Math.max(...picked.map((c) => c.endMs));
  const result = basketStore.getState().add(basketKeyOf(tab.conversationId, scope.id), { id: crypto.randomUUID(), itemId: scope.id, question: null, kind: 'cues', trackId, fromCue: run.from, toCue: run.to, startMs: first.startMs, endMs, quote });
  patchTranscript(scope.video, { marked: null });
  if (result === 'full' || result === 'images' || result === 'chars') tab.refuse(result);
  tab.focusComposer();
}
