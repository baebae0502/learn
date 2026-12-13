// @perf — T1a spec 15 (tutor-perf.json): the tutor with the fake agent. A send to its user bubble and "답하는 중…" painted, on
// paper-100.pdf and on long-outline.pdf (300 outline entries, the send never waiting for their pages); a send to the answer's first
// text painted, the agent started ahead (learn:tutor:send → learn:tutor:first-text-paint); the frames while 6,000 characters stream
// in at 60 pieces a second with 20 citations — from the turn's first text notice to its last, counted in whole frames — and the long
// tasks among them, with what they were; the redraw at the answer's end, reported apart and not gated; the fake agent's start to its
// initialize answer, tutor:ask in main up to its rows, and read_pdf_pages of 5 pages × 4,000 characters in main (__learnLastMs); the
// fake agent's RSS; a session row pressed to its conversation drawn (two sessions of 100 messages, 4 cites an answer, in turn), and the
// 세션 pane opened on 200 sessions. Linux CI fails beyond twice each budget (budget.ts); every other run reports.
//
// Ends are states of the page: the first animation frame in which the DOM holds what the action leads to. Starts are the ↩'s own
// keydown timeStamp in the page, or the app's own marks.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURES, backFromReader, importPaths, launch, mainWindow, openItem, readerTab, runMenuCommand, seedBodyText, seedCues, seedSessions, setPdfZoom, textExtraction, textIdle, tutorFakeLog, tutorFakeScript, tutorProcesses, videoReady, videoState } from '../e2e/helpers';
import { askViaApi, consentAndChoose, timeReader, turnEnded } from '../e2e/tutor-helpers';
import { askInComposer, clearComposer, cursorTo, optionOf, typeInComposer } from '../e2e/tutor-scene';
import { checkCitations, type CueSpan } from '../../packages/domain/src/citations';
import { M9B_BUDGET_MS, T1B_TUTOR_BUDGET_MS, TUTOR_TIME_BUDGET_MS, limitFailures, m9bLimits, t1bTutorLimits, tutorTimeLimits, type Limit } from './budget';
import { writeJson } from './capture';
import { summarizeLongFrames, type LongFrame } from './long-frames';
import { spread, tenth } from './p1-perf-math';
import { percentile } from './percentile';

/** T1a spec 15; ms unless the name says otherwise. */
const BUDGET = {
  sendToBubbleP95: 100,
  sendToBubbleLongOutlineP95: 100,
  sendToFirstTextP95: 500,
  streamFrameP95: 16.7,
  streamLongTasks: 0,
  initializeP95: 800,
  askMainP95: 20,
  readPagesMainP95: 20,
  sessionSwitchP95: 150,
  sessionsPaneP95: 100,
} as const;
const RUNS = 20;
/** One frame at 60 Hz. A rAF gap is a whole number of frames; timer jitter can make two frames read as 33.4 ms against a 2 × 16.7 limit. */
const FRAME_MS = 1000 / 60;
/** A gap in whole frames, at least one. */
const framesOf = (gapMs: number): number => Math.max(1, Math.round(gapMs / FRAME_MS));
const STREAMS = 3;
/** The session switch's sessions (spec 15): two, each 100 messages, each answer citing 4 pages; and the 세션 pane's 200 sessions. */
const SWITCH_MESSAGES = 100;
const PANE_SESSIONS = 200;
const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
const LONG_OUTLINE = path.join(FIXTURES, 'long-outline.pdf');
const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');

type LastMs = Partial<Record<'tutorAsk' | 'tutorInitialize' | 'tutorReadPages' | 'tutorReadTranscript' | 'tutorSearch' | 'tutorCheck' | 'tutorPropose', number>>;
const lastMs = (app: ElectronApplication): Promise<LastMs> => app.evaluate(() => ({ ...((globalThis as { __learnLastMs?: LastMs }).__learnLastMs ?? {}) }));
const forget = (app: ElectronApplication, step: keyof LastMs) => app.evaluate((_e, k) => void delete (globalThis as unknown as { __learnLastMs: LastMs }).__learnLastMs[k], step);
/** The newest time of `step` once it has one again (forget it first). */
async function newest(app: ElectronApplication, step: keyof LastMs): Promise<number> {
  let v: number | undefined;
  await expect.poll(async () => (v = (await lastMs(app))[step]) !== undefined, { message: `__learnLastMs.${step}`, timeout: 30_000 }).toBe(true);
  return v!;
}

const composer = (page: Page) => page.getByTestId('tutor-input');

/**
 * One question sent with ↩ from the composer: from the key's own timeStamp to the first frame that shows one more user bubble and
 * "답하는 중…"; then the answer waited out. Also the app's marks from the send to the answer's first text painted.
 */
async function sendAndTime(page: Page, text: string): Promise<{ bubbleMs: number; firstTextMs: number | null }> {
  await composer(page).click();
  await page.keyboard.insertText(text);
  await expect(composer(page)).toHaveValue(text);
  await page.evaluate(() => {
    performance.clearMarks('learn:tutor:send');
    performance.clearMarks('learn:tutor:first-text-paint');
    const w = window as unknown as { __tutorSend: Promise<number> };
    const before = document.querySelectorAll('[data-testid="tutor-question"]').length;
    w.__tutorSend = new Promise<number>((resolve) => {
      let pressedAt = 0;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Enter') pressedAt = e.timeStamp;
      };
      addEventListener('keydown', onKey, { capture: true, once: true });
      const shown = () => document.querySelectorAll('[data-testid="tutor-question"]').length > before && document.querySelector('[data-testid="tutor-answering"]') !== null;
      const watch = new MutationObserver(() => {
        if (!shown()) return;
        watch.disconnect();
        requestAnimationFrame(() => resolve(performance.now() - pressedAt));
      });
      watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
  });
  await page.keyboard.press('Enter');
  const bubbleMs = await page.evaluate(() => (window as unknown as { __tutorSend: Promise<number> }).__tutorSend);
  await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });
  const marks = await page.evaluate(() => {
    const at = (n: string) => performance.getEntriesByName(`learn:${n}`).at(-1)?.startTime ?? null;
    return { sent: at('tutor:send'), painted: at('tutor:first-text-paint') };
  });
  const firstTextMs = marks.sent === null || marks.painted === null ? null : marks.painted - marks.sent;
  return { bubbleMs, firstTextMs };
}

/** What a press leads to: a session's conversation drawn with its questions, or the 세션 pane with its rows. */
type PressEnd = { conversationId: string; questions: number } | { rows: number };

