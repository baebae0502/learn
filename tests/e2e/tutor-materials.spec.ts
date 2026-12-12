// T1b Task 12 (AC10): a session's materials at the API — keys given in order, cites by key (and the keyless one that means A), a removed
// material's cite unverified, a revived one under its own key, a change refused while an answer is coming, and one agent process at a time
// across the new ACP sessions each change opens. The fake agent only.
import path from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { holdReplies } from './dnd-helpers';
import type { FakeLogEntry } from '../../apps/desktop/src/main/tutor/fake-agent/fake-agent';
import type { MenuNode } from './helpers';
import { expectDisabledReason, expectTooltipText, importPaths, launch, libraryTab, mainWindow, openItem, readClipboard, readerTab, menuSnapshot, runMenuAccelerator, runMenuCommand, seedSessions, sessionMaterials, stubContextMenu, textExtraction, textIdle, trashItems, tutorFakeLog, tutorFakeScript, tutorProcesses, videoReady } from './helpers';
import { READER_100, askViaApi, attachPassage, consentAndChoose, holdAnswerAfter, importRecording, nextFakeScript, settled, turnEnded } from './tutor-helpers';
import {
  LECTURE, LECTURE_KO, PAPER, PARAGRAPHS, SAMPLE, TITLES, UNSET, askInComposer, atMaterials, chipOf, chipStates, clearComposer, composer, cursorTo, hoverTip, nb, optionOf, options, picker, sessionWithLecture, shot,
  shownConversation, typeInComposer,
} from './tutor-scene';

/** The instructions and the nonce each ACP session began its prompts with (a resumed session is a new one for Learn: its own nonce), oldest first. */
/** The application menu's label for a registry command now (main relabels ⌘⌫ by what has the focus). */
const menuLabel = async (app: ElectronApplication, id: string): Promise<string | null> => {
  const flat = (nodes: MenuNode[]): MenuNode[] => nodes.flatMap((n) => [n, ...flat(n.submenu ?? [])]);
  return flat(await menuSnapshot(app)).find((n) => n.id === id)?.label ?? null;
};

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

    // B leaves: the next question opens a new ACP session (a new nonce, the head for several materials, still six tools because A is a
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
    expect(toolCounts(log).at(-1)).toBe(6);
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


test('screen: @ and Korean letters list the matching materials with the match marked; initials find the same rows; ↩ on a row leaves a pending material and takes the @query out; the first question carries it', async ({}, testInfo) => {
  const { app, page, ids, revisions } = await atMaterials(testInfo);
  try {
    expect(revisions.copy, 'the copy is the lecture\'s file').toBe(revisions.lecture);
    await expect(composer(page)).toHaveAttribute('role', 'combobox');
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(picker(page)).toHaveCount(0);
    await expect(page.getByTestId('materials-row'), 'one material draws no row').toHaveCount(0);
    expect(nb(await page.getByTestId('tutor-empty').locator('.pe-text').innerText())).toBe('이 자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙고, @로 다른 자료를 더할 수 있습니다. 답에는 근거가 된 쪽과 문단이 함께 표시됩니다.');
    await shot(page, 'empty-session');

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
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    await expect(chipOf(page, 'B')).toContainText(TITLES.lecture);
    await expect(page.getByTestId('materials-row')).toHaveAccessibleName('이 세션의 자료');
    await expectNoSeriousA11y(page, 'the materials row with a pending material');
    await shot(page, 'materials-pending');

    // The first question carries it: the session has A and B once its rows are written.
    await clearComposer(page);
    const conversationId = await askInComposer(page, '첫 질문입니다.');
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.itemId, m.state])).toEqual([['A', ids.home, 'active'], ['B', ids.lecture, 'active']]);
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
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
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);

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
    // The cursor starts on the first row that can be taken; a press on a row that cannot takes nothing.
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
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending']]);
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
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending'], ['D', 'pending']]);
    // Four materials: the picker still lists (the positive control for the line below).
    await typeInComposer(page, '@');
    await expect(options(page).first()).toBeVisible();
    await expect(page.getByTestId('material-note')).toHaveCount(0);
    await clearComposer(page);
    await pickByKey('@신호 증폭', ids.model);
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending'], ['D', 'pending'], ['E', 'pending']]);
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


