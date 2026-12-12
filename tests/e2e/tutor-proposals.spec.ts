// M9b Task 8: the tutor's proposals at the API — a note and a check question asked for by the fake agent's `propose` script, accepted, dismissed
// and restored through window.learn.tutor.proposal, and what main wrote and announced. The fake agent only; the screens come in later tasks.
// Task 9 ("page mark"): the accepted note's mark on its page (spec 13.7) and its notes-pane row. Its shots for the design check are written only
// when LEARN_M9B_T9_SHOTS names a folder; never a check.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { AnnotationOp } from '../../packages/domain/src/annotations';
import { FIXTURES, importPaths, launch, openItem, runMenuCommand, setPdfZoom, textExtraction, textIdle, toolReads, trashItems } from './helpers';
import { annotationRows, applyOps, cardRows } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, nextFakeScript, proposalRows, settled, shaOf } from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };

type AnnPage = { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, unknown> } | undefined> } } };

test.describe('API', () => {
  test('propose: a note at a paragraph and a check question at a page are stored pending; accepting writes a page note and a card, once; dismiss and restore only move the state; a trashed material refuses', async ({}, testInfo) => {
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const [doc] = await importPaths(page, [PARAGRAPHS]);
      const itemId = doc!.id;
      await textExtraction(app, 'now');
      await textIdle(app);
      await shaOf(page, itemId);
      await consentAndChoose(page, 'fake');
      // The reader tab is open on the item, so its note store hears the announcement.
      await openItem(page, doc!.title);
      await expect(page.locator('[data-testid="tab-panel"][data-active="true"]')).toBeVisible();

      const ask = async (conversationId: string | null, script: 'propose' | 'propose-unread') => {
        await nextFakeScript(page, app, script);
        return settled(page, await askViaApi(page, { itemId, conversationId, text: '이 쪽에서 남길 만한 것을 제안해 줘.', reader: READER }));
      };
      const first = await ask(null, 'propose');
      expect(first.answer).toMatchObject({ status: 'complete', errorCode: null });

      // Two proposals, pending; the tool's two calls recorded ok; the thread carries them with their labels; nothing is written yet.
      const rows = await proposalRows(app, first.tutorMessageId);
      expect(rows.map((r) => [r.ordinal, r.kind, r.state, r.label, r.annotationId, r.cardId, r.decidedAt])).toEqual([
        [0, 'note', 'pending', '1쪽\u00a0¶1', null, null, null],
        [1, 'check', 'pending', '1쪽', null, null, null],
      ]);
      expect(rows[0]).toMatchObject({ place: { kind: 'page', pageIndex: 0, para: 0 }, anchorPrecision: 'page' });
      expect(rows[1]).toMatchObject({ place: { kind: 'page', pageIndex: 0, para: null } });
      expect((await toolReads(app, first.tutorMessageId)).filter((r) => r.tool === 'propose').map((r) => r.outcome)).toEqual(['ok', 'ok']);
      expect(first.answer.proposals?.map((p) => [p.ordinal, p.kind, p.label, p.state])).toEqual([[0, 'note', '1쪽\u00a0¶1', 'pending'], [1, 'check', '1쪽', 'pending']]);
      const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), first.conversationId);
      if (!thread.ok) throw new Error(thread.code);
      expect(thread.data.messages.find((m) => m.id === first.tutorMessageId)!.proposals?.map((p) => p.label)).toEqual(['1쪽\u00a0¶1', '1쪽']);
      expect(await annotationRows(app, itemId)).toEqual([]);
      expect(await cardRows(app, itemId)).toEqual([]);

      // The note, accepted: a page-anchored note naming its answer, announced to the open reader's store.
      const accepted = await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 0, action: 'accept' });
      expect(accepted).toMatchObject({ ok: true, data: { state: 'accepted', result: { kind: 'annotation', live: true } } });
      const noteId = accepted.ok ? accepted.data.result!.id : '';
      const notes = await annotationRows(app, itemId);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ id: noteId, type: 'note', originMessageId: first.tutorMessageId, deletedAt: null, anchor: { kind: 'pdf', precision: 'page', pageIndex: 0 } });
      await expect.poll(() => page.evaluate(([iid, id]) => (window as unknown as AnnPage).__learnAnnotations.getState().items[iid!]?.records.has(id!) ?? false, [itemId, noteId] as const), 'the open reader reads the accepted note').toBe(true);

      // The check question, accepted: one card on that page.
      const card = await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 1, action: 'accept' });
      expect(card).toMatchObject({ ok: true, data: { state: 'accepted', result: { kind: 'card', live: true } } });
      const cards = await cardRows(app, itemId);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({ originMessageId: first.tutorMessageId, deletedAt: null, anchor: { kind: 'pdf', pageIndex: 0 } });
      expect((await proposalRows(app, first.tutorMessageId)).map((r) => r.state)).toEqual(['accepted', 'accepted']);

      // The same note again: it is no longer pending.
      expect(await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 0, action: 'accept' })).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
      expect(await annotationRows(app, itemId)).toHaveLength(1);

      // A new question's note: dismiss, restore, dismiss — and no row of the reader's.
      const second = await ask(first.conversationId, 'propose');
      const one = { messageId: second.tutorMessageId, ordinal: 0 };
      const stateOf = async () => (await proposalRows(app, second.tutorMessageId))[0]!.state;
      expect(await decideViaApi(page, { ...one, action: 'dismiss' })).toMatchObject({ ok: true, data: { state: 'dismissed' } });
      expect(await stateOf()).toBe('dismissed');
      expect(await decideViaApi(page, { ...one, action: 'restore' })).toMatchObject({ ok: true, data: { state: 'pending' } });
      expect(await stateOf()).toBe('pending');
      expect(await decideViaApi(page, { ...one, action: 'dismiss' })).toMatchObject({ ok: true, data: { state: 'dismissed' } });
      expect(await stateOf()).toBe('dismissed');
      expect(await annotationRows(app, itemId)).toHaveLength(1);
      expect(await cardRows(app, itemId)).toHaveLength(1);

      // A note accepted with a card's text is refused for its shape and stays pending; the question of the same answer takes its own edited text.
      expect(await decideViaApi(page, { messageId: second.tutorMessageId, ordinal: 1, action: 'accept', edited: { text: '노트의 글' } })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
      expect((await proposalRows(app, second.tutorMessageId))[1]!.state).toBe('pending');

      // A proposal at a place the answer had not read is refused by the tool, once; after the read the same proposal is stored.
      const unread = await ask(first.conversationId, 'propose-unread');
      const reads = await toolReads(app, unread.tutorMessageId);
      expect(reads.filter((r) => r.tool === 'propose').map((r) => [r.outcome, r.errorCode])).toEqual([['refused', 'UNVERIFIED_PLACE'], ['ok', null]]);
      expect(await proposalRows(app, unread.tutorMessageId)).toHaveLength(1);

      // The material in the trash: the proposal still pending is refused in the words of the greyed button.
      expect(await trashItems(page, [itemId])).toBe(1);
      const refused = await decideViaApi(page, { messageId: second.tutorMessageId, ordinal: 1, action: 'accept' });
      expect(refused).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', message: '이 자료가 휴지통에 있습니다.' });
      expect((await proposalRows(app, second.tutorMessageId))[1]!.state).toBe('pending');
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

/** What the page's E2E hooks give: the annotation probe (viewers/pdf/annotationProbe.ts) and the reader's handle. */
type MarkWin = {
  __learnAnnotations: {
    drawn(pageIndex: number): Array<{ id: string; mark?: [number, number] }>;
    toPdf(pageIndex: number, x: number, y: number): [number, number];
    state(itemId: string): { loaded: boolean; save: { unsaved: number } };
    getState(): { reload(itemId: string): Promise<void> };
  };
  __learnReader: { getState(): { handle: { jumpToPage(n: number): void } } };
};
const SHOTS = process.env['LEARN_M9B_T9_SHOTS'];

/** The note's mark on page `pageIndex` carried back to page space (its centre through pdf.js's own conversion), read with the layer in one step; null while it is not drawn. */
const markPoint = (page: Page, pageIndex: number, id: string) =>
  page.evaluate(([n, mark]) => {
    const probe = (window as unknown as MarkWin).__learnAnnotations;
    const found = probe.drawn(n!).find((d) => d.id === mark);
    return found?.mark ? probe.toPdf(n!, found.mark[0], found.mark[1]) : null;
  }, [pageIndex, id] as const);
const jumpTo = (page: Page, n: number) => page.evaluate((to) => (window as unknown as MarkWin).__learnReader.getState().handle.jumpToPage(to), n);
const apart = (a: readonly number[] | null, b: readonly number[]) => (a === null ? Infinity : Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!));

