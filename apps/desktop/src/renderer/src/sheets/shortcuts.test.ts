import { describe, expect, it } from 'vitest';
import { COMMANDS, acceleratorLabel, tagSlot } from '@learn/domain';
import { shortcutColumns, shortcutGroups } from './shortcuts';

describe('shortcut sheet content (design-spec 7.4 from the registry)', () => {
  it('lists every registry shortcut, each in one row (a pair line stands for its two commands), then the palette and dialog keys', () => {
    const groups = shortcutGroups('darwin');
    const spoken = groups.flatMap((g) => g.rows.map((r) => r.spoken));
    // ⌘2…⌘8 are hidden menu items inside the "⌘1…⌘8 / ⌘9" line.
    // 붙이기 is a time reader's own key: only a video's and an audio's sheet list it (below); 영역 붙이기 is a PDF's, listed by its sheet alone.
    for (const c of COMMANDS.filter((x) => x.accelerator && tagSlot(x.id) === null && !/^tab\.goTo[2-8]$/.test(x.id) && x.id !== 'tutor.attach' && x.id !== 'tutor.attachRegion' && x.id !== 'video.addMemo')) {
      const key = acceleratorLabel(c.accelerator!, 'darwin');
      expect(spoken.filter((sp) => sp.split(/ \/ |부터 /).includes(key)), c.id).toHaveLength(1);
    }
    expect(groups.map((g) => g.title)).toEqual(['앱', '라이브러리', '자료', '정리', '탭', '리더', '팔레트·대화상자']);
    expect(groups[1]!.rows[0]).toEqual({ label: '파일 가져오기… / 외부 파일 연결…', keys: ['⌘', 'O'], pairKeys: ['⌥', '⌘', 'O'], spoken: '⌘O / ⌥⌘O' });
    // The one row that is not a registry command: the system's 전체 화면 (design-spec 7.4), marked as such.
    const system = groups.flatMap((g) => g.rows).filter((r) => r.system);
    expect(system).toEqual([{ label: '전체 화면', keys: ['⌃', '⌘', 'F'], spoken: '⌃⌘F', system: true }]);
    // The registry's 전체 화면 is the video stage's key F (a video sheet's own line), never the window's ⌃⌘F.
    expect(COMMANDS.filter((c) => c.label === '전체 화면').map((c) => [c.id, c.accelerator])).toEqual([['video.toggleFullScreen', undefined]]);
  });
  it('lists the tab keys in their own 탭 group as the pair lines of the key map (design-spec 7.4)', () => {
    const tabs = (platform: string) => shortcutGroups(platform).find((g) => g.title === '탭')!.rows;
    expect(tabs('darwin')).toEqual([
      { label: '탭 닫기 / 닫은 탭 다시 열기', keys: ['⌘', 'W'], pairKeys: ['⇧', '⌘', 'T'], spoken: '⌘W / ⇧⌘T' },
      { label: '다음 / 이전 탭', keys: ['⌃', '⇥'], pairKeys: ['⌃', '⇧', '⇥'], spoken: '⌃⇥ / ⌃⇧⇥' },
      { label: '라이브러리 · 2–8번째 탭 / 마지막 탭', keys: ['⌘', '1–8'], pairKeys: ['⌘', '9'], spoken: '⌘1부터 ⌘8 / ⌘9' },
    ]);
    expect(tabs('linux').at(-1)).toEqual({ label: '라이브러리 · 2–8번째 탭 / 마지막 탭', keys: ['Ctrl', '1–8'], pairKeys: ['Ctrl', '9'], spoken: 'Ctrl+1부터 Ctrl+8 / Ctrl+9' });
    expect(tabs('linux')[0]).toMatchObject({ label: '탭 닫기 / 닫은 탭 다시 열기', keys: ['Ctrl', 'W'], pairKeys: ['Ctrl', 'Shift', 'T'] });
  });
  it('lists ⌘[ / ⌘] as one pair line under 리더 (design-spec 7.4)', () => {
    const row = (platform: string) => shortcutGroups(platform).find((g) => g.title === '리더')!.rows.find((r) => r.label === '뒤로 / 앞으로');
    expect(row('darwin')).toEqual({ label: '뒤로 / 앞으로', keys: ['⌘', '['], pairKeys: ['⌘', ']'], spoken: '⌘[ / ⌘]' });
    expect(row('linux')).toMatchObject({ keys: ['Ctrl', '['], pairKeys: ['Ctrl', ']'] });
  });
  it('names ⌘+ ⌘− ⌘0 by the view the sheet was opened from (P-9)', () => {
    const named = (view?: 'library' | 'viewer') => {
      const rows = shortcutGroups('darwin', view).flatMap((g) => g.rows);
      return ['⌘+ / ⌘− / ⌘0', '⌘+ / ⌘−', '⌘0'].map((spoken) => rows.find((r) => r.spoken === spoken)?.label);
    };
    // The reader's sheet has the three on one line (R-X19, as design-spec 7.4 writes them); the library's keeps two lines.
    expect(named('viewer')).toEqual(['확대 / 축소 / 실제 크기', undefined, undefined]);
    expect(named('library')).toEqual([undefined, '글자 크게 / 작게', '기본 글자 크기']);
    expect(named()).toEqual([undefined, '글자 크게 / 작게', '기본 글자 크기']);
  });
  it('names ⌘F by the view the sheet was opened from: 찾기 in the reader, 빠른 검색 elsewhere', () => {
    const named = (view?: 'library' | 'viewer') => shortcutGroups('darwin', view).flatMap((g) => g.rows).find((r) => r.spoken === '⌘F')?.label;
    expect(named('viewer')).toBe('찾기');
    expect(named('library')).toBe('빠른 검색');
    expect(named()).toBe('빠른 검색');
  });
  it('groups the keys the library and the reader share under the sheet\'s own view: moved, never listed twice (final review m-1)', () => {
    const shared = ['⌘F', '⌘+ / ⌘−', '⌘0', '⌘+ / ⌘− / ⌘0'];
    const where = (view?: 'library' | 'viewer') => {
      const groups = shortcutGroups('darwin', view);
      const spoken = groups.flatMap((g) => g.rows.map((r) => r.spoken));
      const once = view === 'viewer' ? ['⌘F', '⌘+ / ⌘− / ⌘0'] : ['⌘F', '⌘+ / ⌘−', '⌘0'];
      for (const s of shared) expect(spoken.filter((x) => x === s), `${view}: ${s}`).toHaveLength(once.includes(s) ? 1 : 0);
      return Object.fromEntries(groups.map((g) => [g.title, g.rows.filter((r) => shared.includes(r.spoken)).length]));
    };
    expect(where('viewer')).toMatchObject({ 라이브러리: 0, 리더: 2 });
    expect(where('library')).toMatchObject({ 라이브러리: 3, 리더: 0 });
    expect(where()).toMatchObject({ 라이브러리: 3, 리더: 0 });
  });
  it('keeps the sheet within a real 1440 × 900 room (774) in both views: 772 from the library since the ⌥⌘5 line, over the 770 it kept to, so a smaller room scrolls its list (sheets.spec); the natural height is the taller column plus 136 px of title, foot and padding', () => {
    const height = (view?: 'library' | 'viewer' | 'video' | 'audio') => Math.max(...shortcutColumns(shortcutGroups('darwin', view)).map((c) => c.reduce((h, g, i) => h + 31 + 29 * g.rows.length + (i > 0 ? 16 : 0), 0)));
    expect(height()).toBe(height('library'));
    expect(height('library') + 136).toBe(772);
    // ⌘Z / ⇧⌘Z (M9a, R-X19) stands in 앱 here: 754 + 29 + the cut's 11 = 772 (the line is design-spec 7.4's, so it is no mockup scene).
    expect(height('viewer') + 136).toBe(772);
    // It lists only the keys a video uses (the PDF's and the picture's rows are left out). The panel modes and the sidebar's lists stand in 앱,
    // ⌘F ends its own group, and F with esc share a line: 772, two pixels of room, and ⇧⌘A (T15) is in it already, so a row more needs the cut (R-D13).
    expect(height('video') + 136).toBe(772);
    // An audio's sheet loses the frame steps and the full screen of the video's and gains nothing: 붙이기 (its sentence now) is in both, so it is at 772 as well (R-D34a); a row added to it must say so here.
    expect(height('audio') + 136).toBe(772);
    for (const view of ['library', 'viewer', 'video'] as const) expect(height(view) + 136, view).toBeLessThanOrEqual(774);
  });
  it('lists the video keys under 동영상 from a video reader only, a pair to a line, K and the space bar as one', () => {
    const rows = (view?: 'library' | 'viewer' | 'video') => shortcutGroups('darwin', view).find((g) => g.title === '동영상')?.rows;
    expect(rows()).toBeUndefined();
    expect(rows('library')).toBeUndefined();
    expect(rows('viewer')).toBeUndefined(); // a PDF's or a picture's reader
    expect(rows('video')).toEqual([
      { label: '재생/일시정지', keys: ['K', '스페이스'], spoken: 'K · 스페이스', alternatives: true },
      // J / L and ← / → are one line, as design-spec 7.4 writes them (R-X19): ⇧⌘M's row is paid for here.
      { label: '10초 / 5초 뒤로 / 앞으로', keys: ['J'], pairKeys: ['L'], moreKeys: [['←'], ['→']], spoken: 'J / L / ← / →' },
      { label: '한 프레임 뒤로 / 앞으로', keys: [','], pairKeys: ['.'], spoken: ', / .' },
      { label: '재생 속도 느리게 / 빠르게', keys: ['⇧', ','], pairKeys: ['⇧', '.'], spoken: '⇧, / ⇧.' },
      { label: '음소거', keys: ['M'], spoken: 'M' },
      { label: '자막 켜기/끄기', keys: ['C'], spoken: 'C' },
      { label: '전체 화면 / 끝내기', keys: ['F'], pairKeys: ['esc'], spoken: 'F / esc' },
      { label: '찾기', keys: ['⌘', 'F'], spoken: '⌘F' },
      { label: '붙이기', keys: ['⇧', '⌘', 'A'], spoken: '⇧⌘A' },
      // ⇧⌘M follows ⇧⌘A (R-X19).
      { label: '현재 시간에 메모', keys: ['⇧', '⌘', 'M'], spoken: '⇧⌘M' },
      // ⌘Z / ⇧⌘Z closes the playback group of a time reader's sheet (R-X19).
      { label: '실행 취소 / 실행 복귀', keys: ['⌘', 'Z'], pairKeys: ['⇧', '⌘', 'Z'], spoken: '⌘Z / ⇧⌘Z' },
    ]);
    // 앱 holds the panel modes and the sidebar's lists right after ⌃⌘S, where design-spec 7.4 has them.
    const app = shortcutGroups('darwin', 'video').find((g) => g.title === '앱')!.rows.map((r) => r.label);
    expect(app.slice(3, 6)).toEqual(['사이드바 보기/가리기', '정보 / 튜터 보기', '대본 / 시간\u00a0메모 / 세션 보기']);
    const titles = shortcutGroups('darwin', 'video').map((g) => g.title);
    // A time reader has no 리더 group: ⌘F ends its own group and the panel keys are in 앱.
    expect(titles).toEqual(['앱', '라이브러리', '자료', '정리', '탭', '동영상', '팔레트·대화상자']);
  });
  it('⇧⌘A is a time reader\'s row, after ⌘F: the PDF and library sheets do not list it, and the video sheet keeps its 772', () => {
    const has = (view?: 'library' | 'viewer' | 'video' | 'audio') => shortcutGroups('darwin', view).some((g) => g.rows.some((r) => r.spoken === '⇧⌘A'));
    expect(has('video')).toBe(true);
    expect(has('audio')).toBe(true);
    for (const view of [undefined, 'library', 'viewer'] as const) expect(has(view), String(view)).toBe(false);
    for (const [view, title] of [['video', '동영상'], ['audio', '오디오']] as const) {
      const rows = shortcutGroups('darwin', view).find((g) => g.title === title)!.rows.map((r) => r.spoken);
      expect(rows.indexOf('⇧⌘A'), view).toBe(rows.indexOf('⌘F') + 1);
    }
  });
  it('an audio sheet names its group 오디오 and leaves out the frame steps and the full screen, keeping the rest of a video sheet (붙이기 included: its sentence now)', () => {
    const group = (view: 'video' | 'audio', title: string) => shortcutGroups('darwin', view).find((g) => g.title === title)?.rows.map((r) => r.label);
    // Positive control: the video sheet has the lines the audio sheet lacks.
    expect(group('video', '동영상')).toEqual(expect.arrayContaining(['한 프레임 뒤로 / 앞으로', '전체 화면 / 끝내기', '붙이기']));
    expect(group('video', '오디오')).toBeUndefined();
    expect(group('audio', '동영상')).toBeUndefined();
    expect(group('audio', '오디오')).toEqual(group('video', '동영상')!.filter((l) => !['한 프레임 뒤로 / 앞으로', '전체 화면 / 끝내기'].includes(l)));
    // Positive control above: the group is there; the 리더 group is not drawn beside it, its keys are in it.
    expect(group('audio', '리더')).toBeUndefined();
    expect(group('audio', '오디오')).toContain('찾기');
    expect(group('audio', '앱')).toEqual(expect.arrayContaining(['정보 / 튜터 보기', '대본 / 시간\u00a0메모 / 세션 보기']));
  });
  it('lists the keys of the reader it was opened from: a video\'s sheet leaves the PDF\'s and the picture\'s rows out, theirs leave 동영상 out', () => {
    const rows = (view: 'library' | 'viewer' | 'video') => shortcutGroups('darwin', view).flatMap((g) => g.rows.map((r) => r.spoken));
    const pdfOnly = ['⌘G', '⌘E', '⌥⌘G', '⌘R', '⌥⌘2', '⌥⌘5', '⌃⌘1', '⌘+', '⌘['];
    // The panel modes are a time reader's too; the sidebar's two lists are the line ⌥⌘3 / ⌥⌘5, not a line that starts with ⌥⌘5.
    const alsoTime = ['⌃⌘1'];
    for (const key of pdfOnly) expect(rows('viewer').some((r) => r.startsWith(key)), `PDF sheet: ${key}`).toBe(true);
    const video = rows('video');
    for (const key of pdfOnly) expect(video.some((r) => r.startsWith(key)), `video sheet: ${key}`).toBe(alsoTime.includes(key));
    expect(video).toEqual(expect.arrayContaining(['⌃⌘1 / ⌃⌘2', '⌥⌘3 / ⌥⌘4 / ⌥⌘5']));
    expect(video.some((r) => r.startsWith('⌥⌘2'))).toBe(false); // the thumbnails stay the PDF's
    expect(rows('viewer').some((r) => r.startsWith('K'))).toBe(false);
    expect(video.some((r) => r.startsWith('K'))).toBe(true);
  });
  it('lists 세션 보기 ⌥⌘5 under 리더, after the thumbnails / outline line', () => {
    const rows = shortcutGroups('darwin', 'viewer').find((g) => g.title === '리더')!.rows;
    const at = rows.findIndex((r) => r.label === '세션 보기');
    expect(rows[at]).toEqual({ label: '세션 보기', keys: ['⌥', '⌘', '5'], spoken: '⌥⌘5' });
    expect(rows[at - 1]!.label).toBe('썸네일 / 목차 / 필기 보기');
    // ⌥⌘4 joins the ⌥⌘2 / ⌥⌘3 line as a range 2–4, so the sheet gains no row (R-X19).
    expect(rows[at - 1]).toEqual({ label: '썸네일 / 목차 / 필기 보기', keys: ['⌥', '⌘', '2–4'], spoken: '⌥⌘2 / ⌥⌘3 / ⌥⌘4' });
    expect(shortcutGroups('linux', 'viewer').flatMap((g) => g.rows).find((r) => r.label === '썸네일 / 목차 / 필기 보기')).toMatchObject({ keys: ['Ctrl', 'Alt', '2–4'], spoken: 'Ctrl+Alt+2 / Ctrl+Alt+3 / Ctrl+Alt+4' });
    expect(shortcutGroups('linux', 'viewer').flatMap((g) => g.rows).find((r) => r.label === '세션 보기')?.keys).toEqual(['Ctrl', 'Alt', '5']);
  });
  it('⌥⌘A is a PDF row only, in 리더 after ⌘F, and the PDF sheet keeps its 754 by moving ⌃⌘1 / ⌃⌘2 to 앱 after ⌃⌘S (R-D34b)', () => {
    const has = (view?: 'library' | 'viewer' | 'video' | 'audio') => shortcutGroups('darwin', view).some((g) => g.rows.some((r) => r.spoken === '⌥⌘A'));
    expect(has('viewer')).toBe(true);
    for (const view of [undefined, 'library', 'video', 'audio'] as const) expect(has(view), String(view)).toBe(false);
    const reader = shortcutGroups('darwin', 'viewer').find((g) => g.title === '리더')!.rows;
    expect(reader.some((r) => r.label === '영역\u00a0붙이기')).toBe(true);
    expect(reader.some((r) => r.label === '정보 / 튜터 보기')).toBe(false);
    const app = shortcutGroups('darwin', 'viewer').find((g) => g.title === '앱')!.rows.map((r) => r.label);
    expect(app.slice(3, 5)).toEqual(['사이드바 보기/가리기', '정보 / 튜터 보기']);
  });
  it('lists ⌃⌘1 / ⌃⌘2 as one line, the reader\'s right panel modes, under 리더 on the library\'s sheet and under 앱 on a PDF\'s', () => {
    const viewer = shortcutGroups('darwin', 'viewer').find((g) => g.title === '앱')!;
    const row = viewer.rows.find((r) => r.label === '정보 / 튜터 보기');
    expect(row).toEqual({ label: '정보 / 튜터 보기', keys: ['⌃', '⌘', '1'], pairKeys: ['⌃', '⌘', '2'], spoken: '⌃⌘1 / ⌃⌘2' });
    expect(shortcutGroups('darwin', 'viewer').flatMap((g) => g.rows).filter((r) => r.spoken.includes('⌃⌘1')).length).toBe(1);
  });
  it('uses the Linux bindings off macOS', () => {
    const app = shortcutGroups('linux')[0]!;
    expect(app.rows.find((r) => r.label === '사이드바 보기/가리기')?.keys).toEqual(['Ctrl', 'Shift', 'S']);
  });
  it('spells the palette and dialog keys the way the platform does (↩ esc on macOS, Enter Esc elsewhere; design-spec 7.4)', () => {
    const dialogKeys = (platform: string) => shortcutGroups(platform).at(-1)!.rows.map((r) => [r.label, r.keys, r.spoken]);
    expect(dialogKeys('darwin')).toEqual([['이동', ['↑', '↓'], '↑ ↓'], ['실행', ['↩'], '↩'], ['닫기', ['esc'], 'esc']]);
    expect(dialogKeys('linux')).toEqual([['이동', ['↑', '↓'], '↑ ↓'], ['실행', ['Enter'], 'Enter'], ['닫기', ['Esc'], 'Esc']]);
  });
  it('lists the app commands in design-spec 7.4 order (⌘, ⌘K ⌘/ ⌃⌘S), whatever the registry order (R-10), then F6 / ⇧F6 (8.3)', () => {
    const app = shortcutGroups('darwin')[0]!;
    expect(app.rows.map((r) => r.label)).toEqual(['설정…', '명령 팔레트…', '단축키 도움말', '사이드바 보기/가리기', '실행 취소 / 실행 복귀', '다음 / 이전 패널로 이동', '전체 화면']);
    expect(app.rows.at(-2)).toEqual({ label: '다음 / 이전 패널로 이동', keys: ['F6'], pairKeys: ['⇧', 'F6'], spoken: 'F6 / ⇧F6' });
    const linux = shortcutGroups('linux')[0]!.rows;
    expect(linux.at(-2)).toEqual({ label: '다음 / 이전 패널로 이동', keys: ['F6'], pairKeys: ['Shift', 'F6'], spoken: 'F6 / Shift+F6' });
    // Off macOS the item is Electron's togglefullscreen role, on F11.
    expect(linux.at(-1)).toEqual({ label: '전체 화면', keys: ['F11'], spoken: 'F11', system: true });
    expect(app.rows[0]).toEqual({ label: '설정…', keys: ['⌘', ','], spoken: '⌘,' });
    expect(app.rows[1]).toEqual({ label: '명령 팔레트…', keys: ['⌘', 'K'], spoken: '⌘K' });
  });
  it('⌘Z / ⇧⌘Z is one pair line named as the menu names it: in 앱 on the library and PDF sheets, with the playback keys on a video\'s and an audio\'s (R-X19)', () => {
    const line = { label: '실행 취소 / 실행 복귀', keys: ['⌘', 'Z'], pairKeys: ['⇧', '⌘', 'Z'], spoken: '⌘Z / ⇧⌘Z' };
    const rowsOf = (view: 'library' | 'viewer' | 'video' | 'audio' | undefined, title: string) => shortcutGroups('darwin', view).find((g) => g.title === title)?.rows ?? [];
    expect(rowsOf(undefined, '앱')).toContainEqual(line);
    expect(rowsOf('viewer', '앱')).toContainEqual(line);
    expect(rowsOf('video', '동영상')).toContainEqual(line);
    expect(rowsOf('audio', '오디오')).toContainEqual(line);
    expect(rowsOf('video', '앱')).not.toContainEqual(line);
    expect(rowsOf('audio', '앱')).not.toContainEqual(line);
    expect(shortcutGroups('linux').flatMap((g) => g.rows).find((r) => r.label === line.label)).toMatchObject({ keys: ['Ctrl', 'Z'], pairKeys: ['Ctrl', 'Shift', 'Z'], spoken: 'Ctrl+Z / Ctrl+Shift+Z' });
  });
  it('lists ⌘+ / ⌘− / ⌘0 under 라이브러리 (design-spec 7.4), after the import commands', () => {
    const library = shortcutGroups('darwin')[1]!;
    expect(library.rows.map((r) => r.label)).toEqual(['파일 가져오기… / 외부 파일 연결…', '빠른 검색', '오른쪽 패널 보기/가리기', '글자 크게 / 작게', '기본 글자 크기', '휴지통 비우기…']);
    // ⌥⌘I under its neutral name: the sheet shows no pane state (design-spec 7.4).
    expect(library.rows[2]).toEqual({ label: '오른쪽 패널 보기/가리기', keys: ['⌥', '⌘', 'I'], spoken: '⌥⌘I' });
    expect(shortcutGroups('linux')[1]!.rows[2]).toEqual({ label: '오른쪽 패널 보기/가리기', keys: ['Ctrl', 'Alt', 'I'], spoken: 'Ctrl+Alt+I' });
    expect(library.rows.slice(3, 5).map((r) => [r.keys, r.pairKeys])).toEqual([[['⌘', '+'], ['⌘', '−']], [['⌘', '0'], undefined]]); // U+2212 on the keycap, as in the menu
    expect(library.rows.at(-1)).toEqual({ label: '휴지통 비우기…', keys: ['⇧', '⌘', '⌫'], spoken: '⇧⌘⌫' });
  });
  it('lists the selected item\'s shortcuts (⇧⌘R, ⌘⌫) in their own 자료 group, after 라이브러리 (design-spec 7.4)', () => {
    const item = (platform: string) => shortcutGroups(platform).find((g) => g.title === '자료')!.rows;
    expect(item('darwin')).toEqual([{ label: '새\u00a0탭에서 열기', keys: ['⌘', '↩'], spoken: '⌘↩' }, { label: 'Finder에서 보기', keys: ['⇧', '⌘', 'R'], spoken: '⇧⌘R' }, { label: '휴지통으로 이동', keys: ['⌘', '⌫'], spoken: '⌘⌫' }]);
    expect(item('linux')).toEqual([{ label: '새\u00a0탭에서 열기', keys: ['Ctrl', 'Enter'], spoken: 'Ctrl+Enter' }, { label: '폴더에서 보기', keys: ['Ctrl', 'Shift', 'R'], spoken: 'Ctrl+Shift+R' }, { label: '휴지통으로 이동', keys: ['Ctrl', 'Backspace'], spoken: 'Ctrl+Backspace' }]);
  });
  it('lists 새 컬렉션 and folds the eight colour keys into one line, 1–8, under 정리 after 자료 (M5 spec 9.3, spec 4.2)', () => {
    const organize = (platform: string) => shortcutGroups(platform).find((g) => g.title === '정리')!.rows;
    expect(organize('darwin')).toEqual([
      { label: '새\u00a0컬렉션', keys: ['⇧', '⌘', 'N'], spoken: '⇧⌘N' },
      { label: '색 태그 붙이기/떼기', keys: ['1–8'], spoken: '1부터 8' },
    ]);
    expect(organize('linux')).toEqual([
      { label: '새\u00a0컬렉션', keys: ['Ctrl', 'Shift', 'N'], spoken: 'Ctrl+Shift+N' },
      { label: '색 태그 붙이기/떼기', keys: ['1–8'], spoken: '1부터 8' },
    ]);
    const titles = shortcutGroups('darwin').map((g) => g.title);
    expect(titles.indexOf('정리')).toBe(titles.indexOf('자료') + 1);
    // The eight registry rows are not listed apart, in 자료 or anywhere.
    expect(shortcutGroups('darwin').flatMap((g) => g.rows).filter((r) => /^색 태그 \d$/.test(r.label))).toEqual([]);
  });
  it('lays the groups out in two columns read down then across, never splitting a group, the taller as short as it can be', () => {
    for (const platform of ['darwin', 'linux']) {
      const groups = shortcutGroups(platform);
      const [left, right] = shortcutColumns(groups);
      expect([...left, ...right], platform).toEqual(groups); // every group whole, in ORDER
      expect(left.map((g) => g.title), platform).toEqual(['앱', '라이브러리', '자료']);
      expect(right.map((g) => g.title), platform).toEqual(['정리', '탭', '리더', '팔레트·대화상자']);
    }
    const group = (rows: number) => ({ title: `${rows}`, rows: Array.from({ length: rows }, (_, i) => ({ label: `${i}`, keys: [], spoken: '' })) });
    expect(shortcutColumns([group(12), group(2), group(2), group(2)]).map((c) => c.length)).toEqual([1, 3]);
    expect(shortcutColumns([group(2), group(2), group(2), group(12)]).map((c) => c.length)).toEqual([3, 1]);
    expect(shortcutColumns([group(3)]).map((c) => c.length)).toEqual([1, 0]);
  });
  it('marks ↑ ↓ as alternative keys (drawn apart), every other row as one chord', () => {
    const rows = shortcutGroups('darwin').flatMap((g) => g.rows);
    expect(rows.filter((r) => r.alternatives).map((r) => r.label)).toEqual(['이동']);
  });
  it('the five tool keys and esc are one line of 리더, on a PDF\'s sheet only (R-X19), and ⌘+ / ⌘− / ⌘0 are one line, so all four sheets keep their 772', () => {
    const line = (view?: 'library' | 'viewer' | 'video' | 'audio', platform = 'darwin') => shortcutGroups(platform, view).flatMap((g) => g.rows).find((r) => r.label === '도구 / 선택 도구');
    const tools = { label: '도구 / 선택 도구', keys: ['H', 'U', 'N', 'P', 'E'], pairKeys: ['esc'], spoken: 'H U N P E, esc' };
    expect(line('viewer')).toEqual(tools);
    expect(line('viewer', 'linux')).toEqual(tools);
    expect(shortcutGroups('darwin', 'viewer').find((g) => g.title === '리더')!.rows).toContainEqual(tools);
    expect(shortcutGroups('darwin', 'viewer').map((g) => g.title)).not.toContain('필기'); // no group of its own: the PDF sheet has no room for one
    for (const view of [undefined, 'library', 'video', 'audio'] as const) expect(line(view), `${view}`).toBeUndefined();
    // No tool command is also a row of its own.
    const labels = shortcutGroups('darwin', 'viewer').flatMap((g) => g.rows.map((r) => r.label));
    for (const label of ['하이라이트', '밑줄', '노트', '펜', '지우개', '선택 도구']) expect(labels, label).not.toContain(label);
    // The zoom line: three chords, the third after a second slash.
    expect(shortcutGroups('darwin', 'viewer').flatMap((g) => g.rows).find((r) => r.spoken === '⌘+ / ⌘− / ⌘0')).toEqual({ label: '확대 / 축소 / 실제 크기', keys: ['⌘', '+'], pairKeys: ['⌘', '−'], moreKeys: [['⌘', '0']], spoken: '⌘+ / ⌘− / ⌘0' });
    expect(shortcutGroups('linux', 'viewer').flatMap((g) => g.rows).find((r) => r.label === '확대 / 축소 / 실제 크기')).toMatchObject({ keys: ['Ctrl', '+'], moreKeys: [['Ctrl', '0']], spoken: 'Ctrl++ / Ctrl+− / Ctrl+0' });
  });
  it('⌫ and Delete (필기 삭제) are no row of any sheet: no task owns the heights (R-X19)', () => {
    for (const view of [undefined, 'library', 'viewer', 'video', 'audio'] as const) {
      const rows = shortcutGroups('darwin', view).flatMap((g) => g.rows);
      expect(rows.filter((r) => r.label === '필기 삭제' || r.keys.length === 1 && /^(⌫|Delete|Backspace)$/.test(r.keys[0]!)), `${view}`).toEqual([]);
    }
  });
});
