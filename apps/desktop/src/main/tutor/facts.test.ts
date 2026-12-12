import { describe, expect, it } from 'vitest';
import { newId, type MaterialKey, type ReadingLocator, type SessionMaterial } from '@learn/domain';
import { citeMaterialsOf, outlineOf, paragraphFactsOf, scopeCiteMaterials, scopeMaterialsOf, type FactsDeps } from './facts';
import { createScopeRegistry } from './scope';
import { initOf, pdfInit, timeInit } from './scope-kit';

interface Seed {
  itemId: string; type: 'pdf' | 'video' | 'audio'; sha: string; title?: string; revisionId?: string;
  doc?: { pageCount: number; entries?: Array<{ title: string; depth: number; pageIndex: number | null }>; total?: number } | null;
  pageRows?: number; locator?: ReadingLocator; ready?: boolean; failed?: boolean;
  tracks?: Array<{ assetId: string; sha256: string; language: string | null; cueCount: number }>; lastEnd?: Record<string, number>;
  /** paragraphs[p] = the char_from of each paragraph of page p. */
  paragraphs?: Record<number, number[]>;
}
const seeds = new Map<string, Seed>();
const bySha = (sha: string): Seed => [...seeds.values()].find((s) => s.sha === sha)!;

/** The outlines parsed, by file: what a cite check must leave at none. */
const outlinesRead: string[] = [];
const deps: FactsDeps = {
  text: {
    docFacts: (sha) => {
      outlinesRead.push(sha);
      const d = bySha(sha).doc;
      return d == null ? null : { pageCount: d.pageCount, outline: { total: d.total ?? d.entries?.length ?? 0, entries: d.entries ?? [] } };
    },
    docPageCount: (sha) => bySha(sha).doc?.pageCount ?? null,
    pageCount: (sha) => bySha(sha).pageRows ?? 0,
    paragraphsReady: (sha) => bySha(sha).ready === true,
    paragraphsFailed: (sha) => bySha(sha).failed === true,
    paragraphs: (sha, p) => (bySha(sha).ready === true ? (bySha(sha).paragraphs?.[p] ?? []).map((from, index) => ({ id: index + 1, index, from, to: from + 10 })) : []),
  },
  reading: { get: (id) => { const s = seeds.get(id); return s?.locator === undefined ? undefined : { itemId: id, revisionId: s.revisionId ?? 'r', locator: s.locator, progress: null, openedAt: null, updatedAt: '' }; } },
  subtitles: { trackRefs: (id) => seeds.get(id)?.tracks ?? [], lastCueEndMs: (sha) => [...seeds.values()].map((s) => s.lastEnd?.[sha]).find((v) => v !== undefined) ?? null },
  repo: {
    getItem: (id) => { const s = seeds.get(id); return s === undefined ? undefined : ({ id, type: s.type, title: s.title ?? `Title ${id.slice(0, 4)}`, assetId: `asset-${id}`, revisionId: s.revisionId ?? `rev-${id}` } as ReturnType<FactsDeps['repo']['getItem']> ); },
    getAsset: (assetId) => { const s = seeds.get(assetId.replace('asset-', '')); return s === undefined ? undefined : ({ id: assetId, sha256: s.sha } as ReturnType<FactsDeps['repo']['getAsset']>); },
  },
};
let n = 0;
function seed(o: Partial<Seed> & Pick<Seed, 'type'>): Seed {
  n += 1;
  const s: Seed = { itemId: newId(), sha: n.toString(16).padStart(2, '0').repeat(32), ...o };
  seeds.set(s.itemId, s);
  return s;
}
const row = (key: MaterialKey, s: Seed, state: SessionMaterial['state'] = 'active'): SessionMaterial => ({
  key, itemId: s.itemId, title: s.title ?? 'row title', type: s.type, revisionId: null, state, home: key === 'A', addedAt: '2026-11-30T00:00:00.000Z',
});
const pdfSnapshot = { pageIndex: 41, pageCount: 120, outline: [{ title: 'Intro', depth: 0, pageIndex: 0 }], outlineComplete: true, outlineTotal: 1 };

