// @demo — a 3–4 minute screen recording of M9a, the notes on the PDF and the video (spec 20.5, "데모"): the paper opened; H over a dragged selection
// highlights it and the pop-over takes a note; the pen draws an arrow and the eraser takes its head; ⌘Z and ⇧⌘Z move through it; a rotation and a
// zoom leave the drawing on its words; the 필기 칸 filtered by colour and pressed; the lecture's ⇧⌘M memo; a still-frame card drawn on with the
// pen; the window made smaller with the card's arrow in place; a memo dot pressed; a real SIGKILL and a new launch, everything as it was; the
// library's body search finding the note; the notes exported — with a chapter list (m9a-demo.chapters.raw.txt / .json; the trimmed video's own
// list comes from finish-demo.sh), a caption per chapter on screen (합니다체), and the chapters embedded in the video afterwards
// (scripts/finish-demo.sh on the server, scripts/record-demo-linux.sh on Linux). Elsewhere (Linux CI) the same script runs at 1/10 pace,
// unrecorded. The app runs as a test build (LEARN_E2E) and reads PDF bodies as it does for a user (LEARN_TEXT_EXTRACTION=run); no agent is
// involved. The M7a, M7b, M7c, T1a, T1b, M8a and M8b demos stay in git history (the T1b one: the tutor with several materials). Each
// chapter's caption gets its reading time; this demo is measured on Linux at full pace (`demoSeconds` of the chapters JSON; the raw file is
// always 300 s).
//
// Honest, readable, polished, safe (as the T1a demo's fix rounds left it):
// - Every synthetic step is said: a drop from Finder is reproduced by the test tool (the captions say so, and a lasting tag is on screen
//   while it is). The consent to the tutor and the fake agent's choice are given before the recording (the chapter that turns the panel says so).
//   The chapter line keeps the notes.
// - Real-looking content (demo-media.ts) in a readable library folder; the lecture is the 60-second fixture under a readable name (its video and its recording), its
//   subtitle file and the MP3 are the fixtures written for this repository. Every state stays up long enough to read: a key whose result is the point keeps
//   2.5 s on the result after its pill has gone (afterKey); a caption stays as long as it takes to read. The pointer glides to what it
//   clicks, rests on it, and parks clear of the pill, the caption and the toasts.
// - On macOS one pointer: the system cursor moves (posted CGEvents, on a 120 Hz schedule), and the overlay draws only
//   a ring while a button is down (critique mac1 M1); with synthetic input (Linux) the overlay's disc is the pointer.
//   The app is a copy named Learn; the Dock is hidden; a neutral built-in desktop picture is behind it. Every Apple Event
//   may take 5 s at most, and a core shortcut that times out runs from its menu item instead (round 3 m2). The reader's own keys are
//   single letters of the renderer's keymap (no menu item): they go to the page as keys on both platforms.
// - The recording starts 1.5 s before the demo (screencapture warms up on a frozen frame, mac1 m2), runs
//   RECORD_SECONDS and is trimmed to the demo afterwards, with the start offset (negative: the pre-roll) measured here.
//
// Display spike (Task 13): before launching, the demo switches the main screen to the best mode displayplacer lists
// (display.ts) and puts it back afterwards; env.json records displayModes and displaySwitch. That, the Dock and the
// desktop picture change only on a CI runner (HOST_CHANGES, final review m9).
//
// scripts/record-demo-linux.sh records it on Linux too: LEARN_DEMO_PACE=1 (full pace), LEARN_DEMO_SCALE=2
// (--force-device-scale-factor) and LEARN_DEMO_GRAB=<w>x<h>+<x>,<y> (ffmpeg x11grab of exactly the window).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { acceleratorLabel } from '../../packages/domain/src/accelerator';
import { commandById, type CommandId } from '../../packages/domain/src/commands';
import { motion } from '../../apps/desktop/src/renderer/src/design/tokens';
import {
  NativeInputNotPermitted, ROOT, bringAppToFront, hardKill, importFiles, launch, libraryTab, mainWindow, nativeKeyCode, nativeKeystroke, osascriptLimits, rowByTitle, runMenuCommand,
  stubSaveDialog, stubShell, textExtraction, textIdle, videoReady, waitImportIdle,
  type KeyModifier, type LaunchOptions, type Session,
} from '../e2e/helpers';
import { annotationRows, annotationSaves, annotationSnapshot, waitSaved } from '../e2e/annotation-helpers';
import { IS_MAC, outFile, record, startRecording, startScreencast, startX11Recording, type Recording, type StoppableRecording } from './capture';
import { savedDisplayModes, switchDisplayForDemo, type DisplaySwitch } from './display-mac';
import { captionBottom, parkSpot as parkAt } from './demo-geometry';
import { pressAndDrag } from './demo-drag';
import { pressKey } from './demo-keys';
import { OSASCRIPT_MS, glideCursor, hideDock, neutralDesktop, renamedElectron, warpTo } from './demo-mac';
import { PDF_FOOTER, READ_TITLE, writeDemoMedia } from './demo-media';
import { RecordingLost, exitedEarly, lossOf, recordingLoss, type RecordingEnd } from './demo-loss';
import { mergeEnv } from './env';

/** The lecture video, imported before the recording (with its Korean subtitle file): the 60-second fixture under a readable name. */
const LECTURE_TITLE = '세포막과 물질 수송 강의';
/** The fixtures it copies from (fixtures/generated, made by `pnpm fixtures`): the video and its Korean SRT. */
const LECTURE_FILES = { video: 'lecture-60s.mp4', ko: 'lecture-60s.ko.srt' } as const;

const PACE = IS_MAC || process.env['LEARN_DEMO_PACE'] === '1' ? 1 : 0.1;
/**
 * The macOS recording's fixed length (screencapture -V): longer than any plausible demo (Linux at full pace 187 s with
 * the M5 chapters, 223 s with the T1b ones; macOS adds System Events, about 197 s, and 1.5 times that is kept), then trimmed on the server
 * to the demo plus 3 s (scripts/finish-demo.sh, from chapters.json `demoSeconds` and `offset`). A demo that still
 * outran it fails at the end, after its files are written.
 */
const RECORD_SECONDS = 300;
/**
 * The recording starts this long before the demo: its first frames show the painted first screen (mac1 m2).
 * screencapture warmed up on frozen frames for about 1.1 s on the runner: 2.5 s there (Mac risk 2).
 */
/**
 * Before chapter 1. On macOS screencapture shows nothing moving for its first seconds (Mac run 3, critique m2: the file
 * stood still to 3.42 s although the page had started the caption at about 1.6 s), so chapter 1 starts after that;
 * scripts/finish-demo.sh cuts the still head back to 0.5 s and moves the chapters with it.
 */
