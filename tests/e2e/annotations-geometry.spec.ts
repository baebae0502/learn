import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { annotationRows, annotationSaves, waitSaved } from './annotation-helpers';
import { FIXTURES, backFromReader, importPaths, launch, mainWindow, openItem } from './helpers';
import type { LearnPdfProbe } from '../../apps/desktop/src/renderer/src/viewers/pdf/anchorProbe';

// AC03 (M9 spec 1.3 G2, 20.2): what the reader draws for a highlight, an underline, a point note and a pen stroke lands on the PDF place it is stored at, at
// four zooms and four turns (the drawn boxes, points and mark centres carried back by the page's own conversion: at most 2 pt), and a stroke drawn at another
// zoom and turn is stored at the PDF points under the pointer (at most 2 pt). The marks are made at 100 % and 0° through the real tools; the table of the
// largest errors is attached as annotation-geometry.json. The same frame as the ADR-0009 anchor spike.

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const KOREAN = path.join(FIXTURES, 'korean.pdf');
const TOLERANCE_PT = 2;
const ZOOMS = [0.5, 1, 2, 4] as const;
const ROTATIONS = [0, 90, 180, 270] as const;
/** The paper's pages are A4 in points (fixtures/generate.mjs). */
const PAGE_PT = { width: 595, height: 842 } as const;
/** CSS pixels a point takes at zoom 1 (pdf.js's CSS_UNITS). */
const CSS_PER_PT = 96 / 72;

test.beforeAll(() => {
  for (const f of [PAPER, KOREAN]) if (!fs.existsSync(f)) throw new Error(`fixture missing: ${f} — run \`pnpm fixtures\``);
});

declare global {
  interface Window {
    __learnPdf?: LearnPdfProbe;
  }
}

interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number }; points?: Array<[number, number]>; mark?: [number, number] }
type Hook = {
  drawn(pageIndex: number): Drawn[];
  toPdf(pageIndex: number, x: number, y: number): [number, number];
  state(itemId: string): { loaded: boolean; tool: string; save: { unsaved: number } };
};
const hook = '__learnAnnotations' as const;

const viewer = (page: Page) => page.getByTestId('pdf-viewer');
const stateOf = (page: Page, itemId: string) => page.evaluate(([k, id]) => (window as unknown as Record<string, Hook>)[k!]!.state(id!), [hook, itemId] as const);

async function open(page: Page, file: string, title: string, pages: number): Promise<string> {
  const [item] = await importPaths(page, [file]);
  await openItem(page, title);
  await expect(viewer(page)).toHaveAttribute('data-pages', String(pages));
  await expect(viewer(page)).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
  await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', /.*/);
  await page.waitForFunction((k) => window.__learnPdf !== undefined && (window as unknown as Record<string, Partial<Hook> | undefined>)[k]?.drawn !== undefined, hook);
  await expect.poll(async () => (await stateOf(page, item!.id)).loaded).toBe(true);
  return item!.id;
}

/** Zoom and turn the open PDF through the reader's handle, then wait until the viewer says it has arrived and scroll to the page's corner. */
async function setView(page: Page, zoom: number, rotation: number) {
  await page.evaluate(
    ([z, r]) => {
      const handle = (window as unknown as { __learnReader: { getState(): { handle: { setZoom(z: number): void; viewer(): { pagesRotation: number } } } } }).__learnReader.getState().handle;
      handle.setZoom(z!);
      handle.viewer().pagesRotation = r!;
    },
    [zoom, rotation] as const,
  );
  await expect(viewer(page)).toHaveAttribute('data-rotation', String(rotation));
  await expect.poll(() => viewer(page).getAttribute('data-scale').then(Number)).toBeCloseTo(zoom, 5);
  await page.getByTestId('pdf-scroll').evaluate((el) => el.scrollTo(0, 0));
}

const pageBox = (page: Page, n = 1) => page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox();

/** The span of a line of the page's text, found with plain indexOf (the expectation does not use the code under test), selected as a person's drag would. */
async function pickText(page: Page, from: string, to: string = from): Promise<void> {
  await page.evaluate(
    async ([a, b]) => {
      const text = await window.__learnPdf!.pageText(0);
      const start = text.indexOf(a!);
      const end = text.indexOf(b!, start) + b!.length;
      if (start < 0 || end < b!.length) throw new Error(`not in the page text: ${a}`);
      (document.activeElement as HTMLElement | null)?.blur();
      await window.__learnPdf!.selectText(0, start, end);
    },
    [from, to] as const,
  );
}

