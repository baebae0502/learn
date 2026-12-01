// @demo — a 3–4 minute screen recording of T1b, the tutor with several things at once (spec 17.4, "데모"): from a paper two stretches of text and one region
// of a figure gathered in the basket and asked with a question on one of them (the numbered chips, the bubble, the sent line); a lecture
// recording brought into the session with `@`; a question about the two materials (the paragraph chip and the time chip); the paragraph
// chip pressed (the paragraph marked), the recording's chip pressed (its tab at that sentence); a question whose answer went looking (the search
// chip, a place found and never read, 출처 없음) and asked again from the source text; ⌘K finding an earlier session; and the session pane with
// a session of several materials — with a chapter list (t1b-demo.chapters.raw.txt / .json; the trimmed video's own list comes from
// finish-demo.sh), a caption per chapter on screen (합니다체), and the chapters embedded in the video afterwards (scripts/finish-demo.sh on the
// server, scripts/record-demo-linux.sh on Linux). Elsewhere (Linux CI) the same script runs at 1/10 pace, unrecorded. The app runs as a test
// build (LEARN_E2E) with the fake agent (Claude Code is not installed for the recording), and reads PDF bodies as it does for a user
// (LEARN_TEXT_EXTRACTION=run). The M7a, M7b, M7c, T1a, M8a and M8b demos stay in git history (the M8b one: an audio recording, its transcript, the
// tutor beside it, 194.5 s). Each chapter's caption gets its reading time; this demo is measured on Linux at full pace (`demoSeconds` of the
// chapters JSON; the raw file is always 300 s).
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
  NativeInputNotPermitted, ROOT, bringAppToFront, importFiles, launch, nativeKeyCode, nativeKeystroke, osascriptLimits, rowByTitle, runMenuCommand, seedSessions,
  textExtraction, textIdle, tutorFakeScript, videoReady, waitImportIdle,
  type KeyModifier, type LaunchOptions, type Session,
} from '../e2e/helpers';
import { consentAndChoose, nextFakeScript } from '../e2e/tutor-helpers';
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
/** What the demo asks the tutor, in order (the search question is the words the fake agent looks for: it searches for what it is asked). */
const QUESTIONS = {
  basket: '이 신호 전달 내용을 짚어서 설명해 주세요.',
  one: '이 문장은 어떤 뜻인가요?',
  both: '자료 두 개를 하나씩 읽고 같이 정리해 주세요.',
  search: '신호 분자',
} as const;
/** The first passage's own question (the one line a chip carries). */
const ONE_LINE = '증폭은 어디서 일어나나요?';
/** The earlier sessions the palette and the session pane find: their first questions. */
const EARLIER = { alone: '신호 증폭은 어디서 일어나나요?', both: '신호 전달 노트와 강의를 함께 비교해 주세요' } as const;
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
  const restores = readableFolder(work, '복원 위치');
  // Folders under `work` may be left by an interrupted run; the CI home's are never reused.
  for (const dir of [backups, restores]) if (dir.startsWith(work)) fs.rmSync(dir, { recursive: true, force: true });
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
    const app = s.app;
    onRestore('the app (closing it)', () => app.close().catch(() => {}));
    const page = s.page;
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
    await consentAndChoose(page, 'fake');
    // The two earlier sessions of the paper that ⌘K and the session pane find (their first questions are EARLIER's): one of the paper alone,
    // three days ago, and one of the paper and the lecture, yesterday. Written through the hook that seeds sessions, before the recording.
    {
      const paper = (await rowByTitle(page, READ_TITLE).getAttribute('data-item-id'))!;
      const lectureItem = (await rowByTitle(page, LECTURE_TITLE).getAttribute('data-item-id'))!;
      const base = { itemId: paper, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0 } as const;
      const day = 24 * 3_600_000;
      await seedSessions(app, { ...base, questions: [EARLIER.alone], startedAt: new Date(Date.now() - 3 * day).toISOString() });
      await seedSessions(app, { ...base, materials: [lectureItem], questions: [EARLIER.both], startedAt: new Date(Date.now() - day).toISOString() });
    }
    await tutorFakeScript(app, 'passages');
    await park(page, 'main');
    if (GRAB) {
      const x11 = await startX11Recording(GRAB, 't1b-demo', 'T1b demo (Linux, Pretendard, no native chrome)', RECORD_SECONDS + 120);
      recordingStartMs = Date.now(); // ffmpeg has opened the screen and its file
      rec = x11;
      stopRec = () => x11.stop();
    } else if (plan.capture === 'screencast') {
      // The last resort: the main window's page through CDP (no native chrome, menus, sheets or Finder in it).
      const cast = await startScreencast(page, 't1b-demo', 'T1b demo: the main window page only (CDP screencast)');
      recordingStartMs = Date.now();
      stopRec = () => cast.stop();
      notes.push('the recording is the main window page only (CDP screencast): screencapture was lost three times');
    } else {
      rec = startRecording(RECORD_SECONDS, 't1b-demo', 'T1b demo (3–4 min)');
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
      'the paper is the demo\'s own PDF (printed before the recording) and the lecture its 60-second video with the Korean subtitle file, both imported before the recording; the consent to the tutor and the fake agent\'s choice are given before it, and two earlier sessions of the paper (one of it alone, one of it and the lecture) are written before it through the test hook that seeds sessions; the fake agent answers throughout (Claude Code is not installed for the recording: the panel\'s band says it is a fake) and a test hook sets the fake\'s script before each question (its captions say what each answer is); the stretches of text and the region are dragged with Playwright\'s mouse (on macOS the system cursor is warped along each drag, not posted: a posted event would end it), ⌃⌘2 and ⌘K are keys (the menu items on Linux), ⌥⌘5 is the menu item\'s own click on Linux; the questions are typed and the rest is clicked by the pointer; the app stays open throughout',
    );
    const shownTab = () => page.locator('[data-testid="tab"][aria-selected="true"]').getAttribute('data-item-id');
    const mode = () => page.getByTestId('inspector').getAttribute('data-mode');
    const videoNow = () => page.evaluate(() => window.__learnVideo!.state());
    const composer = page.getByTestId('tutor-input');
    const answers = page.getByTestId('tutor-answer');
    const chips = page.getByTestId('passage-chip');
    const typeDelay = Math.round(110 * PACE);
    const accel = (id: CommandId) => key(commandById(id).accelerator!);
    /** The playhead is within `ms` of `at` (a seek lands on a frame). */
    const atTime = (at: number, within = 400) => expect.poll(async () => Math.abs(((await videoNow())?.timeMs ?? -1e9) - at), { message: `the reader near ${at} ms`, timeout: 15_000 }).toBeLessThan(within);
    /** The pointer rests on a chip's right third: its label stays clear of the drawn pointer, and its tooltip still comes. */
    const hoverRightThird = async (target: Locator) => {
      const box = (await target.boundingBox())!;
      await glide(page, 'main', box.x + (box.width * 5) / 6, box.y + box.height / 2);
    };
    /** A question typed into the composer (the pointer parked away from it) and sent with ↩; returns the answer's place. */
    const ask = async (text: string) => {
      const before = await answers.count();
      await glideClick(page, 'main', composer);
      await park(page, 'main');
      await page.keyboard.type(text, { delay: typeDelay });
      await expect(composer).toHaveValue(text);
      await pause(800);
      await page.keyboard.press('Enter');
      await expect(answers).toHaveCount(before + 1);
      const answer = answers.last();
      await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
      return answer;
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
    /** A stretch of the page selected by dragging from the start of `from` to the end of `to`; waits for the chip. */
    const selectByDrag = async (pageNo: number, from: string, to: string) => {
      const before = await chips.count();
      const a = await textBox(pageNo, from);
      const b = await textBox(pageNo, to);
      expect(a && b, `"${from}" and "${to}" are in page ${pageNo}'s text layer`).toBeTruthy();
      await dragBetween({ x: a!.left + 0.5, y: (a!.top + a!.bottom) / 2 }, { x: b!.right - 0.5, y: (b!.top + b!.bottom) / 2 });
      await expect(chips).toHaveCount(before + 1);
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    };
    /** The page field gone to a page, typed by the pointer and ↩. */
    const goToPage = async (n: number) => {
      const field = page.getByTestId('pdf-page-field');
      await glideClick(page, 'main', field);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(String(n), { delay: typeDelay });
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', String(n));
      await expect(page.locator(`.pdfViewer .page[data-page-number="${n}"] canvas`)).toBeVisible();
      await park(page, 'main');
    };
    /** A material taken into the session with `@`: the query typed, its row pressed. */
    const addWithAt = async (query: string, title: string) => {
      await glideClick(page, 'main', composer);
      await park(page, 'main');
      await page.keyboard.type(`@${query}`, { delay: typeDelay });
      const picker = page.getByTestId('material-picker');
      await expect(picker).toBeVisible();
      const row = page.getByTestId('material-option').filter({ hasText: title });
      await expect(row).toHaveCount(1);
      await pause(1800); // the picker's rows, read
      await glideClick(page, 'main', row);
      await expect(page.getByTestId('material-chip').filter({ hasText: 'B' })).toHaveCount(1);
      await expect(composer).toHaveValue('');
    };
    const paperId = (await rowByTitle(page, READ_TITLE).getAttribute('data-item-id'))!;
    const lectureId = (await rowByTitle(page, LECTURE_TITLE).getAttribute('data-item-id'))!;
    const chipOf = (key: string) => page.locator(`[data-testid="material-chip"][data-key="${key}"]:visible`);

    // 1. The paper opened, the right panel turned to the tutor with ⌃⌘2; two stretches of text dragged, a region of the figure drawn: three chips.
    await chapter('논문을 열고 구간 두 곳과 그림 영역 하나를 골라 질문 바구니에 모읍니다. 고른 것은 칩이 되어 질문에 붙습니다. (끌어서 고르는 동작은 시험 도구의 마우스입니다)', page, 8000);
    await pause(4000); // the caption's reading time
    {
      const row = rowByTitle(page, READ_TITLE);
      const box = (await row.boundingBox())!;
      await glide(page, 'main', box.x + box.width / 2, box.y + box.height / 2);
      await pause(300);
      await row.dblclick();
      await releasePointer(page, 'main');
    }
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span').first()).toBeVisible();
    await park(page, 'main');
    await pause(1500);
    const turned = await press('2', ['control', 'command'], 'view.inspectorTutor', async () => (await mode()) === 'tutor');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await afterKey(turned, 1800);
    await selectByDrag(1, '세포는 주변 환경', '세포막을 통과하지');
    await pause(1500);
    await selectByDrag(1, '신호 전달의 핵심은 증폭', '이끌어 낼 수 있다');
    await pause(1500);
    await goToPage(2);
    await pause(800);
    {
      await glideClick(page, 'main', page.getByTestId('attach-region'));
      await expect(page.getByTestId('region-bar')).toBeVisible();
      await pause(1500);
      const first = (await textBox(2, '수용체 (GPCR)'))!;
      const last = (await textBox(2, 'PKA'))!;
      const caption = (await textBox(2, '그림 1.'))!;
      const before = await chips.count();
      await dragBetween({ x: first.left - 40, y: first.top - 22 }, { x: last.right + 45, y: caption.bottom + 10 });
      await expect(chips).toHaveCount(before + 1);
      await expect(page.getByTestId('region-bar')).toHaveCount(0);
    }
    await expect(chips).toHaveCount(3);
    await park(page, 'main');
    await pause(5500);

    // 2. A line of question on the first chip, the question itself; the numbered chips, the bubble with its quotes, the sent line.
    await nextFakeScript(page, app, 'passages');
    await chapter('붙인 것마다 한 줄 질문을 달 수 있습니다. 보내면 번호 칩이 말풍선에 그대로 남고, 보낸 범위 줄이 구간과 그림이 몇 개 갔는지 보여 줍니다.', page, 8000);
    await pause(4000); // the caption's reading time
    {
      await glideClick(page, 'main', chips.first().getByTestId('passage-chip-body'));
      await expect(page.getByTestId('passage-question-input')).toBeFocused();
      await park(page, 'main');
      await page.keyboard.type(ONE_LINE, { delay: typeDelay });
      await pause(600);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('passage-question')).toHaveCount(0);
      await expect(chips.first().getByTestId('passage-chip-body')).toContainText(ONE_LINE.slice(0, 6));
      await pause(2500);
    }
    const basket = await ask(QUESTIONS.basket);
    await expect(chips).toHaveCount(0);
    const bubble = page.getByTestId('tutor-question').last();
    await expect(bubble.getByTestId('bubble-passage')).toHaveCount(3);
    await expect(bubble.getByTestId('bubble-passage-question')).toHaveCount(1);
    await expect(page.getByTestId('sent-scope').last()).toContainText(/구간\s2/);
    await expect(page.getByTestId('sent-scope').last()).toContainText(/그림\s1/);
    await bubble.scrollIntoViewIfNeeded();
    await park(page, 'main');
    await pause(6000);
    const sentLine = page.getByTestId('sent-scope').last();
    await hoverRightThird(sentLine);
    await pause(4500);
    expect(await basket.getByTestId('cite-chip').count()).toBeGreaterThan(0);

    // 3. @ brings the lecture recording into the session as its second material.
    await chapter('질문 칸에서 @를 누르고 이름을 쓰면 강의 녹화를 이 세션의 두 번째 자료로 더할 수 있습니다. 더한 자료는 자료 줄에 B로 나옵니다.', page, 8000);
    await pause(4000); // the caption's reading time
    await addWithAt('수송', LECTURE_TITLE);
    await expect(chipOf('B')).toBeVisible();
    await park(page, 'main');
    await pause(5000);

    // 4. One question about the two materials: the answer's paragraph chip and its time chip.
    await nextFakeScript(page, app, 'materials');
    await chapter('두 자료를 묶어 물으면 튜터가 자료마다 읽고 답합니다. 문단 인용은 ‘A 2쪽 ¶1’ 같은 문단 칩, 강의 녹화는 ‘B 0:12’ 같은 시간 칩이 됩니다.', page, 8000);
    await pause(4000); // the caption's reading time
    const both = await ask(QUESTIONS.both);
    const paraChip = both.locator('[data-testid="cite-chip"][data-key="A"][data-para="1"]');
    const timeChip = both.locator('[data-testid="cite-chip"][data-key="B"][data-time]');
    await expect(paraChip).toHaveAttribute('data-cite', 'go');
    await expect(timeChip).toHaveAttribute('data-cite', 'go');
    await paraChip.scrollIntoViewIfNeeded();
    await park(page, 'main');
    await pause(3000);

    // 5. The two kinds of chip: the paragraph's and the recording's time, each with the tooltip that says where it goes.
    await chapter('문단 칩은 자료 글자와 쪽 · 문단 번호를, 시간 칩은 자료 글자와 시각을 보여 줍니다. 칩 위에 올리면 어느 자료의 어디로 가는지 말해 줍니다.', page, 7500);
    await pause(4000); // the caption's reading time
    await hoverRightThird(paraChip);
    await pause(3000);
    await hoverRightThird(timeChip);
    await pause(3500);

    // 6. The paragraph chip pressed: the page of the paper goes into view with that paragraph marked.
    await chapter('문단 칩을 누르면 논문이 그 문단으로 가서 문단의 줄만 잠시 칠해 보여 줍니다. 칠이 맞지 않으면 쪽 둘레만 보입니다.', page, 7000);
    await pause(4000); // the caption's reading time
    await glideClick(page, 'main', paraChip);
    await expect(page.getByTestId('cite-para').first()).toBeVisible();
    await park(page, 'main');
    await pause(3000);
    await expect(page.getByTestId('cite-para')).toHaveCount(0, { timeout: 8000 });
    await pause(2500);

    // 7. The recording's chip pressed: its tab opens at that sentence.
    await chapter('녹화 칩을 누르면 그 강의의 탭이 열리고 그 문장의 처음으로 갑니다. 세션은 그대로 따라옵니다.', page, 7000);
    await pause(4000); // the caption's reading time
    await glideClick(page, 'main', timeChip);
    await expect.poll(shownTab).toBe(lectureId);
    await videoReady(page);
    await atTime(11_000, 1500);
    await expect(page.locator('[data-testid="cue-row"][data-current="true"]')).toHaveCount(1);
    await park(page, 'main');
    await pause(6000);
    await glideClick(page, 'main', page.locator(`[data-testid="tab"][data-item-id="${paperId}"]`));
    await expect.poll(shownTab).toBe(paperId);
    await park(page, 'main');
    await pause(1200);

    // 8. A question the tutor answers by searching: the search chip, and the place it found and never read.
    await nextFakeScript(page, app, 'search');
    await chapter('튜터가 자료 안을 찾아 보면 찾기 칩이 남습니다. 찾은 곳은 단서일 뿐이어서, 읽지 않고 인용한 곳은 ‘출처 없음’이 됩니다.', page, 7500);
    await pause(4000); // the caption's reading time
    const searched = await ask(QUESTIONS.search);
    const found = searched.locator('[data-testid="tool-chip"][data-kind="search"]');
    await expect(found).toHaveCount(1);
    const unread = searched.getByTestId('cite-chip').filter({ hasText: '출처 없음' });
    await expect(unread.first()).toBeVisible();
    await found.scrollIntoViewIfNeeded();
    await park(page, 'main');
    await pause(3000);
    await hoverRightThird(found);
    await pause(3500);
    await unread.first().scrollIntoViewIfNeeded();
    await hoverRightThird(unread.first());
    await pause(3500);

    // 9. The place that was not confirmed, asked again from the source text.
    await nextFakeScript(page, app, 'materials');
    await chapter('‘원문 근거로 다시 묻기’를 누르면 튜터가 그 문단과 시각의 원문을 먼저 읽고 다시 답합니다. (가짜 에이전트가 정해 둔 답을 돌려줍니다)', page, 7500);
    await pause(4000); // the caption's reading time
    const reground = page.getByTestId('tutor-reground').last();
    await reground.scrollIntoViewIfNeeded();
    await pause(1200);
    const asked = await answers.count();
    await glideClick(page, 'main', reground);
    await expect(answers).toHaveCount(asked + 1);
    await expect(answers.last()).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await expect(page.getByTestId('tutor-question').last()).toContainText('먼저 읽고 다시 답해 주세요');
    await park(page, 'main');
    await pause(6500);

    // 10. ⌘K: the earlier sessions found by a word of their first questions; the one of two materials opened.
    await chapter(`${accel('app.palette')}로 지난 세션을 찾습니다. 질문의 낱말로 찾으면 세션 줄에 자료가 몇 개였는지도 나옵니다. (가짜 에이전트의 세션은 그 이름이 붙습니다)`, page, 8000);
    await pause(4000); // the caption's reading time
    const palette = await press('k', ['command'], 'app.palette', async () => (await page.getByTestId('palette').count()) > 0);
    await expect(page.getByTestId('palette')).toBeVisible();
    await afterKey(palette, 1000);
    await page.keyboard.type('증폭', { delay: typeDelay });
    const rows = page.getByTestId('palette-session');
    await expect(rows.filter({ hasText: EARLIER.alone })).toHaveCount(1);
    await park(page, 'main');
    await pause(4500);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('신호 전달', { delay: typeDelay });
    const several = rows.filter({ hasText: EARLIER.both });
    await expect(several).toHaveCount(1);
    await pause(3500);
    await glideClick(page, 'main', several);
    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect(page.getByTestId('tutor-question').first()).toContainText(EARLIER.both);
    await park(page, 'main');
    await pause(5000);

    // 11. The session pane: a session of several materials and its materials row.
    await chapter(`${accel('reader.showSessions')}로 세션 칸을 열면 이 논문이 든 세션이 모두 나옵니다. 자료가 여럿인 세션은 아이콘과 ‘자료 N개’로 알아볼 수 있습니다.`, page, 8000);
    await pause(4000); // the caption's reading time
    const pane = await press('5', ['option', 'command'], 'reader.showSessions', async () => (await page.getByTestId('reader-sessions').count()) > 0);
    await expect(page.getByTestId('reader-sessions').getByTestId('session-row')).toHaveCount(3);
    await afterKey(pane, 1500);
    // The fake agent's rows keep its flask however many materials they hold; what says the count is the row's tooltip and description.
    const multi = page.getByTestId('reader-sessions').getByTestId('session-row').filter({ hasText: EARLIER.both });
    await expect(multi).toHaveCount(1);
    await expect(multi).toHaveAccessibleDescription(/자료\s2개$/);
    await hoverRightThird(multi);
    await expect(page.getByTestId('session-tip')).toContainText('자료 2개');
    await pause(4500);
    await park(page, 'main');
    await expect(chipOf('B')).toBeVisible();
    await pause(8000);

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
    for (const dir of [backups, restores, materialDir, lectureDir]) fs.rmSync(dir, { recursive: true, force: true });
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
    const txt = outFile('t1b-demo.chapters.raw.txt');
    const json = outFile('t1b-demo.chapters.json');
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
            't1b-demo.chapters.raw.txt': 'the raw recording (t1b-demo.mov / .mp4): ms / 1000 − offset; late on the trimmed file',
            't1b-demo.final.* and its .chapters.txt/.json': 'the trimmed video that viewers watch: scripts/finish-demo.sh writes them, with the cut head and the Mac file length applied',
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
    record({ file: txt.rel, kind: 'data', description: 'T1b demo chapter list on the RAW recording timeline (the trimmed video has its own list from finish-demo.sh)' });
    record({ file: json.rel, kind: 'data', description: 'T1b demo chapters, offset, input, cursor, screen, display switch, notes' });
    mergeEnv({ displayModes: savedDisplayModes(), displaySwitch: display.result });
  }
  if (loss) return { lost: loss };
  expect.soft(overlayClashes, 'captions, the tag, the pill and the parked pointer keep clear of the sidebar\'s labels and tag chips and of the toasts').toEqual([]);
  // A demo longer than the fixed macOS recording lost its end: say so (the files above are written either way).
  if (IS_MAC && rec?.file) expect(demoSeconds, 'the demo fits the recording (RECORD_SECONDS)').toBeLessThanOrEqual(RECORD_SECONDS);
  return { lost: null };
}

test('T1b demo recording with chapters', { tag: '@demo' }, async () => {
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
  const json = outFile('t1b-demo.chapters.json').abs;
  try {
    const written = JSON.parse(fs.readFileSync(json, 'utf8')) as { notes: string[] };
    fs.writeFileSync(json, `${JSON.stringify({ ...written, notes: [...history, ...written.notes.filter((n) => !history.includes(n))] }, null, 2)}\n`);
  } catch {
    /* nothing written: the error below says it */
  }
  throw new Error(`the demo recording was lost every time: ${history.join(' | ')}`);
});
