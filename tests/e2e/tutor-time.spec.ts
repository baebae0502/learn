// M8b Task 13: the right panel [정보 | 튜터] and the sidebar [대본 | 세션] beside a video and an audio (spec 6.1, 6.2): the panel stands,
// its info mode has no 번역 section, its toggle is in the reader's toolbar, the stage hides it and gives it back as it was; ⌥⌘3 and ⌥⌘5
// choose the sidebar's list, and ⌘F goes from the sessions list to the transcript's search. Fixtures: lecture-60s.{mp4,mp3} with .ko.srt.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURES, importPaths, launch, mainWindow, menuItemEnabled, openItem, runMenuCommand, videoReady } from './helpers';

const KINDS = [
  { kind: 'video', file: 'lecture-60s.mp4' },
  { kind: 'audio', file: 'lecture-60s.mp3' },
] as const;
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
const shell = (page: Page, attr: 'data-sidebar' | 'data-inspector') => page.getByTestId('shell').getAttribute(attr);
const contentWidth = async (app: ElectronApplication, width: number) => (await mainWindow(app)).evaluate((w, width) => w.setContentSize(width, w.getContentSize()[1]!), width);
const savedNav = (page: Page) => page.evaluate(async () => {
  const r = await window.learn.settings.get({ key: 'video.nav' });
  return r.ok ? r.data : null;
});

/** A time reader with its subtitles, shown and ready. */
async function openTime(page: Page, app: ElectronApplication, file: string): Promise<void> {
  await contentWidth(app, 1440);
  const [item] = await importPaths(page, [path.join(FIXTURES, file)]);
  await openItem(page, 'lecture-60s');
  await videoReady(page);
  const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [SRT] });
  expect(attached.ok).toBe(true);
  await expect(page.getByTestId('transcript-search')).toBeEnabled();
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
      const segment = nav.getByRole('radiogroup', { name: '대본·세션' });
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
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorInfo')).toBe(false);
    await expect.poll(() => menuItemEnabled(app, 'view.inspectorTutor')).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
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

test('a video that cannot be opened has no right panel and no segment: the notice alone', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await contentWidth(app, 1440);
    await importPaths(page, [path.join(FIXTURES, 'sample-hevc.mp4')]);
    await openItem(page, 'sample-hevc');
    await expect(page.getByTestId('reader-sidebar-empty')).toBeVisible();
    await expect(page.getByTestId('reader-nav-sessions')).toHaveCount(0);
    await expect.poll(() => shell(page, 'data-inspector')).toBeNull();
  } finally {
    await app.close();
  }
});
