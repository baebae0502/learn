import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnnotationRecord } from '@learn/domain';
import { escapeLine, imageFileName, notesMarkdown } from '../src/notes-export';
import { writeNotesExport } from '../src/notes-export-write';
import { cleanupTemp, tempDir } from './helpers';
afterEach(cleanupTemp);

const REV = '00000000-0000-4000-8000-000000000001';
const base = (i: number) => ({ id: `id-${String(i).padStart(6, '0')}`, itemId: 'item', color: ((i % 8) + 1) as AnnotationRecord['color'], anchorId: 'a', version: 1, createdAt: new Date(1_700_000_000_000 + i).toISOString(), updatedAt: '2026-12-01T00:00:00.000Z', originMessageId: null });

/** Spec 19: 2,000 notes of a PDF and the 50 pictures of a video's cards, to the file and the folder, within 2 s (the budget is 1 s; the bound is for a loaded host). */
describe('notes export (P-18)', () => {
  it('escapes a 12,000-character line with long runs of spaces in linear time (a crafted quote cannot freeze main)', () => {
    const lines = [`x${' '.repeat(11_990)}y`, `${'a '.repeat(3_000)}b`, `${'x'.repeat(100)}${' '.repeat(11_900)}`, `${' '.repeat(11_999)}z`, `${'\t '.repeat(5_000)}q`];
    const t0 = performance.now();
    for (const l of lines) escapeLine(l);
    expect(performance.now() - t0).toBeLessThan(10);
  });

  it('writes 2,000 notes as Markdown in a blink', () => {
    const rows: AnnotationRecord[] = Array.from({ length: 2000 }, (_, i): AnnotationRecord => i % 4 === 3
      ? { ...base(i), type: 'ink', image: null, anchor: { kind: 'pdf', revisionId: REV, precision: 'region', pageIndex: i % 200, quads: [[1, 2, 3, 4, 5, 6, 7, 8]], coordinateSpace: 'pdf-user-space' }, body: { size: 2, points: [1, 2, 3, 4] } }
      : { ...base(i), type: 'highlight', image: null, anchor: { kind: 'pdf', revisionId: REV, precision: 'span', pageIndex: i % 200, quads: [[1, 100 + (i % 500), 3, 4, 5, 6, 7, 8]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: `# 인용 ${i}\n둘째 줄 <b>`, prefix: '', suffix: '' } } }, body: { comment: `노트 ${i}` } });
    const t0 = performance.now();
    const md = notesMarkdown({ title: '큰 자료', type: 'pdf', authors: null, year: null }, { annotations: rows, cards: [] }, { exportedAt: 'x', imageDir: 'd', imageName: imageFileName });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(md.length).toBeGreaterThan(50_000);
  });

  it('writes 2,000 notes and 50 pictures of 100 KiB to disk', async () => {
    const frames: AnnotationRecord[] = Array.from({ length: 50 }, (_, i): AnnotationRecord => ({
      ...base(2000 + i), type: 'frame', image: { width: 640, height: 360 },
      anchor: { kind: 'video', revisionId: REV, startMs: i * 7000, endMs: i * 7000, frame: { atMs: i * 7000, width: 1920, height: 1080 } }, body: { text: `카드 ${i}`, strokes: [] },
    }));
    const notes: AnnotationRecord[] = Array.from({ length: 2000 }, (_, i): AnnotationRecord => ({ ...base(i), type: 'memo', image: null, anchor: { kind: 'video', revisionId: REV, startMs: i * 1000, endMs: i * 1000 }, body: { text: `메모 ${i}` } }));
    const dir = tempDir();
    const bytes = Buffer.alloc(100 * 1024, 7);
    const t0 = performance.now();
    const rows = { annotations: [...notes, ...frames], cards: [] };
    await writeNotesExport({
      file: path.join(dir, 'n.md'), folderName: 'n 그림',
      pictures: frames.map((f) => ({ name: imageFileName((f.anchor as { startMs: number }).startMs), bytes })),
      markdown: (folder) => notesMarkdown({ title: '영상', type: 'video', authors: null, year: null }, rows, { exportedAt: 'x', imageDir: folder ?? '', imageName: imageFileName }),
    });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(fs.readdirSync(path.join(dir, 'n 그림'))).toHaveLength(50);
  });
});
