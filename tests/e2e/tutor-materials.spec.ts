// T1b Task 12 (AC10): a session's materials at the API — keys given in order, cites by key (and the keyless one that means A), a removed
// material's cite unverified, a revived one under its own key, a change refused while an answer is coming, and one agent process at a time
// across the new ACP sessions each change opens. The fake agent only.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import type { FakeLogEntry } from '../../apps/desktop/src/main/tutor/fake-agent/fake-agent';
import { FIXTURES, expectDisabledReason, readerTab, runMenuCommand, expectTooltipText, importPaths, launch, mainWindow, openItem, seedMetadata, sessionMaterials, textExtraction, textIdle, tutorFakeLog, tutorFakeScript, tutorProcesses, trashItems } from './helpers';
import { READER_100, askViaApi, consentAndChoose, importRecording, nextFakeScript, settled, turnEnded } from './tutor-helpers';

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const SAMPLE = path.join(FIXTURES, 'sample.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');

/** The instructions and the nonce each ACP session began its prompts with (a resumed session is a new one for Learn: its own nonce), oldest first. */
const sessionsOf = (log: readonly FakeLogEntry[]) =>
  log.flatMap((e) => {
    const head = e.t === 'prompt' ? e.blocks[0] : undefined;
    if (head?.type !== 'text' || !head.text.startsWith('You are the study tutor')) return [];
    return [{ text: head.text, nonce: /<<<LEARN-MATERIAL ([0-9a-f]{12}) /.exec(head.text)![1]! }];
  });
/** How many tools each tools/list the agents made was answered with, oldest first. */
const toolCounts = (log: readonly FakeLogEntry[]) =>
  log.flatMap((e) => (e.t === 'mcp' && e.method === 'tools/list' ? [((e.result as { result?: { tools: unknown[] } }).result?.tools ?? []).length] : []));

