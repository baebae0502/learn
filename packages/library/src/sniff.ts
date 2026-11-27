import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { ItemType } from '@learn/domain';

export interface SniffResult {
  type: ItemType;
  mime: string;
}

const ISO_BMFF_MIME: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime' };
/** ISO BMFF brands of the videos the player takes: MP4, QuickTime, iTunes video, Flash video, DASH (spec 10). */
const VIDEO_BRANDS: ReadonlySet<string> = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'qt  ', 'M4V ', 'M4VH', 'M4VP', 'f4v ', 'dash']);
/** Major brands of audio files (m4a, audiobooks, Flash audio). As the major brand they decide: an m4a also lists mp42 and isom. */
const AUDIO_BRANDS: ReadonlySet<string> = new Set(['M4A ', 'M4B ', 'F4A ', 'F4B ']);
/** Brands of still images (HEIC, HEIF, AVIF) and of protected music, which cannot be played: as the major brand they turn the file away. */
const NOT_VIDEO_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1', 'avif', 'M4P ']);
/** How much of a file the sniff reads: a real ftyp box and its brands fit many times over. */
const HEAD_BYTES = 512;
/** The walk over a file's top-level boxes stops here, and a moov larger than this is not read: a bound on the reads one sniff makes. */
const MAX_TOP_BOXES = 64;
const MAX_MOOV_BYTES = 8 * 1024 * 1024;

