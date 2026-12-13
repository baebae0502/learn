// @perf — M9a spec 19 (annotation-perf.json): the lines of the annotation work, each against its budget (budget.ts, M9A_BUDGET_MS). Linux CI fails
// beyond twice each budget; the Mac reports and the reference machine judges (P6).
//
//   1. the pen (paper-100.pdf, 1440 × 900, 100 %, three pages): AC17's reaction — CDP `Input.dispatchMouseEvent` at 16.7 ms for 20 strokes of 300
//      points, the reaction being the frame that drew a point plus one frame less the event's own time (`__learnAnnotations.latency()`); the same
//      input while big-1000.pdf is really extracted (frame gap p95 and the longest frame); the lift of a 1,000-point stroke → "저장됨"; main's
//      annotations:apply for that stroke and for 50 strokes erased in one batch (`__learnLastMs`).
//   2. a page of 200 strokes: its layers built again (rotation), the frames of ⌘+, ⌘Z → the screen.
//   3. 5,000 annotations (1,000 strokes of 200 points among them): annotations:list in main and in the renderer, the 필기 칸 opened and scrolled.
//   4. a video (lecture-60s.mp4): ⇧⌘M → the draft focused, 정지 화면으로 메모 → the drawing mode ready (1280 × 720) — also split at the app's
//      learn:frame:captured mark into the capture and the draw (reported) —, a memo pressed → `seeked`.
//
// Every start is an event's own timeStamp in the page or main's clock at a menu item's click (runMenuAccelerator, epoch based); every end is the first
// animation frame whose callback finds the page in the state the action leads to.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type CDPSession, type Page } from '@playwright/test';
import { FIXTURES, closeReaderTab, distinctPdfs, importPaths, launch, mainWindow, openItem, runMenuAccelerator, runMenuCommand, textExtraction, textIdle, textState, textStats, videoReady } from '../e2e/helpers';
import { seedAnnotations } from '../e2e/annotation-helpers';
import { M9A_BUDGET_MS, limitFailures, m9aLimits } from './budget';
import { EVIDENCE_ROOT, writeJson } from './capture';
import { summarizeLongFrames, type LongFrame } from './long-frames';
import { frameGaps, gapsWithin, longestFrameWithin } from './reader-perf-math';
import { spread, summary, tenth } from './p1-perf-math';
import { median } from './percentile';

const linuxCi = process.platform === 'linux' && Boolean(process.env['CI']);
const RESULT = 'annotation-perf.json';
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const BIG = path.join(FIXTURES, 'big-1000.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
/** One 60 Hz frame. */
const FRAME_MS = 1000 / 60;
const STROKES = 20;
const POINTS = 300;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---- annotation-perf.json ----------------------------------------------------------------------------------------------------

function readSaved(): Record<string, unknown> {
  try {
    const old = JSON.parse(fs.readFileSync(path.join(EVIDENCE_ROOT, RESULT), 'utf8')) as Record<string, unknown>;
    return old['run'] === process.ppid ? old : {};
  } catch {
    return {};
  }
}
/** Merged into annotation-perf.json after each section: a worker restarted after a failure keeps the sections before it. */
function save(patch: Record<string, unknown>): void {
  writeJson(
    RESULT,
    {
      ...readSaved(), ...patch, run: process.ppid, budgetMs: M9A_BUDGET_MS, linuxCiFactor: 2,
      linuxCiLimitMs: Object.fromEntries(Object.entries(M9A_BUDGET_MS).map(([k, v]) => [k, tenth(v * 2)])),
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null, updatedAt: new Date().toISOString(),
    },
    'M9a spec 19: the pen\'s reaction (AC17) alone and with big-1000.pdf extracted, the save after the lift, main\'s apply, a page of 200 strokes (layers, ⌘+, ⌘Z), 5,000 annotations (list, the 필기 칸), ⇧⌘M, the still frame\'s drawing mode, a memo → seeked',
  );
}

/** The verdict of the lines a section measured: reported over budget, and on Linux CI the 2x line fails. */
function judge(values: Parameters<typeof m9aLimits>[0]): void {
  const limits = m9aLimits(values);
  const failures = limitFailures(limits);
  const overBudget = limits.filter((l) => l.value > l.budget).map((l) => `${l.what}: ${l.value} ms over its budget ${l.budget} ms`);
  const saved = readSaved();
  save({ values: { ...(saved['values'] as object | undefined), ...values }, overBudget: [...((saved['overBudget'] as string[] | undefined) ?? []).filter((o) => !limits.some((l) => o.startsWith(l.what))), ...overBudget] });
  console.log('[measure] annotations', JSON.stringify(values), overBudget.length ? `over budget: ${overBudget.join('; ')}` : 'within budget', failures.length ? `| over the 2x line: ${failures.join('; ')}` : '| within the 2x line');
  if (linuxCi) expect(failures).toEqual([]);
}

// ---- the page's and main's sides ----------------------------------------------------------------------------------------------

interface AnnWin {
  __learnAnnotations: {
    latency(): Array<{ eventMs: number; frameMs: number }>;
    layerTimes(): Array<{ records: number; ms: number }>;
    drawn(pageIndex: number): Array<{ id: string }>;
    state(itemId: string): { loaded: boolean; save: { state: string; savedAt: string | null; unsaved: number }; undo: number; tool: string };
    getState(): { load(id: string): Promise<void>; drop(id: string): void };
  };
}
type ReaderHandle = { zoomIn(): void; setZoom(z: number): void; goToPage(n: number): void };
type ReaderWin = { __learnReader: { getState(): { handle: ReaderHandle; pdf: { placed: boolean } | null } } };

const lastMs = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __learnLastMs: Record<string, number | undefined> }).__learnLastMs);

