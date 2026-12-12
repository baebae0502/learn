// T1a Task 15: the reader's right panel is 정보 or 튜터 (spec 8.1, 8.10): its mode and each mode's width, ⌥⌘I and its names, the
// narrow windows (the tutor narrows to 320 before it folds, the pane shown last wins) and the toolbar's smallest width.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, displayRoom, dragAlong, hoverLikeUser, importPaths, ipcCalls, launch, mainWindow, menuSnapshot, openItem, readerToolbarMin, runMenuCommand, seedMetadata, textExtraction, textIdle, tutorFakeScript, windowReach, type MenuNode } from './helpers';
import { READER_100, askViaApi, consentAndChoose, holdAnswerAtText, turnEnded } from './tutor-helpers';

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const SAMPLE = path.join(FIXTURES, 'sample.pdf');
const MP4 = path.join(FIXTURES, 'sample-h264-aac.mp4');
/** The default of the reader's right panel is 튜터: these specs launch with no setting seeded (helpers.launch seeds 정보 for the others). */
const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };
/** The PDF bar's second rungs (reader.css): the reader width from which each part stands. The page chevrons go last, below the Mac's default reader (464). */
/** 보기 is its icon only between the chevrons' rung and its own: under 460 the chevrons have gone and the word fits again. */
const viewWordAt = (reader: number) => reader >= RUNG.viewWord || reader < RUNG.pageTurns;
const RUNG = { count: 570, caret: 520, viewWord: 500, pageTurns: 460 } as const;

