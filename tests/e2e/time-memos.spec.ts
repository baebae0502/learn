// M9a Task 17 (spec 9, 20.2, AC05): time memos through the real app — ⇧⌘M and the toolbar button, the draft rule, the 시간 메모 pane, the dots on the
// scrubber, and a press that seeks. The still-frame cards of the same pane are Task 18's. The shots for the design critique are written only when
// LEARN_T17_SHOTS names a folder; never a check.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { annotationRows, applyOps, cardRows, seedAnnotations, waitSaved, annotationSaves } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, nextFakeScript, settled as answered, timeReader } from './tutor-helpers';
import {
  FIXTURES, closeReaderTab, importPaths, launch, mainWindow, menuItemEnabled, openItem, runMenuAccelerator, runMenuCommand, stubContextMenu, recordedPopups, videoReady, videoState,
} from './helpers';
import { randomUUID } from 'node:crypto';

const MP4 = path.join(FIXTURES, 'lecture-60s.mp4');
const MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
const SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
const SHOTS = process.env['LEARN_T17_SHOTS'];
/** M9b Task 10's design-check screens of the check question's row (1440 x 900, light and dark); written only when it names a folder, never a check. */
const CHECK_SHOTS = process.env['LEARN_M9B_T10_SHOTS'];

interface AnnWin {
  __learnAnnotations: { getState(): { items: Record<string, { loaded: boolean; records: Map<string, { type: string; color: number; body: { text: string }; anchor: { startMs: number } }> } | undefined>; reload(id: string): Promise<void> } };
}

async function open(
  testInfo: { outputPath(...p: string[]): string },
  o: { file?: string; title?: string; memos?: number; size?: [number, number]; pane?: boolean } = {},
): Promise<{ app: ElectronApplication; page: Page; itemId: string; revisionId: string }> {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  const [w, h] = o.size ?? [1440, 900];
  await (await mainWindow(s.app)).evaluate((win, [a, b]) => win.setContentSize(a, b), [w, h] as const);
  const [doc] = await importPaths(s.page, [o.file ?? MP4]);
  if (o.memos) await seedAnnotations(s.app, doc!.id, { memos: o.memos, durationMs: 60_000 });
  await openItem(s.page, o.title ?? 'lecture-60s');
  await videoReady(s.page);
  await s.page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations !== undefined);
  await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().items[id]?.loaded, doc!.id)).toBe(true);
  if (o.pane !== false) await s.page.getByTestId('reader-nav-memos').click();
  return { app: s.app, page: s.page, itemId: doc!.id, revisionId: doc!.revisionId };
}

const rows = (page: Page) => page.getByTestId('memo-row');
const draft = (page: Page) => page.getByTestId('memo-draft');
const fieldOf = (page: Page) => page.getByTestId('memo-field');
const dots = (page: Page) => page.getByTestId('memo-dot');
const timeMs = async (page: Page) => (await videoState(page))!.timeMs;
const live = async (app: ElectronApplication, itemId: string) => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null && r.type === 'memo');
const textsOf = async (app: ElectronApplication, itemId: string) => (await live(app, itemId)).map((r) => (r.body as { text: string }).text);
/** The pane's rows with their times, as the screen has them. */
const ats = (page: Page) => rows(page).evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset['at'])));

/** Seeks by the playhead's own handle, so no test waits for a clock: the reader's `seeked` is what the poll reads. */
async function seekTo(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => {
    const v = document.querySelector<HTMLVideoElement>('[data-testid="video"]') ?? document.querySelector<HTMLMediaElement>('[data-testid="audio"]')!;
    v.currentTime = t / 1000;
  }, ms);
  await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(ms - 50);
}

test('⇧⌘M while the video plays: the draft stands at the playhead with the focus, the playing goes on; a blank draft ends with esc and saves nothing; words make a memo 500 ms on', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { pane: false });
  try {
    await page.getByTestId('video-play').click();
    await expect.poll(() => timeMs(page)).toBeGreaterThan(1_500);
    const before = await timeMs(page);
    await runMenuAccelerator(app, 'video.addMemo');
    // The sidebar shows the memos (the segment is the pressed one) and the draft has the focus.
    await expect(page.getByTestId('reader-nav-memos')).toBeChecked();
    await expect(draft(page)).toBeVisible();
    await expect(fieldOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveAttribute('placeholder', /^\d+:\d{2} · 메모를 쓰세요$/);
    expect((await videoState(page))!.paused, 'N22: the playing goes on').toBe(false);
    await expect.poll(() => timeMs(page)).toBeGreaterThan(before + 400);
    // A blank draft is gone at esc and nothing was sent (control: words below do make one).
    await page.keyboard.press('Escape');
    await expect(draft(page)).toHaveCount(0);
    await expect(page.getByTestId('memos-empty')).toBeVisible();
    expect(await live(app, itemId)).toHaveLength(0);

    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(true);
    const at = await timeMs(page);
    const saves = (await annotationSaves(app)).ok;
    await runMenuAccelerator(app, 'video.addMemo');
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('first memo');
    // The memo is a row already (it is the store's); the database has it 500 ms on.
    await expect(rows(page)).toHaveCount(1);
    await waitSaved(page, app, saves);
    const [rec] = await live(app, itemId);
    expect((rec!.body as { text: string }).text).toBe('first memo');
    expect(rec!.anchor).toMatchObject({ kind: 'video', startMs: at, endMs: at });
    await expect(rows(page).first()).toHaveAttribute('data-at', String(at));
    await expect(page.getByTestId('memos-count')).toHaveText('메모 1개');
    await expectNoSeriousA11y(page, 'time memos: draft became a memo');
  } finally {
    await app.close();
  }
});

test('a blank draft ended with esc leaves no focus behind for a later fold: the sidebar toggle has no ring (positive control: a launcher the fold takes goes to the toolbar\'s)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo);
  try {
    await runMenuAccelerator(app, 'video.addMemo');
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(draft(page)).toHaveCount(0);
    // The sidebar folds with no element of it holding the focus: nothing is rescued onto a toggle (the draft's field left with ⎋, not with the fold).
    await runMenuCommand(app, 'view.toggleSidebar');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
    expect(await page.evaluate(() => document.activeElement === document.body), 'the focus is where it was: nowhere').toBe(true);
    await runMenuCommand(app, 'view.toggleSidebar');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'shown');
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    // Control: a keyboard user's focus on the sidebar's launcher goes with the fold to the toolbar's.
    await page.locator('.sidebar-inner .launcher').focus();
    await page.keyboard.press('Shift');
    await runMenuCommand(app, 'view.toggleSidebar');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
    await expect(page.locator('.titlebar .launcher')).toBeFocused();
  } finally {
    await app.close();
  }
});

