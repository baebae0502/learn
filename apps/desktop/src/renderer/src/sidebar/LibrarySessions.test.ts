import { describe, expect, it } from 'vitest';
import type { RecentSessions, SessionSummary } from '@learn/domain';
import { recentGroups } from './LibrarySessions';

const session = { id: 's' } as SessionSummary;

describe('the library sidebar\'s 세션 groups', () => {
  it('carry the item\'s kind from the payload itself, for the glyph of its line', () => {
    const recent: RecentSessions = {
      groups: [
        { item: { id: 'a', title: '녹음', type: 'audio' }, sessions: [session] },
        { item: { id: 'v', title: '강의', type: 'video' }, sessions: [session] },
        { item: { id: 'p', title: '문서', type: 'pdf' }, sessions: [] },
      ],
    };
    expect(recentGroups(recent).map((g) => [g.key, g.type])).toEqual([['a', 'audio'], ['v', 'video']]);
    expect(recentGroups(undefined)).toEqual([]);
  });

  it('a session of several materials is under each of its groups, and each group says its own item', () => {
    const shared = { id: 'shared' } as SessionSummary;
    const recent: RecentSessions = {
      groups: [
        { item: { id: 'a', title: '논문', type: 'pdf' }, sessions: [shared] },
        { item: { id: 'b', title: '강의', type: 'video' }, sessions: [shared, session] },
      ],
    };
    const groups = recentGroups(recent);
    expect(groups.map((g) => [g.key, g.sessions.map((s) => s.id)])).toEqual([['a', ['shared']], ['b', ['shared', 's']]]);
    expect(groups.map((g) => g.itemId)).toEqual(['a', 'b']);
  });
});
