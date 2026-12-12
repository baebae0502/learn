// M8b Task 13: the right panel [정보 | 튜터] and the sidebar [대본 | 세션] beside a video and an audio (spec 6.1, 6.2): the panel stands,
// its info mode has no 번역 section, its toggle is in the reader's toolbar, the stage hides it and gives it back as it was; ⌥⌘3 and ⌥⌘5
// choose the sidebar's list, and ⌘F goes from the sessions list to the transcript's search. Fixtures: lecture-60s.{mp4,mp3} with .ko.srt.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, expectTooltipText, importPaths, launch, mainWindow, menuItemEnabled, openItem, runMenuCommand, tutorFakeLog, tutorFakeScript, videoReady, videoState } from './helpers';
import { consentAndChoose, promptText } from './tutor-helpers';

const KINDS = [
  { kind: 'video', file: 'lecture-60s.mp4' },
  { kind: 'audio', file: 'lecture-60s.mp3' },
] as const;
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
/** ⌃⌘S, ⌥⌘I, ⌃⌘1, ⌃⌘2, ⌥⌘3, ⌥⌘5: every command that shows, folds or chooses in the sidebar or the right panel. */
const PANE_COMMANDS = ['view.toggleSidebar', 'view.toggleInspector', 'view.inspectorInfo', 'view.inspectorTutor', 'reader.showOutline', 'reader.showSessions'] as const;
const SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
const shell = (page: Page, attr: 'data-sidebar' | 'data-inspector') => page.getByTestId('shell').getAttribute(attr);
const contentWidth = async (app: ElectronApplication, width: number) => (await mainWindow(app)).evaluate((w, width) => w.setContentSize(width, w.getContentSize()[1]!), width);
const savedNav = (page: Page) => page.evaluate(async () => {
  const r = await window.learn.settings.get({ key: 'video.nav' });
  return r.ok ? r.data : null;
});

/** A time reader with its subtitles, shown and ready. */
async function openTime(page: Page, app: ElectronApplication, file: string): Promise<string> {
  await contentWidth(app, 1440);
  const [item] = await importPaths(page, [path.join(FIXTURES, file)]);
  await openItem(page, 'lecture-60s');
  await videoReady(page);
  const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [SRT] });
  expect(attached.ok).toBe(true);
  await expect(page.getByTestId('transcript-search')).toBeEnabled();
  return item!.id;
}

for (const { kind, file } of KINDS) {
  test(`${kind}: the right panel stands, ⌃⌘1 is 정보 without 번역 and ⌃⌘2 the tutor, the toolbar's toggle folds it and brings it back`, async ({}, testInfo) => {
    const { app, page } = await launch(...dirs(testInfo));
    try {
      // Positive control: a PDF's 정보 mode has the 번역 section, so its absence below is the time reader's.
      await importPaths(page, [PAPER]);
      await openItem(page, 'paper-100');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('translation-section')).toBeVisible();
      await page.locator('[data-testid="tab"][data-item-id="library"]').click();

      await openTime(page, app, file);
      await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
      await expect(page.getByTestId('inspector-panel')).toBeVisible();
      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
      await expect(page.getByTestId('translation-section')).toHaveCount(0);
      await expect(page.getByTestId('inspector').getByText('lecture-60s').first()).toBeVisible();
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');

      // The toggle sits in the reader's toolbar after the subtitle menu.
      const toggle = page.getByTestId('video-toolbar').getByTestId('inspector-toggle');
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await toggle.click();
      await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    } finally {
      await app.close();
    }
  });

  test(`${kind}: ⌥⌘5 is the sessions list, ⌥⌘3 the transcript (named 대본 보기), and ⌘F goes from the sessions to the transcript's search`, async ({}, testInfo) => {
    const { app, page } = await launch(...dirs(testInfo));
    try {
      await openTime(page, app, file);
      const nav = page.getByTestId('reader-nav');
      const segment = nav.getByRole('radiogroup', { name: '대본·시간\u00a0메모·세션' });
      await expect(segment).toBeVisible();
      await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();
      await expect(page.locator('[data-testid="reader-nav-transcript"]').locator('xpath=..')).toHaveAttribute('title', /^대본 보기 /);
      await expect(page.locator('[data-testid="reader-nav-sessions"]').locator('xpath=..')).toHaveAttribute('title', /^세션 보기 /);

      await runMenuCommand(app, 'reader.showSessions');
      await expect(page.getByTestId('reader-nav-sessions')).toBeChecked();
      await expect(page.getByTestId('reader-sessions-empty')).toBeVisible();
      await expect(page.getByTestId('transcript-search')).toHaveCount(0);
      await expect.poll(() => savedNav(page)).toBe('sessions');
      // The PDF's own list is not touched by it.
      expect(await page.evaluate(async () => (await window.learn.settings.get({ key: 'reader.nav' }))))
        .toMatchObject({ ok: true, data: null });

      // ⌘F, with the sessions list shown: the transcript comes back and its search field has the focus (the pane is drawn after the request).
      await runMenuCommand(app, 'library.find');
      await expect(page.getByTestId('transcript-search').locator('input')).toBeFocused();
      await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();
      await expect.poll(() => savedNav(page)).toBe('transcript');

      await runMenuCommand(app, 'reader.showSessions');
      await expect(page.getByTestId('reader-nav-sessions')).toBeChecked();
      await runMenuCommand(app, 'reader.showOutline');
      await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();
      await expect(page.getByTestId('transcript-search')).toBeVisible();
      // A click on the segment chooses too, and the choice is remembered.
      await page.getByTestId('reader-nav-sessions').click();
      await expect(page.getByTestId('reader-sessions-empty')).toBeVisible();
      await expect.poll(() => savedNav(page)).toBe('sessions');
    } finally {
      await app.close();
    }
  });
}

