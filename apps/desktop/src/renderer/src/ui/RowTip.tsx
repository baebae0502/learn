import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TooltipText } from './Tooltip';
import { useTooltipsBlocked } from './tooltipGate';

/** The hover before a row's tooltip, as every tooltip of the app waits (ui/Tooltip.tsx). */
export const ROW_TIP_DELAY_MS = 600;
/** The tooltip's distance from what it stands off (the sidebar's edge, or the row), and the room it keeps from the window's edges (ui/Tooltip.tsx's offset). */
const TIP_OFFSET = 6;
const TIP_EDGE = 8;
/** How far inside the sidebar's edges a tooltip under a row is kept (design-spec 6: 4 px inside a pane's edge). */
const SIDEBAR_EDGE = 4;

/**
 * A row's tooltip (the app's tooltip, ui/Tooltip.tsx), portalled over everything and kept inside the window, as wide as its longest line. A row
 * of a list is no trigger of its own, so it is placed here. `beside` (the session list): beside the sidebar, centred on its row's height, so it
 * covers none of the rows and labels around it. `below` (the notes pane, mockup ③ `tip`): 6 px under the row, centred on it and kept 4 px inside
 * the sidebar — over the window's bottom edge it opens 6 px above the row instead. `reason`: why what it stands under is off, after the name
 * (the 필기 pane's colour dots under the kind 확인 문제).
 */
export function RowTip({ row, text, reason, place, testId }: { row: HTMLElement; text: string; reason?: string; place: 'beside' | 'below'; testId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    // Wrapped, the tooltip keeps its maximum width; its text is narrowed to the longest line (the lines break where they did), so
    // the box is as wide as that line. The span is TooltipText's, which sets no style of its own.
    const label = tip.querySelector<HTMLElement>('.tooltip-label');
    if (label) {
      label.style.width = '';
      const range = document.createRange();
      range.selectNodeContents(label);
      const longest = Math.ceil(range.getBoundingClientRect().width);
      if (longest < label.offsetWidth) label.style.width = `${longest}px`;
    }
    const r = row.getBoundingClientRect();
    const side = (row.closest('.sidebar') ?? row).getBoundingClientRect();
    const [w, h] = [tip.offsetWidth, tip.offsetHeight];
    if (place === 'beside') {
      const left = Math.max(TIP_EDGE, Math.min(side.right + TIP_OFFSET, innerWidth - TIP_EDGE - w));
      const top = Math.max(TIP_EDGE, Math.min(r.top + r.height / 2 - h / 2, innerHeight - TIP_EDGE - h));
      setAt({ left, top });
      return;
    }
    const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
    const left = within(within(r.left + r.width / 2 - w / 2, side.left + SIDEBAR_EDGE, side.right - SIDEBAR_EDGE - w), TIP_EDGE, innerWidth - TIP_EDGE - w);
    const below = r.bottom + TIP_OFFSET;
    setAt({ left, top: below + h <= innerHeight - TIP_EDGE ? below : Math.max(TIP_EDGE, r.top - TIP_OFFSET - h) });
  }, [row, text, reason, place]);
  return createPortal(
    <div ref={ref} className="tooltip row-tip" role="tooltip" data-testid={testId} data-place={place} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}>
      <TooltipText label={text} reason={reason} />
    </div>,
    document.body,
  );
}

/**
 * When a list's row tooltip stands, and for which row: `rest(of, el)` once the pointer or the keyboard cursor comes to rest on a row (its
 * tooltip after `delayMs`, the 600 ms every tooltip waits unless told otherwise), `rest(of, null)` when it leaves (the tooltip goes, if it is
 * that row's), `hide()` for a press or a menu. Whatever scrolls under a shown tooltip takes it away; none shows while tooltips are blocked
 * (tooltipGate) or once its row has left the page.
 */
export function useRowTip<T>(same: (a: T, b: T) => boolean): { tip: { of: T; el: HTMLElement } | null; rest(of: T, el: HTMLElement | null, delayMs?: number): void; hide(): void } {
  const [tip, setTip] = useState<{ of: T; el: HTMLElement } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const blocked = useTooltipsBlocked();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const rest = (of: T, el: HTMLElement | null, delayMs = ROW_TIP_DELAY_MS) => {
    window.clearTimeout(timer.current);
    if (el === null) return setTip((now) => (now !== null && same(now.of, of) ? null : now));
    if (delayMs <= 0) return setTip({ of, el });
    timer.current = window.setTimeout(() => setTip({ of, el }), delayMs);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setTip(null);
  };
  const shown = tip !== null;
  useEffect(() => {
    if (!shown) return;
    const gone = () => setTip(null);
    addEventListener('scroll', gone, { capture: true });
    return () => removeEventListener('scroll', gone, { capture: true });
  }, [shown]);
  return { tip: tip !== null && !blocked && tip.el.isConnected ? tip : null, rest, hide };
}
