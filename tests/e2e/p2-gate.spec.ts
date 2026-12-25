// P2 게이트 (M9 spec 1.3 G1, 20.2, 20.3; AC06, AC15): a PDF and a video with its subtitles are annotated, the app is killed (SIGKILL) and started again twice,
// the tutor is asked about sentences of the video (the fake agent, T1b's basket), its time chip and the memo go to their times, the library finds the PDF by the
// words of its note, and the library is backed up and restored into an empty folder with the same notes, cards and pictures. Every step asserts what the user sees
// and what the library holds; every wait is for a state.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { annotationImage, annotationSaves, annotationSnapshot, cardRows, waitSaved } from './annotation-helpers';
import {
  FIXTURES, backFromReader, clickToCloseSheet, expectWindow, hardKill, importPaths, launch, libraryTab, mainWindow, openItem, relaunchRequested, rowByTitle, runMenuAccelerator,
  runMenuCommand, selectRows, showItemPanel, stubFolderPicker, stubFolderPicks, textExtraction, textIdle, tutorFakeLog, tutorFakeScript, videoReady, videoState,
} from './helpers';
import { consentAndChoose, importRecording, promptText } from './tutor-helpers';

const PAPER = path.join(FIXTURES, 'paper-100.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const UNSET = { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null } as const;
/** Words only the PDF's note and the video's memo hold (neither is in a title or a page), so the library finds one item by each. */
const NOTE_TEXT = '삼투압노트 시험에 나옴';
const MEMO_TEXT = '도식메모 강의 요약';
const CARD_TEXT = '화살표가 가리키는 막단백질';
const ARROW: Array<[number, number]> = [[0.2, 0.3], [0.55, 0.6], [0.82, 0.35]];
const BACKUP = /^Learn 백업 \d{4}-\d{2}-\d{2} \d{4}( \d+)?$/;
const RESTORED = /^Learn 복원 \d{4}-\d{2}-\d{2} \d{4}( \d+)?$/;

test.beforeAll(() => {
  for (const f of [PAPER, LECTURE, LECTURE_KO]) if (!fs.existsSync(f)) throw new Error(`fixture missing: ${f} — run \`pnpm fixtures\``);
});

interface Drawn { id: string; type: string; box: { left: number; top: number; right: number; bottom: number } }
type Hook = {
  drawn?(pageIndex: number): Drawn[];
  state?(itemId: string): { loaded: boolean; save: { unsaved: number; state: string }; tool: string };
  framePaths?: () => { box: { left: number; top: number; width: number; height: number }; strokes: Array<Array<[number, number]>> } | null;
};
const drawnOn = (page: Page, pageIndex: number) => page.evaluate((i) => (window as unknown as { __learnAnnotations: Hook }).__learnAnnotations.drawn!(i), pageIndex);
const stateOf = (page: Page, itemId: string) => page.evaluate((id) => (window as unknown as { __learnAnnotations: Hook }).__learnAnnotations.state!(id), itemId);
const pageBox = (page: Page, n: number) => page.locator(`.pdfViewer .page[data-page-number="${n}"]`).boundingBox();
const timeMs = async (page: Page) => (await videoState(page))!.timeMs;

/** Both the tab session and the reading position are stored: a SIGKILL gives no other chance to write them. */
async function positionStored(page: Page, itemId: string, want: (locator: { kind?: string; pageIndex?: number } | null) => boolean): Promise<void> {
  await expect
    .poll(async () => {
      const tabs = await page.evaluate(() => window.learn.settings.get({ key: 'ui.tabs' }));
      const pos = await page.evaluate((id) => window.learn.reader.getPosition({ itemId: id }), itemId);
      const active = tabs.ok ? (tabs.data as { active: string | null } | null)?.active : null;
      return active === itemId && pos.ok && want((pos.data?.locator ?? null) as { kind?: string; pageIndex?: number } | null);
    }, { message: `the tab session and the position of ${itemId} are stored` })
    .toBe(true);
}

/** A page text span of `words` (first, last word index) as offsets, then selected as the reader's probe selects it. */
async function pick(page: Page, pageIndex: number, words: [number, number]): Promise<void> {
  await page.evaluate(
    async ([p, a, b]) => {
      const text = await window.__learnPdf!.pageText(p!);
      const all = [...text.matchAll(/\S+/g)];
      const first = all[a!]!;
      const last = all[b!]!;
      (document.activeElement as HTMLElement | null)?.blur();
      await window.__learnPdf!.selectText(p!, first.index!, last.index! + last[0].length);
    },
    [pageIndex, words[0], words[1]] as const,
  );
}

/** A drag with the real mouse through window points. */
async function dragThrough(page: Page, pts: Array<[number, number]>): Promise<void> {
  await page.mouse.move(pts[0]![0], pts[0]![1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
}

/** A stroke through points given as shares of the frame surface, one event to each point. */
async function arrowOnFrame(page: Page): Promise<void> {
  const box = (await page.getByTestId('frame-surface').boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + x * box.width, box.y + y * box.height] as const;
  await page.mouse.move(...at(ARROW[0]!));
  await page.mouse.down();
  for (const p of ARROW.slice(1)) await page.mouse.move(...at(p), { steps: 1 });
  await page.mouse.up();
}

/** The largest distance, in shares of the frame box as it is now, between the overlay's first stroke and the shares the card keeps. */
async function overlayError(page: Page, points: number[]): Promise<number> {
  const p = await page.evaluate(() => (window as unknown as { __learnAnnotations: Hook }).__learnAnnotations.framePaths?.() ?? null);
  if (!p || p.strokes.length === 0) return Infinity;
  let worst = 0;
  p.strokes[0]!.forEach(([x, y], i) => {
    worst = Math.max(worst, Math.abs((x - p.box.left) / p.box.width - points[2 * i]!), Math.abs((y - p.box.top) / p.box.height - points[2 * i + 1]!));
  });
  return worst;
}

async function seekTo(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => {
    document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.currentTime = t / 1000;
  }, ms);
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!.seeking)).toBe(false);
  await expect.poll(() => timeMs(page)).toBeGreaterThanOrEqual(ms - 50);
}

