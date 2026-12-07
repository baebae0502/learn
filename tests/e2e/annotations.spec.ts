// M9a Task 10 (spec 4.1–4.3, 3.2): the annotation layers on a PDF page through the real app. Records are planted in the window's store
// (the screens that make them come with Tasks 11–14), and the page's own DOM says what was drawn (window.__learnAnnotations.drawn);
// a press with the select tool picks one; an undo rings it. The shots for the design critique are written only when LEARN_T10_SHOTS names a folder.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURES, importPaths, launch, mainWindow, openItem, runMenuCommand, setPdfZoom, trashItems } from './helpers';
import { consentAndChoose } from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const UNSET = { LEARN_E2E_SETTINGS: '' };
const SHOTS = process.env['LEARN_T10_SHOTS'];

interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number }; points?: Array<[number, number]>; mark?: [number, number] }
/** What the page's E2E hook offers (window.__learnAnnotations: the store with the PDF view's probe added to it, annotations/annotationStore.ts, viewers/pdf/annotationProbe.ts). */
interface AnnWin {
  __learnAnnotations?: {
    drawn?(pageIndex: number): Drawn[];
    toPdf?(pageIndex: number, x: number, y: number): [number, number];
    state?(itemId: string): { loaded: boolean; selected: string | null; undo: number; redo: number };
    getState(): {
      act(itemId: string, ops: unknown[], opts: { when: 'now'; undo: boolean }): void;
      flushItem(itemId: string): Promise<unknown>;
      items: Record<string, { records: Map<string, { anchor: unknown; body: unknown }>; stacks: { undo: unknown[]; redo: unknown[] } } | undefined>;
    };
  };
}

type Spec =
  | { type: 'highlight' | 'underline'; color: number; words: [number, number]; comment?: string }
  | { type: 'note'; color: number; at: [number, number]; text?: string }
  | { type: 'ink'; color: number; size?: 1 | 2 | 3; points: Array<[number, number]> };

/** Opens paragraphs.pdf at 1440 × 900 (the critique's size), its pages drawn; `tutor` also gives the consent and the fake agent, so the basket takes passages. */
async function open(where: { outputPath(...p: string[]): string }, tutor = false): Promise<{ app: ElectronApplication; page: Page; itemId: string; revisionId: string }> {
  const s = await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null });
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  const [doc] = await importPaths(s.page, [PARAGRAPHS]);
  await openItem(s.page, 'paragraphs');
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
const setPageColor = async (page: Page, name: '앱 테마 따르기' | '세피아' | '어둡게' | '원본') => {
  await page.getByTestId('pdf-view-menu').click();
  await page.getByRole('menuitemradio', { name }).click();
};
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol);

/** Screens for the design critique at 1440 × 900, light and dark; never a check. */
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.mouse.move(1439, 899);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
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
      { type: 'note', color: 2, at: [box.width * 0.7, 120] },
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
    near(mark.mark![0], box.width * 0.7, 1);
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

test('the face of a highlight is the tag colour multiplied at .4 on the original and the sepia page, and the wash colour as it is at .26 on the dark one; lines and strokes take the page colour\'s ink', async ({}, testInfo) => {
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
    await setPageColor(page, '세피아');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'sepia');
    await expect.poll(async () => (await paint()).line).not.toBe(original.want.line[0]);
    const sepia = await paint();
    expect(sepia).toMatchObject({ blend: 'multiply', opacity: '0.4', fill: sepia.want.tag, line: sepia.want.line[1], path: sepia.want.path[1] });
    await setPageColor(page, '어둡게');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await expect.poll(async () => (await paint()).blend).toBe('normal');
    const dark = await paint();
    expect(dark).toMatchObject({ opacity: '0.26', fill: dark.want.washDark, line: dark.want.line[2], path: dark.want.path[2] });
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
      const b = (await pageBox(page))!;
      await page.mouse.click(b.x + x, b.y + y);
    };
    const selected = () => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations!.state!(id).selected, itemId);
    await press(...middle(hl!));
    await expect.poll(selected).toBe(hl);
    await expect(page.locator('.annot-ring')).toHaveCount(1);
    await expect(page.locator('.annot-ring')).toHaveAttribute('data-annot-id', hl!);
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
    await setPageColor(page, '어둡게');
    await expect.poll(order).toEqual(want);
    await plant(page, itemId, revisionId, [{ type: 'highlight', color: 3, words: [50, 52] }]);
    await expect.poll(async () => (await drawn(page)).length).toBe(4);
    expect(await order()).toEqual(want);
    await shot(page, 'with-attached');
  } finally {
    await app.close();
  }
});