describe('scopeMaterialsOf: the document off screen', () => {
  it('its page count comes from the extractor first, then the reading position, then the page rows, then 1', () => {
    const extracted = seed({ type: 'pdf', doc: { pageCount: 30 }, locator: { kind: 'pdf', pageIndex: 3, pages: 20 }, pageRows: 10 });
    const located = seed({ type: 'pdf', locator: { kind: 'pdf', pageIndex: 3, pages: 20 }, pageRows: 10 });
    const rows = seed({ type: 'pdf', pageRows: 10 });
    const none = seed({ type: 'pdf' });
    const out = scopeMaterialsOf(deps, [row('A', rows), row('B', extracted), row('C', located), row('D', none)], { key: 'A', snapshot: null });
    const count = (k: string) => { const m = out.find((x) => x.key === k)!.material; return m.kind === 'pdf' ? m.pageCount : -1; };
    expect([count('B'), count('C'), count('A'), count('D')]).toEqual([30, 20, 10, 1]);
  });

  it('its outline is the extractor\'s when the extractor has one, and null (not known yet) when it has none', () => {
    const entries = [{ title: 'One', depth: 0, pageIndex: 0 }, { title: 'Two', depth: 1, pageIndex: null }];
    const known = seed({ type: 'pdf', doc: { pageCount: 9, entries, total: 7 }, ready: true });
    const early = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: false });
    const empty = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: true });
    const none = seed({ type: 'pdf' });
    const home = seed({ type: 'pdf' });
    const out = scopeMaterialsOf(deps, [row('A', home), row('B', known), row('C', early), row('D', empty), row('E', none)], { key: 'A', snapshot: null });
    const outline = (k: string) => { const m = out.find((x) => x.key === k)!.material; return m.kind === 'pdf' ? m.outline : undefined; };
    expect(outline('B')).toEqual({ entries, complete: true, total: 7 });
    expect(outline('C')).toBeNull();
    // A finished extraction with no outline is an answer: the document has none.
    expect(outline('D')).toEqual({ entries: [], complete: true, total: 0 });
    expect(outline('E')).toBeNull();
  });

  it('a file whose v2 run failed answers at once with no outline, whether or not the run opened it, and a running one still waits', () => {
    const entries = [{ title: 'One', depth: 0, pageIndex: 0 }];
    const failedOpened = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: false, failed: true });
    const failedNever = seed({ type: 'pdf', failed: true });
    const failedWithEntries = seed({ type: 'pdf', doc: { pageCount: 9, entries, total: 3 }, ready: false, failed: true });
    const running = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: false });
    const home = seed({ type: 'pdf' });
    const out = scopeMaterialsOf(deps, [row('A', home), row('B', failedOpened), row('C', failedNever), row('D', failedWithEntries), row('E', running)], { key: 'A', snapshot: null });
    const outline = (k: string) => { const m = out.find((x) => x.key === k)!.material; return m.kind === 'pdf' ? m.outline : undefined; };
    expect(outline('B')).toEqual({ entries: [], complete: true, total: 0 });
    expect(outline('C')).toEqual({ entries: [], complete: true, total: 0 });
    expect(outline('D')).toEqual({ entries, complete: true, total: 3 });
    // The positive control: the same file while v2 has not given up is still not known.
    expect(outline('E')).toBeNull();
    expect(outlineOf(deps.text, running.sha)).toBeNull();
  });

  it('it has no reader page, and its paragraphs are what the file has now', () => {
    const ready = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: true });
    const not = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: false });
    const out = scopeMaterialsOf(deps, [row('A', not), row('B', ready), row('C', not)], { key: 'A', snapshot: pdfSnapshot });
    const m = (k: string) => out.find((x) => x.key === k)!.material as { readerPage: number | null; paragraphs: boolean };
    expect([m('B').readerPage, m('B').paragraphs, m('C').paragraphs]).toEqual([null, true, false]);
  });
});

