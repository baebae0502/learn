import { describe, expect, it } from 'vitest';
import { MARK_END, MARK_START } from '@learn/domain';
import { bodyLineFor, bodyStateLine, matchCount, matchesView, matchRowViews, moreLine, snippetParts, timeRows } from './bodyText';

describe('the body index state line (spec 5.8, 11: the file section\'s 본문 검색 and the 본문 일치 section)', () => {
  it('says each state that is not done, in the spec\'s words', () => {
    expect(bodyStateLine({ state: 'pending' })).toBe('본문을 색인하는 중입니다.');
    expect(bodyStateLine({ state: 'empty', pages: 2 })).toBe('글자를 찾지 못했습니다. 스캔한 PDF일 수 있습니다.');
    expect(bodyStateLine({ state: 'failed', reason: 'locked' })).toBe('암호로 보호된 PDF라 본문을 색인하지 않았습니다.');
    expect(bodyStateLine({ state: 'failed', reason: 'damaged' })).toBe('파일 내용이 손상되어 본문을 색인하지 못했습니다.');
    expect(bodyStateLine({ state: 'failed', reason: 'too-large' })).toBe('파일이 너무 커서 본문을 색인하지 않았습니다.');
    expect(bodyStateLine({ state: 'failed', reason: 'gave-up' })).toBe('본문을 색인하지 못했습니다. 파일이 복잡하거나 손상되었을 수 있습니다.');
  });
  it('is quiet when the index is done, and says how far a cut one went', () => {
    expect(bodyStateLine({ state: 'done', pages: 30, truncated: false })).toBeNull();
    expect(bodyStateLine({ state: 'done', pages: 5000, truncated: true })).toBe('앞 5,000쪽까지 색인했습니다.');
    expect(bodyStateLine({ state: 'done', pages: 812, truncated: true })).toBe('앞 812쪽까지 색인했습니다.');
  });
});

describe('where the state line is said: only where the index will be read', () => {
  const here = { trashed: false, missing: false };
  it('an item in the library with its original says its state (a done one is quiet)', () => {
    expect(bodyLineFor({ state: 'pending' }, here)).toBe('본문을 색인하는 중입니다.');
    expect(bodyLineFor({ state: 'failed', reason: 'locked' }, here)).toBe('암호로 보호된 PDF라 본문을 색인하지 않았습니다.');
    expect(bodyLineFor({ state: 'done', pages: 5000, truncated: true }, here)).toBe('앞 5,000쪽까지 색인했습니다.');
    expect(bodyLineFor({ state: 'done', pages: 3, truncated: false }, here)).toBeNull();
  });
  it('an item in the trash says nothing: its job waits for the restore', () => {
    expect(bodyLineFor({ state: 'pending' }, { trashed: true, missing: false })).toBeNull();
    expect(bodyLineFor({ state: 'empty', pages: 2 }, { trashed: true, missing: false })).toBeNull();
  });
  it('an item whose original is missing says nothing: it cannot be read', () => {
    expect(bodyLineFor({ state: 'pending' }, { trashed: false, missing: true })).toBeNull();
    expect(bodyLineFor({ state: 'failed', reason: 'damaged' }, { trashed: false, missing: true })).toBeNull();
  });
  it('anything but a PDF has no state', () => {
    expect(bodyLineFor(null, here)).toBeNull();
  });
});

