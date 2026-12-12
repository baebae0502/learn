// T1a Tasks 15–18: the tutor in the reader's right panel — the consent card, 나중에 and the off state, 동의 (spec 8.2, 8.6), then the agent
// chooser: Claude Code's row in its five states, 다시 찾기, the fake agent and its band (spec 4.3, 8.7), then the session: the empty one and
// the conversation — bubbles, tool chips, the answer's chips that go to their page, copy, the sent scope, 최신으로, 새 세션 (spec 7, 8.2, 8.3,
// 8.5) — and the composer: ↩ and ⇧↩, 중지 and esc, the agent button and its menu, drafts, the item still opening, the question that
// waits for another session's answer, F6 and ⌃⌘2 (spec 8.4, 8.7, 8.11). Nothing runs before consent. The conversation's own tests ask
// through window.learn.tutor.ask, the composer's call.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { expectNoSeriousA11y } from './a11y';
import type { LearnPdfProbe } from '../../apps/desktop/src/renderer/src/viewers/pdf/anchorProbe';
import type { PdfAnchor } from '../../packages/domain/src/anchors';
import type { TutorAskInput } from '../../packages/domain/src/tutor';
import {
  FIXTURES, assignTag, backFromReader, clickToCloseSheet, closeSheet, createCollection, createTag, distinctPdfs, dragSidebarTo, expectDisabledReason, expectNoteInsideSidebar, expectTooltipText, expectWindow, hoverLikeUser, importPaths, ipcCalls, launch, mainWindow, menuItemEnabled,
  menuSnapshot, openItem, quiet, readClipboard, readerTab, recordedPopups, renderCounts, rowByTitle, runMenuAccelerator, runMenuCommand, runPalette, seedSessions, setPdfZoom, specialRow, stubContextMenu,
  stubFolderPicker, stubFolderPicks, textExtraction, textIdle, trashItems, tutorFailAgents, tutorFakeLog, tutorFakeScript, tutorProcesses, watchRenders, windowReach, type MenuNode, type Session,
} from './helpers';
import { READER_100, askViaApi, consentAndChoose, installFakeAgents, nextFakeScript, promptText, turnEnded } from './tutor-helpers';

declare global {
  interface Window {
    /** The PDF reader's E2E probe (e2e=1 only): a selection's span anchor for a question's attached passage. */
    __learnPdf?: LearnPdfProbe;
    /** E2E only: whether the active reader holds a selection of its page. */
    __learnSelection?: { hasRange(): boolean };
  }
}

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const UNSET = { env: { LEARN_E2E_SETTINGS: '' } };

const dirs = (testInfo: { outputPath(...p: string[]): string }) => [testInfo.outputPath('library'), testInfo.outputPath('userdata')] as const;
const prefs = (page: Page) => page.evaluate(() => window.learn.prefs.get());
/** The calls that would start or probe an agent, or tell main a session is on screen. */
const tutorCalls = async (app: ElectronApplication) => Object.entries(await ipcCalls(app)).filter(([k]) => /^tutor:(agents|chooseAgent|view|warm|ask|stop|resend|reground)$/.test(k));

/** From nowhere, F6 until the focus is in the right pane: where F6 lands there is the test's. */
async function f6IntoPanel(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('F6');
    if (await page.evaluate(() => document.activeElement?.closest('[data-pane]')?.getAttribute('data-pane') === 'inspector')) break;
  }
}

async function openPaper(page: Page): Promise<void> {
  await importPaths(page, [PAPER]);
  await openItem(page, 'paper-100');
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
}

test('the card comes first and nothing runs before 동의; 나중에 turns the tutor off for this run; 동의 is recorded by main', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    const card = page.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    // What the card says: one company and one agent; the Learn-only line in its three sentences (S6, S8).
    await expect(card).toContainText('Anthropic');
    await expect(card).toContainText('Claude Code');
    await expect(card).not.toContainText('OpenAI');
    await expect(card).not.toContainText('Codex');
    await expect(card.getByRole('heading', { name: '튜터는 이 Mac의 에이전트로 답합니다' })).toBeVisible();
    const config = (await page.getByTestId('tutor-consent-config').innerText()).replace(/ /g, ' ');
    expect(config).toContain('Learn 전용 설정');
    expect(config).toContain('에이전트는 평소 설정과 따로, Learn 전용 설정 폴더를 씁니다.');
    expect(config).toContain('그래서 처음 한 번 따로 로그인해야 합니다.');
    expect(config).toContain('에이전트도 대화 기록을 이 폴더에 남깁니다.');
    await expect(card.getByRole('button', { name: '나중에' })).toBeVisible();
    await expect(card.getByRole('button', { name: '동의' })).toBeVisible();
    await expectNoSeriousA11y(page, 'tutor consent card');
    // The card, with a positive control that the counters count (the consent itself is counted below): no agent, no probe, no view.
    expect((await tutorProcesses(app)).count).toBe(0);
    expect(await tutorCalls(app)).toEqual([]);
    expect((await prefs(page)) as { ok: true; data: { tutor: { consent: unknown } } }).toMatchObject({ ok: true, data: { tutor: { consent: null } } });

    // 나중에: the off state; 튜터 켜기… brings the card back; and 나중에 again.
    await card.getByRole('button', { name: '나중에' }).click();
    const off = page.getByTestId('tutor-off');
    await expect(off).toBeVisible();
    await expect(off).toContainText('튜터가 꺼져 있습니다');
    await expect(card).toHaveCount(0);
    await expectNoSeriousA11y(page, 'tutor off');
    await off.getByRole('button', { name: '튜터 켜기…' }).click();
    await expect(card).toBeVisible();
    await expect(off).toHaveCount(0);
    await card.getByRole('button', { name: '나중에' }).click();
    await expect(off).toBeVisible();
    expect((await tutorProcesses(app)).count).toBe(0);
    expect(await tutorCalls(app)).toEqual([]);

    // 동의: main writes it (the page cannot), and the card goes with prefsChanged.
    await off.getByRole('button', { name: '튜터 켜기…' }).click();
    await card.getByRole('button', { name: '동의' }).click();
    await expect.poll(async () => ((await prefs(page)) as { ok: true; data: { tutor: { consent: { version: number } | null } } }).data.tutor.consent?.version).toBe(1);
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'chooser');
    await expect(card).toHaveCount(0);
    await expect(off).toHaveCount(0);
    // The consent card's own call, then the chooser's one read of the agents that this run has: no agent was started, and none was chosen.
    expect((await ipcCalls(app))['tutor:consent']).toBe(1);
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await expect.poll(async () => (await ipcCalls(app))['tutor:agents']).toBe(1);
    expect((await tutorCalls(app)).map(([k]) => k)).toEqual(['tutor:agents']);
    expect((await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

test('the focus follows every state change of the panel, with the keyboard: 나중에 → 튜터 켜기… → 동의 → the chooser', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    const card = page.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    // Into the panel by F6 and Tab to the card's buttons: the keyboard's way, no .focus().
    await f6IntoPanel(page);
    await expect(page.getByRole('tab', { name: '튜터' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: '나중에' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-off')).toBeVisible();
    await expect(page.getByRole('button', { name: '튜터 켜기…' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: '동의' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => ((await prefs(page)) as { data: { tutor: { consent: { version: number } | null } } }).data.tutor.consent?.version).toBe(1);
    await expect(card).toHaveCount(0);
    // The focus goes into the chooser: with no Claude Code here (an empty search folder) the only usable radio is the fake's.
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await expect(page.getByRole('radio', { name: /가짜 에이전트/ })).toBeFocused();
    expect((await ipcCalls(app))['tutor:consent']).toBe(1);
  } finally {
    await app.close();
  }
});

test('동의 has its tooltip, and a click and ↩ together send one consent', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    const agree = page.getByTestId('tutor-consent-agree');
    await expect(agree).toBeVisible();
    await hoverLikeUser(page, 'tutor-consent-agree');
    await expectTooltipText(page, '동의 — 카드에 포커스가 있으면 ↩', 'tutor-consent-agree');
    await agree.dblclick();
    await expect.poll(async () => ((await prefs(page)) as { data: { tutor: { consent: unknown } } }).data.tutor.consent).not.toBeNull();
    expect((await ipcCalls(app))['tutor:consent']).toBe(1);
  } finally {
    await app.close();
  }
});

test('↩ with the card itself in focus agrees; a button keeps its own ↩', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    const card = page.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    // On 나중에, ↩ presses 나중에 (not 동의).
    await card.getByRole('button', { name: '나중에' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-off')).toBeVisible();
    expect(((await prefs(page)) as { data: { tutor: { consent: unknown } } }).data.tutor.consent).toBeNull();
    await page.getByRole('button', { name: '튜터 켜기…' }).click();
    // On the card itself (a click on its text puts the focus there), ↩ is 동의.
    await expect(card).toBeVisible();
    await card.focus();
    await expect(card).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => ((await prefs(page)) as { data: { tutor: { consent: { version: number } | null } } }).data.tutor.consent?.version).toBe(1);
  } finally {
    await app.close();
  }
});

test('the card is in the panel, not a sheet: the reader keeps its toolbar and the panel keeps its head', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    const card = (await page.getByTestId('tutor-consent').boundingBox())!;
    const panel = (await page.getByTestId('inspector-panel').boundingBox())!;
    const head = (await page.getByTestId('inspector-head').boundingBox())!;
    expect(Math.round(head.height)).toBe(44);
    expect(card.x).toBeGreaterThanOrEqual(panel.x);
    expect(card.x + card.width).toBeLessThanOrEqual(panel.x + panel.width);
    expect(card.y).toBeGreaterThanOrEqual(head.y + head.height);
    await expect(page.getByTestId('reader-toolbar')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await app.close();
  }
});

const SHOTS_M9B = process.env['LEARN_M9B_T12_SHOTS'];
/** The consent card for the design check (M9b mockup ② state=2), light and dark at the window's size; never a check. */
async function consentShot(page: Page, name: string): Promise<void> {
  if (SHOTS_M9B === undefined) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page.waitForTimeout(400); // the page's last repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(SHOTS_M9B, `${name}-${theme}.png`) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

test('the consent card\'s 에이전트의 도구 says the tutor proposes and the user saves (spec 13.9, M9b): its words, its binds; a profile that agreed before sees no card again (the version is 1)', async ({}, testInfo) => {
  const themed = SHOTS_M9B === undefined ? {} : { colorScheme: null };
  let { app, page } = await launch(...dirs(testInfo), { ...UNSET, ...themed });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    await openPaper(page);
    const card = page.getByTestId('tutor-consent');
    await expect(card).toBeVisible();
    const tools = page.getByTestId('tutor-consent-tools');
    await expect(tools.locator('.f-title')).toHaveText('에이전트의 도구');
    const text = (await tools.locator('.f-text').textContent()) ?? '';
    expect(nb(text)).toBe('파일·셸·웹 도구를 끄고, Learn이 허락한 이 세션의 자료만 읽게 합니다. 노트와 확인 문제는 제안만 하고, 저장은 사용자가 고릅니다.');
    // The binds a narrow column must not split.
    expect(text).toContain('이 세션의');
    expect(text).toContain('확인 문제는');
    expect(Math.round((await page.getByTestId('inspector-panel').boundingBox())!.width)).toBe(380);
    await consentShot(page, 'consent-w380');
    await card.getByRole('button', { name: '동의' }).click();
    await expect.poll(async () => ((await prefs(page)) as { data: { tutor: { consent: { version: number } | null } } }).data.tutor.consent?.version).toBe(1);
  } finally {
    await app.close();
  }
  // The same profile again: the consent of version 1 stands, so the card does not (the chooser comes).
  ({ app, page } = await launch(...dirs(testInfo), UNSET));
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    await expect(page.getByTestId('item-row').or(page.getByTestId('pdf-viewer')).first()).toBeVisible();
    if ((await page.getByTestId('pdf-viewer').count()) === 0) await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'chooser');
    await expect(page.getByTestId('tutor-consent')).toHaveCount(0);
    expect((await ipcCalls(app))['tutor:consent'] ?? 0).toBe(0);
  } finally {
    await app.close();
  }
  if (SHOTS_M9B === undefined) return;
  // The card at the tutor's narrowest, 320 (a new profile, the panel's width stored at 320), for the design check.
  ({ app, page } = await launch(testInfo.outputPath('library-320'), testInfo.outputPath('userdata-320'), { env: { LEARN_E2E_SETTINGS: JSON.stringify({ 'layout.panes': { 'inspector.tutor': 320 } }) }, ...themed }));
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    await openPaper(page);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    expect(Math.round((await page.getByTestId('inspector-panel').boundingBox())!.width)).toBe(320);
    await consentShot(page, 'consent-w320');
  } finally {
    await app.close();
  }
});

// ---- The agent chooser (Task 16) ----

type Layout = Parameters<typeof installFakeAgents>[1];
const READY: Layout = { cli: '2.1.318', adapter: '0.103.0' };
const ADAPTER_CMD = 'npm install -g @agentclientprotocol/claude-agent-acp@0.103.0';
const INSTALL_CMD = 'npm install -g @anthropic-ai/claude-code @agentclientprotocol/claude-agent-acp@0.103.0';
const nb = (s: string) => s.replace(/ /g, ' ');

/** A reader with the consent given, the chooser on screen, and Claude Code installed as `layout` says (null: nothing — an empty search folder). */
async function atChooser(testInfo: { outputPath(...p: string[]): string }, layout: Layout | null, opts: { width?: number; failFirst?: boolean; themes?: boolean } = {}): Promise<Session & { reinstall(l: Layout): void }> {
  const dir = testInfo.outputPath('npm');
  const env: Record<string, string> = layout === null ? {} : { LEARN_AGENT_SEARCH_PATH: installFakeAgents(dir, layout) };
  const s = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', ...env }, ...(opts.themes ? { colorScheme: null } : {}) });
  await (await mainWindow(s.app)).evaluate((w, width) => w.setContentSize(width, w.getContentSize()[1]!), opts.width ?? 1440);
  await openPaper(s.page);
  if (opts.failFirst) await tutorFailAgents(s.app, 1);
  await s.page.getByTestId('tutor-consent-agree').click();
  await expect(s.page.getByTestId('tutor-chooser')).toBeVisible();
  return Object.assign(s, {
    /** The install changes under a running Learn: the same folder, rewritten. */
    reinstall(l: Layout) {
      fs.rmSync(dir, { recursive: true, force: true });
      installFakeAgents(dir, l);
    },
  });
}
const claudeRow = (page: Page) => page.getByTestId('agent-row').and(page.locator('[data-agent="claude"]'));
const flagOf = (page: Page) => claudeRow(page).getByTestId('agent-flag');

/**
 * From now on, the glyphs the button at `selector` draws, each change in order (a MutationObserver sees one that lasts less than a poll,
 * so a loaded run cannot miss the 1.5 s of a copy's ✓).
 */
async function recordGlyphs(page: Page, selector: string): Promise<() => Promise<string[]>> {
  const key = `__glyphs_${selector.replace(/\W+/g, '_')}`;
  await page.evaluate(([sel, key]) => {
    const seen: string[] = [];
    (window as unknown as Record<string, string[]>)[key] = seen;
    const look = () => {
      const svg = document.querySelector(`${sel} svg`);
      const glyph = svg ? [...svg.classList].find((c) => /^lucide-(?!icon$)/.test(c)) : undefined;
      if (glyph !== undefined && seen.at(-1) !== glyph) seen.push(glyph);
    };
    look();
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
  }, [selector, key] as const);
  return () => page.evaluate((key) => (window as unknown as Record<string, string[]>)[key]!, key);
}

/** Screens for the design critique, written only when LEARN_T16_SHOTS names a folder; never a check. */
const T16_SHOTS = process.env['LEARN_T16_SHOTS'];

test('P-55: at 344 the chooser\'s 연결 도구 is one piece in the flag (and shot for the critique)', async ({}, testInfo) => {
  const { app, page } = await atChooser(testInfo, { cli: '2.1.318', adapter: null }, { width: 1024, themes: T16_SHOTS !== undefined });
  try {
    // The slot is 344; the panel inside it is a pixel short of it.
    expect(await page.getByTestId('tutor-panel').evaluate((el) => Math.ceil(el.getBoundingClientRect().width))).toBeGreaterThanOrEqual(343);
    expect(await page.getByTestId('tutor-panel').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(344);
    expect(await flagOf(page).textContent()).toBe('연결\u00a0도구 필요');
    // It does not break inside the term.
    expect(await flagOf(page).evaluate((el) => el.getClientRects().length)).toBe(1);
    if (T16_SHOTS !== undefined) {
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
        await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
        await page.mouse.move(2, 2);
        await page.screenshot({ path: path.join(T16_SHOTS, `chooser-w344-${theme}.png`) });
      }
    }
  } finally {
    await app.close();
  }
});

