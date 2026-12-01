// @m8b — M8b's screens in light and dark on macOS, for the design critique's light and dark frames (M8b spec 15 ①–⑥): a window shot of
// each (screencapture: the traffic lights, the sidebar's vibrancy, the window as a Mac shows it). Linux runs the file too and takes the
// page instead. The states are staged with the fake agent as the tour's M8b scenes stage them (tests/e2e/visual/tour.spec.ts), without its
// baselines: the video and the audio are the real ones and the clock is the real one.
//
// Beside the states of the mockups, two the mockups never had: a time chip whose revision cannot be found (its tooltip says so) and the ⌘/
// sheet opened from an audio reader (the 오디오 group, no full-screen and no frame line). Beside the pictures: the real playback of the
// seven audio formats (the clock must advance: m8b-audio-playback.json) and the thumbnail of a frame taken from a decoded video frame
// (m8b-frame-thumb: the hardware decoder's picture on the canvas).
//
// The pictures are taken in the window the display gives (1024 × 684 on the macOS runner, where the tutor is narrowed). Each description
// gives the window and what of the state the window cannot hold in view. A group shares a launch, and a group that fails leaves the
// others' pictures. A picture waits for a settled frame: no caret, the pointer parked where nothing hovers (a hover's picture waits one
// frame after the pointer came, for its bubble to be drawn), no tooltip, no toast from a step before, the fonts loaded and every
// animation that ends ended.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import {
  FIXTURES, closeReaderTab, closeSheet, displayRoom, drag, dropSource, expectWindow, importPaths, launch, mainWindow, runMenuCommand, seedSessions, showItemPanel, stageState, tutorFakeLog, tutorFakeScript, videoReady,
  videoState, type Session,
} from '../e2e/helpers';
import { consentAndChoose, nextFakeScript } from '../e2e/tutor-helpers';
import { EVIDENCE_ROOT, IS_MAC, focusApp, movePointer, nativeWindowShot, outFile, pageShot, record, writeJson } from './capture';

const TAG = { tag: '@m8b' };
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
const TONE = path.join(FIXTURES, 'tone-5s.wav');
const NOSUBS_VIDEO = path.join(FIXTURES, 'sample-h264-aac.mp4');
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const EN = path.join(FIXTURES, 'lecture-60s.en.vtt');
const UNPAIRED = path.join(FIXTURES, 'notes.ko.srt');
type Theme = 'light' | 'dark';
const THEMES: readonly Theme[] = ['light', 'dark'];
/** The seven audio formats of spec 3.1 by their fixtures: each is played, and its clock must advance. */
const AUDIO_FILES = ['lecture-60s.mp3', 'lecture-60s.m4a', 'tone-5s.wav', 'tone-5s-opus.ogg', 'tone-5s-vorbis.ogg', 'tone-5s.flac', 'tone-5s.aac'] as const;
/** While a picture is taken: screencapture draws the caret wherever its blink is (a page shot hides it itself). */
const NO_CARET = '*, *::before, *::after { caret-color: transparent !important; }';
/** Two sentences of the Korean track overlap here (4–8 s and 7–10.5 s): a two-line sentence and two current rows. */
const OVERLAP_MS = 7500;
/** The widths of spec 15 ②: the tutor starts to shrink under 1060, the reader keeps 440 at 1024, and 960 folds the sidebar for the tutor. */
const WIDTHS = [1060, 1024, 960] as const;

interface M8bSession extends Session {
  dir: string;
}

/** A window in the size the display gives it, the page following the theme pref through nativeTheme (no emulation), as on a user's Mac. */
async function launchM8b(dir?: string): Promise<M8bSession> {
  const own = dir === undefined;
  const root = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m8b-shots-'));
  let s: Session;
  try {
    s = await launch(path.join(root, 'library'), path.join(root, 'userdata'), { env: { LEARN_E2E_SETTINGS: '', TZ: 'Asia/Seoul' }, colorScheme: null });
  } catch (e) {
    if (own) fs.rmSync(root, { recursive: true, force: true });
    throw e;
  }
  const t: M8bSession = Object.assign(s, { dir: root });
  if (IS_MAC) {
    await focusApp(t.app);
    // The real pointer on the spot the other suites park it on, so a later activation of the window hovers nothing it left.
    await movePointer(512, 620);
  }
  return t;
}

async function closeM8b(s: M8bSession): Promise<void> {
  await s.app.close().catch(() => {});
  fs.rmSync(s.dir, { recursive: true, force: true });
}

async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
}

const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
const MEDIA = '[data-testid="tab-panel"][data-active="true"] :is([data-testid="video"], [data-testid="audio"])';
const seek = (page: Page, ms: number) => page.evaluate(([sel, m]) => void (document.querySelector<HTMLMediaElement>(sel as string)!.currentTime = (m as number) / 1000), [MEDIA, ms] as const);
const noMenu = (page: Page) => expect(page.getByRole('menu')).toHaveCount(0);
const tutorInput = (page: Page) => page.getByTestId('tutor-input');
/** The reader's stage, a video's or an audio's. */
const stageOf = (page: Page) => page.locator('[data-testid="video-stage"], [data-testid="audio-stage"]');
const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** The media's time near `ms` (a seek lands on a frame). */
const atTime = (page: Page, ms: number) => expect.poll(async () => Math.abs(((await videoState(page))?.timeMs ?? -1e9) - ms), { message: `the media at ${ms} ms` }).toBeLessThan(300);

/** The pointer (Playwright's, which is the page's hover) in the window's bottom-right corner, over nothing that hovers. */
async function park(page: Page): Promise<void> {
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  await page.mouse.move(w - 1, h - 1);
}

/** macOS: the app in front, so the traffic lights are in their active colours. Before the pointer is parked: a window made active may get a mouse-moved event. */
async function front(s: Session): Promise<void> {
  if (IS_MAC) await focusApp(s.app);
}

/** The fonts loaded, every running animation that ends ended (a toast's rise), then two frames painted. An animation not ended after 3 s is not waited for longer. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ending = document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    await Promise.race([Promise.all(ending.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 3000))]);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
}

/** What a state is about, by name: each must be wholly in view (inside the window and every box that clips it), or the description says so. */
type Subject = readonly [string, Locator];

/** Whether every element `loc` matches is inside the window and inside each ancestor that clips it (a scrolled column cuts it). */
const inView = (loc: Locator): Promise<boolean> =>
  loc.evaluateAll((els) =>
    els.length > 0 &&
    els.every((el) => {
      const r = el.getBoundingClientRect();
      let box = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
      for (let a = el.parentElement; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const b = a.getBoundingClientRect();
        box = { top: Math.max(box.top, b.top), left: Math.max(box.left, b.left), bottom: Math.min(box.bottom, b.bottom), right: Math.min(box.right, b.right) };
      }
      return r.top >= box.top - 1 && r.left >= box.left - 1 && r.bottom <= box.bottom + 1 && r.right <= box.right + 1;
    }),
  );

/** The window as the picture has it, and the subjects the window cannot hold in view. */
async function where(page: Page, subjects: readonly Subject[]): Promise<string> {
  const size = await page.evaluate(() => `window ${innerWidth}×${innerHeight}`);
  const cut: string[] = [];
  for (const [name, loc] of subjects) if (!(await inView(loc))) cut.push(name);
  return cut.length > 0 ? `${size}; not wholly in view at this window: ${cut.join(', ')}` : size;
}

