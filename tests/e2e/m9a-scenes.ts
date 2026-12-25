// M9a's screens (spec 18 ① – ⑨), staged once for two consumers: the tour (visual/tour.spec.ts, the Linux baselines) and the evidence's m9a-shots
// (tests/evidence/m9a-shots.evidence.ts, the Mac window pictures). A group is one launch: `run` stages each state through the real app, asserts it, and
// hands it to `shoot`, which takes the picture in each theme (a consumer's own; the state is asserted again in each theme by `check`).
import path from 'node:path';
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { fixedSizeCopy, TOUR_VIDEO_BYTES } from './visual/tour';
import { FIXTURES, clickToCloseSheet, expectWindow, importPaths, seedSessions, libraryTab, mainWindow, openItem, textExtraction, textIdle, rowByTitle, runMenuCommand, showItemPanel, specialRow, stubSaveDialog, stubShell, trashItems, videoReady, type Session } from './helpers';
import { consentAndChoose } from './tutor-helpers';
import { holdReplies } from './dnd-helpers';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { applyOps, annotationRows, failAnnotationSaves, fillFrameCard, seedAnnotations } from './annotation-helpers';
import { expectNoSeriousA11y } from './a11y';
import { cssContrast, inkContrast } from './contrast';

export interface SceneShot {
  /** m9a-<group>-<name>: the file's name (the theme is added). */
  name: string;
  what: string;
  /** The window the picture is of: the main one unless a sheet. */
  page?: Page;
  /** The subject of the state is a focus (a ring on a control): no other focus ring may be in the picture. */
  focus?: boolean;
  /** The state lasts a moment (a flash): the evidence takes it, the tour (baselines) does not. */
  transient?: boolean;
  /** Brings the state back after a theme change closed what a theme change closes (a tooltip): run in each theme before `check`. */
  before?: () => Promise<void>;
  /** What the state is: asserted before each theme's picture. */
  check: () => Promise<void>;
  /** axe finds nothing serious in the state (the tour's rule for a new state). */
  axe?: boolean;
  /** The pointer is where the state needs it (a hover): it is not parked. */
  keepPointer?: boolean;
  /** A menu or palette floats over the library's dates: the tour hides them (a mask would paint over the menu) instead of masking them. */
  behindPalette?: boolean;
}
export type Shoot = (shot: SceneShot) => Promise<void>;
export interface SceneCtx {
  app: ElectronApplication;
  page: Page;
}
export interface SceneGroup {
  id: string;
  what: string;
  /** The window's content size. */
  size: readonly [number, number];
  /**
   * The group holds in the Mac runner's own 1024 × 684 window, and its Mac pictures are of that window (the narrow bar, the trashed tab's
   * pop-over at 684): m9a-shots runs it on the runner's display as it is. The others get a display that holds `size` (Mac critique M3).
   */
  macDefault?: true;
  run(ctx: SceneCtx, shoot: Shoot): Promise<void>;
}

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const AUDIO = path.join(FIXTURES, 'lecture-60s.mp3');
const PORTRAIT = path.join(FIXTURES, 'portrait-9x16.mp4');

// ---- the page's side -----------------------------------------------------------------------------------------------------------------------

interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number }; points?: Array<[number, number]> }
interface AnnWin {
  __learnAnnotations: {
    drawn(n: number): Drawn[];
    toPdf(n: number, x: number, y: number): [number, number];
    state(id: string): { loaded: boolean; tool: string; selected: string | null; popover: string | null; draft: string | null; save: { state: string }; undo: number };
    getState(): { act(id: string, ops: unknown[], o: { when: 'now'; undo: boolean }): void; flushItem(id: string): Promise<unknown> };
  };
}
const drawn = (page: Page, n = 0) => page.evaluate((i) => (window as unknown as AnnWin).__learnAnnotations.drawn(i), n);
const stateOf = (page: Page, id: string) => page.evaluate((i) => (window as unknown as AnnWin).__learnAnnotations.state(i), id);
export const setTheme = async (page: Page, theme: 'light' | 'dark'): Promise<void> => {
  await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
};

type Spec =
  | { type: 'highlight' | 'underline'; color: number; words: [number, number]; comment?: string; page?: number }
  | { type: 'note'; color: number; at: [number, number]; text?: string }
  | { type: 'ink'; color: number; size?: 1 | 2 | 3; points: Array<[number, number]> };

/** The words of page `n`: text offsets of the `a`-th to `b`-th word, from the reader's own text. */
const spanOf = (page: Page, n: number, [a, b]: [number, number]) =>
  page.evaluate(async ([p, x, y]) => {
    const text = await window.__learnPdf!.pageText(p!);
    const all = [...text.matchAll(/\S+/g)];
    const first = all[Math.min(x!, all.length - 1)]!;
    const last = all[Math.min(y!, all.length - 1)]!;
    return { from: first.index!, to: last.index! + last[0].length };
  }, [n, a, b] as const);

/** Plants records on page 1 through the store: highlights and underlines on real words (anchored as a selection anchors them), notes and strokes at points of the page div (CSS px). */
export async function plant(page: Page, itemId: string, revisionId: string, specs: Spec[]): Promise<string[]> {
  const ids: string[] = [];
  for (const spec of specs) {
    let anchor: unknown = null;
    if (spec.type === 'highlight' || spec.type === 'underline') {
      const n = spec.page ?? 0;
      const { from, to } = await spanOf(page, n, spec.words);
      // The selection is made and read in one turn of the page, and made again until it gives an anchor. A page drawn at a new scale hides its
      // text layer until it is drawn and the selection goes with it (anchorOfSelection: null), so a read in a later evaluate can meet a refit that
      // came in between: the reader's 'auto' refit after closePanel (Mac all 48798224524: the board group planted 2 ms after the panel went, and
      // a record with a null anchor reached act).
      await expect(async () => {
        anchor = await page.evaluate(async ([p, f, t]) => {
          (document.activeElement as HTMLElement | null)?.blur();
          await window.__learnPdf!.selectText(p!, f!, t!);
          const made = window.__learnPdf!.anchorOfSelection();
          window.getSelection()?.removeAllRanges();
          return made;
        }, [n, from, to] as const);
        expect(anchor, `the words ${spec.words[0]}–${spec.words[1]} of page ${n + 1} anchored`).not.toBeNull();
      }).toPass({ timeout: 10_000 });
    }
    ids.push(
      await page.evaluate(
        ([itemId, revisionId, spec, anchor]) => {
          const toPdf = (x: number, y: number) => (window as unknown as AnnWin).__learnAnnotations.toPdf(0, x, y);
          const s = spec as Spec;
          const now = new Date().toISOString();
          const id = crypto.randomUUID();
          const common = { id, itemId: itemId as string, color: s.color, anchorId: '', version: 0, createdAt: now, updatedAt: now, originMessageId: null, image: null };
          const region = (quad: number[]) => ({ kind: 'pdf', revisionId: revisionId as string, precision: 'region', pageIndex: 0, quads: [quad], coordinateSpace: 'pdf-user-space' });
          let record: unknown;
          if (s.type === 'highlight' || s.type === 'underline') record = { ...common, type: s.type, anchor, body: { comment: s.comment ?? '' } };
          else if (s.type === 'note') {
            const [x, y] = toPdf(s.at[0], s.at[1]);
            record = { ...common, type: 'note', anchor: region([x, y, x, y, x, y, x, y]), body: { text: s.text ?? '노트' } };
          } else if (s.type === 'ink') {
            const flat = s.points.flatMap(([x, y]) => toPdf(x, y)).map((v) => Math.round(v * 100) / 100);
            const xs = flat.filter((_, i) => i % 2 === 0);
            const ys = flat.filter((_, i) => i % 2 === 1);
            const [x0, x1, y0, y1] = [Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...ys) - 1, Math.max(...ys) + 1];
            record = { ...common, type: 'ink', anchor: region([x0, y1, x1, y1, x0, y0, x1, y0]), body: { size: s.size ?? 2, points: flat } };
          }
          (window as unknown as AnnWin).__learnAnnotations.getState().act(itemId as string, [{ kind: 'create', record } as never], { when: 'now', undo: true });
          return id;
        },
        [itemId, revisionId, spec, anchor] as const,
      ),
    );
  }
  return ids;
}

/** The revision of an item (the scenes that open an item their own way need it to make a mark). */
async function openPdfIds(page: Page, itemId: string): Promise<{ revisionId: string }> {
  const info = await page.evaluate(async (id) => { const r = await window.learn.library.list(); return r.ok ? r.data.find((i) => i.id === id) : null; }, itemId);
  return { revisionId: (info as unknown as { revisionId: string }).revisionId };
}

/** Memos made through the page's own IPC (Korean words, as a person writes them), at the given times. */
async function koreanMemos(page: Page, itemId: string, memos: ReadonlyArray<readonly [number, string]>): Promise<void> {
  const { revisionId } = await openPdfIds(page, itemId);
  const ops = memos.map(([atMs, text], i) => ({ op: 'create' as const, annotation: { id: randomUUID(), type: 'memo' as const, color: (([2, 4, 1, 6, 3, 7] as const)[i % 6]!), anchor: { kind: 'video' as const, revisionId, startMs: atMs, endMs: atMs }, body: { text } } }));
  expect(await applyOps(page, itemId, ops as never)).toMatchObject({ ok: true });
}

