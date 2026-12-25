import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { sheetMaxHeight } from '../../apps/desktop/src/main/sheet-geometry';
import { acceleratorLabel } from '../../packages/domain/src/accelerator';
import { COMMANDS } from '../../packages/domain/src/commands';
import { expectNoSeriousA11y } from './a11y';
import { FIXTURES, clickToCloseSheet, closeSheet, expectWindow, importFiles, importPaths, launch, mainWindow, menuItemEnabled, openItem, openSheetPages, runMenuCommand, sheetPrepared, videoReady, windowKinds, windowReach } from './helpers';

const PDF = path.join(FIXTURES, 'sample.pdf');
/** The keyboard focus ring (outline) of a button: 'none' or 'solid'. */
const ring = (button: Locator) => button.evaluate((e) => getComputedStyle(e).outlineStyle);
/**
 * Keyboard focus is back in the main window once a sheet has closed. Asked of main (the focused BrowserWindow):
 * inside the page, document.hasFocus() is always true under Playwright's focus emulation.
 */
const mainHasFocus = (app: ElectronApplication) =>
  expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL().includes('window=main') ?? false), {
      message: 'focus back in the main window',
    })
    .toBe(true);

test('a duplicate import asks in a sheet: ↩ skips (whichever button has focus), 새 자료로 추가 adds, esc skips, 기존 자료 열기 opens', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const rows = s.page.getByTestId('item-row');
  try {
    await importPaths(s.page, [PDF]);
    await expect(rows).toHaveCount(1);

    let sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    await expect(sheet.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'duplicate');
    await expect(sheet.getByRole('heading')).toHaveText('이미 라이브러리에 있는 파일입니다');
    await expect(sheet.getByTestId('dup-file')).toHaveText('sample.pdf');
    await expect(sheet.getByTestId('dup-card')).toContainText('sample');
    await expect(sheet.getByTestId('dup-card')).toContainText('PDF ·');
    // The default button has focus, marked by its accent fill alone (no ring) until the keyboard is used.
    await expect(sheet.getByTestId('dup-skip')).toBeFocused();
    expect(await ring(sheet.getByTestId('dup-skip'))).toBe('none');
    await expect.poll(() => menuItemEnabled(s.app, 'file.importManaged')).toBe(false); // held from the queue's waiting-choice notice
    await sheet.keyboard.press('Shift+Tab');
    await expect(sheet.getByTestId('dup-add')).toBeFocused();
    expect(await ring(sheet.getByTestId('dup-add'))).toBe('solid');
    await sheet.keyboard.press('Tab');
    await expect(sheet.getByTestId('dup-skip')).toBeFocused();
    expect(await ring(sheet.getByTestId('dup-skip'))).toBe('solid'); // back on the default button: its ring shows now
    // ↩ runs the default button (건너뛰기) even with 새 자료로 추가 focused; Space would press the focused one.
    await sheet.keyboard.press('Shift+Tab');
    await expect(sheet.getByTestId('dup-add')).toBeFocused();
    // A modified ↩ (⇧↩ ⌃↩ ⌥↩ ⌘↩) does nothing: it does not press the focused 새 자료로 추가 either.
    for (const combo of ['Shift+Enter', 'Control+Enter', 'Alt+Enter', 'Meta+Enter']) await sheet.keyboard.press(combo);
    expect(sheet.isClosed()).toBe(false);
    await expect(sheet.getByTestId('dup-add')).toBeFocused();
    await expect(rows).toHaveCount(1);
    await closeSheet(sheet, 'Enter');
    await expect.poll(() => menuItemEnabled(s.app, 'file.importManaged')).toBe(true);
    await expect(rows).toHaveCount(1);
    await mainHasFocus(s.app);
    // The page shows an active window again (selection colours, tooltips): main pushed the state back after the sheet.
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive', '');

    sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    await clickToCloseSheet(sheet, sheet.getByTestId('dup-add'));
    await expect(rows).toHaveCount(2);

    sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    // A click on static text keeps focus on the button, as on a macOS sheet …
    await sheet.locator('#sheet-text').click();
    await expect(sheet.getByTestId('dup-skip')).toBeFocused();
    // … and esc / ↩ work wherever focus is, even on <body> (the main window must never stay blocked).
    await sheet.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(sheet.locator('body')).toBeFocused();
    await closeSheet(sheet, 'Escape');
    await expect.poll(() => menuItemEnabled(s.app, 'file.importManaged')).toBe(true);
    await expect(rows).toHaveCount(2);
    await mainHasFocus(s.app);

    sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    await clickToCloseSheet(sheet, sheet.getByTestId('dup-open'));
    await expect(s.page.locator('[data-testid="tab"][aria-selected="true"]')).toHaveText('sample');
  } finally {
    await s.app.close();
  }
});

