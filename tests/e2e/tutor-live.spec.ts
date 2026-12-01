// T1a spec 16.4: the whole app with the real Claude Code — only with LEARN_AGENT_LIVE=1, run by the controller on the dev server, never
// in CI or on the Mac runner (they use the fake). Always isolated: the agent's folder is $LEARN_AGENT_LIVE_HOME/agents/claude (a
// Learn-only login), and detection searches LEARN_AGENT_LIVE_PATH only. Under Playwright the app runs with LEARN_E2E=1, whose search
// path wins (tutor/env-policy.ts), so the live folders are passed as LEARN_AGENT_SEARCH_PATH too.
//
//   LEARN_AGENT_LIVE=1 LEARN_AGENT_LIVE_HOME=<Learn-only login> LEARN_AGENT_LIVE_PATH=<claude and the connection tool's bin folders> \
//     taskset -c 0-1 xvfb-run -a -s "-screen 0 1920x1200x24" pnpm exec playwright test tests/e2e/tutor-live.spec.ts
//
// What a run found is written as the test's annotations (the agent's state; the answer's page chips).
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, importPaths, paragraphs, launch, mainWindow, menuItemEnabled, openItem, runMenuCommand, textExtraction, textIdle, videoReady, videoState } from './helpers';

const LIVE = process.env.LEARN_AGENT_LIVE === '1';
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
/** Detection reads the CLI's version and checks the login through the agent itself: a cold start of both takes a while. */
const DETECT_MS = 120_000;
/** A real answer that reads pages: start, tools, and the text. */
const ANSWER_MS = 240_000;

test.skip(!LIVE, 'a live run only (spec 16.4): LEARN_AGENT_LIVE=1, LEARN_AGENT_LIVE_HOME and LEARN_AGENT_LIVE_PATH');

test('the whole app with Claude Code: detected, chosen, and a question about paper-100.pdf answered with at least one verified page chip', async ({}, testInfo) => {
  test.setTimeout(DETECT_MS + ANSWER_MS + 120_000);
  const home = process.env.LEARN_AGENT_LIVE_HOME ?? '';
  const bins = process.env.LEARN_AGENT_LIVE_PATH ?? '';
  expect(home, 'LEARN_AGENT_LIVE_HOME: the Learn-only login folder').not.toBe('');
  expect(bins, 'LEARN_AGENT_LIVE_PATH: the folders of claude and claude-agent-acp').not.toBe('');
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), {
    env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_LIVE: '1', LEARN_AGENT_LIVE_HOME: home, LEARN_AGENT_LIVE_PATH: bins, LEARN_AGENT_SEARCH_PATH: bins },
  });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    // The body text read first: the agent's page reads are what verify its citations.
    await importPaths(page, [PAPER]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);

    // 동의, then the chooser's real detection.
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    const claude = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
    await expect(claude).toBeVisible({ timeout: DETECT_MS });
    await expect(page.getByTestId('agent-searching')).toHaveCount(0, { timeout: DETECT_MS });
    const state = (await claude.getByTestId('agent-flag').innerText()).trim();
    testInfo.annotations.push({ type: 'live: Claude Code', description: state });
    if (state === '로그인 필요') {
      const command = (await claude.getByTestId('agent-copy-text').innerText()).replace(/ /g, ' ');
      testInfo.annotations.push({ type: 'live: login needed', description: `the Learn-only folder is not logged in; run in a terminal: ${command}` });
      test.skip(true, 'Claude Code needs its Learn-only login: recorded, not failed');
      return;
    }
    expect(state, 'Claude Code is ready to answer').toBe('준비됨');
    await claude.click();
    await expect(page.getByTestId('agent-start')).toHaveText('Claude Code로 시작');
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(page.getByTestId('tutor-agent')).toHaveText('Claude Code');

    // One question from the composer, about what the pages say.
    const box = page.getByTestId('tutor-input');
    await box.click();
    await page.keyboard.insertText('이 자료의 1장은 무엇을 다루나요? 본문을 읽고, 근거가 된 쪽을 함께 알려 주세요.');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-question')).toBeVisible();
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', /^(complete|failed|stopped)$/, { timeout: ANSWER_MS });
    const chips = answer.getByTestId('cite-chip');
    const cites = await chips.evaluateAll((els) => els.map((e) => `${e.getAttribute('data-cite')}:${e.getAttribute('data-page')}`));
    testInfo.annotations.push({ type: 'live: answer', description: `status ${await answer.getAttribute('data-status')}; chips ${cites.join(' ') || 'none'}` });
    await expect(answer).toHaveAttribute('data-status', 'complete');
    expect(cites.filter((c) => c.startsWith('go:')).length, 'at least one verified page chip').toBeGreaterThanOrEqual(1);
  } finally {
    await app.close();
  }
});

