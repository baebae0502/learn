// T1b Task 12 (AC10): search is a lead, not a read — what search_materials finds is cited without being read and stays unverified, what the
// turn then reads is verified; a query with no words fails; a turn may search ten times. The fake agent only.
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, importPaths, launch, textExtraction, textIdle, toolReads, tutorFakeScript, tutorProcesses } from './helpers';
import { askViaApi, consentAndChoose, importRecording, nextFakeScript, settled } from './tutor-helpers';
import { holdAtTool } from './tutor-helpers';
import { TITLES, askInComposer, atMaterials, clearComposer, cursorTo, hoverTip, nb, shot, typeInComposer } from './tutor-scene';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const SEARCH_SRT = path.join(FIXTURES, 'search.ko.srt');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };

test('search is a lead, not a read: the places it found are unverified until read; no words fails; the eleventh search of a turn is refused after ten that were taken', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    // search.ko.srt does not share the recording's name, so import pairing would not attach it: the track is attached by hand.
    const video = await importRecording(page, LECTURE, SEARCH_SRT);
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await nextFakeScript(page, app, 'search');

    let conversationId: string | null = null;
    const ask = async (text: string) => {
      const a = await settled(page, await askViaApi(page, { itemId: doc!.id, conversationId, text, materials: conversationId === null ? [video.id] : [], reader: READER }));
      conversationId = a.conversationId;
      const t = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), a.conversationId);
      if (!t.ok) throw new Error(`sessions.get: ${t.code}`);
      return { ...a, message: t.data.messages.find((m) => m.id === a.tutorMessageId)!, reads: await toolReads(app, a.tutorMessageId) };
    };
    const searches = (r: Awaited<ReturnType<typeof ask>>) => r.reads.filter((x) => x.tool === 'search_materials');

    const found = await ask('세포 신호');
    expect(found.answer.status).toBe('complete');
    // The fake's search script asks for the context first, then searches once.
    expect(found.reads.map((r) => r.tool)).toEqual(expect.arrayContaining(['get_context', 'search_materials']));
    const [hit] = searches(found);
    expect(searches(found)).toHaveLength(1);
    expect(hit).toMatchObject({ outcome: 'ok', query: '세포 신호', pageFrom: null, msFrom: null });
    expect(hit!.places).toBeGreaterThanOrEqual(4);
    // What it read of the leads is a source; what it only cited is not one.
    const cited = (cs: Array<{ cite: { key: string; kind: string; pageIndex?: number; para?: number | null; atMs?: number } }>) =>
      cs.map((u) => `${u.cite.key}:${u.cite.kind === 'page' ? `p${u.cite.pageIndex! + 1}${u.cite.para === null ? '' : `¶${u.cite.para! + 1}`}` : `t${u.cite.atMs}`}`);
    const sources = found.message.sources.map((s) => `${s.key}:${s.pageIndex === null ? `t${s.atMs}` : `p${s.pageIndex + 1}${s.para === null ? '' : `¶${s.para + 1}`}`}`);
    expect(sources).toEqual(expect.arrayContaining(['A:p3¶2', 'B:t40000']));
    for (const lead of ['A:p1¶4', 'A:p1', 'B:t12000']) expect(sources, `${lead} was only found`).not.toContain(lead);
    expect(cited(found.message.unverified! as never)).toEqual(expect.arrayContaining(['A:p1¶4', 'A:p1', 'B:t12000']));
    expect(found.message.unverified!.every((u) => u.outside === false)).toBe(true);

    // A word of one letter is no words.
    const none = await ask('세');
    expect(searches(none)).toMatchObject([{ outcome: 'failed', errorCode: 'NO_WORDS' }]);

    // Ten searches in a turn are taken (the positive control); the eleventh is refused.
    const eleven = await ask('세포 신호 #search-11');
    const outcomes = searches(eleven).map((r) => r.outcome);
    expect(outcomes).toHaveLength(11);
    expect(outcomes.slice(0, 10)).toEqual(Array(10).fill('ok'));
    expect(searches(eleven)[10]).toMatchObject({ outcome: 'refused', errorCode: 'SEARCH_BUDGET' });

    await page.evaluate(() => window.learn.tutor.view({ view: null }));
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 17 part B (spec 8.6, 14; mockup tutor--t1b-search-*): the search chips, the places a search found and the sent list, on screen ----
test('screen: a search says what it found in its chip and its tooltip, the places it found are "출처 없음" until read and "go" once read, the sent list names the materials, what was read of each and what was found; a search that finds nothing says so and lists nothing', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await typeInComposer(page, '@세포막 강의');
    await cursorTo(page, ids.lecture);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await tutorFakeScript(app, 'search');
    await askInComposer(page, '세포 신호');
    const answer = page.locator('[data-testid="tutor-answer"]:visible').last();
    const found = answer.locator('[data-testid="tool-chip"][data-kind="search"]');
    await expect(found).toHaveCount(1);
    const places = Number(/·\s(\d+)곳$/.exec(nb(await found.innerText()))![1]);
    expect(places).toBeGreaterThan(0);
    await expect(found).toHaveAccessibleName(`‘세포 신호’ 찾음 · ${places}곳`);
    await found.scrollIntoViewIfNeeded();
    await page.mouse.move(2, 2);
    await shot(page, 'search-done');
    await hoverTip(page, found);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe(`세션의 자료에서 ‘세포 신호’를 찾아 ${places}곳을 보았습니다`);
    await shot(page, 'search-tooltip', { keepPointer: true });
    await page.mouse.move(2, 2);
    // A place found is a lead: cited without being read it is "출처 없음"; the one read before it was cited goes (the positive control is the second).
    const cites = answer.getByTestId('cite-chip');
    await expect.poll(async () => (await cites.evaluateAll((els) => els.map((e) => e.getAttribute('data-cite')))).filter((c) => c === 'none').length).toBeGreaterThan(0);
    await expect.poll(async () => (await cites.evaluateAll((els) => els.map((e) => e.getAttribute('data-cite')))).filter((c) => c === 'go').length).toBeGreaterThan(0);
    // The lead cited by its paragraph without being read: the tooltip names the paragraph that was not read.
    const lead = answer.locator('[data-testid="cite-chip"][data-cite="none"][data-para]').first();
    await hoverTip(page, lead);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toMatch(/^확인되지 않은 인용 · 튜터가 가리킨 \d+쪽 문단 \d+[을를] 이번 답에서 읽지 않았습니다$/);
    await shot(page, 'multi-tip-unread-para');
    await page.mouse.move(2, 2);
    await expectNoSeriousA11y(page, 'the search chips');

    // The sent list: each material by its letter and title, what was read of each, and what was found.
    await page.getByTestId('sent-scope').last().click();
    const list = page.getByTestId('sent-scope-list').last();
    await expect(list.getByTestId('sent-scope-material')).toHaveCount(3);
    expect((await list.getByTestId('sent-scope-material').allInnerTexts()).map(nb)).toEqual([`A ${TITLES.home}`, `B ${TITLES.review}`, `C ${TITLES.lecture}`]);
    await expect(list.getByTestId('sent-scope-found')).toHaveText(`‘세포 신호’ · ${places}곳`);
    await expect(list.getByTestId('sent-scope-read')).toContainText(/B · \d/);
    await shot(page, 'search-sent-list');
    await page.getByTestId('sent-scope').last().click();

    // The places that were found and cited without being read are what the button asks to read first: their bubble names each with its letter.
    await page.getByTestId('tutor-unverified').last().getByTestId('tutor-reground').click();
    const ask = page.getByTestId('tutor-question').last();
    await expect.poll(async () => nb(await ask.innerText())).toMatch(/^B \d+쪽, C \d+:\d{2} 대본을 먼저 읽고 다시 답해 주세요\./);
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    await ask.scrollIntoViewIfNeeded();
    await shot(page, 'multi-reground-mixed');

    // Nothing found: its own chip, and the list has no 찾은 것 (after the positive control above).
    await askInComposer(page, '존재하지않는검색어');
    const last = page.locator('[data-testid="tutor-answer"]:visible').last();
    const none = last.locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(none).toHaveAccessibleName('‘존재하지않는검색어’ 찾은 곳 없음');
    await none.scrollIntoViewIfNeeded();
    await shot(page, 'search-none');
    await page.getByTestId('sent-scope').last().click();
    await expect(page.getByTestId('sent-scope-list').last().getByTestId('sent-scope-found')).toHaveCount(0);
    // A search that ran out of its ten: the neutral chip with its tooltip.
    await askInComposer(page, '세포 신호 #search-11');
    const limit = page.locator('[data-testid="tutor-answer"]:visible').last().locator('[data-testid="tool-chip"][data-kind="searchLimit"]');
    await expect(limit).toHaveAccessibleName('찾기 한도에 닿음');
    await limit.scrollIntoViewIfNeeded();
    await hoverTip(page, limit);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe('이번 질문에서 찾기는 10번까지입니다');
    await shot(page, 'search-limit-tooltip', { keepPointer: true });
    await page.mouse.move(2, 2);
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});

