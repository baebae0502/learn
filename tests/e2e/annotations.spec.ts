// M9a Task 10 (spec 4.1–4.3, 3.2): the annotation layers on a PDF page through the real app. Records are planted in the window's store
// (the screens that make them come with Tasks 11–14), and the page's own DOM says what was drawn (window.__learnAnnotations.drawn);
// a press with the select tool picks one; an undo rings it. The shots for the design critique are written only when LEARN_T10_SHOTS names a folder.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURES, expectWindow, libraryTab, rowByTitle, expectTooltipText, hoverLikeUser, importPaths, launch, mainWindow, openItem, paragraphs, quiet, readerTab, recordedPopups, runMenuAccelerator, runMenuCommand, runPalette, setPdfZoom, settled, stubContextMenu, stubSaveDialog, textExtraction, textIdle, trashItems } from './helpers';
import { consentAndChoose, shaOf } from './tutor-helpers';
import { inkContrast } from './contrast';
import { canvasMask, savedPathMask, windowsOfDifference } from './ink-compare';
import { annotationRows, annotationSaves, failAnnotationSaves, seedAnnotations } from './annotation-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const UNSET = { LEARN_E2E_SETTINGS: '' };
const SHOTS = process.env['LEARN_T10_SHOTS'];

interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number }; points?: Array<[number, number]>; mark?: [number, number] }
/** What the page's E2E hook offers (window.__learnAnnotations: the store with the PDF view's probe added to it, annotations/annotationStore.ts, viewers/pdf/annotationProbe.ts). */
interface AnnWin {
  __learnAnnotations?: {
    drawn?(pageIndex: number): Drawn[];
    toPdf?(pageIndex: number, x: number, y: number): [number, number];
    state?(itemId: string): { loaded: boolean; selected: string | null; undo: number; redo: number; tool: string; popover: string | null; draft: string | null; save: { unsaved: number; refused?: number; state: string } };
    getState(): {
      act(itemId: string, ops: unknown[], opts: { when: 'now'; undo: boolean }): void;
      flushItem(itemId: string): Promise<unknown>;
      retry(itemId: string): void;
      items: Record<string, { records: Map<string, { anchor: unknown; body: unknown }>; stacks: { undo: unknown[]; redo: unknown[] } } | undefined>;
    };
  };
}

/** The reader store's handle the page's E2E hook gives (window.__learnReader). */
interface ReaderWin {
  __learnReader: { getState(): { handle: { flashAnnotation(id: string): void; markParagraph(pageIndex: number, p: { from: number; to: number; head: string }): Promise<string> } } };
}

type Spec =
  | { type: 'highlight' | 'underline'; color: number; words: [number, number]; comment?: string }
  | { type: 'note'; color: number; at: [number, number]; text?: string }
  | { type: 'ink'; color: number; size?: 1 | 2 | 3; points: Array<[number, number]> };

/** Opens paragraphs.pdf at 1440 × 900 (the critique's size), its pages drawn; `tutor` also gives the consent and the fake agent, so the basket takes passages. */
async function open(where: { outputPath(...p: string[]): string }, tutor = false, file: { path: string; title: string } = { path: PARAGRAPHS, title: 'paragraphs' }): Promise<{ app: ElectronApplication; page: Page; itemId: string; revisionId: string }> {
  const s = await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null });
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  const [doc] = await importPaths(s.page, [file.path]);
  await openItem(s.page, file.title);
  if (tutor) await consentAndChoose(s.page, 'fake');
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await s.page.waitForFunction(() => window.__learnPdf !== undefined && (window as unknown as AnnWin).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.state!(id).loaded, doc!.id)).toBe(true);
  return { app: s.app, page: s.page, itemId: doc!.id, revisionId: doc!.revisionId };
}

/** The words of page `pageIndex`, `size` of them from the `n`-th group of `every` words: text offsets of a span a person could select. */
async function spanOf(page: Page, pageIndex: number, words: [number, number]): Promise<{ from: number; to: number }> {
  return page.evaluate(async ([p, a, b]) => {
    const text = await window.__learnPdf!.pageText(p!);
    const all = [...text.matchAll(/\S+/g)];
    const first = all[Math.min(a!, all.length - 1)]!;
    const last = all[Math.min(b!, all.length - 1)]!;
    return { from: first.index!, to: last.index! + last[0].length };
  }, [pageIndex, words[0], words[1]] as const);
}

/** Plants records on page 1 through the store, as the tools will: highlights and underlines on real text (their anchors made as a selection makes them), notes and strokes at points of the page div (CSS px). */
async function plant(page: Page, itemId: string, revisionId: string, specs: Spec[]): Promise<string[]> {
  const ids: string[] = [];
  for (const spec of specs) {
    let anchor: unknown = null;
    if (spec.type === 'highlight' || spec.type === 'underline') {
      const { from, to } = await spanOf(page, 0, spec.words);
      await page.evaluate(async ([f, t]) => {
        (document.activeElement as HTMLElement | null)?.blur();
        await window.__learnPdf!.selectText(0, f!, t!);
      }, [from, to] as const);
      anchor = await page.evaluate(() => window.__learnPdf!.anchorOfSelection());
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
    }
    const id = await page.evaluate(
      ([itemId, revisionId, spec, anchor]) => {
        const toPdf = (x: number, y: number) => (window as unknown as AnnWin).__learnAnnotations!.toPdf!(0, x, y);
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
        (window as unknown as AnnWin).__learnAnnotations!.getState().act(itemId as string, [{ kind: 'create', record } as never], { when: 'now', undo: true });
        return id;
      },
      [itemId, revisionId, spec, anchor] as const,
    );
    ids.push(id);
  }
  return ids;
}

const drawn = (page: Page, n = 0) => page.evaluate((i) => (window as unknown as AnnWin).__learnAnnotations!.drawn!(i), n);
const pageBox = (page: Page, n = 1) => page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox();
const stateOf = (page: Page, itemId: string) => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.state!(id), itemId);
const setPageColor = async (app: ElectronApplication, name: 'Auto' | 'Original' | 'Sepia' | 'Dark') => runMenuCommand(app, `reader.pageColor${name}` as 'reader.pageColorAuto');
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol);

/** Screens for the design critique at 1440 × 900, light and dark; never a check. `before` runs for each theme just before its picture (a flash or a paragraph mark that does not last). */
async function shot(page: Page, name: string, before?: () => Promise<void>): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.mouse.move(1439, 899);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await before?.();
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

/** Eight highlights and eight underlines, one of each colour, on separate runs of words down the page. */
const EIGHT: Spec[] = [
  ...Array.from({ length: 8 }, (_, i): Spec => ({ type: 'highlight', color: i + 1, words: [i * 6, i * 6 + 2] })),
  ...Array.from({ length: 8 }, (_, i): Spec => ({ type: 'underline', color: i + 1, words: [60 + i * 8, 60 + i * 8 + 2] })),
];

test('the planted annotations are drawn on their page in the three layers, in the order of spec 4.2, and nowhere else: not on another page, not in a thumbnail', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    const ids = await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 1, words: [0, 3] },
      { type: 'highlight', color: 3, words: [12, 15], comment: '꼬리표가 붙는 노트' },
      { type: 'underline', color: 4, words: [24, 27] },
      { type: 'note', color: 2, at: [box.width - 34, 120] }, // in the right margin, not over a word
      { type: 'ink', color: 5, size: 3, points: [[200, 300], [240, 320], [280, 310], [320, 350]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(5);
    const found = await drawn(page);
    expect(found.map((d) => d.type).sort()).toEqual(['highlight', 'highlight', 'ink', 'note', 'underline']);
    for (const d of found) {
      expect(d.box.right, d.type).toBeGreaterThan(d.box.left);
      expect(d.box.left, d.type).toBeGreaterThanOrEqual(-1);
      expect(d.box.right, d.type).toBeLessThanOrEqual(box.width + 1);
    }
    const stroke = found.find((d) => d.id === ids[4])!;
    expect(stroke.points).toHaveLength(4);
    const mark = found.find((d) => d.id === ids[3])!;
    near(mark.mark![0], box.width - 34, 1);
    near(mark.mark![1], 120, 1);
    // The three layers and the marks, in the order of the spec among the page's children.
    const order = await page.evaluate(() => [...document.querySelector('.pdfViewer .page[data-page-number="1"]')!.children].map((c) => c.getAttribute('class')!.split(' ')[0]));
    const at = (name: string) => order.indexOf(name);
    expect(at('canvasWrapper')).toBeGreaterThanOrEqual(0);
    expect(at('learn-annot-wash')).toBe(at('canvasWrapper') + 1);
    expect(at('learn-annot-ink')).toBeGreaterThan(at('learn-annot-wash'));
    expect(at('textLayer')).toBeGreaterThan(at('learn-annot-ink'));
    expect(at('learn-annot-marks')).toBeGreaterThan(at('textLayer'));
    // A highlight with a note has its tail; the layers take no pointer, the marks do.
    await expect(page.locator('.page[data-page-number="1"] .annot-tail')).toHaveCount(1);
    // The tail hangs beside the last letter, 1 px past the line's end, and not on it.
    const tail = (await page.locator('.page[data-page-number="1"] .annot-tail').boundingBox())!;
    const withTail = found.find((d) => d.id === ids[1])!;
    const nowBox = (await pageBox(page))!;
    expect(tail.x + 0.5, 'the tail starts past the line').toBeGreaterThanOrEqual(nowBox.x + withTail.box.right);
    const pointers = await page.evaluate(() => {
      const css = (sel: string) => getComputedStyle(document.querySelector(sel)!).pointerEvents;
      return [css('.learn-annot-wash'), css('.learn-annot-ink'), css('.learn-annot-marks'), css('.annot-note')];
    });
    expect(pointers).toEqual(['none', 'none', 'none', 'auto']);
    // Not on another page, not in a thumbnail.
    await expect(page.locator('.page[data-page-number="2"] [data-annot-id]')).toHaveCount(0);
    await expect(page.getByTestId('pdf-thumb').locator('[data-annot-id], .learn-annot-wash, .learn-annot-ink, .learn-annot-marks')).toHaveCount(0);
    // The page's own text layer is above the washes and under the marks: a press on a highlighted word still reaches the text.
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.textLayer, .learn-annot-marks, svg')?.getAttribute('class') ?? '', [box.x + (found.find((d) => d.id === ids[0])!.box.left + found.find((d) => d.id === ids[0])!.box.right) / 2, box.y + (found.find((d) => d.id === ids[0])!.box.top + found.find((d) => d.id === ids[0])!.box.bottom) / 2] as const);
    expect(under).toContain('textLayer');
    await shot(page, 'layers');
  } finally {
    await app.close();
  }
});

test('the face of a highlight is the tag colour multiplied at .4 on the original and the sepia page, and the wash colour screened at .32 on the dark one; lines and strokes take the page colour\'s ink', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 4, words: [0, 3] }, { type: 'underline', color: 2, words: [10, 13] }, { type: 'ink', color: 6, points: [[200, 300], [300, 340]] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(3);
    /** What the page paints with now, and what those tokens resolve to (read in the page, so one theme's `light-dark()` meets the other's). */
    const paint = () =>
      page.evaluate(() => {
        const resolve = (v: string) => {
          const d = document.createElement('div');
          d.style.color = v;
          document.body.append(d);
          const c = getComputedStyle(d).color;
          d.remove();
          return c;
        };
        const wash = document.querySelector<SVGElement>('.learn-annot-wash')!;
        const poly = wash.querySelector('polygon')!;
        const line = document.querySelector('.learn-annot-ink line')!;
        const path = document.querySelector('.learn-annot-ink path')!;
        const w = getComputedStyle(wash);
        return {
          blend: w.mixBlendMode,
          opacity: w.opacity,
          fill: getComputedStyle(poly).fill,
          line: getComputedStyle(line).stroke,
          path: getComputedStyle(path).stroke,
          want: {
            tag: resolve('var(--tag-4)'), washDark: resolve('var(--annot-4-wash-dark)'),
            line: ['original', 'sepia', 'dark'].map((p) => resolve(`var(--annot-2-ink-${p})`)),
            path: ['original', 'sepia', 'dark'].map((p) => resolve(`var(--annot-6-ink-${p})`)),
          },
        };
      });
    const original = await paint();
    expect(original).toMatchObject({ blend: 'multiply', opacity: '0.4', fill: original.want.tag, line: original.want.line[0], path: original.want.path[0] });
    await setPageColor(app, 'Sepia');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'sepia');
    await expect.poll(async () => (await paint()).line).not.toBe(original.want.line[0]);
    const sepia = await paint();
    expect(sepia).toMatchObject({ blend: 'multiply', opacity: '0.4', fill: sepia.want.tag, line: sepia.want.line[1], path: sepia.want.path[1] });
    await setPageColor(app, 'Dark');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await expect.poll(async () => (await paint()).blend).toBe('screen');
    const dark = await paint();
    expect(dark).toMatchObject({ opacity: '0.32', fill: dark.want.washDark, line: dark.want.line[2], path: dark.want.path[2] });
    expect(new Set([original.line, sepia.line, dark.line]).size, 'the underline has a value for each page colour').toBe(3);
  } finally {
    await app.close();
  }
});

test('a rotation and a zoom leave the drawing on its text: a point of the drawn stroke and mark, carried back by toPdf, is the stored point within 2 pt', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    const [noteId, inkId, hlId] = await plant(page, itemId, revisionId, [
      { type: 'note', color: 2, at: [box.width * 0.5, 200] },
      { type: 'ink', color: 5, points: [[200, 300], [240, 320], [280, 310]] },
      { type: 'highlight', color: 1, words: [0, 3] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(3);
    const stored = await page.evaluate(([n, i, h, id]) => {
      const records = (window as unknown as AnnWin).__learnAnnotations!.getState().items[id!]!.records;
      const note = records.get(n!)!.anchor as unknown as { quads: number[][] };
      const ink = records.get(i!)!.body as unknown as { points: number[] };
      const hl = records.get(h!)!.anchor as unknown as { quads: number[][] };
      return { note: [note.quads[0]![0]!, note.quads[0]![1]!], ink: ink.points.slice(0, 2), hl: [hl.quads[0]![0]!, hl.quads[0]![1]!] };
    }, [noteId, inkId, hlId, itemId] as const);
    const back = async () => {
      const found = await drawn(page);
      const get = (id: string) => found.find((d) => d.id === id)!;
      const to = (x: number, y: number) => page.evaluate(([a, b]) => (window as unknown as AnnWin).__learnAnnotations!.toPdf!(0, a!, b!), [x, y] as const);
      const hl = get(hlId!);
      return { note: await to(...get(noteId!).mark!), ink: await to(...get(inkId!).points![0]!), hl: await to(hl.box.left, hl.box.top) };
    };
    const expectBack = async (label: string) => {
      await expect
        .poll(
          async () => {
            const got = await back();
            return Math.max(
              Math.hypot(got.note[0]! - stored.note[0]!, got.note[1]! - stored.note[1]!),
              Math.hypot(got.ink[0]! - stored.ink[0]!, got.ink[1]! - stored.ink[1]!),
              // The highlight's upper left in the viewport is a corner of its quad in page space (rotation moves which): its distance to the nearest corner.
              await page.evaluate(([x, y, id, item]) => {
                const q = ((window as unknown as AnnWin).__learnAnnotations!.getState().items[item!]!.records.get(id!)!.anchor as unknown as { quads: number[][] }).quads[0]!;
                return Math.min(...[0, 2, 4, 6].map((i) => Math.hypot(q[i]! - x!, q[i + 1]! - y!)));
              }, [got.hl[0], got.hl[1], hlId, itemId] as const),
            );
          },
          { message: label },
        )
        .toBeLessThanOrEqual(2);
    };
    await expectBack('upright');
    await runMenuCommand(app, 'reader.rotateCw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
    await expectBack('turned a quarter');
    await setPdfZoom(page, 1.5);
    await expectBack('turned and zoomed in');
    await runMenuCommand(app, 'reader.rotateCcw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    await expectBack('upright again, zoomed');
  } finally {
    await app.close();
  }
});

test('a press with the select tool selects what it lands on — a mark first, then a stroke, then an underline or a highlight — rings it, and a press on nothing clears it; a drag does not select', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    const [hl, ul, note, ink] = await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 1, words: [0, 3] },
      { type: 'underline', color: 4, words: [12, 15] },
      { type: 'note', color: 2, at: [box.width * 0.8, 150] },
      { type: 'ink', color: 5, points: [[200, 400], [260, 420], [320, 400]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(4);
    const found = await drawn(page);
    const at = (id: string) => found.find((d) => d.id === id)!;
    const middle = (id: string): [number, number] => [(at(id).box.left + at(id).box.right) / 2, (at(id).box.top + at(id).box.bottom) / 2];
    /** A press at a point of the page div (CSS px): the page's box is read at the press, since a selection scrolls the stage. */
    const press = async (x: number, y: number) => {
      // The chosen mark's pop-over stands over its neighbours: it is closed (esc) before the next press, which is about the hit test.
      if ((await popOf(page).count()) > 0) await page.keyboard.press('Escape');
      const b = (await pageBox(page))!;
      await page.mouse.click(b.x + x, b.y + y);
    };
    const selected = () => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.state!(id).selected, itemId);
    await press(...middle(hl!));
    await expect.poll(selected).toBe(hl);
    await expect(page.locator('.annot-ring')).toHaveCount(1);
    await expect(page.locator('.annot-ring')).toHaveAttribute('data-annot-id', hl!);
    // The ring is the page's own (5:1 on its paper), not the app's accent.
    const [ringColour, pageRing] = await page.evaluate(() => {
      const d = document.createElement('div');
      d.style.color = 'var(--page-original-ring)';
      document.body.append(d);
      const want = getComputedStyle(d).color;
      d.remove();
      return [getComputedStyle(document.querySelector('.annot-ring')!).outlineColor, want] as const;
    });
    expect(ringColour).toBe(pageRing);
    // An underline: its quad is where its text is, the line under it — a press 5 px above the line is on the text.
    await press(middle(ul!)[0], middle(ul!)[1] - 5);
    await expect.poll(selected).toBe(ul);
    await press(...at(note!).mark!);
    await expect.poll(selected).toBe(note);
    await expect(page.locator('.annot-note.is-selected')).toHaveCount(1);
    // The stroke: a press 5 px off its line (within the 6 px reach).
    const p = at(ink!).points![1]!;
    await press(p[0], p[1] + 5);
    await expect.poll(selected).toBe(ink);
    // A press on nothing clears it.
    await press(box.width - 20, middle(hl!)[1]); // the right margin, level with the first highlight
    await expect.poll(selected).toBe(null);
    await expect(page.locator('.annot-ring, .annot-note.is-selected')).toHaveCount(0);
    await press(...middle(hl!));
    await expect.poll(selected).toBe(hl);
    // A drag over text selects text and does not change the selection.
    const b = (await pageBox(page))!;
    const [x, y] = middle(hl!);
    await page.mouse.move(b.x + x, b.y + y);
    await page.mouse.down();
    await page.mouse.move(b.x + x + 30, b.y + y + 1, { steps: 4 });
    await page.mouse.up();
    await page.mouse.click(b.x + box.width + 40, b.y + 20); // beside the page: not on it
    await expect.poll(selected).toBe(hl);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
  } finally {
    await app.close();
  }
});

test('an undo rings what it brought back for a moment; an item in the trash takes no undo', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await plant(page, itemId, revisionId, [{ type: 'note', color: 2, at: [400, 200] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await drawn(page)).length).toBe(0);
    await runMenuCommand(app, 'edit.redo');
    await expect(page.locator('.annot-note.is-flash')).toHaveCount(1);
    // A flash is the ring with a halo (5 px round a note), so it never reads as the selection.
    expect(await page.locator('.annot-note.is-flash').evaluate((el) => getComputedStyle(el).boxShadow)).toContain('5px');
    await expect(page.locator('.annot-note.is-flash')).toHaveCount(0, { timeout: 4_000 });
    expect(await drawn(page)).toHaveLength(1);
    // Undo again, then the item goes to the trash: the step stays where it is.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await drawn(page)).length).toBe(0);
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.getState().flushItem(id), itemId);
    await trashItems(page, [itemId]);
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    const stacks = () => page.evaluate((id) => { const s = (window as unknown as AnnWin).__learnAnnotations!.getState().items[id]!.stacks; return [s.undo.length, s.redo.length]; }, itemId);
    expect(await stacks()).toEqual([0, 1]);
    await runMenuCommand(app, 'edit.redo');
    await page.waitForTimeout(300);
    expect(await stacks(), 'the redo did not act on the trashed item').toEqual([0, 1]);
  } finally {
    await app.close();
  }
});

test('a highlight over two lines is ringed line by line, and a quad in a line makes one run', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [one, two] = await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 1, words: [10, 22] }, // from the middle of the first line to the middle of the second
      { type: 'underline', color: 4, words: [60, 63] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(2);
    const found = await drawn(page);
    const first = found.find((d) => d.id === one)!;
    const b = (await pageBox(page))!;
    await page.mouse.click(b.x + first.box.right - 20, b.y + first.box.top + 3); // on the first line, near its end
    await expect.poll(() => stateOf(page, itemId).then((s) => s.selected)).toBe(one);
    const rings = await page.locator('.annot-ring').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }));
    expect(rings, 'one ring for each line').toHaveLength(2);
    expect(rings[0]!.bottom, 'the lines\' rings stack: the second starts about where the first ends').toBeLessThanOrEqual(rings[1]!.top + 6);
    // Not one box over both lines: each ring is narrower than the two lines' union, since the highlight starts and ends mid-line.
    const union = first.box.right - first.box.left;
    for (const r of rings) expect(r.right - r.left).toBeLessThan(union - 20);
    void two;
  } finally {
    await app.close();
  }
});

test('on a page with its own /Rotate 90 whose text reads upright, an underline lies along the text and its tail stands past the line\'s end', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo, false, { path: path.join(FIXTURES, 'rotate90.pdf'), title: 'rotate90' });
  try {
    const [ul] = await plant(page, itemId, revisionId, [{ type: 'underline', color: 4, words: [2, 5], comment: '꼬리표' }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const d = (await drawn(page)).find((x) => x.id === ul)!;
    const width = d.box.right - d.box.left;
    const height = d.box.bottom - d.box.top;
    expect(width, 'a line along the text').toBeGreaterThan(20);
    expect(height, 'a thin line, not a bar across the word\'s end').toBeLessThan(4);
    const tail = (await page.locator('.page[data-page-number="1"] .annot-tail').boundingBox())!;
    const b = (await pageBox(page))!;
    expect(tail.x + 0.5, 'the tail is past the line\'s end').toBeGreaterThanOrEqual(b.x + d.box.right);
    expect(Math.abs(tail.y + tail.height / 2 - (b.y + d.box.top)), 'on the line\'s top edge, level with the text').toBeLessThan(40);
    await shot(page, 'rotate90');
  } finally {
    await app.close();
  }
});

test('with the tutor\'s attached mark on the page the layers keep their order across redraws: wash, attached mark, ink, text, marks', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo, true);
  try {
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }, { type: 'underline', color: 4, words: [12, 15] }, { type: 'note', color: 2, at: [800, 150] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(3);
    const words = await spanOf(page, 0, [30, 33]);
    await page.evaluate(async ([f, t]) => {
      (document.activeElement as HTMLElement | null)?.blur();
      await window.__learnPdf!.selectText(0, f!, t!);
    }, [words.from, words.to] as const);
    await expect(page.locator('.page[data-page-number="1"] [data-testid="pdf-attached"]')).toHaveCount(1);
    const order = () =>
      page.evaluate(() => [...document.querySelector('.pdfViewer .page[data-page-number="1"]')!.children].map((c) => c.getAttribute('class')!.split(' ')[0]).filter((c) => /canvasWrapper|learn-annot|attached-layer|textLayer/.test(c!)));
    const want = ['canvasWrapper', 'learn-annot-wash', 'attached-layer', 'learn-annot-ink', 'textLayer', 'learn-annot-marks'];
    expect(await order()).toEqual(want);
    // A redraw by zoom, by a change of page colour and by another annotation: the same order.
    await setPdfZoom(page, 1.5);
    await expect.poll(order).toEqual(want);
    await setPageColor(app, 'Dark');
    await expect.poll(order).toEqual(want);
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 3, words: [50, 52] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(4);
    expect(await order()).toEqual(want);
  } finally {
    await app.close();
  }
});

