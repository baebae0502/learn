import { describe, expect, it } from 'vitest';
import type { AnnotationRecord, AnnotationsList, CardRecord, SourceAnchor } from '@learn/domain';
import { escapeInline, escapeLine, escapedLines, imageFileName, notesMarkdown, cardImageNames, oneLine, quotedLines, type NotesExportItem } from '../src/notes-export';

const NB = ' ';
const REV = '00000000-0000-4000-8000-000000000001';
const at = (n: number): string => `2026-12-01T00:00:${String(n).padStart(2, '0')}.000Z`;
let seq = 0;
const base = (createdAt = at(seq++)) => ({ id: `id-${String(seq++).padStart(4, '0')}`, itemId: 'item', color: 1 as const, anchorId: 'anchor', version: 1, createdAt, updatedAt: createdAt, originMessageId: null, image: null });

const span = (pageIndex: number, exact: string, top = 700): SourceAnchor => ({ kind: 'pdf', revisionId: REV, precision: 'span', pageIndex, quads: [[10, top, 50, top, 10, top - 10, 50, top - 10]], coordinateSpace: 'pdf-user-space', text: { quote: { exact, prefix: '', suffix: '' } } });
const region = (pageIndex: number, top = 600): SourceAnchor => ({ kind: 'pdf', revisionId: REV, precision: 'region', pageIndex, quads: [[10, top, 50, top, 10, top - 10, 50, top - 10]], coordinateSpace: 'pdf-user-space' });
const time = (atMs: number): SourceAnchor => ({ kind: 'video', revisionId: REV, startMs: atMs, endMs: atMs });

const highlight = (page: number, exact: string, comment = '', color: AnnotationRecord['color'] = 1, top = 700, type: 'highlight' | 'underline' = 'highlight'): AnnotationRecord => ({ ...base(), type, color, anchor: span(page, exact, top), body: { comment } });
const note = (page: number, text: string, color: AnnotationRecord['color'] = 4, top = 600): AnnotationRecord => ({ ...base(), type: 'note', color, anchor: region(page, top), body: { text } });
const ink = (page: number, top: number, color: AnnotationRecord['color'] = 1): AnnotationRecord => ({ ...base(), type: 'ink', color, anchor: region(page, top), body: { size: 2, points: [10, top, 20, top - 5] } });
const memo = (atMs: number, text: string, color: AnnotationRecord['color'] = 1): AnnotationRecord => ({ ...base(), type: 'memo', color, anchor: time(atMs), body: { text } });
const frame = (atMs: number, text: string, strokes = 0): AnnotationRecord => ({
  ...base(), type: 'frame', anchor: { kind: 'video', revisionId: REV, startMs: atMs, endMs: atMs, frame: { atMs, width: 1920, height: 1080 } }, image: { width: 640, height: 360 },
  body: { text, strokes: Array.from({ length: strokes }, () => ({ color: 1 as const, size: 2 as const, points: [0.1, 0.1, 0.2, 0.2] })) },
});
const check = (anchor: SourceAnchor, question: string, answer: string): CardRecord => ({ id: `card-${seq++}`, itemId: 'item', kind: 'check', anchorId: 'ca', anchor, question, answer, version: 1, createdAt: at(1), updatedAt: at(1), originMessageId: null });

const pdf = { title: '세포 생물학', type: 'pdf' as const, authors: '김하나, 이둘', year: '2024' };
const video = { title: '강의 1', type: 'video' as const, authors: null, year: null };
const opts = { exportedAt: '2026. 12. 2. 오후 3:12', imageDir: '강의 1 필기 그림', imageName: imageFileName };
const md = (item: NotesExportItem, annotations: AnnotationRecord[], cards: CardRecord[] = [], o: Partial<typeof opts> & { hasImage?: (id: string) => boolean } = {}): string =>
  notesMarkdown(item, { annotations, cards } satisfies AnnotationsList, { ...opts, ...o });