const PRE_ROLL_MS = IS_MAC ? 4500 : 1500;
/** One PDF printed by Chromium may take this long; then the rest are fixture copies (re-review Important 1). */
const PRINT_MS = 20_000;
/** The overlay's pill: shown 1.9 s (DemoOverlay PILL_MS), then an exit of 0.75 × --duration-base. */
const PILL_GONE_MS = 1900 + Math.round(motion.base * 0.75);
const SCALE = !IS_MAC && /^[1-4]$/.test(process.env['LEARN_DEMO_SCALE'] ?? '') ? Number(process.env['LEARN_DEMO_SCALE']) : 1;
const GRAB = (() => {
  const m = IS_MAC ? null : /^(\d+)x(\d+)\+(\d+),(\d+)$/.exec(process.env['LEARN_DEMO_GRAB'] ?? '');
  return m ? { width: Number(m[1]), height: Number(m[2]), x: Number(m[3]), y: Number(m[4]) } : null;
})();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * One way to take the recording. Mac run 39779536146 lost it: screencapture exited 8 s in, at 1600 × 900 ("capture
 * error"), while the same image recorded 280 s in that mode before (run 39729419115) and 10 s at 1024 × 768 later the
 * same run. So a lost recording stops the attempt at its next step and the demo runs again: once in the same mode,
 * then in the runner's own mode, and last through the main window's CDP screencast, which needs nothing installed
 * (its frames are encoded on the server by scripts/evidence.sh); each only while the demo's budget holds a full run.
 */
interface DemoPlan {
  display: 'switch' | 'native';
  capture: 'screencapture' | 'screencast';
  why: string;
}
/**
 * The display mode, the Dock and the desktop picture are the machine's own settings: the demo changes them only on a
 * throwaway CI runner, as baseline.evidence.ts touches the real home only there (final review m9). On a developer's Mac
 * it records over what is there; the app copy named Learn lives in the run's own folder and is made anywhere.
 */
const HOST_CHANGES = IS_MAC && Boolean(process.env['CI']);
const NOT_CI = 'not a CI runner: the display mode, the Dock and the desktop picture stay as they are';
const PLANS: readonly DemoPlan[] = IS_MAC
  ? [
      { display: 'switch', capture: 'screencapture', why: 'the first attempt' },
      { display: 'switch', capture: 'screencapture', why: 'once more in the same display mode after a lost recording' },
      { display: 'native', capture: 'screencapture', why: "in the runner's own display mode after two lost recordings" },
      { display: 'native', capture: 'screencast', why: 'the main window only (CDP screencast) after three lost recordings' },
    ]
  : [{ display: 'switch', capture: 'screencapture', why: 'the only attempt' }];
/**
 * The demo's whole budget, attempts included. The `all` evidence step (playwright.evidence.config.ts globalTimeout
 * 1620 s, step limit 28 min), recomputed for M5 from the last Mac time of each suite (run ids in the commit message):
 * - typically 805 s: the rest of the suite 499 s (baseline and mockups 34 s, shell and spikes 207 s, library 57 s,
 *   perf and organise perf 117 s, organize 84 s), the demo 297 s (M4's, until M5's own run), Playwright's own 9 s;
 * - at worst 1548 s: the rest with a 1.25 runner margin (624 s), plus 64.5 s for the opaque retakes and JXA lookups at
 *   their limits, 45 s for the open panel's bounded waits, 120 s for the organize suite's System Events and captures at
 *   their 15 s limits, the demo at its own limit (580 + 60 s), the afterAll's restores after a timeout (45 s) and
 *   Playwright's 9 s. That leaves 72 s to the globalTimeout.
 * For M5 the budget is one full attempt and a retry of an attempt that ended early (FULL_ATTEMPT_MS + 240 s): when the
 * worst case outgrows the evidence step, the step's limit is raised rather than the budget cut (the runner's minutes
 * are free). The longer Mac pre-roll and the wait for the drop toast fall inside the demo's own budget.
 */
const DEMO_BUDGET_MS = 580_000;
/** One full attempt: set-up, the fixed-length recording, teardown: RECORD_SECONDS and 40 s. */
const FULL_ATTEMPT_MS = (RECORD_SECONDS + 40) * 1000;
/** Set when this attempt's recording ended early (screencapture exited before RECORD_SECONDS). */
let lostRecording: string | null = null;
const stopIfLost = () => {
  if (lostRecording) throw new RecordingLost(lostRecording);
};
/** Time to look at a settled state (not a wait for one: those are expect / waitFor). A lost recording stops here. */
const pause = async (ms: number) => {
  await sleep(ms * PACE);
  stopIfLost();
};

/**
 * What the demo changed on the runner (display mode, Dock, desktop picture) and the app it launched: each undone once,
 * in reverse order, each on its own (one that fails or hangs past RESTORE_MS does not skip the next; re-review m3). The
 * attempt's `finally` runs them, and the file's afterAll runs any left: a test timeout abandons the attempt before its
 * `finally` (re-review m2), and the shell captures after the demo need the runner's own 1024 × 768 mode.
 */
const pendingRestores: Array<{ what: string; run: () => Promise<unknown> }> = [];
const RESTORE_MS = 10_000;
/** The afterAll's own limit: the four restores at their limit, and a margin. */
const RESTORE_HOOK_MS = 45_000;
const onRestore = (what: string, run: () => Promise<unknown>) => void pendingRestores.push({ what, run });
const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([work, sleep(ms).then(() => Promise.reject(new Error(`${what}: no answer within ${ms / 1000} s`)))]);
/** Restore runs one at a time: an afterAll that starts while an abandoned attempt's `finally` restores waits for it. */
let restoring: Promise<void> = Promise.resolve();
function runRestores(notes: string[]): Promise<void> {
  const run = restoring.then(async () => {
    for (let r = pendingRestores.pop(); r; r = pendingRestores.pop()) {
      await within(r.run(), RESTORE_MS, `restoring ${r.what}`).catch((e: unknown) => notes.push(`restoring ${r!.what} failed: ${errorText(e)}`));
    }
  });
  restoring = run.catch(() => {});
  return run;
}
/**
 * Set once the file's afterAll has begun. A test that Playwright has failed (an unhandled rejection, a timeout) keeps running
 * in the background: when its attempt then ends it must not start the next one, which would switch the display again with
 * nothing left to put it back (Mac all 41387123318: every suite after the demo ran at 1600 × 900).
 */
let testEnded = false;
test.afterAll(async () => {
  testEnded = true;
  test.setTimeout(RESTORE_HOOK_MS);
  const notes: string[] = [];
  if (pendingRestores.length > 0) notes.push(`${pendingRestores.length} restores left by an attempt that did not finish (a test timeout)`);
  await runRestores(notes);
  if (notes.length > 0) console.warn(`[demo] ${notes.join('; ')}`);
});
/** A recording's stop (or its end) may take this long; then it counts as having left no file. */
const STOP_MS = 30_000;
/**
 * T13R2-m2: after a key whose result is the point (open, close, fold, theme, ⌘O, ⌘1, ⌘K), the result stays on screen
 * 2.5 s once its pill has gone, counted from when the key went out. Stops inside a typed sequence (the 초성 letters,
 * consecutive F6 stops) may be read together with their pill.
 */
const afterKey = (pressedAt: number, result = 2500) => sleep(Math.max(0, pressedAt + (PILL_GONE_MS + result) * PACE - Date.now()));
/** T13R2-m3: a caption stays as long as it takes to read at 12 characters a second: 3.5 s at least, 9 s at most. */
const captionMs = (text: string) => Math.min(9000, Math.max(3500, Math.round((text.length / 12) * 1000)));
/** A shortcut as this platform's menus write it (⌘O on macOS, Ctrl+O elsewhere). */
const key = (accelerator: string) => acceleratorLabel(accelerator, process.platform);
const errorText = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message.split('\n')[0]}` : String(e));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * The demo's library folder, a path a viewer can read (the settings window shows it): on a CI runner (ephemeral)
 * ~/Learn 라이브러리, never on a developer's machine, where it lives under the temp folder. Never an existing folder.
 */
function libraryFolder(work: string): string {
  return readableFolder(work, 'Learn 라이브러리');
}

/** A folder of the demo that a sheet shows: under the CI home (shown as ~/…) when that name is free there, else under `work`. */
function readableFolder(work: string, name: string): string {
  const home = path.join(os.homedir(), name);
  return process.env['CI'] && !fs.existsSync(home) ? home : path.join(work, name);
}

/**
 * Work done in a hidden window of the launched app, at most PRINT_MS: work that takes longer throws, and its hidden window is
 * destroyed from here (every window this made is kept in a list for that); work that fails destroys its own.
 */
async function inHiddenWindow(app: ElectronApplication, work: Promise<string>, what: string): Promise<Buffer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took over ${PRINT_MS / 1000} s`)), PRINT_MS);
  });
  try {
    return Buffer.from(await Promise.race([work, limit]), 'base64');
  } catch (e) {
    void work.catch(() => {}); // it may still settle after the limit
    await app
      .evaluate(() => {
        for (const w of (globalThis as { __learnDemoPrints?: Electron.BrowserWindow[] }).__learnDemoPrints ?? []) if (!w.isDestroyed()) w.destroy();
      })
      .catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Prints an HTML file to PDF in the launched app: a hidden window loads it, waits for its fonts, and Chromium prints it
 * with the page's own size and margins and a page-number footer. Chromium subsets the font (T13R2-n1).
 */
const printPdfWith = (app: ElectronApplication) => (htmlFile: string): Promise<Buffer> =>
  inHiddenWindow(
    app,
    app.evaluate(
      async ({ BrowserWindow }, { file, footer }) => {
        const g = globalThis as { __learnDemoPrints?: Electron.BrowserWindow[] };
        const w = new BrowserWindow({ show: false, width: 820, height: 1160, webPreferences: { sandbox: true } });
        (g.__learnDemoPrints ??= []).push(w);
        try {
          await w.loadFile(file);
          await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)', true);
          const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer });
          return Buffer.from(pdf).toString('base64');
        } finally {
          if (!w.isDestroyed()) w.destroy();
        }
      },
      { file: htmlFile, footer: PDF_FOOTER },
    ),
    'printing',
  );


type WindowKind = 'main' | 'settings';
/**
 * How the demo moves the pointer. synthetic: Playwright's mouse, drawn by the overlay as a disc that follows it (Linux;
 * macOS when the system cursor cannot be moved at all). system: macOS, the system cursor through posted CGEvents; the
 * overlay draws only a ring while a button is down, the arrow is the one pointer (T13-M8 a, mac1 M1). warp: macOS when
 * posting is refused: the system cursor is warped along the same path (T13-M8 b), the overlay as for system;
 * Playwright's mouse still gives the hover.
 */
type CursorMode = 'synthetic' | 'system' | 'warp';
/** What the overlay draws for a cursor mode (DemoOverlay PointerMode). */
const overlayMode = (mode: CursorMode) => (mode === 'synthetic' ? 'follow' : 'clicks');