test('keys, removal and a new ACP session: A, B and C in the order they came; a cite by key, a keyless one that is A\'s; a removed material\'s cite unverified; its revival under its own key; a change refused while an answer is coming', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [paper, paragraphs, sample] = await importPaths(page, [PAPER, PARAGRAPHS, SAMPLE]);
    const video = await importRecording(page, LECTURE, LECTURE_KO);
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await tutorProcesses(app, { resetMax: true });
    await nextFakeScript(page, app, 'materials');

    const first = await settled(page, await askViaApi(page, {
      itemId: paper!.id, conversationId: null, text: '자료를 하나씩 읽어 주세요.', materials: [paragraphs!.id, video.id], reader: READER_100,
    }));
    expect(first.answer.status).toBe('complete');
    expect((await sessionMaterials(app, first.conversationId)).map((m) => [m.key, m.itemId, m.state, m.home])).toEqual([
      ['A', paper!.id, 'active', true], ['B', paragraphs!.id, 'active', false], ['C', video.id, 'active', false],
    ]);
    const thread = async () => {
      const r = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), first.conversationId);
      if (!r.ok) throw new Error(`sessions.get: ${r.code}`);
      return r.data;
    };
    const answered = (await thread()).messages[1]!;
    // B's second page by its first paragraph, C's cue that holds the twelfth second (it starts at 0:11), and the cite without a key that means A's page 1: all read in the turn.
    expect(answered.sources.map((s) => [s.key, s.pageIndex, s.para, s.atMs])).toEqual(expect.arrayContaining([['B', 1, 0, null], ['C', null, null, 11_000], ['A', 0, null, null]]));
    expect(answered.unverified).toEqual([]);

    // B leaves: the next question opens a new ACP session (a new nonce, the head for several materials, still five tools because A is a
    // document and C a recording), and B's cite is no longer one that goes anywhere.
    const nonceBefore = sessionsOf(await tutorFakeLog(app)).at(-1)!.nonce;
    expect(await page.evaluate((id) => window.learn.sessions.removeMaterial({ conversationId: id, key: 'B' }), first.conversationId)).toMatchObject({ ok: true });
    expect((await sessionMaterials(app, first.conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'removed'], ['C', 'active']]);
    await nextFakeScript(page, app, 'unverified');
    const second = await settled(page, await askViaApi(page, { itemId: paper!.id, conversationId: first.conversationId, text: '다시 읽어 주세요.', reader: READER_100 }));
    expect(second.answer.status).toBe('complete');
    const log = await tutorFakeLog(app);
    const opened = sessionsOf(log);
    expect(opened.length).toBeGreaterThanOrEqual(2);
    expect(opened.at(-1)!.nonce).not.toBe(nonceBefore);
    expect(opened.at(-1)!.text).toContain('This conversation has 2 materials');
    expect(toolCounts(log).at(-1)).toBe(5);
    const after = (await thread()).messages.at(-1)!;
    expect(after.unverified!.filter((u) => u.cite.key === 'B').map((u) => u.outside)).toEqual(['removed']);
    expect(after.unverified!.some((u) => u.cite.key === 'F' && u.outside === 'key'), 'a key no session holds').toBe(true);

    // B comes back under its own key, not under D.
    const back = await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId: first.conversationId, itemId: paragraphs!.id });
    expect(back).toMatchObject({ ok: true, data: { key: 'B', state: 'active' } });
    expect((await sessionMaterials(app, first.conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);

    // While an answer is coming neither change is taken; once it is stopped both are.
    // The 'hang' script holds the answer until it is stopped: the state waited for is the stored answer streaming, which stays so.
    await nextFakeScript(page, app, 'hang');
    const slow = await askViaApi(page, { itemId: paper!.id, conversationId: first.conversationId, text: '천천히 답해 주세요.', reader: READER_100 });
    if ('busyWith' in slow) throw new Error('the question waited for another answer');
    await expect.poll(async () => (await thread()).messages.at(-1)!.status, { message: 'the held answer is on its way' }).toBe('streaming');
    expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId: first.conversationId, itemId: sample!.id })).toMatchObject({ ok: false, code: 'AGENT_BUSY' });
    expect(await page.evaluate((id) => window.learn.sessions.removeMaterial({ conversationId: id, key: 'C' }), first.conversationId)).toMatchObject({ ok: false, code: 'AGENT_BUSY' });
    expect((await sessionMaterials(app, first.conversationId)).map((m) => m.key)).toEqual(['A', 'B', 'C']);
    expect(await page.evaluate((id) => window.learn.tutor.stop({ messageId: id }), slow.tutorMessageId)).toMatchObject({ ok: true });
    await turnEnded(page, first.conversationId, slow.tutorMessageId);
    expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId: first.conversationId, itemId: sample!.id })).toMatchObject({ ok: true, data: { key: 'D' } });

    // Every change closed the process before the next question's own: never two at once.
    expect((await tutorProcesses(app)).max).toBe(1);
    await page.evaluate(() => window.learn.tutor.view({ view: null }));
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 16 part B (spec 5, 14, 15 ③): the `@` picker, the materials row and the tabs they open, on screen ----
const UNSET = { LEARN_E2E_SETTINGS: '' };
const nb = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
/** Screens for the design critique, written only when LEARN_T16_SHOTS names a folder (the controller's run at 1440 × 900); never a check. */
const SHOTS = process.env['LEARN_T16_SHOTS'];
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    // A shot of a tooltip keeps the pointer on its control.
    if (!/tooltip|tip-/.test(name)) await page.mouse.move(...(await page.evaluate(() => [innerWidth - 1, innerHeight - 1] as [number, number])));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

const composer = (page: Page) => page.getByTestId('tutor-input');
const picker = (page: Page) => page.getByTestId('material-picker');
const options = (page: Page) => page.getByTestId('material-option');
const mchips = (page: Page) => page.getByTestId('material-chip');
const chipOf = (page: Page, key: string) => page.locator(`[data-testid="material-chip"][data-key="${key}"]:visible`);
const TITLES = {
  home: '분자생물학 6장 · 신호 전달',
  lecture: '세포막 강의',
  copy: '세포막 강의 (사본)',
  review: '세포 신호 전달 리뷰',
  lecture4: '강의 04 · 세포 신호',
  gone: '세포막 수용체 정리',
  model: '신호 증폭의 정량 모델',
  audio: '세포막 강의 녹음',
} as const;
type Scene = { app: ElectronApplication; page: Page; ids: Record<keyof typeof TITLES, string>; revisions: Record<keyof typeof TITLES, string> };

