// The trash's data through the real app, before any screen draws it: the trash view and the sidebar's count, 영구 삭제
// removing the library's copy after its commit while a linked original stays as it was, 휴지통 비우기, and 하나만 남기고
// 휴지통으로 with its undo. Everything goes through the page's preload API (window.learn), as the screens will call it.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { KeepOneResult, KeepOneUndo, LibraryItem, PurgedRows, TrashView } from '../../packages/domain/src/library';
import { annotationImage, annotationRows, annotationTexts, applyOps, cardRows, seedAnnotations } from './annotation-helpers';
import {
  FIXTURES, addToCollection, assignTag, createCollection, createTag, clickToCloseSheet, distinctPdfs, expectWindow, importPaths, launch, organizeSnapshot, rowByTitle, runMenuCommand, seedLibrary, specialRow, textExtraction,
  textIdle, trashItems, tutorFakeScript,
} from './helpers';
import { anchorExists, askViaApi, consentAndChoose, decideViaApi, importRecording, proposalRows, settled, timeReader } from './tutor-helpers';

const dirs = (i: { outputPath(...p: string[]): string }) => [i.outputPath('library'), i.outputPath('userdata')] as const;

test.beforeAll(() => {
  if (!fs.existsSync(path.join(FIXTURES, 'sample.pdf'))) throw new Error('fixture missing: sample.pdf — run `pnpm fixtures`');
});

/** One call of the page's API that must succeed. */
async function learn<T>(page: Page, call: (input: unknown) => Promise<{ ok: true; data: T } | { ok: false; code: string }>, input?: unknown): Promise<T> {
  const r = await page.evaluate(call, input);
  if (!r.ok) throw new Error(`call failed: ${r.code}`);
  return r.data;
}
const list = (page: Page) => learn<LibraryItem[]>(page, () => window.learn.library.list());
const trashView = (page: Page) => learn<TrashView>(page, () => window.learn.library.trashView());
const shaOf = async (page: Page, itemId: string) => (await learn<{ file: { sha256: string } }>(page, (i) => window.learn.library.detail(i as { itemId: string }), { itemId })).file.sha256;

test('the trash view and its count; 영구 삭제 removes the copy after the commit and never a linked original; 휴지통 비우기 takes the rest', async ({}, testInfo) => {
  const [lib, ud] = dirs(testInfo);
  const src = testInfo.outputPath('src');
  const s = await launch(lib, ud);
  try {
    const [a, b] = await importPaths(s.page, distinctPdfs(src, 2));
    const original = path.join(src, 'linked original.pdf');
    fs.copyFileSync(path.join(FIXTURES, 'sample.pdf'), original);
    const before = fs.readFileSync(original);
    const [linked] = (await importPaths(s.page, [original], { mode: 'linked' })) as [LibraryItem];
    expect(linked).toMatchObject({ storageMode: 'linked' });
    const sha = await shaOf(s.page, a!.id);
    const copy = path.join(lib, 'assets', sha.slice(0, 2), sha);
    expect(fs.existsSync(copy)).toBe(true);
    const lecture = await createCollection(s.page, '강의');
    await addToCollection(s.page, lecture, [a!.id]);

    expect(await trashItems(s.page, [a!.id, linked.id])).toBe(2);
    await learn(s.page, (i) => window.learn.collections.remove(i as { collectionId: string }), { collectionId: lecture });
    const view = await trashView(s.page);
    expect(view.items.map((i) => i.id).sort()).toEqual([a!.id, linked.id].sort());
    expect(view.items.every((i) => /^\d{4}-\d{2}-\d{2}T/.test(i.deletedAt))).toBe(true);
    expect(view.collections.map((c) => [c.name, c.itemCount])).toEqual([['강의', 0]]); // a is in the trash: not counted
    expect((await organizeSnapshot(s.page)).trashCount).toBe(3);

    const purged = await learn<PurgedRows>(s.page, (i) => window.learn.library.purge(i as { itemIds: string[]; collectionIds: string[] }), {
      itemIds: [a!.id, linked.id, b!.id], // b is live: left alone
      collectionIds: [],
    });
    expect(purged.itemIds.sort()).toEqual([a!.id, linked.id].sort());
    await expect.poll(() => fs.existsSync(copy), { message: 'the managed copy goes after the commit' }).toBe(false);
    expect(fs.readFileSync(original)).toEqual(before);
    expect((await list(s.page)).map((i) => i.id)).toEqual([b!.id]);
    expect((await organizeSnapshot(s.page)).trashCount).toBe(1); // the collection row

    await trashItems(s.page, [b!.id]);
    const emptied = await learn<PurgedRows>(s.page, () => window.learn.library.emptyTrash());
    expect(emptied).toEqual({ itemIds: [b!.id], collectionIds: [lecture] });
    expect(await trashView(s.page)).toEqual({ collections: [], items: [], members: {}, tagged: {} });
    expect((await organizeSnapshot(s.page)).trashCount).toBe(0);
    expect(fs.readFileSync(original)).toEqual(before);
  } finally {
    await s.app.close();
  }
});

