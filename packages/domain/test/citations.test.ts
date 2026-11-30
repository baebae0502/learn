import { describe, expect, it } from 'vitest';
import {
  checkCitations, checkStored, citationCopyText, citedKeys, citeMarks, citeToken, pageReadsOf, regroundTargets, sourceCiteKey, storedCiteKey, timeCiteToken,
  type Cite, type CiteMaterial, type CiteMaterials, type CueSpan, type PageRead, type ParagraphFacts, type ReadUnits,
} from '../src/citations';
import type { MaterialKey } from '../src/tutor';
import { formatClock } from '../src/video';

const cue = (startMs: number, endMs: number): CueSpan => ({ startMs, endMs });
const page = (pageIndex: number, para: number | null = null, key: MaterialKey = 'A'): Cite => ({ key, kind: 'page', pageIndex, para });
const time = (atMs: number, key: MaterialKey = 'A'): Cite => ({ key, kind: 'time', atMs });
const pdf = (pageCount: number, facts: (p: number) => ParagraphFacts | null = () => null): CiteMaterial => ({ kind: 'pdf', pageCount, paragraphs: facts });
const timed = (durationMs: number | null): CiteMaterial => ({ kind: 'time', durationMs });
const mats = (entries: Array<[MaterialKey, CiteMaterial | 'removed' | 'inactive']>): CiteMaterials => new Map(entries);
const units = (pages: PageRead[] = [], cues: Array<[MaterialKey, CueSpan[]]> = []): ReadUnits => ({ pages, cues: new Map(cues) });
const read = (from: number, to: number, key: MaterialKey = 'A', marks = false): PageRead => ({ key, from, to, marks });

const TEXT = 'Attention [[p42]] and [[p1]][[p2]]; `[[p3]]` stays; [[p0]] and [[p1000000]] are not tokens; [[p999999]].\n```\n[[p4]]\n```\nAgain [[p42]].';

describe('the cite grammar', () => {
  it('reads a key, a page with a paragraph (one space around the pilcrow), a time', () => {
    expect(citeMarks('[[p42]] [[p42¶3]] [[p42 ¶ 3]] [[B:p7¶1]] [[t18:20]] [[C:t1:02:03]]').map((m) => m.cite)).toEqual([
      page(41), page(41, 2), page(41, 2), page(6, 0, 'B'), time(1_100_000), time(3_723_000, 'C'),
    ]);
  });
  it('leaves what is not a token as text: paragraph 0, a lowercase key, an empty key, paragraph 1000, a minute of 60, code', () => {
    expect(citeMarks('[[p42¶0]] [[b:p1]] [[A:]] [[p42¶1000]] [[t18:60]] `[[p1]]` [[p42  ¶ 3]]')).toEqual([]);
  });
  it('finds the tokens outside code, in order, pages counted from 1', () => {
    expect(citeMarks(TEXT).map((m) => m.cite)).toEqual([41, 0, 1, 999998, 41].map((p) => page(p)));
  });
  it('hides everything after an unclosed fence, and a stray backtick hides to the next one on its line', () => {
    expect(citeMarks('a [[p1]]\n```\n[[p2]]').map((m) => m.cite)).toEqual([page(0)]);
    expect(citeMarks('don`t [[p3]] won`t [[p4]]').map((m) => m.cite)).toEqual([page(3)]);
  });
  it('reads time tokens leniently: m:ss and h:mm:ss, malformed ones and a day or more left as text', () => {
    expect(citeMarks('a [[t0:18]] b [[t18:20]] c [[t1:02:03]] d [[t62:03]] e [[t00:18]]').map((m) => m.cite)).toEqual([
      time(18_000), time(1_100_000), time(3_723_000), time(3_723_000), time(18_000),
    ]);
    expect(citeMarks('[[t1:2:3]] [[t18:60]] [[t24:00:00]] `[[t0:05]]`')).toEqual([]);
  });
  it('writes the tokens it reads', () => {
    expect([citeToken(41), citeToken(41, { para: 2 }), citeToken(41, { key: 'B', para: 2 }), timeCiteToken(1_100_000, 3_130_000, 'B'), timeCiteToken(3_723_000, 4_000_000)])
      .toEqual(['[[p42]]', '[[p42¶3]]', '[[B:p42¶3]]', '[[B:t18:20]]', '[[t1:02:03]]']);
    for (const c of [page(41), page(41, 2, 'B'), time(1_100_000, 'B')]) {
      const token = c.kind === 'page' ? citeToken(c.pageIndex, { key: c.key, para: c.para }) : timeCiteToken(c.atMs, 3_130_000, c.key);
      expect(citeMarks(token).map((m) => m.cite)).toEqual([c]);
    }
  });
  it('keys a stored source the way its cite is keyed', () => {
    expect([storedCiteKey(page(41)), storedCiteKey(page(41, 2, 'B')), storedCiteKey(time(1_100_000, 'C'))]).toEqual(['A:p41:-', 'B:p41:2', 'C:t1100000']);
    const source = { key: 'A' as const, para: null, pageIndex: null, atMs: null, frame: false };
    expect(sourceCiteKey({ ...source, pageIndex: 41 })).toBe('A:p41:-');
    expect(sourceCiteKey({ ...source, key: 'B', pageIndex: 41, para: 2 })).toBe('B:p41:2');
    expect(sourceCiteKey({ ...source, atMs: 5000 })).toBe('A:t5000');
    expect(sourceCiteKey({ ...source, atMs: 5000, frame: true })).toBeNull();
  });
});

