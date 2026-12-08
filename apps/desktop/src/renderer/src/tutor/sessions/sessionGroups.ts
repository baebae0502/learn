import type { SessionSummary } from '@learn/domain';
import { dayKey, formatDay } from '../../format';

/** The day a session belongs to in the list: the local day it was last talked in (the list's order). */
const dayOf = (s: SessionSummary): Date => new Date(s.updatedAt);

/**
 * The reader's 세션 pane (T1a spec 8.9): the sessions by the local day they were last talked in, newest day first, each day's
 * newest first; sessions of the same moment keep the order they came in.
 */
export function sessionGroups(sessions: readonly SessionSummary[], now: Date): Array<{ label: string; sessions: SessionSummary[] }> {
  const ordered = sessions.map((s, i) => ({ s, at: dayOf(s).getTime(), i })).sort((a, b) => b.at - a.at || a.i - b.i);
  const groups: Array<{ key: string; label: string; sessions: SessionSummary[] }> = [];
  for (const { s, at } of ordered) {
    const d = new Date(at);
    const key = dayKey(d);
    const last = groups.at(-1);
    if (last?.key === key) last.sessions.push(s);
    else groups.push({ key, label: formatDay(d, now), sessions: [s] });
  }
  return groups.map(({ label, sessions: list }) => ({ label, sessions: list }));
}

/** The row's glyph (spec 6.11 L29): the fake agent's flask, else one chat bubble or, for a session of several materials, a pair. */
export function sessionIcon(s: Pick<SessionSummary, 'agent' | 'materials'>): 'messages-square' | 'message-square' | 'flask-conical' {
  return s.agent === 'fake' ? 'flask-conical' : s.materials >= 2 ? 'messages-square' : 'message-square';
}

/**
 * The row a delete hands the focus to: the first row after the one acted from that is not a copy of the session itself (a session of
 * several materials has a row under each), else the last such row before it. Null when the acting row is not listed or nothing else is.
 */
export function neighborOf<R extends { conversationId: string; rowKey: string }>(rows: readonly R[], conversationId: string, rowKey: string): R | null {
  const at = rows.findIndex((r) => r.rowKey === rowKey && r.conversationId === conversationId);
  if (at < 0) return null;
  const others = (list: readonly R[]) => list.filter((r) => r.conversationId !== conversationId);
  return others(rows.slice(at + 1))[0] ?? others(rows.slice(0, at)).at(-1) ?? null;
}
