// T1b Task 12 (AC10): search is a lead, not a read — what search_materials finds is cited without being read and stays unverified, what the
// turn then reads is verified; a query with no words fails; a turn may search ten times. The fake agent only.
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, importPaths, launch, textExtraction, textIdle, toolReads, tutorProcesses } from './helpers';
import { askViaApi, consentAndChoose, importRecording, nextFakeScript, settled } from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const SEARCH_SRT = path.join(FIXTURES, 'search.ko.srt');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };

test('search is a lead, not a read: the places it found are unverified until read; no words fails; the eleventh search of a turn is refused after ten that were taken', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    // search.ko.srt does not share the recording's name, so import pairing would not attach it: the track is attached by hand.
    const video = await importRecording(page, LECTURE, SEARCH_SRT);
    await textExtraction(app, 'now');
    await textIdle(app);
    await consentAndChoose(page, 'fake');
    await nextFakeScript(page, app, 'search');

    let conversationId: string | null = null;
    const ask = async (text: string) => {
      const a = await settled(page, await askViaApi(page, { itemId: doc!.id, conversationId, text, materials: conversationId === null ? [video.id] : [], reader: READER }));
      conversationId = a.conversationId;
      const t = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), a.conversationId);
      if (!t.ok) throw new Error(`sessions.get: ${t.code}`);
      return { ...a, message: t.data.messages.find((m) => m.id === a.tutorMessageId)!, reads: await toolReads(app, a.tutorMessageId) };
    };
    const searches = (r: Awaited<ReturnType<typeof ask>>) => r.reads.filter((x) => x.tool === 'search_materials');

    const found = await ask('세포 신호');
    expect(found.answer.status).toBe('complete');
    // The fake's search script asks for the context first, then searches once.
    expect(found.reads.map((r) => r.tool)).toEqual(expect.arrayContaining(['get_context', 'search_materials']));
    const [hit] = searches(found);
    expect(searches(found)).toHaveLength(1);
    expect(hit).toMatchObject({ outcome: 'ok', query: '세포 신호', pageFrom: null, msFrom: null });
    expect(hit!.places).toBeGreaterThanOrEqual(4);
    // What it read of the leads is a source; what it only cited is not one.
    const cited = (cs: Array<{ cite: { key: string; kind: string; pageIndex?: number; para?: number | null; atMs?: number } }>) =>
      cs.map((u) => `${u.cite.key}:${u.cite.kind === 'page' ? `p${u.cite.pageIndex! + 1}${u.cite.para === null ? '' : `¶${u.cite.para! + 1}`}` : `t${u.cite.atMs}`}`);
    const sources = found.message.sources.map((s) => `${s.key}:${s.pageIndex === null ? `t${s.atMs}` : `p${s.pageIndex + 1}${s.para === null ? '' : `¶${s.para + 1}`}`}`);
    expect(sources).toEqual(expect.arrayContaining(['A:p3¶2', 'B:t40000']));
    for (const lead of ['A:p1¶4', 'A:p1', 'B:t12000']) expect(sources, `${lead} was only found`).not.toContain(lead);
    expect(cited(found.message.unverified! as never)).toEqual(expect.arrayContaining(['A:p1¶4', 'A:p1', 'B:t12000']));
    expect(found.message.unverified!.every((u) => u.outside === false)).toBe(true);

    // A word of one letter is no words.
    const none = await ask('세');
    expect(searches(none)).toMatchObject([{ outcome: 'failed', errorCode: 'NO_WORDS' }]);

    // Ten searches in a turn are taken (the positive control); the eleventh is refused.
    const eleven = await ask('세포 신호 #search-11');
    const outcomes = searches(eleven).map((r) => r.outcome);
    expect(outcomes).toHaveLength(11);
    expect(outcomes.slice(0, 10)).toEqual(Array(10).fill('ok'));
    expect(searches(eleven)[10]).toMatchObject({ outcome: 'refused', errorCode: 'SEARCH_BUDGET' });

    await page.evaluate(() => window.learn.tutor.view({ view: null }));
    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});
