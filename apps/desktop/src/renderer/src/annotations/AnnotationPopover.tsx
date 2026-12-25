import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Trash2 } from 'lucide-react';
import { ANNOTATION_LIMITS, TAG_COLORS, type AnnotationColor, type AnnotationRecord } from '@learn/domain';
import { useStore } from 'zustand';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { isComposingKey } from '../ui/ime';
import { useAnnotate, useReader, useReaderScope, useReaderShown } from '../viewers/readerScope';
import { closePopover } from './annotateTab';
import { annotationsStore } from './annotationStore';
import { closeText, editText } from './popoverText';
import { popoverRefresh } from './popoverRefresh';
import { popoverPlace, textMarkBox } from './popoverPlace';
import { deleteSelected } from './selectedActions';

const COUNT_FROM = 3_800;
/** The field grows to 8 lines of 20 and 12 of padding (the mockup's 172) and scrolls past that. */
const MAX_FIELD_PX = 172;
/** Counts the openings of any pop-over: the text typed in one opening is one undo step (key `pop:<id>:<opening>`). */
let openings = 0;

const textOf = (rec: AnnotationRecord): string => (rec.type === 'highlight' || rec.type === 'underline' ? rec.body.comment : rec.type === 'note' ? rec.body.text : '');

/**
 * The pop-over of the annotation the tab has open (spec 6.5, `annotate.popover`): eight colours, a note field (not for a pen stroke), the count past 3,800
 * characters and 필기 삭제. It stands on the stage under the annotation's screen box (over it when there is no room), follows a scroll or a zoom, and closes
 * once the annotation has left the view. It never takes the focus by itself (a point note, N and 노트 편집 ask the note field for it); Tab reaches it from
 * the stage, and a press outside it, esc and ⌘↩ close it.
 */
export function AnnotationPopover({ stageRef, itemId }: { stageRef: RefObject<HTMLElement | null>; itemId: string }) {
  const scope = useReaderScope();
  const shown = useReaderShown();
  const id = useAnnotate((s) => s.popover);
  const selected = useAnnotate((s) => s.selected);
  const draft = useAnnotate((s) => s.draft);
  const stored = useStore(annotationsStore, (s) => (id === null ? undefined : s.items[itemId]?.records.get(id)));
  const rec = id === null ? null : (stored ?? (draft?.id === id ? draft : null));
  const closes = id !== null && (!shown || rec === null || selected !== id);
  // Another tab shown: the choice is let go and the pop-over with it (spec 6.5).
  useEffect(() => {
    if (!shown) scope.annotate.getState().patch({ selected: null, popover: null, popoverFocus: false });
  }, [shown, scope]);
  // An annotation that is gone, or another one selected: the pop-over only closes.
  useEffect(() => {
    if (closes && shown) closePopover(scope.annotate);
  }, [closes, shown, scope]);
  if (rec === null || closes) return null;
  return <PopoverBody key={rec.id} rec={rec} saved={stored !== undefined} stageRef={stageRef} itemId={itemId} />;
}

