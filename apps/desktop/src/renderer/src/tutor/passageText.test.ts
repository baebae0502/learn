import { describe, expect, it } from 'vitest';
import type { PassageView, PdfSpanAnchor } from '@learn/domain';
import type { BasketPassage } from './basketStore';
import { chipLabel, chipTip, chipTipParts, panelHead, passageWhere, sentRow, unreadParagraphTip } from './passageText';

const NB = '\u00a0';
const ITEM = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
const anchor = { kind: 'pdf', revisionId: 'r', precision: 'span', pageIndex: 41, quads: [], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'x', prefix: '', suffix: '' } } } as unknown as PdfSpanAnchor;

const text = (over: { question?: string | null; words?: string; multipage?: boolean; long?: boolean } = {}): BasketPassage => ({
  id: 't', itemId: ITEM, question: over.question ?? null, kind: 'text',
  sel: { anchor, text: over.words ?? '세포막의 수송 단백질', pageIndex: 41, multipage: over.multipage ?? false, long: over.long ?? false, margin: null },
});
const cues = (over: { question?: string | null; from?: number; to?: number } = {}): BasketPassage => ({
  id: 'c', itemId: ITEM, question: over.question ?? null, kind: 'cues', trackId: 'tr', fromCue: over.from ?? 3, toCue: over.to ?? 9, startMs: 1_220_000, endMs: 1_362_000, quote: '칼슘 펌프는 ATP를 씁니다',
});
const frame = (question: string | null = null): BasketPassage => ({
  id: 'f', itemId: ITEM, question, kind: 'frame',
  frame: { atMs: 1_220_000, decodedWidth: 1, decodedHeight: 1, image: { width: 1, height: 1, data: 'A' }, url: 'blob:f', clock: '20:20' },
});
const view = (kind: PassageView['kind'], over: Partial<PassageView> = {}): PassageView => ({
  ordinal: 0, kind, key: 'A', label: '', quote: null, question: null, anchorId: null, revisionId: null, pageIndex: null, atMs: null, startMs: null, endMs: null, image: null, ...over,
});
const region = (over: Partial<PassageView> = {}) => view('region', { label: '7쪽 영역', pageIndex: 6, image: { width: 800, height: 600 }, ...over });

describe('the chip label (spec 3.7)', () => {
  it('a span says its page and words; a run its clocks and words (one clock for one cue); a screen its moment', () => {
    expect(chipLabel(text())).toBe('42쪽 · 세포막의 수송 단백질');
    expect(chipLabel(cues())).toBe('20:20–22:42 · 칼슘 펌프는 ATP를 씁니다');
    expect(chipLabel(cues({ from: 4, to: 4 }))).toBe('20:20 · 칼슘 펌프는 ATP를 씁니다');
    expect(chipLabel(frame())).toBe(`지금${NB}화면 · 20:20`);
  });
  it('a region says its page and no words', () => {
    expect(chipLabel(region())).toBe('7쪽 영역');
    // Even a region whose own text was read: the picture is what the chip stands for.
    expect(chipLabel(region({ quote: '캡션 글' }))).toBe('7쪽 영역');
  });
  it('the clocks take the recording\'s own form: h:mm:ss once it lasts an hour', () => {
    expect(chipLabel(cues(), 3_600_000)).toBe('0:20:20–0:22:42 · 칼슘 펌프는 ATP를 씁니다');
    expect(chipLabel(cues())).not.toContain('0:20:20');
  });
  it('a question takes the place of the words, in its quotes', () => {
    expect(chipLabel(text({ question: '이 가정은 왜 필요한가요?' }))).toBe('42쪽 · ‘이 가정은 왜 필요한가요?’');
    expect(chipLabel(cues({ question: '왜 ATP인가요?' }))).toBe('20:20–22:42 · ‘왜 ATP인가요?’');
    expect(chipLabel(frame('이 그림은?'))).toBe(`지금${NB}화면 · 20:20 · ‘이 그림은?’`);
    expect(chipLabel(region({ question: '여기는?' }))).toBe('7쪽 영역 · ‘여기는?’');
  });
  it('a stored passage reads like the basket\'s: by its own label and words', () => {
    expect(chipLabel(view('text', { label: '42쪽', pageIndex: 41, quote: '세포막의 수송 단백질' }))).toBe('42쪽 · 세포막의 수송 단백질');
    expect(chipLabel(view('cues', { label: '엉뚱', startMs: 1_100_000, endMs: 1_122_000, atMs: 1_100_000, quote: '[18:20] 칼슘\n[18:30] 둘' }))).toBe('18:20–18:42 · 칼슘 둘');
    expect(chipLabel(view('frame', { label: `지금${NB}화면 · 18:20`, atMs: 1_100_000 }))).toBe(`지금${NB}화면 · 18:20`);
    expect(chipLabel(view('text', { label: '42쪽', pageIndex: 41, quote: '글', question: '왜?' }))).toBe('42쪽 · ‘왜?’');
  });
});

