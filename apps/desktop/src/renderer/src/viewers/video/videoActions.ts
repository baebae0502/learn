import { VIDEO_TIMING } from '@learn/domain';
import { api, unwrap } from '../../api';
import { drawColorNow } from '../../annotations/drawSettings';
import type { CommandEnv } from '../../commands/registry';
import { saveSetting } from '../../data/saveSetting';
import { unfoldSidebar } from '../pdf/readerActions';
import { annotationsStore, hasRoom } from '../../annotations/annotationStore';
import { noticeToast } from '../../annotations/fromSelection';
import { showToast } from '../../ui/toasts';
import { queryClient } from '../../data/query-client';
import { currentScope } from '../readerScope';
import { imageBlob, imageKey } from './thumbMath';
import { makeFrameCard } from './frameCard';
import { useVideo } from './videoStore';

/** The shown item can take one more annotation; when it cannot, the limit's toast says so (as a highlight's and a stroke's do). */
function roomForOne(): boolean {
  if (hasRoom(annotationsStore.getState().items[currentScope().id])) return true;
  showToast({ kind: 'info', ...noticeToast('itemFull') });
  return false;
}

/** What the video commands do to the shown video (the CommandEnv's video part): through its handle, so nothing runs without a player. */
export const videoActions: Pick<CommandEnv, 'video'> = {
  video: (action) => {
    // The window's full screen is main's: the page only asks, and the stage shows when main says so (windowState).
    if (action === 'toggleFullScreen' || action === 'exitFullScreen') {
      void unwrap(api().ui.stage({ action: action === 'toggleFullScreen' ? 'toggle' : 'exit' })).catch((e: unknown) => console.warn('[video] the stage request failed', e));
      return;
    }
    const h = useVideo.getState().handle;
    if (!h) return;
    switch (action) {
      case 'playPause': return h.togglePlay();
      case 'back10': return h.seekBy(-VIDEO_TIMING.skipLongMs);
      case 'forward10': return h.seekBy(VIDEO_TIMING.skipLongMs);
      case 'back5': return h.seekBy(-VIDEO_TIMING.skipShortMs);
      case 'forward5': return h.seekBy(VIDEO_TIMING.skipShortMs);
      case 'frameBack': return h.frame(-1);
      case 'frameForward': return h.frame(1);
      case 'slower': return h.nudgeRate(-1);
      case 'faster': return h.nudgeRate(1);
      case 'toggleMute': return h.toggleMute();
      case 'toggleCaptions': return h.toggleCaptions();
      case 'addSubtitles': return h.addSubtitles();
      // 시간 메모 (spec 9.3): the pane opens on the memos with a draft at the playhead; the playing goes on (N22). A draft already open takes the new time.
      case 'addMemo': {
        const store = useVideo.getState();
        // A memo is anchored to the revision the reader mounted with: without it a field would take words that are never saved.
        if (store.revisionId === null) return;
        // A full item opens no draft whose words could not be kept.
        if (!roomForOne()) return;
        unfoldSidebar();
        saveSetting('video.nav', 'memos');
        const atMs = h.nowMs();
        const draft = { id: crypto.randomUUID(), atMs, color: drawColorNow() };
        store.patch({ memos: { ...store.memos, draft, editing: null } });
        return;
      }
      // 정지 화면으로 메모 (spec 10.2): the video stops, its frame is kept as a card with its picture, and the card is drawn on.
      case 'frameMemo': {
        void makeFrameCard({
          scope: currentScope(),
          act: (...a) => annotationsStore.getState().act(...a),
          seedImage: (id, image) => queryClient.setQueryData(imageKey(id), imageBlob(image.data, 'image/jpeg')),
          color: drawColorNow,
          newId: () => crypto.randomUUID(),
          now: () => new Date().toISOString(),
          unfold: unfoldSidebar,
          showNav: () => saveSetting('video.nav', 'memos'),
          revoke: (url) => URL.revokeObjectURL(url),
          setTimer: (fn, ms) => setTimeout(fn, ms),
          clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
          room: roomForOne,
        });
        return;
      }
    }
  },
};