test('Claude Code\'s row in its five states: what to run in a terminal, copied as shown, and 다시 확인 and 다시 찾기 to see the change', async ({}, testInfo) => {
  const s = await atChooser(testInfo, { cli: '2.1.318', adapter: null });
  const { app, page } = s;
  try {
    // One real agent, no Codex; the fake sits in its own group (a positive control for counting rows).
    await expect(page.getByTestId('agent-row')).toHaveCount(2);
    await expect(page.getByTestId('agent-dev-group').getByTestId('agent-row')).toHaveCount(1);
    await expect(page.getByTestId('tutor-chooser')).not.toContainText('Codex');
    await expect(page.getByRole('heading', { name: '에이전트 고르기' })).toBeVisible();
    expect(nb(await page.getByTestId('tutor-chooser-lead').innerText())).toBe('튜터는 이 Mac에 설치된 Claude Code로 답합니다. 로그인은 Claude Code에서 합니다.');

    // 연결 도구 필요: the install of the connection tool, and the size it downloads.
    await expect(flagOf(page)).toHaveText('연결 도구 필요');
    await expect(claudeRow(page).getByTestId('agent-description')).toHaveText(/설치할 때 약 350 MB를 내려받습니다\.$/);
    await expect(claudeRow(page).getByTestId('agent-copy-text')).toHaveText(ADAPTER_CMD);
    const glyphs = await recordGlyphs(page, '[data-testid="agent-row"][data-agent="claude"] [data-testid="agent-copy"]');
    await claudeRow(page).getByTestId('agent-copy').click();
    await expect.poll(() => readClipboard(app)).toBe(ADAPTER_CMD); // the copy lands a moment after the click
    await expectTooltipText(page, '복사했습니다', 'agent-copy');
    // The glyph says it too, as 답 복사's does: ✓ while the tooltip says it, then the copy glyph again.
    await expect.poll(glyphs).toEqual(['lucide-copy', 'lucide-check', 'lucide-copy']);
    await expect(claudeRow(page).getByRole('radio')).toBeDisabled();
    await expect(page.getByTestId('agent-start')).toHaveAttribute('aria-disabled', 'true');
    await expectNoSeriousA11y(page, 'tutor chooser, connection tool needed');

    // The install is fixed in a terminal; 다시 확인 reads that row again: 준비됨.
    s.reinstall(READY);
    await claudeRow(page).getByTestId('agent-recheck').click();
    await expect(flagOf(page)).toHaveText('준비됨');
    await expect(claudeRow(page).getByTestId('agent-recheck')).toHaveCount(0);
    await expect(claudeRow(page).getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('agent-start')).toHaveText('Claude Code로 시작');
    await expectNoSeriousA11y(page, 'tutor chooser, ready');

    // 지원하지 않는 버전: no command to run, the versions that are needed; 다시 찾기 finds the change.
    s.reinstall({ cli: '2.1.300', adapter: '0.103.0' });
    await page.getByTestId('agent-research').click();
    await expect(flagOf(page)).toHaveText('지원하지 않는 버전');
    expect(nb(await claudeRow(page).getByTestId('agent-description').innerText())).toBe('Claude Code 2.1.318 이상과 연결 도구 0.103.0 이상이 필요합니다. 업데이트한 뒤 다시 확인하세요.');
    await expect(claudeRow(page).getByTestId('agent-copy')).toHaveCount(0);
    await expect(claudeRow(page).getByTestId('agent-recheck')).toBeVisible();
    await expectNoSeriousA11y(page, 'tutor chooser, an old version');

    // 로그인 필요: the Learn-only login command (a terminal's, with Learn's own settings folder).
    s.reinstall({ ...READY, script: 'login' });
    await claudeRow(page).getByTestId('agent-recheck').click();
    await expect(flagOf(page)).toHaveText('로그인 필요');
    const login = nb(await claudeRow(page).getByTestId('agent-copy-text').innerText());
    expect(login).toMatch(/^CLAUDE_CONFIG_DIR="[^"]+" claude auth login$/);
    await claudeRow(page).getByTestId('agent-copy').click();
    await expect.poll(async () => nb(await readClipboard(app))).toBe(login);
    expect(await readClipboard(app)).not.toContain(' ');
    await expectNoSeriousA11y(page, 'tutor chooser, login needed');

    // 설치 안 됨: the one-line install of both, and no 다시 확인 (다시 찾기 is what finds an install).
    s.reinstall({ cli: null, adapter: null });
    await page.getByTestId('agent-research').click();
    await expect(flagOf(page)).toHaveText('설치 안 됨');
    await expect(claudeRow(page).getByTestId('agent-copy-text')).toHaveText(INSTALL_CMD);
    await claudeRow(page).getByTestId('agent-copy').click();
    await expect.poll(() => readClipboard(app)).toBe(INSTALL_CMD);
    await expect(claudeRow(page).getByTestId('agent-recheck')).toHaveCount(0);
    expect(await page.getByTestId('agent-start').getAttribute('aria-disabled')).toBe('true');
    await expectNoSeriousA11y(page, 'tutor chooser, not installed');
    expect((await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

/** The chooser and its command fit the panel: no sideways scroll, the command's lines inside its box, and clear of its copy button. */
async function expectCommandFits(page: Page, what: string): Promise<void> {
  const chooser = page.getByTestId('tutor-chooser');
  expect(await chooser.evaluate((e) => e.scrollWidth <= e.clientWidth), `${what}: the chooser scrolls sideways`).toBe(true);
  const code = claudeRow(page).getByTestId('agent-copy-text');
  expect(await code.evaluate((e) => e.scrollWidth <= e.clientWidth), `${what}: the command runs out of its box`).toBe(true);
  const box = (await code.boundingBox())!;
  const button = (await claudeRow(page).getByTestId('agent-copy').boundingBox())!;
  expect(box.x + box.width, `${what}: the command overlaps its copy button`).toBeLessThanOrEqual(button.x + 0.5);
  for (const w of await code.locator('.cmd-part').all()) {
    const b = (await w.boundingBox())!;
    expect(b.x + b.width, `${what}: a part is outside the box`).toBeLessThanOrEqual(box.x + box.width + 0.5);
  }
}

for (const [name, width, tutor] of [['380', 1440, 380], ['320', 1000, 320]] as const) {
  test(`at a tutor width of ${name} a command breaks between arguments and after a "/", and the chooser never scrolls sideways`, async ({}, testInfo) => {
    const s = await atChooser(testInfo, { cli: '2.1.318', adapter: null }, { width });
    const { page } = s;
    try {
      // A screen too narrow for the sidebar, this tutor width and the reader's 440 (the 1024 px macOS runner) folds the sidebar: the
      // tutor then has its width.
      if ((await page.evaluate(() => innerWidth)) < 240 + tutor + 440) {
        await runMenuCommand(s.app, 'view.toggleSidebar');
        await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
      }
      await expect.poll(() => page.getByTestId('inspector-panel').evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(tutor);
      await expect(flagOf(page)).toHaveText('연결 도구 필요');
      await expectCommandFits(page, 'adapter');
      // More than one line: the command wrapped at its spaces, not only at its "/".
      const code = claudeRow(page).getByTestId('agent-copy-text');
      expect((await code.boundingBox())!.height).toBeGreaterThan(30);
      const lineTops = await code.locator('.cmd-part').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
      expect(lineTops).toBeGreaterThanOrEqual(2);
      await expectNoSeriousA11y(page, `tutor chooser at ${name}`);
      // The login command is as long as this test's folder names (a part wider than the line breaks at the box's edge); then the install of both.
      s.reinstall({ ...READY, script: 'login' });
      await page.getByTestId('agent-research').click();
      await expect(flagOf(page)).toHaveText('로그인 필요');
      await expectCommandFits(page, 'login');
      expect(nb(await code.innerText()).replace(/\n/g, ' ')).toMatch(/^CLAUDE_CONFIG_DIR="[^"]+" claude auth login$/);
      s.reinstall({ cli: null, adapter: null });
      await page.getByTestId('agent-research').click();
      await expect(flagOf(page)).toHaveText('설치 안 됨');
      await expectCommandFits(page, 'missing');
      expect(nb(await code.innerText())).toBe(INSTALL_CMD);
      // What the button copies is the command, whatever the screen did to it.
      await claudeRow(page).getByTestId('agent-copy').click();
      await expect.poll(() => readClipboard(s.app)).toBe(INSTALL_CMD);
    } finally {
      await s.app.close();
    }
  });
}

test('a search that takes longer than 300 ms says so, and 다시 찾기 keeps the rows it has, disabled, until the new list is in', async ({}, testInfo) => {
  // The connection tool that never says its login state: the check waits its 3 s for the notice.
  const { app, page } = await atChooser(testInfo, { ...READY, script: 'login-silent' });
  try {
    // The first read is that slow too: no rows yet, a line that says what is going on, the controls where they will be, disabled.
    const searching = page.getByTestId('agent-searching');
    await expect(searching).toHaveText('에이전트를 찾는 중…');
    await expect(page.getByTestId('agent-research')).toBeDisabled();
    await expect(page.getByTestId('agent-start')).toHaveText('시작');
    await expect(page.getByTestId('agent-start')).toHaveAttribute('aria-disabled', 'true');
    await expectNoSeriousA11y(page, 'tutor chooser, searching');
    await expect(searching).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('agent-row').first()).toBeVisible();
    await expect(page.getByTestId('agent-research')).toBeEnabled();

    // Again: the list stays under the line, disabled.
    const before = await page.getByTestId('agent-row').count();
    await page.getByTestId('agent-research').click();
    await expect(searching).toBeVisible();
    await expect(page.getByTestId('agent-row')).toHaveCount(before);
    await expect(page.getByTestId('tutor-chooser').getByRole('radio').first()).toBeDisabled();
    await expect(page.getByTestId('agent-research')).toBeDisabled();
    await expect(searching).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('agent-row')).toHaveCount(before);
    await expect(page.getByTestId('agent-research')).toBeEnabled();
  } finally {
    await app.close();
  }
});

test('the fake agent: its own group and badge in a test build, chosen and started, and the band says what it is; 시작 puts the focus in the composer', async ({}, testInfo) => {
  const { app, page } = await atChooser(testInfo, READY);
  try {
    const dev = page.getByTestId('agent-dev-group');
    await expect(dev).toContainText('개발·데모 빌드에서만 보입니다');
    await expect(dev.getByTestId('agent-flag')).toHaveText('개발용');
    await expect(dev.getByTestId('agent-description')).toHaveText('정해 둔 답과 인용을 돌려줍니다.');
    await expect(dev.getByRole('radio', { name: /가짜 에이전트/ })).toBeEnabled();
    await expect(page.getByTestId('tutor-fake-band')).toHaveCount(0);
    // Claude Code is chosen first (it is ready); the fake is another click.
    await expect(page.getByTestId('agent-start')).toHaveText('Claude Code로 시작');
    await dev.getByTestId('agent-row').click(); // the row selects (its label covers it; the input itself is hidden)
    await expect(page.getByTestId('agent-start')).toHaveText('가짜 에이전트로 시작');
    await expectNoSeriousA11y(page, 'tutor chooser, the fake chosen');
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('tutor-chooser')).toHaveCount(0);
    const band = page.getByTestId('tutor-fake-band');
    await expect(band).toHaveText('가짜 에이전트 · 정해 둔 답을 돌려줍니다(개발·데모 빌드)');
    // Under the head, above what the panel shows.
    const head = (await page.getByTestId('inspector-head').boundingBox())!;
    expect((await band.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
    expect(((await prefs(page)) as { data: { tutor: { agent: string } } }).data.tutor.agent).toBe('fake');
    await expectNoSeriousA11y(page, 'tutor with the fake band');

    // 에이전트 고르기… from the palette: back to the chooser (the band stays: the fake is still the agent), the fake checked; Claude Code starts and the band goes.
    await runPalette(page, app, '에이전트', 'tutor.chooseAgent');
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await expect(band).toBeVisible();
    await expect(dev.getByRole('radio', { name: /가짜 에이전트/ })).toBeChecked();
    // While the chooser shows, no agent runs: the fake's process from the first 시작 closed with the session out of sight, and nothing in
    // the chooser starts one before 시작.
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
    await claudeRow(page).click();
    await expect(page.getByTestId('agent-start')).toHaveText('Claude Code로 시작');
    expect((await tutorProcesses(app)).count).toBe(0);
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'ready');
    await expect(band).toHaveCount(0);
    expect(((await prefs(page)) as { data: { tutor: { agent: string } } }).data.tutor.agent).toBe('claude');
    // 시작 was pressed in the chooser: the composer takes the focus, and that focus starts the agent ahead of a question — one process,
    // never two (the fake's, started the same way after the first 시작, closed when the chooser showed again).
    await expect(composerInput(page)).toBeFocused();
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(1);
    expect((await tutorProcesses(app)).max).toBe(1);
  } finally {
    await app.close();
  }
});

test('↩ on the chosen radio starts it and the composer takes the focus, and ↩ on 다시 찾기 searches and starts nothing', async ({}, testInfo) => {
  const { app, page } = await atChooser(testInfo, READY);
  try {
    await expect(claudeRow(page).getByRole('radio')).toBeFocused();
    await page.getByTestId('agent-research').focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ipcCalls(app))['tutor:agents']).toBe(2);
    expect((await ipcCalls(app))['tutor:chooseAgent'] ?? 0).toBe(0);
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'chooser');
    await claudeRow(page).getByRole('radio').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'ready');
    expect(((await prefs(page)) as { data: { tutor: { agent: string } } }).data.tutor.agent).toBe('claude');
    // The keyboard is where it was: in the composer that took the chooser's place.
    await expect(composerInput(page)).toBeFocused();
  } finally {
    await app.close();
  }
});

test('the whole row selects it, its padding included, and its own buttons keep their clicks', async ({}, testInfo) => {
  const s = await atChooser(testInfo, READY);
  const { app, page } = s;
  try {
    const dev = page.getByTestId('agent-dev-group').getByTestId('agent-row');
    await dev.click({ position: { x: 4, y: 4 } }); // the row's corner: padding
    await expect(page.getByTestId('agent-dev-group').getByRole('radio')).toBeChecked();
    await claudeRow(page).click({ position: { x: 4, y: 4 } });
    await expect(claudeRow(page).getByRole('radio')).toBeChecked();
    // A button inside the row keeps its click: 다시 확인 on a row that needs the login checks that row again and selects nothing.
    s.reinstall({ ...READY, script: 'login' });
    await page.getByTestId('agent-research').click();
    await expect(flagOf(page)).toHaveText('로그인 필요');
    await dev.click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId('agent-dev-group').getByRole('radio')).toBeChecked();
    const before = (await ipcCalls(app))['tutor:agents'] ?? 0;
    await claudeRow(page).getByTestId('agent-recheck').click();
    await expect.poll(async () => (await ipcCalls(app))['tutor:agents']).toBe(before + 1);
    await expect(flagOf(page)).toHaveText('로그인 필요');
    await expect(page.getByTestId('agent-dev-group').getByRole('radio')).toBeChecked();
    await expect(claudeRow(page).getByRole('radio')).not.toBeChecked();
  } finally {
    await app.close();
  }
});

test('the disabled 시작 says why: nothing ready, searching, a read that failed', async ({}, testInfo) => {
  const s = await atChooser(testInfo, { cli: null, adapter: null }, { failFirst: true });
  const { app, page } = s;
  try {
    // The first read failed: one line where the rows would be, and the reason says it (the focus is on 다시 찾기).
    await expect(page.getByTestId('agent-failed')).toHaveText('에이전트를 확인하지 못했습니다. 다시 찾기를 누르세요.');
    await expect(page.getByTestId('agent-row')).toHaveCount(0);
    await expect(page.getByTestId('agent-research')).toBeEnabled();
    await expect(page.getByTestId('agent-research')).toBeFocused();
    await hoverLikeUser(page, 'agent-start');
    await expectTooltipText(page, '에이전트를 확인하지 못했습니다', 'agent-start');
    await expectNoSeriousA11y(page, 'tutor chooser, a failed read');
    // Shown again, it reads again: 정보 and back.
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('tutor-chooser')).toHaveCount(0);
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(page.getByTestId('agent-row')).toHaveCount(2);
    await expect(page.getByTestId('agent-failed')).toHaveCount(0);
    // Nothing ready: the reason that points at the row's guidance.
    await expect(flagOf(page)).toHaveText('설치 안 됨');
    await page.mouse.move(0, 0);
    await hoverLikeUser(page, 'agent-start');
    await expectTooltipText(page, 'Claude Code가 준비되지 않았습니다 — 안내를 따른 뒤 다시 확인하세요', 'agent-start');
    // A press that fails keeps the rows, and says so above them.
    await tutorFailAgents(app, 1);
    await page.getByTestId('agent-research').click();
    await expect(page.getByTestId('agent-failed')).toBeVisible();
    await expect(page.getByTestId('agent-research')).toHaveAttribute('aria-describedby', 'agent-failed-note');
    await expect(page.getByTestId('agent-row')).toHaveCount(2);
    await expect(page.getByTestId('agent-research')).toBeEnabled();
    await page.getByTestId('agent-research').click();
    await expect(page.getByTestId('agent-failed')).toHaveCount(0);
    await expect(page.getByTestId('agent-research')).not.toHaveAttribute('aria-describedby', /./);
  } finally {
    await app.close();
  }
});

test('while a search runs the list is dimmed once and every control in it is off; the focus comes back to 다시 찾기; 시작 says it is searching', async ({}, testInfo) => {
  const s = await atChooser(testInfo, { cli: '2.1.318', adapter: null });
  const { app, page } = s;
  try {
    await expect(claudeRow(page).getByTestId('agent-copy')).toBeEnabled();
    s.reinstall({ ...READY, script: 'login-silent' });
    await page.getByTestId('agent-research').click();
    await expect(page.getByTestId('agent-searching')).toBeVisible();
    await expect(claudeRow(page).getByTestId('agent-copy')).toBeDisabled();
    await expect(claudeRow(page).getByTestId('agent-recheck')).toBeDisabled();
    // One dimming for the whole list, its labels included.
    const opacity = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).opacity);
    expect(await opacity('.agent-groups')).toBe('0.45');
    expect(await opacity('.agent-groups .agent-row')).toBe('1');
    await page.mouse.move(0, 0);
    await hoverLikeUser(page, 'agent-start');
    await expectTooltipText(page, '에이전트를 찾는 중입니다', 'agent-start');
    await expect(page.getByTestId('agent-searching')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('agent-research')).toBeFocused();
  } finally {
    await app.close();
  }
});

test('the chooser shown by a switch of tabs takes no focus', async ({}, testInfo) => {
  const { app, page } = await atChooser(testInfo, READY);
  try {
    const sample = path.join(FIXTURES, 'sample.pdf');
    await backFromReader(page);
    await importPaths(page, [sample]);
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await page.getByTestId('pdf-viewer').click({ position: { x: 20, y: 20 } });
    await page.locator('[data-testid="tab"]', { hasText: 'paper-100' }).click(); // a switch of tabs: the panel of the other tab
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('[data-testid="tutor-chooser"]')?.contains(document.activeElement) ?? true)).toBe(false);
  } finally {
    await app.close();
  }
});

test('a folded panel asks main nothing: no detection until the chooser can be seen', async ({}, testInfo) => {
  let s = await atChooser(testInfo, READY);
  try {
    await runMenuCommand(s.app, 'view.toggleInspector');
    await expect(s.page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    // The layout is saved 300 ms after it changes: the fold is stored before the window goes.
    await expect.poll(() => s.page.evaluate(async () => {
      const r = await window.learn.settings.get({ key: 'layout.panes' });
      return r.ok ? ((r.data as Record<string, number> | null)?.['inspectorCollapsed'] ?? null) : null;
    })).toBe(1);
  } finally {
    await s.app.close();
  }
  // Relaunch: consent recorded, no agent chosen, the panel still folded.
  const dir = testInfo.outputPath('npm');
  const again = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: path.join(dir, 'bin') } });
  try {
    await (await mainWindow(again.app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    // The reader tab comes back by itself, or the library shows: either way the paper ends up open.
    await expect(again.page.getByTestId('item-row').or(again.page.getByTestId('pdf-viewer')).first()).toBeVisible();
    if ((await again.page.getByTestId('pdf-viewer').count()) === 0) await openItem(again.page, 'paper-100');
    await expect(again.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(again.page.getByTestId('shell')).toHaveAttribute('data-inspector', 'hidden');
    // A negative check, so a fixed wait: the time a detection would take to be asked for — the shown panel's read goes within a
    // frame of its showing — had the folded one asked. The positive control after it shows the same path reading once shown.
    await again.page.waitForTimeout(1500);
    expect((await ipcCalls(again.app))['tutor:agents'] ?? 0).toBe(0);
    expect((await tutorProcesses(again.app)).count).toBe(0);
    // Positive control: shown, it reads once.
    await runMenuCommand(again.app, 'view.toggleInspector');
    await expect(again.page.getByTestId('tutor-chooser')).toBeVisible();
    await expect.poll(async () => (await ipcCalls(again.app))['tutor:agents']).toBe(1);
  } finally {
    await again.app.close();
  }
});

test('a turn that fails on the login reads the agents again: the chooser then shows 로그인 필요 with its command (I3)', async ({}, testInfo) => {
  const s = await atChooser(testInfo, READY);
  const { app, page } = s;
  try {
    const itemId = await page.evaluate(async () => {
      const r = await window.learn.library.list();
      return r.ok ? r.data[0]!.id : '';
    });
    await expect(flagOf(page)).toHaveText('준비됨');
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-panel')).toHaveAttribute('data-state', 'ready');
    await runPalette(page, app, '에이전트', 'tutor.chooseAgent');
    await expect(flagOf(page)).toHaveText('준비됨');
    // The login lapses while Learn runs: the next question fails on it.
    // The panel shows 정보 when the turn fails: nothing of the chooser is mounted to hear it.
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('tutor-chooser')).toHaveCount(0);
    s.reinstall({ ...READY, script: 'login' });
    const a = await askViaApi(page, { itemId, conversationId: null, text: '이 자료는 무엇을 다루나요?', reader: READER_100 });
    if ('busyWith' in a) throw new Error('the question waited for another answer');
    // (A question that fails before any answer leaves no session behind, so the chooser's own row is what shows it.)
    await runPalette(page, app, '에이전트', 'tutor.chooseAgent');
    await expect(flagOf(page)).toHaveText('로그인 필요');
    await expect(claudeRow(page).getByTestId('agent-copy-text')).toContainText('claude auth login');
    // No agent is left: the panel shows no session, and whatever ran has exited.
    expect(await page.evaluate(() => window.learn.tutor.view({ view: null }))).toMatchObject({ ok: true });
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});

// ---- The session and the conversation (Task 17) ----

/** paper-100.pdf on page 41 as the composer would send it: the answer script reads pages 41–42 and cites them. */
const READER_41: TutorAskInput['reader'] = { ...READER_100, pageIndex: 40 };
const EMPTY_TEXT = '이 자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙고, @로 다른 자료를 더할 수 있습니다. 답에는 근거가 된 쪽과 문단이 함께 표시됩니다.';

/** paper-100.pdf with its body text read, open; the consent given and the fake agent chosen: the tutor shows its new empty session. */
async function atSession(testInfo: { outputPath(...p: string[]): string }, size: { width?: number; height?: number } = {}): Promise<Session & { itemId: string }> {
  const s = await launch(...dirs(testInfo), UNSET);
  await (await mainWindow(s.app)).evaluate((w, [width, height]) => w.setContentSize(width, height ?? w.getContentSize()[1]!), [size.width ?? 1440, size.height ?? null] as const);
  const [paper] = await importPaths(s.page, [PAPER]);
  await textExtraction(s.app, 'now');
  await textIdle(s.app);
  await openItem(s.page, 'paper-100');
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await consentAndChoose(s.page, 'fake');
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  return Object.assign(s, { itemId: paper!.id });
}

/** A question as the composer sends it; the answer it started. */
async function ask(page: Page, input: TutorAskInput): Promise<{ conversationId: string; tutorMessageId: string }> {
  const asked = await askViaApi(page, input);
  if ('busyWith' in asked) throw new Error('the question waited for another answer');
  return asked;
}

/** From now on, every state an answer's cite chip is drawn in, as "answer status:chip state:page" (a MutationObserver sees states that last less than a frame). */
async function recordCites(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __cites: string[] }).__cites = seen;
    const look = () => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="tutor-answer"] [data-testid="cite-chip"]')) {
        const v = `${el.closest('[data-testid="tutor-answer"]')!.getAttribute('data-status')}:${el.dataset['cite']}:${el.dataset['page']}`;
        if (!seen.includes(v)) seen.push(v);
      }
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { __cites: string[] }).__cites);
}

/**
 * `target` brought into view in the tutor's column, once the column has handled that scroll (its scroll event has run). The browser
 * runs a scroll's event at the next frame, and the session's name row comes or goes there, moving the column by its height; a pointer
 * aimed right after a scroll — Playwright aims at the layout just after its own — can land where the target was before that event.
 */
async function inViewSettled(target: ReturnType<Page['locator']>): Promise<void> {
  await target.evaluate(
    (el) =>
      new Promise<void>((done) => {
        const log = el.closest<HTMLElement>('[data-testid="tutor-log"]');
        const before = log?.scrollTop;
        el.scrollIntoView({ block: 'nearest' });
        if (!log || log.scrollTop === before) return done();
        log.addEventListener('scroll', () => done(), { once: true });
      }),
  );
}

/** The pointer over this element as a person brings it there, for a hover tooltip (hoverLikeUser, for a locator). */
async function hoverOver(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  const [x, y] = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
  await page.mouse.move(x, y);
  await inViewSettled(target);
  await target.hover();
}

