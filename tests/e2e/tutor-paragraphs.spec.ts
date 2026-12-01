// T1b Task 12 (AC10): paragraph cites at the API — a page read with its paragraph marks is cited by paragraph and checked against the
// stored row; a paragraph past the page's last, and any cite of a page not read, is not; a library as v1 left it answers with page cites
// only until the file's v2 job is done. The fake agent only.
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, extractedDoc, importPaths, launch, mainWindow, openItem, paragraphs, replacePageText, textAsV1, textExtraction, textIdle, tutorFakeLog, tutorFakeScript, tutorProcesses, toolReads } from './helpers';
import { askViaApi, consentAndChoose, nextFakeScript, settled, shaOf } from './tutor-helpers';
import { UNSET, askInComposer, hoverTip, nb, shot } from './tutor-scene';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };

test('paragraph cites at the API: marks in what the tool returns, the cite checked against its row, an outside paragraph and an unread page unverified; a v1 library answers by page until its v2 job is done', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    const sha = await shaOf(page, doc!.id);
    await textExtraction(app, 'now');
    await textIdle(app);
    expect(await extractedDoc(app, sha)).toMatchObject({ pageCount: 4 });
    const counts = await Promise.all([0, 1, 2, 3].map(async (n) => (await paragraphs(app, sha, n)).length));
    expect(counts).toEqual([5, 3, 2, 2]);
    await consentAndChoose(page, 'fake');

    const ask = async (conversationId: string | null = null) => {
      const a = await settled(page, await askViaApi(page, { itemId: doc!.id, conversationId, text: '이 문서를 설명해 주세요.', reader: READER }));
      const t = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), a.conversationId);
      if (!t.ok) throw new Error(`sessions.get: ${t.code}`);
      return { ...a, message: t.data.messages.find((m) => m.id === a.tutorMessageId)! };
    };

    await nextFakeScript(page, app, 'answer');
    const v2 = await ask();
    // The tool's result carries a mark before each paragraph, and the read is recorded as one that came with them.
    const read = (await tutorFakeLog(app)).flatMap((e) => (e.t === 'mcp' && e.method === 'tools/call' && (e.params as { name?: string }).name === 'read_pdf_pages'
      ? [(e.result as { result: { content: Array<{ text: string }> } }).result.content[0]!.text] : []));
    expect(read.length).toBeGreaterThan(0);
    expect(read.join('\n')).toMatch(/page=1 ¶1/);
    expect((await toolReads(app, v2.tutorMessageId)).filter((r) => r.tool === 'read_pdf_pages').map((r) => r.chunker)).toEqual(expect.arrayContaining(['pdf-para-1']));
    expect(v2.message.sources.some((s) => s.pageIndex === 0 && s.para === 0), 'p1¶1 is a source').toBe(true);
    expect(v2.message.unverified).toEqual([]);

    await nextFakeScript(page, app, 'unverified');
    const doubt = await ask();
    const outside = doubt.message.unverified!;
    expect(outside.find((u) => u.cite.kind === 'page' && u.cite.para === 98)).toMatchObject({ outside: 'para', detail: expect.any(Number) });
    // A paragraph of a page that was not read, and a page past the last one: not outside the material, or not inside it.
    expect(outside.some((u) => u.outside === false)).toBe(true);
    expect(outside.some((u) => u.outside === 'length')).toBe(true);
    expect(outside.filter((u) => u.cite.kind === 'page' && u.cite.para !== null && u.outside === false)).toEqual([]);

    // The library as v1 left it: pages are read without marks and cited by page; nothing is checked against a paragraph row.
    await textAsV1(app, sha);
    expect(await paragraphs(app, sha, 0)).toEqual([]);
    await nextFakeScript(page, app, 'answer');
    const v1 = await ask();
    const v1Reads = (await toolReads(app, v1.tutorMessageId)).filter((r) => r.tool === 'read_pdf_pages');
    expect(v1Reads.length).toBeGreaterThan(0);
    expect(v1Reads.map((r) => r.chunker)).toEqual(v1Reads.map(() => null));
    expect(v1.message.sources.length).toBeGreaterThan(0);
    expect(v1.message.sources.every((s) => s.para === null)).toBe(true);
    expect(v1.message.unverified).toEqual([]);

    // v2 is done: asked again, the paragraph cites are checked.
    await textExtraction(app, 'now');
    await textIdle(app);
    expect((await paragraphs(app, sha, 0)).length).toBe(5);
    await nextFakeScript(page, app, 'answer');
    const done = await ask();
    expect(done.message.sources.some((s) => s.pageIndex === 0 && s.para === 0)).toBe(true);
    expect(done.message.unverified).toEqual([]);

    await page.evaluate(() => window.learn.tutor.view({ view: null }));
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 17 part B (spec 7.7, 14; mockup reader-pdf--t1b-para-*): the paragraph chip on screen and the mark it draws ----