/** Frames of the page by animation frame: start, stop and read their times (ms, performance.now) and the long frames (LoAF) the observer saw. */
async function startFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Fr = { on: boolean; t: number[]; loaf: unknown[]; obs: PerformanceObserver | null };
    const w = window as unknown as { __fr: Fr };
    const fr: Fr = (w.__fr = { on: true, t: [], loaf: [], obs: null });
    try {
      fr.obs = new PerformanceObserver((l) => fr.loaf.push(...l.getEntries().map((e) => JSON.parse(JSON.stringify(e)))));
      fr.obs.observe({ type: 'long-animation-frame', buffered: false });
    } catch {
      fr.obs = null;
    }
    const tick = (ts: number) => {
      if (!fr.on) return;
      fr.t.push(ts);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
async function stopFrames(page: Page): Promise<{ stamps: number[]; loaf: LongFrame[] }> {
  return page.evaluate(() => {
    const fr = (window as unknown as { __fr: { on: boolean; t: number[]; loaf: LongFrame[]; obs: PerformanceObserver | null } }).__fr;
    fr.on = false;
    fr.obs?.disconnect();
    return { stamps: fr.t, loaf: fr.loaf };
  });
}
const settleFrames = (page: Page, n = 2) => page.evaluate((k) => new Promise<void>((r) => { let i = 0; const f = () => (++i >= k ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

/** A mouse stroke through window points from CDP at `intervalMs` (absolute times, so a slow call does not stretch the rest): press, a move to each point, release. */
async function cdpStroke(cdp: CDPSession, pts: ReadonlyArray<readonly [number, number]>, intervalMs: number, release = true): Promise<void> {
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'left' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pts[0]![0], y: pts[0]![1], button: 'none', buttons: 0 });
  await send('mousePressed', pts[0]![0], pts[0]![1]);
  const t0 = performance.now();
  for (let i = 1; i < pts.length; i++) {
    const wait = t0 + i * intervalMs - performance.now();
    if (wait > 1) await sleep(wait);
    await send('mouseMoved', pts[i]![0], pts[i]![1]);
  }
  if (release) await send('mouseReleased', pts[pts.length - 1]![0], pts[pts.length - 1]![1]);
}

/** The visible part of page `n` inside the stage, in window pixels. */
async function visibleBox(page: Page, n: number): Promise<{ x: number; y: number; w: number; h: number }> {
  const p = (await page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox())!;
  const s = (await page.getByTestId('pdf-stage').boundingBox())!;
  const x = Math.max(p.x, s.x);
  const y = Math.max(p.y, s.y);
  return { x, y, w: Math.min(p.x + p.width, s.x + s.width) - x, h: Math.min(p.y + p.height, s.y + s.height) - y };
}

/** A wave of `n` points across the box at row `row` of `rows` (every point a turn, so the stroke keeps them). */
function wavePoints(box: { x: number; y: number; w: number; h: number }, row: number, rows: number, n: number, step = 1.4, amp = 14): Array<[number, number]> {
  const y = box.y + (box.h * (row + 1)) / (rows + 1);
  const x0 = box.x + Math.min(40, box.w * 0.1);
  return Array.from({ length: n }, (_, i) => [x0 + ((i * step) % (box.w - 80)), y + (i % 2 === 0 ? -amp : amp) * Math.sin(i / 7)] as [number, number]);
}

async function pdfLibrary(testInfo: { outputPath(...p: string[]): string }, files: string[]): Promise<{ app: ElectronApplication; page: Page; items: Awaited<ReturnType<typeof importPaths>> }> {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
  const items = await importPaths(page, files);
  return { app, page, items };
}

async function openPdf(page: Page, title: string, itemId: string): Promise<void> {
  await openItem(page, title);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
  // The zoom is set once the reader is placed: its restore (every page sized, the stage still, the stored place read) applies the saved zoom,
  // 'auto' for a file never opened, and a zoom set before it is undone (the gate's run under load: distinct-02 at 0.95 with data-zoom auto).
  await expect.poll(() => page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().pdf?.placed === true)).toBe(true);
  await page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().handle.setZoom(1));
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
}

/** The pen tool, by its key with the stage focused (the tool commands are the palette's and the keys', not the menu bar's). */
async function penOn(page: Page, itemId: string): Promise<void> {
  await page.getByTestId('pdf-stage').focus();
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).tool, itemId)).toBe('pen');
}

/** The frame gaps of ten ⌘+ steps from 100 %, each from the key to 600 ms on. */
async function zoomGaps(app: ElectronApplication, page: Page): Promise<number[]> {
  const gaps: number[] = [];
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().handle.setZoom(1));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
    await settleFrames(page, 10);
    await startFrames(page);
    await runMenuAccelerator(app, 'view.textBigger');
    await sleep(600);
    expect(Number(await page.getByTestId('pdf-viewer').getAttribute('data-scale')), 'the key zoomed the page (a dead key would measure idle frames)').toBeGreaterThan(1);
    gaps.push(...frameGaps((await stopFrames(page)).stamps));
  }
  // The zoom is the reader's own preference: the next page opened (the other copy, the next round) starts at 100 %.
  await page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().handle.setZoom(1));
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
  return gaps;
}

