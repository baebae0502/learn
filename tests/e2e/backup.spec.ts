// 백업 (spec 8, P-20): the folder it makes and what is in it, the result sheet and 마지막 백업, its toast and 취소, a copy
// that reads back different, the work line it shares with imports, and quitting while it runs.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  FIXTURES, addToCollection, assignTag, backupPause, backupResume, backupWaiting, clickToCloseSheet, closeSheet, confirmCalls, createCollection, createTag, distinctPdfs,
  documentsDir, enabledMenuCommands, expectWindow, folderPicks, importFiles, importPause, importPaths, importResume, launch, mainWindow, messageImage, openItem, paragraphs, runMenuCommand, runPalette,
  sessionMaterials, shellCalls, stubConfirm, stubFolderPicker, stubFolderPicks, stubShell, textExtraction, textIdle, trashItems, tutorFakeScript, waitBackupIdle, waitImportIdle,
} from './helpers';
import { annotationImage, annotationRows, annotationSnapshot, applyOps, cardRows, seedAnnotations } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, jpegOf, proposalRows, settled, shaOf, timeReader, turnEnded } from './tutor-helpers';

/** manifest.json as the backup writes it (packages/library/src/backup.ts BackupManifest). */
interface Manifest {
  format: string;
  formatVersion: number;
  createdAt: string;
  counts: Record<string, number>;
  assets: Array<{ assetId: string; sha256: string; storageMode: 'managed' | 'linked'; relativePath: string | null; externalPath: string | null; size: number; included: boolean }>;
}
const NAME = /^Learn 백업 \d{4}-\d{2}-\d{2} \d{4}$/;
const sha256 = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readManifest = (folder: string) => JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')) as Manifest;
const kvLast = (page: Page) => page.evaluate(() => window.learn.settings.get({ key: 'backup.last' }));
/** The name a backup made in `when`'s minute takes first (spec 8.1), in local time as main writes it. */
function nameAt(when: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `Learn 백업 ${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ${two(when.getHours())}${two(when.getMinutes())}`;
}
const folderFor = (dir: string) => {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

/** The job toasts on screen from top to bottom, by test id: the DOM order, which is also F6's and the arrow keys'. */
const toastOrder = (page: Page) =>
  page.locator('[data-pane="toasts"] .toast').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset['testid']).filter((id) => id?.endsWith('-progress')));