interface Shot {
  /** m8b-<name>-<theme>. */
  name: string;
  what: string;
  subjects: readonly Subject[];
  /** false: the caller brought the app to the front before staging (a toast's 5 s). */
  front?: boolean;
  /** false: the caller put the pointer where the state needs it (a hover's bubble). */
  park?: boolean;
  /** The state is a toast. */
  toast?: boolean;
}

/**
 * The state on screen, settled, in pictures: on macOS the window (screencapture; a failed one is a soft failure) and then the page, as
 * the other suites take both; elsewhere the page. The state itself is the caller's to have checked.
 */
async function shoot(s: Session, theme: Theme, shot: Shot): Promise<string | null> {
  const { app, page } = s;
  if (shot.toast !== true) await expect(page.locator('[data-pane="toasts"] .toast'), 'no toast left from a step before').toHaveCount(0, { timeout: 12_000 });
  if (shot.front !== false) await front(s);
  if (shot.park !== false) {
    await park(page);
    await expect(page.getByRole('tooltip'), 'no tooltip in the picture').toHaveCount(0);
  }
  const name = `m8b-${shot.name}-${theme}`;
  const style = await page.addStyleTag({ content: NO_CARET });
  let windowFile: string | null = null;
  try {
    await settle(page);
    const description = `M8b ${shot.what} — ${theme}; ${await where(page, shot.subjects)}`;
    if (IS_MAC) {
      const entry = await nativeWindowShot(app, name, description, { focus: false });
      expect.soft(entry.file, `${name}: the window shot (${entry.error ?? 'no error'})`).not.toBeNull();
      windowFile = entry.file ?? null;
    }
    const pageEntry = await pageShot(page, name, description);
    lastPageShot = pageEntry.file;
  } finally {
    await style.evaluate((el) => (el as Element).remove());
  }
  return windowFile;
}

/** The page shot of the last picture `shoot` took: it shows the sidebar's material as transparent pixels (alpha 0), which the window shot holds composited. */
let lastPageShot: string | null = null;

/** What the transcript's scroll bar gutter looks like, per shot: measured in the page, and on a Mac sampled from the window shot (m8b-scroll-track.json). */
const scrollTracks: Record<string, unknown> = {};

/**
 * The transcript's classic scroll bar over the sidebar's vibrancy material (carry-over from M8a's Mac critique: the track was an opaque band; the fix
 * is \`scrollbar-color: <thumb> transparent\`). The gutter must be there (a bar drawn at all: the workflow's "Always show scroll bars"), and on a Mac the
 * track's pixels, sampled low in the list where no thumb stands, must match the material beside the list. Linux has no material: it records the
 * gutter and the colours it has, and asserts only the gutter.
 */
async function scrollTrackShot(s: Session, theme: Theme, kind: string): Promise<void> {
  const { page } = s;
  const geometry = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="transcript"]')!;
    const r = el.getBoundingClientRect();
    return { gutter: el.offsetWidth - el.clientWidth, overflow: el.scrollHeight - el.clientHeight, left: r.left, right: r.right, top: r.top, height: r.height, w: innerWidth, h: innerHeight };
  });
  expect(geometry.overflow, 'the transcript overflows, so its bar is drawn').toBeGreaterThan(0);
  expect(geometry.gutter, 'a classic scroll bar is drawn (the gutter is not 0)').toBeGreaterThan(0);
  await page.getByTestId('transcript').evaluate((el) => void (el.scrollTop = 0));
  // The focus a closed menu returned to a button would keep its tooltip in the picture.
  await blur(page);
  await park(page);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const file = await shoot(s, theme, { name: `${kind}-transcript-scrollbar`, what: `the long transcript with its classic scroll bar over the sidebar material (the track must be transparent; gutter ${geometry.gutter} px)`, subjects: [['the transcript', page.getByTestId('transcript')]] });
  const entry: Record<string, unknown> = { ...geometry, window: file };
  if (file !== null) {
    // The material point is one the page shot shows as material (alpha 0), looked for in the strip left of the list (the sidebar's padding), at
    // the sampled height; the window shot is read at the same point through its frame offset (its scale is the display's, its margin what is
    // left of its width), and a point read as [0, 0, 0] is no sample of the material: it is asserted not to be (the positive control).
    const probe = { rel: `data:image/png;base64,${fs.readFileSync(path.join(EVIDENCE_ROOT, file)).toString('base64')}`, pageRel: lastPageShot === null ? null : `data:image/png;base64,${fs.readFileSync(path.join(EVIDENCE_ROOT, lastPageShot)).toString('base64')}`, g: geometry };
    const sampled = await page.evaluate(async ({ rel, pageRel, g }) => {
      const load = async (src: string) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return { img, ctx };
      };
      const win = await load(rel);
      const scale = devicePixelRatio;
      const marginX = Math.max(0, (win.img.naturalWidth - g.w * scale) / 2);
      const top = win.img.naturalHeight - g.h * scale - marginX;
      const at = (x: number, y: number) => [...win.ctx.getImageData(Math.round(marginX + x * scale), Math.round(top + y * scale), 1, 1).data.slice(0, 3)];
      const y = g.top + g.height * 0.85;
      let materialAt: number | null = null;
      if (pageRel !== null) {
        const shown = await load(pageRel);
        for (let x = Math.floor(g.left) - 1; x >= 1; x--) {
          if (shown.ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data[3] === 0) {
            materialAt = x;
            break;
          }
        }
      }
      return { track: at(g.right - g.gutter / 2, y), material: at(materialAt ?? g.left - 5, y), materialAt, scale, marginX };
    }, probe);
    // The positive control fails with its reason when it has nothing to look at: a window shot with no page shot beside it, or a page shot with no
    // transparent point in the strip left of the list, is no control (Task 20 part A's review; it was skipped silently).
    expect(
      sampled.materialAt,
      probe.pageRel === null ? 'the control needs a page shot beside the window shot, and none was taken' : 'the control found no transparent point (the material) in the strip left of the list in the page shot',
    ).not.toBeNull();
    expect(sampled.material, 'the material beside the list is sampled where the page shot shows it (not [0, 0, 0])').not.toEqual([0, 0, 0]);
    const distance = Math.max(...sampled.track.map((v: number, i: number) => Math.abs(v - sampled.material[i]!)));
    // Recorded, not asserted: in dark the material (#383838) and an opaque classic track (#2B2B2B) differ by only 13 a
    // channel, so no fixed threshold tells them apart before a Mac run has been read; the controller judges the shot and
    // these numbers.
    entry['sampled'] = { ...sampled, distance };
  }
  scrollTracks[`${kind}-${theme}`] = entry;
  writeJson('m8b-scroll-track.json', { platform: `${process.platform}-${process.arch}`, tracks: scrollTracks }, 'M8b: the transcript scroll bar gutter and, on a Mac, the track\'s pixels against the sidebar material beside it');
}

/** The state in light, then in dark; `check` holds before each picture (the state is still there after the theme changed). */
async function shootBoth(s: Session, shot: Shot, check: () => Promise<void> = async () => {}): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(s.page, theme);
    await check();
    await shoot(s, theme, shot);
  }
}