test('the 시간 메모 button does the same, with its tooltip; the same instant takes two memos in the order made', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await seekTo(page, 7_000);
    const button = page.getByTestId('video-add-memo');
    await expect(button).toHaveText('시간 메모');
    await button.hover();
    await expect(page.getByRole('tooltip')).toContainText('현재 시간에 메모');
    await button.click();
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await expect(fieldOf(page)).toHaveCount(0);
    await button.click();
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('two');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(2);
    expect(await ats(page)).toEqual([7_000, 7_000]);
    await expect(rows(page).nth(0)).toContainText('one');
    await expect(rows(page).nth(1)).toContainText('two');
    await expect.poll(async () => (await textsOf(app, itemId)).sort()).toEqual(['one', 'two']);
    // A draft opened between two memos stands between them in time.
    await seekTo(page, 20_000);
    await button.click();
    await expect(fieldOf(page)).toBeFocused();
    expect(await page.getByTestId('memo-list').locator('[data-row-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['kind']))).toEqual(['memo', 'memo', 'draft']);
    await seekTo(page, 3_000);
    await button.click();
    expect(await page.getByTestId('memo-list').locator('[data-row-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['kind']))).toEqual(['draft', 'memo', 'memo']);
  } finally {
    await app.close();
  }
});

test('Korean typing: the keys of a composition do not end the field; after the commit ↩ ends it once, and the memo holds the syllables', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await runMenuAccelerator(app, 'video.addMemo');
    await expect(fieldOf(page)).toBeFocused();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'ㅅ', selectionStart: 1, selectionEnd: 1 });
    await page.keyboard.press('Enter'); // a composing ↩ confirms a syllable, it never ends the field
    await page.keyboard.press('Escape'); // nor does a composing esc
    await expect(fieldOf(page)).toBeFocused();
    await cdp.send('Input.imeSetComposition', { text: '시험', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.insertText', { text: '시험' });
    await expect(fieldOf(page)).toHaveValue(/^시험\s*$/); // the synthetic composing ↩ may leave a line break the real IME does not
    await cdp.detach();
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(fieldOf(page)).toHaveCount(0);
    await expect(rows(page).first()).toContainText('시험');
    await expect.poll(async () => (await textsOf(app, itemId)).map((x) => x.trim())).toEqual(['시험']);
  } finally {
    await app.close();
  }
});

test('the colour dot opens eight colours and changes the memo in one undo step; the words change in place (↩ ends, ⇧↩ breaks a line, esc goes back); ⌫ deletes and ⌘Z brings it back', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 3 });
  try {
    await expect(rows(page)).toHaveCount(3);
    // Colour: the second row's dot.
    const second = rows(page).nth(1);
    await second.getByTestId('memo-color').click();
    await expect(page.getByTestId('memo-color-list').getByRole('menuitemradio')).toHaveCount(8);
    await page.getByTestId('memo-color-list').getByRole('menuitemradio', { name: '파랑' }).click();
    await expect(second).toHaveAttribute('data-color', '4');
    await expect.poll(async () => (await live(app, itemId)).map((r) => r.color)).toEqual([1, 4, 3]);
    // The words: a press on them opens the field with the text, the caret at the end.
    await second.getByTestId('memo-text').click();
    await expect(fieldOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveValue('seed memo 1');
    await page.keyboard.type(' ·더');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('둘째 줄');
    await page.keyboard.press('Enter');
    await expect(fieldOf(page)).toHaveCount(0);
    await expect.poll(() => textsOf(app, itemId)).toContain('seed memo 1 ·더\n둘째 줄');
    // esc puts the words back.
    await rows(page).nth(1).getByTestId('memo-edit').click();
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('XXX');
    await page.keyboard.press('Escape');
    await expect(fieldOf(page)).toHaveCount(0);
    await expect.poll(() => textsOf(app, itemId)).toContain('seed memo 1 ·더\n둘째 줄');
    expect(await textsOf(app, itemId)).not.toContain('seed memo 1 ·더\n둘째 줄XXX');
    // ⌫ on the focused row deletes it; ⌘Z brings it back (and the video goes to its time).
    await rows(page).nth(0).focus();
    await page.keyboard.press('Backspace');
    await expect(rows(page)).toHaveCount(2);
    await expect.poll(async () => (await live(app, itemId)).length).toBe(2);
    await runMenuCommand(app, 'edit.undo');
    await expect(rows(page)).toHaveCount(3);
    await expect.poll(async () => (await live(app, itemId)).length).toBe(3);
    await runMenuCommand(app, 'edit.redo');
    await expect(rows(page)).toHaveCount(2);
  } finally {
    await app.close();
  }
});

test('the annotation menu of a row: 메모 편집 opens the field, of a memo and of a still-frame card (final review I3), 필기 삭제 deletes (R-X24 names it 메모 편집)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 2 });
  try {
    await stubContextMenu(app, '메모 편집');
    await rows(page).nth(1).click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [menu] = await recordedPopups(app);
    const labels = menu!.map((i) => i.label);
    expect(labels).toEqual(['색', '메모 편집', '', '필기 삭제']);
    // The stub picked 메모 편집: the field is open on that row.
    await expect(fieldOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveValue('seed memo 1');
    await page.keyboard.press('Escape');
    await expect(fieldOf(page)).toHaveCount(0);
    // The same menu again, this time the stub picks 필기 삭제.
    await stubContextMenu(app, '필기 삭제');
    await rows(page).nth(1).click({ button: 'right' });
    await expect(rows(page)).toHaveCount(1);
    await expect.poll(() => textsOf(app, itemId)).toEqual(['seed memo 0']);
    // A card's row: the same 메모 편집 opens the same field on the card, and its words are the card's.
    await seekTo(page, 20_000);
    await runMenuCommand(app, 'video.frameMemo');
    await expect(page.getByTestId('frame-bar')).toBeVisible();
    await page.getByTestId('frame-done').click();
    await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    const card = page.locator('[data-testid="memo-row"][data-kind="frame"]');
    await expect(card).toHaveCount(1);
    const cardId = await page.evaluate((id) => [...(window as unknown as AnnWin).__learnAnnotations.getState().items[id]!.records.entries()].find(([, r]) => r.type === 'frame')![0], itemId);
    await stubContextMenu(app, '메모 편집');
    await card.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect((await recordedPopups(app))[0]!.map((i) => i.label)).toContain('메모 편집');
    await expect(card.getByTestId('memo-field')).toBeFocused();
    await page.keyboard.type('카드의 글');
    await page.keyboard.press('Enter');
    await expect(fieldOf(page)).toHaveCount(0);
    await expect.poll(async () => ((await annotationRows(app, itemId)).find((r) => r.id === cardId)?.body as { text?: string } | undefined)?.text).toBe('카드의 글');
  } finally {
    await app.close();
  }
});