test('a backup holds the database, every managed copy — the trash\'s too — and the manifest; the sheet says what it holds; 마지막 백업 shows it (spec 8.1–8.3)', async ({}, testInfo) => {
  const ud = testInfo.outputPath('userdata');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(testInfo.outputPath('library'), ud);
  try {
    expect(await enabledMenuCommands(s.app)).not.toContain('file.backup'); // nothing to back up yet
    const [a, b, c] = distinctPdfs(testInfo.outputPath('src'), 3);
    const [kept, trashed] = await importPaths(s.page, [a!, b!]);
    await importPaths(s.page, [c!], { mode: 'linked' });
    const collectionId = await createCollection(s.page, '세포생물학');
    await addToCollection(s.page, collectionId, [kept!.id]);
    await assignTag(s.page, await createTag(s.page, '시험 범위'), [trashed!.id]);
    await trashItems(s.page, [trashed!.id]);
    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.backup');

    await stubFolderPicker(s.app, parent);
    await stubShell(s.app);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup'));
    // The panel: over the main window, on the documents folder the first time, saying what a backup leaves out.
    expect(await folderPicks(s.app)).toEqual([
      { parent: true, title: '백업 만들기', message: '외부 연결 자료는 파일 없이 위치만 기록합니다.', buttonLabel: '여기에 만들기', defaultPath: await documentsDir(s.app), properties: ['openDirectory', 'createDirectory'] },
    ]);

    // One folder, named by the minute, nothing left beside it: the database, the copies and the manifest only.
    const [name] = fs.readdirSync(parent);
    expect(fs.readdirSync(parent)).toEqual([name]);
    expect(name).toMatch(NAME);
    const folder = path.join(parent, name!);
    expect(fs.readdirSync(folder).sort()).toEqual(['assets', 'library.sqlite', 'manifest.json']);
    const manifest = readManifest(folder);
    expect(manifest).toMatchObject({ format: 'learn-backup', formatVersion: 1, counts: { items: 2, trashedItems: 1, collections: 1, collectionItems: 1, tags: 1, itemTags: 1, assets: 3 } });
    const managed = manifest.assets.filter((x) => x.storageMode === 'managed');
    expect(managed.map((x) => x.included)).toEqual([true, true]); // the trashed item's copy too (spec 8.1)
    for (const x of managed) expect(sha256(path.join(folder, ...x.relativePath!.split('/'))), x.assetId).toBe(x.sha256);
    expect(manifest.assets.find((x) => x.storageMode === 'linked')).toMatchObject({ included: false, externalPath: c });

    // The sheet (dialogs.html?scene=backup).
    await expect(sheet.getByTestId('backup-title')).toHaveText('백업을 만들었습니다');
    await expect(sheet.getByTestId('backup-when')).toHaveText(/^\d{4}\. \d{1,2}\. \d{1,2}\. 오[전후] \d{1,2}:\d{2} · \d+초 걸림$/);
    await expect(sheet.getByTestId('backup-items')).toHaveText('2개 · 휴지통 1개 · 컬렉션⁠·태그 포함');
    await expect(sheet.getByTestId('backup-files')).toHaveText(/^2개 · \d+(\.\d)? [KMG]?B · 손상 없음$/);
    await expect(sheet.getByTestId('backup-location')).toHaveAttribute('title', folder);
    expect((await sheet.getByTestId('backup-location').textContent())!.endsWith(`/${name}`)).toBe(true);
    await expect(sheet.getByTestId('backup-linked-note')).toHaveText('외부 연결 자료 1개는 파일 없이 위치만 기록했습니다. 다른 Mac에서 복원하면 다시 연결해야 합니다.');
    await expect(sheet.getByTestId('backup-missing-note')).toHaveCount(0);
    await expect(sheet.getByTestId('backup-done')).toBeFocused();
    await sheet.getByTestId('backup-reveal').click();
    await expect.poll(() => shellCalls(s.app)).toEqual([['reveal', folder]]);
    await clickToCloseSheet(sheet, sheet.getByTestId('backup-done'));

    // Remembered: the folder chosen (this device), when and where (this library) — neither of which a page can write.
    expect(JSON.parse(fs.readFileSync(path.join(ud, 'preferences.json'), 'utf8'))).toMatchObject({ backupDir: parent });
    expect(await kvLast(s.page)).toEqual({ ok: true, data: { at: manifest.createdAt, folder } });
    expect(await s.page.evaluate(() => window.learn.settings.set({ key: 'backup.last', value: { at: '2026-01-01T00:00:00.000Z', folder: '/tmp' } }))).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(await s.page.evaluate(() => window.learn.prefs.set({ backupDir: '/tmp' } as never))).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });

    // 마지막 백업 in the settings window (settings.html).
    const settings = await expectWindow(s.app, 'settings', () => runMenuCommand(s.app, 'app.settings'));
    const date = settings.getByTestId('last-backup-date');
    await expect(date).toHaveText(/^\d{4}\. \d{1,2}\. \d{1,2}\. 오[전후] \d{1,2}:\d{2}$/);
    await expect(date).toHaveAttribute('title', name!);
    await settings.getByTestId('last-backup-reveal').click();
    await expect.poll(async () => (await shellCalls(s.app)).at(-1)).toEqual(['reveal', folder]);
  } finally {
    await s.app.close();
  }
});

test('a long parent path gives way in the middle of the result sheet\'s 위치; the backup folder\'s own name stays whole (C-2)', async ({}, testInfo) => {
  const parent = folderFor(path.join(testInfo.outputPath('backups'), 'a-very-long-folder-name-'.repeat(3), 'and-another-long-one-'.repeat(3)));
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, distinctPdfs(testInfo.outputPath('src'), 1));
    await stubFolderPicker(s.app, parent);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup'));
    const [folder] = fs.readdirSync(parent);
    const where = sheet.getByTestId('backup-location');
    await expect(where.locator('.path-tail')).toHaveText(`${path.sep}${folder!}`);
    const box = await where.evaluate((dd) => {
      const head = dd.querySelector('.path-head') as HTMLElement;
      const tail = dd.querySelector('.path-tail') as HTMLElement;
      return { headCut: head.scrollWidth > head.clientWidth, tailWhole: tail.scrollWidth <= tail.clientWidth, tailInside: tail.getBoundingClientRect().right <= dd.getBoundingClientRect().right + 0.5 };
    });
    expect(box).toEqual({ headCut: true, tailWhole: true, tailInside: true });
    await expect(where).toHaveAttribute('title', path.join(parent, folder!));
    await closeSheet(sheet, 'Enter');
  } finally {
    await s.app.close();
  }
});

