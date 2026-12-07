import { describe, expect, it } from 'vitest';
import { bodyQueryWords, newId } from '@learn/domain';
import { noteItemIds, noteMatches } from '../src/index';
import { freshDb, seedItem } from './fixtures';

const NOW = '2026-12-02T09:00:00.000Z';
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** `per` notes on each of `items` items, written straight to the tables (each with its own anchor, text and index row). */
function seed(items: number, per: number, textOf: (i: number) => string) {
  const db = freshDb();
  const ids: string[] = [];
  const insA = db.prepare(`INSERT INTO anchors (id, revision_id, kind, precision, locator_json, text_json, quote, schema_version) VALUES (?, ?, 'pdf', 'region', ?, NULL, NULL, 2)`);
  const insN = db.prepare(`INSERT INTO annotations (id, item_id, anchor_id, type, color, body_json, version, operation_id, created_at, updated_at) VALUES (?, ?, ?, 'note', 1, '{}', 1, 'seed', ?, ?)`);
  const insT = db.prepare('INSERT INTO annotation_texts (annotation_id, text) VALUES (?, ?)');
  let n = 0;
  for (let k = 0; k < items; k += 1) {
    const s = seedItem(db);
    ids.push(s.itemId);
    db.transaction(() => {
      for (let j = 0; j < per; j += 1) {
        const a = newId();
        const id = newId();
        const y = j % 700;
        insA.run(a, s.revisionId, JSON.stringify({ kind: 'pdf', revisionId: s.revisionId, precision: 'region', pageIndex: j % 300, quads: [[0, y, 10, y, 0, y + 10, 10, y + 10]], coordinateSpace: 'pdf-user-space' }));
        insN.run(id, s.itemId, a, NOW, NOW);
        insT.run(id, textOf(n));
        n += 1;
      }
    })();
  }
  return { db, ids };
}

describe('note search performance (P-18)', () => {
  it('finds two three-letter words in 20,000 note texts in a median of 600 ms or less (2x the budget is the bound)', () => {
    const { db } = seed(20, 1000, (i) => `세포막 단백질 수용체 ${i} 관찰 기록 ${i % 7 === 0 ? 'transduction pathway' : '일반 주제'} 메모 ${i}`);
    const words = bodyQueryWords('transduction 단백질');
    expect(noteItemIds(db, words)).toHaveLength(20); // positive control: the query finds
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      noteItemIds(db, words);
      times.push(performance.now() - t);
    }
    expect(median(times)).toBeLessThanOrEqual(1200);
    db.close();
  });

  it('reads the matches of an item with 1,000 notes in a median of 200 ms or less (2x the budget is the bound)', () => {
    const { db, ids } = seed(20, 1000, (i) => `세포막 단백질 ${i} 관찰 기록 ${i % 3 === 0 ? 'transduction' : '일반'} 메모`);
    const words = bodyQueryWords('transduction 단백질');
    expect(noteMatches(db, ids[3]!, words).total).toBeGreaterThan(300); // positive control
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      noteMatches(db, ids[3]!, words);
      times.push(performance.now() - t);
    }
    expect(median(times)).toBeLessThanOrEqual(400);
    const scan: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      noteMatches(db, ids[3]!, bodyQueryWords('관찰 기록'));
      scan.push(performance.now() - t);
    }
    expect(median(scan)).toBeLessThanOrEqual(400);
    db.close();
  });
});