test('AC05: a row, ↩ on a row and a dot each seek within 500 ms of the memo, the playing state as it was; the dots stand at their share, the tip comes after 600 ms and names the one on top', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 5 });
  try {
    await expect(dots(page)).toHaveCount(5);
    const nearly = async (ms: number) => expect.poll(async () => Math.abs((await timeMs(page)) - ms)).toBeLessThanOrEqual(500);
    // A row press: paused stays paused.
    expect((await videoState(page))!.paused).toBe(true);
    await rows(page).nth(3).click({ position: { x: 20, y: 8 } });
    await nearly(36_000);
    await expect(rows(page).nth(3)).toHaveAttribute('aria-current', 'true');
    expect((await videoState(page))!.paused).toBe(true);
    // ↩ on a row.
    await rows(page).nth(2).focus();
    await page.keyboard.press('Enter');
    await nearly(24_000);
    // A dot: its place along the track is its time's share of the duration.
    const track = (await page.locator('.scrubber .track').boundingBox())!;
    const dur = (await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.duration)) * 1000;
    const box = (await dots(page).nth(4).boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - (track.x + track.width * (48_000 / dur)))).toBeLessThan(2);
    await dots(page).nth(4).click();
    await nearly(48_000);
    // Playing goes on from there: a press does not pause or play (the playing state is the user's).
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
    await rows(page).nth(1).click({ position: { x: 20, y: 8 } });
    await nearly(12_000);
    expect((await videoState(page))!.paused, 'a row press leaves the playing').toBe(false);
    await page.getByTestId('video-play').click();
    // The tip: not at once (control: after 600 ms it is there), and it names the dot under the pointer.
    const c = (await dots(page).nth(2).boundingBox())!;
    // A pointer comes to a dot from near it, as a hand does (one teleported step from a button's hover raises no pointerenter).
    await page.mouse.move(c.x + c.width / 2, c.y - 40);
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 4 });
    await expect(page.getByTestId('memo-tip')).toHaveText(/^\d+:\d{2} · seed memo 2$/);
    await page.mouse.move(c.x + c.width / 2, c.y - 60);
    await expect(page.getByTestId('memo-tip')).toHaveCount(0);
    expect(await live(app, itemId)).toHaveLength(5);
  } finally {
    await app.close();
  }
});

test('G4 (P-21): a card\'s row seeks to its time and stands the video still there within 500 ms, whether it was playing or not', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 2 });
  try {
    await seekTo(page, 20_000);
    await runMenuCommand(app, 'video.frameMemo');
    await expect(page.getByTestId('frame-bar')).toBeVisible();
    await page.getByTestId('frame-done').click();
    const card = page.locator('[data-testid="memo-row"][data-kind="frame"]');
    await expect(card).toHaveCount(1);
    const at = Number(await card.getAttribute('data-at'));
    // Control: the seeded memos (kind memo) leave the playing as it is.
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
    await expect.poll(() => timeMs(page)).toBeGreaterThan(at + 1_000);
    await card.click({ position: { x: 20, y: 8 } });
    await expect.poll(async () => Math.abs((await timeMs(page)) - at), { timeout: 500 }).toBeLessThanOrEqual(500);
    await expect.poll(async () => (await videoState(page))!.paused, { timeout: 500 }).toBe(true);
    expect(await live(app, itemId)).toHaveLength(2);
  } finally {
    await app.close();
  }
});

test('dots that overlap are both drawn and the later one is on top: the tip names it and a press on it is that memo\'s', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const mk = (startMs: number, text: string, color: number) => {
      const id = randomUUID();
      return { op: 'create', annotation: { id, type: 'memo', color, anchor: { kind: 'video', revisionId, startMs, endMs: startMs }, body: { text } } } as const;
    };
    await applyOps(page, itemId, [mk(30_000, 'earlier', 3), mk(30_040, 'later', 2)] as never);
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
    await expect(dots(page)).toHaveCount(2);
    const a = (await dots(page).nth(0).boundingBox())!;
    const b = (await dots(page).nth(1).boundingBox())!;
    expect(Math.abs(a.x - b.x), 'inside 8 px').toBeLessThan(8);
    await page.mouse.move(b.x + b.width / 2 + 1, b.y + b.height / 2);
    await expect(page.getByTestId('memo-tip')).toHaveText(/ · later$/);
    await page.mouse.click(b.x + b.width / 2 + 1, b.y + b.height / 2);
    await expect.poll(async () => Math.abs((await timeMs(page)) - 30_040)).toBeLessThanOrEqual(500);
    await expect(rows(page).filter({ hasText: 'later' })).toHaveAttribute('aria-current', 'true');
  } finally {
    await app.close();
  }
});

