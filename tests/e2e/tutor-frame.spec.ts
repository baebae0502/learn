// M8b Task 15: 지금 화면 붙이기 (spec 9; K31, K32, K35, P-26, P-27) — the video's own frame, taken in the window from the reader's <video>, goes to the
// next question only: its button and ⇧⌘A, the chip, the bubble's picture with its time, the sent list, a failure before the answer, a resend,
// an agent without images, the session read again. The fake agent only. Fixtures: lecture-60s.mp4 (+ its .ko.srt), lecture-60s.mp3, paper-100.pdf.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import {
  FIXTURES, closeReaderTab, expectDisabledReason, expectTooltipText, hoverLikeUser, importPaths, launch, mainWindow, menuItemEnabled, messageImage, openItem, readerTab, runMenuAccelerator,
  runMenuCommand, tutorFakeLog, tutorFakeScript, tutorProcesses, videoReady, videoState, type Session,
} from './helpers';
import { consentAndChoose, installFakeAgents } from './tutor-helpers';

const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };
const nb = (s: string) => s.replace(/ /g, ' ').replace(/⁠/g, '');
const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
type Where = { outputPath(...p: string[]): string };

const input = (page: Page) => page.getByTestId('tutor-input');
const chip = (page: Page) => page.locator('[data-testid="passage-chip"][data-kind="frame"]');
const button = (page: Page) => page.getByTestId('attach-frame');
const bubble = (page: Page) => page.getByTestId('bubble-frame');

/** The shown video stands at `seconds`, its picture decoded: the element's own clock and no seek still on its way. */
async function seekTo(page: Page, seconds: number): Promise<void> {
  await page.evaluate((s) => {
    (document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement).currentTime = s;
  }, seconds);
  await expect.poll(async () => (await videoState(page))!.timeMs).toBe(seconds * 1000);
  await expect
    .poll(() => page.evaluate(() => {
      const v = document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement;
      return !v.seeking && v.readyState >= 2;
    }))
    .toBe(true);
}

/** A time reader's tab with its subtitles, the consent given, the fake chosen and the tutor shown, the video paused at 12 s. */
async function atTutor(where: Where, script: Parameters<typeof tutorFakeScript>[1] = 'answer', opts: { reopen?: boolean } = {}): Promise<Session & { itemId: string }> {
  const s = await launch(...dirs(where), UNSET);
  // Before any panel can start an agent ahead: one agent serves the whole test, with the script it starts with.
  await tutorFakeScript(s.app, script);
  await (await mainWindow(s.app)).evaluate((win) => win.setContentSize(1440, win.getContentSize()[1]!));
  let itemId: string;
  if (opts.reopen === true) {
    // The window comes back on the reader tab it closed with, on a new empty session.
    itemId = await s.page.evaluate(() => window.learn.library.list().then((r) => (r.ok ? r.data.find((i) => i.title === 'lecture-60s')?.id ?? '' : '')));
    expect(itemId).not.toBe('');
    await expect(readerTab(s.page, itemId)).toHaveCount(1);
    await videoReady(s.page);
  } else {
    const [item] = await importPaths(s.page, [LECTURE]);
    itemId = item!.id;
    await openItem(s.page, 'lecture-60s');
    await videoReady(s.page);
    const attached = await s.page.evaluate((i) => window.learn.subtitles.attach(i), { itemId, paths: [SRT] });
    expect(attached.ok).toBe(true);
    await expect(s.page.getByTestId('transcript-search')).toBeEnabled();
  }
  await consentAndChoose(s.page, 'fake');
  await runMenuCommand(s.app, 'view.inspectorTutor');
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  return Object.assign(s, { itemId });
}

