// The audio reader (M8b spec 5): the video reader's controls, keys, transcript and memory on a hidden <audio>, a stage with the tile, the
// title and the line, no frame steps and no full screen. Fixtures: pnpm fixtures (lecture-60s.mp3 is 60 s; its .ko.srt pairs by name).
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, closeReaderTab, closeSheet, expectWindow, importPaths, launch, menuItemEnabled, rowByTitle, runMenuCommand, runPalette, seedSessions, selectRows, showItemPanel, stageState, stubOpenDialog, videoReady, videoState } from './helpers';

const fixture = (name: string) => path.join(FIXTURES, name);
const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
const probe = async (page: Page) => (await videoState(page))!;
const timeMs = async (page: Page) => (await probe(page)).timeMs;
const paused = async (page: Page) => (await probe(page)).paused;

const FORMATS = ['lecture-60s.mp3', 'lecture-60s.m4a', 'tone-5s.wav', 'tone-5s-opus.ogg', 'tone-5s-vorbis.ogg', 'tone-5s.flac', 'tone-5s.aac'] as const;

/** A key as the Korean input source sends it: the physical key is K, the character is ㅏ, and no composition is on. */
async function pressHangul(page: Page, code: string, key: string, keyCode: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  await cdp.detach();
}

/** Whether the keymap takes a key pressed on the stage (a command ran for it): the event's default is prevented. */
const taken = (page: Page, stageId: string, code: string, key: string) =>
  page.evaluate(
    ([id, c, k]) => {
      const e = new KeyboardEvent('keydown', { code: c!, key: k!, bubbles: true, cancelable: true });
      document.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(e);
      return e.defaultPrevented;
    },
    [stageId, code, key],
  );

/** Opens the row of an item by its id: several fixtures share a title. */
async function openById(page: Page, id: string): Promise<void> {
  const row = page.locator(`[data-testid="item-row"][data-item-id="${id}"]`);
  await row.scrollIntoViewIfNeeded();
  await row.dblclick();
}

/** The mp3 with its Korean subtitles attached the way the owner does it (자막 파일 추가…), open and ready. */
async function openMp3(page: Page, app: ElectronApplication) {
  const [item] = await importPaths(page, [fixture('lecture-60s.mp3')]);
  await openById(page, item!.id);
  await videoReady(page);
  await stubOpenDialog(app, [fixture('lecture-60s.ko.srt')]);
  await runPalette(page, app, '자막', 'video.addSubtitles');
  await expect.poll(async () => (await probe(page)).captionsOn).toBe(true);
  return item!;
}

test('the seven formats each open as an audio reader, play, and show the tile and the title; the mp4 with only a sound is one too', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const items = await importPaths(page, [...FORMATS.map(fixture), fixture('tone-5s-audio-only.mp4')]);
    expect(items.filter((i) => i.type === 'audio')).toHaveLength(8);
    for (const item of items) {
      await openById(page, item.id);
      const ready = await videoReady(page);
      expect(ready.media, item.originalName).toBe('audio');
      await expect(page.getByTestId('audio-stage'), item.originalName).toBeVisible();
      await expect(page.getByTestId('audio-tile')).toBeVisible();
      await expect(page.getByTestId('audio-title')).toHaveText(item.title);
      await expect(page.getByTestId('audio')).toHaveCount(1);
      await expect(page.getByTestId('video')).toHaveCount(0);
      await page.getByTestId('video-play').click();
      await expect.poll(() => timeMs(page), { message: `${item.originalName} plays` }).toBeGreaterThan(300);
      await page.getByTestId('video-play').click();
      await expect.poll(() => paused(page)).toBe(true);
      await closeReaderTab(page);
    }
  } finally {
    await app.close();
  }
});

