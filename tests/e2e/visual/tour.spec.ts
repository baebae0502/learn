// Visual tour: Linux baseline screenshots of every shell state, light and dark (quality spec M3).
// Baselines: tests/e2e/visual/tour.spec.ts-snapshots/*-linux.png. Update with the 1x run (README "시각 투어 기준 PNG"):
//   pnpm e2e:xvfb tests/e2e/visual/tour.spec.ts --update-snapshots=all, then restore any jitter-only rewrite.
// @2x captures for the design critic, without updating (the baselines stay as committed):
//   LEARN_TOUR_2X=1 pnpm e2e:xvfb tests/e2e/visual/tour.spec.ts → test-results/tour/
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { LearnPdfProbe } from '../../../apps/desktop/src/renderer/src/viewers/pdf/anchorProbe';
import {
  FIXTURES, addToCollection, assignTag, displayRoom, backupPause, backupResume, backupWaiting, clickToCloseSheet, closeSheet, createCollection, createTag, distinctPdfs, drag, dropSource, expectWindow, holdCopies, holdJob, imageState, importFiles as importFilesNow, importPause, importPaths as importNow, importResume, importWaiting, mainWindow, menuItemEnabled, openItem, releaseCopies, releaseJob, requestLibraryCheck, rowAt, recordedPopups, restorePause, restoreResume, restoreWaiting, rowByTitle, runMenuCommand, seedLibrary, selectInPage, translationFake, seedMetadata, selectRows,
  makeTags, setTagColor, specialRow, stubContextMenu, stubFolderPicker, stubFolderPicks, stubSaveDialog, tagChip, textExtraction, trashItems, treeRow, waitForSheet, waitImportIdle, type Session,
  backFromReader, runMenuAccelerator, seedSessions, stageState, tutorFakeScript, tutorKillAgent, tutorNetwork, tutorProcesses, libraryTab, readerTab, replacePageText, videoReady,
} from '../helpers';
import { expectNoSeriousA11y } from '../a11y';
import { READER_100, askViaApi, attachPassage, consentAndChoose, holdAnswerAtText, holdAtTool, installFakeAgents, nextFakeScript, shaOf, turnEnded } from '../tutor-helpers';
import { M9A_GROUPS, setTheme as setSceneTheme, strayFocus } from '../m9a-scenes';
import { M9B_TOUR_GROUPS } from '../m9b-scenes';
import { atMaterials, askInComposer, chipOf, clearComposer, composer, cursorTo, hoverTip, mchips, optionOf, options, picker, sessionWithLecture, typeInComposer } from '../tutor-scene';
import { THEMES, TOUR_AUDIO_BYTES, TOUR_VIDEO_BYTES, bodyIndexDone, closeReaderTabs, fixedSizeCopy, importStarting, launchTour, readEndedImports, setTheme, shoot } from './tour';

declare global {
  interface Window {
    /** The PDF reader's E2E probe (e2e=1 only): the tutor's scenes select a passage with it. */
    __learnPdf?: LearnPdfProbe;
  }
}

/** The scene's files imported and, for its PDFs, their body read: the item panel shows a done index (nothing said), as it is soon after an import. */
async function importPaths(page: Page, paths: string[], opts?: Parameters<typeof importNow>[2]): ReturnType<typeof importNow> {
  const items = await importNow(page, paths, opts);
  await bodyIndexDone(page);
  return items;
}

/** The menu's import (its sheet, toasts and holds are the scene's): the first picture after its run has ended reads its PDFs first (shoot). */
async function importFiles(s: Session, paths: string[], mode?: 'managed' | 'linked'): Promise<void> {
  await importStarting(s.page);
  await importFilesNow(s, paths, mode);
}

/** Real files dropped on the window, as from Finder: the first picture after the import has ended reads their PDFs first (shoot). */
async function dropFiles(page: Page, paths: string[]): Promise<void> {
  await importStarting(page);
  await dropSource(page, paths);
  for (const type of ['dragenter', 'dragover', 'drop'] as const) await drag(page, type, 'source');
}

test.skip(process.platform !== 'linux', 'Linux baselines only; macOS chrome is captured by tests/evidence/shell.evidence.ts');

test('component state board (gallery parts 1–2)', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      for (const part of [1, 2]) {
        await s.page.goto(`learn://app/index.html?window=gallery&part=${part}&platform=linux&det=1`);
        await s.page.getByTestId('gallery').waitFor();
        // The board fits the 1440 × 900 window: nothing at its bottom is cut off.
        expect(await s.page.getByTestId('gallery').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
        await shoot(s.page, `gallery${part}-${theme}`);
      }
    }
  } finally {
    await s.app.close();
  }
});

/** The video fixtures at fixed sizes in `dir` (their table sizes read the same on every machine). */
const h264 = (dir: string) => fixedSizeCopy(path.join(FIXTURES, 'sample-h264-aac.mp4'), dir, TOUR_VIDEO_BYTES.h264);
const library = (dir: string) => [
  path.join(FIXTURES, 'sample.pdf'),
  path.join(FIXTURES, '한글 경로 (테스트) #1.pdf'),
  h264(dir),
  fixedSizeCopy(path.join(FIXTURES, 'sample-mpeg4part2.mp4'), dir, TOUR_VIDEO_BYTES.mpeg4),
];

/** A file named `name` in `dir`: `src`'s bytes and a line of its own (new content every time, and for every `salt`), zero-extended to `bytes`. */
function sizedCopy(src: string, dir: string, name: string, bytes: number, salt = ''): string {
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, name);
  fs.writeFileSync(out, Buffer.concat([fs.readFileSync(src), Buffer.from(`\n% ${name}${salt}\n`)]));
  if (fs.statSync(out).size > bytes) throw new Error(`${name} outgrew its tour size (${bytes} B)`);
  fs.truncateSync(out, bytes);
  return out;
}

/** What changes between runs in the item panel: its dates, a fixture's SHA-256 (pdf-lib writes the date), an outside file's path. */
const panelMasks = (page: Page) => [
  page.locator('[data-testid="info-row"]:is([data-field="createdAt"], [data-field="updatedAt"]) dd'),
  page.getByTestId('sha-value'),
  page.locator('[data-testid="file-row"][data-field="location"] dd'),
];
/**
 * Under a palette the dates behind the scrim are hidden, not masked: a mask is painted over everything, so one on a date
 * the palette covers also covered the palette's corner and scroll bar (critique 5).
 */
const BEHIND_PALETTE = [
  '[data-testid="item-row"] [data-col="createdAt"]',
  '[data-testid="info-row"]:is([data-field="createdAt"], [data-field="updatedAt"]) dd',
  '[data-testid="sha-value"]',
  '[data-testid="file-row"][data-field="location"] dd',
]
  .map((sel) => `${sel} { visibility: hidden !important; }`)
  .join('\n');
/**
 * A masked date that sits in a line of text is as wide as the time it prints, so the words after it (and a centred line)
 * moved with the clock between runs. While the picture is taken these take a fixed box, wider than any time they show.
 */
const FIXED_DATE_BOXES = [
  '[data-testid="trash-note-when"] { display: inline-block; width: 104px; white-space: nowrap; overflow: hidden; vertical-align: bottom; }',
  '[data-testid="collection-empty-meta"] { display: inline-block; width: 220px; white-space: nowrap; overflow: hidden; vertical-align: bottom; }',
  // The backup and restore sheets' time under their title, and the settings window's last backup beside its button.
  '[data-testid="backup-when"], [data-testid="restore-when"] { width: 200px; white-space: nowrap; overflow: hidden; }',
  '[data-testid="last-backup-date"] { display: inline-block; width: 160px; white-space: nowrap; overflow: hidden; vertical-align: bottom; }',
].join('\n');
/** One item in the panel as it stays: its kind line (the page count or length is read from the file, later) and its sections. */
async function panelSettled(page: Page, kind: string | RegExp): Promise<void> {
  await expect(page.getByTestId('inspector-kind')).toHaveText(kind);
  await expect(page.getByTestId('info-section')).toBeVisible();
}

test('library: empty, list, collapsed sidebar, failure toasts', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `empty-${theme}`);
    }
    const LIBRARY = library(testInfo.outputPath('videos'));
    await importPaths(s.page, LIBRARY);
    // A linked file that went missing: the row shows the link mark and the 파일 없음 flag.
    const gone = testInfo.outputPath('gone.pdf');
    fs.copyFileSync(LIBRARY[0]!, gone);
    await importPaths(s.page, [gone], { mode: 'linked', allowDuplicate: true });
    fs.rmSync(gone);
    await s.page.evaluate(async () => {
      const list = await window.learn.library.list();
      if (list.ok) for (const i of list.data) await window.learn.library.get({ itemId: i.id });
    });
    await expect(s.page.getByTestId('missing-flag')).toHaveCount(1);
    await rowAt(s.page, 0).click(); // library.html: the first row selected while the table has the focus
    await expect(rowAt(s.page, 0)).toHaveAttribute('aria-selected', 'true');
    await panelSettled(s.page, 'PDF'); // a missing original is not read
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `library-${theme}`, { mask: dates() });
      await runMenuCommand(s.app, 'view.toggleSidebar');
      await shoot(s.page, `library-collapsed-${theme}`, { mask: dates() });
      await runMenuCommand(s.app, 'view.toggleSidebar');
    }
    await setTheme(s.page, 'light');
    // A duplicate opens the duplicate sheet (shot in its own test below): close it, which skips.
    const dup = await expectWindow(s.app, 'sheet', () => importFiles(s, [path.join(FIXTURES, 'sample.pdf')]));
    await closeSheet(dup, 'Escape');
    await waitImportIdle(s.page);
    const txt = testInfo.outputPath('notes.txt');
    fs.writeFileSync(txt, 'x');
    await importFiles(s, [txt]);
    await expect(s.page.getByTestId('import-failures')).toBeVisible();
    await shoot(s.page, 'toast-failure-light', { mask: dates() });
    // Several files with one cause: three one-line rows (a long name is cut, its cause stays), "외 2개", the advice once.
    await s.page.getByTestId('import-failures').getByTestId('toast-close').click();
    await expect(s.page.getByTestId('import-failures')).toHaveCount(0);
    await setTheme(s.page, 'dark');
    const names = ['세포 신호 전달 강의 녹음 메모 — 3주차 정리본 (최종).txt', 'notes.txt', 'slides.key', 'draft.docx', 'archive.zip'];
    const files = names.map((n) => {
      const f = testInfo.outputPath(n);
      fs.writeFileSync(f, 'x');
      return f;
    });
    await importFiles(s, files);
    await expect(s.page.getByTestId('import-failures').locator('.t-line')).toHaveCount(4);
    // The long name is what gets cut; its cause stays whole.
    const long = s.page.getByTestId('import-failures').locator('.t-line').first();
    expect(await long.locator('.t-name').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    expect(await long.locator('.t-cause').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await shoot(s.page, 'toast-failure-multi-dark', { mask: dates() });
  } finally {
    await s.app.close();
  }
});

test('quick search: 초성 results with the count and the title mark, and no results', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-col="createdAt"]')];
  const field = s.page.getByTestId('search-field').locator('input');
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    await seedMetadata(s.page, items[0]!.id, { creators: [{ name: '김철수', role: 'author' }], date: '2024' }, '세포 신호 전달 개요');
    await expect(rowByTitle(s.page, '세포 신호 전달 개요')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      // ⌘F, then 초성: the focused field with its value, "1개 / 4개", 신호 marked in the one row.
      // The menu command reaches the renderer asynchronously: wait for the focus before typing, and set the value the
      // same way in both themes, so no key is lost to the focus's select().
      await runMenuCommand(s.app, 'library.find');
      await expect(field).toBeFocused();
      await field.fill('ㅅㅎ');
      await expect(field).toHaveValue('ㅅㅎ');
      await expect(s.page.getByTestId('toolbar-count')).toHaveText('1개 / 4개');
      await shoot(s.page, `search-${theme}`, { mask: dates() });
      await field.fill('효소 억제제');
      await expect(s.page.getByTestId('search-empty')).toBeVisible();
      await shoot(s.page, `search-none-${theme}`, { mask: dates() });
      await field.fill('');
      await expect(s.page.getByTestId('item-row')).toHaveCount(4);
    }
  } finally {
    await s.app.close();
  }
});

test('quick search in a collection: no results names the view and offers the whole library (library.html ?state=noresults)', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-col="createdAt"]')];
  const field = s.page.getByTestId('search-field').locator('input');
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    await seedMetadata(s.page, items[0]!.id, { creators: [{ name: '김철수', role: 'author' }], date: '2024' }, '세포 신호 전달 개요');
    const bio = await createCollection(s.page, '분자생물학');
    await addToCollection(s.page, bio, [items[0]!.id]);
    await s.page.getByTestId(`nav-collection-${bio}`).click();
    await expect(s.page.getByTestId('toolbar-title')).toHaveText('분자생물학');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await runMenuCommand(s.app, 'library.find');
      await expect(field).toBeFocused();
      await field.fill('효소 억제제');
      await expect(s.page.getByTestId('search-empty-everywhere')).toBeVisible();
      await shoot(s.page, `search-none-collection-${theme}`, { mask: dates() });
      await field.fill('');
      await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    }
  } finally {
    await s.app.close();
  }
});

test('keyboard focus: sidebar row and table row cursor', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf'), h264(testInfo.outputPath('videos'))]);
    await setTheme(s.page, 'light');
    await s.page.keyboard.press('F6');
    await shoot(s.page, 'focus-sidebar-light', { mask: [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')] });
    await s.page.keyboard.press('F6');
    await panelSettled(s.page, / · /);
    await shoot(s.page, 'focus-row-light', { mask: [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)] });
  } finally {
    await s.app.close();
  }
});

test('item panel: nothing selected, one item, several, a missing original, folded, loading', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  // The table's dates in its rows only (the header keeps its sort arrow), and what moves in the panel (panelMasks).
  const masks = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const LIBRARY = library(testInfo.outputPath('videos'));
    const [sample] = await importPaths(s.page, LIBRARY);
    await seedMetadata(s.page, sample!.id, {
      creators: [{ name: '한서진', role: 'author' }, { name: '윤재하', role: 'author' }, { name: '배유나', role: 'editor' }],
      date: '2024-03-15', publisher: '학습출판', language: '한국어', url: 'https://example.org/molbio/6',
      abstract: ['세포가 바깥 신호를 받아들이는 과정을 수용체, G 단백질, 2차 전령의 순서로 정리한다.', '각 단계에서 신호가 어떻게 증폭되는지 그림 6-4와 함께 설명한다.', '신호를 끄는 장치와 그 속도가 반응의 크기를 정한다는 점을 다룬다.', '마지막 절은 수용체 타이로신 인산화효소를 소개한다.', '연습 문제는 66쪽에 있다.'].join('\n'),
      extra: '시험 범위: 6장 전체',
    });
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await expect(s.page.getByTestId('inspector-none')).toBeVisible(); // imported from the page: no focus entered the table
      await shoot(s.page, `inspector-none-${theme}`, { mask: masks() });
    }
    await selectRows(s.page, ['sample']);
    await expect(s.page.getByTestId('inspector-kind')).toHaveText('PDF · 3쪽');
    await expect(s.page.getByTestId('info-row')).toHaveCount(9);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `inspector-item-${theme}`, { mask: masks() });
    }
    await selectRows(s.page, ['sample', '한글 경로 (테스트) #1', 'sample-h264-aac'], { modifier: 'Meta' });
    await expect(s.page.getByTestId('multi-row')).toHaveCount(3);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `inspector-multi-${theme}`, { mask: masks() });
    }
    await setTheme(s.page, 'light');
    // A linked original that went missing: 다시 연결… leads.
    const gone = testInfo.outputPath('gone.pdf');
    fs.copyFileSync(LIBRARY[0]!, gone);
    await importPaths(s.page, [gone], { mode: 'linked', allowDuplicate: true });
    fs.rmSync(gone);
    await s.page.evaluate(async () => {
      const list = await window.learn.library.list();
      if (list.ok) for (const i of list.data) await window.learn.library.get({ itemId: i.id });
    });
    await selectRows(s.page, ['gone']);
    await expect(s.page.getByTestId('inspector-relink')).toBeVisible();
    await panelSettled(s.page, 'PDF'); // a missing file is not read; its outside path is masked
    await shoot(s.page, 'inspector-missing-light', { mask: masks() });
    // Folded by the user: the toolbar toggle off.
    await runMenuCommand(s.app, 'view.toggleInspector');
    await expect(s.page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    await shoot(s.page, 'inspector-hidden-light', { mask: masks() });
    await runMenuCommand(s.app, 'view.toggleInspector');
    // Loading past 300 ms (design-spec 6): the item's detail never answers. Last: the handler stays replaced.
    await s.app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('library:detail');
      ipcMain.handle('library:detail', () => new Promise(() => {}));
    });
    await selectRows(s.page, ['sample-mpeg4part2']);
    await expect(s.page.getByTestId('inspector-loading')).toBeVisible();
    await shoot(s.page, 'inspector-loading-light', { mask: masks() });
  } finally {
    await s.app.close();
  }
});

test('toasts: 내보내는 중… while a copy runs, then 사본을 저장했습니다 with 폴더에서 보기', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  // The table's date cells only, and what moves in the item panel.
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf'), h264(testInfo.outputPath('videos'))]);
    await setTheme(s.page, 'light');
    const out = testInfo.outputPath('exports');
    fs.mkdirSync(out, { recursive: true });
    await stubSaveDialog(s.app, path.join(out, 'sample.pdf'));
    await holdCopies(s.app);
    await stubContextMenu(s.app, '사본 내보내기…');
    await rowByTitle(s.page, 'sample').click({ button: 'right' }); // selects it first (spec 3.3), then the item menu
    await expect(s.page.getByTestId('file-busy')).toBeVisible();
    await panelSettled(s.page, 'PDF · 3쪽'); // the panel reads the page count from the file, not through a copy
    await shoot(s.page, 'toast-busy-light', { mask: dates() });
    await releaseCopies(s.app);
    // Shot at once: a success toast closes 5 s after it first paints.
    await expect(s.page.getByTestId('export-done')).toBeVisible();
    await shoot(s.page, 'toast-export-light', { mask: dates() });
  } finally {
    await s.app.close();
  }
});

test('정보 편집: the form in place, its end, and a marked field with the unsaved line', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  // What moves in the panel (the SHA-256 shows under the form) and the table's dates in its rows only.
  const masks = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const [sample] = await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf'), path.join(FIXTURES, '한글 경로 (테스트) #1.pdf')]);
    await seedMetadata(s.page, sample!.id, {
      creators: [{ name: '한서진', role: 'author' }, { name: '배유나', role: 'editor' }],
      date: '2024-03-15', publisher: '학습출판', language: '한국어', url: 'https://example.org/molbio/6',
      abstract: '세포가 바깥 신호를 받아들이는 과정을 수용체, G 단백질, 2차 전령의 순서로 정리한다.',
    });
    await selectRows(s.page, ['sample']);
    await panelSettled(s.page, 'PDF · 3쪽');
    await s.page.getByTestId('info-edit').click();
    await expect(s.page.getByTestId('info-editor')).toBeVisible();
    await expect(s.page.locator('[data-testid="editor-field"][data-field="title"] input')).toBeFocused();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `inspector-edit-${theme}`, { mask: masks() }); // the title field focused (its halo)
    }
    await setTheme(s.page, 'light');
    await s.page.locator('.inspector-scroll').evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await shoot(s.page, 'inspector-edit-end-light', { mask: masks() }); // 메모, 취소 · 저장
    await s.page.locator('[data-testid="editor-field"][data-field="date"] input').fill('2024-13');
    await expect(s.page.locator('[data-testid="editor-field"][data-field="date"] input')).toHaveValue('2024-13');
    await selectRows(s.page, ['한글 경로 (테스트) #1']); // refused: the selection comes back to sample
    await expect(s.page.getByTestId('editor-unsaved')).toBeVisible();
    await s.page.locator('.inspector-scroll').evaluate((e) => e.scrollTo(0, 0));
    await shoot(s.page, 'inspector-edit-invalid-light', { mask: masks() });
    await s.page.getByTestId('editor-discard').click(); // nothing left to hold the window when the app closes
  } finally {
    await s.app.close();
  }
});

test('sheets: duplicate and shortcuts', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const dup = await expectWindow(s.app, 'sheet', () => importFiles(s, [path.join(FIXTURES, 'sample.pdf')]));
      await shoot(dup, `sheet-duplicate-${theme}`, { mask: [dup.getByTestId('dup-card').locator('.t-footnote')] });
      await closeSheet(dup, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
      const keys = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
      await shoot(keys, `sheet-shortcuts-${theme}`);
      await closeSheet(keys, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    }
  } finally {
    await s.app.close();
  }
});

const fileSha = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const managedCopy = (lib: string, file: string) => {
  const sha = fileSha(file);
  return path.join(lib, 'assets', sha.slice(0, 2), sha);
};

test('library check sheet: automatic, every row, a row fixed (M6 spec 7.2, P-26)', async ({}, testInfo) => {
  const dir = testInfo.outputPath();
  const lib = path.join(dir, 'library');
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  const linkedSrc = path.join(outside, 'Calcium Signaling Revisited.pdf');
  fs.writeFileSync(linkedSrc, Buffer.concat([fs.readFileSync(path.join(FIXTURES, 'sample.pdf')), Buffer.from('\n% linked\n')]));
  const files = library(dir);
  // Two more documents whose copies go missing with the others: four in all, so the row names two and says 외 2개.
  const extras = ['Extra A', 'Extra B'].map((n) => sizedCopy(path.join(FIXTURES, 'sample.pdf'), path.join(dir, 'extra'), `${n}.pdf`, 60_000));
  let s = await launchTour(dir);
  await importPaths(s.page, files);
  await importPaths(s.page, extras);
  await importPaths(s.page, [linkedSrc], { mode: 'linked' });
  await s.app.close();
  // Left while the app was closed (the mockup's automatic scene): two stopped imports, a damaged copy set aside, the
  // linked original moved away.
  for (const n of ['11111111-1111-4111-8111-111111111111.part', '22222222-2222-4222-8222-222222222222.part']) fs.writeFileSync(path.join(lib, 'staging', n), Buffer.alloc(2_060_000, 1));
  fs.writeFileSync(path.join(lib, 'staging', `corrupt-${fileSha(files[0]!)}-44444444-4444-4444-8444-444444444444`), Buffer.alloc(4_200_000, 2));
  fs.renameSync(linkedSrc, path.join(outside, 'moved.pdf'));
  s = await launchTour(dir);
  const masks = (sheet: Page) => [sheet.locator('.ce-path')]; // the original's folder is the test's own
  try {
    // The sheet that opened by itself was measured before the tour sized the window: closed, and asked for again.
    await closeSheet(await waitForSheet(s.app), 'Escape');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const sheet = await expectWindow(s.app, 'sheet', () => requestLibraryCheck(s.app));
      await shoot(sheet, `check-auto-${theme}`, { mask: masks(sheet) });
      await closeSheet(sheet, 'Escape');
    }
    // Every row (recovery-full): an unused copy, an orphan edited copy, two managed copies gone.
    fs.mkdirSync(path.join(lib, 'assets', 'cc'), { recursive: true });
    fs.writeFileSync(path.join(lib, 'assets', 'cc', 'c'.repeat(64)), Buffer.alloc(96_000, 3));
    const edit = path.join(lib, 'derived', 'open', '0a1b2c3d-4e5f-4061-8172-8394a5b6c7d8', '단백질 접힘 정리 (수정본 2026-10-18 2210).pdf');
    fs.mkdirSync(path.dirname(edit), { recursive: true });
    fs.writeFileSync(edit, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3_091, 4)]));
    for (const f of [files[1]!, files[2]!, ...extras]) fs.rmSync(managedCopy(lib, f));
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const sheet = await expectWindow(s.app, 'sheet', () => requestLibraryCheck(s.app));
      // The sheet is at its cap on Linux: the list scrolls inside its card under the head and over the foot, 외 2개 in the row.
      await expect(sheet.getByTestId('check-more')).toHaveText('외 2개');
      await expect.poll(() => sheet.getByTestId('check-scroll').evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
      await shoot(sheet, `check-full-${theme}`, { mask: masks(sheet) });
      // The one action that cannot be undone asks in its row (Q-8h), right after 지우기…; esc keeps the copies.
      await sheet.getByTestId('check-askClean').click();
      await expect(sheet.getByTestId('check-confirm')).toBeVisible();
      await shoot(sheet, `check-confirm-${theme}`, { mask: masks(sheet) });
      await sheet.keyboard.press('Escape');
      await expect(sheet.getByTestId('check-confirm')).toHaveCount(0);
      await closeSheet(sheet, 'Escape');
    }
    // 파일 › 라이브러리 점검… with something to do (Q-8i): the rows to act on, and no sentence at the foot.
    await setTheme(s.page, 'light');
    await expect.poll(() => menuItemEnabled(s.app, 'file.checkLibrary')).toBe(true);
    const manual = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.checkLibrary'));
    await expect(manual.getByTestId('check-cleanStaging')).toBeVisible();
    await expect(manual.getByTestId('check-hint')).toHaveCount(0);
    await shoot(manual, 'check-manual-light', { mask: masks(manual) });
    await closeSheet(manual, 'Escape');
    // A row fixed in place: 임시 파일 정리, both themes on the one sheet.
    const sheet = await expectWindow(s.app, 'sheet', () => requestLibraryCheck(s.app));
    await sheet.getByTestId('check-cleanStaging').click();
    await expect(sheet.locator('[data-testid="check-row"][data-kind="staging"]')).toHaveAttribute('data-state', 'done');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      // The open sheet follows the native theme on its own: wait for it before the shot.
      await expect.poll(() => sheet.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
      await shoot(sheet, `check-fixed-${theme}`, { mask: masks(sheet) });
    }
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
});

test('library check sheet: nothing wrong (파일 › 라이브러리 점검…, recovery-ok)', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    await importPaths(s.page, library(testInfo.outputPath()));
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await expect.poll(() => menuItemEnabled(s.app, 'file.checkLibrary')).toBe(true);
      const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.checkLibrary'));
      await shoot(sheet, `check-ok-${theme}`);
      await closeSheet(sheet, 'Enter');
    }
  } finally {
    await s.app.close();
  }
});

// M6 (spec 3.4): the duplicate question with its box for the rest, ticked as it opens; the existing station above is the
// single duplicate, which has no box.
test('sheets: duplicate with the box for the remaining duplicates', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    const dir = testInfo.outputPath('again');
    const twice = ['molbio_ch06_signaling.pdf', 'molbio_ch07_receptors.pdf', 'molbio_ch08_kinases.pdf'].map((n) => sizedCopy(path.join(FIXTURES, 'sample.pdf'), dir, n, 1_000_000));
    await importPaths(s.page, twice);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, twice));
      await expect(sheet.getByRole('checkbox', { name: '남은 중복 파일 2개에도 같은 선택 적용' })).toBeChecked();
      await shoot(sheet, `sheet-duplicate-rest-${theme}`, { mask: [sheet.getByTestId('dup-card').locator('.t-footnote')] });
      if (theme === 'light') {
        // Tab from 건너뛰기 round to the box: its ring is the keyboard's.
        for (let i = 0; i < 6 && !(await sheet.locator('label.checkbox[data-focus-visible]').count()); i++) await sheet.keyboard.press('Tab');
        await expect(sheet.locator('label.checkbox[data-focus-visible]')).toHaveCount(1);
        await shoot(sheet, 'sheet-duplicate-rest-focus-light', { mask: [sheet.getByTestId('dup-card').locator('.t-footnote')], keepPointer: true });
      }
      await closeSheet(sheet, 'Escape'); // 건너뛰기 for all three: the box was ticked
      await waitImportIdle(s.page);
    }
  } finally {
    await s.app.close();
  }
});

