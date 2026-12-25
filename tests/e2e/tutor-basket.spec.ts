// T1b Task 12 (AC10, AC11): the passages a question carries, at the API — what reaches the agent's prompt in order with the user's questions
// about them, the pictures by the number of their passage, the limits (eight passages, four pictures), an agent that takes no images and a
// failure before the answer. window.learn.tutor and main's hooks, no screen; the fake agent only.
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import { askInComposer, chipOf, typeInComposer } from './tutor-scene';
import {
  FIXTURES, expectDisabledReason, readerTab, expectTooltipText, hoverLikeUser, importPaths, launch, mainWindow, menuItemEnabled, menuSnapshot, messageImage, openItem, paragraphs, runMenuAccelerator, runMenuCommand, sessionMaterials, textExtraction, textIdle, tutorFakeLog, tutorFakeScript,
  tutorProcesses, videoReady, videoState, type MenuNode,
} from './helpers';
import {
  askRefusal, askWithPassages, consentAndChoose, cuesInput, frameInput, importRecording, nextFakeScript, promptText, regionInput, settled, shaOf, textInput,
} from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };
const prompts = async (app: Parameters<typeof tutorFakeLog>[0]) => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');

test('the passages reach the prompt: five of four kinds in their order with their questions, the two pictures by their numbers, eight at most and four pictures at most, none sent to an agent without images, no session left by a failure before the answer', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    const video = await importRecording(page, LECTURE, LECTURE_KO);
    await textExtraction(app, 'now');
    await textIdle(app);
    const sha = await shaOf(page, doc!.id);
    const first = (await paragraphs(app, sha, 0))[0]!.text;
    const second = (await paragraphs(app, sha, 1))[0]!.text;
    expect(first, 'the document came with paragraphs').not.toBe('');
    await consentAndChoose(page, 'fake');
    await nextFakeScript(page, app, 'passages');

    const passages = [
      textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first }),
      textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 1, text: second, question: '둘째 문단은 무슨 뜻인가요?' }),
      regionInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, rect: [56, 600, 300, 700], text: '영역 안의 글', width: 640, height: 480, question: '이 영역은 무엇인가요?' }),
      cuesInput({ itemId: video.id, trackId: video.trackId, fromCue: 0, toCue: 2, question: '이 대본은 무슨 말인가요?' }),
      frameInput({ itemId: video.id, atMs: 12_000 }),
    ];
    const asked = await settled(page, await askWithPassages(page, { itemId: doc!.id, conversationId: null, text: '', passages, materials: [video.id], reader: READER }));
    expect(asked.answer.status).toBe('complete');

    const log = await prompts(app);
    const entry = log.at(-1)!;
    const text = promptText(entry);
    const heads = [
      'Passage 1 · material A · page 1:',
      'Passage 2 · material A · page 2:',
      'Passage 3 · material A · a region of page 1 (the image below, then the text Learn found in it):',
      'Passage 4 · material B · 0:00–0:',
      'Passage 5 · material B · a still frame at 0:12 (the image below):',
    ];
    const at = heads.map((h) => text.indexOf(h));
    expect(at.every((n) => n >= 0), `every head line is there: ${JSON.stringify(at)}`).toBe(true);
    expect([...at].sort((a, b) => a - b), 'in the order the user attached them').toEqual(at);
    for (const [n, q] of [[2, '둘째 문단은 무슨 뜻인가요?'], [3, '이 영역은 무엇인가요?'], [4, '이 대본은 무슨 말인가요?']] as const) expect(text).toContain(`Question about passage ${n}: ${q}`);
    expect(text).not.toMatch(/Question about passage [15]:/);
    expect(text.trimEnd().endsWith("(No overall question: answer each passage's question by its number.)")).toBe(true);

    // The pictures are the regions's and the frame's, in the order of their passages, and what main stored under those numbers is the same bytes.
    const sent = entry.blocks.flatMap((b) => (b.type === 'image' ? [b.sha256] : []));
    const region = await messageImage(app, asked.userMessageId, 2);
    const frame = await messageImage(app, asked.userMessageId, 4);
    expect(region).not.toBeNull();
    expect(frame).not.toBeNull();
    expect(sent).toEqual([region!.sha256, frame!.sha256]);
    for (const n of [0, 1, 3]) expect(await messageImage(app, asked.userMessageId, n), `passage ${n + 1} has no picture`).toBeNull();
    for (const n of [2, 4]) {
      const r = await page.evaluate((a) => window.learn.sessions.image(a), { messageId: asked.userMessageId, ordinal: n });
      expect(r, `sessions:image at ${n}`).toMatchObject({ ok: true, data: { mime: 'image/jpeg' } });
    }

    expect(asked.answer.text.match(/\d번: 질문 ‘[^’]+’에 답합니다\./g)).toEqual([
      '2번: 질문 ‘둘째 문단은 무슨 뜻인가요?’에 답합니다.', '3번: 질문 ‘이 영역은 무엇인가요?’에 답합니다.', '4번: 질문 ‘이 대본은 무슨 말인가요?’에 답합니다.',
    ]);

    const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), asked.conversationId);
    if (!thread.ok) throw new Error(`sessions.get: ${thread.code}`);
    const user = thread.data.messages[0]!;
    expect(user.passages.map((p) => [p.ordinal, p.kind, p.key, p.question])).toEqual([
      [0, 'text', 'A', null], [1, 'text', 'A', '둘째 문단은 무슨 뜻인가요?'], [2, 'region', 'A', '이 영역은 무엇인가요?'], [3, 'cues', 'B', '이 대본은 무슨 말인가요?'], [4, 'frame', 'B', null],
    ]);
    expect(user.sent).toMatchObject({ passages: { text: 2, cues: 1, regions: 1, frames: 1 }, materials: 2 });
    expect(user.sent!.imagesUnsent ?? 0).toBe(0);
    expect(thread.data.materials.map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active']]);

    // Eight passages with four pictures are taken (the positive control for what follows); a ninth passage and a fifth picture are refused,
    // and a refusal writes nothing.
    const eight = [
      ...[0, 1, 2, 3].map((n) => frameInput({ itemId: video.id, atMs: 1_000 * (n + 1) })),
      ...[0, 1, 2, 3].map(() => textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first })),
    ];
    const ask = (passages: typeof eight) => ({ itemId: doc!.id, conversationId: asked.conversationId, text: '여덟 개를 붙였습니다.', passages, reader: READER });
    const again = await settled(page, await askWithPassages(page, { ...ask(eight), reader: READER }));
    expect(again.answer.status).toBe('complete');
    expect((await prompts(app)).at(-1)!.blocks.filter((b) => b.type === 'image')).toHaveLength(4);
    const rows = async () => (await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), asked.conversationId)) as { ok: true; data: { messages: unknown[] } };
    const before = (await rows()).data.messages.length;
    expect(before).toBe(4);
    const text9 = textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first });
    expect(await askRefusal(page, ask([...eight.slice(4), ...eight.slice(4), text9]))).toBe('VALIDATION_FAILED');
    expect(await askRefusal(page, ask([0, 1, 2, 3, 4].map((n) => frameInput({ itemId: video.id, atMs: 1_000 * (n + 1) }))))).toBe('VALIDATION_FAILED');
    expect((await rows()).data.messages).toHaveLength(before);

    // An agent that takes no images is told of them: no picture block, two pictures unsent, both pictures kept for the bubble.
    await nextFakeScript(page, app, 'no-image');
    const none = await settled(page, await askWithPassages(page, {
      itemId: doc!.id, conversationId: null, text: '그림을 보냈나요?', materials: [video.id], reader: READER,
      passages: [regionInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, rect: [56, 600, 300, 700], text: '영역 글', width: 320, height: 240 }), frameInput({ itemId: video.id, atMs: 12_000 })],
    }));
    expect((await prompts(app)).at(-1)!.blocks.some((b) => b.type === 'image')).toBe(false);
    const noThread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), none.conversationId);
    if (!noThread.ok) throw new Error(`sessions.get: ${noThread.code}`);
    expect(noThread.data.messages[0]!.sent).toMatchObject({ imagesUnsent: 2, passages: { regions: 1, frames: 1 } });
    expect(await messageImage(app, none.userMessageId, 0)).not.toBeNull();
    expect(await messageImage(app, none.userMessageId, 1)).not.toBeNull();

    // An agent that stops before it answers leaves no session, and so no material row.
    await nextFakeScript(page, app, 'fail-before');
    const failed = await askWithPassages(page, {
      itemId: doc!.id, conversationId: null, text: '답하기 전에 멈춥니다.', materials: [video.id], reader: READER,
      passages: [textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first })],
    });
    if ('busyWith' in failed) throw new Error('the question waited for another answer');
    await expect.poll(() => sessionMaterials(app, failed.conversationId), { message: 'the failed first question left no session' }).toEqual([]);
    expect(await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), failed.conversationId)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    // The failed session was the third; the two before it are still there.
    expect((await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), doc!.id))).toMatchObject({ ok: true, data: [{}, {}] });

    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 13 (spec 3.1–3.3, 3.7, 3.11, 3.12): the basket on screen — chips, question panel, send, bubble, sent line, give-back ----