/** From a press (its pointerdown's timeStamp) to the first frame in which the page shows what it leads to; then the press itself. */
async function pressToFrame(page: Page, end: PressEnd, press: () => Promise<void>): Promise<number> {
  await page.evaluate((e) => {
    const done = (): boolean => {
      if ('rows' in e) return document.querySelectorAll('[data-testid="reader-sessions"] [data-testid="session-row"]').length === e.rows;
      const c = document.querySelector(`[data-testid="tutor-conversation"][data-conversation-id="${e.conversationId}"][data-drawn]`);
      return c !== null && c.querySelectorAll('[data-testid="tutor-question"]').length === e.questions;
    };
    const w = window as unknown as { __pressed: Promise<number> };
    w.__pressed = new Promise<number>((resolve) => {
      let pressedAt = 0;
      addEventListener('pointerdown', (ev) => void (pressedAt = ev.timeStamp), { capture: true, once: true });
      const watch = new MutationObserver(() => {
        if (pressedAt === 0 || !done()) return;
        watch.disconnect();
        requestAnimationFrame(() => resolve(performance.now() - pressedAt));
      });
      watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
  }, end);
  await press();
  return page.evaluate(() => (window as unknown as { __pressed: Promise<number> }).__pressed);
}

/** A long task (over 50 ms) and what it was: the browser's attribution, and the scripts of the long frames it falls in. */
interface LongTask {
  atMs: number;
  durationMs: number;
  attribution: Array<{ name: string; containerType: string; containerName: string; containerSrc: string }>;
  scripts: Array<{ invoker: string; fn: string; at: string; ms: number }>;
}
/** One streamed answer, as the page saw it. */
interface Stream {
  /** rAF gaps whose frame fell between the first and the last text notice of the turn: the streaming itself. */
  gaps: number[];
  /** Long tasks that overlap the streaming. */
  longTasks: LongTask[];
  /** The 500 ms after the turn's end notice: the bubble drawn again from the stored answer (20 chips). */
  end: { longestTaskMs: number; longestGapMs: number; longTasks: LongTask[] };
  /** The long animation frames over the whole turn, where a long frame's time went. */
  longFrames: LongFrame[];
  notices: { text: number; spanMs: number };
}

/**
 * One streamed answer (the fake's stream: 6,000 characters at 60 pieces a second, 20 cites). The window that counts is the streaming
 * itself, from the turn's first text notice to its last (T1a spec 15 "받는 동안"); the end notice's redraw from the stored answer is timed
 * apart, over the 500 ms after it. Every long task is kept with its attribution and the scripts of the long frames it falls in.
 */
async function streamFrames(page: Page): Promise<Stream> {
  await composer(page).click();
  await page.keyboard.insertText('긴 답을 흘려 보내 주세요.');
  await page.evaluate(() => {
    type Loaf = PerformanceEntry & { renderStart: number; styleAndLayoutStart: number; blockingDuration: number; scripts: LongFrame['scripts'] };
    type Attribution = PerformanceEntry & { containerType: string; containerName: string; containerSrc: string };
    type Task = PerformanceEntry & { attribution?: Attribution[] };
    const w = window as unknown as { __tutorStream: Promise<Stream>; learn: { on(name: 'tutor:turn', cb: (e: { kind: string }) => void): () => void } };
    w.__tutorStream = new Promise((resolve) => {
      const frames: number[] = [];
      const tasks: Array<{ startTime: number; duration: number; attribution: LongTask['attribution'] }> = [];
      const longFrames: LongFrame[] = [];
      const texts: number[] = [];
      let doneAt = 0;
      const taskObserver = new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Task[]) {
          tasks.push({ startTime: e.startTime, duration: e.duration, attribution: (e.attribution ?? []).map((a) => ({ name: a.name, containerType: a.containerType, containerName: a.containerName, containerSrc: a.containerSrc })) });
        }
      });
      taskObserver.observe({ type: 'longtask' });
      const loaf = PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')
        ? new PerformanceObserver((list) => {
            for (const e of list.getEntries() as Loaf[]) {
              longFrames.push({ startTime: e.startTime, duration: e.duration, renderStart: e.renderStart, styleAndLayoutStart: e.styleAndLayoutStart, blockingDuration: e.blockingDuration, scripts: e.scripts.map((x) => ({ invoker: x.invoker, invokerType: x.invokerType, sourceFunctionName: x.sourceFunctionName, sourceURL: x.sourceURL, sourceCharPosition: x.sourceCharPosition, startTime: x.startTime, duration: x.duration, forcedStyleAndLayoutDuration: x.forcedStyleAndLayoutDuration })) });
            }
          })
        : null;
      loaf?.observe({ type: 'long-animation-frame' });
      const stop = w.learn.on('tutor:turn', (e) => {
        if (e.kind === 'text') texts.push(performance.now());
        if ((e.kind === 'done' || e.kind === 'failed') && doneAt === 0) doneAt = performance.now();
      });
      const describe = (t: { startTime: number; duration: number; attribution: LongTask['attribution'] }, origin: number): LongTask => ({
        atMs: Math.round(t.startTime - origin),
        durationMs: Math.round(t.duration),
        attribution: t.attribution,
        scripts: longFrames
          .filter((f) => f.startTime < t.startTime + t.duration && f.startTime + f.duration > t.startTime)
          .flatMap((f) => f.scripts)
          .sort((a, b) => b.duration - a.duration)
          .slice(0, 3)
          .map((x) => ({ invoker: x.invoker, fn: x.sourceFunctionName, at: `${x.sourceURL.split('/').pop() ?? ''}:${x.sourceCharPosition}`, ms: Math.round(x.duration) })),
      });
      const step = (t: number) => {
        frames.push(t);
        if (doneAt !== 0 && t > doneAt + 500) {
          // Observers deliver a frame's entries after it: the last ones are let in before the windows close.
          setTimeout(() => {
            stop();
            taskObserver.disconnect();
            loaf?.disconnect();
            const [first, last] = [texts[0] ?? doneAt, texts.at(-1) ?? doneAt];
            const gaps = frames.flatMap((at, i) => (i > 0 && frames[i - 1]! >= first && at <= last ? [at - frames[i - 1]!] : []));
            const over = (from: number, to: number) => tasks.filter((x) => x.startTime < to && x.startTime + x.duration > from && x.duration > 50);
            const endTasks = over(doneAt, doneAt + 500);
            const endGaps = frames.flatMap((at, i) => (i > 0 && at > doneAt && at <= doneAt + 500 ? [at - frames[i - 1]!] : []));
            resolve({
              gaps,
              longTasks: over(first, last).map((x) => describe(x, first)),
              end: { longestTaskMs: Math.round(Math.max(0, ...endTasks.map((x) => x.duration))), longestGapMs: Math.round(Math.max(0, ...endGaps)), longTasks: endTasks.map((x) => describe(x, doneAt)) },
              longFrames: longFrames.filter((f) => f.startTime + f.duration >= first),
              notices: { text: texts.length, spanMs: Math.round(last - first) },
            });
          }, 300);
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });
  await page.keyboard.press('Enter');
  return page.evaluate(() => (window as unknown as { __tutorStream: Promise<Stream> }).__tutorStream);
}

test('the tutor with the fake agent: send → bubble and first text, streaming frames, the agent\'s start, main\'s ask and page reads, its RSS, a session switch and the 세션 pane', { tag: '@perf' }, async ({}, testInfo) => {
  test.setTimeout(900_000);
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  const { app, page } = s;
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [paper, outline] = await importPaths(page, [PAPER, LONG_OUTLINE]);
    await textExtraction(app, 'now');
    await textIdle(app);
    const seeded = await seedBodyText(app, { docs: 1, pages: 100, chars: 4000, seed: 19 });
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '100');
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    // ---- Send → bubble and → first text on paper-100.pdf, the agent started ahead; main's tutor:ask with each ----
    // One question first, not counted: the session, the process and the code paths are warm after it.
    await sendAndTime(page, '이 자료는 무엇을 다루나요?');
    const paperBubble: number[] = [];
    const firstText: number[] = [];
    const askMain: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await forget(app, 'tutorAsk');
      const r = await sendAndTime(page, `질문 ${i + 1}: 이 쪽의 요점은 무엇인가요?`);
      paperBubble.push(r.bubbleMs);
      expect(r.firstTextMs, `run ${i + 1} marked its send and its first text`).not.toBeNull();
      firstText.push(r.firstTextMs!);
      askMain.push(await newest(app, 'tutorAsk'));
    }

    // ---- Send → bubble on long-outline.pdf: the tab's first question goes at once, its 300 entries' pages still resolving or not ----
    await backFromReader(page);
    await openItem(page, 'long-outline');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '6');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const resolvedAtFirstSend = await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { outline: { resolvedUpTo: number } | null } } }).__learnReader.getState().outline?.resolvedUpTo ?? null);
    // Each question in a session of its own (새 세션 between them): a session's first question, whose answer is drawn as it comes too.
    const outlineBubble: number[] = [];
    const newSessionFirstText: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      if (i > 0) {
        await page.getByTestId('tutor-new-session').click();
        await expect(page.getByTestId('tutor-empty')).toBeVisible();
      }
      const r = await sendAndTime(page, `목차 질문 ${i + 1}: 이 부분은 어디에 있나요?`);
      outlineBubble.push(r.bubbleMs);
      expect(r.firstTextMs, `new session ${i + 1}: its first answer was drawn as it came`).not.toBeNull();
      newSessionFirstText.push(r.firstTextMs!);
    }
    const outlineAfter = await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { outline: { resolvedUpTo: number; flat: unknown[] } | null } } }).__learnReader.getState().outline);
    expect(outlineAfter, 'the tutor resolved the long outline\'s 300 entries').toMatchObject({ resolvedUpTo: 300 });

    // ---- The frames while an answer of 6,000 characters streams in at 60 pieces a second, 20 citations ----
    await readerTab(page, paper!.id).click();
    await expect(page.getByTestId('tutor-log')).toBeVisible();
    await tutorFakeScript(app, 'stream');
    const gaps: number[] = [];
    const longTasks: LongTask[] = [];
    const longFrames: LongFrame[] = [];
    const endRedraw: Stream['end'][] = [];
    const notices: Stream['notices'][] = [];
    for (let i = 0; i < STREAMS; i++) {
      const f = await streamFrames(page);
      // main sends the text in batches of 33 ms: the 100 pieces come as some 30–50 notices over about 1.7 s.
      expect(f.notices.text, 'the answer came in its pieces').toBeGreaterThan(20);
      expect(f.gaps.length, 'frames were counted while the answer came in').toBeGreaterThan(30);
      gaps.push(...f.gaps);
      longTasks.push(...f.longTasks);
      longFrames.push(...f.longFrames);
      endRedraw.push(f.end);
      notices.push(f.notices);
    }
    const cites = await page.getByTestId('tutor-answer').last().getByTestId('cite-chip').count();
    expect(cites, 'the streamed answer carries its 20 citations').toBe(20);

    // ---- read_pdf_pages of 5 pages × 4,000 characters in main: the seeded item, 5 new pages a question, one session ----
    const readPages: number[] = [];
    let conversationId: string | null = null;
    for (let i = 0; i < RUNS; i++) {
      await forget(app, 'tutorReadPages');
      const asked = await askViaApi(page, {
        itemId: seeded.itemIds[0]!, conversationId, text: `읽기 ${i + 1}`, 
        reader: { pageIndex: i * 5, pageCount: 100, outline: [], outlineComplete: true, outlineTotal: 0 },
      });
      if ('busyWith' in asked) throw new Error('tutor.ask on the seeded item waited for another answer');
      conversationId = asked.conversationId;
      const ended = await turnEnded(page, asked.conversationId, asked.tutorMessageId);
      expect(ended.tools.filter((t) => t.tool === 'read_pdf_pages').map((t) => [t.outcome, t.pageFrom, t.pageTo]), `run ${i + 1} read its 5 new pages`).toEqual([['ok', i * 5, i * 5 + 4]]);
      readPages.push(await newest(app, 'tutorReadPages'));
    }

    // ---- A session row pressed → its conversation drawn: two seeded sessions of 100 messages (4 cites an answer), in turn ----
    await readerTab(page, paper!.id).click();
    await expect(page.getByTestId('tutor-log')).toBeVisible();
    const pair = await seedSessions(app, { itemId: paper!.id, sessions: 2, messagesPerSession: SWITCH_MESSAGES, citationsPerAnswer: 4 });
    await page.getByTestId('reader-nav-sessions').click();
    const switchMs: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const id = pair.conversationIds[i % 2]!;
      switchMs.push(await pressToFrame(page, { conversationId: id, questions: SWITCH_MESSAGES / 2 }, () => page.locator(`[data-testid="session-row"][data-conversation-id="${id}"]`).click()));
    }
    await expect(page.locator(`[data-testid="session-row"][data-conversation-id="${pair.conversationIds[(RUNS - 1) % 2]}"]`)).toHaveAttribute('aria-selected', 'true');

    // ---- The 세션 pane opened from the thumbnails: 200 sessions of long-outline.pdf (its 20 questions above and 180 seeded) ----
    await readerTab(page, outline!.id).click();
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '6');
    await seedSessions(app, { itemId: outline!.id, sessions: PANE_SESSIONS - RUNS, messagesPerSession: 2, citationsPerAnswer: 1 });
    const paneMs: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await page.getByTestId('reader-nav-thumbnails').click();
      await expect(page.getByTestId('reader-sessions')).toHaveCount(0);
      paneMs.push(await pressToFrame(page, { rows: PANE_SESSIONS }, () => page.getByTestId('reader-nav-sessions').click()));
    }
    await page.getByTestId('reader-nav-thumbnails').click();
    await readerTab(page, paper!.id).click();

    // ---- The fake agent's start → its initialize answer: the idle one closed, the composer's focus starts the next ----
    await tutorFakeScript(app, 'answer');
    const initialize: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await tutorFakeScript(app, 'answer');
      await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
      await forget(app, 'tutorInitialize');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await composer(page).focus();
      initialize.push(await newest(app, 'tutorInitialize'));
    }

    // ---- The fake agent's RSS: the process the last start left running ----
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(1);
    const env = (await tutorFakeLog(app)).filter((e) => e.t === 'env').at(-1) as { pid: number } | undefined;
    let rssKB: number | null = null;
    try {
      rssKB = env ? Number(execFileSync('ps', ['-o', 'rss=', '-p', String(env.pid)], { encoding: 'utf8' }).trim()) || null : null;
    } catch {
      rssKB = null; // the process ended meanwhile: reported as unknown
    }

    const p95 = (xs: number[]) => spread(xs).p95;
    const values = {
      sendToBubbleP95: p95(paperBubble),
      sendToBubbleLongOutlineP95: p95(outlineBubble),
      sendToFirstTextP95: p95(firstText),
      // The p95 taken in whole frames, then given back in ms (frames × 1000/60): a two-frame gap is 33.3, under the CI limit of 33.4.
      streamFrameP95: tenth(percentile(gaps.map(framesOf), 95) * FRAME_MS),
      streamLongTasks: longTasks.length,
      initializeP95: p95(initialize),
      askMainP95: p95(askMain),
      readPagesMainP95: p95(readPages),
      sessionSwitchP95: p95(switchMs),
      sessionsPaneP95: p95(paneMs),
    };
    const result = {
      budgetMs: BUDGET,
      values,
      sendToBubbleMs: spread(paperBubble),
      sendToBubbleLongOutlineMs: { ...spread(outlineBubble), outlineResolvedAtFirstSend: resolvedAtFirstSend, outlineEntries: outlineAfter?.flat.length ?? null },
      sendToFirstTextMs: spread(firstText),
      streamFrameMs: { ...spread(gaps), notices },
      streamFrames: { p95: percentile(gaps.map(framesOf), 95), max: Math.max(...gaps.map(framesOf)), counts: Object.fromEntries([...new Set(gaps.map(framesOf))].sort((a, b) => a - b).map((f) => [f, gaps.filter((g) => framesOf(g) === f).length])) },
      streamLongTasks: longTasks,
      endRedraw: { longestTaskMs: Math.max(...endRedraw.map((e) => e.longestTaskMs)), longestGapMs: Math.max(...endRedraw.map((e) => e.longestGapMs)), runs: endRedraw },
      longFrames: { count: longFrames.length, longest: summarizeLongFrames(longFrames, [], 0).slice(0, 5) },
      sendToFirstTextNewSessionMs: spread(newSessionFirstText),
      initializeMs: spread(initialize),
      askMainMs: spread(askMain),
      readPagesMainMs: spread(readPages),
      sessionSwitchMs: { ...spread(switchMs), sessions: 2, messages: SWITCH_MESSAGES, citesPerAnswer: 4 },
      sessionsPaneMs: { ...spread(paneMs), sessions: PANE_SESSIONS },
      fakeAgentRssMB: rssKB === null ? null : tenth(rssKB / 1024),
      overBudget: Object.entries(values).filter(([k, v]) => v > BUDGET[k as keyof typeof BUDGET]).map(([k]) => k),
      platform: `${process.platform}-${process.arch}`,
      ci: process.env['CI'] ?? null,
    };
    writeJson('tutor-perf.json', result, 'T1a tutor (fake agent): send → bubble (paper-100; long-outline, each a new session), send → first text, the frames and long tasks while an answer streams (first to last text notice) and the end redraw apart, the agent\'s start → initialize, tutor:ask and read_pdf_pages in main, the fake agent\'s RSS, a session row pressed → its conversation drawn, the 세션 pane opened on 200 sessions');
    console.log('[measure] tutor-perf', JSON.stringify({ values, endRedraw: { longestTaskMs: result.endRedraw.longestTaskMs, longestGapMs: result.endRedraw.longestGapMs }, newSessionFirstTextP95: result.sendToFirstTextNewSessionMs.p95, fakeAgentRssMB: result.fakeAgentRssMB, outlineResolvedAtFirstSend: resolvedAtFirstSend }));

    if (process.platform === 'linux' && process.env['CI']) {
      const limits: Limit[] = [
        { what: 'send → user bubble and 답하는 중… p95 (paper-100.pdf)', value: values.sendToBubbleP95, budget: BUDGET.sendToBubbleP95 },
        { what: 'send → user bubble and 답하는 중… p95 (long-outline.pdf, 300 entries)', value: values.sendToBubbleLongOutlineP95, budget: BUDGET.sendToBubbleLongOutlineP95 },
        { what: 'send → first answer text painted p95 (agent started ahead)', value: values.sendToFirstTextP95, budget: BUDGET.sendToFirstTextP95 },
        { what: 'frame gap p95 while an answer streams', value: values.streamFrameP95, budget: BUDGET.streamFrameP95 },
        { what: 'long tasks (over 50 ms) while an answer streams', value: values.streamLongTasks, budget: BUDGET.streamLongTasks, unit: 'tasks' },
        { what: 'fake agent start → initialize answer p95', value: values.initializeP95, budget: BUDGET.initializeP95 },
        { what: 'tutor:ask in main up to its rows p95', value: values.askMainP95, budget: BUDGET.askMainP95 },
        { what: 'read_pdf_pages of 5 pages × 4,000 characters in main p95', value: values.readPagesMainP95, budget: BUDGET.readPagesMainP95 },
        { what: 'session row pressed → its conversation drawn p95 (2 sessions × 100 messages, 4 cites an answer)', value: values.sessionSwitchP95, budget: BUDGET.sessionSwitchP95 },
        { what: '세션 pane opened → 200 session rows drawn p95', value: values.sessionsPaneP95, budget: BUDGET.sessionsPaneP95 },
      ];
      expect(limitFailures(limits)).toEqual([]);
    }
  } finally {
    await app.close();
  }
});