test('selection commands: the palette with one selected row lists 폴더에서 보기 and 기본 앱으로 열기', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    await setTheme(s.page, 'light');
    await rowByTitle(s.page, 'sample').click();
    await panelSettled(s.page, 'PDF · 3쪽');
    await expect.poll(() => menuItemEnabled(s.app, 'item.showInFolder')).toBe(true);
    await runMenuCommand(s.app, 'app.palette');
    await expect(s.page.locator('[data-testid="palette-item"][data-command-id="item.openExternally"]')).toBeVisible();
    await shoot(s.page, 'palette-selection-light', { style: BEHIND_PALETTE });
  } finally {
    await s.app.close();
  }
});

/** palette.html's items: 신호 in four titles, one of them a video; author and year on two (spec §4.4: 저자 · 연도, else the kind). */
async function paletteLibrary(s: Session, dir: string): Promise<string[]> {
  fs.mkdirSync(dir, { recursive: true });
  const pdf = (name: string) => {
    const p = path.join(dir, `${name}.pdf`);
    fs.writeFileSync(p, `%PDF-1.4\n% ${name}\n%%EOF\n`);
    return p;
  };
  const video = path.join(dir, 'c.mp4');
  fs.renameSync(h264(dir), video);
  // One import each, a few ms apart: the list (newest first) is d, c, b, a, and b and c, which match 신호 at the same
  // place, keep that order in the palette too (the newer first) — the shot is the same on every run.
  const imported: string[] = [];
  for (const p of [pdf('a'), pdf('b'), video, pdf('d')]) {
    imported.push(...(await importPaths(s.page, [p])).map((i) => i.id));
    await s.page.waitForTimeout(5);
  }
  await s.page.evaluate(async (ids) => {
    const set = (itemId: string, title: string, names: string[], date: string | null, role: 'author' | 'lecturer') =>
      window.learn.library.updateMetadata({ itemId, title, metadata: { creators: names.map((name) => ({ name, role })), ...(date ? { date } : {}) } });
    await set(ids[0]!, '세포 신호 그림 모음', [], null, 'author');
    await set(ids[1]!, '분자생물학 6장 · 신호 전달', ['김하늘'], '2024', 'author');
    await set(ids[2]!, '강의 04 · 세포 신호', ['박서준'], '2025', 'lecturer');
    await set(ids[3]!, '신호 증폭의 정량 모델', ['이도윤', '최민서'], '2023', 'author');
  }, imported);
  await expect(rowByTitle(s.page, '신호 증폭의 정량 모델')).toBeVisible();
  return imported;
}

test('palette: empty query, 자료 results (palette.html), commands only, no results, and the cursor row when the window is not key', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const input = s.page.getByTestId('palette-input');
  const cursor = s.page.locator('.palette [role="option"][data-focused]');
  try {
    const ids = await paletteLibrary(s, testInfo.outputPath('media'));
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await runMenuCommand(s.app, 'app.palette');
      // Every available command, the cursor on the first; nothing ran from the palette yet.
      await expect(cursor).toHaveAttribute('data-command-id', 'file.importManaged');
      await shoot(s.page, `palette-empty-${theme}`, { style: BEHIND_PALETTE });
      // palette.html: 자료 above 명령, the matched 신호 in each title, 저자 · 연도 on the right, 라이브러리에서 ‘신호’ 검색 last.
      await input.fill('신호');
      await expect(s.page.getByTestId('palette-result')).toHaveCount(4);
      await expect(cursor).toHaveAttribute('data-testid', 'palette-result');
      await expect(s.page.locator('.p-foot')).toContainText('ㅅㅎ → 신호');
      await shoot(s.page, `palette-items-${theme}`, { style: BEHIND_PALETTE });
      // Commands only, the search row under them (ㄱㅈㅇ: 파일 가져오기… alone, in no title) — M3's palette-{light,dark} state.
      await input.fill('ㄱㅈㅇ');
      await expect(cursor).toHaveAttribute('data-command-id', 'file.importManaged');
      await expect(s.page.getByTestId('palette-search-library')).toBeVisible();
      await shoot(s.page, `palette-${theme}`, { style: BEHIND_PALETTE });
      if (theme === 'light') {
        // ㄱ: several command rows (빠른 검색 by its 검색, 오른쪽 패널 by 가리기), the <mark> in accent text on the rows the cursor is not on.
        await input.fill('ㄱ');
        await expect(s.page.getByTestId('palette-item').nth(2)).toBeVisible();
        await expect(s.page.locator('[data-testid="palette-item"]:not([data-focused]) mark').first()).toBeVisible();
        await shoot(s.page, 'palette-multi-light', { style: BEHIND_PALETTE });
      }
      // palette.html ?state=none: the notice, then the search row under the cursor; the foot says ↩ 실행 · esc 닫기.
      await input.fill('효소 억제제');
      await expect(s.page.getByTestId('palette-empty')).toBeVisible();
      await expect(cursor).toHaveAttribute('data-testid', 'palette-search-library');
      await shoot(s.page, `palette-none-${theme}`, { style: BEHIND_PALETTE });
      await s.page.keyboard.press('Escape');
      await expect(s.page.getByTestId('palette')).toBeHidden();
    }
    // Another window takes the key: the palette stays, its cursor row (an item) is the neutral selection (design-spec 3.1).
    await setTheme(s.page, 'light');
    await runMenuCommand(s.app, 'app.palette');
    await input.fill('신호');
    await expect(cursor).toHaveAttribute('data-testid', 'palette-result');
    await s.app.evaluate(({ BrowserWindow }) => {
      const w = new BrowserWindow({ width: 300, height: 200, show: true });
      void w.loadURL('about:blank');
      w.focus();
      (globalThis as { __probeWindow?: unknown }).__probeWindow = w;
    });
    await expect(s.page.locator('html')).toHaveAttribute('data-window-inactive', '');
    await shoot(s.page, 'palette-inactive-light', { style: BEHIND_PALETTE });
    await s.app.evaluate(() => (globalThis as { __probeWindow?: { close(): void } }).__probeWindow?.close());
    await (await mainWindow(s.app)).evaluate((w) => w.focus());
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive', '');
    // A long author list is cut with an ellipsis inside 240 px and the title keeps its width (spec 10.5).
    await s.page.evaluate(
      (id) => window.learn.library.updateMetadata({ itemId: id, title: '신호 증폭의 정량 모델', metadata: { creators: ['김하늘', '박서준', '이도윤', '최민서', '정우진', '한지민', '오세훈', '윤아름'].map((name) => ({ name, role: 'author' as const })), date: '2023' } }),
      ids[3]!,
    );
    await input.fill('증폭');
    const longSub = s.page.getByTestId('palette-result').first().locator('.p-sub');
    await expect(longSub).toContainText('김하늘');
    await expect.poll(() => longSub.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await shoot(s.page, 'palette-long-light', { style: BEHIND_PALETTE });
  } finally {
    await s.app.close();
  }
});

test('palette: the 컬렉션 group between 자료 and 명령 (palette.html)', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    const ids = await paletteLibrary(s, testInfo.outputPath('media'));
    const bio = await createCollection(s.page, '분자생물학');
    const ch6 = await createCollection(s.page, '6장 · 신호 전달', bio);
    await createCollection(s.page, '7장 · 세포 주기', bio);
    await addToCollection(s.page, ch6, [ids[1]!]);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await runMenuCommand(s.app, 'app.palette');
      await s.page.getByTestId('palette-input').fill('신호');
      await expect(s.page.getByTestId('palette-result')).toHaveCount(4);
      await expect(s.page.getByTestId('palette-collection')).toHaveCount(1);
      await expect(s.page.locator('.palette .p-group')).toHaveText(['자료', '컬렉션', '명령']);
      await shoot(s.page, `palette-collections-${theme}`, { style: BEHIND_PALETTE });
      await s.page.keyboard.press('Escape');
      await expect(s.page.getByTestId('palette')).toBeHidden();
    }
  } finally {
    await s.app.close();
  }
});

test('drop overlay: copy and ⌥ link, and in a window that is neither key nor main', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const files: Array<[string, string]> = [
    ['a.pdf', 'application/pdf'],
    ['b.pdf', 'application/pdf'],
    ['c.mp4', 'video/mp4'],
  ];
  // As the OS does, the held drag repeats dragover (helpers drag), so the overlay's idle timeout never ends it mid-shot.
  const fire = (type: 'dragenter' | 'dragover' | 'dragleave', altKey: boolean) => drag(s.page, type, files, { altKey });
  const overlay = s.page.getByTestId('drop-overlay');
  try {
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await fire('dragenter', false);
      await expect(overlay).toHaveAttribute('data-mode', 'copy');
      await shoot(s.page, `drop-${theme}`);
      if (theme === 'light') {
        await fire('dragover', true);
        await expect(overlay).toHaveAttribute('data-mode', 'link');
        await shoot(s.page, 'drop-link-light');
        // A drag from Finder arrives while Finder is the active app: the window is neither key nor main (forced, as
        // main sets them). The chrome above recedes; the overlay's ring, tile and current card do not.
        await fire('dragover', false);
        await s.page.evaluate(() => {
          document.documentElement.setAttribute('data-window-inactive', '');
          document.documentElement.setAttribute('data-window-not-main', '');
        });
        await expect(overlay).toHaveAttribute('data-mode', 'copy');
        await shoot(s.page, 'drop-inactive-light');
        await s.page.evaluate(() => {
          document.documentElement.removeAttribute('data-window-inactive');
          document.documentElement.removeAttribute('data-window-not-main');
        });
      }
      await fire('dragleave', false);
      await expect(overlay).toHaveCount(0);
    }
  } finally {
    await s.app.close();
  }
});

/** The settings window's BrowserWindow, evaluated in main. */
const settingsWindow = (app: Session['app']) =>
  app.evaluateHandle(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('window=settings'))!);

test('settings window (light, dark, focus, not key, a refused folder), compact density, 15 pt text', async ({}, testInfo) => {
  // The library as deep as the default macOS one, under a HOME in the test folder: the path reads the same everywhere.
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(path.join(home, 'Library', 'Application Support', 'Learn'), { HOME: home });
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')];
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf'), h264(testInfo.outputPath('videos'))]);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const settings = await expectWindow(s.app, 'settings', () => runMenuCommand(s.app, 'app.settings'));
      await expect(settings.getByTestId('library-path')).toHaveText('~/Library/Application Support/Learn/library');
      await shoot(settings, `settings-${theme}`);
      if (theme === 'light') {
        // Keyboard focus on the selected tile: the focus ring 2 px outside the selection ring (critic T10-n5).
        await settings.keyboard.press('Tab');
        await expect(settings.getByTestId('theme-tile-light')).toHaveAttribute('data-focus-visible', 'true');
        await shoot(settings, 'settings-focus-light');
        // Not the key window: no focus ring, and the selection ring turns neutral (design-spec 2.1, 3.1).
        await (await mainWindow(s.app)).evaluate((w) => w.focus());
        await expect(settings.locator('html')).toHaveAttribute('data-window-inactive', '');
        await shoot(settings, 'settings-inactive-light');
        await (await settingsWindow(s.app)).evaluate((w) => w.focus());
        await expect(settings.locator('html')).not.toHaveAttribute('data-window-inactive', '');
        // A folder the user cannot write to: the cause and the next step under the buttons.
        const ro = testInfo.outputPath('read-only');
        fs.mkdirSync(ro, { recursive: true, mode: 0o555 });
        await s.app.evaluate(({ dialog }, dir) => {
          dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [dir] })) as typeof dialog.showOpenDialog;
        }, ro);
        await settings.getByTestId('library-choose').click();
        await expect(settings.getByTestId('library-error')).toBeVisible();
        await shoot(settings, 'settings-error-light');
        fs.chmodSync(ro, 0o755);
      }
      await settings.close(); // Playwright's Page.close closes the BrowserWindow
    }
    // The main window is key again (Xvfb has no window manager to hand it back).
    await (await mainWindow(s.app)).evaluate((w) => w.focus());
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive', '');
    await setTheme(s.page, 'light');
    await s.page.evaluate(() => window.learn.prefs.set({ density: 'compact' }));
    await expect(s.page.locator('html')).toHaveAttribute('data-density', 'compact');
    await shoot(s.page, 'density-compact-light', { mask: dates() });
    await s.page.evaluate(() => window.learn.prefs.set({ density: 'regular', fontSize: 15 }));
    await expect(s.page.locator('html')).toHaveAttribute('data-font-size', '15');
    await shoot(s.page, 'font-15-light', { mask: dates() });
  } finally {
    await s.app.close();
  }
});

// 백업 (spec 8; dialogs.html?scene=jobs, ?scene=backup, ?scene=backup-missing, settings.html): the backup's toast with an
// import waiting behind it, the result sheet, 마지막 백업. Files of fixed sizes, so the bar and the sizes read the same
// everywhere; the minute (the folder's name, the sheet's first line, the settings date) is masked.
test('backup: its toast with an import waiting behind it, the result sheet (and with a lost copy), 마지막 백업 in settings', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const dir = path.join(home, 'Library', 'Application Support', 'Learn');
  const s = await launchTour(dir, { HOME: home });
  const documents = path.join(home, 'Documents');
  fs.mkdirSync(documents, { recursive: true });
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  const sheetMasks = (sheet: Page) => [sheet.getByTestId('backup-when'), sheet.getByTestId('backup-location')];
  try {
    const src = testInfo.outputPath('src');
    await importPaths(s.page, [fixedSizeCopy(path.join(FIXTURES, 'sample.pdf'), src, 1_500_000), h264(src)]);
    const more = distinctPdfs(testInfo.outputPath('more'), 2);
    for (const p of more) fs.truncateSync(p, 1_000_000);
    const toastsGone = () => expect(s.page.locator('[data-pane="toasts"] .toast')).toHaveCount(0, { timeout: 15_000 });
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await toastsGone(); // an earlier result toast would sit under the backup's (5 s), and the two themes must show the same stack
      await backupPause(s.app);
      await stubFolderPicker(s.app, documents);
      await runMenuCommand(s.app, 'file.backup');
      await expect.poll(() => backupWaiting(s.app)).not.toBeNull();
      await importFiles(s, more.slice(0, 2));
      await expect(s.page.getByTestId('import-progress')).toHaveAttribute('data-state', 'waiting-job');
      await expect(s.page.getByTestId('backup-progress')).toHaveAttribute('data-state', 'running');
      await shoot(s.page, `toast-backup-jobs-${theme}`, { mask: [...dates(), s.page.getByTestId('backup-progress').locator('.t-file')] });
      // The waiting import is cancelled, so the library keeps its two items and both themes back up (and show) the same.
      await s.page.getByTestId('import-cancel').click();
      await expect(s.page.getByTestId('import-progress')).toHaveCount(0);
      const sheet = await expectWindow(s.app, 'sheet', () => backupResume(s.app));
      await expect(sheet.getByTestId('backup-files')).toContainText('손상 없음');
      await shoot(sheet, `sheet-backup-${theme}`, { mask: sheetMasks(sheet), style: FIXED_DATE_BOXES });
      await closeSheet(sheet, 'Enter');
      await waitImportIdle(s.page);
      const settings = await expectWindow(s.app, 'settings', () => runMenuCommand(s.app, 'app.settings'));
      await expect(settings.getByTestId('last-backup-date')).toBeVisible();
      await shoot(settings, `settings-backup-${theme}`, { mask: [settings.getByTestId('last-backup-date')], style: FIXED_DATE_BOXES });
      await settings.close();
      await (await mainWindow(s.app)).evaluate((w) => w.focus());
    }
    // A managed copy gone from the library: the sheet says it was kept without its file (?scene=backup-missing).
    await setTheme(s.page, 'light');
    const assets = path.join(dir, 'library', 'assets');
    const shard = fs.readdirSync(assets).sort()[0]!;
    fs.rmSync(path.join(assets, shard, fs.readdirSync(path.join(assets, shard))[0]!));
    await stubFolderPicker(s.app, documents);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup'));
    await expect(sheet.getByTestId('backup-missing-note')).toBeVisible();
    await shoot(sheet, 'sheet-backup-missing-light', { mask: sheetMasks(sheet), style: FIXED_DATE_BOXES });
    await closeSheet(sheet, 'Enter');
  } finally {
    await s.app.close();
  }
});

// 복원 (spec 9; dialogs.html?scene=restore, ?scene=restore-issues): the result sheet, the one with problems, and the restore's
// toast (as ?scene=jobs draws the backup's). Files of fixed sizes, so the bar reads the same everywhere; the backup's minute,
// the restored folder's name and the table's dates are masked.
test('restore: the result sheet (and with problems), its toast', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const dir = path.join(home, 'Library', 'Application Support', 'Learn');
  const s = await launchTour(dir, { HOME: home });
  const backups = path.join(home, 'Documents');
  fs.mkdirSync(backups, { recursive: true });
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')];
  const masks = (sheet: Page) => [sheet.getByTestId('restore-when'), sheet.getByTestId('restore-location')];
  // Restored beside the library (its parent, the second panel's default): ~/Library/Application Support/Learn/Learn 복원 ….
  const restoreFrom = async (backup: string) => {
    await stubFolderPicks(s.app, [backup, dir]);
    return expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
  };
  try {
    const src = testInfo.outputPath('src');
    const items = await importPaths(s.page, [
      fixedSizeCopy(path.join(FIXTURES, 'sample.pdf'), src, 1_500_000),
      fixedSizeCopy(path.join(FIXTURES, '한글 경로 (테스트) #1.pdf'), src, 900_000),
      h264(src),
    ]);
    const bio = await createCollection(s.page, '분자생물학');
    await addToCollection(s.page, bio, [items[0]!.id]);
    await assignTag(s.page, await createTag(s.page, '시험 범위'), [items[1]!.id]);
    await stubFolderPicker(s.app, backups);
    await closeSheet(await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup')), 'Enter');
    const backup = path.join(backups, fs.readdirSync(backups).find((n) => n.startsWith('Learn 백업'))!);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const sheet = await restoreFrom(backup);
      await expect(sheet.getByTestId('restore-files')).toHaveText('3개 확인 · 손상 없음');
      await shoot(sheet, `sheet-restore-${theme}`, { mask: masks(sheet), style: FIXED_DATE_BOXES });
      await closeSheet(sheet, 'Escape');
    }
    // A file the backup no longer holds and one whose contents changed (?scene=restore-issues).
    await setTheme(s.page, 'light');
    const listed = (JSON.parse(fs.readFileSync(path.join(backup, 'manifest.json'), 'utf8')) as { assets: Array<{ included: boolean; relativePath: string | null }> }).assets;
    const [lost, changed] = listed.filter((a) => a.included);
    fs.rmSync(path.join(backup, ...lost!.relativePath!.split('/')));
    fs.appendFileSync(path.join(backup, ...changed!.relativePath!.split('/')), 'changed on the way');
    const issues = await restoreFrom(backup);
    await expect(issues.getByTestId('restore-badge')).toHaveAttribute('data-tone', 'warning');
    await shoot(issues, 'sheet-restore-issues-light', { mask: masks(issues), style: FIXED_DATE_BOXES });
    await closeSheet(issues, 'Escape');
    // The restore's toast while it copies (the backup's machine, P-3).
    await restorePause(s.app);
    await stubFolderPicks(s.app, [backup, dir]);
    await runMenuCommand(s.app, 'file.restore');
    await expect.poll(() => restoreWaiting(s.app)).not.toBeNull();
    await expect(s.page.getByTestId('restore-progress')).toHaveAttribute('data-state', 'running');
    await shoot(s.page, 'toast-restore-light', { mask: [...dates(), s.page.getByTestId('restore-progress').locator('.t-file')] });
    await closeSheet(await expectWindow(s.app, 'sheet', () => restoreResume(s.app)), 'Escape');
  } finally {
    await s.app.close();
  }
});

/**
 * A home folder inside the test folder (HOME for the app): paths on screen read "~/…" the same on every machine, so
 * the path lines need no mask. Returns its path.
 */
function tourHome(dir: string): string {
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  return home;
}

test('readers: PDF, unplayable video, PDF that cannot be opened, missing original', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  try {
    // The unplayable fixture at a fixed size: "300 KB" everywhere, still refused as MPEG-4 Part 2.
    const unplayable = fixedSizeCopy(path.join(FIXTURES, 'sample-mpeg4part2.mp4'), home, TOUR_VIDEO_BYTES.mpeg4);
    const broken = path.join(home, 'broken.pdf');
    fs.writeFileSync(broken, '%PDF-1.4\n% not a real document\n%%EOF\n'); // passes the import's type check, pdf.js rejects it
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf'), unplayable, broken]);
    const gone = path.join(home, 'Downloads', 'gone.pdf');
    fs.mkdirSync(path.dirname(gone), { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, 'sample.pdf'), gone);
    await importPaths(s.page, [gone], { mode: 'linked', allowDuplicate: true });
    fs.rmSync(gone);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await openItem(s.page, 'sample');
      await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      // The page's own text: the sample's non-embedded standard font is drawn with the system's fallback font, which
      // differs between Debian and Ubuntu (CI). The page box, its shadow, the stage and both toolbars stay compared.
      // The thumbnails draw the same text; the item panel's dates and the fixture's SHA-256 change between runs (CI 41772935706).
      await shoot(s.page, `reader-pdf-${theme}`, { mask: [s.page.locator('[data-testid="pdf-viewer"] .canvasWrapper'), s.page.locator('[data-testid="pdf-thumbnails"] canvas'), ...panelMasks(s.page)] });
      await s.page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await openItem(s.page, 'sample-mpeg4part2');
      await expect(s.page.getByTestId('video-error')).toContainText('이 동영상은 재생할 수 없습니다');
      await shoot(s.page, `reader-codec-${theme}`);
      await s.page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await openItem(s.page, 'broken');
      await expect(s.page.getByTestId('pdf-error')).toBeVisible();
      await shoot(s.page, `reader-error-${theme}`);
      await s.page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await openItem(s.page, 'gone');
      await expect(s.page.getByTestId('missing-notice').locator('.file')).toHaveText('~/Downloads/gone.pdf');
      await shoot(s.page, `reader-missing-${theme}`);
      await s.page.getByTestId('missing-back').click();
      await expect(s.page.getByTestId('library-table')).toBeVisible();
      await closeReaderTabs(s.page); // the next theme's pass starts from the same strip
    }
  } finally {
    await s.app.close();
  }
});