test('screens for the design critique: the eight colours on the three page colours, notes beside their text, tails, ink, rings, flash, a turned page, a find hit over a mark', async ({}, testInfo) => {
  test.skip(SHOTS === undefined, 'LEARN_T10_SHOTS names the folder');
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    await plant(page, itemId, revisionId, EIGHT);
    await expect.poll(async () => (await drawn(page)).length).toBe(16);
    await setPageColor(app, 'Original');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'original');
    await shot(page, 'colors-original');
    await setPageColor(app, 'Sepia');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'sepia');
    await shot(page, 'colors-sepia');
    await setPageColor(app, 'Dark');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await shot(page, 'colors-dark');
    await setPageColor(app, 'Original');
    // Notes in the margin and in the gap between paragraphs, tails beside the last letter, ink in the empty lower page.
    await plant(page, itemId, revisionId, [
      { type: 'note', color: 1, at: [box.width - 34, 150] },
      { type: 'note', color: 4, at: [box.width - 34, 225] },
      { type: 'note', color: 6, at: [box.width - 2, 400] },
      { type: 'highlight', color: 3, words: [125, 128], comment: '노트가 달린 하이라이트' },
      { type: 'underline', color: 5, words: [140, 143], comment: '노트가 달린 밑줄' },
      { type: 'ink', color: 2, size: 1, points: [[180, 560], [230, 590], [290, 560], [350, 600], [410, 570]] },
      { type: 'ink', color: 4, size: 2, points: [[180, 620], [230, 650], [290, 620], [350, 660], [410, 630]] },
      { type: 'ink', color: 7, size: 3, points: [[180, 680], [230, 710], [290, 680], [350, 720], [410, 690]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(24);
    await shot(page, 'notes-tails-ink');
    // A turned page.
    await runMenuCommand(app, 'reader.rotateCw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
    await expect.poll(async () => (await drawn(page)).length).toBe(24);
    await shot(page, 'rotated');
    await runMenuCommand(app, 'reader.rotateCcw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    // A find hit over a highlight: the teal find colour above the face, under the marks.
    const first = await page.evaluate(async () => (await window.__learnPdf!.pageText(0)).match(/\S+/g)![1]!);
    await page.getByTestId('pdf-find').click();
    await page.getByTestId('pdf-find-field').getByRole('searchbox').fill(first);
    await page.keyboard.press('Enter');
    await expect(page.locator('.textLayer .highlight').first()).toBeVisible();
    await shot(page, 'find-over-mark');
    // The same hit on the dark page: the current match keeps its word (6:1) and its ring is the page's own.
    await setPageColor(app, 'Dark');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await expect(page.locator('.textLayer .highlight.selected').first()).toBeVisible();
    await shot(page, 'find-over-mark-dark-page');
  } finally {
    await app.close();
  }
});

test('screens for the design critique: rings (a highlight over two lines, a note, a pen stroke) and a flash', async ({}, testInfo) => {
  test.skip(SHOTS === undefined, 'LEARN_T10_SHOTS names the folder');
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    const [hl, note, pen] = await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 2, words: [10, 22] }, // from the middle of line one to the middle of line two
      { type: 'note', color: 1, at: [box.width - 34, 300] },
      { type: 'ink', color: 4, size: 2, points: [[180, 620], [230, 650], [290, 620], [350, 660], [410, 630]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(3);
    const found = await drawn(page);
    const press = async (x: number, y: number) => {
      const b = (await pageBox(page))!;
      await page.mouse.click(b.x + x, b.y + y);
      await page.mouse.move(1439, 899);
    };
    const flashed = (id: string) => () => page.evaluate((i) => (window as unknown as ReaderWin).__learnReader.getState().handle.flashAnnotation(i), id);
    const mine = (id: string) => found.find((d) => d.id === id)!;
    const settled = () => expect(page.locator('.annot-ring.is-flash, .annot-note.is-flash'), 'the flash has ended').toHaveCount(0, { timeout: 4_000 });
    await shot(page, 'flash', flashed(hl!));
    await settled();
    await press(mine(hl!).box.right - 20, mine(hl!).box.top + 3);
    await expect.poll(() => stateOf(page, itemId).then((s) => s.selected)).toBe(hl);
    await shot(page, 'ring-highlight');
    await press(...mine(note!).mark!);
    await settled();
    await shot(page, 'ring-note');
    await press(mine(pen!).points![1]![0], mine(pen!).points![1]![1]);
    await shot(page, 'ring-pen');
    await press(mine(note!).mark![0], mine(note!).mark![1]);
    await shot(page, 'flash-note', flashed(note!));
    await settled();
    // The dark app theme over the original page, the ring on white.
    await setPageColor(app, 'Original');
    await press(mine(hl!).box.right - 20, mine(hl!).box.top + 3);
    await shot(page, 'ring-highlight-original-page');
  } finally {
    await app.close();
  }
});

test('screens for the design critique: the tutor\'s marks with annotations — an attached span over a highlight and an underline, a region mark over a pen stroke, a paragraph mark', async ({}, testInfo) => {
  test.skip(SHOTS === undefined, 'LEARN_T10_SHOTS names the folder');
  const { app, page, itemId, revisionId } = await open(testInfo, true);
  try {
    await textExtraction(app, 'now');
    await textIdle(app);
    await setPdfZoom(page, 'page-width');
    await setPageColor(app, 'Original');
    const box0 = (await pageBox(page))!;
    await plant(page, itemId, revisionId, [
      { type: 'highlight', color: 1, words: [0, 4] },
      { type: 'underline', color: 4, words: [6, 9] },
      { type: 'highlight', color: 3, words: [47, 52] }, // in the second paragraph, which the paragraph mark covers
      { type: 'note', color: 2, at: [box0.width - 30, 150] },
      { type: 'ink', color: 5, size: 2, points: [[200, 600], [260, 640], [320, 600], [380, 650], [440, 610]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(5);
    // The attached span: words 2–6, over the end of the highlight and the start of the underline.
    const words = await spanOf(page, 0, [2, 6]);
    await page.evaluate(async ([f, t]) => {
      (document.activeElement as HTMLElement | null)?.blur();
      await window.__learnPdf!.selectText(0, f!, t!);
    }, [words.from, words.to] as const);
    await expect(page.locator('.page[data-page-number="1"] [data-testid="pdf-attached"]')).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    // A region over the pen stroke.
    await runMenuAccelerator(app, 'tutor.attachRegion');
    const b = (await pageBox(page))!;
    await page.mouse.move(b.x + 160, b.y + 560);
    await page.mouse.down();
    await page.mouse.move(b.x + 300, b.y + 620, { steps: 4 });
    await page.mouse.move(b.x + 480, b.y + 680, { steps: 4 });
    await page.mouse.up();
    await expect(page.getByTestId('region-mark')).toHaveCount(1);
    await expect(page.getByTestId('passage-chip')).toHaveCount(2);
    // The paragraph mark: the second paragraph, as a cite chip presses it (a mark that lasts three seconds, so it is drawn for each picture).
    const sha = await shaOf(page, itemId);
    const para = (await paragraphs(app, sha, 0))[1]!;
    const mark = () => page.evaluate(([p]) => (window as unknown as ReaderWin).__learnReader.getState().handle.markParagraph(0, { from: p!.from, to: p!.to, head: p!.text.slice(0, 16) }), [para] as const);
    await shot(page, 'with-attached', async () => {
      await mark();
      await expect(page.getByTestId('cite-para').first()).toBeVisible();
    });
    await setPageColor(app, 'Dark');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await shot(page, 'with-attached-dark-page', async () => {
      await mark();
      await expect(page.getByTestId('cite-para').first()).toBeVisible();
    });
    const order = await page.evaluate(() => [...document.querySelector('.pdfViewer .page[data-page-number="1"]')!.children].map((c) => c.getAttribute('class')!.split(' ')[0]).filter((c) => /canvasWrapper|learn-annot|attached-layer|region-layer|cite-para-layer|textLayer/.test(c!)));
    expect(order.filter((c) => c !== 'cite-para-layer')).toEqual(['canvasWrapper', 'learn-annot-wash', 'attached-layer', 'region-layer', 'learn-annot-ink', 'textLayer', 'learn-annot-marks']);
  } finally {
    await app.close();
  }
});

// ---- M9a Task 11 part B (spec 5.1–5.4): the tool group, the colour menu, 필기 ▾, the keys and the cursors ----

const T11_SHOTS = process.env['LEARN_T11_SHOTS'];
const tools = (page: Page) => page.getByRole('toolbar', { name: /^필기\s도구$/ });
const TOOL_IDS = ['highlight', 'underline', 'note', 'pen', 'eraser'] as const;
const toolBtn = (page: Page, tool: (typeof TOOL_IDS)[number]) => page.getByTestId(`annot-tool-${tool}`);
const toolOf = async (page: Page, itemId: string) => (await stateOf(page, itemId)).tool;
const setting = (page: Page, key: 'annotations.color' | 'annotations.inkSize') => page.evaluate(async (k) => { const r = await window.learn.settings.get({ key: k }); return r.ok ? r.data : undefined; }, key);
/** A key as a Korean layout sends it: the letter typed is a jamo, the physical key (`code`) is the same. */
async function koreanKey(page: Page, code: string, jamo: string, vk: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: jamo, code, text: jamo, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: jamo, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await cdp.detach();
}

/** Screens for the design critique at 1440 × 900 (and the 1024 and 960 widths), light and dark; written only when LEARN_T11_SHOTS names a folder, never a check. */
async function t11shot(page: Page, name: string, before?: () => Promise<void>): Promise<void> {
  if (T11_SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await before?.();
    // A menu's enter and exit animations are over before the capture (critique 8): the page text must not show through it.
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(T11_SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

test('the tool group: five buttons and the colour button in a toolbar named 필기 도구, the tool in force pressed, the same tool again goes back to select, arrows move between them', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await expect(tools(page)).toBeVisible();
    await expect(tools(page).getByRole('button')).toHaveCount(6);
    const names = ['하이라이트', '밑줄', '노트', '펜', '지우개'];
    for (const [i, id] of TOOL_IDS.entries()) {
      await expect(toolBtn(page, id)).toHaveAccessibleName(names[i]!);
      await expect(toolBtn(page, id)).toHaveAttribute('aria-pressed', 'false');
      expect((await toolBtn(page, id).boundingBox())!.width).toBe(28);
    }
    await expect(page.getByTestId('annot-color')).toHaveAccessibleName(/^필기\s색 · 노랑$/);
    expect((await page.getByTestId('annot-color').boundingBox())!.width).toBe(44);
    expect(await toolOf(page, itemId)).toBe('select');
    await t11shot(page, 'tools-normal');
    for (const id of TOOL_IDS) {
      await toolBtn(page, id).click();
      await expect(toolBtn(page, id)).toHaveAttribute('aria-pressed', 'true');
      expect(await toolOf(page, itemId)).toBe(id);
      for (const other of TOOL_IDS.filter((o) => o !== id)) await expect(toolBtn(page, other)).toHaveAttribute('aria-pressed', 'false');
      expect(await toolBtn(page, id).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      await page.mouse.move(700, 700);
      await t11shot(page, `tools-pressed-${id}`);
      await toolBtn(page, id).click();
      await expect(toolBtn(page, id)).toHaveAttribute('aria-pressed', 'false');
      expect(await toolOf(page, itemId)).toBe('select');
    }
    // The tooltip of a pressed tool names the way back.
    await toolBtn(page, 'pen').click();
    await hoverLikeUser(page, 'annot-tool-pen');
    await expectTooltipText(page, /^펜P— 다시 누르면 선택 도구로$/, 'annot-tool-pen');
    await t11shot(page, 'tools-tip-pressed', async () => { await hoverLikeUser(page, 'annot-tool-pen'); await expectTooltipText(page, /^펜/, 'annot-tool-pen'); });
    await page.mouse.move(700, 700);
    await toolBtn(page, 'highlight').hover();
    await expectTooltipText(page, /^하이라이트H$/, 'annot-tool-highlight');
    await toolBtn(page, 'pen').click();
    // One tab stop; the arrows go between the buttons.
    await toolBtn(page, 'highlight').focus();
    await page.keyboard.press('ArrowRight');
    await expect(toolBtn(page, 'underline')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('annot-color')).toBeFocused();
    // The ring inside the group (one toolbar, the focus on its last button) and the colour button's tooltip.
    await page.mouse.move(700, 700);
    await t11shot(page, 'tools-focus-color');
    await page.getByTestId('annot-color').evaluate((el) => (el as HTMLElement).blur());
    await hoverLikeUser(page, 'annot-color');
    await expectTooltipText(page, /^필기\s색/, 'annot-color');
    await t11shot(page, 'tools-tip-color', async () => { await hoverLikeUser(page, 'annot-color'); await expectTooltipText(page, /^필기\s색/, 'annot-color'); });
  } finally {
    await app.close();
  }
});

test('the keys H U N P E and esc act with the stage or a button focused, by their physical key under a Korean layout, and are the field\'s own in an input; esc leaves region mode first, then the tool, then goes to the stage', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await page.getByTestId('pdf-stage').focus();
    for (const [key, tool] of [['h', 'highlight'], ['u', 'underline'], ['n', 'note'], ['p', 'pen'], ['e', 'eraser']] as const) {
      await page.keyboard.press(key);
      expect(await toolOf(page, itemId), key).toBe(tool);
      await expect(toolBtn(page, tool)).toHaveAttribute('aria-pressed', 'true');
    }
    // The same key again goes back to select; esc from a tool does too.
    await page.keyboard.press('e');
    expect(await toolOf(page, itemId)).toBe('select');
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    expect(await toolOf(page, itemId)).toBe('select');
    // A Korean layout: ㅗ is the H key, ㅔ the P key (event.code, not the letter).
    await koreanKey(page, 'KeyH', 'ㅗ', 72);
    expect(await toolOf(page, itemId)).toBe('highlight');
    await koreanKey(page, 'KeyP', 'ㅔ', 80);
    expect(await toolOf(page, itemId)).toBe('pen');
    await page.keyboard.press('Escape');
    // A text field keeps its letters; the tool does not change.
    await page.getByTestId('pdf-page-field').focus();
    await page.keyboard.press('h');
    await page.keyboard.press('p');
    expect(await toolOf(page, itemId)).toBe('select');
    await page.getByTestId('pdf-stage').focus();
    // A held key acts once per press.
    await page.keyboard.down('h');
    await page.keyboard.down('h');
    await page.keyboard.down('h');
    await page.keyboard.up('h');
    expect(await toolOf(page, itemId)).toBe('highlight');
    await page.keyboard.press('Escape');
    // Region mode first (its guide bar promises esc), then the tool.
    await page.keyboard.press('p');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.getByTestId('region-bar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('region-bar')).toHaveCount(0);
    expect(await toolOf(page, itemId), 'the first esc left region mode only').toBe('pen');
    await page.keyboard.press('Escape');
    expect(await toolOf(page, itemId)).toBe('select');
    // With the select tool and nothing selected, esc is the stage's own again: it closes the find bar.
    await runMenuCommand(app, 'library.find');
    await expect(page.getByTestId('pdf-find-bar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pdf-find-bar')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the cursors: text for the highlight and the underline, a cross for the note and the pen, the eraser\'s 12 px ring as an app-local SVG; the note, the pen and the eraser take no text selection', async ({}, testInfo) => {
  const { app, page } = await open(testInfo);
  try {
    // What the pointer shows is the computed cursor of the element under it: over a word that is the text layer's span (critique 11, major 1), and while a press
    // is held on text (pdf.js's `.selecting`) the end-of-content cover, not the page.
    const css = () => page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.pdfViewer .page')!;
      const span = [...document.querySelectorAll<HTMLElement>('.pdfViewer .textLayer span')].find((s) => (s.textContent ?? '').trim().length > 3)!;
      const r = span.getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!;
      const layer = span.closest<HTMLElement>('.textLayer')!;
      layer.classList.add('selecting');
      const cover = layer.querySelector<HTMLElement>('.endOfContent');
      const cursorOfCover = cover === null ? 'no cover' : getComputedStyle(cover).cursor;
      layer.classList.remove('selecting');
      return { cursor: getComputedStyle(el).cursor, word: getComputedStyle(under).cursor, underIsSpan: under === span, cover: cursorOfCover, select: getComputedStyle(span).userSelect };
    });
    // The text layer selects (pdf.js's own `text`) until a tool that draws is on.
    expect(await css()).toMatchObject({ select: 'text' });
    const expectations: Array<[(typeof TOOL_IDS)[number], RegExp, string]> = [
      ['highlight', /^text$/, 'text'], ['underline', /^text$/, 'text'], ['note', /^crosshair$/, 'none'], ['pen', /^crosshair$/, 'none'], ['eraser', /^url\("data:image\/svg\+xml,[^"]+"\) 8 8, crosshair$/, 'none'],
    ];
    for (const [id, cursor, select] of expectations) {
      await toolBtn(page, id).click();
      const now = await css();
      expect(now.cursor, `${id}: the page`).toMatch(cursor);
      expect(now.underIsSpan, `${id}: a word is what the pointer is over`).toBe(true);
      expect(now.word, `${id}: over a word`).toMatch(cursor);
      expect(now.cover, `${id}: while a press is held on text`).toMatch(cursor);
      expect(now.select, id).toBe(select);
    }
    // The ring is 12 px across, inside the app: no request leaves for it.
    const url = decodeURIComponent((await css()).cursor.match(/data:image\/svg\+xml,([^"]+)/)![1]!);
    expect(url).toContain("r='6'");
    expect(url.replace(/xmlns='[^']*'/, ''), 'no address to fetch').not.toMatch(/https?:|href|url\(/);
    await toolBtn(page, 'eraser').click();
    expect((await css()).cursor).toBe('default');
    expect((await css()).select).toBe('text');
    // A drag selects text again under the select tool (the control for the rule above).
    if (T11_SHOTS !== undefined) {
      // A screenshot has no pointer, so the shot lays what the page's own CSS gives (read at a word with the tool on) over the real page text at 1x, and each
      // cursor at 1x and 4x on the three page colours in its own cell.
      const cursorOf = async (id: (typeof TOOL_IDS)[number]) => { await toolBtn(page, id).click(); const c = (await css()).word; await toolBtn(page, id).click(); return c; };
      const eraserCss = await cursorOf('eraser');
      const eraser = decodeURIComponent(eraserCss.match(/data:image\/svg\+xml,([^"]+)/)![1]!);
      await page.evaluate((svg) => {
        const img = (inner: string, w: number, h: number) => `<svg width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${inner}</svg>`;
        const ibeam = (c: string) => img(`<path d='M2 1h4M4 1v14M2 15h4' stroke='${c}' stroke-width='1' fill='none'/>`, 8, 16);
        const cross = (c: string) => img(`<path d='M8 1v14M1 8h14' stroke='${c}' stroke-width='1' fill='none'/>`, 16, 16);
        const ring = `<img alt='' width='16' height='16' src="data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}">`;
        // Over the page's own words: the first three lines of text, one cursor on each.
        const spans = [...document.querySelectorAll<HTMLElement>('.pdfViewer .textLayer span')].filter((s) => (s.textContent ?? '').trim().length > 12).slice(0, 3);
        const over = document.createElement('div');
        over.id = 'cursor-over';
        const onDark = matchMedia('(prefers-color-scheme: dark)').matches;
        const glyphs = [ibeam(onDark ? 'white' : 'black'), cross(onDark ? 'white' : 'black'), ring];
        spans.forEach((s, i) => {
          const r = s.getBoundingClientRect();
          const g = document.createElement('div');
          g.style.cssText = `position:fixed;left:${r.left + 60 + i * 40}px;top:${r.top + r.height / 2 - 8}px;z-index:99999;pointer-events:none`;
          g.innerHTML = glyphs[i]!;
          over.append(g);
        });
        document.body.append(over);
        const sheet = document.createElement('div');
        sheet.id = 'cursor-sheet';
        sheet.style.cssText = 'position:fixed;left:520px;top:130px;z-index:99999;display:grid;grid-template-columns:auto repeat(3,150px);gap:8px 12px;padding:14px;border-radius:10px;background:var(--bg-raised);color:var(--text-primary);box-shadow:var(--shadow-e1);font:12px sans-serif;align-items:center';
        const pages: Array<[string, string, string]> = [['원본', '#ffffff', 'black'], ['세피아', '#f1e7d0', 'black'], ['어둡게', '#1b1b1b', 'white']];
        let html = '<span></span><b>하이라이트 · 밑줄</b><b>노트 · 펜</b><b>지우개</b>';
        for (const [name, bg, ink] of pages) {
          const pair = (one: string, big: string) => `<div style="background:${bg};border-radius:6px;padding:8px;display:flex;gap:44px;align-items:center;justify-content:center;height:64px"><span>${one}</span><span style="display:block;transform:scale(4);transform-origin:center">${big}</span></div>`;
          html += `<span>${name}</span>` + pair(ibeam(ink), ibeam(ink)) + pair(cross(ink), cross(ink)) + pair(ring, ring);
        }
        sheet.innerHTML = html;
        document.body.append(sheet);
      }, eraser);
      await t11shot(page, 'cursors');
      await page.evaluate(() => { document.getElementById('cursor-sheet')?.remove(); document.getElementById('cursor-over')?.remove(); });
    }
    await toolBtn(page, 'pen').click();
    const box = (await pageBox(page))!;
    await page.mouse.move(box.x + 80, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 130, { steps: 5 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await toolBtn(page, 'pen').click();
    await page.mouse.move(box.x + 80, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 130, { steps: 5 });
    await page.mouse.up();
    expect((await page.evaluate(() => window.getSelection()?.toString() ?? '')).length).toBeGreaterThan(0);
  } finally {
    await app.close();
  }
});

test('the colour menu: 필기 색 with the eight colours and 굵기 with three sizes, 232 wide, the values in force checked; a row writes the setting and, with a mark selected, changes that mark in one undo step', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    expect(await setting(page, 'annotations.color')).toBeFalsy();
    await page.getByTestId('annot-color').click();
    const menu = page.getByTestId('annot-color-list');
    await expect(menu).toBeVisible();
    expect(Math.round((await menu.boundingBox())!.width)).toBe(232);
    await expect(menu.getByRole('menuitemradio')).toHaveCount(11);
    await expect(menu.getByRole('menuitemradio').filter({ hasText: /^(노랑|빨강|초록|파랑|보라|자홍|주황|회색)$/ })).toHaveCount(8);
    await expect(menu.getByRole('menuitemradio', { name: '노랑' })).toHaveAttribute('aria-checked', 'true');
    await expect(menu.getByRole('menuitemradio', { name: '보통' })).toHaveAttribute('aria-checked', 'true');
    await expect(menu.getByText(/^필기\s색$/)).toBeVisible();
    await expect(menu.getByText('굵기', { exact: true })).toBeVisible();
    // The dots are the tag colours; the previews are 1, 2 and 4 px.
    expect(await menu.locator('.swatch').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor).length)).toBe(8);
    expect(await menu.locator('.stroke-preview').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))).toEqual([1, 2, 4]);
    // The size rows' labels stand on the colour names' column, the previews are 32 wide, the button's dot is 12 (critique 3, 11).
    const labelX = (name: string) => menu.getByRole('menuitemradio', { name }).locator('.mi-label').evaluate((e) => e.getBoundingClientRect().left);
    expect(Math.abs((await labelX('보통')) - (await labelX('노랑')))).toBeLessThanOrEqual(1);
    expect(await menu.locator('.stroke-preview').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))).toEqual([32, 32, 32]);
    expect(await page.getByTestId('annot-color').locator('.swatch-dot').evaluate((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height])).toEqual([12, 12]);
    await t11shot(page, 'color-menu');
    await menu.getByRole('menuitemradio', { name: '파랑' }).click();
    await expect(menu).toHaveCount(0);
    await expect.poll(() => setting(page, 'annotations.color')).toBe(4);
    await expect(page.getByTestId('annot-color')).toHaveAccessibleName(/^필기\s색 · 파랑$/);
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '굵게' }).click();
    await expect.poll(() => setting(page, 'annotations.inkSize')).toBe(3);
    // With a mark selected a colour row changes that mark too, in one undo step; the same colour is no step.
    const [id] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const box = (await pageBox(page))!;
    const d = (await drawn(page))[0]!;
    await page.mouse.click(box.x + (d.box.left + d.box.right) / 2, box.y + (d.box.top + d.box.bottom) / 2);
    await expect.poll(async () => (await stateOf(page, itemId)).selected).toBe(id);
    const undoBefore = (await stateOf(page, itemId)).undo;
    const colorOfMark = () => page.evaluate(([item, mark]) => (window as unknown as AnnWin).__learnAnnotations!.getState().items[item!]!.records.get(mark!) as unknown as { color: number }, [itemId, id!] as const).then((r) => r.color);
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '자홍' }).click();
    await expect.poll(colorOfMark).toBe(6);
    expect((await stateOf(page, itemId)).undo).toBe(undoBefore + 1);
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '자홍' }).click();
    expect((await stateOf(page, itemId)).undo).toBe(undoBefore + 1);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(colorOfMark).toBe(1);
    expect(await setting(page, 'annotations.color'), 'an undo does not touch the setting').toBe(6);
  } finally {
    await app.close();
  }
});

test('the group is not drawn for a protected PDF (its toolbar is the password prompt) and is disabled, with its keys, for an item in the trash', async ({}, testInfo) => {
  const locked = await launch(testInfo.outputPath('library-locked'), testInfo.outputPath('userdata-locked'), { env: UNSET, colorScheme: null });
  try {
    await importPaths(locked.page, [path.join(FIXTURES, 'locked.pdf')]);
    await openItem(locked.page, 'locked');
    await expect(locked.page.getByTestId('pdf-password')).toBeVisible();
    await expect(tools(locked.page)).toHaveCount(0);
    await expect(locked.page.getByTestId('annot-folded')).toHaveCount(0);
    await locked.page.keyboard.press('h');
    await expect(locked.page.getByTestId('pdf-password')).toBeVisible();
  } finally {
    await locked.app.close();
  }
  const { app, page, itemId } = await open(testInfo);
  try {
    await toolBtn(page, 'pen').click();
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.getState().flushItem(id), itemId);
    await trashItems(page, [itemId]);
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    // The trashed item's reader shows its notice, not a toolbar: nothing to press, and the keys have no PDF to act on.
    await expect(tools(page)).toHaveCount(0);
    await page.keyboard.press('h');
    await expect(tools(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

const setWidth = async (app: ElectronApplication, width: number) => (await mainWindow(app)).evaluate((w, width) => w.setContentSize(width, 900), width);
const folded = (page: Page) => page.getByTestId('annot-folded');

test('a narrow reader folds the group into 필기 ▾: an icon button of 44 with the name 필기, no separator before 찾기, a menu of the six tools with their keys and the colour and the size as fly-outs; wide again it is the five buttons', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await expect(tools(page)).toBeVisible();
    await expect(folded(page)).toHaveCount(0);
    expect(await page.locator('.reader-toolbar [role="separator"]').count(), 'the rule before 찾기 and the one before the panel toggle').toBe(2);
    // 1024: the sidebar 240, the tutor 344 and a reader of 440.
    await setWidth(app, 1024);
    await expect(folded(page)).toBeVisible();
    await expect(tools(page)).toHaveCount(0);
    expect(Math.round((await folded(page).boundingBox())!.width)).toBe(44);
    await expect(folded(page)).toHaveAccessibleName('필기');
    expect(await page.locator('.reader-toolbar [role="separator"]').count(), 'no rule before 찾기 when folded').toBe(1);
    const bar = await page.getByTestId('reader-toolbar').evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(bar.scroll, 'the folded bar fits its reader').toBeLessThanOrEqual(bar.client);
    await t11shot(page, 'folded-w1024');
    await folded(page).click();
    const menu = page.getByTestId('annot-folded-list');
    await expect(menu).toBeVisible();
    const rows = menu.getByRole('menuitemradio');
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(5)).toHaveAttribute('aria-checked', 'true');
    expect(await rows.evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['하이라이트H', '밑줄U', '노트N', '펜P', '지우개E', '선택esc']);
    await expect(menu.getByRole('menuitem')).toHaveCount(2);
    await t11shot(page, 'folded-open-w1024');
    await rows.nth(3).click();
    expect(await toolOf(page, itemId)).toBe('pen');
    await expect(folded(page)).toHaveAttribute('data-on', '');
    // A tool on is the accent glyph and no fill; only the open menu takes the pressed fill (critique 2).
    await page.mouse.move(700, 700);
    await expect(menu).toHaveCount(0);
    const look = () => folded(page).evaluate((el) => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--accent-text)';
      document.body.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return { color: getComputedStyle(el).color, accent, fill: getComputedStyle(el).backgroundColor };
    });
    const on = await look();
    expect(on.color).toBe(on.accent);
    expect(on.fill).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    await t11shot(page, 'folded-pen-w1024');
    await folded(page).click();
    await expect(menu).toBeVisible();
    expect((await look()).fill, 'the open menu keeps the pressed fill').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    await expect(menu.getByRole('menuitemradio', { name: '펜' })).toHaveAttribute('aria-checked', 'true');
    // The same row again is a choice, not a toggle.
    await menu.getByRole('menuitemradio', { name: '펜' }).click();
    expect(await toolOf(page, itemId)).toBe('pen');
    // The fly-outs: the colour (eight, the one in force checked) and the size (three).
    await folded(page).click();
    await menu.getByRole('menuitem', { name: /^필기\s색$/ }).click();
    const colors = page.getByRole('menu', { name: /^필기\s색$/ });
    await expect(colors.getByRole('menuitemradio')).toHaveCount(8);
    await expect(colors.getByRole('menuitemradio', { name: '노랑' })).toHaveAttribute('aria-checked', 'true');
    await t11shot(page, 'folded-color-w1024');
    await colors.getByRole('menuitemradio', { name: '초록' }).click();
    await expect.poll(() => setting(page, 'annotations.color')).toBe(3);
    await folded(page).click();
    await menu.getByRole('menuitem', { name: '굵기' }).click();
    await expect(page.getByRole('menu', { name: '굵기' }).getByRole('menuitemradio')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The tooltip names the five tools with their keys.
    await page.mouse.move(700, 700);
    await hoverLikeUser(page, 'annot-folded');
    await expectTooltipText(page, /^필기— 하이라이트\sH\s· 밑줄\sU\s· 노트\sN\s· 펜\sP\s· 지우개\sE$/, 'annot-folded');
    // 960 folds the tutor: the reader is 720, under the bar's need with the chip's slot, so it stays folded; the menu opens there too.
    await setWidth(app, 960);
    await expect(folded(page)).toBeVisible();
    await folded(page).click();
    await expect(menu).toBeVisible();
    await t11shot(page, 'folded-open-w960');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(folded(page)).toBeFocused();
    await folded(page).evaluate((el) => (el as HTMLElement).blur());
    await page.mouse.move(700, 700);
    await t11shot(page, 'folded-w960');
    // 960 with the tutor shown on demand: the sidebar folds and the reader is 580, the count still shown (mockup folded-open-w960-open).
    await page.locator('.reader-toolbar [aria-controls="inspector"]').click();
    await expect.poll(async () => (await page.locator('.reader').first().boundingBox())!.width).toBeLessThan(640);
    await expect(page.getByTestId('pdf-page-count')).toBeVisible();
    await t11shot(page, 'folded-w960-tutor');
    await folded(page).click();
    await expect(menu).toBeVisible();
    await t11shot(page, 'folded-open-w960-tutor');
    await page.keyboard.press('Escape');
    // 15 pt at 1024, the tightest folded bar.
    await setWidth(app, 1024);
    const was = (await page.evaluate(() => document.documentElement.dataset['fontSize'])) ?? '14';
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    const tight = await page.getByTestId('reader-toolbar').evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(tight.scroll, 'the folded bar fits at 15 pt').toBeLessThanOrEqual(tight.client);
    await expect(menu).toHaveCount(0);
    await folded(page).evaluate((el) => (el as HTMLElement).blur());
    await page.mouse.move(700, 700);
    await t11shot(page, 'folded-w1024-15pt');
    await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize: Number(fontSize) as 12 | 13 | 14 | 15 }), was);
    // Wide again: the five buttons are back, the tool in force still the pen.
    await setWidth(app, 1440);
    await expect(tools(page)).toBeVisible();
    await expect(toolBtn(page, 'pen')).toHaveAttribute('aria-pressed', 'true');
    await expect(folded(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('while the document opens the group is disabled with its reason, and neither a press nor a key picks a tool', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { setPdf(p: { ready: boolean }): void } } }).__learnReader.getState().setPdf({ ready: false }));
    for (const id of TOOL_IDS) {
      await expect(toolBtn(page, id)).toHaveAttribute('aria-disabled', 'true');
      await expect(toolBtn(page, id)).toHaveAccessibleDescription('PDF를 여는 중입니다');
    }
    await expect(page.getByTestId('annot-color')).toHaveAttribute('aria-disabled', 'true');
    // Soft disabled: focusable, never acts.
    await toolBtn(page, 'pen').click({ force: true });
    await page.getByTestId('annot-color').click({ force: true });
    await expect(page.getByTestId('annot-color-list')).toHaveCount(0);
    expect(await toolOf(page, itemId)).toBe('select');
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('p');
    expect(await toolOf(page, itemId)).toBe('select');
    await hoverLikeUser(page, 'annot-tool-pen');
    await expectTooltipText(page, /^펜PDF를 여는 중입니다$/, 'annot-tool-pen');
    // Shot with the focus on the pen (the soft-disabled ring), not on the stage.
    await t11shot(page, 'tools-disabled', async () => { await page.getByTestId('pdf-stage').evaluate((el) => (el as HTMLElement).blur()); await toolBtn(page, 'pen').focus(); await hoverLikeUser(page, 'annot-tool-pen'); await expectTooltipText(page, /^펜/, 'annot-tool-pen'); });
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { setPdf(p: { ready: boolean }): void } } }).__learnReader.getState().setPdf({ ready: true }));
    await expect(toolBtn(page, 'pen')).not.toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('p');
    expect(await toolOf(page, itemId)).toBe('pen');
  } finally {
    await app.close();
  }
});


