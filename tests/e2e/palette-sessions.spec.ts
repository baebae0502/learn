// T1b Task 19 (spec 9, approved mockup 7): past sessions in the ⌘K palette — found by every word of their name and first question, listed after
// the commands with their home and date, opened in their home's tab. The fake agent only.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { holdReplies } from './dnd-helpers';
import { createCollection, ipcCalls, libraryTab, mainWindow, readerTab, runMenuCommand, seedMetadata, seedSessions, trashItems } from './helpers';
import { TITLES, atMaterials, nb, shot, shownConversation } from './tutor-scene';

const sessionRows = (page: Page) => page.getByTestId('palette-session');
const rowOf = (page: Page, id: string) => page.locator(`[data-testid="palette-session"][data-conversation-id="${id}"]`);
const ids = (rows: Locator) => rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-conversation-id')));
const tailOf = async (row: Locator) => nb((await row.locator('.p-sub').textContent()) ?? '');
const TIME = '(?:오늘|어제) 오[전후] \\d{1,2}:\\d{2}';

async function openWith(page: Page, app: Parameters<typeof runMenuCommand>[0], query: string): Promise<void> {
  await runMenuCommand(app, 'app.palette');
  await page.getByTestId('palette-input').fill(query);
}
async function closeAndWait(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('palette')).toHaveCount(0);
}
/** The palette has come in: pop-in slides it 4 px down over 160 ms, so a row's place read before the end is not where it stays. */
async function poppedIn(page: Page): Promise<void> {
  await expect.poll(() => page.locator('.palette-modal').evaluate((el) => el.getAnimations().length + (el.hasAttribute('data-entering') ? 1 : 0))).toBe(0);
}

