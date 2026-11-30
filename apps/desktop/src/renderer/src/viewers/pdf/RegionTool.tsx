import { useEffect, useRef } from 'react';
import { isEditing } from '../../commands/keymap';
import { attachRegion } from '../../tutor/attachRegion';
import { t } from '../../strings';
import { pdfjs } from '../pdfjs';
import { useReaderScope, useReaderShown } from '../readerScope';
import type { RegionRect } from './captureRegion';
import { isChoice, visibleOf } from './regionArea';
import { useReader } from './readerStore';

type Rotation = 0 | 90 | 180 | 270;


interface PageBox {
  div: HTMLElement;
  pageIndex: number;
  viewport: { width: number; height: number; rotation: number; convertToPdfPoint(x: number, y: number): number[] };
}
interface Point {
  x: number;
  y: number;
}

/** The page's own box on the screen (without its border), and a screen point as a point of the shown page. */
const boxOf = (div: HTMLElement) => {
  const r = div.getBoundingClientRect();
  return { left: r.left + div.clientLeft, top: r.top + div.clientTop, width: div.clientWidth, height: div.clientHeight };
};

/** The page-space rectangle of two corners given as points of the shown page (CSS pixels from its top left). */
export function pdfRectOf(page: PageBox, a: Point, b: Point): RegionRect {
  const scale = page.viewport.width / (page.div.clientWidth || 1);
  const [p, q] = [page.viewport.convertToPdfPoint(a.x * scale, a.y * scale), page.viewport.convertToPdfPoint(b.x * scale, b.y * scale)];
  return { pageIndex: page.pageIndex, x0: Math.min(p[0]!, q[0]!), y0: Math.min(p[1]!, q[1]!), x1: Math.max(p[0]!, q[0]!), y1: Math.max(p[1]!, q[1]!) };
}

/** A wheel over the guide bar goes to the pages under it (the bar is the stage's, not the scroller's); a zoom chord goes to the scroller's own handler. */
function forwardWheel(stage: HTMLElement | null, e: { deltaX: number; deltaY: number; ctrlKey: boolean; metaKey: boolean; clientX: number; clientY: number }): void {
  const scroller = stage?.querySelector<HTMLElement>('.pdf-scroll');
  if (!scroller) return;
  if (e.ctrlKey || e.metaKey) scroller.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, ctrlKey: e.ctrlKey, metaKey: e.metaKey, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true }));
  else scroller.scrollBy({ left: e.deltaX, top: e.deltaY });
}

/**
 * 영역 붙이기's mode on the reader's stage (spec 4.2; approved mockup .region-bar, .region-rect): the guide bar over the top of the stage, the
 * cross cursor, no text selection, and a drag from a point of a page that draws a rectangle cut to that page — released, it is drawn again
 * and attached when both sides are 16 px or more, else ignored and the mode stays. ↩ attaches the visible part of the page at the stage's
 * middle; esc, a zoom, a turn, another tab or a page that failed to draw end the mode with nothing attached. One capture ends it.
 */
