import { describe, expect, it } from 'vitest';
import { checkCitations, citeMarks, type Cite, type CiteMaterial, type CiteMaterials, type CueSpan, type PageRead, type ParagraphFacts, type ReadUnits } from '../src/citations';
import type { MaterialKey } from '../src/tutor';
const cue = (startMs: number, endMs: number): CueSpan => ({ startMs, endMs });

const page = (pageIndex: number, para: number | null = null, key: MaterialKey = 'A'): Cite => ({ key, kind: 'page', pageIndex, para });

const time = (atMs: number, key: MaterialKey = 'A'): Cite => ({ key, kind: 'time', atMs });

const pdf = (pageCount: number, facts: (p: number) => ParagraphFacts | null = () => null): CiteMaterial => ({ kind: 'pdf', pageCount, paragraphs: facts });

const timed = (durationMs: number | null): CiteMaterial => ({ kind: 'time', durationMs });

const mats = (entries: Array<[MaterialKey, CiteMaterial | 'removed' | 'inactive']>): CiteMaterials => new Map(entries);

const units = (pages: PageRead[] = [], cues: Array<[MaterialKey, CueSpan[]]> = []): ReadUnits => ({ pages, cues: new Map(cues) });

const read = (from: number, to: number, key: MaterialKey = 'A', marks = false): PageRead => ({ key, from, to, marks });

const TEXT = 'Attention [[p42]] and [[p1]][[p2]]; `[[p3]]` stays; [[p0]] and [[p1000000]] are not tokens; [[p999999]].\n```\n[[p4]]\n```\nAgain [[p42]].';


describe('checkCitations', () => {
  const A = (m: CiteMaterial): CiteMaterials => mats([['A', m]]);
  it('checks 50 cites against 40 read pages and 2000 cues quickly', () => {
    const cues = Array.from({ length: 2000 }, (_, i) => cue(i * 1500, i * 1500 + 1200));
    const text = Array.from({ length: 50 }, (_, i) => `[[t${Math.floor(i * 55 / 60)}:${String(i * 55 % 60).padStart(2, '0')}]] [[p${i + 1}¶2]]`).join(' ');
    const reads = Array.from({ length: 40 }, (_, i) => read(i, i, 'A', true));
    const t0 = performance.now();
    const check = checkCitations(text, units(reads, [['A', cues]]), A({ kind: 'time', durationMs: 3_000_000 }));
    const ms = performance.now() - t0;
    console.log('[measure] cite-check', ms);
    expect(check.verified.length + check.unverified.length).toBe(100);
    expect(check.verified.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(50);
  });
  it('checks 600 cites in one sweep, not a scan of every cue for every cite: 400 cues each listed 401 times (one window read again and again)', () => {
    const window = Array.from({ length: 400 }, (_, i) => cue(i * 1500, i * 1500 + 1400));
    const cues = window.flatMap((c) => Array.from({ length: 401 }, () => c));
    const text = Array.from({ length: 600 }, (_, n) => `[[t${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}]]`).join(' ');
    const t0 = performance.now();
    const check = checkCitations(text, units([], [['A', cues]]), A(timed(3_600_000)));
    const ms = performance.now() - t0;
    console.log('[measure] time-check 160,400 cues × 600 cites', ms);
    expect(check.verified).toHaveLength(600);
    expect(check.verified[599]).toEqual({ key: 'A', kind: 'time', atMs: 599_000, cue: cue(598_500, 599_900) });
    expect(ms).toBeLessThan(50);
  });
  it('finds the marks of a long answer in one pass — 20k code spans beside 20k cites', () => {
    const n = 20_000;
    const text = `${'`x` [[p1]] '.repeat(n)}${'[[t0:30]] '.repeat(n)}`;
    const t0 = performance.now();
    const marks = citeMarks(text);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(marks).toHaveLength(2 * n);
    expect(marks[0]!.cite).toEqual(page(0));
    expect(marks[2 * n - 1]!.cite).toEqual(time(30_000));
  });
});
