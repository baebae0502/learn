// M9a Task 18 (spec 10, 20.2, AC04): a still frame kept as a card and drawn on — the bar and the surface, the strokes in frame coordinates that stay on the subject
// through every letterbox and pillarbox, the thumbnail's own strokes, the overlay at the card's time, the end conditions, the failure line. The shots for the
// design critique are written only when LEARN_T18_SHOTS names a folder; never a check.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { canvasMask, savedPathMask, windowsOfDifference } from './ink-compare';
import { annotationImage, annotationRows, fillFrameCard } from './annotation-helpers';
import { FIXTURES, importPaths, launch, mainWindow, menuItemEnabled, openItem, runMenuCommand, videoReady, videoState, windowReach } from './helpers';
import { inkPathPoints } from '../../apps/desktop/src/renderer/src/viewers/inkSmooth';

const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
const WIDE = path.join(FIXTURES, 'wide-21x9.mp4');
const PORTRAIT = path.join(FIXTURES, 'portrait-9x16.mp4');
const SHOTS = process.env['LEARN_T18_SHOTS'];

interface Box { left: number; top: number; width: number; height: number }
interface Probe { box: Box; strokes: Array<Array<[number, number]>> }
type FrameWin = { __learnAnnotations: { framePaths?: () => Probe | null } };

const nb = (s: string) => s.replace(/\u00a0/g, ' ');

async function open(testInfo: { outputPath(...p: string[]): string }, file: string, size: [number, number] = [1440, 900]): Promise<{ app: ElectronApplication; page: Page; itemId: string }> {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  await (await mainWindow(s.app)).evaluate((win, [a, b]) => win.setContentSize(a, b), size);
  const [doc] = await importPaths(s.page, [file]);
  await openItem(s.page, path.basename(file).replace(/\.[^.]+$/, ''));
  await videoReady(s.page);
  await s.page.waitForFunction(() => (window as unknown as Partial<FrameWin>).__learnAnnotations !== undefined);
  return { app: s.app, page: s.page, itemId: doc!.id };
}

const resize = async (app: ElectronApplication, w: number, h: number) => (await mainWindow(app)).evaluate((win, [a, b]) => win.setContentSize(a, b), [w, h] as const);
const probe = (page: Page) => page.evaluate(() => (window as unknown as FrameWin).__learnAnnotations.framePaths?.() ?? null);
const stageBox = async (page: Page) => (await page.getByTestId('video-stage').boundingBox())!;
const cardRowsOf = async (app: ElectronApplication, itemId: string) => (await annotationRows(app, itemId)).filter((r) => r.type === 'frame' && r.deletedAt === null);
const strokesOf = async (app: ElectronApplication, itemId: string): Promise<Array<{ color: number; size: number; points: number[] }>> => {
  const [card] = await cardRowsOf(app, itemId);
  return card ? (card.body as { strokes: Array<{ color: number; size: number; points: number[] }> }).strokes : [];
};
const timeMs = async (page: Page) => (await videoState(page))!.timeMs;
const bar = (page: Page) => page.getByTestId('frame-bar');
const surface = (page: Page) => page.getByTestId('frame-surface');
const rows = (page: Page) => page.getByTestId('memo-row');

async function seekTo(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => {
    document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = t / 1000;
  }, ms);
  await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(ms - 50);
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
}

/** The picture the card is made from, kept as the capture's blob: its bytes' checksum is what the library must hold. */
async function watchCapture(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __blobs: Blob[] };
    w.__blobs = [];
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      if (b instanceof Blob) w.__blobs.push(b);
      return make(b);
    };
  });
}
const capturedSha = (page: Page) =>
  page.evaluate(async () => {
    const b = (window as unknown as { __blobs: Blob[] }).__blobs.find((x) => x.type === 'image/jpeg')!;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()));
    return [...hash].map((x) => x.toString(16).padStart(2, '0')).join('');
  });

/** A drag through points given as shares of the frame box now, one event to each point (so the stroke has exactly those points). */
async function drag(page: Page, shares: Array<[number, number]>): Promise<void> {
  const box = (await surface(page).boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + x * box.width, box.y + y * box.height] as const;
  await page.mouse.move(...at(shares[0]!));
  await page.mouse.down();
  for (const p of shares.slice(1)) await page.mouse.move(...at(p), { steps: 1 });
  await page.mouse.up();
}

/** The largest distance, in shares of the box as it is now, between the overlay's stroke points and the shares the card keeps. */
async function error(page: Page, kept: number[]): Promise<number> {
  const p = await probe(page);
  if (!p || p.strokes.length === 0) return Infinity;
  let worst = 0;
  p.strokes[0]!.forEach(([x, y], i) => {
    worst = Math.max(worst, Math.abs((x - p.box.left) / p.box.width - kept[2 * i]!), Math.abs((y - p.box.top) / p.box.height - kept[2 * i + 1]!));
  });
  return worst;
}

