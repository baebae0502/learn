import { describe, expect, it } from 'vitest';
import { shouldGuardMissing } from '../e2e/visual/snapshot-guard';

describe('shouldGuardMissing: a picture with no baseline fails unless the run updates snapshots on purpose', () => {
  it('guards on the default (missing) and on none', () => {
    expect(shouldGuardMissing('missing')).toBe(true);
    expect(shouldGuardMissing('default')).toBe(true);
    expect(shouldGuardMissing('none')).toBe(true);
  });
  it('stands aside for an explicit update, all or changed', () => {
    expect(shouldGuardMissing('all')).toBe(false);
    expect(shouldGuardMissing('changed')).toBe(false);
  });
});
