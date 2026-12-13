// M9b's screens (spec 18 M9b ① – ⑤), staged once for two consumers: the tour (visual/tour.spec.ts, its M9b scenes) and the evidence's m9b-shots
// (tests/evidence/m9b-shots.evidence.ts, the Mac window pictures). The shape is m9a-scenes.ts's: a group is one launch, `run` stages each state through
// the real app with the fake agent, asserts it, and hands it to `shoot`, which takes the picture in each theme (the state is asserted again in each
// theme by `check`). M9B_GROUPS are the app's scenes at 1440 × 900 (the tutor at its 380); M9B_EVIDENCE_GROUPS hold the narrow tutor (320 and 380) at
// the window a runner has, for the evidence alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import {
  FIXTURES, displayRoom, importPaths, mainWindow, openItem, recordedPopupPoints, recordedPopups, runMenuCommand, runPalette, setPdfZoom, stubContextMenu, stubSaveDialog, stubShell,
  textExtraction, textIdle, trashItems, tutorFakeScript, videoReady,
} from './helpers';
import { askViaApi, consentAndChoose, decideViaApi, holdAnswerAtText, importRecording, nextFakeScript, seedProposeRead, settled, shaOf, timeReader } from './tutor-helpers';
import { applyOps, plant } from './annotation-helpers';
import { setTheme, strayFocus, type SceneCtx, type SceneGroup, type SceneShot, type Shoot } from './m9a-scenes';

export { setTheme, strayFocus };
export type { SceneCtx, SceneGroup, SceneShot, Shoot };

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_SRT = path.join(FIXTURES, 'lecture-60s.ko.srt');
/** The binding space the code puts between a kind and its noun ("노트 제안", "확인 문제"), read as a plain space in a label. */
const nb = (s: string | null): string => (s ?? '').replace(/ /g, ' ');
const REVEAL = process.platform === 'darwin' ? 'Finder에서 보기' : '폴더에서 보기';
const ASK_BOTH = '이 쪽에서 남길 만한 것을 노트와 확인 문제로 정리해 주세요.';

// ---- the page's side -----------------------------------------------------------------------------------------------------------------------

interface AnnWin {
  __learnAnnotations: {
    drawn(n: number): Array<{ id: string; mark?: [number, number] }>;
    state(itemId: string): { loaded: boolean; save: { state: string } };
    getState(): { reload(itemId: string): Promise<void> };
  };
}
const unfocus = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
/** The pointer brought from the window's middle onto `target` and resting there, as a person's does (a tooltip opens after its rest). */
async function hoverOn(page: Page, target: Locator): Promise<void> {
  const [x, y] = await page.evaluate(() => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)] as const);
  await page.mouse.move(x, y);
  await target.hover();
}
const answers = (page: Page) => page.locator('[data-testid="tutor-answer"]:visible');
const cardOf = (answer: Locator, ordinal: number) => answer.locator(`[data-testid="proposal-card"][data-ordinal="${ordinal}"]`);
const lineOf = (answer: Locator, ordinal: number) => answer.locator(`[data-testid="proposal-line"][data-ordinal="${ordinal}"]`);
const composer = (page: Page) => page.locator('[data-testid="tutor-input"]:visible');
/** A question sent from the composer, as a person sends it. */
async function send(page: Page, text: string): Promise<void> {
  await expect(composer(page)).toBeEditable();
  await composer(page).click();
  await page.keyboard.insertText(text);
  await expect(composer(page)).toHaveValue(text);
  await page.keyboard.press('Enter');
}
/** A question sent from the composer and its own answer once it ended (the answers drawn before it counted first); the composer let go. */
async function ask(page: Page, text: string): Promise<Locator> {
  const before = await answers(page).count();
  await send(page, text);
  const answer = answers(page).nth(before);
  await expect(answer).toHaveAttribute('data-status', 'complete', { timeout: 60_000 });
  await unfocus(page);
  return answer;
}
const shownSession = async (page: Page): Promise<string> => (await page.locator('[data-testid="tutor-conversation"]:visible').getAttribute('data-conversation-id'))!;
/** The element scrolled into its column's view (`start`: its top at the top), so a picture holds it. */
const inView = (el: Locator, block: 'start' | 'nearest' | 'end' = 'nearest') => el.evaluate((e, b) => e.scrollIntoView({ block: b as ScrollLogicalPosition }), block);
/** The tutor shown in the right panel (a library opened in the 정보 mode too: the tour's). */
const showTutor = (app: ElectronApplication) => runMenuCommand(app, 'view.inspectorTutor');
/** The right panel's width. */
const panelWidth = async (page: Page): Promise<number> => Math.round((await page.getByTestId('inspector-panel').boundingBox())?.width ?? 0);

interface Opened { itemId: string; revisionId: string }
/**
 * paragraphs.pdf open at 100 %, its paragraphs read, the fake agent chosen (the script set before any panel starts one ahead) and the tutor shown on
 * an empty session.
 */
async function atTutor(ctx: SceneCtx, script: 'propose' | 'propose-unread' = 'propose'): Promise<Opened> {
  const { app, page } = ctx;
  await tutorFakeScript(app, script);
  const [doc] = await importPaths(page, [PARAGRAPHS]);
  await textExtraction(app, 'now');
  await textIdle(app);
  await shaOf(page, doc!.id);
  await openItem(page, doc!.title);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.state(id).loaded, doc!.id)).toBe(true);
  await setPdfZoom(page, 1);
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-scale', '1');
  await consentAndChoose(page, 'fake');
  await showTutor(app);
  await expect(page.getByTestId('tutor-empty')).toBeVisible();
  return { itemId: doc!.id, revisionId: doc!.revisionId };
}

/**
 * The rows of a native menu main built, laid over the page where it opened in the system menu's shape: a picture cannot hold a native menu (it is
 * its own window). The rows are the real ones (`recordedPopups`); the shot's description says it is a stand-in.
 */
