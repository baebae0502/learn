import { defineConfig } from '@playwright/test';

// Evidence suites (screenshots, recordings, timings). Not part of `pnpm e2e`: run with
// `pnpm e2e:evidence` locally or via .github/workflows/macos-evidence.yml on macOS runners.
export default defineConfig({
  testDir: 'tests/evidence',
  testMatch: '**/*.evidence.ts',
  timeout: 180_000,
  // Whole-run cap below the workflow step limit (126 min since M9b) so a hang fails with a report. M5's worst case was 1548 s (typical
  // 805 s, tests/evidence/demo.evidence.ts DEMO_BUDGET_MS); M6's p1 and p1-perf suites add at most 333 s on a Mac runner
  // (m6-t10b job 131 s, m6-t11-perf job 202 s, setup included), times 1.5: 2048 s, kept at the planned 2160 s.
  // M8a: the Linux suite grew from 14.5 to 18.1 min (video-perf, m8a-shots, stage-relaunch); the step limit is 43 min (macos-evidence.yml), so 2520 s.
  // M8b: the Linux suite took 21.8 min (m8b-shots, the tutor's new lines); the step limit is 52 min (macos-evidence.yml), so 3060 s.
  // T1b: the Linux suite took 35.9 min (t1b-shots, the extraction, tutor, palette and picker lines of spec 16); the step limit is 85 min
  // (macos-evidence.yml, derived there), so 5040 s.
  // M9a: the Linux suite took 46.7 min (2,802 s, 148 tests: 140 passed, 8 skipped, 1440x900 under taskset -c 0-3): m9a-shots (7 tests, 88 pictures of the two themes, 2.1 min), the
  // annotation budgets (4 tests, 7.9 min, 7.1 of them with the big book read again for 125 s of pen input) and the 20,000 notes seeded into search-perf; the step limit is 100 min
  // (macos-evidence.yml, derived there), so 5940 s.
  // M9a, Tasks 21C-21E: m9a-shots grew from 2.1 to 5.0 min on Linux (86 states, 172 pictures; two more tests and the Mac-only key test), so the suite is 46.7 + 2.9 =
  // 49.6 min; the step limit is 107 min (macos-evidence.yml), so 6360 s.
  // M9a, Task 21H (measured): the whole Linux suite took 50.9 min (3,054 s, 153 tests, 1440x900, taskset -c 0-3), so the step limit was 110 min (macos-evidence.yml): 6540 s.
  // M9b, Task 15 (measured): the whole Linux suite took 57.7 min (3,461 s, 162 tests, 1440x900, four cores): m9b-shots and tutor-perf's M9b line among the 6.8 more,
  // and the Mac's window shots now 252; derived there 124.3 min, so by M9a's rule (the first whole minute at or over it) 125 min = 7500 s, the step a minute
  // over it (126, macos-evidence.yml — Task 17 fixed Task 15's 124 / 125, which put this cap under the derived time).
  globalTimeout: 7_500_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'evidence-results/report.json' }]],
  outputDir: 'evidence-results',
  use: { trace: 'retain-on-failure' },
});
