// The notes' save path through the real app, before any screen draws them (M9a, spec 7.3, 7.4, 16): annotations:apply from the
// page's window.learn, what the hooks read back from the library, the checked frame picture, the failure hook, and the temporary
// export written through the stubbed save panel. No screen: the API and the test hooks.
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { AnnotationOp } from '../../packages/domain/src/annotations';
import type { SourceAnchor } from '../../packages/domain/src/anchors';
import { annotationImage, annotationSaves, annotationRows, annotationTexts, applyOps, cardRows, failAnnotationSaves, seedAnnotations, waitSaved } from './annotation-helpers';
import { expectNoSeriousA11y } from './a11y';
import { holdReplies } from './dnd-helpers';
import { FIXTURES, backFromReader, clickToCloseSheet, closeReaderTab, rowByTitle, seedSessions, settled, specialRow, trashItems, expectTooltipText, expectWindow, hardKill, hoverLikeUser, importPaths, launch, mainWindow, openItem, runMenuCommand, saveDialogLog, stubSaveDialog } from './helpers';

const dirs = (i: { outputPath(...p: string[]): string }) => [i.outputPath('library'), i.outputPath('userdata')] as const;
const fixture = (name: string): string => path.join(FIXTURES, name);

test.beforeAll(() => {
  for (const name of ['korean.pdf', 'lecture-60s.mp4', 'frame-1280x720.jpg']) {
    if (!fs.existsSync(fixture(name))) throw new Error(`fixture missing: ${name} — run \`pnpm fixtures\``);
  }
});

const region = (revisionId: string): SourceAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex: 0, quads: [[0, 0, 10, 0, 0, 10, 10, 10]], coordinateSpace: 'pdf-user-space' });
const note = (revisionId: string, text: string, id: string = randomUUID()): AnnotationOp => ({ op: 'create', annotation: { id, type: 'note', color: 1, anchor: region(revisionId), body: { text } } });
const frame = (revisionId: string, id: string, data: string, width = 1280, height = 720): AnnotationOp => ({
  op: 'create',
  annotation: {
    id, type: 'frame', color: 1, anchor: { kind: 'video', revisionId, startMs: 5000, endMs: 5000, frame: { atMs: 5000, width: 1920, height: 1080 } },
    body: { text: '표', strokes: [] }, image: { width, height, data },
  },
});

async function pdfItem(s: Awaited<ReturnType<typeof launch>>) {
  const [item] = await importPaths(s.page, [fixture('korean.pdf')]);
  return item!;
}

test('the same operationId twice makes one row', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    const op = note(item.revisionId, '세포막은 선택적 투과성입니다');
    const operationId = randomUUID();
    const first = await applyOps(s.page, item.id, [op], operationId);
    const again = await applyOps(s.page, item.id, [op], operationId);
    expect(first).toMatchObject({ ok: true, data: { versions: [{ version: 1 }] } });
    expect(again).toEqual(first);
    const rows = await annotationRows(s.app, item.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'note', version: 1, operationId, deletedAt: null, body: { text: '세포막은 선택적 투과성입니다' } });
    expect(await annotationTexts(s.app, item.id)).toEqual([{ annotationId: rows[0]!.id, text: '세포막은 선택적 투과성입니다' }]);
  } finally {
    await s.app.close();
  }
});

test('a stale version rolls the whole batch back', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    const a = note(item.revisionId, '처음');
    if (a.op !== 'create') throw new Error('unreachable');
    expect(await applyOps(s.page, item.id, [a])).toMatchObject({ ok: true });
    const b = note(item.revisionId, '같이 가야 할 새 노트');
    const stale = await applyOps(s.page, item.id, [b, { op: 'update', id: a.annotation.id, expectedVersion: 7, body: { text: '낡은 판' } }]);
    expect(stale).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
    const rows = await annotationRows(s.app, item.id);
    expect(rows.map((r) => [r.id, r.version, (r.body as { text: string }).text])).toEqual([[a.annotation.id, 1, '처음']]);
    expect(await annotationTexts(s.app, item.id)).toHaveLength(1);
  } finally {
    await s.app.close();
  }
});

test('a frame with a broken JPEG is refused, and one main has checked is kept with its own digest', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    const id = randomUUID();
    const broken = await applyOps(s.page, video!.id, [frame(video!.revisionId, id, Buffer.from('this is not a jpeg').toString('base64'))]);
    expect(broken).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    const wrongSize = await applyOps(s.page, video!.id, [frame(video!.revisionId, id, fs.readFileSync(fixture('frame-1280x720.jpg')).toString('base64'), 1279, 720)]);
    expect(wrongSize).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await annotationRows(s.app, video!.id)).toEqual([]);
    expect(await annotationImage(s.app, id)).toBeNull();

    const bytes = fs.readFileSync(fixture('frame-1280x720.jpg'));
    const ok = await applyOps(s.page, video!.id, [frame(video!.revisionId, id, bytes.toString('base64'))]);
    expect(ok).toMatchObject({ ok: true });
    expect(await annotationImage(s.app, id)).toEqual({ sha256: createHash('sha256').update(bytes).digest('hex'), width: 1280, height: 720, bytes: bytes.length });
    const back = await s.page.evaluate((annotationId) => window.learn.annotations.image({ annotationId }), id);
    expect(back).toEqual({ ok: true, data: { mime: 'image/jpeg', data: bytes.toString('base64'), width: 1280, height: 720 } });
    expect(await cardRows(s.app, video!.id)).toEqual([]);
  } finally {
    await s.app.close();
  }
});

test('the failure hook fails the next saves with the code SQLite\'s error maps to, writes nothing, and then the saves work', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    for (const code of ['DISK_FULL', 'PERMISSION_DENIED', 'INTERNAL'] as const) {
      await failAnnotationSaves(s.app, 1, code);
      expect(await applyOps(s.page, item.id, [note(item.revisionId, code)])).toMatchObject({ ok: false, code });
    }
    expect(await annotationRows(s.app, item.id)).toEqual([]);
    expect(await applyOps(s.page, item.id, [note(item.revisionId, '이제 된다')])).toMatchObject({ ok: true });
    expect(await annotationRows(s.app, item.id)).toHaveLength(1);
  } finally {
    await s.app.close();
  }
});

test('waitSaved waits for a save main committed, and fails when none came', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    const since = (await annotationSaves(s.app)).ok;
    await expect(waitSaved(s.page, s.app, since, 700)).rejects.toThrow(/committed no new save/);
    // A save that fails does not count as saved.
    await failAnnotationSaves(s.app, 1, 'DISK_FULL');
    expect(await applyOps(s.page, item.id, [note(item.revisionId, 'x')])).toMatchObject({ ok: false });
    expect(await annotationSaves(s.app)).toEqual({ ok: since, failed: 1 });
    await expect(waitSaved(s.page, s.app, since, 700)).rejects.toThrow(/committed no new save/);
    const late = applyOps(s.page, item.id, [note(item.revisionId, 'y')]);
    await waitSaved(s.page, s.app, since, 5_000, false); // made through the API, so no tab changed a mark and no chip stands
    expect(await late).toMatchObject({ ok: true });
  } finally {
    await s.app.close();
  }
});