// M8b Task 15 (P-24): the frame with the real agent — written here, run by the controller only. lecture-60s.mp4 at 12 s, ⇧⌘A, one question about the
// picture: the answer completes, and the question's record says the picture went (sent.passages.frames 1) — one picture block in the turn.
test('the video\'s frame with Claude Code: 12 s, ⇧⌘A, "이 화면에 무엇이 보이나요?" — the answer completes and the picture went with the question', async ({}, testInfo) => {
  test.setTimeout(DETECT_MS + ANSWER_MS + 120_000);
  const home = process.env.LEARN_AGENT_LIVE_HOME ?? '';
  const bins = process.env.LEARN_AGENT_LIVE_PATH ?? '';
  expect(home, 'LEARN_AGENT_LIVE_HOME: the Learn-only login folder').not.toBe('');
  expect(bins, 'LEARN_AGENT_LIVE_PATH: the folders of claude and claude-agent-acp').not.toBe('');
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), {
    env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_LIVE: '1', LEARN_AGENT_LIVE_HOME: home, LEARN_AGENT_LIVE_PATH: bins, LEARN_AGENT_SEARCH_PATH: bins },
  });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [lecture] = await importPaths(page, [path.join(FIXTURES, 'lecture-60s.mp4')]);
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    const claude = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
    await expect(claude).toBeVisible({ timeout: DETECT_MS });
    await expect(page.getByTestId('agent-searching')).toHaveCount(0, { timeout: DETECT_MS });
    const state = (await claude.getByTestId('agent-flag').innerText()).trim();
    testInfo.annotations.push({ type: 'live: Claude Code', description: state });
    if (state !== '준비됨') {
      test.skip(true, 'Claude Code is not ready (its Learn-only login?): recorded, not failed');
      return;
    }
    await claude.click();
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    await page.evaluate(() => {
      (document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="video"]') as HTMLVideoElement).currentTime = 12;
    });
    await expect.poll(async () => (await videoState(page))!.timeMs).toBe(12_000);
    // ⇧⌘A does not wait for the agent (its rule is the consent, no answer coming and no stage), and it runs while the seek to 12 s is still on its
    // way: the capture waits for the seek to land (captureFrame's SEEK_WAIT_MS) — what M8b's first run and T1b's run failed on.
    await expect.poll(() => menuItemEnabled(app, 'tutor.attach'), { timeout: 60_000 }).toBe(true);
    await runMenuCommand(app, 'tutor.attach');
    await expect(page.locator('[data-testid="passage-chip"][data-kind="frame"]')).toBeVisible();
    await page.getByTestId('tutor-input').click();
    await page.keyboard.insertText('이 화면에 무엇이 보이나요?');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', /^(complete|failed|stopped)$/, { timeout: ANSWER_MS });
    await expect(answer).toHaveAttribute('data-status', 'complete');
    const thread = await page.evaluate(async (id) => {
      const list = await window.learn.sessions.list({ itemId: id });
      if (!list.ok) return null;
      const t = await window.learn.sessions.get({ conversationId: list.data[0]!.id });
      return t.ok ? t.data.messages.find((m) => m.role === 'user')?.sent ?? null : null;
    }, lecture!.id);
    expect(thread, 'the question\'s record says the picture went').toMatchObject({ passages: { frames: 1 } });
    testInfo.annotations.push({ type: 'live: frame', description: `status ${await answer.getAttribute('data-status')}; sent ${JSON.stringify(thread)}` });
  } finally {
    await app.close();
  }
});