// PDF reader v2 and the selection translation (M7a; spec 6, 7.4): outline, find bar, the 확대 and 보기 menus, the password,
// the selection pop-up (consent, result, error) and the panel's 번역 section (result, 이어 붙이기). The page canvases and the thumbnail
// canvases are hidden while the picture is taken (the text of paper-100 is drawn with the system's font, which differs between
// Debian and Ubuntu); the boxes, the shadows, the selection and the pop-up stay compared. Fake engine, nothing leaves the machine.
const CANVASES_OFF = '[data-testid="pdf-viewer"] .canvasWrapper, [data-testid="pdf-thumbnails"] canvas { visibility: hidden !important; }';
test('reader v2: outline, find bar, zoom and view menus, password, the selection pop-up (consent, result, error), the 번역 section (result, 이어 붙이기)', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const S1 = 'Attention is all you need.';
  const S3 = 'We propose a new simple network architecture.';
  const S4 = 'It is based solely on attention mechanisms.';
  const popup = page.getByTestId('selection-popup');
  // The item panel's dates and the fixture's SHA-256 change between runs (CI 41772935706): masked, the pop-up never reaches the panel.
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  /** A selection the user lets go of, and the pop-up with it. */
  const unselect = async () => {
    await page.evaluate(() => getSelection()!.removeAllRanges());
    await expect(popup).toHaveCount(0);
  };
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf'), path.join(FIXTURES, 'locked.pdf')]);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // The choice is not made yet in each theme's pass: the pop-up asks first.
      await page.evaluate(async () => {
        const r = await window.learn.prefs.get();
        if (!r.ok) throw new Error(r.code);
        await window.learn.prefs.set({ translation: { ...r.data.translation, enabled: null, autoOnSelect: true } });
      });
      await translationFake(s.app, 'ok');

      await openItem(page, 'locked');
      await expect(page.getByTestId('pdf-password')).toBeVisible();
      await shootReader(`reader-password-${theme}`);
      await page.locator('[data-testid="tab"][data-item-id="library"]').click();

      await openItem(page, 'paper-100');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      await expect(page.locator('.page[data-page-number="1"] .textLayer span').first()).toBeAttached();
      // 목차: the segment, the chapters of the fixture.
      await page.getByTestId('reader-nav-outline').click();
      await expect(page.getByTestId('pdf-outline')).toBeVisible();
      await shootReader(`reader-outline-${theme}`);
      await page.getByTestId('reader-nav-thumbnails').click();
      await expect(page.getByTestId('pdf-thumbnails')).toBeVisible();
      // 확대 ▾ and 보기 ▾.
      await page.getByTestId('pdf-zoom-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '너비에 맞춤' })).toBeVisible();
      await shootReader(`reader-zoom-menu-${theme}`);
      await page.keyboard.press('Escape');
      await page.getByTestId('pdf-view-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '세피아' })).toBeVisible();
      await shootReader(`reader-view-menu-${theme}`);
      await page.keyboard.press('Escape');
      // The find bar: a word with its count (the first result is the one in view).
      await runMenuCommand(s.app, 'library.find');
      await page.getByTestId('pdf-find-field').getByRole('searchbox').fill('attention');
      await expect(page.getByTestId('pdf-find-count')).toHaveText(/^1 \/ \d+$/);
      // The whole document searched: pdf.js counts page by page, so the shot waits for the total of every page's text
      // (CI 41772935706 took it at 1648 where the baseline had caught 839 on the way).
      const total = await page.evaluate(async () => {
        const probe = window.__learnPdf!;
        let n = 0;
        for (let i = 0; i < 100; i++) n += ((await probe.pageText(i)).toLowerCase().match(/attention/g) ?? []).length;
        return n;
      });
      await expect(page.getByTestId('pdf-find-count')).toHaveText(`1 / ${total}`);
      await shootReader(`reader-find-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pdf-find-bar')).toHaveCount(0);
      // The pop-up asks first (the panel too), then the answer.
      await page.getByTestId('pdf-stage').focus();
      await selectInPage(page, S1);
      await expect(popup).toHaveAttribute('data-state', 'consent');
      await shootReader(`reader-popup-consent-${theme}`);
      await popup.getByTestId('consent-enable').click();
      await expect(popup).toHaveAttribute('data-state', 'done');
      await expect(page.getByTestId('translation-result')).toHaveText('주의가 필요한 전부입니다.');
      await shootReader(`reader-popup-result-${theme}`);
      // The panel's 번역 section alone: esc closes the pop-up, the section keeps the sentence and its translation.
      await page.keyboard.press('Escape');
      await expect(popup).toHaveCount(0);
      await shootReader(`reader-translation-result-${theme}`);
      // 이어 붙이기: the next sentence is added under the first, the translation holds both.
      await page.getByTestId('translation-concat').click();
      await unselect();
      await selectInPage(page, S3);
      await expect(page.getByTestId('translation-source')).toHaveValue(`${S1}\n${S3}`);
      await expect(page.getByTestId('translation-result')).toContainText('우리는 새롭고 간단한 네트워크 아키텍처를 제안합니다.');
      await unselect(); // the focus is in the panel now: the selection goes, and the pop-up with it
      await shootReader(`reader-translation-concat-${theme}`);
      // The failure with its next step, in the pop-up (offline).
      await page.getByTestId('translation-concat').click(); // off again
      await translationFake(s.app, 'offline');
      await selectInPage(page, S4);
      await expect(popup).toHaveAttribute('data-state', 'error');
      await shootReader(`reader-popup-error-${theme}`);
      await translationFake(s.app, 'ok');
      await unselect();
      await page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await expect(page.getByTestId('library-table')).toBeVisible();
      await closeReaderTabs(page); // the next theme's pass starts from the same strip
    }
    // The settings window at the 번역 group: chosen on, light and dark.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.evaluate(async () => {
        const r = await window.learn.prefs.get();
        if (!r.ok) throw new Error(r.code);
        await window.learn.prefs.set({ translation: { ...r.data.translation, enabled: true, autoOnSelect: true } });
      });
      const settings = await expectWindow(s.app, 'settings', () => runMenuCommand(s.app, 'app.settings'));
      await settings.getByTestId('settings-translation-enabled').scrollIntoViewIfNeeded();
      await expect(settings.getByTestId('settings-translation-enabled-on').locator('input')).toBeChecked();
      await shoot(settings, `settings-translation-${theme}`);
      await settings.close();
      await (await mainWindow(s.app)).evaluate((w) => w.focus());
    }
  } finally {
    await s.app.close();
  }
});

test('table: several rows selected with the keyboard cursor, sorted by title, and the window not key', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const [pdf] = await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    await seedLibrary(s.app, { count: 11, from: pdf! });
    await expect(s.page.getByTestId('toolbar-count')).toHaveText('12개');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      // library.html?state=multi: rows 1, 3 and 6 selected, the keyboard cursor on 6 (← does nothing in the table, but
      // it is a key: the cursor shows its ring).
      await rowAt(s.page, 0).click();
      await rowAt(s.page, 2).click({ modifiers: ['Control'] });
      await rowAt(s.page, 5).click({ modifiers: ['Control'] });
      await s.page.keyboard.press('ArrowLeft');
      await expect(rowAt(s.page, 5)).toHaveAttribute('data-focus-visible', 'true');
      await expect(s.page.locator('[data-testid="item-row"][aria-selected="true"]')).toHaveCount(3);
      await shoot(s.page, `table-multi-${theme}`, { mask: dates() });
    }
    await setTheme(s.page, 'light');
    const title = s.page.locator('[data-testid="column-header"][data-col="title"]');
    await title.click();
    await expect(title).toHaveAttribute('aria-sort', 'ascending');
    await rowAt(s.page, 0).click();
    await panelSettled(s.page, 'PDF · 3쪽');
    await shoot(s.page, 'table-sorted-light', { mask: dates() });
    // Tags, so the not-main capture shows the tag selector's "…", glass and placeholder dimmed with the rest of the chrome.
    await makeTags(s.page, [
      { name: '중요', slot: 1, items: [pdf!.id] },
      { name: '수용체', items: [pdf!.id] },
    ]);
    await expect(s.page.getByTestId('tag-selector')).toBeVisible();
    // Another window takes the key: the selection turns neutral and the cursor ring goes (design-spec 2.1, 3.1).
    await s.page.keyboard.press('ArrowDown');
    await expect(rowAt(s.page, 1)).toHaveAttribute('data-focus-visible', 'true');
    await s.app.evaluate(({ BrowserWindow }) => {
      const w = new BrowserWindow({ width: 300, height: 200, show: true });
      void w.loadURL('about:blank');
      w.focus();
      (globalThis as { __probeWindow?: unknown }).__probeWindow = w;
    });
    await expect(s.page.locator('html')).toHaveAttribute('data-window-inactive', '');
    await panelSettled(s.page, 'PDF · 3쪽');
    await shoot(s.page, 'table-inactive-light', { mask: dates() });
    await s.app.evaluate(() => (globalThis as { __probeWindow?: { close(): void } }).__probeWindow?.close());
    await (await mainWindow(s.app)).evaluate((w) => w.focus());
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive', '');
  } finally {
    await s.app.close();
  }
});

test('table: a long list with its scroll bar under the header, and a header cell mid-drag with its insertion line', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')];
  const header = (col: string) => s.page.locator(`[data-testid="column-header"][data-col="${col}"]`);
  try {
    const [pdf] = await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    await seedLibrary(s.app, { count: 59, from: pdf! });
    await expect(s.page.getByTestId('toolbar-count')).toHaveText('60개');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      // Linux draws a classic scroll bar: it starts under the header, which ends where the bar's column begins (spec 5.2).
      expect(await s.page.getByTestId('library-scroller').evaluate((e: HTMLElement) => e.offsetWidth - e.clientWidth)).toBeGreaterThan(0);
      await shoot(s.page, `table-scrollbar-${theme}`, { mask: dates() });
    }
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const [from, to] = [(await header('createdAt').boundingBox())!, (await header('creators').boundingBox())!];
      const y = from.y + from.height / 2;
      await s.page.mouse.move(from.x + from.width / 2, y);
      await s.page.mouse.down();
      await s.page.mouse.move(to.x + 6, y, { steps: 8 });
      await expect(s.page.getByTestId('column-drop-line')).toBeVisible();
      await shoot(s.page, `column-drag-${theme}`, { mask: dates(), keepPointer: true });
      await s.page.keyboard.press('Escape'); // the drag ends without a save: the next theme starts from the same columns
      await s.page.mouse.up();
      await expect(s.page.getByTestId('column-drop-line')).toHaveCount(0);
    }
  } finally {
    await s.app.close();
  }
});

test('table: loading — the header, the search field and the item panel stay and 불러오는 중… comes after 300 ms', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    await s.app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('library:list');
      ipcMain.handle('library:list', () => new Promise(() => {})); // never answers: the loading state holds for the shot
    });
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.reload();
      await expect(s.page.getByTestId('table-loading')).toBeVisible();
      // The toolbar's right group and the item panel stay (disabled, no statistics): only the rows are on their way.
      await expect(s.page.getByTestId('search-field').locator('input')).toHaveAttribute('aria-disabled', 'true');
      await expect(s.page.getByTestId('inspector-none')).toBeVisible();
      await shoot(s.page, `table-loading-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

/** An unreadable database (and one pre-update backup) in `<dir>/library`, which launchTour opens. */
function brokenLibrary(dir: string): void {
  const lib = path.join(dir, 'library');
  fs.mkdirSync(lib, { recursive: true });
  fs.writeFileSync(path.join(lib, 'library.sqlite'), 'not a database');
  fs.writeFileSync(path.join(lib, 'library.sqlite.pre-v2.bak'), '');
}

test('fatal: the library cannot be opened (a short and a deep library folder)', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  // "~/library/library.sqlite.pre-v2.bak" fits one line; a folder as deep as the default macOS library
  // (~/Library/Application Support/Learn/…) wraps after a separator (design-spec 4: no middle elision).
  const cases = [
    { name: 'fatal', dir: home, shown: '~/library/library.sqlite.pre-v2.bak' },
    { name: 'fatal-longpath', dir: path.join(home, 'Library', 'Application Support', 'Learn'), shown: '~/Library/Application Support/Learn/library/library.sqlite.pre-v2.bak' },
  ];
  for (const c of cases) {
    brokenLibrary(c.dir);
    const s = await launchTour(c.dir, { HOME: home });
    try {
      await expect(s.page.getByTestId('fatal-notice').locator('.file')).toHaveText(c.shown);
      for (const theme of THEMES) {
        await setTheme(s.page, theme);
        await shoot(s.page, `${c.name}-${theme}`);
      }
    } finally {
      await s.app.close();
    }
  }
});

// M5: the sidebar. Pairs for the critic: library.html (tree open with a selection; the three special views),
// library.html?state=empty-collection, and the unpaired row being named (design-spec 6 field, 3.1).
test('organize: the sidebar tree with a selection, a row being named, an empty collection, the special views', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const bio = await createCollection(s.page, '분자생물학');
    const c6 = await createCollection(s.page, '6장 · 신호 전달', bio);
    const c7 = await createCollection(s.page, '7장 · 세포 주기', bio);
    await createCollection(s.page, '실험 노트', bio); // empty: its row shows no number
    const stats = await createCollection(s.page, '통계');
    await createCollection(s.page, '회귀분석', stats);
    const conf = await createCollection(s.page, '학회 준비');
    await addToCollection(s.page, bio, items.map((i) => i.id));
    await addToCollection(s.page, c6, [items[0]!.id, items[1]!.id]);
    await addToCollection(s.page, c7, [items[2]!.id]);
    await addToCollection(s.page, stats, [items[3]!.id]);

    // The tree open, 6장 viewed, the table focused: the sidebar's selection is the neutral one, as library.html draws it.
    await treeRow(s.page, bio).locator('.disclosure').click();
    await treeRow(s.page, c6).click();
    await rowAt(s.page, 0).click();
    await expect(rowAt(s.page, 0)).toHaveAttribute('aria-selected', 'true');
    await expect(s.page.getByTestId('info-section')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `sidebar-tree-${theme}`, { mask: dates() });
    }

    // A new collection being named: the field with the default name selected, at the top of the tree.
    await setTheme(s.page, 'light');
    await runMenuCommand(s.app, 'collection.new');
    const field = s.page.getByTestId('rename-input');
    await expect(field).toBeFocused();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await expect(field).toBeFocused();
      await shoot(s.page, `sidebar-edit-${theme}`, { mask: dates() });
    }
    await s.page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);

    // The viewed collection being renamed (↩ on its row): the selection stays the neutral one and the row holds only the field.
    await setTheme(s.page, 'light');
    await treeRow(s.page, c6).click();
    await s.page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await expect(field).toBeFocused();
      await shoot(s.page, `sidebar-rename-${theme}`, { mask: dates() });
    }
    await s.page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);

    // An empty collection: the table body and the item panel; the panel's day is masked.
    await treeRow(s.page, conf).click();
    await expect(s.page.getByTestId('collection-empty')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `collection-empty-${theme}`, { mask: [s.page.getByTestId('collection-empty-meta')], style: FIXED_DATE_BOXES });
    }

    // The special views: 최근 연 자료 (an item was opened), 미분류 and 중복 항목 (the same file imported again, in no collection).
    await setTheme(s.page, 'light');
    await specialRow(s.page, 'all').click();
    await openItem(s.page, 'sample');
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toBeVisible();
    await runMenuCommand(s.app, 'nav.back');
    await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')], { allowDuplicate: true });
    for (const kind of ['recent', 'unfiled', 'duplicates'] as const) await expect(specialRow(s.page, kind)).toBeVisible();
    await specialRow(s.page, 'unfiled').click();
    await shoot(s.page, 'sidebar-special-light', { mask: dates() });

    // An empty collection with a 9-character name: ‘…’로 is one 어절 (U+2060), so the line breaks before the quote, never after it.
    const signal = await createCollection(s.page, '세포막 신호 전달');
    await treeRow(s.page, signal).click();
    await expect(s.page.getByTestId('collection-empty')).toBeVisible();
    await shoot(s.page, 'collection-empty-long-light', { mask: [s.page.getByTestId('collection-empty-meta')], style: FIXED_DATE_BOXES });
  } finally {
    await s.app.close();
  }
});

// M5: the tag selector and the table's dots. Pairs for the critic: library.html (the selector at the sidebar's foot, the
// dots in the title cell, a selected row on the accent fill) and components.html?part=1 (chips, the eight colours).
// M6: the trash. Pairs for the critic: library.html?state=trash (the sidebar row, a collection row on top, 삭제한 날짜 last,
// 휴지통 비우기… in the head, a row's read-only panel), dialogs.html?scene=purge and ?scene=empty-trash (the app sheet),
// reader-pdf.html?state=trashed (the stage notice) and components.html?part=1 (the undo toast).
test('trash: the undo toast, the trash view and its read-only panel, the purge and empty-trash sheets, the reader notice', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  // The days in the table's body rows (not its header: the sort mark stays in the picture), the trash line's time alone
  // (its icon and wording stay), and what moves in the item panel.
  const dates = () => [s.page.locator('[data-row-id] :is([data-col="createdAt"], [data-col="deletedAt"])'), s.page.getByTestId('trash-note-when'), ...panelMasks(s.page)];
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const conf = await createCollection(s.page, '학회 준비');
    await createCollection(s.page, '발표', conf);
    await addToCollection(s.page, conf, [items[0]!.id]);
    const exam = await createTag(s.page, '시험 범위');
    await assignTag(s.page, exam, [items[1]!.id]);
    await setTheme(s.page, 'light');

    // The trash view: one collection row (발표 inside it), two items; the first trashed item selected, its read-only panel.
    await trashItems(s.page, [items[1]!.id, items[2]!.id]);
    await s.page.evaluate((id) => window.learn.collections.remove({ collectionId: id }), conf);
    await specialRow(s.page, 'trash').click();
    await rowByTitle(s.page, items[1]!.title).click();
    await expect(s.page.getByTestId('inspector-restore')).toBeVisible();
    await panelSettled(s.page, /^PDF/);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `trash-view-${theme}`, { mask: dates(), style: FIXED_DATE_BOXES });
    }

    // 영구 삭제… on that row, and 휴지통 비우기….
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const purge = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
      await shoot(purge, `sheet-purge-${theme}`);
      await closeSheet(purge, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'trash.empty')).toBe(true);
      const empty = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'trash.empty'));
      await shoot(empty, `sheet-empty-trash-${theme}`);
      await closeSheet(empty, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'item.trash')).toBe(true);
    }

    // More than one row, and a collection row (C-5): a third item joins the trash; three rows chosen (no sheet), then the collection.
    await trashItems(s.page, [items[3]!.id]);
    await expect(rowByTitle(s.page, items[3]!.title)).toBeVisible();
    await selectRows(s.page, [items[1]!.title, items[2]!.title, items[3]!.title]);
    await expect(s.page.getByTestId('inspector-trash')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `trash-selection-${theme}`, { mask: dates() });
    }
    await setTheme(s.page, 'light');
    await s.page.locator('[data-testid="trash-collection-row"]').first().click();
    await expect(s.page.getByTestId('inspector-kind')).toContainText('컬렉션');
    await shoot(s.page, 'trash-collection-light', { mask: dates(), style: FIXED_DATE_BOXES });

    // The reader: its item moved to the trash.
    await setTheme(s.page, 'light');
    await specialRow(s.page, 'all').click();
    await openItem(s.page, items[0]!.title);
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toBeVisible();
    await trashItems(s.page, [items[0]!.id]);
    await expect(s.page.getByTestId('reader-trashed')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `reader-trashed-${theme}`);
    }

    // The toasts, last (a success toast closes 5 s after it first paints, so none may be on screen in another shot): each is
    // shot at once and waited out before the next. ⌘⌫ on one row: the undo toast names it.
    const gone = (id: string) => expect(s.page.getByTestId(id)).toHaveCount(0, { timeout: 12_000 });
    await setTheme(s.page, 'light');
    await s.page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), items[0]!.id);
    // The reader's sidebar has no way back; the command does (the sidebar of the library returns with the view).
    await runMenuCommand(s.app, 'nav.back');
    await specialRow(s.page, 'all').click();
    await rowByTitle(s.page, items[0]!.title).click();
    await runMenuCommand(s.app, 'item.trash');
    await expect(s.page.getByTestId('trash-undo')).toBeVisible();
    await shoot(s.page, 'toast-trash-undo-light', { mask: dates() });
    await gone('trash-undo');
    await setTheme(s.page, 'dark');
    await s.page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), items[0]!.id);
    await rowByTitle(s.page, items[0]!.title).click();
    await runMenuCommand(s.app, 'item.trash');
    await expect(s.page.getByTestId('trash-undo')).toBeVisible();
    await shoot(s.page, 'toast-trash-undo-dark', { mask: dates() });
    await gone('trash-undo');
    // 복원 and 영구 삭제… from the trash view: their result toasts.
    await setTheme(s.page, 'light');
    await specialRow(s.page, 'trash').click();
    await rowByTitle(s.page, items[1]!.title).click();
    await s.page.getByTestId('inspector-restore').click();
    await expect(s.page.getByTestId('restore-done')).toBeVisible();
    await shoot(s.page, 'toast-restore-done-light', { mask: dates() });
    await gone('restore-done');
    await rowByTitle(s.page, items[2]!.title).click();
    await expect.poll(() => menuItemEnabled(s.app, 'item.trash')).toBe(true);
    const purge = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
    await clickToCloseSheet(purge, purge.getByTestId('purge-confirm'));
    await expect(s.page.getByTestId('purge-done')).toBeVisible();
    await shoot(s.page, 'toast-purge-done-light', { mask: dates() });
  } finally {
    await s.app.close();
  }
});

test('organize: the tag selector with a filter and dim chips, the table dots with a selected row, and the filter that leaves nothing', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const [a, b, c, d] = items.map((i) => i.id) as [string, string, string, string];
    const bio = await createCollection(s.page, '분자생물학');
    await addToCollection(s.page, bio, [a, b, c]);
    const [, , , , receptor, , , regression] = await makeTags(s.page, [
      { name: '중요', slot: 1, items: [a, b] },
      { name: '시험 범위', slot: 2, items: [a] },
      { name: '다시 보기', slot: 4, items: [b] },
      { name: '질문 있음', slot: 5, items: [c] },
      { name: '수용체', items: [a, b] },
      { name: 'G 단백질', items: [a] },
      { name: '인산화', items: [c] },
      { name: '회귀분석', items: [d] },
      { name: '표본 추출', items: [d] },
    ]);
    // A collection, 모든 태그 (the two tags of the item outside it are dim), one chip on, a row selected with the table focused.
    await treeRow(s.page, bio).click();
    await s.page.getByTestId('tag-selector-more').click();
    await s.page.getByTestId('tag-menu-all').click();
    await tagChip(s.page, receptor!).click();
    await rowAt(s.page, 0).click();
    await expect(rowAt(s.page, 0)).toHaveAttribute('aria-selected', 'true');
    await expect(s.page.getByTestId('info-section')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `tags-selector-${theme}`, { mask: dates() });
    }
    // A dim chip chosen too: nothing has both. The body says so; the chips keep their state.
    await setTheme(s.page, 'light');
    await tagChip(s.page, regression!).click();
    await expect(s.page.getByTestId('tag-filter-empty')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `tags-filter-empty-${theme}`, { mask: [s.page.getByTestId('inspector-panel')] });
    }
  } finally {
    await s.app.close();
  }
});

