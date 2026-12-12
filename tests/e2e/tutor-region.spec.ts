// T1b Task 15 (spec 4, 3.7, 3.11; mockup ②): 영역 붙이기 — ⌥⌘A and the composer's button turn a PDF tab's region mode on; a dragged rectangle (or ↩ for
// the visible page) is drawn again by pdf.js into one JPEG with the words inside it, attached as a region with its dashed mark, its chip and the
// bubble's picture that leads back to it. The fake agent only. Fixture: figure.pdf (a figure with its caption in the left column and body text in
// the right one on page 1; a figure and no text on page 2) and sample.pdf for a second tab.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, expectDisabledReason, expectTooltipText, hoverLikeUser, importPaths, settled, launch, mainWindow, menuItemEnabled, messageImage, openItem, runMenuAccelerator, runMenuCommand, tutorFakeLog, tutorFakeScript } from './helpers';
import { consentAndChoose, promptText } from './tutor-helpers';

const FIGURE = path.join(FIXTURES, 'figure.pdf');
const SAMPLE = path.join(FIXTURES, 'sample.pdf');
const UNSET = { LEARN_E2E_SETTINGS: '' };
const nb = (s: string) => s.replace(/ /g, ' ').replace(/⁠/g, '');
const dirs = (where: { outputPath(...p: string[]): string }) => [where.outputPath('library'), where.outputPath('userdata')] as const;
/** The page's size in points (the fixture's A4-ish 595 × 842). */
const PAGE = { w: 595, h: 842 };

/** Screens for the design critique, written only when LEARN_T15_SHOTS names a folder (the controller's run at 1440 × 900); never a check. */
const SHOTS = process.env['LEARN_T15_SHOTS'];
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  if (name.startsWith('bubble')) await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = 0));
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    // A shot of a tooltip or of a pointer in the middle of a drag keeps the pointer where it is.
    if (!/tooltip|drag|disabled/.test(name)) await page.mouse.move(...(await page.evaluate(() => [innerWidth - 1, innerHeight - 1] as [number, number])));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