const ARROW: Array<[number, number]> = [[0.2, 0.3], [0.55, 0.6], [0.82, 0.35]];

async function makeCard(page: Page, app: ElectronApplication): Promise<void> {
  await page.getByTestId('video-frame-memo').click();
  await expect(bar(page)).toBeVisible();
  await expect(surface(page)).toBeVisible();
  void app;
}

test('AC04: a card is made at 0:12 and the arrow drawn on it stays on the subject through 1440×900, 1024×768 and 960×800; the thumbnail draws the same points; a play ends the drawing and takes the overlay away; the card brings it back; the picture is the capture', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 12_000);
    await watchCapture(page);
    expect((await videoState(page))!.paused).toBe(true);
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
    // The camera button: the playing stops, the card is made with its picture, the memo pane shows it selected, the bar and the surface are up.
    await page.getByTestId('video-frame-memo').click();
    await expect(bar(page)).toBeVisible();
    expect((await videoState(page))!.paused, 'the playing stopped').toBe(true);
    const atMs = await timeMs(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute('data-kind', 'frame');
    // The card is drawn on, not selected (its colour is not the bar's), and its thumbnail has its picture on the first paint: seeded, not asked for.
    await expect(rows(page).first()).not.toHaveAttribute('aria-current', 'true');
    await expect(rows(page).first()).toHaveClass(/is-drawn/);
    await expect(page.getByTestId('reader-nav-memos')).toBeChecked();
    await expect(page.getByTestId('frame-title')).toHaveText(new RegExp(`^정지.화면 · 0:${String(Math.floor(atMs / 1000)).padStart(2, '0')} · 그리는 중$`));
    await expect(page.getByTestId('frame-pen')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('video-frame-memo')).toBeDisabled();
    await expect(page.getByTestId('memo-text').first()).toHaveText(/^메모.쓰기$/);
    await expect(page.getByTestId('frame-thumb').first()).toHaveAttribute('data-loaded', '', { timeout: 1_000 });
    expect(await cardRowsOf(app, itemId)).toHaveLength(1);
    // A press on the stage while drawing is not a play/pause; the bar's buttons are not either.
    // Draw the arrow: three points, one stroke saved when the pen lifts.
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    const kept = (await strokesOf(app, itemId))[0]!;
    expect(kept.points).toHaveLength(6);
    ARROW.forEach(([x, y], i) => {
      expect(Math.abs(kept.points[2 * i]! - x)).toBeLessThan(0.005);
      expect(Math.abs(kept.points[2 * i + 1]! - y)).toBeLessThan(0.005);
    });
    expect((await videoState(page))!.paused, 'drawing is not a press that plays').toBe(true);
    // The overlay draws the stroke over the box exactly where it was drawn.
    await expect.poll(() => error(page, kept.points)).toBeLessThan(0.005);
    const first = (await probe(page))!.box;
    // 1024×768 and 960×800: the box changes and the stroke stands on the same part of the picture.
    for (const [w, h] of [[1024, 768], [960, 800]] as const) {
      await resize(app, w, h);
      await expect.poll(async () => (await probe(page))!.box.width).not.toBe(first.width);
      await expect.poll(() => error(page, kept.points)).toBeLessThan(0.005);
      await expect(bar(page), 'a resize does not end the drawing').toBeVisible();
      expect((await videoState(page))!.paused).toBe(true);
    }
    await resize(app, 1440, 900);
    await expect.poll(async () => Math.abs((await probe(page))!.box.width - first.width)).toBeLessThan(1);
    // The thumbnail's points are the same shares.
    const thumb = await page.getByTestId('frame-thumb-strokes').locator('path').first().getAttribute('d');
    const pts = inkPathPoints(thumb!).flat();
    expect(pts).toHaveLength(6);
    pts.forEach((v, i) => expect(Math.abs(v - kept.points[i]!)).toBeLessThan(0.0005));
    // The eraser: the stroke under it goes on at once as a ghost, the lift takes it off in one step; ⌘Z brings it back.
    await page.keyboard.press('e');
    await expect(page.getByTestId('frame-eraser')).toHaveAttribute('aria-pressed', 'true');
    const sb = (await surface(page).boundingBox())!;
    await page.mouse.move(sb.x + 0.55 * sb.width, sb.y + 0.6 * sb.height);
    await page.mouse.down();
    await expect(page.getByTestId('frame-overlay').locator('path.is-going')).toHaveCount(1);
    expect((await strokesOf(app, itemId)).length, 'nothing is taken before the lift').toBe(1);
    await page.mouse.up();
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(0);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    await expect.poll(() => error(page, kept.points)).toBeLessThan(0.005);
    // The picture in the library is the capture.
    const [card] = await cardRowsOf(app, itemId);
    const stored = await annotationImage(app, card!.id);
    expect(stored).toMatchObject({ width: 1280, height: 720 });
    expect(stored!.sha256).toBe(await capturedSha(page));
    // The words: the pane's placeholder opens the field and a blank card is no memo to delete.
    await page.getByTestId('frame-write').click();
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await page.keyboard.insertText('화살표가 굵어지는 만큼');
    await page.keyboard.press('Enter');
    await expect.poll(async () => ((await cardRowsOf(app, itemId))[0]!.body as { text: string }).text).toBe('화살표가 굵어지는 만큼');
    expect(await strokesOf(app, itemId), 'the words are saved with the strokes').toHaveLength(1);
    // A play ends the drawing (the stroke stays on the card); the overlay goes with the playing. Positive control: it was there while paused at the time.
    expect((await probe(page))!.strokes).toHaveLength(1);
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(false);
    await expect(bar(page)).toHaveCount(0);
    await expect(surface(page)).toHaveCount(0);
    await expect.poll(async () => (await probe(page))!.strokes.length).toBe(0);
    await expect.poll(() => timeMs(page)).toBeGreaterThan(atMs + 700);
    await page.getByTestId('video-play').click();
    await expect.poll(async () => (await videoState(page))!.paused).toBe(true);
    expect((await probe(page))!.strokes, 'paused at another time: nothing over the frame').toHaveLength(0);
    expect(await strokesOf(app, itemId)).toHaveLength(1);
    // The card's row: paused at its time, with the overlay (and no bar).
    await page.getByTestId('video-play').click();
    await rows(page).first().click({ position: { x: 20, y: 8 } });
    await expect.poll(async () => Math.abs((await timeMs(page)) - atMs), { timeout: 2_000 }).toBeLessThanOrEqual(500);
    await expect.poll(async () => (await videoState(page))!.paused).toBe(true);
    await expect.poll(async () => (await probe(page))!.strokes.length).toBe(1);
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(() => error(page, kept.points)).toBeLessThan(0.005);
    // The camera is free again.
    await expect(page.getByTestId('video-frame-memo')).toBeEnabled();
  } finally {
    await app.close();
  }
});