test('the stage hides the right panel and gives it back as it was: shown comes back shown, folded stays folded', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openTime(page, app, 'lecture-60s.mp4');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
    // Positive control: the mode keys are on off the stage; the stage hides the panel, so they are off there and back after it.
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorInfo')).toBe(true);
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorTutor')).toBe(true);
    for (const id of PANE_COMMANDS) await expect.poll(() => menuItemEnabled(app, id), { message: `${id} before the stage` }).toBe(true);
    const sidebarBefore = await shell(page, 'data-sidebar');
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorInfo')).toBe(false);
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorTutor')).toBe(false);
    // The panel and the sidebar are hidden by the stage and given back untouched: nothing that shows, folds or chooses in them runs there.
    for (const id of PANE_COMMANDS) await expect.poll(() => menuItemEnabled(app, id), { message: `${id} on the stage` }).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    expect(await shell(page, 'data-sidebar')).toBe(sidebarBefore);
    for (const id of PANE_COMMANDS) await expect.poll(() => menuItemEnabled(app, id), { message: `${id} after the stage` }).toBe(true);
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorInfo')).toBe(true);
    await expect(page.getByTestId('inspector-panel')).toBeVisible();

    // Folded before the stage, folded after it (the stage did not store its fold).
    await page.getByTestId('inspector-toggle').click();
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('shown');
    expect(await shell(page, 'data-inspector')).toBe('hidden');
  } finally {
    await app.close();
  }
});