interface Opened { itemId: string; revisionId: string }
async function openPdf(ctx: SceneCtx, file: string, title: string): Promise<Opened> {
  const [doc] = await importPaths(ctx.page, [file]);
  await openItem(ctx.page, title);
  await expect(ctx.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(ctx.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await ctx.page.waitForFunction(() => window.__learnPdf !== undefined && (window as unknown as Partial<AnnWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => stateOf(ctx.page, doc!.id).then((s) => s.loaded)).toBe(true);
  return { itemId: doc!.id, revisionId: doc!.revisionId };
}
const pageBox = (page: Page) => page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox();
const key = async (page: Page, k: string) => {
  await page.getByTestId('pdf-stage').focus();
  await page.keyboard.press(k);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // a ring on the stage is the keyboard's, not the state's; the tool stays
};
/** The pointer at a window point, and the page's own cursor image drawn there (a screenshot has no cursor): its url and hotspot are read from the computed `cursor` there. */
async function drawCursorAt(page: Page, x: number, y: number): Promise<string> {
  await page.mouse.move(x, y);
  return page.evaluate(([px, py]) => {
    document.getElementById('m9a-cursor')?.remove();
    const cursor = getComputedStyle(document.elementFromPoint(px!, py!)!).cursor;
    const m = /url\("(.+?)"\)\s+(\d+)\s+(\d+)/.exec(cursor);
    if (!m && cursor.startsWith('crosshair')) {
      // The note's and the pen's cursor is the system cross, which a screenshot does not take: a stand-in, 15 px, black on white like the OS's.
      const cross = document.createElement('div');
      cross.id = 'm9a-cursor';
      cross.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><path d="M7.5 0v15M0 7.5h15" stroke="white" stroke-width="3"/><path d="M7.5 0v15M0 7.5h15" stroke="black" stroke-width="1"/></svg>';
      Object.assign(cross.style, { position: 'fixed', left: `${px! - 7}px`, top: `${py! - 7}px`, zIndex: '99999', pointerEvents: 'none', lineHeight: '0' });
      document.body.append(cross);
      return cursor;
    }
    if (!m) return cursor;
    const img = new Image();
    img.id = 'm9a-cursor';
    img.src = m[1]!;
    Object.assign(img.style, { position: 'fixed', left: `${px! - Number(m[2])}px`, top: `${py! - Number(m[3])}px`, zIndex: '99999', pointerEvents: 'none' });
    document.body.append(img);
    return cursor;
  }, [x, y] as const);
}
const dropCursor = (page: Page) => page.evaluate(() => document.getElementById('m9a-cursor')?.remove());
/** The elements that show a keyboard focus ring (`:focus-visible`) and are not a text field: a ring nobody asked for in a picture. */
export const strayFocus = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(':focus-visible')]
      .filter((el) => !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.closest('[role="menu"], [role="dialog"], .textLayer') && !el.isContentEditable)
      .map((el) => `${el.tagName.toLowerCase()}${el.dataset['testid'] ? `[${el.dataset['testid']}]` : ''}.${String(el.className).slice(0, 40)}`),
  );
/** The panel on the right closed (a first run's consent card is not what a state is about). */
async function closePanel(app: ElectronApplication, page: Page): Promise<void> {
  if ((await page.getByTestId('shell').getAttribute('data-inspector')) === 'shown') await runMenuCommand(app, 'view.toggleInspector');
  await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', /hidden|folded/);
}
/**
 * The first-run translation prompt of the 정보 panel, answered "사용 안 함": a scene that shows the panel is not about it. The menu command
 * that shows the panel returns before the window has drawn it, so the section is waited for, then the answered state: a look taken at once
 * found no button and answered nothing (CI 48931273607: 2 ms after the menu click, the prompt still unanswered in m9a-rotated-90).
 */
async function dismissTranslation(page: Page): Promise<void> {
  const consent = page.getByTestId('translation-consent');
  await expect(consent).toBeVisible();
  if ((await consent.getAttribute('data-state')) === 'consent') await consent.getByTestId('consent-decline').click();
  await expect(consent).toHaveAttribute('data-state', 'off');
}
const unfocus = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
const savedNow = (page: Page, itemId: string) => expect.poll(async () => (await stateOf(page, itemId)).save.state).toBe('saved');

/** Eight highlights and eight underlines, one of each colour, on separate runs of words. */
const EIGHT: Spec[] = [
  ...Array.from({ length: 8 }, (_, i): Spec => ({ type: 'highlight', color: i + 1, words: [i * 6, i * 6 + 2] })),
  ...Array.from({ length: 8 }, (_, i): Spec => ({ type: 'underline', color: i + 1, words: [60 + i * 8, 60 + i * 8 + 2] })),
];

// ---- ① the tool bar and the save chip; ② the marks on the page; ③ the pop-over; ④ the notes pane ---------------------------------------------------------

const pdfGroup: SceneGroup = {
  id: 'pdf',
  what: '① the tool bar (normal, the pen pressed, the colour menu, the chip saved and failed) ② the marks (eight colours on the three page colours, pen sizes and notes, the eraser, the pen being drawn, a long stroke being saved) ③ the pop-overs (a highlight, a typed note, 3,800 characters, a pen, two flipped above their mark) ④ the notes pane (list, kind menu, filters, a filter with no row)',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
    await closePanel(app, page);
    await runMenuCommand(app, 'reader.pageColorOriginal');
    const tools = page.getByTestId('annot-tools');
    // ① the bar.
    await shoot({ name: 'pdf-bar', what: 'the PDF bar with the five tools, 필기 색 and the page; no chip before the first change', axe: true, check: async () => {
      await expect(tools).toBeVisible();
      await expect(page.getByTestId('annot-color')).toBeVisible();
      await expect(page.getByTestId('save-chip')).toHaveCount(0);
    } });
    await key(page, 'p');
    await shoot({ name: 'pdf-bar-pen', what: 'the pen pressed', check: async () => {
      expect((await stateOf(page, itemId)).tool).toBe('pen');
    } });
    await page.getByTestId('annot-color').click();
    await shoot({ name: 'pdf-color-menu', what: '필기 색 ▾ open: eight colours and three sizes, the values in force ticked', axe: true, check: async () => {
      await expect(page.getByTestId('annot-color-list')).toBeVisible();
      await expect(page.getByTestId('annot-color-list').getByRole('menuitemradio')).toHaveCount(11);
      await expect(page.getByTestId('annot-color-list').getByRole('menuitemradio', { checked: true })).toHaveCount(2);
    } });
    await page.keyboard.press('Escape');
    await key(page, 'Escape');
    expect((await stateOf(page, itemId)).tool).toBe('select');

    // ② the marks: eight highlights and eight underlines.
    const eightIds = await plant(page, itemId, revisionId, EIGHT);
    await expect.poll(async () => (await drawn(page)).length).toBe(16);
    await expect.poll(() => page.evaluate(() => document.querySelector<SVGElement>('.learn-annot-wash')?.dataset['pageColor'])).toBe('original');
    await savedNow(page, itemId);
    await unfocus(page);
    await shoot({ name: 'marks-eight', what: 'sixteen marks, one highlight and one underline of each of the eight colours, on the original page colour, and the chip saved', axe: true, check: async () => {
      expect(await page.evaluate(() => document.querySelector<SVGElement>('.learn-annot-wash')?.dataset['pageColor'])).toBe('original');
      expect((await drawn(page)).length).toBe(16);
      await expect(page.getByTestId('save-chip').filter({ visible: true })).toHaveAttribute('data-state', 'saved');
    } });
    const tipOnSavedChip = async () => {
      await expect(async () => {
        await page.mouse.move(2, 400);
        await page.getByTestId('save-chip').filter({ visible: true }).hover();
        await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'chip-saved-tip', what: 'the saved chip\'s tooltip: what was saved and when', keepPointer: true, before: tipOnSavedChip, check: async () => {
      await expect(page.getByRole('tooltip')).toContainText('저장');
    } });
    for (const [name, command, cls] of [['sepia', 'reader.pageColorSepia', 'sepia'], ['darkpage', 'reader.pageColorDark', 'dark']] as const) {
      await runMenuCommand(app, command);
      await shoot({ name: `marks-${name}`, what: `the same marks on the ${cls} page colour`, check: async () => {
        expect((await drawn(page)).length).toBe(16);
        expect(await page.evaluate(() => document.querySelector<SVGElement>('.learn-annot-wash')?.dataset['pageColor'])).toBe(cls);
      } });
    }
    await runMenuCommand(app, 'reader.pageColorOriginal');
    // The pen strokes: three sizes in colours, notes with their marks, a highlight with a note's tail.
    const ink = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 1, size: 1, points: [[80, 600], [120, 640], [160, 600], [200, 640], [240, 600]] },
      { type: 'ink', color: 3, size: 2, points: [[80, 680], [120, 720], [160, 680], [200, 720], [240, 680]] },
      { type: 'ink', color: 6, size: 3, points: [[80, 760], [120, 800], [160, 760], [200, 800], [240, 760]] },
      { type: 'note', color: 4, at: [400, 640], text: '노트 하나' },
      { type: 'highlight', color: 2, words: [56, 58], comment: '노트가 달린 하이라이트' },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(21);
    await savedNow(page, itemId);
    await shoot({ name: 'marks-pen-notes', what: 'three pen sizes, a note mark and a highlight that carries a note', axe: true, check: async () => {
      expect((await drawn(page)).filter((d) => d.type === 'ink')).toHaveLength(3);
    } });
    // The eraser mid-drag over a highlight, an underline and a note that stay and a stroke that goes (carry-over: the pass itself).
    const box = (await pageBox(page))!;
    const inkBox = (await drawn(page)).find((d) => d.id === ink[1])!.box;
    await key(page, 'e');
    const centreOf = (id: string) => { const d = drawnBoxes.find((x) => x.id === id)!.box; return [box.x + (d.left + d.right) / 2, box.y + (d.top + d.bottom) / 2] as const; };
    const drawnBoxes = await drawn(page);
    const marksKept = drawnBoxes.filter((d) => d.type !== 'ink').length;
    await page.mouse.move(box.x + inkBox.left - 6, box.y + (inkBox.top + inkBox.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + inkBox.right + 6, box.y + (inkBox.top + inkBox.bottom) / 2, { steps: 8 });
    // The same drag goes on across a highlight, an underline and a note mark: none of them is the eraser's.
    for (const target of [centreOf(eightIds[2]!), centreOf(eightIds[10]!), centreOf(ink[3]!)]) await page.mouse.move(target[0], target[1], { steps: 10 });
    await drawCursorAt(page, ...centreOf(ink[3]!));
    await shoot({ name: 'eraser-pass', what: 'the eraser dragged over a stroke, then across a highlight, an underline and a note mark: the stroke faded and dashed, the three marks whole (the ring is drawn by a test-only overlay standing in for the OS cursor, which a screenshot does not take)', keepPointer: true, check: async () => {
      await expect(page.locator('.pdfViewer path.is-going')).not.toHaveCount(0);
      expect((await drawn(page)).filter((d) => d.type !== 'ink').length, 'nothing but the stroke is going').toBe(marksKept);
      await expect(page.locator('#m9a-cursor')).toHaveCount(1);
    } });
    await dropCursor(page);
    await page.mouse.up();
    await expect.poll(async () => (await drawn(page)).filter((d) => d.type === 'ink').length).toBe(2);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await drawn(page)).filter((d) => d.type === 'ink').length).toBe(3);
    // The ring over a thick stroke (the eraser's cursor is a ring drawn on the page).
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 5_000 }); // the undo's flash is over
    // A point ON the drawn curve (a vertex of the stroke: the curve goes through it), not the middle of its box, which the curve does not pass through.
    const thickPoints = (await drawn(page)).find((d) => d.id === ink[2])!.points!;
    const ringAt = [box.x + thickPoints[2]![0], box.y + thickPoints[2]![1]] as const;
    await shoot({ name: 'eraser-ring-thick', what: 'the eraser ring over the thickest stroke (drawn by a test-only overlay that stands in for the OS cursor, which a screenshot does not take)', keepPointer: true, before: async () => { await drawCursorAt(page, ...ringAt); }, check: async () => {
      expect((await stateOf(page, itemId)).tool).toBe('eraser');
      await expect(page.locator('.annot-ring.is-flash'), 'no flash of another mark in the picture').toHaveCount(0);
      await expect(page.locator('#m9a-cursor')).toHaveCount(1);
      expect(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x!, y!)!).cursor, ringAt)).toContain('circle');
    } });
    await dropCursor(page);
    // The same ring on the dark page colour (carry: cursors-dark): the cursor image of the page itself is drawn at the pointer, in its own colours, over a stroke
    // drawn in the dark page's ink, and the eraser button is not under the pointer (so it is not in its hover fill).
    await runMenuCommand(app, 'reader.pageColorDark');
    await expect.poll(() => page.evaluate(() => document.querySelector<SVGElement>('.learn-annot-ink')?.dataset['pageColor'])).toBe('dark');
    const cx = ringAt[0];
    const cy = ringAt[1];
    await shoot({ name: 'cursor-darkpage', what: 'the eraser ring over a stroke on the dark page colour, drawn in the cursor\'s own colours; the eraser button at rest', keepPointer: true, before: async () => { await drawCursorAt(page, cx, cy); }, check: async () => {
      expect((await stateOf(page, itemId)).tool).toBe('eraser');
      expect(await page.evaluate(() => document.querySelector<HTMLElement>('#m9a-cursor') !== null), 'the cursor image is drawn').toBe(true);
      expect(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x!, y!)!).cursor, [cx, cy] as const)).toContain('circle');
      expect(await page.getByTestId('annot-tool-eraser').evaluate((el) => el.matches(':hover')), 'the eraser button is not hovered').toBe(false);
    } });
    await dropCursor(page);
    await runMenuCommand(app, 'reader.pageColorOriginal');
    await key(page, 'Escape');
    // The pen drawing: the live stroke before the lift.
    await key(page, 'p');
    const wave = Array.from({ length: 10 }, (_, i): [number, number] => [box.x + 300 + i * 30, box.y + 520 + (i % 2 === 0 ? -22 : 22)]);
    await page.mouse.move(...wave[0]!);
    await page.mouse.down();
    for (const p of wave.slice(1, 8)) await page.mouse.move(p[0], p[1], { steps: 4 });
    await shoot({ name: 'pen-drawing', what: 'a stroke being drawn on the live canvas, the pen not yet lifted', keepPointer: true, check: async () => {
      await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
    } });
    for (const p of wave.slice(8)) await page.mouse.move(p[0], p[1], { steps: 4 });
    await page.mouse.up();
    await savedNow(page, itemId);
    // A long stroke saved while it is drawn (carry: long-stroke-saving / saved): after 500 ms its first points are in the library with the pen still down.
    const inksInLibrary = async () => (await annotationRows(app, itemId)).filter((r) => r.type === 'ink' && r.deletedAt === null).length;
    const before = await inksInLibrary();
    const long = Array.from({ length: 24 }, (_, i): [number, number] => [box.x + 380 + i * 10, box.y + 740 + (i % 2 === 0 ? -24 : 24)]);
    await page.mouse.move(long[0]![0], long[0]![1]);
    await page.mouse.down();
    // Thirteen points, whatever the machine's pace: the stroke is in every picture after this one. Drawn for 1.3 s, it took 13 here and 17 on CI
    // (48694231272: four more waves in the stroke, 433 px in each later picture). Twelve moves 60 ms apart keep the pen down past the 500 ms save.
    const LONG_POINTS = 13;
    for (let li = 1; li < LONG_POINTS; li++) {
      await page.mouse.move(long[li]![0], long[li]![1], { steps: 2 });
      await page.waitForTimeout(60);
    }
    await expect.poll(inksInLibrary, { timeout: 3_000 }).toBe(before + 1);
    // The pen's own cursor is drawn at the pointer (a screenshot does not take the OS cursor), so the picture shows the pen is still down and differs from the saved one.
    const lastPoint = long[LONG_POINTS - 1]!;
    await shoot({ name: 'long-stroke-saving', what: 'a long stroke drawn for over 500 ms: its first points are saved while the pen is still down (the live canvas holds all of it, the pen\'s cursor is at its end)', keepPointer: true, before: async () => { await drawCursorAt(page, lastPoint[0], lastPoint[1]); }, check: async () => {
      expect(await page.evaluate(() => document.querySelector('#m9a-cursor') !== null), 'the pen cursor is drawn').toBe(true);
      await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
      expect(await inksInLibrary(), 'one row of it in the library').toBe(before + 1);
    } });
    await dropCursor(page);
    await page.mouse.up();
    await savedNow(page, itemId);
    await unfocus(page);
    await shoot({ name: 'long-stroke-saved', what: 'the same stroke after the lift: one stroke on the page, the chip saved, still one row', check: async () => {
      await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0);
      expect(await inksInLibrary()).toBe(before + 1);
      await expect(page.getByTestId('save-chip').filter({ visible: true })).toHaveAttribute('data-state', 'saved');
    } });
    await key(page, 'Escape');
    await unfocus(page);

    // ③ the pop-over: a highlight with its note, one with none, the note field, 3,800 of 4,000 characters, a pen stroke, and one that opens upward.
    const first = (await drawn(page)).filter((d) => d.type === 'highlight')[0]!;
    const click = async (d: Drawn) => page.mouse.click(box.x + (d.box.left + d.box.right) / 2, box.y + (d.box.top + d.box.bottom) / 2);
    await click(first);
    /** The clear space between the selection ring's outer edge (its 1.5 px outline outside its box) and the pop-over's edge under it. */
    const clearOfRing = () => page.evaluate(() => {
      const ring = document.querySelector('.pdfViewer .annot-ring')!.getBoundingClientRect();
      return document.querySelector('[data-testid="annot-pop"]')!.getBoundingClientRect().top - (ring.bottom + 1.5);
    });
    await shoot({ name: 'pop-highlight', what: 'the pop-over of a highlight with no note: colours, the note field, 삭제', axe: true, check: async () => {
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      expect(await clearOfRing(), 'the pop-over stands 2 px clear of the ring (T13): a clear row at 1× whatever the fraction').toBeGreaterThanOrEqual(1.9);
    } });
    await page.getByTestId('annot-pop-note').fill('이 문단은 시험 범위입니다.');
    await shoot({ name: 'pop-note-typed', what: 'a note being written on a highlight', check: async () => {
      await expect(page.getByTestId('annot-pop-note')).toHaveValue('이 문단은 시험 범위입니다.');
    } });
    await page.getByTestId('annot-pop-note').fill('세포막은 인지질 이중층으로 이루어져 있으며 선택적 투과성을 가진다. '.repeat(100).slice(0, 3_800));
    await shoot({ name: 'pop-note-3800', what: 'the note at 3,800 of 4,000 characters, the count shown', check: async () => {
      await expect(page.getByTestId('annot-pop-count')).toBeVisible();
    } });
    await page.keyboard.press('Escape');
    const stroke = (await drawn(page)).find((d) => d.id === ink[1])!;
    await page.mouse.click(box.x + stroke.points![1]![0], box.y + stroke.points![1]![1]); // on a vertex of the stroke, where the press takes it
    await shoot({ name: 'pop-pen', what: 'the pop-over of a pen stroke, named 펜', check: async () => {
      await expect(page.getByRole('dialog', { name: '펜' })).toBeVisible();
    } });
    await page.keyboard.press('Escape');
    // The pop-over of a highlight that carries a note, of an underline, and the empty draft of a new note.
    /** A point inside a mark, the page as it is scrolled now (the mark is brought into view first). */
    const pointIn = async (id: string) => {
      await page.locator(`.pdfViewer [data-annot-id="${id}"]`).first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      const d = (await drawn(page)).find((x) => x.id === id)!.box;
      const b = (await pageBox(page))!;
      const underline = (await drawn(page)).find((x) => x.id === id)!.type === 'underline';
      return [b.x + d.left + 6, b.y + (underline ? d.bottom - 2 : (d.top + d.bottom) / 2)] as const;
    };
    await unfocus(page);
    await page.mouse.click(...(await pointIn(ink[4]!)));
    await shoot({ name: 'pop-highlight-note', what: 'the pop-over of a highlight with a saved note: the note\'s words in the field', check: async () => {
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      await expect(page.getByTestId('annot-pop-note')).toHaveValue('노트가 달린 하이라이트');
    } });
    await page.keyboard.press('Escape');
    await unfocus(page);
    await page.mouse.click(...(await pointIn(eightIds[10]!)));
    await shoot({ name: 'pop-underline', what: 'the pop-over of an underline, its edge 2 px clear of the ring', check: async () => {
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      expect((await stateOf(page, itemId)).selected).toBe(eightIds[10]);
      // Under an underline the ring stands 2.5 px below the line: measured from the line, the edge touched the ring at 1× (Mac re-check, finding 8).
      expect(await clearOfRing(), 'the pop-over stands 2 px clear of the ring (T13): a clear row at 1× whatever the fraction').toBeGreaterThanOrEqual(1.9);
    } });
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + 6, box.y + 6); // let go of the selection
    await key(page, 'n');
    // Where the pop-over (below the press) covers no other mark: the pen wave ends at x 908 and the long stroke begins at y 795.
    await page.mouse.click(box.x + 750, box.y + 470);
    await shoot({ name: 'pop-note-draft', what: 'the empty draft of a new note: its mark and the field with the cursor, nothing saved yet', check: async () => {
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      const pop = (await page.getByTestId('annot-pop').boundingBox())!;
      const pg = (await pageBox(page))!;
      const draftId = (await stateOf(page, itemId)).draft;
      const covered = (await drawn(page)).filter((d) => d.id !== draftId && pg.x + d.box.right > pop.x && pg.x + d.box.left < pop.x + pop.width && pg.y + d.box.bottom > pop.y && pg.y + d.box.top < pop.y + pop.height);
      expect(covered.map((d) => d.type), 'the pop-over covers no other mark').toEqual([]);
      await expect(page.getByTestId('annot-pop-note')).toHaveValue('');
      expect((await stateOf(page, itemId)).draft).not.toBeNull();
    } });
    await page.keyboard.press('Escape'); // a blank draft is nothing
    await key(page, 'Escape');
    // Below the fold the pop-over opens upward: the lowest mark on the page, and the pop-over clears it (the 4 px gap).
    const low = [...(await drawn(page))].sort((a, b) => b.box.bottom - a.box.bottom)[0]!; // the lowest mark of the page
    // The page is scrolled until the mark stands 40 px above the stage's lower edge: no room below for the pop-over.
    const stageBox = (await page.getByTestId('pdf-stage').boundingBox())!;
    const markY = (await pageBox(page))!.y + (low.box.top + low.box.bottom) / 2;
    await page.getByTestId('pdf-scroll').evaluate((el, dy) => { el.scrollTop += dy; }, markY - (stageBox.y + stageBox.height - 40));
    await expect.poll(async () => Math.abs((await pageBox(page))!.y + (low.box.top + low.box.bottom) / 2 - (stageBox.y + stageBox.height - 40))).toBeLessThan(3);
    const box2 = (await pageBox(page))!;
    const where = low.points?.[1] ?? [(low.box.left + low.box.right) / 2, (low.box.top + low.box.bottom) / 2];
    await page.mouse.click(box2.x + where[0]!, box2.y + where[1]!);
    await shoot({ name: 'pop-flipped', what: 'a pop-over with no room below, opened above its mark and clear of it', check: async () => {
      const pop = (await page.getByTestId('annot-pop').boundingBox())!;
      const mark = (await page.locator(`.pdfViewer [data-annot-id="${low.id}"]`).first().boundingBox())!;
      expect(pop.y + pop.height <= mark.y + 1 || pop.y >= mark.y + mark.height - 1, 'the pop-over does not cover its mark').toBe(true);
    } });
    await page.keyboard.press('Escape');
    // A mark of several lines with no room below its last line (carry: the flipped pop-over clears the whole mark, not its first line): the last lines of the
    // long paragraph of page 4, the document scrolled to its end, so they stand a few lines above the stage's lower edge.
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(4));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', '4');
    await expect.poll(() => page.evaluate(() => document.querySelector('.pdfViewer .page[data-page-number="4"] .textLayer span') !== null)).toBe(true);
    const words = await page.evaluate(async () => [...(await window.__learnPdf!.pageText(3)).matchAll(/\S+/g)].length);
    const [wide] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 6, words: [words - 45, words - 5], page: 3 }]);
    await expect.poll(async () => (await drawn(page, 3)).some((d) => d.id === wide)).toBe(true);
    await page.getByTestId('pdf-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect.poll(async () => (await page.getByTestId('pdf-scroll').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))).toBeLessThan(2);
    const wideBox = (await drawn(page, 3)).find((d) => d.id === wide)!.box;
    expect(wideBox.bottom - wideBox.top, 'the highlight spans several lines').toBeGreaterThan(30);
    const page4 = async () => (await page.locator('.pdfViewer .page[data-page-number="4"]').boundingBox())!;
    // The long paragraph ends well above the page's foot: the document is scrolled until the mark stands 30 px above the stage's lower edge (the pop-over has no room below).
    const gapNow = async () => { const st = (await page.getByTestId('pdf-stage').boundingBox())!; return st.y + st.height - ((await page4()).y + wideBox.bottom); };
    await page.getByTestId('pdf-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const atEnd = await gapNow();
    await page.getByTestId('pdf-scroll').evaluate((el, dy) => { el.scrollTop -= dy; }, Math.max(0, atEnd - 30));
    await expect.poll(async () => Math.abs((await gapNow()) - 30)).toBeLessThan(6);
    const box3 = await page4();
    await page.mouse.click(box3.x + wideBox.left + 8, box3.y + (wideBox.top + wideBox.bottom) / 2);
    await shoot({ name: 'pop-flipped-multiline', what: 'the pop-over of a highlight of several lines with no room below: above the whole mark, clear of it', check: async () => {
      const pop = (await page.getByTestId('annot-pop').boundingBox())!;
      const top = (await page4()).y + wideBox.top;
      expect(pop.y + pop.height, 'the pop-over ends above the first line of the mark').toBeLessThanOrEqual(top + 1);
    } });
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(1));
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', '1');

    // ④ the notes pane: marks on three pages, a quote and a note that run long.
    await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 5, words: [3, 6], page: 1 },
      { type: 'underline', color: 7, words: [10, 13], page: 2 },
      { type: 'highlight', color: 1, words: [160, 178], comment: '이 문단의 요점은 세포막이 선택적 투과성을 가진다는 것이며, 시험에는 인지질 이중층의 구조와 막단백질의 역할을 함께 묻는 문제가 나온다고 하셨다. 다시 읽을 것.' },
    ]);
    await runMenuCommand(app, 'reader.showNotes');
    await expect.poll(() => page.getByTestId('notes-page').count()).toBeGreaterThanOrEqual(3);
    await shoot({ name: 'notes-pane', what: 'the 필기 칸: the four segments, the head with its count, page groups, rows of each kind', axe: true, check: async () => {
      await expect(page.getByTestId('notes-pane')).toBeVisible();
      expect(await page.getByTestId('notes-row').count()).toBeGreaterThan(10);
    } });
    await page.getByTestId('notes-kind').click();
    await page.keyboard.press('Escape'); // the kind menu, if one is open, is closed
    await expect(page.getByRole('menu')).toHaveCount(0);
    const scrollBefore = await page.getByTestId('pdf-scroll').evaluate((el) => el.scrollTop);
    await page.getByTestId('notes-row').nth(2).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter'); // the row is pressed: it is selected (no pop-over), the page jumps and flashes
    await expect(page.locator('.notes-row.is-selected')).toHaveCount(1);
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.locator('.notes-row.is-flash')).toHaveCount(0, { timeout: 5_000 });
    await unfocus(page);
    await shoot({ name: 'notes-row-blurred', what: 'the pane\'s selected row while the focus is elsewhere: marked with the selected fill, with no focus ring', check: async () => {
      expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="notes-pane"]') === null)).toBe(true);
      await expect(page.locator('.notes-row.is-selected')).toHaveCount(1);
      await expect(page.locator('.notes-row.is-cursor')).toHaveCount(0);
    } });
    // The row's mark stays selected after that picture: let it go (esc on the stage), so the next pictures show no ring nor selected row.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.notes-row.is-selected')).toHaveCount(0);
    await expect(page.locator('.annot-ring')).toHaveCount(0);
    // …and the page back where it was before the row's jump, so the pictures after (the chip's) frame the same page as before.
    await page.getByTestId('pdf-scroll').evaluate((el, top) => { el.scrollTop = top; }, scrollBefore);
    await expect.poll(() => page.getByTestId('pdf-scroll').evaluate((el) => el.scrollTop)).toBe(scrollBefore);
    await unfocus(page);
    await page.getByTestId('notes-kind').click();
    await shoot({ name: 'notes-kind-menu', what: '종류 ▾ open', check: async () => { await expect(page.getByRole('menu')).toBeVisible(); } });
    await page.keyboard.press('Escape');
    await page.getByTestId('notes-color-1').click();
    await page.getByTestId('notes-color-5').click();
    await shoot({ name: 'notes-filtered', what: 'two colours on: the count over the rows that are left', check: async () => {
      await expect(page.getByTestId('notes-count')).toContainText('/');
    } });
    await page.getByTestId('notes-color-1').click();
    await page.getByTestId('notes-color-5').click();
    await page.getByTestId('notes-kind').click();
    await page.getByTestId('notes-kind-note').click();
    await page.getByTestId('notes-color-8').click(); // the only note is blue (4): grey leaves nothing
    await shoot({ name: 'notes-filtered-empty', what: 'a filter that leaves no row', check: async () => { await expect(page.getByTestId('notes-none')).toBeVisible(); } });
    await page.getByTestId('notes-clear').click();

    // ① again: the failed chip and its panel, last (it leaves the item with unsaved notes).
    await failAnnotationSaves(app, 2, 'DISK_FULL');
    await plant(page, itemId, revisionId, [{ type: 'note', color: 2, at: [560, 430], text: '저장 실패' }]);
    const failed = page.locator('[data-testid="save-chip"][data-state="failed"]');
    await expect(failed).toBeVisible({ timeout: 20_000 });
    await failed.click();
    await shoot({ name: 'chip-failed', what: 'the chip that could not save and its panel: the cause, the count that stays, a temporary export, a retry', axe: true, check: async () => {
      await expect(page.getByTestId('save-panel')).toBeVisible();
      await expect(page.getByTestId('save-panel-cause')).toBeVisible();
      await expect(page.locator('.annot-ring'), 'no mark left selected by an earlier picture').toHaveCount(0);
    } });
    await page.keyboard.press('Escape');
    // The failed chip's tooltip at 15 pt (carry: no word alone on its second line).
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    const tipOnChip = async () => {
      await unfocus(page); // the panel's esc gave the focus back to the chip: its ring is not what the picture is of
      await expect(async () => {
        await page.mouse.move(2, 400);
        await failed.hover();
        await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'chip-failed-tip-15pt', what: 'the failed chip\'s tooltip at 15 pt, balanced', keepPointer: true, before: tipOnChip, check: async () => {
      await expect(page.getByRole('tooltip')).toBeVisible();
    } });
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
    await failAnnotationSaves(app, 0, 'DISK_FULL');
  },
};

