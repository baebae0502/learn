import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { AgentId } from '../../packages/domain/src/agents';
import type { MaterialSnapshot, MessageView, PassageInput, TimeSnapshot, TutorAskAnswer, TutorAskInput } from '../../packages/domain/src/tutor';
import type { FakeLogEntry, FakeScript } from '../../apps/desktop/src/main/tutor/fake-agent/fake-agent';
import type { LearnPdfProbe } from '../../apps/desktop/src/renderer/src/viewers/pdf/anchorProbe';
import type { Result } from '../../packages/domain/src/result';
import type { TutorProposalInput } from '../../packages/domain/src/proposals';
import type { ProposalView } from '../../packages/domain/src/tutor';
import type { LearnTestHooks } from '../../apps/desktop/src/main/test-hooks';
import { whenFree } from './annotation-helpers';
import { ROOT, importPaths, inMainTurn, tutorFakeScript, tutorProcesses, type HookResult } from './helpers';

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

type PromptEntry = Extract<FakeLogEntry, { t: 'prompt' }>;
/** The text blocks of a logged prompt, one string each: a picture is logged by size and checksum, it has no text. */
export const promptTexts = (entry: PromptEntry): string[] => entry.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : []));
/** The text blocks of a logged prompt, joined by line breaks (P-22). */
export function promptText(entry: PromptEntry): string {
  return promptTexts(entry).join('\n');
}

/**
 * The fake's next script, set while nothing is on its way: the focus let go first (a composer with the focus starts a fake ahead, with
 * the script it has then), and the fake that ended its turn closed, so the next question's start runs `name`. The hook itself waits for a
 * fake still starting (the focus's warm a moment ago, slow on the Mac runner) and closes it once it is ready (closeFakeAhead); the look
 * until no process is left is kept as this helper's own check. A start not spawned yet reads the new script.
 */
export async function nextFakeScript(page: Page, app: ElectronApplication, name: FakeScript): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect
    .poll(async () => {
      await tutorFakeScript(app, name);
      return (await tutorProcesses(app)).count;
    }, { message: `no fake left before "${name}"` })
    .toBe(0);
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

/** tutor:ask for a question that carries passages (and, for a new session, the materials it starts with); a refusal fails the test with its code. */
export function askWithPassages(
  page: Page,
  o: { itemId: string; conversationId: string | null; text: string; passages: PassageInput[]; materials?: string[]; reader: MaterialSnapshot },
): Promise<TutorAskAnswer> {
  return askViaApi(page, { itemId: o.itemId, conversationId: o.conversationId, text: o.text, passages: o.passages, ...(o.materials === undefined ? {} : { materials: o.materials }), reader: o.reader });
}

/** A region passage over a page's rectangle ([left, bottom, right, top] in the page's space) with a minimal JPEG and the text given: what main checks, not a picture. */
export function regionInput(o: {
  itemId: string; revisionId: string; pageIndex: number; rect: [number, number, number, number]; text: string; width: number; height: number; question?: string;
}): PassageInput {
  const [left, bottom, right, top] = o.rect;
  return {
    kind: 'region', itemId: o.itemId, text: o.text, image: { width: o.width, height: o.height, data: jpegOf(o.width, o.height) },
    anchor: { kind: 'pdf', revisionId: o.revisionId, precision: 'region', pageIndex: o.pageIndex, coordinateSpace: 'pdf-user-space', quads: [[left, top, right, top, left, bottom, right, bottom]] },
    ...(o.question === undefined ? {} : { question: o.question }),
  };
}

/** A selected span of a page as the reader reports it (its quote and one quad; main reads neither against the page). */
export function textInput(o: { itemId: string; revisionId: string; pageIndex: number; text: string; question?: string }): PassageInput {
  return {
    kind: 'text', itemId: o.itemId, text: o.text,
    anchor: {
      kind: 'pdf', revisionId: o.revisionId, precision: 'span', pageIndex: o.pageIndex, coordinateSpace: 'pdf-user-space', quads: [[56, 700, 300, 700, 56, 688, 300, 688]],
      text: { quote: { exact: o.text, prefix: '', suffix: '' } },
    },
    ...(o.question === undefined ? {} : { question: o.question }),
  };
}