const fromBottom = (page: Page) => page.getByTestId('tutor-log').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test('a conversation: the empty session, then a question\'s tool chips and its answer, chips that go to their page, copy, the sent scope and its list, a reload, 새 세션', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page, itemId } = s;
  try {
    // A new empty session: the item's title over what to do; 새 세션 is off and says why. The fake's band is over it.
    const empty = page.getByTestId('tutor-empty');
    await expect(empty.locator('.pe-title')).toHaveText('paper-100');
    expect(nb(await empty.locator('.pe-text').innerText())).toBe(EMPTY_TEXT);
    const newSession = page.getByTestId('tutor-new-session');
    await expect(newSession).toHaveAttribute('aria-disabled', 'true');
    await hoverLikeUser(page, 'tutor-new-session');
    await expectTooltipText(page, /^새.세션\s*지금 세션이 비어 있습니다$/, 'tutor-new-session');
    await expect(page.getByTestId('tutor-fake-band')).toBeVisible();
    await expectNoSeriousA11y(page, 'tutor empty session');

    const seen = await recordCites(page);
    const asked = await ask(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: READER_41 });
    // The tab's tutor shows the session its question made: the question on the right, the tools over the answer.
    await expect(page.getByTestId('tutor-question').locator('.bubble')).toHaveText('이 장은 무엇을 다루나요?');
    const answer = page.getByTestId('tutor-answer');
    await expect(answer.getByTestId('tool-chip')).toHaveText(['위치 확인', '목차 확인', '41–42쪽 읽음']);
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    await expect(answer).toHaveAttribute('data-status', 'complete');
    const chips = answer.getByTestId('cite-chip');
    // The fake cites the first paragraph of the page it read with marks, so the first chip says "41쪽 ¶1" (the P-4 form); the second page came whole.
    await expect(chips).toHaveText(['41쪽 ¶1', '42쪽']);
    // While the answer came, a page this turn had read was a chip at once (never 확인 중) — the first by its paragraph waits for the end, as a
    // read's chip does not say whether it carried the marks — and every one was a chip at the end.
    expect(await seen()).toEqual(expect.arrayContaining(['streaming:checking:41', 'streaming:go:42', 'complete:go:41', 'complete:go:42']));
    expect((await seen()).filter((v) => !v.includes(':go:'))).toEqual(['streaming:checking:41']);
    await expect(page.getByTestId('tutor-said')).toHaveText('답을 받았습니다');
    await expect(page.getByTestId('tutor-session-head')).toHaveText(/^오늘 (오전|오후) \d{1,2}:\d{2}$/);
    await expect(newSession).not.toHaveAttribute('aria-disabled');
    // The log is one Tab stop, not a live region.
    const log = page.getByTestId('tutor-log');
    await expect(log).toHaveAttribute('role', 'log');
    await expect(log).toHaveAccessibleName('대화');
    await expect(log).toHaveAttribute('aria-live', 'off');
    await expect(log).toHaveAttribute('tabindex', '0');
    await expect(chips.first()).toHaveRole('link');
    // Named by its words (label in name), "41쪽 문단 1로 이동" its description and tooltip.
    await expect(chips.first()).toHaveAccessibleName('41쪽 ¶1');
    await expect(chips.first()).toHaveAccessibleDescription('41쪽 문단 1로 이동');
    await hoverOver(page, chips.first());
    await expectTooltipText(page, '41쪽 문단 1로 이동', 'cite-chip');
    // The fake's band stays over the conversation, under the head.
    const band = (await page.getByTestId('tutor-fake-band').boundingBox())!;
    expect((await log.boundingBox())!.y).toBeGreaterThanOrEqual(band.y + band.height - 1);
    await expectNoSeriousA11y(page, 'tutor conversation');

    // A chip goes to its page (a jump: back returns) and outlines that page for a moment; the reader's place is in the anchor's revision.
    const field = page.getByTestId('pdf-page-field');
    await expect(field).toHaveValue('1');
    await chips.nth(1).click();
    await expect(field).toHaveValue('42');
    await expect(page.locator('.pdfViewer .page[data-page-number="42"]')).toHaveClass(/\bcite-page\b/);
    // The pressed chip is the current one (a 1 px ring), the other is not.
    await expect(chips.nth(1)).toHaveClass(/\bis-current\b/);
    expect(await chips.nth(1).evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/inset/);
    await expect(chips.nth(0)).not.toHaveClass(/\bis-current\b/);
    await expect(page.locator('.pdfViewer .page.cite-page')).toHaveCount(0, { timeout: 5000 }); // 1.5 s, then it goes
    await expect(chips.nth(1)).toHaveClass(/\bis-current\b/); // the reader still shows its page
    const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), asked.conversationId);
    if (!thread.ok) throw new Error(`sessions.get: ${thread.code}`);
    const source = thread.data.messages.find((m) => m.id === asked.tutorMessageId)!.sources.find((c) => c.pageIndex === 41)!;
    expect(source.anchorId).not.toBeNull();
    await expect
      .poll(async () => {
        const r = await page.evaluate((id) => window.learn.reader.getPosition({ itemId: id }), itemId);
        return r.ok && r.data !== null && r.data.locator.kind === 'pdf' ? [r.data.revisionId, r.data.locator.pageIndex] : null;
      })
      .toEqual([source.revisionId, 41]);
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field).toHaveValue('1');
    await expect(answer.locator('.cite.is-current')).toHaveCount(0); // the reader left its page
    // Another press: that chip is current; a scroll of the reader away from its page ends it.
    await chips.nth(0).click();
    await expect(field).toHaveValue('41');
    await expect(chips.nth(0)).toHaveClass(/\bis-current\b/);
    await page.getByTestId('pdf-scroll').evaluate((el) => void (el.scrollTop += 3 * el.clientHeight));
    await expect(field).not.toHaveValue('41');
    await expect(answer.locator('.cite.is-current')).toHaveCount(0);
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field).toHaveValue('1');

    // 답 복사: the answer's text with its cites as "(41쪽 ¶1)" (the first page came with its paragraphs, so it is cited by its first), "(42쪽)"; the tooltip says it is copied, and the glyph is ✓ meanwhile.
    const glyphs = await recordGlyphs(page, '[data-testid="tutor-answer"] [data-testid="tutor-copy"]');
    await answer.getByTestId('tutor-copy').click();
    await expect.poll(() => readClipboard(app)).toContain('(42쪽)');
    const copied = await readClipboard(app);
    expect(copied).toContain('(41쪽 ¶1)');
    expect(copied).not.toContain('[[p');
    await expectTooltipText(page, '복사했습니다', 'tutor-copy');
    await expect.poll(glyphs).toEqual(['lucide-copy', 'lucide-check', 'lucide-copy']);

    // The sent-scope line under the question, and its list.
    const scope = page.getByTestId('tutor-question').getByTestId('sent-scope');
    await expect(scope).toHaveAccessibleName(/^자료\s1$/);
    await expect(scope).toHaveAccessibleDescription('읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다');
    await expect(scope).toHaveAttribute('aria-expanded', 'false');
    await scope.click();
    await expect(scope).toHaveAttribute('aria-expanded', 'true');
    const list = page.getByTestId('sent-scope-list');
    await expect(list.locator('dt')).toHaveText(['보낸 것', '읽게 열어 둔 것', '읽은 쪽', '에이전트']);
    await expect(list.locator('dd')).toHaveText(['질문', 'paper-100', '41–42쪽', '가짜 에이전트']);
    await expect(list.locator('dd').last().locator('.lucide-flask-conical')).toHaveCount(1);
    // At the question's right end, as wide as what it says: its right edge is the column's, and it is narrower than the column.
    const column = (await page.locator('.tutor-log-content').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
    }));
    const box = (await list.boundingBox())!;
    expect(Math.abs(box.x + box.width - column.right)).toBeLessThanOrEqual(1);
    expect(box.width).toBeLessThan(column.right - column.left - 40);
    await expectNoSeriousA11y(page, 'tutor conversation, the sent-scope list open');

    // A reload of the window shows the same session, its chips drawn from what was stored.
    await page.reload();
    await expect(page.getByTestId('app-ready')).toBeAttached();
    const again = page.getByTestId('tutor-answer').getByTestId('cite-chip');
    await expect(again).toHaveText(['41쪽 ¶1', '42쪽']);
    await expect.poll(() => again.evaluateAll((els) => els.map((e) => e.getAttribute('data-cite')))).toEqual(['go', 'go']);

    // 새 세션: the tab's tutor is on a new empty session; at most the one agent process of the run is left.
    await page.getByTestId('tutor-new-session').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(page.getByTestId('tutor-new-session')).toHaveAttribute('aria-disabled', 'true');
    expect((await tutorProcesses(app)).count).toBeLessThanOrEqual(1);
  } finally {
    await app.close();
  }
  // A new run is a new empty session (J44): the session the tab showed is in the list, not on screen.
  const next = await launch(...dirs(testInfo), UNSET);
  try {
    await expect(next.page.getByTestId('item-row').or(next.page.getByTestId('pdf-viewer')).first()).toBeVisible();
    if ((await next.page.getByTestId('pdf-viewer').count()) === 0) await openItem(next.page, 'paper-100');
    await expect(next.page.getByTestId('tutor-empty')).toBeVisible();
    await expect(next.page.getByTestId('tutor-answer')).toHaveCount(0);
  } finally {
    await next.app.close();
  }
});

/**
 * The text of page `pageNumber` (pdf.js getTextContent, which a paragraph chip maps its paragraph with) waits for releasePageText, as a
 * worker slowed by other work gives it. The page proxies share one prototype: its method is wrapped for that page only.
 */
async function holdPageText(page: Page, pageNumber: number): Promise<void> {
  await page.evaluate(async (n) => {
    type PageProxy = { pageNumber: number; getTextContent(...a: unknown[]): Promise<unknown> };
    type Doc = { getPage(n: number): Promise<PageProxy> };
    const w = window as unknown as { __learnReader: { getState(): { handle: { document(): Doc } } }; heldText: () => number; releaseText: () => Promise<void> };
    const proto = Object.getPrototypeOf(await w.__learnReader.getState().handle.document().getPage(n)) as PageProxy;
    const original = proto.getTextContent;
    const held: Promise<unknown>[] = [];
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    proto.getTextContent = function (this: PageProxy, ...a: unknown[]) {
      if (this.pageNumber !== n) return original.apply(this, a);
      const text = gate.then(() => original.apply(this, a));
      held.push(text);
      return text;
    };
    w.heldText = () => held.length;
    w.releaseText = async () => {
      proto.getTextContent = original;
      open();
      await Promise.allSettled(held);
    };
  }, pageNumber);
}

/** Lets the held text through once a paragraph has asked for it; resolves when it has reached the page and the stage is quiet after. */
async function releasePageText(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as { heldText: () => number }).heldText()), { message: 'the paragraph asked for its page\'s text' }).toBeGreaterThan(0);
  await page.evaluate(() => (window as unknown as { releaseText: () => Promise<void> }).releaseText());
  await quiet(page);
}

test('a paragraph chip whose page text comes late: back before it comes keeps the reader back, unmarked — the late mark does not take it to the paragraph; let through on the chip\'s page, it marks the paragraph', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    const asked = await ask(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const chip = page.getByTestId('tutor-answer').getByTestId('cite-chip').first();
    await expect(chip).toHaveText('41쪽 ¶1');
    const field = page.getByTestId('pdf-page-field');
    const stage = page.getByTestId('pdf-scroll');
    const marks = page.getByTestId('cite-para');
    // Page 41 drawn with its text layer, so the late text finds it at once (as in CI 47986700431, where the mark did land).
    const layer41 = page.locator('.pdfViewer .page[data-page-number="41"] .textLayer .endOfContent');
    await expect(field).toHaveValue('1');

    // The positive control: held, then let through with the reader still on the chip's page — the paragraph is marked.
    await holdPageText(page, 41);
    await chip.click();
    await expect(field).toHaveValue('41');
    await expect(layer41).toBeAttached();
    await expect(marks).toHaveCount(0);
    await releasePageText(page);
    await expect(marks.first()).toBeVisible();
    await expect(field).toHaveValue('41');
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field).toHaveValue('1');
    await expect(marks).toHaveCount(0, { timeout: 8_000 }); // its 3 s are over

    // Back while the text is held: the reader stays on page 1 and nothing is marked once it comes.
    await holdPageText(page, 41);
    await chip.click();
    await expect(field).toHaveValue('41');
    await expect(layer41).toBeAttached();
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field).toHaveValue('1');
    const top = await stage.evaluate((el) => el.scrollTop);
    await releasePageText(page);
    await expect(field).toHaveValue('1');
    expect(await stage.evaluate((el) => el.scrollTop)).toBe(top);
    await expect(marks).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('a paragraph chip whose page text comes late: a scroll of the reader\'s own off the page keeps the reader there, the paragraph marked where it is; a window resized meanwhile keeps the page, and the mark still brings the paragraph into view', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    const asked = await ask(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const chip = page.getByTestId('tutor-answer').getByTestId('cite-chip').first();
    await expect(chip).toHaveText('41쪽 ¶1');
    const field = page.getByTestId('pdf-page-field');
    const stage = page.getByTestId('pdf-scroll');
    const stageTop = () => stage.evaluate((el) => el.scrollTop);
    const marks = page.getByTestId('cite-para');
    const layer41 = page.locator('.pdfViewer .page[data-page-number="41"] .textLayer .endOfContent');
    await expect(field).toHaveValue('1');

    // The positive control: the window resized while the text is held. The stage is fitted again, so its scroll offset moves, and the page
    // stays 41: let through, the mark still scrolls to the paragraph and marks it in view.
    await holdPageText(page, 41);
    await chip.click();
    await expect(field).toHaveValue('41');
    await expect(layer41).toBeAttached();
    const landed = await stageTop();
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1280, w.getContentSize()[1]!));
    await expect.poll(stageTop, { message: 'the refit moved the stage' }).not.toBe(landed);
    await quiet(page);
    await expect(field).toHaveValue('41');
    const fitted = await stageTop();
    await releasePageText(page);
    await expect(marks.first()).toBeAttached();
    expect(await stageTop(), 'the mark scrolled to its paragraph').not.toBe(fitted);
    const shown = (await stage.boundingBox())!;
    const mark = (await marks.first().boundingBox())!;
    expect(mark.y >= shown.y && mark.y + mark.height <= shown.y + shown.height, 'the paragraph is in view').toBe(true);
    await expect(field).toHaveValue('41');
    await runMenuCommand(app, 'nav.historyBack');
    await expect(field).toHaveValue('1');
    await expect(marks).toHaveCount(0, { timeout: 8_000 }); // its 3 s are over

    // A scroll of the reader's own off the page while the text is held (CI 48017954783): let through, the reader stays where it scrolled to
    // and the paragraph is marked on page 41, out of view.
    await holdPageText(page, 41);
    await chip.click();
    await expect(field).toHaveValue('41');
    await expect(layer41).toBeAttached();
    await stage.evaluate((el) => void (el.scrollTop += 3 * el.clientHeight));
    await expect(field).not.toHaveValue('41');
    const away = await field.inputValue();
    const top = await stageTop();
    await releasePageText(page);
    await expect(field).toHaveValue(away);
    expect(await stageTop()).toBe(top);
    await expect(page.locator('.pdfViewer .page[data-page-number="41"] [data-testid="cite-para"]').first()).toBeAttached();
  } finally {
    await app.close();
  }
});

test('a cite of a page the answer did not read: 확인 중 while it comes, 출처 없음 once it ended, its reason in the tooltip, and copied as (출처 없음)', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'unverified');
    const seen = await recordCites(page);
    const asked = await ask(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', 'complete');
    // Read 41–42 (41 by its first paragraph); it also pointed at 43 (not read), 999 (past the last page) and a paragraph of 41 the page does not have.
    const chips = answer.getByTestId('cite-chip');
    await expect(chips).toHaveText(['41쪽 ¶1', '42쪽', '출처 없음', '출처 없음', '출처 없음']);
    expect(await chips.evaluateAll((els) => els.map((e) => `${e.getAttribute('data-cite')}:${e.getAttribute('data-page')}`))).toEqual(['go:41', 'go:42', 'none:43', 'none:999', 'none:41']);
    // A chip with its glyph keeps the paragraph's 20 px lines: from one chip's line to the next chip's, whole lines of 20 ± 1 px each.
    const tops = (await chips.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))).sort((a, b) => a - b);
    let steps = 0;
    for (let k = 1; k < tops.length; k += 1) {
      const d = tops[k]! - tops[k - 1]!;
      if (d < 1) continue; // the same line
      const lines = Math.round(d / 20);
      expect(lines, `chip ${k} is on a later line`).toBeGreaterThanOrEqual(1);
      expect(Math.abs(d - lines * 20), `chip ${k}: ${d} px over ${lines} line(s)`).toBeLessThanOrEqual(lines);
      steps += 1;
    }
    expect(steps).toBeGreaterThan(0);
    const states = await seen();
    expect(states).toEqual(expect.arrayContaining(['streaming:go:42', 'streaming:checking:43', 'streaming:checking:999', 'complete:none:43', 'complete:none:999', 'complete:none:41']));
    expect(states.filter((v) => v.startsWith('streaming:') && v.includes(':none:'))).toEqual([]); // no warning while it came (J41)
    // Not a link to anywhere: in the Tab order, its reason in the tooltip, a press goes nowhere.
    const unread = chips.nth(2);
    await expect(unread).toHaveAttribute('tabindex', '0');
    await expect(unread).toHaveAttribute('aria-disabled', 'true');
    await expect(unread.locator('.lucide-circle-help')).toHaveCount(1);
    // The composer under the log leaves it shorter than the answer: its start is scrolled out. Brought back first, so the hover is not
    // the one that scrolls it in (that scroll shows and hides the session's name row above the log, moving the chip under the pointer).
    await page.getByTestId('tutor-log').evaluate((el) => void (el.scrollTop = 0));
    await expect(page.getByTestId('tutor-sticky')).toBeHidden();
    await hoverOver(page, unread);
    await expectTooltipText(page, '확인되지 않은 인용 · 튜터가 43쪽을 가리켰지만 이번 답에서 그 쪽을 읽지 않았습니다', 'cite-chip');
    await page.mouse.move(5, 5);
    await hoverOver(page, chips.nth(3));
    await expectTooltipText(page, '확인되지 않은 인용 · 999쪽은 이 자료에 없습니다', 'cite-chip');
    await unread.click({ force: true }); // aria-disabled: a click that a person can make, and that goes nowhere
    await expect(page.getByTestId('pdf-page-field')).toHaveValue('1');
    await answer.getByTestId('tutor-copy').click();
    await expect.poll(() => readClipboard(app)).toContain('(출처 없음)');
    expect(await readClipboard(app)).toContain('(41쪽 ¶1)');
    await expectNoSeriousA11y(page, 'tutor answer with unverified cites');
  } finally {
    await app.close();
  }
});

test('an answer in Markdown is drawn as its blocks: the line before its page read apart, a numbered list with chips in its items and a code block under one, bold, inline code, a quote, a nested list; a tag stays text', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'markdown');
    const asked = await ask(page, { itemId, conversationId: null, text: '정리해 주세요.', reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const body = page.getByTestId('tutor-answer-text');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    // What the agent wrote before it read its pages is a paragraph of its own, apart from the answer after the read.
    await expect(body.locator(':scope > p').first()).toHaveText('먼저 쪽을 읽겠습니다.');
    // The heading is a bold paragraph; the paragraph's bold stays bold.
    await expect(body.locator(':scope > p').nth(1).locator('strong')).toHaveText('요점');
    await expect(body.locator(':scope > p').nth(2).locator('strong')).toHaveText('세 단계');
    // A numbered list of three items: the paragraph and the code block under the second stay in it. After the quote the list goes on
    // at its own number.
    const lists = body.locator(':scope > ol');
    await expect(lists).toHaveCount(2);
    const ol = lists.first();
    await expect(ol).not.toHaveAttribute('start');
    await expect(lists.nth(1)).toHaveAttribute('start', '4');
    await expect(lists.nth(1).locator(':scope > li')).toHaveCount(1);
    await expect(lists.nth(1).getByTestId('cite-chip')).toHaveText('42쪽');
    // 8 px between blocks: from the paragraph's last line to the list's first.
    const para = body.locator(':scope > p').nth(2);
    expect(Math.abs((await ol.evaluate((el) => el.getBoundingClientRect().top)) - (await para.evaluate((el) => el.getBoundingClientRect().bottom)) - 8)).toBeLessThanOrEqual(1);
    expect(await ol.evaluate((el) => getComputedStyle(el).listStyleType)).toBe('decimal'); // its numbers show
    expect(await body.locator(':scope > ul').evaluate((el) => getComputedStyle(el).listStyleType)).toBe('disc');
    const items = ol.locator(':scope > li');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0).locator('code')).toHaveText(['query', 'key']);
    await expect(items.nth(0).getByTestId('cite-chip')).toHaveText('41쪽 ¶1');
    await expect(items.nth(1).getByTestId('cite-chip')).toHaveText('42쪽');
    await expect(items.nth(1).locator('p')).toHaveText('예를 들면 다음과 같습니다.');
    const code = items.nth(1).locator('pre');
    await expect(code).toHaveText('score = softmax(q · k) [[p1]] <b>'); // a cite token and a tag in code stay text
    await expect(code.getByTestId('cite-chip')).toHaveCount(0);
    await expect(items.nth(2).getByTestId('cite-chip')).toHaveText('42쪽');
    await expect(body.locator('blockquote')).toHaveText('순서가 바뀌어도 같은 결과가 나옵니다.');
    await expect(body.locator(':scope > ul > li > ul > li')).toHaveText('세 단계는 한 번에 계산됩니다.');
    await expect(body.locator('b')).toHaveCount(0);
    // A chip in an item stays on its word's line.
    await expect(items.nth(0).locator('.cite-tail')).toHaveText('비교합니다41쪽 ¶1.', { useInnerText: true });
    await expectNoSeriousA11y(page, 'tutor answer in Markdown');
  } finally {
    await app.close();
  }
});

test('a question with an attached passage: the quote in the bubble with its page chip, 구간 1, the list\'s numbered row, and 붙인 것 확인 over the answer', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const passage = 'We propose a new simple network architecture.';
    const text1 = await page.evaluate(() => window.__learnPdf!.pageText(0));
    const at = text1.indexOf(passage);
    expect(at, 'page 1 holds the passage').toBeGreaterThanOrEqual(0);
    const anchor = await page.evaluate(async ([s, e]) => {
      await window.__learnPdf!.selectText(0, s!, e!);
      return window.__learnPdf!.anchorOfSelection();
    }, [at, at + passage.length] as const);
    const asked = await ask(page, { itemId, conversationId: null, text: '이 문장은 무슨 뜻인가요?', passages: [{ kind: 'text', itemId, anchor: anchor as PdfAnchor & { precision: 'span' }, text: passage }], reader: READER_100 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const question = page.getByTestId('tutor-question');
    await expect(question.getByTestId('bubble-passage-quote')).toHaveText(passage);
    await expect(question.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveText('1쪽');
    await expect(question.getByTestId('sent-scope')).toHaveAccessibleName(/^구간\s1\s·\s자료\s1$/);
    await question.getByTestId('sent-scope').click();
    await expect(question.getByTestId('sent-scope-list').locator('dd').first()).toHaveText('질문1 · 1쪽 구간');
    await expect(page.getByTestId('tutor-answer').getByTestId('tool-chip').first()).toHaveText('붙인 것 확인');
    await expectNoSeriousA11y(page, 'tutor question with an attached passage');
  } finally {
    await app.close();
  }
});

test('while an answer comes the column keeps to its bottom; scrolled up it stays and 최신으로 brings it back, and stays while unread text is below', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo, { height: 800 });
  try {
    await tutorFakeScript(app, 'slow');
    const asked = await ask(page, { itemId, conversationId: null, text: '천천히 답해 주세요.', reader: READER_41 });
    const log = page.getByTestId('tutor-log');
    const latest = page.getByTestId('tutor-latest');
    // Following: once the answer is taller than the column, the column is at its bottom as it grows.
    await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 15_000 }).toBeGreaterThan(300);
    await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(24);
    await expect(latest).toHaveCount(0);
    // The user scrolls up: the column stays where they went, and 최신으로 shows above the composer's place, centred.
    await log.hover();
    await page.mouse.wheel(0, -250);
    await expect(latest).toBeVisible();
    const top = await log.evaluate((el) => el.scrollTop);
    const length = await page.getByTestId('tutor-answer-text').evaluate((el) => el.textContent!.length);
    await expect.poll(() => page.getByTestId('tutor-answer-text').evaluate((el) => el.textContent!.length)).toBeGreaterThan(length + 100);
    expect(Math.abs((await log.evaluate((el) => el.scrollTop)) - top)).toBeLessThanOrEqual(1);
    const [l, b] = [(await log.boundingBox())!, (await latest.boundingBox())!];
    expect(Math.abs(b.x + b.width / 2 - (l.x + l.width / 2))).toBeLessThanOrEqual(8); // the column's centre (the scroll bar's gutter aside)
    expect(b.y + b.height).toBeLessThanOrEqual(l.y + l.height);
    // Scrolled past the head line, the session's name stays under the panel head.
    await log.evaluate((el) => void (el.scrollTop = 120));
    await expect(page.getByTestId('tutor-sticky')).toBeVisible();
    await expect(page.getByTestId('tutor-sticky')).toHaveText('천천히 답해 주세요.');
    // A row above the log, not over it: the log (and its scroll bar) starts below it.
    const sticky = (await page.getByTestId('tutor-sticky').boundingBox())!;
    expect((await log.boundingBox())!.y).toBeGreaterThanOrEqual(sticky.y + sticky.height - 0.5);
    await expectNoSeriousA11y(page, 'tutor conversation scrolled up while the answer comes');
    // 최신으로: to the bottom, following again.
    await latest.click();
    await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(24);
    await expect(latest).toHaveCount(0);
    await expect(log).toBeFocused();
    const more = await page.getByTestId('tutor-answer-text').evaluate((el) => el.textContent!.length);
    await expect.poll(() => page.getByTestId('tutor-answer-text').evaluate((el) => el.textContent!.length)).toBeGreaterThan(more + 100);
    await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(24);
    // Scrolled up again until the answer ends: what came below is unread, so 최신으로 stays.
    expect(await page.getByTestId('tutor-answer').getAttribute('data-status'), 'the answer is still coming (the slow script runs 10 s)').toBe('streaming');
    await log.evaluate((el) => void (el.scrollTop = 0));
    await expect(latest).toBeVisible();
    await expect(page.getByTestId('tutor-sticky')).toBeHidden(); // the head line is in view
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    await expect(latest).toBeVisible();
    await latest.click();
    await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(24);
    await expect(latest).toHaveCount(0);
    // At rest a scroll up shows no 최신으로: nothing new came below.
    await log.evaluate((el) => void (el.scrollTop = 0));
    await expect(page.getByTestId('tutor-sticky')).toBeHidden();
    await expect(latest).toHaveCount(0);
  } finally {
    await app.close();
  }
});

/**
 * The log scrolled to `top` in one step, then, frame by frame, the top of `selector`'s box and whether the session's name row shows:
 * in the frame of the scroll (its scroll event has run by the frame's callbacks), and 1, 2 and 10 frames later.
 */
