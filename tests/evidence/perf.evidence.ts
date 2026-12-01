// @perf — cold start (process start → app-ready) and renderer bundle size (ADR-0004: "recorded in M3"). Budget 1.5 s
// on the reference Mac (quality spec); runner values are reported only. Linux CI fails only beyond 2× the budget.
// Also the time from the menu command to the ⌘/ sheet or the settings window on screen (T13M-n4): reported, and on
// Linux CI failing only beyond 2× its 250 ms target; and the order of a theme switch (T13R4-m1), reported only.
//
// Marks (epoch ms, main/perf.ts): processStart (performance.timeOrigin of the main process), ready (app 'ready'),
// firstPaint (the main window's first 'ready-to-show': its page has painted, the window code shows it then),
// windowShown (its first 'show'), and the renderer's app-ready data-at (the first render with a settled list, R-18).
// T1a: no launch starts an agent — at app-ready the tutor's processes are 0, and have been 0 since the start.
// M4: a library of 10,000 items against spec 9's budgets (library-perf.json; Linux CI fails beyond twice each), and the
// drop's long animation frames with the cause the fix for the stall is picked by (drop-import.json longFrames, stall).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FIXTURES, ROOT, closeSheet, drag, dropSource, expectWindow, importPaths, ipcCalls, launch, mainWindow, openItem, renderCounts, runMenuCommand, seedBodyText, seedLibrary, seedRows, seedSessions, sheetPrepared, tutorProcesses, watchRenders } from '../e2e/helpers';
import { T1B_PALETTE_BUDGET_MS, limitFailures, t1bPaletteLimits } from './budget';
import { writeJson } from './capture';
import { stallCause, summarizeLongFrames, type LongFrame, type Mark } from './long-frames';
import { coldFirstOpens, openTimer } from './open-latency';
import { median, percentile } from './percentile';
import { organizeSteps, searchSteps } from './search-steps';
import { seedOrganizeFixture } from './organize-fixture';

interface Marks {
  processStart: number;
  ready: number;
  firstPaint: number;
  windowShown: number;
}

const LAUNCHES = 5;
const BUDGET_MS = 1500;

test('cold start to app-ready, 5 launches, and the renderer bundle', { tag: '@perf' }, async () => {
  test.setTimeout(180_000);
  const runs: Array<Record<'wallIncludingPlaywright' | 'mainReady' | 'firstPaint' | 'windowShown' | 'appReady', number>> = [];
  for (let i = 0; i < LAUNCHES; i++) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-perf-'));
    try {
      const t0 = Date.now();
      const s = await launch(path.join(tmp, 'library'), path.join(tmp, 'userdata'), { env: { LEARN_TEXT_EXTRACTION: 'run' } });
      const wall = Date.now() - t0;
      try {
        const appReadyAt = Number(await s.page.getByTestId('app-ready').getAttribute('data-at'));
        const m = await s.app.evaluate(() => (globalThis as { __learnPerf?: Marks }).__learnPerf!);
        expect(m.ready * m.firstPaint * m.windowShown * appReadyAt, `every mark was reached: ${JSON.stringify({ ...m, appReadyAt })}`).toBeGreaterThan(0);
        // The tutor starts nothing at launch (T1a spec 4.2, 15): no agent process until a composer takes the focus.
        const agents = await tutorProcesses(s.app);
        expect(agents, 'no agent process at app-ready').toMatchObject({ count: 0, max: 0 });
        runs.push({
          wallIncludingPlaywright: wall,
          mainReady: m.ready - m.processStart,
          firstPaint: m.firstPaint - m.processStart,
          windowShown: m.windowShown - m.processStart,
          appReady: appReadyAt - m.processStart,
        });
      } finally {
        await s.app.close();
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const assets = path.join(ROOT, 'apps/desktop/out/renderer/assets');
  const files = fs.readdirSync(assets).map((f) => ({ file: f, bytes: fs.statSync(path.join(assets, f)).size }));
  const sum = (re: RegExp) => files.filter((x) => re.test(x.file)).reduce((n, x) => n + x.bytes, 0);
  const of = (key: keyof (typeof runs)[number]) => median(runs.map((r) => r[key]));
  const result = {
    runs,
    medianMs: { appReady: of('appReady'), windowShown: of('windowShown'), firstPaint: of('firstPaint'), mainReady: of('mainReady'), wallIncludingPlaywright: of('wallIncludingPlaywright') },
    budgetMs: { coldStartToAppReady: BUDGET_MS, linuxCiLimit: 2 * BUDGET_MS },
    // The renderer as built (apps/desktop/out/renderer/assets): the app bundle, the PDF.js worker (loaded with the
    // first PDF), styles and the bundled Pretendard.
    bundleBytes: { js: sum(/\.js$/), pdfWorker: sum(/\.mjs$/), css: sum(/\.css$/), fonts: sum(/\.(woff2?|ttf|otf)$/) },
    bundleFiles: files,
    platform: `${process.platform}-${process.arch}`,
    ci: process.env['CI'] ?? null,
  };
  writeJson('perf.json', result, 'M3 cold start (process start → app-ready) and renderer bundle size');
  console.log('[measure] perf', JSON.stringify(result.medianMs), JSON.stringify(result.bundleBytes));
  if (process.platform === 'linux' && process.env['CI']) expect(result.medianMs.appReady).toBeLessThan(2 * BUDGET_MS);
});

const OPENS = 5;
/** Fresh app sessions per kind for the cold first open (critique mac2 m3). */
const COLD_SESSIONS = 3;

test('opening the ⌘/ sheet and the settings window: menu command → window shown, cold (a new session) and 5 times each', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(240_000);
  const cold = await coldFirstOpens(testInfo.outputPath('cold'), COLD_SESSIONS);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    // What the prepared settings window costs while it waits — its renderer's working set — next to the main one's.
    const memory = await s.app.evaluate(({ app, BrowserWindow }) => {
      const pidOf = (kind: string) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes(`window=${kind}`))?.webContents.getOSProcessId();
      const metrics = app.getAppMetrics();
      const kb = (pid: number | undefined) => metrics.find((m) => m.pid === pid)?.memory.workingSetSize ?? null;
      return { settingsRendererKB: kb(pidOf('settings')), mainRendererKB: kb(pidOf('main')) };
    });
    expect(memory.settingsRendererKB, 'the prepared settings window has a renderer of its own').not.toBeNull();
    const { click, elapsed } = await openTimer(s.app);
    const sheetMs: number[] = [];
    const settingsMs: number[] = [];
    for (let i = 0; i < OPENS; i++) {
      // Each ⌘/ once main has made the next sheet window ahead (a second after the last one closed): the open a user meets.
      await expect.poll(() => sheetPrepared(s.app), { message: 'the ⌘/ sheet window made ahead' }).toBe(true);
      const sheet = await expectWindow(s.app, 'sheet', () => click('app.shortcuts'));
      sheetMs.push(await elapsed());
      await closeSheet(sheet, 'Escape');
    }
    // The old cadence: ⌘/ 300 ms after the last close, inside PREPARE_AGAIN_MS, so the sheet makes its own window. Reported only.
    const quickMs: number[] = [];
    for (let i = 0; i < OPENS; i++) {
      await s.page.waitForTimeout(300); // the cadence measured, counted from the last close (for the first, the steady series')
      const sheet = await expectWindow(s.app, 'sheet', () => click('app.shortcuts'));
      quickMs.push(await elapsed());
      await closeSheet(sheet, 'Escape');
    }
    for (let i = 0; i < OPENS; i++) {
      const settings = await expectWindow(s.app, 'settings', () => click('app.settings'));
      settingsMs.push(await elapsed());
      await settings.close();
      await s.page.waitForTimeout(300);
    }
    const result = {
      runsMs: { sheet: sheetMs, sheetQuickReopen: quickMs, settings: settingsMs },
      medianMs: { sheet: median(sheetMs), sheetQuickReopen: median(quickMs), settings: median(settingsMs) },
      // The first open in a new session (report, not tune: checklist 7.1): the settings window shows the one main prepared.
      coldFirstMs: { runs: cold, median: { sheet: median(cold.sheet), settings: median(cold.settings) } },
      // The first open in this session: the ⌘/ sheet shows in the window main made ahead (as each one here), the settings
      // window was prepared.
      firstOpenMs: { sheet: sheetMs[0]!, settings: settingsMs[0]! },
      // Targets, reported: the ⌘/ sheet's median (sheet = steady state, the window made ahead is ready; sheetQuickReopen = a reopen 300 ms after a close, its own window, not gated), and the settings window's first open of a new session.
      targetMs: 250,
      firstOpenTargetMs: { settings: 300 },
      memory,
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    writeJson('open-latency.json', result, 'M3 menu command → ⌘/ sheet or settings window on screen (T13M-n4); the first opens and the prepared window\'s memory');
    console.log('[measure] open latency', JSON.stringify(result.runsMs), JSON.stringify(result.medianMs), 'cold', JSON.stringify(result.coldFirstMs));
    // The plan's CI rule (re-review minor 3): runner values are reported; Linux CI fails only beyond 2× the target.
    if (process.platform === 'linux' && process.env['CI']) {
      expect(result.medianMs.sheet, 'the ⌘/ sheet: median open, ms').toBeLessThanOrEqual(2 * result.targetMs);
      expect(result.medianMs.settings, 'the settings window: median open, ms').toBeLessThanOrEqual(2 * result.targetMs);
    }
  } finally {
    await s.app.close();
  }
});