async function menuStandIn(page: Page, at: { x: number; y: number }, rows: ReadonlyArray<{ label: string; type: string; accelerator?: string | null }>): Promise<void> {
  await page.evaluate(([where, items]) => {
    document.getElementById('m9b-menu-stand-in')?.remove();
    const root = document.createElement('div');
    root.id = 'm9b-menu-stand-in';
    root.style.cssText = `position:fixed;left:${where.x + 2}px;top:${where.y + 2}px;z-index:99999;min-width:190px;padding:5px;border-radius:8px;background:var(--bg-raised);box-shadow:var(--shadow-e2);border:1px solid var(--border-subtle);font:13px/1.4 var(--font-ui, sans-serif);color:var(--text-primary)`;
    for (const r of items) {
      const row = document.createElement('div');
      if (r.type === 'separator') row.style.cssText = 'height:1px;margin:5px 6px;background:var(--border-subtle)';
      else {
        row.style.cssText = 'display:flex;justify-content:space-between;gap:24px;padding:5px 10px;border-radius:5px';
        row.textContent = r.label;
      }
      root.append(row);
    }
    document.body.append(root);
  }, [at, rows] as const);
}
const dropStandIn = (page: Page) => page.evaluate(() => document.getElementById('m9b-menu-stand-in')?.remove());

// ---- ① the proposal cards (the tutor at its 380, 1440 × 900) ---------------------------------------------------------------------------------------