/** Screens for the design check, light and dark, at the window's size; never a check. */
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.waitForTimeout(400); // the page's last repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

/** The line a paragraph's head starts: its text-layer span's left edge and its box across the line, in page space (pdf.js's own conversion, in one step). */
const lineOf = (page: Page, pageIndex: number, head: string) =>
  page.evaluate(([n, h]) => {
    const pageDiv = document.querySelector<HTMLElement>(`.pdfViewer .page[data-page-number="${n! + 1}"]`)!;
    const span = [...pageDiv.querySelectorAll<HTMLElement>('.textLayer span:not(.markedContent)')].find((s) => (s.textContent ?? '').startsWith((h as string).slice(0, 10)))!;
    const [b, r] = [pageDiv.getBoundingClientRect(), span.getBoundingClientRect()];
    const toPdf = (window as unknown as MarkWin).__learnAnnotations.toPdf;
    const [x, top] = toPdf(n as number, r.left - b.left, r.top - b.top);
    const [, bottom] = toPdf(n as number, r.left - b.left, r.bottom - b.top);
    return { x, top, bottom };
  }, [pageIndex, head] as const);
const TUTOR_NOTE = '튜터 제안에서 저장한 노트';
type Para = { from: number; to: number; head: string };

/**
 * paragraphs.pdf open at 100 %, its text read, the fake agent chosen; the note proposed at page 1's first paragraph (propose) and the one at page 2
 * with no paragraph (propose-unread: the page after the one on screen) accepted, and a note of the reader's own on page 1 (the control); the notes
 * pane shown.
 */
