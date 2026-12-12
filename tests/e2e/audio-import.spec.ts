import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { ImportReport } from '../../packages/domain/src/library';
import { FIXTURES, importPaths, launch, inMainTurn, type HookResult } from './helpers';

// Audio items have no screen yet: what is checked is what main knows of the files, through the page's API.
interface Hooks {
  enqueueImport(input: { paths: string[] }): number;
  importReports(): ImportReport[];
}
type G = { __learnTest: Hooks };
const fixture = (name: string): string => path.join(FIXTURES, name);

const FORMATS: ReadonlyArray<readonly [file: string, mime: string]> = [
  ['lecture-60s.mp3', 'audio/mpeg'],
  ['lecture-60s.m4a', 'audio/mp4'],
  ['tone-5s.wav', 'audio/wav'],
  ['tone-5s-opus.ogg', 'audio/ogg'],
  ['tone-5s-vorbis.ogg', 'audio/ogg'],
  ['tone-5s.flac', 'audio/flac'],
  ['tone-5s.aac', 'audio/aac'],
];

const rows = (page: Page) =>
  page.evaluate(async () => {
    const r = await window.learn.library.list();
    return r.ok ? r.data.map((i) => ({ id: i.id, type: i.type, mime: i.mime, originalName: i.originalName })) : null;
  });

test('the seven audio formats come in as audio, told by their bytes, and a video beside them is still a video', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(page, FORMATS.map(([file]) => fixture(file)));
    await importPaths(page, [fixture('lecture-60s.mp4')]); // the positive control: the same call takes a video for a video
    const list = await rows(page);
    expect(list).not.toBeNull();
    for (const [file, mime] of FORMATS) {
      expect(list!.find((i) => i.originalName === file), file).toMatchObject({ type: 'audio', mime });
    }
    expect(list!.find((i) => i.originalName === 'lecture-60s.mp4')).toMatchObject({ type: 'video', mime: 'video/mp4' });
  } finally {
    await app.close();
  }
});

test('an mp4 with only a sound track is audio, not video', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    await importPaths(page, [fixture('tone-5s-audio-only.mp4'), fixture('sample-h264-aac.mp4')]);
    const list = await rows(page);
    expect(list!.find((i) => i.originalName === 'sample-h264-aac.mp4')).toMatchObject({ type: 'video' });
    expect(list!.find((i) => i.originalName === 'tone-5s-audio-only.mp4')).toMatchObject({ type: 'audio', mime: 'audio/mp4' });
  } finally {
    await app.close();
  }
});

test('subtitle sentences find an audio item, and its matches are time rows', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo.outputPath('library'), testInfo.outputPath('userdata'));
  try {
    const enqueue = (paths: string[]) => inMainTurn<HookResult<G['__learnTest'], 'enqueueImport'>>(app, 'enqueueImport', { paths });
    expect(await enqueue([fixture('lecture-60s.mp3'), fixture('lecture-60s.ko.srt')])).toBe(1);
    await expect.poll(() => inMainTurn<unknown[]>(app, 'importReports').then((r) => r.length), { message: 'the run reported' }).toBe(1);
    const report = (await inMainTurn<HookResult<G['__learnTest'], 'importReports'>>(app, 'importReports'))[0]!;
    expect(report).toMatchObject({ imported: 1, failed: [], subtitles: { attached: 1, failed: [] } });
    const list = await rows(page);
    const audio = list!.find((i) => i.type === 'audio')!;

    // 인지질 is only in the subtitle's second sentence, which starts at 4 s.
    const body = await page.evaluate(() => window.learn.search.body({ query: '인지질' }));
    expect(body).toEqual({ ok: true, data: { itemIds: [audio.id], searched: true } });
    const found = await page.evaluate((id) => window.learn.search.matches({ itemId: id, query: '인지질' }), audio.id);
    if (!found.ok) throw new Error(`search.matches failed: ${found.code}`);
    expect(found.data.total).toBe(1);
    expect(found.data.matches).toEqual([expect.objectContaining({ kind: 'time', startMs: 4000, track: null })]);
    expect(await page.evaluate(() => window.learn.search.body({ query: 'xylophone' }))).toEqual({ ok: true, data: { itemIds: [], searched: true } });
  } finally {
    await app.close();
  }
});
