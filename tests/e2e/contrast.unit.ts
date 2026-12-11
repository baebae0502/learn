import { describe, expect, it } from 'vitest';
import type { RgbaImage } from '../evidence/png';
import { peakInkContrast } from './contrast';

/** A 20 × 10 picture: a ground of one colour and alpha, with a 4 × 2 block of ink. */
function picture(ground: [number, number, number, number], ink: [number, number, number, number]): RgbaImage {
  const width = 20;
  const height = 10;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(x >= 8 && x < 12 && y >= 4 && y < 6 ? ink : ground, (y * width + x) * 4);
  return { width, height, data };
}

describe('the peak ink\'s contrast on a picture, each pixel over the backdrop', () => {
  it('reads an opaque picture as it is', () => {
    // #545a5e on white: WCAG 7.1.
    expect(peakInkContrast(picture([255, 255, 255, 255], [84, 89, 94, 255]), [0, 0, 0])).toBeCloseTo(7.06, 1);
  });
  it('composites a transparent ground and a translucent fill over the backdrop, not their own RGB (Mac all 48703731432)', () => {
    // The Mac's page shot of a selected sidebar row: the fill's RGB (23,31,31) at alpha 33, the hint opaque. Read as it stands: 2.37.
    const shot = picture([23, 31, 31, 33], [84, 89, 94, 255]);
    expect(peakInkContrast({ ...shot, data: shot.data.map((v, i) => (i % 4 === 3 ? 255 : v)) }, [0, 0, 0])).toBeLessThan(2.5);
    // Over the light material #f6f6f6, as the window shot shows it ((217,218,218) under the fill): about 5:1.
    expect(peakInkContrast(shot, [246, 246, 246])).toBeGreaterThan(4.9);
    expect(peakInkContrast(shot, [246, 246, 246])).toBeLessThan(5.3);
  });
  it('a fully transparent ground is the backdrop itself', () => {
    expect(peakInkContrast(picture([0, 0, 0, 0], [255, 255, 255, 255]), [56, 56, 56])).toBeCloseTo(11.4, 0);
  });
});
