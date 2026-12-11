import { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { commandById } from '@learn/domain';
import { useCommands } from '../commands/CommandProvider';
import { t } from '../strings';
import { trashActions } from '../trash/actions';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Notice';
import { SaveChip } from '../annotations/SaveChip';

/**
 * The item went to the trash while open (spec 4.6, reader-pdf.html?state=trashed): a neutral notice on the stage — nothing is
 * broken, the user moved it. 복원 opens it here again (quietly: the reader coming back says it); or back to the library.
 * Annotations of this tab that could not be saved (a save that landed after the trash is refused) keep their failed chip here, on
 * its own line under the notice, with its 임시 내보내기 and 복원: the tab has no toolbar now, and they would otherwise be lost without a word.
 */
export function TrashedNotice({ itemId }: { itemId: string }) {
  const { env, run, isEnabled } = useCommands();
  // The notice with the chip's line under it, as one box: the chip's pop-over is placed against it (SaveChip).
  const anchorRef = useRef<HTMLDivElement>(null);
  return (
    <div className="reader-stage">
      <div className="stage-center">
        <div className="trashed-wrap">
        <Notice
          icon={Trash2}
          title={t.trash.reader.title}
          testId="reader-trashed"
          actions={
            <>
              <Button variant="primary" testId="reader-trashed-restore" isDisabled={env.blocked} disabledReason={t.common.busy} onPress={() => void trashActions.restore({ itemIds: [itemId], collectionIds: [] }, { quiet: true })}>
                {commandById('item.restore').label}
              </Button>
              <Button testId="reader-trashed-back" isDisabled={!isEnabled('nav.back')} disabledReason={t.common.busy} onPress={() => run('nav.back')}>
                {t.reader.backToLibrary}
              </Button>
            </>
          }
        >
          {t.trash.reader.body}
        </Notice>
        {/* Its own line under the notice, outside the notice's status: out of the flow, so its coming and going moves nothing. */}
        <div className="trashed-chip-line" data-testid="trashed-chip-line">
          <SaveChip itemId={itemId} trashed anchorRef={anchorRef} />
        </div>
        <div ref={anchorRef} className="trashed-anchor" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