for (const [name, file, kind] of [['wide-21x9 (2560×1080)', WIDE, 'letterbox'], ['portrait-9x16 (720×1280)', PORTRAIT, 'pillarbox']] as const) {
  test(`AC04: ${name} — the ${kind} at every window size, strokes on the same subject, and a press in the bars does nothing`, async ({}, testInfo) => {
    const { app, page, itemId } = await open(testInfo, file);
    try {
      await seekTo(page, 4_000);
      await makeCard(page, app);
      const state = async () => {
        const stage = await stageBox(page);
        const b = (await probe(page))!.box;
        return { stage, b, letter: b.width >= stage.width - 1 && b.height < stage.height - 41, pillar: b.height >= stage.height - 41 - 1 && b.width < stage.width - 1 };
      };
      const s0 = await state();
      expect(kind === 'letterbox' ? s0.letter : s0.pillar, `${kind} at 1440×900 ${JSON.stringify(s0)}`).toBe(true);
      await drag(page, ARROW);
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
      const kept = (await strokesOf(app, itemId))[0]!.points;
      await expect.poll(() => error(page, kept)).toBeLessThan(0.005);
      // A press in the bars (a point of the stage outside the frame box) draws nothing and plays nothing.
      const outside: [number, number] = kind === 'letterbox' ? [s0.b.left + s0.b.width / 2, s0.b.top - 6] : [s0.b.left - 6, s0.b.top + s0.b.height / 2];
      expect(outside[1]).toBeGreaterThan(s0.stage.y + 40);
      await page.mouse.move(...outside);
      await page.mouse.down();
      await page.mouse.move(outside[0] + 3, outside[1] + 3, { steps: 2 });
      await page.mouse.up();
      expect((await videoState(page))!.paused).toBe(true);
      expect(await strokesOf(app, itemId)).toHaveLength(1);
      await expect(bar(page)).toBeVisible();
      // Each size differs from the one before in both sides, within what the display gives: the macOS runner's holds the window at 684
      // high (Mac midpoint 48174279360: 1440×900 and 1024×768 were both 684 high there, so a pillarbox, which the height sets, did not change).
      const reach = await windowReach(app);
      let before = s0.b;
      for (const [w, h] of [[1024, Math.min(768, reach.height - 60)], [960, Math.min(800, reach.height)]] as const) {
        await resize(app, w, h);
        await expect.poll(async () => (await probe(page))!.box.width).not.toBe(before.width);
        await expect.poll(() => error(page, kept)).toBeLessThan(0.005);
        before = (await probe(page))!.box;
        const s = await state();
        expect(kind === 'letterbox' ? s.letter : s.pillar, `${kind} at ${w}×${h}`).toBe(true);
      }
      // The box keeps the picture's own ratio at every size.
      const last = (await probe(page))!.box;
      expect(last.width / last.height).toBeCloseTo(kind === 'letterbox' ? 2560 / 1080 : 720 / 1280, 2);
    } finally {
      await app.close();
    }
  });
}