/** The shown video stands at `seconds` with its picture decoded (the element's own clock, no seek on its way). */
async function seekTo(page: Page, seconds: number): Promise<void> {
  const video = '[data-testid="tab-panel"][data-active="true"] [data-testid="video"]';
  await page.evaluate(([sel, s]) => void ((document.querySelector(sel as string) as HTMLVideoElement).currentTime = s as number), [video, seconds]);
  await expect.poll(async () => (await videoState(page))!.timeMs).toBe(seconds * 1000);
  await expect.poll(() => page.evaluate((sel) => { const v = document.querySelector(sel) as HTMLVideoElement; return !v.seeking && v.readyState >= 2; }, video)).toBe(true);
}

/** From the press of 지금 화면 붙이기 (its pointerdown's timeStamp) to the first frame whose chip holds a decoded thumbnail. */
async function pressToThumb(page: Page): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __thumb: Promise<number> };
    w.__thumb = new Promise<number>((resolve) => {
      addEventListener('pointerdown', (ev) => {
        const pressedAt = ev.timeStamp;
        const look = () => {
          const img = document.querySelector<HTMLImageElement>('[data-testid="passage-thumb"]');
          if (img !== null && img.complete && img.naturalWidth > 0) resolve(performance.now() - pressedAt);
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }, { capture: true, once: true });
    });
  });
  await page.getByTestId('attach-frame').click();
  return page.evaluate(() => (window as unknown as { __thumb: Promise<number> }).__thumb);
}

