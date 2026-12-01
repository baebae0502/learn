import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { itemIcon } from '../library/itemIcon';
import { highlight } from '../palette/highlight';
import { itemMeta } from '../palette/items';
import { t } from '../strings';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import type { PickerRow } from './useMaterialPicker';

const words = t.tutor.material;

const reasonOf = (state: PickerRow['state']): string | null => (state === 'ok' ? null : words.off[state]);

/**
 * One row (spec 5.1; approved mockup ③ .at-row), 32 high: the kind's glyph, the title with the matched letters in <mark>, the author and year
 * in the secondary colour. A row the session cannot take is `aria-disabled` and its tooltip is the reason (the reason is also its
 * description). A row is never focused — the text area keeps the focus — and a press on it does not take it.
 */
function Option({ row, id, active, onTake, onHover }: { row: PickerRow; id: string; active: boolean; onTake(): void; onHover(): void }) {
  const reason = reasonOf(row.state);
  const describedBy = `${id}-why`;
  const el = useRef<HTMLDivElement>(null);
  // A row is no control to focus, so its tooltip is the pointer's: it stands after the same 600 ms every tooltip waits.
  const [tip, setTip] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);
  return (
    <>
      <div
        ref={el}
        id={id}
        role="option"
        aria-selected={active}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : describedBy}
        className={cx('at-row', reason !== null && 'is-disabled', active && 'is-active')}
        // The text area keeps the focus: pressing a row must not blur it, or the picker would close before the pick.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => reason === null && onTake()}
        onMouseEnter={() => {
          if (reason === null) onHover();
          else if (timer.current === null) timer.current = setTimeout(() => setTip(true), 600);
        }}
        onMouseLeave={() => {
          stopTimer();
          setTip(false);
        }}
        data-testid="material-option"
        data-state={row.state}
        data-item-id={row.item.id}
      >
        <Icon icon={itemIcon(row.item.type)} size="sm" />
        <span className="t">{highlight(row.item.title, row.match)}</span>
        <span className="m">{itemMeta(row.item)}</span>
      </div>
      {reason !== null && (
        <>
          {/* Over the row's right end: the row above keeps its title readable. A cursor that stands on the row shows it, as the keyboard has no pointer. */}
          <Tooltip label={reason} forceOpen={tip || active} anchorRef={el} placement="top end">
            <span hidden />
          </Tooltip>
          <span id={describedBy} hidden>
            {reason}
          </span>
        </>
      )}
    </>
  );
}

/**
 * The `@` picker over the composer (spec 5.1; approved mockup ③): the library's pdf, video and audio matched on their titles, eight at
 * most; or the one line that takes the rows' place (five materials, no key left, nothing matching); and under it the line of an add main
 * refused. The listbox is named "자료 더하기"; the text area is its combobox.
 */
export function MaterialPicker({ listId, optionId, rows, note, failure, current, onTake, onHover }: {
  listId: string;
  optionId(itemId: string): string;
  rows: readonly PickerRow[];
  note: 'full' | 'keysUsed' | 'none' | null;
  failure: string | null;
  current: number;
  onTake(row: PickerRow): void;
  onHover(itemId: string): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  // Eight rows need 264 above the composer; in a short window with a full composer there is less between the composer and the panel's top
  // (under its head): the picker takes what there is, and its rows scroll then. It follows a resize of the composer.
  useLayoutEffect(() => {
    const el = box.current;
    const composer = el?.parentElement;
    const panel = composer?.closest('.tutor-panel');
    if (!el || !composer || !panel) return;
    const measure = () => setRoom(Math.max(64, Math.floor(composer.getBoundingClientRect().top - panel.getBoundingClientRect().top - 4 - 8))); // local: the gap above the composer, and 8 of air under the panel's top
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(composer);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  // The cursor row is kept in view where the rows scroll: the list's own scroll, moved after the height cap has applied (`room`), so a row the
  // cap pushed out of the list when it opened is brought in too. Not scrollIntoView: that scrolls the panel around the picker as well.
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.querySelectorAll('[role="option"]')[current];
    if (!el || !row) return;
    const [r, b] = [row.getBoundingClientRect(), el.getBoundingClientRect()];
    if (r.top < b.top) el.scrollTop += r.top - b.top;
    else if (r.bottom > b.bottom) el.scrollTop += r.bottom - b.bottom;
  }, [current, room, rows.length]);
  return (
    <div ref={box} className="at-picker" style={room === null ? undefined : { maxHeight: room }} data-testid="material-picker" data-note={note ?? undefined}>
      <div ref={list} id={listId} role="listbox" aria-label={words.list} className="at-list">
        {rows.map((row, i) => (
          <Option key={row.item.id} row={row} id={optionId(row.item.id)} active={i === current} onTake={() => onTake(row)} onHover={() => onHover(row.item.id)} />
        ))}
      </div>
      {note !== null && (
        <div className="at-note" role="status" data-testid="material-note">
          {note === 'full' ? words.full : note === 'keysUsed' ? words.keysUsed : words.none}
        </div>
      )}
      {failure !== null && (
        <div className="at-fail" role="status" data-testid="material-failure">
          <Icon icon={CircleAlert} size="sm" />
          <span>{failure}</span>
        </div>
      )}
    </div>
  );
}