interface ThemeLogEntry {
  event: 'requested' | 'shown' | 'chrome' | 'source' | 'updated';
  window?: 'main' | 'settings' | null;
  reason?: string;
  theme?: string;
  at: number;
}

// Spec 8: a theme picked in the settings window. Both pages change on main's one prefsChanged broadcast (each
// says so right after its swap), each window's chrome follows its page, the app-wide native theme follows both, and
// nativeTheme's 'updated' comes last. Times from the click, per window; reported only.
test('theme switch order: click → each page shows it → its chrome → the native theme → nativeTheme updated', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { colorScheme: null });
  try {
    const settings = await expectWindow(s.app, 'settings', () => runMenuCommand(s.app, 'app.settings'));
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('window=settings') && w.isVisible()))).toBe(true);
    const switches: Array<Record<string, unknown>> = [];
    const apart: Array<number | null> = [];
    for (const theme of ['dark', 'light', 'dark'] as const) {
      await s.app.evaluate(() => void ((globalThis as { __learnThemeLog?: unknown[] }).__learnThemeLog = []));
      // Each page's first frame in the new theme (epoch ms, its own clock): both should come in one frame (±1).
      const watchPaint = (p: Page) =>
        p.evaluate((shade) => {
          const w = window as unknown as { __themePaintedAt?: number };
          w.__themePaintedAt = undefined;
          const tick = (t: number) => {
            if (document.documentElement.dataset['theme'] === shade) w.__themePaintedAt = performance.timeOrigin + t;
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }, theme);
      await Promise.all([watchPaint(s.page), watchPaint(settings)]);
      // The click, on the page's clock (epoch ms, as main's).
      const clickAt = await settings.evaluate((t) => {
        const at = performance.timeOrigin + performance.now();
        document.querySelector<HTMLElement>(`[data-testid="theme-tile-${t}"]`)!.click();
        return at;
      }, theme);
      await expect.poll(() => s.app.evaluate(() => ((globalThis as { __learnThemeLog?: ThemeLogEntry[] }).__learnThemeLog ?? []).some((e) => e.event === 'updated'))).toBe(true);
      await settings.waitForTimeout(400);
      const log = await s.app.evaluate(() => (globalThis as { __learnThemeLog?: ThemeLogEntry[] }).__learnThemeLog ?? []);
      const ms = (pick: (e: ThemeLogEntry) => boolean) => {
        const e = log.find(pick);
        return e ? Math.round(e.at - clickAt) : null;
      };
      const paintedAt = async (p: Page) => {
        const at = await p.evaluate(() => (window as unknown as { __themePaintedAt?: number }).__themePaintedAt ?? null);
        return at === null ? null : Math.round(at - clickAt);
      };
      const painted = { settings: await paintedAt(settings), main: await paintedAt(s.page) };
      const pagesApartMs = painted.settings !== null && painted.main !== null ? Math.abs(painted.settings - painted.main) : null;
      apart.push(pagesApartMs);
      switches.push({
        to: theme,
        msFromClick: {
          requested: ms((e) => e.event === 'requested'),
          shown: { settings: ms((e) => e.event === 'shown' && e.window === 'settings'), main: ms((e) => e.event === 'shown' && e.window === 'main') },
          chrome: { settings: ms((e) => e.event === 'chrome' && e.window === 'settings'), main: ms((e) => e.event === 'chrome' && e.window === 'main') },
          nativeApplied: ms((e) => e.event === 'source'),
          nativeThemeUpdated: ms((e) => e.event === 'updated'),
        },
        paintedMs: painted,
        pagesApartMs,
        nativeAppliedBecause: log.find((e) => e.event === 'source')?.reason ?? null,
        log: log.map((e) => ({ ...e, at: Math.round(e.at - clickAt) })),
      });
    }
    const result = {
      switches,
      maxPagesApartMs: apart.includes(null) ? null : Math.max(...(apart as number[])),
      followMs: 250,
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    writeJson('theme-switch.json', result, 'M3 theme switch: click → each page shows it → its chrome → native theme → nativeTheme updated (T13R4-m1)');
    console.log('[measure] theme switch', JSON.stringify(switches.map((w) => ({ to: w['to'], ...(w['msFromClick'] as object), because: w['nativeAppliedBecause'], apart: w['pagesApartMs'] }))));
  } finally {
    await s.app.close();
  }
});

