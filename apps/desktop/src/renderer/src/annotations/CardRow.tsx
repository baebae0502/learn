import type { JSX } from 'react';
import { ListChecks } from 'lucide-react';
import type { CardRecord } from '@learn/domain';
import { t } from '../strings';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import type { ReaderScope } from '../viewers/readerScope';
import { AnswerFold } from './AnswerFold';

const words = t.annotations.card;
const pane = t.annotations.pane;

/** Spec 13.8: a card row's press — a page card's page from its top, a time card's time (paused, as a memo row's press), the row selected. */
export function pressCardRow(scope: ReaderScope, card: CardRecord): void {
  scope.annotate.getState().patch({ selected: card.id, popover: null, popoverFocus: false });
  const a = card.anchor;
  if (a.kind === 'pdf') {
    // A jump, so back returns to where the reader was (the notes pane's press records one too).
    scope.reader.getState().handle?.jumpToPage(a.pageIndex + 1);
    return;
  }
  if (a.kind === 'video' || a.kind === 'audio') {
    const handle = scope.video.getState().handle;
    handle?.pause();
    handle?.seekTo(a.startMs);
  }
}

/**
 * A check question's row in the 필기 pane (spec 13.8, mockup ③ `check`): `list-checks` 14, the question (4 lines), the folded answer and the tail "확인 문제";
 * no colour bar (a card has no colour). An option of the pane's listbox, kept by `rowKey` like every row: the pane's own handlers take its press, ⌫ and
 * menu, and the fold is the row's (`open`, Space). A screen reader does not reach inside an option, so the option itself carries the fold: its name is
 * the kind and the question (the tail is said by the hidden kind, so it is not read twice), `aria-keyshortcuts` names Space, and its description is the
 * fold's action in the button's own words — "정답 보기", or open "정답 가리기" and "정답 · <정답>".
 */
export function CardRow({ card, rowKey, stop, cursor, focused, selected, flashing, open, onOpenChange }: {
  card: CardRecord;
  rowKey: string;
  stop: boolean;
  cursor: boolean;
  focused: boolean;
  selected: boolean;
  flashing: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
}): JSX.Element {
  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={stop ? 0 : -1}
      className={cx('notes-row', 'card-row', cursor && focused && 'is-cursor', selected && 'is-selected', flashing && 'is-flash')}
      data-testid="notes-row"
      data-row-key={rowKey}
      data-type="check"
      data-id={card.id}
      aria-keyshortcuts="Space"
      aria-description={foldDescription(card.answer, open)}
    >
      <span className="nr-icon">
        <Icon icon={ListChecks} size="sm" />
      </span>
      <div className="nr-body">
        <span className="visually-hidden">{pane.rowKind(pane.kinds.check)}</span>
        <div className="nr-text" data-testid="card-question">
          {card.question}
        </div>
        <AnswerFold answer={card.answer} testId="card-fold" open={open} onOpenChange={onOpenChange} inOption tail={<span className="cr-tail" aria-hidden="true">{words.tail}</span>} />
      </div>
    </div>
  );
}

/** What a check question's option says of its fold (CardRow): the action the fold offers, and the answer while it is open. */
export const foldDescription = (answer: string, open: boolean): string => (open ? `${words.hide}, ${words.answer(answer)}` : words.show);

/**
 * The same question in the 시간 메모 pane (mockup ④ `check`): its clock, `list-checks` in the colour dot's place, the question, the fold and the tail. A
 * list item like the memo rows, whose fold is a button of its own (a Tab stop on the cursor row only); the pane takes its press, ⌫ and menu. Space on
 * the row folds it too (the pane's key, as in the 필기 pane): the row names the key and, as its description, the fold's action and, open, the answer.
 */
export function MemoCardRow({ card, atMs, clock, stop, selected, flashing, open, onOpenChange }: {
  card: CardRecord;
  atMs: number;
  clock: string;
  stop: boolean;
  selected: boolean;
  flashing: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
}): JSX.Element {
  return (
    <div
      role="listitem"
      aria-current={selected ? 'true' : undefined}
      tabIndex={stop ? 0 : -1}
      className={cx('memo-row', 'card-row', selected && 'is-selected', flashing && 'is-flash')}
      data-testid="memo-row"
      data-row-id={card.id}
      data-at={atMs}
      data-kind="card"
      aria-keyshortcuts="Space"
      aria-description={foldDescription(card.answer, open)}
    >
      <span className="mr-time">
        <span className="num">{clock}</span>
        <Icon icon={ListChecks} size="sm" />
      </span>
      <div className="cr-body">
        <div className="mr-text" data-testid="card-question">
          {card.question}
        </div>
        <AnswerFold answer={card.answer} testId="card-fold" open={open} onOpenChange={onOpenChange} tabbable={stop} tail={<span className="cr-tail">{words.tail}</span>} />
      </div>
    </div>
  );
}
