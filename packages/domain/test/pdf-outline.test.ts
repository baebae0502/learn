import { describe, expect, it, vi } from 'vitest';
import { flattenOutline, outlineEntries, outlineRows, pageOfDestination, type OutlineNodeLike, type OutlineSource } from '../src/index';

const node = (title: string, items: OutlineNodeLike[] = [], dest: OutlineNodeLike['dest'] = null): OutlineNodeLike => ({ title, dest, items });
const REF = { num: 9, gen: 0 };
const source = (over: Partial<OutlineSource> = {}): OutlineSource => ({
  getDestination: async (name) => (name === 'ch1' ? [REF, { name: 'XYZ' }, 0, 700, null] : null),
  getPageIndex: async () => 4,
  ...over,
});

describe('outlineRows and flattenOutline', () => {
  const tree = [node('Chapter 1', [node('1.1 Intro'), node('1.2 Scope')], 'ch1'), node('Chapter 2', [node('2.1', [node('2.1.1')])])];

  it('has no rows without an outline', () => {
    expect(outlineRows(null)).toEqual([]);
    expect(outlineRows([])).toEqual([]);
  });
  it('numbers a row by its path and keeps the depth and destination', () => {
    const rows = outlineRows(tree);
    expect(rows.map((r) => r.id)).toEqual(['0', '1']);
    expect(rows[1]!.children[0]!.children[0]).toMatchObject({ id: '1.0.0', title: '2.1.1', depth: 2, children: [] });
    expect(rows[0]).toMatchObject({ depth: 0, dest: 'ch1', url: null });
  });
  it('gives an untitled entry a dash', () => {
    expect(outlineRows([node('  ')])[0]!.title).toBe('–');
  });
  it('lists the rows in reading order, children after their parent', () => {
    expect(flattenOutline(outlineRows(tree)).map((r) => r.id)).toEqual(['0', '0.0', '0.1', '1', '1.0', '1.0.0']);
  });
});

describe('pageOfDestination', () => {
  it('is the page from 1 of a named destination, an explicit one, or a page number', async () => {
    expect(await pageOfDestination(source(), 'ch1')).toBe(5);
    expect(await pageOfDestination(source(), [REF, { name: 'Fit' }])).toBe(5);
    expect(await pageOfDestination(source(), [2, { name: 'Fit' }])).toBe(3);
  });
  it('is null when the destination names nothing', async () => {
    expect(await pageOfDestination(source(), 'nobody')).toBeNull();
    expect(await pageOfDestination(source(), [null])).toBeNull();
    expect(await pageOfDestination(source(), ['text'])).toBeNull();
  });
});

describe('outlineEntries', () => {
  const never = () => false;
  const flat = (n: number, over: Partial<OutlineNodeLike> = {}): OutlineNodeLike[] => Array.from({ length: n }, (_, i) => ({ ...node(`Entry ${i}`, [], 'ch1'), ...over }));

  it('has nothing without an outline', async () => {
    expect(await outlineEntries(source(), null, never)).toEqual({ total: 0, entries: [] });
  });
  it('lists the entries in reading order with a depth and a 0-based page', async () => {
    const got = await outlineEntries(source(), [node('A', [node('B', [], 'ch1')], 'ch1'), node('C')], never);
    expect(got).toEqual({
      total: 3,
      entries: [
        { title: 'A', depth: 0, pageIndex: 4 },
        { title: 'B', depth: 1, pageIndex: 4 },
        { title: 'C', depth: 0, pageIndex: null },
      ],
    });
  });
  it('counts every entry and sends the first 300', async () => {
    const got = await outlineEntries(source(), flat(302), never);
    expect(got.total).toBe(302);
    expect(got.entries).toHaveLength(300);
    expect(got.entries[299]!.title).toBe('Entry 299');
  });
  it('cuts a title at 300 and a depth at 8', async () => {
    let deep = node('leaf');
    for (let i = 0; i < 9; i++) deep = node(`level ${8 - i}`, [deep]);
    const got = await outlineEntries(source(), [node('t'.repeat(301)), deep], never);
    expect(got.entries[0]!.title).toHaveLength(300);
    expect(got.entries.map((e) => e.depth)).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8]);
  });
  it('does not cut a title inside a surrogate pair', async () => {
    const got = await outlineEntries(source(), [node('a'.repeat(299) + '😀')], never);
    expect(got.entries[0]!.title).toBe('a'.repeat(299));
  });
  it('gives an entry no page when its destination throws or names no page', async () => {
    const throwing = source({ getPageIndex: async () => { throw new Error('bad ref'); } });
    const got = await outlineEntries(throwing, [node('X', [], 'ch1'), node('Y', [], [3, {}])], never);
    expect(got.entries).toEqual([
      { title: 'X', depth: 0, pageIndex: null },
      { title: 'Y', depth: 0, pageIndex: 3 },
    ]);
    const odd = await outlineEntries(source({ getPageIndex: async () => -3 }), [node('Z', [], [REF])], never);
    expect(odd.entries[0]!.pageIndex).toBeNull();
  });
  it('is empty when the deadline has passed, before or part way', async () => {
    expect(await outlineEntries(source(), flat(5), () => true)).toEqual({ total: 0, entries: [] });
    let asked = 0;
    const late = await outlineEntries(source(), flat(100), () => ++asked > 3);
    expect(late).toEqual({ total: 0, entries: [] });
  });
  it('asks no more than the first 300 entries for a page', async () => {
    const getPageIndex = vi.fn(async () => 1);
    await outlineEntries(source({ getPageIndex }), flat(1000), never);
    expect(getPageIndex).toHaveBeenCalledTimes(300);
  });
  it('survives an outline far deeper than the stack', async () => {
    let deep = node('leaf');
    for (let i = 0; i < 50_000; i++) deep = node('n', [deep]);
    const got = await outlineEntries(source(), [deep], never);
    expect(got.total).toBe(50_001);
    expect(got.entries).toHaveLength(300);
    expect(got.entries[299]!.depth).toBe(8);
  });
});
