import { describe, expect, it } from 'vitest';
import type { SentScope } from '@learn/domain';
import { sentSummary } from './SentScope';

const sent = (over: Partial<SentScope> = {}): SentScope => ({ selection: 0, replayedTurns: 0, preamble: false, ...over });
const labels = (rows: ReturnType<typeof sentSummary>) => rows.map((r) => `${r.icon}:${r.label}`);

describe('the sent line per material (K37)', () => {
  it('a PDF: the selection and the material, as before', () => {
    expect(labels(sentSummary('pdf', sent({ selection: 1 })))).toEqual(['send:선택 1', 'book-open:자료 1']);
    expect(labels(sentSummary('pdf', sent()))).toEqual(['send:선택 0', 'book-open:자료 1']);
  });
  it('a video: the screen that went (1) or not (0: unsupported, or none attached), and the material', () => {
    expect(labels(sentSummary('video', sent({ frame: 'sent' })))).toEqual(['send:화면 1', 'book-open:자료 1']);
    expect(labels(sentSummary('video', sent({ frame: 'unsupported' })))).toEqual(['send:화면 0', 'book-open:자료 1']);
    expect(labels(sentSummary('video', sent()))).toEqual(['send:화면 0', 'book-open:자료 1']);
  });
  it('an audio: the material alone, whatever the row says', () => {
    expect(labels(sentSummary('audio', sent()))).toEqual(['book-open:자료 1']);
    expect(labels(sentSummary('audio', sent({ selection: 1, frame: 'sent' })))).toEqual(['book-open:자료 1']);
  });
});