test('component state board: tag chips and colour dots (gallery part 4)', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.goto('learn://app/index.html?window=gallery&part=4&platform=linux&det=1');
      await s.page.getByTestId('gallery').waitFor();
      expect(await s.page.getByTestId('gallery').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
      await shoot(s.page, `gallery4-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

test('organize: the first tag chip focused from the keyboard — the ring is whole at the cloud\'s edge', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const ids = items.map((i) => i.id);
    await makeTags(s.page, [
      { name: '중요', slot: 1, items: ids.slice(0, 2) },
      { name: '시험 범위', slot: 2, items: ids.slice(0, 1) },
      { name: '수용체', items: ids.slice(0, 2) },
    ]);
    await s.page.getByTestId('tag-selector-more').focus();
    await s.page.keyboard.press('Tab'); // the cloud's one stop: its first chip
    await expect(s.page.locator('[data-testid="tag-selector"] [data-chip-id]:focus-visible')).toHaveCount(1);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `tags-focus-${theme}`, { mask: [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)] });
    }
  } finally {
    await s.app.close();
  }
});

// M5: the item panel's 태그 and 컬렉션 sections, the add field with its suggestions, several items with their common
// sections, and the open 컬렉션에 추가 ▾ menu. Pairs for the critic: library.html (inspectorItem) and library.html?state=multi.
test('organize: the item panel with tags and collections, the add field, several items, the open 컬렉션에 추가 menu', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const masks = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const [sample, ko, h264] = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const bio = await createCollection(s.page, '분자생물학');
    const c6 = await createCollection(s.page, '6장 · 신호 전달', bio);
    await createCollection(s.page, '통계');
    await addToCollection(s.page, bio, [sample!.id, ko!.id, h264!.id]);
    await addToCollection(s.page, c6, [sample!.id, ko!.id]);
    const important = await createTag(s.page, '중요');
    await setTagColor(s.page, important, 'yellow', 1);
    const exam = await createTag(s.page, '시험 범위');
    await setTagColor(s.page, exam, 'red', 2);
    for (const name of ['수용체', 'G 단백질', '2차 전령']) await assignTag(s.page, await createTag(s.page, name), [sample!.id]);
    await assignTag(s.page, important, [sample!.id, ko!.id]);
    await assignTag(s.page, exam, [sample!.id]);
    // What the field will offer: one coloured suggestion among plain ones, so the mark column and the names' column are judged together.
    for (const name of ['수용체 억제제', '수용체 작용제', '수용기', '신경 수용 경로']) {
      const id = await createTag(s.page, name);
      if (name === '수용체 작용제') await setTagColor(s.page, id, 'green', 3);
    }

    // One item with four colours' worth of chips (two coloured, three plain) in two collections (library.html inspectorItem).
    await selectRows(s.page, ['sample']);
    await panelSettled(s.page, 'PDF · 3쪽');
    await expect(s.page.getByTestId('tags-section').getByTestId(`tag-chip-${important}`)).toBeVisible();
    await expect(s.page.getByTestId('collection-path')).toHaveCount(2);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `organize-item-${theme}`, { mask: masks() });
    }
    // The add field with "수용" typed and the second suggestion chosen.
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.getByTestId('tag-add-chip').click();
      await s.page.getByTestId('tag-input').fill('수용');
      await expect(s.page.getByTestId('tag-suggestion')).toHaveCount(4);
      await s.page.keyboard.press('ArrowDown');
      await s.page.keyboard.press('ArrowDown');
      await shoot(s.page, `organize-tag-add-${theme}`, { mask: masks() });
      await s.page.keyboard.press('Escape');
      await expect(s.page.getByTestId('tag-field')).toHaveCount(0);
    }
    // A name that is no tag yet: the hint is the last row of the floating list (no suggestion chosen).
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.getByTestId('tag-add-chip').click();
      await s.page.getByTestId('tag-input').fill('수용 후보');
      await expect(s.page.getByTestId('tag-hint')).toBeVisible();
      await shoot(s.page, `organize-tag-hint-${theme}`, { mask: masks() });
      await s.page.keyboard.press('Escape');
      await expect(s.page.getByTestId('tag-field')).toHaveCount(0);
    }
    // Three items, no tag in common, one collection (library.html?state=multi).
    await selectRows(s.page, ['sample', '한글 경로 (테스트) #1', 'sample-h264-aac'], { modifier: 'Meta' });
    await expect(s.page.getByTestId('multi-row')).toHaveCount(3);
    await expect(s.page.getByTestId('tags-common-none')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `organize-multi-${theme}`, { mask: masks() });
    }
    // Two items that share a tag and two collections: the common chips and both rows.
    await selectRows(s.page, ['sample', '한글 경로 (테스트) #1'], { modifier: 'Meta' });
    await expect(s.page.getByTestId('tags-section').getByTestId(`tag-chip-${important}`)).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `organize-multi-common-${theme}`, { mask: masks() });
    }
    // The 컬렉션에 추가 ▾ menu open on the three: 분자생물학 marked and off, 6장 and 통계 on.
    await selectRows(s.page, ['sample', '한글 경로 (테스트) #1', 'sample-h264-aac'], { modifier: 'Meta' });
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.getByTestId('add-to-collection').click();
      await expect(s.page.getByTestId(`add-to-collection-${bio}`)).toBeVisible();
      await shoot(s.page, `organize-multi-menu-${theme}`, { mask: masks() });
      await s.page.keyboard.press('Escape');
      await expect(s.page.getByTestId(`add-to-collection-${bio}`)).toHaveCount(0);
    }
  } finally {
    await s.app.close();
  }
});

// M6: 중복 항목 with two groups — 남김 on the kept rows (white on the selected one), the line between the groups, 중복 N묶음
// 모두 정리 — and the item panel's edited copy. Pairs for the critic: library.html?state=duplicates and ?state=edited.
test('M6 duplicates and edited copies: 중복 항목 with 남김, the group line and 모두 정리; the item panel edited copy', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const masks = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const dir = testInfo.outputPath('in');
    fs.mkdirSync(dir, { recursive: true });
    const named = (name: string) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, Buffer.concat([fs.readFileSync(path.join(FIXTURES, 'sample.pdf')), Buffer.from(`\n% ${name}\n`)]));
      return file;
    };
    const kinase = named('Kinase Cascades A Primer.pdf');
    const molbio = named('분자생물학 6장 · 신호 전달.pdf');
    const cell = named('세포생물학 3장.pdf');
    // Imported K, M, K, K, M: newest first the M group (2 rows) comes before the K group (3), as the mockup draws them.
    await importPaths(s.page, [kinase]);
    const [m1] = await importPaths(s.page, [molbio]);
    await importPaths(s.page, [kinase], { allowDuplicate: true });
    await importPaths(s.page, [kinase], { allowDuplicate: true });
    await importPaths(s.page, [molbio], { allowDuplicate: true });
    const [c1] = await importPaths(s.page, [cell]);

    await specialRow(s.page, 'duplicates').click();
    await expect(s.page.getByTestId('item-row')).toHaveCount(5);
    await expect(s.page.getByTestId('keep-all-duplicates')).toBeVisible();
    // The M group's kept row selected with the table focused (the mockup selects it): its 남김 in white.
    await s.page.locator(`[data-testid="item-row"][data-item-id="${m1!.id}"]`).click();
    await panelSettled(s.page, 'PDF · 3쪽');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `duplicates-view-${theme}`, { mask: masks() });
    }
    // The same selection with the focus in the sidebar: the grey selected row, 남김 in secondary on it (T7 critique 2 라).
    await setTheme(s.page, 'light');
    await s.page.getByTestId('nav-scope-duplicates').focus();
    await shoot(s.page, 'duplicates-unfocused-light', { mask: masks() });

    // A copy kept aside under the mockup's name and time (as the next 기본 앱으로 열기 would), so it reads the same every run.
    await setTheme(s.page, 'light');
    const folder = path.join(testInfo.outputPath(), 'library', 'derived', 'open', c1!.assetId);
    fs.mkdirSync(folder, { recursive: true });
    const aside = path.join(folder, '세포생물학 3장 (수정본 2026-10-30 1412).pdf');
    fs.writeFileSync(aside, Buffer.concat([fs.readFileSync(cell), Buffer.from('% edited\n')]));
    const at = new Date('2026-10-30T05:12:00Z'); // 오후 2:12 in Seoul (launchTour's TZ)
    fs.utimesSync(aside, at, at);
    await specialRow(s.page, 'all').click();
    await s.page.locator(`[data-testid="item-row"][data-item-id="${c1!.id}"]`).click();
    await panelSettled(s.page, 'PDF · 3쪽');
    await expect(s.page.getByTestId('edited-copy')).toHaveCount(1);
    await s.page.getByTestId('edited-copies').scrollIntoViewIfNeeded();
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `edited-copy-${theme}`, { mask: masks() });
    }

    // The clean-up's other states (T7 critique 2). 가, the item menu on a non-kept row, is a native popup: its picture is not
    // reproducible across machines (the menu takes the system's fonts: tofu on the CI runner, CI 41300686469), so the order of its
    // lines is asserted below (and in duplicates.spec) and the picture is left to the Mac evidence.
    await specialRow(s.page, 'duplicates').click();
    await expect(s.page.getByTestId('item-row')).toHaveCount(5);
    const newest = s.page.locator('[data-testid="item-row"]').first();
    const gone = (id: string) => expect(s.page.getByTestId(id)).toHaveCount(0, { timeout: 12_000 });
    // 나 and 다 (light): the toast after 하나만 남기고 휴지통으로, then — with its 실행 취소 pressed — 중복 2묶음 모두 정리, which leaves for
    // 내 라이브러리 (no 중복 항목 row in the tree). The toasts are last: each is waited out before the next picture.
    await setTheme(s.page, 'light');
    await stubContextMenu(s.app, '하나만 남기고 휴지통으로');
    await newest.click({ button: 'right' });
    await expect(s.page.getByTestId('undo-toast')).toContainText('중복 항목 1개를 휴지통으로 옮겼습니다');
    const menu = (await recordedPopups(s.app)).at(-1)!.map((i) => i.label);
    expect(menu[menu.indexOf('휴지통으로 이동') - 1]).toBe('하나만 남기고 휴지통으로'); // right above 휴지통으로 이동
    await shoot(s.page, 'toast-duplicates-done-light', { mask: masks() });
    await s.page.getByTestId('undo-action').click();
    await expect(s.page.getByTestId('item-row')).toHaveCount(5);
    await gone('undo-toast');
    await s.page.getByTestId('keep-all-duplicates').click();
    await expect(specialRow(s.page, 'duplicates')).toHaveCount(0);
    await expect(s.page.getByTestId('toolbar-title')).toHaveText('내 라이브러리');
    // The toast is what says what happened once the view has left 중복 항목 (two groups: 2 + 1).
    await expect(s.page.getByTestId('undo-toast')).toContainText('중복 항목 3개를 휴지통으로 옮겼습니다');
    await shoot(s.page, 'toast-duplicates-all-light', { mask: masks() });
    await gone('undo-toast');
    await shoot(s.page, 'duplicates-cleaned-light', { mask: masks() });
  } finally {
    await s.app.close();
  }
});

// M5: drag and drop at rest. A drag cannot be held for a screenshot (the tour parks the pointer), so the drop state is
// forced on a real tree row and a real table row, in the window the drag would run in; the drag image and the heading are on the
// state board (part 5). Pairs for the critic: components.html?part=1 ("드롭 대상 (⌘ 이동)") and library.html for the window.
test('drag and drop: a tree row and a table row as drop targets, then the board with the drag image', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const items = await importPaths(s.page, library(testInfo.outputPath('videos')));
    const bio = await createCollection(s.page, '분자생물학');
    await createCollection(s.page, '6장 · 신호 전달', bio);
    const stat = await createCollection(s.page, '통계');
    await addToCollection(s.page, bio, items.map((i) => i.id));
    await treeRow(s.page, bio).locator('.disclosure').click();
    await treeRow(s.page, bio).click();
    await rowAt(s.page, 0).click();
    await expect(rowAt(s.page, 0)).toHaveAttribute('aria-selected', 'true');
    const force = (id: string, on: boolean) => s.page.evaluate(({ id, on }) => {
      const el = document.querySelector(id.startsWith('row:') ? `[data-testid="item-row"][data-index="${id.slice(4)}"]` : `[data-testid="${id}"]`)!;
      if (on) el.setAttribute('data-force', 'drop');
      else el.removeAttribute('data-force');
    }, { id, on });

    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await rowAt(s.page, 0).click(); // the table holds the focus, as it does while a table row is dragged (the loop's end blurs it)
      // A collection row: the neighbour of the viewed one, as a row dragged out of 분자생물학 would find it.
      await force(`nav-collection-${stat}`, true);
      await shoot(s.page, `dnd-tree-drop-${theme}`, { mask: dates() });
      await force(`nav-collection-${stat}`, false);
      // The viewed collection as a target (a collection dragged onto it, a Finder file): the tree holds the focus, so its selection is
      // the accent fill, and the drop mark has to win over it.
      await treeRow(s.page, bio).click();
      await force(`nav-collection-${bio}`, true);
      await shoot(s.page, `dnd-tree-drop-viewed-${theme}`, { mask: dates() });
      await force(`nav-collection-${bio}`, false);
      // A table row beside the selected one: a tag chip over it. Pressing a chip takes the focus out of the table, so the selected row
      // is the neutral one, and the target is a striped row and a plain one in turn.
      await s.page.evaluate(() => void (document.activeElement as HTMLElement | null)?.blur());
      await force('row:1', true);
      await shoot(s.page, `dnd-row-drop-striped-${theme}`, { mask: dates() });
      await force('row:1', false);
      await force('row:2', true);
      await shoot(s.page, `dnd-row-drop-${theme}`, { mask: dates() });
      await force('row:2', false);
    }

    // The overlay beside the sidebar (the pair of the existing drop-* shots, which change by design).
    const two: Array<[string, string]> = [['a.pdf', 'application/pdf'], ['b.pdf', 'application/pdf']];
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await drag(s.page, 'dragenter', two);
      await expect(s.page.getByTestId('drop-overlay')).toBeVisible();
      await shoot(s.page, `dnd-overlay-beside-sidebar-${theme}`);
      await drag(s.page, 'dragleave', two);
      await expect(s.page.getByTestId('drop-overlay')).toHaveCount(0);
    }

    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await s.page.goto('learn://app/index.html?window=gallery&part=5&platform=linux&det=1');
      await s.page.getByTestId('gallery').waitFor();
      expect(await s.page.getByTestId('gallery').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
      await shoot(s.page, `gallery5-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

// M6 (spec 3.3, mockup importToast and components part 2): the progress toast while a run goes — one file in, the next held
// before its commit, so the count and the bar agree (1 / 3, half of the work) — and the result
// that takes it over after 취소, in both themes (each theme is a run of its own: the result closes by itself after 5 s).
const LONG_VIDEO = '분자생물학 강의 08 · 세포 신호 전달과 효소 조절 (2026 가을 학기 녹화본).mp4';
test('import progress toast: running, then the result in its place after 취소', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')];
  try {
    await importPaths(s.page, library(testInfo.outputPath('videos')));
    const progress = s.page.getByTestId('import-progress');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const dir = testInfo.outputPath(`incoming-${theme}`);
      const files = [
        sizedCopy(path.join(FIXTURES, 'sample.pdf'), dir, '세포생물학 3장.pdf', 1_500_000, theme),
        sizedCopy(path.join(FIXTURES, 'sample-h264-aac.mp4'), dir, LONG_VIDEO, 4_200_000, theme),
        sizedCopy(path.join(FIXTURES, 'sample.pdf'), dir, '세포생물학 4장.pdf', 1_500_000, theme),
      ];
      await importPause(s.app, 'beforeCommit');
      await importFiles(s, files);
      await expect.poll(() => importWaiting(s.app)).toBe('beforeCommit');
      await importPause(s.app, 'beforeCommit'); // the next file is held too
      await importResume(s.app);
      await expect(progress).toContainText('가져오는 중 · 1 / 3');
      await expect.poll(() => importWaiting(s.app)).toBe('beforeCommit');
      await expect(progress.locator('.pct')).toHaveText('50%'); // 1.5 MB in, half of the 4.2 MB under way, of 7.2 MB
      await shoot(s.page, `toast-import-running-${theme}`, { mask: dates() });
      if (theme === 'light') {
        // The keyboard's ring on 취소 (a key first, so it is the keyboard's).
        await s.page.keyboard.press('Shift');
        await progress.getByTestId('import-cancel').focus();
        await shoot(s.page, 'toast-import-focus-cancel-light', { mask: dates(), keepPointer: true });
        await progress.getByTestId('import-cancel').blur(); // a focus the keyboard left in the toast would keep the result from closing by itself
        // F6 lands on the toast itself: its ring is the whole toast's outline (Task 4 review Open-1).
        await progress.focus();
        await expect(progress).toHaveAttribute('data-focus-visible', 'true');
        await shoot(s.page, 'toast-import-focus-toast-light', { mask: dates(), keepPointer: true });
        await progress.blur();
      }
      // Not the button: pressing it takes the focus into the toast and leaves it there when the result replaces the button.
      await s.page.evaluate(() => window.learn.library.cancelImport());
      await importResume(s.app);
      await expect(s.page.getByTestId('import-done')).toContainText('3개 중 2개를 가져왔습니다');
      await expect(s.page.getByTestId('import-done')).toContainText('취소해서 남은 1개는 가져오지 않았습니다.');
      await shoot(s.page, `toast-import-cancelled-${theme}`, { mask: dates() });
      await waitImportIdle(s.page);
      await expect(s.page.getByTestId('import-done')).toHaveCount(0, { timeout: 10_000 });
    }
  } finally {
    await s.app.close();
  }
});

// M6 (spec 3.4, mockup dialogs.html?scene=duplicate): three duplicates asked at the end — the toast waiting under the sheet; the palette opened during an import, held when the question comes; and an import waiting
// behind another job (mockup dialogs.html?scene=jobs).
test('import progress toast: waiting for a choice (and the sheet\'s box), the palette under it, waiting for the work before it', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const dates = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]')];
  const pdf = path.join(FIXTURES, 'sample.pdf');
  try {
    await importPaths(s.page, library(testInfo.outputPath('videos')));
    const dir = testInfo.outputPath('again');
    const twice = ['molbio_ch06_signaling.pdf', 'molbio_ch07_receptors.pdf', 'molbio_ch08_kinases.pdf'].map((n) => sizedCopy(pdf, dir, n, 1_000_000));
    await importPaths(s.page, twice);
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      const sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, twice));
      await expect(sheet.getByRole('checkbox', { name: '남은 중복 파일 2개에도 같은 선택 적용' })).toBeChecked();
      await expect(s.page.getByTestId('import-progress')).toHaveAttribute('data-state', 'waiting-choice');
      await shoot(s.page, `toast-import-choice-${theme}`, { mask: dates() });
      await closeSheet(sheet, 'Escape'); // 건너뛰기 for all three: the box was ticked
      await waitImportIdle(s.page);
    }
    await setTheme(s.page, 'light');
    await importPause(s.app, 'afterStage');
    await importFiles(s, [sizedCopy(pdf, dir, 'molbio_ch09_cycle.pdf', 1_000_000), twice[0]!]);
    await expect.poll(() => importWaiting(s.app)).toBe('afterStage');
    await runMenuCommand(s.app, 'app.palette');
    await expect(s.page.getByTestId('palette-input')).toBeFocused();
    const sheet = await expectWindow(s.app, 'sheet', () => importResume(s.app));
    await expect(s.page.getByTestId('palette-busy')).toBeVisible();
    await expect(s.page.getByTestId('import-progress')).toHaveAttribute('data-state', 'waiting-choice');
    // Hidden, not masked: a mask paints over the palette that floats above the table.
    await shoot(s.page, 'palette-held-light', { style: '[data-testid="item-row"] [data-col="createdAt"] { visibility: hidden !important; }' });
    await closeSheet(sheet, 'Escape');
    await s.page.keyboard.press('Escape');
    await waitImportIdle(s.page);
    await expect(s.page.getByTestId('import-done')).toHaveCount(0, { timeout: 10_000 }); // the run's result closes by itself, so it is not in the next shots
    await holdJob(s.app, 'backup');
    await importFiles(s, [sizedCopy(pdf, dir, 'molbio_ch10_mitosis.pdf', 1_000_000), sizedCopy(pdf, dir, 'molbio_ch11_meiosis.pdf', 1_000_000)]);
    await expect(s.page.getByTestId('import-progress')).toHaveAttribute('data-state', 'waiting-job');
    for (const theme of THEMES) {
      await setTheme(s.page, theme);
      await shoot(s.page, `toast-import-waiting-${theme}`, { mask: dates() });
    }
    await releaseJob(s.app);
    await expect(s.page.getByTestId('import-done')).toHaveText('자료 2개를 가져왔습니다');
    await waitImportIdle(s.page);
  } finally {
    await s.app.close();
  }
});


// Kept tabs shown again (M7b): the marks of a find and the focus of a password field come back with the tab.
test('kept tabs: a find bar with its marks and a password field with its focus, shown again', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf'), path.join(FIXTURES, 'locked.pdf')]);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await openItem(page, 'locked');
      await expect(page.getByTestId('pdf-password')).toBeFocused();
      await page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await openItem(page, 'paper-100');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      await expect(page.locator('.page[data-page-number="1"] .textLayer span').first()).toBeAttached();
      await runMenuCommand(s.app, 'library.find');
      await page.getByTestId('pdf-find-field').getByRole('searchbox').fill('attention');
      const total = await page.evaluate(async () => {
        const probe = window.__learnPdf!;
        let n = 0;
        for (let i = 0; i < 100; i++) n += ((await probe.pageText(i)).toLowerCase().match(/attention/g) ?? []).length;
        return n;
      });
      await expect(page.getByTestId('pdf-find-count')).toHaveText(`1 / ${total}`);
      await page.locator('[data-testid="tab"]:has-text("locked")').click();
      await expect(page.getByTestId('pdf-password')).toBeFocused();
      await shoot(page, `reader-kept-password-${theme}`, { style: CANVASES_OFF, mask: panelMasks(page) });
      await page.locator('[data-testid="tab"]:has-text("paper-100")').click();
      await expect(page.getByTestId('pdf-find-count')).toHaveText(`1 / ${total}`);
      await expect.poll(() => page.locator('[data-testid="tab-panel"][data-active="true"] .textLayer .highlight').count()).toBeGreaterThan(0);
      await shoot(page, `reader-kept-find-${theme}`, { style: CANVASES_OFF, mask: panelMasks(page) });
      await closeReaderTabs(page);
    }
  } finally {
    await s.app.close();
  }
});

test('reader: back and forward off and on, the toolbar at 1000 and 1024 wide (the page count gives way), the ⌘/ sheet opened from the reader', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  const width = async (w: number) => (await mainWindow(s.app)).evaluate((win, w) => win.setContentSize(w, win.getContentSize()[1]!), w);
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await openItem(page, 'paper-100');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
      // The pass before left the place at page 12: a page turn (no jump) starts from the top again.
      await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(1));
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('1');
      await expect(page.getByTestId('pdf-history-back')).toBeDisabled();
      await shootReader(`reader-history-none-${theme}`);
      // A jump (the page field) leaves something to go back to; going back leaves something to go forward to.
      await page.getByTestId('pdf-page-field').fill('70');
      await page.getByTestId('pdf-page-field').press('Enter');
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('70');
      await page.getByTestId('pdf-history-back').click();
      await expect(page.getByTestId('pdf-page-field')).toHaveValue('1');
      await expect(page.getByTestId('pdf-history-forward')).toBeEnabled();
      await page.getByTestId('pdf-page-field').fill('70');
      await page.getByTestId('pdf-page-field').press('Enter');
      await page.getByTestId('pdf-page-field').fill('12');
      await page.getByTestId('pdf-page-field').press('Enter');
      await page.getByTestId('pdf-history-back').click();
      await expect(page.getByTestId('pdf-history-back')).toBeEnabled();
      await expect(page.getByTestId('pdf-history-forward')).toBeEnabled();
      await shootReader(`reader-history-both-${theme}`);
      // The reader's own ⌘/ sheet: the keys the library shares move under 리더.
      await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
      const keys = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
      await shoot(keys, `sheet-shortcuts-reader-${theme}`);
      await closeSheet(keys, 'Escape');
      // The narrowest windows: the reader is 440 and 464 wide with the panel open, and the page field loses its "/ N".
      for (const w of [1000, 1024]) {
        await width(w);
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w);
        await expect(page.getByTestId('pdf-page-count')).toBeHidden();
        await shootReader(`reader-narrow-${w}-${theme}`);
      }
      await width(1440);
      await closeReaderTabs(page);
    }
  } finally {
    await s.app.close();
  }
});

