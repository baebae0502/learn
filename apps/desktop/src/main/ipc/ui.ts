import { BrowserWindow, dialog, type MessageBoxOptions, type WebContents } from 'electron';
import { readOrganizeSnapshot } from '@learn/db';
import {
  COMMANDS, Channels, LearnError, SESSION_TARGET, SUBMENUS, TRASH_TARGET, commandContextInput, confirmInput, confirmPurgeInput, emptyInput, itemTarget, showColumnMenuInput, showContextMenuInput, stageInput,
  themeShownInput, toLearnError, uiNativeEditInput,
  type CommandTargetInfo,
} from '@learn/domain';
import { refreshItemAvailability } from '../item-availability';
import { columnMenuEntries, popupColumnMenu } from '../menu/column-menu';
import { contextMenuEntries, kindHasMenu, popupCommandMenu } from '../menu/context-menu';
import { menuNeedsOrganize } from '../menu/submenus';
import { stageControllerOf } from '../video-stage';
import { windowStateOf } from '../window-state';
import type { Handle, IpcDeps } from './register';
import { mainStrings } from '../strings';

export function registerUiIpc(handle: Handle, deps: IpcDeps): void {
  // Resolves when the native menu closes: the picked command with its row's value (the renderer runs it with runPicked) or null.
  handle(Channels.ui.showContextMenu, showContextMenuInput, async (input, event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return null;
    // A kind no registry command lists has no menu: answered before anything is read.
    if (!kindHasMenu(input.kind, COMMANDS, SUBMENUS)) return null;
    // The selection menu and the annotation menu are judged on what they ask about, not on the last reported context, which the renderer's
    // own click (it selects the mark and asks at once) is ahead of (R-X24; the session row's precedent). Nothing is read from the library.
    if (input.kind === 'pdfSelection' || input.kind === 'annotation') {
      const base = { ...deps.uiContext.current(), view: 'viewer' as const, pdfOpen: true, pdfAnnotatable: true };
      const asked = input.kind === 'pdfSelection' ? { ...base, pdfSelection: true } : { ...base, annotationSelected: true };
      const entries = contextMenuEntries(input.kind, COMMANDS, asked, [], process.platform, input.kind === 'annotation' ? { color: input.color, type: input.type } : {});
      if (entries.length === 0) return null;
      return popupCommandMenu(entries, { window, x: input.x, y: input.y });
    }
    const ctx = deps.getContext();
    // The context the menu is judged in: a session row's menu is that of the row with the focus (⌘⌫ is 세션 삭제 there).
    let menuContext = deps.uiContext.current();
    // Collections, tags and who has what: one read, and only when this menu has a submenu built from them or needs its targets.
    const organize = input.kind === 'collection' || input.kind === 'tag' || (input.kind === 'item' && menuNeedsOrganize(COMMANDS, SUBMENUS, 'item')) ? readOrganizeSnapshot(ctx.db) : null;
    let targets: CommandTargetInfo[];
    let itemIds: string[] = [];
    let tagId: string | undefined;
    if (input.kind === 'item') {
      // One query for the whole selection, in the order asked (the old read per id made ⌘A on 10 000 rows 10 000 reads);
      // the menu needs two facts per item, so the rest of an item (metadata, revision, position) is not read.
      let facts = ctx.repo.targetFacts(input.itemIds);
      if (facts.length === 0) return null;
      if (facts.length === 1) {
        // Same check as library.get, so "다시 연결…" shows for a linked file that went missing this session.
        try {
          const item = await refreshItemAvailability(ctx, facts[0]!.id);
          facts = [{ id: item.id, storageMode: item.storageMode, availability: item.availability }];
        } catch (e) {
          console.warn(`[ui] availability check failed: ${toLearnError(e).code}`); // fall back to the stored state
        }
      }
      targets = facts.map((f) => itemTarget(f));
      itemIds = facts.map((f) => f.id);
    } else if (input.kind === 'tab') {
      // The tab's item: a live one with its file re-checked, or one the trash holds (its tab stays, spec 3.8); a purged one has no menu.
      const live = ctx.repo.targetFacts([input.itemId])[0];
      if (live) {
        let facts = live;
        try {
          const item = await refreshItemAvailability(ctx, live.id);
          facts = { id: item.id, storageMode: item.storageMode, availability: item.availability };
        } catch (e) {
          console.warn(`[ui] availability check failed: ${toLearnError(e).code}`);
        }
        targets = [itemTarget(facts)];
      } else {
        const trashed = ctx.repo.trashView().items.find((i) => i.id === input.itemId);
        if (!trashed) return null;
        targets = [itemTarget({ storageMode: trashed.storageMode, availability: trashed.availability, trashed: true })];
      }
      itemIds = [input.itemId];
    } else if (input.kind === 'trash') {
      // The rows the trash still holds (P-10): one restored or purged since the right-click has no menu.
      const view = ctx.repo.trashView();
      const items = new Set(view.items.map((i) => i.id));
      const collections = new Set(view.collections.map((c) => c.id));
      const rows = input.itemIds.filter((id) => items.has(id)).length + input.collectionIds.filter((id) => collections.has(id)).length;
      targets = Array.from({ length: rows }, (): CommandTargetInfo => TRASH_TARGET);
    } else if (input.kind === 'session') {
      // A live session of an item outside the trash (the list shows no other): one deleted or purged since the right-click has no menu.
      const c = ctx.conversations.conversation(input.conversationId);
      if (!c || c.deleted || c.itemTrashed) return null;
      targets = [SESSION_TARGET];
      menuContext = { ...menuContext, sessionFocused: true };
    } else if (input.kind === 'collection') {
      const live = new Set(organize!.collections.map((c) => c.id));
      targets = input.collectionIds.filter((id) => live.has(id)).map((id) => ({ kind: 'collection', id }));
    } else {
      const known = new Map(organize!.tags.map((t) => [t.id, t]));
      const asked = input.tagIds.flatMap((id) => known.get(id) ?? []);
      targets = asked.map((t) => ({ kind: 'tag', id: t.id, hasColor: t.color !== null }));
      tagId = asked[0]?.id;
    }
    if (targets.length === 0) return null;
    const entries = contextMenuEntries(input.kind, COMMANDS, menuContext, targets, process.platform, {
      organize,
      itemIds,
      ...(tagId !== undefined ? { tagId } : {}),
      ...(input.kind === 'tab' && input.active ? { activeTab: true } : {}),
    });
    if (entries.length === 0) return null;
    return popupCommandMenu(entries, { window, x: input.x, y: input.y });
  });

  // The table header's native menu: resolves the column to show or hide, a reset, or null when dismissed. Its items
  // are the column catalogue's; the renderer sends only which columns show and where the pointer is.
  handle(Channels.ui.showColumnMenu, showColumnMenuInput, async ({ visible, locked, x, y }, event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return null;
    return popupColumnMenu(columnMenuEntries(visible, mainStrings.columnMenu.reset, locked), { window, x, y });
  });

  // The main window's command context (ADR-0005 §2): main rebuilds the menu bar from it; other windows are ignored.
  handle(Channels.ui.reportContext, commandContextInput, (ctx, event) => {
    deps.uiContext.report(event.sender, ctx);
  });

  // The current state for a renderer that (re)mounts after the last push; the windowState push stays.
  handle(Channels.ui.windowState, emptyInput, (_input, event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed()) throw new LearnError('NOT_FOUND', mainStrings.windowGone);
    return windowStateOf(window);
  });

  // The video stage (spec 6.6), the main window's only (CHANNEL_KINDS): its controller changes the full screen one step at
  // a time and pushes the stage in windowState; the page draws from that push.
  handle(Channels.ui.stage, stageInput, ({ action }, event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const stage = window && !window.isDestroyed() ? stageControllerOf(window) : undefined;
    if (!stage) throw new LearnError('NOT_FOUND', mainStrings.windowGone);
    stage.request(action);
  });

  // ⌘Z and ⇧⌘Z while a text field has the focus (spec 7.6): the field's own undo, not the note's. Main window only (D5): main undoes a
  // focused settings window or sheet itself, so neither calls this.
  handle(Channels.ui.nativeEdit, uiNativeEditInput, ({ action }, event) => {
    if (action === 'undo') event.sender.undo();
    else event.sender.redo();
  });

  // Sheets hang over the main window only: a sheet (or the settings window) cannot open one over itself.
  const mainWindowOf = (sender: WebContents): BrowserWindow | null => {
    if (!deps.isMainWindow(sender)) throw new LearnError('PERMISSION_DENIED', mainStrings.callerRefused);
    return BrowserWindow.fromWebContents(sender);
  };

  // A native question in the renderer's words (deleting a collection, merging or deleting a tag): a sheet on the main
  // window, the confirming button first and the default, 취소 after it (esc).
  handle(Channels.ui.confirm, confirmInput, async ({ message, detail, confirm, caution }, event) => {
    const parent = mainWindowOf(event.sender);
    if (!parent) return false;
    const ask: MessageBoxOptions = {
      // The caution symbol is for what cannot be undone and loses data; the other questions show the app icon.
      type: caution ? 'warning' : 'none',
      message,
      ...(detail ? { detail } : {}),
      buttons: [confirm, mainStrings.confirmSheet.cancel],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const { response } = await deps.windows.asSheet(parent, () => dialog.showMessageBox(parent, ask));
    return response === 0;
  });

  // 영구 삭제… / 휴지통 비우기… (P-25): the app sheet, not a native message box — that can neither draw a destructive button nor
  // keep 취소 the default. A sheet that went away unanswered is a no.
  // The tutor sessions that go with the items are counted here, by the items the purge takes whatever their trash state (T1a spec
  // 6.2); the sheet hears only the counts.
  handle(Channels.ui.confirmPurge, confirmPurgeInput, async ({ itemIds, ...input }, event) => {
    const parent = mainWindowOf(event.sender);
    if (!parent) return false;
    const count = deps.getContext().conversations.purgeCount({ variant: input.variant, itemIds: itemIds ?? [] });
    // `sessionItems` counts the items with sessions, annotations or check questions (R-D4), so it is set whenever any of them goes. The check
    // questions are counted apart: "필기 N개" counts none (M9b P-12).
    const sessions = count.sessions > 0 ? { sessions: count.sessions } : {};
    const annotations = count.annotations > 0 ? { annotations: count.annotations } : {};
    const cards = count.cards > 0 ? { cards: count.cards } : {};
    const sessionItems = count.sessions + count.annotations + count.cards > 0 ? { sessionItems: count.items } : {};
    const result = await deps.sheets.open(parent, { kind: 'purge', ...input, ...sessions, ...annotations, ...cards, ...sessionItems });
    return result?.kind === 'purge' && result.confirmed;
  });

  handle(Channels.ui.showShortcuts, emptyInput, async (_input, event) => {
    const parent = mainWindowOf(event.sender);
    const ctx = deps.uiContext.current();
    if (parent) await deps.sheets.open(parent, { kind: 'shortcuts', view: ctx.audioOpen === true ? 'audio' : ctx.videoOpen === true ? 'video' : ctx.view });
  });

  // The main-owned app.settings (⌘,) behind the fatal screen's 설정 열기: it needs no library. The main window only
  // (CHANNEL_KINDS): the settings window's own ⌘, is the menu's, which main runs itself.
  handle(Channels.ui.openSettings, emptyInput, (_input, event) => {
    if (!deps.isMainWindow(event.sender)) throw new LearnError('PERMISSION_DENIED', mainStrings.callerRefused);
    deps.windows.openSettings();
  });

  // The pages that draw the theme themselves (the main and the settings window) say when they show a change; the native
  // theme follows them (T13R4-m1). Sheets follow the native theme and report nothing.
  handle(Channels.ui.themeShown, themeShownInput, ({ shade }, event) => {
    if (!deps.isMainWindow(event.sender) && !deps.isSettingsWindow(event.sender)) throw new LearnError('PERMISSION_DENIED', mainStrings.callerRefused);
    deps.theme.shown(event.sender, shade);
  });

  // The settings window is prepared once the main window's page has drawn its first list and gone idle, never while
  // the app is still starting (spec 8). Only the main window's report counts.
  handle(Channels.ui.reportIdle, emptyInput, (_input, event) => {
    if (!deps.isMainWindow(event.sender)) throw new LearnError('PERMISSION_DENIED', mainStrings.callerRefused);
    deps.prepareSettings();
  });
}
