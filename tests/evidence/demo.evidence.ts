// @demo — a one-minute screen recording of M9b, the tutor's proposal cards (spec 20.5, "데모 — M9b 1분"): the tutor beside the paper is asked for a
// note and a check question; the two cards stand under the answer, the place chip marks the paragraph the answer read and the check question's
// answer is folded; 노트로 저장 makes the note; its mark stands beside the paragraph's first line, the saved line's chip goes to it and the mark
// opens it; 문제로 저장 makes the check question; the 필기 칸 shows it at the top of its page with its answer folded; the session goes to one
// Markdown file from the palette — seven chapters, with a chapter list (m9b-demo.chapters.raw.txt / .json; the trimmed video's own list comes
// from finish-demo.sh), a caption per chapter on screen (합니다체), and the chapters embedded in the video afterwards (scripts/finish-demo.sh on
// the server, scripts/record-demo-linux.sh on Linux). Elsewhere (Linux CI) the same script runs at 1/10 pace, unrecorded. The app runs as a
// test build (LEARN_E2E) and reads PDF bodies as it does for a user (LEARN_TEXT_EXTRACTION=run); the fake agent answers (spec 13.10's
// `propose` script — Claude Code is not installed for the recording). The M7a, M7b, M7c, T1a, T1b, M8a, M8b and M9a demos stay in git history
// (the M9a one: thirteen chapters of the notes on the PDF and the video, with a real SIGKILL). Each chapter's caption gets its reading time;
// this demo is measured on Linux at full pace (`demoSeconds` of the chapters JSON; the raw macOS file is always 300 s and trimmed to the demo).
//
// Honest, readable, polished, safe (as the T1a demo's fix rounds left it):
// - Every synthetic step is said: a drop from Finder is reproduced by the test tool (the captions say so, and a lasting tag is on screen
//   while it is); here the session export's save panel is answered by the test tool (its caption says so, and the tag is on while it runs).
//   The consent to the tutor and the fake agent's choice are given before the recording (the first chapter's caption names the fake agent).
//   The chapter line keeps the notes.
// - Real-looking content (demo-media.ts) in a readable library folder; the two videos are the fixtures under readable names. Every state stays
//   up long enough to read: a key whose result is the point keeps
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
  NativeInputNotPermitted, ROOT, bringAppToFront, importFiles, launch, nativeKeyCode, nativeKeystroke, osascriptLimits, rowByTitle, runMenuCommand,
  stubSaveDialog, stubShell, textExtraction, textIdle, tutorFakeScript, waitImportIdle,
  type KeyModifier, type LaunchOptions, type Session,
} from '../e2e/helpers';
import { annotationRows, cardRows } from '../e2e/annotation-helpers';
import { consentAndChoose } from '../e2e/tutor-helpers';
import { IS_MAC, outFile, record, startRecording, startScreencast, startX11Recording, type Recording, type StoppableRecording } from './capture';
import { savedDisplayModes, switchDisplayForDemo, type DisplaySwitch } from './display-mac';
import { captionBottom, parkSpot as parkAt } from './demo-geometry';
import { pressKey } from './demo-keys';
import { OSASCRIPT_MS, glideCursor, hideDock, neutralDesktop, renamedElectron } from './demo-mac';
import { PDF_FOOTER, READ_TITLE, writeDemoMedia } from './demo-media';
import { RecordingLost, exitedEarly, lossOf, recordingLoss, type RecordingEnd } from './demo-loss';
import { mergeEnv } from './env';

