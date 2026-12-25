import { useId, useLayoutEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Folder, ListFilter, Search } from 'lucide-react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { COMMANDS, SHOWN_ITEM_COMMANDS, commandById, commandMention, inPalette, paletteLabel, paletteListed, type CommandId, type CommandSpec, type LibraryItem, type SessionHit } from '@learn/domain';
import { useCommands } from '../commands/CommandProvider';
import { shownItemTarget, type CommandTarget } from '../commands/registry';
import { COMMAND_ICONS } from '../commands/icons';
import { useItems } from '../data/queries';
import { search, searchIndexFor } from '../library/search';
import { usePaintMark } from '../library/usePaintMark';
import { useSearchSources } from '../library/useSearch';
import { useOrganize } from '../organize/useOrganize';
import { useLibrary } from '../state/library-store';
import { useShell } from '../state/shell-store';
import { t } from '../strings';
import { tagPaletteCommands } from '../tags/paletteTags';
import { Icon } from '../ui/Icon';
import { isComposingKey } from '../ui/ime';
import { Kbd } from '../ui/Kbd';
import { currentPlatform } from '../ui/platform';
import { setTooltipBlock } from '../ui/tooltipGate';
import { rankCollections, type RankedCollection } from './collections';
import { SESSION_GLYPHS } from '../tutor/sessions/SessionRow';
import { sessionIcon } from '../tutor/sessions/sessionGroups';
import { useNow } from '../useNow';
import { firstWordMatch, highlight } from './highlight';
import { initialsExample, itemMeta, itemMetaMatch, rankItems, type RankedItem } from './items';
import { rankCommands, type RankedCommand } from './rank';
import { itemIcon } from '../library/itemIcon';
import { usePaletteRecent } from './recent';
import { searchLibrary, showCollection } from './searchRow';
import { sessionRowTailParts, useSessionHits } from './sessions';


const NO_ITEMS: readonly LibraryItem[] = [];

/** ⌘K (`app.palette`): opens the palette (remembering what had the focus), or selects its field when it is already open. */
export function openPalette(): void {
  const shell = useShell.getState();
  if (shell.paletteOpen) {
    const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]');
    input?.focus();
    input?.select();
    return;
  }
  shell.setPaletteOpen(true, document.activeElement);
}

/**
 * Closes the palette, gives the focus back to its opener at once, then runs `then` (a command picked in the palette,
 * or from the menu bar while it is open). The command thus acts from where the user was, as if the palette had never
 * been up: when it hides the opener (사이드바 가리기 from the sidebar launcher), the sidebar's own focus rescue sees
 * that and moves the focus on (useSidebar keepFocusAcross) — it never falls to <body> with the unmounted opener.
 * RAC's FocusScope would restore the opener only a frame after the palette unmounts, i.e. after the command.
 */