describe('what 본문 일치 shows for a PDF once its pages are known', () => {
  const cut = { state: 'done', pages: 5000, truncated: true } as const;
  it('a whole index: the rows when pages match, no section when none does', () => {
    expect(matchesView({ state: 'done', pages: 30, truncated: false }, false, 30)).toEqual({ rows: true, line: null });
    expect(matchesView({ state: 'done', pages: 30, truncated: false }, false, 0)).toBeNull();
  });
  it('an index cut at a limit: the rows, then how far it went; that line alone when nothing matched', () => {
    expect(matchesView(cut, false, 12)).toEqual({ rows: true, line: '앞 5,000쪽까지 색인했습니다.' });
    expect(matchesView(cut, false, 0)).toEqual({ rows: false, line: '앞 5,000쪽까지 색인했습니다.' });
  });
  it('a body not read: its state line in place of the rows, none for a missing original', () => {
    expect(matchesView({ state: 'pending' }, false, 0)).toEqual({ rows: false, line: '본문을 색인하는 중입니다.' });
    expect(matchesView({ state: 'empty', pages: 2 }, false, 0)).toEqual({ rows: false, line: '글자를 찾지 못했습니다. 스캔한 PDF일 수 있습니다.' });
    expect(matchesView({ state: 'pending' }, true, 0)).toBeNull();
  });
  it('a missing original with a read index keeps its rows and says nothing more', () => {
    expect(matchesView(cut, true, 4)).toEqual({ rows: true, line: null });
    expect(matchesView(cut, true, 0)).toBeNull();
  });
});

describe('a snippet\'s marked parts (U+E000 … U+E001 → <mark>, never HTML)', () => {
  it('splits the text at the marks', () => {
    expect(snippetParts('abc')).toEqual([
      { text: 'a', mark: false },
      { text: 'b', mark: true },
      { text: 'c', mark: false },
    ]);
    expect(MARK_START + MARK_END).toBe('');
  });
  it('keeps several marks, a mark at either end, and drops an empty part', () => {
    expect(snippetParts('형광 단백질과 형광')).toEqual([
      { text: '형광', mark: true },
      { text: ' 단백질과 ', mark: false },
      { text: '형광', mark: true },
    ]);
    expect(snippetParts('…xy…')).toEqual([{ text: '…xy…', mark: false }]);
    expect(snippetParts('plain')).toEqual([{ text: 'plain', mark: false }]);
    expect(snippetParts('')).toEqual([]);
  });
  it('shows the text alone, with no mark, when the marks do not pair up', () => {
    expect(snippetParts('ab')).toEqual([{ text: 'ab', mark: false }]);
    expect(snippetParts('abc')).toEqual([{ text: 'abc', mark: false }]);
    expect(snippetParts('ab')).toEqual([{ text: 'ab', mark: false }]);
  });
  it('takes markup as text: a snippet is never HTML', () => {
    expect(snippetParts('<b><i>')).toEqual([
      { text: '<b>', mark: false },
      { text: '<i>', mark: true },
    ]);
  });
});

describe('timeRows: a video\'s matches as rows (spec 8.2)', () => {
  const names = new Map([['asset-ko', '한국어'], ['asset-en', '영어']]);
  it('one track: the clock and the snippet, no track name', () => {
    const [row] = timeRows([{ startMs: 19_400, snippet: `${MARK_START}칼슘${MARK_END} 펌프`, track: null }], names);
    expect(row).toMatchObject({ startMs: 19_400, label: '0:19', track: null, name: '0:19, 칼슘 펌프' });
    expect(row!.parts).toEqual([{ text: '칼슘', mark: true }, { text: ' 펌프', mark: false }]);
  });
  it('several tracks: the track\'s name follows the clock, two tracks at one time are two rows', () => {
    const rows = timeRows(
      [
        { startMs: 23_000, snippet: 'ATP', track: 'asset-ko' },
        { startMs: 23_000, snippet: 'ATP', track: 'asset-en' },
      ],
      names,
    );
    expect(rows.map((r) => r.label)).toEqual(['0:23\u00a0· 한국어', '0:23\u00a0· 영어']);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    expect(rows[1]!.name).toBe('0:23\u00a0· 영어, ATP');
  });
  it('a track the list does not know (just removed) shows the clock alone', () => {
    expect(timeRows([{ startMs: 5_000, snippet: 'x', track: 'asset-gone' }], names)[0]!.label).toBe('0:05');
  });
  it('the video\'s length sets the clocks\' shape, as the player\'s: a long video\'s early rows read 0:05:00 too', () => {
    expect(timeRows([{ startMs: 300_000, snippet: 'a', track: null }], names, 4_500_000)[0]!.label).toBe('0:05:00');
    expect(timeRows([{ startMs: 300_000, snippet: 'a', track: null }], names, 90_000)[0]!.label).toBe('5:00');
    expect(timeRows([{ startMs: 3_900_000, snippet: 'a', track: 'asset-en' }], names, 4_000_000)[0]).toMatchObject({ clock: '1:05:00', trackName: '영어', label: '1:05:00\u00a0· 영어' });
  });
  it('an hour in the list puts every clock in h:mm:ss when the length is not known, so the column keeps one shape', () => {
    expect(timeRows([{ startMs: 65_000, snippet: 'a', track: null }, { startMs: 3_725_000, snippet: 'b', track: null }], names).map((r) => r.label)).toEqual(['0:01:05', '1:02:05']);
  });
});

