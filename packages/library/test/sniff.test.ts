import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isoTrackKinds, mpegFrame, sniffFile } from '../src/index';
import { cleanupTemp, tempDir } from './helpers';
import { box, box64, ftyp, hdlr, moovWith } from './iso-bmff';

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

describe('mpegFrame', () => {
  it('takes an MP3 frame header and an ADTS header for what they are', () => {
    expect(mpegFrame(MP3, 0)).toBe('mp3');
    expect(mpegFrame(ADTS, 0)).toBe('aac');
    expect(mpegFrame(bytes(0xff, 0xf9, 0x50, 0x80), 0)).toBe('aac');
    expect(mpegFrame(Buffer.concat([bytes(0), MP3]), 1)).toBe('mp3');
  });

  it.each([
    ['version 01', [0xff, 0xeb, 0x90, 0x64]],
    ['version 2.5 with layer 00, which is not ADTS either', [0xff, 0xe1, 0x90, 0x64]],
    ['bitrate 1111', [0xff, 0xfb, 0xf0, 0x64]],
    ['sample rate 11', [0xff, 0xfb, 0x9c, 0x64]],
    ['too short', [0xff, 0xfb]],
  ])('refuses the reserved pattern: %s', (_, b) => {
    expect(mpegFrame(Uint8Array.from(b), 0)).toBeNull();
  });
});

describe('sniffFile: audio by its bytes', () => {
  it.each([
    ['an MP3 frame header', [MP3], 'audio/mpeg'],
    ['an ADTS header', [ADTS], 'audio/aac'],
    ['ADTS with the other protection bit', [bytes(0xff, 0xf9, 0x50, 0x80)], 'audio/aac'],
    ['a reserved MPEG version', [bytes(0xff, 0xeb, 0x90, 0x64)], null],
    ['a reserved layer', [bytes(0xff, 0xe1, 0x90, 0x64)], null],
    ['a reserved bitrate', [bytes(0xff, 0xfb, 0xf0, 0x64)], null],
    ['a reserved sample rate', [bytes(0xff, 0xfb, 0x9c, 0x64)], null],
    ['ID3 then MP3', [id3(100, MP3)], 'audio/mpeg'],
    ['ID3 then ADTS', [id3(100, ADTS)], 'audio/aac'],
    ['ID3 then fLaC', [id3(100, text('fLaC'))], 'audio/flac'],
    ['ID3 then text', [id3(100, text('hello world'))], null],
    ['ID3 whose tag runs to the end of the file', [id3(100, Buffer.alloc(0))], null],
    ['ID3 with a footer, then MP3', [id3(100, MP3, 0x10)], 'audio/mpeg'],
    ['ID3 past the head read, then fLaC (a second read)', [id3(1000, text('fLaC'))], 'audio/flac'],
    ['WAVE', [text('RIFF'), bytes(0x24, 0, 0, 0), text('WAVEfmt '), Buffer.alloc(32)], 'audio/wav'],
    ['WebP, which is a RIFF but an image', [text('RIFF'), bytes(0x24, 0, 0, 0), text('WEBPVP8 '), Buffer.alloc(32)], 'image/webp'],
    ['Ogg Vorbis', [ogg(Buffer.concat([bytes(1), text('vorbis'), Buffer.alloc(20)]))], 'audio/ogg'],
    ['Ogg Opus', [ogg(Buffer.concat([text('OpusHead'), Buffer.alloc(20)]))], 'audio/ogg'],
    ['Ogg Theora', [ogg(Buffer.concat([bytes(0x80), text('theora'), Buffer.alloc(20)]))], null],
    ['Ogg Skeleton', [ogg(Buffer.concat([text('fishead'), bytes(0), Buffer.alloc(20)]))], null],
    ['an Ogg page without the BOS flag', [ogg(Buffer.concat([text('OpusHead'), Buffer.alloc(20)]), 0)], null],
    ['FLAC', [text('fLaC'), Buffer.alloc(40)], 'audio/flac'],
    ['a JPEG, which no frame sync takes', [bytes(0xff, 0xd8, 0xff, 0xe0), Buffer.alloc(20)], 'image/jpeg'],
    ['a PNG', [bytes(0x89), text('PNG\r\n'), bytes(0x1a, 0x0a), Buffer.alloc(20)], 'image/png'],
  ] as const)('%s', async (_, parts, mime) => {
    const p = write('f.bin', ...parts);
    expect(await mimeOf(p)).toBe(mime);
    if (mime?.startsWith('audio/')) expect((await sniffFile(p))?.type).toBe('audio');
  });
});