test('the seeding hook writes real notes in batches, and the page lists them', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    const { ids } = await seedAnnotations(s.app, item.id, { highlights: 520, notes: 3, ink: { strokes: 2, points: 20 }, pages: 4 });
    expect(ids).toHaveLength(525);
    const listed = await s.page.evaluate((itemId) => window.learn.annotations.list({ itemId }), item.id);
    expect(listed.ok && listed.data.annotations.length).toBe(525);
  } finally {
    await s.app.close();
  }
});

test('the temporary export writes the JSON it was given', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await pdfItem(s);
    const out = testInfo.outputPath('unsaved.json');
    await stubSaveDialog(s.app, out);
    const payload = {
      format: 'learn-unsaved-annotations' as const, formatVersion: 1 as const, exportedAt: new Date().toISOString(), item: { id: item.id, title: item.title },
      ops: [note(item.revisionId, '저장하지 못한 노트')], annotations: [],
    };
    const r = await s.page.evaluate((input) => window.learn.annotations.exportUnsaved(input as Parameters<typeof window.learn.annotations.exportUnsaved>[0]), { itemId: item.id, payload });
    expect(r).toEqual({ ok: true, data: { path: out } });
    expect(JSON.parse(fs.readFileSync(out, 'utf8'))).toEqual(payload);
    expect(fs.readdirSync(path.dirname(out)).filter((n) => n.includes('.part'))).toEqual([]);
    const [asked] = await saveDialogLog(s.app);
    expect(asked).toMatchObject({ title: '저장하지 못한 필기\u00a0내보내기', extensions: ['json'] });
    expect(path.basename(asked!.defaultPath!)).toMatch(/ 저장하지 못한 필기 \d{4}-\d{2}-\d{2} \d{4}\.json$/);
    await stubSaveDialog(s.app, null);
    expect(await s.page.evaluate((input) => window.learn.annotations.exportUnsaved(input as Parameters<typeof window.learn.annotations.exportUnsaved>[0]), { itemId: item.id, payload })).toEqual({ ok: true, data: null });
  } finally {
    await s.app.close();
  }
});

/** What the page's E2E hook (window.__learnAnnotations, annotations/annotationStore.ts) offers a test. */
interface AnnStore {
  getState(): {
    load(itemId: string): Promise<void>;
    act(itemId: string, ops: unknown[], opts: { when: 'now' | 'debounce'; undo: boolean }): void;
    items: Record<string, { records: Map<string, unknown> } | undefined>;
  };
}

/** Opens the PDF's reader tab and reads its annotations into this window's store (the screens that do so come later). */
async function openedPdf(s: Awaited<ReturnType<typeof launch>>) {
  const item = await pdfItem(s);
  await openItem(s.page, item.title);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await s.page.evaluate((id) => (window as unknown as { __learnAnnotations: AnnStore }).__learnAnnotations.getState().load(id), item.id);
  return item;
}

test('⌘Z and ⇧⌘Z away from a text field undo and redo the shown item\'s newest annotation step, and save it (R-D31: through the menu hook)', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await openedPdf(s);
    const id = randomUUID();
    // Nothing to undo yet: the command is on and does nothing.
    await runMenuCommand(s.app, 'edit.undo');
    expect(await annotationRows(s.app, item.id)).toHaveLength(0);
    let since = (await annotationSaves(s.app)).ok;
    await s.page.evaluate(([itemId, annotationId, revisionId]) => {
      (window as unknown as { __learnAnnotations: AnnStore }).__learnAnnotations.getState().act(itemId!, [{ kind: 'create', record: {
        id: annotationId!, itemId: itemId!, type: 'note', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
        anchor: { kind: 'pdf', revisionId: revisionId!, precision: 'region', pageIndex: 0, quads: [[0, 0, 10, 0, 0, 10, 10, 10]], coordinateSpace: 'pdf-user-space' }, body: { text: '되돌릴 노트' },
      } as never }], { when: 'now', undo: true });
    }, [item.id, id, item.revisionId]);
    await waitSaved(s.page, s.app, since);
    expect((await annotationRows(s.app, item.id)).filter((r) => r.deletedAt === null)).toHaveLength(1);
    since = (await annotationSaves(s.app)).ok;
    await runMenuCommand(s.app, 'edit.undo');
    await waitSaved(s.page, s.app, since);
    expect((await annotationRows(s.app, item.id)).filter((r) => r.deletedAt === null)).toHaveLength(0);
    since = (await annotationSaves(s.app)).ok;
    await runMenuCommand(s.app, 'edit.redo');
    await waitSaved(s.page, s.app, since);
    expect((await annotationRows(s.app, item.id)).filter((r) => r.deletedAt === null && r.id === id)).toHaveLength(1);
  } finally {
    await s.app.close();
  }
});

test('the context reports a PDF that takes marks with the select tool, and the annotation events reach the store: a save made elsewhere shows here', async ({}, testInfo) => {
  const s = await launch(...dirs(testInfo));
  try {
    const item = await openedPdf(s);
    await expect.poll(() => s.app.evaluate(() => (globalThis as { __learnMenuContext?: unknown }).__learnMenuContext ?? null)).toMatchObject({ view: 'viewer', pdfOpen: true, pdfAnnotatable: true });
    expect(await s.app.evaluate(() => (globalThis as { __learnMenuContext?: object }).__learnMenuContext)).not.toHaveProperty('annotationTool');
    expect(await s.page.evaluate((id) => (window as unknown as { __learnAnnotations: AnnStore }).__learnAnnotations.getState().items[id]?.records.size, item.id)).toBe(0);
    // Another window's save: rows written without this window's own call, then main's notice to the window (origin is the other sender's).
    await seedAnnotations(s.app, item.id, { highlights: 2, pages: 3 });
    await s.app.evaluate(({ BrowserWindow }, itemId) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('evt:annotations-changed', { itemId, reason: 'saved', origin: -1 });
    }, item.id);
    await expect.poll(() => s.page.evaluate((id) => (window as unknown as { __learnAnnotations: AnnStore }).__learnAnnotations.getState().items[id]?.records.size, item.id)).toBe(2);
  } finally {
    await s.app.close();
  }
});

// ---- AC06 (M9a spec 20.2, Task 15 part B): what survives a kill, undo and redo, and the failure path through the chip ----

interface Hook {
  getState(): {
    load(itemId: string): Promise<void>;
    act(itemId: string, ops: unknown[], opts: { when: 'now' | 'debounce'; undo: boolean }): void;
    items: Record<string, { records: Map<string, { id: string; color: number; version: number; body: unknown }>; save: { unsaved: number; state: string } } | undefined>;
  };
  drawn?(pageIndex: number): Array<{ id: string; type: string; box: { left: number; right: number; top: number; bottom: number } }>;
  state?(itemId: string): { loaded: boolean; undo: number; redo: number; tool: string; popover: string | null; save: { unsaved: number; state: string } };
}
type AnnPage = { __learnAnnotations: Hook };
const annState = (page: Page, itemId: string) => page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.state!(id), itemId);
const unsavedOf = (page: Page, itemId: string) => page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.getState().items[id]?.save.unsaved, itemId);