/**
 * A hover's picture: the pointer comes to `target`, the tooltip is open, and one more frame is waited for after it — the bubble of a
 * hover drew late once (m8a's scrubber-hover), and a picture taken the frame the tooltip appeared caught it half drawn.
 */
async function shootHover(s: Session, theme: Theme, shot: Omit<Shot, 'park' | 'front'>, target: Locator): Promise<void> {
  const { page } = s;
  await front(s);
  await park(page);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await setTheme(page, theme);
  await expect(async () => {
    await target.hover();
    await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await nextFrame(page);
  await shoot(s, theme, { ...shot, park: false, front: false });
}

/** The state's hover picture in light, then in dark. */
async function shootHoverBoth(s: Session, shot: Omit<Shot, 'park' | 'front'>, target: () => Locator): Promise<void> {
  for (const theme of THEMES) await shootHover(s, theme, shot, target());
  await park(s.page);
}

/** A window's content size, within what the display holds. */
async function resize(s: Session, width: number, height?: number): Promise<void> {
  const win = await mainWindow(s.app);
  const h = height ?? (await win.evaluate((w) => w.getContentSize()[1]!));
  await win.evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [width, h] as const);
  await expect.poll(() => s.page.evaluate(() => innerWidth)).toBeGreaterThanOrEqual(width - 2);
}

const rowOf = (page: Page, id: string) => page.locator(`[data-testid="item-row"][data-item-id="${id}"]`);
async function openById(page: Page, id: string): Promise<void> {
  const row = rowOf(page, id);
  await row.scrollIntoViewIfNeeded();
  await row.dblclick();
}

/** `file` imported, opened and ready; `subtitles`: the Korean track attached (and its search enabled). */
async function openMedia(s: Session, file: string, subtitles: boolean): Promise<string> {
  const [item] = await importPaths(s.page, [file]);
  await openById(s.page, item!.id);
  await videoReady(s.page);
  if (subtitles) {
    const attached = await s.page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [KO] });
    expect(attached.ok).toBe(true);
    await expect(s.page.getByTestId('transcript-search')).toBeEnabled();
  }
  return item!.id;
}

/** 동의 and the fake agent chosen, the tutor shown. */
async function showTutor(s: Session): Promise<void> {
  await consentAndChoose(s.page, 'fake');
  await runMenuCommand(s.app, 'view.inspectorTutor');
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
}

/** A question typed and sent with ↩, its answer waited for. */
async function ask(page: Page, text: string): Promise<Locator> {
  await expect(tutorInput(page)).toBeEditable();
  await tutorInput(page).click();
  await page.keyboard.insertText(text);
  await expect(tutorInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
  const answer = page.getByTestId('tutor-answer').last();
  await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
  await blur(page);
  return answer;
}

/**
 * Holds every tutor notice after the first running `read_transcript` chip, so the page keeps showing "대본 읽는 중": its chip while the
 * tool runs. `release` hands the held ones to the page.
 */
async function holdAtRunningRead(app: ElectronApplication): Promise<{ held(): Promise<boolean>; release(): Promise<void> }> {
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=main'))!.webContents;
    const send = contents.send;
    const queue: Array<[string, unknown[]]> = [];
    let holding = false;
    contents.send = (channel: string, ...args: unknown[]) => {
      if (holding && (channel === 'evt:tutor-turn' || channel === 'evt:sessions-changed')) return void queue.push([channel, args]);
      send.call(contents, channel, ...args);
      const e = args[0] as { kind?: string; running?: boolean; chip?: { tool?: string } } | undefined;
      if (channel === 'evt:tutor-turn' && e?.kind === 'tool' && e.running === true && e.chip?.tool === 'read_transcript') holding = true;
    };
    (globalThis as { __readHold?: unknown }).__readHold = {
      held: () => holding,
      release: () => {
        contents.send = send;
        for (const [channel, args] of queue.splice(0)) send.call(contents, channel, ...args);
      },
    };
  });
  type Hold = { held(): boolean; release(): void };
  return {
    held: () => app.evaluate(() => (globalThis as unknown as { __readHold: Hold }).__readHold.held()),
    release: () => app.evaluate(() => (globalThis as unknown as { __readHold: Hold }).__readHold.release()),
  };
}

// ---- ① the audio reader -------------------------------------------------------------------------------------------------------------------