test('the sheet is a 440 px modal child of the main window, 8 px under the toolbar, as tall as its content', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const rows = s.page.getByTestId('item-row');
  try {
    await importPaths(s.page, [PDF]);
    const sheet = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    const geo = await s.app.evaluate(({ BrowserWindow }) => {
      const all = BrowserWindow.getAllWindows();
      const child = all.find((w) => w.isVisible() && w.getParentWindow() !== null)!;
      const parent = child.getParentWindow()!;
      return { modal: child.isModal(), main: parent.getContentBounds(), sheet: child.getContentBounds() };
    });
    expect(geo.modal).toBe(true);
    expect(geo.sheet.width).toBe(440);
    if (process.platform !== 'darwin') {
      expect(geo.sheet.y - geo.main.y).toBe(60);
      expect(Math.abs(geo.sheet.x + geo.sheet.width / 2 - (geo.main.x + geo.main.width / 2))).toBeLessThanOrEqual(1);
    }
    // Sized to its content (measured hidden, then shown): no empty band below the buttons, nothing cut off.
    const content = await sheet.evaluate(() => Math.ceil(document.querySelector('[data-sheet-root]')!.getBoundingClientRect().height));
    expect(geo.sheet.height).toBe(content);
    await expect(sheet.locator(':root')).toHaveAttribute('data-sized', '1');

    // Closing the window itself (창 닫기, ⌘W) answers 건너뛰기: nothing is added and the import ends.
    const closed = sheet.waitForEvent('close');
    await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible() && w.getParentWindow() !== null)!.close());
    await closed;
    await expect.poll(() => menuItemEnabled(s.app, 'file.importManaged')).toBe(true);
    await expect(rows).toHaveCount(1);
  } finally {
    await s.app.close();
  }
});

test('⌘/ lists every registry shortcut in a sheet; only the main window opens sheets; ↩ closes it', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
    await expect(sheet.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'shortcuts');
    // The eight colour keys are one line, 1–8 under 정리, not eight rows.
    // The pair lines of design-spec 7.4 ("⌘G / ⇧⌘G") stand for two commands each; every accelerator is in exactly one line.
    const spoken = await sheet.locator('[data-testid="shortcut-row"] .visually-hidden').evaluateAll((els) => els.map((e) => e.textContent ?? ''));
    // 붙이기 is a time reader's own key: only a video's and an audio's sheet list it (the next test), the library's has no room for a row it cannot use; 영역 붙이기 is a PDF's, listed by its reader's sheet alone (R-D34b).
    for (const c of COMMANDS.filter((x) => x.accelerator && !/^tag\.color\d$/.test(x.id) && !/^tab\.goTo[2-8]$/.test(x.id) && x.id !== 'tutor.attach' && x.id !== 'tutor.attachRegion' && x.id !== 'video.addMemo')) {
      const key = acceleratorLabel(c.accelerator!, process.platform);
      expect(spoken.filter((sp) => sp.split(/ \/ |부터 /).includes(key)), c.id).toHaveLength(1);
    }
    expect(spoken.filter((sp) => sp === acceleratorLabel('Shift+CmdOrCtrl+A', process.platform)), 'the time readers\' key is not on the library sheet').toHaveLength(0);
    expect(spoken.filter((sp) => sp === acceleratorLabel('Alt+CmdOrCtrl+A', process.platform)), 'the PDF\'s key is not on the library sheet').toHaveLength(0);
    await expect(sheet.getByTestId('shortcut-row').filter({ hasText: '색 태그 붙이기/떼기' })).toHaveCount(1);
    // design-spec 7.4's ⌃⌘F 전체 화면(시스템): one static row, marked as the system's (main builds it outside the registry).
    const system = sheet.locator('[data-testid="shortcut-row"][data-system]');
    await expect(system).toHaveCount(1);
    await expect(system.locator('.sr-label')).toHaveText('전체 화면');
    await expect(system.locator('.visually-hidden')).toHaveText(process.platform === 'darwin' ? '⌃⌘F' : 'F11');
    await expect(sheet.getByTestId('shortcuts-done')).toBeFocused();
    expect(await ring(sheet.getByTestId('shortcuts-done'))).toBe('none');
    expect(await menuItemEnabled(s.app, 'app.shortcuts')).toBe(false);
    // A sheet's preload has its own namespace only: it cannot ask for another sheet, the settings window or the
    // library at all, and main refuses its kind on those channels too (register.test.ts).
    expect(await sheet.evaluate(() => Object.keys(window.learn))).toEqual(['sheet']);
    expect(await sheet.evaluate(() => Object.keys(window.learn.sheet).sort())).toEqual(['act', 'payload', 'resolve']);
    expect(await windowKinds(s.app)).toEqual(['main', 'settings (hidden)', 'sheet']);
    // A click on a row (static text) leaves ↩ working.
    await sheet.getByTestId('shortcut-row').first().click();
    await closeSheet(sheet, 'Enter');
    await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    await mainHasFocus(s.app);
  } finally {
    await s.app.close();
  }
});

