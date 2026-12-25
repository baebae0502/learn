import { ColorMenu } from '../../annotations/ColorMenu';
import { pressTool } from '../../annotations/annotateTab';
import { useToolRoving } from '../../annotations/useToolRoving';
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
export function AnnotationTools({ itemId, usable, reason, folded }: { itemId: string; usable: boolean; reason?: string | undefined; folded: boolean }) {
  const scope = useReaderScope();
  const tool = useAnnotate((s) => s.tool);
  const { group, onKeyDown, onFocus, tabbable } = useToolRoving();
  if (folded) return <AnnotationsMenu itemId={itemId} isDisabled={!usable} disabledReason={reason} tool={tool} />;
  return (
    <div ref={group} role="toolbar" aria-label={t.annotations.toolsGroup} className="annot-tools" data-testid="annot-tools" data-annot-group="" data-arrow-group="" onKeyDown={onKeyDown} onFocus={onFocus}>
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
            excludeFromTabOrder={!tabbable(i)}
            onPress={() => pressTool(scope.annotate, b.tool)}
          />
        );
      })}
      <ColorMenu itemId={itemId} isDisabled={!usable} disabledReason={reason} excludeFromTabOrder={!tabbable(TOOL_BUTTONS.length)} />
    </div>
  );
}
