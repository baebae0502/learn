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
  const canTake = list.rows.map((r) => r.state === 'ok');
  const cursor = list.rows.findIndex((r) => r.item.id === activeId && r.state === 'ok');
  const current = cursor >= 0 ? cursor : canTake.indexOf(true);
  const optionId = (itemId: string) => `${listId}-${itemId}`;
  const activeOption = open && current >= 0 ? optionId(list.rows[current]!.item.id) : undefined;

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

  const finish = (from: number, to: number) => {
    caretAfter.current = from;
    setDraft(key, draft.slice(0, from) + draft.slice(to));
    setFailure(null);
  };
  const pick = (row: PickerRow | undefined) => {
    if (row === undefined || row.state !== 'ok' || at === null || adding.current) return;
    const from = at.at;
    const to = Math.max(caret, from + 1);
    if (conversationId === null) {
      const tab = scope.tutor.getState();
      tab.setPendingMaterials([...tab.pendingMaterials, row.item.id]);
      finish(from, to);
      return;
    }
    adding.current = true;
    void api()
      .sessions.addMaterial({ conversationId, itemId: row.item.id })
      .then((r) => {
        if (r.ok) finish(from, to);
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
    const k = pickerKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, { canPick: current >= 0 });
    if (k === null) return false;
    e.preventDefault();
    if (k === 'close') {
      e.stopPropagation();
      setDismissed(true);
    } else if (k === 'pick') pick(list.rows[current]);
    else if (k === 'next' || k === 'prev') {
      const n = nextActive(canTake, current, k === 'next' ? 1 : -1);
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
    // A refusal (an answer coming) leaves the chip as it is: the × is off then, and main's check is the last word.
    void api().sessions.removeMaterial({ conversationId, key: chip.key }).catch(() => {});
  };
  return { open, remove };
}
