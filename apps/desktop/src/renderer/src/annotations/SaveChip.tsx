import { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import { Button as AriaButton, Dialog, DialogTrigger, Focusable, Heading, Popover } from 'react-aria-components';
import { formatTimeOfDay } from '../format';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { showToast } from '../ui/toasts';
import { Tooltip } from '../ui/Tooltip';
import { annotationsStore, useItemAnnotations } from './annotationStore';
import { exportUnsaved } from './flush';
import { chipDelay, chipView, type ChipView, type SaveFailureCause } from './saveView';

/** The chip's view now, re-read once when a young save turns into "saving" (no ticker). */
function useChipView(itemId: string): { view: ChipView; unsaved: number } {
  const save = useItemAnnotations(itemId, (it) => it?.save);
  const [, tick] = useState(0);
  const delay = save ? chipDelay(save, Date.now()) : null;
  useEffect(() => {
    if (delay === null) return;
    const id = setTimeout(() => tick((n) => n + 1), delay);
    return () => clearTimeout(id);
  }, [delay, save]);
  return { view: save ? chipView(save, Date.now()) : { kind: 'none' }, unsaved: save?.unsaved ?? 0 };
}

/**
 * The save-state chip of a reader's toolbar (spec 7.7): nothing until this tab changed a mark, then "저장하는 중" / "저장됨" / "저장하지 못함" in a
 * slot of fixed width, the words hidden (the icon alone) where the toolbar is narrow (`.save-chip` rules in annotations.css). A failure is a
 * button that opens the pop-over with the cause, the count that stays, a temporary export and a retry.
 */
export function SaveChip({ itemId, narrow }: { itemId: string; narrow?: boolean }) {
  const { view, unsaved } = useChipView(itemId);
  // One assertive announcement as the state turns to failed (spec 7.7), not at every render.
  const failed = view.kind === 'failed';
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    setAnnounced(failed ? t.annotations.save.announceFailed : '');
  }, [failed]);
  const s = t.annotations.save;
  return (
    <>
      {view.kind === 'failed' ? (
        <FailedChip itemId={itemId} narrow={narrow === true} cause={view.cause} unsaved={unsaved} />
      ) : view.kind !== 'none' ? (
        <Tooltip label={view.kind === 'saving' ? s.tipSaving : s.tipSaved(formatTimeOfDay(new Date(view.at)))}>
          <Focusable>
            <span className="save-chip" data-state={view.kind} {...(narrow ? { 'data-narrow': '' } : {})} role="status" data-testid="save-chip">
              {view.kind === 'saving' ? <Spinner /> : <Icon icon={Check} size="xs" />}
              <span className="save-chip-text" data-testid="save-chip-text">{view.kind === 'saving' ? s.saving : s.saved}</span>
            </span>
          </Focusable>
        </Tooltip>
      ) : null}
      <span className="visually-hidden" role="alert" aria-live="assertive" data-testid="save-chip-alert">{announced}</span>
    </>
  );
}

function FailedChip({ itemId, cause, unsaved, narrow }: { itemId: string; cause: SaveFailureCause; unsaved: number; narrow: boolean }) {
  const s = t.annotations.save;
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
      <Tooltip label={s.tipFailed}>
        <AriaButton className="save-chip is-failed" data-state="failed" {...(narrow ? { 'data-narrow': '' } : {})} data-testid="save-chip" aria-label={`${s.failed}. ${s.tipFailed}`}>
          <Icon icon={CircleAlert} size="xs" />
          <span className="save-chip-text" data-testid="save-chip-text">{s.failed}</span>
        </AriaButton>
      </Tooltip>
      <Popover className="menu-popover save-panel" placement="bottom end" offset={4} data-testid="save-panel">
        <Dialog className="save-panel-body" aria-labelledby="save-panel-title">
          <Heading slot="title" id="save-panel-title" className="save-panel-title">{s.panelTitle}</Heading>
          <p className="save-panel-cause" data-testid="save-panel-cause">{s.cause[cause]}</p>
          <p className="save-panel-kept" data-testid="save-panel-kept">{s.kept(unsaved)}</p>
          <div className="save-panel-foot">
            <Button size="small" testId="save-export" onPress={() => void doExport()}>{s.export}</Button>
            <Button
              size="small"
              variant="primary"
              autoFocus
              testId="save-retry"
              onPress={() => {
                setOpen(false);
                annotationsStore.getState().retry(itemId);
              }}
            >
              {s.retry}
            </Button>
          </div>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
