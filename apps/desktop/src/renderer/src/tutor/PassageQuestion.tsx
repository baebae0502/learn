import { forwardRef, useEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { TUTOR_LIMITS } from '@learn/domain';
import { t } from '../strings';
import { isComposingKey } from '../ui/ime';
import type { BasketPassage } from './basketStore';
import { panelHead } from './passageText';

const words = t.tutor.passage;

/** From this many characters on the field says how many it has. */
const COUNT_FROM = 180;

/**
 * The question of one passage (spec 3.7), a panel over its chip: its head names the passage ("1 · 42쪽 구간에 묻기"), under it one line to
 * write in, 200 characters at most. ↩ saves and closes — never during a composition, whose ↩ is the IME's (T1a 8.11) — esc puts the
 * question back as it was and closes, and leaving the panel (a press outside it, the focus going elsewhere) saves and closes. Emptied, the
 * passage has no question. `onClose(focusChip)`: the chip's body takes the focus back when the panel closed by a key.
 */
export const PassageQuestion = forwardRef<HTMLDivElement, { n: number | null; passage: BasketPassage; durationMs: number; style?: React.CSSProperties; saveRef: MutableRefObject<(() => void) | null>; onSave(question: string | null): void; onClose(focusChip: boolean): void }>(
  function PassageQuestion({ n, passage, durationMs, style, saveRef, onSave, onClose }, ref) {
    const [value, setValue] = useState(passage.question ?? '');
    const input = useRef<HTMLInputElement>(null);
    const finished = useRef(false);
    useEffect(() => input.current?.focus(), []);
    /** Saves once and closes, whichever of ↩, the press outside and the focus leaving comes first. */
    const finish = (save: boolean, focusChip: boolean) => {
      if (finished.current) return;
      finished.current = true;
      if (save) onSave(value.trim() === '' ? null : value);
      onClose(focusChip);
    };
    // The chip that opened the panel saves and closes it when it is pressed again.
    saveRef.current = () => finish(true, false);
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (isComposingKey(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true, true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false, true);
      }
    };
    // A press outside the panel (the chip that opened it asks for its own toggle) saves and closes; the focus leaving does the same.
    const panel = useRef<HTMLDivElement | null>(null);
    const latest = useRef(finish);
    latest.current = finish;
    useEffect(() => {
      const onDown = (e: PointerEvent) => {
        const target = e.target as Element | null;
        if (target === null || panel.current?.contains(target) || target.closest(`[data-passage-id="${passage.id}"]`)) return;
        latest.current(true, false);
      };
      document.addEventListener('pointerdown', onDown, true);
      return () => document.removeEventListener('pointerdown', onDown, true);
    }, [passage.id]);
    // What maxLength counts: UTF-16 units.
    const count = value.length;
    return (
      <div
        ref={(el) => {
          panel.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref !== null) ref.current = el;
        }}
        className="passage-question"
        role="group"
        aria-label={panelHead(n, passage, durationMs)}
        data-testid="passage-question"
        style={style}
        onBlur={(e) => {
          const next = e.relatedTarget as Element | null;
          // The focus going to the chip that opened the panel is its press, which saves and closes by itself.
          if (!e.currentTarget.contains(next) && next?.closest(`[data-passage-id="${passage.id}"]`) == null) finish(true, false);
        }}
      >
        <span className="pq-head">{panelHead(n, passage, durationMs)}</span>
        <div className="pq-field">
          <input
            ref={input}
            className="pq-input"
            type="text"
            value={value}
            maxLength={TUTOR_LIMITS.passageQuestionChars}
            placeholder={words.placeholder[passage.kind]}
            aria-label={words.placeholder[passage.kind]}
            onChange={(e) => setValue(e.target.value.replace(/[\r\n]+/g, ' '))}
            onKeyDown={onKeyDown}
            data-testid="passage-question-input"
          />
          {count >= COUNT_FROM && (
            <span className="pq-count" data-testid="passage-question-count">
              {words.count(count, TUTOR_LIMITS.passageQuestionChars)}
            </span>
          )}
        </div>
      </div>
    );
  },
);