// 보기 ▾'s 스크롤 ▸ and 펼침 ▸ and the pages they lay out (reader-pdf.html?m=7b: view=menu-scroll|menu-spread, scroll=horizontal|page, spread=odd).
test('reader: the view menu with its scroll and spread submenus, a horizontal scroll, a page at a time and odd spreads', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  const goTo = async (n: number) => {
    await page.getByTestId('pdf-page-field').fill(String(n));
    await page.getByTestId('pdf-page-field').press('Enter');
    await expect(page.getByTestId('pdf-page-field')).toHaveValue(String(n));
  };
  /** The scenes are the pages, not the keyboard's last stop: no focus ring (the other scenes cover the rings). */
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const choose = async (submenu: 'scroll' | 'spread', name: string) => {
    await page.getByTestId('pdf-view-menu').click();
    await page.getByTestId(`pdf-${submenu}-menu`).click();
    await page.getByRole('menuitemradio', { name }).click();
  };
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await openItem(page, 'paper-100');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
      await goTo(3);
      // The submenus, the one in force checked.
      await page.getByTestId('pdf-view-menu').click();
      await page.getByTestId('pdf-scroll-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '세로로 이어서' })).toBeVisible();
      await shootReader(`reader-view-menu-scroll-${theme}`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.getByTestId('pdf-view-menu').click();
      await page.getByTestId('pdf-spread-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '홀수 쪽부터' })).toBeVisible();
      await shootReader(`reader-view-menu-spread-${theme}`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      // A row of pages, the spread row off.
      await choose('scroll', '가로로 이어서');
      await expect(page.getByTestId('pdf-viewer')).toHaveClass(/scrollHorizontal/);
      await goTo(3);
      await page.getByTestId('pdf-view-menu').click();
      await expect(page.getByTestId('pdf-spread-menu')).toHaveAttribute('data-disabled', 'true');
      // As the mockup: the menu is open and no row is lit; the check on 가로로 이어서 is the e2e's.
      await shootReader(`reader-scroll-horizontal-menu-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pdf-view-menu')).toBeVisible();
      await blur();
      await shootReader(`reader-scroll-horizontal-${theme}`);
      await choose('scroll', '한 쪽씩');
      await goTo(3);
      await blur();
      await shootReader(`reader-scroll-page-${theme}`);
      await choose('scroll', '세로로 이어서');
      await choose('spread', '홀수 쪽부터');
      await goTo(3);
      await blur();
      await shootReader(`reader-spread-odd-${theme}`);
      await choose('spread', '펼치지 않음');
      await closeReaderTabs(page);
    }
  } finally {
    await s.app.close();
  }
});

test('reader: with the item panel closed the scroll submenu flips to the left of 보기 ▾', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
    await runMenuCommand(s.app, 'view.toggleInspector');
    await expect(page.getByTestId('inspector-panel')).toBeHidden();
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.getByTestId('pdf-view-menu').click();
      await page.getByTestId('pdf-scroll-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '세로로 이어서' })).toBeVisible();
      await shoot(page, `reader-view-menu-scroll-left-${theme}`, { style: CANVASES_OFF, mask: panelMasks(page) });
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  } finally {
    await s.app.close();
  }
});

test('item panel: the 읽기 section — a PDF with its page count and one saved before the count was kept, the section after the head', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const masks = () => [s.page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(s.page)];
  try {
    const items = await importPaths(s.page, [path.join(FIXTURES, 'paper-100.pdf'), path.join(FIXTURES, 'sample.pdf')]);
    const save = (id: string, revisionId: string, locator: object, progress: number) =>
      s.page.evaluate(async (a) => {
        const r = await window.learn.reader.savePosition({ itemId: a.id, revisionId: a.revisionId, locator: a.locator as never, progress: a.progress });
        if (!r.ok) throw new Error(r.code);
      }, { id, revisionId, locator, progress });
    const paper = items.find((i) => i.title === 'paper-100')!;
    const legacy = items.find((i) => i.title === 'sample')!;
    await save(paper.id, paper.revisionId, { kind: 'pdf', pageIndex: 41, pages: 100 }, 0.62);
    await save(legacy.id, legacy.revisionId, { kind: 'pdf', pageIndex: 11 }, 0.4);
    // The day moves the line's date: the shot gets one fixed word and time in its place.
    const fixDate = () =>
      s.page.getByTestId('reading-line').evaluate((e) => {
        e.textContent = (e.textContent ?? '').replace(/·.*$/, '·\u00a0오늘\u00a0오전\u00a09:24');
      });
    for (const [title, line] of [['paper-100', '42 / 100쪽에서 멈춤'], ['sample', '12쪽에서 멈춤']] as const) {
      await selectRows(s.page, [title]);
      await expect(s.page.getByTestId('reading-line')).toContainText(line);
      for (const theme of THEMES) {
        await setTheme(s.page, theme);
        await fixDate();
        await shoot(s.page, `inspector-reading-${title === 'sample' ? 'legacy' : 'pdf'}-${theme}`, { mask: masks() });
      }
    }
  } finally {
    await s.app.close();
  }
});

// A thumbnail that could not be made (reader-pdf.spec.ts forces the failure through the e2e fault hook): the groove with its mark,
// beside the current page, in the paper colour and on a dark page.
test('reader: a thumbnail that could not be drawn, in the paper colour and on a dark page', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  const goTo = async (n: number) => {
    await page.getByTestId('pdf-page-field').fill(String(n));
    await page.getByTestId('pdf-page-field').press('Enter');
    await expect(page.getByTestId('pdf-page-field')).toHaveValue(String(n));
  };
  type Faults = { thumbnail: Record<number, number>; ready: boolean };
  const faults = () => page.evaluate(() => (window as unknown as { __learnFaults: Faults }).__learnFaults);
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
    await expect.poll(async () => (await faults())?.ready ?? false).toBe(true);
    await page.evaluate(() => void ((window as unknown as { __learnFaults: Faults }).__learnFaults.thumbnail[50] = 2));
    await goTo(50);
    await expect.poll(async () => (await faults()).thumbnail[50]).toBe(1);
    await goTo(51);
    await expect(page.locator('[data-testid="pdf-thumb"][data-page="50"]')).toHaveAttribute('data-failed', 'true');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await runMenuCommand(s.app, 'reader.pageColorAuto');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await shootReader(`reader-thumb-failed-${theme}`);
      await runMenuCommand(s.app, 'reader.pageColorDark');
      await expect(page.getByTestId('pdf-thumbnails')).toHaveAttribute('data-page-color', 'dark');
      await shootReader(`reader-thumb-failed-dark-page-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

// The outline of 300 entries, all open by a search: the Virtualizer draws a screenful of the tree's rows, 28 high.
test('reader: a long outline with every part open, and its keyboard cursor', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  try {
    await importPaths(page, [path.join(FIXTURES, 'long-outline.pdf')]);
    await openItem(page, 'long-outline');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '6');
    await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
    await page.getByTestId('reader-nav-outline').click();
    await expect(page.getByTestId('pdf-outline')).toBeVisible();
    await page.getByTestId('pdf-outline-search').getByRole('searchbox').fill('Topic');
    const rows = page.getByTestId('pdf-outline-row');
    await expect(rows.first()).toHaveText(/Part 1/);
    await expect(rows.first().locator('.page')).toHaveText('1');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.getByTestId('pdf-outline-search').getByRole('searchbox').blur();
      await shootReader(`reader-outline-long-${theme}`);
      await rows.nth(1).focus();
      await page.keyboard.press('ArrowDown');
      await shootReader(`reader-outline-long-cursor-${theme}`);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    }
  } finally {
    await s.app.close();
  }
});

// The tab strip's states (spec 3.2): the sidebar folded with the strip, twelve readers with the strip scrolled between its edge fades,
// the library's head with a search typed beside a strip of readers, and a tab hovered, a tab with the keyboard's ring and a hovered close mark.
test('tabs: the strip with the sidebar folded, twelve readers scrolled, the library head with a search, and the tab states', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const shootReader = (name: string) => shoot(page, name, { style: CANVASES_OFF, mask: panelMasks(page) });
  const shootLibrary = (name: string, opts: { keepPointer?: boolean } = {}) =>
    shoot(page, name, { mask: [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)], ...opts });
  const tabOf = (title: string) => page.locator(`[data-testid="tab"]:has-text("${title}")`);
  const field = page.getByTestId('search-field').locator('input');
  try {
    const distinct = distinctPdfs(testInfo.outputPath('more'), 11);
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf'), ...distinct]);
    const titles = ['paper-100', ...distinct.map((f) => path.basename(f, '.pdf'))];
    await selectRows(page, titles.slice(0, 3));
    await runMenuCommand(s.app, 'item.openInBackground');
    await expect(page.getByTestId('tab')).toHaveCount(4);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // The library's head with a search typed, and the strip beside it.
      await page.locator('[data-testid="tab"][data-item-id="library"]').click();
      await runMenuCommand(s.app, 'library.find');
      await expect(field).toBeFocused();
      await field.fill('distinct');
      await expect(field).toHaveValue('distinct');
      await shootLibrary(`library-tabs-${theme}`);
      await field.fill('');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      // A reader with the sidebar folded: the strip starts after the fold button.
      await tabOf('paper-100').click();
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
      await expect(page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', '');
      await runMenuCommand(s.app, 'view.toggleSidebar');
      await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await shootReader(`tabs-sidebar-hidden-${theme}`);
      await runMenuCommand(s.app, 'view.toggleSidebar');
      await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'shown');
    }
    // Hover, the keyboard's ring and the close mark's hover, side by side in the light theme (one pointer: the first hover is forced).
    await setTheme(page, 'light');
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await expect(page.getByTestId('library-table')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    try {
      await page.locator('[data-testid="tab"][data-item-id="library"]').focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight'); // the second reader: the ring
      await expect(page.locator('[data-testid="tab"]:focus-visible')).toHaveCount(1);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.tabs-scroll > .tab-item:nth-child(1)' });
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      const close = (await page.locator('.tabs-scroll > .tab-item:nth-child(3) [data-testid="tab-close"]').boundingBox())!;
      await page.mouse.move(close.x + close.width / 2, close.y + close.height / 2);
      await expect(page.locator('.tabs-scroll > .tab-item:nth-child(3) [data-testid="tab-close"]:hover')).toHaveCount(1);
      await shootLibrary('tab-states-light', { keepPointer: true });
    } finally {
      await cdp.detach().catch(() => {});
    }
    // Twelve readers: the strip scrolls, with a fade at the edge that has more.
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await selectRows(page, titles.slice(3));
    await runMenuCommand(s.app, 'item.openInBackground');
    await expect(page.getByTestId('tab')).toHaveCount(13);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await tabOf(titles[5]!).click();
      await expect(page.getByTestId('pdf-viewer')).toBeVisible();
      await page.getByTestId('tab-scroll').evaluate((el) => {
        el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      });
      await expect(page.getByTestId('tab-scroll')).toHaveAttribute('data-fade-start', '1');
      await expect(page.getByTestId('tab-scroll')).toHaveAttribute('data-fade-end', '1');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await shootReader(`tabs-overflow-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

// ---- M7c: the image reader, the quick search's scope, 본문 일치, an image in the item panel ----------------------------------

/**
 * A 1600 × 1200 test card drawn here — colour bars, a sky with a sun, two hills, water, a 100 px grid and a centred crosshair —
 * so every machine decodes the same pixels: a PNG written by this test (the Sub filter keeps it small), zero-extended to a fixed
 * size that the item panel shows (a PNG reader stops at its end marker). A photo fixture is encoded by the machine's ffmpeg.
 */
function tourPicture(dir: string, name: string, bytes = 1_200_000): string {
  const W = 1600;
  const H = 1200;
  const bars = [[242, 242, 242], [232, 214, 40], [40, 200, 212], [48, 190, 80], [200, 64, 196], [214, 56, 56], [52, 80, 214]];
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
  const stride = W * 3 + 1;
  const raw = Buffer.alloc(stride * H);
  for (let y = 0; y < H; y++) {
    raw[y * stride] = 1; // Sub: each byte less the one a pixel before it
    const prev = [0, 0, 0];
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      let c: number[];
      if (v < 0.055) c = bars[Math.min(6, Math.floor(u * 7))]!;
      else if (v > 0.8) c = mix([43, 124, 140], [18, 58, 70], (v - 0.8) / 0.2);
      else if (v > 0.68 + 0.035 * Math.sin(u * 12.6 + 1.7)) c = [39, 92, 99];
      else if (v > 0.56 + 0.05 * Math.sin(u * 8.2 + 0.5)) c = [63, 122, 122];
      else {
        c = mix([31, 58, 107], [127, 168, 214], (v - 0.055) / 0.55);
        const d = Math.hypot((u - 0.72) * (W / H), v - 0.45);
        if (d < 0.2) c = mix(c, [255, 226, 150], (1 - d / 0.2) ** 2);
        if (d < 0.06) c = [255, 243, 205];
      }
      if (v >= 0.055 && (x % 100 < 2 || y % 100 < 2)) c = mix(c, [255, 255, 255], 0.35);
      const r = Math.hypot(x - W / 2, y - H / 2);
      if (Math.abs(r - 0.2 * H) < 2 || (r < 0.2 * H && (Math.abs(x - W / 2) < 2 || Math.abs(y - H / 2) < 2))) c = [236, 240, 242];
      const at = y * stride + 1 + x * 3;
      for (let k = 0; k < 3; k++) {
        const value = Math.round(c[k]!);
        raw[at + k] = (value - prev[k]! + 256) & 255;
        prev[k] = value;
      }
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 2; // RGB
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  if (png.length > bytes) throw new Error(`${name} outgrew its tour size (${bytes} B)`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.concat([png, Buffer.alloc(bytes - png.length)]));
  return file;
}

/** The shown image tab's picture is drawn (window.__learnImage, E2E). */
const imageDrawn = (page: Page) => expect.poll(async () => (await imageState(page))?.status, { message: 'the picture is drawn' }).toBe('shown');
const blurFocus = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test('M7c image reader: the photo in both themes with its zoom and view menus open, turned, on each of the three grounds; an image in the item panel; a picture that cannot be drawn', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const page = s.page;
  const panel = page.locator('[data-testid="tab-panel"][data-active="true"]');
  const stage = panel.getByTestId('image-stage');
  try {
    const dir = testInfo.outputPath('pictures');
    const photo = tourPicture(dir, '수용체 분포 형광 현미경 사진.png');
    const broken = path.join(dir, '손상된 도판.png');
    fs.copyFileSync(path.join(FIXTURES, 'broken.png'), broken);
    await importPaths(page, [photo, broken]);
    await openItem(page, '수용체 분포 형광 현미경 사진');
    await imageDrawn(page);
    await expect(panel.getByTestId('image-zoom-field')).toHaveValue('63%');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // No ground chosen: the theme's. 확대 ▾ and 보기 ▾ (배경 as a group, the one in use checked, then the turns).
      await expect(stage).toHaveAttribute('data-bg', theme);
      await panel.getByTestId('image-zoom-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '너비에 맞춤' })).toBeVisible();
      await shoot(page, `reader-image-zoom-menu-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await panel.getByTestId('image-view-menu').click();
      await expect(page.getByRole('menuitemradio', { name: '체크무늬' })).toBeVisible();
      await shoot(page, `reader-image-view-menu-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      // A quarter turn: the photo stands up, fitted again.
      await runMenuCommand(s.app, 'reader.rotateCw');
      await expect.poll(async () => (await imageState(page))?.rotation).toBe(90);
      await blurFocus(page);
      await shoot(page, `reader-image-turned-${theme}`);
      await runMenuCommand(s.app, 'reader.rotateCcw');
      await expect.poll(async () => (await imageState(page))?.rotation).toBe(0);
    }
    // Each ground, chosen (one for every picture of the library from then on), in both themes.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      for (const [id, bg] of [['reader.imageBackgroundLight', 'light'], ['reader.imageBackgroundDark', 'dark'], ['reader.imageBackgroundChecker', 'checker']] as const) {
        await runMenuCommand(s.app, id);
        await expect(stage).toHaveAttribute('data-bg', bg);
        await blurFocus(page);
        await shoot(page, `reader-image-${bg}-${theme}`);
      }
    }
    // The stage's keyboard ring on 체크무늬 (the colour that ground asks for), fitted to the width: the checks at the sides and the
    // ring drawn over the scroll bar too. The pointer rests on the sidebar first and stays: a move after the keys takes the ring away.
    await runMenuCommand(s.app, 'reader.zoomPageWidth');
    await expect.poll(async () => (await imageState(page))?.zoom).toBe('width');
    await expect.poll(() => stage.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const inPane = () => page.evaluate(() => document.activeElement?.closest('[data-pane]')?.getAttribute('data-pane') ?? null);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.mouse.move(120, 600);
      await blurFocus(page);
      for (let i = 0; i < 4 && (await inPane()) !== 'content'; i++) await page.keyboard.press('F6');
      await expect(panel.getByTestId('image-zoom-field')).toBeFocused();
      for (let i = 0; i < 4 && !(await stage.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(stage).toBeFocused();
      await expect(panel.locator('[data-testid="image-stage"]:focus-visible')).toHaveCount(1);
      await shoot(page, `reader-image-focus-checker-${theme}`, { keepPointer: true });
    }
    // The library's item panel for the photo, read: its picture, the size line, 읽기 with 완료 (the day it was viewed masked).
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await rowByTitle(page, '수용체 분포 형광 현미경 사진').click();
    await expect(page.getByTestId('inspector-kind')).toHaveText('이미지 · 1600 × 1200');
    await expect.poll(() => page.getByTestId('image-preview').locator('img').evaluate((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth)).toBe(1600);
    await expect(page.getByTestId('reading-done')).toHaveText('완료');
    await expect(rowByTitle(page, '수용체 분포 형광 현미경 사진').getByTestId('progress-done')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await shoot(page, `panel-image-${theme}`, { mask: [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), page.getByTestId('reading-line'), ...panelMasks(page)] });
    }
    // A picture that cannot be drawn: the notice alone, no toolbar.
    await openItem(page, '손상된 도판');
    await expect(panel.getByTestId('image-error').getByRole('heading')).toHaveText('이 이미지를 표시할 수 없습니다');
    await expect(panel.getByTestId('image-toolbar')).toHaveCount(0);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await blurFocus(page);
      await shoot(page, `reader-image-error-${theme}`);
    }
  } finally {
    await s.app.close();
  }
});

const scopeButton = (page: Page) => page.getByTestId('search-scope');
const scopeMenu = (page: Page) => page.getByRole('menu', { name: '검색 범위' });
/** The quick search's scope, chosen from its menu by the pointer (the menu has closed when this returns). */
async function chooseScope(page: Page, name: '정보' | '정보와 본문'): Promise<void> {
  await scopeButton(page).click();
  await scopeMenu(page).getByRole('menuitemradio', { name, exact: true }).click();
  await expect(scopeMenu(page)).toHaveCount(0);
  await expect(page.getByTestId('search-field').locator('input')).toHaveAttribute('placeholder', name === '정보' ? '제목, 저자, 태그 검색' : '제목, 저자, 태그, 본문 검색');
}
const bodyProgress = (page: Page) => page.evaluate(() => window.learn.search.progress().then((r) => (r.ok ? r.data : null)));

test('M7c quick search: the 정보와 본문 table, its no-results notes (searched, one letter, still indexing) and the scope menu with the index progress line', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const page = s.page;
  const field = page.getByTestId('search-field').locator('input');
  const dates = () => [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)];
  const empty = page.getByTestId('search-empty');
  try {
    const [search30, korean, sample] = await importPaths(page, [path.join(FIXTURES, 'search-30.pdf'), path.join(FIXTURES, 'korean.pdf'), path.join(FIXTURES, 'sample.pdf')]);
    await seedMetadata(page, search30!.id, { creators: [{ name: '연구실 공용', role: 'author' }], date: '2026' }, '실험 3 · 웨스턴 블롯 프로토콜');
    await seedMetadata(page, korean!.id, { creators: [{ name: '한서진', role: 'author' }], date: '2024' }, '분자생물학 6장 · 신호 전달');
    await seedMetadata(page, sample!.id, { creators: [{ name: '연구실 공용', role: 'author' }], date: '2026' }, '형광 단백질 표지 실험 노트');
    await expect.poll(() => bodyProgress(page)).toEqual({ done: 3, total: 3 });
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // 형광: the title that has it (marked) and the PDF whose pages have it; the body match selected, its 본문 일치 in the panel.
      await chooseScope(page, '정보와 본문');
      await field.fill('형광');
      await expect(page.getByTestId('item-row')).toHaveCount(2);
      await expect(page.getByTestId('toolbar-count')).toHaveText('2개 / 3개');
      await rowByTitle(page, '실험 3 · 웨스턴 블롯 프로토콜').click();
      await expect(page.getByTestId('matches-section').getByTestId('matches-more')).toBeVisible();
      await shoot(page, `search-fulltext-${theme}`, { mask: dates() });
      // No results: searched in the bodies too (the field list ends with PDF 본문); one letter, which the bodies are not searched by.
      await field.fill('효소 억제제');
      await expect(empty).toContainText('PDF\u00a0본문');
      await shoot(page, `search-none-fulltext-${theme}`, { mask: dates() });
      await field.fill('효');
      await expect(empty).toContainText('본문은 두\u00a0글자 이상인 낱말로 찾습니다.');
      await shoot(page, `search-none-onechar-${theme}`, { mask: dates() });
      await field.fill('');
      await chooseScope(page, '정보');
    }
    // Two more PDFs wait to be read (the reading held): the menu counts the read ones, no-results says more may be found.
    await textExtraction(s.app, 'pause');
    await importNow(page, [path.join(FIXTURES, 'paper-100.pdf'), path.join(FIXTURES, 'no-text.pdf')]);
    await expect.poll(() => bodyProgress(page)).toEqual({ done: 3, total: 5 });
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await scopeButton(page).click();
      await expect(page.getByTestId('search-scope-progress')).toHaveText('본문 색인 3\u00a0/\u00a05');
      // Hidden, not masked: a mask paints over the menu that floats above the table's dates.
      await shoot(page, `search-scope-menu-${theme}`, { style: BEHIND_PALETTE });
      await page.keyboard.press('Escape');
      await expect(scopeMenu(page)).toHaveCount(0);
      await chooseScope(page, '정보와 본문');
      await field.fill('효소 억제제');
      await expect(empty).toContainText('본문 색인이 끝나면 더 찾을 수 있습니다(3\u00a0/\u00a05).');
      await shoot(page, `search-none-indexing-${theme}`, { mask: dates() });
      await field.fill('');
      await chooseScope(page, '정보');
    }
  } finally {
    await s.app.close();
  }
});

test('M7c item panel: 본문 일치 with the keyboard on its third page and the table\'s selection neutral; a locked PDF\'s state in the section and the file section', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const page = s.page;
  const field = page.getByTestId('search-field').locator('input');
  const dates = () => [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)];
  const matches = page.getByTestId('matches-section');
  const list = page.getByRole('listbox', { name: '본문 일치' });
  try {
    const [korean, locked] = await importPaths(page, [path.join(FIXTURES, 'korean.pdf'), path.join(FIXTURES, 'locked.pdf')]);
    await seedMetadata(page, korean!.id, { creators: [{ name: '한서진', role: 'author' }, { name: '윤재하', role: 'author' }], date: '2024', language: '한국어' }, '분자생물학 6장 · 신호 전달');
    await seedMetadata(page, locked!.id, { creators: [{ name: 'Varga', role: 'author' }], date: '2022' }, '형광 공명 에너지 전이 (보호됨)');
    await expect.poll(() => page.evaluate((id) => window.learn.library.detail({ itemId: id }).then((r) => (r.ok ? r.data.text : null)), locked!.id)).toMatchObject({ state: 'failed', reason: 'locked' });
    await chooseScope(page, '정보와 본문');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // korean.pdf's three pages: F6 to the panel, Tab into 본문 일치, ↓ ↓ to the third — the table's selection is then neutral.
      await field.fill('메커니즘은');
      await rowByTitle(page, '분자생물학 6장 · 신호 전달').click();
      await expect(list.locator('[data-page="3"]')).toBeVisible();
      // The pointer rests before the keys and stays for the picture: a pointer move after them makes the modality the pointer's,
      // and a row drawn again then (the query settling after its cached answer showed) loses its keyboard ring.
      await page.mouse.move(1439, 899);
      await page.keyboard.press('F6');
      for (let i = 0; i < 12 && !(await list.evaluate((el) => el.contains(document.activeElement))); i++) await page.keyboard.press('Tab');
      await expect(list.locator('[data-page="1"]')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(list.locator('[data-page="3"]')).toBeFocused();
      await expect(page.locator('[data-page="3"]:focus-visible')).toHaveCount(1);
      await shoot(page, `matches-${theme}`, { mask: dates(), keepPointer: true });
      // locked.pdf: the section's state line and the file section's two-line value say the same.
      await field.fill('형광');
      await rowByTitle(page, '형광 공명 에너지 전이 (보호됨)').click();
      await expect(matches.getByTestId('matches-status')).toHaveText('암호로 보호된 PDF라 본문을 색인하지 않았습니다.');
      await expect(page.locator('[data-testid="file-row"][data-field="bodyText"] dd')).toHaveText('암호로 보호된 PDF라 본문을 색인하지 않았습니다.');
      await blurFocus(page);
      await shoot(page, `matches-locked-${theme}`, { mask: dates() });
      await field.fill('');
    }
    // The scope goes back to 정보, so a scene after these keeps the field's placeholder.
    await chooseScope(page, '정보');
  } finally {
    await s.app.close();
  }
});

test('the menu\'s import and a drop: the PDFs they bring are read before the next picture, as importPaths\' are', async ({}, testInfo) => {
  const s = await launchTour(testInfo.outputPath());
  const { app, page } = s;
  const bodyLine = page.locator('[data-testid="file-row"][data-field="bodyText"] dd');
  try {
    for (const [how, file] of [['menu', 'sample.pdf'], ['drop', 'korean.pdf']] as const) {
      // Held, so the line stays until something reads it (the first reading lets the reader run on).
      await textExtraction(app, 'pause');
      if (how === 'menu') await importFiles(s, [path.join(FIXTURES, file)]);
      else await dropFiles(page, [path.join(FIXTURES, file)]);
      const row = rowByTitle(page, path.basename(file, '.pdf'));
      await expect(row).toBeVisible();
      await waitImportIdle(page);
      await row.click();
      await expect(bodyLine, how).toHaveText('본문을 색인하는 중입니다.');
      await readEndedImports(page);
      await expect(bodyLine, how).toHaveCount(0);
      const id = (await row.getAttribute('data-item-id'))!;
      await expect.poll(() => page.evaluate((itemId) => window.learn.library.detail({ itemId }).then((r) => (r.ok ? r.data.text?.state : null)), id)).toBe('done');
    }
  } finally {
    await s.app.close();
  }
});

// ---- T1a: the tutor (spec 16.0 "증거" — every state of spec 13, light and dark; pairs: docs/design/renders/tutor--*-B.png) ----------------
// The fake agent only, with a Claude-shaped fake install where the chooser or a failure needs Claude Code (tutor-helpers.ts). A window whose
// HOME is its own folder shows the Learn-only login command as "$HOME/userdata/…" on every machine. The clock's words in a picture (a
// session's start, the item panel's last reading) are set to one fixed time while it is taken.

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const TUTOR = { LEARN_E2E_SETTINGS: '' }; // the reader's right panel at its default, 튜터 (helpers.launch seeds 정보 for the other specs)
const tutorInput = (page: Page) => page.getByTestId('tutor-input');

/** The clock's words on screen — a session's start ("오늘 오전 2:38"), the item panel's last reading — at one time of today for the picture. */
async function fixClock(page: Page): Promise<void> {
  await page.locator('[data-testid="tutor-session-head"] .m, [data-testid="reading-line"]').evaluateAll((els) => {
    for (const e of els) e.textContent = (e.textContent ?? '').replace(/(오전|오후)(\s)\d{1,2}:\d{2}/, '오전$29:31');
  });
}

/** `shoot` with the PDF canvases hidden, as in the reader scenes (the comment at CANVASES_OFF): paper-100's text is drawn with the system's font. */
async function shootT1a(page: Page, name: string, opts: Parameters<typeof shoot>[2] = {}): Promise<void> {
  await shoot(page, name, { ...opts, style: opts.style === undefined ? CANVASES_OFF : `${opts.style} ${CANVASES_OFF}` });
}

/** A tutor scene in both themes, its clock fixed. */
async function shootBoth(page: Page, name: string, opts: Parameters<typeof shoot>[2] = {}): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(page, theme);
    await fixClock(page);
    await shootT1a(page, `${name}-${theme}`, opts);
  }
}

/** The conversation column scrolled to its top (the session's head line, the first question), or `target` brought to its middle. */
async function logTo(page: Page, target?: ReturnType<Page['locator']>): Promise<void> {
  if (target === undefined) await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = 0));
  else await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** A tour window with paper-100 imported (its body read) and open, the panel on 튜터; `consent`: the fake agent chosen, an empty session. */
async function tutorTour(dir: string, opts: { env?: Record<string, string>; consent?: boolean; file?: string; title?: string } = {}): Promise<Session & { itemId: string }> {
  const s = await launchTour(dir, { ...TUTOR, ...opts.env });
  const [paper] = await importPaths(s.page, [opts.file ?? PAPER]);
  await openItem(s.page, opts.title ?? 'paper-100');
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  if (opts.consent !== false) {
    await consentAndChoose(s.page, 'fake');
    await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  }
  return Object.assign(s, { itemId: paper!.id });
}

/** No tooltip is open (one a click left on its button closes once the pointer is parked). */
async function noTooltip(page: Page): Promise<void> {
  await page.mouse.move(1439, 899);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
}

/** A question typed into the composer and sent with ↩ (the focus there starts the agent first). */
async function sendQuestion(page: Page, text: string): Promise<void> {
  await tutorInput(page).focus();
  await page.keyboard.insertText(text);
  await expect(tutorInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}

test('T1a tutor: the consent card, 나중에 and the tutor off, the chooser — Claude Code in its five states, opened again over the fake in use, searching again', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const npm = path.join(home, 'npm');
  const install = (layout: Parameters<typeof installFakeAgents>[1]) => {
    fs.rmSync(npm, { recursive: true, force: true });
    return installFakeAgents(npm, layout);
  };
  const bin = install({ cli: null, adapter: null });
  const s = await tutorTour(home, { env: { HOME: home, LEARN_AGENT_SEARCH_PATH: bin }, consent: false });
  const { app, page } = s;
  const claude = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
  const flag = claude.getByTestId('agent-flag');
  try {
    // The card (tutor--2-consent), then 나중에: the tutor off for this run (tutor--2-consent-later).
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    await shootBoth(page, 'tutor-consent');
    await page.getByTestId('tutor-consent-later').click();
    await expect(page.getByTestId('tutor-off')).toBeVisible();
    await noTooltip(page);
    await shootBoth(page, 'tutor-off');
    await page.getByTestId('tutor-turn-on').click();
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();

    // Claude Code's five states (tutor--3-agents-states, -none, -blocked): what the search finds, read again by 다시 찾기 or 다시 확인.
    const states: Array<[string, string, Parameters<typeof installFakeAgents>[1] | null, 'research' | 'recheck']> = [
      ['missing', '설치 안 됨', null, 'research'],
      ['adapter', '연결 도구 필요', { cli: '2.1.318', adapter: null }, 'research'],
      ['old', '지원하지 않는 버전', { cli: '2.1.300', adapter: '0.103.0' }, 'recheck'],
      ['login', '로그인 필요', { cli: '2.1.318', adapter: '0.103.0', script: 'login' }, 'recheck'],
      ['ready', '준비됨', { cli: '2.1.318', adapter: '0.103.0' }, 'recheck'],
    ];
    for (const [name, words, layout, how] of states) {
      if (layout !== null) {
        install(layout);
        await page.getByTestId(how === 'research' ? 'agent-research' : 'agent-recheck').click();
      }
      await expect(flag).toHaveText(words);
      await expect(page.getByTestId('agent-searching')).toHaveCount(0);
      await noTooltip(page);
      for (const theme of THEMES) {
        await setTheme(page, theme);
        await shootT1a(page, `tutor-chooser-${name}-${theme}`);
      }
    }
    await expect(claude.getByRole('radio')).toBeChecked();

    // The fake started, then 에이전트 고르기… again from the composer's agent menu (tutor--3-backend-fake): the fake's band over the
    // chooser, the fake checked in its own group, 시작 says so.
    await page.getByTestId('agent-dev-group').getByTestId('agent-row').click();
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await page.getByTestId('tutor-agent').click();
    await page.getByTestId('tutor-agent-choose').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await expect(page.getByTestId('tutor-fake-band')).toBeVisible();
    await expect(page.getByTestId('agent-dev-group').getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('agent-start')).toHaveText('가짜 에이전트로 시작');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await noTooltip(page);
    await shootBoth(page, 'tutor-chooser-fake');

    // 다시 찾기 that takes long (tutor--3-agents-searching-rows): the line, the rows kept under it, every control off. The read never
    // answers here, so this is the window's last picture.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('tutor:agents');
      ipcMain.handle('tutor:agents', () => new Promise(() => {}));
    });
    await page.getByTestId('agent-research').click();
    await expect(page.getByTestId('agent-searching')).toHaveText('에이전트를 찾는 중…');
    await expect(page.getByTestId('agent-research')).toBeDisabled();
    await noTooltip(page);
    await shootBoth(page, 'tutor-chooser-searching');
  } finally {
    await app.close();
  }
});

test('T1a tutor: an empty session, a passage attached, an answer coming, the answer with its cites, the sent list, the agent menu, 중지함, 최신으로', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page } = s;
  try {
    // The new empty session under the fake's band (tutor--4-empty, tutor--3-backend-fake).
    await shootBoth(page, 'tutor-empty');

    // A passage of page 1 attached, its mark on the page, and a question typed (tutor--4-attach…).
    await attachPassage(page);
    await tutorInput(page).focus();
    await page.keyboard.insertText('이 문장은 어떤 구조를 말하나요?');
    await shootBoth(page, 'tutor-attached');

    // ↩: the question goes with its passage; the answer coming, held at the end of its first cite (tutor--5-conversation). The hold is on the
    // text, not on a count of main's batched pieces (which varies from run to run: the picture moved by 552 px once).
    const hold = await holdAnswerAtText(app, ']]');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', 'streaming');
    await expect(answer.getByTestId('tool-chip')).toHaveText(['붙인 것 확인', '목차 확인', '1–2쪽 읽음']);
    // The first cite is drawn while the answer comes: it is checked only when the turn ends (확인 중), and no later cite is there yet.
    await expect(answer.getByTestId('cite-chip')).toHaveCount(1);
    await expect(answer.getByTestId('cite-chip')).toContainText('확인 중');
    await expect(page.getByTestId('tutor-stop')).toBeVisible();
    await shootBoth(page, 'tutor-streaming');
    await hold.release();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    await expect(answer.getByTestId('cite-chip')).toHaveText(['1쪽 ¶1', '2쪽']); // the fake's first cite names a paragraph (spec 7.6)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    // The answer with its cites, the passage in the question's bubble (tutor--6-citation): the column at its top.
    await logTo(page);
    await shootBoth(page, 'tutor-answer');

    // The sent-scope line's list, open.
    const scope = page.getByTestId('tutor-question').getByTestId('sent-scope');
    await scope.click();
    await expect(page.getByTestId('sent-scope-list')).toBeVisible();
    await noTooltip(page);
    await shootBoth(page, 'tutor-scope-list');
    await scope.click();
    await expect(page.getByTestId('sent-scope-list')).toHaveCount(0);

    // The agent menu over the composer (tutor--menu-agent): the fake checked, Claude Code (not installed here) off with its state.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.getByTestId('tutor-agent').click();
      await expect(page.getByTestId('tutor-agent-menu')).toBeVisible();
      await noTooltip(page);
      await fixClock(page);
      await shootT1a(page, `tutor-agent-menu-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('tutor-agent-menu')).toHaveCount(0);
    }

    // 중지: an answer that waits after its first sentence, stopped — what came stays, 중지함 under it (tutor--8-stopped).
    await nextFakeScript(s.page, s.app, 'permission-pending');
    await sendQuestion(page, '천천히 답해 주세요.');
    await expect(answer.last().getByTestId('tutor-answer-text')).toHaveText('첫 문장만 보낸 뒤 기다리는 표본 답입니다.');
    await page.keyboard.press('Escape');
    await expect(answer.last()).toHaveAttribute('data-status', 'stopped');
    await expect(answer.last().getByTestId('tutor-ended')).toHaveText('중지함');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shootBoth(page, 'tutor-stopped');

    // 최신으로 (tutor--5-scrolled): scrolled up while a long answer came, it stays once the answer has ended, unread text below it.
    await nextFakeScript(s.page, s.app, 'slow');
    await sendQuestion(page, '더 길게 설명해 주세요.');
    const log = page.getByTestId('tutor-log');
    await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 15_000 }).toBeGreaterThan(600);
    await log.evaluate((el) => void (el.scrollTop = 0));
    await expect(page.getByTestId('tutor-latest')).toBeVisible();
    await expect(answer.last()).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await log.evaluate((el) => void (el.scrollTop = 480));
    await expect(page.getByTestId('tutor-latest')).toBeVisible();
    await shootBoth(page, 'tutor-latest');
  } finally {
    await app.close();
  }
});