const reactions = (log: Array<{ eventMs: number; frameMs: number }>): number[] => log.map((l) => l.frameMs + FRAME_MS - l.eventMs);
const latencyOf = (page: Page) => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.latency());

test.beforeAll(() => {
  for (const f of [PAPER, BIG, LECTURE]) if (!fs.existsSync(f)) throw new Error(`fixture missing: ${f} — run \`pnpm fixtures\``);
});

// ---- 1. the pen ------------------------------------------------------------------------------------------------------------------

test('annotation budgets @1: the pen\'s reaction (20 strokes × 300 points at 60 Hz), the same while big-1000.pdf is extracted, the lift → 저장됨, main\'s apply', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 900_000 : 1_200_000);
  const { app, page, items } = await pdfLibrary(testInfo, [PAPER, BIG]);
  try {
    const paper = items.find((i) => i.title === 'paper-100')!;
    const big = items.find((i) => i.title === 'big-1000')!;
    // The scheduler starts paused under E2E: nothing is extracted until 'now'.
    await openPdf(page, 'paper-100', paper.id);
    const cdp = await page.context().newCDPSession(page);
    await penOn(page, paper.id);
    const stroke = async (pageNo: number, row: number, rows: number, n = POINTS, interval = FRAME_MS) => {
      const box = await visibleBox(page, pageNo);
      await cdpStroke(cdp, wavePoints(box, row, rows, n), interval);
    };
    const goTo = async (n: number) => {
      await page.evaluate((p) => (window as unknown as ReaderWin).__learnReader.getState().handle.goToPage(p), n);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', String(n));
      await expect(page.locator(`.pdfViewer .page[data-page-number="${n}"] canvas`).first()).toBeVisible();
      await settleFrames(page, 3);
    };
    const savedAll = async () => expect.poll(() => page.evaluate((id) => { const s = (window as unknown as AnnWin).__learnAnnotations.state(id).save; return s.state === 'saved' && s.unsaved === 0; }, paper.id)).toBe(true);

    // The input spreads over pages 1 to 3 (seven strokes, seven, six), each in its own row of the visible page.
    /** The page-clock windows of the strokes' own input (press to lift): a frame gap is judged inside one, whatever its size. */
    const windows: Array<[number, number]> = [];
    const now = () => page.evaluate(() => performance.now());
    const run = async (): Promise<void> => {
      let done = 0;
      for (const [pageNo, count] of [[1, 7], [2, 7], [3, 6]] as const) {
        await goTo(pageNo);
        for (let r = 0; r < count; r++) {
          const from = await now();
          await stroke(pageNo, r, count);
          windows.push([from, await now()]);
          done += 1;
          await sleep(120); // the lift's save is outside the next stroke's input
        }
      }
      expect(done).toBe(STROKES);
    };

    // A warm-up stroke: the first of a run loads the canvas and the fonts.
    await goTo(1);
    await stroke(1, 0, 7);
    await savedAll();

    // 1. AC17 — reaction, alone.
    const before = (await latencyOf(page)).length;
    await run();
    await savedAll();
    const alone = (await latencyOf(page)).slice(before);
    const aloneMs = reactions(alone);
    expect(alone.length, 'every point of every stroke was drawn in a frame').toBeGreaterThan(STROKES * POINTS * 0.5);
    const reaction = spread(aloneMs);
    save({ penReaction: { ...reaction, strokes: STROKES, pointsEach: POINTS, intervalMs: tenth(FRAME_MS), sampled: alone.length } });

    // 2. AC17 — the same input while big-1000.pdf is extracted for real. The extraction is read again (v2) while the strokes go on, so it runs for
    //    the whole input: a thousand pages are a few seconds at the extractor's rate.
    await goTo(1);
    await textExtraction(app, 'now');
    await expect.poll(async () => (await textState(app)).scheduler.current !== null, { timeout: 30_000 }).toBe(true);
    const statsBefore = await textStats(app);
    let busy = true;
    let rounds = 0;
    const keepBusy = (async () => {
      const { shaOf } = await import('../e2e/tutor-helpers');
      const sha = await shaOf(page, big.id);
      const { textAsV1 } = await import('../e2e/helpers');
      while (busy) {
        await textIdle(app, { timeout: 120_000 });
        if (!busy) break;
        rounds += 1;
        await textAsV1(app, sha);
        await textExtraction(app, 'now');
        await sleep(50);
      }
    })();
    windows.length = 0;
    await startFrames(page);
    const wall0 = performance.now();
    const mark = (await latencyOf(page)).length;
    await run();
    const frames = await stopFrames(page);
    const wallMs = performance.now() - wall0;
    busy = false;
    await keepBusy.catch(() => undefined);
    const statsAfter = await textStats(app);
    const activeMs = statsAfter.activeMs - statsBefore.activeMs;
    const withExtraction = latencyOf(page).then((l) => reactions(l.slice(mark)));
    // The gaps inside the strokes' own input, every one of them: a stall of any length during an input is a frame of the run (review I3). The pauses between strokes
    // and the page changes lie between the windows and are left out by where they are.
    const frameGapsMs = gapsWithin(frames.stamps, windows);
    expect(frameGapsMs.length, 'the input has frames to judge').toBeGreaterThan(STROKES * 100);
    const gapSpread = spread(frameGapsMs);
    // The longest frame: the longest gap of the input, or the longest long animation frame (LoAF) that began in it, whichever is more.
    const longest = tenth(Math.max(...frameGapsMs, longestFrameWithin(frames.loaf, windows)));
    save({
      extractionFrames: {
        ...gapSpread, frames: frames.stamps.length, longestFrameMs: longest, wallMs: Math.round(wallMs), extractionActiveMs: Math.round(activeMs),
        extractionActiveShare: tenth(wallMs === 0 ? 0 : activeMs / wallMs), rereads: rounds, bigPages: 1000,
        reactionWithExtraction: spread(await withExtraction),
        longAnimationFrames: summarizeLongFrames(frames.loaf, [], 0).slice(0, 8),
      },
    });
    expect(activeMs / wallMs, `big-1000.pdf was being extracted for most of the input (active ${Math.round(activeMs)} ms of ${Math.round(wallMs)} ms)`).toBeGreaterThan(0.5);
    judge({ penReactionP95: reaction.p95, extractFrameP95: gapSpread.p95, extractLongestFrame: longest });
    await textIdle(app, { timeout: 120_000 });

    // 3. A stroke of 1,000 points, lifted: the time to the save the chip calls 저장됨, and main's apply (its newest, the lift's own).
    await goTo(1);
    const up: number[] = [];
    const applyStroke: number[] = [];
    for (let i = 0; i < 10; i++) {
      const box = await visibleBox(page, 1);
      await page.evaluate(() => {
        const w = window as unknown as { __up: number };
        w.__up = 0;
        window.addEventListener('pointerup', (e) => { w.__up = e.timeStamp; }, { capture: true, once: true });
      });
      // 1,000 points at 4 ms: every vertex a turn of 16 px, so none is simplified away.
      const pts = Array.from({ length: 1000 }, (_, k) => [box.x + 30 + ((k * 0.43) % (box.w - 60)), box.y + 40 + (i % 5) * 120 + (k % 2 === 0 ? 0 : 16)] as [number, number]);
      await cdpStroke(cdp, pts, 4, false);
      // The stroke was saved in pieces while it was drawn; the lift's save is the last one. Wait for the pieces to settle first.
      await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).save.state, paper.id), { timeout: 5_000 }).not.toBe('failed');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pts[999]![0], y: pts[999]![1], button: 'left', buttons: 0, clickCount: 1 });
      const ms = await page.evaluate(
        (id) =>
          new Promise<number>((resolve, reject) => {
            const w = window as unknown as { __up: number } & AnnWin;
            const give = performance.now() + 8_000;
            const look = (ts: number) => {
              const s = w.__learnAnnotations.state(id).save;
              const wall = performance.timeOrigin + w.__up;
              if (w.__up > 0 && s.state === 'saved' && s.unsaved === 0 && s.savedAt !== null && Date.parse(s.savedAt) >= wall - 1) resolve(ts - w.__up);
              else if (performance.now() > give) reject(new Error(`no 저장됨 after the lift: up=${w.__up} save=${JSON.stringify(s)} wall=${wall}`));
              else requestAnimationFrame(look);
            };
            requestAnimationFrame(look);
          }),
        paper.id,
      );
      up.push(ms);
      applyStroke.push((await lastMs(app))['annotationsApply'] ?? Number.NaN);
      await sleep(150);
    }
    const upSpread = spread(up);
    const applyStrokeSpread = spread(applyStroke);
    save({ penUpToSaved: { ...upSpread, runs: up.map(tenth), points: 1000 }, applyStroke: { ...applyStrokeSpread, runs: applyStroke.map(tenth), points: 1000 } });

    // 4. annotations:apply in main for 50 strokes erased in one batch: strokes seeded 50 at a time, then deleted in one call.
    await page.keyboard.press('Escape'); // back to the select tool
    const erase: number[] = [];
    for (let i = 0; i < 20; i++) {
      const { ids } = await seedAnnotations(app, paper.id, { ink: { strokes: 50, points: 20 }, pages: 3 });
      await page.evaluate(
        async ([id, list]) => {
          const r = await window.learn.annotations.apply({ itemId: id!, operationId: crypto.randomUUID(), ops: (list as string[]).map((x) => ({ op: 'delete' as const, id: x, expectedVersion: 1 })) });
          if (!r.ok) throw new Error(`apply ${r.code}`);
        },
        [paper.id, ids] as const,
      );
      erase.push((await lastMs(app))['annotationsApply'] ?? Number.NaN);
    }
    const eraseSpread = spread(erase);
    save({ applyErase: { ...eraseSpread, runs: erase.map(tenth), strokes: 50 } });
    judge({ penUpToSavedP95: upSpread.p95, applyStrokeMainP95: applyStrokeSpread.p95, applyEraseMainP95: eraseSpread.p95 });
    expect(Number.isFinite(applyStrokeSpread.p95) && Number.isFinite(eraseSpread.p95), 'main kept its apply times').toBe(true);
  } finally {
    await app.close();
  }
});