const cardsGroup: SceneGroup = {
  id: 'cards',
  what: '① the proposal cards at the tutor\'s 380: a note and a check question (folded, open), off while the answer comes, 고치기 of each, saved as a note (its mark beside the paragraph) and as a question, deleted since, dismissed with 되살리기, four in one answer with 더 보기, the limit and refusal chips',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await atTutor(ctx);

    // Held on the answer's text, after its two proposals: the cards stand at once, their three actions off with the reason.
    const hold = await holdAnswerAtText(app, '노트 하나와');
    await send(page, ASK_BOTH);
    await expect.poll(() => hold.held()).toBe(true);
    const first = answers(page).first();
    await expect(first).toHaveAttribute('data-status', 'streaming');
    const [note, check] = [cardOf(first, 0), cardOf(first, 1)];
    const noteSave = note.getByTestId('proposal-save');
    const offTip = async () => {
      // From the keyboard the tooltip opens at once and stays: 고치기, then Tab to the save, which keeps the focus while it is off.
      await note.getByTestId('proposal-edit').focus();
      await page.keyboard.press('Tab');
      await expect(noteSave).toBeFocused();
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
    };
    await offTip();
    await shoot({ name: 'card-streaming', what: 'the two cards while the answer comes: 버리기, 고치기 and the save off with their reason, the save\'s tooltip from the keyboard', focus: true, before: offTip, check: async () => {
      await expect(first).toHaveAttribute('data-status', 'streaming');
      for (const card of [note, check]) {
        for (const id of ['proposal-dismiss', 'proposal-edit', 'proposal-save']) await expect(card.getByTestId(id)).toHaveAttribute('aria-disabled', 'true');
        await expect(card.getByTestId('proposal-save')).toHaveAccessibleDescription('답을 받는 중입니다');
      }
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
    } });
    await hold.release();
    await expect(first).toHaveAttribute('data-status', 'complete');
    await unfocus(page);

    await shoot({ name: 'card-note-check', what: 'a note card at 1쪽 ¶1 and a check question with its answer folded, under Learn\'s line', axe: true, check: async () => {
      await expect(first.getByTestId('proposal-card')).toHaveCount(2);
      expect(nb(await note.getAttribute('aria-label'))).toBe('노트 제안 · 1쪽 ¶1');
      expect(nb(await check.getAttribute('aria-label'))).toBe('확인 문제 제안 · 1쪽');
      await expect(first.getByTestId('tutor-learn-note')).toHaveText('제안은 저장하기 전까지 노트와 확인 문제에 더해지지 않습니다.');
      await expect(noteSave).toHaveText('노트로 저장');
      await expect(check.getByTestId('proposal-save')).toHaveText('문제로 저장');
      await expect(check.getByTestId('proposal-answer-toggle')).toHaveText('정답 보기');
      await expect(check.getByTestId('proposal-answer-answer')).toHaveCount(0);
    } });
    const fold = check.getByTestId('proposal-answer-toggle');
    await fold.click();
    await unfocus(page);
    await shoot({ name: 'card-check-open', what: 'the check question\'s answer open: 정답 가리기 and "정답 · …"', axe: true, check: async () => {
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await expect(fold).toHaveText('정답 가리기');
      await expect(check.getByTestId('proposal-answer-answer')).toHaveText(/^정답 · .+/);
    } });
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');

    // 고치기: the note's one field, then the check question's two; esc goes back each time, nothing made.
    await note.getByTestId('proposal-edit').click();
    await shoot({ name: 'card-edit-note', what: '고치기 on the note: its field with the proposal\'s words, 취소 and 노트로 저장', axe: true, check: async () => {
      await expect(note).toHaveAttribute('data-editing', '');
      await expect(note.getByTestId('proposal-field-text')).toHaveValue(/— 핵심 정리/);
      expect(await note.locator('.pc-actions button').evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['취소', '노트로 저장']);
    } });
    await note.getByTestId('proposal-field-text').focus();
    await page.keyboard.press('Escape');
    await expect(note).not.toHaveAttribute('data-editing', '');
    await check.getByTestId('proposal-edit').click();
    await shoot({ name: 'card-edit-check', what: '고치기 on the check question: 문제 and 정답, each named by its label', axe: true, check: async () => {
      await expect(check).toHaveAttribute('data-editing', '');
      await expect(check.locator('.pc-label')).toHaveText(['문제', '정답']);
      await expect(check.getByTestId('proposal-field-question')).toHaveValue('1쪽의 첫 문단이 말하는 것은 무엇입니까?');
      await expect(check.getByTestId('proposal-field-answer')).not.toHaveValue('');
    } });
    await check.getByTestId('proposal-field-question').focus();
    await page.keyboard.press('Escape');
    await expect(check).not.toHaveAttribute('data-editing', '');

    // 노트로 저장: the card becomes its line, and the note's mark stands beside page 1's first paragraph.
    await noteSave.click();
    await expect(lineOf(first, 0)).toHaveAttribute('data-line', 'accepted');
    await unfocus(page);
    const noteMark = async () => page.evaluate(() => {
      const probe = (window as unknown as AnnWin).__learnAnnotations;
      return probe.drawn(0).filter((d) => d.mark !== undefined).length;
    });
    await shoot({ name: 'card-accepted-note', what: '노트로 저장했습니다 · 1쪽 ¶1, the check question still a card; the note\'s mark beside page 1\'s first paragraph', axe: true, check: async () => {
      await expect(lineOf(first, 0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
      await expect(lineOf(first, 0).getByTestId('proposal-made')).toHaveText(/^1쪽\s¶1$/);
      await expect(check).toBeVisible();
      await expect.poll(noteMark, { message: 'the note\'s mark on page 1' }).toBe(1);
    } });
    await check.getByTestId('proposal-save').click();
    await expect(lineOf(first, 1)).toHaveAttribute('data-line', 'accepted');
    await unfocus(page);
    await shoot({ name: 'card-accepted-check', what: '확인 문제로 저장했습니다 · 1쪽 under the note\'s line', axe: true, check: async () => {
      await expect(first.getByTestId('proposal-line')).toHaveCount(2);
      await expect(lineOf(first, 1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
      await expect(lineOf(first, 1).getByTestId('proposal-made')).toHaveText('1쪽');
    } });

    // Deleted in the 필기 칸 (⌫ on each row): the lines say so at once, with no chip.
    await runMenuCommand(app, 'reader.showNotes');
    const noteRow = page.locator('[data-testid="notes-row"][data-type="note"]');
    const checkRow = page.locator('[data-testid="notes-row"][data-type="check"]');
    await noteRow.click();
    await page.keyboard.press('Backspace');
    await expect(noteRow).toHaveCount(0);
    await expect(lineOf(first, 0)).toHaveAttribute('data-line', 'removed');
    await unfocus(page);
    await shoot({ name: 'card-removed-note', what: 'the saved note deleted in the 필기 칸: 저장한 노트를 지웠습니다, no chip', axe: true, check: async () => {
      await expect(lineOf(first, 0).locator('.pl-text')).toHaveText('저장한 노트를 지웠습니다');
      await expect(lineOf(first, 0).getByTestId('proposal-made')).toHaveCount(0);
    } });
    await checkRow.click();
    await page.keyboard.press('Backspace');
    await expect(checkRow).toHaveCount(0);
    await expect(lineOf(first, 1)).toHaveAttribute('data-line', 'removed');
    await unfocus(page);
    await shoot({ name: 'card-removed-check', what: 'the saved check question deleted: 저장한 확인 문제를 지웠습니다', axe: true, check: async () => {
      await expect(lineOf(first, 1).locator('.pl-text')).toHaveText('저장한 확인 문제를 지웠습니다');
      await expect(lineOf(first, 1).getByTestId('proposal-made')).toHaveCount(0);
    } });
    await page.getByTestId('reader-nav-thumbnails').click();
    await unfocus(page);

    // A second answer: its note dismissed — the line with 되살리기.
    const second = await ask(page, '한 번 더 정리해 주세요.');
    await cardOf(second, 0).getByTestId('proposal-dismiss').click();
    await expect(lineOf(second, 0)).toHaveAttribute('data-line', 'dismissed');
    await unfocus(page);
    await shoot({ name: 'card-dismissed', what: '버리기: 제안을 버렸습니다 with 되살리기, the check question still a card', axe: true, check: async () => {
      await expect(lineOf(second, 0).locator('.pl-text')).toHaveText('제안을 버렸습니다');
      await expect(lineOf(second, 0).getByTestId('proposal-restore')).toHaveText('되살리기');
      await expect(cardOf(second, 1)).toBeVisible();
    } });

    // Four cards in one answer (two of each, the first note long and cut at eight lines), the last question's answer open.
    const four = await ask(page, '이 쪽을 길게, 노트와 확인 문제를 둘씩 정리해 주세요.');
    await expect(four.getByTestId('proposal-card')).toHaveCount(4);
    await cardOf(four, 3).getByTestId('proposal-answer-toggle').click();
    await unfocus(page);
    await inView(cardOf(four, 0), 'start');
    await shoot({ name: 'card-four', what: 'four cards in one answer: the long note cut at eight lines with 더 보기, the second note and two check questions, the last one\'s answer open', axe: true, before: () => inView(cardOf(four, 0), 'start'), check: async () => {
      await expect(four.getByTestId('proposal-card')).toHaveCount(4);
      await expect(four.getByTestId('proposal-more')).toHaveText('더 보기');
      await expect(cardOf(four, 3).getByTestId('proposal-answer-answer')).toHaveText(/^정답 · .+/);
    } });

    // The budget's refusal on that answer: the neutral chip, once, and its tooltip.
    const fourId = (await page.evaluate(async (id) => {
      const r = await window.learn.sessions.get({ conversationId: id });
      return r.ok ? r.data.messages.filter((m) => m.role === 'tutor').map((m) => m.id) : [];
    }, await shownSession(page))).at(-1)!;
    await seedProposeRead(app, fourId, { outcome: 'refused', errorCode: 'PROPOSAL_BUDGET' });
    const limit = four.locator('[data-testid="tool-chip"][data-kind="proposeLimit"]');
    await expect(limit).toHaveCount(1);
    const limitTip = async () => {
      await inView(limit, 'start');
      await hoverOn(page, limit);
      await expect(page.getByRole('tooltip')).toHaveText('답 하나에 제안은 4개까지입니다');
    };
    await limitTip();
    await shoot({ name: 'card-chip-limit', what: '제안 한도에 닿음 over the four cards, with its tooltip', keepPointer: true, before: limitTip, check: async () => {
      await expect(limit).toHaveText('제안 한도에 닿음');
      await expect(page.getByRole('tooltip')).toHaveText('답 하나에 제안은 4개까지입니다');
    } });
    await page.mouse.move(10, 10);

    // A proposal at a page the answer had not read: 제안을 받지 않음, then the page read and the card.
    await nextFakeScript(page, app, 'propose-unread');
    const unread = await ask(page, '다음 쪽의 내용도 노트로 정리해 주세요.');
    const refused = unread.locator('[data-testid="tool-chip"][data-kind="proposeRefused"]');
    await expect(refused).toHaveCount(1);
    const refusedTip = async () => {
      await inView(unread.getByTestId('proposal-card'));
      await hoverOn(page, refused);
      await expect(page.getByRole('tooltip')).toHaveText('튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다');
    };
    await refusedTip();
    await shoot({ name: 'card-chip-refused', what: '제안을 받지 않음 with its tooltip, and the card that stood once the page was read', keepPointer: true, before: refusedTip, check: async () => {
      await expect(refused).toHaveText('제안을 받지 않음');
      await expect(refused).toHaveAttribute('data-tone', 'warning');
      await expect(unread.getByTestId('proposal-card')).toHaveCount(1);
      await expect(page.getByRole('tooltip')).toHaveText('튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다');
    } });
    await page.mouse.move(10, 10);
  },
};

// ---- ① a session of two materials: the keys on the chips, a recording's note saved as a time memo, a material in the trash -----------------------------

const materialsGroup: SceneGroup = {
  id: 'materials',
  what: '① a session of two materials: the cards of A (paragraphs) and of B (a recording) with their keys, B\'s note saved as a time memo, B in the trash with the save off and its reason',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await atTutor(ctx);
    const rec = await importRecording(page, LECTURE, LECTURE_SRT);
    const home = await ask(page, ASK_BOTH);
    const conversationId = await shownSession(page);
    expect(await page.evaluate((a) => window.learn.sessions.addMaterial(a), { conversationId, itemId: rec.id })).toMatchObject({ ok: true, data: { key: 'B' } });
    // A question asked in B's reader (the material on screen is the recording, at 0:20): its cards are B's, at a cue.
    const asked = await settled(page, await askViaApi(page, { itemId: rec.id, conversationId, text: 'B의 이 장면을 노트와 확인 문제로 정리해 주세요.', reader: timeReader({ timeMs: 20_000, durationMs: 60_000, trackId: rec.trackId }) }));
    expect(asked.answer.status).toBe('complete');
    const other = answers(page).nth(1);
    await expect(cardOf(other, 0)).toBeVisible();
    await expect(cardOf(other, 1)).toBeVisible();
    await unfocus(page);
    await inView(cardOf(other, 1), 'end');
    await shoot({ name: 'card-multi', what: 'two materials in one session: A\'s cards at 1쪽 and B\'s at a time of the recording, each chip with its key', axe: true, before: () => inView(cardOf(other, 1), 'end'), check: async () => {
      expect(nb(await cardOf(home, 0).getAttribute('aria-label'))).toMatch(/^노트 제안 · A 1쪽/);
      expect(nb(await cardOf(other, 0).getAttribute('aria-label'))).toMatch(/^노트 제안 · B 0:\d\d$/);
      await expect(cardOf(other, 0).getByTestId('proposal-place')).toHaveAttribute('data-key', 'B');
    } });

    // B's note saved: a time memo of the recording, its line with the clock.
    await cardOf(other, 0).getByTestId('proposal-save').click();
    await expect(lineOf(other, 0)).toHaveAttribute('data-line', 'accepted');
    await unfocus(page);
    await inView(cardOf(other, 1), 'end');
    await shoot({ name: 'card-accepted-memo', what: '시간 메모로 저장했습니다 with B\'s clock: the recording\'s note saved from A\'s tab', axe: true, before: () => inView(cardOf(other, 1), 'end'), check: async () => {
      await expect(lineOf(other, 0).locator('.pl-text')).toHaveText('시간 메모로 저장했습니다 ·');
      await expect(lineOf(other, 0).getByTestId('proposal-made')).toHaveText(/0:\d\d$/);
    } });

    // B in the trash: its question's save is off with the reason (버리기 and 고치기 stay on); A's cards stay usable.
    expect(await trashItems(page, [rec.id])).toBe(1);
    const saveB = cardOf(other, 1).getByTestId('proposal-save');
    await expect(saveB).toHaveAttribute('aria-disabled', 'true');
    const trashTip = async () => {
      await inView(cardOf(other, 1), 'end');
      await hoverOn(page, saveB);
      await expect(page.getByRole('tooltip')).toHaveText(/^문제로 저장\s*이 자료가 휴지통에 있습니다$/);
    };
    await trashTip();
    await shoot({ name: 'card-trashed', what: 'B in the trash: 문제로 저장 off with "이 자료가 휴지통에 있습니다", 버리기 and 고치기 on', keepPointer: true, before: trashTip, check: async () => {
      await expect(saveB).toHaveAccessibleDescription('이 자료가 휴지통에 있습니다');
      await expect(cardOf(other, 1).getByTestId('proposal-dismiss')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(cardOf(other, 1).getByTestId('proposal-edit')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(cardOf(home, 0).getByTestId('proposal-save')).not.toHaveAttribute('aria-disabled', 'true');
    } });
    await page.mouse.move(10, 10);
  },
};

// ---- ② the consent card's sentence on the agent's tools (380) ---------------------------------------------------------------------------------------

const CONSENT_TOOLS = '파일·셸·웹 도구를 끄고, Learn이 허락한 이 세션의 자료만 읽게 합니다. 노트와 확인 문제는 제안만 하고, 저장은 사용자가 고릅니다.';

/** The consent card in the shown tutor: the sentence on the agent's tools, and the card inside its panel. */
async function consentCheck(page: Page): Promise<void> {
  const card = page.getByTestId('tutor-consent');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('tutor-consent-tools')).toContainText('에이전트의 도구');
  await expect(page.getByTestId('tutor-consent-tools')).toContainText(CONSENT_TOOLS);
  const [box, panel] = [(await card.boundingBox())!, (await page.getByTestId('inspector-panel').boundingBox())!];
  expect(box.x + box.width, 'the card stays inside its panel').toBeLessThanOrEqual(panel.x + panel.width + 1);
}

const consentGroup: SceneGroup = {
  id: 'consent',
  what: '② the consent card at the tutor\'s 380 with the sentence on the agent\'s tools',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await importPaths(page, [PARAGRAPHS]);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await showTutor(app);
    await expect.poll(() => panelWidth(page)).toBe(380);
    await shoot({ name: 'consent', what: 'the consent card at 380: 에이전트의 도구 — the files, shell and web off, the session\'s materials alone, notes and check questions proposed and saved by the user', axe: true, check: () => consentCheck(page) });
  },
};

// ---- ③ the 필기 칸: check-question rows, the 확인 문제 kind, the tutor note's mark and its row's tooltip --------------------------------------------------

const notesGroup: SceneGroup = {
  id: 'notes',
  what: '③ the 필기 칸 with a check question (folded, open), 종류 ▾ with 확인 문제 and that kind chosen, the tutor note\'s mark beside its paragraph and in the page\'s corner, the tutor note row\'s tooltip, the question\'s menu',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    const { itemId, revisionId } = await atTutor(ctx);
    const reader = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };
    // Through the API, as a session would: page 1's note at its first paragraph and its check question accepted; a note at page 2 with no paragraph
    // (propose-unread: the page after the one on screen) accepted.
    const first = await settled(page, await askViaApi(page, { itemId, conversationId: null, text: ASK_BOTH, reader }));
    const accept = async (messageId: string, ordinal: number): Promise<string> => {
      const r = await decideViaApi(page, { messageId, ordinal, action: 'accept' });
      if (!r.ok) throw new Error(`accept: ${r.code}`);
      return r.data.result!.id;
    };
    const noteId = await accept(first.tutorMessageId, 0);
    const cardId = await accept(first.tutorMessageId, 1);
    await nextFakeScript(page, app, 'propose-unread');
    const unread = await settled(page, await askViaApi(page, { itemId, conversationId: first.conversationId, text: '다음 쪽의 내용도 노트로 정리해 주세요.', reader }));
    const cornerId = await accept(unread.tutorMessageId, 0);
    // The reader's own beside them: a highlight on page 1's words (planted through the reader's store, its selection and anchor read in one step).
    const [highlightId] = await plant(page, itemId, revisionId, [{ type: 'highlight', color: 1, words: [40, 46] }]);
    await runMenuCommand(app, 'reader.showNotes');
    const rowOf = (id: string) => page.locator(`[data-testid="notes-row"][data-id="${id}"]`);
    for (const id of [noteId, cardId, cornerId, highlightId!]) await expect(rowOf(id)).toBeVisible();
    const cardRow = rowOf(cardId);
    const toggle = cardRow.getByTestId('card-fold-toggle');
    await unfocus(page);
    await shoot({ name: 'notes-check', what: 'the 필기 칸: page 1\'s check question first with its answer folded, the tutor\'s note, the reader\'s highlight; page 2\'s tutor note; "필기 3개" (a question is no 필기)', axe: true, check: async () => {
      await expect(page.getByTestId('notes-page')).toHaveText(['1쪽', '2쪽']);
      await expect(page.getByTestId('notes-row').first()).toHaveAttribute('data-type', 'check');
      await expect(page.getByTestId('notes-count')).toHaveText('필기 3개');
      await expect(toggle).toHaveText('정답 보기');
      await expect(cardRow.getByTestId('card-fold-answer')).toHaveCount(0);
    } });
    await toggle.click();
    await unfocus(page);
    await shoot({ name: 'notes-check-open', what: 'the check question\'s answer open in its row: 정답 가리기 and "정답 · …"', axe: true, check: async () => {
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(cardRow.getByTestId('card-fold-answer')).toHaveText(/^정답 · .+/);
    } });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await unfocus(page);

    // 종류 ▾ open (… 펜, a separator, 확인 문제), then 확인 문제 chosen: the question alone, "확인 문제 1개", the dots off.
    const kind = page.getByTestId('notes-kind');
    const menu = page.getByRole('menu', { name: '종류로 거르기' });
    const openKind = async () => {
      if ((await menu.count()) === 0) await kind.click();
      await expect(menu).toBeVisible();
    };
    await openKind();
    await shoot({ name: 'notes-kind-open', what: '종류 ▾ open: 모든 종류, the four kinds, a separator and 확인 문제', focus: true, before: openKind, check: async () => {
      await expect(menu.getByRole('menuitemradio')).toHaveText(['모든 종류', '하이라이트', '밑줄', '노트', '펜', '확인 문제']);
    } });
    await page.getByTestId('notes-kind-check').click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('[data-entering], [data-exiting]')).toHaveCount(0);
    await unfocus(page);
    await shoot({ name: 'notes-kind-check', what: '확인 문제 chosen: the question alone, "확인 문제 1개", the colour dots off', axe: true, check: async () => {
      await expect(kind).toContainText('확인 문제');
      await expect(page.getByTestId('notes-row')).toHaveCount(1);
      await expect(page.getByTestId('notes-count')).toHaveText('확인 문제 1개');
      await expect(page.getByTestId('notes-colors')).toHaveAttribute('data-off', '');
    } });
    await kind.click();
    await page.getByTestId('notes-kind-all').click();
    await expect(page.getByTestId('notes-row')).toHaveCount(4);
    await unfocus(page);

    // The tutor's notes on their pages: page 1's beside its paragraph's first line, page 2's in the page's top left (it has no paragraph).
    const markOn = (n: number, id: string) => page.evaluate(([p, i]) => (window as unknown as AnnWin).__learnAnnotations.drawn(p as number).find((d) => d.id === i)?.mark ?? null, [n, id] as const);
    await shoot({ name: 'notes-tutor-note', what: 'the tutor\'s note on page 1: its mark 14 pt before the first paragraph\'s first line', axe: true, check: async () => {
      await expect.poll(() => markOn(0, noteId), { message: 'the note\'s mark on page 1' }).not.toBeNull();
      await expect(page.locator(`.pdfViewer .page[data-page-number="1"] [data-annot-mark="${noteId}"]`)).toBeVisible();
    } });
    await page.locator(`.pdfViewer .page[data-page-number="2"]`).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shoot({ name: 'notes-tutor-note-fallback', what: 'the tutor\'s note on page 2, which has no paragraph at its place: its mark 24 pt in from the page\'s top left', axe: true, before: () => page.locator(`.pdfViewer .page[data-page-number="2"]`).evaluate((el) => el.scrollIntoView({ block: 'start' })), check: async () => {
      await expect.poll(() => markOn(1, cornerId), { message: 'the corner note on page 2' }).not.toBeNull();
      await expect(page.locator(`.pdfViewer .page[data-page-number="2"] [data-annot-mark="${cornerId}"]`)).toBeVisible();
    } });

    // The tutor note row's tooltip, after the pointer's rest.
    const tip = page.getByTestId('notes-row-tip');
    const rowTip = async () => {
      await hoverOn(page, rowOf(noteId));
      await expect(tip).toHaveText('튜터 제안에서 저장한 노트');
    };
    await rowTip();
    await shoot({ name: 'notes-tip', what: 'the tutor note row\'s tooltip "튜터 제안에서 저장한 노트", 6 px under the row', keepPointer: true, before: rowTip, check: async () => {
      await expect(tip).toHaveText('튜터 제안에서 저장한 노트');
      await expect(tip).toHaveAttribute('role', 'tooltip');
    } });
    await page.mouse.move(700, 450);
    await expect(tip).toHaveCount(0);

    // The question's menu: 필기 삭제 alone (a stand-in of the native menu, with its real rows).
    await stubContextMenu(app, null);
    await cardRow.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [items] = await recordedPopups(app);
    const [at] = await recordedPopupPoints(app);
    await unfocus(page);
    await shoot({ name: 'notes-check-menu', what: 'the check question\'s menu: 필기 삭제 alone (a stand-in drawn from the rows main built, where the native menu opened — a picture cannot hold a native menu)', before: () => menuStandIn(page, at!, items!), check: async () => {
      expect(items!.map((i) => i.label)).toEqual(['필기 삭제']);
      await expect(page.locator('#m9b-menu-stand-in')).toHaveText('필기 삭제');
    } });
    await dropStandIn(page);
  },
};