test('a ⌘/ sheet is made at the height an earlier one measured (measured once, in its own font)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    // Main makes the ⌘/ sheet's window ahead, hidden, once the main window is idle, and again after each one closes:
    // every ⌘/ here is shown in one of those (each asked once the next is ready).
    await expect.poll(() => sheetPrepared(s.app), { message: 'the ⌘/ sheet window made ahead' }).toBe(true);
    const firstMadeAt = await s.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.isVisible() && w.webContents.getURL().includes('window=sheet'))!.getContentSize()[1]!,
    );
    await s.app.evaluate(({ app }) => {
      const g = globalThis as { __sheetMadeAt?: number[] };
      g.__sheetMadeAt = [];
      app.on('browser-window-created', (_event, win) => g.__sheetMadeAt!.push(win.getContentSize()[1]!));
    });
    const shown: number[] = [];
    for (let i = 0; i < 3; i++) {
      await expect.poll(() => sheetPrepared(s.app), { message: 'the next ⌘/ sheet window made ahead' }).toBe(true);
      const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
      shown.push(await sheet.evaluate(() => innerHeight));
      await closeSheet(sheet, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    }
    await expect.poll(() => sheetPrepared(s.app), { message: 'the one made after the last closed' }).toBe(true);
    const madeAt = await s.app.evaluate(() => (globalThis as { __sheetMadeAt?: number[] }).__sheetMadeAt!);
    expect(new Set(shown).size).toBe(1); // every one shown as tall as its content
    // The first is made as tall as the room and fitted; once a measurement was taken in its font (the first, or the
    // second when the font came late), the next ones are made at that height. One is made after each close, none for a ⌘/.
    expect(firstMadeAt).toBeGreaterThanOrEqual(shown[0]!);
    expect(madeAt).toHaveLength(3);
    expect(madeAt[2]).toBe(shown[0]);
  } finally {
    await s.app.close();
  }
});

test('the ⌘/ sheet shows in the window main made ahead once the main window was idle, and the next is made after it closes', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await expect.poll(() => sheetPrepared(s.app), { message: 'the ⌘/ sheet window made ahead' }).toBe(true);
    const hiddenSheet = () =>
      s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.isVisible() && w.webContents.getURL().includes('window=sheet'))?.id ?? null);
    const ahead = await hiddenSheet();
    // Waiting there, hidden, it holds nothing of the main window: not greyed, its commands open.
    await expect(s.page.getByTestId('import-menu')).toBeEnabled();
    expect(await menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    await s.app.evaluate(({ app }) => {
      const g = globalThis as { __sheetsMade?: number };
      g.__sheetsMade = 0;
      app.on('browser-window-created', () => void (g.__sheetsMade! += 1));
    });
    const made = () => s.app.evaluate(() => (globalThis as { __sheetsMade?: number }).__sheetsMade ?? 0);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
    expect(await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible() && w.webContents.getURL().includes('window=sheet'))?.id)).toBe(ahead);
    await expect(sheet.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'shortcuts');
    await closeSheet(sheet, 'Escape');
    // Main answers, the menu bar is let go, the focus is back; then the next one is made, hidden: the one window made
    // since the ⌘/ (none was made for the sheet itself).
    await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    await mainHasFocus(s.app);
    await expect.poll(() => sheetPrepared(s.app), { message: 'the next ⌘/ sheet window made ahead' }).toBe(true);
    expect(await made()).toBe(1);
    expect(await hiddenSheet()).not.toBe(ahead);
  } finally {
    await s.app.close();
  }
});

