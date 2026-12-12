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

test.describe('page mark', () => {
  test('a note saved from a proposal stands 14 pt before its paragraph\'s first line, the same point at 100 % · 0° and 200 % · 90°; a note with no paragraph 24 · 24 pt in from the page\'s top left; its row says it came from a proposal; editing its text keeps its paragraph', async ({}, testInfo) => {
    // The shots follow the app's theme (no colour scheme emulated); the check itself runs as every spec does.
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), SHOTS === undefined ? {} : { colorScheme: null });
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
      await setPdfZoom(page, 1);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');

      const ask = async (conversationId: string | null, script: 'propose' | 'propose-unread') => {
        await nextFakeScript(page, app, script);
        return settled(page, await askViaApi(page, { itemId, conversationId, text: '이 쪽에서 남길 만한 것을 노트로 정리해 줘.', reader: READER }));
      };
      const accept = async (messageId: string): Promise<string> => {
        const r = await decideViaApi(page, { messageId, ordinal: 0, action: 'accept' });
        if (!r.ok) throw new Error(r.code);
        return r.data.result!.id;
      };
      // The note at page 1's first paragraph (propose), and one at page 2 with no paragraph (propose-unread: the page after the one on screen).
      const first = await ask(null, 'propose');
      const noteId = await accept(first.tutorMessageId);
      const unread = await ask(first.conversationId, 'propose-unread');
      expect((await proposalRows(app, unread.tutorMessageId))[0]).toMatchObject({ kind: 'note', place: { kind: 'page', pageIndex: 1, para: null } });
      const cornerId = await accept(unread.tutorMessageId);
      const rowOf = async (id: string) => (await annotationRows(app, itemId)).find((r) => r.id === id)!;
      const para = ((await rowOf(noteId)).body as { para?: { from: number; to: number; head: string } }).para!;
      expect(para.head.length).toBeGreaterThan(0);
      expect(((await rowOf(cornerId)).body as { para?: unknown }).para).toBeUndefined();

      // A note of the reader's own beside them (a point near the page's right edge), for the control below.
      const ownId = randomUUID();
      const own = await applyOps(page, itemId, [{ op: 'create', annotation: { id: ownId, type: 'note', color: 4, anchor: { kind: 'pdf', revisionId: doc!.revisionId, precision: 'region', pageIndex: 0, quads: [[540, 700, 540, 700, 540, 700, 540, 700]], coordinateSpace: 'pdf-user-space' }, body: { text: '내 노트' } } } as AnnotationOp]);
      expect(own.ok).toBe(true);
      await page.evaluate((id) => (window as unknown as MarkWin).__learnAnnotations.getState().reload(id), itemId);

      // The notes pane: both rows say where they came from, in their tooltip and their description; the reader's own note's row says nothing.
      await runMenuCommand(app, 'reader.showNotes');
      for (const id of [noteId, cornerId]) {
        const row = page.locator(`[data-testid="notes-row"][data-id="${id}"]`);
        await expect(row).toHaveAttribute('title', '튜터 제안에서 저장한 노트');
        await expect(row).toHaveAttribute('aria-description', '튜터 제안에서 저장한 노트');
      }
      const ownRow = page.locator(`[data-testid="notes-row"][data-id="${ownId}"]`);
      await expect(ownRow).toBeVisible();
      await expect(ownRow).not.toHaveAttribute('title', /./);
      await expect(ownRow).not.toHaveAttribute('aria-description', /./);
      // The page note is the first row of its page (a page anchor stands above every place on it).
      await expect(page.locator('[data-testid="notes-row"]').first()).toHaveAttribute('data-id', noteId);

      // 100 % · 0°: the mark stands left of the paragraph's first line, 14 pt before its start, at the middle of its height.
      await expect.poll(() => markPoint(page, 0, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
      const upright = (await markPoint(page, 0, noteId))!;
      const line = await page.evaluate((head) => {
        const pageDiv = document.querySelector<HTMLElement>('.pdfViewer .page[data-page-number="1"]')!;
        const span = [...pageDiv.querySelectorAll<HTMLElement>('.textLayer span:not(.markedContent)')].find((s) => (s.textContent ?? '').startsWith(head.slice(0, 10)))!;
        const [b, r] = [pageDiv.getBoundingClientRect(), span.getBoundingClientRect()];
        const toPdf = (window as unknown as MarkWin).__learnAnnotations.toPdf;
        const [x, top] = toPdf(0, r.left - b.left, r.top - b.top);
        const [, bottom] = toPdf(0, r.left - b.left, r.bottom - b.top);
        return { x, top, bottom };
      }, para.head);
      expect(upright[0], 'left of the first line').toBeLessThan(line.x);
      expect(Math.abs(line.x - upright[0] - 14), `14 pt before the line (${upright[0]} vs ${line.x})`).toBeLessThanOrEqual(2);
      expect(upright[1], 'within the line\'s height').toBeGreaterThan(line.bottom);
      expect(upright[1], 'within the line\'s height').toBeLessThan(line.top);
      await shot(page, 'page-note-paragraph');

      // The note with no paragraph: 24 pt · 24 pt in from the top left of page 2 (595 × 842).
      await jumpTo(page, 2);
      await expect.poll(async () => apart(await markPoint(page, 1, cornerId), [24, 818]), { message: 'the corner note on page 2' }).toBeLessThanOrEqual(2);
      await shot(page, 'page-note-corner');

      // 200 % · 90°: the same points of the pages (the reader's turn is not the page's own: the corner stays the page's).
      await setPdfZoom(page, 2);
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '2');
      await runMenuCommand(app, 'reader.rotateCw');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
      await expect.poll(async () => apart(await markPoint(page, 1, cornerId), [24, 818]), { message: 'the corner note at 200 % · 90°' }).toBeLessThanOrEqual(2);
      await jumpTo(page, 1);
      await expect.poll(async () => apart(await markPoint(page, 0, noteId), upright), { message: 'the paragraph note at 200 % · 90°' }).toBeLessThanOrEqual(2);
      if (SHOTS !== undefined) await page.locator(`.pdfViewer .page[data-page-number="1"] [data-annot-mark="${noteId}"]`).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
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
});
