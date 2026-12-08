// 필기 내보내기… (M9a spec 12), the pipeline's round trip: the 파일 menu on a selected item and on a reader's shown tab, the stubbed save
// panel, the file's text, the picture folder and its sha, the notice for nothing to export, and the toast's reveal. Part B adds the
// rest of the spec's two lines (the body search's note rows are its own spec).
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { AnnotationOp } from '../../packages/domain/src/annotations';
import type { SourceAnchor } from '../../packages/domain/src/anchors';
import { applyOps } from './annotation-helpers';
import { FIXTURES, backFromReader, mainWindow, trashItems, importPaths, launch, menuItemEnabled, openItem, rowByTitle, runMenuCommand, runPalette, saveDialogCalls, saveDialogLog, shellCalls, stubSaveDialog, stubShell, videoReady } from './helpers';

const dirs = (i: { outputPath(...p: string[]): string }) => [i.outputPath('library'), i.outputPath('userdata')] as const;
const fixture = (name: string): string => path.join(FIXTURES, name);
const NB = ' ';
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

test.beforeAll(() => {
  for (const name of ['korean.pdf', 'sample.pdf', 'lecture-60s.mp4', 'frame-1280x720.jpg']) {
    if (!fs.existsSync(fixture(name))) throw new Error(`fixture missing: ${name} — run \`pnpm fixtures\``);
  }
});

const span = (revisionId: string, pageIndex: number, exact: string): SourceAnchor => ({
  kind: 'pdf', revisionId, precision: 'span', pageIndex, quads: [[10, 700, 90, 700, 10, 690, 90, 690]], coordinateSpace: 'pdf-user-space', text: { quote: { exact, prefix: '', suffix: '' } },
});
const highlight = (revisionId: string, pageIndex: number, exact: string, comment: string): AnnotationOp => ({
  op: 'create', annotation: { id: randomUUID(), type: 'highlight', color: 4, anchor: span(revisionId, pageIndex, exact), body: { comment } },
});
const memo = (revisionId: string, atMs: number, text: string): AnnotationOp => ({
  op: 'create', annotation: { id: randomUUID(), type: 'memo', color: 2, anchor: { kind: 'video', revisionId, startMs: atMs, endMs: atMs }, body: { text } },
});
const card = (revisionId: string, atMs: number, id: string, data: string): AnnotationOp => ({
  op: 'create',
  annotation: { id, type: 'frame', color: 1, anchor: { kind: 'video', revisionId, startMs: atMs, endMs: atMs, frame: { atMs, width: 1920, height: 1080 } }, body: { text: '카드 글', strokes: [] }, image: { width: 1280, height: 720, data } },
});

test('a PDF\'s notes go to a Markdown file from the 파일 menu: the panel\'s name and filter, the file\'s text, HTML turned off, and the toast shows the file', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const [item] = await importPaths(s.page, [fixture('korean.pdf')]);
    const quote = '# 세포막은 <i>인지질</i> 이중층이다.\n둘째 줄';
    expect(await applyOps(s.page, item!.id, [highlight(item!.revisionId, 41, quote, '꼭 <script>외울</script> 것')])).toMatchObject({ ok: true });
    const out = testInfo.outputPath('내보낸', '노트.md');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await stubSaveDialog(s.app, out);
    await stubShell(s.app);
    await rowByTitle(s.page, item!.title).click();
    await runMenuCommand(s.app, 'item.exportNotes');
    await expect(s.page.getByTestId('export-notes-done')).toBeVisible();
    await expect(s.page.getByTestId('export-notes-done')).toContainText('필기를 내보냈습니다');
    const [asked] = await saveDialogLog(s.app);
    expect(asked).toMatchObject({ parent: true, title: `필기${NB}내보내기`, extensions: ['md'], properties: expect.arrayContaining(['showOverwriteConfirmation']) });
    expect(path.basename(asked!.defaultPath!)).toBe(`${item!.title} 필기.md`);
    const text = fs.readFileSync(out, 'utf8');
    expect(text.startsWith(`# ${item!.title}\n`)).toBe(true);
    expect(text).toContain('- 자료: PDF');
    expect(text).toMatch(new RegExp(`- 내보냄: .+ · 필기${NB}1개\\n`));
    expect(text).toContain('## 42쪽\n\n### 하이라이트 · 파랑\n> \\# 세포막은 &lt;i>인지질&lt;/i> 이중층이다.\n> 둘째 줄\n\n꼭 &lt;script>외울&lt;/script> 것\n');
    expect(text).not.toMatch(/<(i|script)>/);
    expect(fs.readdirSync(path.dirname(out))).toEqual(['노트.md']);
    await s.page.getByTestId('export-reveal').click();
    await expect.poll(() => shellCalls(s.app)).toEqual([['reveal', out]]);
  } finally {
    await s.app.close();
  }
});