test('T1a tutor: cites it did not read with the notice, the reground turn, an answer in Markdown, and a PDF without text', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page } = s;
  try {
    await importPaths(page, [path.join(FIXTURES, 'no-text.pdf')]);
    // An answer that cites the attached page without reading it (it read the two after it) and one past the end: 출처 없음, and the
    // notice with 원문 근거로 다시 묻기.
    await tutorFakeScript(app, 'unverified');
    await attachPassage(page);
    await sendQuestion(page, '이 문장은 무슨 뜻인가요?');
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', 'complete');
    await expect(answer.getByTestId('cite-chip')).toHaveText(['2쪽 ¶1', '3쪽', '출처 없음', '출처 없음', '출처 없음']); // the fake's 'unverified' cites a paragraph of the read page and one past the page's last (T1b Task 12)
    await expect(page.getByTestId('tutor-reground')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // The answer's first lines with its chips, then its end with the notice.
    await logTo(page);
    await shootBoth(page, 'tutor-unverified');
    await logTo(page, page.getByTestId('tutor-reground'));
    await shootBoth(page, 'tutor-unverified-notice');

    // 원문 근거로 다시 묻기: a new turn that reads page 1 first, verified; the notice before it keeps its title (tutor--6-reground).
    await nextFakeScript(s.page, s.app, 'answer');
    await page.getByTestId('tutor-reground').click();
    await expect(answer).toHaveCount(2);
    await expect(page.getByTestId('tutor-question').last().locator('.bubble p')).toHaveText('1쪽을 먼저 읽고 다시 답해 주세요.');
    await expect(answer.last()).toHaveAttribute('data-status', 'complete');
    await expect(answer.last().getByTestId('cite-chip')).toHaveText(['1쪽 ¶1', '2쪽']);
    await expect(page.getByTestId('tutor-reground')).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await noTooltip(page);
    // The turn that asked again in the middle: the first answer's notice, its title alone, above it.
    await logTo(page, page.getByTestId('tutor-question').last());
    await shootBoth(page, 'tutor-reground');

    // An answer in the tutor's small Markdown, in a new session (tutor--5-msg-doc): a heading, bold and code, lists with cites, a quote.
    await page.getByTestId('tutor-new-session').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await nextFakeScript(page, app, 'markdown');
    await sendQuestion(page, '정리해 주세요.');
    await expect(answer.last()).toHaveAttribute('data-status', 'complete');
    await expect(answer.last().locator('pre')).toHaveCount(1);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await noTooltip(page);
    await logTo(page);
    await shootBoth(page, 'tutor-markdown');

    // A PDF without text (tutor--4-text-empty): the notice over its empty session, which says only what is true.
    await backFromReader(page);
    await openItem(page, 'no-text');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await expect(page.getByTestId('tutor-no-text')).toBeVisible();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await shootBoth(page, 'tutor-notext');
  } finally {
    await app.close();
  }
});

test('T1a tutor failures: offline, before the answer, during it, a tool Learn turned off; Claude Code\'s login, at the tutor\'s 320 too, and not ready', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page } = s;
  const failure = page.getByTestId('tutor-failure');
  /** The question back in the composer is let go of before the next one. */
  const clearComposer = async () => {
    await tutorInput(page).fill('');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  };
  try {
    // Offline: nothing sent, the question back in the composer (tutor--8-failure).
    await tutorNetwork(app, 'offline');
    await sendQuestion(page, '연결이 없을 때 묻습니다.');
    await expect(failure).toHaveAttribute('data-code', 'OFFLINE');
    await expect(tutorInput(page)).toHaveValue('연결이 없을 때 묻습니다.');
    await shootBoth(page, 'tutor-fail-offline');
    await tutorNetwork(app, null);
    await clearComposer();

    // Before any answer: the agent stopped (tutor--8-failure-exited).
    await nextFakeScript(s.page, s.app, 'fail-before');
    await sendQuestion(page, '답하기 전에 멈출 질문입니다.');
    await expect(failure.getByTestId('tutor-failure-title')).toHaveText('가짜 에이전트가 답하기 전에 멈췄습니다');
    await expect(tutorInput(page)).toHaveValue('답하기 전에 멈출 질문입니다.');
    await shootBoth(page, 'tutor-fail-before');
    await clearComposer();

    // During the answer: the part that came, cut, and 다시 보내기 (tutor--8-failure-agent).
    await nextFakeScript(s.page, s.app, 'fail-mid');
    await sendQuestion(page, '도중에 끊길 질문입니다.');
    const answer = page.getByTestId('tutor-answer');
    await expect(answer.last()).toHaveAttribute('data-status', 'failed');
    await expect(answer.last().getByTestId('tutor-resend')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shootBoth(page, 'tutor-fail-during');

    // A tool Learn turned off: the turn stopped, 에이전트 고르기… (tutor--8-failure-lockdown).
    await nextFakeScript(s.page, s.app, 'lockdown');
    await sendQuestion(page, '목록을 보여 주세요.');
    await expect(answer.last().getByTestId('tutor-failure')).toHaveAttribute('data-code', 'AGENT_LOCKDOWN');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shootBoth(page, 'tutor-fail-lockdown');
  } finally {
    await app.close();
  }

  // Claude Code whose login lapsed (a Claude-shaped fake that says so only when asked): the command, as the chooser has it (tutor--8-failure-login).
  const home = tourHome(testInfo.outputPath('login'));
  const bin = installFakeAgents(path.join(home, 'npm'), { cli: '2.1.318', adapter: '0.103.0', script: 'login-silent' });
  const c = await tutorTour(home, { env: { HOME: home, LEARN_AGENT_SEARCH_PATH: bin }, consent: false });
  try {
    await consentAndChoose(c.page, 'claude');
    await expect(c.page.getByTestId('tutor-empty')).toBeVisible();
    await sendQuestion(c.page, '로그인이 풀린 뒤의 질문입니다.');
    const login = c.page.getByTestId('tutor-failure');
    await expect(login.getByTestId('tutor-failure-title')).toHaveText('Claude Code 로그인이 필요합니다', { timeout: 30_000 });
    await expect(login.getByTestId('tutor-failure-copy-text')).toHaveText(/^CLAUDE_CONFIG_DIR="\$HOME\/userdata\/Tutor\/agents\/claude"\s*claude auth login$/);
    await expect(c.page.getByTestId('tutor-agent')).toHaveText('Claude Code · 로그인 필요');
    await shootBoth(c.page, 'tutor-fail-login');

    // Logged in again in a terminal: ↩ checks Claude Code again and asks; a conversation. Then the login lapses once more (the agent
    // that answered gone, so the next start runs the new install): in a 1000 window the tutor is at its 320 with the conversation and
    // the command under it (tutor--5-width-320, tutor--8-failure-login-w320).
    const npm = path.join(home, 'npm');
    const reinstall = async (layout: Parameters<typeof installFakeAgents>[1]) => {
      fs.rmSync(npm, { recursive: true, force: true });
      installFakeAgents(npm, layout);
      await tutorKillAgent(c.app);
      await expect.poll(async () => (await tutorProcesses(c.app)).count).toBe(0);
    };
    await reinstall({ cli: '2.1.318', adapter: '0.103.0', script: 'answer' });
    await tutorInput(c.page).focus();
    await c.page.keyboard.press('Enter');
    await expect(c.page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await reinstall({ cli: '2.1.318', adapter: '0.103.0', script: 'login-silent' });
    await sendQuestion(c.page, '로그인이 다시 풀린 뒤의 질문입니다.');
    await expect(login.getByTestId('tutor-failure-title')).toHaveText('Claude Code 로그인이 필요합니다', { timeout: 30_000 });
    await expect(login).toBeInViewport();
    const width = async (w: number) => {
      await (await mainWindow(c.app)).evaluate((win, w) => win.setContentSize(w, 900), w);
      await expect.poll(() => c.page.evaluate(() => innerWidth)).toBe(w);
    };
    await width(1000);
    await expect.poll(async () => Math.round((await c.page.getByTestId('inspector-panel').boundingBox())?.width ?? 0)).toBe(320);
    await expect(login).toBeInViewport();
    await shootBoth(c.page, 'tutor-narrow-1000');

    // The connection tool gone: a question in a new session — one that says nothing of logins, as the scene is about the tool —
    // checks Claude Code again, which is not ready: a notice before the answer with 에이전트 고르기…, the agent button in its warning
    // tone with the state (tutor--8-failure-notready).
    await width(1440);
    await reinstall({ cli: '2.1.318', adapter: null });
    await c.page.getByTestId('tutor-new-session').click();
    await expect(c.page.getByTestId('tutor-empty')).toBeVisible();
    await tutorInput(c.page).fill('');
    await sendQuestion(c.page, '연결 도구를 지운 뒤의 질문입니다.');
    await expect(login.getByTestId('tutor-failure-title')).toHaveText('Claude Code가 준비되지 않았습니다', { timeout: 30_000 });
    await expect(login.getByRole('button', { name: '에이전트 고르기…' })).toBeVisible();
    await expect(c.page.getByTestId('tutor-agent')).toHaveText('Claude Code · 연결 도구 필요');
    await expect(login).toBeInViewport();
    await shootBoth(c.page, 'tutor-fail-notready');
  } finally {
    await c.app.close();
  }
});

test('T1a tutor: the waiting line — a question in another tab while the first tab\'s answer comes', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page } = s;
  try {
    await importPaths(page, [path.join(FIXTURES, 'long-outline.pdf')]);
    // The first tab's answer: one sentence, then it waits (it never ends while the pictures are taken).
    await nextFakeScript(page, app, 'permission-pending');
    await sendQuestion(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer').getByTestId('tutor-answer-text')).toHaveText('첫 문장만 보낸 뒤 기다리는 표본 답입니다.');
    // Another tab: its question waits above the composer, held in it (tutor--8-failure-busy).
    await backFromReader(page);
    await openItem(page, 'long-outline');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await sendQuestion(page, '이 논문의 결론은 무엇인가요?');
    await expect(page.getByTestId('tutor-waiting')).toBeVisible();
    await expect(tutorInput(page)).toHaveAttribute('readonly');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shootBoth(page, 'tutor-fail-busy');
  } finally {
    await app.close();
  }
});

test('T1a sessions: the reader\'s 세션 pane empty, then by day with the tab\'s row, a row named in place; the library\'s 세션 section', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page, itemId } = s;
  const row = (id: string) => page.locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);
  const libraryDates = () => [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)];
  try {
    const [outline] = await importPaths(page, [path.join(FIXTURES, 'long-outline.pdf')]);
    // ⌥⌘5 with no session yet (tutor--9-sessions-empty).
    await runMenuAccelerator(app, 'reader.showSessions');
    await expect(page.getByTestId('reader-sessions-empty')).toBeVisible();
    await shootBoth(page, 'sessions-empty');

    // Sessions of three days (tutor--9-sessions): two of 2026. 10. 12., one of yesterday, and today's, asked now and shown by the tab.
    // The dates come from the page: the renderer runs in the app's TZ (launchTour's Seoul), the test process in the runner's own (UTC on CI), and
    // "yesterday 16:52" or "2026. 10. 12. 09:00" computed here would fall on another day in Seoul.
    const [yesterday, october] = await page.evaluate(() => {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      y.setHours(16, 52, 0, 0);
      return [y.toISOString(), new Date(2026, 9, 12, 9, 0).toISOString()];
    });
    await seedSessions(app, { itemId, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1, startedAt: october!, questions: ['그림 6-2는 어떻게 읽나요?', '연습 문제 3번 풀이가 맞는지 봐 주세요'] });
    const [older] = (await seedSessions(app, { itemId, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 1, startedAt: yesterday!, questions: ['6.3절을 다섯 줄로 요약해 주세요'] })).conversationIds;
    const asked = await askViaApi(page, { itemId, conversationId: null, text: '‘각 단계 배율의 곱’이 무슨 뜻인가요?', reader: { ...READER_100, pageIndex: 40 } });
    if ('busyWith' in asked) throw new Error('the question waited for another answer');
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    await expect(page.getByTestId('reader-sessions').getByTestId('session-group')).toHaveCount(3);
    await row(asked.conversationId).click();
    await expect(row(asked.conversationId)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await noTooltip(page);
    await logTo(page);
    await shootBoth(page, 'sessions-days');

    // ↩ on a row names it in place (tutor--9-sessions, the row being renamed).
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await row(asked.conversationId).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('session-name-input')).toBeFocused();
      await fixClock(page);
      await shootT1a(page, `sessions-rename-${theme}`, { keepPointer: true });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('session-name-input')).toHaveCount(0);
    }

    // ⌘⌫ on yesterday's row while the tutor shows the tab's session: the undo toast stands beside the tutor, at the reader's
    // corner, clear of the composer. Shot at once (it closes 5 s after it first paints). The blur, the clock and the shot may take longer than
    // that on a slow runner, so the toast is waited out and the row is brought back through the API, as the trash scene does.
    const toast = page.getByTestId('session-undo');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await row(older!).focus();
      await runMenuAccelerator(app, 'item.trash');
      await expect(toast).toContainText('세션을 삭제했습니다');
      await expect(row(older!)).toHaveCount(0);
      // The focus that went to the next row would bring its tooltip to the picture.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await noTooltip(page);
      await fixClock(page);
      await shootT1a(page, `tutor-toast-undo-${theme}`);
      await expect(toast).toHaveCount(0, { timeout: 12_000 });
      expect(await page.evaluate((id) => window.learn.sessions.restore({ conversationId: id }), older!)).toMatchObject({ ok: true });
      await expect(row(older!)).toHaveCount(1);
      await expect(page.locator('[data-pane="toasts"] .toast')).toHaveCount(0);
    }

    // The library's 세션 section (tutor--1-mode-info-library): the items talked about last, each with its newest sessions.
    await seedSessions(app, { itemId: outline!.id, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1, questions: ['초록을 한국어로 정리해 주세요', '그림 3은 무엇을 보여 주나요?'] });
    await backFromReader(page);
    await expect(page.getByTestId('library-sessions')).toBeVisible();
    await expect(page.getByTestId('library-sessions').getByTestId('session-row')).toHaveCount(5); // paper-100's newest three, long-outline's two
    await noTooltip(page);
    await shootBoth(page, 'library-sessions', { mask: libraryDates() });
  } finally {
    await app.close();
  }
});

test('T1a narrow windows: the tutor narrowed at 1040, folded at 980, and shown at 960 with the sidebar folded', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { app, page, itemId } = s;
  const size = async (width: number) => {
    await (await mainWindow(app)).evaluate((w, width) => w.setContentSize(width, 900), width);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
  };
  const shell = (attr: 'data-sidebar' | 'data-inspector') => page.getByTestId('shell').getAttribute(attr);
  try {
    const asked = await askViaApi(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: { ...READER_100, pageIndex: 40 } });
    if ('busyWith' in asked) throw new Error('the question waited for another answer');
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    await expect(page.getByTestId('tutor-answer').getByTestId('cite-chip')).toHaveText(['41쪽 ¶1', '42쪽']);

    // 1040 (tutor--10-narrow-shrunk): 240 + 360 + 440 — the tutor narrower, the reader at its least.
    await size(1040);
    await expect.poll(async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0)).toBe(360);
    await logTo(page);
    await shootBoth(page, 'tutor-narrow-1040');
    // 980 (tutor--10-narrow): too narrow for the tutor's 320, which folds; the sidebar stays.
    await size(980);
    await expect.poll(() => shell('data-inspector')).toBe('hidden');
    expect(await shell('data-sidebar')).toBe('shown');
    await shootBoth(page, 'tutor-narrow-980');
    // 960, the smallest window, the tutor shown on demand (tutor--10-narrow-960): the sidebar folds for it.
    await size(960);
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => shell('data-inspector')).toBe('shown');
    await expect.poll(() => shell('data-sidebar')).toBe('hidden');
    await logTo(page);
    await shootBoth(page, 'tutor-narrow-960');
  } finally {
    await app.close();
  }
});

// M8a (spec 13 ①–⑥): the video reader v2 in light and dark. The picture of the video itself is encoded by the machine's ffmpeg (Debian and
// Ubuntu differ), so the video element is hidden while a picture is taken: its box, the sentence drawn over it, the controls and the
// transcript stay compared. A playing video's scrubber and clock move, so they are masked there.
const VIDEO_OFF = '[data-testid="video"] { visibility: hidden !important; }';
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const LECTURE_EN = path.join(FIXTURES, 'lecture-60s.en.vtt');
const seekVideo = (page: Page, ms: number) => page.evaluate((m) => void (document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = m / 1000), ms);
const videoAtTime = (page: Page, ms: number) => expect.poll(async () => Math.abs(((await page.evaluate(() => window.__learnVideo!.state()))?.timeMs ?? -1e9) - ms)).toBeLessThan(300);
const videoNow = (page: Page) => page.evaluate(() => window.__learnVideo!.state());

// The right panel stands beside a video since M8b: its dates move, so the scenes mask them as the PDF reader's do.
test('M8a video reader: no subtitles, a sentence while it plays, 자막 ▾ and 속도 ▾ open, the transcript search, the keyboard\'s row', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const style = VIDEO_OFF;
  const field = page.getByTestId('transcript-search').getByRole('searchbox');
  try {
    const lecture = fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), home, TOUR_VIDEO_BYTES.h264);
    const [item] = await importPaths(page, [lecture]);
    await openItem(page, 'lecture-60s');
    await expect.poll(async () => (await videoNow(page))?.status).toBe('ready');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await shoot(page, `m8a-video-nosubs-${theme}`, { style, mask: panelMasks(page) });
      await page.getByTestId('subtitles-menu').click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shoot(page, `m8a-video-menu-none-${theme}`, { style, mask: panelMasks(page) });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      // esc gives the keyboard focus back to 자막 ▾, whose tooltip then opens over the next theme's picture: let it go first.
      await page.evaluate(() => void (document.activeElement as HTMLElement | null)?.blur());
      await expect(page.getByRole('tooltip')).toHaveCount(0);
    }
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [LECTURE_KO, LECTURE_EN] });
    expect(attached.ok).toBe(true);
    await expect(page.getByTestId('subtitles-menu')).toHaveText('한국어');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      // Playing from 0.5 s: the first sentence lasts long enough that the picture is taken inside it, whatever the load.
      await seekVideo(page, 500);
      await videoAtTime(page, 500);
      await page.getByTestId('video-stage').focus();
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoNow(page))?.paused).toBe(false);
      await expect.poll(async () => (await videoNow(page))?.cueText ?? '').toContain('세포막');
      await shoot(page, `m8a-video-playing-${theme}`, { style, mask: [page.getByTestId('video-scrubber'), page.getByTestId('video-time'), ...panelMasks(page)] });
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoNow(page))?.paused).toBe(true);

      await seekVideo(page, 1000);
      await videoAtTime(page, 1000);
      await page.getByTestId('subtitles-menu').click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shoot(page, `m8a-video-menu-subtitles-${theme}`, { style, mask: panelMasks(page) });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await page.getByTestId('video-speed').click();
      await expect(page.getByRole('menu', { name: '재생 속도' })).toBeVisible();
      await shoot(page, `m8a-video-menu-speed-${theme}`, { style, mask: panelMasks(page) });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: '재생 속도' })).toHaveCount(0);

      await field.fill('칼슘 펌프');
      await expect(page.getByTestId('transcript-count')).toHaveText('2개');
      await shoot(page, `m8a-video-transcript-match-${theme}`, { style, mask: panelMasks(page) });
      await field.fill('없는말');
      await expect(page.getByTestId('transcript-empty')).toBeVisible();
      await shoot(page, `m8a-video-transcript-nomatch-${theme}`, { style, mask: panelMasks(page) });
      await field.fill('');
      await field.press('Escape');

      // The keyboard's row, two below the one that is current: the pointer rests before the keys and stays for the picture.
      await seekVideo(page, 12_000);
      await videoAtTime(page, 12_000);
      await page.mouse.move(1439, 899);
      await page.locator('[data-testid="cue-row"][data-index="3"]').focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('[data-testid="cue-row"]:focus')).toHaveCount(1);
      await shoot(page, `m8a-video-transcript-cursor-${theme}`, { style, keepPointer: true, mask: panelMasks(page) });
      await page.evaluate(() => void (document.activeElement as HTMLElement | null)?.blur());
    }
  } finally {
    await s.app.close();
  }
});

test('M8a video reader: the stage mode, the 1024 window, and the video that cannot be played in it', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const { app, page } = s;
  const style = VIDEO_OFF;
  try {
    const lecture = fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), home, TOUR_VIDEO_BYTES.h264);
    const unplayable = fixedSizeCopy(path.join(FIXTURES, 'sample-mpeg4part2.mp4'), home, TOUR_VIDEO_BYTES.mpeg4);
    const [item] = await importPaths(page, [lecture, unplayable]);
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [LECTURE_KO] });
    expect(attached.ok).toBe(true);
    await openItem(page, 'lecture-60s');
    await expect.poll(async () => (await videoNow(page))?.status).toBe('ready');
    const size = (w: number, h: number) => mainWindow(app).then((win) => win.evaluate((x, [cw, ch]) => x.setContentSize(cw!, ch!), [w, h] as const));
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seekVideo(page, 4000);
      await videoAtTime(page, 4000);
      await page.getByTestId('video-fullscreen').click();
      await expect.poll(() => stageState(app)).toMatchObject({ stage: true, fullScreen: true, pending: false });
      await page.mouse.move(700, 300);
      await expect.poll(async () => (await videoNow(page))?.cueText ?? '').toContain('인지질');
      // The stage fills the screen the run has; the pointer rests inside it, on the bar.
      await shoot(page, `m8a-video-stage-${theme}`, { style, keepPointer: true, mask: panelMasks(page) });
      await page.getByTestId('video-stage').focus();
      await page.keyboard.press('Escape');
      await expect.poll(() => stageState(app)).toMatchObject({ stage: false, fullScreen: false, pending: false });
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight].join('x'))).toBe('1440x900');
    }
    const room = await displayRoom(app); // a 1024 wide display leaves a pixel less than 1024
    const narrow = Math.min(1024, room.width);
    await size(narrow, Math.min(768, room.height));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeGreaterThanOrEqual(narrow - 2); // Xvfb at 1024 takes a pixel for a frame
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seekVideo(page, 1000);
      await videoAtTime(page, 1000);
      await shoot(page, `m8a-video-w1024-${theme}`, { style, mask: panelMasks(page) });
    }
    await page.locator('[data-testid="tab"][data-item-id="library"]').click();
    await openItem(page, 'sample-mpeg4part2');
    await expect(page.getByTestId('video-error')).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await shoot(page, `m8a-video-unplayable-w1024-${theme}`);
    }
  } finally {
    await app.close();
  }
});

test('M8a library: a video\'s 자막 line and the time rows of its 본문 일치, with two subtitles and with one; the scope menu naming subtitles', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const field = page.getByTestId('search-field').locator('input');
  const dates = () => [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)];
  const matches = page.getByTestId('matches-section');
  try {
    const dir = path.join(home, 'two');
    fs.mkdirSync(dir, { recursive: true });
    const lecture = fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), home, TOUR_VIDEO_BYTES.h264);
    const second = fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), dir, TOUR_VIDEO_BYTES.h264);
    const renamed = path.join(dir, '분자생물학 강의 02.mp4');
    fs.renameSync(second, renamed);
    fs.appendFileSync(renamed, '2'); // other bytes, or the import asks about a duplicate
    const [one, two] = await importPaths(page, [lecture, renamed]);
    const attach = async (itemId: string, paths: string[]) => {
      const r = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId, paths });
      expect(r.ok).toBe(true);
    };
    await attach(one!.id, [LECTURE_KO]);
    const cue = (text: string) => `1\n01:05:12,000 --> 01:05:15,000\n${text}\n`;
    const ko2 = path.join(dir, 'b.ko.srt');
    const pt2 = path.join(dir, 'b.pt-BR.srt');
    fs.writeFileSync(ko2, cue('ATP 없이는 칼슘 펌프가 칼슘 이온을 세포 밖으로 내보내지 못합니다.'));
    fs.writeFileSync(pt2, cue('ATP: a bomba de cálcio leva os íons de cálcio para fora da célula.'));
    await attach(two!.id, [ko2, pt2]);
    await chooseScope(page, '정보와 본문');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await field.fill('');
      await rowByTitle(page, 'lecture-60s').click();
      await expect(page.locator('[data-testid="file-row"][data-field="subtitles"]')).toBeVisible();
      await shoot(page, `m8a-panel-subtitles-${theme}`, { mask: dates() });
      await field.fill('칼슘 펌프');
      await rowByTitle(page, 'lecture-60s').click();
      await expect(matches.getByTestId('matches-count')).toHaveText('문장 2개');
      await shoot(page, `m8a-panel-time-rows-${theme}`, { mask: dates() });
      await field.fill('ATP');
      await rowByTitle(page, '분자생물학 강의 02').click();
      await expect(matches.getByTestId('matches-count')).toHaveText('문장 2개');
      await shoot(page, `m8a-panel-time-rows-two-${theme}`, { mask: dates() });
      await field.fill('');
    }
    await scopeButton(page).click();
    await expect(scopeMenu(page)).toBeVisible();
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await shoot(page, `m8a-scope-menu-${theme}`, { mask: dates() });
    }
    await page.keyboard.press('Escape');
    await chooseScope(page, '정보');
  } finally {
    await s.app.close();
  }
});


// ---- M8b (spec 15 ①–⑥): the audio reader, the tutor and the sidebar's sessions beside a time reader, the frame, the library's audio row -------
// The fake agent only. The video's own picture is encoded by the machine's ffmpeg: the video element, the chip's thumbnail and the bubble's
// picture are hidden while a picture is taken (their boxes stay compared). The audio's file is stretched to one size (TOUR_AUDIO_BYTES).
const LECTURE_MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
/** A video's or an audio's clock set (the audio's element has its own test id). */
const seekMedia = (page: Page, ms: number) =>
  page.evaluate((m) => void (document.querySelector<HTMLMediaElement>('[data-testid="video"], [data-testid="audio"]')!.currentTime = m / 1000), ms);
const FRAME_PICTURES_OFF = `${VIDEO_OFF} .passage-chip img.thumb, .bubble-passage img { visibility: hidden !important; }`;

/** A time reader's tab of the tour: `file` imported with its Korean subtitles, opened and ready, the consent given and the fake agent chosen when `tutor`. */
async function timeTour(testInfo: { outputPath(...p: string[]): string }, kind: 'video' | 'audio', opts: { tutor: boolean }): Promise<Session & { itemId: string; home: string }> {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home, ...(opts.tutor ? TUTOR : {}) });
  const file = kind === 'video' ? fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), home, TOUR_VIDEO_BYTES.h264) : fixedSizeCopy(LECTURE_MP3, home, TOUR_AUDIO_BYTES.mp3);
  const [item] = await importPaths(s.page, [file]);
  const attached = await s.page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [LECTURE_KO] });
  expect(attached.ok).toBe(true);
  await openItem(s.page, 'lecture-60s');
  await expect.poll(async () => (await videoNow(s.page))?.status).toBe('ready');
  await expect(s.page.getByTestId('transcript-search')).toBeEnabled();
  if (opts.tutor) {
    await consentAndChoose(s.page, 'fake');
    await runMenuCommand(s.app, 'view.inspectorTutor');
    await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  }
  return Object.assign(s, { itemId: item!.id, home });
}

