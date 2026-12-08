// @t1b — T1b's screens in light and dark on macOS, for the design critique's light and dark frames (T1b spec 15 ① – ⑪): a window shot of each
// (screencapture: the traffic lights, the sidebar's vibrancy, the window as a Mac shows it). Linux runs the file too and takes the page
// instead. The states are staged with the fake agent as the E2E specs stage them (tests/e2e/tutor-*.spec.ts, palette-sessions.spec.ts),
// without their assertions of what a state does: the PDFs are drawn, the recording is the real one, the clock is the real one.
//
// Beside the states of the mockups: the basket states the Task 13 critique left without a screen (the panel's counter, the panel refused while
// an answer comes, the chips scrolling past four rows, an ellipsized label, the refusals of pictures and of characters, the chips held while
// an answer comes), the three Task 14 states (the single sentence chip, the chip's tooltip, the bar while an answer comes) and the Task 17
// states (a search running and limited, a long query, keyed chips while checking, a chip that cannot be pressed, every cite outside).
//
// Beside the pictures: on every platform the size of the region picture as main stored it (t1b-region-size.json — Retina or not, it is the
// size spec 4.3 gives), and the paragraphs of the first page of each of the six generated PDFs, all marked in one picture with their count
// (t1b-paragraphs.json; LEARN_EVIDENCE_PAPERS names a folder whose PDFs are photographed too, under evidence-results, never committed).
//
// The pictures are taken in the window the display gives (1024 × 684 on the macOS runner, where the tutor is narrowed). Each description
// gives the window and what of the state the window cannot hold in view. A group shares a launch, and a group that fails leaves the others'
// pictures. A picture waits for a settled frame: no caret, the pointer parked where nothing hovers (a hover's picture waits one frame after
// the pointer came, for its bubble to be drawn), no tooltip, no toast from a step before, the fonts loaded and every animation that ends
// ended; the first subject is scrolled into view in its own scroll box first, so a state below the fold is in the picture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import type { Session } from '../e2e/helpers';
import {
  FIXTURES, createCollection, displayRoom, importPaths, launch, libraryTab, mainWindow, seedMetadata, messageImage, openItem, paragraphs, readerTab, runMenuAccelerator, runMenuCommand, seedSessions, textExtraction, textIdle, trashItems, tutorFakeScript, videoReady,
} from '../e2e/helpers';
import { consentAndChoose, holdAnswerAfter, holdAtTool, importRecording, nextFakeScript, shaOf } from '../e2e/tutor-helpers';
import {
  TITLES, askInComposer, atMaterials, chipOf, clearComposer, composer, cursorTo, hoverTip, mchips, optionOf, options, picker, sessionWithLecture, typeInComposer, type Scene,
} from '../e2e/tutor-scene';
import { EVIDENCE_ROOT, IS_MAC, focusApp, movePointer, nativeWindowShot, outFile, pageShot, record, writeJson } from './capture';

const TAG = { tag: '@t1b' };
type Theme = 'light' | 'dark';
const THEMES: readonly Theme[] = ['light', 'dark'];
/** While a picture is taken: screencapture draws the caret wherever its blink is (a page shot hides it itself). */
const NO_CARET = '*, *::before, *::after { caret-color: transparent !important; }';
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const nb = (s: string) => s.replace(/ /g, ' ').replace(/⁠/g, '');
/** The page's size in points (every generated PDF of these states is A4-ish). */
const A4 = { w: 595, h: 842 };

// ---- the frame ---------------------------------------------------------------------------------------------------------------------------

async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
}

const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/**
 * After ↩ closed a passage's panel: the chip's body takes the focus back a frame later (PassageChips' close), a keyboard focus whose
 * tooltip opens at once, and the focus is let go only once it is there. A blur sent before that frame found nothing to blur, and the
 * focus that came after it kept the chip's tooltip open in every later picture (Mac run 47842265195, ② and ⑨).
 */
async function blurChipBody(page: Page, body: Locator): Promise<void> {
  await expect(body).toBeFocused();
  await blur(page);
}
const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** The pointer (Playwright's, which is the page's hover) in the window's bottom-right corner, over nothing that hovers. */
async function park(page: Page): Promise<void> {
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  await page.mouse.move(w - 1, h - 1);
}

/** macOS: the app in front, so the traffic lights are in their active colours. Before the pointer is parked: a window made active may get a mouse-moved event. */
async function front(s: Pick<Session, 'app'>): Promise<void> {
  if (IS_MAC) await focusApp(s.app);
}

/** The fonts loaded, every running animation that ends ended (a toast's rise, a chip's ring), then two frames painted. An animation not ended after 3 s is not waited for longer. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ending = document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    await Promise.race([Promise.all(ending.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 3000))]);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
}

/** What a state is about, by name: each must be wholly in view (inside the window and every box that clips it), or the description says so. */
type Subject = readonly [string, Locator];

/** Whether every element `loc` matches is inside the window and inside each ancestor that clips it (a scrolled column cuts it). */
const inView = (loc: Locator): Promise<boolean> =>
  loc.evaluateAll((els) =>
    els.length > 0 &&
    els.every((el) => {
      const r = el.getBoundingClientRect();
      let box = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
      for (let a = el.parentElement; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const b = a.getBoundingClientRect();
        box = { top: Math.max(box.top, b.top), left: Math.max(box.left, b.left), bottom: Math.min(box.bottom, b.bottom), right: Math.min(box.right, b.right) };
      }
      return r.top >= box.top - 1 && r.left >= box.left - 1 && r.bottom <= box.bottom + 1 && r.right <= box.right + 1;
    }),
  );

/** The window as the picture has it, and the subjects the window cannot hold in view. */
async function where(page: Page, subjects: readonly Subject[]): Promise<string> {
  const size = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[data-testid="inspector-panel"]');
    return `window ${innerWidth}×${innerHeight}${panel === null || panel.offsetParent === null ? '' : `; tutor ${Math.round(panel.getBoundingClientRect().width)} px`}`;
  });
  const cut: string[] = [];
  for (const [name, loc] of subjects) if (!(await inView(loc))) cut.push(name);
  return cut.length > 0 ? `${size}; not wholly in view at this window: ${cut.join(', ')}` : size;
}

interface Shot {
  /** t1b-<name>-<theme>. */
  name: string;
  what: string;
  subjects: readonly Subject[];
  /** false: the caller brought the app to the front before staging (a toast's 5 s). */
  front?: boolean;
  /** false: the caller put the pointer where the state needs it (a hover's bubble, a drag). */
  park?: boolean;
  /** false: the caller scrolled what the picture shows into view itself. */
  scroll?: boolean;
  /** The state is a toast. */
  toast?: boolean;
}

/**
 * The state on screen, settled, in pictures: on macOS the window (screencapture; a failed one is a soft failure) and then the page, as
 * the other suites take both; elsewhere the page. The state itself is the caller's to have checked.
 */
async function shoot(s: Pick<Session, 'app' | 'page'>, theme: Theme, shot: Shot): Promise<string | null> {
  const { app, page } = s;
  if (shot.toast !== true) await expect(page.locator('[data-pane="toasts"] .toast'), 'no toast left from a step before').toHaveCount(0, { timeout: 12_000 });
  if (shot.scroll !== false && shot.subjects.length > 0) {
    // A state below the fold of its own scroll box (a conversation, a list) is in the picture: the first subject is brought into view.
    await shot.subjects[0]![1].first().scrollIntoViewIfNeeded();
    await nextFrame(page);
  }
  if (shot.front !== false) await front(s);
  if (shot.park !== false) {
    await park(page);
    await expect(page.getByRole('tooltip'), 'no tooltip in the picture').toHaveCount(0);
  }
  const name = `t1b-${shot.name}-${theme}`;
  const style = await page.addStyleTag({ content: NO_CARET });
  let windowFile: string | null = null;
  try {
    await settle(page);
    const description = `T1b ${shot.what} — ${theme}; ${await where(page, shot.subjects)}`;
    if (IS_MAC) {
      const entry = await nativeWindowShot(app, name, description, { focus: false });
      expect.soft(entry.file, `${name}: the window shot (${entry.error ?? 'no error'})`).not.toBeNull();
      windowFile = entry.file ?? null;
    }
    await pageShot(page, name, description);
  } finally {
    await style.evaluate((el) => (el as Element).remove());
  }
  return windowFile;
}

/** The state in light, then in dark; `check` holds before each picture (the state is still there after the theme changed). */
async function shootBoth(s: Pick<Session, 'app' | 'page'>, shot: Shot, check: () => Promise<void> = async () => {}): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(s.page, theme);
    await check();
    await shoot(s, theme, shot);
  }
}

/**
 * A hover's picture: the pointer comes to `target`, the tooltip is open, and one more frame is waited for after it — the bubble of a
 * hover drew late once, and a picture taken the frame the tooltip appeared caught it half drawn.
 */
