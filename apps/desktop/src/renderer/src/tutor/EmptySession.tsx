import type { ReactNode } from 'react';
import type { ItemType } from '@learn/domain';
import { itemIcon } from '../library/itemIcon';
import { t } from '../strings';
import { PaneEmpty } from '../ui/PaneEmpty';
import type { NoTextKind } from './NoTextNotice';

const { empty: words } = t.tutor;

/** The empty session's words: a PDF's by what its text allows, a video's or an audio's by whether it has subtitles (M8b spec 10.1, 14). */
function emptyText(kind: ItemType, noText: NoTextKind | null, subtitles: boolean): string {
  if (kind === 'video') return subtitles ? words.video : words.videoNoSubtitles;
  if (kind === 'audio') return subtitles ? words.audio : words.audioNoSubtitles;
  return noText === null ? words.readable : noText === 'empty' ? words.noText : words.unread;
}

/**
 * A new empty session (spec 8.2, 13, mockup state 4): the item's kind's icon and its title over what the tutor can do with it — the one place its words are
 * chosen. A PDF without readable body text gets its own, saying only what is true: with no text at all the tutor answers
 * from what it knows; with a text Learn could not read a selection still goes with the question; either way no page is verified.
 * `notice`: a failure of the question just asked here, in the turn's place over it (the question is back in the composer).
 */
export function EmptySession({ title, kind = 'pdf', subtitles = true, noText = null, notice = null }: { title: string; kind?: ItemType; subtitles?: boolean; noText?: NoTextKind | null; notice?: ReactNode }) {
  const text = emptyText(kind, noText, subtitles);
  return (
    <div className="tutor-empty">
      {notice !== null && <div className="tutor-empty-notice">{notice}</div>}
      <PaneEmpty icon={itemIcon(kind)} title={title} testId="tutor-empty">
        {text}
      </PaneEmpty>
    </div>
  );
}