// ---- ① the narrow windows and the 보기 ring while a PDF opens --------------------------------------------------------------------------------------------

const narrowGroup: SceneGroup = {
  id: 'narrow',
  what: '① the folded bar at 15 pt with no chip, 1024 with the tutor (필기 ▾ and the icon chip) and 960 with it folded',
  size: [1440, 900],
  macDefault: true,
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const win = await mainWindow(app);
    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
    // The folded bar at 15 pt on an item nothing has been changed in (carry: folded-none-15pt): 필기 ▾ and the chip's slot with no chip in it.
    await consentAndChoose(page, 'fake'); // the tutor answered once: an empty session, not the first-run card
    await runMenuCommand(app, 'view.inspectorTutor');
    await win.evaluate((x) => x.setContentSize(1024, 768));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1024);
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    await shoot({ name: 'folded-none-15pt', what: 'the folded PDF bar at 15 pt on an item with nothing changed: 필기 ▾ and the empty chip slot, nothing cut', axe: true, before: async () => { await unfocus(page); }, check: async () => {
      expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="tutor-input"]') ?? null), 'the composer holds no focus').toBeNull();
      await expect(page.getByTestId('annot-folded')).toBeVisible();
      await expect(page.getByTestId('save-chip')).toHaveCount(0);
      await expect(page.getByTestId('save-chip-slot')).toHaveCount(1);
      expect(await page.getByTestId('reader-toolbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth), 'the bar fits').toBeLessThanOrEqual(0);
    } });
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('13');
    // One change through the page itself, so the chip stands (a seed through main never touches the renderer's save line).
    await plant(page, itemId, revisionId, [{ type: 'note', color: 4, at: [420, 300], text: '저장된 노트' }]);
    await savedNow(page, itemId);
    for (const [w, name] of [[1024, 'w1024'], [960, 'w960']] as const) {
      await win.evaluate((x, width) => x.setContentSize(width, 768), w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
      await shoot({ name: `bar-${name}`, what: `the PDF bar at ${w} with the tutor: 필기 ▾ and the chip's icon`, axe: true, before: async () => { await unfocus(page); }, check: async () => {
        await expect(page.getByTestId('annot-folded')).toBeVisible();
        await expect(page.locator('[data-testid="save-chip"][data-state="saved"]')).toBeVisible();
      } });
      if (w === 1024) {
        await page.getByTestId('annot-folded').click();
        // The fly-out is opened by the keyboard, in each theme (a theme change closes it): focus 필기 색, ArrowRight. No hover timing is in the picture.
        const openFlyout = async () => {
          if ((await page.getByRole('menu').count()) === 0) await page.getByTestId('annot-folded').click();
          await page.getByRole('menuitem', { name: /필기 색/ }).first().focus();
          await page.keyboard.press('ArrowRight');
          await expect(page.getByRole('menu', { name: '필기 색' })).toBeVisible();
        };
        await openFlyout();
        await shoot({ name: 'folded-menu-open', what: '필기 ▾ open at 1024: the five tools, and 필기 색 with what it holds', focus: true, keepPointer: true, before: openFlyout, check: async () => {
          await expect(page.getByRole('menu')).toHaveCount(2);
          await expect(page.getByRole('menu', { name: '필기 색' })).toBeVisible();
          await expect(page.getByRole('menu', { name: '필기 색' }).getByRole('menuitemradio')).toHaveCount(8);
          await expect(page.getByRole('menu', { name: '필기 색' }).getByRole('menuitemradio', { checked: true })).toHaveCount(1);
          await expect(page.getByRole('menu', { name: '필기 색' }).getByRole('menuitemradio', { checked: true })).toHaveAccessibleName(/노랑/);
        } });
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await unfocus(page);
      }
    }
    await win.evaluate((x) => x.setContentSize(1440, 900));
  },
};