/** A frame of a recording at `atMs`, as the reader takes it (a minimal JPEG of that size). */
export function frameInput(o: { itemId: string; atMs: number; width?: number; height?: number; question?: string }): PassageInput {
  const width = o.width ?? 1280;
  const height = o.height ?? 720;
  return {
    kind: 'frame', itemId: o.itemId, atMs: o.atMs, decodedWidth: width, decodedHeight: height, image: { width, height, data: jpegOf(width, height) },
    ...(o.question === undefined ? {} : { question: o.question }),
  };
}

/** A recording imported with a subtitle file attached to it: the item, its revision and its track. */
export async function importRecording(page: Page, file: string, subtitles: string): Promise<{ id: string; title: string; revisionId: string; trackId: string }> {
  const [item] = await importPaths(page, [file]);
  const r = await page.evaluate((input) => window.learn.subtitles.attach(input), { itemId: item!.id, paths: [subtitles] });
  if (!r.ok) throw new Error(`subtitles.attach: ${r.code}`);
  expect(r.data.added).toHaveLength(1);
  return { id: item!.id, title: item!.title, revisionId: item!.revisionId, trackId: r.data.added[0]!.assetId };
}

/** The content hash of an item's file (what the text and paragraph hooks are keyed by). */
export async function shaOf(page: Page, itemId: string): Promise<string> {
  const r = await page.evaluate((id) => window.learn.library.detail({ itemId: id }), itemId);
  if (!r.ok) throw new Error(`library.detail: ${r.code}`);
  return r.data.file.sha256;
}

/** An ask that was not made to wait: its ids and the answer once it ended. */
export async function settled(page: Page, a: TutorAskAnswer): Promise<{ conversationId: string; userMessageId: string; tutorMessageId: string; answer: MessageView }> {
  if ('busyWith' in a) throw new Error('the question waited for another answer');
  return { ...a, answer: await turnEnded(page, a.conversationId, a.tutorMessageId) };
}

/** tutor:ask as the call is made, its refusal not thrown: the code, or null when it was taken. */
export async function askRefusal(page: Page, input: TutorAskInput): Promise<string | null> {
  const r = await page.evaluate((i) => window.learn.tutor.ask(i), input);
  return r.ok ? null : r.code;
}