// ---- M9a Task 12 (spec 5.4, 5.5, 6.1, 6.6; R-D21, R-X24, R-X25): highlight and underline of a selection, the two native menus, ⌫, the keys on the stage ----

const T12_SHOTS = process.env['LEARN_T12_SHOTS'];
interface Made { id: string; type: string; color: number; pageIndex: number; exact: string; start: number; end: number }
/** The annotations the window's store holds for the item, in the order they were made. */
const madeOf = (page: Page, itemId: string): Promise<Made[]> =>
  page.evaluate(
    (id) =>
      [...((window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, { id: string; type: string; color: number; anchor: { pageIndex: number; text?: { quote: { exact: string }; position: { start: number; end: number } } } }> }> } } }).__learnAnnotations.getState().items[id]?.records.values() ?? [])].map((r) => ({
        id: r.id, type: r.type, color: r.color, pageIndex: r.anchor.pageIndex, exact: r.anchor.text?.quote.exact ?? '', start: r.anchor.text?.position.start ?? -1, end: r.anchor.text?.position.end ?? -1,
      })),
    itemId,
  );
const selectedString = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '');
const chipsOf = (page: Page) => page.getByTestId('passage-chip');
/** Selects page text from offset `from` to `to` as the reader's probe does, with no element focused. */
async function pick(page: Page, pageIndex: number, from: number, to: number): Promise<void> {
  await page.evaluate(async ([p, f, t]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(p!, f!, t!);
  }, [pageIndex, from, to] as const);
}
/** A drag over the first line's first words with the real mouse, from the left edge of the page's first span with text to the right edge of its second. */
async function dragWords(page: Page, line = 0): Promise<void> {
  const spans = page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span:not(.markedContent)').filter({ hasText: /\S{6}/ });
  const box = (await spans.nth(line).boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 4, 150), box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
}
/** The centre of the middle of a drawn annotation, in window coordinates. */
async function centreOf(page: Page, id: string): Promise<{ x: number; y: number }> {
  const d = (await drawn(page)).find((x) => x.id === id)!;
  const b = (await pageBox(page))!;
  // An underline's own box is its line, 0.7 pt under the text: a press on the text above it is what picks it.
  return { x: b.x + (d.box.left + d.box.right) / 2, y: b.y + (d.type === 'underline' ? d.box.top - 5 : (d.box.top + d.box.bottom) / 2) };
}
/** Screens for the design critique at 1440 × 900, light and dark; written only when LEARN_T12_SHOTS names a folder, never a check. */
async function t12shot(page: Page, name: string, before?: () => Promise<void>): Promise<void> {
  if (T12_SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await before?.();
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(T12_SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}
const labelsOf = (items: Array<{ label: string; type: string }>) => items.map((i) => (i.type === 'separator' ? '-' : i.label));
/**
 * The Mac's word under a context click, as Chromium 152 makes it, given to a press off the Mac (on a Mac the system's own does it). The
 * renderer's platform is darwin, and the word under a context click outside the selection is selected in the event's DEFAULT action
 * (Node::DefaultEventHandler → ContextMenuController::ShowContextMenu → SelectionController::UpdateSelectionForContextMenuEvent): after every
 * listener, and not at all when one prevented it. A listener at the end of the bubble does the same. Until Mac all 48703731432 the word was
 * emulated here before the listeners (on mousedown, or ahead of the page's own): the stage's menus passed here while the Mac gave 복사하기 alone.
 */
async function emulateMacContextWord(page: Page): Promise<void> {
  if (process.platform === 'darwin') return;
  await page.evaluate(() => {
    document.documentElement.dataset['platform'] = 'darwin';
    addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      const live = getSelection()!;
      if (live.rangeCount > 0 && !live.isCollapsed && [...live.getRangeAt(0).getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return;
      const at = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (!at || !(at.startContainer instanceof Text) || !at.startContainer.parentElement?.closest('.textLayer')) return;
      live.removeAllRanges();
      live.addRange(at);
      live.modify('move', 'backward', 'word');
      live.modify('extend', 'forward', 'word');
    });
  });
}

test('H and U over selected text mark it once in the colour in force and leave the tool; with nothing selected they are the tool\'s key; one ⌘Z takes the mark back (N13)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const a = await spanOf(page, 0, [2, 5]);
    const text = await page.evaluate(() => window.__learnPdf!.pageText(0));
    await pick(page, 0, a.from, a.to);
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    const [hl] = await madeOf(page, itemId);
    expect(hl).toMatchObject({ type: 'highlight', color: 1, pageIndex: 0, start: a.from, end: a.to });
    expect(hl!.exact).toBe(text.slice(a.from, a.to));
    expect(await toolOf(page, itemId), 'the tool stays').toBe('select');
    expect(await selectedString(page), 'the selection is let go').toBe('');
    // U, on another selection, in the colour in force.
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name: '파랑' }).click();
    await expect(page.getByTestId('annot-color-list')).toHaveCount(0);
    const b = await spanOf(page, 0, [20, 23]);
    await pick(page, 0, b.from, b.to);
    await page.keyboard.press('u');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    expect((await madeOf(page, itemId))[1]).toMatchObject({ type: 'underline', color: 4, start: b.from, end: b.to });
    expect(await toolOf(page, itemId)).toBe('select');
    // One undo step each.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(0);
    // With nothing selected the keys are the tools'.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('h');
    expect(await toolOf(page, itemId)).toBe('highlight');
    await page.keyboard.press('u');
    expect(await toolOf(page, itemId)).toBe('underline');
    expect(await madeOf(page, itemId)).toEqual([]);
  } finally {
    await app.close();
  }
});

test('under the highlight and the underline tool, the release of a drag makes the mark and lets the selection go, and neither the tutor\'s basket nor the translation pop-up sees it; under the select tool the same drag attaches (R-X25)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await toolBtn(page, 'highlight').click();
    await dragWords(page);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    expect((await madeOf(page, itemId))[0]).toMatchObject({ type: 'highlight', color: 1, pageIndex: 0 });
    expect((await madeOf(page, itemId))[0]!.exact.length).toBeGreaterThan(3);
    expect(await selectedString(page)).toBe('');
    await page.waitForTimeout(600); // past the 300 ms a keyboard selection is read after: nothing was taken meanwhile
    await expect(chipsOf(page)).toHaveCount(0);
    await expect(page.locator('.sel-popup')).toHaveCount(0);
    await toolBtn(page, 'underline').click();
    await dragWords(page, 1);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    expect((await madeOf(page, itemId))[1]).toMatchObject({ type: 'underline' });
    await page.waitForTimeout(600);
    await expect(chipsOf(page)).toHaveCount(0);
    // The control: the select tool's drag attaches the passage, as it did before the tools.
    await toolBtn(page, 'underline').click();
    expect(await toolOf(page, itemId)).toBe('select');
    await dragWords(page, 2);
    await expect(chipsOf(page)).toHaveCount(1);
    expect(await madeOf(page, itemId)).toHaveLength(2);
    // H over that selection marks it and the passage stays in the basket.
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(3);
    await expect(chipsOf(page)).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('a selection over two pages becomes one annotation per page under one undo step; ⌘Z takes both, ⇧⌘Z gives both back', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    // Why a page gave no part, if one does (selectionSpans says it): Mac midpoint 48174279360 made one annotation here, cause unknown.
    const dropped: string[] = [];
    page.on('console', (m) => {
      if (m.text().startsWith('[annotations] selection parts dropped')) dropped.push(m.text());
    });
    await setPdfZoom(page, 0.4);
    // Both pages drawn at the new zoom with every item's span in their layers, and the stage still (the first poll of a span count passed
    // 4 ms after the zoom on the Mac, which waited for nothing).
    await quiet(page);
    await expect.poll(() => page.evaluate(() => Promise.all([0, 1].map((i) => window.__learnPdf!.pageSettled(i))))).toEqual([true, true]);
    await page.evaluate(() => {
      const spans = (n: number) => [...document.querySelectorAll<HTMLElement>(`.pdfViewer .page[data-page-number="${n}"] .textLayer span:not(.markedContent)`)].filter((s) => (s.textContent ?? '').trim().length > 3);
      const a = spans(1)[spans(1).length - 2]!.firstChild!;
      const b = spans(2)[1]!.firstChild!;
      const range = document.createRange();
      range.setStart(a, 1);
      range.setEnd(b, 6);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await page.keyboard.press('u');
    await expect.poll(async () => (await madeOf(page, itemId)).length, { message: `one annotation per page; parts dropped: ${JSON.stringify(dropped)}` }).toBe(2);
    const [one, two] = await madeOf(page, itemId);
    expect([one!.pageIndex, two!.pageIndex]).toEqual([0, 1]);
    expect(one!.type).toBe('underline');
    expect(one!.exact.length).toBeGreaterThan(0);
    expect(two!.exact.length).toBeGreaterThan(0);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 1 });
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(0);
    await runMenuCommand(app, 'edit.redo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
  } finally {
    await app.close();
  }
});

test('the selection menu: right-clicking selected text shows 하이라이트 ▸ with the eight colours, 밑줄 and 복사하기 — not the page edit menu — and a row marks the selection', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await stubContextMenu(app, ['하이라이트', '초록']);
    const w = await spanOf(page, 0, [2, 5]);
    await pick(page, 0, w.from, w.to);
    const at = await page.evaluate(() => {
      const r = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [menu] = await recordedPopups(app);
    expect(labelsOf(menu!)).toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    expect(menu![0]!.submenu!.map((r) => r.label)).toEqual(['노랑', '빨강', '초록', '파랑', '보라', '자홍', '주황', '회색']);
    expect(menu!.every((i) => i.type === 'separator' || i.enabled)).toBe(true);
    expect(menu!.at(-1), '복사하기 shows its key').toMatchObject({ label: '복사하기', accelerator: expect.stringMatching(/^(CmdOrCtrl|CommandOrControl|Ctrl|Cmd)\+C$/i) });
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    expect((await madeOf(page, itemId))[0]).toMatchObject({ type: 'highlight', color: 3, start: w.from, end: w.to });
    expect(await selectedString(page)).toBe('');
    // 밑줄 takes the colour in force.
    await stubContextMenu(app, '밑줄');
    const v = await spanOf(page, 0, [20, 23]);
    await pick(page, 0, v.from, v.to);
    const at2 = await page.evaluate(() => {
      const r = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(at2.x, at2.y, { button: 'right' });
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    expect((await madeOf(page, itemId))[1]).toMatchObject({ type: 'underline', color: 1, start: v.from, end: v.to });
    // With no selection the right button is the page's (no menu of ours): pressed in the page's margin, where there is no word to take. Over a
    // word macOS selects that word first (Blink's Mac editing behaviour; Mac midpoint 48174279360 pressed on one): the test below.
    const b = (await pageBox(page))!;
    await page.mouse.click(b.x + 6, at2.y + 200, { button: 'right' });
    await page.waitForTimeout(300);
    const popups = await recordedPopups(app);
    expect(popups.length, `no second menu of ours (the record began with 밑줄): ${JSON.stringify(popups.slice(1).map((m) => labelsOf(m)))}`).toBe(1);
  } finally {
    await app.close();
  }
});

test('a right-click on a word nothing selects: the press takes that word (macOS; emulated elsewhere) and the selection menu is for it — 밑줄 underlines that word (PdfDocumentView: "the Mac\'s word"); a word outside the selection that stands is taken in its place', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await stubContextMenu(app, '밑줄');
    await emulateMacContextWord(page);
    const w = await spanOf(page, 0, [20, 20]);
    await pick(page, 0, w.from, w.to);
    const at = await page.evaluate(() => {
      const r = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.evaluate(() => window.getSelection()!.removeAllRanges());
    expect(await selectedString(page)).toBe('');
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [menu] = await recordedPopups(app);
    expect(labelsOf(menu!), 'the selection menu, not the page\'s 복사하기 alone').toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    const [made] = await madeOf(page, itemId);
    expect(made).toMatchObject({ type: 'underline' });
    expect(made!.end - made!.start, 'one word').toBeGreaterThan(0);
    expect(made!.start).toBeLessThanOrEqual(w.from);
    expect(made!.end).toBeGreaterThanOrEqual(w.from + 1);
    // A selection that stands elsewhere is not the press's: the Mac takes the word under the press in its place, and the menu is for that word.
    const v = await spanOf(page, 0, [30, 30]);
    await pick(page, 0, v.from, v.to);
    const at2 = await page.evaluate(() => {
      const r = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const s = await spanOf(page, 0, [2, 5]);
    await pick(page, 0, s.from, s.to);
    expect(await selectedString(page)).not.toBe('');
    await page.mouse.click(at2.x, at2.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(2);
    expect(labelsOf((await recordedPopups(app))[1]!), 'the selection menu for the word under the press').toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    const other = (await madeOf(page, itemId)).find((m) => m.id !== made!.id)!;
    expect(other).toMatchObject({ type: 'underline' });
    expect(other.start, 'the word under the press, not the selection that stood').toBeLessThanOrEqual(v.from);
    expect(other.end).toBeGreaterThanOrEqual(v.from + 1);
    expect(other.start).toBeGreaterThanOrEqual(s.to);
  } finally {
    await app.close();
  }
});

test('the annotation menu: right-clicking a mark selects it and shows 색 ▸ with its colour on and 필기 삭제 ⌫; a colour row recolours it in one undo step, 필기 삭제 deletes it, ⌘Z brings it back', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 2, words: [0, 3] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await stubContextMenu(app, ['색', '파랑']);
    const at = await centreOf(page, hl!);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [menu] = await recordedPopups(app);
    expect(labelsOf(menu!)).toEqual(['색', '노트 편집', '-', '필기 삭제']);
    expect(menu![0]!.submenu!.filter((r) => r.checked).map((r) => r.label), 'its own colour is on').toEqual(['빨강']);
    expect(menu![0]!.submenu!.every((r) => r.type === 'radio')).toBe(true);
    expect((await stateOf(page, itemId)).selected, 'the right-click selected it').toBe(hl);
    await expect.poll(async () => (await madeOf(page, itemId))[0]!.color).toBe(4);
    await expect.poll(() => setting(page, 'annotations.color'), 'the next annotation follows the colour just picked (the button shows it)').toBe(4);
    await expect(page.getByTestId('annot-color')).toHaveAccessibleName(/파랑/);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 2 }); // the planted one and the recolour: one step each
    expect(await toolOf(page, itemId)).toBe('select');
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId))[0]!.color).toBe(2);
    // 필기 삭제.
    await stubContextMenu(app, '필기 삭제');
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(0);
    expect((await stateOf(page, itemId)).selected).toBeNull();
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
  } finally {
    await app.close();
  }
});