/** The cleaned page text's offset of the second paragraph of page 1 (its lines end "infor-" / "mation"): selecting it attaches that paragraph. */
const SECOND = 'Because each step can amplify the one before it';

async function atParagraphs(where: { outputPath(...p: string[]): string }, o: { width?: number; file?: string; title?: string } = {}) {
  const s = await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null });
  await tutorFakeScript(s.app, 'passages');
  // LEARN_T17_SIZE ("1024x768") runs the window at another size, for the small-window pass.
  const [w, h] = (process.env['LEARN_T17_SIZE'] ?? '').split('x').map(Number);
  const size = w && h ? { width: w, height: h } : { width: o.width ?? 1440, height: process.env['LEARN_T16_SHOTS'] !== undefined ? 900 : 1100 };
  await (await mainWindow(s.app)).evaluate((win, sz) => win.setContentSize(sz.width, sz.height), size);
  const [doc] = await importPaths(s.page, [o.file ?? PARAGRAPHS]);
  await textExtraction(s.app, 'now');
  await textIdle(s.app);
  await openItem(s.page, o.title ?? 'paragraphs');
  await consentAndChoose(s.page, 'fake');
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  await s.page.waitForFunction(() => window.__learnPdf !== undefined);
  return { ...s, itemId: doc!.id, sha: await shaOf(s.page, doc!.id) };
}

/** Selects the words from `from` to the end of `to` on page 1 and waits for the passage chip. */
async function attach(page: Page, from: string, to: string, count: number, pageIndex = 0): Promise<void> {
  const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), pageIndex);
  const start = text.indexOf(from);
  const end = text.indexOf(to) + to.length;
  expect(start, `"${from}" is on the page`).toBeGreaterThanOrEqual(0);
  await page.evaluate(async ([n, a, b]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(n!, a!, b!);
  }, [pageIndex, start, end] as const);
  await expect(page.getByTestId('passage-chip')).toHaveCount(count);
  // The reader's own selection and its translation pop-up are let go: no shot has the consent popover over the page.
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(page.getByTestId('selection-popup')).toHaveCount(0);
}

const paraChip = (page: Page, para: number) => page.locator(`[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="${para}"]`).last();