const framesAfterScroll = (page: Page, top: number, selector: string): Promise<{ y: number[]; row: boolean[] }> =>
  page.evaluate(
    ([to, sel]) =>
      new Promise((done) => {
        const log = document.querySelector<HTMLElement>('[data-testid="tutor-log"]')!;
        const row = document.querySelector<HTMLElement>('[data-testid="tutor-sticky"]')!;
        const out = { y: [] as number[], row: [] as boolean[] };
        const at = new Set([0, 1, 2, 10]);
        let frame = 0;
        const read = () => {
          if (at.has(frame)) {
            out.y.push(Math.round(document.querySelector(sel!)!.getBoundingClientRect().top * 10) / 10);
            out.row.push(!row.hidden);
          }
          if (frame === 10) return done(out);
          frame += 1;
          requestAnimationFrame(read);
        };
        log.scrollTop = Number(to);
        requestAnimationFrame(read);
      }),
    [top, selector] as const,
  );

test('the session\'s name row comes and goes in the frame of the scroll that crosses the head line, so the text in view never jumps', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo, { height: 800 });
  try {
    await tutorFakeScript(app, 'answer');
    const asked = await ask(page, { itemId, conversationId: null, text: '이 장은 무엇을 다루나요?', reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const log = page.getByTestId('tutor-log');
    const row = page.getByTestId('tutor-sticky');
    await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(300);
    // The column followed the answer to its bottom, past the head line: the name row shows.
    await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(24);
    await expect(row).toBeVisible();
    // Up to the top in one step (Home, a fling): the row goes in that frame; the question is where the frame put it, and stays.
    const up = await framesAfterScroll(page, 0, '[data-testid="tutor-question"]');
    expect(up.y, 'the first question\'s top in the frame of the scroll up, then 1, 2 and 10 frames later').toEqual([up.y[0], up.y[0], up.y[0], up.y[0]]);
    expect(up.row, 'the row in the frame of the scroll up, and after').toEqual([false, false, false, false]);
    // Down past the head line from the top: the row comes in that frame, and the text in view stays where the scroll put it.
    const past = await page.getByTestId('tutor-session-head').evaluate((el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight + 40);
    const down = await framesAfterScroll(page, past, '[data-testid="tutor-answer-text"]');
    expect(down.y, 'the answer\'s top in the frame of the scroll down, then 1, 2 and 10 frames later').toEqual([down.y[0], down.y[0], down.y[0], down.y[0]]);
    expect(down.row, 'the row in the frame of the scroll down, and after').toEqual([true, true, true, true]);
  } finally {
    await app.close();
  }
});

/**
 * The bubbles' function bodies are counted (ui/renderCount — React's Profiler reports nothing in the
 * production build the E2E runs), the answer that comes apart from the rest. The cheapest honest measure: it is the real build drawing a
 * real streamed answer over a long thread, and it counts exactly what the memo saves — a bubble's render — where a frame time would
 * mostly measure this machine's load.
 */
test('in a long session each piece of an answer draws only the answer that comes: the other bubbles and the main window are not drawn again', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    const QUESTIONS = 40;
    const [seeded] = (await seedSessions(app, { itemId, sessions: 1, messagesPerSession: QUESTIONS * 2, citationsPerAnswer: 4 })).conversationIds;
    await page.getByTestId('reader-nav-sessions').click();
    await page.locator(`[data-testid="session-row"][data-conversation-id="${seeded}"]`).click();
    await expect(page.getByTestId('tutor-question')).toHaveCount(QUESTIONS);
    await expect(page.getByTestId('tutor-answer')).toHaveCount(QUESTIONS);
    // An answer of 6,000 characters in some 30–50 pieces, its pages read as it goes (tutor-perf's stream).
    await tutorFakeScript(app, 'stream');
    await watchRenders(page);
    await sendFromComposer(page, '이 세션에서 나온 내용을 정리해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveCount(QUESTIONS + 1);
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete', { timeout: 30_000 });
    await expect(page.getByTestId('tutor-conversation')).not.toHaveAttribute('data-streaming');
    await expect(page.getByTestId('tutor-said')).toHaveText('답을 받았습니다');
    const counts = await renderCounts(page);
    console.log(`[measure] tutor-bubble-renders ${JSON.stringify(counts)}`);
    // Positive control: the counter reaches the bubbles, and the answer was drawn piece by piece.
    expect(counts['TutorBubble:live'] ?? 0, 'the answer that came, drawn as its pieces came').toBeGreaterThan(20);
    // The rest: the new question, the answer once stored, and the thread's last answer before it (no longer the last) — a few each,
    // never the 80 bubbles of the thread once per piece.
    const others = (counts['TutorBubble'] ?? 0) + (counts['UserBubble'] ?? 0);
    expect(others, `every other bubble's renders (${JSON.stringify(counts)})`).toBeLessThan(QUESTIONS);
    // Nor the main window: what it reads of the answer is whether one comes, which a piece of its text does not change.
    expect(counts['MainWindow'] ?? 0, `the main window's renders (${JSON.stringify(counts)})`).toBeLessThan(10);
  } finally {
    await app.close();
  }
});

// ---- The composer (Task 18) ----

const composerInput = (page: Page) => page.getByTestId('tutor-input');
/** The questions the fake agents of this run were asked (one prompt each). */
const prompts = async (app: ElectronApplication): Promise<number> => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt').length;
/** A question typed into the composer and sent with ↩, as a person does. */
async function sendFromComposer(page: Page, text: string): Promise<void> {
  await composerInput(page).click();
  await page.keyboard.insertText(text);
  await expect(composerInput(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}
/** The answers of the item's sessions, newest session first: their ids as sessions.get reads them. */
async function answersOf(page: Page, itemId: string): Promise<Array<{ conversationId: string; tutorMessageId: string; status: string }>> {
  return page.evaluate(async (id) => {
    const list = await window.learn.sessions.list({ itemId: id });
    if (!list.ok) throw new Error(`sessions.list: ${list.code}`);
    const out: Array<{ conversationId: string; tutorMessageId: string; status: string }> = [];
    for (const s of list.data) {
      const t = await window.learn.sessions.get({ conversationId: s.id });
      if (!t.ok) continue;
      for (const m of t.data.messages) if (m.role === 'tutor') out.push({ conversationId: s.id, tutorMessageId: m.id, status: m.status });
    }
    return out;
  }, itemId);
}
/**
 * The agent button while a status line shows: "Claude Code" whole (its box not clipped, clear of the ▾), the state words stepped aside
 * as a whole but still in the button's name (`accessibleName`), and the foot not overflowing.
 */
async function expectAgentNameWhole(page: Page, accessibleName: string): Promise<void> {
  const button = page.getByTestId('tutor-agent');
  const name = button.locator('.name');
  await expect(name).toHaveText('Claude Code');
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the name is clipped').toBe(true);
  const [n, chevron] = [(await name.boundingBox())!, (await button.locator('.lucide-chevron-down').boundingBox())!];
  expect(n.x + n.width, 'the name runs into the ▾').toBeLessThanOrEqual(chevron.x + 0.5);
  expect((await button.locator('.state').boundingBox())!.width, 'the state words are on screen').toBeLessThanOrEqual(1);
  await expect(button).toHaveAccessibleName(accessibleName);
  expect(await page.getByTestId('tutor-composer').locator('.foot').evaluate((el) => el.scrollWidth <= el.clientWidth), 'the foot scrolls').toBe(true);
}

/** A popover that has finished coming in: its geometry is final. */
const popoverSettled = (page: Page, selector: string) =>
  expect.poll(() => page.locator(selector).evaluate((el) => el.getAnimations({ subtree: true }).length + (el.hasAttribute('data-entering') ? 1 : 0))).toBe(0);

test('the composer: ↩ sends and ⇧↩ breaks the line; the question shows at once; while the answer comes the text is read only, 답하는 중… and 중지; one esc stops it from 중지 (its tooltip open) or from the head; 보내기 and 중지 are one stop', async ({}, testInfo) => {
  const { app, page } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'slow');
    const box = composerInput(page);
    const send = page.getByTestId('tutor-send');
    // At rest: the placeholder, 보내기 off with its reason while there is no text (focusable: its tooltip says why).
    await expect(box).toHaveAttribute('placeholder', '질문을 입력하세요');
    await expect(box).toBeEditable();
    await expect(send).toHaveAccessibleName('보내기');
    await expectDisabledReason(send, '질문을 입력하면 보낼 수 있습니다');
    await hoverLikeUser(page, 'tutor-send');
    await expectTooltipText(page, /^보내기\s*질문을 입력하면 보낼 수 있습니다$/, 'tutor-send');
    await expect(page.getByTestId('tutor-agent')).toHaveText('가짜 에이전트');
    await expectNoSeriousA11y(page, 'tutor composer at rest');
    // ↩ with no text sends nothing; ⇧↩ breaks the line.
    await box.click();
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('');
    await page.keyboard.insertText('천천히 답해 주세요.');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.insertText('둘째 줄');
    await expect(box).toHaveValue('천천히 답해 주세요.\n둘째 줄');
    await expectDisabledReason(send, null);
    await hoverLikeUser(page, 'tutor-send');
    await expectTooltipText(page, /^보내기\s*(↩|Enter)$/, 'tutor-send');
    expect(await prompts(app)).toBe(0);

    await box.focus();
    await page.keyboard.press('Enter');
    // The question's bubble at once; the composer empty and read only while the answer comes, 중지 in 보내기's place.
    await expect(page.getByTestId('tutor-question').locator('.bubble')).toBeVisible();
    expect(await page.getByTestId('tutor-question').locator('.bubble p').innerText()).toBe('천천히 답해 주세요.\n둘째 줄');
    await expect(box).toHaveValue('');
    await expect(box).toHaveAttribute('placeholder', '답을 받는 중입니다');
    await expect(box).toHaveAttribute('readonly', '');
    await expect(page.getByTestId('tutor-answering')).toHaveText('답하는 중…');
    const stop = page.getByTestId('tutor-stop');
    await expect(stop).toHaveText('중지');
    await expect(send).toHaveCount(0);
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'streaming');
    await expect.poll(() => prompts(app)).toBe(1);
    await hoverLikeUser(page, 'tutor-stop');
    await expectTooltipText(page, /^중지\s*(esc|Esc)$/, 'tutor-stop');
    await page.mouse.move(400, 400);
    // Nothing can be typed meanwhile (the next question is written once the answer ended: spec 8.4).
    await box.focus();
    await page.keyboard.insertText('더');
    await expect(box).toHaveValue('');
    await expectNoSeriousA11y(page, 'tutor composer while an answer comes');
    // The keyboard on 중지 (text area → 자료 더하기 (off while the answer comes, still a stop) → 영역 붙이기 (a PDF's, off too) → agent button → 중지), its tooltip open: one esc stops.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('add-material')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('attach-region')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tutor-agent')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText(/^중지\s*(esc|Esc)$/);
    await page.keyboard.press('Escape');
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', 'stopped');
    await expect(page.getByTestId('tutor-ended')).toHaveText('중지함');
    await expect(page.getByTestId('tutor-said')).toHaveText('답을 중지했습니다');
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    // 중지 and 보내기 are one stop: the focus is still on it, now 보내기 (off: no text).
    await expect(send).toBeFocused();
    await expect(box).not.toHaveAttribute('readonly');
    await expect(box).toHaveAttribute('placeholder', '질문을 입력하세요');
    expect(await prompts(app)).toBe(1);
    await expectNoSeriousA11y(page, 'tutor answer stopped');

    // Space on 보내기 sends, and the focus stays on the button that is now 중지; Space on it stops, and the focus is on 보내기 again.
    await box.click();
    await page.keyboard.insertText('한 번 더 천천히 답해 주세요.');
    // 자료 더하기, 영역 붙이기 (a PDF's) and the agent button stand between the text and 보내기.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(send).toBeFocused();
    await page.keyboard.press('Space');
    await expect(answer.last()).toHaveAttribute('data-status', 'streaming');
    await expect(stop).toBeFocused();
    await expect.poll(() => prompts(app)).toBe(2);
    await page.keyboard.press('Space');
    await expect(answer.last()).toHaveAttribute('data-status', 'stopped');
    await expect(send).toBeFocused();

    // esc from the panel's head (새 세션, which stays on while the answer comes) stops too.
    await box.click();
    await page.keyboard.insertText('세 번째로 천천히 답해 주세요.');
    await page.keyboard.press('Enter');
    await expect(answer.last()).toHaveAttribute('data-status', 'streaming');
    await expect.poll(() => prompts(app)).toBe(3);
    // And esc held down (its key repeating) stops once: one tutor:stop, not one per repeat.
    await page.getByTestId('tutor-new-session').focus();
    const stopsBefore = (await ipcCalls(app))['tutor:stop'] ?? 0;
    const cdp = await page.context().newCDPSession(page);
    const esc = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...esc });
    for (let i = 0; i < 3; i++) await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...esc, autoRepeat: true });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...esc });
    await expect(answer.last()).toHaveAttribute('data-status', 'stopped');
    await expect(answer).toHaveCount(3);
    expect((await ipcCalls(app))['tutor:stop']).toBe(stopsBefore + 1);
    expect(await prompts(app)).toBe(3);
  } finally {
    await app.close();
  }
});

test('the agent button and its menu: the fake checked, a Claude Code that needs its login listed off with its reason, then 에이전트 고르기…; it opens above the button when there is no room below', async ({}, testInfo) => {
  const dir = testInfo.outputPath('npm');
  const { app, page } = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: installFakeAgents(dir, { ...READY, script: 'login' }) } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const button = page.getByTestId('tutor-agent');
    // The fake: its name, its flask, the warning colour; its tooltip says what it is.
    await expect(button).toHaveText('가짜 에이전트');
    await expect(button.locator('.lucide-flask-conical')).toHaveCount(1);
    await expect(button).toHaveClass(/\bwarn\b/);
    await hoverLikeUser(page, 'tutor-agent');
    await expectTooltipText(page, '가짜 에이전트 · 개발·데모 빌드에서만 보입니다', 'tutor-agent');

    await button.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    // One row for Claude Code, one for the fake, then 에이전트 고르기… after a separator (a positive control: three rows in all).
    await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
    await expect(menu.getByRole('menuitem')).toHaveText(['에이전트 고르기…']);
    await expect(menu.getByRole('separator')).toHaveCount(1);
    const claude = menu.getByTestId('tutor-agent-row').and(page.locator('[data-agent="claude"]'));
    const fake = menu.getByTestId('tutor-agent-row').and(page.locator('[data-agent="fake"]'));
    await expect(claude.locator('.mi-label')).toHaveText('Claude Code — 로그인 필요');
    await expect(claude).toHaveAccessibleName('Claude Code — 로그인 필요');
    await expect(claude).toHaveAttribute('aria-disabled', 'true');
    await expect(claude).toHaveAttribute('aria-checked', 'false');
    await expect(claude).toHaveAccessibleDescription('Learn 전용 설정으로 로그인한 뒤 에이전트 고르기에서 다시 확인하세요');
    await expect(claude.locator('.mi-row')).toHaveAttribute('title', 'Learn 전용 설정으로 로그인한 뒤 에이전트 고르기에서 다시 확인하세요');
    await expect(fake.locator('.mi-label')).toHaveText('가짜 에이전트');
    await expect(fake).toHaveAccessibleName('가짜 에이전트');
    await expect(fake).toHaveAttribute('aria-checked', 'true');
    await expect(fake.locator('.check .lucide-check')).toHaveCount(1);
    await expect(fake.locator('.lucide-flask-conical')).toHaveCount(1);
    await expect(fake.locator('.mi-row')).toHaveAttribute('title', '개발·데모 빌드에서만 보입니다');
    await expect(menu.locator('.mi')).toHaveCount(3);
    // The composer is at the window's bottom: the menu opens above the button, 4 px from it, at its left edge.
    await popoverSettled(page, '.agent-menu');
    const [b, m] = [(await button.boundingBox())!, (await page.locator('.agent-menu').boundingBox())!];
    expect(Math.abs(m.y + m.height + 4 - b.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.x - b.x)).toBeLessThanOrEqual(1);
    await expectNoSeriousA11y(page, 'tutor agent menu');
    // The keyboard moves through the rows that can be chosen and passes over the one that is off: the first row it reaches is the fake,
    // below Claude Code, then 에이전트 고르기….
    await page.keyboard.press('ArrowDown');
    await expect(fake).toHaveAttribute('data-focused', 'true');
    await expect(claude).not.toHaveAttribute('data-focused');
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByTestId('tutor-agent-choose')).toHaveAttribute('data-focused', 'true');

    // 에이전트 고르기… is the registry's command: the chooser shows.
    await menu.getByRole('menuitem', { name: '에이전트 고르기…' }).click();
    await expect(page.getByTestId('tutor-chooser')).toBeVisible();
    await expect(claudeRow(page).getByTestId('agent-flag')).toHaveText('로그인 필요');
  } finally {
    await app.close();
  }
});

test('the agent not known as ready does not hold the send back: ↩ checks it again first (one check: a second ↩ meanwhile does nothing), then asks; the menu switches agents through main', async ({}, testInfo) => {
  const dir = testInfo.outputPath('npm');
  const install = (l: Layout) => {
    fs.rmSync(dir, { recursive: true, force: true });
    return installFakeAgents(dir, l);
  };
  const { app, page } = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: install(READY) } });
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await openPaper(page);
    await consentAndChoose(page, 'claude');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const button = page.getByTestId('tutor-agent');
    await expect(button).toHaveText('Claude Code');
    await expect(button).not.toHaveClass(/\bwarn\b/);
    await hoverLikeUser(page, 'tutor-agent');
    await expectTooltipText(page, '에이전트: Claude Code · 준비됨 — 누르면 에이전트를 바꿉니다', 'tutor-agent');
    // The menu: Claude Code checked, the fake below it. Choosing the fake goes through main (tutor:chooseAgent), not prefs:set.
    await button.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemradio', { name: 'Claude Code' })).toHaveAttribute('aria-checked', 'true');
    await expect(menu.getByRole('menuitemradio', { name: 'Claude Code' })).not.toHaveAttribute('aria-disabled', 'true');
    const before = await ipcCalls(app);
    await menu.getByRole('menuitemradio', { name: '가짜 에이전트' }).click();
    await expect(button).toHaveText('가짜 에이전트');
    const after = await ipcCalls(app);
    expect(after['tutor:chooseAgent']).toBe((before['tutor:chooseAgent'] ?? 0) + 1);
    expect(after['prefs:set'] ?? 0).toBe(before['prefs:set'] ?? 0);
    await expect(page.getByTestId('tutor-fake-band')).toBeVisible();
    await button.click();
    await page.getByRole('menu').getByRole('menuitemradio', { name: 'Claude Code' }).click();
    await expect(button).toHaveText('Claude Code');
    await expect(page.getByTestId('tutor-fake-band')).toHaveCount(0);

    // The login lapses: a question fails on it, and the button says so (the window reads the agents again after that failure).
    install({ ...READY, script: 'login' });
    await sendFromComposer(page, '첫 질문입니다.');
    await expect(button).toHaveText('Claude Code · 로그인 필요');
    await expect(button).toHaveClass(/\bwarn\b/);
    await expect(button.locator('.lucide-log-in')).toHaveCount(1);
    // (A question that fails before any answer leaves no session: the tab is on a new empty session again.)
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    // The question is back in the composer (spec 8.8), and 보내기 is on: it can go again as it is, or rewritten.
    await expect(composerInput(page)).toHaveValue('첫 질문입니다.');
    await expectDisabledReason(page.getByTestId('tutor-send'), null);
    await composerInput(page).fill('다시 묻습니다.');
    await expectDisabledReason(page.getByTestId('tutor-send'), null);

    // Logged in, in a terminal: ↩ checks Claude Code again (the window's one check), then sends; a second ↩ meanwhile does nothing.
    // The check is slow here (its version answers after 1.5 s): past 300 ms the composer says so, as the chooser does, and 보내기 is off
    // with that reason.
    install(READY);
    fs.writeFileSync(path.join(dir, 'bin', 'claude'), `#!/bin/sh\n/bin/sleep 1.5\necho "${READY.cli} (Claude Code)"\n`, { mode: 0o755 });
    const agentsBefore = (await ipcCalls(app))['tutor:agents'] ?? 0;
    const asksBefore = (await ipcCalls(app))['tutor:ask'] ?? 0;
    // At the narrowest tutor (320), where the line and the button share the least room.
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1000, w.getContentSize()[1]!));
    await expect.poll(() => page.getByTestId('inspector-panel').evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(320);
    await composerInput(page).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const checking = page.getByTestId('tutor-checking');
    await expect(checking).toHaveText('에이전트를 찾는 중…');
    await expect(checking.locator('.spinner')).toHaveCount(1);
    await expectDisabledReason(page.getByTestId('tutor-send'), '에이전트를 찾는 중입니다');
    await expect(composerInput(page)).toHaveAttribute('readonly', '');
    // The button keeps "Claude Code" whole: its state words step aside as a whole (still its name), and the narrow composer drops the
    // flag; nothing leaves the foot.
    await expectAgentNameWhole(page, 'Claude Code · 로그인 필요');
    await expect(button.locator('.flag')).toBeHidden();
    await expectNoSeriousA11y(page, 'tutor composer while the agent is checked again');
    await expect(page.getByTestId('tutor-question').locator('.bubble')).toHaveText('다시 묻습니다.');
    await expect(checking).toHaveCount(0);
    await expect(button).toHaveText('Claude Code');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', /^(streaming|complete)$/);
    expect((await ipcCalls(app))['tutor:agents']).toBe(agentsBefore + 1);
    expect((await ipcCalls(app))['tutor:ask']).toBe(asksBefore + 1);
    await expect(page.getByTestId('tutor-question')).toHaveCount(1);
  } finally {
    await app.close();
  }
});

/**
 * "답하는 중…" against the composer's foot (design-spec 6 튜터 입력창): whether it is on screen, what the foot would need to hold it whole beside the
 * other items at their full widths (the agent button's content, which the foot squeezes, counted whole), the room, and whether a shown one runs
 * into the agent button's content or 중지.
 */
const answeringFit = (page: Page) =>
  page.getByTestId('tutor-composer').locator('.foot').evaluate((foot) => {
    const status = foot.querySelector<HTMLElement>('[data-testid="tutor-answering"]')!;
    const others = [...foot.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c !== status && getComputedStyle(c).display !== 'none' && getComputedStyle(c).position !== 'absolute');
    const full = (c: HTMLElement) => (c.classList.contains('spacer') ? 0 : Math.max(c.offsetWidth, c.scrollWidth + c.offsetWidth - c.clientWidth));
    const gap = parseFloat(getComputedStyle(foot).columnGap) || 0;
    const need = others.reduce((a, c) => a + full(c), 0) + gap * others.length + Math.max(status.offsetWidth, status.scrollWidth);
    const shown = getComputedStyle(status).visibility !== 'hidden' && status.getBoundingClientRect().width > 1;
    const s = status.getBoundingClientRect();
    const rights = [...foot.querySelectorAll<HTMLElement>('[data-testid="tutor-agent"] *')].filter((e) => getComputedStyle(e).position !== 'absolute' && e.getBoundingClientRect().width > 1).map((e) => e.getBoundingClientRect().right);
    const stop = foot.querySelector<HTMLElement>('[data-testid="tutor-stop"]')!.getBoundingClientRect();
    return { shown, need, room: foot.clientWidth, runsInto: shown && (Math.max(...rights) > s.left + 0.5 || s.right > stop.left + 0.5), cut: shown && status.scrollWidth > status.clientWidth + 1 };
  });

