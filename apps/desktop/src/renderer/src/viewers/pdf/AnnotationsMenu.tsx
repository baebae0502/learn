import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button as AriaButton, MenuTrigger, Popover } from 'react-aria-components';
import type { AnnotationTool } from '@learn/domain';
import { useChooseRow } from '../../annotations/ColorMenu';
import { useDrawColor, useInkSize } from '../../annotations/drawSettings';
import { t } from '../../strings';
import { useDisabledReason } from '../../ui/disabledReason';
import { Icon } from '../../ui/Icon';
import { MenuList } from '../../ui/MenuButton';
import { currentPlatform } from '../../ui/platform';
import { Tooltip } from '../../ui/Tooltip';
import { useReaderScope } from '../readerScope';
import { foldedEntries, foldedIcon, foldedHint } from './annotationToolDefs';

/**
 * 필기 ▾ (spec 5.3, step 1 of the fold): the group's five tools in one 44 px button of the tool in force and a caret. "필기" is its name and
 * its tooltip; its menu is the six tools (the one in force checked), then the colour and the size as fly-outs.
 */
export function AnnotationsMenu({ itemId, isDisabled, disabledReason, tool }: { itemId: string; isDisabled: boolean; disabledReason?: string | undefined; tool: AnnotationTool }) {
  const scope = useReaderScope();
  const color = useDrawColor();
  const size = useInkSize();
  const chooseRow = useChooseRow(itemId);
  const reason = useDisabledReason(isDisabled, disabledReason);
  const [isOpen, setOpen] = useState(false);
  const onAction = (id: string) => {
    if (chooseRow(id)) return;
    const [kind, name] = id.split(':');
    // A row is a choice, not a toggle: the tool already on stays on (the buttons and keys toggle).
    if (kind === 'tool') scope.annotate.getState().patch({ tool: name as AnnotationTool });
  };
  return (
    <>
      <MenuTrigger isOpen={isOpen && !isDisabled} onOpenChange={(open) => setOpen(open && !isDisabled)}>
        <Tooltip label={t.annotations.folded} hint={foldedHint(currentPlatform())} reason={reason.soft ? disabledReason : undefined}>
          <AriaButton {...reason.controlProps} className="icon-btn with-caret annot-folded" aria-label={t.annotations.folded} data-on={tool !== 'select' ? '' : undefined} data-testid="annot-folded">
            <Icon icon={foldedIcon(tool)} size="md" />
            <Icon icon={ChevronDown} size="xs" />
          </AriaButton>
        </Tooltip>
        <Popover className="menu-popover annot-menu" placement="bottom end" offset={4}>
          <MenuList entries={foldedEntries({ tool, color, size }, currentPlatform())} onAction={onAction} aria-label={t.annotations.folded} testId="annot-folded-list" />
        </Popover>
      </MenuTrigger>
      {reason.description}
    </>
  );
}
