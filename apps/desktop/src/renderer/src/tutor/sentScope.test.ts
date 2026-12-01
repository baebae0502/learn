import { describe, expect, it } from 'vitest';
import type { MessageView, SentScope } from '@learn/domain';
import { picturesUnsent, sentDescription, sentOf, sentSummary } from './sentSummary';

const NB = '\u00a0';
const sent = (over: Partial<SentScope> = {}): SentScope => ({ selection: 0, replayedTurns: 0, preamble: false, ...over });
const labels = (s: SentScope) => sentSummary(s).map((r) => `${r.icon}:${r.label}`);
const view = (kind: 'text' | 'cues' | 'region' | 'frame') => ({ kind }) as MessageView['passages'][number];

describe('the sent line of the basket, as the component reads a question (spec 3.12 L9)', () => {
  it('the stored record is the line: 구간 3 · 그림 2 · 자료 2, a picture the agent did not take left out', () => {
    expect(labels(sent({ selection: 3, passages: { text: 2, cues: 1, regions: 1, frames: 1 }, materials: 2 }))).toEqual([`send:구간${NB}3`, `send:그림${NB}2`, `book-open:자료${NB}2`]);
    expect(labels(sent({ passages: { text: 0, cues: 0, regions: 0, frames: 1 }, imagesUnsent: 1, materials: 1 }))).toEqual([`book-open:자료${NB}1`]);
  });
  it('a question with no stored record is drawn from its passages: spans and runs are 구간, a picture is 그림, one material', () => {
    expect(labels(sentOf({ sent: null, passages: [] }))).toEqual([`book-open:자료${NB}1`]);
    expect(labels(sentOf({ sent: null, passages: [view('text'), view('cues')] }))).toEqual([`send:구간${NB}2`, `book-open:자료${NB}1`]);
    expect(labels(sentOf({ sent: null, passages: [view('frame')] }))).toEqual([`send:그림${NB}1`, `book-open:자료${NB}1`]);
    // The stored record, when there is one, is not second-guessed by the passages.
    expect(labels(sentOf({ sent: sent({ selection: 1 }), passages: [view('text'), view('text')] }))).toEqual([`send:구간${NB}1`, `book-open:자료${NB}1`]);
  });
});

describe('what the line says when it is read aloud (its description)', () => {
  it('names each group that has a count, then the materials, and says it opens a list', () => {
    expect(sentDescription(sent({ selection: 2, passages: { text: 2, cues: 0, regions: 0, frames: 1 }, materials: 2 }))).toBe(`보낸 것 구간${NB}2개, 그림${NB}1개, 읽게 열어 둔 것 자료${NB}2개 — 누르면 목록이 열립니다`);
    expect(sentDescription(sent({ selection: 0, passages: { text: 0, cues: 0, regions: 0, frames: 2 }, materials: 1 }))).toBe(`보낸 것 그림${NB}2개, 읽게 열어 둔 것 자료${NB}1개 — 누르면 목록이 열립니다`);
  });
  it('a question with nothing attached says the materials alone', () => {
    expect(sentDescription(sent())).toBe(`읽게 열어 둔 것 자료${NB}1개 — 누르면 목록이 열립니다`);
  });
});

describe('whether the pictures went', () => {
  it('a new record says it by the pictures left unsent, an older one by its own word', () => {
    expect(picturesUnsent(sent({ passages: { text: 0, cues: 0, regions: 1, frames: 0 }, imagesUnsent: 1 }))).toBe(true);
    expect(picturesUnsent(sent({ passages: { text: 0, cues: 0, regions: 1, frames: 0 }, imagesUnsent: 0 }))).toBe(false);
    expect(picturesUnsent(sent({ frame: 'unsupported' }))).toBe(true);
    expect(picturesUnsent(sent({ frame: 'sent' }))).toBe(false);
    expect(picturesUnsent(sent())).toBe(false);
  });
});