/** A launch at 1440 × 900 with the tutor's default panel (the tutor of a video needs room for its transcript and composer). */
async function start(lib: string, ud: string) {
  const s = await launch(lib, ud, UNSET);
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  return s;
}

/** "0:11" or "1:02:03" as milliseconds. */
const clock = (text: string): number => {
  const parts = text.trim().split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) throw new Error(`not a clock: ${text}`);
  return parts.reduce((total, n) => total * 60 + n, 0) * 1000;
};

test('P2 gate: annotate a PDF and a video, kill, relaunch, ask, jump, search, back up and restore', async ({}, testInfo) => {
  test.setTimeout(420_000);
  const lib = testInfo.outputPath('library');
  const ud = testInfo.outputPath('userdata');
  const viewer = (page: Page) => page.getByTestId('pdf-viewer');
  let s = await start(lib, ud);
  let killed = false;
  let pdfId = '';
  let videoId = '';
  let pdfRows: Awaited<ReturnType<typeof annotationSnapshot>> = [];
  let videoRows: Awaited<ReturnType<typeof annotationSnapshot>> = [];
  let cardAt = 0;
  let cardPoints: number[] = [];
  let cardSha = '';
  let restored = '';
  try {
    // 1. A PDF and a video with its subtitles come in.
    const [paper] = await importPaths(s.page, [PAPER]);
    const video = await importRecording(s.page, LECTURE, LECTURE_KO);
    pdfId = paper!.id;
    videoId = video.id;

    // 2. On page 3 of the PDF: a highlight (H over a selection), an underline (U), a note (the note tool and its words) and a pen stroke, each saved ("저장됨").
    await openItem(s.page, 'paper-100');
    await expect(viewer(s.page)).toHaveAttribute('data-pages', '100');
    await expect(viewer(s.page)).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(s.page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', /.*/);
    await s.page.waitForFunction(() => (window as unknown as { __learnAnnotations?: Hook }).__learnAnnotations?.drawn !== undefined && window.__learnPdf !== undefined);
    await expect.poll(async () => (await stateOf(s.page, pdfId)).loaded).toBe(true);
    await s.page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(3));
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('3');
    await expect(s.page.locator('.pdfViewer .page[data-page-number="3"]')).toHaveAttribute('data-loaded', 'true');

    const chip = s.page.getByTestId('save-chip').filter({ visible: true });
    let since = (await annotationSaves(s.app)).ok;
    await pick(s.page, 2, [2, 6]);
    await s.page.keyboard.press('h');
    await waitSaved(s.page, s.app, since);
    await expect(chip).toHaveText('저장됨');
    expect((await drawnOn(s.page, 2)).map((d) => d.type)).toEqual(['highlight']);

    since = (await annotationSaves(s.app)).ok;
    await pick(s.page, 2, [20, 24]);
    await s.page.keyboard.press('u');
    await waitSaved(s.page, s.app, since);

    since = (await annotationSaves(s.app)).ok;
    const b = (await pageBox(s.page, 3))!;
    await s.page.getByTestId('pdf-stage').focus();
    await s.page.keyboard.press('n');
    await expect.poll(async () => (await stateOf(s.page, pdfId)).tool).toBe('note');
    await s.page.mouse.click(b.x + b.width - 34, b.y + 120);
    await expect(s.page.getByTestId('annot-pop-note')).toBeFocused();
    await s.page.keyboard.insertText(NOTE_TEXT);
    await waitSaved(s.page, s.app, since);
    await s.page.keyboard.press('Escape');
    await expect(s.page.getByTestId('annot-pop')).toHaveCount(0);

    since = (await annotationSaves(s.app)).ok;
    await s.page.getByTestId('pdf-stage').focus();
    await s.page.keyboard.press('p');
    await expect.poll(async () => (await stateOf(s.page, pdfId)).tool).toBe('pen');
    const wave = Array.from({ length: 6 }, (_, i) => [b.x + 120 + i * 40, b.y + 300 + (i % 2 === 0 ? -24 : 24)] as [number, number]);
    await dragThrough(s.page, wave);
    await waitSaved(s.page, s.app, since);
    await expect.poll(async () => (await stateOf(s.page, pdfId)).save.unsaved).toBe(0);
    await expect(chip).toHaveAttribute('data-state', 'saved');
    await expect(chip).toHaveText('저장됨');

    pdfRows = await annotationSnapshot(s.app, pdfId);
    expect(pdfRows.map((r) => r.type).sort()).toEqual(['highlight', 'ink', 'note', 'underline']);
    expect(pdfRows.every((r) => r.version >= 1), 'each row has its version').toBe(true);
    expect(pdfRows.find((r) => r.type === 'note')!.body).toMatchObject({ text: NOTE_TEXT });
    expect((pdfRows.find((r) => r.type === 'ink')!.body as { points: number[] }).points.length).toBeGreaterThanOrEqual(10);
    expect((await drawnOn(s.page, 2)).map((d) => d.type).sort()).toEqual(['highlight', 'ink', 'note', 'underline']);
    await positionStored(s.page, pdfId, (l) => l?.kind === 'pdf' && l.pageIndex === 2);

    // 3. SIGKILL: the same tab, the same page, the same annotations (ids, versions, bodies) and the same number drawn.
    await hardKill(s.app);
    killed = true;
    s = await start(lib, ud);
    killed = false;
    await expect(s.page.getByTestId('pdf-page-field')).toHaveValue('3');
    await expect(libraryTab(s.page)).not.toHaveAttribute('aria-selected', 'true');
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveAttribute('data-item-id', pdfId);
    await s.page.waitForFunction(() => (window as unknown as { __learnAnnotations?: Hook }).__learnAnnotations?.drawn !== undefined);
    await expect.poll(async () => (await stateOf(s.page, pdfId)).loaded).toBe(true);
    expect(await annotationSnapshot(s.app, pdfId), 'the same annotations: ids, versions, bodies').toEqual(pdfRows);
    await expect.poll(async () => (await drawnOn(s.page, 2)).map((d) => d.type).sort()).toEqual(['highlight', 'ink', 'note', 'underline']);

    // 4. The video at 0:12: a still-frame card, an arrow on it (three normalised points), words; then ⇧⌘M's memo at that time. Each is saved.
    await backFromReader(s.page);
    await openItem(s.page, 'lecture-60s');
    await videoReady(s.page);
    await s.page.waitForFunction(() => (window as unknown as { __learnAnnotations?: Hook }).__learnAnnotations !== undefined);
    await expect.poll(() => s.page.evaluate((id) => (window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { loaded: boolean } | undefined> } } }).__learnAnnotations.getState().items[id]?.loaded, videoId)).toBe(true);
    await seekTo(s.page, 12_000);
    await s.page.getByTestId('reader-nav-memos').click();
    since = (await annotationSaves(s.app)).ok;
    await s.page.getByTestId('video-frame-memo').click();
    await expect(s.page.getByTestId('frame-bar')).toBeVisible();
    await expect(s.page.getByTestId('frame-surface')).toBeVisible();
    await waitSaved(s.page, s.app, since);
    since = (await annotationSaves(s.app)).ok;
    await arrowOnFrame(s.page);
    await waitSaved(s.page, s.app, since);
    since = (await annotationSaves(s.app)).ok;
    await s.page.getByTestId('frame-write').click();
    await expect(s.page.getByTestId('memo-field')).toBeFocused();
    await s.page.keyboard.insertText(CARD_TEXT);
    await s.page.keyboard.press('Enter');
    await waitSaved(s.page, s.app, since);
    await s.page.getByTestId('frame-done').click();
    await expect(s.page.getByTestId('frame-bar')).toHaveCount(0);

    since = (await annotationSaves(s.app)).ok;
    await runMenuAccelerator(s.app, 'video.addMemo');
    await expect(s.page.getByTestId('memo-field')).toBeFocused();
    await s.page.keyboard.insertText(MEMO_TEXT);
    await s.page.keyboard.press('Enter');
    await waitSaved(s.page, s.app, since);
    await expect(s.page.getByTestId('memo-row')).toHaveCount(2);

    videoRows = await annotationSnapshot(s.app, videoId);
    expect(videoRows.map((r) => r.type).sort()).toEqual(['frame', 'memo']);
    const card = videoRows.find((r) => r.type === 'frame')!;
    const memo = videoRows.find((r) => r.type === 'memo')!;
    cardAt = (card.anchor as { startMs: number }).startMs;
    expect(Math.abs(cardAt - 12_000), 'the card is at 0:12').toBeLessThanOrEqual(100);
    expect((memo.anchor as { startMs: number }).startMs, 'the memo is at the playhead').toBe(cardAt);
    expect(memo.body).toMatchObject({ text: MEMO_TEXT });
    const cardBody = card.body as { text: string; strokes: Array<{ points: number[] }> };
    expect(cardBody.text).toBe(CARD_TEXT);
    expect(cardBody.strokes, 'one arrow').toHaveLength(1);
    cardPoints = cardBody.strokes[0]!.points;
    expect(cardPoints, 'of three points, in the frame\'s own 0–1').toHaveLength(6);
    ARROW.forEach(([x, y], i) => {
      expect(Math.abs(cardPoints[2 * i]! - x)).toBeLessThan(0.005);
      expect(Math.abs(cardPoints[2 * i + 1]! - y)).toBeLessThan(0.005);
    });
    const stored = await annotationImage(s.app, card.id);
    expect(stored).toMatchObject({ width: 1280, height: 720 });
    cardSha = stored!.sha256;
    expect(await cardRows(s.app, videoId), 'the frame card is an annotation row; the review-card table is M9b\'s').toEqual([]);
    // The position saved at the card's time, not only the one written at open: the save is throttled, and the relaunch reads what was stored.
    await positionStored(s.page, videoId, (l) => l !== null && (l as { kind?: string; timeMs?: number }).kind === 'video' && Math.abs(((l as { timeMs?: number }).timeMs ?? -1) - cardAt) <= 500);

    // 5. SIGKILL: the same time, the same card and memo, the same stroke, drawn over the frame at the card's time.
    await hardKill(s.app);
    killed = true;
    s = await start(lib, ud);
    killed = false;
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveAttribute('data-item-id', videoId);
    await videoReady(s.page);
    await expect.poll(async () => Math.abs((await timeMs(s.page)) - cardAt), { message: 'the video is where it was left' }).toBeLessThanOrEqual(500);
    expect(await annotationSnapshot(s.app, videoId), 'the same card and memo').toEqual(videoRows);
    expect(await annotationImage(s.app, card.id)).toEqual(stored);
    await s.page.getByTestId('reader-nav-memos').click();
    await expect(s.page.getByTestId('memo-row')).toHaveCount(2);
    await expect(s.page.locator('[data-testid="memo-row"][data-kind="frame"]')).toHaveAttribute('data-at', String(cardAt));
    await expect(s.page.locator('[data-testid="memo-row"][data-kind="memo"]')).toHaveAttribute('data-at', String(cardAt));
    await s.page.locator('[data-testid="memo-row"][data-kind="frame"]').click({ position: { x: 20, y: 8 } });
    await expect.poll(() => overlayError(s.page, cardPoints), { message: 'the same stroke, over the same frame' }).toBeLessThan(0.005);

    // 6. The tutor (the fake agent): sentences 0:11–0:22 of the transcript are attached and asked about; the answer's time chip goes to its time.
    await tutorFakeScript(s.app, 'passages');
    await consentAndChoose(s.page, 'fake');
    await runMenuCommand(s.app, 'view.inspectorTutor');
    await expect(s.page.getByTestId('tutor-empty')).toBeVisible();
    await s.page.getByTestId('reader-nav-transcript').click();
    const cue = (n: number) => s.page.locator(`[data-testid="cue-row"][data-index="${n}"]`);
    const marked = s.page.locator('[data-testid="cue-row"][aria-selected="true"]');
    await cue(3).focus();
    await s.page.keyboard.press('Shift+ArrowDown');
    await s.page.keyboard.press('Shift+ArrowDown');
    await expect(marked).toHaveCount(3);
    await s.page.getByTestId('transcript-attach').click();
    await expect(s.page.getByTestId('passage-chip')).toHaveCount(1);
    await expect(s.page.getByTestId('passage-chip')).toHaveAttribute('data-kind', 'cues');
    await expect(s.page.getByTestId('tutor-input')).toBeFocused();
    await s.page.keyboard.insertText('이 구간에서 무엇을 설명하나요?');
    await s.page.keyboard.press('Enter');
    const answer = s.page.getByTestId('tutor-answer').last();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    const sent = promptText((await tutorFakeLog(s.app)).filter((e) => e.t === 'prompt').at(-1)! as never);
    expect(sent).toMatch(/Passage 1 · 0:11–0:2\d of the recording:/);
    expect(sent).toContain('[0:11] ');
    const timeChip = answer.locator('[data-testid="cite-chip"][data-cite="go"]').first();
    await expect(timeChip).toBeVisible();
    const wanted = clock((await timeChip.getAttribute('data-time'))!);
    expect(Math.abs(wanted - cardAt), 'the chip is not already where the playhead is').toBeGreaterThan(500);
    await timeChip.click();
    await expect.poll(async () => Math.abs((await timeMs(s.page)) - wanted), { message: 'the time chip went to its sentence', timeout: 2_000 }).toBeLessThanOrEqual(500);

    // 7. The memo's row: back to the memo's time.
    await s.page.getByTestId('reader-nav-memos').click();
    await s.page.locator('[data-testid="memo-row"][data-kind="memo"]').click({ position: { x: 20, y: 8 } });
    await expect.poll(async () => Math.abs((await timeMs(s.page)) - cardAt), { message: 'the memo went to its time', timeout: 2_000 }).toBeLessThanOrEqual(500);

    // 8. The library finds the PDF by the words of its note (and the video by those of its memo), and no other item.
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    await backFromReader(s.page);
    const field = s.page.getByTestId('search-field').locator('input');
    await s.page.getByTestId('search-scope').click();
    await s.page.getByRole('menu', { name: '검색 범위' }).getByRole('menuitemradio', { name: '정보와 본문', exact: true }).click();
    await field.fill('삼투압노트');
    await expect(rowByTitle(s.page, 'paper-100')).toBeVisible();
    await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    await showItemPanel(s.app, s.page);
    await selectRows(s.page, ['paper-100']);
    await expect(s.page.getByTestId('matches-section').locator('[data-testid="match-note-row"]')).toHaveCount(1);
    await expect(s.page.getByTestId('matches-section').locator('[data-testid="match-note-row"]').first()).toHaveAccessibleName(/^3쪽 · 필기, .*삼투압노트/);
    await field.fill('도식메모');
    await expect(rowByTitle(s.page, 'lecture-60s')).toBeVisible();
    await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    await field.fill('');

    // 9. 백업 만들기…: the manifest counts what the library holds; 백업에서 복원… into an empty folder.
    const live = { annotations: pdfRows.length + videoRows.length, cards: 0, annotationImages: 1, messageProposals: 0 };
    const backups = path.join(testInfo.outputPath('backups'));
    fs.mkdirSync(backups, { recursive: true });
    await stubFolderPicker(s.app, backups);
    const done = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.backup'));
    await expect(done.getByTestId('backup-title')).toHaveText('백업을 만들었습니다');
    await clickToCloseSheet(done, done.getByTestId('backup-done'));
    const made = fs.readdirSync(backups);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatch(BACKUP);
    const backup = path.join(backups, made[0]!);
    const manifest = JSON.parse(fs.readFileSync(path.join(backup, 'manifest.json'), 'utf8')) as { counts: Record<string, number> };
    expect(manifest.counts).toMatchObject(live);
    for (const k of ['annotations', 'annotationImages', 'cards', 'messageProposals']) expect(manifest.counts, `${k} is a field of the manifest`).toHaveProperty(k);

    const parent = testInfo.outputPath('restores');
    fs.mkdirSync(parent, { recursive: true });
    await stubFolderPicks(s.app, [backup, parent]);
    const result = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.restore'));
    const into = fs.readdirSync(parent);
    expect(into).toHaveLength(1);
    expect(into[0]).toMatch(RESTORED);
    restored = path.join(parent, into[0]!);
    await expect(result.getByTestId('restore-title')).toHaveText('백업을 복원했습니다');
    await expect(result.getByTestId('restore-badge')).toHaveAttribute('data-tone', 'success');
    await expect(result.getByTestId('restore-issues'), 'counts match the manifest: nothing is amiss').toHaveCount(0);
    await clickToCloseSheet(result, result.getByTestId('restore-switch'));
    await expect.poll(() => relaunchRequested(s.app)).toBe(true);
  } finally {
    if (!killed) await s.app.close().catch(() => {});
  }

  // 10. An app on the restored folder, with a profile of its own: the same notes, cards and pictures, and the PDF draws its four marks.
  expect(restored).not.toBe('');
  const second = await start(restored, testInfo.outputPath('userdata-restored'));
  try {
    expect(await annotationSnapshot(second.app, pdfId), 'the PDF\'s annotations').toEqual(pdfRows);
    expect(await annotationSnapshot(second.app, videoId), 'the video\'s memo and card').toEqual(videoRows);
    expect(await cardRows(second.app, videoId)).toEqual([]);
    expect(await annotationImage(second.app, videoRows.find((r) => r.type === 'frame')!.id), 'the card\'s picture is the same bytes').toMatchObject({ sha256: cardSha, width: 1280, height: 720 });
    await openItem(second.page, 'paper-100');
    await second.page.waitForFunction(() => (window as unknown as { __learnAnnotations?: Hook }).__learnAnnotations?.drawn !== undefined);
    await expect(viewer(second.page)).toHaveAttribute('data-rendered', /^[1-9]\d*$/);
    await expect(second.page.getByTestId('pdf-scroll')).toHaveAttribute('data-restored', /.*/);
    await expect.poll(async () => (await stateOf(second.page, pdfId)).loaded).toBe(true);
    await second.page.evaluate(() => (window as unknown as { __learnReader: { getState(): { handle: { goToPage(n: number): void } } } }).__learnReader.getState().handle.goToPage(3));
    await expect.poll(async () => (await drawnOn(second.page, 2)).map((d) => d.type).sort()).toEqual(['highlight', 'ink', 'note', 'underline']);
  } finally {
    await second.app.close();
  }
});