test('screen: the chip of B opens B\'s tab on the same session; B\'s own × is off there (and the home has none); from A the × takes B out and B\'s tab goes to a new empty session; @ brings B back under its key', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const conversationId = await sessionWithLecture(page, ids);
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
    await expect(chipOf(page, 'A').getByTestId('material-remove'), 'the material the session was opened for has no ×').toHaveCount(0);
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeVisible();
    await expectDisabledReason(chipOf(page, 'B').getByTestId('material-remove'), null);
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toHaveAccessibleName(/^B\s+세포막 강의$/);
    await hoverTip(page, chipOf(page, 'B').getByTestId('material-chip-body'));
    await expect(page.getByRole('tooltip')).toHaveText('B · 세포막 강의 · 동영상');
    await shot(page, 'materials-chip-tooltip');
    // The home's own tooltip, and the keyboard's ring on a chip body and on its ×: from the text area, Shift+Tab walks back over them.
    await hoverTip(page, chipOf(page, 'A').getByTestId('material-chip-body'));
    await expect(page.getByRole('tooltip')).toHaveText('A · 분자생물학 6장 · 신호 전달 · PDF · 세션을 연 자료');
    await shot(page, 'materials-home-tooltip');
    await page.mouse.move(2, 2);
    await composer(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-remove')).toBeFocused();
    await shot(page, 'materials-focus-remove');
    await page.keyboard.press('Shift+Tab');
    await expect(chipOf(page, 'B').getByTestId('material-chip-body')).toBeFocused();
    await shot(page, 'materials-focus-body');
    await composer(page).focus();
    await expectNoSeriousA11y(page, 'the materials row with two materials');

    // The press: B's tab opens (the video) and its tutor shows the same session — the conversation, not a new one.
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('tutor-input').and(page.locator(':visible'))).toBeVisible();
    await expect.poll(() => shownConversation(page), { message: 'the lecture\'s tutor shows the session of the PDF' }).toBe(conversationId);
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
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
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'active']]);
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
    await hoverTip(page, chipOf(page, 'B').getByTestId('material-chip-body'));
    await expect(page.getByRole('tooltip')).toHaveText('B · 세포 신호 전달 리뷰 · PDF · 휴지통에 있음');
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
    // A deleted material keeps no kind: its tooltip has no dangling separator, and its glyph is the neutral file.
    await hoverTip(page, chipOf(page, 'B').getByTestId('material-chip-body'));
    await expect(page.getByRole('tooltip')).toHaveText('B · 세포 신호 전달 리뷰 · 삭제된 자료');
    await expect(chipOf(page, 'B').locator('svg.lucide-file')).toHaveCount(1);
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
    await expect(page.getByTestId('material-failure')).toHaveText('이 자료를 더하지 못했습니다');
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
    // At the tutor's narrowest (320) the longest line the picker can say still stands on one line.
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1000, w.getContentSize()[1]!));
    await expect.poll(async () => Math.round((await page.getByTestId('inspector-panel').boundingBox())!.width)).toBe(320);
    await typeInComposer(page, '@세포 신호 전달');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('material-failure')).toHaveText('답을 받는 중에는 자료를 더할 수 없습니다');
    expect((await page.getByTestId('material-failure').boundingBox())!.height, 'the line stands on one line at 320').toBeLessThanOrEqual(34);
    await shot(page, 'picker-busy-w320');
    // The × the window still shows on is refused by main for the same reason, and says so (it is not swallowed); the chip stays.
    await chipOf(page, 'B').getByTestId('material-remove').click();
    await expect(page.getByTestId('material-remove-failed')).toHaveText('답을 받는 중에는 자료를 뺄 수 없습니다');
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);
    await shot(page, 'materials-remove-failed');
    expect(await page.evaluate((id) => window.learn.tutor.stop({ messageId: id }), slow.tutorMessageId)).toMatchObject({ ok: true });
    await turnEnded(page, conversationId, slow.tutorMessageId);
    await hold.release();
    await clearComposer(page);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: what is typed while an @ add is in flight stays and only the @query goes; the caret the person moved is kept, taken back by the span when it stood after it', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await sessionWithLecture(page, ids);
    await holdReplies(app, ['sessions:addMaterial'], 2500);
    // The caret moved ahead of the span while the add is out: it stays at 0 (it is not carried back to where the span stood).
    await typeInComposer(page, '앞 @신호 증폭');
    await cursorTo(page, ids.model);
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(' 뒤');
    await page.keyboard.press('Home');
    await expect(composer(page), 'nothing is taken out before main has answered').toHaveValue('앞 @신호 증폭 뒤');
    expect(await chipStates(page), 'the add is still out').toEqual([['A', 'active'], ['B', 'active']]);
    await expect.poll(() => chipStates(page), { message: 'the add returned' }).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);
    await expect(composer(page), 'the typed characters stay and the span is the only thing gone').toHaveValue('앞  뒤');
    expect(await composer(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 0]);
    await expect(picker(page)).toHaveCount(0);

    // The caret after the span (where typing left it): it comes back by the length of the span, so it is still at the end of what was typed.
    await clearComposer(page);
    await typeInComposer(page, '앞 @세포 신호 전달');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(' 뒤');
    await expect(composer(page)).toHaveValue('앞 @세포 신호 전달 뒤');
    await expect.poll(() => chipStates(page), { message: 'the second add returned' }).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active'], ['D', 'active']]);
    await expect(composer(page)).toHaveValue('앞  뒤');
    expect(await composer(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([4, 4]);
    // The text area is still the focus: the next character lands after the last typed one.
    await page.keyboard.insertText('!');
    await expect(composer(page)).toHaveValue('앞  뒤!');
  } finally {
    await holdReplies(app, ['sessions:addMaterial'], 0).catch(() => undefined);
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
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    // The line under the question counts the materials the agent was let read from the moment it stands, not after the answer.
    await expect(page.getByTestId('tutor-question').last().getByTestId('sent-scope')).toHaveText(nb('자료 2'));
    await expectDisabledReason(x, '답을 받는 중입니다');
    await expectDisabledReason(page.getByTestId('add-material'), '답을 받는 중입니다');
    await x.click({ force: true });
    expect((await sessionMaterials(app, conversationId)).map((m) => m.state), 'a press on the off × takes nothing out').toEqual(['active', 'active']);
    await hoverTip(page, x);
    await expect(page.getByRole('tooltip')).toContainText('답을 받는 중입니다');
    await expectNoSeriousA11y(page, 'the materials row while an answer comes');
    await shot(page, 'materials-receiving-tooltip');
    await page.mouse.move(2, 2);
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
    // The @ is the key's hint, after the words, as the region button's ⌥⌘A is.
    await expect(page.getByRole('tooltip')).toHaveText(/^자료\s더하기@$/);
    await expect(page.locator('.tooltip .tooltip-shortcut')).toHaveText('@');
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

test('screen: a failure before the first answer gives the pending materials back with the question, and no session is left', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@세포막 강의 녹음');
    await cursorTo(page, ids.audio);
    await page.keyboard.press('Enter');
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    await nextFakeScript(page, app, 'fail-before');
    await composer(page).focus();
    await page.keyboard.insertText('답하기 전에 멈춥니다.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-failure')).toBeVisible();
    // The question and the material are back, on the new empty session the tab is on again.
    await expect(composer(page)).toHaveValue('답하기 전에 멈춥니다.');
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    await expect(chipOf(page, 'B')).toContainText(TITLES.audio);
    expect(await shownConversation(page)).toBeNull();
    expect(await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), ids.home)).toMatchObject({ ok: true, data: [] });
    // The next question carries it again (the positive control for the give-back).
    await nextFakeScript(page, app, 'answer');
    await composer(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="tutor-conversation"]:visible')).toHaveAttribute('data-drawn', '');
    const conversationId = (await shownConversation(page))!;
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.itemId, m.state])).toEqual([['A', ids.home, 'active'], ['B', ids.audio, 'active']]);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: the first question of a new session with a pending material says 자료 2 under it while the answer streams, and after', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@세포막 강의 녹음');
    await cursorTo(page, ids.audio);
    await page.keyboard.press('Enter');
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    await nextFakeScript(page, app, 'hang');
    await composer(page).focus();
    await page.keyboard.insertText('천천히 답해 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    const sent = page.getByTestId('tutor-question').last().getByTestId('sent-scope');
    await expect(sent, 'while the answer comes').toHaveText(nb('자료 2'));
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await expect(sent, 'and once it ended').toHaveText(nb('자료 2'));
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: with all 26 keys used the picker says so (a removed material still comes back under its key); the letters being composed show their rows', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const copies = Array.from({ length: 24 }, () => SAMPLE);
    const extra = await importPaths(page, copies, { allowDuplicate: true });
    const conversationId = await sessionWithLecture(page, ids);
    // Every extra material takes the next key and is taken out again: B is the lecture, C to Z are these 24: Y is the 25th key and Z the 26th.
    for (const item of extra.slice(0, 23)) {
      expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId, itemId: item.id })).toMatchObject({ ok: true });
      const keys = await sessionMaterials(app, conversationId);
      expect(await page.evaluate((a) => window.learn.sessions.removeMaterial(a), { conversationId, key: keys.at(-1)!.key })).toMatchObject({ ok: true });
    }
    expect((await sessionMaterials(app, conversationId)).map((m) => m.key).at(-1)).toBe('Y');
    // Not yet: one key is left (the positive control for the line below), so a new material is offered.
    await typeInComposer(page, '@세포 신호 전달');
    await expect(optionOf(page, ids.review)).toHaveAttribute('data-state', 'ok');
    await clearComposer(page);
    expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId, itemId: extra[23]!.id })).toMatchObject({ ok: true, data: { key: 'Z' } });
    expect(await page.evaluate((a) => window.learn.sessions.removeMaterial(a), { conversationId, key: 'Z' as const })).toMatchObject({ ok: true });
    await typeInComposer(page, '@세포 신호 전달');
    await expect(page.getByTestId('material-note')).toHaveText('이 세션에는 자료를 더 더할 수 없습니다');
    await expect(options(page)).toHaveCount(0);
    await expectNoSeriousA11y(page, 'the picker with every key used');
    await shot(page, 'picker-keys-used');
    await clearComposer(page);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: the letters being composed are the query and their rows are drawn (the mockup\'s composition)', async ({}, testInfo) => {
  const { app, page } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '세ㅍ', selectionStart: 2, selectionEnd: 2 });
    await expect(composer(page)).toHaveValue('@세ㅍ');
    await expect(options(page)).toHaveCount(6);
    await shot(page, 'picker-composing');
    await cdp.send('Input.insertText', { text: '세ㅍ' });
  } finally {
    await app.close();
  }
});

