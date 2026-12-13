import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { MessageSquarePlus, Pencil } from 'lucide-react';
import { mergeProps, useFocusRing, useHover } from 'react-aria';
import { Button as AriaButton, MenuTrigger, Popover } from 'react-aria-components';
import { ANNOTATION_LIMITS, TAG_COLORS, acceleratorLabel, commandById, commandMention, type AnnotationColor, type CardRecord } from '@learn/domain';
import { api, unwrap } from '../../api';
import { annotationsStore, useItemAnnotations } from '../../annotations/annotationStore';
import { useCardFolds } from '../../annotations/cardFolds';
import { MemoCardRow, pressCardRow } from '../../annotations/CardRow';
import { deleteCard } from '../../annotations/selectedActions';
import { useCommands } from '../../commands/CommandProvider';
import { runPicked } from '../../commands/registry';
import { t } from '../../strings';
import { Button, IconButton } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { currentPlatform } from '../../ui/platform';
import { isComposingKey } from '../../ui/ime';
import { isContextMenuKey, isKeyMenuEcho, menuPointFor } from '../../ui/contextMenuKey';
import { MenuList } from '../../ui/MenuButton';
import { PaneEmpty } from '../../ui/PaneEmpty';
import { RowTip, useRowTip } from '../../ui/RowTip';
import { Tooltip } from '../../ui/Tooltip';
import { showToast } from '../../ui/toasts';
import { colorEntries } from '../pdf/annotationToolDefs';
import { useAnnotate, useReaderScope } from '../readerScope';
import { memoLines, pressPlan, timedRecords, type MemoLine } from './memoRows';
import { FrameThumb } from './FrameThumb';
import { closeCard, closeMemo, revertCard, revertMemo, typeCard, typeMemo } from './memoText';
import { patchMemos, useVideo } from './videoStore';

const words = t.annotations.memos;
const memoCommand = commandById('video.addMemo');
const NO_CARDS: readonly CardRecord[] = [];
let openCounter = 0;

/** A frame of the page after a state change: the sidebar may still be folding open (inert), so the focus is tried for a few frames. */
function focusSoon(find: () => HTMLElement | null): void {
  let tries = 0;
  const take = () => {
    const el = find();
    if (el && el.closest('[inert]') === null) el.focus({ preventScroll: false });
    else if (tries++ < 20) requestAnimationFrame(take);
  };
  take();
}

/**
 * The video's and the audio's 시간 메모 pane (spec 9.4): a count line, then the memos by the time they stand on, the draft of a new one at its own place. A press or ↩ on a
 * row goes to its time and leaves the playing as it is; the words are changed in place (↩ ends, ⇧↩ breaks a line, esc goes back); the dot is the memo's colour; ⌫ deletes;
 * the menu key and a right click open the annotation menu. The list is a list with one roving Tab stop (a listbox's keys; a row holds two buttons, which an option may not).
 * The recording's check questions (spec 13.8) stand among the memos by their time, their answers folded (the fold's button, or Space on the row); a press
 * stands the video still at the question's time, and "메모 N개" leaves them out. A memo saved from a tutor proposal says so, as the 필기 pane's row does
 * (§19 B3): its description, and the app's tooltip under its row ("튜터 제안에서 저장한 노트").
 */