test('screen: while a search is on its way its chip says so with a spinner; a query too long for the bubble is cut and its outcome is not, the whole label in its tooltip', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    await typeInComposer(page, '@신호 전달 리뷰');
    await cursorTo(page, ids.review);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await tutorFakeScript(app, 'search');
    const hold = await holdAtTool(app, 'search_materials');
    await typeInComposer(page, '세포 신호');
    await page.keyboard.press('Enter');
    await expect.poll(() => hold.held(), { timeout: 30_000 }).toBe(true);
    const running = page.locator('[data-testid="tutor-answer"]:visible [data-testid="tool-chip"][data-kind="searching"]');
    await expect(running).toHaveAccessibleName('‘세포 신호’ 찾는 중');
    await expect(running.locator('.spinner')).toHaveCount(1);
    await shot(page, 'search-running');
    await hold.release();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    expect(await running.count()).toBe(0);

    // A query of 150 letters: the chip stays inside the bubble, the query is cut and "찾은 곳 없음" is whole; the tooltip has it all.
    const long = '없는말'.repeat(50);
    await askInComposer(page, long);
    const none = page.locator('[data-testid="tutor-answer"]:visible').last().locator('[data-testid="tool-chip"][data-kind="searchNone"]');
    await expect(none).toHaveAccessibleName(`‘${long}’ 찾은 곳 없음`);
    await none.scrollIntoViewIfNeeded();
    const [bubble, chip, tail] = await Promise.all([page.locator('[data-testid="tutor-answer"]:visible').last().boundingBox(), none.boundingBox(), none.locator('.tool-tail').boundingBox()]);
    expect(chip!.x + chip!.width, 'inside the bubble').toBeLessThanOrEqual(bubble!.x + bubble!.width + 1);
    expect(tail!.x + tail!.width, 'the outcome is inside its chip').toBeLessThanOrEqual(chip!.x + chip!.width + 1);
    await expect(none.locator('.tool-tail')).toHaveText('찾은 곳 없음', { useInnerText: true });
    await expect(none).toHaveAttribute('data-cut', '');
    await hoverTip(page, none);
    await expect.poll(async () => nb(await page.getByRole('tooltip').innerText())).toBe(`‘${long}’ 찾은 곳 없음`);
    await shot(page, 'search-long-tooltip', { keepPointer: true });
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  } finally {
    await app.close();
  }
});