test('⌫ and Delete delete the selected mark in one undo step with no sheet and no toast; the focused tab and the tag chips keep their own keys', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [a, b] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }, { type: 'underline', color: 3, words: [12, 15] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(2);
    const select = async (id: string) => {
      const at = await centreOf(page, id);
      await page.mouse.click(at.x, at.y);
      await expect.poll(async () => (await stateOf(page, itemId)).selected).toBe(id);
    };
    await select(a!);
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await madeOf(page, itemId)).map((m) => m.id)).toEqual([b]);
    expect((await stateOf(page, itemId)).selected).toBeNull();
    await expect(page.getByTestId('toast')).toHaveCount(0);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    await select(b!);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await madeOf(page, itemId)).map((m) => m.id)).toEqual([a]);
    // Nothing selected: ⌫ does nothing. A text field keeps its own ⌫.
    await page.keyboard.press('Backspace');
    expect(await madeOf(page, itemId)).toHaveLength(1);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    await select(a!);
    await page.getByTestId('pdf-page-field').focus();
    await page.keyboard.press('Backspace');
    expect(await madeOf(page, itemId), 'the page field edits its own text').toHaveLength(2);
    // The shown tab, focused with the mark still selected, closes on ⌫ and the mark is not deleted.
    await readerTab(page, itemId).focus();
    await page.keyboard.press('Backspace');
    await expect(readerTab(page, itemId)).toHaveCount(0);
    // The tab's close sends what waited and lets go of the item's store (spec 7.1, 7.8), so the library says what was kept.
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).length, 'the tab took the key, the mark was kept').toBe(2);
  } finally {
    await app.close();
  }
});

test('the keyboard picks text on the stage (R-D21): F6 to the page field, Tab to the stage, ↩ the line at the centre, ⇧→ ⇧→ two words more, ⇧↓ ⇧↑ ⇧←, H highlights exactly that range, esc lets go', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    // At 150 % the centre of the stage is a line with text after it. The probe reads anchors of a page it has read the text of through selectText: one selection and let go of, before the keys.
    await setPdfZoom(page, 1.5);
    await pick(page, 0, 0, 1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    // F6 goes round the panes (the sidebar first); the content pane's first stop is the page field.
    for (let i = 0; i < 4 && !(await page.getByTestId('pdf-page-field').evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('F6');
    await expect(page.getByTestId('pdf-page-field')).toBeFocused();
    for (let i = 0; i < 40 && !(await page.getByTestId('pdf-stage').evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(page.getByTestId('pdf-stage')).toBeFocused();
    const range = () => page.evaluate(() => window.__learnPdf!.anchorOfSelection() as { text: { position: { start: number; end: number } } } | null);
    // Where the stage stands for the first ↩: the arrows keep the pick's moving end in view and scroll it (⇧→ across, at 150 %), and the
    // second ↩ takes the line at the centre of what is then in view, so it is given the same view back (a 684-high window took another line).
    const view = await page.evaluate(() => { const s = document.querySelector('.pdf-scroll')!; return { top: s.scrollTop, left: s.scrollLeft }; });
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await range())?.text.position.end ?? -1).toBeGreaterThan(0);
    const line = (await range())!.text.position;
    await expect(page.getByTestId('pdf-said'), 'a screen reader is told the line was picked').toHaveText(/줄을 골랐습니다/);
    await expect(page.getByTestId('pdf-said')).toHaveAttribute('aria-live', 'polite');
    await expect(page.getByTestId('pdf-stage'), 'the second ↩ is named').toHaveAttribute('aria-description', /다시 ↩ 긋기/);
    const text = await page.evaluate(() => window.__learnPdf!.pageText(0));
    expect(text.slice(line.start, line.end).trim().length, 'a line of the page').toBeGreaterThan(10);
    expect(text.slice(line.start, line.end), 'one line only').not.toContain('\n');
    // Two words more by the arrows: the range ends where the second word after the line ends.
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    const word = /\s*\S+/y;
    let end = line.end;
    for (let i = 0; i < 2; i++) {
      word.lastIndex = end;
      end += word.exec(text)![0].length;
    }
    await expect.poll(async () => (await range())?.text.position.end).toBe(end);
    expect((await range())!.text.position.start).toBe(line.start);
    // A line more by ⇧↓ and one back by ⇧↑.
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => (await range())!.text.position.end).toBeGreaterThan(end);
    await page.keyboard.press('Shift+ArrowUp');
    await expect.poll(async () => (await range())!.text.position.end).toBeLessThanOrEqual(end + 120);
    // ⇧← takes a word back off.
    const longer = (await range())!.text.position.end;
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(async () => (await range())!.text.position.end).toBeLessThan(longer);
    // Start over with ↩ and the two arrows for the check. A pick read for 300 ms has its translation pop-up up, which takes the first esc
    // (the stage's order: the pop-up, then the pick); the pop-up is waited for, so the two escs are always the pop-up's and the pick's.
    await expect(page.locator('.sel-popup')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sel-popup')).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await selectedString(page), 'esc lets go').toBe('');
    await page.evaluate((v) => { const s = document.querySelector('.pdf-scroll')!; s.scrollTop = v.top; s.scrollLeft = v.left; }, view);
    await quiet(page);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await range())?.text.position.end).toBe(line.end);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await range())?.text.position.end).toBe(end);
    // H marks exactly that range and the pick is let go.
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    expect((await madeOf(page, itemId))[0]).toMatchObject({ type: 'highlight', pageIndex: 0, start: line.start, end });
    await expect(page.getByTestId('pdf-said'), 'and that the mark was made').toHaveText(/하이라이트했습니다/);
    expect(await selectedString(page)).toBe('');
    expect(await toolOf(page, itemId)).toBe('select');
    // Without a pick the arrows with ⇧ do nothing and the plain arrows still turn the page.
    await page.keyboard.press('Shift+ArrowRight');
    expect(await selectedString(page)).toBe('');
  } finally {
    await app.close();
  }
});

test('while region mode is on its crosshair is the cursor at a word, whatever annotation tool is on (carry-over 13)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const cursorAtWord = () => page.evaluate(() => {
      const span = [...document.querySelectorAll<HTMLElement>('.pdfViewer .textLayer span')].find((s) => (s.textContent ?? '').trim().length > 3)!;
      const r = span.getBoundingClientRect();
      return getComputedStyle(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!).cursor;
    });
    await page.getByTestId('pdf-stage').focus();
    await toolBtn(page, 'highlight').click();
    expect(await cursorAtWord(), 'the control: without region mode the tool\'s own').toBe('text');
    await runMenuAccelerator(app, 'tutor.attachRegion');
    await expect(page.locator('.pdf-stage.is-region')).toHaveCount(1);
    expect(await cursorAtWord(), 'highlight').toBe('crosshair');
    for (const id of ['underline', 'eraser'] as const) {
      await toolBtn(page, id).click();
      await expect(page.getByTestId('pdf-stage')).toHaveAttribute('data-annot-tool', id);
      expect(await cursorAtWord(), id).toBe('crosshair');
    }
  } finally {
    await app.close();
  }
});

test('a keyboard pick goes to the tutor\'s basket after 300 ms like a pointer\'s, H over it marks it and the passage stays; a keyboard pick under no tool stays after a second ↩', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Enter');
    await expect(chipsOf(page)).toHaveCount(1);
    // A second ↩ with no tool on keeps the pick as it is.
    const picked = await selectedString(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    expect(await selectedString(page)).toBe(picked);
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    await expect(chipsOf(page)).toHaveCount(1);
    expect(await selectedString(page)).toBe('');
  } finally {
    await app.close();
  }
});

/**
 * The last tooltip as it stands. Its words are measured a frame after it is drawn, and a tooltip whose words wrapped then hugs them with the wrapping
 * kind's padding (ui/Tooltip.tsx): read 3 ms after its words showed, CI 48694231272 caught the first frame at 15 pt — two lines in the 280 box, 2 px.
 * Two reads a settle apart (a round trip to main and three frames) agree.
 */
async function standingTip(page: Page): Promise<void> {
  const look = () => page.locator('.tooltip').last().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return `${r.width}x${r.height} ${getComputedStyle(el).padding} ${el.hasAttribute('data-wrapped')}`;
  });
  let last = '';
  await expect.poll(async () => {
    const now = await look();
    const same = now === last;
    last = now;
    if (!same) await settled(page);
    return same;
  }, { message: 'the tooltip stands' }).toBe(true);
}

test('the 필기 ▾ tooltip stays inside its 280 px box at 14 and 15 pt, its words wrapped on two lines when they do not fit on one (carry-over 12)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo);
  try {
    await setWidth(app, 1024);
    await expect(folded(page)).toBeVisible();
    const sizes: Record<string, { width: number; scroll: number; client: number; lines: number }> = {};
    for (const size of [14, 15] as const) {
      await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), size);
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(size));
      await page.mouse.move(700, 700);
      await hoverLikeUser(page, 'annot-folded');
      await expectTooltipText(page, /^필기— 하이라이트\sH\s· 밑줄\sU\s· 노트\sN\s· 펜\sP\s· 지우개\sE$/, 'annot-folded');
      await standingTip(page);
      sizes[size] = await page.locator('.tooltip').last().evaluate((el) => {
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 1;
        const r = el.getBoundingClientRect();
        // A tooltip is as wide as its words (flex, no wrap) or as the box allows: compare the content, not the box.
        return { width: r.width, scroll: el.scrollWidth, client: el.clientWidth, lines: Math.round((r.height - 2 * parseFloat(getComputedStyle(el).paddingTop)) / lineHeight) };
      });
      expect(sizes[size]!.width, `${size} pt: the box`).toBeLessThanOrEqual(280.5);
      expect(sizes[size]!.scroll, `${size} pt: nothing runs past the box`).toBeLessThanOrEqual(sizes[size]!.client + 1);
      expect(sizes[size]!.lines, `${size} pt: one line or two balanced ones`).toBeLessThanOrEqual(2);
      // The box hugs its words: the gap between the widest line's end and the box's inner right edge is the padding, not a hole (critique 5).
      const gap = await page.locator('.tooltip').last().evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const right = Math.max(...[...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => r.right));
        const box = el.getBoundingClientRect();
        return { right: box.right - parseFloat(getComputedStyle(el).paddingRight) - right, pad: getComputedStyle(el).paddingTop };
      });
      expect(gap.right, `${size} pt: the box's right gap`).toBeLessThanOrEqual(12);
      if (sizes[size]!.lines === 2) expect(gap.pad, `${size} pt: the wrapping kind's padding`).toBe('4px');
      if (T12_SHOTS !== undefined && size === 15) await t12shot(page, 'tooltip-folded-15pt');
    }
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 14 }));
  } finally {
    await app.close();
  }
});

test('the palette offers 필기 삭제 only while a mark is selected, and it deletes that mark in one undo step', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await runMenuCommand(app, 'app.palette');
    await page.getByTestId('palette-input').fill('필기 삭제');
    await expect(page.getByTestId('palette-input')).toHaveValue('필기 삭제');
    await page.waitForTimeout(300); // the list is filtered by now
    await expect(page.locator('[data-testid="palette-item"][data-command-id="annotation.delete"]'), 'nothing selected: not listed').toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTestId('pdf-stage').focus();
    const at = await centreOf(page, hl!);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await stateOf(page, itemId)).selected).toBe(hl);
    await runPalette(page, app, '필기 삭제', 'annotation.delete');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(0);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
  } finally {
    await app.close();
  }
});

/**
 * A native menu is drawn by the system and a screenshot of the page does not hold it: the shot lays the rows the stubbed popup recorded (the menu main built) over the
 * page in the system menu's shape, a colour list opened beside it. A stand-in for the critique only; the rows are the real ones.
 */