export function MemosPane() {
  const scope = useReaderScope();
  const store = scope.video;
  const itemId = scope.id;
  const { env, run } = useCommands();
  const loaded = useItemAnnotations(itemId, (s) => s?.loaded === true);
  const records = useItemAnnotations(itemId, (s) => s?.records);
  const cards = useItemAnnotations(itemId, (s) => s?.cards) ?? NO_CARDS;
  const draft = useVideo((s) => s.memos.draft);
  const editing = useVideo((s) => s.memos.editing);
  const durationMs = useVideo((s) => s.durationMs);
  const flash = useVideo((s) => s.memos.flash);
  const selected = useStoreSelected(scope);
  const list = useMemo(() => (records ? [...records.values()] : []), [records]);
  const total = useMemo(() => timedRecords(list).length, [list]);
  const lines = useMemo(() => memoLines(list, draft, durationMs, cards), [list, draft, durationMs, cards]);
  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c] as const)), [cards]);
  // The check questions whose answers are open; a fold — its button, or Space on the row — is said by the reader's polite region (as in the 필기 pane).
  const { openCards, foldCard } = useCardFolds(scope, cardById);
  // A memo saved from a tutor proposal has that as its tooltip, under its row (the 필기 pane's RowTip), by its id.
  const { tip, rest, hide: hideTip } = useRowTip<string>((a, b) => a === b);
  const keyOf = (l: MemoLine): string => (l.kind === 'draft' ? draft!.id : l.id);
  const [cursor, setCursor] = useState<string | null>(null);
  const drawingId = useAnnotate((s) => s.frameDrawing);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = lines.filter((l) => l.kind !== 'draft') as Array<Extract<MemoLine, { id: string }>>;
  const stopId = rows.some((r) => r.id === cursor) ? cursor : (rows[0]?.id ?? null);
  const rowEl = (id: string) => listRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`) ?? null;

  // An undone or redone memo comes into view (the row rings, flashMemo).
  useEffect(() => {
    if (flash !== null) rowEl(flash)?.scrollIntoView({ block: 'nearest' });
  }, [flash]);
  // A card just made is drawn on: its row comes into view (spec 10.2).
  useEffect(() => {
    if (drawingId !== null) rowEl(drawingId)?.scrollIntoView({ block: 'nearest' });
  }, [drawingId, lines.length]);
  const press = (id: string, atMs: number, kind: 'memo' | 'frame' | 'card' = 'memo') => {
    hideTip();
    setCursor(id);
    if (kind === 'card') {
      const card = cardById.get(id);
      if (card) pressCardRow(scope, card);
      return;
    }
    const plan = pressPlan(kind, id, scope.annotate.getState().frameDrawing);
    if (plan.select) scope.annotate.getState().patch({ selected: id });
    const handle = store.getState().handle;
    // A card stands still on its time (spec 10.4): the picture it was drawn on is under its strokes. A memo leaves the playing as it is.
    if (plan.pause) handle?.pause();
    if (plan.seek) handle?.seekTo(atMs);
  };
  const moveTo = (index: number) => {
    const to = rows[Math.max(0, Math.min(rows.length - 1, index))];
    if (!to) return;
    setCursor(to.id);
    focusSoon(() => rowEl(to.id));
  };
  const remove = (id: string) => {
    const at = rows.findIndex((r) => r.id === id);
    const next = rows[at + 1] ?? rows[at - 1];
    if (cardById.has(id)) deleteCard(itemId, scope.annotate, annotationsStore.getState(), id);
    else annotationsStore.getState().act(itemId, [{ kind: 'delete', id }], { when: 'now', undo: true });
    if (scope.annotate.getState().selected === id) scope.annotate.getState().patch({ selected: null, popover: null, popoverFocus: false });
    if (next) {
      setCursor(next.id);
      focusSoon(() => rowEl(next.id));
    }
  };
  const menuOpenedAt = useRef<number | null>(null);
  const openMenu = async (row: Extract<MemoLine, { id: string }>, at: { x: number; y: number }) => {
    hideTip();
    if (scope.annotate.getState().frameDrawing !== row.id) scope.annotate.getState().patch({ selected: row.id });
    setCursor(row.id);
    // A check question has no colour: its menu is 필기 삭제 alone.
    const asked = row.kind === 'card' ? { color: null, type: 'card' as const } : { color: row.color, type: row.kind };
    try {
      const picked = await unwrap(api().ui.showContextMenu({ kind: 'annotation', annotationId: row.id, ...asked, x: at.x, y: at.y }));
      if (picked) runPicked(picked, env, {});
    } catch (e) {
      showToast({ kind: 'error', title: t.toast.actionFailed, body: (e as Error).message, testId: 'action-error' });
    }
  };
  const rowOf = useCallback(
    (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>('[data-row-id]') : null;
      return (el && rows.find((r) => r.id === el.dataset['rowId'])) || null;
    },
    [rows],
  );
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposingKey(e)) return;
    const row = rowOf(e.target);
    if (!row || e.target !== rowEl(row.id)) return;
    const at = rows.indexOf(row);
    if (isContextMenuKey(e)) {
      e.preventDefault();
      menuOpenedAt.current = performance.now();
      void openMenu(row, menuPointFor(e.target as HTMLElement));
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowDown') moveTo(at + 1);
    else if (e.key === 'ArrowUp') moveTo(at - 1);
    else if (e.key === 'Home') moveTo(0);
    else if (e.key === 'End') moveTo(rows.length - 1);
    else if (e.key === 'Enter') press(row.id, row.atMs, row.kind);
    else if (e.key === 'Backspace' || e.key === 'Delete') remove(row.id);
    // A check question's answer folds with Space too (as in the 필기 pane), beside its button.
    else if (e.key === ' ' && row.kind === 'card') foldCard(row.id, !openCards.has(row.id));
    else return;
    e.preventDefault();
  };

  if (!loaded) return <div className="memos-pane memos-wait" data-testid="memos-wait" />;
  if (lines.length === 0) {
    return (
      <div className="memos-pane" data-testid="memos-pane">
        <PaneEmpty
          icon={MessageSquarePlus}
          title={words.emptyTitle}
          top
          testId="memos-empty"
          action={
            <Tooltip label={memoCommand.label} accelerator={memoCommand.accelerator}>
              <Button icon={MessageSquarePlus} testId="memos-add" onPress={() => run('video.addMemo')}>
                {commandMention(memoCommand, currentPlatform())}
              </Button>
            </Tooltip>
          }
        >
          {words.emptyText(acceleratorLabel(memoCommand.accelerator!, currentPlatform()))}
        </PaneEmpty>
      </div>
    );
  }
  return (
    <div className="memos-pane" data-testid="memos-pane">
      <div className="memos-count" data-testid="memos-count" data-total={total}>
        {words.count(total)}
      </div>
      <div
        ref={listRef}
        className="memo-list"
        // A list, not a listbox: a row holds two buttons (the colour and 메모 편집), which a listbox's option may not hold (axe nested-interactive).
        role="list"
        aria-label={words.list}
        data-testid="memo-list"
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const row = rowOf(e.target);
          if (row && row.id !== cursor) setCursor(row.id);
        }}
        onClick={(e) => {
          const row = rowOf(e.target);
          if (!row || (e.target instanceof Element && e.target.closest('button, textarea'))) return;
          press(row.id, row.atMs, row.kind);
          // A press on the words changes them in place (spec 9.4); a check question's are not changed once saved (spec 13.8).
          if (row.kind !== 'card' && e.target instanceof Element && e.target.closest('.mr-text')) {
            patchMemos(store, { editing: row.id });
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (isKeyMenuEcho(performance.now(), menuOpenedAt.current)) return;
          const row = rowOf(e.target);
          if (row) void openMenu(row, { x: e.clientX, y: e.clientY });
        }}
      >
        {lines.map((line) => {
          const id = keyOf(line);
          if (line.kind === 'card') {
            const card = cardById.get(line.id)!;
            return (
              <MemoCardRow
                key={id}
                card={card}
                atMs={line.atMs}
                clock={line.clock}
                stop={id === stopId}
                selected={selected === id}
                flashing={flash === id}
                open={openCards.has(id)}
                onOpenChange={(open) => foldCard(id, open)}
              />
            );
          }
          const field = line.kind === 'draft' || editing === id || draft?.id === id;
          return (
            <MemoRow
              key={id}
              line={line}
              id={id}
              field={field}
              stop={id === stopId}
              flash={flash === id}
              selected={selected === id}
              color={line.kind === 'draft' ? (draft?.color ?? 1) : line.color}
              itemId={itemId}
              origin={line.kind !== 'draft' && line.originMessageId !== null ? t.annotations.pane.fromTutor : null}
              onColor={(c) => setRowColor(id, line, c)}
              onRest={(el, delayMs) => rest(id, el, delayMs)}
              onEdit={hideTip}
            />
          );
        })}
      </div>
      {tip !== null && tipFor(tip.of) && <RowTip row={tip.el} text={t.annotations.pane.fromTutor} place="below" testId="memos-row-tip" />}
    </div>
  );

  /** Whether the row the tooltip rests on still says where it came from (a row being written says nothing: its field has the focus). */
  function tipFor(id: string): boolean {
    const line = rows.find((r) => r.id === id);
    return line !== undefined && line.kind !== 'card' && line.originMessageId !== null && editing !== id;
  }

  function setRowColor(id: string, line: Exclude<MemoLine, { kind: 'card' }>, color: AnnotationColor): void {
    if (line.kind === 'draft' || draft?.id === id) patchMemos(store, { draft: draft && { ...draft, color } });
    else annotationsStore.getState().act(itemId, [{ kind: 'update', id, color }], { when: 'now', undo: true });
    // The colour menu took the focus from the field: it goes back, so the draft is not ended by the blur.
    focusSoon(() => listRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"] textarea`) ?? null);
  }
}