/** The PDF's tab open at 1440 x 900 with its pages drawn and its annotations read. */
async function readerOf(s: Awaited<ReturnType<typeof launch>>) {
  await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
  const item = await pdfItem(s);
  await openItem(s.page, item.title);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
  await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
  await s.page.waitForFunction(() => (window as unknown as AnnPage).__learnAnnotations?.drawn !== undefined);
  await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.state!(id).loaded, item.id)).toBe(true);
  return item;
}
const noteRecord = (itemId: string, revisionId: string, id: string, text: string, at: [number, number] = [60, 700]) => ({
  id, itemId, type: 'note', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
  anchor: { kind: 'pdf', revisionId, precision: 'region', pageIndex: 0, quads: [[at[0], at[1], at[0], at[1], at[0], at[1], at[0], at[1]]], coordinateSpace: 'pdf-user-space' }, body: { text },
});
const act = (page: Page, itemId: string, ops: unknown[], when: 'now' | 'debounce' = 'now') =>
  page.evaluate(([i, o, w]) => (window as unknown as AnnPage).__learnAnnotations.getState().act(i as string, o as unknown[], { when: w as 'now', undo: true }), [itemId, ops, when] as const);
const live = async (app: ElectronApplication, itemId: string) => (await annotationRows(app, itemId)).filter((r) => r.deletedAt === null);
const chip = (page: Page) => page.getByTestId('save-chip');

test('AC06: after "저장됨" a SIGKILL loses nothing - the same note comes back with its id, its version and its text', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  let s = await launch(lib, ud);
  let killed = false;
  try {
    const item = await readerOf(s);
    const id = randomUUID();
    const since = (await annotationSaves(s.app)).ok;
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, id, '죽어도 남는 노트') }]);
    await waitSaved(s.page, s.app, since);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved');
    await expect(chip(s.page)).toHaveText('저장됨');
    const before = await live(s.app, item.id);
    expect(before).toHaveLength(1);
    await hardKill(s.app);
    killed = true;
    s = await launch(lib, ud);
    killed = false;
    const after = await live(s.app, item.id);
    expect(after.map((r) => ({ id: r.id, version: r.version, body: r.body }))).toEqual(before.map((r) => ({ id: r.id, version: r.version, body: r.body })));
    expect(after[0]).toMatchObject({ id, body: { text: '죽어도 남는 노트' } });
  } finally {
    if (!killed) await s.app.close().catch(() => {});
  }
});

test('AC06: a pen stroke drawn for 1.2 s and killed with the pen still down comes back with the points of its first second (saved every 500 ms)', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  let s = await launch(lib, ud);
  let killed = false;
  try {
    const item = await readerOf(s);
    const box = (await s.page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
    await s.page.getByTestId('pdf-stage').focus();
    await s.page.keyboard.press('p');
    await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.state!(id).tool, item.id)).toBe('pen');
    // A wave: every vertex is a turn, so the saved stroke keeps each point it was given.
    const at = (i: number): [number, number] => [box.x + 60 + i * 20, box.y + 260 + (i % 2 === 0 ? -20 : 20)];
    await s.page.mouse.move(...at(0));
    await s.page.mouse.down();
    const t0 = Date.now();
    const fedAt: number[] = [0];
    for (let i = 1; Date.now() - t0 < 1_200 && i < 60; i += 1) {
      await s.page.mouse.move(...at(i), { steps: 2 });
      fedAt.push(Date.now() - t0);
      await s.page.waitForTimeout(55); // the pen is moved at a hand's pace; this is the stroke's own duration, not a wait for a state
    }
    await hardKill(s.app); // the pen is still down: nothing ran on release
    killed = true;
    s = await launch(lib, ud);
    killed = false;
    const rows = (await live(s.app, item.id)).filter((r) => r.type === 'ink');
    expect(rows, 'the stroke is there').toHaveLength(1);
    const points = (rows[0]!.body as { points: number[] }).points.length / 2;
    const first = fedAt.filter((ms) => ms <= 1_000 - 150).length; // fed in the first second, less the slack of a save that ran a little late
    expect(points, `at least the points of the first second (${first})`).toBeGreaterThanOrEqual(first);
  } finally {
    if (!killed) await s.app.close().catch(() => {});
  }
});

test('AC06: undo and redo work in one session for create, edit, colour and delete; ⌘Z in the pop-over\'s note field undoes the text and not the mark (positive control: outside it, the mark); after a relaunch there is nothing to undo (positive control: before it there was)', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  let s = await launch(lib, ud);
  try {
    const item = await readerOf(s);
    const id = randomUUID();
    const textOf = async () => (await live(s.app, item.id)).find((r) => r.id === id)?.body as { text?: string } | undefined;
    const saved = async () => expect.poll(() => unsavedOf(s.page, item.id)).toBe(0);
    // create, edit, colour, delete: four steps.
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, id, '처음') }]);
    await act(s.page, item.id, [{ kind: 'update', id, body: { text: '고침' } }]);
    await act(s.page, item.id, [{ kind: 'update', id, color: 3 }]);
    await act(s.page, item.id, [{ kind: 'delete', id }]);
    await saved();
    expect(await live(s.app, item.id)).toHaveLength(0);
    const undo = async (n: number, check: () => Promise<void>) => {
      await runMenuCommand(s.app, 'edit.undo');
      await expect.poll(() => s.page.evaluate((i) => (window as unknown as AnnPage).__learnAnnotations.state!(i).undo, item.id)).toBe(n);
      await saved();
      await check();
    };
    await undo(3, async () => expect((await textOf())?.text).toBe('고침')); // the delete
    await undo(2, async () => expect((await live(s.app, item.id)).find((r) => r.id === id)?.color).toBe(1)); // the colour
    await undo(1, async () => expect((await textOf())?.text).toBe('처음')); // the edit
    await undo(0, async () => expect(await live(s.app, item.id)).toHaveLength(0)); // the create
    for (const step of ['처음', '처음', '고침', '고침', null] as const) {
      await runMenuCommand(s.app, 'edit.redo');
      await saved();
      if (step === null) expect(await live(s.app, item.id)).toHaveLength(0);
    }
    expect((await annState(s.page, item.id)).redo).toBe(0);
    // Back to the live note for the text-field cases: undo the delete, and open its pop-over with a press.
    await undo(3, async () => expect((await textOf())?.text).toBe('고침'));
    const d = (await s.page.evaluate(() => (window as unknown as AnnPage).__learnAnnotations.drawn!(0))).find((x) => x.id === id)!;
    const b = (await s.page.locator('.pdfViewer .page[data-page-number="1"]').boundingBox())!;
    await s.page.mouse.click(b.x + (d.box.left + d.box.right) / 2, b.y + (d.box.top + d.box.bottom) / 2);
    const field = s.page.getByTestId('annot-pop-note');
    await expect(field).toBeVisible();
    await field.focus();
    await s.page.keyboard.press('End');
    await s.page.keyboard.type(' 추가');
    await expect(field).toHaveValue('고침 추가');
    const mod = 'ControlOrMeta+z';
    await s.page.keyboard.press(mod);
    await expect(field, 'the text is undone in the field').not.toHaveValue('고침 추가');
    expect((await textOf())?.text, 'and the note itself is not taken away').toMatch(/^고침/);
    expect(await live(s.app, item.id)).toHaveLength(1);
    // Outside the field (the stage focused, the pop-over gone) the same chord is the mark's undo: the control.
    await s.page.keyboard.press('Escape');
    await expect(s.page.getByTestId('annot-pop')).toHaveCount(0);
    await s.page.getByTestId('pdf-stage').focus();
    const undone = (await annState(s.page, item.id)).undo;
    await runMenuCommand(s.app, 'edit.undo');
    await expect.poll(() => s.page.evaluate((i) => (window as unknown as AnnPage).__learnAnnotations.state!(i).undo, item.id)).toBeLessThan(undone);
    // A quit and a new run: the stacks are gone, so the command is on and does nothing.
    await saved();
    const rowsBefore = await annotationRows(s.app, item.id);
    expect(rowsBefore.length).toBeGreaterThan(0);
    await s.app.close();
    s = await launch(lib, ud);
    // The tab is opened again so the store is loaded, with empty stacks; the attempt is made there, and read once the command has reached the store.
    // The kept tab comes back open, or the library shows its row: either way the PDF is in front.
    await expect.poll(async () => (await s.page.getByTestId('pdf-viewer').count()) + (await s.page.getByTestId('item-row').count())).toBeGreaterThan(0);
    if ((await s.page.getByTestId('pdf-viewer').count()) === 0) await openItem(s.page, item.title);
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-pages', /^[1-9]/);
    await s.page.waitForFunction(() => (window as unknown as AnnPage).__learnAnnotations?.drawn !== undefined);
    await expect.poll(() => s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.state!(id).loaded, item.id)).toBe(true);
    expect(await annState(s.page, item.id)).toMatchObject({ undo: 0, redo: 0 });
    await s.page.getByTestId('pdf-stage').focus();
    // The wait is for the command itself: the store's undo is wrapped to count its calls and to read what was queued the moment it returns (an undo that
    // wrote would have queued it in that same call, `when: 'now'`), so nothing here rests on how long a write takes.
    await s.page.evaluate(() => {
      const store = (window as unknown as AnnPage).__learnAnnotations as unknown as { getState(): { undo(id: string): unknown; items: Record<string, { save: { unsaved: number } }> }; setState(p: object): void };
      const w = window as unknown as { __undoCalls: number; __undoQueued: number };
      w.__undoCalls = 0;
      w.__undoQueued = -1;
      const undo = store.getState().undo;
      store.setState({
        undo: (id: string) => {
          const r = undo(id);
          w.__undoCalls += 1;
          w.__undoQueued = store.getState().items[id]?.save.unsaved ?? -1;
          return r;
        },
      });
    });
    await runMenuCommand(s.app, 'edit.undo');
    await expect.poll(() => s.page.evaluate(() => (window as unknown as { __undoCalls: number }).__undoCalls), { message: 'the undo command reached the store' }).toBe(1);
    expect(await s.page.evaluate(() => (window as unknown as { __undoQueued: number }).__undoQueued), 'the undo queued nothing').toBe(0);
    expect(await annState(s.page, item.id)).toMatchObject({ undo: 0, redo: 0, save: { unsaved: 0 } });
    expect((await annotationSaves(s.app)).ok, 'nothing was written by the undo').toBe(0);
    expect(await annotationRows(s.app, item.id)).toEqual(rowsBefore);
  } finally {
    await s.app.close().catch(() => {});
  }
});