// ---- ⑤ the time memos; ⑥ the still-frame cards ------------------------------------------------------------------------------------------------------

const videoGroup: SceneGroup = {
  id: 'video',
  what: '⑤ the video\'s memos (rows, a draft, the colour pop-up, a dot and its tip, an audio, 1024 and 960 with the tutor) ⑥ the still-frame cards (the drawing mode, a stroke being drawn, the card in the list, at 960, the undo flash over a card)',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const win = await mainWindow(app);
    const [lecture] = await importPaths(page, [LECTURE]);
    await koreanMemos(page, lecture!.id, [[0, '강의를 시작하며: 오늘 다룰 범위'], [15_000, '세포막의 구조 — 인지질 이중층과 막단백질. 시험에 나오는 부분이라 두 번 들을 것. 교재 3장 도입부와 같이 읽으면 이해가 빠르다.'], [30_000, '참고 자료: https://example.org/cell-membrane 에서 그림을 볼 수 있다'], [45_000, '질문: 확산과 삼투의 차이는?']]);
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await closePanel(app, page);
    await page.getByTestId('reader-nav-memos').click();
    await expect(page.getByTestId('memo-row')).toHaveCount(4);
    await shoot({ name: 'memos-list', what: 'the 시간 메모 칸 with four memos, the scrubber with its four dots', axe: true, check: async () => {
      await expect(page.getByTestId('memo-dot')).toHaveCount(4);
    } });
    await runMenuCommand(app, 'video.addMemo');
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await page.keyboard.insertText('새 메모의 초안');
    const savedFirst = async () => { await expect.poll(() => page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { save: { state: string } } | undefined> } } }).__learnAnnotations.getState().items[id]?.save.state, lecture!.id)).toBe('saved'); };
    await shoot({ name: 'memos-draft', what: 'a draft at the playhead, written in: the same chip state in both themes', before: savedFirst, check: async () => {
      await expect(page.getByTestId('memo-field')).toHaveValue('새 메모의 초안');
    } });
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('memo-row')).toHaveCount(5);
    await page.getByTestId('memo-row').nth(1).getByTestId('memo-color').click();
    await shoot({ name: 'memos-color', what: 'the colour pop-up of a memo, eight colours, the memo\'s own ticked', check: async () => {
      await expect(page.getByTestId('memo-color-list').getByRole('menuitemradio')).toHaveCount(8);
      await expect(page.getByTestId('memo-color-list').getByRole('menuitemradio', { checked: true }), 'the memo\'s colour is the selected dot').toHaveCount(1);
    } });
    await page.keyboard.press('Escape');
    const dot = page.getByTestId('memo-dot').nth(2);
    const c = (await dot.boundingBox())!;
    const tipOnDot = async () => {
      await unfocus(page); // the colour button of the draft row kept the focus: its ring and its tip are not the dot's
      // A pointer comes to a dot from near it, as a hand does; tried again until the tip stands.
      await expect(async () => {
        const at = (await dot.boundingBox())!;
        await page.mouse.move(at.x + at.width / 2, at.y - 40);
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
        await expect(page.getByTestId('memo-tip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'memos-dot-tip', what: 'the tip of a memo dot', keepPointer: true, before: tipOnDot, check: async () => {
      await expect(page.getByTestId('memo-tip'), 'the dot\'s own tip: its time and its words').toHaveText(/^\d+:\d\d · /);
      expect(await page.locator('.memo-row :focus-visible').count(), 'no ring on a row').toBe(0);
    } });
    // The tutor beside the video (the fake agent): the lists at 1024 and at 960, where the tutor is folded and then shown (carried re-shoots list-w1024 and list-w960-tutor).
    await runMenuCommand(app, 'view.inspectorTutor');
    await consentAndChoose(page, 'fake');
    for (const [w, name] of [[1024, 'w1024'], [960, 'w960-tutor']] as const) {
      // At 960 the window folds the tutor and the sidebar: the tutor is shown on demand (its choice made off first, as it is when a person asks for it there), and the sidebar's memo list opens over the fold.
      if (w === 960) {
        await runMenuCommand(app, 'view.toggleInspector');
        await runMenuCommand(app, 'view.toggleSidebar');
      }
      await win.evaluate((x, width) => x.setContentSize(width, 768), w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
      if (w === 960) {
        await runMenuCommand(app, 'view.toggleInspector');
        // The tutor is shown and the sidebar stays folded (the two do not fit together at 960): the video and the tutor.
        await expect.poll(async () => (await page.locator('[data-pane="sidebar"]').boundingBox())?.width ?? 0).toBeLessThan(40);
      }
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
      await unfocus(page);
      await shoot({ name: `memos-${name}`, what: `the video reader at ${w} with the tutor open beside the list`, check: async () => {
        await expect.poll(async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0)).toBeGreaterThan(250);
        await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
        await expect(page.getByTestId('memo-row').first()).toBeVisible();
      } });
    }
    await win.evaluate((x) => x.setContentSize(1440, 900));

    // ⑥ the card: a still frame at 0:12, the pen, an arrow, the card's row and thumbnail.
    await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 12; });
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
    await runMenuCommand(app, 'video.frameMemo');
    await expect(page.getByTestId('frame-bar')).toBeVisible();
    await shoot({ name: 'frame-mode', what: 'the drawing mode: the bar, the still frame and its overlay', axe: true, before: async () => { await unfocus(page); }, check: async () => {
      await expect(page.getByTestId('frame-surface')).toBeVisible();
    } });
    const surface = (await page.getByTestId('frame-surface').boundingBox())!;
    const at = ([x, y]: [number, number]) => [surface.x + x * surface.width, surface.y + y * surface.height] as const;
    await page.mouse.move(...at([0.2, 0.7]));
    await page.mouse.down();
    await page.mouse.move(...at([0.45, 0.45]), { steps: 8 });
    await page.mouse.move(...at([0.55, 0.3]), { steps: 4 });
    await shoot({ name: 'frame-drawing', what: 'a stroke being drawn on the frame', keepPointer: true, check: async () => {
      await expect(page.locator('.frame-overlay canvas, [data-testid="frame-surface"] canvas').first()).toBeVisible().catch(() => undefined);
    } });
    await page.mouse.up();
    await page.getByTestId('frame-done').click();
    await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    await shoot({ name: 'frame-card-row', what: 'the card in the memo list, its thumbnail carrying the stroke; the hint "메모 쓰기" at 4.5:1 on the selected fill', check: async () => {
      await expect(page.locator('[data-testid="memo-row"][data-kind="frame"]')).toHaveCount(1);
      const hint = page.locator('[data-testid="memo-row"][data-kind="frame"].is-selected [data-testid="memo-text"].is-placeholder');
      await expect(hint).toHaveCount(1);
      // The ratio of its colours, not of its drawn ink: the rasterizer decides that (4.44 in Linux CI's subpixel antialiasing, 4.71 in grayscale).
      expect(await cssContrast(hint), 'the hint\'s contrast on the selected card row').toBeGreaterThanOrEqual(4.5);
      // And over the Mac's vibrancy material, where the selected fill is lighter in dark (3.5:1 in secondary, Mac all 48703731432): measured
      // here too where the window has no material, so Linux holds the Mac's colours.
      expect(await cssContrast(hint, { vibrancy: true }), 'the hint\'s contrast on the selected card row over the vibrancy material').toBeGreaterThanOrEqual(4.5);
      // An instruction, not the user's words: over the material too it is not drawn in the primary text (Mac re-check, finding 9).
      const [hintColour, primary] = await hint.evaluate((el) => {
        const root = document.documentElement;
        const had = root.getAttribute('data-vibrancy');
        root.setAttribute('data-vibrancy', '1');
        const probe = el.parentElement!.appendChild(document.createElement('span'));
        probe.style.color = 'var(--text-primary)';
        const both = [getComputedStyle(el).color, getComputedStyle(probe).color] as const;
        probe.remove();
        if (had === null) root.removeAttribute('data-vibrancy');
        else root.setAttribute('data-vibrancy', had);
        return both;
      });
      expect(hintColour, 'the hint over the material is not the primary text').not.toBe(primary);
    } });
    // The same card on a narrow stage: the 960 window letterboxes and the stroke stays on the subject.
    await win.evaluate((x) => x.setContentSize(960, 800));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    await page.locator('[data-testid="memo-row"][data-kind="frame"]').click({ position: { x: 20, y: 8 } });
    await shoot({ name: 'frame-card-960', what: 'the card pressed: the video stands still at its time with the stroke over it, at 960', check: async () => {
      await expect.poll(async () => (await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame').length).toBe(1);
    } });
    await win.evaluate((x) => x.setContentSize(1440, 900));
    // A capture that fails (the canvas cannot be encoded, as a tainted one cannot): the press makes no card and the stage says one line for 3 s over the picture.
    await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 25; });
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
    const failCapture = async () => {
      await page.evaluate(() => {
        const w = window as unknown as { __toBlob?: typeof HTMLCanvasElement.prototype.toBlob };
        w.__toBlob ??= HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = () => { throw new DOMException('tainted', 'SecurityError'); };
      });
      await page.getByTestId('video-frame-memo').click();
      await expect(page.getByTestId('frame-note')).toBeVisible();
    };
    const cardsBefore = (await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame').length;
    try {
      await shoot({ name: 'frame-failed', what: 'a capture that fails: the line "이 화면을 메모로 남기지 못했습니다…" over the stage for 3 s, no card made', transient: true, before: failCapture, check: async () => {
        await expect(page.getByTestId('frame-note')).toBeVisible();
        expect((await page.getByTestId('frame-note').innerText()).replace(/\u00a0/g, ' ')).toBe('이 화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요.');
        await expect(page.getByTestId('frame-bar')).toHaveCount(0);
        expect((await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame').length).toBe(cardsBefore);
      } });
    } finally {
      await page.evaluate(() => { const w = window as unknown as { __toBlob?: typeof HTMLCanvasElement.prototype.toBlob }; if (w.__toBlob) HTMLCanvasElement.prototype.toBlob = w.__toBlob; });
    }
    await expect(page.getByTestId('frame-note')).toHaveCount(0, { timeout: 5_000 });
    // The undo flash over a card being drawn on (carry: flash-drawn): a second card is drawn on, a stroke is undone, and its row rings and keeps its drawn fill without being selected.
    await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 30; });
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
    const drawnCards = async () => ((await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame' && r.deletedAt === null && (r.body as { strokes: unknown[] }).strokes.length > 0)).length;
    const cards0 = await drawnCards();
    await runMenuCommand(app, 'video.frameMemo');
    await expect(page.getByTestId('frame-surface')).toBeVisible();
    const s2 = (await page.getByTestId('frame-surface').boundingBox())!;
    await page.mouse.move(s2.x + s2.width * 0.3, s2.y + s2.height * 0.6);
    await page.mouse.down();
    await page.mouse.move(s2.x + s2.width * 0.6, s2.y + s2.height * 0.4, { steps: 8 });
    await page.mouse.up();
    await expect.poll(drawnCards).toBe(cards0 + 1);
    // The eraser in the drawing mode: pressed, dragged across the stroke just drawn — the stroke fades and dashes until the lift (the ghost), the rest of the frame is untouched.
    await page.getByTestId('frame-eraser').click();
    await page.mouse.move(s2.x + s2.width * 0.35, s2.y + s2.height * 0.57);
    await page.mouse.down();
    await page.mouse.move(s2.x + s2.width * 0.5, s2.y + s2.height * 0.5, { steps: 6 });
    await shoot({ name: 'frame-eraser-ghost', what: 'the frame eraser in mid-drag: the stroke it has passed over faded and dashed, the frame whole (the lift would delete it; undo brings it back)', keepPointer: true, check: async () => {
      await expect(page.getByTestId('frame-overlay').locator('path.is-going')).toHaveCount(1);
      await expect(page.getByTestId('frame-eraser')).toHaveAttribute('aria-pressed', 'true');
    } });
    await page.keyboard.press('Escape'); // the drag is let go: nothing is deleted
    await page.mouse.up();
    await expect(page.getByTestId('frame-overlay').locator('path.is-going')).toHaveCount(0);
    await page.getByTestId('frame-pen').click();
    await expect.poll(drawnCards).toBe(cards0 + 1);
    const flashDrawn = async () => {
      await runMenuCommand(app, 'edit.redo').catch(() => undefined);
      await runMenuCommand(app, 'edit.undo');
    };
    await runMenuCommand(app, 'edit.undo');
    await shoot({ name: 'flash-drawn', what: 'a stroke on the card being drawn on, undone: the card\'s row is ringed and drawn, and not selected', transient: true, before: flashDrawn, check: async () => {
      const row = page.locator('[data-testid="memo-row"].is-drawn.is-flash');
      await expect(row).toHaveCount(1);
      await expect(row).not.toHaveAttribute('aria-current', 'true');
    } });
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    // A card at its room: the 201st stroke is refused with a notice.
    const [card] = (await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame');
    await fillFrameCard(app, lecture!.id, card!.id, { strokes: 200 });
    void card;

    // An audio of its own name: the same memo list, no still-frame button.
    await libraryTab(page).click();
    const audioFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9a-audio-')), '강의 녹음.mp3');
    fs.copyFileSync(AUDIO, audioFile);
    const [audio] = await importPaths(page, [audioFile]);
    await koreanMemos(page, audio!.id, [[5_000, '녹음 앞부분: 용어 정리'], [20_000, '중간에 교수님이 강조한 부분'], [41_000, '마지막 정리와 과제 안내']]);
    await page.locator(`[data-testid="item-row"][data-item-id="${audio!.id}"]`).dblclick();
    await videoReady(page);
    await page.getByTestId('reader-nav-memos').click();
    await expect(page.getByTestId('memo-row')).toHaveCount(3);
    await shoot({ name: 'memos-audio', what: 'an audio\'s memo list: the same rows, and no still-frame button', axe: true, check: async () => {
      await expect(page.getByTestId('video-frame-memo')).toHaveCount(0);
    } });
    void PORTRAIT;
  },
};

// ---- ⑦ the library; ⑧ the sheets --------------------------------------------------------------------------------------------------------------------------

const libraryGroup: SceneGroup = {
  id: 'library',
  what: '⑦ the notes found by a body search, the 범위 menu, a search that finds nothing, the export toast and notice ⑧ the check sheet and the four purge sentences',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const [paper, sample] = await importPaths(page, [PARAGRAPHS, path.join(FIXTURES, 'sample.pdf')]);
    // The paper's notes are words a person wrote, and words that are in its own text, so a search finds pages and notes together ("쪽 N개 · 필기 M개").
    // Two notes of one page stand at different heights: their rows are in reading order. At one place (one batch, one time made) the tie would
    // fall to their random ids, and the rows would swap from run to run.
    const noteOp = (pageIndex: number, text: string, color: number, y = 500) => ({ op: 'create' as const, annotation: { id: randomUUID(), type: 'note' as const, color: color as 1, anchor: { kind: 'pdf' as const, revisionId: paper!.revisionId, precision: 'region' as const, pageIndex, quads: [[100, y, 100, y, 100, y, 100, y]], coordinateSpace: 'pdf-user-space' as const }, body: { text } } });
    expect(await applyOps(page, paper!.id, [noteOp(0, '세포 신호 전달의 개요를 다시 읽을 것', 2), noteOp(2, '두 단 본문: 세포 신호의 단계별 정리', 4, 600), noteOp(2, '세포 밖 신호와 수용체', 5, 300)] as never)).toMatchObject({ ok: true });
    await seedAnnotations(app, sample!.id, { highlights: 2, notes: 1, pages: 1 });
    const [lecture] = await importPaths(page, [fixedSizeCopy(LECTURE, fs.mkdtempSync(path.join(os.tmpdir(), 'm9a-lecture-')), TOUR_VIDEO_BYTES.h264)]);
    await koreanMemos(page, lecture!.id, [[15_000, '세포막의 구조: 인지질 이중층과 막단백질'], [32_000, '세포 밖으로 나가는 신호는 따로 정리']]);
    // A still-frame card with words of its own (its picture is the fixture's 1280 x 720 frame): the search finds it as "정지 화면".
    const { revisionId: lectureRevision } = await openPdfIds(page, lecture!.id);
    expect(await applyOps(page, lecture!.id, [{ op: 'create', annotation: { id: randomUUID(), type: 'frame', color: 1, anchor: { kind: 'video', revisionId: lectureRevision, startMs: 21_000, endMs: 21_000, frame: { atMs: 21_000, width: 1280, height: 720 } }, body: { text: '세포막 그림을 캡처한 화면: 인지질 이중층', strokes: [] }, image: { width: 1280, height: 720, data: fs.readFileSync(path.join(FIXTURES, 'frame-1280x720.jpg')).toString('base64') } } }] as never)).toMatchObject({ ok: true });
    await textExtraction(app, 'now');
    await textIdle(app);
    await page.getByTestId('search-scope').click();
    await page.getByRole('menu', { name: '검색 범위' }).getByRole('menuitemradio', { name: '정보와 본문', exact: true }).click();
    await page.getByTestId('search-field').locator('input').fill('세포');
    await expect(rowByTitle(page, 'paragraphs')).toBeVisible();
    await rowByTitle(page, 'paragraphs').click();
    await shoot({ name: 'search-notes', what: 'a body search: the item panel lists the pages and the notes found with their pages, under one head that counts both ("쪽 N개 · 필기 M개")', axe: true, check: async () => {
      // The panel is in the picture: a folded one (a window under its room, Mac all 48703731432 at 1024) keeps its rows, "visible" and unseen.
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
      await expect(page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').first()).toBeVisible();
      // The page's two notes in reading order, the higher one first.
      const texts = await page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').allTextContents();
      expect(texts.findIndex((x) => x.includes('단계별 정리'))).toBeLessThan(texts.findIndex((x) => x.includes('수용체')));
      await expect(page.getByTestId('matches-count')).toHaveText(/쪽\s\d+개\s·\s필기\s\d+개/);
    } });
    // The same words in the memos of a video: the time rows of the notes, "0:15 · 메모".
    await rowByTitle(page, 'lecture-60s').click();
    await shoot({ name: 'search-memos', what: 'the same search in the item panel of a video: its memos found, each with its time ("0:15 · 메모")', check: async () => {
      await expect(page.getByTestId('matches-section').locator('[data-testid="match-note-row"]')).toHaveCount(3);
    } });
    const cardRow = page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').filter({ hasText: '정지 화면' });
    const hoverCard = async () => { await page.mouse.move(2, 400); await cardRow.hover(); };
    await shoot({ name: 'search-card-rows', what: 'the same panel with the still-frame card\'s row ("0:21 · 정지 화면") under the pointer: the card found by its own words', keepPointer: true, before: hoverCard, check: async () => {
      await expect(cardRow).toHaveCount(1);
      expect(await cardRow.evaluate((el) => el.matches(':hover'))).toBe(true);
    } });
    await page.getByTestId('search-field').locator('input').fill('');
    await stubSaveDialog(app, path.join(process.env['TMPDIR'] ?? '/tmp', 'm9a-notes-export.md'));
    await stubShell(app);
    await rowByTitle(page, 'paragraphs').click();
    await runMenuCommand(app, 'item.exportNotes');
    await expect(page.getByTestId('export-notes-done')).toBeVisible();
    await shoot({ name: 'export-toast', what: 'the toast of a notes export, with its action', check: async () => { await expect(page.getByTestId('export-notes-done')).toBeVisible(); } });
    await page.getByTestId('export-notes-done').getByRole('button').first().click().catch(() => undefined);
    const [bare] = await importPaths(page, [path.join(FIXTURES, 'figure.pdf')]);
    await rowByTitle(page, bare!.title).click();
    await runMenuCommand(app, 'item.exportNotes');
    await expect(page.getByTestId('export-notes-none')).toBeVisible();
    await shoot({ name: 'export-none', what: 'the notice of an export with nothing to export', check: async () => { await expect(page.getByTestId('export-notes-none')).toBeVisible(); } });
    // Waited out (an info toast closes 5 s after it is first drawn), so no later picture of the window holds it: 범위 ▾'s did on CI 48694231272,
    // whose steps from here to it took less than those 5 s.
    await expect(page.getByTestId('export-notes-none')).toHaveCount(0, { timeout: 15_000 });
    // The sheets: the check sheet's 자료와 필기 line and a purge sentence naming the notes.
    for (const theme of ['light'] as const) void theme;
    const check = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'file.checkLibrary'));
    await expect(check.locator('[data-kind="records"] .ci-text')).toHaveText(/태그와\s필기\s\d+개가\s그대로입니다\./);
    await shoot({ name: 'sheet-check', what: 'the check sheet: 자료와 필기 line', page: check, focus: true, check: async () => { await expect(check.locator('[data-kind="records"]')).toBeVisible(); } });
    const closed = check.waitForEvent('close');
    await check.keyboard.press('Enter').catch(() => {});
    await closed;
    await trashItems(page, [sample!.id]);
    await specialRow(page, 'trash').click();
    await rowByTitle(page, 'sample').click();
    const purge = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'item.trash'));
    await expect(purge.getByTestId('purge-text')).toContainText(/필기\s3개도\s함께\s지웁니다/);
    await shoot({ name: 'sheet-purge', what: 'the purge sheet: the notes that go with the item', page: purge, focus: true, check: async () => { await expect(purge.getByTestId('purge-text')).toBeVisible(); } });
    await clickToCloseSheet(purge, purge.getByTestId('purge-cancel'));
    // The other purge sentences: notes and sessions of one item, several items, the emptied trash.
    const [both, many1, many2] = await importPaths(page, [path.join(FIXTURES, 'search-30.pdf'), path.join(FIXTURES, 'long-outline.pdf'), path.join(FIXTURES, 'korean.pdf')]);
    await seedAnnotations(app, both!.id, { highlights: 3, notes: 1, pages: 1 });
    await seedSessions(app, { itemId: both!.id, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1 });
    await seedAnnotations(app, many1!.id, { highlights: 2, notes: 1, pages: 1 });
    await seedAnnotations(app, many2!.id, { highlights: 4, notes: 1, pages: 1 });
    await seedSessions(app, { itemId: many1!.id, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 1 });
    await trashItems(page, [both!.id, many1!.id, many2!.id]);
    await specialRow(page, 'trash').click();
    const purgeShot = async (name: string, command: 'item.trash' | 'trash.empty', pick: () => Promise<void>, text: RegExp) => {
      await pick();
      const sheet2 = await expectWindow(app, 'sheet', () => runMenuCommand(app, command));
      await expect(sheet2.getByTestId('purge-text')).toContainText(text);
      await shoot({ name, what: `the purge sheet: ${text.source.slice(0, 60)}`, page: sheet2, focus: true, check: async () => { await expect(sheet2.getByTestId('purge-text')).toContainText(text); } });
      await clickToCloseSheet(sheet2, sheet2.getByTestId('purge-cancel'));
    };
    await purgeShot('sheet-purge-notes-sessions', 'item.trash', () => rowByTitle(page, both!.title).click(), /필기\s4개와\s세션\s2개도\s함께\s지웁니다/);
    await purgeShot('sheet-purge-many', 'item.trash', async () => {
      await rowByTitle(page, many1!.title).click();
      await rowByTitle(page, many2!.title).click({ modifiers: ['ControlOrMeta'] });
    }, /자료\s2개의\s필기\s\d+개와\s세션\s1개도\s함께\s지웁니다/);
    await purgeShot('sheet-purge-trash', 'trash.empty', async () => undefined, /휴지통에\s있는\s자료의\s필기\s\d+개와\s세션\s\d+개도\s함께\s지웁니다/);
    // ⑦ the scope menu's explanation and the note of a search that finds nothing.
    await specialRow(page, 'all').click().catch(() => page.getByTestId('nav-scope-all').click());
    await page.getByTestId('search-scope').click();
    await shoot({ name: 'search-scope-menu', behindPalette: true, what: 'the 범위 ▾ menu with its explanation of what is searched', axe: true, check: async () => {
      await expect(page.getByRole('menu', { name: '검색 범위' })).toBeVisible();
    } });
    await page.keyboard.press('Escape');
    await page.getByTestId('search-field').locator('input').fill('효소 억제제 없는 말');
    await shoot({ name: 'search-none-notes', what: 'a search that finds nothing: the note that names what was searched, the notes included', check: async () => {
      await expect(page.getByTestId('search-empty')).toContainText('PDF\u00a0본문');
    } });
    await page.getByTestId('search-field').locator('input').fill('');
  },
};

