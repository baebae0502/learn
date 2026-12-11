import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LearnError, MARK_START, newId, nowIso, type AnnotationOp, type AnnotationType, type SourceAnchor } from '@learn/domain';
import { AnnotationsRepository, LibraryRepository, SubtitlesRepository, migrate, openDatabase, type AssetRow, type Db } from '@learn/db';
import { searchBody, searchMatches } from './search';

let db: Db;
let repo: LibraryRepository;
beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db, { dbFile: null });
  repo = new LibraryRepository(db);
});
afterEach(() => db.close());

let seq = 0;
function item(type: 'pdf' | 'video' = 'pdf'): { itemId: string; sha: string } {
  seq += 1;
  const sha = seq.toString(16).padStart(64, '0');
  const now = nowIso();
  const asset: AssetRow = {
    id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null,
    originalName: 'a.pdf', mime: type === 'pdf' ? 'application/pdf' : 'video/mp4', size: 10, availability: 'available', createdAt: now, checkedAt: now,
  };
  const itemId = newId();
  repo.insertImported({ item: { id: itemId, type, title: `item ${seq}`, createdAt: now }, asset, assetIsNew: true, revision: { id: newId(), createdAt: now }, job: null });
  return { itemId, sha };
}
const put = (sha: string, page: number, text: string) =>
  db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)').run(sha, page, text.normalize('NFC'));
const live = () => new AbortController().signal;

describe('searchBody', () => {
  it('a one-letter query has no body words: nothing is searched', async () => {
    const a = item();
    put(a.sha, 0, '형광 현미경');
    expect(await searchBody(db, '형', live())).toEqual({ itemIds: [], searched: false });
    expect(await searchBody(db, '  ', live())).toEqual({ itemIds: [], searched: false });
    expect(await searchBody(db, '형광', live())).toEqual({ itemIds: [a.itemId], searched: true }); // positive control
  });

  it('three letters use the index, two letters the scan, and a mix needs both on one page', async () => {
    const a = item();
    const b = item();
    put(a.sha, 0, '형광 현미경 관찰');
    put(b.sha, 0, 'signal transduction 형광');
    put(b.sha, 1, '세포 기록');
    expect((await searchBody(db, '현미경', live())).itemIds).toEqual([a.itemId]);
    expect((await searchBody(db, '형광', live())).itemIds.sort()).toEqual([a.itemId, b.itemId].sort());
    expect((await searchBody(db, 'transduction 형광', live())).itemIds).toEqual([b.itemId]);
    expect((await searchBody(db, 'transduction 세포', live())).itemIds).toEqual([]); // two pages of one file are not one page
    expect((await searchBody(db, 'xylophone', live())).searched).toBe(true);
  });

  it('a scan in several chunks gives what one chunk gives', async () => {
    for (let i = 0; i < 6; i++) put(item().sha, 0, i % 2 === 0 ? `형광 ${i}` : `세포 ${i}`);
    const whole = await searchBody(db, '형광', live());
    expect(whole.itemIds).toHaveLength(3);
    expect(await searchBody(db, '형광', live(), 2)).toEqual(whole);
  });

  it('a scan stopped after its first chunk reads no second one and answers CANCELLED', async () => {
    for (let i = 0; i < 6; i++) put(item().sha, 0, `형광 ${i}`);
    const ctl = new AbortController();
    let reads = 0;
    const real = db.prepare.bind(db);
    const spy = {
      prepare: (sql: string) => {
        const stmt = real(sql);
        if (!sql.includes('p.id > ?')) return stmt;
        return {
          pluck: () => ({
            all: (...args: unknown[]) => {
              reads += 1;
              const rows = (stmt.pluck() as unknown as { all: (...a: unknown[]) => unknown }).all(...args);
              if (reads === 1) ctl.abort();
              return rows;
            },
          }),
        };
      },
    };
    const proxy = new Proxy(db, { get: (t, k) => (k === 'prepare' ? spy.prepare : Reflect.get(t, k) as unknown) });
    const err = await searchBody(proxy, '형광', ctl.signal, 2).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LearnError);
    expect((err as LearnError).code).toBe('CANCELLED');
    expect(reads).toBe(1);
    // positive control: the same scan, not stopped, reads every chunk.
    reads = 0;
    expect((await searchBody(proxy, '형광', new AbortController().signal, 2)).itemIds).toHaveLength(6);
    expect(reads).toBeGreaterThan(1);
  });

  it('an indexed query stopped before it starts answers CANCELLED', async () => {
    put(item().sha, 0, 'transduction');
    const ctl = new AbortController();
    ctl.abort();
    const statements: string[] = [];
    const real = db.prepare.bind(db);
    const proxy = new Proxy(db, { get: (t, k) => (k === 'prepare' ? (sql: string) => (statements.push(sql), real(sql)) : (Reflect.get(t, k) as unknown)) });
    // positive control: the same query, not stopped, prepares its statement
    expect((await searchBody(proxy, 'transduction', live())).itemIds).toHaveLength(1);
    expect(statements.length).toBeGreaterThan(0);
    statements.length = 0;
    await expect(searchBody(proxy, 'transduction', ctl.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(statements, 'a stopped query does not start its statement').toEqual([]);
  });
});

function cuesOf(itemId: string, texts: string[], extra = 0): string {
  seq += 1;
  const sha = (0x9000 + seq).toString(16).padStart(64, 'c');
  const now = nowIso();
  const asset: AssetRow = {
    id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null,
    originalName: 'a.srt', mime: 'application/x-subrip', size: 9 + extra, availability: 'available', createdAt: now, checkedAt: now,
  };
  new SubtitlesRepository(db).attach({
    itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: now }, language: null, createdAt: now,
    cues: texts.map((text, i) => ({ startMs: i * 1000, endMs: i * 1000 + 900, text: text.normalize('NFC') })),
  });
  return asset.id;
}

