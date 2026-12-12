import { describe, expect, it } from 'vitest';
import { TUTOR_LIMITS, type MaterialKey, type ToolChip } from '@learn/domain';
import { describeChip } from './ToolChipRow';
import { mergeChips as mergeToolChips } from './toolChips';

const c = (tool: ToolChip['tool'], outcome: ToolChip['outcome'], from: number | null = null, to: number | null = from, withSelection = false): ToolChip => ({ tool, outcome, pageFrom: from, pageTo: to, msFrom: null, msTo: null, withSelection, errorCode: null, key: null, query: null, places: null });
const tr = (outcome: ToolChip['outcome'], msFrom: number | null, msTo: number | null = msFrom, errorCode: string | null = outcome === 'failed' ? 'NO_TRANSCRIPT' : null): ToolChip =>
  ({ tool: 'read_transcript', outcome, pageFrom: null, pageTo: null, msFrom, msTo, withSelection: false, errorCode, key: null, query: null, places: null });

describe('the tool chips over an answer', () => {
  it('merges the pages read into runs and names get_context by the selection', () => {
    expect(mergeToolChips([c('get_context', 'ok', null, null, true), c('get_outline', 'ok'), c('read_pdf_pages', 'ok', 40), c('read_pdf_pages', 'duplicate', 41), c('read_pdf_pages', 'ok', 44, 45), c('read_pdf_pages', 'refused'), c('read_pdf_pages', 'pending', 46)]))
      .toEqual([{ kind: 'selection' }, { kind: 'outline' }, { kind: 'read', from: 40, to: 41, key: null }, { kind: 'read', from: 44, to: 45, key: null }, { kind: 'refused' }, { kind: 'unread' }]);
    expect(mergeToolChips([c('get_context', 'ok')], c('read_pdf_pages', 'ok', 41))).toEqual([{ kind: 'position' }, { kind: 'reading', from: 41, to: 41, key: null }]);
  });
  it('says each kind once, puts overlapping reads in one run, and draws no chip for a call still running that is not a read', () => {
    expect(mergeToolChips([c('read_pdf_pages', 'ok', 44, 46), c('get_outline', 'ok'), c('read_pdf_pages', 'limited', 40, 45), c('get_outline', 'ok'), c('read_pdf_pages', 'failed'), c('read_pdf_pages', 'refused'), c('read_pdf_pages', 'refused')], c('get_context', 'ok')))
      .toEqual([{ kind: 'read', from: 40, to: 46, key: null }, { kind: 'outline' }, { kind: 'unread' }, { kind: 'refused' }]);
    expect(mergeToolChips([])).toEqual([]);
  });
  it('joins the transcript ranges that overlap or touch into one chip, and keeps the ones apart (a time range touches at its end, not a page later)', () => {
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('limited', 30_000, 60_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 60_000, key: null }]);
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('duplicate', 10_000, 20_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000, key: null }]);
    expect(mergeToolChips([tr('ok', 70_000, 100_000), tr('ok', 0, 30_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000, key: null }, { kind: 'transcript', fromMs: 70_000, toMs: 100_000, key: null }]);
    expect(mergeToolChips([tr('ok', 0, 30_000), tr('ok', 30_001, 60_000)])).toHaveLength(2);
  });
  it('a transcript read still running is "0:00부터"; a failed one is no transcript, once; a refusal stays the refusal', () => {
    expect(mergeToolChips([], tr('pending', 0, null))).toEqual([{ kind: 'transcriptReading', fromMs: 0, key: null }]);
    expect(mergeToolChips([tr('ok', 0, 30_000)], tr('pending', 30_000, null))).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000, key: null }, { kind: 'transcriptReading', fromMs: 30_000, key: null }]);
    expect(mergeToolChips([tr('failed', null), tr('failed', null)])).toEqual([{ kind: 'noTranscript' }]);
    expect(mergeToolChips([tr('refused', 0, 30_000)])).toEqual([{ kind: 'refused' }]);
  });
  it('a failed transcript read says no subtitles only when that was the cause: a malformed call is the not-read chip, each once', () => {
    expect(mergeToolChips([tr('failed', null, null, 'NO_TRANSCRIPT')])).toEqual([{ kind: 'noTranscript' }]);
    expect(mergeToolChips([tr('failed', null, null, 'BAD_ARGS')])).toEqual([{ kind: 'transcriptUnread' }]);
    expect(mergeToolChips([tr('failed', null, null, 'BAD_ARGS'), tr('ok', 0, 30_000), tr('failed', null, null, 'BAD_ARGS')]))
      .toEqual([{ kind: 'transcriptUnread' }, { kind: 'transcript', fromMs: 0, toMs: 30_000, key: null }]);
    expect(mergeToolChips([tr('failed', null, null, null)])).toEqual([{ kind: 'transcriptUnread' }]);
  });
  it('the context and the outline are the same chips for a time material, in the order they came', () => {
    expect(mergeToolChips([c('get_context', 'ok'), tr('ok', 0, 30_000), c('get_outline', 'ok')])).toEqual([{ kind: 'position' }, { kind: 'transcript', fromMs: 0, toMs: 30_000, key: null }, { kind: 'outline' }]);
  });
  const search = (outcome: ToolChip['outcome'], o: { errorCode?: string | null; query?: string | null; places?: number | null; key?: ToolChip['key'] } = {}): ToolChip =>
    ({ tool: 'search_materials', outcome, pageFrom: null, pageTo: null, msFrom: null, msTo: null, withSelection: false, errorCode: o.errorCode ?? null, key: o.key ?? null, query: o.query === undefined ? '세포 신호' : o.query, places: o.places === undefined ? null : o.places });
  const read = (key: ToolChip['key'], from: number, to = from, outcome: ToolChip['outcome'] = 'ok'): ToolChip => ({ ...c('read_pdf_pages', outcome, from, to), key });
  const heard = (key: ToolChip['key'], msFrom: number, msTo: number): ToolChip => ({ ...tr('ok', msFrom, msTo), key });

  it('a search is a chip of its query and the places it found, "찾는 중" while it runs, "찾은 곳 없음" with none (spec 8.6)', () => {
    expect(mergeToolChips([search('ok', { places: 12 })])).toEqual([{ kind: 'search', query: '세포 신호', places: 12, key: null }]);
    expect(mergeToolChips([search('limited', { places: 20 })])).toEqual([{ kind: 'search', query: '세포 신호', places: 20, key: null }]);
    expect(mergeToolChips([search('ok', { places: 0 })])).toEqual([{ kind: 'searchNone', query: '세포 신호' }]);
    expect(mergeToolChips([], search('pending'))).toEqual([{ kind: 'searching', query: '세포 신호' }]);
    expect(mergeToolChips([search('ok', { places: 3 })], search('pending', { query: '수용체' }))).toEqual([{ kind: 'search', query: '세포 신호', places: 3, key: null }, { kind: 'searching', query: '수용체' }]);
  });
  it('a search that named one material carries its key; the same search twice is one chip, different queries are two', () => {
    expect(mergeToolChips([search('ok', { places: 2, key: 'B' })])).toEqual([{ kind: 'search', query: '세포 신호', places: 2, key: 'B' }]);
    expect(mergeToolChips([search('ok', { places: 2 }), search('ok', { places: 2 })])).toHaveLength(1);
    expect(mergeToolChips([search('ok', { places: 2 }), search('ok', { places: 2, key: 'B' }), search('ok', { places: 1, query: '수용체' })])).toHaveLength(3);
  });
  it('a search with no query on record draws nothing (there is nothing to name)', () => {
    expect(mergeToolChips([search('ok', { places: 2, query: '수용체' })])).toHaveLength(1); // positive control
    expect(mergeToolChips([search('ok', { places: 2, query: null })])).toEqual([]);
    expect(mergeToolChips([], search('pending', { query: null }))).toEqual([]);
  });
  it('the budget is its own neutral chip, once; an out-of-scope search is the refusal chip, once; a failed search draws none', () => {
    expect(mergeToolChips([search('refused', { errorCode: 'SEARCH_BUDGET' }), search('refused', { errorCode: 'SEARCH_BUDGET' })])).toEqual([{ kind: 'searchLimit' }]);
    expect(mergeToolChips([search('refused', { errorCode: 'OUT_OF_SCOPE' }), search('refused', { errorCode: 'OUT_OF_SCOPE' }), c('read_pdf_pages', 'refused')])).toEqual([{ kind: 'refused' }]);
    expect(mergeToolChips([search('failed', { errorCode: 'NO_WORDS' }), search('failed', { errorCode: 'BAD_ARGS', query: null })])).toEqual([]);
    expect(mergeToolChips([search('refused', { errorCode: 'SEARCH_BUDGET' }), search('refused', { errorCode: 'OUT_OF_SCOPE' })])).toEqual([{ kind: 'searchLimit' }, { kind: 'refused' }]);
  });
  it('searches and reads come in the order they were made', () => {
    expect(mergeToolChips([search('ok', { places: 4 }), read('A', 40), search('ok', { places: 0, query: '수용체' }), heard('B', 0, 30_000), search('refused', { errorCode: 'SEARCH_BUDGET' })], search('pending', { query: '마지막' }))).toEqual([
      { kind: 'search', query: '세포 신호', places: 4, key: null },
      { kind: 'read', from: 40, to: 40, key: 'A' },
      { kind: 'searchNone', query: '수용체' },
      { kind: 'transcript', fromMs: 0, toMs: 30_000, key: 'B' },
      { kind: 'searchLimit' },
      { kind: 'searching', query: '마지막' },
    ]);
  });
  it('reads of several materials are one chip per material, each with its own runs (A 1-2 and B 1-2 are two chips, not one)', () => {
    expect(mergeToolChips([read('A', 0), read('B', 0), read('A', 1), read('B', 1)])).toEqual([{ kind: 'read', from: 0, to: 1, key: 'A' }, { kind: 'read', from: 0, to: 1, key: 'B' }]);
    // The positive control: the same pages of one material are one run, and a gap in one material stays a gap.
    expect(mergeToolChips([read('A', 0), read('A', 1)])).toEqual([{ kind: 'read', from: 0, to: 1, key: 'A' }]);
    expect(mergeToolChips([read('A', 0), read('B', 1), read('A', 5)])).toEqual([{ kind: 'read', from: 0, to: 0, key: 'A' }, { kind: 'read', from: 5, to: 5, key: 'A' }, { kind: 'read', from: 1, to: 1, key: 'B' }]);
  });
  it('a read of a material that the record has no key for keeps to its own group', () => {
    expect(mergeToolChips([read(null, 0), read('B', 0)])).toEqual([{ kind: 'read', from: 0, to: 0, key: null }, { kind: 'read', from: 0, to: 0, key: 'B' }]);
  });
  it('a read still running names its material; transcripts of two recordings are two chips', () => {
    expect(mergeToolChips([read('A', 0)], read('B', 4, 5, 'pending'))).toEqual([{ kind: 'read', from: 0, to: 0, key: 'A' }, { kind: 'reading', from: 4, to: 5, key: 'B' }]);
    expect(mergeToolChips([heard('B', 0, 30_000), heard('C', 30_000, 60_000)])).toEqual([{ kind: 'transcript', fromMs: 0, toMs: 30_000, key: 'B' }, { kind: 'transcript', fromMs: 30_000, toMs: 60_000, key: 'C' }]);
    expect(mergeToolChips([], { ...tr('pending', 5_000, null), key: 'C' })).toEqual([{ kind: 'transcriptReading', fromMs: 5_000, key: 'C' }]);
  });
  const p = (outcome: ToolChip['outcome'], errorCode: string | null): ToolChip => ({ ...c('propose', outcome), errorCode, key: 'A' });
  it('propose (spec 13.5, P-9): a place the answer had not read is "제안을 받지 않음", the budget "제안 한도에 닿음", out of scope the refusal; ok and a bad call draw none', () => {
    expect(mergeToolChips([p('refused', 'UNVERIFIED_PLACE')])).toEqual([{ kind: 'proposeRefused' }]);
    expect(mergeToolChips([p('refused', 'PROPOSAL_BUDGET')])).toEqual([{ kind: 'proposeLimit' }]);
    expect(mergeToolChips([p('refused', 'OUT_OF_SCOPE')])).toEqual([{ kind: 'refused' }]);
    expect(mergeToolChips([p('ok', null), p('failed', 'BAD_ARGS'), p('ok', null)])).toEqual([]);
    // Positive control: the ok and the bad call beside a refusal leave only the refusal's chip.
    expect(mergeToolChips([p('ok', null), p('refused', 'UNVERIFIED_PLACE'), p('failed', 'BAD_ARGS')])).toEqual([{ kind: 'proposeRefused' }]);
  });
  it('each kind of refusal once in an answer, in the order it first came; a read refused for scope and a proposal refused for scope are one refusal chip', () => {
    expect(mergeToolChips([p('refused', 'UNVERIFIED_PLACE'), p('ok', null), p('refused', 'UNVERIFIED_PLACE')])).toEqual([{ kind: 'proposeRefused' }]);
    expect(mergeToolChips([p('refused', 'PROPOSAL_BUDGET'), p('refused', 'PROPOSAL_BUDGET')])).toEqual([{ kind: 'proposeLimit' }]);
    expect(mergeToolChips([c('get_context', 'ok'), p('refused', 'PROPOSAL_BUDGET'), c('read_pdf_pages', 'ok', 0), p('refused', 'UNVERIFIED_PLACE'), p('refused', 'OUT_OF_SCOPE'), c('read_pdf_pages', 'refused')]))
      .toEqual([{ kind: 'position' }, { kind: 'proposeLimit' }, { kind: 'read', from: 0, to: 0, key: null }, { kind: 'proposeRefused' }, { kind: 'refused' }]);
  });
  it('a refused proposal of another code (none Learn records) draws no chip', () => {
    expect(mergeToolChips([p('refused', 'NO_TURN'), p('refused', null)])).toEqual([]);
  });
  it('the proposal chips\' words, tooltips, glyph and tone: the refusal in the refusal\'s colour, the budget neutral, with the limit\'s number', () => {
    const none = new Map<MaterialKey, number>();
    expect(describeChip({ kind: 'proposeRefused' }, null, none)).toMatchObject({ label: '제안을 받지 않음', tip: '튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다', tone: 'warning' });
    expect(describeChip({ kind: 'proposeRefused' }, null, none).icon?.displayName).toBe('CircleSlash');
    const limit = describeChip({ kind: 'proposeLimit' }, null, none);
    expect(limit).toMatchObject({ label: '제안 한도에 닿음', tip: `답 하나에 제안은 ${TUTOR_LIMITS.proposalsPerTurn}개까지입니다` });
    expect(limit.tip).toBe('답 하나에 제안은 4개까지입니다');
    expect(limit.tone).toBeUndefined();
    expect(limit.icon?.displayName).toBe('CircleSlash');
    // The refusal chip keeps its own words (the control).
    expect(describeChip({ kind: 'refused' }, null, none).label).toBe('범위 밖 요청을 거절함');
  });
  it('the refusal and the unread chips are the same whatever material they were of', () => {
    expect(mergeToolChips([{ ...c('read_pdf_pages', 'failed'), key: 'B' }, { ...c('read_pdf_pages', 'refused'), key: 'B' }, { ...c('read_pdf_pages', 'refused'), key: 'A' }])).toEqual([{ kind: 'unread' }, { kind: 'refused' }]);
  });
});

describe('a read chip\'s tooltip in a session that has had several materials (Task 17 carry N1)', () => {
  const none = new Map<MaterialKey, number>();
  it('names the material of a keyed page read and of a transcript read', () => {
    expect(describeChip({ kind: 'read', from: 0, to: 1, key: 'B' }, null, none, 'B').tip).toBe('B\u00a0자료의 1–2쪽 본문을 읽었습니다');
    expect(describeChip({ kind: 'transcript', fromMs: 0, toMs: 30_000, key: 'C' }, null, new Map<MaterialKey, number>([['C', 600_000]]), 'C').tip).toBe('C\u00a0자료의 0:00–0:30 대본을 읽었습니다');
  });
  it('keeps the old words where the session has had one material or the record names none', () => {
    expect(describeChip({ kind: 'read', from: 0, to: 1, key: 'A' }, null, none, null).tip).toBe('1–2쪽 본문을 읽었습니다');
    expect(describeChip({ kind: 'read', from: 0, to: 1, key: null }, null, none, null).tip).toBe('1–2쪽 본문을 읽었습니다');
  });
});