test('a wrapped label-only tooltip (the failed chip\'s) hugs its longest line', async ({}, testInfo) => {
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const item = await readerOf(s);
    await failAnnotationSaves(s.app, 2, 'DISK_FULL');
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, randomUUID(), '저장하지 못한 노트') }]);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await s.page.mouse.move(700, 500);
    await chip(s.page).hover();
    const tip = s.page.getByRole('tooltip');
    await expect(tip).toBeVisible();
    // The box settles once measured: its width is its longest line plus its padding (and the 1 px the measure adds), not the 280 maximum.
    await expect.poll(async () => {
      return tip.evaluate((el) => {
        const lines = new Map<number, number>();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const q of r.getClientRects()) if (q.width > 0) lines.set(Math.round(q.top), Math.max(lines.get(Math.round(q.top)) ?? 0, q.width));
        }
        const cs = getComputedStyle(el);
        const slack = el.getBoundingClientRect().width - Math.max(...lines.values()) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return lines.size === 2 && slack >= 0 && slack <= 3;
      });
    }, { message: 'two lines, the box within 3 px of its longest' }).toBe(true);
  } finally {
    await s.app.close();
  }
});

test('AC06: two failed saves show 저장하지 못함, whose pop-over names the cause and the count that stays, writes the temporary export, and 다시 시도 ends in 저장됨', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const item = await readerOf(s);
    const id = randomUUID();
    await expect(chip(s.page), 'no chip before this tab changed a mark').toHaveCount(0);
    await failAnnotationSaves(s.app, 2, 'DISK_FULL');
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, id, '저장하지 못한 노트') }]);
    // The save, its one retry after 2 s, and then the state is failed.
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await expect(chip(s.page)).toHaveText('저장하지 못함');
    expect(await annotationSaves(s.app)).toMatchObject({ failed: 2 });
    expect(await live(s.app, item.id)).toHaveLength(0);
    await expect(s.page.getByTestId('save-chip-alert')).toHaveText('필기를 저장하지 못했습니다');
    await chip(s.page).click();
    const panel = s.page.getByTestId('save-panel');
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())!.width).toBeCloseTo(320, 0);
    await expect(panel.getByRole('heading')).toHaveText('필기를 저장하지 못했습니다');
    await expect(s.page.getByTestId('save-panel-cause')).toHaveText('디스크\u00a0공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.');
    await expect(s.page.getByTestId('save-panel-kept')).toHaveText('저장하지 못한 필기 1개는 이\u00a0창을 닫기 전까지 남아 있습니다.');
    await expect(s.page.getByTestId('save-retry'), 'the default button holds the focus').toBeFocused();
    // 임시 내보내기…: the JSON file holds the note.
    const out = testInfo.outputPath('unsaved-note.json');
    await stubSaveDialog(s.app, out);
    await s.page.getByTestId('save-export').click();
    await expect.poll(() => fs.existsSync(out)).toBe(true);
    const file = JSON.parse(fs.readFileSync(out, 'utf8')) as { format: string; item: { id: string }; ops: Array<{ op: string; annotation?: { body: { text: string } } }> };
    expect(file).toMatchObject({ format: 'learn-unsaved-annotations', item: { id: item.id } });
    expect(JSON.stringify(file.ops)).toContain('저장하지 못한 노트');
    // esc closes the pop-over and the chip is where the focus goes back.
    await s.page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(chip(s.page)).toBeFocused();
    // 다시 시도: stored, and "저장됨".
    await chip(s.page).click();
    await s.page.getByTestId('save-retry').click();
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved');
    await expect(chip(s.page)).toHaveText('저장됨');
    // The failed chip that held the focus is gone: the focus goes to its successor, not to the page's body.
    await expect(chip(s.page), 'after 다시 시도 the focus stays on the chip').toBeFocused();
    expect((await live(s.app, item.id)).map((r) => r.id)).toEqual([id]);
    expect(fs.readdirSync(path.dirname(out)).filter((n) => n.includes('.part'))).toEqual([]);
  } finally {
    await s.app.close().catch(() => {});
  }
});