test('M8b audio reader: playing a one-line sentence beside its item panel, and the narrow window', async ({}, testInfo) => {
  const s = await timeTour(testInfo, 'audio', { tutor: false });
  const { page } = s;
  try {
    const stage = page.getByTestId('audio-stage');
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seekMedia(page, 500);
      await videoAtTime(page, 500);
      await stage.focus();
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoNow(page))?.paused).toBe(false);
      await expect(page.getByTestId('audio-line')).toContainText('세포막');
      // The stage's keyboard ring is not the picture's subject: the focus leaves it once the key has been taken.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await shoot(page, `m8b-audio-playing-${theme}`, { mask: [page.getByTestId('video-scrubber'), page.getByTestId('video-time'), ...panelMasks(page)] });
      await stage.focus();
      await page.keyboard.press('k');
      await expect.poll(async () => (await videoNow(page))?.paused).toBe(true);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    }
    await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(960, 900));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await seekMedia(page, 1000);
      await videoAtTime(page, 1000);
      await shoot(page, `m8b-audio-w960-${theme}`, { mask: [page.getByTestId('video-scrubber'), page.getByTestId('video-time'), ...panelMasks(page)] });
    }
  } finally {
    await s.app.close();
  }
});

for (const kind of ['video', 'audio'] as const) {
  test(`M8b ${kind}: the tutor beside a time reader — an empty session, the panel folded, a conversation with its chips, the cites it did not read, the sessions list`, async ({}, testInfo) => {
    const s = await timeTour(testInfo, kind, { tutor: true });
    const { app, page, itemId } = s;
    const style = FRAME_PICTURES_OFF;
    const both = async (name: string, opts: Parameters<typeof shoot>[2] = {}) => {
      for (const theme of THEMES) {
        await setTheme(page, theme);
        await fixClock(page);
        await shoot(page, `${name}-${theme}`, { style, ...opts });
      }
    };
    try {
      // The tutor mode of a time reader: an empty session beside the sidebar's transcript.
      await seekMedia(page, 0);
      await videoAtTime(page, 0);
      await both(`m8b-${kind}-tutor-empty`);

      // The right panel folded by the reader's toolbar toggle.
      const toggle = page.getByTestId('video-toolbar').getByTestId('inspector-toggle');
      await toggle.click();
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
      await noTooltip(page);
      await both(`m8b-${kind}-panel-folded`);
      await toggle.click();
      await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'shown');

      // A question: the answer with its 대본 읽음 chip and time chips.
      await sendQuestion(page, '세포막은 무엇인가요?');
      const answer = page.getByTestId('tutor-answer').last();
      await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
      await expect(answer.locator('[data-cite="go"]')).toHaveCount(2);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await noTooltip(page);
      await logTo(page);
      await both(`m8b-${kind}-tutor-answer`);

      // Cites the tutor did not read: 출처 없음, the notice and its question asked again.
      await nextFakeScript(page, app, 'unverified');
      await sendQuestion(page, '이 부분을 다시 설명해 주세요.');
      await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
      await expect(page.getByTestId('tutor-answer').last().locator('[data-cite="none"]')).toHaveCount(2);
      await expect(page.getByTestId('tutor-unverified')).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await noTooltip(page);
      await both(`m8b-${kind}-tutor-unverified`);

      // The sidebar's 세션 list of the recording: sessions of two days.
      const october = await page.evaluate(() => new Date(2026, 9, 12, 9, 0).toISOString());
      await seedSessions(app, { itemId, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 0, startedAt: october, questions: ['세포막의 구조를 알려 주세요', '0:30의 설명을 다시 알려 주세요'] });
      await runMenuAccelerator(app, 'reader.showSessions');
      await expect(page.getByTestId('reader-nav-sessions')).toBeChecked();
      await expect(page.getByTestId('reader-sessions').getByTestId('session-group')).toHaveCount(2);
      await noTooltip(page);
      await both(`m8b-${kind}-sessions`);
    } finally {
      await app.close();
    }
  });
}

test('M8b video: 지금 화면 붙이기 — its chip, the bubble with its picture and time, the sent line with its list', async ({}, testInfo) => {
  const s = await timeTour(testInfo, 'video', { tutor: true });
  const { page } = s;
  const style = FRAME_PICTURES_OFF;
  const both = async (name: string, opts: Parameters<typeof shoot>[2] = {}) => {
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await fixClock(page);
      await shoot(page, `${name}-${theme}`, { style, ...opts });
    }
  };
  try {
    await seekMedia(page, 12_000);
    await videoAtTime(page, 12_000);
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('[data-testid="video"]')!; return !v.seeking && v.readyState >= 2; })).toBe(true);
    await page.getByTestId('attach-frame').click();
    await expect(page.locator('[data-testid="passage-chip"][data-kind="frame"]')).toHaveAttribute('data-at-ms', '12000');
    await tutorInput(page).focus();
    await page.keyboard.insertText('이 화면의 그림은 무엇인가요?');
    await noTooltip(page);
    await both('m8b-frame-chip');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await expect(page.getByTestId('bubble-frame')).toHaveAttribute('data-loaded', '');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await noTooltip(page);
    await logTo(page);
    await both('m8b-frame-bubble');
    const scope = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
    await scope.click();
    await expect(page.getByTestId('sent-scope-list').last()).toBeVisible();
    await noTooltip(page);
    await both('m8b-frame-sent-list');
  } finally {
    await s.app.close();
  }
});

test('M8b library: an audio row beside a video, its item panel with the length and the subtitles', async ({}, testInfo) => {
  const home = tourHome(testInfo.outputPath());
  const s = await launchTour(home, { HOME: home });
  const page = s.page;
  const dates = () => [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)];
  try {
    const video = fixedSizeCopy(path.join(FIXTURES, 'lecture-60s.mp4'), home, TOUR_VIDEO_BYTES.h264);
    const audio = fixedSizeCopy(LECTURE_MP3, home, TOUR_AUDIO_BYTES.mp3);
    const [, item] = await importPaths(page, [video, audio]);
    const attached = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [LECTURE_KO] });
    expect(attached.ok).toBe(true);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.locator(`[data-testid="item-row"][data-item-id="${item!.id}"]`).click();
      await expect(page.getByTestId('inspector-head')).toContainText('오디오');
      await expect(page.locator('[data-testid="file-row"][data-field="subtitles"]')).toBeVisible();
      await shoot(page, `m8b-library-audio-${theme}`, { mask: dates() });
    }
  } finally {
    await s.app.close();
  }
});

// ---- T1b (Task 20): the basket, the region tool, the materials row and the `@` picker, an answer across materials, the paragraph mark, the search chips,
// the transcript's marks, the palette's sessions, the session lists, the narrow windows and the consent card (spec 15 ① – ⑪, both themes). The states are
// the ones the E2E specs stage (tutor-basket, tutor-region, tutor-materials, tutor-paragraphs, tutor-search, palette-sessions, tutor-layout); what a state
// does is those specs', what it looks like is the picture's. Every state also passes axe (spec 17). A picture shows the pdf canvases, the video and the
// pictures of regions and screens hidden, as the other tutor scenes do: their pixels are the system's fonts and the machine's encoder.

const T1B_OFF = `${CANVASES_OFF} ${VIDEO_OFF} .passage-chip img.thumb, .bubble-passage img { visibility: hidden !important; }`;
const passageChips = (page: Page) => page.getByTestId('passage-chip');
const lastAnswer = (page: Page) => page.locator('[data-testid="tutor-answer"]:visible').last();
const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const shownSession = async (page: Page): Promise<string | null> => {
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  return (await convo.count()) === 0 ? null : await convo.getAttribute('data-conversation-id');
};

/** A state in both themes: `subject` brought into view in its own scroll box first, `before` run after each theme is set (a state a theme change redraws). */
async function t1bBoth(page: Page, name: string, o: { subject?: Locator; keepPointer?: boolean; before?: () => Promise<void>; mask?: Locator[]; style?: string } = {}): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(page, theme);
    await o.before?.();
    await fixClock(page);
    await o.subject?.first().scrollIntoViewIfNeeded();
    await nextFrame(page);
    await shoot(page, `t1b-${name}-${theme}`, { style: o.style ? `${T1B_OFF}\n${o.style}` : T1B_OFF, ...(o.keepPointer === true ? { keepPointer: true } : {}), ...(o.mask ? { mask: o.mask } : {}) });
  }
}

/** The tooltip of `target` in both themes: the pointer comes from elsewhere so the tooltip's own delay runs, and stays for the picture. */
async function t1bHover(page: Page, name: string, target: Locator): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(page, theme);
    await page.mouse.move(2, 2);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(async () => {
      await target.hover();
      await expect(page.getByRole('tooltip')).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await fixClock(page);
    await nextFrame(page);
    await shoot(page, `t1b-${name}-${theme}`, { style: T1B_OFF, keepPointer: true });
  }
  await page.mouse.move(1439, 899);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
}

/** The page's text cut into the words that can be selected one by one (four letters or more). */
async function wordsOf(page: Page, pageIndex: number): Promise<Array<{ from: number; to: number }>> {
  const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), pageIndex);
  return [...text.matchAll(/[^\s]{4,}/g)].map((m) => ({ from: m.index!, to: m.index! + m[0].length })).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to);
}
async function selectIn(page: Page, pageIndex: number, from: number, to: number): Promise<void> {
  await page.evaluate(async ([p, f, t]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(p!, f!, t!);
  }, [pageIndex, from, to] as const);
}
/** The selection is taken off the page once the chip is in the basket (it would show in the picture). */
async function dropSelection(page: Page): Promise<void> {
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(page.getByTestId('selection-popup')).toHaveCount(0);
}
async function emptyBasket(page: Page): Promise<void> {
  for (let n = await passageChips(page).count(); n > 0; n--) {
    await passageChips(page).first().getByTestId('passage-remove').click();
    await expect(passageChips(page)).toHaveCount(n - 1);
  }
}
const blurFocus2 = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
/**
 * After ↩ closed a passage's panel: the chip's body takes the focus back a frame later (PassageChips' close), and that keyboard focus
 * opens the chip's tooltip at once. Let the focus go only once it is there; a blur sent before that frame found nothing to blur, and
 * the focus that came after it kept the tooltip in the picture (the same race as t1b-shots, Mac run 47842265195, 88721a4).
 */
async function blurChipBody2(page: Page, body: Locator): Promise<void> {
  await expect(body).toBeFocused();
  await blurFocus2(page);
}
/**
 * A citation press outlines its page for CITE_FLASH_MS (1.5 s), then takes the outline off. A picture taken under load can come later
 * than that: on 2026-12-08 the outline went between the theme change and the dark picture, and the scroll to it waited 30 s. Once the
 * press is seen to outline a page, the picture holds that page's outline until `releasePageOutline`.
 */
async function holdPageOutline(page: Page): Promise<void> {
  await page.locator('.pdfViewer').evaluate((viewer) => {
    const el = viewer.querySelector<HTMLElement>('.page.cite-page');
    if (el === null) throw new Error('the page outline was gone before it could be held');
    const w = window as unknown as { __learnOutlineHold?: MutationObserver };
    w.__learnOutlineHold?.disconnect();
    const hold = new MutationObserver(() => {
      if (!el.classList.contains('cite-page')) el.classList.add('cite-page');
    });
    hold.observe(el, { attributes: true, attributeFilter: ['class'] });
    w.__learnOutlineHold = hold;
  });
}
async function releasePageOutline(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __learnOutlineHold?: MutationObserver };
    w.__learnOutlineHold?.disconnect();
    delete w.__learnOutlineHold;
  });
}