/** A run of a track's cues, by their numbers. */
export function cuesInput(o: { itemId: string; trackId: string; fromCue: number; toCue: number; question?: string }): PassageInput {
  return { kind: 'cues', itemId: o.itemId, trackId: o.trackId, fromCue: o.fromCue, toCue: o.toCue, ...(o.question === undefined ? {} : { question: o.question }) };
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
  // A session that has had several materials puts its letter before the words (the first material's "A"); one material has none.
  await expect(page.getByTestId('passage-chip-body')).toHaveText(new RegExp(`^(?:[A-Z])?1쪽 · ${passage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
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

/**
 * The answer is shown up to the end of the first `marker` in its text, and no further, until the release: main's tutor and session events wait from
 * there. Where `holdAnswerAfter` counts the events (main batches the agent's pieces, so how many make a given text varies from run to run), this holds
 * on the text itself — the event that holds the marker is cut at its end, and the rest of it waits with the events behind it.
 */
export async function holdAnswerAtText(app: ElectronApplication, marker: string): Promise<{ held(): Promise<boolean>; release(): Promise<void> }> {
  await app.evaluate(({ BrowserWindow }, marker) => {
    const contents = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=main'))!.webContents;
    const send = contents.send;
    const queue: Array<[string, unknown[]]> = [];
    let text = '';
    let holding = false;
    contents.send = (channel: string, ...args: unknown[]) => {
      if (holding && (channel === 'evt:tutor-turn' || channel === 'evt:sessions-changed')) return void queue.push([channel, args]);
      const e = args[0] as { kind?: string; append?: string } | undefined;
      if (channel === 'evt:tutor-turn' && e?.kind === 'text' && typeof e.append === 'string') {
        const before = text.length;
        text += e.append;
        const at = text.indexOf(marker);
        if (at >= 0) {
          const end = at + marker.length;
          holding = true;
          const head = e.append.slice(0, end - before);
          const rest = e.append.slice(end - before);
          if (head !== '') send.call(contents, channel, { ...e, append: head }, ...args.slice(1));
          if (rest !== '') queue.push([channel, [{ ...e, append: rest }, ...args.slice(1)]]);
          return;
        }
      }
      send.call(contents, channel, ...args);
    };
    (globalThis as { __textHold?: unknown }).__textHold = {
      held: () => holding,
      release: () => {
        contents.send = send;
        for (const [channel, args] of queue.splice(0)) send.call(contents, channel, ...args);
      },
    };
  }, marker);
  type Hold = { held(): boolean; release(): void };
  return {
    held: () => app.evaluate(() => (globalThis as unknown as { __textHold: Hold }).__textHold.held()),
    release: () => app.evaluate(() => (globalThis as unknown as { __textHold: Hold }).__textHold.release()),
  };
}

/**
 * The window shows a turn where a tool call of `tool` is running: from the notice that the call began (`running`) on, main's tutor and session
 * events wait until the returned release sends them in order, so the chip of the call that is on its way can be seen and shot.
 */
export async function holdAtTool(app: ElectronApplication, tool: string): Promise<{ held(): Promise<boolean>; release(): Promise<void> }> {
  await app.evaluate(({ BrowserWindow }, tool) => {
    const contents = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=main'))!.webContents;
    const send = contents.send;
    const queue: Array<[string, unknown[]]> = [];
    let holding = false;
    contents.send = (channel: string, ...args: unknown[]) => {
      if (holding && (channel === 'evt:tutor-turn' || channel === 'evt:sessions-changed')) return void queue.push([channel, args]);
      send.call(contents, channel, ...args);
      const e = args[0] as { kind?: string; running?: boolean; chip?: { tool?: string } } | undefined;
      if (channel === 'evt:tutor-turn' && e?.kind === 'tool' && e.running === true && e.chip?.tool === tool) holding = true;
    };
    (globalThis as { __toolHold?: unknown }).__toolHold = {
      held: () => holding,
      release: () => {
        contents.send = send;
        for (const [channel, args] of queue.splice(0)) send.call(contents, channel, ...args);
      },
    };
  }, tool);
  type Hold = { held(): boolean; release(): void };
  return {
    held: () => app.evaluate(() => (globalThis as unknown as { __toolHold: Hold }).__toolHold.held()),
    release: () => app.evaluate(() => (globalThis as unknown as { __toolHold: Hold }).__toolHold.release()),
  };
}

/** The proposals stored on an answer as the rows hold them (state, what they made, the anchor's precision), in ordinal order. */
export const proposalRows = (app: ElectronApplication, messageId: string): Promise<HookResult<{ __learnTest: LearnTestHooks }['__learnTest'], 'proposals'>> =>
  whenFree(() => inMainTurn<HookResult<{ __learnTest: LearnTestHooks }['__learnTest'], 'proposals'>>(app, 'proposals', messageId));

/** Whether the library still holds the anchor of that id (a proposal's place, read with proposalRows before its session went). */
export const anchorExists = (app: ElectronApplication, id: string): Promise<boolean> => whenFree(() => inMainTurn<boolean>(app, 'anchorExists', id));

/** tutor:proposal as the card will send it; the refusal is returned, not thrown. */
export function decideViaApi(page: Page, input: TutorProposalInput): Promise<Result<ProposalView>> {
  return page.evaluate((i) => window.learn.tutor.proposal(i), input);
}

/**
 * A tool record of propose on an answer (seedToolRead — E2E and scenes only): its outcome and code, and the material it was of (its key and the
 * revision together, or neither — the repository's rule); the rest empty. Its session is announced.
 */
export function seedProposeRead(app: ElectronApplication, messageId: string, o: { outcome: 'ok' | 'refused' | 'failed'; errorCode: string | null; material?: { key: 'A' | 'B'; revisionId: string } }): Promise<void> {
  const read = {
    tool: 'propose' as const, outcome: o.outcome, revisionId: o.material?.revisionId ?? null, materialKey: o.material?.key ?? null, chunker: null, query: null, places: null, pageFrom: null, pageTo: null,
    msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 0, errorCode: o.errorCode, ms: 1,
  };
  return whenFree(() => inMainTurn<void>(app, 'seedToolRead', messageId, read));
}