async function dragThrough(page: Page, pts: Array<[number, number]>): Promise<void> {
  await page.mouse.move(pts[0]![0], pts[0]![1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
}

interface Stored { id: string; type: string; quad: number[]; points: number[] }
const liveRows = async (app: import('@playwright/test').ElectronApplication, itemId: string) =>
  (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null);

const union = (quads: number[][]) => {
  const xs = quads.flatMap((q) => [q[0]!, q[2]!, q[4]!, q[6]!]);
  const ys = quads.flatMap((q) => [q[1]!, q[3]!, q[5]!, q[7]!]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

interface Errors { [kind: string]: number }
interface Reads { highlight?: string; underline?: string; note?: string; ink?: string }

/** The largest distance (pt) of what is drawn from what is stored, by kind, at the view in force; null while an annotation is not drawn yet. */
async function measure(page: Page, ids: Reads, stored: Map<string, { rec: Awaited<ReturnType<typeof liveRows>>[number] }>): Promise<Errors | null> {
  const drawn = await page.evaluate((k) => (window as unknown as Record<string, Hook>)[k]!.drawn(0), hook);
  const toPdf = (x: number, y: number) => page.evaluate(([k, a, b]) => (window as unknown as Record<string, Hook>)[k as string]!.toPdf(0, a as number, b as number), [hook, x, y] as const);
  const errors: Errors = {};
  for (const [kind, id] of Object.entries(ids) as Array<[keyof Reads, string]>) {
    const d = drawn.find((x) => x.id === id);
    if (!d) return null;
    const rec = stored.get(id)!.rec;
    if (kind === 'highlight' || kind === 'underline') {
      const want = union((rec.anchor as unknown as { quads: number[][] }).quads);
      const corners = await Promise.all([[d.box.left, d.box.top], [d.box.right, d.box.top], [d.box.left, d.box.bottom], [d.box.right, d.box.bottom]].map(([x, y]) => toPdf(x!, y!)));
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      const got = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      // A highlight washes the whole quad; an underline is the line at its lower edge, as thick as the page's pen sets it.
      errors[kind] = kind === 'highlight'
        ? Math.max(Math.abs(got.x0 - want.x0), Math.abs(got.x1 - want.x1), Math.abs(got.y0 - want.y0), Math.abs(got.y1 - want.y1))
        : Math.max(Math.abs(got.x0 - want.x0), Math.abs(got.x1 - want.x1), Math.abs((got.y0 + got.y1) / 2 - want.y0));
    } else if (kind === 'note') {
      const [wx, wy] = (rec.anchor as unknown as { quads: number[][] }).quads[0]!;
      const [gx, gy] = await toPdf(...d.mark!);
      errors[kind] = Math.hypot(gx - wx!, gy - wy!);
    } else {
      const want = (rec.body as unknown as { points: number[] }).points;
      if (d.points?.length !== want.length / 2) return null;
      let worst = 0;
      for (let i = 0; i < d.points.length; i += 1) {
        const [gx, gy] = await toPdf(...d.points[i]!);
        worst = Math.max(worst, Math.hypot(gx - want[2 * i]!, gy - want[2 * i + 1]!));
      }
      errors[kind] = worst;
    }
  }
  return errors;
}

type Table = { [combo: string]: { [selection: string]: number } };

async function sweep(page: Page, ids: Reads, stored: Map<string, { rec: Awaited<ReturnType<typeof liveRows>>[number] }>, label: string, table: Table): Promise<void> {
  for (const zoom of ZOOMS) {
    for (const rotation of ROTATIONS) {
      await setView(page, zoom, rotation);
      const combo = `${zoom * 100}%/${rotation}`;
      // The marks are redrawn after the view arrives: waited for as a state (every kind drawn, each within the tolerance), the last reading is the one tabled.
      await expect
        .poll(async () => {
          const e = await measure(page, ids, stored);
          return e === null ? Infinity : Math.max(...Object.values(e));
        }, { message: `${label} at ${combo}` })
        .toBeLessThanOrEqual(TOLERANCE_PT);
      const e = (await measure(page, ids, stored))!;
      for (const [kind, v] of Object.entries(e)) {
        (table[combo] ??= {})[`${label} ${kind}`] = Math.round(v * 1000) / 1000;
        expect(v, `${label} ${kind} at ${combo}`).toBeLessThanOrEqual(TOLERANCE_PT);
      }
    }
  }
}

test('AC03: a highlight, an underline, a point note and a pen stroke made at 100 % and 0° are drawn on their stored PDF places at 50, 100, 200 and 400 % and at 0, 90, 180 and 270°; so is a highlighted Korean line', async ({}, testInfo) => {
  test.setTimeout(240_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const table: Table = {};
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const paperId = await open(page, PAPER, 'paper-100', 100);
    await setView(page, 1, 0);

    // The four kinds, made with the tools a person uses: H and U over a selection, the note tool and its words, the pen and a drag.
    await pickText(page, 'based solely on attention');
    let since = (await annotationSaves(app)).ok;
    await page.keyboard.press('h');
    await waitSaved(page, app, since);
    await pickText(page, 'The dominant sequence');
    since = (await annotationSaves(app)).ok;
    await page.keyboard.press('u');
    await waitSaved(page, app, since);
    const b = (await pageBox(page))!;
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    await expect.poll(async () => (await stateOf(page, paperId)).tool).toBe('note');
    since = (await annotationSaves(app)).ok;
    await page.mouse.click(b.x + b.width * 0.62, b.y + 330);
    await expect(page.getByTestId('annot-pop-note')).toBeFocused();
    await page.keyboard.insertText('기하 노트');
    await waitSaved(page, app, since);
    await page.keyboard.press('Escape');
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('p');
    await expect.poll(async () => (await stateOf(page, paperId)).tool).toBe('pen');
    since = (await annotationSaves(app)).ok;
    await dragThrough(page, Array.from({ length: 6 }, (_, i) => [b.x + 120 + i * 45, b.y + 480 + (i % 2 === 0 ? -26 : 26)] as [number, number]));
    await waitSaved(page, app, since);
    await expect.poll(async () => (await stateOf(page, paperId)).save.unsaved).toBe(0);

    const rows = await liveRows(app, paperId);
    expect(rows.map((r) => r.type).sort()).toEqual(['highlight', 'ink', 'note', 'underline']);
    const ids: Reads = {};
    const stored = new Map<string, { rec: (typeof rows)[number] }>();
    for (const r of rows) {
      ids[r.type as keyof Reads] = r.id;
      stored.set(r.id, { rec: r });
    }
    expect((rows.find((r) => r.type === 'highlight')!.anchor as unknown as { quads: unknown[] }).quads, 'one line, one quad').toHaveLength(1);
    // The stored coordinates are the page's own: inside the A4 page in points.
    for (const r of rows.filter((x) => x.type !== 'ink')) {
      const q = union((r.anchor as unknown as { quads: number[][] }).quads);
      expect(q.x0).toBeGreaterThan(0);
      expect(q.x1).toBeLessThan(PAGE_PT.width);
      expect(q.y0).toBeGreaterThan(0);
      expect(q.y1).toBeLessThan(PAGE_PT.height);
    }
    // Control: at the view they were made at, nothing is off by more than a pixel or so.
    await setView(page, 1, 0);
    await sweep(page, ids, stored, 'paper', table);

    // A line of Korean on korean.pdf.
    await setView(page, 1, 0);
    await backFromReader(page);
    const koreanId = await open(page, KOREAN, 'korean', 3);
    await setView(page, 1, 0);
    await pickText(page, '변환기는 순환 없이 문장을 한꺼번에 읽습니다.');
    since = (await annotationSaves(app)).ok;
    await page.keyboard.press('h');
    await waitSaved(page, app, since);
    const [kr] = await liveRows(app, koreanId);
    expect(kr!.type).toBe('highlight');
    await sweep(page, { highlight: kr!.id }, new Map([[kr!.id, { rec: kr! }]]), 'korean', table);
  } finally {
    const all = Object.values(table).flatMap((v) => Object.values(v));
    await testInfo.attach('annotation-geometry.json', {
      body: JSON.stringify({ toleranceInPt: TOLERANCE_PT, cells: all.length, maxErrorInPt: all.length ? Math.max(...all) : null, maxErrorInPtByZoomAndTurn: table }, null, 2),
      contentType: 'application/json',
    });
    await app.close();
  }
  expect(Object.keys(table), 'four zooms × four turns').toHaveLength(16);
  expect(Object.values(table).every((v) => Object.keys(v).length === 5), 'four kinds and the Korean line at each').toBe(true);
});

/** Where the pointer's window point is on the page, in PDF points, by the geometry of the page alone: its corner, its size in points and the turn. */
function expectedPdf(box: { x: number; y: number }, zoom: number, rotation: number, x: number, y: number): [number, number] {
  const s = zoom * CSS_PER_PT;
  const u = x - box.x;
  const v = y - box.y;
  const { width: W, height: H } = PAGE_PT;
  switch (rotation) {
    case 0: return [u / s, H - v / s];
    case 90: return [v / s, u / s];
    case 180: return [W - u / s, v / s];
    default: return [W - v / s, H - u / s];
  }
}

test('AC03: a stroke drawn at 200 % and 90° and one drawn at 50 % and 270° are stored at the PDF points under the pen', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const table: Table = {};
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const paperId = await open(page, PAPER, 'paper-100', 100);
    const known = new Set<string>();
    for (const [zoom, rotation] of [[2, 90], [0.5, 270]] as const) {
      await setView(page, zoom, rotation);
      const combo = `${zoom * 100}%/${rotation}`;
      // The page's size on screen is the zoom's: the formula below stands on it, not on the page div's rounded box. pdf.js rounds that box
      // down to a multiple of its --scale-round-x, the denominator of the canvas's output scale: up to 8 px where the screen's area caps the
      // canvas (capCanvasAreaFactor; the macOS runner's 1024 × 684 gave 2240 for 2245.33 at 200 %, Mac midpoint 48174279360).
      const want = PAGE_PT[rotation % 180 === 0 ? 'width' : 'height'] * zoom * CSS_PER_PT;
      const roundedDown = async () => {
        const box = (await pageBox(page))!;
        const step = await page.locator('.pdfViewer .page[data-page-number="1"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--scale-round-x')) || 1);
        const short = want - box.width;
        return short > -0.5 && short < step;
      };
      await expect.poll(roundedDown, { message: `${combo}: the page box is the zoom's, rounded down by pdf.js` }).toBe(true);
      const p = (await pageBox(page))!;
      const scroll = (await page.getByTestId('pdf-scroll').boundingBox())!;
      // Inside the page and inside the part of the stage that shows it, away from its scroll bars.
      const left = Math.max(p.x, scroll.x) + 70;
      const top = Math.max(p.y, scroll.y) + 70;
      const right = Math.min(p.x + p.width, scroll.x + scroll.width - 24) - 70;
      const bottom = Math.min(p.y + p.height, scroll.y + scroll.height - 24) - 70;
      expect(right - left, `${combo}: room to draw`).toBeGreaterThan(150);
      expect(bottom - top, `${combo}: room to draw`).toBeGreaterThan(150);
      const way = Array.from({ length: 6 }, (_, i) => [left + (i * (right - left)) / 5, top + (bottom - top) * (i % 2 === 0 ? 0.2 : 0.8)] as [number, number]);
      await page.getByTestId('pdf-stage').focus();
      await page.keyboard.press('p');
      await expect.poll(async () => (await stateOf(page, paperId)).tool).toBe('pen');
      const since = (await annotationSaves(app)).ok;
      await dragThrough(page, way);
      await waitSaved(page, app, since);
      const rows = (await liveRows(app, paperId)).filter((r) => r.type === 'ink' && !known.has(r.id));
      expect(rows, `${combo}: one new stroke`).toHaveLength(1);
      known.add(rows[0]!.id);
      const got = (rows[0]!.body as unknown as { points: number[] }).points;
      expect(got.length / 2, `${combo}: every turn of the zigzag is kept`).toBe(way.length);
      let worst = 0;
      way.forEach(([x, y], i) => {
        const [ex, ey] = expectedPdf(p, zoom, rotation, x, y);
        worst = Math.max(worst, Math.hypot(got[2 * i]! - ex, got[2 * i + 1]! - ey));
      });
      (table[combo] ??= {})['pen stroke drawn here'] = Math.round(worst * 1000) / 1000;
      expect(worst, `the stroke drawn at ${combo}, against the PDF points under the pen`).toBeLessThanOrEqual(TOLERANCE_PT);
      await page.keyboard.press('Escape');
    }
  } finally {
    await testInfo.attach('annotation-geometry-strokes.json', { body: JSON.stringify({ toleranceInPt: TOLERANCE_PT, maxErrorInPtByZoomAndTurn: table }, null, 2), contentType: 'application/json' });
    await app.close();
  }
});
