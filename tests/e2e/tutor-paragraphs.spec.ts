// T1b Task 12 (AC10): paragraph cites at the API — a page read with its paragraph marks is cited by paragraph and checked against the
// stored row; a paragraph past the page's last, and any cite of a page not read, is not; a library as v1 left it answers with page cites
// only until the file's v2 job is done. The fake agent only.
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, extractedDoc, importPaths, launch, paragraphs, textAsV1, textExtraction, textIdle, tutorFakeLog, tutorProcesses, toolReads } from './helpers';
import { askViaApi, consentAndChoose, nextFakeScript, settled, shaOf } from './tutor-helpers';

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
