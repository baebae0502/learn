/**
 * Whether a picture with no baseline file is failed without being taken. Playwright's local default ('missing') writes a missing baseline, and
 * so does a plain run of a new scene; only an explicit update ('default' is 'missing') ('all', 'changed') is the run that makes baselines on purpose, so only it stands aside.
 */
export function shouldGuardMissing(updateSnapshots: 'all' | 'changed' | 'default' | 'missing' | 'none'): boolean {
  return updateSnapshots !== 'all' && updateSnapshots !== 'changed';
}