/** A CSS colour token as `page` computes it. */
const tokenIn = (page: Page, name: string) =>
  page.evaluate((v) => {
    const p = document.createElement('span');
    document.body.append(p);
    p.style.color = `var(${v})`;
    const c = getComputedStyle(p).color;
    p.remove();
    return c;
  }, name);

/**
 * The ⌘/ sheet's rule, stated for any screen: its body scrolls exactly when its natural height is over the cap main
 * gives it (`sheetMaxHeight` of the parent's content height). The runner's 1024 × 768 screen stops a 1440 × 900
 * window at 684 high (room 652), a real 1440 × 900 Mac has 774 and Linux 824. The natural height is the sheet's
 * height plus what its body hides; it is logged first, so a failing run still reports the number.
 */
async function sheetRule(app: ElectronApplication, sheet: Page, parentHeight: number): Promise<{ natural: number; cap: number; scrolls: boolean }> {
  const platform = await app.evaluate(() => process.platform);
  // main's own rule (sheet-geometry.ts), so the cap here is the cap the sheet got.
  const cap = sheetMaxHeight(parentHeight, platform);
  const { natural, scrolls } = await sheet.evaluate(() => {
    const body = document.querySelector('.d-body')!;
    const root = document.querySelector('[data-sheet-root]')!.getBoundingClientRect().height;
    return { natural: Math.ceil(root + (body.scrollHeight - body.clientHeight)), scrolls: body.scrollHeight > body.clientHeight };
  });
  console.log(`[measure] ⌘/ sheet natural height: ${natural} px, cap ${cap} px (parent ${parentHeight} px, ${platform}), body scrolls: ${scrolls}`);
  expect(scrolls, `scrolls === (natural ${natural} > cap ${cap})`).toBe(natural > cap);
  return { natural, cap, scrolls };
}
const parentHeightOf = async (app: ElectronApplication) => (await mainWindow(app)).evaluate((w) => w.getContentBounds().height);

