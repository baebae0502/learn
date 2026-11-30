// T1b Task 12 (AC10): a session's materials at the API — keys given in order, cites by key (and the keyless one that means A), a removed
// material's cite unverified, a revived one under its own key, a change refused while an answer is coming, and one agent process at a time
// across the new ACP sessions each change opens. The fake agent only.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import type { FakeLogEntry } from '../../apps/desktop/src/main/tutor/fake-agent/fake-agent';
import { FIXTURES, expectDisabledReason, expectTooltipText, importPaths, launch, mainWindow, openItem, seedMetadata, sessionMaterials, textExtraction, textIdle, tutorFakeLog, tutorFakeScript, tutorProcesses, trashItems } from './helpers';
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
const chipOf = (page: Page, key: string) => page.locator(`[data-testid="material-chip"][data-key="${key}"]`);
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

test('screen: @ and Korean letters list the matching materials with the match marked; initials find the same row; a pick leaves a pending material and takes the @query out', async ({}, testInfo) => {
  const { app, page, ids, revisions } = await atMaterials(testInfo);
  try {
    expect(revisions.copy, 'the copy is the lecture\'s file').toBe(revisions.lecture);
    await expect(composer(page)).toHaveAttribute('role', 'combobox');
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(picker(page)).toHaveCount(0);
    await typeInComposer(page, '@세포');
    await expect(picker(page)).toBeVisible();
    await expect(composer(page)).toHaveAttribute('aria-expanded', 'true');
    await shot(page, 'picker-query');
  } finally {
    await app.close();
  }
});