test('하나만 남기고 휴지통으로 keeps the item imported first and gives it the others\' collections and tags; the undo puts every one back', async ({}, testInfo) => {
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const [imported] = await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    await seedLibrary(s.app, { count: 3, from: imported! }); // the same file, "imported" earlier (seedRows' clock)
    const group = (await organizeSnapshot(s.page)).duplicates;
    expect(group.map((g) => g.length)).toEqual([4]);
    const first = (await list(s.page)).sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id))[0]!;
    const exam = await createCollection(s.page, '시험 범위');
    await addToCollection(s.page, exam, [imported!.id]);
    const important = await createTag(s.page, '중요');
    await assignTag(s.page, important, [imported!.id]);

    const result = await learn<KeepOneResult>(s.page, (i) => window.learn.library.keepOneOfDuplicates(i as { itemIds: string[] }), { itemIds: [imported!.id] });
    expect(result.kept).toEqual([first.id]);
    expect(result.trashed).toHaveLength(3);
    expect(result.undo).toMatchObject({ memberships: [[exam, first.id]], tags: [[important, first.id]] });
    const after = await organizeSnapshot(s.page);
    expect(after.duplicates).toEqual([]);
    expect(after.members[exam]).toEqual([first.id]);
    expect(after.tagged[important]).toEqual([first.id]);
    expect(after.trashCount).toBe(3);

    expect(await learn<number>(s.page, (u) => window.learn.library.undoKeepOne(u as KeepOneUndo), result.undo)).toBe(3);
    const back = await organizeSnapshot(s.page);
    expect(back.members[exam]).toEqual([imported!.id]);
    expect(back.tagged[important]).toEqual([imported!.id]);
    expect(back.duplicates.map((g) => [...g].sort())).toEqual(group.map((g) => [...g].sort()));
    expect(back.trashCount).toBe(0);
  } finally {
    await s.app.close();
  }
});

