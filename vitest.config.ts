import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Two passes (`pnpm test`): the parallel one leaves out every `*.perf.test.ts`, whose cases assert a time bound and fail when other files
 * load the host; the second pass (LEARN_PERF=1) runs only those, one file at a time.
 */
const perf = process.env['LEARN_PERF'] === '1';

export default defineConfig({
  test: {
    include: perf
      ? ['packages/*/test/**/*.perf.test.ts', 'apps/desktop/src/**/*.perf.test.ts']
      : ['packages/*/test/**/*.test.ts', 'apps/desktop/src/**/*.test.ts', 'tests/evidence/**/*.test.ts', 'tests/e2e/*.unit.ts', 'scripts/**/*.test.ts'],
    exclude: perf ? configDefaults.exclude : [...configDefaults.exclude, '**/*.perf.test.ts'],
    fileParallelism: !perf,
    environment: 'node',
    testTimeout: 20_000,
  },
});
