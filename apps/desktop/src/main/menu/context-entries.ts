import { SUBMENUS, commandAvailable, commandLabel, platformAccelerator, type AnnotationColor, type AnnotationType, type CommandContextState, type CommandSpec, type CommandTargetInfo, type ContextMenuKind, type OrganizeSnapshot, type SubmenuSpec } from '@learn/domain';
import type { ContextEntry, MenuEntries } from './entries';
import { mainStrings } from '../strings';
import { groupEntry, valueRows } from './submenus';

// The entries of a native context menu, without the native part (context-menu.ts pops them up): nothing here imports Electron, so
// the evidence run can build the same entries in its own process.

/** What a menu is built from beside the registry and the reported context. */
export interface MenuExtras {
  /** Collections, tags and who has what; null when it was not read (the rows that need it are left out). */
  organize?: OrganizeSnapshot | null;
  /** The items the menu is for, in table order: what the marks of 컬렉션에 추가 ▸ and 색 태그 ▸ are judged on. */
  itemIds?: readonly string[];
  /** The tag a tag menu is for (색 지정 ▸). */
  tagId?: string;
  /** The grouped submenus; the registry's by default. */
  submenus?: readonly SubmenuSpec[];
  /**
   * The annotation menu: the colour of the mark (its row is ✓) and its type, both from the renderer's store (a mark just made may not be saved yet, P-28). A check
   * question is `card`, with no colour: it has neither a colour nor anything to edit.
   */
  color?: AnnotationColor | null;
  type?: AnnotationType | 'card';
  /** A tab menu opened on the shown tab names the keys of its commands; on another tab it shows none (spec 3.4). */
  activeTab?: boolean;
}

/** Whether some registry command (or group) lists this kind: a kind nothing lists answers null without a database read. */
export function kindHasMenu(kind: ContextMenuKind, commands: readonly CommandSpec[], submenus: readonly SubmenuSpec[] = SUBMENUS): boolean {
  return commands.some((c) => c.contextMenu?.kinds.includes(kind)) || submenus.some((s) => s.contextMenu?.kinds.includes(kind));
}

interface Placed {
  group: number;
  order: number;
  entry: ContextEntry | null;
}

/**
 * Registry commands (and grouped submenus) for one kind of native context menu, grouped and ordered, enabled by the
 * shared predicate. `onlyWhenAvailable` commands (다시 연결…) are left out instead of shown disabled (design-spec 7.3). A
 * value submenu (컬렉션에 추가 ▸, 색 지정 ▸) and a group (색 태그 ▸) are rows that open a submenu; one with nothing to
 * list is left out together with the separator it would have needed.
 */
export function contextMenuEntries(
  kind: ContextMenuKind,
  commands: readonly CommandSpec[],
  ctx: CommandContextState,
  targets: readonly CommandTargetInfo[],
  platform: string,
  extras: MenuExtras = {},
): MenuEntries {
  const input = {
    organize: extras.organize ?? null,
    itemIds: extras.itemIds ?? [],
    ...(extras.tagId !== undefined ? { tagId: extras.tagId } : {}),
    ...(extras.color !== undefined && extras.color !== null ? { color: extras.color } : {}),
    context: ctx,
    enabledOf: (c: CommandSpec) => commandAvailable(c, ctx, targets),
  };
  const fromCommands = commands.flatMap((c): Placed[] => {
    const at = c.contextMenu;
    if (!at?.kinds.includes(kind)) return [];
    const enabled = commandAvailable(c, ctx, targets);
    if (!enabled && at.onlyWhenAvailable) return [];
    // 노트 편집 is for marks that carry a note: a pen stroke has none (colour and delete only, spec 6.5), and a memo or a card says 메모 편집.
    if (c.id === 'annotation.edit' && kind === 'annotation' && extras.type === 'ink') return [];
    // A check question has no colour and is not edited once saved (spec 13.8): 필기 삭제 is its menu.
    if ((c.id === 'annotation.edit' || c.id === 'annotation.setColor') && kind === 'annotation' && extras.type === 'card') return [];
    // ⌘⌫ is 영구 삭제… on a trash row (P-11); 열기 says how many tabs when the menu is for several items.
    const label = c.id === 'annotation.edit' && (extras.type === 'memo' || extras.type === 'frame') ? mainStrings.menu.editMemo : commandLabel(c, platform, kind === 'item' ? { ...ctx, selectionCount: targets.length } : ctx);
    // The shown tab's menu names its keys, and a session row's its ⌘⌫ (the key works on the focused row).
    const keyed = (kind === 'tab' && extras.activeTab === true) || kind === 'session';
    // 필기 삭제 names its key (⌫: the key works while the mark is selected).
    const hint = keyed && c.accelerator !== undefined ? { hint: platformAccelerator(c.accelerator, platform) } : kind === 'annotation' && c.key?.code === 'Backspace' ? { hint: 'Backspace' } : {};
    if (c.submenu === undefined) return [{ group: at.group, order: at.order, entry: { id: c.id, label, enabled, ...hint } }];
    const rows = valueRows(c, input, enabled);
    return [{ group: at.group, order: at.order, entry: rows.length === 0 ? null : { label, enabled, submenu: rows } }];
  });
  const fromGroups = (extras.submenus ?? SUBMENUS).flatMap((s): Placed[] =>
    s.contextMenu?.kinds.includes(kind) ? [{ group: s.contextMenu.group, order: s.contextMenu.order, entry: groupEntry(s, commands, input) }] : [],
  );
  const placed = [...fromCommands, ...fromGroups]
    .filter((p): p is Placed & { entry: ContextEntry } => p.entry !== null)
    .sort((a, b) => a.group - b.group || a.order - b.order);
  const out: Array<ContextEntry | 'separator'> = [];
  let group: number | null = null;
  for (const p of placed) {
    if (group !== null && p.group !== group) out.push('separator');
    group = p.group;
    out.push(p.entry);
  }
  // 복사 ⌘C of the selected text: Electron's role, after its own separator (what the page's edit menu gave a selection, P-27).
  if (kind === 'pdfSelection') out.push('separator', { role: 'copy', label: mainStrings.menu.edit.copy, enabled: true, hint: 'CmdOrCtrl+C' });
  return out;
}