test('M8b ①: the audio reader — a one-line, two-line and three-line sentence, paused, the text off, the 자막 ▾ and 속도 ▾ menus, the narrow windows', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  try {
    const itemId = await openMedia(s, LECTURE_MP3, false);
    await runMenuCommand(app, 'view.inspectorInfo');
    const longFile = path.join(s.dir, 'long.ko.srt');
    fs.writeFileSync(
      longFile,
      '1\n00:00:00,000 --> 00:00:09,000\n세포막은 인지질 이중층으로 이루어져 있고, 그 사이에 박혀 있는 단백질이 물질의 출입을 조절하며 신호를 받아들이는 일도 맡습니다\n그래서 막 단백질의 종류에 따라 세포가 하는 일이 달라지고 같은 조직의 세포도 서로 다른 단백질을 가집니다\n\n2\n00:00:09,500 --> 00:00:12,000\n둘째 줄입니다\n',
    );
    for (const file of [KO, EN, longFile]) {
      const r = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId, paths: [file] });
      expect(r.ok).toBe(true);
    }
    await expect(page.getByTestId('transcript-search')).toBeEnabled();
    const stage = stageOf(page);
    const line = page.getByTestId('audio-line');
    const menuButton = page.getByTestId('subtitles-menu');
    const track = async (name: string) => {
      await noMenu(page);
      await menuButton.click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
      await expect(menuButton).toHaveText(name);
    };
    await track('한국어');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // Playing: a one-line sentence under the title, the pause button, the scrubber moving.
      await seek(page, 1000);
      await atTime(page, 1000);
      await stage.focus();
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoState(page))?.paused).toBe(false);
      await expect(line).toContainText('세포막');
      await shoot(s, theme, { name: 'audio-playing', what: '1 the audio reader playing, a one-line sentence under the title, the tile, the controls without a full-screen button', subjects: [['the line', line], ['the controls', page.getByTestId('video-controls')]] });
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoState(page))?.paused).toBe(true);
      await expect(page.getByTestId('video-fullscreen')).toHaveCount(0);

      await seek(page, OVERLAP_MS);
      await expect.poll(async () => (await videoState(page))?.cueText ?? '').toContain('\n');
      await expect(page.locator('[data-testid="cue-row"][data-current]')).toHaveCount(2);
      await shoot(s, theme, { name: 'audio-overlap', what: '1 two overlapping sentences, both lines under the title and both rows current', subjects: [['the lines', line]] });

      await track('한국어 2');
      await seek(page, 2000);
      await expect.poll(async () => (await videoState(page))?.cueText ?? '').toContain('그래서 막 단백질');
      await shoot(s, theme, { name: 'audio-long', what: '1 a three-line sentence, the line size and the place for it kept', subjects: [['the lines', line]] });
      await track('한국어');

      await seek(page, 12_000);
      await atTime(page, 12_000);
      await shoot(s, theme, { name: 'audio-paused', what: '1 paused, a sentence kept, the play button', subjects: [['the line', line]] });

      // 자막 끔: the line's place stays as high as it was.
      await stage.focus();
      await page.keyboard.press('c');
      await expect.poll(async () => (await videoState(page))?.captionsOn).toBe(false);
      await expect(line).toHaveText('');
      await shoot(s, theme, { name: 'audio-captions-off', what: '1 the sentences off with C: the line\'s place kept, the 자막 button says so', subjects: [['the line', line]] });
      await page.keyboard.press('c');
      await expect.poll(async () => (await videoState(page))?.captionsOn).toBe(true);

      await menuButton.click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shoot(s, theme, { name: 'audio-menu-subtitles', what: '1 the 자막 ▾ menu of an audio with three tracks', subjects: [['the menu', page.getByRole('menu')]] });
      await page.keyboard.press('Escape');
      await noMenu(page);
      await page.getByTestId('video-speed').click();
      await expect(page.getByRole('menu', { name: '재생 속도' })).toBeVisible();
      await shoot(s, theme, { name: 'audio-menu-speed', what: '1 the 속도 ▾ menu over the audio controls', subjects: [['the menu', page.getByRole('menu', { name: '재생 속도' })]] });
      await page.keyboard.press('Escape');
      await noMenu(page);
      await scrollTrackShot(s, theme, 'audio');
    }

    // The ⌘/ sheet from an audio reader: the 오디오 group, no full-screen and no frame line (a mockup never had it).
    const sheet = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'app.shortcuts'));
    await expect(sheet.locator('section[aria-label="오디오"]')).toBeVisible();
    await expect(sheet.locator('section[aria-label="오디오"] .sr-label', { hasText: /프레임|전체 화면/ })).toHaveCount(0);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      const description = `M8b the ⌘/ sheet opened from an audio reader: the 오디오 group, no full-screen and no frame line — ${theme}; sheet window`;
      const name = `m8b-audio-shortcuts-${theme}`;
      await sheet.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      });
      await expect.poll(() => sheet.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
      await pageShot(sheet, name, description);
    }
    await closeSheet(sheet, 'Escape');

    // The narrow windows within the display (the macOS runner's is 1024 wide).
    const room = await displayRoom(app);
    for (const width of [1024, 960] as const) {
      if (width > room.width) {
        for (const theme of THEMES) record({ file: null, kind: IS_MAC ? 'window' : 'page', description: `M8b 1 the audio reader at ${width} — ${theme}`, skipped: `the display leaves the window ${room.width} px, under ${width}` });
        continue;
      }
      await resize(s, width);
      await seek(page, 1000);
      await atTime(page, 1000);
      await shootBoth(s, { name: `audio-w${width}`, what: `1 the audio reader in a ${width} wide window, the volume bar folded under 960's reader`, subjects: [['the controls', page.getByTestId('video-controls')], ['the line', line]] });
    }
  } finally {
    await closeM8b(s);
  }
});

test('M8b ①: the audio reader without subtitles (the 자막 button off, its reason), while it opens, unplayable, and a stage under 280 high', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  try {
    // No subtitles: the transcript says so, the line has no place, the 자막 button is off and its tooltip gives the reason.
    await openMedia(s, TONE, false);
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('video-captions')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('transcript-empty')).toContainText('자막이 없습니다');
    await expect(page.getByTestId('audio-line')).toHaveCount(0);
    await shootBoth(s, { name: 'audio-nosubs', what: '1 an audio with no subtitles: the transcript\'s empty state, no place for a line', subjects: [['the empty state', page.getByTestId('transcript-empty')]] });
    for (const theme of THEMES) {
      await shootHover(s, theme, { name: 'audio-nosubs-tip', what: '1 the 자막 button of an audio with no subtitles, off, its tooltip says 자막 없음', subjects: [['the button', page.getByTestId('video-captions')]] }, page.getByTestId('video-captions'));
    }
    await park(page);

    // A stage under 280 high has no tile. The window's least height (600) leaves the stage 435, so the stage's own box is forced to 260 (the page,
    // not a window size), as the video's 440 notice is forced in M8a's shots.
    await stageOf(page).evaluate((el) => {
      el.style.flex = 'none';
      el.style.height = '260px';
    });
    await expect(page.getByTestId('audio-tile')).toHaveCount(0);
    await shootBoth(s, { name: 'audio-short', what: '1 the audio stage forced to 260 high (under 280): no tile, the title kept', subjects: [['the title', page.getByTestId('audio-title')]] });
    await stageOf(page).evaluate((el) => {
      el.style.flex = '';
      el.style.height = '';
    });
    await expect(page.getByTestId('audio-tile')).toBeVisible();
    await closeReaderTab(page);

    // Unplayable: an MPEG frame header, then noise — the notice alone on the content ground.
    const broken = path.join(s.dir, 'broken.mp3');
    fs.writeFileSync(broken, Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(4096, 0x5a)]));
    const [bad] = await importPaths(page, [broken]);
    await openById(page, bad!.id);
    await expect(page.getByTestId('audio-error')).toBeVisible();
    await shootBoth(s, { name: 'audio-unplayable', what: '1 the notice for an audio the player cannot decode, the transcript\'s placeholder beside it', subjects: [['the notice', page.getByTestId('audio-error')]] });
    await closeReaderTab(page);

    // Opening: the first frame held back (the window's capture phase stops the media events), so the controls stay disabled.
    await page.evaluate(() => {
      const stop = (e: Event) => e.stopImmediatePropagation();
      (window as unknown as { __m8bHold: (e: Event) => void }).__m8bHold = stop;
      for (const t of ['loadeddata', 'loadedmetadata', 'canplay']) window.addEventListener(t, stop, true);
    });
    const [opening] = await importPaths(page, [LECTURE_MP3]);
    await openById(page, opening!.id);
    await expect(page.getByTestId('video-controls')).toHaveClass(/is-disabled/);
    await shootBoth(s, { name: 'audio-opening', what: '1 the audio reader while it opens: the controls disabled', subjects: [['the controls', page.getByTestId('video-controls')]] });
    await page.evaluate(() => {
      const hold = (window as unknown as { __m8bHold: (e: Event) => void }).__m8bHold;
      for (const t of ['loadeddata', 'loadedmetadata', 'canplay']) window.removeEventListener(t, hold, true);
    });
  } finally {
    await closeM8b(s);
  }
});

// ---- ② the tutor beside a time reader -------------------------------------------------------------------------------------------------------

