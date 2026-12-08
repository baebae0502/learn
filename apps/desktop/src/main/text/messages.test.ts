import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkWorkerMessage, workerMessage } from './messages';

const jobId = randomUUID();
const at = (nextPage: number, pages: number | null, outlined = pages !== null) => ({ jobId, nextPage, pages, outlined });
const outline = (over: Record<string, unknown> = {}) => ({ type: 'outline', jobId, total: 2, entries: [{ title: 'One', depth: 0, pageIndex: 0 }, { title: 'Two', depth: 1, pageIndex: null }], ...over });
const paras = (texts: string[], over: Array<Array<[number, number]>> = texts.map((t) => (t === '' || t.length > 3000 ? [] : [[0, t.length]]))) => over;
const pagesMsg = (n: number, len = 3, over: Record<string, unknown> = {}) => {
  const t = texts(n, len);
  return { type: 'pages', jobId, from: 0, texts: t, paras: paras(t), ...over };
};
const texts = (n: number, len = 3) => Array.from({ length: n }, () => 'x'.repeat(len));

describe('worker messages', () => {
  it('takes the sequence opened, outline, pages from 0, pages from 20, done', () => {
    expect(checkWorkerMessage({ type: 'opened', jobId, pages: 30 }, at(0, null))).toEqual({ type: 'opened', jobId, pages: 30 });
    expect(checkWorkerMessage(outline(), at(0, 30, false))?.type).toBe('outline');
    expect(checkWorkerMessage(pagesMsg(20), at(0, 30))?.type).toBe('pages');
    expect(checkWorkerMessage({ ...pagesMsg(10), from: 20 }, at(20, 30))?.type).toBe('pages');
    expect(checkWorkerMessage({ type: 'done', jobId, pages: 30, truncated: false }, at(30, 30))?.type).toBe('done');
    expect(checkWorkerMessage({ type: 'failed', jobId, reason: 'locked' }, at(0, null))?.type).toBe('failed');
  });
  it('turns away what does not fit', () => {
    const bad = (raw: unknown, where = at(0, 30)) => expect(checkWorkerMessage(raw, where)).toBeNull();
    bad({ type: 'opened', jobId: randomUUID(), pages: 3 }, at(0, null));
    bad({ type: 'opened', jobId, pages: 3 }, at(0, 3));
    bad(pagesMsg(1), at(0, null));
    bad({ ...pagesMsg(1), from: 2 });
    bad(pagesMsg(21), at(0, 100));
    bad(pagesMsg(0));
    bad(pagesMsg(1, 100_001));
    bad(pagesMsg(7, 100_000), at(0, 100));
    bad({ ...pagesMsg(2), from: 29 }, at(29, 30));
    bad({ ...pagesMsg(1), extra: 1 });
    bad({ type: 'failed', jobId, reason: 'bogus' });
    bad({ type: 'done', jobId, pages: 3, truncated: false }, at(0, null));
    bad({ type: 'nope', jobId });
    bad('opened');
    bad(null);
  });
  it('refuses a page count the store cannot keep, and takes the count it can', () => {
    expect(checkWorkerMessage({ type: 'opened', jobId, pages: 1_000_000 }, at(0, null))).not.toBeNull();
    expect(checkWorkerMessage({ type: 'opened', jobId, pages: 1_000_001 }, at(0, null))).toBeNull();
  });
  it('lets a batch reach the batch limit plus one page and no more', () => {
    const ok = Array.from({ length: 6 }, () => 'x'.repeat(100_000)); // 600,000
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: ok, paras: ok.map(() => []) }, at(0, 100))).not.toBeNull();
    const over = [...ok.slice(0, 5), 'x'.repeat(100_000), 'y'];
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: over, paras: over.map(() => []) }, at(0, 100))).toBeNull();
  });
  it('takes the outline once, right after opened, and nothing else before it', () => {
    expect(checkWorkerMessage(outline(), at(0, 3, false))).toEqual(outline());
    expect(checkWorkerMessage(outline({ total: 0, entries: [] }), at(0, 3, false))).not.toBeNull();
    // A positive control for each refusal below: the same message in the right place is taken.
    expect(checkWorkerMessage(pagesMsg(1), at(0, 3, true))).not.toBeNull();
    expect(checkWorkerMessage(pagesMsg(1), at(0, 3, false))).toBeNull(); // pages before the outline
    expect(checkWorkerMessage({ type: 'done', jobId, pages: 3, truncated: false }, at(3, 3, true))).not.toBeNull();
    expect(checkWorkerMessage({ type: 'done', jobId, pages: 3, truncated: false }, at(0, 3, false))).toBeNull(); // done before the outline
    expect(checkWorkerMessage({ type: 'failed', jobId, reason: 'damaged' }, at(0, 3, false))).not.toBeNull();
  });
  it('turns away an outline that does not fit', () => {
    const bad = (raw: unknown, where = at(0, 3, false)) => expect(checkWorkerMessage(raw, where)).toBeNull();
    expect(checkWorkerMessage(outline(), at(0, 3, false))).not.toBeNull();
    bad(outline(), at(0, null, false)); // before opened
    bad(outline(), at(0, 3, true)); // a second one
    bad(outline({ entries: Array.from({ length: 301 }, () => ({ title: 'x', depth: 0, pageIndex: 0 })), total: 301 }));
    expect(checkWorkerMessage(outline({ entries: Array.from({ length: 300 }, () => ({ title: 'x'.repeat(300), depth: 8, pageIndex: 2 })), total: 300 }), at(0, 3, false))).not.toBeNull();
    bad(outline({ entries: [{ title: 'x'.repeat(301), depth: 0, pageIndex: 0 }] }));
    bad(outline({ entries: [{ title: 'x', depth: 9, pageIndex: 0 }] }));
    bad(outline({ entries: [{ title: 'x', depth: -1, pageIndex: 0 }] }));
    bad(outline({ entries: [{ title: 'x', depth: 0, pageIndex: 3 }] })); // the document has 3 pages: 0-2
    bad(outline({ entries: [{ title: 'x', depth: 0, pageIndex: -1 }] }));
    bad(outline({ total: -1 }));
    bad(outline({ extra: 1 }));
    bad(outline({ entries: [{ title: 'x', depth: 0, pageIndex: 0, url: 'https://example.org' }] }));
  });
  it('turns away paragraph ranges that do not fit the page texts', () => {
    const ok = (n: Array<Array<[number, number]>>) => checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: ['x'.repeat(10), 'y'.repeat(4000)].slice(0, n.length), paras: n }, at(0, 5));
    expect(ok([[[0, 4], [5, 10]], [[0, 3000], [3000, 4000]]])).not.toBeNull();
    expect(ok([[], []])).not.toBeNull();
    expect(ok([[[0, 4]]])).not.toBeNull();
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: ['abc', 'def'], paras: [[[0, 3]]] }, at(0, 5))).toBeNull(); // one list too few
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: ['abc'], paras: [[[0, 3]], []] }, at(0, 5))).toBeNull(); // one too many
    expect(ok([[[3, 3]], []])).toBeNull(); // from = to
    expect(ok([[[4, 3]], []])).toBeNull();
    expect(ok([[[0, 11]], []])).toBeNull(); // past the text
    expect(ok([[[-1, 3]], []])).toBeNull();
    expect(ok([[], [[0, 3001]]])).toBeNull(); // over 3,000 characters
    expect(ok([[[0, 5], [4, 8]], []])).toBeNull(); // overlap
    expect(ok([[[5, 8], [0, 3]], []])).toBeNull(); // not in order
    expect(ok([[[0, 2], [2, 4]], []])).not.toBeNull(); // touching is not overlapping
    const many = (n: number): Array<[number, number]> => Array.from({ length: n }, (_, i) => [i * 2, i * 2 + 1]);
    const longText = 'z'.repeat(2000);
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: [longText], paras: [many(400)] }, at(0, 5))).not.toBeNull();
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: [longText], paras: [many(401)] }, at(0, 5))).toBeNull();
    expect(checkWorkerMessage({ type: 'pages', jobId, from: 0, texts: ['abc'], paras: [[[0, 1.5]]] }, at(0, 5))).toBeNull();
  });
  it('is a strict schema', () => {
    expect(workerMessage.safeParse({ type: 'done', jobId, pages: 1, truncated: true }).success).toBe(true);
    expect(workerMessage.safeParse({ type: 'done', jobId, pages: 1, truncated: true, x: 1 }).success).toBe(false);
  });
});
