import path from 'node:path';

/**
 * Whether a picture with no baseline file is failed without being taken. Playwright's local default ('missing') writes a missing baseline, and
 * so does a plain run of a new scene; only an explicit update ('default' is 'missing') ('all', 'changed') is the run that makes baselines on purpose, so only it stands aside.
 */
export function shouldGuardMissing(updateSnapshots: 'all' | 'changed' | 'default' | 'missing' | 'none'): boolean {
  return updateSnapshots !== 'all' && updateSnapshots !== 'changed';
}

/** The folder for as-taken pictures (LEARN_TOUR_ACTUAL) must not be the baselines' own or inside it: that would make baselines without the run that updates them. */
export function checkActualDir(dir: string | undefined, snapshotDir: string): void {
  if (dir === undefined || dir === '') return;
  const rel = path.relative(snapshotDir, path.resolve(dir));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error(`LEARN_TOUR_ACTUAL must not point into the baselines' folder (${snapshotDir}): ${dir}`);
}