/**
 * A library of eight materials with Korean titles (the approved mockup ③'s): the PDF `home` open on a new empty session with the fake agent
 * chosen; `copy` is the same file as `lecture` (one revision) and `gone` a linked PDF whose original was taken away. Every title is found by `@세포`.
 */
async function atMaterials(where: { outputPath(...p: string[]): string }, o: { width?: number } = {}): Promise<Scene> {
  const { app, page } = await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null });
  await tutorFakeScript(app, 'answer');
  await (await mainWindow(app)).evaluate((w, size) => w.setContentSize(size.width, size.height), { width: o.width ?? 1440, height: SHOTS !== undefined ? 900 : 1100 });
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
async function typeInComposer(page: Page, text: string): Promise<void> {
  await composer(page).focus();
  await page.keyboard.insertText(text);
}

/** The option row of an item in the open picker. */
const optionOf = (page: Page, itemId: string) => page.locator(`[data-testid="material-option"][data-item-id="${itemId}"]`);
/** The picker's cursor moved (↓) onto the row of `itemId`: the combobox names the row it stands on by aria-activedescendant. */
async function cursorTo(page: Page, itemId: string): Promise<void> {
  const target = await optionOf(page, itemId).getAttribute('id');
  for (let n = 0; n < 8 && (await composer(page).getAttribute('aria-activedescendant')) !== target; n += 1) await page.keyboard.press('ArrowDown');
  await expect(composer(page)).toHaveAttribute('aria-activedescendant', target!);
}
/** The pointer on a control the way a person brings it: from elsewhere, so the tooltip's own delay runs. */
async function hoverTip(page: Page, target: Locator): Promise<void> {
  await page.mouse.move(2, 2);
  await target.hover();
}
/** Whatever is in the text area taken out, the focus left there. */
async function clearComposer(page: Page): Promise<void> {
  await composer(page).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(composer(page)).toHaveValue('');
}
/** A question typed and sent with ↩; once its answer ended the composer takes text again. Returns the session it asked in. */
async function askInComposer(page: Page, text: string): Promise<string> {
  await typeInComposer(page, text);
  await page.keyboard.press('Enter');
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  await expect(convo).toHaveAttribute('data-drawn', '');
  await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
  await expect(composer(page)).not.toHaveAttribute('readonly', '');
  return (await convo.getAttribute('data-conversation-id'))!;
}
/** The materials row's chips as (key, state), in order. */
const chipStates = async (page: Page) => page.locator('[data-testid="material-chip"]:visible').evaluateAll((els) => els.map((e) => [e.getAttribute('data-key'), e.getAttribute('data-state')]));

