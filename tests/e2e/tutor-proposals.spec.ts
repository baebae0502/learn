// M9b Task 8: the tutor's proposals at the API — a note and a check question asked for by the fake agent's `propose` script, accepted, dismissed
// and restored through window.learn.tutor.proposal, and what main wrote and announced. The fake agent only; the screens come in later tasks.
// Task 9 ("page mark"): the accepted note's mark on its page (spec 13.7) and its notes-pane row. Its shots for the design check are written only
// when LEARN_M9B_T9_SHOTS names a folder; never a check.
// Task 11 ("card"): the cards under the answer (spec 13.5, 13.6) — the place chip, the note or the question with its answer folded, off while
// the answer comes, 노트로 저장 · 문제로 저장 · 버리기 · 되살리기 and the lines that stand for decided cards, through the screen. Its shots are
// written only when LEARN_M9B_T11_SHOTS names a folder.
// Task 12 ("states"): 고치기 (⌘↩ saves, esc goes back, a blank field puts the save off), the save off with its reason (the material in the trash,
// taken out of the session), the line of a saved note or question deleted since and brought back (live, with no reload), a decision made
// elsewhere read again, and the refusal and limit chips. Its shots are written only when LEARN_M9B_T12_SHOTS names a folder.
// Task 14 ("M9b journey"): spec 1.2's proposal line, each of its steps asserted once — the journey on one PDF, then an unread page's proposal, a
// session of two materials and a recording.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { AnnotationOp } from '../../packages/domain/src/annotations';
import { FIXTURES, importPaths, ipcCalls, launch, libraryTab, mainWindow, openItem, paragraphs, readerTab, runMenuCommand, setPdfZoom, textExtraction, textIdle, toolReads, trashItems, tutorFakeScript, videoReady } from './helpers';
import { annotationRows, applyOps, cardRows, plant } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, holdAnswerAtText, importRecording, nextFakeScript, proposalRows, seedProposeRead, settled, shaOf } from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const SAMPLE = path.join(FIXTURES, 'sample.pdf');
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

// ---- Task 11: the cards under the answer, through the screen ----

const SHOTS11 = process.env['LEARN_M9B_T11_SHOTS'];
const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };
const nb = (s: string | null) => (s ?? '').replace(/ /g, ' ');

/** A shot for the design check, light and dark, with `target` (a card or a line) brought into the column's view first; never a check. */
async function cardShot(page: Page, name: string, target?: ReturnType<Page['locator']>): Promise<void> {
  if (SHOTS11 === undefined) return;
  if (target !== undefined) await target.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.waitForTimeout(400); // the page's last repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(SHOTS11, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

const composerInput = (page: Page) => page.getByTestId('tutor-input');
async function sendFromComposer(page: Page, text: string): Promise<void> {
  await expect(composerInput(page)).toBeEditable();
  await composerInput(page).click();
  await page.keyboard.insertText(text);
  await expect(composerInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}
/** A question sent from the composer, and its own answer once it ended (the answers drawn before it are counted first). */
async function ask(page: Page, text: string): Promise<ReturnType<Page['locator']>> {
  const before = await page.getByTestId('tutor-answer').count();
  await sendFromComposer(page, text);
  const answer = page.getByTestId('tutor-answer').nth(before);
  await expect(answer).toHaveAttribute('data-status', 'complete');
  return answer;
}
/** The tutor's answers of the session the tab shows, in order, as main stores them. */
async function answerIds(page: Page): Promise<string[]> {
  const conversationId = await page.getByTestId('tutor-conversation').getAttribute('data-conversation-id');
  const r = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id! }), conversationId);
  if (!r.ok) throw new Error(r.code);
  return r.data.messages.filter((m) => m.role === 'tutor').map((m) => m.id);
}
/** The pointer brought from the window's middle onto `target` and resting there, as a person's does (helpers.ts hoverLikeUser). */
async function hoverOn(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  const [x, y] = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
  await page.mouse.move(x, y);
  await target.hover();
}

/** The parts of a tutor's turn in the order they stand: its text, its foot (copy, how it ended), a failure's or unverified notice, its proposals. */
const turnOrder = (answer: ReturnType<Page['locator']>) =>
  answer.evaluate((el) =>
    [...el.children].flatMap((c) => {
      if (c.classList.contains('body')) return ['body'];
      if (c.classList.contains('tutor-foot-row')) return ['foot'];
      if (c.classList.contains('tutor-notice')) return ['notice'];
      if (c.getAttribute('data-testid') === 'tutor-proposals') return ['proposals'];
      return [];
    }),
  );