test('the basket with Claude Code (T1b Task 15, P-25): two spans of paragraphs.pdf and a region of figure.pdf, a question each and an overall one — the answer completes; whether it points to the passages by number is recorded, not asserted', async ({}, testInfo) => {
  test.setTimeout(DETECT_MS + ANSWER_MS + 120_000);
  const home = process.env.LEARN_AGENT_LIVE_HOME ?? '';
  const bins = process.env.LEARN_AGENT_LIVE_PATH ?? '';
  expect(home, 'LEARN_AGENT_LIVE_HOME: the Learn-only login folder').not.toBe('');
  expect(bins, 'LEARN_AGENT_LIVE_PATH: the folders of claude and claude-agent-acp').not.toBe('');
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), {
    env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_LIVE: '1', LEARN_AGENT_LIVE_HOME: home, LEARN_AGENT_LIVE_PATH: bins, LEARN_AGENT_SEARCH_PATH: bins },
  });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [paragraphsDoc, figureDoc] = await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf'), path.join(FIXTURES, 'figure.pdf')]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await page.getByTestId('tutor-consent-agree').click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    const claude = page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
    await expect(claude).toBeVisible({ timeout: DETECT_MS });
    await expect(page.getByTestId('agent-searching')).toHaveCount(0, { timeout: DETECT_MS });
    const state = (await claude.getByTestId('agent-flag').innerText()).trim();
    testInfo.annotations.push({ type: 'live: Claude Code', description: state });
    if (state !== '준비됨') {
      test.skip(true, 'Claude Code is not ready (its Learn-only login?): recorded, not failed');
      return;
    }
    await claude.click();
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    // The two passages' text as the extractor read it, and a real picture for the region: the session's second material is not on a screen
    // before the `@` picker (Task 16), so the question goes through the call the composer makes.
    const sha = await page.evaluate((id) => window.learn.library.detail({ itemId: id }).then((r) => (r.ok ? r.data.file.sha256 : '')), paragraphsDoc!.id);
    const first = (await paragraphs(app, sha, 0))[0]!.text;
    const second = (await paragraphs(app, sha, 1))[0]!.text;
    const jpeg = fs.readFileSync(path.join(FIXTURES, 'frame-1280x720.jpg')).toString('base64');
    const asked = await page.evaluate(
      (a) => window.learn.tutor.ask(a),
      {
        itemId: paragraphsDoc!.id, conversationId: null, text: '두 구간과 그림을 함께 설명해 주세요.', materials: [figureDoc!.id],
        reader: { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 },
        passages: [
          { kind: 'text', itemId: paragraphsDoc!.id, text: first.slice(0, 400), question: '이 구간의 요점은?', anchor: { kind: 'pdf', revisionId: paragraphsDoc!.revisionId, precision: 'span', pageIndex: 0, coordinateSpace: 'pdf-user-space', quads: [[56, 700, 300, 700, 56, 688, 300, 688]], text: { quote: { exact: first.slice(0, 40), prefix: '', suffix: '' } } } },
          { kind: 'text', itemId: paragraphsDoc!.id, text: second.slice(0, 400), anchor: { kind: 'pdf', revisionId: paragraphsDoc!.revisionId, precision: 'span', pageIndex: 1, coordinateSpace: 'pdf-user-space', quads: [[56, 700, 300, 700, 56, 688, 300, 688]], text: { quote: { exact: second.slice(0, 40), prefix: '', suffix: '' } } } },
          { kind: 'region', itemId: figureDoc!.id, text: 'Figure 1. Calcium pump', question: '이 그림은 무엇을 보여 주나요?', image: { width: 1280, height: 720, data: jpeg }, anchor: { kind: 'pdf', revisionId: figureDoc!.revisionId, precision: 'region', pageIndex: 0, coordinateSpace: 'pdf-user-space', quads: [[48, 676, 290, 676, 48, 470, 290, 470]] } },
        ],
      } as never,
    );
    expect(asked.ok, 'the question was taken').toBe(true);
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', /^(complete|failed|stopped)$/, { timeout: ANSWER_MS });
    await expect(answer).toHaveAttribute('data-status', 'complete');
    // Recorded, never asserted: whether the answer points to passages 1 and 3 by their numbers.
    const text = await answer.innerText();
    const byNumber = /(^|\n)\s*(Passage |)?[13][.:번)]/.test(text);
    testInfo.annotations.push({ type: 'live: basket', description: `status complete; points by number: ${byNumber}; answer: ${text.replace(/\s+/g, ' ').slice(0, 300)}` });
  } finally {
    await app.close();
  }
});