async function openWithNotes(testInfo: { outputPath(...p: string[]): string }) {
  // The shots follow the app's theme (no colour scheme emulated); the check itself runs as every spec does.
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), SHOTS === undefined ? {} : { colorScheme: null });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const [doc] = await importPaths(page, [PARAGRAPHS]);
  const itemId = doc!.id;
  await textExtraction(app, 'now');
  await textIdle(app);
  await shaOf(page, itemId);
  await consentAndChoose(page, 'fake');
  await openItem(page, doc!.title);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await page.waitForFunction(() => (window as unknown as Partial<MarkWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
  await setPdfZoom(page, 1);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');

  const ask = async (conversationId: string | null, script: 'propose' | 'propose-unread', pageIndex = 0) => {
    await nextFakeScript(page, app, script);
    return settled(page, await askViaApi(page, { itemId, conversationId, text: '이 쪽에서 남길 만한 것을 노트로 정리해 줘.', reader: { ...READER, pageIndex } }));
  };
  const accept = async (messageId: string): Promise<string> => {
    const r = await decideViaApi(page, { messageId, ordinal: 0, action: 'accept' });
    if (!r.ok) throw new Error(r.code);
    return r.data.result!.id;
  };
  const rowOf = async (id: string) => (await annotationRows(app, itemId)).find((r) => r.id === id)!;
  const first = await ask(null, 'propose');
  const noteId = await accept(first.tutorMessageId);
  const unread = await ask(first.conversationId, 'propose-unread');
  expect((await proposalRows(app, unread.tutorMessageId))[0]).toMatchObject({ kind: 'note', place: { kind: 'page', pageIndex: 1, para: null } });
  const cornerId = await accept(unread.tutorMessageId);
  const para = ((await rowOf(noteId)).body as { para?: Para }).para!;
  expect(para.head.length).toBeGreaterThan(0);
  expect(((await rowOf(cornerId)).body as { para?: unknown }).para).toBeUndefined();

  // A note of the reader's own beside them (a point near the page's right edge), for the controls.
  const ownId = randomUUID();
  const own = await applyOps(page, itemId, [{ op: 'create', annotation: { id: ownId, type: 'note', color: 4, anchor: { kind: 'pdf', revisionId: doc!.revisionId, precision: 'region', pageIndex: 0, quads: [[540, 700, 540, 700, 540, 700, 540, 700]], coordinateSpace: 'pdf-user-space' }, body: { text: '내 노트' } } } as AnnotationOp]);
  expect(own.ok).toBe(true);
  await page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.getState().reload(id), itemId);
  await runMenuCommand(app, 'reader.showNotes');
  await expect(page.locator(`[data-testid="notes-row"][data-id="${ownId}"]`)).toBeVisible();
  return { app, page, errors, itemId, conversationId: first.conversationId, ask, accept, rowOf, noteId, cornerId, ownId, para };
}