test('screen: ⌘K lists the sessions of a query after the commands — the name marked by the first word, a question-only match unmarked, the home and the day, 외 N개, 가짜 에이전트; ↩ and a click open the home tab on that session', async ({}, testInfo) => {
  const { app, page, ids: item } = await atMaterials(testInfo);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const one = async (o: Parameters<typeof seedSessions>[1]) => (await seedSessions(app, o)).conversationIds[0]!;
    const base = { sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0 } as const;
    const a = await one({ ...base, itemId: item.home, agent: 'claude', questions: ['세포 신호를 세 줄로 정리해 주세요'] });
    const b = await one({ ...base, itemId: item.home, agent: 'claude', questions: ['신호 전달 경로가 궁금합니다'], searchable: ['세포 안에서 일어나는 일입니까'] });
    const c = await one({ ...base, itemId: item.lecture, questions: ['세포막 강의 요약'] }); // the fake agent's
    const e = await one({ ...base, itemId: item.home, agent: 'claude', materials: [item.review, item.lecture], questions: ['세포 세 자료 비교'] });
    const k = await one({ ...base, itemId: item.home, agent: 'claude', questions: ['세포 지난 질문'], startedAt: '2026-10-12T12:00:00.000Z' });
    await one({ ...base, itemId: item.home, agent: 'claude', questions: ['증폭 배율은 어떻게 정해집니까'] });

    // Sessions alone: a word no title holds. The search row follows under the 명령 header, as the mockup draws it.
    await libraryTab(page).click();
    await openWith(page, app, '배율');
    await expect(sessionRows(page)).toHaveCount(1);
    await expect(page.getByTestId('palette-result')).toHaveCount(0);
    await expect(page.locator('.p-group')).toHaveText(['세션', '명령']);
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    await expect(sessionRows(page).first().locator('mark')).toHaveText('배율');
    await expect(page.getByTestId('palette-status')).toHaveText('세션 1개');
    await shot(page, 'palette-sessions-only');
    await expectNoSeriousA11y(page, 'the palette with sessions alone');
    await closeAndWait(page);

    // 세포: materials, then sessions — the ones that name it first, the newest first, then the one that holds it in its first question.
    await openWith(page, app, '세포');
    await expect(sessionRows(page)).toHaveCount(5);
    expect(await ids(sessionRows(page))).toEqual([e, c, a, k, b]);
    await expect(page.locator('.p-group')).toHaveText(['자료', '세션', '명령']);
    expect(await page.locator('[data-testid="palette-result"], [data-testid="palette-session"], [data-testid="palette-search-library"]').evaluateAll((els) => els.map((x) => x.getAttribute('data-testid'))))
      .toEqual([...Array(5).fill('palette-result'), ...Array(5).fill('palette-session'), 'palette-search-library']);
    // Each row: the name with its first word marked, the home, the day.
    await expect(rowOf(page, a).locator('.p-title mark')).toHaveText('세포');
    await expect(rowOf(page, a).locator('.p-title')).toHaveText('세포 신호를 세 줄로 정리해 주세요');
    expect(await tailOf(rowOf(page, a))).toMatch(new RegExp(`^${TITLES.home} · ${TIME}$`));
    await expect(rowOf(page, a)).toHaveAttribute('data-testid', 'palette-session');
    // Found by its first question only: nothing in the name is marked.
    await expect(rowOf(page, b).locator('.p-title')).toHaveText('신호 전달 경로가 궁금합니다');
    await expect(rowOf(page, b).locator('mark')).toHaveCount(0);
    // The fake agent's row says so after the name, in its own home.
    await expect(rowOf(page, c).locator('.p-fake')).toHaveText('· 가짜 에이전트');
    await expect(rowOf(page, a).locator('.p-fake')).toHaveCount(0);
    expect(await tailOf(rowOf(page, c))).toMatch(new RegExp(`^${TITLES.lecture} · ${TIME}$`));
    expect(await rowOf(page, c).locator('.icon').evaluate((el) => el.getAttribute('class'))).toContain('lucide-flask-conical');
    // Several materials: 외 2개 after the home, the pair of bubbles.
    expect(await tailOf(rowOf(page, e))).toMatch(new RegExp(`^${TITLES.home} 외 2개 · ${TIME}$`));
    expect(await rowOf(page, e).locator('.icon').evaluate((el) => el.getAttribute('class'))).toContain('lucide-messages-square');
    expect(await rowOf(page, a).locator('.icon').evaluate((el) => el.getAttribute('class'))).toContain('lucide-message-square');
    // An older day is the date alone.
    expect(await tailOf(rowOf(page, k))).toBe(`${TITLES.home} · 2026. 10. 12.`);
    await expect(page.getByTestId('palette-status')).toHaveText('자료 5개, 세션 5개');
    // The list has grown with the window up to mockup 7's scene (496 high: three headers, eleven rows): at 1440 x 900 every group, all five
    // sessions and the search row are in view with nothing to scroll. A display that cannot give the window that height (the macOS runner's
    // 1024 x 768 gives a content of 684, Mac run 47799817672) leaves the list as high as the window lets it be — 112 above the palette, the
    // toolbar, the 36 footer and a 24 margin taken off — and the rest scrolls.
    const options = page.locator('.p-options');
    const room = await options.evaluate((el) => ({ scrolls: el.scrollHeight > el.clientHeight, bottom: el.getBoundingClientRect().bottom }));
    const shown = await page.evaluate(() => ({
      window: innerHeight,
      toolbar: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toolbar-height')),
      list: document.querySelector('.palette .p-list')!.getBoundingClientRect().height,
    }));
    const reach = Math.max(360, Math.min(496, shown.window - 112 - shown.toolbar - 36 - 24));
    if (reach === 496) {
      expect(room.scrolls).toBe(false);
      for (const row of [...(await sessionRows(page).all()), page.getByTestId('palette-search-library')]) {
        const box = (await row.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(room.bottom);
      }
    } else {
      expect(room.scrolls, `a window ${shown.window} high is too low for the whole scene: the list scrolls`).toBe(true);
      expect(shown.list, `the list as high as a window ${shown.window} high lets it be`).toBeCloseTo(reach, 0);
    }
    // Three states of the one list for the eye: the first row, the several-material row, the fake agent's.
    await shot(page, 'palette-sessions-fake');
    await page.keyboard.press('ArrowDown'); // second material: the cursor off the first row without leaving the materials
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await expect(rowOf(page, e)).toHaveAttribute('data-focused', 'true');
    await shot(page, 'palette-sessions-multi');
    await page.keyboard.press('ArrowUp');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expectNoSeriousA11y(page, 'the palette with items, sessions and the search row');

    // The keyboard: ↓ to the fake session of the lecture; the cursor row carries ↩ and 열기.
    const down = (n: number) => Array.from({ length: n }).reduce<Promise<void>>((p) => p.then(() => page.keyboard.press('ArrowDown')), Promise.resolve());
    await down(6); // five materials, then e, c
    await expect(rowOf(page, c)).toHaveAttribute('data-focused', 'true');
    await expect(page.locator('.p-foot .row').nth(1)).toContainText('열기');
    await shot(page, 'palette-sessions-focus');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect(readerTab(page, item.lecture)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page)).toBe(c);

    // A click does the same, for a session of the home PDF.
    await libraryTab(page).click();
    await openWith(page, app, '세포');
    await rowOf(page, e).click();
    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect(readerTab(page, item.home)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => shownConversation(page)).toBe(e);
  } finally {
    await app.close();
  }
});