test('the purge sheet says how many annotations go with the items (one item, several, the emptied trash); after the purge nothing of them is left: rows, text rows, frame pictures, cards', async ({}, testInfo) => {
  test.setTimeout(120_000);
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const [pdf] = await importPaths(s.page, [path.join(FIXTURES, 'sample.pdf')]);
    const [video] = await importPaths(s.page, [path.join(FIXTURES, 'lecture-60s.mp4')]);
    const [bare] = await importPaths(s.page, [path.join(FIXTURES, 'korean.pdf')]);
    await seedAnnotations(s.app, pdf!.id, { highlights: 3, notes: 1, pages: 1 });
    const frameId = crypto.randomUUID();
    const jpeg = fs.readFileSync(path.join(FIXTURES, 'frame-1280x720.jpg'));
    expect(
      await applyOps(s.page, video!.id, [
        {
          op: 'create',
          annotation: {
            id: frameId, type: 'frame', color: 1, anchor: { kind: 'video', revisionId: video!.revisionId, startMs: 5000, endMs: 5000, frame: { atMs: 5000, width: 1920, height: 1080 } },
            body: { text: '표', strokes: [] }, image: { width: 1280, height: 720, data: jpeg.toString('base64') },
          },
        },
      ]),
    ).toMatchObject({ ok: true });
    expect(await annotationImage(s.app, frameId)).not.toBeNull();
    expect(await annotationRows(s.app, pdf!.id)).toHaveLength(4);
    await trashItems(s.page, [pdf!.id, video!.id, bare!.id]);
    await specialRow(s.page, 'trash').click();
    // One item: its four.
    await rowByTitle(s.page, pdf!.title).click();
    const one = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
    await expect(one.getByTestId('purge-text')).toHaveText('되돌릴 수 없습니다. 라이브러리 안의 사본도 지웁니다. 외부\u00a0연결\u00a0원본은 지우지 않습니다. 이\u00a0자료의 필기 4개도 함께 지웁니다.');
    await clickToCloseSheet(one, one.getByTestId('purge-cancel'));
    // An item with none says nothing of them.
    await rowByTitle(s.page, bare!.title).click();
    const none = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
    await expect(none.getByTestId('purge-text')).not.toContainText('필기');
    await clickToCloseSheet(none, none.getByTestId('purge-cancel'));
    // Two items that have some: the items and all their annotations.
    await rowByTitle(s.page, pdf!.title).click();
    await rowByTitle(s.page, video!.title).click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
    const several = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
    await expect(several.getByTestId('purge-title')).toHaveText('자료 2개를 영구히 삭제하겠습니까?');
    await expect(several.getByTestId('purge-text')).toContainText('자료 2개의 필기 5개도 함께 지웁니다.');
    await clickToCloseSheet(several, several.getByTestId('purge-cancel'));
    // 휴지통 비우기…: everything in the trash.
    const empty = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'trash.empty'));
    await expect(empty.getByTestId('purge-text')).toHaveText('자료 3개를 영구히 지웁니다. 되돌릴 수 없습니다. 외부\u00a0연결\u00a0원본은 지우지 않습니다. 휴지통에 있는 자료의 필기 5개도 함께 지웁니다.');
    await clickToCloseSheet(empty, empty.getByTestId('purge-confirm'));
    await expect(s.page.getByTestId('purge-done').last()).toHaveText('휴지통을 비웠습니다');
    // Nothing is left behind: the four hooks.
    for (const id of [pdf!.id, video!.id]) {
      await expect.poll(async () => (await annotationRows(s.app, id)).length, { message: 'annotation rows' }).toBe(0);
      expect(await annotationTexts(s.app, id), 'text rows').toEqual([]);
      expect(await cardRows(s.app, id), 'cards').toEqual([]);
    }
    expect(await annotationImage(s.app, frameId), 'the frame picture').toBeNull();
  } finally {
    await s.app.close();
  }
});

// M9b (spec 14.3, 20.2): a purge with what proposals made and the places they name.
test('M9b purge: the sheet counts the note and, apart, the check question accepted from proposals, with their session; after it no note, card or proposal of the PDF is left', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const [doc] = await importPaths(s.page, [path.join(FIXTURES, 'paragraphs.pdf')]);
    await textExtraction(s.app, 'now');
    await textIdle(s.app);
    await consentAndChoose(s.page, 'fake');
    await tutorFakeScript(s.app, 'propose');
    const asked = await settled(s.page, await askViaApi(s.page, { itemId: doc!.id, conversationId: null, text: '이 쪽을 노트와 확인 문제로 정리해 주세요.', reader: { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 } }));
    for (const ordinal of [0, 1]) expect(await decideViaApi(s.page, { messageId: asked.tutorMessageId, ordinal, action: 'accept' })).toMatchObject({ ok: true, data: { state: 'accepted' } });
    // What the purge must take (the control for the empty lists after it): the note, the card and the two proposals.
    expect((await annotationRows(s.app, doc!.id)).map((r) => [r.type, r.originMessageId])).toEqual([['note', asked.tutorMessageId]]);
    expect((await cardRows(s.app, doc!.id)).map((c) => c.originMessageId)).toEqual([asked.tutorMessageId]);
    expect(await proposalRows(s.app, asked.tutorMessageId)).toHaveLength(2);

    await trashItems(s.page, [doc!.id]);
    await specialRow(s.page, 'trash').click();
    await rowByTitle(s.page, doc!.title).click();
    const sheet = await expectWindow(s.app, 'sheet', () => runMenuCommand(s.app, 'item.trash'));
    // The note is its 필기 1개 and the card its 확인 문제 1개 — a check question is no 필기, as the 필기 pane counts (M9b P-12) — (the page anchor the
    // proposals share is every session's, never counted); the session goes too.
    await expect(sheet.getByTestId('purge-text')).toHaveText('되돌릴 수 없습니다. 라이브러리 안의 사본도 지웁니다. 외부 연결 원본은 지우지 않습니다. 이 자료의 필기 1개, 확인 문제 1개와 세션 1개도 함께 지웁니다.');
    await clickToCloseSheet(sheet, sheet.getByTestId('purge-confirm'));
    await expect.poll(async () => (await annotationRows(s.app, doc!.id)).length, { message: 'annotation rows' }).toBe(0);
    expect(await cardRows(s.app, doc!.id), 'cards').toEqual([]);
    expect(await proposalRows(s.app, asked.tutorMessageId), 'proposals').toEqual([]);
  } finally {
    await s.app.close();
  }
});