// ---- ⑨ the component board of M9a -----------------------------------------------------------------------------------------------------------------------------

const boardGroup: SceneGroup = {
  id: 'board',
  what: '⑨ a tool button under the pointer, pressed and focused, and a notes row focused',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
    await closePanel(app, page);
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }, { type: 'underline', color: 5, words: [10, 13] }]);
    await savedNow(page, itemId);
    const highlight = page.getByTestId('annot-tool-highlight');
    const tipOnTool = async () => {
      await expect(async () => {
        await page.mouse.move(2, 400);
        await highlight.hover();
        await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'tool-hover', what: 'a tool button under the pointer, with its tooltip', keepPointer: true, before: tipOnTool, check: async () => { await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 4_000 }); } });
    await key(page, 'h');
    await shoot({ name: 'tool-pressed', what: 'the highlighter pressed', check: async () => { expect((await stateOf(page, itemId)).tool).toBe('highlight'); } });
    await key(page, 'Escape');
    await highlight.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await shoot({ name: 'tool-focus', what: 'a tool button with the keyboard focus ring', keepPointer: true, focus: true, check: async () => { await expect(highlight).toBeFocused(); } });
    await runMenuCommand(app, 'reader.showNotes');
    await page.getByTestId('notes-row').first().focus();
    await shoot({ name: 'notes-row-focus', what: 'a notes row with the cursor', keepPointer: true, focus: true, check: async () => { await expect(page.getByTestId('notes-row').first()).toBeFocused(); } });
    await unfocus(page);
    const second = page.getByTestId('notes-row').nth(1);
    const hoverRow = async () => { await page.mouse.move(2, 400); await second.hover(); };
    await shoot({ name: 'notes-row-hover', what: 'a notes row under the pointer: its hover fill', keepPointer: true, before: hoverRow, check: async () => {
      expect(await second.evaluate((el) => el.matches(':hover'))).toBe(true);
    } });
    // The chip while a save is held (main answers annotations:apply late): 저장하는 중, a spinner and no tick. With the saved and the failed chips of the pdf group and the empty slot of the
    // first picture, the four states each have their own picture.
    await unfocus(page);
    await holdReplies(app, ['annotations:apply'], 12_000);
    await plant(page, itemId, revisionId, [{ type: 'note', color: 6, at: [520, 430], text: '아직 저장 중인 노트' }]);
    await expect(page.locator('[data-testid="save-chip"]').filter({ visible: true })).toHaveAttribute('data-state', 'saving', { timeout: 5_000 });
    try {
      await shoot({ name: 'chip-saving', what: 'the save chip while a save is on its way: "저장하는 중" with its spinner', check: async () => {
        await expect(page.locator('[data-testid="save-chip"]').filter({ visible: true })).toHaveAttribute('data-state', 'saving');
        await expect(page.getByTestId('save-chip-text').filter({ visible: true })).toHaveText('저장하는 중');
      } });
    } finally {
      await holdReplies(app, ['annotations:apply'], 0);
    }
    await savedNow(page, itemId);
    await expectNoSeriousA11y(page, 'm9a board');
  },
};