const button = (page: Page) => page.getByTestId('attach-region');
const bar = (page: Page) => page.getByTestId('region-bar');
const chips = (page: Page) => page.locator('[data-testid="passage-chip"][data-kind="region"]');
const marks = (page: Page, n: number) => page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-testid="region-mark"]`);
const prompts = async (app: ElectronApplication) => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');

/** figure.pdf open at 1440 wide, the consent given, the fake agent chosen and the tutor shown on a new empty session. */
async function atFigure(where: { outputPath(...p: string[]): string }, o: { script?: Parameters<typeof tutorFakeScript>[1]; reopen?: boolean } = {}): Promise<{ app: ElectronApplication; page: Page; itemId: string; revisionId: string }> {
  const s = await launch(...dirs(where), { env: UNSET, colorScheme: null });
  await tutorFakeScript(s.app, o.script ?? 'answer');
  await (await mainWindow(s.app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
  let itemId: string;
  let revisionId: string;
  if (o.reopen === true) {
    const found = await s.page.evaluate(() => window.learn.library.list().then((r) => (r.ok ? r.data.find((i) => i.title === 'figure') : undefined)));
    expect(found).toBeDefined();
    [itemId, revisionId] = [found!.id, found!.revisionId];
  } else {
    const [doc] = await importPaths(s.page, [FIGURE]);
    [itemId, revisionId] = [doc!.id, doc!.revisionId];
    await openItem(s.page, 'figure');
    await consentAndChoose(s.page, 'fake');
  }
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '2');
  await expect(s.page.getByTestId(o.reopen === true ? 'tutor-input' : 'tutor-empty')).toBeVisible();
  await expect(s.page.locator('.pdfViewer .page[data-page-number="1"] canvas')).toBeVisible();
  return { app: s.app, page: s.page, itemId, revisionId };
}

/** A point of page `n` given in the page's own space (points, y up), as a point of the window. */
async function at(page: Page, n: number, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox())!;
  return { x: box.x + (x * box.width) / PAGE.w, y: box.y + ((PAGE.h - y) * box.height) / PAGE.h };
}

/** A press at one corner (in points), a move through the middle and a release at the other. */
async function drag(page: Page, n: number, from: [number, number], to: [number, number], o: { release?: boolean } = {}): Promise<void> {
  const a = await at(page, n, ...from);
  const b = await at(page, n, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  if (o.release !== false) await page.mouse.up();
}

/** The figure and its caption on page 1 (the body column starts at x = 304). */
const FIGURE_RECT = { from: [48, 676] as [number, number], to: [290, 470] as [number, number] };

/** Page `n` shown at its top, as the page field goes there. */
async function goToPage(page: Page, n: number): Promise<void> {
  const field = page.getByTestId('pdf-page-field');
  await field.fill(String(n));
  await field.press('Enter');
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', String(n));
}

async function send(page: Page, text: string): Promise<void> {
  const input = page.getByTestId('tutor-input');
  await expect(input).toBeEditable();
  await input.click();
  await page.keyboard.insertText(text);
  await expect(input).toHaveValue(text);
  await page.keyboard.press('Enter');
}

/** The thread's messages as sessions.get reads them. */
async function thread(page: Page, itemId: string) {
  return page.evaluate(async (id) => {
    const list = await window.learn.sessions.list({ itemId: id });
    if (!list.ok || list.data.length < 1) throw new Error('sessions.list');
    const t = await window.learn.sessions.get({ conversationId: list.data[0]!.id });
    if (!t.ok) throw new Error(t.code);
    return { conversationId: list.data[0]!.id, messages: t.data.messages };
  }, itemId);
}

const menuChecked = (app: ElectronApplication) => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('tutor.attachRegion')?.checked ?? null);

/** Spec 4.3 ②, written out: the picture's size for a rectangle of w × h points. */
const sizeFor = (w: number, h: number): { width: number; height: number } => {
  const s = Math.min(4, 1280 / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
};
const quadSize = (q: number[]): { w: number; h: number } => ({ w: q[2]! - q[0]!, h: q[1]! - q[5]! });

test('⌥⌘A and the button each turn the mode on; a drag over the figure attaches it: the bar and aria-pressed, one chip with its thumbnail and its dashed mark, and what is sent is the picture and only the words inside the rectangle', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(button(page)).toHaveAccessibleName('영역 붙이기');
    await expectDisabledReason(button(page), null);
    await expect(bar(page)).toHaveCount(0);
    expect(await menuChecked(app)).toBe(false);
    await shot(page, 'region-button');
    await hoverLikeUser(page, 'attach-region');
    await expectTooltipText(page, /^영역\s붙이기(⌥⌘A|Ctrl\+Alt\+A)$/, 'attach-region');
    await shot(page, 'region-button-tooltip');

    // The key: the bar over the stage, the button pressed, the menu's ✓.
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(bar(page)).toHaveText('붙일 영역을 끌어서 고르세요 · ↩ 보이는 쪽 전체 · esc 취소');
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => menuChecked(app)).toBe(true);
    await shot(page, 'region-bar');
    await expectNoSeriousA11y(page, 'the region mode is on');
    // Once more turns it off (the same key), and the button turns it on again.
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(bar(page)).toHaveCount(0);
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => menuChecked(app)).toBe(false);
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');

    // A drag draws the rectangle cut to the page, and ends in the capture: a chip, a thumbnail, a dashed mark, the mode off.
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to, { release: false });
    await expect(page.getByTestId('region-rect')).toBeVisible();
    const rect = (await page.getByTestId('region-rect').boundingBox())!;
    const a = await at(page, 1, ...FIGURE_RECT.from);
    const b = await at(page, 1, ...FIGURE_RECT.to);
    expect(Math.abs(rect.width - (b.x - a.x))).toBeLessThan(6);
    expect(Math.abs(rect.height - (b.y - a.y))).toBeLessThan(6);
    await shot(page, 'region-drag');
    await page.mouse.up();
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toContainText('1쪽 영역');
    await expect(page.getByTestId('region-rect')).toBeHidden();
    await expect(bar(page)).toHaveCount(0);
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
    const thumb = chips(page).getByTestId('passage-thumb');
    await expect(thumb).toBeVisible();
    await expect.poll(() => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    expect(await thumb.boundingBox()).toMatchObject({ width: 24, height: 18 });
    await expect(marks(page, 1)).toHaveCount(1);
    expect(await marks(page, 1).evaluate((el) => getComputedStyle(el.querySelector('rect')!).strokeDasharray.replace(/px/g, ''))).toBe('4, 3');
    await expectNoSeriousA11y(page, 'the region chip and its mark');
    await shot(page, 'region-marks');
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, nb('질문에 붙은 영역 · 1쪽 — 그림과 그\u00a0안의 글을 질문과 함께 보냅니다'), 'passage-chip-body');
    // The plain tooltip's box hugs its text too (it was shot before the hugging fix): under 250 wide.
    await expect.poll(async () => (await page.getByRole('tooltip').boundingBox())!.width).toBeLessThan(250);
    await shot(page, 'region-chip-tooltip-plain');

    await send(page, '이 그림은 무엇을 보여 주나요?');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    await expect(chips(page)).toHaveCount(0);

    // What reached the agent: one picture whose checksum main stored, at the size the rectangle asks for, and only the words inside it.
    const { messages } = await thread(page, itemId);
    const question = messages.find((m) => m.role === 'user')!;
    const passage = question.passages[0]!;
    expect(passage).toMatchObject({ kind: 'region', pageIndex: 0, quote: 'Figure 1. Calcium pump' });
    const { w, h } = quadSize(passage.quad!);
    expect(w).toBeGreaterThan(200);
    expect(h).toBeGreaterThan(200);
    const stored = await messageImage(app, question.id, 0);
    expect(stored).toMatchObject(sizeFor(w, h));
    const [entry] = await prompts(app);
    const sent = entry!.blocks.flatMap((x) => (x.type === 'image' ? [x] : []));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ mimeType: 'image/jpeg', sha256: stored!.sha256 });
    expect(stored!.bytes).toBeLessThanOrEqual(1_048_576);
    const text = promptText(entry!);
    expect(text).toContain('Figure 1. Calcium pump');
    expect(text, 'the neighbour column is not in it').not.toContain('The pump moves calcium');
    expect(question.sent).toMatchObject({ passages: { regions: 1 } });
    // The mark goes with the passage once it is sent.
    await expect(marks(page, 1)).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the answer to a region');
  } finally {
    await app.close();
  }
});

test('↩ takes the visible part of the page at the stage\'s middle as one region, and the mark stands on that page', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    // The key goes to the stage, not to the button the press came from.
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pdf-stage');
    await page.keyboard.press('Enter');
    await expect(chips(page)).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
    await expect(marks(page, 1)).toHaveCount(1);
    await send(page, '이 쪽을 설명해 주세요.');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const { messages } = await thread(page, itemId);
    const passage = messages.find((m) => m.role === 'user')!.passages[0]!;
    const { w, h } = quadSize(passage.quad!);
    // The part the stage shows: the page's whole width, less than its whole height.
    expect(w).toBeCloseTo(PAGE.w, 0);
    expect(h).toBeGreaterThan(100);
    expect(h).toBeLessThanOrEqual(PAGE.h);
    expect(passage.image).toMatchObject(sizeFor(w, h));
  } finally {
    await app.close();
  }
});

test('a page with a figure and no text: the prompt says Learn found no text in this region', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    await goToPage(page, 2);
    await button(page).click();
    await drag(page, 2, [110, 640], [430, 400]);
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toContainText('2쪽 영역');
    await expect(chips(page).getByTestId('passage-thumb')).toBeVisible();
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, nb('질문에 붙은 영역 · 2쪽 — 그림을 질문과 함께 보냅니다'), 'passage-chip-body');
    await shot(page, 'region-chip-tooltip-notext');
    await send(page, '이 그림은 무엇인가요?');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const [entry] = await prompts(app);
    expect(promptText(entry!)).toContain('Learn found no text in this region.');
    const { messages } = await thread(page, itemId);
    expect(messages.find((m) => m.role === 'user')!.passages[0]!.quote).toBeNull();
  } finally {
    await app.close();
  }
});

test('a drag under 16 px (in either side) is ignored and the mode stays; a big one after it attaches (the positive control)', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const a = await at(page, 1, 100, 600);
    for (const [dx, dy] of [[10, 80], [80, 10], [8, 8]] as const) {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + dx, a.y + dy, { steps: 3 });
      await expect(page.getByTestId('region-rect')).toBeVisible();
      await page.mouse.up();
      await expect(page.getByTestId('region-rect')).toBeHidden();
    }
    await expect(chips(page)).toHaveCount(0);
    await expect(bar(page)).toBeVisible();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the mode ends with nothing attached on esc, on another tab and on a zoom or a turn; the text layer takes no selection while it is on', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    // esc.
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(chips(page)).toHaveCount(0);
    // While it is on, a drag over the text selects none of it (the positive control: after it, the same drag selects).
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const a = await at(page, 1, 304, 664);
    const b = await at(page, 1, 520, 600);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await expect(chips(page)).toHaveCount(1);
    // The positive control: with the mode off, a selection of the same text is the reader's own and attaches a span (the probe selects as a pointer does).
    await expect(bar(page)).toHaveCount(0);
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    await page.evaluate(async () => {
      (document.activeElement as HTMLElement | null)?.blur();
      await window.__learnPdf!.selectText(0, 0, 12);
    });
    await expect(page.locator('[data-testid="passage-chip"][data-kind="text"]')).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    // A zoom ends it.
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    await runMenuCommand(app, 'view.textBigger');
    await expect(bar(page)).toHaveCount(0);
    // Another tab: the library, then back.
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    await runMenuCommand(app, 'nav.back');
    await expect(page.getByTestId('library-table')).toBeVisible();
    await runMenuCommand(app, 'tab.last');
    await expect(page.getByTestId('pdf-viewer')).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await menuChecked(app)).toBe(false);
  } finally {
    await app.close();
  }
});

test('an agent without images: no picture block, the list says 1 · 1쪽 영역 — 그림은 보내지 못함, the bubble still has the picture; pressing it goes to the page and outlines the region (.cite-region) for a moment', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo, { script: 'no-image' });
  try {
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await send(page, '이 그림은 무엇인가요?');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const [entry] = await prompts(app);
    expect(entry!.blocks.flatMap((x) => (x.type === 'image' ? [x] : []))).toEqual([]);
    expect(promptText(entry!)).toContain('Figure 1. Calcium pump');
    const picture = page.getByTestId('bubble-region');
    await expect(picture).toHaveAttribute('data-loaded', '');
    // The box is the picture's own shape inside 160 × 120, so the rounding lands on the picture and no bars stand beside it (critique 3).
    const box = (await picture.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(160);
    expect(box.height).toBeLessThanOrEqual(120);
    expect(Math.max(box.width - 160, box.height - 120)).toBeLessThanOrEqual(0);
    expect(Math.round(box.width) === 160 || Math.round(box.height) === 120).toBe(true);
    const shown = (await picture.locator('img').boundingBox())!;
    expect(Math.abs(shown.width - box.width)).toBeLessThan(1.5);
    expect(Math.abs(shown.height - box.height)).toBeLessThan(1.5);
    await expect(picture).toHaveAccessibleName(nb('붙인 영역 · 1쪽'));
    const scope = page.getByTestId('sent-scope');
    await expect(scope).toHaveText(nb('자료 1'));
    await scope.click();
    await expect(page.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 1쪽 영역 — 그림은 보내지 못함'));
    await expectNoSeriousA11y(page, 'the region not sent');
    await shot(page, 'bubble-region');

    // The ring stands 1.5 s, so each theme is set first and the press is shot at once.
    if (SHOTS !== undefined) {
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
        await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
        await goToPage(page, 2);
        await picture.click();
        await expect(page.locator('.pdfViewer [data-testid="cite-region"]')).toHaveCount(1);
        await page.mouse.move(...(await page.evaluate(() => [innerWidth - 1, innerHeight - 1] as [number, number])));
        await page.screenshot({ path: path.join(SHOTS, `region-cite-ring-${theme}.png`) });
        await expect(page.locator('.pdfViewer [data-testid="cite-region"]')).toHaveCount(0);
      }
      await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
    }
    // Away from page 1, then the press: the page comes back and its region is outlined, then the outline goes.
    await goToPage(page, 2);
    await expect(page.locator('.pdfViewer [data-testid="cite-region"]')).toHaveCount(0);
    await picture.click();
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', '1');
    const ring = page.locator('.pdfViewer .page[data-page-number="1"] [data-testid="cite-region"]');
    await expect(ring).toHaveCount(1);
    const outline = (await ring.boundingBox())!;
    const [from, to] = [await at(page, 1, FIGURE_RECT.from[0], FIGURE_RECT.from[1]), await at(page, 1, FIGURE_RECT.to[0], FIGURE_RECT.to[1])];
    expect(Math.abs(outline.width - (to.x - from.x))).toBeLessThan(8);
    expect(Math.abs(outline.height - (to.y - from.y))).toBeLessThan(8);
    expect(await ring.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('1.5px');
    await expect(ring).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('four pictures in the basket turn the button off with its reason (still focusable), the key says it in the one line, and one chip taken off turns it on again', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    for (let n = 0; n < 4; n += 1) {
      await expectDisabledReason(button(page), null);
      await button(page).click();
      await drag(page, 1, [48 + n * 20, 676], [290 + n * 20, 470]);
      await expect(chips(page)).toHaveCount(n + 1);
    }
    await expectDisabledReason(button(page), '영역 붙이기 — 질문 하나에 그림은 4장까지 붙습니다');
    await hoverLikeUser(page, 'attach-region');
    await expectTooltipText(page, /^영역\s붙이기질문 하나에 그림은 4장까지 붙습니다$/, 'attach-region');
    await shot(page, 'region-disabled-images');
    // The press does nothing; the key says why in the one line, and the mode stays off.
    await button(page).click({ force: true });
    await expect(bar(page)).toHaveCount(0);
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('basket-refused')).toHaveText('질문 하나에 그림은 4장까지 붙습니다');
    await expect(bar(page)).toHaveCount(0);
    await shot(page, 'region-refused-images');
    await chips(page).last().getByTestId('passage-remove').click();
    await expectDisabledReason(button(page), null);
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('Escape');
  } finally {
    await app.close();
  }
});

test('a drawing that cannot be made says so in one line for 3 s and the mode ends', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await page.evaluate(() => {
      // The page's drawing fails once: the canvas cannot be encoded.
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (done: BlobCallback) {
        HTMLCanvasElement.prototype.toBlob = original;
        done(null);
      };
    });
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    const line = page.getByTestId('frame-failed');
    await expect(line).toHaveText('이 영역을 붙이지 못했습니다. 다시 골라 주세요.');
    await expect(bar(page)).toHaveCount(0);
    await expect(chips(page)).toHaveCount(0);
    await shot(page, 'region-failed');
    await expectNoSeriousA11y(page, 'a region that failed');
    await expect(line).toHaveCount(0, { timeout: 5_000 });
    // The positive control: the next drag works.
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('the region chip: its tooltip says the words inside it, with a question the words and the question, and × takes it off with its mark and its address', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await expect.poll(() => chips(page).getByTestId('passage-thumb').evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, nb('질문에 붙은 영역 · 1쪽 — 그림과 그 안의 글을 질문과 함께 보냅니다'), 'passage-chip-body');
    await chips(page).getByTestId('passage-chip-body').click();
    const panel = page.getByTestId('passage-question');
    await expect(panel).toBeVisible();
    await shot(page, 'region-question-panel');
    await page.keyboard.insertText('이 펌프는 어떻게 일하나요?');
    await page.keyboard.press('Enter');
    await expect(chips(page)).toContainText('‘이 펌프는 어떻게 일하나요?’');
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, nb('질문에 붙은 영역 · 1쪽 — Figure 1. Calcium pump · 질문: 이 펌프는 어떻게 일하나요?'), 'passage-chip-body');
    // The box hugs its balanced lines instead of standing 300 wide with a gap beside them (critique 4).
    await expect.poll(async () => (await page.getByRole('tooltip').boundingBox())!.width).toBeLessThan(250);
    await shot(page, 'region-chip-tooltip');
    const url = await chips(page).getByTestId('passage-thumb').getAttribute('src');
    expect(url?.startsWith('blob:')).toBe(true);
    await chips(page).getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(0);
    await expect(marks(page, 1)).toHaveCount(0);
    await expect.poll(() => page.evaluate((u) => fetch(u!).then(() => 'alive', () => 'revoked'), url)).toBe('revoked');
  } finally {
    await app.close();
  }
});

test('a deleted session takes its region picture: gone for good at the next start', async ({}, testInfo) => {
  let userMessageId = '';
  const first = await atFigure(testInfo);
  try {
    await first.page.getByTestId('attach-region').click();
    await drag(first.page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(first.page)).toHaveCount(1);
    await send(first.page, '이 그림은 무엇인가요?');
    await expect(first.page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const t = await thread(first.page, first.itemId);
    userMessageId = t.messages.find((m) => m.role === 'user')!.id;
    expect(await messageImage(first.app, userMessageId)).not.toBeNull();
    expect(await first.page.evaluate((c) => window.learn.sessions.delete({ conversationId: c }), t.conversationId)).toMatchObject({ ok: true });
  } finally {
    await first.app.close();
  }
  const second = await launch(...dirs(testInfo), { env: UNSET });
  try {
    await expect.poll(() => messageImage(second.app, userMessageId), { message: 'the deleted session\'s picture purged at the start' }).toBeNull();
  } finally {
    await second.app.close();
  }
});

test('with an asked chip focused its ring clears the label\'s last glyph (R1-1)', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await chips(page).getByTestId('passage-chip-body').click();
    await page.keyboard.insertText('이 펌프는 어떻게 일하나요?');
    await page.keyboard.press('Enter');
    await expect(chips(page)).toContainText('‘이 펌프는 어떻게 일하나요?’');
    await page.getByTestId('tutor-input').click();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    const body = chips(page).getByTestId('passage-chip-body');
    await expect(body).toBeFocused();
    await expect(body).toHaveAttribute('data-focus-visible', 'true');
    const ring = await body.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      const label = el.querySelector('.lbl')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return { right: parseFloat(after.right), width: parseFloat(after.borderTopWidth), labelGap: box.right - label.right };
    });
    // The ring's inner edge stands right of the label's end: 4 px out past the body, less the ring's own width.
    expect(ring.right).toBe(-4);
    expect(4 - ring.width + ring.labelGap).toBeGreaterThan(0);
    // The keyboard focus opened the chip's tooltip: esc closes it, so the ring stands alone.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(body).toBeFocused();
    await shot(page, 'chip-asked-focus');
  } finally {
    await app.close();
  }
});

/** A fit follows the stage when the tutor opens or folds; the mode must stay through it, and one drag after it must attach. */
async function modeStaysAndAttaches(page: Page): Promise<void> {
  await expect(bar(page)).toBeVisible();
  // Two frames and 300 ms: the stage observer refits a frame after the resize, and a refit is no choice of the reader's.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
  await expect(bar(page)).toBeVisible();
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
  await expect(chips(page)).toHaveCount(1);
}

test('⌥⌘A from 정보 opens the tutor and the mode stays through the refit the opening causes (critique 2): the bar stays, one drag attaches', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    await modeStaysAndAttaches(page);
  } finally {
    await app.close();
  }
});

test('⌥⌘A with the right panel hidden opens it and the mode stays through the refit', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await runMenuCommand(app, 'view.toggleInspector');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
    await modeStaysAndAttaches(page);
  } finally {
    await app.close();
  }
});

/** Main holds every read of a saved place (reader:getPosition) until the returned call: a document opening comes up (its pages, ⌥⌘A on) and waits to be placed. */
async function holdPlaces(app: ElectronApplication): Promise<() => Promise<void>> {
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as { __learnPlaceRelease?: () => void };
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => Promise<unknown>> })._invokeHandlers;
    const original = handlers.get('reader:getPosition')!;
    const held = new Promise<void>((r) => (g.__learnPlaceRelease = r));
    ipcMain.removeHandler('reader:getPosition');
    ipcMain.handle('reader:getPosition', async (...a) => {
      await held;
      return original(...(a as [unknown, unknown]));
    });
  });
  return () => app.evaluate(() => (globalThis as { __learnPlaceRelease?: () => void }).__learnPlaceRelease?.());
}

test('⌥⌘A as a PDF opens, before its saved place (한 쪽 전체 보기) is applied: the restore is no zoom of the reader\'s, the mode and the ✓ stay; a zoom chosen after it ends the mode', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    // The figure's saved place gets a zoom other than the viewer's own start (auto).
    await runMenuCommand(app, 'reader.zoomPageFit');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'page-fit');
    await runMenuCommand(app, 'tab.close');
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    await expect.poll(() => page.evaluate(async (id) => {
      const r = await window.learn.reader.getPosition({ itemId: id });
      return r.ok && r.data?.locator.kind === 'pdf' ? r.data.locator.zoom : null;
    }, itemId)).toBe('page-fit');
    // Opened again with its saved place held in main: the pages are up and ⌥⌘A is on, the place is not applied yet.
    const release = await holdPlaces(app);
    await openItem(page, 'figure');
    await expect.poll(() => menuItemEnabled(app, 'tutor.attachRegion')).toBe(true);
    await expect(page.getByTestId('pdf-scroll')).not.toHaveAttribute('data-restored');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(bar(page)).toBeVisible();
    await expect.poll(() => menuChecked(app)).toBe(true);
    // The place applied (its zoom written over the start's in the same render as data-restored): the mode is still on.
    await release();
    await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'page-fit');
    await expect(bar(page)).toBeVisible();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => menuChecked(app)).toBe(true);
    // The positive control: the restored zoom is the one a choice is told from, and a zoom chosen now ends the mode and its ✓.
    await runMenuCommand(app, 'reader.zoomPageWidth');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'page-width');
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(() => menuChecked(app)).toBe(false);
  } finally {
    await app.close();
  }
});

test('at 960 wide with the slot folded, ⌥⌘A opens the tutor (the sidebar folds with it) and the mode stays: the bar stays and ↩ attaches the visible page', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(960, 700));
    // The slot may fold by itself at this width; it is folded here either way.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
    if ((await page.getByTestId('shell').getAttribute('data-inspector')) === 'shown') await runMenuCommand(app, 'view.toggleInspector');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
    await expect(bar(page)).toBeVisible();
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
    await expect(bar(page)).toBeVisible();
    await shot(page, 'region-bar-960');
    await page.keyboard.press('Enter');
    await expect(chips(page)).toHaveCount(1);
    await shot(page, 'region-960-chip');
  } finally {
    await app.close();
  }
});

test('↩ in the middle of a document takes what is below the guide bar: the mark and the words start at the bar\'s bottom, not under it (critique 1); a fitted page at the top is still taken whole', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    // Page 1 scrolled until its first body line (y = 660) stands 12 px under the stage's top, so inside the bar's 32.
    const stageTop = (await page.getByTestId('pdf-scroll').boundingBox())!.y;
    const line = await at(page, 1, 304, 660);
    await page.getByTestId('pdf-scroll').evaluate((el, by) => void (el.scrollTop += by), line.y - (stageTop + 12));
    await expect.poll(async () => Math.round((await at(page, 1, 304, 660)).y - stageTop)).toBe(12);
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const barBottom = (await bar(page).boundingBox())!;
    const floor = barBottom.y + barBottom.height;
    await page.keyboard.press('Enter');
    await expect(chips(page)).toHaveCount(1);
    await shot(page, 'region-return-mid');
    const mark = (await marks(page, 1).boundingBox())!;
    expect(mark.y, 'the mark starts at or below the bar\'s bottom').toBeGreaterThanOrEqual(floor - 1);
    expect(mark.y).toBeLessThan(floor + 4);
    await send(page, '이 쪽을 설명해 주세요.');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const [entry] = await prompts(app);
    const words = promptText(entry!);
    expect(words, 'a line the bar covered is not in the words').not.toContain('The pump moves calcium');
    expect(words, 'the lines clear of it are (the positive control)').toContain('one molecule of ATP');
    const { messages } = await thread(page, itemId);
    const quad = messages.find((m) => m.role === 'user')!.passages[0]!.quad!;
    const top = await at(page, 1, 0, quad[1]!);
    expect(top.y).toBeGreaterThanOrEqual(floor - 1);
  } finally {
    await app.close();
  }
});

test('the streaming reason: while an answer comes the button is off with "답을 받는 중입니다"', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo, { script: 'slow' });
  try {
    await button(page).click();
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await send(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    await expectDisabledReason(button(page), '영역 붙이기 — 답을 받는 중입니다');
    await hoverLikeUser(page, 'attach-region');
    await expectTooltipText(page, /^영역\s붙이기답을 받는 중입니다$/, 'attach-region');
    await shot(page, 'region-disabled-streaming');
    await page.getByTestId('tutor-stop').click();
  } finally {
    await app.close();
  }
});

test('at 1024 wide the bar and the region work the same (spec 15 ②)', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1024, 700));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(bar(page)).toBeVisible();
    await shot(page, 'region-bar-1024');
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await shot(page, 'region-1024-chip');
  } finally {
    await app.close();
  }
});

// ---- T1b Task 16 (carried from Task 15's re-review): the overlay's seams — a drag over the bar, the wheel on it, a refit in the middle of a drag ----

test('a drag that starts below the guide bar and runs up past it draws its rectangle above the bar, and what it captures reaches the page\'s top edge', async ({}, testInfo) => {
  const { app, page, itemId } = await atFigure(testInfo);
  try {
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const barBox = (await bar(page).boundingBox())!;
    const stageTop = (await page.getByTestId('pdf-scroll').boundingBox())!.y;
    const start = await at(page, 1, 150, 600);
    expect(start.y, 'the drag starts below the bar').toBeGreaterThan(barBox.y + barBox.height);
    const stack = () => page.evaluate(() => ({ tool: Number(getComputedStyle(document.querySelector('[data-testid="region-tool"]')!).zIndex), bar: Number(getComputedStyle(document.querySelector('[data-testid="region-bar"]')!).zIndex) }));
    // Before any drag the layer is not over the bar (z-index auto) — the positive control for the raise while a drag runs.
    const idle = await stack();
    expect(Number.isNaN(idle.tool) || idle.tool < idle.bar, 'with no drag the layer is not over the bar').toBe(true);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 90, barBox.y + barBox.height + 40, { steps: 4 });
    await expect(page.getByTestId('region-rect')).toBeVisible();
    const during = await stack();
    expect(during.tool, 'the rectangle of a drag stands over the bar').toBeGreaterThan(during.bar);
    await page.mouse.move(start.x + 90, stageTop + 2, { steps: 6 });
    const rectBox = (await page.getByTestId('region-rect').boundingBox())!;
    expect(rectBox.y, 'its top edge is seen in the bar\'s own height').toBeLessThan(barBox.y + barBox.height - 2);
    await shot(page, 'region-drag-over-bar');
    await page.mouse.up();
    await expect(chips(page)).toHaveCount(1);
    await expect(page.getByTestId('region-tool'), 'the mode ended with the capture, layer and bar with it').toHaveCount(0);
    // The page's top edge is where it reaches: the quad's top is the page's, not the bar's bottom (nothing on the page is out of reach).
    await send(page, '이 영역을 설명해 주세요.');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const quad = (await thread(page, itemId)).messages.find((m) => m.role === 'user')!.passages[0]!.quad!;
    expect(quad[1], 'the top of the captured rectangle is the page\'s top edge').toBeGreaterThanOrEqual(PAGE.h - 1);
    expect(quadSize(quad).h, 'from the press at y = 600 to the top of the page').toBeCloseTo(PAGE.h - 600, -1);
  } finally {
    await app.close();
  }
});

test('a wheel over the guide bar scrolls the pages under it, the way a wheel over the pages does, and the mode stays', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const scroller = page.getByTestId('pdf-scroll');
    const top = () => scroller.evaluate((el) => el.scrollTop);
    const box = (await scroller.boundingBox())!;
    expect(await top()).toBe(0);
    // Over the pages: it scrolls (the positive control).
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(top).toBeGreaterThan(100);
    const afterPages = await top();
    // Over the bar: the same.
    const barBox = (await bar(page).boundingBox())!;
    await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(top).toBeGreaterThan(afterPages + 100);
    await page.mouse.wheel(0, -150);
    await expect.poll(top).toBeLessThan(afterPages + 100);
    await expect(bar(page)).toBeVisible();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await app.close();
  }
});

test('a refit in the middle of a drag cancels the drag and keeps the mode: the rectangle goes, the release attaches nothing, and the next drag does', async ({}, testInfo) => {
  const { app, page } = await atFigure(testInfo);
  try {
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await button(page).click();
    await expect(bar(page)).toBeVisible();
    const a = await at(page, 1, 100, 600);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 80, a.y + 80, { steps: 3 });
    await expect(page.getByTestId('region-rect')).toBeVisible();
    // The window narrows: the stage refits the page (the fit that follows the stage), which is no choice of the reader's.
    const before = (await page.getByTestId('pdf-scroll').boundingBox())!.width;
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1200, w.getContentSize()[1]!));
    await expect.poll(async () => (await page.getByTestId('pdf-scroll').boundingBox())!.width).toBeLessThan(before - 100);
    await expect(page.getByTestId('region-rect'), 'the drag is cancelled with the refit').toBeHidden();
    await expect(bar(page)).toBeVisible();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    // The release of the cancelled drag takes nothing.
    await page.mouse.up();
    // A capture would be asked of main after the release: the absence is read once a later round trip to main has come back (no timer).
    await settled(page);
    await expect(chips(page)).toHaveCount(0);
    await expect(bar(page)).toBeVisible();
    // The mode took a new drag, as before.
    await drag(page, 1, FIGURE_RECT.from, FIGURE_RECT.to);
    await expect(chips(page)).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});