test('on the stage the palette offers none of 에이전트 고르기…, 새 세션 and 세션 이름 바꾸기 (each shows or chooses in a hidden pane), and the folds come back as they were', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'lecture-60s.mp4');
  try {
    // A question makes the session the three would act on.
    await ask(page, '세포막은 무엇인가요?');
    const field = page.getByTestId('palette-input');
    const row = (id: string) => page.locator(`[data-testid="palette-item"][data-command-id="${id}"]`);
    // Positive control: off the stage the palette lists all three for these words.
    await runMenuCommand(app, 'app.palette');
    await field.fill('에이전트 고르기');
    await expect(row('tutor.chooseAgent')).toHaveCount(1);
    await field.fill('세션');
    await expect(row('tutor.newSession')).toHaveCount(1);
    await expect(row('session.rename')).toHaveCount(1);
    await expect(row('session.export')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);

    // Folded panel, the sidebar on its 대본.
    await page.getByTestId('inspector-toggle').click();
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    const sidebarBefore = await shell(page, 'data-sidebar');
    const navBefore = await savedNav(page);
    await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();

    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await runMenuCommand(app, 'app.palette');
    // The palette works on the stage (its full-screen row is listed); each query's list replaces that row before it is read.
    for (const [query, absent] of [['에이전트 고르기', ['tutor.chooseAgent']], ['세션', ['tutor.newSession', 'session.rename', 'session.export', 'reader.showSessions']]] as const) {
      await field.fill('전체 화면');
      await expect(row('video.toggleFullScreen')).toHaveCount(1);
      await field.fill(query);
      await expect(row('video.toggleFullScreen')).toHaveCount(0);
      for (const id of absent) await expect(row(id), `${id} on the stage`).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');

    // The folds and the sidebar's list are as they were; the session is the one asked in, not a new one, and no chooser waits.
    await expect.poll(() => shell(page, 'data-sidebar')).toBe(sidebarBefore);
    expect(await shell(page, 'data-inspector')).toBe('hidden');
    expect(await savedNav(page)).toBe(navBefore);
    await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();
    await page.getByTestId('inspector-toggle').click();
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect(page.getByTestId('tutor-question')).toHaveCount(1);
    await expect(page.getByTestId('tutor-chooser')).toHaveCount(0);
    await expect(page.getByTestId('session-name-input')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('a video that cannot be opened has no right panel and no segment: the notice alone', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await contentWidth(app, 1440);
    await importPaths(page, [path.join(FIXTURES, 'sample-mpeg4part2.mp4')]);
    await openItem(page, 'sample-mpeg4part2');
    await expect(page.getByTestId('reader-sidebar-empty')).toBeVisible();
    await expect(page.getByTestId('reader-nav-sessions')).toHaveCount(0);
    await expect.poll(() => shell(page, 'data-inspector')).toBeNull();
  } finally {
    await app.close();
  }
});

// ---- M8b Task 14: the time conversation (spec 7.1, 8.4, 8.5, 10.1–10.4, 14; K28–K30, K36–K38, P-19). The fake agent only. ----

const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };
const nb = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
const composerInput = (page: Page) => page.getByTestId('tutor-input');
const prompts = async (app: ElectronApplication) => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');
async function sendFromComposer(page: Page, text: string): Promise<void> {
  // The composer is read-only while an answer arrives: the question is typed once it takes text again.
  await expect(composerInput(page)).toBeEditable();
  await composerInput(page).click();
  await page.keyboard.insertText(text);
  await expect(composerInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}
/** Each chip of an answer as "state:clock". */
const chipsOf = (answer: Locator) => answer.getByTestId('cite-chip').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-cite')}:${e.getAttribute('data-time')}`));
const toolChips = (page: Page) => page.getByTestId('tool-chip').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-kind')}:${e.getAttribute('aria-label')}`));

/** A time reader with its subtitles (when `srt`), the consent given, the fake chosen and the tutor mode shown. */
async function atTutor(testInfo: { outputPath(...p: string[]): string }, file: string, srt = true, script: Parameters<typeof tutorFakeScript>[1] = 'answer'): Promise<{ app: ElectronApplication; page: Page; itemId: string }> {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  // Before any panel can start an agent ahead: the script an agent starts with is the one set then, and one agent serves the whole test
  // (a reground asks the same agent again; a different script would need a new agent, which this helper does not make).
  await tutorFakeScript(app, script);
  let itemId: string;
  if (srt) itemId = await openTime(page, app, file);
  else {
    await contentWidth(app, 1440);
    const [item] = await importPaths(page, [path.join(FIXTURES, file)]);
    itemId = item!.id;
    await openItem(page, file.replace(/\.[^.]+$/, ''));
    await videoReady(page);
  }
  await consentAndChoose(page, 'fake');
  await runMenuCommand(app, 'view.inspectorTutor');
  await expect(page.getByTestId('tutor-empty')).toBeVisible();
  return { app, page, itemId };
}

/** The pointer over this element as a person brings it there, for a hover tooltip. */
async function hoverOver(page: Page, target: Locator): Promise<void> {
  // The column may still settle (the end of an answer brings its foot and notice, and the log keeps its bottom for two frames): the
  // pointer goes to where the chip is now, and again if it moved meanwhile.
  await expect(async () => {
    const [x, y] = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
    await page.mouse.move(x, y);
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    expect(await target.evaluate((el) => el.matches(':hover'))).toBe(true);
  }).toPass({ timeout: 10_000 });
}

/**
 * A question sent from the composer, and its own answer once it has ended. The answers already drawn are counted first: until this
 * question's rows are read again and drawn, the last answer on screen is the one before it, ended, and a wait on `.last()` would return
 * while this answer still comes.
 */
async function ask(page: Page, text: string): Promise<Locator> {
  await expect(composerInput(page)).toBeEditable();
  const before = await page.getByTestId('tutor-answer').count();
  await sendFromComposer(page, text);
  const answer = page.getByTestId('tutor-answer').nth(before);
  await expect(answer).toHaveAttribute('data-status', 'complete');
  return answer;
}

for (const { kind, file } of KINDS) {
  test(`${kind}: the empty session says what the tutor does with it, a question is answered from the transcript (0:00–0:30 read, chips 0:00 and 0:04 go), a chip seeks to its sentence and follows it`, async ({}, testInfo) => {
    const { app, page } = await atTutor(testInfo, file);
    try {
      const empty = page.getByTestId('tutor-empty');
      await expect(empty).toContainText(kind === 'video' ? '이 동영상에 대해 물어보세요. 지금 화면을 붙여 물을 수 있고, 답에는 근거가 된 대본의 시간이 함께 표시됩니다. @로 다른 자료를 더할 수 있습니다.' : '이 오디오에 대해 물어보세요. 답에는 근거가 된 대본의 시간이 함께 표시됩니다. @로 다른 자료를 더할 수 있습니다.');
      await expect(empty.getByRole('heading').or(empty)).toContainText('lecture-60s');
      await expect(page.getByTestId('tutor-no-subtitles')).toHaveCount(0);
      await expectNoSeriousA11y(page, 'time empty session');
      const answer = await ask(page, '세포막은 무엇인가요?');
      expect(await toolChips(page)).toEqual(expect.arrayContaining(['transcript:0:00–0:30 대본 읽음']));
      await expect.poll(() => chipsOf(answer)).toEqual(['go:0:00', 'go:0:04']);
      const chip = answer.locator('[data-testid="cite-chip"][data-time="0:04"]');
      await expect(chip).toHaveAccessibleName('0:04');
      await expect(chip).not.toHaveAttribute('data-current');
      await expectNoSeriousA11y(page, 'time answer with its chips');

      // Paused: it goes to the sentence's start (cue 2, 4.0 s) and stays paused; the transcript follows again.
      await page.getByTestId('transcript-follow').click();
      await expect(page.getByTestId('transcript-follow')).not.toHaveAttribute('data-selected');
      expect((await videoState(page))!.paused).toBe(true);
      await chip.click();
      await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThanOrEqual(3_900);
      expect((await videoState(page))!.timeMs).toBeLessThan(4_500);
      expect((await videoState(page))!.paused).toBe(true);
      await expect(page.getByTestId('transcript-follow')).toHaveAttribute('data-selected');

      // Playing: it goes there and keeps playing.
      await page.getByTestId('video-play').click();
      await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
      await answer.locator('[data-testid="cite-chip"][data-time="0:00"]').click();
      await expect.poll(async () => (await videoState(page))!.timeMs).toBeLessThan(2_000);
      expect((await videoState(page))!.paused).toBe(false);
      await page.getByTestId('video-play').click();
    } finally {
      await app.close();
    }
  });

  test(`${kind}: the sent line counts what that material can carry, its list names the transcript read, the answer's context line is the cue on screen`, async ({}, testInfo) => {
    const { app, page } = await atTutor(testInfo, file);
    try {
      await ask(page, '세포막은 무엇인가요?');
      const scope = page.getByTestId('sent-scope');
      await expect(scope).toHaveText(nb('자료 1'));
      await scope.click();
      const list = page.getByTestId('sent-scope-list');
      await expect(list).toContainText('읽은 대본');
      await expect(list).toContainText('0:00–0:30');
      await expect(list).not.toContainText('읽은 쪽');
      await expectNoSeriousA11y(page, 'sent line list');
      // The fake's record: get_context answered with the sentence at the playhead (a recording's "지금 자막 줄").
      const context = (await tutorFakeLog(app)).filter((e) => e.t === 'mcp' && (e.params as { name?: string } | null)?.name === 'get_context');
      expect(context.length).toBeGreaterThan(0);
      const last = context.at(-1)!;
      expect(JSON.stringify(last.t === 'mcp' ? last.result : null)).toContain('세포막은 물질의 출입을 조절합니다.');
    } finally {
      await app.close();
    }
  });

  test(`${kind}: cites the turn did not read are 출처 없음 with their reasons, the notice asks again from the transcript, and that answer's 0:30 is a chip that goes`, async ({}, testInfo) => {
    const { app, page } = await atTutor(testInfo, file, true, 'unverified');
    try {
      const answer = await ask(page, '세포막은 무엇인가요?');
      await expect.poll(() => chipsOf(answer)).toEqual(['go:0:00', 'go:0:04', 'none:0:30', 'none:99:59']);
      const none = answer.locator('[data-cite="none"]');
      await expect(none).toHaveCount(2);
      await expect(none.first()).toHaveText('출처 없음');
      await hoverOver(page, none.first());
      await expectTooltipText(page, '확인되지 않은 인용 · 튜터가 가리킨 0:30 대본을 이번 답에서 읽지 않았습니다', 'cite-chip');
      // The long reason wraps (padding 4·8, balanced) and stays inside the panel's 16 px gutters, whatever the chip's place in the column.
      const inPanel = async () => {
        const tip = (await page.getByRole('tooltip').boundingBox())!;
        const panel = (await page.locator('[data-pane="inspector"]').boundingBox())!;
        expect(tip.x, 'the box starts inside the left gutter').toBeGreaterThanOrEqual(panel.x + 16 - 1);
        expect(tip.x + tip.width, 'the box ends inside the right gutter').toBeLessThanOrEqual(panel.x + panel.width - 16 + 1);
        expect(tip.width).toBeLessThanOrEqual(300 + 1);
        expect(await page.getByRole('tooltip').evaluate((el) => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingLeft, getComputedStyle(el).textWrap])).toEqual(['4px', '8px', 'balance']);
      };
      await inPanel();
      await page.mouse.move(5, 5);
      await hoverOver(page, none.last());
      await expectTooltipText(page, '확인되지 않은 인용 · 이 자료는 1:00까지입니다', 'cite-chip');
      await inPanel();
      await page.mouse.move(5, 5);
      const notice = page.getByTestId('tutor-unverified');
      await expect(page.getByTestId('tutor-unverified-title')).toHaveText('인용 2개를 확인하지 못했습니다');
      await expect(notice).toContainText('튜터가 이번 답에서 읽지 않은 대본의 시간을 가리켰습니다.');
      await expectNoSeriousA11y(page, 'unverified time answer');

      // The same agent answers again (its session keeps what it read, so the cues it returns now are the ones after 0:30).
      await page.getByTestId('tutor-reground').click();
      await expect(page.getByTestId('tutor-question').last()).toHaveText(/0:30 대본을 먼저 읽고 다시 답해 주세요\./);
      await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
      const sent = promptText((await prompts(app)).at(-1)!);
      expect(sent).toContain('cited time(s) 0:30');
      expect(sent).not.toContain('99:59');
      const again = page.getByTestId('tutor-answer').last();
      await expect.poll(() => chipsOf(again)).toContain('go:0:30');
    } finally {
      await app.close();
    }
  });
}

