import { describe, expect, it } from 'vitest';
import { checkActualDir, shouldGuardMissing } from '../e2e/visual/snapshot-guard';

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

describe('checkActualDir: the as-taken pictures never go into the baselines folder', () => {
  const snaps = '/repo/tests/e2e/visual/tour.spec.ts-snapshots';
  it('refuses the folder and anything inside it', () => {
    expect(() => checkActualDir(snaps, snaps)).toThrow(/LEARN_TOUR_ACTUAL/);
    expect(() => checkActualDir(`${snaps}/sub/../x`, snaps)).toThrow(/LEARN_TOUR_ACTUAL/);
  });
  it('allows other folders and no folder', () => {
    expect(() => checkActualDir('/var/tmp/act', snaps)).not.toThrow();
    expect(() => checkActualDir('/repo/tests/e2e/visual/tour.spec.ts-snapshots-x', snaps)).not.toThrow();
    expect(() => checkActualDir(undefined, snaps)).not.toThrow();
  });
});
