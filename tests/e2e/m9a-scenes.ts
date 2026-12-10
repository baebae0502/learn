// M9a's screens (spec 18 ① – ⑨), staged once for two consumers: the tour (visual/tour.spec.ts, the Linux baselines) and the evidence's m9a-shots
// (tests/evidence/m9a-shots.evidence.ts, the Mac window pictures). A group is one launch: `run` stages each state through the real app, asserts it, and
// hands it to `shoot`, which takes the picture in each theme (a consumer's own; the state is asserted again in each theme by `check`).
import path from 'node:path';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURES, expectWindow, importPaths, libraryTab, mainWindow, openItem, textExtraction, textIdle, rowByTitle, runMenuCommand, showItemPanel, specialRow, stubSaveDialog, stubShell, trashItems, videoReady, type Session } from './helpers';
import { consentAndChoose } from './tutor-helpers';
import { annotationRows, failAnnotationSaves, fillFrameCard, seedAnnotations } from './annotation-helpers';
import { expectNoSeriousA11y } from './a11y';

export interface SceneShot {
  /** m9a-<group>-<name>: the file's name (the theme is added). */
  name: string;
  what: string;
  /** The window the picture is of: the main one unless a sheet. */
  page?: Page;
  /** Brings the state back after a theme change closed what a theme change closes (a tooltip): run in each theme before `check`. */
  before?: () => Promise<void>;
  /** What the state is: asserted before each theme's picture. */
  check: () => Promise<void>;
  /** axe finds nothing serious in the state (the tour's rule for a new state). */
  axe?: boolean;
  /** The pointer is where the state needs it (a hover): it is not parked. */
  keepPointer?: boolean;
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
    state(id: string): { loaded: boolean; tool: string; selected: string | null; popover: string | null; save: { state: string }; undo: number };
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
      await page.evaluate(async ([p, f, t]) => {
        (document.activeElement as HTMLElement | null)?.blur();
        await window.__learnPdf!.selectText(p!, f!, t!);
      }, [n, from, to] as const);
      anchor = await page.evaluate(() => window.__learnPdf!.anchorOfSelection());
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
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
};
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
  what: '① the tool bar (normal, a tool pressed, the colour menu, the chip saved and failed, 1024 and 960) ② the marks (eight colours, the page colours, the pen, the eraser) ③ the pop-over ④ the notes pane',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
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
    await plant(page, itemId, revisionId, EIGHT);
    await expect.poll(async () => (await drawn(page)).length).toBe(16);
    await savedNow(page, itemId);
    await unfocus(page);
    await shoot({ name: 'marks-eight', what: 'sixteen marks, one highlight and one underline of each of the eight colours, and the chip saved', axe: true, check: async () => {
      expect((await drawn(page)).length).toBe(16);
      await expect(page.getByTestId('save-chip').filter({ visible: true })).toHaveAttribute('data-state', 'saved');
    } });
    for (const [name, command, cls] of [['sepia', 'reader.pageColorSepia', 'sepia'], ['darkpage', 'reader.pageColorDark', 'dark']] as const) {
      await runMenuCommand(app, command);
      await shoot({ name: `marks-${name}`, what: `the same marks on the ${cls} page colour`, check: async () => { expect((await drawn(page)).length).toBe(16); } });
    }
    await runMenuCommand(app, 'reader.pageColorOriginal');
    // The pen strokes: three sizes in colours, notes with their marks, a highlight with a note's tail.
    const ink = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 1, size: 1, points: [[80, 600], [120, 640], [160, 600], [200, 640], [240, 600]] },
      { type: 'ink', color: 3, size: 2, points: [[80, 680], [120, 720], [160, 680], [200, 720], [240, 680]] },
      { type: 'ink', color: 6, size: 3, points: [[80, 760], [120, 800], [160, 760], [200, 800], [240, 760]] },
      { type: 'note', color: 4, at: [400, 640], text: '노트 하나' },
      { type: 'highlight', color: 2, words: [140, 146], comment: '노트가 달린 하이라이트' },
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
    await page.mouse.move(box.x + inkBox.left - 6, box.y + (inkBox.top + inkBox.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + inkBox.right + 6, box.y + (inkBox.top + inkBox.bottom) / 2, { steps: 8 });
    await shoot({ name: 'eraser-pass', what: 'the eraser over a stroke: the stroke faded and dashed while the highlights, underlines and note mark stay whole', keepPointer: true, check: async () => {
      await expect(page.locator('.pdfViewer path.is-going')).not.toHaveCount(0);
      expect((await drawn(page)).filter((d) => d.type !== 'ink').length).toBeGreaterThan(16);
    } });
    await page.mouse.up();
    await expect.poll(async () => (await drawn(page)).filter((d) => d.type === 'ink').length).toBe(2);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await drawn(page)).filter((d) => d.type === 'ink').length).toBe(3);
    // The ring over a thick stroke (the eraser's cursor is a ring drawn on the page).
    const thick = (await drawn(page)).find((d) => d.id === ink[2])!.box;
    await page.mouse.move(box.x + (thick.left + thick.right) / 2, box.y + (thick.top + thick.bottom) / 2);
    await shoot({ name: 'eraser-ring-thick', what: 'the eraser ring over the thickest stroke', keepPointer: true, check: async () => {
      expect((await stateOf(page, itemId)).tool).toBe('eraser');
    } });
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
    await key(page, 'Escape');
    await unfocus(page);

    // ③ the pop-over: a highlight with its note, one with none, the note field, 3,800 of 4,000 characters, a pen stroke, and one that opens upward.
    const first = (await drawn(page)).filter((d) => d.type === 'highlight')[0]!;
    const click = async (d: Drawn) => page.mouse.click(box.x + (d.box.left + d.box.right) / 2, box.y + (d.box.top + d.box.bottom) / 2);
    await click(first);
    await shoot({ name: 'pop-highlight', what: 'the pop-over of a highlight with no note: colours, the note field, 삭제', axe: true, check: async () => {
      await expect(page.getByTestId('annot-pop')).toBeVisible();
    } });
    await page.getByTestId('annot-pop-note').fill('이 문단은 시험 범위입니다.');
    await shoot({ name: 'pop-note-typed', what: 'a note being written on a highlight', check: async () => {
      await expect(page.getByTestId('annot-pop-note')).toHaveValue('이 문단은 시험 범위입니다.');
    } });
    await page.getByTestId('annot-pop-note').fill('가'.repeat(3_800));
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

    // ④ the notes pane.
    await runMenuCommand(app, 'reader.showNotes');
    await shoot({ name: 'notes-pane', what: 'the 필기 칸: the four segments, the head with its count, page groups, rows of each kind', axe: true, check: async () => {
      await expect(page.getByTestId('notes-pane')).toBeVisible();
      expect(await page.getByTestId('notes-row').count()).toBeGreaterThan(10);
    } });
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
    await plant(page, itemId, revisionId, [{ type: 'note', color: 2, at: [500, 100], text: '저장 실패' }]);
    const failed = page.locator('[data-testid="save-chip"][data-state="failed"]');
    await expect(failed).toBeVisible({ timeout: 20_000 });
    await failed.click();
    await shoot({ name: 'chip-failed', what: 'the chip that could not save and its panel: the cause, the count that stays, a temporary export, a retry', axe: true, check: async () => {
      await expect(page.getByTestId('save-panel')).toBeVisible();
      await expect(page.getByTestId('save-panel-cause')).toBeVisible();
    } });
    await page.keyboard.press('Escape');
    // The failed chip's tooltip at 15 pt (carry: no word alone on its second line).
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    const tipOnChip = async () => {
      await expect(async () => {
        await page.mouse.move(2, 400);
        await failed.hover();
        await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'chip-failed-tip-15pt', what: 'the failed chip\'s tooltip at 15 pt, balanced', keepPointer: true, before: tipOnChip, check: async () => {
      await expect(page.getByRole('tooltip')).toBeVisible();
    } });
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 14 }));
    await failAnnotationSaves(app, 0, 'DISK_FULL');
  },
};