// ---- ④ a recording: the time cards, the check question and the tutor's memo in the 시간 메모 pane ---------------------------------------------------------

const memosGroup: SceneGroup = {
  id: 'memos',
  what: '④ a recording with the tutor: the cards at a time ("0:xx"), the check question saved into the 시간 메모 pane (folded, among the memos by its time), the note saved as a time memo',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await tutorFakeScript(app, 'propose');
    const rec = await importRecording(page, LECTURE, LECTURE_SRT);
    await openItem(page, rec.title);
    await videoReady(page);
    // Two memos of the reader's own, before and after the scene's time.
    const memo = (atMs: number, text: string, color: number) => ({ op: 'create' as const, annotation: { id: randomUUID(), type: 'memo' as const, color, anchor: { kind: 'video' as const, revisionId: rec.revisionId, startMs: atMs, endMs: atMs }, body: { text } } });
    expect(await applyOps(page, rec.id, [memo(4_000, '도입: 오늘 다룰 세 가지', 4), memo(48_000, '마무리 요약은 다시 볼 것', 2)] as never)).toMatchObject({ ok: true });
    await page.waitForFunction(() => (window as unknown as Partial<AnnWin>).__learnAnnotations?.getState !== undefined);
    await page.evaluate((id) => (window as unknown as AnnWin).__learnAnnotations.getState().reload(id), rec.id);
    await consentAndChoose(page, 'fake');
    await showTutor(app);
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    const answer = await ask(page, '지금 장면을 노트와 확인 문제로 정리해 주세요.');
    const [note, check] = [cardOf(answer, 0), cardOf(answer, 1)];
    const clock = (await note.getByTestId('proposal-place').textContent())!;
    expect(clock).toMatch(/^0:\d\d$/);
    await shoot({ name: 'memos-card-time', what: 'a recording\'s two cards at the time of a cue: the note and the check question with "0:xx" on their chips', axe: true, check: async () => {
      expect(nb(await note.getAttribute('aria-label'))).toBe(`노트 제안 · ${clock}`);
      expect(nb(await check.getAttribute('aria-label'))).toBe(`확인 문제 제안 · ${clock}`);
    } });

    // The check question saved: its row in the 시간 메모 pane, folded, among the memos by its time.
    await check.getByTestId('proposal-save').click();
    await expect(lineOf(answer, 1)).toHaveAttribute('data-line', 'accepted');
    await runMenuCommand(app, 'reader.showNotes');
    const cardRow = page.locator('[data-testid="memo-row"][data-kind="card"]');
    await expect(cardRow).toHaveCount(1);
    await unfocus(page);
    await shoot({ name: 'memos-check', what: 'the 시간 메모 pane with the check question\'s row (its answer folded) between the reader\'s memos, and the tutor\'s line 확인 문제로 저장했습니다', axe: true, check: async () => {
      await expect(cardRow).toContainText('확인 문제');
      await expect(cardRow.getByTestId('card-fold-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('memos-count')).toHaveText('메모 2개');
      await expect(lineOf(answer, 1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
      await expect(lineOf(answer, 1).getByTestId('proposal-made')).toHaveText(clock);
    } });

    // The note saved: a memo of the recording at the cue's time, its line with the clock.
    await note.getByTestId('proposal-save').click();
    await expect(lineOf(answer, 0)).toHaveAttribute('data-line', 'accepted');
    await expect(page.getByTestId('memos-count')).toHaveText('메모 3개');
    await unfocus(page);
    // Its row says where it came from, as the 필기 pane's tutor note does (mockup ④ `from-tutor`, §19 B3): the tooltip after the pointer's rest.
    const memoTip = page.getByTestId('memos-row-tip');
    const restOnMemo = async () => {
      await hoverOn(page, page.locator('[data-testid="memo-row"][data-kind="memo"][aria-description]'));
      await expect(memoTip).toHaveText('튜터 제안에서 저장한 노트');
    };
    await restOnMemo();
    await shoot({ name: 'memos-from-tutor', what: 'the tutor\'s note saved as a time memo: its row in the pane by its time with its tooltip "튜터 제안에서 저장한 노트" 6 px under it, and 시간 메모로 저장했습니다 · 0:xx', axe: true, keepPointer: true, before: restOnMemo, check: async () => {
      await expect(page.getByTestId('memo-row')).toHaveCount(4);
      await expect(memoTip).toHaveText('튜터 제안에서 저장한 노트');
      await expect(memoTip).toHaveAttribute('role', 'tooltip');
      await expect(lineOf(answer, 0).locator('.pl-text')).toHaveText('시간 메모로 저장했습니다 ·');
      await expect(lineOf(answer, 0).getByTestId('proposal-made')).toHaveText(clock);
    } });
    await page.mouse.move(700, 450);
  },
};

// ---- ⑤ the session menu's 내보내기… and the toast -------------------------------------------------------------------------------------------------

const sessionGroup: SceneGroup = {
  id: 'session',
  what: '⑤ a session of two answers: its row\'s menu (이름 바꾸기 · 내보내기… · 세션 삭제) and the toast of the export beside the tutor',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await atTutor(ctx);
    await stubShell(app);
    const first = await ask(page, ASK_BOTH);
    await cardOf(first, 0).getByTestId('proposal-save').click();
    await expect(lineOf(first, 0)).toHaveAttribute('data-line', 'accepted');
    await cardOf(first, 1).getByTestId('proposal-dismiss').click();
    await expect(lineOf(first, 1)).toHaveAttribute('data-line', 'dismissed');
    await ask(page, '한 번 더 정리해 주세요.');
    await runMenuCommand(app, 'reader.showSessions');
    const row = page.getByTestId('reader-sessions').getByTestId('session-row');
    await expect(row).toHaveCount(1);

    // The row's menu: its real rows, laid where it opened.
    await stubContextMenu(app, null);
    await row.click({ button: 'right' });
    await expect.poll(async () => (await recordedPopups(app)).length).toBe(1);
    const [items] = await recordedPopups(app);
    const [at] = await recordedPopupPoints(app);
    await unfocus(page);
    await shoot({ name: 'session-menu', what: 'the session row\'s menu: 이름 바꾸기 · 내보내기… · — · 세션 삭제 (a stand-in drawn from the rows main built, where the native menu opened)', before: () => menuStandIn(page, at!, items!), check: async () => {
      expect(items!.map((i) => [i.label, i.type])).toEqual([['이름 바꾸기', 'normal'], ['내보내기…', 'normal'], ['', 'separator'], ['세션 삭제', 'normal']]);
      await expect(page.locator('#m9b-menu-stand-in')).toContainText('내보내기…');
    } });
    await dropStandIn(page);

    // 내보내기… through that menu: the file written, the toast beside the tutor. A toast lasts five seconds: one gone by a theme's picture is made again.
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9b-session-'));
    let n = 0;
    const toast = page.getByTestId('export-session-done');
    const exported = async () => {
      if ((await toast.count()) > 0 && (await toast.isVisible())) return;
      await expect(page.locator('[data-pane="toasts"] .toast')).toHaveCount(0, { timeout: 20_000 });
      await stubSaveDialog(app, path.join(out, `세션 ${++n}.md`));
      await stubContextMenu(app, '내보내기…');
      await row.click({ button: 'right' });
      await expect(toast).toHaveCount(1);
      await page.mouse.move(700, 450);
      await unfocus(page);
    };
    await exported();
    await shoot({ name: 'session-toast', what: 'the toast of the export beside the tutor: 세션을 내보냈습니다 and its button to the file', before: exported, check: async () => {
      await expect(toast).toContainText('세션을 내보냈습니다');
      await expect(toast.getByTestId('export-reveal')).toHaveText(REVEAL);
      expect(fs.readFileSync(path.join(out, `세션 ${n}.md`), 'utf8')).toContain('**질문**');
    } });
    fs.rmSync(out, { recursive: true, force: true });
  },
};

export const M9B_GROUPS: readonly SceneGroup[] = [cardsGroup, materialsGroup, consentGroup, notesGroup, memosGroup, sessionGroup];

// ---- the evidence only: the narrow tutor (320 and 380) at the runner's own window ------------------------------------------------------------------------

/**
 * The tutor at `width` in the window the group has: 380 is its own width, kept by a window that leaves the reader 440 beside it (the sidebar hidden
 * where the window is narrower than 1060: the runner's 1024); 320 is the narrowest, a 1000 wide window with the sidebar shown.
 */
async function tutorAt(ctx: SceneCtx, width: 320 | 380): Promise<void> {
  const { app, page } = ctx;
  const win = await mainWindow(app);
  const room = await displayRoom(app);
  const height = Math.min(900, room.height);
  const sidebar = async () => page.getByTestId('shell').getAttribute('data-sidebar');
  if (width === 380) {
    const w = Math.min(1440, room.width);
    await win.evaluate((x, [cw, ch]) => x.setContentSize(cw!, ch!), [w, height] as const);
    // A window manager may keep the window a pixel inside a screen of its width: the panel's width below is what is asserted.
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeGreaterThan(w - 8);
    if (w < 1060 && (await sidebar()) !== 'hidden') await runMenuCommand(app, 'view.toggleSidebar');
  } else {
    await win.evaluate((x, ch) => x.setContentSize(1000, ch), height);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1000);
    if ((await sidebar()) === 'hidden') await runMenuCommand(app, 'view.toggleSidebar');
  }
  await expect.poll(() => panelWidth(page)).toBe(width);
}

const narrowGroup: SceneGroup = {
  id: 'narrow',
  what: '① ② the tutor at 380 and 320 in the runner\'s own window: the consent card\'s sentence on the agent\'s tools, a note and a check question (folded, open), 고치기, the saved lines',
  size: [1440, 900],
  macDefault: true,
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await tutorFakeScript(app, 'propose');
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await shaOf(page, doc!.id);
    await openItem(page, doc!.title);
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await showTutor(app);
    await expect(page.getByTestId('tutor-consent')).toBeVisible();
    const widths = [380, 320] as const;
    for (const w of widths) {
      await tutorAt(ctx, w);
      await shoot({ name: `consent-w${w}`, what: `② the consent card at the tutor's ${w}: the sentence on the agent's tools`, axe: w === 320, check: async () => {
        expect(await panelWidth(page)).toBe(w);
        await consentCheck(page);
      } });
    }
    await consentAndChoose(page, 'fake');
    await expect(page.getByTestId('tutor-empty')).toBeVisible();
    await tutorAt(ctx, 380);
    const first = await ask(page, ASK_BOTH);
    const [note, check] = [cardOf(first, 0), cardOf(first, 1)];
    const inPanel = async (el: Locator) => {
      const [box, panel] = [(await el.boundingBox())!, (await page.getByTestId('inspector-panel').boundingBox())!];
      expect(box.x + box.width, 'inside the tutor\'s panel').toBeLessThanOrEqual(panel.x + panel.width + 1);
    };
    for (const w of widths) {
      await tutorAt(ctx, w);
      await inView(check, 'end');
      await shoot({ name: `card-note-check-w${w}`, what: `① a note card and a check question (folded) at the tutor's ${w}`, axe: w === 320, before: () => inView(check, 'end'), check: async () => {
        expect(await panelWidth(page)).toBe(w);
        await expect(first.getByTestId('proposal-card')).toHaveCount(2);
        await inPanel(check);
        await expect(check.getByTestId('proposal-answer-toggle')).toHaveText('정답 보기');
      } });
      await check.getByTestId('proposal-answer-toggle').click();
      await unfocus(page);
      await inView(check, 'end');
      await shoot({ name: `card-check-open-w${w}`, what: `① the check question's answer open at the tutor's ${w}`, before: () => inView(check, 'end'), check: async () => {
        await expect(check.getByTestId('proposal-answer-answer')).toHaveText(/^정답 · .+/);
        await inPanel(check);
      } });
      await check.getByTestId('proposal-answer-toggle').click();
      await note.getByTestId('proposal-edit').click();
      await shoot({ name: `card-edit-note-w${w}`, what: `① 고치기 on the note at the tutor's ${w}: the field and its two buttons`, before: () => inView(note, 'end'), check: async () => {
        await expect(note).toHaveAttribute('data-editing', '');
        await inPanel(note.getByTestId('proposal-save'));
      } });
      await note.getByTestId('proposal-field-text').focus();
      await page.keyboard.press('Escape');
      await expect(note).not.toHaveAttribute('data-editing', '');
      await unfocus(page);
    }
    await note.getByTestId('proposal-save').click();
    await expect(lineOf(first, 0)).toHaveAttribute('data-line', 'accepted');
    await check.getByTestId('proposal-save').click();
    await expect(lineOf(first, 1)).toHaveAttribute('data-line', 'accepted');
    await unfocus(page);
    for (const w of widths) {
      await tutorAt(ctx, w);
      await shoot({ name: `card-accepted-w${w}`, what: `① the two saved lines at the tutor's ${w}: 노트로 저장했습니다 · 1쪽 ¶1 and 확인 문제로 저장했습니다 · 1쪽`, axe: w === 320, check: async () => {
        await expect(lineOf(first, 0).locator('.pl-text')).toHaveText('노트로 저장했습니다 ·');
        await expect(lineOf(first, 1).locator('.pl-text')).toHaveText('확인 문제로 저장했습니다 ·');
        await inPanel(lineOf(first, 1));
      } });
    }
  },
};