// ---- 2. a page of 200 strokes --------------------------------------------------------------------------------------------------

test('annotation budgets @2: a page of 200 strokes — its layers built again (rotation), the frames of ⌘+, ⌘Z → the screen', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 400_000 : 600_000);
  // Two copies of the paper in one launch: one with no stroke (the control: what the page's own draw costs) and one with 200. The ten ⌘+ steps are measured on each, three rounds
  // turn and turn about, and the line is the median of the strokes' p95s less the median of the controls'.
  const copies = distinctPdfs(testInfo.outputPath('copies'), 2, 'paper-100.pdf');
  const { app, page, items } = await pdfLibrary(testInfo, copies);
  try {
    const [bare, paper] = [items[0]!, items[1]!];
    await seedAnnotations(app, paper.id, { ink: { strokes: 200, points: 20 }, pages: 1 });
    const controls: number[] = [];
    const withStrokes: number[] = [];
    for (let round = 0; round < 3; round++) {
      await openPdf(page, bare.title, bare.id);
      controls.push(spread(await zoomGaps(app, page)).p95);
      await closeReaderTab(page);
      await openPdf(page, paper.title, paper.id);
      await expect.poll(() => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.drawn(0).length)).toBe(200);
      withStrokes.push(spread(await zoomGaps(app, page)).p95);
      if (round < 2) await closeReaderTab(page);
    }
    const controlP95 = median(controls);
    const strokesP95 = median(withStrokes);
    const layerTimes = () => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.layerTimes());

    // Layers built again: ⌘R turns the page, pdf.js draws it, the layers follow; every build that held the 200 is a sample. 20 turns.
    const rebuild: number[] = [];
    for (let i = 0; i < 20; i++) {
      const from = (await layerTimes()).length;
      await runMenuCommand(app, 'reader.rotateCw');
      await expect.poll(async () => (await layerTimes()).slice(from).some((l) => l.records === 200), { timeout: 10_000 }).toBe(true);
      await settleFrames(page, 4);
      rebuild.push(...(await layerTimes()).slice(from).filter((l) => l.records === 200).map((l) => l.ms));
    }
    const rebuildSpread = spread(rebuild);
    save({ rebuildLayer: { ...rebuildSpread, turns: 20, strokes: 200 } });
    await page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().handle.setZoom(1));

    save({ zoomFrames: { steps: 10, rounds: 3, withStrokesP95s: withStrokes, controlP95s: controls, medianWithStrokes: strokesP95, medianControl: controlP95, excessMs: tenth(strokesP95 - controlP95) } });

    // ⌘Z → the screen: a stroke drawn with the pen (three points, one undo step), then the menu's ⌘Z; the end is the first frame that has one stroke fewer.
    await page.evaluate(() => (window as unknown as ReaderWin).__learnReader.getState().handle.setZoom(1));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
    await penOn(page, paper.id);
    const cdp = await page.context().newCDPSession(page);
    const undo: number[] = [];
    for (let i = 0; i < 20; i++) {
      const box = await visibleBox(page, 1);
      await cdpStroke(cdp, [[box.x + 100, box.y + 60 + i * 4], [box.x + 140, box.y + 90 + i * 4], [box.x + 180, box.y + 60 + i * 4], [box.x + 220, box.y + 90 + i * 4]], 16.7);
      await expect.poll(() => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.drawn(0).length), { timeout: 5_000 }).toBeGreaterThan(200);
      await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).save.state, paper.id)).toBe('saved');
      const n = await page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.drawn(0).length);
      const at = await runMenuAccelerator(app, 'edit.undo');
      undo.push(
        await page.evaluate(
          ([count, start]) =>
            new Promise<number>((resolve) => {
              const look = () => {
                if ((window as unknown as AnnWin).__learnAnnotations.drawn(0).length < (count as number)) resolve(performance.timeOrigin + performance.now() - (start as number));
                else requestAnimationFrame(look);
              };
              requestAnimationFrame(look);
            }),
          [n, at] as const,
        ),
      );
    }
    const undoSpread = spread(undo);
    save({ undoToScreen: { ...undoSpread, runs: undo.map(tenth) } });
    judge({ rebuildLayerP95: rebuildSpread.p95, zoomFrameP95: Math.max(0, tenth(strokesP95 - controlP95)), undoToScreenP95: undoSpread.p95 });
  } finally {
    await app.close();
  }
});