async function shootHover(s: Pick<Session, 'app' | 'page'>, theme: Theme, shot: Omit<Shot, 'park' | 'front'>, target: Locator): Promise<void> {
  const { page } = s;
  await front(s);
  await page.mouse.move(2, 2);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await setTheme(page, theme);
  await expect(async () => {
    await target.hover();
    await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await nextFrame(page);
  await shoot(s, theme, { ...shot, park: false, front: false });
}

/** The state's hover picture in light, then in dark. */
async function shootHoverBoth(s: Pick<Session, 'app' | 'page'>, shot: Omit<Shot, 'park' | 'front'>, target: () => Locator): Promise<void> {
  for (const theme of THEMES) await shootHover(s, theme, shot, target());
  await park(s.page);
}

/** A window's content size, within what the display holds. */
async function resize(s: Pick<Session, 'app' | 'page'>, width: number, height?: number): Promise<void> {
  const win = await mainWindow(s.app);
  const h = height ?? (await win.evaluate((w) => w.getContentSize()[1]!));
  await win.evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [width, h] as const);
  await expect.poll(() => s.page.evaluate(() => innerWidth)).toBeGreaterThanOrEqual(width - 2);
}

/** What a picture that cannot be taken at this display says: one entry for each theme, so the manifest shows the gap. */
function skipped(what: string, why: string): void {
  for (const theme of THEMES) record({ file: null, kind: IS_MAC ? 'window' : 'page', description: `T1b ${what} — ${theme}`, skipped: why });
}

// ---- the scene: the library of eight materials, the PDF `home` open on a new empty session, at the window the display gives ---------------------------

interface T1bScene extends Scene {
  dir: string;
}

/** `atMaterials`' library (the E2E scene of mockup ③) with the window set to what the display gives, as the macOS runner has it. */
async function openScene(o: { width?: number } = {}): Promise<T1bScene> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-t1b-shots-'));
  let scene: Scene;
  try {
    scene = await atMaterials({ outputPath: (...p: string[]) => path.join(dir, ...p) }, o.width === undefined ? {} : { width: o.width });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const t = Object.assign(scene, { dir });
  try {
    const room = await displayRoom(t.app);
    await (await mainWindow(t.app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [Math.min(o.width ?? 1440, room.width), room.height] as const);
    await expect.poll(() => t.page.evaluate(() => innerWidth)).toBeGreaterThan(0);
    if (IS_MAC) {
      await focusApp(t.app);
      // The real pointer on the spot the other suites park it on, so a later activation of the window hovers nothing it left.
      await movePointer(512, 620);
    }
    return t;
  } catch (e) {
    await closeScene(t);
    throw e;
  }
}

async function closeScene(s: { app: ElectronApplication; dir: string }): Promise<void> {
  await s.app.close().catch(() => {});
  fs.rmSync(s.dir, { recursive: true, force: true });
}

const tutorInput = composer;
const chips = (page: Page) => page.getByTestId('passage-chip');
const marks = (page: Page, n: number) => page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-testid="pdf-attached"]`);

/** The page's text, as the reader holds it, cut into the words that can be selected one by one: four letters or more, none inside another. */
async function wordsOf(page: Page, pageIndex: number): Promise<Array<{ from: number; to: number; text: string }>> {
  const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), pageIndex);
  return [...text.matchAll(/[^\s]{4,}/g)].map((m) => ({ from: m.index!, to: m.index! + m[0].length, text: m[0] })).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to);
}

/** A selection of the page's text from `from` to `to`, as the reader makes one; the caller waits for the chip. */
async function select(page: Page, pageIndex: number, from: number, to: number): Promise<void> {
  await page.evaluate(async ([p, f, t]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(p!, f!, t!);
  }, [pageIndex, from, to] as const);
}

/** Selects `count` stretches of `length` characters of page `pageIndex`, `gap` apart, each awaited as a new chip. */
async function attachSlices(page: Page, pageIndex: number, count: number, length: number, o: { gap?: number; start?: number; had?: number } = {}): Promise<void> {
  const gap = o.gap ?? length + 40;
  for (let i = 0; i < count; i++) {
    const from = (o.start ?? 200) + i * gap;
    await select(page, pageIndex, from, from + length);
    await expect(chips(page)).toHaveCount((o.had ?? 0) + i + 1);
  }
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
}

/** Every chip of the basket taken off with its ×. */
async function emptyBasket(page: Page): Promise<void> {
  for (let n = await chips(page).count(); n > 0; n--) {
    await chips(page).first().getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(n - 1);
  }
}

/** The text of a question typed into the passage's panel, saved with ↩. */
async function askAbout(page: Page, chip: Locator, question: string): Promise<void> {
  await chip.getByTestId('passage-chip-body').click();
  await expect(page.getByTestId('passage-question-input')).toBeFocused();
  await page.keyboard.insertText(question);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('passage-question')).toHaveCount(0);
}

/** A point of page `n` given in the page's own space (points, y up), as a point of the window. */
async function pagePoint(page: Page, n: number, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox())!;
  return { x: box.x + (x * box.width) / A4.w, y: box.y + ((A4.h - y) * box.height) / A4.h };
}

/** Page `n` shown at its top, as the page field goes there. */
async function goToPage(page: Page, n: number): Promise<void> {
  const field = page.getByTestId('pdf-page-field');
  await field.fill(String(n));
  await field.press('Enter');
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', String(n));
  await expect(page.locator(`.pdfViewer .page[data-page-number="${n}"] canvas`)).toBeVisible();
}

/** The region mode on with the button, a rectangle dragged from one corner to the other (points of page `n`), the mouse released unless asked not to. */
async function dragRegion(page: Page, n: number, from: [number, number], to: [number, number], o: { release?: boolean } = {}): Promise<void> {
  const a = await pagePoint(page, n, ...from);
  const b = await pagePoint(page, n, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  if (o.release !== false) await page.mouse.up();
}

/** A region of the open page attached: the button, a drag, the chip waited for. */
async function attachRegion(page: Page, n: number, from: [number, number], to: [number, number]): Promise<void> {
  const before = await chips(page).count();
  await page.getByTestId('attach-region').click();
  const bar = page.getByTestId('region-bar');
  await expect(bar).toBeVisible();
  // The guide bar overlays the top 32 px of the stage (spec 4.2): a press under it lands on the bar and draws no rectangle. In the macOS
  // runner's 1024 wide window the page is drawn at about 63 %, where 42 pt below its top is still under the bar (Mac run 47799817672).
  const start = await pagePoint(page, n, ...from);
  const shade = (await bar.boundingBox())!;
  expect(start.y, `the drag on page ${n} starts below the guide bar`).toBeGreaterThan(shade.y + shade.height);
  await dragRegion(page, n, from, to);
  await expect(chips(page)).toHaveCount(before + 1);
  await expect(page.getByTestId('region-bar')).toHaveCount(0);
}

/** The shown video at `seconds`, its picture decoded. */
async function seekVideo(page: Page, seconds: number): Promise<void> {
  const video = '[data-testid="tab-panel"][data-active="true"] [data-testid="video"]';
  await page.evaluate(([sel, s]) => void ((document.querySelector(sel as string) as HTMLVideoElement).currentTime = s as number), [video, seconds]);
  await expect.poll(() => page.evaluate((sel) => { const v = document.querySelector(sel) as HTMLVideoElement; return !v.seeking && v.readyState >= 2; }, video)).toBe(true);
}

/** The id of the session the visible tab's tutor shows. */
const shownSession = async (page: Page): Promise<string | null> => {
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  return (await convo.count()) === 0 ? null : await convo.getAttribute('data-conversation-id');
};

// ---- the tests are below ------------------------------------------------------------------------------------------------------------------

// ---- ① the basket ---------------------------------------------------------------------------------------------------------------------

test('T1b ①: the basket — chips, the question panel and its counter, the chips held while an answer comes, the scroll, the refusals of eight, of pictures and of characters', TAG, async () => {
  const s = await openScene();
  const { app, page } = s;
  const panel = page.getByTestId('passage-question');
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    // Two spans of two pages: numbered chips, a mark on each page.
    const first = (await wordsOf(page, 0))[0]!;
    const second = (await wordsOf(page, 1))[0]!;
    await select(page, 0, first.from, first.to);
    await expect(chips(page)).toHaveCount(1);
    const decline = page.getByTestId('consent-decline');
    if (await decline.isVisible().catch(() => false)) await decline.click();
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(2);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    await blur(page);
    await shootBoth(s, { name: 'basket-two', what: '① two spans of two pages in the basket, numbered, a mark on each page', subjects: [['the chips', chips(page)]] });
    await hoverTip(page, chips(page).first().getByTestId('passage-chip-body'));
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.mouse.move(2, 2);
    await shootHoverBoth(s, { name: 'chip-tooltip', what: '① the tooltip of a chip that carries no question', subjects: [['the chips', chips(page)]] }, () => chips(page).first().getByTestId('passage-chip-body'));

    // The panel of the second chip: empty, then a question of 185 characters (the counter shows from 180), then saved.
    await chips(page).nth(1).getByTestId('passage-chip-body').click();
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('passage-question-input')).toBeFocused();
    await shootBoth(s, { name: 'question-panel', what: '① the question panel of a chip, empty', subjects: [['the panel', panel]], park: true });
    const long = `${'이 가정이 왜 필요한지 설명해 주세요. '.repeat(10)}`.slice(0, 185);
    await page.keyboard.insertText(long);
    await expect(page.getByTestId('passage-question-input')).toHaveValue(long);
    await shootBoth(s, { name: 'question-count', what: '① the question panel at 185 of 200 characters, its counter', subjects: [['the panel', panel]], park: false });
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await blurChipBody(page, chips(page).nth(1).getByTestId('passage-chip-body'));
    await shootBoth(s, { name: 'chips-with-question', what: '① a chip that asks (its icon and its question for a label) beside one that does not', subjects: [['the chips', chips(page)]] });

    // Eight chips with long labels: four rows and more, the area scrolls (the fade shows while more is below); the ninth is refused with its line.
    await emptyBasket(page);
    await attachSlices(page, 1, 8, 44, { start: 100, gap: 120 });
    await blur(page);
    const area = page.getByTestId('passage-chips');
    await area.evaluate((el) => void (el.scrollTop = 0));
    await shootBoth(s, { name: 'chips-scroll', what: '① eight chips of long labels: the chip area scrolls past its four rows, labels ellipsized, the fade at the foot', subjects: [['the chip area', area]], scroll: false });
    await area.evaluate((el) => void (el.scrollTop = el.scrollHeight));
    await shootBoth(s, { name: 'chips-scroll-end', what: '① the same area scrolled to its end (no fade)', subjects: [['the chip area', area]], scroll: false });
    const ninth = (await wordsOf(page, 2))[3]!;
    await select(page, 2, ninth.from, ninth.to);
    const line = page.getByTestId('basket-refused');
    await expect(line).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await shootBoth(s, { name: 'refused-full', what: '① the ninth passage refused: the line that stands three seconds', subjects: [['the line', line]], park: false }, async () => {
      await expect(line).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
    });
    await expect(line).toHaveCount(0, { timeout: 8_000 });

    // Four pictures and the fifth refused.
    await emptyBasket(page);
    await goToPage(page, 3);
    // Two rows of two, the upper one 100 pt below the page's top: clear of the guide bar however small the window draws the page.
    for (const [i, x] of [[0, 56], [1, 56], [2, 300], [3, 300]] as const) await attachRegion(page, 3, [x, i % 2 === 0 ? 740 : 640], [x + 190, i % 2 === 0 ? 660 : 560]);
    await expect(page.locator('[data-testid="passage-chip"][data-kind="region"]')).toHaveCount(4);
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('basket-refused')).toHaveText('질문 하나에 그림은 4장까지 붙습니다');
    await blur(page);
    await shootBoth(s, { name: 'refused-images', what: '① four pictures in the basket and a fifth refused', subjects: [['the line', page.getByTestId('basket-refused')], ['the chips', chips(page)]], park: false }, async () => {
      await expect(page.getByTestId('basket-refused')).toHaveText('질문 하나에 그림은 4장까지 붙습니다');
    });
    await expect(page.getByTestId('basket-refused')).toHaveCount(0, { timeout: 8_000 });

    // Four stretches of 3,900 characters and the fifth refused for the characters.
    await emptyBasket(page);
    for (let i = 0; i < 4; i++) {
      await select(page, 3 + i, 0, 3_900);
      await expect(chips(page)).toHaveCount(i + 1);
    }
    await select(page, 7, 0, 3_900);
    await expect(page.getByTestId('basket-refused')).toHaveText('붙인 글이 너무 길어 더 붙이지 못했습니다');
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await shootBoth(s, { name: 'refused-chars', what: '① four stretches of 3,900 characters and a fifth refused for their length', subjects: [['the line', page.getByTestId('basket-refused')], ['the chips', chips(page)]], park: false }, async () => {
      await expect(page.getByTestId('basket-refused')).toHaveText('붙인 글이 너무 길어 더 붙이지 못했습니다');
    });
    await expect(page.getByTestId('basket-refused')).toHaveCount(0, { timeout: 8_000 });
    await emptyBasket(page);

    // The chips held while an answer comes: the body says why it does not open, the × still takes it off.
    await goToPage(page, 1);
    await tutorFakeScript(app, 'hang');
    await select(page, 0, first.from, first.to);
    await expect(chips(page)).toHaveCount(1);
    await tutorInput(page).click();
    await page.keyboard.insertText('답을 붙들어 둡니다.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    const body = chips(page).first().getByTestId('passage-chip-body');
    await expect(body).toHaveAttribute('aria-disabled', 'true');
    await blur(page);
    await shootBoth(s, { name: 'held-chips', what: '① a passage selected while an answer comes: its chip waits in the basket of the next question, its body disabled', subjects: [['the chip', chips(page)]] });
    await shootHoverBoth(s, { name: 'panel-refused-answering', what: '① the chip body\'s tooltip while an answer comes: the panel does not open, and says why', subjects: [['the chip', chips(page)]] }, () => body);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await emptyBasket(page);
  } finally {
    await closeScene(s);
  }
});

// ---- a single PDF's scene -------------------------------------------------------------------------------------------------------------

interface SingleScene extends Session {
  dir: string;
  itemId: string;
  revisionId: string;
}

/** `file` imported, its text read, open at the window the display gives with the fake agent chosen: the tutor on a new empty session. */
async function openSingle(file: string, title: string): Promise<SingleScene> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-t1b-shots-'));
  let s: Session;
  try {
    s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '', TZ: 'Asia/Seoul' }, colorScheme: null });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const t = Object.assign(s, { dir, itemId: '', revisionId: '' });
  try {
    const [doc] = await importPaths(t.page, [file]);
    t.itemId = doc!.id;
    t.revisionId = doc!.revisionId;
    await textExtraction(t.app, 'now');
    await textIdle(t.app);
    await tutorFakeScript(t.app, 'answer');
    await consentAndChoose(t.page, 'fake');
    await openItem(t.page, title);
    const room = await displayRoom(t.app);
    await (await mainWindow(t.app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [Math.min(1440, room.width), room.height] as const);
    await expect(t.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(t.page.getByTestId('tutor-empty')).toBeVisible();
    await t.page.waitForFunction(() => window.__learnPdf !== undefined);
    if (IS_MAC) {
      await focusApp(t.app);
      await movePointer(512, 620);
    }
    return t;
  } catch (e) {
    await closeSingle(t);
    throw e;
  }
}

async function closeSingle(s: { app: ElectronApplication; dir: string }): Promise<void> {
  await s.app.close().catch(() => {});
  fs.rmSync(s.dir, { recursive: true, force: true });
}

// ---- ② the region tool ----------------------------------------------------------------------------------------------------------------

/** Spec 4.3: the picture's size for a rectangle of w × h points (scale 4 at most, 1280 px on the longer side at most). */
const regionSizeFor = (w: number, h: number): { width: number; height: number } => {
  const k = Math.min(4, 1280 / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
};

test('T1b ②: the region tool — the button, its tooltip, the bar, a drag, the marks and chip, the question panel, the picture in the bubble and its outline, the widths', TAG, async () => {
  const s = await openSingle(path.join(FIXTURES, 'figure.pdf'), 'figure');
  const { app, page, itemId } = s;
  const button = page.getByTestId('attach-region');
  const bar = page.getByTestId('region-bar');
  const FIGURE_RECT = { from: [48, 676] as [number, number], to: [290, 470] as [number, number] };
  try {
    await expect(page.locator('.pdfViewer .page[data-page-number="1"] canvas')).toBeVisible();
    await shootBoth(s, { name: 'region-button', what: '② the composer\'s 영역 붙이기 button, off', subjects: [['the button', button]] });
    await shootHoverBoth(s, { name: 'region-button-tooltip', what: '② the button\'s tooltip with its key', subjects: [['the button', button]] }, () => button);
    await button.click();
    await expect(bar).toHaveText('붙일 영역을 끌어서 고르세요 · ↩ 보이는 쪽 전체 · esc 취소');
    await page.mouse.move(2, 2);
    await shootBoth(s, { name: 'region-bar', what: '② the guide bar of the region mode over the page, the button pressed', subjects: [['the bar', bar]], park: false });
    // A drag in the middle of its move: the rectangle stands over the bar's stage.
    await dragRegion(page, 1, FIGURE_RECT.from, FIGURE_RECT.to, { release: false });
    await expect(page.getByTestId('region-rect')).toBeVisible();
    await shootBoth(s, { name: 'region-drag', what: '② the rectangle in the middle of a drag', subjects: [['the rectangle', page.getByTestId('region-rect')]], park: false });
    await page.mouse.up();
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page).getByTestId('passage-thumb')).toBeVisible();
    await expect.poll(() => chips(page).getByTestId('passage-thumb').evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // A second region and a span on the same page: the dashed marks and the chips beside each other.
    await attachRegion(page, 1, [320, 800], [560, 640]);
    const words = await wordsOf(page, 0);
    await select(page, 0, words[3]!.from, words[3]!.to);
    await expect(chips(page)).toHaveCount(3);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    await blur(page);
    await shootBoth(s, { name: 'region-marks', what: '② two regions and a span on one page: their dashed marks and the span\'s, the chips with their thumbnails', subjects: [['the chips', chips(page)], ['the marks', marks(page, 1)]] });
    await shootHoverBoth(s, { name: 'region-chip-tooltip', what: '② the tooltip of a region chip that asks nothing: the picture and the words in it go with the question', subjects: [['the chips', chips(page)]] }, () => chips(page).first().getByTestId('passage-chip-body'));
    await emptyBasket(page);

    // The panel of a region, the chip that asks, the page with no text (its tooltip leaves the words out).
    await attachRegion(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await chips(page).first().getByTestId('passage-chip-body').click();
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await shootBoth(s, { name: 'region-question-panel', what: '② the question panel of a region', subjects: [['the panel', page.getByTestId('passage-question')]], park: false });
    await page.keyboard.insertText('이 펌프는 어떻게 일하나요?');
    await page.keyboard.press('Enter');
    await expect(chips(page)).toContainText('‘이 펌프는 어떻게 일하나요?’');
    await blurChipBody(page, chips(page).first().getByTestId('passage-chip-body'));
    await shootHoverBoth(s, { name: 'region-chip-tooltip-asked', what: '② the tooltip of a region chip that asks: the words in it and the question', subjects: [['the chips', chips(page)]] }, () => chips(page).first().getByTestId('passage-chip-body'));
    await emptyBasket(page);
    await goToPage(page, 2);
    await attachRegion(page, 2, [110, 640], [430, 400]);
    await shootHoverBoth(s, { name: 'region-chip-tooltip-notext', what: '② the tooltip of a region of a page that holds no text', subjects: [['the chips', chips(page)]] }, () => chips(page).first().getByTestId('passage-chip-body'));
    await emptyBasket(page);
    await goToPage(page, 1);

    // The picture as it was sent: the bubble's own box, the size main stored (recorded), and the outline on its page after a press.
    await attachRegion(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await tutorInput(page).click();
    await page.keyboard.insertText('이 그림은 무엇을 보여 주나요?');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    const thread = await page.evaluate(async (id) => {
      const list = await window.learn.sessions.list({ itemId: id });
      if (!list.ok) throw new Error('sessions.list');
      const t = await window.learn.sessions.get({ conversationId: list.data[0]!.id });
      if (!t.ok) throw new Error('sessions.get');
      return t.data.messages.find((m) => m.role === 'user')!;
    }, itemId);
    const quad = thread.passages[0]!.quad!;
    const [w, h] = [quad[2]! - quad[0]!, quad[1]! - quad[5]!];
    const stored = await messageImage(app, thread.id, 0);
    const expected = regionSizeFor(w, h);
    const dpr = await page.evaluate(() => devicePixelRatio);
    writeJson('t1b-region-size.json', {
      platform: `${process.platform}-${process.arch}`, devicePixelRatio: dpr,
      rectanglePt: { w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 }, expected, stored: { width: stored!.width, height: stored!.height, bytes: stored!.bytes },
      rule: 'spec 4.3: scale min(4, 1280 / longer side); the picture is drawn by pdf.js at that size whatever the display\'s scale is',
    }, 'T1b: the region picture\'s size as main stored it, against spec 4.3, beside the display\'s scale (Retina or not it is the same)');
    // The record is written first: a Mac whose picture differs from spec 4.3 still leaves its numbers.
    expect(stored, 'main stored the picture').toMatchObject(expected);
    await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = 0));
    await blur(page);
    await shootBoth(s, { name: 'region-bubble', what: '② the user bubble with the region\'s picture in its own box and the sent line', subjects: [['the picture', page.getByTestId('bubble-region')]] });
    // The ring stands 1.5 s: each theme is set first and the press shot at once.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await goToPage(page, 2);
      await page.getByTestId('bubble-region').click();
      await expect(page.locator('.pdfViewer [data-testid="cite-region"]')).toHaveCount(1);
      await shoot(s, theme, { name: 'region-cite-ring', what: '② the picture pressed: its page back in view with the region outlined', subjects: [['the outline', page.locator('.pdfViewer [data-testid="cite-region"]')]], scroll: false });
      await expect(page.locator('.pdfViewer [data-testid="cite-region"]')).toHaveCount(0);
    }

    // Four pictures turn the button off with its reason; while an answer comes it is off with another.
    await emptyBasket(page);
    for (let n = 0; n < 4; n++) await attachRegion(page, 1, [48 + n * 20, 676], [290 + n * 20, 470]);
    await shootHoverBoth(s, { name: 'region-disabled-images', what: '② four pictures in the basket: the button off, its reason in the tooltip', subjects: [['the button', button]] }, () => button);
    await emptyBasket(page);
    await tutorFakeScript(app, 'hang');
    await tutorInput(page).click();
    await page.keyboard.insertText('답을 붙들어 둡니다.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    await shootHoverBoth(s, { name: 'region-disabled-streaming', what: '② the button while an answer comes: off, its reason in the tooltip', subjects: [['the button', button]] }, () => button);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await tutorFakeScript(app, 'answer');

    // The failure: a drawing that cannot be made says so in one line.
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (done: BlobCallback) {
        HTMLCanvasElement.prototype.toBlob = original;
        done(null);
      };
    });
    await button.click();
    await dragRegion(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(page.getByTestId('frame-failed')).toHaveText('이 영역을 붙이지 못했습니다. 다시 골라 주세요.');
    await shootBoth(s, { name: 'region-failed', what: '② a region that could not be drawn: the line that stands three seconds, the mode ended', subjects: [['the line', page.getByTestId('frame-failed')]], park: false }, async () => {
      await expect(page.getByTestId('frame-failed')).toBeVisible();
    });

    // The widths of the mockup: the mode at 1024 and at 960 (the tutor folded, shown by the key).
    await expect(page.getByTestId('frame-failed')).toHaveCount(0, { timeout: 8_000 });
    const room = await displayRoom(app);
    for (const width of [1024, 960]) {
      if (room.width < width) {
        skipped(`② the region mode at ${width}`, `the display leaves the window ${room.width} px, under ${width}`);
        continue;
      }
      await resize(s, width);
      if (width === 960) {
        await runMenuAccelerator(app, 'tutor.attachRegion');
        await expect(page.getByTestId('region-bar')).toBeVisible();
      } else {
        await button.click();
        await expect(bar).toBeVisible();
      }
      await page.mouse.move(2, 2);
      await shootBoth(s, { name: `region-bar-${width}`, what: `② the region mode in a ${width} wide window`, subjects: [['the bar', page.getByTestId('region-bar')]], park: false });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('region-bar')).toHaveCount(0);
    }
  } finally {
    await closeSingle(s);
  }
});

// ---- ③ `@` materials -------------------------------------------------------------------------------------------------------------------

test('T1b ③: the @ picker — the query, the recent list, the rows that cannot be taken, none, five; the materials row, its tooltips, a material in the trash and one deleted', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  const note = page.getByTestId('material-note');
  try {
    await shootBoth(s, { name: 'empty-session', what: '③ the empty session of a new tab, the words that tell of @ and of the passages', subjects: [['the text', page.getByTestId('tutor-empty')]] });
    await typeInComposer(page, '@세포');
    await expect(picker(page)).toBeVisible();
    await expect(options(page)).toHaveCount(6);
    await shootBoth(s, { name: 'picker-query', what: '③ @세포: six rows, the letters that matched marked, the creators and the year beside each title', subjects: [['the picker', picker(page)]], park: false });
    await clearComposer(page);
    await typeInComposer(page, '@');
    await expect(options(page)).toHaveCount(8);
    await shootBoth(s, { name: 'picker-recent', what: '③ @ alone: the recent materials, the tab\'s own first and off', subjects: [['the picker', picker(page)]], park: false });
    await clearComposer(page);

    // Pick the lecture: it waits as B. The rows that cannot be taken say why in their tooltips (the copy of B's file, the one whose file is gone).
    await typeInComposer(page, '이 강의와 함께 @세포');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await clearComposer(page);
    await typeInComposer(page, '@세포');
    await expect(options(page)).toHaveCount(6);
    for (const [name, id] of [['same-file', ids.copy], ['missing', ids.gone]] as const) {
      await shootHoverBoth(s, { name: `picker-tip-${name}`, what: `③ the tooltip of a row that cannot be taken (${name})`, subjects: [['the row', optionOf(page, id)]], scroll: false }, () => optionOf(page, id));
    }
    await page.mouse.move(2, 2);
    await clearComposer(page);
    await blur(page);
    await shootBoth(s, { name: 'materials-pending', what: '③ the materials row with a material that waits for the first question: A and B', subjects: [['the row', page.getByTestId('materials-row')]] });

    // Nothing matches; five materials make the picker say so.
    await typeInComposer(page, '@없는낱말');
    await expect(note).toHaveText('맞는 자료가 없습니다');
    await shootBoth(s, { name: 'picker-none', what: '③ a query nothing matches: the line that says so', subjects: [['the picker', picker(page)]], park: false });
    await clearComposer(page);
    for (const [q, id] of [['@세포막 강의 녹음', ids.audio], ['@세포 신호 전달', ids.review], ['@신호 증폭', ids.model]] as const) {
      await typeInComposer(page, q);
      await cursorTo(page, id);
      await page.keyboard.press('Tab');
      await expect(picker(page)).toHaveCount(0);
    }
    await typeInComposer(page, '@');
    await expect(note).toHaveText('자료는 다섯 개까지 더할 수 있습니다');
    await shootBoth(s, { name: 'picker-full', what: '③ five materials: the picker says no more can be added', subjects: [['the picker', picker(page)]], park: false });
    await clearComposer(page);
    await blur(page);
    await shootBoth(s, { name: 'materials-five', what: '③ the materials row of five: A to E, the first with no ×', subjects: [['the row', page.getByTestId('materials-row')]] });
    await expect(mchips(page)).toHaveCount(5);
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeScene(s);
  }
});

test('T1b ③: a session of two materials — the chips\' tooltips, the lecture\'s tab on the same session, a material in the trash and one deleted for good', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  try {
    const conversationId = await sessionWithLecture(page, ids);
    await blur(page);
    await shootHoverBoth(s, { name: 'materials-chip-tooltip', what: '③ the tooltip of B\'s chip: its letter, its title and its kind', subjects: [['the chip', chipOf(page, 'B')]], scroll: false }, () => chipOf(page, 'B').getByTestId('material-chip-body'));
    await shootHoverBoth(s, { name: 'materials-home-tooltip', what: '③ the tooltip of A\'s chip: the material the session was opened for', subjects: [['the chip', chipOf(page, 'A')]], scroll: false }, () => chipOf(page, 'A').getByTestId('material-chip-body'));
    // The keyboard's ring on a chip's body and on its ×, reached from the text area by Shift+Tab (the focus ring is the keyboard's).
    await tutorInput(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeFocused();
    await shootBoth(s, { name: 'materials-focus-remove', what: '③ the keyboard\'s ring on B\'s ×', subjects: [['the row', page.getByTestId('materials-row')]], park: false });
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toBeFocused();
    await shootBoth(s, { name: 'materials-focus-body', what: '③ the keyboard\'s ring on B\'s body', subjects: [['the row', page.getByTestId('materials-row')]], park: false });
    await blur(page);

    // B's tab on the same session: its own × is off there, and says why.
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await videoReady(page);
    await expect.poll(() => shownSession(page)).toBe(conversationId);
    await shootHoverBoth(s, { name: 'materials-remove-tip-tab', what: '③ in B\'s own tab: the × of B is off, its tooltip says the material of the tab cannot be taken out', subjects: [['the chip', chipOf(page, 'B')]], scroll: false }, () => chipOf(page, 'B').getByTestId('material-remove'));
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownSession(page)).toBe(conversationId);

    // The review as C of the session: in the trash its chip says so, deleted for good it is kept as 삭제된 자료.
    await typeInComposer(page, '@세포 신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await expect(chipOf(page, 'C')).toBeVisible();
    await askInComposer(page, '리뷰와 함께 묻습니다.');
    await trashItems(page, [ids.review]);
    await expect(chipOf(page, 'C')).toHaveAttribute('data-state', 'trashed');
    await blur(page);
    await shootHoverBoth(s, { name: 'materials-trashed', what: '③ a material of the session in the trash: its chip says 휴지통에 있음, no ×, its body off', subjects: [['the chip', chipOf(page, 'C')]], scroll: false }, () => chipOf(page, 'C').getByTestId('material-chip-body'));
    expect(await page.evaluate((id) => window.learn.library.purge({ itemIds: [id], collectionIds: [] }), ids.review)).toMatchObject({ ok: true });
    await expect(chipOf(page, 'C')).toHaveAttribute('data-state', 'purged');
    await shootHoverBoth(s, { name: 'materials-deleted', what: '③ a material deleted for good: kept by its title as 삭제된 자료, with the neutral file glyph', subjects: [['the chip', chipOf(page, 'C')]], scroll: false }, () => chipOf(page, 'C').getByTestId('material-chip-body'));
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
    expect(app).toBeDefined();
  } finally {
    await closeScene(s);
  }
});

// ---- ④ an answer across materials -----------------------------------------------------------------------------------------------------

const lastAnswer = (page: Page) => page.locator('[data-testid="tutor-answer"]:visible').last();

/** The review as B and the lecture as C, waiting for the first question. */
async function addReviewAndLecture(s: T1bScene): Promise<void> {
  const { page, ids } = s;
  for (const [q, id] of [['@신호 전달 리뷰', ids.review], ['@세포막 강의', ids.lecture]] as const) {
    await typeInComposer(page, q);
    await cursorTo(page, id);
    await page.keyboard.press('Enter');
    await clearComposer(page);
  }
}

test('T1b ④: an answer across three materials — keyed chips, the tooltips of the reads, "확인 중" while it comes, a material taken out, the reasons of the chips with no source, the notice and the bubble that reads again', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  try {
    await addReviewAndLecture(s);
    // A passage of A's page in a session of three: its chip carries A's letter, and the keyboard's ring.
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const word = (await wordsOf(page, 0))[0]!;
    await select(page, 0, word.from, word.to);
    await expect(chips(page)).toHaveCount(1);
    const decline = page.getByTestId('consent-decline');
    if (await decline.isVisible().catch(() => false)) await decline.click();
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await blur(page);
    await shootBoth(s, { name: 'basket-keyed-chip', what: '④ a passage in a session of several materials: its chip carries A\'s letter', subjects: [['the chip', chips(page)]] });
    await emptyBasket(page);

    await tutorFakeScript(app, 'materials');
    const conversationId = await askInComposer(page, '자료를 하나씩 읽어 주세요.');
    const answer = lastAnswer(page);
    const chip = (key: string) => answer.locator(`[data-testid="cite-chip"][data-key="${key}"]`);
    await expect(chip('B')).toHaveAttribute('data-cite', 'go');
    await expect(chip('C')).toHaveAttribute('data-cite', 'go');
    await blur(page);
    await shootBoth(s, { name: 'multi-answer', what: '④ an answer across three materials: keyed page, paragraph and time chips, the read chips by material', subjects: [['the chips', answer.getByTestId('cite-chip')], ['the tool chips', answer.getByTestId('tool-chip')]] });
    await shootHoverBoth(s, { name: 'multi-cite-tooltip', what: '④ the tooltip of a keyed paragraph chip: letter, title, place', subjects: [['the chip', chip('B')]] }, () => chip('B'));
    await shootHoverBoth(s, { name: 'multi-read-tip-b', what: '④ the tooltip of B\'s read chip', subjects: [['the chip', answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]')]] }, () => answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]'));
    // The keyboard's ring inside a keyed chip, past the letter.
    await chip('B').focus();
    await expect(chip('B')).toBeFocused();
    await shootBoth(s, { name: 'multi-cite-focus', what: '④ the keyboard\'s ring on a keyed cite chip', subjects: [['the chip', chip('B')]], park: false });
    await answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]').focus();
    await shootBoth(s, { name: 'multi-toolchip-focus', what: '④ the keyboard\'s ring on a keyed tool chip', subjects: [['the chip', answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]')]], park: false });
    await blur(page);

    // B's chip brings B's tab to the front on the same session with the paragraph marked there.
    await chip('B').click();
    await expect(readerTab(page, ids.review)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownSession(page)).toBe(conversationId);
    await expect(page.getByTestId('cite-para').first()).toBeVisible();
    await shootBoth(s, { name: 'multi-open-b', what: '④ B\'s tab in front on the same session, the paragraph marked, the chip that sent the reader here ringed', subjects: [['the mark', page.getByTestId('cite-para').first()]], scroll: false, park: false });
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownSession(page)).toBe(conversationId);

    // While an answer comes: keyed chips say 확인 중.
    await tutorFakeScript(app, 'materials');
    const hold = await holdAnswerAfter(app, 6);
    await typeInComposer(page, '한 번 더 읽어 주세요.');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const checking = page.locator('[data-testid="tutor-answer"][data-status="streaming"] [data-testid="cite-chip"][data-cite="checking"]');
    await expect(checking.first()).toBeVisible();
    await blur(page);
    await shootBoth(s, { name: 'multi-checking', what: '④ keyed chips of an answer that is still coming: 확인 중', subjects: [['the chips', checking]] });
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);

    // B leaves: its older chip cannot be pressed and says why; the next answer's cite of it is 출처 없음 with the reason.
    await chipOf(page, 'B').getByTestId('material-remove').click();
    await expect(chipOf(page, 'B')).toHaveCount(0);
    const wasB = page.locator('[data-testid="tutor-answer"]:visible').nth(1).locator('[data-testid="cite-chip"][data-key="B"][data-para="1"]');
    await expect(wasB).toHaveAttribute('data-cite', 'lost');
    await shootHoverBoth(s, { name: 'multi-lost-chip', what: '④ a chip of a material taken out of the session: it keeps its letter, cannot be pressed, says why', subjects: [['the chip', wasB]] }, () => wasB);
    await tutorFakeScript(app, 'unverified');
    await askInComposer(page, '다시 읽어 주세요.');
    const doubt = lastAnswer(page);
    const gone = doubt.locator('[data-testid="cite-chip"][data-key="B"]');
    await expect(gone).toHaveAttribute('data-cite', 'none');
    await shootHoverBoth(s, { name: 'multi-tip-removed', what: '④ 출처 없음 of a material that was taken out', subjects: [['the chip', gone]] }, () => gone);
    const none = doubt.locator('[data-testid="cite-chip"][data-key="F"]');
    await shootHoverBoth(s, { name: 'multi-tip-no-key', what: '④ 출처 없음 of a key the session does not hold', subjects: [['the chip', none]] }, () => none);
    const past = doubt.locator('[data-testid="cite-chip"][data-para="99"]').first();
    await shootHoverBoth(s, { name: 'multi-tip-outside-para', what: '④ 출처 없음 of a paragraph past the page\'s count', subjects: [['the chip', past]] }, () => past);
    const notice = page.getByTestId('tutor-unverified').last();
    await expect(notice).toBeVisible();
    await blur(page);
    await shootBoth(s, { name: 'multi-unverified', what: '④ the notice under an answer with cites that could not be confirmed, with its button', subjects: [['the notice', notice]] });
    await notice.getByTestId('tutor-reground').click();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await blur(page);
    await shootBoth(s, { name: 'multi-reground', what: '④ the bubble the button sent: the places to read first', subjects: [['the bubble', page.getByTestId('tutor-question').last()]] });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeScene(s);
  }
});

// ---- ⑥ the search chips ----------------------------------------------------------------------------------------------------------------

test('T1b ⑥: the search chips — done and its tooltip, running, found nothing, a long query, the limit; the sent list with what was found; the unread places', TAG, async () => {
  const s = await openScene();
  const { app, page } = s;
  try {
    await addReviewAndLecture(s);
    await tutorFakeScript(app, 'search');
    await askInComposer(page, '세포 신호');
    let answer = lastAnswer(page);
    const found = answer.locator('[data-testid="tool-chip"][data-kind="search"]');
    await expect(found).toHaveCount(1);
    await expect.poll(async () => (await answer.getByTestId('cite-chip').evaluateAll((els) => els.map((e) => e.getAttribute('data-cite')))).includes('none')).toBe(true);
    await blur(page);
    await shootBoth(s, { name: 'search-done', what: '⑥ a search that found places: its chip with their number, the places cited and not read marked 출처 없음', subjects: [['the chip', found], ['the cites', answer.getByTestId('cite-chip')]] });
    await shootHoverBoth(s, { name: 'search-tooltip', what: '⑥ the tooltip of the search chip', subjects: [['the chip', found]] }, () => found);
    const lead = answer.locator('[data-testid="cite-chip"][data-cite="none"][data-para]').first();
    await shootHoverBoth(s, { name: 'search-lead-tooltip', what: '⑥ the tooltip of a place that was found and not read', subjects: [['the chip', lead]] }, () => lead);
    await page.getByTestId('sent-scope').last().click();
    const list = page.getByTestId('sent-scope-list').last();
    await expect(list.getByTestId('sent-scope-found')).toHaveCount(1);
    await shootBoth(s, { name: 'search-sent-list', what: '⑥ the sent list: the materials by letter, what was read of each and what was found', subjects: [['the list', list]] });
    await page.getByTestId('sent-scope').last().click();

    await askInComposer(page, '존재하지않는검색어');
    answer = lastAnswer(page);
    const none = answer.locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(none).toBeVisible();
    await blur(page);
    await shootBoth(s, { name: 'search-none', what: '⑥ a search that found nothing: the chip says 찾은 곳 없음 and the list has no 찾은 것', subjects: [['the chip', none]] });
    const longQuery = '없는말'.repeat(50);
    await askInComposer(page, longQuery);
    const long = lastAnswer(page).locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(long).toHaveAttribute('data-cut', '');
    await blur(page);
    await shootBoth(s, { name: 'search-long', what: '⑥ a query of 150 letters: the chip stays inside the bubble, the query cut, the outcome whole', subjects: [['the chip', long]] });
    await shootHoverBoth(s, { name: 'search-long-tooltip', what: '⑥ the long query\'s whole label in its tooltip', subjects: [['the chip', long]] }, () => long);
    await askInComposer(page, '세포 신호 #search-11');
    const limit = lastAnswer(page).locator('[data-testid="tool-chip"][data-kind="searchLimit"]');
    await expect(limit).toBeVisible();
    await blur(page);
    await shootHoverBoth(s, { name: 'search-limit-tooltip', what: '⑥ a search that ran out of its ten: the neutral chip and its tooltip', subjects: [['the chip', limit]] }, () => limit);

    // A search on its way: the fake is held at its call.
    await nextFakeScript(page, app, 'search');
    const hold = await holdAtTool(app, 'search_materials');
    await typeInComposer(page, '세포 신호');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const running = page.locator('[data-testid="tutor-answer"]:visible [data-testid="tool-chip"][data-kind="searching"]');
    await expect(running).toHaveCount(1);
    await blur(page);
    await shootBoth(s, { name: 'search-running', what: '⑥ a search on its way: its chip says 찾는 중 with a spinner', subjects: [['the chip', running]] });
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeScene(s);
  }
});

// ---- ⑨ the transcript's marks, the bar, the audio's sentence now ------------------------------------------------------------------------

interface RecordingScene extends Session {
  dir: string;
  itemId: string;
}

/** A recording with its Korean subtitles open at the window the display gives, the consent given and the fake chosen: the tutor on a new empty session, the transcript beside it. */
async function openRecording(file: string): Promise<RecordingScene> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-t1b-shots-'));
  let s: Session;
  try {
    s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '', TZ: 'Asia/Seoul' }, colorScheme: null });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const t = Object.assign(s, { dir, itemId: '' });
  try {
    await tutorFakeScript(t.app, 'answer');
    const item = await importRecording(t.page, file, LECTURE_KO);
    t.itemId = item.id;
    await openItem(t.page, path.basename(file, path.extname(file)));
    await videoReady(t.page);
    await consentAndChoose(t.page, 'fake');
    await runMenuCommand(t.app, 'view.inspectorTutor');
    const room = await displayRoom(t.app);
    await (await mainWindow(t.app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [Math.min(1440, room.width), room.height] as const);
    await expect(t.page.getByTestId('tutor-empty')).toBeVisible();
    await expect(t.page.getByTestId('cue-row').first()).toBeVisible();
    if (IS_MAC) {
      await focusApp(t.app);
      await movePointer(512, 620);
    }
    return t;
  } catch (e) {
    await closeSingle(t);
    throw e;
  }
}

test('T1b ⑨: a video\'s transcript — rows marked beside the current one, the bar, the chip of a run, its panel, the bar while an answer comes, 960 with the slot folded; two screens in the basket', TAG, async () => {
  const s = await openRecording(LECTURE);
  const { app, page } = s;
  const row = (n: number) => page.locator(`[data-testid="cue-row"][data-index="${n}"]`);
  const bar = page.getByTestId('transcript-attach');
  const marked = page.locator('[data-testid="cue-row"][aria-selected="true"]');
  try {
    await expect(bar).toHaveText(nb('문장 붙이기'));
    await row(1).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked).toHaveCount(3);
    await expect(row(0)).toHaveAttribute('data-current', 'true');
    await shootBoth(s, { name: 'cues-mark-beside-current', what: '⑨ three rows marked as one shape beside the sentence that is current: the two fills side by side, the bar saying 문장 3개 붙이기', subjects: [['the rows', marked], ['the bar', bar]], park: false });
    await shootHoverBoth(s, { name: 'cues-bar-tooltip', what: '⑨ the bar\'s tooltip with its key', subjects: [['the bar', bar]] }, () => bar);
    await bar.click();
    await expect(chips(page)).toHaveCount(1);
    const body = chips(page).first().getByTestId('passage-chip-body');
    await expect(body).toContainText('0:04–0:15');
    await blur(page);
    await shootBoth(s, { name: 'cues-chip-in-composer', what: '⑨ a run of sentences in the composer: its clocks and its words', subjects: [['the chip', chips(page)]] });
    await shootHoverBoth(s, { name: 'cues-chip-tooltip', what: '⑨ the tooltip of a run\'s chip', subjects: [['the chip', chips(page)]] }, () => body);
    await body.click();
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await shootBoth(s, { name: 'cues-question-panel', what: '⑨ the question panel of a run of sentences: its head and its placeholder', subjects: [['the panel', page.getByTestId('passage-question')]], park: false });
    await page.keyboard.insertText('이 대목은 왜 이렇게 설명하나요?');
    await page.keyboard.press('Enter');
    await expect(body).toContainText('‘이 대목은 왜 이렇게 설명하나요?’');
    await blurChipBody(page, body);
    await shootBoth(s, { name: 'cues-chip-asked', what: '⑨ the chip of a run that asks', subjects: [['the chip', chips(page)]] });

    // The bar is off while an answer comes, with its reason.
    await tutorFakeScript(app, 'hang');
    await tutorInput(page).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    await expect(bar).toHaveAttribute('aria-disabled', 'true');
    await shootHoverBoth(s, { name: 'cues-bar-answering-tooltip', what: '⑨ the bar while an answer comes: off, its reason in the tooltip', subjects: [['the bar', bar]] }, () => bar);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await tutorFakeScript(app, 'answer');

    // Two screens in the basket, numbered, each with its thumbnail.
    await seekVideo(page, 12);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(1);
    await seekVideo(page, 20);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(2);
    await expect(chips(page).nth(1).getByTestId('passage-thumb')).toBeVisible();
    await blur(page);
    await shootBoth(s, { name: 'video-two-frames', what: '⑨ the screen taken twice: two numbered chips, each with its thumbnail and its time', subjects: [['the chips', chips(page)]] });
    await emptyBasket(page);

    // 960 wide with the slot folded: the bar is still there with three rows marked.
    const room = await displayRoom(app);
    if (room.width >= 960) {
      await (await mainWindow(app)).evaluate((w) => w.setContentSize(960, w.getContentSize()[1]!));
      await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(960);
      // The window folds the tutor: beside the sidebar's 240, 960 leaves 720, less than the reader's 440 and the tutor's 320. innerWidth
      // changes before the shell is drawn for it: read 2 ms after the resize, data-inspector was still 1440's 'shown', and ⌥⌘I at 960
      // showed the folded tutor on demand, folding the sidebar for it (spec 8.10; CI 47986700431). The fold is waited for, not toggled.
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
      await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'shown');
      await row(2).focus();
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowDown');
      await expect(marked).toHaveCount(3);
      await shootBoth(s, { name: 'cues-960-folded-marked', what: '⑨ 960 wide with the tutor folded: the bar still there, three rows marked', subjects: [['the bar', bar], ['the rows', marked]], park: false });
    } else skipped('⑨ 960 with the slot folded', `the display leaves the window ${room.width} px, under 960`);
  } finally {
    await closeSingle(s);
  }
});

test('T1b ⑨: an audio\'s 지금 문장 붙이기 — the menu name and the chip the key makes', TAG, async () => {
  const s = await openRecording(path.join(FIXTURES, 'lecture-60s.mp3'));
  const { app, page } = s;
  try {
    // A cue is on at 1 s.
    await page.evaluate(() => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="audio"]') as HTMLMediaElement).currentTime = 1));
    await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="audio"]') as HTMLMediaElement).currentTime)).toBeGreaterThan(0.9);
    await expect.poll(async () => (await page.locator('[data-testid="cue-row"][data-current="true"]').count())).toBeGreaterThan(0);
    await shootBoth(s, { name: 'audio-attach-now', what: '⑨ an audio with a sentence on: the transcript\'s current row (the menu says 지금 문장 붙이기)', subjects: [['the transcript', page.getByTestId('transcript')]] });
    await runMenuAccelerator(app, 'tutor.attach');
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page).first().getByTestId('passage-chip-body')).toContainText('0:00 · 세포막은 물질의 출입을 조절합니다.');
    await blur(page);
    await shootBoth(s, { name: 'audio-cue-chip', what: '⑨ the sentence now in the basket: one clock and its words', subjects: [['the chip', chips(page)]] });
  } finally {
    await closeSingle(s);
  }
});

// ---- ⑤ the paragraph's mark ------------------------------------------------------------------------------------------------------------

/** The second paragraph of paragraphs.pdf's page 1 (its lines end "infor-" / "mation"): selecting it puts that paragraph in the basket. */
const SECOND = 'Because each step can amplify the one before it';

/** Selects the words of the page from `from` to the end of `to` and waits for the passage chip. */
async function attachFromTo(page: Page, from: string, to: string, count: number, pageIndex = 0): Promise<void> {
  const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), pageIndex);
  const start = text.indexOf(from);
  const end = text.indexOf(to) + to.length;
  expect(start, `"${from}" is on the page`).toBeGreaterThanOrEqual(0);
  await select(page, pageIndex, start, end);
  await expect(chips(page)).toHaveCount(count);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(page.getByTestId('selection-popup')).toHaveCount(0);
}

test('T1b ⑤: a paragraph chip and its mark — the chip, its tooltip, the mark of a paragraph that crosses a hyphen, the mark fading, the fall back to the page\'s outline', TAG, async () => {
  const s = await openSingle(path.join(FIXTURES, 'paragraphs.pdf'), 'paragraphs');
  const { app, page } = s;
  try {
    await tutorFakeScript(app, 'passages');
    await attachFromTo(page, SECOND, 'that began it.', 1);
    await askInComposer(page, '이 문단을 설명해 주세요.');
    const chip = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="2"]').last();
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await expect(chip).toHaveText('1쪽 ¶2');
    await blur(page);
    await shootBoth(s, { name: 'para-chip-normal', what: '⑤ the answer\'s paragraph chip "1쪽 ¶2", one material: no letter', subjects: [['the chip', chip]] });
    await shootHoverBoth(s, { name: 'para-chip-tooltip', what: '⑤ the tooltip of a paragraph chip: 1쪽 문단 2로 이동', subjects: [['the chip', chip]] }, () => chip);
    await chip.click();
    await expect(page.getByTestId('cite-para')).toHaveCount(3);
    await expect(page.locator('.pdfViewer .page.cite-page'), 'the page is not outlined where the paragraph is marked').toHaveCount(0);
    await shootBoth(s, { name: 'para-one-column', what: '⑤ the paragraph pressed: its three lines marked across the hyphen join, one bar, the chip the current one', subjects: [['the mark', page.getByTestId('cite-para').first()]], scroll: false }, async () => {
      // The mark stands 3 s: it is drawn again for the second theme.
      if ((await page.getByTestId('cite-para').count()) === 0) await chip.click();
      await expect(page.getByTestId('cite-para')).toHaveCount(3);
    });
    // The fade is 300 ms: its middle is shown by holding the layer at half strength.
    await chip.click();
    await expect(page.getByTestId('cite-para')).toHaveCount(3);
    await page.locator('.pdfViewer .cite-para-layer').evaluate((el) => {
      el.style.transition = 'none';
      el.style.opacity = '0.5';
    });
    await shootBoth(s, { name: 'para-fading', what: '⑤ the mark half way through its fade (the layer held at half strength)', subjects: [['the mark', page.getByTestId('cite-para').first()]], scroll: false, park: false }, async () => {
      await page.locator('.pdfViewer .cite-para-layer').evaluate((el) => {
        el.style.transition = 'none';
        el.style.opacity = '0.5';
      });
    });
    await expect(page.getByTestId('cite-para')).toHaveCount(0, { timeout: 8_000 });

    // The stored text of the page written again: the paragraph no longer matches, so the page's outline stands instead of a false mark.
    const sha = await shaOf(page, s.itemId);
    const { replacePageText } = await import('../e2e/helpers');
    await replacePageText(app, { sha256: sha, pageIndex: 0, text: 'Z'.repeat(2_000) });
    await askInComposer(page, '다시 한 번 설명해 주세요.');
    const again = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="2"]').first();
    await again.click();
    await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(1);
    await expect(page.getByTestId('cite-para')).toHaveCount(0);
    await shootBoth(s, { name: 'para-fallback', what: '⑤ the paragraph that no longer matches the page: the page\'s outline stands, no false mark', subjects: [['the outline', page.locator('.pdfViewer .page.cite-page')]], scroll: false }, async () => {
      if ((await page.locator('.pdfViewer .page.cite-page').count()) === 0) await again.click();
      await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(1);
    });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeSingle(s);
  }
});

test('T1b ⑤: a paragraph that runs from one column into the next, marked in both; an answer whose every cite lies outside', TAG, async () => {
  const s = await openSingle(path.join(FIXTURES, 'columns.pdf'), 'columns');
  const { app, page } = s;
  try {
    await tutorFakeScript(app, 'passages');
    await attachFromTo(page, 'Step 1 of the chain', 'Step 1 of the chain', 1);
    await askInComposer(page, '이 문단을 설명해 주세요.');
    const chip = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="1"]').last();
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await chip.click();
    await expect(page.locator('.pdfViewer .cite-para-bar')).toHaveCount(2);
    await shootBoth(s, { name: 'para-two-column', what: '⑤ a paragraph across two columns: each column\'s part marked with its own bar', subjects: [['the mark', page.getByTestId('cite-para').first()]], scroll: false }, async () => {
      if ((await page.getByTestId('cite-para').count()) === 0) await chip.click();
      await expect(page.locator('.pdfViewer .cite-para-bar')).toHaveCount(2);
    });
    // The one-page document: past its end and past its paragraph count there is nothing inside to read again.
    await tutorFakeScript(app, 'unverified');
    await nextFakeScript(page, app, 'unverified');
    await askInComposer(page, '이 문서를 설명해 주세요.');
    const notice = page.getByTestId('tutor-unverified').last();
    await expect(notice).toHaveAttribute('data-form', 'outside');
    await expect(notice.getByTestId('tutor-reground')).toHaveCount(0);
    await blur(page);
    await shootBoth(s, { name: 'multi-unverified-all-outside', what: '⑤ an answer whose every cite lies outside: the notice says so and offers nothing to read again', subjects: [['the notice', notice]] });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeSingle(s);
  }
});

// ---- ⑦ the palette's sessions ----------------------------------------------------------------------------------------------------------

const sessionRows = (page: Page) => page.getByTestId('palette-session');
const rowOf = (page: Page, id: string) => page.locator(`[data-testid="palette-session"][data-conversation-id="${id}"]`);

async function openPalette(page: Page, app: ElectronApplication, query: string): Promise<void> {
  await runMenuCommand(app, 'app.palette');
  await page.getByTestId('palette-input').fill(query);
}
async function closePalette(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('palette')).toHaveCount(0);
}

test('T1b ⑦: ⌘K with sessions — the group of a query, its rows by name and first question, the several-material row, the fake agent\'s, the cursor on a session, sessions alone, a long home at 1024, nothing found', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  try {
    const one = async (o: Parameters<typeof seedSessions>[1]) => (await seedSessions(app, o)).conversationIds[0]!;
    const base = { sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0 } as const;
    const a = await one({ ...base, itemId: ids.home, agent: 'claude', questions: ['세포 신호를 세 줄로 정리해 주세요'] });
    await one({ ...base, itemId: ids.home, agent: 'claude', questions: ['신호 전달 경로가 궁금합니다'], searchable: ['세포 안에서 일어나는 일입니까'] });
    const c = await one({ ...base, itemId: ids.lecture, questions: ['세포막 강의 요약'] });
    const e = await one({ ...base, itemId: ids.home, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['세포 세 자료 비교'] });
    await one({ ...base, itemId: ids.home, agent: 'claude', questions: ['세포 지난 질문'], startedAt: '2026-10-12T12:00:00.000Z' });
    await one({ ...base, itemId: ids.home, agent: 'claude', questions: ['증폭 배율은 어떻게 정해집니까'] });

    await libraryTab(page).click();
    await openPalette(page, app, '배율');
    await expect(sessionRows(page)).toHaveCount(1);
    await expect(page.getByTestId('palette-result')).toHaveCount(0);
    await shootBoth(s, { name: 'palette-sessions-only', what: '⑦ ⌘K with a word only a session holds: the 세션 group, then the search row under 명령', subjects: [['the palette', page.getByTestId('palette')]], park: false });
    await closePalette(page);

    await openPalette(page, app, '세포');
    await expect(sessionRows(page)).toHaveCount(5);
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    await shootBoth(s, { name: 'palette-sessions-fake', what: '⑦ ⌘K 세포: materials, then five sessions — the name marked, a first-question-only match unmarked, the fake agent\'s labelled, the older day by its date, the search row last', subjects: [['the palette', page.getByTestId('palette')]], park: false });
    await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await expect(rowOf(page, e)).toHaveAttribute('data-focused', 'true');
    await shootBoth(s, { name: 'palette-sessions-multi', what: '⑦ the cursor on the session of several materials: its home and 외 2개, ↩ and 열기 in the foot', subjects: [['the row', rowOf(page, e)]], park: false });
    for (let i = 0; i < 1; i++) await page.keyboard.press('ArrowDown');
    await expect(rowOf(page, c)).toHaveAttribute('data-focused', 'true');
    await shootBoth(s, { name: 'palette-sessions-focus', what: '⑦ the cursor on the fake agent\'s session of the recording', subjects: [['the row', rowOf(page, c)]], park: false });
    expect(a).toBeTruthy();
    await closePalette(page);

    // The mixed query: a command and a material beside the session.
    await one({ ...base, itemId: ids.home, agent: 'claude', questions: ['설정 화면은 어디에 있나요'] });
    await openPalette(page, app, '설정');
    await expect(page.locator('[data-testid="palette-item"][data-command-id="app.settings"]')).toBeVisible();
    await expect(sessionRows(page)).toHaveCount(1);
    await shootBoth(s, { name: 'palette-mixed', what: '⑦ ⌘K 설정: a command, and the group of sessions when one holds the word, with the headless search row', subjects: [['the palette', page.getByTestId('palette')]], park: false });
    await closePalette(page);

    // The 1024 window with a long home: the home gives way, 외 2개 and the day stay whole.
    const room = await displayRoom(app);
    const height = Math.min(768, room.height);
    if (room.width >= 1024) {
      await resize(s, 1024, height);
      const LONG = '분자생물학 6장 · 신호 전달과 세포 안의 증폭 경로를 다루는 아주 긴 제목의 장 개요와 연습 문제 모음';
      await seedMetadata(page, ids.home, {}, LONG);
      await openPalette(page, app, '세포 세 자료');
      await expect(sessionRows(page)).toHaveCount(1);
      await shootBoth(s, { name: 'palette-sessions-1024', what: '⑦ a long home title at 1024: it gives way, 외 2개 and the day stay whole, the name keeps its share', subjects: [['the row', sessionRows(page)]], park: false });
      await closePalette(page);
    } else skipped('⑦ the palette at 1024', `the display leaves the window ${room.width} px, under 1024`);

    await createCollection(page, '세포 모음');
    await openPalette(page, app, '없는말없는말');
    await expect(page.getByTestId('palette-empty')).toBeVisible();
    await expect(sessionRows(page)).toHaveCount(0);
    await shootBoth(s, { name: 'palette-sessions-none', what: '⑦ a query nothing holds: the notice that has always been, no session row', subjects: [['the notice', page.getByTestId('palette-empty')]], park: false });
    await closePalette(page);
  } finally {
    await closeScene(s);
  }
});

// ---- ⑧ the session lists ---------------------------------------------------------------------------------------------------------------

test('T1b ⑧: the session lists by material — the reader pane with a row of several materials and its tooltip, a recording\'s pane, the library\'s groups', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  try {
    await addReviewAndLecture(s);
    const fake = await askInComposer(page, '세 자료를 함께 읽어 주세요.');
    const { conversationIds: [t] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['다른 에이전트의 세 자료 질문'] });
    const { conversationIds: [w] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', questions: ['A만 있는 지난 질문'], startedAt: new Date(Date.now() - 26 * 3600_000).toISOString() });
    const rows = (group: string) => page.getByTestId(group).getByTestId('session-row');
    const rowIn = (group: string, id: string) => page.getByTestId(group).locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(3);
    await blur(page);
    await shootBoth(s, { name: 'sessions-reader-multi', what: '⑧ the reader\'s 세션 pane: the fake agent\'s session of three materials (flask), another agent\'s of three (two bubbles), one of A alone', subjects: [['the rows', rows('reader-sessions')]] });
    await shootHoverBoth(s, { name: 'sessions-reader-multi-tip', what: '⑧ the tooltip of the row of three materials: the agent, the time, 자료 3개', subjects: [['the row', rowIn('reader-sessions', t!)]] }, () => rowIn('reader-sessions', t!));
    await rowIn('reader-sessions', t!).click();
    await expect(rowIn('reader-sessions', t!)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownSession(page)).toBe(t);
    await shootBoth(s, { name: 'sessions-reader-selected', what: '⑧ the row the tutor shows is the selected one', subjects: [['the rows', rows('reader-sessions')]] });
    expect([fake, w].every(Boolean)).toBe(true);

    // The lecture's tab lists the two sessions that hold it.
    await chipOf(page, 'C').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(2);
    await blur(page);
    await shootBoth(s, { name: 'sessions-time-reader', what: '⑧ a recording\'s 세션 pane: the same sessions that hold it', subjects: [['the rows', rows('reader-sessions')]] });

    // The library: one group per material, the session under each of them.
    await libraryTab(page).click();
    const section = page.getByTestId('library-sessions');
    await expect(section.getByTestId('session-group')).toHaveCount(3);
    await blur(page);
    await shootBoth(s, { name: 'sessions-library-groups', what: '⑧ the library\'s 세션 section: one group per material, the several-material sessions under each of theirs', subjects: [['the section', section]] });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeScene(s);
  }
});

// ---- ⑩ the narrow windows ---------------------------------------------------------------------------------------------------------------

test('T1b ⑩: the full composer — five materials, eight passages, the four buttons — at the tutor\'s 380, 344 and 320, and 960 folded and shown', TAG, async () => {
  const s = await openScene();
  const { page, ids } = s;
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    for (const [q, id] of [['@세포막 강의 녹음', ids.audio], ['@세포 신호 전달', ids.review], ['@신호 증폭', ids.model], ['@강의 04', ids.lecture4]] as const) {
      await typeInComposer(page, q);
      await cursorTo(page, id);
      await page.keyboard.press('Tab');
      await expect(picker(page)).toHaveCount(0);
    }
    await expect(mchips(page)).toHaveCount(5);
    const words = (await wordsOf(page, 0)).slice(0, 8);
    for (const [i, w] of words.entries()) {
      await select(page, 0, w.from, w.to);
      await expect(chips(page)).toHaveCount(i + 1);
    }
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    await blur(page);
    const room = await displayRoom(s.app);
    const slot = async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0);
    for (const [label, width, expected] of [['380', 1440, 380], ['344', 1024, 344], ['320', 1000, 320]] as const) {
      if (room.width < width) {
        skipped(`⑩ the full composer at the tutor's ${label}`, `the display leaves the window ${room.width} px, under ${width}`);
        continue;
      }
      await resize(s, width);
      await expect.poll(slot).toBe(expected);
      await shootBoth(s, { name: `narrow-w${label}`, what: `⑩ the full composer at the tutor's ${label}: five materials, eight passages, the four buttons, nothing past the edge`, subjects: [['the composer', page.getByTestId('tutor-composer')]] });
    }
    if (room.width >= 960) {
      await resize(s, 960);
      await expect.poll(() => page.getByTestId('shell').getAttribute('data-inspector')).toBe('hidden');
      await shootBoth(s, { name: 'narrow-w960-folded', what: '⑩ 960: the tutor folded, the reader whole', subjects: [['the reader', page.getByTestId('reader-toolbar')]], scroll: false });
      await runMenuCommand(s.app, 'view.toggleInspector');
      await expect.poll(() => page.getByTestId('shell').getAttribute('data-inspector')).toBe('shown');
      await shootBoth(s, { name: 'narrow-w960-open', what: '⑩ 960 with the tutor shown on demand: 380 wide, the composer whole', subjects: [['the composer', page.getByTestId('tutor-composer')]] });
    } else skipped('⑩ the composer at 960', `the display leaves the window ${room.width} px, under 960`);
  } finally {
    await closeScene(s);
  }
});