test('screens for the design critique: the eight colours on the three page colours, notes with tails, ink, rings, a turned page, a find hit over a mark', async ({}, testInfo) => {
  test.skip(SHOTS === undefined, 'LEARN_T10_SHOTS names the folder');
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const box = (await pageBox(page))!;
    await plant(page, itemId, revisionId, EIGHT);
    await expect.poll(async () => (await drawn(page)).length).toBe(16);
    await shot(page, 'colors-original');
    await setPageColor(page, '세피아');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'sepia');
    await shot(page, 'colors-sepia');
    await setPageColor(page, '어둡게');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page-color', 'dark');
    await shot(page, 'colors-dark');
    await setPageColor(page, '앱 테마 따르기');
    // Notes, tails, ink and the rings, on the original page.
    await plant(page, itemId, revisionId, [
      { type: 'note', color: 1, at: [box.width * 0.82, 260] },
      { type: 'note', color: 4, at: [box.width * 0.82, 330] },
      { type: 'note', color: 6, at: [box.width - 2, 400] },
      { type: 'highlight', color: 3, words: [125, 128], comment: '노트가 달린 하이라이트' },
      { type: 'underline', color: 5, words: [140, 143], comment: '노트가 달린 밑줄' },
      { type: 'ink', color: 2, size: 1, points: [[180, 560], [230, 590], [290, 560], [350, 600], [410, 570]] },
      { type: 'ink', color: 4, size: 2, points: [[180, 620], [230, 650], [290, 620], [350, 660], [410, 630]] },
      { type: 'ink', color: 7, size: 3, points: [[180, 680], [230, 710], [290, 680], [350, 720], [410, 690]] },
    ]);
    await expect.poll(async () => (await drawn(page)).length).toBe(24);
    await shot(page, 'notes-tails-ink');
    const found = await drawn(page);
    const pick = (type: string, n = 0) => found.filter((d) => d.type === type)[n]!;
    const press = async (d: { box: { left: number; right: number; top: number; bottom: number }; mark?: [number, number]; points?: Array<[number, number]> }, kind: 'box' | 'mark' | 'line') => {
      const b = (await pageBox(page))!;
      const [x, y] = kind === 'mark' ? d.mark! : kind === 'line' ? d.points![1]! : [(d.box.left + d.box.right) / 2, (d.box.top + d.box.bottom) / 2];
      await page.mouse.click(b.x + x, b.y + y);
      await page.mouse.move(1439, 899);
    };
    await press(found.find((d) => d.type === 'highlight' && d.id !== undefined)!, 'box');
    await shot(page, 'ring-highlight');
    await press(pick('note'), 'mark');
    await shot(page, 'ring-note');
    await press(pick('ink', 1), 'line');
    await shot(page, 'ring-pen');
    await page.mouse.click((await pageBox(page))!.x + box.width - 20, (await pageBox(page))!.y + 40); // the right margin: nothing is selected
    // A turned page.
    await runMenuCommand(app, 'reader.rotateCw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
    await expect.poll(async () => (await drawn(page)).length).toBe(24);
    await shot(page, 'rotated');
    await runMenuCommand(app, 'reader.rotateCcw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    // A find hit over a highlight: the teal find colour above the face, under the marks.
    const first = await page.evaluate(async () => {
      const text = await window.__learnPdf!.pageText(0);
      return text.match(/\S+/g)![1]!;
    });
    await page.getByTestId('pdf-find').click();
    await page.getByTestId('pdf-find-field').getByRole('searchbox').fill(first);
    await page.keyboard.press('Enter');
    await expect(page.locator('.textLayer .highlight').first()).toBeVisible();
    await shot(page, 'find-over-mark');
  } finally {
    await app.close();
  }
});
