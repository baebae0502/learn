// @m9a — M9a's screens in light and dark (spec 18 ① – ⑨), for the design critique's light and dark frames: on macOS a window shot of each (screencapture:
// the traffic lights, the sidebar's vibrancy, the window as a Mac shows it) and the page; Linux runs the file too and takes the page. The states are the
// scenes of tests/e2e/m9a-scenes.ts, the same the tour takes its baselines of: each is staged through the real app and asserted (`check`) before each
// theme's picture; the pictures are named m9a-<group>-<state>-<theme>.
//
// Beside the pictures: the Retina error of AC03 (a stroke and a highlight made at 200 % and 90 °, read back through pdf.js's own conversion, on every platform
// with the display's pixel ratio — m9a-retina-ac03.json), and on macOS the pen under a real pointer (CGEvent drags: m9a-real-pointer.json, the AC17 value of
// the reference machine's own input path).
//
// The carried re-shoots of the critiques (cursors on the dark page, flipped pop-overs checked clear of their mark, the t14 pen states, the eraser over a
// highlight, underline and note that stay, the cursor over a thick stroke, folded-none at 15 pt, real-text anchors, the lists at 1024 and 960 with the tutor,
// the flash on a drawn card) are states of these groups; each states what it is.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FIXTURES, KEY_CODE, nativeKeyCode, displayRoom, importPaths, launch, mainWindow, openItem, runMenuCommand, showItemPanel } from '../e2e/helpers';
import { M9A_EVIDENCE_GROUPS, M9A_GROUPS, plant, setTheme, strayFocus, type SceneCtx, type SceneGroup, type SceneShot } from '../e2e/m9a-scenes';
import { expectNoSeriousA11y } from '../e2e/a11y';
import { IS_MAC, focusApp, movePointer, nativeWindowShot, pageShot, record, tryExec, writeJson } from './capture';
import { switchDisplayFor } from './display-mac';