// ---- ⑪ the consent card and the chooser -------------------------------------------------------------------------------------------------

test('T1b ⑪: the consent card at 380 and 320, the chooser at 344 with 연결 도구 whole', TAG, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-t1b-shots-'));
  const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '', TZ: 'Asia/Seoul' }, colorScheme: null });
  const { app, page } = s;
  try {
    const [paper] = await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    expect(paper).toBeDefined();
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    const room = await displayRoom(app);
    await resize(s, Math.min(1440, room.width), room.height);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    const card = page.getByTestId('tutor-consent');
    const panel = async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0);
    const w1 = await panel();
    await shootBoth(s, { name: `consent-${w1}`, what: `⑪ the consent card at the tutor's ${w1}: the changed lines about what is sent and what is not`, subjects: [['the card', card]] });
    // R-D40: the card at 380 is a 344 panel on a display under 1060 wide; the 320 card needs a 1000 wide window.
    if (w1 !== 380) skipped('⑪ the consent card at 380', `the display leaves the window ${room.width} px, under 1060: the card is shown at ${w1}`);
    if (room.width >= 1000) {
      await resize(s, 1000);
      await expect.poll(panel).toBe(320);
      await shootBoth(s, { name: 'consent-320', what: '⑪ the same card at the tutor\'s 320 (a 1000 wide window)', subjects: [['the card', card]] });
    } else skipped('⑪ the consent card at 320', `the display leaves the window ${room.width} px, under 1000`);
    await resize(s, Math.min(1024, room.width));
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    const claudeFlag = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]')).getByTestId('agent-flag');
    await expect(claudeFlag).toHaveText(/\S/);
    await expect(page.getByTestId('agent-searching')).toHaveCount(0);
    await page.getByTestId('agent-dev-group').getByTestId('agent-row').click();
    await blur(page);
    const w2 = await panel();
    await shootBoth(s, { name: `chooser-w${w2}`, what: `⑪ the agent chooser at the tutor's ${w2}: the connection tool's name ("연결 도구") whole`, subjects: [['the agents', page.getByTestId('agent-row')], ['시작', page.getByTestId('agent-start')]] });
  } finally {
    await s.app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- ① the mixed basket, the bubble and its sent line -----------------------------------------------------------------------------------

test('T1b ①: a basket of spans, a region, sentences and a screen across a PDF and a recording; sent, the bubble with what asks, the sent line and its list, folded and unfolded; an agent that takes no pictures', TAG, async () => {
  const s = await openScene();
  const { app, page, ids } = s;
  const row = (n: number) => page.locator(`[data-testid="cue-row"][data-index="${n}"]`);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    // @ adds the lecture to a new session; its first question makes the session (A and B).
    await typeInComposer(page, '@세포막 강의');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    const conversationId = await askInComposer(page, '먼저 두 자료를 나란히 보겠습니다.');
    await page.getByTestId('tutor-new-session').isVisible().catch(() => false);

    // The PDF tab: two spans and a region; the lecture's tab (its chip opens it on the same session): a run of sentences and a screen.
    const words = await wordsOf(page, 0);
    await select(page, 0, words[0]!.from, words[0]!.to);
    await expect(chips(page)).toHaveCount(1);
    const decline = page.getByTestId('consent-decline');
    if (await decline.isVisible().catch(() => false)) await decline.click();
    const second = (await wordsOf(page, 1))[0]!;
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(2);
    await select(page, 0, words[4]!.from, words[4]!.to);
    await expect(chips(page)).toHaveCount(3);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await goToPage(page, 1);
    await attachRegion(page, 1, [40, 560], [330, 380]);
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await videoReady(page);
    await expect.poll(() => shownSession(page)).toBe(conversationId);
    await row(0).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.locator('[data-testid="transcript-attach"]').click();
    await expect(chips(page)).toHaveCount(5);
    await seekVideo(page, 12);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(6);
    await blur(page);
    await shootBoth(s, { name: 'basket-six-across-tabs', what: '① the basket of six across two tabs: three spans, a region, a run of sentences and a screen — numbered, with their kinds, thumbnails and the letters of their materials', subjects: [['the chips', chips(page)]] });
    await shootHoverBoth(s, { name: 'basket-frame-tooltip', what: '① the tooltip of the screen\'s chip', subjects: [['the chip', chips(page).last()]] }, () => chips(page).last().getByTestId('passage-chip-body'));

    // Back in the PDF tab: one span off, the five that stay renumbered, three of them asking.
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownSession(page)).toBe(conversationId);
    await chips(page).nth(2).getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(5);
    const asks = ['첫 구간은 무슨 뜻인가요?', '둘째 쪽의 구간은 왜 나오나요?', '이 영역은 무엇을 그린 건가요?'];
    for (const [i, q] of asks.entries()) await askAbout(page, chips(page).nth(i), q);
    await expect(tutorInput(page)).toHaveAttribute('placeholder', '전체 질문 — 비워 두어도 됩니다');
    await blur(page);
    await shootBoth(s, { name: 'basket-asked-three', what: '① five passages, three of them asking: the icon and the question on each label, the text area saying the overall question may stay empty, 보내기 on', subjects: [['the chips', chips(page)], ['보내기', page.getByTestId('tutor-send')]] });

    // Sent: the bubble holds what asks and folds the rest; the sent line counts them; its list names the kinds.
    await nextFakeScript(page, app, 'passages');
    await tutorInput(page).click();
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    await expect(chips(page)).toHaveCount(0);
    const question = page.getByTestId('tutor-question').last();
    await expect(question.getByTestId('sent-scope')).toHaveText(nb('구간 3 · 그림 2 · 자료 2'));
    await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = el.scrollHeight));
    await blur(page);
    const more = question.getByTestId('bubble-passages-more');
    if ((await more.count()) > 0) {
      await shootBoth(s, { name: 'bubble-folded', what: '① the bubble of five passages: the ones that ask shown, "붙인 것 N개 더 보기" for the rest', subjects: [['the bubble', question]] });
      await more.click();
      await shootBoth(s, { name: 'bubble-unfolded', what: '① the same bubble unfolded: every passage, 접기', subjects: [['the bubble', question]] });
      await more.click();
    }
    await question.getByTestId('sent-scope').click();
    await expect(question.getByTestId('sent-scope-list')).toBeVisible();
    await shootBoth(s, { name: 'basket-sent-five', what: '① the bubble and its sent line "구간 3 · 그림 2 · 자료 2" with its list open: each passage by its number, its kind and its question', subjects: [['the bubble', question], ['the list', question.getByTestId('sent-scope-list')]] });
    await question.getByTestId('sent-scope').click();

    // An agent that takes no pictures: the list says the picture was not sent.
    await nextFakeScript(page, app, 'no-image');
    await goToPage(page, 1);
    await attachRegion(page, 1, [40, 560], [330, 380]);
    await select(page, 0, words[2]!.from, words[2]!.to);
    await expect(chips(page)).toHaveCount(2);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await askInComposer(page, '그림을 보냈나요?');
    const last = page.getByTestId('tutor-question').last();
    await last.getByTestId('sent-scope').click();
    await expect(last.getByTestId('sent-scope-passage').filter({ hasText: '그림은 보내지 못함' })).toHaveCount(1);
    await blur(page);
    await shootBoth(s, { name: 'bubble-no-image-list', what: '① an agent that takes no pictures: the sent list says "그림은 보내지 못함" for the region', subjects: [['the bubble', last], ['the list', last.getByTestId('sent-scope-list')]] });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await closeScene(s);
  }
});