describe('sniffFile: an ISO-BMFF file is told by its tracks', () => {
  it.each([
    ['M4A ', 'audio/mp4'],
    ['M4B ', 'audio/mp4'],
    ['F4A ', 'audio/mp4'],
    ['M4P ', null],
  ] as const)('major brand %s', async (brand, mime) => {
    expect(await mimeOf(write('a.m4a', ftyp(brand, [brand, 'mp42', 'isom']), box('mdat')))).toBe(mime);
  });

  it('takes an mp42 file with only a sound track for audio, whatever its name', async () => {
    const p = write('talk.mp4', ftyp('mp42', ['isom']), moovWith(['soun']));
    expect(await sniffFile(p)).toEqual({ type: 'audio', mime: 'audio/mp4' });
  });

  it('keeps an mp42 file with a video track and a sound track a video', async () => {
    expect(await sniffFile(write('v.mp4', ftyp('mp42', ['isom']), moovWith(['vide', 'soun'])))).toEqual({ type: 'video', mime: 'video/mp4' });
  });

  it('keeps a file without a moov a video', async () => {
    expect(await mimeOf(write('v.mp4', ftyp('isom', ['isom']), box('mdat')))).toBe('video/mp4');
  });

  it('keeps a moov with neither handler a video', async () => {
    expect(await mimeOf(write('v.mp4', ftyp('isom'), moovWith(['text'])))).toBe('video/mp4');
  });

  it('does not read a moov over 8 MiB: the file stays a video', async () => {
    const p = write('big.mp4', ftyp('isom'), box('moov', Buffer.alloc(0), 8 * 1024 * 1024 + 1));
    await fsp.truncate(p, 8 * 1024 * 1024 + 100);
    expect(await mimeOf(p)).toBe('video/mp4');
  });

  it('walks past an mdat with a 64-bit size to the moov after it', async () => {
    expect(await mimeOf(write('a.mp4', ftyp('isom'), box64('mdat', Buffer.alloc(100)), moovWith(['soun'])))).toBe('audio/mp4');
  });

  it('walks past an mdat that runs to the end of the file only as far as the file goes', async () => {
    expect(await mimeOf(write('a.mp4', ftyp('isom'), box('mdat', Buffer.alloc(100), 0)))).toBe('video/mp4');
  });

  it('keeps a video when a child box leaves its parent', async () => {
    const lying = box('moov', box('trak', box('mdia', hdlr('soun'), 8 + 5000)));
    expect(await mimeOf(write('a.mp4', ftyp('isom'), lying))).toBe('video/mp4');
  });

  it('keeps a video when a box says it is 4 bytes long', async () => {
    expect(await mimeOf(write('a.mp4', ftyp('isom'), box('moov', Buffer.alloc(0), 4), moovWith(['soun'])))).toBe('video/mp4');
  });

  it('looks at 64 boxes, so a moov behind 64 others is not found', async () => {
    const free = Array.from({ length: 62 }, () => box('free'));
    expect(await mimeOf(write('a.mp4', ftyp('isom'), ...free, moovWith(['soun'])))).toBe('audio/mp4');
    expect(await mimeOf(write('b.mp4', ftyp('isom'), ...free, box('free'), moovWith(['soun'])))).toBe('video/mp4');
  });

  it('leaves the image brands as they were', async () => {
    expect(await mimeOf(write('a.avif', ftyp('avif', ['avif', 'mif1']), box('mdat')))).toBe('image/avif');
    expect(await mimeOf(write('a.heic', ftyp('heic', ['mif1', 'heic']), box('mdat')))).toBeNull();
  });
});

describe('isoTrackKinds', () => {
  it('names the handlers of the tracks', async () => {
    const p = write('a.mp4', ftyp('isom'), moovWith(['vide', 'soun']));
    const fh = await fsp.open(p, 'r');
    try {
      expect(await isoTrackKinds(fh, fs.statSync(p).size)).toEqual(new Set(['vide', 'soun']));
    } finally {
      await fh.close();
    }
  });
});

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