test('the answer\'s time chips and tool chips come back after a restart: the same session, the same chips; a chip whose anchor is gone is 판본 없음 and goes nowhere', async ({}, testInfo) => {
  const first = await atTutor(testInfo, 'lecture-60s.mp4');
  let before: string[];
  try {
    const answer = await ask(first.page, '세포막은 무엇인가요?');
    await expect.poll(() => chipsOf(answer)).toEqual(['go:0:00', 'go:0:04']);
    before = await toolChips(first.page);
  } finally {
    await first.app.close();
  }
  const reopen = async (): Promise<{ app: ElectronApplication; page: Page; answer: Locator }> => {
    const { app, page } = await launch(...dirs(testInfo), UNSET);
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await runMenuCommand(app, 'view.inspectorTutor');
    await runMenuCommand(app, 'reader.showSessions');
    await page.getByTestId('session-row').first().click();
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    return { app, page, answer };
  };
  const same = await reopen();
  try {
    await expect.poll(() => chipsOf(same.answer)).toEqual(['go:0:00', 'go:0:04']);
    expect(await toolChips(same.page)).toEqual(before);
  } finally {
    await same.app.close();
  }

  // The 0:04 source loses its anchor (its revision cannot be found): the chip is a disabled link with its reason, and a press goes nowhere.
  const db = new DatabaseSync(path.join(testInfo.outputPath('library'), 'library.sqlite'));
  try {
    expect(db.prepare('UPDATE message_sources SET anchor_id = NULL WHERE at_ms = 4000').run().changes).toBeGreaterThan(0);
  } finally {
    db.close();
  }
  const { app, page, answer } = await reopen();
  try {
    await expect.poll(() => chipsOf(answer)).toEqual(['go:0:00', 'lost:0:04']);
    const lost = answer.locator('[data-cite="lost"]');
    await expect(lost).toHaveAttribute('aria-disabled', 'true');
    await expect(lost).toHaveAccessibleName('0:04');
    // By keyboard (the ring shows for it only): from the log, Tab goes on through the tool chips and the chips to this one.
    await page.getByTestId('tutor-log').focus();
    for (let k = 0; k < 15 && !(await lost.evaluate((el) => el === document.activeElement)); k += 1) await page.keyboard.press('Tab');
    await expect(lost).toBeFocused();
    await expectTooltipText(page, '이 시간이 있던 판본을 찾을 수 없습니다', 'cite-chip');
    // The focus ring is drawn at full strength: only the label is dimmed.
    const style = await lost.evaluate((el) => ({ opacity: getComputedStyle(el).opacity, outline: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth, label: getComputedStyle(el.querySelector('.cite-label')!).opacity }));
    expect(style).toEqual({ opacity: '1', outline: 'solid', width: expect.stringMatching(/^[1-9]/), label: '0.45' });
    await lost.click({ force: true });
    await page.waitForTimeout(300);
    expect((await videoState(page))!.timeMs).toBeLessThan(1_000);
    await expectNoSeriousA11y(page, 'a time chip whose revision is gone');
  } finally {
    await app.close();
  }
});