// ---- P-23: the paragraphs of the first page of each generated PDF, all marked in one picture ---------------------------------------------

/** The six generated PDFs of P-23, by file. */
const PARAGRAPH_PDFS = ['paper-100.pdf', 'paragraphs.pdf', 'figure.pdf', 'injection.pdf', 'korean.pdf', 'search-30.pdf'] as const;
/** A page's paragraph count where the fixture pins it (spec 17.1: paragraphs.pdf's first page holds five). */
const PARAGRAPH_COUNT: Partial<Record<(typeof PARAGRAPH_PDFS)[number], number>> = { 'paragraphs.pdf': 5 };

/**
 * Page 1 of the open PDF with every one of its stored paragraphs marked, one colour and its number each, in one picture of the page: the
 * ranges of the paragraphs come from main's store, are selected in the reader's own text layer to read their line boxes, and are drawn
 * over the page; the selection is let go in the same step, so no passage is attached.
 */
async function markParagraphs(page: Page, list: ReadonlyArray<{ index: number; from: number; to: number; text: string }>): Promise<{ drawn: number; found: Array<{ index: number; at: number; rects: number }> }> {
  return page.evaluate(async (paras) => {
    const probe = window.__learnPdf!;
    const text = await probe.pageText(0);
    // The layer's text keeps its line ends and hyphens where the stored text turned them into spaces and joins: both are compared with their white
    // space collapsed, and a place of the collapsed text is mapped back to the layer's.
    const collapse = (raw: string): { norm: string; map: number[] } => {
      let norm = '';
      const map: number[] = [];
      for (let i = 0; i < raw.length; i++) {
        const space = /\s/u.test(raw[i]!);
        if (space && (norm === '' || norm.endsWith(' '))) continue;
        norm += space ? ' ' : raw[i]!;
        map.push(i);
      }
      return { norm, map };
    };
    const layerText = collapse(text);
    const pageEl = document.querySelector<HTMLElement>('.pdfViewer .page[data-page-number="1"]')!;
    pageEl.style.position = 'relative';
    const layer = document.createElement('div');
    layer.setAttribute('data-testid', 'evidence-paragraph-marks');
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:50';
    let drawn = 0;
    const found: Array<{ index: number; at: number; rects: number }> = [];
    for (const p of paras) {
      // The stored range is of the cleaned page text; the paragraph is found in the layer's by its head and its tail, near the stored place first.
      const stored = collapse(p.text).norm.trim();
      const find = (needle: string, from: number): number => {
        const near = layerText.norm.indexOf(needle, Math.max(0, from));
        return near >= 0 ? near : layerText.norm.indexOf(needle);
      };
      let start = -1;
      for (const n of [40, 20, 12]) {
        start = find(stored.slice(0, n), p.from - 300);
        if (start >= 0) break;
      }
      let endNorm = -1;
      for (const n of [24, 12]) {
        const tail = stored.slice(-n);
        const at = start < 0 ? -1 : layerText.norm.indexOf(tail, start);
        if (at >= 0) {
          endNorm = at + tail.length;
          break;
        }
      }
      if (start < 0) {
        found.push({ index: p.index, at: -1, rects: 0, stored: JSON.stringify(p.text.slice(0, 60)) } as never);
        continue;
      }
      const at = layerText.map[start]!;
      const end = endNorm < 0 ? at + p.text.length : layerText.map[endNorm - 1]! + 1;
      await probe.selectText(0, at, end);
      const sel = window.getSelection();
      const rects = sel && sel.rangeCount > 0 ? [...sel.getRangeAt(0).getClientRects()] : [];
      // Selecting scrolls the page: its place is read after, with the rectangles.
      const box = pageEl.getBoundingClientRect();
      sel?.removeAllRanges();
      const hue = (p.index * 67) % 360;
      for (const r of rects) {
        if (r.width < 1 || r.height < 1) continue;
        const mark = document.createElement('div');
        mark.style.cssText = `position:absolute;left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px;background:hsla(${hue},85%,50%,0.28);outline:1px solid hsla(${hue},85%,35%,0.8)`;
        layer.append(mark);
      }
      if (rects[0] !== undefined) {
        const tag = document.createElement('div');
        tag.textContent = `¶${p.index + 1}`;
        tag.style.cssText = `position:absolute;left:${Math.max(0, rects[0].left - box.left - 26)}px;top:${rects[0].top - box.top}px;font:700 11px sans-serif;color:hsl(${hue},85%,28%);background:#fff;padding:0 3px;border:1px solid hsl(${hue},85%,35%)`;
        layer.append(tag);
      }
      drawn += rects.length > 0 ? 1 : 0;
      found.push({ index: p.index, at, rects: rects.length });
    }
    pageEl.append(layer);
    return { drawn, found };
  }, list);
}

