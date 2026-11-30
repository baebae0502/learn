import { createHash } from 'node:crypto';
import { IMAGE_LIMITS, type FrameInput } from '@learn/domain';

export interface CheckedFrame { bytes: Buffer<ArrayBuffer>; sha256: string }

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The size a JPEG's first SOF0/SOF2 header holds, read by walking the markers; null when a scan or the end comes first. */
function frameSize(b: Buffer): { width: number; height: number } | null {
  let pos = 2;
  while (pos + 1 < b.length) {
    if (b[pos] !== 0xff) return null;
    // Any number of 0xFF fill bytes may precede a marker.
    while (pos + 1 < b.length && b[pos + 1] === 0xff) pos += 1;
    const marker = b[pos + 1]!;
    pos += 2;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    // A scan, an end or a stray byte before any frame header: there is no size to read.
    if (marker === 0xda || marker === 0xd9 || marker === 0xd8 || marker === 0x00) return null;
    if (pos + 2 > b.length) return null;
    const length = b.readUInt16BE(pos);
    if (length < 2 || pos + length > b.length) return null;
    if (marker === 0xc0 || marker === 0xc2) {
      // Length, precision, then height and width.
      if (length < 8) return null;
      return { height: b.readUInt16BE(pos + 3), width: b.readUInt16BE(pos + 5) };
    }
    pos += length;
  }
  return null;
}

/** Spec 9.3 without decoding: base64, at most 1 MiB, SOI and EOI, and the first SOF0/SOF2's size equal to width × height. */
export function checkFrame(frame: FrameInput, durationMs: number): CheckedFrame | null {
  const { data } = frame;
  if (data.length % 4 !== 0 || !BASE64.test(data)) return null;
  const bytes = Buffer.from(data, 'base64') as Buffer<ArrayBuffer>;
  if (bytes.length < 1 || bytes.length > IMAGE_LIMITS.maxBytes) return null;
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null;
  const size = frameSize(bytes);
  if (size === null || size.width !== frame.width || size.height !== frame.height) return null;
  if (frame.atMs > durationMs) return null;
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