const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
const contentWidth = async (app: ElectronApplication, width: number) => (await mainWindow(app)).evaluate((w, width) => w.setContentSize(width, w.getContentSize()[1]!), width);
const zoom = async (app: ElectronApplication, f: number) => (await mainWindow(app)).evaluate((w, f) => w.webContents.setZoomFactor(f), f);
/**
 * What scrolls on screen, and which of those are wider than their box (scroll or cut sideways): the page, and every box shown in the
 * window that scrolls on either axis (`examined`, by test id or class). Three scroll sideways by design and are left out: a code block in
 * an answer, the reader tabs' strip (design-spec 2.4, M7b: it scrolls in its own area) and a text area, which wraps; an inert (folded)
 * pane is not on screen.
 */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const offenders: string[] = [];
    const examined: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) offenders.push(`the page ${document.documentElement.scrollWidth} > ${innerWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="shell"] *')) {
      if (el.closest('[inert], pre, [data-testid="tab-scroll"]') !== null || el instanceof HTMLTextAreaElement || el.clientWidth === 0) continue;
      const cs = getComputedStyle(el);
      if (![cs.overflowX, cs.overflowY].some((o) => o === 'auto' || o === 'scroll')) continue;
      const name = el.getAttribute('data-testid') ?? el.className;
      examined.push(name);
      if (el.scrollWidth > el.clientWidth + 1) offenders.push(`${name} ${el.scrollWidth} > ${el.clientWidth}`);
    }
    return { offenders, examined };
  });
/** Nothing sideways (polled: a fold settles over a frame or two), having looked at the scrollers named. */
async function expectNothingSideways(page: Page, scrollers: readonly string[]): Promise<void> {
  await expect.poll(async () => (await sideways(page)).offenders).toEqual([]);
  expect((await sideways(page)).examined).toEqual(expect.arrayContaining([...scrollers]));
}
const shell = (page: Page, attr: 'data-sidebar' | 'data-inspector') => page.getByTestId('shell').getAttribute(attr);
/**
 * A screen narrower than `need` (the 1024 px macOS runner fits the window to it) has the sidebar folded first, so the right panel's own
 * widths fit beside the reader's 440; a 1440 window keeps it.
 */
async function roomFor(app: ElectronApplication, page: Page, need: number): Promise<void> {
  if ((await page.evaluate(() => innerWidth)) >= need) return;
  await runMenuCommand(app, 'view.toggleSidebar');
  await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
}
const slotWidth = async (page: Page) => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0);
const readerWidth = async (page: Page) => Math.round((await page.getByTestId('content').boundingBox())?.width ?? 0);
const modeOf = (page: Page) => page.getByTestId('inspector').getAttribute('data-mode');
const flatten = (nodes: readonly MenuNode[]): MenuNode[] => nodes.flatMap((n) => [n, ...flatten(n.submenu ?? [])]);
const menuLabel = async (app: ElectronApplication, id: string) => flatten(await menuSnapshot(app)).find((n) => n.id === id)?.label;
const storedPanes = (page: Page) => page.evaluate(async () => {
  const r = await window.learn.settings.get({ key: 'layout.panes' });
  return r.ok ? (r.data as Record<string, number> | null) : null;
});

/** A paper opened in the reader with its pages drawn. */
async function openPaper(page: Page): Promise<void> {
  await importPaths(page, [PAPER]);
  await openItem(page, 'paper-100');
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
}

test('a first reader opens on 튜터 with the consent card; ⌃⌘1 shows 정보 and the reader is 60 wider; the choice is remembered', async ({}, testInfo) => {
  let { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await openPaper(page);
    await roomFor(app, page, 240 + 380 + 440);
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    const tabs = page.getByRole('tablist', { name: '오른쪽 패널' });
    await expect(tabs.getByRole('tab', { name: '튜터' })).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.getByRole('tab', { name: '정보' })).toHaveAttribute('aria-selected', 'false');
    await expect(tabs.getByRole('tab', { name: '정보' })).toHaveAttribute('title', /^정보 /);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    await expect(page.getByTestId('translation-section')).toHaveCount(0);
    expect(await slotWidth(page)).toBe(380);
    const tutorReader = await readerWidth(page);

    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
    await expect(page.getByTestId('translation-section')).toBeVisible();
    await expect(tabs.getByRole('tab', { name: '정보' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => slotWidth(page)).toBe(320);
    await expect.poll(() => readerWidth(page)).toBe(tutorReader + 60);
    // The same menu item the other way, and back: the choice goes with the item that was run last.
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    await expect.poll(() => readerWidth(page)).toBe(tutorReader);
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('translation-section')).toBeVisible();
    await expect.poll(async () => (await page.evaluate(() => window.learn.settings.get({ key: 'reader.inspectorMode' }))) as { ok: true; data: string }).toMatchObject({ data: 'info' });
    await app.close();

    ({ app, page } = await launch(...dirs(testInfo), UNSET));
    // The reader tab comes back with the window: waited for, not looked for once.
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info'); // remembered
    await expect(page.getByTestId('translation-section')).toBeVisible();
  } finally {
    await app.close();
  }
});

test('the segment is a tablist with one tab stop: a click and the arrow keys choose, and the library has none', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await importPaths(page, [PAPER]);
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info'); // the library's panel is there ...
    await expect(page.getByTestId('inspector-modes')).toHaveCount(0); // ... with the info panel alone (J1)
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    const info = page.getByRole('tab', { name: '정보' });
    const tutor = page.getByRole('tab', { name: '튜터' });
    await expect(tutor).toHaveAttribute('tabindex', '0');
    await expect(info).toHaveAttribute('tabindex', '-1');
    await info.click();
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
    await expect(info).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    await expect(tutor).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
    await page.keyboard.press('End');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    // F6 lands on the selected tab (the other is reached with the arrows).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('F6');
      if (await page.evaluate(() => document.activeElement?.closest('[data-pane]')?.getAttribute('data-pane') === 'inspector')) break;
    }
    await expect(tutor).toBeFocused();
  } finally {
    await app.close();
  }
});

test('each mode keeps its own width, which a restart keeps too', async ({}, testInfo) => {
  let { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    // Within the display: a restart on macOS fits the window into the work area, so a 1440 window on the 1024 px runner comes back
    // 1024 wide with the sidebar shown, where a 360 info panel folds by the rule (240 + 360 + 440 > 1024).
    await contentWidth(app, Math.min(1440, (await displayRoom(app)).width));
    await openPaper(page);
    // The widest the steps below drag the tutor to (440) beside the sidebar and a 440 reader.
    await roomFor(app, page, 240 + 440 + 440);
    const drag = async (by: number) => {
      const box = (await page.getByRole('separator', { name: '오른쪽 패널' }).boundingBox())!;
      const x = box.x + box.width / 2;
      await dragAlong(page, x, x - by, box.y + box.height / 2);
    };
    expect(await slotWidth(page)).toBe(380);
    await drag(60);
    await expect.poll(() => slotWidth(page)).toBeGreaterThanOrEqual(436);
    const tutorWide = await slotWidth(page);
    expect(tutorWide).toBeLessThanOrEqual(444);
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect.poll(() => slotWidth(page)).toBe(320); // the info panel's own
    await drag(40);
    await expect.poll(() => slotWidth(page)).toBeGreaterThanOrEqual(356);
    const infoWide = await slotWidth(page);
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect.poll(() => slotWidth(page)).toBe(tutorWide); // the tutor's own, as it was left
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect.poll(() => slotWidth(page)).toBe(infoWide);
    await expect.poll(async () => (await storedPanes(page)) ?? {}).toMatchObject({ 'inspector.info': infoWide, 'inspector.tutor': tutorWide });
    await app.close();

    ({ app, page } = await launch(...dirs(testInfo), UNSET));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect.poll(() => slotWidth(page)).toBe(infoWide); // 정보 was the mode at quit
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect.poll(() => slotWidth(page)).toBe(tutorWide);
  } finally {
    await app.close();
  }
});

test('⌥⌘I folds the one slot of both modes, and the menu names what it does', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await openPaper(page);
    const toggle = page.getByTestId('inspector-toggle');
    await expect(toggle).toHaveAccessibleName('오른쪽 패널 가리기');
    await expect.poll(() => menuLabel(app, 'view.toggleInspector')).toBe('오른쪽 패널 가리기');
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect(toggle).toHaveAccessibleName('오른쪽 패널 보기');
    await expect.poll(() => menuLabel(app, 'view.toggleInspector')).toBe('오른쪽 패널 보기');
    // A mode picked while the slot is folded opens it, in that mode.
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect(page.getByTestId('translation-section')).toBeVisible();
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    // ⌃⌘2 puts the focus in the tutor's panel, at its first control (F6's place).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-pane]')?.getAttribute('data-pane') ?? null)).toBe('inspector');
    // The sidebar and the slot name their states apart.
    await expect.poll(() => menuLabel(app, 'view.inspectorTutor')).toBe('튜터 보기');
  } finally {
    await app.close();
  }
});

test('in a narrow window the tutor narrows to 320 before it folds, then the sidebar folds; the pane shown last wins; the chosen width comes back', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    // A 1024 screen cannot hold a window wider than itself: each step that needs more than the screen has is left out there.
    const screenWidth = await page.evaluate(() => screen.availWidth);
    const fits = (w: number) => w <= screenWidth;
    const size = async (w: number) => {
      await contentWidth(app, w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
    };
    await size(Math.min(1100, screenWidth));
    await openPaper(page);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    if (fits(1100)) {
      await size(1100);
      await expect.poll(() => slotWidth(page)).toBe(380);
    }
    if (fits(1060)) {
      await size(1060); // 240 + 380 + 440: the tutor is whole, the reader 440
      await expect.poll(() => slotWidth(page)).toBe(380);
      await expect.poll(() => readerWidth(page)).toBe(440);
    }
    if (fits(1030)) {
      await size(1030);
      await expect.poll(() => slotWidth(page)).toBe(350);
      await expect.poll(() => readerWidth(page)).toBe(440);
    }
    await size(1000); // 240 + 320 + 440: the narrowest the tutor goes
    await expect.poll(() => slotWidth(page)).toBe(320);
    await expect.poll(() => readerWidth(page)).toBe(440);
    expect(await shell(page, 'data-sidebar')).toBe('shown');
    await expectNoSeriousA11y(page, 'tutor narrowed to 320 in a 1000 window');
    await size(999);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    expect(await shell(page, 'data-sidebar')).toBe('shown');
    await expectNoSeriousA11y(page, 'tutor folded in a 999 window');

    await size(960); // the smallest window: the slot is folded and the reader has 720
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect.poll(() => readerWidth(page)).toBe(720);
    // Shown on demand, it pushes the sidebar away (nothing is stored): the tutor whole, the reader 580.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    await expect.poll(() => slotWidth(page)).toBe(380);
    await expect.poll(() => readerWidth(page)).toBe(580);
    await expectNoSeriousA11y(page, 'tutor shown on demand in a 960 window, the sidebar folded');
    // The sidebar brought back later folds the tutor: the pane shown last wins.
    await runMenuCommand(app, 'view.toggleSidebar');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('shown');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    // And the tutor again, later, takes the sidebar once more.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    // Nothing was stored by all that, and a wide window gives everything back.
    await size(Math.min(1300, screenWidth));
    if (fits(1300)) {
      await expect.poll(() => shell(page, 'data-sidebar')).toBe('shown');
      await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
      await expect.poll(() => slotWidth(page)).toBe(380);
    }
    const panes = (await storedPanes(page)) ?? {};
    expect(panes['sidebarCollapsed'] ?? 0).toBe(0);
    expect(panes['inspectorCollapsed'] ?? 0).toBe(0);
    expect(panes['inspector.tutor'] ?? 380).toBe(380);

    // 정보 mode is M4 as it was: it never narrows, it folds at once below 1000 (240 + 320 + 440).
    await runMenuCommand(app, 'view.inspectorInfo');
    await size(1000);
    await expect.poll(() => slotWidth(page)).toBe(320);
    await size(999);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
  } finally {
    await app.close();
  }
});

test('나중에 is for the run: every PDF tab shows the off state, and 튜터 켜기… brings the card back in every tab (R21)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1280);
    await importPaths(page, [PAPER, SAMPLE]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-consent')).toBeVisible(); // positive control: a tab starts on the card
    await page.getByTestId('tutor-consent-later').click();
    await expect(page.getByTestId('tutor-off')).toBeVisible();
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await expect(page.getByTestId('library-table')).toBeVisible();
    await expect(page.getByTestId('inspector-modes')).toHaveCount(0);
    await expect(page.getByTestId('tutor-panel')).toHaveCount(0);
    expect((await ipcCalls(app))['tutor:view'] ?? 0).toBe(0);
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-off')).toBeVisible(); // a second tab: the run's choice, not the card again
    await expect(page.getByTestId('tutor-consent')).toHaveCount(0);
    await page.getByTestId('tutor-turn-on').click();
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    await page.locator('[data-testid="tab"]:not([data-item-id="library"])').first().click();
    await expect(page.getByTestId('tutor-consent')).toBeVisible(); // and in the first tab too
  } finally {
    await app.close();
  }
});

test('a tutor shown on demand pushes the sidebar away beside a PDF and beside a video alike (960)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 960);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    await importPaths(page, [PAPER, MP4]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    await expect.poll(() => menuLabel(app, 'view.toggleSidebar')).toBe('사이드바 보기');
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await openItem(page, 'sample-h264-aac');
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    await expect.poll(() => page.locator('[data-testid="tab"][aria-selected="true"]').getAttribute('data-item-id')).not.toBe('library');
    await expect(page.getByTestId('video-toolbar')).toBeVisible();
    // A video tab has the right panel since M8b: the slot is one state for every reader, so the tutor shown on demand stays shown beside the
    // video and pushes the sidebar away there as well.
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    await expect.poll(() => menuLabel(app, 'view.toggleSidebar')).toBe('사이드바 보기');
    // Back on the PDF tab the tutor is still shown on demand and pushes the sidebar again.
    await page.locator('[data-testid="tab"]:has-text("paper-100")').click();
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
  } finally {
    await app.close();
  }
});

test('200 % zoom: the tutor folds, then the sidebar, and nothing scrolls sideways; shown on demand it fits; 100 % gives them back, nothing stored', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    // The widest the screen gives (1440 on Linux; macOS keeps the window 1440 wide while the app runs, and fits it to the display only at a restart): 200 % halves what it got.
    await contentWidth(app, 1440);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(Math.min(1440, (await windowReach(app)).width));
    const w0 = await page.evaluate(() => innerWidth);
    const [paper] = await importPaths(page, [PAPER]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'fake');
    const asked = await askViaApi(page, { itemId: paper!.id, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: { ...READER_100, pageIndex: 40 } });
    if ('busyWith' in asked) throw new Error('the question waited for another answer');
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    await expect(page.getByTestId('tutor-answer').getByTestId('cite-chip')).toHaveText(['41쪽 ¶1', '42쪽']);
    expect(await shell(page, 'data-inspector')).toBe('shown'); // the positive control for the folds below
    expect(await shell(page, 'data-sidebar')).toBe('shown');
    const slot0 = await slotWidth(page);
    const sidebar0 = Math.round((await page.locator('#sidebar').boundingBox())!.width);

    await zoom(app, 2);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(Math.round(w0 / 2));
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    await expectNothingSideways(page, ['pdf-scroll']);
    await expectNoSeriousA11y(page, 'the reader at 200 %, the tutor and the sidebar folded');

    // ⌥⌘I: the tutor shown on demand at 200 % is whole and its conversation scrolls only up and down.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect(page.getByTestId('tutor-answer').getByTestId('cite-chip')).toHaveText(['41쪽 ¶1', '42쪽']);
    expect(await shell(page, 'data-sidebar')).toBe('hidden');
    await expectNothingSideways(page, ['pdf-scroll', 'tutor-log']);
    await expectNoSeriousA11y(page, 'the tutor shown on demand at 200 %');

    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await zoom(app, 1);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w0);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('shown');
    await expect.poll(() => slotWidth(page)).toBe(slot0);
    await expect.poll(async () => Math.round((await page.locator('#sidebar').boundingBox())!.width)).toBe(sidebar0);
    const panes = (await storedPanes(page)) ?? {};
    expect(panes['sidebarCollapsed'] ?? 0).toBe(0);
    expect(panes['inspectorCollapsed'] ?? 0).toBe(0);
  } finally {
    await app.close();
  }
});

test('the reader toolbar\'s smallest width, at 13, 14 and 15 pt (what READER_CONTENT_MIN must hold)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await openPaper(page);
    const measured = await readerToolbarMin(page);
    console.log('[measure] reader-toolbar-min', JSON.stringify(measured));
    testInfo.annotations.push({ type: 'measure', description: `reader-toolbar-min ${JSON.stringify(measured)}` });
    for (const m of measured) {
      expect(m.withoutCount, `${m.pt} pt, without the page count`).toBeGreaterThan(300);
      expect(m.withCount, `${m.pt} pt, with the page count`).toBeGreaterThanOrEqual(m.withoutCount);
    }
  } finally {
    await app.close();
  }
});

test('the PDF toolbar\'s fold (M9a spec 5.3): at 13, 14 and 15 pt and 1440, 1024, 1000 and 960 wide nothing overflows, the group is the five buttons where the reader has the room and 필기 ▾ where it has not, and the folded bar at the narrowest reader needs no more than 440', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await openPaper(page);
    const fit = () =>
      page.getByTestId('reader-toolbar').evaluate((bar) => ({
        client: bar.clientWidth,
        scroll: bar.scrollWidth,
        over: Math.max(...[...bar.children].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.getBoundingClientRect().right)) - bar.getBoundingClientRect().right,
        step: bar.querySelector('[data-testid="annot-folded"]') ? 1 : 0,
        pageTurns: getComputedStyle(bar.querySelector('.page-turns')!).display !== 'none',
        count: getComputedStyle(bar.querySelector('.page-count-slot')!).display !== 'none',
        caret: getComputedStyle(bar.querySelector('[data-testid="pdf-zoom-menu"]')!).display !== 'none',
        viewWord: bar.querySelector<HTMLElement>('[data-testid="pdf-view-menu"] .btn-label-clip')!.getBoundingClientRect().width > 0,
      }));
    const seen: Array<{ pt: number; width: number; reader: number; step: number; scroll: number }> = [];
    for (const pt of [13, 14, 15] as const) {
      expect(await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt)).toMatchObject({ ok: true });
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      for (const width of [1440, 1024, 1000, 960] as const) {
        await contentWidth(app, width);
        // A screen narrower than the window (the 1024 runner) fits it down: the widths below are what the window got.
        const got = await page.evaluate(() => innerWidth);
        const expectedStep = width === 1440 ? 0 : 1;
        if (got !== width) continue;
        await expect.poll(async () => (await fit()).step, { message: `${pt} pt at ${width}: the step` }).toBe(expectedStep);
        await expect.poll(async () => (await fit()).scroll - (await fit()).client, { message: `${pt} pt at ${width}: the bar fits its reader` }).toBeLessThanOrEqual(0);
        const f = await fit();
        expect(f.over, `${pt} pt at ${width}: no part past the bar's end`).toBeLessThanOrEqual(0.5);
        const reader = await readerWidth(page);
        // The rungs as the reader narrows (reader.css, M9a spec 5.3): the count under 570, the zoom caret under 520, 보기's word under 500, the page chevrons under 460.
        expect(f.count, `${pt} pt at ${width}: page count`).toBe(reader >= RUNG.count);
        expect(f.caret, `${pt} pt at ${width}: zoom caret`).toBe(reader >= RUNG.caret);
        expect(f.viewWord, `${pt} pt at ${width}: 보기's word`).toBe(viewWordAt(reader));
        expect(f.pageTurns, `${pt} pt at ${width}: page chevrons`).toBe(reader >= RUNG.pageTurns);
        seen.push({ pt, width, reader, step: f.step, scroll: f.scroll });
        expect((await sideways(page)).offenders, `${pt} pt at ${width}: nothing sideways`).toEqual([]);
      }
    }
    // The bar's smallest width in each step, at each text size, from the layout itself (what READER_CONTENT_MIN must hold).
    await contentWidth(app, 1000);
    await expect.poll(() => readerWidth(page)).toBe(440);
    const folded = await readerToolbarMin(page);
    // A 1024 screen cannot hold the 1440 window the whole bar needs: its measure is left out there (the folded one and the loop above stand).
    const roomFor1440 = (await page.evaluate(() => screen.availWidth)) >= 1440;
    let whole: Awaited<ReturnType<typeof readerToolbarMin>> = [];
    if (roomFor1440) {
      await contentWidth(app, 1440);
      await expect.poll(async () => (await fit()).step).toBe(0);
      whole = await readerToolbarMin(page);
    }
    console.log('[measure] pdf-toolbar-min folded', JSON.stringify(folded), 'whole', JSON.stringify(whole));
    testInfo.annotations.push({ type: 'measure', description: `pdf-toolbar-min folded ${JSON.stringify(folded)} whole ${JSON.stringify(whole)}` });
    for (const m of folded) expect(m.withoutCount, `${m.pt} pt folded, at the narrowest reader`).toBeLessThanOrEqual(440);
    for (const m of whole) expect(m.withoutCount, `${m.pt} pt with the five tools`).toBeGreaterThan(folded.find((f) => f.pt === m.pt)!.withoutCount);
    expect(seen.length).toBeGreaterThan(0);
  } finally {
    await app.close();
  }
});

