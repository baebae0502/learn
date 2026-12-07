import { describe, expect, it } from 'vitest';
import { newId, type AnnotationOp } from '@learn/domain';
import { AnnotationsRepository, pageAnchorIn } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const NOW = '2026-12-02T09:00:00.000Z';
const region = (revisionId: string, y: number) => ({ kind: 'pdf' as const, revisionId, precision: 'region' as const, pageIndex: 0, quads: [[0, y, 10, y, 0, y + 10, 10, y + 10] as [number, number, number, number, number, number, number, number]], coordinateSpace: 'pdf-user-space' as const });
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const pts = (n: number) => Array.from({ length: n * 2 }, (_, i) => (i * 7) % 600 + i / 1000);
const ink = (rev: string, n: number, id = newId()): AnnotationOp => ({ op: 'create', annotation: { id, type: 'ink', color: 1, anchor: region(rev, 0), body: { size: 2, points: pts(n) } } });

describe('annotations repository performance (P-18)', () => {
  it('applies a 1,000-point stroke and a 50-stroke eraser batch in a median of 40 ms or less', () => {
    const db = freshDb();
    const s = seedItem(db);
    const repo = new AnnotationsRepository(db);
    const strokes = Array.from({ length: 50 }, () => newId());
    repo.apply(s.itemId, newId(), strokes.map((id) => ink(s.revisionId, 50, id)), NOW);
    const one: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const t = performance.now();
      repo.apply(s.itemId, newId(), [ink(s.revisionId, 1000)], NOW);
      one.push(performance.now() - t);
    }
    expect(median(one)).toBeLessThanOrEqual(40);
    const erase: number[] = [];
    let version = 1;
    for (let i = 0; i < 9; i += 1) {
      const op = (name: 'delete' | 'restore'): AnnotationOp[] => strokes.map((id) => ({ op: name, id, expectedVersion: version }));
      const t = performance.now();
      repo.apply(s.itemId, newId(), op(i % 2 === 0 ? 'delete' : 'restore'), NOW);
      erase.push(performance.now() - t);
      version += 1;
    }
    expect(median(erase)).toBeLessThanOrEqual(40);
  });

  it('lists 5,000 annotations, 1,000 of them 200-point pen strokes, in 240 ms or less', () => {
    const db = freshDb();
    const s = seedItem(db);
    const repo = new AnnotationsRepository(db);
    const anchor = db.transaction(() => pageAnchorIn(db, s.revisionId, 0).id)();
    const insA = db.prepare(`INSERT INTO anchors (id, revision_id, kind, precision, locator_json, text_json, quote, schema_version) VALUES (?, ?, 'pdf', 'region', ?, NULL, NULL, 2)`);
    const ins = db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, 1, 'seed', ?, ?)`);
    const inkBody = JSON.stringify({ size: 2, points: pts(200) });
    db.transaction(() => {
      for (let i = 0; i < 5000; i += 1) {
        const a = newId();
        const { revisionId: _r, ...loc } = region(s.revisionId, i % 700);
        insA.run(a, s.revisionId, JSON.stringify({ ...loc, revisionId: s.revisionId }));
        if (i < 1000) ins.run(newId(), s.itemId, a, 'ink', inkBody, NOW, NOW);
        else ins.run(newId(), s.itemId, a, 'note', JSON.stringify({ text: `노트 ${i}` }), NOW, NOW);
      }
    })();
    void anchor;
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      const out = repo.list(s.itemId);
      times.push(performance.now() - t);
      expect(out.annotations).toHaveLength(5000);
    }
    expect(median(times)).toBeLessThanOrEqual(240);
  });
});