test('the end conditions: [완료], esc ×3, a seek, the stage mode and a tab change each end the drawing and keep the strokes; P and E work in it', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    // [완료]
    await page.getByTestId('frame-done').focus();
    // While drawing the card is not the selected one (control); ending it with 완료 makes it so.
    const selectedRows = page.locator('[data-testid="memo-row"][aria-current="true"]');
    await expect(selectedRows).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(bar(page)).toHaveCount(0);
    await expect(selectedRows, 'the card it ended is the selected one').toHaveCount(1);
    await expect(page.getByTestId('video-frame-memo')).toBeFocused();
    expect(await strokesOf(app, itemId)).toHaveLength(1);
    await expect(page.getByTestId('video-frame-memo')).toBeEnabled();
    // esc: the card is not selected, so the ladder is two presses — the tool (pen put down), then the drawing; focus returns to the camera button.
    await seekTo(page, 6_000);
    await makeCard(page, app);
    await page.keyboard.press('p');
    await expect(page.getByTestId('frame-pen')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('p');
    await expect(page.getByTestId('frame-pen')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('frame-pen')).toHaveAttribute('aria-pressed', 'false');
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await expect(selectedRows, 'esc ended it: the card is the selection').toHaveCount(1);
    await expect(page.getByTestId('video-stage'), 'the focus was on the stage and stays there, not on the page').toBeFocused();
    // A seek (the scrubber's key), K and the stage mode.
    await seekTo(page, 7_000);
    await makeCard(page, app);
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('ArrowRight');
    await expect(bar(page)).toHaveCount(0);
    await seekTo(page, 8_000);
    await makeCard(page, app);
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('k');
    await expect(bar(page)).toHaveCount(0);
    expect(await cardRowsOf(app, itemId)).toHaveLength(4);
    await seekTo(page, 9_000);
    await makeCard(page, app);
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('f');
    await expect(page.locator('html')).toHaveAttribute('data-video-stage', '');
    await expect(bar(page)).toHaveCount(0);
    expect(await cardRowsOf(app, itemId)).toHaveLength(5);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveAttribute('data-video-stage');
  } finally {
    await app.close();
  }
});

test('a tab change ends the drawing and a return finds the card as it was', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    await page.getByRole('tab', { name: '라이브러리' }).click();
    await page.getByRole('tab', { name: /lecture-60s/ }).click();
    await expect(bar(page)).toHaveCount(0);
    expect(await strokesOf(app, itemId)).toHaveLength(1);
    await expect(page.getByTestId('video-frame-memo')).toBeEnabled();
  } finally {
    await app.close();
  }
});

test('an audio has no camera button, and the menu item is off on it', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  try {
    await importPaths(s.page, [MP3]);
    await openItem(s.page, 'lecture-60s');
    await expect(s.page.getByTestId('audio')).toBeAttached();
    await expect(s.page.getByTestId('video-add-memo')).toBeVisible();
    await expect(s.page.getByTestId('video-frame-memo')).toHaveCount(0);
    expect(await menuItemEnabled(s.app, 'video.frameMemo')).toBe(false);
  } finally {
    await s.app.close();
  }
});