/** A point of page `n` in the page's own space (points of an A4 page, y up) as a point of the window. */
async function pagePoint(page: Page, n: number, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox())!;
  return { x: box.x + (x * box.width) / 595, y: box.y + ((842 - y) * box.height) / 842 };
}
async function dragRegion(page: Page, n: number, from: [number, number], to: [number, number], o: { release?: boolean } = {}): Promise<void> {
  const a = await pagePoint(page, n, ...from);
  const b = await pagePoint(page, n, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  if (o.release !== false) await page.mouse.up();
}
async function attachRegion(page: Page, n: number, from: [number, number], to: [number, number]): Promise<void> {
  const before = await passageChips(page).count();
  await page.getByTestId('attach-region').click();
  await expect(page.getByTestId('region-bar')).toBeVisible();
  await dragRegion(page, n, from, to);
  await expect(passageChips(page)).toHaveCount(before + 1);
  await expect(page.getByTestId('region-bar')).toHaveCount(0);
}

/** The library of eight materials of mockup ③ in a tour window (1440 × 900, deterministic), the home PDF open on a new empty session. */
async function materialsTour(dir: string): Promise<Session & { ids: Awaited<ReturnType<typeof atMaterials>>['ids'] }> {
  const s = await launchTour(dir, TUTOR);
  const scene = await atMaterials({ outputPath: (...p: string[]) => path.join(dir, ...p) }, { session: s });
  return Object.assign(s, { ids: scene.ids });
}

test('T1b ① ②: the basket — chips with their marks, a chip\'s tooltip, the question panel and its counter, a chip that asks, eight chips that scroll and the ninth refused; the region tool — its bar, a drag, the regions\' marks, the bubble that carries what asks', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath());
  const { page, app } = s;
  const panel = page.getByTestId('passage-question');
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const first = (await wordsOf(page, 0))[0]!;
    const second = (await wordsOf(page, 1))[0]!;
    await selectIn(page, 0, first.from, first.to);
    await expect(passageChips(page)).toHaveCount(1);
    await selectIn(page, 1, second.from, second.to);
    await expect(passageChips(page)).toHaveCount(2);
    await dropSelection(page);
    await blurFocus2(page);
    await t1bBoth(page, 'basket-two', { subject: passageChips(page) });
    await expectNoSeriousA11y(page, 'tour: two numbered chips');
    await t1bHover(page, 'basket-chip-tooltip', passageChips(page).first().getByTestId('passage-chip-body'));

    await passageChips(page).nth(1).getByTestId('passage-chip-body').click();
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('passage-question-input')).toBeFocused();
    await t1bBoth(page, 'basket-question-panel', { subject: panel, keepPointer: true });
    const long = '이 가정이 왜 필요한지 설명해 주세요. '.repeat(10).slice(0, 185);
    await page.keyboard.insertText(long);
    await expect(page.getByTestId('passage-question-input')).toHaveValue(long);
    await expect(panel).toContainText('185/200');
    await t1bBoth(page, 'basket-question-count', { subject: panel, keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the question panel at 185 of 200');
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await blurChipBody2(page, passageChips(page).nth(1).getByTestId('passage-chip-body'));
    await t1bBoth(page, 'basket-chip-asks', { subject: passageChips(page) });

    // Eight chips of long labels scroll in their four rows; the ninth is refused with its line, which stands three seconds.
    await emptyBasket(page);
    for (let i = 0; i < 8; i++) {
      const from = 100 + i * 120;
      await selectIn(page, 1, from, from + 44);
      await expect(passageChips(page)).toHaveCount(i + 1);
    }
    await dropSelection(page);
    await blurFocus2(page);
    const area = page.getByTestId('passage-chips');
    await expect.poll(() => area.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await area.evaluate((el) => void (el.scrollTop = 0));
    await t1bBoth(page, 'basket-scroll', { subject: area });
    const ninth = (await wordsOf(page, 2))[3]!;
    await selectIn(page, 2, ninth.from, ninth.to);
    const line = page.getByTestId('basket-refused');
    await expect(line).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
    await dropSelection(page);
    // The refusal's line stands three seconds: it is asked for again before each picture (the same ninth selection refused again).
    await t1bBoth(page, 'basket-refused', {
      subject: line,
      before: async () => {
        if ((await line.count()) === 0) await selectIn(page, 2, ninth.from, ninth.to);
        await expect(line).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
        await dropSelection(page);
      },
    });
    await expect(line).toHaveCount(0, { timeout: 8_000 });
    await expectNoSeriousA11y(page, 'tour: the basket full');
    await emptyBasket(page);

    // The region tool (page 1 shown again: the ninth selection was on page 3): the guide bar, a rectangle in the middle of a drag, two regions and a span on one page, the question panel of a region.
    const field = page.getByTestId('pdf-page-field');
    await field.fill('1');
    await field.press('Enter');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', '1');
    await expect(page.locator('.pdfViewer .page[data-page-number="1"] canvas')).toBeVisible();
    await page.getByTestId('attach-region').click();
    const bar = page.getByTestId('region-bar');
    await expect(bar).toHaveText('붙일 영역을 끌어서 고르세요 · ↩ 보이는 쪽 전체 · esc 취소');
    await page.mouse.move(2, 2);
    await t1bBoth(page, 'region-bar', { subject: bar, keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the region mode is on');
    await dragRegion(page, 1, [120, 700], [380, 520], { release: false });
    await expect(page.getByTestId('region-rect')).toBeVisible();
    await t1bBoth(page, 'region-drag', { keepPointer: true });
    await page.mouse.up();
    await expect(passageChips(page)).toHaveCount(1);
    await expect(passageChips(page).getByTestId('passage-thumb')).toBeVisible();
    await attachRegion(page, 1, [320, 480], [560, 330]);
    const word = (await wordsOf(page, 0))[3]!;
    await selectIn(page, 0, word.from, word.to);
    await expect(passageChips(page)).toHaveCount(3);
    await dropSelection(page);
    await blurFocus2(page);
    await t1bBoth(page, 'region-marks', { subject: passageChips(page) });
    await expectNoSeriousA11y(page, 'tour: two regions and a span on one page');
    await passageChips(page).first().getByTestId('passage-chip-body').click();
    await expect(panel).toBeVisible();
    await t1bBoth(page, 'region-question-panel', { subject: panel, keepPointer: true });
    await page.keyboard.insertText('이 그림은 무엇을 보여 주나요?');
    await page.keyboard.press('Enter');
    await expect(passageChips(page).first()).toContainText('‘이 그림은 무엇을 보여 주나요?’');
    await blurChipBody2(page, passageChips(page).first().getByTestId('passage-chip-body'));

    // Sent: the bubble carries the passages with what asks; the sent line says what went and its list is open.
    await tutorInputFocus(page);
    await page.keyboard.insertText('세 가지를 함께 설명해 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await blurFocus2(page);
    await logTo(page);
    await noTooltip(page);
    await t1bBoth(page, 'basket-sent-bubble', { subject: page.getByTestId('tutor-question').first() });
    await expectNoSeriousA11y(page, 'tour: the sent bubble with its passages');
    const scope = page.getByTestId('tutor-question').first().getByTestId('sent-scope');
    await scope.click();
    await expect(page.getByTestId('sent-scope-list')).toBeVisible();
    await noTooltip(page);
    await t1bBoth(page, 'basket-sent-list', { subject: page.getByTestId('sent-scope-list') });
    expect(app).toBeDefined();
  } finally {
    await s.app.close();
  }
});

/** The text area focused (the first focus starts the agent). */
async function tutorInputFocus(page: Page): Promise<void> {
  await tutorInput(page).focus();
  await expect(tutorInput(page)).toBeFocused();
}

test('T1b ③: the @ picker — the query, the recent list, the rows that cannot be taken, none, five; the materials row (pending, five), its chips\' tooltips and rings, a material in the trash and one deleted', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { page, ids } = s;
  const note = page.getByTestId('material-note');
  try {
    await t1bBoth(page, 'materials-empty-session', { subject: page.getByTestId('tutor-empty') });
    await typeInComposer(page, '@세포');
    await expect(picker(page)).toBeVisible();
    await expect(options(page)).toHaveCount(6);
    await t1bBoth(page, 'picker-query', { subject: picker(page), keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the @ picker with rows');
    await clearComposer(page);
    await typeInComposer(page, '@');
    await expect(options(page)).toHaveCount(8);
    await t1bBoth(page, 'picker-recent', { subject: picker(page), keepPointer: true });
    await clearComposer(page);

    await typeInComposer(page, '이 강의와 함께 @세포');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await clearComposer(page);
    await typeInComposer(page, '@세포');
    await expect(options(page)).toHaveCount(6);
    for (const [name, id] of [['same-file', ids.copy], ['missing', ids.gone]] as const) await t1bHover(page, `picker-tip-${name}`, optionOf(page, id));
    await expectNoSeriousA11y(page, 'tour: the picker with the disabled rows');
    await page.mouse.move(2, 2);
    await clearComposer(page);
    await blurFocus2(page);
    await t1bBoth(page, 'materials-pending', { subject: page.getByTestId('materials-row') });
    await expectNoSeriousA11y(page, 'tour: the materials row with a pending material');

    await typeInComposer(page, '@없는낱말');
    await expect(note).toHaveText('맞는 자료가 없습니다');
    await t1bBoth(page, 'picker-none', { subject: picker(page), keepPointer: true });
    await clearComposer(page);
    for (const [q, id] of [['@세포막 강의 녹음', ids.audio], ['@세포 신호 전달', ids.review], ['@신호 증폭', ids.model]] as const) {
      await typeInComposer(page, q);
      await cursorTo(page, id);
      await page.keyboard.press('Tab');
      await expect(picker(page)).toHaveCount(0);
    }
    await typeInComposer(page, '@');
    await expect(note).toHaveText('자료는 다섯 개까지 더할 수 있습니다');
    await t1bBoth(page, 'picker-full', { subject: picker(page), keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the picker with five materials');
    await clearComposer(page);
    await blurFocus2(page);
    await expect(mchips(page)).toHaveCount(5);
    await t1bBoth(page, 'materials-five', { subject: page.getByTestId('materials-row') });
    // The four waiting materials taken out again (the session is still new and empty), so the next session starts from A alone.
    for (const key of ['E', 'D', 'C', 'B']) {
      await chipOf(page, key).getByTestId('material-remove').click();
      await expect(chipOf(page, key)).toHaveCount(0);
    }
    await expect(mchips(page)).toHaveCount(0); // A alone shows no row

    // A session of two materials: the tooltips of A's and B's chips, the rings from the text area by ⇧⇥, a material in the trash and one deleted for good.
    const conversationId = await sessionWithLecture(page, ids);
    await blurFocus2(page);
    await t1bHover(page, 'materials-chip-tooltip', chipOf(page, 'B').getByTestId('material-chip-body'));
    await t1bHover(page, 'materials-home-tooltip', chipOf(page, 'A').getByTestId('material-chip-body'));
    await composer(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeFocused();
    await t1bBoth(page, 'materials-focus-remove', { subject: page.getByTestId('materials-row'), keepPointer: true });
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toBeFocused();
    await t1bBoth(page, 'materials-focus-body', { subject: page.getByTestId('materials-row'), keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the materials row with two materials');
    await blurFocus2(page);
    await composer(page).focus();
    await typeInComposer(page, '@세포 신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await expect(chipOf(page, 'C')).toBeVisible();
    await askInComposer(page, '리뷰와 함께 묻습니다.');
    await trashItems(page, [ids.review]);
    await expect(chipOf(page, 'C')).toHaveAttribute('data-state', 'trashed');
    await blurFocus2(page);
    await t1bHover(page, 'materials-trashed', chipOf(page, 'C').getByTestId('material-chip-body'));
    await expectNoSeriousA11y(page, 'tour: the materials row with a material in the trash');
    expect(await page.evaluate((id) => window.learn.library.purge({ itemIds: [id], collectionIds: [] }), ids.review)).toMatchObject({ ok: true });
    await expect(chipOf(page, 'C')).toHaveAttribute('data-state', 'purged');
    await t1bHover(page, 'materials-deleted', chipOf(page, 'C').getByTestId('material-chip-body'));
    await expectNoSeriousA11y(page, 'tour: the materials row with a deleted material');
    expect(await shownSession(page)).toBe(conversationId);
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await s.app.close();
  }
});

/** The review as B and the lecture as C of the new session, waiting for the first question. */
async function addReviewAndLecture(page: Page, ids: Awaited<ReturnType<typeof materialsTour>>['ids']): Promise<void> {
  for (const [q, id] of [['@신호 전달 리뷰', ids.review], ['@세포막 강의', ids.lecture]] as const) {
    await typeInComposer(page, q);
    await cursorTo(page, id);
    await page.keyboard.press('Enter');
    await clearComposer(page);
  }
}

test('T1b ④: an answer across three materials — keyed chips and their tooltips, 확인 중 while it comes, a material taken out, the reasons of the chips with no source, the notice and the bubble that reads again', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { app, page, ids } = s;
  try {
    await addReviewAndLecture(page, ids);
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const word = (await wordsOf(page, 0))[0]!;
    await selectIn(page, 0, word.from, word.to);
    await expect(passageChips(page)).toHaveCount(1);
    await dropSelection(page);
    await blurFocus2(page);
    await expect(passageChips(page).first().getByTestId('material-badge')).toHaveText('A');
    await t1bBoth(page, 'multi-basket-keyed-chip', { subject: passageChips(page) });
    await emptyBasket(page);

    await tutorFakeScript(app, 'materials');
    const conversationId = await askInComposer(page, '자료를 하나씩 읽어 주세요.');
    const answer = lastAnswer(page);
    const chip = (key: string) => answer.locator(`[data-testid="cite-chip"][data-key="${key}"]`);
    await expect(chip('B')).toHaveAttribute('data-cite', 'go');
    await expect(chip('C')).toHaveAttribute('data-cite', 'go');
    await blurFocus2(page);
    await logTo(page, answer);
    await t1bBoth(page, 'multi-answer', { subject: answer });
    await expectNoSeriousA11y(page, 'tour: an answer across three materials');
    await t1bHover(page, 'multi-cite-tooltip', chip('B'));
    await chip('B').focus();
    await expect(chip('B')).toBeFocused();
    await t1bBoth(page, 'multi-cite-focus', { subject: chip('B'), keepPointer: true });
    await blurFocus2(page);

    // B's chip brings B's tab to the front on the same session, the paragraph marked there.
    await chip('B').click();
    await expect(readerTab(page, ids.review)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownSession(page)).toBe(conversationId);
    await expect(page.getByTestId('cite-para').first()).toBeVisible();
    await t1bBoth(page, 'multi-open-b', { subject: page.getByTestId('cite-para'), keepPointer: true, before: async () => { if ((await page.getByTestId('cite-para').count()) === 0) await chip('B').click(); await expect(page.getByTestId('cite-para').first()).toBeVisible(); } });
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownSession(page)).toBe(conversationId);

    // While an answer comes the keyed chips say 확인 중 (the answer shown up to its first cite).
    await tutorFakeScript(app, 'materials');
    const hold = await holdAnswerAtText(app, ']]');
    await typeInComposer(page, '한 번 더 읽어 주세요.');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const checking = page.locator('[data-testid="tutor-answer"][data-status="streaming"] [data-testid="cite-chip"][data-cite="checking"]');
    await expect(checking.first()).toBeVisible();
    await blurFocus2(page);
    await t1bBoth(page, 'multi-checking', { subject: checking });
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);

    // B leaves: its older chip cannot be pressed and says why; the next answer's cites of it, of a key the session lacks and of a paragraph past the page's count are 출처 없음.
    await chipOf(page, 'B').getByTestId('material-remove').click();
    await expect(chipOf(page, 'B')).toHaveCount(0);
    const wasB = page.locator('[data-testid="tutor-answer"]:visible').nth(1).locator('[data-testid="cite-chip"][data-key="B"][data-para="1"]');
    await expect(wasB).toHaveAttribute('data-cite', 'lost');
    await t1bHover(page, 'multi-lost-chip', wasB);
    await tutorFakeScript(app, 'unverified');
    await askInComposer(page, '다시 읽어 주세요.');
    const doubt = lastAnswer(page);
    const gone = doubt.locator('[data-testid="cite-chip"][data-key="B"]');
    await expect(gone).toHaveAttribute('data-cite', 'none');
    await blurFocus2(page);
    await t1bHover(page, 'multi-tip-removed', gone);
    await t1bHover(page, 'multi-tip-no-key', doubt.locator('[data-testid="cite-chip"][data-key="F"]'));
    await t1bHover(page, 'multi-tip-outside-para', doubt.locator('[data-testid="cite-chip"][data-para="99"]').first());
    const notice = page.getByTestId('tutor-unverified').last();
    await expect(notice).toBeVisible();
    await blurFocus2(page);
    await t1bBoth(page, 'multi-unverified', { subject: notice });
    await expectNoSeriousA11y(page, 'tour: the notice of several materials');
    await notice.getByTestId('tutor-reground').click();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await blurFocus2(page);
    await t1bBoth(page, 'multi-reground', { subject: page.getByTestId('tutor-question').last() });
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await s.app.close();
  }
});

test('T1b ⑥: the search chips — done, its tooltip and a lead not read, running, found nothing, a long query, the limit, the sent list with what was found', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { app, page, ids } = s;
  try {
    await addReviewAndLecture(page, ids);
    await tutorFakeScript(app, 'search');
    await askInComposer(page, '세포 신호');
    let answer = lastAnswer(page);
    const found = answer.locator('[data-testid="tool-chip"][data-kind="search"]');
    await expect(found).toHaveCount(1);
    await expect.poll(async () => (await answer.getByTestId('cite-chip').evaluateAll((els) => els.map((e) => e.getAttribute('data-cite')))).includes('none')).toBe(true);
    await blurFocus2(page);
    await logTo(page, answer);
    await t1bBoth(page, 'search-done', { subject: found });
    await expectNoSeriousA11y(page, 'tour: the search chips');
    await t1bHover(page, 'search-tooltip', found);
    await t1bHover(page, 'search-lead-tooltip', answer.locator('[data-testid="cite-chip"][data-cite="none"][data-para]').first());
    await page.getByTestId('sent-scope').last().click();
    const list = page.getByTestId('sent-scope-list').last();
    await expect(list.getByTestId('sent-scope-found')).toHaveCount(1);
    await noTooltip(page);
    await t1bBoth(page, 'search-sent-list', { subject: list });
    await page.getByTestId('sent-scope').last().click();

    await askInComposer(page, '존재하지않는검색어');
    answer = lastAnswer(page);
    const none = answer.locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(none).toBeVisible();
    await blurFocus2(page);
    await t1bBoth(page, 'search-none', { subject: none });
    await askInComposer(page, '없는말'.repeat(50));
    const long = lastAnswer(page).locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(long).toHaveAttribute('data-cut', '');
    await blurFocus2(page);
    await t1bBoth(page, 'search-long', { subject: long });
    await askInComposer(page, '세포 신호 #search-11');
    const limit = lastAnswer(page).locator('[data-testid="tool-chip"][data-kind="searchLimit"]');
    await expect(limit).toBeVisible();
    await blurFocus2(page);
    await t1bHover(page, 'search-limit-tooltip', limit);

    await nextFakeScript(page, app, 'search');
    const hold = await holdAtTool(app, 'search_materials');
    await typeInComposer(page, '세포 신호');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const running = page.locator('[data-testid="tutor-answer"]:visible [data-testid="tool-chip"][data-kind="searching"]');
    await expect(running).toHaveCount(1);
    await blurFocus2(page);
    await t1bBoth(page, 'search-running', { subject: running });
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
  } finally {
    await s.app.close();
  }
});

test('T1b ⑤: a paragraph chip and its mark — the chip, its tooltip, a paragraph across a hyphen marked as one, the mark fading, the page\'s outline where the paragraph no longer matches', async ({}, testInfo) => {
  const s = await tutorTour(testInfo.outputPath(), { file: path.join(FIXTURES, 'paragraphs.pdf'), title: 'paragraphs' });
  const { app, page, itemId } = s;
  try {
    await tutorFakeScript(app, 'passages');
    const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), 0);
    const start = text.indexOf('Because each step can amplify the one before it');
    const end = text.indexOf('that began it.') + 'that began it.'.length;
    expect(start).toBeGreaterThanOrEqual(0);
    await selectIn(page, 0, start, end);
    await expect(passageChips(page)).toHaveCount(1);
    await dropSelection(page);
    await sendQuestion(page, '이 문단을 설명해 주세요.');
    const chip = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="2"]').last();
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await expect(chip).toHaveText('1쪽 ¶2');
    await blurFocus2(page);
    await t1bBoth(page, 'para-chip', { subject: chip });
    await expectNoSeriousA11y(page, 'tour: a paragraph chip');
    await t1bHover(page, 'para-chip-tooltip', chip);
    await chip.click();
    await expect(page.getByTestId('cite-para')).toHaveCount(3);
    await expect(page.locator('.pdfViewer .page.cite-page'), 'the page is not outlined where the paragraph is marked').toHaveCount(0);
    await expectNoSeriousA11y(page, 'tour: a paragraph marked');
    // The mark stands three seconds: it is drawn again for the second theme; the fade is shown half way by holding the layer at half strength.
    await t1bBoth(page, 'para-one-column', {
      subject: page.getByTestId('cite-para'), keepPointer: true,
      before: async () => {
        if ((await page.getByTestId('cite-para').count()) === 0) await chip.click();
        await expect(page.getByTestId('cite-para')).toHaveCount(3);
        await page.locator('.pdfViewer .cite-para-layer').evaluate((el) => {
          el.style.transition = 'none';
          el.style.opacity = '1';
        });
      },
    });
    await expect(page.getByTestId('cite-para')).toHaveCount(0, { timeout: 8_000 });
    await t1bBoth(page, 'para-fading', {
      subject: page.getByTestId('cite-para'), keepPointer: true,
      before: async () => {
        await chip.click();
        await expect(page.getByTestId('cite-para')).toHaveCount(3);
        await page.locator('.pdfViewer .cite-para-layer').evaluate((el) => {
          el.style.transition = 'none';
          el.style.opacity = '0.5';
        });
      },
    });
    await expect(page.getByTestId('cite-para')).toHaveCount(0, { timeout: 8_000 });

    // The stored text of the page written again: the paragraph no longer matches, so the page's outline stands in place of a false mark.
    await replacePageText(app, { sha256: await shaOf(page, itemId), pageIndex: 0, text: 'Z'.repeat(2_000) });
    await sendQuestion(page, '다시 한 번 설명해 주세요.');
    const again = page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-page="1"][data-para="2"]').first();
    await again.click();
    await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(1);
    await expect(page.getByTestId('cite-para')).toHaveCount(0);
    await t1bBoth(page, 'para-fallback', {
      subject: page.locator('.pdfViewer .page.cite-page'), keepPointer: true,
      before: async () => {
        await again.click();
        await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(1);
        await holdPageOutline(page);
      },
    });
    await releasePageOutline(page);
    await expectNoSeriousA11y(page, 'tour: the page outlined in place of a paragraph');
  } finally {
    await s.app.close();
  }
});

test('T1b ⑨: a video\'s transcript — three rows marked beside the current one and the bar, the chip of a run and its panel, the bar while an answer comes, two screens in the basket; an audio\'s 지금 문장 붙이기', async ({}, testInfo) => {
  const s = await timeTour(testInfo, 'video', { tutor: true });
  const { app, page } = s;
  const row = (n: number) => page.locator(`[data-testid="cue-row"][data-index="${n}"]`);
  const bar = page.getByTestId('transcript-attach');
  const marked = page.locator('[data-testid="cue-row"][aria-selected="true"]');
  try {
    await expect(bar).toHaveText('문장 붙이기');
    await row(1).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked).toHaveCount(3);
    await expect(row(0)).toHaveAttribute('data-current', 'true');
    await t1bBoth(page, 'cues-mark-beside-current', { subject: marked, keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: three rows marked');
    await t1bHover(page, 'cues-bar-tooltip', bar);
    await bar.click();
    await expect(passageChips(page)).toHaveCount(1);
    const body = passageChips(page).first().getByTestId('passage-chip-body');
    await expect(body).toContainText('0:04–0:15');
    await blurFocus2(page);
    await t1bBoth(page, 'cues-chip-in-composer', { subject: passageChips(page) });
    await expectNoSeriousA11y(page, 'tour: the cues chip in the composer');
    await body.click();
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await t1bBoth(page, 'cues-question-panel', { subject: page.getByTestId('passage-question'), keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the question panel of a run of sentences');
    await page.keyboard.insertText('이 대목은 왜 이렇게 설명하나요?');
    await page.keyboard.press('Enter');
    await expect(body).toContainText('‘이 대목은 왜 이렇게 설명하나요?’');
    await blurChipBody2(page, body);
    await t1bBoth(page, 'cues-chip-asked', { subject: passageChips(page) });

    // The bar is off while an answer comes, and says why.
    await tutorFakeScript(app, 'hang');
    await tutorInput(page).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    await expect(bar).toHaveAttribute('aria-disabled', 'true');
    await blurFocus2(page);
    await t1bHover(page, 'cues-bar-answering-tooltip', bar);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await tutorFakeScript(app, 'answer');

    // Two screens: two numbered chips, each with its time (their thumbnails are hidden in the picture).
    for (const [seconds, count] of [[12, 1], [20, 2]] as const) {
      await seekVideo(page, seconds * 1000);
      await videoAtTime(page, seconds * 1000);
      await page.getByTestId('attach-frame').click();
      await expect(passageChips(page)).toHaveCount(count);
    }
    await expect(passageChips(page).nth(1).getByTestId('passage-thumb')).toBeVisible();
    await blurFocus2(page);
    await t1bBoth(page, 'video-two-frames', { subject: passageChips(page) });
    await expectNoSeriousA11y(page, 'tour: two screens in the basket');
    await emptyBasket(page);

    // 960 wide with the tutor folded: the bar is still there with three rows marked.
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(960, 900));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
    await expect(page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    await row(2).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked).toHaveCount(3);
    // The list follows the focused row after the resize and the two ⇧↓: let its scroll come to rest (two reads two frames apart agree),
    // or the picture catches it mid-way (CI 48730768579: the rows a few pixels off).
    await expect
      .poll(() => page.getByTestId('transcript').evaluate(async (el) => {
        const before = el.scrollTop;
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        return el.scrollTop === before;
      }))
      .toBe(true);
    await t1bBoth(page, 'cues-960-folded-marked', { keepPointer: true });
    await expectNoSeriousA11y(page, 'tour: the bar at 960 with the tutor folded and three rows marked');
  } finally {
    await s.app.close();
  }
});

test('T1b ⑨: an audio — 지금 문장 붙이기 in the menu and the chip the key makes', async ({}, testInfo) => {
  const s = await timeTour(testInfo, 'audio', { tutor: true });
  const { app, page } = s;
  try {
    await seekMedia(page, 1000);
    await videoAtTime(page, 1000);
    await expect.poll(async () => (await videoNow(page))?.cueText).not.toBeNull();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(true);
    await runMenuCommand(app, 'tutor.attach');
    await expect(passageChips(page)).toHaveCount(1);
    await expect(passageChips(page).first()).toHaveAttribute('data-kind', 'cues');
    await blurFocus2(page);
    await t1bBoth(page, 'audio-now-chip', { subject: passageChips(page) });
    await expectNoSeriousA11y(page, 'tour: the audio\'s sentence in the basket');
  } finally {
    await s.app.close();
  }
});

test('T1b ⑦: ⌘K with sessions — sessions alone, five sessions with the fake agent\'s labelled, the cursor on the row of several materials, the mixed scene (a material, a collection, a command, sessions, the search row), a long home at 1024, nothing found', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { app, page, ids } = s;
  const sessionRows = page.getByTestId('palette-session');
  const rowOf = (id: string) => page.locator(`[data-testid="palette-session"][data-conversation-id="${id}"]`);
  const openPalette = async (q: string) => {
    await runMenuCommand(app, 'app.palette');
    await page.getByTestId('palette-input').fill(q);
  };
  const closePalette = async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);
  };
  try {
    // Every session is of 2026. 10. 12.: a row of today would show the clock of the run.
    const october = await page.evaluate(() => new Date(2026, 9, 12, 9, 0).toISOString());
    const earlier = await page.evaluate(() => new Date(2026, 8, 3, 9, 0).toISOString());
    const one = async (o: Omit<Parameters<typeof seedSessions>[1], 'sessions' | 'messagesPerSession' | 'citationsPerAnswer'>) => (await seedSessions(app, { startedAt: october, ...o, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0 })).conversationIds[0]!;
    await one({ itemId: ids.home, agent: 'claude', questions: ['세포 신호를 세 줄로 정리해 주세요'] });
    await one({ itemId: ids.home, agent: 'claude', questions: ['신호 전달 경로가 궁금합니다'], searchable: ['세포 안에서 일어나는 일입니까'] });
    const c = await one({ itemId: ids.lecture, questions: ['세포막 강의 요약'] });
    const e = await one({ itemId: ids.home, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['세포 세 자료 비교'] });
    await one({ itemId: ids.home, agent: 'claude', questions: ['세포 지난 질문'], startedAt: earlier });
    await one({ itemId: ids.home, agent: 'claude', questions: ['증폭 배율은 어떻게 정해집니까'] });
    await libraryTab(page).click();

    await openPalette('배율');
    await expect(sessionRows).toHaveCount(1);
    await expect(page.getByTestId('palette-result')).toHaveCount(0);
    await t1bBoth(page, 'palette-sessions-only', { keepPointer: true, style: BEHIND_PALETTE });
    await expectNoSeriousA11y(page, 'tour: the palette with sessions alone');
    await closePalette();

    await openPalette('세포');
    await expect(sessionRows).toHaveCount(5);
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    await t1bBoth(page, 'palette-sessions-fake', { keepPointer: true, style: BEHIND_PALETTE });
    await expectNoSeriousA11y(page, 'tour: the palette with items, sessions and the search row');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
    await expect(rowOf(e)).toHaveAttribute('data-focused', 'true');
    await t1bBoth(page, 'palette-sessions-multi', { keepPointer: true, style: BEHIND_PALETTE });
    await page.keyboard.press('ArrowDown');
    await expect(rowOf(c)).toHaveAttribute('data-focused', 'true');
    await t1bBoth(page, 'palette-sessions-focus', { keepPointer: true, style: BEHIND_PALETTE });
    await closePalette();

    // The mixed scene: a material, a collection, a command and a session that hold one word, then the search row under a divider.
    await createCollection(page, '설정 모음');
    await one({ itemId: ids.home, agent: 'claude', questions: ['설정 화면은 어디에 있나요'] });
    await seedMetadata(page, ids.model, {}, '설정 가능한 증폭 모델');
    await openPalette('설정');
    await expect(page.locator('[data-testid="palette-item"][data-command-id="app.settings"]')).toBeVisible();
    await expect(page.getByTestId('palette-collection')).toHaveCount(1);
    await expect(page.getByTestId('palette-result')).toHaveCount(1);
    await expect(sessionRows).toHaveCount(1);
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    await t1bBoth(page, 'palette-mixed', { keepPointer: true, style: BEHIND_PALETTE });
    await expectNoSeriousA11y(page, 'tour: the palette with a material, a collection, a command, a session and the search row');
    await closePalette();

    // 1024 with a long home: the home gives way (about 168 px), 외 2개 and the day stay whole, the session's name keeps its share (N1).
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1024, 768));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(1024);
    await seedMetadata(page, ids.home, {}, '분자생물학 6장 · 신호 전달과 세포 안의 증폭 경로를 다루는 아주 긴 제목의 장 개요와 연습 문제 모음');
    await openPalette('세포 세 자료');
    await expect(sessionRows).toHaveCount(1);
    expect((await sessionRows.locator('.p-sub .ellipsis').boundingBox())!.width).toBeLessThanOrEqual(168.5);
    await t1bBoth(page, 'palette-sessions-1024', { keepPointer: true, style: BEHIND_PALETTE });
    await expectNoSeriousA11y(page, 'tour: the palette with a long session row at 1024');
    await closePalette();

    await openPalette('없는말없는말');
    await expect(page.getByTestId('palette-empty')).toBeVisible();
    await expect(sessionRows).toHaveCount(0);
    await t1bBoth(page, 'palette-sessions-none', { keepPointer: true, style: BEHIND_PALETTE });
    await expectNoSeriousA11y(page, 'tour: the palette with no result');
    await closePalette();
  } finally {
    await s.app.close();
  }
});

test('T1b ⑧: the session lists by material — the reader pane with a row of several materials and its tooltip, a recording\'s pane, the library\'s groups', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { app, page, ids } = s;
  try {
    const october = await page.evaluate(() => new Date(2026, 9, 12, 9, 0).toISOString());
    const older = await page.evaluate(() => new Date(2026, 8, 3, 9, 0).toISOString());
    const seeded = (o: Omit<Parameters<typeof seedSessions>[1], 'sessions' | 'messagesPerSession' | 'citationsPerAnswer'>) => seedSessions(app, { ...o, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0 }).then((r) => r.conversationIds[0]!);
    const t = await seeded({ itemId: ids.home, agent: 'fake', materials: [ids.review, ids.lecture], questions: ['세 자료를 함께 읽어 주세요'], startedAt: october });
    await seeded({ itemId: ids.home, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['다른 에이전트의 세 자료 질문'], startedAt: october });
    await seeded({ itemId: ids.home, agent: 'claude', questions: ['A만 있는 지난 질문'], startedAt: older });
    const rows = (group: string) => page.getByTestId(group).getByTestId('session-row');
    const rowIn = (group: string, id: string) => page.getByTestId(group).locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);
    await runMenuAccelerator(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(3);
    await blurFocus2(page);
    await t1bBoth(page, 'sessions-reader-multi', { subject: rows('reader-sessions') });
    await expectNoSeriousA11y(page, 'tour: the reader\'s session pane with sessions of three materials');
    await t1bHover(page, 'sessions-reader-multi-tip', rowIn('reader-sessions', t));
    await rowIn('reader-sessions', t).click();
    await expect(rowIn('reader-sessions', t)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownSession(page)).toBe(t);
    await t1bBoth(page, 'sessions-reader-selected', { subject: rows('reader-sessions') });

    // The lecture's tab lists the two sessions that hold it.
    await chipOf(page, 'C').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await videoReady(page);
    await runMenuAccelerator(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(2);
    await blurFocus2(page);
    await t1bBoth(page, 'sessions-time-reader', { subject: rows('reader-sessions') });
    await expectNoSeriousA11y(page, 'tour: a recording\'s session pane');

    // The library: one group per material, the several-material sessions under each of theirs.
    await libraryTab(page).click();
    const section = page.getByTestId('library-sessions');
    await expect(section.getByTestId('session-group')).toHaveCount(3);
    await blurFocus2(page);
    await t1bBoth(page, 'sessions-library-groups', { subject: section, mask: [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)] });
    await expectNoSeriousA11y(page, 'tour: the library\'s session section grouped by material');
  } finally {
    await s.app.close();
  }
});

test('T1b ⑩ ⑪: the full composer at the tutor\'s 380, 344 and 320 and 960 folded and shown; the consent card at 380 and 320 and the chooser at 344', async ({}, testInfo) => {
  const s = await materialsTour(testInfo.outputPath());
  const { app, page, ids } = s;
  const slot = async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0);
  const resizeTo = async (width: number, height = 900) => {
    await (await mainWindow(app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [width, height] as const);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(width);
  };
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    for (const [q, id] of [['@세포막 강의 녹음', ids.audio], ['@세포 신호 전달', ids.review], ['@신호 증폭', ids.model], ['@강의 04', ids.lecture4]] as const) {
      await typeInComposer(page, q);
      await cursorTo(page, id);
      await page.keyboard.press('Tab');
      await expect(picker(page)).toHaveCount(0);
    }
    await expect(mchips(page)).toHaveCount(5);
    for (const [i, w] of (await wordsOf(page, 0)).slice(0, 8).entries()) {
      await selectIn(page, 0, w.from, w.to);
      await expect(passageChips(page)).toHaveCount(i + 1);
    }
    await dropSelection(page);
    await blurFocus2(page);
    for (const [label, width, expected] of [['380', 1440, 380], ['344', 1024, 344], ['320', 1000, 320]] as const) {
      await resizeTo(width, width === 1440 ? 900 : 768);
      await expect.poll(slot).toBe(expected);
      await t1bBoth(page, `narrow-w${label}`, { subject: page.getByTestId('tutor-composer') });
      await expectNoSeriousA11y(page, `tour: the full composer at ${label}`);
      const box = (await page.getByTestId('tutor-composer').boundingBox())!;
      const panel = (await page.getByTestId('inspector-panel').boundingBox())!;
      expect(box.x + box.width, `the composer stays inside the panel at ${label}`).toBeLessThanOrEqual(panel.x + panel.width + 1);
    }
    await resizeTo(960, 768);
    await expect.poll(() => page.getByTestId('shell').getAttribute('data-inspector')).toBe('hidden');
    await t1bBoth(page, 'narrow-w960-folded', { subject: page.getByTestId('reader-toolbar') });
    await runMenuCommand(app, 'view.toggleInspector');
    await expect.poll(() => page.getByTestId('shell').getAttribute('data-inspector')).toBe('shown');
    await t1bBoth(page, 'narrow-w960-open', { subject: page.getByTestId('tutor-composer') });
    await expectNoSeriousA11y(page, 'tour: the full composer at 960 shown on demand');
  } finally {
    await s.app.close();
  }

  // ⑪ The consent card (a library that has not agreed) at 380 and 320, then the chooser at 344 with 연결 도구 whole.
  const t = await tutorTour(testInfo.outputPath('consent'), { consent: false });
  const cp = t.page;
  try {
    const card = cp.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    await t1bBoth(cp, 'consent-380', { subject: card });
    await expectNoSeriousA11y(cp, 'tour: the consent card at 380');
    await (await mainWindow(t.app)).evaluate((w) => w.setContentSize(1000, 900));
    await expect.poll(() => cp.getByTestId('inspector-panel').boundingBox().then((b) => Math.round(b?.width ?? 0))).toBe(320);
    await t1bBoth(cp, 'consent-320', { subject: card });
    await (await mainWindow(t.app)).evaluate((w) => w.setContentSize(1024, 900));
    await cp.getByTestId('tutor-consent-agree').click();
    await expect(cp.getByTestId('tutor-chooser')).toBeVisible();
    await expect(cp.getByTestId('agent-searching')).toHaveCount(0);
    await cp.getByTestId('agent-dev-group').getByTestId('agent-row').click();
    await blurFocus2(cp);
    await t1bBoth(cp, 'chooser-w344', { subject: cp.getByTestId('tutor-chooser') });
    await expectNoSeriousA11y(cp, 'tour: the agent chooser at 344');
  } finally {
    await t.app.close();
  }
});

/** What the M9a pictures hide: the PDF and thumbnail canvases, the video, the still-frame pictures (the cards' thumbnails). The annotation layers lie beside these, not inside. */
const M9A_OFF = `${CANVASES_OFF} ${VIDEO_OFF} .frame-thumb img, .passage-chip img.thumb, .bubble-passage img { visibility: hidden !important; }`;
/** The clock's words in the M9a pictures (a tooltip's save time, a session's start, the item panel's last reading) at one fixed time, as `fixClock` does. */
async function fixM9aClock(page: Page): Promise<void> {
  // Only the text nodes that hold a time are rewritten: a tooltip's label and key spans keep their markup.
  await page.locator('[role="tooltip"], [data-testid="tutor-session-head"] .m, [data-testid="reading-line"]').evaluateAll((els) => {
    const time = /(오전|오후)(\s)\d{1,2}:\d{2}/;
    for (const e of els) {
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
        if (time.test(n.nodeValue ?? '')) n.nodeValue = (n.nodeValue ?? '').replace(time, '오전$29:31');
      }
    }
  });
}

// ---- M9a (spec 18 ① – ⑨): the annotation screens, light and dark; the scenes are tests/e2e/m9a-scenes.ts's (the Mac evidence's m9a-shots takes the same) ----------------
for (const group of M9A_GROUPS) {
  test(`M9a ${group.id}: ${group.what}`, async ({}, testInfo) => {
    test.setTimeout(240_000);
    const s = await launchTour(testInfo.outputPath('tour'));
    try {
      await group.run({ app: s.app, page: s.page }, async (shot) => {
        for (const theme of THEMES) {
          await setSceneTheme(s.page, theme);
          await shot.before?.();
          await shot.check();
          if (shot.focus !== true) expect(await strayFocus(shot.page ?? s.page), 'no ring on a control nobody asked for').toEqual([]);
          const page = shot.page ?? s.page;
          if (shot.axe === true && theme === 'light') await expectNoSeriousA11y(page, `m9a ${shot.name}`);
          if (shot.transient === true) continue; // a flash is not a baseline
          await fixM9aClock(page);
          // The tour's own rules, as every other scene: no system-font PDF text, no encoded video frame, the dates and the item panel's moving words masked (or hidden behind a menu).
          // The annotation layers (SVG, the live canvas, the frame card's strokes) are not inside what is hidden.
          const style = shot.behindPalette === true ? `${BEHIND_PALETTE} ${M9A_OFF}` : M9A_OFF;
          await shoot(page, `m9a-${shot.name}-${theme}`, { style, ...(shot.behindPalette === true ? {} : { mask: [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)] }), ...(shot.keepPointer === true ? { keepPointer: true } : {}) });
        }
        await setSceneTheme(s.page, 'light');
      });
    } finally {
      await s.app.close();
    }
  });
}

// ---- M9b (spec 18 M9b ① – ⑤): the proposal cards, the consent sentence, the check questions in the notes and memos panes, the session menu; the scenes are tests/e2e/m9b-scenes.ts's (the Mac evidence's m9b-shots takes the same) ----------------
// The M9a rules: the canvases, video and still frames hidden, the dates and the item panel's moving words masked (or hidden behind a menu), the clock fixed.
// A scene's pictures are written once the owner allows M9b's baselines (P-16); until then a run with --update-snapshots=none fails them as missing.
for (const group of M9B_TOUR_GROUPS) {
  test(`M9b ${group.id}: ${group.what}`, async ({}, testInfo) => {
    test.setTimeout(240_000);
    const s = await launchTour(testInfo.outputPath('tour'));
    try {
      await group.run({ app: s.app, page: s.page }, async (shot) => {
        for (const theme of THEMES) {
          await setSceneTheme(s.page, theme);
          await shot.before?.();
          await shot.check();
          if (shot.focus !== true) expect(await strayFocus(shot.page ?? s.page), 'no ring on a control nobody asked for').toEqual([]);
          const page = shot.page ?? s.page;
          if (shot.axe === true && theme === 'light') await expectNoSeriousA11y(page, `m9b ${shot.name}`);
          if (shot.transient === true) continue;
          await fixM9aClock(page);
          const style = shot.behindPalette === true ? `${BEHIND_PALETTE} ${M9A_OFF}` : M9A_OFF;
          await shoot(page, `m9b-${shot.name}-${theme}`, { style, ...(shot.behindPalette === true ? {} : { mask: [page.locator('[data-testid="item-row"] [data-col="createdAt"]'), ...panelMasks(page)] }), ...(shot.keepPointer === true ? { keepPointer: true } : {}) });
        }
        await setSceneTheme(s.page, 'light');
      });
    } finally {
      await s.app.close();
    }
  });
}
