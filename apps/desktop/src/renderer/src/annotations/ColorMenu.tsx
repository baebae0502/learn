import { useState, type CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button as AriaButton, MenuTrigger, Popover } from 'react-aria-components';
import { TAG_COLORS, type AnnotationColor, type InkSize } from '@learn/domain';
import { t } from '../strings';
import { useDisabledReason } from '../ui/disabledReason';
import { Icon } from '../ui/Icon';
import { MENU_SEPARATOR, MenuList, type MenuEntry } from '../ui/MenuButton';
import { Tooltip } from '../ui/Tooltip';
import { colorEntries, sizeEntries } from '../viewers/pdf/annotationToolDefs';
import { useReaderScope } from '../viewers/readerScope';
import { chooseColor } from './chooseColor';
import { setInkSize, useDrawColor, useInkSize } from './drawSettings';

/** The rows of 필기 색 ▾ (spec 5.2): the colour head and its eight, a rule, the size head and its three. */
export function colorMenuEntries(color: AnnotationColor, size: InkSize): MenuEntry<string>[] {
  return [{ header: t.annotations.colorMenu, items: colorEntries(color) }, MENU_SEPARATOR, { header: t.annotations.sizeMenu, items: sizeEntries(size) }];
}

/** What a row of the colour or size lists does (ids `color:N`, `size:N`); false for a row that is neither. */
export function useChooseRow(itemId: string, recolor = true): (id: string) => boolean {
  const tab = useReaderScope().annotate;
  return (id) => {
    const [kind, n] = id.split(':');
    if (kind === 'color') chooseColor(itemId, tab, Number(n) as AnnotationColor, recolor);
    else if (kind === 'size') setInkSize(Number(n) as InkSize);
    else return false;
    return true;
  };
}

/**
 * The 필기 색 button of the tool group (spec 5.1, 5.2): the colour in force as a dot and a ▾; its web pop-up is 232 wide. It is the group's last
 * button, so it takes the group's arrow keys and its disabled state.
 */
export function ColorMenu({ itemId, isDisabled, disabledReason, excludeFromTabOrder, recolor = true }: { itemId: string; isDisabled: boolean; disabledReason?: string | undefined; excludeFromTabOrder?: boolean; recolor?: boolean }) {
  const color = useDrawColor();
  const size = useInkSize();
  const choose = useChooseRow(itemId, recolor);
  const reason = useDisabledReason(isDisabled, disabledReason);
  const [isOpen, setOpen] = useState(false);
  const name = TAG_COLORS[color - 1]!.label;
  const tip = t.annotations.colorTip(name);
  return (
    <>
      <MenuTrigger isOpen={isOpen && !isDisabled} onOpenChange={(open) => setOpen(open && !isDisabled)}>
        <Tooltip label={tip} reason={reason.soft ? disabledReason : undefined}>
          <AriaButton {...reason.controlProps} className="icon-btn with-caret" aria-label={tip} excludeFromTabOrder={excludeFromTabOrder} data-testid="annot-color">
            <span className="swatch-dot" aria-hidden="true" style={{ '--swatch': `var(--tag-${color})` } as CSSProperties} data-color={color} />
            <Icon icon={ChevronDown} size="xs" />
          </AriaButton>
        </Tooltip>
        <Popover className="menu-popover annot-menu" placement="bottom end" offset={4}>
          <MenuList entries={colorMenuEntries(color, size)} onAction={(id) => choose(id)} aria-label={t.annotations.colorMenu} testId="annot-color-list" />
        </Popover>
      </MenuTrigger>
      {reason.description}
    </>
  );
}