async function demoAttempt(plan: DemoPlan, history: readonly string[]): Promise<{ lost: string | null }> {
  if (testEnded) throw new Error('the demo test has already ended (failed or timed out): no further attempt is started');
  lostRecording = null;
  const work = path.join(os.tmpdir(), 'learn-demo');
  fs.mkdirSync(work, { recursive: true });
  const libraryDir = libraryFolder(work);
  // A local folder left by an interrupted run would start the demo with its items (CI's home folder is never reused).
  if (libraryDir.startsWith(work)) fs.rmSync(libraryDir, { recursive: true, force: true });
  const userData = fs.mkdtempSync(path.join(work, 'userdata-'));
  const materialDir = path.join(work, '자료');
  const lectureDir = path.join(work, '강의');
  const backups = readableFolder(work, 'Learn 백업');
  const exportDir = readableFolder(work, '내보낸 필기');
  const restores = readableFolder(work, '복원 위치');
  // Folders under `work` may be left by an interrupted run; the CI home's are never reused.
  for (const dir of [backups, restores, exportDir]) if (dir.startsWith(work)) fs.rmSync(dir, { recursive: true, force: true });
  const notes: string[] = [];
  const input = { native: 0, menu: 0 };
  const chapters: Array<{ at: number; ms: number; title: string }> = [];
  /** An overlay element (caption, tag, parked pointer) found over the sidebar's labels, launcher or tag chips (round 2 minors 2–4). */
  const overlayClashes: string[] = [];
  let s: Session | null = null;
  let rec: Recording | null = null;
  /** x11grab recordings end when told; macOS screencapture after RECORD_SECONDS. */
  let stopRec: StoppableRecording['stop'] | null = null;
  let started = Date.now();
  let recordingExitMs: number | null = null;
  /** Linux x11grab: when ffmpeg had opened the screen (macOS: derived from screencapture's exit). */
  let recordingStartMs: number | null = null;
  let demoSeconds = 0;
  /** The demo's last chapter has ended: the recording's remaining seconds are only its tail. */
  let demoEnded = false;
  /** Why this attempt's recording is lost (demo-loss.ts), set in the `finally`. */
  let loss: string | null = null;
  let screen: unknown = null;
  // Widened on purpose: glide() changes it from inside a closure, where narrowing cannot see.
  let cursor = (IS_MAC ? 'system' : 'synthetic') as CursorMode;
  const osascriptBefore = osascriptLimits.timeoutMs;
  if (IS_MAC) osascriptLimits.timeoutMs = OSASCRIPT_MS; // T13R2-m7: a stuck Apple Event may freeze the picture 5 s at most
  /** A macOS-only step: any failure is a note, then `recover` puts a known state back (review minor 2). */
  const macStep = async (what: string, run: () => Promise<void>, recover: () => Promise<void> = async () => {}) => {
    try {
      await run();
    } catch (e) {
      notes.push(`${what}: ${errorText(e)}`);
      await recover().catch((e2: unknown) => notes.push(`${what}: recovering failed: ${errorText(e2)}`));
    }
  };

  const display: { result: DisplaySwitch; restore(): Promise<void> } =
    plan.display === 'switch' && (HOST_CHANGES || !IS_MAC)
      ? await switchDisplayForDemo()
      : { result: { status: 'skipped', reason: IS_MAC && !HOST_CHANGES ? NOT_CI : plan.why }, restore: async () => {} };
  onRestore('the display mode', () => display.restore());
  let launchOptions: LaunchOptions = {
    // The body index runs as it does for a user (E2E otherwise holds it until a test lets it go).
    env: { LEARN_DEMO_OVERLAY: '1', LEARN_TEXT_EXTRACTION: 'run' },
    // The page follows the theme pref through nativeTheme, as on a user's Mac (no light emulation; Task 8 M1).
    colorScheme: null,
    ...(SCALE !== 1 ? { args: [`--force-device-scale-factor=${SCALE}`] } : {}),
  };
  if (IS_MAC) {
    if (HOST_CHANGES) {
      await macStep('Dock autohide', async () => {
        onRestore('the Dock', await hideDock());
      });
      await macStep('a neutral desktop picture (the runner\'s own stays)', async () => {
        const desktop = await neutralDesktop();
        onRestore('the desktop picture', async () => notes.push(...(await desktop.restore())));
        notes.push(...desktop.notes);
      });
    } else notes.push(NOT_CI);
    await macStep('the app copy named Learn (the plain Electron binary runs instead)', async () => {
      const executablePath = await renamedElectron(path.join(work, 'app'));
      launchOptions = { ...launchOptions, executablePath, args: [path.join(ROOT, 'apps/desktop')] };
    });
  }

  try {
    s = await launch(libraryDir, userData, launchOptions);
    let app = s.app;
    onRestore('the app (closing it)', () => app.close().catch(() => {}));
    let page = s.page;
    // The study material, printed by Chromium in the launched app before anything is recorded; if printing fails or
    // takes too long, fixture copies under the same names (a note says so; the demo stays the same).
    const media = await writeDemoMedia(materialDir, printPdfWith(app), (text) => notes.push(text));
    // The screen as Electron reads it now (after a display switch: the re-read the spike asks for).
    screen = await app.evaluate(({ BrowserWindow, screen }) => {
      const d = screen.getPrimaryDisplay();
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=main'));
      return { display: { bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor }, window: w?.getBounds() ?? null, content: w?.getContentBounds() ?? null };
    });
    const shownDisplay = (screen as { display: { bounds: { x: number; y: number; width: number; height: number } } }).display;
    display.result.electron = shownDisplay;
    if (display.result.status === 'switched') {
      const d = shownDisplay.bounds;
      const to = display.result.to!;
      // displayplacer said yes; the screen the app got is what counts.
      if (d.width !== to.width || d.height !== to.height) {
        const from = display.result.from;
        display.result.status = from && d.width === from.width && d.height === from.height ? 'unavailable' : 'switched';
        display.result.reason = `Electron reads ${d.width}×${d.height} after asking for ${to.width}×${to.height}`;
      }
    }
    if (GRAB) {
      // The recorded region must be the window itself, at @SCALE: no 1 px shrink, no strip of the X root around it.
      const want = { x: GRAB.x / SCALE, y: GRAB.y / SCALE, width: GRAB.width / SCALE, height: GRAB.height / SCALE };
      expect((screen as { window: unknown }).window, 'the window fills the recorded region').toEqual(want);
      expect((screen as { content: unknown }).content, 'the page fills the window (frameless)').toEqual(want);
    }

    // ---- input helpers -------------------------------------------------------------------------------------------
    const settingsPages: Page[] = [];
    /** Screen origin of a window's page (content bounds: CSS px = points at zoom 1). */
    const originOf = (kind: WindowKind) =>
      app.evaluate(({ BrowserWindow }, kind) => {
        const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.webContents.getURL().includes(`window=${kind}`));
        if (!w) throw new Error(`no ${kind} window`);
        return w.getContentBounds();
      }, kind);
    const pointerEvent = (p: Page, detail: { hidden?: boolean; mode?: 'follow' | 'clicks' }) =>
      p.isClosed() ? Promise.resolve() : p.evaluate((detail) => dispatchEvent(new CustomEvent('learn:demo-pointer', { detail })), detail).catch(() => {});
    const drawnCursor = (p: Page, shown: boolean) => pointerEvent(p, { hidden: !shown });
    /** Tells a window's overlay what to draw for the current cursor mode (a disc that follows, or click rings only). */
    const drawFor = (p: Page) => pointerEvent(p, { mode: overlayMode(cursor) });
    /** The cursor mode changed: every window's overlay follows. */
    const switchCursor = async (next: CursorMode) => {
      cursor = next;
      for (const p of [page, ...settingsPages]) await drawFor(p);
    };
    /**
     * One pointer across windows: the window the pointer is in draws it, the one it left does not (each window's overlay
     * keeps its last position, so it would show a second cursor there). 'elsewhere': another app's window (Finder).
     */
    let pointerIn: WindowKind | 'elsewhere' = 'main';
    const pageOf = (kind: WindowKind | 'elsewhere') => (kind === 'main' ? page : kind === 'settings' ? settingsPages.at(-1) : undefined);
    const pointerTo = async (kind: WindowKind | 'elsewhere') => {
      if (kind === pointerIn) return;
      const left = pageOf(pointerIn);
      if (left) await drawnCursor(left, false);
      const entered = pageOf(kind);
      if (entered) await drawnCursor(entered, true);
      pointerIn = kind;
    };
    /** Where Playwright's mouse is in each page (it moves only when told): the start of the next synthetic glide. */
    const mouseAt = new Map<Page, { x: number; y: number }>();
    /**
     * Moves the pointer to (x, y) of a window's page, as the current cursor mode does it: about 420 ms along an eased
     * path (T13R2-m4), Playwright's mouse step by step, or the system cursor in one osascript call.
     */
    const glide = async (p: Page, kind: WindowKind, x: number, y: number) => {
      await pointerTo(kind);
      /** Playwright's mouse along the same eased path, step by step (the drawn cursor's, and a held drag's own moves). */
      const stepped = async () => {
        const from = mouseAt.get(p) ?? { x, y }; // a window's first glide starts where it is going
        const steps = 20;
        for (let i = 1; i <= steps; i++) {
          const t = ease(i / steps);
          await p.mouse.move(from.x + (x - from.x) * t, from.y + (y - from.y) * t);
          await pause(21);
        }
        mouseAt.set(p, { x, y });
      };
      if (cursor !== 'synthetic') {
        const o = await originOf(kind);
        const to = { x: o.x + x, y: o.y + y };
        const once = () => glideCursor(to, { warpOnly: cursor === 'warp' });
        // A glide that throws (a stuck Apple Event) is tried once more before the mode changes (round 3 m2).
        const moved = once()
          .catch(async (e: unknown) => {
            notes.push(`moving the system cursor failed (${errorText(e)}): tried once more`);
            return once();
          })
          .catch((e: unknown) => {
            notes.push(`moving the system cursor failed again (${errorText(e)}): the drawn cursor only`);
            return { moved: false, warped: false };
          });
        const r = await moved;
        if ((cursor === 'system' && !r.moved) || (cursor === 'warp' && !r.warped)) {
          await switchCursor(r.warped ? 'warp' : 'synthetic');
          notes.push(
            r.warped
              ? 'posting mouse events was refused: the system cursor glides by warps; the overlay still draws click rings only (T13-M8 b)'
              : 'the system cursor could not be moved: the drawn cursor follows Playwright\'s mouse (two pointers may show)',
          );
        }
        if (cursor === 'system') return;
        if (cursor === 'warp') {
          await p.mouse.move(x, y); // the hover only: the system cursor is the pointer
          mouseAt.set(p, { x, y });
          return;
        }
      }
      await stepped();
    };
    /** The main window's sidebar as drawn now: the tag selector's top (null: none drawn) and the bottom of the last tree row or of the hint. */
    const sidebarNow = (p: Page) =>
      p.evaluate(() => {
        const tags = document.querySelector('.sidebar .tag-selector')?.getBoundingClientRect();
        const rows = [...document.querySelectorAll('[data-testid="sidebar-tree"] [role="row"]')].map((r) => r.getBoundingClientRect().bottom);
        // With no collections the tree shows a hint under its rows; the pointer must not rest on it.
        const hint = document.querySelector('[data-testid="sidebar-hint"]')?.getBoundingClientRect();
        if (hint && hint.height > 0) rows.push(hint.bottom);
        // A reader with no pages (a picture) shows a note in the sidebar instead: the pointer rests under it, not on the launcher.
        for (const note of document.querySelectorAll('[data-testid="reader-sidebar-empty"]')) {
          const r = note.getBoundingClientRect();
          if (r.height > 0) rows.push(r.bottom);
        }
        // A PDF reader shown: the empty stretch of its toolbar between the page group and the zoom field (the sidebar there lists
        // thumbnails under the caption, and the launcher sits at the top: neither is a place to rest on).
        const gap = document.querySelector('[data-testid="tab-panel"][data-active="true"] .reader-toolbar .spacer')?.getBoundingClientRect();
        const rest = gap && gap.width >= 24 ? { x: Math.round(gap.x + gap.width / 2), y: Math.round(gap.y + gap.height / 2) } : null;
        return { h: innerHeight, w: innerWidth, tagTop: tags && tags.height > 0 ? tags.top : null, treeBottom: rows.length > 0 ? Math.max(...rows) : 0, rest };
      });
    /**
     * Where the pointer rests when it hovers nothing and covers no overlay element (demo.css): in the main window a shown PDF
     * reader's empty toolbar stretch, else the sidebar's tree's empty part, clear of the tag chips and of the caption above them (demo-geometry.ts parkSpot); the settings
     * window's empty header corner.
     */
    const parkSpot = async (p: Page, kind: WindowKind) => {
      const now = await sidebarNow(p);
      return kind === 'main' ? (now.rest ?? parkAt(now.h, now.treeBottom, now.tagTop)) : { x: now.w - 40, y: 18 };
    };
    /**
     * After a scripted pointer action Playwright's own pointer (CDP) stays where the action ended, unseen while the system arrow
     * is the pointer, and its hover opens title tooltips over row names there (critique minor 2): it goes to the park spot. The
     * drawn cursor is that pointer, so it stays.
     */
    const releasePointer = async (p: Page, kind: WindowKind) => {
      if (cursor === 'synthetic') return;
      const at = await parkSpot(p, kind);
      await p.mouse.move(at.x, at.y);
    };
    /**
     * Glides onto the middle of an element (or, with `at`, onto that fraction of its width), rests on it (`restMs`, 250 by
     * default), presses it (where the pointer already is: `at` also gives the press its place) and stays a beat. `timeout`
     * bounds the press, so a target that went away fails in seconds, not at the test's timeout.
     */
    const glideClick = async (
      p: Page,
      kind: WindowKind,
      target: Locator,
      opts: { modifiers?: Array<'Shift' | 'Meta' | 'Control'>; button?: 'right'; restMs?: number; timeout?: number; at?: number } = {},
    ) => {
      const box = (await target.boundingBox())!;
      const dx = box.width * (opts.at ?? 0.5);
      await glide(p, kind, box.x + dx, box.y + box.height / 2);
      await pause(opts.restMs ?? 250);
      await target.click({
        ...(opts.modifiers ? { modifiers: opts.modifiers } : {}),
        ...(opts.button ? { button: opts.button } : {}),
        ...(opts.timeout !== undefined ? { timeout: opts.timeout } : {}),
        ...(opts.at !== undefined ? { position: { x: dx, y: box.height / 2 } } : {}),
      });
      await releasePointer(p, kind);
      await pause(400);
    };
    /** Rests the pointer at the park spot (parkSpot). */
    const park = async (p: Page, kind: WindowKind) => {
      const at = await parkSpot(p, kind);
      await glide(p, kind, at.x, at.y);
      await releasePointer(p, kind);
      if (kind === 'main') await overlayClear(p, `parked at ${at.x},${at.y}`, at);
    };
    /**
     * A caption on a page (an empty text clears it): bottom-left, above the pill band, at most `maxWidth` wide; or at
     * the top (`place`, `top` px down) where the bottom holds the page's own text (the settings window's 라이브러리
     * 위치 card, mac1 m3).
     */
    type Captioned = { target: Page; place?: 'top'; top?: number; maxWidth?: number };
    /**
     * Whether the overlay keeps clear of the sidebar's own text where it is drawn now: the caption and the tag off the launcher,
     * the section labels and the tag selector; the pill, the caption and the tag off a toast shown now (beside the tutor its column
     * reaches into the pill band); a parked pointer (`at`, its tip, the arrow 20 px below it) off the chips and the caption.
     * Anything found is recorded in overlayClashes, judged at the end.
     */
    const overlayClear = async (p: Page, what: string, at?: { x: number; y: number }) => {
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const found = await p.evaluate((pt) => {
        const boxes = (sel: string) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const captions = boxes('[data-testid="demo-caption"]:not([data-leaving])');
        const tags = boxes('[data-testid="demo-tag"]');
        const guarded: Record<string, DOMRect[]> = { 'the tag selector': boxes('.sidebar .tag-selector'), 'the launcher': boxes('.sidebar .launcher'), 'a section label': boxes('.sidebar .section-label') };
        const out: string[] = [];
        const at = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`;
        for (const [name, rects] of Object.entries(guarded)) {
          for (const r of rects) {
            for (const c of captions) if (hit(c, r)) out.push(`caption ${at(c)} over ${name} ${at(r)}`);
            for (const c of tags) if (hit(c, r)) out.push(`tag ${at(c)} over ${name} ${at(r)}`);
          }
        }
        const pills = boxes('[data-testid="demo-pill"]:not([data-leaving])');
        for (const t of boxes('.toasts .toast')) {
          for (const [name, rects] of Object.entries({ pill: pills, caption: captions, tag: tags })) {
            for (const c of rects) if (hit(c, t)) out.push(`${name} ${at(c)} over a toast ${at(t)}`);
          }
        }
        if (pt) {
          const under = (r: DOMRect) => pt.x >= r.left - 4 && pt.x <= r.right + 4 && pt.y + 20 >= r.top && pt.y <= r.bottom;
          if (boxes('.sidebar .tag-selector').some(under)) out.push('pointer parked on the tag selector');
          if (captions.some(under)) out.push('pointer parked on the caption');
        }
        return out;
      }, at ?? null);
      for (const f of found) overlayClashes.push(`${what}: ${f}`);
    };
    /** In the main window a bottom caption stands above the tag selector once that has grown (demo-geometry.ts captionBottom). */
    const mainCaptionBottom = async () => {
      const now = await sidebarNow(page);
      return captionBottom(now.h, now.tagTop);
    };
    const caption = async ({ target, place, top, maxWidth }: Captioned, text: string, holdMs?: number) => {
      const bottom = target === page && !place ? await mainCaptionBottom() : undefined;
      await target.evaluate((detail) => dispatchEvent(new CustomEvent('learn:demo-caption', { detail })), {
        text,
        ms: text ? Math.max(captionMs(text), holdMs ?? 0) : 1,
        ...(place ? { place } : {}),
        ...(top !== undefined ? { top } : {}),
        ...(bottom !== undefined ? { bottom } : {}),
        ...(maxWidth !== undefined ? { maxWidth } : {}),
      });
      if (text && target === page) await overlayClear(page, `caption "${text.slice(0, 24)}…"`);
    };
    let lastCaptioned: Captioned = { target: page };
    /** A chapter starts: its time, and its title as the on-screen caption in the window it is about (T13-m4, R2-m6). */
    const chapter = async (title: string, where: Page | Captioned = page, holdMs?: number) => {
      stopIfLost();
      const ms = Date.now() - started;
      chapters.push({ at: Math.floor(ms / 1000), ms, title });
      lastCaptioned = 'target' in where ? where : { target: where };
      await caption(lastCaptioned, title, holdMs);
    };
    /** The lasting "스크립트로 재현" tag while a scripted gesture is on screen (T13R2-m3). */
    const scriptedTag = async (text: string | null) => {
      await page.evaluate((detail) => dispatchEvent(new CustomEvent('learn:demo-tag', { detail })), text);
      if (text) await overlayClear(page, `tag "${text}"`);
    };
    /**
     * A shortcut: the real key through System Events on macOS (NSMenu sees it), else the menu item's own click().
     * Returns when the key went out (for afterKey). On macOS (demo-keys.ts): a key System Events refuses, or that runs
     * past its 5 s limit, is a note and the menu item instead, so the run goes on (round 3 m2). `there` is the state
     * the chapter needs: a late key that brought it already is not run again, the menu item runs only while it is not
     * there (never toggling past it), and 2 s after a fallback a key that landed later still and undid it is undone
     * (re-review minor 1).
     */
    const press = async (k: string, modifiers: KeyModifier[], menu: CommandId | (() => Promise<unknown>), there?: () => Promise<boolean>, code?: number) => {
      const at = Date.now();
      const run = () => (typeof menu === 'function' ? menu() : runMenuCommand(app, menu));
      if (!IS_MAC) {
        input.menu++;
        await run();
        return at;
      }
      const fallback = async () => {
        if (there && (await there().catch(() => false))) return;
        await run();
      };
      const how = await pressKey({
        name: `${modifiers.join('+')}+${k}`,
        native: () => (code === undefined ? nativeKeystroke(app, k, modifiers) : nativeKeyCode(app, code, modifiers)),
        fallback,
        ...(there ? { landed: there, settle: { holds: there, restore: fallback } } : {}),
        isNotPermitted: (e) => e instanceof NativeInputNotPermitted,
        note: (text) => notes.push(text),
        sleep: async (ms) => void (await sleep(ms)),
        errorText,
      });
      input[how === 'menu' ? 'menu' : 'native']++;
      return at;
    };
    if (IS_MAC) await bringAppToFront(app);
    await drawFor(page);
    await park(page, 'main');
    // ---- the library, before anything is recorded ------------------------------------------------------------------------------
    // The demo's study notes and its two other videos, put in through the import path as a user would (the file panel is skipped), and
    // their bodies read; then the lecture video with its Korean subtitle file (paired by the import as a drop pairs them). The lecture's
    // recording and its subtitle file wait in their own folder: the first chapter drops them. The consent to the tutor and the fake agent's
    // choice are given here too (a user's first minute, shown by the T1a demo), and the fake runs its demo-paced scripts.
    const indexProgress = () => page.evaluate(() => window.learn.search.progress().then((r) => (r.ok ? r.data : null)));
    const pdfs = [media.read, ...media.drop].filter((f) => f.endsWith('.pdf'));
    await importFiles(s, [media.read, ...media.drop]);
    await waitImportIdle(page);
    await expect(page.getByTestId('import-done')).toHaveCount(0, { timeout: 15_000 });
    await textExtraction(app, 'now');
    await textIdle(app);
    await expect.poll(indexProgress).toEqual({ done: pdfs.length, total: pdfs.length });
    fs.mkdirSync(lectureDir, { recursive: true });
    const lecture = {
      video: path.join(lectureDir, `${LECTURE_TITLE}.mp4`),
      ko: path.join(lectureDir, `${LECTURE_TITLE}.ko.srt`),
    };
    for (const k of ['video', 'ko'] as const) fs.copyFileSync(path.join(ROOT, 'fixtures/generated', LECTURE_FILES[k]), lecture[k]);
    await importFiles(s, [lecture.video, lecture.ko]);
    await waitImportIdle(page);
    await expect(page.getByTestId('import-done')).toHaveCount(0, { timeout: 15_000 });
    await expect(rowByTitle(page, LECTURE_TITLE)).toBeVisible();
    {
      const id = (await rowByTitle(page, LECTURE_TITLE).getAttribute('data-item-id'))!;
      const tracks = await page.evaluate((itemId) => window.learn.subtitles.list({ itemId }), id);
      expect(tracks.ok && tracks.data.tracks.length, 'the lecture video came in with its subtitle file').toBe(1);
    }
    // The first-run translation prompt answered 사용 안 함, as the m9a scenes answer it: the 정보 panel of the PDF chapters is the item's, not the
    // prompt's (Mac critique minor 6, run 48703731432: the prompt headed the panel from 5 s to 135 s).
    await page.evaluate(async () => {
      const r = await window.learn.prefs.get();
      if (r.ok && r.data.translation.enabled === null) await window.learn.prefs.set({ translation: { ...r.data.translation, enabled: false } });
    });
    await park(page, 'main');
    if (GRAB) {
      const x11 = await startX11Recording(GRAB, 'm9a-demo', 'M9a demo (Linux, Pretendard, no native chrome)', RECORD_SECONDS + 120);
      recordingStartMs = Date.now(); // ffmpeg has opened the screen and its file
      rec = x11;
      stopRec = () => x11.stop();
    } else if (plan.capture === 'screencast') {
      // The last resort: the main window's page through CDP (no native chrome, menus, sheets or Finder in it).
      const cast = await startScreencast(page, 'm9a-demo', 'M9a demo: the main window page only (CDP screencast)');
      recordingStartMs = Date.now();
      stopRec = () => cast.stop();
      notes.push('the recording is the main window page only (CDP screencast): screencapture was lost three times');
    } else {
      rec = startRecording(RECORD_SECONDS, 'm9a-demo', 'M9a demo (3–4 min)');
      const recordingFrom = Date.now();
      if (rec.file) {
        // Not for a skipped one (Linux CI). An exit before the demo has ended is a lost recording, with or without a
        // (partial) file (re-review I1): the demo stops at its next step and runs again.
        void rec.done.then((entry) => {
          recordingExitMs = Date.now();
          lostRecording ??= exitedEarly({ afterSeconds: (recordingExitMs - recordingFrom) / 1000, demoEnded, end: entry });
        });
      }
    }
    // mac1 m2: the recording first shows the painted first screen; the opening caption then gets its whole time. The
    // page must also be drawing again before chapter 1 (one frame's round trip): just after launch the renderer was busy
    // and the first caption painted 1.2 s late (critique mac2 m2; the overlay now also counts from its first paint).
    await sleep(PRE_ROLL_MS);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    started = Date.now();

    notes.push(
      'the paper is the demo\'s own PDF (printed before the recording) and the lecture its 60-second video with the Korean subtitle file, both imported before the recording; no agent runs (the notes need none); the stretches of text are dragged and the strokes drawn and erased with Playwright\'s mouse (on macOS the system cursor is warped along each path, not posted: a posted event would end a drag); H, P, E, ⌘Z, ⇧⌘Z, ⌘R, ⌘L, ⌥⌘4 and ⇧⌘M are chords (the page\'s key first on Linux, the menu item when the key does not reach the menu; System Events on macOS); the window resize, the stubbed save panel and the menu item of the export are the test tool\'s and the captions say so; chapter 11 is a real SIGKILL of the app process and a new launch on the same folders',
    );
    const videoNow = () => page.evaluate(() => window.__learnVideo!.state());
    const typeDelay = Math.round(110 * PACE);
    const accel = (id: CommandId) => key(commandById(id).accelerator!);
    /** The playhead is within `ms` of `at` (a seek lands on a frame). */
    const atTime = (at: number, within = 400) => expect.poll(async () => Math.abs(((await videoNow())?.timeMs ?? -1e9) - at), { message: `the reader near ${at} ms`, timeout: 15_000 }).toBeLessThan(within);
    /** The pointer rests on the right third of an element: its label stays clear of the drawn pointer, and its tooltip still comes. */
    const hoverRightThird = async (target: Locator) => {
      const box = (await target.boundingBox())!;
      await glide(page, 'main', box.x + (box.width * 5) / 6, box.y + box.height / 2);
    };
    // ---- the notes' probes (the test build's hooks, as tests/e2e/m9a-scenes.ts reads them) ------------------------------------------------
    interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number } }
    interface AnnProbe {
      __learnAnnotations: {
        drawn(n: number): Drawn[];
        state(id: string): { loaded: boolean; tool: string; selected: string | null; popover: string | null; save: { unsaved: number; state: string }; undo: number; redo: number };
        getState(): { items: Record<string, { loaded: boolean; save: { unsaved: number } } | undefined> };
      };
    }
    const drawnOnPage = () => page.evaluate(() => (window as unknown as AnnProbe).__learnAnnotations.drawn(0));
    const annState = (id: string) => page.evaluate((i) => (window as unknown as AnnProbe).__learnAnnotations.state(i), id);
    /** The store has read the item's annotations (the video reader has no `state` probe, only the store). */
    const loadedOf = (id: string) => page.evaluate((i) => (window as unknown as AnnProbe).__learnAnnotations.getState().items[i]?.loaded ?? false, id);
    const unsavedOf = (id: string) => page.evaluate((i) => (window as unknown as AnnProbe).__learnAnnotations.getState().items[i]?.save.unsaved ?? 0, id);
    const countOf = async (type: string) => (await drawnOnPage()).filter((d) => d.type === type).length;
    const livePageBox = () => page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox();
    /** The centre of a drawn mark in window coordinates. */
    const centreOf = async (d: Drawn) => {
      const b = (await livePageBox())!;
      return { x: b.x + (d.box.left + d.box.right) / 2, y: b.y + (d.box.top + d.box.bottom) / 2 };
    };
    /** An edit made by `act`, then the save chip's "저장됨" (main committed a new save). */
    const saved = async (act: () => Promise<void>) => {
      const since = (await annotationSaves(app)).ok;
      await act();
      await waitSaved(page, app, since);
    };
    /**
     * A chord as a user presses it: ControlOrMeta+key goes to the page as a real key. Where the app's native menu owns the accelerator
     * (macOS always; Linux when the page's key does not reach it) the chord runs through press(), which is System Events on macOS and the menu
     * item's own click on Linux. `there` says the chord had its effect.
     */
    const chord = async (k: string, modifiers: KeyModifier[], menu: CommandId, there: () => Promise<boolean>) => {
      const at = Date.now();
      if (!IS_MAC) {
        await page.keyboard.press(`${modifiers.map((m) => (m === 'command' ? 'ControlOrMeta' : m === 'option' ? 'Alt' : m === 'shift' ? 'Shift' : 'Control')).join('+')}+${k}`);
        input.native++;
        const end = Date.now() + 700;
        while (Date.now() < end && !(await there().catch(() => false))) await sleep(60);
        if (await there().catch(() => false)) return at;
        notes.push(`${modifiers.join('+')}+${k}: the page's key did not reach the menu accelerator on Linux; the menu item ran`);
        input.native--;
      }
      return press(k, modifiers, menu, there);
    };
    /**
     * Moves the pointer along an eased path from (x0, y0) to (x1, y1) while Playwright's button is down: one clock. For each step the
     * system cursor is warped to the point (no event: a native mouse-moved event carries no button and would end the drag) and Playwright's
     * mouse is moved to the same point, both awaited before the next step (T1a's, critique m7b-mac M3). Synthetic input (Linux): the drawn
     * cursor follows Playwright's mouse, which is the one clock.
     */
    const dragAlong = async (x0: number, y0: number, x1: number, y1: number) => {
      const o = cursor === 'synthetic' ? null : await originOf('main');
      const steps = 24;
      let failed = false;
      for (let i = 1; i <= steps; i++) {
        const x = x0 + (x1 - x0) * ease(i / steps);
        const y = y0 + (y1 - y0) * ease(i / steps);
        const warped = o
          ? warpTo({ x: o.x + x, y: o.y + y }).then(
              (r) => r.warped,
              () => false,
            )
          : Promise.resolve(true);
        const [ok] = await Promise.all([warped, page.mouse.move(x, y)]);
        if (!ok) failed = true;
        if (!o) await pause(30);
      }
      if (failed) notes.push('a held drag: the system cursor could not be warped at some step, the drawn cursor only');
      mouseAt.set(page, { x: x1, y: y1 });
    };
    /** A drag from one point of the window to another: the pointer glides to the start, the button goes down there, is held along the path and let go (pressAndDrag). */
    const dragBetween = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await glide(page, 'main', from.x, from.y);
      await pause(350);
      await pressAndDrag(page.mouse, from, async () => {
        await dragAlong(from.x, from.y, to.x, to.y);
        await pause(250);
      });
      await releasePointer(page, 'main');
    };
    /**
     * The text of one reader page as the text layer draws it: the window's rectangle of `needle` (its first letters' left edge, its last
     * letters' right edge), found in the page's text layer. `nth`: the n-th layer node holding it.
     */
    const textBox = (pageNo: number, needle: string, nth = 0) =>
      page.evaluate(
        ([n, text, k]) => {
          const layer = document.querySelector(`.pdfViewer .page[data-page-number="${n}"] .textLayer`);
          if (!layer) return null;
          const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
          let seen = 0;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const at = (node.textContent ?? '').indexOf(text as string);
            if (at < 0 || seen++ < (k as number)) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + (text as string).length);
            const r = range.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          }
          return null;
        },
        [pageNo, needle, nth] as const,
      );
    const paperId = (await rowByTitle(page, READ_TITLE).getAttribute('data-item-id'))!;
    const lectureId = (await rowByTitle(page, LECTURE_TITLE).getAttribute('data-item-id'))!;
    const stage = () => page.getByTestId('pdf-stage');
    const toolNow = async () => (await annState(paperId)).tool;
    /** Two strokes' worth of points for an arrow: the tail, the tip, and the two wings of the head (window coordinates). */
    const arrowAt = (tip: { x: number; y: number }) => ({
      shaft: [{ x: tip.x + 80, y: tip.y + 58 }, { x: tip.x + 40, y: tip.y + 29 }, tip],
      head: [{ x: tip.x + 30, y: tip.y + 4 }, tip, { x: tip.x + 13, y: tip.y + 27 }],
      /** Where the eraser goes: across the head's far wing only, 14 px clear of the shaft. */
      wipe: [{ x: tip.x + 19, y: tip.y + 39 }, { x: tip.x + 13, y: tip.y + 27 }, { x: tip.x + 21, y: tip.y + 31 }],
    });
    /** One stroke with the real pointer: glide to its start, press, hold along the points, lift. */
    const strokeThrough = async (pts: Array<{ x: number; y: number }>) => {
      const [first, ...rest] = pts;
      await glide(page, 'main', first!.x, first!.y);
      await pause(350);
      await pressAndDrag(page.mouse, first!, async () => {
        let from = first!;
        for (const p of rest) {
          await dragAlong(from.x, from.y, p.x, p.y);
          from = p;
        }
        await pause(250);
      });
      await releasePointer(page, 'main');
    };
    const HIGHLIGHT_NOTE = '시험 범위: 수용체와 신호 분자의 결합';
    const MEMO_TEXT = '여기서 수송의 종류를 나눕니다';
    const SEARCH_WORD = '시험 범위';

    // 1. The paper opened from the library.
    await chapter('라이브러리에서 논문을 열면 필기 도구가 도구 막대에 바로 나옵니다. 하이라이트, 밑줄, 노트, 펜, 지우개 다섯 가지입니다.', page, 7000);
    await pause(2600); // the caption's reading time
    {
      const row = rowByTitle(page, READ_TITLE);
      const box = (await row.boundingBox())!;
      await glide(page, 'main', box.x + box.width / 2, box.y + box.height / 2);
      await pause(300);
      await row.dblclick();
      await releasePointer(page, 'main');
    }
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await expect(page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span').first()).toBeVisible();
    await page.waitForFunction(() => (window as unknown as Partial<AnnProbe>).__learnAnnotations?.drawn !== undefined);
    await expect.poll(async () => (await annState(paperId)).loaded).toBe(true);
    await expect(page.getByTestId('annot-tools')).toBeVisible();
    await park(page, 'main');
    await pause(3500);

    // 2. H over a dragged selection highlights it; the mark's pop-over takes a note.
    await chapter('글자를 끌어 고르고 H를 누르면 하이라이트가 됩니다. 하이라이트를 눌러 노트를 달면 곧바로 저장됩니다.', page, 7000);
    await pause(2600);
    /** Words of page 1 picked by a drag with the pointer, then H: one highlight more. */
    const markWords = async (from: string, to: string) => {
      const before = await countOf('highlight');
      const a = await textBox(1, from);
      const b = await textBox(1, to);
      expect(a && b, `"${from}" and "${to}" are in page 1's text layer`).toBeTruthy();
      await dragBetween({ x: a!.left + 0.5, y: (a!.top + a!.bottom) / 2 }, { x: b!.right - 0.5, y: (b!.top + b!.bottom) / 2 });
      await pause(900);
      await saved(async () => {
        await page.keyboard.press('h');
        await expect.poll(() => countOf('highlight')).toBe(before + 1);
      });
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
      await park(page, 'main');
    };
    await markWords('세포는 주변 환경', '세포막을 통과하지');
    await pause(2200);
    const first = (await drawnOnPage()).find((d) => d.type === 'highlight')!;
    {
      // On the first words of the mark: a mark over two lines has no ink at the centre of its box.
      const w = (await textBox(1, '세포는 주변 환경'))!;
      const at = { x: w.left + 12, y: (w.top + w.bottom) / 2 };
      await glide(page, 'main', at.x, at.y);
      await pause(300);
      await page.mouse.click(at.x, at.y);
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      await releasePointer(page, 'main');
      await glideClick(page, 'main', page.getByTestId('annot-pop-note'));
      await saved(async () => {
        await page.keyboard.type(HIGHLIGHT_NOTE, { delay: typeDelay });
        await expect(page.getByTestId('annot-pop-note')).toHaveValue(HIGHLIGHT_NOTE);
      });
      await pause(2200);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('annot-pop')).toHaveCount(0);
      await park(page, 'main');
    }
    // A second highlight in blue, from the colour menu (with the first mark let go: the menu recolours a selected mark).
    await stage().focus();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await annState(paperId)).selected).toBeNull();
    await glideClick(page, 'main', page.getByTestId('annot-color'));
    await expect(page.getByTestId('annot-color-list')).toBeVisible();
    await glideClick(page, 'main', page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '파랑' }));
    await expect(page.getByTestId('annot-color-list')).toHaveCount(0);
    await markWords('신호 전달의 핵심은 증폭', '이끌어 낼 수 있다');
    expect(await countOf('highlight')).toBe(2);
    await pause(4000);

    // 3. The pen draws an arrow to the first highlight; the eraser takes the head of it.
    await chapter('P를 누르고 펜으로 화살표를 그립니다. E를 누르고 지우개로 문지르면 지나간 획만 지워집니다.', page, 7000);
    await pause(2600);
    // The tip inside the highlight's first line, the tail down and to the right, inside the page.
    const arrow = arrowAt({ x: (await livePageBox())!.x + first.box.right - 100, y: (await livePageBox())!.y + first.box.top + 14 });
    await stage().focus();
    await page.keyboard.press('p');
    await expect.poll(toolNow).toBe('pen');
    await saved(async () => {
      await strokeThrough(arrow.shaft);
      await expect.poll(() => countOf('ink')).toBe(1);
    });
    await pause(500);
    await saved(async () => {
      await strokeThrough(arrow.head);
      await expect.poll(() => countOf('ink')).toBe(2);
    });
    await park(page, 'main');
    await pause(2600);
    await stage().focus();
    await page.keyboard.press('e');
    await expect.poll(toolNow).toBe('eraser');
    await saved(async () => {
      await strokeThrough(arrow.wipe);
      await expect.poll(() => countOf('ink')).toBe(1);
    });
    await park(page, 'main');
    await stage().focus();
    await page.keyboard.press('e'); // the same key again puts the tool down
    await expect.poll(toolNow).toBe('select');
    await pause(3000);

    // 4. ⌘Z brings the head back, ⇧⌘Z takes it away again, ⌘Z once more.
    await chapter(`${accel('edit.undo')}로 지운 획을 되돌리고, ${accel('edit.redo')}로 다시 지웁니다. 마지막 변경부터 한 단계씩 움직입니다.`, page, 7000);
    await pause(2600);
    const inkIs = (n: number) => async () => (await countOf('ink')) === n;
    await chord('z', ['command'], 'edit.undo', inkIs(2));
    await expect.poll(() => countOf('ink')).toBe(2);
    await pause(3200);
    await chord('z', ['shift', 'command'], 'edit.redo', inkIs(1));
    await expect.poll(() => countOf('ink')).toBe(1);
    await pause(3200);
    await chord('z', ['command'], 'edit.undo', inkIs(2));
    await expect.poll(() => countOf('ink')).toBe(2);
    await park(page, 'main');
    await pause(3000);

    // 5. Rotated and zoomed: the drawing stays on its words.
    await chapter(`${accel('reader.rotateCw')}로 쪽을 돌리고 확대해도 하이라이트와 화살표는 그 글자 위에 그대로 있습니다.`, page, 7000);
    await pause(2600);
    /** The first highlight still covers the words it marked (its box meets the words' own rectangle, 8 px apart at most). */
    const onItsWords = () =>
      expect
        .poll(async () => {
          const d = (await drawnOnPage()).find((x) => x.id === first.id)!;
          const b = (await livePageBox())!;
          const t = await textBox(1, '세포는 주변 환경');
          if (!t) return false;
          const r = { left: b.x + d.box.left, right: b.x + d.box.right, top: b.y + d.box.top, bottom: b.y + d.box.bottom };
          return r.left < t.right + 8 && r.right > t.left - 8 && r.top < t.bottom + 8 && r.bottom > t.top - 8;
        }, { message: 'the highlight covers its words', timeout: 10_000 })
        .toBe(true);
    await onItsWords();
    await stage().focus();
    await chord('r', ['command'], 'reader.rotateCw', async () => (await page.getByTestId('pdf-viewer').getAttribute('data-rotation')) === '90');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
    await onItsWords();
    await pause(3000);
    {
      const field = page.getByTestId('pdf-zoom-field');
      await glideClick(page, 'main', field);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('150', { delay: typeDelay });
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', '1.5');
      await park(page, 'main');
      // The first highlight scrolled into the middle of the stage.
      await page.evaluate(() => {
        const mark = document.querySelector('.pdfViewer [data-annot-type="highlight"], .pdfViewer [data-annot-id]');
        mark?.scrollIntoView({ block: 'center', inline: 'center' });
      });
      await onItsWords();
    }
    await pause(3000);
    await stage().focus();
    await chord('l', ['command'], 'reader.rotateCcw', async () => (await page.getByTestId('pdf-viewer').getAttribute('data-rotation')) === '0');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    await runMenuCommand(app, 'reader.zoomAuto');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', 'auto');
    await onItsWords();
    await park(page, 'main');
    await pause(2600);

    // 6. The 필기 칸 lists every mark; a colour filters it; a row takes the reader to its mark.
    await chapter(`${accel('reader.showNotes')}로 필기 칸을 열면 하이라이트와 노트, 펜 획이 쪽 순서로 모입니다. 색으로 거르고 줄을 누르면 그 자리로 갑니다.`, page, 7500);
    await pause(2600);
    await chord('4', ['option', 'command'], 'reader.showNotes', async () => (await page.getByTestId('notes-pane').count()) > 0);
    await expect(page.getByTestId('notes-pane')).toBeVisible();
    // Three rows for four marks: the page's pen strokes of one colour are one row.
    await expect(page.getByTestId('notes-row')).toHaveCount(3);
    await park(page, 'main');
    await pause(3000);
    const firstColor = (await annotationSnapshot(app, paperId)).find((r) => r.id === first.id)!.color;
    const shownOf = async () => ({ shown: await page.getByTestId('notes-count').getAttribute('data-shown'), total: await page.getByTestId('notes-count').getAttribute('data-total') });
    await glideClick(page, 'main', page.getByTestId(`notes-color-${firstColor}`));
    await expect.poll(async () => (await shownOf()).shown).toBe('1');
    expect((await shownOf()).total).toBe('4');
    await expect(page.getByTestId('notes-row')).toHaveCount(1);
    await park(page, 'main');
    await pause(2600);
    await glideClick(page, 'main', page.getByTestId(`notes-color-${firstColor}`));
    await expect(page.getByTestId('notes-row')).toHaveCount(3);
    {
      const row = page.getByTestId('notes-row').filter({ hasText: '시험 범위' });
      await expect(row).toHaveCount(1);
      await glideClick(page, 'main', row);
      await expect.poll(async () => (await annState(paperId)).selected).toBe(first.id);
    }
    await park(page, 'main');
    await pause(3000);

    // 7. The lecture: ⇧⌘M writes a memo at the playhead.
    await chapter(`강의 영상에서는 ${accel('video.addMemo')}로 지금 시각에 메모를 답니다. 메모는 시간 메모 칸에 시각과 함께 쌓입니다.`, page, 7000);
    await pause(2600);
    await glideClick(page, 'main', libraryTab(page));
    {
      const row = rowByTitle(page, LECTURE_TITLE);
      const box = (await row.boundingBox())!;
      await glide(page, 'main', box.x + box.width / 2, box.y + box.height / 2);
      await pause(300);
      await row.dblclick();
      await releasePointer(page, 'main');
    }
    await videoReady(page);
    await page.waitForFunction(() => (window as unknown as Partial<AnnProbe>).__learnAnnotations !== undefined);
    await expect.poll(async () => (await loadedOf(lectureId))).toBe(true);
    await glideClick(page, 'main', page.getByTestId('reader-nav-memos'));
    await expect(page.getByTestId('memo-list').or(page.getByTestId('memos-empty'))).toBeVisible();
    await glideClick(page, 'main', page.getByTestId('video-scrubber'), { at: 0.2 });
    await expect.poll(async () => (await videoNow())?.timeMs ?? 0, { message: 'the scrubber moved the playhead' }).toBeGreaterThan(8000);
    const memoAt = (await videoNow())!.timeMs;
    await park(page, 'main');
    await pause(1200);
    const liveRows = async (id: string) => (await annotationRows(app, id)).filter((r) => r.deletedAt === null);
    await chord('m', ['shift', 'command'], 'video.addMemo', async () => (await page.getByTestId('memo-field').count()) > 0);
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await page.keyboard.type(MEMO_TEXT, { delay: typeDelay });
    await pause(700);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('memo-row')).toHaveCount(1);
    await expect(page.getByTestId('memo-dot')).toHaveCount(1);
    await expect.poll(async () => (await liveRows(lectureId)).filter((r) => r.type === 'memo').length).toBe(1);
    await park(page, 'main');
    await pause(3500);

    // 8. A still frame: the camera button, a pen arrow on the frame, 완료 — a card.
    await chapter('카메라 버튼은 지금의 정지 화면을 카드로 만듭니다. 화면 위에 펜으로 그리고 완료를 누르면 카드가 메모 칸에 생깁니다.', page, 7500);
    await pause(2600);
    await glideClick(page, 'main', page.getByTestId('video-scrubber'), { at: 0.5 });
    await expect.poll(async () => (await videoNow())?.timeMs ?? 0).toBeGreaterThan(25_000);
    await glideClick(page, 'main', page.getByTestId('video-frame-memo'));
    await expect(page.getByTestId('frame-bar')).toBeVisible();
    await expect(page.getByTestId('frame-surface')).toBeVisible();
    await park(page, 'main');
    await pause(2200);
    {
      const s0 = (await page.getByTestId('frame-surface').boundingBox())!;
      const at = (x: number, y: number) => ({ x: s0.x + x * s0.width, y: s0.y + y * s0.height });
      await strokeThrough([at(0.24, 0.74), at(0.36, 0.6), at(0.47, 0.46)]);
      await pause(400);
      await strokeThrough([at(0.41, 0.46), at(0.47, 0.46), at(0.45, 0.54)]);
    }
    await pause(1800);
    await glideClick(page, 'main', page.getByTestId('frame-done'));
    await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    await expect(page.locator('[data-testid="memo-row"][data-kind="frame"]')).toHaveCount(1);
    await expect(page.getByTestId('memo-row')).toHaveCount(2);
    await expect.poll(async () => (await liveRows(lectureId)).filter((r) => r.type === 'frame').length).toBe(1);
    await park(page, 'main');
    await pause(3500);

    // 9. The window made smaller: the card's arrow stays on its subject.
    await chapter('창 크기를 줄이고 카드를 눌러도 화살표는 화면 속 그 자리에 있습니다. (창 크기는 시험 도구가 바꿉니다)', page, 7000);
    await pause(2600);
    {
      const win = await mainWindow(app);
      const size0 = await win.evaluate((x) => x.getContentSize());
      const width0 = await page.evaluate(() => innerWidth);
      await scriptedTag('스크립트로 재현');
      await win.evaluate((x) => x.setContentSize(960, 800));
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
      await scriptedTag(null);
      await pause(1500);
      await glideClick(page, 'main', page.locator('[data-testid="memo-row"][data-kind="frame"]'), { at: 0.08 });
      await expect(page.getByTestId('frame-overlay')).toBeVisible();
      await park(page, 'main');
      // The arrow's share of the shown frame is the one that was drawn: its stroke ends are where they were, as shares of the overlay.
      const share = await page.evaluate(() => {
        const svg = document.querySelector('[data-testid="frame-overlay"]')!;
        const path = svg.querySelector('path, polyline')!;
        const r = svg.getBoundingClientRect();
        const b = path.getBoundingClientRect();
        return { x: (b.left + b.width / 2 - r.left) / r.width, y: (b.top + b.height / 2 - r.top) / r.height };
      });
      expect(share.x, 'the arrow stays on its subject (a share of the frame)').toBeGreaterThan(0.2);
      expect(share.x).toBeLessThan(0.6);
      expect(share.y).toBeGreaterThan(0.3);
      expect(share.y).toBeLessThan(0.8);
      await pause(3500);
      await scriptedTag('스크립트로 재현');
      await win.evaluate((x, s) => x.setContentSize(s[0]!, s[1]!), size0);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width0);
      await scriptedTag(null);
      await park(page, 'main');
    }
    await pause(2600);

    // 10. A memo dot on the scrubber, pressed: the playhead goes to the memo's time.
    await chapter('시간 막대의 메모 점을 누르면 그 메모의 시각으로 갑니다. 점 위에 올리면 메모 글이 나옵니다.', page, 7000);
    await pause(2600);
    await glideClick(page, 'main', page.getByTestId('video-scrubber'), { at: 0.85 });
    await expect.poll(async () => (await videoNow())?.timeMs ?? 0).toBeGreaterThan(memoAt + 20_000);
    await park(page, 'main');
    await pause(1500);
    {
      const dot = page.getByTestId('memo-dot').first();
      await hoverRightThird(dot);
      await expect(page.getByTestId('memo-tip')).toBeVisible();
      await pause(2800);
      await glideClick(page, 'main', dot);
      await atTime(memoAt, 1500);
    }
    await park(page, 'main');
    await pause(3000);

    // 11. A real SIGKILL and a new launch: everything is where it was.
    await chapter('앱을 강제로 종료하고 다시 실행합니다. 저장됨이 보인 필기는 하나도 사라지지 않고, 열어 둔 탭도 그대로 돌아옵니다.', page, 7500);
    await pause(2600);
    await expect.poll(() => unsavedOf(paperId)).toBe(0);
    await expect.poll(() => unsavedOf(lectureId)).toBe(0);
    const before = { paper: await annotationSnapshot(app, paperId), lecture: await annotationSnapshot(app, lectureId) };
    expect(before.paper.length, 'the paper has its highlights, its notes and its strokes').toBe(4);
    expect(before.lecture.length, 'the lecture has its memo and its card').toBe(2);
    await pause(1500);
    await hardKill(app);
    notes.push('chapter 11 kills the app with a real SIGKILL (process.kill) and launches it again with the same library and user-data folders');
    await pause(2600); // the empty desktop: nothing is running
    s = await launch(libraryDir, userData, launchOptions);
    app = s.app;
    page = s.page;
    if (IS_MAC) await bringAppToFront(app);
    await drawFor(page);
    await park(page, 'main');
    await videoReady(page);
    await page.waitForFunction(() => (window as unknown as Partial<AnnProbe>).__learnAnnotations !== undefined);
    await expect.poll(async () => (await loadedOf(lectureId))).toBe(true);
    await expect(page.getByTestId('memo-row')).toHaveCount(2);
    expect(await annotationSnapshot(app, lectureId), 'the same memo and card: ids, versions, bodies').toEqual(before.lecture);
    expect(await annotationSnapshot(app, paperId), 'the same highlights, notes and strokes').toEqual(before.paper);
    await caption({ target: page }, '다시 실행하면 같은 탭, 같은 메모와 카드, 같은 하이라이트와 펜 획이 그대로입니다.', 6500);
    await pause(3000);
    await glideClick(page, 'main', page.locator(`[data-testid="tab"][data-item-id="${paperId}"]`));
    await page.waitForFunction(() => (window as unknown as Partial<AnnProbe>).__learnAnnotations?.drawn !== undefined);
    await expect.poll(async () => (await annState(paperId)).loaded).toBe(true);
    await expect.poll(async () => (await drawnOnPage()).length).toBe(4);
    await park(page, 'main');
    await pause(3500);

    // 12. The library's body search finds the note's words.
    await chapter('라이브러리의 본문 검색은 노트에 쓴 글도 찾습니다. 찾은 노트는 자료 정보에 쪽 번호와 함께 나옵니다.', page, 7000);
    await pause(2600);
    await glideClick(page, 'main', libraryTab(page));
    await glideClick(page, 'main', page.getByTestId('search-scope'));
    await glideClick(page, 'main', page.getByRole('menu', { name: '검색 범위' }).getByRole('menuitemradio', { name: '정보와 본문', exact: true }));
    {
      const field = page.getByTestId('search-field').locator('input');
      await glideClick(page, 'main', field);
      await page.keyboard.type(SEARCH_WORD, { delay: typeDelay });
      await expect(field).toHaveValue(SEARCH_WORD);
    }
    await park(page, 'main');
    await expect(rowByTitle(page, READ_TITLE)).toBeVisible({ timeout: 20_000 });
    await pause(1500);
    await glideClick(page, 'main', rowByTitle(page, READ_TITLE));
    await expect(page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').first()).toBeVisible({ timeout: 20_000 });
    await park(page, 'main');
    await pause(6000);

    // 13. The notes exported.
    await chapter('필기 내보내기는 이 자료의 하이라이트와 노트를 마크다운 파일 하나로 저장합니다. (저장 창의 답은 시험 도구가 미리 정해 둡니다)', page, 7500);
    await pause(2600);
    fs.mkdirSync(exportDir, { recursive: true });
    const exported = path.join(exportDir, `${READ_TITLE} 필기.md`);
    await stubSaveDialog(app, exported);
    await stubShell(app);
    await page.getByTestId('search-field').locator('input').fill('');
    await glideClick(page, 'main', rowByTitle(page, READ_TITLE));
    await scriptedTag('스크립트로 재현');
    await runMenuCommand(app, 'item.exportNotes');
    await expect(page.getByTestId('export-notes-done')).toBeVisible({ timeout: 15_000 });
    await scriptedTag(null);
    await expect.poll(() => fs.existsSync(exported)).toBe(true);
    expect(fs.readFileSync(exported, 'utf8'), 'the file carries the note written in chapter 2').toContain(HIGHLIGHT_NOTE);
    await park(page, 'main');
    await pause(5500);

    demoSeconds = Math.round((Date.now() - started) / 100) / 10;
    stopIfLost(); // an exit that came during the last pause
    demoEnded = true;
    if (!stopRec && rec?.file) {
      // screencapture -V stops by itself; finish-demo.sh trims the rest away. A recording lost meanwhile ends the wait.
      const left = RECORD_SECONDS - (Date.now() - started) / 1000;
      if (left > 0) await Promise.race([rec.done, sleep(left * 1000 + 1000)]);
      if (lostRecording) await sleep(100); // the exit handler has run
      stopIfLost();
    } else await pause(2000); // the tail of an x11grab recording or a screencast
  } catch (e) {
    // A loss that made a step fail before the next check is still a loss (re-review m1): the exit handler gets a moment.
    if (!(e instanceof RecordingLost) && !lostRecording && rec?.file) await Promise.race([rec.done.then(() => sleep(50)), sleep(1000)]);
    const lost = lossOf(e, lostRecording);
    if (lost === null) throw e;
    lostRecording = lost;
    notes.push(`attempt (${plan.why}): ${lost}; the demo stopped there`);
  } finally {
    // A recording that has not ended by itself stops now, not at RECORD_SECONDS; any stop is bounded (re-review m3).
    if (!demoEnded) rec?.cancel?.();
    const entry: RecordingEnd | null = await within<RecordingEnd | null>(stopRec ? stopRec() : rec ? rec.done : Promise.resolve(null), STOP_MS, 'stopping the recording').catch(
      (e: unknown) => ({ file: null, error: errorText(e) }),
    );
    loss = recordingLoss({ capture: GRAB ? 'x11grab' : plan.capture, end: entry, early: lostRecording });
    await runRestores(notes);
    osascriptLimits.timeoutMs = osascriptBefore;
    fs.rmSync(userData, { recursive: true, force: true });
    fs.rmSync(libraryDir, { recursive: true, force: true });
    fs.rmSync(path.join(work, 'app'), { recursive: true, force: true }); // the macOS app copy (re-review minor 5)
    for (const dir of [backups, restores, exportDir, materialDir, lectureDir]) fs.rmSync(dir, { recursive: true, force: true });
    // macOS: the recording began when screencapture's first frame did, RECORD_SECONDS before it exited (T13-m9); Linux:
    // when ffmpeg had opened the screen. Negative: the recording started before the chapters' zero (the pre-roll).
    const offset =
      recordingExitMs !== null
        ? Math.round(((recordingExitMs - started) / 1000 - RECORD_SECONDS) * 10) / 10
        : recordingStartMs !== null
          ? Math.round(((recordingStartMs - started) / 1000) * 10) / 10
          : 0;
    const inVideo = (c: { ms: number }) => Math.max(0, Math.floor(c.ms / 1000 - offset));
    const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const txt = outFile('m9a-demo.chapters.raw.txt');
    const json = outFile('m9a-demo.chapters.json');
    fs.writeFileSync(txt.abs, chapters.map((c) => `${mmss(inVideo(c))} ${c.title}`).join('\n') + '\n');
    fs.writeFileSync(
      json.abs,
      `${JSON.stringify(
        {
          recording: loss ? null : (entry?.file ?? null),
          recordingError: entry?.error ?? entry?.skipped ?? null,
          /** Why this attempt's recording is lost (then it retries, or the test fails); a partial file stays aside. */
          recordingLost: loss,
          ...(loss && entry?.file ? { partialRecording: entry.file } : {}),
          recordSeconds: IS_MAC ? RECORD_SECONDS : null,
          demoSeconds,
          /** Which clock each field is on, so no list is read against the wrong video. */
          timelines: {
            'chapters[].ms': "milliseconds on the demo script's clock (zero = the first chapter's start)",
            offset: "seconds from that zero to the raw recording's first frame",
            demoSeconds: "seconds on the script's clock",
            'm9a-demo.chapters.raw.txt': 'the raw recording (m9a-demo.mov / .mp4): ms / 1000 − offset; late on the trimmed file',
            'm9a-demo.final.* and its .chapters.txt/.json': 'the trimmed video that viewers watch: scripts/finish-demo.sh writes them, with the cut head and the Mac file length applied',
          },
          /** Seconds from the chapters' zero to the recording's first frame: a chapter is at `ms / 1000 − offset` in the raw video. */
          offset,
          recordingExitSeconds: recordingExitMs !== null ? Math.round((recordingExitMs - started) / 100) / 10 : null,
          truncated: IS_MAC && entry?.file ? demoSeconds > RECORD_SECONDS : false,
          pace: PACE,
          scale: SCALE,
          grab: GRAB,
          platform: `${process.platform}-${process.arch}`,
          input,
          cursor,
          screen,
          displaySwitch: display.result,
          attempt: plan,
          notes: [...history, ...notes],
          /** The overlay over the sidebar's own text, where the script found it (empty: clear throughout). */
          overlayClashes,
          chapters,
        },
        null,
        2,
      )}\n`,
    );
    record({ file: txt.rel, kind: 'data', description: 'M9a demo chapter list on the RAW recording timeline (the trimmed video has its own list from finish-demo.sh)' });
    record({ file: json.rel, kind: 'data', description: 'M9a demo chapters, offset, input, cursor, screen, display switch, notes' });
    mergeEnv({ displayModes: savedDisplayModes(), displaySwitch: display.result });
  }
  if (loss) return { lost: loss };
  expect.soft(overlayClashes, 'captions, the tag, the pill and the parked pointer keep clear of the sidebar\'s labels and tag chips and of the toasts').toEqual([]);
  // A demo longer than the fixed macOS recording lost its end: say so (the files above are written either way).
  if (IS_MAC && rec?.file) expect(demoSeconds, 'the demo fits the recording (RECORD_SECONDS)').toBeLessThanOrEqual(RECORD_SECONDS);
  return { lost: null };
}