/** From the ↩ (its keydown's timeStamp) to the first frame with one more question whose bubble holds its decoded picture. */
async function sendToPicture(page: Page, text: string): Promise<number> {
  await composer(page).click();
  await page.keyboard.insertText(text);
  await expect(composer(page)).toHaveValue(text);
  await page.evaluate(() => {
    const w = window as unknown as { __picture: Promise<number> };
    const before = document.querySelectorAll('[data-testid="bubble-frame"]').length;
    w.__picture = new Promise<number>((resolve) => {
      let pressedAt = 0;
      addEventListener('keydown', (e) => void (e.key === 'Enter' && (pressedAt = e.timeStamp)), { capture: true, once: true });
      const look = () => {
        const all = document.querySelectorAll('[data-testid="bubble-frame"]');
        const img = all.length > before ? all[all.length - 1]!.querySelector('img') : null;
        if (pressedAt !== 0 && img !== null && img.complete && img.naturalWidth > 0) resolve(performance.now() - pressedAt);
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  });
  await page.keyboard.press('Enter');
  return page.evaluate(() => (window as unknown as { __picture: Promise<number> }).__picture);
}

test('the tutor beside a recording (M8b): read_transcript against the real database and the turn end\'s time check in main, 지금 화면 붙이기 → its thumbnail, a send with the frame → the bubble with its picture, tutor:ask with a frame', { tag: ['@perf', '@m8b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [lecture] = await importPaths(page, [LECTURE]);
    // One recording of 2,000 cues, one every 150 ms (60-character texts): the fake's minute round 30 s holds 400 of them (24,000 characters).
    const seeded = await seedCues(app, { videos: 1, cuesEach: 2000, everyMs: 150 });
    await openItem(page, 'lecture-60s');
    await videoReady(page);
    const attached = await page.evaluate((i) => window.learn.subtitles.attach(i), { itemId: lecture!.id, paths: [LECTURE_SRT] });
    expect(attached.ok).toBe(true);
    await consentAndChoose(page, 'fake');
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();

    // ---- read_transcript (a minute of the seeded recording from the stored cues) and the time check of its answer's two citations, in main ----
    const reader = timeReader({ timeMs: 30_000, durationMs: 300_000, trackId: null });
    const ask = async (text: string) => {
      const asked = await askViaApi(page, { itemId: seeded.itemIds[0]!, conversationId: null, text, reader });
      if ('busyWith' in asked) throw new Error('tutor.ask on the seeded recording waited for another answer');
      return turnEnded(page, asked.conversationId, asked.tutorMessageId);
    };
    // One question first, not counted: the statements and the code paths are warm after it.
    await ask('이 구간은 무엇을 다루나요?');
    const readTranscript: number[] = [];
    const timeCheck: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await forget(app, 'tutorReadTranscript');
      await forget(app, 'tutorCheck');
      const ended = await ask(`구간 ${i + 1}: 이 부분의 요점은 무엇인가요?`);
      // The chip's end is the last cue's (59,999: the cue at 59,850 ends just before the next would start).
      expect(ended.tools.filter((t) => t.tool === 'read_transcript').map((t) => [t.outcome, t.msFrom, Math.round((t.msTo ?? 0) / 1000)]), `run ${i + 1} read its minute`).toEqual([['ok', 0, 60]]);
      // Its two citations are the first two cues, 150 ms apart: one clock, so one source chip.
      expect(ended.sources.length, `run ${i + 1} cited the cues it read`).toBeGreaterThanOrEqual(1);
      readTranscript.push(await newest(app, 'tutorReadTranscript'));
      timeCheck.push(await newest(app, 'tutorCheck'));
    }

    // ---- 지금 화면 붙이기 and a send with the frame, on lecture-60s.mp4's own tab ----
    await readerTab(page, lecture!.id).click();
    await videoReady(page);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const thumb: number[] = [];
    const picture: number[] = [];
    const frameAsk: number[] = [];
    for (let i = 0; i < RUNS + 1; i++) {
      await seekTo(page, 1 + (i % 50));
      const ms = await pressToThumb(page);
      await forget(app, 'tutorAsk');
      const sent = await sendToPicture(page, `화면 ${i + 1}: 이 장면은 무엇인가요?`);
      await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });
      await expect(page.locator('[data-testid="passage-chip"][data-kind="frame"]')).toHaveCount(0);
      // The first is the warm-up: the capture path, the encoder and the bubble's address are cold in it.
      if (i === 0) continue;
      thumb.push(ms);
      picture.push(sent);
      frameAsk.push(await newest(app, 'tutorAsk'));
    }

    // The turn end's check at spec 16's load: 2,000 returned cues and 50 citations (the fake's turn returns 400 and cites 2, timed above in main).
    const specCues: CueSpan[] = Array.from({ length: 2000 }, (_, i) => ({ startMs: i * 1500, endMs: i * 1500 + 1200 }));
    const specText = Array.from({ length: 50 }, (_, i) => `[[t${Math.floor((i * 55) / 60)}:${String((i * 55) % 60).padStart(2, '0')}]]`).join(' ');
    const specCheck: number[] = [];
    for (let i = 0; i < RUNS + 1; i++) {
      const t0 = performance.now();
      const checked = checkCitations(specText, { pages: [], cues: new Map([['A', specCues]]) }, new Map([['A', { kind: 'time', durationMs: 3_000_000 }]]));
      if (i > 0) specCheck.push(performance.now() - t0);
      expect(checked.verified.length + checked.unverified.length).toBe(50);
    }

    const p95 = (xs: number[]) => spread(xs).p95;
    const values = { readTranscriptMainP95: p95(readTranscript), timeCheckP95: p95(specCheck), frameThumbP95: p95(thumb), frameSendP95: p95(picture), frameAskMainP95: p95(frameAsk) };
    writeJson('tutor-perf-time.json', {
      budgetMs: TUTOR_TIME_BUDGET_MS, values,
      readTranscriptMainMs: { ...spread(readTranscript), cues: 400, chars: 24_000, cuesInItem: 2000, everyMs: 150 },
      timeCheckMs: { ...spread(specCheck), cues: 2000, citations: 50, how: 'checkCitations itself, the function main runs at a turn end, at spec 16\'s load' },
      timeCheckMainFakeTurnMs: { ...spread(timeCheck), cues: 400, citations: 2, how: 'main\'s own mark (__learnLastMs.tutorCheck) on the fake agent\'s turn' },
      frameThumbMs: spread(thumb), frameSendMs: spread(picture), frameAskMainMs: spread(frameAsk),
      overBudget: Object.entries(values).filter(([k, v]) => v > TUTOR_TIME_BUDGET_MS[k as keyof typeof TUTOR_TIME_BUDGET_MS]).map(([k]) => k),
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'M8b spec 16: the tutor beside a recording — read_transcript (real database) and the time check in main, the frame button → thumbnail, send with a frame → bubble with its picture, tutor:ask with a frame');
    console.log('[measure] tutor-perf recording', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(tutorTimeLimits(values))).toEqual([]);
  } finally {
    await app.close();
  }
});

// ---- T1b spec 16 (tutor-perf-t1b.json): the lines of the basket, the regions, the paragraphs, the search and the sessions of several materials ----

const T1B_RUNS = 20;
const READER_BOOK = { pageIndex: 0, pageCount: 1000, outline: [], outlineComplete: true, outlineTotal: 0 };
const p95Of = (xs: number[]) => spread(xs).p95;
const A4 = { w: 595, h: 842 };

/**
 * A seeding hook that runs in main through the inspector can land inside a query the window is running; better-sqlite3 refuses it before it
 * writes anything ("busy executing a query"), and it is asked again, as the E2E helpers ask for what they read.
 */
async function seedBusy<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (e) {
      if (attempt >= 5 || !/busy executing a query/.test(String(e))) throw e;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** A point of page `n` given in the page's own space (points, y up), as a point of the window. */
async function pagePoint(page: Page, n: number, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox())!;
  return { x: box.x + (x * box.width) / A4.w, y: box.y + ((A4.h - y) * box.height) / A4.h };
}

/** Page `n` shown at its top, as the page field goes there. */
async function goToPage(page: Page, n: number): Promise<void> {
  const field = page.getByTestId('pdf-page-field');
  await field.fill(String(n));
  await field.press('Enter');
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-page', String(n));
  await expect(page.locator(`.pdfViewer .page[data-page-number="${n}"] canvas`)).toBeVisible();
}

test('the tutor\'s T1b lines in main: read_pdf_pages with paragraphs, search_materials over five materials, the turn end\'s check', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(900_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    // read_pdf_pages: 105 pages of 4,000 characters, 12 paragraphs on each, 5 new pages a question in one session (a warm-up and the 20 timed).
    const para = await seedBusy(() => seedBodyText(app, { docs: 1, pages: 105, chars: 4000, seed: 19, paragraphs: { perPage: 12 } }));
    // search_materials: a 1,000-page book and three papers of 12 pages (12 paragraphs a page), a recording of 2,000 cues; the fakes' v2 is done.
    const book = await seedBusy(() => seedBodyText(app, { docs: 1, pages: 1000, chars: 4000, seed: 43, paragraphs: { perPage: 12 } }));
    const papers = await seedBusy(() => seedBodyText(app, { docs: 3, pages: 12, chars: 4000, seed: 44, paragraphs: { perPage: 12 } }));
    const cues = await seedBusy(() => seedCues(app, { videos: 1, cuesEach: 2000, everyMs: 150 }));
    await consentAndChoose(page, 'fake');
    await tutorFakeScript(app, 'answer');

    const readPages: number[] = [];
    const checks: number[] = [];
    let conversationId: string | null = null;
    for (let i = 0; i < T1B_RUNS + 1; i++) {
      await forget(app, 'tutorReadPages');
      await forget(app, 'tutorCheck');
      const asked = await askViaApi(page, { itemId: para.itemIds[0]!, conversationId, text: `읽기 ${i + 1}`, reader: { pageIndex: i * 5, pageCount: 105, outline: [], outlineComplete: true, outlineTotal: 0 } });
      if ('busyWith' in asked) throw new Error('tutor.ask on the seeded item waited for another answer');
      conversationId = asked.conversationId;
      const ended = await turnEnded(page, asked.conversationId, asked.tutorMessageId);
      expect(ended.tools.filter((t) => t.tool === 'read_pdf_pages').map((t) => t.outcome), `run ${i + 1} read its pages`).toEqual(['ok']);
      const [rp, ck] = [await newest(app, 'tutorReadPages'), await newest(app, 'tutorCheck')];
      // The first is the warm-up: the statements and the code paths are cold in it.
      if (i > 0) {
        readPages.push(rp);
        checks.push(ck);
      }
    }

    await nextSearchScript(app, page);
    const search: number[] = [];
    let searchHits = 0;
    let searchConversation: string | null = null;
    for (let i = 0; i < T1B_RUNS + 1; i++) {
      await forget(app, 'tutorSearch');
      const asked = await askViaApi(page, {
        itemId: book.itemIds[0]!, conversationId: searchConversation, text: '현미경 단백질', ...(searchConversation === null ? { materials: [...papers.itemIds, cues.itemIds[0]!] } : {}), reader: READER_BOOK,
      });
      if ('busyWith' in asked) throw new Error('tutor.ask on the book waited for another answer');
      searchConversation = asked.conversationId;
      const ended = await turnEnded(page, asked.conversationId, asked.tutorMessageId);
      const found = ended.tools.filter((t) => t.tool === 'search_materials');
      expect(found.map((t) => t.outcome === 'limited' ? 'ok' : t.outcome), `run ${i + 1} searched once and the search was taken (limited: it found more places than it lists)`).toEqual(['ok']);
      searchHits = found[0]!.places ?? 0;
      const ms = await newest(app, 'tutorSearch');
      if (i > 0) search.push(ms);
    }
    expect(searchHits, 'the two words are found in the five materials, so a fast answer is not a fast empty one').toBeGreaterThan(0);

    const values = { readParagraphPagesMainP95: p95Of(readPages), searchMaterialsMainP95: p95Of(search), checkMainP95: p95Of(checks) };
    writeJson('tutor-perf-t1b-main.json', {
      budgetMs: T1B_TUTOR_BUDGET_MS, values,
      readParagraphPagesMs: { ...spread(readPages), pages: 5, chars: 4000, paragraphsPerPage: 12 },
      searchMaterialsMs: { ...spread(search), materials: 5, book: 1000, papers: 3, cues: 2000, places: searchHits },
      checkMs: { ...spread(checks), how: 'main\'s own mark (__learnLastMs.tutorCheck) on the fake agent\'s turn' },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: read_pdf_pages with paragraph marks, search_materials over five materials and the turn end\'s check, in main');
    console.log('[measure] tutor-perf t1b main', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bTutorLimits(values))).toEqual([]);
  } finally {
    await app.close();
  }
});