test('the line follows the cues: at the start cue 1, at 5 s cue 2, and while it plays it moves on by itself; C empties the place without moving it', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openMp3(page, app);
    const stage = page.getByTestId('audio-stage');
    const line = page.getByTestId('audio-line');
    await expect(line).toContainText('세포막은 물질의 출입을 조절합니다.');
    await stage.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(4_500);
    await expect(line).toContainText('인지질 이중층');
    await expect(line).not.toContainText('세포막은 물질');

    // The same line while playing: from 5 s it reaches cue 5 (15.5 s) on the clock alone.
    const before = (await line.boundingBox())!;
    await page.keyboard.press('l');
    await page.keyboard.press('k');
    await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(15_500);
    await expect(line).toContainText('포도당은 운반 단백질');
    await page.keyboard.press('k');
    await expect.poll(() => paused(page)).toBe(true);

    // C: the text goes, the place stays as high as it was (nothing above it moves).
    const on = (await line.boundingBox())!;
    expect(on.height).toBeCloseTo(before.height, 0);
    await page.keyboard.press('c');
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(false);
    await expect(line).toHaveText('');
    const off = (await line.boundingBox())!;
    expect(off.height).toBe(on.height);
    expect(off.y).toBe(on.y);
    await page.keyboard.press('c');
    await expect(line).toContainText('포도당은 운반 단백질');
  } finally {
    await app.close();
  }
});

test('no subtitles: the button says so, the transcript says so, and the stage has no place for a line', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [item] = await importPaths(page, [fixture('tone-5s.wav')]);
    await openById(page, item!.id);
    await videoReady(page);
    await expect(page.getByTestId('video-captions')).toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('video-captions').hover();
    await expect(page.getByRole('tooltip')).toContainText('자막 없음');
    await expect(page.getByTestId('transcript-empty')).toContainText('자막이 없습니다');
    await expect(page.getByTestId('audio-title')).toBeVisible();
    await expect(page.getByTestId('audio-line')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the keys with the stage focused are the video reader\'s: K and Space, J L, the arrows, ⇧, ⇧., M, C, and a Korean input source', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openMp3(page, app);
    await page.getByTestId('audio-stage').focus();
    await page.keyboard.press('k');
    await expect.poll(() => paused(page)).toBe(false);
    await page.keyboard.press('k');
    await expect.poll(() => paused(page)).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(() => paused(page)).toBe(false);
    await page.keyboard.press('Space');
    await expect.poll(() => paused(page)).toBe(true);
    await pressHangul(page, 'KeyK', 'ㅏ', 75);
    await expect.poll(() => paused(page)).toBe(false);
    await pressHangul(page, 'KeyK', 'ㅏ', 75);
    await expect.poll(() => paused(page)).toBe(true);

    const at = await timeMs(page);
    await page.keyboard.press('l');
    await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(at + 9_500);
    await page.keyboard.press('j');
    await expect.poll(() => timeMs(page)).toBeLessThanOrEqual(at + 500);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(at + 4_500);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => Math.abs((await timeMs(page)) - at)).toBeLessThanOrEqual(500);
    await page.keyboard.press('Shift+Period');
    await expect.poll(async () => (await probe(page)).rate).toBe(1.25);
    await page.keyboard.press('Shift+Comma');
    await expect.poll(async () => (await probe(page)).rate).toBe(1);
    await page.keyboard.press('m');
    await expect.poll(async () => (await probe(page)).muted).toBe(true);
    await page.keyboard.press('m');
    await expect.poll(async () => (await probe(page)).muted).toBe(false);
    await page.keyboard.press('c');
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(false);
    await page.keyboard.press('c');
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(true);

    // A press on the stage plays and pauses.
    await page.getByTestId('audio-stage').click();
    await expect.poll(() => paused(page)).toBe(false);
    await page.getByTestId('audio-stage').click();
    await expect.poll(() => paused(page)).toBe(true);
  } finally {
    await app.close();
  }
});