test('an audio takes memos too (the button, ⇧⌘M, the dots); ⌥⌘4 is 시간 메모 보기 in a time reader and 필기 보기 in a PDF\'s', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { file: MP3, title: 'lecture-60s', pane: false });
  try {
    await expect(page.getByTestId('video-add-memo')).toBeVisible();
    await page.getByTestId('reader-nav-sessions').click();
    await runMenuCommand(app, 'reader.showNotes');
    await expect(page.getByTestId('reader-nav-memos')).toBeChecked();
    expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('reader.showNotes')?.label)).toBe('시간 메모 보기');
    await page.getByTestId('memos-add').click();
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('audio memo');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await live(app, itemId)).map((r) => r.anchor.kind)).toEqual(['audio']);
    await expect(dots(page)).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('the sidebar has the three segments in the order 대본, 시간 메모, 세션 under the group name 대본·시간 메모·세션; there is no ⇧⌘M on the stage (control: there is off it)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { pane: false });
  try {
    await expect(page.getByTestId('reader-nav').getByRole('radiogroup')).toHaveAttribute('aria-label', '대본·시간\u00a0메모·세션');
    await expect(page.getByTestId('reader-nav').locator('.seg')).toHaveText(['대본', '시간\u00a0메모', '세션']);
    await expect(page.getByTestId('reader-nav-memos').locator('xpath=..')).toHaveAttribute('title', /^시간\s메모 보기 /);
    await expect.poll(() => menuItemEnabled(app, 'video.addMemo')).toBe(true);
    expect(await page.evaluate(() => window.learn.ui.stage({ action: 'toggle' }))).toMatchObject({ ok: true });
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await expect.poll(() => menuItemEnabled(app, 'video.addMemo')).toBe(false);
    await expect.poll(() => menuItemEnabled(app, 'reader.showNotes')).toBe(false);
    await page.evaluate(() => window.learn.ui.stage({ action: 'exit' }));
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');
    await expect.poll(() => menuItemEnabled(app, 'video.addMemo')).toBe(true);
  } finally {
    await app.close();
  }
});

/** The renderer's undo and redo stacks of the item and the memos in memory: what the window did, whatever main would have refused. */
const stackOf = (page: Page, itemId: string) =>
  page.evaluate((id) => {
    const it = (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { stacks: { undo: unknown[]; redo: unknown[] }; records: Map<string, unknown> } | undefined> } } }).__learnAnnotations.getState().items[id]!;
    return { undo: it.stacks.undo.length, redo: it.stacks.redo.length, records: it.records.size };
  }, itemId);

test('Task 10 carry: with the time reader\'s item in the trash, ⌘Z does nothing in the window (its stacks and memos stay); before the trash the same ⌘Z and ⇧⌘Z act (control)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 2 });
  try {
    await rows(page).nth(0).focus();
    await page.keyboard.press('Backspace');
    await expect(rows(page)).toHaveCount(1);
    expect(await stackOf(page, itemId)).toEqual({ undo: 1, redo: 0, records: 1 });
    // Control: out of the trash the window undoes and redoes.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(() => stackOf(page, itemId)).toEqual({ undo: 0, redo: 1, records: 2 });
    await runMenuCommand(app, 'edit.redo');
    await expect.poll(() => stackOf(page, itemId)).toEqual({ undo: 1, redo: 0, records: 1 });
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt !== null).length).toBe(1);
    expect(await page.evaluate((id) => window.learn.library.trash({ itemIds: [id] }), itemId)).toMatchObject({ ok: true });
    await expect(page.getByTestId('video-toolbar')).toHaveCount(0); // the trash notice has taken the reader's place
    await runMenuCommand(app, 'edit.undo');
    // Nothing was popped, whatever main would say to a write: the renderer did not try (the stack is read before the redo can undo the undo).
    expect(await stackOf(page, itemId)).toEqual({ undo: 1, redo: 0, records: 1 });
    await runMenuCommand(app, 'edit.redo');
    expect(await stackOf(page, itemId)).toEqual({ undo: 1, redo: 0, records: 1 });
  } finally {
    await app.close();
  }
});

test('⌘Z and ⇧⌘Z of a memo seek to it, select it and ring its row for 1.5 s (spec 7.5)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 4 });
  try {
    await rows(page).nth(2).getByTestId('memo-color').click();
    await page.getByTestId('memo-color-list').getByRole('menuitemradio', { name: '파랑' }).click();
    await expect(rows(page).nth(2)).toHaveAttribute('data-color', '4');
    await seekTo(page, 2_000);
    await rows(page).nth(0).click({ position: { x: 20, y: 8 } });
    await expect(rows(page).nth(0)).toHaveAttribute('aria-current', 'true');
    await runMenuCommand(app, 'edit.undo');
    await expect(rows(page).nth(2)).toHaveAttribute('data-color', '3');
    await expect(rows(page).nth(2)).toHaveClass(/is-flash/);
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(rows(page).nth(0)).not.toHaveAttribute('aria-current', 'true');
    await expect.poll(async () => Math.abs((await timeMs(page)) - 30_000)).toBeLessThanOrEqual(500);
    await expect(rows(page).nth(2)).not.toHaveClass(/is-flash/, { timeout: 4_000 });
    await runMenuCommand(app, 'edit.redo');
    await expect(rows(page).nth(2)).toHaveClass(/is-flash/);
    expect((await live(app, itemId)).length).toBe(4);
  } finally {
    await app.close();
  }
});

test('a scrubber memo dot is hit within 16 px of its 8 px dot, and where the knob is over it the knob is what is hit (spec 9.5)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { memos: 4 });
  try {
    await expect(dots(page)).toHaveCount(4);
    const dot = dots(page).nth(1);
    // The drawn dot stays 8 px; the hit area is the 16 px around it.
    const m = await dot.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const pseudo = getComputedStyle(el, '::before');
      const at = (dx: number): string | null => {
        const top = document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2);
        return top === null ? null : top.closest('[data-testid="memo-dot"]') !== null ? 'dot' : top.className.toString();
      };
      return { w: r.width, h: r.height, hit: [parseFloat(pseudo.width), parseFloat(pseudo.height)], inside7: at(7), inside_7: at(-7), outside9: at(9), center: at(0) };
    });
    expect([m.w, m.h], 'the drawn dot is 8 px').toEqual([8, 8]);
    expect(m.hit[0]).toBeGreaterThanOrEqual(16);
    expect(m.hit[1]).toBeGreaterThanOrEqual(16);
    expect([m.inside7, m.inside_7, m.center], 'a press 7 px off the dot is the dot\'s').toEqual(['dot', 'dot', 'dot']);
    expect(m.outside9, 'and 9 px off it is not (control)').not.toBe('dot');
    // The playhead on the dot: the knob lies over it and wins where they meet.
    await seekTo(page, 15_000);
    // The knob has come to the dot (the bar draws the playhead a frame after the time is read).
    await expect.poll(() => dot.evaluate((el) => {
      const knob = document.querySelector('.scrubber .knob')!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return Math.abs(knob.left + knob.width / 2 - (r.left + r.width / 2));
    })).toBeLessThan(1);
    const over = await dot.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === null ? null : top.closest('[data-testid="memo-dot"]') !== null ? 'dot' : top.className.toString();
    });
    expect(over).toContain('knob');
  } finally {
    await app.close();
  }
});

