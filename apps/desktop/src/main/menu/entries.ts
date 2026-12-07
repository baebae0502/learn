import type { MenuItemConstructorOptions, NativeImage } from 'electron';
import { menuItemId, type CommandArgs, type CommandId, type PickedCommand } from '@learn/domain';

/** A row that runs a registry command, with a value when it is one row of a value submenu (spec 9.1). */
export interface CommandEntry {
  id: CommandId;
  label: string;
  enabled: boolean;
  args?: CommandArgs;
  /** 'radio': one of a set (정렬 기준); 'checkbox': a mark that may stand alone (색 태그 ✓, a collection that has the items). */
  type?: 'radio' | 'checkbox';
  checked?: boolean;
  /** A shortcut shown at the right edge and never registered ("1"…"8": the renderer's key map owns the key). */
  hint?: string;
  /** A colour dot (#rrggbb) before the label. */
  dot?: string;
}
/** A row that opens a submenu. It has no command of its own: the first row inside may be the thing itself. */
export interface SubmenuEntry {
  /** The menu item's id when something must find it (a group's head, to switch it in place). */
  id?: string;
  label: string;
  enabled: boolean;
  submenu: MenuEntries;
  dot?: string;
}
/** A row of Electron's own role (복사 in the selection menu): the focused page copies its selection itself, so no command answers it. */
export interface RoleEntry {
  role: 'copy';
  label: string;
  enabled: boolean;
  // Never set: the fields a command row has, so a reader of a row may ask for them without telling the two apart.
  id?: never;
  args?: never;
  type?: never;
  checked?: never;
  dot?: never;
  /** The key drawn at the right edge and never registered (the popup is modal while open and the page's own copy runs the role). */
  hint?: string;
}
export type ContextEntry = CommandEntry | SubmenuEntry | RoleEntry;
export type MenuEntries = ReadonlyArray<ContextEntry | 'separator'>;

export const isSubmenu = (entry: ContextEntry): entry is SubmenuEntry => 'submenu' in entry;
export const isRole = (entry: ContextEntry): entry is RoleEntry => 'role' in entry;
/** The menu item id of a command row (menuItemId: the command's, with its value). */
export const entryItemId = (entry: CommandEntry): string => menuItemId(entry.id, entry.args);

export interface TemplateOptions {
  /** The native image of a colour dot; injected so this module stays free of the Electron runtime. */
  dotIcon?: (hex: string) => NativeImage;
  /** Where the template is shown: the menu bar (key equivalents are live) or a popup (modal while open). Default: a popup. */
  surface?: 'menubar' | 'popup';
  /** The platform, injected (a menu-bar template needs it to decide about hints). */
  platform?: string;
}

/**
 * The native menu template of some rows. A click answers the row's command and value through `pick`; a disabled row
 * answers null (a stubbed popup clicks without asking Electron whether the row is on).
 */
export function entriesToTemplate(entries: MenuEntries, pick: (picked: PickedCommand | null) => void, opts: TemplateOptions = {}): MenuItemConstructorOptions[] {
  return entries.map((entry): MenuItemConstructorOptions => {
    if (entry === 'separator') return { type: 'separator' };
    if (isRole(entry)) return { role: entry.role, label: entry.label, enabled: entry.enabled, ...(entry.hint ? { accelerator: entry.hint, registerAccelerator: false } : {}) };
    const icon = entry.dot !== undefined && opts.dotIcon ? { icon: opts.dotIcon(entry.dot) } : {};
    if (isSubmenu(entry)) {
      return { ...(entry.id ? { id: entry.id } : {}), label: entry.label, enabled: entry.enabled, submenu: entriesToTemplate(entry.submenu, pick, opts), ...icon };
    }
    const menuBar = opts.surface === 'menubar';
    // macOS offers a key without Cmd to the main menu BEFORE the page and ignores registerAccelerator: false, so a menu-bar row with
    // an accelerator would swallow the digit (and keep it out of every text field). Darwin's menu bar therefore shows no hint at all;
    // the renderer's key map owns the digit. Elsewhere the hint is display only.
    const showHint = Boolean(entry.hint) && !(menuBar && opts.platform === 'darwin');
    // A menu-bar row that only shows a key must not run twice (the renderer already ran it). A popup is modal while open, so the
    // page never saw the key: a pick made with the hint's key from a popup is a real pick.
    const dropAccelerator = menuBar && Boolean(entry.hint);
    const picked: PickedCommand = { commandId: entry.id, ...(entry.args ? { args: entry.args } : {}) };
    return {
      id: entryItemId(entry),
      label: entry.label,
      enabled: entry.enabled,
      ...(entry.type ? { type: entry.type, checked: entry.checked === true } : {}),
      ...(showHint ? { accelerator: entry.hint, registerAccelerator: false } : {}),
      ...icon,
      click: (item, _window, event) => pick(item.enabled && !(dropAccelerator && event?.triggeredByAccelerator === true) ? picked : null),
    };
  });
}
