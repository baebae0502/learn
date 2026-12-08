import { TextQuote } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import { useCommands } from '../../commands/CommandProvider';
import { t } from '../../strings';
import { SoftDisabled } from '../../ui/Button';
import { useDisabledReason, withoutPresses } from '../../ui/disabledReason';
import { Icon } from '../../ui/Icon';
import { Tooltip } from '../../ui/Tooltip';
import { useTutorTab } from '../../tutor/tutorStore';
import { useQuestionOnTheWay } from '../../tutor/useSend';
import { useAnswerComing } from '../../tutor/useSessionThread';
import { useTutorPrefs } from '../../tutor/useTutorPrefs';
import { useVideo } from './videoStore';

const words = t.video.attachCues;

/**
 * 문장 붙이기, the bar under the transcript list (spec 3.4, approved mockup .attach-cues): a line of its own, 40 high, with the button that
 * attaches the marked run ("문장 3개 붙이기"), else the cursor row, else the sentence now — what ⇧⌘A does with the list focused. It is
 * drawn once the tutor is consented to, whether or not the right slot is folded; the press opens the slot, attaches and takes the composer's focus.
 * Without a sentence it is off for want of subtitles (and while they are read, with nothing to say); while an answer comes or a question is on its way it is off as 지금 화면 붙이기 is.
 */
export function AttachCuesBar({ cues }: { cues: 'none' | 'opening' | 'ready' }) {
  const { env } = useCommands();
  const consented = useTutorPrefs().consent !== null;
  const marked = useVideo((s) => s.transcript.marked);
  const conversationId = useTutorTab((s) => s.conversationId);
  const answering = useAnswerComing(conversationId) !== null;
  const onTheWay = useQuestionOnTheWay();
  const waiting = useTutorTab((s) => s.waiting) !== null;
  const receiving = answering || onTheWay || waiting;
  const reason = cues === 'none' ? t.video.noSubtitlesTitle : receiving ? t.tutor.frame.receiving : null;
  const label = marked === null ? words.button : words.marked(marked.to - marked.from + 1);
  // While the sentences are still being read it is off without a reason to give (the list shows its own opening state).
  const disabled = useDisabledReason(reason !== null || cues === 'opening', reason === null ? undefined : words.off(reason));
  if (!consented) return null;
  return (
    <div className="attach-cues">
      <Tooltip label={words.button} accelerator="Shift+CmdOrCtrl+A" reason={reason ?? undefined} placement="top">
        <SoftDisabled>
          <AriaButton
            {...withoutPresses({ onPress: () => env.attach('cues') }, disabled.soft)}
            {...disabled.controlProps}
            className="btn btn-secondary btn-small has-icon"
            data-testid="transcript-attach"
          >
            <Icon icon={TextQuote} size="sm" />
            {label}
          </AriaButton>
        </SoftDisabled>
      </Tooltip>
      {disabled.description}
    </div>
  );
}
