import { describe, expect, it } from 'vitest';
import type { ToolChip } from '@learn/domain';
import { mergeToolChips } from './toolChips';

const c = (tool: ToolChip['tool'], outcome: ToolChip['outcome'], from: number | null = null, to: number | null = from, withSelection = false): ToolChip => ({ tool, outcome, pageFrom: from, pageTo: to, msFrom: null, msTo: null, withSelection, errorCode: null, key: null, query: null, places: null });
const tr = (outcome: ToolChip['outcome'], msFrom: number | null, msTo: number | null = msFrom, errorCode: string | null = outcome === 'failed' ? 'NO_TRANSCRIPT' : null): ToolChip =>
  ({ tool: 'read_transcript', outcome, pageFrom: null, pageTo: null, msFrom, msTo, withSelection: false, errorCode, key: null, query: null, places: null });

describe('the tool chips over an answer', () => {
  it('merges the pages read into runs and names get_context by the selection', () => {
    expect(mergeToolChips([c('get_context', 'ok', null, null, true), c('get_outline', 'ok'), c('read_pdf_pages', 'ok', 40), c('read_pdf_pages', 'duplicate', 41), c('read_pdf_pages', 'ok', 44, 45), c('read_pdf_pages', 'refused'), c('read_pdf_pages', 'pending', 46)]))
      .toEqual([{ kind: 'selection' }, { kind: 'outline' }, { kind: 'read', from: 40, to: 41 }, { kind: 'read', from: 44, to: 45 }, { kind: 'refused' }, { kind: 'unread' }]);
    expect(mergeToolChips([c('get_context', 'ok')], c('read_pdf_pages', 'ok', 41))).toEqual([{ kind: 'position' }, { kind: 'reading', from: 41, to: 41 }]);
  });
  it('says each kind once, puts overlapping reads in one run, and draws no chip for a call still running that is not a read', () => {
    expect(mergeToolChips([c('read_pdf_pages', 'ok', 44, 46), c('get_outline', 'ok'), c('read_pdf_pages', 'limited', 40, 45), c('get_outline', 'ok'), c('read_pdf_pages', 'failed'), c('read_pdf_pages', 'refused'), c('read_pdf_pages', 'refused')], c('get_context', 'ok')))
      .toEqual([{ kind: 'read', from: 40, to: 46 }, { kind: 'outline' }, { kind: 'unread' }, { kind: 'refused' }]);
    expect(mergeToolChips([])).toEqual([]);
  });
  it('joins the transcript ranges that overlap or touch into one chip, and keeps the ones apart (a time range touches at its end, not a page later)', () => {
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('limited', 30_000, 60_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 60_000 }]);
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('duplicate', 10_000, 20_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000 }]);
    expect(mergeToolChips([tr('ok', 70_000, 100_000), tr('ok', 0, 30_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000 }, { kind: 'transcript', fromMs: 70_000, toMs: 100_000 }]);
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('ok', 30_001, 60_000)])).toHaveLength(2);
  });
  it('a transcript read still running is "0:00부터"; a failed one is no transcript, once; a refusal stays the refusal', () => {
    expect(mergeToolChips([], tr('pending', 0, null))).toEqual([{ kind: 'transcriptReading', fromMs: 0 }]);
    expect(mergeToolChips([tr('ok', 0, 30_000)], tr('pending', 30_000, null))).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000 }, { kind: 'transcriptReading', fromMs: 30_000 }]);
    expect(mergeToolChips([tr('failed', null), tr('failed', null)])).toEqual([{ kind: 'noTranscript' }]);
    expect(mergeToolChips([tr('refused', 0, 30_000)])).toEqual([{ kind: 'refused' }]);
  });
  it('a failed transcript read says no subtitles only when that was the cause: a malformed call is the not-read chip, each once', () => {
    expect(mergeToolChips([tr('failed', null, null, 'NO_TRANSCRIPT')])).toEqual([{ kind: 'noTranscript' }]);
    expect(mergeToolChips([tr('failed', null, null, 'BAD_ARGS')])).toEqual([{ kind: 'transcriptUnread' }]);
    expect(mergeToolChips([tr('failed', null, null, 'BAD_ARGS'), tr('ok', 0, 30_000), tr('failed', null, null, 'BAD_ARGS')]))
      .toEqual([{ kind: 'transcriptUnread' }, { kind: 'transcript', fromMs: 0, toMs: 30_000 }]);
    expect(mergeToolChips([tr('failed', null, null, null)])).toEqual([{ kind: 'transcriptUnread' }]);
  });
  it('the context and the outline are the same chips for a time material, in the order they came', () => {
    expect(mergeToolChips([c('get_context', 'ok'), tr('ok', 0, 30_000), c('get_outline', 'ok')])).toEqual([{ kind: 'position' }, { kind: 'transcript', fromMs: 0, toMs: 30_000 }, { kind: 'outline' }]);
  });
  it('a search draws no chip here, whatever came of it, running or done; the reads beside it keep theirs', () => {
    const search = (outcome: ToolChip['outcome'], errorCode: string | null = null): ToolChip =>
      ({ tool: 'search_materials', outcome, pageFrom: null, pageTo: null, msFrom: null, msTo: null, withSelection: false, errorCode, key: null, query: '세포 신호', places: outcome === 'ok' ? 3 : null });
    expect(mergeToolChips([c('read_pdf_pages', 'ok', 40)])).toEqual([{ kind: 'read', from: 40, to: 40 }]); // positive control: the read has its chip
    expect(mergeToolChips([search('ok'), search('limited'), search('failed', 'NO_WORDS'), search('refused', 'SEARCH_BUDGET'), search('refused', 'OUT_OF_SCOPE')])).toEqual([]);
    expect(mergeToolChips([], search('pending'))).toEqual([]);
    expect(mergeToolChips([search('ok'), c('read_pdf_pages', 'ok', 40), search('refused', 'SEARCH_BUDGET'), tr('ok', 0, 30_000)])).toEqual([{ kind: 'read', from: 40, to: 40 }, { kind: 'transcript', fromMs: 0, toMs: 30_000 }]);
    expect(mergeToolChips([search('ok'), c('get_context', 'ok')])).toEqual([{ kind: 'position' }]);
  });
});