test('the frame keys and F do nothing on an audio, and do their work on a video in the same window; the controls have no full-screen button there', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const items = await importPaths(page, [fixture('lecture-60s.mp4'), fixture('lecture-60s.mp3')]);
    const video = items.find((i) => i.type === 'video')!;
    const audio = items.find((i) => i.type === 'audio')!;

    // Positive control: the video steps a frame, takes the stage, and has the button.
    await openById(page, video.id);
    await videoReady(page);
    await expect(page.getByTestId('video-fullscreen')).toBeVisible();
    await page.getByTestId('video-stage').focus();
    const v0 = await timeMs(page);
    await page.keyboard.press('.');
    await expect.poll(() => timeMs(page)).toBeGreaterThan(v0);
    expect(await taken(page, 'video-stage', 'Period', '.')).toBe(true);
    await page.keyboard.press('f');
    await expect.poll(async () => (await stageState(app)).stage).toBe(true);
    // esc is a command only once the window's context says it is on the stage (a render after the main's state): press until it leaves.
    await expect
      .poll(async () => {
        await page.keyboard.press('Escape');
        return (await stageState(app)).stage;
      })
      .toBe(false);
    await closeReaderTab(page);

    await openById(page, audio.id);
    await videoReady(page);
    await expect(page.getByTestId('video-controls')).toBeVisible();
    await expect(page.getByTestId('video-fullscreen')).toHaveCount(0);
    await page.getByTestId('audio-stage').focus();
    const a0 = await timeMs(page);
    await page.keyboard.press('.');
    await page.keyboard.press(',');
    await page.keyboard.press('f');
    // The keymap leaves these keys alone (a command that ran would have prevented the default), and nothing moved or went to the stage.
    expect(await taken(page, 'audio-stage', 'Period', '.')).toBe(false);
    expect(await taken(page, 'audio-stage', 'Comma', ',')).toBe(false);
    expect(await taken(page, 'audio-stage', 'KeyF', 'f')).toBe(false);
    expect((await stageState(app)).stage).toBe(false);
    expect(await timeMs(page)).toBe(a0);
  } finally {
    await app.close();
  }
});

test('the ⌘/ sheet from an audio names its group 오디오 and has no frame or full-screen line but has 붙이기 (its sentence now); the one from a video has them', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const items = await importPaths(page, [fixture('lecture-60s.mp4'), fixture('lecture-60s.mp3')]);
    const labels = async (group: string) => {
      const sheet = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'app.shortcuts'));
      await expect(sheet.locator('section[aria-label="앱"]')).toBeVisible();
      const groupRows = sheet.locator(`section[aria-label="${group}"] .sr-label`);
      const rows = await groupRows.allTextContents();
      const appRows = await sheet.locator('section[aria-label="앱"] .sr-label').allTextContents();
      const titles = await sheet.locator('section').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      await closeSheet(sheet, 'Escape');
      return { rows, appRows, titles };
    };
    await openById(page, items.find((i) => i.type === 'video')!.id);
    await videoReady(page);
    const video = await labels('동영상');
    expect(video.rows).toEqual(expect.arrayContaining(['한 프레임 뒤로 / 앞으로', '전체 화면 / 끝내기']));
    expect(video.titles).not.toContain('오디오');
    await closeReaderTab(page);

    await openById(page, items.find((i) => i.type === 'audio')!.id);
    await videoReady(page);
    const audio = await labels('오디오');
    expect(audio.titles).toContain('오디오');
    expect(audio.titles).not.toContain('동영상');
    expect(audio.rows).toEqual(expect.arrayContaining(['재생/일시정지', '자막 켜기/끄기', '찾기', '붙이기']));
    expect(audio.rows.filter((r) => /프레임|전체 화면/.test(r))).toEqual([]);
    // The panel and sidebar lines stand in 앱, after 사이드바 보기/가리기 (cut B′), and not in 오디오.
    const side = audio.appRows.findIndex((r) => r.includes('사이드바'));
    expect(side).toBeGreaterThanOrEqual(0);
    expect(audio.appRows.slice(side + 1, side + 3)).toEqual(['정보 / 튜터 보기', '대본 / 시간\u00a0메모 / 세션 보기']);
    expect(audio.rows.filter((r) => /튜터|세션/.test(r))).toEqual([]);
  } finally {
    await app.close();
  }
});