test('a capture that fails says one line for 3 s over the stage and makes nothing; the same press then makes the card (control)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 9_000);
    await page.evaluate(() => {
      (window as unknown as { __toBlob: typeof HTMLCanvasElement.prototype.toBlob }).__toBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = () => {
        throw new DOMException('tainted', 'SecurityError');
      };
    });
    await page.getByTestId('video-frame-memo').click();
    const line = page.getByTestId('frame-note');
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute('role', 'status');
    expect(nb(await line.innerText())).toBe('이 화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요.');
    await expect(bar(page)).toHaveCount(0);
    expect(await cardRowsOf(app, itemId)).toHaveLength(0);
    await expectNoSeriousA11y(page, 'the frame failure line');
    await expect(line).toHaveCount(0, { timeout: 8_000 });
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = (window as unknown as { __toBlob: typeof HTMLCanvasElement.prototype.toBlob }).__toBlob;
    });
    await page.getByTestId('video-frame-memo').click();
    await expect(bar(page)).toBeVisible();
    expect(await cardRowsOf(app, itemId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

test('the bar\'s colour is the next stroke\'s only: the card keeps its colour and ⌘Z takes back a stroke, not a recolour; 완료 says esc', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    const [before] = await cardRowsOf(app, itemId);
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '파랑' }).click();
    await expect(page.locator('.menu-popover')).toHaveCount(0);
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    expect((await strokesOf(app, itemId))[0]!.color).toBe(4);
    const [after] = await cardRowsOf(app, itemId);
    expect(after!.color, 'the card keeps the colour it was made in').toBe(before!.color);
    expect(after!.version, 'a stroke is the only write').toBeGreaterThan(before!.version);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(0);
    expect((await cardRowsOf(app, itemId))[0]!.color).toBe(before!.color);
    await page.getByTestId('frame-done').hover();
    await expect(page.getByRole('tooltip')).toContainText(/esc/i);
  } finally {
    await app.close();
  }
});

test('a press on the card\'s own row while drawing writes its words and neither seeks nor ends the drawing; a stroke after it still lands', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    const at = await timeMs(page);
    const selectedRows = page.locator('[data-testid="memo-row"][aria-current="true"]');
    await rows(page).first().getByTestId('memo-text').click();
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await expect(bar(page)).toBeVisible();
    expect(await timeMs(page)).toBe(at);
    await expect(selectedRows, 'the drawn card\'s row is not selected by a press on its words').toHaveCount(0);
    await page.keyboard.insertText('칠판');
    await page.keyboard.press('Enter');
    await expect(bar(page)).toBeVisible();
    // Nor by its dot (the colour menu opens: the control that the press itself works) or its pencil.
    await rows(page).first().getByTestId('memo-color').click();
    await expect(page.getByTestId('memo-color-list')).toBeVisible();
    await expect(selectedRows).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('memo-color-list')).toHaveCount(0);
    await rows(page).first().hover();
    await rows(page).first().getByTestId('memo-edit').click();
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await expect(selectedRows).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(bar(page)).toBeVisible();
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    await expect.poll(async () => ((await cardRowsOf(app, itemId))[0]!.body as { text: string }).text).toBe('칠판');
    // So esc is tool, then drawing: two presses (the pen was on).
    await page.getByTestId('video-stage').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('frame-pen')).toHaveAttribute('aria-pressed', 'false');
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await expect(selectedRows).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('the bar\'s pen, eraser and colour are one tab stop with the arrows between them, as the PDF toolbar\'s tools are; the arrows seek nothing and choose no tool, Enter does', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    const pen = page.getByTestId('frame-pen');
    const eraser = page.getByTestId('frame-eraser');
    const colour = page.getByTestId('frame-tools').getByRole('button').last();
    await expect(page.getByTestId('frame-tools')).toHaveAttribute('role', 'toolbar');
    const at = await timeMs(page);
    await pen.focus();
    await page.keyboard.press('ArrowRight');
    await expect(eraser).toBeFocused();
    await expect(pen, 'an arrow moves the focus and chooses nothing').toHaveAttribute('aria-pressed', 'true');
    await expect(bar(page), 'and does not seek the video (the drawing stands)').toBeVisible();
    expect(await timeMs(page)).toBe(at);
    // One tab stop: from the eraser the next stop is the bar's own 메모 쓰기, not the colour.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('frame-write')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(eraser).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(colour).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(pen, 'the arrows wrap').toBeFocused();
    await page.keyboard.press('End');
    await expect(colour).toBeFocused();
    await page.keyboard.press('Home');
    await expect(pen).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(eraser).toHaveAttribute('aria-pressed', 'true');
    await expect(pen).toHaveAttribute('aria-pressed', 'false');
    expect(await timeMs(page)).toBe(at);
    await expectNoSeriousA11y(page, 'the drawing bar with its tool group');
  } finally {
    await app.close();
  }
});

test('a card with no room left: the stroke drawn on it is not kept and a toast says so; a card with room keeps its stroke (control)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    await drag(page, ARROW);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    await expect(page.getByTestId('frame-full'), 'a card with room says nothing').toHaveCount(0);
    const [card] = await cardRowsOf(app, itemId);
    await fillFrameCard(app, itemId, card!.id);
    await page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { reload(i: string): Promise<void> } } }).__learnAnnotations.getState().reload(id), itemId);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(200);
    await drag(page, [[0.1, 0.8], [0.4, 0.9], [0.6, 0.75]]);
    const toast = page.getByTestId('frame-full');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('이\u00a0메모에는 획을 더 남길 수 없습니다');
    expect((await strokesOf(app, itemId)).length, 'the stroke was not kept').toBe(200);
    // The drawing goes on: the bar stays, and the refusal left no half-drawn stroke on the picture.
    await expect(bar(page)).toBeVisible();
    await expect(page.locator('canvas.learn-frame-live')).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the card-room toast');
  } finally {
    await app.close();
  }
});