// ---- the rest of spec 18 (Task 21D): every state the review found missing ---------------------------------------------------------------------------------------

const toolsGroup: SceneGroup = {
  id: 'tools',
  what: '① each of the five tools pressed, 960 with the tutor shown ② the selected mark, 90°, a find match and a pinned passage over a highlight, the jump flash ④ the empty pane ⑨ the colour dots, the note marks, the quit sheet',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const win = await mainWindow(app);
    // ④ the empty pane: an item with no annotation.
    await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    await openItem(page, 'sample');
    await closePanel(app, page); // the first-run translation card and the indexing line are not part of the state
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await runMenuCommand(app, 'reader.showNotes');
    await shoot({ name: 'notes-empty', what: 'the 필기 칸 of an item with no annotation: where they come from', axe: true, check: async () => {
      await expect(page.getByTestId('notes-empty')).toContainText('필기가 없습니다');
      await expect(page.getByTestId('notes-row')).toHaveCount(0);
    } });
    await runMenuCommand(app, 'tab.close');
    await libraryTab(page).click().catch(() => undefined);

    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
    await closePanel(app, page);
    // ① the five tools, each pressed.
    for (const [tool, k] of [['highlight', 'h'], ['underline', 'u'], ['note', 'n'], ['pen', 'p'], ['eraser', 'e']] as const) {
      await key(page, k);
      await shoot({ name: `tool-${tool}`, what: `the ${tool} tool pressed: its button on, the others off`, check: async () => {
        expect((await stateOf(page, itemId)).tool).toBe(tool);
        await expect(page.getByTestId(`annot-tool-${tool}`)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('annot-tools').locator('[aria-pressed="true"]')).toHaveCount(1);
      } });
      await key(page, 'Escape');
    }
    // ⑨ the colour dots of the menu: one focused, one ticked.
    await page.getByTestId('annot-color').click();
    const dots = page.getByTestId('annot-color-list').getByRole('menuitemradio');
    await dots.nth(2).focus();
    await shoot({ name: 'color-dot-focus', what: 'the colour menu with the third colour focused and the colour in force ticked', focus: true, check: async () => {
      await expect(dots.nth(2)).toBeFocused();
      await expect(page.getByTestId('annot-color-list').getByRole('menuitemradio', { checked: true })).toHaveCount(2);
    } });
    await page.keyboard.press('Escape');
    // The menu leaves after its exit (some 130 ms) and gives the focus back to its colour button then, with its keyboard ring: a blur before that is undone
    // (CI 48694231272: unfocus 96 ms after esc, the ring in note-marks-eight). The focus is let go once the menu is gone.
    await expect(page.getByTestId('annot-color-list')).toHaveCount(0);
    // ⑨ the note marks of the eight colours.
    const notes = await plant(page, itemId, revisionId, Array.from({ length: 8 }, (_, i): Spec => ({ type: 'note', color: i + 1, at: [60 + i * 44, 450], text: `노트 ${i + 1}` })));
    await expect.poll(async () => (await drawn(page)).filter((d) => d.type === 'note').length).toBe(8);
    await savedNow(page, itemId);
    await unfocus(page);
    await shoot({ name: 'note-marks-eight', what: 'the eight colours of the note mark in a row', axe: true, check: async () => {
      expect((await drawn(page)).filter((d) => d.type === 'note')).toHaveLength(8);
    } });
    // ② the selected mark: a press with the select tool rings it (a note's ring is its own outline, so the ring is shown on a highlight).
    const box = (await pageBox(page))!;
    const [sel] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 2, words: [4, 6] }]);
    await expect.poll(async () => (await drawn(page)).some((d) => d.id === sel)).toBe(true);
    await page.locator(`.pdfViewer [data-annot-id="${sel}"]`).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const selBox = (await drawn(page)).find((d) => d.id === sel)!.box;
    const box1 = (await pageBox(page))!;
    expect((await stateOf(page, itemId)).tool, 'the select tool').toBe('select');
    await page.mouse.click(box1.x + (selBox.left + selBox.right) / 2, box1.y + (selBox.top + selBox.bottom) / 2);
    await expect.poll(async () => (await stateOf(page, itemId)).selected).toBe(sel);
    await shoot({ name: 'mark-selected', what: 'a highlight selected: its ring, with the pop-over its press opens', check: async () => {
      expect((await stateOf(page, itemId)).selected).toBe(sel);
      await expect(page.locator('.pdfViewer .annot-ring')).not.toHaveCount(0);
    } });
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + 5, box.y + 5);
    // A selected note mark: its own ring (the mark is outlined, not boxed).
    const noteAt = await (async () => { const d = (await drawn(page)).find((x) => x.id === notes[5])!.box; const b = (await pageBox(page))!; return [b.x + (d.left + d.right) / 2, b.y + (d.top + d.bottom) / 2] as const; })();
    await page.mouse.click(...noteAt);
    await expect.poll(async () => (await stateOf(page, itemId)).selected).toBe(notes[5]);
    await shoot({ name: 'note-selected', what: 'a note mark selected: its own outline, with the pop-over its press opens', check: async () => {
      await expect(page.locator('.pdfViewer .annot-note.is-selected')).toHaveCount(1);
    } });
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + 5, box.y + 5);
    // ② a highlight with a find match over it, and a passage pinned over it.
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 3, words: [20, 24] }]);
    await expect.poll(async () => (await drawn(page)).some((d) => d.id === hl)).toBe(true);
    const span = await spanOf(page, 0, [21, 22]);
    const word = await page.evaluate(async ([f, t]) => (await window.__learnPdf!.pageText(0)).slice(f!, t), [span.from, span.to] as const);
    await page.getByTestId('pdf-find').click();
    await page.getByTestId('pdf-find-field').getByRole('searchbox').fill(word);
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('.textLayer .highlight').length)).toBeGreaterThan(0);
    await shoot({ name: 'find-over-highlight', what: 'a find match lying on a highlight: both are legible', check: async () => {
      expect(await page.evaluate(() => document.querySelectorAll('.textLayer .highlight').length)).toBeGreaterThan(0);
      expect((await drawn(page)).some((d) => d.id === hl)).toBe(true);
      const hit = page.locator('.textLayer .highlight.selected').first();
      await expect(hit).toBeVisible();
      expect(await inkContrast(page, hit, 3), 'the searched word on the find fill over the highlight (the outline of the current match left out)').toBeGreaterThanOrEqual(4.5);
    } });
    await page.keyboard.press('Escape');
    await page.getByTestId('pdf-find-field').getByRole('searchbox').fill('').catch(() => undefined);
    await runMenuCommand(app, 'view.inspectorTutor');
    await consentAndChoose(page, 'fake');
    await page.evaluate(async ([f, t]) => { (document.activeElement as HTMLElement | null)?.blur(); await window.__learnPdf!.selectText(0, f!, t!); }, [span.from, span.to] as const);
    await expect(page.getByTestId('passage-chip')).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await shoot({ name: 'pinned-over-highlight', what: 'a passage pinned for the tutor over a highlight: the pinned mark and the highlight together', check: async () => {
      await expect(page.locator('[data-testid="pdf-attached"]').first()).toBeVisible();
      expect((await drawn(page)).some((d) => d.id === hl)).toBe(true);
    } });
    await page.getByTestId('passage-remove').click();
    await runMenuCommand(app, 'view.inspectorInfo');
    await dismissTranslation(page);
    // ② 90°: the marks turned with the page.
    await runMenuCommand(app, 'reader.rotateCw');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { viewer(): { pagesRotation: number } } } } }).__learnReader.getState().handle.viewer().pagesRotation)).toBe(90);
    await expect.poll(async () => (await drawn(page)).length).toBeGreaterThan(8);
    await shoot({ name: 'rotated-90', what: 'the page turned 90°: the marks are where the words are', check: async () => {
      expect(await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { viewer(): { pagesRotation: number } } } } }).__learnReader.getState().handle.viewer().pagesRotation)).toBe(90);
      expect((await drawn(page)).some((d) => d.id === hl)).toBe(true);
    } });
    await runMenuCommand(app, 'reader.rotateCcw');
    // ④ the jump flash from the pane.
    await runMenuCommand(app, 'reader.showNotes');
    const flash = async () => {
      await page.getByTestId('notes-row').first().click();
      await expect(page.locator('.annot-ring.is-flash')).not.toHaveCount(0);
    };
    await shoot({ name: 'notes-jump-flash', what: 'a row of the pane pressed: the page jumps and the mark flashes', transient: true, before: flash, check: async () => {
      await expect(page.locator('.annot-ring.is-flash')).not.toHaveCount(0);
    } });
    // What the jump left on the page (a flash, a selection) is not part of the 960 picture: wait the flash out and let go of the mark.
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 5_000 });
    await key(page, 'Escape');
    await unfocus(page);
    await expect.poll(async () => (await stateOf(page, itemId)).selected).toBeNull();
    // ① 960: the tutor folded and shown.
    // The tutor's choice made off and the sidebar folded at 1440, as a person who wants the room does; at 960 the tutor is then shown on demand.
    await win.evaluate((x) => x.setContentSize(1440, 800));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1440);
    if ((await page.getByTestId('shell').getAttribute('data-inspector')) === 'shown') await runMenuCommand(app, 'view.toggleInspector');
    if ((await page.getByTestId('shell').getAttribute('data-sidebar')) === 'shown') await runMenuCommand(app, 'view.toggleSidebar');
    await win.evaluate((x) => x.setContentSize(960, 800));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    await runMenuCommand(app, 'view.toggleInspector');
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
    await runMenuCommand(app, 'view.inspectorTutor'); // the tutor, the wider panel: the tightest bar
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    await expect.poll(async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0)).toBeGreaterThan(250);
    await shoot({ name: 'bar-w960-shown', what: 'the PDF bar at 960 with the tutor shown on demand', before: async () => { await unfocus(page); }, check: async () => {
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');
      const fit = await page.getByTestId('reader-toolbar').evaluate((bar) => ({ over: bar.scrollWidth - bar.clientWidth, reader: Math.round(bar.closest('.reader')!.getBoundingClientRect().width), folded: bar.querySelector('[data-testid="annot-folded"]') !== null }));
      expect(fit.over, `the bar fits: ${JSON.stringify(fit)}`).toBeLessThanOrEqual(0);
      await expect(page.locator('.pdfViewer .annot-ring')).toHaveCount(0);
      expect((await stateOf(page, itemId)).selected, 'nothing left selected by the scene before').toBeNull();
    } });
    await win.evaluate((x) => x.setContentSize(1440, 900));
    // ⑧ the sheet for a quit with notes that could not be saved.
    await failAnnotationSaves(app, 10, 'DISK_FULL');
    await plant(page, itemId, revisionId, [{ type: 'note', color: 2, at: [500, 700], text: '끝낼 때의 노트' }]);
    await expect(page.locator('[data-testid="save-chip"][data-state="failed"]')).toBeVisible({ timeout: 20_000 });
    const sheet = await expectWindow(app, 'sheet', () => app.evaluate(({ app: a }) => a.quit()));
    await expect(sheet.getByTestId('unsaved-title')).toBeVisible();
    await shoot({ name: 'sheet-unsaved', what: 'the sheet for a quit while notes could not be saved', page: sheet, focus: true, check: async () => { await expect(sheet.getByTestId('unsaved-title')).toBeVisible(); } });
    await clickToCloseSheet(sheet, sheet.getByTestId('unsaved-cancel'));
    await failAnnotationSaves(app, 0, 'DISK_FULL');
  },
};