export const AUDIO_MIMES = ['audio/mpeg', 'audio/aac', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/flac'] as const;
export type AudioMime = (typeof AUDIO_MIMES)[number];

/** A video by its ftyp box: a denied major brand says no; otherwise the major or a compatible brand must be a video brand. */
function ftypIsVideo(head: Buffer): boolean {
  const major = head.toString('latin1', 8, 12);
  if (NOT_VIDEO_BRANDS.has(major)) return false;
  if (VIDEO_BRANDS.has(major)) return true;
  // Compatible brands run from byte 16 to the end of the box (or of what was read); a size under 16 has none.
  const end = Math.min(head.readUInt32BE(0), head.length);
  for (let at = 16; at + 4 <= end; at += 4) if (VIDEO_BRANDS.has(head.toString('latin1', at, at + 4))) return true;
  return false;
}

/**
 * The MPEG audio frame header at `at`: ADTS (AAC) first, then MP3 with its four reserved patterns refused (version 01,
 * layer 00, bitrate 1111, sample rate 11); null for neither.
 */
export function mpegFrame(head: Uint8Array, at: number): 'aac' | 'mp3' | null {
  if (at < 0 || at + 3 > head.length) return null;
  const b0 = head[at]!;
  const b1 = head[at + 1]!;
  const b2 = head[at + 2]!;
  if (b0 !== 0xff) return null;
  if ((b1 & 0xf6) === 0xf0) return 'aac';
  if ((b1 & 0xe0) !== 0xe0) return null;
  if (((b1 >> 3) & 3) === 1 || ((b1 >> 1) & 3) === 0 || b2 >> 4 === 0xf || ((b2 >> 2) & 3) === 3) return null;
  return 'mp3';
}

/** The children of a box body as [type, bodyStart, bodyEnd]; null when a child's size is under its header or leaves the parent. */
function childBoxes(buf: Buffer, start: number, end: number): Array<[string, number, number]> | null {
  const out: Array<[string, number, number]> = [];
  for (let at = start; at < end; ) {
    if (at + 8 > end) return null;
    const size = buf.readUInt32BE(at);
    if (size < 8 || at + size > end) return null;
    out.push([buf.toString('latin1', at + 4, at + 8), at + 8, at + size]);
    at += size;
  }
  return out;
}

/** The handler types of a moov body's tracks (trak > mdia > hdlr); null when a box on the way is malformed. */
function handlersOf(moov: Buffer, start: number, end: number): Set<'vide' | 'soun'> | null {
  const kinds = new Set<'vide' | 'soun'>();
  const top = childBoxes(moov, start, end);
  if (!top) return null;
  for (const [type, from, to] of top) {
    if (type !== 'trak') continue;
    const mdia = childBoxes(moov, from, to);
    if (!mdia) return null;
    for (const [mType, mFrom, mTo] of mdia) {
      if (mType !== 'mdia') continue;
      const inner = childBoxes(moov, mFrom, mTo);
      if (!inner) return null;
      for (const [hType, hFrom, hTo] of inner) {
        if (hType !== 'hdlr') continue;
        if (hTo - hFrom < 12) return null;
        const handler = moov.toString('latin1', hFrom + 8, hFrom + 12);
        if (handler === 'vide' || handler === 'soun') kinds.add(handler);
      }
    }
  }
  return kinds;
}

/**
 * The handler types of the tracks in an ISO-BMFF file's moov (vide, soun), by walking the top-level boxes (at most 64, 64-bit and
 * to-the-end sizes) and reading a moov of at most 8 MiB whole. null when the walk cannot finish or finds no moov.
 */
export async function isoTrackKinds(fh: FileHandle, size: number): Promise<Set<'vide' | 'soun'> | null> {
  const header = Buffer.alloc(16);
  let at = 0;
  for (let n = 0; n < MAX_TOP_BOXES && at + 8 <= size; n++) {
    const { bytesRead } = await fh.read(header, 0, 16, at);
    if (bytesRead < 8) return null;
    let boxSize = header.readUInt32BE(0);
    let headerSize = 8;
    if (boxSize === 1) {
      if (bytesRead < 16) return null;
      const big = header.readBigUInt64BE(8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      boxSize = Number(big);
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = size - at;
    }
    if (boxSize < headerSize) return null;
    if (header.toString('latin1', 4, 8) === 'moov') {
      if (boxSize > MAX_MOOV_BYTES || at + boxSize > size) return null;
      const moov = Buffer.alloc(boxSize);
      const read = await fh.read(moov, 0, boxSize, at);
      if (read.bytesRead < boxSize) return null;
      return handlersOf(moov, headerSize, boxSize);
    }
    at += boxSize;
  }
  return null;
}

/** An ISO-BMFF file with a sound track and no video track is audio; a walk that finds nothing keeps the file a video. */
async function isoType(fh: FileHandle, size: number, ext: string): Promise<SniffResult> {
  const kinds = await isoTrackKinds(fh, size);
  if (kinds && kinds.has('soun') && !kinds.has('vide')) return { type: 'audio', mime: 'audio/mp4' };
  return { type: 'video', mime: ISO_BMFF_MIME[ext] ?? 'video/mp4' };
}

/** The audio type after an ID3v2 tag: the 4 bytes where the tag ends say what it was attached to. */
async function afterId3(fh: FileHandle, head: Buffer, size: number): Promise<SniffResult | null> {
  const syncsafe = ((head[6]! & 0x7f) << 21) | ((head[7]! & 0x7f) << 14) | ((head[8]! & 0x7f) << 7) | (head[9]! & 0x7f);
  const end = 10 + syncsafe + (head[5]! & 0x10 ? 10 : 0);
  if (end + 4 > size) return null;
  let tail: Uint8Array = head;
  let at = end;
  if (end + 4 > head.length) {
    const buf = Buffer.alloc(4);
    const { bytesRead } = await fh.read(buf, 0, 4, end);
    tail = buf.subarray(0, bytesRead);
    at = 0;
  }
  if (ascii(tail, at, 'fLaC')) return { type: 'audio', mime: 'audio/flac' };
  const frame = mpegFrame(tail, at);
  return frame ? { type: 'audio', mime: frame === 'aac' ? 'audio/aac' : 'audio/mpeg' } : null;
}

/** Ogg Vorbis or Opus: a page that begins a stream, whose first packet starts with the codec's own marker. */
function isOggAudio(head: Buffer): boolean {
  if (head[4] !== 0 || (head[5]! & 0x02) === 0 || head.length < 27) return false;
  const at = 27 + head[26]!;
  return ascii(head, at, '\u0001vorbis') || ascii(head, at, 'OpusHead');
}

/** Decide the type from magic bytes; the extension only refines the video MIME. */
export async function sniffFile(filePath: string): Promise<SniffResult | null> {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0);
    const head = buf.subarray(0, bytesRead);
    const ext = path.extname(filePath).toLowerCase();
    if (head.subarray(0, 5).toString('latin1') === '%PDF-') return { type: 'pdf', mime: 'application/pdf' };
    if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
      if (sniffImage(head) === 'image/avif') return { type: 'image', mime: 'image/avif' };
      if (AUDIO_BRANDS.has(head.toString('latin1', 8, 12))) return { type: 'audio', mime: 'audio/mp4' };
      return ftypIsVideo(head) ? await isoType(fh, (await fh.stat()).size, ext) : null;
    }
    if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) {
      return { type: 'video', mime: ext === '.mkv' ? 'video/x-matroska' : 'video/webm' };
    }
    if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE')) return { type: 'audio', mime: 'audio/wav' };
    if (ascii(head, 0, 'OggS')) return isOggAudio(head) ? { type: 'audio', mime: 'audio/ogg' } : null;
    if (ascii(head, 0, 'fLaC')) return { type: 'audio', mime: 'audio/flac' };
    if (ascii(head, 0, 'ID3') && head.length >= 10 && head[3]! >= 2 && head[3]! <= 4) return await afterId3(fh, head, (await fh.stat()).size);
    const image = sniffImage(head);
    if (image) return { type: 'image', mime: image };
    const frame = mpegFrame(head, 0);
    return frame ? { type: 'audio', mime: frame === 'aac' ? 'audio/aac' : 'audio/mpeg' } : null;
  } finally {
    await fh.close();
  }
}

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'] as const;
export type ImageMime = (typeof IMAGE_MIMES)[number];