test('⌘Z in the drawing takes back one stroke of the card, not the card; a second takes the card; the bar and the pane have no serious a11y findings', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, LECTURE);
  try {
    await seekTo(page, 5_000);
    await makeCard(page, app);
    await drag(page, ARROW);
    await drag(page, [[0.1, 0.8], [0.4, 0.9], [0.6, 0.75]]);
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(2);
    await expectNoSeriousA11y(page, 'the frame drawing');
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
    await expect(bar(page)).toBeVisible();
    // The undo rings the card's row, which is also the one drawn on: the flash's fill wins over the drawn row's (the order of the two rules).
    const row = rows(page).first();
    await expect(row).toHaveClass(/is-flash/);
    await expect(page.locator('[data-testid="memo-row"][aria-current="true"]'), 'the flash does not select the card being drawn on').toHaveCount(0);
    await expect(row).toHaveClass(/is-drawn/);
    const fill = () => row.evaluate((el) => getComputedStyle(el).backgroundColor);
    const flashFill = await fill();
    await expect(row).not.toHaveClass(/is-flash/, { timeout: 4_000 });
    expect(flashFill, 'the flash\'s own fill, not the drawn row\'s').not.toBe(await fill());
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(0);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await cardRowsOf(app, itemId)).length).toBe(0);
    await expect(bar(page), 'the card is gone: the drawing is over').toHaveCount(0);
    await expect(page.locator('[data-testid="memo-row"][aria-current="true"]'), 'a card that is gone is not selected').toHaveCount(0);
    await runMenuCommand(app, 'edit.redo');
    await expect.poll(async () => (await cardRowsOf(app, itemId)).length).toBe(1);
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

const SLIDE = path.join(FIXTURES, 'slide-16x9.mp4');
/** No flash of an undo is left on a row: a shot never catches one. */
const calm = (page: Page) => expect(page.locator('.memo-row.is-flash')).toHaveCount(0, { timeout: 4_000 });
const pick = async (page: Page, kind: string) => {
  await page.getByTestId('annot-color').click();
  await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: kind }).click();
  await expect(page.locator('.menu-popover')).toHaveCount(0);
};