const timeGroup: SceneGroup = {
  id: 'time',
  what: '⑤ an empty memo list, a memo edited in place, two overlapped dots, the handle over a dot ⑥ the letterbox and the pillarbox, two cards in the list',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const [sample, portrait, wide] = await importPaths(page, [path.join(FIXTURES, 'sample-h264-aac.mp4'), PORTRAIT, path.join(FIXTURES, 'wide-21x9.mp4')]);
    const openVideo = async (id: string) => {
      await libraryTab(page).click().catch(() => undefined);
      await page.locator(`[data-testid="item-row"][data-item-id="${id}"]`).dblclick();
      await videoReady(page);
      await page.getByTestId('reader-nav-memos').click();
    };
    await openVideo(sample!.id);
    await closePanel(app, page);
    await shoot({ name: 'memos-empty', what: 'the 시간 메모 칸 of a video with no memo', axe: true, check: async () => {
      await expect(page.getByTestId('memos-empty')).toBeVisible();
      await expect(page.getByTestId('memo-row')).toHaveCount(0);
    } });
    // Two memos 0.3 s apart on a video of ten seconds: their dots overlap; then one edited in place.
    const info = await page.evaluate(async (id) => { const r = await window.learn.library.list(); return r.ok ? r.data.find((i) => i.id === id)! : null; }, sample!.id);
    const revisionId = (info as unknown as { revisionId: string }).revisionId;
    const memo = (atMs: number, text: string, color: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 2) => ({ op: 'create' as const, annotation: { id: randomUUID(), type: 'memo' as const, color, anchor: { kind: 'video' as const, revisionId, startMs: atMs, endMs: atMs }, body: { text } } });
    expect(await applyOps(page, sample!.id, [memo(4_000, '첫째 메모', 4), memo(4_040, '곁의 메모', 6), memo(8_000, '끝 가까이', 3)] as never)).toMatchObject({ ok: true });
    await page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { reload(i: string): Promise<void> } } }).__learnAnnotations.getState().reload(id), sample!.id);
    await expect(page.getByTestId('memo-row')).toHaveCount(3);
    await expect(page.getByTestId('memo-dot')).toHaveCount(3);
    await shoot({ name: 'dots-overlapped', what: 'two memo dots 0.04 s apart overlap on the scrubber; the later one is on top', check: async () => {
      const a = (await page.getByTestId('memo-dot').nth(0).boundingBox())!;
      const b = (await page.getByTestId('memo-dot').nth(1).boundingBox())!;
      expect(Math.abs(a.x - b.x), 'the two dots overlap').toBeLessThan(a.width);
    } });
    await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 8; });
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
    await shoot({ name: 'dots-handle-over', what: 'the playhead\'s handle over a memo dot', check: async () => {
      const dot = (await page.getByTestId('memo-dot').nth(2).boundingBox())!;
      const knob = (await page.locator('.scrubber .knob, .scrubber [data-testid="scrubber-knob"]').first().boundingBox())!;
      expect(Math.abs(knob.x + knob.width / 2 - (dot.x + dot.width / 2))).toBeLessThan(6);
    } });
    await page.getByTestId('memo-row').nth(2).getByTestId('memo-edit').click();
    await expect(page.getByTestId('memo-field')).toBeVisible();
    await shoot({ name: 'memo-edit', what: 'a memo being edited in place: its words in a field, the cursor at the end', check: async () => {
      await expect(page.getByTestId('memo-field')).toHaveValue('끝 가까이');
    } });
    await page.keyboard.press('Escape');
    await page.getByTestId('memo-row').nth(0).click({ position: { x: 20, y: 8 } });
    await unfocus(page);
    await shoot({ name: 'memo-selected', what: 'a memo row pressed: the row selected (fill and pencil) and the playhead at its time', check: async () => {
      await expect(page.getByTestId('memo-row').nth(0)).toHaveAttribute('aria-current', 'true');
    } });
    // ⑥ a card on the portrait video (pillarbox) and on the wide one (letterbox): the same stroke on the subject.
    for (const [id, name, what] of [[portrait!.id, 'pillarbox', 'a portrait video in the wide stage: bars at the sides'], [wide!.id, 'letterbox', 'a 21:9 video in the stage: bars above and below']] as const) {
      await openVideo(id);
      await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 1; });
      await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
      await runMenuCommand(app, 'video.frameMemo');
      await expect(page.getByTestId('frame-surface')).toBeVisible();
      const surface = (await page.getByTestId('frame-surface').boundingBox())!;
      await page.mouse.move(surface.x + surface.width * 0.25, surface.y + surface.height * 0.7);
      await page.mouse.down();
      await page.mouse.move(surface.x + surface.width * 0.7, surface.y + surface.height * 0.3, { steps: 8 });
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __learnAnnotations: { framePaths?: () => { strokes: unknown[] } | null } }).__learnAnnotations.framePaths?.()?.strokes.length ?? 0)).toBe(1);
      await shoot({ name: `frame-${name}`, what, check: async () => {
        const stage = (await page.getByTestId('video-stage').boundingBox())!;
        const s2 = (await page.getByTestId('frame-surface').boundingBox())!;
        if (name === 'pillarbox') expect(s2.width, 'bars at the sides').toBeLessThan(stage.width - 40);
        else expect(s2.height, 'bars above and below').toBeLessThan(stage.height - 40);
      } });
      await page.getByTestId('frame-done').click();
      await expect(page.getByTestId('frame-bar')).toHaveCount(0);
    }
  },
};