describe('imageFileName', () => {
  it('is HH-MM-SS-mmm.jpg, and MM-SS-mmm.jpg under an hour', () => {
    expect(imageFileName(0)).toBe('00-00-000.jpg');
    expect(imageFileName(1_100_000)).toBe('18-20-000.jpg');
    expect(imageFileName(59_999)).toBe('00-59-999.jpg');
    expect(imageFileName(3_599_999)).toBe('59-59-999.jpg');
    expect(imageFileName(3_600_000)).toBe('01-00-00-000.jpg');
    expect(imageFileName(3_723_004)).toBe('01-02-03-004.jpg');
    expect(imageFileName(100 * 3_600_000 + 5)).toBe('100-00-00-005.jpg');
  });
  it('never carries a separator, a dot-dot or anything but digits and dashes before the extension, whatever it is given', () => {
    for (const ms of [-5, Number.NaN, Number.POSITIVE_INFINITY, 1.7, 2 ** 53]) expect(imageFileName(ms)).toMatch(/^[0-9]{2,}(-[0-9]{2,3})+\.jpg$/);
  });
});

describe('escapeLine', () => {
  it.each([
    ['# 제목', '\\# 제목'],
    ['> 인용', '\\> 인용'],
    ['- 항목', '\\- 항목'],
    ['* 항목', '\\* 항목'],
    ['+ 항목', '\\+ 항목'],
    ['`코드`', '\\`코드`'],
    ['| a | b |', '\\| a | b |'],
    ['3. 셋째', '3\\. 셋째'],
    ['12) 열둘', '12\\) 열둘'],
    ['   # 들여쓴 제목', '   \\# 들여쓴 제목'],
    ['===', '\\==='],
    ['___', '\\___'],
    ['~~~', '\\~~~'],
  ])('turns off a block marker at the head of %j', (line, out) => expect(escapeLine(line)).toBe(out));
  it('leaves a marker that is not at the head, and ordinary text, alone', () => {
    expect(escapeLine('가격은 3.5 # 입니다 > 5 - 1')).toBe('가격은 3.5 # 입니다 > 5 - 1');
    expect(escapeLine('2024년 3. 4쪽')).toBe('2024년 3. 4쪽');
    expect(escapeLine('')).toBe('');
  });
  it('writes < as &lt; so the text never reads as HTML, and & that would start an entity as &amp;', () => {
    expect(escapeLine('<script>alert(1)</script> <b>')).toBe('&lt;script>alert(1)&lt;/script> &lt;b>');
    expect(escapeLine('a &lt; b &#60; c &amp; d')).toBe('a &amp;lt; b &amp;#60; c &amp;amp; d');
    expect(escapeLine('R&D 3 & 4')).toBe('R&D 3 & 4');
  });
  it('turns off links and pictures by escaping the brackets', () => {
    expect(escapeLine('![x](https://example.test/p.png) [a](b)')).toBe('!\\[x\\](https://example.test/p.png) \\[a\\](b)');
  });
  it('ends no line in a hard break, and a deep indent is not code', () => {
    expect(escapeLine('끝  ')).toBe('끝 ');
    expect(escapeLine('끝     ')).toBe('끝 ');
    expect(escapeLine('끝 ')).toBe('끝 ');
    expect(escapeLine('    들여씀')).toBe('&#32;   들여씀');
    expect(escapeLine('\t탭')).toBe('&#32;탭');
  });
  it('keeps a Korean sentence whole', () => {
    expect(escapeLine('세포막은 인지질 이중층이다.')).toBe('세포막은 인지질 이중층이다.');
  });
});

describe('the helpers another export writes with (the session export, spec 13.11)', () => {
  it('escapeInline turns off HTML, an entity\'s & and the brackets anywhere in a piece of a line, and leaves a marker at its head', () => {
    expect(escapeInline('# <i>제목</i> [1] &amp; R&D')).toBe('# &lt;i>제목&lt;/i> \\[1\\] &amp;amp; R&D');
  });
  it('escapedLines is escapeLine for every line, whatever its line ends, without the control characters', () => {
    expect(escapedLines('# 하나\r\n> 둘\n\n3. 셋 <b>\u0007')).toEqual(['\\# 하나', '\\> 둘', '', '3\\. 셋', '&lt;b>']);
  });
  it('quotedLines quotes each line, an empty one as ">" alone', () => {
    expect(quotedLines('# 하나\n\n- 둘')).toEqual(['> \\# 하나', '>', '> \\- 둘']);
  });
  it('oneLine joins the lines and the runs of white space of a title into one line', () => {
    expect(oneLine(' 세포막\n  정리\t제목 ')).toBe('세포막 정리 제목');
  });
});

