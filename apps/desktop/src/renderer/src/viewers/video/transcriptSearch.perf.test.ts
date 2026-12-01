import { describe, expect, it } from 'vitest';
import type { Cue } from '@learn/domain';
import { findInCues } from './transcriptSearch';
const cue = (text: string, i = 0): Cue => ({ startMs: i * 1000, endMs: i * 1000 + 800, text });


describe('findInCues (spec 7.4)', () => {
  it('searches 2,000 cues in under 20 ms', () => {
    const cues = Array.from({ length: 2000 }, (_, i) => cue(`${i}번째 문장: 세포막의 운반 단백질은 농도 기울기를 거슬러 물질을 옮깁니다. Café ${i}`, i));
    findInCues(cues, '단백질');
    // The best of three: a collection pause in one run says nothing of the search.
    const runs = [0, 1, 2].map(() => {
      const t = performance.now();
      const hits = findInCues(cues, '단백질은');
      expect(hits).toHaveLength(2000);
      return performance.now() - t;
    });
    expect(Math.min(...runs)).toBeLessThan(20);
  });
});
