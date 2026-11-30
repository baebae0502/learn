import { describe, expect, it } from 'vitest';
import type { MaterialKey } from '@learn/domain';
import { answerCopyText, citeOutside } from './answerCopy';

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