async function nextSearchScript(app: ElectronApplication, page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(async () => {
    await tutorFakeScript(app, 'search');
    return (await tutorProcesses(app)).count;
  }, { message: 'no fake left before "search"' }).toBe(0);
}

test('the basket of eight passages with four pictures: a region dropped → its thumbnail, ↩ → the user bubble, tutor:ask in main', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    await importPaths(page, [PARAGRAPHS]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '4');
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const chips = page.getByTestId('passage-chip');
    const regionChips = page.locator('[data-testid="passage-chip"][data-kind="region"]');
    const words = await page.evaluate(async () => {
      const text = await window.__learnPdf!.pageText(0);
      return [...text.matchAll(/[^\s]{4,}/g)].map((m) => ({ from: m.index!, to: m.index! + m[0].length }));
    });
    const spans = words.filter((w, i, all) => i === 0 || w.from >= all[i - 1]!.to).slice(0, 4);
    expect(spans, 'page 1 holds four words').toHaveLength(4);

    /** The basket of one question: four words of page 1, then the upper half of each page as a region; the thumbnails timed from the release. */
    const fillBasket = async (): Promise<number[]> => {
      await goToPage(page, 1);
      for (const [i, w] of spans.entries()) {
        await page.evaluate(async ([from, to]) => {
          (document.activeElement as HTMLElement | null)?.blur();
          await window.__learnPdf!.selectText(0, from!, to!);
        }, [w.from, w.to] as const);
        await expect(chips).toHaveCount(i + 1);
      }
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      const thumbs: number[] = [];
      for (let n = 1; n <= 4; n++) {
        await goToPage(page, n);
        await page.getByTestId('attach-region').click();
        await expect(page.getByTestId('region-bar')).toBeVisible();
        const a = await pagePoint(page, n, 20, 760);
        const b = await pagePoint(page, n, 575, 380);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
        await page.mouse.move(b.x, b.y, { steps: 3 });
        const before = await regionChips.count();
        await page.evaluate((count) => {
          const w = window as unknown as { __dropped: Promise<number> };
          w.__dropped = new Promise<number>((resolve, reject) => {
            setTimeout(() => reject(new Error('the region\'s thumbnail was not drawn within 20 s')), 20_000);
            addEventListener('pointerup', (ev) => {
              const releasedAt = ev.timeStamp;
              const look = () => {
                const all = document.querySelectorAll<HTMLElement>('[data-testid="passage-chip"][data-kind="region"]');
                const img = all.length > count ? all[all.length - 1]!.querySelector<HTMLImageElement>('[data-testid="passage-thumb"]') : null;
                if (img !== null && img.complete && img.naturalWidth > 0) resolve(performance.now() - releasedAt);
                else requestAnimationFrame(look);
              };
              requestAnimationFrame(look);
            }, { capture: true, once: true });
          });
        }, before);
        await page.mouse.up();
        thumbs.push(await page.evaluate(() => (window as unknown as { __dropped: Promise<number> }).__dropped));
        await expect(regionChips).toHaveCount(before + 1);
      }
      await expect(chips).toHaveCount(8);
      await expect(regionChips).toHaveCount(4);
      return thumbs;
    };

    /** ↩ with the question typed: from the key's timeStamp to the first frame with one more question holding its passages. */
    const send = async (text: string): Promise<number> => {
      await composer(page).click();
      await page.keyboard.insertText(text);
      await expect(composer(page)).toHaveValue(text);
      await page.evaluate(() => {
        const w = window as unknown as { __basketSend: Promise<number> };
        const before = document.querySelectorAll('[data-testid="tutor-question"]').length;
        w.__basketSend = new Promise<number>((resolve) => {
          let pressedAt = 0;
          addEventListener('keydown', (e) => void (e.key === 'Enter' && (pressedAt = e.timeStamp)), { capture: true, once: true });
          const look = () => {
            const all = document.querySelectorAll('[data-testid="tutor-question"]');
            if (pressedAt !== 0 && all.length > before && all[all.length - 1]!.querySelector('[data-testid="bubble-passage"]') !== null) resolve(performance.now() - pressedAt);
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
      });
      await forget(app, 'tutorAsk');
      await page.keyboard.press('Enter');
      const ms = await page.evaluate(() => (window as unknown as { __basketSend: Promise<number> }).__basketSend);
      await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });
      await expect(chips).toHaveCount(0);
      return ms;
    };

    // One question first, not counted: the region drawing, the encoder and the bubble's addresses are cold in it.
    await fillBasket();
    await send('여덟 개를 붙였습니다.');
    const thumb: number[] = [];
    const bubble: number[] = [];
    const askMain: number[] = [];
    for (let i = 0; i < T1B_RUNS; i++) {
      thumb.push(...(await fillBasket()));
      bubble.push(await send(`묶음 ${i + 1}: 여덟 개를 함께 설명해 주세요.`));
      askMain.push(await newest(app, 'tutorAsk'));
    }
    // What was sent was the whole basket: the last question carries eight passages, four of them pictures.
    const last = await page.evaluate(async () => {
      const list = await window.learn.library.list();
      const id = list.ok ? list.data.find((i) => i.title === 'paragraphs')!.id : '';
      const sessions = await window.learn.sessions.list({ itemId: id });
      if (!sessions.ok) throw new Error('sessions.list');
      const t = await window.learn.sessions.get({ conversationId: sessions.data[0]!.id });
      if (!t.ok) throw new Error('sessions.get');
      return t.data.messages.filter((m) => m.role === 'user').at(-1)!.passages.map((p) => p.kind);
    });
    expect(last.filter((k) => k === 'text')).toHaveLength(4);
    expect(last.filter((k) => k === 'region')).toHaveLength(4);

    const values = { askBasketMainP95: p95Of(askMain), sendBasketToBubbleP95: p95Of(bubble), regionToThumbP95: p95Of(thumb) };
    writeJson('tutor-perf-t1b-basket.json', {
      budgetMs: T1B_TUTOR_BUDGET_MS, values,
      askMainMs: { ...spread(askMain), passages: 8, pictures: 4 },
      sendToBubbleMs: { ...spread(bubble), passages: 8, pictures: 4 },
      regionToThumbMs: { ...spread(thumb), region: 'the upper part of an A4 page, 555 x 380 pt, to 1280 px', drops: thumb.length },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: a basket of eight passages with four pictures — a region dropped to its thumbnail, send to the user bubble, tutor:ask in main');
    console.log('[measure] tutor-perf t1b basket', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bTutorLimits(values))).toEqual([]);
  } finally {
    await app.close();
  }
});

