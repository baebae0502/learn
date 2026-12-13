// M9b Task 13 (spec 13.11, 17): 세션 내보내기 — a tutor session as Markdown, from the session row's menu (내보내기…) and the palette (세션 내보내기…),
// through the stubbed save panel: the file holds the questions, the answers with their verified cites ("(1쪽 ¶1)") and what became of each proposal;
// the toast says so and shows the file. The fake agent only. Its shots for the design check (the menu, the toast beside the tutor, light and dark at
// 1440 × 900) and a sample file are written only when LEARN_M9B_T13_SHOTS names a folder; never a check.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  FIXTURES, holdSaveDialog, importPaths, launch, mainWindow, openItem, recordedPopupPoints, recordedPopups, releaseSaveDialog, runMenuCommand, runPalette, saveDialogCalls, saveDialogLog, setPdfZoom, shellCalls,
  stubContextMenu, stubSaveDialog, stubShell, textExtraction, textIdle, tutorFakeScript,
} from './helpers';
import { consentAndChoose, shaOf } from './tutor-helpers';
import { safeBaseName } from '../../packages/domain/src/file-names';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const NB = ' ';
const SHOTS = process.env['LEARN_M9B_T13_SHOTS'];
const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };
const REVEAL = process.platform === 'darwin' ? 'Finder에서 보기' : '폴더에서 보기';

test.beforeAll(() => {
  if (!fs.existsSync(PARAGRAPHS)) throw new Error('fixture missing: paragraphs.pdf — run `pnpm fixtures`');
});

const composerInput = (page: Page) => page.getByTestId('tutor-input');
/** A question from the composer, as a person asks it; the answer it makes, once complete. */
async function ask(page: Page, text: string) {
  const before = await page.getByTestId('tutor-answer').count();
  await expect(composerInput(page)).toBeEditable();
  await composerInput(page).click();
  await page.keyboard.insertText(text);
  await expect(composerInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
  const answer = page.getByTestId('tutor-answer').nth(before);
  await expect(answer).toHaveAttribute('data-status', 'complete');
  return answer;
}

/** paragraphs.pdf open at 100 %, 1440 × 900, its text read, the tutor shown, the consent given and the fake chosen with the `propose` script. */
async function atSession(testInfo: { outputPath(...p: string[]): string }) {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { ...UNSET, ...(SHOTS === undefined ? {} : { colorScheme: null }) });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await tutorFakeScript(app, 'propose');
  await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
  const [doc] = await importPaths(page, [PARAGRAPHS]);
  await textExtraction(app, 'now');
  await textIdle(app);
  await shaOf(page, doc!.id);
  await openItem(page, doc!.title);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await setPdfZoom(page, 1);
  await consentAndChoose(page, 'fake');
  await expect(page.getByTestId('tutor-empty')).toBeVisible();
  await stubShell(app);
  return { app, page, errors };
}

/** The menu main built, laid over the page where it opened, in the system menu's shape: a page shot cannot hold a native menu. For the critique only; the rows are the real ones. */
async function menuStandIn(page: Page, at: { x: number; y: number }, rows: Array<{ label: string; type: string; accelerator?: string | null }>): Promise<void> {
  await page.evaluate(([at, rows]) => {
    const root = document.createElement('div');
    root.id = 'menu-stand-in';
    root.style.cssText = `position:fixed;left:${at.x + 2}px;top:${at.y + 2}px;z-index:99999;min-width:190px;padding:5px;border-radius:8px;background:var(--bg-raised);box-shadow:var(--shadow-e2);border:1px solid var(--border-subtle);font:13px/1.4 var(--font-ui, sans-serif);color:var(--text-primary)`;
    for (const r of rows) {
      const row = document.createElement('div');
      if (r.type === 'separator') row.style.cssText = 'height:1px;margin:5px 6px;background:var(--border-subtle)';
      else {
        row.style.cssText = 'display:flex;justify-content:space-between;gap:24px;padding:5px 10px;border-radius:5px';
        row.textContent = r.label;
        if (r.accelerator) row.append(Object.assign(document.createElement('span'), { textContent: r.accelerator.replace(/(CmdOrCtrl|CommandOrControl)\+/, 'Ctrl+').replace('Backspace', '⌫'), style: 'opacity:.6' }));
      }
      root.append(row);
    }
    document.body.append(root);
  }, [at, rows] as const);
}

/** One shot for the design check, in the theme asked; never a check. */
async function shot(page: Page, name: string, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
  await page.screenshot({ path: path.join(SHOTS!, `${name}-${theme}.png`) });
}
async function useTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
  await page.waitForTimeout(400); // the page's last repaint after the theme change; there is no state to wait on
}