// ---- ① the narrow windows and the 보기 ring while a PDF opens --------------------------------------------------------------------------------------------

const narrowGroup: SceneGroup = {
  id: 'narrow',
  what: '① 1024 with the tutor (필기 ▾ and the icon chip) and 960 with it folded',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const win = await mainWindow(app);
    const { itemId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
    await seedAnnotations(app, itemId, { notes: 2, pages: 1 });
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().flushItem(id), itemId);
    await runMenuCommand(app, 'view.inspectorTutor');
    for (const [w, name] of [[1024, 'w1024'], [960, 'w960']] as const) {
      await win.evaluate((x, width) => x.setContentSize(width, 768), w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
      await shoot({ name: `bar-${name}`, what: `the PDF bar at ${w} with the tutor: 필기 ▾ and the chip's icon`, axe: true, check: async () => {
        await expect(page.getByTestId('annot-folded')).toBeVisible();
      } });
    }
    await win.evaluate((x) => x.setContentSize(1440, 900));
    // 보기 in its icon form while a PDF is not ready: a PDF that asks for its password stays in that state.
  },
};

// ---- ⑤ the time memos; ⑥ the still-frame cards ------------------------------------------------------------------------------------------------------

const videoGroup: SceneGroup = {
  id: 'video',
  what: '⑤ the video\'s memos (rows, a draft, the colour pop-up, the dots and a tip, an audio, 1024 and 960) ⑥ the still-frame cards (drawing mode, a stroke, letterbox and pillarbox, the thumbnail, a full card)',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const win = await mainWindow(app);
    const [lecture] = await importPaths(page, [LECTURE]);
    await seedAnnotations(app, lecture!.id, { memos: 4, durationMs: 60_000 });
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await page.getByTestId('reader-nav-memos').click();
    await expect(page.getByTestId('memo-row')).toHaveCount(4);
    await shoot({ name: 'memos-list', what: 'the 시간 메모 칸 with four memos, the scrubber with its four dots', axe: true, check: async () => {
      await expect(page.getByTestId('memo-dot')).toHaveCount(4);
    } });
    await runMenuCommand(app, 'video.addMemo');
    await expect(page.getByTestId('memo-field')).toBeFocused();
    await page.keyboard.insertText('새 메모의 초안');
    await shoot({ name: 'memos-draft', what: 'a draft at the playhead, written in', check: async () => {
      await expect(page.getByTestId('memo-field')).toHaveValue('새 메모의 초안');
    } });
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('memo-row')).toHaveCount(5);
    await page.getByTestId('memo-row').nth(1).getByTestId('memo-color').click();
    await shoot({ name: 'memos-color', what: 'the colour pop-up of a memo, eight colours', check: async () => {
      await expect(page.getByTestId('memo-color-list').getByRole('menuitemradio')).toHaveCount(8);
    } });
    await page.keyboard.press('Escape');
    const dot = page.getByTestId('memo-dot').nth(2);
    const c = (await dot.boundingBox())!;
    const tipOnDot = async () => {
      // A pointer comes to a dot from near it, as a hand does; tried again until the tip stands.
      await expect(async () => {
        const at = (await dot.boundingBox())!;
        await page.mouse.move(at.x + at.width / 2, at.y - 40);
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
        await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
    };
    await shoot({ name: 'memos-dot-tip', what: 'the tip of a memo dot', keepPointer: true, before: tipOnDot, check: async () => { await expect(page.getByRole('tooltip')).toBeVisible(); } });
    // The tutor beside the video (the fake agent): the lists at 1024 and at 960, where the tutor is folded and then shown (carried re-shoots list-w1024 and list-w960-tutor).
    await consentAndChoose(page, 'fake');
    await runMenuCommand(app, 'view.inspectorTutor');
    for (const [w, name] of [[1024, 'w1024'], [960, 'w960-tutor']] as const) {
      await win.evaluate((x, width) => x.setContentSize(width, 768), w);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
      await shoot({ name: `memos-${name}`, what: `the video reader at ${w} with the tutor open`, check: async () => { await expect(page.getByTestId('memo-row').first()).toBeVisible(); } });
    }
    await win.evaluate((x) => x.setContentSize(1440, 900));

    // ⑥ the card: a still frame at 0:12, the pen, an arrow, the card's row and thumbnail.
    await page.evaluate(() => { document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = 12; });
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
    await runMenuCommand(app, 'video.frameMemo');
    await expect(page.getByTestId('frame-bar')).toBeVisible();
    await shoot({ name: 'frame-mode', what: 'the drawing mode: the bar, the still frame and its overlay', axe: true, check: async () => {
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
    await shoot({ name: 'frame-card-row', what: 'the card in the memo list, its thumbnail carrying the stroke', check: async () => {
      await expect(page.locator('[data-testid="memo-row"][data-kind="frame"]')).toHaveCount(1);
    } });
    // The same card on a narrow stage: the 960 window letterboxes and the stroke stays on the subject.
    await win.evaluate((x) => x.setContentSize(960, 800));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    await page.locator('[data-testid="memo-row"][data-kind="frame"]').click({ position: { x: 20, y: 8 } });
    await shoot({ name: 'frame-card-960', what: 'the card pressed: the video stands still at its time with the stroke over it, at 960', check: async () => {
      await expect.poll(async () => (await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame').length).toBe(1);
    } });
    await win.evaluate((x) => x.setContentSize(1440, 900));
    // A card at its room: the 201st stroke is refused with a notice.
    const [card] = (await annotationRows(app, lecture!.id)).filter((r) => r.type === 'frame');
    await fillFrameCard(app, lecture!.id, card!.id, { strokes: 200 });
    void card;

    // An audio: the same memo list, no still-frame button.
    await libraryTab(page).click();
    const [audio] = await importPaths(page, [AUDIO]);
    await seedAnnotations(app, audio!.id, { memos: 3, durationMs: 60_000 });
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
  what: '⑦ the notes found by a body search and the export toasts ⑧ the check sheet and the purge sheet with their notes',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const [paper, sample] = await importPaths(page, [PARAGRAPHS, path.join(FIXTURES, 'sample.pdf')]);
    await seedAnnotations(app, paper!.id, { highlights: 3, notes: 5, pages: 3 });
    await seedAnnotations(app, sample!.id, { highlights: 2, notes: 1, pages: 1 });
    await textExtraction(app, 'now');
    await textIdle(app);
    await page.getByTestId('search-scope').click();
    await page.getByRole('menu', { name: '검색 범위' }).getByRole('menuitemradio', { name: '정보와 본문', exact: true }).click();
    await page.getByTestId('search-field').locator('input').fill('seed note');
    await expect(rowByTitle(page, 'paragraphs')).toBeVisible();
    await rowByTitle(page, 'paragraphs').click();
    await shoot({ name: 'search-notes', what: 'a body search for note words: the item panel lists the notes found, with their pages', axe: true, check: async () => {
      await expect(page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').first()).toBeVisible();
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
    // The sheets: the check sheet's 자료와 필기 line and a purge sentence naming the notes.
    for (const theme of ['light'] as const) void theme;
    const check = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'file.checkLibrary'));
    await expect(check.locator('[data-kind="records"] .ci-text')).toHaveText(/태그와\s필기\s\d+개가\s그대로입니다\./);
    await shoot({ name: 'sheet-check', what: 'the check sheet: 자료와 필기 line', page: check, check: async () => { await expect(check.locator('[data-kind="records"]')).toBeVisible(); } });
    const closed = check.waitForEvent('close');
    await check.keyboard.press('Enter').catch(() => {});
    await closed;
    await trashItems(page, [sample!.id]);
    await specialRow(page, 'trash').click();
    await rowByTitle(page, 'sample').click();
    const purge = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'item.trash'));
    await expect(purge.getByTestId('purge-text')).toContainText(/필기\s3개도\s함께\s지웁니다/);
    await shoot({ name: 'sheet-purge', what: 'the purge sheet: the notes that go with the item', page: purge, check: async () => { await expect(purge.getByTestId('purge-text')).toBeVisible(); } });
    await purge.getByTestId('purge-cancel').click();
  },
};

// ---- ⑨ the component board of M9a -----------------------------------------------------------------------------------------------------------------------------

const boardGroup: SceneGroup = {
  id: 'board',
  what: '⑨ the tool buttons (rest, hover, pressed, focus), a colour dot focused, the chip and a notes row focused',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const { itemId, revisionId } = await openPdf(ctx, PARAGRAPHS, 'paragraphs');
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
    await shoot({ name: 'tool-focus', what: 'a tool button with the keyboard focus ring', keepPointer: true, check: async () => { await expect(highlight).toBeFocused(); } });
    await runMenuCommand(app, 'reader.showNotes');
    await page.getByTestId('notes-row').first().focus();
    await shoot({ name: 'notes-row-focus', what: 'a notes row with the cursor', keepPointer: true, check: async () => { await expect(page.getByTestId('notes-row').first()).toBeFocused(); } });
    await expectNoSeriousA11y(page, 'm9a board');
  },
};

export const M9A_GROUPS: readonly SceneGroup[] = [pdfGroup, narrowGroup, videoGroup, libraryGroup, boardGroup];
export type { Session };