/** A drop's marks (ui/perfMarks.ts), in ms after `learn:drop`; null for one that did not come. */
const DROP_MARKS = ['drop:clear', 'import:start', 'import:sent', 'import:answered', 'import:listed', 'import:busy-text', 'toast:import-done', 'import:end'] as const;

// Mac run 3, critique n6: a drop of 8 files into an empty library held the screen 0.55 s (the overlay stayed, the
// caption froze), then "자료 8개를 가져오는 중…" flashed for about 100 ms. Where the time goes, reported only: the
// page's marks from the drop (ui/perfMarks.ts), the main process's longest stall (a 5 ms ticker: a longer gap is time
// main's event loop was held) and the page's longest gap between frames, both from the drop to the toast; and every long animation frame (LoAF, 50 ms or more) with its scripts and phases, next to the
// app's learn: marks, for the cause of the longest (long-frames.ts).
test('a drop of 8 files into an empty library: drop → overlay gone → import → list → toast (marks, n6)', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(120_000);
  // Eight distinct files, like the demo's (none a duplicate, so no question): the fixtures, each made unique.
  const dir = testInfo.outputPath('drop-files');
  fs.mkdirSync(dir, { recursive: true });
  const files: string[] = [];
  for (const [name, n] of [['sample.pdf', 5], ['sample-h264-aac.mp4', 1], ['sample-hevc.mp4', 1], ['sample-mpeg4part2.mp4', 1]] as const) {
    for (let i = 0; i < n; i++) {
      const file = path.join(dir, `${i + 1} ${name}`);
      fs.copyFileSync(path.join(FIXTURES, name), file);
      fs.appendFileSync(file, `\n% ${i}\n`);
      files.push(file);
    }
  }
  const bytes = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { colorScheme: null });
  try {
    await expect(s.page.getByTestId('empty-state')).toBeVisible();
    await s.app.evaluate(() => {
      const g = globalThis as { __learnStall?: { max: number; last: number; on: boolean } };
      const stall = { max: 0, last: performance.now(), on: false };
      g.__learnStall = stall;
      setInterval(() => {
        const now = performance.now();
        if (stall.on) stall.max = Math.max(stall.max, now - stall.last);
        stall.last = now;
      }, 5);
    });
    await s.page.evaluate(() => {
      const w = window as unknown as { __learnFrames: { max: number; last: number; on: boolean } };
      const frames = { max: 0, last: 0, on: false };
      w.__learnFrames = frames;
      const tick = (t: number) => {
        if (frames.on && frames.last) frames.max = Math.max(frames.max, t - frames.last);
        frames.last = t;
        if (!document.querySelector('[data-testid="import-done"]')) requestAnimationFrame(tick);
        else frames.on = false;
      };
      requestAnimationFrame(tick);
      addEventListener('drop', () => (frames.on = true), true);
    });
    // Long animation frames with their scripts and phases, and every learn: mark as it is made (the table's and the item
    // panel's keep only their newest in the timeline): what the stall cause reads.
    await s.page.evaluate(() => {
      type Script = {
        invoker: string;
        invokerType: string;
        sourceFunctionName: string;
        sourceURL: string;
        sourceCharPosition: number;
        startTime: number;
        duration: number;
        forcedStyleAndLayoutDuration: number;
      };
      type Loaf = PerformanceEntry & { renderStart: number; styleAndLayoutStart: number; blockingDuration: number; scripts: Script[] };
      const w = window as unknown as { __learnLongFrames: unknown[]; __learnMarks: Array<{ name: string; at: number }>; __learnLoaf: boolean };
      w.__learnLongFrames = [];
      w.__learnMarks = [];
      w.__learnLoaf = PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name.startsWith('learn:')) w.__learnMarks.push({ name: e.name, at: e.startTime });
      }).observe({ type: 'mark' });
      if (!w.__learnLoaf) return;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Loaf[]) {
          w.__learnLongFrames.push({
            startTime: e.startTime,
            duration: e.duration,
            renderStart: e.renderStart,
            styleAndLayoutStart: e.styleAndLayoutStart,
            blockingDuration: e.blockingDuration,
            scripts: e.scripts.map((x) => ({
              invoker: x.invoker,
              invokerType: x.invokerType,
              sourceFunctionName: x.sourceFunctionName,
              sourceURL: x.sourceURL,
              sourceCharPosition: x.sourceCharPosition,
              startTime: x.startTime,
              duration: x.duration,
              forcedStyleAndLayoutDuration: x.forcedStyleAndLayoutDuration,
            })),
          });
        }
      }).observe({ type: 'long-animation-frame' });
    });
    await dropSource(s.page, files);
    await drag(s.page, 'dragenter', 'source');
    await drag(s.page, 'dragover', 'source');
    await expect(s.page.getByTestId('drop-overlay')).toBeVisible();
    await s.app.evaluate(() => {
      const stall = (globalThis as { __learnStall?: { max: number; last: number; on: boolean } }).__learnStall!;
      stall.on = true;
      stall.max = 0;
      stall.last = performance.now();
    });
    await drag(s.page, 'drop', 'source');
    await expect(s.page.getByTestId('item-row')).toHaveCount(8, { timeout: 30_000 });
    await expect.poll(() => s.page.evaluate(() => performance.getEntriesByName('learn:import:end').length + performance.getEntriesByName('learn:toast:import-done').length), { timeout: 15_000 }).toBe(2);
    const mainStallMs = await s.app.evaluate(() => {
      const stall = (globalThis as { __learnStall?: { max: number; on: boolean } }).__learnStall!;
      stall.on = false;
      return Math.round(stall.max - 5);
    });
    await s.page.waitForTimeout(300); // observers deliver a frame's entries after it: let the last ones in
    const page = await s.page.evaluate((names) => {
      const at = (n: string) => performance.getEntriesByName(`learn:${n}`).at(-1)?.startTime ?? null;
      const drop = at('drop')!;
      const marks = Object.fromEntries(names.map((n) => [n, at(n) === null ? null : Math.round(at(n)! - drop)]));
      const w = window as unknown as { __learnFrames: { max: number }; __learnLongFrames: unknown[]; __learnMarks: Array<{ name: string; at: number }>; __learnLoaf: boolean };
      return { drop, marks, all: w.__learnMarks, longFrames: w.__learnLongFrames, loaf: w.__learnLoaf, longestFrameGapMs: Math.round(w.__learnFrames.max) };
    }, [...DROP_MARKS]);
    const longFrames = summarizeLongFrames(page.longFrames as LongFrame[], page.all as Mark[], page.drop);
    const stall = stallCause(page.longestFrameGapMs, longFrames, page.all as Mark[], page.drop);
    const result = {
      files: files.length,
      bytes,
      marksMsAfterDrop: page.marks,
      busyTextShown: page.marks['import:busy-text'] !== null,
      longestFrameGapMs: page.longestFrameGapMs,
      mainLongestStallMs: mainStallMs,
      // spec 8: at most 100 ms on the Mac. The five longest frames after the drop and the cause of the longest.
      longFrameApi: page.loaf,
      longFrames: longFrames.slice(0, 5),
      stall,
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    writeJson('drop-import.json', result, 'M3 drop of 8 files into an empty library: marks from the drop, longest main stall and frame gap (Mac run 3 n6), long frames and the stall cause (spec 8)');
    console.log('[measure] drop import', JSON.stringify(result));
    expect(page.marks['drop:clear'], 'the overlay-less frame was painted').not.toBeNull();
  } finally {
    await s.app.close();
  }
});