/** paragraphs.pdf open at 100 % and 1440 wide, its text read, 튜터 shown, the consent given and the fake chosen with the `propose` script. */
async function atCards(testInfo: { outputPath(...p: string[]): string }, o: { themed?: boolean } = {}) {
  const themed = o.themed ?? SHOTS11 !== undefined;
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { ...UNSET, ...(themed ? { colorScheme: null } : {}) });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Before any panel starts an agent ahead: the one agent of the test runs this script for every question.
  await tutorFakeScript(app, 'propose');
  await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
  const [doc] = await importPaths(page, [PARAGRAPHS]);
  const itemId = doc!.id;
  await textExtraction(app, 'now');
  await textIdle(app);
  await shaOf(page, itemId);
  await openItem(page, doc!.title);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await page.waitForFunction(() => (window as unknown as Partial<MarkWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
  await setPdfZoom(page, 1);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
  await consentAndChoose(page, 'fake');
  await expect(page.getByTestId('tutor-empty')).toBeVisible();
  return { app, page, errors, itemId, revisionId: doc!.revisionId };
}

test.describe('card', () => {
  test('a note and a check question under the answer: Learn\'s line, the head, the place chip and the folded answer; off with their reason while the answer comes; a long note cut at eight lines until 더 보기', async ({}, testInfo) => {
    test.setTimeout(180_000);
    const { app, page, errors } = await atCards(testInfo);
    try {
      // Held on the answer's text, after the two proposals: the cards stand at once, their actions off with the reason.
      const hold = await holdAnswerAtText(app, '노트 하나와');
      await sendFromComposer(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      await expect.poll(() => hold.held()).toBe(true);
      const answer = page.getByTestId('tutor-answer').first();
      await expect(answer).toHaveAttribute('data-status', 'streaming');
      const cards = answer.getByTestId('proposal-card');
      await expect(cards).toHaveCount(2);
      // While it comes the turn has no foot: the cards stand right under its text.
      expect(await turnOrder(answer)).toEqual(['body', 'proposals']);
      for (const [k, save, name] of [[0, '노트로 저장', '버리기'], [1, '문제로 저장', '버리기']] as const) {
        await expect(cards.nth(k).getByTestId('proposal-save')).toHaveText(save);
        await expect(cards.nth(k).getByTestId('proposal-save')).toHaveAttribute('aria-disabled', 'true');
        await expect(cards.nth(k).getByTestId('proposal-save')).toHaveAccessibleDescription('답을 받는 중입니다');
        await expect(cards.nth(k).getByTestId('proposal-dismiss')).toHaveText(name);
        await expect(cards.nth(k).getByTestId('proposal-dismiss')).toHaveAttribute('aria-disabled', 'true');
        // 고치기 too: all three are off while the answer comes (spec 13.5 "셋 다").
        await expect(cards.nth(k).getByTestId('proposal-edit')).toHaveText('고치기');
        await expect(cards.nth(k).getByTestId('proposal-edit')).toHaveAttribute('aria-disabled', 'true');
        await expect(cards.nth(k).getByTestId('proposal-edit')).toHaveAccessibleDescription('답을 받는 중입니다');
      }
      // The tooltip names the button and its reason, 6 px under it (design-spec 6; mockup ① streaming).
      const save = cards.first().getByTestId('proposal-save');
      await hoverOn(page, save);
      const tip = page.getByRole('tooltip');
      await expect(tip).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
      const [button, box] = [(await save.boundingBox())!, (await tip.boundingBox())!];
      expect(Math.abs(box.y - (button.y + button.height + 6)), `6 px under the button (${box.y} vs ${button.y + button.height})`).toBeLessThanOrEqual(1.5);
      // A press does nothing while the answer comes (the control: the same press decides once it ended).
      await save.click({ force: true });
      // From the keyboard the tooltip opens at once (the shot keeps it); the off button keeps the focus.
      await page.mouse.move(10, 10);
      await cards.first().getByTestId('proposal-edit').focus();
      await page.keyboard.press('Tab');
      await expect(save).toBeFocused();
      await expect(tip).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
      await cardShot(page, 'card-streaming', cards.last());
      await hold.release();
      await expect(answer).toHaveAttribute('data-status', 'complete');
      await expect(cards).toHaveCount(2);
      await expect(cards.first().getByTestId('proposal-save')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(cards.first().getByTestId('proposal-save')).toHaveAccessibleDescription('');
      // Ended: the answer's own lines first — copy right under the text —, then Learn's line and the cards last (mockup ①, design-spec 2.6).
      await expect.poll(() => turnOrder(answer)).toEqual(['body', 'foot', 'proposals']);
      const [copy, note] = [(await answer.getByTestId('tutor-copy').boundingBox())!, (await answer.getByTestId('tutor-learn-note').boundingBox())!];
      expect(copy.y + copy.height, 'copy stands above Learn\'s line').toBeLessThanOrEqual(note.y);

      // Learn's line, once, over the cards; each card a group named by its kind and place, its head and chip.
      await expect(answer.getByTestId('tutor-learn-note')).toHaveCount(1);
      await expect(answer.getByTestId('tutor-learn-note')).toHaveText('제안은 저장하기 전까지 노트와 확인 문제에 더해지지 않습니다.');
      await expect(cards.nth(0)).toHaveAttribute('role', 'group');
      expect(nb(await cards.nth(0).getAttribute('aria-label'))).toBe('노트 제안 · 1쪽 ¶1');
      expect(nb(await cards.nth(1).getAttribute('aria-label'))).toBe('확인 문제 제안 · 1쪽');
      await expect(cards.nth(0).locator('.pc-kind')).toHaveText('노트 제안');
      await expect(cards.nth(1).locator('.pc-kind')).toHaveText('확인 문제 제안');
      await expect(cards.nth(0).getByTestId('proposal-place')).toHaveText('1쪽 ¶1');
      await expect(cards.nth(1).getByTestId('proposal-place')).toHaveText('1쪽');
      await expect(cards.nth(0).getByTestId('proposal-text')).toContainText('— 핵심 정리');
      await expect(cards.nth(1).getByTestId('proposal-text')).toHaveText('1쪽의 첫 문단이 말하는 것은 무엇입니까?');
      // Tab order: the chip, 정답 보기, 버리기, 고치기, the save.
      await cards.nth(1).getByTestId('proposal-place').focus();
      for (const id of ['proposal-answer-toggle', 'proposal-dismiss', 'proposal-edit', 'proposal-save']) {
        await page.keyboard.press('Tab');
        await expect(cards.nth(1).getByTestId(id)).toBeFocused();
      }
      await cardShot(page, 'card-note-check', cards.last());

      // The answer folded: 정답 보기 opens "정답 · …", 정답 가리기 folds it again.
      const fold = cards.nth(1).getByTestId('proposal-answer-toggle');
      await expect(fold).toHaveText('정답 보기');
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await expect(cards.nth(1).getByTestId('proposal-answer-answer')).toHaveCount(0);
      await fold.click();
      await expect(cards.nth(1).getByTestId('proposal-answer-answer')).toHaveText(/^정답 · .+/);
      await expect(fold).toHaveText('정답 가리기');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await cardShot(page, 'card-check-open', cards.last());
      await fold.click();
      await expect(cards.nth(1).getByTestId('proposal-answer-answer')).toHaveCount(0);
      await expect(fold).toHaveText('정답 보기');
      // The note of one line is not cut: no 더 보기 (the control of the next answer's).
      await expect(cards.nth(0).getByTestId('proposal-more')).toHaveCount(0);

      // A question that asks it long: the nine-line note is cut at eight lines until 더 보기, then whole.
      const long = await ask(page, '이 쪽을 길게 노트로 정리해 주세요.');
      const longText = long.getByTestId('proposal-card').first().getByTestId('proposal-text');
      await expect(longText).toContainText('· 줄 9');
      const lines = (el: HTMLElement) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
      await expect.poll(() => longText.evaluate(lines)).toBe(8);
      expect(await longText.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
      const more = long.getByTestId('proposal-more');
      await expect(more).toHaveText('더 보기');
      await cardShot(page, 'card-long-more', long.getByTestId('proposal-card').first());
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(more).toHaveCount(0);
      await expect.poll(() => longText.evaluate(lines)).toBe(9);
      expect(await longText.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      await expect(longText, 'the focus goes to the text 더 보기 opened').toBeFocused();
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('노트로 저장 and 문제로 저장 make the note and the check question; the lines say so and their chips go there; 버리기 and 되살리기; nothing is made without a press, ⌘Z leaves a saved note, and a reload draws the same lines', async ({}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page, errors, itemId, revisionId } = await atCards(testInfo);
    try {
      const field = page.getByTestId('pdf-page-field');
      const first = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const [firstId] = await answerIds(page);
      const cards = first.getByTestId('proposal-card');
      await expect(cards).toHaveCount(2);
      // Nothing is made before a press.
      expect(await annotationRows(app, itemId)).toEqual([]);
      expect(await cardRows(app, itemId)).toEqual([]);

      // The place chip: the reader on page 3 goes to page 1 and marks the paragraph.
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await cards.nth(0).getByTestId('proposal-place').click();
      await expect(field).toHaveValue('1');
      await expect(page.getByTestId('cite-para').first(), 'the paragraph marked').toBeVisible();

      // A highlight of the reader's own, undoable (the positive control of ⌘Z below).
      const [highlight] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [0, 2] }]);
      await expect.poll(async () => (await annotationRows(app, itemId)).some((r) => r.id === highlight)).toBe(true);

      // 노트로 저장: the card becomes its line, the note is on its page and in the 필기 pane.
      await cards.nth(0).getByTestId('proposal-save').click();
      const lines = first.getByTestId('proposal-line');
      await expect(lines).toHaveCount(1);
      await expect(cards).toHaveCount(1);
      await expect(lines.nth(0)).toHaveAttribute('data-line', 'accepted');
      await expect(lines.nth(0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
      await expect(lines.nth(0).getByTestId('proposal-made')).toHaveText('1쪽 ¶1');
      // The line is said through the tutor's polite live region, which stood before its words changed; the line itself is plain markup (no live
      // region of its own, one per decided card).
      const said = page.getByTestId('tutor-said');
      await expect(said).toHaveAttribute('role', 'status');
      await expect(said).toHaveText('노트로 저장했습니다 · 1쪽 ¶1');
      expect(await lines.nth(0).getAttribute('role')).toBeNull();
      const rows = await proposalRows(app, firstId!);
      expect(rows.map((r) => r.state)).toEqual(['accepted', 'pending']);
      const noteId = rows[0]!.annotationId!;
      expect((await annotationRows(app, itemId)).find((r) => r.id === noteId)).toMatchObject({ type: 'note', anchor: { kind: 'pdf', precision: 'page', pageIndex: 0 }, deletedAt: null });
      await expect.poll(() => markPoint(page, 0, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
      await runMenuCommand(app, 'reader.showNotes');
      await expect(page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`)).toBeVisible();
      await cardShot(page, 'accepted-note', lines.nth(0));

      // ⌘Z is the reader's: it takes back the highlight, and the saved note stays (N37).
      await runMenuCommand(app, 'edit.undo');
      await expect.poll(async () => (await annotationRows(app, itemId)).find((r) => r.id === highlight)?.deletedAt ?? null, { message: 'the highlight taken back' }).not.toBeNull();
      expect((await annotationRows(app, itemId)).find((r) => r.id === noteId)?.deletedAt).toBeNull();
      await expect(lines.nth(0)).toHaveAttribute('data-line', 'accepted');

      // The line's chip: the reader goes to the note, which flashes.
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await lines.nth(0).getByTestId('proposal-made').click();
      await expect(page.locator(`[data-annot-mark="${noteId}"]`)).toHaveClass(/is-flash/);
      await expect(field).toHaveValue('1');

      // 문제로 저장 from the keyboard: the line takes the focus on its chip; the chip chooses the question's row in the 필기 pane.
      await cards.nth(0).getByTestId('proposal-save').focus();
      await page.keyboard.press('Enter');
      await expect(lines).toHaveCount(2);
      await expect(cards).toHaveCount(0);
      await expect(lines.nth(1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
      await expect(lines.nth(1).getByTestId('proposal-made')).toHaveText('1쪽');
      await expect(lines.nth(1).getByTestId('proposal-made')).toBeFocused();
      await expect(said).toHaveText('확인 문제로 저장했습니다 · 1쪽');
      const cardId = (await proposalRows(app, firstId!))[1]!.cardId!;
      expect((await cardRows(app, itemId)).map((c) => c.id)).toEqual([cardId]);
      const cardRow = page.locator(`[data-testid="notes-row"][data-id="${cardId}"]`);
      await expect(cardRow).toHaveAttribute('aria-selected', 'false');
      await page.keyboard.press('Enter');
      await expect(cardRow).toHaveAttribute('aria-selected', 'true');
      await cardShot(page, 'accepted-check', lines.nth(1));

      // A new answer's note: 버리기 → its line → 되살리기 → the card; dismissed again for the reload.
      const second = await ask(page, '한 번 더 정리해 주세요.');
      const note = second.getByTestId('proposal-card').first();
      // Two presses in one tick (a double click, a key held) send one decision.
      const decisionsBefore = (await ipcCalls(app))['tutor:proposal'] ?? 0;
      await note.getByTestId('proposal-dismiss').evaluate((el: HTMLElement) => {
        el.click();
        el.click();
      });
      const dismissed = second.getByTestId('proposal-line');
      await expect(dismissed).toHaveAttribute('data-line', 'dismissed');
      expect((await ipcCalls(app))['tutor:proposal'], 'one tutor:proposal for the two presses').toBe(decisionsBefore + 1);
      await expect(dismissed).toHaveAttribute('data-line', 'dismissed');
      await expect(dismissed.locator('.pl-text')).toHaveText('제안을 버렸습니다');
      await expect(said).toHaveText('제안을 버렸습니다');
      await expect(dismissed.getByTestId('proposal-restore')).toHaveText('되살리기');
      await cardShot(page, 'dismissed', dismissed);
      await dismissed.getByTestId('proposal-restore').click();
      await expect(second.getByTestId('proposal-card')).toHaveCount(2);
      await expect(second.getByTestId('proposal-line')).toHaveCount(0);
      await second.getByTestId('proposal-card').first().getByTestId('proposal-dismiss').click();
      await expect(second.getByTestId('proposal-line')).toHaveAttribute('data-line', 'dismissed');
      const secondId = (await answerIds(page))[1]!;
      expect((await proposalRows(app, secondId)).map((r) => r.state)).toEqual(['dismissed', 'pending']);
      // Dismissing made nothing.
      expect((await annotationRows(app, itemId)).filter((r) => r.deletedAt === null).map((r) => r.id)).toEqual([noteId]);

      // The window read again: the same three lines, from what main stored.
      await page.reload();
      await expect(page.getByTestId('app-ready')).toBeAttached();
      const again = page.getByTestId('tutor-answer');
      await expect(again.nth(0).getByTestId('proposal-line')).toHaveCount(2);
      await expect(again.nth(0).getByTestId('proposal-line').nth(0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
      await expect(again.nth(0).getByTestId('proposal-line').nth(1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
      await expect(again.nth(1).getByTestId('proposal-line')).toHaveAttribute('data-line', 'dismissed');
      await expect(again.nth(1).getByTestId('proposal-card')).toHaveCount(1);

      // The saved note deleted in the 필기 pane (⌫ — undoable there): read again, its line says so, with no chip.
      await runMenuCommand(app, 'reader.showNotes');
      const noteRow = page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`);
      await noteRow.click();
      await page.keyboard.press('Backspace');
      await expect(noteRow).toHaveCount(0);
      await expect.poll(async () => (await annotationRows(app, itemId)).find((r) => r.id === noteId)?.deletedAt ?? null).not.toBeNull();
      await page.reload();
      await expect(page.getByTestId('app-ready')).toBeAttached();
      const removed = page.getByTestId('tutor-answer').nth(0).getByTestId('proposal-line').nth(0);
      await expect(removed).toHaveAttribute('data-line', 'removed');
      await expect(removed.locator('.pl-text')).toHaveText('저장한 노트를 지웠습니다');
      await expect(removed.getByTestId('proposal-made')).toHaveCount(0);
      await cardShot(page, 'removed', removed);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('a recording\'s note is saved as a time memo: "시간 메모로 저장했습니다 · 0:xx" and its row in the 시간 메모 pane, which says it came from a tutor proposal (description and tooltip)', async ({}, testInfo) => {
    test.setTimeout(180_000);
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { ...UNSET, ...(SHOTS11 === undefined ? {} : { colorScheme: null }) });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await tutorFakeScript(app, 'propose');
      await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
      const rec = await importRecording(page, path.join(FIXTURES, 'lecture-60s.mp4'), path.join(FIXTURES, 'lecture-60s.ko.srt'));
      await openItem(page, rec.title);
      await videoReady(page);
      await consentAndChoose(page, 'fake');
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.getByTestId('tutor-empty')).toBeVisible();
      const answer = await ask(page, '지금 장면을 노트와 확인 문제로 정리해 주세요.');
      const cards = answer.getByTestId('proposal-card');
      await expect(cards).toHaveCount(2);
      const clock = (await cards.nth(0).getByTestId('proposal-place').textContent())!;
      expect(clock).toMatch(/^0:\d\d$/);
      expect(nb(await cards.nth(0).getAttribute('aria-label'))).toBe(`노트 제안 · ${clock}`);
      await cards.nth(0).getByTestId('proposal-save').click();
      const line = answer.getByTestId('proposal-line');
      await expect(line.locator('.pl-text')).toHaveText('시간 메모로 저장했습니다 ·');
      await expect(line.getByTestId('proposal-made')).toHaveText(clock);
      const [answerId] = await answerIds(page);
      const memoId = (await proposalRows(app, answerId!))[0]!.annotationId!;
      expect((await annotationRows(app, rec.id)).find((r) => r.id === memoId)).toMatchObject({ type: 'memo', deletedAt: null });
      await runMenuCommand(app, 'reader.showNotes');
      const memoRow = page.locator(`[data-testid="memo-row"][data-row-id="${memoId}"]`);
      await expect(memoRow).toBeVisible();
      await cardShot(page, 'accepted-memo', line);

      // The memo says where it came from, as the 필기 pane's tutor note does (§19 B3): its description, and the app's tooltip "튜터 제안에서 저장한
      // 노트" 6 px under its row after a hover's rest and at once on the keyboard's cursor. A memo of the reader's own (the control) has neither.
      const ownId = randomUUID();
      const own = await applyOps(page, rec.id, [{ op: 'create', annotation: { id: ownId, type: 'memo', color: 2, anchor: { kind: 'video', revisionId: rec.revisionId, startMs: 59_000, endMs: 59_000 }, body: { text: '내 메모' } } } as AnnotationOp]);
      expect(own.ok).toBe(true);
      await page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.getState().reload(id), rec.id);
      const ownRow = page.locator(`[data-testid="memo-row"][data-row-id="${ownId}"]`);
      await expect(ownRow).toBeVisible();
      await expect(memoRow).toHaveAccessibleDescription(TUTOR_NOTE);
      await expect(ownRow).toHaveAccessibleDescription('');
      const tip = page.getByTestId('memos-row-tip');
      const centre = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
      await page.mouse.move(centre[0], centre[1]);
      await ownRow.hover();
      await page.waitForTimeout(900); // past the 600 ms rest: nothing comes for the reader's own memo
      await expect(tip, 'the reader\'s own memo: no tooltip').toHaveCount(0);
      await memoRow.hover();
      await expect(tip).toHaveText(TUTOR_NOTE);
      await expect(tip).toHaveAttribute('role', 'tooltip');
      const [rowBox, tipBox] = await Promise.all([memoRow.boundingBox(), tip.boundingBox()]);
      expect(Math.abs(tipBox!.y - (rowBox!.y + rowBox!.height + 6)), `6 px under the row (${tipBox!.y} vs ${rowBox!.y + rowBox!.height})`).toBeLessThanOrEqual(1);
      expect(Math.abs(tipBox!.x + tipBox!.width / 2 - (rowBox!.x + rowBox!.width / 2))).toBeLessThanOrEqual(1);
      await page.mouse.move(centre[0], centre[1]);
      await expect(tip).toHaveCount(0);
      // The keyboard: a press on the reader's own row puts the cursor there (no tooltip); ↑ to the tutor's memo shows it at once, ↓ back takes it away.
      await ownRow.locator('.mr-time .num').click();
      await expect(ownRow).toBeFocused();
      await expect(tip).toHaveCount(0);
      await page.keyboard.press('ArrowUp');
      await expect(memoRow).toBeFocused();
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

test.describe('page mark jump', () => {
  test('a jump to a note on a page alone — its row\'s press, and the jump the tutor\'s chip makes — brings its mark into view at 300 %, where its paragraph is low on its page: the mark\'s point, not the page\'s top', async ({}, testInfo) => {
    const { app, page, errors, itemId, noteId } = await openWithNotes(testInfo);
    try {
      // The accepted note moved to page 1's last paragraph (the renderer makes no note on a page alone: main's accept does): its body's paragraph,
      // which places its mark.
      const sha = await shaOf(page, itemId);
      const last = (await paragraphs(app, sha, 0)).at(-1)!;
      const para = { index: last.index, from: last.from, to: last.to, head: [...last.text].slice(0, 16).join('') };
      const lowId = noteId;
      const version = (await annotationRows(app, itemId)).find((r) => r.id === lowId)!.version;
      const made = await applyOps(page, itemId, [{ op: 'update', id: lowId, expectedVersion: version, body: { text: '아래 문단의 노트', para } } as AnnotationOp]);
      expect(made, JSON.stringify(made)).toMatchObject({ ok: true });
      await page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.getState().reload(id), itemId);
      const row = page.locator(`[data-testid="notes-row"][data-id="${lowId}"]`);
      await expect(row).toBeVisible();
      await expect.poll(() => markPoint(page, 0, lowId), { message: 'the low note\'s mark on page 1' }).not.toBeNull();
      // Its paragraph's line, not the page's first one (the control below shows it is out of view from the page's top at this zoom).
      await expect.poll(async () => (await markPoint(page, 0, lowId))![1], { message: 'the mark moved down to the last paragraph' }).toBeLessThan(680);

      await setPdfZoom(page, 3);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '3');
      const field = page.getByTestId('pdf-page-field');
      const mark = page.locator(`.pdfViewer .page[data-page-number="1"] [data-annot-mark="${lowId}"]`);
      const inView = () =>
        mark.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const s = document.querySelector<HTMLElement>('[data-testid="pdf-scroll"]')!.getBoundingClientRect();
          return r.width > 0 && r.top >= s.top && r.bottom <= s.bottom && r.left >= s.left && r.right <= s.right;
        });
      // The control: page 1 from its top leaves the mark below the stage at this zoom.
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await jumpTo(page, 1);
      await expect(field).toHaveValue('1');
      await expect.poll(() => mark.count()).toBe(1);
      expect(await inView(), 'from the page\'s top the low mark is out of view').toBe(false);

      // The row's press: the mark comes into view, flashing.
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await row.click();
      await expect(field).toHaveValue('1');
      await expect.poll(inView, { message: 'the row\'s press shows the mark' }).toBe(true);
      await expect(mark).toHaveClass(/is-flash/);

      // The tutor chip's jump (a pending jump to the note, PdfReader's): the same.
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await page.evaluate((id) => (window as unknown as { __learnReader: { getState(): { setPendingJump(j: unknown): void } } }).__learnReader.getState().setPendingJump({ kind: 'annotation', annotationId: id }), lowId);
      await expect(field).toHaveValue('1');
      await expect.poll(inView, { message: 'the pending jump shows the mark' }).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

// ---- Task 12: 고치기, the save off with its reason, the deleted lines, a conflict, the refusal and limit chips ----

const SHOTS12 = process.env['LEARN_M9B_T12_SHOTS'];
/** A shot for the design check, light and dark (cardShot's way), into Task 12's folder; never a check. */
async function stateShot(page: Page, name: string, target?: ReturnType<Page['locator']>): Promise<void> {
  if (SHOTS12 === undefined) return;
  if (target !== undefined) await target.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.waitForTimeout(400); // the page's last repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(SHOTS12, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}
/** atCards, the window's theme free to follow the app's own when Task 12's shots are taken. */
const atStates = (testInfo: { outputPath(...p: string[]): string }) => atCards(testInfo, { themed: SHOTS12 !== undefined });
/** The card of `ordinal` under an answer while it waits (a decided one is its line). */
const cardOf = (answer: ReturnType<Page['locator']>, ordinal: number) => answer.locator(`[data-testid="proposal-card"][data-ordinal="${ordinal}"]`);
const lineOf9 = (answer: ReturnType<Page['locator']>, ordinal: number) => answer.locator(`[data-testid="proposal-line"][data-ordinal="${ordinal}"]`);
/** The tutor's session shown in the tab. */
const shownSession = async (page: Page) => (await page.getByTestId('tutor-conversation').getAttribute('data-conversation-id'))!;

test.describe('states', () => {
  test('고치기: the note\'s field takes its words and the focus, grows to ten lines, and ⌘↩ saves what it holds; a check question\'s two fields and esc back to the card, nothing made; a blank field puts the save off; esc in a card being edited leaves another answer coming', async ({}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page, errors, itemId } = await atStates(testInfo);
    try {
      const first = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const [firstId] = await answerIds(page);
      const [note, check] = [cardOf(first, 0), cardOf(first, 1)];
      await expect(note).toBeVisible();
      await expect(check).toBeVisible();
      const stored = await proposalRows(app, firstId!);
      const words = stored[0]!.body as { text: string };
      const asked = stored[1]!.body as { question: string; answer: string };
      // 고치기 stands between 버리기 and the save.
      expect(await note.locator('.pc-actions button').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(['proposal-dismiss', 'proposal-edit', 'proposal-save']);

      // The note's 고치기: one field named 노트 with the proposal's words, focused with the caret at their end; 취소 and the save in place of the actions.
      await note.getByTestId('proposal-edit').click();
      await expect(note).toHaveAttribute('data-editing', '');
      const field = note.getByTestId('proposal-field-text');
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(words.text);
      await expect(field).toHaveAccessibleName('노트');
      expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([words.text.length, words.text.length]);
      expect(await note.locator('.pc-actions button').evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['취소', '노트로 저장']);
      await expect(note.getByTestId('proposal-text')).toHaveCount(0);
      // The save's tooltip names its key.
      await hoverOn(page, note.getByTestId('proposal-save'));
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*(⌘↩|Ctrl\+\S+)$/);
      await page.mouse.move(10, 10);
      await stateShot(page, 'edit-note', check);
      // The field grows with its lines to ten, then scrolls.
      const height = () => field.evaluate((el) => el.clientHeight);
      await field.fill(['하나', '둘', '셋'].join('\n'));
      await expect.poll(height).toBe(3 * 20 + 12);
      await field.fill(Array.from({ length: 14 }, (_, k) => `줄 ${k + 1}`).join('\n'));
      await expect.poll(height).toBe(212);
      expect(await field.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      // ⌘↩ saves the edited words: the note is what was written, and the card is its line, the focus on its chip.
      const edited = '고친 노트\n둘째 줄';
      await field.fill(edited);
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(lineOf9(first, 0)).toHaveAttribute('data-line', 'accepted');
      await expect(lineOf9(first, 0).getByTestId('proposal-made')).toBeFocused();
      const noteId = (await proposalRows(app, firstId!))[0]!.annotationId!;
      expect((await annotationRows(app, itemId)).find((r) => r.id === noteId)).toMatchObject({ type: 'note', body: { text: edited } });

      // The check question's 고치기: 문제 and 정답, each named by its label, the answer open in its field; the question has the focus.
      await check.getByTestId('proposal-edit').click();
      const [question, answer] = [check.getByTestId('proposal-field-question'), check.getByTestId('proposal-field-answer')];
      await expect(question).toBeFocused();
      await expect(question).toHaveValue(asked.question);
      await expect(answer).toHaveValue(asked.answer);
      await expect(question).toHaveAccessibleName('문제');
      await expect(answer).toHaveAccessibleName('정답');
      await expect(check.locator('.pc-label')).toHaveText(['문제', '정답']);
      await expect(check.getByTestId('proposal-answer')).toHaveCount(0);
      await stateShot(page, 'edit-check', check);
      // esc goes back to the card as it was, with nothing made, and the focus on 고치기 — in one press, even with a tooltip open (취소's,
      // which names the key).
      await question.fill('바꾼 문제');
      await hoverOn(page, check.getByTestId('proposal-cancel'));
      await expect(page.getByRole('tooltip')).toHaveText(/^취소\s*esc$/i);
      await question.focus();
      await page.keyboard.press('Escape');
      await expect(check).not.toHaveAttribute('data-editing', '');
      await expect(check.getByTestId('proposal-text')).toHaveText(asked.question);
      await expect(check.getByTestId('proposal-edit')).toBeFocused();
      await page.mouse.move(10, 10);
      expect(await cardRows(app, itemId)).toEqual([]);
      expect((await proposalRows(app, firstId!))[1]!.state).toBe('pending');

      // A blank field puts the save off, and ⌘↩ then saves nothing; written again, the save is on. 취소 goes back.
      await check.getByTestId('proposal-edit').click();
      await expect(question).toHaveValue(asked.question);
      const saveEdit = check.getByTestId('proposal-save');
      await question.fill('  \n ');
      await expect(saveEdit).toBeDisabled();
      await page.keyboard.press('ControlOrMeta+Enter');
      await answer.fill('정답만');
      await question.fill('새 문제');
      await expect(saveEdit).toBeEnabled();
      await answer.fill('');
      await expect(saveEdit).toBeDisabled();
      await check.getByTestId('proposal-cancel').click();
      await expect(check).not.toHaveAttribute('data-editing', '');
      expect(await cardRows(app, itemId)).toEqual([]);
      expect((await proposalRows(app, firstId!))[1]!.state).toBe('pending');

      // Another question's answer coming: esc in the card being edited is the card's, and the answer goes on.
      const hold = await holdAnswerAtText(app, '노트 하나와');
      await sendFromComposer(page, '한 번 더 정리해 주세요.');
      await expect.poll(() => hold.held()).toBe(true);
      const coming = page.getByTestId('tutor-answer').nth(1);
      await expect(coming).toHaveAttribute('data-status', 'streaming');
      await check.getByTestId('proposal-edit').click();
      await expect(question).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(check).not.toHaveAttribute('data-editing', '');
      await page.waitForTimeout(300); // a stop would be sent at once; nothing to wait on when none is
      await expect(coming).toHaveAttribute('data-status', 'streaming');
      expect((await ipcCalls(app))['tutor:stop'] ?? 0).toBe(0);
      await hold.release();
      await expect(coming).toHaveAttribute('data-status', 'complete');
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('쓸 수 없음: another material\'s cards — in the trash the save is off with "이 자료가 휴지통에 있습니다" (버리기 and 고치기 still on), restored it is on; taken out of the session, "이 자료는 이 세션에서 뺐습니다"; the home\'s cards stay usable', async ({}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page, errors } = await atStates(testInfo);
    try {
      const [sample] = await importPaths(page, [SAMPLE]);
      await textExtraction(app, 'now');
      await textIdle(app);
      await shaOf(page, sample!.id);
      const home = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const conversationId = await shownSession(page);
      expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId, itemId: sample!.id })).toMatchObject({ ok: true, data: { key: 'B' } });
      // A question asked in B's reader (the material on screen is B): its cards are B's.
      const asked = await settled(page, await askViaApi(page, { itemId: sample!.id, conversationId, text: 'B에서 남길 만한 것을 정리해 주세요.', reader: { pageIndex: 0, pageCount: 3, outline: [], outlineComplete: true, outlineTotal: 0 } }));
      expect(asked.answer.status).toBe('complete');
      const other = page.getByTestId('tutor-answer').nth(1);
      await expect(cardOf(other, 0)).toBeVisible();
      await expect(cardOf(other, 1)).toBeVisible();
      expect(nb(await cardOf(other, 0).getAttribute('aria-label'))).toMatch(/^노트 제안 · B 1쪽/);
      expect(nb(await cardOf(home, 0).getAttribute('aria-label'))).toMatch(/^노트 제안 · A 1쪽/);
      await stateShot(page, 'multi', cardOf(other, 1));

      // B in the trash: B's saves are off with the reason, in the tooltip after the name; 버리기 and 고치기 stay on; A's save is on.
      const saveB = cardOf(other, 0).getByTestId('proposal-save');
      expect(await trashItems(page, [sample!.id])).toBe(1);
      await expect(saveB).toHaveAttribute('aria-disabled', 'true');
      await expect(saveB).toHaveAccessibleDescription('이 자료가 휴지통에 있습니다');
      await expect(cardOf(other, 1).getByTestId('proposal-save')).toHaveAccessibleDescription('이 자료가 휴지통에 있습니다');
      await expect(cardOf(other, 0).getByTestId('proposal-dismiss')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(cardOf(other, 0).getByTestId('proposal-edit')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(cardOf(home, 0).getByTestId('proposal-save')).not.toHaveAttribute('aria-disabled', 'true');
      // The cards in view first, so the tooltip the shot keeps stays under the button.
      await cardOf(other, 1).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await hoverOn(page, saveB);
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*이\u00a0자료가 휴지통에 있습니다$/);
      await stateShot(page, 'trashed');
      await page.mouse.move(10, 10);
      // A press does nothing: no decision is sent (the control: the same press decides once B is back).
      const decisions = (await ipcCalls(app))['tutor:proposal'] ?? 0;
      await saveB.click({ force: true });
      // 고치기 still opens; its save is off for the same reason.
      await cardOf(other, 0).getByTestId('proposal-edit').click();
      await expect(cardOf(other, 0).getByTestId('proposal-save')).toHaveAttribute('aria-disabled', 'true');
      await expect(cardOf(other, 0).getByTestId('proposal-save')).toHaveAccessibleDescription('이 자료가 휴지통에 있습니다');
      await page.keyboard.press('ControlOrMeta+Enter');
      await page.keyboard.press('Escape');
      await expect(cardOf(other, 0)).not.toHaveAttribute('data-editing', '');
      expect((await ipcCalls(app))['tutor:proposal'] ?? 0).toBe(decisions);

      // Restored: the save is on again.
      expect(await page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), sample!.id)).toMatchObject({ ok: true, data: 1 });
      await expect(saveB).not.toHaveAttribute('aria-disabled', 'true');
      await expect(saveB).toHaveAccessibleDescription('');

      // Taken out of the session: B's saves say so; A's stay on.
      expect(await page.evaluate((id) => window.learn.sessions.removeMaterial({ conversationId: id, key: 'B' }), conversationId)).toMatchObject({ ok: true });
      await expect(saveB).toHaveAttribute('aria-disabled', 'true');
      await expect(saveB).toHaveAccessibleDescription('이 자료는 이 세션에서 뺐습니다');
      await expect(cardOf(home, 0).getByTestId('proposal-save')).not.toHaveAttribute('aria-disabled', 'true');
      await cardOf(other, 1).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await hoverOn(page, saveB);
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*이\u00a0자료는 이\u00a0세션에서 뺐습니다$/);
      await stateShot(page, 'removed-material');
      expect((await ipcCalls(app))['tutor:proposal'] ?? 0).toBe(decisions);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('a saved note deleted in the 필기 pane: its line says so at once ("저장한 노트를 지웠습니다"), ⌘Z in the reader brings back "노트로 저장했습니다"; a saved check question deleted, "저장한 확인 문제를 지웠습니다"; a proposal saved elsewhere first is read again on the press', async ({}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page, errors, itemId } = await atStates(testInfo);
    try {
      const first = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const [firstId] = await answerIds(page);
      await cardOf(first, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(first, 0)).toHaveAttribute('data-line', 'accepted');
      await cardOf(first, 1).getByTestId('proposal-save').click();
      await expect(lineOf9(first, 1)).toHaveAttribute('data-line', 'accepted');
      const rows = await proposalRows(app, firstId!);
      const [noteId, cardId] = [rows[0]!.annotationId!, rows[1]!.cardId!];

      // ⌫ on the note's row: the line says it was deleted, with no chip — no reload.
      await runMenuCommand(app, 'reader.showNotes');
      const noteRow = page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`);
      await noteRow.click();
      await page.keyboard.press('Backspace');
      await expect(noteRow).toHaveCount(0);
      await expect(lineOf9(first, 0)).toHaveAttribute('data-line', 'removed');
      await expect(lineOf9(first, 0).locator('.pl-text')).toHaveText('저장한 노트를 지웠습니다');
      await expect(lineOf9(first, 0).getByTestId('proposal-made')).toHaveCount(0);
      // ⌘Z, the reader's: the note is back, and so is its line and chip.
      await runMenuCommand(app, 'edit.undo');
      await expect(noteRow).toHaveCount(1);
      await expect(lineOf9(first, 0)).toHaveAttribute('data-line', 'accepted');
      await expect(lineOf9(first, 0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
      await expect(lineOf9(first, 0).getByTestId('proposal-made')).toHaveText('1쪽 ¶1');
      expect((await annotationRows(app, itemId)).find((r) => r.id === noteId)?.deletedAt).toBeNull();

      // ⌫ on the check question's row: "저장한 확인 문제를 지웠습니다"; ⌘Z brings back its line.
      const cardRow = page.locator(`[data-testid="notes-row"][data-id="${cardId}"]`);
      await cardRow.click();
      await page.keyboard.press('Backspace');
      await expect(cardRow).toHaveCount(0);
      await expect(lineOf9(first, 1)).toHaveAttribute('data-line', 'removed');
      await expect(lineOf9(first, 1).locator('.pl-text')).toHaveText('저장한 확인 문제를 지웠습니다');
      await expect.poll(async () => (await cardRows(app, itemId)).find((c) => c.id === cardId)?.deletedAt ?? null).not.toBeNull();
      await stateShot(page, 'removed-check', lineOf9(first, 1));
      await runMenuCommand(app, 'edit.undo');
      await expect(lineOf9(first, 1)).toHaveAttribute('data-line', 'accepted');
      await expect(lineOf9(first, 1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');

      // A proposal saved elsewhere (the API) while its card still stands here: the press meets the conflict, the thread is read again and
      // shows its line; one note, no error.
      const second = await ask(page, '한 번 더 정리해 주세요.');
      const secondId = (await answerIds(page))[1]!;
      expect(await decideViaApi(page, { messageId: secondId, ordinal: 0, action: 'accept' })).toMatchObject({ ok: true, data: { state: 'accepted' } });
      await expect(cardOf(second, 0), 'the card still stands: nothing told this window').toBeVisible();
      const notesBefore = (await annotationRows(app, itemId)).length;
      const decisions = (await ipcCalls(app))['tutor:proposal'] ?? 0;
      await cardOf(second, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(second, 0)).toHaveAttribute('data-line', 'accepted');
      await expect(lineOf9(second, 0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
      expect((await ipcCalls(app))['tutor:proposal']).toBe(decisions + 1);
      expect((await annotationRows(app, itemId)).length).toBe(notesBefore);
      await expect(page.getByTestId('proposal-failed')).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('the refusal and limit chips: a proposal at a page the answer had not read is "제안을 받지 않음" with its tooltip; a fifth proposal\'s budget is "제안 한도에 닿음", once, over four cards', async ({}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page, errors } = await atStates(testInfo);
    try {
      await nextFakeScript(page, app, 'propose-unread');
      const unread = await ask(page, '다음 쪽의 내용도 노트로 정리해 주세요.');
      const refused = unread.locator('[data-testid="tool-chip"][data-kind="proposeRefused"]');
      await expect(refused).toHaveCount(1);
      await expect(refused).toHaveText('제안을 받지 않음');
      await expect(refused).toHaveAttribute('data-tone', 'warning');
      await expect(unread.getByTestId('proposal-card')).toHaveCount(1);
      await unread.getByTestId('proposal-card').evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await hoverOn(page, refused);
      await expect(page.getByRole('tooltip')).toHaveText('튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다');
      await stateShot(page, 'chip-refused');
      await page.mouse.move(10, 10);

      // Four cards in one answer (two of each, the first note long), then the budget's refusal on it: the neutral chip, once.
      await nextFakeScript(page, app, 'propose');
      const four = await ask(page, '이 쪽을 길게, 노트와 확인 문제를 둘씩 정리해 주세요.');
      await expect(four.getByTestId('proposal-card')).toHaveCount(4);
      await expect(four.getByTestId('proposal-more')).toHaveCount(1);
      await cardOf(four, 3).getByTestId('proposal-answer-toggle').click();
      await stateShot(page, 'four', cardOf(four, 3));
      const fourId = (await answerIds(page)).at(-1)!;
      await expect(four.locator('[data-testid="tool-chip"][data-kind="proposeLimit"]')).toHaveCount(0);
      await seedProposeRead(app, fourId, { outcome: 'refused', errorCode: 'PROPOSAL_BUDGET' });
      await seedProposeRead(app, fourId, { outcome: 'refused', errorCode: 'PROPOSAL_BUDGET' });
      const limit = four.locator('[data-testid="tool-chip"][data-kind="proposeLimit"]');
      await expect(limit).toHaveCount(1);
      await expect(limit).toHaveText('제안 한도에 닿음');
      await expect(limit).not.toHaveAttribute('data-tone');
      await limit.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await hoverOn(page, limit);
      await expect(page.getByRole('tooltip')).toHaveText('답 하나에 제안은 4개까지입니다');
      await stateShot(page, 'chip-limit');
      // A bad call and an ok one on record draw no chip (P-9); an out-of-scope one after them is the refusal chip (the control that the
      // thread was read again after all three).
      await page.mouse.move(10, 10);
      const kinds = () => four.getByTestId('tool-chip').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
      const before = await kinds();
      expect(before).not.toContain('refused');
      await seedProposeRead(app, fourId, { outcome: 'failed', errorCode: 'BAD_ARGS' });
      await seedProposeRead(app, fourId, { outcome: 'ok', errorCode: null });
      await seedProposeRead(app, fourId, { outcome: 'refused', errorCode: 'OUT_OF_SCOPE' });
      await expect.poll(kinds).toEqual([...before, 'refused']);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

// ---- Task 14: the M9b journey (spec 1.2's proposal line and 20.2's M9b rows, each step asserted once) ----

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
/** Each proposal under an answer as it stands now: its ordinal, and 'card' while it waits or its line's kind. */
const standing = (answer: Locator) =>
  answer
    .locator('[data-testid="proposal-card"], [data-testid="proposal-line"]')
    .evaluateAll((els) => els.map((e) => [Number(e.getAttribute('data-ordinal')), e.getAttribute('data-testid') === 'proposal-card' ? 'card' : e.getAttribute('data-line')] as const));
/** The tab on screen's tutor (every reader tab keeps its own panel; the others are hidden). */
const shownComposer = (page: Page) => page.locator('[data-testid="tutor-input"]:visible');
const shownAnswers = (page: Page) => page.locator('[data-testid="tutor-answer"]:visible');
const shownSessionId = async (page: Page): Promise<string | null> => {
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  return (await convo.count()) === 0 ? null : convo.getAttribute('data-conversation-id');
};
/** A question sent from the composer of the tab on screen, and its own answer once it ended. */
async function askShown(page: Page, text: string): Promise<Locator> {
  const before = await shownAnswers(page).count();
  const input = shownComposer(page);
  await expect(input).toBeEditable();
  await input.click();
  await page.keyboard.insertText(text);
  await expect(input).toHaveValue(text);
  await page.keyboard.press('Enter');
  const answer = shownAnswers(page).nth(before);
  await expect(answer).toHaveAttribute('data-status', 'complete');
  return answer;
}
/** A session's answers, in order, as main stores them. */
async function answersOf(page: Page, conversationId: string): Promise<string[]> {
  const r = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), conversationId);
  if (!r.ok) throw new Error(r.code);
  return r.data.messages.filter((m) => m.role === 'tutor').map((m) => m.id);
}

test.describe('M9b journey', () => {
  test('M9b: propose, read places, save a note and a question, edit, dismiss and restore, read the session again, nothing saved unpressed', async ({}, testInfo) => {
    test.setTimeout(300_000);
    const { app, page, errors, itemId } = await atCards(testInfo, { themed: false });
    try {
      const field = page.getByTestId('pdf-page-field');
      // 1. `propose`: a note card and a check question card; the place chip is the page and paragraph this answer read, and goes there.
      const first = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const [firstId] = await answerIds(page);
      await expect(first.getByTestId('proposal-card')).toHaveCount(2);
      await expect(cardOf(first, 0)).toHaveAttribute('data-kind', 'note');
      await expect(cardOf(first, 1)).toHaveAttribute('data-kind', 'check');
      expect((await toolReads(app, firstId!)).filter((r) => r.tool === 'read_pdf_pages').map((r) => [r.outcome, r.pageFrom, r.pageTo]), 'the answer read page 1').toEqual([['ok', 0, 0]]);
      await expect(cardOf(first, 0).getByTestId('proposal-place')).toHaveText('1쪽 ¶1');
      await expect(cardOf(first, 1).getByTestId('proposal-place')).toHaveText('1쪽');
      await jumpTo(page, 3);
      await expect(field).toHaveValue('3');
      await cardOf(first, 0).getByTestId('proposal-place').click();
      await expect(field).toHaveValue('1');
      await expect(page.getByTestId('cite-para').first(), 'its paragraph marked').toBeVisible();

      // 2. 노트로 저장: the note's mark on that page and its row in the 필기 pane; the note names the answer it came from.
      await cardOf(first, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(first, 0)).toHaveAttribute('data-line', 'accepted');
      const noteId = (await proposalRows(app, firstId!))[0]!.annotationId!;
      expect((await annotationRows(app, itemId)).find((r) => r.id === noteId)).toMatchObject({ type: 'note', originMessageId: firstId, anchor: { kind: 'pdf', precision: 'page', pageIndex: 0 }, deletedAt: null });
      await expect.poll(() => markPoint(page, 0, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
      await runMenuCommand(app, 'reader.showNotes');
      await expect(page.locator(`[data-testid="notes-row"][data-id="${noteId}"]`)).toBeVisible();

      // 3. 문제로 저장: the 필기 pane's "확인 문제" row with its answer folded (Space on the row opens it: the control); the card's anchor is that page.
      await cardOf(first, 1).getByTestId('proposal-save').click();
      await expect(lineOf9(first, 1)).toHaveAttribute('data-line', 'accepted');
      const cardId = (await proposalRows(app, firstId!))[1]!.cardId!;
      expect((await cardRows(app, itemId)).find((c) => c.id === cardId)).toMatchObject({ originMessageId: firstId, anchor: { kind: 'pdf', pageIndex: 0 }, deletedAt: null });
      const cardRow = page.locator(`[data-testid="notes-row"][data-id="${cardId}"]`);
      await expect(cardRow).toHaveAttribute('data-type', 'check');
      await expect(cardRow.locator('.cr-tail')).toHaveText('확인 문제');
      await expect(cardRow.getByTestId('card-question')).toHaveText('1쪽의 첫 문단이 말하는 것은 무엇입니까?');
      await expect(cardRow.getByTestId('card-fold-toggle')).toHaveText('정답 보기');
      await cardRow.focus();
      await page.keyboard.press('Space');
      await expect(cardRow.getByTestId('card-fold-answer')).toHaveText(/^정답 · .+/);
      await page.keyboard.press('Space');
      await expect(cardRow.getByTestId('card-fold-answer'), 'folded').toHaveCount(0);

      // 4. The second question's note, saved with words edited in 고치기: the note keeps what was written.
      const second = await ask(page, '한 번 더 정리해 주세요.');
      const secondId = (await answerIds(page))[1]!;
      const edited = '내 말로 고친 노트\n둘째 줄';
      await cardOf(second, 0).getByTestId('proposal-edit').click();
      await cardOf(second, 0).getByTestId('proposal-field-text').fill(edited);
      await cardOf(second, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(second, 0)).toHaveAttribute('data-line', 'accepted');
      const editedId = (await proposalRows(app, secondId))[0]!.annotationId!;
      expect((await annotationRows(app, itemId)).find((r) => r.id === editedId)).toMatchObject({ type: 'note', originMessageId: secondId, body: { text: edited }, deletedAt: null });
      await expect(page.locator(`[data-testid="notes-row"][data-id="${editedId}"]`)).toContainText('내 말로 고친 노트');

      // 5. The third question's note: 버리기 — its line —, then 되살리기 — the card again; its check question dismissed and left so.
      const third = await ask(page, '세 번째로 정리해 주세요.');
      const thirdId = (await answerIds(page))[2]!;
      await cardOf(third, 0).getByTestId('proposal-dismiss').click();
      await expect(lineOf9(third, 0)).toHaveAttribute('data-line', 'dismissed');
      await lineOf9(third, 0).getByTestId('proposal-restore').click();
      await expect(cardOf(third, 0)).toBeVisible();
      await cardOf(third, 1).getByTestId('proposal-dismiss').click();
      await expect(lineOf9(third, 1)).toHaveAttribute('data-line', 'dismissed');
      expect((await proposalRows(app, thirdId)).map((r) => r.state)).toEqual(['pending', 'dismissed']);

      // 6. The window read again: every card and line stands as it did, from what main stored.
      const before = [await standing(first), await standing(second), await standing(third)];
      expect(before).toEqual([[[0, 'accepted'], [1, 'accepted']], [[0, 'accepted'], [1, 'card']], [[0, 'card'], [1, 'dismissed']]]);
      await page.reload();
      await expect(page.getByTestId('app-ready')).toBeAttached();
      const answers = page.getByTestId('tutor-answer');
      await expect(answers).toHaveCount(3);
      await expect.poll(async () => [await standing(answers.nth(0)), await standing(answers.nth(1)), await standing(answers.nth(2))], { message: 'the same cards and lines after the reload' }).toEqual(before);

      // 7. A fourth question's two cards, not pressed: what the pressed cards made is there (the control), and this answer made no note and no card.
      const fourth = await ask(page, '네 번째로 정리해 주세요.');
      await expect(fourth.getByTestId('proposal-card')).toHaveCount(2);
      const fourthId = (await answerIds(page))[3]!;
      const notes = await annotationRows(app, itemId);
      const cards = await cardRows(app, itemId);
      expect(notes.filter((r) => r.originMessageId === firstId).map((r) => r.id)).toEqual([noteId]);
      expect(notes.filter((r) => r.originMessageId === secondId).map((r) => r.id)).toEqual([editedId]);
      expect(cards.filter((c) => c.originMessageId === firstId).map((c) => c.id)).toEqual([cardId]);
      expect(notes.filter((r) => r.originMessageId === fourthId), 'no note of the cards not pressed').toEqual([]);
      expect(cards.filter((c) => c.originMessageId === fourthId), 'no card of the cards not pressed').toEqual([]);
      expect((await proposalRows(app, fourthId)).map((r) => [r.state, r.annotationId, r.cardId])).toEqual([['pending', null, null], ['pending', null, null]]);
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('M9b: a proposal at a page the answer had not read is refused, then a card once read; in a session of two materials the cards asked in B\'s tab are B\'s and save B\'s note, and that note\'s chip in A\'s tab brings B\'s tab forward; a recording\'s note is a time memo', async ({}, testInfo) => {
    test.setTimeout(360_000);
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), UNSET);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await tutorFakeScript(app, 'propose-unread');
      await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
      const [a, b] = await importPaths(page, [PAPER, PARAGRAPHS]);
      const rec = await importRecording(page, path.join(FIXTURES, 'lecture-60s.mp4'), path.join(FIXTURES, 'lecture-60s.ko.srt'));
      await textExtraction(app, 'now');
      await textIdle(app);
      await consentAndChoose(page, 'fake');
      await openItem(page, a!.title);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
      await runMenuCommand(app, 'view.inspectorTutor');
      await expect(page.locator('[data-testid="tutor-empty"]:visible')).toBeVisible();

      // `propose-unread` in A: the proposal at page 2, which the answer had not read, is refused (its chip); once read, the same proposal is a card there.
      const unread = await askShown(page, '다음 쪽의 내용도 노트로 정리해 주세요.');
      const conversationId = (await shownSessionId(page))!;
      const [unreadId] = await answersOf(page, conversationId);
      await expect(unread.locator('[data-testid="tool-chip"][data-kind="proposeRefused"]')).toHaveText('제안을 받지 않음');
      expect((await toolReads(app, unreadId!)).map((r) => (r.tool === 'read_pdf_pages' ? [r.tool, r.pageFrom] : [r.tool, r.outcome, r.errorCode]))).toEqual([
        ['get_context', 'ok', null], ['read_pdf_pages', 0], ['propose', 'refused', 'UNVERIFIED_PLACE'], ['read_pdf_pages', 1], ['propose', 'ok', null],
      ]);
      await expect(unread.getByTestId('proposal-card')).toHaveCount(1);
      await expect(cardOf(unread, 0).getByTestId('proposal-place')).toHaveText('2쪽');

      // B added to the session; its chip opens B's tab on the same session.
      expect(await page.evaluate((x) => window.learn.sessions.addMaterial(x), { conversationId, itemId: b!.id })).toMatchObject({ ok: true, data: { key: 'B' } });
      await page.locator('[data-testid="material-chip"][data-key="B"]:visible').getByTestId('material-chip-body').click();
      await expect(readerTab(page, b!.id)).toHaveAttribute('aria-selected', 'true');
      await expect.poll(() => shownSessionId(page), { message: 'B\'s tab shows the session' }).toBe(conversationId);

      // Asked in B's tab: the cards are B's (its letter on the chip), and 노트로 저장 makes B's note — and none of A's.
      await nextFakeScript(page, app, 'propose');
      const inB = await askShown(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
      const bAnswer = (await answersOf(page, conversationId))[1]!;
      expect(nb(await cardOf(inB, 0).getAttribute('aria-label'))).toBe('노트 제안 · B 1쪽 ¶1');
      await expect(cardOf(inB, 0).getByTestId('proposal-place')).toHaveAttribute('data-key', 'B');
      await cardOf(inB, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(inB, 0)).toHaveAttribute('data-line', 'accepted');
      const bNote = (await proposalRows(app, bAnswer))[0]!.annotationId!;
      expect((await annotationRows(app, b!.id)).map((r) => [r.id, r.type, r.originMessageId])).toEqual([[bNote, 'note', bAnswer]]);
      expect(await annotationRows(app, a!.id), 'none on A').toEqual([]);

      // In A's tab, the same session: the saved note's chip brings B's tab forward, its note flashing.
      await readerTab(page, a!.id).click();
      await expect(readerTab(page, a!.id)).toHaveAttribute('aria-selected', 'true');
      await expect(readerTab(page, b!.id)).toHaveAttribute('aria-selected', 'false');
      await expect.poll(() => shownSessionId(page)).toBe(conversationId);
      const fromA = shownAnswers(page).nth(1);
      await expect(lineOf9(fromA, 0)).toHaveAttribute('data-line', 'accepted');
      await lineOf9(fromA, 0).getByTestId('proposal-made').click();
      await expect(readerTab(page, b!.id)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`[data-annot-mark="${bNote}"]`)).toHaveClass(/is-flash/);

      // A recording (lecture-60s and its subtitles): the note saved is a time memo at its cue's start, in the 시간 메모 pane.
      await libraryTab(page).click();
      await openItem(page, rec.title);
      await videoReady(page);
      await expect(page.locator('[data-testid="tutor-empty"]:visible')).toBeVisible();
      const timed = await askShown(page, '지금 장면을 노트로 정리해 주세요.');
      await expect(cardOf(timed, 0).getByTestId('proposal-place')).toHaveText(/^0:\d\d$/);
      await cardOf(timed, 0).getByTestId('proposal-save').click();
      await expect(lineOf9(timed, 0)).toHaveAttribute('data-line', 'accepted');
      const [timedAnswer] = await answersOf(page, (await shownSessionId(page))!);
      const [proposal] = await proposalRows(app, timedAnswer!);
      const cueStart = (proposal!.place as { kind: 'time'; startMs: number }).startMs;
      expect((await annotationRows(app, rec.id)).find((r) => r.id === proposal!.annotationId)).toMatchObject({ type: 'memo', originMessageId: timedAnswer, anchor: { kind: 'video', startMs: cueStart, endMs: cueStart }, deletedAt: null });
      await runMenuCommand(app, 'reader.showNotes');
      await expect(page.locator(`[data-testid="memo-row"][data-row-id="${proposal!.annotationId}"]`)).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
