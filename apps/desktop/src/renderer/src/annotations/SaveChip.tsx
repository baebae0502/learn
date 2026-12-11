import { useEffect, useRef, useState, type RefObject } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import { Button as AriaButton, Dialog, DialogTrigger, Focusable, Heading, Popover } from 'react-aria-components';
import { formatTimeOfDay } from '../format';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { showToast } from '../ui/toasts';
import { Tooltip } from '../ui/Tooltip';
import { useCommands } from '../commands/CommandProvider';
import { trashActions } from '../trash/actions';
import { annotationsStore, useItemAnnotations } from './annotationStore';
import { exportUnsaved } from './flush';
import { chipDelay, chipView, type ChipView, type SaveFailureCause } from './saveView';

/** The chip's view now, re-read once when a young save turns into "saving" (no ticker). */
function useChipView(itemId: string, where: 'reader' | 'trashed'): { view: ChipView; unsaved: number } {
  const save = useItemAnnotations(itemId, (it) => it?.save);
  const [, tick] = useState(0);
  const delay = save && where === 'reader' ? chipDelay(save, Date.now()) : null;
  useEffect(() => {
    if (delay === null) return;
    const id = setTimeout(() => tick((n) => n + 1), delay);
    return () => clearTimeout(id);
  }, [delay, save]);
  return { view: save ? chipView(save, Date.now(), where) : { kind: 'none' }, unsaved: save?.unsaved ?? 0 };
}

/**
 * The save-state chip of a reader's toolbar (spec 7.7): nothing until this tab changed a mark, then "저장하는 중" / "저장됨" / "저장하지 못함" in a
 * slot of fixed width, the words hidden (the icon alone) where the toolbar is narrow (`.save-chip` rules in annotations.css). A failure is a
 * button that opens the pop-over with the cause, the count that stays, a temporary export and a retry. `trashed`: the tab's item is in the trash
 * (TrashedNotice, which has no toolbar): only the failed chip is drawn, with no slot, and its cause is the trash.
 */
export function SaveChip({ itemId, narrow, trashed, anchorRef }: { itemId: string; narrow?: boolean; trashed?: boolean; anchorRef?: RefObject<HTMLElement | null> }) {
  const { view, unsaved } = useChipView(itemId, trashed === true ? 'trashed' : 'reader');
  // One assertive announcement as the state turns to failed (spec 7.7), not at every render.
  const failed = view.kind === 'failed';
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    setAnnounced(failed ? t.annotations.save.announceFailed : '');
  }, [failed]);
  const s = t.annotations.save;
  // After 다시 시도 the failed chip that held the focus is replaced by its successor (or is gone while the retry runs): the focus goes to the
  // chip's place and not to the body, as soon as a chip stands again.
  const refocus = useRef(false);
  const chipId = `save-chip-${itemId}`;
  useEffect(() => {
    if (!refocus.current || view.kind === 'none') return;
    const el = document.getElementById(chipId);
    if (!el) return;
    if (document.activeElement === null || document.activeElement === document.body || !document.activeElement.isConnected) el.focus();
    if (view.kind !== 'saving') refocus.current = false;
  });
  const tip = view.kind === 'saving' ? s.tipSaving : view.kind === 'saved' ? s.tipSaved(formatTimeOfDay(new Date(view.at))) : '';
  return (
    <>
      {view.kind === 'failed' ? (
        <FailedChip id={chipId} itemId={itemId} narrow={narrow === true} trashed={trashed === true} {...(anchorRef ? { anchorRef } : {})} cause={view.cause} unsaved={unsaved} onRetry={() => void (refocus.current = true)} />
      ) : trashed === true ? null : view.kind !== 'none' ? (
        <Tooltip label={tip}>
          <Focusable>
            <span id={chipId} className="save-chip" data-state={view.kind} {...(narrow ? { 'data-narrow': '' } : {})} role="group" aria-label={tip} data-testid="save-chip">
              {view.kind === 'saving' ? <Spinner /> : <Icon icon={Check} size="xs" />}
              <span className="save-chip-text" data-testid="save-chip-text">{view.kind === 'saving' ? s.saving : s.saved}</span>
            </span>
          </Focusable>
        </Tooltip>
      ) : (
        // The slot is laid out from the start (nothing in the bar moves when the chip first appears), drawn as nothing.
        <span className="save-chip save-chip-slot" aria-hidden="true" {...(narrow ? { 'data-narrow': '' } : {})} data-testid="save-chip-slot" />
      )}
      <span className="visually-hidden" role="alert" aria-live="assertive" data-testid="save-chip-alert">{announced}</span>
    </>
  );
}