test('the foot never overflows: while an answer comes, the agent button\'s longest not-ready state steps aside whole and "Claude Code" stays whole, at tutor widths 380 and 320, and 중지 stays in the composer; "답하는 중…" shows only where the foot holds it whole', async ({}, testInfo) => {
  const dir = testInfo.outputPath('npm');
  // Claude Code's fake logs where tutorFakeLog reads (the isolated environment drops the fake's own variables).
  const log = path.join(dirs(testInfo)[1], 'fake-agent.log');
  const install = (l: Layout) => {
    fs.rmSync(dir, { recursive: true, force: true });
    return installFakeAgents(dir, { ...l, log });
  };
  // Claude Code answers and never ends until it is stopped.
  const { app, page } = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: install({ ...READY, script: 'hang' }) } });
  try {
    const window = await mainWindow(app);
    await window.evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    const [paper] = await importPaths(page, [PAPER]);
    await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'claude');
    await sendFromComposer(page, '오래 걸리는 질문입니다.');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    await expect.poll(() => prompts(app)).toBe(1);
    // Meanwhile another tab's chooser finds Claude Code too old: the window's one report says so, and so does this tab's button.
    install({ cli: '2.1.300', adapter: '0.103.0' });
    await backFromReader(page);
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await runPalette(page, app, '에이전트', 'tutor.chooseAgent');
    await page.getByTestId('agent-research').click();
    await expect(flagOf(page)).toHaveText('지원하지 않는 버전');
    await readerTab(page, paper!.id).click();
    const button = page.getByTestId('tutor-agent');
    await expect(button).toHaveText('Claude Code · 지원하지 않는 버전');
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    const stop = page.getByTestId('tutor-stop');
    // Where 380 fits beside the sidebar and a 440 reader, 380 then 320: the column narrows while the answer comes. A screen too narrow
    // for that (the 1024 px macOS runner) takes 320 first, beside the sidebar, then 380 with the sidebar folded.
    const wide = (await windowReach(app)).width >= 240 + 380 + 440;
    const steps: (readonly [number, 320 | 380])[] = wide ? [[1440, 380], [1000, 320]] : [[1000, 320], [1440, 380]];
    const seen = new Set<boolean>();
    for (const [width, tutor] of steps) {
      await window.evaluate((w, x) => w.setContentSize(x, w.getContentSize()[1]!), width);
      if (tutor === 380 && !wide) {
        await runMenuCommand(app, 'view.toggleSidebar');
        await expect(page.getByTestId('shell')).toHaveAttribute('data-sidebar', 'hidden');
      }
      await expect.poll(() => page.getByTestId('inspector-panel').evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(tutor);
      const foot = page.getByTestId('tutor-composer').locator('.foot');
      expect(await foot.evaluate((el) => el.scrollWidth <= el.clientWidth), `the foot at ${tutor} scrolls`).toBe(true);
      const [c, b] = [(await page.getByTestId('tutor-composer').boundingBox())!, (await stop.boundingBox())!];
      expect(b.x + b.width, `중지 at ${tutor} is in the composer`).toBeLessThanOrEqual(c.x + c.width);
      // "답하는 중…" is one piece: on screen only where the foot holds it whole (never cut, never over the agent's name or 중지), else out of sight —
      // the placeholder, 중지 and the caret say the same. Not a fixed width: the measures decide (the mockup's 316 of 335 at 380, of 275 at 320).
      // A label that stepped aside comes back with 2 px to spare (agentFit HYSTERESIS), so a foot at the very edge may keep it aside.
      await expect.poll(async () => { const f = await answeringFit(page); return f.shown ? f.need <= f.room : f.need > f.room - 2; }, { message: `"답하는 중…" at ${tutor} follows the fit` }).toBe(true);
      const fit = await answeringFit(page);
      expect(fit, `"답하는 중…" at ${tutor}: ${JSON.stringify(fit)}`).toMatchObject({ runsInto: false, cut: false });
      seen.add(fit.shown);
      if (fit.shown) await expect(page.getByTestId('tutor-answering')).toBeAttached();
      else await expect(page.getByTestId('tutor-answering')).toBeHidden();
      // The name stays whole; the state steps aside as a whole (the tooltip has it all); the flag goes only where a status that is shown needs
      // its room in a composer under about 300 — a status that stepped aside leaves the flag where it was (M9b Task 11 design check minor 2).
      await expectAgentNameWhole(page, 'Claude Code · 지원하지 않는 버전');
      const narrow = await page.getByTestId('tutor-composer').evaluate((el) => {
        const cs = getComputedStyle(el);
        return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) <= 300;
      });
      if (fit.shown && narrow) await expect(button.locator('.flag')).toBeHidden();
      else await expect(button.locator('.flag')).toBeVisible();
    }
    // Both answers came up between the two widths: the label held whole at the one, stepped aside at the other.
    expect([...seen].sort(), 'the label shown at one width and out of sight at the other').toEqual([false, true]);
    await hoverLikeUser(page, 'tutor-agent');
    await expectTooltipText(page, '에이전트: Claude Code · 지원하지 않는 버전 — 누르면 에이전트를 바꿉니다', 'tutor-agent');
    await stop.click();
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'stopped');
  } finally {
    await app.close();
  }
});

test('the agent button\'s state words are measured against the foot: for every state (login, missing, old, adapter) at text sizes 13 and 15 they are whole while the composer has room for them and step aside whole, still in its name, as it narrows — never with an ellipsis, never flickering back', async ({}, testInfo) => {
  test.setTimeout(240_000);
  const dir = testInfo.outputPath('npm');
  const install = (l: Layout) => {
    fs.rmSync(dir, { recursive: true, force: true });
    return installFakeAgents(dir, l);
  };
  const { app, page } = await launch(...dirs(testInfo), { env: { LEARN_E2E_SETTINGS: '', LEARN_AGENT_SEARCH_PATH: install(READY) } });
  try {
    const win = await mainWindow(app);
    await win.evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    const [paper] = await importPaths(page, [PAPER]);
    await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'claude');
    const button = page.getByTestId('tutor-agent');
    const state = button.locator('.state');
    const composer = page.getByTestId('tutor-composer');
    const foot = composer.locator('.foot');

    // The agent as another tab's chooser finds it: that report reaches this tab's button.
    const asFoundBy = async (layout: Layout, wanted: string) => {
      install(layout);
      await backFromReader(page);
      await openItem(page, 'sample');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
      await runPalette(page, app, '에이전트', 'tutor.chooseAgent');
      await page.getByTestId('agent-research').click();
      await expect(flagOf(page)).toBeVisible();
      await readerTab(page, paper!.id).click();
      await expect(button).toHaveAttribute('data-state', wanted);
    };
    const states: [string, string, () => Promise<void>][] = [
      ['login', '로그인 필요', async () => {
        install({ ...READY, script: 'login' });
        await sendFromComposer(page, '첫 질문입니다.');
        await expect(button).toHaveAttribute('data-state', 'login');
      }],
      ['old', '지원하지 않는 버전', () => asFoundBy({ cli: '2.1.300', adapter: '0.103.0' }, 'old')],
      ['adapter', '연결 도구 필요', () => asFoundBy({ cli: '2.1.318', adapter: null }, 'adapter')],
      ['missing', '설치 안 됨', () => asFoundBy({ cli: null, adapter: null }, 'missing')],
    ];
    const seen: string[] = [];
    for (const [id, words, set] of states) {
      await set();
      for (const size of [13, 15] as const) {
        expect(await page.evaluate((n) => window.learn.prefs.set({ fontSize: n }), size)).toMatchObject({ ok: true });
        await expect.poll(() => page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(size));
        const edge = { shownAt: 0, hiddenAt: 0 };
        let hidden = false;
        for (let n = 347; n >= 240; n -= 6) {
          await page.evaluate((w) => {
            let el = document.getElementById('fit-probe');
            if (!el) {
              el = document.createElement('style');
              el.id = 'fit-probe';
              document.head.append(el);
            }
            el.textContent = `[data-testid=tutor-composer] { max-width: ${w}px !important; }`;
          }, n);
          await expect.poll(() => composer.evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(n);
          // The observer answers within a frame or two.
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60)))));
          const shown = (await state.boundingBox())!.width > 1;
          const where = `${id} at text size ${size}, composer ${n}`;
          await expect(button, where).toHaveAccessibleName(`Claude Code · ${words}`);
          expect(await foot.evaluate((e) => e.scrollWidth <= e.clientWidth), `${where}: the foot scrolls`).toBe(true);
          if (shown) {
            expect(hidden, `${where}: the words came back after they stepped aside`).toBe(false);
            expect(await state.evaluate((e) => e.scrollWidth <= e.clientWidth), `${where}: the words are cut`).toBe(true);
            edge.shownAt = n;
          } else {
            if (!hidden) edge.hiddenAt = n;
            hidden = true;
          }
        }
        seen.push(`${id}/${size}: whole down to ${edge.shownAt}, hidden from ${edge.hiddenAt}`);
        // Every state has an edge in this range, and the words are whole just above it (login is the shortest, so it shows at the widest).
        expect(edge.hiddenAt, `${id} at ${size} never steps aside`).toBeGreaterThan(0);
        if (id === 'login' && size === 13) expect(edge.shownAt, 'login at 13 is never whole').toBeGreaterThan(0);
        // Measured on Linux (2026-12-08): adapter is whole down to 329 and missing down to 311 at 13, inside the widest composer (347).
        // The Mac's system font sets other widths, so the check binds where it was measured.
        if (process.platform === 'linux' && size === 13 && (id === 'adapter' || id === 'missing')) expect(edge.shownAt, `${id} at 13 is never whole`).toBeGreaterThan(0);
        await page.evaluate(() => document.getElementById('fit-probe')?.remove());
        // The composer wide again: words that stepped aside come back (the foot's spacer, which grows into their room, is no item of the
        // measure; the Mac-window mode found them kept out for good).
        if (edge.shownAt > 0) await expect.poll(async () => (await state.boundingBox())!.width > 1, { message: `${id} at ${size}: the words come back in the wide composer` }).toBe(true);
      }
      await page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
    }
    console.log(seen.join('\n'));
  } finally {
    await app.close();
  }
});

test('a draft stays with its tab and session while the app runs: across modes and tabs, each tab its own', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    const box = composerInput(page);
    await box.click();
    await page.keyboard.insertText('쓰다 만 질문');
    // 정보 and back: the same draft.
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('tutor-panel')).toHaveCount(0);
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(box).toHaveValue('쓰다 만 질문');
    // Another tab has its own; back here, this one's.
    await backFromReader(page);
    const [sample] = await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(box).toHaveValue('');
    await box.click();
    await page.keyboard.insertText('다른 자료의 질문');
    await readerTab(page, itemId).click();
    await expect(page.getByTestId('tutor-empty').locator('.pe-title')).toHaveText('paper-100');
    await expect(box).toHaveValue('쓰다 만 질문');
    await readerTab(page, sample!.id).click();
    await expect(page.getByTestId('tutor-empty').locator('.pe-title')).toHaveText('sample');
    await expect(box).toHaveValue('다른 자료의 질문');
    expect(await prompts(app)).toBe(0);
  } finally {
    await app.close();
  }
});

test('while the item opens the composer is off: its text area and agent button, and 보내기 says why; once it is open it is on', async ({}, testInfo) => {
  const { app, page } = await atSession(testInfo);
  try {
    // A real opening, recorded: every state the composer of the newly opened tab is drawn in before its PDF is ready.
    await backFromReader(page);
    await importPaths(page, [path.join(FIXTURES, 'sample.pdf')]);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __composer: string[] }).__composer = seen;
      const look = () => {
        const box = document.querySelector<HTMLTextAreaElement>('[data-testid="tutor-input"]');
        const title = document.querySelector('[data-testid="tutor-empty"] .pe-title')?.textContent;
        if (!box || title !== 'sample') return;
        const ready = (window as unknown as { __learnReader: { getState(): { pdf: { ready: boolean } | null } } }).__learnReader.getState().pdf?.ready === true;
        const v = `${ready ? 'ready' : 'opening'}:${box.disabled ? 'off' : 'on'}:${box.placeholder}`;
        if (!seen.includes(v)) seen.push(v);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await expect(composerInput(page)).toBeEnabled();
    const seen = await page.evaluate(() => (window as unknown as { __composer: string[] }).__composer);
    expect(seen, 'the opening state was drawn').toContain('opening:off:자료를 여는 중입니다');
    expect(seen.filter((v) => v.startsWith('opening:on'))).toEqual([]);
    expect(seen).toContain('ready:on:질문을 입력하세요');

    // Held in the opening state (the reader's own flag), to read what it says.
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { setPdf(p: { ready: boolean }): void } } }).__learnReader.getState().setPdf({ ready: false }));
    const box = composerInput(page);
    await expect(box).toBeDisabled();
    await expect(box).toHaveAttribute('placeholder', '자료를 여는 중입니다');
    await expect(page.getByTestId('tutor-agent')).toBeDisabled();
    await expectDisabledReason(page.getByTestId('tutor-send'), '자료를 여는 중입니다');
    await hoverLikeUser(page, 'tutor-send');
    await expectTooltipText(page, /^보내기\s*자료를 여는 중입니다$/, 'tutor-send');
    // F6 into the panel lands past the text area while it is off: on the head's selected tab, as before there was a composer.
    await f6IntoPanel(page);
    await expect(page.getByRole('tab', { name: '튜터' })).toBeFocused();
    await page.evaluate(() => (window as unknown as { __learnReader: { getState(): { setPdf(p: { ready: boolean }): void } } }).__learnReader.getState().setPdf({ ready: true }));
    await expect(box).toBeEnabled();
    await expect(box).toHaveAttribute('placeholder', '질문을 입력하세요');
    await expect(page.getByTestId('tutor-agent')).toBeEnabled();
  } finally {
    await app.close();
  }
});

test('one agent process: a question in a new session while another session\'s answer comes waits above the composer and is sent once that answer ends; 보내지 않기 makes it a draft again', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'slow');
    await tutorProcesses(app, { resetMax: true });
    await sendFromComposer(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'streaming');
    // The agent has the question (its rows were written before it started): from here it is answering.
    await expect.poll(() => prompts(app)).toBe(1);
    const [first] = await answersOf(page, itemId);
    // The next agent start answers at once; the slow one keeps answering.
    await tutorFakeScript(app, 'answer');
    await page.getByTestId('tutor-new-session').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    expect((await tutorProcesses(app)).count).toBe(1);
    expect(await prompts(app)).toBe(1);

    await sendFromComposer(page, '다음 질문입니다.');
    const waitLine = page.getByTestId('tutor-waiting');
    await expect(waitLine).toBeVisible();
    await expect(waitLine.getByRole('status')).toHaveText('다른 세션의 답이 끝나면 보냅니다', { useInnerText: true });
    await expect(waitLine.getByRole('button', { name: '보내지 않기' })).toBeVisible();
    const box = composerInput(page);
    await expect(box).toHaveValue('다음 질문입니다.');
    await expect(box).toHaveAttribute('readonly', '');
    await expectDisabledReason(page.getByTestId('tutor-send'), '다른 세션의 답이 끝나면 보냅니다');
    await hoverLikeUser(page, 'tutor-send');
    await expectTooltipText(page, /^보내기\s*다른.세션의 답이 끝나면 보냅니다$/, 'tutor-send');
    // Above the composer.
    const [w, c] = [(await waitLine.boundingBox())!, (await page.getByTestId('tutor-composer').boundingBox())!];
    expect(w.y + w.height).toBeLessThanOrEqual(c.y);
    await expectNoSeriousA11y(page, 'tutor waiting line');
    expect(await prompts(app)).toBe(1);
    await expect(page.getByTestId('tutor-empty')).toBeVisible(); // no session was made for it

    // The other answer ends: the question goes, once.
    await turnEnded(page, first!.conversationId, first!.tutorMessageId, { timeout: 30_000 });
    await expect(page.getByTestId('tutor-question').locator('.bubble')).toHaveText('다음 질문입니다.');
    await expect(waitLine).toHaveCount(0);
    await expect(box).toHaveValue('');
    await expect.poll(() => prompts(app)).toBe(2);
    const second = (await answersOf(page, itemId)).find((a) => a.conversationId !== first!.conversationId)!;
    await turnEnded(page, second.conversationId, second.tutorMessageId);
    expect(await prompts(app)).toBe(2);
    expect((await tutorProcesses(app)).max).toBe(1);
  } finally {
    await app.close();
  }
});

test('답 중지 from the palette while the tutor is not on screen: 정보 shown, the answer still comes, and the palette stops it; ended, it is off', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'slow');
    await sendFromComposer(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'streaming');
    await expect.poll(() => prompts(app)).toBe(1);
    const [first] = await answersOf(page, itemId);
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('tutor-panel')).toHaveCount(0);
    await runPalette(page, app, '답 중지', 'tutor.stop');
    expect((await turnEnded(page, first!.conversationId, first!.tutorMessageId)).status).toBe('stopped');
    // The window saw the end though the tutor was not on screen: the palette offers 튜터 보기 (the control) and no 답 중지.
    await runMenuCommand(app, 'app.palette');
    await page.getByTestId('palette-input').fill('튜터');
    await expect(page.locator('[data-testid="palette-item"][data-command-id="view.inspectorTutor"]')).toBeVisible();
    await expect(page.locator('[data-testid="palette-item"][data-command-id="tutor.stop"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
  } finally {
    await app.close();
  }
});

test('보내지 않기: the question that waited is a draft to edit again, and nothing is sent when the other answer ends', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await tutorFakeScript(app, 'slow');
    await sendFromComposer(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'streaming');
    await expect.poll(() => prompts(app)).toBe(1);
    const [first] = await answersOf(page, itemId);
    await tutorFakeScript(app, 'answer');
    await page.getByTestId('tutor-new-session').click();
    await sendFromComposer(page, '다음 질문입니다.');
    await expect(page.getByTestId('tutor-waiting')).toBeVisible();
    await page.getByTestId('tutor-dont-send').click();
    await expect(page.getByTestId('tutor-waiting')).toHaveCount(0);
    const box = composerInput(page);
    await expect(box).toBeFocused();
    await expect(box).not.toHaveAttribute('readonly');
    await page.keyboard.insertText(' 고쳐 씁니다.');
    await expect(box).toHaveValue('다음 질문입니다. 고쳐 씁니다.');
    await turnEnded(page, first!.conversationId, first!.tutorMessageId, { timeout: 30_000 });
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    expect(await prompts(app)).toBe(1);
    await expect(box).toHaveValue('다음 질문입니다. 고쳐 씁니다.');
    // The control: ↩ now sends it.
    await box.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-question').locator('.bubble')).toHaveText('다음 질문입니다. 고쳐 씁니다.');
    await expect.poll(() => prompts(app)).toBe(2);
  } finally {
    await app.close();
  }
});

/**
 * The tutor's targets that are too small (spec 8.11, design-spec 8.3 "히트 영역 28 이상(22 작은 버튼은 주변 4 이상 띄움)"): every control
 * in the right panel, the reader's segment, the 세션 pane and an open menu is pressed over 28 × 28 or more, or is a small one — 22 or
 * more each way — with 4 px clear of every other control. A segmented control, a menu, a list, a tree and a grid are one target each,
 * whose segments or rows sit side by side: each member at least 24 high (design-spec 6: a segment cell and a web menu row are 24), a
 * segment 28 or more wide. A cite chip inside a line of text — the answer's, or the quote line of a question's passage — is a link in a
 * sentence, its 18 px keeping the line's 20 (design-spec 2.6): WCAG 2.5.8's inline case, left out unless `inline` (the positive control:
 * those chips are what this finds then); a chip anywhere else is measured. A visually hidden control (a popover's dismiss button for
 * screen readers) is no target.
 */
async function smallTargets(page: Page, opts: { inline?: boolean } = {}): Promise<string[]> {
  await page.mouse.move(0, 0); // no hover tooltip over a control
  return page.evaluate((inline) => {
    const SEL = [
      'button', 'a[href]', 'input:not([type="hidden"]):not([type="radio"])', '[role="button"]', '[role="tab"]', '[role="link"]', '[role="checkbox"]', '[role="switch"]',
      '[role="option"]', '[role="row"]', '[role="treeitem"]', '[role="menuitem"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]', '[role="img"][tabindex="0"]',
      'label:has(input[type="radio"])',
    ].join(', ');
    const MEMBER = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="row"], [role="treeitem"]';
    const roots = [...document.querySelectorAll('[data-testid="inspector-panel"], [data-testid="reader-nav"], [data-testid="reader-sessions"], .menu-popover, [data-small-target-probe]')];
    const clipped = (el: Element) => {
      for (let a: Element | null = el; a !== null; a = a.parentElement) if (getComputedStyle(a).clipPath !== 'none') return true;
      return false;
    };
    // The part of a target its scrolling ancestors let be seen: a control scrolled out of its list is neither pressed nor near anything there
    // (a 684-high window scrolled the first answer's 답 복사 under the panel's head; Mac-window mode).
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect();
      let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (let a = el.parentElement; a !== null; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const c = a.getBoundingClientRect();
        box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
      }
      return box;
    };
    const inView = (el: Element) => {
      const v = seen(el);
      return v.right - v.left > 0.5 && v.bottom - v.top > 0.5;
    };
    const shown = (el: Element) => el.getClientRects().length > 0 && el.closest('[inert], .visually-hidden') === null && !clipped(el) && inView(el);
    const inLine = (el: Element) => el.matches('.cite') && el.closest('[data-testid="tutor-answer-text"], .bubble-passage') !== null;
    const targets = [...new Set(roots.flatMap((r) => [...r.querySelectorAll<HTMLElement>(SEL)]))].filter(shown).filter((el) => inline || !inLine(el));
    const groupOf = (el: Element) => (el.matches(MEMBER) ? el.closest('[role="menu"], [role="listbox"], [role="grid"], [role="tree"], [role="treegrid"]') : null) ?? el.closest('.segmented');
    const group = (el: Element) => groupOf(el) ?? el;
    const name = (el: Element) => `${el.getAttribute('data-testid') ?? el.getAttribute('role') ?? el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)}"`;
    const pressed = (el: Element, x: number, y: number) => {
      const at = document.elementFromPoint(x, y);
      return at !== null && el.contains(at);
    };
    const out: string[] = [];
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      const size = `${Math.round(r.width)}×${Math.round(r.height)}`;
      // A member of a group stands side by side with the others: its own height is its share of the press.
      if (groupOf(el) !== null && (r.height < 23.5 || (el.closest('.segmented') !== null && r.width < 27.5))) {
        out.push(`${name(el)} ${size} (a member under 24 high or a segment under 28 wide)`);
        continue;
      }
      const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
      if ([[cx - 13.5, cy], [cx + 13.5, cy], [cx, cy - 13.5], [cx, cy + 13.5]].every(([x, y]) => pressed(el, x!, y!))) continue;
      if (Math.min(r.width, r.height) < 21.5) {
        out.push(`${name(el)} ${size}`);
        continue;
      }
      const own = seen(group(el));
      for (const o of targets) {
        const g = group(o);
        if (g === group(el) || g.contains(el) || el.contains(g)) continue;
        const b = seen(g);
        const dx = Math.max(0, b.left - own.right, own.left - b.right);
        const dy = Math.max(0, b.top - own.bottom, own.top - b.bottom);
        if (dx < 3.5 && dy < 3.5) out.push(`${name(el)} ${size} within 4 px of ${name(o)}`);
      }
    }
    return out;
  }, opts.inline === true);
}

