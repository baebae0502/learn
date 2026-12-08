import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { COMMANDS, MAIN_OWNED_COMMANDS, type CommandId } from '../../packages/domain/src/commands';
import { FIXTURES, expectDisabledReason, holdOpenDialog, importPaths, launch, mainWindow, menuItemEnabled, menuSnapshot, openItem, pdfCanvas, releaseOpenDialog, recordedPopups, runMenuCommand, setPdfZoom, shellCalls, stubContextMenu, stubOpenDialog, stubShell, type MenuNode } from './helpers';

const PDF = path.join(FIXTURES, 'sample.pdf');
const MPEG4 = path.join(FIXTURES, 'sample-mpeg4part2.mp4');
const MP4 = path.join(FIXTURES, 'sample-h264-aac.mp4');
const REVEAL = process.platform === 'darwin' ? 'Finder에서 보기' : '폴더에서 보기';

test.beforeAll(() => {
  for (const f of [PDF, MPEG4]) if (!fs.existsSync(f)) throw new Error(`fixture missing: ${f} — run \`pnpm fixtures\``);
});

const heightOf = async (page: Page, testId: string) => Math.round((await page.getByTestId(testId).boundingBox())!.height);

/**
 * A home folder inside the test folder, given to the app as HOME: on Linux and Windows the paths it shows read "~/…"
 * exactly, whatever the runner's folders are called (a long test-folder name would otherwise be the part that wraps).
 * `appHome` is the home the app really uses: macOS ignores HOME for app.getPath('home') (it is the account's home, as
 * for a user), so there it is the runner's home and the same paths read "~/work/…/home/…" (Mac run 39779536146).
 */
function testHome(dir: string): { home: string; env: Record<string, string>; appHome: string } {
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  return { home, env: { HOME: home }, appHome: process.platform === 'darwin' ? os.homedir() : home };
}

/** A path as the app shows it: "~" for the home folder it reports (format.ts homeRelative). */
const tilde = (p: string, home: string) => (p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p);

/**
 * A notice's path line (design-spec 4: no middle elision): every character is shown, the line wraps only after a
 * separator (no folder or name is broken), the file name is whole on one line, and the line stays inside the notice.
 * `longParts`: only where the app's home is not the test's (macOS: the runner's real home puts the long test-folder
 * name in the path, Mac run t14-diag2), a folder name wider than the whole line may wrap inside itself; it still never
 * overflows. Returns the number of lines, and the number its parts must take (laid out by the rule above).
 */
async function expectPathLine(notice: Locator, shown: string, base: string, opts: { longParts?: boolean } = {}): Promise<{ lines: number; expected: number }> {
  const line = notice.locator('.file');
  await expect(line).toHaveText(shown);
  await expect(line.locator('.file-base')).toHaveText(base);
  const m = await line.evaluate((el, longParts) => {
    const lh = parseFloat(getComputedStyle(el).lineHeight);
    const parts = [...el.querySelectorAll<HTMLElement>('.file-part')];
    const box = el.getBoundingClientRect();
    const notice = el.parentElement!.getBoundingClientRect();
    /** The part's width on one line, unbroken. */
    const natural = (p: HTMLElement) => {
      const { maxWidth, whiteSpace } = p.style;
      Object.assign(p.style, { maxWidth: 'none', whiteSpace: 'nowrap' });
      const w = p.getBoundingClientRect().width;
      Object.assign(p.style, { maxWidth, whiteSpace });
      return w;
    };
    const width = el.clientWidth;
    // The lines the parts must take: whole parts fill a line until the next does not fit; a part wider than the line
    // (allowed only with `longParts`) takes lines of its own, as many as it is drawn on (its characters wrap anywhere).
    let expected = 0;
    let used = width + 1; // nothing on a line yet: the first part opens one
    for (const p of parts) {
      const w = natural(p);
      if (w > width + 0.5) {
        expected += Math.round(p.getBoundingClientRect().height / lh);
        used = width + 1;
      } else if (used + w > width + 0.5) {
        expected += 1;
        used = w;
      } else used += w;
    }
    return {
      partsWhole: parts.every((p) => Math.round(p.getBoundingClientRect().height) === lh || (longParts && natural(p) > width)),
      noOverflow: el.scrollWidth <= el.clientWidth,
      inside: box.left >= notice.left - 0.5 && box.right <= notice.right + 0.5,
      selectable: getComputedStyle(el).userSelect === 'text',
      lines: Math.round(box.height / lh),
      expected,
    };
  }, opts.longParts ?? false);
  expect({ ...m, lines: undefined, expected: undefined }).toEqual({ partsWhole: true, noOverflow: true, inside: true, selectable: true, lines: undefined, expected: undefined });
  expect(m.lines, 'the line count its parts take').toBe(m.expected);
  return { lines: m.lines, expected: m.expected };
}

