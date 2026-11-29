import { describe, expect, it } from 'vitest';
import { checkCitations, checkStoredTimes, citationCopyText, citeMarks, citeToken, citedPages, citedTimes, regroundTargets, timeCiteToken, verifiedPages, type CiteMaterial, type CueSpan, type ReadSpan } from '../src/citations';
import { formatClock } from '../src/video';

const pdf = (pageCount: number): CiteMaterial => ({ kind: 'pdf', pageCount });
const cue = (startMs: number, endMs: number): CueSpan => ({ startMs, endMs });
const timed = (durationMs: number, ...cues: CueSpan[]): CiteMaterial => ({ kind: 'time', durationMs, cues });

const TEXT = 'Attention [[p42]] and [[p1]][[p2]]; `[[p3]]` stays; [[p0]] and [[p1000000]] are not tokens; [[p999999]].\n```\n[[p4]]\n```\nAgain [[p42]].';

describe('citations', () => {
  it('finds the tokens outside code, in order, pages counted from 1', () => {
    expect(citeMarks(TEXT).map((m) => m.cite)).toEqual([41, 0, 1, 999998, 41].map((pageIndex) => ({ kind: 'page', pageIndex })));
    expect(citedPages(TEXT)).toEqual([41, 0, 1, 999998]);
    expect(citeToken(41)).toBe('[[p42]]');
  });
  it('verifies only what read_pdf_pages returned this turn — duplicates count, the attached page alone does not', () => {
    const reads: ReadSpan[] = [
      { tool: 'get_context', outcome: 'ok', pageFrom: 5, pageTo: 5 },
      { tool: 'read_pdf_pages', outcome: 'pending', pageFrom: 7, pageTo: 8 },
      { tool: 'read_pdf_pages', outcome: 'ok', pageFrom: 40, pageTo: 41 },
      { tool: 'read_pdf_pages', outcome: 'duplicate', pageFrom: 0, pageTo: 0 },
      { tool: 'read_pdf_pages', outcome: 'refused', pageFrom: null, pageTo: null },
      { tool: 'read_pdf_pages', outcome: 'failed', pageFrom: 1, pageTo: 1 },
    ];
    expect([...verifiedPages(reads)].sort((a, b) => a - b)).toEqual([0, 40, 41]);
    expect(verifiedPages(reads).has(5)).toBe(false);
    expect(verifiedPages(reads).has(7)).toBe(false);
    expect(checkCitations(TEXT, reads, pdf(120))).toEqual({
      verified: [{ kind: 'page', pageIndex: 41 }, { kind: 'page', pageIndex: 0 }],
      unverified: [{ cite: { kind: 'page', pageIndex: 1 }, outside: false }, { cite: { kind: 'page', pageIndex: 999998 }, outside: true }],
    });
    expect(regroundTargets(checkCitations(TEXT, reads, pdf(120)))).toEqual([{ kind: 'page', pageIndex: 1 }]);
  });
  it('hides everything after an unclosed fence, and a stray backtick hides to the next one on its line', () => {
    expect(citedPages('a [[p1]]\n```\n[[p2]]')).toEqual([0]);
    expect(citedPages('don`t [[p3]] won`t [[p4]]')).toEqual([3]);
  });
  it('copies the answer with the labels in place of the tokens, code untouched', () => {
    const copied = citationCopyText('A [[p42]] B [[p9]] `[[p42]]`', { pages: new Set([41]) }, { page: (n) => `(${n}쪽)`, none: '(출처 없음)' });
    expect(copied).toBe('A (42쪽) B (출처 없음) `[[p42]]`');
  });

  it('reads time tokens leniently: m:ss and h:mm:ss, one entry per second, code and malformed ones left as text', () => {
    expect(citedTimes('a [[t0:18]] b [[t18:20]] c [[t1:02:03]] d [[t62:03]] e [[t00:18]]')).toEqual([18_000, 1_100_000, 3_723_000]);
    expect(citedTimes('[[t1:2:3]] [[t18:60]] [[t24:00:00]] `[[t0:05]]`')).toEqual([]);
    expect(citeMarks('[[p2]] [[t0:30]]').map((m) => m.cite)).toEqual([{ kind: 'page', pageIndex: 1 }, { kind: 'time', atMs: 30_000 }]);
    expect(timeCiteToken(1_100_000, 3_130_000)).toBe('[[t18:20]]');
    expect(timeCiteToken(3_723_000, 4_000_000)).toBe('[[t1:02:03]]');
  });
  it('verifies a time cite when its second meets a returned cue', () => {
    const one = (m: CiteMaterial, text: string) => checkCitations(text, [], m);
    expect(one(timed(3_130_000, cue(1_100_400, 1_104_000)), '[[t18:20]]').verified).toEqual([{ kind: 'time', atMs: 1_100_000, cue: cue(1_100_400, 1_104_000) }]);
    expect(one(timed(60_000, cue(0, 30_000), cue(30_500, 34_000)), '[[t0:30]]').verified).toEqual([{ kind: 'time', atMs: 30_000, cue: cue(30_500, 34_000) }]);
    expect(one(timed(60_000, cue(0, 30_000)), '[[t0:30]]').unverified).toEqual([{ cite: { kind: 'time', atMs: 30_000 }, outside: false }]);
    expect(one(timed(60_000, cue(10_000, 20_000), cue(25_000, 28_000)), '[[t0:22]]').unverified).toEqual([{ cite: { kind: 'time', atMs: 22_000 }, outside: false }]);
    expect(one(timed(60_000, cue(1_000, 9_000), cue(2_000, 3_000)), '[[t0:02]]').verified).toEqual([{ kind: 'time', atMs: 2_000, cue: cue(1_000, 9_000) }]);
    expect(one(timed(60_000, cue(0, 60_000)), '[[t99:59]]').unverified).toEqual([{ cite: { kind: 'time', atMs: 5_999_000 }, outside: true }]);
  });
  it('puts the other kind outside, and orders the result by first appearance', () => {
    expect(checkCitations('[[p42]]', [], timed(60_000, cue(0, 60_000))).unverified).toEqual([{ cite: { kind: 'page', pageIndex: 41 }, outside: true }]);
    expect(checkCitations('[[t18:20]]', [], pdf(100)).unverified).toEqual([{ cite: { kind: 'time', atMs: 1_100_000 }, outside: true }]);
    const mixed = checkCitations('[[t0:50]] [[p1]] [[t0:10]]', [], timed(60_000, cue(0, 20_000)));
    expect(mixed.unverified.map((u) => u.cite)).toEqual([{ kind: 'time', atMs: 50_000 }, { kind: 'page', pageIndex: 0 }]);
    expect(mixed.verified).toEqual([{ kind: 'time', atMs: 10_000, cue: cue(0, 20_000) }]);
  });
  it('checks stored times by second and aims a reground at the unverified ones inside', () => {
    const check = checkStoredTimes('[[t0:00]] [[t0:30]] [[t99:59]]', new Set([0]), 60_000);
    expect(check.unverified).toEqual([{ cite: { kind: 'time', atMs: 30_000 }, outside: false }, { cite: { kind: 'time', atMs: 5_999_000 }, outside: true }]);
    expect(regroundTargets(check)).toEqual([{ kind: 'time', atMs: 30_000 }]);
    expect(checkStoredTimes('[[p1]]', new Set(), 60_000).unverified).toEqual([{ cite: { kind: 'page', pageIndex: 0 }, outside: true }]);
  });
  it('copies time cites by the same rule', () => {
    const label = { page: (n: number) => `(${n}쪽)`, time: (ms: number) => `(${formatClock(ms, 60_000)})`, none: '(출처 없음)' };
    expect(citationCopyText('A [[t0:00]] B [[t0:30]]', { pages: new Set(), times: new Set([0]) }, label)).toBe('A (0:00) B (출처 없음)');
    expect(citationCopyText('A [[t0:00]] [[p2]]', { pages: new Set([1]) }, label)).toBe('A (출처 없음) (2쪽)');
  });
  it('checks 50 cites against 2000 cues quickly', () => {
    const cues = Array.from({ length: 2000 }, (_, i) => cue(i * 1500, i * 1500 + 1200));
    const text = Array.from({ length: 50 }, (_, i) => `[[t${Math.floor(i * 55 / 60)}:${String(i * 55 % 60).padStart(2, '0')}]]`).join(' ');
    const t0 = performance.now();
    const check = checkCitations(text, [], timed(3_000_000, ...cues));
    const ms = performance.now() - t0;
    console.log('[measure] time-check', ms);
    expect(check.verified.length + check.unverified.length).toBe(50);
    expect(check.verified.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(50);
  });
  it('picks the same cue as a scan of every cue for every cite: earliest start, then earliest end, in the cues\' any order', () => {
    // The rule as stated, one cite at a time: the reference the sweep must match.
    const scan = (atMs: number, cues: readonly CueSpan[]): CueSpan | null => {
      let best: CueSpan | null = null;
      for (const c of cues) {
        if (!(c.startMs < atMs + 1000 && c.endMs > atMs)) continue;
        if (best === null || c.startMs < best.startMs || (c.startMs === best.startMs && c.endMs < best.endMs)) best = c;
      }
      return best;
    };
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % n;
    };
    for (let trial = 0; trial < 200; trial += 1) {
      const cues = Array.from({ length: 1 + rand(40) }, () => {
        const startMs = rand(120) * 500;
        return cue(startMs, startMs + 1 + rand(8) * 700);
      });
      const seconds = [...new Set(Array.from({ length: 1 + rand(30) }, () => rand(70)))];
      const text = seconds.map((s) => timeCiteToken(s * 1000, 60_000)).join(' ');
      const check = checkCitations(text, [], timed(60_000, ...cues));
      const expected = seconds.flatMap((s) => {
        const atMs = s * 1000;
        const hit = atMs < 60_000 ? scan(atMs, cues) : null;
        return hit === null ? [] : [{ kind: 'time' as const, atMs, cue: hit }];
      });
      expect(check.verified, `trial ${trial}`).toEqual(expected);
      expect(check.verified.length + check.unverified.length, `trial ${trial}`).toBe(seconds.length);
    }
  });
  it('checks 600 cites in one sweep, not a scan of every cue for every cite: 400 cues each listed 401 times (one window read again and again)', () => {
    const window = Array.from({ length: 400 }, (_, i) => cue(i * 1500, i * 1500 + 1400));
    const cues = window.flatMap((c) => Array.from({ length: 401 }, () => c));
    const text = Array.from({ length: 600 }, (_, n) => `[[t${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}]]`).join(' ');
    const t0 = performance.now();
    const check = checkCitations(text, [], { kind: 'time', durationMs: 3_600_000, cues });
    const ms = performance.now() - t0;
    console.log('[measure] time-check 160,400 cues × 600 cites', ms);
    expect(check.verified).toHaveLength(600);
    expect(check.verified[599]).toEqual({ kind: 'time', atMs: 599_000, cue: cue(598_500, 599_900) });
    expect(ms).toBeLessThan(50);
  });
  it('finds the marks of a long answer in one pass — 20k code spans beside 20k cites', () => {
    const n = 20_000;
    const text = `${'`x` [[p1]] '.repeat(n)}${'[[t0:30]] '.repeat(n)}`;
    const t0 = performance.now();
    const marks = citeMarks(text);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(marks).toHaveLength(2 * n);
    expect(marks[0]!.cite).toEqual({ kind: 'page', pageIndex: 0 });
    expect(marks[2 * n - 1]!.cite).toEqual({ kind: 'time', atMs: 30_000 });
  });
});
