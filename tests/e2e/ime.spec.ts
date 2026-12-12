// IME: keys that belong to a Korean composition must not act (quality spec M3 `ime`, ADR-0004 risk: Enter and the arrows).
// CDP Input.imeSetComposition starts a real composition: Chromium then marks keydown events isComposing (R-13 spike,
// Task 9: ↓ 40, ↩ 13 and esc 27 all arrived with isComposing true on Linux/Xvfb).
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, importPaths, ipcCalls, launch, openDialogCalls, openItem, runMenuCommand, settled, stubOpenDialog, textExtraction, textIdle, tutorFakeLog, tutorFakeScript } from './helpers';
import { cardRows } from './annotation-helpers';
import { attachPassage, consentAndChoose, shaOf } from './tutor-helpers';
import { atMaterials, chipStates, clearComposer, composer, optionOf, options, picker, typeInComposer } from './tutor-scene';

test('palette: ↓, Enter and Escape during a composition neither move, run nor close; after commit ↩ runs once', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await stubOpenDialog(app, []);
    await runMenuCommand(app, 'app.palette');
    const input = page.getByTestId('palette-input');
    await expect(input).toBeFocused();
    const cdp = await page.context().newCDPSession(page);
    /** The palette's list cursor (RAC virtual focus), or null when no row has it. */
    const cursor = () => page.evaluate(() => document.querySelector('[data-testid="palette-item"][data-focused]')?.getAttribute('data-command-id') ?? null);
    // M-1 (ADR-0004 risk): ↓ that the IME owns must not move the list cursor. ㄱ alone matches three commands.
    await cdp.send('Input.imeSetComposition', { text: 'ㄱ', selectionStart: 1, selectionEnd: 1 });
    await expect.poll(() => page.getByTestId('palette-item').count()).toBeGreaterThan(1);
    await expect.poll(cursor).not.toBeNull();
    const before = await cursor();
    await page.keyboard.press('ArrowDown');
    expect(await cursor()).toBe(before);
    await cdp.send('Input.imeSetComposition', { text: 'ㄱㅈㅇ', selectionStart: 3, selectionEnd: 3 });
    await expect(page.getByTestId('palette-item').first()).toHaveAttribute('data-command-id', 'file.importManaged');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toBeVisible();
    expect(await openDialogCalls(app)).toBe(0);
    await cdp.send('Input.insertText', { text: 'ㄱㅈㅇ' }); // commits the composition
    await expect(input).toHaveValue('ㄱㅈㅇ');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('palette')).toBeHidden();
    await expect.poll(() => openDialogCalls(app)).toBe(1);
  } finally {
    await app.close();
  }
});

test('palette: keyCode 229 keys (macOS IME) are ignored even without isComposing: ↓ does not move, ↩ does not run, esc does not close', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await stubOpenDialog(app, []);
    await runMenuCommand(app, 'app.palette');
    await page.getByTestId('palette-input').fill('ㄱ');
    // The cursor is on a row first (글자 크게), so a 229 ↩ that got through would run it: the text size would change.
    const cursor = page.locator('[data-testid="palette-item"][data-focused]');
    const textSize = () => page.evaluate(() => document.documentElement.dataset['fontSize']);
    await expect(cursor).toHaveAttribute('data-command-id', 'view.textBigger');
    expect(await page.getByTestId('palette-item').count()).toBeGreaterThan(1);
    expect(await textSize()).toBe('13');
    const cdp = await page.context().newCDPSession(page);
    for (const key of ['ArrowDown', 'Enter', 'Escape'] as const) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    }
    await page.waitForTimeout(300);
    await expect(page.getByTestId('palette')).toBeVisible();
    await expect(cursor).toHaveAttribute('data-command-id', 'view.textBigger');
    expect(await textSize()).toBe('13');
    expect(await openDialogCalls(app)).toBe(0);
    // The same keys without 229 do act (the control): ↓ moves the cursor.
    await page.keyboard.press('ArrowDown');
    await expect(cursor).not.toHaveAttribute('data-command-id', 'view.textBigger');
  } finally {
    await app.close();
  }
});