/** Final states sit directly under the 52 px unified toolbar: no 44 px title row in M3 (spec 2.1; fix round 1 M1). */
async function expectStageUnderToolbar(page: Page, stage: string): Promise<void> {
  await expect(page.getByTestId('reader-title-row')).toHaveCount(0);
  expect(Math.round((await page.locator(stage).boundingBox())!.y)).toBe(52);
}

test('reader chrome: the tab strip with the library tab and ⌘1, the title in the reader tab, a 44 px reader toolbar', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    await openItem(s.page, 'sample');
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveText('sample');
    // The window toolbar (back, title, kind · size) is the tab strip now: the library tab goes back, the tab carries the title.
    await expect(s.page.getByTestId('toolbar')).toHaveCount(0);
    await expect(s.page.getByTestId('tab-bar')).toBeVisible();
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveAttribute('title', 'sample');
    expect(await heightOf(s.page, 'tab-bar')).toBe(52);
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('1');
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    expect(await heightOf(s.page, 'reader-toolbar')).toBe(44);
    // The page sits on the sunken stage; the stage's container is the scroller.
    const stage = await s.page.locator('.pdf-stage').evaluate((el) => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--bg-sunken)';
      document.body.append(probe);
      const want = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { got: getComputedStyle(el).backgroundColor, want, overflow: getComputedStyle(el.querySelector('.pdf-scroll')!).overflow };
    });
    expect(stage.got).toBe(stage.want);
    expect(stage.overflow).toBe('auto');
    // The page buttons are up/down (m3).
    await expect(s.page.getByTestId('pdf-prev').locator('svg')).toHaveClass(/lucide-chevron-up/);
    await expect(s.page.getByTestId('pdf-next').locator('svg')).toHaveClass(/lucide-chevron-down/);
    // A disabled control says why (M-2): focusable, aria-disabled, the reason as its description; an enabled one has none.
    await expectDisabledReason(s.page.getByTestId('pdf-prev'), '첫 쪽입니다');
    await expectDisabledReason(s.page.getByTestId('pdf-next'), null);
    await s.page.getByTestId('pdf-next').click();
    await s.page.getByTestId('pdf-next').click();
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('3');
    await expectDisabledReason(s.page.getByTestId('pdf-next'), '마지막 쪽입니다');
    await expectDisabledReason(s.page.getByTestId('pdf-prev'), null);
    await s.page.getByTestId('pdf-next').click({ force: true }); // soft-disabled: a press does nothing
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('3');
    await s.page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await expect(s.page.getByTestId('library-table')).toBeVisible();
    // ⌘1 (go menu) is the same registry command.
    await openItem(s.page, 'sample');
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveText('sample');
    await runMenuCommand(s.app, 'nav.back');
    await expect(s.page.getByTestId('library-table')).toBeVisible();
  } finally {
    await s.app.close();
  }
});

