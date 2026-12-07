import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { ColorMenu } from '../../annotations/ColorMenu';
import { pressTool } from '../../annotations/annotateTab';
import { t } from '../../strings';
import { IconButton } from '../../ui/Button';
import { currentPlatform } from '../../ui/platform';
import { useAnnotate, useReaderScope } from '../readerScope';
import { AnnotationsMenu } from './AnnotationsMenu';
import { TOOL_BUTTONS, toolTip } from './annotationToolDefs';

/**
 * The annotation tools of the PDF toolbar (spec 5.1): five 28 px tool buttons and the colour button in one `toolbar` group (arrows move
 * between them), the tool in force pressed; pressing it again goes back to the select tool. `folded` is the narrow reader's one button (5.3).
 * The whole group is disabled while the document opens or cannot take marks.
 */
/** The group's buttons in order (the colour button last). */
const buttonsOf = (group: HTMLElement | null): HTMLElement[] => (group ? Array.from(group.querySelectorAll<HTMLElement>('button')) : []);

export function AnnotationTools({ itemId, usable, reason, folded }: { itemId: string; usable: boolean; reason?: string | undefined; folded: boolean }) {
  const scope = useReaderScope();
  const tool = useAnnotate((s) => s.tool);
  const group = useRef<HTMLDivElement>(null);
  // One tab stop, the arrows between the buttons (a toolbar's roving focus): the group is a toolbar of its own inside the bar, which a
  // react-aria Toolbar would turn into a plain group.
  const [stop, setStop] = useState(0);
  if (folded) return <AnnotationsMenu itemId={itemId} isDisabled={!usable} disabledReason={reason} tool={tool} />;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
    const buttons = buttonsOf(group.current);
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const to = e.key === 'ArrowRight' ? (at + 1) % buttons.length : e.key === 'ArrowLeft' ? (at + buttons.length - 1) % buttons.length : e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    buttons[to]!.focus();
  };
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const at = buttonsOf(group.current).indexOf(e.target as HTMLElement);
    if (at >= 0) setStop(at);
  };
  return (
    <div ref={group} role="toolbar" aria-label={t.annotations.toolsGroup} className="annot-tools" data-testid="annot-tools" data-annot-group="" onKeyDown={onKeyDown} onFocus={onFocus}>
      {TOOL_BUTTONS.map((b, i) => {
        const tip = toolTip(b.tool, tool, currentPlatform());
        return (
          <IconButton
            key={b.tool}
            icon={b.icon}
            label={tip.label}
            keys={tip.keys}
            hint={tip.hint}
            isOn={tool === b.tool}
            aria-pressed={tool === b.tool}
            testId={`annot-tool-${b.tool}`}
            isDisabled={!usable}
            disabledReason={reason}
            excludeFromTabOrder={stop !== i}
            onPress={() => pressTool(scope.annotate, b.tool)}
          />
        );
      })}
      <ColorMenu itemId={itemId} isDisabled={!usable} disabledReason={reason} excludeFromTabOrder={stop !== TOOL_BUTTONS.length} />
    </div>
  );
}