test('an unplayable audio: the notice alone on the stage, no controls, and the sidebar says there is no transcript', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    // An MPEG frame header sniffs as MP3; the bytes after it are noise, so the engine cannot play it.
    const broken = testInfo.outputPath('broken.mp3');
    writeFileSync(broken, Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), randomBytes(4096)]));
    const [item] = await importPaths(page, [broken]);
    expect(item!.type).toBe('audio');
    await openById(page, item!.id);
    await expect(page.getByTestId('audio-error')).toBeVisible();
    await expect(page.getByTestId('audio-error')).toContainText('이 오디오는 재생할 수 없습니다');
    await expect(page.getByTestId('reader-sidebar-empty')).toHaveText('표시할 대본이 없습니다');
    // The sidebar's glyph is the audio's own (volume-off), as the notice's tile is.
    await expect(page.getByTestId('reader-sidebar-empty').locator('svg.lucide-volume-off')).toHaveCount(1);
    await expect(page.getByTestId('video-controls')).toHaveCount(0);
    await expect(page.getByTestId('video-toolbar')).toHaveCount(0);
    expect((await videoState(page))?.status).toBe('unplayable');
  } finally {
    await app.close();
  }
});

test('the place is remembered: 18 s in, a restart opens at the same place', async ({}, testInfo) => {
  const [lib, ud] = dirs(testInfo);
  let { app, page } = await launch(lib, ud);
  try {
    await openMp3(page, app);
    // 30 % of the 60 s scrubber is 18 s.
    const box = (await page.getByTestId('video-scrubber').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height / 2);
    await expect.poll(async () => Math.abs((await timeMs(page)) - 18_000)).toBeLessThanOrEqual(500);
    const at = await timeMs(page);
    // The seek is saved at once; the library list's progress shows it reached main before the app goes.
    await expect
      .poll(async () => page.evaluate(async (id) => { const r = await window.learn.library.list(); return r.ok ? (r.data.find((i) => i.id === id)?.progress ?? null) : null; }, (await probe(page)).itemId))
      .toBeCloseTo(at / 60_000, 2);
    await app.close();

    ({ app, page } = await launch(lib, ud));
    await videoReady(page); // the session reopens the reader tab
    expect((await probe(page)).media).toBe('audio');
    await expect.poll(async () => Math.abs((await timeMs(page)) - at)).toBeLessThanOrEqual(500);
  } finally {
    await app.close().catch(() => {});
  }
});

