import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react';
import { Tooltip as AriaTooltip, TooltipTrigger } from 'react-aria-components';
import { acceleratorLabel } from '@learn/domain';
import { currentPlatform } from './platform';
import { tooltipsBlocked, useTooltipsBlocked } from './tooltipGate';

/**
 * Tooltip content (design-spec 6 툴팁): the name, then one secondary slot — the shortcut in tertiary colour, or, for an
 * icon button disabled with a reason, the reason in secondary colour (the shortcut cannot run then). Also drawn by the
 * state board. `hint`: a line of words after the shortcut in secondary colour ("— 다시 누르면 선택 도구로"). `note`: a second line under the name, in secondary colour (the attached passage cut to its first page).
 */
export function TooltipText({ label, accelerator, keys, reason, note, hint, hintWidth, balance }: { balance?: boolean | undefined; label: string; accelerator?: string | undefined; keys?: string | undefined; reason?: string | undefined; note?: string | undefined; hint?: string | undefined; hintWidth?: number | null | undefined }) {
  return (
    <>
      <span className={balance ? 'tooltip-label ui-balance' : 'tooltip-label'}>{label}</span>
      {note !== undefined ? (
        <span className="tooltip-note">{note}</span>
      ) : reason !== undefined ? (
        <span className="tooltip-reason">{reason}</span>
      ) : (
        <>
          {(keys ?? accelerator) && <span className="tooltip-shortcut">{keys ?? acceleratorLabel(accelerator!, currentPlatform())}</span>}
          {hint !== undefined && <span className="tooltip-hint" {...(hintWidth != null ? { style: { width: hintWidth } } : {})}>{hint}</span>}
        </>
      )}
    </>
  );
}

/** The wrapping variant's reach: a long reason is as wide as the panel's column (its width minus the 16 gutters, 300 at most). */
const WRAP_MAX = 300;
const WRAP_GUTTER = 16;
/** How far inside the right panel's edges any other tooltip of a control there is kept. */
const PANEL_GUTTER = 4;

/**
 * Where a wrapping tooltip stands so it stays inside the right panel's gutters: its width, and how far from centred on `anchor` it must
 * go. The box is taken at its widest (a long reason fills it); outside a panel there is nothing to keep it in.
 */
/**
 * The width a tooltip that wrapped needs: its widest line of text plus its padding, when that is less than the box it was given (balanced lines
 * leave room beside the text: a short caption in a long sentence). Null when the box already hugs its text.
 */
export function hugWidth(boxWidth: number, lines: readonly number[], padding: number): number | null {
  if (lines.length < 2) return null;
  const need = Math.ceil(Math.max(...lines) + padding) + 1;
  return need < boxWidth - 1 ? need : null;
}

/**
 * The full extent of each row of text, from the rects of its text nodes: rects whose middle falls within a row's height are one row (a label and
 * its reason side by side), and the row is as wide as the union from its leftmost edge to its rightmost.
 */
export function rowExtents(rects: readonly { top: number; left: number; right: number; width: number; height: number }[]): number[] {
  const rows: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const r of [...rects].filter((x) => x.width > 0 && x.height > 0).sort((a, b) => a.top - b.top)) {
    const mid = r.top + r.height / 2;
    const row = rows.find((x) => mid >= x.top && mid <= x.bottom);
    if (row) {
      row.left = Math.min(row.left, r.left);
      row.right = Math.max(row.right, r.right);
      row.bottom = Math.max(row.bottom, r.top + r.height);
    } else rows.push({ top: r.top, bottom: r.top + r.height, left: r.left, right: r.right });
  }
  return rows.map((x) => x.right - x.left);
}

export function wrapGeometry(anchor: { left: number; width: number }, panel: { left: number; right: number } | null, measured?: number): { width: number; crossOffset: number } {
  if (panel === null) return { width: measured ?? WRAP_MAX, crossOffset: 0 };
  const width = Math.min(measured ?? WRAP_MAX, WRAP_MAX, panel.right - panel.left - 2 * WRAP_GUTTER);
  const centred = anchor.left + anchor.width / 2 - width / 2;
  const left = Math.min(Math.max(centred, panel.left + WRAP_GUTTER), panel.right - WRAP_GUTTER - width);
  return { width, crossOffset: left - centred };
}