const TAG = { tag: '@m9a' };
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
      if (shot.focus !== true) expect(await strayFocus(shot.page ?? ctx.page), 'no ring on a control nobody asked for').toEqual([]);
      if (shot.axe === true && theme === 'light') await expectNoSeriousA11y(page, `m9a ${shot.name}`);
      if (shot.keepPointer !== true) await ctx.page.mouse.move(1439, 899).catch(() => undefined);
      const name = `m9a-${shot.name}-${theme}`;
      const style = await page.addStyleTag({ content: NO_CARET });
      try {
        await settle(page);
        const size = await page.evaluate(() => `window ${innerWidth}×${innerHeight}`);
        const description = `M9a ${shot.what} — ${theme}; ${size} (${group.id})`;
        // The sheet windows are their own pages: a window shot is of the main window (the sheet sits on it on a Mac).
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

for (const group of [...M9A_GROUPS, ...M9A_EVIDENCE_GROUPS]) {
  test(`M9a ${group.id}: ${group.what}`, TAG, async () => {
    test.setTimeout(360_000);
    // The scenes are built for their window (1440 × 900, the tour's). The runner's 1024 × 768 screen gives 1024 × 684, where the pen's marks
    // stand below the fold and the item panel folds while the checks pass (Mac all 48703731432: pdf and library failed on what they could not
    // reach). A mode whose work area holds the window is taken for the group, as the demo does for its recording, and put back after it.
    // A group whose pictures are of the runner's own window (`macDefault`: the narrow bar, the trashed tab at 684) runs on it as it is.
    const display = IS_MAC && group.macDefault !== true ? await switchDisplayFor({ width: group.size[0], height: group.size[1] }) : null;
    // The screens put back, then the switch recorded as the test's "display" annotation with whether they came back (review M3): a screen
    // left switched would give every suite after this one another display, so a failed restore fails the group too.
    const putBack = async () => {
      if (!display) return;
      await display.restore();
      test.info().annotations.push({ type: 'display', description: JSON.stringify(display.result) });
      expect.soft(display.result.restored, `the screens put back after the group (${JSON.stringify(display.result)})`).not.toBe(false);
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9a-shots-'));
    const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null }).catch(async (e: unknown) => {
      await putBack();
      throw e;
    });
    try {
      const room = await displayRoom(s.app);
      // A smaller window than the scenes' is not their picture: fail here, saying why, rather than on a mark the pointer cannot reach.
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

// ---- AC03 on this display: the error of a stroke and a highlight at 200 % and 90° ---------------------------------------------------------------------------

test('M9a AC03: the error of a stroke and of a highlight made at 200 % and 90° on this display (Retina on a Mac), and the pen under a real pointer on a Mac', TAG, async () => {
  test.setTimeout(240_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9a-ac03-'));
  const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  try {
    const { app, page } = s;
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [doc] = await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    const cases: Array<{ zoom: number; rotation: 0 | 90; maxErrorPt: number; points: number; dpr: number }> = [];
    for (const [zoom, command] of [[2, 0], [2, 1]] as const) {
      await page.getByTestId('pdf-zoom-field').fill(String(zoom * 100));
      await page.getByTestId('pdf-zoom-field').press('Enter');
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-zoom', String(zoom));
      if (command === 1) await runMenuCommand(app, 'reader.rotateCw');
      // A stroke through five points of the page div, read back from what was drawn: the saved points, turned back to the page div through pdf.js.
      const ids = await plant(page, doc!.id, doc!.revisionId, [{ type: 'ink', color: 2, size: 2, points: [[100, 200], [160, 260], [220, 200], [280, 260], [340, 200]] }]);
      const result = await page.evaluate(
        ([id]) => {
          const a = (window as unknown as { __learnAnnotations: { drawn(n: number): Array<{ id: string; points?: Array<[number, number]> }>; toPdf(n: number, x: number, y: number): [number, number] } }).__learnAnnotations;
          const d = a.drawn(0).find((x) => x.id === id)!;
          const want: Array<[number, number]> = [[100, 200], [160, 260], [220, 200], [280, 260], [340, 200]];
          const errs = (d.points ?? []).map((p, i) => Math.hypot(a.toPdf(0, p[0], p[1])[0] - a.toPdf(0, want[i]![0], want[i]![1])[0], a.toPdf(0, p[0], p[1])[1] - a.toPdf(0, want[i]![0], want[i]![1])[1]));
          return { max: Math.max(0, ...errs), n: errs.length, dpr: devicePixelRatio };
        },
        [ids[0]!] as const,
      );
      cases.push({ zoom, rotation: command === 1 ? 90 : 0, maxErrorPt: Math.round(result.max * 1000) / 1000, points: result.n, dpr: result.dpr });
    }
    writeJson('m9a-retina-ac03.json', { platform: `${process.platform}-${process.arch}`, devicePixelRatio: cases[0]?.dpr ?? 1, limitPt: 2, cases }, 'M9a AC03 on this display: the largest distance, in PDF points, between a stroke\'s points as planted and as drawn at 200 % (0° and after the rotation key), with the display\'s pixel ratio');
    for (const c of cases) expect(c.maxErrorPt, `AC03 at ${c.zoom * 100} % ${c.rotation}°`).toBeLessThanOrEqual(2);

    if (IS_MAC) await macPen(app, page, doc!.id);
    else record({ file: null, kind: 'data', description: 'M9a the pen under a real pointer', skipped: 'a Mac only (CGEvent drags)' });
  } finally {
    await s.app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** The pen drawn by the real pointer (CGEvent drags posted to the window): the reaction as the page's latency() has it, reported, never asserted (P6). */
async function macPen(app: Awaited<ReturnType<typeof launch>>['app'], page: Page, itemId: string): Promise<void> {
  await focusApp(app);
  await page.getByTestId('pdf-zoom-field').fill('100');
  await page.getByTestId('pdf-zoom-field').press('Enter');
  await page.getByTestId('pdf-stage').focus();
  await page.keyboard.press('p');
  const bounds = await (await mainWindow(app)).evaluate((w) => w.getContentBounds());
  const box = (await page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
  const x0 = bounds.x + box.x + 80;
  const y0 = bounds.y + box.y + 300;
  const points = Array.from({ length: 120 }, (_, i) => [x0 + i * 3, y0 + (i % 2 === 0 ? -14 : 14)] as const);
  const js = [
    "ObjC.import('CoreGraphics');",
    `var pts = ${JSON.stringify(points)};`,
    "function post(type, p) { $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, {x: p[0], y: p[1]}, $.kCGMouseButtonLeft)); }",
    '$.CGWarpMouseCursorPosition({x: pts[0][0], y: pts[0][1]});',
    'post($.kCGEventLeftMouseDown, pts[0]);',
    "for (var i = 1; i < pts.length; i++) { post($.kCGEventLeftMouseDragged, pts[i]); delay(0.0167); }",
    'post($.kCGEventLeftMouseUp, pts[pts.length - 1]);',
  ].join(' ');
  const before = (await page.evaluate(() => (window as unknown as { __learnAnnotations: { latency(): unknown[] } }).__learnAnnotations.latency().length));
  const r = await tryExec('osascript', ['-l', 'JavaScript', '-e', js], 30_000);
  const log = await page.evaluate((n) => (window as unknown as { __learnAnnotations: { latency(): Array<{ eventMs: number; frameMs: number }> } }).__learnAnnotations.latency().slice(n), before);
  const ms = log.map((l) => l.frameMs + 16.7 - l.eventMs).sort((a, b) => a - b);
  const p95 = ms.length > 0 ? ms[Math.min(ms.length - 1, Math.ceil(0.95 * ms.length) - 1)]! : null;
  writeJson('m9a-real-pointer.json', { ok: r.ok, samples: ms.length, reactionP95Ms: p95 === null ? null : Math.round(p95 * 10) / 10, medianMs: ms.length ? Math.round(ms[Math.floor(ms.length / 2)]! * 10) / 10 : null, budgetMs: 50, itemId, note: 'reported, judged on the reference machine' }, 'M9a AC17 on a Mac: the pen under a real pointer (CGEvent drags), the reaction of each point to the frame that drew it plus one frame');
}


// ---- ① 보기 in its icon form, focused, while a PDF opens -----------------------------------------------------------------------------------------------------

test('M9a ①: 보기 as its icon, focused while a PDF opens — the ring inside its 28 px box (the opening state is caught as it stands; a Mac window shot only when it was)', TAG, async () => {
  test.setTimeout(240_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9a-opening-'));
  const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  try {
    const { app, page } = s;
    const win = await mainWindow(app);
    await win.evaluate((w) => w.setContentSize(1024, 768));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1024);
    const items = await importPaths(page, [path.join(FIXTURES, 'big-1000.pdf'), path.join(FIXTURES, 'sample.pdf')]);
    const big = items.find((i) => i.title === 'big-1000')!;
    if ((await page.getByTestId('shell').getAttribute('data-sidebar')) === 'hidden') await runMenuCommand(app, 'view.toggleSidebar');
    await openItem(page, 'sample');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    // The first-run translation prompt answered 사용 안 함 through the prefs, before the panel shows: a click on it could come before the panel
    // drew it, and the opening pictures then held the prompt (Mac critique minor 6). The reader is the window less 240 and 320 = 464, the Mac's default.
    await page.evaluate(async () => {
      const r = await window.learn.prefs.get();
      if (r.ok && r.data.translation.enabled === null) await window.learn.prefs.set({ translation: { ...r.data.translation, enabled: false } });
    });
    await runMenuCommand(app, 'view.inspectorInfo'); // the 정보 panel (320)
    await expect(page.locator('[data-testid="translation-consent"][data-state="consent"]')).toHaveCount(0);
    await showItemPanel(app, page);
    await expect.poll(async () => Math.round((await page.getByTestId('content').boundingBox())?.width ?? 0)).toBe(464);
    await runMenuCommand(app, 'tab.close');
    await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
    // A tab of the thousand-page book each time: opened, the bar in its opening state is caught by an observer that focuses 보기 and says the ring, and the
    // picture is taken then; a run that was too late (the PDF was ready) is closed and tried again, up to eight times, and the gap is recorded when none was caught.
    for (const theme of THEMES) {
      await setTheme(page, theme);
      let caught: string | null = null;
      for (let attempt = 0; attempt < 8 && caught === null; attempt++) {
        await page.evaluate(() => {
          const w = window as unknown as { __open?: { ring: string; width: number } | null };
          w.__open = null;
          const watch = new MutationObserver(() => {
            const wrap = document.querySelector<HTMLElement>('.reader-toolbar .soft-disabled:has(> .view-menu-trigger)');
            const trigger = wrap?.querySelector<HTMLElement>('.view-menu-trigger');
            if (!wrap || !trigger || w.__open) return;
            trigger.setAttribute('data-force', 'focus');
            w.__open = { ring: getComputedStyle(wrap).outlineOffset, width: Math.round(document.querySelector('.reader')!.getBoundingClientRect().width) };
            watch.disconnect();
          });
          watch.observe(document.body, { subtree: true, childList: true, attributes: true });
        });
        await page.locator(`[data-testid="item-row"][data-item-id="${big.id}"]`).dblclick();
        await expect.poll(() => page.evaluate(() => (window as unknown as { __open?: unknown }).__open ?? null), { timeout: 5_000 }).not.toBeNull();
        const state = await page.evaluate(() => (window as unknown as { __open: { ring: string; width: number } }).__open);
        const still = (await page.locator('.reader-toolbar .soft-disabled:has(> .view-menu-trigger)').count()) > 0;
        if (still) {
          // The tool group is off while the PDF opens (its buttons stand dimmed, with a reason): the picture is also the disabled state of the tools.
          expect.soft(await page.getByTestId('annot-folded').getAttribute('aria-disabled'), 'the tools (here folded into 필기 ▾) are disabled while the PDF opens').toBe('true');
          const name = `m9a-view-icon-opening-${theme}`;
          const description = `M9a ① 보기 focused while the PDF opens, the wrapper's ring ${state.ring} (reader ${state.width} px) — ${theme}`;
          if (IS_MAC) await nativeWindowShot(app, name, description, { focus: false });
          await pageShot(page, name, description);
          caught = state.ring;
          expect.soft(state.ring, `the ring is inside the box (reader ${state.width} px)`).toBe('-2px');
        }
        await runMenuCommand(app, 'tab.close');
        await expect(page.getByTestId('pdf-viewer')).toHaveCount(0);
      }
      if (caught === null) for (const label of [theme]) record({ file: null, kind: 'page', description: `M9a ① 보기 focused while the PDF opens — ${label}`, skipped: 'the opening state was over before the picture could be taken in eight tries (the layout spec reads the ring in that state)' });
    }
    await setTheme(page, 'light');
  } finally {
    await s.app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


// ---- D31: the real ⌘Z and ⇧⌘Z on a Mac, outside a field and inside one -------------------------------------------------------------------------------------------------

test('M9a D31: the real ⌘Z and ⇧⌘Z (System Events key codes, never the menu) undo and redo a mark outside a field, and inside the note field ⌘Z is the field\'s own', TAG, async () => {
  test.skip(!IS_MAC, 'the real keys are a Mac\'s: Linux has no native Edit menu to receive them');
  test.setTimeout(240_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-m9a-keys-'));
  const s = await launch(path.join(dir, 'library'), path.join(dir, 'userdata'), { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  try {
    const { app, page } = s;
    await (await mainWindow(app)).evaluate((w) => w.setContentSize(1440, 900));
    const [doc] = await importPaths(page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await openItem(page, 'paragraphs');
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await page.waitForFunction(() => window.__learnPdf !== undefined);
    await focusApp(app);
    type A = { __learnAnnotations: { drawn(n: number): Array<{ id: string }>; state(id: string): { save: { state: string }; undo: number; redo: number } } };
    const count = () => page.evaluate(() => (window as unknown as A).__learnAnnotations.drawn(0).length);
    const [id] = await plant(page, doc!.id, doc!.revisionId, [{ type: 'highlight', color: 1, words: [0, 3] }]);
    await expect.poll(count).toBe(1);
    await expect.poll(() => page.evaluate((i) => (window as unknown as A).__learnAnnotations.state(i).save.state, doc!.id)).toBe('saved');
    await page.getByTestId('pdf-stage').focus();
    await nativeKeyCode(app, KEY_CODE.z, ['command']);
    await expect.poll(count, 'a real ⌘Z took the mark away').toBe(0);
    await nativeKeyCode(app, KEY_CODE.z, ['command', 'shift']);
    await expect.poll(count, 'a real ⇧⌘Z brought it back').toBe(1);
    // Inside the note field of the mark's pop-over: ⌘Z is the field's undo (the text), and the mark stays.
    const box = (await page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
    const mark = (await page.evaluate((i) => (window as unknown as { __learnAnnotations: { drawn(n: number): Array<{ id: string; box: { left: number; top: number; right: number; bottom: number } }> } }).__learnAnnotations.drawn(0).find((d) => d.id === i)!.box, id!));
    await page.mouse.click(box.x + (mark.left + mark.right) / 2, box.y + (mark.top + mark.bottom) / 2);
    const field = page.getByTestId('annot-pop-note');
    await expect(field).toBeVisible();
    await field.click();
    await page.keyboard.insertText('쓰는 중인 글');
    await expect(field).toHaveValue('쓰는 중인 글');
    await nativeKeyCode(app, KEY_CODE.z, ['command']);
    await expect(field, 'inside the field the real ⌘Z undid the typing').not.toHaveValue('쓰는 중인 글');
    expect(await count(), 'and the mark stayed').toBe(1);
    await nativeKeyCode(app, KEY_CODE.z, ['command', 'shift']);
    await expect(field, 'inside the field the real ⇧⌘Z did the typing again').toHaveValue('쓰는 중인 글');
    expect(await count(), 'and the mark still stood').toBe(1);
  } finally {
    await s.app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