function FailedChip({ id, itemId, cause, unsaved, narrow, trashed, anchorRef, onRetry }: { id: string; itemId: string; cause: SaveFailureCause; unsaved: number; narrow: boolean; trashed: boolean; anchorRef?: RefObject<HTMLElement | null>; onRetry: () => void }) {
  const s = t.annotations.save;
  const { env } = useCommands();
  const tip = trashed ? s.tipTrashed : s.tipFailed;
  const [open, setOpen] = useState(false);
  // A second press while the panel is up is ignored; the button stays enabled so the focus stays in the pop-over (esc closes it from there).
  const exporting = useRef(false);
  const doExport = async () => {
    if (exporting.current) return;
    exporting.current = true;
    try {
      await exportUnsaved(itemId);
    } catch (e) {
      showToast({ kind: 'error', title: s.exportFailed, ...(e instanceof Error ? { body: e.message } : {}), testId: 'unsaved-export-failed' });
    } finally {
      exporting.current = false;
    }
  };
  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Tooltip label={tip} balance>
        <AriaButton id={id} className={trashed ? 'save-chip is-failed is-trashed' : 'save-chip is-failed'} data-state="failed" {...(narrow ? { 'data-narrow': '' } : {})} data-testid="save-chip" aria-label={`${s.failed}. ${tip}`}>
          <Icon icon={CircleAlert} size="xs" />
          <span className="save-chip-text" data-testid="save-chip-text">{s.failed}</span>
        </AriaButton>
      </Tooltip>
      {/* The trashed chip's pop-over is placed against the notice and the chip's line together (TrashedNotice's anchor): under the chip when it
          fits, else above the notice with its tile, not over the notice with the tile's top showing above it (Mac critique minor 5: 15 pt in
          a 684-high window). */}
      <Popover className="menu-popover save-panel" placement={trashed ? 'bottom' : 'bottom end'} offset={4} {...(trashed && anchorRef ? { triggerRef: anchorRef } : {})} data-testid="save-panel">
        <Dialog className="save-panel-body" aria-labelledby="save-panel-title">
          <Heading slot="title" id="save-panel-title" className="save-panel-title">{s.panelTitle}</Heading>
          <p className="save-panel-cause ui-prose" data-testid="save-panel-cause">{s.cause[cause]}</p>
          <p className="save-panel-kept ui-prose" data-testid="save-panel-kept">{s.kept(unsaved)}</p>
          <div className="save-panel-foot">
            <Button size="small" testId="save-export" onPress={() => void doExport()}>{s.export}</Button>
            {trashed ? (
              // While the item is in the trash a retry cannot work: the one way on is 복원, which sends the set-aside changes again.
              <Button
                size="small"
                variant="primary"
                autoFocus
                testId="save-restore"
                isDisabled={env.blocked}
                disabledReason={t.common.busy}
                onPress={() => {
                  setOpen(false);
                  void trashActions.restore({ itemIds: [itemId], collectionIds: [] }, { quiet: true });
                }}
              >
                {s.restore}
              </Button>
            ) : (
              <Button
                size="small"
                variant="primary"
                autoFocus
                testId="save-retry"
                onPress={() => {
                  setOpen(false);
                  onRetry();
                  annotationsStore.getState().retry(itemId);
                }}
              >
                {s.retry}
              </Button>
            )}
          </div>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