async function send(page: Page, text: string): Promise<void> {
  await expect(input(page)).toBeEditable();
  await input(page).click();
  await page.keyboard.insertText(text);
  await expect(input(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}

const prompts = async (app: ElectronApplication) => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');
const imagesOf = (entry: Awaited<ReturnType<typeof prompts>>[number]) => entry.blocks.flatMap((b) => (b.type === 'image' ? [b] : []));

/** The thread's messages as sessions.get reads them (ids, roles, what was sent). */
async function thread(page: Page, itemId: string) {
  return page.evaluate(async (id) => {
    const list = await window.learn.sessions.list({ itemId: id });
    if (!list.ok || list.data.length < 1) throw new Error('sessions.list');
    const t = await window.learn.sessions.get({ conversationId: list.data[0]!.id });
    if (!t.ok) throw new Error(t.code);
    return { conversationId: list.data[0]!.id, messages: t.data.messages };
  }, itemId);
}

/** Whether a picture really is on the element: decoded, and not one flat colour (it is the video's picture, not a blank). */
async function showsPicture(img: ReturnType<Page['getByTestId']>): Promise<{ width: number; height: number; flat: boolean }> {
  return img.evaluate((el) => {
    const i = el as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 18;
    const g = c.getContext('2d')!;
    g.drawImage(i, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    let min = 255;
    let max = 0;
    for (let k = 0; k < d.length; k += 4) {
      const y = (d[k]! + d[k + 1]! + d[k + 2]!) / 3;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
    return { width: i.naturalWidth, height: i.naturalHeight, flat: max - min < 8 };
  });
}

/** The open tooltip lies inside the right panel, 4 px in from each edge (once its position has settled). */
async function insidePanel(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const tip = (await page.getByRole('tooltip').boundingBox())!;
      const panel = (await page.locator('[data-pane="inspector"]').boundingBox())!;
      return [tip.x >= panel.x + 4 - 1, tip.x + tip.width <= panel.x + panel.width - 4 + 1];
    }, { message: 'the tooltip stays inside the panel' })
    .toEqual([true, true]);
}

async function noAgentLeft(app: ElectronApplication, page: Page): Promise<void> {
  expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  await expect.poll(async () => (await tutorProcesses(app)).count, { message: 'no agent process left' }).toBe(0);
}

test('the button and ⇧⌘A take the video\'s own frame: a chip with its time and its thumbnail, a second press adds another chip (the text area may have the focus), × takes one off', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    await seekTo(page, 12);
    // The button is first in the foot, named by the command, off nowhere here; no chip before it is pressed.
    await expect(chip(page)).toHaveCount(0);
    await expect(button(page)).toHaveAccessibleName(/^지금\s화면 붙이기$/);
    await expectDisabledReason(button(page), null);
    await button(page).click();
    await expect(chip(page)).toBeVisible();
    expect(nb(await chip(page).getByTestId('passage-chip-body').innerText())).toBe('지금 화면 · 0:12');
    await expect(chip(page)).toHaveAttribute('data-at-ms', '12000');
    await expect(input(page)).toBeFocused();
    await expect(chip(page).getByTestId('passage-remove')).toHaveAccessibleName('화면 떼기');
    // The thumbnail is the video's picture at its decoded size cut to 1280 (never a flat colour).
    const thumb = chip(page).getByTestId('passage-thumb');
    await expect.poll(async () => (await showsPicture(thumb)).width).toBe(1280);
    expect(await showsPicture(thumb)).toEqual({ width: 1280, height: 720, flat: false });
    // 22 high, the thumbnail 32 × 18 inset 2.
    const box = (await chip(page).boundingBox())!;
    expect(box.height).toBe(22);
    const t = (await thumb.boundingBox())!;
    expect([t.width, t.height, t.x - box.x, t.y - box.y]).toEqual([32, 18, 2, 2]);
    await expectNoSeriousA11y(page, 'frame chip');

    // The text area has the focus: ⇧⌘A is a menu accelerator, so it reaches there; a new picture is added after the old one — a frame
    // never replaces one (T1b 3.2) — and the two are numbered.
    await seekTo(page, 20);
    await input(page).click();
    await runMenuAccelerator(app, 'tutor.attach');
    await expect(chip(page)).toHaveCount(2);
    await expect(chip(page).nth(0)).toHaveAttribute('data-at-ms', '12000');
    await expect(chip(page).nth(1)).toHaveAttribute('data-at-ms', '20000');
    await expect(chip(page).nth(0).getByTestId('passage-num')).toHaveText('1');
    await expect(chip(page).nth(1).getByTestId('passage-num')).toHaveText('2');
    expect(nb(await chip(page).nth(1).getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toBe('2 지금 화면 · 0:20');
    await expect(input(page)).toBeFocused();

    // × takes one off and the focus goes to the text area; the other stays (and is alone again, without its number).
    await chip(page).nth(0).getByTestId('passage-remove').click();
    await expect(chip(page)).toHaveCount(1);
    await expect(chip(page)).toHaveAttribute('data-at-ms', '20000');
    await expect(chip(page).getByTestId('passage-num')).toHaveCount(0);
    await expect(input(page)).toBeFocused();
    await chip(page).getByTestId('passage-remove').click();
    await expect(chip(page)).toHaveCount(0);
    await expect(input(page)).toBeFocused();
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a frame goes with its question only: the picture block is the stored one (1280 × 720, same checksum), the bubble draws it with its time chip, the sent line counts it, and the next question carries none', async ({}, testInfo) => {
  const { app, page, itemId } = await atTutor(testInfo);
  try {
    await seekTo(page, 12);
    await button(page).click();
    await expect(chip(page)).toBeVisible();
    await send(page, '이 화면에 무엇이 보이나요?');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    // The chip is empty once the question went (the next question is asked without pressing again).
    await expect(chip(page)).toHaveCount(0);

    const [first] = await prompts(app);
    const blocks = imagesOf(first!);
    expect(blocks).toHaveLength(1);
    const { messages, conversationId } = await thread(page, itemId);
    const question = messages.find((m) => m.role === 'user')!;
    const stored = await messageImage(app, question.id);
    expect(stored).toMatchObject({ width: 1280, height: 720 });
    expect(blocks[0]).toMatchObject({ type: 'image', mimeType: 'image/jpeg', sha256: stored!.sha256, bytes: stored!.bytes });
    expect(stored!.bytes).toBeLessThanOrEqual(1_048_576);
    expect(question.sent).toMatchObject({ passages: { frames: 1 } });
    expect(question.sent?.imagesUnsent).toBeUndefined();
    // The picture went to the agent as a picture: the fake says it saw one.
    await expect(answer).toContainText('붙인 화면도 함께 받았습니다.');
    // A frame is a passage the question carried, so the context chip says 붙인 것 확인 (T1b: it names what was attached, not a selection) — live, and read again from the stored thread.
    const kinds = () => page.getByTestId('tool-chip').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    await expect.poll(kinds).toContain('selection');
    expect(await kinds()).not.toContain('position');

    // The bubble: the picture at most 160 × 90 on the stage's colour, its name, and its time chip under it.
    await expect(bubble(page)).toHaveAttribute('role', 'img');
    await expect(bubble(page)).toHaveAttribute('aria-label', '붙인 화면 · 0:12');
    await expect(bubble(page)).toHaveAttribute('data-loaded', '');
    expect(await showsPicture(bubble(page).locator('img'))).toEqual({ width: 1280, height: 720, flat: false });
    const picture = (await bubble(page).boundingBox())!;
    expect([picture.width, picture.height]).toEqual([160, 90]);
    const timeChip = page.getByTestId('bubble-frame-time');
    await expect(timeChip).toHaveText('0:12');
    await expect(timeChip).toHaveAttribute('data-cite', 'go');
    // Its tooltip stands above the chip: below it would cover the question's first line.
    // The column may still settle at the end of an answer: the pointer goes to where the chip is now, and again if it moved.
    await expect(async () => {
      await page.mouse.move(700, 450);
      await timeChip.scrollIntoViewIfNeeded();
      const at = (await timeChip.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
      expect(await timeChip.evaluate((el) => el.matches(':hover'))).toBe(true);
    }).toPass({ timeout: 10_000 });
    await expectTooltipText(page, '0:12 지점으로 이동', 'bubble-frame-time');
    const [tip, chipBox] = [(await page.getByRole('tooltip').boundingBox())!, (await timeChip.boundingBox())!];
    expect(tip.y + tip.height, 'the tooltip ends above the chip').toBeLessThanOrEqual(chipBox.y);
    await page.mouse.move(5, 5);
    // The sent line counts the screen that went, and its list names it.
    const scope = page.getByTestId('sent-scope');
    await expect(scope).toHaveText(nb('그림 1 · 자료 1'));
    await scope.click();
    await expect(page.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 지금 화면 · 0:12'));
    await expectNoSeriousA11y(page, 'frame bubble and its list');
    await scope.click();

    // The time chip and the picture seek to 12 s (from elsewhere, paused as the cites go).
    await seekTo(page, 40);
    await timeChip.click();
    await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThanOrEqual(11_900);
    expect((await videoState(page))!.timeMs).toBeLessThan(12_500);
    await seekTo(page, 40);
    await bubble(page).click();
    await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThanOrEqual(11_900);
    expect((await videoState(page))!.timeMs).toBeLessThan(12_500);

    // The next question is asked without pressing: no picture block. The first question's block above is the positive control.
    await send(page, '그 뒤에는 무엇이 나오나요?');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    await expect(page.getByTestId('tutor-answer')).toHaveCount(2);
    const all = await prompts(app);
    expect(all).toHaveLength(2);
    expect(imagesOf(all[1]!)).toEqual([]);
    expect(await messageImage(app, (await thread(page, itemId)).messages.filter((m) => m.role === 'user')[1]!.id)).toBeNull();
    await expect(bubble(page)).toHaveCount(1);
    expect(conversationId).toBeTruthy();
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('the chip taken off with × does not go: the next question carries no picture (the question before it, which pressed, is the control)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    await seekTo(page, 12);
    await button(page).click();
    await send(page, '붙인 화면은 무엇인가요?');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    expect(imagesOf((await prompts(app))[0]!)).toHaveLength(1);
    await button(page).click();
    await expect(chip(page)).toBeVisible();
    await chip(page).getByTestId('passage-remove').click();
    await expect(chip(page)).toHaveCount(0);
    await send(page, '이 질문에는 화면이 없습니다.');
    await expect(page.getByTestId('tutor-answer')).toHaveCount(2);
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const all = await prompts(app);
    expect(all).toHaveLength(2);
    expect(imagesOf(all[1]!)).toEqual([]);
    await expect(bubble(page)).toHaveCount(1);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('the picture is read again: another tab and back keeps it, and after a restart the session\'s bubble draws it from sessions:image', async ({}, testInfo) => {
  let conversationId = '';
  let userMessageId = '';
  const first = await atTutor(testInfo);
  try {
    await seekTo(first.page, 12);
    await button(first.page).click();
    await send(first.page, '이 화면에 무엇이 보이나요?');
    await expect(first.page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    await expect(bubble(first.page)).toHaveAttribute('data-loaded', '');
    const t = await thread(first.page, first.itemId);
    conversationId = t.conversationId;
    userMessageId = t.messages.find((m) => m.role === 'user')!.id;
    // Another tab and back: the tab's session shows as it was, its picture there.
    await first.page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await readerTab(first.page, first.itemId).click();
    await expect(bubble(first.page)).toHaveAttribute('data-loaded', '');
    expect(await showsPicture(bubble(first.page).locator('img'))).toMatchObject({ width: 1280, height: 720, flat: false });
    await noAgentLeft(first.app, first.page);
  } finally {
    await first.app.close();
  }
  // A new run starts on a new empty session: the old one is opened from the sessions list, and its picture is read.
  const second = await atTutor(testInfo, 'answer', { reopen: true });
  try {
    await expect(bubble(second.page)).toHaveCount(0);
    await runMenuCommand(second.app, 'reader.showSessions');
    const row = second.page.locator(`[data-testid="session-row"][data-conversation-id="${conversationId}"]`);
    await row.click();
    await expect(bubble(second.page)).toHaveAttribute('data-loaded', '');
    expect(await showsPicture(bubble(second.page).locator('img'))).toEqual({ width: 1280, height: 720, flat: false });
    expect(await messageImage(second.app, userMessageId)).toMatchObject({ width: 1280, height: 720 });
    await expect(second.page.getByTestId('bubble-frame-time')).toHaveText('0:12');
    await expectNoSeriousA11y(second.page, 'the session read again with its picture');
    await noAgentLeft(second.app, second.page);
  } finally {
    await second.app.close();
  }
});

test('once the answer is stored the window lets go of the picture it sent: the bubble reads the stored one through sessions:image and still shows it', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'slow');
  try {
    await seekTo(page, 12);
    await button(page).click();
    const sentUrl = (await chip(page).getByTestId('passage-thumb').getAttribute('src'))!;
    expect(sentUrl).toMatch(/^blob:/);
    /** Whether an address still gives a picture (a revoked blob: address fails to load). */
    const loads = (url: string) => page.evaluate((u) => new Promise<boolean>((done) => {
      const img = new Image();
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = u;
    }), url);
    await send(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    // Positive control: while its answer comes, the bubble draws the address the chip had, and that address loads.
    await expect(bubble(page).locator('img')).toHaveAttribute('src', sentUrl);
    expect(await loads(sentUrl)).toBe(true);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    // The answer stored, the window holds the picture no more: the address is let go and the bubble draws the stored picture.
    await expect.poll(() => bubble(page).locator('img').getAttribute('src')).not.toBe(sentUrl);
    expect(await loads(sentUrl)).toBe(false);
    await expect(bubble(page)).toHaveAttribute('data-loaded', '');
    await expect.poll(async () => (await showsPicture(bubble(page).locator('img'))).width).toBe(1280);
    expect(await showsPicture(bubble(page).locator('img'))).toEqual({ width: 1280, height: 720, flat: false });
    await expect(page.getByTestId('bubble-frame-time')).toHaveText('0:12');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('⇧⌘A from 정보, from a folded panel and from both: the panel opens on 튜터, the chip comes and the text area has the focus (spec 9.1)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    const shown = () => page.getByTestId('shell').getAttribute('data-inspector');
    let at = 10;
    for (const start of ['info', 'folded', 'folded on info'] as const) {
      await seekTo(page, at);
      if (start !== 'folded') {
        await runMenuCommand(app, 'view.inspectorInfo');
        await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
        await expect(page.getByTestId('tutor-panel'), start).toHaveCount(0);
      }
      if (start !== 'info') {
        await page.getByTestId('inspector-toggle').click();
        await expect.poll(shown, { message: start }).toBe('hidden');
      }
      await page.getByTestId('video-stage').focus();
      await runMenuAccelerator(app, 'tutor.attach');
      await expect.poll(shown, { message: start }).toBe('shown');
      await expect(page.getByTestId('inspector'), start).toHaveAttribute('data-mode', 'tutor');
      await expect(chip(page), start).toHaveAttribute('data-at-ms', String(at * 1000));
      await expect(input(page), start).toBeFocused();
      await chip(page).getByTestId('passage-remove').click();
      await expect(chip(page)).toHaveCount(0);
      at += 10;
    }
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('an agent without images gets no picture block: the list says 지금 화면 · 0:12 — 보내지 못함, the sent line counts no picture, and the bubble still has its picture', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'no-image');
  try {
    await seekTo(page, 12);
    await button(page).click();
    await send(page, '이 화면에 무엇이 보이나요?');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const [only] = await prompts(app);
    expect(only!.blocks.length).toBeGreaterThan(0);
    expect(imagesOf(only!)).toEqual([]);
    await expect(bubble(page)).toHaveAttribute('data-loaded', '');
    await expect(page.getByTestId('bubble-frame-time')).toHaveText('0:12');
    const scope = page.getByTestId('sent-scope');
    await expect(scope).toHaveText(nb('자료 1'));
    await scope.click();
    await expect(page.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 지금 화면 · 0:12 — 보내지 못함'));
    await expectNoSeriousA11y(page, 'the frame not sent');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a failure mid-answer then 다시 보내기 sends the same picture again (same checksum)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'fail-mid');
  try {
    await seekTo(page, 12);
    await button(page).click();
    await send(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'failed');
    const resend = page.getByTestId('tutor-resend');
    await expect(resend).toBeVisible();
    await tutorFakeScript(app, 'answer');
    await resend.click();
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    const all = await prompts(app);
    expect(all).toHaveLength(2);
    const [a, b] = [imagesOf(all[0]!), imagesOf(all[1]!)];
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(b[0]!.sha256).toBe(a[0]!.sha256);
    // The picture is still the bubble's after the resend.
    await expect(bubble(page)).toHaveAttribute('data-loaded', '');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a failure before the answer gives the question and its chip back to the composer — the chip with its picture — and a screen taken since stays instead', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'fail-before');
  try {
    await seekTo(page, 12);
    await button(page).click();
    await expect(chip(page)).toBeVisible();
    await send(page, '이 화면은 무엇인가요?');
    await expect(page.getByTestId('tutor-failure')).toHaveAttribute('data-phase', 'before');
    await expect(input(page)).toHaveValue('이 화면은 무엇인가요?');
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).toHaveAttribute('data-at-ms', '12000');
    expect(await showsPicture(chip(page).getByTestId('passage-thumb'))).toEqual({ width: 1280, height: 720, flat: false });
    await expect(bubble(page)).toHaveCount(0);
    await expect(input(page)).toBeFocused();
    await expectNoSeriousA11y(page, 'a failure before the answer with the frame given back');

    // One ↩ sends it again with the same picture (the first prompt, which had none to read back, is the count's start).
    await tutorFakeScript(app, 'answer');
    await input(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    const all = await prompts(app);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(imagesOf(all.at(-1)!)).toHaveLength(1);
    await expect(chip(page)).toHaveCount(0);
    await expect(bubble(page)).toHaveAttribute('data-loaded', '');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a deleted session takes its picture: gone for good at the next start', async ({}, testInfo) => {
  let userMessageId = '';
  const first = await atTutor(testInfo);
  try {
    await seekTo(first.page, 12);
    await button(first.page).click();
    await send(first.page, '이 화면에 무엇이 보이나요?');
    await expect(first.page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const t = await thread(first.page, first.itemId);
    userMessageId = t.messages.find((m) => m.role === 'user')!.id;
    expect(await messageImage(first.app, userMessageId)).toMatchObject({ width: 1280, height: 720 });
    expect(await first.page.evaluate((c) => window.learn.sessions.delete({ conversationId: c }), t.conversationId)).toMatchObject({ ok: true });
    await noAgentLeft(first.app, first.page);
  } finally {
    await first.app.close();
  }
  const second = await launch(...dirs(testInfo), UNSET);
  try {
    await expect.poll(() => messageImage(second.app, userMessageId), { message: 'the deleted session\'s picture purged at the start' }).toBeNull();
  } finally {
    await second.app.close();
  }
});

test('an audio with no subtitles and a PDF have no button, and ⇧⌘A is off in the menu there (the video tab is the control: on; an audio with a sentence on has 지금 문장 붙이기, commands-coverage)', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    // Positive control: a video with the consent given has the button and the menu item.
    await expect(button(page)).toBeVisible();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    await closeReaderTab(page);

    const [audio] = await importPaths(page, [LECTURE_MP3]);
    await importPaths(page, [PAPER]);
    await page.locator(`[data-testid="item-row"][data-item-id="${audio!.id}"]`).dblclick();
    await videoReady(page);
    await expect.poll(async () => (await videoState(page))!.media).toBe('audio');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(input(page)).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
    await closeReaderTab(page);

    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(input(page)).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
    // The PDF tutor's tooltips stay inside the panel too (the agent button, the send button).
    for (const id of ['tutor-agent', 'tutor-send']) {
      await page.mouse.move(5, 5);
      await hoverLikeUser(page, id);
      await expect(page.getByRole('tooltip')).toBeVisible();
      await insidePanel(page);
    }
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('while an answer comes the button is off with its reason after the name (its description reads both), ⇧⌘A is off, and the chip waits for the next question; the stage takes the item off too', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo, 'slow');
  try {
    await seekTo(page, 12);
    await send(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    await expectDisabledReason(button(page), '지금 화면 붙이기 — 답을 받는 중입니다');
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
    await hoverLikeUser(page, 'attach-frame');
    await expectTooltipText(page, '지금 화면 붙이기답을 받는 중입니다', 'attach-frame');
    await insidePanel(page);
    await expectNoSeriousA11y(page, 'the frame button off while an answer comes');
    // A press does nothing: no chip.
    await button(page).click({ force: true });
    await expect(chip(page)).toHaveCount(0);
    await tutorFakeScript(app, 'answer');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    await expectDisabledReason(button(page), null);
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    // The stage hides the panel: the key is off there.
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
  } finally {
    await app.close();
  }
});

test('the button and the chip say what they are: the tooltip carries ⇧⌘A, the chip\'s says it goes with the question, × says 화면 떼기', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    await seekTo(page, 12);
    await hoverLikeUser(page, 'attach-frame');
    await expectTooltipText(page, /^지금\s화면 붙이기(⇧⌘A|Ctrl\+Shift\+A)$/, 'attach-frame');
    // The composer's left-most control: its tooltip is kept 4 px inside the panel (it is centred, and wider than the button's half of the panel).
    await insidePanel(page);
    await button(page).click();
    await expect(chip(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, '질문에 붙은 화면 · 0:12 — 질문과 함께 보냅니다', 'passage-chip-body');
    await insidePanel(page);
    await expectNoSeriousA11y(page, 'the frame chip with its tooltip');
    await page.mouse.move(5, 5);
    await hoverLikeUser(page, 'passage-remove');
    await expectTooltipText(page, '화면 떼기', 'passage-remove');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a capture that fails (a tainted canvas) says so in one line for 3 s and leaves the chip as it was', async ({}, testInfo) => {
  const { app, page } = await atTutor(testInfo);
  try {
    await seekTo(page, 12);
    // Positive control: the same press takes the picture.
    await button(page).click();
    await expect(chip(page)).toHaveAttribute('data-at-ms', '12000');
    await expect(page.getByTestId('frame-failed')).toHaveCount(0);
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = () => {
        throw new DOMException('tainted', 'SecurityError');
      };
    });
    await seekTo(page, 20);
    await button(page).click();
    const line = page.getByTestId('frame-failed');
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute('role', 'status');
    expect(nb(await line.innerText())).toBe('이 화면을 붙이지 못했습니다. 잠시 뒤 다시 누르세요.');
    await expect(chip(page)).toHaveAttribute('data-at-ms', '12000');
    await expectNoSeriousA11y(page, 'the frame failure line');
    // It stands for 3 s and then goes by itself.
    await expect(line).toHaveCount(0, { timeout: 8_000 });
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

// The live case's own steps with the fake as Claude Code (tutor-live.spec.ts: the frame): a video with no subtitles, the consent and the chooser by
// the screen, 시작, the video set to 12 s, and ⇧⌘A from the menu at once — before any question, with no wait for the seek to land.
test('⇧⌘A right after a seek on a video with no subtitles, before any question, takes the frame at that time (the live case\'s steps)', async ({}, testInfo) => {
  const bins = installFakeAgents(testInfo.outputPath('npm'), { cli: '2.1.318', adapter: '0.103.0' });
  const { app, page } = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: bins } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    await importPaths(page, [LECTURE]);
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    const claude = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
    await expect(claude).toBeVisible();
    await expect(page.getByTestId('agent-searching')).toHaveCount(0);
    await expect(claude.getByTestId('agent-flag')).toHaveText('준비됨');
    await claude.click();
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    await page.evaluate(() => {
      (document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement).currentTime = 12;
    });
    await expect.poll(async () => (await videoState(page))!.timeMs).toBe(12_000);
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    await runMenuCommand(app, 'tutor.attach');
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).toHaveAttribute('data-at-ms', '12000');
    await expect(page.getByTestId('frame-failed')).toHaveCount(0);
    await expect(input(page)).toBeFocused();

    // The press in the very task that starts a seek (→, ., a transcript row, the bar — each sets the element's time): the seek is surely on its
    // way, and the picture is the one at its end.
    const seekingAtPress = await page.evaluate(() => {
      const v = document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement;
      v.currentTime = 20;
      const seeking = v.seeking && v.readyState < 2;
      (document.querySelector('[data-testid="attach-frame"]') as HTMLElement).click();
      return seeking;
    });
    expect(seekingAtPress, 'the seek was on its way at the press').toBe(true);
    await expect(chip(page)).toHaveCount(2);
    await expect(chip(page).nth(1)).toHaveAttribute('data-at-ms', '20000');
    await expect(page.getByTestId('frame-failed')).toHaveCount(0);
  } finally {
    await app.close();
  }
});