// ---- 3. 5,000 annotations -------------------------------------------------------------------------------------------------------

test('annotation budgets @3: annotations:list over 5,000 annotations (1,000 strokes of 200 points among them), the 필기 칸 opened and scrolled', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 400_000 : 600_000);
  const { app, page, items } = await pdfLibrary(testInfo, [PAPER]);
  try {
    const paper = items[0]!;
    await seedAnnotations(app, paper.id, { highlights: 1500, notes: 2500, ink: { strokes: 1000, points: 200 }, pages: 100 });
    // The list as a window reads it: main's own time (its newest step) and the round trip; then the store's load, which is that and the index built from it.
    const mainMs: number[] = [];
    const rendererMs: number[] = [];
    const rows: number[] = [];
    for (let i = 0; i < 20; i++) {
      const sample = await page.evaluate(async (id) => {
        const t0 = performance.now();
        const r = await window.learn.annotations.list({ itemId: id });
        const ipc = performance.now() - t0;
        if (!r.ok) throw new Error(r.code);
        const store = (window as unknown as AnnWin).__learnAnnotations.getState();
        store.drop(id);
        const t1 = performance.now();
        await store.load(id);
        return { ipc, load: performance.now() - t1, rows: r.data.annotations.length };
      }, paper.id);
      mainMs.push((await lastMs(app))['annotationsList'] ?? Number.NaN);
      rendererMs.push(Math.max(0, sample.load - sample.ipc));
      rows.push(sample.rows);
    }
    expect(rows[0], 'the list holds all 5,000').toBe(5000);
    // Main's time is the budget's "main ≤ 120 ms"; each is a run of the same call, so the largest is the line (a p95 of 20 runs is the second largest).
    const mainSpread = spread(mainMs.slice(1));
    const rendSpread = spread(rendererMs.slice(1));
    save({ list: { annotations: 5000, main: { ...mainSpread, runs: mainMs.map(tenth) }, renderer: { ...rendSpread, runs: rendererMs.map(tenth) } } });

    await openPdf(page, 'paper-100', paper.id);
    // The pane opened: from the press on 필기 to the first frame that has its rows; then the scroll.
    const open: number[] = [];
    const scroll: number[] = [];
    for (let i = 0; i < 5; i++) {
      await page.getByTestId('reader-nav-thumbnails').click();
      await expect(page.getByTestId('notes-count')).toHaveCount(0);
      await settleFrames(page, 3);
      await page.evaluate(() => {
        const w = window as unknown as { __press: number };
        document.querySelector('[data-testid="reader-nav-notes"]')!.addEventListener('pointerdown', (e) => { w.__press = e.timeStamp; }, { once: true, capture: true });
      });
      const target = page.getByTestId('reader-nav-notes');
      await target.click();
      open.push(
        await page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const look = (ts: number) => {
                if (document.querySelectorAll('[data-testid="notes-row"]').length > 0) resolve(ts - (window as unknown as { __press: number }).__press);
                else requestAnimationFrame(look);
              };
              requestAnimationFrame(look);
            }),
        ),
      );
    }
    // The scroll of the pane's list at 40 px a frame for two seconds, from the top.
    await startFrames(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const list = document.querySelector<HTMLElement>('[data-testid="notes-list"]') ?? document.querySelector<HTMLElement>('[data-testid="notes-pane"]')!;
          let n = 0;
          const step = () => {
            list.scrollTop += 40;
            if (++n < 120) requestAnimationFrame(step);
            else resolve();
          };
          requestAnimationFrame(step);
        }),
    );
    scroll.push(...frameGaps((await stopFrames(page)).stamps));
    const openSpread = summary(open);
    const scrollSpread = spread(scroll);
    save({ pane: { open: openSpread, scroll: { ...scrollSpread, pxPerFrame: 40, frames: 120 } } });
    judge({ listMain: mainSpread.max, listRenderer: rendSpread.max, paneOpen: openSpread.median, paneScrollFrameP95: scrollSpread.p95 });
  } finally {
    await app.close();
  }
});