test('a PDF that cannot be opened: the notice with the file and Finder에서 보기 · 기본 앱으로 열기, no reader controls (design-spec 6)', async ({}, testInfo) => {
  const src = testInfo.outputPath('src');
  fs.mkdirSync(src, { recursive: true });
  const broken = path.join(src, 'broken.pdf');
  fs.writeFileSync(broken, '%PDF-1.4\n% not a real document\n%%EOF\n'); // passes the import's type check, pdf.js rejects it
  const lib = testInfo.outputPath('library');
  const s = await launch(lib, testInfo.outputPath('userdata'));
  const warnings: string[] = [];
  s.page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  try {
    await stubShell(s.app);
    await importPaths(s.page, [broken]);
    await openItem(s.page, 'broken');
    const notice = s.page.getByTestId('pdf-error');
    await expect(notice.locator('h2')).toHaveText('이 PDF를 열 수 없습니다');
    await expect(notice.locator('p')).toHaveText('파일 내용이 손상되어 쪽을 읽을 수 없습니다. 원본 파일은 그대로 보관됩니다. 다른 사본이 있으면 다시 가져오세요.');
    await expect(notice.locator('.file')).toHaveText('broken.pdf · 37 B');
    // The sidebar has no pages to list, and no segment to choose between (reader-pdf.html ?state=error).
    await expect(s.page.getByTestId('reader-sidebar-empty')).toContainText('표시할 쪽이 없습니다');
    await expect(s.page.getByTestId('reader-nav')).toHaveCount(0);
    await expectStageUnderToolbar(s.page, '.reader-stage');
    // m1 / C-1 as amended: both file actions are notice buttons, through the registry.
    await expect(s.page.getByTestId('pdf-reveal')).toHaveText(REVEAL);
    await expect(s.page.getByTestId('pdf-open')).toHaveText('기본 앱으로 열기');
    await expectDisabledReason(s.page.getByTestId('pdf-reveal'), null);
    await s.page.getByTestId('pdf-reveal').click();
    await s.page.getByTestId('pdf-open').click();
    await expect.poll(async () => (await shellCalls(s.app)).map(([k]) => k)).toEqual(['reveal', 'open']);
    // A name the OS can open (final review I1): the named copy under derived/open/<assetId>/, never the store's hash file.
    for (const [, p] of await shellCalls(s.app)) {
      expect(path.relative(path.join(lib, 'derived', 'open'), p).split(path.sep)).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), 'broken.pdf']);
      expect(fs.readFileSync(p, 'latin1')).toBe(fs.readFileSync(broken, 'latin1')); // the same bytes
    }
    for (const id of ['pdf-prev', 'pdf-next', 'pdf-page-field', 'pdf-page-count', 'pdf-viewer', 'reader-toolbar']) await expect(s.page.getByTestId(id), id).toHaveCount(0);
    // pdf.js's own message is logged by name only and never shown.
    expect(warnings.some((w) => /^\[pdf\] open\/render failed: \w+$/.test(w))).toBe(true);
    await expect(s.page.getByTestId('pdf-error')).not.toContainText(/Invalid|PDF header|structure/i);
  } finally {
    await s.app.close();
  }
});