test('a ⌘/ sheet whose list scrolls (a short window) is a keyboard stop with a name and a ring, between a fixed title and foot with scroll edges; one that fits is no stop', async ({}, testInfo) => {
  // Mac run 39779536146: on the 768-tall runner the sheet's body scrolled but no key could reach it (axe
  // scrollable-region-focusable, serious). A 480-tall window makes it scroll on every platform.
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  const open = () => expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
  try {
    // Two columns fit even a 600-tall window on macOS (room 568): the minimum goes down for this half only.
    await (await mainWindow(s.app)).evaluate((w) => {
      w.setMinimumSize(800, 400);
      w.setContentSize(1200, 480);
    });
    let sheet = await open();
    let body = sheet.locator('.d-body');
    await expect.poll(() => body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(body).toHaveAttribute('tabindex', '0');
    await expect(body).toHaveAttribute('role', 'region');
    await expect(body).toHaveAccessibleName('단축키'); // the sheet's title
    await expectNoSeriousA11y(sheet, 'shortcut sheet, scrolling');
    // The keyboard reaches it (before 완료 in the tab order), shows the ring and scrolls it.
    await expect(sheet.getByTestId('shortcuts-done')).toBeFocused();
    await sheet.keyboard.press('Shift+Tab');
    await expect(body).toBeFocused();
    expect(await body.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
    expect(await body.evaluate((el) => getComputedStyle(el).outlineColor)).toBe(await tokenIn(sheet, '--focus'));
    // Critique m3: the ring is inside the scroll area, the title and the foot stay put outside it, and each edge
    // draws its hairline only while content is under it.
    expect(await body.evaluate((el) => getComputedStyle(el).outlineOffset)).toBe('-2px');
    await expect(body.locator('#sheet-title')).toHaveCount(0);
    const edges = () =>
      sheet.evaluate(() => ({
        title: getComputedStyle(document.querySelector('.sheet > .d-title')!).borderBottomColor,
        foot: getComputedStyle(document.querySelector('.sheet > .d-foot')!).borderTopColor,
      }));
    const line = await tokenIn(sheet, '--separator-on-surface');
    const none = 'rgba(0, 0, 0, 0)';
    expect(await edges()).toEqual({ title: none, foot: line }); // at the top: content under the foot only
    const titleAt = (await sheet.locator('#sheet-title').boundingBox())!.y;
    await sheet.keyboard.press('PageDown');
    await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect.poll(edges).toEqual({ title: line, foot: line });
    await sheet.keyboard.press('End');
    await expect.poll(edges).toEqual({ title: line, foot: none }); // at the end: nothing under the foot
    expect((await sheet.locator('#sheet-title').boundingBox())!.y).toBe(titleAt);
    // The last row is whole above the foot's edge once scrolled to the end.
    const [last, bodyBox] = await Promise.all([sheet.getByTestId('shortcut-row').last().boundingBox(), body.boundingBox()]);
    expect(last!.y + last!.height).toBeLessThanOrEqual(bodyBox!.y + bodyBox!.height);
    await closeSheet(sheet, 'Escape');
    await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    const fitsNoStop = async (fitting: Page) => {
      const b = fitting.locator('.d-body');
      expect(await b.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(false);
      await expect(b).not.toHaveAttribute('tabindex');
      await expect(b).not.toHaveAttribute('role');
      expect(await fitting.evaluate(() => [getComputedStyle(document.querySelector('.sheet > .d-title')!).borderBottomColor, getComputedStyle(document.querySelector('.sheet > .d-foot')!).borderTopColor])).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    };
    // A sheet that fits is no stop, no region, and draws no edges: the duplicate sheet fits on every screen.
    await importPaths(s.page, [PDF]);
    const dup = await expectWindow(s.app, 'sheet', () => importFiles(s, [PDF]));
    await expect(dup.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'duplicate');
    await fitsNoStop(dup);
    await closeSheet(dup, 'Escape');
    await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    // The ⌘/ sheet as well, in a window as tall as 1440 × 900 allows (clamped to 1024 × 684 on the 768-tall Mac runner,
    // room 652): it scrolls exactly when its natural height is over the cap, and then it is a stop (the first half above);
    // when it fits it is no stop. A 1024 × 684 window makes the short room happen on every platform.
    for (const [width, height] of [[1440, 900], [1024, 684]] as const) {
      await (await mainWindow(s.app)).evaluate((w, size) => w.setContentSize(size[0]!, size[1]!), [width, height]);
      sheet = await open();
      const { scrolls } = await sheetRule(s.app, sheet, await parentHeightOf(s.app));
      if (scrolls) {
        await expect(sheet.locator('.d-body')).toHaveAttribute('tabindex', '0');
        await expect(sheet.locator('.d-body')).toHaveAttribute('role', 'region');
      } else await fitsNoStop(sheet);
      await closeSheet(sheet, 'Escape');
      await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    }
  } finally {
    await s.app.close();
  }
});

test('the window greys only when the ⌘/ sheet is on screen; until then its commands are already refused (T13M-n4)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    // The ⌘/ sheet shows in the window main made ahead, hidden; waiting there, it greys nothing.
    await expect.poll(() => sheetPrepared(s.app), { message: 'the ⌘/ sheet window made ahead' }).toBe(true);
    const importMenu = s.page.getByTestId('import-menu');
    await expect(importMenu).toBeEnabled();
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive');
    // Its page answers its first measurement 1.5 s late: the sheet is asked for but not on screen yet.
    await s.app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.isVisible() && w.webContents.getURL().includes('window=sheet'))!.webContents;
      const run = contents.executeJavaScript.bind(contents);
      let late = true;
      contents.executeJavaScript = (code, gesture) => {
        if (!late) return run(code, gesture);
        late = false;
        return new Promise((resolve) => setTimeout(resolve, 1500)).then(() => run(code, gesture));
      };
    });
    const sheet = s.app.windows().find((p) => !p.isClosed() && p.url().includes('window=sheet'))!;
    await runMenuCommand(s.app, 'app.shortcuts');
    // Main's menu bar refuses at once (the context says blocked) …
    await expect.poll(() => menuItemEnabled(s.app, 'app.palette')).toBe(false);
    expect(await menuItemEnabled(s.app, 'file.importManaged')).toBe(false);
    // … but nothing in the window is drawn disabled before the sheet appears.
    await expect(importMenu).toBeEnabled();
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive');
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('window=sheet') && w.isVisible()))).toBe(true);
    await expect(importMenu).toBeDisabled();
    await closeSheet(sheet, 'Enter');
    await expect(importMenu).toBeEnabled();
    await expect.poll(() => menuItemEnabled(s.app, 'app.palette')).toBe(true);
  } finally {
    await s.app.close();
  }
});