describe('the chip tooltip (spec 14)', () => {
  it('says the kind, the place and that it goes with the question', () => {
    expect(chipTip(text())).toBe('질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다');
    expect(chipTip(cues())).toBe('질문에 붙은 문장 · 20:20–22:42 — 질문과 함께 보냅니다');
    expect(chipTip(frame())).toBe('질문에 붙은 화면 · 20:20 — 질문과 함께 보냅니다');
  });
  it('a region says it sends the picture and the words in it, or the picture alone when it has none', () => {
    expect(chipTip(region({ quote: '캡션' }))).toBe(`질문에 붙은 영역 · 7쪽 — 그림과 그${NB}안의 글을 질문과 함께 보냅니다`);
    expect(chipTip(region())).toBe('질문에 붙은 영역 · 7쪽 — 그림을 질문과 함께 보냅니다');
    expect(chipTip(region({ quote: '' }))).toBe('질문에 붙은 영역 · 7쪽 — 그림을 질문과 함께 보냅니다');
  });
  it('a cut span has a second line: only the first page, only the first 4,000 characters, or both', () => {
    expect(chipTip(text({ multipage: true }))).toBe('질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다\n여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다.');
    expect(chipTip(text({ long: true }))).toBe('질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다\n앞 4,000자만 보냅니다.');
    expect(chipTip(text({ multipage: true, long: true }))).toContain('여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다. 앞 4,000자만 보냅니다.');
    expect(chipTipParts(text({ long: true }))).toEqual({ label: '질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다', note: '앞 4,000자만 보냅니다.' });
    // The positive control: an uncut one has none.
    expect(chipTipParts(text())).toEqual({ label: '질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다' });
  });
  it('with a question it says the passage\'s words (cut at 24) and then the question, whatever its kind', () => {
    expect(chipTip(text({ question: '왜 필요한가요?', words: '가정' }))).toBe('질문에 붙은 구간 · 42쪽 — 가정 · 질문: 왜 필요한가요?');
    expect(chipTip(text({ question: '왜?', words: '가'.repeat(30) }))).toBe(`질문에 붙은 구간 · 42쪽 — ${'가'.repeat(24)}… · 질문: 왜?`);
    expect(chipTip(text({ question: '왜?', words: '가'.repeat(24) }))).toBe(`질문에 붙은 구간 · 42쪽 — ${'가'.repeat(24)} · 질문: 왜?`);
    expect(chipTip(cues({ question: '왜?' }))).toBe('질문에 붙은 문장 · 20:20–22:42 — 칼슘 펌프는 ATP를 씁니다 · 질문: 왜?');
    // A region's own words stand there as a span's do (spec 14: "문장 · 영역 · 화면도 같은 꼴"); a picture alone has none to say, and a screen never has.
    expect(chipTip(region({ question: '여기는?', quote: '캡션' }))).toBe('질문에 붙은 영역 · 7쪽 — 캡션 · 질문: 여기는?');
    expect(chipTip(region({ question: '여기는?' }))).toBe('질문에 붙은 영역 · 7쪽 — 질문: 여기는?');
    expect(chipTip(frame('이 그림은?'))).toBe('질문에 붙은 화면 · 20:20 — 질문: 이 그림은?');
  });
  it('a stored screen\'s clock takes the recording\'s own length where it is given (h:mm:ss from an hour)', () => {
    const long = view('frame', { label: `엉뚱`, atMs: 4_200_000 });
    expect(chipTip(long, 4_300_000)).toBe('질문에 붙은 화면 · 1:10:00 — 질문과 함께 보냅니다');
  });
});