export function RegionTool({ revisionId, stage }: { revisionId: string; stage: HTMLElement | null }) {
  const scope = useReaderScope();
  const on = useReader((s) => s.regionMode);
  const handle = useReader((s) => s.handle);
  const shown = useReaderShown();
  const layer = useRef<HTMLDivElement>(null);
  const rect = useRef<HTMLDivElement>(null);
  const active = on && stage !== null && handle !== null;

  // Another tab shown, or none: the mode ends.
  useEffect(() => {
    if (on && !shown) scope.reader.getState().setRegionMode(false);
  }, [on, shown]);

  useEffect(() => {
    if (!active || !stage || !handle || !shown) return;
    const viewer = handle.viewer();
    const doc = handle.document();
    const scroller = stage.querySelector<HTMLElement>('.pdf-scroll');
    if (!viewer || !doc || !scroller) return;
    const reader = scope.reader;
    const end = () => reader.getState().setRegionMode(false);
    stage.classList.add('is-region');
    // The keys of the mode (↩, esc) reach the stage, not a button the press came from.
    if (!stage.contains(document.activeElement) || isEditing(document.activeElement as Element)) stage.focus({ preventScroll: true });
    const started = reader.getState().pdf;
    // The reader's own choice of zoom (a number, or another preset) or a turn ends the mode. A fit that follows the stage (the tutor opening or
    // folding, the window) keeps its preset's name and only changes the scale: that is no choice, it cancels a drag in progress and nothing else.
    let cancelDrag = (): void => {};
    const unsubscribe = reader.subscribe((now) => {
      if (now.pdf?.zoom !== started?.zoom || now.pdf?.rotation !== started?.rotation) end();
      else if (now.pdf?.scale !== lastScale) {
        lastScale = now.pdf?.scale;
        cancelDrag();
      }
    });
    let lastScale = started?.scale;

    const pageOf = (el: Element | null): PageBox | null => {
      const div = el?.closest<HTMLElement>('.page[data-page-number]') ?? null;
      if (!div || !scroller.contains(div)) return null;
      const pageIndex = Number(div.dataset['pageNumber']) - 1;
      const view = viewer.getPageView(pageIndex) as unknown as { viewport?: PageBox['viewport'] } | undefined;
      return view?.viewport ? { div, pageIndex, viewport: view.viewport } : null;
    };
    const capture = async (r: RegionRect, rotation: number) => {
      end();
      const lib = await pdfjs();
      await attachRegion(scope, { doc, revisionId, rect: r, rotation: rotation as Rotation, annotationMode: lib.AnnotationMode.ENABLE });
    };

    interface Drag {
      page: PageBox;
      from: Point;
      to: Point;
    }
    let drag: Drag | null = null;
    const within = (page: PageBox, x: number, y: number): Point => {
      const box = boxOf(page.div);
      return { x: Math.min(box.width, Math.max(0, x - box.left)), y: Math.min(box.height, Math.max(0, y - box.top)) };
    };
    /** The rectangle drawn on the stage's layer: the dragged one in the page's own pixels, wherever the page stands now. */
    const draw = () => {
      const el = rect.current;
      const host = layer.current;
      if (!el || !host) return;
      // Over the guide bar while a drag runs, so the rectangle's edge is seen where it runs up under it.
      host.style.zIndex = drag ? '21' : '';
      if (!drag) {
        el.hidden = true;
        return;
      }
      const box = boxOf(drag.page.div);
      const origin = host.getBoundingClientRect();
      const [x0, x1] = [Math.min(drag.from.x, drag.to.x), Math.max(drag.from.x, drag.to.x)];
      const [y0, y1] = [Math.min(drag.from.y, drag.to.y), Math.max(drag.from.y, drag.to.y)];
      el.hidden = false;
      el.style.left = `${box.left + x0 - origin.left}px`;
      el.style.top = `${box.top + y0 - origin.top}px`;
      el.style.width = `${x1 - x0}px`;
      el.style.height = `${y1 - y0}px`;
    };
    let last = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || drag) return;
      const page = pageOf(e.target as Element);
      // The press is the mode's, not the page's: no text selection starts, no link is followed.
      e.preventDefault();
      e.stopPropagation();
      if (!page) return;
      const from = within(page, e.clientX, e.clientY);
      drag = { page, from, to: from };
      last = { x: e.clientX, y: e.clientY };
      draw();
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      last = { x: e.clientX, y: e.clientY };
      drag.to = within(drag.page, e.clientX, e.clientY);
      draw();
    };
    const onScroll = () => {
      if (!drag) return;
      drag.to = within(drag.page, last.x, last.y);
      draw();
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || e.button !== 0) return;
      const done = drag;
      done.to = within(done.page, e.clientX, e.clientY);
      drag = null;
      draw();
      if (!isChoice(Math.abs(done.to.x - done.from.x), Math.abs(done.to.y - done.from.y))) return;
      void capture(pdfRectOf(done.page, done.from, done.to), done.page.viewport.rotation);
    };
    const onCancel = () => {
      drag = null;
      draw();
    };
    cancelDrag = onCancel;
    const noClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    /**
     * ↩: the part of the page at the stage's middle that the stage shows — below the guide bar, which floats over its top 32 px and shows nothing
     * of the page. A page whose own top edge stands under the bar (page 1 at the top, a fitted page or slide) keeps that edge, so it is taken whole.
     */
    const visiblePage = () => {
      const view = scroller.getBoundingClientRect();
      const floor = Math.max(view.top, stage.querySelector('[data-testid="region-bar"]')?.getBoundingClientRect().bottom ?? view.top);
      const [mx, my] = [view.left + view.width / 2, floor + (view.bottom - floor) / 2];
      const pages = (viewer._getVisiblePages() as { views: Array<{ id: number; view: { div: HTMLElement } }> }).views.flatMap((v) => {
        const page = pageOf(v.view.div);
        if (!page) return [];
        const box = boxOf(page.div);
        const area = visibleOf(box, view, floor);
        return area ? [{ page, box, ...area, area: (area.r - area.l) * (area.b - area.t), middle: box.left <= mx && mx <= box.left + box.width && box.top <= my && my <= box.top + box.height }] : [];
      });
      return pages.find((p) => p.middle) ?? pages.sort((a, b) => b.area - a.area)[0] ?? null;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key === 'Escape' && !drag) {
        e.preventDefault();
        e.stopPropagation();
        end();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if (e.key === 'Enter' && !isEditing(e.target as Element)) {
        const v = visiblePage();
        e.preventDefault();
        e.stopPropagation();
        if (!v) return end();
        // A sliver at the stage's edge is no choice, as a short drag is none: ignored, and the mode stays.
        if (!isChoice(v.r - v.l, v.b - v.t)) return;
        void capture(pdfRectOf(v.page, { x: v.l - v.box.left, y: v.t - v.box.top }, { x: v.r - v.box.left, y: v.b - v.box.top }), v.page.viewport.rotation);
      }
    };
    scroller.addEventListener('pointerdown', onDown, true);
    scroller.addEventListener('click', noClick, true);
    scroller.addEventListener('scroll', onScroll);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    return () => {
      stage.classList.remove('is-region');
      unsubscribe();
      scroller.removeEventListener('pointerdown', onDown, true);
      scroller.removeEventListener('click', noClick, true);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [active, shown, stage, handle, scope, revisionId]);

  if (!on) return null;
  return (
    <>
      <div className="region-bar" role="status" data-testid="region-bar" onWheel={(e) => forwardWheel(stage, e)}>
        {t.tutor.region.bar}
      </div>
      <div ref={layer} className="region-tool" data-testid="region-tool" aria-hidden="true">
        <div ref={rect} className="region-rect" data-testid="region-rect" hidden />
      </div>
    </>
  );
}