test('the PDF bar\'s rungs (M9a spec 5.3, Mac midpoint 48174279360): at 13, 14 and 15 pt and every reader width from 440 to 580, on each side of each rung, nothing overflows and each part stands from its own rung — the page chevrons at the Mac\'s default reader (464: a 1024 window, the sidebar and the 정보 panel)', async ({}, testInfo) => {
  // The 정보 panel (launch's default here): the reader is the window less 240 and 320, at any width the screen leaves.
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openPaper(page);
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
    const parts = () =>
      page.getByTestId('reader-toolbar').evaluate((bar) => {
        const shown = (sel: string) => getComputedStyle(bar.querySelector(sel)!).display !== 'none';
        const drawn = [...bar.children].filter((c) => getComputedStyle(c).display !== 'none' && getComputedStyle(c).position !== 'absolute');
        const view = bar.querySelector<HTMLElement>('[data-testid="pdf-view-menu"]')!;
        return {
          reader: Math.round(bar.closest('.reader')!.getBoundingClientRect().width),
          over: bar.scrollWidth - bar.clientWidth,
          past: Math.max(...drawn.map((c) => c.getBoundingClientRect().right)) - (bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight)),
          folded: bar.querySelector('[data-testid="annot-folded"]') !== null,
          count: shown('.page-count-slot'),
          caret: shown('[data-testid="pdf-zoom-menu"]'),
          viewWord: view.querySelector('.btn-label-clip')!.getBoundingClientRect().width > 0,
          viewWidth: Math.round(view.getBoundingClientRect().width),
          viewPadLeft: parseFloat(getComputedStyle(view).paddingLeft),
          viewHeight: Math.round(view.getBoundingClientRect().height),
          viewRadius: getComputedStyle(view).borderTopLeftRadius,
          viewRing: getComputedStyle(view).outlineOffset,
          pageName: document.getElementById((document.querySelector('[data-testid="pdf-page-field"]') as HTMLInputElement).getAttribute('aria-describedby') ?? '')?.textContent ?? '',
          pageTurns: shown('.page-turns'),
        };
      });
    const readers = [440, 459, 460, 464, 499, 500, 519, 520, 569, 570, 580];
    for (const pt of [13, 14, 15] as const) {
      expect(await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt)).toMatchObject({ ok: true });
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      for (const reader of readers) {
        await contentWidth(app, 240 + 320 + reader);
        await expect.poll(async () => (await parts()).reader, { message: `${pt} pt: a reader of ${reader}` }).toBe(reader);
        await expect.poll(async () => (await parts()).over, { message: `${pt} pt at ${reader}: the bar fits` }).toBeLessThanOrEqual(0);
        const p = await parts();
        expect(p.folded, `${pt} pt at ${reader}: 필기 ▾`).toBe(true);
        expect(p.past, `${pt} pt at ${reader}: no part past the bar's padding`).toBeLessThanOrEqual(0.5);
        expect(p.count, `${pt} pt at ${reader}: page count`).toBe(reader >= RUNG.count);
        expect(p.caret, `${pt} pt at ${reader}: zoom caret`).toBe(reader >= RUNG.caret);
        expect(p.viewWord, `${pt} pt at ${reader}: 보기's word`).toBe(viewWordAt(reader));
        expect(p.pageTurns, `${pt} pt at ${reader}: page chevrons`).toBe(reader >= RUNG.pageTurns);
        // 보기 as its icon is a 28 px target that keeps its name, and says it in a tooltip.
        // The word state is the small button's (M7, the mockup's .btn.small: 8 at the word's side); the icon state is the icon button's, none.
        expect(p.viewPadLeft, `${pt} pt at ${reader}: 보기's left padding`).toBe(p.viewWord ? 8 : 0);
        // The page total stays in the page field's name while its "/ N" is cut.
        if (reader < RUNG.count) expect(p.pageName, `${pt} pt at ${reader}: the page field names the total`).toMatch(/100/);
        if (!p.viewWord) {
          expect(p.viewWidth, `${pt} pt at ${reader}: 보기's icon`).toBe(28);
          expect(p.viewHeight, `${pt} pt at ${reader}: 보기's icon is as tall as the icon buttons`).toBe(28);
          expect(p.viewRadius, `${pt} pt at ${reader}: radius-md`).toBe('6px');
          await expect(page.getByTestId('pdf-view-menu')).toHaveAccessibleName('보기');
        }
      }
    }
    // The icon's tooltip names it (its word is cut to nothing).
    await contentWidth(app, 240 + 320 + 464);
    await expect.poll(async () => (await parts()).viewWord).toBe(false);
    await hoverLikeUser(page, 'pdf-view-menu');
    await expect(page.getByRole('tooltip')).toHaveText('보기');
    // The tooltip goes with the cut: open on the icon (the pointer resting on it), the reader widens and the word is back; no tooltip is left, and none comes back.
    await contentWidth(app, 240 + 320 + 580);
    await expect.poll(async () => (await parts()).viewWord).toBe(true);
    // (The widening moves other buttons under the pointer: only 보기's own tooltip is looked for.)
    const viewTip = page.getByRole('tooltip').filter({ hasText: /^보기$/ });
    await expect(viewTip, 'the pointer is still on 보기 and its tooltip went with the cut').toHaveCount(0);
    await page.mouse.move(2, 300);
    await expect(viewTip).toHaveCount(0);
    // The same by keyboard focus: the tooltip of the focused icon goes when the word returns.
    await contentWidth(app, 240 + 320 + 464);
    await expect.poll(async () => (await parts()).viewWord).toBe(false);
    await page.getByTestId('pdf-find').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('pdf-view-menu')).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('보기');
    await contentWidth(app, 240 + 320 + 580);
    await expect.poll(async () => (await parts()).viewWord).toBe(true);
    await expect(viewTip, 'the focused 보기 shows no tooltip once its word is back').toHaveCount(0);
    await contentWidth(app, 240 + 320 + 464);
    await expect.poll(async () => (await parts()).viewWord).toBe(false);
    await page.getByTestId('pdf-view-menu').blur();
    await hoverLikeUser(page, 'pdf-view-menu');
    await expect(page.getByRole('tooltip')).toHaveText('보기');
    await contentWidth(app, 240 + 320 + 580);
    await expect.poll(async () => (await parts()).viewWord).toBe(true);
    // With its word, a tooltip would only say it again (the positive control above; the hover is given the tooltip's own delay).
    await page.mouse.move(2, 300);
    await hoverLikeUser(page, 'pdf-view-menu');
    await hoverLikeUser(page, 'pdf-view-menu');
    await page.waitForTimeout(900);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.mouse.move(2, 300);
    await contentWidth(app, 240 + 320 + 464);
    await expectNoSeriousA11y(page, 'the PDF bar at the Mac default reader (464)');
  } finally {
    await app.close();
  }
});