test('AC06: a quit while a save has failed stops behind the sheet; 취소 keeps the window, 임시 내보내기… writes the file (the words typed on after the failure too) and comes back, 끝내기 quits', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const item = await readerOf(s);
    // The save, its retry and the flush of the quit: nothing is stored.
    await failAnnotationSaves(s.app, 4, 'DISK_FULL');
    const noteId = randomUUID();
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, noteId, '끝내도 남길 노트') }]);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    // The person keeps typing after the failure (re-review N1): an edit of a note main never stored.
    await act(s.page, item.id, [{ kind: 'update', id: noteId, body: { text: '끝내도 남길 노트, 그리고 이어 쓴 글' } }], 'debounce');
    const quit = () => s.app.evaluate(({ app }) => app.quit());
    let sheet = await expectWindow(s.app, 'sheet', quit);
    await expect(sheet.getByTestId('sheet-root')).toHaveAttribute('data-kind', 'unsavedAnnotations');
    await expect(sheet.getByTestId('unsaved-title')).toHaveText('필기 1개를 저장하지 못했습니다');
    await expect(sheet.getByTestId('unsaved-text')).toHaveText('끝내면 저장하지 못한 필기를 잃습니다. 임시로 내보내 두면 파일에서 내용을 확인할 수 있습니다.');
    await expect(sheet.getByTestId('unsaved-cancel'), '취소 is the default').toBeFocused();
    await clickToCloseSheet(sheet, sheet.getByTestId('unsaved-cancel'));
    await expect(s.page.getByTestId('pdf-viewer')).toBeVisible(); // still here
    // Again: 임시 내보내기… writes the file, then the sheet is back.
    const out = testInfo.outputPath('quit-unsaved.json');
    await stubSaveDialog(s.app, out);
    sheet = await expectWindow(s.app, 'sheet', quit);
    const first = sheet;
    const back = expectWindow(s.app, 'sheet', async () => {
      await first.getByTestId('unsaved-export').click().catch(() => {});
    });
    sheet = await back;
    await expect.poll(() => fs.existsSync(out)).toBe(true);
    // One create with the words as they stand: an update of a note never stored would name version 0, which main's schema refuses.
    const file = JSON.parse(fs.readFileSync(out, 'utf8')) as { ops: Array<{ op: string; annotation?: { id: string; body: { text: string } } }> };
    expect(file.ops).toEqual([{ op: 'create', annotation: expect.objectContaining({ id: noteId, body: { text: '끝내도 남길 노트, 그리고 이어 쓴 글' } }) }]);
    // 끝내기 lets the app go.
    const exited = s.app.waitForEvent('close');
    await sheet.getByTestId('unsaved-quit').click().catch(() => {});
    await exited;
  } finally {
    await s.app.close().catch(() => {});
  }
});

// ---- The save chip itself (spec 7.7, N19), both toolbars, and a tab that waits for its flush (spec 7.8) ----

test('the chip: nothing until this tab changes a mark; a save under 300 ms goes straight to 저장됨 and never draws 저장하는 중; a held save does (positive control); the tooltip has the time; waitSaved waits for it', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(...dirs(testInfo));
  try {
    const item = await readerOf(s);
    await expect(chip(s.page)).toHaveCount(0);
    await s.page.evaluate(() => {
      const w = window as unknown as { __chipStates: string[] };
      w.__chipStates = [];
      new MutationObserver(() => {
        const el = document.querySelector('[data-testid="save-chip"]');
        const state = el?.getAttribute('data-state') ?? 'none';
        if (w.__chipStates.at(-1) !== state) w.__chipStates.push(state);
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
    });
    // A quick save: 저장됨 at once (the first one has no time to show before it, so nothing stands until it is there).
    let since = (await annotationSaves(s.app)).ok;
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, randomUUID(), '빠른 저장') }]);
    await waitSaved(s.page, s.app, since);
    await expect(chip(s.page)).toHaveText('저장됨');
    expect(await s.page.evaluate(() => (window as unknown as { __chipStates: string[] }).__chipStates)).not.toContain('saving');
    // Only the failure speaks (spec 7.7): the saving and saved chip is no live region, and a Tab onto it reads its state and time.
    await expect(chip(s.page)).not.toHaveAttribute('role', 'status');
    await expect(s.page.getByTestId('reader-toolbar').locator('[aria-live], [role="status"], [role="alert"]').and(s.page.locator(':not([data-testid="save-chip-alert"])'))).toHaveCount(0);
    await expect(chip(s.page)).toHaveAttribute('aria-label', /^필기를 모두 저장했습니다 · (오전|오후) \d{1,2}:\d{2}$/);
    // The tooltip says when.
    await hoverLikeUser(s.page, 'save-chip');
    await expectTooltipText(s.page, /^필기를 모두 저장했습니다 · (오전|오후) \d{1,2}:\d{2}$/, 'save-chip');
    // A held save is drawn after 300 ms, and the chip returns to 저장됨 with it.
    await holdReplies(s.app, ['annotations:apply'], 1_200);
    since = (await annotationSaves(s.app)).ok;
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, randomUUID(), '느린 저장', [60, 600]) }]);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saving');
    await expect(chip(s.page)).toHaveText('저장하는 중');
    await waitSaved(s.page, s.app, since);
    await holdReplies(s.app, ['annotations:apply'], 0);
    await expect(chip(s.page)).toHaveText('저장됨');
    expect(await s.page.evaluate(() => (window as unknown as { __chipStates: string[] }).__chipStates)).toContain('saving');
  } finally {
    await s.app.close().catch(() => {});
  }
});

/** The left edge of every control of a bar except the chip's own, by test id or role+name: what must not move when the chip first appears. */
const barXs = (bar: import('@playwright/test').Locator) =>
  bar.evaluate((el) => [...el.querySelectorAll('button, input, [role="separator"], [role="spinbutton"]')]
    .filter((c) => !c.closest('.save-chip'))
    .map((c) => `${c.getAttribute('data-testid') ?? c.getAttribute('aria-label') ?? c.getAttribute('role')}@${Math.round(c.getBoundingClientRect().left)}`));
/**
 * The bar once the shell is drawn for the window's width. innerWidth changes before the shell follows it: from 1440 to 960 the sidebar is drawn at
 * 160 for a frame, then at 240, and the bar folds its tools a frame after that (CI 48694231272 read the first: pdf-history-back@172, the tools
 * unfolded). Two reads a settle apart (a round trip to main and three frames) agree.
 */
async function standingBarXs(page: Page, bar: import('@playwright/test').Locator, width: number): Promise<string[]> {
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
  let last: string[] = [];
  await expect.poll(async () => {
    const now = await barXs(bar);
    const same = JSON.stringify(now) === JSON.stringify(last);
    last = now;
    if (!same) await settled(page);
    return same;
  }, { message: 'the bar stands as it is drawn for this width' }).toBe(true);
  return last;
}

for (const width of [1440, 960]) {
  test(`nothing in the PDF toolbar moves when the chip first appears, at ${width} (the slot is reserved from the start)`, async ({}, testInfo) => {
    test.setTimeout(120_000);
    const s = await launch(...dirs(testInfo));
    try {
      await (await mainWindow(s.app)).evaluate((w, wd) => w.setContentSize(wd, 900), width);
      const item = await readerOf(s);
      await (await mainWindow(s.app)).evaluate((w, wd) => w.setContentSize(wd, 900), width);
      const bar = s.page.getByTestId('reader-toolbar');
      await expect(chip(s.page)).toHaveCount(0);
      const before = await standingBarXs(s.page, bar, width);
      expect(before.length).toBeGreaterThan(6);
      const since = (await annotationSaves(s.app)).ok;
      await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, randomUUID(), '자리') }]);
      await waitSaved(s.page, s.app, since);
      await expect(chip(s.page)).toHaveText(width === 1440 ? '저장됨' : /^(저장됨)?$/);
      expect(await barXs(bar), 'every control stands where it stood').toEqual(before);
    } finally {
      await s.app.close().catch(() => {});
    }
  });
}

