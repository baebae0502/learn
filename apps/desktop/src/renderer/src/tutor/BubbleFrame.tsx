import { formatClock, type SourceChip } from '@learn/domain';
import { t } from '../strings';
import { CitationChip, type CiteState } from './CitationChip';
import type { CiteTarget } from './Bubble';
import { useMessageImage } from './useMessageImage';

const { frame: words } = t.tutor;

/** A stored frame's chip: it seeks to its time where its revision is the one open here, else it says that revision is gone. */
const frameState = (s: SourceChip, target: CiteTarget): CiteState =>
  s.anchorId !== null && s.atMs !== null && s.revisionId === target.revisionId ? { kind: 'go', onPress: () => target.goTime(s.atMs!, s.revisionId) } : { kind: 'lost' };

/**
 * The picture a question carried, on top of its bubble (spec 9.8): at most 160 × 90 on the stage's colour, contained, named "붙인 화면 · 18:20",
 * and under it the time as a chip that seeks the reader there. A press on the picture goes the same way; the chip is the keyboard's.
 * The picture is the address its chip had while this window's turn for it is sent, else the stored one, read.
 */
export function BubbleFrame({ messageId, source, target }: { messageId: string; source: SourceChip; target: CiteTarget }) {
  const url = useMessageImage(messageId, true);
  const state = frameState(source, target);
  // The stored label now reads "지금 화면 · 0:12" (spec 3.10); the bubble names the picture by its clock alone, as before.
  const clock = source.atMs === null ? source.label : formatClock(source.atMs, target.durationMs);
  return (
    <div className="tutor-bubble-frame" data-testid="bubble-frame-wrap">
      <div
        className="picture"
        role="img"
        aria-label={words.bubble(clock)}
        data-testid="bubble-frame"
        data-loaded={url === null ? undefined : ''}
        onClick={state.kind === 'go' ? state.onPress : undefined}
      >
        {url !== null && <img src={url} alt="" draggable={false} />}
      </div>
      <CitationChip cite={{ key: source.key, kind: 'time', atMs: source.atMs ?? 0 }} state={state} durationMs={target.durationMs} testId="bubble-frame-time" placement="top" />
    </div>
  );
}
