import { useId, useState, type JSX, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import { t } from '../strings';
import { Icon } from '../ui/Icon';

const words = t.annotations.card;
const BUTTON = 'btn btn-plain btn-small has-icon leading answer-fold-btn';

/**
 * A check question's answer, folded (the reader answers first): "정답 보기" (chevron-right) opens "정답 · <정답>" under it, "정답 가리기"
 * (chevron-down) folds it again; the proposal card's and the list rows' alike (spec 13.5, 13.8). The answer is the model's words, drawn as a text node.
 * It keeps its own state unless `open` is given (a virtual list keeps its rows' folds, which come and go as it scrolls); `onOpenChange` hears each press.
 * `tail`: what stands at the line's end (a row's "확인 문제"). `inOption`: inside a listbox's option, which may hold no focusable control (axe
 * nested-interactive) and whose children a screen reader does not reach (they are presentational): the fold is then a pointer's press target only,
 * hidden from the accessibility tree, and the option carries it — Space on the row folds it, `aria-keyshortcuts` names the key, the option's
 * description says the action and, open, the answer (CardRow). `tabbable`: whether the button is a Tab stop (a roving list gives its rows' buttons one
 * only on the cursor row).
 */
export function AnswerFold({ answer, testId, open: given, onOpenChange, tail, inOption = false, tabbable = true }: {
  answer: string;
  testId: string;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  tail?: ReactNode;
  inOption?: boolean;
  tabbable?: boolean;
}): JSX.Element {
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const id = useId();
  const toggle = () => {
    if (given === undefined) setOwn(!open);
    onOpenChange?.(!open);
  };
  const face = (
    <>
      <Icon icon={open ? ChevronDown : ChevronRight} size="xs" />
      {open ? words.hide : words.show}
    </>
  );
  return (
    <div className="answer-fold" data-testid={testId} data-open={open ? '' : undefined} aria-hidden={inOption ? true : undefined}>
      <div className="af-line">
        {inOption ? (
          // No key handler and no tab stop, on purpose: the option it is in has the focus and folds it with Space (see above).
          <span
            role="button"
            className={BUTTON}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            data-testid={`${testId}-toggle`}
            onClick={(e) => {
              // The fold is not the row's press (that goes to the question's place).
              e.stopPropagation();
              toggle();
            }}
          >
            {face}
          </span>
        ) : (
          <AriaButton className={BUTTON} aria-expanded={open} aria-controls={open ? id : undefined} excludeFromTabOrder={!tabbable} onPress={toggle} data-testid={`${testId}-toggle`}>
            {face}
          </AriaButton>
        )}
        {tail}
      </div>
      {open && (
        <div id={id} className="af-answer" data-testid={`${testId}-answer`}>
          {words.answer(answer)}
        </div>
      )}
    </div>
  );
}