export function closePalette(then?: () => void): void {
  const opener = useShell.getState().paletteOpener;
  // Synchronously: the overlay is gone, so its focus containment no longer pulls the focus back. Closing forgets the
  // opener in the store.
  flushSync(() => useShell.getState().setPaletteOpen(false));
  const active = document.activeElement;
  if ((active === null || active === document.body) && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  then?.();
}

/**
 * A key that belongs to a Korean composition (ui/ime.ts) must not act: the cursor does not move, no
 * command runs and the palette does not close (ADR-0005 §3). Stopped in the capture phase, so neither the field's own
 * keys nor RAC's esc on the modal see it — including the keyCode 229 keys macOS IMEs send without isComposing (the
 * confirming ↩).
 */
export function stopWhileComposing(e: KeyboardEvent): void {
  if (isComposingKey(e)) e.stopPropagation();
}

/** ⌘K palette (palette.html, design-spec 10.5): items and the commands that can run now, 초성 search, ↩ runs once. */
export function Palette() {
  const open = useShell((s) => s.paletteOpen);
  // Read with the window, not on the first ⌘K: the recent commands are in place the first time the palette opens.
  const recent = usePaletteRecent();
  // Opening closes any tooltip and none opens while the palette is up (ui/tooltipGate.ts).
  useLayoutEffect(() => {
    if (!open) return;
    setTooltipBlock('modal', true);
    return () => setTooltipBlock('modal', false);
  }, [open]);
  // Mounted only while open, so it leaves at once when closed (there is no exit animation): a ⌘K right after ↩ gets a
  // fresh palette with an empty query and the focus in its field, not the old one cancelling its exit.
  if (!open) return null;
  return (
    // esc and a click on the scrim (RAC) close it like a picked command, minus the command.
    <ModalOverlay className="palette-scrim" isOpen onOpenChange={(next) => !next && closePalette()} isDismissable>
      <Modal className="palette-modal">
        <PaletteDialog recent={recent.ids} remember={recent.remember} />
      </Modal>
    </ModalOverlay>
  );
}

/** A row under the one cursor: an item (↩ opens it), a collection (↩ shows it), a command (↩ runs it), a session (↩ opens it in its home's tab), or the hand-off to the quick search. */
type Row =
  | { kind: 'item'; key: string; ranked: RankedItem }
  | { kind: 'collection'; key: string; ranked: RankedCollection }
  | { kind: 'command'; key: string; ranked: RankedCommand }
  | { kind: 'session'; key: string; hit: SessionHit }
  | { kind: 'search'; key: 'search' };

/**
 * The dialog itself, mounted with each opening (the query starts empty). The field is an ARIA combobox over a listbox
 * with one cursor row, kept here (the Raycast / VS Code model): whenever the list has rows the cursor is on one — the
 * first after opening and after every edit (typing, Backspace, paste, undo), the one ↑ ↓ or the pointer moved it to
 * otherwise, as long as that row is listed. ↩ runs it. (RAC's Autocomplete cleared its cursor on delete, paste and undo
 * and set none on open, so ↩ did nothing under a footer that says 실행.)
 */
function PaletteDialog({ recent, remember }: { recent: readonly CommandId[]; remember(id: CommandId): void }) {
  const { env, run, isEnabled } = useCommands();
  const [query, setQuery] = useState('');
  /** The row the user moved the cursor to; null puts it on the first row. */
  const [cursorKey, setCursorKey] = useState<string | null>(null);
  const ids = useId();
  const platform = currentPlatform();
  const q = query.trim();
  // The frame that paints the rows for a changed query (spec 12: palette input → paint).
  usePaintMark('palette:painted', query);
  /** 설정 as the hints name it: ㅅㅈ → 설정, when no title gives an example. */
  const settingsName = commandMention(commandById('app.settings'), platform);
  // The labels follow the pane states, the view and a drawn picture (사이드바 가리기 / 사이드바 보기; ⌘⌫ is 영구 삭제… in the trash; the
  // fit is 창에 맞춤 for a picture), as the menu bar's.
  const state = { sidebar: env.sidebar, inspector: env.inspector, scope: env.scope, duplicateGroups: env.duplicateGroups, view: env.view, imageOpen: env.imageOpen, videoOpen: env.videoOpen, videoPlaying: env.videoPlaying, videoMuted: env.videoMuted, videoStage: env.videoStage, videoCaptionsOn: env.videoCaptionsOn, attachTarget: env.attachTarget };
  // Item commands (Finder에서 보기, 기본 앱으로 열기, 사본 내보내기… and 정보 편집) are judged and run on the table
  // selection, which only the library view shows. Judged once per env rather than on every keystroke: a selection can
  // hold every row (⌘A).
  const itemTarget = useMemo(() => ({ itemIds: env.view === 'library' ? env.selection() : [] }), [env]);
  // The collection commands act on the collection being viewed (spec 9.3): the palette hands it over as their target, and
  // they are off — so not listed — while none is.
  const scope = useLibrary((s) => s.scope);
  const { model } = useOrganize();
  const collectionTarget = useMemo(() => (scope.kind === 'collection' && model?.node(scope.id) ? { collectionIds: [scope.id] } : {}), [scope, model]);
  // The trash view's rows (P-10): what 복원 and 영구 삭제… act on there.
  const trashTarget = useMemo(() => (env.view === 'library' && env.scope === 'trash' ? env.trashSelection() : {}), [env]);
  // A reader has no selection: the item commands of SHOWN_ITEM_COMMANDS act on its shown tab's item.
  const shownTarget = useMemo(() => (env.view === 'viewer' ? shownItemTarget(env) : itemTarget), [env, itemTarget]);
  const targetFor = (c: CommandSpec): CommandTarget =>
    c.contexts.includes('trash') && env.scope === 'trash' ? trashTarget : c.contexts.includes('item') ? (SHOWN_ITEM_COMMANDS.has(c.id) ? shownTarget : itemTarget) : c.contexts.includes('collection') ? collectionTarget : {};
  const needsTarget = (c: CommandSpec) => c.contexts.includes('item') || c.contexts.includes('collection') || c.contexts.includes('trash');
  const targeted = useMemo(
    () => new Set(COMMANDS.filter((c) => needsTarget(c) && inPalette(c) && isEnabled(c.id, targetFor(c))).map((c) => c.id)),
    [isEnabled, itemTarget, shownTarget, collectionTarget, trashTarget], // targetFor reads exactly these four
  );
  const targetOf = (id: CommandId) => targetFor(commandById(id));
  // Only what can run now (no fake commands), exactly as the registry says, re-read on every render: the list follows
  // availability while open. While an import or a sheet holds the window that is the main-owned 설정… alone, under the
  // notice that says why the rest is missing.
  // A colour key is listed only while a tag holds its slot (paletteListed), under the tag's name: "색 태그 3 · 중요" (spec 4.2).
  const commands = rankCommands(
    tagPaletteCommands(
      COMMANDS.filter((c) => inPalette(c) && paletteListed(c, env) && (needsTarget(c) ? targeted.has(c.id) : isEnabled(c.id))),
      (slot) => model?.tagByPosition(slot)?.name,
    ),
    query,
    platform,
    state,
    recent,
  );

  const list = useItems().data ?? NO_ITEMS;
  // The quick search's long fields and the tag names, the toolbar's own sources: one index per list array.
  const { texts, tags } = useSearchSources(q !== '');
  // search, not searchCached: that keeps one answer per index, the toolbar's, which the palette's query must not push out.
  const found = useMemo(() => {
    if (q === '') return [];
    const result = search(searchIndexFor(list, texts, tags), q);
    return result ? rankItems(list, result) : [];
  }, [q, list, texts, tags]);
  // 컬렉션 (spec 7.2): by name, five at most; listed only while nothing holds the window, as a row switches the view.
  const collections = useMemo(() => (q !== '' && !env.blocked && model !== undefined ? rankCollections(model, q) : []), [q, env.blocked, model]);
  // An item row runs 열기 on that item: listed only while it can run (never while the window is held).
  const items = found.filter((r) => isEnabled('item.open', { itemIds: [r.item.id] }));
  // 라이브러리에서 ‘…’ 검색: only where the quick search is (a library with items) and nothing holds the window.
  const searchRow = q !== '' && !env.blocked && env.libraryCount > 0;
  // 세션 (spec 9): asked of main 80 ms after the last keystroke, listed after the commands; the rows before them never move when the answer comes late.
  const sessions = useSessionHits(q, env.blocked).filter((hit) => isEnabled('item.open', { itemIds: [hit.home.id] }));
  const now = useNow();
  const rows: Row[] = [
    ...items.map((ranked): Row => ({ kind: 'item', key: `item:${ranked.item.id}`, ranked })),
    ...collections.map((ranked): Row => ({ kind: 'collection', key: `collection:${ranked.node.id}`, ranked })),
    ...commands.map((ranked): Row => ({ kind: 'command', key: `command:${ranked.command.id}`, ranked })),
    ...sessions.map((hit): Row => ({ kind: 'session', key: `session:${hit.session.id}`, hit })),
    ...(searchRow ? [{ kind: 'search', key: 'search' } as const] : []),
  ];
  /** Nothing matched (the search row may still be there: palette.html ?state=none). */
  const none = items.length === 0 && collections.length === 0 && commands.length === 0 && sessions.length === 0;
  /**
   * The groups in the order the list shows them, each with where its rows start: 자료 → 컬렉션 → 명령 → 세션 (spec 7.2, 9.2). The search
   * row ends the last group: 명령's while no session is listed; else a group of its own — under the 명령 header when no command matched, headless
   * behind a divider when one did (`tail`).
   */
  const searchOwn = searchRow && sessions.length > 0;
  const sections = [
    { id: 'items', label: t.palette.groups.items, count: items.length, tail: false },
    { id: 'collections', label: t.palette.groups.collections, count: collections.length, tail: false },
    { id: 'commands', label: t.palette.groups.commands, count: commands.length + (searchRow && !searchOwn ? 1 : 0), tail: false },
    { id: 'sessions', label: t.palette.groups.sessions, count: sessions.length, tail: false },
    { id: 'search', label: t.palette.groups.commands, count: searchOwn ? 1 : 0, tail: commands.length > 0 },
  ].reduce<Array<{ id: string; label: string; count: number; tail: boolean; from: number }>>((out, section) => {
    if (section.count === 0) return out;
    const last = out.at(-1);
    return [...out, { ...section, from: last ? last.from + last.count : 0 }];
  }, []);
  const cursor = rows.length === 0 ? -1 : Math.max(0, rows.findIndex((r) => r.key === cursorKey));
  const listId = `${ids}-list`;
  const optionId = (index: number) => `${ids}-option-${index}`;
  /** The 초성 example of the hints: a word from the library's titles, else ㅅㅈ → 설정. */
  const example = useMemo(() => {
    const e = initialsExample(list);
    return e ? t.palette.example(e.initials, e.word) : t.palette.example('ㅅㅈ', settingsName);
  }, [list, settingsName]);

  // Read out politely when the result changes (the counts of items and real commands — the search row is neither — or
  // the notice that replaces the list); a cursor move or an
  // edit that leaves the same counts changes nothing here, so nothing is re-announced.
  const status = env.blocked
    ? commands.length > 0
      ? t.palette.busyStatus(commands.length)
      : t.palette.busyTitle
    : none
      ? t.palette.emptyTitle(q)
      : t.palette.resultCount(items.length, collections.length, commands.length, sessions.length);
  // An import or a sheet holds the window (not "no match"). Alone when nothing is listed: nothing can run until it ends.
  // Above the commands that still run (설정…): a header — not an option, never under the cursor — that says the others
  // come back when the work ends.
  // The import queue's duplicate question can hold the window under an open palette: an import runs behind the window,
  // the palette is opened meanwhile, and the queue asks at the end (import-queue.spec.ts). ⌘K and the launcher are still
  // refused while the window is held, and a file drag closes the palette before its drop.
  const busy = env.blocked && (
    <div className="p-empty" data-testid="palette-busy">
      <div className="pe-title">{commands.length > 0 ? t.palette.busyHeaderTitle : t.palette.busyTitle}</div>
      <div className="pe-text">{commands.length > 0 ? t.palette.busyHeaderBody : t.palette.busyBody}</div>
    </div>
  );
  const empty = !env.blocked && none && (
    <div className="p-empty" data-testid="palette-empty">
      <div className="pe-title">{t.palette.emptyTitle(q)}</div>
      <div className="pe-text">{t.palette.emptyBody(example)}</div>
    </div>
  );
  const cursorElementId = cursor >= 0 ? optionId(cursor) : null;
  // Keep the cursor row in view when ↑ ↓ move it past the list's edge.
  useLayoutEffect(() => {
    if (cursorElementId) document.getElementById(cursorElementId)?.scrollIntoView({ block: 'nearest' });
  }, [cursorElementId]);

  /** `background`: ⌘↩ on an item row opens its tab behind the shown one (design-spec 7.4) in every view where ↩ opens it: the tab action itself, not the library's selection command. */
  const execute = (row: Row, background = false) => {
    if (row.kind === 'item') closePalette(() => (background ? useShell.getState().openTab(row.ranked.item.id, { background: true }) : run('item.open', { itemIds: [row.ranked.item.id] })));
    else if (row.kind === 'collection') closePalette(() => showCollection(row.ranked.node.id, run, env.view));
    else if (row.kind === 'session') closePalette(() => env.openSession(row.hit.home.id, row.hit.session.id));
    else if (row.kind === 'search') closePalette(() => searchLibrary(q, run, env.view));
    else {
      const { command } = row.ranked;
      closePalette(() => {
        // palette.recent keeps what was picked here and ran, not the item and search rows.
        if (run(command.id, targetOf(command.id))) remember(command.id);
      });
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); // not the caret's start/end
      if (cursor < 0) return;
      const next = Math.min(rows.length - 1, Math.max(0, cursor + (e.key === 'ArrowDown' ? 1 : -1)));
      setCursorKey(rows[next]!.key);
    } else if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) && cursor >= 0) {
      e.preventDefault(); // no keypress for the opener, which has the focus again by then
      execute(rows[cursor]!);
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !(e.altKey || e.shiftKey) && cursor >= 0 && rows[cursor]!.kind === 'item') {
      e.preventDefault();
      execute(rows[cursor]!, true);
    }
  };

  /** One option: the cursor follows the pointer (only when it moves), the field keeps the focus, a click runs the row. */
  const option = (row: Row, index: number, testIds: Record<string, string>, children: ReactNode) => (
    <div
      key={row.key}
      id={optionId(index)}
      role="option"
      aria-selected={index === cursor}
      className="p-item"
      data-focused={index === cursor ? 'true' : undefined}
      {...testIds}
      onPointerMove={() => index !== cursor && setCursorKey(row.key)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => execute(row)}
    >
      {children}
    </div>
  );
  const renderRow = (row: Row, index: number) => {
    if (row.kind === 'item') {
      const { item, match } = row.ranked;
      return option(row, index, { 'data-testid': 'palette-result', 'data-item-id': item.id }, (
        <>
          <Icon icon={itemIcon(item.type)} />
          <span className="p-title ellipsis">{highlight(item.title, match)}</span>
          <span className="p-meta">
            {/* Only on a row whose title did not match: the author or the year that brought it in is marked instead. */}
            <span className="p-sub ellipsis">{highlight(itemMeta(item), match ? null : itemMetaMatch(item, q))}</span>
            {/* palette.html: ↩ on the row under the cursor only. */}
            {index === cursor && <Kbd accelerator="Enter" />}
          </span>
        </>
      ));
    }
    if (row.kind === 'collection') {
      const { node, match, parent, count } = row.ranked;
      return option(row, index, { 'data-testid': 'palette-collection', 'data-collection-id': node.id }, (
        <>
          <Icon icon={Folder} />
          <span className="p-title ellipsis">{highlight(node.name, match)}</span>
          <span className="p-meta">
            {/* Where it sits and how many it holds, "분자생물학 안 · 14개" (palette.html). */}
            {/* Only the parent's name gives way; " 안 · 14개" stays whole. The accessible name keeps the whole text. */}
            <span className="p-sub p-where">
              {parent !== null && <span className="ellipsis">{parent}</span>}
              <span className="p-count">{t.palette.collectionCount(parent !== null, count)}</span>
            </span>
            {index === cursor && <Kbd accelerator="Enter" />}
          </span>
        </>
      ));
    }
    if (row.kind === 'session') {
      const { session } = row.hit;
      const [home, when] = sessionRowTailParts(row.hit, now);
      const Glyph = SESSION_GLYPHS[sessionIcon(session)];
      return option(row, index, { 'data-testid': 'palette-session', 'data-conversation-id': session.id }, (
        <>
          <Icon icon={Glyph} />
          <span className="p-title ellipsis">
            {highlight(session.title, firstWordMatch(session.title, q))}
          </span>
          {session.agent === 'fake' && <span className="p-fake">{t.palette.sessionFake}</span>}
          <span className="p-meta">
            {/* The home's name gives way, " · when" never does (as a collection row's count). */}
            <span className="p-sub p-where p-session-where">
              <span className="ellipsis">{home}</span>
              <span className="p-count">{when}</span>
            </span>
            {index === cursor && <Kbd accelerator="Enter" />}
          </span>
        </>
      ));
    }
    if (row.kind === 'search') {
      return option(row, index, { 'data-testid': 'palette-search-library' }, (
        <>
          <Icon icon={ListFilter} />
          <span className="p-title ellipsis">
            {(([before, query, after]) => (
              <>
                {before}
                <mark>{query}</mark>
                {after}
              </>
            ))(t.palette.searchLibraryParts(q))}
          </span>
          <span className="p-meta">
            <Kbd accelerator={commandById('library.find').accelerator} />
          </span>
        </>
      ));
    }
    const { command, match } = row.ranked;
    return option(row, index, { 'data-testid': 'palette-item', 'data-command-id': command.id }, (
      <>
        <Icon icon={COMMAND_ICONS[command.id]} />
        <span className="p-title ellipsis">{highlight(paletteLabel(command, platform, state), match)}</span>
        {command.accelerator && (
          <span className="p-meta">
            <Kbd accelerator={command.accelerator} />
          </span>
        )}
      </>
    ));
  };

  return (
    <Dialog className="palette" aria-label={t.palette.dialogLabel} data-testid="palette">
      <div className="p-body" onKeyDownCapture={stopWhileComposing}>
        <div className="p-input">
          <Icon icon={Search} />
          <input
            className="p-field"
            role="combobox"
            aria-label={t.palette.inputLabel}
            aria-autocomplete="list"
            aria-expanded={rows.length > 0}
            aria-controls={rows.length > 0 ? listId : undefined}
            aria-activedescendant={cursor >= 0 ? optionId(cursor) : undefined}
            placeholder={t.palette.placeholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursorKey(null); // every edit puts the cursor back on the first row
            }}
            onKeyDown={onKeyDown}
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            data-testid="palette-input"
          />
          {/* palette.html p-scope: the esc keycap at the end of the input row. */}
          <span className="p-scope" data-testid="palette-esc">
            <Kbd accelerator="Escape" />
          </span>
        </div>
        <div className="p-list">
          {rows.length > 0 && (busy || empty)}
          {rows.length > 0 ? (
            <div role="listbox" id={listId} aria-label={t.palette.listLabel} className="p-options">
              {/* A listbox holds options and groups only: a heading names its group and is no element of its own (role
                  presentation, as RAC's ListBoxSection draws it; axe aria-required-children). */}
              {sections.map((section) => (
                <section
                  key={section.id}
                  role="group"
                  className={section.tail ? 'p-tail' : undefined}
                  aria-labelledby={section.tail ? undefined : `${ids}-${section.id}`}
                  aria-label={section.tail ? section.label : undefined}
                >
                  {!section.tail && (
                    <header className="p-group" id={`${ids}-${section.id}`} role="presentation">
                      {section.label}
                    </header>
                  )}
                  {rows.slice(section.from, section.from + section.count).map((row, i) => renderRow(row, section.from + i))}
                </section>
              ))}
            </div>
          ) : (
            busy || empty
          )}
        </div>
      </div>
      <div role="status" className="visually-hidden" data-testid="palette-status">
        {status}
      </div>
      {/* Key hints for what the keys do now: ↩ names what the cursor row does; with no match (only the search row, or
          nothing) there is nothing to move to (palette.html ?state=none). */}
      <div className="p-foot">
        {rows.length > 0 && !none && (
          <span className="row">
            <Kbd keys={['↑', '↓']} alternatives />
            {t.palette.footMove}
          </span>
        )}
        {cursor >= 0 && (
          <span className="row">
            <Kbd accelerator="Enter" />
            {rows[cursor]!.kind === 'item' || rows[cursor]!.kind === 'collection' || rows[cursor]!.kind === 'session' ? t.palette.footOpen : t.palette.footRun}
          </span>
        )}
        <span className="row">
          <Kbd accelerator="Escape" />
          {t.palette.footClose}
        </span>
        {rows.length > 0 && !none && (
          <>
            <span className="spacer" />
            <span className="row">{t.palette.footHint(example)}</span>
          </>
        )}
      </div>
    </Dialog>
  );
}
