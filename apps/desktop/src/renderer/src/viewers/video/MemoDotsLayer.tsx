import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useItemAnnotations } from '../../annotations/annotationStore';
import { useReaderScope } from '../readerScope';
import { memoDots, type MemoDot } from './memoDots';
import { useVideo } from './videoStore';

/** The time the pointer rests on a dot before its tip shows (spec 9.5). */
export const MEMO_TIP_MS = 600;

export interface MemoTip {
  left: number;
  text: string;
}

/**
 * The scrubber's memo dots (spec 9.5): 8 px on the track's middle, one for each memo and card, the later over the earlier, the knob over them all. A press is a
 * row's press (the video goes to the time, the memo is the selected one). They are for the pointer: the keyboard's way to a memo is the pane, so a dot has no
 * Tab stop of its own. After 600 ms under the pointer the dot on top there tells its time and words (`onTip`).
 */
export function MemoDots({ enabled, onTip, onDot }: { enabled: boolean; onTip(tip: MemoTip | null): void; onDot(on: boolean): void }) {
  const scope = useReaderScope();
  const records = useItemAnnotations(scope.id, (s) => s?.records);
  const durationMs = useVideo((s) => s.durationMs);
  const dots = useMemo(() => memoDots(records ? [...records.values()] : [], durationMs), [records, durationMs]);
  const [hover, setHover] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  // A dot that goes while the pointer is on it takes its tip with it.
  useEffect(() => {
    if (hover !== null && !dots.some((d) => d.id === hover)) {
      setHover(null);
      clear();
      onDot(false);
      onTip(null);
    }
  }, [dots, hover, onTip, onDot]);
  if (dots.length === 0) return null;
  const enter = (d: MemoDot) => {
    clear();
    setHover(d.id);
    onDot(true);
    onTip(null);
    timer.current = setTimeout(() => onTip({ left: d.left, text: d.tip }), MEMO_TIP_MS);
  };
  const leave = (d: MemoDot) => {
    clear();
    setHover((h) => (h === d.id ? null : h));
    onDot(false);
    onTip(null);
  };
  const press = (d: MemoDot) => {
    scope.annotate.getState().patch({ selected: d.id });
    scope.video.getState().handle?.seekTo(d.atMs);
  };
  return (
    <span className="memo-marks" aria-hidden="true" data-testid="memo-dots">
      {dots.map((d) => (
        <span
          key={d.id}
          className={`memo-mark${hover === d.id ? ' is-hover' : ''}${d.kind === 'frame' ? ' is-frame' : ''}`}
          data-testid="memo-dot"
          data-id={d.id}
          data-color={d.color}
          data-at={d.atMs}
          style={{ left: `${d.left * 100}%`, '--c': `var(--tag-${d.color})`, pointerEvents: enabled ? 'auto' : 'none' } as CSSProperties}
          // The scrubber's own press would start a drag from here; a dot is its own press.
          onPointerDown={(e) => e.stopPropagation()}
          onPointerEnter={() => enter(d)}
          onPointerLeave={() => leave(d)}
          onClick={() => press(d)}
        />
      ))}
    </span>
  );
}
