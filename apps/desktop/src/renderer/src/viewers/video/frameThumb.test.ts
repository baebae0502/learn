import { describe, expect, it } from 'vitest';
import { imageBlob, thumbStrokeWidth } from './frameThumb';

describe('thumbStrokeWidth: a stroke of the 112 x 63 thumbnail in px (spec 10.5)', () => {
  it('is twice the share of the box height, never under one px', () => {
    expect(thumbStrokeWidth(0.003, 63)).toBe(1);
    expect(thumbStrokeWidth(0.006, 63)).toBe(1);
    expect(thumbStrokeWidth(0.012, 63)).toBeCloseTo(1.512, 3);
    expect(thumbStrokeWidth(0.003, 47)).toBe(1);
  });
});

describe('imageBlob: the picture as bytes, so the base64 is not kept', () => {
  it('decodes base64 into a blob of the type', async () => {
    const b = imageBlob(btoa('\xff\xd8abc'), 'image/jpeg');
    expect(b.type).toBe('image/jpeg');
    expect(b.size).toBe(5);
  });
});