/** The chips of the last answer in the column, by the cite they are. */
const lastAnswer = (page: import('@playwright/test').Page) => page.locator('[data-testid="tutor-answer"]:visible').last();

test('screen: an answer across materials — the out-of-scope read is refused; B\'s paragraph and C\'s time go, keyed, and a press on B opens B\'s tab on the same session with the paragraph marked; the keyless cite is A\'s; once B is out its cite is "출처 없음" with that reason', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    // A is the home PDF; @ brings a PDF (B) and a recording (C).
    await typeInComposer(page, '@신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await typeInComposer(page, '@세포막 강의');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending'], ['C', 'pending']]);

    // A passage of A's page in the basket of a session of three materials carries A's letter, and its focus ring clears it.
    await attachPassage(page);
    const basket = page.getByTestId('passage-chip-body');
    await expect(basket.getByTestId('material-badge')).toHaveText('A');
    await shot(page, 'basket-keyed-chip');
    // By the keyboard, as a person reaches it (its ring is the keyboard's): from the text area, back over × to the chip's body.
    await composer(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(basket).toBeFocused();
    await shot(page, 'basket-keyed-chip-focus');

    // A read of a material the session does not hold is refused, and says so in its chip (the positive control for the reads below).
    await tutorFakeScript(app, 'inject');
    const conversationId = await askInComposer(page, '자료를 읽어 주세요.');
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'active'], ['C', 'active']]);
    const refused = lastAnswer(page).getByTestId('tool-chip').and(page.locator('[data-kind="refused"]'));
    await expect(refused).toHaveCount(1);
    await expect(refused).toHaveAccessibleName('범위 밖 요청을 거절함');
    await refused.scrollIntoViewIfNeeded();
    await shot(page, 'multi-refused');

    await tutorFakeScript(app, 'materials');
    await askInComposer(page, '자료를 하나씩 읽어 주세요.');
    const answer = lastAnswer(page);
    const chip = (key: string) => answer.locator(`[data-testid="cite-chip"][data-key="${key}"]`);
    // B's paragraph, C's cue and the keyless cite of A: each is a chip that goes, with its material's letter in its name.
    await expect(chip('B')).toHaveAttribute('data-cite', 'go');
    await expect(chip('B')).toHaveAttribute('data-page', '2');
    await expect(chip('B')).toHaveAttribute('data-para', '1');
    await expect(chip('B')).toHaveAccessibleName(/^B\s+2쪽\s¶1$/);
    await expect(chip('C')).toHaveAttribute('data-cite', 'go');
    await expect(chip('C')).toHaveAttribute('data-time', '0:11');
    await expect(chip('C')).toHaveAccessibleName(/^C\s+0:11$/);
    // A has two: its own page by paragraph, and the one the tutor wrote without a key, which is A's page 1.
    const keyless = answer.locator('[data-testid="cite-chip"][data-key="A"][data-page="1"]');
    await expect(chip('A')).toHaveCount(2);
    await expect(keyless).toHaveAttribute('data-cite', 'go');
    await expect(keyless).toHaveAccessibleName(/^A\s+1쪽$/);
    await expect(chip('B').getByTestId('material-badge')).toHaveText('B');
    // The letter lies inside its chip, four pixels before the label (a badge hanging out of its chip was the critique's major finding).
    for (const k of ['A', 'B', 'C']) {
      for (const one of await chip(k).all()) {
        // A page chip's words are a text node of its own (no box); a paragraph's and a time's are in a .num.
        const words = one.locator('.num, .cite-label');
        const [outer, badge, label] = await Promise.all([one.boundingBox(), one.getByTestId('material-badge').boundingBox(), (await words.count()) === 0 ? null : words.first().boundingBox()]);
        expect(badge!.x, `${k}: the badge starts inside the chip`).toBeGreaterThanOrEqual(outer!.x);
        expect(badge!.y).toBeGreaterThanOrEqual(outer!.y);
        expect(badge!.y + badge!.height).toBeLessThanOrEqual(outer!.y + outer!.height + 0.5);
        expect(badge!.x + badge!.width).toBeLessThanOrEqual(outer!.x + outer!.width);
        if (label !== null) expect(label.x - (badge!.x + badge!.width)).toBeGreaterThanOrEqual(3);
      }
    }
    // Its read chips say which material each was of.
    await expect(answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]')).toHaveAccessibleName('B 1–2쪽 읽음');
    await expect(answer.locator('[data-testid="tool-chip"][data-kind="transcript"][data-key="C"]')).toBeVisible();
    await answer.scrollIntoViewIfNeeded();
    await page.mouse.move(2, 2);
    await shot(page, 'multi-answer');
    await hoverTip(page, chip('B'));
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe(`B · ${TITLES.review} · 2쪽 문단 1로 이동`);
    await shot(page, 'multi-cite-tooltip', { keepPointer: true });
    await page.mouse.move(2, 2);
    // A keyed read chip's tooltip names its material in a session of several (the keyed pair of the tooltip, then a transcript's).
    const readTipB = answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]');
    await hoverTip(page, readTipB);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe('B 자료의 1–2쪽 본문을 읽었습니다');
    await shot(page, 'multi-read-tip-b', { keepPointer: true });
    const heardC = answer.locator('[data-testid="tool-chip"][data-kind="transcript"][data-key="C"]');
    await hoverTip(page, heardC);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toMatch(/^C 자료의 \d+:\d{2}–\d+:\d{2} 대본을 읽었습니다$/);
    await shot(page, 'multi-transcript-tip-c', { keepPointer: true });
    await page.mouse.move(2, 2);
    // The rings of the keyboard: a keyed cite chip and a keyed tool chip, inside the chip past the letter.
    await chip('B').focus();
    await expect(chip('B')).toBeFocused();
    await shot(page, 'multi-cite-focus', { keepPointer: true });
    const readB = answer.locator('[data-testid="tool-chip"][data-kind="read"][data-key="B"]');
    await readB.focus();
    await shot(page, 'multi-toolchip-focus', { keepPointer: true });
    await composer(page).focus();
    await expectNoSeriousA11y(page, 'an answer across three materials');

    // Copied, the keys stay with the cites that name another material, and the legend names each cited material once (the letters mean nothing outside the app).
    await answer.getByTestId('tutor-copy').click();
    // The copy lands a moment after the click (navigator.clipboard.writeText answers later): a read at once got the macOS pasteboard of an earlier test (Mac run 47799817672).
    await expect.poll(async () => nb(await readClipboard(app)), { message: 'the answer copied' }).toContain('(B: 2쪽 ¶1)');
    const copied = nb(await readClipboard(app));
    expect(copied).toContain('(B: 2쪽 ¶1)');
    expect(copied).toContain('(C: 0:11)');
    expect(copied).toContain('(A: 1쪽)');
    expect(copied.split('\n\n').at(-1)).toBe([`A: ${TITLES.home}`, `B: ${TITLES.review}`, `C: ${TITLES.lecture}`].join('\n'));
    await shot(page, 'multi-copied');

    // The press on C's cue brings C's tab forward on the same session.
    await chip('C').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page), { message: 'the recording\'s tutor shows the session' }).toBe(conversationId);
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownConversation(page)).toBe(conversationId);

    // The press on B opens B's tab on the same session, its paragraph marked there and the chip ringed in that tab.
    await chip('B').click();
    await expect(readerTab(page, ids.review)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page), { message: 'B\'s tutor shows the session of the PDF' }).toBe(conversationId);
    await expect(page.getByTestId('cite-para').first(), 'the stored paragraph maps onto the text layer').toBeVisible();
    // The chip that sent the reader here is ringed in this tab (it is the current one there) and in no chip of the tab that pressed it.
    await expect(page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-key="B"].is-current')).toHaveCount(1);
    await shot(page, 'multi-open-b');
    // A's own tab, and a press on A's cite stays in it.
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownConversation(page)).toBe(conversationId);
    await expect(page.locator('[data-testid="tutor-answer"]:visible [data-testid="cite-chip"].is-current'), 'the tab that pressed it rings nothing').toHaveCount(0);
    await keyless.click();
    await expect(readerTab(page, ids.home)).toHaveAttribute('aria-selected', 'true');

    // While an answer comes, a cite of another material is "확인 중" (the renderer knows no paragraph that was read): held at its first pieces.
    await tutorFakeScript(app, 'materials');
    const hold = await holdAnswerAfter(app, 6);
    await typeInComposer(page, '한 번 더 읽어 주세요.');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    await expect(page.locator('[data-testid="tutor-answer"][data-status="streaming"] [data-testid="cite-chip"][data-cite="checking"]').first()).toBeVisible();
    await page.locator('[data-testid="tutor-answer"][data-status="streaming"] [data-cite="checking"]').first().scrollIntoViewIfNeeded();
    await shot(page, 'multi-checking');
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);

    // B leaves the session; the next answer's cite of it is "출처 없음" with the reason, and the older chips of B are not pressable.
    await chipOf(page, 'B').getByTestId('material-remove').click();
    await expect.poll(async () => (await sessionMaterials(app, conversationId)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'removed'], ['C', 'active']]);
    // The cite of B that was verified in its own answer cannot be pressed any more, keeps its letter and says why.
    const wasB = page.locator('[data-testid="tutor-answer"]:visible').nth(1).locator('[data-testid="cite-chip"][data-key="B"][data-para="1"]');
    await expect(wasB).toHaveAttribute('data-cite', 'lost');
    await expect(wasB.getByTestId('material-badge')).toHaveText('B');
    await hoverTip(page, wasB);
    // A cite that was verified is not unverified: the reason stands alone, with no prefix (the unverified chip below keeps its prefix).
    await expect(page.getByRole('tooltip')).toHaveText('B 자료는 이 세션에서 뺐습니다');
    await shot(page, 'multi-lost-chip', { keepPointer: true });
    await page.mouse.move(2, 2);
    await tutorFakeScript(app, 'unverified');
    await askInComposer(page, '다시 읽어 주세요.');
    const doubt = lastAnswer(page);
    const gone = doubt.locator('[data-testid="cite-chip"][data-key="B"]');
    await expect(gone).toHaveAttribute('data-cite', 'none');
    await expect(gone).toHaveText('출처 없음');
    await hoverTip(page, gone);
    await expect(page.getByRole('tooltip')).toHaveText('확인되지 않은 인용 · B 자료는 이 세션에서 뺐습니다');
    await shot(page, 'multi-tip-removed');
    const none = doubt.locator('[data-testid="cite-chip"][data-key="F"]');
    await hoverTip(page, none);
    await expect(page.getByRole('tooltip')).toHaveText('확인되지 않은 인용 · 이 세션에 F 자료가 없습니다');
    await shot(page, 'multi-tip-no-key');
    await page.mouse.move(2, 2);
    // A paragraph past the page's count says how many it has; the notice is told by main's reasons (some of its cites are inside a material, so the button stays).
    const past = doubt.locator('[data-testid="cite-chip"][data-para="99"]').first();
    await expect(past).toHaveAttribute('data-cite', 'none');
    await hoverTip(page, past);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toMatch(/^확인되지 않은 인용 · \d+쪽에는 문단 \d+개가 있습니다$/);
    await shot(page, 'multi-tip-outside-para');
    await page.mouse.move(2, 2);
    const notice = page.getByTestId('tutor-unverified').last();
    await expect(notice).toBeVisible();
    await notice.scrollIntoViewIfNeeded();
    await shot(page, 'multi-unverified');
    await expectNoSeriousA11y(page, 'the unverified notice of several materials');
    // The button asks again from the source. Only A's page is left inside the session, so its bubble keeps T1a's words with no letter (the
    // mixed form, with a letter before each place, is the search spec's).
    await notice.getByTestId('tutor-reground').click();
    const ask = page.getByTestId('tutor-question').last();
    await expect.poll(async () => nb(await ask.innerText())).toMatch(/^\d+쪽을 먼저 읽고 다시 답해 주세요\./);
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await ask.scrollIntoViewIfNeeded();
    await shot(page, 'multi-reground');
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: the 세션 lists are by active material — a session is under each material it holds (reader panes, a recording\'s too, the library\'s groups), a row of several materials says 자료 N개, and a material taken out or in the trash has none of it', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    // A is the home PDF; B is a PDF and C a recording. The fake agent's session S holds all three; T is another agent's (seeded), also A, B, C.
    for (const [q, id] of [['@신호 전달 리뷰', ids.review], ['@세포막 강의', ids.lecture]] as const) {
      await typeInComposer(page, q);
      await cursorTo(page, id);
      await page.keyboard.press('Enter');
      await clearComposer(page);
    }
    const s = await askInComposer(page, '세 자료를 함께 읽어 주세요.');
    const { conversationIds: [t] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['다른 에이전트의 질문'] });
    // W is another agent's session of A alone, from yesterday: a single-material row beside the multi-material ones.
    const { conversationIds: [w] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', questions: ['A만 있는 지난 질문'], startedAt: new Date(Date.now() - 26 * 3_600_000).toISOString() });
    const rows = (group: string) => page.getByTestId(group).getByTestId('session-row');
    const rowIn = (group: string, id: string) => page.getByTestId(group).locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);

    // A's pane: both sessions. The fake agent's keeps its flask however many materials it holds; another agent's several-material session is messages-square.
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(3);
    await expect(rowIn('reader-sessions', w!)).toHaveAttribute('data-icon', 'message-square');
    await expect(rowIn('reader-sessions', w!)).not.toHaveAccessibleDescription(/자료/);
    await expect(rowIn('reader-sessions', s)).toHaveAttribute('data-icon', 'flask-conical');
    await expect(rowIn('reader-sessions', t!)).toHaveAttribute('data-icon', 'messages-square');
    await expect(rowIn('reader-sessions', t!).locator('.lucide-messages-square')).toHaveCount(1);
    await expect(rowIn('reader-sessions', t!)).toHaveAccessibleDescription(/^오늘\s오[전후]\s\d{1,2}:\d{2}\s·\s자료\s3개$/);
    await expect(rowIn('reader-sessions', s)).toHaveAccessibleDescription(/^오늘\s오[전후]\s\d{1,2}:\d{2}\s·\s가짜\s에이전트\s·\s자료\s3개$/);
    await hoverTip(page, rowIn('reader-sessions', t!));
    await expect.poll(async () => nb(await page.getByTestId('session-tip').innerText())).toMatch(/^다른 에이전트의 질문 · 오늘 오[전후] \d{1,2}:\d{2} · 자료 3개$/);
    await shot(page, 'sessions-reader-multi-tip', { keepPointer: true });
    await page.mouse.move(2, 2);
    // The multi-material session the tutor shows is the selected row.
    await rowIn('reader-sessions', t!).click();
    await expect(rowIn('reader-sessions', t!)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page)).toBe(t);
    await shot(page, 'sessions-reader-multi');
    await expectNoSeriousA11y(page, 'the reader\'s session pane with sessions of three materials');

    // B's tab and C's tab (a recording's reader: the same pane) list the two sessions that hold them (W is A's alone).
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.review)).toHaveAttribute('aria-selected', 'true');
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(2);
    await readerTab(page, ids.home).click();
    await chipOf(page, 'C').getByTestId('material-chip-body').click();
    await expect(readerTab(page, ids.lecture)).toHaveAttribute('aria-selected', 'true');
    // ⌥⌘5 is on once the recording has drawn its first frame (videoOpen): until then the menu item is off, and on the macOS runner that
    // took longer than the menu wait's 5 s (Mac run 47799817672).
    await videoReady(page);
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rows('reader-sessions')).toHaveCount(2);
    await expect(rowIn('reader-sessions', t!)).toHaveAttribute('data-icon', 'messages-square');
    await shot(page, 'sessions-time-reader');
    await expectNoSeriousA11y(page, 'a recording\'s session pane');

    // The library: one group per material, the session under each; a row opens the tab of ITS group's material on that session.
    await libraryTab(page).click();
    const section = page.getByTestId('library-sessions');
    const group = (title: string) => section.locator('[data-testid="session-group"]', { has: page.getByTestId('session-item-line').filter({ hasText: title }) });
    await expect(group(TITLES.home).getByTestId('session-row')).toHaveCount(3);
    for (const title of [TITLES.review, TITLES.lecture]) await expect(group(title).getByTestId('session-row')).toHaveCount(2);
    await expect(group(TITLES.home).locator(`[data-testid="session-row"][data-conversation-id="${w!}"]`)).toHaveAttribute('data-icon', 'message-square');
    await expect(section.getByTestId('session-group')).toHaveCount(3);
    await shot(page, 'sessions-library-groups');
    // The keyboard's ring on one copy, in a lower group (↓ then ↑ so it is the keyboard's).
    await group(TITLES.review).locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await expect(section.locator('[data-testid="session-row"]:focus')).toHaveCount(1);
    await expect(group(TITLES.review).locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`)).toBeFocused();
    await shot(page, 'sessions-library-focus', { keepPointer: true });
    await expectNoSeriousA11y(page, 'the library\'s session section grouped by material');
    await readerTab(page, ids.review).click();
    await libraryTab(page).click();
    await group(TITLES.review).locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`).click();
    await expect(readerTab(page, ids.review)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page), { message: 'the tab of the pressed group\'s material shows the session' }).toBe(t);

    // S's B leaves it: B's list has T alone, A's and C's still S too (the positive controls are the counts above).
    await readerTab(page, ids.home).click();
    await expect.poll(() => shownConversation(page)).not.toBeNull();
    await page.evaluate((id) => window.learn.tutor.view({ view: null }).then(() => window.learn.sessions.removeMaterial({ conversationId: id, key: 'B' })), s);
    await expect.poll(async () => (await sessionMaterials(app, s)).map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'removed'], ['C', 'active']]);
    await libraryTab(page).click();
    await expect(group(TITLES.review).getByTestId('session-row')).toHaveCount(1);
    await expect(group(TITLES.review).locator(`[data-testid="session-row"][data-conversation-id="${s}"]`)).toHaveCount(0);
    await expect(group(TITLES.lecture).locator(`[data-testid="session-row"][data-conversation-id="${s}"]`)).toHaveCount(1);
    expect(await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), ids.review)).toMatchObject({ ok: true, data: [expect.objectContaining({ id: t })] });

    // C goes to the trash: its group is gone, and a session's count is of its ACTIVE materials (spec 6.11, 5.5), so what is counted is what is listed:
    // T had A, B, C (two now), S had A and C after B left (one: it is a single-material session again). U is another agent's session of A and C alone.
    const { conversationIds: [u] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', materials: [ids.lecture], questions: ['한 자료가 남은 질문'] });
    await expect(group(TITLES.lecture).locator(`[data-testid="session-row"][data-conversation-id="${u!}"]`)).toHaveCount(1);
    await trashItems(page, [ids.lecture]);
    await expect(section.getByTestId('session-group')).toHaveCount(2);
    await expect(group(TITLES.lecture)).toHaveCount(0);
    const inHome = (id: string) => group(TITLES.home).locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);
    await expect(inHome(t!)).toHaveAttribute('data-icon', 'messages-square');
    await expect(inHome(u!)).toHaveAttribute('data-icon', 'message-square');
    await expect(inHome(u!)).not.toHaveAccessibleDescription(/자료/);
    await expect(inHome(s)).not.toHaveAccessibleDescription(/자료/);
    await expect(inHome(s)).toHaveAccessibleDescription(/가짜\s에이전트$/);
    await hoverTip(page, inHome(t!));
    await expect.poll(async () => nb(await page.getByTestId('session-tip').innerText())).toMatch(/ · 자료 2개$/);
    // The same session is under A and B only, and says two: the count is the groups it is in.
    await expect(group(TITLES.review).locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`)).toHaveCount(1);
    await shot(page, 'sessions-library-after-trash', { keepPointer: true });
    await page.mouse.move(2, 2);
    // A restore brings C back with its count.
    expect(await page.evaluate((id) => window.learn.library.restore({ itemIds: [id] }), ids.lecture)).toMatchObject({ ok: true });
    await expect(section.getByTestId('session-group')).toHaveCount(3);
    await expect(inHome(t!)).toHaveAccessibleDescription(/자료\s3개$/);
    await expect(inHome(u!)).toHaveAccessibleDescription(/자료\s2개$/);
  } finally {
    await app.close();
  }
});

test('screen: a session of several materials has one row in each group of the library; 이름 바꾸기 names the row whose menu opened (one field, focused there), every copy then shows the new name and the focus is back on that row; 세션 삭제 on a lower copy puts the focus on the row after it, not on another copy of the deleted session', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    // V is a session of A alone (older); T holds A, B and C: under A it is above V.
    await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', questions: ['A만 있는 질문'], startedAt: '2026-11-10T09:00:00.000Z' });
    const { conversationIds: [t] } = await seedSessions(app, { itemId: ids.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', materials: [ids.review, ids.lecture], questions: ['세 자료의 질문'] });
    await libraryTab(page).click();
    const section = page.getByTestId('library-sessions');
    const copy = (title: string, id: string) => section.locator('[data-testid="session-group"]', { has: page.getByTestId('session-item-line').filter({ hasText: title }) }).locator(`[data-testid="session-row"][data-conversation-id="${id}"]`);
    // Positive control: three copies of T, each in its own group, and each its own row.
    for (const title of [TITLES.home, TITLES.review, TITLES.lecture]) await expect(copy(title, t!)).toHaveCount(1);
    await expect(section.locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`)).toHaveCount(3);
    expect(await section.locator('[data-testid="session-row"]').evaluateAll((els) => new Set(els.map((e) => e.getAttribute('data-row-key'))).size)).toBe(4);

    // 이름 바꾸기 from the menu of the copy in B's group: one name field, in that row, with the focus.
    await stubContextMenu(app, '이름 바꾸기');
    await copy(TITLES.review, t!).click({ button: 'right' });
    const field = section.getByTestId('session-name-input');
    await expect(field).toHaveCount(1);
    await expect(field).toBeFocused();
    await expect(copy(TITLES.review, t!).getByTestId('session-name-input')).toHaveCount(1);
    await shot(page, 'sessions-rename-one-row');
    await page.keyboard.insertText('새 이름');
    await page.keyboard.press('Enter');
    for (const title of [TITLES.home, TITLES.review, TITLES.lecture]) await expect(copy(title, t!)).toHaveText('새 이름');
    await expect(section.getByTestId('session-name-input')).toHaveCount(0);
    await expect(copy(TITLES.review, t!), 'the focus is back on the row that was named').toBeFocused();

    // 세션 삭제 from the keyboard on the copy in C's group: T goes from every group, the focus goes to the row after it, V (never another copy of T).
    await copy(TITLES.lecture, t!).focus();
    await expect.poll(() => menuLabel(app, 'item.trash')).toBe('세션 삭제');
    await runMenuAccelerator(app, 'item.trash');
    await expect(section.locator(`[data-testid="session-row"][data-conversation-id="${t!}"]`)).toHaveCount(0);
    await expect(section.locator('[data-testid="session-row"]:focus'), 'the focus is on a row').toHaveCount(1);
    await expect(section.locator('[data-testid="session-row"]:focus')).toHaveText('A만 있는 질문');
  } finally {
    await app.close();
  }
});