for (const theme of ['light', 'dark'] as const) {
  test(`shots (${theme}): the bar, the pen sizes, the pen and the eraser at work, the card row, the overlay, the ends, the failure`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const { app, page, itemId } = await open(testInfo, LECTURE);
    try {
      await setTheme(app, page, theme);
      await runMenuCommand(app, 'view.toggleInspector');
      await seekTo(page, 12_000);
      await page.getByTestId('video-frame-memo').hover();
      await expect(page.getByRole('tooltip')).toBeVisible();
      await shot(page, 'tip-camera', theme);
      await makeCard(page, app);
      await page.mouse.move(700, 700);
      await shot(page, 'bar', theme);
      await drag(page, ARROW);
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
      for (const [size, colour, points] of [['가늘게', '초록', [[0.12, 0.8], [0.4, 0.9], [0.6, 0.78]]], ['굵게', '파랑', [[0.62, 0.82], [0.8, 0.92], [0.9, 0.7]]]] as const) {
        await pick(page, colour);
        await page.getByTestId('annot-color').click();
        await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: size }).click();
        await expect(page.locator('.menu-popover')).toHaveCount(0);
        await drag(page, points as unknown as Array<[number, number]>);
      }
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(3);
      await page.getByTestId('annot-color').click();
      await expect(page.getByTestId('annot-color-list')).toBeVisible();
      await expect.poll(() => page.locator('.menu-popover').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await shot(page, 'colour-menu', theme);
      await page.keyboard.press('Escape');
      await expect(page.locator('.menu-popover')).toHaveCount(0);
      await page.mouse.move(700, 700);
      await shot(page, 'drawing', theme);
      // The pen mid-stroke, then the eraser taking one.
      const sb = (await surface(page).boundingBox())!;
      await page.mouse.move(sb.x + 0.2 * sb.width, sb.y + 0.15 * sb.height);
      await page.mouse.down();
      await page.mouse.move(sb.x + 0.35 * sb.width, sb.y + 0.12 * sb.height, { steps: 6 });
      await page.mouse.move(sb.x + 0.5 * sb.width, sb.y + 0.2 * sb.height, { steps: 6 });
      await shot(page, 'pen', theme);
      await page.mouse.up();
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(4);
      await page.keyboard.press('e');
      await page.mouse.move(sb.x + 0.55 * sb.width, sb.y + 0.6 * sb.height);
      await page.mouse.down();
      await expect(page.getByTestId('frame-overlay').locator('path.is-going')).toHaveCount(1);
      await shot(page, 'eraser', theme);
      await page.mouse.up();
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(3);
      await runMenuCommand(app, 'edit.undo');
      await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(4);
      await shot(page, 'undo-flash', theme);
      await calm(page);
      // 메모 쓰기 while drawing: the row's field opens and the bar stays.
      await page.getByTestId('frame-write').click();
      await expect(page.getByTestId('memo-field')).toBeFocused();
      await page.keyboard.insertText('화살표가 굵어지는 만큼 신호가 커진다');
      await page.mouse.move(700, 700);
      await shot(page, 'write', theme);
      await page.keyboard.press('Enter');
      await page.getByTestId('frame-done').focus();
      await shot(page, 'bar-focus', theme);
      await page.keyboard.press('Enter');
      await expect(bar(page)).toHaveCount(0);
      await calm(page);
      await page.mouse.move(700, 700);
      await shot(page, 'row', theme);
      // Playing from the card's own time takes the strokes away; the card's row seeks back and brings them.
      await page.getByTestId('video-play').click();
      await expect.poll(() => timeMs(page)).toBeGreaterThan(13_000);
      await page.mouse.move(700, 700);
      await shot(page, 'end-play', theme);
      await rows(page).first().click({ position: { x: 20, y: 8 } });
      await expect.poll(async () => (await probe(page))!.strokes.length).toBe(4);
      await page.mouse.move(700, 700);
      await shot(page, 'overlay', theme);
      await seekTo(page, 40_000); // the knob stands over a dot at its own time
      const dot = page.getByTestId('memo-dot').first();
      const d = (await dot.boundingBox())!;
      await page.mouse.move(d.x + d.width / 2, d.y - 40);
      await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 4 });
      await expect(page.getByTestId('memo-tip')).toBeVisible();
      await shot(page, 'tip-card-dot', theme);
      await page.mouse.move(700, 700);
      // Play from the card's time with a card made at 20 s: the line over the stage for a failure.
      await seekTo(page, 20_000);
      await page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = () => {
          throw new DOMException('tainted', 'SecurityError');
        };
      });
      await page.getByTestId('video-frame-memo').click();
      await expect(page.getByTestId('frame-note')).toBeVisible();
      await page.mouse.move(700, 700);
      await shot(page, 'failed', theme);
    } finally {
      await app.close();
    }
  });

  test(`shots (${theme}): the thumbnail that could not be read, and the bar with the tutor open at 1024`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const { app, page } = await open(testInfo, LECTURE, [1024, 768]);
    try {
      await setTheme(app, page, theme);
      await seekTo(page, 12_000);
      await makeCard(page, app);
      await drag(page, ARROW);
      await page.mouse.move(600, 600);
      await shot(page, 'w1024-tutor', theme);
      await page.evaluate(() => {
        document.querySelector<HTMLImageElement>('[data-testid="frame-thumb"] img')?.dispatchEvent(new Event('error'));
      });
      await expect(page.locator('.frame-thumb.is-fail')).toBeVisible();
      await shot(page, 'thumb-failed', theme);
      await resize(app, 960, 800);
      await expect(bar(page)).toBeVisible();
      await page.mouse.move(600, 600);
      await shot(page, 'w960', theme);
    } finally {
      await app.close();
    }
  });

  for (const [name, file, edge] of [['letterbox', WIDE, true], ['pillarbox', PORTRAIT, true], ['slide', SLIDE, false]] as const) {
    test(`shots (${theme}): the ${name}`, async ({}, testInfo) => {
      test.skip(!SHOTS, 'critique shots only');
      const { app, page, itemId } = await open(testInfo, file);
      try {
        await setTheme(app, page, theme);
        await runMenuCommand(app, 'view.toggleInspector');
        await seekTo(page, 4_000);
        await makeCard(page, app);
        await drag(page, ARROW);
        await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(1);
        if (edge) {
          // A thick stroke dragged out over the picture's edge, saved: it stays on the picture.
          await pick(page, '자홍');
          await page.getByTestId('annot-color').click();
          await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '굵게' }).click();
          const b = (await probe(page))!.box;
          await page.mouse.move(b.left + b.width * 0.15, b.top + b.height * 0.9);
          await page.mouse.down();
          await page.mouse.move(b.left - 40, b.top + b.height * 0.9, { steps: 6 });
          await page.mouse.move(b.left - 40, b.top + b.height * 0.5, { steps: 6 });
          await page.mouse.up();
          await expect.poll(async () => (await strokesOf(app, itemId)).length).toBe(2);
        }
        await page.mouse.move(700, 700);
        await shot(page, name, theme);
        if (name === 'slide') {
          await page.getByTestId('frame-done').click();
          await calm(page);
          await page.mouse.move(700, 700);
          await shot(page, 'slide-row', theme);
        }
      } finally {
        await app.close();
      }
    });
  }
}

