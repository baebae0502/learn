import { useState } from 'react';
import type { CardRecord } from '@learn/domain';
import { t } from '../strings';
import type { ReaderScope } from '../viewers/readerScope';

/** The open answers with `id`'s opened or closed: a new set, the given one untouched. */
export function foldedNext(now: ReadonlySet<string>, id: string, open: boolean): ReadonlySet<string> {
  const next = new Set(now);
  if (open) next.add(id);
  else next.delete(id);
  return next;
}

/** What the reader's polite live region says of a fold (the row's description changes without a word): the answer opened, or the action back. */
export const foldSaid = (card: CardRecord | undefined, open: boolean): string | null =>
  card === undefined ? null : open ? t.annotations.card.answer(card.answer) : t.annotations.card.show;

/**
 * The check questions whose answers are open in a list, by id — the 필기 pane's and the 시간 메모 pane's (spec 13.8): the rows come and go as a
 * list scrolls, the fold stays. `fold` opens or closes one, from its button or Space on its row, and says so through the reader's polite region.
 */
export function useCardFolds(scope: Pick<ReaderScope, 'say'>, cardById: ReadonlyMap<string, CardRecord>): { openCards: ReadonlySet<string>; foldCard(id: string, open: boolean): void } {
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(() => new Set());
  const foldCard = (id: string, open: boolean) => {
    setOpenCards((now) => foldedNext(now, id, open));
    const said = foldSaid(cardById.get(id), open);
    if (said !== null) scope.say.current?.(said);
  };
  return { openCards, foldCard };
}
