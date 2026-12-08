import { useRef } from 'react';
import { CircleAlert } from 'lucide-react';
import type { SheetPayload } from '@learn/domain';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { resolveSheet } from './SheetApp';
import { useScrollRegion } from './scrollRegion';
import { useSheetKeys } from './sheetKeys';

export type UnsavedPayload = Extract<SheetPayload, { kind: 'unsavedAnnotations' }>;

/**
 * Quitting or closing the window with annotations that could not be saved (spec 7.8, mockup dialogs ⑧). 취소 is the default and esc;
 * 끝내기 (danger, left) lets go; 임시 내보내기… is answered to main, which runs one save panel per item and shows this sheet again.
 */
export function UnsavedAnnotationsSheet({ payload }: { payload: UnsavedPayload }) {
  const s = t.annotations.unsavedSheet;
  const answer = (choice: 'quit' | 'cancel' | 'export') => resolveSheet({ kind: 'unsavedAnnotations', choice });
  const keys = useSheetKeys(() => answer('cancel'), () => answer('cancel'));
  const body = useRef<HTMLDivElement>(null);
  const region = useScrollRegion(body, 'sheet-title');
  const title = s.title(payload.count);
  return (
    <div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="sheet-title" aria-describedby="sheet-text" data-sheet-root="" data-kind="unsavedAnnotations" data-testid="sheet-root" {...keys}>
      <div className="d-title">
        <span className="badge-icon warning">
          <Icon icon={CircleAlert} />
        </span>
        <h2 id="sheet-title" className="ui-balance" data-testid="unsaved-title" title={title}>
          {title}
        </h2>
      </div>
      <div className="d-body" ref={body} {...region}>
        <p className="d-text ui-prose" id="sheet-text" data-testid="unsaved-text">
          {s.body}
        </p>
      </div>
      <div className="d-foot">
        <Button variant="plain-danger" leading testId="unsaved-quit" onPress={() => answer('quit')}>
          {s.quit}
        </Button>
        <span className="spacer" />
        <Button variant="secondary" testId="unsaved-export" onPress={() => answer('export')}>
          {s.export}
        </Button>
        <Button variant="primary" autoFocus testId="unsaved-cancel" onPress={() => answer('cancel')}>
          {s.cancel}
        </Button>
      </div>
    </div>
  );
}