/**
 * The positive controls for smallTargets' two measured rules, drawn over the panel for one reading and then removed: two 24 px buttons
 * 2 px apart (each within 4 px of the other), and a menu whose rows are 22 high (members under 24).
 */
async function smallTargetProbes(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.setAttribute('data-small-target-probe', '');
    probe.style.cssText = 'position: fixed; left: 40px; top: 40px; z-index: 2147483647; display: flex; gap: 2px; background: white;';
    probe.innerHTML =
      '<button data-testid="probe-a" style="width:24px;height:24px">a</button><button data-testid="probe-b" style="width:24px;height:24px">b</button>' +
      '<div role="menu" style="margin-left:40px"><div role="menuitem" data-testid="probe-row" style="height:22px;width:120px">row</div></div>';
    document.body.append(probe);
  });
  try {
    return await smallTargets(page);
  } finally {
    await page.evaluate(() => document.querySelector('[data-small-target-probe]')?.remove());
  }
}

test('every control of the tutor is a 28 px target or a small one with 4 px clear around it: the chooser, an empty session, a conversation with its notice, a passage and the sent list, the agent menu, a failure, 최신으로, the 세션 pane', async ({}, testInfo) => {
  const s = await atChooser(testInfo, { cli: '2.1.318', adapter: null });
  const { app, page } = s;
  try {
    await textExtraction(app, 'now');
    await textIdle(app);
    // The chooser: Claude Code's row with its command, 명령 복사 and 다시 확인; the fake's row; 다시 찾기 and 시작.
    await expect(claudeRow(page).getByTestId('agent-copy')).toBeVisible();
    await expect(claudeRow(page).getByTestId('agent-recheck')).toBeVisible();
    // The positive controls of the two measured rules first: they are what this finds.
    expect(await smallTargetProbes(page), 'the probes').toEqual(expect.arrayContaining([
      'probe-a "a" 24×24 within 4 px of probe-b "b"', 'probe-b "b" 24×24 within 4 px of probe-a "a"', 'probe-row "row" 120×22 (a member under 24 high or a segment under 28 wide)',
    ]));
    expect(await smallTargets(page), 'the chooser').toEqual([]);
    // 시작 puts the focus in the composer, which starts the fake: its first script is set before.
    await tutorFakeScript(app, 'unverified');
    await page.getByTestId('agent-dev-group').getByTestId('agent-row').click();
    await page.getByTestId('agent-start').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    expect(await smallTargets(page), 'an empty session').toEqual([]);

    // A conversation: tool chips, cites (one not verified, with its notice and 원문 근거로 다시 묻기), 답 복사, the sent-scope line and
    // its list; a passage attached in the composer, its ×; the agent button and 보내기.
    await sendFromComposer(page, '이 장은 무엇을 다루나요?');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    await expect(page.getByTestId('tutor-reground')).toBeVisible();
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    await selectInPage(page, 0, 0, 30);
    await expect(attachedChip(page)).toBeVisible();
    // The chip's row made the column follow its end, past the first question: back in view, and settled, before the click.
    await inViewSettled(page.getByTestId('tutor-question').getByTestId('sent-scope'));
    await page.getByTestId('tutor-question').getByTestId('sent-scope').click();
    await expect(page.getByTestId('sent-scope-list')).toBeVisible();
    expect(await smallTargets(page, { inline: true }), 'the positive control: an inline cite chip is under 22').toEqual(expect.arrayContaining([expect.stringMatching(/^cite-chip "\d+쪽" \d+×18$/)]));
    expect(await smallTargets(page), 'a conversation').toEqual([]);

    // The agent menu open over the composer.
    await page.getByTestId('tutor-agent').click();
    await expect(page.getByTestId('tutor-agent-menu')).toBeVisible();
    expect(await smallTargets(page), 'the agent menu').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tutor-agent-menu')).toHaveCount(0);

    // A failure during the answer: its notice and 다시 보내기.
    await page.getByTestId('passage-remove').click();
    await nextFakeScript(page, app, 'fail-mid');
    await sendFromComposer(page, '도중에 끊길 질문입니다.');
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'failed');
    await expect(page.getByTestId('tutor-resend')).toBeVisible();
    expect(await smallTargets(page), 'a failure').toEqual([]);

    // 최신으로 over a column scrolled up while an answer comes; 중지 in the composer.
    await nextFakeScript(page, app, 'slow');
    await sendFromComposer(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-stop')).toBeVisible();
    const log = page.getByTestId('tutor-log');
    await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 15_000 }).toBeGreaterThan(300);
    await log.evaluate((el) => void (el.scrollTop = 0));
    await expect(page.getByTestId('tutor-latest')).toBeVisible();
    expect(await smallTargets(page), '최신으로 while an answer comes').toEqual([]);
    await page.getByTestId('tutor-stop').click();
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'stopped');

    // The 세션 pane: its segment and the rows.
    await runMenuAccelerator(app, 'reader.showSessions');
    await expect(readerRows(page)).toHaveCount(1);
    expect(await smallTargets(page), 'the 세션 pane').toEqual([]);
  } finally {
    await app.close();
  }
});

test('F6 into the tutor\'s panel and ⌃⌘2 land in the composer\'s text area, on an empty session and in a conversation', async ({}, testInfo) => {
  const { app, page } = await atSession(testInfo);
  try {
    const box = composerInput(page);
    await f6IntoPanel(page);
    await expect(box).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(box).toBeFocused();
    await sendFromComposer(page, '이 장은 무엇을 다루나요?');
    await expect(page.getByTestId('tutor-question')).toBeVisible();
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    await f6IntoPanel(page);
    await expect(box).toBeFocused();
    await runMenuCommand(app, 'view.inspectorInfo');
    await expect(page.getByTestId('tutor-panel')).toHaveCount(0);
    await runMenuCommand(app, 'view.inspectorTutor');
    await expect(box).toBeFocused();
    // In the panel the Tab order goes 새 세션 → the conversation → … → the text area → 자료 더하기 → 영역 붙이기 → the agent button → 보내기/중지.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('add-material')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('attach-region')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tutor-agent')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tutor-send')).toBeFocused();
    await page.getByTestId('tutor-new-session').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tutor-log')).toBeFocused();
  } finally {
    await app.close();
  }
});

// ---- The passage attached to a question, its page mark, and the outline a question carries (spec 5.1, 8.4) ----

const attachedChip = (page: Page) => page.getByTestId('passage-chip');
/** The page mark of the attached passage on page `n` (1-based). */
const pageMark = (page: Page, n: number) => page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-testid="pdf-attached"]`);
/** A selection in the reader's text layer as a person leaves one: the focus out of any field first (a field keeps what was selected before). */
async function selectInPage(page: Page, pageIndex: number, start: number, end: number): Promise<void> {
  await page.evaluate(async ([i, s, e]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(i!, s!, e!);
  }, [pageIndex, start, end] as const);
}
/**
 * Page `pageIndex` scrolled to and settled (drawn at the viewer's zoom, its text layer laid out) with nothing left selected, so nothing of
 * it goes into the basket. It waits for the reader to apply its saved place first: until then the stage is only hidden, and the restore
 * takes a scroll made before it back to page 1. The probe settles a page through a selection, let go here in the same task: no timer runs
 * in between. One left standing can be taken and marked even when the next selection comes within 300 ms: the scroll sets the toolbar's
 * page and zoom fields, their selectionchange arms the reader's 300 ms timer, and that timer reads a selection made just before it fires,
 * ahead of the selection's own selectionchange.
 */
async function pageInPlace(page: Page, pageIndex: number): Promise<void> {
  await expect(page.locator('[data-testid="pdf-scroll"][data-restored]')).toBeAttached();
  await page.evaluate(async (i) => {
    await window.__learnPdf!.selectText(i, 0, 1);
    window.getSelection()!.removeAllRanges();
  }, pageIndex);
}
type Box = { left: number; top: number; right: number; bottom: number };
/** The union of the boxes of `selector` (client px), and of the live selection's text in the page (client px). */
const boxesOf = (page: Page, selector: string): Promise<Box | null> =>
  page.evaluate((sel) => {
    const rs = [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    if (rs.length === 0) return null;
    return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  }, selector);
const selectionBox = (page: Page): Promise<Box | null> =>
  page.evaluate(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const rs: DOMRect[] = [];
    for (const span of document.querySelectorAll('.textLayer span:not(.markedContent)')) {
      const node = span.firstChild;
      if (!node || !range.intersectsNode(node)) continue;
      const piece = document.createRange();
      piece.selectNodeContents(node);
      if (range.compareBoundaryPoints(Range.START_TO_START, piece) > 0) piece.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, piece) < 0) piece.setEnd(range.endContainer, range.endOffset);
      rs.push(...[...piece.getClientRects()].filter((r) => r.width >= 0.5 && r.height >= 0.5));
    }
    if (rs.length === 0) return null;
    return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  });
/** The box (client px) of the text layer's span on page `n` that holds exactly `text`: a line drawn as one text item. */
const spanBox = (page: Page, n: number, text: string): Promise<Box | null> =>
  page.evaluate(([n, text]) => {
    const span = [...document.querySelectorAll(`.page[data-page-number="${n}"] .textLayer span:not(.markedContent)`)].find((el) => el.textContent === text);
    const r = span?.getBoundingClientRect();
    return r && r.width > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
  }, [n, text] as const);
/**
 * The page mark's wash covers the passage — one line of page `n`, drawn as one span — within the anchor spike's 2 pt (at the zoom of the
 * moment), and its bar stands in the margin left of it, as tall as it.
 */
async function expectMarkOn(page: Page, n: number, passage: string, what: string): Promise<void> {
  const sel = `.pdfViewer .page[data-page-number="${n}"] [data-testid="pdf-attached"]`;
  const twoPoints = 2 * (96 / 72) * Number(await page.getByTestId('pdf-viewer').getAttribute('data-scale'));
  // Both read again until they agree: pdf.js hides a text layer while it lays it out again at a new scale.
  await expect.poll(async () => {
    const [got, want] = [await boxesOf(page, `${sel} .attached`), await spanBox(page, n, passage)];
    return got && want ? Math.max(Math.abs(got.left - want.left), Math.abs(got.top - want.top), Math.abs(got.right - want.right), Math.abs(got.bottom - want.bottom)) : `wash ${JSON.stringify(got)}, selection ${JSON.stringify(want)}`;
  }, { message: `the wash covers the passage (${what})` }).toBeLessThanOrEqual(twoPoints);
  const wash = (await boxesOf(page, `${sel} .attached`))!;
  const bar = (await boxesOf(page, `${sel} .attach-bar`))!;
  const rotated = (await page.getByTestId('pdf-viewer').getAttribute('data-rotation')) === '90';
  if (rotated) {
    // A quarter turn clockwise: the page's left margin is above the text.
    expect(bar.bottom, `the bar is above the text (${what})`).toBeLessThan(wash.top);
    expect(Math.abs(bar.left - wash.left), `the bar spans the text (${what})`).toBeLessThanOrEqual(1.5);
  } else {
    expect(bar.right, `the bar is left of the text (${what})`).toBeLessThan(wash.left);
    expect(Math.abs(bar.top - wash.top) + Math.abs(bar.bottom - wash.bottom), `the bar is as tall as the text (${what})`).toBeLessThanOrEqual(1.5);
  }
}

/**
 * The tooltip that shows stands 6 px above the chip (design-spec 6; the mockup anchors it on the whole chip): the chip's own centred on
 * it, ×'s ending at its right edge, over the × it names.
 */
async function expectTooltipOverChip(page: Page, align: 'centre' | 'end' = 'centre'): Promise<void> {
  const [tip, chip] = [(await page.getByRole('tooltip').boundingBox())!, (await attachedChip(page).boundingBox())!];
  expect(Math.abs(chip.y - (tip.y + tip.height) - 6), 'the tooltip is 6 above the chip').toBeLessThanOrEqual(1);
  if (align === 'centre') expect(Math.abs(chip.x + chip.width / 2 - (tip.x + tip.width / 2)), 'the tooltip is centred on the chip').toBeLessThanOrEqual(1);
  else expect(Math.abs(chip.x + chip.width - (tip.x + tip.width)), 'the tooltip ends at the chip\'s right edge, over ×').toBeLessThanOrEqual(2);
}

test('a selection in the reader attaches itself to the next question: one chip of its page, its tooltip and ×, marked on the page through a zoom and a turn; it stays when the page\'s selection goes, × takes it off, and the question carries it', async ({}, testInfo) => {
  const { app, page } = await atSession(testInfo);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const passage = 'We propose a new simple network architecture.';
    const at = (await page.evaluate(() => window.__learnPdf!.pageText(0))).indexOf(passage);
    expect(at, 'page 1 holds the passage').toBeGreaterThanOrEqual(0);
    await expect(attachedChip(page)).toHaveCount(0);
    await selectInPage(page, 0, at, at + passage.length);
    const chip = attachedChip(page);
    await expect(chip.getByTestId('passage-chip-body')).toHaveText(`1쪽 · ${passage}`);
    await expect(chip).not.toHaveAttribute('data-multipage');
    await expect(chip).not.toHaveAttribute('data-long');
    // Marked on its page: one line's wash and the bar in the margin left of it.
    await expect(pageMark(page, 1).locator('.attached')).toHaveCount(1);
    await expect(pageMark(page, 1).locator('.attach-bar')).toHaveCount(1);
    await expectMarkOn(page, 1, passage, '100 %');
    // The tooltip says it goes with the question; × says what it takes off.
    await hoverOver(page, chip.getByTestId('passage-chip-body'));
    await expectTooltipText(page, '질문에 붙은 구간 · 1쪽 — 질문과 함께 보냅니다', 'passage-chip-body');
    await expectTooltipOverChip(page);
    const remove = chip.getByTestId('passage-remove');
    // Drawn 16 square, pressed 28 square (spec 8.11): a point 5 px past its drawn edges, either side, is still the ×.
    const x = (await remove.boundingBox())!;
    expect([Math.round(x.width), Math.round(x.height)]).toEqual([16, 16]);
    for (const [px, py] of [[x.x + x.width + 5, x.y + x.height / 2], [x.x + x.width / 2, x.y - 5], [x.x + x.width / 2, x.y + x.height + 5]] as const) {
      expect(await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest('[data-testid="passage-remove"]') != null, [px, py] as const), `the × at ${px}, ${py}`).toBe(true);
    }
    await expect(remove).toHaveAccessibleName('구간 떼기');
    await expect(remove).toHaveAccessibleDescription('질문에 붙은 구간 · 1쪽 — 질문과 함께 보냅니다');
    await hoverOver(page, remove);
    await expectTooltipText(page, '구간 떼기', 'passage-remove');
    await expectTooltipOverChip(page, 'end');
    await expectNoSeriousA11y(page, 'tutor composer with an attached passage');

    // The page's selection goes (the reader lets go of it once 300 ms pass, as of a keyboard selection): the chip and its mark stay.
    expect(await page.evaluate(() => window.__learnSelection!.hasRange()), 'the reader holds the selection').toBe(true);
    await page.evaluate(() => window.getSelection()!.removeAllRanges());
    await expect.poll(() => page.evaluate(() => window.__learnSelection!.hasRange())).toBe(false);
    await expect(chip).toBeVisible();
    await expect(pageMark(page, 1).locator('.attached')).toHaveCount(1);

    // A zoom and a quarter turn draw the page again: the mark is drawn again for it — already as the page's redraw begins (pdf.js
    // empties the page of all but its canvas and text before it draws), not only once the page is drawn.
    await page.evaluate(() => {
      const w = window as unknown as { __marked: boolean[]; __learnReader: { getState(): { handle: { eventBus(): { on(name: string, fn: (e: { pageNumber: number }) => void): void } } } } };
      w.__marked = [];
      w.__learnReader.getState().handle.eventBus().on('pagerender', (e) => {
        if (e.pageNumber === 1) w.__marked.push(document.querySelector('.page[data-page-number="1"] > [data-testid="pdf-attached"]') !== null);
      });
    });
    await setPdfZoom(page, 2);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __marked: boolean[] }).__marked.length), { message: 'page 1 was drawn again' }).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __marked: boolean[] }).__marked), 'the mark is on the page as its redraw begins').not.toContain(false);
    await expect.poll(() => page.getByTestId('pdf-viewer').getAttribute('data-scale').then(Number)).toBeCloseTo(2, 5);
    await expectMarkOn(page, 1, passage, '200 %');
    await runMenuCommand(app, 'reader.rotateCw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '90');
    await expectMarkOn(page, 1, passage, '200 %, a quarter turn');
    await runMenuCommand(app, 'reader.rotateCcw');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rotation', '0');
    await setPdfZoom(page, 'auto');

    // × is the chip's Tab stop, just before the text area; it takes the chip and its mark off, and the focus goes to the text area.
    await composerInput(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(remove).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(chip).toHaveCount(0);
    await expect(page.locator('[data-testid="pdf-attached"]')).toHaveCount(0);
    await expect(composerInput(page)).toBeFocused();

    // Selected again, and asked with ↩: the question carries it — the prompt's attached block, the quote and its page in the bubble,
    // 붙인 것 확인 over the answer — and the chip and its mark go with it.
    await selectInPage(page, 0, at, at + passage.length);
    await expect(chip).toBeVisible();
    await sendFromComposer(page, '이 문장은 무슨 뜻인가요?');
    const question = page.getByTestId('tutor-question');
    await expect(question.getByTestId('bubble-passage-quote')).toHaveText(passage);
    await expect(question.getByTestId('bubble-passage').getByTestId('cite-chip')).toHaveText('1쪽');
    await expect(chip).toHaveCount(0);
    await expect(page.locator('[data-testid="pdf-attached"]')).toHaveCount(0);
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    // A new session's first question: its answer was drawn as it came (the mark of its first text, made only for a live answer).
    expect(await page.evaluate(() => performance.getEntriesByName('learn:tutor:first-text-paint').length), 'the answer was drawn as it came').toBeGreaterThan(0);
    await expect(page.getByTestId('tutor-answer').getByTestId('tool-chip').first()).toHaveText('붙인 것 확인');
    await expect(question.getByTestId('sent-scope')).toHaveAccessibleName(/^구간\s1\s·\s자료\s1$/);
    const said = promptText((await tutorFakeLog(app)).filter((e) => e.t === 'prompt').at(-1)!);
    expect(said).toContain('The user attached 1 passage to this question, numbered as the user sees them.');
    expect(said).toContain('Passage 1 · page 1:');
    expect(said).toContain(passage);
    await expectNoSeriousA11y(page, 'tutor question sent with an attached passage');
  } finally {
    await app.close();
  }
});

test('a selection across two pages attaches the first page\'s text only, and one over 4,000 characters its first 4,000: the chip\'s tooltip says so on its second line, and that is what goes', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const [text1, text2] = await page.evaluate(async () => [await window.__learnPdf!.pageText(0), await window.__learnPdf!.pageText(1)]);
    const from = text1.indexOf('We propose a new simple network architecture.');
    // From page 1's passage to a few characters into page 2: page 2's text layer drawn first, then the selection made across both.
    await pageInPlace(page, 1);
    await selectInPage(page, 0, from, from + 5);
    await page.evaluate(() => {
      const sel = window.getSelection()!;
      const range = sel.getRangeAt(0).cloneRange();
      const into = document.querySelector('.page[data-page-number="2"] .textLayer span:not(.markedContent)')!.firstChild!;
      range.setEnd(into, 5);
      sel.removeAllRanges();
      sel.addRange(range);
    });
    const chip = attachedChip(page);
    await expect(chip).toHaveAttribute('data-multipage', '');
    await expect(chip.getByTestId('passage-chip-body')).toContainText('1쪽 · We propose a new simple network architecture.');
    await hoverOver(page, chip.getByTestId('passage-chip-body'));
    await expectTooltipText(page, '질문에 붙은 구간 · 1쪽 — 질문과 함께 보냅니다여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다.', 'passage-chip-body');
    await expect(page.getByRole('tooltip').locator('.tooltip-note')).toHaveText('여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다.');
    await expect(pageMark(page, 1).locator('.attached')).not.toHaveCount(0);
    await expect(pageMark(page, 2)).toHaveCount(0);
    await sendFromComposer(page, '이 부분은 무엇을 말하나요?');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    const [first] = await answersOf(page, itemId);
    const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), first!.conversationId);
    if (!thread.ok) throw new Error(`sessions.get: ${thread.code}`);
    const sent = thread.data.messages.find((m) => m.role === 'user')!.passages[0]!;
    expect(sent.pageIndex).toBe(0);
    expect(sent.quote!.startsWith('We propose a new simple network architecture.')).toBe(true);
    // The words as they go: white space folded to single spaces, a line ending with a hyphen joined to the next.
    const fold = (t: string) => t.replace(/(\S-)[ \t]*\n\s*(?=\S)/g, '$1').replace(/\s+/g, ' ').trim();
    expect(fold(text1).endsWith(sent.quote!.slice(-40)), 'it runs to the end of page 1').toBe(true);
    expect(sent.quote).not.toContain(text2.slice(0, 24));

    // All of page 2, longer than 4,000 characters: the first 4,000 go, and the tooltip says that.
    expect(text2.length, 'page 2 is longer than 4,000 characters').toBeGreaterThan(4000);
    await selectInPage(page, 1, 0, text2.length);
    await expect(chip).toHaveAttribute('data-long', '');
    await expect(chip).toHaveAttribute('data-page', '2');
    await expect(chip).not.toHaveAttribute('data-multipage');
    // Page 2 opens with "transduc-" at a line's end: the chip reads "transduc-tion", as the quote and the agent will.
    expect(text2).toContain('transduc-\ntion');
    await expect(chip.getByTestId('passage-chip-body')).toContainText('The dominant sequence transduc-tion models');
    await hoverOver(page, chip.getByTestId('passage-chip-body'));
    await expect(page.getByRole('tooltip').locator('.tooltip-note')).toHaveText('앞 4,000자만 보냅니다.');
    await expect(chip.getByTestId('passage-remove')).toHaveAccessibleDescription('질문에 붙은 구간 · 2쪽 — 질문과 함께 보냅니다 앞 4,000자만 보냅니다.');
    // The mark covers what goes: not the last lines of the page.
    const markBottom = (await boxesOf(page, '.pdfViewer .page[data-page-number="2"] [data-testid="pdf-attached"] .attached'))!.bottom;
    expect(markBottom).toBeLessThan((await selectionBox(page))!.bottom - 5);
    // From the keyboard, × shows the same second line under its name.
    await page.mouse.move(5, 5);
    await composerInput(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(chip.getByTestId('passage-remove')).toBeFocused();
    await expectTooltipText(page, '구간 떼기앞 4,000자만 보냅니다.', 'passage-remove');
    await expectTooltipOverChip(page, 'end');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await sendFromComposer(page, '이 쪽을 요약해 주세요.');
    await expect(page.getByTestId('tutor-question')).toHaveCount(2);
    await expect(page.getByTestId('tutor-answer').last()).toHaveAttribute('data-status', 'complete');
    const again = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), first!.conversationId);
    if (!again.ok) throw new Error(`sessions.get: ${again.code}`);
    const long = again.data.messages.filter((m) => m.role === 'user').at(-1)!.passages[0]!;
    expect(long.pageIndex).toBe(1);
    expect(long.quote).toBe(fold(text2).slice(0, 4000).normalize('NFC'));
    expect(long.quote).toContain('transduc-tion');
  } finally {
    await app.close();
  }
});

test('the chip is held with the question that waits for another session\'s answer: read only like its text, × off; 보내지 않기 gives it back, and the question carries it', async ({}, testInfo) => {
  const { app, page, itemId } = await atSession(testInfo);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    await tutorFakeScript(app, 'slow');
    await sendFromComposer(page, '천천히 답해 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'streaming');
    await expect.poll(() => prompts(app)).toBe(1);
    const [first] = await answersOf(page, itemId);
    await tutorFakeScript(app, 'answer');
    await page.getByTestId('tutor-new-session').click();
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const passage = 'We propose a new simple network architecture.';
    const at = (await page.evaluate(() => window.__learnPdf!.pageText(0))).indexOf(passage);
    await selectInPage(page, 0, at, at + passage.length);
    const chip = attachedChip(page);
    const remove = chip.getByTestId('passage-remove');
    await expect(chip).toBeVisible();
    await expect(remove).toBeEnabled();
    await sendFromComposer(page, '다음 질문입니다.');
    await expect(page.getByTestId('tutor-waiting')).toBeVisible();
    // Held with the question: the text area's read only look, × off — a press takes nothing off.
    await expect(chip).toHaveAttribute('data-held', '');
    await expect(remove).toBeDisabled();
    await remove.click({ force: true });
    await expect(chip).toBeVisible();
    expect(await chip.evaluate((el) => getComputedStyle(el).color)).toBe(await composerInput(page).evaluate((el) => getComputedStyle(el).color));
    await expectNoSeriousA11y(page, 'tutor composer holding its chip with the waiting question');
    // 보내지 않기: the question is a draft again, and the chip is the reader's again.
    await page.getByTestId('tutor-dont-send').click();
    await expect(chip).not.toHaveAttribute('data-held');
    await expect(remove).toBeEnabled();
    await expect(page.getByTestId('tutor-waiting')).toHaveCount(0);
    // Once the other answer has ended, ↩ sends the question with its chip.
    await turnEnded(page, first!.conversationId, first!.tutorMessageId, { timeout: 30_000 });
    await composerInput(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-question').getByTestId('bubble-passage-quote')).toHaveText(passage);
    await expect(chip).toHaveCount(0);
  } finally {
    await app.close();
  }
});

/** The text spans of page `n`, in reading order: their words, where they start in the page text, their boxes (client px). */
const spansOf = (page: Page, n: number) =>
  page.evaluate(async (n) => {
    const text = await window.__learnPdf!.pageText(n - 1);
    let cursor = 0;
    return [...document.querySelectorAll(`.page[data-page-number="${n}"] .textLayer span:not(.markedContent)`)].map((el) => {
      const words = el.textContent ?? '';
      const at = text.indexOf(words, cursor);
      cursor = at + words.length;
      const r = el.getBoundingClientRect();
      return { words, at, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
  }, n);
/** The page mark's boxes on page `n` (client px). */
const markBoxes = (page: Page, n: number, what: 'attached' | 'attach-bar') =>
  page.locator(`.pdfViewer .page[data-page-number="${n}"] [data-testid="pdf-attached"] .${what}`).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }),
  );

test('the page mark stands a bar beside each run of attached lines: one left of each column a passage crosses, none beside lines that do not go', async ({}, testInfo) => {
  const { app, page } = await atSession(testInfo);
  try {
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    // Page 2 (drawn ahead with page 1; a page further on, drawn only once the probe scrolls to it, can stay paused in pdf.js's render
    // queue on a loaded machine): from the middle of column 1's third line from its foot into column 2's second line.
    await pageInPlace(page, 1);
    const spans = await spansOf(page, 2);
    const mid = (Math.min(...spans.map((x) => x.left)) + Math.max(...spans.map((x) => x.right))) / 2;
    const body = spans.slice(1).filter((x) => !x.words.includes('Footnote'));
    const [col1, col2] = [body.filter((x) => x.left < mid), body.filter((x) => x.left >= mid)];
    expect(col1.length, 'page 2 has two columns').toBeGreaterThan(10);
    expect(col2.length, 'page 2 has two columns').toBeGreaterThan(10);
    const from = col1.at(-3)!;
    const to = col2[1]!;
    await selectInPage(page, 1, from.at + 5, to.at + to.words.length - 3);
    await expect(attachedChip(page)).toHaveAttribute('data-page', '2');
    await expect.poll(async () => (await markBoxes(page, 2, 'attach-bar')).length).toBe(2);
    const [bar1, bar2] = (await markBoxes(page, 2, 'attach-bar')).sort((a, b) => a.left - b.left);
    const col1Left = Math.min(...col1.map((x) => x.left));
    const col1Right = Math.max(...col1.map((x) => x.right));
    const col2Left = Math.min(...col2.map((x) => x.left));
    // Column 1's bar in the page's margin, beside its three lines; column 2's in the gutter, beside its two (within the anchors' 2 pt).
    const twoPoints = 2 * (96 / 72) * Number(await page.getByTestId('pdf-viewer').getAttribute('data-scale'));
    expect(bar1!.right).toBeLessThan(col1Left);
    expect(Math.abs(bar1!.top - from.top)).toBeLessThanOrEqual(twoPoints);
    expect(Math.abs(bar1!.bottom - col1.at(-1)!.bottom)).toBeLessThanOrEqual(twoPoints);
    expect(bar2!.left).toBeGreaterThan(col1Right);
    expect(bar2!.right).toBeLessThan(col2Left);
    expect(Math.abs(bar2!.top - col2[0]!.top)).toBeLessThanOrEqual(twoPoints);
    expect(Math.abs(bar2!.bottom - to.bottom)).toBeLessThanOrEqual(twoPoints);

    // Page 1, from "We propose…" on to page 2: the title is read after it (above it), then the columns. No bar runs beside the two
    // sentences before the passage; every washed line has a bar beside it.
    const text1 = await page.evaluate(() => window.__learnPdf!.pageText(0));
    await pageInPlace(page, 1);
    await selectInPage(page, 0, text1.indexOf('We propose'), text1.indexOf('We propose') + 5);
    await page.evaluate(() => {
      const sel = window.getSelection()!;
      const range = sel.getRangeAt(0).cloneRange();
      range.setEnd(document.querySelector('.page[data-page-number="2"] .textLayer span:not(.markedContent)')!.firstChild!, 5);
      sel.removeAllRanges();
      sel.addRange(range);
    });
    // The selections before it stay in the basket: the one just made is the last chip.
    await expect(attachedChip(page).last()).toHaveAttribute('data-multipage', '');
    await expect.poll(async () => (await markBoxes(page, 1, 'attach-bar')).length).toBeGreaterThan(1);
    const bars = await markBoxes(page, 1, 'attach-bar');
    const washes = await markBoxes(page, 1, 'attached');
    const page1 = await spansOf(page, 1);
    for (const words of ['Attention is all you need.', 'The dominant sequence transduction models are based on complex recurrent neural networks.']) {
      const line = page1.find((x) => x.words === words)!;
      const centre = (line.top + line.bottom) / 2;
      expect(bars.filter((b) => b.top <= centre && b.bottom >= centre), `no bar beside "${words.slice(0, 20)}…"`).toEqual([]);
    }
    for (const w of washes) {
      // The nearest bar to its left that spans it is its own column's: no other washed line stands between them.
      const beside = bars.filter((b) => b.right < w.left && b.top <= w.top + 1 && b.bottom >= w.bottom - 1);
      const where = `${Math.round(w.left)}, ${Math.round(w.top)}`;
      expect(beside.length, `a bar beside the washed line at ${where}`).toBeGreaterThan(0);
      const nearest = beside.reduce((a, b) => (b.right > a.right ? b : a));
      expect(washes.filter((o) => o !== w && o.right <= w.left && o.left >= nearest.right && o.bottom > w.top + 1 && o.top < w.bottom - 1), `the bar beside the washed line at ${where} is its own column's`).toEqual([]);
    }
  } finally {
    await app.close();
  }
});

