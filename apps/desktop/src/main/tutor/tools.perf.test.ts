import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TextRepository, migrate, openDatabase, type CueRow, type Db } from '@learn/db';
import { extractKey, newId, tutorEnvelope, type ToolChip } from '@learn/domain';
import { scrubMaterial } from './boundary';
import { createScopeRegistry, type AcpScope, type ActiveTurn, type OutlineSnapshot, type ScopeRegistry, type TimeMaterial, type TurnPassage } from './scope';
import { initOf, pdfInit, timeInit } from './scope-kit';
import { callTool, type ToolCallResult, type ToolDeps } from './tools';
let db: Db;

let repo: TextRepository;

beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db, { dbFile: null });
  repo = new TextRepository(db);
});

afterEach(() => db.close());

const SHA = 'a'.repeat(64);

const ITEM = newId();

const REVISION = newId();

const MSG = newId();

const TITLE = 'Attention <<<Is>>> All';

const T0 = '2026-11-10T00:00:00.000Z';

/** Words that only the page texts hold: none may show outside a marker. */

const word = (p: number) => `zebra${p}`;

const pageText = (p: number, len?: number) => {
  const base = `${word(p)} text of page ${p}.`;
  return len === undefined ? base : (base + 'x'.repeat(len)).slice(0, len);
};

/** The extraction job of SHA, as the scheduler would leave it, and its page rows (0-based from `from`). */