test('the palette runs it too; a name used this minute is never taken; a copy gone from the library is said, not copied; the next opens where the last was made', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(lib, testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, distinctPdfs(testInfo.outputPath('src'), 2));
    // The names this minute and the next could take are used: it takes " 2" of whichever minute it runs in.
    const now = new Date();
    const used = [nameAt(now), nameAt(new Date(now.getTime() + 60_000))];
    for (const n of used) fs.mkdirSync(path.join(parent, n));
    // A managed copy lost from the library (its row stays).
    const assets = path.join(lib, 'assets');
    const shard = fs.readdirSync(assets).sort()[0]!;
    const lost = fs.readdirSync(path.join(assets, shard))[0]!;
    fs.rmSync(path.join(assets, shard, lost));

    await stubFolderPicker(s.app, parent);
    const sheet = await expectWindow(s.app, 'sheet', () => runPalette(s.page, s.app, '백업', 'file.backup'));
    expect((await folderPicks(s.app))[0]!.defaultPath).toBe(await documentsDir(s.app));
    const made = fs.readdirSync(parent).filter((n) => !used.includes(n));
    expect(made).toHaveLength(1);
    expect(used.map((n) => `${n} 2`)).toContain(made[0]);
    await expect(sheet.getByTestId('backup-files')).toHaveText(/^1개 · /);
    await expect(sheet.getByTestId('backup-missing-note')).toHaveText('사본이 사라진 자료 1개는 파일 없이 기록했습니다.');
    await expect(sheet.getByTestId('backup-linked-note')).toHaveCount(0);
    expect(readManifest(path.join(parent, made[0]!)).assets.filter((x) => !x.included).map((x) => x.sha256)).toEqual([lost]);
    await closeSheet(sheet, 'Enter');

    await stubFolderPicker(s.app, parent);
    const second = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup'));
    expect((await folderPicks(s.app))[0]!.defaultPath).toBe(parent);
    await closeSheet(second, 'Escape');
    expect(fs.readdirSync(parent).filter((n) => n.includes('.partial-'))).toEqual([]);
  } finally {
    await s.app.close();
  }
});

test('its toast: 백업을 만드는 중 · files, the folder\'s name, the bar; one backup at a time; 취소 stops it and leaves no folder (spec 8.1, P-3)', async ({}, testInfo) => {
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, distinctPdfs(testInfo.outputPath('src'), 3));
    await backupPause(s.app);
    await stubFolderPicker(s.app, parent);
    await runMenuCommand(s.app, 'file.backup');
    await expect.poll(() => backupWaiting(s.app)).not.toBeNull();
    const toast = s.page.getByTestId('backup-progress');
    await expect(toast).toHaveAttribute('data-state', 'running'); // up once the run passed its first second
    await expect(toast).toContainText('백업을 만드는 중 · 0 / 3');
    await expect(toast.locator('.t-file')).toHaveAttribute('title', NAME);
    await expect(toast.getByRole('progressbar')).toHaveAttribute('aria-valuetext', /^파일 3개 중 0개, \d+%$/);
    await expect.poll(() => enabledMenuCommands(s.app)).not.toContain('file.backup');
    const node = await toast.elementHandle();
    await toast.getByTestId('backup-cancel').click();
    await backupResume(s.app);
    const done = s.page.getByTestId('backup-cancelled');
    await expect(done).toContainText('백업을 취소했습니다');
    await expect(done).toContainText('만들던 백업 폴더는 남기지 않았습니다.');
    await expect(done).toHaveAttribute('data-kind', 'info');
    expect(await node!.evaluate((e) => e.isConnected)).toBe(true); // the same toast, now its end (P-3)
    await waitBackupIdle(s.app);
    expect(fs.readdirSync(parent)).toEqual([]);
    expect(await kvLast(s.page)).toEqual({ ok: true, data: null });
    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.backup');
  } finally {
    await s.app.close();
  }
});

