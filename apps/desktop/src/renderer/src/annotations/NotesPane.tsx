import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Highlighter, PenLine, SearchX, StickyNote, Underline } from 'lucide-react';
import { mergeProps, useFocusRing, useHover } from 'react-aria';
import { useStore } from 'zustand';
import { TAG_COLORS, type AnnotationColor, type AnnotationType, type CardRecord } from '@learn/domain';
import { api, unwrap } from '../api';
import { runPicked } from '../commands/registry';
import { useCommands } from '../commands/CommandProvider';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { isComposingKey } from '../ui/ime';
import { Icon } from '../ui/Icon';
import { isContextMenuKey, isKeyMenuEcho, menuPointFor } from '../ui/contextMenuKey';
import { MENU_SEPARATOR, MenuButton, type MenuEntry } from '../ui/MenuButton';
import { PaneEmpty } from '../ui/PaneEmpty';
import { RowTip, useRowTip } from '../ui/RowTip';
import { showToast } from '../ui/toasts';
import { CITE_FLASH_MS } from '../viewers/pdf/readerStore';
import { useReader } from '../viewers/pdf/readerStore';
import { useReaderScope } from '../viewers/readerScope';
import { annotationsStore, useItemAnnotations } from './annotationStore';
import { CardRow, pressCardRow } from './CardRow';
import { countText, isFiltered, lineKey, NO_FILTER, paneLines, rowIds, rowOrigin, rowText, type PaneFilter, type PaneLine } from './notesPaneRows';
import { deleteCard, deleteIds } from './selectedActions';

const words = t.annotations.pane;
const KIND_ICON: Partial<Record<AnnotationType, typeof Highlighter>> = { highlight: Highlighter, underline: Underline, note: StickyNote, ink: PenLine };
/** The kinds of 필기 in the 종류 ▾ menu; 확인 문제 follows them past a separator while there are check questions (spec 8.2, mockup ③ `kind-open`). */
const KINDS: readonly PaneFilter['kind'][] = ['highlight', 'underline', 'note', 'ink'];
const NO_CARDS: readonly CardRecord[] = [];

/** A row's height before it is measured, and a page head's. */
const ROW_ESTIMATE = 48;
const HEAD_ESTIMATE = 28;
const OVERSCAN = 8;

type PlainRow = Extract<PaneLine, { kind: 'row' }>;
type CardLine = Extract<PaneLine, { kind: 'card' }>;
/** A line the cursor stops on (an annotation's row or a check question's), with its index among all the lines. */
type RowLine = (PlainRow | CardLine) & { index: number };
/** What the row's ⌫, menu and flash act on: its annotations, or its check question. */
const idsOf = (line: PlainRow | CardLine): readonly string[] => (line.kind === 'card' ? [line.id] : rowIds(line.row));

/**
 * The reader sidebar's 필기 pane (spec 8, ⌥⌘4): this PDF's annotations by page in reading order, a pen row for each page's strokes, a head with a
 * kind menu, the eight colours as filters and the count. A press or ↩ goes to the annotation; ⌫ deletes it (a pen row: every stroke, one step); the
 * menu key and a right click open the annotation menu. Virtualised; the cursor row is kept by its key while the list changes under it. The item's check
 * questions (spec 13.8) stand at the top of their pages, each with its answer folded (a press on the fold or Space opens it); they are no 필기, so the
 * count leaves them out, and the kind 확인 문제 shows them alone with their own count and the colour dots off.
 */
