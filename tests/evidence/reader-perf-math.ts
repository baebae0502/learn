// The arithmetic of reader-perf.json (M7a spec 11), apart from the app so it is unit-tested.
import type { Limit } from './budget';

/** M7a spec 11, and the image tab's open from M7c spec 13; ms. Linux CI fails beyond twice each (budget.ts); the Mac reports. */
export const READER_BUDGET_MS = { firstPage: 2000, scrollFrameP95: 16.7, zoomStep: 250, findFirstMatch: 500, thumbnailsVisible: 1000, popupCachedPaint: 100, imageFirstFrame: 500 } as const;

/** Differences of consecutive frame times (ms); none for fewer than two frames. */
export function frameGaps(times: readonly number[]): number[] {
  return times.slice(1).map((t, i) => t - times[i]!);
}

const WHAT: Record<keyof typeof READER_BUDGET_MS, string> = {
  firstPage: 'first page (median of 5)',
  scrollFrameP95: 'scroll frame gap p95',
  zoomStep: 'zoom step (median of 10)',
  findFirstMatch: 'find first match (median of 5)',
  thumbnailsVisible: 'thumbnails visible (median of 5)',
  popupCachedPaint: 'cached translation pop-up paint p95',
  imageFirstFrame: 'image tab open → first frame with the picture (median of 5)',
};

export function readerLimits(values: Readonly<Record<keyof typeof READER_BUDGET_MS, number>>): Limit[] {
  return (Object.keys(READER_BUDGET_MS) as Array<keyof typeof READER_BUDGET_MS>).map((k) => ({ what: WHAT[k], value: values[k], budget: READER_BUDGET_MS[k] }));
}

/**
 * The frame gaps that lie inside the given windows (page clock, ms): a gap between two frames counts when both frames are inside one window, whatever its size,
 * so a freeze during an input is kept and the pauses between inputs (and page changes) are left out by where they are, not by how long they are (M9a, Task 21D, review I3).
 */
export function gapsWithin(times: readonly number[], windows: ReadonlyArray<readonly [number, number]>): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const a = times[i - 1]!;
    const b = times[i]!;
    if (windows.some(([from, to]) => a >= from && b <= to)) gaps.push(b - a);
  }
  return gaps;
}

/** The longest of the long animation frames (duration, ms) that began inside a window; 0 when none did. */
export function longestFrameWithin(frames: ReadonlyArray<{ startTime: number; duration: number }>, windows: ReadonlyArray<readonly [number, number]>): number {
  return frames.filter((f) => windows.some(([from, to]) => f.startTime >= from && f.startTime <= to)).reduce((m, f) => Math.max(m, f.duration), 0);
}
