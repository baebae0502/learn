import { describe, expect, it } from 'vitest';
import { audioStageLayout } from './audioLayout';

describe('audioStageLayout (spec 5.2)', () => {
  it('draws the tile from a stage of 280 up, not below', () => {
    expect(audioStageLayout(279).tile).toBe(false);
    expect(audioStageLayout(280).tile).toBe(true);
    expect(audioStageLayout(900).tile).toBe(true);
  });
  it('sizes the line at 3.6 % of the stage height, between 20 and 28', () => {
    expect(audioStageLayout(400).lineSizePx).toBe(20); // 14.4 is lifted to the floor
    expect(audioStageLayout(600).lineSizePx).toBeCloseTo(21.6, 5);
    expect(audioStageLayout(900).lineSizePx).toBe(28); // 32.4 is cut to the ceiling
    expect(audioStageLayout(0).lineSizePx).toBe(20);
  });
});
