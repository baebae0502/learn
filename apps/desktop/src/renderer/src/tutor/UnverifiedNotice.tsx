import { CircleHelp } from 'lucide-react';
import type { CitationCheck } from '@learn/domain';
import { t } from '../strings';
import { unverifiedBody } from './failureCopy';
import { SendingButton, TutorNotice } from './TurnFailure';

const { unverified: words } = t.tutor;

/**
 * Under an answer that cited pages it did not read in its turn (spec 7, 8.3; mockup ?state=6): "인용 n개를 확인하지 못했습니다", what that
 * means, and 원문 근거로 다시 묻기 (`full`: the thread's last answer, with such a page inside the document — failureCopy.unverifiedForm).
 * Otherwise (`outside`: a time material's last answer with only times past its end — the cause, no button; `title`: an older answer, the asked-again turn after it, only pages past the last) the title line alone: the fact stays, the
 * chips keep their 출처 없음.
 */
export function UnverifiedNotice({ check, form, onReground }: { check: Pick<CitationCheck, 'unverified'>; form: 'title' | 'full' | 'outside'; onReground(): void }) {
  // The words come from what main judged: pages alone, times alone or paragraphs and mixes say their own; with every cite outside, the cause.
  const body = unverifiedBody(check, form);
  return (
    <TutorNotice icon={CircleHelp} tone="warning" title={words.title(check.unverified.length)} brief={form === 'title'} testId="tutor-unverified" data={{ 'data-form': form }}>
      <div className="nt-text">{body}</div>
      {form === 'full' && (
        <div className="nt-actions">
          <SendingButton label={words.reground} onPress={onReground} testId="tutor-reground" />
        </div>
      )}
    </TutorNotice>
  );
}