test('screen: @ and Korean letters list the matching materials with the match marked; initials find the same rows; ↩ on a row leaves a pending material and takes the @query out; the first question carries it', async ({}, testInfo) => {
  const { app, page, ids, revisions } = await atMaterials(testInfo);
  try {
    expect(revisions.copy, 'the copy is the lecture\'s file').toBe(revisions.lecture);
    await expect(composer(page)).toHaveAttribute('role', 'combobox');
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(picker(page)).toHaveCount(0);
    await expect(page.getByTestId('materials-row'), 'one material draws no row').toHaveCount(0);

    await typeInComposer(page, '@세포');
    await expect(picker(page)).toBeVisible();
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(composer(page)).toHaveAttribute('aria-controls', (await page.getByRole('listbox', { name: '자료 더하기' }).getAttribute('id'))!);
    await expect(options(page)).toHaveCount(6);
    const korean = new Set(await options(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id'))));
    expect(korean).toEqual(new Set([ids.lecture, ids.copy, ids.review, ids.lecture4, ids.gone, ids.audio]));
    // The letters that matched are marked in every row (positive control for the initials below, which mark none of the title the same way).
    expect(await options(page).locator('mark').allInnerTexts()).toEqual(Array(6).fill('세포'));
    await expect(optionOf(page, ids.review)).toContainText('한서진 · 2025');
    await expect(optionOf(page, ids.gone)).toHaveAttribute('data-state', 'missing');
    await expect(optionOf(page, ids.lecture)).toHaveAttribute('data-state', 'ok');
    await expect(picker(page)).toHaveCSS('background-color', await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-raised') ? getComputedStyle(document.querySelector('[data-testid="material-picker"]')!).backgroundColor : ''));
    await expectNoSeriousA11y(page, 'the @ picker with rows');
    await shot(page, 'picker-query');

    // Initials: the same materials, the title's first letters marked.
    await clearComposer(page);
    await expect(picker(page)).toHaveCount(0);
    await typeInComposer(page, '@ㅅㅍ');
    await expect(options(page)).toHaveCount(6);
    expect(new Set(await options(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id'))))).toEqual(korean);
    await clearComposer(page);

    // The recent list: nothing typed after the @, the last opened first.
    await typeInComposer(page, '@');
    await expect(options(page)).toHaveCount(8);
    await expect(optionOf(page, ids.home), 'the tab\'s own material is in the list, and cannot be taken').toHaveAttribute('data-state', 'inSession');
    await shot(page, 'picker-recent');
    await clearComposer(page);

    // ↓ to the lecture, ↩: the @query is out of the text, the picker is closed, the lecture waits as B.
    await typeInComposer(page, '이 강의와 함께 @세포');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(composer(page)).toHaveValue('이 강의와 함께 ');
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(composer(page), 'a pick does not send the question').toBeFocused();
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    await expect(chipOf(page, 'B')).toContainText(TITLES.lecture);
    await expect(page.getByTestId('materials-row')).toHaveAccessibleName('이 세션의 자료');
    await expectNoSeriousA11y(page, 'the materials row with a pending material');
    await shot(page, 'materials-pending');

    // The first question carries it: the session has A and B once its rows are written.
    await clearComposer(page);
    const conversationId = await askInComposer(page, '첫 질문입니다.');
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.itemId, m.state])).toEqual([['A', ids.home, 'active'], ['B', ids.lecture, 'active']]);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: a row the session cannot take is aria-disabled and its tooltip is the reason — in the session, the same file, no original — and no key or press takes it; the rest take', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@세포막 강의');
    await expect(options(page).first()).toBeVisible();
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);

    await typeInComposer(page, '@세포');
    await expect(options(page)).toHaveCount(6);
    const reasons: Array<[string, string, string]> = [
      [ids.lecture, 'inSession', '이미 이 세션에 있습니다'],
      [ids.copy, 'sameFile', '같은 파일의 자료가 이미 이 세션에 있습니다'],
      [ids.gone, 'missing', '원본 파일이 없습니다'],
    ];
    for (const [id, state, reason] of reasons) {
      const row = optionOf(page, id);
      await expect(row).toHaveAttribute('data-state', state);
      await expect(row).toHaveAttribute('aria-disabled', 'true');
      await expect(row).toHaveAccessibleDescription(reason);
    }
    // The rows that can be taken are not marked off (the positive control for the three above).
    for (const id of [ids.review, ids.lecture4, ids.audio]) {
      await expect(optionOf(page, id)).toHaveAttribute('data-state', 'ok');
      await expect(optionOf(page, id)).not.toHaveAttribute('aria-disabled', 'true');
    }
    for (const [i, [id, , reason]] of reasons.entries()) {
      await page.mouse.move(2, 2);
      await optionOf(page, id).hover();
      await expectTooltipText(page, reason, 'material-option');
      await expect(page.getByRole('tooltip')).toHaveCount(1);
      if (i === 0) await shot(page, 'picker-tip-inSession');
      if (i === 1) await shot(page, 'picker-tip-sameFile');
      if (i === 2) await shot(page, 'picker-tip-missing');
    }
    await page.mouse.move(2, 2);
    // The cursor never rests on one of them: ↓ from the first row that can be taken goes past the dead ones, and a press on one takes nothing.
    await expect(composer(page)).toHaveAttribute('aria-activedescendant', (await optionOf(page, ids.audio).getAttribute('id'))!);
    for (const [id] of reasons) {
      // force: Playwright waits for an aria-disabled element to be enabled, and this press is the point.
      await optionOf(page, id).click({ force: true });
      await expect(picker(page)).toBeVisible();
      expect(await chipStates(page), 'a press on a row that cannot be taken adds nothing').toEqual([['A', 'active'], ['B', 'pending']]);
    }
    await expectNoSeriousA11y(page, 'the picker with the disabled rows');
    // A press on a row that can be taken adds it as C.
    await optionOf(page, ids.review).click();
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending']]);
    await expect(composer(page)).toHaveValue('');
  } finally {
    await app.close();
  }
});

test('screen: five materials make the picker say so, the lines for no match, and esc and a blur close it; the text stays', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const pickByKey = async (query: string, id: string) => {
      await typeInComposer(page, query);
      await cursorTo(page, id);
      await page.keyboard.press('Tab');
      await expect(picker(page)).toHaveCount(0);
    };
    // Nothing matches: the picker says so (the positive control is the query that lists rows, right after).
    await typeInComposer(page, '@없는낱말');
    await expect(page.getByTestId('material-note')).toHaveText('맞는 자료가 없습니다');
    await expect(options(page)).toHaveCount(0);
    await shot(page, 'picker-none');
    await clearComposer(page);
    await typeInComposer(page, '@세포');
    await expect(options(page).first()).toBeVisible();
    // esc closes it and leaves the text; a character after it asks again. A blur closes it too.
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(composer(page)).toHaveValue('@세포');
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.insertText('막');
    await expect(options(page).first()).toBeVisible();
    await page.getByTestId('tutor-empty').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(composer(page)).toHaveValue('@세포막');
    await clearComposer(page);
    await pickByKey('@세포막 강의 녹음', ids.audio);
    await pickByKey('@세포 신호 전달', ids.review);
    await pickByKey('@강의 04', ids.lecture4);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending'], ['D', 'pending']]);
    // Four materials: the picker still lists (the positive control for the line below).
    await typeInComposer(page, '@');
    await expect(options(page).first()).toBeVisible();
    await expect(page.getByTestId('material-note')).toHaveCount(0);
    await clearComposer(page);
    await pickByKey('@신호 증폭', ids.model);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending'], ['D', 'pending'], ['E', 'pending']]);
    await typeInComposer(page, '@');
    await expect(picker(page)).toBeVisible();
    await expect(page.getByTestId('material-note')).toHaveText('자료는 다섯 개까지 더할 수 있습니다');
    await expect(options(page)).toHaveCount(0);
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'true');
    await expectNoSeriousA11y(page, 'the picker with five materials');
    await shot(page, 'picker-full');
    // ↩ with nothing to take is the picker's: the question is not sent with its @.
    await page.keyboard.press('Enter');
    await expect(composer(page)).toHaveValue('@');
    await expect(page.getByTestId('tutor-conversation')).toHaveCount(0);
    await clearComposer(page);
    await shot(page, 'materials-five');
  } finally {
    await app.close();
  }
});

