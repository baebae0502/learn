import type { SheetPayload } from '@learn/domain';
import { t } from '../strings';

export type PurgePayload = Extract<SheetPayload, { kind: 'purge' }>;

/** The purge sheet's words for a payload (P-25, spec 4.5 as the owner approved it): what goes, what stays, the verb. */
export function purgeText(p: PurgePayload): { title: string; body: string; verb: string } {
  const s = t.sheets.purge;
  const text = (body: string) => withSessions(body, p);
  switch (p.variant) {
    case 'items':
      return { title: s.titleItems(p.items, p.name), body: text(s.bodyItems), verb: s.purge };
    case 'collections':
      return { title: s.titleCollections(p.collections, p.name), body: text(s.bodyCollections), verb: s.purge };
    case 'mixed':
      return { title: s.titleMixed(p.items, p.collections), body: text(s.bodyMixed), verb: s.purge };
    case 'empty':
      return { title: s.titleEmpty, body: text(s.bodyEmpty(s.what(p.items, p.collections))), verb: s.empty };
  }
}

/** The text, and after it what goes with the items when main counted some: their annotations and tutor sessions (M9a spec 17, T1a spec 6.2, 13). */
function withSessions(body: string, p: PurgePayload): string {
  const s = t.sheets.purge;
  const annotations = p.annotations ?? 0;
  const sessions = p.sessions ?? 0;
  if (annotations + sessions === 0) return body;
  const parts = annotations > 0 && sessions > 0 ? `${s.annotations(annotations)}${s.and} ${s.sessions(sessions)}` : annotations > 0 ? s.annotations(annotations) : s.sessions(sessions);
  const sentence = p.variant === 'empty' ? s.goesWithTrash(parts) : p.items === 1 ? s.goesWithOne(parts) : s.goesWithMany(p.sessionItems ?? 0, parts);
  return `${body} ${sentence}`;
}