test('M9b purge: a recording\'s pending time proposal — the time anchor its session made for the place goes with the purge (P-8), while the same file\'s other item keeps its memo', async ({}, testInfo) => {
  test.setTimeout(180_000);
  const [lib, ud] = dirs(testInfo);
  const s = await launch(lib, ud);
  try {
    const lecture = path.join(FIXTURES, 'lecture-60s.mp4');
    const rec = await importRecording(s.page, lecture, path.join(FIXTURES, 'lecture-60s.ko.srt'));
    // The same file again, as another item: its asset stays in use after the purge, so the revision's anchors are not removed wholesale with it
    // (removeUnusedAssets) and only the purge's sweep of the session's anchors (removeItems → attachedAnchorsOf) can take the proposal's place.
    const [copy] = await importPaths(s.page, [lecture], { allowDuplicate: true });
    expect(copy!.revisionId, 'one revision for the two items').toBe(rec.revisionId);
    const memoId = crypto.randomUUID();
    expect(await applyOps(s.page, copy!.id, [{ op: 'create', annotation: { id: memoId, type: 'memo', color: 2, anchor: { kind: 'video', revisionId: copy!.revisionId, startMs: 20_000, endMs: 20_000 }, body: { text: '같은 파일의 메모' } } }])).toMatchObject({ ok: true });

    await consentAndChoose(s.page, 'fake');
    await tutorFakeScript(s.app, 'propose');
    const asked = await settled(s.page, await askViaApi(s.page, { itemId: rec.id, conversationId: null, text: '지금 장면을 노트로 정리해 주세요.', reader: timeReader({ durationMs: 60_000, trackId: rec.trackId }) }));
    const [proposal] = await proposalRows(s.app, asked.tutorMessageId);
    expect(proposal).toMatchObject({ kind: 'note', state: 'pending', place: { kind: 'time' }, anchorPrecision: 'span' });
    const anchorId = proposal!.anchorId!;
    expect(await anchorExists(s.app, anchorId), 'the place\'s anchor before the purge').toBe(true);

    await trashItems(s.page, [rec.id]);
    expect(await s.page.evaluate((id) => window.learn.library.purge({ itemIds: [id], collectionIds: [] }), rec.id)).toMatchObject({ ok: true, data: { itemIds: [rec.id] } });
    // The control: the other item's memo and its anchor on the shared revision stay. The proposal's place does not.
    expect((await annotationRows(s.app, copy!.id)).map((r) => [r.id, r.deletedAt, r.anchor.kind])).toEqual([[memoId, null, 'video']]);
    expect(await proposalRows(s.app, asked.tutorMessageId), 'the session and its proposals went with the item').toEqual([]);
    expect(await anchorExists(s.app, anchorId), 'the place\'s anchor after the purge').toBe(false);
  } finally {
    await s.app.close();
  }
});
