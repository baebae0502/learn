// M9a Task 16 (spec 8, 20.2): the reader sidebar's 필기 pane through the real app. The records are written with annotations:apply (the screens that
// make them are Tasks 11-14) on a 100-page paper, so the pages, the colours and the order are exact; the pane, its keys and the press are the app's.
// The shots for the design critique are written only when LEARN_T16_SHOTS names a folder; never a check.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { AnnotationOp } from '../../packages/domain/src/annotations';
import { FIXTURES, importPaths, launch, mainWindow, openItem, quiet, recordedPopups, runMenuAccelerator, runMenuCommand, stubContextMenu, textExtraction, textIdle } from './helpers';
import { expectNoSeriousA11y } from './a11y';
import { applyOps, cardRows, seedAnnotations } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, nextFakeScript, settled, shaOf } from './tutor-helpers';

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const LOCKED = path.join(FIXTURES, 'locked.pdf');
const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const SHOTS = process.env['LEARN_T16_SHOTS'];
/** M9b Task 10's design-check screens of the check questions (1440 x 900, light and dark); written only when it names a folder, never a check. */
const CHECK_SHOTS = process.env['LEARN_M9B_T10_SHOTS'];

interface AnnWin {
  __learnAnnotations: {
    state(itemId: string): { loaded: boolean; selected: string | null; popover: string | null; undo: number; redo: number };
    drawn(pageIndex: number): Array<{ id: string; box: { left: number; top: number; right: number; bottom: number } }>;
    getState(): { reload(itemId: string): Promise<void>; items: Record<string, { records: Map<string, unknown> } | undefined> };
  };
}

const field = (page: Page) => page.getByTestId('pdf-page-field');
const rows = (page: Page) => page.getByTestId('notes-row');
const heads = (page: Page) => page.getByTestId('notes-page');
const countOf = (page: Page) => page.getByTestId('notes-count');
/** A row of the pane by what it holds: the text of its quote, note or pen line. */
const rowWith = (page: Page, text: string | RegExp) => rows(page).filter({ hasText: text });

async function open(testInfo: { outputPath(...p: string[]): string }, file = PAPER, title = 'paper-100', env: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page; itemId: string; revisionId: string }> {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '', ...env }, colorScheme: null });
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  const [doc] = await importPaths(s.page, [file]);
  await openItem(s.page, title);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await expect(s.page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', /.*/);
  await s.page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).loaded, doc!.id)).toBe(true);
  return { app: s.app, page: s.page, itemId: doc!.id, revisionId: doc!.revisionId };
}

/** A box of the page as the quad of an anchor (upper left, upper right, lower left, lower right; y grows upward). */
const quad = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y1, x1, y1, x0, y0, x1, y0];
type Plan = { id: string; op: AnnotationOp };
const create = (revisionId: string, type: 'highlight' | 'underline' | 'note' | 'ink', pageIndex: number, color: number, top: number, extra: { quote?: string; comment?: string; text?: string; points?: number[] } = {}): Plan => {
  const id = randomUUID();
  const q = quad(60, top - 14, 300, top);
  let anchor: unknown;
  let body: unknown;
  if (type === 'highlight' || type === 'underline') {
    anchor = { kind: 'pdf', revisionId, precision: 'span', pageIndex, quads: [q], coordinateSpace: 'pdf-user-space', text: { quote: { exact: extra.quote ?? '인용', prefix: '', suffix: '' } } };
    body = { comment: extra.comment ?? '' };
  } else if (type === 'note') {
    const p = quad(320, top - 10, 320, top - 10);
    anchor = { kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [p], coordinateSpace: 'pdf-user-space' };
    body = { text: extra.text ?? '노트' };
  } else {
    const pts = extra.points ?? [100, top - 10, 160, top];
    anchor = { kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [quad(99, top - 11, 161, top + 1)], coordinateSpace: 'pdf-user-space' };
    body = { size: 2, points: pts };
  }
  return { id, op: { op: 'create', annotation: { id, type, color: color as 1, anchor, body } } as AnnotationOp };
};

/** Writes the plans in one save and reads the item's store again. */
async function plant(page: Page, itemId: string, plans: Plan[]): Promise<string[]> {
  const r = await applyOps(page, itemId, plans.map((p) => p.op));
  expect(r.ok).toBe(true);
  await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
  await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().items[id]?.records.size, itemId)).toBeGreaterThanOrEqual(plans.length);
  return plans.map((p) => p.id);
}

const LONG_QUOTE = '단백질이 세포막을 가로질러 신호를 전달하는 과정에서 수용체가 리간드와 결합하면 구조가 바뀌고, 이 변화가 세포 안쪽의 효소를 활성화하여 이차 전령이 만들어지며 신호가 수백 배로 증폭된다는 것이 이 장의 핵심 내용이다.';
const LONG_NOTE = '증폭 배율이 단계 배율의 곱이라는 말이 처음에는 이해가 안 됐는데 100 × 100 = 10,000 계산을 해 보니 와닿았다. 실제 세포에서는 신호를 끄는 반응이 동시에 일어나 배율이 더 작다고 하셨다. 시험에 나온다고 강조하신 부분이라 다시 정리해 둘 것. 그림 6-4와 같이 볼 것.';

/** The mix of the critique: three pages, every kind, a pen row of three strokes, long texts. */
function mix(rev: string) {
  return {
    p1hl: create(rev, 'highlight', 0, 1, 700, { quote: '세포 밖의 신호 분자' }),
    p1note: create(rev, 'note', 0, 3, 300, { text: '책갈피 노트' }),
    p3ul: create(rev, 'underline', 2, 2, 620, { quote: '두 번째 줄' }),
    p3hl: create(rev, 'highlight', 2, 1, 500, { quote: '아래 줄', comment: '아래 줄에 단 노트' }),
    p3ink1: create(rev, 'ink', 2, 4, 700),
    p3ink2: create(rev, 'ink', 2, 4, 400, { points: [100, 390, 160, 400] }),
    p3ink3: create(rev, 'ink', 2, 6, 200, { points: [100, 190, 160, 200] }),
    p42hl: create(rev, 'highlight', 41, 5, 400, { quote: LONG_QUOTE, comment: LONG_NOTE }),
    p42note: create(rev, 'note', 41, 8, 300, { text: LONG_NOTE }),
  };
}