test('the tutor\'s first showing resolves the outline for its questions without the outline pane: long-outline.pdf\'s 300 entries go with the question, with their pages', async ({}, testInfo) => {
  const { app, page } = await launch(...dirs(testInfo), UNSET);
  try {
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, w.getContentSize()[1]!));
    await importPaths(page, [path.join(FIXTURES, 'long-outline.pdf')]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await openItem(page, 'long-outline');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', '6');
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(page.getByTestId('pdf-outline')).toHaveCount(0);
    // The tab's cache has the first 300 entries' pages, the outline pane never shown.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __learnReader: { getState(): { outline: { resolvedUpTo: number; flat: unknown[] } | null } } }).__learnReader.getState().outline))
      .toMatchObject({ resolvedUpTo: 300, flat: { length: 300 } });
    await sendFromComposer(page, '이 자료의 차례를 알려 주세요.');
    await expect(page.getByTestId('tutor-answer')).toHaveAttribute('data-status', 'complete');
    await expect(page.getByTestId('tutor-answer').getByTestId('tool-chip')).toContainText(['목차 확인']);
    const log = await tutorFakeLog(app);
    const call = log.filter((e): e is Extract<typeof e, { t: 'mcp' }> => e.t === 'mcp' && e.method === 'tools/call').find((e) => (e.params as { name?: string }).name === 'get_outline')!;
    const result = (call.result as { result: { structuredContent: { outline: Array<{ depth: number; page: number | null }>; total: number; returned: number; limited: boolean }; content: Array<{ text: string }> } }).result;
    expect(result.structuredContent).toMatchObject({ returned: 300, total: 300, limited: false });
    expect(result.structuredContent.outline).toHaveLength(300);
    expect(result.structuredContent.outline.filter((e) => e.page !== null).length).toBe(300);
    expect(result.structuredContent.outline.slice(0, 5).map((e) => [e.depth, e.page])).toEqual([[0, 1], [1, 1], [1, 1], [1, 1], [1, 1]]);
    expect(result.content[0]!.text).not.toContain('outline still loading');
    await expect(page.getByTestId('pdf-outline')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

// ---- The session list (spec 8.9) ----

const Q_A = '이 장은 무엇을 다루나요?';
const Q_B = '증폭 배율은 어떻게 커지나요?';
/** The application menu's label for a registry command now (main relabels ⌘⌫ by what has the focus). */
async function menuLabel(app: ElectronApplication, id: string): Promise<string | null> {
  const flat = (nodes: MenuNode[]): MenuNode[] => nodes.flatMap((n) => [n, ...flat(n.submenu ?? [])]);
  return flat(await menuSnapshot(app)).find((n) => n.id === id)?.label ?? null;
}
const readerRows = (page: Page) => page.getByTestId('reader-sessions').getByTestId('session-row');
const rowOf = (page: Page, conversationId: string) => page.locator(`[data-testid="session-row"][data-conversation-id="${conversationId}"]`);
/** The question the tutor's conversation starts with: which session it shows. */
const shownQuestion = (page: Page) => page.getByTestId('tutor-question').first().locator('.bubble');

/** Two sessions of paper-100 made by questions — A, then B in a new session, B the tab's — each answer ended. */
async function twoSessions(s: Session & { itemId: string }): Promise<{ a: string; b: string }> {
  const a = await ask(s.page, { itemId: s.itemId, conversationId: null, text: Q_A, reader: READER_41 });
  await turnEnded(s.page, a.conversationId, a.tutorMessageId);
  await expect(shownQuestion(s.page)).toHaveText(Q_A);
  await s.page.getByTestId('tutor-new-session').click();
  await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
  const b = await ask(s.page, { itemId: s.itemId, conversationId: null, text: Q_B, reader: READER_41 });
  await turnEnded(s.page, b.conversationId, b.tutorMessageId);
  await expect(shownQuestion(s.page)).toHaveText(Q_B);
  return { a: a.conversationId, b: b.conversationId };
}

test('the reader\'s 세션 pane (⌥⌘5): the item\'s sessions by day, the tab\'s selected; a row shows its session in the tutor and starts no agent; ↩ names it in place, esc leaves it, and the head shows the name; ⌘⌫ is 세션 삭제 and 실행 취소 brings it back', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  try {
    const { a, b } = await twoSessions(s);
    // The answers are in: the idle fake is closed, and the high-water mark starts again from none.
    await tutorFakeScript(app, 'answer');
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
    await tutorProcesses(app, { resetMax: true });

    // ⌥⌘5, the 보기 menu's 세션 보기 after 목차 보기: the fourth segment and this item's two sessions, under 오늘, newest first.
    const view = (await menuSnapshot(app)).find((m) => m.id === 'menu.view')!.submenu!.filter((n) => n.id !== null).map((n) => n.id);
    expect(view.indexOf('reader.showNotes')).toBe(view.indexOf('reader.showOutline') + 1); // ⌥⌘4 sits between them (M9a)
    expect(view.indexOf('reader.showSessions')).toBe(view.indexOf('reader.showOutline') + 2);
    expect((await menuSnapshot(app)).flatMap((m) => m.submenu ?? []).find((n) => n.id === 'reader.showSessions')).toMatchObject({ label: '세션 보기', accelerator: 'Alt+CmdOrCtrl+5' });
    await runMenuAccelerator(app, 'reader.showSessions');
    await expect(page.getByTestId('reader-nav-sessions')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('reader-nav').locator('.seg')).toHaveText(['썸네일', '목차', '필기', '세션']);
    await expect(page.getByTestId('reader-sessions').getByTestId('session-group')).toHaveCount(1);
    await expect(page.getByTestId('reader-sessions').getByTestId('session-group')).toHaveAttribute('data-label', '오늘');
    await expect(readerRows(page)).toHaveText([Q_B, Q_A]);
    await expect(page.getByTestId('reader-sessions')).toHaveAttribute('role', 'tree');
    await expect(page.getByTestId('reader-sessions')).toHaveAccessibleName('세션');
    // The session the tab's tutor shows is the selected row; no time on a row; the fake agent's sessions say so with their glyph.
    await expect(rowOf(page, b)).toHaveAttribute('aria-selected', 'true');
    await expect(rowOf(page, a)).toHaveAttribute('aria-selected', 'false');
    await expect(readerRows(page).locator('.lucide-flask-conical')).toHaveCount(2);
    await hoverOver(page, rowOf(page, a));
    await expectTooltipText(page, new RegExp(`^${Q_A.replace('?', '\\?')}\\s·\\s오늘\\s오[전후]\\s\\d{1,2}:\\d{2}\\s·\\s가짜\\s에이전트$`), 'session-row');
    // Beside the sidebar, centred on its row: it covers no row or label of the list.
    const tipBox = (await page.getByRole('tooltip').boundingBox())!;
    const rowBox = (await rowOf(page, a).boundingBox())!;
    expect(tipBox.x).toBeGreaterThanOrEqual((await page.locator('#sidebar').boundingBox())!.x + (await page.locator('#sidebar').boundingBox())!.width);
    expect(Math.abs(tipBox.y + tipBox.height / 2 - (rowBox.y + rowBox.height / 2))).toBeLessThanOrEqual(1);
    // The time and the fake mark are the row's description too, for the keyboard and a screen reader.
    await expect(rowOf(page, a)).toHaveAccessibleDescription(/^오늘\s오[전후]\s\d{1,2}:\d{2}\s·\s가짜\s에이전트$/);
    await page.mouse.move(700, 450);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expectNoSeriousA11y(page, 'session pane');

    // A click on a row: the tab's tutor shows that session; the row is selected; no agent starts.
    await rowOf(page, a).click();
    await expect(rowOf(page, a)).toHaveAttribute('aria-selected', 'true');
    await expect(shownQuestion(page)).toHaveText(Q_A);
    await expect(rowOf(page, a)).toBeFocused();
    // ↑ selects the row above it, and the tutor follows; the keyboard cursor resting there shows the row's tooltip too.
    await page.keyboard.press('ArrowUp');
    await expect(rowOf(page, b)).toBeFocused();
    await expect(rowOf(page, b)).toHaveAttribute('aria-selected', 'true');
    await expect(shownQuestion(page)).toHaveText(Q_B);
    await expectTooltipText(page, new RegExp(`^${Q_B.replace('?', '\\?')}\\s·\\s오늘`), 'session-row');

    // ↩ names the row in place: its name, selected; esc leaves the name as it was and gives the row the focus back.
    await page.keyboard.press('Enter');
    const field = page.getByTestId('session-name-input');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(Q_B);
    await expect(field).toHaveAccessibleName('세션 이름');
    expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, Q_B.length]);
    await expectNoSeriousA11y(page, 'session pane, a row named in place');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(rowOf(page, b)).toBeFocused();
    await expect(rowOf(page, b)).toHaveText(Q_B);
    // ↩, a new name, ↩: the row and the tutor's head say it, the head over the time it started.
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await page.keyboard.insertText('증폭 배율 정리');
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    await expect(rowOf(page, b)).toHaveText('증폭 배율 정리');
    await expect(rowOf(page, b)).toBeFocused();
    const head = page.getByTestId('tutor-session-head');
    await expect(head.locator('.t')).toHaveText('증폭 배율 정리');
    await expect(head.locator('.m')).toHaveText(/^오늘 오[전후] \d{1,2}:\d{2}$/);
    const list = await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), s.itemId);
    expect(list.ok && list.data.map((x) => [x.id, x.title, x.renamed])).toEqual([[b, '증폭 배율 정리', true], [a, Q_A, false]]);

    // Selecting, naming: no agent ran. The composer's focus starts one (the count is live).
    expect((await tutorProcesses(app)).max).toBe(0);
    await composerInput(page).focus();
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(1);
    await expect.poll(() => menuLabel(app, 'item.trash')).toBe('휴지통으로 이동');
    expect(await menuItemEnabled(app, 'item.trash')).toBe(false); // the reader's ⌘⌫ needs a session row with the focus

    // ⌘⌫ on the focused row is 세션 삭제: it goes at once; the tab's tutor is on a new empty session, the focus on the next row.
    await rowOf(page, b).click();
    await expect.poll(() => menuLabel(app, 'item.trash')).toBe('세션 삭제');
    await runMenuAccelerator(app, 'item.trash');
    const toast = page.getByTestId('session-undo');
    await expect(toast).toContainText('세션을 삭제했습니다');
    await expect(toast.getByTestId('undo-action')).toHaveText('실행 취소');
    // The toast stands beside the tutor, 16 from its slot, over the reader — never over the composer's agent button or 보내기.
    const box = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!;
    const [region, slot] = [await box(page.locator('[data-pane="toasts"]')), await box(page.getByTestId('inspector-panel'))];
    expect(Math.round(slot.x - (region.x + region.width)), 'the toasts\' right edge, 16 left of the tutor\'s slot').toBe(16);
    for (const control of [page.getByTestId('tutor-agent'), page.getByTestId('tutor-send')]) expect((await box(control)).x).toBeGreaterThanOrEqual(region.x + region.width);
    await expect(rowOf(page, b)).toHaveCount(0);
    await expect(readerRows(page)).toHaveText([Q_A]);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(rowOf(page, a)).toBeFocused();
    await expect(rowOf(page, a)).toHaveAttribute('aria-selected', 'false');
    // 실행 취소: the session is back in the list and in the tab that showed it.
    await toast.getByTestId('undo-action').click();
    await expect(readerRows(page)).toHaveText(['증폭 배율 정리', Q_A]);
    await expect(rowOf(page, b)).toHaveAttribute('aria-selected', 'true');
    await expect(shownQuestion(page)).toHaveText(Q_B);
  } finally {
    await app.close();
  }
});

/** The sessions of the library as main lists them (sessions.recent), each with the cites its answers carry: what a backup must keep. */
async function sessionFacts(page: Page): Promise<Array<{ item: string; title: string; renamed: boolean; messages: number; cites: number }>> {
  return page.evaluate(async () => {
    const recent = await window.learn.sessions.recent();
    if (!recent.ok) throw new Error(`sessions.recent: ${recent.code}`);
    const out: Array<{ item: string; title: string; renamed: boolean; messages: number; cites: number }> = [];
    for (const g of recent.data.groups) {
      for (const s of g.sessions) {
        const thread = await window.learn.sessions.get({ conversationId: s.id });
        if (!thread.ok) throw new Error(`sessions.get: ${thread.code}`);
        out.push({ item: g.item.title, title: s.title, renamed: s.renamed, messages: thread.data.messages.length, cites: thread.data.messages.reduce((n, m) => n + m.sources.length, 0) });
      }
    }
    return out;
  });
}

test('the library\'s 세션 section: the items talked about last, each with its newest sessions; a row\'s menu names it and deletes it; a row opens its item\'s tab on that session; a new run keeps them, and a backup restored holds the same sessions and cites (AC15)', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  let before: Awaited<ReturnType<typeof sessionFacts>> = [];
  try {
    const { a, b } = await twoSessions(s);
    await runMenuCommand(app, 'view.inspectorInfo');
    await backFromReader(page);
    // Under the collections (none here: under their hint), its own label, the item a label line, its sessions under it, newest first.
    const section = page.getByTestId('library-sessions');
    await expect(section.locator('.section-label')).toHaveText('세션');
    await expect(section.getByTestId('session-item-line')).toHaveText(['paper-100']);
    await expect(section.getByTestId('session-item-line')).toHaveAttribute('aria-hidden', 'true');
    await expect(section.getByTestId('session-group')).toHaveAccessibleName('paper-100');
    await expect(section.getByTestId('session-row')).toHaveText([Q_B, Q_A]);
    expect((await section.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByTestId('sidebar-hint').boundingBox())!.y);
    await expectNoSeriousA11y(page, 'library session section');

    // A row's menu: 이름 바꾸기 · 내보내기… · — · 세션 삭제 with its ⌘⌫; 이름 바꾸기 names the row in place, here in the library.
    await stubContextMenu(app, '이름 바꾸기');
    await rowOf(page, a).click({ button: 'right' });
    const field = section.getByTestId('session-name-input');
    await expect(field).toBeFocused();
    const [lines] = await recordedPopups(app);
    expect(lines!.map((l) => [l.label, l.type, l.enabled])).toEqual([['이름 바꾸기', 'normal', true], ['내보내기…', 'normal', true], ['', 'separator', true], ['세션 삭제', 'normal', true]]);
    await page.keyboard.insertText('6장 요약');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, a)).toHaveText('6장 요약');
    await expect(section.getByTestId('session-row')).toHaveText([Q_B, '6장 요약']); // a rename is no talk: the order stays
    // 세션 삭제 from its menu: at once, with 실행 취소.
    await stubContextMenu(app, '세션 삭제');
    await rowOf(page, b).click({ button: 'right' });
    await expect(page.getByTestId('session-undo')).toContainText('세션을 삭제했습니다');
    await expect(section.getByTestId('session-row')).toHaveText(['6장 요약']);
    await page.getByTestId('session-undo').getByTestId('undo-action').click();
    await expect(section.getByTestId('session-row')).toHaveText([Q_B, '6장 요약']);

    // A row opens its item's tab on that session: the right panel in its tutor mode.
    await rowOf(page, b).click();
    await expect(page.getByTestId('pdf-viewer')).toBeVisible();
    await expect(page.getByTestId('inspector')).toHaveAttribute('data-mode', 'tutor');
    await expect(shownQuestion(page)).toHaveText(Q_B);
    await runMenuCommand(app, 'reader.showSessions');
    await expect(rowOf(page, b)).toHaveAttribute('aria-selected', 'true');
    before = await sessionFacts(page);
    expect(before).toEqual([
      { item: 'paper-100', title: Q_B, renamed: false, messages: 2, cites: 2 },
      { item: 'paper-100', title: '6장 요약', renamed: true, messages: 2, cites: 2 },
    ]);
  } finally {
    await app.close();
  }

  // A new run: the tab is on a new empty session; the pane still lists both, with their names and cites.
  const next = await launch(...dirs(testInfo), UNSET);
  const backups = testInfo.outputPath('backups');
  fs.mkdirSync(backups, { recursive: true });
  let restored = '';
  try {
    await expect(next.page.getByTestId('item-row').or(next.page.getByTestId('pdf-viewer')).first()).toBeVisible();
    if ((await next.page.getByTestId('pdf-viewer').count()) === 0) await openItem(next.page, 'paper-100');
    await expect(next.page.getByTestId('tutor-empty')).toBeVisible();
    await expect(next.page.getByTestId('reader-sessions').getByTestId('session-row')).toHaveText([Q_B, '6장 요약']);
    expect(await sessionFacts(next.page)).toEqual(before);
    // 백업 만들기…, then 백업에서 복원… into a folder of its own: the restored library's counts are the backup's (its sheet has no issue).
    await backFromReader(next.page);
    await stubFolderPicker(next.app, backups);
    await closeSheet(await expectWindow(next.app, 'sheet', () => runMenuCommand(next.app, 'file.backup')), 'Enter');
    const [backup] = fs.readdirSync(backups).filter((n) => n.startsWith('Learn 백업'));
    const into = testInfo.outputPath('restored');
    fs.mkdirSync(into, { recursive: true });
    await stubFolderPicks(next.app, [path.join(backups, backup!), into]);
    const sheet = await expectWindow(next.app, 'sheet', () => runMenuCommand(next.app, 'file.restore'));
    await expect(sheet.getByTestId('restore-badge')).toHaveAttribute('data-tone', 'success');
    await expect(sheet.getByTestId('restore-issues')).toHaveCount(0);
    const [made] = fs.readdirSync(into).filter((n) => n.startsWith('Learn 복원'));
    restored = path.join(into, made!);
    await closeSheet(sheet, 'Escape');
  } finally {
    await next.app.close();
  }
  const third = await launch(restored, testInfo.outputPath('userdata-restored'), UNSET);
  try {
    await expect(third.page.getByTestId('app-ready')).toBeAttached();
    expect(await sessionFacts(third.page)).toEqual(before);
  } finally {
    await third.app.close();
  }
});