test('nothing in the video toolbar moves when the chip first appears', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(...dirs(testInfo));
  try {
    await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    await openItem(s.page, video!.title);
    const bar = s.page.getByTestId('video-toolbar');
    await expect(bar).toBeVisible();
    await s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.getState().load(id), video!.id);
    const before = await barXs(bar);
    expect(before.length).toBeGreaterThan(2);
    const since = (await annotationSaves(s.app)).ok;
    await act(s.page, video!.id, [{
      kind: 'create',
      record: {
        id: randomUUID(), itemId: video!.id, type: 'memo', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
        anchor: { kind: 'video', revisionId: video!.revisionId, startMs: 1000, endMs: 1000 }, body: { text: '시간 메모' },
      },
    }]);
    await waitSaved(s.page, s.app, since);
    await expect(bar.getByTestId('save-chip')).toHaveText('저장됨');
    expect(await barXs(bar)).toEqual(before);
  } finally {
    await s.app.close().catch(() => {});
  }
});

test('the failed chip is a Tab stop between the tools and 찾기, ↩ opens its pop-over with the focus inside, esc gives the focus back, and axe finds nothing serious', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(...dirs(testInfo));
  try {
    const item = await readerOf(s);
    await failAnnotationSaves(s.app, 2, 'PERMISSION_DENIED');
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, randomUUID(), '읽기 전용') }]);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await chip(s.page).focus();
    await expect(chip(s.page)).toBeFocused();
    await s.page.keyboard.press('Tab');
    await expect(s.page.getByTestId('pdf-find')).toBeFocused();
    await s.page.keyboard.press('Shift+Tab');
    await expect(chip(s.page)).toBeFocused();
    await s.page.keyboard.press('Enter');
    await expect(s.page.getByTestId('save-panel')).toBeVisible();
    await expect(s.page.getByTestId('save-panel-cause')).toHaveText('라이브러리 폴더에 쓸 수 없습니다. 폴더 권한을 확인한 뒤 다시 시도하세요.');
    await expect(s.page.getByTestId('save-retry')).toBeFocused();
    await expectNoSeriousA11y(s.page, 'the save failure pop-over');
    await s.page.keyboard.press('Tab');
    await expect(s.page.getByTestId('save-export')).toBeFocused(); // Tab wraps inside the pop-over: export first, retry last
    await s.page.keyboard.press('Escape');
    await expect(s.page.getByTestId('save-panel')).toHaveCount(0);
    await expect(chip(s.page)).toBeFocused();
    await expectNoSeriousA11y(s.page, 'the failed save chip');
  } finally {
    await s.app.close().catch(() => {});
  }
});

test('the video toolbar has the same chip, between 자막 and the panel toggle', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(...dirs(testInfo));
  try {
    await (await mainWindow(s.app)).evaluate((w) => w.setContentSize(1440, 900));
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    await openItem(s.page, video!.title);
    const bar = s.page.getByTestId('video-toolbar');
    await expect(bar).toBeVisible();
    await expect(chip(s.page)).toHaveCount(0);
    await s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.getState().load(id), video!.id);
    const since = (await annotationSaves(s.app)).ok;
    await act(s.page, video!.id, [{
      kind: 'create',
      record: {
        id: randomUUID(), itemId: video!.id, type: 'memo', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
        anchor: { kind: 'video', revisionId: video!.revisionId, startMs: 1000, endMs: 1000 }, body: { text: '시간 메모' },
      },
    }]);
    await waitSaved(s.page, s.app, since);
    await expect(bar.getByTestId('save-chip')).toHaveText('저장됨');
    const order = await bar.evaluate((el) => [...el.children].map((c) => c.getAttribute('data-testid') ?? c.getAttribute('role') ?? c.className.split(' ')[0]));
    const at = (k: string) => order.findIndex((x) => x === k);
    expect(at('save-chip')).toBeGreaterThan(-1);
    expect(at('save-chip')).toBeLessThan(order.length - 2); // before the separator and the panel toggle
    await expectNoSeriousA11y(s.page, 'the video toolbar with the save chip');
  } finally {
    await s.app.close().catch(() => {});
  }
});

test('a tab waiting for its annotations is dimmed and busy, a second close of it is ignored, and it goes once they are stored (spec 7.8)', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const s = await launch(...dirs(testInfo));
  try {
    const item = await readerOf(s);
    await holdReplies(s.app, ['annotations:apply'], 1_500);
    const id = randomUUID();
    await act(s.page, item.id, [{ kind: 'create', record: noteRecord(item.id, item.revisionId, id, '닫기 전의 노트') }]);
    await expect.poll(() => unsavedOf(s.page, item.id)).toBe(1);
    await runMenuCommand(s.app, 'tab.close');
    await runMenuCommand(s.app, 'tab.close'); // a double close: the second finds the tab already waiting
    const waiting = s.page.locator('.tab-item[data-closing]');
    await expect(waiting).toHaveCount(1);
    await expect(waiting).toHaveAttribute('aria-busy', 'true');
    await expect(s.page.getByTestId('pdf-viewer'), 'still open while it waits').toBeVisible();
    await expect(s.page.getByTestId('pdf-viewer')).toHaveCount(0, { timeout: 8_000 });
    await holdReplies(s.app, ['annotations:apply'], 0);
    expect((await live(s.app, item.id)).map((r) => r.id)).toEqual([id]);
    await expect(s.page.locator('.tab-item[data-closing]')).toHaveCount(0);
  } finally {
    await s.app.close().catch(() => {});
  }
});

// ---- Screens for the design critique (T15 part B): 1440 x 900, light and dark; written only when LEARN_T15_SHOTS names a folder, never a check ----

const T15_SHOTS = process.env['LEARN_T15_SHOTS'];

async function shotOf(page: Page, name: string, o: { clip?: boolean } = {}): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
    await page.waitForTimeout(400); // the repaint after the theme change; there is no state to wait on
    await page.screenshot({ path: path.join(T15_SHOTS!, `${name}-${theme}.png`), ...(o.clip ? { clip: { x: 0, y: 0, width: 1440, height: 130 } } : {}) });
  }
  await page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
}

