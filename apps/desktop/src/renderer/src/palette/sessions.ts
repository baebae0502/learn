import { useEffect, useState } from 'react';
import type { SessionHit } from '@learn/domain';
import { api, unwrap } from '../api';
import { formatDate } from '../format';
import { t } from '../strings';

/** Spec 9.2: the palette asks this long after the last keystroke. */
export const SESSION_SEARCH_DELAY_MS = 80;
const NO_HITS: SessionHit[] = [];

/**
 * Asks for the sessions of `query` once the delay has passed, unless the window is held or the query is empty (nothing is asked then).
 * Returns what ends it: after it, nothing is asked and an answer still on its way is not delivered, so a late answer to an older query
 * never reaches the rows. A failed ask delivers no rows.
 */
export function startSessionSearch(
  query: string,
  blocked: boolean,
  ask: (query: string) => Promise<SessionHit[]>,
  deliver: (query: string, hits: SessionHit[]) => void,
): () => void {
  if (blocked || query === '') return () => {};
  let live = true;
  const timer = setTimeout(() => {
    ask(query).then(
      (hits) => live && deliver(query, hits),
      () => live && deliver(query, NO_HITS),
    );
  }, SESSION_SEARCH_DELAY_MS);
  return () => {
    live = false;
    clearTimeout(timer);
  };
}

/** Spec 9.2: the sessions whose name or first question hold every word of `query`; none while the window is held or before the answer to this very query. */
export function useSessionHits(query: string, blocked: boolean): SessionHit[] {
  const [answer, setAnswer] = useState<{ query: string; hits: SessionHit[] } | null>(null);
  useEffect(
    () => startSessionSearch(query, blocked, (q) => unwrap(api().sessions.search({ query: q })), (q, hits) => setAnswer({ query: q, hits })),
    [query, blocked],
  );
  // An answer is the rows of its own query only: another query's rows would be marked for words they were not found by.
  return !blocked && answer !== null && answer.query === query ? answer.hits : NO_HITS;
}

/** The two parts of a row's secondary text: the home (with "외 N개" for the other materials), and "· when" that is never shortened. */
export function sessionRowTailParts(hit: SessionHit, now: Date): [string, string] {
  return [t.palette.sessionHome(hit.home.title, hit.others), t.palette.sessionWhen(formatDate(hit.session.updatedAt, now))];
}

/** "<집 제목> · 오늘 오전 9:31" · "<집 제목> 외 2개 · 2026. 10. 12.". */
export function sessionRowTail(hit: SessionHit, now: Date): string {
  return sessionRowTailParts(hit, now).join('');
}
