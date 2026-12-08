import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryRepository, SubtitlesRepository, migrate, openDatabase, type Db } from '@learn/db';
import { Importer, attachSubtitleFiles, ensureLayout, libraryLayout } from '../src/index';
import { cleanupTemp, tempDir, writeMp4 } from './helpers';
const STATIC = path.resolve(import.meta.dirname, '../../../fixtures/static/subtitles');

/** `count` cues 100 ms apart and 80 ms long, "문장 {n}" each: the shape fixtures/generate.mjs writes for limit-20000.srt. */

function srtOf(count: number): string {
  const p = (n: number, w: number): string => String(n).padStart(w, '0');
  const t = (ms: number): string =>
    `${p(Math.floor(ms / 3_600_000), 2)}:${p(Math.floor(ms / 60_000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)},${p(ms % 1000, 3)}`;
  const parts: string[] = [];
  for (let n = 1; n <= count; n++) parts.push(`${n}\n${t((n - 1) * 100)} --> ${t((n - 1) * 100 + 80)}\n문장 ${n}\n`);
  return parts.join('\n');
}

const sub = (name: string): string => path.join(STATIC, name);

const dbs: Db[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of dbs.splice(0)) db.close();
  cleanupTemp();
});

async function setup() {
  const layout = libraryLayout(path.join(tempDir(), 'Library'));
  ensureLayout(layout);
  const db = openDatabase(layout.dbFile);
  dbs.push(db);
  migrate(db, { dbFile: layout.dbFile });
  const repo = new LibraryRepository(db);
  const subtitles = new SubtitlesRepository(db);
  const importer = new Importer({ layout, repo });
  const deps = { repo, subtitles, importer };
  const video = async (seed: string): Promise<string> => {
    const out = await importer.importOne(writeMp4(tempDir('src'), `${seed}.mp4`, seed), { mode: 'managed' });
    if (out.status !== 'imported') throw new Error('video not imported');
    return out.item.id;
  };
  return { layout, db, repo, subtitles, importer, deps, video };
}

/**
 * The files attach opens, seen through their handles: how many bytes were read. `size` makes a handle's own stat say that size
 * (the file was that small when it was asked, and grew before it was read).
 */

function watchReads(over: { size?: number } = {}): { bytes: number } {
  const real = fsp.open.bind(fsp);
  const seen = { bytes: 0 };
  vi.spyOn(fsp, 'open').mockImplementation(async (...args: Parameters<typeof fsp.open>) => {
    const fh = await real(...args);
    return new Proxy(fh, {
      get(target, prop) {
        if (prop === 'read') {
          return async (...a: Parameters<typeof target.read>) => {
            const r = await target.read(...a);
            seen.bytes += r.bytesRead;
            return r;
          };
        }
        if (prop === 'stat' && over.size !== undefined) return async () => Object.assign(await target.stat(), { size: over.size });
        const value: unknown = Reflect.get(target, prop);
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });
  });
  return seen;
}

describe('attachSubtitleFiles', () => {
  it('attaches a 20,000-cue file stays within three times the one-second ceiling (the full suite runs it 2x slower than alone)', async () => {
    const { deps, video, subtitles } = await setup();
    const source = srtOf(20_000);
    const dir = tempDir('src');
    const wall: number[] = [];
    const cpu: number[] = [];
    for (let run = 0; run < 3; run++) {
      // Another content each run (a file of a known sha keeps its one set of cues and would skip the work being measured).
      const file = path.join(dir, `limit-20000-${run}.srt`);
      fs.writeFileSync(file, source.replace(/문장 /g, `문장${run} `));
      const itemId = await video(`v${run}`);
      const t0 = performance.now();
      const c0 = process.cpuUsage();
      const r = await attachSubtitleFiles(deps, itemId, [file]);
      const used = process.cpuUsage(c0);
      wall.push(Math.round(performance.now() - t0));
      cpu.push(Math.round((used.user + used.system) / 1000));
      expect(r.added).toHaveLength(1);
      expect(subtitles.list(itemId)[0]!.cueCount).toBe(20_000);
    }
    // Alone it takes about 0.6 s (the cue index's trigger is most of it); beside 40 other test files it is 1.0-1.4 s. The
    // bound only has to catch a change that makes it grow by a factor, like the near-5 MiB parse bounds do.
    const ms = Math.min(...wall);
    console.log('[measure] attach-20000', ms, `(ms, fastest of three; wall ${wall.join(', ')}, cpu ${cpu.join(', ')})`);
    expect(ms).toBeLessThan(3000);
  });
});