/**
 * Name + shortcut tooltip for icon-only buttons (design-spec 5: "찾기 ⌘F"), and the reason of a control disabled with
 * one (ui/disabledReason.tsx). Opens after 600 ms of hover, at once on keyboard focus; 6 px below the target.
 * Never while the window is inactive or a native menu is open: an open one closes then (Task 8 critique m1).
 */
export function Tooltip({
  label,
  accelerator,
  keys,
  reason,
  note,
  hint,
  placement = 'bottom',
  anchorRef,
  isDisabled,
  forceOpen,
  wrap = false,
  balance = false,
  children,
}: {
  label: string;
  accelerator?: string | undefined;
  /** The shortcut as text when it is a single key or two ("K · 스페이스"), which an accelerator cannot say. */
  keys?: string | undefined;
  /** Disabled reason shown after the name, in place of the shortcut. */
  reason?: string | undefined;
  /** A second line under the name (the tooltip then stacks). */
  note?: string | undefined;
  /** Words after the shortcut ("— 다시 누르면 선택 도구로"), in secondary colour. */
  hint?: string | undefined;
  /**
   * Above the target, for one at the window's bottom whose tooltip would cover what follows it (the composer's chip); `top end` ends it
   * at the anchor's right edge (a control at the end of a chip anchored on the chip).
   */
  placement?: 'bottom' | 'top' | 'top end';
  /** The box the tooltip stands off from and centres on, when it is not the trigger itself (a part of a chip: the chip). */
  anchorRef?: RefObject<Element | null>;
  /** Keep the trigger wrapper (so the child never remounts) but show nothing. */
  isDisabled?: boolean;
  /** Open whatever the hover and focus while true: a short confirmation (복사했습니다). Never while tooltips are blocked. */
  forceOpen?: boolean;
  /**
   * A long reason that wraps (the 출처 없음 of a citation chip): padding 4·8, balanced lines, as wide as the right panel's column and kept
   * inside its 16 px gutters. Needs `anchorRef` (the chip) to know where it stands.
   */
  wrap?: boolean;
  /** A sentence label that wraps in the 280: balanced lines, so no word stands alone on the second (a status chip's explanation). */
  balance?: boolean;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const blocked = useTooltipsBlocked();
  // A trigger that is disabled shows nothing: RAC drops its blur and hover-end then, so a tooltip open at that moment would stay for good.
  const shown = (open || forceOpen === true) && !blocked && isDisabled !== true;
  useEffect(() => {
    if (blocked || isDisabled) setOpen(false);
  }, [blocked, isDisabled]);
  const onOpenChange = (next: boolean) => {
    if (next && tooltipsBlocked()) return;
    setOpen(next);
  };
  // A plain tooltip of a control in the right panel is kept 4 px inside the panel's edges (design-spec 6): measured once it stands, and moved
  // by what it is over (the panel's left-most control, the attach button, centres a tooltip wider than its own half of the panel).
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const [hug, setHug] = useState<number | null>(null);
  // Words after the shortcut that wrapped (필기 ▾'s list at 14 and 15 pt): balanced lines leave room beside the text, so the words are given the width of
  // their widest line and the box shrinks to hug them; a tooltip with such a hint is the wrapping kind (padding 4 · 8).
  const [hintWidth, setHintWidth] = useState<number | null>(null);
  useEffect(() => {
    if (!shown) {
      setHintWidth(null);
      return;
    }
    let frame = 0;
    let tries = 0;
    const measure = () => {
      const words = box.current?.querySelector('.tooltip-hint');
      if (!words) return;
      const range = document.createRange();
      range.selectNodeContents(words);
      const rows = new Map<number, number>();
      for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) rows.set(Math.round(r.top), Math.max(rows.get(Math.round(r.top)) ?? 0, r.width));
      if (rows.size >= 2) setHintWidth(Math.ceil(Math.max(...rows.values())) + 1);
      else if (tries++ < 8) frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  // Once it stands (its position settles over a few frames), the lines of a tooltip that wrapped are measured and the box shrinks to the widest.
  useEffect(() => {
    if (!shown) {
      setHug(null);
      return;
    }
    let frame = 0;
    let tries = 0;
    const measure = () => {
      const el = box.current;
      let rows: number[] = [];
      if (el?.querySelector('.tooltip-hint')) return; // its words are measured on their own (above)
      if (el) {
        // One width per line of text, from the text nodes alone: an element's own box (a label that wraps fills the whole box) is not the width of its text.
        // A row is the union of all its text rects (a label and its reason side by side), not its widest single node.
        const rects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          rects.push(...range.getClientRects());
        }
        rows = rowExtents(rects);
      }
      if (el && rows.length >= 2) {
        const cs = getComputedStyle(el);
        const next = hugWidth(el.getBoundingClientRect().width, rows, parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight));
        if (next !== null) setHug(next);
      } else if (tries++ < 8) frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  useEffect(() => {
    if (!shown) {
      setShift(0);
      return;
    }
    if (wrap) return;
    const id = requestAnimationFrame(() => {
      const tip = box.current?.getBoundingClientRect();
      const panel = document.querySelector('[data-pane="inspector"]')?.getBoundingClientRect();
      if (!tip || !panel || tip.width === 0) return;
      const centre = tip.left + tip.width / 2;
      if (centre < panel.left || centre > panel.right) return;
      const need = Math.max(panel.left + PANEL_GUTTER - tip.left, 0) || Math.min(panel.right - PANEL_GUTTER - tip.right, 0);
      if (Math.abs(need) >= 1) setShift((v) => v + need);
    });
    return () => cancelAnimationFrame(id);
  }, [shown, wrap, shift, hug]);
  let geometry: { width: number; crossOffset: number } | null = null;
  const anchor = anchorRef?.current ?? null;
  if (wrap && shown && anchor !== null) {
    const a = anchor.getBoundingClientRect();
    const panel = anchor.closest('[data-pane="inspector"]')?.getBoundingClientRect() ?? null;
    geometry = wrapGeometry(a, panel, hug ?? undefined);
  }
  return (
    // Blocked: RAC's trigger is off too, so a focus or hover meanwhile starts nothing in it. A veto alone (below) left
    // its state half-run: a later blur then drew the old tooltip again, for good (Linux evidence, after a quiet focus).
    <TooltipTrigger delay={600} closeDelay={0} isDisabled={isDisabled || blocked} isOpen={shown} onOpenChange={onOpenChange}>
      {children}
      {/* Mounted only while open: closing removes it at once (there is no exit animation), so RAC's exit state can never
          hold a closed tooltip in the page. On the Mac runner one stayed, unseen but counted (t14-diag5: two tooltips
          at m3-10, one of them the sidebar toggle's from an earlier step). */}
      {shown && (
        <AriaTooltip
          className={wrap ? 'tooltip is-wrap' : note === undefined ? 'tooltip' : 'tooltip has-note'}
          placement={placement}
          offset={6}
          ref={box}
          {...(hintWidth !== null ? { 'data-wrapped': '' } : {})}
          {...(geometry ? { crossOffset: geometry.crossOffset, containerPadding: 0, style: { '--tip-max': `${geometry.width}px` } as CSSProperties } : { ...(shift !== 0 ? { crossOffset: shift } : {}), ...(hug !== null ? { style: { width: hug } } : {}) })}
          {...(anchorRef ? { triggerRef: anchorRef } : {})}
        >
          <TooltipText label={label} accelerator={accelerator} keys={keys} reason={reason} note={note} hint={hint} hintWidth={hintWidth} balance={balance} />
        </AriaTooltip>
      )}
    </TooltipTrigger>
  );
}