export function NotesPane() {
  const scope = useReaderScope();
  const itemId = scope.id;
  const loaded = useItemAnnotations(itemId, (s) => s?.loaded === true);
  const records = useItemAnnotations(itemId, (s) => s?.records);
  const cards = useItemAnnotations(itemId, (s) => s?.cards) ?? NO_CARDS;
  const filter = useStore(scope.annotate, (s) => s.paneFilter);
  const selected = useStore(scope.annotate, (s) => s.selected);
  const rowFlash = useStore(scope.annotate, (s) => s.rowFlash);
  const handle = useReader((s) => s.handle);
  const { env } = useCommands();
  const list = useMemo(() => (records ? [...records.values()] : []), [records]);
  const byId = useMemo(() => records ?? new Map<string, never>(), [records]);
  const { lines, shown, total, checks } = useMemo(() => paneLines(list, filter, cards), [list, filter, cards]);
  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c] as const)), [cards]);
  const setFilter = useCallback((next: Partial<PaneFilter>) => scope.annotate.getState().patch({ paneFilter: { ...scope.annotate.getState().paneFilter, ...next } }), [scope]);

  const rowLines = useMemo<RowLine[]>(() => lines.flatMap((l, index) => (l.kind === 'head' ? [] : [{ ...l, index }])), [lines]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [flashRow, setFlashRow] = useState<string | null>(null);
  const [hasFocus, setHasFocus] = useState(false);
  const [dot, setDot] = useState(0);
  // The check questions whose answers are open, by id: the rows come and go as the list scrolls, the fold stays.
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(() => new Set());
  const foldCard = (id: string, open: boolean) => {
    setOpenCards((now) => {
      const next = new Set(now);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
    // The reader's polite live region says what the fold did (the option's description changes without a word): the answer, or the action back.
    const card = cardById.get(id);
    if (card) scope.say.current?.(open ? t.annotations.card.answer(card.answer) : t.annotations.card.show);
  };
  // A row that says where its annotation came from (a tutor proposal's note) has that as its tooltip, under the row (mockup ③ `tip`), by its row key.
  const { tip, rest, hide: hideTip } = useRowTip<string>((a, b) => a === b);
  // Under the kind 확인 문제 the colour dots are off, and say why under their row (mockup ③ `kind-check`).
  const dotsTip = useRowTip<true>(() => true);
  const dotsOff = filter.kind === 'check';
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (flashTimer.current !== null) clearTimeout(flashTimer.current);
  }, []);

  // The cursor is kept by the row's key; a row that is gone leaves it at the place it had (the next row, or the last).
  const cursorAt = useRef(0);
  const stopIndex = (() => {
    const at = cursor === null ? -1 : rowLines.findIndex((r) => lineKey(r) === cursor);
    if (at >= 0) return at;
    return rowLines.length === 0 ? -1 : Math.min(cursorAt.current, rowLines.length - 1);
  })();
  const stop = stopIndex >= 0 ? rowLines[stopIndex]!.index : -1;
  useEffect(() => {
    if (stopIndex >= 0) cursorAt.current = stopIndex;
  }, [stopIndex]);

  const heads = useMemo(() => lines.flatMap((l, i) => (l.kind === 'head' ? [i] : [])), [lines]);
  const scroller = useRef<HTMLDivElement>(null);
  // The head of the page at the top of the view stays at the top (sticky); the cursor row is always drawn so it keeps the focus.
  const activeHead = useRef(-1);
  const rangeExtractor = useCallback(
    (range: Range) => {
      activeHead.current = heads.filter((h) => h <= range.startIndex).at(-1) ?? -1;
      const out = new Set(defaultRangeExtractor(range));
      if (activeHead.current >= 0) out.add(activeHead.current);
      if (stop >= 0 && stop < range.count) out.add(stop);
      return [...out].sort((a, b) => a - b);
    },
    [heads, stop],
  );
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (lines[i]?.kind === 'head' ? HEAD_ESTIMATE : ROW_ESTIMATE),
    overscan: OVERSCAN,
    rangeExtractor,
    // Rows are keyed by what they stand for, so a measured height follows its row when the list changes.
    getItemKey: (i) => {
      const l = lines[i];
      return l ? lineKey(l) : i;
    },
  });

  const wantFocus = useRef(false);
  const moveTo = (to: number, focus: boolean) => {
    const target = rowLines[Math.max(0, Math.min(rowLines.length - 1, to))];
    if (!target) return;
    setCursor(lineKey(target));
    virtualizer.scrollToIndex(target.index, { align: 'auto' });
    wantFocus.current = focus;
  };
  useEffect(() => {
    if (!wantFocus.current || cursor === null) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(cursor)}"]`);
    if (!el) return;
    wantFocus.current = false;
    el.focus({ preventScroll: true });
  });

  const flash = (key: string) => {
    setFlashRow(key);
    if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashRow(null), CITE_FLASH_MS);
  };
  const press = (line: RowLine) => {
    hideTip();
    setCursor(lineKey(line));
    if (line.kind === 'card') {
      const card = cardById.get(line.id);
      if (card) pressCardRow(scope, card);
    } else {
      const ids = rowIds(line.row);
      handle?.goToAnnotation(ids[0]!, ids.length > 1 ? ids : undefined);
    }
    flash(lineKey(line));
  };
  const remove = (line: RowLine) => {
    // The cursor goes to the row after (or before) the one that goes, as the list closes over it.
    const next = rowLines[stopIndex + 1] ?? rowLines[stopIndex - 1];
    if (line.kind === 'card') deleteCard(itemId, scope.annotate, annotationsStore.getState(), line.id);
    else deleteIds(itemId, scope.annotate, annotationsStore.getState(), rowIds(line.row));
    if (next) {
      setCursor(lineKey(next));
      wantFocus.current = true;
    }
  };
  // A jump to a check question's row (spec 13.8): once its row is in the list, the cursor goes to it, it comes into view and flashes. A filter that hides
  // it is let go first; a row not there yet (the records still being read) is waited for.
  useEffect(() => {
    if (rowFlash === null) return;
    const at = rowLines.find((r) => idsOf(r).includes(rowFlash));
    if (!at) {
      if (isFiltered(filter) && cardById.has(rowFlash)) scope.annotate.getState().patch({ paneFilter: NO_FILTER });
      return;
    }
    scope.annotate.getState().patch({ rowFlash: null });
    setCursor(lineKey(at));
    virtualizer.scrollToIndex(at.index, { align: 'auto' });
    flash(lineKey(at));
  }, [rowFlash, rowLines]);
  const menuOpenedAt = useRef<number | null>(null);
  const openMenu = async (line: RowLine, at: { x: number; y: number }) => {
    hideTip();
    const ids = idsOf(line);
    scope.annotate.getState().patch({ selected: ids[0]!, group: ids.length > 1 ? ids : null });
    setCursor(lineKey(line));
    // A check question has no colour: its menu is 필기 삭제 alone.
    const asked = line.kind === 'card' ? { color: null, type: 'card' as const } : { color: line.color, type: line.type as 'highlight' | 'underline' | 'note' | 'ink' };
    try {
      const picked = await unwrap(api().ui.showContextMenu({ kind: 'annotation', annotationId: ids[0]!, ...asked, x: at.x, y: at.y }));
      if (picked) runPicked(picked, env, {});
    } catch (e) {
      showToast({ kind: 'error', title: t.toast.actionFailed, body: (e as Error).message, testId: 'action-error' });
    }
  };

  const rowOf = (target: EventTarget | null): RowLine | null => {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-row-key]') : null;
    return (el && rowLines.find((r) => lineKey(r) === el.dataset['rowKey'])) || null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposingKey(e)) return;
    const line = rowOf(e.target);
    if (line === null || e.target !== e.currentTarget.querySelector(`[data-row-key="${CSS.escape(lineKey(line))}"]`)) return;
    const at = rowLines.indexOf(line);
    if (isContextMenuKey(e)) {
      e.preventDefault();
      menuOpenedAt.current = performance.now();
      void openMenu(line, menuPointFor(e.target as HTMLElement));
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? ROW_ESTIMATE) / ROW_ESTIMATE) - 1);
    if (e.key === 'ArrowDown') moveTo(at + 1, true);
    else if (e.key === 'ArrowUp') moveTo(at - 1, true);
    else if (e.key === 'Home') moveTo(0, true);
    else if (e.key === 'End') moveTo(rowLines.length - 1, true);
    else if (e.key === 'PageDown') moveTo(at + page, true);
    else if (e.key === 'PageUp') moveTo(at - page, true);
    else if (e.key === 'Enter') press(line);
    else if (e.key === 'Backspace' || e.key === 'Delete') remove(line);
    // A check question's answer folds with Space, the row's second action (its fold is the row's: an option holds no control).
    else if (e.key === ' ' && line.kind === 'card') foldCard(line.id, !openCards.has(line.id));
    else return;
    e.preventDefault();
  };

  if (!loaded) return <div className="notes-pane notes-wait" data-testid="notes-wait" />;
  if (total === 0 && checks === 0) {
    return (
      <div className="notes-pane" data-testid="notes-pane">
        <PaneEmpty icon={Highlighter} title={words.emptyTitle} top testId="notes-empty">
          {words.emptyText}
        </PaneEmpty>
      </div>
    );
  }
  const filtered = isFiltered(filter);
  const kindName = filter.kind === 'all' ? words.kindAll : words.kinds[filter.kind];
  const kindItems: MenuEntry<PaneFilter['kind']>[] = [
    { id: 'all', label: words.kindAll, checked: filter.kind === 'all', testId: 'notes-kind-all' },
    MENU_SEPARATOR,
    ...KINDS.map((k) => ({ id: k, label: words.kinds[k as keyof typeof words.kinds], checked: filter.kind === k, testId: `notes-kind-${k}` })),
    ...(checks > 0 || filter.kind === 'check' ? [MENU_SEPARATOR, { id: 'check' as const, label: words.kinds.check, checked: filter.kind === 'check', testId: 'notes-kind-check' }] : []),
  ];
  // The eight dots are one Tab stop with the arrow keys between them (the one last used, the first at the start).
  const onDotKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposingKey(e) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const to = e.key === 'ArrowRight' ? dot + 1 : e.key === 'ArrowLeft' ? dot - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? 7 : null;
    if (to === null) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(7, to));
    setDot(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-c="${next + 1}"]`)?.focus();
  };
  const toggleColor = (n: AnnotationColor) => {
    if (dotsOff) return;
    const colors = new Set(filter.colors);
    if (!colors.delete(n)) colors.add(n);
    setFilter({ colors });
  };
  const items = virtualizer.getVirtualItems();
  const stickyHead = activeHead.current;
  const tipLine = tip === null ? undefined : rowLines.find((r) => lineKey(r) === tip.of);
  const tipText = tipLine === undefined || tipLine.kind === 'card' ? null : rowOrigin(byId, tipLine.row);
  return (
    <div className="notes-pane" data-testid="notes-pane">
      <div className="notes-head" data-testid="notes-head">
        <MenuButton<PaneFilter['kind']>
          label={kindName}
          ellipsis={{ full: kindName }}
          items={kindItems}
          // A check question has no colour: choosing them lets go of the colours, which are off under that kind.
          onAction={(k) => setFilter(k === 'check' ? { kind: k, colors: new Set() } : { kind: k })}
          variant="plain"
          size="small"
          ariaLabel={`${words.kindButton}, ${kindName}`}
          menuLabel={words.kindButton}
          testId="notes-kind"
        />
        <span className="notes-count" data-testid="notes-count" data-shown={shown} data-total={total} data-checks={checks}>
          {countText(shown, total, filtered, dotsOff ? checks : null)}
        </span>
      </div>
      <div
        className="notes-colors"
        role="group"
        aria-label={words.colorsGroup}
        data-filter={filter.colors.size > 0 ? '' : undefined}
        data-off={dotsOff ? '' : undefined}
        data-testid="notes-colors"
        onKeyDown={onDotKey}
        onPointerEnter={(e) => (dotsOff ? dotsTip.rest(true, e.currentTarget) : undefined)}
        onPointerLeave={() => dotsTip.rest(true, null)}
        onFocus={(e) => (dotsOff && e.target instanceof HTMLElement && e.target.matches(':focus-visible') ? dotsTip.rest(true, e.currentTarget, 0) : undefined)}
        onBlur={(e) => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) dotsTip.rest(true, null);
        }}
      >
        {TAG_COLORS.map((c, i) => {
          const n = (i + 1) as AnnotationColor;
          const on = filter.colors.has(n);
          return (
            <button
              key={n}
              type="button"
              className={cx('cdot', on && 'is-on')}
              aria-pressed={on}
              aria-label={c.label}
              // Off, a dot stays a Tab stop that says why (design-spec 6: a reason is a tooltip), and its own name gives way to that tooltip.
              aria-disabled={dotsOff ? true : undefined}
              aria-describedby={dotsOff ? `${itemId}-colors-off` : undefined}
              title={dotsOff ? undefined : c.label}
              tabIndex={i === dot ? 0 : -1}
              onFocus={() => setDot(i)}
              data-c={n}
              data-testid={`notes-color-${n}`}
              style={{ '--c': `var(--tag-${n})` } as CSSProperties}
              onClick={() => toggleColor(n)}
            />
          );
        })}
        {dotsOff && (
          <span id={`${itemId}-colors-off`} className="visually-hidden">
            {words.colorsOff}
          </span>
        )}
      </div>
      {lines.length === 0 ? (
        <PaneEmpty
          icon={SearchX}
          title={words.noneTitle}
          top
          testId="notes-none"
          action={
            <Button size="small" onPress={() => scope.annotate.getState().patch({ paneFilter: NO_FILTER })} testId="notes-clear">
              {words.clearFilter}
            </Button>
          }
        />
      ) : (
        <div
          ref={scroller}
          className="notes-list"
          role="listbox"
          aria-label={words.list}
          data-testid="notes-list"
          data-lines={lines.length}
          onKeyDown={onKeyDown}
          onFocus={(e) => {
            setHasFocus(true);
            const line = rowOf(e.target);
            if (line && lineKey(line) !== cursor) setCursor(lineKey(line));
          }}
          onBlur={(e) => {
            if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setHasFocus(false);
          }}
          onClick={(e) => {
            const line = rowOf(e.target);
            if (line) press(line);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            // The menu key's own `contextmenu` echo (Windows sends one on key-up) is not a second menu.
            if (isKeyMenuEcho(performance.now(), menuOpenedAt.current)) return;
            const line = rowOf(e.target);
            if (line) void openMenu(line, { x: e.clientX, y: e.clientY });
          }}
        >
          <div role="presentation" className="notes-rows" style={{ height: virtualizer.getTotalSize() }}>
            {items.map((item) => {
              const line = lines[item.index]!;
              if (line.kind === 'head') {
                // Nothing sticks over the macOS vibrancy sidebar: an opaque head would paint a band of the wrong colour over the material.
                const sticky = item.index === stickyHead && document.documentElement.dataset['vibrancy'] !== '1';
                return (
                  <div
                    key={item.key}
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    role="presentation"
                    className="notes-page"
                    data-testid="notes-page"
                    data-page={line.pageIndex + 1}
                    data-stuck={sticky ? '' : undefined}
                    style={sticky ? { position: 'sticky', top: 0, zIndex: 1 } : { transform: `translateY(${item.start}px)` }}
                  >
                    {words.pageHead(line.pageIndex)}
                  </div>
                );
              }
              const key = lineKey(line);
              const ids = idsOf(line);
              const isSelected = selected !== null && ids.includes(selected);
              if (line.kind === 'card') {
                const card = cardById.get(line.id)!;
                return (
                  <div key={item.key} ref={virtualizer.measureElement} data-index={item.index} role="presentation" className="notes-slot" style={{ transform: `translateY(${item.start}px)` }}>
                    <CardRow
                      card={card}
                      rowKey={key}
                      stop={item.index === stop}
                      cursor={key === cursor}
                      focused={hasFocus}
                      selected={isSelected}
                      flashing={key === flashRow}
                      open={openCards.has(card.id)}
                      onOpenChange={(open) => foldCard(card.id, open)}
                    />
                  </div>
                );
              }
              return (
                <div key={item.key} ref={virtualizer.measureElement} data-index={item.index} role="presentation" className="notes-slot" style={{ transform: `translateY(${item.start}px)` }}>
                  <Row
                    line={line}
                    rowKey={key}
                    stop={item.index === stop}
                    cursor={key === cursor}
                    focused={hasFocus}
                    selected={isSelected}
                    flash={key === flashRow}
                    text={rowText(byId, line.row)}
                    origin={rowOrigin(byId, line.row)}
                    onRest={(el, delayMs) => rest(key, el, delayMs)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
      {tip !== null && tipText !== null && <RowTip row={tip.el} text={tipText} place="below" testId="notes-row-tip" />}
      {dotsOff && dotsTip.tip !== null && <RowTip row={dotsTip.tip.el} text={words.colorsGroup} reason={words.colorsOff} place="below" testId="notes-colors-tip" />}
    </div>
  );
}

/**
 * A row; `origin` is where its annotation came from when it is not the reader's own (a tutor proposal's note): the row's description, and its tooltip
 * (spec 13.7, mockup ③ `tip`) — after the 600 ms rest of a hover, at once when the keyboard's cursor lands on the row (design-spec 6). `onRest` tells the
 * pane the row the tooltip is for (null: the pointer or the cursor left it).
 */
function Row({ line, rowKey: key, stop, cursor, focused, selected, flash, text, origin, onRest }: { line: PlainRow; rowKey: string; stop: boolean; cursor: boolean; focused: boolean; selected: boolean; flash: boolean; text: { quote: string; note: string; strokes: number }; origin: string | null; onRest(el: HTMLElement | null, delayMs?: number): void }) {
  const kind = line.type as keyof typeof words.kinds;
  const own = useRef<HTMLDivElement>(null);
  const { focusProps, isFocusVisible } = useFocusRing();
  const { hoverProps } = useHover({ isDisabled: origin === null, onHoverStart: () => onRest(own.current), onHoverEnd: () => onRest(null) });
  const tipOnFocus = isFocusVisible && origin !== null;
  useEffect(() => {
    if (!tipOnFocus) return;
    onRest(own.current, 0);
    return () => onRest(null);
    // The row's rest starts when the cursor lands on it; a new callback for the same row restarts nothing.
  }, [tipOnFocus]);
  return (
    <div
      {...mergeProps(focusProps, hoverProps)}
      ref={own}
      role="option"
      aria-selected={selected}
      aria-description={origin ?? undefined}
      tabIndex={stop ? 0 : -1}
      className={cx('notes-row', cursor && focused && 'is-cursor', selected && 'is-selected', flash && 'is-flash')}
      data-testid="notes-row"
      data-row-key={key}
      data-type={line.type}
      data-color={line.color}
      data-id={line.row.kind === 'one' ? line.row.id : undefined}
      data-strokes={text.strokes > 0 ? text.strokes : undefined}
      style={{ '--c': `var(--tag-${line.color})` } as CSSProperties}
    >
      <span className="nr-icon">
        <Icon icon={KIND_ICON[line.type] ?? StickyNote} size="sm" />
      </span>
      <div className="nr-body">
        <span className="visually-hidden">{words.rowKind(words.kinds[kind])}</span>
        {text.strokes > 0 ? (
          <div className="nr-pen">{words.strokes(text.strokes)}</div>
        ) : (
          <>
            {text.quote === '' && text.note === '' && <div className="nr-none">{words.noText}</div>}
            {text.quote !== '' && <div className="nr-quote">{text.quote}</div>}
            {text.note !== '' && <div className="nr-text">{text.note}</div>}
          </>
        )}
      </div>
    </div>
  );
}