test('the PDF bar at a fractional reader width meets one rung or the other: over 459 px the chevrons stay and 보기 is its icon up to 499, at 459 and under the word is back (no gap between 459 and 460; tmac Re-check 1, minor 11)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openPaper(page);
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
    // The reader is made exactly `px` wide (a fractional scale does the same to a whole-pixel window): its own box, its container.
    const at = (px: number | null) =>
      page.evaluate((w) => {
        const reader = document.querySelector<HTMLElement>('.reader')!;
        reader.style.flex = w === null ? '' : 'none';
        reader.style.width = w === null ? '' : `${w}px`;
        reader.style.maxWidth = w === null ? '' : `${w}px`;
        const bar = reader.querySelector<HTMLElement>('[data-testid="reader-toolbar"]')!;
        const view = bar.querySelector<HTMLElement>('[data-testid="pdf-view-menu"]')!;
        const turns = bar.querySelector<HTMLElement>('.page-turns')!;
        return {
          width: reader.getBoundingClientRect().width,
          over: bar.scrollWidth - bar.clientWidth,
          viewWord: view.querySelector('.btn-label-clip')!.getBoundingClientRect().width > 0,
          viewWidth: Math.round(view.getBoundingClientRect().width),
          pageTurns: getComputedStyle(turns).display !== 'none',
        };
      }, px);
    for (const pt of [13, 14, 15] as const) {
      expect(await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt)).toMatchObject({ ok: true });
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      for (const w of [458.5, 459, 459.25, 459.5, 459.75, 460, 499, 499.5, 500]) {
        await at(w);
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const r = await at(w);
        expect(r.width, `${pt} pt: the reader is ${w}`).toBeCloseTo(w, 1);
        expect(r.over, `${pt} pt at ${w}: the bar fits`).toBeLessThanOrEqual(0);
        // Over 459 px the chevrons stay and 보기 is its icon, up to 499; at 459 and under the chevrons are gone and the word is back; from 499.x the word.
        expect(r.pageTurns, `${pt} pt at ${w}: the page chevrons`).toBe(w > 459);
        expect(r.viewWord, `${pt} pt at ${w}: 보기's word`).toBe(w <= 459 || w > 499);
        if (!r.viewWord) expect(r.viewWidth, `${pt} pt at ${w}: 보기's icon`).toBe(28);
      }
    }
  } finally {
    await app.close();
  }
});

