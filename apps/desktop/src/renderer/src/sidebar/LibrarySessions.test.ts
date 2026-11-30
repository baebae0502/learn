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
});