describe('scopeMaterialsOf: the material on screen', () => {
  it('a document: the reader\'s snapshot as it came, and the paragraphs of its file', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 5 }, ready: true, title: 'On screen' });
    const [m] = scopeMaterialsOf(deps, [row('A', a)], { key: 'A', snapshot: pdfSnapshot });
    expect(m).toEqual({
      key: 'A', itemId: a.itemId, revisionId: `rev-${a.itemId}`, sha256: a.sha, title: 'On screen',
      material: { kind: 'pdf', pageCount: 120, outline: { entries: pdfSnapshot.outline, complete: true, total: 1 }, readerPage: 41, paragraphs: true },
    });
  });

  it('a recording: the reader\'s time and length, and the track it showed; a track gone is the default one', () => {
    const asset1 = newId();
    const asset2 = newId();
    const tracks = [{ assetId: asset1, sha256: 'e'.repeat(64), language: 'en', cueCount: 5 }, { assetId: asset2, sha256: 'f'.repeat(64), language: 'ko', cueCount: 7 }];
    const v = seed({ type: 'video', tracks });
    const shown = scopeMaterialsOf(deps, [row('A', v)], { key: 'A', snapshot: { kind: 'time', timeMs: 5000, durationMs: 90_000, trackId: asset1 } })[0]!.material;
    expect(shown).toEqual({ kind: 'time', media: 'video', durationMs: 90_000, readerMs: 5000, track: { assetId: asset1, sha256: 'e'.repeat(64), language: 'en', cues: 5 } });
    const gone = scopeMaterialsOf(deps, [row('A', v)], { key: 'A', snapshot: { kind: 'time', timeMs: 0, durationMs: 90_000, trackId: newId() } })[0]!.material;
    expect(gone).toMatchObject({ track: { assetId: asset2, language: 'ko' } });
  });

  it('with no snapshot (a warm) the numbers come as they do off screen, with the reader at the start', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 5 }, ready: false });
    expect(scopeMaterialsOf(deps, [row('A', a)], { key: 'A', snapshot: null })[0]!.material).toMatchObject({ kind: 'pdf', pageCount: 5, readerPage: 0, outline: null });
    const v = seed({ type: 'audio', locator: { kind: 'video', timeMs: 1000, durationMs: 60_000 } });
    expect(scopeMaterialsOf(deps, [row('A', v)], { key: 'A', snapshot: null })[0]!.material).toMatchObject({ kind: 'time', media: 'audio', durationMs: 60_000, readerMs: 0 });
  });

  it('a snapshot of the other kind is not used: the material is told by its item', () => {
    const v = seed({ type: 'video', locator: { kind: 'video', timeMs: 0, durationMs: 60_000 } });
    expect(scopeMaterialsOf(deps, [row('A', v)], { key: 'A', snapshot: pdfSnapshot })[0]!.material).toMatchObject({ kind: 'time', durationMs: 60_000 });
  });
});

