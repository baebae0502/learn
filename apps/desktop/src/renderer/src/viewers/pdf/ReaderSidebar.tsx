import { useEffect } from 'react';
import { FileX, Image, Lock, Trash2, VideoOff, VolumeOff } from 'lucide-react';
import { acceleratorLabel, commandById, commandLabel, type ReaderNav, type VideoNav } from '@learn/domain';
import { NotesPane } from '../../annotations/NotesPane';
import { saveSetting } from '../../data/saveSetting';
import { t } from '../../strings';
import { SessionsPane } from '../../tutor/sessions/SessionsPane';
import { currentPlatform } from '../../ui/platform';
import { PaneEmpty } from '../../ui/PaneEmpty';
import { cx } from '../../ui/cx';
import { Segmented } from '../../ui/Segmented';
import { OutlineTree } from './OutlineTree';
import { useReader, type NoPages } from './readerStore';
import { ThumbnailList } from './ThumbnailList';
import { useReaderNav } from './useReaderNav';
import { MemosPane } from '../video/MemosPane';
import { TranscriptPane } from '../video/TranscriptPane';
import { useVideoNav } from '../video/useVideoNav';
import { useVideo } from '../video/videoStore';

const hint = (accelerator: string | undefined) => (accelerator ? acceleratorLabel(accelerator, currentPlatform()) : '');

const EMPTY: Record<NoPages, { icon: typeof FileX; title: string }> = {
  trashed: { icon: Trash2, title: t.reader.noPagesTrashed },
  locked: { icon: Lock, title: t.reader.noPagesLocked },
  none: { icon: FileX, title: t.reader.noPages },
  image: { icon: Image, title: t.reader.noPagesImage },
  /** The video itself cannot be shown (unplayable, did not open, original missing): the picture of its own notice. */
  noVideo: { icon: VideoOff, title: t.video.noTranscript },
  /** The same words with the audio's own icon: the notice beside it is a volume-off tile. */
  noAudio: { icon: VolumeOff, title: t.video.noTranscript },
};

/**
 * The sidebar while an item is read (spec 4.7): thumbnails, the outline or the item's tutor sessions (T1a spec 8.9) under a segment, in
 * the library sidebar's place and of its width. Without pages to list (trash, password, nothing to show) it says why instead.
 * A video's or an audio's has three lists under its own segment (M8b 6.2, M9a 9.2): the transcript (spec 7), the time memos and the sessions.
 */
export function ReaderSidebar({ video = false }: { video?: boolean }) {
  const nav = useReaderNav();
  const videoNav = useVideoNav();
  const videoReady = useVideo((s) => s.status === 'ready');
  // The video reader's own word for an unplayable file comes before the host's general one.
  const noPages = useReader((s) => (s.noPages.reader === 'noVideo' || s.noPages.reader === 'noAudio' ? s.noPages.reader : (s.noPages.host ?? s.noPages.reader)));
  const ready = useReader((s) => s.pdf?.ready === true);
  const thumbnails = commandById('reader.showThumbnails');
  const outline = commandById('reader.showOutline');
  const notes = commandById('reader.showNotes');
  const sessions = commandById('reader.showSessions');
  const empty = noPages ? EMPTY[noPages] : null;
  // A ⌘F that asked for the transcript's field while the sidebar shows only a notice has no pane to answer it: the request ends here, so it
  // does not fire at a later mount.
  useEffect(() => {
    if (empty !== null) useVideo.getState().patch({ transcriptFocus: false });
  }, [empty]);
  // Without pages there is nothing to choose between: the message alone (reader-pdf.html ?state=locked|trashed). While the
  // document opens the segment stays, disabled (?state=loading).
  if (empty) {
    return (
      <div className="reader-sidebar" data-testid="reader-sidebar">
        <PaneEmpty icon={empty.icon} title={empty.title} top testId="reader-sidebar-empty" />
      </div>
    );
  }
  if (video) {
    // The transcript's follow bar sits on the sidebar's lower edge; the sessions list is a list like the PDF's.
    return (
      <div className={cx('reader-sidebar', videoNav === 'transcript' && 'is-transcript')} data-testid="reader-sidebar">
        <div className="reader-nav-head" data-testid="reader-nav">
          <Segmented<VideoNav>
            fill
            aria-label={t.video.navLabel}
            value={videoNav}
            isDisabled={!videoReady}
            onChange={(v) => saveSetting('video.nav', v)}
            options={[
              { value: 'transcript', label: t.video.transcript, title: `${commandLabel(outline, currentPlatform(), { videoOpen: true })} ${hint(outline.accelerator)}`, testId: 'reader-nav-transcript' },
              { value: 'memos', label: t.annotations.memos.segment, title: `${commandLabel(notes, currentPlatform(), { videoOpen: true })} ${hint(notes.accelerator)}`, testId: 'reader-nav-memos' },
              { value: 'sessions', label: t.tutor.sessions.segment, title: `${sessions.label} ${hint(sessions.accelerator)}`, testId: 'reader-nav-sessions' },
            ]}
          />
        </div>
        {videoNav === 'sessions' ? <SessionsPane /> : videoNav === 'memos' ? <MemosPane /> : <TranscriptPane />}
      </div>
    );
  }
  return (
    <div className="reader-sidebar" data-testid="reader-sidebar">
      <div className="reader-nav-head" data-testid="reader-nav">
        <Segmented<ReaderNav>
          fill
          aria-label={t.reader.navLabel}
          value={nav}
          isDisabled={!ready || nav === null}
          onChange={(v) => saveSetting('reader.nav', v)}
          options={[
            { value: 'thumbnails', label: t.reader.thumbnails, title: `${thumbnails.label} ${hint(thumbnails.accelerator)}`, testId: 'reader-nav-thumbnails' },
            { value: 'outline', label: t.reader.outline, title: `${outline.label} ${hint(outline.accelerator)}`, testId: 'reader-nav-outline' },
            { value: 'notes', label: t.annotations.pane.segment, title: `${notes.label} ${hint(notes.accelerator)}`, testId: 'reader-nav-notes' },
            { value: 'sessions', label: t.tutor.sessions.segment, title: `${sessions.label} ${hint(sessions.accelerator)}`, testId: 'reader-nav-sessions' },
          ]}
        />
      </div>
      {nav === 'outline' ? <OutlineTree /> : nav === 'thumbnails' ? <ThumbnailList /> : nav === 'notes' ? <NotesPane /> : nav === 'sessions' ? <SessionsPane /> : null}
    </div>
  );
}