test('M9a demo recording with chapters', { tag: '@demo' }, async () => {
  test.setTimeout(DEMO_BUDGET_MS + 60_000);
  const began = Date.now();
  const history: string[] = [];
  for (const [i, plan] of PLANS.entries()) {
    const { lost } = await demoAttempt(plan, history);
    if (!lost) return;
    history.push(`attempt ${i + 1} (${plan.why}; ${plan.display === 'switch' ? 'switched display' : "runner's display"}, ${plan.capture}): ${lost}`);
    const left = DEMO_BUDGET_MS - (Date.now() - began);
    if (i + 1 < PLANS.length && left < FULL_ATTEMPT_MS) {
      history.push(`no attempt ${i + 2}: ${Math.round(left / 1000)} s of the demo's budget left, a full run takes ${FULL_ATTEMPT_MS / 1000} s`);
      break;
    }
  }
  // Every attempt lost its recording: the last attempt's chapters.json carries the history; the run reports it.
  const json = outFile('m9a-demo.chapters.json').abs;
  try {
    const written = JSON.parse(fs.readFileSync(json, 'utf8')) as { notes: string[] };
    fs.writeFileSync(json, `${JSON.stringify({ ...written, notes: [...history, ...written.notes.filter((n) => !history.includes(n))] }, null, 2)}\n`);
  } catch {
    /* nothing written: the error below says it */
  }
  throw new Error(`the demo recording was lost every time: ${history.join(' | ')}`);
});