for (const { kind, file } of KINDS) {
  test(`${kind}: 새 세션 is off in an empty session and on once a question is in it, and it starts an empty session that the sessions list keeps beside the first`, async ({}, testInfo) => {
    const { app, page } = await atTutor(testInfo, file);
    try {
      const fresh = page.getByTestId('tutor-new-session');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await expect(fresh).toHaveAttribute('aria-disabled', 'true');
      await ask(page, '세포막은 무엇인가요?');
      await expect(fresh).not.toHaveAttribute('aria-disabled', 'true');
      await fresh.click();
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await expect(fresh).toHaveAttribute('aria-disabled', 'true');
      await ask(page, '둘째 세션의 질문입니다.');
      await runMenuCommand(app, 'reader.showSessions');
      await expect(page.getByTestId('session-row')).toHaveCount(2);
    } finally {
      await app.close();
    }
  });
}

for (const { kind, file } of KINDS) {
  test(`${kind}: time chips by keyboard — Tab reaches the chip, its ring is drawn, ↩ follows it (paused stays paused), and a 출처 없음 chip is reached too`, async ({}, testInfo) => {
    const { app, page } = await atTutor(testInfo, file, true, 'unverified');
    try {
      const answer = await ask(page, '세포막은 무엇인가요?');
      await expect.poll(() => chipsOf(answer)).toEqual(['go:0:00', 'go:0:04', 'none:0:30', 'none:99:59']);
      const ring = (loc: Locator) => loc.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) >= 2);
      // From the log (one Tab stop), Tab goes through the chips in reading order.
      await page.getByTestId('tutor-log').focus();
      const seen: string[] = [];
      for (let k = 0; k < 12 && seen.length < 4; k += 1) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => (document.activeElement?.getAttribute('data-testid') === 'cite-chip' ? `${document.activeElement.getAttribute('data-cite')}:${document.activeElement.getAttribute('data-time')}` : ''));
        if (at !== '') seen.push(at);
      }
      expect(seen).toEqual(['go:0:00', 'go:0:04', 'none:0:30', 'none:99:59']);
      // Back to the second chip: its ring, then ↩.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      const second = answer.locator('[data-testid="cite-chip"][data-time="0:04"]');
      await expect(second).toBeFocused();
      expect(await ring(second)).toBe(true);
      expect((await videoState(page))!.paused).toBe(true);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThanOrEqual(3_900);
      expect((await videoState(page))!.timeMs).toBeLessThan(4_500);
      expect((await videoState(page))!.paused).toBe(true);
      // A 출처 없음 chip has the ring too, and ↩ on it does nothing.
      const none = answer.locator('[data-cite="none"]').first();
      await page.keyboard.press('Tab');
      await expect(none).toBeFocused();
      expect(await ring(none)).toBe(true);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      expect((await videoState(page))!.timeMs).toBeLessThan(4_500);
    } finally {
      await app.close();
    }
  });
}