for (const kind of ['video', 'audio'] as const) {
  test(`M8b ②: the tutor beside a ${kind} — the consent card, the empty sessions, the info mode, the sessions list, the narrowed windows`, TAG, async () => {
    const s = await launchM8b();
    const { app, page } = s;
    const file = kind === 'video' ? LECTURE : LECTURE_MP3;
    const bare = kind === 'video' ? NOSUBS_VIDEO : TONE;
    try {
      const itemId = await openMedia(s, file, true);
      const other = await importPaths(page, [bare]);
      await expect(page.getByTestId('tutor-consent')).toBeVisible();
      await shootBoth(s, { name: `${kind}-consent`, what: `2 the consent card beside a ${kind}`, subjects: [['the card', page.getByTestId('tutor-consent')]] });
      await consentAndChoose(page, 'fake');
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await shootBoth(s, { name: `${kind}-tutor-empty`, what: `2 an empty session beside a ${kind} with subtitles, the sidebar's transcript and the right panel on 튜터`, subjects: [['the empty session', page.getByTestId('tutor-empty')], ['the composer', page.getByTestId('tutor-composer')]] });

      await runMenuCommand(app, 'view.inspectorInfo');
      await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'info');
      await expect(page.getByTestId('translation-section')).toHaveCount(0);
      await shootBoth(s, { name: `${kind}-info`, what: `2 the right panel's 정보 mode beside a ${kind}: no 번역 section`, subjects: [['the panel', page.getByTestId('inspector')]] });
      await runMenuCommand(app, 'view.inspectorTutor');
      for (const theme of THEMES) {
        await setTheme(page, theme);
        await scrollTrackShot(s, theme, kind);
      }

      await seedSessions(app, { itemId, sessions: 3, messagesPerSession: 4, citationsPerAnswer: 0, questions: ['세포막은 무엇인가요', '이 구간을 요약해 주세요', '0:30의 설명을 알려 주세요'] });
      await runMenuCommand(app, 'reader.showSessions');
      await expect(page.getByTestId('reader-nav-sessions')).toBeChecked();
      await expect(page.getByTestId('session-row').first()).toBeVisible();
      await shootBoth(s, { name: `${kind}-sessions`, what: `2 the sidebar's 세션 list of a ${kind}, the tutor beside it`, subjects: [['the sessions', page.getByTestId('reader-sessions')]] });
      await runMenuCommand(app, 'reader.showOutline');
      await expect(page.getByTestId('reader-nav-transcript')).toBeChecked();

      // The empty sessions with and without subtitles (the mockup's four with the other kind).
      await closeReaderTab(page);
      await openById(page, other[0]!.id);
      await videoReady(page);
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      await expect(page.getByTestId('tutor-no-subtitles')).toBeVisible();
      await shootBoth(s, { name: `${kind}-tutor-nosubs`, what: `2 an empty session beside a ${kind} with no subtitles: the line says the transcript cannot be read`, subjects: [['the line', page.getByTestId('tutor-no-subtitles')], ['the empty session', page.getByTestId('tutor-empty')]] });
      await closeReaderTab(page);
      await openById(page, itemId);
      await videoReady(page);

      // The panel folded by the reader's toolbar toggle: the reader takes its width.
      const toggle = page.getByTestId('video-toolbar').getByTestId('inspector-toggle');
      await toggle.click();
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
      await shootBoth(s, { name: `${kind}-panel-folded`, what: `2 the right panel folded with the toolbar's toggle beside a ${kind}`, subjects: [['the toggle', toggle]] });
      await toggle.click();
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');

      // The narrowed windows within the display; the tutor first shrinks, then the reader keeps 440, then at 960 the tutor shown folds the sidebar.
      const room = await displayRoom(app);
      for (const width of WIDTHS) {
        if (width > room.width) {
          for (const theme of THEMES) record({ file: null, kind: IS_MAC ? 'window' : 'page', description: `M8b 2 the tutor beside a ${kind} at ${width} — ${theme}`, skipped: `the display leaves the window ${room.width} px, under ${width}` });
          continue;
        }
        await resize(s, width);
        if (width === 960) {
          await runMenuCommand(app, 'view.toggleInspector');
          await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
          await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
        }
        await shootBoth(s, { name: `${kind}-w${width}`, what: `2 the tutor beside a ${kind} in a ${width} wide window`, subjects: [['the reader', page.locator('.video-reader')], ['the tutor', page.getByTestId('tutor-composer')]] });
      }
    } finally {
      await closeM8b(s);
    }
  });
}

test('M8b ②: the stage mode hides the tutor, and the panel comes back as it was', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  try {
    await openMedia(s, LECTURE, true);
    await showTutor(s);
    await shootBoth(s, { name: 'stage-before', what: '2 the video reader with the tutor shown, before the stage', subjects: [['the composer', page.getByTestId('tutor-composer')]] });
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seek(page, 4000);
      await atTime(page, 4000);
      await front(s);
      await page.getByTestId('video-fullscreen').click();
      await expect.poll(() => stageState(app)).toMatchObject({ stage: true, fullScreen: true, pending: false });
      await expect(page.getByTestId('inspector-panel')).toBeHidden();
      await page.mouse.move(700, 300);
      await shoot(s, theme, { name: 'stage-tutor-hidden', what: '2 the stage: the tutor panel hidden, the stage over the whole window', subjects: [['the controls', page.getByTestId('video-controls')]], front: false, park: false });
      await page.getByTestId('video-stage').focus();
      await page.keyboard.press('Escape');
      await expect.poll(() => stageState(app)).toMatchObject({ stage: false, fullScreen: false, pending: false });
      await expect(page.getByTestId('tutor-composer')).toBeVisible();
    }
  } finally {
    await closeM8b(s);
  }
});

// ---- ③ the conversation: tool chips and time chips ---------------------------------------------------------------------------------------