const PACE = IS_MAC || process.env['LEARN_DEMO_PACE'] === '1' ? 1 : 0.1;
/**
 * The macOS recording's fixed length (screencapture -V): longer than any plausible demo (Linux at full pace 187 s with
 * the M5 chapters, 223 s with the T1b ones; macOS adds System Events, about 197 s, and 1.5 times that is kept), then trimmed on the server
 * to the demo plus 3 s (scripts/finish-demo.sh, from chapters.json `demoSeconds` and `offset`). A demo that still
 * outran it fails at the end, after its files are written. M9b's one-minute demo keeps it: the length is the evidence budget's (DEMO_BUDGET_MS)
 * and the attempts' (FULL_ATTEMPT_MS), and the trim takes the rest.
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
  const backups = readableFolder(work, 'Learn 백업');
  const exportDir = readableFolder(work, '내보낸 세션');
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
    // ---- the notes' probes (the test build's hooks, as tests/e2e/m9a-scenes.ts reads them) ------------------------------------------------
    interface AnnProbe {
      __learnAnnotations: {
        drawn(n: number): Array<{ id: string; mark?: [number, number] }>;
        state(id: string): { loaded: boolean };
      };
    }
    const annState = (id: string) => page.evaluate((i) => (window as unknown as AnnProbe).__learnAnnotations.state(i), id);
    const stage = () => page.getByTestId('pdf-stage');
    // ---- the library, before anything is recorded ------------------------------------------------------------------------------
    // The demo's study notes and its two videos, put in through the import path as a user would (the file panel is skipped), and their
    // bodies read, so the paper's paragraphs are there for the tutor to read and cite. The fake agent's script is set first (the one agent
    // of the run answers every question with `propose` — a note and a check question on the page on screen, spec 13.10), then the consent
    // to the tutor and the fake agent's choice are given (a user's first minute, shown by the T1a demo), and the paper is opened with the
    // tutor in the right panel: the recording starts on the paper and its empty tutor.
    const indexProgress = () => page.evaluate(() => window.learn.search.progress().then((r) => (r.ok ? r.data : null)));
    const pdfs = [media.read, ...media.drop].filter((f) => f.endsWith('.pdf'));
    await tutorFakeScript(app, 'propose');
    await importFiles(s, [media.read, ...media.drop]);
    await waitImportIdle(page);
    await expect(page.getByTestId('import-done')).toHaveCount(0, { timeout: 15_000 });
    await textExtraction(app, 'now');
    await textIdle(app);
    await expect.poll(indexProgress).toEqual({ done: pdfs.length, total: pdfs.length });
    // The first-run translation prompt answered 사용 안 함, as the m9a scenes answer it: the right panel is the tutor's, not the prompt's (Mac
    // critique minor 6, run 48703731432: the prompt headed the 정보 panel from 5 s to 135 s of the M9a demo).
    await page.evaluate(async () => {
      const r = await window.learn.prefs.get();
      if (r.ok && r.data.translation.enabled === null) await window.learn.prefs.set({ translation: { ...r.data.translation, enabled: false } });
    });
    await consentAndChoose(page, 'fake');
    const paperId = (await rowByTitle(page, READ_TITLE).getAttribute('data-item-id'))!;
    await rowByTitle(page, READ_TITLE).dblclick();
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await expect(page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span').first()).toBeVisible();
    await page.waitForFunction(() => (window as unknown as Partial<AnnProbe>).__learnAnnotations?.drawn !== undefined);
    await expect.poll(async () => (await annState(paperId)).loaded).toBe(true);
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.locator('[data-testid="tutor-empty"]:visible')).toBeVisible();
    await park(page, 'main');
    if (GRAB) {
      const x11 = await startX11Recording(GRAB, 'm9b-demo', 'M9b demo (Linux, Pretendard, no native chrome)', RECORD_SECONDS + 120);
      recordingStartMs = Date.now(); // ffmpeg has opened the screen and its file
      rec = x11;
      stopRec = () => x11.stop();
    } else if (plan.capture === 'screencast') {
      // The last resort: the main window's page through CDP (no native chrome, menus, sheets or Finder in it).
      const cast = await startScreencast(page, 'm9b-demo', 'M9b demo: the main window page only (CDP screencast)');
      recordingStartMs = Date.now();
      stopRec = () => cast.stop();
      notes.push('the recording is the main window page only (CDP screencast): screencapture was lost three times');
    } else {
      rec = startRecording(RECORD_SECONDS, 'm9b-demo', 'M9b demo (about 1 min)');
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
      'the paper is the demo\'s own PDF (printed before the recording), imported with the other notes and the two videos and its body read before the recording; the fake agent\'s script, the consent to the tutor and the fake agent\'s choice are given before it, and the recording starts on the paper with its tutor shown; the fake agent answers (Claude Code is not installed for the recording: the composer\'s agent button names the fake) with its propose script — a note and a check question on the page on screen, at the place it read; the question is typed, and the cards, the chips, the folds and the palette item are clicked by the pointer; ⌥⌘4 and ⌘K are chords (the page\'s key first on Linux, the menu item when the key does not reach the menu; System Events on macOS); the session export\'s save panel is answered by the test tool and its caption and tag say so; the app stays open throughout',
    );
    const typeDelay = Math.round(110 * PACE);
    const accel = (id: CommandId) => key(commandById(id).accelerator!);
    /** The paper tab's tutor (every reader tab keeps its own panel; only this one is open). */
    const composer = page.locator('[data-testid="tutor-input"]:visible');
    const answers = page.locator('[data-testid="tutor-answer"]:visible');
    /** A control brought into its scroll box's view first (the tutor's column and the notes pane scroll), so the pointer glides to where it is. */
    const inView = async (target: Locator) => {
      await target.scrollIntoViewIfNeeded();
      return target;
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
    const QUESTION = '이 쪽을 노트와 확인 문제로 정리해 주세요.';

    // 1. A note and a check question asked of the tutor beside the paper.
    await chapter('논문 옆의 튜터에게 이 쪽을 노트와 확인 문제로 정리해 달라고 부탁합니다. 답하는 것은 데모용 가짜 에이전트입니다.', page, 6000);
    await pause(1600); // the caption's reading time
    await glideClick(page, 'main', composer);
    await expect(composer).toBeFocused();
    await park(page, 'main');
    await page.keyboard.type(QUESTION, { delay: typeDelay });
    await expect(composer).toHaveValue(QUESTION);
    await pause(500);
    await page.keyboard.press('Enter');
    await expect(answers).toHaveCount(1);
    const answer = answers.first();
    await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    const cardOf = (ordinal: number) => answer.locator(`[data-testid="proposal-card"][data-ordinal="${ordinal}"]`);
    const lineOf = (ordinal: number) => answer.locator(`[data-testid="proposal-line"][data-ordinal="${ordinal}"]`);
    await expect(answer.getByTestId('proposal-card')).toHaveCount(2);
    await expect(cardOf(0)).toHaveAttribute('data-kind', 'note');
    await expect(cardOf(1)).toHaveAttribute('data-kind', 'check');
    await pause(1600);

    // 2. The cards under the answer: the place chip is the paragraph this answer read, and marks it there; the check question's answer is folded.
    await chapter('답 아래에 노트 제안과 확인 문제 제안 카드가 섭니다. 자리 칩은 튜터가 이 답에서 읽은 문단이고, 확인 문제의 정답은 접혀 있습니다.', page, 6500);
    await cardOf(1).scrollIntoViewIfNeeded();
    await pause(1600);
    {
      const place = cardOf(0).getByTestId('proposal-place');
      await expect(place).toHaveText(/^1쪽\s¶\d+$/);
      await glideClick(page, 'main', await inView(place));
      await expect(page.getByTestId('cite-para').first(), 'the paragraph the note proposal is about, marked on the page').toBeVisible();
      await park(page, 'main');
      await pause(1600);
      await glideClick(page, 'main', await inView(cardOf(1).getByTestId('proposal-answer-toggle')));
      await expect(cardOf(1).getByTestId('proposal-answer-answer')).toHaveText(/^정답\s·\s.+/);
      await park(page, 'main');
    }
    await pause(2000);

    // 3. 노트로 저장: the note proposal becomes the paper's note, and its card the line that says so. The check question, not pressed, makes nothing.
    await chapter('노트로 저장을 누르면 그 자리의 노트가 됩니다. 누르지 않은 제안은 아무것도 저장하지 않습니다.', page, 5500);
    await pause(1600);
    await glideClick(page, 'main', await inView(cardOf(0).getByTestId('proposal-save')));
    await expect(lineOf(0)).toHaveAttribute('data-line', 'accepted');
    await expect(lineOf(0)).toContainText('노트로 저장했습니다');
    const madeNote = (await annotationRows(app, paperId)).find((r) => r.type === 'note' && r.deletedAt === null);
    expect(madeNote, 'the saved note: a page note naming the answer it came from').toMatchObject({ originMessageId: expect.any(String), anchor: { kind: 'pdf', precision: 'page', pageIndex: 0 } });
    const noteId = madeNote!.id;
    expect(await cardRows(app, paperId), 'the check question card, not pressed, made no card').toEqual([]);
    await park(page, 'main');
    await pause(2000);

    // 4. The note's mark beside its paragraph's first line: the line's chip goes to it, and the mark opens the note.
    await chapter('저장한 노트는 그 문단 첫 줄 옆에 노트 표지로 섭니다. 받음 줄의 칩을 누르면 그 노트로 가고, 표지를 누르면 노트가 열립니다.', page, 6500);
    await pause(1600);
    const mark = page.locator(`.pdfViewer [data-annot-mark="${noteId}"]`);
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnProbe).__learnAnnotations.drawn(0).find((d) => d.id === id)?.mark ?? null, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
    await glideClick(page, 'main', await inView(lineOf(0).getByTestId('proposal-made')));
    await expect(mark).toHaveClass(/is-flash/);
    await park(page, 'main');
    await pause(1600);
    {
      const box = (await mark.boundingBox())!;
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await glide(page, 'main', at.x, at.y);
      await pause(300);
      await page.mouse.click(at.x, at.y);
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      await expect(page.getByTestId('annot-pop-note')).toHaveValue(/핵심 정리/);
      await releasePointer(page, 'main');
    }
    await park(page, 'main');
    await pause(2000);
    await stage().focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('annot-pop')).toHaveCount(0);

    // 5. 문제로 저장: the check question becomes the paper's, with its answer and its page.
    await chapter('확인 문제 카드는 문제로 저장을 누르면 이 자료의 확인 문제가 됩니다. 문제와 정답, 그 쪽이 함께 남습니다.', page, 5500);
    await pause(1600);
    await glideClick(page, 'main', await inView(cardOf(1).getByTestId('proposal-save')));
    await expect(lineOf(1)).toHaveAttribute('data-line', 'accepted');
    await expect(lineOf(1)).toContainText('확인 문제로 저장했습니다');
    {
      const cards = await cardRows(app, paperId);
      expect(cards, 'one check question, on page 1').toHaveLength(1);
      expect(cards[0]).toMatchObject({ originMessageId: madeNote!.originMessageId, deletedAt: null, anchor: { kind: 'pdf', pageIndex: 0 } });
    }
    await park(page, 'main');
    await pause(2000);

    // 6. The 필기 칸: the check question at the top of its page with its answer folded, beside the saved note's row; 정답 보기 opens it.
    await chapter(`${accel('reader.showNotes')}로 필기 칸을 열면 확인 문제가 정답을 접은 채 그 쪽 맨 위에 섭니다. 정답 보기를 누르면 펼쳐집니다.`, page, 6500);
    await pause(1600);
    await chord('4', ['option', 'command'], 'reader.showNotes', async () => (await page.getByTestId('notes-pane').count()) > 0);
    await expect(page.getByTestId('notes-pane')).toBeVisible();
    const checkRow = page.locator('[data-testid="notes-row"][data-type="check"]');
    await expect(checkRow).toHaveCount(1);
    await expect(checkRow.locator('.cr-tail')).toHaveText('확인 문제');
    await expect(checkRow.getByTestId('card-fold-toggle')).toHaveText('정답 보기');
    await expect(page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`), 'the saved note\'s row').toBeVisible();
    await park(page, 'main');
    await pause(1600);
    await glideClick(page, 'main', await inView(checkRow.getByTestId('card-fold-toggle')));
    await expect(checkRow.getByTestId('card-fold-answer')).toHaveText(/^정답\s·\s.+/);
    await park(page, 'main');
    await pause(2200);

    // 7. The session exported from the palette: one Markdown file with the question, the answer and its cites, and what became of each proposal.
    await chapter(`${accel('app.palette')}의 세션 내보내기는 이 세션을 마크다운 파일 하나로 저장합니다. 질문과 답, 확인된 출처, 저장한 제안이 담깁니다. (저장 창의 답은 시험 도구가 미리 정해 둡니다)`, page, 8000);
    await pause(2000);
    fs.mkdirSync(exportDir, { recursive: true });
    const exported = path.join(exportDir, `${READ_TITLE} 세션.md`);
    await stubSaveDialog(app, exported);
    await stubShell(app);
    {
      const palette = await press('k', ['command'], 'app.palette', async () => (await page.getByTestId('palette').count()) > 0);
      await expect(page.getByTestId('palette')).toBeVisible();
      await afterKey(palette, 600);
      await page.keyboard.type('세션 내보내기', { delay: typeDelay });
      const item = page.locator('[data-testid="palette-item"][data-command-id="session.export"]');
      await expect(item).toBeVisible();
      await pause(900);
      await scriptedTag('스크립트로 재현');
      await glideClick(page, 'main', item);
      await expect(page.getByTestId('palette')).toHaveCount(0);
      await expect(page.getByTestId('export-session-done')).toBeVisible({ timeout: 15_000 });
      await scriptedTag(null);
    }
    await expect.poll(() => fs.existsSync(exported)).toBe(true);
    {
      const text = fs.readFileSync(exported, 'utf8');
      expect(text, 'the file has the question').toContain(QUESTION);
      expect(text, 'the answer\'s verified cite as a page').toMatch(/\(1쪽(?:\s¶\d+)?\)/);
      expect(text.match(/ — 저장함\n/g) ?? [], 'both proposals, each saved').toHaveLength(2);
    }
    await park(page, 'main');
    await pause(3500);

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
    for (const dir of [backups, restores, exportDir, materialDir]) fs.rmSync(dir, { recursive: true, force: true });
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
    const txt = outFile('m9b-demo.chapters.raw.txt');
    const json = outFile('m9b-demo.chapters.json');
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
            'm9b-demo.chapters.raw.txt': 'the raw recording (m9b-demo.mov / .mp4): ms / 1000 − offset; late on the trimmed file',
            'm9b-demo.final.* and its .chapters.txt/.json': 'the trimmed video that viewers watch: scripts/finish-demo.sh writes them, with the cut head and the Mac file length applied',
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
    record({ file: txt.rel, kind: 'data', description: 'M9b demo chapter list on the RAW recording timeline (the trimmed video has its own list from finish-demo.sh)' });
    record({ file: json.rel, kind: 'data', description: 'M9b demo chapters, offset, input, cursor, screen, display switch, notes' });
    mergeEnv({ displayModes: savedDisplayModes(), displaySwitch: display.result });
  }
  if (loss) return { lost: loss };
  expect.soft(overlayClashes, 'captions, the tag, the pill and the parked pointer keep clear of the sidebar\'s labels and tag chips and of the toasts').toEqual([]);
  // A demo longer than the fixed macOS recording lost its end: say so (the files above are written either way).
  if (IS_MAC && rec?.file) expect(demoSeconds, 'the demo fits the recording (RECORD_SECONDS)').toBeLessThanOrEqual(RECORD_SECONDS);
  return { lost: null };
}

test('M9b demo recording with chapters', { tag: '@demo' }, async () => {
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
  const json = outFile('m9b-demo.chapters.json').abs;
  try {
    const written = JSON.parse(fs.readFileSync(json, 'utf8')) as { notes: string[] };
    fs.writeFileSync(json, `${JSON.stringify({ ...written, notes: [...history, ...written.notes.filter((n) => !history.includes(n))] }, null, 2)}\n`);
  } catch {
    /* nothing written: the error below says it */
  }
  throw new Error(`the demo recording was lost every time: ${history.join(' | ')}`);
});