/** The conversation the visible tab's tutor shows (null for a new empty session). */
const shownConversation = async (page: Page): Promise<string | null> => {
  const convo = page.locator('[data-testid="tutor-conversation"]:visible');
  return (await convo.count()) === 0 ? null : await convo.getAttribute('data-conversation-id');
};
/** A session of the home PDF with the lecture as B, made by the composer the way a person makes one: @, ↩, the first question. */
async function sessionWithLecture(page: Page, ids: Scene['ids']): Promise<string> {
  await typeInComposer(page, '@세포막 강의');
  await cursorTo(page, ids.lecture);
  await page.keyboard.press('Enter');
  await clearComposer(page);
  return askInComposer(page, '첫 질문입니다.');
}

test('screen: the chip of B opens B\'s tab on the same session; B\'s own × is off there (and the home has none); from A the × takes B out and B\'s tab goes to a new empty session; @ brings B back under its key', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const conversationId = await sessionWithLecture(page, ids);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
    await expect(chipOf(page, 'A').getByTestId('material-remove'), 'the material the session was opened for has no ×').toHaveCount(0);
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeVisible();
    await expectDisabledReason(chipOf(page, 'B').getByTestId('material-remove'), null);
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toHaveAccessibleName(/^B\s+세포막 강의$/);
    await hoverTip(page, chipOf(page, 'B').getByTestId('material-chip-body'));
    await expect(page.getByRole('tooltip')).toHaveText('B · 세포막 강의 · 동영상');
    await shot(page, 'materials-chips-tip');
    await expectNoSeriousA11y(page, 'the materials row with two materials');

    // The press: B's tab opens (the video) and its tutor shows the same session — the conversation, not a new one.
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('tutor-input').and(page.locator(':visible'))).toBeVisible();
    await expect.poll(() => shownConversation(page), { message: 'the lecture\'s tutor shows the session of the PDF' }).toBe(conversationId);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
    // Here B is the tab's own material: its × is off with its reason, and a press does nothing.
    const own = chipOf(page, 'B').getByTestId('material-remove');
    await expectDisabledReason(own, '이 탭의 자료는 뺄 수 없습니다');
    await own.click({ force: true });
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active']]);
    await hoverTip(page, own);
    await expect(page.getByRole('tooltip')).toContainText('이 탭의 자료는 뺄 수 없습니다');
    await shot(page, 'materials-remove-tip-tab');

    // Back on A's tab the × is on, and takes B out: the row goes (one material), and B's tab is a new empty session.
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownConversation(page)).toBe(conversationId);
    const x = chipOf(page, 'B').getByTestId('material-remove');
    await expectDisabledReason(x, null);
    await x.click();
    await expect.poll(async () => (await sessionMaterials(app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'removed']]);
    await expect(page.locator('[data-testid="materials-row"]:visible')).toHaveCount(0);
    await readerTab(page, ids.lecture).click();
    await expect(page.locator('[data-testid="tutor-empty"]:visible')).toBeVisible();
    expect(await shownConversation(page)).toBeNull();
    // A's tab keeps the session (the positive control for the line above).
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownConversation(page)).toBe(conversationId);

    // B again by @: the same key, not C.
    await typeInComposer(page, '@세포막 강의');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await expect(composer(page)).toHaveValue('');
    await expect.poll(async () => (await sessionMaterials(app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active']]);
    expect(await chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: a material in the trash is not in the picker (positive control first) and its chip says so until it is restored; a deleted one is kept as "삭제된 자료"', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    // A material that is in the library is found by its title (the positive control).
    await typeInComposer(page, '@신호 증폭');
    await expect(optionOf(page, ids.model)).toBeVisible();
    await clearComposer(page);
    await trashItems(page, [ids.model]);
    await typeInComposer(page, '@신호 증폭');
    await expect(page.getByTestId('material-note')).toHaveText('맞는 자료가 없습니다');
    await expect(optionOf(page, ids.model)).toHaveCount(0);
    await clearComposer(page);
    expect(await page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), ids.model)).toMatchObject({ ok: true });
    await typeInComposer(page, '@신호 증폭');
    await expect(optionOf(page, ids.model)).toBeVisible();
    await clearComposer(page);

    // The review as B of a session; then in the trash, restored, trashed again and deleted for good.
    await typeInComposer(page, '@세포 신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    const conversationId = await askInComposer(page, '리뷰와 함께 묻습니다.');
    const state = async () => (await chipStates(page)).map((c) => c.join(':')).join(' ');
    expect(await state()).toBe('A:active B:active');
    await trashItems(page, [ids.review]);
    await expect(chipOf(page, 'B')).toHaveAttribute('data-state', 'trashed');
    await expect(chipOf(page, 'B')).toContainText('휴지통에 있음');
    await expect(chipOf(page, 'B').getByTestId('material-remove'), 'a material in the trash cannot be taken out').toHaveCount(0);
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toHaveAttribute('aria-disabled', 'true');
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toHaveAccessibleName(/^B\s+세포 신호 전달 리뷰\s+· 휴지통에 있음$/);
    await chipOf(page, 'B').getByTestId('material-chip-body').click({ force: true });
    await expect(readerTab(page, ids.review), 'a press on it opens nothing').toHaveCount(0);
    await expectNoSeriousA11y(page, 'the materials row with a material in the trash');
    await shot(page, 'materials-trashed');
    expect(await page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), ids.review)).toMatchObject({ ok: true });
    await expect(chipOf(page, 'B')).toHaveAttribute('data-state', 'active');
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeVisible();
    await trashItems(page, [ids.review]);
    await expect(chipOf(page, 'B')).toHaveAttribute('data-state', 'trashed');
    expect(await page.evaluate((id) => window.learn.library.purge({ itemIds: [id], collectionIds: [] }), ids.review)).toMatchObject({ ok: true });
    await expect(chipOf(page, 'B')).toHaveAttribute('data-state', 'purged');
    await expect(chipOf(page, 'B')).toContainText('삭제된 자료');
    await expect(chipOf(page, 'B')).toContainText(TITLES.review);
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toHaveCount(0);
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.itemId, m.state])).toEqual([['A', ids.home, 'active'], ['B', null, 'purged']]);
    await expectNoSeriousA11y(page, 'the materials row with a deleted material');
    await shot(page, 'materials-deleted');
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