test('the column does not move on open: with subtitles the slot is there from the first drawn frame (tile and title at one place), without them the tile stands lower', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [withTrack] = await importPaths(page, [fixture('lecture-60s.mp3')]);
    const [plain] = await importPaths(page, [fixture('tone-5s.wav')]);
    // The subtitles are attached the owner's way, then the tab is closed: the next open starts from the saved state.
    await openById(page, withTrack!.id);
    await videoReady(page);
    await stubOpenDialog(app, [fixture('lecture-60s.ko.srt')]);
    await runPalette(page, app, '자막', 'video.addSubtitles');
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(true);
    await closeReaderTab(page);

    /** Every distinct top the tile has had on screen, from the click on, one sample per drawn frame. */
    const watch = () =>
      page.evaluate(() => {
        const w = window as unknown as { __tops: number[]; __stop: boolean };
        w.__tops = [];
        w.__stop = false;
        const tick = () => {
          const el = document.querySelector('[data-testid="audio-tile"]');
          if (el) {
            const top = Math.round(el.getBoundingClientRect().top);
            if (w.__tops[w.__tops.length - 1] !== top) w.__tops.push(top);
          }
          if (!w.__stop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    const tops = () => page.evaluate(() => { (window as unknown as { __stop: boolean }).__stop = true; return (window as unknown as { __tops: number[] }).__tops; });

    await watch();
    await openById(page, withTrack!.id);
    await expect(page.getByTestId('audio-tile')).toBeVisible();
    await videoReady(page);
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(true); // the tracks and the saved place are settled
    await expect(page.getByTestId('audio-line')).toBeVisible();
    const settled = Math.round((await page.getByTestId('audio-tile').boundingBox())!.y);
    expect(await tops(), 'the tile never stood anywhere but its final place').toEqual([settled]);
    await closeReaderTab(page);

    // Positive control: an item without subtitles has no slot, so its tile stands lower (the column is shorter), and it too stays put.
    await watch();
    await openById(page, plain!.id);
    await videoReady(page);
    await expect(page.getByTestId('audio-line')).toHaveCount(0);
    const bare = Math.round((await page.getByTestId('audio-tile').boundingBox())!.y);
    expect(bare).toBeGreaterThan(settled);
    expect(await tops()).toEqual([bare]);
  } finally {
    await app.close();
  }
});

test('⌘F in the audio reader goes to the transcript search; with no subtitles the command is off', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [item] = await importPaths(page, [fixture('lecture-60s.mp3')]);
    await openById(page, item!.id);
    await videoReady(page);
    await expect.poll(() => menuItemEnabled(app, 'library.find')).toBe(false); // no track yet
    await stubOpenDialog(app, [fixture('lecture-60s.ko.srt')]);
    await runPalette(page, app, '자막', 'video.addSubtitles');
    await expect.poll(async () => (await probe(page)).captionsOn).toBe(true);
    await expect.poll(() => menuItemEnabled(app, 'library.find')).toBe(true);
    await page.getByTestId('audio-stage').focus();
    await runMenuCommand(app, 'library.find');
    await expect(page.getByTestId('transcript-search').getByRole('searchbox')).toBeFocused();
  } finally {
    await app.close();
  }
});