describe('the question panel\'s head (spec 3.7)', () => {
  it('names the number, the place and the kind; a number keeps to the word before it', () => {
    expect(panelHead(1, text())).toBe(`1 ·${NB}42쪽 구간에 묻기`);
    expect(panelHead(2, cues())).toBe(`2 ·${NB}20:20–22:42 문장에 묻기`);
    expect(panelHead(3, region())).toBe(`3 ·${NB}7쪽 영역에 묻기`);
    expect(panelHead(4, frame())).toBe(`4 · 지금${NB}화면에 묻기 ·${NB}20:20`);
  });
  it('has no number while the basket holds one passage', () => {
    expect(panelHead(null, text())).toBe('42쪽 구간에 묻기');
    expect(panelHead(null, frame())).toBe(`지금${NB}화면에 묻기 ·${NB}20:20`);
    expect(panelHead(null, cues())).not.toMatch(/^\d · /);
  });
  it('a clock stands last and no particle follows it', () => {
    expect(panelHead(null, frame())).toMatch(/\d:\d\d$/);
    expect(panelHead(null, view('frame', { label: `지금${NB}화면 · 18:20`, atMs: 1_100_000 }))).toMatch(/18:20$/);
  });
});

describe('the sent list\'s line (spec 3.12)', () => {
  it('numbers the passage, names it and says its question after a dash', () => {
    expect(sentRow(1, view('text', { label: '1쪽', pageIndex: 0, quote: '글' }), false)).toBe('1 · 1쪽 구간');
    expect(sentRow(1, view('text', { label: '1쪽', pageIndex: 0, quote: '글', question: '왜 필요한가요?' }), false)).toBe('1 · 1쪽 구간 — ‘왜 필요한가요?’');
    expect(sentRow(2, view('cues', { label: '엉뚱', startMs: 1_100_000, endMs: 1_122_000, atMs: 1_100_000, quote: '[18:20] 칼슘\n[18:30] 둘' }), false)).toBe('2 · 18:20–18:42 문장');
    expect(sentRow(3, region(), false)).toBe('3 · 7쪽 영역');
    expect(sentRow(4, view('frame', { label: `지금${NB}화면 · 18:20`, atMs: 1_100_000 }), false)).toBe(`4 · 지금${NB}화면 · 18:20`);
  });
  it('a picture that did not go says so; the question then follows a dot, with one dash in all', () => {
    expect(sentRow(3, region(), true)).toBe('3 · 7쪽 영역 — 그림은 보내지 못함');
    expect(sentRow(3, region({ question: '여기는?' }), true)).toBe('3 · 7쪽 영역 — 그림은 보내지 못함 · ‘여기는?’');
    expect(sentRow(4, view('frame', { label: `지금${NB}화면 · 18:20`, atMs: 1_100_000 }), true)).toBe(`4 · 지금${NB}화면 · 18:20 — 보내지 못함`);
    expect(sentRow(4, view('frame', { label: `지금${NB}화면 · 18:20`, atMs: 1_100_000, question: '이 장면은?' }), true)).toBe(`4 · 지금${NB}화면 · 18:20 — 보내지 못함 · ‘이 장면은?’`);
    // The positive control: the same picture that did go says nothing of it.
    expect(sentRow(3, region({ question: '여기는?' }), false)).toBe('3 · 7쪽 영역 — ‘여기는?’');
    // A passage with no picture has none to miss.
    expect(sentRow(1, view('text', { label: '1쪽', pageIndex: 0 }), true)).toBe('1 · 1쪽 구간');
  });
});

