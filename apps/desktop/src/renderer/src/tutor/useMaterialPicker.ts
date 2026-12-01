import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type RefObject, type SyntheticEvent } from 'react';
import type { LibraryItem } from '@learn/domain';
import { api } from '../api';
import { useCommands } from '../commands/CommandProvider';
import { t } from '../strings';
import { useReaderScope } from '../viewers/readerScope';
import { atQuery } from './atTrigger';
import { nextActive, pickerKey } from './pickerKeys';
import { pickerList, type MaterialChip, type PickerSession } from './sessionMaterials';
import { draftKey, useTutorTab } from './tutorStore';

const words = t.tutor.material;

export type PickerRow = ReturnType<typeof pickerList>['rows'][number];

/**
 * The composer's `@` combobox (spec 5.1, 5.2): which text opens the picker, its rows and its cursor row, the keys, the pick, and the line
 * under it when main refused an add. The text area stays the focus the whole time: the rows are never focused, only named by
 * `aria-activedescendant`. A pick on a new empty session puts the item in the tab's pending list; on a stored session it is
 * `sessions:addMaterial`, and the `@query` leaves the text only once that is done.
 */
export function useMaterialPicker({ input, draft, readOnly, session, items }: { input: RefObject<HTMLTextAreaElement | null>; draft: string; readOnly: boolean; session: PickerSession | null; items: readonly LibraryItem[] }) {
  const scope = useReaderScope();
  const conversationId = useTutorTab((s) => s.conversationId);
  const setDraft = useTutorTab((s) => s.setDraft);
  const pickerAsked = useTutorTab((s) => s.pickerOpen);
  const key = draftKey(conversationId, scope.id);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const adding = useRef(false);
  const caretAfter = useRef<number | null>(null);

  const at = atQuery(draft, caret);
  const open = at !== null && !dismissed && focused && !readOnly && session !== null;
  const list = open && session !== null ? pickerList(items, at.query, session) : { rows: [], note: null };
  // The cursor may stand on any row, the ones that cannot be taken too (their reason is shown there); it starts on the first that can be taken.
  const cursor = list.rows.findIndex((r) => r.item.id === activeId);
  const current = cursor >= 0 ? cursor : list.rows.findIndex((r) => r.state === 'ok');
  const optionId = (itemId: string) => `${listId}-${itemId}`;
  const activeOption = open && current >= 0 ? optionId(list.rows[current]!.item.id) : undefined;
  // The cursor on a row that cannot be taken: its reason is the text area's description, so it is read where the focus is.
  const activeWhy = open && current >= 0 && list.rows[current]!.state !== 'ok' ? `${optionId(list.rows[current]!.item.id)}-why` : undefined;

  // The palette's and the button's way in (addMaterial) asks once: the @ is in the text, and the caret is after it.
  useEffect(() => {
    if (!pickerAsked) return;
    const el = input.current;
    setDismissed(false);
    setFailure(null);
    setCaret(el?.selectionEnd ?? draft.length);
    if (el !== null && document.activeElement === el) setFocused(true);
    scope.tutor.getState().setPickerOpen(false);
  }, [pickerAsked]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pick took the @query out of the text: the caret goes where it stood.
  useLayoutEffect(() => {
    const el = input.current;
    const to = caretAfter.current;
    if (el === null || to === null || el.value !== draft) return;
    caretAfter.current = null;
    el.setSelectionRange(to, to);
    setCaret(to);
  }, [draft, input]);

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(key, e.target.value);
    setCaret(e.target.selectionEnd);
    setFocused(true);
    setDismissed(false);
    setFailure(null);
    // A new query starts the cursor over (on the first row that can be taken), not on the row a pick of the last one left it on.
    setActiveId(null);
  };
  const onSelect = (e: SyntheticEvent<HTMLTextAreaElement>) => {
    const to = e.currentTarget.selectionEnd;
    if (to !== caret) setCaret(to);
  };
  const onFocus = (e: FocusEvent<HTMLTextAreaElement>) => {
    setFocused(true);
    setCaret(e.currentTarget.selectionEnd);
  };
  const onBlur = () => {
    setFocused(false);
    setFailure(null);
  };

  /**
   * The `@query` goes out of the text as it is now: an add that came back after the person typed on takes the span out where it still stands
   * (or leaves the text alone when it is gone), never a copy of the text from when the pick began.
   */
  const finish = (span: string, from: number) => {
    const cur = scope.tutor.getState().drafts[key] ?? '';
    const where = cur.startsWith(span, from) ? from : cur.indexOf(span);
    if (where < 0) return;
    // The caret is where the person has it now: a span taken out ahead of it moves it back by the span, one it stood in leaves it at the gap,
    // and one after it leaves it be. (A pick that returns at once has the caret just after the span, and so lands at the gap.)
    const now = input.current?.selectionEnd ?? where + span.length;
    caretAfter.current = now <= where ? now : now >= where + span.length ? now - span.length : where;
    setDraft(key, cur.slice(0, where) + cur.slice(where + span.length));
    setFailure(null);
    setActiveId(null);
  };
  const pick = (row: PickerRow | undefined) => {
    if (row === undefined || row.state !== 'ok' || at === null || adding.current) return;
    const from = at.at;
    // The text and the caret of the same moment: the store's draft and the field's own caret, not the render's two (one may be a key behind).
    const now = scope.tutor.getState().drafts[key] ?? draft;
    const span = now.slice(from, Math.max(input.current?.selectionEnd ?? caret, from + 1));
    if (conversationId === null) {
      // Synchronous; a second pick of the same row before the next render is the store's to refuse (an item is in the list once).
      const tab = scope.tutor.getState();
      tab.setPendingMaterials([...tab.pendingMaterials, row.item.id]);
      finish(span, from);
      return;
    }
    adding.current = true;
    void api()
      .sessions.addMaterial({ conversationId, itemId: row.item.id })
      .then((r) => {
        if (r.ok) finish(span, from);
        else setFailure(r.code === 'AGENT_BUSY' ? words.busy : words.refused);
      })
      .catch(() => setFailure(words.refused))
      .finally(() => {
        adding.current = false;
      });
  };

  /** True when the picker took the key. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open) return false;
    const k = pickerKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, { canPick: current >= 0 && list.rows[current]!.state === 'ok', onRow: current >= 0 });
    if (k === null) return false;
    // Tab on a row that cannot be taken is the focus's own: it moves on, and the blur closes the picker.
    if (k === 'leave') return false;
    e.preventDefault();
    if (k === 'close') {
      e.stopPropagation();
      setDismissed(true);
    } else if (k === 'pick') pick(list.rows[current]);
    else if (k === 'next' || k === 'prev') {
      const n = nextActive(list.rows.length, current, k === 'next' ? 1 : -1);
      if (n >= 0) setActiveId(list.rows[n]!.item.id);
    }
    return true;
  };

  return {
    open,
    listId,
    optionId,
    rows: list.rows,
    note: list.note,
    failure,
    current,
    setActive: setActiveId,
    pick,
    query: at?.query ?? '',
    onKeyDown,
    textProps: {
      role: 'combobox' as const,
      'aria-haspopup': 'listbox' as const,
      'aria-autocomplete': 'list' as const,
      'aria-expanded': open,
      'aria-controls': open ? listId : undefined,
      'aria-activedescendant': activeOption,
      'aria-describedby': activeWhy,
      onChange,
      onSelect,
      onFocus,
      onBlur,
    },
  };
}

/** The chip's press and its ×, for a stored or a new session (the composer's own parts, so the row stays a plain view). */
export function useMaterialRowActions() {
  const scope = useReaderScope();
  const conversationId = useTutorTab((s) => s.conversationId);
  const { env } = useCommands();
  const [failure, setFailure] = useState<string | null>(null);
  // A refused removal says so for 3 s, a newer one starting the time again.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (line: string) => {
    if (timer.current !== null) clearTimeout(timer.current);
    setFailure(line);
    timer.current = setTimeout(() => setFailure(null), 3000);
  };
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  const open = (chip: MaterialChip) => {
    if (chip.itemId === null) return;
    env.openAt(chip.itemId, null, conversationId === null ? undefined : { conversationId });
  };
  const remove = (chip: MaterialChip) => {
    const tab = scope.tutor.getState();
    if (chip.state === 'pending') {
      tab.setPendingMaterials(tab.pendingMaterials.filter((id) => id !== chip.itemId));
      return;
    }
    if (conversationId === null) return;
    // The × is off while the window knows an answer comes; main's check is the last word, and what it refuses is said.
    void api()
      .sessions.removeMaterial({ conversationId, key: chip.key })
      .then((r) => {
        if (!r.ok) say(r.code === 'AGENT_BUSY' ? words.removeBusy : words.removeFailed);
      })
      .catch(() => say(words.removeFailed));
  };
  return { open, remove, failure };
}