test('a reader exports the shown tab\'s notes: a video\'s card pictures land in the folder beside the file with the stored bytes; with no notes there is no panel', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    const [bare] = await importPaths(s.page, [fixture('sample.pdf')]);
    const bytes = fs.readFileSync(fixture('frame-1280x720.jpg'));
    const cardId = randomUUID();
    expect(await applyOps(s.page, video!.id, [card(video!.revisionId, 5000, cardId, bytes.toString('base64')), memo(video!.revisionId, 1000, '처음 메모')])).toMatchObject({ ok: true });
    const dir = testInfo.outputPath('영상');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, '영상 노트.md');
    await stubSaveDialog(s.app, out);
    await openItem(s.page, video!.title);
    await videoReady(s.page);
    await runMenuCommand(s.app, 'item.exportNotes');
    await expect(s.page.getByTestId('export-notes-done')).toBeVisible();
    const folder = `${video!.title} 필기 그림`;
    expect(fs.readdirSync(dir).sort()).toEqual([folder, '영상 노트.md'].sort());
    expect(fs.readdirSync(path.join(dir, folder))).toEqual(['00-05-000.jpg']);
    expect(sha(fs.readFileSync(path.join(dir, folder, '00-05-000.jpg')))).toBe(sha(bytes));
    const text = fs.readFileSync(out, 'utf8');
    expect(text).toContain(`## 0:01\n\n### 시간${NB}메모 · 빨강\n처음 메모\n`);
    expect(text).toContain(`## 0:05\n\n### 정지${NB}화면\n![정지${NB}화면 0:05](<${folder}/00-05-000.jpg>)\n\n카드 글\n`);

    // A shown recording whose item goes to the trash: the item is off before any click (the context says so, not the unmounted reader).
    await expect.poll(() => menuItemEnabled(s.app, 'item.exportNotes')).toBe(true);
    expect(await trashItems(s.page, [video!.id])).toBe(1);
    await expect(s.page.getByTestId('reader-trashed')).toBeVisible();
    await expect.poll(() => menuItemEnabled(s.app, 'item.exportNotes')).toBe(false);

    // The same menu item on an item with no notes: no panel, the notice.
    await stubSaveDialog(s.app, path.join(dir, 'never.md'));
    await backFromReader(s.page);
    await rowByTitle(s.page, bare!.title).click();
    await expect.poll(() => menuItemEnabled(s.app, 'item.exportNotes')).toBe(true);
    await runMenuCommand(s.app, 'item.exportNotes');
    await expect(s.page.getByTestId('export-notes-none')).toContainText('내보낼 필기가 없습니다');
    expect(await saveDialogCalls(s.app)).toBe(0);
    expect(fs.existsSync(path.join(dir, 'never.md'))).toBe(false);
  } finally {
    await s.app.close();
  }
});