test('palette: the 자료 group follows the composition; ↩ while composing opens nothing, after commit it opens the item', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const dir = testInfo.outputPath('src');
    fs.mkdirSync(dir, { recursive: true });
    const pdf = path.join(dir, '세포 신호.pdf');
    fs.copyFileSync(path.join(FIXTURES, 'sample.pdf'), pdf);
    const [item] = await importPaths(page, [pdf]);
    await runMenuCommand(app, 'app.palette');
    const input = page.getByTestId('palette-input');
    await expect(input).toBeFocused();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'ㅅㅎ', selectionStart: 2, selectionEnd: 2 });
    const result = page.locator(`[data-testid="palette-result"][data-item-id="${item!.id}"]`);
    await expect(result).toHaveAttribute('data-focused', 'true'); // filtered while still composing (spec §4.1)
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('palette')).toBeVisible();
    await expect(page.locator('[data-testid="tab"][aria-selected="true"]:not([data-item-id="library"])')).toHaveCount(0);
    await cdp.send('Input.insertText', { text: 'ㅅㅎ' }); // commits the composition
    await expect(input).toHaveValue('ㅅㅎ');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveText('세포 신호');
  } finally {
    await app.close();
  }
});

test('the tutor composer: ↩ during a composition sends nothing and after the commit sends once; esc during a composition (keyCode 229) does not stop the answer', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'fake');
    await tutorFakeScript(app, 'slow');
    const box = page.getByTestId('tutor-input');
    const prompts = async () => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt').length;
    const asks = async () => (await ipcCalls(app))['tutor:ask'] ?? 0;
    await box.click();
    const cdp = await page.context().newCDPSession(page);
    // ↩ that confirms a syllable is the IME's: nothing is sent, the text stays editable.
    await cdp.send('Input.imeSetComposition', { text: '질문', selectionStart: 2, selectionEnd: 2 });
    await page.keyboard.press('Enter');
    // A send would have called main from the key's own handler: once a later call to main has come back, it would have been counted.
    await settled(page);
    expect(await asks()).toBe(0);
    await expect(page.getByTestId('tutor-question')).toHaveCount(0);
    await expect(box).not.toHaveAttribute('readonly');
    // The same key once the composition is committed sends it, once (the control).
    await cdp.send('Input.insertText', { text: '질문' });
    await expect(box).toHaveValue(/질문/);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tutor-question')).toHaveCount(1);
    await expect.poll(prompts).toBe(1);
    expect(await asks()).toBe(1);
    // While the answer comes, an esc that belongs to a composition (macOS IMEs send keyCode 229) does not stop it.
    const answer = page.getByTestId('tutor-answer');
    await expect(answer).toHaveAttribute('data-status', 'streaming');
    await box.focus();
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    // As above: a stop is sent from the key's own handler, so it would be counted once a later call to main has come back.
    await settled(page);
    expect((await ipcCalls(app))['tutor:stop'] ?? 0).toBe(0);
    await expect(answer).toHaveAttribute('data-status', 'streaming');
    // The control: esc itself stops it.
    await page.keyboard.press('Escape');
    await expect(answer).toHaveAttribute('data-status', 'stopped');
    expect((await ipcCalls(app))['tutor:stop']).toBe(1);
  } finally {
    await app.close();
  }
});

test('a passage\'s question panel: ↩ and esc during a composition neither save nor close; after the commit ↩ saves once and closes', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await importPaths(page, [path.join(FIXTURES, 'paper-100.pdf')]);
    await openItem(page, 'paper-100');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await consentAndChoose(page, 'fake');
    await attachPassage(page);
    const body = page.getByTestId('passage-chip-body');
    const field = page.getByTestId('passage-question-input');
    await body.click();
    await expect(field).toBeFocused();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '질문', selectionStart: 2, selectionEnd: 2 });
    // ↩ that confirms a syllable is the IME's: nothing is saved and the panel stays. A save would have been drawn at once.
    await page.keyboard.press('Enter');
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    await settled(page);
    await expect(page.getByTestId('passage-question')).toBeVisible();
    await expect(page.getByTestId('passage-chip')).not.toHaveAttribute('data-asked');
    // The same key once the composition is committed saves it, once, and the panel goes (the control).
    await cdp.send('Input.insertText', { text: '질문' });
    await expect(field).toHaveValue('질문');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('passage-question')).toHaveCount(0);
    await expect(page.getByTestId('passage-chip')).toHaveAttribute('data-asked', '');
    await expect(body).toContainText('‘질문’');
  } finally {
    await app.close();
  }
});

