import { Eraser, Highlighter, PenLine, StickyNote, Underline, type LucideIcon } from 'lucide-react';
import { TAG_COLORS, commandById, keySpecKeys, type AnnotationColor, type AnnotationTool, type CommandId, type InkSize } from '@learn/domain';
import { t } from '../../strings';
import { MENU_SEPARATOR, type MenuButtonItem, type MenuEntry } from '../../ui/MenuButton';

type DrawTool = Exclude<AnnotationTool, 'select'>;

/** The five buttons of the group, in the mockup's order (spec 5.1). */
export const TOOL_BUTTONS: ReadonlyArray<{ tool: DrawTool; command: CommandId; icon: LucideIcon }> = [
  { tool: 'highlight', command: 'annotate.highlight', icon: Highlighter },
  { tool: 'underline', command: 'annotate.underline', icon: Underline },
  { tool: 'note', command: 'annotate.note', icon: StickyNote },
  { tool: 'pen', command: 'annotate.pen', icon: PenLine },
  { tool: 'eraser', command: 'annotate.eraser', icon: Eraser },
];

/** The icon of the folded button: the tool in force, and the highlighter while nothing is picked (the mockup's folded button). */
export const foldedIcon = (tool: AnnotationTool): LucideIcon => TOOL_BUTTONS.find((b) => b.tool === tool)?.icon ?? Highlighter;

const keyOf = (command: CommandId, platform: string): string => {
  const key = commandById(command).key;
  return key ? keySpecKeys(key, platform).join('') : '';
};

/** A tool button's tooltip (spec 17): its name and key; the one in force adds the way back to the select tool. */
export function toolTip(tool: DrawTool, now: AnnotationTool, platform: string): { label: string; keys: string; hint?: string } {
  const button = TOOL_BUTTONS.find((b) => b.tool === tool)!;
  const keys = keyOf(button.command, platform);
  const label = commandById(button.command).label;
  return now === tool ? { label, keys, hint: `— ${t.annotations.pressAgain}` } : { label, keys };
}

export interface SwatchItem extends MenuButtonItem<string> {
  swatch: string;
}
export interface StrokeItem extends MenuButtonItem<string> {
  stroke: number;
}

/** The eight colour rows (a dot and its name), the colour in force checked. Ids are `color:N`. */
export function colorEntries(color: AnnotationColor): SwatchItem[] {
  return TAG_COLORS.map((c, i) => ({ id: `color:${i + 1}`, label: c.label, swatch: `var(--tag-${i + 1})`, checked: color === i + 1 }));
}

/** The three pen sizes with their preview lines at 1, 2 and 4 px (the pen's pdf point widths, spec 3.3). */
export function sizeEntries(size: InkSize): StrokeItem[] {
  const strokes = [1, 2, 4] as const;
  return strokes.map((stroke, i) => ({ id: `size:${i + 1}`, label: t.annotations.sizes[(i + 1) as InkSize], stroke, checked: size === i + 1 }));
}

/** 필기 ▾'s menu (spec 5.3): the six tools with the one in force checked, then the colour and the size as fly-outs. */
export function foldedEntries(now: { tool: AnnotationTool; color: AnnotationColor; size: InkSize }, platform: string): MenuEntry<string>[] {
  const row = (tool: AnnotationTool, command: CommandId, label: string): MenuButtonItem<string> => ({ id: `tool:${tool}`, label, keys: keyOf(command, platform), checked: now.tool === tool });
  return [
    {
      items: [
        ...TOOL_BUTTONS.map((b) => row(b.tool, b.command, commandById(b.command).label)),
        row('select', 'annotate.select', t.annotations.select),
      ],
    },
    MENU_SEPARATOR,
    { id: 'submenu.color', submenu: true, label: t.annotations.colorMenu, testId: 'annot-color-submenu', items: colorEntries(now.color) },
    { id: 'submenu.size', submenu: true, label: t.annotations.sizeMenu, testId: 'annot-size-submenu', items: sizeEntries(now.size) },
  ];
}

/** The folded button's tooltip line (spec 17): the five tools with their keys. A tool, its key and the dot after it are bound (U+00A0), so a line that must break does it after a dot and none begins with one. */
export const foldedHint = (platform: string): string =>
  '— ' + TOOL_BUTTONS.map((b, i) => `${commandById(b.command).label}\u00a0${keyOf(b.command, platform)}${i < TOOL_BUTTONS.length - 1 ? '\u00a0·' : ''}`).join(' ');
