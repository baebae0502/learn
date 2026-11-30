import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { IMAGE_LIMITS, type ImageInput } from '@learn/domain';
import { checkImage } from './image';

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
/** A JPEG's marker skeleton as a test builds it: SOI, APP0, one start-of-frame, SOS with one byte of scan, EOI. */
function jpeg(o: { sof?: number; w?: number; h?: number; soi?: boolean; eoi?: boolean; sosBeforeSof?: boolean } = {}): Buffer {
  const sof = [0xff, o.sof ?? 0xc0, ...u16(11), 8, ...u16(o.h ?? 720), ...u16(o.w ?? 1280), 1, 1, 0x11, 0];
  const app0 = [0xff, 0xe0, ...u16(4), 0x4a, 0x46];
  const sos = [0xff, 0xda, ...u16(3), 0, 0x00];
  return Buffer.from([
    ...(o.soi === false ? [] : [0xff, 0xd8]), ...app0, ...(o.sosBeforeSof ? [] : sof), ...sos, 0x7f, ...(o.eoi === false ? [] : [0xff, 0xd9]),
  ]);
}
const input = (b: Buffer, over: Partial<ImageInput> = {}): ImageInput => ({ width: 1280, height: 720, data: b.toString('base64'), ...over });

describe('checkImage', () => {
  it('takes a JPEG whose first start-of-frame holds the sent size, and gives its bytes and sha256', () => {
    const b = jpeg();
    const c = checkImage(input(b));
    expect(c).not.toBeNull();
    expect(c!.bytes.equals(b)).toBe(true);
    expect(c!.sha256).toBe(createHash('sha256').update(b).digest('hex'));
  });
  it('takes a progressive image (SOF2) as well', () => {
    expect(checkImage(input(jpeg({ sof: 0xc2 })))).not.toBeNull();
  });
  it('steps over fill bytes and markers with no length before the frame', () => {
    const b = jpeg();
    const filled = Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xff, 0xd0, 0xff, 0x01]), b.subarray(2)]);
    expect(checkImage(input(filled))).not.toBeNull();
  });
  it('refuses a frame whose header size is not the one sent', () => {
    expect(checkImage(input(jpeg({ h: 719 })))).toBeNull();
    expect(checkImage(input(jpeg({ w: 1279 })))).toBeNull();
  });
  it('refuses bytes with no start, no end, or a scan before any frame header', () => {
    expect(checkImage(input(jpeg({ soi: false })))).toBeNull();
    expect(checkImage(input(jpeg({ eoi: false })))).toBeNull();
    expect(checkImage(input(jpeg({ sosBeforeSof: true })))).toBeNull();
  });
  it('refuses more than 1 MiB and keeps exactly 1 MiB', () => {
    const pad = (n: number) => { const b = jpeg(); const body = Buffer.alloc(n - b.length, 0x41); return Buffer.concat([b.subarray(0, b.length - 3), body, b.subarray(b.length - 3)]); };
    expect(checkImage(input(pad(IMAGE_LIMITS.maxBytes)))).not.toBeNull();
    expect(checkImage(input(pad(IMAGE_LIMITS.maxBytes + 1)))).toBeNull();
  });
  it('refuses base64 that is not whole groups of four or holds a stray character', () => {
    const d = jpeg().toString('base64');
    expect(checkImage(input(jpeg(), { data: d.slice(0, -1) }))).toBeNull();
    expect(checkImage(input(jpeg(), { data: `*${d.slice(1)}` }))).toBeNull();
    expect(checkImage(input(jpeg(), { data: `${d.slice(0, -4)}=AAA` }))).toBeNull();
  });
  it('refuses a marker whose length runs past the end', () => {
    const b = jpeg();
    const cut = Buffer.concat([b.subarray(0, 4), Buffer.from(u16(60)), b.subarray(6)]);
    expect(checkImage(input(cut))).toBeNull();
  });
});
