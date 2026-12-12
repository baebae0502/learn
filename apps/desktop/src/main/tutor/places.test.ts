import { describe, expect, it } from 'vitest';
import { newId, type VerifiedCite } from '@learn/domain';
import { placeOfVerified } from './places';

/* One verified cite as the place a source or a proposal is stored at: the answer's end and propose both call this, so neither copies it. */

const REV = newId();
const PDF = { revisionId: REV, kind: 'pdf' } as const;
const time = (durationMs: number | null, media: 'video' | 'audio' = 'video') => ({ revisionId: REV, kind: 'time', media, durationMs }) as const;
const page = (pageIndex: number, para: number | null = null, key: 'A' | 'B' = 'A'): VerifiedCite => ({ key, kind: 'page', pageIndex, para });
const cue = (atMs: number, startMs: number, endMs: number, key: 'A' | 'B' = 'A'): VerifiedCite => ({ key, kind: 'time', atMs, cue: { startMs, endMs } });

describe('placeOfVerified', () => {
  it('a page: its revision, no paragraph and no chunk, the page label', () => {
    const asked: Array<[number, number]> = [];
    expect(placeOfVerified(page(41), PDF, (p, n) => { asked.push([p, n]); return 7; })).toEqual({
      kind: 'page', key: 'A', revisionId: REV, pageIndex: 41, para: null, chunkId: null, label: '42쪽',
    });
    // A page cite names no paragraph, so no stored paragraph is looked for.
    expect(asked).toEqual([]);
  });

  it('a paragraph: the chunk the stored paragraph has, and the page label with the paragraph, a no-break space between', () => {
    const asked: Array<[number, number]> = [];
    expect(placeOfVerified(page(41, 2, 'B'), PDF, (p, n) => { asked.push([p, n]); return 913; })).toEqual({
      kind: 'page', key: 'B', revisionId: REV, pageIndex: 41, para: 2, chunkId: 913, label: '42쪽 ¶3',
    });
    expect(asked).toEqual([[41, 2]]);
    // A paragraph whose row is gone keeps its place, with no chunk.
    expect(placeOfVerified(page(41, 2), PDF, () => null)).toMatchObject({ para: 2, chunkId: null, label: '42쪽 ¶3' });
  });

  it('a time: the cue it met, the media, and the clock written by the material\'s own length (h:mm:ss in a recording of an hour or more)', () => {
    expect(placeOfVerified(cue(1_100_000, 1_099_500, 1_104_000), time(3_130_000, 'audio'), () => null)).toEqual({
      kind: 'time', key: 'A', revisionId: REV, media: 'audio', atMs: 1_100_000, startMs: 1_099_500, endMs: 1_104_000, label: '18:20',
    });
    expect(placeOfVerified(cue(1_100_000, 1_100_000, 1_104_000), time(3_700_000), () => null)).toMatchObject({ label: '0:18:20' });
    expect(placeOfVerified(cue(12_000, 11_000, 14_000), time(60_000), () => null)).toMatchObject({ label: '0:12', media: 'video' });
    // A length not known writes the time by its own size.
    expect(placeOfVerified(cue(12_000, 11_000, 14_000), time(null), () => null)).toMatchObject({ label: '0:12' });
    expect(placeOfVerified(cue(3_720_000, 3_720_000, 3_722_000), time(null), () => null)).toMatchObject({ label: '1:02:00' });
  });

  it('a cite of one kind on a material of the other is no place: null', () => {
    expect(placeOfVerified(page(0), time(60_000), () => 1)).toBeNull();
    expect(placeOfVerified(cue(12_000, 11_000, 14_000), PDF, () => 1)).toBeNull();
  });
});