describe('checkCitations', () => {
  const A = (m: CiteMaterial): CiteMaterials => mats([['A', m]]);

  it('verifies a page by the turn\'s reads of that material — duplicates count, the attached page alone does not', () => {
    const reads = pageReadsOf([
      { tool: 'get_context', outcome: 'ok', pageFrom: 5, pageTo: 5 },
      { tool: 'read_pdf_pages', outcome: 'pending', pageFrom: 7, pageTo: 8 },
      { tool: 'read_pdf_pages', outcome: 'ok', pageFrom: 40, pageTo: 41 },
      { tool: 'read_pdf_pages', outcome: 'duplicate', pageFrom: 0, pageTo: 0 },
      { tool: 'read_pdf_pages', outcome: 'refused', pageFrom: null, pageTo: null },
      { tool: 'read_pdf_pages', outcome: 'failed', pageFrom: 1, pageTo: 1 },
    ]);
    expect(reads).toEqual([read(40, 41), read(0, 0)]);
    const check = checkCitations(TEXT, units(reads), A(pdf(120)));
    expect(check).toEqual({
      verified: [{ key: 'A', kind: 'page', pageIndex: 41, para: null }, { key: 'A', kind: 'page', pageIndex: 0, para: null }],
      unverified: [{ cite: page(1), outside: false, detail: null }, { cite: page(999998), outside: 'length', detail: 120 }],
    });
    expect(regroundTargets(check)).toEqual([page(1)]);
  });
  it('takes a read of the same key only', () => {
    const m = mats([['A', pdf(100)], ['B', pdf(100)]]);
    expect(checkCitations('[[p42]]', units([read(40, 41, 'A')]), m).verified).toHaveLength(1);
    expect(checkCitations('[[p42]]', units([read(40, 41, 'B')]), m).unverified).toEqual([{ cite: page(41), outside: false, detail: null }]);
    expect(checkCitations('[[B:p42]]', units([read(40, 41, 'A')]), m).unverified).toEqual([{ cite: page(41, null, 'B'), outside: false, detail: null }]);
    expect(checkCitations('[[B:p42]]', units([read(40, 41, 'B')]), m).verified).toEqual([{ key: 'B', kind: 'page', pageIndex: 41, para: null }]);
  });
  it('verifies a paragraph only from a read that carried marks inside the characters a page is returned with', () => {
    const facts = (count: number, shown: number) => A(pdf(100, () => ({ count, shown })));
    const marked = units([read(40, 42, 'A', true)]);
    expect(checkCitations('[[p42¶3]]', marked, facts(9, 9)).verified).toEqual([{ key: 'A', kind: 'page', pageIndex: 41, para: 2 }]);
    expect(checkCitations('[[p42¶3]]', units([read(40, 42)]), facts(9, 9)).unverified).toEqual([{ cite: page(41, 2), outside: false, detail: null }]);
    expect(checkCitations('[[p42¶10]]', marked, facts(9, 9)).unverified).toEqual([{ cite: page(41, 9), outside: 'para', detail: 9 }]);
    expect(checkCitations('[[p42¶1]]', marked, A(pdf(100))).unverified).toEqual([{ cite: page(41, 0), outside: 'para', detail: null }]);
    expect(checkCitations('[[p42¶6]]', marked, facts(9, 4)).unverified).toEqual([{ cite: page(41, 5), outside: false, detail: null }]);
    expect(checkCitations('[[p42¶5]]', marked, facts(9, 4)).unverified).toEqual([{ cite: page(41, 4), outside: false, detail: null }]);
    expect(checkCitations('[[p42¶4]]', marked, facts(9, 4)).verified).toHaveLength(1);
    expect(checkCitations('[[p42¶3]]', marked, facts(9, 4)).verified).toHaveLength(1);
  });
  it('counts the marks of a page read again (a duplicate row) like the first read', () => {
    const reads = pageReadsOf([{ tool: 'read_pdf_pages', outcome: 'duplicate', pageFrom: 41, pageTo: 41, key: 'A' }], true);
    expect(checkCitations('[[p42¶3]]', units(reads), A(pdf(100, () => ({ count: 9, shown: 9 })))).verified).toHaveLength(1);
  });
  it('says why a cite is outside: no such key, a removed or trashed material, past the end', () => {
    const m = mats([['A', pdf(12)], ['B', 'removed'], ['C', 'inactive']]);
    const why = (text: string) => checkCitations(text, units([read(0, 99)]), m).unverified.map((u) => [u.outside, u.detail]);
    expect(why('[[F:p1]]')).toEqual([['key', null]]);
    expect(why('[[B:p1]]')).toEqual([['removed', null]]);
    expect(why('[[C:t0:05]]')).toEqual([['removed', null]]);
    expect(why('[[p99]]')).toEqual([['length', 12]]);
  });
  it('puts the other kind outside, and orders the result by first appearance', () => {
    expect(checkCitations('[[p42]]', units(), A(timed(60_000))).unverified).toEqual([{ cite: page(41), outside: 'length', detail: null }]);
    expect(checkCitations('[[t18:20]]', units(), A(pdf(100))).unverified).toEqual([{ cite: time(1_100_000), outside: 'length', detail: null }]);
    const mixed = checkCitations('[[t0:50]] [[p1]] [[t0:10]]', units([], [['A', [cue(0, 20_000)]]]), A(timed(60_000)));
    expect(mixed.unverified.map((u) => u.cite)).toEqual([time(50_000), page(0)]);
    expect(mixed.verified).toEqual([{ key: 'A', kind: 'time', atMs: 10_000, cue: cue(0, 20_000) }]);
  });
  it('verifies a time cite when its second meets a cue the turn returned, by the one-second rule', () => {
    const one = (durationMs: number | null, cues: CueSpan[], text: string, key: MaterialKey = 'A') => checkCitations(text, units([], [[key, cues]]), mats([[key, timed(durationMs)]]));
    expect(one(3_130_000, [cue(1_100_400, 1_104_000)], '[[t18:20]]').verified).toEqual([{ key: 'A', kind: 'time', atMs: 1_100_000, cue: cue(1_100_400, 1_104_000) }]);
    expect(one(60_000, [cue(0, 30_000), cue(30_500, 34_000)], '[[t0:30]]').verified).toEqual([{ key: 'A', kind: 'time', atMs: 30_000, cue: cue(30_500, 34_000) }]);
    expect(one(60_000, [cue(0, 30_000)], '[[t0:30]]').unverified).toEqual([{ cite: time(30_000), outside: false, detail: null }]);
    expect(one(60_000, [cue(10_000, 20_000), cue(25_000, 28_000)], '[[t0:22]]').unverified).toEqual([{ cite: time(22_000), outside: false, detail: null }]);
    expect(one(60_000, [cue(1_000, 9_000), cue(2_000, 3_000)], '[[t0:02]]').verified).toEqual([{ key: 'A', kind: 'time', atMs: 2_000, cue: cue(1_000, 9_000) }]);
    expect(one(60_000, [cue(0, 60_000)], '[[t99:59]]').unverified).toEqual([{ cite: time(5_999_000), outside: 'length', detail: 60_000 }]);
    expect(one(null, [], '[[t99:59]]').unverified).toEqual([{ cite: time(5_999_000), outside: false, detail: null }]);
    expect(one(60_000, [cue(0, 60_000)], '[[B:t0:30]]', 'B').verified).toEqual([{ key: 'B', kind: 'time', atMs: 30_000, cue: cue(0, 60_000) }]);
  });
  it('checks the same second of two materials against each one\'s cues', () => {
    const check = checkCitations('[[t0:30]] [[B:t0:30]]', units([], [['A', [cue(0, 40_000)]], ['B', [cue(50_000, 55_000)]]]), mats([['A', timed(60_000)], ['B', timed(60_000)]]));
    expect(check.verified).toEqual([{ key: 'A', kind: 'time', atMs: 30_000, cue: cue(0, 40_000) }]);
    expect(check.unverified).toEqual([{ cite: time(30_000, 'B'), outside: false, detail: null }]);
  });
  it('does not take a place a search found: with no read of it nothing is verified, and the same place read is', () => {
    const m = mats([['A', pdf(100, () => ({ count: 9, shown: 9 }))], ['B', timed(60_000)]]);
    const text = '[[p42]] [[p42¶3]] [[B:t0:10]]';
    const none = checkCitations(text, units(), m);
    expect(none.verified).toEqual([]);
    expect(none.unverified.map((u) => u.outside)).toEqual([false, false, false]);
    const read2 = checkCitations(text, units([read(41, 41, 'A', true)], [['B', [cue(9_500, 12_000)]]]), m);
    expect(read2.verified).toHaveLength(3);
    expect(read2.unverified).toEqual([]);
  });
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
      const check = checkCitations(text, units([], [['A', cues]]), A(timed(60_000)));
      const expected = seconds.flatMap((s) => {
        const atMs = s * 1000;
        const hit = atMs < 60_000 ? scan(atMs, cues) : null;
        return hit === null ? [] : [{ key: 'A' as const, kind: 'time' as const, atMs, cue: hit }];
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

describe('checkStored', () => {
  it('holds a cite verified by its stored source, and gives the others the reasons of 6.7', () => {
    const m = mats([['A', pdf(100, () => ({ count: 9, shown: 9 }))], ['B', timed(60_000)]]);
    expect(checkStored('[[p1]] [[p1¶2]] [[B:t0:12]]', new Set(['A:p0:-']), m)).toEqual([
      { cite: page(0, 1), outside: false, detail: null },
      { cite: time(12_000, 'B'), outside: false, detail: null },
    ]);
    expect(checkStored('[[p1]] [[p500]] [[p1¶12]] [[B:t9:00]] [[F:p1]]', new Set(), m).map((u) => [u.outside, u.detail])).toEqual([
      [false, null], ['length', 100], ['para', 9], ['length', 60_000], ['key', null],
    ]);
  });
  it('a cite of a removed or trashed material is told so even when a stored source holds it; the same source of an active material holds it', () => {
    const stored = new Set(['B:p0:-', 'C:t12000']);
    expect(checkStored('[[B:p1]] [[C:t0:12]]', stored, mats([['B', pdf(10)], ['C', timed(60_000)]]))).toEqual([]);
    expect(checkStored('[[B:p1]] [[C:t0:12]]', stored, mats([['B', 'removed'], ['C', 'inactive']]))).toEqual([
      { cite: page(0, null, 'B'), outside: 'removed', detail: null },
      { cite: time(12_000, 'C'), outside: 'removed', detail: null },
    ]);
  });
  it('does not read what was read: only the stored sources hold a cite', () => {
    expect(checkStored('[[t0:00]] [[t0:30]] [[t99:59]]', new Set(['A:t0']), mats([['A', timed(60_000)]])).map((u) => u.cite)).toEqual([time(30_000), time(5_999_000)]);
  });
  it('aims a reground at the unverified cites inside, in order', () => {
    const unverified = checkStored('[[t0:00]] [[t0:30]] [[t99:59]] [[p1]]', new Set(['A:t0']), mats([['A', timed(60_000)]]));
    expect(unverified.map((u) => u.outside)).toEqual([false, 'length', 'length']);
    expect(regroundTargets({ unverified })).toEqual([time(30_000)]);
    expect(regroundTargets({ unverified: checkStored('[[p2]] [[p3]]', new Set(), mats([['A', pdf(10)]])) })).toEqual([page(1), page(2)]);
  });
});

describe('citationCopyText', () => {
  const label = {
    page: (p: number, para: number | null) => (para === null ? `${p}쪽` : `${p}쪽 ¶${para}`),
    time: (ms: number, _key: MaterialKey) => formatClock(ms, 60_000),
    none: '(출처 없음)',
  };
  it('copies the answer with the labels in place of the tokens, code untouched', () => {
    expect(citationCopyText('A [[p42]] B [[p9]] `[[p42]]`', new Set(['A:p41:-']), label)).toBe('A (42쪽) B (출처 없음) `[[p42]]`');
    expect(citationCopyText('A [[t0:00]] B [[t0:30]]', new Set(['A:t0']), label)).toBe('A (0:00) B (출처 없음)');
  });
  it('names the key when it is not A or the answer cites two materials, and ends with a legend of the keys it cited', () => {
    const titles = new Map<MaterialKey, string>([['A', '논문'], ['B', '강의'], ['C', '쓰지 않음']]);
    expect(citationCopyText('a [[p42¶3]] b [[B:t18:20]]', new Set(['A:p41:2', 'B:t1100000']), label, titles)).toBe('a (A: 42쪽 ¶3) b (B: 18:20)\n\nA: 논문\nB: 강의');
    expect(citationCopyText('a [[B:p1]] b [[B:p2]]', new Set(['B:p0:-']), label, titles)).toBe('a (B: 1쪽) b (출처 없음)\n\nB: 강의');
    expect(citationCopyText('a [[p42]]', new Set(['A:p41:-']), label, titles)).toBe('a (42쪽)');
  });
  it('lists the keys an answer cites in the order it first cites them', () => {
    expect(citedKeys('[[C:p1]] [[A:p2]] [[C:p3]] `[[B:p1]]`')).toEqual(['C', 'A']);
  });
});