test('⌘Z of a memo\'s creation takes the row away and neither selects nor rings anything; ⇧⌘Z brings it back, rung and selected (control)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, { memos: 2 });
  try {
    await seekTo(page, 20_000);
    await runMenuAccelerator(app, 'video.addMemo');
    await expect(fieldOf(page)).toBeFocused();
    await page.keyboard.type('새 메모');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(3);
    await expect.poll(async () => (await live(app, itemId)).length).toBe(3);
    await expect(page.locator('[data-testid="memo-row"][aria-current="true"]'), 'the new memo is the selected row').toHaveCount(1);
    await page.getByTestId('video-stage').focus();
    await runMenuCommand(app, 'edit.undo');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-testid="memo-row"][aria-current="true"]'), 'the memo that went is not the selection').toHaveCount(0);
    await expect(page.locator('[data-testid="memo-row"].is-flash'), 'and nothing rings').toHaveCount(0);
    await runMenuCommand(app, 'edit.redo');
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('[data-testid="memo-row"].is-flash')).toHaveCount(1);
    await expect(page.locator('[data-testid="memo-row"][aria-current="true"]')).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('under a sidebar of about 200 px the clock and the dot stand on their own line above the words, and a long unbroken word breaks at the row\'s edge, not anywhere', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo, { size: [1440, 900] });
  try {
    await applyOps(page, itemId, [mk(revisionId, 'video', 8_000, 'G 단백질이 GDP를 놓고 GTP를 잡는 단계. 다시 볼 것.', 4), mk(revisionId, 'video', 18_000, 'https://example.org/a/very/long/address/without/any/space/to/break/at', 7)] as never);
    await reload(page, itemId);
    await expect(rows(page)).toHaveCount(2);
    const geometry = () =>
      page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('[data-testid="memo-row"]')!;
        const time = row.querySelector<HTMLElement>('.mr-time')!.getBoundingClientRect();
        const text = row.querySelector<HTMLElement>('.mr-text')!.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        return { time: { top: time.top, bottom: time.bottom, left: time.left }, text: { top: text.top, left: text.left, right: text.right }, row: { left: r.left, right: r.right }, wrap: getComputedStyle(row.querySelector('.mr-text')!).overflowWrap };
      });
    // Control: at the default width the clock and the words share a line.
    const wide = await geometry();
    expect(wide.text.left, 'wide: the words are beside the clock').toBeGreaterThan(wide.time.left + 40);
    expect(wide.text.top).toBeLessThan(wide.time.bottom);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="memo-row"] .mr-text')!, '::before').content), 'wide: the spacer is there (control)').toBe('""');
    await narrowest(page);
    const narrow = await geometry();
    expect(narrow.text.top, 'narrow: the words start under the clock and the dot').toBeGreaterThanOrEqual(narrow.time.bottom - 1);
    expect(narrow.text.left, 'at the row\'s own left edge').toBeLessThan(narrow.time.left + 4);
    expect(narrow.wrap).toBe('break-word');
    // No spacer for the pencil on the first line: the pencil is on the clock line here (the wide row's float is the control).
    const spacer = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="memo-row"] .mr-text')!, '::before').content);
    expect(await spacer(), 'narrow: no spacer before the words').toBe('none');
    const long = await page.evaluate(() => {
      const row = document.querySelectorAll<HTMLElement>('[data-testid="memo-row"]')[1]!;
      const t = row.querySelector<HTMLElement>('.mr-text')!;
      return { clipped: t.scrollWidth > t.clientWidth + 1, right: t.getBoundingClientRect().right, rowRight: row.getBoundingClientRect().right };
    });
    expect(long.clipped, 'the long word wraps inside the row').toBe(false);
    expect(long.right).toBeLessThanOrEqual(long.rowRight);
  } finally {
    await app.close();
  }
});

test('the words take the row\'s width but for the first line (a float, no padding), also in the narrowest sidebar at 15 pt', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { memos: 2 });
  try {
    const probe = () =>
      rows(page).first().evaluate((row) => {
        const text = row.querySelector('.mr-text')!;
        const before = getComputedStyle(text, '::before');
        return { pad: getComputedStyle(text).paddingRight, float: before.float, room: before.width, wide: text.getBoundingClientRect().width, row: row.getBoundingClientRect().width };
      });
    const wide = await probe();
    expect(wide).toMatchObject({ pad: '0px', float: 'right', room: '22px' });
    // The sidebar at its least (180) and the text at 15 pt: the words still have more than the clock column and a spacer leave.
    await narrowest(page);
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    const narrow = await probe();
    expect(narrow.wide, `the words at 180 and 15 pt: ${JSON.stringify(narrow)}`).toBeGreaterThanOrEqual(56);
    expect(narrow.wide).toBeGreaterThan(narrow.row * 0.4);
  } finally {
    await app.close();
  }
});

test('one ring, on the row that has the focus: not while the draft field, the colour dot or its popup has it; a blur by another control keeps that control\'s focus; Tab walks the list as one stop', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { memos: 5 });
  try {
    const ringed = () => page.locator('[data-testid="memo-row"], [data-testid="memo-draft"]').evaluateAll((els) => els.filter((e) => getComputedStyle(e).boxShadow !== 'none').map((e) => (e as HTMLElement).dataset['rowId']));
    await rows(page).nth(1).click({ position: { x: 20, y: 8 } }); // selected, with the focus off the rows
    await page.getByTestId('video-play').focus();
    expect(await ringed(), 'a selected row without the focus has no ring').toEqual([]);
    await runMenuAccelerator(app, 'video.addMemo');
    await expect(fieldOf(page)).toBeFocused();
    expect(await ringed(), 'the draft field has the focus: no row ring').toEqual([]);
    await draft(page).getByTestId('memo-color').click();
    await expect(page.getByTestId('memo-color-list')).toBeVisible();
    expect(await ringed(), 'the popup has the focus: no row ring').toEqual([]);
    await page.keyboard.press('Escape');
    await fieldOf(page).fill('abc');
    await page.getByTestId('video-play').click();
    await expect(page.getByTestId('video-play')).toBeFocused(); // the blur kept the focus where the press put it
    expect(await ringed(), 'no row has the focus').toEqual([]);
    // The keyboard: one stop for the list; the dot and the pencil of its row come next, then Tab leaves the list.
    const first = rows(page).first();
    await first.focus();
    expect(await ringed()).toEqual([await first.getAttribute('data-row-id')]);
    await page.keyboard.press('Tab');
    await expect(first.getByTestId('memo-color')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(first.getByTestId('memo-edit')).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="memo-list"]') !== null)).toBe(false);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(first).toBeFocused();
    // A press on a row's dot selects that row.
    await rows(page).nth(3).getByTestId('memo-color').click();
    await page.keyboard.press('Escape');
    await expect(rows(page).nth(3)).toHaveAttribute('aria-current', 'true');
  } finally {
    await app.close();
  }
});