test('a copy that reads back different fails the whole backup: an error toast with the cause and what to do, no folder (spec 8.1)', async ({}, testInfo) => {
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, distinctPdfs(testInfo.outputPath('src'), 2));
    await backupPause(s.app);
    await stubFolderPicker(s.app, parent);
    await runMenuCommand(s.app, 'file.backup');
    let held: string | null = null;
    await expect.poll(async () => (held = await backupWaiting(s.app))).not.toBeNull();
    fs.appendFileSync(held!, 'changed on the way');
    await backupResume(s.app);
    const failed = s.page.getByTestId('backup-failed');
    await expect(failed).toContainText('백업을 만들지 못했습니다');
    await expect(failed).toContainText('복사한 파일의 내용이 원래 자료와 달라 백업을 남기지 않았습니다. 다른 디스크나 폴더에 다시 만들어 보세요.');
    await expect(failed).toHaveAttribute('data-kind', 'error');
    await waitBackupIdle(s.app);
    expect(fs.readdirSync(parent)).toEqual([]);
    expect(await kvLast(s.page)).toEqual({ ok: true, data: null });
  } finally {
    await s.app.close();
  }
});

test('one work line: an import waits behind a backup and its toast names it; a backup waits behind an import and holds what it brought (spec 3.1, Q-4e)', async ({}, testInfo) => {
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const pdfs = distinctPdfs(testInfo.outputPath('src'), 6);
  try {
    await importPaths(s.page, pdfs.slice(0, 2));
    // A backup holds the line: the import put in meanwhile waits, saying for what.
    await backupPause(s.app);
    await stubFolderPicker(s.app, parent);
    await runMenuCommand(s.app, 'file.backup');
    await expect.poll(() => backupWaiting(s.app)).not.toBeNull();
    await importFiles(s, pdfs.slice(2, 4));
    const importing = s.page.getByTestId('import-progress');
    await expect(importing).toHaveAttribute('data-state', 'waiting-job');
    await expect(importing).toContainText('앞의 작업을 기다리는 중 · 2개');
    await expect(importing).toContainText('백업이 끝나면 가져오기를 시작합니다.');
    await expect(importing.getByRole('progressbar')).toHaveCount(0);
    await expect(s.page.getByTestId('backup-progress')).toHaveAttribute('data-state', 'running');
    // Oldest on top, in the order the jobs began (the mockup's): the running backup, then the import waiting behind it.
    expect(await toastOrder(s.page)).toEqual(['backup-progress', 'import-progress']);
    let sheet = await expectWindow(s.app, 'sheet', () => backupResume(s.app));
    expect(readManifest(path.join(parent, fs.readdirSync(parent)[0]!)).counts).toMatchObject({ items: 2 }); // made before the import ran
    await closeSheet(sheet, 'Enter');
    await waitImportIdle(s.page);
    await expect(s.page.getByTestId('item-row')).toHaveCount(4);

    // An import holds the line: the backup asked for meanwhile waits, then holds what the import brought in.
    await importPause(s.app, 'afterStage');
    await importFiles(s, pdfs.slice(4, 6));
    await expect(importing).toHaveAttribute('data-state', 'running');
    await stubFolderPicker(s.app, parent);
    await runMenuCommand(s.app, 'file.backup');
    const waiting = s.page.getByTestId('backup-progress');
    await expect(waiting).toHaveAttribute('data-state', 'waiting-job');
    await expect(waiting).toContainText('앞의 작업을 기다리는 중');
    await expect(waiting).toContainText('가져오기가 끝나면 백업을 시작합니다.');
    await expect(waiting.getByRole('progressbar')).toHaveCount(0);
    expect(await toastOrder(s.page)).toEqual(['import-progress', 'backup-progress']);
    sheet = await expectWindow(s.app, 'sheet', () => importResume(s.app));
    await expect(sheet.getByTestId('backup-items')).toHaveText('6개 · 컬렉션⁠·태그 포함');
    await closeSheet(sheet, 'Escape');
    await waitImportIdle(s.page);
  } finally {
    await s.app.close();
  }
});

