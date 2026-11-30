import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AudioLines } from 'lucide-react';
import type { Cue, LibraryItem } from '@learn/domain';
import { t } from '../../strings';
import { Icon } from '../../ui/Icon';
import { cx } from '../../ui/cx';
import { useReaderShown } from '../readerScope';
import { LINE_MIN_PX, audioStageLayout } from './audioLayout';
import { useCueLines } from './useCueLines';
import { useVideo } from './videoStore';

/** The gap the line keeps from the stage's bottom edge when it grows past its three-line place (--space-24). */
const BOTTOM_MARGIN_PX = 24; // local: the 24 token as the number the measure needs

/**
 * The audio reader's stage (spec 5.2): the theme's content ground with one centred column: the tile, the item's title and, while the item has
 * a track, the current line in a place three lines high (so nothing above it moves as the sentences change or the subtitles go off).
 * `tracks` is the item's subtitle list as main has it (undefined until read): the column is drawn once it is known, with the slot when the list is
 * not empty, so the tile and the title never move on open. The stage takes the focus (F6 reaches it) and a press on it plays or pauses. Its height is watched only while the tab is shown, and the
 * line's size follows it. A file that cannot be played is the notice in the stage's place of the column.
 */
export function AudioStage({ item, tracks, stageRef, hintId, cues, final, onPress, notice }: {
  item: LibraryItem;
  tracks: readonly unknown[] | undefined;
  stageRef: RefObject<HTMLDivElement | null>;
  hintId: string;
  cues: readonly Cue[] | undefined;
  final: boolean;
  onPress: () => void;
  notice: ReactNode;
}) {
  const shown = useReaderShown();
  const status = useVideo((s) => s.status);
  const hasTrack = tracks !== undefined && tracks.length > 0;
  const on = useVideo((s) => s.trackId !== null && s.captionsOn && s.status === 'ready');
  const lines = useCueLines(cues, on);
  const [layout, setLayout] = useState({ lineSizePx: LINE_MIN_PX, tile: true });
  const slot = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = stageRef.current;
    if (!shown || !box) return;
    const measure = () => {
      if (box.clientHeight === 0) return;
      const next = audioStageLayout(box.clientHeight);
      setLayout((prev) => (prev.lineSizePx === next.lineSizePx && prev.tile === next.tile ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [shown, stageRef, final]);

  // A sentence longer than the place grows down into the free stage (the slot keeps its height: it is three lines of the layout's size). When its
  // last line would reach the bottom margin the glyphs step down toward the floor, one pixel at a time, to the largest size that fits. One that
  // still does not fit at the floor is not cut: the stage scrolls.
  const text = lines.join('\n');
  useLayoutEffect(() => {
    const el = slot.current;
    const box = stageRef.current;
    if (!el || !box) return;
    el.style.setProperty('--line-size', `${layout.lineSizePx}px`);
    const last = el.lastElementChild;
    if (!last || box.clientHeight === 0) return;
    // A stage left scrolled by the previous sentence would put the measured rectangles above the bottom margin they are compared with.
    box.scrollTop = 0;
    const limit = box.getBoundingClientRect().bottom - BOTTOM_MARGIN_PX;
    for (let size = Math.floor(layout.lineSizePx); last.getBoundingClientRect().bottom > limit && size > LINE_MIN_PX; ) {
      size = Math.max(LINE_MIN_PX, size - 1);
      el.style.setProperty('--line-size', `${size}px`);
    }
  }, [layout, text, hasTrack, stageRef]);

  return (
    <div
      ref={stageRef}
      className={cx('audio-stage', status === 'opening' && 'is-opening')}
      data-testid="audio-stage"
      {...(final ? {} : { role: 'region', tabIndex: 0, 'aria-label': item.title, 'aria-describedby': hintId, 'data-pane-landing': '' })}
      aria-busy={status === 'opening' || undefined}
      onClick={onPress}
    >
      {final ? (
        <div className="stage-center">{notice}</div>
      ) : tracks === undefined ? null : (
        <div className="audio-col">
          {layout.tile && (
            <div className="audio-tile" data-testid="audio-tile" aria-hidden="true">
              <Icon icon={AudioLines} size="xl" />
            </div>
          )}
          <div className="audio-title" data-testid="audio-title">
            {item.title}
          </div>
          {hasTrack && (
            <div ref={slot} className="audio-lines" data-testid="audio-line" aria-live="off" style={{ '--slot-line': `${layout.lineSizePx}px` } as CSSProperties}>
              {lines.map((line, i) => (
                <div key={i} className="audio-line">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {!final && (
        <span id={hintId} className="visually-hidden">
          {t.video.stageHint}
        </span>
      )}
    </div>
  );
}