/** The tab's selected annotation (the annotation menu acts on it). */
function useStoreSelected(scope: ReturnType<typeof useReaderScope>): string | null {
  const [selected, set] = useState(scope.annotate.getState().selected);
  useEffect(() => {
    set(scope.annotate.getState().selected);
    return scope.annotate.subscribe((s) => set(s.selected));
  }, [scope]);
  return selected;
}

interface RowProps {
  line: Exclude<MemoLine, { kind: 'card' }>;
  id: string;
  field: boolean;
  stop: boolean;
  flash: boolean;
  selected: boolean;
  color: AnnotationColor;
  itemId: string;
  /** Where the memo came from when it is not the reader's own (a tutor proposal's): the row's description and tooltip. */
  origin: string | null;
  onColor(c: AnnotationColor): void;
  /** The pointer or the keyboard's cursor came to rest on the row (`el`), or left it (null): the tooltip's rest (useRowTip). */
  onRest(el: HTMLElement | null, delayMs?: number): void;
  /** 메모 편집 pressed: the tooltip goes. */
  onEdit(): void;
}

/**
 * A memo's row; `origin` says where it came from when it is not the reader's own (a tutor proposal's note): the row's description, and its tooltip
 * under the row (the 필기 pane's — §19 B3) after the 600 ms rest of a hover, at once when the keyboard's cursor lands on it. A row being written has none.
 */