test('screens for the design critique (T15): the chip in each state with its focus rings, hover and tooltips, the pop-over and the failure panel by cause, the folded bar at 13 and 15 pt, the PDF bar at 960, the video toolbar (whole, at 960 and icon only), the sheet, the four purge sentences, the check sentence, the tab waiting', async ({}, testInfo) => {
  test.skip(T15_SHOTS === undefined, 'written only for the critique (LEARN_T15_SHOTS)');
  test.setTimeout(420_000);
  fs.mkdirSync(T15_SHOTS!, { recursive: true });
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud, { env: { LEARN_E2E_SETTINGS: '' }, colorScheme: null });
  const settle = () => expect.poll(() => s.page.evaluate(() => document.querySelectorAll('[data-entering], [data-exiting]').length)).toBe(0);
  const resize = async (w: number) => (await mainWindow(s.app)).evaluate((win, wd) => win.setContentSize(wd, 900), w);
  try {
    let cur = await readerOf(s);
    const make = (text: string, at: [number, number]) => act(s.page, cur.id, [{ kind: 'create', record: noteRecord(cur.id, cur.revisionId, randomUUID(), text, at) }]);
    await shotOf(s.page, 'chip-none');
    // saving: a held save.
    await holdReplies(s.app, ['annotations:apply'], 4_000);
    await make('하나', [60, 700]);
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saving');
    await s.page.mouse.move(700, 600);
    await shotOf(s.page, 'chip-saving');
    await hoverLikeUser(s.page, 'save-chip');
    await expect(s.page.getByRole('tooltip')).toBeVisible();
    await shotOf(s.page, 'chip-saving-tooltip');
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    await holdReplies(s.app, ['annotations:apply'], 0);
    await s.page.mouse.move(700, 600);
    await shotOf(s.page, 'chip-saved');
    await hoverLikeUser(s.page, 'save-chip');
    await expect(s.page.getByRole('tooltip')).toBeVisible();
    await shotOf(s.page, 'chip-saved-tooltip');
    // The Tab ring on the saved chip (arrived at from 찾기 with Shift+Tab, so the ring is the keyboard's).
    await s.page.mouse.move(700, 600);
    await s.page.getByTestId('pdf-find').focus();
    await s.page.keyboard.press('Shift+Tab');
    await expect(chip(s.page)).toBeFocused();
    await shotOf(s.page, 'focus-saved');
    // Failed, by cause: the chip, the pop-over, and the retry that brings 저장됨 back.
    let at = 600;
    for (const [code, name] of [['DISK_FULL', 'diskFull'], ['PERMISSION_DENIED', 'readOnly'], ['INTERNAL', 'other']] as const) {
      await failAnnotationSaves(s.app, 2, code);
      await make(`실패 ${name}`, [60, at]);
      at -= 60;
      await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
      await s.page.mouse.move(700, 600);
      await shotOf(s.page, `chip-failed-${name}`);
      if (name === 'diskFull') {
        await hoverLikeUser(s.page, 'save-chip');
        await expect(s.page.getByRole('tooltip')).toBeVisible();
        await shotOf(s.page, 'chip-failed-tooltip');
        await s.page.mouse.move(700, 600);
        await s.page.getByTestId('pdf-find').focus();
        await s.page.keyboard.press('Shift+Tab');
        await expect(chip(s.page)).toBeFocused();
        await shotOf(s.page, 'focus-failed');
        await s.page.keyboard.press('Enter'); // from the keyboard: the focus stands on 다시 시도
        await expect(s.page.getByTestId('save-retry')).toBeFocused();
        await settle();
        await shotOf(s.page, 'focus-popover');
        await s.page.keyboard.press('Escape');
        await expect(s.page.getByTestId('save-panel')).toHaveCount(0);
        await expect(chip(s.page)).toBeFocused();
        await settle();
        await shotOf(s.page, 'focus-esc');
        await s.page.mouse.move(700, 600);
      }
      await chip(s.page).click();
      await expect(s.page.getByTestId('save-panel')).toBeVisible();
      await settle();
      await shotOf(s.page, `popover-${name}`);
      await s.page.getByTestId('save-retry').click();
      await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    }
    // A hover on the failed chip, with the pointer on it and nothing open.
    await failAnnotationSaves(s.app, 2, 'DISK_FULL');
    await make('호버', [60, at]);
    at -= 60;
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await chip(s.page).hover();
    await shotOf(s.page, 'chip-failed-hover');
    await chip(s.page).click();
    await s.page.getByTestId('save-retry').click();
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    // The PDF bar at 960 (the reader narrows with the panels on), saved.
    await resize(960);
    await s.page.mouse.move(700, 600);
    await shotOf(s.page, 'pdf-960-saved');
    await resize(1440);

    // The folded bar (a 440 reader), 13 and 15 pt, saved and failed, on a PDF whose pages are Latin text (the fixture above has a page that reads as broken Hangul).
    await closeReaderTab(s.page);
    const [paper] = await importPaths(s.page, [fixture('paper-100.pdf')]);
    await openItem(s.page, paper!.title);
    await expect(s.page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered', /^[1-9]/);
    await s.page.waitForFunction(() => (window as unknown as AnnPage).__learnAnnotations?.drawn !== undefined);
    cur = paper!;
    await s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.getState().load(id), cur.id);
    await resize(1000);
    await expect.poll(() => s.page.getByTestId('reader-toolbar').evaluate((bar) => (bar.querySelector('[data-testid="annot-folded"]') ? 1 : 0))).toBe(1);
    for (const pt of [13, 15] as const) {
      await s.page.evaluate((fontSize) => window.learn.prefs.set({ fontSize }), pt);
      await expect.poll(() => s.page.evaluate(() => document.documentElement.dataset['fontSize'])).toBe(String(pt));
      await s.page.mouse.move(700, 600);
      await shotOf(s.page, `folded-none-${pt}pt`);
      if (pt === 13) {
        await make('접힌 처음', [60, at]);
        await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
      }
      await s.page.mouse.move(700, 600);
      await shotOf(s.page, `folded-saved-${pt}pt`);
      await failAnnotationSaves(s.app, 2, 'DISK_FULL');
      await make(`접힌 ${pt}`, [60, at]);
      at -= 60;
      await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
      await s.page.mouse.move(700, 600);
      await shotOf(s.page, `folded-failed-${pt}pt`);
      await chip(s.page).click();
      await expect(s.page.getByTestId('save-panel')).toBeVisible();
      await settle();
      await shotOf(s.page, `folded-popover-${pt}pt`);
      await s.page.getByTestId('save-retry').click();
      await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    }
    await s.page.evaluate(() => window.learn.prefs.set({ fontSize: 13 }));
    await resize(1440);
    // The tab waiting for its flush.
    await holdReplies(s.app, ['annotations:apply'], 3_000);
    await make('닫는 중', [60, at]);
    await expect.poll(() => unsavedOf(s.page, cur.id)).toBe(1);
    await runMenuCommand(s.app, 'tab.close');
    await expect(s.page.locator('.tab-item[data-closing]')).toHaveCount(1);
    await shotOf(s.page, 'tab-waiting', { clip: true });
    await expect(s.page.getByTestId('pdf-viewer')).toHaveCount(0, { timeout: 10_000 });
    await holdReplies(s.app, ['annotations:apply'], 0);
    // The video toolbar: whole, at 960, and narrower (the words go under a 480 reader).
    const [video] = await importPaths(s.page, [fixture('lecture-60s.mp4')]);
    await openItem(s.page, video!.title);
    await s.page.evaluate((id) => (window as unknown as AnnPage).__learnAnnotations.getState().load(id), video!.id);
    const memo = (text: string) => act(s.page, video!.id, [{ kind: 'create', record: {
      id: randomUUID(), itemId: video!.id, type: 'memo', color: 1, anchorId: '', version: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originMessageId: null, image: null,
      anchor: { kind: 'video', revisionId: video!.revisionId, startMs: 1000, endMs: 1000 }, body: { text } } }]);
    await s.page.mouse.move(700, 500);
    await shotOf(s.page, 'video-none');
    await memo('시간 메모');
    await expect(s.page.getByTestId('video-toolbar').getByTestId('save-chip')).toHaveAttribute('data-state', 'saved');
    await s.page.mouse.move(700, 500);
    await shotOf(s.page, 'video-saved');
    await resize(960);
    await s.page.mouse.move(700, 500);
    console.log('video reader width at 960:', await s.page.getByTestId('video-toolbar').evaluate((el) => el.clientWidth));
    await shotOf(s.page, 'video-960-saved');
    // Under a 480 reader. The window cannot be made so narrow (960 is its least, and the reader is 580 with the tutor beside it), so the reader's box is held at 470 for the shot.
    await s.page.evaluate(() => {
      for (let el = document.querySelector('[data-testid="video-toolbar"]')?.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).containerType !== 'normal') { el.dataset['squeezed'] = ''; el.style.width = '470px'; el.style.flex = 'none'; break; }
      }
    });
    await expect.poll(() => s.page.getByTestId('video-toolbar').evaluate((el) => el.clientWidth)).toBeLessThan(480);
    await s.page.mouse.move(500, 500);
    await shotOf(s.page, 'video-narrow-saved');
    await s.page.evaluate(() => { const el = document.querySelector<HTMLElement>('[data-squeezed]'); if (el) { el.style.width = ''; el.style.flex = ''; delete el.dataset['squeezed']; } });
    await resize(1440);
    await failAnnotationSaves(s.app, 2, 'DISK_FULL');
    await memo('실패한 메모');
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await shotOf(s.page, 'video-failed');
    await chip(s.page).click();
    await expect(s.page.getByTestId('save-panel')).toBeVisible();
    await settle();
    await shotOf(s.page, 'video-popover');
    await s.page.getByTestId('save-retry').click();
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    // The failed chip icon only, with its pop-over, under a narrow reader.
    await resize(960);
    // Under a 480 reader. The window cannot be made so narrow (960 is its least, and the reader is 580 with the tutor beside it), so the reader's box is held at 470 for the shot.
    await s.page.evaluate(() => {
      for (let el = document.querySelector('[data-testid="video-toolbar"]')?.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).containerType !== 'normal') { el.dataset['squeezed'] = ''; el.style.width = '470px'; el.style.flex = 'none'; break; }
      }
    });
    await expect.poll(() => s.page.getByTestId('video-toolbar').evaluate((el) => el.clientWidth)).toBeLessThan(480);
    await failAnnotationSaves(s.app, 2, 'DISK_FULL');
    await memo('좁은 실패');
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    await shotOf(s.page, 'video-narrow-failed');
    await chip(s.page).click();
    await expect(s.page.getByTestId('save-panel')).toBeVisible();
    await settle();
    await shotOf(s.page, 'video-narrow-popover');
    await s.page.getByTestId('save-retry').click();
    await expect(chip(s.page)).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    await s.page.evaluate(() => { const el = document.querySelector<HTMLElement>('[data-squeezed]'); if (el) { el.style.width = ''; el.style.flex = ''; delete el.dataset['squeezed']; } });
    await resize(1440);
    // The sheet for a quit with unsaved annotations (both themes: the sheet is its own window).
    await failAnnotationSaves(s.app, 10, 'DISK_FULL');
    await memo('끝낼 때의 메모');
    await expect(chip(s.page)).toHaveAttribute('data-state', 'failed', { timeout: 10_000 });
    for (const theme of ['light', 'dark'] as const) {
      await s.page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
      const sheet = await expectWindow(s.app, 'sheet', () => s.app.evaluate(({ app }) => app.quit()));
      await expect(sheet.getByTestId('unsaved-title')).toBeVisible();
      await sheet.waitForTimeout(500); // the sheet's own paint; there is no state to wait on
      await sheet.screenshot({ path: path.join(T15_SHOTS!, `sheet-unsaved-${theme}.png`) });
      await clickToCloseSheet(sheet, sheet.getByTestId('unsaved-cancel'));
    }
    await failAnnotationSaves(s.app, 0, 'DISK_FULL');
    await s.page.evaluate(() => window.learn.prefs.set({ theme: 'light' }));
    // The purge sentences, all four: the notes of one item, notes and sessions of one, several items, the emptied trash.
    await backFromReader(s.page);
    const [only, both, many1, many2] = await importPaths(s.page, [fixture('figure.pdf'), fixture('sample.pdf'), fixture('search-30.pdf'), fixture('long-outline.pdf')]);
    await seedAnnotations(s.app, only!.id, { highlights: 3, notes: 1, pages: 1 });
    await seedAnnotations(s.app, both!.id, { highlights: 3, notes: 1, pages: 1 });
    await seedSessions(s.app, { itemId: both!.id, sessions: 2, messagesPerSession: 2, citationsPerAnswer: 1 });
    await seedAnnotations(s.app, many1!.id, { highlights: 2, notes: 1, pages: 1 });
    await seedAnnotations(s.app, many2!.id, { highlights: 4, notes: 1, pages: 1 });
    await seedSessions(s.app, { itemId: many1!.id, sessions: 1, messagesPerSession: 2, citationsPerAnswer: 1 });
    await trashItems(s.page, [only!.id, both!.id, many1!.id, many2!.id]);
    await specialRow(s.page, 'trash').click();
    const purgeShot = async (name: string, command: string, pick: () => Promise<void>, text: RegExp) => {
      await pick();
      for (const theme of ['light', 'dark'] as const) {
        await s.page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
        const purge = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, command as 'item.trash'));
        await expect(purge.getByTestId('purge-text')).toContainText(text);
        await purge.waitForTimeout(500);
        await purge.screenshot({ path: path.join(T15_SHOTS!, `sheet-purge-${name}-${theme}.png`) });
        await clickToCloseSheet(purge, purge.getByTestId('purge-cancel'));
      }
    };
    await purgeShot('notes-one', 'item.trash', () => rowByTitle(s.page, only!.title).click(), /이\s자료의\s필기\s4개도\s함께\s지웁니다/);
    await purgeShot('notes-sessions-one', 'item.trash', () => rowByTitle(s.page, both!.title).click(), /필기\s4개와\s세션\s2개도\s함께\s지웁니다/);
    await purgeShot('notes-many', 'item.trash', async () => {
      await rowByTitle(s.page, many1!.title).click();
      await rowByTitle(s.page, many2!.title).click({ modifiers: ['ControlOrMeta'] });
    }, /자료\s2개의\s필기\s\d+개와\s세션\s1개도\s함께\s지웁니다/);
    await purgeShot('notes-trash', 'trash.empty', async () => undefined, /휴지통에\s있는\s자료의\s필기\s\d+개와\s세션\s\d+개도\s함께\s지웁니다/);
    for (const theme of ['light', 'dark'] as const) {
      await s.page.evaluate((t) => window.learn.prefs.set({ theme: t }), theme);
      const check = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'file.checkLibrary'));
      await expect(check.locator('[data-kind="records"] .ci-text')).toHaveText(/태그와\s필기\s\d+개가\s그대로입니다\./);
      await check.waitForTimeout(500);
      await check.screenshot({ path: path.join(T15_SHOTS!, `sheet-check-${theme}.png`) });
      await closeSheetByKey(check);
    }
  } finally {
    await s.app.close().catch(() => {});
  }
});
async function closeSheetByKey(sheet: Page): Promise<void> {
  const closed = sheet.waitForEvent('close');
  await sheet.keyboard.press('Enter').catch(() => {});
  await closed;
}