test('T1b P-23: the paragraphs of the first page of the six generated PDFs (and of LEARN_EVIDENCE_PAPERS), all marked, and their count', TAG, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-t1b-shots-'));
  const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  const { app, page } = s;
  const counts: Record<string, { paragraphs: number; marked: number; photo: string | null; skipped?: string }> = {};
  try {
    const room = await displayRoom(app);
    await (await mainWindow(app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [Math.min(1440, room.width), room.height] as const);
    const folder = process.env['LEARN_EVIDENCE_PAPERS'];
    const extra = folder !== undefined && fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => /\.pdf$/i.test(f)).sort().map((f) => path.join(folder, f)) : [];
    if (folder === undefined || extra.length === 0) {
      record({ file: null, kind: 'page', description: 'T1b P-23 the paragraphs of the PDFs in LEARN_EVIDENCE_PAPERS', skipped: folder === undefined ? 'LEARN_EVIDENCE_PAPERS is not set' : `no PDF in ${folder}` });
    }
    const files = [...PARAGRAPH_PDFS.map((f) => path.join(FIXTURES, f)), ...extra];
    const items = await importPaths(page, files);
    await textExtraction(app, 'now');
    await textIdle(app);
    for (const [i, file] of files.entries()) {
      const name = path.basename(file);
      const item = items[i]!;
      const sha = await shaOf(page, item.id);
      const stored = await paragraphs(app, sha, 0);
      await openItem(page, item.title);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await page.waitForFunction(() => window.__learnPdf !== undefined);
      await expect(page.locator('.pdfViewer .page[data-page-number="1"] canvas')).toBeVisible();
      // The page whole in the window (a page taller than its scroll box would be photographed cut): 65 %.
      await page.getByTestId('pdf-zoom-field').fill('65');
      await page.getByTestId('pdf-zoom-field').press('Enter');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', '0.65');
      await goToPage(page, 1);
      await expect(page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span').first()).toBeVisible();
      await settle(page);
      const drawing = stored.length === 0 ? { drawn: 0, found: [] } : await markParagraphs(page, stored);
      const marked = drawing.drawn;
      const pinned = PARAGRAPH_COUNT[name as keyof typeof PARAGRAPH_COUNT];
      if (pinned !== undefined) {
        expect(stored, `${name}: the first page holds its paragraphs`).toHaveLength(pinned);
        expect(marked, `${name}: every paragraph found its lines in the text layer ${JSON.stringify(drawing.found)}`).toBe(pinned);
      }
      const photoName = `t1b-paragraphs-${name.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]/g, '_')}`;
      const { abs, rel } = outFile(`${photoName}.page.png`);
      await blur(page);
      await page.locator('.pdfViewer .page[data-page-number="1"]').scrollIntoViewIfNeeded();
      await page.mouse.move(2, 2);
      await settle(page);
      await page.locator('.pdfViewer .page[data-page-number="1"]').screenshot({ path: abs });
      record({ file: rel, kind: 'page', description: `T1b P-23 ${name}: page 1 with its ${stored.length} paragraphs marked (${marked} found their lines)` });
      counts[name] = { paragraphs: stored.length, marked, photo: rel, ...(marked < stored.length ? { notFound: drawing.found.filter((f) => f.rects === 0) } : {}) } as never;
      await page.locator('[data-testid="evidence-paragraph-marks"]').evaluate((el) => el.remove());
      await runMenuCommand(app, 'tab.close').catch(() => {});
    }
    writeJson('t1b-paragraphs.json', { platform: `${process.platform}-${process.arch}`, counts, evidencePapers: extra.map((f) => path.basename(f)) }, 'T1b P-23: the paragraph count of page 1 of each generated PDF (and of LEARN_EVIDENCE_PAPERS), with its picture');
    console.log('[measure] t1b paragraphs', JSON.stringify(Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.paragraphs]))));
    expect(EVIDENCE_ROOT).toBeTruthy();
  } finally {
    await s.app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
