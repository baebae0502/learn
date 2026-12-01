import { describe, expect, it } from 'vitest';
import type { MaterialKey } from '@learn/domain';
import { answerCopyText, citeOutside } from './answerCopy';
import { clockLengths } from './sessionMaterials';

const source = (key: MaterialKey, pageIndex: number, para: number | null) => ({ key, para, pageIndex, atMs: null, frame: false }) as never;
const titles = new Map<MaterialKey, string>([['A', '분자생물학 6장'], ['B', '세포막 강의']]);

describe('the copied answer carries the key legend of the session\'s materials (spec 14 "답 복사")', () => {
  const sources = [source('A', 41, null), source('B', 6, null)];
  const text = '둘 다 맞습니다 [[p42]] 그리고 [[B:p7]]';
  it('a keyed copy ends with "A: <title>" lines for the keys it cites', () => {
    expect(answerCopyText({ text, sources }, 0, titles)).toBe('둘 다 맞습니다 (A: 42쪽) 그리고 (B: 7쪽)\n\nA: 분자생물학 6장\nB: 세포막 강의');
  });
  it('without the titles the same copy has its keys but no legend (the positive control: what CopyAnswer gave before)', () => {
    expect(answerCopyText({ text, sources }, 0, new Map())).toBe('둘 다 맞습니다 (A: 42쪽) 그리고 (B: 7쪽)');
  });
  it('one material cited as A has no keys and no legend, titles or not', () => {
    expect(answerCopyText({ text: '하나만 맞습니다 [[p42]]', sources: [source('A', 41, null)] }, 0, titles)).toBe('하나만 맞습니다 (42쪽)');
  });
});

describe('a cite is "outside" only for the material of this tab (spec 8.3)', () => {
  const page = (key: MaterialKey, pageIndex: number) => ({ key, kind: 'page' as const, pageIndex, para: null });
  const time = (key: MaterialKey, atMs: number) => ({ key, kind: 'time' as const, atMs });
  const pdf = { kind: 'pdf' as const, key: 'A' as MaterialKey | null, pageCount: 10, durationMs: 0 };
  it('a page past the end of this tab\'s own document is outside; another material\'s page is not judged by this tab\'s page count', () => {
    expect(citeOutside(page('A', 10), pdf)).toBe(true);
    expect(citeOutside(page('A', 9), pdf)).toBe(false);
    expect(citeOutside(page('B', 10), pdf)).toBe(false);
    expect(citeOutside(page('B', 99), { ...pdf, key: 'B' })).toBe(true);
  });
  it('a time cite of a PDF tab\'s own material is outside, one of another material is not; in a video the length decides, for its own material only', () => {
    expect(citeOutside(time('A', 1000), pdf)).toBe(true);
    expect(citeOutside(time('B', 1000), pdf)).toBe(false);
    const video = { kind: 'video' as const, key: 'B' as MaterialKey | null, pageCount: 0, durationMs: 60_000 };
    expect(citeOutside(time('B', 61_000), video)).toBe(true);
    expect(citeOutside(time('B', 59_000), video)).toBe(false);
    expect(citeOutside(time('A', 61_000), video)).toBe(false);
  });
  it('a page cite in a video tab is outside for its own material (a recording has no pages); a tab with no key known judges as the first material', () => {
    const video = { kind: 'video' as const, key: 'B' as MaterialKey | null, pageCount: 0, durationMs: 60_000 };
    expect(citeOutside(page('B', 1), video)).toBe(true);
    expect(citeOutside(page('A', 1), video)).toBe(false);
    expect(citeOutside(page('A', 10), { ...pdf, key: null })).toBe(true);
  });
});

describe('a clock is written by the length of its own material (Task 14 carry)', () => {
  const timeSource = (key: MaterialKey, atMs: number) => ({ key, para: null, pageIndex: null, atMs, frame: false }) as never;
  const text = '앞부분 [[B:t1:05:00]] 그리고 [[t0:30]]';
  const sources = [timeSource('B', 3_900_000), timeSource('A', 30_000)];
  it('an hour-long recording of another material keeps its h:mm:ss in the copy while this tab\'s own is m:ss', () => {
    const lengths = new Map<MaterialKey, number>([['A', 600_000], ['B', 7_200_000]]);
    expect(answerCopyText({ text, sources }, 600_000, titles, lengths)).toBe('앞부분 (B: 1:05:00) 그리고 (A: 0:30)\n\nB: 세포막 강의\nA: 분자생물학 6장');
    // The positive control: with the tab's length alone, as it was, the other material's clock reads by the tab's.
    expect(answerCopyText({ text, sources }, 600_000, titles)).toBe('앞부분 (B: 65:00) 그리고 (A: 0:30)\n\nB: 세포막 강의\nA: 분자생물학 6장');
  });
});

describe('the lengths clocks are written by (Task 14 carry)', () => {
  const rows = (...r: Array<[MaterialKey, number | null | undefined]>) => r.map(([key, durationMs]) => ({ key, ...(durationMs === undefined ? {} : { durationMs }) }));
  it('takes each recording\'s length from the thread and this tab\'s own from its reader', () => {
    expect([...clockLengths(rows(['A', null], ['B', 7_200_000], ['C', 90_000]), { key: 'C', durationMs: 95_000 })]).toEqual([['B', 7_200_000], ['C', 95_000]]);
  });
  it('a tab whose key is not known yet is the first material\'s; a length that is none is left out', () => {
    expect([...clockLengths(rows(['A', undefined], ['B', 0]), { key: null, durationMs: 60_000 })]).toEqual([['A', 60_000]]);
    expect([...clockLengths(rows(['A', undefined], ['B', 120_000]), { key: 'A', durationMs: 0 })]).toEqual([['B', 120_000]]);
  });
});
