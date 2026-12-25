/**
 * The PDF toolbar's fold (spec 5.3, R-D9): one step. While the reader is as wide as the bar's min-content with the five tool buttons, they
 * stand; below it the group folds into 필기 ▾ (an icon and a caret, 44 px) and the save chip into its icon. The widths are measured at run
 * time (a ResizeObserver on the bar's two min-contents; a hidden tab is not measured), and this function only decides.
 */

/** The save-state chip's slot in px, counted in every measure whether the chip is drawn or not, so the first mark does not fold the bar. */
export const CHIP_SLOT = 100;
/** The folded bar unfolds only when the reader is this much wider than the full bar needs: a width at the edge does not flicker. */
export const LADDER_HYSTERESIS = 8;

export type LadderStep = 0 | 1;

/**
 * A bar's measured min-content with the chip's slot counted: `chip` is the width the chip takes in the measure (0 when it is not drawn).
 * A chip wider than its slot is counted at the slot (the chip is a fixed-width slot).
 */
export const countedWidth = (measured: number, chip: number): number => measured - chip + CHIP_SLOT;

/**
 * The step for a reader `readerWidth` px wide. `minContent` is the bar's counted min-content at step 0 and at step 1; `current` is the step
 * in force (0 for the first call). A step down to the tools needs `LADDER_HYSTERESIS` more than the bar's min-content.
 */
export function ladderStep(minContent: readonly [number, number], readerWidth: number, current: LadderStep = 0): LadderStep {
  if (readerWidth < minContent[0]) return 1;
  if (current === 1 && readerWidth < minContent[0] + LADDER_HYSTERESIS) return 1;
  return 0;
}

/** One child of the bar as the layout gave it: its width, and whether it is a flexible spacer (no min-content of its own) or not drawn. */
export interface BarPart {
  width: number;
  spacer: boolean;
  hidden: boolean;
}

/**
 * The bar's min-content from its parts: every drawn part at its own width (a part cannot be narrower than its content), the spacers at 0,
 * and one gap between each pair of drawn parts, with the bar's padding. Measured so, a bar wider than it needs gives its need and not its width.
 */
export function barMinContent(parts: readonly BarPart[], gap: number, padding: number): number {
  const drawn = parts.filter((p) => !p.hidden);
  return padding + drawn.reduce((sum, p) => sum + (p.spacer ? 0 : p.width), 0) + gap * Math.max(0, drawn.length - 1);
}

/** The folded button's width (spec 5.3 step 1: an icon and a caret). */
export const FOLDED_BUTTON = 44;

/**
 * The step-0 need from the step-1 measure: the folded button gives way to the group and its separator. `swap` is what the group and the
 * separator took at step 0 beyond the folded button (its width and the gap beside it), remembered from the last step-0 measure.
 */
export const unfoldedNeed = (foldedMeasure: number, swap: number): number => foldedMeasure + swap;