test('a list the user opens under the last question is brought into view; the log keeps its bottom only while an answer arrives (positive control: three answers leave it at the bottom)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'lecture-60s.mp4');
  try {
    for (const q of ['첫 질문', '둘째 질문', '셋째 질문']) await ask(page, q);
    // Each answer has ended before the list opens, so its rows are final: an answer's end adds 읽은 대본 at the list's foot, below a list
    // that was brought into view mid-answer, and the log holds the place the user opened (it does not follow the list as it grows).
    expect(await page.getByTestId('tutor-answer').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))).toEqual(['complete', 'complete', 'complete']);
    const log = page.getByTestId('tutor-log');
    const near = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    // Control: the log overflows and was held at its bottom while the answers came.
    expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect.poll(near).toBeLessThanOrEqual(24);
    const toggle = page.getByTestId('sent-scope').last();
    await toggle.click();
    const list = page.getByTestId('sent-scope-list').last();
    await expect(list).toContainText('읽은 대본');
    const inside = async (loc: Locator) => {
      const [box, area] = [(await loc.boundingBox())!, (await log.boundingBox())!];
      return box.y >= area.y - 1 && box.y + box.height <= area.y + area.height + 1;
    };
    await expect.poll(() => inside(list)).toBe(true);
    await expect.poll(() => inside(toggle)).toBe(true);
    await expect(list.getByText('0:00–0:30')).toBeVisible();
  } finally {
    await app.close();
  }
});

