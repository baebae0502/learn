import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionHit } from '@learn/domain';
import { firstWordMatch } from './highlight';
import { SESSION_SEARCH_DELAY_MS, sessionRowTail, startSessionSearch } from './sessions';

const hit = (over: Partial<SessionHit['session']> = {}, home = '분자생물학 6장', others = 0): SessionHit => ({
  session: { id: 's', itemId: 'home', title: '신호 전달', renamed: false, agent: 'claude', mixedAgents: false, createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:00.000Z', materials: 1 + others, materialTitles: [], ...over },
  home: { id: 'home', title: home, type: 'pdf' },
  others,
});

describe('startSessionSearch (spec 9.2): asks 80 ms after the last keystroke, drops an answer to an older query', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('two inputs within 80 ms ask once, for the last one', async () => {
    const ask = vi.fn(async (_q: string) => [hit()]);
    const got: Array<[string, number]> = [];
    const deliver = (q: string, hits: SessionHit[]) => got.push([q, hits.length]);
    const cancelFirst = startSessionSearch('세', false, ask, deliver);
    vi.advanceTimersByTime(SESSION_SEARCH_DELAY_MS - 1);
    expect(ask).not.toHaveBeenCalled();
    cancelFirst();
    startSessionSearch('세포', false, ask, deliver);
    vi.advanceTimersByTime(SESSION_SEARCH_DELAY_MS - 1);
    expect(ask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ask.mock.calls).toEqual([['세포']]);
    await vi.runAllTimersAsync();
    expect(got).toEqual([['세포', 1]]);
  });

  it('an answer to a query that has been replaced is dropped, the later one is kept', async () => {
    const pending: Array<(h: SessionHit[]) => void> = [];
    const ask = vi.fn(() => new Promise<SessionHit[]>((resolve) => pending.push(resolve)));
    const got: string[] = [];
    const deliver = (q: string) => got.push(q);
    const cancelOld = startSessionSearch('세', false, ask, deliver);
    vi.advanceTimersByTime(SESSION_SEARCH_DELAY_MS);
    cancelOld();
    startSessionSearch('세포', false, ask, deliver);
    vi.advanceTimersByTime(SESSION_SEARCH_DELAY_MS);
    expect(pending).toHaveLength(2);
    pending[1]!([hit()]);
    await vi.runAllTimersAsync();
    pending[0]!([hit({ id: 'old' })]);
    await vi.runAllTimersAsync();
    expect(got).toEqual(['세포']); // positive: the newer answer came; the older one, arriving after it, did not
  });

  it('a window that is held asks nothing, nor does an empty query (positive control: the same call, not held, asks)', async () => {
    const ask = vi.fn(async (_q: string) => [] as SessionHit[]);
    startSessionSearch('세포', false, ask, () => {});
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    expect(ask).toHaveBeenCalledTimes(1);
    startSessionSearch('세포', true, ask, () => {});
    startSessionSearch('', false, ask, () => {});
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS * 3);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a failed ask delivers no rows and does not throw', async () => {
    const got: number[] = [];
    startSessionSearch('세포', false, async () => { throw new Error('x'); }, (_q, hits) => got.push(hits.length));
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    expect(got).toEqual([0]);
  });
});

describe('sessionRowTail (spec 9.2, 14): the home and when, "외 N개" for the other materials', () => {
  const now = new Date(2026, 9, 21, 12, 0);
  const at = (d: Date) => ({ updatedAt: d.toISOString() });
  it('today and yesterday carry the time, an older day only the date', () => {
    expect(sessionRowTail(hit(at(new Date(2026, 9, 21, 9, 31))), now)).toBe('분자생물학 6장 · 오늘 오전 9:31');
    expect(sessionRowTail(hit(at(new Date(2026, 9, 20, 21, 12))), now)).toBe('분자생물학 6장 · 어제 오후 9:12');
    expect(sessionRowTail(hit(at(new Date(2026, 9, 12, 16, 52))), now)).toBe('분자생물학 6장 · 2026. 10. 12.');
  });
  it('others name the count after the home: "외 2개"', () => {
    expect(sessionRowTail(hit(at(new Date(2026, 9, 12, 16, 52)), '분자생물학 6장', 2), now)).toBe('분자생물학 6장 외 2개 · 2026. 10. 12.');
    expect(sessionRowTail(hit(at(new Date(2026, 9, 21, 9, 31)), '분자생물학 6장', 1), now)).toBe('분자생물학 6장 외 1개 · 오늘 오전 9:31');
  });
});

describe('firstWordMatch: the first word of the query marked in a name, nothing when the name lacks it', () => {
  it('marks the first word where the name holds it (ASCII case ignored, code points)', () => {
    expect(firstWordMatch('세포막 신호 전달', '신호 전달')).toMatchObject({ start: 4, end: 6 });
    expect(firstWordMatch('Signal Relay', 'signal')).toMatchObject({ start: 0, end: 6 });
    expect(firstWordMatch('😀 신호', '신호')).toMatchObject({ start: 2, end: 4 });
  });
  it('no mark when the name does not hold the first word (the later words, or the first question, brought it in)', () => {
    expect(firstWordMatch('세포막 전달', '신호 전달')).toBeNull();
    expect(firstWordMatch('신호', '   ')).toBeNull();
  });
});