test('a sheet whose window is made on open greys the window only once it is on screen; until then its commands are already refused (T13M-n4)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(s.page, [PDF]);
    await expect(s.page.getByTestId('item-row')).toHaveCount(1);
    // The duplicate sheet makes its own window. Every new sheet page answers its first measurement 1.5 s late, so the
    // sheet is asked for but not on screen yet (the ⌘/ window made ahead exists already and is not patched).
    await expect.poll(() => sheetPrepared(s.app), { message: 'the ⌘/ sheet window made ahead' }).toBe(true);
    await s.app.evaluate(({ app }) => {
      app.on('web-contents-created', (_e, contents) => {
        const run = contents.executeJavaScript.bind(contents);
        let late = true;
        contents.executeJavaScript = (code, gesture) => {
          if (!late || !contents.getURL().includes('window=sheet')) return run(code, gesture);
          late = false;
          return new Promise((resolve) => setTimeout(resolve, 1500)).then(() => run(code, gesture));
        };
      });
    });
    const sheetShown = () => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('window=sheet') && w.isVisible()));
    const importMenu = s.page.getByTestId('import-menu');
    await importFiles(s, [PDF]);
    // Main's menu bar refuses at once …
    await expect.poll(() => menuItemEnabled(s.app, 'file.importManaged')).toBe(false);
    // … while the sheet is not on screen and nothing in the window is drawn disabled.
    expect(await sheetShown()).toBe(false); // positive control: the late answer holds the sheet back
    await expect(importMenu).toBeEnabled();
    await expect(s.page.locator('html')).not.toHaveAttribute('data-window-inactive');
    await expect.poll(sheetShown).toBe(true);
    await expect(importMenu).toBeDisabled();
    const sheet = (await openSheetPages(s.app)).at(-1)!;
    await clickToCloseSheet(sheet, sheet.getByTestId('dup-skip'));
    await expect(importMenu).toBeEnabled();
  } finally {
    await s.app.close();
  }
});

test('sheet IPC belongs to the sheets: the main window has no sheet namespace (P-5)', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    // Main also refuses any caller that is not an open sheet: by its kind (register.test.ts), then by the open sheet
    // itself (sheets.test.ts).
    expect(await s.page.evaluate(() => 'sheet' in window.learn)).toBe(false);
  } finally {
    await s.app.close();
  }
});