/** main's session and answer notices to the window held back, so what the window shows is a state main has already left: released in order. */
async function holdSessionEvents(app: ElectronApplication): Promise<{ release(): Promise<void> }> {
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=main'))!.webContents;
    const send = contents.send;
    const queue: Array<[string, unknown[]]> = [];
    contents.send = (channel: string, ...args: unknown[]) => {
      if (channel === 'evt:tutor-turn' || channel === 'evt:sessions-changed') return void queue.push([channel, args]);
      send.call(contents, channel, ...args);
    };
    (globalThis as { __sessionHold?: () => void }).__sessionHold = () => {
      contents.send = send;
      for (const [channel, args] of queue.splice(0)) send.call(contents, channel, ...args);
    };
  });
  return { release: () => app.evaluate(() => (globalThis as { __sessionHold?: () => void }).__sessionHold?.()) };
}

test('screen: an add main refuses leaves its line under the picker, the @query in the text and the picker open — a material added behind the window\'s back, and an answer coming that the window has not heard', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const conversationId = await sessionWithLecture(page, ids);
    const hold = await holdSessionEvents(app);
    // The model is added behind the window's back: its list still offers it, and main refuses a second add.
    await typeInComposer(page, '@신호 증폭');
    await expect(optionOf(page, ids.model)).toHaveAttribute('data-state', 'ok');
    expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId, itemId: ids.model })).toMatchObject({ ok: true, data: { key: 'C' } });
    await cursorTo(page, ids.model);
    await expect(page.getByTestId('material-failure')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('material-failure')).toHaveText('이 자료는 더할 수 없습니다');
    await expect(picker(page)).toBeVisible();
    await expect(composer(page)).toHaveValue('@신호 증폭');
    expect(await chipStates(page), 'the window has not heard of C yet').toEqual([['A', 'active'], ['B', 'active']]);
    await expectNoSeriousA11y(page, 'the picker with its failure line');
    await shot(page, 'picker-failure');
    // A character after it takes the line away.
    await page.keyboard.insertText(' ');
    await expect(page.getByTestId('material-failure')).toHaveCount(0);
    await clearComposer(page);

    // An answer comes in main that the window has not heard: an add is refused as busy.
    await nextFakeScript(page, app, 'hang');
    const slow = await askViaApi(page, { itemId: ids.home, conversationId, text: '천천히 답해 주세요.', reader: READER_100 });
    if ('busyWith' in slow) throw new Error('the question waited for another answer');
    await expect.poll(async () => (await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), conversationId)) as { ok: boolean; data?: { messages: Array<{ status: string }> } }).toMatchObject({ ok: true, data: { messages: expect.arrayContaining([expect.objectContaining({ status: 'streaming' })]) } });
    await typeInComposer(page, '@세포 신호 전달');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('material-failure')).toHaveText('답을 받는 중에는 자료를 더할 수 없습니다');
    expect(await page.evaluate((id) => window.learn.tutor.stop({ messageId: id }), slow.tutorMessageId)).toMatchObject({ ok: true });
    await turnEnded(page, conversationId, slow.tutorMessageId);
    await hold.release();
    await clearComposer(page);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: while an answer comes the × of every material is off with its reason and the add button too; once it is stopped they are on', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const conversationId = await sessionWithLecture(page, ids);
    const x = chipOf(page, 'B').getByTestId('material-remove');
    await expectDisabledReason(x, null);
    await expectDisabledReason(page.getByTestId('add-material'), null);
    await nextFakeScript(page, app, 'hang');
    await typeInComposer(page, '천천히 답해 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answering')).toBeVisible();
    await expectDisabledReason(x, '답을 받는 중입니다');
    await expectDisabledReason(page.getByTestId('add-material'), '답을 받는 중입니다');
    await x.click({ force: true });
    expect((await sessionMaterials(app, conversationId)).map((m) => m.state), 'a press on the off × takes nothing out').toEqual(['active', 'active']);
    await hoverTip(page, x);
    await expect(page.getByRole('tooltip')).toContainText('답을 받는 중입니다');
    await expectNoSeriousA11y(page, 'the materials row while an answer comes');
    await shot(page, 'materials-receiving');
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await expectDisabledReason(x, null);
    await expectDisabledReason(page.getByTestId('add-material'), null);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: the button puts an @ at the caret (a space first after a letter) and opens the picker; a full text area takes none; the palette\'s 자료 더하기… is the same path', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const add = page.getByTestId('add-material');
    await expect(add).toHaveAccessibleName('자료 더하기 @');
    await hoverTip(page, add);
    await expect(page.getByRole('tooltip')).toHaveText('자료 더하기 @');
    await shot(page, 'add-button-tooltip');
    await page.mouse.move(2, 2);
    await add.click();
    await expect(composer(page)).toHaveValue('@');
    await expect(composer(page)).toBeFocused();
    await expect(picker(page)).toBeVisible();
    await expect(options(page)).toHaveCount(8);
    await clearComposer(page);
    await typeInComposer(page, '질문');
    await add.click();
    await expect(composer(page)).toHaveValue('질문 @');
    await expect(picker(page)).toBeVisible();
    await clearComposer(page);

    // A text area that is full takes no @ (its maxLength is 8000), and no picker opens for it (the positive control is the press above).
    await composer(page).focus();
    await page.keyboard.insertText('가'.repeat(8000));
    await expect(composer(page)).toHaveValue('가'.repeat(8000));
    await add.click();
    await expect(composer(page)).toHaveValue('가'.repeat(8000));
    await expect(picker(page)).toHaveCount(0);
    await clearComposer(page);

    // The palette: 자료 더하기… with the tutor shown.
    await runMenuCommand(app, 'app.palette');
    await expect(page.getByTestId('palette-input')).toBeFocused();
    await page.keyboard.type('자료 더하기');
    await expect(page.locator('.palette [role="option"][data-focused]')).toHaveAttribute('data-command-id', 'tutor.addMaterial');
    await page.keyboard.press('Enter');
    await expect(composer(page)).toHaveValue('@');
    await expect(composer(page)).toBeFocused();
    await expect(picker(page)).toBeVisible();
    await expect(optionOf(page, ids.home)).toHaveAttribute('data-state', 'inSession');
  } finally {
    await app.close();
  }
});