test('the empty pane says what to do and its button starts a draft; the dots layer is empty without memos', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { pane: false });
  try {
    await page.getByTestId('reader-nav-memos').click();
    await expect(page.getByTestId('memos-empty')).toContainText('시간 메모가 없습니다');
    // The key is the platform's (final review M4): ⇧⌘M on a Mac, Ctrl+Shift+M elsewhere, as the button's tooltip names it.
    const darwin = (await page.evaluate(() => document.documentElement.dataset['platform'])) === 'darwin';
    await expect(page.getByTestId('memos-empty')).toContainText(`재생하다가 ${darwin ? '⇧⌘M' : 'Ctrl+Shift+M'}을 누르면 그 시간에 메모를 남길 수 있습니다.`);
    await expect(page.getByTestId('memos-add')).toHaveText('현재 시간에 메모');
    await expect(dots(page)).toHaveCount(0);
    await expectNoSeriousA11y(page, 'time memos: empty');
    await page.getByTestId('memos-add').click();
    await expect(draft(page)).toBeVisible();
    await expect(fieldOf(page)).toBeFocused();
    await closeReaderTab(page).catch(() => undefined);
  } finally {
    await app.close();
  }
});

test('the pane with several memos has no serious a11y findings, a roving cursor with ↑ ↓ Home End, and the editing button is a Tab stop', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, { memos: 5 });
  try {
    await page.getByTestId('reader-nav-memos').click();
    await expect(rows(page)).toHaveCount(5);
    await expect(page.getByTestId('memo-list')).toHaveAttribute('role', 'list');
    await expectNoSeriousA11y(page, 'time memos: list');
    await rows(page).nth(0).focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows(page).nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(rows(page).nth(4)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(rows(page).nth(0)).toBeFocused();
    // The edit button comes after the row in the Tab order.
    await page.keyboard.press('Tab');
    await expect(rows(page).nth(0).getByTestId('memo-color')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(rows(page).nth(0).getByTestId('memo-edit')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(fieldOf(page)).toBeFocused();
  } finally {
    await app.close();
  }
});

test('a check question at a time (spec 13.8): accepted from the tutor, its row stands among the memos by its time, its answer folded (Space on the row too, said aloud); "메모 N개" leaves it out; a press stands the video still at its time within 500 ms; ⌫ deletes it and ⌘Z brings it back; a jump to it shows its row', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page, itemId } = await open(testInfo, { memos: 2 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId, paths: [SRT] });
    if (!attached.ok) throw new Error(attached.code);
    await consentAndChoose(page, 'fake');
    await nextFakeScript(page, app, 'propose');
    const asked = await answered(page, await askViaApi(page, { itemId, conversationId: null, text: '이 장면으로 확인 문제를 하나 내 주세요.', reader: timeReader({ timeMs: 40_000, durationMs: 60_000, trackId: attached.data.added[0]!.assetId }) }));
    const proposal = asked.answer.proposals?.find((p) => p.kind === 'check');
    expect(proposal, 'the propose script asks a check question at a cue').toBeDefined();
    const accepted = await decideViaApi(page, { messageId: asked.tutorMessageId, ordinal: proposal!.ordinal, action: 'accept' });
    if (!accepted.ok) throw new Error(accepted.code);
    const [card] = await cardRows(app, itemId);
    expect(card).toMatchObject({ id: accepted.data.result!.id, deletedAt: null, anchor: { kind: 'video' } });
    const at = (card!.anchor as { startMs: number }).startMs;
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(30_000);

    // Between the memos at 0:00 and 0:30, by its time; "메모 2개": the question is not a memo.
    const row = page.locator(`[data-testid="memo-row"][data-kind="card"]`);
    await expect(row).toHaveCount(1);
    await expect(rows(page)).toHaveCount(3);
    expect(await ats(page)).toEqual([0, at, 30_000]);
    await expect(page.getByTestId('memos-count')).toHaveText('메모 2개');
    await expect(row.getByTestId('card-question')).toHaveText(card!.question);
    await expect(row).toContainText('확인 문제');
    const toggle = row.getByTestId('card-fold-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(row.getByTestId('card-fold-answer')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(row.getByTestId('card-fold-answer')).toHaveText(`정답 · ${card!.answer}`);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Space on the row folds it too, and says so (as the 필기 pane's row does): Space is the row's key, its description the fold's action and, open,
    // the answer; the reader's polite live region says each change.
    const said = page.getByTestId('video-said');
    await expect(said).toHaveAttribute('aria-live', 'polite');
    expect((await videoState(page))!.paused).toBe(true);
    await expect(row).toHaveAttribute('aria-keyshortcuts', 'Space');
    await expect(row).toHaveAccessibleDescription('정답 보기');
    await row.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toHaveAccessibleDescription(`정답 가리기, 정답 · ${card!.answer}`);
    await expect(said).toContainText(`정답 · ${card!.answer}`);
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toHaveAccessibleDescription('정답 보기');
    await expect(said).toContainText('정답 보기');
    // The row keeps its Space (it names it): the video's play/pause, Space elsewhere, did not run.
    expect((await videoState(page))!.paused, 'Space on the question\'s row plays nothing').toBe(true);
    // The control: a memo's row names no Space, so there Space is the video's play/pause.
    await rows(page).nth(0).focus();
    await page.keyboard.press('Space');
    await expect.poll(async () => (await videoState(page))!.paused, { message: 'Space on a memo row plays' }).toBe(false);
    await page.keyboard.press('Space');
    await expect.poll(async () => (await videoState(page))!.paused).toBe(true);
    if (CHECK_SHOTS !== undefined) {
      fs.mkdirSync(CHECK_SHOTS, { recursive: true });
      await page.mouse.move(700, 300);
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(app, page, theme);
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        await page.screenshot({ path: path.join(CHECK_SHOTS, `memos-check-${theme}.png`) });
      }
      await setTheme(app, page, 'light');
    }
    await expectNoSeriousA11y(page, 'the memos pane with a check question');

    // A press while it plays: the video stands still at the question's time (as a still-frame card's row does).
    await seekTo(page, 40_000);
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
    await row.getByTestId('card-question').click();
    await expect.poll(async () => Math.abs((await timeMs(page)) - at), { timeout: 500 }).toBeLessThanOrEqual(500);
    await expect.poll(async () => (await videoState(page))!.paused, { timeout: 500 }).toBe(true);
    await expect(row).toHaveAttribute('aria-current', 'true');

    // ⌫ on the row deletes it in the library; ⌘Z brings it back; the memos are untouched.
    await row.focus();
    await page.keyboard.press('Backspace');
    await expect(row).toHaveCount(0);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).not.toBeNull();
    await runMenuCommand(app, 'edit.undo');
    await expect(row).toHaveCount(1);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).toBeNull();
    // Its menu is 필기 삭제 alone (plan P-13).
    await stubContextMenu(app, null);
    await row.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect((await recordedPopups(app))[0]!.map((i) => i.label)).toEqual(['필기 삭제']);
    // A jump to the question (the tutor's 확인 문제로 저장했습니다 chip): the sidebar shows the memos, the row rung and chosen, the video still at its time.
    await page.getByTestId('reader-nav-transcript').click();
    await seekTo(page, 50_000);
    await page.evaluate((c) => (window as unknown as { __learnReader: { getState(): { setPendingJump(j: unknown): void } } }).__learnReader.getState().setPendingJump({ kind: 'card', cardId: c }), card!.id);
    // The flash first: it lasts 1.5 s.
    await expect(row).toHaveClass(/is-flash/);
    await expect(page.getByTestId('reader-nav-memos')).toBeChecked();
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect.poll(async () => Math.abs((await timeMs(page)) - at)).toBeLessThanOrEqual(500);
    expect((await videoState(page))!.paused).toBe(true);
    expect(await live(app, itemId)).toHaveLength(2);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