test('a focused 보기 in its icon form while the PDF opens draws its wrapper\'s ring inside its 28 px box (tmac Re-check 1, minor 10)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo));
  try {
    await openPaper(page);
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
    // The wrapper's ring while the PDF opens: the trigger is soft-disabled (its wrapper draws the ring), caught the moment the wrapper stands, focused as a
    // keyboard focus would (data-force), and read at once. A second tab opens the same paper's twin through the library so the state is a fresh open.
    await contentWidth(app, 240 + 320 + 464);
    await expect.poll(() => readerWidth(page)).toBe(464);
    await runMenuCommand(app, 'tab.close');
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    await page.evaluate(() => {
      const w = window as unknown as { __ring?: string[] };
      w.__ring = [];
      const look = () => {
        const wrap = document.querySelector<HTMLElement>('.reader-toolbar .soft-disabled:has(> .view-menu-trigger)');
        const trigger = wrap?.querySelector<HTMLElement>('.view-menu-trigger');
        if (!wrap || !trigger) return;
        if (trigger.getAttribute('data-force') === 'focus') return; // setting an attribute again is a mutation again
        trigger.setAttribute('data-force', 'focus');
        const cs = getComputedStyle(wrap);
        w.__ring!.push(`${cs.outlineOffset}|${cs.outlineStyle}|${Math.round(wrap.getBoundingClientRect().width)}`);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    const seen = await page.evaluate(() => (window as unknown as { __ring: string[] }).__ring);
    // The open is quick on a fast machine: the state is read when it was caught, and a run that did not catch it says so instead of passing.
    expect(seen.length, 'the opening state was caught').toBeGreaterThan(0);
    for (const look of seen.filter((l) => l.includes('solid'))) expect(look, 'the ring is inside the 28 px box').toBe('-2px|solid|28');
  } finally {
    await app.close();
  }
});

test('the save chip does not move the fold: drawn in its 96 px slot at 1440 the bar is whole, in the folded bar it is the icon alone and the bar still needs no more than 440 at 13, 14 and 15 pt (M9a T15 carry)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await contentWidth(app, 1440);
    await openPaper(page);
    type Hook = { getState(): { load(id: string): Promise<void>; act(id: string, ops: unknown[], o: { when: 'now'; undo: boolean }): void } };
    const item = (await page.evaluate(async () => { const r = await window.learn.library.list(); return r.ok ? r.data.find((i) => i.title === 'paper-100')! : null; }))!;
    await page.waitForFunction(() => (window as unknown as { __learnAnnotations?: unknown }).__learnAnnotations !== undefined);
    await page.evaluate((id) => (window as unknown as { __learnAnnotations: Hook }).__learnAnnotations.getState().load(id), item.id);
    const chip = page.getByTestId('save-chip');
    await expect(chip).toHaveCount(0);
    const step = () => page.getByTestId('reader-toolbar').evaluate((bar) => (bar.querySelector('[data-testid="annot-folded"]') ? 1 : 0));
    expect(await step()).toBe(0);
    await page.evaluate(([id, rev]) => (window as unknown as { __learnAnnotations: Hook }).__learnAnnotations.getState().act(id!, [{ kind: 'create', record: {
      id: crypto.randomUUID(), itemId: id!, type: 'note', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
      anchor: { kind: 'pdf', revisionId: rev!, precision: 'region', pageIndex: 0, quads: [[60, 700, 60, 700, 60, 700, 60, 700]], coordinateSpace: 'pdf-user-space' }, body: { text: '칩' },
    } }], { when: 'now', undo: false }), [item.id, item.revisionId] as const);
    await expect(chip).toHaveAttribute('data-state', 'saved');
    // 1440: the chip stands with its words in its slot, and the group did not fold for it.
    expect(await step()).toBe(0);
    const whole = await chip.evaluate((el) => ({ w: Math.round(el.getBoundingClientRect().width), text: getComputedStyle(el.querySelector('.save-chip-text')!).position }));
    expect(whole).toEqual({ w: 96, text: 'static' });
    await expect.poll(() => page.getByTestId('reader-toolbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeLessThanOrEqual(0);
    // The narrowest reader (440): folded, the chip is its icon.
    await contentWidth(app, 1000);
    await expect.poll(async () => (await page.locator('.reader').first().boundingBox())!.width).toBe(440);
    await expect.poll(step).toBe(1);
    const folded = await chip.evaluate((el) => ({ w: Math.round(el.getBoundingClientRect().width), text: getComputedStyle(el.querySelector('.save-chip-text')!).position }));
    expect(folded).toEqual({ w: 28, text: 'absolute' });
    const min = await readerToolbarMin(page);
    console.log('[measure] pdf-toolbar-min folded with the chip', JSON.stringify(min));
    testInfo.annotations.push({ type: 'measure', description: `pdf-toolbar-min folded with the chip ${JSON.stringify(min)}` });
    for (const m of min) expect(m.withoutCount, `${m.pt} pt folded with the chip, at the narrowest reader`).toBeLessThanOrEqual(440);
    // And nothing is cut at that width.
    await expect.poll(() => page.getByTestId('reader-toolbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    await app.close();
  }
});

const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const AUDIO = path.join(FIXTURES, 'lecture-60s.mp3');
/** What a reader's control row and its toolbar hold: nothing wider than its box. */
const rowsFit = (page: Page) =>
  page.evaluate(() => ['video-controls', 'video-toolbar'].map((id) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return el === null ? `${id}: missing` : el.scrollWidth <= el.clientWidth ? 'fits' : `${id}: ${el.scrollWidth} > ${el.clientWidth}`;
  }));

test('beside a video the right panel has the PDF\'s thresholds (1060 whole, 1000 at 320, 999 folded, 960 on demand pushes the sidebar), the volume bar folds where the reader is 440, and nothing overflows', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    const screenWidth = await page.evaluate(() => screen.availWidth);
    const fits = (w: number) => w <= screenWidth;
    const size = async (w: number) => {
      await contentWidth(app, w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
    };
    await size(Math.min(1100, screenWidth));
    await importPaths(page, [LECTURE]);
    await openItem(page, 'lecture-60s');
    await expect.poll(async () => (await page.evaluate(() => window.__learnVideo!.state()))?.status).toBe('ready');
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    const folded = () => page.locator('.volume').evaluate((el) => el.classList.contains('is-folded'));
    if (fits(1440)) {
      await size(1440);
      await expect.poll(() => slotWidth(page)).toBe(380);
      await expect.poll(folded).toBe(false); // the reader is wide: the bar stays
    }
    if (fits(1060)) {
      await size(1060);
      await expect.poll(() => slotWidth(page)).toBe(380);
      await expect.poll(() => readerWidth(page)).toBe(440);
      // The reader is 440, under the 560 the bar needs: it folds, and the rows still fit.
      await expect.poll(folded).toBe(true);
    }
    for (const w of [1024, 1000]) {
      if (!fits(w)) continue;
      await size(w);
      await expect.poll(() => readerWidth(page)).toBe(440);
      await expect.poll(() => rowsFit(page)).toEqual(['fits', 'fits']);
    }
    await size(1000);
    await expect.poll(() => slotWidth(page)).toBe(320);
    expect(await shell(page, 'data-sidebar')).toBe('shown');
    await size(999);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    expect(await shell(page, 'data-sidebar')).toBe('shown');
    await size(960);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await expect.poll(() => readerWidth(page)).toBe(720);
    await expect.poll(() => rowsFit(page)).toEqual(['fits', 'fits']);
    // On demand the tutor takes the sidebar's place, the reader 580; the sidebar brought back folds it again.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => shell(page, 'data-sidebar')).toBe('hidden');
    await expect.poll(() => readerWidth(page)).toBe(580);
    await expect.poll(() => rowsFit(page)).toEqual(['fits', 'fits']);
    await runMenuCommand(app, 'view.toggleSidebar');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    // The same room beside an audio: the controls have no full-screen button, the rows fit as well.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    const [audio] = await importPaths(page, [AUDIO]);
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await page.locator(`[data-testid="item-row"][data-item-id="${audio!.id}"]`).dblclick();
    await expect.poll(async () => (await page.evaluate(() => window.__learnVideo!.state()))?.media).toBe('audio');
    await expect.poll(() => rowsFit(page)).toEqual(['fits', 'fits']);
  } finally {
    await app.close();
  }
});


/** Screens for the design critique, written only when LEARN_T16_SHOTS names a folder (the controller's run at 1440 × 900); never a check. */
const SHOTS = process.env['LEARN_T16_SHOTS'];
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.mouse.move(2, 2);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

// ---- T1b Task 16 (spec 15 ⑩): the composer with a full basket, five materials and its four foot buttons, at 320, 344, 380 and 960 ----
const LONG_TITLES = ['분자생물학 6장 · 신호 전달과 증폭의 정량 모델', '세포막 수용체의 구조와 리간드 결합 강의 녹음', '효소 반응 속도론과 억제제의 작용 기전 노트', '단백질 접힘과 샤페론의 역할에 관한 종설'] as const;

/** The composer's own boxes and what they hold: a row or a foot wider than its box, or a foot button past the composer's edge, is a failure. */
const composerFit = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const box = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)].find((e) => e.getClientRects().length > 0) ?? null;
    const composer = box('tutor-composer');
    if (composer === null) return { out: ['no composer on screen'], seen: [] as string[] };
    const seen: string[] = [];
    for (const [name, el] of [['materials-row', box('materials-row')], ['passage-chips', box('passage-chips')], ['foot', composer.querySelector<HTMLElement>('.foot')]] as const) {
      if (el === null) continue;
      seen.push(name);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${name} ${el.scrollWidth} > ${el.clientWidth}`);
    }
    if (composer.scrollWidth > composer.clientWidth + 1) out.push(`the composer ${composer.scrollWidth} > ${composer.clientWidth}`);
    const edge = composer.getBoundingClientRect().right;
    for (const id of ['add-material', 'attach-region', 'tutor-agent', 'tutor-send']) {
      const el = box(id);
      if (el === null) {
        out.push(`${id} is not drawn`);
        continue;
      }
      seen.push(id);
      if (el.getBoundingClientRect().right > edge + 0.5) out.push(`${id} ends at ${el.getBoundingClientRect().right} past ${edge}`);
    }
    for (const el of composer.querySelectorAll<HTMLElement>('[data-testid="material-chip"]')) if (el.getBoundingClientRect().right > edge + 0.5) out.push('a material chip past the composer');
    return { out, seen };
  });

test('the composer with five materials, a full basket row and its four buttons does not overflow at 320, 344 and 380, nor at 960 shown on demand (and 960 folded shows none)', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), { ...UNSET, colorScheme: null }); // the page follows the app's theme, which the screens for the critique switch
  try {
    const paper = await importPaths(page, [PAPER]);
    const others = await importPaths(page, [SAMPLE, path.join(FIXTURES, 'paragraphs.pdf'), path.join(FIXTURES, 'figure.pdf'), path.join(FIXTURES, 'korean.pdf')]);
    // Four more, so that an empty @ has its eight rows.
    await importPaths(page, [SAMPLE, SAMPLE, SAMPLE, SAMPLE], { allowDuplicate: true });
    await seedMetadata(page, paper[0]!.id, { creators: [] }, '분자생물학 6장 · 신호 전달');
    for (const [i, item] of others.entries()) await seedMetadata(page, item.id, { creators: [] }, LONG_TITLES[i]!);
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await contentWidth(app, 1440);
    await openItem(page, '분자생물학 6장 · 신호 전달');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // Four materials besides the tab's own, picked as a person picks them (Tab takes the cursor row).
    const input = page.getByTestId('tutor-input');
    for (const title of LONG_TITLES) {
      await input.focus();
      await page.keyboard.insertText(`@${title.slice(0, 6)}`);
      await expect(page.getByTestId('material-picker')).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('material-picker')).toHaveCount(0);
    }
    await expect(page.getByTestId('material-chip')).toHaveCount(5);
    // Eight passages: the chip area fills to its four rows.
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const text = await page.evaluate(() => window.__learnPdf!.pageText(0));
    const words = [...text.matchAll(/[^\s]{4,}/g)].slice(0, 8);
    for (const [i, m] of words.entries()) {
      await page.evaluate(async ([from, to]) => {
        (document.activeElement as HTMLElement | null)?.blur();
        await window.__learnPdf!.selectText(0, from!, to!);
      }, [m.index!, m.index! + m[0].length] as const);
      await expect(page.getByTestId('passage-chip')).toHaveCount(i + 1);
    }

    // The selections leave a translation pop-up and a live selection over the page: let go of before the screens.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    const widths: Array<[string, number, number]> = [['380', 1440, 380], ['344', 1024, 344], ['320', 1000, 320]];
    for (const [label, window_, slot] of widths) {
      await contentWidth(app, window_);
      await expect.poll(() => slotWidth(page), { message: `the tutor is ${slot} in a ${window_} window` }).toBe(slot);
      await expect.poll(async () => (await composerFit(page)).out, { message: `nothing sideways in the composer at ${label}` }).toEqual([]);
      expect((await composerFit(page)).seen, `the boxes looked at at ${label}`).toEqual(expect.arrayContaining(['materials-row', 'passage-chips', 'foot', 'add-material', 'attach-region', 'tutor-agent', 'tutor-send']));
      await expectNothingSideways(page, []);
      // The titles stop at 16 characters, 8 under 380 (the whole title is the tooltip's).
      const longest = await page.locator('[data-testid="material-chip"]:visible .t').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().width)));
      expect(longest, `a title's width at ${label}`).toBeLessThanOrEqual(slot < 380 ? 8 * 12 + 1 : 16 * 12 + 1);
      if (slot === 320) await expectNoSeriousA11y(page, 'the full composer at 320');
      await shot(page, `narrow-w${slot}`);
    }
    // A short window: the eight-row picker over this full composer stays inside the panel (it is clipped above the panel's top otherwise).
    const keep = await (await mainWindow(app)).evaluate((w) => w.getContentSize()[1]!);
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1000, 600));
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
    // Five materials make the picker a one-line note: one comes off, and the picker lists its eight rows (the case that needs the room).
    await page.getByTestId('material-remove').last().click();
    await expect(page.getByTestId('material-chip')).toHaveCount(4);
    await input.focus();
    await page.keyboard.insertText('@');
    await expect(page.getByTestId('material-picker')).toBeVisible();
    await expect(page.getByTestId('material-option')).toHaveCount(8);
    const panelTop = (await page.getByTestId('inspector-panel').boundingBox())!.y;
    await expect.poll(async () => (await page.getByTestId('material-picker').boundingBox())!.y, { message: 'the picker starts at or below the panel\'s top' }).toBeGreaterThanOrEqual(panelTop - 0.5);
    await expect(page.getByTestId('material-option').first()).toBeVisible();
    // The cursor row is in the list's view when it opens (the tab's own material heads the list and cannot be taken, so the cursor stands
    // below the first row) and wherever ↓ takes it, the last row included — the rows scroll under the cap and the cursor is kept in view.
    const cursorInView = async () => {
      const row = (await page.locator('[data-testid="material-option"][aria-selected="true"]').boundingBox())!;
      const list = (await page.getByRole('listbox', { name: '자료 더하기' }).boundingBox())!;
      return row.y >= list.y - 0.5 && row.y + row.height <= list.y + list.height + 0.5;
    };
    await expect.poll(cursorInView, { message: 'the cursor row is in view when the picker opens' }).toBe(true);
    expect(await page.getByRole('listbox', { name: '자료 더하기' }).evaluate((el) => el.scrollHeight > el.clientHeight), 'the rows scroll here (the control of the check)').toBe(true);
    await shot(page, 'picker-short-window');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowDown');
      await expect.poll(cursorInView, { message: `the cursor row is in view after ↓ ${i + 1}` }).toBe(true);
    }
    await expect(page.getByTestId('material-option').last()).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'picker-short-window-last');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await (await mainWindow(app)).evaluate((w, h) => w.setContentSize(1000, h), keep);
    // 960: folded, no composer is drawn; shown on demand the tutor is 380 (spec 2.5 — the mockup's 320 for 960 is not the spec's), whole.
    await contentWidth(app, 960);
    await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
    await shot(page, 'narrow-w960-folded');
    // Folded, the panel is inert and clipped to nothing: its composer is not on screen, and the window has no sideways scroll.
    expect(await page.getByTestId('inspector-panel').evaluate((el) => el.closest('[inert]') !== null || el.getBoundingClientRect().width < 40)).toBe(true);
    await expectNothingSideways(page, []);
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
    await expect.poll(() => slotWidth(page)).toBe(380);
    await expect.poll(async () => (await composerFit(page)).out).toEqual([]);
    await expectNothingSideways(page, []);
    await expectNoSeriousA11y(page, 'the full composer at 960 shown on demand');
    await shot(page, 'narrow-w960-open');
  } finally {
    await app.close();
  }
});