test('quitting during a backup asks with its own words; 취소 keeps it going, 끝내기 stops it and leaves no folder (spec 3.6, P-19)', async ({}, testInfo) => {
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  let quit = false;
  try {
    await importPaths(s.page, distinctPdfs(testInfo.outputPath('src'), 2));
    await backupPause(s.app);
    await stubFolderPicker(s.app, parent);
    await runMenuCommand(s.app, 'file.backup');
    await expect.poll(() => backupWaiting(s.app)).not.toBeNull();

    await stubConfirm(s.app, 'cancel');
    await s.app.evaluate(({ app }) => app.quit());
    await expect.poll(() => confirmCalls(s.app)).toEqual([
      { type: 'warning', message: '백업을 만드는 중입니다', detail: '끝내면 만들던 백업은 남지 않습니다.', buttons: ['끝내기', '취소'], defaultId: 0, cancelId: 1 },
    ]);
    expect(await backupWaiting(s.app)).not.toBeNull(); // 취소: it goes on

    await stubConfirm(s.app, 'confirm');
    const exited = new Promise((resolve) => s.app.process().once('exit', resolve));
    await s.app.evaluate(({ app }) => app.quit());
    await expect.poll(async () => (await confirmCalls(s.app)).length).toBe(1);
    await backupResume(s.app).catch(() => {}); // let go, the copy meets the stop at its read-back; then the app quits
    await exited;
    quit = true;
    expect(fs.readdirSync(parent)).toEqual([]);
  } finally {
    if (!quit) await s.app.close().catch(() => {});
  }
});

test('a question with its frame: the backup counts the picture, and the restored library holds it (spec 13, AC15)', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(lib, testInfo.outputPath('userdata'));
  let userMessageId = '';
  let restored = '';
  try {
    const [video] = await importPaths(s.page, [path.join(FIXTURES, 'lecture-60s.mp4')]);
    const attached = await s.page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: video!.id, paths: [path.join(FIXTURES, 'lecture-60s.ko.srt')] });
    if (!attached.ok) throw new Error(attached.code);
    await consentAndChoose(s.page, 'fake');
    const asked = await askViaApi(s.page, {
      itemId: video!.id, conversationId: null, text: '이 화면은 무엇인가요?', 
      reader: timeReader({ timeMs: 12_000, durationMs: 60_000, trackId: attached.data.added[0]!.assetId }),
      passages: [{ kind: 'frame', itemId: video!.id, atMs: 12_000, decodedWidth: 1280, decodedHeight: 720, image: { width: 1280, height: 720, data: jpegOf(1280, 720) } }],
    });
    if ('busyWith' in asked) throw new Error('the question waited for another answer');
    expect(await turnEnded(s.page, asked.conversationId, asked.tutorMessageId)).toMatchObject({ status: 'complete' });
    userMessageId = asked.userMessageId;
    expect(await messageImage(s.app, userMessageId)).toMatchObject({ width: 1280, height: 720 });

    await stubFolderPicker(s.app, parent);
    await closeSheet(await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup')), 'Enter');
    const [name] = fs.readdirSync(parent).filter((n) => n.startsWith('Learn 백업'));
    const backup = path.join(parent, name!);
    expect(readManifest(backup).counts).toMatchObject({ conversations: 1, messageImages: 1 });

    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.restore');
    await stubShell(s.app);
    await stubFolderPicks(s.app, [backup, path.dirname(lib)]);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
    await expect(sheet.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
    restored = path.join(path.dirname(lib), fs.readdirSync(path.dirname(lib)).find((n) => n.startsWith('Learn 복원'))!);
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
  const second = await launch(restored, testInfo.outputPath('userdata-2'));
  try {
    expect(await messageImage(second.app, userMessageId)).toMatchObject({ width: 1280, height: 720 });
  } finally {
    await second.app.close();
  }
});

