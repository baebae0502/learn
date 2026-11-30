import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { AgentId } from '../../packages/domain/src/agents';
import type { MessageView, TimeSnapshot, TutorAskAnswer, TutorAskInput } from '../../packages/domain/src/tutor';
import type { FakeLogEntry, FakeScript } from '../../apps/desktop/src/main/tutor/fake-agent/fake-agent';
import type { LearnPdfProbe } from '../../apps/desktop/src/renderer/src/viewers/pdf/anchorProbe';
import { ROOT, tutorFakeScript, tutorProcesses } from './helpers';

declare global {
  interface Window {
    /** The PDF reader's E2E probe (e2e=1 only): attachPassage selects a passage with it. */
    __learnPdf?: LearnPdfProbe;
  }
}

/** The fake agent as the unpackaged build has it (pnpm build). */
const FAKE_ENTRY = path.join(ROOT, 'apps/desktop/out/main/fake-agent.js');
const ADAPTER = '@agentclientprotocol/claude-agent-acp';

/**
 * An npm global install in Claude Code's shape, in `dir`: `bin/claude` prints `cli` as its version (none when null), and the
 * connection tool's package (version `adapter`; none when null) whose `dist/index.js` the `bin/claude-agent-acp` link points
 * at. That entry runs the fake agent as Claude: the isolated environment Learn gives an agent drops LEARN_FAKE_*, so the
 * entry carries the script and the log path in its own text and sets them before it imports the fake. Returns the bin
 * folder (LEARN_AGENT_SEARCH_PATH).
 */