for (const kind of ['video', 'audio'] as const) {
  test(`M8b ③: a conversation beside a ${kind} — the transcript read while it runs, the answer with its time chips, a chip pressed, the cites it did not read, the question asked again`, TAG, async () => {
    const s = await launchM8b();
    const { app, page } = s;
    try {
      await openMedia(s, kind === 'video' ? LECTURE : LECTURE_MP3, true);
      await tutorFakeScript(app, 'answer');
      await showTutor(s);
      await seek(page, 30_000);
      await atTime(page, 30_000);

      // The tool running: "대본 읽는 중", the answer not begun.
      const hold = await holdAtRunningRead(app);
      await tutorInput(page).click();
      await page.keyboard.insertText('세포막은 무엇인가요?');
      await page.keyboard.press('Enter');
      await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
      const running = page.locator('[data-testid="tool-chip"][data-kind="transcriptReading"]');
      await expect(running.first()).toBeVisible();
      await blur(page);
      await shootBoth(s, { name: `${kind}-conv-running`, what: `3 a question asked beside a ${kind}: the transcript chip while the tutor reads`, subjects: [['the chip', running.first()]] });
      await hold.release();
      const answer = page.getByTestId('tutor-answer').last();
      await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
      await expect(answer.locator('[data-cite="go"]').first()).toBeVisible();
      await blur(page);
      await shootBoth(s, { name: `${kind}-conv-answer`, what: `3 the answer with its 대본 읽음 chip and time chips, the question's sent line "자료 1"`, subjects: [['the answer', answer], ['the chips', answer.locator('[data-cite="go"]').first()]] });

      // A time chip pressed: the media goes to its sentence, and the transcript's row is the current one.
      const chip = answer.locator('[data-cite="go"]').last();
      await chip.click();
      await expect.poll(async () => (await videoState(page))?.timeMs ?? -1).toBeLessThan(10_000);
      await expect(page.locator('[data-testid="cue-row"][data-current]').first()).toBeVisible();
      await blur(page);
      await shootBoth(s, { name: `${kind}-conv-chip-pressed`, what: `3 a time chip pressed: the ${kind} at that sentence, the transcript's current row`, subjects: [['the transcript', page.getByTestId('transcript')]] });

      // The sent list: for an audio "읽은 대본" only, for a video its screen line too.
      const scope = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
      await scope.click();
      await expect(page.getByTestId('sent-scope-list').last()).toContainText('읽은 대본');
      await shootBoth(s, { name: `${kind}-conv-sent-list`, what: `3 the sent line's list beside a ${kind}: 읽은 대본${kind === 'audio' ? ', and no screen line' : ''}`, subjects: [['the list', page.getByTestId('sent-scope-list').last()]] });
      await scope.click();

      // Cites the tutor did not read: 출처 없음 with its reasons, the notice, and the question asked again from the transcript.
      await nextFakeScript(page, app, 'unverified');
      const second = await ask(page, '이 부분을 다시 설명해 주세요.');
      const none = second.locator('[data-cite="none"]');
      await expect(none).toHaveCount(2);
      await expect(page.getByTestId('tutor-unverified')).toBeVisible();
      await shootBoth(s, { name: `${kind}-conv-unverified`, what: `3 an answer with two cites that could not be confirmed: 출처 없음 and the notice under it`, subjects: [['the notice', page.getByTestId('tutor-unverified')], ['the chips', none.first()]] });
      await shootHoverBoth(s, { name: `${kind}-conv-none-tip`, what: '3 the tooltip of a 출처 없음 chip: the time was not read in this answer', subjects: [['the chip', none.first()]] }, () => none.first());
      await shootHoverBoth(s, { name: `${kind}-conv-none-tip-length`, what: '3 the tooltip of a 출처 없음 chip: the time is past the end', subjects: [['the chip', none.last()]] }, () => none.last());
      await page.getByTestId('tutor-reground').click();
      await expect(page.getByTestId('tutor-question').last()).toContainText(/\d+:\d{2} 대본을 먼저 읽고 다시 답해 주세요\./);
      await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
      await blur(page);
      await park(page);
      await shootBoth(s, { name: `${kind}-conv-reground`, what: '3 the question asked again from the transcript: its bubble names the time, the answer\'s 0:30 is a chip that goes', subjects: [['the bubble', page.getByTestId('tutor-question').last()]] });
    } finally {
      await closeM8b(s);
    }
  });
}

// ---- ④ 지금 화면 붙이기 -------------------------------------------------------------------------------------------------------------------

test('M8b ④: 지금 화면 붙이기 — the button and its tooltips, the chip, a failure, the bubble with its picture, the sent list, a held chip, a time chip whose revision is gone', TAG, async () => {
  const s = await launchM8b();
  let { app, page } = s;
  const button = () => s.page.getByTestId('attach-frame');
  const chip = () => s.page.locator('[data-testid="passage-chip"][data-kind="frame"]');
  try {
    const itemId = await openMedia(s, LECTURE, true);
    await tutorFakeScript(app, 'answer');
    await showTutor(s);
    await seek(page, 18_000);
    await atTime(page, 18_000);
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]')!; return !v.seeking && v.readyState >= 2; })).toBe(true);

    await shootHoverBoth(s, { name: 'frame-button-tip', what: '4 the 지금 화면 붙이기 button with its tooltip and ⇧⌘A', subjects: [['the button', button()]] }, button);
    await button().click();
    await expect(chip()).toBeVisible();
    await expect(page.getByTestId('passage-thumb')).toHaveJSProperty('complete', true);
    await tutorInput(page).click();
    await page.keyboard.insertText('이 화면의 그림은 무엇인가요?');
    await shootBoth(s, { name: 'frame-chip', what: '4 the frame chip over the text area: its thumbnail, 지금 화면 · 0:18, ×', subjects: [['the chip', chip()], ['the composer', page.getByTestId('tutor-composer')]] });

    // The thumbnail of the canvas capture: a decoded video frame (the hardware decoder's picture on a Mac) drawn at the chip's size.
    const thumb = outFile('m8b-frame-thumb.png');
    await page.getByTestId('passage-thumb').screenshot({ path: thumb.abs });
    record({ file: thumb.rel, kind: 'page', description: 'M8b the thumbnail of the frame captured from the playing video: a decoded frame drawn on a canvas, in the chip (on a Mac, the hardware decoder\'s picture)' });
    await blur(page);
    await shootHoverBoth(s, { name: 'frame-chip-tip', what: '4 the frame chip\'s tooltip: it goes with the question', subjects: [['the chip', page.getByTestId('passage-chip-body')]] }, () => page.getByTestId('passage-chip-body'));
    await park(page);

    // A capture that fails says so for 3 s in one line (the chip keeps its frame).
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = () => {
        throw new DOMException('tainted', 'SecurityError');
      };
    });
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seek(page, 20_000);
      await atTime(page, 20_000);
      const seen = async () => {
        await button().click();
        await expect(page.getByTestId('frame-failed')).toBeVisible();
        await shoot(s, theme, { name: 'frame-failed', what: '4 a capture that failed: the one line over the composer for 3 s, the earlier chip kept', subjects: [['the line', page.getByTestId('frame-failed')]], front: false });
      };
      await front(s);
      await seen();
      await expect(page.getByTestId('frame-failed')).toHaveCount(0, { timeout: 8000 });
    }
    await page.evaluate(() => {
      // Fresh canvases take their pictures again: the page is reloaded below only if this cannot be undone.
      delete (HTMLCanvasElement.prototype as { toBlob?: unknown }).toBlob;
    });
    await page.reload();
    await videoReady(page);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    // Sent: the bubble's picture and its time chip, the sent line "그림 1 · 자료 1" and its open list.
    await seek(page, 18_000);
    await atTime(page, 18_000);
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]')!; return !v.seeking && v.readyState >= 2; })).toBe(true);
    await button().click();
    await expect(chip()).toBeVisible();
    const answer = await ask(page, '이 화면의 그림은 무엇인가요?');
    await expect(page.getByTestId('bubble-frame')).toHaveAttribute('data-loaded', '');
    await shootBoth(s, { name: 'frame-bubble', what: '4 the question\'s bubble with its picture and the time chip under it, then the answer', subjects: [['the picture', page.getByTestId('bubble-frame')], ['the time chip', page.getByTestId('bubble-frame-time')]] });
    await shootHoverBoth(s, { name: 'frame-bubble-time-tip', what: '4 the bubble\'s time chip with its tooltip above it', subjects: [['the chip', page.getByTestId('bubble-frame-time')]] }, () => page.getByTestId('bubble-frame-time'));
    const scope = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
    await expect(scope).toContainText('그림');
    await shootBoth(s, { name: 'frame-sent-line', what: '4 the sent line "그림 1 · 자료 1" under the question', subjects: [['the line', scope]] });
    await scope.click();
    await expect(page.getByTestId('sent-scope-list').last()).toBeVisible();
    await shootBoth(s, { name: 'frame-sent-list', what: '4 the open list: the screen that went, the material, the pages read as transcript', subjects: [['the list', page.getByTestId('sent-scope-list').last()]] });
    await scope.click();
    expect((await answer.getAttribute('data-status')) ?? '').toBe('complete');

    // An agent that takes no pictures: the frame did not go ("보내지 못함"), the bubble still shows it.
    await nextFakeScript(page, app, 'no-image');
    await seek(page, 12_000);
    await atTime(page, 12_000);
    await button().click();
    await expect(chip()).toBeVisible();
    await ask(page, '이 화면은 어떻습니까?');
    const scope2 = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
    await scope2.click();
    await expect(page.getByTestId('sent-scope-list').last()).toContainText('보내지 못함');
    await shootBoth(s, { name: 'frame-sent-unsupported', what: '4 the open list of a question whose agent takes no pictures: the screen is 보내지 못함, in secondary text', subjects: [['the list', page.getByTestId('sent-scope-list').last()]] });
    await scope2.click();

    // The 지금 화면 button's reasons: while an answer comes, and while the video opens (the opening is staged on the audio tab elsewhere).
    await nextFakeScript(page, app, 'slow');
    const promptCount = async () => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt').length;
    const asked = await promptCount();
    await tutorInput(page).click();
    await page.keyboard.insertText('천천히 답해 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answering')).toBeVisible();
    // The agent has the question (the new session below waits for this answer, and the button for it is on from then).
    await expect.poll(promptCount).toBe(asked + 1);
    await blur(page);
    await shootHoverBoth(s, { name: 'frame-button-tip-receiving', what: '4 the 지금 화면 붙이기 button off while an answer comes: its tooltip says 답을 받는 중입니다', subjects: [['the button', button()]] }, button);
    await park(page);

    // A chip held by a question that waits for another session's answer: its × is off, the waiting line above.
    await page.getByTestId('tutor-new-session').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await seek(page, 18_000);
    await atTime(page, 18_000);
    await button().click();
    await expect(chip()).toBeVisible();
    await tutorInput(page).click();
    await page.keyboard.insertText('다음 질문입니다.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-waiting')).toBeVisible();
    await expect(chip()).toHaveAttribute('data-held', '');
    await blur(page);
    await shootBoth(s, { name: 'frame-chip-held', what: '4 the frame chip held by a question that waits for another session\'s answer: the × off, the waiting line above', subjects: [['the chip', chip()], ['the waiting line', page.getByTestId('tutor-waiting')]] });
    await tutorFakeScript(app, 'answer');
    await expect(page.getByTestId('tutor-waiting')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });

    // The time chip of a stored frame whose revision cannot be found: after a restart the picture stays, its chip is off and says why.
    await app.close();
    const lib = path.join(s.dir, 'library', 'library.sqlite');
    const db = new DatabaseSync(lib);
    try {
      expect(db.prepare('UPDATE message_sources SET anchor_id = NULL WHERE anchor_id IS NOT NULL').run().changes).toBeGreaterThan(0);
    } finally {
      db.close();
    }
    const again = await launchM8b(s.dir);
    ({ app, page } = again);
    s.app = app;
    s.page = page;
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await openById(page, itemId);
    await videoReady(page);
    await runMenuCommand(app, 'reader.showSessions');
    await page.getByTestId('session-row').last().click();
    await expect(page.getByTestId('bubble-frame-time').first()).toHaveAttribute('aria-disabled', 'true');
    await runMenuCommand(app, 'reader.showOutline');
    await shootBoth(s, { name: 'frame-bubble-lost', what: '4 a stored question\'s time chip whose revision cannot be found: the picture stays, the chip is off', subjects: [['the picture', page.getByTestId('bubble-frame').first()], ['the chip', page.getByTestId('bubble-frame-time').first()]] });
    await shootHoverBoth(s, { name: 'frame-bubble-lost-tip', what: '4 the same chip\'s tooltip: 이 시간이 있던 판본을 찾을 수 없습니다', subjects: [['the chip', page.getByTestId('bubble-frame-time').first()]] }, () => page.getByTestId('bubble-frame-time').first());
  } finally {
    await closeM8b(s);
  }
});

