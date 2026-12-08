import { describe, expect, it } from 'vitest';
import type { SentScope } from '@learn/domain';
import { sentSummary } from './sentSummary';

const NB = ' ';
const sent = (over: Partial<SentScope> = {}): SentScope => ({ selection: 0, replayedTurns: 0, preamble: false, ...over });
const rows = (s: SentScope) => sentSummary(s).map((r) => `${r.icon}:${r.label}`);

describe('the sent line of the basket (spec 3.12, L9)', () => {
  it('counts spans and sentences together, the pictures that went, and the materials', () => {
    expect(rows(sent({ selection: 3, passages: { text: 2, cues: 1, regions: 1, frames: 1 }, materials: 2 }))).toEqual([`send:구간${NB}3`, `send:그림${NB}2`, `book-open:자료${NB}2`]);
  });
  it('a picture left unsent is not counted', () => {
    expect(rows(sent({ selection: 0, passages: { text: 0, cues: 0, regions: 1, frames: 1 }, imagesUnsent: 1, materials: 1 }))).toEqual([`send:그림${NB}1`, `book-open:자료${NB}1`]);
    // The positive control: with none left unsent both count.
    expect(rows(sent({ selection: 0, passages: { text: 0, cues: 0, regions: 1, frames: 1 }, materials: 1 }))).toEqual([`send:그림${NB}2`, `book-open:자료${NB}1`]);
  });
  it('a count of 0 is left out: no pictures, no spans', () => {
    expect(rows(sent({ selection: 2, passages: { text: 2, cues: 0, regions: 0, frames: 0 }, materials: 1 }))).toEqual([`send:구간${NB}2`, `book-open:자료${NB}1`]);
    expect(rows(sent({ selection: 0, passages: { text: 0, cues: 0, regions: 0, frames: 2 }, materials: 3 }))).toEqual([`send:그림${NB}2`, `book-open:자료${NB}3`]);
  });
  it('a question with nothing attached says the materials alone', () => {
    expect(rows(sent({ passages: { text: 0, cues: 0, regions: 0, frames: 0 }, materials: 2 }))).toEqual([`book-open:자료${NB}2`]);
    expect(rows(sent())).toEqual([`book-open:자료${NB}1`]);
  });
  it('an older record reads in its own words: a selection is a span, a sent screen is a picture, the material is one', () => {
    expect(rows(sent({ selection: 1 }))).toEqual([`send:구간${NB}1`, `book-open:자료${NB}1`]);
    expect(rows(sent({ selection: 0, frame: 'sent' }))).toEqual([`send:그림${NB}1`, `book-open:자료${NB}1`]);
    // The positive controls: a screen the agent could not take was never a picture that went.
    expect(rows(sent({ selection: 0, frame: 'unsupported' }))).toEqual([`book-open:자료${NB}1`]);
  });
  it('the new record wins over the old words when it has the counts', () => {
    expect(rows(sent({ selection: 1, frame: 'sent', passages: { text: 0, cues: 0, regions: 0, frames: 0 } }))).toEqual([`book-open:자료${NB}1`]);
  });
});
