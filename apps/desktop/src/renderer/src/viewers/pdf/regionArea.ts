/** Both sides of a chosen rectangle at least this long, in CSS pixels, or it is no choice (spec 4.2): a short drag and a sliver of ↩ alike. */
export const MIN_SIDE_PX = 16;

export const isChoice = (width: number, height: number): boolean => width >= MIN_SIDE_PX && height >= MIN_SIDE_PX;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * What ↩ takes of a page (spec 4.2): the page's box cut to the stage, the stage's top being the bottom of the guide bar that floats over it (`floor`) —
 * except a page whose own top edge stands in the bar's strip, which keeps that edge so a fitted page or slide is taken whole. Null with nothing shown.
 */
export function visibleOf(page: Box, stage: { left: number; top: number; right: number; bottom: number }, floor: number): { l: number; r: number; t: number; b: number } | null {
  const underBar = page.top >= stage.top && page.top < floor;
  const [l, r, t, b] = [Math.max(page.left, stage.left), Math.min(page.left + page.width, stage.right), underBar ? page.top : Math.max(page.top, floor), Math.min(page.top + page.height, stage.bottom)];
  return r - l > 0 && b - t > 0 ? { l, r, t, b } : null;
}
