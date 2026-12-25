import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { FOLDED_BUTTON, barMinContent, countedWidth, ladderStep, unfoldedNeed, type BarPart, type LadderStep } from './toolbarLadder';

/** What the group and its separator take at step 0 beyond the folded button, until the first step-0 measure says: the group of six and its rule. */
const FIRST_SWAP = 160; // local: five 28 px buttons, the colour button and a separator, less the folded button — replaced by the first measure

const outer = (el: Element): number => {
  const cs = getComputedStyle(el);
  return el.getBoundingClientRect().width + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
};

/** Not a part of the bar's width: not drawn, out of the flow (the chip's live region), or the save chip itself, whose slot is counted whether it is drawn or not. */
const isOutOfFlow = (el: Element): boolean => {
  const cs = getComputedStyle(el);
  return cs.display === 'none' || cs.position === 'absolute' || el.classList.contains('save-chip');
};

/**
 * The step of the toolbar's fold (spec 5.3), measured at run time: the bar's min-content with the tool group, with the save chip's slot always
 * counted, against the reader's width. A bar of a tab that is not shown is not measured (its boxes are 0). At step 1 the group is gone, so the
 * step-0 need is the folded bar's measure plus what the group took the last time it stood.
 */
export function useToolbarFold(bar: RefObject<HTMLElement | null>, shown: boolean): LadderStep {
  const [step, setStep] = useState<LadderStep>(0);
  const stepRef = useRef<LadderStep>(0);
  const swap = useRef(FIRST_SWAP);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || !shown) return;
    const measure = () => {
      if (el.clientWidth === 0) return;
      const cs = getComputedStyle(el);
      const gap = parseFloat(cs.columnGap) || 0;
      const padding = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const kids = Array.from(el.children);
      const parts: BarPart[] = kids.map((k) => ({ width: outer(k), spacer: k.classList.contains('spacer'), hidden: isOutOfFlow(k) }));
      const counted = countedWidth(barMinContent(parts, gap, padding), 0);
      const group = el.querySelector('[data-annot-group]');
      const sep = el.querySelector('[data-annot-sep]');
      let need0 = counted;
      if (group) {
        if (sep) swap.current = outer(group) + outer(sep) + gap - FOLDED_BUTTON;
      } else need0 = unfoldedNeed(counted, swap.current);
      const next = ladderStep([need0, counted], el.clientWidth, stepRef.current);
      if (next !== stepRef.current) {
        stepRef.current = next;
        setStep(next);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const k of Array.from(el.children)) observer.observe(k);
    return () => observer.disconnect();
  }, [bar, shown, step]);
  return step;
}
