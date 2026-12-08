import { describe, expect, it } from 'vitest';
import type { Cue } from '@learn/domain';
import { activeCues, indexCues } from './activeCues';
const cue = (startMs: number, endMs: number, text = `${startMs}`): Cue => ({ startMs, endMs, text });




describe('speed (spec 14)', () => {
  it('answers ten thousand lookups in a track of twenty thousand cues in under 50 ms', () => {
    const cues = Array.from({ length: 20_000 }, (_, i) => cue(i * 1000, i * 1000 + 1500));
    const ix = indexCues(cues);
    const t0 = performance.now();
    let seen = 0;
    for (let i = 0; i < 10_000; i++) seen += activeCues(ix, (i * 1999) % 20_000_000).length;
    expect(performance.now() - t0).toBeLessThan(50);
    expect(seen).toBeGreaterThan(0);
  });
});