test('screen: the chip "1쪽 ¶2" of a paragraph that holds a hyphen join goes; a press marks that paragraph\'s lines (three of them, across the join) for three seconds and the page is not outlined; the mark is gone after; a stored paragraph that no longer matches falls back to the page outline', async ({}, testInfo) => {
  const { app, page, sha } = await atParagraphs(testInfo);
  try {
    await attach(page, SECOND, 'that began it.', 1);
    await askInComposer(page, '이 문단을 설명해 주세요.');
    // The cite of the second paragraph, as the fake wrote it from what it read: a chip that goes (P-29), told by its paragraph.
    const chip = paraChip(page, 2);
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await expect(chip).toHaveText('1쪽 ¶2');
    await expect(chip).toHaveAccessibleName(/^1쪽\s¶2$/);
    await expect(chip.getByTestId('material-badge'), 'one material: no letter').toHaveCount(0);
    await hoverTip(page, chip);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe('1쪽 문단 2로 이동');
    await shot(page, 'para-chip-tooltip', { keepPointer: true });
    await page.mouse.move(2, 2);
    await shot(page, 'para-chip-normal');
    await expectNoSeriousA11y(page, 'a paragraph chip');
    await expect(page.getByTestId('cite-para'), 'nothing marked before the press').toHaveCount(0);

    await chip.click();
    // A line of the paragraph is a box each: three lines, one bar (they stand in one column), crossing "infor-" / "mation" (the second line).
    await expect(page.getByTestId('cite-para')).toHaveCount(3);
    await expect(page.locator('.pdfViewer .cite-para-bar')).toHaveCount(1);
    await expect(page.locator('.pdfViewer .page.cite-page'), 'the page is not outlined where the paragraph is marked').toHaveCount(0);
    const boxes = await page.getByTestId('cite-para').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, left: r.left, right: r.right, bottom: r.bottom })));
    expect(boxes.every((b, k) => k === 0 || b.top > boxes[k - 1]!.top), 'in reading order, one below the other').toBe(true);
    await shot(page, 'para-one-column');
    // The fade is 300 ms long, too short to be waited for: its middle is shown by holding the layer at half strength for the screen, and the end is awaited by absence.
    await page.locator('.pdfViewer .cite-para-layer').evaluate((el) => {
      el.style.transition = 'none';
      el.style.opacity = '0.5';
    });
    await shot(page, 'para-fading');
    await expect(page.getByTestId('cite-para')).toHaveCount(0, { timeout: 8_000 });

    // The stored text of the page written again: the paragraph's head no longer matches what the reader reads, so no paragraph is drawn
    // — the page's outline stands instead. The press above is the positive control.
    await replacePageText(app, { sha256: sha, pageIndex: 0, text: 'Z'.repeat(2_000) });
    // The next answer's end reads the session again, and the first answer's chip is told by the page as it is stored now.
    await askInComposer(page, '다시 한 번 설명해 주세요.');
    const again = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="2"]').first();
    await again.click();
    await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(1);
    await expect(page.getByTestId('cite-para'), 'no false mark').toHaveCount(0);
    await shot(page, 'para-fallback');
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: a paragraph that runs from one column into the next is marked in both, each with its own bar', async ({}, testInfo) => {
  const { app, page } = await atParagraphs(testInfo, { file: path.join(FIXTURES, 'columns.pdf'), title: 'columns' });
  try {
    await attach(page, 'Step 1 of the chain', 'Step 1 of the chain', 1);
    await askInComposer(page, '이 문단을 설명해 주세요.');
    const chip = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="1"]').last();
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await expect(chip).toHaveText('1쪽 ¶1');
    await chip.click();
    await expect(page.locator('.pdfViewer .cite-para-bar')).toHaveCount(2);
    const lefts = await page.getByTestId('cite-para').evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().left / 40)))]);
    expect(lefts.length, 'boxes stand in two columns').toBe(2);
    await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(0);
    await shot(page, 'para-two-column');
    await expectNoSeriousA11y(page, 'a paragraph marked in two columns');
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: an answer whose every cite lies outside says so and offers nothing to read again', async ({}, testInfo) => {
  const { app, page } = await atParagraphs(testInfo, { file: path.join(FIXTURES, 'columns.pdf'), title: 'columns' });
  try {
    // The one-page document: past its end and past its paragraph's count there is nothing inside to read again.
    await tutorFakeScript(app, 'unverified');
    await askInComposer(page, '이 문서를 설명해 주세요.');
    const notice = page.getByTestId('tutor-unverified').last();
    await expect(notice).toHaveAttribute('data-form', 'outside');
    await expect(notice.locator('.nt-text')).toHaveText('튜터가 이\u00a0세션에 없는 자료나 문단을 가리켰습니다.'.replace('\u00a0', ' '), { useInnerText: true });
    await expect(notice.getByTestId('tutor-reground')).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the notice of cites all outside');
    await notice.scrollIntoViewIfNeeded();
    await shot(page, 'multi-unverified-all-outside');
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});
