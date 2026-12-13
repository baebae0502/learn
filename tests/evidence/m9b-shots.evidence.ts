// @m9b — M9b's screens in light and dark (spec 18 M9b ① – ⑤), for the design critique's light and dark frames: on macOS a window shot of each
// (screencapture: the traffic lights, the sidebar's vibrancy, the window as a Mac shows it) and the page; Linux runs the file too and takes the page.
// The states are the scenes of tests/e2e/m9b-scenes.ts (the tour takes the same): each is staged through the real app with the fake agent and asserted
// (`check`) before each theme's picture; the pictures are named m9b-<state>-<theme>. The groups built for 1440 × 900 run on a Mac display mode that
// holds that window (m9a-shots' rule); the narrow tutor (320 and 380) runs on the runner's own window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { displayRoom, launch, mainWindow } from '../e2e/helpers';
import { M9B_EVIDENCE_GROUPS, M9B_GROUPS, setTheme, strayFocus, type SceneCtx, type SceneGroup, type SceneShot } from '../e2e/m9b-scenes';
import { expectNoSeriousA11y } from '../e2e/a11y';
import { IS_MAC, focusApp, movePointer, nativeWindowShot, pageShot } from './capture';
import { switchDisplayFor } from './display-mac';

const TAG = { tag: '@m9b' };
const THEMES = ['light', 'dark'] as const;
/** While a picture is taken: screencapture draws the caret wherever its blink is (a page shot hides it itself). */
const NO_CARET = '*, *::before, *::after { caret-color: transparent !important; }';

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ending = document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    await Promise.race([Promise.all(ending.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 3000))]);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
}

/** One state in both themes: its check, axe, and the pictures (the window on a Mac, then the page). */
function shooter(ctx: SceneCtx, group: SceneGroup): (shot: SceneShot) => Promise<void> {
  return async (shot) => {
    const page = shot.page ?? ctx.page;
    for (const theme of THEMES) {
      await setTheme(ctx.page, theme);
      await focusApp(ctx.app); // a tooltip opens in the window that is in front, on every platform
      await shot.before?.();
      await shot.check();
      if (shot.focus !== true) expect(await strayFocus(page), 'no ring on a control nobody asked for').toEqual([]);
      if (shot.axe === true && theme === 'light') await expectNoSeriousA11y(page, `m9b ${shot.name}`);
      if (shot.keepPointer !== true) await ctx.page.mouse.move(1439, 899).catch(() => undefined);
      const name = `m9b-${shot.name}-${theme}`;
      const style = await page.addStyleTag({ content: NO_CARET });
      try {
        await settle(page);
        const size = await page.evaluate(() => `window ${innerWidth}×${innerHeight}`);
        const description = `M9b ${shot.what} — ${theme}; ${size} (${group.id})`;
        if (IS_MAC) {
          const entry = await nativeWindowShot(ctx.app, name, description, { focus: false });
          expect.soft(entry.file, `${name}: the window shot (${entry.error ?? 'no error'})`).not.toBeNull();
        }
        await pageShot(page, name, description);
      } finally {
        await style.evaluate((el) => (el as Element).remove()).catch(() => undefined);
      }
    }
    await setTheme(ctx.page, 'light');
  };
}

for (const group of [...M9B_GROUPS, ...M9B_EVIDENCE_GROUPS]) {
  test(`M9b ${group.id}: ${group.what}`, TAG, async () => {
    test.setTimeout(360_000);
    // The scenes are built for their window (1440 × 900, the tour's): on the runner's 1024 × 768 screen a mode whose work area holds the window is taken
    // for the group and put back after it (m9a-shots' rule, Mac all 48703731432). A group whose pictures are of the runner's own window (`macDefault`:
    // the narrow tutor) runs on it as it is.
    const display = IS_MAC && group.macDefault !== true ? await switchDisplayFor({ width: group.size[0], height: group.size[1] }) : null;
    // The screens put back first, then the switch recorded as the test's "display" annotation with whether they came back: a screen left switched
    // would give every suite after this one another display, so a failed restore fails the group too.
    const putBack = async () => {
      if (!display) return;
      await display.restore();
      test.info().annotations.push({ type: 'display', description: JSON.stringify(display.result) });
      expect.soft(display.result.restored, `the screens put back after the group (${JSON.stringify(display.result)})`).not.toBe(false);
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9b-shots-'));
    const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null }).catch(async (e: unknown) => {
      await putBack();
      throw e;
    });
    try {
      const room = await displayRoom(s.app);
      // A smaller window than the scenes' is not their picture: stop here, saying why, rather than on a card the pointer cannot reach.
      if (group.macDefault !== true) expect([room.width >= group.size[0], room.height >= group.size[1]], `the display holds the window the scenes are built for, ${group.size[0]} × ${group.size[1]} (room ${room.width} × ${room.height}; display ${JSON.stringify(display?.result ?? 'not switched')})`).toEqual([true, true]);
      await (await mainWindow(s.app)).evaluate((w, [cw, ch]) => w.setContentSize(cw!, ch!), [Math.min(group.size[0], room.width), Math.min(group.size[1], room.height)] as const);
      if (IS_MAC) {
        await focusApp(s.app);
        await movePointer(512, 620);
      }
      const ctx: SceneCtx = { app: s.app, page: s.page };
      await group.run(ctx, shooter(ctx, group));
    } finally {
      await s.app.close().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
      await putBack();
    }
  });
}