test('screen: the consent card says what the session\'s materials send, (380 and 320)', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: UNSET, colorScheme: null });
  try {
    await tutorFakeScript(app, 'answer');
    await importPaths(page, [PAPER]);
    await openItem(page, 'paper-100');
    await runMenuCommand(app, 'view.inspectorTutor');
    const card = page.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    expect(nb((await page.getByTestId('tutor-consent-sends').textContent()) ?? '')).toContain('지금 질문, 질문에 붙인 구간·문장·영역·화면, 이 세션의 앞선 대화, 세션 자료의 이름과 목차, 지금 보는 쪽이나 재생 위치와 그때의 자막, 튜터가 세션의 자료에서 찾아 읽은 쪽과 대본');
    expect(nb((await page.getByTestId('tutor-consent-not-sent').textContent()) ?? '')).toContain('세션에 더하지 않은 자료와 라이브러리 전체는 보내지 않습니다. 영역과 동영상 화면은 붙이기를 누른 질문에만 보냅니다.');
    expect(nb((await page.getByTestId('tutor-consent-tools').textContent()) ?? '')).toContain('파일·셸·웹 도구를 끄고, Learn이 허락한 이 세션의 자료만 읽게 합니다.');
    // Bound with U+00A0, so a narrow card never breaks them apart.
    expect(await page.getByTestId('tutor-consent-sends').textContent()).toContain('이\u00a0세션의');
    expect(await page.getByTestId('tutor-consent-tools').textContent()).toContain('이\u00a0세션의 자료만');
    await expectNoSeriousA11y(page, 'the consent card');
    await shot(page, 'consent-w380');
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1000, w.getContentSize()[1]!));
    await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBeLessThanOrEqual(320);
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the card does not overflow at 320').toBe(true);
    await shot(page, 'consent-w320');
  } finally {
    await app.close();
  }
});