export const M9B_EVIDENCE_GROUPS: readonly SceneGroup[] = [narrowGroup];

// ---- the tour only: the edit field's tooltips and its ten-line cap, and the card states that are new at the tutor's 320 -------------------------------

const editGroup: SceneGroup = {
  id: 'edit',
  what: '① the edit field\'s tooltips (취소 esc, 노트로 저장 with its key), its ten-line cap, and at the tutor\'s 320 the cards while the answer comes, 고치기 on the check question and the dismissed line',
  size: [1440, 900],
  async run(ctx, shoot) {
    const { app, page } = ctx;
    await atTutor(ctx);
    await tutorAt(ctx, 320);
    const hold = await holdAnswerAtText(app, '노트 하나와');
    await send(page, ASK_BOTH);
    await expect.poll(() => hold.held()).toBe(true);
    const first = answers(page).first();
    await expect(first).toHaveAttribute('data-status', 'streaming');
    const [note, check] = [cardOf(first, 0), cardOf(first, 1)];
    const offTip = async () => {
      await note.getByTestId('proposal-edit').focus();
      await page.keyboard.press('Tab');
      await expect(note.getByTestId('proposal-save')).toBeFocused();
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
    };
    await offTip();
    await shoot({ name: 'card-streaming-w320', what: 'the two cards while the answer comes at the tutor\'s 320: the save off with its reason from the keyboard', focus: true, before: offTip, check: async () => {
      expect(await panelWidth(page)).toBe(320);
      for (const card of [note, check]) await expect(card.getByTestId('proposal-save')).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*답을 받는 중입니다$/);
    } });
    await hold.release();
    await expect(first).toHaveAttribute('data-status', 'complete');
    await unfocus(page);

    // 고치기 on the note at 380: the two tooltips that name their keys, then the field at its cap.
    await tutorAt(ctx, 380);
    await note.getByTestId('proposal-edit').click();
    const field = note.getByTestId('proposal-field-text');
    await expect(field).toBeFocused();
    const saveTip = async () => {
      await inView(note, 'end');
      await hoverOn(page, note.getByTestId('proposal-save'));
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*(⌘↩|Ctrl\+\S+)$/);
    };
    await saveTip();
    await shoot({ name: 'edit-tip-save', what: 'the save\'s tooltip while editing: 노트로 저장 and its key, 6 px under the button', focus: true, keepPointer: true, before: saveTip, check: async () => {
      await expect(page.getByRole('tooltip')).toHaveText(/^노트로 저장\s*(⌘↩|Ctrl\+\S+)$/);
    } });
    const cancelTip = async () => {
      await inView(note, 'end');
      await hoverOn(page, note.getByTestId('proposal-cancel'));
      await expect(page.getByRole('tooltip')).toHaveText(/^취소\s*Esc$/);
    };
    await cancelTip();
    await shoot({ name: 'edit-tip-cancel', what: 'the cancel\'s tooltip while editing: 취소 and esc', focus: true, keepPointer: true, before: cancelTip, check: async () => {
      await expect(page.getByRole('tooltip')).toHaveText(/^취소\s*Esc$/);
    } });
    await page.mouse.move(10, 10);
    await field.fill(Array.from({ length: 14 }, (_, k) => `줄 ${k + 1}`).join('\n'));
    await expect.poll(() => field.evaluate((el) => el.clientHeight)).toBe(212);
    await inView(note, 'end');
    await shoot({ name: 'edit-cap', what: 'a note of fourteen lines in its field: grown to ten lines (212 px) and scrolling', focus: true, before: () => inView(note, 'end'), check: async () => {
      await expect(field).toHaveValue(/줄 14$/);
      expect(await field.evaluate((el) => el.clientHeight)).toBe(212);
      expect(await field.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    } });
    await field.focus();
    await page.keyboard.press('Escape');
    await expect(note).not.toHaveAttribute('data-editing', '');
    await unfocus(page);

    // At 320: 고치기 on the check question (two fields), and the note dismissed.
    await tutorAt(ctx, 320);
    await check.getByTestId('proposal-edit').click();
    await shoot({ name: 'card-edit-check-w320', what: '고치기 on the check question at the tutor\'s 320: 문제 and 정답, 취소 and 문제로 저장 inside the panel', focus: true, before: () => inView(check, 'end'), check: async () => {
      expect(await panelWidth(page)).toBe(320);
      await expect(check).toHaveAttribute('data-editing', '');
      const [box, panel] = [(await check.getByTestId('proposal-save').boundingBox())!, (await page.getByTestId('inspector-panel').boundingBox())!];
      expect(box.x + box.width, 'inside the tutor\'s panel').toBeLessThanOrEqual(panel.x + panel.width + 1);
    } });
    await check.getByTestId('proposal-field-question').focus();
    await page.keyboard.press('Escape');
    await expect(check).not.toHaveAttribute('data-editing', '');
    await note.getByTestId('proposal-dismiss').click();
    await expect(lineOf(first, 0)).toHaveAttribute('data-line', 'dismissed');
    await unfocus(page);
    await shoot({ name: 'card-dismissed-w320', what: '버리기 at the tutor\'s 320: 제안을 버렸습니다 with 되살리기, the check question still a card', before: () => inView(check, 'end'), check: async () => {
      expect(await panelWidth(page)).toBe(320);
      await expect(lineOf(first, 0).getByTestId('proposal-restore')).toHaveText('되살리기');
      await expect(check).toBeVisible();
    } });
  },
};

/** What the tour takes beside M9B_GROUPS: the narrow tutor's states (the evidence's, at the tour's window) and the edit field's tooltips and cap. */
export const M9B_TOUR_GROUPS: readonly SceneGroup[] = [...M9B_GROUPS, narrowGroup, editGroup];