describe('notesMarkdown', () => {
  it('is the spec shape: title, the item line, the export line, pages then times, each with its heading', () => {
    const out = md(pdf, [
      highlight(41, '세포막은 인지질 이중층이다.', '꼭 외울 것', 1),
      note(41, '여기서 막힘', 4, 300),
      ink(41, 100),
      ink(41, 90),
      ink(41, 80),
      ink(41, 70),
    ]);
    expect(out).toBe(
      [
        '# 세포 생물학',
        '',
        '- 자료: PDF · 김하나, 이둘 · 2024',
        `- 내보냄: 2026. 12. 2. 오후 3:12 · 필기${NB}6개`,
        '',
        '## 42쪽',
        '',
        `### 하이라이트 · 노랑`,
        '> 세포막은 인지질 이중층이다.',
        '',
        '꼭 외울 것',
        '',
        '### 노트 · 파랑',
        '여기서 막힘',
        '',
        `### 펜${NB}필기 · 4획`,
        '',
      ].join('\n'),
    );
  });

  it('orders pages ascending then the page position top to bottom, and times ascending, pages before times', () => {
    const mixed = md(pdf, [note(2, 'p3 low', 1, 100), note(0, 'p1', 1, 300), note(2, 'p3 high', 1, 500), memo(5000, 'later'), memo(1000, 'earlier')]);
    const order = [...mixed.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(order).toEqual(['1쪽', '3쪽', '0:01', '0:05']);
    expect(mixed.indexOf('p3 high')).toBeLessThan(mixed.indexOf('p3 low'));
  });

  it('folds a page\'s pen strokes into one entry at the topmost stroke, and counts every stroke', () => {
    const out = md(pdf, [note(0, 'low', 1, 100), ink(0, 400), ink(0, 300, 2), note(0, 'high', 1, 500)]);
    expect(out.match(new RegExp(`펜${NB}필기`, 'g'))).toHaveLength(1);
    expect(out).toContain(`### 펜${NB}필기 · 2획`);
    expect(out.indexOf('high')).toBeLessThan(out.indexOf('펜'));
    expect(out.indexOf('펜')).toBeLessThan(out.indexOf('low'));
  });

  it('names a recording\'s places m:ss, and h:mm:ss from the first place of an hour or more', () => {
    const out = md(video, [memo(1_100_000, '중요', 2), memo(3_723_000, '끝')]);
    expect(out).toContain('## 18:20\n\n### 시간' + NB + '메모 · 빨강\n중요');
    expect(out).toContain('## 1:02:03');
    expect(out).toContain('- 자료: 동영상\n');
  });

  it('writes a card with its picture in the folder beside the file, its strokes and its words; the link survives a space in the folder\'s name', () => {
    const out = md(video, [frame(1_100_000, '이 장면\n두 번째 줄', 3), frame(2_000_000, '', 0)], [], { imageDir: '강의 1 필기 그림' });
    expect(out).toContain(`## 18:20\n\n### 정지${NB}화면 · 펜${NB}필기${NB}3획\n![정지${NB}화면 18:20](<강의 1 필기 그림/18-20-000.jpg>)\n\n이 장면\n두 번째 줄\n`);
    expect(out).toContain(`### 정지${NB}화면\n![정지${NB}화면 33:20](<강의 1 필기 그림/33-20-000.jpg>)\n`);
    expect(out).not.toMatch(/33:20.*\n\n\n/);
  });

  it('gives two cards at one time two file names, and links the same ones main writes', () => {
    const a = frame(5000, 'a');
    const b = frame(5000, 'b');
    const names = cardImageNames({ annotations: [a, b], cards: [] }, imageFileName);
    expect([...names.values()]).toEqual(['00-05-000.jpg', '00-05-000-2.jpg']);
    const out = md(video, [a, b]);
    expect(out).toContain('강의 1 필기 그림/00-05-000.jpg>');
    expect(out).toContain('강의 1 필기 그림/00-05-000-2.jpg>');
  });

  it('leaves out the link of a card whose picture is not there, and keeps its words', () => {
    const a = frame(5000, '사라진 그림');
    const out = md(video, [a], [], { hasImage: () => false });
    expect(out).not.toContain('![');
    expect(out).toContain('사라진 그림');
  });

  it('writes a check question only when there is one, with its count in the export line', () => {
    expect(md(pdf, [note(0, 'n')])).not.toContain(`확인${NB}문제`);
    const out = md(pdf, [note(0, 'n')], [check(region(0), '세포막이란?\n한 줄 더', '인지질 이중층')]);
    expect(out).toContain(`필기${NB}1개 · 확인${NB}문제${NB}1개`);
    expect(out).toContain(`### 확인${NB}문제\n- 문제: 세포막이란?\n  한 줄 더\n- 정답: 인지질 이중층\n`);
  });

  it('turns off Markdown and HTML in every user and material text, a quote line by line', () => {
    const out = md(
      { ...pdf, title: '# 제목 <b>', authors: '<i>저자</i>' },
      [highlight(0, '# 인용 제목\n- 목록\n1. 번호\n<img src=x onerror=alert(1)>\n![p](https://t.test/x.png)', '> 노트\n```\ncode\n```\n|표|')],
    );
    expect(out.startsWith('# \\# 제목 &lt;b>\n')).toBe(true);
    expect(out).toContain('- 자료: PDF · &lt;i>저자&lt;/i> · 2024');
    expect(out).toContain('> \\# 인용 제목\n> \\- 목록\n> 1\\. 번호\n> &lt;img src=x onerror=alert(1)>\n> !\\[p\\](https://t.test/x.png)\n');
    expect(out).toContain('\\> 노트\n\\```\ncode\n\\```\n\\|표|\n');
  });

  it('writes LF only, no BOM, one final newline, and no CR from a Windows-written note', () => {
    const out = md(pdf, [note(0, '한 줄\r\n두 줄\r세 줄')]);
    expect(out).not.toContain('\r');
    expect(out.charCodeAt(0)).not.toBe(0xfeff);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
    expect(out).toContain('한 줄\n두 줄\n세 줄');
  });

  it('omits the author and year it does not have, and a highlight with no words has no comment paragraph', () => {
    const out = md({ title: 'T', type: 'pdf', authors: null, year: '2020' }, [highlight(0, '인용')]);
    expect(out).toContain('- 자료: PDF · 2020\n');
    expect(out.endsWith('> 인용\n')).toBe(true);
  });

  it('says 밑줄 for an underline and uses the colour names of the tag colours', () => {
    const out = md(pdf, [highlight(0, 'a', '', 8, 700, 'underline')]);
    expect(out).toContain('### 밑줄 · 회색');
  });

  it('says only the item line and the export line for an item with nothing (the IPC never asks for that)', () => {
    expect(md(pdf, [])).toBe(['# 세포 생물학', '', '- 자료: PDF · 김하나, 이둘 · 2024', `- 내보냄: 2026. 12. 2. 오후 3:12 · 필기${NB}0개`, ''].join('\n'));
  });

  it('counts as the notes pane does: 12,000, with the separator', () => {
    const many = Array.from({ length: 12_000 }, (_, i) => note(i % 50, `n${i}`));
    expect(md(pdf, many)).toContain(`필기${NB}12,000개\n`);
  });

  it('writes a folder name with an ampersand so the link still names it (entities decode inside <...>)', () => {
    const out = md(video, [frame(5000, 'a')], [], { imageDir: 'R&amp;D 필기 그림' });
    expect(out).toContain('(<R&amp;amp;D 필기 그림/00-05-000.jpg>)');
  });
  it('leaves an ampersand that starts no entity as it is in the link folder, as escapeInline() does', () => {
    expect(md(video, [frame(5000, 'a')], [], { imageDir: 'R&D 필기 그림' })).toContain('(<R&D 필기 그림/00-05-000.jpg>)');
    expect(md(video, [frame(5000, 'a')], [], { imageDir: 'A & B; &#65; &c' })).toContain('(<A & B; &amp;#65; &c/00-05-000.jpg>)');
  });
});