describe('scopeMaterialsOf: the recording off screen', () => {
  it('its length is the reading position\'s first, then the track\'s last cue end, then not known', () => {
    const track = { assetId: newId(), sha256: 'e'.repeat(64), language: 'ko', cueCount: 3 };
    const saved = seed({ type: 'video', locator: { kind: 'video', timeMs: 10, durationMs: 50_000 }, tracks: [track], lastEnd: { [track.sha256]: 49_000 } });
    const cues = seed({ type: 'video', locator: { kind: 'video', timeMs: 10 }, tracks: [{ ...track, sha256: 'd'.repeat(64) }], lastEnd: { ['d'.repeat(64)]: 48_000 } });
    const bare = seed({ type: 'video' });
    const home = seed({ type: 'pdf' });
    const out = scopeMaterialsOf(deps, [row('A', home), row('B', saved), row('C', cues), row('D', bare)], { key: 'A', snapshot: null });
    const dur = (k: string) => (out.find((x) => x.key === k)!.material as { durationMs: number | null }).durationMs;
    expect([dur('B'), dur('C'), dur('D')]).toEqual([50_000, 48_000, null]);
    expect(out.find((x) => x.key === 'B')!.material).toMatchObject({ readerMs: null });
  });

  it('its track is the one its reading position showed when it is still attached, else the default track', () => {
    const ko = { assetId: newId(), sha256: 'e'.repeat(64), language: 'ko', cueCount: 4 };
    const en = { assetId: newId(), sha256: 'f'.repeat(64), language: 'en', cueCount: 9 };
    const chosen = seed({ type: 'video', tracks: [ko, en], locator: { kind: 'video', timeMs: 0, captions: { assetId: en.assetId, on: true } } });
    const dropped = seed({ type: 'video', tracks: [en, ko], locator: { kind: 'video', timeMs: 0, captions: { assetId: newId(), on: true } } });
    const none = seed({ type: 'video', tracks: [] });
    const home = seed({ type: 'pdf' });
    const out = scopeMaterialsOf(deps, [row('A', home), row('B', chosen), row('C', dropped), row('D', none)], { key: 'A', snapshot: null });
    const track = (k: string) => (out.find((x) => x.key === k)!.material as { track: { assetId: string; cues: number } | null }).track;
    expect(track('B')).toEqual({ assetId: en.assetId, sha256: en.sha256, language: 'en', cues: 9 });
    expect(track('C')).toMatchObject({ assetId: ko.assetId, cues: 4 });
    expect(track('D')).toBeNull();
  });
});

describe('scopeMaterialsOf: who is in the scope', () => {
  it('only the active materials whose item and original are there, in the order given, with the item\'s own title and revision', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 2 }, title: 'Fresh title', revisionId: 'rev-now' });
    const b = seed({ type: 'pdf', doc: { pageCount: 2 } });
    const gone = seed({ type: 'pdf', doc: { pageCount: 2 } });
    seeds.delete(gone.itemId);
    const removed = seed({ type: 'pdf', doc: { pageCount: 2 } });
    const out = scopeMaterialsOf(deps, [row('A', a), row('B', b, 'removed'), row('C', gone), row('D', removed, 'trashed')], { key: 'A', snapshot: null });
    expect(out.map((m) => m.key)).toEqual(['A']);
    expect(out[0]).toMatchObject({ title: 'Fresh title', revisionId: 'rev-now' });
    // A scope opens with what is built here.
    expect(createScopeRegistry().open({ conversationId: newId(), materials: out, onScreen: 'A', bindMcpSession: true }).materials.size).toBe(1);
  });
});