// ---- ⑤ the consent card and the PDF's sent line (regression) ---------------------------------------------------------------------------------

test('M8b ⑤: the consent card beside a video at 380 and at 320, and the PDF reader\'s sent line as it was', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  try {
    await openMedia(s, LECTURE, true);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    await shootBoth(s, { name: 'consent-380', what: '5 the consent card\'s 보내는 것 and 보내지 않는 것 at the tutor\'s 380', subjects: [['the card', page.getByTestId('tutor-consent')]] });
    const room = await displayRoom(app);
    if (room.width >= 1000) {
      await resize(s, 1000);
      await shootBoth(s, { name: 'consent-320', what: '5 the same card at the tutor\'s 320 (a 1000 wide window)', subjects: [['the card', page.getByTestId('tutor-consent')]] });
    } else for (const theme of THEMES) record({ file: null, kind: IS_MAC ? 'window' : 'page', description: `M8b 5 the consent card at 320 — ${theme}`, skipped: `the display leaves the window ${room.width} px, under 1000` });
    await closeReaderTab(page);

    // The PDF's sent line, unchanged: "선택 0 · 자료 1" and its open list.
    await resize(s, Math.min(1440, room.width));
    const [paper] = await importPaths(page, [PAPER]);
    await openById(page, paper!.id);
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await showTutor(s);
    await ask(page, '이 자료는 무엇을 다루나요?');
    const scope = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
    await scope.click();
    await expect(page.getByTestId('sent-scope-list').last()).toBeVisible();
    await shootBoth(s, { name: 'pdf-sent-list', what: '5 the PDF reader\'s sent line list, as before M8b (no screen, no 읽은 대본)', subjects: [['the list', page.getByTestId('sent-scope-list').last()]] });
  } finally {
    await closeM8b(s);
  }
});

// ---- ⑥ the library -----------------------------------------------------------------------------------------------------------------------