function PopoverBody({ rec, saved, stageRef, itemId }: { rec: AnnotationRecord; saved: boolean; stageRef: RefObject<HTMLElement | null>; itemId: string }) {
  const scope = useReaderScope();
  const handle = useReader((s) => s.handle);
  const wantsFocus = useAnnotate((s) => s.popoverFocus);
  const ref = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; flipped: boolean } | null>(null);
  const [openNo] = useState(() => (openings += 1));
  const [text, setText] = useState(() => textOf(rec));
  /** The text in the field, and the text last handed to the store: a composition in flight is the first without being the second. */
  const latest = useRef(text);
  const sent = useRef(text);
  /** The store's text when this pop-over last looked, and the newer text a typist was told about instead of being given it. */
  const known = useRef(text);
  const [newer, setNewer] = useState<string | null>(null);
  const id = rec.id;
  const hasField = rec.type !== 'ink';

  /** The annotation as it is now (the store's, or the draft), and what the text functions need of it. */
  const ctx = (value: string) => {
    const now = annotationsStore.getState();
    const record = now.items[itemId]?.records.get(id) ?? scope.annotate.getState().draft ?? rec;
    return { store: now, tab: scope.annotate, itemId, rec: record, say: scope.say.current, saved: now.items[itemId]?.records.has(id) === true, openNo, text: value };
  };
  const finish = useRef(() => {});
  finish.current = () => {
    // What is still being composed when the pop-over closes is kept: it is what the field shows.
    if (latest.current !== sent.current) save(latest.current);
    closeText(ctx(latest.current));
  };
  const save = (value: string) => {
    sent.current = value;
    editText(ctx(value));
  };
  // The close of any kind (esc, a press outside, another selection, the tab going) takes the pop-over off the screen and ends here.
  // Whatever closes it (esc through the keymap, ⌘↩, 필기 삭제, a colour pick that unmounts nothing): the focus it held goes back to the stage, not to the document.
  useLayoutEffect(
    () => () => {
      if (ref.current?.contains(document.activeElement)) stageRef.current?.focus({ preventScroll: true });
    },
    [stageRef],
  );
  // (Deferred by a microtask: development's strict mode unmounts and mounts an effect at once, which is no close.)
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      queueMicrotask(() => {
        if (!alive.current) finish.current();
      });
    };
  }, []);

  // The record's text changed under the open pop-over (an undo, another window's save): the field takes it, or while someone types the newer text is offered (Task 13).
  const storedText = textOf(rec);
  useEffect(() => {
    const move = popoverRefresh({ field: latest.current, sent: sent.current, known: known.current, focused: field.current !== null && document.activeElement === field.current, stored: storedText });
    known.current = storedText;
    if (move.kind === 'adopt') {
      latest.current = move.text;
      sent.current = move.text;
      setText(move.text);
      setNewer(null);
    } else if (move.kind === 'notice') setNewer(move.text);
    else if (storedText === latest.current) setNewer(null);
  }, [storedText]);

  // The place: under the annotation's box, in the stage's own coordinates. Elements not found (the page is being drawn again) hide it; a box outside the stage closes it.
  const place = useCallback(() => {
    const stage = stageRef.current;
    const el = ref.current;
    if (!stage || !el) return;
    const parts = [...stage.querySelectorAll<Element>(`[data-annot-id="${CSS.escape(id)}"]`)];
    const rects = parts.filter((n) => !n.classList.contains('annot-ring') && !n.classList.contains('annot-tail')).map((n) => n.getBoundingClientRect());
    const ringRects = parts.filter((n) => n.classList.contains('annot-ring')).map((n) => n.getBoundingClientRect());
    if (rects.length === 0) return setPos(null);
    // The room is the scroll port (the pages' own box without its scroll bars), not the stage: a classic scroll bar is the stage's edge, not the pop-over's room.
    const port = stage.querySelector<HTMLElement>('.pdf-scroll') ?? stage;
    const at = port.getBoundingClientRect();
    const [ox, oy] = [at.left + port.clientLeft, at.top + port.clientTop];
    const origin = stage.getBoundingClientRect();
    const [sx, sy] = [ox - (origin.left + stage.clientLeft), oy - (origin.top + stage.clientTop)];
    const box = {
      left: Math.min(...rects.map((r) => r.left)) - ox, top: Math.min(...rects.map((r) => r.top)) - oy,
      right: Math.max(...rects.map((r) => r.right)) - ox, bottom: Math.max(...rects.map((r) => r.bottom)) - oy,
    };
    const type = (scope.annotate.getState().draft?.id === id ? scope.annotate.getState().draft : annotationsStore.getState().items[itemId]?.records.get(id))?.type;
    // A mark of text: the pop-over keeps its gap from the ring's outer edge, the ring's box in the same coordinates (popoverPlace.textMarkBox).
    const text = type === 'highlight' || type === 'underline' ? textMarkBox(box, ringRects.map((r) => ({ left: r.left - ox, top: r.top - oy, right: r.right - ox, bottom: r.bottom - oy }))) : null;
    const spot0 = popoverPlace(text?.box ?? box, { width: port.clientWidth, height: port.clientHeight }, { width: 280, height: el.offsetHeight }, text?.gap);
    const spot = spot0 === null ? null : { ...spot0, left: spot0.left + sx, top: spot0.top + sy };
    if (spot === null) return closePopover(scope.annotate);
    setPos((p) => (p && Math.abs(p.left - spot.left) < 0.5 && Math.abs(p.top - spot.top) < 0.5 && p.flipped === spot.flipped ? p : spot));
  }, [stageRef, id, scope, itemId]);
  useLayoutEffect(() => place());
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const el = ref.current;
    if (!stage || !el) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const bus = handle?.eventBus();
    const events = ['scalechanging', 'rotationchanging', 'pagerendered', 'updateviewarea'] as const;
    for (const e of events) bus?.on(e, later);
    stage.addEventListener('scroll', later, true);
    window.addEventListener('resize', later);
    const observer = new ResizeObserver(later);
    observer.observe(el);
    observer.observe(stage);
    // The layer is drawn again when this item's annotations change: the box is read again after it. Only this item's records count
    // (another tab's long stroke saving every 500 ms is no reason to place this one again).
    const stop = annotationsStore.subscribe((s, prev) => {
      if (s.items[itemId]?.records !== prev.items[itemId]?.records) later();
    });
    return () => {
      cancelAnimationFrame(frame);
      for (const e of events) bus?.off(e, later);
      stage.removeEventListener('scroll', later, true);
      window.removeEventListener('resize', later);
      observer.disconnect();
      stop();
    };
  }, [stageRef, handle, place, itemId]);

  // A press outside the pop-over closes it (the page's own press goes on to do what it does).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closePopover(scope.annotate);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [scope]);

  // The field grows with its text, one to eight lines.
  useLayoutEffect(() => {
    const f = field.current;
    if (!f) return;
    f.style.height = 'auto';
    f.style.height = `${Math.min(f.scrollHeight, MAX_FIELD_PX)}px`;
  }, [text]);
  // Asked to take the focus (a point note, N, 노트 편집): once, at the end of the text.
  useLayoutEffect(() => {
    if (!wantsFocus || !field.current) return;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(field.current.value.length, field.current.value.length);
    scope.annotate.getState().patch({ popoverFocus: false });
  }, [wantsFocus, scope]);

  const close = () => {
    closePopover(scope.annotate);
    stageRef.current?.focus({ preventScroll: true });
  };
  // esc and ⌘↩ close it from anywhere inside it (a dot, the field, the button); a composition's keys are the IME's.
  const onRootKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  const chooseColor = (color: AnnotationColor) => {
    if (color === rec.color) return;
    const now = annotationsStore.getState();
    if (now.items[itemId]?.records.has(id)) now.act(itemId, [{ kind: 'update', id, color }], { when: 'now', undo: true });
    else {
      const draft = scope.annotate.getState().draft;
      if (draft?.id === id) scope.annotate.getState().patch({ draft: { ...draft, color } });
    }
  };
  const onDotKey = (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = (((rec.color - 1 + step + 8) % 8) + 1) as AnnotationColor;
    chooseColor(next);
    ref.current?.querySelector<HTMLElement>(`[data-c="${next}"]`)?.focus();
  };

  const over = text.length >= COUNT_FROM;
  const placeholder = rec.type === 'note' ? t.annotations.popover.placeholder.note : t.annotations.popover.placeholder.mark;
  return (
    <div
      ref={ref}
      className="annot-pop"
      role="dialog"
      aria-label={t.annotations.popover.labels[rec.type as keyof typeof t.annotations.popover.labels] ?? t.annotations.popover.label}
      data-testid="annot-pop"
      data-annot-for={id}
      data-flipped={pos?.flipped ? '' : undefined}
      onKeyDown={onRootKey}
      data-placed={pos ? '' : undefined}
      style={{ left: pos?.left, top: pos?.top }}
    >
      <div className="cdots" role="radiogroup" aria-label={t.annotations.popover.colors} onKeyDown={onDotKey}>
        {TAG_COLORS.map((c, i) => {
          const n = (i + 1) as AnnotationColor;
          return (
            <button
              key={n}
              type="button"
              className={n === rec.color ? 'cdot is-on' : 'cdot'}
              role="radio"
              aria-checked={n === rec.color}
              aria-label={c.label}
              tabIndex={n === rec.color ? 0 : -1}
              data-c={n}
              data-testid={`annot-pop-color-${n}`}
              style={{ '--c': `var(--tag-${n})` } as React.CSSProperties}
              onClick={() => chooseColor(n)}
            />
          );
        })}
      </div>
      {hasField && (
        <textarea
          ref={field}
          className="pop-note"
          aria-label={t.annotations.popover.noteField}
          placeholder={placeholder}
          maxLength={ANNOTATION_LIMITS.textChars}
          rows={1}
          value={text}
          data-testid="annot-pop-note"
          onChange={(e) => {
            latest.current = e.target.value;
            setText(e.target.value);
            // A syllable being composed is not text yet: it is saved when the composition ends.
            if (!(e.nativeEvent as InputEvent).isComposing) save(e.target.value);
          }}
          onCompositionEnd={(e) => {
            latest.current = e.currentTarget.value;
            save(e.currentTarget.value);
          }}
        />
      )}
      {newer !== null && (
        <div className="pop-newer" role="status" data-testid="annot-pop-newer">
          <span className="pop-newer-label">{t.annotations.popover.newer}</span>
          <span className="pop-newer-text" data-testid="annot-pop-newer-text">{newer}</span>
          <Button
            variant="plain-accent"
            size="small"
            testId="annot-pop-newer-take"
            onPress={() => {
              // The store has this text already: it becomes the field's, with nothing to send.
              latest.current = newer;
              sent.current = newer;
              setText(newer);
              setNewer(null);
              field.current?.focus({ preventScroll: true });
            }}
          >
            {t.annotations.popover.takeNewer}
          </Button>
        </div>
      )}
      <div className="pop-foot">
        {over && (
          <span className="pop-count is-near" data-testid="annot-pop-count">
            {t.annotations.popover.count(text.length, ANNOTATION_LIMITS.textChars)}
          </span>
        )}
        <span className="spacer" />
        <Button variant="plain-danger" size="small" icon={Trash2} testId="annot-pop-delete" onPress={() => deleteSelected(itemId, scope.annotate, annotationsStore.getState())}>
          {t.annotations.popover.delete}
        </Button>
      </div>
    </div>
  );
}