const UNSET = { LEARN_E2E_SETTINGS: '' };
const nb = (s: string) => s.replace(/ /g, ' ').replace(/⁠/g, '');
/** Screens for the design critique, written only when LEARN_T13_SHOTS names a folder (the controller's run at 1440 × 900); never a check. */
const SHOTS = process.env['LEARN_T13_SHOTS'];
async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  // The fake's answer is long: the log shows the question at its top, as a person who just sent it would scroll back to.
  if (name.startsWith('bubble')) await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = 0));
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    // A shot of a tooltip keeps the pointer on its control.
    if (!/tooltip|disabled/.test(name)) await page.mouse.move(...(await page.evaluate(() => [innerWidth - 1, innerHeight - 1] as [number, number])));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

const chips = (page: Page) => page.getByTestId('passage-chip');
const marks = (page: Page, n: number) => page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-testid="pdf-attached"]`);
const composer = (page: Page) => page.getByTestId('tutor-input');

/** paragraphs.pdf open at 1440 wide with its text read, the consent given and the fake agent chosen: the tutor on a new empty session. */
async function atPdf(where: { outputPath(...p: string[]): string }, reopen = false): Promise<{ app: ElectronApplication; page: Page; itemId: string }> {
  // colorScheme null: the page follows the app's theme, which the screens for the critique switch (Playwright otherwise pins light).
  const s = await launch(where.outputPath('library'), where.outputPath('userdata'), { env: UNSET, colorScheme: null });
  await tutorFakeScript(s.app, 'answer');
  await (await mainWindow(s.app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
  let itemId: string;
  if (reopen) {
    itemId = await s.page.evaluate(() => window.learn.library.list().then((r) => (r.ok ? r.data.find((i) => i.title === 'paragraphs')?.id ?? '' : '')));
    expect(itemId).not.toBe('');
  } else {
    const [doc] = await importPaths(s.page, [PARAGRAPHS]);
    itemId = doc!.id;
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    await openItem(s.page, 'paragraphs');
    await consentAndChoose(s.page, 'fake');
  }
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(s.page.getByTestId(reopen ? 'tutor-input' : 'tutor-empty')).toBeVisible();
  await s.page.waitForFunction(() => window.__learnPdf !== undefined);
  return { app: s.app, page: s.page, itemId };
}

/** The words of a page's text that can be selected one by one: their offsets, longest first excluded — four letters or more, in order. */
async function wordsOf(page: Page, pageIndex: number): Promise<Array<{ from: number; to: number; text: string }>> {
  const text = await page.evaluate((n) => window.__learnPdf!.pageText(n), pageIndex);
  return [...text.matchAll(/[^\s]{4,}/g)].map((m) => ({ from: m.index!, to: m.index! + m[0].length, text: m[0] }));
}

/** A selection of the page's text from `from` to `to`, as the reader makes one; the chip count is awaited by the caller. */
async function select(page: Page, pageIndex: number, from: number, to: number): Promise<void> {
  await page.evaluate(async ([p, f, t]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(p!, f!, t!);
  }, [pageIndex, from, to] as const);
}

/** Selects `count` words of page `pageIndex` one after the other, each awaited as a new chip; returns them. */
async function attachWords(page: Page, pageIndex: number, count: number, startAt = 0): Promise<Array<{ from: number; to: number; text: string }>> {
  const words = (await wordsOf(page, pageIndex)).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to).slice(0, count);
  expect(words.length, `page ${pageIndex + 1} has ${count} words`).toBe(count);
  for (const [i, w] of words.entries()) {
    await select(page, pageIndex, w.from, w.to);
    await expect(chips(page)).toHaveCount(startAt + i + 1);
  }
  return words;
}

/** The tutor view let go, so no agent is kept for the panel: then none is left running (T1a). */
async function noAgentLeft(app: ElectronApplication, page: Page): Promise<void> {
  expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
  await expect.poll(async () => (await tutorProcesses(app)).count, { message: 'no agent process left' }).toBe(0);
}

const typeInto = async (page: Page, text: string) => {
  await page.keyboard.insertText(text);
};

test('spans join the basket and do not replace it: one chip with no number, then numbered ones, a span dragged longer stays one passage, the same span again nothing; × takes its chip and its page mark, the rest stay', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    const first = (await wordsOf(page, 0))[0]!;
    const second = (await wordsOf(page, 1))[0]!;
    await expect(chips(page)).toHaveCount(0);
    await select(page, 0, first.from, first.to);
    await expect(chips(page)).toHaveCount(1);
    // One passage: no number. Its label is the page and the words, its mark stands on its page.
    await expect(chips(page).first()).toHaveAttribute('data-kind', 'text');
    await expect(chips(page).first().getByTestId('passage-num')).toHaveCount(0);
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText())).toBe(`1쪽 · ${first.text}`);
    await expect(marks(page, 1)).toHaveCount(1);
    await expect(page.getByTestId('passage-chips')).toHaveAttribute('aria-label', '질문에 붙인 것');
    await expectNoSeriousA11y(page, 'one passage chip');

    // A second selection on another page is added: two numbered chips, a mark on each page.
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(2);
    await expect(chips(page).nth(0)).toHaveAttribute('data-n', '1');
    await expect(chips(page).nth(1)).toHaveAttribute('data-n', '2');
    await expect(chips(page).nth(0).getByTestId('passage-num')).toHaveText('1');
    await expect(chips(page).nth(1).getByTestId('passage-num')).toHaveText('2');
    await expect(marks(page, 1)).toHaveCount(1);
    await expect(marks(page, 2)).toHaveCount(1);
    await expectNoSeriousA11y(page, 'two numbered passage chips');
    await shot(page, 'basket-two');

    // The selection of page 2 dragged longer by hand overlaps the last passage: it is that passage grown, in place, still two chips.
    const longer = (await wordsOf(page, 1)).slice(0, 2);
    await select(page, 1, longer[0]!.from, longer[1]!.to);
    await expect(chips(page).nth(1).getByTestId('passage-chip-body')).toContainText(longer[1]!.text);
    await expect(chips(page)).toHaveCount(2);
    await expect(marks(page, 2)).toHaveCount(1);
    // The same selection again changes nothing.
    const grown = nb(await chips(page).nth(1).getByTestId('passage-chip-body').innerText());
    await select(page, 1, longer[0]!.from, longer[1]!.to);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(chips(page)).toHaveCount(2);
    expect(nb(await chips(page).nth(1).getByTestId('passage-chip-body').innerText())).toBe(grown);

    // × takes the second chip and its mark; the first chip and its mark stay (the positive control for the mark going).
    await chips(page).nth(1).getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(1);
    await expect(marks(page, 2)).toHaveCount(0);
    await expect(marks(page, 1)).toHaveCount(1);
    await expect(chips(page).first().getByTestId('passage-num')).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
  } finally {
    await app.close();
  }
});

test('a passage\'s question: the chip body opens its panel, ↩ saves, esc puts it back, an empty field takes it away; the label, the icon and the placeholder follow', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    const [w1, w2] = await attachWords(page, 0, 2);
    const chip2 = chips(page).nth(1);
    const body2 = chip2.getByTestId('passage-chip-body');
    await expect(chip2.locator('.q-ic')).toHaveCount(0);
    await expect(composer(page)).toHaveAttribute('placeholder', '질문을 입력하세요');
    await expect(body2).toHaveAccessibleDescription(/^질문\s달기 — 누르면 이\s붙인 것에 묻는 질문을 씁니다$/);
    await body2.click();
    const panel = page.getByTestId('passage-question');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(nb('2 · 1쪽 구간에 묻기'));
    await expect(page.getByTestId('passage-question-input')).toBeFocused();
    await expect(page.getByTestId('passage-question-input')).toHaveAttribute('maxlength', '200');
    await expectNoSeriousA11y(page, 'the question panel');
    await shot(page, 'question-panel-open');
    await typeInto(page, '이 가정은 왜 필요한가요?');
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(body2).toBeFocused();
    expect(nb(await body2.innerText()).replace(/\s+/g, ' ')).toBe('2 1쪽 · ‘이 가정은 왜 필요한가요?’');
    await expect(chip2.locator('.q-ic')).toHaveCount(1);
    await expect(chip2).toHaveAttribute('data-asked', '');
    await expect(composer(page)).toHaveAttribute('placeholder', '전체\u00a0질문 — 비워 두어도 됩니다');
    await expect(composer(page)).toHaveAccessibleName('질문을 입력하세요');
    await shot(page, 'chips-with-question');

    // Opened again it holds the question; edited, esc puts the old one back.
    await body2.click();
    await expect(page.getByTestId('passage-question-input')).toHaveValue('이 가정은 왜 필요한가요?');
    await page.keyboard.press('ControlOrMeta+a');
    await typeInto(page, '바뀐 질문');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(body2).toBeFocused();
    expect(nb(await body2.innerText())).toContain('이 가정은 왜 필요한가요?');
    // Edited and left by a press outside it: saved. Emptied: the question is gone.
    await body2.click();
    await page.keyboard.press('ControlOrMeta+a');
    await typeInto(page, '밖을 눌러 저장');
    await composer(page).click();
    await expect(panel).toHaveCount(0);
    expect(nb(await body2.innerText())).toContain('밖을 눌러 저장');
    await body2.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    await expect(chip2.locator('.q-ic')).toHaveCount(0);
    expect(nb(await body2.innerText()).replace(/\s+/g, ' ')).toBe(`2 1쪽 · ${w2!.text}`);
    await expect(composer(page)).toHaveAttribute('placeholder', '질문을 입력하세요');
    // The first chip is unchanged by all this.
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toBe(`1 1쪽 · ${w1!.text}`);
  } finally {
    await app.close();
  }
});

test('with no text but a passage that asks, 보내기 is on: the prompt has the passage\'s question and no overall one, the bubble shows the passage and its question, the session is named for it, the sent line counts 구간 1 · 자료 1; with neither it stays off', async ({}, testInfo) => {
  const { app, page, itemId } = await atPdf(testInfo);
  try {
    const [w] = await attachWords(page, 0, 1);
    // The negative first: a passage with no question and no text does not send (the reason is T1a's).
    await expect(page.getByTestId('tutor-send')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('tutor-send')).toHaveAccessibleDescription('질문을 입력하면 보낼 수 있습니다');
    await chips(page).first().getByTestId('passage-chip-body').click();
    await typeInto(page, '이 가정은 왜 필요한가요?');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-send')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(composer(page)).toHaveValue('');
    await composer(page).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    // The basket is empty; the passage's mark is gone with it.
    await expect(chips(page)).toHaveCount(0);
    await expect(marks(page, 1)).toHaveCount(0);
    const log = (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');
    const text = promptText(log.at(-1)!);
    expect(text).toContain('Question about passage 1: 이 가정은 왜 필요한가요?');
    expect(text.trimEnd().endsWith("(No overall question: answer each passage's question by its number.)")).toBe(true);
    // The bubble: the passage's words, its place chip, its question; no overall question under it.
    const question = page.getByTestId('tutor-question');
    await expect(question.getByTestId('bubble-passage')).toHaveCount(1);
    await expect(question.getByTestId('bubble-passage-quote')).toHaveText(w!.text);
    await expect(question.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveText('1쪽');
    await expect(question.getByTestId('bubble-passage-question')).toHaveText('이 가정은 왜 필요한가요?');
    await expect(question.getByTestId('tutor-question-text')).toHaveCount(0);
    await expect(question.getByTestId('bubble-passage-num')).toHaveCount(0);
    // The sent line, and its list: "1 · 1쪽 구간 — ‘…’".
    const scope = question.getByTestId('sent-scope');
    await expect(scope).toHaveText(nb('구간 1 · 자료 1'));
    await expect(scope).toHaveAccessibleDescription('보낸 것 구간 1개, 읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다');
    await scope.click();
    await expect(question.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 1쪽 구간 — ‘이 가정은 왜 필요한가요?’'));
    await expectNoSeriousA11y(page, 'a question that asks through its passage');
    await shot(page, 'bubble-with-passage-and-list');
    // The session is named for the passage's question.
    const list = await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), itemId);
    expect(list).toMatchObject({ ok: true, data: [{ title: '이 가정은 왜 필요한가요?' }] });
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('eight passages fit and the ninth is refused with a line that stands three seconds; the basket keeps its eight', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    await attachWords(page, 0, 8);
    await expect(page.getByTestId('basket-refused')).toHaveCount(0);
    // The ninth word of the same page.
    const ninth = (await wordsOf(page, 0)).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to)[8]!;
    await select(page, 0, ninth.from, ninth.to);
    const line = page.getByTestId('basket-refused');
    await expect(line).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
    await expect(line).toHaveAttribute('role', 'status');
    await expect(chips(page)).toHaveCount(8);
    await expectNoSeriousA11y(page, 'the basket full and its refusal line');
    await shot(page, 'refused-full');
    await expect(line, 'it stands for three seconds and goes').toHaveCount(0, { timeout: 8_000 });
    await expect(chips(page)).toHaveCount(8);
    // Eight chips make four rows at most: the area scrolls inside 100 px.
    const area = (await page.getByTestId('passage-chips').boundingBox())!;
    // (the area's own 6 px of room all round lets the chips' 28 px presses past its edge).
    expect(area.height).toBeLessThanOrEqual(112);
    await expect(page.getByTestId('passage-chips')).toHaveAttribute('role', 'list');
  } finally {
    await app.close();
  }
});

test('five passages with one question: the bubble shows three and the one that asks, "붙인 것 1개 더 보기" opens the fifth\'s sibling, "접기" folds it again; the line counts 구간 5', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    await attachWords(page, 0, 5);
    // The question goes on the fifth: it is never folded.
    await chips(page).nth(4).getByTestId('passage-chip-body').click();
    await typeInto(page, '다섯째는 무슨 뜻인가요?');
    await page.keyboard.press('Enter');
    await expect(chips(page).nth(4).locator('.q-ic')).toHaveCount(1);
    await composer(page).click();
    await typeInto(page, '전체적으로 설명해 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const question = page.getByTestId('tutor-question');
    const passages = question.getByTestId('bubble-passage');
    // Positive control for the fold: all five are in the stored thread, the bubble draws four (the fourth is folded, the fifth asks).
    await expect(passages).toHaveCount(4);
    await expect(passages.evaluateAll((els) => els.map((e) => e.getAttribute('data-n')))).resolves.toEqual(['1', '2', '3', '5']);
    const more = question.getByTestId('bubble-passages-more');
    await expect(more).toHaveText(nb('붙인 것 1개 더 보기'));
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expectNoSeriousA11y(page, 'the bubble folded');
    await shot(page, 'bubble-folded');
    await more.click();
    await expect(passages).toHaveCount(5);
    await expect(more).toHaveText('접기');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(question.getByTestId('tutor-question-text')).toHaveText('전체적으로 설명해 주세요.');
    await expectNoSeriousA11y(page, 'the bubble unfolded');
    await shot(page, 'bubble-unfolded');
    await more.click();
    await expect(passages).toHaveCount(4);
    await expect(question.getByTestId('sent-scope')).toHaveText(nb('구간 5 · 자료 1'));
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a new run reads the same passages and their question again, and the bubble\'s chip takes the reader to the page', async ({}, testInfo) => {
  const first = await atPdf(testInfo);
  let conversationId = '';
  try {
    const [w1] = await attachWords(first.page, 0, 1);
    const w2 = (await wordsOf(first.page, 2))[0]!;
    await select(first.page, 2, w2.from, w2.to);
    await expect(chips(first.page)).toHaveCount(2);
    await chips(first.page).nth(1).getByTestId('passage-chip-body').click();
    await typeInto(first.page, '셋째 쪽은 왜 나오나요?');
    await first.page.keyboard.press('Enter');
    await composer(first.page).click();
    await typeInto(first.page, '두 곳을 비교해 주세요.');
    await first.page.keyboard.press('Enter');
    await expect(first.page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const listed = await first.page.evaluate((id) => window.learn.sessions.list({ itemId: id }), first.itemId);
    if (!listed.ok) throw new Error(listed.code);
    conversationId = listed.data[0]!.id;
    expect(w1).toBeTruthy();
    await noAgentLeft(first.app, first.page);
  } finally {
    await first.app.close();
  }
  const second = await atPdf(testInfo, true);
  try {
    await runMenuCommand(second.app, 'reader.showSessions');
    await second.page.locator(`[data-testid="session-row"][data-conversation-id="${conversationId}"]`).click();
    const question = second.page.getByTestId('tutor-question');
    await expect(question.getByTestId('bubble-passage')).toHaveCount(2);
    await expect(question.getByTestId('bubble-passage').nth(1).getByTestId('bubble-passage-question')).toHaveText('셋째 쪽은 왜 나오나요?');
    await expect(question.getByTestId('bubble-passage').nth(0).getByTestId('bubble-passage-num')).toHaveText('1');
    await expect(question.getByTestId('tutor-question-text')).toHaveText('두 곳을 비교해 주세요.');
    // The chip of the passage on page 3 goes to its page, and rings it for a moment.
    const chip = question.getByTestId('bubble-passage').nth(1).getByTestId('cite-chip');
    await expect(chip).toHaveText('3쪽');
    await expect(chip).toHaveAttribute('data-cite', 'go');
    await chip.click();
    await expect(second.page.locator('.pdfViewer .page[data-page-number="3"]')).toHaveClass(/\bcite-page\b/);
    await expectNoSeriousA11y(second.page, 'a session read again with its passages');
  } finally {
    await second.app.close();
  }
});

test('a failure before the answer gives the passages and their questions back to the basket, with the text, and the marks come back', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    await attachWords(page, 0, 2);
    await chips(page).nth(0).getByTestId('passage-chip-body').click();
    await typeInto(page, '첫째는 무엇인가요?');
    await page.keyboard.press('Enter');
    await expect(marks(page, 1)).toHaveCount(2);
    await tutorFakeScript(app, 'fail-before');
    await composer(page).click();
    await typeInto(page, '전체 질문입니다.');
    await page.keyboard.press('Enter');
    // The answer never began: the passages are back, the first with its question, the text in the composer, the marks on the page.
    await expect(page.getByTestId('tutor-failure')).toBeVisible();
    await expect(chips(page)).toHaveCount(2);
    await expect(chips(page).nth(0)).toHaveAttribute('data-asked', '');
    await expect(chips(page).nth(1)).not.toHaveAttribute('data-asked', '');
    await expect(composer(page)).toHaveValue('전체 질문입니다.');
    await expect(marks(page, 1)).toHaveCount(2);
    await expectNoSeriousA11y(page, 'the basket given back after a failure before the answer');
  } finally {
    await app.close();
  }
});

test('a PDF page with two spans has two marks, each span\'s own, on different lines', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    const words = await wordsOf(page, 0);
    const far = words.find((w) => w.from > words[0]!.to + 300)!;
    await select(page, 0, words[0]!.from, words[0]!.to);
    await expect(chips(page)).toHaveCount(1);
    // The first selection of a run offers the translation: it is turned down, so it does not cover the page.
    const decline = page.getByTestId('consent-decline');
    if (await decline.isVisible().catch(() => false)) await decline.click();
    await select(page, 0, far.from, far.to);
    await expect(chips(page)).toHaveCount(2);
    // No live selection: the marks are what the page shows.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await expect(page.getByTestId('selection-popup')).toHaveCount(0);
    await expect(marks(page, 1)).toHaveCount(2);
    const boxes = await marks(page, 1).evaluateAll((els) => els.map((e) => (e.querySelector('.attached') as HTMLElement).getBoundingClientRect().top));
    expect(Math.abs(boxes[0]! - boxes[1]!), 'the two marks stand on different lines').toBeGreaterThan(20);
    await expect(marks(page, 1).last().locator('.attached').first()).toBeVisible();
    await shot(page, 'pdf-two-span-marks');
  } finally {
    await app.close();
  }
});

test('a video tab: the screen taken twice gives two chips, numbered, each with its thumbnail and its time', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: UNSET, colorScheme: null });
  const { app, page } = s;
  try {
    await tutorFakeScript(app, 'answer');
    await (await mainWindow(app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
    const [video] = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.mp4')]);
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    expect(await page.evaluate((a) => window.learn.subtitles.attach(a), { itemId: video!.id, paths: [path.join(FIXTURES, 'lecture-60s.ko.srt')] })).toMatchObject({ ok: true });
    await consentAndChoose(page, 'fake');
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const seek = async (seconds: number) => {
      await page.evaluate((x) => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement).currentTime = x), seconds);
      await expect.poll(() => page.evaluate(() => {
        const v = document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement;
        return !v.seeking && v.readyState >= 2;
      })).toBe(true);
    };
    await seek(12);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(1);
    await seek(20);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(2);
    await expect(chips(page).evaluateAll((els) => els.map((e) => [e.getAttribute('data-kind'), e.getAttribute('data-n'), e.getAttribute('data-at-ms')]))).resolves.toEqual([['frame', '1', '12000'], ['frame', '2', '20000']]);
    await expect(chips(page).nth(1).getByTestId('passage-thumb')).toBeVisible();
    await expectNoSeriousA11y(page, 'two screens in the basket');
    await shot(page, 'video-two-frames');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('while an answer comes a chip\'s body does not open its panel (it says why), and its × still takes it off; once the answer is stopped the panel opens', async ({}, testInfo) => {
  const { app, page } = await atPdf(testInfo);
  try {
    await tutorFakeScript(app, 'hang');
    await attachWords(page, 0, 1);
    await composer(page).click();
    await typeInto(page, '답을 붙들어 둡니다.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    // A selection made now joins the basket of the next question, as the reader's selections always do.
    const second = (await wordsOf(page, 1))[0]!;
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(1);
    const body = chips(page).first().getByTestId('passage-chip-body');
    await expect(body).toHaveAttribute('aria-disabled', 'true');
    await expect(body).toHaveAccessibleDescription('답을 받는 중입니다');
    await body.click({ force: true }); // Playwright counts aria-disabled as not enabled: the press is made all the same
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.getByTestId('passage-question')).toHaveCount(0);
    await expectNoSeriousA11y(page, 'a chip while an answer comes');
    // The stop lets the panel open (the positive control for the refusal above).
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await expect(body).not.toHaveAttribute('aria-disabled', 'true');
    await body.click();
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await page.keyboard.press('Escape');
    await chips(page).first().getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(0);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 14 (spec 3.4, 3.6): the sentences of a transcript — a marked run, the bar's 문장 붙이기, ⇧⌘A as 붙이기 named by what the context attaches ----
const LECTURE_MP3 = path.join(FIXTURES, 'lecture-60s.mp3');
const row = (page: Page, n: number) => page.locator(`[data-testid="cue-row"][data-index="${n}"]`);
const bar = (page: Page) => page.getByTestId('transcript-attach');
const marked = (page: Page) => page.locator('[data-testid="cue-row"][aria-selected="true"]');
const attachLabel = async (app: ElectronApplication) => nb((await menuSnapshot(app)).flatMap(function flat(n): MenuNode[] { return [n, ...(n.submenu ?? []).flatMap(flat)]; }).find((n) => n.id === 'tutor.attach')?.label ?? '');

/** A recording with its subtitles open at 1440 wide, the consent given and the fake chosen: the tutor on a new empty session, the transcript beside it. */
async function atRecording(where: { outputPath(...p: string[]): string }, file: string, tag = ''): Promise<{ app: ElectronApplication; page: Page; itemId: string }> {
  const s = await launch(where.outputPath(`library${tag}`), where.outputPath(`userdata${tag}`), { env: UNSET, colorScheme: null });
  await tutorFakeScript(s.app, 'answer');
  await (await mainWindow(s.app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
  const item = await importRecording(s.page, file, LECTURE_KO);
  await openItem(s.page, path.basename(file, path.extname(file)));
  await videoReady(s.page);
  await consentAndChoose(s.page, 'fake');
  await runMenuCommand(s.app, 'view.inspectorTutor');
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  await expect(s.page.getByTestId('cue-row').first()).toBeVisible();
  return { app: s.app, page: s.page, itemId: item.id };
}

test('a video: the list focused, ⇧↓ twice marks three rows, the bar says 문장 3개 붙이기 and its press puts the run in the basket with its clocks and words, clears the mark and takes the composer; the prompt has the three lines main read', async ({}, testInfo) => {
  const { app, page } = await atRecording(testInfo, LECTURE);
  try {
    // The bar is drawn with the slot shown, and with no mark says its plain name; nothing is marked yet (the negative before the positive).
    await expect(bar(page)).toHaveText(nb('문장 붙이기'));
    await expect(marked(page)).toHaveCount(0);
    await expect(page.getByTestId('transcript')).toHaveAttribute('aria-multiselectable', 'true');
    await row(page, 0).focus();
    await expect.poll(() => attachLabel(app)).toBe('문장 붙이기');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(2);
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(3);
    await expect(bar(page)).toHaveText(nb('문장 3개 붙이기'));
    await expectNoSeriousA11y(page, 'three rows marked');
    await shot(page, 'cues-marked-three');
    await hoverLikeUser(page, 'transcript-attach');
    await expectTooltipText(page, /^문장\s붙이기(⇧⌘A|Ctrl\+Shift\+A)$/, 'transcript-attach');
    await shot(page, 'cues-bar-tooltip');
    await page.mouse.move(5, 5);
    await bar(page).click();
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toHaveAttribute('data-kind', 'cues');
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toMatch(/^0:00–0:10 · 세포막은 물질의 출입을 조절합니다\./);
    await expect(marked(page)).toHaveCount(0);
    await expect(bar(page)).toHaveText(nb('문장 붙이기'));
    await expect(composer(page)).toBeFocused();
    await expectNoSeriousA11y(page, 'the cues chip in the composer');
    await shot(page, 'cues-chip-in-composer');
    await typeInto(page, '이 대본은 무슨 말인가요?');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const text = promptText((await prompts(app)).at(-1)!);
    expect(text).toContain('Passage 1 · 0:00–0:10 of the recording:');
    for (const line of ['[0:00] 세포막은 물질의 출입을 조절합니다.', '[0:04] 인지질 이중층은', '[0:07] 단백질은 이중층에 박혀 있거나']) expect(text, line).toContain(line);
    const question = page.getByTestId('tutor-question');
    await expect(question.getByTestId('bubble-passage')).toHaveCount(1);
    await expect(question.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveText('0:00–0:10'); // the run's clocks, as the composer's chip and the list say them; the press goes to its first sentence
    await expect(question.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveAttribute('data-time', '0:00');
    // The bubble shows the sentences as a person reads them: not main's prompt form (its clock heads and its " / ").
    const quote = (await question.getByTestId('bubble-passage-quote').innerText()).replace(/\s+/g, ' ');
    expect(quote.startsWith('세포막은 물질의 출입을 조절합니다. 인지질 이중층은')).toBe(true);
    expect(quote).not.toContain('[0:');
    expect(quote).not.toContain(' / ');
    await expect(question.getByTestId('bubble-passage')).toHaveAccessibleName(/^0:00–0:10 · 세포막은 물질의 출입을 조절합니다\. 인지질 이중층은/);
    // Runs of sentences count with the spans as 구간 (the sent line's words are 구간 · 그림 · 자료), and the list names the kind.
    await expect(question.getByTestId('sent-scope')).toHaveText(nb('구간 1 · 자료 1'));
    await question.getByTestId('sent-scope').click();
    await expect(question.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 0:00–0:10 문장'));
    await expectNoSeriousA11y(page, 'the sent bubble with the cues passage');
    await shot(page, 'bubble-cues');
    await expect(chips(page)).toHaveCount(0);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('with the right slot folded the bar is still there: its press opens the slot, attaches the cursor row and gives the composer the focus; ⇧-click marks from the cursor row to the pressed one, and a plain click or esc clears the mark', async ({}, testInfo) => {
  const { app, page } = await atRecording(testInfo, LECTURE);
  try {
    // ⇧-click: from the cursor row (focused first) to the row pressed, with no move of the video.
    await row(page, 1).focus();
    const before = (await videoState(page))!.timeMs;
    await row(page, 3).click({ modifiers: ['Shift'] });
    await expect(marked(page)).toHaveCount(3);
    await expect(row(page, 1)).toHaveAttribute('aria-selected', 'true');
    await expect(row(page, 3)).toHaveAttribute('aria-selected', 'true');
    await expect(row(page, 2)).toHaveAttribute('aria-selected', 'true');
    expect((await videoState(page))!.timeMs, 'a ⇧-click does not move').toBe(before);
    await page.keyboard.press('Escape');
    await expect(marked(page)).toHaveCount(0);
    // A plain click moves (the positive control for "the video moved"), and marks nothing.
    await row(page, 3).click({ modifiers: ['Shift'] });
    await expect(marked(page)).toHaveCount(3);
    await row(page, 3).click();
    await expect(marked(page)).toHaveCount(0);
    await expect.poll(async () => (await videoState(page))!.timeMs).toBeGreaterThan(before);
    // ↩ moves and clears too.
    await row(page, 3).click({ modifiers: ['Shift'] });
    await expect(marked(page).count()).resolves.toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    await expect(marked(page)).toHaveCount(0);
    // The slot folded: the bar stays, and attaches the cursor row (3, the list having been focused).
    await runMenuCommand(app, 'view.toggleInspector');
    await expect(page.getByTestId('tutor-input')).toBeHidden();
    await expect(bar(page)).toBeVisible();
    await bar(page).click();
    await expect(page.getByTestId('tutor-input')).toBeVisible();
    await expect(chips(page)).toHaveCount(1);
    await expect(composer(page)).toBeFocused();
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toMatch(/^0:11 · 확산은/);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a ⇧↓ that marks a row already in view writes no scroll: a scroll the list has not read back yet stays where it was put (CI 48931273607: the tour\'s 960 list put back 6 px)', async ({}, testInfo) => {
  const { app, page } = await atRecording(testInfo, LECTURE);
  try {
    // The scroll is written and the key comes in the same task, so the list's scroll event for that write has not been dispatched yet
    // (it comes with the next frame): as when the cursor's scroll after a focus and a ⇧↓ meet in one frame.
    const at = await page.getByTestId('transcript').evaluate(async (el) => {
      const frames = (n: number) => new Promise<void>((done) => { const step = () => (n-- <= 0 ? done() : requestAnimationFrame(step)); step(); });
      await frames(2);
      const to = el.scrollTop + 6;
      el.scrollTop = to;
      const wrote = el.scrollTop;
      el.querySelector('[data-index="2"][role="option"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
      await frames(6);
      return { to, wrote, now: el.scrollTop };
    });
    expect(at.wrote, 'the list can scroll 6 px (the write took)').toBe(at.to);
    await expect(marked(page)).toHaveCount(2);
    await expect(row(page, 3)).toHaveAttribute('aria-selected', 'true');
    expect(at.now, 'the list stays where it was put').toBe(at.to);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('a video with no subtitles: the bar is there, off, with its reason; with them it is on (the positive control is every test above)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: UNSET, colorScheme: null });
  const { app, page } = s;
  try {
    await (await mainWindow(app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
    await importPaths(page, [LECTURE]);
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await consentAndChoose(page, 'fake');
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.getByTestId('transcript-empty')).toBeVisible();
    await expectDisabledReason(bar(page), '문장 붙이기 — 자막이 없습니다');
    await bar(page).click({ force: true });
    await expect(chips(page)).toHaveCount(0);
    await hoverLikeUser(page, 'transcript-attach');
    await expectTooltipText(page, '문장 붙이기자막이 없습니다', 'transcript-attach');
    await expectNoSeriousA11y(page, 'the bar with no subtitles');
    await shot(page, 'cues-bar-disabled');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

test('⇧⌘A is 붙이기 named by what the context attaches: outside the list a video\'s screen, in an audio its sentence now (the list focused: the cursor row)', async ({}, testInfo) => {
  const video = await atRecording(testInfo, LECTURE);
  try {
    const { app, page } = video;
    // Outside the list: the frame, named so in the menu bar.
    await expect.poll(() => attachLabel(app)).toBe('지금 화면 붙이기');
    await runMenuAccelerator(app, 'tutor.attach');
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toHaveAttribute('data-kind', 'frame');
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toMatch(/^지금 화면 · /);
    // In the list the same key attaches sentences, and the name follows the focus.
    await row(page, 2).focus();
    await expect.poll(() => attachLabel(app)).toBe('문장 붙이기');
    await runMenuAccelerator(app, 'tutor.attach');
    await expect(chips(page)).toHaveCount(2);
    await expect(chips(page).nth(1)).toHaveAttribute('data-kind', 'cues');
    await expect(chips(page).nth(1)).toHaveAttribute('data-from', '2');
    await expect(composer(page)).toBeFocused();
    await expect.poll(() => attachLabel(app)).toBe('지금 화면 붙이기');
  } finally {
    await video.app.close();
  }
  const audio = await atRecording(testInfo, LECTURE_MP3, '-audio');
  try {
    const { app, page } = audio;
    // The sentence now needs a cue on: at 1 s the first one is.
    await expect.poll(async () => (await videoState(page))!.media).toBe('audio');
    await page.evaluate(() => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="audio"]') as HTMLMediaElement).currentTime = 1));
    await expect.poll(async () => (await videoState(page))!.cueText).not.toBeNull();
    await expect.poll(() => attachLabel(app)).toBe('지금 문장 붙이기');
    await shot(page, 'audio-attach-now');
    await runMenuAccelerator(app, 'tutor.attach');
    await expect(chips(audio.page)).toHaveCount(1);
    expect(nb(await chips(page).first().getByTestId('passage-chip-body').innerText()).replace(/\s+/g, ' ')).toBe('0:00 · 세포막은 물질의 출입을 조절합니다.');
    await shot(page, 'audio-cue-chip');
    // Sent, a one-cue run is one clock in the bubble and in the list, as in the composer (the label is made from the stored times and cue count).
    await composer(page).click();
    await typeInto(page, '이 문장은 무슨 뜻인가요?');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const sent = page.getByTestId('tutor-question');
    await expect(sent.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveText('0:00');
    await expect(sent.getByTestId('bubble-passage')).toHaveAccessibleName(/^0:00 · 세포막은 물질의 출입을 조절합니다\./);
    await sent.getByTestId('sent-scope').click();
    await expect(sent.getByTestId('sent-scope-passage')).toHaveText(nb('1 · 0:00 문장'));
    // Between two cues (3.5–4 s) none is on: the item is off (nothing to attach), where a sentence of the list would still be.
    await page.evaluate(() => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="audio"]') as HTMLMediaElement).currentTime = 3.75));
    await expect.poll(async () => (await videoState(page))!.cueText).toBeNull();
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach')).toBe(false);
  } finally {
    await audio.app.close();
  }
});

test('a run of sentences in the composer: the chip\'s tooltip, its question panel and the asked chip; the bar off while the answer comes; a current row beside the mark; 960 with the slot folded and rows marked', async ({}, testInfo) => {
  const { app, page } = await atRecording(testInfo, LECTURE);
  try {
    // The playhead is on the first sentence (current); rows 1–3 are marked beside it: the two fills side by side.
    await row(page, 1).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(3);
    await expect(row(page, 0)).toHaveAttribute('data-current', 'true');
    await expect(row(page, 0)).toHaveAttribute('aria-selected', 'false');
    // One shape: the first row loses its lower corners, the middle one all, the last its upper ones (the cursor ring keeps its own).
    const radii = await page.evaluate(() => [1, 2, 3].map((n) => getComputedStyle(document.querySelector(`[data-testid="cue-row"][data-index="${n}"]`)!).borderRadius));
    expect(radii[0]).toBe('6px 6px 0px 0px');
    expect(radii[1]).toBe('0px');
    expect(radii[2]).toBe('0px 0px 6px 6px');
    await shot(page, 'cues-mark-beside-current');
    await bar(page).click();
    await expect(chips(page)).toHaveCount(1);
    const body = chips(page).first().getByTestId('passage-chip-body');
    await expect(body).toContainText('0:04–0:15');
    await hoverLikeUser(page, 'passage-chip-body');
    await expectTooltipText(page, /^질문에 붙은 문장 · 0:04–0:15 — 질문과 함께 보냅니다$/, 'passage-chip-body');
    await shot(page, 'cues-chip-tooltip');
    await page.mouse.move(5, 5);
    await body.click();
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await expect(page.getByTestId('passage-question')).toContainText('0:04–0:15 문장에 묻기');
    await expect(page.getByTestId('passage-question').locator('input, textarea')).toHaveAttribute('placeholder', /이.문장에 대해 물을 것/);
    await expectNoSeriousA11y(page, 'the question panel of a run of sentences');
    await shot(page, 'cues-question-panel');
    await typeInto(page, '이 대목은 왜 이렇게 설명하나요?');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('passage-question')).toHaveCount(0);
    await expect(body).toContainText('‘이 대목은 왜 이렇게 설명하나요?’');
    await shot(page, 'cues-chip-asked');
    // The bar is off while the answer comes, with its reason (the fake holds the answer).
    await tutorFakeScript(app, 'hang');
    await composer(page).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'streaming');
    await expectDisabledReason(bar(page), '문장 붙이기 — 답을 받는 중입니다');
    await hoverLikeUser(page, 'transcript-attach');
    await expectTooltipText(page, /^문장\s붙이기답을 받는 중입니다$/, 'transcript-attach');
    await shot(page, 'cues-bar-answering-tooltip');
    await bar(page).click({ force: true });
    await expect(chips(page)).toHaveCount(0);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');
    await expectDisabledReason(bar(page), null);
    // 960 wide with the slot folded: the bar is still there with three rows marked.
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(960, 700));
    // Judged once the width has stopped changing; a panel the resize folded by itself is left alone, else the command folds it.
    let width = -1;
    await expect
      .poll(async () => {
        const now = await page.evaluate(() => innerWidth);
        const settled = now === width;
        width = now;
        if (!settled) return 'resizing';
        const state = await page.getByTestId('shell').getAttribute('data-inspector');
        if (state !== 'hidden') {
          await runMenuCommand(app, 'view.toggleInspector');
          await page.waitForFunction(() => document.querySelector('[data-testid="shell"]')?.getAttribute('data-inspector') === 'hidden', undefined, { timeout: 2_000 }).catch(() => {});
        }
        return page.getByTestId('shell').getAttribute('data-inspector');
      }, { intervals: [200], timeout: 15_000, message: 'the slot never folded' })
      .toBe('hidden');
    expect(width).toBeLessThanOrEqual(960);
    await expect(page.getByTestId('tutor-input')).toBeHidden();
    await page.mouse.move(5, 5);
    await row(page, 2).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(3);
    await expect(bar(page)).toHaveText(nb('문장 3개 붙이기'));
    await expect(bar(page)).toBeVisible();
    await expectNoSeriousA11y(page, 'the bar at 960 with the slot folded and three rows marked');
    await shot(page, 'cues-960-folded-marked');
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }
});

// ---- T1b Task 16 (spec 1, the basket line end to end): a PDF's session with a video added by @, the basket filled across the two tabs, one passage taken off, questions
// on three, sent, read again, the ninth refused (the eighth taken), and a failure before the answer giving the five back ----
test('the basket across a PDF and a video: @ adds the lecture; spans (an extended one stays one), a region in the PDF tab; the lecture\'s chip opens its tab on the same session for a run of sentences and a screen; one span off; questions on two spans and the region; a failure before the answer gives the five back, the next send goes out in order with its blocks and pictures; the bubble, its chips and the sent line after a new run; the ninth is refused', async ({}, testInfo) => {
  const dirsOf = [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
  let conversationId = '';
  let videoId = '';
  const first = await launch(...dirsOf, { env: UNSET, colorScheme: null });
  const { app, page } = first;
  try {
    await tutorFakeScript(app, 'answer');
    await (await mainWindow(app)).evaluate((w, shots) => w.setContentSize(1440, shots ? 900 : w.getContentSize()[1]!), SHOTS !== undefined);
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    const video = await importRecording(page, LECTURE, LECTURE_KO);
    videoId = video.id;
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await page.waitForFunction(() => window.__learnPdf !== undefined);

    // @ adds the lecture to a new session; its first question makes the session (A and B).
    await typeInComposer(page, '@lecture');
    await expect(page.getByTestId('material-option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(chipOf(page, 'B')).toHaveAttribute('data-state', 'pending');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await composer(page).focus();
    conversationId = await askInComposer(page, '먼저 두 자료를 나란히 보겠습니다.');
    expect((await sessionMaterials(app, conversationId)).map((m) => [m.key, m.itemId, m.state])).toEqual([['A', doc!.id, 'active'], ['B', video.id, 'active']]);

    // The PDF tab: an extended span stays one passage (the positive control is its chip count), one on page 2, one more on page 1.
    const words = (await wordsOf(page, 0)).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to);
    await select(page, 0, words[0]!.from, words[0]!.to);
    await expect(chips(page)).toHaveCount(1);
    await select(page, 0, words[0]!.from, words[1]!.to);
    await expect(chips(page), 'a selection that grows over the first is the same passage').toHaveCount(1);
    const second = (await wordsOf(page, 1))[0]!;
    await select(page, 1, second.from, second.to);
    await expect(chips(page)).toHaveCount(2);
    await select(page, 0, words[4]!.from, words[4]!.to);
    await expect(chips(page)).toHaveCount(3);
    // A region: the button, then ↩ takes the visible page.
    await page.getByTestId('attach-region').click();
    await expect(page.getByTestId('region-bar')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(chips(page)).toHaveCount(4);
    await expect(chips(page).nth(3)).toHaveAttribute('data-kind', 'region');

    // The lecture's chip opens its tab on the same session: the basket is the session's, so its four are there.
    await chipOf(page, 'B').getByTestId('material-chip-body').click();
    await expect(readerTab(page, video.id)).toHaveAttribute('aria-selected', 'true');
    await videoReady(page);
    await expect.poll(async () => (await page.locator('[data-testid="tutor-conversation"]:visible').getAttribute('data-conversation-id'))).toBe(conversationId);
    await expect(chips(page)).toHaveCount(4);
    await row(page, 0).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(2);
    await bar(page).click();
    await expect(chips(page)).toHaveCount(5);
    await expect(chips(page).nth(4)).toHaveAttribute('data-kind', 'cues');
    await page.evaluate((x) => void ((document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement).currentTime = x), 12);
    await expect.poll(() => page.evaluate(() => {
      const v = document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement;
      return !v.seeking && v.readyState >= 2;
    })).toBe(true);
    await page.getByTestId('attach-frame').click();
    await expect(chips(page)).toHaveCount(6);
    await expect(chips(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))).resolves.toEqual(['text', 'text', 'text', 'region', 'cues', 'frame']);
    await expectNoSeriousA11y(page, 'the basket of six across two tabs');
    await shot(page, 'basket-six-across-tabs');

    // Back in the PDF tab one span goes (the third); the five that stay are numbered 1–5 again, and three of them ask.
    await readerTab(page, doc!.id).click();
    await expect.poll(async () => (await page.locator('[data-testid="tutor-conversation"]:visible').getAttribute('data-conversation-id'))).toBe(conversationId);
    await expect(chips(page)).toHaveCount(6);
    await chips(page).nth(2).getByTestId('passage-remove').click();
    await expect(chips(page)).toHaveCount(5);
    await expect(chips(page).evaluateAll((els) => els.map((e) => [e.getAttribute('data-n'), e.getAttribute('data-kind')]))).resolves.toEqual([['1', 'text'], ['2', 'text'], ['3', 'region'], ['4', 'cues'], ['5', 'frame']]);
    const asks = ['첫 구간은 무슨 뜻인가요?', '둘째 쪽의 구간은 왜 나오나요?', '이 영역은 무엇을 그린 건가요?'];
    for (const [i, q] of asks.entries()) {
      await chips(page).nth(i).getByTestId('passage-chip-body').click();
      await typeInto(page, q);
      await page.keyboard.press('Enter');
      await expect(chips(page).nth(i)).toHaveAttribute('data-asked', '');
    }
    await expect(composer(page)).toHaveValue('');
    await expect(composer(page)).toHaveAttribute('placeholder', '전체\u00a0질문 — 비워 두어도 됩니다');
    await expectDisabledReason(page.getByTestId('tutor-send'), null);

    // A failure before the answer: the five and their questions are back in the basket, the text area is empty as it was.
    const thread = async () => {
      const r = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), conversationId);
      if (!r.ok) throw new Error(`sessions.get: ${r.code}`);
      return r.data;
    };
    const rowsBefore = (await thread()).messages.length;
    await nextFakeScript(page, app, 'fail-before');
    await composer(page).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-failure')).toBeVisible();
    await expect(chips(page)).toHaveCount(5);
    await expect(chips(page).evaluateAll((els) => els.map((e) => [e.getAttribute('data-kind'), e.hasAttribute('data-asked')]))).resolves.toEqual([['text', true], ['text', true], ['region', true], ['cues', false], ['frame', false]]);
    expect((await thread()).messages, 'the failed question left no row').toHaveLength(rowsBefore);
    expect(await sessionMaterials(app, conversationId)).toHaveLength(2);

    // The same five go out: in number order, each wrapped on its own, the two pictures as image blocks, the three questions after their blocks.
    await nextFakeScript(page, app, 'passages');
    await composer(page).click();
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    await expect(chips(page)).toHaveCount(0);
    const entry = (await prompts(app)).at(-1)!;
    const text = promptText(entry);
    const heads = [
      /Passage 1 · material A · page 1:/, /Passage 2 · material A · page 2:/, /Passage 3 · material A · a region of page \d+ \(the image below, then the text Learn found in it\):/,
      /Passage 4 · material B · 0:00–0:0\d/, /Passage 5 · material B · a still frame at 0:12 \(the image below\):/,
    ];
    const at = heads.map((h) => text.search(h));
    expect(at.every((n) => n >= 0), `every head line is there: ${JSON.stringify(at)}`).toBe(true);
    expect([...at].sort((a, b) => a - b), 'in the order they were attached').toEqual(at);
    for (const [n, q] of [[1, asks[0]], [2, asks[1]], [3, asks[2]]] as const) expect(text).toContain(`Question about passage ${n}: ${q}`);
    expect(text).not.toMatch(/Question about passage [45]:/);
    for (const [n, q] of [[1, asks[0]], [2, asks[1]], [3, asks[2]]] as const) expect(text.indexOf(`Question about passage ${n}:`), `the question of ${n} comes after its block`).toBeGreaterThan(at[n - 1]!);
    expect(text.trimEnd().endsWith("(No overall question: answer each passage's question by its number.)")).toBe(true);
    expect(entry.blocks.filter((b) => b.type === 'image')).toHaveLength(2);
    const stored = await thread();
    const userMessageId = stored.messages.filter((m) => m.role === 'user').at(-1)!.id;
    const region = await messageImage(app, userMessageId, 2);
    const frame = await messageImage(app, userMessageId, 4);
    expect([region, frame].every((x) => x !== null)).toBe(true);
    expect(entry.blocks.flatMap((b) => (b.type === 'image' ? [b.sha256] : []))).toEqual([region!.sha256, frame!.sha256]);
    // The answer's words come after its status is complete in the window's own read: waited for, per number.
    for (const [n, q] of [[1, asks[0]], [2, asks[1]], [3, asks[2]]] as const) await expect(answer, `the answer points at ${n}`).toContainText(`${n}번: 질문 ‘${q}’에 답합니다.`);
    await expect(page.getByTestId('tutor-question').last().getByTestId('sent-scope')).toHaveText(nb('구간 3 · 그림 2 · 자료 2'));
    await expectNoSeriousA11y(page, 'the bubble of the five and its sent line');
    await shot(page, 'basket-sent-five');

    // The eighth is taken and the ninth is not (the same basket, after the answer).
    const more = (await wordsOf(page, 0)).filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to);
    for (let i = 0; i < 8; i += 1) {
      await select(page, 0, more[i]!.from, more[i]!.to);
      await expect(chips(page)).toHaveCount(i + 1);
    }
    await expect(page.getByTestId('basket-refused')).toHaveCount(0);
    await select(page, 0, more[8]!.from, more[8]!.to);
    await expect(page.getByTestId('basket-refused')).toHaveText('질문 하나에 붙일 수 있는 것은 8개까지입니다');
    await expect(chips(page)).toHaveCount(8);
    await noAgentLeft(app, page);
  } finally {
    await app.close();
  }

  // A new run reads the same thread: the five passages and their questions are as they were, and the chips lead to their places.
  const next = await launch(...dirsOf, { env: UNSET, colorScheme: null });
  try {
    await (await mainWindow(next.app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    const page2 = next.page;
    await expect(page2.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await runMenuCommand(next.app, 'reader.showSessions');
    await page2.locator(`[data-testid="session-row"][data-conversation-id="${conversationId}"]`).click();
    const question = page2.getByTestId('tutor-question').last();
    await expect(question.getByTestId('bubble-passage').first()).toBeVisible();
    await question.getByTestId('bubble-passages-more').click();
    const passages = question.getByTestId('bubble-passage');
    await expect(passages).toHaveCount(5);
    await expect(passages.evaluateAll((els) => els.map((e) => e.getAttribute('data-n')))).resolves.toEqual(['1', '2', '3', '4', '5']);
    await expect(passages.evaluateAll((els) => els.map((e) => e.querySelector('[data-testid="bubble-passage-question"]')?.textContent ?? null))).resolves.toEqual([
      '첫 구간은 무슨 뜻인가요?', '둘째 쪽의 구간은 왜 나오나요?', '이 영역은 무엇을 그린 건가요?', null, null,
    ]);
    await expect(question.getByTestId('sent-scope')).toHaveText(nb('구간 3 · 그림 2 · 자료 2'));
    // The span of page 2 and the region take this tab's reader to their places.
    await passages.nth(1).getByTestId('cite-chip').click();
    await expect(page2.locator('.pdfViewer .page[data-page-number="2"]')).toHaveClass(/\bcite-page\b/);
    await expectNoSeriousA11y(page2, 'the five passages read again');
    // The lecture's own: its tab shows the same session, and the sentences and the screen lead to their time there.
    await readerTab(page2, videoId).click();
    await videoReady(page2);
    await runMenuCommand(next.app, 'reader.showSessions');
    await page2.locator(`[data-testid="session-row"][data-conversation-id="${conversationId}"]:visible`).click();
    const q2 = page2.locator('[data-testid="tutor-question"]:visible').last();
    await q2.getByTestId('bubble-passages-more').click();
    const p2 = q2.getByTestId('bubble-passage');
    await expect(p2).toHaveCount(5);
    await p2.nth(4).getByTestId('bubble-frame').click();
    await expect.poll(async () => (await videoState(page2))!.timeMs).toBeGreaterThanOrEqual(11_900);
    expect((await videoState(page2))!.timeMs).toBeLessThan(13_000);
    await p2.nth(3).getByTestId('cite-chip').click();
    await expect.poll(async () => (await videoState(page2))!.timeMs).toBeLessThan(1_000);
  } finally {
    await next.app.close();
  }
});