test('M8b ⑥: the first run\'s formats line, the drop of an audio with two subtitles, the import toasts', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  try {
    // The first run: the empty library says which formats it takes, audio among them (1440, then 1024 where the display holds it).
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await shootBoth(s, { name: 'library-empty', what: '6 the first run: the line of the formats it takes, audio among them', subjects: [['the empty library', page.getByTestId('empty-state')]] });
    const room = await displayRoom(app);
    if (room.width >= 1440) {
      await resize(s, 1024);
      await shootBoth(s, { name: 'library-empty-w1024', what: '6 the first run in a 1024 wide window', subjects: [['the empty library', page.getByTestId('empty-state')]] });
      await resize(s, 1440);
    }

    const three: Array<[string, string]> = [['lecture-60s.mp3', 'audio/mpeg'], ['lecture-60s.ko.srt', 'application/x-subrip'], ['lecture-60s.en.vtt', 'text/vtt']];
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await drag(page, 'dragenter', three);
      await expect(page.getByTestId('drop-overlay')).toBeVisible();
      await shoot(s, theme, { name: 'library-drop-audio', what: '6 an audio and two subtitles dragged over the library: 파일 3개 (오디오 1 · 자막 2)', subjects: [['the overlay', page.getByTestId('drop-overlay')]], park: false });
      await drag(page, 'dragleave', three);
      await expect(page.getByTestId('drop-overlay')).toHaveCount(0);
    }
    // The dropped audio is imported with its subtitle: the toast counts it.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await front(s);
      const mp3 = path.join(s.dir, `강의-${theme}.mp3`);
      const srt = path.join(s.dir, `강의-${theme}.ko.srt`);
      fs.writeFileSync(mp3, Buffer.concat([fs.readFileSync(LECTURE_MP3), Buffer.from(theme)]));
      fs.copyFileSync(KO, srt);
      await dropSource(page, [mp3, srt]);
      for (const type of ['dragenter', 'dragover', 'drop'] as const) await drag(page, type, 'source');
      await expect(page.getByTestId('import-done')).toBeVisible();
      await shoot(s, theme, { name: 'library-import-done', what: '6 the import toast for an audio dropped with its subtitle: the count names the subtitle', subjects: [['the toast', page.getByTestId('import-done')]], front: false, toast: true });
      await expect(page.getByTestId('import-done')).toHaveCount(0, { timeout: 12_000 });
      await front(s);
      await dropSource(page, [UNPAIRED]);
      for (const type of ['dragenter', 'dragover', 'drop'] as const) await drag(page, type, 'source');
      await expect(page.getByTestId('import-failures')).toBeVisible();
      await shoot(s, theme, { name: 'library-import-unpaired', what: '6 the failure toast for a subtitle with no video or audio among the files, in its new words', subjects: [['the toast', page.getByTestId('import-failures')]], front: false, toast: true });
      await page.getByTestId('import-failures').getByTestId('toast-close').click();
      await expect(page.getByTestId('import-failures')).toHaveCount(0);
      // A file of a kind the library does not take: the toast names the kinds, audio among them.
      const text = path.join(s.dir, `notes-${theme}.txt`);
      fs.writeFileSync(text, 'plain text');
      await front(s);
      await dropSource(page, [text]);
      for (const type of ['dragenter', 'dragover', 'drop'] as const) await drag(page, type, 'source');
      await expect(page.getByTestId('import-failures')).toBeVisible();
      await shoot(s, theme, { name: 'library-import-unsupported', what: '6 the failure toast for a file of an unsupported format: the kinds the library takes, audio among them', subjects: [['the toast', page.getByTestId('import-failures')]], front: false, toast: true });
      await page.getByTestId('import-failures').getByTestId('toast-close').click();
      await expect(page.getByTestId('import-failures')).toHaveCount(0);
    }
  } finally {
    await closeM8b(s);
  }
});

test('M8b ⑥: the audio row, its item panel with the length and the subtitles, the time rows of its 본문 일치, the sessions list', TAG, async () => {
  const s = await launchM8b();
  const { app, page } = s;
  const field = page.getByTestId('search-field').locator('input');
  const matches = page.getByTestId('matches-section');
  try {
    const [video, audio] = await importPaths(page, [LECTURE, LECTURE_MP3]);
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: audio!.id, paths: [KO] });
    expect(attached.ok).toBe(true);
    await expect(rowOf(page, audio!.id).locator('svg.lucide-audio-lines')).toHaveCount(1);
    await showItemPanel(app, page);
    await rowOf(page, audio!.id).click();
    await expect(page.getByTestId('inspector-head')).toContainText('오디오');
    await expect(page.locator('[data-testid="info-row"][data-field="duration"]')).toContainText('1:00');
    await shootBoth(s, { name: 'library-audio-row', what: '6 the library table with an audio row beside a video: the audio-lines icon and 오디오, the item panel with its length', subjects: [['the row', rowOf(page, audio!.id)], ['the panel', page.getByTestId('inspector-head')]] });
    const subtitles = page.locator('[data-testid="file-row"][data-field="subtitles"]');
    await expect(subtitles).toBeVisible();
    await shootBoth(s, { name: 'library-audio-panel-subtitles', what: '6 the audio\'s item panel: the 자막 line in the file section', subjects: [['the 자막 line', subtitles]] });

    // 정보와 본문: a time row for each sentence the search finds in the audio's subtitles.
    await page.getByTestId('search-scope').click();
    await page.getByRole('menu', { name: '검색 범위' }).getByRole('menuitemradio', { name: '정보와 본문', exact: true }).click();
    await field.fill('칼슘 펌프');
    await rowOf(page, audio!.id).click();
    await expect(matches.getByTestId('matches-count')).toHaveText('문장 2개');
    await shootBoth(s, { name: 'library-audio-time-rows', what: '6 본문 일치 of an audio: a time row for each sentence, the clock and the snippet', subjects: [['the rows', matches]] });
    await field.fill('');

    // The sessions list of the sidebar: an audio and a video each have their line, with the kind's own icon.
    await seedSessions(app, { itemId: audio!.id, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, questions: ['이 녹음은 무엇입니까'] });
    await seedSessions(app, { itemId: video!.id, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, questions: ['이 강의는 무엇입니까'] });
    const sessions = page.getByTestId('library-sessions');
    await expect(sessions.locator('[data-testid="session-group"]', { hasText: audio!.title }).locator('svg.lucide-audio-lines')).toHaveCount(1);
    await shootBoth(s, { name: 'library-sessions-audio', what: '6 the sidebar\'s 세션 group with an audio\'s line (the audio-lines icon) beside a video\'s', subjects: [['the group', sessions]] });
  } finally {
    await closeM8b(s);
  }
});

// ---- the seven audio formats really play -----------------------------------------------------------------------------------------------------

test('M8b: each of the seven audio formats plays — the clock advances in the player of this platform (m8b-audio-playback.json)', TAG, async () => {
  const s = await launchM8b();
  const { page } = s;
  try {
    const results: Array<{ file: string; type: string; played: boolean; fromMs: number; toMs: number; durationMs: number | null; error: string | null }> = [];
    for (const name of AUDIO_FILES) {
      const [item] = await importPaths(page, [path.join(FIXTURES, name)]);
      let error: string | null = null;
      let fromMs = 0;
      let toMs = 0;
      let durationMs: number | null = null;
      try {
        await openById(page, item!.id);
        await videoReady(page);
        await stageOf(page).focus();
        fromMs = (await videoState(page))!.timeMs;
        await page.keyboard.press('k');
        await expect.poll(async () => (await videoState(page))!.timeMs, { timeout: 15_000, message: `${name} advances` }).toBeGreaterThan(fromMs + 300);
        toMs = (await videoState(page))!.timeMs;
        durationMs = await page.evaluate(() => document.querySelector<HTMLMediaElement>('[data-testid="tab-panel"][data-active="true"] :is([data-testid="video"], [data-testid="audio"])')?.duration ?? null).then((d) => (d === null || !Number.isFinite(d) ? null : Math.round(d * 1000)));
        await page.keyboard.press('k');
      } catch (e) {
        error = String(e).split('\n')[0] ?? 'failed';
      }
      results.push({ file: name, type: item!.type, played: error === null, fromMs, toMs, durationMs, error });
      await closeReaderTab(page).catch(() => {});
    }
    writeJson('m8b-audio-playback.json', { platform: `${process.platform}-${process.arch}`, results }, 'M8b: each of the seven audio formats imported as audio and played; whether the element\'s clock advanced');
    expect(results.filter((r) => !r.played), 'every format played').toEqual([]);
    expect(results.every((r) => r.type === 'audio')).toBe(true);
  } finally {
    await closeM8b(s);
  }
});
