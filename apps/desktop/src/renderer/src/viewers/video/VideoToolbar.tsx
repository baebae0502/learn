import { Camera, MessageSquarePlus } from 'lucide-react';
import { commandById } from '@learn/domain';
import { useCommands } from '../../commands/CommandProvider';
import { Button, IconButton } from '../../ui/Button';
import { Tooltip } from '../../ui/Tooltip';
import { InspectorToggle } from '../../inspector/InspectorToggle';
import { SaveChip } from '../../annotations/SaveChip';
import { t } from '../../strings';
import { cx } from '../../ui/cx';
import { useAnnotate } from '../readerScope';
import { SubtitlesMenu } from './SubtitlesMenu';
import { useVideo } from './videoStore';

/**
 * The video reader's 44 px strip (spec 6.1): the subtitle menu, the time memo button and the save chip, then the right panel's toggle at its right (the title is in the tab). Disabled while the
 * first frame is awaited (design-spec 6: a passing state keeps its controls).
 */
export function VideoToolbar({ disabled, itemId }: { disabled: boolean; itemId: string }) {
  const { run } = useCommands();
  const memo = commandById('video.addMemo');
  const frame = commandById('video.frameMemo');
  // A card being drawn on keeps the playhead where it is: the two buttons that make a memo wait (spec 10.1, mockup ⑥), and an audio has no picture to keep.
  const drawing = useAnnotate((s) => s.frameDrawing !== null);
  const audio = useVideo((s) => s.media === 'audio');
  return (
    <div className={cx('reader-toolbar', 'video-toolbar', disabled && 'is-disabled')} role="toolbar" aria-label={t.video.toolbar} data-testid="video-toolbar">
      <span className="spacer" />
      <SubtitlesMenu isDisabled={disabled} />
      <Tooltip label={memo.label} accelerator={memo.accelerator}>
        <Button variant="plain" size="small" icon={MessageSquarePlus} isDisabled={disabled || drawing} onPress={() => run('video.addMemo')} testId="video-add-memo">
          {t.annotations.memos.button}
        </Button>
      </Tooltip>
      {!audio && <IconButton icon={Camera} label={frame.label} accelerator={frame.accelerator} isDisabled={disabled || drawing} onPress={() => run('video.frameMemo')} testId="video-frame-memo" />}
      <SaveChip itemId={itemId} />
      <span className="toolbar-sep" role="separator" aria-orientation="vertical" />
      <InspectorToggle pending={disabled} />
    </div>
  );
}
