// M9b Task 8: the tutor's proposals at the API — a note and a check question asked for by the fake agent's `propose` script, accepted, dismissed
// and restored through window.learn.tutor.proposal, and what main wrote and announced. The fake agent only; the screens come in later tasks.
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, importPaths, launch, openItem, textExtraction, textIdle, toolReads, trashItems } from './helpers';
import { annotationRows, cardRows } from './annotation-helpers';
import { askViaApi, consentAndChoose, decideViaApi, nextFakeScript, proposalRows, settled, shaOf } from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };

type AnnPage = { __learnAnnotations: { getState(): { items: Record<string, { records: Map<string, unknown> } | undefined> } } };

test.describe('API', () => {
  test('propose: a note at a paragraph and a check question at a page are stored pending; accepting writes a page note and a card, once; dismiss and restore only move the state; a trashed material refuses', async ({}, testInfo) => {
    const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const [doc] = await importPaths(page, [PARAGRAPHS]);
      const itemId = doc!.id;
      await textExtraction(app, 'now');
      await textIdle(app);
      await shaOf(page, itemId);
      await consentAndChoose(page, 'fake');
      // The reader tab is open on the item, so its note store hears the announcement.
      await openItem(page, doc!.title);
      await expect(page.locator('[data-testid="tab-panel"][data-active="true"]')).toBeVisible();

      const ask = async (conversationId: string | null, script: 'propose' | 'propose-unread') => {
        await nextFakeScript(page, app, script);
        return settled(page, await askViaApi(page, { itemId, conversationId, text: '이 쪽에서 남길 만한 것을 제안해 줘.', reader: READER }));
      };
      const first = await ask(null, 'propose');
      expect(first.answer).toMatchObject({ status: 'complete', errorCode: null });

      // Two proposals, pending; the tool's two calls recorded ok; the thread carries them with their labels; nothing is written yet.
      const rows = await proposalRows(app, first.tutorMessageId);
      expect(rows.map((r) => [r.ordinal, r.kind, r.state, r.label, r.annotationId, r.cardId, r.decidedAt])).toEqual([
        [0, 'note', 'pending', '1쪽\u00a0¶1', null, null, null],
        [1, 'check', 'pending', '1쪽', null, null, null],
      ]);
      expect(rows[0]).toMatchObject({ place: { kind: 'page', pageIndex: 0, para: 0 }, anchorPrecision: 'page' });
      expect(rows[1]).toMatchObject({ place: { kind: 'page', pageIndex: 0, para: null } });
      expect((await toolReads(app, first.tutorMessageId)).filter((r) => r.tool === 'propose').map((r) => r.outcome)).toEqual(['ok', 'ok']);
      expect(first.answer.proposals?.map((p) => [p.ordinal, p.kind, p.label, p.state])).toEqual([[0, 'note', '1쪽\u00a0¶1', 'pending'], [1, 'check', '1쪽', 'pending']]);
      const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), first.conversationId);
      if (!thread.ok) throw new Error(thread.code);
      expect(thread.data.messages.find((m) => m.id === first.tutorMessageId)!.proposals?.map((p) => p.label)).toEqual(['1쪽\u00a0¶1', '1쪽']);
      expect(await annotationRows(app, itemId)).toEqual([]);
      expect(await cardRows(app, itemId)).toEqual([]);

      // The note, accepted: a page-anchored note naming its answer, announced to the open reader's store.
      const accepted = await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 0, action: 'accept' });
      expect(accepted).toMatchObject({ ok: true, data: { state: 'accepted', result: { kind: 'annotation', live: true } } });
      const noteId = accepted.ok ? accepted.data.result!.id : '';
      const notes = await annotationRows(app, itemId);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ id: noteId, type: 'note', originMessageId: first.tutorMessageId, deletedAt: null, anchor: { kind: 'pdf', precision: 'page', pageIndex: 0 } });
      await expect.poll(() => page.evaluate(([iid, id]) => (window as unknown as AnnPage).__learnAnnotations.getState().items[iid!]?.records.has(id!) ?? false, [itemId, noteId] as const), 'the open reader reads the accepted note').toBe(true);

      // The check question, accepted: one card on that page.
      const card = await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 1, action: 'accept' });
      expect(card).toMatchObject({ ok: true, data: { state: 'accepted', result: { kind: 'card', live: true } } });
      const cards = await cardRows(app, itemId);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({ originMessageId: first.tutorMessageId, deletedAt: null, anchor: { kind: 'pdf', pageIndex: 0 } });
      expect((await proposalRows(app, first.tutorMessageId)).map((r) => r.state)).toEqual(['accepted', 'accepted']);

      // The same note again: it is no longer pending.
      expect(await decideViaApi(page, { messageId: first.tutorMessageId, ordinal: 0, action: 'accept' })).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
      expect(await annotationRows(app, itemId)).toHaveLength(1);

      // A new question's note: dismiss, restore, dismiss — and no row of the reader's.
      const second = await ask(first.conversationId, 'propose');
      const one = { messageId: second.tutorMessageId, ordinal: 0 };
      const stateOf = async () => (await proposalRows(app, second.tutorMessageId))[0]!.state;
      expect(await decideViaApi(page, { ...one, action: 'dismiss' })).toMatchObject({ ok: true, data: { state: 'dismissed' } });
      expect(await stateOf()).toBe('dismissed');
      expect(await decideViaApi(page, { ...one, action: 'restore' })).toMatchObject({ ok: true, data: { state: 'pending' } });
      expect(await stateOf()).toBe('pending');
      expect(await decideViaApi(page, { ...one, action: 'dismiss' })).toMatchObject({ ok: true, data: { state: 'dismissed' } });
      expect(await stateOf()).toBe('dismissed');
      expect(await annotationRows(app, itemId)).toHaveLength(1);
      expect(await cardRows(app, itemId)).toHaveLength(1);

      // A note accepted with a card's text is refused for its shape and stays pending; the question of the same answer takes its own edited text.
      expect(await decideViaApi(page, { messageId: second.tutorMessageId, ordinal: 1, action: 'accept', edited: { text: '노트의 글' } })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
      expect((await proposalRows(app, second.tutorMessageId))[1]!.state).toBe('pending');

      // A proposal at a place the answer had not read is refused by the tool, once; after the read the same proposal is stored.
      const unread = await ask(first.conversationId, 'propose-unread');
      const reads = await toolReads(app, unread.tutorMessageId);
      expect(reads.filter((r) => r.tool === 'propose').map((r) => [r.outcome, r.errorCode])).toEqual([['refused', 'UNVERIFIED_PLACE'], ['ok', null]]);
      expect(await proposalRows(app, unread.tutorMessageId)).toHaveLength(1);

      // The material in the trash: the proposal still pending is refused in the words of the greyed button.
      expect(await trashItems(page, [itemId])).toBe(1);
      const refused = await decideViaApi(page, { messageId: second.tutorMessageId, ordinal: 1, action: 'accept' });
      expect(refused).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', message: '이 자료가 휴지통에 있습니다.' });
      expect((await proposalRows(app, second.tutorMessageId))[1]!.state).toBe('pending');
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

