import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionHit } from '@learn/domain';
import { firstWordMatch } from './highlight';
import { SESSION_SEARCH_DELAY_MS, sessionRowTail, sessionRowTailParts, startSessionSearch, syncSessionHits } from './sessions';

const plain = (text: string) => text.replace(/\u00a0/g, ' ');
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
    expect(plain(sessionRowTail(hit(at(new Date(2026, 9, 21, 9, 31))), now))).toBe('분자생물학 6장 · 오늘 오전 9:31');
    expect(plain(sessionRowTail(hit(at(new Date(2026, 9, 20, 21, 12))), now))).toBe('분자생물학 6장 · 어제 오후 9:12');
    expect(plain(sessionRowTail(hit(at(new Date(2026, 9, 12, 16, 52))), now))).toBe('분자생물학 6장 · 2026. 10. 12.');
  });
  it('others name the count after the home: "외 2개"', () => {
    expect(plain(sessionRowTail(hit(at(new Date(2026, 9, 12, 16, 52)), '분자생물학 6장', 2), now))).toBe('분자생물학 6장 외 2개 · 2026. 10. 12.');
    expect(plain(sessionRowTail(hit(at(new Date(2026, 9, 21, 9, 31)), '분자생물학 6장', 1), now))).toBe('분자생물학 6장 외 1개 · 오늘 오전 9:31');
  });
});

describe('sessionRowTailParts: only the home\'s name gives way — "외 2개" and the day are one piece', () => {
  const now = new Date(2026, 9, 21, 12, 0);
  it('the count is in the part that stays, joined to its number by a no-break space', () => {
    const many = hit({ updatedAt: new Date(2026, 9, 12, 16, 52).toISOString() }, '긴 제목', 2);
    expect(sessionRowTailParts(many, now)).toEqual(['긴 제목', ' 외\u00a02개 · 2026. 10. 12.']);
    expect(sessionRowTailParts(hit({ updatedAt: new Date(2026, 9, 12, 16, 52).toISOString() }, '긴 제목', 0), now)).toEqual(['긴 제목', ' · 2026. 10. 12.']);
  });
});

describe('syncSessionHits: the rows an edit leaves (the rule of useSessionHits)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const named = (id: string) => hit({ id });

  it('typing keeps the previous rows until the new answer replaces them; a late answer for an older query is still dropped', async () => {
    const shown: string[][] = [];
    const set = (hits: SessionHit[]) => shown.push(hits.map((h) => h.session.id));
    const pending = new Map<string, (h: SessionHit[]) => void>();
    const ask = (q: string) => new Promise<SessionHit[]>((resolve) => pending.set(q, resolve));
    let end = syncSessionHits('배', false, ask, set);
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    pending.get('배')!([named('first')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toEqual([['first']]);
    // The next characters: nothing is set while their answers are on their way (the last rows stay).
    end();
    end = syncSessionHits('배율', false, ask, set);
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    end();
    end = syncSessionHits('배율은', false, ask, set);
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    expect(shown).toEqual([['first']]);
    // The older query's answer comes late and is dropped; the current one's replaces the rows.
    pending.get('배율')!([named('stale')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toEqual([['first']]);
    pending.get('배율은')!([named('second')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toEqual([['first'], ['second']]);
  });

  it('an empty field or a held window clears the rows at once (positive control: the same rows were kept by a query before)', async () => {
    const shown: number[] = [];
    const set = (hits: SessionHit[]) => shown.push(hits.length);
    const ask = async () => [named('a')];
    const end = syncSessionHits('배', false, ask, set);
    await vi.advanceTimersByTimeAsync(SESSION_SEARCH_DELAY_MS);
    expect(shown).toEqual([1]);
    end();
    syncSessionHits('', false, ask, set);
    expect(shown).toEqual([1, 0]);
    syncSessionHits('배', true, ask, set);
    expect(shown).toEqual([1, 0, 0]);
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
