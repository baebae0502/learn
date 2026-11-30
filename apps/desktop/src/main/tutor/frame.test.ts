import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { IMAGE_LIMITS, type FrameInput } from '@learn/domain';
import { checkFrame } from './frame';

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
const input = (b: Buffer, over: Partial<FrameInput> = {}): FrameInput => ({ atMs: 12_000, width: 1280, height: 720, decodedWidth: 1920, decodedHeight: 1080, data: b.toString('base64'), ...over });
const DURATION = 3_600_000;

describe('checkFrame', () => {
  it('takes a JPEG whose first start-of-frame holds the sent size, and gives its bytes and sha256', () => {
    const b = jpeg();
    const c = checkFrame(input(b), DURATION);
    expect(c).not.toBeNull();
    expect(c!.bytes.equals(b)).toBe(true);
    expect(c!.sha256).toBe(createHash('sha256').update(b).digest('hex'));
  });
  it('takes a progressive frame (SOF2) as well, and a time at the very end of the recording', () => {
    expect(checkFrame(input(jpeg({ sof: 0xc2 })), DURATION)).not.toBeNull();
    expect(checkFrame(input(jpeg(), { atMs: DURATION }), DURATION)).not.toBeNull();
  });
  it('steps over fill bytes and markers with no length before the frame', () => {
    const b = jpeg();
    const filled = Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xff, 0xd0, 0xff, 0x01]), b.subarray(2)]);
    expect(checkFrame(input(filled), DURATION)).not.toBeNull();
  });
  it('refuses a frame whose header size is not the one sent', () => {
    expect(checkFrame(input(jpeg({ h: 719 })), DURATION)).toBeNull();
    expect(checkFrame(input(jpeg({ w: 1279 })), DURATION)).toBeNull();
  });
  it('refuses bytes with no start, no end, or a scan before any frame header', () => {
    expect(checkFrame(input(jpeg({ soi: false })), DURATION)).toBeNull();
    expect(checkFrame(input(jpeg({ eoi: false })), DURATION)).toBeNull();
    expect(checkFrame(input(jpeg({ sosBeforeSof: true })), DURATION)).toBeNull();
  });
  it('refuses more than 1 MiB and keeps exactly 1 MiB', () => {
    const pad = (n: number) => { const b = jpeg(); const body = Buffer.alloc(n - b.length, 0x41); return Buffer.concat([b.subarray(0, b.length - 3), body, b.subarray(b.length - 3)]); };
    expect(checkFrame(input(pad(IMAGE_LIMITS.maxBytes)), DURATION)).not.toBeNull();
    expect(checkFrame(input(pad(IMAGE_LIMITS.maxBytes + 1)), DURATION)).toBeNull();
  });
  it('refuses base64 that is not whole groups of four or holds a stray character', () => {
    const d = jpeg().toString('base64');
    expect(checkFrame(input(jpeg(), { data: d.slice(0, -1) }), DURATION)).toBeNull();
    expect(checkFrame(input(jpeg(), { data: `*${d.slice(1)}` }), DURATION)).toBeNull();
    expect(checkFrame(input(jpeg(), { data: `${d.slice(0, -4)}=AAA` }), DURATION)).toBeNull();
  });
  it('refuses a marker whose length runs past the end', () => {
    const b = jpeg();
    const cut = Buffer.concat([b.subarray(0, 4), Buffer.from(u16(60)), b.subarray(6)]);
    expect(checkFrame(input(cut), DURATION)).toBeNull();
  });
  it('refuses a time after the end of the recording', () => {
    expect(checkFrame(input(jpeg(), { atMs: DURATION + 1 }), DURATION)).toBeNull();
  });
});
