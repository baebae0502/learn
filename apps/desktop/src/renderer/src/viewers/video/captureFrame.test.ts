import { describe, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS } from '@learn/domain';
import { captureFrame, frameSize, type CanvasLike } from './captureFrame';

describe('frameSize (spec 9.2: the long side cut to 1280, never enlarged, the ratio kept)', () => {
  it.each([
    [1920, 1080, 1280, 720],
    [1080, 1920, 720, 1280],
    [720, 1280, 720, 1280],
    [640, 360, 640, 360],
    [1281, 1, 1280, 1],
    [1, 4000, 1, 1280],
    [3840, 2160, 1280, 720],
  ])('%i × %i is %i × %i', (w, h, ow, oh) => {
    expect(frameSize(w, h)).toEqual({ width: ow, height: oh });
  });
});

const MIB = 1_048_576;
const bytesOf = (n: number): Blob => new Blob([new Uint8Array(n).fill(7)], { type: 'image/jpeg' });
const video = (over: Partial<{ currentTime: number; videoWidth: number; videoHeight: number; readyState: number }> = {}) => ({ currentTime: 12.3456, videoWidth: 1920, videoHeight: 1080, readyState: 4, ...over }) as HTMLVideoElement;

/** A canvas whose toBlob answers by quality, and remembers what it was asked. */
function fakeCanvas(sizes: Record<number, number | 'taint' | 'null'>) {
  const asked: number[] = [];
  const draws: unknown[][] = [];
  const canvas: CanvasLike = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (...a: unknown[]) => void draws.push(a) }),
    toBlob: (done, type, quality) => {
      asked.push(quality);
      expect(type).toBe('image/jpeg');
      const size = sizes[quality];
      if (size === 'taint') throw new DOMException('tainted', 'SecurityError');
      done(size === 'null' || size === undefined ? null : bytesOf(size));
    },
  };
  return { canvas, asked, draws };
}

describe('captureFrame (spec 9.2)', () => {
  it('draws the frame at the cut size and encodes it at 0.85 once, with the clock, the decoded size and the base64 of the bytes', async () => {
    const f = fakeCanvas({ 0.85: 100 });
    const shot = await captureFrame(video(), 60_000, () => f.canvas);
    expect(f.asked).toEqual([IMAGE_LIMITS.quality]);
    expect(f.canvas).toMatchObject({ width: 1280, height: 720 });
    expect(f.draws[0]).toEqual([expect.anything(), 0, 0, 1280, 720]);
    expect(shot).toMatchObject({ atMs: 12_346, image: { width: 1280, height: 720 }, decodedWidth: 1920, decodedHeight: 1080, clock: '0:12' });
    expect(shot.image.data).toBe(Buffer.alloc(100, 7).toString('base64'));
    expect(shot.url.startsWith('blob:')).toBe(true);
  });
  it('encodes again at 0.70 when the first is over 1 MiB, and gives the second', async () => {
    const f = fakeCanvas({ 0.85: Math.round(1.2 * MIB), 0.7: Math.round(0.9 * MIB) });
    const shot = await captureFrame(video(), 60_000, () => f.canvas);
    expect(f.asked).toEqual([0.85, 0.7]);
    expect(shot.image.data.length).toBe(Math.ceil(Math.round(0.9 * MIB) / 3) * 4);
  });
  it('is exactly 1 MiB still fine at the first quality', async () => {
    const f = fakeCanvas({ 0.85: MIB });
    await captureFrame(video(), 60_000, () => f.canvas);
    expect(f.asked).toEqual([0.85]);
  });
  it('throws when both are over 1 MiB, and gives no address', async () => {
    const make = vi.spyOn(URL, 'createObjectURL');
    const f = fakeCanvas({ 0.85: 2 * MIB, 0.7: Math.round(1.1 * MIB) });
    await expect(captureFrame(video(), 60_000, () => f.canvas)).rejects.toThrow();
    expect(make).not.toHaveBeenCalled();
    make.mockRestore();
  });
  it('throws for a tainted canvas (SecurityError) and for an encoder that gives nothing', async () => {
    await expect(captureFrame(video(), 60_000, () => fakeCanvas({ 0.85: 'taint' }).canvas)).rejects.toMatchObject({ name: 'SecurityError' });
    await expect(captureFrame(video(), 60_000, () => fakeCanvas({ 0.85: 'null' }).canvas)).rejects.toThrow();
  });
  it('throws while the video has no decoded picture yet', async () => {
    await expect(captureFrame(video({ videoWidth: 0, videoHeight: 0 }), 60_000, () => fakeCanvas({ 0.85: 10 }).canvas)).rejects.toThrow();
  });
  it('throws while the size is known but no frame is decoded yet (readyState below 2), and draws at 2', async () => {
    await expect(captureFrame(video({ readyState: 1 }), 60_000, () => fakeCanvas({ 0.85: 10 }).canvas)).rejects.toThrow();
    const f = fakeCanvas({ 0.85: 10 });
    await captureFrame(video({ readyState: 2 }), 60_000, () => f.canvas);
    expect(f.asked).toEqual([0.85]);
  });
  it('reads an hour-long recording\'s clock in its own form', async () => {
    const f = fakeCanvas({ 0.85: 10 });
    expect((await captureFrame(video({ currentTime: 3725 }), 7_200_000, () => f.canvas)).clock).toBe('1:02:05');
  });
});
