// T1b Task 12 (AC10, AC11): the passages a question carries, at the API — what reaches the agent's prompt in order with the user's questions
// about them, the pictures by the number of their passage, the limits (eight passages, four pictures), an agent that takes no images and a
// failure before the answer. window.learn.tutor and main's hooks, no screen; the fake agent only.
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXTURES, importPaths, launch, messageImage, paragraphs, sessionMaterials, textExtraction, textIdle, tutorFakeLog, tutorProcesses } from './helpers';
import {
  askRefusal, askWithPassages, consentAndChoose, cuesInput, frameInput, importRecording, nextFakeScript, promptText, regionInput, settled, shaOf, textInput,
} from './tutor-helpers';

const PARAGRAPHS = path.join(FIXTURES, 'paragraphs.pdf');
const LECTURE = path.join(FIXTURES, 'lecture-60s.mp4');
const LECTURE_KO = path.join(FIXTURES, 'lecture-60s.ko.srt');
const READER = { pageIndex: 0, pageCount: 4, outline: [], outlineComplete: true, outlineTotal: 0 };
const prompts = async (app: Parameters<typeof tutorFakeLog>[0]) => (await tutorFakeLog(app)).filter((e) => e.t === 'prompt');

test('the passages reach the prompt: five of four kinds in their order with their questions, the two pictures by their numbers, eight at most and four pictures at most, none sent to an agent without images, no session left by a failure before the answer', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const [doc] = await importPaths(page, [PARAGRAPHS]);
    const video = await importRecording(page, LECTURE, LECTURE_KO);
    await textExtraction(app, 'now');
    await textIdle(app);
    const sha = await shaOf(page, doc!.id);
    const first = (await paragraphs(app, sha, 0))[0]!.text;
    const second = (await paragraphs(app, sha, 1))[0]!.text;
    expect(first, 'the document came with paragraphs').not.toBe('');
    await consentAndChoose(page, 'fake');
    await nextFakeScript(page, app, 'passages');

    const passages = [
      textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first }),
      textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 1, text: second, question: '둘째 문단은 무슨 뜻인가요?' }),
      regionInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, rect: [56, 600, 300, 700], text: '영역 안의 글', width: 640, height: 480, question: '이 영역은 무엇인가요?' }),
      cuesInput({ itemId: video.id, trackId: video.trackId, fromCue: 0, toCue: 2, question: '이 대본은 무슨 말인가요?' }),
      frameInput({ itemId: video.id, atMs: 12_000 }),
    ];
    const asked = await settled(page, await askWithPassages(page, { itemId: doc!.id, conversationId: null, text: '', passages, materials: [video.id], reader: READER }));
    expect(asked.answer.status).toBe('complete');

    const log = await prompts(app);
    const entry = log.at(-1)!;
    const text = promptText(entry);
    const heads = [
      'Passage 1 · material A · page 1:',
      'Passage 2 · material A · page 2:',
      'Passage 3 · material A · a region of page 1 (the image below, then the text Learn found in it):',
      'Passage 4 · material B · 0:00–0:',
      'Passage 5 · material B · a still frame at 0:12 (the image below):',
    ];
    const at = heads.map((h) => text.indexOf(h));
    expect(at.every((n) => n >= 0), `every head line is there: ${JSON.stringify(at)}`).toBe(true);
    expect([...at].sort((a, b) => a - b), 'in the order the user attached them').toEqual(at);
    for (const [n, q] of [[2, '둘째 문단은 무슨 뜻인가요?'], [3, '이 영역은 무엇인가요?'], [4, '이 대본은 무슨 말인가요?']] as const) expect(text).toContain(`Question about passage ${n}: ${q}`);
    expect(text).not.toMatch(/Question about passage [15]:/);
    expect(text.trimEnd().endsWith("(No overall question: answer each passage's question by its number.)")).toBe(true);

    // The pictures are the regions's and the frame's, in the order of their passages, and what main stored under those numbers is the same bytes.
    const sent = entry.blocks.flatMap((b) => (b.type === 'image' ? [b.sha256] : []));
    const region = await messageImage(app, asked.userMessageId, 2);
    const frame = await messageImage(app, asked.userMessageId, 4);
    expect(region).not.toBeNull();
    expect(frame).not.toBeNull();
    expect(sent).toEqual([region!.sha256, frame!.sha256]);
    for (const n of [0, 1, 3]) expect(await messageImage(app, asked.userMessageId, n), `passage ${n + 1} has no picture`).toBeNull();
    for (const n of [2, 4]) {
      const r = await page.evaluate((a) => window.learn.sessions.image(a), { messageId: asked.userMessageId, ordinal: n });
      expect(r, `sessions:image at ${n}`).toMatchObject({ ok: true, data: { mime: 'image/jpeg' } });
    }

    expect(asked.answer.text.match(/\d번: 질문 ‘[^’]+’에 답합니다\./g)).toEqual([
      '2번: 질문 ‘둘째 문단은 무슨 뜻인가요?’에 답합니다.', '3번: 질문 ‘이 영역은 무엇인가요?’에 답합니다.', '4번: 질문 ‘이 대본은 무슨 말인가요?’에 답합니다.',
    ]);

    const thread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), asked.conversationId);
    if (!thread.ok) throw new Error(`sessions.get: ${thread.code}`);
    const user = thread.data.messages[0]!;
    expect(user.passages.map((p) => [p.ordinal, p.kind, p.key, p.question])).toEqual([
      [0, 'text', 'A', null], [1, 'text', 'A', '둘째 문단은 무슨 뜻인가요?'], [2, 'region', 'A', '이 영역은 무엇인가요?'], [3, 'cues', 'B', '이 대본은 무슨 말인가요?'], [4, 'frame', 'B', null],
    ]);
    expect(user.sent).toMatchObject({ passages: { text: 2, cues: 1, regions: 1, frames: 1 }, materials: 2 });
    expect(user.sent!.imagesUnsent ?? 0).toBe(0);
    expect(thread.data.materials.map((m) => [m.key, m.state])).toEqual([['A', 'active'], ['B', 'active']]);

    // Eight passages with four pictures are taken (the positive control for what follows); a ninth passage and a fifth picture are refused,
    // and a refusal writes nothing.
    const eight = [
      ...[0, 1, 2, 3].map((n) => frameInput({ itemId: video.id, atMs: 1_000 * (n + 1) })),
      ...[0, 1, 2, 3].map(() => textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first })),
    ];
    const ask = (passages: typeof eight) => ({ itemId: doc!.id, conversationId: asked.conversationId, text: '여덟 개를 붙였습니다.', passages, reader: READER });
    const again = await settled(page, await askWithPassages(page, { ...ask(eight), reader: READER }));
    expect(again.answer.status).toBe('complete');
    expect((await prompts(app)).at(-1)!.blocks.filter((b) => b.type === 'image')).toHaveLength(4);
    const rows = async () => (await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), asked.conversationId)) as { ok: true; data: { messages: unknown[] } };
    const before = (await rows()).data.messages.length;
    expect(before).toBe(4);
    const text9 = textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first });
    expect(await askRefusal(page, ask([...eight.slice(4), ...eight.slice(4), text9]))).toBe('VALIDATION_FAILED');
    expect(await askRefusal(page, ask([0, 1, 2, 3, 4].map((n) => frameInput({ itemId: video.id, atMs: 1_000 * (n + 1) }))))).toBe('VALIDATION_FAILED');
    expect((await rows()).data.messages).toHaveLength(before);

    // An agent that takes no images is told of them: no picture block, two pictures unsent, both pictures kept for the bubble.
    await nextFakeScript(page, app, 'no-image');
    const none = await settled(page, await askWithPassages(page, {
      itemId: doc!.id, conversationId: null, text: '그림을 보냈나요?', materials: [video.id], reader: READER,
      passages: [regionInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, rect: [56, 600, 300, 700], text: '영역 글', width: 320, height: 240 }), frameInput({ itemId: video.id, atMs: 12_000 })],
    }));
    expect((await prompts(app)).at(-1)!.blocks.some((b) => b.type === 'image')).toBe(false);
    const noThread = await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), none.conversationId);
    if (!noThread.ok) throw new Error(`sessions.get: ${noThread.code}`);
    expect(noThread.data.messages[0]!.sent).toMatchObject({ imagesUnsent: 2, passages: { regions: 1, frames: 1 } });
    expect(await messageImage(app, none.userMessageId, 0)).not.toBeNull();
    expect(await messageImage(app, none.userMessageId, 1)).not.toBeNull();

    // An agent that stops before it answers leaves no session, and so no material row.
    await nextFakeScript(page, app, 'fail-before');
    const failed = await askWithPassages(page, {
      itemId: doc!.id, conversationId: null, text: '답하기 전에 멈춥니다.', materials: [video.id], reader: READER,
      passages: [textInput({ itemId: doc!.id, revisionId: doc!.revisionId, pageIndex: 0, text: first })],
    });
    if ('busyWith' in failed) throw new Error('the question waited for another answer');
    await expect.poll(() => sessionMaterials(app, failed.conversationId), { message: 'the failed first question left no session' }).toEqual([]);
    expect(await page.evaluate((id) => window.learn.sessions.get({ conversationId: id }), failed.conversationId)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    // The failed session was the third; the two before it are still there.
    expect((await page.evaluate((id) => window.learn.sessions.list({ itemId: id }), doc!.id))).toMatchObject({ ok: true, data: [{}, {}] });

    await expect.poll(async () => (await tutorProcesses(app)).count).toBe(0);
  } finally {
    await app.close();
  }
});