/** spec 9, ms. Linux CI fails beyond twice each; every other run reports. */
/**
 * A CDP performance trace around a stretch of the page's work: the time the main thread spent per kind of event, the
 * costliest first, to name what a slow scroll is spent on. Null where the trace cannot be taken.
 */
async function startTrace(page: Page): Promise<{ stop(): Promise<Array<{ name: string; ms: number; count: number }> | null> }> {
  try {
    const cdp = await page.context().newCDPSession(page);
    const events: Array<{ name?: string; dur?: number; ph?: string }> = [];
    cdp.on('Tracing.dataCollected', (e: { value: typeof events }) => events.push(...e.value));
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
    return {
      async stop() {
        try {
          const done = new Promise<void>((resolve) => cdp.once('Tracing.tracingComplete', () => resolve()));
          await cdp.send('Tracing.end');
          await done;
          const byName = new Map<string, { ms: number; count: number }>();
          for (const e of events) {
            if (e.ph !== 'X' || e.dur === undefined || e.name === undefined) continue;
            const cur = byName.get(e.name) ?? { ms: 0, count: 0 };
            cur.ms += e.dur / 1000;
            cur.count += 1;
            byName.set(e.name, cur);
          }
          return [...byName].map(([name, v]) => ({ name, ms: Math.round(v.ms * 10) / 10, count: v.count })).sort((a, b) => b.ms - a.ms).slice(0, 15);
        } catch {
          return null;
        }
      },
    };
  } catch {
    return { stop: async () => null };
  }
}

const LIBRARY_BUDGET_MS = { listIpc: 150, firstPaint: 500, inputToPaintP95: 50, paletteInputToPaintP95: 50, searchP95: 300, scrollFrameP95: 16.7, sortToPaint: 100, inspectorToPaint: 100 } as const;
const LIBRARY_ITEMS = 10_000;
/** Each single-shot timing five times (spec 9: five or more). */
const LIBRARY_RUNS = 5;
/** The columns shown by default (spec 3.1), each sorted once. */
const SORT_COLUMNS = ['title', 'creators', 'year', 'type', 'createdAt'] as const;
/** What the page records while the warm session runs (PerformanceObserver and the search field's input events). */
interface PerfLog {
  marks: Array<{ name: string; at: number }>;
  measures: Array<{ name: string; ms: number }>;
  inputs: number[];
  paletteInputs: number[];
}
const tenth = (x: number) => Math.round(x * 10) / 10;