test('the ⌘/ sheet lays its groups out in two columns, read down then across, none split, and fits a 1440 × 900 window; in a smaller room its list scrolls', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
    const columns = await sheet.evaluate(() =>
      [...document.querySelectorAll('.shortcut-column')].map((column) =>
        [...column.querySelectorAll('section')].map((section) => {
          const box = section.getBoundingClientRect();
          const rows = [...section.querySelectorAll('[data-testid="shortcut-row"]')].map((row) => row.getBoundingClientRect());
          return {
            title: section.getAttribute('aria-label'),
            left: Math.round(box.left),
            right: Math.round(box.right),
            whole: rows.length > 0 && rows.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5),
          };
        }),
      ),
    );
    // Read down the first column, then the second, in the sheet's order (shortcuts.ts ORDER).
    expect(columns.map((c) => c.map((g) => g.title))).toEqual([['앱', '라이브러리', '자료'], ['정리', '탭', '리더', '팔레트·대화상자']]);
    // A group never splits: every section lies in one column with all its rows; the columns sit side by side.
    for (const g of columns.flat()) expect(g.whole, `${g.title}`).toBe(true);
    expect(new Set(columns[0]!.map((g) => g.left)).size).toBe(1);
    expect(new Set(columns[1]!.map((g) => g.left)).size).toBe(1);
    expect(columns[1]![0]!.left).toBeGreaterThan(columns[0]![0]!.right);
    // Short enough for every real 1440 × 900 room (Mac ≈ 806-tall parent, room 774): the bound below. Whether the body
    // scrolls on THIS screen follows the rule (the runner's display stops the window at 684 high: room 652, and it scrolls).
    const { natural } = await sheetRule(s.app, sheet, await parentHeightOf(s.app));
    // No label wraps (a wrapped row would add a line each): the natural height is the rows' own, 28 + 1 apiece.
    expect(await sheet.locator('[data-testid="shortcut-row"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 29).length)).toBe(0);
    // The reader's 세션 보기 line (T1a ⌥⌘5) made it 772, over the 770 that left that room 4 px: it still fits a real 1440 × 900 Mac.
    expect(natural).toBeLessThanOrEqual(774);
    await closeSheet(sheet, 'Escape');
    // In a room under it (the 770 it kept to before, or less where the display cannot hold the parent that gives it — the macOS
    // runner's 684), the rows keep their height and size and the list scrolls between the fixed title and foot: the body is the
    // scroll region a key reaches, and its last row comes into view.
    const platform = await s.app.evaluate(() => process.platform);
    let parent = 600;
    while (sheetMaxHeight(parent, platform) < 770) parent += 1;
    parent = Math.min(parent, (await windowReach(s.app)).height);
    await (await mainWindow(s.app)).evaluate((w, h) => w.setContentSize(1440, h), parent);
    await expect.poll(() => parentHeightOf(s.app)).toBe(parent);
    const short = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
    expect((await sheetRule(s.app, short, parent)).scrolls).toBe(true);
    const body = short.locator('.d-body');
    await expect(body).toHaveAttribute('role', 'region');
    await expect(body).toHaveAttribute('tabindex', '0');
    expect(await short.locator('[data-testid="shortcut-row"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 29).length)).toBe(0);
    await body.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    const last = short.locator('[data-testid="shortcut-row"]').last();
    const [row, box] = await Promise.all([last.boundingBox(), body.boundingBox()]);
    expect(row!.y + row!.height).toBeLessThanOrEqual(box!.y + box!.height + 0.5);
    await closeSheet(short, 'Escape');
  } finally {
    await s.app.close();
  }
});

test('the ⌘/ sheet opened from a video reader lists the video\'s keys and not the PDF\'s, and fits a 1440 × 900 window', async ({}, testInfo) => {
  const s = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
    await importPaths(s.page, [path.join(FIXTURES, 'lecture-60s.mp4')]);
    await openItem(s.page, 'lecture-60s');
    await videoReady(s.page);
    await expect.poll(() => menuItemEnabled(s.app, 'app.shortcuts')).toBe(true);
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'app.shortcuts'));
    const titles = await sheet.locator('section[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(titles).toContain('동영상');
    // No 리더 group: ⌘F ends 동영상 and the panel modes and sidebar lists are lines of 앱 (design-spec 7.4); the PDF's other rows are not a video's.
    expect(titles).not.toContain('리더');
    const spoken = await sheet.locator('[data-testid="shortcut-row"] .visually-hidden').evaluateAll((els) => els.map((e) => e.textContent ?? ''));
    expect(spoken.some((x) => x.includes('K'))).toBe(true);
    expect(spoken.some((x) => x.includes('⌘G') || x.includes('Ctrl+G'))).toBe(false);
    expect(spoken.some((x) => x.includes('Ctrl+F') || x.includes('⌘F'))).toBe(true);
    // The tutor's panel and sidebar lines are usable in a video reader (M8b): ⌃⌘1 / ⌃⌘2 and ⌥⌘3 / ⌥⌘5, one line each.
    expect(spoken.filter((x) => x.includes('1 / ') && x.includes('2')).length).toBeGreaterThan(0);
    expect(spoken.some((x) => x.includes('3 / ') && x.includes('5'))).toBe(true);
    // 지금 화면 붙이기 (M8b): after ⌘F, in 동영상, with the consent the sheet assumes for a video reader.
    expect(spoken.filter((sp) => sp === acceleratorLabel('Shift+CmdOrCtrl+A', process.platform))).toHaveLength(1);
    const { natural } = await sheetRule(s.app, sheet, await parentHeightOf(s.app));
    // 772: two pixels of room are left; the unit pin (shortcuts.test.ts) holds the same number.
    expect(natural).toBeLessThanOrEqual(774);
    await closeSheet(sheet, 'Escape');
  } finally {
    await s.app.close();
  }
});