test.describe('page mark', () => {
  test('a note saved from a proposal stands 14 pt before its paragraph\'s first line (an indented one too), mid-way across the line\'s box, the same point at 100 % · 0° and 200 % · 90°; a note with no paragraph 24 · 24 pt in from the page\'s top left; editing its text keeps its paragraph', async ({}, testInfo) => {
    const { app, page, errors, ask, accept, rowOf, conversationId, noteId, cornerId, ownId, para } = await openWithNotes(testInfo);
    try {
      // The rows: a tutor note's says where it came from in its description (its tooltip is the next test's); the reader's own says nothing.
      for (const id of [noteId, cornerId]) {
        const row = page.locator(`[data-testid="notes-row"][data-id="${id}"]`);
        await expect(row).toHaveAttribute('aria-description', TUTOR_NOTE);
        await expect(row, 'no system tooltip beside the app\'s').not.toHaveAttribute('title', /./);
      }
      await expect(page.locator(`[data-testid="notes-row"][data-id="${ownId}"]`)).not.toHaveAttribute('aria-description', /./);
      // The page note is the first row of its page (a page anchor stands above every place on it).
      await expect(page.locator('[data-testid="notes-row"]').first()).toHaveAttribute('data-id', noteId);

      // 100 % · 0°: the mark stands left of the paragraph's first line, 14 pt before its start, mid-way across the line's box in the text layer.
      await expect.poll(() => markPoint(page, 0, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
      const upright = (await markPoint(page, 0, noteId))!;
      const line = await lineOf(page, 0, para.head);
      expect(upright[0], 'left of the first line').toBeLessThan(line.x);
      expect(Math.abs(line.x - upright[0] - 14), `14 pt before the line (${upright[0]} vs ${line.x})`).toBeLessThanOrEqual(2);
      expect(Math.abs(upright[1] - (line.top + line.bottom) / 2), `mid-way across the line's box (${upright[1]} vs ${line.bottom}–${line.top})`).toBeLessThanOrEqual(1);
      await shot(page, 'page-note-paragraph');

      // The note with no paragraph: 24 pt · 24 pt in from the top left of page 2 (595 × 842).
      await jumpTo(page, 2);
      await expect.poll(async () => apart(await markPoint(page, 1, cornerId), [24, 818]), { message: 'the corner note on page 2' }).toBeLessThanOrEqual(2);
      await shot(page, 'page-note-corner');

      // A paragraph whose first line is indented (page 2's first, the page on screen): the mark is 14 pt before the indented start, not the margin.
      const indented = await ask(conversationId, 'propose', 1);
      const indentId = await accept(indented.tutorMessageId);
      const indentPara = ((await rowOf(indentId)).body as { para?: Para }).para!;
      await expect.poll(() => markPoint(page, 1, indentId), { message: 'the indented paragraph\'s mark on page 2' }).not.toBeNull();
      const indentAt = (await markPoint(page, 1, indentId))!;
      const indentLine = await lineOf(page, 1, indentPara.head);
      expect(indentLine.x, 'the first line is indented (18 pt in from the 56 pt margin)').toBeGreaterThan(70);
      expect(Math.abs(indentLine.x - indentAt[0] - 14), `14 pt before the indented line (${indentAt[0]} vs ${indentLine.x})`).toBeLessThanOrEqual(2);
      expect(Math.abs(indentAt[1] - (indentLine.top + indentLine.bottom) / 2)).toBeLessThanOrEqual(1);
      await shot(page, 'page-note-indent');

      // 200 % · 90°: the same points of the pages (the reader's turn is not the page's own: the corner stays the page's).
      await setPdfZoom(page, 2);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '2');
      await runMenuCommand(app, 'reader.rotateCw');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
      await expect.poll(async () => apart(await markPoint(page, 1, cornerId), [24, 818]), { message: 'the corner note at 200 % · 90°' }).toBeLessThanOrEqual(2);
      const toMark = (n: number, id: string) => page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-annot-mark="${id}"]`).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
      if (SHOTS !== undefined) await toMark(2, cornerId);
      await shot(page, 'page-note-corner-turned');
      await jumpTo(page, 1);
      await expect.poll(async () => apart(await markPoint(page, 0, noteId), upright), { message: 'the paragraph note at 200 % · 90°' }).toBeLessThanOrEqual(2);
      if (SHOTS !== undefined) await toMark(1, noteId);
      await shot(page, 'page-note-turned');
      await runMenuCommand(app, 'reader.rotateCcw');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
      await setPdfZoom(page, 1);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');

      // Its text edited in the pop-over: the paragraph stays in its body, and the mark where it was.
      await expect.poll(() => markPoint(page, 0, noteId)).not.toBeNull();
      const at = await page.evaluate((id) => {
        const el = document.querySelector<HTMLElement>(`.pdfViewer .page[data-page-number="1"] [data-annot-mark="${id}"]`)!;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, noteId);
      await page.mouse.click(at.x, at.y);
      await expect(page.getByTestId('annot-pop')).toBeVisible();
      await page.getByTestId('annot-pop-note').fill('내가 고친 노트');
      await expect.poll(async () => ((await rowOf(noteId)).body as { text: string }).text).toBe('내가 고친 노트');
      expect((await rowOf(noteId)).body).toEqual({ text: '내가 고친 노트', para });
      expect((await rowOf(noteId)).anchor).toMatchObject({ kind: 'pdf', precision: 'page', pageIndex: 0 });
      expect(apart(await markPoint(page, 0, noteId), upright)).toBeLessThanOrEqual(2);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('a tutor note\'s row has the app\'s tooltip "튜터 제안에서 저장한 노트" 6 px under it, after a hover\'s rest and at once on the keyboard\'s cursor; the reader\'s own row has none', async ({}, testInfo) => {
    const { app, page, errors, noteId, ownId } = await openWithNotes(testInfo);
    try {
      const tip = page.getByTestId('notes-row-tip');
      const tutorRow = page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`);
      const ownRow = page.locator(`[data-testid="notes-row"][data-id="${ownId}"]`);
      // The pointer comes from the window's middle, as a person's does (helpers.ts hoverLikeUser), and rests on the row.
      const centre = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
      await page.mouse.move(centre[0], centre[1]);
      await ownRow.hover();
      await page.waitForTimeout(900); // past the 600 ms rest: nothing comes for the reader's own row
      await expect(tip, 'the reader\'s own note: no tooltip').toHaveCount(0);
      await tutorRow.hover();
      await expect(tip).toHaveText(TUTOR_NOTE);
      await expect(tip).toHaveAttribute('role', 'tooltip');
      // Under the row, 6 px, centred on it, inside the sidebar.
      const [row, box, side] = await Promise.all([tutorRow.boundingBox(), tip.boundingBox(), page.locator('.sidebar').boundingBox()]);
      expect(Math.abs(box!.y - (row!.y + row!.height + 6)), `6 px under the row (${box!.y} vs ${row!.y + row!.height})`).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.x + box!.width / 2 - (row!.x + row!.width / 2))).toBeLessThanOrEqual(1);
      expect(box!.x).toBeGreaterThanOrEqual(side!.x + 4);
      expect(box!.x + box!.width).toBeLessThanOrEqual(side!.x + side!.width - 4);
      await shot(page, 'page-note-row-tip');
      // The pointer leaves: the tooltip goes.
      await page.mouse.move(centre[0], centre[1]);
      await expect(tip).toHaveCount(0);

      // The keyboard: the reader's own row (a press puts the cursor there: no tooltip), then ↑ to the tutor note's row — its tooltip at once; ↓ back takes it away.
      await ownRow.click();
      await expect(ownRow).toBeFocused();
      await expect(tip).toHaveCount(0);
      await page.keyboard.press('ArrowUp');
      await expect(tutorRow).toBeFocused();
      await expect(tip).toHaveText(TUTOR_NOTE);
      await page.keyboard.press('ArrowDown');
      await expect(ownRow).toBeFocused();
      await expect(tip).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

test.describe('cards', () => {
  test('a jump to a check question (the 확인 문제로 저장했습니다 chip\'s): the 필기 pane shows, the question\'s row is chosen and flashes, the reader stands on its page; a card that is gone drops the jump', async ({}, testInfo) => {
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const [doc] = await importPaths(page, [PARAGRAPHS]);
      const itemId = doc!.id;
      await textExtraction(app, 'now');
      await textIdle(app);
      await shaOf(page, itemId);
      await consentAndChoose(page, 'fake');
      await openItem(page, doc!.title);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
      await page.waitForFunction(() => (window as unknown as Partial<MarkWin>).__learnAnnotations?.drawn !== undefined);
      await expect.poll(() => page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
      await nextFakeScript(page, app, 'propose');
      const asked = await settled(page, await askViaApi(page, { itemId, conversationId: null, text: '확인 문제를 하나 내 주세요.', reader: READER }));
      const accepted = await decideViaApi(page, { messageId: asked.tutorMessageId, ordinal: 1, action: 'accept' });
      if (!accepted.ok) throw new Error(accepted.code);
      const cardId = accepted.data.result!.id;
      type CardWin = { __learnAnnotations: { getState(): { items: Record<string, { cards: Array<{ id: string }> } | undefined> }; state(id: string): { selected: string | null } }; __learnReader: { getState(): { pendingJump: unknown; setPendingJump(j: unknown): void; handle: { jumpToPage(n: number): void } } } };
      await expect.poll(() => page.evaluate(([i, c]) => (window as unknown as CardWin).__learnAnnotations.getState().items[i!]?.cards.some((x) => x.id === c) ?? false, [itemId, cardId] as const)).toBe(true);
      const field = page.getByTestId('pdf-page-field');
      const jump = (id: string) => page.evaluate((c) => (window as unknown as CardWin).__learnReader.getState().setPendingJump({ kind: 'card', cardId: c }), id);
      const pending = () => page.evaluate(() => (window as unknown as CardWin).__learnReader.getState().pendingJump);
      const selected = () => page.evaluate((id) => (window as unknown as CardWin).__learnAnnotations.state(id).selected, itemId);

      // The sidebar on another list, the reader on page 3.
      await page.getByTestId('reader-nav-thumbnails').click();
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      const row = page.locator(`[data-testid="notes-row"][data-id="${cardId}"]`);
      await jump(cardId);
      // The flash first: it lasts 1.5 s.
      await expect(row).toHaveClass(/is-flash/);
      await expect.poll(pending).toBeNull();
      await expect(page.getByTestId('reader-nav-notes')).toBeChecked();
      await expect(row).toHaveAttribute('aria-selected', 'true');
      await expect(field).toHaveValue('1');
      expect(await selected()).toBe(cardId);
      // The flash is a moment's: 1.5 s, then the row stays chosen.
      await expect(row).not.toHaveClass(/is-flash/, { timeout: 4_000 });
      await expect(row).toHaveAttribute('aria-selected', 'true');

      // Gone (⌫ on its row): the jump is dropped and nothing moves.
      await row.focus();
      await page.keyboard.press('Backspace');
      await expect(row).toHaveCount(0);
      await page.getByTestId('reader-nav-thumbnails').click();
      await jumpTo(page, 2);
      await expect(field).toHaveValue('2');
      await jump(cardId);
      await expect.poll(pending).toBeNull();
      await expect(page.getByTestId('reader-nav-thumbnails')).toBeChecked();
      await expect(field).toHaveValue('2');
      expect(await selected()).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