test('the palette\'s 필기 내보내기… takes the shown tab\'s item in a reader and the selected row in the library', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const [pdfItem] = await importPaths(s.page, [fixture('korean.pdf')]);
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    expect(await applyOps(s.page, pdfItem!.id, [highlight(pdfItem!.revisionId, 1, '인용문', 'PDF의 글')])).toMatchObject({ ok: true });
    expect(await applyOps(s.page, video!.id, [memo(video!.revisionId, 2000, '영상의 글')])).toMatchObject({ ok: true });
    const dir = testInfo.outputPath('팔레트');
    fs.mkdirSync(dir, { recursive: true });

    // In a reader: the shown tab's item, whatever row the library had selected behind it.
    await rowByTitle(s.page, video!.title).click();
    await openItem(s.page, pdfItem!.title);
    await expect(s.page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', ''); // the reader's notes are on show: the command is offered
    const first = path.join(dir, 'reader.md');
    await stubSaveDialog(s.app, first);
    await runPalette(s.page, s.app, '필기 내보내기', 'item.exportNotes');
    await expect(s.page.getByTestId('export-notes-done')).toBeVisible();
    const readerText = fs.readFileSync(first, 'utf8');
    expect(readerText.startsWith(`# ${pdfItem!.title}\n`)).toBe(true);
    expect(readerText).toContain('PDF의 글');
    expect(readerText).not.toContain('영상의 글');

    // In the library: the selected row's item.
    await backFromReader(s.page);
    await rowByTitle(s.page, video!.title).click();
    const second = path.join(dir, 'library.md');
    await stubSaveDialog(s.app, second);
    await runPalette(s.page, s.app, '필기 내보내기', 'item.exportNotes');
    await expect.poll(() => fs.existsSync(second)).toBe(true);
    const libraryText = fs.readFileSync(second, 'utf8');
    expect(libraryText.startsWith(`# ${video!.title}\n`)).toBe(true);
    expect(libraryText).toContain('영상의 글');
    expect(libraryText).not.toContain('PDF의 글');
  } finally {
    await s.app.close();
  }
});

// ---- shots (design critique): written only when LEARN_T19_SHOTS names a folder; never a check ---------------------------------------------------------
const SHOTS = process.env['LEARN_T19_SHOTS'];
for (const theme of ['light', 'dark'] as const) {
  test(`shots (${theme}): the export's success toast with its Finder action, and the failure toast`, async ({}, testInfo) => {
    test.skip(!SHOTS, 'critique shots only');
    const s = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
    try {
      await (await mainWindow(s.app)).evaluate((win) => win.setContentSize(1440, 900));
      const [item] = await importPaths(s.page, [fixture('korean.pdf')]);
      await s.app.evaluate(({ nativeTheme }, t) => void (nativeTheme.themeSource = t), theme);
      await expect.poll(() => s.page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
      expect(await applyOps(s.page, item!.id, [highlight(item!.revisionId, 41, '세포막은 인지질 이중층이다.', '꼭 외울 것')])).toMatchObject({ ok: true });
      const dir = testInfo.outputPath('내보냄');
      fs.mkdirSync(dir, { recursive: true });
      await stubSaveDialog(s.app, path.join(dir, '노트.md'));
      await stubShell(s.app);
      await rowByTitle(s.page, item!.title).click();
      await runMenuCommand(s.app, 'item.exportNotes');
      await expect(s.page.getByTestId('export-notes-done')).toBeVisible();
      await s.page.mouse.move(700, 700);
      await s.page.waitForTimeout(700); // the toast's entrance is over
      await fs.promises.mkdir(SHOTS!, { recursive: true });
      await s.page.screenshot({ path: path.join(SHOTS!, `export-success-${theme}.png`) });
      await s.page.getByTestId('export-notes-done').getByRole('button').first().click().catch(() => undefined);
      // A folder that cannot be written: the file is not made and the toast names the cause.
      const locked = testInfo.outputPath('잠긴 폴더');
      fs.mkdirSync(locked, { recursive: true });
      fs.chmodSync(locked, 0o500);
      await stubSaveDialog(s.app, path.join(locked, '노트.md'));
      await runMenuCommand(s.app, 'item.exportNotes');
      await expect(s.page.getByTestId('export-notes-failed')).toBeVisible();
      await s.page.mouse.move(700, 700);
      await s.page.waitForTimeout(700);
      await s.page.screenshot({ path: path.join(SHOTS!, `export-failure-${theme}.png`) });
      fs.chmodSync(locked, 0o700);
      // Nothing to export: no panel, the notice (the failure toast first put away).
      await s.page.getByTestId('export-notes-failed').getByRole('button').click();
      await expect(s.page.getByTestId('export-notes-failed')).toHaveCount(0);
      const [bare] = await importPaths(s.page, [fixture('sample.pdf')]);
      await rowByTitle(s.page, bare!.title).click();
      await runMenuCommand(s.app, 'item.exportNotes');
      await expect(s.page.getByTestId('export-notes-none')).toBeVisible();
      await s.page.mouse.move(700, 700);
      await s.page.waitForTimeout(700);
      await s.page.screenshot({ path: path.join(SHOTS!, `export-none-${theme}.png`) });
    } finally {
      await s.app.close();
    }
  });
}