// ---- 4. the video ---------------------------------------------------------------------------------------------------------------

test('annotation budgets @4: ⇧⌘M → the draft focused, 정지 화면으로 메모 → the drawing mode ready (1280 × 720), a memo pressed → seeked (AC05)', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 300_000 : 420_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [lecture] = await importPaths(page, [LECTURE]);
    await seedAnnotations(app, lecture!.id, { memos: 6, durationMs: 60_000 });
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await page.getByTestId('reader-nav-memos').click();
    await expect(page.getByTestId('memo-row')).toHaveCount(6);
    const video = '[data-testid="video"]';
    const seekTo = async (ms: number) => {
      await page.evaluate(([sel, t]) => { (document.querySelector(sel as string) as HTMLVideoElement).currentTime = (t as number) / 1000; }, [video, ms] as const);
      await expect.poll(() => page.evaluate((sel) => !(document.querySelector(sel) as HTMLVideoElement).seeking, video)).toBe(true);
    };

    // ⇧⌘M → the draft's field has the focus. The draft is left with esc (a blank draft is nothing).
    const focus: number[] = [];
    for (let i = 0; i < 20; i++) {
      await seekTo(5_000 + i * 700);
      await page.evaluate(() => {
        (window as unknown as { __focus: number }).__focus = 0;
        const look = () => {
          if (document.activeElement?.matches('[data-testid="memo-field"]')) (window as unknown as { __focus: number }).__focus = performance.timeOrigin + performance.now();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      const at = await runMenuAccelerator(app, 'video.addMemo');
      await expect.poll(() => page.evaluate(() => (window as unknown as { __focus: number }).__focus)).toBeGreaterThan(0);
      focus.push((await page.evaluate(() => (window as unknown as { __focus: number }).__focus)) - at);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('memo-draft')).toHaveCount(0);
    }
    const focusSpread = spread(focus);
    save({ addMemoFocus: { ...focusSpread, runs: focus.map(tenth) } });

    // 정지 화면으로 메모 → the surface and its bar stand with the frame captured; done with the button. Each run is also split at the app's own
    // mark, learn:frame:captured (the frame back from the video element): the capture is the press to the mark, the draw the mark to the frame
    // with the surface and its bar (the card written, the pane opened, the surface drawn). Both read the same clock as the whole, so a Mac run
    // that is slow says which half (reported, no budget of their own).
    const ready: number[] = [];
    const capture: number[] = [];
    const draw: number[] = [];
    for (let i = 0; i < 20; i++) {
      await seekTo(8_000 + i * 900);
      await page.evaluate(() => {
        performance.clearMarks('learn:frame:captured');
        (window as unknown as { __ready: number }).__ready = 0;
        const look = () => {
          if (document.querySelector('[data-testid="frame-surface"]') && document.querySelector('[data-testid="frame-bar"]')) (window as unknown as { __ready: number }).__ready = performance.timeOrigin + performance.now();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      const at = await runMenuAccelerator(app, 'video.frameMemo');
      await expect.poll(() => page.evaluate(() => (window as unknown as { __ready: number }).__ready), { timeout: 10_000 }).toBeGreaterThan(0);
      const { readyAt, capturedAt } = await page.evaluate(() => {
        const mark = performance.getEntriesByName('learn:frame:captured', 'mark').at(-1);
        return { readyAt: (window as unknown as { __ready: number }).__ready, capturedAt: mark === undefined ? null : performance.timeOrigin + mark.startTime };
      });
      expect(capturedAt, `run ${i + 1}: the app marked the frame captured (learn:frame:captured)`).not.toBeNull();
      const [total, toMark, fromMark] = [readyAt - at, capturedAt! - at, readyAt - capturedAt!];
      // The mark falls inside the run, after the press and before the frame that shows the surface: each half is more than nothing, and the two
      // halves make the whole (one clock, the same two ends; 0.5 ms for the arithmetic of epoch milliseconds).
      expect(toMark, `run ${i + 1}: the capture (press → mark) is more than nothing`).toBeGreaterThan(0);
      expect(fromMark, `run ${i + 1}: the draw (mark → the surface's frame) is more than nothing`).toBeGreaterThan(0);
      expect(toMark + fromMark, `run ${i + 1}: capture ${toMark} + draw ${fromMark} is the whole ${total}`).toBeLessThanOrEqual(total + 0.5);
      ready.push(total);
      capture.push(toMark);
      draw.push(fromMark);
      await page.getByTestId('frame-done').click();
      await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    }
    const readySpread = spread(ready);
    const captureSpread = spread(capture);
    const drawSpread = spread(draw);
    save({
      frameReady: {
        ...readySpread, runs: ready.map(tenth), video: '1280 × 720',
        captureP95: captureSpread.p95, drawP95: drawSpread.p95, capture: { ...captureSpread, runs: capture.map(tenth) }, draw: { ...drawSpread, runs: draw.map(tenth) },
        split: 'capture: the press (main\'s clock at the menu item) → learn:frame:captured; draw: that mark → the first frame with the surface and its bar. Reported, no budget; p95s do not add',
      },
    });
    // Each half is at most its run's whole, so its p95 is at most the whole's (order statistics keep the order).
    expect(captureSpread.p95, 'the capture p95 is at most the whole\'s').toBeLessThanOrEqual(readySpread.p95);
    expect(drawSpread.p95, 'the draw p95 is at most the whole\'s').toBeLessThanOrEqual(readySpread.p95);
    console.log('[measure] annotations frameReady split', JSON.stringify({ p95: readySpread.p95, captureP95: captureSpread.p95, drawP95: drawSpread.p95 }));

    // A memo's row pressed → the video's `seeked`; the error is the playhead's distance from the memo's time (AC05, ≤ 500 ms).
    const seeks: number[] = [];
    const errors: number[] = [];
    await seekTo(0);
    const memoRows = page.getByTestId('memo-row');
    for (let i = 0; i < 12; i++) {
      const index = 1 + (i % 5); // not the memo at 0:00: the video is there already and no seek is made
      const row = memoRows.filter({ hasText: new RegExp(`seed memo ${index}$`) }); // the cards the loop above made are rows too
      await page.evaluate((sel) => {
        const w = window as unknown as { __seek: { down: number; done: number; at: number } };
        w.__seek = { down: 0, done: 0, at: 0 };
        window.addEventListener('pointerdown', (e) => { w.__seek.down = e.timeStamp; }, { capture: true, once: true });
        const v = document.querySelector(sel) as HTMLVideoElement;
        v.addEventListener('seeked', (e) => { w.__seek.done = e.timeStamp; w.__seek.at = v.currentTime * 1000; }, { once: true });
      }, video);
      await row.click({ position: { x: 20, y: 8 } });
      await expect.poll(() => page.evaluate(() => (window as unknown as { __seek: { done: number } }).__seek.done)).toBeGreaterThan(0);
      const r = await page.evaluate(() => (window as unknown as { __seek: { down: number; done: number; at: number } }).__seek);
      seeks.push(r.done - r.down);
      const memoAt = index * 10_000; // six memos spread over 60 s, in time order
      errors.push(Math.abs(r.at - memoAt));
      await seekTo(0);
    }
    save({ memoSeek: { ...spread(seeks), runs: seeks.map(tenth), maxErrorMs: tenth(Math.max(...errors)), errorsMs: errors.map(tenth), limitErrorMs: 500 } });
    judge({ addMemoFocusP95: focusSpread.p95, frameReadyP95: readySpread.p95 });
    expect(Math.max(...errors), 'a memo\'s press lands within 500 ms of its time (AC05)').toBeLessThanOrEqual(500);
  } finally {
    await app.close();
  }
});

// ---- 5. the layers of a page of 200 strokes of 100, 200 and 300 points ---------------------------------------------------------------------------------------------------

test('annotation budgets @5: the layers of a page of 200 strokes built again (rotation) at 100, 200 and 300 points a stroke', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 400_000 : 600_000);
  const sizes: Record<string, unknown> = {};
  let worst = 0;
  let rotationWorst = 0;
  for (const points of [100, 200, 300]) {
    const { app, page, items } = await pdfLibrary({ outputPath: (...p: string[]) => testInfo.outputPath(`p${points}`, ...p) }, [PAPER]);
    try {
      const paper = items[0]!;
      await seedAnnotations(app, paper.id, { ink: { strokes: 200, points }, pages: 1 });
      await openPdf(page, 'paper-100', paper.id);
      await expect.poll(() => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.drawn(0).length)).toBe(200);
      const layerTimes = () => page.evaluate(() => (window as unknown as AnnWin).__learnAnnotations.layerTimes());
      const rebuild: number[] = [];
      for (let i = 0; i < 20; i++) {
        const from = (await layerTimes()).length;
        await runMenuCommand(app, 'reader.rotateCw');
        await expect.poll(async () => (await layerTimes()).slice(from).some((l) => l.records === 200), { timeout: 10_000 }).toBe(true);
        await settleFrames(page, 4);
        rebuild.push(...(await layerTimes()).slice(from).filter((l) => l.records === 200).map((l) => l.ms));
      }
      const sp = spread(rebuild);
      // The same page drawn again with nothing in it changed (the page colour turned and turned back): the strokes' points and path text are reused.
      const redraw: number[] = [];
      for (let i = 0; i < 20; i++) {
        const from = (await layerTimes()).length;
        await runMenuCommand(app, i % 2 === 0 ? 'reader.pageColorSepia' : 'reader.pageColorOriginal');
        await expect.poll(async () => (await layerTimes()).slice(from).some((l) => l.records === 200), { timeout: 10_000 }).toBe(true);
        await settleFrames(page, 3);
        redraw.push(...(await layerTimes()).slice(from).filter((l) => l.records === 200).map((l) => l.ms));
      }
      const rd = spread(redraw);
      sizes[String(points)] = { rotation: { ...sp, turns: 20 }, redraw: { ...rd, draws: 20 }, strokes: 200, pointsEach: points };
      worst = Math.max(worst, rd.p95);
      rotationWorst = Math.max(rotationWorst, sp.p95);
    } finally {
      await app.close();
    }
  }
  save({ rebuildLayerBySize: sizes, rotationLayerWorstP95: rotationWorst });
  // The line is the worse of the redraw (nothing changed: the strokes are reused) and the rotation (the paths are carried by a transform, not made again).
  judge({ rebuildLayerP95: Math.max(worst, rotationWorst) });
});