describe('the check map of a session\'s materials', () => {
  it('an active material from the facts, a removed one \'removed\', a trashed or purged one \'inactive\'', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: true, paragraphs: { 0: [0, 100, 200] } });
    const b = seed({ type: 'video', locator: { kind: 'video', timeMs: 0, durationMs: 60_000 } });
    const c = seed({ type: 'pdf' });
    const d = seed({ type: 'pdf' });
    const e: SessionMaterial = { ...row('E', seed({ type: 'pdf' })), itemId: null, type: null, state: 'purged' };
    const map = citeMaterialsOf(deps, [row('A', a), row('B', b), row('C', c, 'removed'), row('D', d, 'trashed'), e]);
    expect([map.get('C'), map.get('D'), map.get('E')]).toEqual(['removed', 'inactive', 'inactive']);
    const pdf = map.get('A')!;
    if (pdf === 'removed' || pdf === 'inactive' || pdf.kind !== 'pdf') throw new Error('a document');
    expect(pdf.pageCount).toBe(9);
    expect(pdf.paragraphs(0)).toEqual({ count: 3, shown: 3 });
    expect(pdf.paragraphs(1)).toBeNull();
    expect(map.get('B')).toEqual({ kind: 'time', durationMs: 60_000 });
  });

  it('a cited document\'s page count is asked without its outline: no outline is parsed for the check', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 9, entries: [{ title: 'One', depth: 0, pageIndex: 0 }] }, ready: true });
    // Positive control: a scope's numbers for the same file do read the outline once.
    outlinesRead.length = 0;
    scopeMaterialsOf(deps, [row('A', a)], { key: 'A', snapshot: null });
    expect(outlinesRead).toEqual([a.sha]);
    outlinesRead.length = 0;
    const pdf = citeMaterialsOf(deps, [row('A', a)]).get('A')!;
    expect(pdf).toMatchObject({ kind: 'pdf', pageCount: 9 });
    expect(outlinesRead).toEqual([]);
  });

  it('a scope\'s own numbers (the reader\'s page count, the length it was given) win over the facts, for the materials it holds', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: true });
    const b = seed({ type: 'video', locator: { kind: 'video', timeMs: 0, durationMs: 60_000 } });
    const scope = createScopeRegistry().open(initOf([
      pdfInit('A', { itemId: a.itemId, sha256: a.sha, pageCount: 120 }), timeInit('B', { itemId: b.itemId, sha256: b.sha, durationMs: 90_000 }),
    ]));
    const map = citeMaterialsOf(deps, [row('A', a), row('B', b)], scope);
    expect(map.get('A')).toMatchObject({ kind: 'pdf', pageCount: 120 });
    expect(map.get('B')).toEqual({ kind: 'time', durationMs: 90_000 });
  });

  it('a paragraph counts as shown when it starts inside the page\'s first 12,000 characters: 11,999 does, 12,000 does not', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 2 }, ready: true, paragraphs: { 0: [0, 11_999, 12_000, 13_000], 1: [] } });
    expect(paragraphFactsOf(deps.text, a.sha, 0)).toEqual({ count: 4, shown: 2 });
    expect(paragraphFactsOf(deps.text, a.sha, 1)).toBeNull();
    const notReady = seed({ type: 'pdf', doc: { pageCount: 2 }, ready: false, paragraphs: { 0: [0] } });
    expect(paragraphFactsOf(deps.text, notReady.sha, 0)).toBeNull();
  });
});

describe('the check map of a scope\'s own materials (what a propose call may name)', () => {
  it('a document\'s page count and its paragraph facts as paragraphFactsOf gives them, a recording\'s length; a key the scope does not hold is absent', () => {
    const a = seed({ type: 'pdf', doc: { pageCount: 9 }, ready: true, paragraphs: { 0: [0, 11_999, 12_000] } });
    const b = seed({ type: 'video' });
    const c = seed({ type: 'audio' });
    const scope = createScopeRegistry().open(initOf([
      pdfInit('A', { itemId: a.itemId, sha256: a.sha, pageCount: 120 }), timeInit('B', { itemId: b.itemId, sha256: b.sha, durationMs: 90_000 }),
      timeInit('C', { itemId: c.itemId, sha256: c.sha, media: 'audio', durationMs: null }),
    ]));
    const map = scopeCiteMaterials(scope, deps.text);
    expect([...map.keys()].sort()).toEqual(['A', 'B', 'C']);
    const pdf = map.get('A')!;
    if (pdf === 'removed' || pdf === 'inactive' || pdf.kind !== 'pdf') throw new Error('a document');
    // The scope's page count (the reader's), and the file's paragraphs as they are now.
    expect(pdf.pageCount).toBe(120);
    expect(pdf.paragraphs(0)).toEqual(paragraphFactsOf(deps.text, a.sha, 0));
    expect(pdf.paragraphs(0)).toEqual({ count: 3, shown: 2 });
    expect(pdf.paragraphs(1)).toBeNull();
    expect(map.get('B')).toEqual({ kind: 'time', durationMs: 90_000 });
    expect(map.get('C')).toEqual({ kind: 'time', durationMs: null });
    expect(map.has('D')).toBe(false);
  });
});