test('the audio in the library: the audio-lines glyph and 오디오 in its row, between 동영상 and 이미지 when sorted by kind, its length and subtitles in the item panel (read from an audio element), and the same glyph in the sidebar\'s sessions', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const items = await importPaths(page, [fixture('sample.pdf'), fixture('sample-h264-aac.mp4'), fixture('lecture-60s.mp3'), fixture('alpha.webp')]);
    const audio = items.find((i) => i.type === 'audio')!;
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: audio.id, paths: [fixture('lecture-60s.ko.srt')] });
    expect(attached.ok && attached.data.added.length).toBe(1);
    const row = rowByTitle(page, audio.title);
    await expect(row).toBeVisible();
    await expect(row.locator('svg.lucide-audio-lines')).toHaveCount(1);
    await expect(row.locator('[data-col="type"]')).toHaveText('오디오');
    // The kind column's first press sorts A to Z: PDF, 동영상, 오디오, 이미지.
    await page.locator('[data-testid="column-header"][data-col="type"]').click();
    await expect
      .poll(() => page.locator('[data-testid="item-row"]').evaluateAll((els) => els.sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index'))).map((e) => e.getAttribute('data-title'))))
      .toEqual(['sample', 'sample-h264-aac', 'lecture-60s', 'alpha']);

    await page.evaluate(() => void ((window as unknown as { __learnProbes: unknown[] }).__learnProbes = []));
    await showItemPanel(app, page);
    await selectRows(page, [audio.title]);
    const head = page.getByTestId('inspector-head');
    await expect(head).toContainText('오디오');
    await expect(head).toContainText('1:00');
    await expect(head.locator('svg.lucide-audio-lines')).toHaveCount(1);
    // The length came from the file as an audio (never a video element): the probe's kind says which.
    expect(await page.evaluate(() => (window as unknown as { __learnProbes: Array<{ kind: string }> }).__learnProbes.map((p) => p.kind))).toEqual(['audio']);
    // Spec 3.5: the same length is a read-only row of 정보, before 추가일.
    const duration = page.locator('[data-testid="info-row"][data-field="duration"]');
    await expect(duration).toContainText('길이');
    await expect(duration).toContainText('1:00');
    await expect(page.getByTestId('info-section').locator('[data-testid="info-row"]').first()).toHaveAttribute('data-field', 'duration');
    // A video's panel has it too (M8a's gap), and a PDF's does not.
    await selectRows(page, ['sample-h264-aac']);
    await expect(duration).toContainText('0:');
    await selectRows(page, ['sample']);
    await expect(page.getByTestId('inspector-head').locator('h2')).toHaveText('sample');
    await expect(duration).toHaveCount(0);
    await selectRows(page, [audio.title]);
    const subtitles = page.locator('[data-testid="file-row"][data-field="subtitles"]');
    await expect(subtitles).toContainText('자막');
    await expect(subtitles).toContainText('한국어');

    await seedSessions(app, { itemId: audio.id, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, questions: ['이 녹음은 무엇입니까'] });
    const line = page.getByTestId('library-sessions').locator('[data-testid="session-group"]', { hasText: audio.title }).getByTestId('session-item-line');
    await expect(line).toBeVisible();
    await expect(line.locator('svg.lucide-audio-lines')).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('the audio stage still draws its column when the subtitle list cannot be read: the tile and the title, no place for a line', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [item] = await importPaths(page, [fixture('tone-5s.wav')]);
    // The channel answers nothing from here on: the page's read of the list fails, as a main that could not read the table would.
    await app.evaluate(({ ipcMain }) => ipcMain.removeHandler('subtitles:list'));
    await openById(page, item!.id);
    await videoReady(page);
    await expect(page.getByTestId('audio-title')).toHaveText(item!.title);
    await expect(page.getByTestId('audio-tile')).toBeVisible();
    await expect(page.getByTestId('audio-line')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the 길이 row holds its place while the file is read: the 태그 section stands at one top from the selection until the length is known', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [item] = await importPaths(page, [fixture('lecture-60s.mp3')]);
    await showItemPanel(app, page);
    // A frame-by-frame sampler: every frame notes the section's top and whether the row has its value yet.
    await page.evaluate(() => {
      const w = window as unknown as { __tops: Set<number>; __pending: number; __filled: number; __stop: boolean };
      w.__tops = new Set();
      w.__pending = 0;
      w.__filled = 0;
      w.__stop = false;
      const tick = () => {
        const tags = document.querySelector('[data-testid="tags-section"]');
        const row = document.querySelector('[data-testid="info-row"][data-field="duration"]');
        if (tags) w.__tops.add(Math.round(tags.getBoundingClientRect().top));
        if (tags && row) {
          if ((row.querySelector('dd')?.textContent ?? '').trim() === '') w.__pending += 1;
          else w.__filled += 1;
        }
        if (!w.__stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await selectRows(page, [item!.title]);
    const duration = page.locator('[data-testid="info-row"][data-field="duration"]');
    await expect(duration).toContainText('1:00');
    const seen = () => page.evaluate(() => { const w = window as unknown as { __tops: Set<number>; __pending: number; __filled: number }; return { tops: [...w.__tops], pending: w.__pending, filled: w.__filled }; });
    // The frame after the fill is sampled too: the tops are read once the sampler has seen the filled row on two frames.
    await expect.poll(async () => (await seen()).filled).toBeGreaterThanOrEqual(2);
    const first = await seen();
    // The row was drawn empty first (the sampler saw the waiting state), and nothing below it moved.
    expect(first.pending).toBeGreaterThan(0);
    expect(first.tops).toHaveLength(1);
    // The control: a real 24 px move is seen by the same sampler.
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '24px';
      document.querySelector('[data-testid="info-section"]')!.append(spacer);
    });
    await expect.poll(async () => (await seen()).tops.length).toBe(2);
    await page.evaluate(() => void ((window as unknown as { __stop: boolean }).__stop = true));
  } finally {
    await app.close();
  }
});

test('a video the engine cannot read ends with no 길이 row, where a readable recording has one', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    const [ok, bad] = await importPaths(page, [fixture('lecture-60s.mp3'), fixture('sample-mpeg4part2.mp4')]);
    await showItemPanel(app, page);
    const duration = page.locator('[data-testid="info-row"][data-field="duration"]');
    await selectRows(page, [ok!.title]);
    await expect(duration).toContainText('1:00'); // the control: the row is there when the read gives a length
    await page.evaluate(() => void ((window as unknown as { __learnProbes: unknown[] }).__learnProbes = []));
    await selectRows(page, [bad!.title]);
    await expect(page.getByTestId('inspector-head').locator('h2')).toHaveText(bad!.title);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __learnProbes: unknown[] }).__learnProbes.length)).toBe(1);
    // The panel has drawn the selected item's info (the probe has started, not ended): its rows are there, then the length row is not.
    await expect(page.getByTestId('info-section')).toBeVisible();
    await expect(page.getByTestId('info-section').getByText('추가일', { exact: true })).toBeVisible();
    await expect(duration).toHaveCount(0);
    await expect(page.getByTestId('inspector-kind')).toHaveText('동영상');
  } finally {
    await app.close();
  }
});