export function installFakeAgents(dir: string, layout: { cli: string | null; adapter: string | null; script?: FakeScript; log?: string }): string {
  if (!fs.existsSync(FAKE_ENTRY)) throw new Error(`installFakeAgents: ${FAKE_ENTRY} is missing — run \`pnpm build\``);
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  if (layout.cli !== null) fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\necho "${layout.cli} (Claude Code)"\n`, { mode: 0o755 });
  if (layout.adapter !== null) {
    const pkg = path.join(dir, 'lib', 'node_modules', ...ADAPTER.split('/'));
    fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: ADAPTER, version: layout.adapter, type: 'module', bin: { 'claude-agent-acp': 'dist/index.js' } }));
    fs.writeFileSync(path.join(pkg, 'dist', 'index.js'), [
      `process.env.LEARN_FAKE_AGENT_AS = 'claude';`,
      `process.env.LEARN_FAKE_AGENT_SCRIPT = ${JSON.stringify(layout.script ?? 'answer')};`,
      ...(layout.log === undefined ? [] : [`process.env.LEARN_FAKE_AGENT_LOG = ${JSON.stringify(layout.log)};`]),
      `await import(${JSON.stringify(pathToFileURL(FAKE_ENTRY).href)});`,
      '',
    ].join('\n'));
    fs.symlinkSync(path.join('..', 'lib', 'node_modules', ...ADAPTER.split('/'), 'dist', 'index.js'), path.join(bin, 'claude-agent-acp'));
  }
  return bin;
}

/**
 * The fake's next script, set while nothing is on its way: the focus let go first (a composer with the focus starts a fake ahead, with
 * the script it has then), and the fake that ended its turn closed, so the next question's start runs `name`.
 */
type PromptEntry = Extract<FakeLogEntry, { t: 'prompt' }>;
/** The text blocks of a logged prompt, one string each: a picture is logged by size and checksum, it has no text. */
export const promptTexts = (entry: PromptEntry): string[] => entry.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : []));
/** The text blocks of a logged prompt, joined by line breaks (P-22). */
export function promptText(entry: PromptEntry): string {
  return promptTexts(entry).join('\n');
}

export async function nextFakeScript(page: Page, app: ElectronApplication, name: FakeScript): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await tutorFakeScript(app, name);
  await expect.poll(async () => (await tutorProcesses(app)).count, { message: `no fake left before "${name}"` }).toBe(0);
}

/** 동의, then the agent chosen — through window.learn.tutor, as the screens will call it; the agent must be ready. */
export async function consentAndChoose(page: Page, agent: AgentId): Promise<void> {
  expect(await page.evaluate(() => window.learn.tutor.consent({ grant: true }))).toMatchObject({ ok: true });
  const report = await page.evaluate(() => window.learn.tutor.agents({ mode: 'cached' }));
  if (!report.ok) throw new Error(`tutor.agents: ${report.code}`);
  const status = agent === 'fake' ? report.data.fake : report.data.agents.find((a) => a.id === agent);
  expect(status, `${agent} in the report`).toMatchObject({ state: 'ready' });
  expect(await page.evaluate((a) => window.learn.tutor.chooseAgent({ agent: a }), agent)).toMatchObject({ ok: true });
}

/** tutor:ask as the composer sends it; a refusal fails the test with its code. */
export async function askViaApi(page: Page, input: TutorAskInput): Promise<TutorAskAnswer> {
  const r = await page.evaluate((i) => window.learn.tutor.ask(i), input);
  if (!r.ok) throw new Error(`tutor.ask: ${r.code}`);
  return r.data;
}

/** The answer once it has ended (complete, failed or stopped), as sessions.get reads it. */
export async function turnEnded(page: Page, conversationId: string, tutorMessageId: string, opts: { timeout?: number } = {}): Promise<MessageView> {
  let last: MessageView | undefined;
  await expect
    .poll(
      async () => {
        const r = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), conversationId);
        if (!r.ok) return `sessions.get: ${r.code}`;
        last = r.data.messages.find((m) => m.id === tutorMessageId);
        return last?.status ?? 'no such answer';
      },
      { message: `the answer ${tutorMessageId} ended`, timeout: opts.timeout ?? 60_000 },
    )
    .toMatch(/^(complete|failed|stopped)$/);
  return last!;
}

/** paper-100.pdf as the reader resolves it: on page 1, 100 pages, its outline of 10 chapters × 3 sections × 2 subsections. */
export const READER_100: TutorAskInput['reader'] = {
  pageIndex: 0,
  pageCount: 100,
  outline: Array.from({ length: 10 }, (_, c) => [
    { title: `Chapter ${c + 1}`, depth: 0, pageIndex: c * 10 },
    ...Array.from({ length: 3 }, (_, s) => [
      { title: `${c + 1}.${s + 1} Section`, depth: 1, pageIndex: c * 10 + s * 3 },
      ...[0, 1].map((u) => ({ title: `${c + 1}.${s + 1}.${u + 1} Subsection`, depth: 2, pageIndex: c * 10 + s * 3 + u })),
    ]).flat(),
  ]).flat(),
  outlineComplete: true,
  outlineTotal: 100,
};

/** A recording's reader as the stage reports it: the time (0 unless given), its length and the track showing. */
export function timeReader(p: { timeMs?: number; durationMs: number; trackId: string | null }): TimeSnapshot {
  return { kind: 'time', timeMs: p.timeMs ?? 0, durationMs: p.durationMs, trackId: p.trackId };
}

/** A minimal JPEG of that size as base64 (SOI, APP0, SOF0, SOS, one byte, EOI): what main checks, not a picture (API-level tests). */
export function jpegOf(width: number, height: number): string {
  const u16 = (n: number): number[] => [n >> 8, n & 0xff];
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, ...u16(4), 0x4a, 0x46,
    0xff, 0xc0, ...u16(11), 8, ...u16(height), ...u16(width), 1, 1, 0x11, 0,
    0xff, 0xda, ...u16(3), 0, 0x00,
    0x7f,
    0xff, 0xd9,
  ]).toString('base64');
}

/** A passage of page 1 attached to the next question; the page's own selection let go (its translation pop-up with it): the chip stays. */
export async function attachPassage(page: Page): Promise<string> {
  await page.waitForFunction(() => window.__learnPdf !== undefined);
  const passage = 'We propose a new simple network architecture.';
  const at = (await page.evaluate(() => window.__learnPdf!.pageText(0))).indexOf(passage);
  expect(at, 'page 1 holds the passage').toBeGreaterThanOrEqual(0);
  await page.evaluate(async ([from, to]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await window.__learnPdf!.selectText(0, from!, to!);
  }, [at, at + passage.length] as const);
  await expect(page.getByTestId('tutor-attached-label')).toHaveText(`1쪽 · ${passage}`);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(page.getByTestId('selection-popup')).toHaveCount(0);
  await expect(page.locator('.pdfViewer .page[data-page-number="1"] [data-testid="pdf-attached"] .attached')).toHaveCount(1);
  return passage;
}

/**
 * An answer's frame held still for its pictures: from the `texts`-th piece of an answer's text on, main's tutor and session events to the
 * window wait (the fake streams on and the answer ends in main; the window shows the turn where it was, and follows everything else, as the
 * theme) until the returned release sends them in order.
 */
export async function holdAnswerAfter(app: ElectronApplication, texts: number): Promise<{ held(): Promise<boolean>; release(): Promise<void> }> {
  await app.evaluate(({ BrowserWindow }, texts) => {
    const contents = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=main'))!.webContents;
    const send = contents.send;
    const queue: Array<[string, unknown[]]> = [];
    let seen = 0;
    let holding = false;
    contents.send = (channel: string, ...args: unknown[]) => {
      if (holding && (channel === 'evt:tutor-turn' || channel === 'evt:sessions-changed')) return void queue.push([channel, args]);
      send.call(contents, channel, ...args);
      if (channel === 'evt:tutor-turn' && (args[0] as { kind?: string } | undefined)?.kind === 'text' && ++seen >= texts) holding = true;
    };
    (globalThis as { __answerHold?: unknown }).__answerHold = {
      held: () => holding,
      release: () => {
        contents.send = send;
        for (const [channel, args] of queue.splice(0)) send.call(contents, channel, ...args);
      },
    };
  }, texts);
  type Hold = { held(): boolean; release(): void };
  return {
    held: () => app.evaluate(() => (globalThis as unknown as { __answerHold: Hold }).__answerHold.held()),
    release: () => app.evaluate(() => (globalThis as unknown as { __answerHold: Hold }).__answerHold.release()),
  };
}