test('10,000 items: list, first rows, quick search, scroll, sort and the item panel against spec 9 (library-perf.json)', { tag: '@perf' }, async ({}, testInfo) => {
  const linuxCi = process.platform === 'linux' && Boolean(process.env['CI']);
  // On Linux CI the whole test, the seeding and five launches included, ends within 90 s: the limit stops a hang.
  test.setTimeout(linuxCi ? 90_000 : 180_000);
  const lib = testInfo.outputPath('library');
  const ud = testInfo.outputPath('userdata');
  const shownTotal = async (page: Page) => Number(/^(\d+)개$/.exec((await page.getByTestId('toolbar-count').textContent()) ?? '')?.[1] ?? 0);

  // 1. One real PDF, then 10,000 items that share its asset: one transaction, one libraryChanged. The rows are made
  //    here (seedRows; main keeps no sample data), and the search inputs below come from them.
  const libraryRows = seedRows(LIBRARY_ITEMS, 1, undefined, { longTexts: true });
  let organize!: Awaited<ReturnType<typeof seedOrganizeFixture>>;
  const seeded = await launch(lib, ud);
  try {
    const [from] = await importPaths(seeded.page, [path.join(FIXTURES, 'sample.pdf')]);
    const added = await seeded.app.evaluate(
      (_electron, input) => (globalThis as unknown as { __learnTest: { seedItems(i: typeof input): number } }).__learnTest.seedItems(input),
      { fromItemId: from!.id, rows: libraryRows },
    );
    expect(added, 'main added every seeded row, in one transaction').toBe(LIBRARY_ITEMS);
    await expect.poll(() => shownTotal(seeded.page), { timeout: 30_000 }).toBeGreaterThanOrEqual(LIBRARY_ITEMS);
    // M5: spec 12's library — 200 collections, 50 tags, 30,000 memberships, 20,000 assignments, 50 duplicate groups — so the list,
    // the search (tag names in its index) and the palette (collections among its rows) are timed with the organise data present.
    organize = await seedOrganizeFixture(seeded.app, seeded.page);
    await expect.poll(() => shownTotal(seeded.page), { timeout: 30_000 }).toBe(organize.fixture.n);
  } finally {
    await seeded.app.close();
  }

  // 2. Cold: five launches of that library. The list is there at app-ready's data-at (the first render with it);
  //    the first rows' frame is learn:table:first-paint. Both epoch ms.
  const firstPaintMs: number[] = [];
  for (let i = 0; i < LIBRARY_RUNS; i++) {
    const c = await launch(lib, ud);
    try {
      const listAt = Number(await c.page.getByTestId('app-ready').getAttribute('data-at'));
      await expect.poll(() => c.page.evaluate(() => performance.getEntriesByName('learn:table:first-paint').length)).toBe(1);
      const paintedAt = await c.page.evaluate(() => performance.timeOrigin + performance.getEntriesByName('learn:table:first-paint')[0]!.startTime);
      // An empty or placeholder table must not pass: the paint came after the list, and rows are in it (the mark is set in
      // the frame of the commit that drew them, and rows are never removed after).
      expect(paintedAt - listAt, 'the first rows were painted after the list arrived').toBeGreaterThan(0);
      expect(await c.page.getByTestId('item-row').count(), 'the table shows rows at its first paint').toBeGreaterThan(0);
      firstPaintMs.push(Math.round(paintedAt - listAt));
    } finally {
      await c.app.close();
    }
  }

  // 3. A warm session for the rest.
  const s = await launch(lib, ud);
  try {
    const page = s.page;
    // The list's search index is built at the window's first idle moment (useSearch; timed() records it): wait for it,
    // so that long task lands in none of the measurements below (useSearch gives its idle callback a one-second timeout).
    const indexBuilt = () => page.evaluate(() => performance.getEntriesByName('learn:search:index', 'measure').length);
    const deadline = Date.now() + 15_000;
    while ((await indexBuilt()) === 0) {
      if (Date.now() > deadline) {
        const state = await page.evaluate(async () => {
          const listed = await window.learn.library.list();
          const entries = performance
            .getEntries()
            .filter((e) => e.name.startsWith('learn:'))
            .slice(-10)
            .map((e) => `${e.name} (${e.entryType}) at ${Math.round(e.startTime)} ms, ${Math.round(e.duration)} ms`);
          return {
            rows: document.querySelectorAll('[data-testid="item-row"]').length,
            appReady: document.querySelector('[data-testid="app-ready"]') !== null,
            listLength: listed.ok ? listed.data.length : `list failed: ${listed.code}`,
            entries,
          };
        });
        throw new Error(
          `the search index was built at an idle moment: no learn:search:index measure in 15 s; item-row shown ${state.rows}, app-ready present ${state.appReady}, ` +
            `library.list length ${state.listLength}; last learn:* entries: ${state.entries.join('; ') || 'none'}`,
        );
      }
      await page.waitForTimeout(100);
    }
    const listed = await page.evaluate(async (runs) => {
      const out: number[] = [];
      let count = 0;
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        const r = await window.learn.library.list();
        if (!r.ok) throw new Error(`library.list failed: ${r.code}`);
        out.push(Math.round(performance.now() - t0));
        count = r.data.length;
      }
      return { out, count };
    }, LIBRARY_RUNS);
    const listIpcMs = listed.out;
    /** The M4 record (docs/mac-verification.md, Linux xvfb of the library task): the list is to be no slower now that tagIds are gone. */
    const M4_LIST_IPC_MS = 269;
    // The long fields' payload (spec 7.1): the seeded abstracts and memos, each cut at 4,000 characters.
    const searchTextsPayload = await page.evaluate(async () => {
      const t0 = performance.now();
      const r = await window.learn.library.searchTexts();
      if (!r.ok) throw new Error(`library.searchTexts failed: ${r.code}`);
      const longestField = r.data.reduce((m, t) => Math.max(m, t.abstract?.length ?? 0, t.extra?.length ?? 0), 0);
      return { items: r.data.length, bytes: new TextEncoder().encode(JSON.stringify(r.data)).length, longestField, ms: Math.round(performance.now() - t0) };
    });
    expect(searchTextsPayload.items, 'every seeded row with an abstract or a memo comes back').toBe(libraryRows.filter((r) => r.abstract || r.extra).length);
    expect(searchTextsPayload.longestField, 'no field is longer than the cut (SEARCH_TEXT_FIELD_MAX)').toBeLessThanOrEqual(4000);
    await page.evaluate(() => {
      const log: PerfLog = { marks: [], measures: [], inputs: [], paletteInputs: [] };
      (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog = log;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.name.startsWith('learn:')) continue;
          if (e.entryType === 'mark') log.marks.push({ name: e.name, at: e.startTime });
          else log.measures.push({ name: e.name, ms: e.duration });
        }
      }).observe({ entryTypes: ['mark', 'measure'] });
      document.addEventListener('input', (e) => {
        const target = e.target as Element | null;
        if (target?.closest('[data-testid="search-field"]')) log.inputs.push(e.timeStamp);
        else if (target?.closest('[data-testid="palette-input"]')) log.paletteInputs.push(e.timeStamp);
      }, true);
    });
    const inputCount = () => page.evaluate(() => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.inputs.length);
    /** The first mark `name` (the table's by default) after `t0` (the page's clock), or null after 3 s. */
    const paintedAfter = (t0: number, name = 'learn:table:painted') =>
      page.evaluate(async ([t0, name]) => {
        const log = (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog;
        const until = performance.now() + 3000;
        while (performance.now() < until) {
          const m = log.marks.find((x) => x.name === name && x.at > t0);
          if (m) return m.at;
          await new Promise((r) => setTimeout(r, 5));
        }
        return null;
      }, [t0, name] as const);

    // Quick search, one character at a time, typed then erased.
    await runMenuCommand(s.app, 'library.find');
    await expect(page.getByTestId('search-field').locator('input')).toBeFocused();
    // The first query also brings the abstracts and memos, which re-draws the rows once more: not timed.
    await page.keyboard.insertText('a');
    await page.waitForTimeout(1000);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(500);
    const inputToPaintMs: number[] = [];
    let unpainted = 0;
    // A body answer's redraw is marked learn:table:body-painted (LibraryView), so it is never an input's paint. The inputs
    // with such a redraw between them and their own paint are counted: read as one mark, they were timed by the answer.
    let answerFirst = 0;
    const answerPaintsBetween = (t0: number, t1: number) =>
      page.evaluate(([t0, t1]) => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.marks.filter((m) => m.name === 'learn:table:body-painted' && m.at > t0 && m.at < t1).length, [t0, t1] as const);
    const timeInput = async (act: () => Promise<void>) => {
      const before = await inputCount();
      await act();
      await expect.poll(inputCount).toBe(before + 1);
      const t0 = await page.evaluate((i) => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.inputs[i]!, before);
      const painted = await paintedAfter(t0);
      if (painted === null) unpainted++;
      else {
        inputToPaintMs.push(Math.round(painted - t0));
        if ((await answerPaintsBetween(t0, painted)) > 0) answerFirst++;
      }
    };
    // The quick search measures of the timed inputs only: the warm-up query above is left out.
    const measuresBefore = (await page.evaluate(() => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.measures)).filter((m) => m.name === 'learn:search').length;
    const steps = searchSteps(libraryRows);
    // The tag step reaches the search's tag field and the collection step the palette's collection rows.
    const extra = organizeSteps({ tag: organize.fixture.facts.tagNames[0]!, collection: organize.fixture.facts.collectionNames[0]! });
    for (const step of [...steps, ...extra.tag]) {
      for (const ch of step.chars) await timeInput(() => page.keyboard.insertText(ch));
      for (let i = 0; i < step.chars.length; i++) await timeInput(() => page.keyboard.press('Backspace'));
    }
    expect(unpainted, 'every search input re-drew the rows (usePaintMark on the rows useLibraryRows memoises)').toBe(0);
    expect(inputToPaintMs.length, `enough inputs for a p95 (search-steps.ts found ${JSON.stringify(steps.map((x) => x.group))}; seedRows gives Korean and Latin titles and creators)`).toBeGreaterThanOrEqual(20);
    const searchMs = (await page.evaluate(() => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.measures))
      .filter((m) => m.name === 'learn:search')
      .slice(measuresBefore)
      .map((m) => tenth(m.ms));
    expect(searchMs.length, "quick search is timed (timed() in search.ts' searchCached)").toBeGreaterThan(0);

    // The palette (spec 12: input → paint, p95 ≤ 50 ms at 10,000 items): ⌘K, then the same inputs typed and erased in its
    // field, each timed to the first frame that paints its rows (usePaintMark, learn:palette:painted).
    await runMenuCommand(s.app, 'app.palette');
    await expect(page.getByTestId('palette-input')).toBeFocused();
    const paletteInputCount = () => page.evaluate(() => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.paletteInputs.length);
    await page.keyboard.insertText('a'); // the warm-up: not timed
    await page.waitForTimeout(500);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(300);
    const paletteMs: number[] = [];
    let paletteUnpainted = 0;
    const timePaletteInput = async (act: () => Promise<void>) => {
      const before = await paletteInputCount();
      await act();
      await expect.poll(paletteInputCount).toBe(before + 1);
      const t0 = await page.evaluate((i) => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.paletteInputs[i]!, before);
      const painted = await paintedAfter(t0, 'learn:palette:painted');
      if (painted === null) paletteUnpainted++;
      else paletteMs.push(Math.round(painted - t0));
    };
    for (const step of [...steps, ...extra.collection]) {
      for (const ch of step.chars) await timePaletteInput(() => page.keyboard.insertText(ch));
      for (let i = 0; i < step.chars.length; i++) await timePaletteInput(() => page.keyboard.press('Backspace'));
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toBeHidden();
    expect(paletteUnpainted, 'every palette input re-drew its rows (usePaintMark on the query)').toBe(0);
    expect(paletteMs.length, 'enough palette inputs for a p95').toBeGreaterThanOrEqual(20);

    // Scroll: the scroller is the table's own scroll view (the rows placed by the virtualizer, the header above it), 40 px every
    // frame for 150 frames.
    await watchRenders(page);
    const trace = await startTrace(page);
    const scroll = await page.evaluate(async () => {
      const target = document.querySelector<HTMLElement>('[data-testid="library-scroller"]')!;
      if (target.scrollHeight <= target.clientHeight + 1) throw new Error('the table does not scroll');
      const deltas: number[] = [];
      await new Promise<void>((done) => {
        let last = 0;
        let n = 0;
        const step = (t: number) => {
          if (last) deltas.push(t - last);
          last = t;
          target.scrollTop += 40;
          if (++n < 150) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      return { deltas: deltas.slice(2), scrolledTo: Math.round(target.scrollTop) };
    });
    const scrollTrace = await trace.stop();
    const scrollRenders = await renderCounts(page);
    expect(scroll.scrolledTo, 'the table scrolled').toBeGreaterThan(0);
    const frameMs = scroll.deltas.map(tenth);
    // 150 frames of 40 px: a row renders when it comes into the range, and twice (react-aria's drag and drop hooks set state
    // as they mount); the rows that stay in the range do not render again, which would be thousands of renders.
    expect(scrollRenders['LibraryRow'] ?? 0, 'rows rendered while scrolling: only the ones that came into the range').toBeLessThanOrEqual(2 * (scroll.scrolledTo / 28 + 20));

    // Sort: a press on a column header's sort button → the first frame with the re-sorted rows. The button's onClick sorts
    // (a button's click() runs it, unlike a row's), the settings write is optimistic.
    const sortToPaintMs: number[] = [];
    for (const col of SORT_COLUMNS) {
      const t0 = await page.evaluate((col) => {
        const t0 = performance.now();
        document.querySelector<HTMLElement>(`[data-testid="column-header"][data-col="${col}"] .th-sort`)!.click();
        return t0;
      }, col);
      const painted = await paintedAfter(t0);
      expect(painted, `sorting by ${col} re-drew the rows`).not.toBeNull();
      sortToPaintMs.push(Math.round(painted! - t0));
    }

    // The item panel: a press on a row → the first frame whose head names that row and has its info section. The table
    // selects on mousedown (one delegated handler on its body); a programmatic click() selects nothing. A folded panel
    // would draw nothing, and the Mac runner's 1024 px window folds it (240 + 520 + 320 = 1080): there it is shown on
    // demand as a user would, with ⌥⌘I (view.toggleInspector), before it is timed. Whether it is shown is kept with the
    // values and checked below.
    const forcedShown = (await page.getByTestId('shell').getAttribute('data-inspector')) !== 'shown';
    if (forcedShown) {
      await runMenuCommand(s.app, 'view.toggleInspector');
      await expect(page.getByTestId('shell'), 'the folded item panel shown on demand (view.toggleInspector)').toHaveAttribute('data-inspector', 'shown');
    }
    const panel = await page.getByTestId('shell').getAttribute('data-inspector');
    const inspectorToPaintMs: number[] = [];
    for (let i = 0; i < LIBRARY_RUNS; i++) {
      const ms = await page.evaluate(async (index) => {
        const head = () => document.querySelector('[data-testid="inspector-head"] h2')?.textContent ?? '';
        const candidates = [...document.querySelectorAll<HTMLElement>('[data-testid="item-row"]')].filter((r) => r.dataset['title'] && r.dataset['title'] !== head());
        const row = candidates[index % candidates.length]!;
        const title = row.dataset['title']!;
        const t0 = performance.now();
        row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        return new Promise<number>((resolve, reject) => {
          const check = (t: number) => {
            if (head() === title && document.querySelector('[data-testid="inspector"] [data-testid="info-section"]')) resolve(Math.max(0, t - t0));
            else if (performance.now() - t0 > 3000) reject(new Error(`the item panel never showed ${title}`));
            else requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        });
      }, i);
      inspectorToPaintMs.push(Math.round(ms));
    }

    // 정보와 본문 (M7c spec 13, P6): the same inputs with the PDF body searched too, each timed to the frame that paints the
    // metadata matches. Last, so the PDFs added for it change nothing timed above: 300 of them with body text whose Korean
    // words the seeded titles share (세포, 신호, 효소 …), so the body search finds rows. After each word the body's own
    // search goes out (200 ms after the last key) before the word is erased: its answer comes in among the timed erasures.
    const bodyDocs = 300;
    // Each build is one measure in the log (timed() keeps only the last one on the timeline).
    const indexBuilds = () => page.evaluate(() => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.measures.filter((m) => m.name === 'learn:search:index').length);
    const indexesBefore = await indexBuilds();
    await seedBodyText(s.app, { docs: bodyDocs, pages: 12, chars: 4000, seed: 42 });
    await expect.poll(() => shownTotal(page), { timeout: 30_000 }).toBe(organize.fixture.n + bodyDocs);
    await expect.poll(indexBuilds, { timeout: 15_000, message: 'the search index of the longer list was built at an idle moment' }).toBeGreaterThan(indexesBefore);
    await page.getByTestId('search-scope').click();
    await page.getByRole('menuitemradio', { name: '정보와 본문', exact: true }).click();
    const field = page.getByTestId('search-field').locator('input');
    await expect(field).toHaveAttribute('placeholder', '제목, 저자, 태그, 본문 검색');
    await runMenuCommand(s.app, 'library.find');
    await expect(field).toBeFocused();
    const bodyCalls = async () => (await ipcCalls(s.app))['search:body'] ?? 0;
    // The first body search reads the page text from disk: not timed. Its answer adds the body matches, a frame of its own.
    const warm = await bodyCalls();
    const paintsSince = (t0: number, name: string) =>
      page.evaluate(([t0, name]) => (window as unknown as { __learnPerfLog: PerfLog }).__learnPerfLog.marks.filter((m) => m.name === name && m.at > t0).length, [t0, name] as const);
    const warmFrom = await page.evaluate(() => performance.now());
    await page.keyboard.insertText('세포');
    await expect.poll(bodyCalls, { message: 'the warm-up query went to search:body' }).toBeGreaterThan(warm);
    await expect.poll(() => paintsSince(warmFrom, 'learn:table:painted'), { message: 'the metadata matches were drawn' }).toBeGreaterThanOrEqual(1);
    await expect.poll(() => paintsSince(warmFrom, 'learn:table:body-painted'), { message: 'the body matches (every PDF added has 세포) were drawn' }).toBeGreaterThanOrEqual(1);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(field).toHaveValue('');
    const fulltextMs: number[] = [];
    const inputsBefore = inputToPaintMs.length;
    const unpaintedBefore = unpainted;
    const answerFirstMetadata = answerFirst;
    const callsBefore = await bodyCalls();
    for (const step of [...steps, ...extra.tag]) {
      for (const ch of step.chars) await timeInput(() => page.keyboard.insertText(ch));
      const sent = await bodyCalls();
      await expect.poll(bodyCalls, { message: `the body was searched for ${step.chars.join('')}` }).toBeGreaterThan(sent);
      for (let i = 0; i < step.chars.length; i++) await timeInput(() => page.keyboard.press('Backspace'));
    }
    fulltextMs.push(...inputToPaintMs.splice(inputsBefore));
    const bodySearches = (await bodyCalls()) - callsBefore;
    const answerFirstFulltext = answerFirst - answerFirstMetadata;
    expect(unpainted - unpaintedBefore, 'every search input in 정보와 본문 re-drew the rows').toBe(0);
    expect(fulltextMs.length, 'enough inputs in 정보와 본문 for a p95').toBeGreaterThanOrEqual(20);

    const result = {
      items: listed.count,
      runs: LIBRARY_RUNS,
      budgetMs: LIBRARY_BUDGET_MS,
      linuxCiLimitMs: Object.fromEntries(Object.entries(LIBRARY_BUDGET_MS).map(([k, v]) => [k, 2 * v])),
      listIpcMs: { runs: listIpcMs, median: median(listIpcMs), m4BaselineMs: M4_LIST_IPC_MS, vsM4Ms: median(listIpcMs) - M4_LIST_IPC_MS },
      organizeFixture: { collections: organize.fixture.spec.collections, tags: organize.fixture.spec.tags, memberships: organize.fixture.spec.memberships, assignments: organize.fixture.spec.assignments, duplicateGroups: organize.fixture.spec.duplicateGroups },
      firstPaintMs: { runs: firstPaintMs, median: median(firstPaintMs) },
      inputToPaintMs: { answerPaintBeforeOwn: answerFirstMetadata, inputs: inputToPaintMs.length, groups: [...steps, ...extra.tag].map((x) => x.group), runs: inputToPaintMs, median: median(inputToPaintMs), p95: percentile(inputToPaintMs, 95) },
      inputToPaintFulltextMs: { scope: 'fulltext', bodyDocs, bodySearches, answerPaintBeforeOwn: answerFirstFulltext, inputs: fulltextMs.length, runs: fulltextMs, median: median(fulltextMs), p95: percentile(fulltextMs, 95) },
      searchMs: { runs: searchMs, p95: percentile(searchMs, 95) },
      searchTextsPayload,
      paletteInputToPaintMs: { inputs: paletteMs.length, runs: paletteMs, median: median(paletteMs), p95: percentile(paletteMs, 95) },
      scrollFrameMs: { frames: frameMs.length, p95: percentile(frameMs, 95), max: Math.max(...frameMs), scrolledPx: scroll.scrolledTo, rowRenders: scrollRenders['LibraryRow'] ?? 0, trace: scrollTrace },
      sortToPaintMs: { columns: SORT_COLUMNS, runs: sortToPaintMs, median: median(sortToPaintMs), max: Math.max(...sortToPaintMs) },
      inspectorToPaintMs: { panel, forcedShown, runs: inspectorToPaintMs, median: median(inspectorToPaintMs), max: Math.max(...inspectorToPaintMs) },
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    if (median(listIpcMs) > M4_LIST_IPC_MS) testInfo.annotations.push({ type: 'list IPC above the M4 record', description: `${median(listIpcMs)} ms against ${M4_LIST_IPC_MS} ms` });
    writeJson('library-perf.json', result, 'M4 library of 10,000 items: list, first rows, quick search, search payload, palette, scroll, sort, item panel (spec 9, M5 12), over the organise fixture');
    console.log(
      '[measure] library',
      JSON.stringify({
        list: result.listIpcMs.median, firstPaint: result.firstPaintMs.median, inputP95: result.inputToPaintMs.p95, inputFulltextP95: result.inputToPaintFulltextMs.p95, answerPaintBeforeOwn: result.inputToPaintFulltextMs.answerPaintBeforeOwn, searchP95: result.searchMs.p95,
        paletteP95: result.paletteInputToPaintMs.p95, textsBytes: result.searchTextsPayload.bytes,
        scrollP95: result.scrollFrameMs.p95, sort: result.sortToPaintMs.median, inspector: result.inspectorToPaintMs.median,
      }),
    );
    // The item panel's timing is the panel's only while it is on screen (written above either way, then checked).
    expect.soft(panel, 'the item panel was shown while it was timed (data-inspector on the shell)').toBe('shown');
    // spec 1 cond. 2 and 9: Linux CI fails beyond twice each budget (all checked, then the test fails); Mac values are reported.
    if (linuxCi) {
      const gate = (value: number, budget: number, what: string) =>
        expect.soft(value, `${what}: ${value} ms against the Linux CI limit ${2 * budget} ms (spec 9 budget ${budget} ms)`).toBeLessThanOrEqual(2 * budget);
      gate(result.listIpcMs.median, LIBRARY_BUDGET_MS.listIpc, 'library.list of 10,000 items, median');
      gate(result.firstPaintMs.median, LIBRARY_BUDGET_MS.firstPaint, 'list arrived → first rows painted, median');
      gate(result.inputToPaintMs.p95, LIBRARY_BUDGET_MS.inputToPaintP95, 'search input → rows painted, p95');
      gate(result.inputToPaintFulltextMs.p95, LIBRARY_BUDGET_MS.inputToPaintP95, 'search input in 정보와 본문 → metadata rows painted, p95');
      gate(result.paletteInputToPaintMs.p95, LIBRARY_BUDGET_MS.paletteInputToPaintP95, 'palette input → rows painted, p95');
      gate(result.searchMs.p95, LIBRARY_BUDGET_MS.searchP95, 'metadata search, p95');
      gate(result.scrollFrameMs.p95, LIBRARY_BUDGET_MS.scrollFrameP95, 'scroll frame interval, p95');
      gate(result.sortToPaintMs.median, LIBRARY_BUDGET_MS.sortToPaint, 'sort column change → rows painted, median');
      gate(result.inspectorToPaintMs.median, LIBRARY_BUDGET_MS.inspectorToPaint, 'row selected → item panel painted, median');
    }
  } finally {
    await s.app.close();
  }
});

// ---- T1b spec 16: the palette's session group (10,000 sessions) and the `@` picker (10,000 items) ----

const T1B_SAMPLES = 24;
/** Four-digit numbers over 2025, so no item's year matches them: each is in one title only. Spread over the range, the same in every run. */
const NUMBERS = Array.from({ length: T1B_SAMPLES }, (_, i) => String(3000 + ((i * 2791 + 17) % 7000)));

type LastStep = Partial<Record<'sessionsSearch', number>>;
const lastStep = (app: Parameters<typeof tutorProcesses>[0]): Promise<LastStep> => app.evaluate(() => ({ ...((globalThis as { __learnLastMs?: LastStep }).__learnLastMs ?? {}) }));

/**
 * From the input event that sets the query (its timeStamp, in the page) to the first frame in which the first row of `rows` holds `query`; then the
 * input itself. The list is empty or of other rows before it, so the frame that holds the query is the answer's.
 */
async function inputToRows(page: Page, o: { field: string; rows: string; query: string }): Promise<number> {
  await page.evaluate(({ field, rows, query }) => {
    const w = window as unknown as { __inputRows: Promise<number> };
    w.__inputRows = new Promise<number>((resolve) => {
      let at = 0;
      addEventListener('input', (e) => void ((e.target as HTMLElement | null)?.closest(`[data-testid="${field}"]`) !== null && (at = e.timeStamp)), { capture: true, once: true });
      const look = () => {
        const first = document.querySelector(rows);
        if (at !== 0 && first !== null && (first.textContent ?? '').includes(query)) resolve(performance.now() - at);
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  }, o);
  await page.keyboard.insertText(o.query);
  return page.evaluate(() => (window as unknown as { __inputRows: Promise<number> }).__inputRows);
}

test('the palette\'s session group over 10,000 sessions: input → the group drawn, and sessions:search in main', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const { app, page } = s;
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [home] = await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    const t0 = Date.now();
    const questions = Array.from({ length: 10_000 }, (_, i) => `질문 ${i + 1} 세포 신호 경로`);
    await seedSessions(app, { itemId: home!.id, sessions: 10_000, messagesPerSession: 2, citationsPerAnswer: 0, questions });
    const seedMs = Date.now() - t0;
    await runMenuCommand(app, 'app.palette');
    const input = page.getByTestId('palette-input');
    await expect(input).toBeFocused();
    const rows = '[data-testid="palette-session"]';
    const clear = async () => {
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Delete');
      await expect(page.locator(rows), 'the group is gone with the query').toHaveCount(0);
    };
    // The first is the warm-up: the statement, the code paths and the glyphs are cold in it.
    await inputToRows(page, { field: 'palette-input', rows: `${rows}`, query: '질문' });
    await clear();
    const paint: number[] = [];
    const main: number[] = [];
    for (const n of NUMBERS) {
      await app.evaluate(() => void delete (globalThis as unknown as { __learnLastMs: LastStep }).__learnLastMs?.sessionsSearch);
      paint.push(await inputToRows(page, { field: 'palette-input', rows, query: n }));
      await expect.poll(async () => (await lastStep(app)).sessionsSearch !== undefined, { message: '__learnLastMs.sessionsSearch' }).toBe(true);
      main.push((await lastStep(app)).sessionsSearch!);
      await expect(page.locator(rows), 'the one session that holds the number').toHaveCount(1);
      await clear();
    }
    const values = { sessionsPaintP95: percentile(paint, 95), sessionsSearchMainP95: percentile(main, 95) };
    writeJson('palette-sessions-perf.json', {
      budgetMs: T1B_PALETTE_BUDGET_MS, values, sessions: 10_000, seedMs,
      paintMs: { median: median(paint), p95: percentile(paint, 95), max: Math.max(...paint), samples: paint.length },
      sessionsSearchMainMs: { median: median(main), p95: percentile(main, 95), max: Math.max(...main), samples: main.length },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: ⌘K over 10,000 sessions — the query set → the session group drawn, and sessions:search in main');
    console.log('[measure] palette sessions', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bPaletteLimits({ ...values, pickerPaintP95: 0 }).filter((l) => !/picker/.test(l.what)))).toEqual([]);
  } finally {
    await app.close();
  }
});

test('the @ picker over 10,000 items: input → the list drawn', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  const { app, page } = s;
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [home] = await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    await seedLibrary(app, { count: 10_000, from: home! });
    await expect.poll(async () => Number(/^(\d+)개$/.exec((await page.getByTestId('toolbar-count').textContent()) ?? '')?.[1] ?? 0), { timeout: 60_000 }).toBeGreaterThanOrEqual(10_000);
    expect(await page.evaluate(() => window.learn.tutor.consent({ grant: true }))).toMatchObject({ ok: true });
    const report = await page.evaluate(() => window.learn.tutor.agents({ mode: 'cached' }));
    if (!report.ok) throw new Error(`tutor.agents: ${report.code}`);
    expect(await page.evaluate(() => window.learn.tutor.chooseAgent({ agent: 'fake' }))).toMatchObject({ ok: true });
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    const composer = page.getByTestId('tutor-input');
    await expect(composer).toBeVisible();
    await composer.focus();
    await page.keyboard.insertText('@');
    const options = '[data-testid="material-option"]';
    await expect(page.getByTestId('material-picker'), 'the picker is open').toBeVisible();
    const clear = async (query: string) => {
      for (let i = 0; i < query.length; i++) await page.keyboard.press('Backspace');
      await expect.poll(() => page.locator(options).first().textContent().then((t) => (t ?? '').includes(query))).toBe(false);
    };
    // The first is the warm-up: the ranking's first run over the 10,000 titles and the rows' first draw.
    await inputToRows(page, { field: 'tutor-input', rows: options, query: NUMBERS[0]! });
    await clear(NUMBERS[0]!);
    const paint: number[] = [];
    for (const n of NUMBERS) {
      paint.push(await inputToRows(page, { field: 'tutor-input', rows: options, query: n }));
      await clear(n);
    }
    const values = { pickerPaintP95: percentile(paint, 95) };
    writeJson('picker-perf.json', {
      budgetMs: T1B_PALETTE_BUDGET_MS, values, items: 10_000,
      paintMs: { median: median(paint), p95: percentile(paint, 95), max: Math.max(...paint), samples: paint.length },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: the @ picker over 10,000 items — the query typed → its list drawn');
    console.log('[measure] picker', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bPaletteLimits({ sessionsPaintP95: 0, sessionsSearchMainP95: 0, ...values }).filter((l) => /picker/.test(l.what)))).toEqual([]);
  } finally {
    await app.close();
  }
});
