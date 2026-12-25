import { describe, expect, it } from 'vitest';
import type { AnnotationRecord } from '@learn/domain';
import { memoDots } from './memoDots';

const rec = (id: string, atMs: number, text: string, o: { color?: number; type?: 'memo' | 'frame'; createdAt?: string } = {}): AnnotationRecord =>
  ({
    id, itemId: 'i', type: o.type ?? 'memo', color: o.color ?? 1, anchorId: 'a', version: 1, createdAt: o.createdAt ?? '2026-12-01T00:00:00Z', updatedAt: '', originMessageId: null, image: null,
    anchor: { kind: 'video', revisionId: 'r', startMs: atMs, endMs: atMs }, body: { text, ...(o.type === 'frame' ? { strokes: [] } : {}) },
  }) as unknown as AnnotationRecord;

describe('memoDots (spec 9.5)', () => {
  it('places each dot at its share of the duration, in 0–1', () => {
    expect(memoDots([rec('a', 15_000, 'x'), rec('b', 0, 'y'), rec('c', 60_000, 'z')], 60_000).map((d) => [d.id, d.left])).toEqual([['b', 0], ['a', 0.25], ['c', 1]]);
  });
  it('clamps a time past the end, and draws none before the duration is known', () => {
    expect(memoDots([rec('a', 90_000, 'x')], 60_000)[0]!.left).toBe(1);
    expect(memoDots([rec('a', 1, 'x')], 0)).toEqual([]);
    expect(memoDots([rec('a', 1, 'x')], Number.NaN)).toEqual([]);
  });
  it('draws the later one last (on top) when they overlap: by time, then by the time made', () => {
    const dots = memoDots([rec('late', 5_000, 'b', { createdAt: '2026-12-01T00:09:00Z' }), rec('early', 5_000, 'a', { createdAt: '2026-12-01T00:01:00Z' }), rec('next', 5_100, 'c')], 60_000);
    expect(dots.map((d) => d.id)).toEqual(['early', 'late', 'next']);
  });
  it('carries the colour and a tip: the clock and the first line cut at 40 characters', () => {
    const [d] = memoDots([rec('a', 1_100_000, '첫 줄\n둘째 줄', { color: 4 })], 3_130_000);
    expect(d).toMatchObject({ color: 4, tip: '18:20 · 첫 줄' });
    const long = '가'.repeat(45);
    expect(memoDots([rec('a', 1_000, long)], 60_000)[0]!.tip).toBe(`0:01 · ${'가'.repeat(40)}…`);
    expect(memoDots([rec('a', 1_000, '가'.repeat(40))], 60_000)[0]!.tip).toBe(`0:01 · ${'가'.repeat(40)}`);
  });
  it('names a card by its kind, with its text when it has one', () => {
    expect(memoDots([rec('a', 1_100_000, '화살표', { type: 'frame' })], 3_130_000)[0]!.tip).toBe('18:20 · 정지 화면 · 화살표');
    expect(memoDots([rec('a', 1_100_000, '', { type: 'frame' })], 3_130_000)[0]!.tip).toBe('18:20 · 정지 화면');
  });
  it('spells the tip clock in the shape of the recording (an hour or more)', () => {
    expect(memoDots([rec('a', 5_000, 'x')], 4_000_000)[0]!.tip).toBe('0:00:05 · x');
  });
});