test('영구 삭제… says how many tutor sessions go with the items, as main counts them: one item\'s, several items\', the emptied trash\'s; a deleted session is none of them', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page, itemId } = s;
  const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
  try {
    const asked = await ask(page, { itemId, conversationId: null, text: Q_A, reader: READER_41 });
    await turnEnded(page, asked.conversationId, asked.tutorMessageId);
    const [outline] = await importPaths(page, [path.join(FIXTURES, 'long-outline.pdf')]);
    const seeded = await seedSessions(app, { itemId: outline!.id, sessions: 3, messagesPerSession: 2, citationsPerAnswer: 1 });
    expect(await page.evaluate((id) => window.learn.sessions.delete({ conversationId: id }), seeded.conversationIds[0]!)).toMatchObject({ ok: true });
    await backFromReader(page);
    await trashItems(page, [itemId, outline!.id]);
    await specialRow(page, 'trash').click();
    // One item: its sessions.
    await rowByTitle(page, 'paper-100').click();
    const one = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'item.trash'));
    await expect(one.getByTestId('purge-text')).toHaveText('되돌릴 수 없습니다. 라이브러리 안의 사본도 지웁니다. 외부 연결 원본은 지우지 않습니다. 이 자료의 세션 1개도 함께 지웁니다.');
    await closeSheet(one, 'Escape');
    // Several: the items that have sessions, and their live sessions (the deleted one is gone already).
    await rowByTitle(page, 'long-outline').click({ modifiers: [MOD] });
    const several = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'item.trash'));
    await expect(several.getByTestId('purge-title')).toHaveText('자료 2개를 영구히 삭제하겠습니까?');
    await expect(several.getByTestId('purge-text')).toContainText('자료 2개의 세션 3개도 함께 지웁니다.');
    await closeSheet(several, 'Escape');
    // 휴지통 비우기…: the trash's items' sessions; once it is emptied there are none left, and the library has no 세션 section.
    const empty = await expectWindow(app, 'sheet', () => runMenuCommand(app, 'trash.empty'));
    await expect(empty.getByTestId('purge-text')).toHaveText('자료 2개를 영구히 지웁니다. 되돌릴 수 없습니다. 외부 연결 원본은 지우지 않습니다. 휴지통에 있는 자료의 세션 3개도 함께 지웁니다.');
    await clickToCloseSheet(empty, empty.getByTestId('purge-confirm'));
    await expect(page.getByTestId('purge-done').last()).toHaveText('휴지통을 비웠습니다');
    expect(await page.evaluate(async () => (await window.learn.sessions.recent()).ok)).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const r = await window.learn.sessions.recent();
      return r.ok ? r.data.groups.length : -1;
    })).toBe(0);
    await expect(page.getByTestId('library-sessions')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the 세션 pane with no session says where they come from; older sessions are under their own day, newest first; a long name keeps one line and ends in an ellipsis', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page, itemId } = s;
  try {
    await runMenuCommand(app, 'reader.showSessions');
    const empty = page.getByTestId('reader-sessions-empty');
    await expect(empty.locator('.pe-title')).toHaveText('이 자료의 세션이 없습니다');
    await expect(empty.locator('.pe-text')).toHaveText('튜터에게 질문하면 여기에 생깁니다.');
    await expect(empty.locator('.lucide-message-square')).toHaveCount(1);
    await expectNoSeriousA11y(page, 'session pane, empty');
    // Three days: today (a long question), yesterday, 2026. 10. 12.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(16, 52, 0, 0);
    const LONG = '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주시고, 그 곱이 실제 세포에서는 왜 그보다 작게 나오는지도 함께 설명해 주세요';
    // Two sessions a day (the hook's notice of several is no question's: the tab stays on its new empty session).
    const OLD = ['그림 6-2는 어떻게 읽나요?', '연습 문제 3번 풀이가 맞는지 봐 주세요'];
    const YESTERDAY = ['6.3절을 다섯 줄로 요약해 주세요', '그림 6-4의 배율을 설명해 주세요'];
    await seedSessions(app, { itemId, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1, startedAt: new Date(2026, 9, 12, 9, 0).toISOString(), questions: OLD });
    await seedSessions(app, { itemId, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1, startedAt: yesterday.toISOString(), questions: YESTERDAY });
    await seedSessions(app, { itemId, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1, questions: [LONG, '짧은 질문'] });
    const groups = page.getByTestId('reader-sessions').getByTestId('session-group');
    await expect(groups).toHaveCount(3);
    expect(await groups.evaluateAll((els) => els.map((e) => e.getAttribute('data-label')))).toEqual(['오늘', '어제', '2026. 10. 12.']);
    await expect(groups.nth(0).locator('.section-label')).toHaveText('오늘');
    await expect(readerRows(page)).toHaveText(['짧은 질문', LONG, YESTERDAY[1]!, YESTERDAY[0]!, OLD[1]!, OLD[0]!]);
    // The labels after the first stand 12 px off the row above them.
    const label2 = (await groups.nth(1).locator('.section-label').boundingBox())!;
    const above = (await readerRows(page).nth(1).boundingBox())!;
    expect(Math.round(label2.y - (above.y + above.height))).toBe(12);
    // The tab's session is the one row selected: none on a new empty session, the one pressed after.
    await expect(page.getByTestId('reader-sessions').locator('[aria-selected="true"]')).toHaveCount(0);
    await readerRows(page).nth(2).click();
    await expect(shownQuestion(page)).toHaveText(YESTERDAY[1]!);
    await expect(page.getByTestId('reader-sessions').locator('[aria-selected="true"]')).toHaveText([YESTERDAY[1]!]);
    const label = readerRows(page).nth(1).locator('.label');
    expect(await label.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace])).toEqual([true, 'ellipsis', 'nowrap']);
    const row = (await readerRows(page).nth(1).boundingBox())!;
    expect(row.height).toBeLessThanOrEqual(32);
    // An older day's tooltip says its time as well as the day its group already names.
    await hoverOver(page, readerRows(page).nth(5));
    await expectTooltipText(page, /^그림 6-2는 어떻게 읽나요\?\s·\s2026\.\s10\.\s12\.\s오전\s9:00\s·\s가짜\s에이전트$/, 'session-row');
    // Wrapped, it is as wide as its longer line: no empty band beside the shorter one.
    const lines = await page.getByRole('tooltip').evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('.tooltip-label')!);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      const tops = [...new Set(rects.map((r) => Math.round(r.top)))];
      const widest = Math.max(...tops.map((t) => {
        const line = rects.filter((r) => Math.round(r.top) === t);
        return Math.max(...line.map((r) => r.right)) - Math.min(...line.map((r) => r.left));
      }));
      const cs = getComputedStyle(el);
      return { count: tops.length, slack: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - widest };
    });
    expect(lines.count).toBe(2);
    expect(Math.abs(lines.slack)).toBeLessThanOrEqual(1);
    // A double-click names a row in place too (the collection rows' grammar); a click elsewhere keeps what was typed, the row where it was.
    await readerRows(page).nth(5).dblclick();
    const field = page.getByTestId('session-name-input');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(OLD[0]!);
    await page.keyboard.insertText('그림 읽기');
    await page.getByTestId('pdf-stage').click();
    await expect(field).toHaveCount(0);
    await expect(readerRows(page).nth(5)).toHaveText('그림 읽기');
  } finally {
    await app.close();
  }
});

test('a session deleted while its answer comes: main stops the answer first, so no answer is left coming — the next question goes at once — and 실행 취소 brings the session back with its answer stopped', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page, itemId } = s;
  try {
    await tutorFakeScript(app, 'slow');
    const asked = await ask(page, { itemId, conversationId: null, text: Q_A, reader: READER_41 });
    await expect(page.getByTestId('tutor-answering')).toBeAttached();
    await runMenuCommand(app, 'reader.showSessions');
    await rowOf(page, asked.conversationId).click();
    await expect.poll(() => menuLabel(app, 'item.trash')).toBe('세션 삭제');
    await runMenuAccelerator(app, 'item.trash');
    await expect(page.getByTestId('session-undo')).toContainText('세션을 삭제했습니다');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await expect(page.getByTestId('tutor-answering')).toHaveCount(0);
    // Nothing is left answering: a question in the new session is not held for another answer.
    await tutorFakeScript(app, 'answer');
    const next = await askViaApi(page, { itemId, conversationId: null, text: Q_B, reader: READER_41 });
    expect('busyWith' in next, 'the next question waited for the deleted session\'s answer').toBe(false);
    if ('busyWith' in next) return;
    await turnEnded(page, next.conversationId, next.tutorMessageId);
    // 실행 취소: the session is back, its answer stopped as 중지 stops one.
    await page.getByTestId('session-undo').getByTestId('undo-action').click();
    await expect(rowOf(page, asked.conversationId)).toHaveCount(1);
    expect((await turnEnded(page, asked.conversationId, asked.tutorMessageId)).status).toBe('stopped');
    await rowOf(page, asked.conversationId).click();
    await expect(shownQuestion(page)).toHaveText(Q_A);
    await expect(page.getByTestId('tutor-ended')).toHaveText('중지함');
  } finally {
    await app.close();
  }
});

test('in a window too narrow for the tutor beside the sidebar, the arrows browse the sessions with the tutor folded — the sidebar and the focus stay — and a click opens the tutor, its conversation taking the focus', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  try {
    const { a, b } = await twoSessions(s);
    await runMenuCommand(app, 'reader.showSessions');
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(980, w.getContentSize()[1]!));
    const shell = page.getByTestId('shell');
    await expect(shell).toHaveAttribute('data-inspector', 'hidden');
    await expect(shell).toHaveAttribute('data-sidebar', 'shown');
    // ↓ from the tab's session: the next row is the tab's session now, the slot stays folded, the sidebar and the focus stay.
    await rowOf(page, b).focus();
    await page.keyboard.press('ArrowDown');
    await expect(rowOf(page, a)).toHaveAttribute('aria-selected', 'true');
    await expect(rowOf(page, a)).toBeFocused();
    await expect(shell).toHaveAttribute('data-sidebar', 'shown');
    await expect(shell).toHaveAttribute('data-inspector', 'hidden');
    await page.keyboard.press('ArrowUp');
    await expect(rowOf(page, b)).toHaveAttribute('aria-selected', 'true');
    await expect(rowOf(page, b)).toBeFocused();
    await expect(shell).toHaveAttribute('data-sidebar', 'shown');
    // A click opens the slot (the side shown last wins, so the sidebar folds) and the conversation column takes the focus.
    await rowOf(page, a).click();
    await expect(shell).toHaveAttribute('data-inspector', 'shown');
    await expect(shell).toHaveAttribute('data-sidebar', 'hidden');
    await expect(shownQuestion(page)).toHaveText(Q_A);
    await expect(page.getByTestId('tutor-log')).toBeFocused();
    // Nothing started an agent on the way.
    expect((await tutorProcesses(app)).count).toBeLessThanOrEqual(1);
  } finally {
    await app.close();
  }
});

test('the library sidebar with the tutor\'s sessions scrolls as one region — 라이브러리, 컬렉션 and 세션 together, the tags pinned under it — the collection tree still a virtual list whose keyboard brings its row into view', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  try {
    const more = await importPaths(page, distinctPdfs(testInfo.outputPath('pdfs'), 4));
    for (const [k, item] of [{ id: s.itemId }, ...more].entries()) {
      await seedSessions(app, { itemId: item.id, sessions: 3, messagesPerSession: 2, citationsPerAnswer: 0, questions: [`${k + 1}번 자료의 첫 질문`, `${k + 1}번 자료의 둘째 질문`, `${k + 1}번 자료의 셋째 질문`] });
    }
    const ids: string[] = [];
    for (const name of ['분자생물학', '통계', '연구 방법', '논문 읽기 모임', '영어 원서', '학회 준비', '세포 신호', '실험 노트']) ids.push(await createCollection(page, name));
    const tag = await createTag(page, '시험 범위');
    await assignTag(page, tag, [s.itemId]);
    await backFromReader(page);
    const section = page.getByTestId('library-sessions');
    await expect(section.getByTestId('session-item-line')).toHaveCount(5);
    await expect(section.getByTestId('session-row')).toHaveCount(15);
    const scroller = page.locator('[data-pane="sidebar"]');
    const tags = page.getByTestId('tag-selector');
    // At the heights the window can have: the macOS runner's display stops the main window at 684 (LEARN_E2E_MAC_WINDOW=1 too),
    // under both.
    const tallest = (await windowReach(app)).height;
    for (const height of new Set([900, 700].map((h) => Math.min(h, tallest)))) {
      await (await mainWindow(app)).evaluate((w, h) => w.setContentSize(1440, h), height);
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(height);
      // One scroll region: the sidebar's own; neither the tree nor the section scrolls inside it.
      const sizes = await page.evaluate(() => {
        const of = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel)!;
          return { scroll: el.scrollHeight, client: el.clientHeight };
        };
        return { outer: of('[data-pane="sidebar"]'), tree: of('[data-testid="sidebar-tree"]'), sessions: of('[data-testid="library-session-tree"]') };
      });
      expect(sizes.outer.scroll, `${height}: the sidebar scrolls`).toBeGreaterThan(sizes.outer.client);
      expect(sizes.tree.scroll - sizes.tree.client, `${height}: the tree does not scroll on its own`).toBeLessThanOrEqual(1);
      expect(sizes.sessions.scroll - sizes.sessions.client, `${height}: the section does not scroll on its own`).toBeLessThanOrEqual(1);
      // Scrolled to the middle: the tags stay where they were, pinned under the scroll region.
      const pinned = (await tags.boundingBox())!;
      await scroller.evaluate((el) => el.scrollTo({ top: (el.scrollHeight - el.clientHeight) / 2 }));
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect((await tags.boundingBox())!.y).toBe(pinned.y);
    }
    // The keyboard in the collection tree: from a row scrolled out of sight, ↑ brings the row it lands on into view.
    await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
    const last = page.getByTestId(`nav-collection-${ids[ids.length - 1]}`);
    await last.click();
    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect.poll(async () => {
      const [row, box] = await Promise.all([last.boundingBox(), scroller.boundingBox()]);
      return row!.y + row!.height <= box!.y;
    }).toBe(true);
    await page.keyboard.press('ArrowUp');
    const landed = page.getByTestId(`nav-collection-${ids[ids.length - 2]}`);
    await expect(landed).toBeFocused();
    await expect.poll(async () => {
      const [row, box] = await Promise.all([landed.boundingBox(), scroller.boundingBox()]);
      return row!.y >= box!.y - 0.5 && row!.y + row!.height <= box!.y + box!.height + 0.5;
    }).toBe(true);
    // Naming the tree's last row: the name field's note goes over the 세션 section under the tree, not cut by the tree's edge.
    await page.keyboard.press('End');
    const lastRow = page.getByTestId(`nav-collection-${ids[5]}`); // 학회 준비, last in name order
    await expect(lastRow).toBeFocused();
    await lastRow.evaluate((el) => el.scrollIntoView({ block: 'center' })); // room under it in the sidebar's scroll area
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rename-input')).toBeFocused();
    await page.getByTestId('rename-input').fill('라'.repeat(201));
    await expectNoteInsideSidebar(page.getByTestId('rename-note'));
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('rename-input')).toHaveCount(0);
    // The tree as tall as its rows is still a virtual list: of 150 more collections it draws those near the window, and the
    // sidebar's scroll brings the rest in.
    await page.evaluate(async () => {
      for (let i = 0; i < 150; i++) {
        const made = await window.learn.collections.create({ name: `과목 ${String(i).padStart(3, '0')}`, parentId: null });
        if (!made.ok) throw new Error(made.code);
      }
    });
    const drawn = page.getByTestId('sidebar-tree').locator('[data-testid^="nav-collection-"]');
    await expect(page.getByTestId('sidebar-tree').getByText('과목 000', { exact: true })).toBeVisible();
    expect(await drawn.count()).toBeLessThan(80);
    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight / 2 }));
    await expect(page.getByTestId('sidebar-tree').getByText('과목 000', { exact: true })).toHaveCount(0);
    expect(await drawn.count()).toBeLessThan(80);
    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect(section.getByTestId('session-row').last()).toBeVisible();
  } finally {
    await app.close();
  }
});

test('the name field keeps a Korean composition\'s ↩ and esc for it and refuses more than 200 characters, saying so; no rename is sent for either', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  try {
    const { b } = await twoSessions(s);
    await runMenuCommand(app, 'reader.showSessions');
    await rowOf(page, b).focus();
    await page.keyboard.press('Enter');
    const field = page.getByTestId('session-name-input');
    await expect(field).toBeFocused();
    const renames = async () => (await ipcCalls(app))['sessions:rename'] ?? 0;
    const before = await renames();
    // ↩ and esc while a composition is open belong to it (isComposing, keyCode 229).
    for (const key of ['Enter', 'Escape']) {
      await field.evaluate((el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, keyCode: 229, isComposing: true, bubbles: true, cancelable: true })), key);
      await expect(field).toBeFocused();
    }
    await field.fill('가'.repeat(201));
    await expect(page.getByTestId('session-name-note')).toHaveText('세션 이름은 200자까지 쓸 수 있습니다.');
    await expectNoteInsideSidebar(page.getByTestId('session-name-note'));
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('가'.repeat(201));
    // The positive control on the same path: a name that fits is sent.
    await field.fill('가'.repeat(200));
    await expect(page.getByTestId('session-name-note')).toHaveCount(0);
    expect(await renames()).toBe(before);
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    await expect(rowOf(page, b)).toHaveText('가'.repeat(200));
    expect(await renames()).toBe(before + 1);
    // At the narrowest sidebar the note wraps inside it.
    await dragSidebarTo(page, 181);
    await rowOf(page, b).focus();
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await field.fill('나'.repeat(201));
    await expectNoteInsideSidebar(page.getByTestId('session-name-note'));
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the 세션 pane says when the list could not be read, and 다시 시도 reads it again', async ({}, testInfo) => {
  const s = await atSession(testInfo);
  const { app, page } = s;
  try {
    // main's answer to the list: a failure once, then an empty list.
    await app.evaluate(({ ipcMain }) => {
      let calls = 0;
      ipcMain.removeHandler('sessions:list');
      ipcMain.handle('sessions:list', () => (calls++ === 0 ? { ok: false, code: 'INTERNAL', message: '라이브러리를 읽지 못했습니다.', retryable: false } : { ok: true, data: [] }));
    });
    await runMenuCommand(app, 'reader.showSessions');
    const failed = page.getByTestId('reader-sessions-failed');
    await expect(failed.locator('.pe-title')).toHaveText('세션 목록을 불러오지 못했습니다');
    await expect(failed.locator('.pe-text')).toHaveText('라이브러리를 읽지 못했습니다.');
    await expectNoSeriousA11y(page, 'session pane, the read failed');
    await page.getByTestId('reader-sessions-retry').click();
    await expect(page.getByTestId('reader-sessions-empty')).toBeVisible();
    await expect(failed).toHaveCount(0);
  } finally {
    await app.close();
  }
});


/** Main's answer of this channel comes `ms` after it was read: a state the window shows is one main has already left (the read ran, then the write and its notice came). */
async function answerLate(app: ElectronApplication, channel: string, ms: number): Promise<void> {
  await app.evaluate(({ ipcMain }, input) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => Promise<unknown>> })._invokeHandlers;
    const original = handlers.get(input.channel)!;
    ipcMain.removeHandler(input.channel);
    ipcMain.handle(input.channel, async (...a) => {
      const answer = await original(...(a as [unknown, unknown]));
      await new Promise((resolve) => setTimeout(resolve, input.ms));
      return answer;
    });
  }, { channel, ms });
}

for (const late of [false, true]) {
  test(`P-54: a session made while the 세션 pane's first read is on its way is in the list once that read ends${late ? ' (the read\'s answer held 1.5 s after main read it)' : ' (positive control: no hold)'}`, async ({}, testInfo) => {
    const s = await atSession(testInfo);
    const { app, page } = s;
    try {
      if (late) await answerLate(app, 'sessions:list', 1500);
      // The pane's first read starts as it is drawn (nothing read this item's list before) ...
      await runMenuCommand(app, 'reader.showSessions');
      if (late) await expect.poll(async () => (await ipcCalls(app))['sessions:list'] ?? 0, { message: 'main has read the first list' }).toBe(1);
      // ... and a session is made by another path while it runs.
      const a = await ask(page, { itemId: s.itemId, conversationId: null, text: Q_A, reader: READER_41 });
      await turnEnded(page, a.conversationId, a.tutorMessageId);
      await expect(readerRows(page)).toHaveText([Q_A], { timeout: 15_000 });
      await expectNoSeriousA11y(page, 'the session pane after a notice that came during its first read');
    } finally {
      await app.close();
    }
  });
}