test('a session of three materials and a document with its paragraphs: the backup counts the material rows and the paragraphs, and the restored library holds both (spec 13, AC15)', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(lib, testInfo.outputPath('userdata'));
  let conversationId = '';
  let sha = '';
  let restored = '';
  try {
    // The one document is the only file with paragraphs: its four pages hold 5 + 3 + 2 + 2 of them.
    const [doc, video, audio] = await importPaths(s.page, [path.join(FIXTURES, 'paragraphs.pdf'), path.join(FIXTURES, 'lecture-60s.mp4'), path.join(FIXTURES, 'lecture-60s.mp3')]);
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    sha = await shaOf(s.page, doc!.id);
    expect(await Promise.all([0, 1, 2, 3].map(async (n) => (await paragraphs(s.app, sha, n)).length))).toEqual([5, 3, 2, 2]);
    await consentAndChoose(s.page, 'fake');
    const asked = await settled(s.page, await askViaApi(s.page, {
      itemId: doc!.id, conversationId: null, text: '세 자료를 함께 볼게요.', materials: [video!.id, audio!.id],
      reader: { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 },
    }));
    conversationId = asked.conversationId;
    expect((await sessionMaterials(s.app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);

    await stubFolderPicker(s.app, parent);
    await closeSheet(await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup')), 'Enter');
    const [name] = fs.readdirSync(parent).filter((n) => n.startsWith('Learn 백업'));
    const backup = path.join(parent, name!);
    expect(readManifest(backup).counts).toMatchObject({ conversations: 1, conversationMaterials: 3, paragraphs: 12 });

    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.restore');
    await stubShell(s.app);
    await stubFolderPicks(s.app, [backup, path.dirname(lib)]);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
    await expect(sheet.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
    restored = path.join(path.dirname(lib), fs.readdirSync(path.dirname(lib)).find((n) => n.startsWith('Learn 복원'))!);
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
  const second = await launch(restored, testInfo.outputPath('userdata-2'));
  try {
    expect((await sessionMaterials(second.app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);
    expect((await paragraphs(second.app, sha, 0)).length).toBe(5);
  } finally {
    await second.app.close();
  }
});

test('annotations: the backup counts the notes, their pictures, the cards and the proposals, and the restored library holds the same (spec 13, AC15, M9a)', async ({}, testInfo) => {
  const lib = testInfo.outputPath('library');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(lib, testInfo.outputPath('userdata'));
  let restored = '';
  let before: Awaited<ReturnType<typeof annotationSnapshot>> = [];
  let pdfId = '';
  let videoId = '';
  let frameId = '';
  let frameSha = '';
  try {
    const [pdf, video] = await importPaths(s.page, [path.join(FIXTURES, 'korean.pdf'), path.join(FIXTURES, 'lecture-60s.mp4')]);
    pdfId = pdf!.id;
    videoId = video!.id;
    await seedAnnotations(s.app, pdfId, { highlights: 3, notes: 2, ink: { strokes: 2, points: 20 }, pages: 3 });
    await seedAnnotations(s.app, videoId, { memos: 2, durationMs: 60_000 });
    frameId = randomUUID();
    const jpeg = fs.readFileSync(path.join(FIXTURES, 'frame-1280x720.jpg'));
    frameSha = createHash('sha256').update(jpeg).digest('hex');
    expect(await applyOps(s.page, videoId, [{
      op: 'create',
      annotation: {
        id: frameId, type: 'frame', color: 1, anchor: { kind: 'video', revisionId: video!.revisionId, startMs: 12_000, endMs: 12_000, frame: { atMs: 12_000, width: 1920, height: 1080 } },
        body: { text: '화면', strokes: [{ color: 1, size: 2, points: [0.2, 0.3, 0.5, 0.6, 0.8, 0.35] }] }, image: { width: 1280, height: 720, data: jpeg.toString('base64') },
      },
    }])).toMatchObject({ ok: true });
    before = [...(await annotationSnapshot(s.app, pdfId)), ...(await annotationSnapshot(s.app, videoId))];
    expect(before, '3 highlights, 2 notes, 2 strokes, 2 memos and the frame card').toHaveLength(10);

    await stubFolderPicker(s.app, parent);
    await closeSheet(await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup')), 'Enter');
    const [name] = fs.readdirSync(parent).filter((n) => n.startsWith('Learn 백업'));
    const backup = path.join(parent, name!);
    const counts = readManifest(backup).counts;
    expect(counts).toMatchObject({ annotations: 10, annotationImages: 1, cards: 0, messageProposals: 0 });
    for (const k of ['annotations', 'annotationImages', 'cards', 'messageProposals']) expect(counts, `${k} is a field of the manifest even when it is 0`).toHaveProperty(k);

    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.restore');
    await stubShell(s.app);
    await stubFolderPicks(s.app, [backup, path.dirname(lib)]);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
    await expect(sheet.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
    await expect(sheet.getByTestId('restore-issues'), 'the restored counts are the manifest\'s').toHaveCount(0);
    restored = path.join(path.dirname(lib), fs.readdirSync(path.dirname(lib)).find((n) => n.startsWith('Learn 복원'))!);
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
  const second = await launch(restored, testInfo.outputPath('userdata-2'));
  try {
    const after = [...(await annotationSnapshot(second.app, pdfId)), ...(await annotationSnapshot(second.app, videoId))];
    expect(after, 'the same notes, versions and bodies').toEqual(before);
    expect(await annotationImage(second.app, frameId)).toMatchObject({ sha256: frameSha, width: 1280, height: 720 });
  } finally {
    await second.app.close();
  }
});

test('M9b: accepted proposals in a backup', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const lib = testInfo.outputPath('library');
  const parent = folderFor(testInfo.outputPath('backups'));
  const s = await launch(lib, testInfo.outputPath('userdata'));
  let restored = '';
  let doc = { id: '', title: '' };
  let asked = { conversationId: '', tutorMessageId: '' };
  let noteId = '';
  let cardId = '';
  try {
    const [imported] = await importPaths(s.page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    doc = { id: imported!.id, title: imported!.title };
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    await shaOf(s.page, doc.id);
    await consentAndChoose(s.page, 'fake');
    await tutorFakeScript(s.app, 'propose');
    asked = await settled(s.page, await askViaApi(s.page, { itemId: doc.id, conversationId: null, text: '이 쪽을 노트와 확인 문제로 정리해 주세요.', reader: { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 } }));
    // The note and the check question accepted: a note, a card, and the two proposals that made them.
    const [note, card] = [await decideViaApi(s.page, { messageId: asked.tutorMessageId, ordinal: 0, action: 'accept' }), await decideViaApi(s.page, { messageId: asked.tutorMessageId, ordinal: 1, action: 'accept' })];
    if (!note.ok || !card.ok) throw new Error('accepting a proposal failed');
    noteId = note.data.result!.id;
    cardId = card.data.result!.id;

    await stubFolderPicker(s.app, parent);
    await closeSheet(await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup')), 'Enter');
    const [name] = fs.readdirSync(parent).filter((n) => n.startsWith('Learn 백업'));
    const backup = path.join(parent, name!);
    expect(readManifest(backup).counts).toMatchObject({ annotations: 1, cards: 1, messageProposals: 2 });

    // Restored into an empty folder: the restore's own count check finds the manifest's numbers.
    await expect.poll(() => enabledMenuCommands(s.app)).toContain('file.restore');
    await stubShell(s.app);
    await stubFolderPicks(s.app, [backup, path.dirname(lib)]);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
    await expect(sheet.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
    await expect(sheet.getByTestId('restore-issues'), 'the restored counts are the manifest\'s').toHaveCount(0);
    restored = path.join(path.dirname(lib), fs.readdirSync(path.dirname(lib)).find((n) => n.startsWith('Learn 복원'))!);
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
  const second = await launch(restored, testInfo.outputPath('userdata-2'));
  try {
    // The same rows: the note and the card, each from its answer, and the proposals still pointing at what accepting made.
    expect((await annotationRows(second.app, doc.id)).map((r) => [r.id, r.type, r.originMessageId, r.deletedAt])).toEqual([[noteId, 'note', asked.tutorMessageId, null]]);
    expect((await cardRows(second.app, doc.id)).map((c) => [c.id, c.originMessageId, c.deletedAt])).toEqual([[cardId, asked.tutorMessageId, null]]);
    expect((await proposalRows(second.app, asked.tutorMessageId)).map((r) => [r.state, r.annotationId, r.cardId])).toEqual([['accepted', noteId, null], ['accepted', null, cardId]]);
    // The restored session on screen (the tab put on it as a reload keeps it): its two proposals stand as accepted lines.
    await consentAndChoose(second.page, 'fake');
    await (await mainWindow(second.app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await second.page.evaluate(([k, v]) => sessionStorage.setItem(k!, v!), [`learn.tutor.session.${doc.id}`, asked.conversationId] as const);
    await openItem(second.page, doc.title);
    await runMenuCommand(second.app, 'view.inspectorTutor');
    const lines = second.page.getByTestId('tutor-answer').getByTestId('proposal-line');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveAttribute('data-line', 'accepted');
    await expect(lines.nth(0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
    await expect(lines.nth(1)).toHaveAttribute('data-line', 'accepted');
    await expect(lines.nth(1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
  } finally {
    await second.app.close();
  }
});