test('a page that cannot be drawn says so on its own stage; the toolbar stays and the other pages open (final review m2)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    await openItem(s.page, 'sample');
    const viewer = s.page.getByTestId('pdf-viewer');
    await expect(viewer).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    // The next page's drawing fails (as a broken page's would): pdf.js asks the canvas for its context on each render.
    await s.page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      (window as unknown as { __realGetContext?: typeof real }).__realGetContext = real;
      HTMLCanvasElement.prototype.getContext = function () {
        throw new Error('injected render failure');
      } as typeof real;
    });
    // A narrow stage (the item panel takes its share) already shows and draws every page of this three-page file: a zoom step makes pdf.js draw them again, now failing.
    await setPdfZoom(s.page, 1.25);
    await s.page.getByTestId('pdf-next').click();
    const notice = s.page.getByTestId('pdf-page-error').first();
    await expect(notice.locator('strong')).toHaveText('이\u00a0쪽을 표시할 수 없습니다');
    await expect(notice.locator('span')).toHaveText('이\u00a0쪽의 내용을 그리지 못했습니다. 다른\u00a0쪽으로 이동해 계속 읽을 수 있습니다.');
    await expect(s.page.getByTestId('pdf-error')).toHaveCount(0); // the document is still open
    await expect(s.page.getByTestId('reader-toolbar')).toBeVisible();
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('2');
    await expectDisabledReason(s.page.getByTestId('pdf-prev'), null);
    // Drawing works again: the user moves on, and the pages render.
    await s.page.evaluate(() => {
      const w = window as unknown as { __realGetContext?: typeof HTMLCanvasElement.prototype.getContext };
      if (w.__realGetContext) HTMLCanvasElement.prototype.getContext = w.__realGetContext;
    });
    // A page that failed is drawn again when pdf.js redraws it (here a zoom change); the page turn itself never errors.
    await setPdfZoom(s.page, 1);
    await expect(s.page.getByTestId('pdf-page-error')).toHaveCount(0);
    await s.page.getByTestId('pdf-next').click();
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('3');
    // Page 3 is drawn: pdf.js sizes a canvas before it paints, so the pixels are read. Ink is counted: a draw that fails after pdf.js got its opaque context still leaves a white canvas, which is all opaque. A count of drawn pages cannot say so, all three can be drawn at once.
    await expect
      .poll(() =>
        pdfCanvas(s.page, 3).evaluate((c: HTMLCanvasElement) => {
          if (c.width === 0 || c.height === 0) return 0; // not sized yet
          const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
          let dark = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i]! < 100 && d[i + 1]! < 100 && d[i + 2]! < 100) dark++;
          return dark / (c.width * c.height);
        }),
      )
      .toBeGreaterThan(0.001);
    await expect(s.page.getByTestId('pdf-page-error')).toHaveCount(0);
  } finally {
    await s.app.close();
  }
});

test('a zoom in the frame of a page turn keeps the page turned to (Mac run 42451371771: ↓ at 125 %, 100 %, ↓ stayed on page 2)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    await openItem(s.page, 'sample');
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await setPdfZoom(s.page, 1.25);
    const field = s.page.getByTestId('pdf-page-field');
    await expect(field).toHaveValue('1');
    // The turn and the zoom in one task, so pdf.js's scroll handler (a frame after the scroll event) has not run in between, as on a
    // loaded runner where the next frame comes after the zoom.
    await s.page.evaluate(() => {
      const handle = (window as unknown as { __learnReader: { getState(): { handle: { next(): void; setZoom(z: number): void } | null } } }).__learnReader.getState().handle;
      if (!handle) throw new Error('no PDF is open');
      handle.next();
      handle.setZoom(1);
    });
    await expect(field, 'the zoom keeps the page turned to').toHaveValue('2');
    await s.page.getByTestId('pdf-next').click();
    await expect(field).toHaveValue('3');
  } finally {
    await s.app.close();
  }
});