// ---- shots (design critique) -------------------------------------------------------------------------------------------------------------------------
const shot = async (page: Page, name: string, theme: 'light' | 'dark') => {
  await fs.promises.mkdir(SHOTS!, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS!, `${name}-${theme}.png`) });
};
const setTheme = async (app: ElectronApplication, page: Page, theme: 'light' | 'dark') => {
  await app.evaluate(({ nativeTheme }, t) => void (nativeTheme.themeSource = t), theme);
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
};
/** No popup is left fading in or out: a shot never catches one half drawn. */
const settled = (page: Page) => expect(page.locator('.menu-popover')).toHaveCount(0);
const mk = (revisionId: string, kind: 'video' | 'audio', startMs: number, text: string, color: number) => ({ op: 'create', annotation: { id: randomUUID(), type: 'memo', color, anchor: { kind, revisionId, startMs, endMs: startMs }, body: { text } } });
const reload = (page: Page, itemId: string) => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
/** The sidebar at its narrowest (180): the pane separator moved by keys, as a hand would. */
async function narrowest(page: Page): Promise<void> {
  // The video's keymap takes ← on the separator (5 s back), so the edge is dragged, as a hand does.
  const sep = (await page.locator('#pane-separator').boundingBox())!;
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 200);
  await page.mouse.down();
  await page.mouse.move(100, sep.y + 200, { steps: 12 });
  await page.mouse.up();
  const width = async () => Math.round((await page.locator('[data-pane="sidebar"]').boundingBox())!.width);
  await expect.poll(width).toBeLessThanOrEqual(190);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