test('⌥⌘4 and the segment: four segments named 썸네일·목차·필기·세션, 필기 between 목차 and 세션 with its tooltip, the menu item and the key show the pane', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const group = page.getByRole('radiogroup', { name: '썸네일·목차·필기·세션' });
    await expect(group.locator('.seg')).toHaveText(['썸네일', '목차', '필기', '세션']);
    await expect(group.locator('.seg').nth(2)).toHaveAttribute('data-testid', 'reader-nav-notes');
    await expect(page.getByTestId('reader-nav-notes').locator('xpath=..')).toHaveAttribute('title', /^필기 보기 /);
    // The title carries the key as the platform spells it (the segment's tooltip, 필기 보기 ⌥⌘4 on a Mac).
    const key = process.platform === 'darwin' ? '⌥⌘4' : 'Ctrl+Alt+4';
    await expect(page.getByTestId('reader-nav-notes').locator('xpath=..')).toHaveAttribute('title', `필기 보기 ${key}`);
    // No annotations: the pane says so, and has no head.
    await page.getByTestId('reader-nav-notes').click();
    await expect(page.getByTestId('reader-nav-notes')).toBeChecked();
    await expect(page.getByTestId('notes-empty')).toContainText('필기가 없습니다');
    await expect(page.getByTestId('notes-empty')).toContainText('본문을 골라 하이라이트하거나 도구 막대의 노트와 펜으로 필기하세요.');
    await expect(page.getByTestId('notes-head')).toHaveCount(0);
    await expect(page.getByTestId('notes-colors')).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the notes pane, empty');
    // The menu item and its key (the native accelerator is not delivered under xvfb: the menu runs the command).
    await page.getByTestId('reader-nav-thumbnails').click();
    await expect(page.getByTestId('pdf-thumbnails')).toBeVisible();
    await runMenuAccelerator(app, 'reader.showNotes');
    await expect(page.getByTestId('reader-nav-notes')).toBeChecked();
    await expect(page.getByTestId('notes-empty')).toBeVisible();
    // It is the saved choice: the sidebar lists the notes again after the segment was left for the outline and the item's data came back.
    await page.getByTestId('reader-nav-outline').click();
    await expect(page.getByTestId('notes-empty')).toHaveCount(0);
    await runMenuCommand(app, 'reader.showNotes');
    await expect(page.getByTestId('notes-empty')).toBeVisible();
    // With notes it lists them (the pane follows the store).
    await plant(page, itemId, [create(revisionId, 'highlight', 0, 1, 700, { quote: '하나' })]);
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByTestId('notes-empty')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the list: a head for each page in page order, the rows of a page in reading order, one row for a page\'s pen strokes, the kind icon, the colour bar and the words of each kind', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    await expect(heads(page)).toHaveText(['1쪽', '3쪽', '42쪽']);
    // Page 3 in reading order: the pen row (its topmost stroke at 700), the underline (620), the highlight (500).
    const keys = await rows(page).evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset['type']}:${(e as HTMLElement).dataset['id'] ?? 'pen'}`));
    expect(keys).toEqual([
      `highlight:${m.p1hl.id}`, `note:${m.p1note.id}`, 'ink:pen', `underline:${m.p3ul.id}`, `highlight:${m.p3hl.id}`, 'ink:pen', `highlight:${m.p42hl.id}`, `note:${m.p42note.id}`,
    ]);
    // The count counts every stroke: nine annotations.
    await expect(countOf(page)).toHaveText('필기 9개');
    // A page's pen strokes are one row for each colour (at most eight a page), each with its own bar: page 3 has two blue strokes and one magenta.
    const pen = rows(page).filter({ has: page.locator('.nr-pen') });
    await expect(pen).toHaveCount(2);
    await expect(pen.locator('.nr-pen')).toHaveText(['펜 필기 2획', '펜 필기 1획']);
    expect(await pen.evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset['color'], (e as HTMLElement).dataset['strokes']]))).toEqual([['4', '2'], ['6', '1']]);
    // A highlight: its quote, and under it its note; a note: its text; an underline and a highlight without a note: the quote alone.
    const withNote = rowWith(page, '아래 줄');
    await expect(withNote.locator('.nr-quote')).toHaveText('아래 줄');
    await expect(withNote.locator('.nr-text')).toHaveText('아래 줄에 단 노트');
    await expect(rowWith(page, '두 번째 줄').locator('.nr-text')).toHaveCount(0);
    await expect(rowWith(page, '책갈피 노트').locator('.nr-text')).toHaveText('책갈피 노트');
    await expect(rowWith(page, '책갈피 노트').locator('.nr-quote')).toHaveCount(0);
    // The icon of the kind (14 px) and the 3 px bar in the tag colour; the words are not set with text-wrap: pretty.
    const row = rowWith(page, '책갈피 노트');
    expect((await row.locator('svg.icon').boundingBox())!.width).toBe(14);
    const look = await row.evaluate((el) => {
      const bar = getComputedStyle(el, '::before');
      const text = getComputedStyle(el.querySelector('.nr-text')!);
      return { barWidth: bar.width, bar: bar.backgroundColor, tag: getComputedStyle(document.documentElement).getPropertyValue('--tag-3'), wrap: text.textWrapStyle, quote: getComputedStyle(document.querySelector('.nr-quote')!).textWrapStyle };
    });
    expect(look.barWidth).toBe('3px');
    expect(look.wrap).not.toBe('pretty');
    expect(look.quote).not.toBe('pretty');
    // A long quote ends at three lines and a long note at four, each with an ellipsis.
    const long = rowWith(page, LONG_QUOTE.slice(0, 12));
    const lines = await long.evaluate((el) => {
      const lh = (n: Element) => parseFloat(getComputedStyle(n).lineHeight);
      const q = el.querySelector('.nr-quote')!;
      const n = el.querySelector('.nr-text')!;
      return { quote: Math.round(q.getBoundingClientRect().height / lh(q)), note: Math.round(n.getBoundingClientRect().height / lh(n)), quoteCut: q.scrollHeight > q.clientHeight, noteCut: n.scrollHeight > n.clientHeight };
    });
    expect(lines).toEqual({ quote: 3, note: 4, quoteCut: true, noteCut: true });
    // The note alone is cut at four lines.
    const noteOnly = rows(page).filter({ hasText: '증폭 배율' }).last();
    expect(await noteOnly.locator('.nr-text').evaluate((n) => Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)))).toBe(4);
    // Each page head is above its rows, and the rows are options of one listbox.
    await expect(page.getByRole('listbox', { name: '필기' })).toBeVisible();
    await expect(page.getByRole('option')).toHaveCount(8);
    await expectNoSeriousA11y(page, 'the notes pane with rows');
  } finally {
    await app.close();
  }
});

test('the head: 종류 ▾ (모든 종류 ✓, then the four kinds), eight colour dots with the pressed state and their names, the count "필기 9개" and "5개 / 9개", and the empty result with 거름 지우기', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    await expect(countOf(page)).toHaveText('필기 9개');
    // The head is 32 and 28 high; the dots are 18 buttons.
    expect((await page.getByTestId('notes-head').boundingBox())!.height).toBe(32);
    expect((await page.getByTestId('notes-colors').boundingBox())!.height).toBe(28);
    expect((await page.getByTestId('notes-color-1').boundingBox())!.width).toBe(18);
    // The kind button: 모든 종류, and its menu holds the five rows with the choice checked.
    const kind = page.getByTestId('notes-kind');
    await expect(kind).toContainText('모든 종류');
    await expect(kind).toHaveAttribute('aria-label', /종류로 거르기/);
    await kind.click();
    const menu = page.getByRole('menu', { name: '종류로 거르기' });
    await expect(menu.getByRole('menuitemradio')).toHaveText(['모든 종류', '하이라이트', '밑줄', '노트', '펜']);
    await expect(page.getByTestId('notes-kind-all')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('notes-kind-note').click();
    await expect(kind).toContainText('노트');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toHaveAttribute('data-type', 'note');
    await expect(countOf(page)).toHaveText('2개 / 9개');
    await expect(heads(page)).toHaveText(['1쪽', '42쪽']);
    // A colour with a kind: both apply.
    await page.getByTestId('notes-color-3').click();
    await expect(page.getByTestId('notes-color-3')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('notes-color-5')).toHaveAttribute('aria-pressed', 'false');
    await expect(rows(page)).toHaveCount(1);
    await expect(countOf(page)).toHaveText('1개 / 9개');
    // Nothing left: the kind has no colour 4 note — the message and the way out.
    await page.getByTestId('notes-color-3').click();
    await page.getByTestId('notes-color-4').click();
    await expect(page.getByTestId('notes-none')).toContainText('맞는 필기가 없습니다');
    await expect(countOf(page)).toHaveText('0개 / 9개');
    await page.getByTestId('notes-clear').click();
    await expect(page.getByTestId('notes-none')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(8);
    await expect(kind).toContainText('모든 종류');
    await expect(page.getByTestId('notes-color-4')).toHaveAttribute('aria-pressed', 'false');
    await expect(countOf(page)).toHaveText('필기 9개');
    // The pen kind: its row holds the strokes of the colour that is on; a colour on makes the others recede.
    await kind.click();
    await page.getByTestId('notes-kind-ink').click();
    await page.getByTestId('notes-color-6').click();
    await expect(rows(page).locator('.nr-pen')).toHaveText('펜 필기 1획');
    await expect(countOf(page)).toHaveText('1개 / 9개');
    const opacity = (n: number) => page.getByTestId(`notes-color-${n}`).evaluate((el) => getComputedStyle(el).opacity);
    expect([await opacity(6), await opacity(1)]).toEqual(['1', '0.55']);
    await page.getByTestId('notes-color-6').click();
    expect(await opacity(1)).toBe('1');
    // The dots name their colour, in the group "색으로 거르기"; the filter stays while the sidebar shows another list.
    await expect(page.getByRole('group', { name: '색으로 거르기' }).getByRole('button')).toHaveCount(8);
    await expect(page.getByTestId('notes-color-4')).toHaveAttribute('title', '파랑');
    await page.getByTestId('reader-nav-thumbnails').click();
    await page.getByTestId('reader-nav-notes').click();
    await expect(kind).toContainText('펜');
    // The eight dots are one Tab stop with the arrow keys between them.
    await page.getByTestId('notes-color-1').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('notes-color-2')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('notes-color-8')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('notes-color-1')).toBeFocused();
    expect(await page.getByTestId('notes-color-3').getAttribute('tabindex')).toBe('-1');
    await expectNoSeriousA11y(page, 'the notes pane filtered');
  } finally {
    await app.close();
  }
});

test('a press goes to the annotation by a jump: its page, its top a third down the stage, selected without a pop-over, the mark and the row flashing for 1.5 s; back returns', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    await expect(field(page)).toHaveValue('1');
    const target = rowWith(page, LONG_QUOTE.slice(0, 12));
    await target.click();
    await expect(field(page)).toHaveValue('42');
    // Selected, no pop-over: the store and the row say so.
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(m.p42hl.id);
    expect(await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).popover, itemId)).toBeNull();
    await expect(page.getByTestId('annot-pop')).toHaveCount(0);
    await expect(target).toHaveAttribute('aria-selected', 'true');
    // The mark flashes (its ring in --accent-ring) and so does the row; both end by themselves.
    await expect(page.locator('.page[data-page-number="42"] .annot-ring.is-flash')).not.toHaveCount(0);
    await expect(target).toHaveClass(/is-flash/);
    // Its top edge is a third of the way down the stage.
    await expect.poll(async () => {
      const stage = (await page.getByTestId('pdf-scroll').boundingBox())!;
      const box = (await page.locator('.pdfViewer .page[data-page-number="42"]').boundingBox())!;
      const d = (await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.drawn(41).find((x) => x.id === id), m.p42hl.id))!;
      return Math.round(box.y + d.box.top - (stage.y + stage.height / 3));
    }, { message: 'the top edge a third of the way down the stage' }).toBeGreaterThanOrEqual(-6);
    const stage = (await page.getByTestId('pdf-scroll').boundingBox())!;
    const box = (await page.locator('.pdfViewer .page[data-page-number="42"]').boundingBox())!;
    const d = (await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.drawn(41).find((x) => x.id === id), m.p42hl.id))!;
    expect(Math.abs(box.y + d.box.top - (stage.y + stage.height / 3))).toBeLessThanOrEqual(6);
    await expect(page.locator('.page[data-page-number="42"] .annot-ring.is-flash')).toHaveCount(0, { timeout: 4_000 });
    await expect(target).not.toHaveClass(/is-flash/);
    // A jump: back is the page the reader left.
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field(page)).toHaveValue('1');
    // The pen row flashes every stroke of its page, selects the topmost, and ringed marks are one per stroke.
    await rows(page).filter({ has: page.locator('.nr-pen') }).first().click();
    await expect(field(page)).toHaveValue('3');
    await expect(page.locator('.page[data-page-number="3"] .annot-ring.is-flash')).toHaveCount(2);
    expect(await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(m.p3ink1.id);
    // What is shown selected is what ⌫ and the menus act on: after the flash, every stroke of the row stays ringed, not the topmost alone (spec 8.3).
    await expect(page.locator('.page[data-page-number="3"] .annot-ring.is-flash')).toHaveCount(0, { timeout: 4_000 });
    await expect(page.locator('.page[data-page-number="3"] .annot-ring')).toHaveCount(2); // the row's two blue strokes, not the magenta one
    // The page already shown is no jump: a press on its other row adds no place to go back to.
    await rowWith(page, '두 번째 줄').click();
    await expect(field(page)).toHaveValue('3');
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field(page)).toHaveValue('1');
  } finally {
    await app.close();
  }
});

/** Holds the page's animation frames until `release`: what a loaded runner does to the frame after a press (CI 48694231272). */
const holdFrames = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __heldFrames: FrameRequestCallback[]; __releaseFrames(): void };
    const real = window.requestAnimationFrame.bind(window);
    w.__heldFrames = [];
    window.requestAnimationFrame = (cb) => (w.__heldFrames.push(cb), 0);
    w.__releaseFrames = () => {
      window.requestAnimationFrame = real;
      for (const cb of w.__heldFrames.splice(0)) real(cb);
    };
  });
const releaseFrames = (page: Page) => page.evaluate(() => (window as unknown as { __releaseFrames(): void }).__releaseFrames());

test('a press whose second scroll waits for a late frame: let through, it lands the annotation a third down the stage; back before that frame keeps the reader where back took it (CI 48694231272)', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    await expect(field(page)).toHaveValue('1');
    const stage = page.getByTestId('pdf-scroll');
    const target = rowWith(page, LONG_QUOTE.slice(0, 12));
    const thirdDown = async () => {
      const s = (await stage.boundingBox())!;
      const box = (await page.locator('.pdfViewer .page[data-page-number="42"]').boundingBox())!;
      const d = (await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.drawn(41).find((x) => x.id === id), m.p42hl.id))!;
      return Math.abs(box.y + d.box.top - (s.y + s.height / 3));
    };
    // The positive control: the frame held, then let through with no move between: the press lands as it does (spec 8.3).
    await holdFrames(page);
    await target.click();
    await releaseFrames(page);
    await expect(field(page)).toHaveValue('42');
    await quiet(page);
    expect(await thirdDown(), 'the top edge a third of the way down the stage').toBeLessThanOrEqual(6);
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field(page)).toHaveValue('1');
    await quiet(page);
    // Back before the frame: the second scroll is left, and the reader stays on page 1 (without the fix it went back to page 42).
    await holdFrames(page);
    await target.click();
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { historyBack(): void } } } }).__learnReader.getState().handle.historyBack());
    const top = await stage.evaluate((el) => el.scrollTop);
    await releaseFrames(page);
    await quiet(page);
    await expect(field(page)).toHaveValue('1');
    expect(await stage.evaluate((el) => el.scrollTop), 'the stage stays where back put it').toBe(top);
  } finally {
    await app.close();
  }
});

test('a selected row with the focus elsewhere is the selected fill and no ring; the cursor ring is the focused list\'s alone', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    const target = rowWith(page, '아래 줄');
    await target.click();
    await expect(target).toHaveClass(/is-cursor/);
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 4_000 });
    await page.getByTestId('pdf-stage').focus();
    await expect(target).not.toHaveClass(/is-cursor/);
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await expect(target).not.toHaveClass(/is-flash/);
    // The mockup's notes-cursor-blur: --fill-selected, no ring (not the hover fill with a grey ring).
    const look = await target.evaluate((el) => {
      const probe = (v: string) => {
        const d = document.createElement('div');
        d.style.background = `var(${v})`;
        document.body.append(d);
        const c = getComputedStyle(d).backgroundColor;
        d.remove();
        return c;
      };
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, shadow: cs.boxShadow, selected: probe('--fill-selected'), hover: probe('--fill-hover') };
    });
    expect(look.shadow).toBe('none');
    expect(look.bg).toBe(look.selected);
    expect(look.bg).not.toBe(look.hover);
  } finally {
    await app.close();
  }
});

test('over the macOS vibrancy sidebar no page head paints a band: none is sticky and every head\'s background is clear; without it the stuck head alone is opaque', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await plant(page, itemId, Object.values(mix(revisionId)));
    await runMenuCommand(app, 'reader.showNotes');
    await expect(heads(page)).toHaveCount(3);
    const read = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid="notes-page"]')].map((h) => ({ stuck: h.hasAttribute('data-stuck'), position: getComputedStyle(h).position, bg: getComputedStyle(h).backgroundColor })));
    // Without vibrancy: the top head is stuck and opaque, the others are in flow and clear.
    const plain = async () => {
      await expect.poll(async () => (await read())[0]?.stuck).toBe(true);
      const heads = await read();
      expect(heads[0]).toMatchObject({ stuck: true, position: 'sticky' });
      expect(heads[0]!.bg).not.toBe('rgba(0, 0, 0, 0)');
      expect(heads.slice(1).map((h) => h.bg)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    };
    // Over the vibrancy material: no head sticks and none paints.
    const vibrant = async () => {
      await expect.poll(read).toEqual(expect.arrayContaining([expect.objectContaining({ stuck: false })]));
      const heads = await read();
      expect(heads.map((h) => h.stuck)).toEqual([false, false, false]);
      expect(heads.map((h) => h.position)).not.toContain('sticky');
      expect(heads.map((h) => h.bg)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    };
    // The pane drawn again (a filter on and off) once the page's data-vibrancy changed.
    const redraw = async () => {
      await page.getByTestId('notes-color-1').click();
      await page.getByTestId('notes-color-1').click();
    };
    // The page carries data-vibrancy=1 where the window has the material (macOS: Mac midpoint 48174279360 read the vibrant look first); the
    // other look is had by setting or taking the attribute away.
    if (await page.evaluate(() => document.documentElement.dataset['vibrancy'] === '1')) {
      await vibrant();
      await page.evaluate(() => document.documentElement.removeAttribute('data-vibrancy'));
      await redraw();
      await plain();
    } else {
      await plain();
      await page.evaluate(() => document.documentElement.setAttribute('data-vibrancy', '1'));
      await redraw();
      await vibrant();
    }
  } finally {
    await app.close();
  }
});

test('the keys: ↑↓ Home End PageUp PageDown move the cursor row, ↩ goes to it, ⌫ deletes it (a pen row: every stroke, one step, ⌘Z brings them back), the menu key and a right-click show the annotation menu', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await runMenuCommand(app, 'reader.showNotes');
    const cursor = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['rowKey'] ?? null);
    const first = rows(page).first();
    // One Tab stop: the first row until a cursor is chosen.
    await expect.poll(() => rows(page).evaluateAll((els) => els.filter((e) => e.getAttribute('tabindex') === '0').length)).toBe(1);
    await first.focus();
    await expect(first).toHaveClass(/is-cursor/);
    await page.keyboard.press('ArrowDown');
    expect(await cursor()).toBe(`one:${m.p1note.id}`);
    await page.keyboard.press('ArrowDown');
    expect(await cursor()).toBe('ink:2:4');
    await page.keyboard.press('ArrowUp');
    expect(await cursor()).toBe(`one:${m.p1note.id}`);
    await page.keyboard.press('End');
    expect(await cursor()).toBe(`one:${m.p42note.id}`);
    await page.keyboard.press('Home');
    expect(await cursor()).toBe(`one:${m.p1hl.id}`);
    await page.keyboard.press('PageDown');
    expect(await cursor()).toBe(`one:${m.p42note.id}`); // the seven rows are a page or less
    await page.keyboard.press('PageUp');
    expect(await cursor()).toBe(`one:${m.p1hl.id}`);
    // ↩ goes to the row's mark.
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('42');
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(m.p42note.id);
    // The cursor row keeps the focus after the press, and the list is still one Tab stop.
    expect(await cursor()).toBe(`one:${m.p42note.id}`);
    // F6 leaves the pane and Tab inside it reaches the kind button and then the dots: the segment first, as in the other lists.
    // ⌫ on the pen row: the three strokes go in one step.
    const size = () => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().items[id]!.records.size, itemId);
    expect(await size()).toBe(9);
    await rows(page).filter({ has: page.locator('.nr-pen') }).first().focus();
    await page.keyboard.press('Backspace');
    await expect.poll(size).toBe(7);
    // The blue row's two strokes went; the magenta stroke is its own row and stays.
    await expect(rows(page).locator('.nr-pen')).toHaveText(['펜 필기 1획']);
    await expect(countOf(page)).toHaveText('필기 7개');
    // The cursor moved on to the next row, and kept the focus.
    expect(await cursor()).toBe(`one:${m.p3ul.id}`);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(size).toBe(9);
    await expect(rows(page).locator('.nr-pen')).toHaveText(['펜 필기 2획', '펜 필기 1획']);
    // A single row: Delete too.
    await rowWith(page, '책갈피 노트').focus();
    await page.keyboard.press('Delete');
    await expect.poll(size).toBe(8);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(size).toBe(9);
    // The right button and the menu key show the annotation menu of the row, where the row is (a menu key's own echo is not a second menu, so the button comes first).
    await stubContextMenu(app, null);
    const target = rowWith(page, '책갈피 노트');
    await target.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect((await recordedPopups(app))[0]!.map((i) => i.label)).toEqual(expect.arrayContaining(['필기 삭제']));
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(m.p1note.id);
    // From the pen row the menu acts on every stroke of the row: 필기 삭제 deletes its two.
    await stubContextMenu(app, '필기 삭제');
    await rows(page).filter({ has: page.locator('.nr-pen') }).first().click({ button: 'right' });
    await expect.poll(size).toBe(7);
    await runMenuCommand(app, 'edit.undo');
    await expect.poll(size).toBe(9);
    // The menu key opens it under the focused row (a menu key's echo within half a second is not a second menu, so it comes last).
    await stubContextMenu(app, null);
    await rowWith(page, '두 번째 줄').focus();
    await page.keyboard.press('Shift+F10');
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(m.p3ul.id);
  } finally {
    await app.close();
  }
});

test('the list follows the store: a change keeps the cursor row by its key, a row that goes leaves the cursor at its place, and a record made elsewhere appears', async ({}, testInfo) => {
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    const m = mix(revisionId);
    await plant(page, itemId, [m.p1hl, m.p3ul, m.p3hl, m.p42note]);
    await runMenuCommand(app, 'reader.showNotes');
    await rowWith(page, '아래 줄').focus();
    const cursor = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['rowKey'] ?? null);
    expect(await cursor()).toBe(`one:${m.p3hl.id}`);
    // A highlight made above it on the page: the cursor row stays the same row.
    const extra = create(revisionId, 'highlight', 2, 7, 750, { quote: '위에 새로 만든 줄' });
    await plant(page, itemId, [extra]);
    await expect(rows(page)).toHaveCount(5);
    await expect(rows(page).nth(1)).toContainText('위에 새로 만든 줄');
    expect(await cursor()).toBe(`one:${m.p3hl.id}`);
    await expect(rowWith(page, '아래 줄')).toHaveClass(/is-cursor/);
    // The row under the cursor is deleted elsewhere (the page's own ⌫): the cursor stays at its place, on the next row.
    await rowWith(page, '아래 줄').click();
    await page.evaluate(async ([id, item]) => {
      (window as unknown as { __learnAnnotations: { getState(): { act(i: string, ops: unknown[], o: unknown): void } } }).__learnAnnotations.getState().act(item!, [{ kind: 'delete', id: id! }], { when: 'now', undo: true });
    }, [m.p3hl.id, itemId] as const);
    await expect(rows(page)).toHaveCount(4);
    await expect.poll(() => rows(page).evaluateAll((els) => els.filter((e) => e.getAttribute('tabindex') === '0').length)).toBe(1);
  } finally {
    await app.close();
  }
});

test('with 5,000 annotations the list is virtualised: a few rows in the DOM, End reaches the last, the page head stays at the top, and the count reads 필기 5,000개', async ({}, testInfo) => {
  test.setTimeout(180_000);
  // The sticky head is the look without vibrancy (over the macOS material no head sticks, by design: the test above): the window is
  // made without it everywhere (LEARN_VIBRANCY=0; Mac midpoint 48174279360 found none sticky there).
  const { app, page, itemId } = await open(testInfo, PAPER, 'paper-100', { LEARN_VIBRANCY: '0' });
  try {
    await seedAnnotations(app, itemId, { highlights: 4000, notes: 700, ink: { strokes: 300, points: 4 }, pages: 100 });
    await runMenuCommand(app, 'reader.showNotes');
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
    await expect(countOf(page)).toHaveText('필기 5,000개');
    // 100 pages, each with 47 rows and a pen row for each colour its three strokes have (two: i and i + 100 share a colour): 4,900 rows and 100 heads.
    await expect(page.getByTestId('notes-list')).toHaveAttribute('data-lines', '5000');
    expect(await rows(page).count()).toBeLessThan(60);
    expect(await heads(page).count()).toBeLessThan(10);
    const first = rows(page).first();
    await first.focus();
    await page.keyboard.press('End');
    await expect(rows(page).last()).toHaveAttribute('data-row-key', /^(one:|ink:)/);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['rowKey'] ?? '')).toMatch(/^(one:|ink:99)/);
    expect(await rows(page).count()).toBeLessThan(60);
    // The head of the page at the top stays at the top: it is the page of a row in view.
    const list = (await page.getByTestId('notes-list').boundingBox())!;
    const sticky = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid="notes-page"]')].filter((h) => getComputedStyle(h).position === 'sticky').map((h) => h.dataset['page']));
    expect(sticky).toEqual(['100']);
    const stuck = (await page.locator('[data-testid="notes-page"]').first().boundingBox())!;
    expect(Math.abs(stuck.y - list.y)).toBeLessThanOrEqual(2);
    await page.keyboard.press('Home');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['rowKey'] ?? '')).toMatch(/^one:/);
    await expect(heads(page).first()).toHaveText('1쪽');
  } finally {
    await app.close();
  }
});

test('a protected PDF keeps the sidebar\'s own notice: no notes pane is drawn where there are no pages to list (spec 8.4)', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(page, [LOCKED]);
    await openItem(page, 'locked');
    await expect(page.getByTestId('pdf-password')).toBeVisible();
    await expect(page.getByTestId('reader-sidebar-empty')).toBeVisible();
    await expect(page.getByTestId('notes-pane')).toHaveCount(0);
    await expect(page.getByTestId('reader-nav-notes')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('at 180 px, 13 and 15 pt, the count is never cut: the kind button gives way with an ellipsis, its chevron and a tooltip of the whole name', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page, itemId } = await open(testInfo);
  try {
    await seedAnnotations(app, itemId, { highlights: 123, pages: 6 });
    await runMenuCommand(app, 'reader.showNotes');
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
    await expect(countOf(page)).toHaveText('필기\u00a0123개');
    await page.locator('#pane-separator').focus();
    const sidebarWidth = async () => Math.round((await page.locator('[data-pane="sidebar"]').boundingBox())!.width);
    for (let i = 0; i < 40 && (await sidebarWidth()) > 190; i += 1) await page.keyboard.press('ArrowLeft');
    expect(await sidebarWidth()).toBeLessThanOrEqual(190);
    await page.getByTestId('notes-kind').click();
    await page.getByTestId('notes-kind-highlight').click();
    await page.getByTestId('notes-color-1').click();
    await expect(countOf(page)).toHaveText(/^\d+개\u00a0\/\u00a0123개$/);
    for (const pt of [13, 15] as const) {
      await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt);
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      const m = await page.evaluate(() => {
        const count = document.querySelector<HTMLElement>('[data-testid="notes-count"]')!;
        const head = document.querySelector<HTMLElement>('[data-testid="notes-head"]')!;
        const label = document.querySelector<HTMLElement>('[data-testid="notes-kind"] .btn-label-clip')!;
        const chevron = document.querySelector<SVGElement>('[data-testid="notes-kind"] svg')!.getBoundingClientRect();
        const button = document.querySelector<HTMLElement>('[data-testid="notes-kind"]')!.getBoundingClientRect();
        return { cut: count.scrollWidth > count.clientWidth, countRight: count.getBoundingClientRect().right, headRight: head.getBoundingClientRect().right, labelTitle: label.title, labelCut: label.scrollWidth > label.clientWidth, chevronInside: chevron.right <= button.right + 0.5 && chevron.width > 0 };
      });
      expect(m.cut, `${pt} pt: the count is whole`).toBe(false);
      expect(m.countRight, `${pt} pt: the count stays inside the head`).toBeLessThanOrEqual(m.headRight);
      expect(m.labelTitle, 'no native title: the app\'s tooltip names it').toBe('');
      await page.getByTestId('notes-kind').hover();
      if (m.labelCut) {
        await expect(page.getByRole('tooltip'), `${pt} pt: the cut label has the full name`).toHaveText('하이라이트');
      } else {
        // Not cut: a tooltip would only say the label again. A poll that passes at once could not fail, so the hover is given the tooltip's own delay first.
        await page.waitForTimeout(900);
        await expect(page.getByRole('tooltip'), `${pt} pt: the label is whole, so no tooltip`).toHaveCount(0);
      }
      await page.mouse.move(0, 0);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      expect(m.chevronInside).toBe(true);
    }
  } finally {
    await app.close();
  }
});

// ---- M9b Task 10: check questions in the pane (spec 13.8, plan P-12, P-13) ----

/**
 * paragraphs.pdf (four pages) open at 1440 x 900 with its text read and the fake agent chosen; the check question the `propose` script asks on page 1
 * accepted (as the proposal card's 문제로 저장 will), and a blue note of the reader's own on page 2 for the controls.
 */
async function openWithCheck(testInfo: { outputPath(...p: string[]): string }, edited?: { question: string; answer: string }) {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  const errors: string[] = [];
  s.page.on('pageerror', (e) => errors.push(e.message));
  const [doc] = await importPaths(s.page, [PARAGRAPHS]);
  const itemId = doc!.id;
  await textExtraction(s.app, 'now');
  await textIdle(s.app);
  await shaOf(s.page, itemId);
  await consentAndChoose(s.page, 'fake');
  await openItem(s.page, doc!.title);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await expect(s.page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', /.*/);
  await s.page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
  const own = create(doc!.revisionId, 'note', 1, 4, 600, { text: '둘째 쪽의 내 노트' });
  await plant(s.page, itemId, [own]);
  await nextFakeScript(s.page, s.app, 'propose');
  const asked = await settled(s.page, await askViaApi(s.page, { itemId, conversationId: null, text: '이 쪽으로 확인 문제를 하나 내 주세요.', reader: { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 } }));
  const proposal = asked.answer.proposals?.find((p) => p.kind === 'check');
  expect(proposal, 'the propose script asks a check question').toBeDefined();
  const accepted = await decideViaApi(s.page, { messageId: asked.tutorMessageId, ordinal: proposal!.ordinal, action: 'accept', ...(edited ? { edited } : {}) });
  if (!accepted.ok) throw new Error(accepted.code);
  const [card] = await cardRows(s.app, itemId);
  expect(card).toMatchObject({ id: accepted.data.result!.id, deletedAt: null, anchor: { kind: 'pdf', pageIndex: 0 } });
  await expect.poll(() => s.page.evaluate(([i, c]) => {
    const it = (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { cards: Array<{ id: string }> } | undefined> } } }).__learnAnnotations.getState().items[i!];
    return it?.cards.some((x) => x.id === c) ?? false;
  }, [itemId, card!.id] as const), 'the open reader hears the card accepted').toBe(true);
  return { ...s, errors, itemId, card: card!, ownId: own.id };
}

test('check questions (spec 13.8): a question accepted from the tutor stands at the top of its page with its answer folded, 정답 보기 opens it; the count leaves it out; 확인 문제 shows it alone, its dots off with their reason; a colour hides it; a press goes to its page; its menu is 필기 삭제 alone; ⌫ deletes it and ⌘Z brings it back', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { app, page, errors, itemId, card, ownId } = await openWithCheck(testInfo);
  if (CHECK_SHOTS !== undefined) fs.mkdirSync(CHECK_SHOTS, { recursive: true });
  const checkShot = async (name: string, before?: () => Promise<void>) => {
    if (CHECK_SHOTS !== undefined) await shot(page, name, before, CHECK_SHOTS);
  };
  try {
    await runMenuCommand(app, 'reader.showNotes');
    const cardRow = page.locator('[data-testid="notes-row"][data-type="check"]');
    const ownRow = page.locator(`[data-testid="notes-row"][data-id="${ownId}"]`);
    const toggle = cardRow.getByTestId('card-fold-toggle');
    await expect(cardRow).toHaveCount(1);
    await expect(ownRow).toBeVisible();
    // Page 1's head, its question first; page 2's note after. "필기 1개": the question is no 필기 (plan P-12).
    await expect(heads(page)).toHaveText(['1쪽', '2쪽']);
    expect(await rows(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['type']))).toEqual(['check', 'note']);
    await expect(countOf(page)).toHaveText('필기 1개');
    await expect(cardRow.getByTestId('card-question')).toHaveText(card.question);
    await expect(cardRow).toContainText('확인 문제');
    // No colour bar on its row (the reader's note has one: the control).
    const bar = (row: typeof ownRow) => row.evaluate((el) => getComputedStyle(el, '::before').content);
    expect(await bar(ownRow)).not.toBe('none');
    expect(await bar(cardRow)).toBe('none');
    // The answer folded: 정답 보기, no answer drawn.
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveText('정답 보기');
    await expect(cardRow.getByTestId('card-fold-answer')).toHaveCount(0);
    await page.mouse.move(1439, 899);
    await checkShot('check-folded');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveText('정답 가리기');
    await expect(cardRow.getByTestId('card-fold-answer')).toHaveText(`정답 · ${card.answer}`);
    // The fold is not the row's press: the reader stays where it was, nothing chosen.
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBeNull();
    await page.mouse.move(1439, 899);
    // The pane at rest, as the mockup draws it (the press on the fold put the focus on its row).
    await checkShot('check-open', () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()));
    await expectNoSeriousA11y(page, 'the notes pane with a check question open');
    // A screen reader does not reach inside an option: the option carries the fold. Its name is the kind and the question, Space is its key, its
    // description the fold's action and, open, the answer; the reader's polite live region says each change.
    const said = page.getByTestId('pdf-said');
    const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(cardRow).toHaveAccessibleName(new RegExp(`^확인\\s문제, ${escaped(card.question)}$`));
    await expect(cardRow).toHaveAttribute('aria-keyshortcuts', 'Space');
    await expect(cardRow).toHaveAccessibleDescription(`정답 가리기, 정답 · ${card.answer}`);
    await expect(said).toContainText(`정답 · ${card.answer}`);
    // Space on the focused row folds it again (the row's second action), and opens it.
    await cardRow.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(cardRow).toHaveAccessibleDescription('정답 보기');
    await expect(said).toContainText('정답 보기');
    await expect(cardRow).toHaveAccessibleName(new RegExp(`^확인\\s문제, ${escaped(card.question)}$`));
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(cardRow).toHaveAccessibleDescription(`정답 가리기, 정답 · ${card.answer}`);
    await expect(said).toContainText(`정답 · ${card.answer}`);
    await expectNoSeriousA11y(page, 'the notes pane with a check question opened by Space');
    await page.keyboard.press('Space');
    await expect(cardRow).toHaveAccessibleDescription('정답 보기');

    // 종류 ▾: … 펜, a separator, 확인 문제; chosen, the question alone and "확인 문제 1개", the dots off with their reason under them.
    const kind = page.getByTestId('notes-kind');
    await kind.click();
    const menu = page.getByRole('menu', { name: '종류로 거르기' });
    await expect(menu.getByRole('menuitemradio')).toHaveText(['모든 종류', '하이라이트', '밑줄', '노트', '펜', '확인 문제']);
    await expect(menu.getByRole('separator')).toHaveCount(2);
    await checkShot('kind-open');
    await page.getByTestId('notes-kind-check').click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('[data-entering], [data-exiting]')).toHaveCount(0);
    await expect(kind).toContainText('확인 문제');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toHaveAttribute('data-type', 'check');
    await expect(countOf(page)).toHaveText('확인 문제 1개');
    await expect(page.getByTestId('notes-colors')).toHaveAttribute('data-off', '');
    await expect(page.getByTestId('notes-color-1')).toHaveAttribute('aria-disabled', 'true');
    expect(await page.getByTestId('notes-color-1').evaluate((el) => getComputedStyle(el).opacity)).toBe('0.4');
    // A dot pressed changes nothing; the pointer resting on the dots brings the reason, 6 px under their row.
    // (Forced: Playwright does not press what says it is disabled; a person's click still lands on it.)
    await page.getByTestId('notes-color-4').click({ force: true });
    await expect(page.getByTestId('notes-color-4')).toHaveAttribute('aria-pressed', 'false');
    await expect(rows(page)).toHaveCount(1);
    const tip = page.getByTestId('notes-colors-tip');
    await page.mouse.move(700, 450);
    await page.getByTestId('notes-color-2').hover();
    await expect(tip.locator('.tooltip-label')).toHaveText('색으로 거르기');
    await expect(tip.locator('.tooltip-reason')).toHaveText('확인 문제에는 색이 없습니다');
    const [dotsBox, tipBox] = await Promise.all([page.getByTestId('notes-colors').boundingBox(), tip.boundingBox()]);
    expect(Math.abs(tipBox!.y - (dotsBox!.y + dotsBox!.height + 6))).toBeLessThanOrEqual(1);
    await checkShot('kind-check');
    await page.mouse.move(700, 450);
    await expect(tip).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the notes pane under 확인 문제');
    // Back to every kind; a colour on hides the question, which has none (the note of that colour stays: the control).
    await kind.click();
    await page.getByTestId('notes-kind-all').click();
    await expect(cardRow).toHaveCount(1);
    await page.getByTestId('notes-color-4').click();
    await expect(ownRow).toBeVisible();
    await expect(cardRow).toHaveCount(0);
    await page.getByTestId('notes-color-4').click();
    await expect(cardRow).toHaveCount(1);

    // A press: page 1 from its top, the row chosen (the reader was on page 3).
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { jumpToPage(n: number): void } } } }).__learnReader.getState().handle.jumpToPage(3));
    await expect(field(page)).toHaveValue('3');
    await cardRow.getByTestId('card-question').click();
    await expect(field(page)).toHaveValue('1');
    await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).selected, itemId)).toBe(card.id);
    await expect(cardRow).toHaveAttribute('aria-selected', 'true');

    // The menu (plan P-13): 필기 삭제 alone — no colour, no editing.
    await stubContextMenu(app, null);
    await cardRow.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    expect((await recordedPopups(app))[0]!.map((i) => i.label)).toEqual(['필기 삭제']);

    // ⌫ on the row deletes it in the library; ⌘Z brings it back.
    await cardRow.focus();
    await page.keyboard.press('Backspace');
    await expect(cardRow).toHaveCount(0);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).not.toBeNull();
    await expect(countOf(page)).toHaveText('필기 1개');
    await runMenuCommand(app, 'edit.undo');
    await expect(cardRow).toHaveCount(1);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).toBeNull();
    // 필기 삭제 from its menu does the same.
    await stubContextMenu(app, '필기 삭제');
    await cardRow.click({ button: 'right' });
    await expect(cardRow).toHaveCount(0);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).not.toBeNull();
    await runMenuCommand(app, 'edit.undo');
    await expect(cardRow).toHaveCount(1);
    await expect.poll(async () => (await cardRows(app, itemId))[0]!.deletedAt).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

const LONG_QUESTION = '수용체 하나가 G 단백질 50개를 켜고, 고리화효소 하나가 cAMP 200개를 만든다면 두 단계의 증폭 배율은 얼마이며, 실제 세포에서는 신호를 끄는 반응 때문에 그 배율이 어떻게 달라지는지 그림 6-4의 화살표 굵기와 함께 설명하십시오. 각 단계에서 활성화된 분자가 다음 단계의 분자를 여러 개 활성화한다는 점을 이용하십시오.';
const LONG_ANSWER = '50 × 200 = 10,000배입니다. 다만 실제 세포에서는 G 단백질의 GTP 가수분해와 포스포다이에스터레이스가 신호를 끄기 때문에 배율은 이보다 작고, 화살표가 굵어지는 정도도 그만큼 줄어듭니다. 신호를 끄는 반응의 속도가 느릴수록 한 번의 자극이 더 오래 지속됩니다.';

test('screens for the design check (M9b Task 10 fix round): a long question at its 4-line clamp, a long answer opened, a selected row, the fold under the pointer', async ({}, testInfo) => {
  test.skip(CHECK_SHOTS === undefined, 'written only for the design check (LEARN_M9B_T10_SHOTS)');
  test.setTimeout(180_000);
  fs.mkdirSync(CHECK_SHOTS!, { recursive: true });
  const { app, page, card } = await openWithCheck(testInfo, { question: LONG_QUESTION, answer: LONG_ANSWER });
  try {
    expect(card.question).toBe(LONG_QUESTION);
    await runMenuCommand(app, 'reader.showNotes');
    const cardRow = page.locator('[data-testid="notes-row"][data-type="check"]');
    const question = cardRow.getByTestId('card-question');
    await expect(cardRow).toHaveCount(1);
    // Four lines and cut: the box is shorter than its text.
    expect(await question.evaluate((el) => el.scrollHeight > el.clientHeight + 2)).toBe(true);
    await page.mouse.move(1439, 899);
    await shot(page, 'check-long-question', undefined, CHECK_SHOTS);
    await cardRow.getByTestId('card-fold-toggle').click();
    await expect(cardRow.getByTestId('card-fold-answer')).toBeVisible();
    await page.mouse.move(1439, 899);
    await shot(page, 'check-long-answer', () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()), CHECK_SHOTS);
    await cardRow.getByTestId('card-fold-toggle').click();
    // Chosen by a press, its flash over, the focus elsewhere: the selected fill.
    await question.click();
    await expect(cardRow).toHaveAttribute('aria-selected', 'true');
    await expect(cardRow).not.toHaveClass(/is-flash/, { timeout: 4_000 });
    await page.mouse.move(1439, 899);
    await shot(page, 'check-selected', () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()), CHECK_SHOTS);
    // The pointer on the fold: the row's hover and the fold's own.
    await shot(page, 'check-fold-hover', async () => {
      await page.mouse.move(700, 450);
      await cardRow.getByTestId('card-fold-toggle').hover();
    }, CHECK_SHOTS);
  } finally {
    await app.close();
  }
});

// ---- Screens for the design critique (T16): 1440 x 900, light and dark; written only when LEARN_T16_SHOTS names a folder, never a check ----

async function shot(page: Page, name: string, before?: () => Promise<void>, folder: string = SHOTS!): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
    await before?.();
    await page.waitForTimeout(150); // the repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(folder, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

test('screens for the design critique (T16): the pane empty, with a mix, a long note, a row selected and focused, a row pressed, the four segments at 13 and 15 pt, the narrow sidebar', async ({}, testInfo) => {
  test.skip(SHOTS === undefined, 'written only for the critique (LEARN_T16_SHOTS)');
  test.setTimeout(300_000);
  fs.mkdirSync(SHOTS!, { recursive: true });
  const { app, page, itemId, revisionId } = await open(testInfo);
  try {
    await runMenuCommand(app, 'reader.showNotes');
    await expect(page.getByTestId('notes-empty')).toBeVisible();
    // The right panel closed: the stage is as wide as the mockup's.
    await runMenuCommand(app, 'view.toggleInspector');
    await expect(page.getByTestId('notes-empty')).toBeVisible();
    await page.mouse.move(1439, 899);
    await shot(page, 'empty');
    const m = mix(revisionId);
    await plant(page, itemId, Object.values(m));
    await expect(rows(page)).toHaveCount(8); // page 3's pen strokes are two rows: blue and magenta
    await page.mouse.move(1439, 899);
    await shot(page, 'mix');
    // A long quote and a long note end in an ellipsis; the cursor row with the pane focused.
    await rowWith(page, LONG_QUOTE.slice(0, 12)).focus();
    await shot(page, 'long-note-cursor');
    await page.keyboard.press('ArrowUp');
    await shot(page, 'row-focused');
    // Selected and focused: a press selects the mark and keeps the focus on the row, once its flash is over.
    await rowWith(page, '아래 줄').click();
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 4_000 });
    await page.mouse.move(1439, 899);
    await shot(page, 'row-selected-focused');
    // The filter: a kind and a colour on.
    await page.getByTestId('notes-kind').click();
    await page.getByTestId('notes-kind-highlight').click();
    await page.getByTestId('notes-color-1').click();
    await page.getByTestId('notes-color-5').click();
    await page.mouse.move(1439, 899);
    await shot(page, 'filtered');
    await page.getByTestId('notes-kind').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await shot(page, 'kind-menu');
    await page.keyboard.press('Escape');
    await page.getByTestId('notes-clear').click().catch(() => page.getByTestId('notes-kind').click().then(() => page.getByTestId('notes-kind-all').click()));
    await page.getByTestId('notes-color-1').click().catch(() => undefined);
    await page.getByTestId('notes-color-5').click().catch(() => undefined);
    // Pressed: the page jumps and the mark flashes; the shot is made while it does.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shot(page, 'row-pressed', async () => {
      await page.getByTestId('reader-nav-notes').click();
      await rowWith(page, '아래 줄').click();
      await expect(page.locator('.annot-ring.is-flash')).not.toHaveCount(0);
    });
    // The segment control at 13 and 15 pt.
    // The segment shots are the resting state: no flash, the focus off the list.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.locator('.notes-row.is-flash')).toHaveCount(0, { timeout: 4_000 });
    for (const pt of [13, 15] as const) {
      await page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt);
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      await page.mouse.move(1439, 899);
      await shot(page, `segments-${pt}pt`);
    }
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 14 }));
    // More states (critique 9): the filtered-empty result, the focus rings of a dot and of the kind button, a jump from another page, a pen row pressed and selected, a scrolled list.
    await page.getByTestId('reader-nav-notes').click();
    await page.getByTestId('notes-kind').click();
    await page.getByTestId('notes-kind-note').click();
    await page.getByTestId('notes-color-4').click();
    await expect(page.getByTestId('notes-none')).toBeVisible();
    await page.mouse.move(1439, 899);
    await shot(page, 'filtered-empty');
    await page.getByTestId('notes-clear').click();
    await page.getByTestId('notes-color-2').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await shot(page, 'dot-focus');
    await page.getByTestId('notes-kind').focus();
    await shot(page, 'kind-focus');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.evaluate(() => window.scrollTo(0, 0));
    await runMenuCommand(app, 'nav.historyBack');
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(1));
    await expect(field(page)).toHaveValue('1');
    await shot(page, 'jump-from-1', async () => {
      await rowWith(page, LONG_QUOTE.slice(0, 12)).click();
      await expect(field(page)).toHaveValue('42');
      await expect(page.locator('.annot-ring.is-flash')).not.toHaveCount(0);
    });
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(1));
    await shot(page, 'pen-row-pressed', async () => {
      await rows(page).filter({ has: page.locator('.nr-pen') }).first().click();
      await expect(page.locator('.annot-ring.is-flash')).not.toHaveCount(0);
    });
    await expect(page.locator('.annot-ring.is-flash')).toHaveCount(0, { timeout: 4_000 });
    await page.mouse.move(1439, 899);
    await shot(page, 'pen-row-selected');
    await seedAnnotations(app, itemId, { highlights: 120, pages: 6 });
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), itemId);
    await expect(countOf(page)).toHaveText('필기\u00a0129개');
    await page.getByTestId('notes-list').evaluate((el) => (el.scrollTop = 900));
    await page.mouse.move(1439, 899);
    await shot(page, 'scrolled');
    // The narrow sidebar (180) with the filter on.
    await page.locator('#pane-separator').focus();
    const sidebarWidth = async () => Math.round((await page.locator('[data-pane="sidebar"]').boundingBox())!.width);
    for (let i = 0; i < 40 && (await sidebarWidth()) > 190; i += 1) await page.keyboard.press('ArrowLeft');
    expect(await sidebarWidth()).toBeGreaterThanOrEqual(170);
    await page.getByTestId('notes-kind').click();
    await page.getByTestId('notes-kind-highlight').click();
    await page.getByTestId('notes-color-1').click();
    await page.mouse.move(1439, 899);
    await shot(page, 'narrow');
    await expect(page.getByTestId('notes-pane')).toBeVisible();
    // 180 at 15 pt: the four segments and the head still fit.
    await page.evaluate(() => window.learn.prefs.set({ fontSize: 15 }));
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe('15');
    await page.mouse.move(1439, 899);
    await shot(page, 'narrow-15pt');
  } finally {
    await app.close();
  }
});
