import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sniffFile } from '../src/index';
import { cleanupTemp, tempDir } from './helpers';
import { box64, ftyp, moovWith } from './iso-bmff';
afterEach(cleanupTemp);

const bytes = (...b: number[]): Buffer => Buffer.from(b);

const text = (s: string): Buffer => Buffer.from(s, 'latin1');

const MP3 = bytes(0xff, 0xfb, 0x90, 0x64);

const ADTS = bytes(0xff, 0xf1, 0x50, 0x80);

function write(name: string, ...parts: Buffer[]): string {
  const p = path.join(tempDir(), name);
  fs.writeFileSync(p, Buffer.concat(parts));
  return p;
}

/** An ID3v2.3 tag of `size` bytes after its ten-byte header (syncsafe size), then `after`. */

function id3(size: number, after: Buffer, flags = 0): Buffer {
  const head = bytes(0x49, 0x44, 0x33, 3, 0, flags, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f);
  return Buffer.concat([head, Buffer.alloc(size + (flags & 0x10 ? 10 : 0)), after]);
}

/** An Ogg page with the BOS flag, one segment, and `payload` as the first packet's start. */

function ogg(payload: Buffer, flags = 0x02): Buffer {
  const page = Buffer.alloc(27 + 1 + payload.length);
  page.write('OggS', 0, 'latin1');
  page[5] = flags;
  page[26] = 1;
  page[27] = payload.length;
  payload.copy(page, 28);
  return page;
}

const mimeOf = async (p: string) => (await sniffFile(p))?.mime ?? null;





describe('sniffFile: a moov at the end of a large file', () => {
  it('is found by seeking, not by reading the file', async () => {
    const p = path.join(tempDir(), 'sparse.mp4');
    const GB = 1024 * 1024 * 1024;
    const moov = moovWith(['soun']);
    const fh = await fsp.open(p, 'w');
    try {
      const head = Buffer.concat([ftyp('isom'), box64('mdat', Buffer.alloc(0), GB)]);
      await fh.write(head, 0, head.length, 0);
      await fh.truncate(head.length - 16 + GB);
      await fh.write(moov, 0, moov.length, head.length - 16 + GB);
    } finally {
      await fh.close();
    }
    const started = performance.now();
    const found = await sniffFile(p);
    const ms = performance.now() - started;
    console.log('[measure] sniff-moov-at-end', ms);
    expect(found).toEqual({ type: 'audio', mime: 'audio/mp4' });
    expect(ms).toBeLessThan(50);
  });
});
