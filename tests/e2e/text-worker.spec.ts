// M7c body text: the utility-process worker reads a PDF with pdf.js and main takes its batches (spec 5.2–5.4).
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, ROOT, extractFile, extractedDoc, importPaths, launch, paragraphs, textExtraction, textIdle } from './helpers';

const pdf = (name: string) => path.join(FIXTURES, name);

test("korean.pdf in the utility process: three pages, NFC, page 2's decomposed text stored composed", async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const r = await extractFile(app, { file: pdf('korean.pdf') });
    expect(r.outcome).toMatchObject({ kind: 'done', pages: 3, truncated: false });
    expect(r.opened).toBe(3);
    const texts = r.batches.flatMap((b) => b.texts);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain('주의 메커니즘은 중요합니다.');
    expect(texts[1]).toBe(texts[0]);
    expect(texts[1]).toBe(texts[1]!.normalize('NFC'));
    expect(texts[2]).toContain('왼쪽 단 주의 메커니즘은 중요합니다.');
  } finally {
    await app.close();
  }
});

// korean.pdf embeds its font and carries a ToUnicode map, so pdf.js never reads a cMap for it. This file names a font that is
// not embedded (UniKS-UCS2-H, Adobe-Korea1, no ToUnicode): its text comes out only if the worker really loads the cMap files.
test('korean-cmap.pdf: text of a font that is not embedded needs the cMap files from the app folder', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const r = await extractFile(app, { file: pdf('korean-cmap.pdf') });
    expect(r.outcome).toMatchObject({ kind: 'done', pages: 1 });
    expect(r.batches.flatMap((b) => b.texts)).toEqual(['한글검색시험']);
  } finally {
    await app.close();
  }
});

test('paper-100: a word broken at a line end is one word; batches of at most 20 pages from startPage', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const all = await extractFile(app, { file: pdf('paper-100.pdf') });
    expect(all.outcome).toMatchObject({ kind: 'done', pages: 100 });
    expect(all.batches.map((b) => b.from)).toEqual([0, 20, 40, 60, 80]);
    expect(all.batches.every((b) => b.texts.length <= 20)).toBe(true);
    expect(all.batches[0]!.texts[1]).toContain('sequence transduction models');
    const from60 = await extractFile(app, { file: pdf('paper-100.pdf'), startPage: 60 });
    expect(from60.batches[0]!.from).toBe(60);
    expect(from60.outcome).toMatchObject({ kind: 'done', pages: 100 });
  } finally {
    await app.close();
  }
});

test('locked.pdf is locked; a text file named .pdf is damaged; a file over maxFileBytes is too-large', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    expect((await extractFile(app, { file: pdf('locked.pdf') })).outcome).toEqual({ kind: 'failed', reason: 'locked' });
    const fake = testInfo.outputPath('not-a-pdf.pdf');
    fs.writeFileSync(fake, 'this is only text\n');
    expect((await extractFile(app, { file: fake })).outcome).toEqual({ kind: 'failed', reason: 'damaged' });
    expect((await extractFile(app, { file: pdf('korean.pdf'), limits: { maxFileBytes: 10 } })).outcome).toEqual({ kind: 'failed', reason: 'too-large' });
    // The worker still reads a good file after three failures (a new one is started each time).
    expect((await extractFile(app, { file: pdf('korean.pdf') })).outcome.kind).toBe('done');
  } finally {
    await app.close();
  }
});

test('limits stop early', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const pages = await extractFile(app, { file: pdf('paper-100.pdf'), limits: { maxPages: 3 } });
    expect(pages.outcome).toEqual({ kind: 'done', pages: 3, truncated: true });
    expect(pages.batches.flatMap((b) => b.texts)).toHaveLength(3);
    const chars = await extractFile(app, { file: pdf('paper-100.pdf'), limits: { maxDocChars: 100 } });
    expect(chars.outcome).toMatchObject({ kind: 'done', truncated: true });
    expect(chars.batches.flatMap((b) => b.texts).join('').length).toBeLessThanOrEqual(100);
  } finally {
    await app.close();
  }
});

test('the worker is a utility process named Learn 본문 색인', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    expect((await extractFile(app, { file: pdf('korean.pdf') })).outcome.kind).toBe('done');
    // Read right after the job, inside the thirty idle seconds, while the kept worker is alive.
    const metrics = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ type: m.type, serviceName: m.serviceName, name: m.name })));
    expect(metrics).toContainEqual(expect.objectContaining({ type: 'Utility', name: 'Learn 본문 색인' }));
  } finally {
    await app.close();
  }
});

