import { MessageSquarePlus } from 'lucide-react';
import { commandById } from '@learn/domain';
import { useCommands } from '../../commands/CommandProvider';
import { Button } from '../../ui/Button';
import { Tooltip } from '../../ui/Tooltip';
import { InspectorToggle } from '../../inspector/InspectorToggle';
import { SaveChip } from '../../annotations/SaveChip';
import { t } from '../../strings';
import { cx } from '../../ui/cx';
import { SubtitlesMenu } from './SubtitlesMenu';

/**
 * The video reader's 44 px strip (spec 6.1): the subtitle menu, the time memo button and the save chip, then the right panel's toggle at its right (the title is in the tab). Disabled while the
 * first frame is awaited (design-spec 6: a passing state keeps its controls).
 */
export function VideoToolbar({ disabled, itemId }: { disabled: boolean; itemId: string }) {
  const { run } = useCommands();
  const memo = commandById('video.addMemo');
  return (
    <div className={cx('reader-toolbar', 'video-toolbar', disabled && 'is-disabled')} role="toolbar" aria-label={t.video.toolbar} data-testid="video-toolbar">
      <span className="spacer" />
      <SubtitlesMenu isDisabled={disabled} />
      <Tooltip label={memo.label} accelerator={memo.accelerator}>
        <Button variant="plain" size="small" icon={MessageSquarePlus} isDisabled={disabled} onPress={() => run('video.addMemo')} testId="video-add-memo">
          {t.annotations.memos.button}
        </Button>
      </Tooltip>
      <SaveChip itemId={itemId} />
      <span className="toolbar-sep" role="separator" aria-orientation="vertical" />
      <InspectorToggle pending={disabled} />
    </div>
  );
}
