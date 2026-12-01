// T1b Task 16: the library and the composer the `@` specs share (materials, keyboard, ime) — eight materials with Korean titles (the approved
// mockup ③'s), the PDF `home` open on a new empty session with the fake agent chosen, and what a person does with the picker and the row.
import fs from 'node:fs';
import path from 'node:path';
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { FIXTURES, importPaths, launch, mainWindow, openItem, seedMetadata, textExtraction, textIdle, tutorFakeScript, type Session } from './helpers';
import { consentAndChoose, importRecording } from './tutor-helpers';

export const PAPER = path.join(FIXTURES, 'paper-100.pdf');
export const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
export const SAMPLE = path.join(FIXTURES, 'sample.pdf');
export const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
export const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');

// ---- T1b Task 16 part B (spec 5, 14, 15 ③): the `@` picker, the materials row and the tabs they open, on screen ----
export const UNSET = { LEARN_E2E_SETTINGS: '' };
export const nb = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
/** Screens for the design critique, written only when LEARN_T16_SHOTS names a folder (the controller's run at 1440 × 900); never a check. */
export const SHOTS = process.env['LEARN_T16_SHOTS'];
export async function shot(page: Page, name: string, o: { keepPointer?: boolean } = {}): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    // A shot of a tooltip keeps the pointer on its control.
    // A shot of a tooltip keeps the pointer on its control (named by the caller, not read from the name).
    if (!(o.keepPointer ?? /tooltip|tip-|focus/.test(name))) await page.mouse.move(...(await page.evaluate(() => [innerWidth - 1, innerHeight - 1] as [number, number])));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

export const composer = (page: Page) => page.getByTestId('tutor-input');
export const picker = (page: Page) => page.getByTestId('material-picker');
export const options = (page: Page) => page.getByTestId('material-option');
export const mchips = (page: Page) => page.getByTestId('material-chip');
export const chipOf = (page: Page, key: string) => page.locator(`[data-testid="material-chip"][data-key="${key}"]:visible`);
export const TITLES = {
  home: '분자생물학 6장 · 신호 전달',
  lecture: '세포막 강의',
  copy: '세포막 강의 (사본)',
  review: '세포 신호 전달 리뷰',
  lecture4: '강의 04 · 세포 신호',
  gone: '세포막 수용체 정리',
  model: '신호 증폭의 정량 모델',
  audio: '세포막 강의 녹음',
} as const;
export type Scene = { app: ElectronApplication; page: Page; ids: Record<keyof typeof TITLES, string>; revisions: Record<keyof typeof TITLES, string> };

/**
 * A library of eight materials with Korean titles (the approved mockup ③'s): the PDF `home` open on a new empty session with the fake agent
 * chosen; `copy` is the same file as `lecture` (one revision) and `gone` a linked PDF whose original was taken away. Every title is found by `@세포`.
 */