// T1b: the v2 extractor's worker — paragraphs, the outline and the page count (spec 7.2, 7.3).
test('paragraphs.pdf: four pages, an outline of two, and the paragraphs the rules find', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const r = await extractFile(app, { file: pdf('paragraphs.pdf') });
    expect(r.outcome).toMatchObject({ kind: 'done', pages: 4, truncated: false });
    expect(r.opened).toBe(4);
    expect(r.outline).toEqual({
      total: 2,
      entries: [
        { title: 'Part one', depth: 0, pageIndex: 0 },
        { title: 'Two columns', depth: 0, pageIndex: 2 },
      ],
    });
    const texts = r.batches.flatMap((b) => b.texts);
    const paras = r.batches.flatMap((b) => b.paras);
    expect(paras.map((p) => p.length)).toEqual([5, 3, 2, 2]);
    const of = (page: number): string[] => paras[page]!.map(([from, to]) => texts[page]!.slice(from, to));
    for (const page of [0, 1, 2, 3]) for (const para of of(page)) expect(para).toBe(para.trim());
    // Page 1: the word broken at a line end is one word, inside the second paragraph; the heading stands alone.
    expect(of(0)[1]).toContain('information');
    expect(of(0)[2]).toBe('Second messengers');
    expect(of(0)[3]).toContain('세포 신호');
    // Page 3: a paragraph runs across the columns, the next one begins in the right column.
    expect(of(2)[0]).toContain('transduction');
    expect(of(2)[0]).toContain('The same few parts are used again and again');
    expect(of(2)[1]).toContain('세포 신호');
    // Page 4: one paragraph of 5,000 characters is cut at a sentence end within 3,000.
    expect(texts[3]!.length).toBeGreaterThan(4900);
    expect(of(3)[0]!.length).toBeLessThanOrEqual(3000);
    expect(of(3)[0]!.endsWith('.')).toBe(true);
    expect(of(3)[1]!.endsWith('.')).toBe(true);
  } finally {
    await app.close();
  }
});

test('figure.pdf: a page of text has paragraphs, a page of only a figure has none; no outline is an empty one', async ({}, testInfo) => {
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const r = await extractFile(app, { file: pdf('figure.pdf') });
    expect(r.outcome).toMatchObject({ kind: 'done', pages: 2 });
    expect(r.outline).toEqual({ total: 0, entries: [] });
    const texts = r.batches.flatMap((b) => b.texts);
    const paras = r.batches.flatMap((b) => b.paras);
    expect(texts[0]).toContain('Figure 1. Calcium pump');
    expect(paras[0]!.length).toBeGreaterThan(0);
    expect(texts[1]).toBe('');
    expect(paras[1]).toEqual([]);
  } finally {
    await app.close();
  }
});

// The page text of v1 (readPage + cleanPageText, taken before the v2 change) is what v2 still stores, character for character.
test('the page texts of five fixture pages are the v1 texts', async ({}, testInfo) => {
  const v1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/desktop/src/main/text/__fixtures__/v1-page-texts.json'), 'utf8')) as Record<string, Record<string, string>>;
  const { app } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    let compared = 0;
    for (const [file, pages] of Object.entries(v1)) {
      const texts = (await extractFile(app, { file: pdf(file) })).batches.flatMap((b) => b.texts);
      for (const [index, text] of Object.entries(pages)) {
        expect(text.length).toBeGreaterThan(0); // a positive control: the snapshot holds text
        expect(texts[Number(index)]).toBe(text);
        compared += 1;
      }
    }
    expect(compared).toBe(5);
  } finally {
    await app.close();
  }
});

// T1b: the store keeps what the v2 extractor found (spec 7.4, 6.2).
test('paragraphs.pdf imported and read: the store holds the paragraphs of each page, the page count and the outline total', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [item] = await importPaths(page, [pdf('paragraphs.pdf')]);
    const r = await page.evaluate((id) => window.learn.library.detail({ itemId: id }), item!.id);
    if (!r.ok) throw new Error(`library.detail failed: ${r.code}`);
    const sha = r.data.file.sha256;
    // Positive control: nothing is shown before the file has been read.
    expect(await paragraphs(app, sha, 0)).toEqual([]);
    expect(await extractedDoc(app, sha)).toBeNull();
    await textExtraction(app, 'now');
    await textIdle(app);
    const counts: number[] = [];
    for (const p of [0, 1, 2, 3]) counts.push((await paragraphs(app, sha, p)).length);
    expect(counts).toEqual([5, 3, 2, 2]);
    const first = await paragraphs(app, sha, 0);
    expect(first.map((x) => x.index)).toEqual([0, 1, 2, 3, 4]);
    for (const para of first) expect(para.text).toBe(para.text.trim());
    expect(await extractedDoc(app, sha)).toEqual({ pageCount: 4, outlineTotal: 2, extractor: 'pdf-text-2' });
  } finally {
    await app.close();
  }
});