test('axe on the audio\'s states: playing with its line, paused, the text off, no subtitles, the unplayable notice, the 자막 and 속도 menus, the ⌘/ sheet, the library row and its panel, in both themes', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), { colorScheme: null });
  try {
    const item = await openMp3(page, app);
    const stage = page.getByTestId('audio-stage');
    const setTheme = async (theme: 'light' | 'dark') => {
      await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    };
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(theme);
      await stage.focus();
      await page.keyboard.press('k');
      await expect.poll(() => paused(page)).toBe(false);
      await expect(page.getByTestId('audio-line')).not.toHaveText('');
      await expectNoSeriousA11y(page, `audio playing with its line (${theme})`);
      await page.keyboard.press('k');
      await expect.poll(() => paused(page)).toBe(true);
      await expectNoSeriousA11y(page, `audio paused (${theme})`);
      await page.keyboard.press('c');
      await expect.poll(async () => (await probe(page)).captionsOn).toBe(false);
      await expectNoSeriousA11y(page, `audio with the text off (${theme})`);
      await page.keyboard.press('c');
      await expect.poll(async () => (await probe(page)).captionsOn).toBe(true);
      await page.getByTestId('subtitles-menu').click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectNoSeriousA11y(page, `the 자막 menu of an audio (${theme})`);
      await page.keyboard.press('Escape');
      await page.getByTestId('video-speed').click();
      await expect(page.getByRole('menu', { name: '재생 속도' })).toBeVisible();
      await expectNoSeriousA11y(page, `the 속도 menu of an audio (${theme})`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
    const sheet = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'app.shortcuts'));
    await expect(sheet.locator('section[aria-label="오디오"]')).toBeVisible();
    await expectNoSeriousA11y(sheet, 'the ⌘/ sheet from an audio');
    await closeSheet(sheet, 'Escape');
    await closeReaderTab(page);

    // No subtitles, and a file the player cannot decode.
    const [bare] = await importPaths(page, [fixture('tone-5s.wav')]);
    await openById(page, bare!.id);
    await videoReady(page);
    await expect(page.getByTestId('video-captions')).toHaveAttribute('aria-disabled', 'true');
    await expectNoSeriousA11y(page, 'an audio with no subtitles');
    await closeReaderTab(page);
    const broken = testInfo.outputPath('broken.mp3');
    writeFileSync(broken, Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), randomBytes(4096)]));
    const [bad] = await importPaths(page, [broken]);
    await openById(page, bad!.id);
    await expect(page.getByTestId('audio-error')).toBeVisible();
    await expectNoSeriousA11y(page, 'the notice for an audio that cannot be played');
    await closeReaderTab(page);

    // The library: the audio's row and its item panel (length, 자막 line).
    await showItemPanel(app, page);
    await selectRows(page, [item.title]);
    await expect(page.getByTestId('inspector-head')).toContainText('오디오');
    await expect(page.locator('[data-testid="file-row"][data-field="subtitles"]')).toBeVisible();
    await expectNoSeriousA11y(page, 'the library with an audio row and its item panel');
  } finally {
    await app.close();
  }
});