test('M1 (Task 21E): what is drawn on a card is what is kept — a zig-zag of interpolated moves has the same extent live on the canvas and saved on the overlay (within 1 px)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, path.join(FIXTURES, 'lecture-60s.mp4'));
  try {
    await runMenuCommand(app, 'video.frameMemo');
    await expect(surface(page)).toBeVisible();
    const box = (await surface(page).boundingBox())!;
    const zig = Array.from({ length: 9 }, (_, i): [number, number] => [box.x + 60 + i * 24, box.y + box.height / 2 + (i % 2 === 0 ? -19.5 : 19.5)]);
    await page.mouse.move(zig[0]![0], zig[0]![1]);
    await page.mouse.down();
    for (const [x, y] of zig.slice(1)) await page.mouse.move(x, y, { steps: 8 });
    await page.waitForTimeout(150);
    const extent = (sel: string) =>
      page.evaluate((q) => {
        const c = document.querySelector<HTMLCanvasElement>(q)!;
        const k = c.width / c.getBoundingClientRect().width;
        const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3]! > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        return { w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
      }, sel);
    const live = await extent('canvas.learn-frame-live');
    await page.mouse.up();
    await expect(page.locator('canvas.learn-frame-live')).toHaveCount(0);
    const saved = await page.getByTestId('frame-overlay').locator('path').last().evaluate((el) => {
      const svg = (el as SVGPathElement).ownerSVGElement!;
      const vb = svg.getAttribute('viewBox')!.split(' ').map(Number);
      const k = svg.getBoundingClientRect().width / vb[2]!;
      const r = el.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(el).strokeWidth) * k;
      return { w: r.width + line, h: r.height + line, geometryH: r.height };
    });
    expect(Math.abs(saved.h - live.h), `the height: live ${live.h.toFixed(1)} px, saved ${saved.h.toFixed(1)} px`).toBeLessThan(1.5);
    expect(Math.abs(saved.w - live.w), `the width: live ${live.w.toFixed(1)} px, saved ${saved.w.toFixed(1)} px`).toBeLessThan(1.5);
    expect(saved.geometryH, 'the saved stroke keeps the 39 px of the zig-zag').toBeGreaterThan(38.5);
  } finally {
    await app.close();
  }
});

test('M1 past 500 points on a card (Task 21I, review I1): a zig-zag of 1,500 interpolated points looks the same live and saved along its whole length, across the live canvas\'s seams', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, path.join(FIXTURES, 'lecture-60s.mp4'));
  try {
    await runMenuCommand(app, 'video.frameMemo');
    await expect(surface(page)).toBeVisible();
    const box = (await surface(page).boundingBox())!;
    const zig = Array.from({ length: 61 }, (_, i): [number, number] => [box.x + 30 + i * 9, box.y + box.height / 2 + (i % 2 === 0 ? -19.5 : 19.5)]);
    const clip = { x: box.x + 10, y: box.y + box.height / 2 - 40, width: 9 * 60 + 40, height: 80 };
    await page.mouse.move(2, 2);
    await page.mouse.move(zig[0]![0], zig[0]![1]);
    await page.mouse.down();
    for (const [x, y] of zig.slice(1)) await page.mouse.move(x, y, { steps: 25 });
    await page.waitForTimeout(250);
    await expect(page.locator('canvas.learn-frame-live')).toHaveCount(1);
    const live = await canvasMask(page, 'canvas.learn-frame-live', clip);
    await page.mouse.up();
    await expect(page.locator('canvas.learn-frame-live')).toHaveCount(0);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    const saved = await savedPathMask(page, '[data-testid="frame-overlay"] path', clip);
    const windows = windowsOfDifference(live, saved, 60);
    for (const w of windows) expect(w.differ / Math.max(1, w.ink), `the window at ${w.x} px: ${w.differ} pixels differ of ${w.ink} of ink`).toBeLessThan(0.2);
    expect(windows.filter((w) => w.ink > 40).length, 'the stroke fills the windows').toBeGreaterThanOrEqual(8);
  } finally {
    await app.close();
  }
});