describe('the tooltip of a ¶ chip whose paragraph was not read (carry-over from Task 11)', () => {
  it('names the paragraph, not the page, with page and paragraph bound', () => {
    expect(unreadParagraphTip(42, 3)).toBe(`확인되지 않은 인용 · 튜터가 가리킨 42쪽${NB}문단${NB}3을 이번 답에서 읽지 않았습니다`);
    expect(unreadParagraphTip(42, 99)).toContain(`문단${NB}99를 이번`);
    expect(unreadParagraphTip(42, 3)).not.toContain('그\u00a0쪽을 읽지 않았습니다');
  });
  it('picks the particle by how the number is read (2 이 → 를, 3 삼 → 을, 6 육 → 을, 9 구 → 를)', () => {
    expect(unreadParagraphTip(1, 2)).toContain('2를 이번');
    expect(unreadParagraphTip(1, 6)).toContain('6을 이번');
    expect(unreadParagraphTip(1, 9)).toContain('9를 이번');
  });
});

describe('a stored run of sentences shows its words, not main\'s prompt form (the label, the tip and the sent row)', () => {
  const run = (over: Partial<PassageView> = {}) =>
    view('cues', { label: '엉뚱', startMs: 0, endMs: 10_500, atMs: 0, quote: '[0:00] 세포막은 물질의 출입을 조절합니다.\n[0:04] 인지질 이중층은 물에 녹는 머리와 / 물을 피하는 꼬리로 이루어집니다.', ...over });
  it('a one-cue run shows one clock and a three-cue one its range, from the stored times and the quote\'s lines, not from main\'s label', () => {
    const one = run({ label: '아무 글', quote: '[0:00] 첫째.', startMs: 0, endMs: 3000, atMs: 0 });
    expect(chipLabel(one)).toBe('0:00 · 첫째.');
    expect(passageWhere(one, 60_000)).toBe('0:00');
    expect(passageWhere(run({ label: '아무 글', startMs: 0, endMs: 10_500, atMs: 0 }), 60_000)).toBe('0:00–0:10');
    expect(chipLabel(run({ label: '아무 글', startMs: 0, endMs: 10_500, atMs: 0 })).startsWith('0:00–0:10 · ')).toBe(true);
    // The list's row follows, and an hour-long recording keeps its h:mm:ss form where the duration is given.
    expect(sentRow(1, run({ startMs: 61_000, endMs: 70_000, atMs: 61_000 }), false, 4_000_000)).toContain('0:01:01–0:01:10');
  });
  it('text, region and frame read their page and time too, never the stored label', () => {
    expect(chipLabel(view('text', { label: '엉뚱', pageIndex: 41, quote: '단어' }))).toBe('42쪽 · 단어');
    expect(chipLabel(view('region', { label: '엉뚱', pageIndex: 6 }))).toBe('7쪽 영역');
    expect(chipLabel(view('frame', { label: '엉뚱', atMs: 12_000 }), 60_000)).toBe(`지금${NB}화면 · 0:12`);
  });
  it('the chip label carries the words with no clock heads and no " / "', () => {
    const label = chipLabel(run());
    expect(label.startsWith('0:00–0:10 · 세포막은 물질의 출입을 조절합니다. 인지질 이중층은 물에 녹는 머리와 물을 피하는')).toBe(true);
    expect(label).not.toMatch(/\[\d|\//);
  });
  it('a question still replaces the words, and the tip speaks of the words cut', () => {
    expect(chipLabel(run({ question: '왜요?' }))).toContain('왜요?');
    expect(chipTip(run({ question: '왜요?' }))).not.toContain('[0:');
  });
});