function seedJob(state: 'queued' | 'running' | 'done' | 'failed', o: { pages?: number; truncated?: boolean; error?: string; chars?: number } = {}): void {
  const pages = o.pages ?? 0;
  const payload = { sha256: SHA, type: 'pdf', nextPage: pages, pages, chars: o.chars ?? 100_000, truncated: o.truncated ?? false };
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, ?, 1, ?, ?, ?, ?)`)
    .run(newId(), extractKey(SHA), state, o.error ?? null, JSON.stringify(payload), T0, T0);
}

function addRows(texts: readonly string[], from = 0): void {
  const insert = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
  texts.forEach((t, k) => insert.run(SHA, from + k, t));
}

/** A finished document: `n` page rows (page k holds pageText(k + 1)). */

function seedDone(n: number, text: (p: number) => string = (p) => pageText(p), o: { truncated?: boolean } = {}): void {
  seedJob('done', { pages: n, truncated: o.truncated });
  addRows(Array.from({ length: n }, (_, k) => text(k + 1)));
}

const OUTLINE: OutlineSnapshot = {
  entries: [
    { title: 'Introduction', depth: 0, pageIndex: 0 },
    { title: 'Method <<<fake>>>', depth: 1, pageIndex: 4 },
    { title: 'Appendix', depth: 0, pageIndex: null },
  ],
  complete: true,
  total: 3,
};

function scopeOf(o: { pageCount?: number; outline?: OutlineSnapshot | null; readerPage?: number } = {}, turn = true, reg: ScopeRegistry = createScopeRegistry()): AcpScope {
  const s = reg.open(initOf([pdfInit('A', {
    itemId: ITEM, revisionId: REVISION, sha256: SHA, title: TITLE, pageCount: o.pageCount ?? 120, outline: o.outline === undefined ? OUTLINE : o.outline, readerPage: o.readerPage ?? 41,
  })]));
  if (turn) s.activeTurn = newTurn();
  return s;
}

const newTurn = (passages: readonly TurnPassage[] = []): ActiveTurn => ({ tutorMessageId: MSG, passages, pagesReturned: 0, cuesReturned: 0, searches: 0 });

/** The pages a PDF scope has returned, and with what marks. */

function returnedMap(s: AcpScope, key: 'A' | 'B' | 'C' = 'A'): Map<number, string | null> {
  const m = s.materials.get(key)!.material;
  if (m.kind !== 'pdf') throw new Error('a PDF scope');
  return m.returnedPages;
}

const returned = (s: AcpScope): Set<number> => new Set(returnedMap(s).keys());

const ITEM_B = newId();

const ITEM_C = newId();

const REVISION_B = newId();

const REVISION_C = newId();

const SHA_B = 'e'.repeat(64);

const SHA_C = 'c'.repeat(64);

const TITLE_B = 'Lecture <<<on>>> attention';

const TITLE_C = 'Notes';

/** A document A on screen, a recording B and a document C the reader is not showing (no outline known yet). */

function mixedScope(o: { onScreen?: 'A' | 'B' | 'C'; durationB?: number | null; turn?: boolean; passages?: readonly TurnPassage[]; trackB?: TimeMaterial['track'] } = {}, reg: ScopeRegistry = createScopeRegistry()): AcpScope {
  const onScreen = o.onScreen ?? 'A';
  const s = reg.open(initOf([
    pdfInit('A', { itemId: ITEM, revisionId: REVISION, sha256: SHA, title: TITLE, pageCount: 120, outline: OUTLINE, readerPage: onScreen === 'A' ? 41 : null }),
    timeInit('B', {
      itemId: ITEM_B, revisionId: REVISION_B, sha256: SHA_B, title: TITLE_B, durationMs: o.durationB === undefined ? 3_130_000 : o.durationB, readerMs: onScreen === 'B' ? 1_100_000 : null,
      track: o.trackB === undefined ? { assetId: newId(), sha256: TSHA, language: 'ko', cues: 1480 } : o.trackB,
    }),
    pdfInit('C', { itemId: ITEM_C, revisionId: REVISION_C, sha256: SHA_C, title: TITLE_C, pageCount: 12, outline: null, readerPage: onScreen === 'C' ? 0 : null }),
  ], { onScreen }));
  if (o.turn !== false) s.activeTurn = newTurn(o.passages ?? []);
  return s;
}

interface Rig extends ToolDeps { delays: number[]; prioritized: string[]; chips: ToolChip[]; clock: { ms: number } }

/** Fake time: every delay moves the clock by its length; `onDelay` runs after the n-th one. */

function rig(onDelay?: (n: number) => void): Rig {
  const clock = { ms: 1_000_000 };
  const delays: number[] = [];
  const prioritized: string[] = [];
  return {
    // Only the methods the tools may use: no other way to text exists in what they are handed.
    text: {
      pages: (sha, from, to) => repo.pages(sha, from, to), stateOf: (sha) => repo.stateOf(sha),
      paragraphs: (sha, p) => repo.paragraphs(sha, p), paragraphsReady: (sha) => repo.paragraphsReady(sha), paragraphsFailed: (sha) => repo.paragraphsFailed(sha), docFacts: (sha) => repo.docFacts(sha),
    },
    // The search has its own tests (search.test.ts); a read never asks for it.
    search: { bodyHits: () => { throw new Error('no search in a read test'); }, cueHits: () => { throw new Error('no search in a read test'); }, stateOf: (sha) => repo.stateOf(sha) },
    cues: { cueRun: () => { throw new Error('no cues in a PDF test'); }, cuesAt: () => { throw new Error('no cues in a PDF test'); } },
    prioritize: (sha) => void prioritized.push(sha),
    delay: async (ms) => {
      delays.push(ms);
      clock.ms += ms;
      onDelay?.(delays.length);
    },
    now: () => clock.ms,
    delays, prioritized, chips: [], clock,
  };
}

const call = (s: AcpScope, name: string, args: unknown, d: Rig = rig()): Promise<ToolCallResult> =>
  callTool(s, name, args, d, (chip) => void d.chips.push(chip));

const BLOCK = /<<<LEARN-MATERIAL ([0-9a-f]{12}) ([^>\n]*)>>>\n([\s\S]*?)\n<<<END LEARN-MATERIAL \1>>>/g;

/** Each marked block of a result: its attribute and what it holds. */

const blocks = (text: string) => [...text.matchAll(BLOCK)].map((m) => ({ nonce: m[1]!, attr: m[2]!, body: m[3]! }));

const outside = (text: string) => text.replace(BLOCK, '');

const wrapped = (s: AcpScope, body: string, attr: string) => `<<<LEARN-MATERIAL ${s.nonce} ${attr}>>>\n${scrubMaterial(body, s.nonce)}\n<<<END LEARN-MATERIAL ${s.nonce}>>>`;

/** Every result's checks: the envelope is valid, and no page word stands outside a marker of this session. */

function checked(r: ToolCallResult, s: AcpScope): ToolCallResult {
  if (r.envelope) {
    expect(tutorEnvelope.parse(r.envelope)).toEqual(r.envelope);
    expect(outside(JSON.stringify(r.envelope).replaceAll('\\n', '\n'))).not.toMatch(/zebra/);
  }
  expect(outside(r.text)).not.toMatch(/zebra/);
  for (const b of blocks(r.text)) expect(b.nonce).toBe(s.nonce);
  return r;
}




const passage = (o: Partial<TurnPassage> & Pick<TurnPassage, 'n' | 'kind'>): TurnPassage => ({ key: 'A', pageIndex: null, startMs: null, endMs: null, image: null, ...o });

const PROMPT_NOTE = "(their text and the user's questions about them are in the prompt)";



/*
 * The time material: a scope of a recording, a track of cues held in memory (the repository's own tests read its SQL),
 * and each case's own scope — one scope's returned cues would turn a second case's reads into duplicates.
 */

const TSHA = 'b'.repeat(64);

const DURATION = 3_130_000; // 52:10

const cueText = (i: number): string => `zebra-cue-${i}`;

/** `n` cues, one every `stepMs`, each lasting a step. */

const evenCues = (n: number, stepMs = 2_000, text: (i: number) => string = cueText): CueRow[] =>
  Array.from({ length: n }, (_, i) => ({ index: i, startMs: i * stepMs, endMs: (i + 1) * stepMs, text: text(i) }));

/** The two reads the tools may make of a track, as the repository's SQL answers them. */

function fakeCues(list: readonly CueRow[]): ToolDeps['cues'] {
  return {
    cueRun: (sha, fromMs, endMs) => {
      if (sha !== TSHA) return [];
      const first = list.find((c) => c.endMs > fromMs && c.startMs > fromMs - 600_000);
      return first === undefined ? [] : list.filter((c) => c.index >= first.index && c.startMs < endMs).slice(0, 20_000);
    },
    cuesAt: (sha, atMs, max = 3) => (sha !== TSHA ? [] : list.filter((c) => c.startMs <= atMs && c.startMs > atMs - 600_000 && c.endMs > atMs).slice(-max)),
  };
}

type TimeOptions = { media?: TimeMaterial['media']; durationMs?: number; readerMs?: number; track?: TimeMaterial['track']; turn?: boolean; cues?: number };

function timeScope(o: TimeOptions = {}): AcpScope {
  const track = o.track === undefined ? { assetId: newId(), sha256: TSHA, language: 'ko', cues: o.cues ?? 1480 } : o.track;
  const s = createScopeRegistry().open(initOf([timeInit('A', {
    itemId: ITEM, revisionId: REVISION, sha256: SHA, title: TITLE, media: o.media ?? 'video', durationMs: o.durationMs ?? DURATION, readerMs: o.readerMs ?? 1_100_000, track,
  })]));
  if (o.turn !== false) s.activeTurn = newTurn();
  return s;
}

function returnedCues(s: AcpScope): Set<string> {
  const m = s.materials.get('A')!.material;
  if (m.kind !== 'time') throw new Error('a time scope');
  return m.returnedCues;
}

/** A rig whose text index and scheduler are not to be touched: a recording has no page text. */

function trig(list: readonly CueRow[]): Rig {
  const d = rig();
  const nope = (): never => { throw new Error('a recording has no page text'); };
  d.text = { pages: nope, stateOf: nope, paragraphs: nope, paragraphsReady: nope, paragraphsFailed: nope, docFacts: nope };
  d.prioritize = () => { throw new Error('a recording asks nothing of the text scheduler'); };
  d.cues = fakeCues(list);
  return d;
}

const READ_NULLS = { pageFrom: null, pageTo: null } as const;

const title = (s: AcpScope) => wrapped(s, TITLE, 'title');

/** The text by line, the title's block standing as `<T>` (it holds lines of its own). */

const lines = (r: ToolCallResult) => r.text.replace(/<<<LEARN-MATERIAL \w+ title>>>\n[^\n]*\n<<<END LEARN-MATERIAL \w+>>>/, '<T>').split('\n');

/** The cue lines inside the transcript block of a result. */

const cueLines = (r: ToolCallResult) => (blocks(r.text).find((b) => b.attr === 'transcript')?.body ?? '').split('\n').filter((l) => l !== '');


describe('read_transcript', () => {
  const HEAD = (_s: AcpScope, span: string, returned: number, total: number, limited: boolean, next: string, lang = 'ko') =>
    `read_transcript · <T> · ${span} of 52:10 · subtitles ${lang} · returned ${returned} of ${total} cues · limited: ${limited ? 'yes' : 'no'} · next: ${next}`;
  it('400 cues and 24,000 characters take under 20 ms (spec 16: the unit bound)', async () => {
    const s = timeScope({ cues: 400 });
    const list = evenCues(400, 1_000, (i) => `${cueText(i)}${'x'.repeat(60 - cueText(i).length)}`);
    const d = trig(list);
    await call(timeScope({ cues: 400 }), 'read_transcript', { from_ms: 0 }, d); // warms the code paths
    const t0 = performance.now();
    const r = await call(s, 'read_transcript', { from_ms: 0 }, d);
    const ms = performance.now() - t0;
    checked(r, s);
    console.log('[measure] read-transcript-400', ms);
    expect(r.envelope).toMatchObject({ returned: 400, limited: false });
    expect(ms).toBeLessThan(20);
  });
});



/** A page of paragraphs: their text joined by a blank line, and where each lies in it (what the extractor stores), then a tail outside any paragraph. */

interface SeedPage { text: string; paras: Array<[number, number]> }

function paraPage(paras: readonly string[], tail = ''): SeedPage {
  let text = '';
  const ranges: Array<[number, number]> = [];
  for (const p of paras) {
    if (text !== '') text += '\n\n';
    ranges.push([text.length, text.length + p.length]);
    text += p;
  }
  return { text: tail === '' ? text : `${text}\n\n${tail}`, paras: ranges };
}

/** A file's pages as the text worker leaves them: the page rows, their paragraph rows and the job (v2 done, or v1 only). */

function seedDoc(sha: string, pages: readonly SeedPage[], o: { v2?: boolean } = {}): void {
  const payload = { sha256: sha, type: 'pdf', nextPage: pages.length, pages: pages.length, chars: 100_000, truncated: false };
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'done', 1, NULL, ?, ?, ?)`)
    .run(newId(), extractKey(sha, o.v2 === false ? 'pdf-text-1' : undefined), JSON.stringify(payload), T0, T0);
  pages.forEach((pg, k) => {
    db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)').run(sha, k, pg.text);
    pg.paras.forEach(([from, to], i) => {
      db.prepare('INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, ?)').run(sha, k, i, from, to, 'pdf-para-1');
    });
  });
}

const paraText = (page: number, k: number, len = 0): string => `zebra-p${page}-${k} body`.padEnd(len, '.');

const noMarks = (text: string): SeedPage => ({ text, paras: [] });

describe('read_pdf_pages with paragraph marks', () => {
  it('reads of five pages with twelve paragraphs of 4,000 characters each take under 20 ms', async () => {
    const pages = Array.from({ length: 5 }, (_, p) => paraPage(Array.from({ length: 12 }, (_, k) => paraText(p + 1, k + 1, 330))));
    seedDoc(SHA, pages);
    const time = async (): Promise<number> => {
      const s = scopeOf();
      const d = rig();
      const t0 = performance.now();
      const r = await call(s, 'read_pdf_pages', { from: 1, to: 5 }, d);
      const ms = performance.now() - t0;
      expect(r.envelope!.returned).toBe(5);
      return ms;
    };
    await time(); // warms the code paths
    const ms = Math.min(await time(), await time(), await time());
    // eslint-disable-next-line no-console
    console.log('[measure] read-pages-paragraphs', ms);
    expect(ms).toBeLessThan(20);
  });
});