test('unplayable video: the notice on the unmoved stage, Finder에서 보기 and 기본 앱으로 열기 through the registry', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await stubShell(s.app);
    await importPaths(s.page, [MPEG4]);
    await openItem(s.page, 'sample-mpeg4part2');
    const notice = s.page.getByTestId('video-error');
    await expect(notice).toContainText('이 동영상은 재생할 수 없습니다');
    await expect(notice).toContainText('MP4(H.264/AAC)');
    await expect(notice.locator('.file')).toHaveText(/^sample-mpeg4part2\.mp4 · \d/);
    await expectStageUnderToolbar(s.page, '.video-stage'); // no row is inserted when the error arrives (no 44 px jump)
    await expect(s.page.getByTestId('video')).toBeHidden(); // kept in the DOM (the evidence harness reads video.error)
    await expect(s.page.getByTestId('codec-reveal')).toHaveText(REVEAL);
    await expect(s.page.getByTestId('codec-open')).toHaveText('기본 앱으로 열기');
    await expectDisabledReason(s.page.getByTestId('codec-reveal'), null);
    await expectDisabledReason(s.page.getByTestId('codec-open'), null);
    await s.page.getByTestId('codec-reveal').click();
    await s.page.getByTestId('codec-open').click();
    await expect.poll(async () => (await shellCalls(s.app)).map(([k]) => k)).toEqual(['reveal', 'open']);
    const [revealed, opened] = (await shellCalls(s.app)).map(([, p]) => p);
    expect(revealed).toBe(opened);
    // The managed copy's named copy, with the type's extension, never the store's extensionless hash file (final review I1).
    expect(path.relative(path.join(testInfo.outputPath('library'), 'derived', 'open'), revealed!).split(path.sep)).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), 'sample-mpeg4part2.mp4']);
    expect(fs.statSync(revealed!).size).toBe(fs.statSync(MPEG4).size);
    // No app for the type: a toast with our own cause + next step, never the OS text.
    await stubShell(s.app, { openFails: true });
    await s.page.getByTestId('codec-open').click();
    const toast = s.page.getByTestId('action-error');
    await expect(toast).toContainText('기본 앱으로 열지 못했습니다');
    await expect(toast).toContainText('설치되어 있는지 확인하세요');
    await expect(toast).not.toContainText('No application');
  } finally {
    await s.app.close();
  }
});

/**
 * Records, on every DOM change while a reader is open (the library's toolbar has gone), what the content column paints:
 * the background of its stage (the column's own when there is none yet), whether a <video> shows without a decoded
 * frame and no error (a bare player: grey with native controls), and whether a PDF canvas shows before its first page.
 * A MutationObserver sees every committed state, also one that lasted less than a frame.
 */