test('a paragraph chip → its mark: in the tab it is in, and of another material → that tab in front', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(900_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [a, b] = await importPaths(page, [PARAGRAPHS, PAPER]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await tutorFakeScript(app, 'materials');
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '4');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // The session of A with B beside it, the way a person makes one: @, ↩, the first question.
    await typeInComposer(page, '@paper');
    await cursorTo(page, b!.id);
    await page.keyboard.press('Enter');
    await clearComposer(page);
    await askInComposer(page, '두 자료의 첫 문단을 읽어 주세요.');
    const chip = (key: 'A' | 'B') => page.locator(`[data-testid="tutor-answer"]:visible [data-testid="cite-chip"][data-cite="go"][data-key="${key}"][data-para]`).last();
    await expect(chip('A')).toHaveText(/2쪽\s¶1/);
    await expect(chip('B')).toHaveText(/2쪽\s¶1/);
    const marks = page.getByTestId('cite-para');
    const readyForNext = async () => {
      await expect(marks, 'the last mark has faded').toHaveCount(0, { timeout: 10_000 });
    };
    /** From the press (its pointerdown's timeStamp) to the first frame in which the tab in front shows a paragraph mark. */
    const pressToMark = async (key: 'A' | 'B'): Promise<number> => {
      await readyForNext();
      await page.evaluate(() => {
        const w = window as unknown as { __marked: Promise<number> };
        w.__marked = new Promise<number>((resolve) => {
          let pressedAt = 0;
          addEventListener('pointerdown', (ev) => void (pressedAt = ev.timeStamp), { capture: true, once: true });
          const look = () => {
            if (pressedAt !== 0 && document.querySelector('[data-testid="tab-panel"][data-active="true"] [data-testid="cite-para"]') !== null) resolve(performance.now() - pressedAt);
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
      });
      await chip(key).click();
      return page.evaluate(() => (window as unknown as { __marked: Promise<number> }).__marked);
    };
    const frontTab = (id: string) => expect(readerTab(page, id)).toHaveAttribute('aria-selected', 'true');

    // B's tab opens on its first press; the page of A is shown at its second page, drawn, before the timed ones.
    await pressToMark('B');
    await frontTab(b!.id);
    await pressToMark('A');
    await frontTab(a!.id);
    const same: number[] = [];
    const other: number[] = [];
    for (let i = 0; i < T1B_RUNS; i++) {
      same.push(await pressToMark('A'));
      await frontTab(a!.id);
      other.push(await pressToMark('B'));
      await frontTab(b!.id);
      other.push(await pressToMark('A'));
      await frontTab(a!.id);
    }
    await expect(marks.first()).toBeVisible();
    const values = { paragraphChipSameTabP95: p95Of(same), paragraphChipOtherTabP95: p95Of(other) };
    writeJson('tutor-perf-t1b-chips.json', {
      budgetMs: T1B_TUTOR_BUDGET_MS, values,
      sameTabMs: spread(same), otherTabMs: { ...spread(other), how: 'B\'s chip pressed in A\'s tab and A\'s chip pressed in B\'s, both tabs open' },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: a paragraph chip to its drawn mark in the tab it is in, and a chip of another material to that tab in front with its mark');
    console.log('[measure] tutor-perf t1b chips', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bTutorLimits(values))).toEqual([]);
  } finally {
    await app.close();
  }
});

test('the 세션 pane opened on 200 sessions of several materials', { tag: ['@perf', '@t1b'] }, async ({}, testInfo) => {
  test.setTimeout(600_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [home, second] = await importPaths(page, [PAPER, PARAGRAPHS]);
    const [lecture] = await importPaths(page, [LECTURE]);
    await seedSessions(app, { itemId: home!.id, sessions: PANE_SESSIONS, messagesPerSession: 2, citationsPerAnswer: 1, agent: 'claude', materials: [second!.id, lecture!.id] });
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '100');
    const paneMs: number[] = [];
    for (let i = 0; i < T1B_RUNS + 1; i++) {
      await page.getByTestId('reader-nav-thumbnails').click();
      await expect(page.getByTestId('reader-sessions')).toHaveCount(0);
      const ms = await pressToFrame(page, { rows: PANE_SESSIONS }, () => page.getByTestId('reader-nav-sessions').click());
      if (i > 0) paneMs.push(ms);
    }
    // The rows are the several-material kind (their count says so), so the line measures what it names.
    await expect(page.getByTestId('reader-sessions').getByTestId('session-row').first()).toHaveAttribute('data-icon', 'messages-square');
    const values = { sessionsPaneMultiP95: p95Of(paneMs) };
    writeJson('tutor-perf-t1b-sessions.json', {
      budgetMs: T1B_TUTOR_BUDGET_MS, values, sessionsPaneMs: { ...spread(paneMs), sessions: PANE_SESSIONS, materialsEach: 3 },
      platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'T1b spec 16: the 세션 pane opened on 200 sessions, each of three materials');
    console.log('[measure] tutor-perf t1b sessions', JSON.stringify(values));
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(t1bTutorLimits(values))).toEqual([]);
  } finally {
    await app.close();
  }
});

// ---- M9b spec 19: propose in main, and a note card's 노트로 저장 → its mark and its row ------------------------------------------------------------------

/** The store side of the page's E2E hook that the M9b line uses: the item loaded, its save, and a delete through the reader's own store. */
interface M9bAnnWin {
  __learnAnnotations: {
    state(itemId: string): { loaded: boolean; save: { state: string } };
    getState(): { act(itemId: string, ops: unknown[], o: { when: 'now'; undo: boolean }): void };
  };
}

/**
 * 노트로 저장 pressed on `save` (its pointerdown's timeStamp) to the first frame in which one note that was on neither side before has its mark in the PDF
 * and its row in the 필기 칸; the time and that note's id.
 */
async function pressToMarkAndRow(page: Page, save: ReturnType<Page['locator']>): Promise<{ ms: number; id: string }> {
  await page.evaluate(() => {
    const marks = () => new Set([...document.querySelectorAll<HTMLElement>('.pdfViewer [data-annot-id]')].map((el) => el.dataset['annotId']!));
    const rows = () => new Set([...document.querySelectorAll<HTMLElement>('[data-testid="notes-row"][data-id]')].map((el) => el.dataset['id']!));
    const [markedBefore, rowsBefore] = [marks(), rows()];
    const w = window as unknown as { __accepted: Promise<{ ms: number; id: string }> };
    w.__accepted = new Promise((resolve) => {
      let pressedAt = 0;
      addEventListener('pointerdown', (ev) => void (pressedAt = ev.timeStamp), { capture: true, once: true });
      const look = () => {
        const shown = pressedAt === 0 ? undefined : [...marks()].find((id) => !markedBefore.has(id) && !rowsBefore.has(id) && rows().has(id));
        if (shown !== undefined) resolve({ ms: performance.now() - pressedAt, id: shown });
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  });
  await save.click();
  return page.evaluate(() => (window as unknown as { __accepted: Promise<{ ms: number; id: string }> }).__accepted);
}

test('the M9b lines: propose in main over 20 turns of the fake agent\'s propose script, and 노트로 저장 on 20 note cards → the note\'s mark on its page and its row in the 필기 칸', { tag: ['@perf', '@m9b'] }, async ({}, testInfo) => {
  test.setTimeout(900_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    // Before any panel starts an agent ahead: the one agent of the test runs this script for every question.
    await tutorFakeScript(app, 'propose');
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    // paper-100.pdf, its paragraphs read: each turn asks on another page, so each note's place is that page's first paragraph (a page read once in a
    // session comes back without its paragraphs the second time) and each mark is a paragraph's, 14 pt before its first line.
    const [paper] = await importPaths(page, [PAPER]);
    const itemId = paper!.id;
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '100');
    await page.waitForFunction(() => (window as unknown as Partial<M9bAnnWin>).__learnAnnotations?.state !== undefined);
    await expect.poll(() => page.evaluate((id) => (window as unknown as M9bAnnWin).__learnAnnotations.state(id).loaded, itemId)).toBe(true);
    await setPdfZoom(page, 1);
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // The 필기 칸 beside the page: the accepted note's row stands there.
    await runMenuCommand(app, 'reader.showNotes');
    await expect(page.getByTestId('notes-pane')).toBeVisible();

    const answers = page.getByTestId('tutor-answer');
    const propose: number[] = [];
    const accept: number[] = [];
    for (let i = 0; i < T1B_RUNS + 1; i++) {
      // The page on screen is the one the fake reads (get_context's reader page): a page not read before in this session.
      await goToPage(page, 2 + i);
      await forget(app, 'tutorPropose');
      const before = await answers.count();
      await composer(page).click();
      await page.keyboard.insertText(`${2 + i}쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.`);
      await page.keyboard.press('Enter');
      const answer = answers.nth(before);
      await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });
      const ms = await newest(app, 'tutorPropose');
      const note = answer.locator('[data-testid="proposal-card"][data-ordinal="0"]');
      await expect(answer.getByTestId('proposal-card'), `turn ${i + 1}: a note and a check question, both taken`).toHaveCount(2);
      // Taken at a paragraph of the page it read, so its mark is a paragraph's (the verified place, not the page's corner).
      await expect(note.getByTestId('proposal-place')).toHaveText(new RegExp(`^${2 + i}쪽\\s¶\\d+$`));
      // 노트로 저장 → the mark on the page on screen and the row in the 필기 칸.
      const { ms: acceptMs, id } = await pressToMarkAndRow(page, note.getByTestId('proposal-save'));
      await expect(answer.locator('[data-testid="proposal-line"][data-ordinal="0"]')).toHaveAttribute('data-line', 'accepted');
      await expect(page.locator(`.pdfViewer .page[data-page-number="${2 + i}"] [data-annot-id="${id}"]`), `turn ${i + 1}: the mark stands on page ${2 + i}`).toHaveCount(1);
      // The first turn is the warm-up: the statements and the code paths are cold in it.
      if (i > 0) {
        propose.push(ms);
        accept.push(acceptMs);
      }
      // The note deleted through the reader's store, so the 필기 칸 holds no row when the next one is accepted (its list is virtualised: a row far down
      // its page groups is not drawn); the delete saved before the next turn.
      await page.evaluate(([item, note]) => (window as unknown as M9bAnnWin).__learnAnnotations.getState().act(item!, [{ kind: 'delete', id: note }], { when: 'now', undo: false }), [itemId, id] as const);
      await expect(page.locator(`[data-testid="notes-row"][data-id="${id}"]`)).toHaveCount(0);
      await expect(page.locator(`.pdfViewer [data-annot-id="${id}"]`)).toHaveCount(0);
      await expect.poll(() => page.evaluate((item) => (window as unknown as M9bAnnWin).__learnAnnotations.state(item).save.state, itemId)).toBe('saved');
    }
    const values = { proposeMainP95: p95Of(propose), acceptToMarkP95: p95Of(accept) };
    writeJson('tutor-perf-m9b.json', {
      budgetMs: M9B_BUDGET_MS, values, linuxCiFactor: 2,
      proposeMainMs: { ...spread(propose), runs: propose.map(tenth), how: 'main\'s own step time of the turn\'s last propose call (__learnLastMs.tutorPropose: the checks, the place verified against the turn\'s reads, the row written), one turn of the fake agent\'s propose script each' },
      acceptToMarkMs: { ...spread(accept), runs: accept.map(tenth), how: '노트로 저장 pressed (pointerdown) → the first frame with the new note\'s mark in the PDF and its row in the 필기 칸; paper-100.pdf, a paragraph note on the page on screen' },
      runs: T1B_RUNS, warmUp: 1, platform: `${process.platform}-${process.arch}`, ci: process.env['CI'] ?? null,
    }, 'M9b spec 19: propose in main (20 turns) and a note card\'s 노트로 저장 → its mark on its page and its row in the 필기 칸 (20 cards)');
    const limits = m9bLimits(values);
    const overBudget = limits.filter((l) => l.value > l.budget).map((l) => `${l.what}: ${l.value} ms over its budget ${l.budget} ms`);
    console.log('[measure] tutor-perf m9b', JSON.stringify(values), overBudget.length ? `over budget: ${overBudget.join('; ')}` : 'within budget');
    expect(errors).toEqual([]);
    if (process.platform === 'linux' && process.env['CI']) expect(limitFailures(limits)).toEqual([]);
  } finally {
    await app.close();
  }
});