describe('the notes among the rows of 본문 일치 (spec 11.3, R-D17)', () => {
  const noteP = { kind: 'note' as const, annotationId: 'n1', type: 'note' as const, pageIndex: 41, atMs: null, snippet: `${MARK_START}증폭${MARK_END} 배율` };
  const memo = { kind: 'note' as const, annotationId: 'm1', type: 'memo' as const, pageIndex: null, atMs: 1_220_000, snippet: 'x' };
  const frame = { ...memo, annotationId: 'f1', type: 'frame' as const };
  it('says the count of each kind and leaves a kind with none out', () => {
    expect(matchCount(false, 3, 2)).toBe('쪽\u00a03개 · 필기\u00a02개');
    expect(matchCount(true, 3, 1)).toBe('문장\u00a03개 · 필기\u00a01개');
    expect(matchCount(false, 3, 0)).toBe('쪽\u00a03개');
    expect(matchCount(false, 0, 2)).toBe('필기\u00a02개');
  });
  it('says what is past the twenty, pages and notes apart', () => {
    expect(moreLine(false, 14, 10, 4, 4)).toBe('외 4쪽');
    expect(moreLine(false, 3, 3, 5, 2)).toBe('외 필기\u00a03개');
    expect(moreLine(false, 14, 10, 5, 2)).toBe('외 4쪽 · 필기\u00a03개');
    expect(moreLine(true, 14, 10, 0, 0)).toBe('외 4문장');
    expect(moreLine(false, 3, 3, 2, 2)).toBeNull();
  });
  it('a PDF note row is named by its page and kind, a time one by its clock', () => {
    const [p] = matchRowViews([noteP], { video: false, names: new Map() });
    expect(p).toMatchObject({ kind: 'note', key: 'n:n1', label: '42쪽', sub: '필기', name: '42쪽 · 필기, 증폭 배율' });
    const rows = matchRowViews([memo, frame], { video: true, names: new Map(), durationMs: 3_000_000 });
    expect(rows.map((r) => [r.kind === 'note' ? r.label : '', r.kind === 'note' ? r.sub : ''])).toEqual([['20:20', '메모'], ['20:20', '정지\u00a0화면']]);
  });
  it('keeps the rows in the answer order, a page row and a time row with their own keys', () => {
    const rows = matchRowViews([{ kind: 'page', pageIndex: 41, snippet: 'a' }, noteP, { kind: 'page', pageIndex: 43, snippet: 'b' }], { video: false, names: new Map() });
    expect(rows.map((r) => r.key)).toEqual(['p:41', 'n:n1', 'p:43']);
    const times = matchRowViews([{ kind: 'time', startMs: 5_000, snippet: 'a', track: null }, memo], { video: true, names: new Map() });
    expect(times.map((r) => r.key)).toEqual(['t:0', 'n:m1']);
  });
  it('shows note rows while a PDF is still indexed, with the state line where the pages would be', () => {
    expect(matchesView({ state: 'pending' }, false, 0, 2)).toEqual({ rows: true, line: '본문을 색인하는 중입니다.' });
    expect(matchesView({ state: 'done', pages: 3, truncated: false }, false, 0, 2)).toEqual({ rows: true, line: null });
    expect(matchesView({ state: 'failed', reason: 'locked' }, true, 0, 1)).toEqual({ rows: true, line: null });
    expect(matchesView({ state: 'pending' }, false, 4, 0)).toEqual({ rows: false, line: '본문을 색인하는 중입니다.' });
  });
});