// ---- 6. one stroke of 3,000 points ---------------------------------------------------------------------------------------------------------------------------------------

test('annotation budgets @6: the pen\'s reaction while one stroke grows to 3,000 points (60 Hz, 50 s of input)', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(linuxCi ? 300_000 : 400_000);
  const { app, page, items } = await pdfLibrary(testInfo, [PAPER]);
  try {
    const paper = items[0]!;
    await openPdf(page, 'paper-100', paper.id);
    const cdp = await page.context().newCDPSession(page);
    await penOn(page, paper.id);
    const box = await visibleBox(page, 1);
    const before = (await latencyOf(page)).length;
    // Every point a vertex (a zig-zag), x moving on 0.15 px a point: the simplification keeps them all, the worst case for the live canvas.
    const pts = Array.from({ length: 3_000 }, (_, k) => [box.x + 40 + ((k * 0.15) % (box.w - 80)), box.y + box.h / 2 + (k % 2 === 0 ? -10 : 10)] as [number, number]);
    await cdpStroke(cdp, pts, FRAME_MS);
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).save.state, paper.id), { timeout: 15_000 }).toBe('saved');
    const log = (await latencyOf(page)).slice(before);
    const spreadMs = spread(reactions(log));
    expect(log.length, 'the points were drawn in frames').toBeGreaterThan(2_000);
    // The first and the last thousand points: a stroke that costs more as it grows shows in the second.
    const early = spread(reactions(log.slice(0, 1_000)));
    const late = spread(reactions(log.slice(-1_000)));
    save({ penReactionLong: { ...spreadMs, points: 3_000, early, late } });
    // The live canvas is bounded: the last thousand points cost no more than the first thousand and a half (a stroke that costs more as it grows would show here).
    expect(late.p95, `the late p95 ${late.p95} against the early ${early.p95}`).toBeLessThanOrEqual(Math.max(early.p95 * 1.5, early.p95 + 2));
    judge({ penReactionP95: spreadMs.p95 });
  } finally {
    await app.close();
  }
});