test('the @ picker: the letters being composed are the query; ↓, ↩ and esc during a composition (or as keyCode 229) neither move, pick nor close; after the commit ↩ picks once', async ({}, testInfo) => {
  const { app, page, ids } = await atMaterials(testInfo);
  try {
    const cdp = await page.context().newCDPSession(page);
    const stands = () => composer(page).getAttribute('aria-activedescendant');
    const compose = async () => {
      await clearComposer(page);
      await typeInComposer(page, '@');
      await cdp.send('Input.imeSetComposition', { text: 'ㅅㅍ', selectionStart: 2, selectionEnd: 2 });
      // The composing text filters while it is still composing (spec 5.1): the six rows of the initials.
      await expect(composer(page)).toHaveValue('@ㅅㅍ');
      await expect(options(page)).toHaveCount(6);
    };
    await compose();
    const first = await stands();
    expect(first).not.toBeNull();
    // Each key of the composition is the IME's: it ends or moves the composition, never the picker (one composition each: ↩ commits it, esc cancels it).
    for (const key of ['ArrowDown', 'Enter', 'Escape'] as const) {
      await compose();
      await page.keyboard.press(key);
      // Chromium's synthetic ↩ commits the composition and then breaks the line (a real IME's does not), and a line break closes the picker on
      // its own: the picker is asked about for the keys that do not.
      if (key !== 'Enter') await expect(picker(page), `${key} during the composition leaves the picker open`).toBeVisible();
      expect(await chipStates(page), `${key} during the composition picked nothing`).toEqual([]);
      await expect(page.getByTestId('tutor-conversation'), 'and sent nothing').toHaveCount(0);
    }
    await compose();
    expect(await stands(), '↓ during the composition moved nothing').toBe(first);
    // A keyCode 229 key (a macOS IME's ↩ that confirms a syllable) is the IME's too, composing flag or not.
    await cdp.send('Input.insertText', { text: 'ㅅㅍ' }); // commits the composition
    await expect(composer(page)).toHaveValue('@ㅅㅍ');
    await expect(options(page)).toHaveCount(6);
    expect(await stands()).toBe(first);
    for (const key of ['ArrowDown', 'Enter', 'Escape'] as const) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    }
    await expect(picker(page)).toBeVisible();
    expect(await stands(), 'a 229 ↓ moved nothing').toBe(first);
    expect(await chipStates(page)).toEqual([]);
    // The same keys without 229 do act (the control): ↓ moves the cursor, ↩ picks the row it stands on.
    await page.keyboard.press('ArrowDown');
    expect(await stands()).not.toBe(first);
    const picked = await page.locator('[data-testid="material-option"][aria-selected="true"]').getAttribute('data-item-id');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(composer(page)).toHaveValue('');
    await expect.poll(() => chipStates(page)).toEqual([['A', 'active'], ['B', 'pending']]);
    expect(await page.locator('[data-testid="material-chip"][data-key="B"]').getAttribute('data-item-id')).toBe(picked);
    expect(Object.values(ids)).toContain(picked);
    await expect(optionOf(page, ids.home)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the annotation pop-over\'s note field: ↩ and esc during a composition neither add a line nor close it; ⌘↩ during one does not close it; the syllable is saved once it is committed, and esc then closes it', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    const [doc] = await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    const records = () => page.evaluate((id) => [...((window as unknown as { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, { body: { text?: string } }> } | undefined> } } }).__learnAnnotations.getState().items[id]?.records.values() ?? [])].map((r) => r.body.text), doc!.id);
    // A point note: the note tool, a press on the page.
    await page.getByTestId('pdf-stage').focus();
    await page.keyboard.press('n');
    const box = (await page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
    await page.mouse.click(box.x + box.width - 34, box.y + 120);
    const pop = page.getByTestId('annot-pop');
    const field = page.getByTestId('annot-pop-note');
    await expect(field).toBeFocused();
    const cdp = await page.context().newCDPSession(page);
    // Which key ended the composition, if one did (macOS ends it on a ⌘ key: the next Mac run says so in the annotation below).
    await field.evaluate((el) => {
      const w = window as unknown as { __endedAfter?: string | null; __lastKey?: string };
      w.__endedAfter = null;
      el.addEventListener('keydown', (e) => { const k = e as KeyboardEvent; w.__lastKey = `${k.metaKey ? '⌘' : k.ctrlKey ? '⌃' : ''}${k.key}`; }, true);
      el.addEventListener('compositionend', () => { w.__endedAfter ??= w.__lastKey ?? '(no key)'; });
    });
    const endedAfter = () => page.evaluate(() => (window as unknown as { __endedAfter?: string | null }).__endedAfter ?? null);
    await cdp.send('Input.imeSetComposition', { text: '증', selectionStart: 1, selectionEnd: 1 });
    // ↩ that confirms a syllable is the IME's: no line break and the pop-over stays; esc (keyCode 229) does not close it either.
    for (const key of ['Enter', 'Escape'] as const) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    }
    await settled(page);
    await expect(pop).toBeVisible();
    expect(await field.inputValue()).not.toContain('\n');
    expect(await records(), 'a syllable still being composed is not saved').toEqual([]);
    expect(await endedAfter(), 'the composition is still on').toBeNull();
    // ⌘↩ / ctrl+↩ from the IME does not close it, and a syllable still composing is not saved by it. A ⌘ key ends a composition on macOS (Mac
    // midpoint 48174279360: the syllable was then saved, as committed text is), so what is saved after it is asked off macOS only.
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229, modifiers: process.platform === 'darwin' ? 4 : 2 });
    await settled(page);
    await expect(pop).toBeVisible();
    expect(await field.inputValue()).not.toContain('\n');
    if (process.platform !== 'darwin') expect(await records(), 'ctrl+↩ does not save a syllable still being composed').toEqual([]);
    testInfo.annotations.push({ type: 'composition', description: `ended after: ${(await endedAfter()) ?? 'nothing (still composing)'}` });
    // Committed: saved once, as written (the field's text replaced, whether the syllable is still composing or was committed by the ⌘ key).
    await field.evaluate((el: HTMLTextAreaElement) => el.select());
    await cdp.send('Input.insertText', { text: '증폭' });
    await expect(field).toHaveValue('증폭');
    await expect.poll(records).toEqual(['증폭']);
    // The same esc, with no composition, closes it (the control), and the text stays.
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    expect(await records()).toEqual(['증폭']);
  } finally {
    await app.close();
  }
});