export async function atMaterials(where: { outputPath(...p: string[]): string }, o: { width?: number; session?: Pick<Session, 'app' | 'page'> } = {}): Promise<Scene> {
  // `session`: a window the caller launched and sized (the tour's 1440 × 900, deterministic), left as it is.
  const { app, page } = o.session ?? (await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null }));
  await tutorFakeScript(app, 'answer');
  if (o.session === undefined) await (await mainWindow(app)).evaluate((w, size) => w.setContentSize(size.width, size.height), { width: o.width ?? 1440, height: SHOTS !== undefined ? 900 : 1100 });
  const src = where.outputPath('src');
  fs.mkdirSync(src, { recursive: true });
  const linked = path.join(src, 'korean-gone.pdf');
  fs.copyFileSync(path.join(FIXTURES, 'korean.pdf'), linked);
  const [home, review, model] = await importPaths(page, [PAPER, PARAGRAPHS, SAMPLE]);
  const lecture = await importRecording(page, LECTURE, LECTURE_KO);
  const [copy] = await importPaths(page, [LECTURE], { allowDuplicate: true });
  const [lecture4] = await importPaths(page, [path.join(FIXTURES, 'sample-h264-aac.mp4')]);
  const [audio] = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.m4a')]);
  const [gone] = await importPaths(page, [linked], { mode: 'linked' });
  const named: Array<[keyof typeof TITLES, { id: string; revisionId: string }, string[], number | null]> = [
    ['home', home!, ['한서진', '이수민'], 2024], ['lecture', lecture, ['윤재하'], 2025], ['copy', copy!, ['윤재하'], 2025], ['review', review!, ['한서진'], 2025],
    ['lecture4', lecture4!, ['윤재하'], 2025], ['gone', gone!, [], 2026], ['model', model!, ['배유나'], 2022], ['audio', audio!, ['윤재하'], 2025],
  ];
  const ids = {} as Record<keyof typeof TITLES, string>;
  const revisions = {} as Record<keyof typeof TITLES, string>;
  for (const [k, item, creators, year] of named) {
    await seedMetadata(page, item.id, { creators: creators.map((name) => ({ name, role: 'author' as const })), ...(year === null ? {} : { date: String(year) }) }, TITLES[k]);
    ids[k] = item.id;
    revisions[k] = item.revisionId;
  }
  fs.rmSync(linked);
  await page.evaluate((id) => window.learn.library.get({ itemId: id }), gone!.id);
  await textExtraction(app, 'now');
  await textIdle(app);
  await consentAndChoose(page, 'fake');
  await openItem(page, TITLES.home);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(page.getByTestId('tutor-empty')).toBeVisible();
  return { app, page, ids, revisions };
}

/** Text into the composer as a person types it: the focus there first, the characters going in at the caret. */
export async function typeInComposer(page: Page, text: string): Promise<void> {
  await composer(page).focus();
  await page.keyboard.insertText(text);
}

/** The option row of an item in the open picker. */
export const optionOf = (page: Page, itemId: string) => page.locator(`[data-testid="material-option"][data-item-id="${itemId}"]`);
/** The picker's cursor moved (↓) onto the row of `itemId`: the combobox names the row it stands on by aria-activedescendant. */
export async function cursorTo(page: Page, itemId: string): Promise<void> {
  const target = await optionOf(page, itemId).getAttribute('id');
  for (let n = 0; n < 8 && (await composer(page).getAttribute('aria-activedescendant')) !== target; n += 1) await page.keyboard.press('ArrowDown');
  await expect(composer(page)).toHaveAttribute('aria-activedescendant', target!);
}
/** The pointer on a control the way a person brings it: from elsewhere, so the tooltip's own delay runs. */
export async function hoverTip(page: Page, target: Locator): Promise<void> {
  await page.mouse.move(2, 2);
  await target.hover();
}
/** Whatever is in the text area taken out, the focus left there. */
export async function clearComposer(page: Page): Promise<void> {
  await composer(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await expect(composer(page)).toHaveValue('');
}
/** A question typed and sent with ↩; once its answer ended the composer takes text again. Returns the session it asked in. */
export async function askInComposer(page: Page, text: string): Promise<string> {
  await typeInComposer(page, text);
  await page.keyboard.press('Enter');
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  await expect(convo).toHaveAttribute('data-drawn', '');
  await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
  await expect(composer(page)).not.toHaveAttribute('readonly', '');
  return (await convo.getAttribute('data-conversation-id'))!;
}
/** The materials row's chips as (key, state), in order. */
export const chipStates = async (page: Page) => page.locator('[data-testid="material-chip"]:visible').evaluateAll((els) => els.map((e) => [e.getAttribute('data-key'), e.getAttribute('data-state')]));

/** The conversation the visible tab's tutor shows (null for a new empty session). */
export const shownConversation = async (page: Page): Promise<string | null> => {
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  return (await convo.count()) === 0 ? null : await convo.getAttribute('data-conversation-id');
};
/** A session of the home PDF with the lecture as B, made by the composer the way a person makes one: @, ↩, the first question. */
export async function sessionWithLecture(page: Page, ids: Scene['ids']): Promise<string> {
  await typeInComposer(page, '@세포막 강의');
  await cursorTo(page, ids.lecture);
  await page.keyboard.press('Enter');
  await clearComposer(page);
  return askInComposer(page, '첫 질문입니다.');
}