test('a session goes to a Markdown file from its row\'s menu and from the palette: the panel\'s name and filter, the questions, the answers with "(1쪽 ¶1)", each proposal with what became of it (a saved note deleted since, in the card line\'s words); the toast beside the tutor shows the file', async ({}, testInfo) => {
  test.setTimeout(240_000);
  const { app, page, errors } = await atSession(testInfo);
  try {
    // Two answers of the fake's `propose` script: the first's note saved and its question dismissed, the second's two left waiting.
    const first = await ask(page, '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.');
    const cards = first.getByTestId('proposal-card');
    await expect(cards).toHaveCount(2);
    await cards.nth(0).getByTestId('proposal-save').click();
    await expect(first.getByTestId('proposal-line').first()).toHaveAttribute('data-line', 'accepted');
    await cards.nth(0).getByTestId('proposal-dismiss').click();
    await expect(first.getByTestId('proposal-line')).toHaveCount(2);
    await expect(first.getByTestId('proposal-line').nth(1)).toHaveAttribute('data-line', 'dismissed');
    const second = await ask(page, '<b>한 번 더</b> 정리해 주세요');
    await expect(second.getByTestId('proposal-card')).toHaveCount(2);

    // 내보내기… from the session row's menu (the reader's 세션 pane): 이름 바꾸기 · 내보내기… · — · 세션 삭제.
    await runMenuCommand(app, 'reader.showSessions');
    const row = page.getByTestId('reader-sessions').getByTestId('session-row');
    await expect(row).toHaveCount(1);
    const title = (await row.textContent())!.trim();
    const out = testInfo.outputPath('내보낸', '세션.md');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await stubSaveDialog(app, out);
    await stubContextMenu(app, '내보내기…');
    await row.click({ button: 'right' });
    const done = page.getByTestId('export-session-done');
    await expect(done).toContainText('세션을 내보냈습니다');
    await expect(done.getByTestId('export-reveal')).toHaveText(REVEAL);
    expect((await recordedPopups(app))[0]!.map((i) => [i.label, i.type])).toEqual([['이름 바꾸기', 'normal'], ['내보내기…', 'normal'], ['', 'separator'], ['세션 삭제', 'normal']]);
    const [asked] = await saveDialogLog(app);
    expect(asked).toMatchObject({ parent: true, title: '세션 내보내기', extensions: ['md'], properties: expect.arrayContaining(['createDirectory', 'showOverwriteConfirmation']) });
    // The session's name as a file name (safeBaseName: no trailing dot, no separator).
    expect(path.basename(asked!.defaultPath!)).toBe(`${safeBaseName(title)}.md`);
    expect(path.basename(asked!.defaultPath!)).toBe('이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.md');

    const text = fs.readFileSync(out, 'utf8');
    expect(text.startsWith(`# ${title}\n\n- 자료: paragraphs\n- 시작: `)).toBe(true);
    expect(text).toContain('\n- 에이전트: 가짜 에이전트\n');
    expect(text).toContain('**질문**\n\n이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.\n\n**답**\n\n노트 하나와 확인 문제 하나를 제안했습니다 (1쪽 ¶1).\n\n');
    expect(text).toMatch(new RegExp(`\\n> 노트${NB}제안 · 1쪽${NB}¶1 — 저장함\\n> .+ — 핵심 정리\\n\\n> 확인${NB}문제 제안 · 1쪽 — 버림\\n> 문제: 1쪽의 첫 문단이 말하는 것은 무엇입니까\\?\\n> 정답: .+\\n\\n\\*\\*질문\\*\\*`));
    // The user's text is escaped; the second answer's proposals are waiting: no state word.
    expect(text).toContain('**질문**\n\n&lt;b>한 번 더&lt;/b> 정리해 주세요\n\n');
    // (The page read again comes without its paragraphs, so the second answer cites and proposes at the page.)
    expect(text).toMatch(new RegExp(`\\n> 노트${NB}제안 · 1쪽(?:${NB}¶1)?\\n> .+ — 핵심 정리\\n\\n> 확인${NB}문제 제안 · 1쪽\\n> 문제: .+\\n> 정답: .+\\n$`));
    expect(text.endsWith('\n') && !text.endsWith('\n\n')).toBe(true);
    expect(fs.readdirSync(path.dirname(out))).toEqual(['세션.md']);

    // The toast stands beside the tutor, 16 left of its slot, never over the composer's agent button or 보내기.
    const box = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!;
    const [region, slot] = [await box(page.locator('[data-pane="toasts"]')), await box(page.getByTestId('inspector-panel'))];
    expect(Math.round(slot.x - (region.x + region.width)), 'the toasts\' right edge, 16 left of the tutor\'s slot').toBe(16);
    for (const control of [page.getByTestId('tutor-agent'), page.getByTestId('tutor-send')]) expect((await box(control)).x).toBeGreaterThanOrEqual(region.x + region.width);
    await done.getByTestId('export-reveal').click();
    await expect.poll(() => shellCalls(app)).toEqual([['reveal', out]]);

    // 세션 내보내기… from the palette: the session the tutor shows, the panel in the folder the last export went to, the same file's text.
    const again = testInfo.outputPath('내보낸', '팔레트.md');
    await stubSaveDialog(app, again);
    await runPalette(page, app, '세션 내보내기', 'session.export');
    await expect.poll(() => fs.existsSync(again)).toBe(true);
    await expect(page.getByTestId('export-session-done').last()).toBeVisible();
    expect(path.dirname((await saveDialogLog(app))[0]!.defaultPath!)).toBe(path.dirname(out));
    expect(fs.readFileSync(again, 'utf8')).toBe(text);
    if (SHOTS !== undefined) fs.copyFileSync(again, path.join(SHOTS, 'sample-session.md'));

    // A cancelled panel writes nothing and says nothing.
    await stubSaveDialog(app, null);
    const toasts = await page.getByTestId('export-session-done').count();
    await runPalette(page, app, '세션 내보내기', 'session.export');
    await expect.poll(async () => (await saveDialogLog(app)).length).toBe(1);
    await expect(page.locator('[data-pane="toasts"]')).not.toContainText('세션을 내보내지');
    expect(await page.getByTestId('export-session-done').count()).toBeLessThanOrEqual(toasts);

    if (SHOTS !== undefined) {
      fs.mkdirSync(SHOTS, { recursive: true });
      /** The toasts of the exports before have closed by themselves (the pointer kept off them), so a shot holds only its own. */
      const quiet = async () => {
        await page.mouse.move(700, 450);
        await expect(page.locator('[data-pane="toasts"] .toast')).toHaveCount(0, { timeout: 20_000 });
      };
      for (const theme of ['light', 'dark'] as const) {
        await useTheme(page, theme);
        await quiet();
        // The row's menu, its real rows laid where it opened.
        await stubContextMenu(app, null);
        await row.click({ button: 'right' });
        await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
        const [rows] = await recordedPopups(app);
        const [at] = await recordedPopupPoints(app);
        await menuStandIn(page, at!, rows!);
        await shot(page, 'session-menu', theme);
        await page.evaluate(() => document.getElementById('menu-stand-in')?.remove());
        // The toast once the file is written, beside the tutor.
        await quiet();
        await stubSaveDialog(app, testInfo.outputPath('내보낸', `${theme}.md`));
        await runPalette(page, app, '세션 내보내기', 'session.export');
        await expect(page.getByTestId('export-session-done')).toHaveCount(1);
        await page.mouse.move(700, 450);
        await page.waitForTimeout(300); // the toast's entrance (160 ms) ends; no state says so
        await shot(page, 'session-toast', theme);
      }
      await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
    }

    // The saved note deleted in the 필기 pane: the file says so in the card's line's words ("저장한 노트를 지웠습니다"), no longer 저장함.
    await runMenuCommand(app, 'reader.showNotes');
    const noteRow = page.locator('[data-testid="notes-row"][data-type="note"]');
    await expect(noteRow).toHaveCount(1);
    await noteRow.click();
    await page.keyboard.press('Backspace');
    await expect(noteRow).toHaveCount(0);
    await expect(first.getByTestId('proposal-line').first()).toHaveAttribute('data-line', 'removed');
    const deleted = testInfo.outputPath('내보낸', '지운 노트.md');
    await stubSaveDialog(app, deleted);
    await runPalette(page, app, '세션 내보내기', 'session.export');
    await expect.poll(() => fs.existsSync(deleted)).toBe(true);
    const after = fs.readFileSync(deleted, 'utf8');
    expect(after).toMatch(new RegExp(`\\n> 노트${NB}제안 · 1쪽${NB}¶1 — 저장한 노트를 지웠습니다\\n> .+ — 핵심 정리\\n\\n> 확인${NB}문제 제안 · 1쪽 — 버림\\n`));
    expect(after).not.toContain('저장함');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('a session deleted while the panel is up is not written: the failure is one error toast in main\'s words', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const { app, page, errors } = await atSession(testInfo);
  try {
    await ask(page, '이 쪽에서 남길 만한 것을 노트로 정리해 주세요.');
    const conversationId = (await page.getByTestId('tutor-conversation').getAttribute('data-conversation-id'))!;
    // Positive control: the panel answers and the file is written while the session is there.
    const out = testInfo.outputPath('지움.md');
    await stubSaveDialog(app, out);
    await runPalette(page, app, '세션 내보내기', 'session.export');
    await expect(page.getByTestId('export-session-done')).toBeVisible();
    expect(fs.existsSync(out)).toBe(true);
    fs.rmSync(out);
    // The session goes while the panel is up (as another window's 세션 삭제 would): main reads it again after the panel and writes nothing.
    await holdSaveDialog(app, out);
    await runPalette(page, app, '세션 내보내기', 'session.export');
    await expect.poll(() => saveDialogCalls(app)).toBe(1);
    expect(await page.evaluate((id) => window.learn.sessions.delete({ conversationId: id }), conversationId)).toMatchObject({ ok: true });
    await releaseSaveDialog(app);
    const failed = page.getByTestId('export-session-failed');
    await expect(failed).toContainText('세션을 찾을 수 없습니다.');
    expect(fs.existsSync(out)).toBe(false);
    await expect(page.getByTestId('export-session-done')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