test('a proposal card\'s 고치기 fields: ↩ and esc during a composition neither add a line nor go back to the card; ⌘↩ during one saves nothing; after the commit ⌘↩ saves what the field holds, once', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'), { env: { LEARN_E2E_SETTINGS: '' } });
  try {
    await tutorFakeScript(app, 'propose');
    const [doc] = await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await textExtraction(app, 'now');
    await textIdle(app);
    await shaOf(page, doc!.id);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await consentAndChoose(page, 'fake');
    const box = page.getByTestId('tutor-input');
    await box.click();
    await page.keyboard.insertText('이 쪽을 노트로 정리해 주세요.');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId('tutor-answer').first();
    await expect(answer).toHaveAttribute('data-status', 'complete');
    const card = answer.locator('[data-testid="proposal-card"][data-ordinal="1"]');
    await card.getByTestId('proposal-edit').click();
    const question = card.getByTestId('proposal-field-question');
    await expect(question).toBeFocused();
    await question.evaluate((el: HTMLTextAreaElement) => el.select());
    const decisions = async () => (await ipcCalls(app))['tutor:proposal'] ?? 0;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '문', selectionStart: 1, selectionEnd: 1 });
    // ↩ and esc that the IME owns (keyCode 229): no line break, and the card stays in 고치기.
    for (const key of ['Enter', 'Escape'] as const) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    }
    await settled(page);
    await expect(card).toHaveAttribute('data-editing', '');
    expect(await question.inputValue()).not.toContain('\n');
    // ⌘↩ / ctrl+↩ from the IME saves nothing (a decision is sent from the key's own handler: counted once a later call to main came back).
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229, modifiers: process.platform === 'darwin' ? 4 : 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229, modifiers: process.platform === 'darwin' ? 4 : 2 });
    await settled(page);
    expect(await decisions()).toBe(0);
    await expect(card).toHaveAttribute('data-editing', '');
    // Committed: the field holds the words; ⌘↩ saves them, once (the control), and the card is its line.
    await question.evaluate((el: HTMLTextAreaElement) => el.select());
    await cdp.send('Input.insertText', { text: '문제를 고쳤습니다' });
    await expect(question).toHaveValue('문제를 고쳤습니다');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(answer.locator('[data-testid="proposal-line"][data-ordinal="1"]')).toHaveAttribute('data-line', 'accepted');
    expect(await decisions()).toBe(1);
    expect((await cardRows(app, doc!.id)).map((c) => c.question)).toEqual(['문제를 고쳤습니다']);
  } finally {
    await app.close();
  }
});
