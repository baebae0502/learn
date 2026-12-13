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

/**
 * The text, and after it what goes with the items when main counted some: their annotations, their check questions apart (no 필기 — M9b P-12; the
 * 필기 pane's words) and tutor sessions (M9a spec 17, T1a spec 6.2, 13). Two parts are joined by 와, three by a comma and then 와.
 */
function withSessions(body: string, p: PurgePayload): string {
  const s = t.sheets.purge;
  const parts = [
    ...((p.annotations ?? 0) > 0 ? [s.annotations(p.annotations!)] : []),
    ...((p.cards ?? 0) > 0 ? [t.annotations.pane.checkCount(p.cards!)] : []),
    ...((p.sessions ?? 0) > 0 ? [s.sessions(p.sessions!)] : []),
  ];
  if (parts.length === 0) return body;
  const listed = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')}${s.and} ${parts.at(-1)!}`;
  const sentence = p.variant === 'empty' ? s.goesWithTrash(listed) : p.items === 1 ? s.goesWithOne(listed) : s.goesWithMany(p.sessionItems ?? 0, listed);
  return `${body} ${sentence}`;
}