/** Brands of HEIC and its relatives: a file that lists one of them is not taken as AVIF even if it also lists avif. */
const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);

function ascii(head: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > head.length) return false;
  for (let i = 0; i < text.length; i++) if (head[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

function brandAt(head: Uint8Array, at: number): string {
  return String.fromCharCode(head[at]!, head[at + 1]!, head[at + 2]!, head[at + 3]!);
}

/**
 * AVIF by its ftyp box: the major brand is avif/avis, or it is mif1/msf1 with avif/avis among the compatible brands.
 * Any HEIC-family brand, major or compatible, turns it away.
 */
function ftypIsAvif(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  const size = ((head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!) >>> 0;
  const end = Math.min(size, head.length);
  const major = brandAt(head, 8);
  const compatible: string[] = [];
  for (let at = 16; at + 4 <= end; at += 4) compatible.push(brandAt(head, at));
  if (HEIC_BRANDS.has(major) || compatible.some((b) => HEIC_BRANDS.has(b))) return false;
  if (major === 'avif' || major === 'avis') return true;
  return (major === 'mif1' || major === 'msf1') && compatible.some((b) => b === 'avif' || b === 'avis');
}

/** The image format by the first bytes (the extension is not looked at); null for anything else. */
export function sniffImage(head: Uint8Array): ImageMime | null {
  if (head.length >= 8 && head[0] === 0x89 && ascii(head, 1, 'PNG\r\n') && head[6] === 0x1a && head[7] === 0x0a) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(head, 0, 'GIF87a') || ascii(head, 0, 'GIF89a')) return 'image/gif';
  if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WEBP') && (ascii(head, 12, 'VP8 ') || ascii(head, 12, 'VP8L') || ascii(head, 12, 'VP8X'))) return 'image/webp';
  if (ascii(head, 4, 'ftyp') && ftypIsAvif(head)) return 'image/avif';
  return null;
}