for (const theme of ['light', 'dark'] as const) {
  test(`shots (${theme}): the pane, a draft, editing, the dots, undo, focus, 180 px`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const { app, page, itemId, revisionId } = await open(testInfo);
    try {
      await setTheme(app, page, theme);
      await runMenuCommand(app, 'view.toggleInspector'); // the tutor's consent card is not what these shots are about
      await page.mouse.move(700, 300);
      await shot(page, 'empty', theme);
      await applyOps(page, itemId, [
        mk(revisionId, 'video', 3_000, '수용체와 리간드가 열쇠와 자물쇠처럼 맞아야 한다고 설명. 시험에 비유로 나온다고 함.', 1),
        mk(revisionId, 'video', 8_000, 'G 단백질이 GDP를 놓고 GTP를 잡는 단계. 다시 볼 것.', 4),
        mk(revisionId, 'video', 18_000, '100 × 100 = 10,000배 — 교재 42쪽과 같은 계산', 7),
        mk(revisionId, 'video', 18_400, '같은 자리 근처의 두 번째 메모', 2),
        mk(revisionId, 'video', 18_700, '세 번째', 3),
        mk(revisionId, 'video', 46_000, '끝 부분', 5),
      ] as never);
      await reload(page, itemId);
      await expect(rows(page)).toHaveCount(6);
      await seekTo(page, 10_000);
      await page.mouse.move(700, 300);
      await shot(page, 'list', theme);
      // The overlap away from the handle: the pointer on the top dot of the cluster, its tip.
      const top = (await dots(page).nth(4).boundingBox())!;
      await page.mouse.move(top.x + top.width / 2, top.y - 40);
      await page.mouse.move(top.x + top.width / 2 + 1, top.y + top.height / 2, { steps: 4 });
      await expect(page.getByTestId('memo-tip')).toBeVisible();
      await shot(page, 'overlap-tip', theme);
      await page.mouse.move(700, 300);
      // A row pressed: the video seeks to it.
      await rows(page).nth(2).click({ position: { x: 20, y: 8 } });
      await expect.poll(async () => Math.abs((await timeMs(page)) - 18_000)).toBeLessThanOrEqual(500);
      await shot(page, 'row-pressed', theme);
      // Keyboard: the row, then its dot and its pencil.
      await rows(page).nth(1).focus();
      await shot(page, 'row-focused', theme);
      await page.keyboard.press('Tab');
      await shot(page, 'focus-dot', theme);
      await page.keyboard.press('Tab');
      await shot(page, 'focus-pencil', theme);
      await page.mouse.move(700, 300);
      // Editing a saved memo.
      await rows(page).nth(1).getByTestId('memo-text').click();
      await expect(fieldOf(page)).toBeFocused();
      await shot(page, 'editing', theme);
      await page.keyboard.press('Escape');
      // The tip of the dot at 46 s, and the toolbar button's tooltip.
      const d = (await dots(page).nth(5).boundingBox())!;
      await page.mouse.move(d.x + d.width / 2, d.y - 40);
      await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 4 });
      await expect(page.getByTestId('memo-tip')).toBeVisible();
      await shot(page, 'dots-tip', theme);
      await page.mouse.move(700, 300);
      await page.getByTestId('video-add-memo').hover();
      await expect(page.getByRole('tooltip')).toBeVisible();
      await shot(page, 'button-tip', theme);
      await page.mouse.move(700, 300);
      // The colour popup, settled; then undo rings the row.
      await rows(page).nth(1).getByTestId('memo-color').click();
      await expect(page.getByTestId('memo-color-list')).toBeVisible();
      await expect.poll(() => page.locator('.menu-popover').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await shot(page, 'color-menu', theme);
      await page.getByTestId('memo-color-list').getByRole('menuitemradio', { name: '초록' }).click();
      await settled(page);
      await runMenuCommand(app, 'edit.undo');
      await expect(rows(page).nth(1)).toHaveClass(/is-flash/);
      await shot(page, 'undo-flash', theme);
      await expect(rows(page).nth(1)).not.toHaveClass(/is-flash/, { timeout: 4_000 });
      // A long memo, then the draft while playing: one syllable being composed, then the saved memo.
      await applyOps(page, itemId, [mk(revisionId, 'video', 30_000, '아주 긴 메모입니다 '.repeat(30).trim(), 6)] as never);
      await reload(page, itemId);
      await expect(rows(page)).toHaveCount(7);
      await page.mouse.move(700, 300);
      await shot(page, 'long', theme);
      await page.getByTestId('video-play').click();
      await runMenuAccelerator(app, 'video.addMemo');
      await expect(fieldOf(page)).toBeFocused();
      await shot(page, 'draft', theme);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition', { text: '시', selectionStart: 1, selectionEnd: 1 });
      await shot(page, 'draft-typing', theme);
      await cdp.send('Input.insertText', { text: '시험 중인 한글 메모' });
      await cdp.detach();
      await page.getByTestId('video-play').click();
      await shot(page, 'draft-text', theme);
      // The segments at 13 and 15 pt, and the narrowest sidebar at both.
      for (const pt of [13, 15]) {
        await page.evaluate((n) => window.learn.prefs.set({ fontSize: n as 13 }), pt);
        await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
        await page.mouse.move(700, 300);
        await shot(page, `segments-${pt}pt`, theme);
      }
      await runMenuCommand(app, 'view.toggleInspector'); // the pane separator is the sidebar's edge beside the panel
      await narrowest(page);
      await page.mouse.move(700, 300);
      await shot(page, 'narrow-15pt', theme);
      await page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('13');
      await page.mouse.move(700, 300);
      await shot(page, 'narrow-13pt', theme);
    } finally {
      await app.close();
    }
  });

  test(`shots (${theme}): ⇧⌘M with the sidebar folded, and the pane at 1024 and 960 beside the tutor`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const { app, page, itemId, revisionId } = await open(testInfo, { size: [1440, 900] });
    try {
      await setTheme(app, page, theme);
      await applyOps(page, itemId, [mk(revisionId, 'video', 8_000, 'G 단백질이 GDP를 놓고 GTP를 잡는 단계. 다시 볼 것.', 4), mk(revisionId, 'video', 18_000, '100 × 100 = 10,000배', 7)] as never);
      await reload(page, itemId);
      await runMenuCommand(app, 'view.toggleInspector');
      await runMenuCommand(app, 'view.toggleSidebar');
      await expect.poll(async () => (await page.locator('[data-pane="sidebar"]').boundingBox())?.width ?? 0).toBeLessThan(40);
      await runMenuAccelerator(app, 'video.addMemo');
      await expect(fieldOf(page)).toBeFocused();
      await shot(page, 'folded-then-memo', theme);
      await page.keyboard.press('Escape');
      for (const [w, h, name] of [[1024, 768, 'w1024'], [960, 800, 'w960-tutor']] as const) {
        await (await mainWindow(app)).evaluate((win, [a, b]) => win.setContentSize(a, b), [w, h] as const);
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
        if (name === 'w960-tutor') await runMenuCommand(app, 'view.toggleInspector');
        // A narrow window folds the sidebar by itself: the shot is of the pane opened over it, as the mockup's w960-open.
        if (((await page.locator('[data-pane="sidebar"]').boundingBox())?.width ?? 0) < 40) await runMenuCommand(app, 'view.toggleSidebar');
        await expect.poll(async () => (await page.locator('[data-pane="sidebar"]').boundingBox())?.width ?? 0).toBeGreaterThan(150);
        await page.mouse.move(500, 300);
        await shot(page, `list-${name}`, theme);
      }
    } finally {
      await app.close();
    }
  });

  test(`shots (${theme}): an audio with memos, its draft and its empty pane`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const { app, page, itemId, revisionId } = await open(testInfo, { file: MP3 });
    try {
      await setTheme(app, page, theme);
      await runMenuCommand(app, 'view.toggleInspector');
      await page.mouse.move(700, 300);
      await shot(page, 'audio-empty', theme);
      await applyOps(page, itemId, [
        mk(revisionId, 'audio', 4_000, '개념 정의는 교재 12쪽을 그대로 읽어 줌.', 1),
        mk(revisionId, 'audio', 21_000, '예제 풀이 순서를 다시 들을 것', 4),
        mk(revisionId, 'audio', 47_000, '시험 범위 안내', 2),
      ] as never);
      await reload(page, itemId);
      await expect(rows(page)).toHaveCount(3);
      await page.mouse.move(700, 300);
      await shot(page, 'audio', theme);
      await runMenuAccelerator(app, 'video.addMemo');
      await expect(fieldOf(page)).toBeFocused();
      await shot(page, 'audio-draft', theme);
    } finally {
      await app.close();
    }
  });
}