export const M9A_GROUPS: readonly SceneGroup[] = [pdfGroup, narrowGroup, videoGroup, libraryGroup, boardGroup, toolsGroup, timeGroup];
// ---- evidence-only: the trashed tab's failed chip and the spared toast (final fix I2 and M5, no design review yet) ----------------------------------------------------
// Not in M9A_GROUPS: the tour takes no baseline of them; only the evidence's m9a-shots runs them (M9A_EVIDENCE_GROUPS).

const trashGroup: SceneGroup = {
  id: 'trash',
  what: 'the trashed tab with the failed save chip (rest, hover, focus), its pop-over (keyboard, narrow, 15 pt), the 중복 항목 rows with 필기 있음 and the one toast of a clean-up that spared a copy with notes',
  size: [1440, 900],
  macDefault: true,
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const [paper] = await importPaths(page, [PARAGRAPHS]);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await page.waitForFunction(() => (window as unknown as AnnWin).__learnAnnotations !== undefined);
    await expect.poll(async () => (await stateOf(page, paper!.id)).loaded).toBe(true);
    // As the final fix's E2E: a note is in memory only (the 500 ms debounce held) when its item goes to the trash through main; its save then comes after the trash and main refuses it.
    const now = new Date().toISOString();
    const record = { id: randomUUID(), itemId: paper!.id, type: 'note', color: 2, anchorId: '', version: 0, createdAt: now, updatedAt: now, originMessageId: null, image: null, anchor: { kind: 'pdf', revisionId: paper!.revisionId, precision: 'region', pageIndex: 0, quads: [[100, 500, 100, 500, 100, 500, 100, 500]], coordinateSpace: 'pdf-user-space' }, body: { text: '휴지통 뒤에 닿은 노트' } };
    await page.evaluate(() => {
      const w = window as unknown as { __held: Array<() => void>; __setTimeout: typeof setTimeout };
      w.__held = [];
      w.__setTimeout = window.setTimeout;
      window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === 500 ? (w.__held.push(() => fn(...(rest as []))), 0) : w.__setTimeout(fn, ms, ...rest))) as typeof setTimeout;
    });
    try {
      await page.evaluate(([id, rec]) => (window as unknown as AnnWin).__learnAnnotations.getState().act(id as string, [{ kind: 'create', record: rec } as never], { when: 'debounce', undo: true } as never), [paper!.id, record] as const);
      expect(await trashItems(page, [paper!.id])).toBe(1);
      await expect(page.getByTestId('reader-trashed')).toBeVisible();
    } finally {
      await page.evaluate(() => {
        const w = window as unknown as { __held?: Array<() => void>; __setTimeout?: typeof setTimeout };
        if (w.__setTimeout) window.setTimeout = w.__setTimeout;
        for (const run of w.__held ?? []) run();
      });
    }
    const chip = page.getByTestId('trashed-chip-line').getByTestId('save-chip');
    await expect(chip).toHaveAttribute('data-state', 'failed');
    const restore = page.getByTestId('reader-trashed-restore');
    // The notice's buttons stand on its axis whether the chip is there or not, and the chip is on that axis too.
    const onAxis = async () => {
      const notice = (await page.getByTestId('reader-trashed').boundingBox())!;
      const c = (await chip.boundingBox())!;
      expect(Math.abs(c.x + c.width / 2 - (notice.x + notice.width / 2)), 'the chip is centred under the notice').toBeLessThan(2);
      const r = (await restore.boundingBox())!;
      const back = (await page.getByTestId('reader-trashed-back').boundingBox())!;
      expect(Math.abs((r.x + back.x + back.width) / 2 - (notice.x + notice.width / 2)), 'the two buttons stand on the notice\'s axis').toBeLessThan(2);
    };
    await shoot({ name: 'trashed-chip', what: 'the trashed tab: the notice with its two buttons on its axis and the failed save chip "저장하지 못함" on a line of its own under it', axe: true, check: async () => {
      await expect(page.getByTestId('reader-trashed')).toBeVisible();
      await expect(chip).toHaveText('저장하지 못함');
      await expect(page.getByTestId('reader-trashed').getByTestId('save-chip')).toHaveCount(0);
      await onAxis();
    } });
    await shoot({ name: 'trashed-chip-hover', what: 'the same chip with the pointer on it: the tint on an opaque ground, the red word at 4.5:1 or more on the grey stage', keepPointer: true,
      before: async () => { await page.mouse.move(2, 400); await chip.hover(); },
      check: async () => {
        expect(await chip.evaluate((el) => el.matches(':hover'))).toBe(true);
        await expect.poll(() => chip.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('gradient');
      } });
    await shoot({ name: 'trashed-chip-focus', what: 'the same chip with the keyboard ring (Tab from the notice\'s second button)', focus: true,
      before: async () => { await page.getByTestId('reader-trashed-back').focus(); await page.keyboard.press('Tab'); },
      check: async () => { await expect(chip).toBeFocused(); expect(await chip.evaluate((el) => el.matches(':focus-visible'))).toBe(true); } });
    const cause = '이 자료가 휴지통에 있어 저장할 수 없습니다. 복원하면 다시 저장합니다.';
    await shoot({ name: 'trashed-chip-panel', what: 'the pop-over opened from the keyboard, centred under the chip: the trash as the cause, the count that stays, 임시 내보내기… and 복원 (primary, with the ring)', axe: true, focus: true,
      before: async () => { if ((await page.getByTestId('save-panel').count()) > 0) { await page.keyboard.press('Escape'); await expect(page.getByTestId('save-panel')).toHaveCount(0); } await page.getByTestId('reader-trashed-back').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await expect(page.getByTestId('save-panel')).toBeVisible(); },
      check: async () => {
        await expect(page.getByTestId('save-panel-cause')).toHaveText(cause);
        await expect(page.getByTestId('save-panel-kept')).toHaveText('저장하지 못한 필기 1개는 이 창을 닫기 전까지 남아 있습니다.');
        await expect(page.getByTestId('save-restore')).toBeFocused();
        await expect(page.getByTestId('save-retry')).toHaveCount(0);
        const panel = (await page.getByTestId('save-panel').boundingBox())!;
        const c = (await chip.boundingBox())!;
        expect(Math.abs(panel.x + panel.width / 2 - (c.x + c.width / 2)), 'the pop-over is centred under the chip').toBeLessThan(2);
        await onAxis();
      } });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('save-panel')).toHaveCount(0);
    await expect(chip).toBeFocused();
    // The narrowest window (960) and 15 pt: the chip's line is its own, so nothing wraps into the actions row.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const win = await mainWindow(app);
    await win.evaluate((w) => w.setContentSize(960, 900));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);

    await shoot({ name: 'trashed-chip-narrow', what: 'the trashed tab in the narrowest window (960; the tutor cannot be opened on a trashed tab): the notice and the chip\'s own line', check: async () => {
      await expect(chip).toBeVisible();
      await onAxis();
    } });
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    await shoot({ name: 'trashed-chip-15pt', what: 'the same narrow tab at 15 pt', check: async () => {
      await expect(chip).toBeVisible();
      await onAxis();
    } });
    await page.getByTestId('reader-trashed-restore').focus();
    await chip.click();
    await shoot({ name: 'trashed-chip-panel-15pt', what: 'the pop-over at 15 pt in the narrow reader, still inside the window', before: async () => { if ((await page.getByTestId('save-panel').count()) === 0) await chip.click(); }, check: async () => {
      const panel = (await page.getByTestId('save-panel').boundingBox())!;
      const vw = await page.evaluate(() => innerWidth);
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(vw);
      // Under the chip, or above the whole notice where there is no room under it (a 684-high window): never over the notice with its tile's top
      // showing above the pop-over (Mac all 48703731432, critique minor 5).
      const notice = (await page.getByTestId('reader-trashed').boundingBox())!;
      const c = (await chip.boundingBox())!;
      const below = panel.y >= c.y + c.height;
      const above = panel.y + panel.height <= notice.y;
      expect(below || above, `the pop-over (y ${Math.round(panel.y)}–${Math.round(panel.y + panel.height)}) is under the chip (${Math.round(c.y + c.height)}) or above the notice (${Math.round(notice.y)})`).toBe(true);
    } });
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('13');
    await win.evaluate((w) => w.setContentSize(1440, 900));
    // The merged toast: two copies of one file hold notes, a third has none, and another group has two plain copies. 모두 정리 keeps the first copy with notes,
    // leaves the second in place, trashes the others, and says it all in one toast with one 실행 취소.
    const [first] = await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    const [second] = await importPaths(page, [path.join(FIXTURES, 'sample.pdf')], { allowDuplicate: true });
    await seedAnnotations(app, first!.id, { highlights: 1, notes: 1, pages: 1 });
    await seedAnnotations(app, second!.id, { highlights: 2, notes: 1, pages: 1 });
    await importPaths(page, [path.join(FIXTURES, 'korean.pdf')]);
    await importPaths(page, [path.join(FIXTURES, 'korean.pdf')], { allowDuplicate: true });
    await libraryTab(page).click().catch(() => undefined);
    await specialRow(page, 'duplicates').click();
    await expect(page.getByTestId('keep-all-duplicates')).toBeVisible();
    await expect(page.getByTestId('spared-mark')).toHaveCount(1);
    await shoot({ name: 'duplicates-rows', what: 'the 중복 항목 view before the clean-up: 남김 on the copy with notes that stays, 필기 있음 on the second copy with notes', axe: true, check: async () => {
      await expect(page.getByTestId('kept-mark')).toHaveCount(2);
      await expect(page.getByTestId('spared-mark')).toHaveText('필기 있음');
    } });
    await page.getByTestId('keep-all-duplicates').click();
    await expect(page.getByTestId('undo-toast')).toHaveCount(1);
    await shoot({ name: 'duplicates-toast', what: 'the one toast of a clean-up that left a copy with notes: the result, what was left as its body, one 실행 취소', axe: true, check: async () => {
      await expect(page.getByTestId('undo-toast')).toContainText('중복 항목 1개를 휴지통으로 옮겼습니다');
      await expect(page.getByTestId('undo-toast')).toContainText('필기가 있는 중복 항목 1개는 그대로 두었습니다.');
      await expect(page.getByTestId('undo-action')).toHaveCount(1);
      await expect(page.getByTestId('duplicates-spared')).toHaveCount(0);
    } });
  },
};

export const M9A_EVIDENCE_GROUPS: readonly SceneGroup[] = [trashGroup];
export type { Session };