function MemoRow({ line, id, field, stop, flash, selected, color: rowColor, itemId, origin, onColor, onRest, onEdit }: RowProps) {
  const scope = useReaderScope();
  const text = line.kind === 'draft' ? '' : line.text;
  const drawn = useAnnotate((st) => st.frameDrawing === id);
  const own = useRef<HTMLDivElement>(null);
  const tipped = origin !== null && !field;
  const { focusProps, isFocusVisible } = useFocusRing();
  const { hoverProps } = useHover({ isDisabled: !tipped, onHoverStart: () => onRest(own.current), onHoverEnd: () => onRest(null) });
  const tipOnFocus = isFocusVisible && tipped;
  useEffect(() => {
    if (!tipOnFocus) return;
    onRest(own.current, 0);
    return () => onRest(null);
    // The row's rest starts when the cursor lands on it; a new callback for the same row restarts nothing.
  }, [tipOnFocus]);
  // The card being drawn on is not selected by a press on its row (its dot, its pencil, its words): a selection would add a step to esc, which is tool, then drawing.
  const select = () => {
    if (scope.annotate.getState().frameDrawing !== id) scope.annotate.getState().patch({ selected: id });
  };
  const edit = () => {
    onEdit();
    select();
    patchMemos(scope.video, { editing: id });
    focusSoon(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"] textarea`));
  };
  return (
    <div
      {...mergeProps(focusProps, hoverProps)}
      ref={own}
      role="listitem"
      aria-current={selected ? 'true' : undefined}
      aria-description={origin ?? undefined}
      tabIndex={stop && !field ? 0 : -1}
      className={cx('memo-row', line.kind === 'frame' && 'frame-row', drawn && 'is-drawn', field && 'is-field', line.kind === 'draft' && 'is-draft', selected && 'is-selected', flash && 'is-flash')}
      data-testid={line.kind === 'draft' ? 'memo-draft' : 'memo-row'}
      data-row-id={id}
      data-at={line.atMs}
      data-color={rowColor}
      data-kind={line.kind}
      style={{ '--c': `var(--tag-${rowColor})` } as CSSProperties}
    >
      {line.kind !== 'draft' ? (
        <span className="mr-time">
          <span className="num">{line.clock}</span>
          <MemoColor color={rowColor} onPick={onColor} tab={stop || field} onPress={select} />
        </span>
      ) : (
        <span className="mr-time is-draft">
          <span className="num" />
          <MemoColor color={rowColor} onPick={onColor} tab onPress={select} />
        </span>
      )}
      {line.kind === 'frame' ? (
        <div className="fr-body">
          <span className="mr-tail">
            <span>{t.annotations.memos.frameTail}</span>
          </span>
          <FrameThumb id={id} clock={line.clock} size={line.size} strokes={line.strokes} />
          {field ? <MemoField key="field" id={id} itemId={itemId} initial={text} clock={line.clock} fromDraft={false} card /> : <div className={cx('mr-text', text === '' && 'is-placeholder')} data-testid="memo-text">{text === '' ? t.annotations.frame.placeholder : text}</div>}
        </div>
      ) : field ? (
        <MemoField key="field" id={id} itemId={itemId} initial={text} clock={line.clock} fromDraft={line.kind === 'draft' || scope.video.getState().memos.draft?.id === id} />
      ) : (
        <div className="mr-text" data-testid="memo-text">{text}</div>
      )}
      {!field && line.kind !== 'draft' && (
        <span className="mr-edit">
          <IconButton icon={Pencil} label={words.editButton} size="small" excludeFromTabOrder={!stop} onPress={edit} testId="memo-edit" />
        </span>
      )}
    </div>
  );
}

/** The dot of a memo, and its eight colours (a web popup, spec 9.4). */
function MemoColor({ color, onPick, tab, onPress }: { color: AnnotationColor; onPick(c: AnnotationColor): void; tab: boolean; onPress(): void }) {
  const name = TAG_COLORS[color - 1]!.label;
  const [open, setOpen] = useState(false);
  return (
    <MenuTrigger
      isOpen={open}
      onOpenChange={(o) => {
        setOpen(o);
        // The row whose dot is pressed is the selected one, as a press on its words makes it (the fill and the annotation menu agree).
        if (o) onPress();
      }}
    >
      <Tooltip label={words.colorButton}>
        <AriaButton className="mr-dot" excludeFromTabOrder={!tab} aria-label={`${words.colorButton}, ${name}`} data-testid="memo-color" data-color={color} />
      </Tooltip>
      <Popover className="menu-popover memo-color-menu" placement="bottom start" offset={4}>
        <MenuList
          entries={[{ header: words.colorButton, items: colorEntries(color) }]}
          onAction={(id) => onPick(Number(id.split(':')[1]) as AnnotationColor)}
          aria-label={words.colorButton}
          testId="memo-color-list"
        />
      </Popover>
    </MenuTrigger>
  );
}

/** The words of a memo being written or changed (spec 9.3, 9.4): the draft rule of the notes, 500 ms saving, one undo step until it ends. */
function MemoField({ id, itemId, initial, clock, fromDraft, card = false }: { id: string; itemId: string; initial: string; clock: string; fromDraft: boolean; card?: boolean }) {
  const scope = useReaderScope();
  const store = scope.video;
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  const [openNo] = useState(() => ++openCounter);
  const original = useRef(fromDraft ? null : initial);
  const done = useRef(false);
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    focusSoon(() => ref.current);
    // A focus taken (a click on the words, ⇧⌘M) lands the caret at the end.
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const saved = () => annotationsStore.getState().items[itemId]?.records.has(id) === true;
  /** A card's body is whole: its words are written with the strokes it has now. */
  const strokesOf = () => {
    const r = annotationsStore.getState().items[itemId]?.records.get(id);
    return r?.type === 'frame' ? r.body.strokes : [];
  };
  const finish = (how: 'commit' | 'esc', refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    const acts = annotationsStore.getState();
    if (card) {
      if (how === 'esc' && original.current !== null) revertCard({ acts, itemId, id, openNo, original: original.current, strokes: strokesOf() });
      closeCard({ video: store, id });
    } else if (how === 'esc' && original.current !== null && saved()) {
      revertMemo({ acts, itemId, id, openNo, original: original.current });
      patchMemos(store, { editing: null });
    } else if (how === 'esc' && !saved()) {
      patchMemos(store, { draft: null, editing: null });
    } else closeMemo({ acts, video: store, itemId, id, saved: saved(), draft: false, openNo, text: textRef.current });
    // ↩ and esc hand the focus back to the row; a blur went to the control that was pressed and keeps it there.
    if (refocus) focusSoon(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`));
  };
  const onChange = (value: string) => {
    setText(value);
    if (card) {
      typeCard({ acts: annotationsStore.getState(), itemId, id, openNo, text: value, strokes: strokesOf() });
      return;
    }
    const wasSaved = saved();
    typeMemo({ acts: annotationsStore.getState(), video: store, itemId, id, saved: wasSaved, draft: store.getState().memos.draft?.id === id ? store.getState().memos.draft : null, openNo, text: value, now: new Date().toISOString() });
    // A draft that has become a memo is the selected row, so the fill and the annotation menu are for the row being written.
    if (!wasSaved && saved()) scope.annotate.getState().patch({ selected: id });
  };
  return (
    <textarea
      ref={ref}
      className="mr-edit-box"
      rows={1}
      value={text}
      placeholder={card ? t.annotations.frame.placeholder : words.draftPlaceholder(clock)}
      aria-label={fromDraft ? words.draftName : words.fieldName}
      maxLength={ANNOTATION_LIMITS.textChars}
      data-testid="memo-field"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (isComposingKey(e)) return;
        if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          finish('commit', true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish('esc', true);
        }
      }}
      onBlur={(e) => {
        // The colour menu of the row (a popup) and the row's own buttons keep the field open; anything else ends it.
        const to = e.relatedTarget;
        if (to instanceof Element && (to.closest('.menu-popover') || to.closest(`[data-row-id="${CSS.escape(id)}"]`))) return;
        finish('commit', false);
      }}
    />
  );
}