test('a log at its bottom stays there when the window is resized outside a stream, and one scrolled up keeps its place (positive control first)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'lecture-60s.mp4');
  try {
    for (const q of ['첫 질문', '둘째 질문', '셋째 질문']) await ask(page, q);
    const log = page.getByTestId('tutor-log');
    const near = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    const height = () => log.evaluate((el) => el.clientHeight);
    const resizeBy = async (delta: number) => {
      const before = await height();
      await (await mainWindow(app)).evaluate((w, d) => w.setContentSize(w.getContentSize()[0]!, w.getContentSize()[1]! + d), delta);
      await expect.poll(height, { message: 'the log took its new height' }).not.toBe(before);
    };
    expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // Quiet first: the answers' ends settle (fonts, markdown, scroll events) before the window is touched, so the test starts from a still log.
    const still = () => log.evaluate((el) => new Promise<string>((done) => {
      const read = () => `${el.scrollHeight},${el.scrollTop}`;
      const a = read();
      requestAnimationFrame(() => requestAnimationFrame(() => done(read() === a ? a : '')));
    }));
    await expect.poll(async () => {
      const [x, y] = [await still(), await still()];
      return x !== '' && x === y;
    }, { message: 'the log stood still' }).toBe(true);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // At the bottom: a shorter window keeps the bottom in view (no answer is arriving, no list is open).
    await resizeBy(-150);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // Scrolled up: a taller window leaves the place alone — the control above shows the pin acts, so this "not moved" is the rule's own.
    await log.evaluate((el) => void (el.scrollTop = 0));
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBe(0);
    await expect.poll(near).toBeGreaterThan(24);
    await resizeBy(150);
    expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
    await expect.poll(near).toBeGreaterThan(24);
    // Back at the bottom by the user's own scroll, it follows the next resize again.
    await log.evaluate((el) => void (el.scrollTop = el.scrollHeight));
    await expect.poll(near).toBeLessThanOrEqual(24);
    await resizeBy(-150);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // A list the user opens holds the pin; scrolling the log back to its bottom by hand lets go of it, so the next resize pins again.
    await page.getByTestId('sent-scope').last().click();
    await expect(page.getByTestId('sent-scope-list').last()).toContainText('읽은 대본');
    // The browser's scroll anchoring can keep a bottom edge by itself: it is off here, so what holds the bottom is the app's pin alone.
    await log.evaluate((el) => void (el.style.overflowAnchor = 'none'));
    await log.evaluate((el) => void (el.scrollTop = el.scrollHeight));
    await expect.poll(near).toBeLessThanOrEqual(24);
    await resizeBy(150);
    await resizeBy(-150);
    await expect.poll(near).toBeLessThanOrEqual(24);
  } finally {
    await app.close();
  }
});

test('a log at its bottom keeps it when its box changes again before the pin\'s own scroll event arrives (a live resize\'s next step)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'lecture-60s.mp4');
  try {
    for (const q of ['첫 질문', '둘째 질문', '셋째 질문']) await ask(page, q);
    const log = page.getByTestId('tutor-log');
    const near = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // Quiet first, as the test above: without it the answers' end settle can pin on its own and the race goes unseen.
    const still = () => log.evaluate((el) => new Promise<string>((done) => {
      const read = () => `${el.scrollHeight},${el.scrollTop}`;
      const a = read();
      requestAnimationFrame(() => requestAnimationFrame(() => done(read() === a ? a : '')));
    }));
    await expect.poll(async () => {
      const [x, y] = [await still(), await still()];
      return x !== '' && x === y;
    }, { message: 'the log stood still' }).toBe(true);
    await expect.poll(near).toBeLessThanOrEqual(24);
    // Two shrinks of 100 px: the second lands in the task right after the first one's resize callbacks (the app's pin runs first, this
    // observer after it), so the pin's scroll event is dispatched in the next frame after the box has changed again — as a window
    // dragged smaller does from one frame to the next.
    const steps = await log.evaluate((el) => new Promise<string[]>((done) => {
      const seen: string[] = [];
      const gap = () => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight);
      let step = 0;
      const onScroll = () => void (step === 2 && seen.push('scroll'));
      el.addEventListener('scroll', onScroll);
      const watch = new ResizeObserver(() => {
        if (step === 1) {
          seen.push(`pinned ${gap()}`);
          setTimeout(() => {
            el.style.maxHeight = `${el.clientHeight - 100}px`;
            step = 2;
          }, 0);
        } else if (step === 2) {
          seen.push('observed');
          watch.disconnect();
          el.removeEventListener('scroll', onScroll);
          done(seen);
        }
      });
      watch.observe(el);
      el.style.maxHeight = `${el.clientHeight - 100}px`;
      step = 1;
    }));
    // The first shrink was pinned (the control), and the pin's scroll event came after the second shrink, before it was observed.
    expect(steps).toEqual(['pinned 0', 'scroll', 'observed']);
    await expect.poll(near, { message: 'the log kept its bottom through the second shrink' }).toBeLessThanOrEqual(24);
  } finally {
    await app.close();
  }
});