test('a session that was deleted, and one whose home is in the trash, are not found (the same query finds them before)', async ({}, testInfo) => {
  const { app, page, ids: item } = await atMaterials(testInfo);
  try {
    const base = { sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude' } as const;
    const gone = (await seedSessions(app, { ...base, itemId: item.home, questions: ['튜터 질문 지움'] })).conversationIds[0]!;
    const trashed = (await seedSessions(app, { ...base, itemId: item.audio, questions: ['튜터 휴지통 질문'] })).conversationIds[0]!;
    const kept = (await seedSessions(app, { ...base, itemId: item.home, questions: ['튜터 남는 질문'] })).conversationIds[0]!;
    await libraryTab(page).click();
    await openWith(page, app, '튜터');
    await expect(sessionRows(page)).toHaveCount(3);
    expect((await ids(sessionRows(page))).sort()).toEqual([gone, trashed, kept].sort());
    await closeAndWait(page);

    expect(await page.evaluate((id) => window.learn.sessions.delete({ conversationId: id }), gone)).toMatchObject({ ok: true });
    expect(await trashItems(page, [item.audio])).toBe(1);
    await openWith(page, app, '튜터');
    await expect(rowOf(page, kept)).toBeVisible(); // positive: the answer came
    await expect(sessionRows(page)).toHaveCount(1);
    await expect(page.getByTestId('palette-status')).toHaveText('명령 1개, 세션 1개'); // 튜터 is a command's word too
  } finally {
    await app.close();
  }
});

test('a late answer moves nothing above it: the cursor stays on its command row, or on the search row, and the search row ends the list — headless behind a divider when a command matched', async ({}, testInfo) => {
  const { app, page, ids: item } = await atMaterials(testInfo);
  try {
    // A material, a command and a session that hold one word.
    await seedMetadata(page, item.model, {}, '설정 가능한 증폭 모델');
    const s = (await seedSessions(app, { itemId: item.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', questions: ['설정 방법을 알려 주세요'] })).conversationIds[0]!;
    await libraryTab(page).click();
    const cursor = page.locator('[data-testid="palette"] [role="option"][data-focused]');
    const kinds = () => page.locator('[data-testid="palette-result"], [data-testid="palette-collection"], [data-testid="palette-item"], [data-testid="palette-session"], [data-testid="palette-search-library"]').evaluateAll((els) => els.map((x) => x.getAttribute('data-testid')));

    await holdReplies(app, ['sessions:search'], 700);
    await openWith(page, app, '설정');
    await expect(page.getByTestId('palette-result')).toHaveCount(1);
    await expect(page.locator('[data-testid="palette-item"][data-command-id="app.settings"]')).toBeVisible();
    expect(await kinds()).toEqual(['palette-result', 'palette-item', 'palette-search-library']); // no session yet, the search row under 명령
    await page.keyboard.press('ArrowDown'); // the command row
    const command = page.locator('[data-testid="palette-item"][data-command-id="app.settings"]');
    await expect(command).toHaveAttribute('data-focused', 'true');
    // The places compared are the ones the palette stays at: read mid pop-in, the row was 1.18 px above its place (CI 47986700431).
    await poppedIn(page);
    const before = await command.boundingBox();
    const resultTop = await page.getByTestId('palette-result').boundingBox();
    await expect(rowOf(page, s)).toBeVisible({ timeout: 10_000 }); // the held answer came
    expect(await kinds()).toEqual(['palette-result', 'palette-item', 'palette-session', 'palette-search-library']);
    await expect(command).toHaveAttribute('data-focused', 'true');
    await expect(cursor).toHaveCount(1);
    expect((await command.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    expect((await page.getByTestId("palette-result").boundingBox())!.y).toBeCloseTo(resultTop!.y, 0);
    // The search row, with no header, behind a divider.
    await expect(page.locator('.p-group')).toHaveText(['자료', '명령', '세션']);
    const tail = page.locator('.p-tail');
    await expect(tail.getByTestId('palette-search-library')).toBeVisible();
    await expect(tail.locator('.p-group')).toHaveCount(0);
    expect(await tail.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth))).toBeGreaterThan(0);
    await expect(page.getByTestId('palette-status')).toHaveText('자료 1개, 명령 1개, 세션 1개');
    await shot(page, 'palette-sessions-mixed');
    await expectNoSeriousA11y(page, 'the palette with a material, a command, a session and the headless search row');
    await closeAndWait(page);

    // The cursor on the search row (the last row) stays there when the answer adds the session before it.
    await openWith(page, app, '설정');
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('palette-search-library')).toHaveAttribute('data-focused', 'true');
    await expect(rowOf(page, s)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('palette-search-library')).toHaveAttribute('data-focused', 'true');
    await expect(cursor).toHaveCount(1);
    await holdReplies(app, ['sessions:search'], 0);
  } finally {
    await app.close();
  }
});

test('narrow: a session row keeps its day whole at 1024 px; a query nothing holds still says so, with no session row', async ({}, testInfo) => {
  const { app, page, ids: item } = await atMaterials(testInfo, { width: 1024 });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1024, 768));
    await expect.poll(() => page.evaluate(() => innerHeight)).toBeLessThanOrEqual(768); // the window the check below is about (a screen of 768 gives a pixel less)
    // A home title longer than the row: it gives way, "외 2개" and the day do not.
    const LONG = '분자생물학 6장 · 신호 전달과 세포 안의 증폭 경로를 다루는 아주 긴 제목의 장 개요와 연습 문제 모음';
    await seedMetadata(page, item.home, {}, LONG);
    const { conversationIds: [s] } = await seedSessions(app, { itemId: item.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', materials: [item.review, item.lecture], questions: ['세포막 강의와 교재가 신호 증폭을 어떻게 설명하는지 비교해 주세요'] });
    await libraryTab(page).click();
    await openWith(page, app, '세포막');
    await expect(rowOf(page, s!)).toBeVisible();
    const row = rowOf(page, s!);
    const when = row.locator('.p-count');
    expect(nb(await when.textContent() ?? '')).toMatch(new RegExp(`^ 외 2개 · ${TIME}$`));
    const home = row.locator('.p-sub .ellipsis');
    expect(await home.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true); // the home's name is what was cut
    // The cap is on the home's name, not on the whole tail (N1): the name is about 168 px and the session's own name keeps about 320 of the row.
    expect((await home.boundingBox())!.width).toBeLessThanOrEqual(168.5);
    expect((await row.locator('.p-title').boundingBox())!.width).toBeGreaterThanOrEqual(300);
    const box = (await row.boundingBox())!;
    const wb = (await when.boundingBox())!;
    expect(wb.x + wb.width).toBeLessThanOrEqual(box.x + box.width);
    expect(await row.locator('.p-title').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true); // the long name gave way, the day did not
    await shot(page, 'palette-sessions-1024');
    await closeAndWait(page);

    // A full list in a 1024 x 768 window: it is taller than the room (the list scrolls — the positive control for the bound), and the palette still ends 24 px above the window's edge.
    const base = { sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude' } as const;
    for (const q of ['세포 하나', '세포 둘', '세포 셋', '세포 넷']) await seedSessions(app, { ...base, itemId: item.home, questions: [q] });
    await createCollection(page, '세포 모음');
    await openWith(page, app, '세포');
    await expect(sessionRows(page)).toHaveCount(5);
    await expect(page.getByTestId('palette-collection')).toHaveCount(1);
    await expect(page.getByTestId('palette-search-library')).toBeVisible();
    expect(await page.locator('.p-options').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const modal = (await page.getByTestId('palette').boundingBox())!;
    expect(modal.y + modal.height).toBeLessThanOrEqual((await page.evaluate(() => innerHeight)) - 24);
    await expectNoSeriousA11y(page, 'the palette with a long session row at 1024');
    await closeAndWait(page);

    // Nothing holds it: the empty notice is the one it has always been. The ask has run (the IPC count) and been answered (the call behind it).
    const asked = (await ipcCalls(app))['sessions:search'] ?? 0;
    await openWith(page, app, '없는말없는말');
    await expect.poll(async () => (await ipcCalls(app))['sessions:search'] ?? 0).toBe(asked + 1);
    await page.evaluate(() => window.learn.sessions.search({ query: '없는말없는말' }));
    await expect(page.getByTestId('palette-empty')).toContainText('‘없는말없는말’⁠과 일치하는 자료·컬렉션·명령이 없습니다');
    await expect(sessionRows(page)).toHaveCount(0);
    await shot(page, 'palette-sessions-none');
    await expectNoSeriousA11y(page, 'the palette with no result');
  } finally {
    await app.close();
  }
});

test('typing a session-only query a character at a time keeps the last answer\'s rows: the no-result notice never shows and the cursor stays on the session row', async ({}, testInfo) => {
  const { app, page, ids: item } = await atMaterials(testInfo);
  try {
    const s = (await seedSessions(app, { itemId: item.home, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 0, agent: 'claude', questions: ['증폭 배율은 어떻게 정해집니까'] })).conversationIds[0]!;
    await libraryTab(page).click();
    await holdReplies(app, ['sessions:search'], 400);
    await openWith(page, app, '어');
    await expect(rowOf(page, s)).toBeVisible({ timeout: 10_000 }); // positive: the first answer came, and the notice was the honest one before it
    // From here on every frame is recorded: the notice, the session rows, and what the cursor is on.
    await page.evaluate(() => {
      const seen = { empty: false, fewest: Infinity, cursor: new Set<string>() };
      (window as unknown as { __seen: typeof seen }).__seen = seen;
      const look = () => {
        if (document.querySelector('[data-testid="palette-empty"]')) seen.empty = true;
        seen.fewest = Math.min(seen.fewest, document.querySelectorAll('[data-testid="palette-session"]').length);
        const at = document.querySelector('[data-testid="palette"] [role="option"][data-focused]')?.getAttribute('data-testid');
        if (at) seen.cursor.add(at);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
      look();
    });
    const input = page.getByTestId('palette-input');
    for (const next of ['어떻', '어떻게']) {
      await input.fill(next);
      expect(await sessionRows(page).count(), `the rows of the last answer are kept while ${next} waits for its own`).toBe(1);
      expect(await page.getByTestId('palette-empty').count()).toBe(0);
      await page.waitForTimeout(150); // a pause shorter than the hold: the next character arrives before this answer
    }
    // The held answer of the last query lands: the row is replaced by the answer's own, marked by the field's word.
    await expect(rowOf(page, s).locator('mark')).toHaveText('어떻게', { timeout: 10_000 });
    const seen = await page.evaluate(() => {
      const w = (window as unknown as { __seen: { empty: boolean; fewest: number; cursor: Set<string> } }).__seen;
      return { empty: w.empty, fewest: w.fewest, cursor: [...w.cursor] };
    });
    expect(seen).toEqual({ empty: false, fewest: 1, cursor: ['palette-session'] });
    await holdReplies(app, ['sessions:search'], 0);
  } finally {
    await app.close();
  }
});