const recordOpening = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __opening: Array<{ empty: boolean; bg: string; bareVideo: boolean; blankCanvas: boolean }> };
    w.__opening = [];
    const content = document.querySelector('[data-testid="content"]')!;
    new MutationObserver(() => {
      if (!document.querySelector('[data-testid="tab"][aria-selected="true"]:not([data-item-id="library"])')) return; // still the library
      // The shown reader's own panel: a kept tab that is not shown is in the page too, hidden.
      const panel = content.querySelector('[data-testid="tab-panel"][data-active="true"]');
      // A video reader is its strip, the stage and the controls: the stage is the dark one.
      const stage = (panel?.querySelector('.video-stage') ?? panel?.firstElementChild ?? null) as HTMLElement | null;
      const video = panel?.querySelector('video') ?? null;
      const canvas = panel?.querySelector('canvas') ?? null;
      w.__opening.push({
        empty: stage === null,
        bg: getComputedStyle(stage ?? content).backgroundColor,
        bareVideo: video !== null && video.checkVisibility({ visibilityProperty: true }) && video.readyState < 2 && video.error === null,
        blankCanvas: canvas !== null && canvas.width === 300 && canvas.height === 150 && canvas.checkVisibility({ visibilityProperty: true }), // a canvas nothing has drawn on yet
      });
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
const openingStates = (page: Page) =>
  page.evaluate(() => (window as unknown as { __opening: Array<{ empty: boolean; bg: string; bareVideo: boolean; blankCanvas: boolean }> }).__opening);
/** A CSS colour token as the page resolves it. */
const tokenColour = (page: Page, token: string) =>
  page.evaluate((token) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${token})`;
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, token);

// T13-m6: opening a video was white (the reader waiting for its item) → grey (a bare player with its controls) → black.
test('opening a video paints the dark stage from the first state: no light column, no bare player before a frame', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [MPEG4, MP4]);
    const stage = await tokenColour(s.page, '--video-stage');
    for (const [title, ready] of [['sample-mpeg4part2', 'video-error'], ['sample-h264-aac', 'video']] as const) {
      await recordOpening(s.page);
      await openItem(s.page, title);
      await expect(s.page.getByTestId(ready)).toBeVisible();
      const states = await openingStates(s.page);
      expect(states.length, title).toBeGreaterThan(0);
      expect(states.filter((x) => x.empty), `${title}: the column is never empty`).toEqual([]);
      expect(states.filter((x) => x.bg !== stage), `${title}: every state paints the video stage`).toEqual([]);
      expect(states.filter((x) => x.bareVideo), `${title}: no player before its first frame`).toEqual([]);
      await runMenuCommand(s.app, 'nav.back');
      await expect(s.page.getByTestId('library-table')).toBeVisible();
    }
  } finally {
    await s.app.close();
  }
});

// T13-m6: the PDF canvas showed at its default 300 × 150 (a small white box) until the first page had rendered.
test('opening a PDF shows no canvas before its first page, and the stage is the reader\'s from the first state', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    const sunken = await tokenColour(s.page, '--bg-sunken');
    await recordOpening(s.page);
    await openItem(s.page, 'sample');
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(s.page.getByTestId('pdf-viewer')).toBeVisible();
    const states = await openingStates(s.page);
    expect(states.length).toBeGreaterThan(0);
    expect(states.filter((x) => x.blankCanvas), 'no canvas before the first page').toEqual([]);
    // The reader's frame (its toolbar strip and the sunken stage) from the first state: the column is never empty white.
    expect(states.filter((x) => x.empty), 'the column is never empty').toEqual([]);
    expect(await s.page.locator('.pdf-stage').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(sunken);
  } finally {
    await s.app.close();
  }
});

test('missing linked original: 다시 연결… first in the context menu and in the notice; 라이브러리로 돌아가기 goes back', async ({}, testInfo) => {
  const { home, env, appHome } = testHome(testInfo.outputPath());
  const src = path.join(home, 'Downloads');
  fs.mkdirSync(src, { recursive: true });
  const file = path.join(src, 'linked.pdf');
  fs.copyFileSync(PDF, file);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env });
  try {
    await importPaths(s.page, [file], { mode: 'linked' });
    await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    const moved = path.join(src, 'moved.pdf');
    fs.renameSync(file, moved);
    await stubContextMenu(s.app, null);
    await s.page.getByTestId('item-row').click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(s.app)).length).toBe(1);
    const [items] = await recordedPopups(s.app);
    expect(items!.filter((i) => i.type !== 'separator').map((i) => [i.label, i.enabled])).toEqual([
      ['다시 연결…', true],
      ['열기', true],
      ['새\u00a0탭에서 열기', true],
      [REVEAL, false],
      ['사본 내보내기…', false],
      ['필기\u00a0내보내기…', true], // its notes are in the database
      ['컬렉션에 추가', true], // filing needs no file
      ['휴지통으로 이동', true], // nor does the trash
    ]); // 기본 앱으로 열기 is not a context-menu item (design-spec 7.3)
    await openItem(s.page, 'linked');
    const notice = s.page.getByTestId('missing-notice');
    await expect(notice).toContainText('원본 파일을 찾을 수 없습니다');
    await expect(notice).toContainText('새 위치를 지정하세요');
    await expectPathLine(notice, tilde(file, appHome), 'linked.pdf', { longParts: appHome !== home }); // where it was, home as ~ ("~/Downloads/linked.pdf" off macOS)
    await expect(notice.locator('.file')).toHaveAttribute('title', file); // the full path
    await expectStageUnderToolbar(s.page, '.reader-stage');
    await expect(s.page.getByTestId('relink')).toHaveText('다시 연결…');
    await expectDisabledReason(s.page.getByTestId('relink'), null);
    await s.page.getByTestId('missing-back').click();
    await expect(s.page.getByTestId('library-table')).toBeVisible();
    await openItem(s.page, 'linked');
    await stubOpenDialog(s.app, [moved]);
    await s.page.getByTestId('relink').click();
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(s.page.getByTestId('missing-notice')).toHaveCount(0);
  } finally {
    await s.app.close();
  }
});

test('under 다시 연결…\'s open panel the window is held as under a sheet: not key, controls and menu refused; all back after (follow-up D)', async ({}, testInfo) => {
  const src = testInfo.outputPath('src');
  fs.mkdirSync(src, { recursive: true });
  const file = path.join(src, 'linked.pdf');
  fs.copyFileSync(PDF, file);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const html = s.page.locator('html');
  const busy = '진행 중인 작업이 끝나면 쓸 수 있습니다';
  try {
    await importPaths(s.page, [file], { mode: 'linked' });
    await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    fs.renameSync(file, path.join(src, 'moved.pdf'));
    await openItem(s.page, 'linked');
    await expect(s.page.getByTestId('missing-notice')).toBeVisible();
    await expect.poll(() => menuItemEnabled(s.app, 'nav.back')).toBe(true);
    await holdOpenDialog(s.app, []);
    await s.page.getByTestId('relink').click();
    await expect(html).toHaveAttribute('data-window-inactive', '');
    await expect(html).not.toHaveAttribute('data-window-not-main', '');
    await expectDisabledReason(s.page.getByTestId('sidebar-toggle'), busy);
    await expect.poll(() => menuItemEnabled(s.app, 'nav.back')).toBe(false); // ⌘1 waits for the panel, as for a sheet
    await releaseOpenDialog(s.app); // cancelled: the notice stays
    await expect(html).not.toHaveAttribute('data-window-inactive', '');
    await expectDisabledReason(s.page.getByTestId('sidebar-toggle'), null);
    await expect.poll(() => menuItemEnabled(s.app, 'nav.back')).toBe(true);
    await expect(s.page.getByTestId('missing-notice')).toBeVisible();
  } finally {
    await s.app.close();
  }
});

test('a missing managed copy: the notice says to import the original again, with no 다시 연결…', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const s = await launch(lib, testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    const assets = path.join(lib, 'assets');
    for (const d of fs.readdirSync(assets)) fs.rmSync(path.join(assets, d), { recursive: true, force: true });
    await openItem(s.page, 'sample');
    const notice = s.page.getByTestId('missing-notice');
    await expect(notice).toContainText('라이브러리 안의 사본을 찾을 수 없습니다');
    // The window is still named after the item (design-spec 2.1), not left at the library's title.
    await expect.poll(async () => (await mainWindow(s.app)).evaluate((w) => w.getTitle())).toBe('sample');
    await expect(notice.locator('.file')).toHaveCount(0); // the path inside the library means nothing to the user
    await expect(s.page.getByTestId('reader-sidebar-empty')).toContainText('표시할 쪽이 없습니다');
    await expect(s.page.getByTestId('reader-nav')).toHaveCount(0);
    await expect(s.page.getByTestId('relink')).toHaveCount(0);
    await expectStageUnderToolbar(s.page, '.reader-stage');
  } finally {
    await s.app.close();
  }
});

test('reopening an item whose file vanished silently shows the missing notice, never the stale reader first', async ({}, testInfo) => {
  const src = testInfo.outputPath('src');
  fs.mkdirSync(src, { recursive: true });
  const file = path.join(src, 'linked.pdf');
  fs.copyFileSync(PDF, file);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [file], { mode: 'linked' });
    await openItem(s.page, 'linked');
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/); // cached as available
    // The tab is closed, so the item opens fresh below (a tab kept mounted shows its reader at once and reads the file on showing).
    await s.page.getByTestId('tab-close').click();
    await expect(s.page.getByTestId('tab-bar')).toHaveCount(0);
    fs.renameSync(file, path.join(src, 'moved.pdf')); // main does not watch the disk: no libraryChanged
    // Record every reader state that appears from here on.
    await s.page.evaluate(() => {
      const g = window as unknown as { __seen: string[] };
      g.__seen = [];
      new MutationObserver(() => {
        for (const id of ['pdf-viewer', 'pdf-error', 'missing-notice']) {
          if (document.querySelector(`[data-testid="${id}"]`) && !g.__seen.includes(id)) g.__seen.push(id);
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await openItem(s.page, 'linked');
    await expect(s.page.getByTestId('missing-notice')).toBeVisible();
    expect(await s.page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual(['missing-notice']);
  } finally {
    await s.app.close();
  }
});

test('a library that cannot be opened: our own words, the newest real backup on a wrapping path line, every command disabled', async ({}, testInfo) => {
  // A folder as deep as the default macOS library (~/Library/Application Support/Learn/Library): the line must wrap.
  const { home, env, appHome } = testHome(testInfo.outputPath());
  const lib = path.join(home, 'Library', 'Application Support', 'Learn', 'Library');
  fs.mkdirSync(lib, { recursive: true });
  fs.writeFileSync(path.join(lib, 'library.sqlite'), 'not a database');
  const ud = testInfo.outputPath('userdata');
  let s = await launch(lib, ud, { env });
  try {
    // No pre-update backup: the sentence points at none and there is no file line (n5).
    const notice = s.page.getByTestId('fatal-notice');
    await expect(notice.locator('h2')).toHaveText('라이브러리를 열 수 없습니다');
    await expect(notice.locator('p')).toHaveText('데이터는 삭제되지 않았습니다. 앱을 다시 시작하세요.');
    await expect(notice.locator('.file')).toHaveCount(0);
    // main's message never reaches the screen (it can carry paths or engine text).
    const info = await s.page.evaluate(() => window.learn.app.info());
    if (!info.ok || !info.data.libraryError) throw new Error('expected a library error');
    expect(info.data.backupFile).toBeNull();
    expect(info.data.homeDir).toBe(appHome); // the test's HOME off macOS; the account's home on macOS
    await expect(notice).not.toContainText(info.data.libraryError.message);
    // The window can still be dragged by its top strip.
    expect(await s.page.locator('.fatal-drag').evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region'))).toBe('drag');
    const flat = (nodes: MenuNode[]): MenuNode[] => nodes.flatMap((n) => [n, ...flat(n.submenu ?? [])]);
    const registry = new Set<string>(COMMANDS.map((c) => c.id));
    const enabled = flat(await menuSnapshot(s.app)).filter((n) => n.id !== null && registry.has(n.id) && n.enabled && !MAIN_OWNED_COMMANDS.has(n.id as CommandId) && n.id !== 'tab.close'); // ⌘W closes the window, as the role did
    expect(enabled.map((n) => n.id)).toEqual([]);
  } finally {
    await s.app.close();
  }
  // Two pre-update backups: the newest (highest version) is named, never a pattern (C-8, n5).
  for (const v of [2, 3]) fs.writeFileSync(path.join(lib, `library.sqlite.pre-v${v}.bak`), '');
  s = await launch(lib, ud, { env });
  try {
    const notice = s.page.getByTestId('fatal-notice');
    await expect(notice.locator('p')).toHaveText('데이터는 삭제되지 않았습니다. 아래 위치의 업데이트 전 백업 파일로 복구할 수 있습니다.');
    const full = path.join(lib, 'library.sqlite.pre-v3.bak');
    const { lines } = await expectPathLine(notice, tilde(full, appHome), 'library.sqlite.pre-v3.bak', { longParts: appHome !== home });
    // Wrapped after a separator, not cut: the count its parts take (checked above). Off macOS the line reads
    // "~/Library/Application Support/Learn/Library/library.sqlite.pre-v3.bak", which takes exactly 2; on macOS the
    // account's home makes it longer, so more.
    if (appHome === home) expect(lines).toBe(2);
    else expect(lines).toBeGreaterThan(2);
    await expect(notice.locator('.file')).toHaveAttribute('title', new RegExp(`^${full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\((INTERNAL|MIGRATION_FAILED|LIBRARY_UNAVAILABLE)\\)$`));
  } finally {
    await s.app.close();
  }
});
