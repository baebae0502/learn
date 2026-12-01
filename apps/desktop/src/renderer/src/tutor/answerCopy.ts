import { citationCopyText, formatClock, sourceCiteKey, type Cite, type ItemType, type MaterialKey, type MessageView } from '@learn/domain';
import { t } from '../strings';

/**
 * What the answer is copied as (spec 8.3, 14 "답 복사"): its cites as "(42쪽 ¶3)" or "(B: 42쪽)", the unverified ones as "(출처 없음)", and
 * — when the cites carry keys — the legend under it, "A: <title>", from the titles of the session's materials.
 */
export function answerCopyText(message: Pick<MessageView, 'text' | 'sources'>, durationMs: number, titles: ReadonlyMap<MaterialKey, string>, lengths?: ReadonlyMap<MaterialKey, number>): string {
  const verified = new Set(message.sources.flatMap((s) => sourceCiteKey(s) ?? []));
  // A clock is written by its own material's length, so an hour-long recording of another material is not cut to m:ss by this tab's short one.
  return citationCopyText(message.text, verified, { ...t.tutor.copy, time: (ms, key) => t.tutor.copy.time(formatClock(ms, lengths?.get(key) ?? durationMs)) }, titles);
}

/** What a chip needs to judge a cite against the tab's own material: its kind, its key in the session (null while the thread is not read), its page count and length. */
export interface OwnMaterial {
  kind: ItemType;
  key: MaterialKey | null;
  pageCount: number;
  durationMs: number;
}

/**
 * Whether a cite names a place that is outside the material it is of — judged by this tab's reader, so only for this tab's own material:
 * a cite to another material of the session is not outside because this tab's document is shorter. A tab whose key is not known yet is
 * the first material's.
 */
export function citeOutside(c: Cite, own: OwnMaterial): boolean {
  if (c.key !== (own.key ?? 'A')) return false;
  if (c.kind === 'time') return own.kind === 'pdf' || (own.durationMs > 0 && c.atMs >= own.durationMs);
  return own.kind !== 'pdf' || (own.pageCount > 0 && c.pageIndex >= own.pageCount);
}
