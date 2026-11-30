import { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button as AriaButton, Focusable } from 'react-aria-components';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import type { AttachedFrame } from './tutorStore';

const { frame: words } = t.tutor;

/**
 * The video's frame attached to the next question, over the composer's text area (spec 9.8; approved mockup .attach.frame-chip): its
 * thumbnail (32 × 18, inset 2 in the 22 px chip), "지금 화면 · 18:20" and ×. The chip's tooltip says it goes with the question; × (화면 떼기)
 * is its one Tab stop, with the same sentence as its description. Both tooltips stand above the chip, ×'s ending at its right edge.
 * `held`: the question it goes with waits for another answer or is on its way — × is off until the composer is the reader's again.
 */
export function FrameChip({ frame, held = false, onRemove }: { frame: AttachedFrame; held?: boolean; onRemove(): void }) {
  const tip = words.tip(frame.clock);
  const described = useId();
  const chip = useRef<HTMLDivElement>(null);
  return (
    <div ref={chip} className={held ? 'tutor-attach tutor-frame-chip is-held' : 'tutor-attach tutor-frame-chip'} data-testid="frame-chip" data-at-ms={frame.atMs} data-clock={frame.clock} data-held={held ? '' : undefined}>
      <Tooltip label={tip} placement="top" anchorRef={chip}>
        <Focusable>
          {/* Not a Tab stop (the × is the chip's): focusable only for its tooltip; a press keeps the focus where it was. */}
          <span className="attach-label" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} data-testid="frame-chip-label">
            <img className="thumb" src={frame.url} alt="" draggable={false} data-testid="frame-chip-thumb" />
            <span className="ellipsis">{words.chip(frame.clock)}</span>
          </span>
        </Focusable>
      </Tooltip>
      <Tooltip label={words.remove} placement="top end" anchorRef={chip} isDisabled={held}>
        <AriaButton className="x" aria-label={words.remove} aria-describedby={described} isDisabled={held} onPress={onRemove} data-testid="frame-chip-remove">
          <Icon icon={X} size="xs" />
        </AriaButton>
      </Tooltip>
      <span id={described} hidden>
        {tip}
      </span>
    </div>
  );
}