describe('searchBody with subtitle cues', () => {
  it('is the union of PDFs with a page and live videos with a cue; a trashed video is left out', async () => {
    const pdf = item();
    put(pdf.sha, 0, '칼슘 펌프 형광');
    const v = item('video');
    cuesOf(v.itemId, ['칼슘 펌프가 돈다']);
    const gone = item('video');
    cuesOf(gone.itemId, ['칼슘 펌프']);
    expect((await searchBody(db, '칼슘 펌프', live())).itemIds.sort()).toEqual([pdf.itemId, v.itemId, gone.itemId].sort());
    repo.trash([gone.itemId]);
    expect((await searchBody(db, '칼슘 펌프', live())).itemIds.sort()).toEqual([pdf.itemId, v.itemId].sort());
  });

  it('a two-letter scan covers pages and cues, in chunks, under one signal', async () => {
    const pdf = item();
    put(pdf.sha, 0, '형광 하나');
    const v = item('video');
    cuesOf(v.itemId, ['형광 하나', '둘', '셋', '넷']);
    const r = await searchBody(db, '형광', live(), 1);
    expect(r).toEqual({ itemIds: expect.arrayContaining([pdf.itemId, v.itemId]) as string[], searched: true });
    expect(r.itemIds).toHaveLength(2);
    const ctl = new AbortController();
    ctl.abort();
    await expect(searchBody(db, '형광', ctl.signal, 1)).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('searchMatches', () => {
  it('gives a PDF its pages as page rows; a trashed one none', () => {
    const a = item();
    put(a.sha, 4, 'later 형광 page');
    put(a.sha, 1, 'earlier 형광 page');
    put(a.sha, 2, 'nothing here');
    const r = searchMatches(db, a.itemId, '형광');
    expect(r.total).toBe(2);
    expect(r.matches.map((m) => (m.kind === 'page' ? m.pageIndex : -1))).toEqual([1, 4]);
    expect(r.matches[0]!.snippet).toContain(MARK_START);
    expect(searchMatches(db, a.itemId, 'earlier').matches).toHaveLength(1);
    expect(searchMatches(db, a.itemId, '형')).toEqual({ matches: [], total: 0, noteTotal: 0 });
    repo.trash([a.itemId]);
    expect(searchMatches(db, a.itemId, '형광')).toEqual({ matches: [], total: 0, noteTotal: 0 });
  });

  it('gives a video its cues as time rows, with the track set only for two or more tracks', () => {
    const v = item('video');
    put(v.sha, 0, '형광'); // a page text of the video file itself is not a match
    const first = cuesOf(v.itemId, ['앞', '형광 현미경']);
    expect(searchMatches(db, v.itemId, '현미경')).toEqual({ matches: [{ kind: 'time', startMs: 1000, snippet: expect.stringContaining(MARK_START) as string, track: null }], total: 1, noteTotal: 0 });
    cuesOf(v.itemId, ['형광 현미경'], 1);
    const r = searchMatches(db, v.itemId, '현미경');
    expect(r.total).toBe(2);
    expect(r.matches.map((m) => m.kind === 'time' && m.track)).toContain(first);
    repo.trash([v.itemId]);
    expect(searchMatches(db, v.itemId, '현미경')).toEqual({ matches: [], total: 0, noteTotal: 0 });
  });

  it('an item that does not exist is NOT_FOUND', () => {
    expect(() => searchMatches(db, newId(), '형광')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

// --- notes (Task 7) ---
const revisionOf = (itemId: string): string =>
  db.prepare("SELECT r.id FROM source_revisions r JOIN item_assets ia ON ia.asset_id = r.asset_id AND ia.role = 'original' WHERE ia.item_id = ?").pluck().get(itemId) as string;
const region = (revisionId: string, pageIndex: number, y = 0): SourceAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [[0, y, 10, y, 0, y + 10, 10, y + 10]], coordinateSpace: 'pdf-user-space' });
const note = (itemId: string, anchor: (rev: string) => SourceAnchor, text: string, type: AnnotationType = 'note'): string => {
  const id = newId();
  const op: AnnotationOp = { op: 'create', annotation: { id, type, color: 1, anchor: anchor(revisionOf(itemId)), body: { text } } };
  new AnnotationsRepository(db).apply(itemId, newId(), [op], nowIso());
  return id;
};
const kinds = (r: ReturnType<typeof searchMatches>): string[] => r.matches.map((m) => (m.kind === 'page' ? `p${m.pageIndex}` : m.kind === 'note' ? `n${m.pageIndex ?? m.atMs}` : `t${m.startMs}`));

describe('searchBody: notes are the third source', () => {
  it('finds an item by a note, by the index and by the scan, and wants every word in one note', async () => {
    const a = item();
    const b = item();
    note(a.itemId, (r) => region(r, 0), '세포막 형광');
    note(b.itemId, (r) => region(r, 0), '세포막');
    note(b.itemId, (r) => region(r, 1), 'transduction');
    expect((await searchBody(db, '세포막', live())).itemIds.sort()).toEqual([a.itemId, b.itemId].sort());
    expect((await searchBody(db, '형광', live())).itemIds).toEqual([a.itemId]); // the scan
    expect((await searchBody(db, '세포막 transduction', live())).itemIds).toEqual([]); // two notes of one item are not one note
    expect(await searchBody(db, '형광', live(), 1)).toEqual({ itemIds: [a.itemId], searched: true }); // chunked scan
  });

  it('unions the sources: a page, a cue and a note of different items', async () => {
    const p = item();
    const n = item();
    put(p.sha, 0, '현미경 관찰');
    note(n.itemId, (r) => region(r, 0), '현미경 메모');
    expect((await searchBody(db, '현미경', live())).itemIds.sort()).toEqual([p.itemId, n.itemId].sort());
    expect((await searchBody(db, '관찰', live())).itemIds).toEqual([p.itemId]);
  });

  it('a deleted note and a trashed item are not found', async () => {
    const a = item();
    const id = note(a.itemId, (r) => region(r, 0), '현미경 형광');
    expect((await searchBody(db, '현미경', live())).itemIds).toEqual([a.itemId]);
    new AnnotationsRepository(db).apply(a.itemId, newId(), [{ op: 'delete', id, expectedVersion: 1 }], nowIso());
    expect((await searchBody(db, '현미경', live())).itemIds).toEqual([]);
    expect((await searchBody(db, '형광', live())).itemIds).toEqual([]);
  });
});

describe('searchMatches: notes among the rows', () => {
  it('mixes a PDF page rows and note rows by page, a page row first on the same page', () => {
    const a = item();
    put(a.sha, 1, '형광 둘째 쪽');
    put(a.sha, 4, '형광 다섯째 쪽');
    note(a.itemId, (r) => region(r, 1, 100), '형광 필기 하나');
    note(a.itemId, (r) => region(r, 2, 0), '형광 필기 둘');
    const r = searchMatches(db, a.itemId, '형광');
    expect(kinds(r)).toEqual(['p1', 'n1', 'n2', 'p4']);
    expect(r.total).toBe(4);
    expect(r.noteTotal).toBe(2);
  });

  it('orders the notes of one page by their place on it, as the 필기 pane does (compareReading): not by the time made, the id or the rank', () => {
    const a = item();
    const rev = revisionOf(a.itemId);
    // Made in the reverse of reading order: the lower note first, with the smaller id and the earlier time, and a stronger match.
    const low = { id: '00000000-0000-4000-8000-000000000001', y: 100, text: '형광 형광 형광 아래쪽 노트' };
    const high = { id: '00000000-0000-4000-8000-000000000002', y: 600, text: '형광 위쪽 노트' };
    const notes = new AnnotationsRepository(db);
    for (const [n, at] of [[low, '2026-12-01T00:00:00.000Z'], [high, '2026-12-01T00:00:01.000Z']] as const) {
      notes.apply(a.itemId, newId(), [{ op: 'create', annotation: { id: n.id, type: 'note', color: 1, anchor: region(rev, 2, n.y), body: { text: n.text } } }], at);
    }
    const rows = searchMatches(db, a.itemId, '형광').matches;
    expect(rows.map((m) => (m.kind === 'note' ? m.annotationId : m.kind))).toEqual([high.id, low.id]);
    // Through the scan (two letters) as through the index.
    expect(searchMatches(db, a.itemId, '노트').matches.map((m) => (m.kind === 'note' ? m.annotationId : m.kind))).toEqual([high.id, low.id]);
  });

  it('puts a note on page two between the page rows of pages one and five', () => {
    const a = item();
    put(a.sha, 1, '형광 쪽');
    put(a.sha, 4, '형광 쪽');
    note(a.itemId, (r) => region(r, 2), '형광 필기');
    expect(kinds(searchMatches(db, a.itemId, '형광'))).toEqual(['p1', 'n2', 'p4']);
  });

  it('cuts 21 matches to 20 rows, with the total of all and the number of notes', () => {
    const a = item();
    for (let i = 0; i < 21; i += 1) note(a.itemId, (r) => region(r, i), `형광 ${i}`);
    const r = searchMatches(db, a.itemId, '형광');
    expect(r.matches).toHaveLength(20);
    expect(r.total).toBe(21);
    expect(r.noteTotal).toBe(21);
    expect(r.matches.every((m) => m.kind === 'note')).toBe(true);
    // a page row and 20 notes: the 20 rows are the first twenty by place
    const b = item();
    put(b.sha, 30, '형광 쪽');
    for (let i = 0; i < 20; i += 1) note(b.itemId, (rv) => region(rv, i), `형광 ${i}`);
    const rb = searchMatches(db, b.itemId, '형광');
    expect(rb.matches).toHaveLength(20);
    expect(rb.total).toBe(21);
    expect(rb.noteTotal).toBe(20);
    expect(rb.matches.some((m) => m.kind === 'page')).toBe(false);
  });

  it('gives a video its cues and notes by time, a cue first at the same time', () => {
    const v = item('video');
    cuesOf(v.itemId, ['앞', '형광 현미경']); // the cue at 1000
    note(v.itemId, (r) => ({ kind: 'video', revisionId: r, startMs: 500, endMs: 500 }), '형광 메모', 'memo');
    note(v.itemId, (r) => ({ kind: 'video', revisionId: r, startMs: 1000, endMs: 1000 }), '형광 메모 둘', 'memo');
    note(v.itemId, (r) => ({ kind: 'video', revisionId: r, startMs: 7000, endMs: 7000 }), '형광 메모 셋', 'memo');
    const r = searchMatches(db, v.itemId, '형광');
    expect(kinds(r)).toEqual(['n500', 't1000', 'n1000', 'n7000']);
    expect(r.noteTotal).toBe(3);
    expect(r.total).toBe(4);
  });

  it('a trashed item has no matches, notes included', () => {
    const a = item();
    note(a.itemId, (r) => region(r, 0), '형광');
    expect(searchMatches(db, a.itemId, '형광').noteTotal).toBe(1);
    repo.trash([a.itemId]);
    expect(searchMatches(db, a.itemId, '형광')).toEqual({ matches: [], total: 0, noteTotal: 0 });
  });
});
