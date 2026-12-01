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

/**
 * What an edit of the field does to the rows: an empty query or a held window clears them at once; any other query keeps the last answer's
 * rows until its own answer replaces them, so the list holds still while typing (no notice, no jump of the cursor). Returns what ends the ask.
 */
export function syncSessionHits(
  query: string,
  blocked: boolean,
  ask: (query: string) => Promise<SessionHit[]>,
  setHits: (hits: SessionHit[]) => void,
): () => void {
  if (blocked || query === '') {
    setHits(NO_HITS);
    return () => {};
  }
  return startSessionSearch(query, blocked, ask, (_q, hits) => setHits(hits));
}

/** Spec 9.2: the sessions whose name or first question hold every word of `query` — the last answer's, until the next one comes; none while the window is held or the field is empty. */
export function useSessionHits(query: string, blocked: boolean): SessionHit[] {
  const [hits, setHits] = useState<SessionHit[]>(NO_HITS);
  useEffect(() => syncSessionHits(query, blocked, (q) => unwrap(api().sessions.search({ query: q })), setHits), [query, blocked]);
  // The effect clears after the render that empties the field: this frame already shows none.
  return blocked || query === '' ? NO_HITS : hits;
}

/** The two parts of a row's secondary text: the home's name, which gives way, and " 외 N개 · when" (the count only with other materials), which never does. */
export function sessionRowTailParts(hit: SessionHit, now: Date): [string, string] {
  return [hit.home.title, t.palette.sessionRest(hit.others, formatDate(hit.session.updatedAt, now))];
}

/** "<집 제목> · 오늘 오전 9:31" · "<집 제목> 외 2개 · 2026. 10. 12.". */
export function sessionRowTail(hit: SessionHit, now: Date): string {
  return sessionRowTailParts(hit, now).join('');
}