async function standIn(page: Page, at: { x: number; y: number }, rows: Array<{ label: string; type: string; checked: boolean; enabled: boolean; accelerator?: string | null; submenu?: Array<{ label: string; checked: boolean }> }>, open?: string): Promise<void> {
  await page.evaluate(([at, rows, open]) => {
    document.getElementById('menu-stand-in')?.remove();
    const colours = ['#fcd34d', '#f87171', '#4ade80', '#38bdf8', '#a78bfa', '#e879f9', '#fb923c', '#9ca3af'];
    const box = (x: number, y: number) => {
      const el = document.createElement('div');
      el.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:99999;min-width:190px;padding:5px;border-radius:8px;background:var(--bg-raised);box-shadow:var(--shadow-e2);border:1px solid var(--border-subtle);font:13px/1.4 var(--font-ui, sans-serif);color:var(--text-primary)`;
      return el;
    };
    const root = box(at.x + 2, at.y + 2);
    root.id = 'menu-stand-in';
    let subAt = 0;
    for (const r of rows) {
      const row = document.createElement('div');
      if (r.type === 'separator') {
        row.style.cssText = 'height:1px;margin:5px 6px;background:var(--border-subtle)';
        root.append(row);
        continue;
      }
      row.style.cssText = `display:flex;justify-content:space-between;gap:24px;padding:5px 10px;border-radius:5px;${r.label === open ? 'background:var(--accent);color:var(--on-accent, #fff)' : ''}`;
      row.textContent = r.label;
      if (r.submenu) row.append(Object.assign(document.createElement('span'), { textContent: '›' }));
      if (r.accelerator) row.append(Object.assign(document.createElement('span'), { textContent: r.accelerator.replace('CmdOrCtrl+', 'Ctrl+').replace('Backspace', '⌫').replace('CommandOrControl+', 'Ctrl+'), style: 'opacity:.6' }));
      root.append(row);
      if (r.label === open) subAt = root.children.length - 1;
    }
    document.body.append(root);
    const sub = rows.find((r) => r.label === open)?.submenu;
    if (sub) {
      const rb = root.getBoundingClientRect();
      const list = box(rb.right + 2, rb.top);
      list.id = 'menu-stand-in-sub';
      sub.forEach((c, i) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:5px 10px;border-radius:5px';
        row.innerHTML = `<span style="width:12px;text-align:center">${c.checked ? '✓' : ''}</span><i style="width:12px;height:12px;border-radius:50%;background:${colours[i]}"></i><span>${c.label}</span>`;
        list.append(row);
      });
      document.body.append(list);
      void subAt;
    }
  }, [at, rows, open ?? ''] as const);
}
const dropStandIn = (page: Page) => page.evaluate(() => document.querySelectorAll('#menu-stand-in, #menu-stand-in-sub').forEach((e) => e.remove()));

test('screens for the design critique (T12): the selection menu with the tutor\'s attach, the annotation menu, a recolour, ⌫ and its undo, a highlight beside an attached span', async ({}, testInfo) => {
  test.skip(T12_SHOTS === undefined, 'written only for the critique (LEARN_T12_SHOTS)');
  const { app, page, itemId, revisionId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // 1. Text is selected: the tutor holds it as a passage (T1b's attach) and the selection menu is over it.
    const w = await spanOf(page, 0, [3, 9]);
    await pick(page, 0, w.from, w.to);
    await expect(chipsOf(page)).toHaveCount(1);
    await stubContextMenu(app, null);
    const r = await page.evaluate(() => { const b = window.getSelection()!.getRangeAt(0).getClientRects()[0]!; return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await page.mouse.click(r.x, r.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [menu] = await recordedPopups(app);
    await page.waitForTimeout(400);
    await t12shot(page, 'selection-menu', () => standIn(page, { x: r.x, y: r.y }, menu!, '하이라이트'));
    await dropStandIn(page);
    await t12shot(page, 'selection-attached');
    // 2. A highlight made of it by the menu; beside it, the attached passage stays.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    const words = await spanOf(page, 0, [12, 15]);
    await page.keyboard.press('Shift'); // a key after the right-click: the next selection is the user's again (a primary press does the same)
    await pick(page, 0, words.from, words.to);
    await expect(chipsOf(page)).toHaveCount(2);
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    await page.mouse.move(1439, 899);
    await t12shot(page, 'highlight-inside-attached');
    // 3. The annotation menu on the highlight, then a recolour, then ⌫ and the undo.
    const [mark] = await madeOf(page, itemId);
    await stubContextMenu(app, null);
    const at = await centreOf(page, mark!.id);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [amenu] = await recordedPopups(app);
    await page.waitForTimeout(400);
    await t12shot(page, 'annotation-menu', () => standIn(page, at, amenu!, '색'));
    await dropStandIn(page);
    await stubContextMenu(app, ['색', '보라']);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await madeOf(page, itemId))[0]!.color).toBe(5);
    await page.mouse.move(1439, 899);
    await t12shot(page, 'recoloured');
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(0);
    await page.mouse.move(1439, 899);
    await t12shot(page, 'deleted');
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    await page.mouse.move(1439, 899);
    await t12shot(page, 'delete-undone');
    void revisionId;
  } finally {
    await app.close();
  }
});

test('under the highlight tool a keyboard pick is held, not timed: ↩ and a pause make no mark, ⇧→ after a pause still extends it, a second ↩ marks exactly that pick, and esc cancels one', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await setPdfZoom(page, 1.5);
    await pick(page, 0, 0, 1);
    await expect(chipsOf(page)).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('h');
    expect(await toolOf(page, itemId)).toBe('highlight');
    const range = () => page.evaluate(() => window.__learnPdf!.anchorOfSelection() as { text: { position: { start: number; end: number } } } | null);
    // Where the stage stands for the first ↩: the arrows keep the pick's moving end in view and scroll it (⇧→ across, at 150 %), and the
    // second ↩ takes the line at the centre of what is then in view, so it is given the same view back (a 684-high window took another line).
    const view = await page.evaluate(() => { const s = document.querySelector('.pdf-scroll')!; return { top: s.scrollTop, left: s.scrollLeft }; });
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await range())?.text.position.end ?? -1).toBeGreaterThan(0);
    const line = (await range())!.text.position;
    await page.waitForTimeout(700); // twice the 300 ms of a pointer's selection
    expect(await madeOf(page, itemId), 'no mark from the timer').toEqual([]);
    expect((await range())!.text.position, 'the pick is still there').toEqual(line);
    const text = await page.evaluate(() => window.__learnPdf!.pageText(0));
    const word = /\s*\S+/y;
    let end = line.end;
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Shift+ArrowRight');
      await page.waitForTimeout(500);
      word.lastIndex = end;
      end += word.exec(text)![0].length;
      await expect.poll(async () => (await range())?.text.position.end).toBe(end);
    }
    await page.waitForTimeout(700);
    expect(await madeOf(page, itemId)).toEqual([]);
    await expect(chipsOf(page), 'the tool\'s pick never enters the basket').toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    expect((await madeOf(page, itemId))[0]).toMatchObject({ type: 'highlight', start: line.start, end });
    expect(await selectedString(page)).toBe('');
    // A new pick, then esc: nothing is made.
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await selectedString(page)).length).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    expect(await selectedString(page)).toBe('');
    await page.waitForTimeout(700);
    expect(await madeOf(page, itemId)).toHaveLength(1);
    expect(await toolOf(page, itemId), 'esc let go of the pick only').toBe('highlight');
    await expect(chipsOf(page)).toHaveCount(1);
  } finally {
    await app.close();
  }
});

/** The Mac selects the word under a right-click as the press's default action — after pointerdown, before contextmenu. This does the same on mousedown, which follows pointerdown. */

test('a right-click that the system turns into a selected word (the Mac) still opens the annotation menu over a mark, the word reaches neither a mark nor the basket, and a plain word gets the selection menu; the mark is reachable under every tool', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 2, words: [0, 3] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await emulateMacContextWord(page);
    await stubContextMenu(app, null);
    const at = await centreOf(page, hl!);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect(labelsOf((await recordedPopups(app))[0]!), 'the annotation menu, not the word\'s').toEqual(['색', '노트 편집', '-', '필기 삭제']);
    expect((await stateOf(page, itemId)).selected).toBe(hl);
    expect(await selectedString(page), 'the word the system selected is let go').toBe('');
    await page.waitForTimeout(700); // past the 300 ms a read waits
    expect(await madeOf(page, itemId)).toHaveLength(1);
    await expect(chipsOf(page)).toHaveCount(0);
    await expect(page.locator('.sel-popup')).toHaveCount(0);
    // Under the highlight tool the same right-click: the menu, and no mark of the word.
    await toolBtn(page, 'highlight').click();
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(2);
    expect(labelsOf((await recordedPopups(app))[1]!)).toEqual(['색', '노트 편집', '-', '필기 삭제']);
    await page.waitForTimeout(700);
    expect(await madeOf(page, itemId)).toHaveLength(1);
    await toolBtn(page, 'pen').click();
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(3);
    expect(labelsOf((await recordedPopups(app))[2]!), 'under the pen too').toEqual(['색', '노트 편집', '-', '필기 삭제']);
    await toolBtn(page, 'pen').click();
    expect(await toolOf(page, itemId)).toBe('select');
    // A plain word: the system's selection of it gets the selection menu, and the basket does not take it.
    const plain = await page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span:not(.markedContent)').filter({ hasText: /\S{6}/ }).nth(3).boundingBox();
    await page.mouse.click(plain!.x + 20, plain!.y + plain!.height / 2, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(4);
    expect(labelsOf((await recordedPopups(app))[3]!)).toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    await page.waitForTimeout(700);
    await expect(chipsOf(page), 'a right-click selection is not read for the basket').toHaveCount(0);
    await expect(page.locator('.sel-popup')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('with other text selected on the page, a right-click on a mark opens the annotation menu, not the selection menu; a right-click inside the selection opens the selection menu', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 2, words: [0, 3] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const w = await spanOf(page, 0, [40, 44]);
    await pick(page, 0, w.from, w.to);
    await stubContextMenu(app, null);
    const at = await centreOf(page, hl!);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect(labelsOf((await recordedPopups(app))[0]!)).toEqual(['색', '노트 편집', '-', '필기 삭제']);
    // Inside a selection: the selection menu.
    await pick(page, 0, w.from, w.to);
    const r = await page.evaluate(() => { const b = window.getSelection()!.getRangeAt(0).getClientRects()[0]!; return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await page.mouse.click(r.x, r.y, { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(2);
    expect(labelsOf((await recordedPopups(app))[1]!)).toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
  } finally {
    await app.close();
  }
});

test('⇧↓ carries the pick\'s moving end down a long page and the stage follows it: after twenty-five presses the end is inside the scroller and the scroller moved (critique 4)', async ({}, testInfo) => {
  const { app, page } = await open(testInfo);
  try {
    await setPdfZoom(page, 1.5);
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { jumpToPage(n: number): void } } } }).__learnReader.getState().handle.jumpToPage(4));
    await expect.poll(() => page.evaluate(() => document.querySelector('.pdfViewer .page[data-page-number="4"] .textLayer span') !== null)).toBe(true);
    const scroller = page.locator('.pdf-scroll').first();
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => selectedString(page).then((s) => s.length)).toBeGreaterThan(10);
    const top = await scroller.evaluate((el) => el.scrollTop);
    for (let i = 0; i < 25; i++) await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => (await scroller.evaluate((el) => el.scrollTop)) - top).toBeGreaterThan(50);
    await page.waitForTimeout(300);
    const where = await page.evaluate(() => {
      const sel = window.getSelection()!;
      const r = document.createRange();
      r.setStart(sel.focusNode!, Math.max(0, sel.focusOffset - 1));
      r.setEnd(sel.focusNode!, sel.focusOffset);
      const b = r.getBoundingClientRect();
      const v = document.querySelector('.pdf-scroll')!.getBoundingClientRect();
      return { top: b.top - v.top, bottom: v.bottom - b.bottom };
    });
    expect(where.top, 'the end is not above the scroller').toBeGreaterThanOrEqual(0);
    expect(where.bottom, 'the end is not below it').toBeGreaterThanOrEqual(0);
  } finally {
    await app.close();
  }
});

test('screens for the design critique (T12, round 1): a highlight of the tool beside an attached span, and the keyboard pick', async ({}, testInfo) => {
  test.skip(T12_SHOTS === undefined, 'written only for the critique (LEARN_T12_SHOTS)');
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // A plain highlight (made by the tool's drag, so it is not attached) beside a span that is.
    const w = await spanOf(page, 0, [3, 9]);
    await pick(page, 0, w.from, w.to);
    await expect(chipsOf(page)).toHaveCount(1);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await toolBtn(page, 'highlight').click();
    await dragWords(page, 1);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    await page.waitForTimeout(500);
    await expect(chipsOf(page)).toHaveCount(1);
    await toolBtn(page, 'highlight').click();
    await page.mouse.move(1439, 899);
    await t12shot(page, 'highlight-beside-attached');
    // The keyboard pick on the 150 % page: ↩, then three more keys, then the same under the highlight tool.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await setPdfZoom(page, 1.5);
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await selectedString(page)).length).toBeGreaterThan(10);
    await page.waitForTimeout(500);
    await t12shot(page, 'keyboard-pick');
    for (const key of ['Shift+ArrowRight', 'Shift+ArrowRight', 'Shift+ArrowDown']) await page.keyboard.press(key);
    await page.waitForTimeout(700);
    await t12shot(page, 'keyboard-pick-extended');
    await page.keyboard.press('Escape'); // the translation pop-up first, as always
    await page.keyboard.press('Escape'); // then the pick
    await expect.poll(async () => (await selectedString(page)).length).toBe(0);
    await page.keyboard.press('h');
    expect(await toolOf(page, itemId)).toBe('highlight');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await selectedString(page)).length).toBeGreaterThan(10);
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForTimeout(700);
    await t12shot(page, 'keyboard-pick-highlight-tool');
  } finally {
    await app.close();
  }
});

test('on the Mac a ctrl+click is the other context click: the word the system selects under it reaches neither the basket nor a mark, under the select tool and under the highlight tool', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo, true);
  try {
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset['platform'] = 'darwin';
      document.addEventListener('mousedown', (e) => {
        if (e.button !== 2 && !(e.button === 0 && e.ctrlKey)) return;
        const [x, y] = [e.clientX, e.clientY];
        // After the press's own default action (a ctrl+click here places a caret), as the system's word is selected on the Mac.
        setTimeout(() => {
          const r = document.caretRangeFromPoint(x, y);
          if (!r) return;
          const sel = window.getSelection()!;
          sel.removeAllRanges();
          sel.addRange(r);
          sel.modify('move', 'backward', 'word');
          sel.modify('extend', 'forward', 'word');
        }, 0);
      });
    });
    const plain = (await page.locator('.pdfViewer .page[data-page-number="1"] .textLayer span:not(.markedContent)').filter({ hasText: /\S{6}/ }).nth(3).boundingBox())!;
    const ctrlClick = async () => {
      await page.keyboard.down('Control');
      await page.mouse.click(plain.x + 20, plain.y + plain.height / 2);
      await page.keyboard.up('Control');
    };
    await ctrlClick();
    await expect.poll(async () => (await selectedString(page)).length, 'the system did select the word').toBeGreaterThan(0);
    await page.waitForTimeout(700);
    await expect(chipsOf(page), 'select tool: not read for the basket').toHaveCount(0);
    await expect(page.locator('.sel-popup')).toHaveCount(0);
    await toolBtn(page, 'highlight').click();
    await ctrlClick();
    await page.waitForTimeout(700);
    expect(await madeOf(page, itemId), 'highlight tool: not made a mark').toEqual([]);
    // A key pressed while nothing is live changes nothing, and a plain drag still marks (the control).
    await dragWords(page);
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
  } finally {
    await app.close();
  }
});

test('after a command shortcut the reader rings nothing — H, ⌘Z, ⇧⌘Z, ⌘R, ⌥⌘4, a tool key, after a pointer press or the app\'s focus or Tab alike — and the next Tab or F6 rings it again (Mac critique M2, ruling on review I1)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const stage = page.getByTestId('pdf-stage');
    /** The rings drawn in the reader: the stage's overlay, a page's text layer's outline (pdf.js gives each a tab stop). */
    const rings = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.pdf-stage, .pdf-stage .textLayer')]
          .filter((el) => el.matches(':focus-visible') && (el.classList.contains('pdf-stage') ? getComputedStyle(el, '::after').boxShadow !== 'none' : getComputedStyle(el).outlineStyle !== 'none'))
          .map((el) => (el.classList.contains('pdf-stage') ? 'the stage' : `the text layer of page ${el.closest<HTMLElement>('.page')?.dataset['pageNumber']}`)),
      );
    // Chromium makes the focused element :focus-visible after any key without ⌘, ⌥ or ctrl, and every focus after it, until a press elsewhere:
    // the measure must see that condition, or "no ring" proves nothing.
    const chromiumCallsItVisible = () => page.evaluate(() => document.activeElement?.matches(':focus-visible') ?? false);
    // Before any press in the stage (the reader opened from the library): a key, then the app puts the focus on the stage.
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    await stage.evaluate((el) => el.focus());
    expect(await chromiumCallsItVisible(), 'a key, then a focus by the app: Chromium calls it visible').toBe(true);
    expect.soft(await rings(), 'a key, then the app\'s focus on the stage').toEqual([]);
    await dragWords(page);
    await expect.poll(async () => (await selectedString(page)).length).toBeGreaterThan(0);
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    expect(await chromiumCallsItVisible(), 'H after the pointer: Chromium calls the focus visible').toBe(true);
    expect.soft(await rings(), 'after the pointer and H').toEqual([]);
    for (const [id, name] of [['edit.undo', '⌘Z'], ['edit.redo', '⇧⌘Z'], ['reader.rotateCw', '⌘R'], ['reader.showNotes', '⌥⌘4']] as const) {
      await runMenuAccelerator(app, id);
      await settled(page);
      expect.soft(await rings(), `after ${name}`).toEqual([]);
    }
    // A tool key with the focus put back on the stage by a command: still none.
    await stage.evaluate((el) => el.focus());
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    expect.soft(await rings(), 'after a tool key on the stage').toEqual([]);
    // Keyboard navigation rings it: F6 to the page field, Tab to the stage.
    for (let i = 0; i < 4 && !(await page.getByTestId('pdf-page-field').evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('F6');
    await expect(page.getByTestId('pdf-page-field')).toBeFocused();
    for (let i = 0; i < 40 && !(await stage.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(stage).toBeFocused();
    expect.soft(await rings(), 'Tab into the stage').toEqual(['the stage']);
    // A tool key there is a command shortcut too: the ring goes (ruling on review I1), and Tab, then ⇧Tab back, brings it again.
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    expect.soft(await rings(), 'a tool key after Tab').toEqual([]);
    await page.keyboard.press('Tab');
    await expect.poll(() => rings(), { message: 'Tab after the tool key' }).not.toEqual([]);
    for (let i = 0; i < 6 && !(await stage.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Shift+Tab');
    await expect(stage).toBeFocused();
    expect.soft(await rings(), '⇧Tab back to the stage').toEqual(['the stage']);
    // A drag and U, a command again: quiet again (the page turned back first, for the drag's words).
    await runMenuAccelerator(app, 'reader.rotateCcw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    await quiet(page);
    await dragWords(page, 1);
    await page.keyboard.press('u');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(2);
    expect.soft(await rings(), 'the pointer again, then U').toEqual([]);
  } finally {
    await app.close();
  }
});

test('after H a press on the new highlight opens its pop-over with no ring on the page or the stage, and a colour press keeps none; esc out of its note field rings the stage, as ruled (Mac critique re-check, finding 7)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const stage = page.getByTestId('pdf-stage');
    const rings = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.pdf-stage, .pdf-stage .textLayer')]
          .filter((el) => el.matches(':focus-visible') && (el.classList.contains('pdf-stage') ? getComputedStyle(el, '::after').boxShadow !== 'none' : getComputedStyle(el).outlineStyle !== 'none'))
          .map((el) => (el.classList.contains('pdf-stage') ? 'the stage' : `the text layer of page ${el.closest<HTMLElement>('.page')?.dataset['pageNumber']}`)),
      );
    await dragWords(page);
    await expect.poll(async () => (await selectedString(page)).length).toBeGreaterThan(0);
    await page.keyboard.press('h');
    await expect.poll(async () => (await madeOf(page, itemId)).length).toBe(1);
    const [made] = await madeOf(page, itemId);
    expect(await rings(), 'after the drag and H').toEqual([]);
    // The press on the mark moves no focus: the page's text layer keeps it, and Chromium still calls it visible (the control of what follows).
    const at = await centreOf(page, made!.id);
    await page.mouse.click(at.x, at.y);
    await expect(popOf(page)).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.classList.contains('textLayer') === true && document.activeElement.matches(':focus-visible')), 'the text layer keeps the focus, :focus-visible').toBe(true);
    expect(await rings(), 'while the pop-over stands').toEqual([]);
    // A colour from the pop-over, by the pointer: the mark takes it, and still no ring.
    await page.getByTestId('annot-pop-color-4').click();
    await expect.poll(async () => (await madeOf(page, itemId))[0]?.color).toBe(4);
    expect(await rings(), 'after a colour press').toEqual([]);
    // The note field by the pointer, a word, esc: esc out of a field is the keyboard's way back, and the stage it returns to rings (ruling).
    await noteField(page).click();
    await page.keyboard.insertText('메모');
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    await expect(stage).toBeFocused();
    expect(await rings(), 'esc out of the note field').toEqual(['the stage']);
  } finally {
    await app.close();
  }
});

test('at 150 % the pick\'s moving end is kept in view across as well as down: after ⇧↓ to a line\'s end the scroller moved sideways and the end is inside it', async ({}, testInfo) => {
  const { app, page } = await open(testInfo);
  try {
    await setPdfZoom(page, 1.5);
    const scroller = page.locator('.pdf-scroll').first();
    expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth), 'the page is wider than the stage at 150 %').toBeGreaterThan(40);
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => selectedString(page).then((s) => s.length)).toBeGreaterThan(10);
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => scroller.evaluate((el) => el.scrollLeft), 'the stage followed the end sideways').toBeGreaterThan(10);
    await page.waitForTimeout(300);
    const where = await page.evaluate(() => {
      const sel = window.getSelection()!;
      const r = document.createRange();
      r.setStart(sel.focusNode!, Math.max(0, sel.focusOffset - 1));
      r.setEnd(sel.focusNode!, sel.focusOffset);
      const b = r.getBoundingClientRect();
      const s = document.querySelector('.pdf-scroll') as HTMLElement;
      const v = s.getBoundingClientRect();
      return { left: b.left - v.left, right: v.left + s.clientWidth - b.right, bottom: v.top + s.clientHeight - b.bottom };
    });
    expect(where.right, 'the end is not past the right edge (the scroll bar excluded)').toBeGreaterThanOrEqual(0);
    expect(where.left).toBeGreaterThanOrEqual(0);
    expect(where.bottom).toBeGreaterThanOrEqual(0);
  } finally {
    await app.close();
  }
});


// ---- M9a Task 13 (spec 6.5, 6.2, 5.4; N13, N14): the annotation pop-over, point notes, N over a selection ----

const T13_SHOTS = process.env['LEARN_T13_SHOTS'];
interface Rec { id: string; type: string; color: number; version: number; body: { comment?: string; text?: string } }
/** The annotations the window's store holds for the item, with their bodies, in the order they were made. */
const recsOf = (page: Page, itemId: string): Promise<Rec[]> =>
  page.evaluate(
    (id) => [...((window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, Rec> } | undefined> } } }).__learnAnnotations.getState().items[id]?.records.values() ?? [])].map((r) => ({ id: r.id, type: r.type, color: r.color, version: r.version, body: r.body })),
    itemId,
  );
const popOf = (page: Page) => page.getByTestId('annot-pop');
const noteField = (page: Page) => page.getByTestId('annot-pop-note');
const ownsFocus = (page: Page) => page.evaluate(() => document.querySelector('[data-testid="annot-pop"]')?.contains(document.activeElement) === true);
const savedAll = (page: Page, itemId: string) => expect.poll(async () => (await stateOf(page, itemId)).save.unsaved).toBe(0);
async function t13shot(page: Page, name: string, before?: () => Promise<void>): Promise<void> {
  if (T13_SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await before?.();
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
    await page.waitForTimeout(400); // the layers' last repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(T13_SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}
/** A press (the select tool) on a planted mark opens its pop-over. */
async function openPopOf(page: Page, id: string): Promise<void> {
  const at = await centreOf(page, id);
  await page.mouse.click(at.x, at.y);
  await expect(popOf(page)).toBeVisible();
}

test('a press on a highlight chooses it and opens its pop-over: eight colours, a note field, 필기 삭제, 280 wide under the mark, no focus taken, Tab enters it; a colour is one undo step, the text is one step until it closes', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await expect(popOf(page)).toHaveCount(0);
    await openPopOf(page, hl!);
    expect(await stateOf(page, itemId)).toMatchObject({ selected: hl, popover: hl });
    const pop = (await popOf(page).boundingBox())!;
    expect(pop.width).toBe(280);
    const mark = (await drawn(page))[0]!;
    const b = (await pageBox(page))!;
    expect(pop.y, 'under the mark').toBeGreaterThanOrEqual(b.y + mark.box.bottom + 3.5);
    expect(await popOf(page).getAttribute('data-flipped')).toBeNull();
    expect(await ownsFocus(page), 'it takes no focus').toBe(false);
    const group = popOf(page).getByRole('radiogroup', { name: /^필기\s색$/ });
    await expect(group.getByRole('radio')).toHaveCount(8);
    await expect(group.getByRole('radio', { checked: true })).toHaveAccessibleName('노랑');
    await expect(noteField(page)).toHaveAttribute('placeholder', '노트 추가');
    await expect(popOf(page).getByRole('button', { name: '필기 삭제' })).toBeVisible();
    // Tab from the stage reaches it (the same rule as the selection pop-up).
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('annot-pop-color-1')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('annot-pop-color-2')).toBeFocused();
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.color).toBe(2);
    await expect(group.getByRole('radio', { checked: true })).toHaveAccessibleName('빨강');
    // A colour click is a step of its own.
    await page.getByTestId('annot-pop-color-4').click();
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.color).toBe(4);
    expect((await stateOf(page, itemId)).undo).toBe(3);
    // Typing: saved after the debounce, one undo step however many keys.
    await noteField(page).click();
    await page.keyboard.type('증폭 배율 = 곱', { delay: 20 });
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('증폭 배율 = 곱');
    await savedAll(page, itemId);
    expect((await stateOf(page, itemId)).undo, 'the text is one step').toBe(4);
    // esc in the field closes the pop-over and leaves the text; the next esc lets go of the mark.
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    expect((await recsOf(page, itemId))[0]!.body.comment).toBe('증폭 배율 = 곱');
    expect(await stateOf(page, itemId)).toMatchObject({ selected: hl, popover: null });
    await expect(page.getByTestId('pdf-stage')).toBeFocused();
    await page.keyboard.press('Escape');
    expect((await stateOf(page, itemId)).selected).toBeNull();
    // One undo takes all the text back; the colour is the step before.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('');
    expect((await recsOf(page, itemId))[0]!.color).toBe(4);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.color).toBe(2);
  } finally {
    await app.close();
  }
});

test('the pop-over closes on esc, ⌘↩, a press outside it and another tab; the text stays; 필기 삭제 deletes the mark in one undo step', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    // ⌘↩ closes it, the text stays.
    await openPopOf(page, hl!);
    await noteField(page).click();
    await page.keyboard.type('가나');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(popOf(page)).toHaveCount(0);
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('가나');
    // Enter is a line break, not a close.
    await openPopOf(page, hl!);
    await noteField(page).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('다');
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toHaveValue('가나\n다');
    // A press outside closes it (and a press on nothing lets go of the mark).
    const b = (await pageBox(page))!;
    await page.mouse.click(b.x + b.width - 30, b.y + 400);
    await expect(popOf(page)).toHaveCount(0);
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('가나\n다');
    expect((await stateOf(page, itemId)).selected).toBeNull();
    // Another tab: the choice is let go (the library tab is the other one).
    await openPopOf(page, hl!);
    await page.getByRole('tab', { name: /라이브러리/ }).click();
    await expect.poll(async () => (await stateOf(page, itemId)).popover).toBeNull();
    expect((await stateOf(page, itemId)).selected).toBeNull();
    await page.getByRole('tab', { name: /paragraphs/ }).click();
    await expect(popOf(page)).toHaveCount(0);
    // 필기 삭제.
    await openPopOf(page, hl!);
    await popOf(page).getByRole('button', { name: '필기 삭제' }).click();
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(0);
    await expect(popOf(page)).toHaveCount(0);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(1);
    expect((await recsOf(page, itemId))[0]!.body.comment).toBe('가나\n다');
  } finally {
    await app.close();
  }
});

test('the count shows from 3,800 characters, the field grows to eight lines and scrolls, the limit is 4,000', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await openPopOf(page, hl!);
    await noteField(page).click();
    await expect(page.getByTestId('annot-pop-count')).toHaveCount(0);
    const short = (await noteField(page).boundingBox())!;
    expect(short.height, 'one line has the mockup\'s 60').toBeGreaterThanOrEqual(60);
    expect(short.height).toBeLessThan(80);
    await noteField(page).fill('가'.repeat(3799));
    await expect(page.getByTestId('annot-pop-count'), 'positive control below: 3,799 shows none').toHaveCount(0);
    await noteField(page).fill('가'.repeat(3800));
    await expect(page.getByTestId('annot-pop-count')).toHaveText('3,800/4,000');
    const tall = (await noteField(page).boundingBox())!;
    expect(tall.height, 'eight lines of 20 and 12 of padding, then it scrolls').toBe(172);
    await noteField(page).fill('가'.repeat(4100));
    await expect(page.getByTestId('annot-pop-count')).toHaveText('4,000/4,000');
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment!.length).toBe(4000);
  } finally {
    await app.close();
  }
});

test('the pop-over turns over a mark that has no room under it, follows a scroll with it, and closes once the mark has left the view', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await setPdfZoom(page, 2);
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 3, words: [100000, 100003] }]); // the last words of the page: far down at 200 %
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    // The mark is put 45 px above the stage's bottom edge: the pop-over has no room under it. Where the mark is above that line the
    // stage is made shorter, from the window's own height; where it is below it (a window the display holds at 684, as the macOS
    // runner's: Mac midpoint 48174279360 asked for 980 and got 684) the page is scrolled up to it instead.
    // At 200 % the page is wider than the stage: the mark is brought across first.
    const wide = (await page.getByTestId('pdf-stage').boundingBox())!;
    await page.evaluate((dx) => { const s = document.querySelector('.pdf-scroll')!; s.scrollTop = 0; s.scrollLeft += dx; }, (await centreOf(page, hl!)).x - (wide.x + wide.width / 2));
    await expect.poll(async () => { const x = (await centreOf(page, hl!)).x; return x > wide.x + 40 && x < wide.x + wide.width - 40; }).toBe(true);
    const y = (await centreOf(page, hl!)).y;
    const tall = (await page.getByTestId('pdf-stage').boundingBox())!;
    const room = Math.round(tall.y + tall.height - (y + 45));
    if (room >= 0) await (await mainWindow(app)).evaluate((w, cut) => { const [cw, ch] = w.getContentSize(); w.setContentSize(cw!, ch! - cut); }, room);
    else await page.evaluate((dy) => { document.querySelector('.pdf-scroll')!.scrollTop += dy; }, -room);
    await expect.poll(async () => { const s = (await page.getByTestId('pdf-stage').boundingBox())!; return Math.abs(s.y + s.height - ((await centreOf(page, hl!)).y + 45)) <= 2; }).toBe(true);
    const stage = (await page.getByTestId('pdf-stage').boundingBox())!;
    await openPopOf(page, hl!);
    await expect(popOf(page)).toHaveAttribute('data-flipped', '');
    const flipped = (await popOf(page).boundingBox())!;
    const mark = (await drawn(page))[0]!;
    const b = (await pageBox(page))!;
    expect(flipped.y + flipped.height, 'over the mark').toBeLessThanOrEqual(b.y + mark.box.top - 3.5);
    expect(flipped.y).toBeGreaterThanOrEqual(stage.y);
    expect(flipped.y + flipped.height).toBeLessThanOrEqual(stage.y + stage.height);
    await t13shot(page, 'flipped');
    // Scrolled by 10: the pop-over goes with the mark.
    await page.evaluate(() => { document.querySelector('.pdf-scroll')!.scrollTop += 10; });
    await expect.poll(async () => Math.round((await popOf(page).boundingBox())!.y - flipped.y)).toBe(-10);
    // Scrolled far away: the mark has left the view and the pop-over is closed.
    await page.evaluate(() => { document.querySelector('.pdf-scroll')!.scrollTop += 4000; });
    await expect(popOf(page)).toHaveCount(0);
    expect((await stateOf(page, itemId)).popover).toBeNull();
  } finally {
    await app.close();
  }
});

test('a pen stroke\'s pop-over has the colours and 필기 삭제 and no note field; an underline has the field; a colour does not change the colour in force', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [ink, ul] = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 2, size: 3, points: [[200, 300], [240, 320], [280, 310], [320, 350]] },
      { type: 'underline', color: 4, words: [12, 15] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(2);
    const stroke = (await drawn(page)).find((d) => d.id === ink)!;
    const b = (await pageBox(page))!;
    await page.mouse.click(b.x + stroke.points![1]![0], b.y + stroke.points![1]![1]);
    await expect(popOf(page)).toBeVisible();
    expect((await stateOf(page, itemId)).popover).toBe(ink);
    await expect(noteField(page)).toHaveCount(0);
    await expect(popOf(page).getByRole('radio')).toHaveCount(8);
    await t13shot(page, 'ink');
    await popOf(page).getByRole('radio', { name: '초록' }).click();
    await expect.poll(async () => (await recsOf(page, itemId)).find((r) => r.id === ink)!.color).toBe(3);
    expect(await setting(page, 'annotations.color'), 'the pop-over recolours the mark, not the colour of the next one').not.toBe(3);
    await openPopOf(page, ul!);
    await expect(noteField(page)).toBeVisible();
    await expect(popOf(page).getByRole('radio', { checked: true })).toHaveAccessibleName('파랑');
    await t13shot(page, 'underline');
  } finally {
    await app.close();
  }
});

test('the note tool: a press makes a draft in memory with its pop-over and the focus in its note field; the first text saves it, the tool stays, a blank draft is never saved, emptied text deletes it on close and ⌘Z brings it back', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    const spot = { x: b.x + b.width - 34, y: b.y + 120 };
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    expect(await toolOf(page, itemId)).toBe('note');
    await page.mouse.click(spot.x, spot.y);
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toBeFocused();
    await expect(noteField(page)).toHaveAttribute('placeholder', '노트');
    const st = await stateOf(page, itemId);
    expect(st.draft).not.toBeNull();
    expect(st.popover).toBe(st.draft);
    expect(await recsOf(page, itemId), 'a draft is in memory only').toEqual([]);
    const draftMark = (await drawn(page)).find((d) => d.id === st.draft)!;
    expect(draftMark.type).toBe('note');
    near(draftMark.mark![0], spot.x - b.x, 2);
    near(draftMark.mark![1], spot.y - b.y, 2);
    // It stands inside the scroll port: it covers neither scroll bar (the stage's own edge is further out than the port's).
    const popBox = (await popOf(page).boundingBox())!;
    const port = await page.locator('.pdf-scroll').evaluate((el) => { const r = el.getBoundingClientRect(); return { right: r.left + el.clientLeft + el.clientWidth, bottom: r.top + el.clientTop + el.clientHeight }; });
    expect(popBox.x + popBox.width, 'the right scroll bar is clear').toBeLessThanOrEqual(port.right - 8 + 0.5);
    expect(popBox.y + popBox.height).toBeLessThanOrEqual(port.bottom - 8 + 0.5);
    await t13shot(page, 'note-draft');
    // A blank draft that is closed is gone and was never sent.
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    expect(await stateOf(page, itemId)).toMatchObject({ draft: null, selected: null, undo: 0, tool: 'note' });
    expect(await drawn(page)).toEqual([]);
    expect(await recsOf(page, itemId)).toEqual([]);
    // Spaces alone are blank too.
    await page.mouse.click(spot.x, spot.y);
    await expect(noteField(page)).toBeFocused();
    await page.keyboard.type('   ');
    await page.waitForTimeout(700); // longer than the 500 ms of the save: a create would have been made by now (the negative below needs a quiet window)
    expect(await recsOf(page, itemId)).toEqual([]);
    // The first text makes the note; it is saved, one undo step.
    await page.keyboard.type('교재 그림 6-4', { delay: 20 });
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(1);
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.text).toBe('   교재 그림 6-4');
    await savedAll(page, itemId);
    const made = (await recsOf(page, itemId))[0]!;
    expect(made).toMatchObject({ type: 'note', color: 1, version: 1 });
    expect(await stateOf(page, itemId)).toMatchObject({ draft: null, undo: 1, tool: 'note', popover: made.id });
    await t13shot(page, 'note-typing');
    await page.keyboard.press('Escape');
    expect(await toolOf(page, itemId), 'the tool is still the note tool').toBe('note');
    // A second note straight away (the tool stayed); its press closes the first pop-over.
    await page.mouse.click(spot.x, spot.y + 120);
    await expect(noteField(page)).toBeFocused();
    await page.keyboard.type('둘째');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(2);
    await page.keyboard.press('Escape');
    // The first note's mark, under the note tool, opens it (no new note); its text emptied and the pop-over closed deletes it.
    const first = (await drawn(page)).find((d) => d.id === made.id)!;
    await page.mouse.click(b.x + first.mark![0], b.y + first.mark![1]);
    await expect(popOf(page)).toBeVisible();
    expect((await recsOf(page, itemId)).length, 'a press on a note\'s mark makes no third note').toBe(2);
    await noteField(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await expect(noteField(page)).toHaveValue('');
    await page.waitForTimeout(700); // the emptied text is not sent while open (a note has no empty text): the saved text is still there
    expect((await recsOf(page, itemId)).find((r) => r.id === made.id)!.body.text).toBe('   교재 그림 6-4');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await recsOf(page, itemId)).map((r) => r.id)).not.toContain(made.id);
    expect((await recsOf(page, itemId)).length).toBe(1);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId)).find((r) => r.id === made.id)?.body.text).toBe('   교재 그림 6-4');
    // esc, with nothing open and nothing chosen, goes back to the select tool.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape'); // the chosen note
    await page.keyboard.press('Escape');
    expect(await toolOf(page, itemId)).toBe('select');
  } finally {
    await app.close();
  }
});

test('↩ with the note tool and the stage focused puts a draft note at the middle of the visible part of the page at the stage\'s middle, its note field focused', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await page.keyboard.press('Enter');
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toBeFocused();
    const st = await stateOf(page, itemId);
    const mark = (await drawn(page)).find((d) => d.id === st.draft)!;
    const b = (await pageBox(page))!;
    const scroller = (await page.locator('.pdf-scroll').boundingBox())!;
    // The visible part of page 1 is its top to the stage's bottom: its centre.
    const top = Math.max(b.y, scroller.y);
    const bottom = Math.min(b.y + b.height, scroller.y + scroller.height);
    near(b.y + mark.mark![1], (top + bottom) / 2, 3);
    near(b.x + mark.mark![0], b.x + b.width / 2, 3);
    await page.keyboard.type('키보드로');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(1);
    // esc closes the pop-over; ↩ again (the stage has the focus) makes another note, not the first one's pop-over.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pdf-stage')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(noteField(page)).toBeFocused();
    expect((await stateOf(page, itemId)).draft).not.toBeNull();
  } finally {
    await app.close();
  }
});

test('N over selected text and 노트 추가 in the selection menu highlight it and open its note field; 노트 편집 in the annotation menu opens the pop-over of a mark (N13)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    // N over a selection: a highlight in the colour in force, the pop-over open with the focus in its field, the tool as it was.
    const a = await spanOf(page, 0, [2, 5]);
    await pick(page, 0, a.from, a.to);
    await page.keyboard.press('n');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(1);
    const [hl] = await recsOf(page, itemId);
    expect(hl).toMatchObject({ type: 'highlight', color: 1 });
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toBeFocused();
    expect(await stateOf(page, itemId)).toMatchObject({ selected: hl!.id, popover: hl!.id, tool: 'select' });
    expect(await selectedString(page), 'the selection is let go').toBe('');
    await page.keyboard.type('선택에 단 노트', { delay: 20 });
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('선택에 단 노트');
    await t13shot(page, 'n-over-selection');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The selection menu's 노트 추가 is the same.
    const w = await spanOf(page, 0, [20, 23]);
    await pick(page, 0, w.from, w.to);
    await stubContextMenu(app, '노트 추가');
    const r = await page.evaluate(() => { const x = window.getSelection()!.getRangeAt(0).getClientRects()[0]!; return { x: x.left + x.width / 2, y: x.top + x.height / 2 }; });
    await page.mouse.click(r.x, r.y, { button: 'right' });
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(2);
    expect(labelsOf((await recordedPopups(app))[0]!)).toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    await expect(noteField(page)).toBeFocused();
    expect((await recsOf(page, itemId))[1]).toMatchObject({ type: 'highlight' });
    await page.keyboard.press('Escape');
    // The annotation menu's 노트 편집 opens the pop-over of the mark under the pointer, the focus in its field.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape');
    expect((await stateOf(page, itemId)).selected).toBeNull();
    await stubContextMenu(app, '노트 편집');
    const at = await centreOf(page, hl!.id);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toBeFocused();
    expect(await noteField(page).inputValue()).toBe('선택에 단 노트');
    // A pen stroke has no note to edit: its menu has no such row.
    await page.keyboard.press('Escape');
    const [ink] = await plant(page, itemId, revisionId, [{ type: 'ink', color: 2, size: 2, points: [[200, 400], [260, 420], [300, 410]] }]);
    await stubContextMenu(app, null);
    const stroke = (await drawn(page)).find((d) => d.id === ink)!;
    const b = (await pageBox(page))!;
    await page.mouse.click(b.x + stroke.points![1]![0], b.y + stroke.points![1]![1], { button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect(labelsOf((await recordedPopups(app))[0]!)).toEqual(['색', '-', '필기 삭제']);
  } finally {
    await app.close();
  }
});

test('↩ on the focused stage while a mark is selected opens that mark\'s pop-over with the focus in its field and picks no line; with nothing selected it picks a line (control)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await openPopOf(page, hl!);
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape'); // the pop-over closes, the mark stays chosen
    await expect(popOf(page)).toHaveCount(0);
    expect((await stateOf(page, itemId)).selected).toBe(hl);
    await page.keyboard.press('Enter');
    await expect(popOf(page)).toBeVisible();
    await expect(noteField(page)).toBeFocused();
    expect(await selectedString(page), 'no line was picked').toBe('');
    // The control: nothing chosen, ↩ picks the line at the centre.
    await page.keyboard.press('Escape');
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape');
    expect((await stateOf(page, itemId)).selected).toBeNull();
    await page.keyboard.press('Enter');
    await expect.poll(() => selectedString(page)).not.toBe('');
    expect(await popOf(page).count()).toBe(0);
  } finally {
    await app.close();
  }
});

test('screens for the design critique (T13): the pop-over of a highlight, a highlight with a note, a point note — draft, composing, typing, the count, saved with the page — and N over a selection', async ({}, testInfo) => {
  test.skip(T13_SHOTS === undefined, 'written only for the critique (LEARN_T13_SHOTS)');
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [6, 12] }, { type: 'underline', color: 4, words: [30, 36] }]);
    await openPopOf(page, hl!);
    await page.mouse.move(1439, 899);
    await t13shot(page, 'highlight');
    await noteField(page).click();
    await page.keyboard.type('증폭 배율 = 단계 배율의 곱', { delay: 10 });
    await savedAll(page, itemId);
    await t13shot(page, 'highlight-note');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The same pop-over opened again: the note shows, nothing has the focus (the saved text, the state of mockup pop-highlight-note).
    await openPopOf(page, hl!);
    await expect(noteField(page)).toHaveValue('증폭 배율 = 단계 배율의 곱');
    expect(await ownsFocus(page)).toBe(false);
    await page.mouse.move(1439, 899);
    await t13shot(page, 'highlight-note-reopened');
    // Tab from the stage: the focus ring on the dot of the mark's colour.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('annot-pop-color-1')).toBeFocused();
    await t13shot(page, 'highlight-tab-focus');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // A point note: the draft with its pop-over, a syllable being composed, the text, the count past 3,800.
    const b = (await pageBox(page))!;
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await page.mouse.click(b.x + b.width - 34, b.y + 120);
    await expect(noteField(page)).toBeFocused();
    await page.mouse.move(1439, 899);
    await t13shot(page, 'note-draft');
    const cdp = await page.context().newCDPSession(page);
    // One syllable in flight, as a real Korean IME marks it: the rest is text already.
    await cdp.send('Input.insertText', { text: '교재 그림 6-4와 강의 18:2' });
    await cdp.send('Input.imeSetComposition', { text: '0', selectionStart: 1, selectionEnd: 1 });
    await t13shot(page, 'note-composing');
    await cdp.send('Input.insertText', { text: '0의 화살표가 같은 이야기' });
    await expect.poll(async () => (await recsOf(page, itemId)).filter((r) => r.type === 'note').length).toBe(1);
    await t13shot(page, 'note-typing');
    const long = '증폭 배율이 단계 배율의 곱이라는 말이 처음에는 이해가 안 됐는데 100 × 100 = 10,000 계산을 해 보니 와닿았다. 실제 세포에서는 신호를 끄는 반응이 동시에 일어나 배율이 더 작다고 하셨다. '.repeat(60);
    // Ends on a whole sentence, padded with blanks to exactly 3,800 characters.
    const cut = long.slice(0, 3800).lastIndexOf('. ') + 1;
    const exact = long.slice(0, cut).padEnd(3800, ' ');
    await noteField(page).fill(exact);
    await expect(page.getByTestId('annot-pop-count')).toHaveText('3,800/4,000');
    await t13shot(page, 'note-count');
    // Saved with the page: the pop-over closed, the note beside its text, the highlight with its tail.
    await noteField(page).fill('교재 그림 6-4와 강의 18:20의 화살표가 같은 이야기');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await savedAll(page, itemId);
    await page.mouse.move(1439, 899);
    await t13shot(page, 'point-note-on-page');
    // N over a selection.
    const sel = await spanOf(page, 0, [44, 50]);
    await pick(page, 0, sel.from, sel.to);
    await page.keyboard.press('n');
    await expect(noteField(page)).toBeFocused();
    await page.keyboard.type('선택에 바로 단 노트', { delay: 10 });
    await savedAll(page, itemId);
    await t13shot(page, 'n-over-selection');
  } finally {
    await app.close();
  }
});

test('esc and ⌘↩ close the pop-over from a colour dot and from 필기 삭제 too, the focus goes back to the stage, and so it does after 필기 삭제 itself (review I1)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const stage = page.getByTestId('pdf-stage');
    const toDot = async () => {
      await openPopOf(page, hl!);
      await stage.focus();
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('annot-pop-color-1')).toBeFocused();
    };
    // esc from a colour dot.
    await toDot();
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    await expect(stage).toBeFocused();
    // ⌘↩ from a colour dot.
    await toDot();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(popOf(page)).toHaveCount(0);
    await expect(stage).toBeFocused();
    // esc from 필기 삭제 (dot, field, delete).
    await toDot();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(popOf(page).getByRole('button', { name: '필기 삭제' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    await expect(stage).toBeFocused();
    expect((await recsOf(page, itemId)).length, 'esc deleted nothing').toBe(1);
    // 필기 삭제 itself: the focus is not lost with the button.
    await toDot();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(0);
    await expect(popOf(page)).toHaveCount(0);
    await expect(stage).toBeFocused();
    // The mouse's delete as well.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(1);
    await openPopOf(page, hl!);
    await popOf(page).getByRole('button', { name: '필기 삭제' }).click();
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(0);
    await expect(stage).toBeFocused();
  } finally {
    await app.close();
  }
});

// ---- M9a Task 14 (spec 6.3, 6.4; N10, N15): the pen, the eraser, and a long stroke saved while it is drawn ----

const T14_SHOTS = process.env['LEARN_T14_SHOTS'];
interface InkRec { id: string; type: string; body: { size?: number; points?: number[] } }
const inks = async (page: Page, itemId: string) => (await recsOf(page, itemId)).filter((r) => r.type === 'ink') as unknown as InkRec[];
const dbInks = async (app: ElectronApplication, itemId: string) => (await annotationRows(app, itemId)).filter((r) => r.type === 'ink' && r.deletedAt === null);
const inkPointsOf = (r: { body: unknown }): number[] => (r.body as { points: number[] }).points;
/** The pen tool with the stage focused: the key P, as a person would. */
async function toolKey(page: Page, key: string): Promise<void> {
  await page.getByTestId('pdf-stage').focus();
  await page.keyboard.press(key);
}
/** The colour and the size in force, chosen from the colour menu as a person would (the setting's cache is the renderer's, so the library's write alone would not reach it). */
async function penLook(page: Page, o: { color?: string; size?: string }): Promise<void> {
  for (const name of [o.color, o.size]) {
    if (name === undefined) continue;
    await page.getByTestId('annot-color').click();
    await page.getByTestId('annot-color-list').getByRole('menuitemradio', { name }).click();
    await expect(page.getByTestId('annot-color-list')).toHaveCount(0);
  }
}
/** A drag with the real mouse through window points: down at the first, a move to each of the rest, up at the last. */
async function drag(page: Page, pts: Array<[number, number]>, o: { steps?: number; hold?: () => Promise<void>; release?: boolean } = {}): Promise<void> {
  await page.mouse.move(pts[0]![0], pts[0]![1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) {
    await page.mouse.move(x, y, { steps: o.steps ?? 6 });
    await o.hold?.();
  }
  if (o.release !== false) await page.mouse.up();
}
/** A wave across the page at window row `y`: every vertex is a turn, so the stroke keeps its points when it is simplified. */
const wave = (x0: number, y: number, n: number, dx = 24, amp = 22): Array<[number, number]> => Array.from({ length: n }, (_, i) => [x0 + i * dx, y + (i % 2 === 0 ? -amp : amp)] as [number, number]);
/** The window's own clock's view of what the pen drew (the probe's latency()). */
const latencyOf = (page: Page) => page.evaluate(() => (window as unknown as { __learnAnnotations: { latency(): Array<{ eventMs: number; frameMs: number }> } }).__learnAnnotations.latency());

test('the pen: a drag draws on a live canvas that is gone once the pen lifts, the stroke is saved in page points as one undo step, a stroke of the stage\'s own size and colour; ⌘Z takes it away and ⇧⌘Z gives it back', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    expect(await toolOf(page, itemId)).toBe('pen');
    const path = wave(b.x + 80, b.y + 220, 7);
    await page.mouse.move(path[0]![0], path[0]![1]);
    await page.mouse.down();
    await page.mouse.move(path[1]![0], path[1]![1], { steps: 6 });
    // While the pointer is down the stroke is on the canvas, not in the store: no annotation yet.
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
    expect(await inks(page, itemId)).toEqual([]);
    const live = await page.locator('.pdfViewer canvas.learn-annot-live').evaluate((c: HTMLCanvasElement) => {
      const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]! > 0) n += 1;
      return { n, w: c.width, h: c.height, css: c.getBoundingClientRect().width };
    });
    expect(live.n, 'something is drawn on it').toBeGreaterThan(50);
    for (const [x, y] of path.slice(2)) await page.mouse.move(x, y, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0);
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    const stroke = (await inks(page, itemId))[0]!;
    expect(stroke.body.size, 'the size in force (2)').toBe(2);
    const pts = inkPointsOf(stroke);
    expect(pts.length, 'every turn of the wave is kept').toBe(14);
    const toPdf = (x: number, y: number) => page.evaluate(([a, c]) => (window as unknown as AnnWin).__learnAnnotations!.toPdf!(0, a!, c!), [x, y] as const);
    const first = await toPdf(path[0]![0] - b.x, path[0]![1] - b.y);
    near(pts[0]!, first[0], 0.6);
    near(pts[1]!, first[1], 0.6);
    for (const v of pts) expect(Math.abs(v * 100 - Math.round(v * 100)), 'two decimals').toBeLessThan(1e-6);
    const [d] = await drawn(page);
    expect(d!.type).toBe('ink');
    expect(d!.points!.length).toBe(7);
    near(d!.points![0]![0], path[0]![0] - b.x, 1);
    near(d!.points![0]![1], path[0]![1] - b.y, 1);
    await savedAll(page, itemId);
    const row = (await dbInks(app, itemId))[0]!;
    expect(inkPointsOf(row)).toEqual(pts);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 1, redo: 0, tool: 'pen' });
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
    await runMenuCommand(app, 'edit.redo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    expect(inkPointsOf(((await inks(page, itemId))[0]!))).toEqual(pts);
  } finally {
    await app.close();
  }
});

test('the pen: the size and the colour in force when the stroke starts are the stroke\'s, from the colour menu; a press with no move is a dot of two equal points; the right button never draws', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await penLook(page, { color: '보라', size: '굵게' });
    await expect.poll(() => setting(page, 'annotations.inkSize')).toBe(3);
    await toolKey(page, 'p');
    await page.mouse.click(b.x + 120, b.y + 150);
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    const dot = (await inks(page, itemId))[0]!;
    expect(inkPointsOf(dot)[0]).toBe(inkPointsOf(dot)[2]);
    expect(inkPointsOf(dot)[1]).toBe(inkPointsOf(dot)[3]);
    expect(dot.body.size).toBe(3);
    expect((await recsOf(page, itemId))[0]!.color).toBe(5);
    // The next stroke is drawn in the thin size, in the other colour: each stroke has the look in force when it began.
    await penLook(page, { color: '빨강', size: '가늘게' });
    await drag(page, [[b.x + 200, b.y + 300], [b.x + 260, b.y + 340], [b.x + 320, b.y + 300]]);
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(2);
    expect((await inks(page, itemId))[1]!.body.size).toBe(1);
    expect((await recsOf(page, itemId))[1]!.color).toBe(2);
    expect((await recsOf(page, itemId))[0]!.color, 'the first keeps its own').toBe(5);
    // The right button does not draw.
    await page.mouse.move(b.x + 400, b.y + 300);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(b.x + 460, b.y + 340, { steps: 4 });
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0);
    await page.mouse.up({ button: 'right' });
    expect((await inks(page, itemId)).length).toBe(2);
  } finally {
    await app.close();
  }
});

test('the pen: a stroke that leaves the page is cut at its edge, and one held outside the page for two seconds ends there without the pointer lifting', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    // Out through the left edge and back, and out through the right.
    await drag(page, [[b.x + 60, b.y + 200], [b.x - 40, b.y + 230], [b.x + 80, b.y + 260], [b.x + b.width + 40, b.y + 290]]);
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    const pts = inkPointsOf((await inks(page, itemId))[0]!);
    const corner0 = await page.evaluate(([w, h]) => [(window as unknown as AnnWin).__learnAnnotations!.toPdf!(0, 0, 0), (window as unknown as AnnWin).__learnAnnotations!.toPdf!(0, w!, h!)], [b.width, b.height] as const);
    const [x0, x1] = [Math.min(corner0[0]![0], corner0[1]![0]), Math.max(corner0[0]![0], corner0[1]![0])];
    for (let i = 0; i < pts.length; i += 2) {
      expect(pts[i]!, 'x inside the page').toBeGreaterThanOrEqual(x0 - 0.01);
      expect(pts[i]!).toBeLessThanOrEqual(x1 + 0.01);
    }
    near(Math.min(...pts.filter((_, i) => i % 2 === 0)), x0, 0.01);
    near(Math.max(...pts.filter((_, i) => i % 2 === 0)), x1, 0.01);
    // Held outside: the stroke ends two seconds after the pointer left the page, the button still down.
    const t0 = Date.now();
    await page.mouse.move(b.x + 100, b.y + 400);
    await page.mouse.down();
    await page.mouse.move(b.x + 160, b.y + 440, { steps: 4 });
    await page.mouse.move(b.x - 50, b.y + 470, { steps: 4 });
    await page.waitForTimeout(1_200);
    await expect(page.locator('.pdfViewer canvas.learn-annot-live'), 'not yet: less than two seconds outside').toHaveCount(1);
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0, { timeout: 3_000 });
    expect(Date.now() - t0).toBeGreaterThan(1_900);
    // It was saved 500 ms in, as any held stroke is: two strokes now, the second whole.
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(2);
    await expect.poll(async () => (await stateOf(page, itemId)).undo, { message: 'the end is one step' }).toBe(2);
    await page.mouse.up();
    expect((await inks(page, itemId)).length, 'the release after the end makes no second stroke').toBe(2);
  } finally {
    await app.close();
  }
});

test('a long stroke: 500 ms in it is saved, every 500 ms after the row grows, and the pen lifting is one undo step that takes the whole stroke away and brings it back with its points (N15)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    const path = wave(b.x + 60, b.y + 260, 22, 26);
    await page.mouse.move(path[0]![0], path[0]![1]);
    await page.mouse.down();
    await page.mouse.move(path[1]![0], path[1]![1], { steps: 3 });
    // Before 500 ms nothing is in the library.
    expect(await dbInks(app, itemId)).toEqual([]);
    let at = 2;
    const feed = async (until: number) => {
      const t = Date.now();
      while (Date.now() - t < until && at < path.length) {
        await page.mouse.move(path[at]![0], path[at]![1], { steps: 2 });
        at += 1;
        await page.waitForTimeout(60);
      }
    };
    await feed(700);
    await expect.poll(async () => (await dbInks(app, itemId)).length, { timeout: 2_000 }).toBe(1);
    const sizes: number[] = [inkPointsOf((await dbInks(app, itemId))[0]!).length];
    await feed(600);
    await expect.poll(async () => inkPointsOf((await dbInks(app, itemId))[0]!).length, { timeout: 2_000 }).toBeGreaterThan(sizes[0]!);
    sizes.push(inkPointsOf((await dbInks(app, itemId))[0]!).length);
    // Saving while drawing is not a step: nothing on the undo stack yet, and the stroke is still on the canvas.
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 0 });
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
    // The live stroke and the saved one are not drawn twice: the layer leaves the saved one out while the canvas has it.
    expect((await drawn(page)).filter((d) => d.type === 'ink')).toHaveLength(0);
    while (at < path.length) {
      await page.mouse.move(path[at]![0], path[at]![1], { steps: 2 });
      at += 1;
    }
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    await savedAll(page, itemId);
    const final = inkPointsOf((await dbInks(app, itemId))[0]!);
    expect(final.length).toBe(path.length * 2);
    expect(sizes[1]!).toBeLessThan(final.length);
    expect((await dbInks(app, itemId)).length, 'one row, updated, never a second').toBe(1);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 1, redo: 0 });
    expect((await drawn(page)).filter((d) => d.type === 'ink')).toHaveLength(1);
    // One step takes the whole stroke away, and brings it back whole.
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 0, redo: 1 });
    await runMenuCommand(app, 'edit.redo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    expect(inkPointsOf((await inks(page, itemId))[0]!)).toEqual(final);
    await savedAll(page, itemId);
    expect(inkPointsOf((await dbInks(app, itemId))[0]!)).toEqual(final);
    // A stroke released before 500 ms is one create and one step.
    await page.mouse.move(b.x + 100, b.y + 400);
    await page.mouse.down();
    await page.mouse.move(b.x + 160, b.y + 440, { steps: 3 });
    await page.mouse.move(b.x + 220, b.y + 400, { steps: 3 });
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(2);
    expect(await stateOf(page, itemId)).toMatchObject({ undo: 2 });
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
  } finally {
    await app.close();
  }
});

test('the pen\'s speed: each point the pen draws is logged with its event\'s time and the frame that drew it, for the input-latency probe (spec 19); numbers only, no limit here', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    const before = (await latencyOf(page)).length;
    await drag(page, wave(b.x + 80, b.y + 240, 8, 40), { steps: 12 });
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    const log = (await latencyOf(page)).slice(before);
    expect(log.length, 'a row for each point drawn').toBeGreaterThan(40);
    for (const l of log) {
      expect(Number.isFinite(l.eventMs) && Number.isFinite(l.frameMs)).toBe(true);
    }
    const lag = log.map((l) => l.frameMs - l.eventMs).sort((a, c) => a - c);
    testInfo.annotations.push({ type: 'latency', description: `points ${log.length}, median ${lag[Math.floor(lag.length / 2)]!.toFixed(1)} ms, p95 ${lag[Math.floor(lag.length * 0.95)]!.toFixed(1)} ms, max ${lag[lag.length - 1]!.toFixed(1)} ms` });
  } finally {
    await app.close();
  }
});

test('the eraser: strokes under the pointer are hidden at once and a lift deletes them all as one undo step; a highlight, an underline and a note under the same drag stay; a press alone takes the stroke under it', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [a, c, hl, ul, nt] = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 2, size: 2, points: [[120, 300], [160, 340], [200, 300], [240, 340]] },
      { type: 'ink', color: 3, size: 1, points: [[420, 300], [460, 340], [500, 300], [540, 340]] },
      { type: 'highlight', color: 1, words: [6, 12] },
      { type: 'underline', color: 4, words: [30, 36] },
      { type: 'note', color: 5, at: [330, 320], text: '노트' },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(5);
    const b = (await pageBox(page))!;
    const undoBefore = (await stateOf(page, itemId)).undo;
    await toolKey(page, 'e');
    expect(await toolOf(page, itemId)).toBe('eraser');
    // A drag across the page that passes both strokes, the note, and goes over the highlight and the underline too.
    const hlBox = (await drawn(page)).find((d) => d.id === hl)!.box;
    const ulBox = (await drawn(page)).find((d) => d.id === ul)!.box;
    await page.mouse.move(b.x + 100, b.y + 320);
    await page.mouse.down();
    await page.mouse.move(b.x + 300, b.y + 320, { steps: 10 });
    // Hidden at once, deleted not yet: the rows are in memory and the step is not on the stack.
    // The stroke the pointer has passed is drawn as a ghost (32 %, dashed) until the lift, not gone (mockup ② `going`); the other is untouched.
    await expect(page.locator(`.pdfViewer path[data-annot-id="${a}"].is-going`)).toHaveCount(1);
    expect(await page.locator(`.pdfViewer path[data-annot-id="${a}"]`).evaluate((p) => [getComputedStyle(p).opacity, p.getAttribute('stroke-dasharray')])).toEqual(['0.32', expect.stringMatching(/^[\d.]+ [\d.]+$/)]);
    await expect(page.locator(`.pdfViewer path[data-annot-id="${c}"]`)).not.toHaveClass(/is-going/);
    expect((await inks(page, itemId)).map((r) => r.id)).toContain(a);
    expect((await stateOf(page, itemId)).undo).toBe(undoBefore);
    await page.mouse.move(b.x + (hlBox.left + hlBox.right) / 2, b.y + (hlBox.top + hlBox.bottom) / 2, { steps: 10 });
    await page.mouse.move(b.x + (ulBox.left + ulBox.right) / 2, b.y + ulBox.top - 2, { steps: 10 });
    await page.mouse.move(b.x + 380, b.y + 320, { steps: 10 });
    await page.mouse.move(b.x + 560, b.y + 320, { steps: 14 });
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
    expect((await drawn(page)).map((d) => d.id).sort()).toEqual([hl, ul, nt].sort());
    expect((await recsOf(page, itemId)).map((r) => r.type).sort(), 'the others are saved rows still').toEqual(['highlight', 'note', 'underline']);
    expect((await stateOf(page, itemId)).undo, 'the whole drag is one step').toBe(undoBefore + 1);
    await savedAll(page, itemId);
    expect((await dbInks(app, itemId)).length, 'the library holds the strokes as deleted').toBe(0);
    expect((await annotationRows(app, itemId)).filter((r) => r.type === 'ink' && r.deletedAt !== null), 'both rows are kept, deleted').toHaveLength(2);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).map((r) => r.id).sort()).toEqual([a, c].sort());
    // The undo of a drag rings every stroke it brings back (spec 7.5), not the first only.
    await expect(page.locator('.pdfViewer .annot-ring.is-flash')).toHaveCount(2);
    // The same drag took the strokes and left the highlight, the underline and the note: that is the positive control of N10.
    // A press alone with the eraser takes the stroke under it and no other.
    await page.mouse.click(b.x + 160, b.y + 340);
    await expect.poll(async () => (await inks(page, itemId)).map((r) => r.id)).toEqual([c]);
    // A press on a highlight with nothing under it changes nothing.
    await page.mouse.click(b.x + (hlBox.left + hlBox.right) / 2, b.y + (hlBox.top + hlBox.bottom) / 2);
    await page.waitForTimeout(200);
    expect((await recsOf(page, itemId)).length).toBe(4);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(2);
  } finally {
    await app.close();
  }
});

test('the eraser walks its path: a quick drag with two samples a long way apart still takes a thin stroke between them', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await plant(page, itemId, revisionId, [{ type: 'ink', color: 2, size: 1, points: [[300, 300], [300, 360]] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const b = (await pageBox(page))!;
    await toolKey(page, 'e');
    // Two samples a long way apart with the stroke between them: the path is walked, not sampled.
    await page.mouse.move(b.x + 200, b.y + 330);
    await page.mouse.down();
    await page.mouse.move(b.x + 400, b.y + 330);
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
  } finally {
    await app.close();
  }
});

test('carry-over 13: the pop-over dialog is named by its mark\'s type, and a note\'s first save is said in the stage\'s polite live region', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [ink, hl, ul] = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 2, size: 3, points: [[200, 300], [240, 320], [280, 310], [320, 350]] },
      { type: 'highlight', color: 1, words: [0, 3] },
      { type: 'underline', color: 4, words: [12, 15] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(3);
    const b = (await pageBox(page))!;
    const stroke = (await drawn(page)).find((d) => d.id === ink)!;
    await page.mouse.click(b.x + stroke.points![1]![0], b.y + stroke.points![1]![1]);
    await expect(page.getByRole('dialog', { name: '펜' })).toBeVisible();
    await openPopOf(page, hl!);
    await expect(page.getByRole('dialog', { name: '하이라이트' })).toBeVisible();
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    await openPopOf(page, ul!);
    await expect(page.getByRole('dialog', { name: '밑줄' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await page.mouse.click(b.x + b.width - 34, b.y + 120);
    await expect(page.getByRole('dialog', { name: '노트' })).toBeVisible();
    await expect(page.getByTestId('pdf-said')).toHaveText('');
    await page.keyboard.type('첫 글자', { delay: 10 });
    await expect(page.getByTestId('pdf-said')).toHaveText(/^노트를 저장했습니다/);
    await page.keyboard.type(' 더', { delay: 10 });
    await page.waitForTimeout(700);
    await expect(page.getByTestId('pdf-said')).toHaveText(/^노트를 저장했습니다/);
  } finally {
    await app.close();
  }
});

test('screens for the design critique (T14): a stroke being drawn, the stroke saved, the three sizes, the eraser over a stroke, a stroke erased and its undo, a long stroke saved while it is drawn', async ({}, testInfo) => {
  test.skip(T14_SHOTS === undefined, 'written only for the critique (LEARN_T14_SHOTS)');
  const { app, page, itemId } = await open(testInfo);
  const shoot = async (name: string, before?: () => Promise<void>) => {
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      });
      await before?.();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(T14_SHOTS!, `${name}-${theme}.png`) });
    }
    await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
  };
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    // While drawing: the canvas holds the stroke, nothing is saved.
    const live = wave(b.x + 90, b.y + 200, 10, 36, 26);
    await page.mouse.move(live[0]![0], live[0]![1]);
    await page.mouse.down();
    for (const [x, y] of live.slice(1, 8)) await page.mouse.move(x, y, { steps: 5 });
    await shoot('pen-drawing');
    for (const [x, y] of live.slice(8)) await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    await page.mouse.move(1439, 899);
    await shoot('pen-saved');
    // The three sizes, three colours.
    for (const [size, color, y] of [['가늘게', '빨강', 330], ['보통', '초록', 380], ['굵게', '자홍', 430]] as const) {
      await penLook(page, { color, size });
      await drag(page, wave(b.x + 90, b.y + y, 8, 30, 12));
    }
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(4);
    await page.mouse.move(1439, 899);
    await shoot('pen-sizes');
    // The eraser over a stroke, the button not down: its ring on the stroke it would take.
    await toolKey(page, 'e');
    await page.mouse.move(b.x + 150, b.y + 392);
    await shoot('eraser-cursor');
    // A drag erases the second and third stroke; the step, and its undo.
    await page.mouse.move(b.x + 80, b.y + 385);
    await page.mouse.down();
    await page.mouse.move(b.x + 340, b.y + 395, { steps: 12 });
    await page.mouse.move(b.x + 340, b.y + 440, { steps: 4 });
    await page.mouse.move(b.x + 80, b.y + 440, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(2);
    await page.mouse.move(1439, 899);
    await shoot('eraser-erased');
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(4);
    await shoot('eraser-undone');
    // A long stroke after its first saves: still on the canvas, saved in pieces.
    await toolKey(page, 'p');
    const long = wave(b.x + 90, b.y + 560, 24, 24, 24);
    await page.mouse.move(long[0]![0], long[0]![1]);
    await page.mouse.down();
    let i = 1;
    const t0 = Date.now();
    while (Date.now() - t0 < 1_300 && i < long.length - 4) {
      await page.mouse.move(long[i]![0], long[i]![1], { steps: 2 });
      i += 1;
      await page.waitForTimeout(60);
    }
    await expect.poll(async () => (await dbInks(app, itemId)).length, { timeout: 3_000 }).toBe(5);
    await shoot('long-stroke-saving');
    await page.mouse.up();
    await savedAll(page, itemId);
    await page.mouse.move(1439, 899);
    await shoot('long-stroke-saved');
    // The carry-over: the pop-over of a stroke named 펜.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape'); // back to the select tool
    const stroke = (await drawn(page)).find((d) => d.type === 'ink')!;
    await page.mouse.click(b.x + stroke.points![1]![0], b.y + stroke.points![1]![1]);
    await expect(page.getByRole('dialog', { name: '펜' })).toBeVisible();
    await page.mouse.move(1439, 899);
    await shoot('pen-popover');
  } finally {
    await app.close();
  }
});

test('the eraser\'s ghost: what the drag has passed over is drawn faded and dashed, the lift deletes it, esc and a cancelled pointer bring it back whole, and a stroke is cut to its page when it is saved', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [a] = await plant(page, itemId, revisionId, [{ type: 'ink', color: 2, size: 2, points: [[200, 300], [240, 340], [280, 300], [320, 340]] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const b = (await pageBox(page))!;
    const ghost = page.locator(`.pdfViewer path[data-annot-id="${a}"].is-going`);
    await toolKey(page, 'e');
    // esc in the middle of a drag: the ghost is whole again, nothing is deleted at the lift.
    await page.mouse.move(b.x + 160, b.y + 320);
    await page.mouse.down();
    await page.mouse.move(b.x + 260, b.y + 320, { steps: 8 });
    await expect(ghost).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(ghost).toHaveCount(0);
    expect(await page.locator(`.pdfViewer path[data-annot-id="${a}"]`).evaluate((p) => [getComputedStyle(p).opacity, p.getAttribute('stroke-dasharray')])).toEqual(['1', null]);
    await page.mouse.move(b.x + 300, b.y + 320, { steps: 4 });
    await expect(ghost).toHaveCount(0);
    await page.mouse.up();
    expect((await inks(page, itemId)).length).toBe(1);
    expect(await toolOf(page, itemId), 'esc also put the tool down, as it does outside a drag').toBe('select');
    // A pointer that is cancelled in the middle of a drag: the same.
    await toolKey(page, 'e');
    await page.evaluate(() => {
      (window as unknown as { __pid: number }).__pid = -1;
      document.querySelector('.pdfViewer')!.addEventListener('pointerdown', (e) => ((window as unknown as { __pid: number }).__pid = (e as PointerEvent).pointerId), { once: true, capture: true });
    });
    await page.mouse.move(b.x + 160, b.y + 320);
    await page.mouse.down();
    await page.mouse.move(b.x + 260, b.y + 320, { steps: 8 });
    await expect(ghost).toHaveCount(1);
    await page.evaluate(() => {
      const id = (window as unknown as { __pid: number }).__pid;
      document.querySelector('.pdfViewer')!.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, bubbles: true }));
    });
    await expect(ghost).toHaveCount(0);
    expect((await inks(page, itemId)).length, 'nothing was deleted').toBe(1);
    await page.mouse.up();
    // The lift of a drag that stays: the ghost is gone with the stroke.
    await page.mouse.move(b.x + 160, b.y + 320);
    await page.mouse.down();
    await page.mouse.move(b.x + 260, b.y + 320, { steps: 8 });
    await expect(ghost).toHaveCount(1);
    // The saved drawing is cut to the page as the live canvas is: the ink layer clips.
    expect(await page.locator('.pdfViewer .learn-annot-ink').first().evaluate((el) => getComputedStyle(el).overflow)).toBe('hidden');
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
    await expect(page.locator(`.pdfViewer path[data-annot-id="${a}"]`)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('screens for the design critique (T14, fix round): the live stroke pressed under each theme, the eraser\'s ghost beside a highlight, the cursor, the sepia page, the page edge, curves at 100 % and 400 %, the pen limit', async ({}, testInfo) => {
  test.skip(T14_SHOTS === undefined, 'written only for the critique (LEARN_T14_SHOTS)');
  test.setTimeout(360_000);
  const { app, page, itemId, revisionId } = await open(testInfo);
  const theme = async (t: 'light' | 'dark') => {
    await page.evaluate((x) => window.learn.prefs.set({ theme: x }), t);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(t === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
  };
  const snap = async (name: string, t: 'light' | 'dark') => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(T14_SHOTS!, `${name}-${t}.png`) });
  };
  /** One scene in each theme: the theme is set first, then `scene` runs (it presses, draws and calls `snap`) and leaves the page as it found it. */
  const both = async (name: string, scene: (snap: () => Promise<void>, t: 'light' | 'dark') => Promise<void>) => {
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await scene(() => snap(name, t), t);
    }
    await theme('light');
  };
  const undoAll = async () => {
    while ((await stateOf(page, itemId)).undo > 0) await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(0);
  };
  const useTool = async (key: string, tool: string) => {
    if ((await toolOf(page, itemId)) !== tool) await toolKey(page, key);
    expect(await toolOf(page, itemId)).toBe(tool);
  };
  const noFocus = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  try {
    const b = (await pageBox(page))!;
    // 1. The live stroke, pressed under the theme in force: the dark page's ink from the first frame.
    await useTool('p', 'pen');
    await both('pen-drawing', async (shoot) => {
      const w = wave(b.x + 90, b.y + 210, 10, 36, 26);
      await page.mouse.move(w[0]![0], w[0]![1]);
      await page.mouse.down();
      for (const [x, y] of w.slice(1, 8)) await page.mouse.move(x, y, { steps: 5 });
      await shoot();
      for (const [x, y] of w.slice(8)) await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.up();
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
      await page.mouse.move(1439, 899);
      await savedAll(page, itemId);
      await snap('pen-saved', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await undoAll();
    });
    // 2. The eraser mid-drag with a highlight under the path: the ghost of two strokes, the highlight whole.
    await page.keyboard.press('Escape');
    const [s1, s2, , hl] = await plant(page, itemId, revisionId, [
      { type: 'ink', color: 2, size: 2, points: [[120, 420], [160, 460], [200, 420], [240, 460], [280, 420]] },
      { type: 'ink', color: 4, size: 3, points: [[120, 480], [160, 520], [200, 480], [240, 520], [280, 480]] },
      { type: 'ink', color: 3, size: 1, points: [[120, 540], [160, 580], [200, 540], [240, 580], [280, 540]] },
      { type: 'highlight', color: 1, words: [6, 12] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(4);
    const hlBox = (await drawn(page)).find((d) => d.id === hl)!.box;
    await both('eraser-erasing', async (shoot) => {
      await useTool('e', 'eraser');
      await noFocus();
      await page.mouse.move(b.x + 100, b.y + (hlBox.top + hlBox.bottom) / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + 300, b.y + (hlBox.top + hlBox.bottom) / 2, { steps: 8 });
      await page.mouse.move(b.x + 300, b.y + 440, { steps: 6 });
      await page.mouse.move(b.x + 110, b.y + 440, { steps: 8 });
      await page.mouse.move(b.x + 110, b.y + 500, { steps: 4 });
      await page.mouse.move(b.x + 290, b.y + 500, { steps: 8 });
      await expect(page.locator('.pdfViewer path.is-going')).toHaveCount(2);
      await shoot();
      await page.mouse.up();
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
      await snap('eraser-erased', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await runMenuCommand(app, 'edit.undo');
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(3);
      await expect(page.locator('.pdfViewer .annot-ring.is-flash')).toHaveCount(2);
      await page.mouse.move(1439, 899);
      await snap('eraser-undone', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await page.waitForTimeout(1_700);
      await page.keyboard.press('Escape');
    });
    // 3. The cursor over a thick stroke, drawn at the pointer (a screenshot does not carry the system's): no focus ring on the stage.
    await both('eraser-cursor', async (shoot) => {
      await useTool('e', 'eraser');
      await noFocus();
      const at = { x: b.x + 160, y: b.y + 520 - 9 };
      await page.mouse.move(at.x, at.y);
      await page.evaluate(({ x, y }) => {
        const el = document.querySelector('.pdfViewer .page')!;
        const url = getComputedStyle(el).cursor.match(/url\("([^"]+)"\)/)![1]!;
        const d = document.createElement('div');
        d.id = 'fake-cursor';
        d.style.cssText = `position:fixed;left:${x - 8}px;top:${y - 8}px;width:16px;height:16px;z-index:99999;pointer-events:none;background:url("${url}")`;
        document.body.append(d);
      }, at);
      await shoot();
      await page.evaluate(() => document.getElementById('fake-cursor')?.remove());
    });
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await undoAll();
    // 4. The sepia page: the live stroke, the saved one, and the ghost.
    await setPageColor(app, 'Sepia');
    await both('sepia-pen', async (shoot) => {
      await useTool('p', 'pen');
      const w = wave(b.x + 90, b.y + 300, 9, 36, 26);
      await page.mouse.move(w[0]![0], w[0]![1]);
      await page.mouse.down();
      for (const [x, y] of w.slice(1)) await page.mouse.move(x, y, { steps: 5 });
      await shoot();
      await page.mouse.up();
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
      await useTool('e', 'eraser');
      await noFocus();
      await page.mouse.move(b.x + 80, b.y + 300);
      await page.mouse.down();
      await page.mouse.move(b.x + 250, b.y + 300, { steps: 8 });
      await expect(page.locator('.pdfViewer path.is-going')).toHaveCount(1);
      await snap('sepia-ghost', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await page.mouse.up();
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(0);
      await runMenuCommand(app, 'edit.undo');
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
      await page.mouse.move(1439, 899);
      await snap('sepia-saved', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await undoAll();
      await page.getByTestId('pdf-stage').focus();
      await page.keyboard.press('Escape');
    });
    await setPageColor(app, 'Original');
    // 5. A thick stroke dragged out over the page's right edge: live, held outside, and saved (clipped to the page).
    await penLook(page, { size: '굵게', color: '파랑' });
    await both('page-edge', async (shoot) => {
      await useTool('p', 'pen');
      const y = b.y + 640;
      await page.mouse.move(b.x + b.width - 120, y);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width - 30, y + 30, { steps: 6 });
      await page.mouse.move(b.x + b.width + 25, y - 10, { steps: 6 });
      await page.mouse.move(b.x + b.width - 40, y - 50, { steps: 6 });
      await page.mouse.move(b.x + b.width + 30, y - 70, { steps: 6 });
      await shoot();
      await page.mouse.up();
      await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
      await page.mouse.move(1439, 899);
      await snap('page-edge-saved', (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light');
      await undoAll();
      await page.getByTestId('pdf-stage').focus();
      await page.keyboard.press('Escape');
    });
    await penLook(page, { size: '보통', color: '노랑' });
    // 6. Curves like the mockup's: a loop and an arrow at moderate speed, at 100 % and at 400 %, live and saved.
    for (const zoom of [1, 4] as const) {
      await setPdfZoom(page, zoom);
      await page.waitForTimeout(600);
      const sc = (await page.locator('.pdf-scroll').boundingBox())!;
      const cx = sc.x + sc.width / 2;
      const cy = sc.y + sc.height / 2;
      const r = zoom === 1 ? 70 : 150;
      await both(`curve-${zoom * 100}`, async (shoot, t) => {
        await useTool('p', 'pen');
        // A circle in 60 chords a lap and a half, with the pointer at about 60 Hz: one move a frame.
        const pts: Array<[number, number]> = Array.from({ length: 70 }, (_, i) => [cx + r * Math.cos((i / 40) * Math.PI * 2 + 3.6) * (1 - i / 220), cy + r * Math.sin((i / 40) * Math.PI * 2 + 3.6) * (1 - i / 220)]);
        await page.mouse.move(pts[0]![0], pts[0]![1]);
        await page.mouse.down();
        for (const [x, y] of pts.slice(1)) {
          await page.mouse.move(x, y);
          await page.waitForTimeout(8);
        }
        await shoot();
        await page.mouse.up();
        await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
        await page.mouse.move(1439, 899);
        await snap(`curve-${zoom * 100}-saved`, t);
        await undoAll();
        await page.getByTestId('pdf-stage').focus();
        await page.keyboard.press('Escape');
      });
    }
    await setPdfZoom(page, 'auto');
    // 7. The pen's limit: an item that holds 1,000,000 pen points takes no more, and says so.
    await seedAnnotations(app, itemId, { ink: { strokes: 250, points: 4000 }, pages: 1 });
    await page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { reload(i: string): Promise<void> } } }).__learnAnnotations.getState().reload(id), itemId);
    await expect.poll(async () => (await recsOf(page, itemId)).length).toBe(250);
    await both('pen-limit', async (shoot) => {
      await useTool('p', 'pen');
      await drag(page, wave(b.x + 90, b.y + 700, 5, 40, 20));
      await expect(page.getByTestId('annotation-pen-limit')).toBeVisible();
      await page.mouse.move(1439, 899);
      await shoot();
      await page.getByTestId('annotation-pen-limit').getByRole('button').first().click().catch(() => undefined);
    });
  } finally {
    await app.close();
  }
});

test('Task 13 carry: a record that changes under its open pop-over refreshes the note field (an undo, another window); while the field has the focus the draft stays and the newer text is offered', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    await openPopOf(page, hl!);
    await noteField(page).click();
    await page.keyboard.type('첫 글', { delay: 20 });
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('첫 글');
    await savedAll(page, itemId);
    await expect(page.getByTestId('annot-pop-newer')).toHaveCount(0);
    // An undo while the field is not being used: the field shows what the record says now (nothing from this pop-over came back as news).
    await page.getByTestId('pdf-stage').focus();
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(async () => (await recsOf(page, itemId))[0]!.body.comment).toBe('');
    await expect(noteField(page)).toHaveValue('');
    await expect(page.getByTestId('annot-pop-newer')).toHaveCount(0);
    // A change made elsewhere (the store is told as another window's save would tell it) while nobody types: taken into the field.
    const elsewhere = (text: string) => page.evaluate(([id, rid, body]) => (window as unknown as AnnWin).__learnAnnotations!.getState().act(id!, [{ kind: 'update', id: rid, body: { comment: body } }], { when: 'now', undo: false }), [itemId, hl!, text] as const);
    await elsewhere('다른 창의 글');
    await expect(noteField(page)).toHaveValue('다른 창의 글');
    await expect(page.getByTestId('annot-pop-newer')).toHaveCount(0);
    // While the field has the focus (a typist): the draft stays, the newer text is a notice, one button takes it.
    await noteField(page).click();
    await page.keyboard.type('!', { delay: 20 });
    await expect(noteField(page)).toHaveValue('다른 창의 글!');
    await savedAll(page, itemId);
    await elsewhere('더 새로운 글');
    await expect(page.getByTestId('annot-pop-newer-text')).toHaveText('더 새로운 글');
    await expect(noteField(page)).toHaveValue('다른 창의 글!');
    await expect(noteField(page)).toBeFocused();
    await page.getByTestId('annot-pop-newer-take').click();
    await expect(noteField(page)).toHaveValue('더 새로운 글');
    await expect(page.getByTestId('annot-pop-newer')).toHaveCount(0);
    // Closing with the draft taken writes nothing more than the store already has.
    await page.keyboard.press('Escape');
    await expect(popOf(page)).toHaveCount(0);
    expect((await recsOf(page, itemId))[0]!.body.comment).toBe('더 새로운 글');
  } finally {
    await app.close();
  }
});

test('R-X16: a note typed a moment before its item is trashed is stored first; restored, the note is there (spec 7.2, the trash row)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).length).toBe(1);
    await savedAll(page, itemId);
    // The 500 ms debounce is held, so "within 500 ms" is not a race against the machine: the change is in memory only, until the trash asks for it.
    await page.evaluate(() => {
      const w = window as unknown as { __held: Array<() => void>; __setTimeout: typeof setTimeout };
      w.__held = [];
      w.__setTimeout = window.setTimeout;
      window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === 500 ? (w.__held.push(() => fn(...(rest as []))), 0) : w.__setTimeout(fn, ms, ...rest))) as typeof setTimeout;
    });
    try {
      await page.evaluate(([id, rid]) => (window as unknown as AnnWin).__learnAnnotations!.getState().act(id!, [{ kind: 'update', id: rid, body: { comment: '휴지통 직전의 글' } }], { when: 'debounce', undo: true } as never), [itemId, hl!] as const);
      expect((await stateOf(page, itemId)).save.unsaved).toBe(1);
      expect(JSON.stringify((await annotationRows(app, itemId))[0]!.body ?? ''), 'not stored yet').not.toContain('휴지통 직전의 글');
      await libraryTab(page).click();
      await rowByTitle(page, 'paragraphs').click();
      await runMenuCommand(app, 'item.trash');
      await expect(page.getByTestId('trash-undo')).toContainText('휴지통으로 옮겼습니다');
      expect(JSON.stringify((await annotationRows(app, itemId))[0]!.body), 'stored before the item left').toContain('휴지통 직전의 글');
    } finally {
      await page.evaluate(() => {
        const w = window as unknown as { __held?: Array<() => void>; __setTimeout?: typeof setTimeout };
        if (w.__setTimeout) window.setTimeout = w.__setTimeout;
        for (const run of w.__held ?? []) run();
      });
    }
    expect(await page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), itemId)).toMatchObject({ ok: true, data: 1 });
    await expect.poll(async () => (await recsOf(page, itemId))[0]?.body.comment).toBe('휴지통 직전의 글');
    const rows = (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.body)).toContain('휴지통 직전의 글');
  } finally {
    await app.close();
  }
});

/** Holds the 500 ms debounce of the page's annotation store (window.setTimeout with 500 ms is kept, not run), so "within 500 ms" is not a race. */
const holdDebounce = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __held: Array<() => void>; __setTimeout: typeof setTimeout };
    w.__held = [];
    w.__setTimeout = window.setTimeout;
    window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === 500 ? (w.__held.push(() => fn(...(rest as []))), 0) : w.__setTimeout(fn, ms, ...rest))) as typeof setTimeout;
  });
const releaseDebounce = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __held?: Array<() => void>; __setTimeout?: typeof setTimeout };
    if (w.__setTimeout) window.setTimeout = w.__setTimeout;
    for (const run of w.__held ?? []) run();
  });
const setComment = (page: Page, itemId: string, id: string, comment: string) =>
  page.evaluate(([i, r, c]) => (window as unknown as AnnWin).__learnAnnotations!.getState().act(i!, [{ kind: 'update', id: r, body: { comment: c } }], { when: 'debounce', undo: true } as never), [itemId, id, comment] as const);

test('final review I2: a note whose save lands after its item went to the trash is refused for good and set aside, not sent again; the trashed tab shows the failed chip with the trash as its cause, and at quit the sheet\'s 임시 내보내기 writes the note', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await page.mouse.click(b.x + b.width - 34, b.y + 120);
    await expect(noteField(page)).toBeFocused();
    // The 500 ms debounce is held: the note is typed and in memory only, when its item goes to the trash.
    await holdDebounce(page);
    const restoreButton = page.getByTestId('reader-trashed-restore');
    let restoreX = -1;
    try {
      await page.keyboard.type('휴지통 뒤에 닿은 노트', { delay: 20 });
      await expect.poll(async () => (await recsOf(page, itemId))[0]?.body.text).toBe('휴지통 뒤에 닿은 노트');
      expect((await stateOf(page, itemId)).save.unsaved).toBe(1);
      // Through main, not the menu (the menu sends the notes first, R-X16): the save comes after the trash, as one does after a flush that ran out of its 3 s.
      expect(await trashItems(page, [itemId])).toBe(1);
      await expect(page.getByTestId('reader-trashed')).toBeVisible();
      restoreX = (await restoreButton.boundingBox())!.x;
    } finally {
      await releaseDebounce(page);
    }
    await expect.poll(async () => (await annotationSaves(app)).failed, { message: 'main refused the save' }).toBe(1);
    const chip = page.getByTestId('trashed-chip-line').getByTestId('save-chip');
    await expect(chip).toHaveAttribute('data-state', 'failed');
    await expect(chip).toHaveText('저장하지 못함');
    // Its own line outside the notice (and so outside the notice's status): the buttons did not move when it came.
    await expect(page.getByTestId('reader-trashed').getByTestId('save-chip')).toHaveCount(0);
    expect((await restoreButton.boundingBox())!.x).toBe(restoreX);
    // The reader's probe went with the reader: the store itself says what it keeps.
    const saveOf = () => page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { save: { refused: number; unsaved: number } }> } } }).__learnAnnotations.getState().items[id]!.save, itemId);
    await expect.poll(saveOf).toMatchObject({ refused: 1, unsaved: 1 });
    expect(await annotationRows(app, itemId)).toEqual([]);
    await chip.click();
    await expect(page.getByTestId('save-panel-cause')).toHaveText('이\u00a0자료가 휴지통에 있어 저장할 수 없습니다. 복원하면 다시 저장합니다.');
    await expect(page.getByTestId('save-panel-kept')).toHaveText('저장하지 못한 필기\u00a01개는 이\u00a0창을 닫기 전까지 남아 있습니다.');
    // The trashed variant: 임시 내보내기 and 복원 (primary, focused); no 다시 시도, which cannot work while the item is in the trash.
    await expect(page.getByTestId('save-export')).toBeVisible();
    await expect(page.getByTestId('save-restore')).toHaveText('복원');
    await expect(page.getByTestId('save-restore')).toBeFocused();
    await expect(page.getByTestId('save-retry')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('save-panel')).toHaveCount(0);
    // A retry of the store (the chip goes and comes back) moves nothing either.
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.getState().retry(id), itemId);
    await expect.poll(async () => (await annotationSaves(app)).failed, { message: 'main refused the resend' }).toBe(2);
    await expect(chip).toHaveAttribute('data-state', 'failed');
    expect((await restoreButton.boundingBox())!.x).toBe(restoreX);
    // Set aside, not sent again by itself: longer than the 2 s after which a failure that may pass is sent once more (the positive control is AC06's "two failed saves").
    await page.waitForTimeout(2_500);
    expect((await annotationSaves(app)).failed).toBe(2); // the first, and the store's own retry above
    // At quit: the sheet, and its 임시 내보내기 writes the note, under the trashed item's stored title.
    const out = testInfo.outputPath('trashed-unsaved.json');
    await stubSaveDialog(app, out);
    const quit = () => app.evaluate(({ app: electronApp }) => electronApp.quit());
    const first = await expectWindow(app, 'sheet', quit);
    await expect(first.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'unsavedAnnotations');
    await expect(first.getByTestId('unsaved-title')).toHaveText('필기 1개를 저장하지 못했습니다');
    const again = await expectWindow(app, 'sheet', async () => {
      await first.getByTestId('unsaved-export').click().catch(() => {});
    });
    await expect.poll(() => fs.existsSync(out)).toBe(true);
    const file = JSON.parse(fs.readFileSync(out, 'utf8')) as { format: string; item: { id: string }; ops: Array<{ op: string; annotation?: { type: string; body: { text: string } } }> };
    expect(file).toMatchObject({ format: 'learn-unsaved-annotations', item: { id: itemId } });
    expect(file.ops).toMatchObject([{ op: 'create', annotation: { type: 'note', body: { text: '휴지통 뒤에 닿은 노트' } } }]);
    const exited = app.waitForEvent('close');
    await again.getByTestId('unsaved-quit').click().catch(() => {});
    await exited;
  } finally {
    await app.close().catch(() => {});
  }
});

test('final review critique 2: on the trashed tab the pop-over\'s 복원 restores the item and the set-aside note is saved (no 다시 시도 there); the chip has the trash-specific tip', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await page.mouse.click(b.x + b.width - 34, b.y + 120);
    await expect(noteField(page)).toBeFocused();
    await holdDebounce(page);
    try {
      await page.keyboard.type('복원으로 저장될 노트', { delay: 20 });
      await expect.poll(async () => (await recsOf(page, itemId))[0]?.body.text).toBe('복원으로 저장될 노트');
      expect(await trashItems(page, [itemId])).toBe(1);
      await expect(page.getByTestId('reader-trashed')).toBeVisible();
    } finally {
      await releaseDebounce(page);
    }
    const chip = page.getByTestId('trashed-chip-line').getByTestId('save-chip');
    await expect(chip).toHaveAttribute('data-state', 'failed');
    await expect(chip).toHaveAttribute('aria-label', '저장하지 못함. 필기를 저장하지 못했습니다 — 자료가 휴지통에 있습니다');
    expect(await annotationRows(app, itemId)).toEqual([]);
    await chip.click();
    await expect(page.getByTestId('save-restore')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('reader-trashed')).toHaveCount(0);
    await expect.poll(async () => (await annotationRows(app, itemId)).length, { message: 'the set-aside note is sent again once the item is back' }).toBe(1);
    await expect.poll(() => page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { save: { refused: number; unsaved: number } }> } } }).__learnAnnotations.getState().items[id]!.save, itemId)).toMatchObject({ unsaved: 0, refused: 0 });
  } finally {
    await app.close().catch(() => {});
  }
});

test('spec 7.8: closing a tab sends its annotations first (tab.close waits), then closes and lets go of the item\'s store', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).length).toBe(1);
    await savedAll(page, itemId);
    await holdDebounce(page);
    try {
      await setComment(page, itemId, hl!, '탭을 닫기 직전의 글');
      expect((await stateOf(page, itemId)).save.unsaved).toBe(1);
      expect(JSON.stringify((await annotationRows(app, itemId))[0]!.body)).not.toContain('탭을 닫기 직전의 글');
      await runMenuCommand(app, 'tab.close');
      await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
      expect(JSON.stringify((await annotationRows(app, itemId))[0]!.body), 'stored before the tab went').toContain('탭을 닫기 직전의 글');
    } finally {
      await releaseDebounce(page);
    }
    // Nothing was left to send: the window's store let go of the item (spec 7.1).
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.getState().items[id] === undefined, itemId)).toBe(true);
  } finally {
    await app.close();
  }
});

test('spec 7.8: a quit over annotations not yet sent sends them first and quits; nothing is asked (R-X28: unsaved is for what could not be sent)', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const ud = testInfo.outputPath('userdata');
  let { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).length).toBe(1);
    await savedAll(page, itemId);
    await holdDebounce(page);
    await setComment(page, itemId, hl!, '끝내기 직전의 글');
    expect((await stateOf(page, itemId)).save.unsaved).toBe(1);
    const exited = app.waitForEvent('close');
    await app.evaluate(({ app: electronApp }) => electronApp.quit());
    await exited;
    ({ app, page } = await launch(lib, ud, { env: UNSET, colorScheme: null }));
    expect(JSON.stringify((await annotationRows(app, itemId))[0]!.body)).toContain('끝내기 직전의 글');
  } finally {
    await app.close().catch(() => {});
  }
});

test('spec 7.8, R-X28: a quit over annotations that cannot be saved stops behind a sheet carrying their count; leaving it unanswered keeps the app, and the gate says why', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const [hl] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [2, 5] }]);
    await expect.poll(async () => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).length).toBe(1);
    await savedAll(page, itemId);
    // The call, its retry after 2 s and the flush of the quit: three failures, so nothing is stored and the chip's state is failed.
    await failAnnotationSaves(app, 3, 'DISK_FULL');
    await page.evaluate(([i, r]) => (window as unknown as AnnWin).__learnAnnotations!.getState().act(i!, [{ kind: 'update', id: r!, body: { comment: '저장되지 않을 글' } }], { when: 'now', undo: true }), [itemId, hl!] as const);
    await expect.poll(async () => (await stateOf(page, itemId)).save.state, { timeout: 10_000 }).toBe('failed');
    expect(await page.evaluate(() => (window as unknown as { __learnUnsaved?: () => unknown }).__learnUnsaved?.())).toMatchObject({ count: 1, items: [{ itemId }] });
    const sheet = await expectWindow(app, 'sheet', () => app.evaluate(({ app: electronApp }) => electronApp.quit()));
    // Whatever draws the sheet (its page comes with the sheet component), one that closes unanswered is a 취소: nothing quits.
    await sheet.waitForLoadState();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && /[?&]window=sheet\b/.test(w.webContents.getURL()) && w.isVisible()).forEach((w) => w.close()));
    await expect.poll(() => app.evaluate(() => (globalThis as { __learnEditFlushLog?: unknown[] }).__learnEditFlushLog ?? [])).toEqual([{ action: 'quit', result: 'unsaved', choice: 'cancel' }]);
    expect((await stateOf(page, itemId)).save.unsaved, 'still held in the window').toBe(1);
    await expect(page.getByTestId('pdf-viewer')).toBeVisible();
  } finally {
    await app.close().catch(() => {});
  }
});

/** The extent (CSS px) of what a canvas has painted: the box of its pixels with any alpha, in the window's own px. */
const paintedExtent = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const c = document.querySelector<HTMLCanvasElement>(sel)!;
    const k = c.width / c.getBoundingClientRect().width;
    const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3]! > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
  }, selector);

test('M1 (Task 21E): what is drawn is what is kept — a zig-zag drawn by interpolated moves has the same extent live on the canvas and saved on the page (within 1 px)', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    // Nine vertices 24 px apart, 39 px from peak to trough, each leg walked in eight moves: the stroke the saved points keep as its vertices only.
    const zig = wave(b.x + 90, b.y + 300, 9, 24, 19.5);
    await page.mouse.move(zig[0]![0], zig[0]![1]);
    await page.mouse.down();
    for (const [x, y] of zig.slice(1)) await page.mouse.move(x, y, { steps: 8 });
    await page.waitForTimeout(150); // the last frame is painted
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
    const live = await paintedExtent(page, '.pdfViewer canvas.learn-annot-live');
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    await savedAll(page, itemId);
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0);
    // The saved path's box is its geometry; the canvas extent has the line's width in it: the saved box and its line width are compared with the canvas.
    const saved = await page.evaluate(() => {
      const path = document.querySelector<SVGPathElement>('.pdfViewer .learn-annot-ink path')!;
      const svg = path.ownerSVGElement!;
      const k = svg.getBoundingClientRect().width / Number(svg.getAttribute('viewBox')!.split(' ')[2]);
      const r = path.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(path).strokeWidth) * k;
      return { w: r.width + line, h: r.height + line, line, geometryH: r.height };
    });
    expect(Math.abs(saved.h - live.h), `the height: live ${live.h.toFixed(1)} px, saved ${saved.h.toFixed(1)} px`).toBeLessThan(1.5);
    expect(Math.abs(saved.w - live.w), `the width: live ${live.w.toFixed(1)} px, saved ${saved.w.toFixed(1)} px`).toBeLessThan(1.5);
    expect(saved.geometryH, 'the saved stroke keeps the 39 px of the zig-zag').toBeGreaterThan(38.5);
  } finally {
    await app.close();
  }
});

test('M1 past 500 points (Task 21I, review I1): a zig-zag of 1,500 interpolated points looks the same live and saved, in every window along it, across the seams where the live canvas keeps its settled part', async ({}, testInfo) => {
  const { app, page, itemId } = await open(testInfo);
  try {
    const b = (await pageBox(page))!;
    await toolKey(page, 'p');
    await page.mouse.move(2, 2);
    // Sixty vertices 10 px apart and 39 px from peak to trough, each leg walked in 25 moves: 1,500 points, three commits of the live canvas (at 501, 802 and 1,103 points).
    const zig = wave(b.x + 60, b.y + 560, 61, 10, 19.5);
    const clip = { x: b.x + 40, y: b.y + 520, width: 10 * 60 + 40, height: 80 };
    await page.mouse.move(zig[0]![0], zig[0]![1]);
    await page.mouse.down();
    for (const [x, y] of zig.slice(1)) await page.mouse.move(x, y, { steps: 25 });
    await page.waitForTimeout(250);
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(1);
    const live = await canvasMask(page, '.pdfViewer canvas.learn-annot-live', clip);
    await page.mouse.up();
    await expect.poll(async () => (await inks(page, itemId)).length).toBe(1);
    await savedAll(page, itemId);
    await expect(page.locator('.pdfViewer canvas.learn-annot-live')).toHaveCount(0);
    await page.mouse.move(2, 2);
    const saved = await savedPathMask(page, '.pdfViewer .learn-annot-ink path', clip);
    const windows = windowsOfDifference(live, saved, 60);
    for (const w of windows) expect(w.differ / Math.max(1, w.ink), `the window at ${w.x} px: ${w.differ} pixels differ of ${w.ink} of ink`).toBeLessThan(0.2);
    expect(windows.filter((w) => w.ink > 200).length, 'the stroke fills the windows').toBeGreaterThanOrEqual(8);
  } finally {
    await app.close();
  }
});

test('find matches over a highlight stay legible on white, sepia and dark pages, and the current one stands out more than the others (Task 21I, review I3)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 3, words: [20, 30] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(1);
    const span = await spanOf(page, 0, [22, 23]);
    const word = await page.evaluate(async ([f, t]) => (await window.__learnPdf!.pageText(0)).slice(f!, t), [span.from, span.to] as const);
    await page.getByTestId('pdf-find').click();
    await page.getByTestId('pdf-find-field').getByRole('searchbox').fill(word);
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('.textLayer .highlight').length)).toBeGreaterThan(0);
    const current = page.locator('.textLayer .highlight.selected').first();
    await expect(current).toBeVisible();
    const others = page.locator('.textLayer .highlight:not(.selected)');
    const fill = (loc: ReturnType<typeof page.locator>) => loc.first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const alpha = (c: string) => Number(/\/\s*([\d.]+)\)/.exec(c)?.[1] ?? '1');
    const ringOf = (loc: ReturnType<typeof page.locator>) => loc.first().evaluate((el) => `${getComputedStyle(el).boxShadow}|${getComputedStyle(el).outlineStyle}`);
    if ((await others.count()) > 0) {
      expect(alpha(await fill(current)), 'the current match is the thicker fill').toBeGreaterThan(alpha(await fill(others)));
      expect(await ringOf(others), 'the others have no ring').toMatch(/^none\|none$/);
    }
    expect(await ringOf(current), 'the current one has one ring, a box-shadow, and no outline').toMatch(/ 1\.5px\|none$/);
    for (const [command, name] of [['reader.pageColorOriginal', 'white'], ['reader.pageColorSepia', 'sepia'], ['reader.pageColorDark', 'dark']] as const) {
      await runMenuCommand(app, command);
      await page.waitForTimeout(250);
      expect(await inkContrast(page, current, 3), `${name} page: the word under the current match`).toBeGreaterThanOrEqual(4.5);
      if ((await others.count()) > 0) expect(await inkContrast(page, others.first(), 3), `${name} page: the word under another match`).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await app.close();
  }
});