// ---- M9b Task 11 (spec 13.5): the proposal cards in the narrow columns ----

/** Screens for the design check of the cards, written only when LEARN_M9B_T11_SHOTS names a folder (1440 × 900); never a check. */
const CARD_SHOTS = process.env['LEARN_M9B_T11_SHOTS'];
async function cardShot(page: Page, name: string): Promise<void> {
  if (CARD_SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.mouse.move(2, 2);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(CARD_SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

/**
 * The cards and the lines of the answers on screen against the conversation's column: each inside it, its actions on one line (버리기 and the save
 * side by side, the row one control high), nothing wider than its box. What it looked at is returned too, so a check that saw nothing fails.
 */
const cardsFit = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const log = document.querySelector<HTMLElement>('[data-testid="tutor-log"] .tutor-log-content');
    if (log === null) return { out: ['no conversation'], cards: 0, lines: 0 };
    const cs = getComputedStyle(log);
    const box = log.getBoundingClientRect();
    const [left, right] = [box.left + parseFloat(cs.paddingLeft), box.right - parseFloat(cs.paddingRight)];
    const cards = [...log.querySelectorAll<HTMLElement>('[data-testid="proposal-card"]')];
    const lines = [...log.querySelectorAll<HTMLElement>('[data-testid="proposal-line"]')];
    for (const [k, el] of [...cards, ...lines, ...log.querySelectorAll<HTMLElement>('[data-testid="tutor-learn-note"]')].entries()) {
      const r = el.getBoundingClientRect();
      if (r.left < left - 0.5 || r.right > right + 0.5) out.push(`${el.dataset['testid']} ${k} ${r.left}–${r.right} outside ${left}–${right}`);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${el.dataset['testid']} ${k} ${el.scrollWidth} > ${el.clientWidth}`);
    }
    for (const [k, card] of cards.entries()) {
      const row = card.querySelector<HTMLElement>('.pc-actions')!;
      const [dismiss, save] = [card.querySelector<HTMLElement>('[data-testid="proposal-dismiss"]')!, card.querySelector<HTMLElement>('[data-testid="proposal-save"]')!].map((b) => b.getBoundingClientRect());
      if (Math.abs(dismiss!.top - save!.top) > 0.5) out.push(`card ${k}: 버리기 at ${dismiss!.top}, the save at ${save!.top}`);
      if (row.getBoundingClientRect().height > save!.height + 4) out.push(`card ${k}: the actions ${row.getBoundingClientRect().height} high`);
      if (row.scrollWidth > row.clientWidth + 1) out.push(`card ${k}: the actions ${row.scrollWidth} > ${row.clientWidth}`);
    }
    return { out, cards: cards.length, lines: lines.length };
  });

test('the proposal cards fit the tutor\'s column at 344 (1024), 380 (960, shown on demand) and 320 (1000): inside it, the actions on one line, a decided card\'s line too', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const { app, page } = await launch(...dirs(testInfo), { ...UNSET, colorScheme: null });
  try {
    await tutorFakeScript(app, 'propose');
    await contentWidth(app, 1024);
    await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const input = page.getByTestId('tutor-input');
    const ask = async (text: string) => {
      const before = await page.getByTestId('tutor-answer').count();
      await expect(input).toBeEditable();
      await input.click();
      await page.keyboard.insertText(text);
      await page.keyboard.press('Enter');
      return page.getByTestId('tutor-answer').nth(before);
    };
    const first = await ask('이 쪽을 노트와 확인 문제로 정리해 주세요.');
    await expect(first).toHaveAttribute('data-status', 'complete');
    await expect(first.getByTestId('proposal-card')).toHaveCount(2);
    // A decided card's line beside a card: the check question saved.
    await first.getByTestId('proposal-card').nth(1).getByTestId('proposal-save').click();
    await expect(first.getByTestId('proposal-line')).toHaveCount(1);

    for (const [label, window_, slot] of [['344', 1024, 344], ['380', 960, 380], ['320', 1000, 320]] as const) {
      await contentWidth(app, window_);
      if (window_ === 960) {
        // 960 folds the panel; shown on demand it is 380 and pushes the sidebar away (spec 2.5).
        await expect.poll(() => shell(page, 'data-inspector')).toBe('hidden');
        await runMenuCommand(app, 'view.toggleInspector');
        await expect.poll(() => shell(page, 'data-inspector')).toBe('shown');
      } else if (window_ === 1000 && (await shell(page, 'data-inspector')) === 'hidden') {
        await runMenuCommand(app, 'view.toggleInspector');
      }
      await expect.poll(() => slotWidth(page), { message: `the tutor is ${slot} in a ${window_} window` }).toBe(slot);
      await expect.poll(async () => (await cardsFit(page)).out, { message: `the cards fit at ${label}` }).toEqual([]);
      expect(await cardsFit(page), `what was looked at, at ${label}`).toMatchObject({ cards: 1, lines: 1 });
      await expectNothingSideways(page, []);
      if (slot === 320) await expectNoSeriousA11y(page, 'the proposal card and its line at 320');
      if (slot !== 344) await cardShot(page, `column-w${slot}`);
    }

    // The composer at 320 while an answer comes (the answer held on its text, after its cards): its foot holds what fits, nothing sideways.
    const hold = await holdAnswerAtText(app, '노트 하나와');
    const second = await ask('한 번 더 정리해 주세요.');
    await expect.poll(() => hold.held()).toBe(true);
    await expect(second).toHaveAttribute('data-status', 'streaming');
    await expect(second.getByTestId('proposal-card')).toHaveCount(2);
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    const foot = page.getByTestId('tutor-composer').locator('.foot');
    expect(await foot.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the foot at 320 scrolls').toBe(true);
    await cardShot(page, 'composer-w320-streaming');
    await hold.release();
    await expect(second).toHaveAttribute('data-status', 'complete');
  } finally {
    await app.close();
  }
});