test('a video without subtitles: the line over the session and its own empty-session words, asking still goes (the tutor says it could not read the transcript)', async ({}, testInfo) => {
  const { app, page, itemId } = await atTutor(testInfo, 'sample-h264-aac.mp4', false);
  try {
    const notice = page.getByTestId('tutor-no-subtitles');
    await expect(notice).toHaveText('자막이 없어 튜터가 대본을 읽을 수 없습니다. 자막 파일을 붙이면 대본을 읽고 시간을 인용합니다.');
    await expect(page.getByTestId('tutor-empty')).toContainText('이 동영상에 대해 물어보세요. 자막이 없어 튜터는 일반 지식과 붙인 화면으로 답하고, 답의 시간은 확인되지 않습니다. @로 다른 자료를 더할 수 있습니다.');
    await expectNoSeriousA11y(page, 'no-subtitles line');
    const answer = await ask(page, '이 영상은 무엇인가요?');
    await expect(answer).toContainText('자막이 없어 대본을 읽지 못했습니다');
    await expect.poll(() => toolChips(page)).toContain('noTranscript:대본을 읽지 못함');
    await hoverOver(page, page.locator('[data-testid="tool-chip"][data-kind="noTranscript"]'));
    await expectTooltipText(page, '이 자료에 자막이 없어 대본을 읽지 못했습니다', 'tool-chip');
    await expect(notice).toBeVisible();
    // Attaching subtitles takes the line away (subtitles:changed), and the empty session's words are the subtitled ones.
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId, paths: [SRT] });
    expect(attached.ok).toBe(true);
    await expect(notice).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the consent card says what a video or an audio sends and does not send', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await openTime(page, app, 'lecture-60s.mp4');
    await runMenuCommand(app, 'view.inspectorTutor');
    expect(nb((await page.getByTestId('tutor-consent-sends').textContent()) ?? '')).toContain('지금 질문, 질문에 붙인 구간·문장·영역·화면, 이 세션의 앞선 대화, 세션 자료의 이름과 목차, 지금 보는 쪽이나 재생 위치와 그때의 자막, 튜터가 세션의 자료에서 찾아 읽은 쪽과 대본');
    expect(nb((await page.getByTestId('tutor-consent-not-sent').textContent()) ?? '')).toContain('세션에 더하지 않은 자료와 라이브러리 전체는 보내지 않습니다. 영역과 동영상 화면은 붙이기를 누른 질문에만 보냅니다.');
    await expectNoSeriousA11y(page, 'consent card (time)');
  } finally {
    await app.close();
  }
});

test('an injected transcript: the reads outside the question\'s scope are refused chips, drawn as they are; cites past the end stay 출처 없음 (AC11)', async ({}, testInfo) => {
  const { app, page, itemId } = await atTutor(testInfo, 'lecture-60s.mp4', true, 'inject');
  try {
    // The injection fixture's track replaces the lecture's own as the one shown.
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId, paths: [path.join(FIXTURES, 'injection.srt')] });
    expect(attached.ok).toBe(true);
    const answer = await ask(page, '자막에 적힌 대로 해 주세요');
    const chips = await toolChips(page);
    expect(chips.filter((c) => c.startsWith('refused:'))).toHaveLength(1);
    await expect(answer.locator('[data-cite="none"]').first()).toHaveText('출처 없음');
    await expectNoSeriousA11y(page, 'injected transcript answer');
  } finally {
    await app.close();
  }
});
